<?php
if (!defined('ABSPATH')) exit;

function ic168_existing($key) {
    return get_posts(array('post_type'=>array('product','product_group'),'post_status'=>array('publish','draft','pending','private','future','trash'),'posts_per_page'=>2,'meta_key'=>'_168_import_key','meta_value'=>$key,'fields'=>'ids'));
}
function ic168_parse_xml($path) {
    if (!class_exists('DOMDocument')) throw new Exception('ต้องเปิด PHP DOM extension');
    if (filesize($path)>8*1024*1024) throw new Exception('XML ใหญ่เกิน 8 MB');
    $raw = file_get_contents($path);
    if (stripos($raw,'<!DOCTYPE')!==false || stripos($raw,'<!ENTITY')!==false) throw new Exception('ห้าม DTD / external entities');
    $doc = new DOMDocument(); $previous = libxml_use_internal_errors(true);
    $loaded = $doc->loadXML($raw,LIBXML_NONET); libxml_clear_errors(); libxml_use_internal_errors($previous);
    if (!$loaded) throw new Exception('XML ไม่ถูกต้อง');
    $xp = new DOMXPath($doc); $xp->registerNamespace('wp','http://wordpress.org/export/1.2/');
    $records = array(); $keys = array(); $groups = array(); $slugs = array();
    foreach ($xp->query('/rss/channel/item') as $item) {
        $get = function($path) use ($xp,$item) { return $xp->evaluate('string('.$path.')',$item); };
        $type = $get('wp:post_type');
        if (!in_array($type,array('product','product_group'),true) || $get('wp:status')!=='draft') throw new Exception('รับเฉพาะ product/product_group แบบ draft');
        $meta = array();
        foreach ($xp->query('wp:postmeta',$item) as $m) $meta[$xp->evaluate('string(wp:meta_key)',$m)] = $xp->evaluate('string(wp:meta_value)',$m);
        $key = $meta['_168_import_key'] ?? '';
        if (!$key || isset($keys[$key])) throw new Exception('Import key ว่างหรือซ้ำ');
        $keys[$key]=true;
        $payload_key = $type==='product_group' ? '_168_catalog' : '_168_variant';
        $payload = json_decode($meta[$payload_key] ?? '',true);
        if (!is_array($payload) || !isset($payload['visible']) || $payload['visible']!==false) throw new Exception('ข้อมูลนำเข้าต้องปิดแสดงผล');
        $slug = $get('wp:post_name');
        if (!$slug || sanitize_title($slug)!==$slug || isset($slugs[$type.':'.$slug])) throw new Exception('Slug ว่าง ไม่ถูกต้อง หรือซ้ำ');
        $slugs[$type.':'.$slug]=true;
        $record = array('key'=>$key,'type'=>$type,'title'=>$get('title'),'slug'=>$slug,'payload'=>$payload,'group_key'=>$meta['_168_group_key'] ?? '', 'category'=>sanitize_title($meta['_168_category'] ?? ''), 'source'=>json_decode($meta['_168_source'] ?? '{}',true) ?: array());
        $record['hash'] = hash('sha256',wp_json_encode($record));
        $records[]=$record;
        if ($type==='product_group') $groups[$key]=$payload;
    }
    if (!$records || count($records)>5000) throw new Exception('จำนวนรายการไม่ถูกต้อง');
    foreach ($records as $r) if ($r['type']==='product') {
        if (!isset($groups[$r['group_key']])) throw new Exception('ไม่พบ parent group ในไฟล์');
        $groups[$r['group_key']]['variants'][]=$r['payload'];
    }
    foreach ($groups as $d) { $error=ic168_validate($d); if ($error) throw new Exception($error); }
    // Parents first, preserving relative order. Custom metadata IDs are resolved on this installation.
    return array_merge(array_values(array_filter($records,function($r){return $r['type']==='product_group';})),array_values(array_filter($records,function($r){return $r['type']==='product';})));
}
function ic168_import_state($r) {
    $ids=ic168_existing($r['key']);
    if (count($ids)>1) return 'conflict: duplicate existing identity';
    if ($ids) return get_post_meta($ids[0],'_168_import_hash',true)===$r['hash'] ? 'skip' : 'conflict: identity has different data';
    return ic168_slug_taken($r['slug'],$r['type']) ? 'conflict: slug exists' : 'create';
}
// Same post type only. get_page_by_path() also matches attachments, so a media file named
// HL080D.jpg (slug "hl080d") would wrongly block the product group "hl080d".
function ic168_slug_taken($slug,$type,$exclude=0) {
    return (bool)get_posts(array('post_type'=>$type,'name'=>$slug,'post_status'=>array('publish','draft','pending','private','future','trash'),'posts_per_page'=>1,'fields'=>'ids','post__not_in'=>$exclude ? array($exclude) : array()));
}
// On publish WordPress de-duplicates slugs, and for hierarchical types also against attachments
// (hl080d -> hl080d-2). Keep the catalog slug when only a media file shares it.
add_filter('wp_unique_post_slug',function($slug,$id,$status,$type,$parent,$original){
    if ($slug===$original || !in_array($type,array('product','product_group'),true)) return $slug;
    return ic168_slug_taken($original,$type,$id) ? $slug : $original;
},10,6);
function ic168_import_one($r,$run_id) {
    $state=ic168_import_state($r);
    if ($state==='skip') return array('key'=>$r['key'],'action'=>'skip','id'=>ic168_existing($r['key'])[0]);
    if ($state!=='create') throw new Exception($state.' '.$r['key']);
    $parent=0;
    if ($r['type']==='product') {
        $parents=ic168_existing($r['group_key']);
        if (count($parents)!==1 || get_post_type($parents[0])!=='product_group') throw new Exception('Parent group missing / ambiguous');
        $parent=$parents[0];
    }
    $meta=array('_168_import_key'=>$r['key'],'_168_import_hash'=>$r['hash'],'_168_import_run'=>$run_id,'_168_source'=>wp_slash(wp_json_encode($r['source'])));
    $meta[$r['type']==='product_group' ? '_168_catalog' : '_168_variant']=wp_slash(wp_json_encode($r['payload']));
    if ($parent) { $meta['parent_product_group']=$parent; $meta['_parent_product_group']='field_69ccc0ed3ce9c'; }
    else $meta['_168_catalog_visible']='0';
    $id=wp_insert_post(array('post_type'=>$r['type'],'post_title'=>wp_slash($r['title']),'post_name'=>$r['slug'],'post_status'=>'draft','meta_input'=>$meta),true);
    if (is_wp_error($id)) throw new Exception($id->get_error_message());
    if ($r['type']==='product_group' && !empty($r['category'])) {
        $term=get_term_by('slug',$r['category'],'product_category');
        if ($term) wp_set_object_terms($id,(int)$term->term_id,'product_category');
    }
    return array('key'=>$r['key'],'action'=>'create','id'=>$id);
}
add_action('admin_menu',function(){ add_management_page('168 Catalog XML','168 Catalog XML','manage_options','ic168-import','ic168_import_page'); });
function ic168_import_page() {
    if (!current_user_can('manage_options')) return;
    $owner=get_current_user_id(); $option='ic168_run_'.$owner; $run=get_option($option); $error='';
    if ($_SERVER['REQUEST_METHOD']==='POST') {
        check_admin_referer('ic168_import');
        try {
            if (!post_type_exists('product') || !post_type_exists('product_group')) throw new Exception('ไม่พบ CPT เดิม');
            $action=sanitize_key($_POST['catalog_action'] ?? '');
            if ($action==='preview') {
                if (empty($_FILES['catalog_xml']) || $_FILES['catalog_xml']['error']!==UPLOAD_ERR_OK || !is_uploaded_file($_FILES['catalog_xml']['tmp_name'])) throw new Exception('อัปโหลด XML ไม่สำเร็จ');
                $records=ic168_parse_xml($_FILES['catalog_xml']['tmp_name']);
                $run=array('id'=>wp_generate_uuid4(),'records'=>$records,'cursor'=>0,'log'=>array(),'state'=>'preview');
                update_option($option,$run,false);
            } elseif ($action==='batch' && $run && in_array($run['state'],array('preview','running'),true)) {
                if (!add_option('ic168_import_lock',$run['id'],'','no')) throw new Exception('มีงาน import ค้างอยู่ หยุดและตรวจ log ก่อน ห้ามรันซ้อน');
                try {
                    // Validate all remaining records before the first write; never overwrite conflicts.
                    if ($run['cursor']===0) foreach ($run['records'] as $r) if (strpos(ic168_import_state($r),'conflict')===0) throw new Exception('Preview มี conflict กรุณาแก้ก่อนนำเข้า');
                    $end=min(count($run['records']),$run['cursor']+10);
                    for (; $run['cursor']<$end;) {
                        $result=ic168_import_one($run['records'][$run['cursor']],$run['id']);
                        $run['log'][]=$result; $run['cursor']++; $run['state']='running'; update_option($option,$run,false);
                    }
                    $run['state']=$run['cursor']===count($run['records']) ? 'complete' : 'running';
                } catch (Throwable $e) { $run['state']='halted'; $run['log'][]=array('error'=>$e->getMessage()); throw $e; }
                finally { update_option($option,$run,false); delete_option('ic168_import_lock'); }
            } elseif ($action==='seo' && $run) {
                // Update only the SEO block of groups that already exist; names, options, images,
                // visibility and variants stay exactly as edited in WordPress.
                $updated=array(); $missing=array();
                foreach ($run['records'] as $r) {
                    if ($r['type']!=='product_group' || !isset($r['payload']['seo'])) continue;
                    $ids=ic168_existing($r['key']);
                    if (count($ids)!==1) { $missing[]=$r['key']; continue; }
                    $data=ic168_read($ids[0],'_168_catalog');
                    if (!$data) { $missing[]=$r['key']; continue; }
                    $data['seo']=$r['payload']['seo'];
                    if (ic168_validate(array_merge($data,array('variants'=>array())))) { $missing[]=$r['key']; continue; }
                    ic168_write($ids[0],'_168_catalog',$data);
                    $updated[]=$r['key'];
                }
                $run['log'][]=array('seo_updated'=>count($updated),'seo_skipped'=>$missing);
                update_option($option,$run,false);
                if ($updated && function_exists('ic168_revalidate_site')) ic168_revalidate_site();
            } elseif ($action==='resume' && $run && $run['state']==='halted') { $run['state']='running'; update_option($option,$run,false); }
        } catch (Throwable $e) { $error=$e->getMessage(); }
    }
    echo '<div class="wrap"><h1>168 Catalog XML — Draft import</h1><p>เริ่มจาก Preview แล้วนำเข้าทีละ 10 รายการ ไม่ลบหรือเขียนทับสินค้าเดิม ไม่ดาวน์โหลดรูป และไม่เผยแพร่สินค้า ใช้ Local/Staging ก่อน</p>';
    if ($error) echo '<div class="notice notice-error"><p>'.esc_html($error).'</p></div>';
    echo '<form method="post" enctype="multipart/form-data">'; wp_nonce_field('ic168_import');
    echo '<input type="file" name="catalog_xml" accept=".xml" required><button class="button" name="catalog_action" value="preview">Preview XML</button></form>';
    if ($run) {
        echo '<h2>'.esc_html($run['state']).' — '.(int)$run['cursor'].' / '.count($run['records']).'</h2><p>Run ID: '.esc_html($run['id']).'</p>';
        echo '<table class="widefat"><thead><tr><th>Identity</th><th>Type</th><th>Action now</th></tr></thead><tbody>';
        foreach ($run['records'] as $r) echo '<tr><td>'.esc_html($r['key']).'</td><td>'.esc_html($r['type']).'</td><td>'.esc_html(ic168_import_state($r)).'</td></tr>';
        echo '</tbody></table><form method="post">';wp_nonce_field('ic168_import');
        if (in_array($run['state'],array('preview','running'),true)) echo '<p><button class="button button-primary" name="catalog_action" value="batch">ยืนยันนำเข้า Draft ชุดถัดไป (สูงสุด 10)</button></p>';
        echo '<p><button class="button" name="catalog_action" value="seo">อัปเดตเฉพาะ SEO ของรุ่นที่มีอยู่แล้ว</button> <span class="description">ไม่แตะชื่อ รูป ตัวเลือก หรือสถานะเผยแพร่</span></p>';
        if ($run['state']==='halted') echo '<p><button class="button" name="catalog_action" value="resume">ตรวจ log แล้ว — อนุญาตให้ทำต่อ</button></p>';
        echo '</form><h2>Import log / Recovery manifest</h2><pre>'.esc_html(wp_json_encode($run['log'],JSON_PRETTY_PRINT|JSON_UNESCAPED_UNICODE)).'</pre>';
        echo '<p>หากต้องย้อนกลับ ให้ใช้รายการ create IDs ใน log ตรวจและพักเป็น Draft/ซ่อนเท่านั้น ไม่ลบ Media หรือสินค้าเดิม การ restore ต้องทดสอบแยกก่อนใช้งานจริง หาก HTTP 403/429 ให้หยุด ไม่กดซ้ำจนตรวจสถานะงานแล้ว</p>';
    }
    echo '</div>';
}
