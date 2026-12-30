// The Italian Pantry POS - Management Console (Roles, Staff, Recipes, Stock, HR, Loyalty, Expenses, Integrations)

document.addEventListener('DOMContentLoaded', function() {
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    let cachedRoles = [];
    let cachedMenu = [];
    let cachedIngredients = [];
    let activePanel = 'mgrRoles';

    function esc(s) {
        const d = document.createElement('div');
        d.textContent = s == null ? '' : String(s);
        return d.innerHTML;
    }

    function money(n) {
        return '₹' + (Number(n) || 0).toFixed(2);
    }

    function toast(msg, type = 'info') {
        const c = $('#toastContainer');
        if (!c) return;
        const el = document.createElement('div');
        el.className = 'toast ' + type;
        el.textContent = msg;
        c.appendChild(el);
        setTimeout(() => el.remove(), 3000);
    }

    async function getCsrf() {
        const res = await fetch('api/auth.php', { credentials: 'same-origin' });
        const json = await res.json();
        return (json.ok && json.data && json.data.csrfToken) ? json.data.csrfToken : '';
    }

    async function mApi(endpoint, opts = {}) {
        const method = (opts.method || 'GET').toUpperCase();
        const headers = {};
        if (method !== 'GET' && method !== 'HEAD') {
            headers['Content-Type'] = 'application/json';
            headers['X-CSRF-Token'] = await getCsrf();
        }
        const res = await fetch('api/' + endpoint, {
            method,
            headers,
            credentials: 'same-origin',
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
            throw new Error(json.error || ('Request failed (' + res.status + ')'));
        }
        return json.data;
    }

    function fmtToday() {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    function fmtMonth() {
        return fmtToday().slice(0, 7);
    }

    // Sidebar navigation inside Manage tab
    $$('.mgr-nav-item').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (btn.dataset.mgrGo) {
                const topTabBtn = document.querySelector('.nav-tab[data-tab="' + btn.dataset.mgrGo + '"]');
                if (topTabBtn) topTabBtn.click();
                return;
            }
            const panelId = btn.dataset.mgrPanel;
            if (!panelId) return;
            activePanel = panelId;
            $$('.mgr-nav-item[data-mgr-panel]').forEach((b) => b.classList.toggle('active', b === btn));
            $$('.mgr-panel').forEach((p) => p.classList.toggle('active', p.id === panelId));
            loadActivePanel();
        });
    });

    const manageTabBtn = document.querySelector('.nav-tab[data-tab="manageTab"]');
    if (manageTabBtn) {
        manageTabBtn.addEventListener('click', () => {
            if ($('#expDate') && !$('#expDate').value) $('#expDate').value = fmtToday();
            if ($('#expMonth') && !$('#expMonth').value) $('#expMonth').value = fmtMonth();
            // Ensure first visible sidebar panel is activated (respects role permissions)
            const currentBtn = document.querySelector('.mgr-nav-item[data-mgr-panel="' + activePanel + '"]');
            if (!currentBtn || currentBtn.classList.contains('hidden')) {
                const firstVis = Array.from($$('.mgr-nav-item[data-mgr-panel]')).find((b) => !b.classList.contains('hidden'));
                if (firstVis) {
                    activePanel = firstVis.dataset.mgrPanel;
                    $$('.mgr-nav-item[data-mgr-panel]').forEach((b) => b.classList.toggle('active', b === firstVis));
                    $$('.mgr-panel').forEach((p) => p.classList.toggle('active', p.id === activePanel));
                }
            }
            loadActivePanel();
        });
    }

    async function loadActivePanel() {
        try {
            if (activePanel === 'mgrOutlets') await loadOutletsHq();
            if (activePanel === 'mgrRoles' || activePanel === 'mgrStaff') await loadRolesAndStaff();
            if (activePanel === 'mgrStock' || activePanel === 'mgrRecipes') await loadInventoryAndRecipes();
            if (activePanel === 'mgrLoyalty') await loadLoyalty();
            if (activePanel === 'mgrExpenses') await loadExpenses();
            if (activePanel === 'mgrIntegration') await loadIntegrations();
        } catch (err) {
            toast(err.message, 'error');
        }
    }

    // -----------------------------------------------------------------------
    // 0. The Food Canvas — Outlets & HQ Summary
    // -----------------------------------------------------------------------
    async function loadOutletsHq() {
        const data = await mApi('outlets.php?action=hq_summary&date=' + encodeURIComponent(fmtToday()));
        const t = data.totals || {};
        $('#hqKpis').innerHTML =
            '<div class="mgr-kpi-box"><span>Total Outlets</span><strong>' + (t.outlets || 0) + '</strong></div>' +
            '<div class="mgr-kpi-box" style="border-left-color:#16a34a;"><span>Combined Revenue Today</span><strong>' + money(t.revenue) + '</strong></div>' +
            '<div class="mgr-kpi-box" style="border-left-color:#f59e0b;"><span>Combined Orders Today</span><strong>' + (t.orders || 0) + '</strong></div>' +
            '<div class="mgr-kpi-box" style="border-left-color:#6366f1;"><span>Combined GST Today</span><strong>' + money(t.tax) + '</strong></div>';

        $('#mgrOutletsBody').innerHTML = (data.outlets || []).map((o) => (
            '<tr>' +
                '<td><strong>' + esc(o.name) + '</strong></td>' +
                '<td><code>' + esc(o.slug) + '</code></td>' +
                '<td><span class="mgr-pill blue">' + esc(o.invoice_prefix) + '</span></td>' +
                '<td>' + o.tables + '</td>' +
                '<td>' + o.open_orders + '</td>' +
                '<td>' + o.settled_orders + '</td>' +
                '<td class="text-right"><strong>' + money(o.revenue) + '</strong></td>' +
                '<td class="text-right"><button type="button" class="mgr-btn-sm ok" data-switch-outlet="' + o.id + '">Open</button></td>' +
            '</tr>'
        )).join('');

        $('#mgrOutletsBody').querySelectorAll('[data-switch-outlet]').forEach((b) => {
            b.addEventListener('click', () => {
                const sel = document.querySelector('#outletSwitcher');
                if (sel) {
                    sel.value = b.dataset.switchOutlet;
                    sel.dispatchEvent(new Event('change'));
                }
            });
        });
    }

    const PERM_OPTIONS = [
        { value: 'dashboard', label: 'Dashboard' },
        { value: 'billing', label: 'Billing' },
        { value: 'tables', label: 'Tables' },
        { value: 'orders', label: 'Orders' },
        { value: 'menu', label: 'Menu' },
        { value: 'recipes', label: 'Recipes' },
        { value: 'stock', label: 'Stock Management' },
        { value: 'roles', label: 'Roles' },
        { value: 'staff', label: 'Staff' },
        { value: 'loyalty', label: 'Loyalty CRM' },
        { value: 'expenses', label: 'Expenses' },
        { value: 'reports', label: 'Reports' },
        { value: 'settings', label: 'Settings' },
        { value: 'integrations', label: 'Integrations' },
        { value: 'kitchen', label: 'Kitchen Display' },
    ];

    if ($('#btnAddOutlet')) {
        $('#btnAddOutlet').addEventListener('click', () => {
            window.posOpenFormModal({
                title: 'Add New Outlet (The Food Canvas)',
                submitLabel: 'Create Outlet',
                fields: [
                    { name: 'name', label: 'Outlet Name', placeholder: 'e.g. Canvas Coffee Bar', required: true },
                    {
                        type: 'row',
                        fields: [
                            { name: 'invoice_prefix', label: 'GST Invoice Prefix', placeholder: 'e.g. CCB', required: true },
                            { name: 'phone', label: 'Phone', placeholder: 'Optional' },
                        ],
                    },
                    { name: 'address', label: 'Address', placeholder: 'Ahmedabad, Gujarat' },
                    {
                        type: 'row',
                        fields: [
                            { name: 'gstin', label: 'GSTIN', placeholder: 'Optional' },
                            { name: 'instagram_handle', label: 'Instagram Handle', placeholder: '@brand' },
                        ],
                    },
                ],
                onSubmit: async (vals) => {
                    await mApi('outlets.php', {
                        method: 'POST',
                        body: {
                            name: vals.name.trim(),
                            invoice_prefix: vals.invoice_prefix.trim(),
                            phone: vals.phone.trim(),
                            address: vals.address.trim(),
                            gstin: vals.gstin.trim(),
                            instagram_handle: vals.instagram_handle.trim(),
                        },
                    });
                    toast('New outlet created! Reloading switcher...', 'success');
                    setTimeout(() => window.location.reload(), 500);
                },
            });
        });
    }

    // -----------------------------------------------------------------------
    // 1. Roles & 2. Staff
    // -----------------------------------------------------------------------
    async function loadRolesAndStaff() {
        const data = await mApi('roles_staff.php');
        cachedRoles = data.roles || [];
        const staff = data.staff || [];

        $('#mgrRolesBody').innerHTML = cachedRoles.map((r) => (
            '<tr>' +
                '<td><strong>' + esc(r.name) + '</strong>' + (r.is_system ? ' <span class="mgr-pill blue">System</span>' : '') + '</td>' +
                '<td>' + esc(r.description || '-') + '</td>' +
                '<td>' + (r.permissions || []).map((p) => '<span class="mgr-pill silver" style="margin:1px;">' + esc(p) + '</span>').join('') + '</td>' +
                '<td class="text-right">' +
                    (r.is_system ? '' : '<button type="button" class="mgr-btn-sm danger" data-del-role="' + r.id + '">Delete</button>') +
                '</td>' +
            '</tr>'
        )).join('');

        $('#mgrRolesBody').querySelectorAll('[data-del-role]').forEach((b) => {
            b.addEventListener('click', async () => {
                if (!(await window.posConfirm('Delete Role', 'Delete this custom role?'))) return;
                await mApi('roles_staff.php?entity=roles&id=' + b.dataset.delRole, { method: 'DELETE' });
                toast('Role deleted.', 'success');
                loadRolesAndStaff();
            });
        });

        $('#mgrStaffBody').innerHTML = staff.map((u) => (
            '<tr>' +
                '<td><strong>' + esc(u.display_name) + '</strong></td>' +
                '<td>' + esc(u.username) + '</td>' +
                '<td><span class="mgr-pill blue">' + esc(u.role_name || u.role) + '</span></td>' +
                '<td>' + esc(u.phone || '-') + '</td>' +
                '<td><span class="mgr-pill ' + (u.is_active ? 'ok' : 'critical') + '">' + (u.is_active ? 'Active' : 'Inactive') + '</span></td>' +
                '<td class="text-right">' +
                    '<button type="button" class="mgr-btn-sm" data-toggle-staff="' + u.id + '" data-cur="' + u.is_active + '" data-name="' + esc(u.display_name) + '" data-phone="' + esc(u.phone || '') + '" data-role-id="' + (u.role_id || '') + '">' + (u.is_active ? 'Disable' : 'Enable') + '</button>' +
                '</td>' +
            '</tr>'
        )).join('');

        $('#mgrStaffBody').querySelectorAll('[data-toggle-staff]').forEach((b) => {
            b.addEventListener('click', async () => {
                await mApi('roles_staff.php?entity=staff', {
                    method: 'PUT',
                    body: {
                        id: Number(b.dataset.toggleStaff),
                        display_name: b.dataset.name,
                        phone: b.dataset.phone,
                        role_id: b.dataset.roleId ? Number(b.dataset.roleId) : null,
                        is_active: b.dataset.cur === '1' ? 0 : 1,
                    },
                });
                toast('Staff status updated.', 'success');
                loadRolesAndStaff();
            });
        });
    }

    $('#btnAddRole').addEventListener('click', () => {
        window.posOpenFormModal({
            title: 'Add Custom Role',
            submitLabel: 'Create Role',
            fields: [
                { name: 'name', label: 'Role Name', placeholder: 'e.g. Supervisor', required: true },
                { name: 'description', label: 'Description', placeholder: 'Short role summary' },
                {
                    type: 'checkboxes',
                    name: 'permissions',
                    label: 'Module Permissions',
                    value: ['dashboard', 'billing', 'tables', 'orders'],
                    options: PERM_OPTIONS,
                },
            ],
            onSubmit: async (vals) => {
                await mApi('roles_staff.php?entity=roles', {
                    method: 'POST',
                    body: {
                        name: vals.name.trim(),
                        description: vals.description.trim() || 'Custom role',
                        permissions: vals.permissions || [],
                    },
                });
                toast('Role created!', 'success');
                loadRolesAndStaff();
            },
        });
    });

    $('#btnAddStaff').addEventListener('click', async () => {
        if (!cachedRoles.length) await loadRolesAndStaff();
        const roleOpts = cachedRoles.map((r) => ({ value: String(r.id), label: r.name }));
        let outletList = [];
        try {
            const oData = await mApi('outlets.php');
            outletList = oData.outlets || [];
        } catch (e) { /* ignore */ }
        const outletOpts = outletList.map((o) => ({ value: String(o.id), label: o.name }));

        const fields = [
            {
                type: 'row',
                fields: [
                    { name: 'display_name', label: 'Full Name', placeholder: 'e.g. Amit Joshi', required: true },
                    { name: 'phone', label: 'Phone Number', placeholder: '10-digit mobile' },
                ],
            },
            {
                type: 'row',
                fields: [
                    { name: 'username', label: 'Login Username', placeholder: 'Min 3 characters', required: true },
                    { name: 'password', type: 'password', label: 'Initial Password', placeholder: 'Min 6 characters', required: true },
                ],
            },
            {
                type: 'row',
                fields: [
                    { name: 'role_id', type: 'select', label: 'Role', value: roleOpts[0] ? roleOpts[0].value : '', options: roleOpts, required: true },
                    ...(outletOpts.length > 1
                        ? [{ name: 'outlet_id', type: 'select', label: 'Assigned Outlet', value: outletOpts[0].value, options: outletOpts, required: true }]
                        : []),
                ],
            },
        ];

        window.posOpenFormModal({
            title: 'Add Staff Account',
            submitLabel: 'Create Staff',
            fields,
            onSubmit: async (vals) => {
                await mApi('roles_staff.php?entity=staff', {
                    method: 'POST',
                    body: {
                        display_name: vals.display_name.trim(),
                        username: vals.username.trim(),
                        password: vals.password,
                        phone: vals.phone.trim(),
                        role_id: vals.role_id ? Number(vals.role_id) : null,
                        outlet_id: vals.outlet_id ? Number(vals.outlet_id) : undefined,
                    },
                });
                toast('Staff member added!', 'success');
                loadRolesAndStaff();
            },
        });
    });

    // -----------------------------------------------------------------------
    // 3. Stock Management & 4. Recipes
    // -----------------------------------------------------------------------
    async function loadInventoryAndRecipes() {
        const [inv, menu] = await Promise.all([
            mApi('inventory.php'),
            mApi('menu.php?include_unavailable=1'),
        ]);
        cachedIngredients = inv.ingredients || [];
        cachedMenu = menu.items || [];
        const recipes = inv.recipes || [];
        const moves = inv.movements || [];

        const lowCount = cachedIngredients.filter((i) => i.stock_status === 'low').length;
        const critCount = cachedIngredients.filter((i) => i.stock_status === 'critical').length;
        const totalVal = cachedIngredients.reduce((s, i) => s + i.current_stock * i.unit_cost, 0);

        $('#stockKpis').innerHTML =
            '<div class="mgr-kpi-box"><span>Ingredients</span><strong>' + cachedIngredients.length + '</strong></div>' +
            '<div class="mgr-kpi-box" style="border-left-color:#f59e0b;"><span>Low Stock</span><strong>' + lowCount + '</strong></div>' +
            '<div class="mgr-kpi-box" style="border-left-color:#ef4444;"><span>Out / Critical</span><strong>' + critCount + '</strong></div>' +
            '<div class="mgr-kpi-box" style="border-left-color:#16a34a;"><span>Stock Value</span><strong>' + money(totalVal) + '</strong></div>';

        $('#mgrStockBody').innerHTML = cachedIngredients.map((i) => (
            '<tr>' +
                '<td><strong>' + esc(i.name) + '</strong></td>' +
                '<td><strong>' + i.current_stock + ' ' + esc(i.unit) + '</strong></td>' +
                '<td>' + i.min_stock + ' ' + esc(i.unit) + '</td>' +
                '<td>' + money(i.unit_cost) + ' / ' + esc(i.unit) + '</td>' +
                '<td><span class="mgr-pill ' + i.stock_status + '">' + i.stock_status.toUpperCase() + '</span></td>' +
                '<td class="text-right">' +
                    '<button type="button" class="mgr-btn-sm ok" data-stock-in="' + i.id + '" data-name="' + esc(i.name) + '">+ Stock</button>' +
                    '<button type="button" class="mgr-btn-sm warn" data-stock-waste="' + i.id + '" data-name="' + esc(i.name) + '">Waste</button>' +
                    '<button type="button" class="mgr-btn-sm danger" data-del-ing="' + i.id + '">Del</button>' +
                '</td>' +
            '</tr>'
        )).join('') || '<tr><td colspan="6" class="muted-text">No ingredients yet.</td></tr>';

        $('#mgrStockBody').querySelectorAll('[data-stock-in]').forEach((b) => {
            b.addEventListener('click', () => {
                window.posOpenFormModal({
                    title: 'Add Stock — ' + b.dataset.name,
                    submitLabel: 'Add Stock',
                    fields: [
                        {
                            type: 'row',
                            fields: [
                                { name: 'qty', type: 'number', label: 'Quantity to Add', min: 0.001, step: 'any', required: true },
                                { name: 'unit_cost', type: 'number', label: 'Unit Cost ₹ (optional)', min: 0, step: 'any', placeholder: 'Keep current' },
                            ],
                        },
                        { name: 'note', label: 'Note / Supplier', value: 'Restock' },
                    ],
                    onSubmit: async (vals) => {
                        await mApi('inventory.php?entity=stock&action=move', {
                            method: 'POST',
                            body: {
                                ingredient_id: Number(b.dataset.stockIn),
                                change_type: 'purchase',
                                qty: Number(vals.qty),
                                unit_cost: vals.unit_cost !== '' ? Number(vals.unit_cost) : undefined,
                                note: vals.note.trim(),
                            },
                        });
                        toast('Stock added!', 'success');
                        loadInventoryAndRecipes();
                    },
                });
            });
        });

        $('#mgrStockBody').querySelectorAll('[data-stock-waste]').forEach((b) => {
            b.addEventListener('click', () => {
                window.posOpenFormModal({
                    title: 'Log Waste — ' + b.dataset.name,
                    submitLabel: 'Log Waste',
                    fields: [
                        { name: 'qty', type: 'number', label: 'Waste / Spoilage Quantity', min: 0.001, step: 'any', required: true },
                        { name: 'note', label: 'Reason', value: 'Spoilage', required: true },
                    ],
                    onSubmit: async (vals) => {
                        await mApi('inventory.php?entity=stock&action=move', {
                            method: 'POST',
                            body: {
                                ingredient_id: Number(b.dataset.stockWaste),
                                change_type: 'waste',
                                qty: Number(vals.qty),
                                note: vals.note.trim(),
                            },
                        });
                        toast('Waste logged.', 'info');
                        loadInventoryAndRecipes();
                    },
                });
            });
        });

        $('#mgrStockBody').querySelectorAll('[data-del-ing]').forEach((b) => {
            b.addEventListener('click', async () => {
                if (!(await window.posConfirm('Delete Ingredient', 'Delete this ingredient and unlink it from recipes?'))) return;
                await mApi('inventory.php?entity=stock&id=' + b.dataset.delIng, { method: 'DELETE' });
                toast('Ingredient deleted.', 'success');
                loadInventoryAndRecipes();
            });
        });

        $('#mgrMovesBody').innerHTML = moves.map((m) => (
            '<tr>' +
                '<td>' + esc((m.created_at || '').slice(0, 16)) + '</td>' +
                '<td>' + esc(m.ingredient_name) + '</td>' +
                '<td><span class="mgr-pill ' + (m.qty_delta >= 0 ? 'ok' : 'low') + '">' + esc(m.change_type) + '</span></td>' +
                '<td><strong>' + (m.qty_delta >= 0 ? '+' : '') + m.qty_delta + ' ' + esc(m.unit) + '</strong></td>' +
                '<td>' + esc(m.note || '-') + '</td>' +
            '</tr>'
        )).join('') || '<tr><td colspan="5" class="muted-text">No stock movements recorded yet.</td></tr>';

        // Recipes selects
        $('#recMenuSelect').innerHTML = cachedMenu.map((m) => '<option value="' + m.id + '">' + esc(m.name) + ' (' + money(m.price) + ')</option>').join('');
        $('#recIngSelect').innerHTML = cachedIngredients.map((i) => '<option value="' + i.id + '">' + esc(i.name) + ' (' + esc(i.unit) + ')</option>').join('');

        $('#mgrRecipesList').innerHTML = recipes.map((r) => {
            const margin = r.menu_price > 0 ? Math.round(((r.menu_price - r.total_cost) / r.menu_price) * 100) : 0;
            return (
                '<div class="mgr-recipe-card">' +
                    '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.45rem;">' +
                        '<strong>' + esc(r.menu_item_name) + '</strong>' +
                        '<span class="mgr-pill ok">' + margin + '% margin</span>' +
                    '</div>' +
                    '<div style="font-size:0.78rem; color:#64748b; margin-bottom:0.45rem;">Sell: ' + money(r.menu_price) + ' · Cost: ' + money(r.total_cost) + '</div>' +
                    '<ul style="list-style:none; padding:0; font-size:0.83rem;">' +
                        r.ingredients.map((ing) => (
                            '<li style="display:flex; justify-content:space-between; padding:0.2rem 0; border-bottom:1px dashed #e2e8f0;">' +
                                '<span>' + esc(ing.ingredient_name) + ' — ' + ing.qty_per_serving + ' ' + esc(ing.unit) + '</span>' +
                                '<span>' + money(ing.line_cost) + ' <button type="button" class="mgr-btn-sm danger" data-del-rec="' + ing.id + '">&times;</button></span>' +
                            '</li>'
                        )).join('') +
                    '</ul>' +
                '</div>'
            );
        }).join('') || '<div class="mgr-card"><p class="muted-text">No recipes linked yet. Pick a dish and ingredient above to start.</p></div>';

        $('#mgrRecipesList').querySelectorAll('[data-del-rec]').forEach((b) => {
            b.addEventListener('click', async () => {
                await mApi('inventory.php?entity=recipe&id=' + b.dataset.delRec, { method: 'DELETE' });
                toast('Ingredient removed from recipe.', 'success');
                loadInventoryAndRecipes();
            });
        });
    }

    $('#btnAddIngredient').addEventListener('click', () => {
        window.posOpenFormModal({
            title: 'Add Raw Ingredient',
            submitLabel: 'Add Ingredient',
            fields: [
                {
                    type: 'row',
                    fields: [
                        { name: 'name', label: 'Ingredient Name', placeholder: 'e.g. Truffle Oil', required: true },
                        { name: 'unit', type: 'select', label: 'Unit', value: 'g', options: ['g', 'kg', 'ml', 'L', 'pcs'], required: true },
                    ],
                },
                {
                    type: 'row',
                    fields: [
                        { name: 'current_stock', type: 'number', label: 'Opening Stock', value: '0', min: 0, step: 'any', required: true },
                        { name: 'min_stock', type: 'number', label: 'Low Stock Alert Level', value: '100', min: 0, step: 'any', required: true },
                    ],
                },
                { name: 'unit_cost', type: 'number', label: 'Cost per Unit (₹)', value: '1', min: 0, step: 'any', required: true },
            ],
            onSubmit: async (vals) => {
                await mApi('inventory.php?entity=stock', {
                    method: 'POST',
                    body: {
                        name: vals.name.trim(),
                        unit: vals.unit,
                        current_stock: Number(vals.current_stock) || 0,
                        min_stock: Number(vals.min_stock) || 0,
                        unit_cost: Number(vals.unit_cost) || 0,
                    },
                });
                toast('Ingredient added!', 'success');
                loadInventoryAndRecipes();
            },
        });
    });

    $('#btnAddRecipeLink').addEventListener('click', async () => {
        const menuId = Number($('#recMenuSelect').value);
        const ingId = Number($('#recIngSelect').value);
        const qty = Number($('#recQtyInput').value);
        if (!menuId || !ingId || qty <= 0) return toast('Select dish, ingredient, and positive qty.', 'error');
        try {
            await mApi('inventory.php?entity=recipe', { method: 'POST', body: { menu_item_id: menuId, ingredient_id: ingId, qty_per_serving: qty } });
            $('#recQtyInput').value = '';
            toast('Recipe updated! Stock will auto-deduct on settled bills.', 'success');
            loadInventoryAndRecipes();
        } catch (err) { toast(err.message, 'error'); }
    });

    // -----------------------------------------------------------------------
    // 5. Loyalty Program & CRM
    // -----------------------------------------------------------------------
    async function loadLoyalty() {
        const q = $('#loyaltySearch').value.trim();
        const data = await mApi('loyalty.php' + (q ? '?q=' + encodeURIComponent(q) : ''));
        const cfg = data.config || {};
        $('#loyEnabled').checked = cfg.loyalty_enabled === '1';
        $('#loyPtsPer100').value = cfg.loyalty_points_per_100 ?? 5;
        $('#loyPtVal').value = cfg.loyalty_point_value ?? 1;

        $('#mgrLoyaltyBody').innerHTML = (data.customers || []).map((c) => (
            '<tr>' +
                '<td><strong>' + esc(c.name) + '</strong></td>' +
                '<td>' + esc(c.phone) + '</td>' +
                '<td>' + c.total_visits + '</td>' +
                '<td>' + money(c.total_spend) + '</td>' +
                '<td><span class="mgr-pill ' + esc(String(c.tier || 'Bronze').toLowerCase()) + '">' + esc(c.tier) + '</span></td>' +
                '<td><strong>' + c.points_balance + ' pts</strong></td>' +
                '<td class="text-right"><button type="button" class="mgr-btn-sm" data-adj-cust="' + c.id + '" data-name="' + esc(c.name) + '">Adjust</button></td>' +
            '</tr>'
        )).join('') || '<tr><td colspan="7" class="muted-text">Customers appear automatically here as bills are settled.</td></tr>';

        $('#mgrLoyaltyBody').querySelectorAll('[data-adj-cust]').forEach((b) => {
            b.addEventListener('click', () => {
                window.posOpenFormModal({
                    title: 'Adjust Points — ' + b.dataset.name,
                    submitLabel: 'Update Points',
                    fields: [
                        { name: 'points', type: 'number', label: 'Points (+ to add, − to deduct)', step: 1, placeholder: 'e.g. 50 or -20', required: true },
                        { name: 'note', label: 'Reason', value: 'Manual adjustment' },
                    ],
                    onSubmit: async (vals) => {
                        const pts = parseInt(vals.points, 10) || 0;
                        if (!pts) throw new Error('Enter a non-zero number of points.');
                        await mApi('loyalty.php?action=adjust', {
                            method: 'POST',
                            body: { customer_id: Number(b.dataset.adjCust), points: pts, note: vals.note.trim() },
                        });
                        toast('Points updated!', 'success');
                        loadLoyalty();
                    },
                });
            });
        });
    }
    $('#loyaltySearch').addEventListener('input', loadLoyalty);
    $('#btnSaveLoyaltyCfg').addEventListener('click', async () => {
        try {
            await mApi('settings.php', {
                method: 'PUT',
                body: {
                    loyalty_enabled: $('#loyEnabled').checked ? '1' : '0',
                    loyalty_points_per_100: $('#loyPtsPer100').value,
                    loyalty_point_value: $('#loyPtVal').value,
                },
            });
            toast('Loyalty rules saved!', 'success');
        } catch (err) { toast(err.message, 'error'); }
    });

    // -----------------------------------------------------------------------
    // 7. Expenses & Net Profit
    // -----------------------------------------------------------------------
    async function loadExpenses() {
        const month = $('#expMonth').value || fmtMonth();
        const data = await mApi('expenses.php?month=' + encodeURIComponent(month));
        $('#expKpis').innerHTML =
            '<div class="mgr-kpi-box" style="border-left-color:#16a34a;"><span>Month Revenue</span><strong>' + money(data.month_revenue) + '</strong></div>' +
            '<div class="mgr-kpi-box" style="border-left-color:#ef4444;"><span>Month Expenses</span><strong>' + money(data.total_expenses) + '</strong></div>' +
            '<div class="mgr-kpi-box" style="border-left-color:' + (data.net_profit >= 0 ? '#2563eb' : '#ef4444') + ';"><span>Net Profit</span><strong>' + money(data.net_profit) + '</strong></div>';

        $('#mgrExpensesBody').innerHTML = (data.expenses || []).map((e) => (
            '<tr>' +
                '<td>' + esc(e.expense_date) + '</td>' +
                '<td><span class="mgr-pill silver">' + esc(e.category) + '</span></td>' +
                '<td><strong>' + esc(e.title) + '</strong></td>' +
                '<td>' + esc(String(e.payment_method).toUpperCase()) + '</td>' +
                '<td class="text-right"><strong>' + money(e.amount) + '</strong></td>' +
                '<td class="text-right"><button type="button" class="mgr-btn-sm danger" data-del-exp="' + e.id + '">&times;</button></td>' +
            '</tr>'
        )).join('') || '<tr><td colspan="6" class="muted-text">No expenses recorded for this month.</td></tr>';

        $('#mgrExpensesBody').querySelectorAll('[data-del-exp]').forEach((b) => {
            b.addEventListener('click', async () => {
                if (!(await window.posConfirm('Delete Expense', 'Delete this expense entry?'))) return;
                await mApi('expenses.php?id=' + b.dataset.delExp, { method: 'DELETE' });
                loadExpenses();
            });
        });
    }
    $('#expMonth').addEventListener('change', loadExpenses);
    $('#expenseForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await mApi('expenses.php', {
                method: 'POST',
                body: {
                    expense_date: $('#expDate').value || fmtToday(),
                    category: $('#expCat').value,
                    title: $('#expTitle').value.trim(),
                    amount: Number($('#expAmt').value),
                    payment_method: $('#expPay').value,
                },
            });
            $('#expTitle').value = '';
            $('#expAmt').value = '';
            toast('Expense added!', 'success');
            loadExpenses();
        } catch (err) { toast(err.message, 'error'); }
    });

    // -----------------------------------------------------------------------
    // 8. Integration Hub
    // -----------------------------------------------------------------------
    async function loadIntegrations() {
        const s = await mApi('settings.php');
        $('#intWebhookUrl').value = s.webhook_url || '';
        $('#intRazorpayKey').value = s.razorpay_key_id || '';
        $('#intSwiggyId').value = s.swiggy_outlet_id || '';
        $('#intZomatoId').value = s.zomato_outlet_id || '';

        const cards = [
            { name: 'WhatsApp Digital Bills', icon: 'fab fa-whatsapp', status: 'Active', cls: 'ok', desc: 'Sends formatted GST bill + Google Review invite via WhatsApp.' },
            { name: 'Google Reviews', icon: 'fab fa-google', status: s.google_review_url ? 'Active' : 'Configure', cls: s.google_review_url ? 'ok' : 'low', desc: 'Included on WhatsApp digital receipts to boost rating.' },
            { name: 'UPI QR Payments', icon: 'fas fa-qrcode', status: s.upi_id ? 'Active' : 'Configure', cls: s.upi_id ? 'ok' : 'low', desc: s.upi_id ? ('Linked: ' + s.upi_id) : 'Set UPI ID in Settings to print QR on bills.' },
            { name: 'QR Table Ordering', icon: 'fas fa-mobile-alt', status: 'Active', cls: 'ok', desc: 'Guests scan table tents to send orders into your approval queue.' },
            { name: 'Outgoing Webhooks', icon: 'fas fa-bolt', status: s.webhook_url ? 'Configured' : 'Optional', cls: s.webhook_url ? 'ok' : 'silver', desc: 'Forward events to Zapier, Make, n8n, or CRM tools.' },
            { name: 'Razorpay / Online Pay', icon: 'fas fa-credit-card', status: s.razorpay_key_id ? 'Key Saved' : 'Partner API', cls: s.razorpay_key_id ? 'blue' : 'silver', desc: 'Save Key ID for future online payment checkout.' },
            { name: 'Swiggy Integration', icon: 'fas fa-motorcycle', status: s.swiggy_outlet_id ? 'ID Saved' : 'Partner API', cls: s.swiggy_outlet_id ? 'blue' : 'silver', desc: 'Direct order sync requires Swiggy partner approval.' },
            { name: 'Zomato Integration', icon: 'fas fa-utensils', status: s.zomato_outlet_id ? 'ID Saved' : 'Partner API', cls: s.zomato_outlet_id ? 'blue' : 'silver', desc: 'Direct order sync requires Zomato partner approval.' },
            { name: 'Tally / Zoho Books', icon: 'fas fa-file-invoice', status: 'CSV Ready', cls: 'blue', desc: 'Export GST sales CSV from Reports for accounting import.' },
        ];

        $('#mgrIntGrid').innerHTML = cards.map((c) => (
            '<div class="mgr-int-card">' +
                '<div class="mgr-int-card-head">' +
                    '<strong><i class="' + c.icon + '"></i> ' + esc(c.name) + '</strong>' +
                    '<span class="mgr-pill ' + c.cls + '">' + esc(c.status) + '</span>' +
                '</div>' +
                '<p>' + esc(c.desc) + '</p>' +
            '</div>'
        )).join('');
    }

    $('#integrationCfgForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await mApi('settings.php', {
                method: 'PUT',
                body: {
                    webhook_url: $('#intWebhookUrl').value.trim(),
                    razorpay_key_id: $('#intRazorpayKey').value.trim(),
                    swiggy_outlet_id: $('#intSwiggyId').value.trim(),
                    zomato_outlet_id: $('#intZomatoId').value.trim(),
                },
            });
            toast('Integration settings saved!', 'success');
            loadIntegrations();
        } catch (err) { toast(err.message, 'error'); }
    });
});
