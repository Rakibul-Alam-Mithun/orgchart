<?php
/**
 * save_data.php: MySQL-native persistence & API endpoint for all application data.
 * Uses db.php (InnoDB transactions, prepared statements, audit_logs, data_versions).
 */
require_once __DIR__ . '/db.php';
ob_start();
orgchart_configure_errors();
ini_set('display_errors', '0');

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

orgchart_start_session();

$conn = orgchart_get_db();
if (!$conn) {
    orgchart_json_response(['success' => false, 'message' => 'Database connection failed'], 500);
}

$imagesDir = __DIR__ . '/images/';
$profilePhotoDir = $imagesDir . 'Profile_Photo/';

// Restore session from remember_me cookie if needed
if (!isset($_SESSION['user_id']) && !empty($_COOKIE['remember_me'])) {
    $parts = explode(':', $_COOKIE['remember_me'], 2);
    if (count($parts) === 2 && $parts[0] !== '' && $parts[1] !== '') {
        [$selector, $validator] = $parts;
        $stmt = $conn->prepare('SELECT user_id, token_hash, ua_hash, expires FROM user_remember_tokens WHERE selector = ? LIMIT 1');
        if ($stmt) {
            $stmt->bind_param('s', $selector);
            if ($stmt->execute()) {
                $row = $stmt->get_result()->fetch_assoc();
                if ($row && strtotime($row['expires']) >= time()) {
                    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
                    if (hash_equals((string)$row['ua_hash'], hash('sha256', $ua)) && hash_equals((string)$row['token_hash'], hash('sha256', $validator))) {
                        $_SESSION['user_id'] = (int)$row['user_id'];
                        $uStmt = $conn->prepare('SELECT username, role FROM users WHERE id = ? LIMIT 1');
                        if ($uStmt) {
                            $uid = (int)$row['user_id'];
                            $uStmt->bind_param('i', $uid);
                            if ($uStmt->execute()) {
                                $ur = $uStmt->get_result()->fetch_assoc();
                                if ($ur) {
                                    $_SESSION['username'] = $ur['username'];
                                    $_SESSION['user_role'] = $ur['role'] ?? 'clk';
                                }
                            }
                            $uStmt->close();
                        }
                    }
                }
            }
            $stmt->close();
        }
    }
}

function splitPath($path): array {
    if (!$path) return [];
    $segs = explode(',', (string)$path);
    $result = [];
    foreach ($segs as $s) {
        $s = preg_replace('/\s+HQ$/i', '', trim($s));
        $s = preg_replace('/\s+/', ' ', $s);
        if ($s !== '') $result[] = $s;
    }
    return $result;
}

function resolveEffectivePathAccess(string $dataAccess, array $postings): ?string {
    $accSegs = splitPath($dataAccess);
    $accLen = count($accSegs);
    if ($accLen === 0) return null;
    $accLow = array_map('strtolower', $accSegs);
    $allSegs = [];
    $hasExact = false;
    foreach ($postings as $posting) {
        $segs = splitPath($posting);
        if (empty($segs)) continue;
        $allSegs[] = $segs;
        if (!$hasExact && count($segs) >= $accLen) {
            $ok = true;
            for ($i = 0; $i < $accLen; $i++) {
                if (strtolower($segs[$i]) !== $accLow[$i]) { $ok = false; break; }
            }
            if ($ok) $hasExact = true;
        }
    }
    if ($hasExact) return $dataAccess;
    $maxChildDepth = 0;
    foreach ($allSegs as $segs) {
        $idx = -1;
        for ($i = 0; $i < count($segs); $i++) {
            if (strtolower($segs[$i]) === $accLow[$accLen - 1]) { $idx = $i; break; }
        }
        if ($idx >= 0) $maxChildDepth = max($maxChildDepth, count($segs) - 1 - $idx);
    }
    $best = null;
    $bestScore = -1;
    foreach ($allSegs as $segs) {
        for ($i = 0; $i < count($segs); $i++) {
            if (strtolower($segs[$i]) !== $accLow[$accLen - 1]) continue;
            $cand = array_slice($segs, 0, $i + 1);
            $candLen = count($cand);
            $common = 0;
            $minL = min($candLen, $accLen);
            for ($k = 0; $k < $minL; $k++) {
                if (strtolower($cand[$candLen - 1 - $k]) === $accLow[$accLen - 1 - $k]) $common++;
                else break;
            }
            $score = $common * 10000 + $candLen * 100 + (count($segs) - 1 - $i);
            if ($maxChildDepth > 0 && (count($segs) - 1 - $i) === 0) $score -= 5000;
            if ($score > $bestScore) {
                $bestScore = $score;
                $best = implode(', ', $cand);
            }
        }
    }
    return $best;
}

function getVisibleArmyNos($conn, ?array $user = null): array {
    if (!isset($_SESSION['user_id'])) return [];
    if ($user === null) {
        $uid = (int)$_SESSION['user_id'];
        $stmt = $conn->prepare('SELECT role, data_access, data_access_mode, data_access_anchor FROM users WHERE id = ? LIMIT 1');
        if (!$stmt) return [];
        $stmt->bind_param('i', $uid);
        $stmt->execute();
        $user = $stmt->get_result()->fetch_assoc();
        $stmt->close();
    }
    if (!$user) return [];

    $userRole = $user['role'] ?? 'clk';
    $dataAccess = trim((string)($user['data_access'] ?? ''));
    $dataAccessMode = trim((string)($user['data_access_mode'] ?? 'path'));
    $dataAccessAnchor = trim((string)($user['data_access_anchor'] ?? ''));

    $rows = [];
    $res = $conn->query('SELECT army_no, posting, manager_id, relation_type FROM personnel');
    if ($res) {
        while ($r = $res->fetch_assoc()) $rows[] = $r;
        $res->free();
    }
    if (empty($rows)) return [];

    $visibleSet = [];
    if ($userRole === 'admin') {
        foreach ($rows as $r) {
            $a = trim((string)$r['army_no']);
            if ($a !== '') $visibleSet[$a] = true;
        }
        return $visibleSet;
    }

    if ($dataAccessMode === 'path') {
        if ($dataAccess === '') return [];
        $postings = array_column($rows, 'posting');
        $effectiveAccess = resolveEffectivePathAccess($dataAccess, $postings);
        if (!$effectiveAccess) return [];
        $accSegs = splitPath($effectiveAccess);
        if (empty($accSegs)) return [];

        foreach ($rows as $r) {
            $a = trim((string)$r['army_no']);
            if ($a === '') continue;
            $postSegs = splitPath($r['posting']);
            if (count($postSegs) < count($accSegs)) continue;
            $matches = true;
            for ($i = 0; $i < count($accSegs); $i++) {
                if (strtolower($postSegs[$i]) !== strtolower($accSegs[$i])) {
                    $matches = false;
                    break;
                }
            }
            if ($matches) $visibleSet[$a] = true;
        }
    } elseif ($dataAccessMode === 'node' && $dataAccessAnchor !== '') {
        $children = [];
        $staff = [];
        $canonicalByLow = [];
        $canonicalByNorm = [];
        foreach ($rows as $r) {
            $a = trim((string)$r['army_no']);
            if ($a === '') continue;
            $mgr = trim((string)$r['manager_id']);
            $rel = strtolower(trim((string)$r['relation_type']));
            $low = strtolower($a);
            $norm = preg_replace('/[\s\-_]+/', '', $low);
            $canonicalByLow[$low] = $canonicalByLow[$low] ?? $a;
            if ($norm !== '') $canonicalByNorm[$norm] = $canonicalByNorm[$norm] ?? $a;
            if ($mgr !== '') {
                $mgrKey = strtolower($mgr);
                if (in_array($rel, ['personal', 'personalstaff', 'staff'], true)) {
                    $staff[$mgrKey][] = $a;
                } else {
                    $children[$mgrKey][] = $a;
                }
            }
        }
        $anchorLow = strtolower($dataAccessAnchor);
        $anchorNorm = preg_replace('/[\s\-_]+/', '', $anchorLow);
        $resolved = $canonicalByLow[$anchorLow] ?? ($canonicalByNorm[$anchorNorm] ?? $dataAccessAnchor);
        $queue = [$resolved];
        while (!empty($queue)) {
            $cur = array_pop($queue);
            if (isset($visibleSet[$cur])) continue;
            $visibleSet[$cur] = true;
            $ck = strtolower($cur);
            foreach (($children[$ck] ?? []) as $ch) $queue[] = $ch;
            foreach (($staff[$ck] ?? []) as $st) $queue[] = $st;
        }
    }
    return $visibleSet;
}

function isAuthorizedToSave($conn, array $rowsToCheck): bool {
    if (!isset($_SESSION['user_id'])) return false;
    $uid = (int)$_SESSION['user_id'];
    $stmt = $conn->prepare('SELECT role, data_access, data_access_mode, data_access_anchor FROM users WHERE id = ? LIMIT 1');
    if (!$stmt) return false;
    $stmt->bind_param('i', $uid);
    $stmt->execute();
    $user = $stmt->get_result()->fetch_assoc();
    $stmt->close();
    if (!$user) return false;
    if (($user['role'] ?? 'clk') === 'admin') return true;

    $visibleSet = getVisibleArmyNos($conn, $user);
    if (empty($visibleSet)) return false;

    foreach ($rowsToCheck as $row) {
        if (!is_array($row)) continue;
        $armyNo = trim((string)($row['Army No'] ?? $row['army_no'] ?? ''));
        if ($armyNo !== '' && !isset($visibleSet[$armyNo])) {
            return false;
        }
    }
    return true;
}

