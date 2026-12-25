<?php
header('Content-Type: application/json');

// Allow requests from any origin for development.
// IMPORTANT: For production, replace '*' with your actual website domain (e.g., 'https://your-website.com')
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

// Handle OPTIONS request (preflight for CORS)
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

// Determine localhost dynamically to configure error reporting and session settings
$cookie_host = $_SERVER['HTTP_HOST'] ?? '';
if (strpos($cookie_host, ':') !== false) {
    $cookie_host = explode(':', $cookie_host)[0];
}
$isLocalhost = in_array($cookie_host, ['localhost', '127.0.0.1', '[::1]']) || (isset($_SERVER['SERVER_ADDR']) && in_array($_SERVER['SERVER_ADDR'], ['127.0.0.1', '::1']));

if (!$isLocalhost) {
    ini_set('display_errors', 0);
    ini_set('log_errors', 1);
    error_reporting(E_ALL & ~E_NOTICE & ~E_DEPRECATED);
} else {
    ini_set('display_errors', 1);
    error_reporting(E_ALL);
}

// Start session with secure parameters and a 1-year lifetime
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

if (session_status() === PHP_SESSION_NONE) {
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
}

function splitPath($path) {
    if (!$path) return [];
    $segs = explode(',', $path);
    $result = [];
    foreach ($segs as $s) {
        $s = preg_replace('/\s+HQ$/i', '', trim($s));
        $s = preg_replace('/\s+/', ' ', $s);
        if ($s !== '') {
            $result[] = $s;
        }
    }
    return $result;
}

function getDbConnection() {
    $db_host = 'sql109.infinityfree.com';
    $db_user = 'if0_39818461';
    $db_pass = 'princeram5250';
    $db_name = 'if0_39818461_orgchart_db';
    
    $cookie_host = $_SERVER['HTTP_HOST'] ?? '';
    if (strpos($cookie_host, ':') !== false) {
        $cookie_host = explode(':', $cookie_host)[0];
    }
    $isLocalhost = in_array($cookie_host, ['localhost', '127.0.0.1', '[::1]']) || (isset($_SERVER['SERVER_ADDR']) && in_array($_SERVER['SERVER_ADDR'], ['127.0.0.1', '::1']));
    $conn = null;

    if ($isLocalhost) {
        $sqlite_file = __DIR__ . '/orgchart_local.db';
        if (file_exists($sqlite_file) && @filesize($sqlite_file) > 0) {
            require_once __DIR__ . '/sqlite_bridge.php';
            $conn = new SQLite3_MySQLi_Bridge($sqlite_file);
            if ($conn->connect_error) {
                $conn = null;
            }
        } else {
            $local_mysql_hosts = [
                ['host' => '127.0.0.1', 'user' => 'root', 'pass' => '', 'name' => 'orgchart_db'],
                ['host' => '127.0.0.1', 'user' => 'root', 'pass' => 'root', 'name' => 'orgchart_db']
            ];
            foreach ($local_mysql_hosts as $cfg) {
                mysqli_report(MYSQLI_REPORT_OFF);
                $test_conn = mysqli_init();
                mysqli_options($test_conn, MYSQLI_OPT_CONNECT_TIMEOUT, 1);
                $success = @mysqli_real_connect($test_conn, $cfg['host'], $cfg['user'], $cfg['pass'], '', 3306, null, MYSQLI_CLIENT_FOUND_ROWS);
                if ($success) {
                    if (@mysqli_select_db($test_conn, $cfg['name'])) {
                        $conn = $test_conn;
                        break;
                    }
                    mysqli_close($test_conn);
                }
            }
        }
    }

    if (!$conn) {
        if ($isLocalhost) {
            require_once __DIR__ . '/sqlite_bridge.php';
            $conn = new SQLite3_MySQLi_Bridge(__DIR__ . '/orgchart_local.db');
            if ($conn->connect_error) {
                $conn = null;
            }
        } else {
            mysqli_report(MYSQLI_REPORT_OFF);
            $conn = mysqli_init();
            mysqli_options($conn, MYSQLI_OPT_CONNECT_TIMEOUT, 10);
            $success = @mysqli_real_connect($conn, $db_host, $db_user, $db_pass, $db_name);
            if (!$success) {
                $conn = null;
            }
        }
    }
    return $conn;
}

function getVisibleArmyNos($csvFilePath, $user = null) {
    if (!isset($_SESSION['user_id'])) {
        return [];
    }
    
    if ($user === null) {
        $conn = getDbConnection();
        if (!$conn || $conn->connect_error) {
            return [];
        }
        
        $user_id = (int)$_SESSION['user_id'];
        $stmt = $conn->prepare('SELECT role, data_access, data_access_mode, data_access_anchor FROM users WHERE id = ?');
        if (!$stmt) {
            $conn->close();
            return [];
        }
        $stmt->bind_param('i', $user_id);
        $stmt->execute();
        $res = $stmt->get_result();
        $user = $res->fetch_assoc();
        $stmt->close();
        $conn->close();
    }
    
    if (!$user) return [];
    
    $userRole = $user['role'] ?? 'clk';
    $dataAccess = trim($user['data_access'] ?? '');
    $dataAccessMode = trim($user['data_access_mode'] ?? 'path');
    $dataAccessAnchor = trim($user['data_access_anchor'] ?? '');
    
    if (!file_exists($csvFilePath)) {
        return [];
    }
    
    $existingRows = [];
    if (($handle = fopen($csvFilePath, 'r')) !== false) {
        while (($row = fgetcsv($handle)) !== false) {
            $existingRows[] = $row;
        }
        fclose($handle);
    }
    if (empty($existingRows)) return [];
    
    $header = $existingRows[0];
    $hdrLow = array_map(function($v) { return strtolower(trim(preg_replace('/^\xEF\xBB\xBF/', '', (string)$v))); }, $header);
    $idxSer = array_search('ser', $hdrLow);
    $idxArmy = array_search('army no', $hdrLow);
    $idxPosting = array_search('posting', $hdrLow);
    $idxManager = array_search('managerid', $hdrLow);
    $idxRelation = array_search('relationtype', $hdrLow);
    
    if ($idxSer === false || $idxArmy === false || $idxPosting === false) {
        return [];
    }
    
    $visibleSet = [];
    if ($userRole === 'admin') {
        // Admin can see everything
        foreach ($existingRows as $r) {
            $armyNo = isset($r[$idxArmy]) ? trim($r[$idxArmy]) : '';
            if ($armyNo !== '') $visibleSet[$armyNo] = true;
        }
        return $visibleSet;
    }
    
    if ($dataAccessMode === 'path') {
        if ($dataAccess === '') return [];
        $effectiveAccess = resolveEffectivePathAccess($dataAccess, $existingRows, $idxPosting);
        if ($effectiveAccess === null || $effectiveAccess === '') return [];
        $accSegs = splitPath($effectiveAccess);
        if (count($accSegs) === 0) return [];
        
        for ($rowIdx = 1; $rowIdx < count($existingRows); $rowIdx++) {
            $r = $existingRows[$rowIdx];
            $posting = isset($r[$idxPosting]) ? $r[$idxPosting] : '';
            $armyNo = isset($r[$idxArmy]) ? trim($r[$idxArmy]) : '';
            if ($armyNo === '') continue;
            
            $postSegs = splitPath($posting);
            $matches = true;
            if (count($postSegs) < count($accSegs)) {
                $matches = false;
            } else {
                for ($i = 0; $i < count($accSegs); $i++) {
                    if (strtolower($postSegs[$i] ?? '') !== strtolower($accSegs[$i] ?? '')) {
                        $matches = false;
                        break;
                    }
                }
            }
            if ($matches) $visibleSet[$armyNo] = true;
        }
    } else if ($dataAccessMode === 'node') {
        if ($dataAccessAnchor !== '') {
            $children = [];
            $staff = [];
            $canonicalByLow = [];
            $canonicalByNorm = [];
            for ($rowIdx = 1; $rowIdx < count($existingRows); $rowIdx++) {
                $r = $existingRows[$rowIdx];
                $armyNo = isset($r[$idxArmy]) ? trim($r[$idxArmy]) : '';
                $managerId = ($idxManager !== false && isset($r[$idxManager])) ? trim($r[$idxManager]) : '';
                $relationType = ($idxRelation !== false && isset($r[$idxRelation])) ? trim(strtolower($r[$idxRelation])) : '';
                if ($armyNo === '') continue;
                $low = strtolower($armyNo);
                $norm = preg_replace('/[\s\-_]+/', '', $low);
                if (!isset($canonicalByLow[$low])) $canonicalByLow[$low] = $armyNo;
                if ($norm !== '' && !isset($canonicalByNorm[$norm])) $canonicalByNorm[$norm] = $armyNo;
                if ($managerId !== '') {
                    $mgrKey = strtolower($managerId);
                    if ($relationType === 'personal' || $relationType === 'personalstaff' || $relationType === 'staff') {
                        $staff[$mgrKey][] = $armyNo;
                    } else {
                        $children[$mgrKey][] = $armyNo;
                    }
                }
            }
            $anchorLow = strtolower($dataAccessAnchor);
            $anchorNorm = preg_replace('/[\s\-_]+/', '', $anchorLow);
            $resolvedAnchor = $canonicalByLow[$anchorLow] ?? ($canonicalByNorm[$anchorNorm] ?? $dataAccessAnchor);
            $queue = [$resolvedAnchor];
            while (count($queue) > 0) {
                $cur = array_pop($queue);
                if (isset($visibleSet[$cur])) continue;
                $visibleSet[$cur] = true;
                $curKey = strtolower($cur);
                if (isset($children[$curKey])) {
                    foreach ($children[$curKey] as $ch) $queue[] = $ch;
                }
                if (isset($staff[$curKey])) {
                    foreach ($staff[$curKey] as $st) $queue[] = $st;
                }
            }
        }
    }
    return $visibleSet;
}

function resolveEffectivePathAccess($dataAccess, $existingRows, $idxPosting) {
    $accSegs = splitPath($dataAccess);
    $accLen = count($accSegs);
    if ($accLen === 0 || $idxPosting === false) return null;

    $accLow = array_map('strtolower', $accSegs);
    $allSegs = [];
    $hasExactPrefix = false;

    for ($rowIdx = 1; $rowIdx < count($existingRows); $rowIdx++) {
        $r = $existingRows[$rowIdx];
        $posting = isset($r[$idxPosting]) ? $r[$idxPosting] : '';
        $segs = splitPath($posting);
        if (empty($segs)) continue;
        $allSegs[] = $segs;
        if (!$hasExactPrefix && count($segs) >= $accLen) {
            $ok = true;
            for ($i = 0; $i < $accLen; $i++) {
                if (strtolower($segs[$i] ?? '') !== $accLow[$i]) {
                    $ok = false;
                    break;
                }
            }
            if ($ok) $hasExactPrefix = true;
        }
    }

    // Exact saved prefix already exists -> keep strictly to prevent cross-unit hijacking
    if ($hasExactPrefix) {
        return implode(', ', $accSegs);
    }

    // Progressive tail-layer uniqueness matching:
    // Start with up to 4 tail layers (or fewer if < 4 available); if ambiguous, expand to 5th, 6th, ...
    $findCandidatesByTail = function($tailLen) use ($accLow, $accLen, $allSegs) {
        $tailLow = array_slice($accLow, $accLen - $tailLen);
        $candidates = [];
        foreach ($allSegs as $segs) {
            $segCount = count($segs);
            if ($segCount < $tailLen) continue;
            for ($endIdx = $tailLen; $endIdx <= $segCount; $endIdx++) {
                $ok = true;
                for ($i = 0; $i < $tailLen; $i++) {
                    if (strtolower($segs[$endIdx - $tailLen + $i] ?? '') !== $tailLow[$i]) {
                        $ok = false;
                        break;
                    }
                }
                if ($ok) {
                    $prefix = array_slice($segs, 0, $endIdx);
                    $key = implode("\0", array_map('strtolower', $prefix));
                    if (!isset($candidates[$key])) {
                        $candidates[$key] = $prefix;
                    }
                }
            }
        }
        return array_values($candidates);
    };

    $startLen = min(4, $accLen);
    for ($k = $startLen; $k <= $accLen; $k++) {
        $matches = $findCandidatesByTail($k);
        if (count($matches) === 1) {
            return implode(', ', $matches[0]);
        }
        if (count($matches) === 0) {
            return null;
        }
        // Multiple distinct paths share the same k tail layers -> expand to k + 1 if available
    }

    // Still ambiguous after checking all available layers -> fail closed
    return null;
}

function tryRestoreSessionFromRememberCookie() {
    if (isset($_SESSION['user_id'])) return true;
    if (empty($_COOKIE['remember_me'])) return false;
    $parts = explode(':', $_COOKIE['remember_me'], 2);
    if (count($parts) !== 2) return false;
    list($selector, $validator) = $parts;
    if ($selector === '' || $validator === '') return false;

    $conn = getDbConnection();
    if (!$conn || $conn->connect_error) return false;
    $stmt = $conn->prepare('SELECT user_id, token_hash, ua_hash, expires FROM user_remember_tokens WHERE selector = ? LIMIT 1');
    if (!$stmt) { $conn->close(); return false; }
    $stmt->bind_param('s', $selector);
    if (!$stmt->execute()) { $stmt->close(); $conn->close(); return false; }
    $res = $stmt->get_result();
    $row = $res ? $res->fetch_assoc() : null;
    $stmt->close();
    if (!$row || strtotime($row['expires']) < time()) { $conn->close(); return false; }
    $ua = isset($_SERVER['HTTP_USER_AGENT']) ? $_SERVER['HTTP_USER_AGENT'] : '';
    if (!hash_equals($row['ua_hash'], hash('sha256', $ua))) { $conn->close(); return false; }
    if (!hash_equals($row['token_hash'], hash('sha256', $validator))) { $conn->close(); return false; }

    $uid = (int)$row['user_id'];
    $_SESSION['user_id'] = $uid;
    $u = $conn->query('SELECT username, role FROM users WHERE id = ' . $uid . ' LIMIT 1');
    if ($u && ($ur = $u->fetch_assoc())) {
        $_SESSION['username'] = $ur['username'];
        $_SESSION['user_role'] = $ur['role'] ?? 'clk';
    }
    $conn->close();
    return true;
}

// Attempt persistent login restoration if PHP session expired but remember_me cookie is valid
tryRestoreSessionFromRememberCookie();

