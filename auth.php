<?php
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
    ini_set('display_startup_errors', 1);
    error_reporting(E_ALL);
}

// Set headers for JSON response
header('Content-Type: application/json');
// Ensure responses are not cached by browsers/proxies
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

// Start session with secure parameters (rotated name to avoid stale cookies)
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

// Ensure user_sessions table exists (cached once per session)
function ensure_user_sessions_table($conn) {
    if (!empty($_SESSION['user_sessions_table_ok'])) return;
    $sql = "CREATE TABLE IF NOT EXISTS user_sessions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        session_token VARCHAR(64) NOT NULL,
        start_time DATETIME NOT NULL,
        last_seen DATETIME NOT NULL,
        end_time DATETIME NULL,
        user_agent VARCHAR(255) NULL,
        ip VARCHAR(45) NULL,
        entry_url VARCHAR(255) NULL,
        client_meta LONGTEXT NULL,
        INDEX (user_id),
        INDEX (session_token),
        INDEX (start_time)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
    @$conn->query($sql);
    // Ensure client_meta exists on older tables
    $chk = @$conn->query("SHOW COLUMNS FROM user_sessions LIKE 'client_meta'");
    if ($chk && $chk->num_rows === 0) {
        @$conn->query("ALTER TABLE user_sessions ADD COLUMN client_meta LONGTEXT NULL");
    }
    $_SESSION['user_sessions_table_ok'] = 1;
}

// Initialize session early (before any endpoint uses $_SESSION)
session_name($session_name);
session_start();

// Database configuration and connection (initialize before handlers)
$db_host = 'sql109.infinityfree.com';
$db_user = 'if0_39818461';
$db_pass = 'princeram5250';
$db_name = 'if0_39818461_orgchart_db';

$isLocalhost = in_array($cookie_host, ['localhost', '127.0.0.1', '[::1]']) || (isset($_SERVER['SERVER_ADDR']) && in_array($_SERVER['SERVER_ADDR'], ['127.0.0.1', '::1']));
$conn = null;

