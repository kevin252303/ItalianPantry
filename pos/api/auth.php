<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST']);
$pdo = posGetDb();

if ($method === 'GET') {
    $userCount = (int)$pdo->query('SELECT COUNT(*) FROM pos_users')->fetchColumn();
    $user = posGetCurrentUser();
    $csrf = posGetCsrfToken();

    if ($user) {
        $user['permissions'] = posGetUserPermissions($pdo, $user);
        $_SESSION['pos_user']['permissions'] = $user['permissions'];
    }

    $activeOutlet = $user ? posGetActiveOutlet($pdo) : null;
    $outlets = [];
    if ($user) {
        if (!empty($user['is_super_admin'])) {
            $outlets = posGetAllOutlets($pdo, false);
        } elseif ($activeOutlet) {
            $outlets = [$activeOutlet];
        }
    }

    posJsonResponse([
        'companyName' => 'The Food Canvas',
        'authenticated' => $user !== null,
        'setupRequired' => $userCount === 0,
        'user' => $user,
        'activeOutlet' => $activeOutlet,
        'outlets' => $outlets,
        'csrfToken' => $csrf,
    ]);
}

$action = $_GET['action'] ?? '';
$body = posGetJsonInput();

if ($action === 'setup') {
    $userCount = (int)$pdo->query('SELECT COUNT(*) FROM pos_users')->fetchColumn();
    if ($userCount > 0) {
        posJsonError('Initial setup is already completed. Please log in.', 403);
    }

    $username = trim($body['username'] ?? 'admin');
    $displayName = trim($body['display_name'] ?? 'Food Canvas Admin');
    $password = (string)($body['password'] ?? '');

    if (strlen($username) < 3) posJsonError('Username must be at least 3 characters.');
    if (strlen($password) < 6) posJsonError('Password must be at least 6 characters.');

    $hash = password_hash($password, PASSWORD_DEFAULT);
    $stmt = $pdo->prepare('INSERT INTO pos_users (username, display_name, password_hash, role, outlet_id, is_super_admin, is_active) VALUES (?, ?, ?, ?, NULL, 1, 1)');
    $stmt->execute([$username, $displayName ?: 'Food Canvas Admin', $hash, 'admin']);

    posStartSession();
    session_regenerate_id(true);
    $_SESSION['pos_user'] = [
        'id' => (int)$pdo->lastInsertId(),
        'username' => $username,
        'display_name' => $displayName ?: 'Food Canvas Admin',
        'role' => 'admin',
        'role_id' => null,
        'outlet_id' => null,
        'is_super_admin' => 1,
        'permissions' => posAllPermissionKeys(),
    ];
    $_SESSION['active_outlet_id'] = 1;
    $_SESSION['pos_csrf_token'] = bin2hex(random_bytes(32));

    posJsonResponse([
        'companyName' => 'The Food Canvas',
        'user' => $_SESSION['pos_user'],
        'activeOutlet' => posGetActiveOutlet($pdo),
        'outlets' => posGetAllOutlets($pdo, false),
        'csrfToken' => $_SESSION['pos_csrf_token'],
    ], 201);
}

if ($action === 'login') {
    $username = trim($body['username'] ?? '');
    $password = (string)($body['password'] ?? '');
    if ($username === '' || $password === '') {
        posJsonError('Please enter both username and password.', 400);
    }

    $stmt = $pdo->prepare('SELECT id, username, display_name, password_hash, role, role_id, outlet_id, is_super_admin, is_active FROM pos_users WHERE username = ? LIMIT 1');
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if (!$user || !(int)$user['is_active'] || !password_verify($password, $user['password_hash'])) {
        posJsonError('Invalid username or password.', 401);
    }

    $isSuper = !empty($user['is_super_admin']) ? 1 : 0;
    $userOutletId = $user['outlet_id'] !== null ? (int)$user['outlet_id'] : null;
    $roleId = $user['role_id'] !== null ? (int)$user['role_id'] : null;
    $sessionPayload = [
        'id' => (int)$user['id'],
        'username' => $user['username'],
        'display_name' => $user['display_name'],
        'role' => $user['role'],
        'role_id' => $roleId,
        'outlet_id' => $userOutletId,
        'is_super_admin' => $isSuper,
    ];
    $sessionPayload['permissions'] = posGetUserPermissions($pdo, $sessionPayload);

    posStartSession();
    session_regenerate_id(true);
    $_SESSION['pos_user'] = $sessionPayload;
    $_SESSION['active_outlet_id'] = $isSuper ? 1 : ($userOutletId ?: 1);
    $_SESSION['pos_csrf_token'] = bin2hex(random_bytes(32));

    $activeOutlet = posGetActiveOutlet($pdo);
    posJsonResponse([
        'companyName' => 'The Food Canvas',
        'user' => $_SESSION['pos_user'],
        'activeOutlet' => $activeOutlet,
        'outlets' => $isSuper ? posGetAllOutlets($pdo, false) : [$activeOutlet],
        'csrfToken' => $_SESSION['pos_csrf_token'],
    ]);
}

if ($action === 'switch_outlet') {
    posRequireSuperAdmin();
    posRequireCsrf();
    $outletId = (int)($body['outlet_id'] ?? 0);
    $st = $pdo->prepare('SELECT * FROM pos_outlets WHERE id = ? LIMIT 1');
    $st->execute([$outletId]);
    $target = $st->fetch();
    if (!$target) {
        posJsonError('Outlet not found.', 404);
    }
    posStartSession();
    $_SESSION['active_outlet_id'] = (int)$target['id'];
    $target['id'] = (int)$target['id'];
    $target['is_active'] = (int)$target['is_active'];
    posJsonResponse([
        'activeOutlet' => $target,
        'outlets' => posGetAllOutlets($pdo, false),
    ]);
}

if ($action === 'logout') {
    posRequireCsrf();
    posStartSession();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
    }
    session_destroy();
    posJsonResponse(['loggedOut' => true]);
}

if ($action === 'change_password') {
    $sessionUser = posRequireAuth();
    posRequireCsrf();

    $currentPassword = (string)($body['current_password'] ?? '');
    $newPassword = (string)($body['new_password'] ?? '');
    if (strlen($newPassword) < 6) posJsonError('New password must be at least 6 characters.');

    $stmt = $pdo->prepare('SELECT password_hash FROM pos_users WHERE id = ? LIMIT 1');
    $stmt->execute([$sessionUser['id']]);
    $hash = $stmt->fetchColumn();
    if (!$hash || !password_verify($currentPassword, $hash)) {
        posJsonError('Current password is incorrect.', 400);
    }
    $pdo->prepare('UPDATE pos_users SET password_hash = ? WHERE id = ?')->execute([password_hash($newPassword, PASSWORD_DEFAULT), $sessionUser['id']]);
    posJsonResponse(['updated' => true]);
}

posJsonError('Unknown auth action.', 400);
