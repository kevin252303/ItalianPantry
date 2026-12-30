<?php
require_once dirname(__DIR__) . '/includes/db.php';

posRequireMethod(['GET']);
posRequireAuth();
$pdo = posGetDb();

$today = date('Y-m-d');
$from = (isset($_GET['from']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['from'])) ? $_GET['from'] : $today;
$to = (isset($_GET['to']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['to'])) ? $_GET['to'] : $from;

$fromTs = $from . ' 00:00:00';
$toTs = $to . ' 23:59:59';

$format = strtolower(trim($_GET['format'] ?? 'json'));

if ($format === 'csv') {
    $stmt = $pdo->prepare(
        "SELECT
            o.invoice_number,
            o.order_number,
            o.settled_at,
            o.created_at,
            o.order_type,
            t.code AS table_code,
            o.customer_name,
            o.customer_phone,
            o.status,
            o.subtotal,
            o.discount_amount,
            o.taxable_amount,
            o.cgst_amount,
            o.sgst_amount,
            o.round_off,
            o.grand_total,
            o.void_reason,
            (SELECT GROUP_CONCAT(CONCAT(UPPER(p.method), ':', ROUND(p.amount, 2)) SEPARATOR ' | ') FROM pos_payments p WHERE p.order_id = o.id) AS payment_detail
         FROM pos_orders o
         LEFT JOIN pos_tables t ON t.id = o.table_id
         WHERE (o.status = 'settled' AND o.settled_at BETWEEN ? AND ?)
            OR (o.status = 'void' AND o.created_at BETWEEN ? AND ?)
         ORDER BY COALESCE(o.settled_at, o.created_at) ASC"
    );
    $stmt->execute([$fromTs, $toTs, $fromTs, $toTs]);
    $rows = $stmt->fetchAll();

    $filename = 'italian-pantry-sales-' . $from . '-to-' . $to . '.csv';
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    header('Cache-Control: no-store');

    $out = fopen('php://output', 'w');
    fputcsv($out, [
        'Invoice No', 'Order No', 'Date/Time', 'Order Type', 'Table', 'Customer', 'Phone',
        'Status', 'Subtotal', 'Discount', 'Taxable Value', 'CGST', 'SGST', 'Round Off',
        'Grand Total', 'Payments', 'Void Reason',
    ]);
    foreach ($rows as $r) {
        fputcsv($out, [
            $r['invoice_number'] ?? '',
            $r['order_number'],
            $r['settled_at'] ?: $r['created_at'],
            $r['order_type'],
            $r['table_code'] ?? '',
            $r['customer_name'] ?? '',
            $r['customer_phone'] ?? '',
            $r['status'],
            number_format((float)$r['subtotal'], 2, '.', ''),
            number_format((float)$r['discount_amount'], 2, '.', ''),
            number_format((float)$r['taxable_amount'], 2, '.', ''),
            number_format((float)$r['cgst_amount'], 2, '.', ''),
            number_format((float)$r['sgst_amount'], 2, '.', ''),
            number_format((float)$r['round_off'], 2, '.', ''),
            number_format((float)$r['grand_total'], 2, '.', ''),
            $r['payment_detail'] ?? '',
            $r['void_reason'] ?? '',
        ]);
    }
    fclose($out);
    exit;
}

// KPI Summary (settled orders in range)
$sumStmt = $pdo->prepare(
    "SELECT
        COUNT(*) AS order_count,
        COALESCE(SUM(subtotal), 0) AS gross_sales,
        COALESCE(SUM(discount_amount), 0) AS total_discount,
        COALESCE(SUM(taxable_amount), 0) AS total_taxable,
        COALESCE(SUM(cgst_amount), 0) AS total_cgst,
        COALESCE(SUM(sgst_amount), 0) AS total_sgst,
        COALESCE(SUM(round_off), 0) AS total_round_off,
        COALESCE(SUM(grand_total), 0) AS total_collected
     FROM pos_orders
     WHERE status = 'settled' AND settled_at BETWEEN ? AND ?"
);
$sumStmt->execute([$fromTs, $toTs]);
$summary = $sumStmt->fetch();
$orderCount = (int)$summary['order_count'];
$totalCollected = (float)$summary['total_collected'];

// Voided orders in range
$voidStmt = $pdo->prepare("SELECT COUNT(*) AS void_count, COALESCE(SUM(grand_total), 0) AS void_amount FROM pos_orders WHERE status = 'void' AND created_at BETWEEN ? AND ?");
$voidStmt->execute([$fromTs, $toTs]);
$voids = $voidStmt->fetch();

