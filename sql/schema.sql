-- Full MySQL-native schema for OrgChart application (InnoDB, utf8mb4)

CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'clk',
    data_access TEXT NULL,
    data_access_mode VARCHAR(10) NOT NULL DEFAULT 'path',
    data_access_anchor VARCHAR(128) NULL,
    theme VARCHAR(10) NOT NULL DEFAULT 'dark',
    password_enc BLOB NULL,
    password_iv BLOB NULL,
    password_tag BLOB NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_sessions (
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
    INDEX idx_us_user_id (user_id),
    INDEX idx_us_token (session_token),
    INDEX idx_us_start (start_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_remember_tokens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    selector VARCHAR(24) NOT NULL UNIQUE,
    token_hash CHAR(64) NOT NULL,
    ua_hash CHAR(64) NULL,
    expires DATETIME NOT NULL,
    INDEX idx_urt_user_id (user_id),
    INDEX idx_urt_expires (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS data_versions (
    data_key VARCHAR(64) PRIMARY KEY,
    version_ts BIGINT UNSIGNED NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS personnel (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ser INT NOT NULL,
    army_no VARCHAR(64) NOT NULL,
    `rank` VARCHAR(64) NOT NULL DEFAULT '',
    name VARCHAR(255) NOT NULL DEFAULT '',
    appt VARCHAR(255) NOT NULL DEFAULT '',
    unit_appt VARCHAR(255) NOT NULL DEFAULT '',
    prev_unit VARCHAR(255) NOT NULL DEFAULT '',
    arms VARCHAR(128) NOT NULL DEFAULT '',
    course_batch VARCHAR(128) NOT NULL DEFAULT '',
    date_of_birth VARCHAR(64) NOT NULL DEFAULT '',
    gender VARCHAR(32) NOT NULL DEFAULT '',
    joined_army VARCHAR(64) NOT NULL DEFAULT '',
    retd_dt VARCHAR(64) NOT NULL DEFAULT '',
    dist VARCHAR(128) NOT NULL DEFAULT '',
    house VARCHAR(255) NOT NULL DEFAULT '',
    marital_status VARCHAR(64) NOT NULL DEFAULT '',
    children VARCHAR(255) NOT NULL DEFAULT '',
    posting VARCHAR(512) NOT NULL DEFAULT '',
    qual TEXT,
    course TEXT,
    cadre TEXT,
    ipft VARCHAR(64) NOT NULL DEFAULT '',
    ret VARCHAR(64) NOT NULL DEFAULT '',
    med VARCHAR(64) NOT NULL DEFAULT '',
    passport_no VARCHAR(128) NOT NULL DEFAULT '',
    med_cat VARCHAR(64) NOT NULL DEFAULT '',
    flt_no VARCHAR(64) NOT NULL DEFAULT '',
    pers_mobile VARCHAR(64) NOT NULL DEFAULT '',
    family_mobile VARCHAR(64) NOT NULL DEFAULT '',
    blood_gp VARCHAR(32) NOT NULL DEFAULT '',
    specialist TEXT,
    manager_id VARCHAR(64) NOT NULL DEFAULT '',
    rmk TEXT,
    rmk_updated_at BIGINT UNSIGNED NULL,
    photo VARCHAR(512) NOT NULL DEFAULT '',
    relation_type VARCHAR(32) NOT NULL DEFAULT 'undercommand',
    email VARCHAR(255) NOT NULL DEFAULT '',
    religion VARCHAR(64) NOT NULL DEFAULT '',
    punishment TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    updated_by INT NULL,
    UNIQUE KEY uq_army_no (army_no),
    INDEX idx_ser (ser),
    INDEX idx_manager_id (manager_id),
    INDEX idx_posting (posting(191)),
    INDEX idx_rank (`rank`),
    INDEX idx_dist (dist),
    FULLTEXT KEY ft_personnel_search (army_no, name, appt, posting, dist, course, cadre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS commitments (
    id VARCHAR(64) PRIMARY KEY,
    scope ENUM('profile', 'shared') NOT NULL DEFAULT 'profile',
    owner_id VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    category VARCHAR(64) NOT NULL DEFAULT 'course',
    leave_type VARCHAR(64) NOT NULL DEFAULT '',
    color VARCHAR(32) NOT NULL DEFAULT '#4c8bf5',
    all_day TINYINT(1) NOT NULL DEFAULT 1,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    start_time VARCHAR(16) NOT NULL DEFAULT '',
    end_time VARCHAR(16) NOT NULL DEFAULT '',
    location VARCHAR(255) NOT NULL DEFAULT '',
    notes TEXT,
    result VARCHAR(128) NOT NULL DEFAULT '',
    position VARCHAR(128) NOT NULL DEFAULT '',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    updated_by VARCHAR(64) NOT NULL DEFAULT '',
    INDEX idx_scope_owner (scope, owner_id),
    INDEX idx_dates (start_date, end_date),
    INDEX idx_category (category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_calendar_prefs (
    user_id INT NOT NULL,
    scope VARCHAR(32) NOT NULL DEFAULT 'profile',
    enabled_categories JSON NULL,
    view_settings JSON NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, scope),
    CONSTRAINT fk_cal_prefs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS feedback (
    id INT AUTO_INCREMENT PRIMARY KEY,
    serial INT NOT NULL UNIQUE,
    user_id INT NULL,
    username VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(64) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    details TEXT NOT NULL,
    submitted_date DATE NOT NULL,
    submitted_time TIME NOT NULL,
    admin_reply TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_fb_user_id (user_id),
    CONSTRAINT fk_feedback_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS knowledge_items (
    id INT AUTO_INCREMENT PRIMARY KEY,
    type ENUM('abbr', 'un_abbr', 'glossary') NOT NULL,
    serial INT NOT NULL,
    term VARCHAR(255) NOT NULL,
    definition TEXT NOT NULL,
    category VARCHAR(128) NOT NULL DEFAULT '',
    is_starred TINYINT(1) NOT NULL DEFAULT 0,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_type_serial (type, serial),
    INDEX idx_type_starred (type, is_starred),
    FULLTEXT KEY ft_knowledge_search (term, definition)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS knowledge_corrections (
    id INT AUTO_INCREMENT PRIMARY KEY,
    type VARCHAR(32) NOT NULL,
    first_val TEXT,
    second_val TEXT,
    serial VARCHAR(32) NOT NULL DEFAULT '',
    status ENUM('Pending', 'Approved', 'Denied') NOT NULL DEFAULT 'Pending',
    username VARCHAR(64) NOT NULL,
    category VARCHAR(128) NOT NULL DEFAULT '',
    reviewed_by INT NULL,
    reviewed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_kc_status (status),
    INDEX idx_kc_type (type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    username VARCHAR(64) NOT NULL DEFAULT '',
    entity_type VARCHAR(32) NOT NULL,
    entity_id VARCHAR(64) NOT NULL,
    action VARCHAR(32) NOT NULL,
    changes JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_al_entity (entity_type, entity_id),
    INDEX idx_al_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
