<?php
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/calculations.php';

$method = posRequireMethod(['GET', 'POST']);
$action = $_GET['action'] ?? '';
$pdo = posGetDb();

// ---------------------------------------------------------------------------
// PUBLIC GUEST ENDPOINT: GET ?action=menu&table=T1
// ---------------------------------------------------------------------------
if ($method === 'GET' && $action === 'menu') {
    $outletSlug = trim((string)($_GET['outlet'] ?? ''));
    $outlet = posResolveOutletBySlug($pdo, $outletSlug);
    if (!$outlet) {
        posJsonError('No active outlet found.', 404);
    }
    $oid = $outlet['id'];

    $tableCode = strtoupper(trim((string)($_GET['table'] ?? '')));
    $table = null;
    if ($tableCode !== '') {
        $tStmt = $pdo->prepare('SELECT id, code, name, zone, capacity FROM pos_tables WHERE outlet_id = ? AND UPPER(code) = ? AND is_active = 1 LIMIT 1');
        $tStmt->execute([$oid, $tableCode]);
        $table = $tStmt->fetch() ?: null;
    }

    $catSt = $pdo->prepare('SELECT id, name, sort_order FROM pos_categories WHERE outlet_id = ? AND is_active = 1 ORDER BY sort_order ASC, name ASC');
    $catSt->execute([$oid]);
    $cats = $catSt->fetchAll();

    $itemSt = $pdo->prepare(
        'SELECT m.id, m.category_id, c.name AS category_name, m.name, m.description, m.image_url, m.price, m.gst_rate, m.is_veg
         FROM pos_menu_items m
         JOIN pos_categories c ON c.id = m.category_id
         WHERE m.outlet_id = ? AND m.is_available = 1 AND c.is_active = 1
         ORDER BY c.sort_order ASC, m.sort_order ASC, m.name ASC'
    );
    $itemSt->execute([$oid]);
    $items = $itemSt->fetchAll();

    foreach ($items as &$it) {
        $it['id'] = (int)$it['id'];
        $it['category_id'] = (int)$it['category_id'];
        $it['price'] = (float)$it['price'];
        $it['gst_rate'] = (float)$it['gst_rate'];
        $it['is_veg'] = (int)$it['is_veg'];
    }
    unset($it);

    foreach ($cats as &$c) {
        $c['id'] = (int)$c['id'];
    }
    unset($c);

    $settings = posGetAllSettings($pdo, $oid);
    posJsonResponse([
        'company_name' => 'The Food Canvas',
        'outlet' => [
            'id' => $outlet['id'],
            'slug' => $outlet['slug'],
            'name' => $outlet['name'],
            'logo_url' => $outlet['logo_url'] ?? '',
            'tagline' => $outlet['tagline'] ?? '',
        ],
        'store_name' => $outlet['name'] ?: $settings['store_name'],
        'tax_inclusive' => (int)$settings['tax_inclusive'],
        'default_gst_rate' => (float)$settings['default_gst_rate'],
        'table' => $table,
        'categories' => $cats,
        'items' => $items,
    ]);
}

