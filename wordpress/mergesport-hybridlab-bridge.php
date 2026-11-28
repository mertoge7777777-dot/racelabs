<?php
/**
 * Plugin Name: MergeSport → Hybridlab Auth Bridge
 * Description: Ayrı ama bağlanabilir giriş köprüsü. MergeSport WP oturumu açıkken
 *              Hybridlab (Supabase Auth) için tek kullanımlık bridge üretir; isteğe
 *              bağlı service_role ile magiclink hashed_token döner.
 * Version: 1.0.0
 * Author: MergeSport
 *
 * Hostinger: wp-content/mu-plugins/mergesport-hybridlab-bridge.php
 *
 * wp-config.php (zorunlu değil ama SSO için önerilir):
 *   define('HYBRIDLAB_SUPABASE_URL', 'https://mgywdeoxkssvpkhiircj.supabase.co');
 *   define('HYBRIDLAB_SUPABASE_SERVICE_ROLE', '...'); // service_role — ASLA istemciye/repoya koyma
 *   define('HYBRIDLAB_APP_URL', 'https://mergesport.com/Hybridlab/');
 *
 * Kapatma: define('MS_HYBRIDLAB_BRIDGE_OFF', true);
 */
if (!defined('ABSPATH')) {
    exit;
}
if (defined('MS_HYBRIDLAB_BRIDGE_OFF') && MS_HYBRIDLAB_BRIDGE_OFF) {
    return;
}
if (defined('MS_HYBRIDLAB_BRIDGE_LOADED')) {
    return;
}
define('MS_HYBRIDLAB_BRIDGE_LOADED', '1.0.0');

if (!defined('HYBRIDLAB_APP_URL')) {
    define('HYBRIDLAB_APP_URL', home_url('/Hybridlab/'));
}
if (!defined('MS_HL_BRIDGE_TTL')) {
    define('MS_HL_BRIDGE_TTL', 120); // saniye — mert_program token kısa ömürlü köprü kalıbı
}
if (!defined('MS_HL_BRIDGE_META')) {
    define('MS_HL_BRIDGE_META', 'ms_hybridlab_link');
}

/** Alfanumerik tek kullanımlık token (mert_token_new kalıbı). */
function ms_hl_token_new() {
    if (function_exists('mert_token_new')) {
        return mert_token_new();
    }
    return preg_replace('/[^a-zA-Z0-9]/', '', wp_generate_password(40, false, false));
}

function ms_hl_app_url() {
    $u = defined('HYBRIDLAB_APP_URL') ? (string) HYBRIDLAB_APP_URL : home_url('/Hybridlab/');
    return esc_url_raw(trailingslashit($u));
}

function ms_hl_login_url() {
    $login = function_exists('ms_hma5_login_url') ? ms_hma5_login_url() : home_url('/giris-yap/');
    return add_query_arg(
        array(
            'redirect_to' => ms_hl_app_url() . '?ms_bridge=1',
        ),
        $login
    );
}

/** Cookie ile oturum (REST istemcisi nonce göndermese bile — posture-analyze kalıbı). */
function ms_hl_current_uid() {
    $uid = (int) get_current_user_id();
    if ($uid > 0) {
        return $uid;
    }
    $uid = (int) wp_validate_auth_cookie('', 'logged_in');
    return $uid > 0 ? $uid : 0;
}

function ms_hl_supabase_configured() {
    return defined('HYBRIDLAB_SUPABASE_URL')
        && defined('HYBRIDLAB_SUPABASE_SERVICE_ROLE')
        && HYBRIDLAB_SUPABASE_URL
        && HYBRIDLAB_SUPABASE_SERVICE_ROLE
        && HYBRIDLAB_SUPABASE_SERVICE_ROLE !== '...';
}

/**
 * @return array{ok:bool,status?:int,body?:array,error?:string}
 */
function ms_hl_supabase_request($method, $path, $body = null) {
    if (!ms_hl_supabase_configured()) {
        return array('ok' => false, 'error' => 'supabase_not_configured', 'status' => 503);
    }
    $url = rtrim((string) HYBRIDLAB_SUPABASE_URL, '/') . $path;
    $args = array(
        'method'  => $method,
        'timeout' => 20,
        'headers' => array(
            'Authorization' => 'Bearer ' . HYBRIDLAB_SUPABASE_SERVICE_ROLE,
            'apikey'        => HYBRIDLAB_SUPABASE_SERVICE_ROLE,
            'Content-Type'  => 'application/json',
        ),
    );
    if ($body !== null) {
        $args['body'] = wp_json_encode($body);
    }
    $res = wp_remote_request($url, $args);
    if (is_wp_error($res)) {
        return array('ok' => false, 'error' => $res->get_error_message(), 'status' => 502);
    }
    $code = (int) wp_remote_retrieve_response_code($res);
    $raw  = (string) wp_remote_retrieve_body($res);
    $json = json_decode($raw, true);
    if (!is_array($json)) {
        $json = array('raw' => $raw);
    }
    return array(
        'ok'     => $code >= 200 && $code < 300,
        'status' => $code,
        'body'   => $json,
    );
}

