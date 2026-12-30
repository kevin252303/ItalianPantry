<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST']);
posRequireAuth();
$pdo = posGetDb();
posRequirePermission($pdo, ['loyalty']);
$outletId = posGetActiveOutletId($pdo);

function posCalcTier($spend) {
    if ($spend >= 20000) return 'Platinum';
    if ($spend >= 7500) return 'Gold';
    if ($spend >= 2000) return 'Silver';
    return 'Bronze';
}

if ($method === 'GET') {
    $q = trim((string)($_GET['q'] ?? ''));
    if ($q !== '') {
        $like = '%' . $q . '%';
        $stmt = $pdo->prepare('SELECT * FROM pos_customers WHERE outlet_id = ? AND (name LIKE ? OR phone LIKE ?) ORDER BY total_spend DESC LIMIT 100');
        $stmt->execute([$outletId, $like, $like]);
        $customers = $stmt->fetchAll();
    } else {
        $stmt = $pdo->prepare('SELECT * FROM pos_customers WHERE outlet_id = ? ORDER BY total_spend DESC, last_visit DESC LIMIT 100');
        $stmt->execute([$outletId]);
        $customers = $stmt->fetchAll();
    }
    foreach ($customers as &$c) {
        $c['id'] = (int)$c['id'];
        $c['total_visits'] = (int)$c['total_visits'];
        $c['total_spend'] = (float)$c['total_spend'];
        $c['points_balance'] = (int)$c['points_balance'];
    }
    unset($c);

    $txnSt = $pdo->prepare(
        'SELECT t.*, c.name AS customer_name, c.phone AS customer_phone
         FROM pos_loyalty_txns t
         JOIN pos_customers c ON c.id = t.customer_id
         WHERE t.outlet_id = ?
         ORDER BY t.created_at DESC LIMIT 30'
    );
    $txnSt->execute([$outletId]);
    $txns = $txnSt->fetchAll();

    $settings = posGetAllSettings($pdo);
    posJsonResponse([
        'customers' => $customers,
        'transactions' => $txns,
        'config' => [
            'loyalty_enabled' => $settings['loyalty_enabled'] ?? '1',
            'loyalty_points_per_100' => (float)($settings['loyalty_points_per_100'] ?? 5),
            'loyalty_point_value' => (float)($settings['loyalty_point_value'] ?? 1),
        ],
    ]);
}

posRequireCsrf();
$action = $_GET['action'] ?? '';
$body = posGetJsonInput();

if ($action === 'adjust') {
    $custId = (int)($body['customer_id'] ?? 0);
    $points = (int)($body['points'] ?? 0);
    $note = trim((string)($body['note'] ?? 'Manual adjustment'));
    if ($custId <= 0 || $points === 0) posJsonError('Valid customer and non-zero points required.');

    $pdo->beginTransaction();
    try {
        $pdo->prepare('UPDATE pos_customers SET points_balance = GREATEST(0, points_balance + ?) WHERE id = ? AND outlet_id = ?')->execute([$points, $custId, $outletId]);
        $pdo->prepare('INSERT INTO pos_loyalty_txns (outlet_id, customer_id, txn_type, points, note) VALUES (?, ?, ?, ?, ?)')->execute([$outletId, $custId, 'adjust', $points, substr($note, 0, 255)]);
        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        posJsonError('Points adjustment failed.', 500);
    }
    posJsonResponse(['updated' => true]);
}

posJsonError('Unknown loyalty action.', 400);