if ($isLocalhost) {
    $sqlite_file = __DIR__ . '/orgchart_local.db';
    // If local SQLite database already exists, bypass MySQL checks entirely for instant loading!
    if (file_exists($sqlite_file) && @filesize($sqlite_file) > 0) {
        require_once __DIR__ . '/sqlite_bridge.php';
        $conn = new SQLite3_MySQLi_Bridge($sqlite_file);
        if ($conn->connect_error) {
            die(json_encode(['success' => false, 'message' => 'SQLite initialization failed: ' . $conn->connect_error]));
        }
    } else {
        // Try local MySQL servers (only on first run if SQLite doesn't exist)
        $local_mysql_hosts = [
            ['host' => '127.0.0.1', 'user' => 'root', 'pass' => '', 'name' => 'orgchart_db'],
            ['host' => '127.0.0.1', 'user' => 'root', 'pass' => 'root', 'name' => 'orgchart_db']
        ];
        
        foreach ($local_mysql_hosts as $cfg) {
            mysqli_report(MYSQLI_REPORT_OFF);
            $test_conn = mysqli_init();
            mysqli_options($test_conn, MYSQLI_OPT_CONNECT_TIMEOUT, 1); // Set a strict 1-second connection timeout!
            $success = @mysqli_real_connect($test_conn, $cfg['host'], $cfg['user'], $cfg['pass'], '', 3306, null, MYSQLI_CLIENT_FOUND_ROWS);
            if ($success) {
                // Ensure db selection works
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
        // SQLite fallback (create on first run)
        require_once __DIR__ . '/sqlite_bridge.php';
        $conn = new SQLite3_MySQLi_Bridge(__DIR__ . '/orgchart_local.db');
        if ($conn->connect_error) {
            die(json_encode(['success' => false, 'message' => 'SQLite initialization failed: ' . $conn->connect_error]));
        }
    } else {
        // Attempt remote connection on the production hosting server
        mysqli_report(MYSQLI_REPORT_OFF);
        $conn = mysqli_init();
        mysqli_options($conn, MYSQLI_OPT_CONNECT_TIMEOUT, 10);
        $success = @mysqli_real_connect($conn, $db_host, $db_user, $db_pass, $db_name);
        if (!$success) {
            die(json_encode(['success' => false, 'message' => 'Database connection failed']));
        }
    }
}

// Set charset (supported by both mysqli and our SQLite bridge)
$conn->set_charset('utf8mb4');

// Support JSON POST bodies (in addition to application/x-www-form-urlencoded)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && empty($_POST)) {
    $raw = file_get_contents('php://input');
    if (is_string($raw) && $raw !== '') {
        $decoded = json_decode($raw, true);
        if (is_array($decoded)) {
            foreach ($decoded as $k => $v) {
                if (!isset($_POST[$k])) {
                    $_POST[$k] = $v;
                }
            }
        }
    }
}

// Remember-me storage
function ensure_remember_tokens_table($conn) {
    @$conn->query("CREATE TABLE IF NOT EXISTS user_remember_tokens (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        selector VARCHAR(24) NOT NULL UNIQUE,
        token_hash CHAR(64) NOT NULL,
        ua_hash CHAR(64) NULL,
        expires DATETIME NOT NULL,
        INDEX (user_id), INDEX (expires)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function set_remember_cookie($conn, $user_id) {
    ensure_remember_tokens_table($conn);
    $selector = bin2hex(random_bytes(12));
    $validator = bin2hex(random_bytes(20));
    $token_hash = hash('sha256', $validator);
    $ua = isset($_SERVER['HTTP_USER_AGENT']) ? $_SERVER['HTTP_USER_AGENT'] : '';
    $ua_hash = hash('sha256', $ua);
    $expires_ts = time() + 60*60*24*30; // 30 days
    $expires = gmdate('Y-m-d H:i:s', $expires_ts);
    $stmt = $conn->prepare('INSERT INTO user_remember_tokens (user_id, selector, token_hash, ua_hash, expires) VALUES (?, ?, ?, ?, ?)');
    $stmt->bind_param('issss', $user_id, $selector, $token_hash, $ua_hash, $expires);
    $stmt->execute();
    $stmt->close();
    $cookie_val = $selector . ':' . $validator;
    setcookie('remember_me', $cookie_val, $expires_ts, '/', $GLOBALS['cookie_host'], false, true);
}

function try_remember_login($conn) {
    if (isset($_SESSION['user_id'])) return true;
    if (empty($_COOKIE['remember_me'])) return false;
    ensure_remember_tokens_table($conn);
    $parts = explode(':', $_COOKIE['remember_me'], 2);
    if (count($parts) !== 2) return false;
    list($selector, $validator) = $parts;
    if ($selector === '' || $validator === '') return false;
    $stmt = $conn->prepare('SELECT user_id, token_hash, ua_hash, expires FROM user_remember_tokens WHERE selector = ? LIMIT 1');
    $stmt->bind_param('s', $selector);
    if (!$stmt->execute()) { $stmt->close(); return false; }
    $res = $stmt->get_result();
    $row = $res ? $res->fetch_assoc() : null;
    $stmt->close();
    if (!$row) return false;
    if (strtotime($row['expires']) < time()) return false;
    $expect = $row['token_hash'];
    $ua = isset($_SERVER['HTTP_USER_AGENT']) ? $_SERVER['HTTP_USER_AGENT'] : '';
    if (!hash_equals($row['ua_hash'], hash('sha256', $ua))) return false;
    if (!hash_equals($expect, hash('sha256', $validator))) return false;
    // Valid: restore session and rotate token
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int)$row['user_id'];
    // Restore username and role
    $uid = (int)$row['user_id'];
    $u = $conn->query('SELECT username, role FROM users WHERE id = ' . $uid . ' LIMIT 1');
    if ($u && ($ur = $u->fetch_assoc())) {
        $_SESSION['username'] = $ur['username'];
        $_SESSION['user_role'] = $ur['role'] ?? 'clk';
    }
    // Rotate token
    set_remember_cookie($conn, $uid);
    return true;
}
// Attempt persistent login if not already authenticated
try_remember_login($conn);

// Auto-close any stale sessions where last_seen is older than cutoff seconds
function auto_close_stale_sessions($conn, $user_id, $cutoffSeconds) {
    if ($user_id <= 0 || $cutoffSeconds <= 0) return;
    $stmt = $conn->prepare('UPDATE user_sessions SET end_time = last_seen WHERE user_id = ? AND end_time IS NULL AND TIMESTAMPDIFF(SECOND, last_seen, UTC_TIMESTAMP()) > ?');
    if ($stmt) {
        $stmt->bind_param('ii', $user_id, $cutoffSeconds);
        $stmt->execute();
        $stmt->close();
    }
}
// Opportunistic sweep for the current user (throttled to once every 60s per session to avoid DB write overhead on every read request)
if (isset($_SESSION['user_id'])) {
    $nowTs = time();
    if (empty($_SESSION['last_stale_sweep']) || ($nowTs - (int)$_SESSION['last_stale_sweep']) >= 60) {
        $_SESSION['last_stale_sweep'] = $nowTs;
        auto_close_stale_sessions($conn, (int)$_SESSION['user_id'], 7*60);
    }
}

function ensure_users_access_columns($conn) {
    if (!empty($_SESSION['users_access_cols_ok'])) return;
    $existing = [];
    if ($res = @$conn->query("SHOW COLUMNS FROM users")) {
        while ($row = $res->fetch_assoc()) {
            if (isset($row['Field'])) $existing[$row['Field']] = true;
        }
        $res->free();
    }
    if (!empty($existing)) {
        if (empty($existing['role'])) {
            @$conn->query("ALTER TABLE users ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'clk'");
            @$conn->query("UPDATE users SET role = 'admin' WHERE username = 'admin'");
        }
        if (empty($existing['data_access'])) {
            @$conn->query("ALTER TABLE users ADD COLUMN data_access TEXT NULL");
        }
        if (empty($existing['data_access_mode'])) {
            @$conn->query("ALTER TABLE users ADD COLUMN data_access_mode VARCHAR(10) NOT NULL DEFAULT 'path'");
        }
        if (empty($existing['data_access_anchor'])) {
            @$conn->query("ALTER TABLE users ADD COLUMN data_access_anchor VARCHAR(128) NULL");
        }
        $_SESSION['users_access_cols_ok'] = 1;
    }
}
// Encryption utilities (AES-256-GCM). Require key via environment OR config.
function get_enc_key() {
    // Prefer environment variable. Example: set ORGCHART_ENC_KEY to a 32-byte base64 string
    $b64 = getenv('ORGCHART_ENC_KEY');
    if ($b64) {
        $key = base64_decode($b64, true);
        if ($key !== false && strlen($key) === 32) return $key;
    }
    // Optionally, allow a local file secret.key (raw 32 bytes or base64). Comment out if not desired.
    $secretFile = __DIR__ . '/secret.key';
    if (is_readable($secretFile)) {
        $raw = file_get_contents($secretFile);
        $key = base64_decode(trim($raw), true);
        if ($key !== false && strlen($key) === 32) return $key;
        if (strlen($raw) === 32) return $raw; // raw bytes
    }
    return null; // No key available
}

function enc_encrypt($plaintext, $key) {
    $iv = random_bytes(12); // 96-bit IV for GCM
    $tag = '';
    $cipher = openssl_encrypt($plaintext, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    if ($cipher === false) return null;
    return [
        'cipher' => $cipher,
        'iv' => $iv,
        'tag' => $tag
    ];
}

function enc_decrypt($cipher, $iv, $tag, $key) {
    return openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
}

function users_has_enc_columns($conn) {
    static $cached = null;
    if ($cached !== null) return $cached;
    $cols = [
        'password_enc' => false,
        'password_iv' => false,
        'password_tag' => false
    ];
    $res = $conn->query("SHOW COLUMNS FROM users");
    if ($res) {
        while ($row = $res->fetch_assoc()) {
            $name = $row['Field'];
            if (isset($cols[$name])) $cols[$name] = true;
        }
        $res->free();
    }
    $cached = ($cols['password_enc'] && $cols['password_iv'] && $cols['password_tag']);
    return $cached;
}

// Add a new user (admin only or any authenticated user depending on policy)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'add_user') {
    if (!isset($_SESSION['user_id'])) {
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }

    $username = trim($_POST['username'] ?? '');
    $password = $_POST['password'] ?? '';

    if ($username === '' || $password === '') {
        echo json_encode(['success' => false, 'message' => 'Username and password are required.']);
        exit;
    }
    if (strlen($password) < 8) {
        echo json_encode(['success' => false, 'message' => 'Password must be at least 8 characters.']);
        exit;
    }

    // Check duplicate username
    $stmt = $conn->prepare('SELECT id FROM users WHERE username = ? LIMIT 1');
    $stmt->bind_param('s', $username);
    $stmt->execute();
    $stmt->store_result();
    if ($stmt->num_rows > 0) {
        $stmt->close();
        echo json_encode(['success' => false, 'message' => 'Username already exists.']);
        exit;
    }
    $stmt->close();

    $hash = password_hash($password, PASSWORD_DEFAULT);
    $useEnc = users_has_enc_columns($conn);
    $key = get_enc_key();
    if ($useEnc && $key) {
        $p = enc_encrypt($password, $key);
        if ($p === null) {
            echo json_encode(['success' => false, 'message' => 'Encryption error.']);
            exit;
        }
        $stmt = $conn->prepare('INSERT INTO users (username, password_hash, password_enc, password_iv, password_tag) VALUES (?, ?, ?, ?, ?)');
        $stmt->bind_param('sssss', $username, $hash, $p['cipher'], $p['iv'], $p['tag']);
    } else {
        $stmt = $conn->prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
        $stmt->bind_param('ss', $username, $hash);
    }
    if ($stmt->execute()) {
        $new_id = $stmt->insert_id;
        $stmt->close();
        echo json_encode(['success' => true, 'id' => (int)$new_id]);
    } else {
        $err = $conn->error;
        $stmt->close();
        echo json_encode(['success' => false, 'message' => 'Failed to add user.']);
    }
    exit;
}

// End a specific session by ID (owner or admin)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'end_session_by_id') {
    if (!isset($_SESSION['user_id'])) { echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    $sid = isset($_POST['session_id']) ? (int)$_POST['session_id'] : 0;
    if ($sid <= 0) { echo json_encode(['success' => false, 'message' => 'Invalid session']); exit; }
    $isAdmin = (isset($_SESSION['username']) && strtolower($_SESSION['username']) === 'admin');
    // lookup owner
    $stmt = $conn->prepare('SELECT user_id, end_time FROM user_sessions WHERE id = ?');
    $stmt->bind_param('i', $sid);
    if (!$stmt->execute()) { $stmt->close(); echo json_encode(['success' => false, 'message' => 'Query failed']); exit; }
    $res = $stmt->get_result();
    $row = $res ? $res->fetch_assoc() : null;
    $stmt->close();
    if (!$row) { echo json_encode(['success' => false, 'message' => 'Not found']); exit; }
    if (!$isAdmin && (int)$row['user_id'] !== (int)$_SESSION['user_id']) { echo json_encode(['success' => false, 'message' => 'Forbidden']); exit; }
    if (!empty($row['end_time'])) { echo json_encode(['success' => true, 'ended' => false, 'message' => 'Already ended']); exit; }
    // Grace period: if there was recent activity, do not end this session yet
    $graceSeconds = 180; // 3 minutes (longer than 2-min heartbeat) to avoid ending while another tab is still active or user reopens immediately
    $lastSeen = 0;
    $stmtLs = $conn->prepare('SELECT last_seen FROM user_sessions WHERE id = ?');
    $stmtLs->bind_param('i', $sid);
    if ($stmtLs->execute()) {
        $rs = $stmtLs->get_result();
        if ($r = $rs->fetch_assoc()) {
            $lastSeen = isset($r['last_seen']) ? strtotime($r['last_seen'].' UTC') : 0;
        }
    }
    $stmtLs->close();
    if ($lastSeen > 0 && (time() - $lastSeen) <= $graceSeconds) {
        echo json_encode(['success' => false, 'ended' => false, 'message' => 'Recent activity detected. Try again shortly.']);
        exit;
    }
    $now = gmdate('Y-m-d H:i:s');
    $stmt2 = $conn->prepare('UPDATE user_sessions SET end_time = ? WHERE id = ? AND end_time IS NULL');
    $stmt2->bind_param('si', $now, $sid);
    $ok = $stmt2->execute();
    $stmt2->close();
    echo json_encode(['success' => (bool)$ok, 'ended' => (bool)$ok]);
    exit;
}

// Delete a specific session by ID (owner or admin)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'delete_session') {
    if (!isset($_SESSION['user_id'])) { echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    $sid = isset($_POST['session_id']) ? (int)$_POST['session_id'] : 0;
    if ($sid <= 0) { echo json_encode(['success' => false, 'message' => 'Invalid session']); exit; }
    $isAdmin = (isset($_SESSION['username']) && strtolower($_SESSION['username']) === 'admin');
    $stmt = $conn->prepare('SELECT user_id FROM user_sessions WHERE id = ?');
    $stmt->bind_param('i', $sid);
    if (!$stmt->execute()) { $stmt->close(); echo json_encode(['success' => false, 'message' => 'Query failed']); exit; }
    $res = $stmt->get_result();
    $row = $res ? $res->fetch_assoc() : null;
    $stmt->close();
    if (!$row) { echo json_encode(['success' => false, 'message' => 'Not found']); exit; }
    if (!$isAdmin && (int)$row['user_id'] !== (int)$_SESSION['user_id']) { echo json_encode(['success' => false, 'message' => 'Forbidden']); exit; }
    $stmt2 = $conn->prepare('DELETE FROM user_sessions WHERE id = ?');
    $stmt2->bind_param('i', $sid);
    $ok = $stmt2->execute();
    $stmt2->close();
    echo json_encode(['success' => (bool)$ok]);
    exit;
}

// Admin-only decrypt endpoint: returns plaintext password for a user
if (isset($_GET['action']) && $_GET['action'] === 'decrypt_user_password') {
    if (!isset($_SESSION['user_id']) || !isset($_SESSION['username']) || $_SESSION['username'] !== 'admin') {
        echo json_encode(['success' => false, 'message' => 'Forbidden']);
        exit;
    }
    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id <= 0) {
        echo json_encode(['success' => false, 'message' => 'Invalid user ID']);
        exit;
    }
    if (!users_has_enc_columns($conn)) {
        echo json_encode(['success' => false, 'message' => 'Decryption not available. Missing columns.']);
        exit;
    }
    $key = get_enc_key();
    if (!$key) {
        echo json_encode(['success' => false, 'message' => 'Decryption key not configured.']);
        exit;
    }
    $stmt = $conn->prepare('SELECT password_enc, password_iv, password_tag FROM users WHERE id = ?');
    $stmt->bind_param('i', $id);
    $stmt->execute();
    $res = $stmt->get_result();
    $row = $res->fetch_assoc();
    $stmt->close();
    if (!$row || !$row['password_enc']) {
        echo json_encode(['success' => false, 'message' => 'No encrypted password available']);
        exit;
    }
    $plain = enc_decrypt($row['password_enc'], $row['password_iv'], $row['password_tag'], $key);
    if ($plain === false || $plain === null) {
        echo json_encode(['success' => false, 'message' => 'Decryption failed']);
        exit;
    }
    echo json_encode(['success' => true, 'password' => $plain]);
    exit;
}

// Sanitize data access path: remove standalone 'HQ' tokens and extra spaces/commas
function sanitize_access_path($s) {
    if (!is_string($s) || $s === '') return '';
    $parts = preg_split('/\s*,\s*/', $s);
    $clean = [];
    foreach ($parts as $p) {
        // remove standalone HQ (not matching BHQ etc.) and trim
        $p = preg_replace('/\bHQ\b/i', '', $p);
        $p = trim(preg_replace('/\s+/', ' ', $p));
        if ($p !== '') $clean[] = $p;
    }
    return implode(', ', $clean);
}

// Update an existing user (username and/or password)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'update_user') {
    if (!isset($_SESSION['user_id'])) {
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }

    $id = isset($_POST['id']) ? (int)$_POST['id'] : 0;
    $username = trim($_POST['username'] ?? '');
    $password = $_POST['password'] ?? '';

    if ($id <= 0 || $username === '') {
        echo json_encode(['success' => false, 'message' => 'Invalid input.']);
        exit;
    }

    // Prevent duplicate username for other users
    $stmt = $conn->prepare('SELECT id FROM users WHERE username = ? AND id <> ? LIMIT 1');
    $stmt->bind_param('si', $username, $id);
    $stmt->execute();
    $stmt->store_result();
    if ($stmt->num_rows > 0) {
        $stmt->close();
        echo json_encode(['success' => false, 'message' => 'Username already exists.']);
        exit;
    }
    $stmt->close();

    if ($password !== '') {
        if (strlen($password) < 8) {
            echo json_encode(['success' => false, 'message' => 'Password must be at least 8 characters.']);
            exit;
        }
        $hash = password_hash($password, PASSWORD_DEFAULT);
        $useEnc = users_has_enc_columns($conn);
        $key = get_enc_key();
        if ($useEnc && $key) {
            $p = enc_encrypt($password, $key);
            if ($p === null) {
                echo json_encode(['success' => false, 'message' => 'Encryption error.']);
                exit;
            }
            $stmt = $conn->prepare('UPDATE users SET username = ?, password_hash = ?, password_enc = ?, password_iv = ?, password_tag = ? WHERE id = ?');
            $stmt->bind_param('sssssi', $username, $hash, $p['cipher'], $p['iv'], $p['tag'], $id);
        } else {
            $stmt = $conn->prepare('UPDATE users SET username = ?, password_hash = ? WHERE id = ?');
            $stmt->bind_param('ssi', $username, $hash, $id);
        }
    } else {
        $stmt = $conn->prepare('UPDATE users SET username = ? WHERE id = ?');
        $stmt->bind_param('si', $username, $id);
    }

    if ($stmt->execute()) {
        $stmt->close();
        echo json_encode(['success' => true]);
    } else {
        $stmt->close();
        echo json_encode(['success' => false, 'message' => 'Failed to update user.']);
    }
    exit;
}

