<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST', 'PUT', 'DELETE']);
posRequireAuth();
$pdo = posGetDb();
$outletId = posGetActiveOutletId($pdo);

function posFetchTablesWithStatus($pdo, $outletId) {
    $sql = "SELECT
                t.id,
                t.code,
                t.name,
                t.zone,
                t.capacity,
                t.is_active,
                t.sort_order,
                o.id AS order_id,
                o.order_number,
                o.grand_total,
                o.is_held,
                o.bill_printed,
                o.created_at AS order_created_at,
                (SELECT COALESCE(SUM(oi.qty), 0) FROM pos_order_items oi WHERE oi.order_id = o.id) AS item_count,
                (SELECT COUNT(*) FROM pos_kots k WHERE k.order_id = o.id AND k.status <> 'void') AS kot_count
            FROM pos_tables t
            LEFT JOIN pos_orders o ON o.table_id = t.id AND o.status = 'open' AND o.outlet_id = t.outlet_id
            WHERE t.is_active = 1 AND t.outlet_id = ?
            ORDER BY t.zone ASC, t.sort_order ASC, t.code ASC";
    $stmt = $pdo->prepare($sql);
    $stmt->execute([(int)$outletId]);
    $rows = $stmt->fetchAll();
    $tables = [];
    foreach ($rows as $row) {
        $elapsed = 0;
        if (!empty($row['order_created_at'])) {
            $elapsed = max(0, (int)floor((time() - strtotime($row['order_created_at'])) / 60));
        }
        $tableState = 'free';
        if ($row['order_id']) {
            if ((int)$row['bill_printed'] === 1) {
                $tableState = 'printed';
            } elseif ((int)$row['kot_count'] > 0) {
                $tableState = 'kot';
            } else {
                $tableState = 'running';
            }
        }
        $tables[] = [
            'id' => (int)$row['id'],
            'code' => $row['code'],
            'name' => $row['name'],
            'zone' => $row['zone'] ?: 'Main Hall',
            'capacity' => (int)$row['capacity'],
            'sort_order' => (int)$row['sort_order'],
            'status' => $row['order_id'] ? 'occupied' : 'free',
            'table_state' => $tableState,
            'is_held' => (int)($row['is_held'] ?? 0),
            'bill_printed' => (int)($row['bill_printed'] ?? 0),
            'kot_count' => (int)($row['kot_count'] ?? 0),
            'order_id' => $row['order_id'] ? (int)$row['order_id'] : null,
            'order_number' => $row['order_number'] ?: null,
            'grand_total' => $row['grand_total'] !== null ? (float)$row['grand_total'] : 0.0,
            'item_count' => (int)$row['item_count'],
            'elapsed_minutes' => $elapsed,
        ];
    }
    return $tables;
}

if ($method === 'GET') {
    posJsonResponse(posFetchTablesWithStatus($pdo, $outletId));
}

posRequireCsrf();
$body = posGetJsonInput();

if ($method === 'POST') {
    $code = strtoupper(trim((string)($body['code'] ?? '')));
    $name = trim((string)($body['name'] ?? ''));
    $zone = trim((string)($body['zone'] ?? 'AC Hall'));
    $capacity = max(1, min(30, (int)($body['capacity'] ?? 4)));
    $sortOrder = (int)($body['sort_order'] ?? 50);

    if ($code === '') {
        posJsonError('Table code is required (e.g. T11).');
    }
    if ($name === '') {
        $name = 'Table ' . $code;
    }
    if ($zone === '') {
        $zone = 'Main Hall';
    }

    try {
        $stmt = $pdo->prepare('INSERT INTO pos_tables (outlet_id, code, name, zone, capacity, is_active, sort_order) VALUES (?, ?, ?, ?, ?, 1, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), zone = VALUES(zone), capacity = VALUES(capacity), is_active = 1');
        $stmt->execute([$outletId, substr($code, 0, 20), substr($name, 0, 60), substr($zone, 0, 60), $capacity, $sortOrder]);
    } catch (PDOException $e) {
        posJsonError('Could not add table.', 409);
    }
    posJsonResponse(posFetchTablesWithStatus($pdo, $outletId), 201);
}

if ($method === 'PUT') {
    $id = (int)($body['id'] ?? 0);
    $code = strtoupper(trim((string)($body['code'] ?? '')));
    $name = trim((string)($body['name'] ?? ''));
    $zone = trim((string)($body['zone'] ?? 'AC Hall'));
    $capacity = max(1, min(30, (int)($body['capacity'] ?? 4)));
    $sortOrder = (int)($body['sort_order'] ?? 0);

    if ($id <= 0 || $code === '') {
        posJsonError('Valid table ID and code are required.');
    }
    if ($zone === '') {
        $zone = 'Main Hall';
    }
    $stmt = $pdo->prepare('UPDATE pos_tables SET code = ?, name = ?, zone = ?, capacity = ?, sort_order = ? WHERE id = ? AND outlet_id = ?');
    $stmt->execute([substr($code, 0, 20), substr($name ?: ('Table ' . $code), 0, 60), substr($zone, 0, 60), $capacity, $sortOrder, $id, $outletId]);
    posJsonResponse(posFetchTablesWithStatus($pdo, $outletId));
}

if ($method === 'DELETE') {
    $id = (int)($_GET['id'] ?? $body['id'] ?? 0);
    if ($id <= 0) {
        posJsonError('Invalid table ID.');
    }
    $openCount = $pdo->prepare("SELECT COUNT(*) FROM pos_orders WHERE outlet_id = ? AND table_id = ? AND status = 'open'");
    $openCount->execute([$outletId, $id]);
    if ((int)$openCount->fetchColumn() > 0) {
        posJsonError('Cannot remove a table with an open order. Settle or void the order first.', 409);
    }
    $stmt = $pdo->prepare('UPDATE pos_tables SET is_active = 0 WHERE id = ? AND outlet_id = ?');
    $stmt->execute([$id, $outletId]);
    posJsonResponse(posFetchTablesWithStatus($pdo, $outletId));
}