function upsertPersonnelRow($conn, array $row, int $ser, ?int $uid, ?string $oldArmyNo = null): array {
    $newArmy = trim((string)($row['Army No'] ?? $row['army_no'] ?? ''));
    if ($newArmy === '') {
        throw new RuntimeException('Army No is required.');
    }

    // Rename Army No if requested and changed
    if ($oldArmyNo !== null && $oldArmyNo !== '' && strcasecmp($oldArmyNo, $newArmy) !== 0) {
        $chk = $conn->prepare('SELECT id FROM personnel WHERE army_no = ? LIMIT 1');
        $chk->bind_param('s', $newArmy);
        $chk->execute();
        if ($chk->get_result()->fetch_assoc()) {
            $chk->close();
            throw new RuntimeException("Army No '$newArmy' already exists.");
        }
        $chk->close();

        // Update primary record's army_no, cascade manager_id and commitments.owner_id
        $u1 = $conn->prepare('UPDATE personnel SET army_no = ? WHERE army_no = ?');
        $u1->bind_param('ss', $newArmy, $oldArmyNo);
        $u1->execute();
        $u1->close();

        $u2 = $conn->prepare('UPDATE personnel SET manager_id = ? WHERE manager_id = ?');
        $u2->bind_param('ss', $newArmy, $oldArmyNo);
        $u2->execute();
        $u2->close();

        $u3 = $conn->prepare("UPDATE commitments SET owner_id = ? WHERE scope = 'profile' AND owner_id = ?");
        $u3->bind_param('ss', $newArmy, $oldArmyNo);
        $u3->execute();
        $u3->close();

        // Rename photo on disk if present
        global $profilePhotoDir;
        $matches = glob($profilePhotoDir . $oldArmyNo . '.*');
        $srcPath = ($matches && count($matches) > 0) ? $matches[0] : '';
        if (!$srcPath && !empty($row['Photo'])) {
            $p = __DIR__ . '/' . ltrim((string)$row['Photo'], '/');
            if (file_exists($p)) $srcPath = $p;
        }
        if ($srcPath) {
            $ext = strtolower(pathinfo($srcPath, PATHINFO_EXTENSION) ?: 'jpg');
            $dstPath = $profilePhotoDir . $newArmy . '.' . $ext;
            @mkdir($profilePhotoDir, 0755, true);
            if (@rename($srcPath, $dstPath)) {
                $row['Photo'] = 'images/Profile_Photo/' . $newArmy . '.' . $ext;
            }
        }
    }

    // Check existing remark to update rmk_updated_at only if remark genuinely changed
    $existingRmk = null;
    $existingRmkTs = null;
    $qPrev = $conn->prepare('SELECT rmk, rmk_updated_at FROM personnel WHERE army_no = ? LIMIT 1');
    $qPrev->bind_param('s', $newArmy);
    $qPrev->execute();
    if ($prev = $qPrev->get_result()->fetch_assoc()) {
        $existingRmk = trim(preg_replace('/\r\n?/', "\n", (string)$prev['rmk']));
        $existingRmkTs = $prev['rmk_updated_at'] !== null ? (int)$prev['rmk_updated_at'] : null;
    }
    $qPrev->close();

    $newRmkRaw = (string)($row['Rmk'] ?? '');
    $newRmkNorm = trim(preg_replace('/\r\n?/', "\n", $newRmkRaw));
    $rmkChanged = ($existingRmk === null && $newRmkNorm !== '') || ($existingRmk !== null && $newRmkNorm !== $existingRmk);
    $rmkTs = $rmkChanged ? (int)round(microtime(true) * 1000) : $existingRmkTs;

    $sql = "INSERT INTO personnel (
        ser, army_no, `rank`, name, appt, unit_appt, prev_unit, arms,
        course_batch, date_of_birth, gender, joined_army, retd_dt, dist, house,
        marital_status, children, posting, qual, course, cadre, ipft, ret, med,
        passport_no, med_cat, flt_no, pers_mobile, family_mobile, blood_gp,
        specialist, manager_id, rmk, rmk_updated_at, photo, relation_type, email, religion, punishment, updated_by
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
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
        rmk=VALUES(rmk), rmk_updated_at=VALUES(rmk_updated_at),
        photo=VALUES(photo), relation_type=VALUES(relation_type), email=VALUES(email),
        religion=VALUES(religion), punishment=VALUES(punishment), updated_by=VALUES(updated_by)";

    $stmt = $conn->prepare($sql);
    $rank = (string)($row['Rank'] ?? '');
    $name = (string)($row['Name'] ?? '');
    $appt = (string)($row['Appt'] ?? '');
    $unitAppt = (string)($row['Unit Appt'] ?? '');
    $prevUnit = (string)($row['Prev Unit'] ?? '');
    $arms = (string)($row['Arms'] ?? '');
    $cb = (string)($row['Course/Batch'] ?? '');
    $dob = (string)($row['Date of Birth'] ?? '');
    $gender = (string)($row['Gender'] ?? '');
    $joined = (string)($row['Joined Army'] ?? '');
    $retd = (string)($row['Retd Dt'] ?? '');
    $dist = (string)($row['Dist'] ?? '');
    $house = (string)($row['House'] ?? '');
    $marital = (string)($row['Marital Status'] ?? '');
    $children = (string)($row['Children'] ?? '');
    $posting = (string)($row['Posting'] ?? '');
    $qual = (string)($row['Qual'] ?? '');
    $course = (string)($row['Course'] ?? '');
    $cadre = (string)($row['Cadre'] ?? '');
    $ipft = (string)($row['IPFT'] ?? '');
    $ret = (string)($row['RET'] ?? '');
    $med = (string)($row['Med'] ?? '');
    $passport = (string)($row['Passport No'] ?? '');
    $medCat = (string)($row['Med Cat'] ?? '');
    $fltNo = (string)($row['Flt No'] ?? '');
    $persMob = (string)($row['Pers Mobile'] ?? '');
    $famMob = (string)($row['Family Mobile'] ?? '');
    $blood = (string)($row['Blood Gp'] ?? '');
    $spec = (string)($row['Specialist'] ?? '');
    $mgrId = (string)($row['ManagerID'] ?? '');
    $photo = (string)($row['Photo'] ?? '');
    $relType = (string)($row['RelationType'] ?? 'undercommand') ?: 'undercommand';
    $email = (string)($row['Email'] ?? '');
    $religion = (string)($row['Religion'] ?? '');
    $punish = (string)($row['Punishment'] ?? '');

    $stmt->bind_param(
        'issssssssssssssssssssssssssssssssisssssi',
        $ser, $newArmy, $rank, $name, $appt, $unitAppt, $prevUnit, $arms,
        $cb, $dob, $gender, $joined, $retd, $dist, $house,
        $marital, $children, $posting, $qual, $course, $cadre, $ipft, $ret, $med,
        $passport, $medCat, $fltNo, $persMob, $famMob, $blood,
        $spec, $mgrId, $newRmkRaw, $rmkTs, $photo, $relType, $email, $religion, $punish, $uid
    );
    if (!$stmt->execute()) {
        $err = $stmt->error ?: ($conn->error ?: 'Database statement failed');
        $stmt->close();
        throw new RuntimeException((string)$err);
    }
    $stmt->close();
    return ['army_no' => $newArmy, 'photo' => $photo, 'rmk_changed' => $rmkChanged, 'rmk_updated_at' => $rmkTs];
}