// Delete a user
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'delete_user') {
    if (!isset($_SESSION['user_id'])) {
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }

    $id = isset($_POST['id']) ? (int)$_POST['id'] : 0;
    if ($id <= 0) {
        echo json_encode(['success' => false, 'message' => 'Invalid user ID']);
        exit;
    }

    // Prevent deleting admin
    if ($id === 1) {
        echo json_encode(['success' => false, 'message' => 'Cannot delete admin user']);
        exit;
    }

    // Delete the user
    $stmt = $conn->prepare('DELETE FROM users WHERE id = ?');
    $stmt->bind_param('i', $id);
    if ($stmt->execute()) {
        if ($stmt->affected_rows > 0) {
            echo json_encode(['success' => true]);
        } else {
            echo json_encode(['success' => false, 'message' => 'User not found']);
        }
    } else {
        echo json_encode(['success' => false, 'message' => 'Failed to delete user']);
    }
    $stmt->close();
    exit;
}

// (session and DB already initialized above)

// Handle login
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'login') {
    $username = $conn->real_escape_string(trim($_POST['username'] ?? ''));
    $password = $_POST['password'] ?? '';

    ensure_users_access_columns($conn);

    // Get user from database including role and data_access in a single query
    $stmt = $conn->prepare("SELECT id, username, password_hash, role, data_access, data_access_mode, data_access_anchor FROM users WHERE username = ?");
    $stmt->bind_param("s", $username);
    $stmt->execute();
    $result = $stmt->get_result();

    if ($user = $result->fetch_assoc()) {
        if (password_verify($password, $user['password_hash'])) {
            $role = $user['role'] ?? (($user['username'] === 'admin') ? 'admin' : 'clk');
            $access = isset($user['data_access']) ? sanitize_access_path($user['data_access']) : '';
            $mode = isset($user['data_access_mode']) && $user['data_access_mode'] !== '' ? $user['data_access_mode'] : 'path';
            $anchor = isset($user['data_access_anchor']) ? $user['data_access_anchor'] : '';

            // Password is correct, harden session
            session_regenerate_id(true);
            $_SESSION['user_id'] = $user['id'];
            $_SESSION['username'] = $user['username'];
            $_SESSION['user_role'] = $role;
            $_SESSION['data_access'] = $access;
            $_SESSION['data_access_mode'] = $mode;
            $_SESSION['data_access_anchor'] = $anchor;

            set_remember_cookie($conn, (int)$user['id']);
            @session_write_close();
            echo json_encode([
                'success' => true,
                'user_id' => (int)$user['id'],
                'username' => $user['username'],
                'role' => $role,
                'data_access' => $access,
                'data_access_mode' => $mode,
                'data_access_anchor' => $anchor
            ]);
            exit;
        }
    }

    @session_write_close();
    // If we get here, login failed
    echo json_encode(['success' => false, 'message' => 'Invalid username or password']);
    exit;
}

