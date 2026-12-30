<?php
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/calculations.php';

$method = posRequireMethod(['GET', 'POST', 'PUT']);
posRequireAuth();
$pdo = posGetDb();
$outletId = posGetActiveOutletId($pdo);

function posFetchFullOrder($pdo, $orderId) {
    $stmt = $pdo->prepare(
        'SELECT o.*, t.code AS table_code, t.name AS table_name
         FROM pos_orders o
         LEFT JOIN pos_tables t ON t.id = o.table_id
         WHERE o.id = ? LIMIT 1'
    );
    $stmt->execute([(int)$orderId]);
    $order = $stmt->fetch();
    if (!$order) {
        return null;
    }

    $order['id'] = (int)$order['id'];
    $order['table_id'] = $order['table_id'] !== null ? (int)$order['table_id'] : null;
    foreach (['subtotal', 'discount_value', 'discount_amount', 'taxable_amount', 'cgst_amount', 'sgst_amount', 'round_off', 'grand_total'] as $numField) {
        $order[$numField] = (float)$order[$numField];
    }
    $order['tax_inclusive'] = (int)$order['tax_inclusive'];
    $order['is_held'] = (int)($order['is_held'] ?? 0);
    $order['bill_printed'] = (int)($order['bill_printed'] ?? 0);

    $itemStmt = $pdo->prepare('SELECT * FROM pos_order_items WHERE order_id = ? ORDER BY id ASC');
    $itemStmt->execute([$order['id']]);
    $items = $itemStmt->fetchAll();
    foreach ($items as &$it) {
        $it['id'] = (int)$it['id'];
        $it['order_id'] = (int)$it['order_id'];
        $it['menu_item_id'] = $it['menu_item_id'] !== null ? (int)$it['menu_item_id'] : null;
        $it['unit_price'] = (float)$it['unit_price'];
        $it['gst_rate'] = (float)$it['gst_rate'];
        $it['is_veg'] = (int)$it['is_veg'];
        $it['qty'] = (int)$it['qty'];
        $it['kot_sent_qty'] = (int)$it['kot_sent_qty'];
        $it['line_total'] = (float)$it['line_total'];
    }
    unset($it);
    $order['items'] = $items;

    $payStmt = $pdo->prepare('SELECT * FROM pos_payments WHERE order_id = ? ORDER BY id ASC');
    $payStmt->execute([$order['id']]);
    $payments = $payStmt->fetchAll();
    foreach ($payments as &$p) {
        $p['id'] = (int)$p['id'];
        $p['amount'] = (float)$p['amount'];
        $p['tendered_amount'] = $p['tendered_amount'] !== null ? (float)$p['tendered_amount'] : null;
        $p['change_due'] = (float)$p['change_due'];
    }
    unset($p);
    $order['payments'] = $payments;

    $kotStmt = $pdo->prepare('SELECT * FROM pos_kots WHERE order_id = ? ORDER BY id DESC');
    $kotStmt->execute([$order['id']]);
    $kots = $kotStmt->fetchAll();
    $kotItemStmt = $pdo->prepare('SELECT * FROM pos_kot_items WHERE kot_id = ? ORDER BY id ASC');
    foreach ($kots as &$k) {
        $k['id'] = (int)$k['id'];
        $k['kot_number'] = (int)$k['kot_number'];
        $k['is_delta'] = (int)$k['is_delta'];
        $kotItemStmt->execute([$k['id']]);
        $k['items'] = $kotItemStmt->fetchAll();
    }
    unset($k);
    $order['kots'] = $kots;

    return $order;
}

