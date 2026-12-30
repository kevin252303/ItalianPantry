<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['POST']);
posRequireAuth();
posRequireCsrf();
$pdo = posGetDb();
$outletId = posGetActiveOutletId($pdo);
$body = posGetJsonInput();

$orderId = (int)($body['order_id'] ?? 0);
$rawPayments = $body['payments'] ?? [];

if ($orderId <= 0) {
    posJsonError('Order ID is required.');
}
if (!is_array($rawPayments) || empty($rawPayments)) {
    posJsonError('At least one payment entry is required.');
}

$allowedMethods = ['cash', 'upi', 'card'];
$cleanPayments = [];
$totalApplied = 0.0;

foreach ($rawPayments as $p) {
    $m = strtolower(trim((string)($p['method'] ?? '')));
    if (!in_array($m, $allowedMethods, true)) {
        posJsonError('Invalid payment method: ' . $m);
    }
    $amount = round(max(0.0, (float)($p['amount'] ?? 0)), 2);
    if ($amount <= 0) {
        continue;
    }
    $tendered = isset($p['tendered_amount']) && $p['tendered_amount'] !== '' ? round((float)$p['tendered_amount'], 2) : null;
    $ref = trim((string)($p['reference_no'] ?? ''));

    $cleanPayments[] = [
        'method' => $m,
        'amount' => $amount,
        'tendered_amount' => $tendered,
        'reference_no' => substr($ref, 0, 100),
    ];
    $totalApplied += $amount;
}

if (empty($cleanPayments)) {
    posJsonError('Payment amount must be greater than zero.');
}

$totalApplied = round($totalApplied, 2);

