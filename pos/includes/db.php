<?php
/**
 * The Italian Pantry POS - Database, Session, Auth & CSRF Helpers
 * Compatible with PHP 7.4+ and PHP 8.x on GoDaddy cPanel.
 */

function posLoadConfig() {
    static $config = null;
    if ($config !== null) {
        return $config;
    }
    $configPath = dirname(__DIR__) . '/config.php';
    if (!file_exists($configPath)) {
        posJsonError('POS is not configured yet. Copy pos/config.example.php to pos/config.php with your MySQL credentials.', 500);
    }
    $loaded = require $configPath;
    if (!is_array($loaded)) {
        posJsonError('Invalid pos/config.php format.', 500);
    }
    $config = $loaded;
    date_default_timezone_set($config['timezone'] ?? 'Asia/Kolkata');
    return $config;
}

function posGetDb() {
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $cfg = posLoadConfig();
    $charset = $cfg['db_charset'] ?? 'utf8mb4';
    $dsn = sprintf(
        'mysql:host=%s;dbname=%s;charset=%s',
        $cfg['db_host'],
        $cfg['db_name'],
        $charset
    );
    try {
        $pdo = new PDO($dsn, $cfg['db_user'], $cfg['db_pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec("SET time_zone = '+05:30'");
    } catch (PDOException $e) {
        posJsonError('Database connection failed. Check pos/config.php and ensure MySQL is running.', 500);
    }
    return $pdo;
}

function posStartSession() {
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $cfg = posLoadConfig();
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443)
        || (!empty($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');

    $secure = !empty($cfg['force_secure_cookie']) || $isHttps;
    $lifetime = (int)($cfg['session_lifetime'] ?? 43200);

    session_name($cfg['session_name'] ?? 'TIP_POS_SESSION');
    session_set_cookie_params([
        'lifetime' => $lifetime,
        'path' => '/',
        'domain' => '',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

function posJsonHeaders() {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-Content-Type-Options: nosniff');
}

function posJsonResponse($data, $statusCode = 200) {
    http_response_code($statusCode);
    posJsonHeaders();
    echo json_encode(['ok' => true, 'data' => $data], JSON_UNESCAPED_UNICODE);
    exit;
}

function posJsonError($message, $statusCode = 400, $extra = []) {
    http_response_code($statusCode);
    posJsonHeaders();
    $payload = array_merge(['ok' => false, 'error' => $message], $extra);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function posGetJsonInput() {
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded)) {
        posJsonError('Invalid JSON request body.', 400);
    }
    return $decoded;
}

function posGetCsrfToken() {
    posStartSession();
    if (empty($_SESSION['pos_csrf_token'])) {
        $_SESSION['pos_csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['pos_csrf_token'];
}

function posRequireCsrf() {
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'GET' || $method === 'HEAD' || $method === 'OPTIONS') {
        return;
    }
    posStartSession();
    $provided = '';
    if (!empty($_SERVER['HTTP_X_CSRF_TOKEN'])) {
        $provided = trim($_SERVER['HTTP_X_CSRF_TOKEN']);
    } elseif (function_exists('getallheaders')) {
        $headers = getallheaders();
        foreach ($headers as $k => $v) {
            if (strtolower($k) === 'x-csrf-token') {
                $provided = trim($v);
                break;
            }
        }
    }
    $expected = $_SESSION['pos_csrf_token'] ?? '';
    if ($expected === '' || $provided === '' || !hash_equals($expected, $provided)) {
        posJsonError('Invalid or missing CSRF token. Please refresh the page.', 403);
    }
}

function posGetCurrentUser() {
    posStartSession();
    return $_SESSION['pos_user'] ?? null;
}

function posIsSuperAdmin() {
    $user = posGetCurrentUser();
    return $user && !empty($user['is_super_admin']);
}

function posGetActiveOutletId($pdo = null) {
    posStartSession();
    $user = posGetCurrentUser();
    if ($user && empty($user['is_super_admin']) && !empty($user['outlet_id'])) {
        return (int)$user['outlet_id'];
    }
    if (!empty($_SESSION['active_outlet_id'])) {
        return (int)$_SESSION['active_outlet_id'];
    }
    return 1;
}

function posGetActiveOutlet($pdo) {
    $id = posGetActiveOutletId($pdo);
    $stmt = $pdo->prepare('SELECT * FROM pos_outlets WHERE id = ? LIMIT 1');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if ($row) {
        $row['id'] = (int)$row['id'];
        $row['is_active'] = (int)$row['is_active'];
        return $row;
    }
    return [
        'id' => 1,
        'slug' => 'italian-pantry',
        'name' => 'The Italian Pantry',
        'tagline' => 'IL BELL FAR NIENTE',
        'logo_url' => '../images/logo-round-png-01 (2).png',
        'invoice_prefix' => 'TIP',
        'instagram_handle' => '@the.italianpantry',
        'is_active' => 1,
    ];
}

function posGetAllOutlets($pdo, $onlyActive = false) {
    $sql = 'SELECT * FROM pos_outlets' . ($onlyActive ? ' WHERE is_active = 1' : '') . ' ORDER BY id ASC';
    $rows = $pdo->query($sql)->fetchAll();
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['is_active'] = (int)$r['is_active'];
    }
    return $rows;
}

function posResolveOutletBySlug($pdo, $slug) {
    $clean = strtolower(trim((string)$slug));
    if ($clean !== '') {
        $st = $pdo->prepare('SELECT * FROM pos_outlets WHERE LOWER(slug) = ? AND is_active = 1 LIMIT 1');
        $st->execute([$clean]);
        $row = $st->fetch();
        if ($row) {
            $row['id'] = (int)$row['id'];
            return $row;
        }
    }
    $fallback = $pdo->query('SELECT * FROM pos_outlets WHERE is_active = 1 ORDER BY id ASC LIMIT 1')->fetch();
    if ($fallback) {
        $fallback['id'] = (int)$fallback['id'];
        return $fallback;
    }
    return null;
}

function posRequireAuth() {
    $user = posGetCurrentUser();
    if (!$user) {
        posJsonError('Authentication required.', 401);
    }
    return $user;
}

function posRequireSuperAdmin() {
    $user = posRequireAuth();
    if (empty($user['is_super_admin'])) {
        posJsonError('The Food Canvas HQ Super Admin access required.', 403);
    }
    return $user;
}

function posAllPermissionKeys() {
    return [
        'dashboard', 'billing', 'tables', 'orders', 'menu', 'recipes',
        'stock', 'roles', 'staff', 'loyalty', 'expenses', 'reports',
        'settings', 'integrations', 'outlets', 'kitchen',
    ];
}

function posGetUserPermissions($pdo, $user) {
    if (!$user) return [];
    if (!empty($user['is_super_admin'])) {
        return posAllPermissionKeys();
    }
    $perms = [];
    if (!empty($user['role_id'])) {
        $st = $pdo->prepare('SELECT permissions_json FROM pos_roles WHERE id = ? LIMIT 1');
        $st->execute([(int)$user['role_id']]);
        $raw = $st->fetchColumn();
        if ($raw) {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) $perms = $decoded;
        }
    }
    if (empty($perms) && !empty($user['role'])) {
        $st = $pdo->prepare('SELECT permissions_json FROM pos_roles WHERE LOWER(name) = LOWER(?) LIMIT 1');
        $st->execute([$user['role']]);
        $raw = $st->fetchColumn();
        if ($raw) {
            $decoded = json_decode($raw, true);
            if (is_array($decoded)) $perms = $decoded;
        }
    }
    // Never grant outlets HQ permission to non-super-admins
    return array_values(array_unique(array_filter(array_map('strval', $perms), function ($p) {
        return $p !== 'outlets';
    })));
}

function posHasPermission($pdo, $perm) {
    $user = posGetCurrentUser();
    if (!$user) return false;
    if (!empty($user['is_super_admin'])) return true;
    $perms = $user['permissions'] ?? posGetUserPermissions($pdo, $user);
    return in_array($perm, $perms, true);
}

function posRequirePermission($pdo, $permList) {
    $user = posRequireAuth();
    if (!empty($user['is_super_admin'])) return $user;
    $list = is_array($permList) ? $permList : [$permList];
    $perms = $user['permissions'] ?? posGetUserPermissions($pdo, $user);
    foreach ($list as $p) {
        if (in_array($p, $perms, true)) return $user;
    }
    posJsonError('You do not have permission to access this module.', 403);
}

function posGetAllSettings($pdo, $outletId = null) {
    $oid = $outletId !== null ? (int)$outletId : posGetActiveOutletId($pdo);
    $outlet = null;
    try {
        $oSt = $pdo->prepare('SELECT name, address, phone, gstin, fssai, invoice_prefix FROM pos_outlets WHERE id = ? LIMIT 1');
        $oSt->execute([$oid]);
        $outlet = $oSt->fetch() ?: null;
    } catch (Exception $e) { /* fallback */ }

    $defaults = [
        'store_name' => $outlet ? $outlet['name'] : 'The Italian Pantry',
        'store_address' => $outlet ? ($outlet['address'] ?? '') : 'Ahmedabad, Gujarat',
        'store_phone' => $outlet ? ($outlet['phone'] ?? '') : '',
        'gstin' => $outlet ? ($outlet['gstin'] ?? '') : '',
        'fssai' => $outlet ? ($outlet['fssai'] ?? '') : '',
        'invoice_prefix' => $outlet ? ($outlet['invoice_prefix'] ?: 'TIP') : 'TIP',
        'default_gst_rate' => '5.00',
        'tax_inclusive' => '0',
        'paper_width' => '80mm',
        'upi_id' => '',
        'receipt_footer' => 'Thank you for dining with us! Visit again.',
        'auto_print_kot' => '0',
        'google_review_url' => '',
        'loyalty_enabled' => '1',
        'loyalty_points_per_100' => '5',
        'loyalty_point_value' => '1.00',
        'webhook_url' => '',
        'razorpay_key_id' => '',
        'swiggy_outlet_id' => '',
        'zomato_outlet_id' => '',
        'tally_enabled' => '0',
    ];
    $stmt = $pdo->prepare('SELECT setting_key, setting_value FROM pos_settings WHERE outlet_id = ?');
    $stmt->execute([$oid]);
    $rows = $stmt->fetchAll();
    foreach ($rows as $row) {
        $defaults[$row['setting_key']] = $row['setting_value'];
    }
    return $defaults;
}

function posGetSetting($pdo, $key, $fallback = '', $outletId = null) {
    $oid = $outletId !== null ? (int)$outletId : posGetActiveOutletId($pdo);
    $stmt = $pdo->prepare('SELECT setting_value FROM pos_settings WHERE outlet_id = ? AND setting_key = ? LIMIT 1');
    $stmt->execute([$oid, $key]);
    $val = $stmt->fetchColumn();
    return ($val !== false && $val !== null) ? $val : $fallback;
}

function posNextCounter($pdo, $series, $outletId = null) {
    // Must be called inside an active transaction for atomic per-outlet sequential numbering
    $oid = $outletId !== null ? (int)$outletId : posGetActiveOutletId($pdo);
    $insert = $pdo->prepare('INSERT IGNORE INTO pos_invoice_counters (outlet_id, series, last_number) VALUES (?, ?, 0)');
    $insert->execute([$oid, $series]);

    $select = $pdo->prepare('SELECT last_number FROM pos_invoice_counters WHERE outlet_id = ? AND series = ? FOR UPDATE');
    $select->execute([$oid, $series]);
    $current = (int)$select->fetchColumn();
    $next = $current + 1;

    $update = $pdo->prepare('UPDATE pos_invoice_counters SET last_number = ? WHERE outlet_id = ? AND series = ?');
    $update->execute([$next, $oid, $series]);

    return $next;
}

function posFinancialYearLabel($timestamp = null) {
    $ts = $timestamp ?? time();
    $year = (int)date('Y', $ts);
    $month = (int)date('n', $ts);
    if ($month >= 4) {
        return $year . '-' . substr((string)($year + 1), -2);
    }
    return ($year - 1) . '-' . substr((string)$year, -2);
}

function posRequireMethod($allowed) {
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($method === 'OPTIONS') {
        http_response_code(200);
        exit;
    }
    $list = is_array($allowed) ? array_map('strtoupper', $allowed) : [strtoupper($allowed)];
    if (!in_array($method, $list, true)) {
        posJsonError('Method not allowed: ' . $method, 405);
    }
    return $method;
}