// Payment split
$payStmt = $pdo->prepare(
    "SELECT p.method, COUNT(DISTINCT p.order_id) AS txn_count, COALESCE(SUM(p.amount), 0) AS total_amount
     FROM pos_payments p
     JOIN pos_orders o ON o.id = p.order_id
     WHERE o.status = 'settled' AND o.settled_at BETWEEN ? AND ?
     GROUP BY p.method"
);
$payStmt->execute([$fromTs, $toTs]);
$paymentMap = ['cash' => 0.0, 'upi' => 0.0, 'card' => 0.0];
$paymentCounts = ['cash' => 0, 'upi' => 0, 'card' => 0];
foreach ($payStmt->fetchAll() as $p) {
    $m = $p['method'];
    if (isset($paymentMap[$m])) {
        $paymentMap[$m] = round((float)$p['total_amount'], 2);
        $paymentCounts[$m] = (int)$p['txn_count'];
    }
}

// Order type split
$typeStmt = $pdo->prepare(
    "SELECT order_type, COUNT(*) AS order_count, COALESCE(SUM(grand_total), 0) AS total_amount
     FROM pos_orders
     WHERE status = 'settled' AND settled_at BETWEEN ? AND ?
     GROUP BY order_type"
);
$typeStmt->execute([$fromTs, $toTs]);
$orderTypes = [];
foreach ($typeStmt->fetchAll() as $t) {
    $orderTypes[] = [
        'order_type' => $t['order_type'],
        'order_count' => (int)$t['order_count'],
        'total_amount' => round((float)$t['total_amount'], 2),
    ];
}

// Top selling items
$topStmt = $pdo->prepare(
    "SELECT oi.item_name, SUM(oi.qty) AS total_qty, SUM(oi.line_total) AS total_revenue
     FROM pos_order_items oi
     JOIN pos_orders o ON o.id = oi.order_id
     WHERE o.status = 'settled' AND o.settled_at BETWEEN ? AND ?
     GROUP BY oi.item_name
     ORDER BY total_qty DESC, total_revenue DESC
     LIMIT 15"
);
$topStmt->execute([$fromTs, $toTs]);
$topItems = [];
foreach ($topStmt->fetchAll() as $it) {
    $topItems[] = [
        'item_name' => $it['item_name'],
        'total_qty' => (int)$it['total_qty'],
        'total_revenue' => round((float)$it['total_revenue'], 2),
    ];
}

// Hourly breakdown
$hourStmt = $pdo->prepare(
    "SELECT HOUR(settled_at) AS hr, COUNT(*) AS order_count, COALESCE(SUM(grand_total), 0) AS total_amount
     FROM pos_orders
     WHERE status = 'settled' AND settled_at BETWEEN ? AND ?
     GROUP BY HOUR(settled_at)
     ORDER BY hr ASC"
);
$hourStmt->execute([$fromTs, $toTs]);
$hourly = [];
foreach ($hourStmt->fetchAll() as $h) {
    $hourly[] = [
        'hour' => (int)$h['hr'],
        'order_count' => (int)$h['order_count'],
        'total_amount' => round((float)$h['total_amount'], 2),
    ];
}

posJsonResponse([
    'from' => $from,
    'to' => $to,
    'summary' => [
        'order_count' => $orderCount,
        'gross_sales' => round((float)$summary['gross_sales'], 2),
        'total_discount' => round((float)$summary['total_discount'], 2),
        'total_taxable' => round((float)$summary['total_taxable'], 2),
        'total_cgst' => round((float)$summary['total_cgst'], 2),
        'total_sgst' => round((float)$summary['total_sgst'], 2),
        'total_round_off' => round((float)$summary['total_round_off'], 2),
        'total_collected' => round($totalCollected, 2),
        'avg_order_value' => $orderCount > 0 ? round($totalCollected / $orderCount, 2) : 0.0,
        'void_count' => (int)$voids['void_count'],
        'void_amount' => round((float)$voids['void_amount'], 2),
    ],
    'payments' => [
        ['method' => 'cash', 'count' => $paymentCounts['cash'], 'amount' => $paymentMap['cash']],
        ['method' => 'upi', 'count' => $paymentCounts['upi'], 'amount' => $paymentMap['upi']],
        ['method' => 'card', 'count' => $paymentCounts['card'], 'amount' => $paymentMap['card']],
    ],
    'order_types' => $orderTypes,
    'top_items' => $topItems,
    'hourly' => $hourly,
]);