// Check if user is logged in (also returns role and data_access in one round-trip)
if (isset($_GET['action']) && $_GET['action'] === 'check') {
    if (isset($_SESSION['user_id'])) {
        $uid = (int)$_SESSION['user_id'];
        $uname = $_SESSION['username'] ?? '';
        ensure_users_access_columns($conn);
        $role = isset($_SESSION['user_role']) ? $_SESSION['user_role'] : '';
        $access = '';
        $mode = 'path';
        $anchor = '';
        $stmt = $conn->prepare('SELECT role, data_access, data_access_mode, data_access_anchor FROM users WHERE id = ? LIMIT 1');
        if ($stmt) {
            $stmt->bind_param('i', $uid);
            if ($stmt->execute()) {
                $res = $stmt->get_result();
                if ($row = ($res ? $res->fetch_assoc() : null)) {
                    if (!empty($row['role'])) {
                        $role = $row['role'];
                        $_SESSION['user_role'] = $role;
                    }
                    $access = isset($row['data_access']) ? sanitize_access_path($row['data_access']) : '';
                    $mode = (isset($row['data_access_mode']) && $row['data_access_mode'] !== '') ? $row['data_access_mode'] : 'path';
                    $anchor = isset($row['data_access_anchor']) ? $row['data_access_anchor'] : '';
                }
            }
            $stmt->close();
        }
        @session_write_close();
        echo json_encode([
            'authenticated' => true,
            'username' => $uname,
            'user_id' => $uid,
            'role' => $role,
            'data_access' => $access,
            'data_access_mode' => $mode,
            'data_access_anchor' => $anchor
        ]);
    } else {
        @session_write_close();
        echo json_encode(['authenticated' => false]);
    }
    exit;
}

// Logout
if (isset($_GET['action']) && $_GET['action'] === 'logout') {
    // Revoke remember-me tokens if we know the user
    if (isset($_SESSION['user_id'])) {
        ensure_remember_tokens_table($conn);
        $uid = (int)$_SESSION['user_id'];
        @$conn->query('DELETE FROM user_remember_tokens WHERE user_id = ' . $uid);
    } else if (!empty($_COOKIE['remember_me'])) {
        // Fallback: remove by selector only
        ensure_remember_tokens_table($conn);
        $parts = explode(':', $_COOKIE['remember_me'], 2);
        if (count($parts) === 2) {
            $sel = $conn->real_escape_string($parts[0]);
            @$conn->query("DELETE FROM user_remember_tokens WHERE selector = '".$sel."'");
        }
    }
    // Clear remember-me cookie
    if (isset($_COOKIE['remember_me'])) {
        setcookie('remember_me', '', time() - 3600, '/', $GLOBALS['cookie_host'], false, true);
        unset($_COOKIE['remember_me']);
    }

    // Unset all session variables
    // Before destroying, close all active sessions for this user
    if (isset($_SESSION['user_id'])) {
        $uid = (int)$_SESSION['user_id'];
        $now = gmdate('Y-m-d H:i:s');
        $stmt = $conn->prepare('UPDATE user_sessions SET end_time = ? WHERE user_id = ? AND end_time IS NULL');
        if ($stmt) { $stmt->bind_param('si', $now, $uid); $stmt->execute(); $stmt->close(); }
    }
    $_SESSION = [];

    // Delete PHP session cookie
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
    }

    // Destroy the session
    session_destroy();

    echo json_encode(['success' => true]);
    exit;
}

// List users (admin first) - only for authenticated users
if (isset($_GET['action']) && $_GET['action'] === 'list_users') {
    if (!isset($_SESSION['user_id'])) {
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }

    $users = [];
    // Order with admin first, then others alphabetically
    $sql = "SELECT id, username FROM users ORDER BY (username = 'admin') DESC, username ASC";
    if ($res = $conn->query($sql)) {
        while ($row = $res->fetch_assoc()) {
            $users[] = [
                'id' => (int)$row['id'],
                'username' => $row['username']
            ];
        }
        echo json_encode(['success' => true, 'users' => $users]);
    } else {
        echo json_encode(['success' => false, 'message' => 'Failed to fetch users']);
    }
    exit;
}

