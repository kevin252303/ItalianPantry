<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST']);
posRequireAuth();
$pdo = posGetDb();
posRequirePermission($pdo, ['kitchen', 'billing', 'orders']);
$outletId = posGetActiveOutletId($pdo);

if ($method === 'GET') {
    $st = $pdo->prepare(
        "SELECT k.*, o.order_number, o.status AS order_status
         FROM pos_kots k
         JOIN pos_orders o ON o.id = k.order_id
         WHERE k.outlet_id = ?
           AND (k.status IN ('pending', 'preparing', 'ready')
               OR (k.status = 'served' AND k.updated_at >= DATE_SUB(NOW(), INTERVAL 60 MINUTE)))
         ORDER BY FIELD(k.status, 'pending', 'preparing', 'ready', 'served'), k.created_at ASC"
    );
    $st->execute([$outletId]);
    $kots = $st->fetchAll();

    $itemStmt = $pdo->prepare('SELECT id, order_item_id, item_name, qty, item_note FROM pos_kot_items WHERE kot_id = ? ORDER BY id ASC');
    foreach ($kots as &$k) {
        $k['id'] = (int)$k['id'];
        $k['order_id'] = (int)$k['order_id'];
        $k['kot_number'] = (int)$k['kot_number'];
        $k['is_delta'] = (int)$k['is_delta'];
        $k['elapsed_minutes'] = max(0, (int)floor((time() - strtotime($k['created_at'])) / 60));
        $itemStmt->execute([$k['id']]);
        $items = $itemStmt->fetchAll();
        foreach ($items as &$it) {
            $it['id'] = (int)$it['id'];
            $it['qty'] = (int)$it['qty'];
        }
        unset($it);
        $k['items'] = $items;
    }
    unset($k);

    $activeOutlet = posGetActiveOutlet($pdo);
    posJsonResponse([
        'kots' => $kots,
        'outlet' => [
            'id' => $activeOutlet['id'],
            'name' => $activeOutlet['name'],
            'logo_url' => $activeOutlet['logo_url'] ?? '',
        ],
        'server_time' => date('Y-m-d H:i:s'),
    ]);
}

posRequireCsrf();
$body = posGetJsonInput();
$kotId = (int)($body['id'] ?? $body['kot_id'] ?? 0);
$newStatus = trim((string)($body['status'] ?? ''));

$allowedStatuses = ['pending', 'preparing', 'ready', 'served'];
if ($kotId <= 0 || !in_array($newStatus, $allowedStatuses, true)) {
    posJsonError('Valid KOT ID and status are required.');
}

$stmt = $pdo->prepare('UPDATE pos_kots SET status = ?, updated_at = NOW() WHERE id = ? AND outlet_id = ?');
$stmt->execute([$newStatus, $kotId, $outletId]);

posJsonResponse(['id' => $kotId, 'status' => $newStatus]);