// ---------- PHOTO UPLOAD HANDLER ----------
if (isset($_FILES['photo'])) {
    if (!isset($_SESSION['user_id'])) {
        orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }

    $personData = isset($_POST['person']) ? json_decode($_POST['person'], true) : (isset($_POST['profileData']) ? json_decode($_POST['profileData'], true) : null);
    $allData = isset($_POST['allData']) ? json_decode($_POST['allData'], true) : null;

    if (is_array($personData) && !isAuthorizedToSave($conn, [$personData])) {
        orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }
    if (is_array($allData) && !isAuthorizedToSave($conn, $allData)) {
        orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }

    $photoFile = $_FILES['photo'];
    $allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/heic', 'image/heif', 'image/webp', 'application/octet-stream'];
    if (!in_array($photoFile['type'], $allowedTypes, true)) {
        orgchart_json_response(['success' => false, 'message' => 'Invalid file type.'], 400);
    }
    if ($photoFile['size'] > 100 * 1024 * 1024) {
        orgchart_json_response(['success' => false, 'message' => 'File size exceeds 100MB limit.'], 400);
    }

    if (!is_dir($imagesDir)) @mkdir($imagesDir, 0755, true);
    if (!is_dir($profilePhotoDir)) @mkdir($profilePhotoDir, 0755, true);

    $armyNo = trim((string)($personData['Army No'] ?? $_POST['army_no'] ?? 'unknown'));
    $oldPhotoRes = $conn->prepare('SELECT photo FROM personnel WHERE army_no = ? LIMIT 1');
    $oldPhotoRes->bind_param('s', $armyNo);
    $oldPhotoRes->execute();
    if ($pr = $oldPhotoRes->get_result()->fetch_assoc()) {
        if (!empty($pr['photo'])) {
            $oldPath = __DIR__ . '/' . ltrim($pr['photo'], '/');
            if (file_exists($oldPath)) @unlink($oldPath);
        }
    }
    $oldPhotoRes->close();

    $fileName = basename($photoFile['name']);
    $targetPath = $profilePhotoDir . $fileName;
    if (!move_uploaded_file($photoFile['tmp_name'], $targetPath)) {
        orgchart_json_response(['success' => false, 'message' => 'Failed to upload photo.'], 500);
    }
    $relPhoto = 'images/Profile_Photo/' . $fileName;

    $uid = (int)$_SESSION['user_id'];
    $uname = (string)($_SESSION['username'] ?? '');
    $conn->begin_transaction();
    try {
        if (is_array($personData)) {
            $personData['Photo'] = $relPhoto;
            $ser = (int)($personData['Ser'] ?? 0);
            if ($ser <= 0) {
                $maxRes = $conn->query('SELECT COALESCE(MAX(ser),0)+1 AS next_ser FROM personnel');
                $ser = (int)($maxRes->fetch_assoc()['next_ser'] ?? 1);
            }
            upsertPersonnelRow($conn, $personData, $ser, $uid, $_POST['old_army_no'] ?? null);
        } elseif (is_array($allData)) {
            foreach ($allData as $idx => $p) {
                if (trim((string)($p['Army No'] ?? '')) === $armyNo) $p['Photo'] = $relPhoto;
                upsertPersonnelRow($conn, $p, $idx + 1, $uid);
            }
        } else {
            $uStmt = $conn->prepare('UPDATE personnel SET photo = ?, updated_by = ? WHERE army_no = ?');
            $uStmt->bind_param('sis', $relPhoto, $uid, $armyNo);
            $uStmt->execute();
            $uStmt->close();
        }
        orgchart_bump_version($conn, 'personnel');
        orgchart_audit($conn, $uid, $uname, 'personnel', $armyNo, 'update', ['photo' => $relPhoto]);
        $conn->commit();
        orgchart_json_response(['success' => true, 'message' => 'Photo and data saved successfully!', 'photo' => $relPhoto]);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['success' => false, 'message' => $e->getMessage()], 500);
    }
}

// ---------- JSON BODY DISPATCH ----------
$data = orgchart_read_json_body();
if (empty($data)) {
    orgchart_json_response(['success' => false, 'message' => 'Invalid data format.'], 400);
}

$action = $data['action'] ?? null;
$uid = isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : null;
$uname = (string)($_SESSION['username'] ?? '');
$urole = (string)($_SESSION['user_role'] ?? 'clk');

// 1. Row-level Personnel CRUD
if ($action === 'create_person' || $action === 'update_person') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $person = $data['person'] ?? null;
    if (!is_array($person) || !isAuthorizedToSave($conn, [$person])) {
        orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }
    $oldArmy = isset($data['old_army_no']) ? trim((string)$data['old_army_no']) : null;
    $expectedUpdatedAt = isset($data['expected_updated_at']) ? trim((string)$data['expected_updated_at']) : null;

    $conn->begin_transaction();
    try {
        $armyNo = trim((string)($person['Army No'] ?? $person['army_no'] ?? ''));
        if ($action === 'update_person' && $expectedUpdatedAt !== null && $expectedUpdatedAt !== '') {
            $checkKey = $oldArmy ?: $armyNo;
            $chk = $conn->prepare('SELECT updated_at FROM personnel WHERE army_no = ? LIMIT 1');
            $chk->bind_param('s', $checkKey);
            $chk->execute();
            $cur = $chk->get_result()->fetch_assoc();
            $chk->close();
            if ($cur && $cur['updated_at'] !== $expectedUpdatedAt) {
                $conn->rollback();
                orgchart_json_response(['success' => false, 'conflict' => true, 'message' => 'Record was modified by another user. Please refresh.'], 409);
            }
        }
        $ser = (int)($person['Ser'] ?? 0);
        if ($ser <= 0) {
            $maxRes = $conn->query('SELECT COALESCE(MAX(ser),0)+1 AS next_ser FROM personnel');
            $ser = (int)($maxRes->fetch_assoc()['next_ser'] ?? 1);
        }
        $resInfo = upsertPersonnelRow($conn, $person, $ser, $uid, $oldArmy);
        orgchart_bump_version($conn, 'personnel');
        if ($resInfo['rmk_changed']) orgchart_bump_version($conn, 'remarks_meta');
        orgchart_audit($conn, $uid, $uname, 'personnel', $resInfo['army_no'], $action === 'create_person' ? 'create' : 'update');
        $conn->commit();
        orgchart_json_response(['success' => true, 'message' => 'Saved', 'army_no' => $resInfo['army_no'], 'photo' => $resInfo['photo'], 'rmk_updated_at' => $resInfo['rmk_updated_at']]);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['success' => false, 'message' => $e->getMessage()], 400);
    }
}

if ($action === 'update_personnel_batch') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $rows = $data['rows'] ?? null;
    if (!is_array($rows) || empty($rows) || !isAuthorizedToSave($conn, $rows)) {
        orgchart_json_response(['success' => false, 'message' => 'Forbidden or invalid rows'], 403);
    }
    $conn->begin_transaction();
    try {
        $anyRmk = false;
        foreach ($rows as $r) {
            $ser = (int)($r['Ser'] ?? 0);
            if ($ser <= 0) continue;
            $resInfo = upsertPersonnelRow($conn, $r, $ser, $uid, $r['old_army_no'] ?? null);
            if ($resInfo['rmk_changed']) $anyRmk = true;
        }
        orgchart_bump_version($conn, 'personnel');
        if ($anyRmk) orgchart_bump_version($conn, 'remarks_meta');
        orgchart_audit($conn, $uid, $uname, 'personnel', 'batch', 'update', ['count' => count($rows)]);
        $conn->commit();
        orgchart_json_response(['success' => true, 'message' => 'Batch saved', 'count' => count($rows)]);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['success' => false, 'message' => $e->getMessage()], 500);
    }
}

if ($action === 'delete_person') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $armyNo = trim((string)($data['army_no'] ?? $data['id'] ?? ''));
    if ($armyNo === '') orgchart_json_response(['success' => false, 'message' => 'Missing army_no'], 400);
    if (!isAuthorizedToSave($conn, [['Army No' => $armyNo]])) {
        orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }
    $conn->begin_transaction();
    try {
        $q = $conn->prepare('SELECT photo FROM personnel WHERE army_no = ? LIMIT 1');
        $q->bind_param('s', $armyNo);
        $q->execute();
        $row = $q->get_result()->fetch_assoc();
        $q->close();
        if ($row && !empty($row['photo'])) {
            $p = __DIR__ . '/' . ltrim($row['photo'], '/');
            if (file_exists($p)) @unlink($p);
        }
        $del = $conn->prepare('DELETE FROM personnel WHERE army_no = ?');
        $del->bind_param('s', $armyNo);
        $del->execute();
        $del->close();
        // Resequence ser cleanly
        $conn->query('SET @s := 0');
        $conn->query('UPDATE personnel SET ser = (@s := @s + 1) ORDER BY ser ASC, id ASC');
        orgchart_bump_version($conn, 'personnel');
        orgchart_audit($conn, $uid, $uname, 'personnel', $armyNo, 'delete');
        $conn->commit();
        orgchart_json_response(['success' => true, 'message' => 'Deleted']);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['success' => false, 'message' => $e->getMessage()], 500);
    }
}

if ($action === 'reorder_personnel') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $order = $data['order'] ?? null; // array of army_no in desired order
    if (!is_array($order) || empty($order)) {
        orgchart_json_response(['success' => false, 'message' => 'Missing order array'], 400);
    }
    $visibleSet = getVisibleArmyNos($conn);
    foreach ($order as $a) {
        if ($urole !== 'admin' && !isset($visibleSet[(string)$a])) {
            orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
        }
    }
    $conn->begin_transaction();
    try {
        $stmt = $conn->prepare('UPDATE personnel SET ser = ? WHERE army_no = ?');
        foreach ($order as $idx => $armyNo) {
            $s = $idx + 1;
            $a = (string)$armyNo;
            $stmt->bind_param('is', $s, $a);
            $stmt->execute();
        }
        $stmt->close();
        orgchart_bump_version($conn, 'personnel');
        orgchart_audit($conn, $uid, $uname, 'personnel', 'order', 'reorder', ['count' => count($order)]);
        $conn->commit();
        orgchart_json_response(['success' => true, 'message' => 'Reordered']);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['success' => false, 'message' => $e->getMessage()], 500);
    }
}

// 2. Remarks
if ($action === 'update_remark_meta') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $armyNo = trim((string)($data['army_no'] ?? ''));
    if ($armyNo === '') orgchart_json_response(['success' => false, 'message' => 'Missing army_no'], 400);
    $ts = isset($data['timestamp']) ? (int)$data['timestamp'] : (int)round(microtime(true) * 1000);
    $stmt = $conn->prepare('UPDATE personnel SET rmk_updated_at = ? WHERE army_no = ?');
    $stmt->bind_param('is', $ts, $armyNo);
    $stmt->execute();
    $stmt->close();
    orgchart_bump_version($conn, 'remarks_meta');
    orgchart_json_response(['success' => true, 'timestamp' => $ts]);
}