function isAuthorizedToSave($updatedData, $csvFilePath) {
    if (!isset($_SESSION['user_id'])) return false;
    if (isset($_SESSION['user_role']) && $_SESSION['user_role'] === 'admin') return true;
    
    // Fetch user access settings once from DB
    $conn = getDbConnection();
    if (!$conn || $conn->connect_error) return false;
    $user_id = (int)$_SESSION['user_id'];
    $stmt = $conn->prepare('SELECT role, data_access, data_access_mode, data_access_anchor FROM users WHERE id = ?');
    if (!$stmt) { $conn->close(); return false; }
    $stmt->bind_param('i', $user_id);
    $stmt->execute();
    $res = $stmt->get_result();
    $user = $res ? $res->fetch_assoc() : null;
    $stmt->close();
    $conn->close();
    
    if (!$user) return false;
    if (($user['role'] ?? '') === 'admin') {
        $_SESSION['user_role'] = 'admin';
        return true;
    }

    $visibleSet = getVisibleArmyNos($csvFilePath, $user);
    
    // Parse existing CSV to check header columns
    if (!file_exists($csvFilePath)) return true;
    $existingRows = [];
    if (($handle = fopen($csvFilePath, 'r')) !== false) {
        while (($row = fgetcsv($handle)) !== false) {
            $existingRows[] = $row;
        }
        fclose($handle);
    }
    if (empty($existingRows)) return true;
    
    $header = array_map(function($v) { return trim(preg_replace('/^\xEF\xBB\xBF/', '', (string)$v)); }, $existingRows[0]);
    $hdrLow = array_map('strtolower', $header);
    $idxArmy = array_search('army no', $hdrLow);
    $idxPosting = array_search('posting', $hdrLow);
    if ($idxArmy === false) return false;
    
    $incomingByArmy = [];
    foreach ($updatedData as $r) {
        $army = isset($r['Army No']) ? trim((string)$r['Army No']) : '';
        if ($army !== '') $incomingByArmy[$army] = $r;
    }
    
    $existingArmySet = [];
    // Compare existing rows
    for ($i = 1; $i < count($existingRows); $i++) {
        $origRow = $existingRows[$i];
        if (count($origRow) < 2) continue;
        
        $origArmy = isset($origRow[$idxArmy]) ? trim($origRow[$idxArmy]) : '';
        if ($origArmy === '') continue;
        $existingArmySet[$origArmy] = true;
        
        if (!isset($visibleSet[$origArmy])) {
            if (!isset($incomingByArmy[$origArmy])) return false; // deleted a non-visible row
            $incomingRow = $incomingByArmy[$origArmy];
            foreach ($header as $colIdx => $colName) {
                $colLower = strtolower($colName);
                // Skip auto-managed columns (Ser and auto-calculated Posting)
                if ($colLower === 'ser' || $colLower === 'posting') continue;
                $origVal = isset($origRow[$colIdx]) ? trim(str_replace(["\r\n", "\r"], "\n", (string)$origRow[$colIdx])) : '';
                $incomingVal = isset($incomingRow[$colName]) ? trim(str_replace(["\r\n", "\r"], "\n", (string)$incomingRow[$colName])) : '';
                if ($origVal !== $incomingVal) {
                    return false; // modified a non-visible row
                }
            }
        }
    }
    
    $dataAccess = trim($user['data_access'] ?? '');
    $dataAccessMode = trim($user['data_access_mode'] ?? 'path');
    $effectiveAccess = ($dataAccessMode === 'path' && $dataAccess !== '')
        ? resolveEffectivePathAccess($dataAccess, $existingRows, $idxPosting)
        : $dataAccess;
    $accSegs = ($effectiveAccess !== null && $effectiveAccess !== '') ? splitPath($effectiveAccess) : [];

    // Check added rows
    foreach ($updatedData as $r) {
        $army = isset($r['Army No']) ? trim((string)$r['Army No']) : '';
        if ($army === '') continue;
        
        if (!isset($existingArmySet[$army])) {
            $managerId = isset($r['ManagerID']) ? trim((string)$r['ManagerID']) : '';
            if ($dataAccessMode === 'path') {
                // Allow if placed under a visible manager OR if Posting falls within effectiveAccess
                if ($managerId !== '' && isset($visibleSet[$managerId])) {
                    continue;
                }
                if (count($accSegs) === 0) return false;
                $posting = isset($r['Posting']) ? trim((string)$r['Posting']) : '';
                $postSegs = splitPath($posting);
                $matches = true;
                if (count($postSegs) < count($accSegs)) {
                    $matches = false;
                } else {
                    for ($i = 0; $i < count($accSegs); $i++) {
                        if (strtolower($postSegs[$i] ?? '') !== strtolower($accSegs[$i] ?? '')) {
                            $matches = false;
                            break;
                        }
                    }
                }
                if (!$matches) return false;
            } else if ($dataAccessMode === 'node') {
                if ($managerId === '' || !isset($visibleSet[$managerId])) {
                    return false;
                }
            }
        }
    }
    return true;
}



// Define the path to your database.csv file
// IMPORTANT: Ensure this path is correct relative to save_data.php
$csvFilePath = __DIR__ . '/database.csv';
$imagesDir = __DIR__ . '/images/';
$profilePhotoDir = __DIR__ . '/images/Profile_Photo/';

// Canonical headers order used by the app (kept in sync with app.js)
// IMPORTANT: Do NOT change, reorder, or insert into the existing column sequence below.
// The sequence of these columns is used in multiple places across the app and linked Excel/CSV files.
// Any new data field/column MUST be appended at the very right (end of the array) so existing
// columns are not shifted and linked data is not corrupted.
$CANONICAL_HEADERS = [
    "Ser","Army No","Rank","Name","Appt","Unit Appt","Prev Unit","Arms",
    "Course/Batch","Date of Birth","Gender","Joined Army","Retd Dt","Dist","House",
    "Marital Status","Children","Posting","Qual","Course","Cadre","IPFT","RET","Med","Passport No","Med Cat","Flt No",
    "Pers Mobile","Family Mobile","Blood Gp","Specialist","ManagerID","Rmk","Photo","RelationType","Email","Religion","Punishment"
];

// Perform in-place CSV conversion when requested explicitly
if (isset($_GET['action']) && $_GET['action'] === 'convert') {
    if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || $_SESSION['user_role'] !== 'admin') {
        echo json_encode(['message' => 'Forbidden']);
        http_response_code(403);
        exit();
    }

    if (!file_exists($csvFilePath)) {
        http_response_code(404);
        echo json_encode(['message' => 'database.csv not found']);
        exit();
    }

    $rows = [];
    if (($handle = fopen($csvFilePath, 'r')) !== false) {
        while (($dataRow = fgetcsv($handle)) !== false) {
            $rows[] = $dataRow;
        }
        fclose($handle);
    }

    if (count($rows) === 0) {
        echo json_encode(['message' => 'CSV is empty; nothing to convert']);
        exit();
    }

    // Build header index map (trim BOM and spaces)
    $header = array_map(function($h) { return trim(preg_replace('/^\xEF\xBB\xBF/', '', $h)); }, $rows[0]);
    $idx = [];
    foreach ($header as $i => $name) { $idx[$name] = $i; }

    // Helper to get value strictly by canonical key (no legacy fallbacks)
    $getVal = function($row, $key) use ($idx) {
        if (isset($idx[$key])) {
            $v = $row[$idx[$key]] ?? '';
            return is_string($v) ? trim($v) : $v;
        }
        return '';
    };

    // Build new data with canonical headers only
    $newRows = [];
    $newRows[] = $CANONICAL_HEADERS; // header line
    for ($r = 1; $r < count($rows); $r++) {
        $row = $rows[$r];
        // skip entirely empty lines
        $joined = implode('', array_map('strval', $row));
        if (trim($joined) === '') continue;
        $new = [];
        foreach ($CANONICAL_HEADERS as $h) {
            $new[] = $getVal($row, $h);
        }
        $newRows[] = $new;
    }

    // Write back to CSV
    $fp = fopen($csvFilePath, 'w');
    if ($fp === false) {
        http_response_code(500);
        echo json_encode(['message' => 'Failed to open CSV for writing']);
        exit();
    }
    // Output header
    fputcsv($fp, $CANONICAL_HEADERS);
    // Output data rows
    for ($i = 1; $i < count($newRows); $i++) {
        fputcsv($fp, $newRows[$i]);
    }
    fclose($fp);

    echo json_encode(['message' => 'Conversion completed successfully']);
    http_response_code(200);
    exit();
}