/**
 * E-posta ile Supabase kullanıcısı sağla.
 * Önce create dener; 422 (zaten var) ise generate_link yoluna bırakır.
 */
function ms_hl_supabase_ensure_user($email, $display_name = '') {
    $email = sanitize_email($email);
    if ($email === '' || !is_email($email)) {
        return array('ok' => false, 'error' => 'invalid_email');
    }

    $payload = array(
        'email'         => $email,
        'email_confirm' => true,
        'user_metadata' => array(
            'full_name'          => $display_name,
            'mergesport_bridged' => true,
        ),
    );
    $c = ms_hl_supabase_request('POST', '/auth/v1/admin/users', $payload);
    if (!empty($c['ok']) && !empty($c['body']['id'])) {
        return array('ok' => true, 'user_id' => (string) $c['body']['id'], 'created' => true);
    }
    $status = (int) ($c['status'] ?? 0);
    $msg = isset($c['body']['msg']) ? (string) $c['body']['msg'] : (isset($c['body']['message']) ? (string) $c['body']['message'] : '');
    // Kullanıcı zaten varsa create 422 / "already" döner — magiclink yeterli.
    if ($status === 422 || stripos($msg, 'already') !== false || stripos($msg, 'registered') !== false) {
        return array('ok' => true, 'user_id' => (string) ($c['body']['id'] ?? ''), 'created' => false);
    }
    // create başarısız olsa bile generate_link deneyebilir (kullanıcı mevcut olabilir)
    return array('ok' => true, 'user_id' => '', 'created' => false, 'warn' => $msg !== '' ? $msg : 'create_skipped');
}

/**
 * Magiclink hashed_token üretir (istemci verifyOtp ile oturum açar).
 * @return array{ok:bool,hashed_token?:string,action_link?:string,error?:string}
 */
function ms_hl_supabase_magic_hash($email) {
    $email = sanitize_email($email);
    $body = array(
        'type'         => 'magiclink',
        'email'        => $email,
        'redirect_to'  => ms_hl_app_url(),
    );
    $r = ms_hl_supabase_request('POST', '/auth/v1/admin/generate_link', $body);
    if (empty($r['ok'])) {
        return array(
            'ok'    => false,
            'error' => isset($r['body']['msg']) ? (string) $r['body']['msg'] : (isset($r['error']) ? (string) $r['error'] : 'generate_link_failed'),
            'status'=> (int) ($r['status'] ?? 500),
        );
    }
    $props = isset($r['body']['properties']) && is_array($r['body']['properties']) ? $r['body']['properties'] : $r['body'];
    $hash  = (string) ($props['hashed_token'] ?? $r['body']['hashed_token'] ?? '');
    $link  = (string) ($props['action_link'] ?? $r['body']['action_link'] ?? '');
    if ($hash === '' && $link === '') {
        return array('ok' => false, 'error' => 'empty_link_response');
    }
    return array('ok' => true, 'hashed_token' => $hash, 'action_link' => $link);
}

function ms_hl_status_payload($uid) {
    $out = array(
        'ok'            => true,
        'logged_in'     => false,
        'hybridlab_url' => ms_hl_app_url(),
        'login_url'     => ms_hl_login_url(),
        'supabase_sso'  => ms_hl_supabase_configured(),
        'bridge_version'=> MS_HYBRIDLAB_BRIDGE_LOADED,
    );
    if ($uid <= 0) {
        return $out;
    }
    $user = get_userdata($uid);
    if (!$user) {
        return $out;
    }
    $link = get_user_meta($uid, MS_HL_BRIDGE_META, true);
    if (!is_array($link)) {
        $link = array();
    }
    $out['logged_in']    = true;
    $out['uid']          = $uid;
    $out['email']        = (string) $user->user_email;
    $out['display_name'] = (string) ($user->display_name ?: $user->user_login);
    $out['nonce']        = wp_create_nonce('wp_rest');
    $out['linked']       = !empty($link['supabase_user_id']);
    $out['supabase_user_id'] = isset($link['supabase_user_id']) ? (string) $link['supabase_user_id'] : '';
    return $out;
}

add_action('rest_api_init', function () {
    register_rest_route('mergesport/v1', '/hybridlab/status', array(
        'methods'             => 'GET',
        'permission_callback' => '__return_true',
        'callback'            => function () {
            return new WP_REST_Response(ms_hl_status_payload(ms_hl_current_uid()), 200);
        },
    ));

    register_rest_route('mergesport/v1', '/hybridlab/bridge', array(
        'methods'             => 'POST',
        'permission_callback' => function () {
            return ms_hl_current_uid() > 0;
        },
        'callback'            => 'ms_hl_rest_bridge',
    ));

    register_rest_route('mergesport/v1', '/hybridlab/link', array(
        'methods'             => 'POST',
        'permission_callback' => function () {
            return ms_hl_current_uid() > 0;
        },
        'callback'            => 'ms_hl_rest_link',
    ));

    register_rest_route('mergesport/v1', '/hybridlab/unlink', array(
        'methods'             => 'POST',
        'permission_callback' => function () {
            return ms_hl_current_uid() > 0;
        },
        'callback'            => 'ms_hl_rest_unlink',
    ));
});

