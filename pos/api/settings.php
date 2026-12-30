<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'PUT', 'POST']);
posRequireAuth();
$pdo = posGetDb();
$outletId = posGetActiveOutletId($pdo);

if ($method === 'GET') {
    posJsonResponse(posGetAllSettings($pdo, $outletId));
}

posRequireCsrf();
posRequirePermission($pdo, ['settings', 'integrations', 'loyalty']);
$body = posGetJsonInput();

$allowedKeys = [
    'store_name',
    'store_address',
    'store_phone',
    'gstin',
    'fssai',
    'invoice_prefix',
    'default_gst_rate',
    'tax_inclusive',
    'paper_width',
    'upi_id',
    'receipt_footer',
    'auto_print_kot',
    'google_review_url',
    'loyalty_enabled',
    'loyalty_points_per_100',
    'loyalty_point_value',
    'webhook_url',
    'razorpay_key_id',
    'swiggy_outlet_id',
    'zomato_outlet_id',
    'tally_enabled',
];

$stmt = $pdo->prepare('INSERT INTO pos_settings (outlet_id, setting_key, setting_value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)');

foreach ($allowedKeys as $key) {
    if (!array_key_exists($key, $body)) {
        continue;
    }
    $val = trim((string)$body[$key]);

    if ($key === 'invoice_prefix') {
        $val = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $val));
        if ($val === '') {
            $val = 'TIP';
        }
        $val = substr($val, 0, 10);
    } elseif ($key === 'default_gst_rate') {
        $rate = max(0.0, min(28.0, (float)$val));
        $val = number_format($rate, 2, '.', '');
    } elseif ($key === 'tax_inclusive' || $key === 'auto_print_kot') {
        $val = ($body[$key] === true || $val === '1' || $val === 'true') ? '1' : '0';
    } elseif ($key === 'paper_width') {
        $val = ($val === '58mm') ? '58mm' : '80mm';
    }

    $stmt->execute([$outletId, $key, $val]);
}

posJsonResponse(posGetAllSettings($pdo, $outletId));