// ---------------------------------------------------------------------------
// PUBLIC GUEST ENDPOINT: POST ?action=submit
// ---------------------------------------------------------------------------
if ($method === 'POST' && $action === 'submit') {
    $body = posGetJsonInput();
    $tableCode = strtoupper(trim((string)($body['table_code'] ?? '')));
    $customerName = trim((string)($body['customer_name'] ?? ''));
    $customerPhone = trim((string)($body['customer_phone'] ?? ''));
    $notes = trim((string)($body['notes'] ?? ''));
    $rawItems = $body['items'] ?? [];

    if ($tableCode === '') {
        posJsonError('Valid table code is required. Please scan the QR code on your table.');
    }
    if (!is_array($rawItems) || empty($rawItems)) {
        posJsonError('Please add at least one item before placing your order.');
    }

    $outletSlug = trim((string)($body['outlet_slug'] ?? $_GET['outlet'] ?? ''));
    $outlet = posResolveOutletBySlug($pdo, $outletSlug);
    if (!$outlet) {
        posJsonError('Outlet not found.', 404);
    }
    $oid = $outlet['id'];

    $tStmt = $pdo->prepare('SELECT id, code, name FROM pos_tables WHERE outlet_id = ? AND UPPER(code) = ? AND is_active = 1 LIMIT 1');
    $tStmt->execute([$oid, $tableCode]);
    $table = $tStmt->fetch();
    if (!$table) {
        posJsonError('Table "' . $tableCode . '" was not found or is inactive.', 404);
    }

    $menuStmt = $pdo->prepare('SELECT id, name, price, gst_rate, is_veg, is_available FROM pos_menu_items WHERE id = ? AND outlet_id = ? LIMIT 1');
    $cleanItems = [];
    foreach ($rawItems as $raw) {
        $menuId = (int)($raw['menu_item_id'] ?? 0);
        $qty = max(1, min(30, (int)($raw['qty'] ?? 1)));
        $note = trim((string)($raw['item_note'] ?? ''));
        if ($menuId <= 0) {
            continue;
        }
        $menuStmt->execute([$menuId, $oid]);
        $m = $menuStmt->fetch();
        if (!$m || !(int)$m['is_available']) {
            continue;
        }
        $cleanItems[] = [
            'menu_item_id' => (int)$m['id'],
            'item_name' => $m['name'],
            'unit_price' => (float)$m['price'],
            'gst_rate' => (float)$m['gst_rate'],
            'is_veg' => (int)$m['is_veg'],
            'qty' => $qty,
            'item_note' => substr($note, 0, 200),
        ];
    }

    if (empty($cleanItems)) {
        posJsonError('Selected items are currently unavailable.');
    }

    $pdo->beginTransaction();
    try {
        $ins = $pdo->prepare(
            'INSERT INTO pos_qr_requests (outlet_id, table_id, table_code, customer_name, customer_phone, notes, status)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        $ins->execute([
            $oid,
            (int)$table['id'],
            $table['code'],
            substr($customerName, 0, 120),
            substr($customerPhone, 0, 30),
            substr($notes, 0, 300),
            'pending',
        ]);
        $reqId = (int)$pdo->lastInsertId();

        $insItem = $pdo->prepare(
            'INSERT INTO pos_qr_request_items (qr_request_id, menu_item_id, item_name, unit_price, gst_rate, is_veg, qty, item_note)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        foreach ($cleanItems as $ci) {
            $insItem->execute([
                $reqId,
                $ci['menu_item_id'],
                $ci['item_name'],
                $ci['unit_price'],
                $ci['gst_rate'],
                $ci['is_veg'],
                $ci['qty'],
                $ci['item_note'],
            ]);
        }

        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        posJsonError('Could not submit order request.', 500);
    }

    posJsonResponse([
        'request_id' => $reqId,
        'table_code' => $table['code'],
        'item_count' => count($cleanItems),
        'message' => 'Your order request has been sent to our staff!',
    ], 201);
}

// ---------------------------------------------------------------------------
// AUTHENTICATED STAFF ENDPOINTS
// ---------------------------------------------------------------------------
posRequireAuth();
$outletId = posGetActiveOutletId($pdo);

if ($method === 'GET') {
    $rQ = $pdo->prepare(
        "SELECT r.*, t.name AS table_name, t.zone AS table_zone
         FROM pos_qr_requests r
         LEFT JOIN pos_tables t ON t.id = r.table_id
         WHERE r.outlet_id = ? AND r.status = 'pending'
         ORDER BY r.created_at ASC"
    );
    $rQ->execute([$outletId]);
    $rows = $rQ->fetchAll();

    $itemStmt = $pdo->prepare('SELECT * FROM pos_qr_request_items WHERE qr_request_id = ? ORDER BY id ASC');
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['table_id'] = (int)$r['table_id'];
        $r['elapsed_minutes'] = max(0, (int)floor((time() - strtotime($r['created_at'])) / 60));
        $itemStmt->execute([$r['id']]);
        $items = $itemStmt->fetchAll();
        $estTotal = 0.0;
        foreach ($items as &$it) {
            $it['id'] = (int)$it['id'];
            $it['menu_item_id'] = $it['menu_item_id'] !== null ? (int)$it['menu_item_id'] : null;
            $it['unit_price'] = (float)$it['unit_price'];
            $it['gst_rate'] = (float)$it['gst_rate'];
            $it['qty'] = (int)$it['qty'];
            $estTotal += $it['unit_price'] * $it['qty'];
        }
        unset($it);
        $r['items'] = $items;
        $r['estimated_subtotal'] = round($estTotal, 2);
    }
    unset($r);

    posJsonResponse([
        'pending_count' => count($rows),
        'requests' => $rows,
    ]);
}

