<?php
// sqlite_bridge.php: Emulates the mysqli extension API using SQLite3
// Enables zero-configuration local persistence when MySQL is unavailable.

class SQLite3_MySQLi_Bridge {
    private $db;
    public $connect_error = null;
    public $error = '';
    public $insert_id = 0;
    public $affected_rows = 0;

    public function __construct($filename) {
        try {
            $exists = file_exists($filename) && @filesize($filename) > 0;
            $this->db = new SQLite3($filename);
            $this->db->enableExceptions(true);
            if (!$exists) {
                $this->init_schema();
            }
        } catch (Exception $e) {
            $this->connect_error = $e->getMessage();
        }
    }

    private function init_schema() {
        // Create users table matching production MySQL schema
        $this->db->exec("CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'clk',
            data_access TEXT NULL,
            data_access_mode TEXT NOT NULL DEFAULT 'path',
            data_access_anchor TEXT NULL,
            password_enc TEXT NULL,
            password_iv TEXT NULL,
            password_tag TEXT NULL
        )");

        // Create user_sessions table
        $this->db->exec("CREATE TABLE IF NOT EXISTS user_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            session_token TEXT NOT NULL,
            start_time TEXT NOT NULL,
            last_seen TEXT NOT NULL,
            end_time TEXT NULL,
            user_agent TEXT NULL,
            ip TEXT NULL,
            entry_url TEXT NULL,
            client_meta TEXT NULL
        )");

        // Create user_remember_tokens table
        $this->db->exec("CREATE TABLE IF NOT EXISTS user_remember_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            selector TEXT NOT NULL UNIQUE,
            token_hash TEXT NOT NULL,
            ua_hash TEXT NULL,
            expires TEXT NOT NULL
        )");

        // Automatically seed default admin account if table is empty
        $cnt = $this->db->querySingle("SELECT COUNT(*) FROM users WHERE username = 'admin'");
        if ($cnt == 0) {
            // Seed local admin account with username 'admin' and password 'admin'
            $hash = password_hash('admin', PASSWORD_DEFAULT);
            $stmt = $this->db->prepare("INSERT INTO users (username, password_hash, role) VALUES ('admin', :hash, 'admin')");
            $stmt->bindValue(':hash', $hash);
            $stmt->execute();
        }
    }

    public function query($sql) {
        $translated = $this->translate($sql);
        try {
            if (stripos($translated, 'SELECT') === 0 || stripos($translated, 'PRAGMA') === 0) {
                $res = $this->db->query($translated);
                $rows = [];
                while ($row = $res->fetchArray(SQLITE3_ASSOC)) {
                    // Map SQLite PRAGMA output to MySQL SHOW COLUMNS format
                    if (stripos($translated, 'PRAGMA table_info') === 0) {
                        $rows[] = ['Field' => $row['name']];
                    } else {
                        $rows[] = $row;
                    }
                }
                
                // Handle SHOW COLUMNS ... LIKE '...' filter
                if (preg_match('/SHOW COLUMNS FROM \w+ LIKE \'(\w+)\'/i', $sql, $m)) {
                    $col = $m[1];
                    $filtered = [];
                    foreach ($rows as $r) {
                        if ($r['Field'] === $col) {
                            $filtered[] = $r;
                        }
                    }
                    $rows = $filtered;
                }
                
                return new SQLite3_MySQLi_Result($rows);
            } else {
                $this->db->exec($translated);
                $this->affected_rows = $this->db->changes();
                return true;
            }
        } catch (Exception $e) {
            $this->error = $e->getMessage();
            return false;
        }
    }

    public function prepare($sql) {
        return new SQLite3_MySQLi_Stmt($this->db, $sql, $this);
    }

    public function set_charset($charset) { return true; }
    public function real_escape_string($str) { return SQLite3::escapeString($str); }
    public function close() { $this->db->close(); }
    public function begin_transaction() { return @$this->db->exec('BEGIN'); }
    public function commit() { return @$this->db->exec('COMMIT'); }
    public function rollback() { return @$this->db->exec('ROLLBACK'); }

