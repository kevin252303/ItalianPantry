<?php
require_once dirname(__DIR__) . '/includes/db.php';

posRequireMethod(['GET']);
posRequireAuth();
$pdo = posGetDb();
posRequirePermission($pdo, ['reports']);
$outletId = posGetActiveOutletId($pdo);

$today = date('Y-m-d');
$report = preg_replace('/[^a-z0-9_\-]/', '', strtolower(trim($_GET['report'] ?? 'daily_sales')));
$from = (isset($_GET['from']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['from'])) ? $_GET['from'] : $today;
$to = (isset($_GET['to']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['to'])) ? $_GET['to'] : $from;
$format = strtolower(trim($_GET['format'] ?? 'json'));

$fromTs = $from . ' 00:00:00';
$toTs = $to . ' 23:59:59';

function fmtM($n) {
    return number_format((float)$n, 2, '.', '');
}

function sendReport($meta, $kpis, $columns, $rows, $format, $report, $from, $to) {
    if ($format === 'csv') {
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="tip-' . $report . '-' . $from . '-to-' . $to . '.csv"');
        header('Cache-Control: no-store');
        $out = fopen('php://output', 'w');
        fputcsv($out, $columns);
        foreach ($rows as $r) {
            fputcsv($out, $r);
        }
        fclose($out);
        exit;
    }
    posJsonResponse([
        'report' => $report,
        'title' => $meta['title'],
        'category' => $meta['category'],
        'description' => $meta['description'],
        'from' => $from,
        'to' => $to,
        'kpis' => $kpis,
        'columns' => $columns,
        'rows' => $rows,
    ]);
}

// Helper: load settled orders in range
$getSettled = function () use ($pdo, $fromTs, $toTs) {
    $st = $pdo->prepare("SELECT o.*, t.code AS table_code FROM pos_orders o LEFT JOIN pos_tables t ON t.id = o.table_id WHERE o.outlet_id = ? AND o.status = 'settled' AND o.settled_at BETWEEN ? AND ? ORDER BY o.settled_at DESC");
    $st->execute([$outletId, $fromTs, $toTs]);
    return $st->fetchAll();
};

$getAllOrders = function () use ($pdo, $outletId, $fromTs, $toTs) {
    $st = $pdo->prepare("SELECT o.*, t.code AS table_code FROM pos_orders o LEFT JOIN pos_tables t ON t.id = o.table_id WHERE o.outlet_id = ? AND COALESCE(o.settled_at, o.created_at) BETWEEN ? AND ? ORDER BY COALESCE(o.settled_at, o.created_at) DESC");
    $st->execute([$outletId, $fromTs, $toTs]);
    return $st->fetchAll();
};