if ($action === 'save_remark') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $armyNo = trim((string)($data['army_no'] ?? ''));
    $rmk = (string)($data['rmk'] ?? '');
    if ($armyNo === '') orgchart_json_response(['success' => false, 'message' => 'Missing army_no'], 400);
    $visibleSet = getVisibleArmyNos($conn);
    if (!isset($visibleSet[$armyNo])) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $ts = isset($data['timestamp']) ? (int)$data['timestamp'] : (int)round(microtime(true) * 1000);
    $stmt = $conn->prepare('UPDATE personnel SET rmk = ?, rmk_updated_at = ?, updated_by = ? WHERE army_no = ?');
    $stmt->bind_param('siis', $rmk, $ts, $uid, $armyNo);
    $stmt->execute();
    $stmt->close();
    orgchart_bump_version($conn, 'personnel');
    orgchart_bump_version($conn, 'remarks_meta');
    orgchart_audit($conn, $uid, $uname, 'personnel', $armyNo, 'update', ['field' => 'rmk']);
    orgchart_json_response(['success' => true, 'message' => 'Remark saved', 'timestamp' => $ts]);
}

if ($action === 'get_remarks_meta') {
    $meta = [];
    $res = $conn->query('SELECT army_no, rmk_updated_at FROM personnel WHERE rmk_updated_at IS NOT NULL');
    if ($res) {
        while ($r = $res->fetch_assoc()) {
            $meta[$r['army_no']] = ['timestamp' => (int)$r['rmk_updated_at']];
        }
        $res->free();
    }
    orgchart_json_response($meta);
}

// 3. Delete Photo
if ($action === 'delete_photo') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $armyNo = trim((string)($data['army_no'] ?? ''));
    if ($armyNo === '') orgchart_json_response(['success' => false, 'message' => 'Missing army_no'], 400);
    $visibleSet = getVisibleArmyNos($conn);
    if (!isset($visibleSet[$armyNo])) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);

    $q = $conn->prepare('SELECT photo FROM personnel WHERE army_no = ? LIMIT 1');
    $q->bind_param('s', $armyNo);
    $q->execute();
    $row = $q->get_result()->fetch_assoc();
    $q->close();
    if ($row && !empty($row['photo'])) {
        $fullPath = __DIR__ . '/' . ltrim($row['photo'], '/');
        if (file_exists($fullPath)) @unlink($fullPath);
    }
    $u = $conn->prepare("UPDATE personnel SET photo = '', updated_by = ? WHERE army_no = ?");
    $u->bind_param('is', $uid, $armyNo);
    $u->execute();
    $u->close();
    orgchart_bump_version($conn, 'personnel');
    orgchart_audit($conn, $uid, $uname, 'personnel', $armyNo, 'update', ['photo' => 'deleted']);
    orgchart_json_response(['success' => true, 'message' => 'Photo deleted']);
}

// 4. Calendar Commitments & Preferences
if ($action === 'get_commitments') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $scope = trim((string)($data['scope'] ?? 'profile'));
    $ownerId = trim((string)($data['owner_id'] ?? ''));
    if ($scope === 'profile') {
        if ($ownerId === '') orgchart_json_response(['success' => false, 'message' => 'Missing owner_id'], 400);
        $visibleSet = getVisibleArmyNos($conn);
        if (!isset($visibleSet[$ownerId])) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }
    $targetOwner = ($scope === 'profile') ? $ownerId : ($ownerId ?: $scope);
    $stmt = $conn->prepare('SELECT * FROM commitments WHERE scope = ? AND owner_id = ? ORDER BY start_date ASC, start_time ASC');
    $stmt->bind_param('ss', $scope, $targetOwner);
    $stmt->execute();
    $res = $stmt->get_result();
    $list = [];
    while ($r = $res->fetch_assoc()) {
        $r['all_day'] = ((int)$r['all_day'] === 1);
        $list[] = $r;
    }
    $stmt->close();

    $pStmt = $conn->prepare('SELECT enabled_categories, view_settings FROM user_calendar_prefs WHERE user_id = ? AND scope = ? LIMIT 1');
    $pStmt->bind_param('is', $uid, $scope);
    $pStmt->execute();
    $pRow = $pStmt->get_result()->fetch_assoc();
    $pStmt->close();
    $userPrefs = ($pRow && $pRow['enabled_categories']) ? json_decode($pRow['enabled_categories'], true) : null;
    $userView = ($pRow && $pRow['view_settings']) ? json_decode($pRow['view_settings'], true) : null;

    $resp = ['success' => true, 'commitments' => $list, 'enabled_categories' => $userPrefs, 'view_settings' => $userView];
    if ($scope === 'profile') {
        $prStmt = $conn->prepare('SELECT army_no, name, `rank`, photo, date_of_birth, joined_army, retd_dt FROM personnel WHERE army_no = ? LIMIT 1');
        $prStmt->bind_param('s', $ownerId);
        $prStmt->execute();
        if ($pr = $prStmt->get_result()->fetch_assoc()) {
            $resp['profile'] = [
                'Army No' => $pr['army_no'],
                'Name' => $pr['name'],
                'Rank' => $pr['rank'],
                'Photo' => $pr['photo'],
                'Date of Birth' => $pr['date_of_birth'],
                'Joined Army' => $pr['joined_army'],
                'Retd Dt' => $pr['retd_dt'],
            ];
        }
        $prStmt->close();
    }
    orgchart_json_response($resp);
}

if ($action === 'save_commitment') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $scope = trim((string)($data['scope'] ?? 'profile'));
    $ownerId = trim((string)($data['owner_id'] ?? ''));
    $evt = isset($data['commitment']) && is_array($data['commitment']) ? $data['commitment'] : null;
    if (!$evt || trim((string)($evt['title'] ?? '')) === '' || trim((string)($evt['start_date'] ?? '')) === '') {
        orgchart_json_response(['success' => false, 'message' => 'Title and start date are required'], 400);
    }
    if ($scope === 'profile') {
        if ($ownerId === '') orgchart_json_response(['success' => false, 'message' => 'Missing owner_id'], 400);
        $visibleSet = getVisibleArmyNos($conn);
        if (!isset($visibleSet[$ownerId])) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }
    $targetOwner = ($scope === 'profile') ? $ownerId : ($ownerId ?: $scope);
    $evtId = trim((string)($evt['id'] ?? '')) ?: ('cmt_' . bin2hex(random_bytes(6)));
    $title = trim((string)$evt['title']);
    $cat = trim((string)($evt['category'] ?? 'course'));
    $leaveType = ($cat === 'leave') ? trim((string)($evt['leave_type'] ?? '')) : '';
    $color = trim((string)($evt['color'] ?? '#4c8bf5'));
    $allDay = !empty($evt['all_day']) ? 1 : 0;
    $sDate = trim((string)$evt['start_date']);
    $eDate = trim((string)($evt['end_date'] ?? $sDate));
    if ($eDate === '' || $eDate < $sDate) $eDate = $sDate;
    $sTime = $allDay ? '' : trim((string)($evt['start_time'] ?? '09:00'));
    $eTime = $allDay ? '' : trim((string)($evt['end_time'] ?? '10:00'));
    $loc = trim((string)($evt['location'] ?? ''));
    $notes = trim((string)($evt['notes'] ?? ''));
    $result = ($cat === 'course' || $cat === 'cadre') ? trim((string)($evt['result'] ?? '')) : '';
    $pos = ($cat === 'course' || $cat === 'cadre') ? trim((string)($evt['position'] ?? '')) : '';
    $updBy = $uname ?: (string)$uid;

    $stmt = $conn->prepare(
        "INSERT INTO commitments (id, scope, owner_id, title, category, leave_type, color, all_day, start_date, end_date, start_time, end_time, location, notes, result, position, updated_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE
           title=VALUES(title), category=VALUES(category), leave_type=VALUES(leave_type),
           color=VALUES(color), all_day=VALUES(all_day), start_date=VALUES(start_date),
           end_date=VALUES(end_date), start_time=VALUES(start_time), end_time=VALUES(end_time),
           location=VALUES(location), notes=VALUES(notes), result=VALUES(result),
           position=VALUES(position), updated_by=VALUES(updated_by)"
    );
    $stmt->bind_param('sssssssisssssssss', $evtId, $scope, $targetOwner, $title, $cat, $leaveType, $color, $allDay, $sDate, $eDate, $sTime, $eTime, $loc, $notes, $result, $pos, $updBy);
    $stmt->execute();
    $stmt->close();

    orgchart_bump_version($conn, 'commitments');
    orgchart_audit($conn, $uid, $uname, 'commitment', $evtId, 'update', ['owner' => $targetOwner]);

    $listStmt = $conn->prepare('SELECT * FROM commitments WHERE scope = ? AND owner_id = ? ORDER BY start_date ASC, start_time ASC');
    $listStmt->bind_param('ss', $scope, $targetOwner);
    $listStmt->execute();
    $res = $listStmt->get_result();
    $list = [];
    $savedRecord = null;
    while ($r = $res->fetch_assoc()) {
        $r['all_day'] = ((int)$r['all_day'] === 1);
        if ($r['id'] === $evtId) $savedRecord = $r;
        $list[] = $r;
    }
    $listStmt->close();
    orgchart_json_response(['success' => true, 'commitment' => $savedRecord, 'commitments' => $list]);
}

