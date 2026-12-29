<?php
/**
 * database.php: Native MySQL JSON API for personnel and knowledge base datasets.
 * Replaces flat-file CSV streaming with indexed MySQL queries and FULLTEXT search.
 */
require_once __DIR__ . '/db.php';
orgchart_configure_errors();

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

orgchart_start_session();
$authedUserId = $_SESSION['user_id'] ?? null;
@session_write_close();

if (!$authedUserId) {
    orgchart_json_response(['success' => false, 'message' => 'Unauthorized'], 401);
}

$conn = orgchart_get_db();
if (!$conn) {
    orgchart_json_response(['success' => false, 'message' => 'Database connection failed'], 500);
}

$file = isset($_GET['file']) ? trim($_GET['file']) : 'database';
$q = isset($_GET['q']) ? trim($_GET['q']) : '';
$versions = orgchart_get_versions($conn);

if (in_array($file, ['abbr', 'un_abbr', 'glossary'], true)) {
    $rows = [];
    if ($q !== '') {
        $like = '%' . $q . '%';
        $stmt = $conn->prepare(
            "SELECT serial, term, definition, category, is_starred
             FROM knowledge_items
             WHERE type = ? AND (MATCH(term, definition) AGAINST(? IN BOOLEAN MODE) OR term LIKE ? OR definition LIKE ?)
             ORDER BY serial ASC"
        );
        $boolQ = preg_replace('/[^\p{L}\p{N}_]+/u', ' ', $q);
        $boolQ = trim($boolQ) !== '' ? implode('* ', preg_split('/\s+/', trim($boolQ))) . '*' : $q;
        $stmt->bind_param('ssss', $file, $boolQ, $like, $like);
    } else {
        $stmt = $conn->prepare(
            "SELECT serial, term, definition, category, is_starred
             FROM knowledge_items
             WHERE type = ?
             ORDER BY serial ASC"
        );
        $stmt->bind_param('s', $file);
    }

    if ($stmt && $stmt->execute()) {
        $res = $stmt->get_result();
        while ($r = $res->fetch_assoc()) {
            if ($file === 'glossary') {
                $rows[] = [
                    'Name' => $r['term'],
                    'Description' => $r['definition'],
                    'Serial' => (string)$r['serial'],
                    'star' => ((int)$r['is_starred'] === 1) ? '1' : '',
                ];
            } elseif ($file === 'un_abbr') {
                $rows[] = [
                    'abbr' => $r['term'],
                    'word' => $r['definition'],
                    'Serial' => (string)$r['serial'],
                    'star' => ((int)$r['is_starred'] === 1) ? '1' : '',
                ];
            } else {
                $rows[] = [
                    'abbr' => $r['term'],
                    'word' => $r['definition'],
                    'Serial' => (string)$r['serial'],
                    'star' => ((int)$r['is_starred'] === 1) ? '1' : '',
                    'Category' => $r['category'],
                ];
            }
        }
        $stmt->close();
    }

    orgchart_json_response([
        'success' => true,
        'file' => $file,
        'version' => $versions[$file] ?? 0,
        'data' => $rows,
    ]);
}

// Default: personnel dataset
$rows = [];
if ($q !== '') {
    $like = '%' . $q . '%';
    $stmt = $conn->prepare(
        "SELECT * FROM personnel
         WHERE MATCH(army_no, name, appt, posting, dist, course, cadre) AGAINST(? IN BOOLEAN MODE)
            OR army_no LIKE ? OR name LIKE ?
         ORDER BY ser ASC"
    );
    $boolQ = preg_replace('/[^\p{L}\p{N}_\-]+/u', ' ', $q);
    $boolQ = trim($boolQ) !== '' ? implode('* ', preg_split('/\s+/', trim($boolQ))) . '*' : $q;
    $stmt->bind_param('sss', $boolQ, $like, $like);
    $stmt->execute();
    $res = $stmt->get_result();
} else {
    $res = $conn->query("SELECT * FROM personnel ORDER BY ser ASC");
}

if ($res) {
    while ($r = $res->fetch_assoc()) {
        $rows[] = [
            'Ser' => (string)$r['ser'],
            'Army No' => $r['army_no'],
            'ID' => $r['army_no'],
            'Rank' => $r['rank'],
            'Name' => $r['name'],
            'Appt' => $r['appt'],
            'Unit Appt' => $r['unit_appt'],
            'Prev Unit' => $r['prev_unit'],
            'Arms' => $r['arms'],
            'Course/Batch' => $r['course_batch'],
            'Date of Birth' => $r['date_of_birth'],
            'Gender' => $r['gender'],
            'Joined Army' => $r['joined_army'],
            'Retd Dt' => $r['retd_dt'],
            'Dist' => $r['dist'],
            'House' => $r['house'],
            'Marital Status' => $r['marital_status'],
            'Children' => $r['children'],
            'Posting' => $r['posting'],
            'Qual' => $r['qual'] ?? '',
            'Course' => $r['course'] ?? '',
            'Cadre' => $r['cadre'] ?? '',
            'IPFT' => $r['ipft'],
            'RET' => $r['ret'],
            'Med' => $r['med'],
            'Passport No' => $r['passport_no'],
            'Med Cat' => $r['med_cat'],
            'Flt No' => $r['flt_no'],
            'Pers Mobile' => $r['pers_mobile'],
            'Family Mobile' => $r['family_mobile'],
            'Blood Gp' => $r['blood_gp'],
            'Specialist' => $r['specialist'] ?? '',
            'ManagerID' => $r['manager_id'],
            'Rmk' => $r['rmk'] ?? '',
            'Photo' => $r['photo'],
            'RelationType' => $r['relation_type'] ?: 'undercommand',
            'Email' => $r['email'],
            'Religion' => $r['religion'],
            'Punishment' => $r['punishment'] ?? '',
            'rmk_updated_at' => $r['rmk_updated_at'] !== null ? (int)$r['rmk_updated_at'] : null,
            'updated_at' => $r['updated_at'],
        ];
    }
    $res->free();
}

orgchart_json_response([
    'success' => true,
    'file' => 'database',
    'version' => $versions['personnel'] ?? 0,
    'data' => $rows,
]);