// ---------------------------------------------------------------------------
// Route reports
// ---------------------------------------------------------------------------
switch ($report) {
    case 'daily_sales':
    case 'daily_sales_summary':
    case 'weekly_sales':
    case 'monthly_sales':
    case 'monthly_sales_summary':
    case 'date_range':
        $st = $pdo->prepare("SELECT DATE(settled_at) AS d, COUNT(*) AS cnt, SUM(subtotal) AS sub, SUM(discount_amount) AS disc, SUM(taxable_amount) AS taxb, SUM(cgst_amount) AS cgst, SUM(sgst_amount) AS sgst, SUM(grand_total) AS tot FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND settled_at BETWEEN ? AND ? GROUP BY DATE(settled_at) ORDER BY d ASC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $data = $st->fetchAll();
        $totRev = 0; $totOrd = 0; $totDisc = 0; $totTax = 0;
        $rows = [];
        foreach ($data as $r) {
            $tax = (float)$r['cgst'] + (float)$r['sgst'];
            $totRev += (float)$r['tot']; $totOrd += (int)$r['cnt']; $totDisc += (float)$r['disc']; $totTax += $tax;
            $rows[] = [$r['d'], (int)$r['cnt'], fmtM($r['sub']), fmtM($r['disc']), fmtM($r['taxb']), fmtM($r['cgst']), fmtM($r['sgst']), fmtM($r['tot'])];
        }
        $titles = [
            'daily_sales' => 'Daily Sales Report',
            'daily_sales_summary' => 'Daily Sales Summary (GST)',
            'weekly_sales' => 'Weekly Sales Report',
            'monthly_sales' => 'Monthly Sales Report',
            'monthly_sales_summary' => 'Monthly Sales Summary (GST)',
            'date_range' => 'Date Range Sales Report',
        ];
        sendReport(
            ['title' => $titles[$report], 'category' => 'Sales & Revenue', 'description' => 'Day-by-day settled sales, discounts, and GST totals.'],
            [
                ['label' => 'Total Revenue', 'value' => '₹' . fmtM($totRev)],
                ['label' => 'Orders', 'value' => $totOrd],
                ['label' => 'Discounts', 'value' => '₹' . fmtM($totDisc)],
                ['label' => 'Total GST', 'value' => '₹' . fmtM($totTax)],
            ],
            ['Date', 'Orders', 'Subtotal (₹)', 'Discount (₹)', 'Taxable (₹)', 'CGST (₹)', 'SGST (₹)', 'Grand Total (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'item_sales':
        $st = $pdo->prepare("SELECT oi.item_name, SUM(oi.qty) AS qty, AVG(oi.unit_price) AS rate, SUM(oi.line_total) AS rev FROM pos_order_items oi JOIN pos_orders o ON o.id = oi.order_id WHERE o.outlet_id = ? AND o.status = 'settled' AND o.settled_at BETWEEN ? AND ? GROUP BY oi.item_name ORDER BY qty DESC, rev DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $totQty = 0; $totRev = 0;
        foreach ($st->fetchAll() as $r) {
            $totQty += (int)$r['qty']; $totRev += (float)$r['rev'];
            $rows[] = [$r['item_name'], (int)$r['qty'], fmtM($r['rate']), fmtM($r['rev'])];
        }
        sendReport(
            ['title' => 'Item-wise Sales', 'category' => 'Sales & Revenue', 'description' => 'Quantity sold and revenue per menu item.'],
            [['label' => 'Unique Items', 'value' => count($rows)], ['label' => 'Total Qty', 'value' => $totQty], ['label' => 'Item Revenue', 'value' => '₹' . fmtM($totRev)]],
            ['Item Name', 'Qty Sold', 'Avg Rate (₹)', 'Gross Sales (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'category_sales':
        $st = $pdo->prepare("SELECT COALESCE(c.name, 'Uncategorized') AS cat, SUM(oi.qty) AS qty, SUM(oi.line_total) AS rev FROM pos_order_items oi JOIN pos_orders o ON o.id = oi.order_id LEFT JOIN pos_menu_items m ON m.id = oi.menu_item_id LEFT JOIN pos_categories c ON c.id = m.category_id WHERE o.outlet_id = ? AND o.status = 'settled' AND o.settled_at BETWEEN ? AND ? GROUP BY cat ORDER BY rev DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $totRev = 0;
        foreach ($st->fetchAll() as $r) {
            $totRev += (float)$r['rev'];
            $rows[] = [$r['cat'], (int)$r['qty'], fmtM($r['rev'])];
        }
        sendReport(
            ['title' => 'Category-wise Sales', 'category' => 'Sales & Revenue', 'description' => 'Revenue share grouped by menu category.'],
            [['label' => 'Categories', 'value' => count($rows)], ['label' => 'Total Sales', 'value' => '₹' . fmtM($totRev)]],
            ['Category', 'Qty Sold', 'Gross Sales (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'payment_breakdown':
    case 'payment_mode':
        $st = $pdo->prepare("SELECT UPPER(p.method) AS method, COUNT(DISTINCT p.order_id) AS txns, SUM(p.amount) AS amt FROM pos_payments p JOIN pos_orders o ON o.id = p.order_id WHERE o.outlet_id = ? AND o.status = 'settled' AND o.settled_at BETWEEN ? AND ? GROUP BY p.method ORDER BY amt DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $totAmt = 0;
        foreach ($st->fetchAll() as $r) {
            $totAmt += (float)$r['amt'];
            $rows[] = [$r['method'], (int)$r['txns'], fmtM($r['amt'])];
        }
        sendReport(
            ['title' => $report === 'payment_mode' ? 'Payment Mode-wise Report' : 'Payment Breakdown', 'category' => 'Payments & Orders', 'description' => 'Collected amount grouped by Cash, UPI, and Card.'],
            [['label' => 'Total Collected', 'value' => '₹' . fmtM($totAmt)], ['label' => 'Modes Used', 'value' => count($rows)]],
            ['Payment Mode', 'Transactions', 'Total Amount (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'order_types':
        $st = $pdo->prepare("SELECT order_type, COUNT(*) AS cnt, SUM(grand_total) AS amt, AVG(grand_total) AS avg_amt FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND settled_at BETWEEN ? AND ? GROUP BY order_type ORDER BY amt DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $tot = 0;
        foreach ($st->fetchAll() as $r) {
            $tot += (float)$r['amt'];
            $rows[] = [strtoupper(str_replace('_', ' ', $r['order_type'])), (int)$r['cnt'], fmtM($r['avg_amt']), fmtM($r['amt'])];
        }
        sendReport(
            ['title' => 'Order Types Distribution', 'category' => 'Payments & Orders', 'description' => 'Comparison across Dine-in, Takeaway, and Delivery.'],
            [['label' => 'Total Sales', 'value' => '₹' . fmtM($tot)]],
            ['Order Type', 'Orders', 'Avg Bill (₹)', 'Total Revenue (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'order_details':
    case 'sales_register':
        $orders = $report === 'sales_register' ? $getAllOrders() : $getSettled();
        $rows = []; $tot = 0;
        foreach ($orders as $o) {
            if ($o['status'] === 'settled') $tot += (float)$o['grand_total'];
            $rows[] = [
                $o['invoice_number'] ?: '-',
                $o['order_number'],
                substr((string)($o['settled_at'] ?: $o['created_at']), 0, 16),
                strtoupper($o['order_type']),
                $o['table_code'] ?: '-',
                $o['customer_name'] ?: '-',
                $o['customer_phone'] ?: '-',
                strtoupper($o['status']),
                fmtM($o['taxable_amount']),
                fmtM((float)$o['cgst_amount'] + (float)$o['sgst_amount']),
                fmtM($o['grand_total']),
            ];
        }
        sendReport(
            ['title' => $report === 'sales_register' ? 'Sales Register' : 'Order Details', 'category' => $report === 'sales_register' ? 'Accounting' : 'Payments & Orders', 'description' => 'Chronological audit trail of orders and bills.'],
            [['label' => 'Records', 'value' => count($rows)], ['label' => 'Settled Revenue', 'value' => '₹' . fmtM($tot)]],
            ['Invoice No', 'Order No', 'Date/Time', 'Type', 'Table', 'Customer', 'Phone', 'Status', 'Taxable (₹)', 'GST (₹)', 'Total (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'z_report':
        $settled = $getSettled();
        $rev = 0; $disc = 0; $cgst = 0; $sgst = 0;
        foreach ($settled as $o) {
            $rev += (float)$o['grand_total']; $disc += (float)$o['discount_amount'];
            $cgst += (float)$o['cgst_amount']; $sgst += (float)$o['sgst_amount'];
        }
        $pSt = $pdo->prepare("SELECT UPPER(p.method) AS m, SUM(p.amount) AS a FROM pos_payments p JOIN pos_orders o ON o.id = p.order_id WHERE o.status = 'settled' AND o.settled_at BETWEEN ? AND ? GROUP BY p.method");
        $pSt->execute([$fromTs, $toTs]);
        $pm = ['CASH' => 0, 'UPI' => 0, 'CARD' => 0];
        foreach ($pSt->fetchAll() as $p) $pm[$p['m']] = (float)$p['a'];
        $vSt = $pdo->prepare("SELECT COUNT(*) AS cnt, COALESCE(SUM(grand_total), 0) AS amt FROM pos_orders WHERE status = 'void' AND created_at BETWEEN ? AND ?");
        $vSt->execute([$fromTs, $toTs]);
        $vr = $vSt->fetch();
        $rows = [
            ['Settled Orders', count($settled)],
            ['Gross Sales Collected', '₹' . fmtM($rev)],
            ['Total Discounts', '₹' . fmtM($disc)],
            ['CGST Collected', '₹' . fmtM($cgst)],
            ['SGST Collected', '₹' . fmtM($sgst)],
            ['Expected Cash in Drawer', '₹' . fmtM($pm['CASH'])],
            ['UPI Received', '₹' . fmtM($pm['UPI'])],
            ['Card Received', '₹' . fmtM($pm['CARD'])],
            ['Voided Bills', (int)$vr['cnt'] . ' (₹' . fmtM($vr['amt']) . ')'],
        ];
        sendReport(
            ['title' => 'Cashier Closing (Z-Report)', 'category' => 'Financial & Audit', 'description' => 'End-of-day shift closing reconciliation summary.'],
            [['label' => 'Net Collection', 'value' => '₹' . fmtM($rev)], ['label' => 'Cash Drawer', 'value' => '₹' . fmtM($pm['CASH'])], ['label' => 'UPI + Card', 'value' => '₹' . fmtM($pm['UPI'] + $pm['CARD'])]],
            ['Metric', 'Value'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'discount_report':
        $st = $pdo->prepare("SELECT invoice_number, order_number, settled_at, customer_name, discount_type, discount_value, subtotal, discount_amount, grand_total FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND discount_amount > 0 AND settled_at BETWEEN ? AND ? ORDER BY discount_amount DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $totDisc = 0;
        foreach ($st->fetchAll() as $r) {
            $totDisc += (float)$r['discount_amount'];
            $rows[] = [$r['invoice_number'] ?: $r['order_number'], substr($r['settled_at'], 0, 16), $r['customer_name'] ?: '-', strtoupper($r['discount_type']) . ' ' . $r['discount_value'], fmtM($r['subtotal']), fmtM($r['discount_amount']), fmtM($r['grand_total'])];
        }
        sendReport(
            ['title' => 'Discount Report', 'category' => 'Financial & Audit', 'description' => 'All settled bills with percent or flat discounts applied.'],
            [['label' => 'Discounted Bills', 'value' => count($rows)], ['label' => 'Total Discounted', 'value' => '₹' . fmtM($totDisc)]],
            ['Invoice', 'Date/Time', 'Customer', 'Rule', 'Subtotal (₹)', 'Discount (₹)', 'Net Total (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'void_report':
        $st = $pdo->prepare("SELECT order_number, invoice_number, created_at, order_type, customer_name, grand_total, void_reason FROM pos_orders WHERE outlet_id = ? AND status = 'void' AND created_at BETWEEN ? AND ? ORDER BY created_at DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $tot = 0;
        foreach ($st->fetchAll() as $r) {
            $tot += (float)$r['grand_total'];
            $rows[] = [$r['invoice_number'] ?: $r['order_number'], substr($r['created_at'], 0, 16), strtoupper($r['order_type']), $r['customer_name'] ?: '-', fmtM($r['grand_total']), $r['void_reason'] ?: '-'];
        }
        sendReport(
            ['title' => 'Void Bill Report', 'category' => 'Financial & Audit', 'description' => 'Cancelled/voided bills with recorded reasons.'],
            [['label' => 'Voided Bills', 'value' => count($rows)], ['label' => 'Voided Value', 'value' => '₹' . fmtM($tot)]],
            ['Order/Invoice', 'Date/Time', 'Type', 'Customer', 'Amount (₹)', 'Reason'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'tax_report':
    case 'tax_breakdown':
    case 'gstr1':
        $st = $pdo->prepare("SELECT invoice_number, settled_at, customer_name, taxable_amount, cgst_amount, sgst_amount, grand_total FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND settled_at BETWEEN ? AND ? ORDER BY settled_at ASC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $tb = 0; $cg = 0; $sg = 0; $gt = 0;
        foreach ($st->fetchAll() as $r) {
            $tb += (float)$r['taxable_amount']; $cg += (float)$r['cgst_amount']; $sg += (float)$r['sgst_amount']; $gt += (float)$r['grand_total'];
            $rows[] = [$r['invoice_number'], substr($r['settled_at'], 0, 10), $r['customer_name'] ?: 'Walk-in', fmtM($r['taxable_amount']), fmtM($r['cgst_amount']), fmtM($r['sgst_amount']), '0.00', fmtM($r['grand_total'])];
        }
        $title = $report === 'gstr1' ? 'GSTR-1 B2C Export Report' : ($report === 'tax_breakdown' ? 'Tax Breakdown (CGST / SGST / IGST)' : 'Tax Report');
        sendReport(
            ['title' => $title, 'category' => 'GST Compliance & Tax', 'description' => 'Invoice-level taxable value and CGST / SGST / IGST split.'],
            [['label' => 'Taxable Value', 'value' => '₹' . fmtM($tb)], ['label' => 'CGST', 'value' => '₹' . fmtM($cg)], ['label' => 'SGST', 'value' => '₹' . fmtM($sg)], ['label' => 'Total GST', 'value' => '₹' . fmtM($cg + $sg)]],
            ['Invoice No', 'Date', 'Customer', 'Taxable (₹)', 'CGST (₹)', 'SGST (₹)', 'IGST (₹)', 'Invoice Total (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'gst_rate_sales':
    case 'taxable_vs_exempt':
        $st = $pdo->prepare("SELECT oi.gst_rate, SUM(oi.qty) AS qty, SUM(oi.line_total) AS gross FROM pos_order_items oi JOIN pos_orders o ON o.id = oi.order_id WHERE o.outlet_id = ? AND o.status = 'settled' AND o.settled_at BETWEEN ? AND ? GROUP BY oi.gst_rate ORDER BY oi.gst_rate ASC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $taxableTot = 0; $exemptTot = 0;
        foreach ($st->fetchAll() as $r) {
            $rate = (float)$r['gst_rate'];
            $gross = (float)$r['gross'];
            if ($rate > 0) $taxableTot += $gross; else $exemptTot += $gross;
            $estTax = $gross * ($rate / 100);
            $rows[] = [$rate . '% GST' . ($rate == 0 ? ' (Exempt)' : ''), (int)$r['qty'], fmtM($gross), fmtM($estTax / 2), fmtM($estTax / 2)];
        }
        sendReport(
            ['title' => $report === 'taxable_vs_exempt' ? 'Taxable vs Exempt Sales' : 'GST Rate-wise Sales', 'category' => 'GST Compliance & Tax', 'description' => 'Sales grouped by item GST slab (0%, 5%, 12%, 18%).'],
            [['label' => 'Taxable Sales', 'value' => '₹' . fmtM($taxableTot)], ['label' => 'Exempt (0%) Sales', 'value' => '₹' . fmtM($exemptTot)]],
            ['GST Slab', 'Qty Sold', 'Item Gross (₹)', 'Est. CGST (₹)', 'Est. SGST (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'kot_report':
    case 'cancelled_kot':
        $sql = "SELECT k.kot_number, k.table_label, k.order_type, k.is_delta, k.status, k.created_at, o.order_number, o.void_reason FROM pos_kots k JOIN pos_orders o ON o.id = k.order_id WHERE k.outlet_id = ? AND k.created_at BETWEEN ? AND ?";
        if ($report === 'cancelled_kot') $sql .= " AND k.status = 'void'";
        $sql .= ' ORDER BY k.created_at DESC';
        $st = $pdo->prepare($sql);
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = [];
        foreach ($st->fetchAll() as $k) {
            $rows[] = ['#' . $k['kot_number'], $k['order_number'], $k['table_label'], strtoupper($k['order_type']), $k['is_delta'] ? 'ADD-ON' : 'INITIAL', strtoupper($k['status']), substr($k['created_at'], 0, 16), $k['void_reason'] ?: '-'];
        }
        sendReport(
            ['title' => $report === 'cancelled_kot' ? 'Cancelled KOT Report' : 'KOT Report', 'category' => 'Kitchen & Operations', 'description' => 'Kitchen ticket history, add-on KOTs, and cancellations.'],
            [['label' => 'Total KOTs', 'value' => count($rows)]],
            ['KOT', 'Order No', 'Table', 'Type', 'Kind', 'Status', 'Created', 'Reason'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'stock_value':
    case 'low_stock':
        $stIng = $pdo->prepare('SELECT * FROM pos_ingredients WHERE outlet_id = ? ORDER BY name ASC');
        $stIng->execute([$outletId]);
        $ings = $stIng->fetchAll();
        $rows = []; $totVal = 0; $lowCnt = 0;
        foreach ($ings as $i) {
            $cur = (float)$i['current_stock']; $min = (float)$i['min_stock']; $cost = (float)$i['unit_cost'];
            $isLow = $cur <= $min;
            if ($isLow) $lowCnt++;
            if ($report === 'low_stock' && !$isLow) continue;
            $val = $cur * $cost; $totVal += $val;
            $status = $cur <= 0 ? 'CRITICAL' : ($isLow ? 'LOW' : 'OK');
            $rows[] = [$i['name'], $cur . ' ' . $i['unit'], $min . ' ' . $i['unit'], fmtM($cost), fmtM($val), $status];
        }
        sendReport(
            ['title' => $report === 'low_stock' ? 'Low Stock Alerts' : 'Stock Value Report', 'category' => 'Stock & Inventory', 'description' => 'Current raw ingredient stock valuation and reorder alerts.'],
            [['label' => 'Items Listed', 'value' => count($rows)], ['label' => 'Low / Critical', 'value' => $lowCnt], ['label' => 'Total Value', 'value' => '₹' . fmtM($totVal)]],
            ['Ingredient', 'Current Stock', 'Min Alert', 'Unit Cost (₹)', 'Stock Value (₹)', 'Status'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'grn_history':
    case 'stock_adjustments':
    case 'inventory_consumption':
        $typeFilter = $report === 'grn_history' ? "('purchase')" : ($report === 'inventory_consumption' ? "('order_deduct')" : "('waste','adjustment')");
        $st = $pdo->prepare("SELECT sm.created_at, i.name, i.unit, sm.change_type, sm.qty_delta, sm.unit_cost, sm.note FROM pos_stock_movements sm JOIN pos_ingredients i ON i.id = sm.ingredient_id WHERE sm.outlet_id = ? AND sm.change_type IN $typeFilter AND sm.created_at BETWEEN ? AND ? ORDER BY sm.created_at DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $totVal = 0;
        foreach ($st->fetchAll() as $m) {
            $v = abs((float)$m['qty_delta']) * (float)$m['unit_cost'];
            $totVal += $v;
            $rows[] = [substr($m['created_at'], 0, 16), $m['name'], strtoupper($m['change_type']), $m['qty_delta'] . ' ' . $m['unit'], fmtM($m['unit_cost']), $m['note'] ?: '-'];
        }
        $tMap = ['grn_history' => 'GRN / Stock Purchase History', 'stock_adjustments' => 'Stock Adjustments & Waste', 'inventory_consumption' => 'Inventory Consumption'];
        sendReport(
            ['title' => $tMap[$report], 'category' => 'Stock & Inventory', 'description' => 'Filtered stock movement log from purchases, orders, or waste.'],
            [['label' => 'Entries', 'value' => count($rows)], ['label' => 'Recorded Value', 'value' => '₹' . fmtM($totVal)]],
            ['Date/Time', 'Ingredient', 'Type', 'Qty Delta', 'Unit Cost (₹)', 'Note'],
            $rows, $format, $report, $from, $to
        );
        break;

    case 'theoretical_cogs':
    case 'actual_cogs':
    case 'cogs_variance':
        $thSt = $pdo->prepare("SELECT m.name AS dish, SUM(oi.qty) AS sold_qty, SUM(oi.qty * r.qty_per_serving * i.unit_cost) AS cost FROM pos_order_items oi JOIN pos_orders o ON o.id = oi.order_id JOIN pos_recipes r ON r.menu_item_id = oi.menu_item_id JOIN pos_menu_items m ON m.id = oi.menu_item_id JOIN pos_ingredients i ON i.id = r.ingredient_id WHERE o.outlet_id = ? AND o.status = 'settled' AND o.settled_at BETWEEN ? AND ? GROUP BY m.name");
        $thSt->execute([$outletId, $fromTs, $toTs]);
        $thRows = $thSt->fetchAll();
        $thTotal = 0;
        foreach ($thRows as $tr) $thTotal += (float)$tr['cost'];

        $acSt = $pdo->prepare("SELECT COALESCE(SUM(ABS(sm.qty_delta) * i.unit_cost), 0) FROM pos_stock_movements sm JOIN pos_ingredients i ON i.id = sm.ingredient_id WHERE sm.outlet_id = ? AND sm.change_type IN ('order_deduct','waste') AND sm.created_at BETWEEN ? AND ?");
        $acSt->execute([$outletId, $fromTs, $toTs]);
        $actTotal = (float)$acSt->fetchColumn();
        $variance = $actTotal - $thTotal;

        if ($report === 'theoretical_cogs') {
            $rows = array_map(function ($r) { return [$r['dish'], (int)$r['sold_qty'], fmtM($r['cost'])]; }, $thRows);
            sendReport(['title' => 'Theoretical COGS', 'category' => 'COGS', 'description' => 'Recipe-based expected ingredient cost of dishes sold.'], [['label' => 'Theoretical COGS', 'value' => '₹' . fmtM($thTotal)]], ['Dish', 'Qty Sold', 'Recipe Cost (₹)'], $rows, $format, $report, $from, $to);
        } else {
            $rows = [
                ['Theoretical COGS (Recipes × Sales)', fmtM($thTotal)],
                ['Actual COGS (Deductions + Waste)', fmtM($actTotal)],
                ['Variance (Actual − Theoretical)', fmtM($variance)],
            ];
            sendReport(
                ['title' => $report === 'actual_cogs' ? 'Actual COGS' : 'COGS Variance Analysis', 'category' => 'COGS', 'description' => 'Comparison between expected recipe cost and actual stock usage + waste.'],
                [['label' => 'Theoretical', 'value' => '₹' . fmtM($thTotal)], ['label' => 'Actual', 'value' => '₹' . fmtM($actTotal)], ['label' => 'Variance', 'value' => '₹' . fmtM($variance)]],
                ['Metric', 'Amount (₹)'],
                $rows, $format, $report, $from, $to
            );
        }
        break;

    case 'hourly_distribution':
        $st = $pdo->prepare("SELECT HOUR(settled_at) AS hr, COUNT(*) AS cnt, SUM(grand_total) AS amt FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND settled_at BETWEEN ? AND ? GROUP BY hr ORDER BY hr ASC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $tot = 0;
        foreach ($st->fetchAll() as $h) {
            $tot += (float)$h['amt'];
            $rows[] = [str_pad((string)$h['hr'], 2, '0', STR_PAD_LEFT) . ':00', (int)$h['cnt'], fmtM($h['amt'])];
        }
        sendReport(['title' => 'Hourly Sales Distribution', 'category' => 'Operational', 'description' => 'Peak hour analysis by order count and revenue.'], [['label' => 'Total Revenue', 'value' => '₹' . fmtM($tot)]], ['Hour', 'Orders', 'Revenue (₹)'], $rows, $format, $report, $from, $to);
        break;

    case 'staff_performance':
        $users = $pdo->query('SELECT display_name, role, is_active FROM pos_users ORDER BY display_name ASC')->fetchAll();
        $rows = array_map(function ($u) { return [$u['display_name'], ucfirst($u['role']), $u['is_active'] ? 'Active' : 'Inactive']; }, $users);
        sendReport(['title' => 'Staff Directory & Status', 'category' => 'Operational', 'description' => 'Active team accounts configured in POS. (Per-order staff attribution can be enabled in a future update.)'], [['label' => 'Total Staff', 'value' => count($rows)]], ['Name', 'Role', 'Status'], $rows, $format, $report, $from, $to);
        break;

    case 'item_modifications':
        $st = $pdo->prepare("SELECT invoice_number, order_number, bill_printed_at, updated_at, grand_total FROM pos_orders WHERE outlet_id = ? AND bill_printed = 1 AND bill_printed_at IS NOT NULL AND updated_at > DATE_ADD(bill_printed_at, INTERVAL 2 SECOND) AND created_at BETWEEN ? AND ? ORDER BY updated_at DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = [];
        foreach ($st->fetchAll() as $r) $rows[] = [$r['invoice_number'] ?: $r['order_number'], substr($r['bill_printed_at'], 0, 16), substr($r['updated_at'], 0, 16), fmtM($r['grand_total'])];
        sendReport(['title' => 'Item Modifications', 'category' => 'Operational', 'description' => 'Orders edited after the draft bill was printed.'], [['label' => 'Modified Orders', 'value' => count($rows)]], ['Order/Invoice', 'Printed At', 'Modified At', 'Final Total (₹)'], $rows, $format, $report, $from, $to);
        break;

    case 'due_payments':
        $st = $pdo->prepare("SELECT o.order_number, o.order_type, t.code AS table_code, o.customer_name, o.customer_phone, o.created_at, o.grand_total FROM pos_orders o LEFT JOIN pos_tables t ON t.id = o.table_id WHERE o.outlet_id = ? AND o.status = 'open' ORDER BY o.created_at ASC");
        $st->execute([$outletId]);
        $rows = []; $tot = 0;
        foreach ($st->fetchAll() as $r) {
            $tot += (float)$r['grand_total'];
            $rows[] = [$r['order_number'], $r['table_code'] ?: strtoupper($r['order_type']), $r['customer_name'] ?: '-', $r['customer_phone'] ?: '-', substr($r['created_at'], 0, 16), fmtM($r['grand_total'])];
        }
        sendReport(['title' => 'Due Payments Report', 'category' => 'Customer & Loyalty', 'description' => 'All currently open / unsettled bills awaiting payment.'], [['label' => 'Due Orders', 'value' => count($rows)], ['label' => 'Due Amount', 'value' => '₹' . fmtM($tot)]], ['Order No', 'Table/Type', 'Customer', 'Phone', 'Opened At', 'Due (₹)'], $rows, $format, $report, $from, $to);
        break;

    case 'complimentary_orders':
        $st = $pdo->prepare("SELECT invoice_number, order_number, settled_at, customer_name, subtotal FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND grand_total <= 0.001 AND subtotal > 0 AND settled_at BETWEEN ? AND ? ORDER BY settled_at DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $waived = 0;
        foreach ($st->fetchAll() as $r) {
            $waived += (float)$r['subtotal'];
            $rows[] = [$r['invoice_number'] ?: $r['order_number'], substr($r['settled_at'], 0, 16), $r['customer_name'] ?: '-', fmtM($r['subtotal'])];
        }
        sendReport(['title' => 'Complimentary Orders', 'category' => 'Customer & Loyalty', 'description' => 'Orders settled at ₹0 (100% waived / complimentary).'], [['label' => 'Count', 'value' => count($rows)], ['label' => 'Total Waived', 'value' => '₹' . fmtM($waived)]], ['Invoice', 'Date/Time', 'Customer', 'Waived Value (₹)'], $rows, $format, $report, $from, $to);
        break;

    case 'customer_crm':
    case 'customer_ledger':
        $custSt = $pdo->prepare('SELECT name, phone, total_visits, total_spend, points_balance, tier, last_visit FROM pos_customers WHERE outlet_id = ? ORDER BY total_spend DESC LIMIT 200');
        $custSt->execute([$outletId]);
        $custs = $custSt->fetchAll();
        $rows = []; $totSpend = 0;
        foreach ($custs as $c) {
            $totSpend += (float)$c['total_spend'];
            $rows[] = [$c['name'], $c['phone'], (int)$c['total_visits'], fmtM($c['total_spend']), (int)$c['points_balance'], $c['tier'], substr((string)$c['last_visit'], 0, 16)];
        }
        sendReport(['title' => $report === 'customer_ledger' ? 'Customer Ledger' : 'Customer CRM & Loyalty', 'category' => 'Customer & Loyalty', 'description' => 'Repeat customers ranked by lifetime spend and loyalty points.'], [['label' => 'Customers', 'value' => count($rows)], ['label' => 'Lifetime Spend', 'value' => '₹' . fmtM($totSpend)]], ['Name', 'Phone', 'Visits', 'Total Spend (₹)', 'Points', 'Tier', 'Last Visit'], $rows, $format, $report, $from, $to);
        break;

    case 'receipt_register':
        $st = $pdo->prepare("SELECT p.paid_at, o.invoice_number, o.customer_name, UPPER(p.method) AS method, p.amount, p.reference_no FROM pos_payments p JOIN pos_orders o ON o.id = p.order_id WHERE p.outlet_id = ? AND p.paid_at BETWEEN ? AND ? ORDER BY p.paid_at DESC");
        $st->execute([$outletId, $fromTs, $toTs]);
        $rows = []; $tot = 0;
        foreach ($st->fetchAll() as $p) {
            $tot += (float)$p['amount'];
            $rows[] = [substr($p['paid_at'], 0, 16), $p['invoice_number'] ?: '-', $p['customer_name'] ?: '-', $p['method'], fmtM($p['amount']), $p['reference_no'] ?: '-'];
        }
        sendReport(['title' => 'Receipt Register', 'category' => 'Accounting', 'description' => 'Every individual payment receipt (Cash, UPI, Card, Split).'], [['label' => 'Receipts', 'value' => count($rows)], ['label' => 'Total Received', 'value' => '₹' . fmtM($tot)]], ['Paid At', 'Invoice No', 'Customer', 'Mode', 'Amount (₹)', 'Reference / UTR'], $rows, $format, $report, $from, $to);
        break;

    case 'profit_loss':
        $revSt = $pdo->prepare("SELECT COALESCE(SUM(grand_total), 0) AS rev, COALESCE(SUM(discount_amount), 0) AS disc, COALESCE(SUM(cgst_amount + sgst_amount), 0) AS tax FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND settled_at BETWEEN ? AND ?");
        $revSt->execute([$outletId, $fromTs, $toTs]);
        $revRow = $revSt->fetch();
        $expSt = $pdo->prepare('SELECT COALESCE(SUM(amount), 0) FROM pos_expenses WHERE outlet_id = ? AND expense_date BETWEEN ? AND ?');
        $expSt->execute([$outletId, $from, $to]);
        $expTotal = (float)$expSt->fetchColumn();
        $netRev = (float)$revRow['rev'] - (float)$revRow['tax'];
        $netProfit = $netRev - $expTotal;
        $rows = [
            ['Gross Collections (incl. GST)', fmtM($revRow['rev'])],
            ['Less: GST Collected (CGST + SGST)', fmtM($revRow['tax'])],
            ['Net Revenue (excl. GST)', fmtM($netRev)],
            ['Discounts Given', fmtM($revRow['disc'])],
            ['Less: Operating Expenses', fmtM($expTotal)],
            ['Estimated Net Profit', fmtM($netProfit)],
        ];
        sendReport(
            ['title' => 'Profit & Loss Summary', 'category' => 'Accounting', 'description' => 'High-level P&L combining POS revenue, GST, and operating expenses.'],
            [['label' => 'Net Revenue', 'value' => '₹' . fmtM($netRev)], ['label' => 'Expenses', 'value' => '₹' . fmtM($expTotal)], ['label' => 'Net Profit', 'value' => '₹' . fmtM($netProfit)]],
            ['Line Item', 'Amount (₹)'],
            $rows, $format, $report, $from, $to
        );
        break;

    default:
        posJsonError('Unknown report: ' . $report, 404);
}
