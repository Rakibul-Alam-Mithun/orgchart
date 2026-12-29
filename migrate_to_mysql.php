<?php
/**
 * migrate_to_mysql.php
 * One-time, idempotent migration script to move all CSV/JSON data into MySQL.
 * Can be run via CLI (`php migrate_to_mysql.php`) or via browser as an authenticated admin.
 * DELETE THIS FILE from production immediately after verifying the migration report!
 */
require_once __DIR__ . '/db.php';
orgchart_configure_errors();

if (PHP_SAPI !== 'cli') {
    orgchart_start_session();
    header('Content-Type: application/json; charset=utf-8');
    if (empty($_SESSION['user_id']) || ($_SESSION['user_role'] ?? '') !== 'admin') {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Admin authentication required.']);
        exit;
    }
}

$conn = orgchart_get_db();
if (!$conn) {
    $msg = 'Unable to connect to MySQL. Check config.php and ensure MySQL is running.';
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, $msg . PHP_EOL);
        exit(1);
    }
    orgchart_json_response(['success' => false, 'message' => $msg], 500);
}

$report = ['success' => true, 'tables' => [], 'errors' => []];

// 1. Apply schema.sql
$schemaFile = __DIR__ . '/sql/schema.sql';
if (!file_exists($schemaFile)) {
    $msg = 'Missing sql/schema.sql';
    if (PHP_SAPI === 'cli') { fwrite(STDERR, $msg . PHP_EOL); exit(1); }
    orgchart_json_response(['success' => false, 'message' => $msg], 500);
}
$schemaSql = file_get_contents($schemaFile);
// Split on ; followed by newline to execute statements cleanly
$statements = preg_split('/;\s*[\r\n]+/', $schemaSql);
foreach ($statements as $stmtSql) {
    $stmtSql = trim($stmtSql);
    if ($stmtSql === '' || strpos($stmtSql, '--') === 0) {
        // Strip leading comment lines if mixed with SQL
        $lines = array_filter(explode("\n", $stmtSql), function ($l) {
            return strpos(ltrim($l), '--') !== 0;
        });
        $stmtSql = trim(implode("\n", $lines));
        if ($stmtSql === '') continue;
    }
    if (!$conn->query($stmtSql)) {
        $report['errors'][] = 'Schema error: ' . $conn->error . ' | SQL: ' . substr($stmtSql, 0, 80);
    }
}

function read_csv_assoc(string $path): array {
    if (!file_exists($path)) return [];
    $rows = [];
    if (($h = fopen($path, 'r')) === false) return [];
    $headers = fgetcsv($h);
    if ($headers === false) { fclose($h); return []; }
    $headers = array_map(function ($v) {
        return trim(preg_replace('/^\xEF\xBB\xBF/', '', (string)$v));
    }, $headers);
    while (($r = fgetcsv($h)) !== false) {
        $joined = trim(implode('', array_map('strval', $r)));
        if ($joined === '') continue;
        $assoc = [];
        foreach ($headers as $i => $col) {
            $assoc[$col] = isset($r[$i]) ? (string)$r[$i] : '';
        }
        $rows[] = $assoc;
    }
    fclose($h);
    return $rows;
}

// 2. Migrate database.csv + Resource/remarks_meta.json -> personnel
$remarksMeta = [];
$remarksMetaPath = __DIR__ . '/Resource/remarks_meta.json';
if (file_exists($remarksMetaPath)) {
    $decoded = json_decode(file_get_contents($remarksMetaPath), true);
    if (is_array($decoded)) $remarksMeta = $decoded;
}