if ($action === 'save_calendar_prefs') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $scope = trim((string)($data['scope'] ?? 'profile'));
    $cats = isset($data['enabled_categories']) && is_array($data['enabled_categories']) ? array_values(array_map('strval', $data['enabled_categories'])) : null;
    $view = isset($data['view_settings']) && is_array($data['view_settings']) ? $data['view_settings'] : null;

    $curStmt = $conn->prepare('SELECT enabled_categories, view_settings FROM user_calendar_prefs WHERE user_id = ? AND scope = ? LIMIT 1');
    $curStmt->bind_param('is', $uid, $scope);
    $curStmt->execute();
    $cur = $curStmt->get_result()->fetch_assoc();
    $curStmt->close();

    $catsJson = $cats !== null ? json_encode($cats) : ($cur['enabled_categories'] ?? null);
    $viewJson = $view !== null ? json_encode($view) : ($cur['view_settings'] ?? null);

    $stmt = $conn->prepare(
        "INSERT INTO user_calendar_prefs (user_id, scope, enabled_categories, view_settings) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE enabled_categories=VALUES(enabled_categories), view_settings=VALUES(view_settings)"
    );
    $stmt->bind_param('isss', $uid, $scope, $catsJson, $viewJson);
    $stmt->execute();
    $stmt->close();
    orgchart_json_response([
        'success' => true,
        'enabled_categories' => $catsJson ? json_decode($catsJson, true) : null,
        'view_settings' => $viewJson ? json_decode($viewJson, true) : null,
    ]);
}

if ($action === 'delete_commitment') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $scope = trim((string)($data['scope'] ?? 'profile'));
    $ownerId = trim((string)($data['owner_id'] ?? ''));
    $evtId = trim((string)($data['id'] ?? ''));
    if ($evtId === '') orgchart_json_response(['success' => false, 'message' => 'Missing commitment id'], 400);
    if ($scope === 'profile') {
        if ($ownerId === '') orgchart_json_response(['success' => false, 'message' => 'Missing owner_id'], 400);
        $visibleSet = getVisibleArmyNos($conn);
        if (!isset($visibleSet[$ownerId])) orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }
    $targetOwner = ($scope === 'profile') ? $ownerId : ($ownerId ?: $scope);
    $del = $conn->prepare('DELETE FROM commitments WHERE id = ? AND scope = ? AND owner_id = ?');
    $del->bind_param('sss', $evtId, $scope, $targetOwner);
    $del->execute();
    $del->close();

    orgchart_bump_version($conn, 'commitments');
    orgchart_audit($conn, $uid, $uname, 'commitment', $evtId, 'delete');

    $listStmt = $conn->prepare('SELECT * FROM commitments WHERE scope = ? AND owner_id = ? ORDER BY start_date ASC');
    $listStmt->bind_param('ss', $scope, $targetOwner);
    $listStmt->execute();
    $res = $listStmt->get_result();
    $list = [];
    while ($r = $res->fetch_assoc()) {
        $r['all_day'] = ((int)$r['all_day'] === 1);
        $list[] = $r;
    }
    $listStmt->close();
    orgchart_json_response(['success' => true, 'commitments' => $list]);
}

