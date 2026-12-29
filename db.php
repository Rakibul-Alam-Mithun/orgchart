<?php
/**
 * db.php: Shared MySQL connection, session bootstrap, versioning, and audit helpers.
 */

function orgchart_cookie_host(): string {
    $host = $_SERVER['HTTP_HOST'] ?? '';
    if (strpos($host, ':') !== false) {
        $host = explode(':', $host)[0];
    }
    return $host;
}

function orgchart_is_localhost(): bool {
    if (PHP_SAPI === 'cli') {
        return true;
    }
    $host = orgchart_cookie_host();
    return in_array($host, ['localhost', '127.0.0.1', '[::1]'], true)
        || (isset($_SERVER['SERVER_ADDR']) && in_array($_SERVER['SERVER_ADDR'], ['127.0.0.1', '::1'], true));
}

function orgchart_configure_errors(): void {
    if (!orgchart_is_localhost()) {
        ini_set('display_errors', '0');
        ini_set('log_errors', '1');
        error_reporting(E_ALL & ~E_NOTICE & ~E_DEPRECATED);
    } else {
        ini_set('display_errors', '1');
        ini_set('display_startup_errors', '1');
        error_reporting(E_ALL);
    }
}

function orgchart_start_session(): void {
    if (PHP_SAPI === 'cli' || session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $session_name = 'orgchart_session_v2';
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443);
    $httponly = true;
    $samesite = 'lax';
    $cookie_host = orgchart_cookie_host();
    $session_lifetime = 31536000; // 1 year
    ini_set('session.gc_maxlifetime', (string)$session_lifetime);

    if (PHP_VERSION_ID < 70300) {
        @session_set_cookie_params($session_lifetime, '/; samesite=' . $samesite, $cookie_host, $secure, $httponly);
    } else {
        @session_set_cookie_params([
            'lifetime' => $session_lifetime,
            'path' => '/',
            'domain' => $cookie_host,
            'secure' => $secure,
            'httponly' => $httponly,
            'samesite' => $samesite,
        ]);
    }
    session_name($session_name);
    @session_start();
}

function orgchart_load_config(): array {
    $cfgFile = __DIR__ . '/config.php';
    if (!file_exists($cfgFile)) {
        $cfgFile = __DIR__ . '/config.example.php';
    }
    $cfg = require $cfgFile;
    return is_array($cfg) ? $cfg : [];
}

/**
 * Returns a connected mysqli instance (or SQLite3_MySQLi_Bridge on localhost) or null on failure.
 */
function orgchart_get_db() {
    static $cached = null;
    if ($cached !== null) {
        if (!($cached instanceof mysqli) || @$cached->ping()) {
            return $cached;
        }
    }

    mysqli_report(MYSQLI_REPORT_OFF);
    $cfg = orgchart_load_config();
    $conn = null;

    if (orgchart_is_localhost()) {
        $sqliteFile = __DIR__ . '/orgchart_local.db';
        if (file_exists($sqliteFile) && @filesize($sqliteFile) > 0) {
            require_once __DIR__ . '/sqlite_bridge.php';
            $bridge = new SQLite3_MySQLi_Bridge($sqliteFile);
            if (!$bridge->connect_error) {
                $cached = $bridge;
                return $bridge;
            }
        }

        $localHosts = $cfg['local']['hosts'] ?? [
            ['host' => '127.0.0.1', 'user' => 'root', 'pass' => '', 'name' => 'orgchart_db', 'port' => 3306],
        ];
        foreach ($localHosts as $c) {
            $test = mysqli_init();
            if (!$test) continue;
            mysqli_options($test, MYSQLI_OPT_CONNECT_TIMEOUT, 1);
            $port = (int)($c['port'] ?? 3306);
            if (@mysqli_real_connect($test, $c['host'], $c['user'], $c['pass'], '', $port, null, MYSQLI_CLIENT_FOUND_ROWS)) {
                $dbName = $c['name'];
                if (!@mysqli_select_db($test, $dbName)) {
                    $esc = $test->real_escape_string($dbName);
                    @$test->query("CREATE DATABASE IF NOT EXISTS `{$esc}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
                    if (@mysqli_select_db($test, $dbName)) {
                        $conn = $test;
                        break;
                    }
                } else {
                    $conn = $test;
                    break;
                }
                mysqli_close($test);
            }
        }

        if (!$conn) {
            require_once __DIR__ . '/sqlite_bridge.php';
            $bridge = new SQLite3_MySQLi_Bridge($sqliteFile);
            if (!$bridge->connect_error) {
                $cached = $bridge;
                return $bridge;
            }
        }
    } else {
        $prod = $cfg['prod'] ?? null;
        if ($prod && !empty($prod['host']) && $prod['host'] !== 'YOUR_MYSQL_HOST') {
            $test = mysqli_init();
            if ($test) {
                mysqli_options($test, MYSQLI_OPT_CONNECT_TIMEOUT, 10);
                $port = (int)($prod['port'] ?? 3306);
                if (@mysqli_real_connect($test, $prod['host'], $prod['user'], $prod['pass'], $prod['name'], $port)) {
                    $conn = $test;
                } else {
                    mysqli_close($test);
                }
            }
        }
    }

    if ($conn) {
        $conn->set_charset('utf8mb4');
        $cached = $conn;
    }
    return $conn;
}

function orgchart_bump_version($conn, string $key): int {
    $ts = (int)round(microtime(true) * 1000);
    $stmt = $conn->prepare(
        'INSERT INTO data_versions (data_key, version_ts, updated_at) VALUES (?, ?, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE version_ts = VALUES(version_ts), updated_at = UTC_TIMESTAMP()'
    );
    if ($stmt) {
        $stmt->bind_param('si', $key, $ts);
        @$stmt->execute();
        $stmt->close();
    }
    return $ts;
}

function orgchart_get_versions($conn): array {
    $out = [];
    $res = @$conn->query('SELECT data_key, version_ts FROM data_versions');
    if ($res) {
        while ($row = $res->fetch_assoc()) {
            $out[$row['data_key']] = (int)$row['version_ts'];
        }
        $res->free();
    }
    return $out;
}

function orgchart_audit(
    $conn,
    ?int $userId,
    string $username,
    string $entityType,
    string $entityId,
    string $action,
    $changes = null
): void {
    $jsonChanges = $changes !== null ? json_encode($changes, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null;
    $stmt = $conn->prepare(
        'INSERT INTO audit_logs (user_id, username, entity_type, entity_id, action, changes) VALUES (?, ?, ?, ?, ?, ?)'
    );
    if ($stmt) {
        $stmt->bind_param('isssss', $userId, $username, $entityType, $entityId, $action, $jsonChanges);
        @$stmt->execute();
        $stmt->close();
    }
}

function orgchart_json_response(array $payload, int $status = 200): void {
    if (ob_get_level() > 0) {
        ob_clean();
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function orgchart_read_json_body(): array {
    $raw = file_get_contents('php://input');
    if (!is_string($raw) || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}
