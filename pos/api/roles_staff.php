<?php
require_once dirname(__DIR__) . '/includes/db.php';

$method = posRequireMethod(['GET', 'POST', 'PUT', 'DELETE']);
$pdo = posGetDb();
$currentUser = posRequirePermission($pdo, ['roles', 'staff']);
$isSuper = !empty($currentUser['is_super_admin']);
$outletId = posGetActiveOutletId($pdo);

$entity = $_GET['entity'] ?? 'roles';

function posFetchRoles($pdo) {
    $rows = $pdo->query('SELECT * FROM pos_roles ORDER BY is_system DESC, name ASC')->fetchAll();
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['is_system'] = (int)$r['is_system'];
        $r['permissions'] = json_decode($r['permissions_json'] ?: '[]', true) ?: [];
        unset($r['permissions_json']);
    }
    return $rows;
}

function posFetchStaff($pdo, $outletId, $isSuper) {
    $sql = 'SELECT u.id, u.username, u.display_name, u.phone, u.role, u.role_id, u.outlet_id, u.is_super_admin, u.join_date, u.is_active, u.created_at,
                   r.name AS role_name, o.name AS outlet_name
            FROM pos_users u
            LEFT JOIN pos_roles r ON r.id = u.role_id
            LEFT JOIN pos_outlets o ON o.id = u.outlet_id';
    if ($isSuper) {
        $sql .= ' ORDER BY u.is_active DESC, u.display_name ASC';
        $rows = $pdo->query($sql)->fetchAll();
    } else {
        $sql .= ' WHERE u.outlet_id = ? AND u.is_super_admin = 0 ORDER BY u.is_active DESC, u.display_name ASC';
        $st = $pdo->prepare($sql);
        $st->execute([(int)$outletId]);
        $rows = $st->fetchAll();
    }
    foreach ($rows as &$u) {
        $u['id'] = (int)$u['id'];
        $u['role_id'] = $u['role_id'] !== null ? (int)$u['role_id'] : null;
        $u['outlet_id'] = $u['outlet_id'] !== null ? (int)$u['outlet_id'] : null;
        $u['is_super_admin'] = (int)($u['is_super_admin'] ?? 0);
        $u['is_active'] = (int)$u['is_active'];
    }
    return $rows;
}

if ($method === 'GET') {
    posJsonResponse([
        'roles' => posFetchRoles($pdo),
        'staff' => posFetchStaff($pdo, $outletId, $isSuper),
    ]);
}

posRequireCsrf();
$body = posGetJsonInput();

if ($entity === 'roles') {
    if (!$isSuper) {
        posJsonError('Only The Food Canvas Super Admin can modify roles.', 403);
    }
    if ($method === 'POST') {
        $name = trim((string)($body['name'] ?? ''));
        $desc = trim((string)($body['description'] ?? ''));
        $perms = is_array($body['permissions'] ?? null) ? array_values(array_unique(array_map('strval', $body['permissions']))) : [];
        if ($name === '') posJsonError('Role name is required.');
        try {
            $stmt = $pdo->prepare('INSERT INTO pos_roles (name, description, permissions_json, is_system) VALUES (?, ?, ?, 0)');
            $stmt->execute([substr($name, 0, 60), substr($desc, 0, 200), json_encode($perms)]);
        } catch (PDOException $e) {
            posJsonError('Role already exists.', 409);
        }
        posJsonResponse(['roles' => posFetchRoles($pdo)], 201);
    }
    if ($method === 'PUT') {
        $id = (int)($body['id'] ?? 0);
        $name = trim((string)($body['name'] ?? ''));
        $desc = trim((string)($body['description'] ?? ''));
        $perms = is_array($body['permissions'] ?? null) ? array_values(array_unique(array_map('strval', $body['permissions']))) : [];
        if ($id <= 0 || $name === '') posJsonError('Valid role ID and name required.');
        $stmt = $pdo->prepare('UPDATE pos_roles SET name = ?, description = ?, permissions_json = ? WHERE id = ?');
        $stmt->execute([substr($name, 0, 60), substr($desc, 0, 200), json_encode($perms), $id]);
        posJsonResponse(['roles' => posFetchRoles($pdo)]);
    }
    if ($method === 'DELETE') {
        $id = (int)($_GET['id'] ?? $body['id'] ?? 0);
        $stmt = $pdo->prepare('SELECT is_system FROM pos_roles WHERE id = ?');
        $stmt->execute([$id]);
        $isSys = $stmt->fetchColumn();
        if ($isSys === false) posJsonError('Role not found.', 404);
        if ((int)$isSys === 1) posJsonError('System roles cannot be deleted.', 409);
        $pdo->prepare('DELETE FROM pos_roles WHERE id = ?')->execute([$id]);
        posJsonResponse(['roles' => posFetchRoles($pdo)]);
    }
}

