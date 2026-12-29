<?php
// version.php: returns last-modified timestamps for static assets and MySQL data_versions
require_once __DIR__ . '/db.php';

header('Content-Type: application/json');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');

$root = __DIR__;

function file_mtime_or_zero(string $path): int {
    @clearstatcache(true, $path);
    return file_exists($path) ? (int)@filemtime($path) : 0;
}

if (isset($_GET['photo'])) {
    $photoRel = trim($_GET['photo']);
    $normalizedRel = str_replace('\\', '/', $photoRel);
    if (strpos($normalizedRel, '..') !== false || strpos($normalizedRel, 'images/') !== 0) {
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Invalid photo path']);
        exit;
    }
    $fullPath = $root . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $photoRel);
    $mtime = file_exists($fullPath) ? (int)@filemtime($fullPath) : 0;
    echo json_encode(['success' => true, 'photo' => $photoRel, 'version' => $mtime]);
    exit;
}

$dbVersions = [];
$conn = orgchart_get_db();
if ($conn) {
    $dbVersions = orgchart_get_versions($conn);
}

$resp = [
    'success' => true,
    'versions' => [
        'app_js' => file_mtime_or_zero($root . '/app.js'),
        'profile_js' => file_mtime_or_zero($root . '/profile.js'),
        'navbar_js' => file_mtime_or_zero($root . '/navbar.js'),
        'navbar_html' => file_mtime_or_zero($root . '/navbar.html'),
        'chart_js' => file_mtime_or_zero($root . '/chart.js'),
        'dashboard_js' => file_mtime_or_zero($root . '/dashboard.js'),
        'calendar_js' => file_mtime_or_zero($root . '/calendar.js'),
        'calendar_css' => file_mtime_or_zero($root . '/calendar.css'),
        'date_time_picker_js' => file_mtime_or_zero($root . '/date_time_picker.js'),
        'data_js' => file_mtime_or_zero($root . '/data.js'),
        'map_js' => file_mtime_or_zero($root . '/map.js'),
        'districts_data_js' => file_mtime_or_zero($root . '/bangladesh_districts_data.js'),
        'style_css' => file_mtime_or_zero($root . '/style.css'),
        // Data versions stored in MySQL data_versions table (legacy keys preserved for frontend cache)
        'personnel' => $dbVersions['personnel'] ?? 0,
        'database_csv' => $dbVersions['personnel'] ?? 0,
        'abbr_csv' => $dbVersions['abbr'] ?? 0,
        'un_abbr_csv' => $dbVersions['un_abbr'] ?? 0,
        'glossary_csv' => $dbVersions['glossary'] ?? 0,
        'remarks_meta' => $dbVersions['remarks_meta'] ?? 0,
        'commitments' => $dbVersions['commitments'] ?? 0,
        'feedback' => $dbVersions['feedback'] ?? 0,
    ]
];

echo json_encode($resp);
