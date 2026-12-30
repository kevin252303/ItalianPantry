<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST', 'PUT']);
$user = posRequireAuth();
$pdo = posGetDb();
$action = $_GET['action'] ?? '';

if ($method === 'GET' && $action === 'hq_summary') {
    posRequireSuperAdmin();
    $date = (isset($_GET['date']) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $_GET['date'])) ? $_GET['date'] : date('Y-m-d');
    $fromTs = $date . ' 00:00:00';
    $toTs = $date . ' 23:59:59';

    $outlets = posGetAllOutlets($pdo, false);
    $summary = [];
    $totRev = 0.0;
    $totOrd = 0;
    $totTax = 0.0;

    $ordStmt = $pdo->prepare(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(grand_total), 0) AS rev, COALESCE(SUM(cgst_amount + sgst_amount), 0) AS tax
         FROM pos_orders WHERE outlet_id = ? AND status = 'settled' AND settled_at BETWEEN ? AND ?"
    );
    $openStmt = $pdo->prepare("SELECT COUNT(*) FROM pos_orders WHERE outlet_id = ? AND status = 'open'");
    $tblStmt = $pdo->prepare('SELECT COUNT(*) FROM pos_tables WHERE outlet_id = ? AND is_active = 1');

    foreach ($outlets as $o) {
        $ordStmt->execute([$o['id'], $fromTs, $toTs]);
        $r = $ordStmt->fetch();
        $openStmt->execute([$o['id']]);
        $openCnt = (int)$openStmt->fetchColumn();
        $tblStmt->execute([$o['id']]);
        $tblCnt = (int)$tblStmt->fetchColumn();

        $rev = round((float)$r['rev'], 2);
        $cnt = (int)$r['cnt'];
        $tax = round((float)$r['tax'], 2);
        $totRev += $rev;
        $totOrd += $cnt;
        $totTax += $tax;

        $summary[] = [
            'id' => $o['id'],
            'slug' => $o['slug'],
            'name' => $o['name'],
            'invoice_prefix' => $o['invoice_prefix'],
            'is_active' => $o['is_active'],
            'tables' => $tblCnt,
            'open_orders' => $openCnt,
            'settled_orders' => $cnt,
            'revenue' => $rev,
            'tax' => $tax,
        ];
    }

    posJsonResponse([
        'company' => 'The Food Canvas',
        'date' => $date,
        'totals' => [
            'outlets' => count($outlets),
            'revenue' => round($totRev, 2),
            'orders' => $totOrd,
            'tax' => round($totTax, 2),
        ],
        'outlets' => $summary,
    ]);
}

if ($method === 'GET') {
    if (!empty($user['is_super_admin'])) {
        posJsonResponse([
            'company' => 'The Food Canvas',
            'active_outlet_id' => posGetActiveOutletId($pdo),
            'outlets' => posGetAllOutlets($pdo, false),
        ]);
    }
    $active = posGetActiveOutlet($pdo);
    posJsonResponse([
        'company' => 'The Food Canvas',
        'active_outlet_id' => $active['id'],
        'outlets' => [$active],
    ]);
}

posRequireSuperAdmin();
posRequireCsrf();
$body = posGetJsonInput();

