<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST', 'PUT', 'DELETE']);
posRequireAuth();
$pdo = posGetDb();
$outletId = posGetActiveOutletId($pdo);

function posFetchMenuPayload($pdo, $includeUnavailable = true, $outletId = 1) {
    $catSt = $pdo->prepare('SELECT id, name, sort_order, is_active FROM pos_categories WHERE outlet_id = ? ORDER BY sort_order ASC, name ASC');
    $catSt->execute([(int)$outletId]);
    $cats = $catSt->fetchAll();
    $sql = 'SELECT m.id, m.category_id, c.name AS category_name, m.external_id, m.name, m.description, m.image_url, m.price, m.gst_rate, m.is_veg, m.is_available, m.sort_order
            FROM pos_menu_items m
            JOIN pos_categories c ON c.id = m.category_id
            WHERE m.outlet_id = ?';
    if (!$includeUnavailable) {
        $sql .= ' AND m.is_available = 1 AND c.is_active = 1';
    }
    $sql .= ' ORDER BY c.sort_order ASC, m.sort_order ASC, m.name ASC';
    $itemSt = $pdo->prepare($sql);
    $itemSt->execute([(int)$outletId]);
    $items = $itemSt->fetchAll();

    foreach ($items as &$item) {
        $item['id'] = (int)$item['id'];
        $item['category_id'] = (int)$item['category_id'];
        $item['price'] = (float)$item['price'];
        $item['gst_rate'] = (float)$item['gst_rate'];
        $item['is_veg'] = (int)$item['is_veg'];
        $item['is_available'] = (int)$item['is_available'];
        $item['sort_order'] = (int)$item['sort_order'];
    }
    unset($item);

    foreach ($cats as &$cat) {
        $cat['id'] = (int)$cat['id'];
        $cat['sort_order'] = (int)$cat['sort_order'];
        $cat['is_active'] = (int)$cat['is_active'];
    }
    unset($cat);

    return ['categories' => $cats, 'items' => $items];
}

if ($method === 'GET') {
    $includeUnavailable = ($_GET['include_unavailable'] ?? '1') !== '0';
    posJsonResponse(posFetchMenuPayload($pdo, $includeUnavailable, $outletId));
}

posRequireCsrf();
$action = $_GET['action'] ?? '';
$body = posGetJsonInput();

if ($action === 'import_website') {
    $incoming = $body['items'] ?? [];
    if (!is_array($incoming) || empty($incoming)) {
        posJsonError('No website food items provided to import.');
    }

    $defaultGst = (float)posGetSetting($pdo, 'default_gst_rate', '5.00');
    $imported = 0;
    $skipped = 0;

    $findCat = $pdo->prepare('SELECT id FROM pos_categories WHERE outlet_id = ? AND LOWER(name) = LOWER(?) LIMIT 1');
    $insertCat = $pdo->prepare('INSERT INTO pos_categories (outlet_id, name, sort_order, is_active) VALUES (?, ?, 99, 1)');
    $findItem = $pdo->prepare('SELECT id FROM pos_menu_items WHERE outlet_id = ? AND external_id = ? LIMIT 1');
    $insertItem = $pdo->prepare('INSERT INTO pos_menu_items (outlet_id, category_id, external_id, name, description, image_url, price, gst_rate, is_veg, is_available, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0)');

    foreach ($incoming as $row) {
        $extId = trim((string)($row['id'] ?? ''));
        $name = trim((string)($row['name'] ?? ''));
        if ($name === '') {
            continue;
        }
        if ($extId === '') {
            $extId = 'web-' . substr(md5(strtolower($name)), 0, 12);
        }

        $findItem->execute([$outletId, $extId]);
        if ($findItem->fetchColumn()) {
            $skipped++;
            continue;
        }

        $catName = trim((string)($row['category'] ?? 'General'));
        if ($catName === '') {
            $catName = 'General';
        }
        $findCat->execute([$outletId, $catName]);
        $catId = $findCat->fetchColumn();
        if (!$catId) {
            $insertCat->execute([$outletId, $catName]);
            $catId = $pdo->lastInsertId();
        }

        $img = trim((string)($row['image'] ?? ''));
        if (strpos($img, 'data:') === 0) {
            $img = '';
        } elseif ($img !== '' && strpos($img, 'http') !== 0 && strpos($img, '../') !== 0 && strpos($img, '/') !== 0) {
            $img = '../' . $img;
        }

        $price = isset($row['price']) ? max(0.0, (float)$row['price']) : 0.0;
        $insertItem->execute([
            $outletId,
            (int)$catId,
            $extId,
            substr($name, 0, 140),
            trim((string)($row['description'] ?? '')),
            substr($img, 0, 500),
            $price,
            $defaultGst,
        ]);
        $imported++;
    }

    posJsonResponse([
        'imported' => $imported,
        'skipped' => $skipped,
        'menu' => posFetchMenuPayload($pdo, true),
    ]);
}