if ($action === 'get_leave_state') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Not authenticated'], 403);
    $targetDate = trim((string)($data['date'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $targetDate)) $targetDate = date('Y-m-d');
    $targetTs = strtotime($targetDate . ' 00:00:00 UTC');

    $visibleSet = getVisibleArmyNos($conn);
    $leaveTypes = ['P Lve', 'C Lve', 'Weekend', 'R Lve', 'Joining Lve'];
    $leaveColors = [
        'P Lve' => '#1f7a4c', 'C Lve' => '#2e9b6b', 'Weekend' => '#65a30d',
        'R Lve' => '#48b878', 'Joining Lve' => '#196e63', 'Other' => '#64748b'
    ];
    $resolveLeaveBucket = function ($rawType, $title) use ($leaveTypes) {
        $t = trim((string)$rawType);
        if ($t !== '') {
            foreach ($leaveTypes as $lt) if (strcasecmp($t, $lt) === 0) return [$lt, $lt];
        }
        $probe = $t !== '' ? $t : trim((string)$title);
        if ($probe !== '') {
            if (preg_match('/\b(p\s*lve|p\s*leave|pl|privilege)\b/i', $probe)) return ['P Lve', 'P Lve'];
            if (preg_match('/\b(c\s*lve|c\s*leave|cl|casual)\b/i', $probe)) return ['C Lve', 'C Lve'];
            if (preg_match('/\b(weekend|wknd|w\/e)\b/i', $probe)) return ['Weekend', 'Weekend'];
            if (preg_match('/\b(r\s*lve|r\s*leave|rl|recreation)\b/i', $probe)) return ['R Lve', 'R Lve'];
            if (preg_match('/\b(joining|j\s*lve|j\s*leave|jl)\b/i', $probe)) return ['Joining Lve', 'Joining Lve'];
        }
        return ['Other', ($t !== '' ? $t : 'Leave')];
    };
    $classifyRankGroup = function ($rankStr) {
        $cleaned = trim(preg_replace('/\s+/', ' ', preg_replace('/[._-]+/', ' ', strtolower(preg_replace('/\([^)]*\)/', ' ', (string)$rankStr)))));
        if ($cleaned === '') return 'or';
        $jco = ['jco', 'junior commissioned officer', 'wo', 'warrant officer', 'swo', 'senior warrant officer', 'mwo', 'master warrant officer', 'hon lt', 'hony lt', 'honorary lt', 'honorary lieutenant', 'hon capt', 'hony capt', 'hon cpt', 'hony cpt', 'honorary capt', 'honorary captain'];
        if (in_array($cleaned, $jco, true)) return 'jco';
        $off = ['2lt', '2 lt', '2nd lt', '2nd lieutenant', 'second lieutenant', 'lt', 'lieut', 'lieutenant', 'capt', 'cpt', 'captain', 'maj', 'major', 'lt col', 'ltcol', 'lieut col', 'lieutenant colonel', 'col', 'colonel', 'brig', 'brig gen', 'bgen', 'brigadier', 'brigadier general', 'maj gen', 'mgen', 'major general', 'lt gen', 'lgen', 'lieut gen', 'lieutenant general', 'gen', 'general'];
        if (in_array($cleaned, $off, true)) return 'officers';
        return 'or';
    };
    $extractBaseRank = function ($rankStr) {
        $r = trim((string)$rankStr);
        if ($r === '') return 'Unknown';
        if (strcasecmp($r, 'NC(E)') === 0) return 'NC(E)';
        $base = trim(preg_replace('/\s+/', ' ', preg_replace('/\s*\([^)]*\)\s*/', ' ', $r)));
        return $base !== '' ? $base : $r;
    };
    $rankOrder = function ($rank) {
        $norm = strtolower(trim(preg_replace('/[._\s-]+/', ' ', (string)$rank)));
        $map = ['gen' => 1, 'general' => 1, 'lt gen' => 2, 'lieutenant general' => 2, 'maj gen' => 3, 'major general' => 3, 'brig gen' => 4, 'brig' => 4, 'brigadier general' => 4, 'col' => 5, 'colonel' => 5, 'lt col' => 6, 'lieutenant colonel' => 6, 'maj' => 7, 'major' => 7, 'capt' => 8, 'cpt' => 8, 'captain' => 8, 'lt' => 9, 'lieutenant' => 9, '2lt' => 10, '2nd lt' => 10, 'second lieutenant' => 10, 'hon capt' => 11, 'hony capt' => 11, 'honorary captain' => 11, 'hon lt' => 12, 'hony lt' => 12, 'honorary lieutenant' => 12, 'mwo' => 13, 'master warrant officer' => 13, 'swo' => 14, 'senior warrant officer' => 14, 'wo' => 15, 'warrant officer' => 15, 'sgt' => 16, 'sergeant' => 16, 'cpl' => 17, 'corporal' => 17, 'lcpl' => 18, 'lance corporal' => 18, 'snk' => 19, 'sainik' => 19];
        return $map[$norm] ?? 99;
    };
    $initCounts = function () use ($leaveTypes) {
        $c = [];
        foreach ($leaveTypes as $lt) $c[$lt] = 0;
        $c['Other'] = 0;
        return $c;
    };

    $byPersonNorm = [];
    $cRes = $conn->query("SELECT * FROM commitments WHERE scope = 'profile' AND category = 'leave'");
    if ($cRes) {
        while ($c = $cRes->fetch_assoc()) {
            $byPersonNorm[strtolower(trim($c['owner_id']))][] = $c;
        }
        $cRes->free();
    }

    $totalVisible = 0; $totalAbsent = 0;
    $totalByLeave = $initCounts();
    $rankMap = [];
    $groupMap = [
        'officers' => ['group' => 'officers', 'label' => 'Officers', 'order' => 1, 'total' => 0, 'present' => 0, 'absent' => 0, 'by_leave_type' => $initCounts()],
        'jco' => ['group' => 'jco', 'label' => 'JCOs', 'order' => 2, 'total' => 0, 'present' => 0, 'absent' => 0, 'by_leave_type' => $initCounts()],
        'or' => ['group' => 'or', 'label' => 'ORs', 'order' => 3, 'total' => 0, 'present' => 0, 'absent' => 0, 'by_leave_type' => $initCounts()],
    ];
    $onLeaveList = [];
    $leaveSeniorityList = [];

    $pRes = $conn->query('SELECT army_no, `rank`, name, appt, posting, photo, pers_mobile FROM personnel ORDER BY ser ASC');
    if ($pRes) {
        while ($p = $pRes->fetch_assoc()) {
            $armyNo = trim($p['army_no']);
            if ($armyNo === '' || !isset($visibleSet[$armyNo])) continue;
            $rawRank = trim($p['rank']);
            $baseRank = $extractBaseRank($rawRank);
            $grpId = $classifyRankGroup($rawRank);
            if (!isset($rankMap[$baseRank])) {
                $rankMap[$baseRank] = ['rank' => $baseRank, 'group' => $grpId, 'order' => $rankOrder($baseRank), 'total' => 0, 'present' => 0, 'absent' => 0, 'by_leave_type' => $initCounts()];
            }
            $totalVisible++;
            $rankMap[$baseRank]['total']++;
            $groupMap[$grpId]['total']++;

            $personEvents = $byPersonNorm[strtolower($armyNo)] ?? [];
            $activeLeaves = []; $lastPastLeave = null; $lastPastEnd = ''; $nextFutureLeave = null; $nextFutureStart = '';
            foreach ($personEvents as $evt) {
                $sDate = $evt['start_date'];
                $eDate = ($evt['end_date'] >= $sDate) ? $evt['end_date'] : $sDate;
                if ($sDate <= $targetDate && $eDate >= $targetDate) $activeLeaves[] = $evt;
                elseif ($eDate < $targetDate && ($lastPastEnd === '' || $eDate > $lastPastEnd)) { $lastPastEnd = $eDate; $lastPastLeave = $evt; }
                elseif ($sDate > $targetDate && ($nextFutureStart === '' || $sDate < $nextFutureStart)) { $nextFutureStart = $sDate; $nextFutureLeave = $evt; }
            }

            $senLastStart = ''; $senLastEnd = ''; $senLastType = ''; $senDaysPassed = null; $senColor = '#64748b';
            if ($lastPastLeave !== null) {
                $senLastStart = $lastPastLeave['start_date'];
                $senLastEnd = $lastPastEnd;
                [$senLastBucket, $senLastType] = $resolveLeaveBucket($lastPastLeave['leave_type'], $lastPastLeave['title']);
                $senColor = $leaveColors[$senLastBucket] ?? '#2e9b6b';
                $endTs = strtotime($senLastEnd . ' 00:00:00 UTC');
                if ($endTs && $targetTs) $senDaysPassed = max(0, (int)floor(($targetTs - $endTs) / 86400));
            }
            $senNextStart = $nextFutureLeave ? $nextFutureStart : '';
            $senNextType = $nextFutureLeave ? $resolveLeaveBucket($nextFutureLeave['leave_type'], $nextFutureLeave['title'])[1] : '';

            $leaveSeniorityList[] = [
                'army_no' => $armyNo, 'name' => $p['name'], 'rank' => $rawRank !== '' ? $rawRank : $baseRank,
                'base_rank' => $baseRank, 'rank_group' => $grpId, 'rank_order' => $rankOrder($baseRank),
                'appt' => $p['appt'], 'posting' => $p['posting'], 'photo' => $p['photo'],
                'currently_on_leave' => !empty($activeLeaves),
                'last_leave_start' => $senLastStart, 'last_leave_end' => $senLastEnd,
                'last_leave_type' => $senLastType, 'last_leave_color' => $senColor,
                'days_passed' => $senDaysPassed, 'next_leave_start' => $senNextStart, 'next_leave_type' => $senNextType,
            ];

            if (!empty($activeLeaves)) {
                $totalAbsent++;
                $rankMap[$baseRank]['absent']++;
                $groupMap[$grpId]['absent']++;
                foreach ($activeLeaves as $evIdx => $evt) {
                    $sDate = $evt['start_date'];
                    $eDate = ($evt['end_date'] >= $sDate) ? $evt['end_date'] : $sDate;
                    [$bucket, $displayLabel] = $resolveLeaveBucket($evt['leave_type'], $evt['title']);
                    if ($evIdx === 0) {
                        $totalByLeave[$bucket]++;
                        $rankMap[$baseRank]['by_leave_type'][$bucket]++;
                        $groupMap[$grpId]['by_leave_type'][$bucket]++;
                    }
                    $sTs = strtotime($sDate . ' 00:00:00 UTC');
                    $eTs = strtotime($eDate . ' 00:00:00 UTC');
                    $totalDays = ($sTs && $eTs) ? (int)floor(($eTs - $sTs) / 86400) + 1 : 1;
                    $daysLeft = ($eTs && $targetTs) ? (int)floor(($eTs - $targetTs) / 86400) + 1 : 1;
                    $color = $leaveColors[$bucket] ?? ($evt['color'] ?: '#2e9b6b');
                    $onLeaveList[] = [
                        'army_no' => $armyNo, 'name' => $p['name'], 'rank' => $rawRank !== '' ? $rawRank : $baseRank,
                        'base_rank' => $baseRank, 'rank_group' => $grpId, 'rank_order' => $rankOrder($baseRank),
                        'appt' => $p['appt'], 'posting' => $p['posting'], 'photo' => $p['photo'], 'mobile' => $p['pers_mobile'],
                        'leave_bucket' => $bucket, 'leave_type' => $displayLabel, 'color' => $color, 'title' => $evt['title'],
                        'start_date' => $sDate, 'end_date' => $eDate, 'total_days' => $totalDays, 'days_left' => $daysLeft,
                        'location' => $evt['location'], 'notes' => $evt['notes'], 'is_additional' => ($evIdx > 0),
                    ];
                }
            } else {
                $rankMap[$baseRank]['present']++;
                $groupMap[$grpId]['present']++;
            }
        }
        $pRes->free();
    }

    $rankRows = array_values($rankMap);
    usort($rankRows, fn($a, $b) => $a['order'] !== $b['order'] ? $a['order'] - $b['order'] : strcasecmp($a['rank'], $b['rank']));
    $groupRows = array_values($groupMap);
    usort($groupRows, fn($a, $b) => $a['order'] - $b['order']);
    usort($onLeaveList, fn($a, $b) => $a['rank_order'] !== $b['rank_order'] ? $a['rank_order'] - $b['rank_order'] : ($a['end_date'] !== $b['end_date'] ? strcmp($a['end_date'], $b['end_date']) : strcasecmp($a['name'], $b['name'])));
    usort($leaveSeniorityList, function ($a, $b) {
        if ($a['currently_on_leave'] !== $b['currently_on_leave']) return $a['currently_on_leave'] ? 1 : -1;
        $aHas = $a['last_leave_end'] !== ''; $bHas = $b['last_leave_end'] !== '';
        if (!$aHas && $bHas) return -1;
        if ($aHas && !$bHas) return 1;
        if ($aHas && $bHas && $a['last_leave_end'] !== $b['last_leave_end']) return strcmp($a['last_leave_end'], $b['last_leave_end']);
        return $a['rank_order'] !== $b['rank_order'] ? $a['rank_order'] - $b['rank_order'] : strcasecmp($a['name'], $b['name']);
    });

    orgchart_json_response([
        'success' => true,
        'date' => $targetDate,
        'leave_types' => $leaveTypes,
        'leave_colors' => $leaveColors,
        'has_other' => ($totalByLeave['Other'] > 0),
        'summary' => ['total' => $totalVisible, 'present' => max(0, $totalVisible - $totalAbsent), 'absent' => $totalAbsent, 'by_leave_type' => $totalByLeave],
        'rank_rows' => $rankRows,
        'rank_groups' => $groupRows,
        'on_leave' => $onLeaveList,
        'leave_seniority' => $leaveSeniorityList,
    ]);
}

// 5. Feedback
if ($action === 'save_feedback') {
    if (!$uid || $uname === '') orgchart_json_response(['success' => false, 'message' => 'Not authenticated'], 401);
    $name = trim((string)($data['name'] ?? ''));
    $type = trim((string)($data['type'] ?? ''));
    $subject = trim((string)($data['subject'] ?? ''));
    $details = trim((string)($data['details'] ?? ''));
    if ($name === '' || $type === '' || $subject === '' || $details === '') {
        orgchart_json_response(['success' => false, 'message' => 'Missing required fields'], 400);
    }
    $maxRes = $conn->query('SELECT COALESCE(MAX(serial), 0) + 1 AS next_ser FROM feedback');
    $nextSerial = (int)($maxRes->fetch_assoc()['next_ser'] ?? 1);
    $date = gmdate('Y-m-d');
    $time = gmdate('H:i:s');
    $reply = '';
    $stmt = $conn->prepare('INSERT INTO feedback (serial, user_id, username, name, type, subject, details, submitted_date, submitted_time, admin_reply) VALUES (?,?,?,?,?,?,?,?,?,?)');
    $stmt->bind_param('iissssssss', $nextSerial, $uid, $uname, $name, $type, $subject, $details, $date, $time, $reply);
    $stmt->execute();
    $stmt->close();
    orgchart_bump_version($conn, 'feedback');
    orgchart_json_response(['success' => true, 'message' => 'Feedback saved', 'serial' => $nextSerial]);
}