// Update username for logged-in user
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'update_username') {
    if (!isset($_SESSION['user_id'])) {
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }

    $user_id = (int)($_SESSION['user_id']);
    $newUsername = trim($_POST['newUsername'] ?? '');
    $password = $_POST['password'] ?? '';

    if ($newUsername === '') {
        echo json_encode(['success' => false, 'message' => 'New username cannot be empty']);
        exit;
    }

    // Prevent changing to forbidden usernames
    $forbiddenUsernames = ['admin', 'administrator', 'superuser'];
    if (in_array(strtolower($newUsername), $forbiddenUsernames)) {
        echo json_encode(['success' => false, 'message' => 'This username is not allowed.']);
        exit;
    }

    // Fetch current password hash and username
    $stmt = $conn->prepare("SELECT password_hash, username FROM users WHERE id = ?");
    $stmt->bind_param("i", $user_id);
    $stmt->execute();
    $result = $stmt->get_result();
    $row = $result->fetch_assoc();
    if (!$row) {
        echo json_encode(['success' => false, 'message' => 'User not found']);
        exit;
    }

    if (!password_verify($password, $row['password_hash'])) {
        echo json_encode(['success' => false, 'message' => 'Password is incorrect']);
        exit;
    }

    // Prevent admin username change
    if (strtolower($row['username']) === 'admin') {
        echo json_encode(['success' => false, 'message' => 'Admin username cannot be changed']);
        exit;
    }

    // Check for duplicate username
    $stmt2 = $conn->prepare('SELECT id FROM users WHERE username = ? AND id <> ? LIMIT 1');
    $stmt2->bind_param('si', $newUsername, $user_id);
    $stmt2->execute();
    $stmt2->store_result();
    if ($stmt2->num_rows > 0) {
        $stmt2->close();
        echo json_encode(['success' => false, 'message' => 'Username already exists.']);
        exit;
    }
    $stmt2->close();

    // Update username
    $stmt3 = $conn->prepare("UPDATE users SET username = ? WHERE id = ?");
    $stmt3->bind_param("si", $newUsername, $user_id);
    if ($stmt3->execute()) {
        // Update session username
        $oldUsername = $row['username'];
        $_SESSION['username'] = $newUsername;

        // Propagate username change inside 'star' columns of Abbr_2022.csv and glossary.csv
        $csvs = [
            __DIR__ . '/Resource/Abbr_2022.csv',
            __DIR__ . '/Resource/glossary.csv'
        ];
        foreach ($csvs as $csvPath) {
            if (!file_exists($csvPath)) continue;
            $rows = [];
            if (($h = fopen($csvPath, 'r')) !== false) {
                while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
                fclose($h);
            }
            if (empty($rows)) continue;
            $header = $rows[0];
            $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $header);
            $iStar = array_search('star', $hdrLow);
            if ($iStar === false) continue;
            $changed = false;
            for ($i = 1; $i < count($rows); $i++) {
                $rowc = $rows[$i];
                $cell = isset($rowc[$iStar]) ? (string)$rowc[$iStar] : '';
                if ($cell === '') continue;
                $tokens = array_values(array_filter(array_map('trim', explode(',', $cell)), function($s){ return $s !== ''; }));
                $updated = false;
                for ($k = 0; $k < count($tokens); $k++) {
                    if (strcasecmp($tokens[$k], $oldUsername) === 0) {
                        $tokens[$k] = $newUsername;
                        $updated = true;
                    }
                }
                if ($updated) {
                    $rows[$i][$iStar] = implode(',', $tokens);
                    $changed = true;
                }
            }
            if ($changed) {
                $fp = fopen($csvPath, 'w');
                foreach ($rows as $rw) { fputcsv($fp, $rw); }
                fclose($fp);
            }
        }

        echo json_encode(['success' => true]);
    } else {
        echo json_encode(['success' => false, 'message' => 'Failed to update username']);
    }
    exit;
}

// Change password for logged-in user
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'change_password') {
    if (!isset($_SESSION['user_id'])) {
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }

    $user_id = (int)($_SESSION['user_id']);
    $present = $_POST['present'] ?? '';
    $newPassword = $_POST['newPassword'] ?? '';

    if (strlen($newPassword) < 8) {
        echo json_encode(['success' => false, 'message' => 'New password must be at least 8 characters']);
        exit;
    }

    // Fetch current password hash
    $stmt = $conn->prepare("SELECT password_hash FROM users WHERE id = ?");
    $stmt->bind_param("i", $user_id);
    $stmt->execute();
    $result = $stmt->get_result();
    $row = $result->fetch_assoc();
    if (!$row) {
        echo json_encode(['success' => false, 'message' => 'User not found']);
        exit;
    }

    if (!password_verify($present, $row['password_hash'])) {
        echo json_encode(['success' => false, 'message' => 'Present password is incorrect']);
        exit;
    }

    // Update password hash
    $newHash = password_hash($newPassword, PASSWORD_DEFAULT);
    $stmt2 = $conn->prepare("UPDATE users SET password_hash = ? WHERE id = ?");
    $stmt2->bind_param("si", $newHash, $user_id);
    if ($stmt2->execute()) {
        echo json_encode(['success' => true]);
    } else {
        echo json_encode(['success' => false, 'message' => 'Failed to update password']);
    }
    exit;
}

// Get user role
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'get_user_role') {
    if (!isset($_SESSION['user_id'])) {
        @session_write_close();
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }
    
    $user_id = isset($_POST['user_id']) ? (int)$_POST['user_id'] : 0;
    if ($user_id <= 0) {
        @session_write_close();
        echo json_encode(['success' => false, 'message' => 'Invalid user ID']);
        exit;
    }
    
    ensure_users_access_columns($conn);
    @session_write_close();
    
    $stmt = $conn->prepare('SELECT role FROM users WHERE id = ?');
    $stmt->bind_param('i', $user_id);
    $stmt->execute();
    $result = $stmt->get_result();
    
    if ($result->num_rows > 0) {
        $user = $result->fetch_assoc();
        echo json_encode(['success' => true, 'role' => $user['role']]);
    } else {
        echo json_encode(['success' => false, 'message' => 'User not found']);
    }
    $stmt->close();
    exit;
}

// Get current user's role
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'get_current_user_role') {
    if (!isset($_SESSION['user_id'])) {
        @session_write_close();
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }
    
    $user_id = (int)$_SESSION['user_id'];
    ensure_users_access_columns($conn);
    @session_write_close();
    
    $stmt = $conn->prepare('SELECT role FROM users WHERE id = ?');
    $stmt->bind_param('i', $user_id);
    $stmt->execute();
    $result = $stmt->get_result();
    
    if ($result->num_rows > 0) {
        $user = $result->fetch_assoc();
        echo json_encode(['success' => true, 'role' => $user['role']]);
    } else {
        echo json_encode(['success' => false, 'message' => 'User not found']);
    }
    $stmt->close();
    exit;
}

// Get user data access path/mode/anchor
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'get_user_data_access') {
    if (!isset($_SESSION['user_id'])) {
        @session_write_close();
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }

    $user_id = isset($_POST['user_id']) ? (int)$_POST['user_id'] : 0;
    if ($user_id <= 0) {
        @session_write_close();
        echo json_encode(['success' => false, 'message' => 'Invalid user ID']);
        exit;
    }

    ensure_users_access_columns($conn);
    @session_write_close();

    $stmt = $conn->prepare('SELECT data_access, data_access_mode, data_access_anchor FROM users WHERE id = ?');
    $stmt->bind_param('i', $user_id);
    $stmt->execute();
    $result = $stmt->get_result();
    if ($row = $result->fetch_assoc()) {
        $access = isset($row['data_access']) ? sanitize_access_path($row['data_access']) : '';
        $mode = isset($row['data_access_mode']) ? $row['data_access_mode'] : 'path';
        $anchor = isset($row['data_access_anchor']) ? $row['data_access_anchor'] : '';
        echo json_encode(['success' => true, 'data_access' => $access, 'data_access_mode' => $mode, 'data_access_anchor' => $anchor]);
    } else {
        echo json_encode(['success' => false, 'message' => 'User not found']);
    }
    $stmt->close();
    exit;
}

