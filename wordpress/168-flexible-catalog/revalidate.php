<?php
/**
 * After a product group is saved, ask the Next.js site to drop its "products" cache so the
 * change shows within seconds instead of after the 6-hour revalidate window.
 * Settings → 168 Catalog Cache holds the site URL and the shared REVALIDATE_SECRET.
 */
if (!defined('ABSPATH')) exit;

function ic168_revalidate_site() {
    $url = trim((string)get_option('ic168_revalidate_url', ''));
    $secret = (string)get_option('ic168_revalidate_secret', '');
    if (!$url || !$secret) return;
    // One non-blocking POST per save; the editor is never held up by the website.
    wp_remote_post($url, array(
        'timeout' => 3, 'blocking' => false,
        'headers' => array('Content-Type' => 'application/json'),
        'body' => wp_json_encode(array('secret' => $secret, 'tag' => 'products')),
    ));
}

// Priority 30: after the catalog meta box save (priority 20) has written the data.
add_action('save_post_product_group', function ($id, $post) {
    if (wp_is_post_revision($id) || (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE)) return;
    if (empty($_POST['ic168_nonce'])) return; // only the meta box save, not the editor's first REST save
    if ($post->post_status !== 'publish' && get_post_meta($id, '_168_catalog_visible', true) !== '1') return;
    ic168_revalidate_site();
}, 30, 2);
// Publishing (including quick/bulk edit), unpublishing or trashing must also update the site.
add_action('transition_post_status', function ($new, $old, $post) {
    if ($post->post_type === 'product_group' && ($old === 'publish') !== ($new === 'publish')) ic168_revalidate_site();
}, 10, 3);

add_action('admin_menu', function () {
    add_options_page('168 Catalog Cache', '168 Catalog Cache', 'manage_options', 'ic168-cache', function () {
        if (!current_user_can('manage_options')) return;
        $notice = '';
        if ($_SERVER['REQUEST_METHOD'] === 'POST') {
            check_admin_referer('ic168_cache');
            update_option('ic168_revalidate_url', esc_url_raw(trim(wp_unslash($_POST['ic168_revalidate_url'] ?? ''))), false);
            $secret = (string)wp_unslash($_POST['ic168_revalidate_secret'] ?? '');
            if ($secret !== '') update_option('ic168_revalidate_secret', $secret, false);
            $notice = 'บันทึกแล้ว';
            if (!empty($_POST['ic168_test'])) {
                $res = wp_remote_post(get_option('ic168_revalidate_url'), array('timeout' => 10,
                    'headers' => array('Content-Type' => 'application/json'),
                    'body' => wp_json_encode(array('secret' => get_option('ic168_revalidate_secret'), 'tag' => 'products'))));
                $notice = is_wp_error($res) ? 'ทดสอบไม่สำเร็จ: ' . $res->get_error_message()
                    : 'ทดสอบ: HTTP ' . wp_remote_retrieve_response_code($res) . ' ' . wp_remote_retrieve_body($res);
            }
        }
        $has_secret = get_option('ic168_revalidate_secret', '') !== '';
        echo '<div class="wrap"><h1>168 Catalog Cache</h1>';
        if ($notice) echo '<div class="notice notice-info"><p>' . esc_html($notice) . '</p></div>';
        echo '<p>เมื่อบันทึก Product Group ระบบจะสั่งให้หน้าเว็บล้างแคชสินค้า ข้อมูลใหม่จะขึ้นภายในไม่กี่วินาที</p><form method="post">';
        wp_nonce_field('ic168_cache');
        echo '<table class="form-table"><tr><th><label for="ic168_url">Revalidate URL</label></th><td><input class="regular-text" id="ic168_url" name="ic168_revalidate_url" value="' . esc_attr(get_option('ic168_revalidate_url', 'https://168innovative.co.th/api/revalidate')) . '"></td></tr>';
        echo '<tr><th><label for="ic168_secret">Secret</label></th><td><input class="regular-text" type="password" id="ic168_secret" name="ic168_revalidate_secret" autocomplete="off" placeholder="' . ($has_secret ? 'ตั้งไว้แล้ว — เว้นว่างเพื่อใช้ค่าเดิม' : 'ค่าเดียวกับ REVALIDATE_SECRET ของเว็บ') . '"></td></tr></table>';
        echo '<p><button class="button button-primary">บันทึก</button> <button class="button" name="ic168_test" value="1">บันทึกและทดสอบ</button></p></form></div>';
    });
});
