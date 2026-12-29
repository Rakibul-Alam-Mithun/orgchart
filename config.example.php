<?php
/**
 * Database configuration template.
 * Copy this file to config.php and fill in your credentials.
 * config.php is gitignored and must never be committed.
 */
return [
    'prod' => [
        'host' => 'YOUR_MYSQL_HOST',
        'user' => 'YOUR_MYSQL_USER',
        'pass' => 'YOUR_MYSQL_PASSWORD',
        'name' => 'YOUR_MYSQL_DATABASE',
        'port' => 3306,
    ],
    'local' => [
        // Tried in order when running on localhost / 127.0.0.1 / CLI
        'hosts' => [
            ['host' => '127.0.0.1', 'user' => 'root', 'pass' => '', 'name' => 'orgchart_db', 'port' => 3306],
            ['host' => '127.0.0.1', 'user' => 'root', 'pass' => 'root', 'name' => 'orgchart_db', 'port' => 3306],
        ],
    ],
];