// Update user role and access
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'update_user_role') {
    if (!isset($_SESSION['user_id'])) {
        echo json_encode(['success' => false, 'message' => 'Not authenticated']);
        exit;
    }
    // Admin-only operation (defense-in-depth)
    if (!isset($_SESSION['username']) || strtolower($_SESSION['username']) !== 'admin') {
        echo json_encode(['success' => false, 'message' => 'Forbidden']);
        exit;
    }
    
    $user_id = isset($_POST['user_id']) ? (int)$_POST['user_id'] : 0;
    $role = isset($_POST['role']) ? trim($_POST['role']) : '';
    $data_access = isset($_POST['data_access']) ? trim($_POST['data_access']) : '';
    $data_access_mode = isset($_POST['data_access_mode']) ? trim($_POST['data_access_mode']) : 'path';
    $data_access_anchor = isset($_POST['data_access_anchor']) ? trim($_POST['data_access_anchor']) : '';
    
    if ($user_id <= 0) {
        echo json_encode(['success' => false, 'message' => 'Invalid user ID']);
        exit;
    }
    
    $valid_roles = ['admin', 'admin_knowledge', 'co', 'coy_comd', 'clk', 'contgt_comd', 'dy_contgt_comd', 'pl_comd', 'sp_pl_comd', 'mech_pl_comd', 'coy_2ic'];
    if (!in_array($role, $valid_roles)) {
        echo json_encode(['success' => false, 'message' => 'Invalid role']);
        exit;
    }
    
    ensure_users_access_columns($conn);
    
    // Check if this is the admin user (username 'admin')
    $stmt = $conn->prepare('SELECT username FROM users WHERE id = ?');
    $stmt->bind_param('i', $user_id);
    $stmt->execute();
    $result = $stmt->get_result();
    $user = $result->fetch_assoc();
    
    if ($user && $user['username'] === 'admin') {
        // Preserve existing behavior: do not allow any save that changes admin role.
        echo json_encode(['success' => false, 'message' => 'Admin role cannot be changed']);
        exit;
    }
    
    // Sanitize inputs and validate mode
    $data_access = sanitize_access_path($data_access);
    $data_access_mode = in_array($data_access_mode, ['path','node']) ? $data_access_mode : 'path';
    if ($data_access_mode === 'node' && $data_access_anchor === '') {
        echo json_encode(['success' => false, 'message' => 'Anchor ID is required for node mode']);
        exit;
    }

    // Update role and data_access together (with mode and anchor)
    $stmt = $conn->prepare('UPDATE users SET role = ?, data_access = ?, data_access_mode = ?, data_access_anchor = ? WHERE id = ?');
    $stmt->bind_param('ssssi', $role, $data_access, $data_access_mode, $data_access_anchor, $user_id);
    
    if ($stmt->execute()) {
        echo json_encode(['success' => true]);
    } else {
        echo json_encode(['success' => false, 'message' => 'Failed to update role']);
    }
    exit;
}

// ---- Session tracking endpoints ----

// Start or resume a session for the current user (per-tab token)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'session_start') {
    if (!isset($_SESSION['user_id'])) { @session_write_close(); echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    ensure_user_sessions_table($conn);
    $user_id = (int)$_SESSION['user_id'];
    @session_write_close();
    $token = trim($_POST['session_token'] ?? '');
    $entry_url = trim($_POST['entry_url'] ?? '');
    if ($token === '') { echo json_encode(['success' => false, 'message' => 'Missing token']); exit; }
    $now = gmdate('Y-m-d H:i:s');
    // Try to find an active session for this user+token
    $stmt = $conn->prepare('SELECT id, last_seen FROM user_sessions WHERE user_id = ? AND session_token = ? AND end_time IS NULL ORDER BY start_time DESC LIMIT 1');
    $stmt->bind_param('is', $user_id, $token);
    $stmt->execute();
    $res = $stmt->get_result();
    $row = $res ? $res->fetch_assoc() : null;
    $stmt->close();
    if ($row && isset($row['id'])) {
        $sid = (int)$row['id'];
        // If idle gap exceeded threshold, close previous session and create a new one
        $splitThreshold = 7 * 60; // seconds; matches Active cutoff
        $last = isset($row['last_seen']) ? strtotime($row['last_seen'].' UTC') : 0;
        if ($last > 0 && (time() - $last) > $splitThreshold) {
            // End the old session at its last_seen timestamp
            $endAt = gmdate('Y-m-d H:i:s', $last);
            $stmtEnd = $conn->prepare('UPDATE user_sessions SET end_time = ? WHERE id = ? AND end_time IS NULL');
            $stmtEnd->bind_param('si', $endAt, $sid);
            $stmtEnd->execute();
            $stmtEnd->close();
            // fall through to create a fresh session below
        } else {
            // Resume the same session
            $stmt2 = $conn->prepare('UPDATE user_sessions SET last_seen = ? WHERE id = ?');
            $stmt2->bind_param('si', $now, $sid);
            $stmt2->execute();
            $stmt2->close();
            echo json_encode(['success' => true, 'session_id' => $sid, 'resumed' => true]);
            exit;
        }
    }
    $ua = isset($_SERVER['HTTP_USER_AGENT']) ? substr($_SERVER['HTTP_USER_AGENT'], 0, 255) : '';
    $ip = isset($_SERVER['REMOTE_ADDR']) ? substr($_SERVER['REMOTE_ADDR'], 0, 45) : '';
    $stmt3 = $conn->prepare('INSERT INTO user_sessions (user_id, session_token, start_time, last_seen, end_time, user_agent, ip, entry_url) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)');
    $stmt3->bind_param('issssss', $user_id, $token, $now, $now, $ua, $ip, $entry_url);
    if ($stmt3->execute()) {
        $sid = $stmt3->insert_id;
        $stmt3->close();
        echo json_encode(['success' => true, 'session_id' => (int)$sid]);
    } else {
        $err = $conn->error;
        $stmt3->close();
        echo json_encode(['success' => false, 'message' => 'Failed to start session']);
    }
    exit;
}