/**
 * POST /mergesport/v1/hybridlab/bridge
 * MergeSport oturumu → Hybridlab SSO. Tek kullanımlık transient + isteğe bağlı Supabase hashed_token.
 */
function ms_hl_rest_bridge(WP_REST_Request $req) {
    $uid = ms_hl_current_uid();
    if ($uid <= 0) {
        return new WP_REST_Response(array('ok' => false, 'message' => 'MergeSport girişi gerekli.'), 401);
    }
    $user = get_userdata($uid);
    if (!$user || !is_email($user->user_email)) {
        return new WP_REST_Response(array('ok' => false, 'message' => 'Geçerli e-posta yok.'), 400);
    }

    $token = ms_hl_token_new();
    $payload = array(
        'uid'          => $uid,
        'email'        => (string) $user->user_email,
        'display_name' => (string) ($user->display_name ?: $user->user_login),
        'ts'           => time(),
    );
    set_transient('ms_hl_bridge_' . $token, $payload, MS_HL_BRIDGE_TTL);

    $out = array(
        'ok'           => true,
        'bridge_token' => $token,
        'expires_in'   => MS_HL_BRIDGE_TTL,
        'uid'          => $uid,
        'email'        => $payload['email'],
        'display_name' => $payload['display_name'],
        'mode'         => 'otp_hint',
    );

    if (ms_hl_supabase_configured()) {
        $ens = ms_hl_supabase_ensure_user($payload['email'], $payload['display_name']);
        if (empty($ens['ok'])) {
            $out['supabase_warning'] = isset($ens['error']) ? $ens['error'] : 'ensure_failed';
        } else {
            if (!empty($ens['user_id'])) {
                $out['supabase_user_id'] = $ens['user_id'];
                update_user_meta($uid, MS_HL_BRIDGE_META, array(
                    'supabase_user_id' => $ens['user_id'],
                    'email'            => $payload['email'],
                    'linked_at'        => time(),
                    'via'              => 'bridge',
                ));
            }
            $mag = ms_hl_supabase_magic_hash($payload['email']);
            if (!empty($mag['ok'])) {
                $out['mode'] = 'supabase_sso';
                if (!empty($mag['hashed_token'])) {
                    $out['hashed_token'] = $mag['hashed_token'];
                }
                if (!empty($mag['action_link'])) {
                    $out['action_link'] = $mag['action_link'];
                }
            } else {
                $out['supabase_warning'] = isset($mag['error']) ? $mag['error'] : 'magic_failed';
            }
        }
    }

    return new WP_REST_Response($out, 200);
}

/** Hybridlab tarafı supabase user id'yi WP usermeta'ya yazar (bağlantı kaydı). */
function ms_hl_rest_link(WP_REST_Request $req) {
    $uid = ms_hl_current_uid();
    if ($uid <= 0) {
        return new WP_REST_Response(array('ok' => false, 'message' => 'Giriş gerekli.'), 401);
    }
    $body = $req->get_json_params();
    if (!is_array($body)) {
        $body = array();
    }
    $sb = preg_replace('/[^a-f0-9\-]/i', '', (string) ($body['supabase_user_id'] ?? ''));
    if (strlen($sb) < 32) {
        return new WP_REST_Response(array('ok' => false, 'message' => 'supabase_user_id gerekli.'), 400);
    }
    $user = get_userdata($uid);
    update_user_meta($uid, MS_HL_BRIDGE_META, array(
        'supabase_user_id' => $sb,
        'email'            => $user ? (string) $user->user_email : '',
        'linked_at'        => time(),
        'via'              => 'manual_link',
    ));
    return new WP_REST_Response(array('ok' => true, 'uid' => $uid, 'supabase_user_id' => $sb), 200);
}

function ms_hl_rest_unlink(WP_REST_Request $req) {
    $uid = ms_hl_current_uid();
    if ($uid <= 0) {
        return new WP_REST_Response(array('ok' => false, 'message' => 'Giriş gerekli.'), 401);
    }
    delete_user_meta($uid, MS_HL_BRIDGE_META);
    return new WP_REST_Response(array('ok' => true), 200);
}

/** Üye paneli / mobil menü: Hybridlab kısayolu (resmi HYROX logosu yok). */
add_filter('ms_app_manifest', function ($d, $logged) {
    if (!$logged || !is_array($d)) {
        return $d;
    }
    $url = ms_hl_app_url();
    $sc = isset($d['shortcuts']) && is_array($d['shortcuts']) ? $d['shortcuts'] : array();
    $sc[] = array(
        'name'       => 'Hybridlab',
        'short_name' => 'Hybridlab',
        'url'        => $url,
    );
    $d['shortcuts'] = array_slice($sc, 0, 4);
    return $d;
}, 20, 2);
