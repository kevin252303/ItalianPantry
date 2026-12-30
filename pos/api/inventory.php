<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST', 'PUT', 'DELETE']);
posRequireAuth();
$pdo = posGetDb();
posRequirePermission($pdo, ['stock', 'recipes']);
$outletId = posGetActiveOutletId($pdo);
$entity = $_GET['entity'] ?? 'stock';

function posFetchIngredients($pdo, $outletId) {
    $st = $pdo->prepare('SELECT * FROM pos_ingredients WHERE outlet_id = ? ORDER BY name ASC');
    $st->execute([(int)$outletId]);
    $rows = $st->fetchAll();
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['current_stock'] = (float)$r['current_stock'];
        $r['min_stock'] = (float)$r['min_stock'];
        $r['unit_cost'] = (float)$r['unit_cost'];
        if ($r['current_stock'] <= 0) {
            $r['stock_status'] = 'critical';
        } elseif ($r['current_stock'] <= $r['min_stock']) {
            $r['stock_status'] = 'low';
        } else {
            $r['stock_status'] = 'ok';
        }
    }
    return $rows;
}

function posFetchRecipes($pdo, $outletId) {
    $st = $pdo->prepare(
        'SELECT r.id, r.menu_item_id, r.ingredient_id, r.qty_per_serving,
                m.name AS menu_item_name, m.price AS menu_price,
                i.name AS ingredient_name, i.unit, i.unit_cost
         FROM pos_recipes r
         JOIN pos_menu_items m ON m.id = r.menu_item_id
         JOIN pos_ingredients i ON i.id = r.ingredient_id
         WHERE r.outlet_id = ?
         ORDER BY m.name ASC, i.name ASC'
    );
    $st->execute([(int)$outletId]);
    $rows = $st->fetchAll();
    $grouped = [];
    foreach ($rows as $row) {
        $mid = (int)$row['menu_item_id'];
        if (!isset($grouped[$mid])) {
            $grouped[$mid] = [
                'menu_item_id' => $mid,
                'menu_item_name' => $row['menu_item_name'],
                'menu_price' => (float)$row['menu_price'],
                'total_cost' => 0.0,
                'ingredients' => [],
            ];
        }
        $qty = (float)$row['qty_per_serving'];
        $cost = round($qty * (float)$row['unit_cost'], 2);
        $grouped[$mid]['total_cost'] = round($grouped[$mid]['total_cost'] + $cost, 2);
        $grouped[$mid]['ingredients'][] = [
            'id' => (int)$row['id'],
            'ingredient_id' => (int)$row['ingredient_id'],
            'ingredient_name' => $row['ingredient_name'],
            'unit' => $row['unit'],
            'qty_per_serving' => $qty,
            'line_cost' => $cost,
        ];
    }
    return array_values($grouped);
}

if ($method === 'GET') {
    $mSt = $pdo->prepare(
        'SELECT sm.*, i.name AS ingredient_name, i.unit
         FROM pos_stock_movements sm
         JOIN pos_ingredients i ON i.id = sm.ingredient_id
         WHERE sm.outlet_id = ?
         ORDER BY sm.created_at DESC LIMIT 40'
    );
    $mSt->execute([$outletId]);
    $movements = $mSt->fetchAll();
    posJsonResponse([
        'ingredients' => posFetchIngredients($pdo, $outletId),
        'movements' => $movements,
        'recipes' => posFetchRecipes($pdo, $outletId),
    ]);
}

posRequireCsrf();
$body = posGetJsonInput();
$action = $_GET['action'] ?? '';