if ($action === 'category') {
    if ($method === 'POST') {
        $name = trim((string)($body['name'] ?? ''));
        if ($name === '') {
            posJsonError('Category name is required.');
        }
        $sortOrder = (int)($body['sort_order'] ?? 0);
        try {
            $stmt = $pdo->prepare('INSERT INTO pos_categories (outlet_id, name, sort_order, is_active) VALUES (?, ?, ?, 1)');
            $stmt->execute([$outletId, $name, $sortOrder]);
        } catch (PDOException $e) {
            posJsonError('Category already exists or could not be created.', 409);
        }
        posJsonResponse(posFetchMenuPayload($pdo, true, $outletId), 201);
    }
    if ($method === 'DELETE') {
        $id = (int)($_GET['id'] ?? $body['id'] ?? 0);
        if ($id <= 0) {
            posJsonError('Invalid category ID.');
        }
        $count = (int)$pdo->query('SELECT COUNT(*) FROM pos_menu_items WHERE category_id = ' . $id)->fetchColumn();
        if ($count > 0) {
            posJsonError('Move or delete items in this category before deleting it.', 409);
        }
        $stmt = $pdo->prepare('DELETE FROM pos_categories WHERE id = ? AND outlet_id = ?');
        $stmt->execute([$id, $outletId]);
        posJsonResponse(posFetchMenuPayload($pdo, true, $outletId));
    }
}

if ($action === 'toggle_availability' && ($method === 'POST' || $method === 'PUT')) {
    $id = (int)($body['id'] ?? 0);
    $available = !empty($body['is_available']) ? 1 : 0;
    if ($id <= 0) {
        posJsonError('Invalid item ID.');
    }
    $stmt = $pdo->prepare('UPDATE pos_menu_items SET is_available = ? WHERE id = ? AND outlet_id = ?');
    $stmt->execute([$available, $id, $outletId]);
    posJsonResponse(posFetchMenuPayload($pdo, true, $outletId));
}

if ($method === 'POST') {
    $name = trim((string)($body['name'] ?? ''));
    $categoryId = (int)($body['category_id'] ?? 0);
    $price = max(0.0, (float)($body['price'] ?? 0));
    $gstRate = max(0.0, min(28.0, (float)($body['gst_rate'] ?? posGetSetting($pdo, 'default_gst_rate', '5.00'))));
    $isVeg = isset($body['is_veg']) ? (!empty($body['is_veg']) ? 1 : 0) : 1;
    $isAvailable = isset($body['is_available']) ? (!empty($body['is_available']) ? 1 : 0) : 1;
    $description = trim((string)($body['description'] ?? ''));
    $imageUrl = trim((string)($body['image_url'] ?? ''));
    $sortOrder = (int)($body['sort_order'] ?? 0);

    if ($name === '' || $categoryId <= 0) {
        posJsonError('Item name and category are required.');
    }

    $stmt = $pdo->prepare('INSERT INTO pos_menu_items (outlet_id, category_id, name, description, image_url, price, gst_rate, is_veg, is_available, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$outletId, $categoryId, substr($name, 0, 140), $description, substr($imageUrl, 0, 500), round($price, 2), round($gstRate, 2), $isVeg, $isAvailable, $sortOrder]);
    posJsonResponse(posFetchMenuPayload($pdo, true, $outletId), 201);
}

if ($method === 'PUT') {
    $id = (int)($body['id'] ?? 0);
    $name = trim((string)($body['name'] ?? ''));
    $categoryId = (int)($body['category_id'] ?? 0);
    $price = max(0.0, (float)($body['price'] ?? 0));
    $gstRate = max(0.0, min(28.0, (float)($body['gst_rate'] ?? 5.0)));
    $isVeg = isset($body['is_veg']) ? (!empty($body['is_veg']) ? 1 : 0) : 1;
    $isAvailable = isset($body['is_available']) ? (!empty($body['is_available']) ? 1 : 0) : 1;
    $description = trim((string)($body['description'] ?? ''));
    $imageUrl = trim((string)($body['image_url'] ?? ''));
    $sortOrder = (int)($body['sort_order'] ?? 0);

    if ($id <= 0 || $name === '' || $categoryId <= 0) {
        posJsonError('Valid item ID, name, and category are required.');
    }

    $stmt = $pdo->prepare('UPDATE pos_menu_items SET category_id = ?, name = ?, description = ?, image_url = ?, price = ?, gst_rate = ?, is_veg = ?, is_available = ?, sort_order = ? WHERE id = ? AND outlet_id = ?');
    $stmt->execute([$categoryId, substr($name, 0, 140), $description, substr($imageUrl, 0, 500), round($price, 2), round($gstRate, 2), $isVeg, $isAvailable, $sortOrder, $id, $outletId]);
    posJsonResponse(posFetchMenuPayload($pdo, true, $outletId));
}

if ($method === 'DELETE') {
    $id = (int)($_GET['id'] ?? $body['id'] ?? 0);
    if ($id <= 0) {
        posJsonError('Invalid item ID.');
    }
    $stmt = $pdo->prepare('DELETE FROM pos_menu_items WHERE id = ? AND outlet_id = ?');
    $stmt->execute([$id, $outletId]);
    posJsonResponse(posFetchMenuPayload($pdo, true, $outletId));
}

posJsonError('Unsupported menu action.', 400);
