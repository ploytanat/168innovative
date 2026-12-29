<?php
/**
 * Plugin Name: 168 Flexible Catalog
 * Description: Flexible attributes, real variants and draft XML import for existing product/product_group CPTs. No ACF Pro dependency.
 * Version: 0.3.3
 */
if (!defined('ABSPATH')) exit;
require_once __DIR__ . '/validation.php';
require_once __DIR__ . '/import.php';
require_once __DIR__ . '/revalidate.php';

function ic168_read($id, $key) {
    $raw = get_post_meta($id, $key, true);
    return is_array($raw) ? $raw : (json_decode($raw, true) ?: array());
}
function ic168_write($id, $key, $data) { update_post_meta($id, $key, wp_slash(wp_json_encode($data, JSON_UNESCAPED_UNICODE))); }
function ic168_children($id, $public = false) {
    return get_posts(array('post_type'=>'product', 'post_status'=>$public ? 'publish' : array('publish','draft','pending','private','future'), 'posts_per_page'=>-1,
        'meta_key'=>'parent_product_group', 'meta_value'=>(string)$id, 'orderby'=>'ID', 'order'=>'ASC'));
}
function ic168_data($id, $public = false) {
    $data = ic168_read($id, '_168_catalog');
    if (!$data) return array();
    $data['variants'] = array();
    foreach (ic168_children($id, $public) as $post) {
        $v = ic168_read($post->ID, '_168_variant');
        if (!$v || ($public && empty($v['visible']))) continue;
        $v['image'] = get_the_post_thumbnail_url($post->ID, 'full') ?: '';
        if (!$public) { $v['post_id'] = $post->ID; $v['published'] = $post->post_status === 'publish'; $v['image_id'] = get_post_thumbnail_id($post->ID); }
        $data['variants'][] = $v;
    }
    // Attribute values (colours) may carry an image: one photo per colour, shared by every format.
    // Store only the attachment ID; resolve the URL on read so replaced media stays current.
    foreach ($data['attributes'] ?? array() as $i => $a) foreach ($a['values'] ?? array() as $j => $value) {
        $image_id = absint($value['image_id'] ?? 0);
        $url = $image_id && wp_attachment_is_image($image_id) ? (wp_get_attachment_image_url($image_id, 'full') ?: '') : '';
        $data['attributes'][$i]['values'][$j]['image'] = $url;
        if ($public || !$url) unset($data['attributes'][$i]['values'][$j]['image_id']);
        if (!$url) unset($data['attributes'][$i]['values'][$j]['image']);
    }
    return $data;
}
add_action('init', function () {
    // Reuse the existing taxonomy; do not register duplicate CPTs.
    if (post_type_exists('product_group') && taxonomy_exists('product_category')) register_taxonomy_for_object_type('product_category', 'product_group');
}, 99);
add_action('admin_notices', function () {
    if (!post_type_exists('product') || !post_type_exists('product_group') || !taxonomy_exists('product_category'))
        echo '<div class="notice notice-error"><p>168 Catalog: ต้องเปิด CPT product, product_group และ taxonomy product_category เดิมก่อนใช้งาน</p></div>';
    $error = get_transient('ic168_error_' . get_current_user_id());
    if ($error) { echo '<div class="notice notice-error"><p>' . esc_html($error) . '</p></div>'; delete_transient('ic168_error_' . get_current_user_id()); }
});
add_action('add_meta_boxes_product_group', function () {
    add_meta_box('ic168-editor', 'สินค้าและตัวเลือก / Flexible catalog', function ($post) {
        wp_nonce_field('ic168_save', 'ic168_nonce');
        $data = ic168_data($post->ID);
        if (!$data) $data = array('version'=>1,'model'=>'','kind'=>'simple','visible'=>false,'name'=>array('th'=>'','en'=>''),'description'=>array('th'=>'','en'=>''),'product_type'=>array('th'=>'','en'=>''),'sku'=>'','specs'=>array(),'attributes'=>array(),'variants'=>array(),'seo'=>array('title'=>array('th'=>'','en'=>''),'description'=>array('th'=>'','en'=>''),'index'=>false));
        echo '<p>ใช้หมวดหมู่และรูปหลักจากกล่อง WordPress ด้านข้าง ทุกตัวเลือกเพิ่มเองเฉพาะที่มีสินค้าจริง การเอา Variant ออกจากรายการจะซ่อนและพักเป็น Draft ไม่ลบข้อมูล</p>';
        echo '<div id="ic168-editor-root"></div><input type="hidden" id="ic168-payload" name="ic168_payload" />';
        echo '<script type="application/json" id="ic168-initial">' . wp_json_encode($data, JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT) . '</script>';
        $source = ic168_read($post->ID, '_168_source');
        if ($source) echo '<details><summary>ข้อมูลต้นฉบับ / Source evidence</summary><pre style="white-space:pre-wrap">' . esc_html(wp_json_encode($source, JSON_PRETTY_PRINT|JSON_UNESCAPED_UNICODE)) . '</pre></details>';
    }, 'product_group', 'normal', 'high');
});
add_action('admin_enqueue_scripts', function () {
    $screen = get_current_screen();
    if (!$screen || $screen->post_type !== 'product_group' || $screen->base !== 'post') return;
    wp_enqueue_media();
    wp_enqueue_script('ic168-admin', plugins_url('admin.js', __FILE__), array(), '0.3.3', true);
    wp_localize_script('ic168-admin', 'ic168Rest', array('root'=>esc_url_raw(rest_url()), 'nonce'=>wp_create_nonce('wp_rest')));
    wp_enqueue_style('ic168-admin', plugins_url('admin.css', __FILE__), array(), '0.3.3');
});
add_action('save_post_product_group', function ($id) {
    if (wp_is_post_revision($id) || (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) || !current_user_can('edit_post',$id)) return;
    if (empty($_POST['ic168_nonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['ic168_nonce'])), 'ic168_save') || !isset($_POST['ic168_payload'])) return;
    $data = json_decode(wp_unslash($_POST['ic168_payload']), true);
    // Publishing is the only visibility switch: a published group is shown on the site.
    if (is_array($data)) $data['visible'] = get_post_status($id) === 'publish';
    $error = ic168_validate($data);
    if (!$error && !empty($data['visible']) && (!has_post_thumbnail($id) || !has_term('', 'product_category', $id))) $error = 'ต้องกำหนดรูปหลักและหมวดหมู่ก่อนเปิดแสดงผล';
    $old = ic168_read($id, '_168_catalog');
    if (!$error && $old && $old['model'] !== $data['model']) $error = 'รหัสรุ่นเป็น identity ถาวร ห้ามเปลี่ยนหลังสร้าง';
    $children = ic168_children($id); $owned = array();
    foreach ($children as $child) $owned[$child->ID] = $child;
    if (!$error) foreach ($data['variants'] as $v) {
        if (!empty($v['post_id']) && !isset($owned[$v['post_id']])) { $error = 'Variant ไม่ได้อยู่ในรุ่นนี้'; break; }
        if (!empty($v['published']) && !current_user_can(get_post_type_object('product')->cap->publish_posts)) { $error = 'ไม่มีสิทธิ์เผยแพร่ Variant'; break; }
        if (!empty($v['post_id']) && !current_user_can('edit_post', $v['post_id'])) { $error = 'ไม่มีสิทธิ์แก้ไข Variant'; break; }
    }
    if ($error) { set_transient('ic168_error_'.get_current_user_id(),$error,120); return; }
    $variants = $data['variants']; unset($data['variants']);
    foreach ($data['attributes'] as $i => $a) foreach ($a['values'] as $j => $value) {
        $image_id = absint($value['image_id'] ?? 0);
        unset($data['attributes'][$i]['values'][$j]['image'], $data['attributes'][$i]['values'][$j]['image_id']);
        if ($image_id && wp_attachment_is_image($image_id)) $data['attributes'][$i]['values'][$j]['image_id'] = $image_id;
    }
    ic168_write($id, '_168_catalog', $data);
    update_post_meta($id, '_168_catalog_visible', $data['visible'] ? '1' : '0');
    $kept = array();
    foreach ($variants as $v) {
        $post_id = !empty($v['post_id']) ? (int)$v['post_id'] : 0;
        $result = wp_insert_post(array('ID'=>$post_id,'post_type'=>'product','post_title'=>$data['model'].' — '.$v['id'],'post_status'=>!empty($v['published']) ? 'publish' : 'draft'), true);
        if (is_wp_error($result)) { set_transient('ic168_error_'.get_current_user_id(),$result->get_error_message(),120); continue; }
        $kept[] = $result;
        $image_id = absint($v['image_id'] ?? 0);
        if ($image_id && wp_attachment_is_image($image_id)) set_post_thumbnail($result,$image_id); else delete_post_thumbnail($result);
        unset($v['post_id'],$v['published'],$v['image_id'],$v['image']);
        ic168_write($result,'_168_variant',$v);
        update_post_meta($result,'parent_product_group',$id);
        update_post_meta($result,'_parent_product_group','field_69ccc0ed3ce9c');
    }
    foreach ($children as $child) if (!in_array($child->ID,$kept,true)) {
        $v = ic168_read($child->ID,'_168_variant'); $v['visible'] = false; ic168_write($child->ID,'_168_variant',$v);
        wp_update_post(array('ID'=>$child->ID,'post_status'=>'draft'));
    }
}, 20);

add_action('rest_api_init', function () {
    register_rest_route('168-catalog/v1','/groups',array('methods'=>'GET','permission_callback'=>'__return_true','callback'=>function ($request) {
        $page = max(1,(int)$request->get_param('page')); $limit = min(100,max(1,(int)($request->get_param('per_page') ?: 50)));
        $q = new WP_Query(array('post_type'=>'product_group','post_status'=>'publish','has_password'=>false,'posts_per_page'=>$limit,'paged'=>$page,'orderby'=>'ID','order'=>'ASC'));
        $rows = array();
        foreach ($q->posts as $post) {
            $d = ic168_data($post->ID,true);
            if (!$d) continue;
            $d['visible'] = true;
            if (ic168_validate($d)) continue;
            $terms = wp_get_post_terms($post->ID,'product_category',array('orderby'=>'term_id'));
            if (is_wp_error($terms) || !$terms) continue;
            $rows[] = array('id'=>$post->ID,'slug'=>$post->post_name,'modified'=>get_post_modified_time('c',true,$post),'category_id'=>$terms[0]->term_id,'category_slug'=>$terms[0]->slug,'category_slugs'=>wp_list_pluck($terms,'slug'),'image'=>get_the_post_thumbnail_url($post->ID,'full') ?: '', 'catalog'=>$d);
        }
        $response = new WP_REST_Response($rows);
        $response->header('X-WP-TotalPages',(string)$q->max_num_pages);
        $response->header('X-WP-Total',(string)$q->found_posts);
        return $response;
    }));
});
