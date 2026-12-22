<?php
// index.php: Entry point. Redirects based on authentication status.
// Align session settings with auth.php so both share the same cookie.

// Prevent caching of redirect responses
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

// Session/cookie settings
$session_name = 'orgchart_session_v2';
$secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (isset($_SERVER['SERVER_PORT']) && $_SERVER['SERVER_PORT'] == 443);
$httponly = true;
$samesite = 'lax';

$cookie_host = $_SERVER['HTTP_HOST'] ?? '';
if (strpos($cookie_host, ':') !== false) {
    $cookie_host = explode(':', $cookie_host)[0];
}

$session_lifetime = 31536000; // 1 year session persistence
ini_set('session.gc_maxlifetime', $session_lifetime);

// Apply cookie params (handle PHP < 7.3)
if (PHP_VERSION_ID < 70300) {
    session_set_cookie_params($session_lifetime, '/; samesite=' . $samesite, $cookie_host, $secure, $httponly);
} else {
    session_set_cookie_params([
        'lifetime' => $session_lifetime,
        'path' => '/',
        'domain' => $cookie_host,
        'secure' => $secure,
        'httponly' => $httponly,
        'samesite' => $samesite
    ]);
}

session_name($session_name);
session_start();

if (isset($_SESSION['user_id'])) {
    header('Location: index.html');
    exit;
} else {
    header('Location: login.html');
    exit;
}