    public function translate($sql) {
        // Strip out MySQL engine specific details
        if (stripos($sql, 'CREATE TABLE') !== false) {
            $sql = preg_replace('/(?:BIGINT|INT)\s+AUTO_INCREMENT\s+PRIMARY\s+KEY/i', 'INTEGER PRIMARY KEY AUTOINCREMENT', $sql);
            $sql = preg_replace('/(?:BIGINT|INT)\s+PRIMARY\s+KEY\s+AUTO_INCREMENT/i', 'INTEGER PRIMARY KEY AUTOINCREMENT', $sql);
            $sql = preg_replace('/AUTO_INCREMENT/i', '', $sql);
            $sql = preg_replace('/\s+ON\s+UPDATE\s+CURRENT_TIMESTAMP/i', '', $sql);
            $sql = preg_replace('/BIGINT\s+UNSIGNED/i', 'INTEGER', $sql);
            $sql = preg_replace('/TINYINT\(\d+\)/i', 'INTEGER', $sql);
            $sql = preg_replace('/ENUM\([^)]+\)/i', 'TEXT', $sql);
            $sql = preg_replace('/\bJSON\b/i', 'TEXT', $sql);
            $sql = preg_replace('/,\s*(?:UNIQUE\s+KEY|FULLTEXT\s+KEY|INDEX|KEY)\s+\w+\s*\((?:[^()]|\([^)]*\))+\)/i', '', $sql);
            $sql = preg_replace('/,\s*CONSTRAINT\s+\w+\s+FOREIGN\s+KEY\s*\([^)]+\)\s+REFERENCES\s+[^,)]+\([^)]+\)(?:\s+ON\s+DELETE\s+(?:CASCADE|SET\s+NULL))?/i', '', $sql);
            $sql = preg_replace('/,\s*INDEX\s*\([^)]+\)/i', '', $sql);
            $sql = preg_replace('/\) ENGINE\s*=\s*\w+(?:\s+DEFAULT\s+CHARSET\s*=\s*\w+)?/i', ')', $sql);
            $sql = preg_replace('/,\s*\)/', ')', $sql);
        }

        // Translate MySQL ON DUPLICATE KEY UPDATE to SQLite INSERT OR REPLACE
        if (stripos($sql, 'ON DUPLICATE KEY UPDATE') !== false) {
            $sql = preg_replace('/\bINSERT\s+INTO\b/i', 'INSERT OR REPLACE INTO', $sql, 1);
            $sql = preg_replace('/\s+ON\s+DUPLICATE\s+KEY\s+UPDATE\b.*$/is', '', $sql);
        }

        // Translate MySQL FULLTEXT MATCH(...) AGAINST(? IN BOOLEAN MODE) while preserving parameter count
        if (stripos($sql, 'AGAINST(') !== false) {
            $sql = preg_replace('/MATCH\s*\([^)]+\)\s*AGAINST\s*\(\s*\?\s+IN\s+BOOLEAN\s+MODE\s*\)/i', '(? IS NOT NULL AND 0)', $sql);
        }

        // Translate MySQL user-variable resequencing
        if (preg_match('/^\s*SET\s+@\w+\s*:=/i', $sql)) {
            return 'SELECT 1';
        }
        $sql = preg_replace('/SET\s+ser\s*=\s*\(@\w+\s*:=\s*@\w+\s*\+\s*1\)/i', 'SET ser = ser', $sql);
        
        // Translate column schema check
        if (stripos($sql, 'SHOW COLUMNS FROM') !== false) {
            if (preg_match('/SHOW COLUMNS FROM (\w+)/i', $sql, $m)) {
                return "PRAGMA table_info({$m[1]})";
            }
        }
        
        // Translate date diff expressions
        if (stripos($sql, 'TIMESTAMPDIFF') !== false) {
            $sql = preg_replace('/TIMESTAMPDIFF\(\s*SECOND\s*,\s*([^,]+),\s*([^)]+)\)/i', "(strftime('%s', $2) - strftime('%s', $1))", $sql);
        }
        
        // Map MySQL current time function
        $sql = str_ireplace('UTC_TIMESTAMP()', "datetime('now')", $sql);
        
        // Map custom sorting for admin listing
        if (stripos($sql, "ORDER BY (username = 'admin') DESC") !== false) {
            $sql = str_ireplace("ORDER BY (username = 'admin') DESC", "ORDER BY (CASE WHEN username = 'admin' THEN 0 ELSE 1 END) ASC", $sql);
        }
        
        return $sql;
    }
}

class SQLite3_MySQLi_Result {
    private $rows;
    private $index = 0;
    public $num_rows = 0;

    public function __construct($rows) {
        $this->rows = $rows;
        $this->num_rows = count($rows);
    }

    public function fetch_assoc() {
        if ($this->index < $this->num_rows) {
            return $this->rows[$this->index++];
        }
        return null;
    }

    public function free() {
        $this->rows = [];
        $this->num_rows = 0;
    }
}

class SQLite3_MySQLi_Stmt {
    private $db;
    private $rawSql;
    private $bridge;
    private $params = [];
    private $result = null;
    public $num_rows = 0;
    public $insert_id = 0;
    public $affected_rows = 0;
    public $error = '';

    public function __construct($db, $sql, $bridge) {
        $this->db = $db;
        $this->rawSql = $sql;
        $this->bridge = $bridge;
    }

    public function bind_param($types, &...$vars) {
        $this->params = [];
        foreach ($vars as &$v) {
            $this->params[] = &$v;
        }
        return true;
    }

    public function execute() {
        $translated = $this->bridge->translate($this->rawSql);
        
        // Convert MySQL '?' parameters to SQLite named parameters ':p1', ':p2', ...
        $paramCount = 0;
        $querySql = preg_replace_callback('/\?/', function() use (&$paramCount) {
            $paramCount++;
            return ":p" . $paramCount;
        }, $translated);

        try {
            $stmt = $this->db->prepare($querySql);
            if ($stmt === false) {
                $this->bridge->error = $this->db->lastErrorMsg();
                $this->error = $this->bridge->error;
                return false;
            }
            
            for ($i = 0; $i < count($this->params); $i++) {
                $stmt->bindValue(':p' . ($i + 1), $this->params[$i]);
            }
            
            $res = $stmt->execute();
            if ($res === false) {
                $this->bridge->error = $this->db->lastErrorMsg();
                $this->error = $this->bridge->error;
                return false;
            }
            
            if (stripos($translated, 'SELECT') === 0 || stripos($translated, 'PRAGMA') === 0) {
                $rows = [];
                while ($row = $res->fetchArray(SQLITE3_ASSOC)) {
                    $rows[] = $row;
                }
                $this->result = new SQLite3_MySQLi_Result($rows);
                $this->num_rows = count($rows);
            } else {
                $this->affected_rows = $this->db->changes();
                $this->bridge->affected_rows = $this->affected_rows;
                if (stripos($translated, 'INSERT') === 0) {
                    $this->insert_id = $this->db->lastInsertRowID();
                    $this->bridge->insert_id = $this->insert_id;
                }
            }
            return true;
        } catch (Exception $e) {
            $this->bridge->error = $e->getMessage();
            $this->error = $this->bridge->error;
            return false;
        }
    }

    public function get_result() {
        return $this->result;
    }

    public function store_result() {
        return true;
    }

    public function close() {
        $this->params = [];
        $this->result = null;
    }
}