$pdo->beginTransaction();
try {
    $stmt = $pdo->prepare('SELECT * FROM pos_orders WHERE id = ? AND outlet_id = ? FOR UPDATE');
    $stmt->execute([$orderId, $outletId]);
    $order = $stmt->fetch();

    if (!$order) {
        $pdo->rollBack();
        posJsonError('Order not found.', 404);
    }
    if ($order['status'] === 'settled') {
        $pdo->rollBack();
        posJsonError('Order is already settled.', 409);
    }
    if ($order['status'] === 'void') {
        $pdo->rollBack();
        posJsonError('Cannot settle a voided order.', 409);
    }

    // Ensure all items have been sent to kitchen and every active KOT is marked Served
    $unsentStmt = $pdo->prepare('SELECT COALESCE(SUM(qty - kot_sent_qty), 0) FROM pos_order_items WHERE order_id = ? AND qty > kot_sent_qty');
    $unsentStmt->execute([$orderId]);
    $unsentQty = (int)$unsentStmt->fetchColumn();
    if ($unsentQty > 0) {
        $pdo->rollBack();
        posJsonError(sprintf('Cannot settle bill yet: %d item(s) have not been sent to the kitchen. Click "Save & KOT" first.', $unsentQty), 409);
    }

    $kotCheckStmt = $pdo->prepare("SELECT kot_number, status FROM pos_kots WHERE order_id = ? AND status <> 'void' ORDER BY kot_number ASC");
    $kotCheckStmt->execute([$orderId]);
    $orderKots = $kotCheckStmt->fetchAll();
    if (empty($orderKots)) {
        $pdo->rollBack();
        posJsonError('Cannot settle bill yet: send the order to the kitchen (KOT) and mark it Served first.', 409);
    }

    $unserved = [];
    foreach ($orderKots as $ok) {
        if ($ok['status'] !== 'served') {
            $unserved[] = 'KOT #' . $ok['kot_number'] . ' (' . $ok['status'] . ')';
        }
    }
    if (!empty($unserved)) {
        $pdo->rollBack();
        posJsonError('Cannot settle bill until all food is served. Pending: ' . implode(', ', $unserved) . '.', 409);
    }

    $customerName = isset($body['customer_name']) ? trim((string)$body['customer_name']) : trim((string)($order['customer_name'] ?? ''));
    $customerPhone = isset($body['customer_phone']) ? trim((string)$body['customer_phone']) : trim((string)($order['customer_phone'] ?? ''));
    $phoneDigits = preg_replace('/\D/', '', $customerPhone);

    if ($customerName === '') {
        $pdo->rollBack();
        posJsonError('Customer name is required to settle the bill.', 400);
    }
    if (strlen($phoneDigits) < 10) {
        $pdo->rollBack();
        posJsonError('A valid customer phone number (at least 10 digits) is required to settle the bill.', 400);
    }

    $grandTotal = round((float)$order['grand_total'], 2);
    if ($totalApplied + 0.01 < $grandTotal) {
        $pdo->rollBack();
        posJsonError(sprintf('Payment total (₹%.2f) is less than grand total (₹%.2f).', $totalApplied, $grandTotal), 400);
    }

    // Generate atomic sequential GST invoice number per outlet & financial year
    $prefix = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', posGetSetting($pdo, 'invoice_prefix', 'TIP', $outletId)));
    if ($prefix === '') {
        $prefix = 'TIP';
    }
    $fy = posFinancialYearLabel();
    $series = 'INV-' . $prefix . '-' . $fy;
    $seq = posNextCounter($pdo, $series, $outletId);
    $invoiceNumber = $prefix . '/' . $fy . '/' . str_pad((string)$seq, 4, '0', STR_PAD_LEFT);

    $insertPay = $pdo->prepare(
        'INSERT INTO pos_payments (outlet_id, order_id, method, amount, tendered_amount, change_due, reference_no, paid_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())'
    );

    $remaining = $grandTotal;
    foreach ($cleanPayments as $p) {
        $applied = min($p['amount'], max(0.0, round($remaining, 2)));
        $change = 0.0;
        $tendered = $p['tendered_amount'];

        if ($p['method'] === 'cash') {
            $cashGiven = $tendered !== null ? $tendered : $p['amount'];
            $tendered = $cashGiven;
            if ($cashGiven > $applied) {
                $change = round($cashGiven - $applied, 2);
            }
        }

        $insertPay->execute([
            $outletId,
            $orderId,
            $p['method'],
            round($applied, 2),
            $tendered,
            $change,
            $p['reference_no'],
        ]);
        $remaining = round($remaining - $applied, 2);
    }

    $updOrder = $pdo->prepare("UPDATE pos_orders SET invoice_number = ?, customer_name = ?, customer_phone = ?, status = 'settled', settled_at = NOW() WHERE id = ?");
    $updOrder->execute([$invoiceNumber, substr($customerName, 0, 120), substr($customerPhone, 0, 30), $orderId]);

    // Auto-deduct ingredient stock from linked Recipes (if tables exist)
    try {
        $recItemsStmt = $pdo->prepare(
            'SELECT r.ingredient_id, SUM(r.qty_per_serving * oi.qty) AS deduct_qty
             FROM pos_order_items oi
             JOIN pos_recipes r ON r.menu_item_id = oi.menu_item_id
             WHERE oi.order_id = ?
             GROUP BY r.ingredient_id'
        );
        $recItemsStmt->execute([$orderId]);
        $deductRows = $recItemsStmt->fetchAll();
        if (!empty($deductRows)) {
            $updIng = $pdo->prepare('UPDATE pos_ingredients SET current_stock = GREATEST(0, current_stock - ?) WHERE id = ? AND outlet_id = ?');
            $insMove = $pdo->prepare('INSERT INTO pos_stock_movements (outlet_id, ingredient_id, change_type, qty_delta, unit_cost, note) VALUES (?, ?, ?, ?, 0, ?)');
            foreach ($deductRows as $dr) {
                $dq = round((float)$dr['deduct_qty'], 3);
                if ($dq > 0) {
                    $updIng->execute([$dq, (int)$dr['ingredient_id'], $outletId]);
                    $insMove->execute([$outletId, (int)$dr['ingredient_id'], 'order_deduct', -$dq, 'Invoice ' . $invoiceNumber]);
                }
            }
        }
    } catch (Exception $ignoreStock) { /* v3 tables not yet migrated */ }

    // Auto-upsert Customer CRM & award Loyalty Points (if enabled)
    try {
        $normPhone = strlen($phoneDigits) >= 10 ? substr($phoneDigits, -10) : $phoneDigits;
        $cStmt = $pdo->prepare('SELECT id, total_spend, points_balance FROM pos_customers WHERE outlet_id = ? AND phone = ? LIMIT 1');
        $cStmt->execute([$outletId, $normPhone]);
        $cust = $cStmt->fetch();
        $loyaltyEnabled = posGetSetting($pdo, 'loyalty_enabled', '1', $outletId) === '1';
        $ptsPer100 = max(0.0, (float)posGetSetting($pdo, 'loyalty_points_per_100', '5', $outletId));
        $earnedPts = $loyaltyEnabled ? (int)floor(($grandTotal / 100.0) * $ptsPer100) : 0;

        if ($cust) {
            $newSpend = round((float)$cust['total_spend'] + $grandTotal, 2);
            $newTier = $newSpend >= 20000 ? 'Platinum' : ($newSpend >= 7500 ? 'Gold' : ($newSpend >= 2000 ? 'Silver' : 'Bronze'));
            $pdo->prepare('UPDATE pos_customers SET name = ?, total_visits = total_visits + 1, total_spend = ?, points_balance = points_balance + ?, tier = ?, last_visit = NOW() WHERE id = ? AND outlet_id = ?')
                ->execute([substr($customerName, 0, 120), $newSpend, $earnedPts, $newTier, (int)$cust['id'], $outletId]);
            $custId = (int)$cust['id'];
        } else {
            $newTier = $grandTotal >= 20000 ? 'Platinum' : ($grandTotal >= 7500 ? 'Gold' : ($grandTotal >= 2000 ? 'Silver' : 'Bronze'));
            $pdo->prepare('INSERT INTO pos_customers (outlet_id, phone, name, total_visits, total_spend, points_balance, tier, last_visit) VALUES (?, ?, ?, 1, ?, ?, ?, NOW())')
                ->execute([$outletId, $normPhone, substr($customerName, 0, 120), $grandTotal, $earnedPts, $newTier]);
            $custId = (int)$pdo->lastInsertId();
        }
        if ($earnedPts > 0) {
            $pdo->prepare('INSERT INTO pos_loyalty_txns (outlet_id, customer_id, order_id, txn_type, points, note) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$outletId, $custId, $orderId, 'earn', $earnedPts, 'Invoice ' . $invoiceNumber]);
        }
    } catch (Exception $ignoreLoyalty) { /* v3 tables not yet migrated */ }

    $pdo->commit();
} catch (Exception $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    posJsonError('Failed to settle order: ' . $e->getMessage(), 500);
}

// Re-fetch complete invoice payload
$orderStmt = $pdo->prepare(
    'SELECT o.*, t.code AS table_code, t.name AS table_name
     FROM pos_orders o
     LEFT JOIN pos_tables t ON t.id = o.table_id
     WHERE o.id = ? LIMIT 1'
);
$orderStmt->execute([$orderId]);
$settled = $orderStmt->fetch();
$settled['id'] = (int)$settled['id'];
foreach (['subtotal', 'discount_value', 'discount_amount', 'taxable_amount', 'cgst_amount', 'sgst_amount', 'round_off', 'grand_total'] as $f) {
    $settled[$f] = (float)$settled[$f];
}
$settled['tax_inclusive'] = (int)$settled['tax_inclusive'];

$itemsStmt = $pdo->prepare('SELECT * FROM pos_order_items WHERE order_id = ? ORDER BY id ASC');
$itemsStmt->execute([$orderId]);
$settled['items'] = $itemsStmt->fetchAll();

$payStmt = $pdo->prepare('SELECT * FROM pos_payments WHERE order_id = ? ORDER BY id ASC');
$payStmt->execute([$orderId]);
$settled['payments'] = $payStmt->fetchAll();

posJsonResponse([
    'invoice_number' => $settled['invoice_number'],
    'order' => $settled,
]);