// Heartbeat: update last_seen
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'session_heartbeat') {
    if (!isset($_SESSION['user_id'])) { @session_write_close(); echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    $user_id = (int)$_SESSION['user_id'];
    @session_write_close();
    $sid = isset($_POST['session_id']) ? (int)$_POST['session_id'] : 0;
    if ($sid <= 0) { echo json_encode(['success' => false, 'message' => 'Invalid session']); exit; }
    $now = gmdate('Y-m-d H:i:s');
    $stmt = $conn->prepare('UPDATE user_sessions SET last_seen = ? WHERE id = ? AND user_id = ? AND end_time IS NULL');
    $stmt->bind_param('sii', $now, $sid, $user_id);
    $ok = $stmt->execute();
    $stmt->close();
    echo json_encode(['success' => (bool)$ok]);
    exit;
}

// End session: mark end_time
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'session_end') {
    if (!isset($_SESSION['user_id'])) { echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    $user_id = (int)$_SESSION['user_id'];
    $sid = isset($_POST['session_id']) ? (int)$_POST['session_id'] : 0;
    if ($sid <= 0) { echo json_encode(['success' => false, 'message' => 'Invalid session']); exit; }
    $now = gmdate('Y-m-d H:i:s');
    $stmt = $conn->prepare('UPDATE user_sessions SET end_time = ? WHERE id = ? AND user_id = ? AND end_time IS NULL');
    $stmt->bind_param('sii', $now, $sid, $user_id);
    $ok = $stmt->execute();
    $stmt->close();
    echo json_encode(['success' => (bool)$ok]);
    exit;
}

// Fetch sessions for a user (self or by admin)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'get_user_sessions') {
    if (!isset($_SESSION['user_id'])) { echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    $req_user_id = isset($_POST['user_id']) ? (int)$_POST['user_id'] : 0;
    if ($req_user_id <= 0) { echo json_encode(['success' => false, 'message' => 'Invalid user ID']); exit; }
    $isAdmin = (isset($_SESSION['username']) && strtolower($_SESSION['username']) === 'admin');
    if (!$isAdmin && $req_user_id !== (int)$_SESSION['user_id']) {
        echo json_encode(['success' => false, 'message' => 'Forbidden']);
        exit;
    }
    ensure_user_sessions_table($conn);
    $sessions = [];
    $stmt = $conn->prepare('SELECT id, start_time, last_seen, end_time FROM user_sessions WHERE user_id = ? ORDER BY start_time DESC');
    $stmt->bind_param('i', $req_user_id);
    if ($stmt->execute()) {
        $res = $stmt->get_result();
        $now = time();
        $idleCutoff = 7 * 60; // 7 minutes
        while ($row = $res->fetch_assoc()) {
            $last = isset($row['last_seen']) ? strtotime($row['last_seen'].' UTC') : 0;
            $ended = isset($row['end_time']) && $row['end_time'] !== null;
            $active = (!$ended && $last > 0 && ($now - $last) <= $idleCutoff);
            $sessions[] = [
                'id' => (int)$row['id'],
                'start_time' => (string)$row['start_time'],
                'last_seen' => (string)$row['last_seen'],
                'end_time' => isset($row['end_time']) ? (string)$row['end_time'] : null,
                'active' => $active
            ];
        }
        $stmt->close();
        echo json_encode(['success' => true, 'total' => count($sessions), 'sessions' => $sessions]);
    } else {
        $stmt->close();
        echo json_encode(['success' => false, 'message' => 'Failed to fetch sessions']);
    }
    exit;
}

// Update client meta for an active session (owner only)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'session_update_meta') {
    if (!isset($_SESSION['user_id'])) { echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    $user_id = (int)$_SESSION['user_id'];
    $sid = isset($_POST['session_id']) ? (int)$_POST['session_id'] : 0;
    $meta = isset($_POST['client_meta']) ? trim($_POST['client_meta']) : '';
    if ($sid <= 0 || $meta === '') { echo json_encode(['success' => false, 'message' => 'Invalid params']); exit; }
    // Validate JSON format (store as provided if valid)
    $decoded = json_decode($meta, true);
    if ($decoded === null && json_last_error() !== JSON_ERROR_NONE) {
        echo json_encode(['success' => false, 'message' => 'Invalid JSON']);
        exit;
    }
    ensure_user_sessions_table($conn);
    $stmt = $conn->prepare('UPDATE user_sessions SET client_meta = ? WHERE id = ? AND user_id = ? AND end_time IS NULL');
    $stmt->bind_param('sii', $meta, $sid, $user_id);
    $ok = $stmt->execute();
    $stmt->close();
    echo json_encode(['success' => (bool)$ok]);
    exit;
}

// Get full details of a single session (owner or admin)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'get_session_details') {
    if (!isset($_SESSION['user_id'])) { echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    $sid = isset($_POST['session_id']) ? (int)$_POST['session_id'] : 0;
    if ($sid <= 0) { echo json_encode(['success' => false, 'message' => 'Invalid session']); exit; }
    $isAdmin = (isset($_SESSION['username']) && strtolower($_SESSION['username']) === 'admin');
    // Fetch row
    $stmt = $conn->prepare('SELECT id, user_id, start_time, last_seen, end_time, ip, entry_url, user_agent, client_meta FROM user_sessions WHERE id = ?');
    $stmt->bind_param('i', $sid);
    if (!$stmt->execute()) { $stmt->close(); echo json_encode(['success' => false, 'message' => 'Query failed']); exit; }
    $res = $stmt->get_result();
    $row = $res ? $res->fetch_assoc() : null;
    $stmt->close();
    if (!$row) { echo json_encode(['success' => false, 'message' => 'Not found']); exit; }
    if (!$isAdmin && (int)$row['user_id'] !== (int)$_SESSION['user_id']) {
        echo json_encode(['success' => false, 'message' => 'Forbidden']);
        exit;
    }
    // Try to decode meta for convenience
    $meta = null;
    if (isset($row['client_meta']) && $row['client_meta'] !== null && $row['client_meta'] !== '') {
        $tmp = json_decode($row['client_meta'], true);
        if (json_last_error() === JSON_ERROR_NONE) $meta = $tmp; else $meta = null;
    }
    // Derive active using idle cutoff (7 minutes)
    $idleCutoff = 7 * 60; // seconds
    $now = time();
    $last = isset($row['last_seen']) ? strtotime($row['last_seen'].' UTC') : 0;
    $ended = isset($row['end_time']) && $row['end_time'] !== null;
    $active = (!$ended && $last > 0 && ($now - $last) <= $idleCutoff);
    echo json_encode([
        'success' => true,
        'session' => [
            'id' => (int)$row['id'],
            'user_id' => (int)$row['user_id'],
            'start_time' => (string)$row['start_time'],
            'last_seen' => (string)$row['last_seen'],
            'end_time' => isset($row['end_time']) ? (string)$row['end_time'] : null,
            'ip' => (string)$row['ip'],
            'entry_url' => (string)$row['entry_url'],
            'user_agent' => (string)$row['user_agent'],
            'client_meta' => $meta,
            'active' => $active
        ]
    ]);
    exit;
}

// Logout handler
if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['action']) && $_GET['action'] === 'logout') {
    if (!isset($_SESSION['user_id'])) { echo json_encode(['success' => false, 'message' => 'Not authenticated']); exit; }
    $user_id = (int)$_SESSION['user_id'];
    $now = gmdate('Y-m-d H:i:s');
    $stmt = $conn->prepare('UPDATE user_sessions SET end_time = ? WHERE user_id = ? AND end_time IS NULL');
    $stmt->bind_param('si', $now, $user_id);
    $stmt->execute();
    $stmt->close();
    // Revoke remember tokens and clear cookie
    ensure_remember_tokens_table($conn);
    @$conn->query('DELETE FROM user_remember_tokens WHERE user_id = ' . $user_id);
    if (isset($_COOKIE['remember_me'])) {
        setcookie('remember_me', '', time() - 3600, '/', $GLOBALS['cookie_host'], false, true);
        unset($_COOKIE['remember_me']);
    }
    session_destroy();
    echo json_encode(['success' => true]);
    exit;
}