if ($method === 'POST') {
    $name = trim((string)($body['name'] ?? ''));
    $rawSlug = trim((string)($body['slug'] ?? $name));
    $slug = strtolower(preg_replace('/[^a-z0-9]+/i', '-', $rawSlug));
    $slug = trim($slug, '-');
    $prefix = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($body['invoice_prefix'] ?? '')));
    if ($prefix === '') {
        $prefix = strtoupper(substr(preg_replace('/[^a-z]/i', '', $name), 0, 4)) ?: 'OUT';
    }
    $prefix = substr($prefix, 0, 10);

    if ($name === '' || $slug === '') {
        posJsonError('Outlet name and slug are required.');
    }

    $pdo->beginTransaction();
    try {
        $st = $pdo->prepare(
            'INSERT INTO pos_outlets (slug, name, tagline, logo_url, address, phone, gstin, fssai, invoice_prefix, instagram_handle, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
        );
        $st->execute([
            substr($slug, 0, 60),
            substr($name, 0, 120),
            trim((string)($body['tagline'] ?? 'by The Food Canvas')),
            trim((string)($body['logo_url'] ?? '../images/logo-round-png-01 (2).png')),
            trim((string)($body['address'] ?? '')),
            trim((string)($body['phone'] ?? '')),
            trim((string)($body['gstin'] ?? '')),
            trim((string)($body['fssai'] ?? '')),
            $prefix,
            trim((string)($body['instagram_handle'] ?? '')),
        ]);
        $newId = (int)$pdo->lastInsertId();

        // Seed default outlet settings
        $insSet = $pdo->prepare('INSERT IGNORE INTO pos_settings (outlet_id, setting_key, setting_value) VALUES (?, ?, ?)');
        $seedSettings = [
            'store_name' => $name,
            'store_address' => trim((string)($body['address'] ?? '')),
            'store_phone' => trim((string)($body['phone'] ?? '')),
            'gstin' => trim((string)($body['gstin'] ?? '')),
            'fssai' => trim((string)($body['fssai'] ?? '')),
            'invoice_prefix' => $prefix,
            'default_gst_rate' => '5.00',
            'tax_inclusive' => '0',
            'paper_width' => '80mm',
            'receipt_footer' => 'Thank you for visiting ' . $name . ' (The Food Canvas)!',
            'loyalty_enabled' => '1',
            'loyalty_points_per_100' => '5',
            'loyalty_point_value' => '1.00',
        ];
        foreach ($seedSettings as $k => $v) {
            $insSet->execute([$newId, $k, $v]);
        }

        // Seed starter tables T1-T4
        $insTbl = $pdo->prepare('INSERT IGNORE INTO pos_tables (outlet_id, code, name, zone, capacity, is_active, sort_order) VALUES (?, ?, ?, ?, 4, 1, ?)');
        for ($i = 1; $i <= 4; $i++) {
            $insTbl->execute([$newId, 'T' . $i, 'Table ' . $i, 'Main Hall', $i]);
        }

        // Seed starter categories
        $insCat = $pdo->prepare('INSERT IGNORE INTO pos_categories (outlet_id, name, sort_order, is_active) VALUES (?, ?, ?, 1)');
        $insCat->execute([$newId, 'Starters', 1]);
        $insCat->execute([$newId, 'Mains', 2]);
        $insCat->execute([$newId, 'Beverages', 3]);

        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        posJsonError('Could not create outlet (slug may already exist).', 409);
    }

    posJsonResponse(['outlets' => posGetAllOutlets($pdo, false)], 201);
}

if ($method === 'PUT') {
    $id = (int)($body['id'] ?? 0);
    if ($id <= 0) posJsonError('Valid outlet ID required.');
    $name = trim((string)($body['name'] ?? ''));
    if ($name === '') posJsonError('Outlet name is required.');
    $prefix = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($body['invoice_prefix'] ?? 'TIP')));
    if ($prefix === '') $prefix = 'TIP';

    $st = $pdo->prepare(
        'UPDATE pos_outlets SET name = ?, tagline = ?, logo_url = ?, address = ?, phone = ?, gstin = ?, fssai = ?, invoice_prefix = ?, instagram_handle = ?, is_active = ? WHERE id = ?'
    );
    $st->execute([
        substr($name, 0, 120),
        trim((string)($body['tagline'] ?? '')),
        trim((string)($body['logo_url'] ?? '')),
        trim((string)($body['address'] ?? '')),
        trim((string)($body['phone'] ?? '')),
        trim((string)($body['gstin'] ?? '')),
        trim((string)($body['fssai'] ?? '')),
        substr($prefix, 0, 10),
        trim((string)($body['instagram_handle'] ?? '')),
        isset($body['is_active']) ? (!empty($body['is_active']) ? 1 : 0) : 1,
        $id,
    ]);
    posJsonResponse(['outlets' => posGetAllOutlets($pdo, false)]);
}
