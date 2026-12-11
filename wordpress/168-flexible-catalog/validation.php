<?php
if (!defined('ABSPATH')) exit;
function ic168_validate($d) {
    if (!is_array($d) || ($d['version'] ?? null) !== 1 || !is_string($d['model'] ?? null) || trim($d['model']) === '') return 'Missing model / schema version';
    if (!in_array($d['kind'] ?? '',array('simple','variable'),true) || !is_bool($d['visible'] ?? null)) return 'Invalid product kind / visibility';
    foreach (array('name','description','product_type') as $key) if (!ic168_text($d[$key] ?? null)) return 'Invalid bilingual '.$key;
    if (!is_string($d['sku'] ?? null) || !is_array($d['attributes'] ?? null) || !is_array($d['variants'] ?? null) || !ic168_specs($d['specs'] ?? null)) return 'Invalid product fields';
    if (!ic168_text($d['seo']['title'] ?? null) || !ic168_text($d['seo']['description'] ?? null) || !is_bool($d['seo']['index'] ?? null)) return 'Invalid SEO fields';
    if ($d['visible'] && (!$d['name']['th'] || !$d['name']['en'] || !$d['product_type']['th'] || !$d['product_type']['en'])) return 'กรอกชื่อและประเภทสินค้า TH/EN ก่อนเปิดแสดงผล';
    if ($d['kind']==='simple' && ($d['attributes'] || $d['variants'])) return 'Simple products cannot have attributes or child variants';
    if ($d['kind']==='variable' && !$d['attributes']) return 'Variable products require attributes';
    $attributes = array();
    foreach ($d['attributes'] as $a) {
        if (!ic168_id($a['id'] ?? null) || isset($attributes[$a['id']]) || !ic168_text($a['label'] ?? null) || empty($a['values']) || !is_array($a['values'])) return 'Invalid / duplicate attribute';
        $values = array();
        foreach ($a['values'] as $v) {
            if (!ic168_id($v['id'] ?? null) || isset($values[$v['id']]) || !ic168_text($v['label'] ?? null) || (!$v['label']['th'] && !$v['label']['en'])) return 'Invalid / duplicate attribute value';
            $values[$v['id']] = true;
        }
        $attributes[$a['id']] = $values;
    }
    $ids = array(); $combinations = array();
    foreach ($d['variants'] as $v) {
        if (!ic168_id($v['id'] ?? null) || isset($ids[$v['id']]) || !is_bool($v['visible'] ?? null) || !is_string($v['sku'] ?? null) || !is_array($v['options'] ?? null) || !ic168_specs($v['specs'] ?? null)) return 'Invalid / duplicate variant';
        $ids[$v['id']] = true;
        if (count($v['options']) !== count($attributes)) return 'Variant must select every attribute';
        foreach ($v['options'] as $key=>$value) if (!is_string($value) || !isset($attributes[$key][$value])) return 'Variant references missing attribute/value';
        $options = $v['options']; ksort($options); $signature = wp_json_encode($options);
        if (isset($combinations[$signature])) return 'Duplicate variant combination';
        $combinations[$signature] = true;
    }
    return '';
}
function ic168_id($value) { return is_string($value) && preg_match('/^[A-Za-z0-9_-]{1,100}$/D',$value); }
function ic168_text($value) { return is_array($value) && is_string($value['th'] ?? null) && is_string($value['en'] ?? null); }
function ic168_specs($value) {
    if (!is_array($value)) return false;
    foreach ($value as $s) if (!ic168_text($s['label'] ?? null) || !is_string($s['value'] ?? null)) return false;
    return true;
}