function posResolveOrderItems($pdo, $rawItems, $defaultGst) {
    if (!is_array($rawItems) || empty($rawItems)) {
        posJsonError('Order must contain at least one item.');
    }

    $menuStmt = $pdo->prepare('SELECT id, name, price, gst_rate, is_veg FROM pos_menu_items WHERE id = ? LIMIT 1');
    $resolved = [];

    foreach ($rawItems as $raw) {
        $qty = max(1, (int)($raw['qty'] ?? 1));
        $menuId = isset($raw['menu_item_id']) && (int)$raw['menu_item_id'] > 0 ? (int)$raw['menu_item_id'] : null;
        $note = trim((string)($raw['item_note'] ?? ''));

        if ($menuId) {
            $menuStmt->execute([$menuId]);
            $menuRow = $menuStmt->fetch();
            if ($menuRow) {
                $resolved[] = [
                    'menu_item_id' => (int)$menuRow['id'],
                    'item_name' => $menuRow['name'],
                    'unit_price' => (float)$menuRow['price'],
                    'gst_rate' => (float)$menuRow['gst_rate'],
                    'is_veg' => (int)$menuRow['is_veg'],
                    'qty' => $qty,
                    'item_note' => $note,
                    'kot_sent_qty' => max(0, (int)($raw['kot_sent_qty'] ?? 0)),
                ];
                continue;
            }
        }

        // Fallback if custom or deleted item is retained from an existing order
        $name = trim((string)($raw['item_name'] ?? ''));
        if ($name === '') {
            continue;
        }
        $resolved[] = [
            'menu_item_id' => null,
            'item_name' => substr($name, 0, 140),
            'unit_price' => max(0.0, (float)($raw['unit_price'] ?? 0)),
            'gst_rate' => max(0.0, min(28.0, (float)($raw['gst_rate'] ?? $defaultGst))),
            'is_veg' => isset($raw['is_veg']) ? (!empty($raw['is_veg']) ? 1 : 0) : 1,
            'qty' => $qty,
            'item_note' => $note,
            'kot_sent_qty' => max(0, (int)($raw['kot_sent_qty'] ?? 0)),
        ];
    }

    if (empty($resolved)) {
        posJsonError('No valid items found in order.');
    }

    return $resolved;
}

function posCreateKotFromDelta($pdo, $orderId, $orderType, $tableLabel, $customerLabel, $orderNote, $isDelta) {
    $stmt = $pdo->prepare('SELECT * FROM pos_order_items WHERE order_id = ? ORDER BY id ASC');
    $stmt->execute([(int)$orderId]);
    $orderItems = $stmt->fetchAll();

    $deltaItems = [];
    foreach ($orderItems as $it) {
        $diff = (int)$it['qty'] - (int)$it['kot_sent_qty'];
        if ($diff > 0) {
            $deltaItems[] = [
                'order_item_id' => (int)$it['id'],
                'item_name' => $it['item_name'],
                'qty' => $diff,
                'item_note' => $it['item_note'],
                'new_sent_qty' => (int)$it['qty'],
            ];
        }
    }

    if (empty($deltaItems)) {
        return null;
    }

    $today = date('Y-m-d');
    $outletId = posGetActiveOutletId($pdo);
    $kotNumber = posNextCounter($pdo, 'KOT-' . $today, $outletId);

    $insertKot = $pdo->prepare(
        'INSERT INTO pos_kots (outlet_id, order_id, kot_number, kot_date, order_type, table_label, customer_label, order_note, is_delta, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $insertKot->execute([
        $outletId,
        (int)$orderId,
        $kotNumber,
        $today,
        $orderType,
        $tableLabel,
        $customerLabel,
        $orderNote,
        $isDelta ? 1 : 0,
        'pending',
    ]);
    $kotId = (int)$pdo->lastInsertId();

    $insertKotItem = $pdo->prepare('INSERT INTO pos_kot_items (kot_id, order_item_id, item_name, qty, item_note) VALUES (?, ?, ?, ?, ?)');
    $updateSent = $pdo->prepare('UPDATE pos_order_items SET kot_sent_qty = ? WHERE id = ?');

    foreach ($deltaItems as $di) {
        $insertKotItem->execute([$kotId, $di['order_item_id'], $di['item_name'], $di['qty'], $di['item_note']]);
        $updateSent->execute([$di['new_sent_qty'], $di['order_item_id']]);
    }

    return [
        'id' => $kotId,
        'kot_number' => $kotNumber,
        'kot_date' => $today,
        'order_type' => $orderType,
        'table_label' => $tableLabel,
        'customer_label' => $customerLabel,
        'order_note' => $orderNote,
        'is_delta' => $isDelta ? 1 : 0,
        'status' => 'pending',
        'created_at' => date('Y-m-d H:i:s'),
        'items' => array_map(function ($d) {
            return [
                'order_item_id' => $d['order_item_id'],
                'item_name' => $d['item_name'],
                'qty' => $d['qty'],
                'item_note' => $d['item_note'],
            ];
        }, $deltaItems),
    ];
}

