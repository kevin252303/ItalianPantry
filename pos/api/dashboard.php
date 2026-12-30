<?php
require_once dirname(__DIR__) . '/includes/db.php';

posRequireMethod(['GET']);
posRequireAuth();
$pdo = posGetDb();
posRequirePermission($pdo, ['dashboard']);
$outletId = posGetActiveOutletId($pdo);

$today = date('Y-m-d');
$date = (isset($_GET['date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['date'])) ? $_GET['date'] : $today;
$fromTs = $date . ' 00:00:00';
$toTs = $date . ' 23:59:59';

// ---------------------------------------------------------------------------
// 1. Live Floor Status (real-time table occupancy & states)
// ---------------------------------------------------------------------------
$tablesSql = "SELECT
                t.id,
                t.code,
                o.id AS order_id,
                o.is_held,
                o.bill_printed,
                (SELECT COUNT(*) FROM pos_kots k WHERE k.order_id = o.id AND k.status <> 'void') AS active_kot_count,
                (SELECT COUNT(*) FROM pos_kots k WHERE k.order_id = o.id AND k.status <> 'void' AND k.status <> 'served') AS unserved_kot_count,
                (SELECT COUNT(*) FROM pos_order_items oi WHERE oi.order_id = o.id AND oi.qty > oi.kot_sent_qty) AS unsent_item_count
              FROM pos_tables t
              LEFT JOIN pos_orders o ON o.table_id = t.id AND o.status = 'open' AND o.outlet_id = t.outlet_id
              WHERE t.is_active = 1 AND t.outlet_id = ?";
$tStmt = $pdo->prepare($tablesSql);
$tStmt->execute([$outletId]);
$tableRows = $tStmt->fetchAll();

$totalTables = count($tableRows);
$occupied = 0;
$billRequested = 0;
$expectingVacant = 0;
$holdTableCount = 0;

foreach ($tableRows as $tr) {
    if ($tr['order_id']) {
        $occupied++;
        if ((int)$tr['bill_printed'] === 1) {
            $billRequested++;
        }
        if ((int)$tr['is_held'] === 1) {
            $holdTableCount++;
        }
        // Expecting vacant: all items sent and all non-void KOTs marked served
        if ((int)$tr['active_kot_count'] > 0 && (int)$tr['unserved_kot_count'] === 0 && (int)$tr['unsent_item_count'] === 0) {
            $expectingVacant++;
        }
    }
}

$available = max(0, $totalTables - $occupied);
$occupancyRate = $totalTables > 0 ? (int)round(($occupied / $totalTables) * 100) : 0;

// ---------------------------------------------------------------------------
// 2. Settled Metrics for Selected Date
// ---------------------------------------------------------------------------
$settledStmt = $pdo->prepare(
    "SELECT id, order_type, subtotal, discount_amount, taxable_amount, cgst_amount, sgst_amount, grand_total
     FROM pos_orders
     WHERE outlet_id = ? AND status = 'settled' AND settled_at BETWEEN ? AND ?"
);
$settledStmt->execute([$outletId, $fromTs, $toTs]);
$settledRows = $settledStmt->fetchAll();

$totalRevenue = 0.0;
$totalOrders = count($settledRows);
$totalDiscount = 0.0;
$totalTax = 0.0;
$complimentaryCount = 0;
$complimentaryWaived = 0.0;

$typeStats = [
    'dine_in' => ['amount' => 0.0, 'count' => 0],
    'takeaway' => ['amount' => 0.0, 'count' => 0],
    'delivery' => ['amount' => 0.0, 'count' => 0],
];

foreach ($settledRows as $sr) {
    $gt = (float)$sr['grand_total'];
    $sub = (float)$sr['subtotal'];
    $disc = (float)$sr['discount_amount'];
    $tax = (float)$sr['cgst_amount'] + (float)$sr['sgst_amount'];

    $totalRevenue += $gt;
    $totalDiscount += $disc;
    $totalTax += $tax;

    $ot = $sr['order_type'];
    if (isset($typeStats[$ot])) {
        $typeStats[$ot]['amount'] += $gt;
        $typeStats[$ot]['count']++;
    }

    if ($gt <= 0.001 && $sub > 0) {
        $complimentaryCount++;
        $complimentaryWaived += $sub;
    }
}

// Cancelled / Voided orders for selected date
$voidStmt = $pdo->prepare(
    "SELECT COUNT(*) AS cnt, COALESCE(SUM(grand_total), 0) AS amt
     FROM pos_orders
     WHERE outlet_id = ? AND status = 'void' AND created_at BETWEEN ? AND ?"
);
$voidStmt->execute([$outletId, $fromTs, $toTs]);
$voidRow = $voidStmt->fetch();

// Due orders (all currently open/unsettled orders for active outlet)
$dueStmt = $pdo->prepare(
    "SELECT COUNT(*) AS cnt, COALESCE(SUM(grand_total), 0) AS amt
     FROM pos_orders
     WHERE outlet_id = ? AND status = 'open'"
);
$dueStmt->execute([$outletId]);
$dueRow = $dueStmt->fetch();

// ---------------------------------------------------------------------------
// 3. Audit Alerts: Modified Orders & Cancelled KOTs
// ---------------------------------------------------------------------------
$modStmt = $pdo->prepare(
    "SELECT o.id, o.order_number, o.invoice_number, o.order_type, t.code AS table_code,
            o.grand_total, o.bill_printed_at, o.updated_at, o.status
     FROM pos_orders o
     LEFT JOIN pos_tables t ON t.id = o.table_id
     WHERE o.outlet_id = ?
       AND o.bill_printed = 1
       AND o.bill_printed_at IS NOT NULL
       AND o.updated_at > DATE_ADD(o.bill_printed_at, INTERVAL 2 SECOND)
       AND o.created_at BETWEEN ? AND ?
     ORDER BY o.updated_at DESC
     LIMIT 50"
);
$modStmt->execute([$outletId, $fromTs, $toTs]);
$modifiedOrders = $modStmt->fetchAll();
foreach ($modifiedOrders as &$mo) {
    $mo['id'] = (int)$mo['id'];
    $mo['grand_total'] = (float)$mo['grand_total'];
}
unset($mo);

$ckStmt = $pdo->prepare(
    "SELECT k.id, k.kot_number, k.table_label, k.order_type, k.created_at, k.updated_at,
            o.order_number, o.void_reason
     FROM pos_kots k
     JOIN pos_orders o ON o.id = k.order_id
     WHERE k.outlet_id = ? AND k.status = 'void' AND k.created_at BETWEEN ? AND ?
     ORDER BY k.updated_at DESC
     LIMIT 50"
);
$ckStmt->execute([$outletId, $fromTs, $toTs]);
$cancelledKots = $ckStmt->fetchAll();
foreach ($cancelledKots as &$ck) {
    $ck['id'] = (int)$ck['id'];
    $ck['kot_number'] = (int)$ck['kot_number'];
}
unset($ck);

// ---------------------------------------------------------------------------
// 4. Top Selling Items for Selected Date
// ---------------------------------------------------------------------------
$topStmt = $pdo->prepare(
    "SELECT oi.item_name, SUM(oi.qty) AS total_qty, SUM(oi.line_total) AS total_revenue
     FROM pos_order_items oi
     JOIN pos_orders o ON o.id = oi.order_id
     WHERE o.outlet_id = ? AND o.status = 'settled' AND o.settled_at BETWEEN ? AND ?
     GROUP BY oi.item_name
     ORDER BY total_qty DESC, total_revenue DESC
     LIMIT 10"
);
$topStmt->execute([$outletId, $fromTs, $toTs]);
$topItems = [];
foreach ($topStmt->fetchAll() as $ti) {
    $topItems[] = [
        'item_name' => $ti['item_name'],
        'total_qty' => (int)$ti['total_qty'],
        'total_revenue' => round((float)$ti['total_revenue'], 2),
    ];
}

posJsonResponse([
    'date' => $date,
    'updated_at' => date('Y-m-d H:i:s'),
    'floor' => [
        'total_tables' => $totalTables,
        'available' => $available,
        'occupied' => $occupied,
        'bill_requested' => $billRequested,
        'expecting_vacant' => $expectingVacant,
        'occupancy_rate' => $occupancyRate,
        'hold_count' => $holdTableCount,
        'reserved_count' => 0,
    ],
    'metrics' => [
        'total_revenue' => round($totalRevenue, 2),
        'total_orders' => $totalOrders,
        'dine_in_amount' => round($typeStats['dine_in']['amount'], 2),
        'dine_in_count' => $typeStats['dine_in']['count'],
        'pickup_amount' => round($typeStats['takeaway']['amount'], 2),
        'pickup_count' => $typeStats['takeaway']['count'],
        'delivery_amount' => round($typeStats['delivery']['amount'], 2),
        'delivery_count' => $typeStats['delivery']['count'],
        'total_discount' => round($totalDiscount, 2),
        'complimentary_count' => $complimentaryCount,
        'complimentary_waived' => round($complimentaryWaived, 2),
        'cancelled_count' => (int)$voidRow['cnt'],
        'cancelled_amount' => round((float)$voidRow['amt'], 2),
        'due_count' => (int)$dueRow['cnt'],
        'due_amount' => round((float)$dueRow['amt'], 2),
        'total_tax' => round($totalTax, 2),
    ],
    'alerts' => [
        'modified_count' => count($modifiedOrders),
        'modified_orders' => $modifiedOrders,
        'cancelled_kot_count' => count($cancelledKots),
        'cancelled_kots' => $cancelledKots,
    ],
    'top_items' => $topItems,
]);