if ($action === 'get_my_feedback' || $action === 'get_all_feedback' || $action === 'get_all_feedback_full') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Not authenticated'], 401);
    if ($action === 'get_my_feedback') {
        $stmt = $conn->prepare('SELECT serial, username, user_id, name, type, subject, details, submitted_date AS date, submitted_time AS time, admin_reply FROM feedback WHERE user_id = ? OR username = ? ORDER BY serial DESC');
        $stmt->bind_param('is', $uid, $uname);
        $stmt->execute();
        $res = $stmt->get_result();
    } else {
        $res = $conn->query('SELECT serial, username, user_id, name, type, subject, details, submitted_date AS date, submitted_time AS time, admin_reply FROM feedback ORDER BY serial DESC');
    }
    $rows = [];
    if ($res) {
        while ($r = $res->fetch_assoc()) {
            $r['serial'] = (string)$r['serial'];
            $r['user_id'] = (string)($r['user_id'] ?? '');
            $r['admin_reply'] = (string)($r['admin_reply'] ?? '');
            $rows[] = $r;
        }
    }
    if (isset($stmt)) $stmt->close();
    orgchart_json_response(['success' => true, 'rows' => $rows]);
}

if ($action === 'admin_delete_feedback') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $serial = (int)($data['serial'] ?? 0);
    if ($serial <= 0) orgchart_json_response(['success' => false, 'message' => 'Invalid serial'], 400);
    $stmt = $conn->prepare('DELETE FROM feedback WHERE serial = ?');
    $stmt->bind_param('i', $serial);
    $stmt->execute();
    $deleted = $stmt->affected_rows;
    $stmt->close();
    orgchart_bump_version($conn, 'feedback');
    orgchart_json_response(['success' => true, 'message' => 'Feedback deleted', 'deleted' => $deleted]);
}

if ($action === 'admin_get_pending_feedback_count') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $cnt = (int)($conn->query("SELECT COUNT(*) AS c FROM feedback WHERE admin_reply IS NULL OR TRIM(admin_reply) = ''")->fetch_assoc()['c'] ?? 0);
    orgchart_json_response(['success' => true, 'pending' => $cnt]);
}

if ($action === 'admin_get_feedback_list') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $filter = strtolower(trim((string)($data['filter'] ?? 'pending')));
    $where = ($filter === 'old') ? "admin_reply IS NOT NULL AND TRIM(admin_reply) <> ''" : "(admin_reply IS NULL OR TRIM(admin_reply) = '')";
    $res = $conn->query("SELECT serial, username, user_id, name, type, subject, details, submitted_date AS date, submitted_time AS time, admin_reply FROM feedback WHERE $where ORDER BY serial DESC");
    $rows = [];
    if ($res) {
        while ($r = $res->fetch_assoc()) {
            $r['serial'] = (string)$r['serial'];
            $r['user_id'] = (string)($r['user_id'] ?? '');
            $r['admin_reply'] = (string)($r['admin_reply'] ?? '');
            $rows[] = $r;
        }
        $res->free();
    }
    orgchart_json_response(['success' => true, 'rows' => $rows]);
}

if ($action === 'admin_save_feedback_reply') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $serial = (int)($data['serial'] ?? 0);
    $reply = trim((string)($data['admin_reply'] ?? ''));
    if ($serial <= 0) orgchart_json_response(['success' => false, 'message' => 'Invalid serial'], 400);
    $stmt = $conn->prepare('UPDATE feedback SET admin_reply = ? WHERE serial = ?');
    $stmt->bind_param('si', $reply, $serial);
    $stmt->execute();
    $stmt->close();
    orgchart_bump_version($conn, 'feedback');
    orgchart_json_response(['success' => true, 'message' => 'Reply saved']);
}

// 6. Knowledge Base & Corrections
if ($action === 'save_correction') {
    if (!$uid || $uname === '') orgchart_json_response(['success' => false, 'message' => 'Unauthorized'], 401);
    $t = (string)($data['type'] ?? '');
    $f = (string)($data['first'] ?? '');
    $s = (string)($data['second'] ?? '');
    $ser = (string)($data['serial'] ?? '');
    $st = (string)($data['status'] ?? 'Pending');
    $cat = trim((string)($data['category'] ?? ''));
    $stmt = $conn->prepare('INSERT INTO knowledge_corrections (type, first_val, second_val, serial, status, username, category) VALUES (?,?,?,?,?,?,?)');
    $stmt->bind_param('sssssss', $t, $f, $s, $ser, $st, $uname, $cat);
    $stmt->execute();
    $stmt->close();
    orgchart_json_response(['message' => 'Correction saved successfully!']);
}

if ($action === 'modify_correction') {
    if (!$uid || $uname === '') orgchart_json_response(['success' => false, 'message' => 'Unauthorized'], 401);
    $t = (string)($data['type'] ?? '');
    $ser = (string)($data['serial'] ?? '');
    $oldF = (string)($data['oldFirst'] ?? '');
    $oldS = (string)($data['oldSecond'] ?? '');
    $newF = (string)($data['newFirst'] ?? '');
    $newS = (string)($data['newSecond'] ?? '');
    $newCat = array_key_exists('newCategory', $data) ? trim((string)$data['newCategory']) : null;
    if ($newCat !== null) {
        $stmt = $conn->prepare("UPDATE knowledge_corrections SET first_val=?, second_val=?, category=? WHERE type=? AND serial=? AND status='Pending' AND username=? AND first_val=? AND second_val=? LIMIT 1");
        $stmt->bind_param('ssssssss', $newF, $newS, $newCat, $t, $ser, $uname, $oldF, $oldS);
    } else {
        $stmt = $conn->prepare("UPDATE knowledge_corrections SET first_val=?, second_val=? WHERE type=? AND serial=? AND status='Pending' AND username=? AND first_val=? AND second_val=? LIMIT 1");
        $stmt->bind_param('sssssss', $newF, $newS, $t, $ser, $uname, $oldF, $oldS);
    }
    $stmt->execute();
    $mod = $stmt->affected_rows;
    $stmt->close();
    if ($mod > 0) orgchart_json_response(['message' => 'Correction modified successfully!']);
    orgchart_json_response(['message' => 'No matching pending correction found to modify.'], 404);
}

if ($action === 'remove_correction') {
    if (!$uid || $uname === '') orgchart_json_response(['success' => false, 'message' => 'Unauthorized'], 401);
    $t = (string)($data['type'] ?? '');
    $ser = (string)($data['serial'] ?? '');
    $f = (string)($data['first'] ?? '');
    $s = (string)($data['second'] ?? '');
    $stmt = $conn->prepare("DELETE FROM knowledge_corrections WHERE type=? AND serial=? AND status='Pending' AND username=? AND first_val=? AND second_val=? LIMIT 1");
    $stmt->bind_param('sssss', $t, $ser, $uname, $f, $s);
    $stmt->execute();
    $del = $stmt->affected_rows;
    $stmt->close();
    if ($del > 0) orgchart_json_response(['message' => 'Correction removed successfully!']);
    orgchart_json_response(['message' => 'No matching pending correction found to remove.'], 404);
}

if ($action === 'get_corrections') {
    $res = $conn->query('SELECT type, first_val AS first, second_val AS second, serial, status, username, category FROM knowledge_corrections ORDER BY id ASC');
    $rows = [];
    if ($res) {
        while ($r = $res->fetch_assoc()) $rows[] = $r;
        $res->free();
    }
    orgchart_json_response($rows);
}

if ($action === 'toggle_star') {
    if (!$uid) orgchart_json_response(['success' => false, 'message' => 'Unauthorized'], 401);
    $type = (string)($data['type'] ?? '');
    $serial = (int)($data['serial'] ?? 0);
    $starred = !empty($data['starred']) ? 1 : 0;
    if (!in_array($type, ['abbr', 'un_abbr', 'glossary'], true) || $serial <= 0) {
        orgchart_json_response(['success' => false, 'message' => 'Invalid request parameters.'], 400);
    }
    $stmt = $conn->prepare('UPDATE knowledge_items SET is_starred = ? WHERE type = ? AND serial = ?');
    $stmt->bind_param('isi', $starred, $type, $serial);
    $stmt->execute();
    $stmt->close();
    orgchart_bump_version($conn, $type);
    orgchart_json_response(['success' => true, 'starred' => (bool)$starred]);
}