$personnelRows = read_csv_assoc(__DIR__ . '/database.csv');
$conn->begin_transaction();
try {
    $sql = "INSERT INTO personnel (
        ser, army_no, `rank`, name, appt, unit_appt, prev_unit, arms,
        course_batch, date_of_birth, gender, joined_army, retd_dt, dist, house,
        marital_status, children, posting, qual, course, cadre, ipft, ret, med,
        passport_no, med_cat, flt_no, pers_mobile, family_mobile, blood_gp,
        specialist, manager_id, rmk, rmk_updated_at, photo, relation_type, email, religion, punishment
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE
        ser=VALUES(ser), `rank`=VALUES(`rank`), name=VALUES(name), appt=VALUES(appt),
        unit_appt=VALUES(unit_appt), prev_unit=VALUES(prev_unit), arms=VALUES(arms),
        course_batch=VALUES(course_batch), date_of_birth=VALUES(date_of_birth),
        gender=VALUES(gender), joined_army=VALUES(joined_army), retd_dt=VALUES(retd_dt),
        dist=VALUES(dist), house=VALUES(house), marital_status=VALUES(marital_status),
        children=VALUES(children), posting=VALUES(posting), qual=VALUES(qual),
        course=VALUES(course), cadre=VALUES(cadre), ipft=VALUES(ipft), ret=VALUES(ret),
        med=VALUES(med), passport_no=VALUES(passport_no), med_cat=VALUES(med_cat),
        flt_no=VALUES(flt_no), pers_mobile=VALUES(pers_mobile), family_mobile=VALUES(family_mobile),
        blood_gp=VALUES(blood_gp), specialist=VALUES(specialist), manager_id=VALUES(manager_id),
        rmk=VALUES(rmk), rmk_updated_at=COALESCE(VALUES(rmk_updated_at), rmk_updated_at),
        photo=VALUES(photo), relation_type=VALUES(relation_type), email=VALUES(email),
        religion=VALUES(religion), punishment=VALUES(punishment)";
    $stmt = $conn->prepare($sql);
    $importedPersonnel = 0;
    foreach ($personnelRows as $idx => $r) {
        $ser = (int)($r['Ser'] ?? ($idx + 1));
        $armyNo = trim($r['Army No'] ?? '');
        if ($armyNo === '') continue;
        $rank = trim($r['Rank'] ?? '');
        $name = trim($r['Name'] ?? '');
        $appt = trim($r['Appt'] ?? '');
        $unitAppt = trim($r['Unit Appt'] ?? '');
        $prevUnit = trim($r['Prev Unit'] ?? '');
        $arms = trim($r['Arms'] ?? '');
        $courseBatch = trim($r['Course/Batch'] ?? '');
        $dob = trim($r['Date of Birth'] ?? '');
        $gender = trim($r['Gender'] ?? '');
        $joined = trim($r['Joined Army'] ?? '');
        $retd = trim($r['Retd Dt'] ?? '');
        $dist = trim($r['Dist'] ?? '');
        $house = trim($r['House'] ?? '');
        $marital = trim($r['Marital Status'] ?? '');
        $children = trim($r['Children'] ?? '');
        $posting = trim($r['Posting'] ?? '');
        $qual = $r['Qual'] ?? '';
        $course = $r['Course'] ?? '';
        $cadre = $r['Cadre'] ?? '';
        $ipft = trim($r['IPFT'] ?? '');
        $ret = trim($r['RET'] ?? '');
        $med = trim($r['Med'] ?? '');
        $passport = trim($r['Passport No'] ?? '');
        $medCat = trim($r['Med Cat'] ?? '');
        $fltNo = trim($r['Flt No'] ?? '');
        $persMob = trim($r['Pers Mobile'] ?? '');
        $famMob = trim($r['Family Mobile'] ?? '');
        $blood = trim($r['Blood Gp'] ?? '');
        $specialist = $r['Specialist'] ?? '';
        $managerId = trim($r['ManagerID'] ?? '');
        $rmk = $r['Rmk'] ?? '';
        $rmkTs = isset($remarksMeta[$armyNo]['timestamp']) ? (int)$remarksMeta[$armyNo]['timestamp'] : null;
        $photo = trim($r['Photo'] ?? '');
        $relType = trim($r['RelationType'] ?? 'undercommand') ?: 'undercommand';
        $email = trim($r['Email'] ?? '');
        $religion = trim($r['Religion'] ?? '');
        $punishment = $r['Punishment'] ?? '';

        $stmt->bind_param(
            'issssssssssssssssssssssssssssssssisssss',
            $ser, $armyNo, $rank, $name, $appt, $unitAppt, $prevUnit, $arms,
            $courseBatch, $dob, $gender, $joined, $retd, $dist, $house,
            $marital, $children, $posting, $qual, $course, $cadre, $ipft, $ret, $med,
            $passport, $medCat, $fltNo, $persMob, $famMob, $blood,
            $specialist, $managerId, $rmk, $rmkTs, $photo, $relType, $email, $religion, $punishment
        );
        $stmt->execute();
        $importedPersonnel++;
    }
    $stmt->close();
    $conn->commit();
    $report['tables']['personnel'] = ['source' => count($personnelRows), 'imported' => $importedPersonnel];
} catch (Throwable $e) {
    $conn->rollback();
    $report['errors'][] = 'Personnel import failed: ' . $e->getMessage();
}