if ($entity === 'staff') {
    if ($method === 'POST') {
        $username = trim((string)($body['username'] ?? ''));
        $displayName = trim((string)($body['display_name'] ?? ''));
        $phone = trim((string)($body['phone'] ?? ''));
        $password = (string)($body['password'] ?? '');
        $roleId = !empty($body['role_id']) ? (int)$body['role_id'] : null;
        $joinDate = !empty($body['join_date']) ? $body['join_date'] : date('Y-m-d');

        if (strlen($username) < 3) posJsonError('Username must be at least 3 characters.');
        if ($displayName === '') posJsonError('Display name is required.');
        if (strlen($password) < 6) posJsonError('Password must be at least 6 characters.');

        $roleName = 'staff';
        if ($roleId) {
            $rStmt = $pdo->prepare('SELECT name FROM pos_roles WHERE id = ?');
            $rStmt->execute([$roleId]);
            $rn = $rStmt->fetchColumn();
            if ($rn) $roleName = strtolower($rn);
        }

        try {
            $stmt = $pdo->prepare(
                'INSERT INTO pos_users (username, display_name, phone, password_hash, role, role_id, outlet_id, is_super_admin, join_date, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 1)'
            );
            $stmt->execute([
                substr($username, 0, 60),
                substr($displayName, 0, 100),
                substr($phone, 0, 30),
                password_hash($password, PASSWORD_DEFAULT),
                $roleName,
                $roleId,
                ($isSuper && !empty($body['outlet_id'])) ? (int)$body['outlet_id'] : $outletId,
                $joinDate,
            ]);
        } catch (PDOException $e) {
            posJsonError('Username already exists.', 409);
        }
        posJsonResponse(['staff' => posFetchStaff($pdo, $outletId, $isSuper)], 201);
    }

    if ($method === 'PUT') {
        $id = (int)($body['id'] ?? 0);
        if ($id <= 0) posJsonError('Valid staff ID required.');
        if (!$isSuper) {
            $chk = $pdo->prepare('SELECT outlet_id, is_super_admin FROM pos_users WHERE id = ? LIMIT 1');
            $chk->execute([$id]);
            $target = $chk->fetch();
            if (!$target || !empty($target['is_super_admin']) || (int)$target['outlet_id'] !== (int)$outletId) {
                posJsonError('You can only manage staff assigned to your own outlet.', 403);
            }
        }
        $displayName = trim((string)($body['display_name'] ?? ''));
        $phone = trim((string)($body['phone'] ?? ''));
        $roleId = !empty($body['role_id']) ? (int)$body['role_id'] : null;
        $isActive = isset($body['is_active']) ? (!empty($body['is_active']) ? 1 : 0) : 1;

        $roleName = 'staff';
        if ($roleId) {
            $rStmt = $pdo->prepare('SELECT name FROM pos_roles WHERE id = ?');
            $rStmt->execute([$roleId]);
            $rn = $rStmt->fetchColumn();
            if ($rn) $roleName = strtolower($rn);
        }

        $stmt = $pdo->prepare('UPDATE pos_users SET display_name = ?, phone = ?, role = ?, role_id = ?, is_active = ? WHERE id = ?');
        $stmt->execute([substr($displayName, 0, 100), substr($phone, 0, 30), $roleName, $roleId, $isActive, $id]);

        if (!empty($body['password']) && strlen((string)$body['password']) >= 6) {
            $pdo->prepare('UPDATE pos_users SET password_hash = ? WHERE id = ?')->execute([password_hash((string)$body['password'], PASSWORD_DEFAULT), $id]);
        }
        posJsonResponse(['staff' => posFetchStaff($pdo, $outletId, $isSuper)]);
    }
}

posJsonError('Unknown roles/staff action.', 400);
