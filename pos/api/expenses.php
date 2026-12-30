<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST', 'DELETE']);
posRequireAuth();
$pdo = posGetDb();
posRequirePermission($pdo, ['expenses']);
$outletId = posGetActiveOutletId($pdo);

if ($method === 'GET') {
    $month = (isset($_GET['month']) && preg_match('/^\d{4}-\d{2}$/', $_GET['month'])) ? $_GET['month'] : date('Y-m');
    $mStart = $month . '-01';
    $mEnd = $month . '-' . date('t', strtotime($mStart));

    $stmt = $pdo->prepare('SELECT * FROM pos_expenses WHERE outlet_id = ? AND expense_date BETWEEN ? AND ? ORDER BY expense_date DESC, id DESC');
    $stmt->execute([$outletId, $mStart, $mEnd]);
    $expenses = $stmt->fetchAll();

    $totalExpenses = 0.0;
    $byCat = [];
    foreach ($expenses as &$e) {
        $e['id'] = (int)$e['id'];
        $e['amount'] = (float)$e['amount'];
        $totalExpenses += $e['amount'];
        $cat = $e['category'];
        $byCat[$cat] = ($byCat[$cat] ?? 0.0) + $e['amount'];
    }
    unset($e);

    $revStmt = $pdo->prepare("SELECT COALESCE(SUM(grand_total), 0) FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND settled_at BETWEEN ? AND ?");
    $revStmt->execute([$outletId, $mStart . ' 00:00:00', $mEnd . ' 23:59:59']);
    $monthRevenue = (float)$revStmt->fetchColumn();

    posJsonResponse([
        'month' => $month,
        'expenses' => $expenses,
        'total_expenses' => round($totalExpenses, 2),
        'month_revenue' => round($monthRevenue, 2),
        'net_profit' => round($monthRevenue - $totalExpenses, 2),
        'by_category' => array_map(function ($k, $v) {
            return ['category' => $k, 'amount' => round($v, 2)];
        }, array_keys($byCat), array_values($byCat)),
    ]);
}

posRequireCsrf();
$body = posGetJsonInput();

if ($method === 'POST') {
    $date = preg_match('/^\d{4}-\d{2}-\d{2}$/', $body['expense_date'] ?? '') ? $body['expense_date'] : date('Y-m-d');
    $category = trim((string)($body['category'] ?? 'Other'));
    $title = trim((string)($body['title'] ?? ''));
    $amount = round(max(0.0, (float)($body['amount'] ?? 0)), 2);
    $payMethod = in_array($body['payment_method'] ?? '', ['cash', 'upi', 'card', 'bank'], true) ? $body['payment_method'] : 'cash';
    $notes = trim((string)($body['notes'] ?? ''));

    if ($title === '' || $amount <= 0) posJsonError('Expense title and positive amount are required.');
    $pdo->prepare('INSERT INTO pos_expenses (outlet_id, expense_date, category, title, amount, payment_method, notes) VALUES (?, ?, ?, ?, ?, ?, ?)')
        ->execute([$outletId, $date, substr($category, 0, 60), substr($title, 0, 160), $amount, $payMethod, $notes]);
    posJsonResponse(['created' => true], 201);
}

if ($method === 'DELETE') {
    $id = (int)($_GET['id'] ?? $body['id'] ?? 0);
    $pdo->prepare('DELETE FROM pos_expenses WHERE id = ? AND outlet_id = ?')->execute([$id, $outletId]);
    posJsonResponse(['deleted' => true]);
}