// 3. Migrate Resource/commitments.json -> commitments & user_calendar_prefs
$commitPath = __DIR__ . '/Resource/commitments.json';
if (file_exists($commitPath)) {
    $cData = json_decode(file_get_contents($commitPath), true);
    if (is_array($cData)) {
        $stmtC = $conn->prepare(
            "INSERT INTO commitments (id, scope, owner_id, title, category, leave_type, color, all_day, start_date, end_date, start_time, end_time, location, notes, result, position, updated_by)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
             ON DUPLICATE KEY UPDATE
               title=VALUES(title), category=VALUES(category), leave_type=VALUES(leave_type),
               color=VALUES(color), all_day=VALUES(all_day), start_date=VALUES(start_date),
               end_date=VALUES(end_date), start_time=VALUES(start_time), end_time=VALUES(end_time),
               location=VALUES(location), notes=VALUES(notes), result=VALUES(result),
               position=VALUES(position), updated_by=VALUES(updated_by)"
        );
        $srcCmt = 0; $impCmt = 0;
        $buckets = ['profile' => $cData['by_person'] ?? [], 'shared' => $cData['shared'] ?? []];
        foreach ($buckets as $scope => $groups) {
            if (!is_array($groups)) continue;
            foreach ($groups as $ownerId => $list) {
                if (!is_array($list)) continue;
                foreach ($list as $ev) {
                    $srcCmt++;
                    $id = (string)($ev['id'] ?? ('cmt_' . bin2hex(random_bytes(6))));
                    $title = (string)($ev['title'] ?? '');
                    $cat = (string)($ev['category'] ?? 'course');
                    $leaveType = (string)($ev['leave_type'] ?? '');
                    $color = (string)($ev['color'] ?? '#4c8bf5');
                    $allDay = !empty($ev['all_day']) ? 1 : 0;
                    $sDate = substr((string)($ev['start_date'] ?? date('Y-m-d')), 0, 10);
                    $eDate = substr((string)($ev['end_date'] ?? $sDate), 0, 10);
                    $sTime = (string)($ev['start_time'] ?? '');
                    $eTime = (string)($ev['end_time'] ?? '');
                    $loc = (string)($ev['location'] ?? '');
                    $notes = (string)($ev['notes'] ?? '');
                    $result = (string)($ev['result'] ?? '');
                    $pos = (string)($ev['position'] ?? '');
                    $updBy = (string)($ev['updated_by'] ?? '');
                    $ownerStr = (string)$ownerId;
                    $stmtC->bind_param('sssssssisssssssss', $id, $scope, $ownerStr, $title, $cat, $leaveType, $color, $allDay, $sDate, $eDate, $sTime, $eTime, $loc, $notes, $result, $pos, $updBy);
                    if ($stmtC->execute()) $impCmt++;
                }
            }
        }
        $stmtC->close();
        $report['tables']['commitments'] = ['source' => $srcCmt, 'imported' => $impCmt];

        // User calendar prefs
        $existingUsers = [];
        if ($uRes = $conn->query('SELECT id FROM users')) {
            while ($ur = $uRes->fetch_assoc()) $existingUsers[(int)$ur['id']] = true;
            $uRes->free();
        }
        $stmtP = $conn->prepare(
            "INSERT INTO user_calendar_prefs (user_id, scope, enabled_categories, view_settings)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE enabled_categories=VALUES(enabled_categories), view_settings=VALUES(view_settings)"
        );
        $impPrefs = 0;
        foreach (($cData['user_prefs'] ?? []) as $uidStr => $prefs) {
            $uid = (int)$uidStr;
            if (!isset($existingUsers[$uid]) || !is_array($prefs)) continue;
            $scopes = [];
            foreach ($prefs as $k => $v) {
                if (strpos($k, 'view_settings_') === 0) {
                    $sc = substr($k, strlen('view_settings_'));
                    $scopes[$sc]['view'] = $v;
                } else {
                    $scopes[$k]['cats'] = $v;
                }
            }
            foreach ($scopes as $sc => $obj) {
                $catsJson = isset($obj['cats']) ? json_encode($obj['cats']) : null;
                $viewJson = isset($obj['view']) ? json_encode($obj['view']) : null;
                $stmtP->bind_param('isss', $uid, $sc, $catsJson, $viewJson);
                if ($stmtP->execute()) $impPrefs++;
            }
        }
        $stmtP->close();
        $report['tables']['user_calendar_prefs'] = ['imported' => $impPrefs];
    }
}