if ($entity === 'stock') {
    if ($action === 'move' && $method === 'POST') {
        $ingId = (int)($body['ingredient_id'] ?? 0);
        $type = $body['change_type'] ?? 'purchase';
        $qty = abs((float)($body['qty'] ?? 0));
        $unitCost = isset($body['unit_cost']) ? max(0.0, (float)$body['unit_cost']) : null;
        $note = trim((string)($body['note'] ?? ''));

        if ($ingId <= 0 || $qty <= 0 || !in_array($type, ['purchase', 'waste', 'adjustment'], true)) {
            posJsonError('Valid ingredient, movement type, and positive qty required.');
        }

        $delta = ($type === 'waste') ? -$qty : (($type === 'adjustment' && !empty($body['subtract'])) ? -$qty : $qty);
        $pdo->beginTransaction();
        try {
            $pdo->prepare('UPDATE pos_ingredients SET current_stock = GREATEST(0, current_stock + ?)' . ($unitCost !== null && $type === 'purchase' ? ', unit_cost = ' . round($unitCost, 2) : '') . ' WHERE id = ? AND outlet_id = ?')
                ->execute([$delta, $ingId, $outletId]);
            $pdo->prepare('INSERT INTO pos_stock_movements (outlet_id, ingredient_id, change_type, qty_delta, unit_cost, note) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$outletId, $ingId, $type, $delta, $unitCost ?? 0, substr($note, 0, 255)]);
            $pdo->commit();
        } catch (Exception $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            posJsonError('Stock update failed.', 500);
        }
        posJsonResponse(['ingredients' => posFetchIngredients($pdo, $outletId)]);
    }

    if ($method === 'POST') {
        $name = trim((string)($body['name'] ?? ''));
        $unit = trim((string)($body['unit'] ?? 'g'));
        $stock = max(0.0, (float)($body['current_stock'] ?? 0));
        $minStock = max(0.0, (float)($body['min_stock'] ?? 0));
        $cost = max(0.0, (float)($body['unit_cost'] ?? 0));
        if ($name === '') posJsonError('Ingredient name is required.');
        try {
            $pdo->prepare('INSERT INTO pos_ingredients (outlet_id, name, unit, current_stock, min_stock, unit_cost) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$outletId, substr($name, 0, 120), substr($unit, 0, 16), $stock, $minStock, $cost]);
        } catch (PDOException $e) {
            posJsonError('Ingredient already exists.', 409);
        }
        posJsonResponse(['ingredients' => posFetchIngredients($pdo, $outletId)], 201);
    }

    if ($method === 'PUT') {
        $id = (int)($body['id'] ?? 0);
        $name = trim((string)($body['name'] ?? ''));
        $unit = trim((string)($body['unit'] ?? 'g'));
        $minStock = max(0.0, (float)($body['min_stock'] ?? 0));
        $cost = max(0.0, (float)($body['unit_cost'] ?? 0));
        if ($id <= 0 || $name === '') posJsonError('Valid ingredient ID and name required.');
        $pdo->prepare('UPDATE pos_ingredients SET name = ?, unit = ?, min_stock = ?, unit_cost = ? WHERE id = ? AND outlet_id = ?')
            ->execute([substr($name, 0, 120), substr($unit, 0, 16), $minStock, $cost, $id, $outletId]);
        posJsonResponse(['ingredients' => posFetchIngredients($pdo, $outletId)]);
    }

    if ($method === 'DELETE') {
        $id = (int)($_GET['id'] ?? $body['id'] ?? 0);
        $pdo->prepare('DELETE FROM pos_ingredients WHERE id = ? AND outlet_id = ?')->execute([$id, $outletId]);
        posJsonResponse(['ingredients' => posFetchIngredients($pdo, $outletId)]);
    }
}

if ($entity === 'recipe') {
    if ($method === 'POST') {
        $menuId = (int)($body['menu_item_id'] ?? 0);
        $ingId = (int)($body['ingredient_id'] ?? 0);
        $qty = max(0.001, (float)($body['qty_per_serving'] ?? 0));
        if ($menuId <= 0 || $ingId <= 0) posJsonError('Select both menu item and ingredient.');
        $pdo->prepare(
            'INSERT INTO pos_recipes (outlet_id, menu_item_id, ingredient_id, qty_per_serving)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE qty_per_serving = VALUES(qty_per_serving)'
        )->execute([$outletId, $menuId, $ingId, $qty]);
        posJsonResponse(['recipes' => posFetchRecipes($pdo, $outletId)], 201);
    }

    if ($method === 'DELETE') {
        $id = (int)($_GET['id'] ?? $body['id'] ?? 0);
        $pdo->prepare('DELETE FROM pos_recipes WHERE id = ? AND outlet_id = ?')->execute([$id, $outletId]);
        posJsonResponse(['recipes' => posFetchRecipes($pdo, $outletId)]);
    }
}

posJsonError('Unknown inventory action.', 400);