// ---------------------------------------------------------------------------
// GET: Single order or list orders
// ---------------------------------------------------------------------------
if ($method === 'GET') {
    if (!empty($_GET['id'])) {
        $order = posFetchFullOrder($pdo, (int)$_GET['id']);
        if (!$order) {
            posJsonError('Order not found.', 404);
        }
        posJsonResponse($order);
    }

    $where = ['o.outlet_id = ?'];
    $params = [$outletId];

    if (!empty($_GET['status']) && in_array($_GET['status'], ['open', 'settled', 'void'], true)) {
        $where[] = 'o.status = ?';
        $params[] = $_GET['status'];
    }
    if (isset($_GET['held']) && $_GET['held'] === '1') {
        $where[] = "o.status = 'open' AND o.is_held = 1";
    }
    if (!empty($_GET['type']) && in_array($_GET['type'], ['dine_in', 'takeaway', 'delivery'], true)) {
        $where[] = 'o.order_type = ?';
        $params[] = $_GET['type'];
    }
    if (!empty($_GET['date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['date'])) {
        $where[] = 'DATE(o.created_at) = ?';
        $params[] = $_GET['date'];
    }
    if (!empty($_GET['q'])) {
        $q = '%' . trim($_GET['q']) . '%';
        $where[] = '(o.order_number LIKE ? OR o.invoice_number LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)';
        array_push($params, $q, $q, $q, $q);
    }

    $sql = 'SELECT o.*, t.code AS table_code, t.name AS table_name,
                   (SELECT COALESCE(SUM(oi.qty), 0) FROM pos_order_items oi WHERE oi.order_id = o.id) AS item_count,
                   (SELECT GROUP_CONCAT(DISTINCT p.method ORDER BY p.method SEPARATOR \',\') FROM pos_payments p WHERE p.order_id = o.id) AS payment_methods
            FROM pos_orders o
            LEFT JOIN pos_tables t ON t.id = o.table_id';
    if (!empty($where)) {
        $sql .= ' WHERE ' . implode(' AND ', $where);
    }
    $sql .= ' ORDER BY o.created_at DESC LIMIT 200';

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();

    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['table_id'] = $r['table_id'] !== null ? (int)$r['table_id'] : null;
        $r['grand_total'] = (float)$r['grand_total'];
        $r['subtotal'] = (float)$r['subtotal'];
        $r['cgst_amount'] = (float)$r['cgst_amount'];
        $r['sgst_amount'] = (float)$r['sgst_amount'];
        $r['discount_amount'] = (float)$r['discount_amount'];
        $r['item_count'] = (int)$r['item_count'];
        $r['is_held'] = (int)($r['is_held'] ?? 0);
        $r['bill_printed'] = (int)($r['bill_printed'] ?? 0);
    }
    unset($r);

    posJsonResponse($rows);
}

posRequireCsrf();
$action = $_GET['action'] ?? '';
$body = posGetJsonInput();

// ---------------------------------------------------------------------------
// POST ?action=void : Cancel an order with reason
// ---------------------------------------------------------------------------
if ($method === 'POST' && $action === 'void') {
    $orderId = (int)($body['order_id'] ?? $body['id'] ?? 0);
    $reason = trim((string)($body['void_reason'] ?? ''));
    if ($orderId <= 0 || $reason === '') {
        posJsonError('Order ID and void reason are required.');
    }

    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare('SELECT status FROM pos_orders WHERE id = ? AND outlet_id = ? FOR UPDATE');
        $stmt->execute([$orderId, $outletId]);
        $status = $stmt->fetchColumn();
        if (!$status) {
            $pdo->rollBack();
            posJsonError('Order not found.', 404);
        }
        if ($status === 'void') {
            $pdo->rollBack();
            posJsonError('Order is already voided.');
        }

        $upd = $pdo->prepare("UPDATE pos_orders SET status = 'void', void_reason = ? WHERE id = ?");
        $upd->execute([substr($reason, 0, 255), $orderId]);

        $updKots = $pdo->prepare("UPDATE pos_kots SET status = 'void' WHERE order_id = ? AND status IN ('pending','preparing')");
        $updKots->execute([$orderId]);

        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        posJsonError('Failed to void order.', 500);
    }

    posJsonResponse(posFetchFullOrder($pdo, $orderId));
}

// ---------------------------------------------------------------------------
// POST: Create new order
// ---------------------------------------------------------------------------
if ($method === 'POST') {
    $orderType = in_array($body['order_type'] ?? '', ['dine_in', 'takeaway', 'delivery'], true)
        ? $body['order_type']
        : 'dine_in';
    $tableId = ($orderType === 'dine_in' && !empty($body['table_id'])) ? (int)$body['table_id'] : null;
    $customerName = trim((string)($body['customer_name'] ?? ''));
    $customerPhone = trim((string)($body['customer_phone'] ?? ''));
    $customerAddress = trim((string)($body['customer_address'] ?? ''));
    $notes = trim((string)($body['notes'] ?? ''));
    $discountType = $body['discount_type'] ?? 'none';
    $discountValue = (float)($body['discount_value'] ?? 0);
    $sendKot = !empty($body['send_kot']);

        $defaultGst = (float)posGetSetting($pdo, 'default_gst_rate', '5.00', $outletId);
        $taxInclusive = posGetSetting($pdo, 'tax_inclusive', '0', $outletId) === '1';

    $items = posResolveOrderItems($pdo, $body['items'] ?? [], $defaultGst);
    $totals = posCalculateOrderTotals($items, $discountType, $discountValue, $taxInclusive);

    $pdo->beginTransaction();
    try {
        $tableLabel = strtoupper(str_replace('_', '-', $orderType));
        if ($orderType === 'dine_in' && $tableId) {
            // Check if table already has an open order
            $existingStmt = $pdo->prepare("SELECT id FROM pos_orders WHERE outlet_id = ? AND table_id = ? AND status = 'open' LIMIT 1 FOR UPDATE");
            $existingStmt->execute([$outletId, $tableId]);
            if ($existingStmt->fetchColumn()) {
                $pdo->rollBack();
                posJsonError('Selected table already has an open order. Load it from Tables first.', 409);
            }
            $tStmt = $pdo->prepare('SELECT code FROM pos_tables WHERE id = ? AND outlet_id = ? LIMIT 1');
            $tStmt->execute([$tableId, $outletId]);
            $code = $tStmt->fetchColumn();
            if ($code) {
                $tableLabel = $code;
            }
        }

        $today = date('Ymd');
        $ordSeq = posNextCounter($pdo, 'ORD-' . $today, $outletId);
        $orderNumber = 'ORD-' . $today . '-' . str_pad((string)$ordSeq, 3, '0', STR_PAD_LEFT);

        $insertOrder = $pdo->prepare(
            'INSERT INTO pos_orders (
                outlet_id, order_number, order_type, table_id, customer_name, customer_phone, customer_address,
                notes, status, subtotal, discount_type, discount_value, discount_amount,
                taxable_amount, cgst_amount, sgst_amount, round_off, grand_total, tax_inclusive
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $insertOrder->execute([
            $outletId,
            $orderNumber,
            $orderType,
            $tableId,
            substr($customerName, 0, 120),
            substr($customerPhone, 0, 30),
            $customerAddress,
            $notes,
            'open',
            $totals['subtotal'],
            $totals['discount_type'],
            $totals['discount_value'],
            $totals['discount_amount'],
            $totals['taxable_amount'],
            $totals['cgst_amount'],
            $totals['sgst_amount'],
            $totals['round_off'],
            $totals['grand_total'],
            $totals['tax_inclusive'],
        ]);
        $orderId = (int)$pdo->lastInsertId();

        $insertItem = $pdo->prepare(
            'INSERT INTO pos_order_items (
                order_id, menu_item_id, item_name, unit_price, gst_rate, is_veg, qty, item_note, kot_sent_qty, line_total
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
        );
        foreach ($totals['items'] as $it) {
            $insertItem->execute([
                $orderId,
                $it['menu_item_id'],
                $it['item_name'],
                $it['unit_price'],
                $it['gst_rate'],
                $it['is_veg'],
                $it['qty'],
                $it['item_note'],
                $it['line_total'],
            ]);
        }

        $createdKot = null;
        if ($sendKot) {
            $createdKot = posCreateKotFromDelta($pdo, $orderId, $orderType, $tableLabel, $customerName, $notes, false);
        }

        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        posJsonError('Failed to save order: ' . $e->getMessage(), 500);
    }

    posJsonResponse([
        'order' => posFetchFullOrder($pdo, $orderId),
        'kot' => $createdKot,
    ], 201);
}

// ---------------------------------------------------------------------------
// PUT ?action=mark_printed : Mark bill as printed (for table "Printed" state)
// ---------------------------------------------------------------------------
if ($method === 'PUT' && $action === 'mark_printed') {
    $orderId = (int)($body['order_id'] ?? $body['id'] ?? 0);
    if ($orderId <= 0) {
        posJsonError('Order ID is required.');
    }
    $upd = $pdo->prepare("UPDATE pos_orders SET bill_printed = 1, bill_printed_at = NOW() WHERE id = ? AND status = 'open'");
    $upd->execute([$orderId]);
    posJsonResponse(posFetchFullOrder($pdo, $orderId));
}

// ---------------------------------------------------------------------------
// PUT ?action=toggle_hold : Hold or unhold an open order
// ---------------------------------------------------------------------------
if ($method === 'PUT' && $action === 'toggle_hold') {
    $orderId = (int)($body['order_id'] ?? $body['id'] ?? 0);
    if ($orderId <= 0) {
        posJsonError('Order ID is required.');
    }
    $isHeld = !empty($body['is_held']) ? 1 : 0;
    $upd = $pdo->prepare("UPDATE pos_orders SET is_held = ? WHERE id = ? AND status = 'open'");
    $upd->execute([$isHeld, $orderId]);
    posJsonResponse(posFetchFullOrder($pdo, $orderId));
}

// ---------------------------------------------------------------------------
// PUT: Update existing open order (optionally emit delta KOT)
// ---------------------------------------------------------------------------
if ($method === 'PUT') {
    $orderId = (int)($body['id'] ?? $body['order_id'] ?? 0);
    if ($orderId <= 0) {
        posJsonError('Order ID is required.');
    }

    $sendKot = ($action === 'send_kot') || !empty($body['send_kot']);
    $defaultGst = (float)posGetSetting($pdo, 'default_gst_rate', '5.00');

    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare('SELECT * FROM pos_orders WHERE id = ? AND outlet_id = ? FOR UPDATE');
        $stmt->execute([$orderId, $outletId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            $pdo->rollBack();
            posJsonError('Order not found.', 404);
        }
        if ($existing['status'] !== 'open') {
            $pdo->rollBack();
            posJsonError('Only open orders can be modified.', 409);
        }

        $orderType = in_array($body['order_type'] ?? '', ['dine_in', 'takeaway', 'delivery'], true)
            ? $body['order_type']
            : $existing['order_type'];
        $tableId = ($orderType === 'dine_in' && !empty($body['table_id'])) ? (int)$body['table_id'] : null;
        $customerName = isset($body['customer_name']) ? trim((string)$body['customer_name']) : (string)$existing['customer_name'];
        $customerPhone = isset($body['customer_phone']) ? trim((string)$body['customer_phone']) : (string)$existing['customer_phone'];
        $customerAddress = isset($body['customer_address']) ? trim((string)$body['customer_address']) : (string)$existing['customer_address'];
        $notes = isset($body['notes']) ? trim((string)$body['notes']) : (string)$existing['notes'];
        $discountType = $body['discount_type'] ?? $existing['discount_type'];
        $discountValue = isset($body['discount_value']) ? (float)$body['discount_value'] : (float)$existing['discount_value'];
        $taxInclusive = ((int)$existing['tax_inclusive']) === 1;

        // Preserve kot_sent_qty for existing order items
        $oldSentMap = [];
        $oldStmt = $pdo->prepare('SELECT id, menu_item_id, item_name, kot_sent_qty FROM pos_order_items WHERE order_id = ?');
        $oldStmt->execute([$orderId]);
        $hadPreviousKot = false;
        foreach ($oldStmt->fetchAll() as $oldRow) {
            if ((int)$oldRow['kot_sent_qty'] > 0) {
                $hadPreviousKot = true;
            }
            $oldSentMap[(int)$oldRow['id']] = (int)$oldRow['kot_sent_qty'];
        }

        $incomingItems = $body['items'] ?? [];
        $items = posResolveOrderItems($pdo, $incomingItems, $defaultGst);

        // Attach preserved kot_sent_qty by item id when available
        foreach ($items as $idx => &$it) {
            $oldItemId = isset($incomingItems[$idx]['id']) ? (int)$incomingItems[$idx]['id'] : 0;
            if ($oldItemId > 0 && isset($oldSentMap[$oldItemId])) {
                $it['kot_sent_qty'] = min($oldSentMap[$oldItemId], $it['qty']);
            } elseif (isset($incomingItems[$idx]['kot_sent_qty'])) {
                $it['kot_sent_qty'] = min(max(0, (int)$incomingItems[$idx]['kot_sent_qty']), $it['qty']);
            }
        }
        unset($it);

        $totals = posCalculateOrderTotals($items, $discountType, $discountValue, $taxInclusive);

        $tableLabel = strtoupper(str_replace('_', '-', $orderType));
        if ($orderType === 'dine_in' && $tableId) {
            $tStmt = $pdo->prepare('SELECT code FROM pos_tables WHERE id = ? LIMIT 1');
            $tStmt->execute([$tableId]);
            $code = $tStmt->fetchColumn();
            if ($code) {
                $tableLabel = $code;
            }
        }

        $updOrder = $pdo->prepare(
            'UPDATE pos_orders SET
                order_type = ?, table_id = ?, customer_name = ?, customer_phone = ?, customer_address = ?,
                notes = ?, subtotal = ?, discount_type = ?, discount_value = ?, discount_amount = ?,
                taxable_amount = ?, cgst_amount = ?, sgst_amount = ?, round_off = ?, grand_total = ?
             WHERE id = ?'
        );
        $updOrder->execute([
            $orderType,
            $tableId,
            substr($customerName, 0, 120),
            substr($customerPhone, 0, 30),
            $customerAddress,
            $notes,
            $totals['subtotal'],
            $totals['discount_type'],
            $totals['discount_value'],
            $totals['discount_amount'],
            $totals['taxable_amount'],
            $totals['cgst_amount'],
            $totals['sgst_amount'],
            $totals['round_off'],
            $totals['grand_total'],
            $orderId,
        ]);

        // Replace items cleanly while keeping tracked kot_sent_qty
        $delItems = $pdo->prepare('DELETE FROM pos_order_items WHERE order_id = ?');
        $delItems->execute([$orderId]);

        $insItem = $pdo->prepare(
            'INSERT INTO pos_order_items (
                order_id, menu_item_id, item_name, unit_price, gst_rate, is_veg, qty, item_note, kot_sent_qty, line_total
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        foreach ($totals['items'] as $it) {
            $insItem->execute([
                $orderId,
                $it['menu_item_id'],
                $it['item_name'],
                $it['unit_price'],
                $it['gst_rate'],
                $it['is_veg'],
                $it['qty'],
                $it['item_note'],
                (int)($it['kot_sent_qty'] ?? 0),
                $it['line_total'],
            ]);
        }

        $createdKot = null;
        if ($sendKot) {
            $createdKot = posCreateKotFromDelta($pdo, $orderId, $orderType, $tableLabel, $customerName, $notes, $hadPreviousKot);
        }

        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        posJsonError('Failed to update order: ' . $e->getMessage(), 500);
    }

    posJsonResponse([
        'order' => posFetchFullOrder($pdo, $orderId),
        'kot' => $createdKot,
    ]);
}