// 4. Migrate feedback.csv -> feedback
$fbRows = read_csv_assoc(__DIR__ . '/feedback.csv');
$existingUsers = $existingUsers ?? [];
if (empty($existingUsers) && ($uRes = $conn->query('SELECT id FROM users'))) {
    while ($ur = $uRes->fetch_assoc()) $existingUsers[(int)$ur['id']] = true;
    $uRes->free();
}
$stmtFb = $conn->prepare(
    "INSERT INTO feedback (serial, user_id, username, name, type, subject, details, submitted_date, submitted_time, admin_reply)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE admin_reply=VALUES(admin_reply), subject=VALUES(subject), details=VALUES(details)"
);
$impFb = 0;
foreach ($fbRows as $r) {
    $serial = (int)($r['serial'] ?? 0);
    if ($serial <= 0) continue;
    $uidRaw = (int)($r['user_id'] ?? 0);
    $uid = ($uidRaw > 0 && isset($existingUsers[$uidRaw])) ? $uidRaw : null;
    $uname = $r['username'] ?? '';
    $name = $r['name'] ?? '';
    $type = $r['type'] ?? '';
    $subj = $r['subject'] ?? '';
    $det = $r['details'] ?? '';
    $dt = $r['date'] ?: date('Y-m-d');
    $tm = $r['time'] ?: '00:00:00';
    $rep = $r['admin_reply'] ?? '';
    $stmtFb->bind_param('iissssssss', $serial, $uid, $uname, $name, $type, $subj, $det, $dt, $tm, $rep);
    if ($stmtFb->execute()) $impFb++;
}
$stmtFb->close();
$report['tables']['feedback'] = ['source' => count($fbRows), 'imported' => $impFb];

// 5. Migrate Knowledge Base CSVs -> knowledge_items
$kSources = [
    'abbr' => ['file' => __DIR__ . '/Resource/Abbr_2022.csv', 'term' => 'abbr', 'def' => 'word'],
    'un_abbr' => ['file' => __DIR__ . '/Resource/UN_abbr.csv', 'term' => 'abbr', 'def' => 'word'],
    'glossary' => ['file' => __DIR__ . '/Resource/glossary.csv', 'term' => 'Name', 'def' => 'Description'],
];
$stmtK = $conn->prepare(
    "INSERT INTO knowledge_items (type, serial, term, definition, category, is_starred)
     VALUES (?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE term=VALUES(term), definition=VALUES(definition), category=VALUES(category), is_starred=VALUES(is_starred)"
);
foreach ($kSources as $kType => $cfg) {
    $kRows = read_csv_assoc($cfg['file']);
    $impK = 0;
    $conn->begin_transaction();
    foreach ($kRows as $idx => $r) {
        $serial = (int)($r['Serial'] ?? ($idx + 1));
        if ($serial <= 0) $serial = $idx + 1;
        $term = trim($r[$cfg['term']] ?? '');
        $def = trim($r[$cfg['def']] ?? '');
        if ($term === '' && $def === '') continue;
        $cat = trim($r['Category'] ?? '');
        $star = (strtolower(trim($r['star'] ?? '')) === '1' || strtolower(trim($r['star'] ?? '')) === 'true' || trim($r['star'] ?? '') === '*') ? 1 : 0;
        $stmtK->bind_param('sisssi', $kType, $serial, $term, $def, $cat, $star);
        if ($stmtK->execute()) $impK++;
    }
    $conn->commit();
    $report['tables']["knowledge_items:$kType"] = ['source' => count($kRows), 'imported' => $impK];
}
$stmtK->close();

// 6. Migrate Resource/correction.csv -> knowledge_corrections
$corrRows = read_csv_assoc(__DIR__ . '/Resource/correction.csv');
$existingCorrCnt = (int)($conn->query('SELECT COUNT(*) AS c FROM knowledge_corrections')->fetch_assoc()['c'] ?? 0);
$impCorr = 0;
if ($existingCorrCnt === 0 && !empty($corrRows)) {
    $stmtCorr = $conn->prepare(
        'INSERT INTO knowledge_corrections (type, first_val, second_val, serial, status, username, category) VALUES (?,?,?,?,?,?,?)'
    );
    foreach ($corrRows as $r) {
        $t = trim($r['type'] ?? '');
        if ($t === '') continue;
        $f = $r['first'] ?? '';
        $s = $r['second'] ?? '';
        $ser = trim($r['serial'] ?? '');
        $st = in_array(trim($r['status'] ?? ''), ['Pending', 'Approved', 'Denied'], true) ? trim($r['status']) : 'Pending';
        $un = trim($r['username'] ?? '');
        $cat = trim($r['category'] ?? '');
        $stmtCorr->bind_param('sssssss', $t, $f, $s, $ser, $st, $un, $cat);
        if ($stmtCorr->execute()) $impCorr++;
    }
    $stmtCorr->close();
}
$report['tables']['knowledge_corrections'] = ['source' => count($corrRows), 'imported' => $impCorr, 'existing' => $existingCorrCnt];

// 7. Seed data_versions
foreach (['personnel', 'abbr', 'un_abbr', 'glossary', 'remarks_meta', 'commitments', 'feedback'] as $vKey) {
    orgchart_bump_version($conn, $vKey);
}

$report['success'] = empty($report['errors']);
if (PHP_SAPI === 'cli') {
    echo json_encode($report, JSON_PRETTY_PRINT) . PHP_EOL;
} else {
    orgchart_json_response($report);
}