// Check if this is a photo upload request
if (isset($_FILES['photo']) && isset($_POST['allData'])) {
    $allData = json_decode($_POST['allData'], true);
    if (!isset($_SESSION['user_id']) || !isAuthorizedToSave($allData, $csvFilePath)) {
        echo json_encode(['message' => 'Forbidden']);
        http_response_code(403);
        exit();
    }
    // Handle photo upload with data save

    $photoFile = $_FILES['photo'];
    $allData = json_decode($_POST['allData'], true);
    
    // Validate photo upload
    $allowedTypes = [
        'image/jpeg','image/jpg','image/png','image/heic','image/heif','image/webp',
        // Some RAW formats may upload with generic octet-stream; we still limit by size and extension
        'application/octet-stream'
    ];
    $fileType = $photoFile['type'];
    $fileSize = $photoFile['size'];
    $maxSize = 100 * 1024 * 1024; // 100MB
    
    if (!in_array($fileType, $allowedTypes)) {
        echo json_encode(['message' => 'Invalid file type. Allowed: JPG, JPEG, PNG, HEIC/HEIF, WEBP, or RAW containers.']);
        http_response_code(400);
        exit();
    }
    
    if ($fileSize > $maxSize) {
        echo json_encode(['message' => 'File size exceeds 100MB limit.']);
        http_response_code(400);
        exit();
    }
    
    // Create images and Profile_Photo directories if they don't exist
    if (!is_dir($imagesDir)) {
        mkdir($imagesDir, 0755, true);
    }
    if (!is_dir($profilePhotoDir)) {
        mkdir($profilePhotoDir, 0755, true);
    }
    
    // Get the Army No from the data to find and delete old photo
    $profileData = json_decode($_POST['profileData'], true);
    $armyNo = $profileData['Army No'] ?? 'unknown';
    
    // Delete old profile photo if it exists
    $oldPhotoPath = '';
    foreach ($allData as $person) {
        if ($person['Army No'] === $armyNo && !empty($person['Photo'])) {
            $oldPhotoPath = __DIR__ . '/' . $person['Photo'];
            if (file_exists($oldPhotoPath)) {
                unlink($oldPhotoPath);
            }
            break;
        }
    }
    
    // Move uploaded file to Profile_Photo directory
    // Frontend always sends jpeg filename (ArmyNo.jpg) after processing
    $fileName = $photoFile['name'];
    $targetPath = $profilePhotoDir . $fileName;
    
    if (move_uploaded_file($photoFile['tmp_name'], $targetPath)) {
        // Photo uploaded successfully, update the data with correct path
        foreach ($allData as &$person) {
            if ($person['Army No'] === $armyNo) {
                $person['Photo'] = 'images/Profile_Photo/' . $fileName;
                break;
            }
        }
        $updatedData = $allData;
    } else {
        echo json_encode(['message' => 'Failed to upload photo.']);
        http_response_code(500);
        exit();
    }
} else {
    // Handle JSON POST requests
    $jsonData = file_get_contents('php://input');
    $data = json_decode($jsonData, true);
    
    if (json_last_error() !== JSON_ERROR_NONE || !is_array($data)) {
        echo json_encode(['message' => 'Invalid data format.']);
        http_response_code(400);
        exit();
    }
    
    if (isset($data['action']) && $data['action'] === 'update_remark_meta') {
        $army = trim((string)($data['army_no'] ?? ''));
        if ($army !== '') {
            $remarksMetaFile = __DIR__ . '/Resource/remarks_meta.json';
            $meta = [];
            if (file_exists($remarksMetaFile)) {
                $raw = @file_get_contents($remarksMetaFile);
                $meta = json_decode($raw, true) ?: [];
            }
            $ts = isset($data['timestamp']) ? (float)$data['timestamp'] : round(microtime(true) * 1000);
            $meta[$army] = [
                'timestamp' => $ts,
                'updated_at' => date('c')
            ];
            @file_put_contents($remarksMetaFile, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
            echo json_encode(['success' => true]);
            exit();
        }
    } elseif (isset($data['action']) && $data['action'] === 'save_remark') {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $armyNo = trim((string)($data['army_no'] ?? ''));
        $newRemark = trim((string)($data['remark'] ?? ''));
        if ($armyNo === '') {
            echo json_encode(['success' => false, 'message' => 'Missing army_no']);
            http_response_code(400);
            exit();
        }
        $visibleSet = getVisibleArmyNos($csvFilePath);
        if (!isset($visibleSet[$armyNo])) {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        if (!file_exists($csvFilePath)) {
            echo json_encode(['success' => false, 'message' => 'database.csv not found']);
            http_response_code(404);
            exit();
        }
        $rows = [];
        if (($handle = fopen($csvFilePath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) { $rows[] = $row; }
            fclose($handle);
        }
        if (empty($rows)) {
            echo json_encode(['success' => false, 'message' => 'Empty CSV']);
            http_response_code(500);
            exit();
        }
        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim(preg_replace('/^\xEF\xBB\xBF/', '', (string)$v))); }, $header);
        $idxArmy = array_search('army no', $hdrLow);
        $idxRmk = array_search('rmk', $hdrLow);
        if ($idxArmy === false || $idxRmk === false) {
            echo json_encode(['success' => false, 'message' => 'Required columns not found']);
            http_response_code(500);
            exit();
        }
        $found = false;
        $oldRemark = '';
        for ($i = 1; $i < count($rows); $i++) {
            $rArmy = isset($rows[$i][$idxArmy]) ? trim((string)$rows[$i][$idxArmy]) : '';
            if ($rArmy === $armyNo) {
                $oldRemark = isset($rows[$i][$idxRmk]) ? trim((string)$rows[$i][$idxRmk]) : '';
                $rows[$i][$idxRmk] = $newRemark;
                $found = true;
                break;
            }
        }
        if (!$found) {
            echo json_encode(['success' => false, 'message' => 'Army No not found']);
            http_response_code(404);
            exit();
        }
        $fp = fopen($csvFilePath, 'w');
        if ($fp === false) {
            echo json_encode(['success' => false, 'message' => 'Failed to write CSV']);
            http_response_code(500);
            exit();
        }
        foreach ($rows as $row) { fputcsv($fp, $row); }
        fclose($fp);

        // Update remarks_meta.json ONLY if remark actually changed
        $normOld = preg_replace('/\r\n?/', "\n", $oldRemark);
        $normNew = preg_replace('/\r\n?/', "\n", $newRemark);
        $nowMs = round(microtime(true) * 1000);
        $nowIso = date('c');
        $remarksMetaFile = __DIR__ . '/Resource/remarks_meta.json';
        $meta = [];
        if (file_exists($remarksMetaFile)) {
            $raw = @file_get_contents($remarksMetaFile);
            $meta = json_decode($raw, true) ?: [];
        }
        if ($normNew === '') {
            if (isset($meta[$armyNo])) {
                unset($meta[$armyNo]);
                @file_put_contents($remarksMetaFile, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
            }
        } elseif ($normNew !== $normOld) {
            $meta[$armyNo] = [
                'timestamp' => $nowMs,
                'updated_at' => $nowIso
            ];
            @file_put_contents($remarksMetaFile, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        }

        echo json_encode([
            'success' => true,
            'message' => 'Remark updated',
            'timestamp' => ($normNew !== '' ? ($meta[$armyNo]['timestamp'] ?? $nowMs) : 0),
            'updated_at' => ($normNew !== '' ? ($meta[$armyNo]['updated_at'] ?? $nowIso) : '')
        ]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'get_commitments') {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $scope = trim((string)($data['scope'] ?? 'profile'));
        $ownerId = trim((string)($data['owner_id'] ?? ''));
        if ($scope === 'profile') {
            if ($ownerId === '') {
                echo json_encode(['success' => false, 'message' => 'Missing owner_id']);
                http_response_code(400);
                exit();
            }
            $visibleSet = getVisibleArmyNos($csvFilePath);
            if (!isset($visibleSet[$ownerId])) {
                echo json_encode(['success' => false, 'message' => 'Forbidden']);
                http_response_code(403);
                exit();
            }
        }
        $commitFile = __DIR__ . '/Resource/commitments.json';
        $store = ['version' => 1, 'by_person' => [], 'shared' => []];
        if (file_exists($commitFile)) {
            $raw = @file_get_contents($commitFile);
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) $store = array_merge($store, $decoded);
        }
        $list = ($scope === 'profile')
            ? (isset($store['by_person'][$ownerId]) && is_array($store['by_person'][$ownerId]) ? $store['by_person'][$ownerId] : [])
            : (isset($store['shared'][$ownerId ?: $scope]) && is_array($store['shared'][$ownerId ?: $scope]) ? $store['shared'][$ownerId ?: $scope] : []);
        $prefUserKey = (string)$_SESSION['user_id'];
        $userPrefs = (isset($store['user_prefs'][$prefUserKey][$scope]) && is_array($store['user_prefs'][$prefUserKey][$scope]))
            ? array_values($store['user_prefs'][$prefUserKey][$scope])
            : null;
        $viewSettingsKey = 'view_settings_' . $scope;
        $userViewSettings = (isset($store['user_prefs'][$prefUserKey][$viewSettingsKey]) && is_array($store['user_prefs'][$prefUserKey][$viewSettingsKey]))
            ? $store['user_prefs'][$prefUserKey][$viewSettingsKey]
            : null;
        $response = ['success' => true, 'commitments' => array_values($list), 'enabled_categories' => $userPrefs, 'view_settings' => $userViewSettings];
        if ($scope === 'profile' && file_exists($csvFilePath)) {
            if (($fh = @fopen($csvFilePath, 'r')) !== false) {
                $headers = fgetcsv($fh);
                if (is_array($headers)) {
                    $colMap = [];
                    foreach ($headers as $idx => $h) {
                        $colMap[trim((string)$h)] = $idx;
                    }
                    $armyIdx = $colMap['Army No'] ?? -1;
                    if ($armyIdx >= 0) {
                        while (($row = fgetcsv($fh)) !== false) {
                            if (isset($row[$armyIdx]) && trim((string)$row[$armyIdx]) === $ownerId) {
                                $getCol = function($name) use ($colMap, $row) {
                                    return (isset($colMap[$name]) && isset($row[$colMap[$name]])) ? trim((string)$row[$colMap[$name]]) : '';
                                };
                                $response['profile'] = [
                                    'Army No' => $ownerId,
                                    'Name' => $getCol('Name'),
                                    'Rank' => $getCol('Rank'),
                                    'Photo' => $getCol('Photo'),
                                    'Date of Birth' => $getCol('Date of Birth'),
                                    'Joined Army' => $getCol('Joined Army'),
                                    'Retd Dt' => $getCol('Retd Dt')
                                ];
                                break;
                            }
                        }
                    }
                }
                fclose($fh);
            }
        }
        echo json_encode($response);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'save_commitment') {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $scope = trim((string)($data['scope'] ?? 'profile'));
        $ownerId = trim((string)($data['owner_id'] ?? ''));
        $evt = isset($data['commitment']) && is_array($data['commitment']) ? $data['commitment'] : null;
        if (!$evt || trim((string)($evt['title'] ?? '')) === '' || trim((string)($evt['start_date'] ?? '')) === '') {
            echo json_encode(['success' => false, 'message' => 'Title and start date are required']);
            http_response_code(400);
            exit();
        }
        if ($scope === 'profile') {
            if ($ownerId === '') {
                echo json_encode(['success' => false, 'message' => 'Missing owner_id']);
                http_response_code(400);
                exit();
            }
            $visibleSet = getVisibleArmyNos($csvFilePath);
            if (!isset($visibleSet[$ownerId])) {
                echo json_encode(['success' => false, 'message' => 'Forbidden']);
                http_response_code(403);
                exit();
            }
        }
        $commitFile = __DIR__ . '/Resource/commitments.json';
        $store = ['version' => 1, 'by_person' => [], 'shared' => []];
        if (file_exists($commitFile)) {
            $raw = @file_get_contents($commitFile);
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) $store = array_merge($store, $decoded);
        }
        if (!isset($store['by_person']) || !is_array($store['by_person'])) $store['by_person'] = [];
        if (!isset($store['shared']) || !is_array($store['shared'])) $store['shared'] = [];

        $startDate = trim((string)$evt['start_date']);
        $endDate = trim((string)($evt['end_date'] ?? $startDate));
        if ($endDate === '' || $endDate < $startDate) $endDate = $startDate;
        $evtId = trim((string)($evt['id'] ?? ''));
        if ($evtId === '') {
            $evtId = 'cmt_' . bin2hex(random_bytes(6));
        }

        $recordCategory = trim((string)($evt['category'] ?? 'course'));
        $record = [
            'id' => $evtId,
            'title' => trim((string)$evt['title']),
            'category' => $recordCategory,
            'leave_type' => ($recordCategory === 'leave') ? trim((string)($evt['leave_type'] ?? '')) : '',
            'color' => trim((string)($evt['color'] ?? '#4c8bf5')),
            'all_day' => !empty($evt['all_day']),
            'start_date' => $startDate,
            'end_date' => $endDate,
            'start_time' => !empty($evt['all_day']) ? '' : trim((string)($evt['start_time'] ?? '09:00')),
            'end_time' => !empty($evt['all_day']) ? '' : trim((string)($evt['end_time'] ?? '10:00')),
            'location' => trim((string)($evt['location'] ?? '')),
            'notes' => trim((string)($evt['notes'] ?? '')),
            'result' => ($recordCategory === 'course' || $recordCategory === 'cadre') ? trim((string)($evt['result'] ?? '')) : '',
            'position' => ($recordCategory === 'course' || $recordCategory === 'cadre') ? trim((string)($evt['position'] ?? '')) : '',
            'updated_at' => date('c'),
            'updated_by' => (string)($_SESSION['username'] ?? $_SESSION['user_id'] ?? '')
        ];

        $bucketKey = ($scope === 'profile') ? 'by_person' : 'shared';
        $targetKey = ($scope === 'profile') ? $ownerId : ($ownerId ?: $scope);
        if (!isset($store[$bucketKey][$targetKey]) || !is_array($store[$bucketKey][$targetKey])) {
            $store[$bucketKey][$targetKey] = [];
        }
        $updated = false;
        foreach ($store[$bucketKey][$targetKey] as $i => $existing) {
            if (isset($existing['id']) && $existing['id'] === $evtId) {
                $store[$bucketKey][$targetKey][$i] = $record;
                $updated = true;
                break;
            }
        }
        if (!$updated) {
            $store[$bucketKey][$targetKey][] = $record;
        }
        @mkdir(dirname($commitFile), 0755, true);
        if (@file_put_contents($commitFile, json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX) === false) {
            echo json_encode(['success' => false, 'message' => 'Failed to save commitment']);
            http_response_code(500);
            exit();
        }
        echo json_encode(['success' => true, 'commitment' => $record, 'commitments' => array_values($store[$bucketKey][$targetKey])]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'save_calendar_prefs') {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $scope = trim((string)($data['scope'] ?? 'profile'));
        $cats = isset($data['enabled_categories']) && is_array($data['enabled_categories'])
            ? array_values(array_map('strval', $data['enabled_categories']))
            : [];
        $commitFile = __DIR__ . '/Resource/commitments.json';
        $store = ['version' => 1, 'by_person' => [], 'shared' => [], 'user_prefs' => []];
        if (file_exists($commitFile)) {
            $raw = @file_get_contents($commitFile);
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) $store = array_merge($store, $decoded);
        }
        if (!isset($store['user_prefs']) || !is_array($store['user_prefs'])) $store['user_prefs'] = [];
        $prefUserKey = (string)$_SESSION['user_id'];
        if (!isset($store['user_prefs'][$prefUserKey]) || !is_array($store['user_prefs'][$prefUserKey])) {
            $store['user_prefs'][$prefUserKey] = [];
        }
        if (isset($data['enabled_categories']) && is_array($data['enabled_categories'])) {
            $store['user_prefs'][$prefUserKey][$scope] = array_values(array_map('strval', $data['enabled_categories']));
        }
        if (isset($data['view_settings']) && is_array($data['view_settings'])) {
            $store['user_prefs'][$prefUserKey]['view_settings_' . $scope] = $data['view_settings'];
        }
        @mkdir(dirname($commitFile), 0755, true);
        @file_put_contents($commitFile, json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
        echo json_encode([
            'success' => true,
            'enabled_categories' => $store['user_prefs'][$prefUserKey][$scope] ?? null,
            'view_settings' => $store['user_prefs'][$prefUserKey]['view_settings_' . $scope] ?? null
        ]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'delete_commitment') {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $scope = trim((string)($data['scope'] ?? 'profile'));
        $ownerId = trim((string)($data['owner_id'] ?? ''));
        $evtId = trim((string)($data['id'] ?? ''));
        if ($evtId === '') {
            echo json_encode(['success' => false, 'message' => 'Missing commitment id']);
            http_response_code(400);
            exit();
        }
        if ($scope === 'profile') {
            if ($ownerId === '') {
                echo json_encode(['success' => false, 'message' => 'Missing owner_id']);
                http_response_code(400);
                exit();
            }
            $visibleSet = getVisibleArmyNos($csvFilePath);
            if (!isset($visibleSet[$ownerId])) {
                echo json_encode(['success' => false, 'message' => 'Forbidden']);
                http_response_code(403);
                exit();
            }
        }
        $commitFile = __DIR__ . '/Resource/commitments.json';
        $store = ['version' => 1, 'by_person' => [], 'shared' => []];
        if (file_exists($commitFile)) {
            $raw = @file_get_contents($commitFile);
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) $store = array_merge($store, $decoded);
        }
        $bucketKey = ($scope === 'profile') ? 'by_person' : 'shared';
        $targetKey = ($scope === 'profile') ? $ownerId : ($ownerId ?: $scope);
        $list = isset($store[$bucketKey][$targetKey]) && is_array($store[$bucketKey][$targetKey]) ? $store[$bucketKey][$targetKey] : [];
        $newList = array_values(array_filter($list, function($item) use ($evtId) {
            return !isset($item['id']) || $item['id'] !== $evtId;
        }));
        $store[$bucketKey][$targetKey] = $newList;
        @file_put_contents($commitFile, json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX);
        echo json_encode(['success' => true, 'commitments' => $newList]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'get_leave_state') {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['success' => false, 'message' => 'Not authenticated']);
            http_response_code(403);
            exit();
        }
        $targetDate = trim((string)($data['date'] ?? ''));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $targetDate)) {
            $targetDate = date('Y-m-d');
        }
        $targetTs = strtotime($targetDate . ' 00:00:00 UTC');

        $visibleSet = getVisibleArmyNos($csvFilePath);
        $leaveTypes = ['P Lve', 'C Lve', 'Weekend', 'R Lve', 'Joining Lve'];
        $leaveColors = [
            'P Lve' => '#1f7a4c',
            'C Lve' => '#2e9b6b',
            'Weekend' => '#65a30d',
            'R Lve' => '#48b878',
            'Joining Lve' => '#196e63',
            'Other' => '#64748b'
        ];

        $resolveLeaveBucket = function($rawType, $title) use ($leaveTypes) {
            $t = trim((string)$rawType);
            if ($t !== '') {
                foreach ($leaveTypes as $lt) {
                    if (strcasecmp($t, $lt) === 0) return [$lt, $lt];
                }
            }
            $probe = ($t !== '') ? $t : trim((string)$title);
            if ($probe !== '') {
                if (preg_match('/\b(p\s*lve|p\s*leave|pl|privilege)\b/i', $probe)) return ['P Lve', 'P Lve'];
                if (preg_match('/\b(c\s*lve|c\s*leave|cl|casual)\b/i', $probe)) return ['C Lve', 'C Lve'];
                if (preg_match('/\b(weekend|wknd|w\/e)\b/i', $probe)) return ['Weekend', 'Weekend'];
                if (preg_match('/\b(r\s*lve|r\s*leave|rl|recreation)\b/i', $probe)) return ['R Lve', 'R Lve'];
                if (preg_match('/\b(joining|j\s*lve|j\s*leave|jl)\b/i', $probe)) return ['Joining Lve', 'Joining Lve'];
            }
            return ['Other', ($t !== '' ? $t : 'Leave')];
        };

        $classifyRankGroup = function($rankStr) {
            $cleaned = preg_replace('/\([^)]*\)/', ' ', (string)$rankStr);
            $cleaned = strtolower($cleaned);
            $cleaned = preg_replace('/[._-]+/', ' ', $cleaned);
            $cleaned = trim(preg_replace('/\s+/', ' ', $cleaned));
            if ($cleaned === '') return 'or';
            $jcoRanks = [
                'jco', 'junior commissioned officer',
                'wo', 'warrant officer',
                'swo', 'senior warrant officer',
                'mwo', 'master warrant officer',
                'hon lt', 'hony lt', 'honorary lt', 'honorary lieutenant',
                'hon capt', 'hony capt', 'hon cpt', 'hony cpt', 'honorary capt', 'honorary captain'
            ];
            if (in_array($cleaned, $jcoRanks, true)) return 'jco';
            $officerRanks = [
                '2lt', '2 lt', '2nd lt', '2nd lieutenant', 'second lieutenant',
                'lt', 'lieut', 'lieutenant',
                'capt', 'cpt', 'captain',
                'maj', 'major',
                'lt col', 'ltcol', 'lieut col', 'lieutenant colonel',
                'col', 'colonel',
                'brig', 'brig gen', 'bgen', 'brigadier', 'brigadier general',
                'maj gen', 'mgen', 'major general',
                'lt gen', 'lgen', 'lieut gen', 'lieutenant general',
                'gen', 'general'
            ];
            if (in_array($cleaned, $officerRanks, true)) return 'officers';
            return 'or';
        };

        $extractBaseRank = function($rankStr) {
            $r = trim((string)$rankStr);
            if ($r === '') return 'Unknown';
            if (strcasecmp($r, 'NC(E)') === 0) return 'NC(E)';
            $base = trim(preg_replace('/\s*\([^)]*\)\s*/', ' ', $r));
            $base = trim(preg_replace('/\s+/', ' ', $base));
            return $base !== '' ? $base : $r;
        };

        $rankOrder = function($rank) {
            $norm = strtolower(trim(preg_replace('/[._\s-]+/', ' ', (string)$rank)));
            $map = [
                'gen' => 1, 'general' => 1,
                'lt gen' => 2, 'lieutenant general' => 2,
                'maj gen' => 3, 'major general' => 3,
                'brig gen' => 4, 'brig' => 4, 'brigadier general' => 4,
                'col' => 5, 'colonel' => 5,
                'lt col' => 6, 'lieutenant colonel' => 6,
                'maj' => 7, 'major' => 7,
                'capt' => 8, 'cpt' => 8, 'captain' => 8,
                'lt' => 9, 'lieutenant' => 9,
                '2lt' => 10, '2nd lt' => 10, 'second lieutenant' => 10,
                'hon capt' => 11, 'hony capt' => 11, 'honorary captain' => 11,
                'hon lt' => 12, 'hony lt' => 12, 'honorary lieutenant' => 12,
                'mwo' => 13, 'master warrant officer' => 13,
                'swo' => 14, 'senior warrant officer' => 14,
                'wo' => 15, 'warrant officer' => 15,
                'sgt' => 16, 'sergeant' => 16,
                'cpl' => 17, 'corporal' => 17,
                'lcpl' => 18, 'lance corporal' => 18,
                'snk' => 19, 'sainik' => 19,
                'nc(e)' => 20, 'nce' => 20,
                'civil' => 21,
                'new' => 22,
                'hobby' => 23
            ];
            return $map[$norm] ?? 99;
        };

        // Load commitments indexed case-insensitively by Army No
        $commitFile = __DIR__ . '/Resource/commitments.json';
        $byPersonNorm = [];
        if (file_exists($commitFile)) {
            $raw = @file_get_contents($commitFile);
            $decoded = json_decode($raw, true);
            if (is_array($decoded) && isset($decoded['by_person']) && is_array($decoded['by_person'])) {
                foreach ($decoded['by_person'] as $pid => $evts) {
                    if (!is_array($evts)) continue;
                    $byPersonNorm[strtolower(trim((string)$pid))] = $evts;
                }
            }
        }

        // Load visible personnel from database.csv
        $initCounts = function() use ($leaveTypes) {
            $arr = [];
            foreach ($leaveTypes as $lt) $arr[$lt] = 0;
            $arr['Other'] = 0;
            return $arr;
        };

        $totalVisible = 0;
        $totalAbsent = 0;
        $totalByLeave = $initCounts();
        $rankMap = [];
        $groupMap = [
            'officers' => ['id' => 'officers', 'label' => 'Officer', 'order' => 1, 'total' => 0, 'present' => 0, 'absent' => 0, 'by_leave_type' => $initCounts()],
            'jco'      => ['id' => 'jco',      'label' => 'JCO',     'order' => 2, 'total' => 0, 'present' => 0, 'absent' => 0, 'by_leave_type' => $initCounts()],
            'or'       => ['id' => 'or',       'label' => 'OR',      'order' => 3, 'total' => 0, 'present' => 0, 'absent' => 0, 'by_leave_type' => $initCounts()]
        ];
        $onLeaveList = [];
        $leaveSeniorityList = [];
        $seenArmyNos = [];

        if (!empty($visibleSet) && file_exists($csvFilePath) && ($fh = @fopen($csvFilePath, 'r')) !== false) {
            $headers = fgetcsv($fh);
            if (is_array($headers)) {
                $colMap = [];
                foreach ($headers as $idx => $h) {
                    $cleanH = strtolower(trim(preg_replace('/^\xEF\xBB\xBF/', '', (string)$h)));
                    $colMap[$cleanH] = $idx;
                }
                $getCol = function($row, $name) use ($colMap) {
                    $key = strtolower($name);
                    return (isset($colMap[$key]) && isset($row[$colMap[$key]])) ? trim((string)$row[$colMap[$key]]) : '';
                };

                while (($row = fgetcsv($fh)) !== false) {
                    $armyNo = $getCol($row, 'Army No');
                    if ($armyNo === '' || !isset($visibleSet[$armyNo])) continue;
                    $armyKey = strtolower($armyNo);
                    if (isset($seenArmyNos[$armyKey])) continue;
                    $seenArmyNos[$armyKey] = true;

                    $rawRank = $getCol($row, 'Rank');
                    $baseRank = $extractBaseRank($rawRank);
                    $grpId = $classifyRankGroup($rawRank);
                    $name = $getCol($row, 'Name');
                    $appt = $getCol($row, 'Appt');
                    $posting = $getCol($row, 'Posting');
                    $photo = $getCol($row, 'Photo');
                    $mobile = $getCol($row, 'Pers Mobile');

                    if (!isset($rankMap[$baseRank])) {
                        $rankMap[$baseRank] = [
                            'rank' => $baseRank,
                            'group' => $grpId,
                            'order' => $rankOrder($baseRank),
                            'total' => 0,
                            'present' => 0,
                            'absent' => 0,
                            'by_leave_type' => $initCounts()
                        ];
                    }

                    $totalVisible++;
                    $rankMap[$baseRank]['total']++;
                    $groupMap[$grpId]['total']++;

                    // Find active leave events for targetDate and most recent past leave for Leave Seniority
                    $personEvents = $byPersonNorm[$armyKey] ?? [];
                    $activeLeaves = [];
                    $lastPastLeave = null;
                    $lastPastEnd = '';
                    $nextFutureLeave = null;
                    $nextFutureStart = '';
                    foreach ($personEvents as $evt) {
                        if (!is_array($evt)) continue;
                        $cat = strtolower(trim((string)($evt['category'] ?? '')));
                        if ($cat !== 'leave') continue;
                        $sDate = trim((string)($evt['start_date'] ?? ''));
                        $eDate = trim((string)($evt['end_date'] ?? $sDate));
                        if ($sDate === '') continue;
                        if ($eDate === '' || $eDate < $sDate) $eDate = $sDate;
                        if ($sDate <= $targetDate && $eDate >= $targetDate) {
                            $activeLeaves[] = $evt;
                        } elseif ($eDate < $targetDate) {
                            if ($lastPastEnd === '' || $eDate > $lastPastEnd) {
                                $lastPastEnd = $eDate;
                                $lastPastLeave = $evt;
                            }
                        } elseif ($sDate > $targetDate) {
                            if ($nextFutureStart === '' || $sDate < $nextFutureStart) {
                                $nextFutureStart = $sDate;
                                $nextFutureLeave = $evt;
                            }
                        }
                    }

                    $senLastStart = '';
                    $senLastEnd = '';
                    $senLastType = '';
                    $senLastBucket = '';
                    $senDaysPassed = null;
                    $senColor = '#64748b';
                    if ($lastPastLeave !== null && $lastPastEnd !== '') {
                        $senLastStart = trim((string)($lastPastLeave['start_date'] ?? $lastPastEnd));
                        $senLastEnd = $lastPastEnd;
                        list($senLastBucket, $senLastType) = $resolveLeaveBucket($lastPastLeave['leave_type'] ?? '', $lastPastLeave['title'] ?? '');
                        $senColor = $leaveColors[$senLastBucket] ?? '#2e9b6b';
                        $endTs = strtotime($senLastEnd . ' 00:00:00 UTC');
                        if ($endTs && $targetTs) {
                            $senDaysPassed = max(0, (int)floor(($targetTs - $endTs) / 86400));
                        }
                    }
                    $senNextStart = '';
                    $senNextType = '';
                    if ($nextFutureLeave !== null && $nextFutureStart !== '') {
                        $senNextStart = $nextFutureStart;
                        list($_nb, $senNextType) = $resolveLeaveBucket($nextFutureLeave['leave_type'] ?? '', $nextFutureLeave['title'] ?? '');
                    }
                    $leaveSeniorityList[] = [
                        'army_no' => $armyNo,
                        'name' => $name,
                        'rank' => $rawRank !== '' ? $rawRank : $baseRank,
                        'base_rank' => $baseRank,
                        'rank_group' => $grpId,
                        'rank_order' => $rankOrder($baseRank),
                        'appt' => $appt,
                        'posting' => $posting,
                        'photo' => $photo,
                        'currently_on_leave' => !empty($activeLeaves),
                        'last_leave_start' => $senLastStart,
                        'last_leave_end' => $senLastEnd,
                        'last_leave_type' => $senLastType,
                        'last_leave_color' => $senColor,
                        'days_passed' => $senDaysPassed,
                        'next_leave_start' => $senNextStart,
                        'next_leave_type' => $senNextType
                    ];

                    if (!empty($activeLeaves)) {
                        $totalAbsent++;
                        $rankMap[$baseRank]['absent']++;
                        $groupMap[$grpId]['absent']++;

                        // Use the first active leave for primary headcount bucket so totals reconcile cleanly
                        $primaryBucket = null;
                        foreach ($activeLeaves as $evIdx => $evt) {
                            $sDate = trim((string)($evt['start_date'] ?? ''));
                            $eDate = trim((string)($evt['end_date'] ?? $sDate));
                            if ($eDate === '' || $eDate < $sDate) $eDate = $sDate;
                            $title = trim((string)($evt['title'] ?? ''));
                            list($bucket, $displayLabel) = $resolveLeaveBucket($evt['leave_type'] ?? '', $title);
                            if ($evIdx === 0) {
                                $primaryBucket = $bucket;
                                $totalByLeave[$bucket]++;
                                $rankMap[$baseRank]['by_leave_type'][$bucket]++;
                                $groupMap[$grpId]['by_leave_type'][$bucket]++;
                            }
                            $sTs = strtotime($sDate . ' 00:00:00 UTC');
                            $eTs = strtotime($eDate . ' 00:00:00 UTC');
                            $totalDays = ($sTs && $eTs) ? (int)floor(($eTs - $sTs) / 86400) + 1 : 1;
                            $daysLeft = ($eTs && $targetTs) ? (int)floor(($eTs - $targetTs) / 86400) + 1 : 1;
                            $color = trim((string)($evt['color'] ?? ''));
                            if ($color === '' || isset($leaveColors[$bucket])) {
                                $color = $leaveColors[$bucket] ?? ($color !== '' ? $color : '#2e9b6b');
                            }
                            $onLeaveList[] = [
                                'army_no' => $armyNo,
                                'name' => $name,
                                'rank' => $rawRank !== '' ? $rawRank : $baseRank,
                                'base_rank' => $baseRank,
                                'rank_group' => $grpId,
                                'rank_order' => $rankOrder($baseRank),
                                'appt' => $appt,
                                'posting' => $posting,
                                'photo' => $photo,
                                'mobile' => $mobile,
                                'leave_bucket' => $bucket,
                                'leave_type' => $displayLabel,
                                'color' => $color,
                                'title' => $title,
                                'start_date' => $sDate,
                                'end_date' => $eDate,
                                'total_days' => $totalDays,
                                'days_left' => $daysLeft,
                                'location' => trim((string)($evt['location'] ?? '')),
                                'notes' => trim((string)($evt['notes'] ?? '')),
                                'is_additional' => ($evIdx > 0)
                            ];
                        }
                    } else {
                        $rankMap[$baseRank]['present']++;
                        $groupMap[$grpId]['present']++;
                    }
                }
            }
            fclose($fh);
        }

        $rankRows = array_values($rankMap);
        usort($rankRows, function($a, $b) {
            if ($a['order'] !== $b['order']) return $a['order'] - $b['order'];
            return strcasecmp($a['rank'], $b['rank']);
        });
        $groupRows = array_values($groupMap);
        usort($groupRows, function($a, $b) { return $a['order'] - $b['order']; });
        usort($onLeaveList, function($a, $b) {
            if ($a['rank_order'] !== $b['rank_order']) return $a['rank_order'] - $b['rank_order'];
            if ($a['end_date'] !== $b['end_date']) return strcmp($a['end_date'], $b['end_date']);
            return strcasecmp($a['name'], $b['name']);
        });

        usort($leaveSeniorityList, function($a, $b) {
            // Currently not on leave first, then no-leave-record first, then oldest last_leave_end (most days passed)
            if ($a['currently_on_leave'] !== $b['currently_on_leave']) {
                return $a['currently_on_leave'] ? 1 : -1;
            }
            $aHas = ($a['last_leave_end'] !== '');
            $bHas = ($b['last_leave_end'] !== '');
            if (!$aHas && $bHas) return -1;
            if ($aHas && !$bHas) return 1;
            if ($aHas && $bHas && $a['last_leave_end'] !== $b['last_leave_end']) {
                return strcmp($a['last_leave_end'], $b['last_leave_end']);
            }
            if ($a['rank_order'] !== $b['rank_order']) return $a['rank_order'] - $b['rank_order'];
            return strcasecmp($a['name'], $b['name']);
        });

        $payload = [
            'success' => true,
            'date' => $targetDate,
            'leave_types' => $leaveTypes,
            'leave_colors' => $leaveColors,
            'has_other' => ($totalByLeave['Other'] > 0),
            'summary' => [
                'total' => $totalVisible,
                'present' => max(0, $totalVisible - $totalAbsent),
                'absent' => $totalAbsent,
                'by_leave_type' => $totalByLeave
            ],
            'rank_rows' => $rankRows,
            'rank_groups' => $groupRows,
            'on_leave' => $onLeaveList,
            'leave_seniority' => $leaveSeniorityList
        ];
        $jsonFlags = defined('JSON_INVALID_UTF8_SUBSTITUTE') ? JSON_INVALID_UTF8_SUBSTITUTE : 0;
        $jsonOut = json_encode($payload, $jsonFlags);
        http_response_code(200);
        if ($jsonOut === false) {
            echo json_encode(['success' => false, 'message' => 'JSON encode error: ' . json_last_error_msg()]);
        } else {
            echo $jsonOut;
        }
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'get_remarks_meta') {
        $remarksMetaFile = __DIR__ . '/Resource/remarks_meta.json';
        if (file_exists($remarksMetaFile)) {
            echo file_get_contents($remarksMetaFile);
        } else {
            echo json_encode(new stdClass());
        }
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'delete_photo') {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $visibleSet = getVisibleArmyNos($csvFilePath);
        $armyNo = trim((string)($data['army_no'] ?? ''));
        if (!isset($visibleSet[$armyNo])) {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        if ($armyNo === '') {
            echo json_encode(['success' => false, 'message' => 'Missing army_no']);
            http_response_code(400);
            exit();
        }

        if (!file_exists($csvFilePath)) {
            echo json_encode(['success' => false, 'message' => 'database.csv not found']);
            http_response_code(404);
            exit();
        }

        // Load CSV
        $rows = [];
        if (($handle = fopen($csvFilePath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) { $rows[] = $row; }
            fclose($handle);
        }
        if (empty($rows)) {
            echo json_encode(['success' => false, 'message' => 'Empty CSV']);
            http_response_code(500);
            exit();
        }

        $header = $rows[0];
        // Build header index map (trim and lowercase)
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idxArmy = array_search('army no', $hdrLow);
        $idxPhoto = array_search('photo', $hdrLow);
        if ($idxArmy === false || $idxPhoto === false) {
            echo json_encode(['success' => false, 'message' => 'Required columns not found']);
            http_response_code(500);
            exit();
        }

        $found = false;
        $photoRel = '';
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            $rArmy = isset($r[$idxArmy]) ? trim((string)$r[$idxArmy]) : '';
            if ($rArmy === $armyNo) {
                // capture existing photo path
                $photoRel = isset($r[$idxPhoto]) ? trim((string)$r[$idxPhoto]) : '';
                $rows[$i][$idxPhoto] = '';
                $found = true;
                break;
            }
        }
        if (!$found) {
            echo json_encode(['success' => false, 'message' => 'Army No not found']);
            http_response_code(404);
            exit();
        }

        // Delete file on disk if present and under images/
        if ($photoRel !== '') {
            $fullPath = realpath(__DIR__ . '/' . $photoRel);
            $imagesRoot = realpath($imagesDir);
            // Safety: ensure path is inside images directory
            if ($fullPath && $imagesRoot && strpos($fullPath, $imagesRoot) === 0) {
                if (file_exists($fullPath)) { @unlink($fullPath); }
            }
        }

        // Write CSV back
        $fp = fopen($csvFilePath, 'w');
        if ($fp === false) {
            echo json_encode(['success' => false, 'message' => 'Failed to write CSV']);
            http_response_code(500);
            exit();
        }
        foreach ($rows as $row) { fputcsv($fp, $row); }
        fclose($fp);

        echo json_encode(['success' => true, 'message' => 'Photo deleted']);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'save_feedback') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['username'])) {
            echo json_encode(['success' => false, 'message' => 'Not authenticated']);
            http_response_code(401);
            exit();
        }

        $feedbackCsvPath = __DIR__ . '/feedback.csv';
        $name = trim((string)($data['name'] ?? ''));
        $type = trim((string)($data['type'] ?? ''));
        $subject = trim((string)($data['subject'] ?? ''));
        $details = trim((string)($data['details'] ?? ''));

        if ($name === '' || $type === '' || $subject === '' || $details === '') {
            echo json_encode(['success' => false, 'message' => 'Missing required fields']);
            http_response_code(400);
            exit();
        }

        // Ensure CSV has headers
        $EOL = "\r\n";
        $headers = ['serial','username','user_id','name','type','subject','details','date','time','admin_reply'];
        if (!file_exists($feedbackCsvPath) || filesize($feedbackCsvPath) === 0) {
            $fpInit = fopen($feedbackCsvPath, 'w');
            if ($fpInit === false) {
                echo json_encode(['success' => false, 'message' => 'Failed to create feedback file']);
                http_response_code(500);
                exit();
            }
            if (version_compare(PHP_VERSION, '8.1.0', '>=')) {
                fputcsv($fpInit, $headers, ',', '"', '\\', "\r\n");
            } else {
                fputcsv($fpInit, $headers);
            }
            fclose($fpInit);
        }

        // Determine next serial
        $nextSerial = 1;
        $rows = [];
        if (($h = fopen($feedbackCsvPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (!empty($rows)) {
            $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $rows[0]);
            $idxSerial = array_search('serial', $hdrLow);
            if ($idxSerial !== false) {
                $max = 0;
                for ($i = 1; $i < count($rows); $i++) {
                    $rr = $rows[$i];
                    if (count($rr) >= 2 && strtolower(trim((string)$rr[0])) === 'serial') continue;
                    if (isset($rr[$idxSerial])) {
                        $v = (int)trim((string)$rr[$idxSerial]);
                        if ($v > $max) $max = $v;
                    }
                }
                $nextSerial = $max + 1;
            }
        }

        $username = (string)$_SESSION['username'];
        $userId = (int)$_SESSION['user_id'];
        $date = gmdate('Y-m-d');
        $time = gmdate('H:i:s');
        $adminReply = '';

        $fpAppend = fopen($feedbackCsvPath, 'a');
        if ($fpAppend === false) {
            echo json_encode(['success' => false, 'message' => 'Failed to open feedback file for appending']);
            http_response_code(500);
            exit();
        }
        $line = [$nextSerial, $username, $userId, $name, $type, $subject, $details, $date, $time, $adminReply];
        if (version_compare(PHP_VERSION, '8.1.0', '>=')) {
            fputcsv($fpAppend, $line, ',', '"', '\\', "\r\n");
        } else {
            fputcsv($fpAppend, $line);
        }
        fclose($fpAppend);

        echo json_encode(['success' => true, 'message' => 'Feedback saved', 'serial' => $nextSerial]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'get_my_feedback') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['username'])) {
            echo json_encode(['success' => false, 'message' => 'Not authenticated']);
            http_response_code(401);
            exit();
        }

        $feedbackCsvPath = __DIR__ . '/feedback.csv';
        if (!file_exists($feedbackCsvPath) || filesize($feedbackCsvPath) === 0) {
            echo json_encode(['success' => true, 'rows' => []]);
            http_response_code(200);
            exit();
        }

        $rows = [];
        if (($h = fopen($feedbackCsvPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['success' => true, 'rows' => []]);
            http_response_code(200);
            exit();
        }

        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idx = [
            'serial' => array_search('serial', $hdrLow),
            'username' => array_search('username', $hdrLow),
            'user_id' => array_search('user_id', $hdrLow),
            'name' => array_search('name', $hdrLow),
            'type' => array_search('type', $hdrLow),
            'subject' => array_search('subject', $hdrLow),
            'details' => array_search('details', $hdrLow),
            'date' => array_search('date', $hdrLow),
            'time' => array_search('time', $hdrLow),
            'admin_reply' => array_search('admin_reply', $hdrLow)
        ];

        $uid = (int)$_SESSION['user_id'];
        $out = [];
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            if (count($r) >= 2 && strtolower(trim((string)$r[0])) === 'serial') continue;
            $rowUid = ($idx['user_id'] !== false && isset($r[$idx['user_id']])) ? (int)trim((string)$r[$idx['user_id']]) : 0;
            if ($rowUid !== $uid) continue;
            $out[] = [
                'serial' => ($idx['serial'] !== false && isset($r[$idx['serial']])) ? (string)$r[$idx['serial']] : '',
                'date' => ($idx['date'] !== false && isset($r[$idx['date']])) ? (string)$r[$idx['date']] : '',
                'time' => ($idx['time'] !== false && isset($r[$idx['time']])) ? (string)$r[$idx['time']] : '',
                'type' => ($idx['type'] !== false && isset($r[$idx['type']])) ? (string)$r[$idx['type']] : '',
                'subject' => ($idx['subject'] !== false && isset($r[$idx['subject']])) ? (string)$r[$idx['subject']] : '',
                'details' => ($idx['details'] !== false && isset($r[$idx['details']])) ? (string)$r[$idx['details']] : '',
                'admin_reply' => ($idx['admin_reply'] !== false && isset($r[$idx['admin_reply']])) ? (string)$r[$idx['admin_reply']] : ''
            ];
        }

        echo json_encode(['success' => true, 'rows' => $out]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'get_all_feedback') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['username'])) {
            echo json_encode(['success' => false, 'message' => 'Not authenticated']);
            http_response_code(401);
            exit();
        }

        $feedbackCsvPath = __DIR__ . '/feedback.csv';
        if (!file_exists($feedbackCsvPath) || filesize($feedbackCsvPath) === 0) {
            echo json_encode(['success' => true, 'rows' => []]);
            http_response_code(200);
            exit();
        }

        $rows = [];
        if (($h = fopen($feedbackCsvPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['success' => true, 'rows' => []]);
            http_response_code(200);
            exit();
        }

        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idx = [
            'serial' => array_search('serial', $hdrLow),
            'subject' => array_search('subject', $hdrLow),
            'date' => array_search('date', $hdrLow),
            'time' => array_search('time', $hdrLow)
        ];

        $out = [];
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            if (count($r) >= 2 && strtolower(trim((string)$r[0])) === 'serial') continue;
            $out[] = [
                'serial' => ($idx['serial'] !== false && isset($r[$idx['serial']])) ? (string)$r[$idx['serial']] : '',
                'subject' => ($idx['subject'] !== false && isset($r[$idx['subject']])) ? (string)$r[$idx['subject']] : '',
                'date' => ($idx['date'] !== false && isset($r[$idx['date']])) ? (string)$r[$idx['date']] : '',
                'time' => ($idx['time'] !== false && isset($r[$idx['time']])) ? (string)$r[$idx['time']] : ''
            ];
        }

        // Latest first by serial
        usort($out, function($a, $b) {
            return (int)$b['serial'] <=> (int)$a['serial'];
        });

        echo json_encode(['success' => true, 'rows' => $out]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'get_all_feedback_full') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['username'])) {
            echo json_encode(['success' => false, 'message' => 'Not authenticated']);
            http_response_code(401);
            exit();
        }

        $feedbackCsvPath = __DIR__ . '/feedback.csv';
        if (!file_exists($feedbackCsvPath) || filesize($feedbackCsvPath) === 0) {
            echo json_encode(['success' => true, 'rows' => []]);
            http_response_code(200);
            exit();
        }

        $rows = [];
        if (($h = fopen($feedbackCsvPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['success' => true, 'rows' => []]);
            http_response_code(200);
            exit();
        }

        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idx = [
            'serial' => array_search('serial', $hdrLow),
            'username' => array_search('username', $hdrLow),
            'name' => array_search('name', $hdrLow),
            'subject' => array_search('subject', $hdrLow),
            'details' => array_search('details', $hdrLow),
            'date' => array_search('date', $hdrLow),
            'time' => array_search('time', $hdrLow),
            'admin_reply' => array_search('admin_reply', $hdrLow)
        ];

        $out = [];
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            if (count($r) >= 2 && strtolower(trim((string)$r[0])) === 'serial') continue;
            $out[] = [
                'serial' => ($idx['serial'] !== false && isset($r[$idx['serial']])) ? (string)$r[$idx['serial']] : '',
                'username' => ($idx['username'] !== false && isset($r[$idx['username']])) ? (string)$r[$idx['username']] : '',
                'name' => ($idx['name'] !== false && isset($r[$idx['name']])) ? (string)$r[$idx['name']] : '',
                'subject' => ($idx['subject'] !== false && isset($r[$idx['subject']])) ? (string)$r[$idx['subject']] : '',
                'details' => ($idx['details'] !== false && isset($r[$idx['details']])) ? (string)$r[$idx['details']] : '',
                'date' => ($idx['date'] !== false && isset($r[$idx['date']])) ? (string)$r[$idx['date']] : '',
                'time' => ($idx['time'] !== false && isset($r[$idx['time']])) ? (string)$r[$idx['time']] : '',
                'admin_reply' => ($idx['admin_reply'] !== false && isset($r[$idx['admin_reply']])) ? (string)$r[$idx['admin_reply']] : ''
            ];
        }

        // Latest first by serial
        usort($out, function($a, $b) {
            return (int)$b['serial'] <=> (int)$a['serial'];
        });

        echo json_encode(['success' => true, 'rows' => $out]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'admin_delete_feedback') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || $_SESSION['user_role'] !== 'admin') {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }

        $serial = trim((string)($data['serial'] ?? ''));
        if ($serial === '') {
            echo json_encode(['success' => false, 'message' => 'Missing serial']);
            http_response_code(400);
            exit();
        }

        $feedbackCsvPath = __DIR__ . '/feedback.csv';
        if (!file_exists($feedbackCsvPath) || filesize($feedbackCsvPath) === 0) {
            echo json_encode(['success' => false, 'message' => 'Feedback file not found']);
            http_response_code(404);
            exit();
        }

        $rows = [];
        if (($h = fopen($feedbackCsvPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['success' => false, 'message' => 'Feedback file is empty']);
            http_response_code(404);
            exit();
        }

        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idxSerial = array_search('serial', $hdrLow);
        if ($idxSerial === false) {
            echo json_encode(['success' => false, 'message' => 'Serial column not found']);
            http_response_code(500);
            exit();
        }

        $found = false;
        $outRows = [$header];
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            $rowSerial = isset($r[$idxSerial]) ? trim((string)$r[$idxSerial]) : '';
            if ($rowSerial === $serial) {
                $found = true;
                continue; // Skip this row to delete it
            }
            $outRows[] = $r;
        }

        if (!$found) {
            echo json_encode(['success' => false, 'message' => 'Feedback entry not found']);
            http_response_code(404);
            exit();
        }

        // Write back to CSV
        if (($h = fopen($feedbackCsvPath, 'w')) !== false) {
            foreach ($outRows as $r) {
                fputcsv($h, $r);
            }
            fclose($h);
            echo json_encode(['success' => true, 'message' => 'Feedback deleted']);
            http_response_code(200);
        } else {
            echo json_encode(['success' => false, 'message' => 'Failed to write feedback file']);
            http_response_code(500);
        }
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'admin_get_pending_feedback_count') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || $_SESSION['user_role'] !== 'admin') {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $feedbackCsvPath = __DIR__ . '/feedback.csv';
        if (!file_exists($feedbackCsvPath) || filesize($feedbackCsvPath) === 0) {
            echo json_encode(['success' => true, 'pending' => 0]);
            http_response_code(200);
            exit();
        }
        $rows = [];
        if (($h = fopen($feedbackCsvPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['success' => true, 'pending' => 0]);
            http_response_code(200);
            exit();
        }
        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idxReply = array_search('admin_reply', $hdrLow);
        if ($idxReply === false) {
            echo json_encode(['success' => true, 'pending' => 0]);
            http_response_code(200);
            exit();
        }
        $pending = 0;
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            if (count($r) >= 2 && strtolower(trim((string)$r[0])) === 'serial') continue;
            $reply = isset($r[$idxReply]) ? trim((string)$r[$idxReply]) : '';
            if ($reply === '') $pending++;
        }
        echo json_encode(['success' => true, 'pending' => $pending]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'admin_get_feedback_list') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || $_SESSION['user_role'] !== 'admin') {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }

        $filter = strtolower(trim((string)($data['filter'] ?? 'pending')));
        if (!in_array($filter, ['pending','old'], true)) $filter = 'pending';

        $feedbackCsvPath = __DIR__ . '/feedback.csv';
        if (!file_exists($feedbackCsvPath) || filesize($feedbackCsvPath) === 0) {
            echo json_encode(['success' => true, 'rows' => []]);
            http_response_code(200);
            exit();
        }
        $rows = [];
        if (($h = fopen($feedbackCsvPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['success' => true, 'rows' => []]);
            http_response_code(200);
            exit();
        }

        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idx = [
            'serial' => array_search('serial', $hdrLow),
            'username' => array_search('username', $hdrLow),
            'user_id' => array_search('user_id', $hdrLow),
            'name' => array_search('name', $hdrLow),
            'type' => array_search('type', $hdrLow),
            'subject' => array_search('subject', $hdrLow),
            'details' => array_search('details', $hdrLow),
            'date' => array_search('date', $hdrLow),
            'time' => array_search('time', $hdrLow),
            'admin_reply' => array_search('admin_reply', $hdrLow)
        ];

        $out = [];
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            if (count($r) >= 2 && strtolower(trim((string)$r[0])) === 'serial') continue;
            $reply = ($idx['admin_reply'] !== false && isset($r[$idx['admin_reply']])) ? trim((string)$r[$idx['admin_reply']]) : '';
            $isPending = ($reply === '');
            if ($filter === 'pending' && !$isPending) continue;
            if ($filter === 'old' && $isPending) continue;
            $out[] = [
                'serial' => ($idx['serial'] !== false && isset($r[$idx['serial']])) ? (string)$r[$idx['serial']] : '',
                'username' => ($idx['username'] !== false && isset($r[$idx['username']])) ? (string)$r[$idx['username']] : '',
                'user_id' => ($idx['user_id'] !== false && isset($r[$idx['user_id']])) ? (string)$r[$idx['user_id']] : '',
                'name' => ($idx['name'] !== false && isset($r[$idx['name']])) ? (string)$r[$idx['name']] : '',
                'type' => ($idx['type'] !== false && isset($r[$idx['type']])) ? (string)$r[$idx['type']] : '',
                'subject' => ($idx['subject'] !== false && isset($r[$idx['subject']])) ? (string)$r[$idx['subject']] : '',
                'details' => ($idx['details'] !== false && isset($r[$idx['details']])) ? (string)$r[$idx['details']] : '',
                'date' => ($idx['date'] !== false && isset($r[$idx['date']])) ? (string)$r[$idx['date']] : '',
                'time' => ($idx['time'] !== false && isset($r[$idx['time']])) ? (string)$r[$idx['time']] : '',
                'admin_reply' => $reply
            ];
        }

        usort($out, function($a, $b) {
            return (int)$b['serial'] <=> (int)$a['serial'];
        });

        echo json_encode(['success' => true, 'rows' => $out]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'admin_save_feedback_reply') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || $_SESSION['user_role'] !== 'admin') {
            echo json_encode(['success' => false, 'message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }

        $serial = trim((string)($data['serial'] ?? ''));
        $reply = trim((string)($data['admin_reply'] ?? ''));
        if ($serial === '' || $reply === '') {
            echo json_encode(['success' => false, 'message' => 'Missing fields']);
            http_response_code(400);
            exit();
        }

        $feedbackCsvPath = __DIR__ . '/feedback.csv';
        if (!file_exists($feedbackCsvPath) || filesize($feedbackCsvPath) === 0) {
            echo json_encode(['success' => false, 'message' => 'Feedback file not found']);
            http_response_code(404);
            exit();
        }

        $rows = [];
        if (($h = fopen($feedbackCsvPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['success' => false, 'message' => 'Empty feedback file']);
            http_response_code(400);
            exit();
        }

        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idxSerial = array_search('serial', $hdrLow);
        $idxReply = array_search('admin_reply', $hdrLow);
        if ($idxSerial === false || $idxReply === false) {
            echo json_encode(['success' => false, 'message' => 'Required columns not found']);
            http_response_code(500);
            exit();
        }

        $updated = false;
        for ($i = 1; $i < count($rows); $i++) {
            if (!isset($rows[$i][$idxSerial])) continue;
            if (trim((string)$rows[$i][$idxSerial]) === $serial) {
                $rows[$i][$idxReply] = $reply;
                $updated = true;
                break;
            }
        }
        if (!$updated) {
            echo json_encode(['success' => false, 'message' => 'Serial not found']);
            http_response_code(404);
            exit();
        }

        $fp = fopen($feedbackCsvPath, 'w');
        if ($fp === false) {
            echo json_encode(['success' => false, 'message' => 'Failed to write feedback file']);
            http_response_code(500);
            exit();
        }
        foreach ($rows as $r) { fputcsv($fp, $r); }
        fclose($fp);

        echo json_encode(['success' => true, 'message' => 'Reply saved']);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'save_correction') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['username'])) {
            echo json_encode(['message' => 'Unauthorized']);
            http_response_code(401);
            exit();
        }
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        $type = $data['type'] ?? '';
        $first = $data['first'] ?? '';
        $second = $data['second'] ?? '';
        $serial = $data['serial'] ?? '';
        $status = $data['status'] ?? 'Pending';
        $username = $_SESSION['username'];
        // Ensure headers exist
        $EOL = "\r\n";
        if (!file_exists($correctionCsvPath) || filesize($correctionCsvPath) === 0) {
            file_put_contents($correctionCsvPath, "type,first,second,serial,status,username,category" . $EOL);
        }
        $category = trim($data['category'] ?? '');
        // Append reliably using fputcsv with CRLF line ending
        $fpAppend = fopen($correctionCsvPath, 'a');
        if ($fpAppend === false) {
            echo json_encode(['message' => 'Failed to open correction file for appending.']);
            http_response_code(500);
            exit();
        }
        // PHP 8.1+: fputcsv supports EOL parameter; if not available, fallback works on Windows with default EOL
        if (version_compare(PHP_VERSION, '8.1.0', '>=')) {
            fputcsv($fpAppend, [$type, $first, $second, $serial, $status, $username, $category], ',', '"', '\\', "\r\n");
        } else {
            fputcsv($fpAppend, [$type, $first, $second, $serial, $status, $username, $category]);
        }
        fclose($fpAppend);
        // Success
        echo json_encode(['message' => 'Correction saved successfully!']);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'modify_correction') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['username'])) {
            echo json_encode(['message' => 'Unauthorized']);
            http_response_code(401);
            exit();
        }
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        $type = $data['type'] ?? '';
        $first = $data['first'] ?? '';
        $second = $data['second'] ?? '';
        $serial = $data['serial'] ?? '';
        $old_serial = $data['old_serial'] ?? '';
        $status = $data['status'] ?? 'Pending';
        $username = $_SESSION['username'];
        // Ensure headers exist
        $EOL = "\r\n";
        if (!file_exists($correctionCsvPath) || filesize($correctionCsvPath) === 0) {
            file_put_contents($correctionCsvPath, "type,first,second,serial,status,username,category" . $EOL);
        }
        $category = trim($data['category'] ?? '');
        // Read existing rows
        $rows = [];
        if (($handle = fopen($correctionCsvPath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) {
                $rows[] = $row;
            }
            fclose($handle);
        }
        // Find and delete the old row
        $header = $rows[0] ?? [];
        $cleanRows = [$header];
        $headLow = array_map(function($v){return strtolower(trim((string)$v));}, $header);
        $iType = array_search('type', $headLow);
        $iSerial = array_search('serial', $headLow);
        $iUsername = array_search('username', $headLow);
        $iStatus = array_search('status', $headLow);
        for ($i = 1; $i < count($rows); $i++) {
            $rr = $rows[$i];
            if (count($rr) >= 2 && strtolower(trim($rr[0])) === 'type') continue;
            if (
                $iSerial !== false && $old_serial !== '' && isset($rr[$iSerial]) && trim($rr[$iSerial]) === trim($old_serial) &&
                $iType !== false && isset($rr[$iType]) && strtolower(trim($rr[$iType])) === strtolower(trim($type)) &&
                $iStatus !== false && isset($rr[$iStatus]) && strtolower(trim($rr[$iStatus])) === 'pending'
            ) {
                // Skip this row to delete it
                continue;
            }
            $cleanRows[] = $rr;
        }
        // Write back without the old row
        $fp = fopen($correctionCsvPath, 'w');
        foreach ($cleanRows as $row) {
            fputcsv($fp, $row);
        }
        fclose($fp);
        // Now append the new data
        $fpAppend = fopen($correctionCsvPath, 'a');
        if ($fpAppend === false) {
            echo json_encode(['message' => 'Failed to open correction file for appending.']);
            http_response_code(500);
            exit();
        }
        // PHP 8.1+: fputcsv supports EOL parameter; if not available, fallback works on Windows with default EOL
        if (version_compare(PHP_VERSION, '8.1.0', '>=')) {
            fputcsv($fpAppend, [$type, $first, $second, $serial, $status, $username, $category], ',', '"', '\\', "\r\n");
        } else {
            fputcsv($fpAppend, [$type, $first, $second, $serial, $status, $username, $category]);
        }
        fclose($fpAppend);
        // Success
        echo json_encode(['message' => 'Correction modified successfully!']);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'remove_correction') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['username'])) {
            echo json_encode(['message' => 'Unauthorized']);
            http_response_code(401);
            exit();
        }
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        $type = $data['type'] ?? '';
        $serial = $data['serial'] ?? '';
        // Read existing rows
        $rows = [];
        if (($handle = fopen($correctionCsvPath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) {
                $rows[] = $row;
            }
            fclose($handle);
        }
        // Find and delete the row
        $header = $rows[0] ?? [];
        $cleanRows = [$header];
        $headLow = array_map(function($v){return strtolower(trim((string)$v));}, $header);
        $iType = array_search('type', $headLow);
        $iSerial = array_search('serial', $headLow);
        $iStatus = array_search('status', $headLow);
        for ($i = 1; $i < count($rows); $i++) {
            $rr = $rows[$i];
            if (count($rr) >= 2 && strtolower(trim($rr[0])) === 'type') continue;
            if (
                $iSerial !== false && $serial !== '' && isset($rr[$iSerial]) && trim($rr[$iSerial]) === trim($serial) &&
                $iType !== false && isset($rr[$iType]) && strtolower(trim($rr[$iType])) === strtolower(trim($type)) &&
                $iStatus !== false && isset($rr[$iStatus]) && strtolower(trim($rr[$iStatus])) === 'pending'
            ) {
                // Skip this row to delete it
                continue;
            }
            $cleanRows[] = $rr;
        }
        // Write back without the row
        $fp = fopen($correctionCsvPath, 'w');
        foreach ($cleanRows as $row) {
            fputcsv($fp, $row);
        }
        fclose($fp);
        // Success
        echo json_encode(['message' => 'Correction removed successfully!']);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'get_corrections') {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['message' => 'Unauthorized']);
            http_response_code(401);
            exit();
        }
        header('Content-Type: text/plain');
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        if (!file_exists($correctionCsvPath)) {
            echo "type,first,second,serial,status,username\n";
            exit();
        }
        $content = file_get_contents($correctionCsvPath);
        echo $content;
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'toggle_star') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['username'])) {
            echo json_encode(['success' => false, 'message' => 'Unauthorized']);
            http_response_code(401);
            exit();
        }
        // Toggle the current user's username inside the 'star' column for a given row (by Serial)
        $type = trim((string)($data['type'] ?? ''));
        $serial = trim((string)($data['serial'] ?? ''));
        $username = $_SESSION['username'];
        if ($type === '' || $serial === '') {
            echo json_encode(['success' => false, 'message' => 'Missing fields']);
            http_response_code(400);
            exit();
        }
        if ($type === 'abbr') {
            $csvFilePath = __DIR__ . '/Resource/Abbr_2022.csv';
        } elseif ($type === 'un_abbr') {
            $csvFilePath = __DIR__ . '/Resource/UN_abbr.csv';
        } elseif ($type === 'glossary') {
            $csvFilePath = __DIR__ . '/Resource/glossary.csv';
        } else {
            echo json_encode(['success' => false, 'message' => 'Invalid type']);
            http_response_code(400);
            exit();
        }
        if (!file_exists($csvFilePath)) {
            echo json_encode(['success' => false, 'message' => 'CSV not found']);
            http_response_code(404);
            exit();
        }
        // Read CSV
        $rows = [];
        if (($h = fopen($csvFilePath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['success' => false, 'message' => 'Empty CSV']);
            http_response_code(400);
            exit();
        }
        $header = $rows[0];
        $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
        $idxSerial = array_search('serial', $hdrLow);
        $idxStar = array_search('star', $hdrLow);
        if ($idxSerial === false || $idxStar === false) {
            echo json_encode(['success' => false, 'message' => 'Required columns not found']);
            http_response_code(500);
            exit();
        }
        $updatedStar = '';
        for ($i = 1; $i < count($rows); $i++) {
            $row = $rows[$i];
            if (!isset($row[$idxSerial])) continue;
            if (trim((string)$row[$idxSerial]) === $serial) {
                $cell = isset($row[$idxStar]) ? (string)$row[$idxStar] : '';
                // tokenize, case-insensitive toggle
                $tokens = array_values(array_filter(array_map('trim', explode(',', $cell)), function($s){ return $s !== ''; }));
                $foundIndex = -1;
                foreach ($tokens as $k => $v) {
                    if (strcasecmp($v, $username) === 0) { $foundIndex = $k; break; }
                }
                if ($foundIndex >= 0) {
                    // remove
                    array_splice($tokens, $foundIndex, 1);
                } else {
                    // add
                    $tokens[] = $username;
                }
                $cell = implode(',', $tokens);
                $rows[$i][$idxStar] = $cell;
                $updatedStar = $cell;
                break;
            }
        }
        // Write back
        $fp = fopen($csvFilePath, 'w');
        foreach ($rows as $r) { fputcsv($fp, $r); }
        fclose($fp);
        echo json_encode(['success' => true, 'star' => $updatedStar]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'save_knowledge') {
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || !in_array($_SESSION['user_role'], ['admin', 'admin_knowledge'])) {
            echo json_encode(['message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        // Handle knowledge data save while preserving all extra columns (e.g., 'star').
        // Only update the first two columns (abbr/word or Name/Description) for rows whose Serial matches.
        $type = $data['type'] ?? '';
        $csvData = $data['data'] ?? [];

        if ($type === 'abbr') {
            $csvFilePath = __DIR__ . '/Resource/Abbr_2022.csv';
            $firstColName = 'abbr';
            $secondColName = 'word';
        } elseif ($type === 'un_abbr') {
            $csvFilePath = __DIR__ . '/Resource/UN_abbr.csv';
            $firstColName = 'abbr';
            $secondColName = 'word';
        } elseif ($type === 'glossary') {
            $csvFilePath = __DIR__ . '/Resource/glossary.csv';
            $firstColName = 'Name';
            $secondColName = 'Description';
        } else {
            echo json_encode(['message' => 'Invalid type']);
            http_response_code(400);
            exit();
        }

        if (!file_exists($csvFilePath)) {
            echo json_encode(['message' => 'CSV file not found']);
            http_response_code(404);
            exit();
        }

        // Read existing CSV fully and keep header as-is
        $rows = [];
        if (($handle = fopen($csvFilePath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) { $rows[] = $row; }
            fclose($handle);
        }
        if (empty($rows)) {
            echo json_encode(['message' => 'CSV file is empty']);
            http_response_code(400);
            exit();
        }

        // Build a lookup from Serial => [first, second] from posted data
        $incomingBySerial = [];
        foreach ($csvData as $r) {
            // Expect [first, second, serial]
            if (!is_array($r) || count($r) < 3) continue;
            $incomingBySerial[trim((string)$r[2])] = [
                (string)$r[0],
                (string)$r[1]
            ];
        }

        // Determine indices from header
        $header = $rows[0];
        if (isset($header[0])) {
            $header[0] = preg_replace('/^\xEF\xBB\xBF/', '', $header[0]);
        }
        $hdrLow = array_map(fn($v) => strtolower(trim((string)$v)), $header);
        $idxSerial = array_search('serial', $hdrLow);
        $idxFirst = array_search(strtolower($firstColName), $hdrLow);
        $idxSecond = array_search(strtolower($secondColName), $hdrLow);
        if ($idxSerial === false || $idxFirst === false || $idxSecond === false) {
            echo json_encode(['message' => 'Required columns not found in CSV']);
            http_response_code(500);
            exit();
        }

        // Update only first and second columns for matched serials; preserve others (e.g., star)
        for ($i = 1; $i < count($rows); $i++) {
            $row = $rows[$i];
            if (!isset($row[$idxSerial])) continue;
            $serialVal = trim((string)$row[$idxSerial]);
            if ($serialVal === '') continue;
            if (isset($incomingBySerial[$serialVal])) {
                $rows[$i][$idxFirst] = $incomingBySerial[$serialVal][0];
                $rows[$i][$idxSecond] = $incomingBySerial[$serialVal][1];
            }
        }

        // Write back preserving header and all extra columns
        $fp = fopen($csvFilePath, 'w');
        if ($fp === false) {
            echo json_encode(['message' => 'Failed to open CSV file for writing. Check file permissions.']);
            http_response_code(500);
            exit();
        }
        foreach ($rows as $row) { fputcsv($fp, $row); }
        fclose($fp);

        echo json_encode(['message' => 'Data saved successfully!']);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'update_correction_status') {
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        $type = $data['type'] ?? '';
        $first = $data['first'] ?? '';
        $second = $data['second'] ?? '';
        $username = $data['username'] ?? '';
        $status = $data['status'] ?? '';
        $serial = $data['serial'] ?? '';
        if (!file_exists($correctionCsvPath)) {
            echo json_encode(['message' => 'Correction file not found']);
            http_response_code(404);
            exit();
        }
        $rows = [];
        if (($handle = fopen($correctionCsvPath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) {
                $rows[] = $row;
            }
            fclose($handle);
        }
        // Normalize header: keep only the very first header row
        if (!empty($rows)) {
            $header = $rows[0];
            $clean = [$header];
            for ($i = 1; $i < count($rows); $i++) {
                $r = $rows[$i];
                if (count($r) >= 2 && strtolower(trim($r[0])) === 'type') {
                    // skip stray header rows inside data
                    continue;
                }
                $clean[] = $r;
            }
            $rows = $clean;
        }
        // Find and update the row
        $found = false;
        // Build header index map for flexible columns
        $h = array_map('strval', $rows[0] ?? []);
        $idx = [
            'type' => array_search('type', array_map('strtolower', array_map('trim', $h))),
            'first' => array_search('first', array_map('strtolower', array_map('trim', $h))),
            'second' => array_search('second', array_map('strtolower', array_map('trim', $h))),
            'serial' => array_search('serial', array_map('strtolower', array_map('trim', $h))),
            'status' => array_search('status', array_map('strtolower', array_map('trim', $h))),
            'username' => array_search('username', array_map('strtolower', array_map('trim', $h))),
        ];
        for ($i = 1; $i < count($rows); $i++) {
            $row = $rows[$i];
            $match = false;
            if ($idx['serial'] !== false && $serial !== '' && isset($row[$idx['serial']]) && trim($row[$idx['serial']]) === trim($serial)) {
                $match = true;
            } elseif ($idx['type'] !== false && $idx['first'] !== false && $idx['second'] !== false && $idx['username'] !== false) {
                $match = (trim($row[$idx['type']]) === trim($type) && trim($row[$idx['first']]) === trim($first) && trim($row[$idx['second']]) === trim($second) && trim($row[$idx['username']]) === trim($username));
            }
            if ($match) {
                if ($idx['status'] === false) {
                    // If no status column, append it
                    $rows[0][] = 'status';
                    $row[] = $status;
                } else {
                    $row[$idx['status']] = $status;
                }
                $rows[$i] = $row;
                $found = true;
                break;
            }
        }
        if (!$found) {
            echo json_encode(['message' => 'Correction not found']);
            http_response_code(404);
            exit();
        }
        // Save back
        $fp = fopen($correctionCsvPath, 'w');
        foreach ($rows as $row) {
            fputcsv($fp, $row);
        }
        fclose($fp);
        echo json_encode(['message' => 'Status updated successfully!']);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'approve_correction') {
        // Authorization: only admin or admin_knowledge may approve
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || !in_array($_SESSION['user_role'], ['admin','admin_knowledge'])) {
            echo json_encode(['message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        // Atomically approve: update original CSV and set status Approved
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        $type = trim($data['type'] ?? '');
        $first = trim($data['first'] ?? '');
        $second = trim($data['second'] ?? '');
        $username = trim($data['username'] ?? '');
        $serial = trim($data['serial'] ?? '');
        $category = trim($data['category'] ?? '');
        if ($type === '' || $first === '' || $username === '') {
            echo json_encode(['message' => 'Missing required fields']);
            http_response_code(400);
            exit();
        }
        if ($serial === '') {
            echo json_encode(['message' => 'Serial required']);
            http_response_code(400);
            exit();
        }
        // Update original CSV
        if ($type === 'abbr') {
            $targetCsv = __DIR__ . '/Resource/Abbr_2022.csv';
            $header = ['abbr','word','Serial'];
        } elseif ($type === 'un_abbr') {
            $targetCsv = __DIR__ . '/Resource/UN_abbr.csv';
            $header = ['abbr','word','Serial'];
        } elseif ($type === 'glossary') {
            $targetCsv = __DIR__ . '/Resource/glossary.csv';
            $header = ['Name','Description','Serial'];
        } else {
            echo json_encode(['message' => 'Invalid type']);
            http_response_code(400);
            exit();
        }
        if (!file_exists($targetCsv)) {
            echo json_encode(['message' => 'Target CSV not found']);
            http_response_code(404);
            exit();
        }
        $rows = [];
        if (($h = fopen($targetCsv, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['message' => 'Target CSV empty']);
            http_response_code(400);
            exit();
        }
        // Build index and rewrite data
        $out = [];
        $out[] = $rows[0]; // keep original header
        // find Serial index and first/second column index
        $hdr = $rows[0];
        $serialIdx = 2; // default for Abbr & Glossary
        $secondIdx = 1; // default (word/Description)
        $firstIdx = 0; // default (abbr/Name)
        $catIdx = null;
        for ($i = 0; $i < count($hdr); $i++) {
            $name = strtolower(trim($hdr[$i]));
            if ($name === 'serial') $serialIdx = $i;
            if (($type === 'abbr' || $type === 'un_abbr') && $name === 'word') $secondIdx = $i;
            if ($type === 'glossary' && $name === 'description') $secondIdx = $i;
            if (($type === 'abbr' || $type === 'un_abbr') && $name === 'abbr') $firstIdx = $i;
            if ($type === 'glossary' && $name === 'name') $firstIdx = $i;
            if ($type === 'abbr' && $name === 'category') $catIdx = $i;
        }
        $replaced = false;
        // Single pass: replace strictly by Serial match only
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            if (isset($r[$serialIdx]) && trim($r[$serialIdx]) === $serial) {
                $r[$firstIdx] = $first;
                $r[$secondIdx] = $second;
                if ($type === 'abbr' && isset($catIdx) && $category !== '') {
                    $r[$catIdx] = $category;
                }
                $replaced = true;
            }
            $out[] = $r;
        }
        if (!$replaced) {
            echo json_encode(['message' => 'Serial not found in target CSV']);
            http_response_code(404);
            exit();
        }
        // Save back the updated target CSV
        $fh = fopen($targetCsv, 'w');
        foreach ($out as $r) { fputcsv($fh, $r); }
        fclose($fh);

        // Now update correction.csv status to Approved strictly by serial
        $rows = [];
        if (($handle = fopen($correctionCsvPath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) {
                $rows[] = $row;
            }
            fclose($handle);
        }
        // Normalize header
        if (!empty($rows)) {
            $headerRow = $rows[0];
            $cleanRows = [$headerRow];
            // find indexes
            $headLow = array_map(function($v){return strtolower(trim((string)$v));}, $headerRow);
            $iType = array_search('type', $headLow);
            $iFirst = array_search('first', $headLow);
            $iSecond = array_search('second', $headLow);
            $iSerial = array_search('serial', $headLow);
            $iStatus = array_search('status', $headLow);
            $iUsername = array_search('username', $headLow);
            for ($i = 1; $i < count($rows); $i++) {
                $rr = $rows[$i];
                if (count($rr) >= 2 && strtolower(trim($rr[0])) === 'type') continue;
                $match = false;
                if (
                    $iSerial !== false && $iType !== false && $iStatus !== false &&
                    isset($rr[$iSerial]) && isset($rr[$iType]) && isset($rr[$iStatus]) &&
                    trim($rr[$iSerial]) === $serial &&
                    trim(strtolower($rr[$iType])) === trim(strtolower($type)) &&
                    trim(strtolower($rr[$iStatus])) === 'pending'
                ) {
                    $match = true;
                }
                if ($match) {
                    if ($iStatus === false) {
                        $rr[] = 'Approved';
                    } else {
                        $rr[$iStatus] = 'Approved';
                    }
                }
                $cleanRows[] = $rr;
            }
            $rows = $cleanRows;
        }
        $fp = fopen($correctionCsvPath, 'w');
        foreach ($rows as $row) { fputcsv($fp, $row); }
        fclose($fp);
        echo json_encode(['message' => 'Approved and updated successfully']);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'deny_correction') {
        // Authorization: only admin or admin_knowledge may deny
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || !in_array($_SESSION['user_role'], ['admin','admin_knowledge'])) {
            echo json_encode(['message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        $type = trim($data['type'] ?? '');
        $first = trim($data['first'] ?? '');
        $second = trim($data['second'] ?? '');
        $username = trim($data['username'] ?? '');
        $serial = trim($data['serial'] ?? '');
        if ($serial === '') {
            echo json_encode(['message' => 'Serial required']);
            http_response_code(400);
            exit();
        }
        if (!file_exists($correctionCsvPath)) {
            echo json_encode(['message' => 'Correction file not found']);
            http_response_code(404);
            exit();
        }
        $rows = [];
        if (($handle = fopen($correctionCsvPath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) { $rows[] = $row; }
            fclose($handle);
        }
        if (!empty($rows)) {
            $headerRow = $rows[0];
            $cleanRows = [$headerRow];
            $headLow = array_map(function($v){return strtolower(trim((string)$v));}, $headerRow);
            $iType = array_search('type', $headLow);
            $iFirst = array_search('first', $headLow);
            $iSerial = array_search('serial', $headLow);
            $iStatus = array_search('status', $headLow);
            $iUsername = array_search('username', $headLow);
            for ($i = 1; $i < count($rows); $i++) {
                $rr = $rows[$i];
                if (count($rr) >= 2 && strtolower(trim($rr[0])) === 'type') continue;
                $match = (
                    $iSerial !== false && $iType !== false && $iStatus !== false &&
                    isset($rr[$iSerial]) && isset($rr[$iType]) && isset($rr[$iStatus]) &&
                    trim($rr[$iSerial]) === $serial &&
                    trim(strtolower($rr[$iType])) === trim(strtolower($type)) &&
                    trim(strtolower($rr[$iStatus])) === 'pending'
                );
                if ($match) {
                    if ($iStatus === false) {
                        $rr[] = 'Denied';
                    } else {
                        $rr[$iStatus] = 'Denied';
                    }
                }
                $cleanRows[] = $rr;
            }
            $rows = $cleanRows;
        }
        $fp = fopen($correctionCsvPath, 'w');
        foreach ($rows as $row) { fputcsv($fp, $row); }
        fclose($fp);
        echo json_encode(['message' => 'Denied successfully']);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'approve_addition') {
        // Authorization: only admin or admin_knowledge may approve additions
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || !in_array($_SESSION['user_role'], ['admin','admin_knowledge'])) {
            echo json_encode(['message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        $type = trim($data['type'] ?? '');
        $first = trim($data['first'] ?? '');
        $second = trim($data['second'] ?? '');
        $username = trim($data['username'] ?? '');
        $category = trim($data['category'] ?? '');

        if ($type === '' || $first === '') {
            echo json_encode(['message' => 'Missing required fields']);
            http_response_code(400);
            exit();
        }

        if ($type === 'abbr') {
            $targetCsv = __DIR__ . '/Resource/Abbr_2022.csv';
        } elseif ($type === 'un_abbr') {
            $targetCsv = __DIR__ . '/Resource/UN_abbr.csv';
        } elseif ($type === 'glossary') {
            $targetCsv = __DIR__ . '/Resource/glossary.csv';
        } else {
            echo json_encode(['message' => 'Invalid type']);
            http_response_code(400);
            exit();
        }

        if (!file_exists($targetCsv)) {
            echo json_encode(['message' => 'Target CSV not found']);
            http_response_code(404);
            exit();
        }

        $rows = [];
        if (($h = fopen($targetCsv, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['message' => 'Target CSV empty']);
            http_response_code(400);
            exit();
        }

        $header = $rows[0];
        $serialIdx = 2;
        $secondIdx = 1;
        $firstIdx = 0;
        $starIdx = 3;
        $catIdx = null;

        for ($i = 0; $i < count($header); $i++) {
            $name = strtolower(trim($header[$i]));
            if ($name === 'serial') $serialIdx = $i;
            if (($type === 'abbr' || $type === 'un_abbr') && $name === 'word') $secondIdx = $i;
            if ($type === 'glossary' && $name === 'description') $secondIdx = $i;
            if (($type === 'abbr' || $type === 'un_abbr') && $name === 'abbr') $firstIdx = $i;
            if ($type === 'glossary' && $name === 'name') $firstIdx = $i;
            if ($name === 'star') $starIdx = $i;
            if ($type === 'abbr' && $name === 'category') $catIdx = $i;
        }

        // 1. Calculate next Serial as max(existing numeric serials) + 1
        $maxSerial = 0;
        for ($i = 1; $i < count($rows); $i++) {
            if (isset($rows[$i][$serialIdx])) {
                $num = intval(trim($rows[$i][$serialIdx]));
                if ($num > $maxSerial) $maxSerial = $num;
            }
        }
        $newSerial = $maxSerial + 1;

        // 2. Build the new entry row with same length as header
        $newRow = array_fill(0, count($header), '');
        $newRow[$firstIdx] = $first;
        $newRow[$secondIdx] = $second;
        $newRow[$serialIdx] = (string)$newSerial;
        $newRow[$starIdx] = '';
        if ($type === 'abbr' && $catIdx !== null) {
            $newRow[$catIdx] = $category !== '' ? $category : 'All Svc';
        }

        // 3. Alphabetical positioning: insert in case-insensitive alphabetical order by first column
        $dataRows = array_slice($rows, 1);
        $insertIdx = count($dataRows); // default to end if highest
        for ($i = 0; $i < count($dataRows); $i++) {
            $currTerm = isset($dataRows[$i][$firstIdx]) ? $dataRows[$i][$firstIdx] : '';
            if (strcasecmp($first, $currTerm) < 0) {
                $insertIdx = $i;
                break;
            }
        }
        array_splice($dataRows, $insertIdx, 0, [$newRow]);

        // 4. Save back target CSV
        $targetFp = fopen($targetCsv, 'w');
        fputcsv($targetFp, $header);
        foreach ($dataRows as $r) {
            fputcsv($targetFp, $r);
        }
        fclose($targetFp);

        // 5. Update correction.csv status to Approved for this addition
        if (file_exists($correctionCsvPath)) {
            $cRows = [];
            if (($handle = fopen($correctionCsvPath, 'r')) !== false) {
                while (($row = fgetcsv($handle)) !== false) { $cRows[] = $row; }
                fclose($handle);
            }
            if (!empty($cRows)) {
                $cHeader = $cRows[0];
                $cClean = [$cHeader];
                $cHeadLow = array_map(function($v){return strtolower(trim((string)$v));}, $cHeader);
                $iType = array_search('type', $cHeadLow);
                $iFirst = array_search('first', $cHeadLow);
                $iSecond = array_search('second', $cHeadLow);
                $iSerial = array_search('serial', $cHeadLow);
                $iStatus = array_search('status', $cHeadLow);
                $iUsername = array_search('username', $cHeadLow);
                $foundPending = false;
                for ($i = 1; $i < count($cRows); $i++) {
                    $rr = $cRows[$i];
                    if (count($rr) >= 2 && strtolower(trim($rr[0])) === 'type') continue;
                    $isPending = ($iStatus !== false && isset($rr[$iStatus]) && strtolower(trim($rr[$iStatus])) === 'pending');
                    $typeMatch = ($iType !== false && isset($rr[$iType]) && (trim(strtolower($rr[$iType])) === trim(strtolower($type)) || trim(strtolower($rr[$iType])) === trim(strtolower($type . '_add'))));
                    $isAddSerial = ($iSerial !== false && isset($rr[$iSerial]) && trim($rr[$iSerial]) === 'ADD');
                    $matchFirst = ($iFirst !== false && isset($rr[$iFirst]) && trim($rr[$iFirst]) === $first);
                    $matchUser = ($username === '' || ($iUsername !== false && isset($rr[$iUsername]) && trim($rr[$iUsername]) === $username));

                    if (!$foundPending && $isPending && $typeMatch && ($isAddSerial || true) && $matchFirst && $matchUser) {
                        $rr[$iStatus] = 'Approved';
                        if ($iSerial !== false) {
                            $rr[$iSerial] = (string)$newSerial;
                        }
                        $foundPending = true;
                    }
                    $cClean[] = $rr;
                }
                $cRows = $cClean;
            }
            $fp = fopen($correctionCsvPath, 'w');
            foreach ($cRows as $row) { fputcsv($fp, $row); }
            fclose($fp);
        }

        echo json_encode(['message' => 'Addition approved and added successfully', 'serial' => $newSerial]);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'deny_addition') {
        // Authorization: only admin or admin_knowledge may deny additions
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || !in_array($_SESSION['user_role'], ['admin','admin_knowledge'])) {
            echo json_encode(['message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        $type = trim($data['type'] ?? '');
        $first = trim($data['first'] ?? '');
        $second = trim($data['second'] ?? '');
        $username = trim($data['username'] ?? '');

        if (!file_exists($correctionCsvPath)) {
            echo json_encode(['message' => 'Correction file not found']);
            http_response_code(404);
            exit();
        }

        $rows = [];
        if (($handle = fopen($correctionCsvPath, 'r')) !== false) {
            while (($row = fgetcsv($handle)) !== false) { $rows[] = $row; }
            fclose($handle);
        }
        if (!empty($rows)) {
            $headerRow = $rows[0];
            $cleanRows = [$headerRow];
            $headLow = array_map(function($v){return strtolower(trim((string)$v));}, $headerRow);
            $iType = array_search('type', $headLow);
            $iFirst = array_search('first', $headLow);
            $iSerial = array_search('serial', $headLow);
            $iStatus = array_search('status', $headLow);
            $iUsername = array_search('username', $headLow);
            $foundPending = false;
            for ($i = 1; $i < count($rows); $i++) {
                $rr = $rows[$i];
                if (count($rr) >= 2 && strtolower(trim($rr[0])) === 'type') continue;
                $isPending = ($iStatus !== false && isset($rr[$iStatus]) && strtolower(trim($rr[$iStatus])) === 'pending');
                $typeMatch = ($iType !== false && isset($rr[$iType]) && (trim(strtolower($rr[$iType])) === trim(strtolower($type)) || trim(strtolower($rr[$iType])) === trim(strtolower($type . '_add'))));
                $matchFirst = ($iFirst !== false && isset($rr[$iFirst]) && trim($rr[$iFirst]) === $first);
                $matchUser = ($username === '' || ($iUsername !== false && isset($rr[$iUsername]) && trim($rr[$iUsername]) === $username));

                if (!$foundPending && $isPending && $typeMatch && $matchFirst && $matchUser) {
                    $rr[$iStatus] = 'Denied';
                    $foundPending = true;
                }
                $cleanRows[] = $rr;
            }
            $rows = $cleanRows;
        }
        $fp = fopen($correctionCsvPath, 'w');
        foreach ($rows as $row) { fputcsv($fp, $row); }
        fclose($fp);

        echo json_encode(['message' => 'Addition denied successfully']);
        http_response_code(200);
        exit();
    } elseif (isset($data['action']) && $data['action'] === 'delete_knowledge') {
        // Authorization: only admin or admin_knowledge may delete knowledge entries
        if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || !in_array($_SESSION['user_role'], ['admin','admin_knowledge'])) {
            echo json_encode(['message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $type = trim($data['type'] ?? '');
        $serial = trim($data['serial'] ?? '');
        $first = trim($data['first'] ?? '');

        if ($type === '') {
            echo json_encode(['message' => 'Type is required']);
            http_response_code(400);
            exit();
        }

        if ($type === 'abbr') {
            $targetCsv = __DIR__ . '/Resource/Abbr_2022.csv';
        } elseif ($type === 'un_abbr') {
            $targetCsv = __DIR__ . '/Resource/UN_abbr.csv';
        } elseif ($type === 'glossary') {
            $targetCsv = __DIR__ . '/Resource/glossary.csv';
        } else {
            echo json_encode(['message' => 'Invalid type']);
            http_response_code(400);
            exit();
        }

        if (!file_exists($targetCsv)) {
            echo json_encode(['message' => 'Target CSV not found']);
            http_response_code(404);
            exit();
        }

        $rows = [];
        if (($h = fopen($targetCsv, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (empty($rows)) {
            echo json_encode(['message' => 'Target CSV empty']);
            http_response_code(400);
            exit();
        }

        $header = $rows[0];
        $serialIdx = 2;
        $firstIdx = 0;
        for ($i = 0; $i < count($header); $i++) {
            $name = strtolower(trim($header[$i]));
            if ($name === 'serial') $serialIdx = $i;
            if (($type === 'abbr' || $type === 'un_abbr') && $name === 'abbr') $firstIdx = $i;
            if ($type === 'glossary' && $name === 'name') $firstIdx = $i;
        }

        // Filter out target row by serial (or first column fallback)
        $cleanRows = [$header];
        $deleted = false;
        for ($i = 1; $i < count($rows); $i++) {
            $r = $rows[$i];
            $matchSerial = ($serial !== '' && isset($r[$serialIdx]) && trim($r[$serialIdx]) === $serial);
            $matchFirst = ($first !== '' && isset($r[$firstIdx]) && trim($r[$firstIdx]) === $first);
            if ($matchSerial || ($serial === '' && $matchFirst)) {
                $deleted = true;
                continue; // skip this row to delete it
            }
            $cleanRows[] = $r;
        }

        if (!$deleted) {
            echo json_encode(['message' => 'Entry not found']);
            http_response_code(404);
            exit();
        }

        // Save back target CSV without the deleted row
        $targetFp = fopen($targetCsv, 'w');
        foreach ($cleanRows as $r) {
            fputcsv($targetFp, $r);
        }
        fclose($targetFp);

        // Remove any pending correction for this serial from correction.csv if present
        $correctionCsvPath = __DIR__ . '/Resource/correction.csv';
        if (file_exists($correctionCsvPath)) {
            $cRows = [];
            if (($handle = fopen($correctionCsvPath, 'r')) !== false) {
                while (($row = fgetcsv($handle)) !== false) { $cRows[] = $row; }
                fclose($handle);
            }
            if (!empty($cRows)) {
                $cHeader = $cRows[0];
                $cClean = [$cHeader];
                $cHeadLow = array_map(function($v){return strtolower(trim((string)$v));}, $cHeader);
                $iType = array_search('type', $cHeadLow);
                $iSerial = array_search('serial', $cHeadLow);
                $iFirst = array_search('first', $cHeadLow);
                $iStatus = array_search('status', $cHeadLow);
                for ($i = 1; $i < count($cRows); $i++) {
                    $rr = $cRows[$i];
                    if (count($rr) >= 2 && strtolower(trim($rr[0])) === 'type') continue;
                    $matchPending = ($iStatus !== false && isset($rr[$iStatus]) && strtolower(trim($rr[$iStatus])) === 'pending');
                    $matchS = ($iSerial !== false && $serial !== '' && isset($rr[$iSerial]) && trim($rr[$iSerial]) === $serial);
                    $matchF = ($iFirst !== false && $first !== '' && isset($rr[$iFirst]) && trim($rr[$iFirst]) === $first);
                    $matchT = ($iType !== false && isset($rr[$iType]) && (trim(strtolower($rr[$iType])) === trim(strtolower($type)) || trim(strtolower($rr[$iType])) === trim(strtolower($type . '_add'))));
                    if ($matchPending && $matchT && ($matchS || $matchF)) {
                        // Skip pending correction for deleted entry
                        continue;
                    }
                    $cClean[] = $rr;
                }
                $fp = fopen($correctionCsvPath, 'w');
                foreach ($cClean as $row) { fputcsv($fp, $row); }
                fclose($fp);
            }
        }

        echo json_encode(['success' => true, 'message' => 'Deleted successfully']);
        http_response_code(200);
        exit();
    } else {
        // Regular data save without photo upload
        if (!isset($_SESSION['user_id']) || !isAuthorizedToSave($data, $csvFilePath)) {
            echo json_encode(['message' => 'Forbidden']);
            http_response_code(403);
            exit();
        }
        $updatedData = $data;
    }
}

if (!isset($updatedData) || json_last_error() !== JSON_ERROR_NONE || !is_array($updatedData) || empty($updatedData)) {
    echo json_encode(['message' => 'Invalid data format. Expected a non-empty JSON array of objects.']);
    http_response_code(400);
    exit();
}

// Build a map of old Army No by Ser from existing CSV to detect ID renames and remark changes
$oldArmyBySer = [];
$existingCsvRows = [];
if (file_exists($csvFilePath)) {
    if (($handle = fopen($csvFilePath, 'r')) !== false) {
        $rows = [];
        while (($r = fgetcsv($handle)) !== false) { $rows[] = $r; }
        fclose($handle);
        $existingCsvRows = $rows;
        if (!empty($rows)) {
            $header = $rows[0];
            $idxMap = [];
            foreach ($header as $i => $h) {
                $name = trim(preg_replace('/^\xEF\xBB\xBF/', '', (string)$h));
                $idxMap[strtolower($name)] = $i;
            }
            $iSer = $idxMap['ser'] ?? -1;
            $iArmy = $idxMap['army no'] ?? -1;
            if ($iSer !== -1 && $iArmy !== -1) {
                for ($i = 1; $i < count($rows); $i++) {
                    $row = $rows[$i];
                    $ser = isset($row[$iSer]) ? trim((string)$row[$iSer]) : '';
                    $army = isset($row[$iArmy]) ? trim((string)$row[$iArmy]) : '';
                    if ($ser !== '') $oldArmyBySer[$ser] = $army;
                }
            }
        }
    }
}

// If Army No changed, rename existing profile photo file and update Photo path before writing CSV
if (is_array($updatedData) && !empty($updatedData) && !empty($oldArmyBySer)) {
    foreach ($updatedData as &$row) {
        $ser = isset($row['Ser']) ? trim((string)$row['Ser']) : '';
        $newArmy = isset($row['Army No']) ? trim((string)$row['Army No']) : '';
        $oldArmy = ($ser !== '' && isset($oldArmyBySer[$ser])) ? trim((string)$oldArmyBySer[$ser]) : '';

        // Safeguard: Army No cannot be empty and must contain at least 1 digit from 1-9
        if ($oldArmy !== '' && ($newArmy === '' || !preg_match('/[1-9]/', $newArmy))) {
            $row['Army No'] = $oldArmy;
            $newArmy = $oldArmy;
        }

        if ($ser === '' || $newArmy === '') continue;
        if ($oldArmy === '' || strcasecmp($oldArmy, $newArmy) === 0) continue;

        // Determine current photo file on disk. Try to find the file using glob to support any extension
        $srcPath = '';
        $matches = glob($profilePhotoDir . $oldArmy . '.*');
        if ($matches && count($matches) > 0) {
            $srcPath = $matches[0];
        } else {
            // Fallback: try using the path stored in database.csv
            $currentPhotoRel = isset($row['Photo']) ? trim((string)$row['Photo']) : '';
            if ($currentPhotoRel !== '') {
                $p = __DIR__ . '/' . $currentPhotoRel;
                if (file_exists($p)) {
                    $srcPath = $p;
                }
            }
        }

        if ($srcPath) {
            $ext = pathinfo($srcPath, PATHINFO_EXTENSION);
            if (!$ext) $ext = 'jpg';
            $dstPath = $profilePhotoDir . $newArmy . '.' . strtolower($ext);
            
            // If destination already exists and is same as source, skip; otherwise attempt rename
            $realSrc = realpath($srcPath);
            $realDst = realpath($dstPath);
            if (!$realSrc || !$realDst || $realSrc !== $realDst) {
                @mkdir($profilePhotoDir, 0755, true);
                if (@rename($srcPath, $dstPath)) {
                    $row['Photo'] = 'images/Profile_Photo/' . $newArmy . '.' . strtolower($ext);
                }
            } else {
                // Paths resolve equal; ensure CSV path matches newArmy
                $row['Photo'] = 'images/Profile_Photo/' . $newArmy . '.' . strtolower($ext);
            }
        }
    }
    unset($row);
}

// Prepare CSV content
$output = '';
$headers = array_keys($updatedData[0]); // Get headers from the first object

// Add headers to CSV output
$output .= '"' . implode('","', $headers) . '"' . "\n";

// Add data rows
foreach ($updatedData as $row) {
    $values = [];
    foreach ($headers as $header) {
        // Ensure all values are treated as strings and escape double quotes
        $value = isset($row[$header]) ? str_replace('"', '""', (string)$row[$header]) : '';
        $values[] = '"' . $value . '"';
    }
    $output .= implode(',', $values) . "\n";
}

// Write to CSV file
if (file_put_contents($csvFilePath, $output) === false) {
    echo json_encode(['message' => 'Failed to save data to CSV file. Check file permissions.']);
    http_response_code(500);
    exit();
}

// Update Resource/remarks_meta.json ONLY for remarks that genuinely changed
try {
    $remarksMetaFile = __DIR__ . '/Resource/remarks_meta.json';
    $meta = [];
    if (file_exists($remarksMetaFile)) {
        $raw = @file_get_contents($remarksMetaFile);
        $meta = json_decode($raw, true) ?: [];
    }

    $normalizeRmk = function($v) {
        return trim(preg_replace('/\r\n?/', "\n", (string)$v));
    };

    $oldRmkByArmy = [];
    $oldRmkBySer = [];
    if (!empty($existingCsvRows)) {
        $hdrLow = array_map(function($v) { return strtolower(trim(preg_replace('/^\xEF\xBB\xBF/', '', (string)$v))); }, $existingCsvRows[0]);
        $idxArmy = array_search('army no', $hdrLow);
        $idxRmk = array_search('rmk', $hdrLow);
        $idxSer = array_search('ser', $hdrLow);
        if ($idxArmy !== false && $idxRmk !== false) {
            for ($i = 1; $i < count($existingCsvRows); $i++) {
                $a = isset($existingCsvRows[$i][$idxArmy]) ? trim((string)$existingCsvRows[$i][$idxArmy]) : '';
                $r = isset($existingCsvRows[$i][$idxRmk]) ? $normalizeRmk($existingCsvRows[$i][$idxRmk]) : '';
                $s = ($idxSer !== false && isset($existingCsvRows[$i][$idxSer])) ? trim((string)$existingCsvRows[$i][$idxSer]) : '';
                if ($a !== '') $oldRmkByArmy[$a] = $r;
                if ($s !== '') $oldRmkBySer[$s] = $r;
            }
        }
    }

    $metaChanged = false;
    $nowMs = round(microtime(true) * 1000);
    $nowIso = date('c');

    foreach ($updatedData as $row) {
        $army = isset($row['Army No']) ? trim((string)$row['Army No']) : '';
        $ser = isset($row['Ser']) ? trim((string)$row['Ser']) : '';
        $rmk = isset($row['Rmk']) ? $normalizeRmk($row['Rmk']) : '';
        if ($army === '') continue;

        // Detect if Army No was renamed for this Ser
        $oldArmyForSer = ($ser !== '' && isset($oldArmyBySer[$ser])) ? trim((string)$oldArmyBySer[$ser]) : '';
        if ($oldArmyForSer !== '' && $oldArmyForSer !== $army && isset($meta[$oldArmyForSer])) {
            $meta[$army] = $meta[$oldArmyForSer];
            unset($meta[$oldArmyForSer]);
            $metaChanged = true;
        }

        // Resolve previous remark text (prefer Army No match, fallback to Ser match)
        $hasPreviousRecord = array_key_exists($army, $oldRmkByArmy) || ($ser !== '' && array_key_exists($ser, $oldRmkBySer));
        $oldRmk = array_key_exists($army, $oldRmkByArmy)
            ? $oldRmkByArmy[$army]
            : (($ser !== '' && array_key_exists($ser, $oldRmkBySer)) ? $oldRmkBySer[$ser] : '');

        if ($rmk !== '') {
            // ONLY stamp timestamp when the remark text genuinely changed (or a brand-new person was added with a remark)
            if (!$hasPreviousRecord || $rmk !== $oldRmk) {
                $meta[$army] = [
                    'timestamp' => $nowMs,
                    'updated_at' => $nowIso
                ];
                $metaChanged = true;
            }
        } else {
            if (isset($meta[$army])) {
                unset($meta[$army]);
                $metaChanged = true;
            }
        }
    }

    if ($metaChanged) {
        @file_put_contents($remarksMetaFile, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }
} catch (Exception $e) {
    // Non-critical, ignore
}

// After successful save: if any Army No changed for a Ser, propagate to users.data_access_anchor
try {
    // Build new Army map by Ser from $updatedData
    $newArmyBySer = [];
    foreach ($updatedData as $row) {
        $ser = isset($row['Ser']) ? trim((string)$row['Ser']) : '';
        $army = isset($row['Army No']) ? trim((string)$row['Army No']) : '';
        if ($ser !== '') $newArmyBySer[$ser] = $army;
    }
    // Compute changes: old -> new
    $changes = [];
    foreach ($newArmyBySer as $ser => $newArmy) {
        if ($newArmy === '') continue;
        $oldArmy = $oldArmyBySer[$ser] ?? '';
        if ($oldArmy !== '' && $oldArmy !== $newArmy) {
            $changes[] = [$oldArmy, $newArmy];
        }
    }
    if (!empty($changes)) {
        // Connect to DB (same credentials as auth.php, with auto-fallback)
        $db_host = 'sql109.infinityfree.com';
        $db_user = 'if0_39818461';
        $db_pass = 'princeram5250';
        $db_name = 'if0_39818461_orgchart_db';
        
        $cookie_host = $_SERVER['HTTP_HOST'] ?? '';
        if (strpos($cookie_host, ':') !== false) {
            $cookie_host = explode(':', $cookie_host)[0];
        }
        $isLocalhost = in_array($cookie_host, ['localhost', '127.0.0.1', '[::1]']) || (isset($_SERVER['SERVER_ADDR']) && in_array($_SERVER['SERVER_ADDR'], ['127.0.0.1', '::1']));
        $conn = null;

        if ($isLocalhost) {
            $sqlite_file = __DIR__ . '/orgchart_local.db';
            if (file_exists($sqlite_file) && @filesize($sqlite_file) > 0) {
                require_once __DIR__ . '/sqlite_bridge.php';
                $conn = new SQLite3_MySQLi_Bridge($sqlite_file);
                if ($conn->connect_error) {
                    $conn = null;
                }
            } else {
                $local_mysql_hosts = [
                    ['host' => '127.0.0.1', 'user' => 'root', 'pass' => '', 'name' => 'orgchart_db'],
                    ['host' => '127.0.0.1', 'user' => 'root', 'pass' => 'root', 'name' => 'orgchart_db']
                ];
                foreach ($local_mysql_hosts as $cfg) {
                    mysqli_report(MYSQLI_REPORT_OFF);
                    $test_conn = mysqli_init();
                    mysqli_options($test_conn, MYSQLI_OPT_CONNECT_TIMEOUT, 1);
                    $success = @mysqli_real_connect($test_conn, $cfg['host'], $cfg['user'], $cfg['pass'], '', 3306, null, MYSQLI_CLIENT_FOUND_ROWS);
                    if ($success) {
                        if (@mysqli_select_db($test_conn, $cfg['name'])) {
                            $conn = $test_conn;
                            break;
                        }
                        mysqli_close($test_conn);
                    }
                }
            }
        }

        if (!$conn) {
            if ($isLocalhost) {
                require_once __DIR__ . '/sqlite_bridge.php';
                $conn = new SQLite3_MySQLi_Bridge(__DIR__ . '/orgchart_local.db');
                if ($conn->connect_error) {
                    $conn = null;
                }
            } else {
                mysqli_report(MYSQLI_REPORT_OFF);
                $conn = mysqli_init();
                mysqli_options($conn, MYSQLI_OPT_CONNECT_TIMEOUT, 10);
                $success = @mysqli_real_connect($conn, $db_host, $db_user, $db_pass, $db_name);
                if (!$success) {
                    $conn = null;
                }
            }
        }

        if ($conn && !$conn->connect_error) {
            // Ensure columns exist (idempotent)
            $checkMode = $conn->query("SHOW COLUMNS FROM users LIKE 'data_access_mode'");
            if ($checkMode && $checkMode->num_rows === 0) {
                $conn->query("ALTER TABLE users ADD COLUMN data_access_mode VARCHAR(10) NOT NULL DEFAULT 'path'");
            }
            $checkAnchor = $conn->query("SHOW COLUMNS FROM users LIKE 'data_access_anchor'");
            if ($checkAnchor && $checkAnchor->num_rows === 0) {
                $conn->query("ALTER TABLE users ADD COLUMN data_access_anchor VARCHAR(128) NULL");
            }
            // Update anchors for node mode only
            $stmt = $conn->prepare("UPDATE users SET data_access_anchor = ? WHERE data_access_mode = 'node' AND data_access_anchor = ?");
            if ($stmt) {
                foreach ($changes as [$old, $new]) {
                    $stmt->bind_param('ss', $new, $old);
                    $stmt->execute();
                }
                $stmt->close();
            }
            $conn->close();
        }
    }
} catch (Throwable $e) {
    // Swallow DB errors silently to not break save; could be logged server-side
}

echo json_encode(['message' => 'Data saved successfully!']);
http_response_code(200);
?>
