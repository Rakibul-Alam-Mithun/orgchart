<?php
// Prevent caching of database responses
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

// Align session settings with auth.php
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

if (PHP_VERSION_ID < 70300) {
    @session_set_cookie_params($session_lifetime, '/; samesite=' . $samesite, $cookie_host, $secure, $httponly);
} else {
    @session_set_cookie_params([
        'lifetime' => $session_lifetime,
        'path' => '/',
        'domain' => $cookie_host,
        'secure' => $secure,
        'httponly' => $httponly,
        'samesite' => $samesite
    ]);
}

session_name($session_name);
@session_start();

$authedUserId = isset($_SESSION['user_id']) ? $_SESSION['user_id'] : null;
@session_write_close();

if (!$authedUserId) {
    http_response_code(401);
    header('Content-Type: application/json');
    echo json_encode(['success' => false, 'message' => 'Unauthorized']);
    exit;
}

$file = isset($_GET['file']) ? trim($_GET['file']) : 'database';

if ($file === 'abbr') {
    $csvFilePath = __DIR__ . '/Resource/Abbr_2022.csv';
    $fileName = 'Abbr_2022.csv';
} elseif ($file === 'un_abbr') {
    $csvFilePath = __DIR__ . '/Resource/UN_abbr.csv';
    $fileName = 'UN_abbr.csv';
} elseif ($file === 'glossary') {
    $csvFilePath = __DIR__ . '/Resource/glossary.csv';
    $fileName = 'glossary.csv';
} else {
    $csvFilePath = __DIR__ . '/database.csv';
    $fileName = 'database.csv';
}

if (!file_exists($csvFilePath)) {
    http_response_code(404);
    header('Content-Type: application/json');
    echo json_encode(['success' => false, 'message' => 'File not found']);
    exit;
}

header('Content-Type: text/csv; charset=utf-8');
header('Content-Disposition: inline; filename="' . $fileName . '"');
readfile($csvFilePath);
exit;
