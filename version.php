<?php
// version.php: returns last-modified timestamps (mtimes) for key assets to enable precise cache-busting
// Response is JSON; set no-cache headers
header('Content-Type: application/json');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');

$root = __DIR__;

function file_mtime_or_zero($path) {
    @clearstatcache(true, $path);
    return file_exists($path) ? @filemtime($path) : 0;
}

// If a specific photo is requested, just return that to keep the payload tiny
if (isset($_GET['photo'])) {
    $photoRel = trim($_GET['photo']);
    // Normalize path separators to forward slashes for uniform checks
    $normalizedRel = str_replace('\\', '/', $photoRel);
    
    // Check for directory traversal or paths outside the images directory
    if (strpos($normalizedRel, '..') !== false || strpos($normalizedRel, 'images/') !== 0) {
        http_response_code(400);
        echo json_encode([ 'success' => false, 'message' => 'Invalid photo path' ]);
        exit;
    }
    
    $fullPath = $GLOBALS['root'] . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $photoRel);
    $mtime = file_exists($fullPath) ? @filemtime($fullPath) : 0;
    
    echo json_encode([ 'success' => true, 'photo' => $photoRel, 'version' => $mtime ]);
    exit;
}

// Default payload: common assets' versions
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
        'database_csv' => file_mtime_or_zero($root . '/database.csv'),
        'abbr_csv' => file_mtime_or_zero($root . '/Resource/Abbr_2022.csv'),
        'un_abbr_csv' => file_mtime_or_zero($root . '/Resource/UN_abbr.csv'),
        'glossary_csv' => file_mtime_or_zero($root . '/Resource/glossary.csv'),
        'remarks_meta' => file_mtime_or_zero($root . '/Resource/remarks_meta.json'),
    ]
];

echo json_encode($resp);