posRequireCsrf();
$body = posGetJsonInput();
$requestId = (int)($body['id'] ?? $body['request_id'] ?? 0);
if ($requestId <= 0) {
    posJsonError('Valid QR request ID is required.');
}

if ($action === 'reject') {
    $upd = $pdo->prepare("UPDATE pos_qr_requests SET status = 'rejected' WHERE id = ? AND outlet_id = ? AND status = 'pending'");
    $upd->execute([$requestId, $outletId]);
    posJsonResponse(['id' => $requestId, 'status' => 'rejected']);
}

if ($action === 'approve') {
    $pdo->beginTransaction();
    try {
        $rStmt = $pdo->prepare('SELECT * FROM pos_qr_requests WHERE id = ? AND outlet_id = ? FOR UPDATE');
        $rStmt->execute([$requestId, $outletId]);
        $reqRow = $rStmt->fetch();
        if (!$reqRow || $reqRow['status'] !== 'pending') {
            $pdo->rollBack();
            posJsonError('QR request not found or already processed.', 409);
        }

        $riStmt = $pdo->prepare('SELECT * FROM pos_qr_request_items WHERE qr_request_id = ? ORDER BY id ASC');
        $riStmt->execute([$requestId]);
        $qrItems = $riStmt->fetchAll();
        if (empty($qrItems)) {
            $pdo->rollBack();
            posJsonError('QR request has no items.', 400);
        }

        $tableId = (int)$reqRow['table_id'];
        $tableCode = $reqRow['table_code'];
        $taxInclusive = posGetSetting($pdo, 'tax_inclusive', '0') === '1';

        // Check if table already has an open order
        $openStmt = $pdo->prepare("SELECT * FROM pos_orders WHERE table_id = ? AND status = 'open' LIMIT 1 FOR UPDATE");
        $openStmt->execute([$tableId]);
        $openOrder = $openStmt->fetch();

        $isDelta = false;
        if ($openOrder) {
            $orderId = (int)$openOrder['id'];
            $isDelta = true;
            $taxInclusive = ((int)$openOrder['tax_inclusive']) === 1;

            $insItem = $pdo->prepare(
                'INSERT INTO pos_order_items (order_id, menu_item_id, item_name, unit_price, gst_rate, is_veg, qty, item_note, kot_sent_qty, line_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
            );
            foreach ($qrItems as $qi) {
                $lineTotal = round((float)$qi['unit_price'] * (int)$qi['qty'], 2);
                $insItem->execute([
                    $orderId,
                    $qi['menu_item_id'],
                    $qi['item_name'],
                    (float)$qi['unit_price'],
                    (float)$qi['gst_rate'],
                    (int)$qi['is_veg'],
                    (int)$qi['qty'],
                    $qi['item_note'],
                    $lineTotal,
                ]);
            }

            // Recalculate totals across all items on the order
            $allItemsStmt = $pdo->prepare('SELECT * FROM pos_order_items WHERE order_id = ? ORDER BY id ASC');
            $allItemsStmt->execute([$orderId]);
            $totals = posCalculateOrderTotals($allItemsStmt->fetchAll(), $openOrder['discount_type'], (float)$openOrder['discount_value'], $taxInclusive);

            $mergedNote = trim(($openOrder['notes'] ? $openOrder['notes'] . ' | ' : '') . ($reqRow['notes'] ? 'QR: ' . $reqRow['notes'] : ''));
            $updOrd = $pdo->prepare(
                'UPDATE pos_orders SET subtotal = ?, discount_amount = ?, taxable_amount = ?, cgst_amount = ?, sgst_amount = ?, round_off = ?, grand_total = ?, notes = ?, customer_name = COALESCE(NULLIF(customer_name, \'\'), ?), customer_phone = COALESCE(NULLIF(customer_phone, \'\'), ?) WHERE id = ?'
            );
            $updOrd->execute([
                $totals['subtotal'], $totals['discount_amount'], $totals['taxable_amount'],
                $totals['cgst_amount'], $totals['sgst_amount'], $totals['round_off'], $totals['grand_total'],
                $mergedNote, $reqRow['customer_name'] ?? '', $reqRow['customer_phone'] ?? '', $orderId,
            ]);
        } else {
            $todayYmd = date('Ymd');
            $ordSeq = posNextCounter($pdo, 'ORD-' . $todayYmd, $outletId);
            $orderNumber = 'ORD-' . $todayYmd . '-' . str_pad((string)$ordSeq, 3, '0', STR_PAD_LEFT);
            $totals = posCalculateOrderTotals($qrItems, 'none', 0, $taxInclusive);

            $insOrd = $pdo->prepare(
                'INSERT INTO pos_orders (outlet_id, order_number, order_type, table_id, customer_name, customer_phone, notes, status, subtotal, discount_type, discount_value, discount_amount, taxable_amount, cgst_amount, sgst_amount, round_off, grand_total, tax_inclusive)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $insOrd->execute([
                $outletId, $orderNumber, 'dine_in', $tableId,
                $reqRow['customer_name'] ?? '', $reqRow['customer_phone'] ?? '',
                $reqRow['notes'] ? 'QR: ' . $reqRow['notes'] : 'QR Order',
                'open', $totals['subtotal'], 'none', 0, 0,
                $totals['taxable_amount'], $totals['cgst_amount'], $totals['sgst_amount'],
                $totals['round_off'], $totals['grand_total'], $totals['tax_inclusive'],
            ]);
            $orderId = (int)$pdo->lastInsertId();

            $insItem = $pdo->prepare(
                'INSERT INTO pos_order_items (order_id, menu_item_id, item_name, unit_price, gst_rate, is_veg, qty, item_note, kot_sent_qty, line_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
            );
            foreach ($totals['items'] as $it) {
                $insItem->execute([
                    $orderId, $it['menu_item_id'], $it['item_name'],
                    $it['unit_price'], $it['gst_rate'], (int)$it['is_veg'],
                    $it['qty'], $it['item_note'] ?? '', $it['line_total'],
                ]);
            }
        }

        // Emit KOT for the unsent QR items
        $today = date('Y-m-d');
        $kotNumber = posNextCounter($pdo, 'KOT-' . $today, $outletId);
        $insKot = $pdo->prepare(
            'INSERT INTO pos_kots (outlet_id, order_id, kot_number, kot_date, order_type, table_label, customer_label, order_note, is_delta, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $insKot->execute([
            $outletId, $orderId, $kotNumber, $today, 'dine_in', $tableCode,
            $reqRow['customer_name'] ?? '', $reqRow['notes'] ?? '',
            $isDelta ? 1 : 0, 'pending',
        ]);
        $kotId = (int)$pdo->lastInsertId();

        $unsentStmt = $pdo->prepare('SELECT * FROM pos_order_items WHERE order_id = ? AND qty > kot_sent_qty ORDER BY id ASC');
        $unsentStmt->execute([$orderId]);
        $insKotItem = $pdo->prepare('INSERT INTO pos_kot_items (kot_id, order_item_id, item_name, qty, item_note) VALUES (?, ?, ?, ?, ?)');
        $updSent = $pdo->prepare('UPDATE pos_order_items SET kot_sent_qty = ? WHERE id = ?');
        foreach ($unsentStmt->fetchAll() as $ui) {
            $diff = (int)$ui['qty'] - (int)$ui['kot_sent_qty'];
            if ($diff > 0) {
                $insKotItem->execute([$kotId, (int)$ui['id'], $ui['item_name'], $diff, $ui['item_note']]);
                $updSent->execute([(int)$ui['qty'], (int)$ui['id']]);
            }
        }

        $updQr = $pdo->prepare("UPDATE pos_qr_requests SET status = 'approved', approved_order_id = ? WHERE id = ?");
        $updQr->execute([$orderId, $requestId]);

        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        posJsonError('Failed to approve QR order: ' . $e->getMessage(), 500);
    }

    posJsonResponse([
        'id' => $requestId,
        'status' => 'approved',
        'order_id' => $orderId,
        'kot_number' => $kotNumber,
        'is_delta' => $isDelta,
    ]);
}

posJsonError('Unknown QR order action.', 400);