// Admin statistics (sessions + feedback + corrections)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'get_admin_statistics') {
    if (!isset($_SESSION['user_id']) || !isset($_SESSION['user_role']) || $_SESSION['user_role'] !== 'admin') {
        echo json_encode(['success' => false, 'message' => 'Forbidden']);
        http_response_code(403);
        exit;
    }

    $range = $_POST['range'] ?? '1m';
    $range = is_string($range) ? trim($range) : '1m';

    $windowStart = null; // 'Y-m-d H:i:s' UTC
    $windowEnd = null;   // 'Y-m-d H:i:s' UTC
    $nowUtc = time();

    $startOfThisYearUtc = function() {
        $y = (int)gmdate('Y');
        return gmmktime(0, 0, 0, 1, 1, $y);
    };
    $startOfNextYearUtc = function() {
        $y = (int)gmdate('Y') + 1;
        return gmmktime(0, 0, 0, 1, 1, $y);
    };

    if ($range === 'lifetime') {
        $windowStart = null;
        $windowEnd = null;
    } elseif ($range === '1m') {
        $windowStart = gmdate('Y-m-d H:i:s', $nowUtc - 30 * 86400);
    } elseif ($range === '3m') {
        $windowStart = gmdate('Y-m-d H:i:s', $nowUtc - 90 * 86400);
    } elseif ($range === '6m') {
        $windowStart = gmdate('Y-m-d H:i:s', $nowUtc - 180 * 86400);
    } elseif ($range === '1y') {
        $windowStart = gmdate('Y-m-d H:i:s', $nowUtc - 365 * 86400);
    } elseif ($range === 'this_year') {
        $windowStart = gmdate('Y-m-d H:i:s', $startOfThisYearUtc());
        $windowEnd = gmdate('Y-m-d H:i:s', $startOfNextYearUtc());
    } elseif ($range === 'last_year') {
        $y = (int)gmdate('Y') - 1;
        $windowStart = gmdate('Y-m-d H:i:s', gmmktime(0, 0, 0, 1, 1, $y));
        $windowEnd = gmdate('Y-m-d H:i:s', gmmktime(0, 0, 0, 1, 1, $y + 1));
    } elseif ($range === 'custom') {
        $cs = isset($_POST['custom_start']) ? trim((string)$_POST['custom_start']) : '';
        $ce = isset($_POST['custom_end']) ? trim((string)$_POST['custom_end']) : '';
        if ($cs === '' || $ce === '') {
            echo json_encode(['success' => false, 'message' => 'Please select both From and To dates.']);
            exit;
        }
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $cs) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $ce)) {
            echo json_encode(['success' => false, 'message' => 'Invalid date format for custom range.']);
            exit;
        }
        $windowStart = $cs . ' 00:00:00';
        $windowEnd = $ce . ' 23:59:59';
    } else {
        // Backward compatibility
        $days = 30;
        if ($range === '90') $days = 90;
        if ($range === '30') $days = 30;
        $windowStart = gmdate('Y-m-d H:i:s', $nowUtc - ((int)$days * 86400));
    }

    ensure_user_sessions_table($conn);

    // Active now (7-minute rule)
    $activeUsers = [];
    $sqlActive = "SELECT u.id as user_id, u.username, COUNT(s.id) as sessions_open
                  FROM user_sessions s
                  JOIN users u ON u.id = s.user_id
                  WHERE s.end_time IS NULL AND TIMESTAMPDIFF(SECOND, s.last_seen, UTC_TIMESTAMP()) <= 420
                  GROUP BY u.id, u.username
                  ORDER BY sessions_open DESC, u.username ASC";
    if ($res = @$conn->query($sqlActive)) {
        while ($row = $res->fetch_assoc()) {
            $activeUsers[] = [
                'user_id' => (int)$row['user_id'],
                'username' => (string)$row['username'],
                'open_sessions' => (int)$row['sessions_open']
            ];
        }
        $res->free();
    }

    $whereWindow = '';
    if (is_string($windowStart) && $windowStart !== '' && is_string($windowEnd) && $windowEnd !== '') {
        $wsEsc = $conn->real_escape_string($windowStart);
        $weEsc = $conn->real_escape_string($windowEnd);
        $whereWindow = " WHERE s.start_time >= '" . $wsEsc . "' AND s.start_time <= '" . $weEsc . "' ";
    } elseif (is_string($windowStart) && $windowStart !== '') {
        $wsEsc = $conn->real_escape_string($windowStart);
        $whereWindow = " WHERE s.start_time >= '" . $wsEsc . "' ";
    }

    $topLogins = [];
    $sqlLogins = "SELECT u.id as user_id, u.username, COUNT(s.id) as login_count
                  FROM user_sessions s
                  JOIN users u ON u.id = s.user_id" . $whereWindow . "
                  GROUP BY u.id, u.username
                  ORDER BY login_count DESC, u.username ASC
                  LIMIT 10";
    if ($res = @$conn->query($sqlLogins)) {
        while ($row = $res->fetch_assoc()) {
            $topLogins[] = [
                'user_id' => (int)$row['user_id'],
                'username' => (string)$row['username'],
                'login_count' => (int)$row['login_count']
            ];
        }
        $res->free();
    }

    $topDuration = [];
    $sqlDur = "SELECT u.id as user_id, u.username,
                      SUM(TIMESTAMPDIFF(SECOND, s.start_time, COALESCE(s.end_time, s.last_seen))) as total_seconds
               FROM user_sessions s
               JOIN users u ON u.id = s.user_id" . $whereWindow . "
               GROUP BY u.id, u.username
               ORDER BY total_seconds DESC, u.username ASC
               LIMIT 10";
    if ($res = @$conn->query($sqlDur)) {
        while ($row = $res->fetch_assoc()) {
            $topDuration[] = [
                'user_id' => (int)$row['user_id'],
                'username' => (string)$row['username'],
                'total_seconds' => (int)($row['total_seconds'] ?? 0)
            ];
        }
        $res->free();
    }

    $withinWindow = function($dateYmd, $windowStart, $windowEnd) {
        $d = trim((string)$dateYmd);
        if ($d === '') return false;
        $ts = strtotime($d . ' 00:00:00 UTC');
        if ($ts === false) return false;
        if ($windowStart !== null && $windowStart !== '') {
            $ws = strtotime($windowStart . ' UTC');
            if ($ws !== false && $ts < $ws) return false;
        }
        if ($windowEnd !== null && $windowEnd !== '') {
            $we = strtotime($windowEnd . ' UTC');
            if ($we !== false && $ts > $we) return false;
        }
        return true;
    };

    // Feedback submitters
    $topFeedback = [];
    $fbPath = __DIR__ . '/feedback.csv';
    if (file_exists($fbPath) && filesize($fbPath) > 0) {
        $rows = [];
        if (($h = fopen($fbPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (!empty($rows)) {
            $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $rows[0]);
            $iUser = array_search('username', $hdrLow);
            $iDate = array_search('date', $hdrLow);
            $counts = [];
            for ($i = 1; $i < count($rows); $i++) {
                $r = $rows[$i];
                if ($iUser === false || !isset($r[$iUser])) continue;
                $d = ($iDate !== false && isset($r[$iDate])) ? trim((string)$r[$iDate]) : '';
                if ($d !== '' && !$withinWindow($d, $windowStart, $windowEnd)) continue;
                $u = trim((string)$r[$iUser]);
                if ($u === '') continue;
                if (!isset($counts[$u])) $counts[$u] = 0;
                $counts[$u]++;
            }
            arsort($counts);
            foreach ($counts as $u => $c) {
                $topFeedback[] = ['username' => $u, 'count' => (int)$c];
                if (count($topFeedback) >= 10) break;
            }
        }
    }

    // Correction submitters
    $topCorrections = [ 'abbr' => [], 'glossary' => [] ];
    $corrPath = __DIR__ . '/Resource/correction.csv';
    if (file_exists($corrPath) && filesize($corrPath) > 0) {
        $rows = [];
        if (($h = fopen($corrPath, 'r')) !== false) {
            while (($r = fgetcsv($h)) !== false) { $rows[] = $r; }
            fclose($h);
        }
        if (!empty($rows)) {
            $hdrLow = array_map(function($v){ return strtolower(trim((string)$v)); }, $rows[0]);
            $iType = array_search('type', $hdrLow);
            $iUser = array_search('username', $hdrLow);
            $iDate = array_search('date', $hdrLow);
            $counts = [ 'abbr' => [], 'glossary' => [] ];
            for ($i = 1; $i < count($rows); $i++) {
                $r = $rows[$i];
                if ($iType === false || $iUser === false) continue;
                $t = isset($r[$iType]) ? strtolower(trim((string)$r[$iType])) : '';
                $u = isset($r[$iUser]) ? trim((string)$r[$iUser]) : '';
                if ($t === '' || $u === '') continue;
                if (!isset($counts[$t])) continue;
                if ($iDate !== false && isset($r[$iDate])) {
                    $d = trim((string)$r[$iDate]);
                    if ($d !== '' && !$withinWindow($d, $windowStart, $windowEnd)) continue;
                }
                if (!isset($counts[$t][$u])) $counts[$t][$u] = 0;
                $counts[$t][$u]++;
            }
            foreach (['abbr','glossary'] as $t) {
                arsort($counts[$t]);
                $arr = [];
                foreach ($counts[$t] as $u => $c) {
                    $arr[] = ['username' => $u, 'count' => (int)$c];
                    if (count($arr) >= 10) break;
                }
                $topCorrections[$t] = $arr;
            }
        }
    }

    echo json_encode([
        'success' => true,
        'range' => ($range === 'lifetime' ? 'lifetime' : $range),
        'active_now' => [
            'count' => count($activeUsers),
            'users' => $activeUsers
        ],
        'top_logins' => $topLogins,
        'top_duration' => $topDuration,
        'top_feedback_submitters' => $topFeedback,
        'top_correction_submitters' => $topCorrections
    ]);
    exit;
}

echo json_encode(['success' => false, 'message' => 'Invalid request']);