if ($action === 'save_knowledge') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $type = (string)($data['type'] ?? '');
    $items = $data['data'] ?? null;
    if (!in_array($type, ['abbr', 'un_abbr', 'glossary'], true) || !is_array($items)) {
        orgchart_json_response(['success' => false, 'message' => 'Invalid parameters'], 400);
    }
    $conn->begin_transaction();
    try {
        $del = $conn->prepare('DELETE FROM knowledge_items WHERE type = ?');
        $del->bind_param('s', $type);
        $del->execute();
        $del->close();

        $ins = $conn->prepare('INSERT INTO knowledge_items (type, serial, term, definition, category, is_starred) VALUES (?,?,?,?,?,?)');
        foreach ($items as $idx => $item) {
            $ser = (int)($item['Serial'] ?? ($idx + 1));
            $term = ($type === 'glossary') ? (string)($item['Name'] ?? '') : (string)($item['abbr'] ?? '');
            $def = ($type === 'glossary') ? (string)($item['Description'] ?? '') : (string)($item['word'] ?? '');
            $cat = (string)($item['Category'] ?? '');
            $star = (!empty($item['star']) && $item['star'] !== '0') ? 1 : 0;
            $ins->bind_param('sisssi', $type, $ser, $term, $def, $cat, $star);
            $ins->execute();
        }
        $ins->close();
        orgchart_bump_version($conn, $type);
        orgchart_audit($conn, $uid, $uname, 'knowledge', $type, 'update', ['count' => count($items)]);
        $conn->commit();
        orgchart_json_response(['message' => 'Knowledge data saved successfully!']);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['message' => 'Failed to save: ' . $e->getMessage()], 500);
    }
}

if ($action === 'delete_knowledge') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $type = (string)($data['type'] ?? '');
    $serial = (int)($data['serial'] ?? 0);
    if (!in_array($type, ['abbr', 'un_abbr', 'glossary'], true) || $serial <= 0) {
        orgchart_json_response(['success' => false, 'message' => 'Invalid parameters'], 400);
    }
    $conn->begin_transaction();
    try {
        $del = $conn->prepare('DELETE FROM knowledge_items WHERE type = ? AND serial = ?');
        $del->bind_param('si', $type, $serial);
        $del->execute();
        $del->close();

        $cDel = $conn->prepare('DELETE FROM knowledge_corrections WHERE (type = ? OR type = ?) AND serial = ?');
        $addT = $type . '_add';
        $serStr = (string)$serial;
        $cDel->bind_param('sss', $type, $addT, $serStr);
        $cDel->execute();
        $cDel->close();

        orgchart_bump_version($conn, $type);
        orgchart_audit($conn, $uid, $uname, 'knowledge', "$type:$serial", 'delete');
        $conn->commit();
        orgchart_json_response(['success' => true, 'message' => 'Knowledge entry deleted successfully!']);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['success' => false, 'message' => $e->getMessage()], 500);
    }
}

if ($action === 'update_correction_status') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $t = (string)($data['type'] ?? '');
    $ser = (string)($data['serial'] ?? '');
    $st = (string)($data['status'] ?? 'Pending');
    $stmt = $conn->prepare('UPDATE knowledge_corrections SET status=?, reviewed_by=?, reviewed_at=UTC_TIMESTAMP() WHERE type=? AND serial=?');
    $stmt->bind_param('siss', $st, $uid, $t, $ser);
    $stmt->execute();
    $stmt->close();
    orgchart_json_response(['message' => 'Correction status updated successfully!']);
}

if ($action === 'approve_correction') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $t = (string)($data['type'] ?? '');
    $ser = (int)($data['serial'] ?? 0);
    $f = (string)($data['first'] ?? '');
    $s = (string)($data['second'] ?? '');
    $cat = trim((string)($data['category'] ?? ''));
    if (!in_array($t, ['abbr', 'un_abbr', 'glossary'], true) || $ser <= 0) {
        orgchart_json_response(['success' => false, 'message' => 'Invalid parameters'], 400);
    }
    $conn->begin_transaction();
    try {
        if ($t === 'abbr' && $cat !== '') {
            $u = $conn->prepare('UPDATE knowledge_items SET term=?, definition=?, category=? WHERE type=? AND serial=?');
            $u->bind_param('ssssi', $f, $s, $cat, $t, $ser);
        } else {
            $u = $conn->prepare('UPDATE knowledge_items SET term=?, definition=? WHERE type=? AND serial=?');
            $u->bind_param('sssi', $f, $s, $t, $ser);
        }
        $u->execute();
        $u->close();

        $serStr = (string)$ser;
        $d = $conn->prepare("DELETE FROM knowledge_corrections WHERE type=? AND serial=? AND status='Pending' LIMIT 1");
        $d->bind_param('ss', $t, $serStr);
        $d->execute();
        $d->close();

        orgchart_bump_version($conn, $t);
        orgchart_audit($conn, $uid, $uname, 'knowledge', "$t:$ser", 'approve');
        $conn->commit();
        orgchart_json_response(['message' => 'Correction approved and applied!']);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['message' => $e->getMessage()], 500);
    }
}

if ($action === 'deny_correction') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $t = (string)($data['type'] ?? '');
    $ser = (string)($data['serial'] ?? '');
    $d = $conn->prepare("DELETE FROM knowledge_corrections WHERE type=? AND serial=? AND status='Pending' LIMIT 1");
    $d->bind_param('ss', $t, $ser);
    $d->execute();
    $d->close();
    orgchart_audit($conn, $uid, $uname, 'knowledge', "$t:$ser", 'deny');
    orgchart_json_response(['message' => 'Correction denied and removed!']);
}

if ($action === 'approve_addition') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $t = (string)($data['type'] ?? '');
    $baseType = preg_replace('/_add$/', '', $t);
    $f = (string)($data['first'] ?? '');
    $s = (string)($data['second'] ?? '');
    $cat = trim((string)($data['category'] ?? ''));
    if (!in_array($baseType, ['abbr', 'un_abbr', 'glossary'], true)) {
        orgchart_json_response(['success' => false, 'message' => 'Invalid type'], 400);
    }
    $conn->begin_transaction();
    try {
        $maxRes = $conn->prepare('SELECT COALESCE(MAX(serial), 0) + 1 AS next_ser FROM knowledge_items WHERE type = ?');
        $maxRes->bind_param('s', $baseType);
        $maxRes->execute();
        $nextSer = (int)($maxRes->get_result()->fetch_assoc()['next_ser'] ?? 1);
        $maxRes->close();

        $ins = $conn->prepare('INSERT INTO knowledge_items (type, serial, term, definition, category, is_starred) VALUES (?,?,?,?,?,0)');
        $ins->bind_param('sisss', $baseType, $nextSer, $f, $s, $cat);
        $ins->execute();
        $ins->close();

        $addType = $baseType . '_add';
        $d = $conn->prepare("DELETE FROM knowledge_corrections WHERE (type=? OR type=?) AND serial='ADD' AND first_val=? AND second_val=? AND status='Pending' LIMIT 1");
        $d->bind_param('ssss', $addType, $baseType, $f, $s);
        $d->execute();
        $d->close();

        orgchart_bump_version($conn, $baseType);
        orgchart_audit($conn, $uid, $uname, 'knowledge', "$baseType:$nextSer", 'approve');
        $conn->commit();
        orgchart_json_response(['message' => 'Addition approved and added!', 'serial' => $nextSer]);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['message' => $e->getMessage()], 500);
    }
}

if ($action === 'deny_addition') {
    if (!$uid || $urole !== 'admin') orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    $t = (string)($data['type'] ?? '');
    $baseType = preg_replace('/_add$/', '', $t);
    $addType = $baseType . '_add';
    $f = (string)($data['first'] ?? '');
    $s = (string)($data['second'] ?? '');
    $d = $conn->prepare("DELETE FROM knowledge_corrections WHERE (type=? OR type=?) AND serial='ADD' AND first_val=? AND second_val=? AND status='Pending' LIMIT 1");
    $d->bind_param('ssss', $addType, $baseType, $f, $s);
    $d->execute();
    $d->close();
    orgchart_audit($conn, $uid, $uname, 'knowledge', "$baseType:ADD", 'deny');
    orgchart_json_response(['message' => 'Addition denied and removed!']);
}

// 7. Legacy Full-Array Fallback (for any caller sending the full personnel array)
if (!isset($data['action']) && is_array($data) && isset($data[0]) && is_array($data[0])) {
    if (!$uid || !isAuthorizedToSave($conn, $data)) {
        orgchart_json_response(['success' => false, 'message' => 'Forbidden'], 403);
    }
    $conn->begin_transaction();
    try {
        $anyRmk = false;
        $keptArmyNos = [];
        foreach ($data as $idx => $row) {
            $resInfo = upsertPersonnelRow($conn, $row, $idx + 1, $uid);
            $keptArmyNos[] = $resInfo['army_no'];
            if ($resInfo['rmk_changed']) $anyRmk = true;
        }
        // If admin sent full dataset, remove deleted rows not in payload
        if ($urole === 'admin' && !empty($keptArmyNos)) {
            $placeholders = implode(',', array_fill(0, count($keptArmyNos), '?'));
            $types = str_repeat('s', count($keptArmyNos));
            $delStmt = $conn->prepare("DELETE FROM personnel WHERE army_no NOT IN ($placeholders)");
            $delStmt->bind_param($types, ...$keptArmyNos);
            $delStmt->execute();
            $delStmt->close();
        }
        orgchart_bump_version($conn, 'personnel');
        if ($anyRmk) orgchart_bump_version($conn, 'remarks_meta');
        orgchart_audit($conn, $uid, $uname, 'personnel', 'full_sync', 'update', ['count' => count($data)]);
        $conn->commit();
        orgchart_json_response(['success' => true, 'message' => 'Data saved successfully!']);
    } catch (Throwable $e) {
        $conn->rollback();
        orgchart_json_response(['success' => false, 'message' => $e->getMessage()], 500);
    }
}

orgchart_json_response(['success' => false, 'message' => 'Unknown action or invalid payload.'], 400);
