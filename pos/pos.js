// The Italian Pantry POS - Billing Terminal Client

document.addEventListener('DOMContentLoaded', function() {
    const state = {
        lang: localStorage.getItem('posLang') || 'en',
        csrfToken: '',
        user: null,
        companyName: 'The Food Canvas',
        activeOutlet: { id: 1, slug: 'italian-pantry', name: 'The Italian Pantry', tagline: 'IL BELL FAR NIENTE', instagram_handle: '@the.italianpantry', logo_url: '../images/logo-round-png-01 (2).png' },
        outlets: [],
        settings: {
            store_name: 'The Italian Pantry',
            store_address: '',
            store_phone: '',
            gstin: '',
            fssai: '',
            invoice_prefix: 'TIP',
            default_gst_rate: '5.00',
            tax_inclusive: '0',
            paper_width: '80mm',
            upi_id: '',
            receipt_footer: 'Thank you for dining with us! Visit again.',
            auto_print_kot: '0',
            google_review_url: '',
        },
        categories: [],
        menuItems: [],
        tables: [],
        qrRequests: [],
        lastQrIds: new Set(),
        qrInitDone: false,
        qrPollTimer: null,
        dashData: null,
        dashPollTimer: null,
        lastSettledOrder: null,
        activeCategory: 'all',
        vegOnly: false,
        searchQuery: '',
        orderStatusFilter: 'open',
        cart: {
            orderId: null,
            orderNumber: null,
            orderType: 'dine_in',
            tableId: '',
            customerName: '',
            customerPhone: '',
            customerAddress: '',
            notes: '',
            isHeld: 0,
            billPrinted: 0,
            discountType: 'none',
            discountValue: 0,
            items: [],
        },
        paymentRows: [],
        pendingOrderForPay: null,
    };

    function t(key, fallback) {
        const dict = (window.POS_I18N && window.POS_I18N[state.lang]) || (window.POS_I18N && window.POS_I18N.en) || {};
        return dict[key] || (window.POS_I18N && window.POS_I18N.en && window.POS_I18N.en[key]) || fallback || key;
    }

    function applyLanguage(lang) {
        state.lang = ['en', 'hi', 'gu'].includes(lang) ? lang : 'en';
        localStorage.setItem('posLang', state.lang);
        $$('#langSwitch .lang-btn').forEach((b) => b.classList.toggle('active', b.dataset.lang === state.lang));
        $$('[data-i18n]').forEach((el) => {
            const key = el.dataset.i18n;
            const val = t(key, el.textContent);
            if (val) el.textContent = val;
        });
        const searchEl = $('#menuSearch');
        if (searchEl) searchEl.placeholder = t('search_placeholder', 'Search dish or category...');
        const holdSpan = $('#btnToggleHold span');
        if (holdSpan) holdSpan.textContent = state.cart.isHeld ? t('unhold_btn', 'Resume') : t('hold_btn', 'Hold');
        renderCategoryPills();
        renderTablesGrid();
    }

    function playChime() {
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            const ctx = new Ctx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(740, ctx.currentTime);
            osc.frequency.setValueAtTime(980, ctx.currentTime + 0.14);
            gain.gain.setValueAtTime(0.16, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.45);
        } catch (e) { /* blocked until gesture */ }
    }

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : String(str);
        return div.innerHTML;
    }

    function fmtMoney(num) {
        const n = Number(num) || 0;
        return '₹' + n.toFixed(2);
    }

    function fmtDateInput(d) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function showToast(msg, type = 'info') {
        const container = $('#toastContainer');
        if (!container) return;
        const el = document.createElement('div');
        el.className = 'toast ' + type;
        el.textContent = msg;
        container.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            setTimeout(() => el.remove(), 250);
        }, 3200);
    }

    function openModal(id) {
        const el = $('#' + id);
        if (el) el.classList.add('active');
    }

    function closeModal(id) {
        const el = $('#' + id);
        if (el) el.classList.remove('active');
    }

    // Reusable single-screen Add / Edit Form Modal (replaces chained browser prompt() popups)
    let activeFormSubmit = null;
    window.posOpenFormModal = function({ title, submitLabel = 'Save', fields = [], onSubmit }) {
        $('#posFormModalTitle').textContent = title || 'Form';
        $('#posFormModalSubmit').textContent = submitLabel;
        const body = $('#posFormModalBody');

        const renderField = (f) => {
            if (f.type === 'row') {
                return '<div class="form-row-2">' + (f.fields || []).map(renderField).join('') + '</div>';
            }
            const id = 'pfm_' + f.name;
            const req = f.required ? ' required' : '';
            const val = f.value == null ? '' : String(f.value);
            if (f.type === 'checkboxes') {
                const selected = Array.isArray(f.value) ? f.value : [];
                return (
                    '<div class="form-group">' +
                        '<label>' + escapeHtml(f.label) + '</label>' +
                        '<div class="perm-checkbox-grid">' +
                        (f.options || []).map((opt) => {
                            const oVal = typeof opt === 'object' ? opt.value : opt;
                            const oLbl = typeof opt === 'object' ? opt.label : opt;
                            const chk = selected.includes(oVal) ? ' checked' : '';
                            return '<label class="perm-checkbox-item"><input type="checkbox" name="' + escapeHtml(f.name) + '" value="' + escapeHtml(oVal) + '"' + chk + '> ' + escapeHtml(oLbl) + '</label>';
                        }).join('') +
                        '</div>' +
                    '</div>'
                );
            }
            if (f.type === 'select') {
                return (
                    '<div class="form-group">' +
                        '<label for="' + id + '">' + escapeHtml(f.label) + (f.required ? ' *' : '') + '</label>' +
                        '<select id="' + id + '" name="' + escapeHtml(f.name) + '" class="form-control"' + req + '>' +
                        (f.options || []).map((opt) => {
                            const oVal = typeof opt === 'object' ? opt.value : opt;
                            const oLbl = typeof opt === 'object' ? opt.label : opt;
                            return '<option value="' + escapeHtml(oVal) + '"' + (String(oVal) === val ? ' selected' : '') + '>' + escapeHtml(oLbl) + '</option>';
                        }).join('') +
                        '</select>' +
                    '</div>'
                );
            }
            if (f.type === 'textarea') {
                return (
                    '<div class="form-group">' +
                        '<label for="' + id + '">' + escapeHtml(f.label) + (f.required ? ' *' : '') + '</label>' +
                        '<textarea id="' + id + '" name="' + escapeHtml(f.name) + '" class="form-control" rows="2" placeholder="' + escapeHtml(f.placeholder || '') + '"' + req + '>' + escapeHtml(val) + '</textarea>' +
                    '</div>'
                );
            }
            const inputType = f.type || 'text';
            const minAttr = f.min !== undefined ? ' min="' + f.min + '"' : '';
            const stepAttr = f.step !== undefined ? ' step="' + f.step + '"' : '';
            const maxAttr = f.max !== undefined ? ' max="' + f.max + '"' : '';
            return (
                '<div class="form-group">' +
                    '<label for="' + id + '">' + escapeHtml(f.label) + (f.required ? ' *' : '') + '</label>' +
                    '<input type="' + escapeHtml(inputType) + '" id="' + id + '" name="' + escapeHtml(f.name) + '" class="form-control" value="' + escapeHtml(val) + '" placeholder="' + escapeHtml(f.placeholder || '') + '"' + minAttr + stepAttr + maxAttr + req + '>' +
                '</div>'
            );
        };

        body.innerHTML = fields.map(renderField).join('');
        activeFormSubmit = { fields, onSubmit };
        openModal('posFormModal');
        const firstInput = body.querySelector('input, select, textarea');
        if (firstInput) setTimeout(() => firstInput.focus(), 60);
    };

    const formModalEl = $('#posFormModalForm');
    if (formModalEl) {
        formModalEl.addEventListener('submit', async function(e) {
            e.preventDefault();
            if (!activeFormSubmit) return;
            const values = {};
            const flatten = (arr) => arr.forEach((f) => {
                if (f.type === 'row') return flatten(f.fields || []);
                if (f.type === 'checkboxes') {
                    values[f.name] = Array.from(formModalEl.querySelectorAll('input[name="' + f.name + '"]:checked')).map((el) => el.value);
                } else {
                    const el = formModalEl.querySelector('[name="' + f.name + '"]');
                    values[f.name] = el ? el.value : '';
                }
            });
            flatten(activeFormSubmit.fields);
            const btn = $('#posFormModalSubmit');
            btn.disabled = true;
            try {
                await activeFormSubmit.onSubmit(values);
                closeModal('posFormModal');
            } catch (err) {
                showToast(err.message || 'Could not save.', 'error');
            } finally {
                btn.disabled = false;
            }
        });
    }

    // Reusable styled Confirm Modal (replaces browser confirm())
    window.posConfirm = function(title, message, okLabel = 'Delete') {
        return new Promise((resolve) => {
            const modalEl = $('#posConfirmModal');
            const okBtn = $('#posConfirmOk');
            const cancelBtn = $('#posConfirmCancel');
            const closeBtn = modalEl ? modalEl.querySelector('.modal-close') : null;
            $('#posConfirmTitle').textContent = title || 'Confirm';
            $('#posConfirmMessage').textContent = message || 'Are you sure?';
            okBtn.textContent = okLabel;
            openModal('posConfirmModal');
            const cleanup = (result) => {
                closeModal('posConfirmModal');
                okBtn.onclick = null;
                cancelBtn.onclick = null;
                if (closeBtn) closeBtn.onclick = null;
                resolve(result);
            };
            okBtn.onclick = () => cleanup(true);
            cancelBtn.onclick = () => cleanup(false);
            if (closeBtn) closeBtn.onclick = () => cleanup(false);
        });
    };

    async function api(endpoint, options = {}) {
        const method = (options.method || 'GET').toUpperCase();
        const headers = Object.assign({}, options.headers || {});
        if (method !== 'GET' && method !== 'HEAD') {
            headers['Content-Type'] = 'application/json';
            if (state.csrfToken) {
                headers['X-CSRF-Token'] = state.csrfToken;
            }
        }
        const res = await fetch('api/' + endpoint, {
            method,
            headers,
            credentials: 'same-origin',
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        });
        let json = null;
        try {
            json = await res.json();
        } catch (e) {
            throw new Error('Invalid server response (' + res.status + ')');
        }
        if (res.status === 401 && !endpoint.startsWith('auth.php')) {
            showAuthScreen(false);
            throw new Error(json.error || 'Session expired. Please log in again.');
        }
        if (!res.ok || !json.ok) {
            throw new Error(json.error || ('Request failed (' + res.status + ')'));
        }
        return json.data;
    }

    // -----------------------------------------------------------------------
    // Auth & Initialization
    // -----------------------------------------------------------------------
    function showAuthScreen(setupRequired) {
        $('#authOverlay').classList.remove('hidden');
        $('#posApp').classList.add('hidden');
        $('#authFeedback').textContent = '';
        if (setupRequired) {
            $('#authTitle').textContent = 'The Food Canvas — Setup';
            $('#authSubtitle').textContent = 'Create the Super Admin login for your company & outlets.';
            $('#loginForm').classList.add('hidden');
            $('#setupForm').classList.remove('hidden');
        } else {
            $('#authTitle').textContent = 'The Food Canvas POS';
            $('#authSubtitle').textContent = 'Sign in to manage your outlets, tables, and billing.';
            $('#loginForm').classList.remove('hidden');
            $('#setupForm').classList.add('hidden');
        }
    }

    function applyOutletBranding(activeOutlet, outlets) {
        if (activeOutlet) {
            state.activeOutlet = activeOutlet;
            if ($('#activeOutletName')) $('#activeOutletName').textContent = activeOutlet.name || 'Outlet';
            if ($('#activeOutletLogo') && activeOutlet.logo_url) $('#activeOutletLogo').src = activeOutlet.logo_url;
            if ($('#storeTagline')) $('#storeTagline').textContent = state.companyName || 'The Food Canvas';
        }
        if (Array.isArray(outlets)) {
            state.outlets = outlets;
        }
        const sel = $('#outletSwitcher');
        if (sel) {
            const isSuper = state.user && !!state.user.is_super_admin;
            sel.classList.toggle('hidden', !isSuper || state.outlets.length < 1);
            sel.innerHTML = state.outlets.map((o) => '<option value="' + o.id + '">' + escapeHtml(o.name) + '</option>').join('');
            if (state.activeOutlet) sel.value = String(state.activeOutlet.id);
        }
    }

    if ($('#outletSwitcher')) {
        $('#outletSwitcher').addEventListener('change', async function() {
            const nextId = Number(this.value);
            try {
                const res = await api('auth.php?action=switch_outlet', {
                    method: 'POST',
                    body: { outlet_id: nextId },
                });
                applyOutletBranding(res.activeOutlet, res.outlets);
                resetCart();
                await loadAllInitialData();
                showToast('Switched to ' + res.activeOutlet.name, 'success');
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    }

    async function bootAuth() {
        try {
            const data = await api('auth.php');
            state.csrfToken = data.csrfToken || '';
            state.companyName = data.companyName || 'The Food Canvas';
            if (data.authenticated) {
                state.user = data.user;
                applyOutletBranding(data.activeOutlet, data.outlets);
                $('#authOverlay').classList.add('hidden');
                $('#posApp').classList.remove('hidden');
                await loadAllInitialData();
            } else {
                showAuthScreen(!!data.setupRequired);
            }
        } catch (err) {
            showAuthScreen(false);
            $('#authFeedback').textContent = err.message;
        }
    }

    $('#loginForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        $('#authFeedback').textContent = '';
        try {
            const data = await api('auth.php?action=login', {
                method: 'POST',
                body: {
                    username: $('#loginUsername').value.trim(),
                    password: $('#loginPassword').value,
                },
            });
            state.user = data.user;
            state.csrfToken = data.csrfToken;
            if (data.companyName) state.companyName = data.companyName;
            applyOutletBranding(data.activeOutlet, data.outlets);
            $('#loginPassword').value = '';
            $('#authOverlay').classList.add('hidden');
            $('#posApp').classList.remove('hidden');
            showToast('Welcome back, ' + (data.user.display_name || data.user.username) + '!', 'success');
            await loadAllInitialData();
        } catch (err) {
            $('#authFeedback').textContent = err.message;
        }
    });

    $('#setupForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        $('#authFeedback').textContent = '';
        try {
            const data = await api('auth.php?action=setup', {
                method: 'POST',
                body: {
                    username: $('#setupUsername').value.trim(),
                    display_name: $('#setupDisplayName').value.trim(),
                    password: $('#setupPassword').value,
                },
            });
            state.user = data.user;
            state.csrfToken = data.csrfToken;
            if (data.companyName) state.companyName = data.companyName;
            applyOutletBranding(data.activeOutlet, data.outlets);
            $('#setupPassword').value = '';
            $('#authOverlay').classList.add('hidden');
            $('#posApp').classList.remove('hidden');
            showToast('POS Admin account created!', 'success');
            await loadAllInitialData();
        } catch (err) {
            $('#authFeedback').textContent = err.message;
        }
    });

    $('#btnLogout').addEventListener('click', async function() {
        try {
            await api('auth.php?action=logout', { method: 'POST', body: {} });
        } catch (e) { /* ignore */ }
        state.user = null;
        showAuthScreen(false);
    });

    function hasPerm(perm) {
        if (!state.user) return false;
        if (state.user.is_super_admin) return true;
        const perms = Array.isArray(state.user.permissions) ? state.user.permissions : [];
        return perms.includes(perm);
    }

    function applyRolePermissions() {
        if (!state.user) return true;
        const isSuper = !!state.user.is_super_admin;
        const perms = isSuper ? ['*'] : (Array.isArray(state.user.permissions) ? state.user.permissions : []);

        // Auto-redirect Kitchen-only staff straight to their outlet's Kitchen Display
        if (!isSuper && perms.includes('kitchen') && !perms.some((p) => ['dashboard', 'billing', 'tables', 'orders'].includes(p))) {
            window.location.href = 'kitchen.html';
            return false;
        }

        const tabPermMap = {
            dashboardTab: ['dashboard'],
            billingTab: ['billing'],
            tablesTab: ['tables'],
            ordersTab: ['orders'],
            menuTab: ['menu'],
            reportsTab: ['reports'],
            manageTab: ['outlets', 'roles', 'staff', 'recipes', 'stock', 'loyalty', 'expenses', 'integrations'],
            settingsTab: ['settings'],
        };

        let firstAllowed = null;
        let currentVisible = false;
        $$('.nav-tab').forEach((btn) => {
            const tabId = btn.dataset.tab;
            const req = tabPermMap[tabId] || [];
            const ok = isSuper || req.some((p) => (p === 'outlets' ? isSuper : perms.includes(p)));
            btn.classList.toggle('hidden', !ok);
            if (ok && !firstAllowed) firstAllowed = tabId;
            if (ok && btn.classList.contains('active')) currentVisible = true;
        });

        // Manage sidebar permissions
        const mgrPermMap = {
            mgrOutlets: () => isSuper,
            mgrRoles: () => isSuper || perms.includes('roles'),
            mgrStaff: () => isSuper || perms.includes('staff'),
            mgrRecipes: () => isSuper || perms.includes('recipes'),
            mgrStock: () => isSuper || perms.includes('stock'),
            mgrLoyalty: () => isSuper || perms.includes('loyalty'),
            mgrExpenses: () => isSuper || perms.includes('expenses'),
            mgrIntegration: () => isSuper || perms.includes('integrations'),
        };
        $$('.mgr-nav-item[data-mgr-panel]').forEach((btn) => {
            const fn = mgrPermMap[btn.dataset.mgrPanel];
            if (fn) btn.classList.toggle('hidden', !fn());
        });
        $$('.mgr-nav-item[data-mgr-go]').forEach((btn) => {
            const req = tabPermMap[btn.dataset.mgrGo] || [];
            const ok = isSuper || req.some((p) => perms.includes(p));
            btn.classList.toggle('hidden', !ok);
        });

        // Topbar Kitchen & QR buttons
        const kLink = document.querySelector('.topbar-actions a[href="kitchen.html"]');
        if (kLink) kLink.classList.toggle('hidden', !hasPerm('kitchen'));
        if ($('#btnOpenQrQueue')) $('#btnOpenQrQueue').classList.toggle('hidden', !(hasPerm('billing') || hasPerm('orders')));

        if (!currentVisible && firstAllowed) {
            switchTab(firstAllowed);
        }
        return true;
    }

    async function loadAllInitialData() {
        if (!applyRolePermissions()) return;
        const today = fmtDateInput(new Date());
        $('#orderDateFilter').value = today;
        $('#reportFrom').value = today;
        $('#reportTo').value = today;
        if ($('#dashDate')) $('#dashDate').value = today;

        const loaders = [loadSettings()];
        if (hasPerm('menu') || hasPerm('billing')) loaders.push(loadMenu());
        if (hasPerm('tables') || hasPerm('billing')) loaders.push(loadTables());
        if (hasPerm('orders') || hasPerm('billing')) loaders.push(loadOrders());
        if (hasPerm('billing') || hasPerm('orders')) loaders.push(loadQrQueue());
        if (hasPerm('dashboard')) loaders.push(loadDashboard());
        await Promise.all(loaders);
        applyLanguage(state.lang);
        renderCart();
        updateBadges();
        if (state.qrPollTimer) clearInterval(state.qrPollTimer);
        if (hasPerm('billing') || hasPerm('orders')) {
            state.qrPollTimer = setInterval(() => {
                if (state.user) loadQrQueue();
            }, 8000);
        }
        if (state.dashPollTimer) clearInterval(state.dashPollTimer);
        if (hasPerm('dashboard')) {
            state.dashPollTimer = setInterval(() => {
                if (state.user && $('#dashboardTab') && $('#dashboardTab').classList.contains('active')) {
                    loadDashboard();
                }
            }, 15000);
        }
    }

    // -----------------------------------------------------------------------
    // Navigation Tabs
    // -----------------------------------------------------------------------
    function switchTab(tabId) {
        $$('.nav-tab').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.tab === tabId);
        });
        $$('.pos-view').forEach((view) => {
            view.classList.toggle('active', view.id === tabId);
        });
        if (tabId === 'dashboardTab') loadDashboard();
        if (tabId === 'tablesTab') loadTables();
        if (tabId === 'ordersTab') loadOrders();
        if (tabId === 'menuTab') renderMenuManager();
        if (tabId === 'settingsTab') {
            populateSettingsForm();
            renderSettingsTables();
        }
    }

    // -----------------------------------------------------------------------
    // Live Dashboard (Tab 0)
    // -----------------------------------------------------------------------
    async function loadDashboard() {
        try {
            const d = ($('#dashDate') && $('#dashDate').value) ? $('#dashDate').value : fmtDateInput(new Date());
            const data = await api('dashboard.php?date=' + encodeURIComponent(d));
            state.dashData = data;
            const f = data.floor || {};
            const m = data.metrics || {};
            const a = data.alerts || {};

            $('#dAvailTables').textContent = (f.available || 0) + '/' + (f.total_tables || 0);
            $('#dBillReq').textContent = f.bill_requested || 0;
            $('#dExpectVacant').textContent = f.expecting_vacant || 0;
            $('#dOccupied').textContent = f.occupied || 0;
            $('#dOccRate').textContent = (f.occupancy_rate || 0) + '%';
            $('#dHoldTables').textContent = f.hold_count || 0;
            $('#dReserved').textContent = f.reserved_count || 0;

            $('#dTotalRev').textContent = fmtMoney(m.total_revenue);
            $('#dTotalOrders').textContent = m.total_orders || 0;
            $('#dDineInAmt').textContent = fmtMoney(m.dine_in_amount);
            $('#dDineInCnt').textContent = (m.dine_in_count || 0) + ' orders';
            $('#dPickupAmt').textContent = fmtMoney(m.pickup_amount);
            $('#dPickupCnt').textContent = (m.pickup_count || 0) + ' orders';
            $('#dDeliveryAmt').textContent = fmtMoney(m.delivery_amount);
            $('#dDeliveryCnt').textContent = (m.delivery_count || 0) + ' orders';

            $('#dTotalDisc').textContent = fmtMoney(m.total_discount);
            $('#dCompCnt').textContent = m.complimentary_count || 0;
            $('#dCompWaived').textContent = fmtMoney(m.complimentary_waived) + ' waived';
            $('#dCancelCnt').textContent = m.cancelled_count || 0;
            $('#dCancelAmt').textContent = fmtMoney(m.cancelled_amount);
            $('#dDueAmt').textContent = fmtMoney(m.due_amount);
            $('#dDueCnt').textContent = (m.due_count || 0) + ' orders';
            $('#dTotalTax').textContent = fmtMoney(m.total_tax);

            $('#dModifiedCnt').textContent = a.modified_count || 0;
            $('#dCancelledKotCnt').textContent = a.cancelled_kot_count || 0;

            const topBody = $('#dashTopItemsBody');
            const items = data.top_items || [];
            if (!items.length) {
                topBody.innerHTML = '<tr><td colspan="4" class="dash-empty">No sales recorded for this date yet.</td></tr>';
            } else {
                topBody.innerHTML = items.map((it, idx) => (
                    '<tr>' +
                        '<td><strong>' + (idx + 1) + '</strong></td>' +
                        '<td>' + escapeHtml(it.item_name) + '</td>' +
                        '<td class="text-right"><strong>' + it.total_qty + '</strong></td>' +
                        '<td class="text-right">' + fmtMoney(it.total_revenue) + '</td>' +
                    '</tr>'
                )).join('');
            }
        } catch (err) {
            showToast('Dashboard error: ' + err.message, 'error');
        }
    }

    if ($('#dashDate')) $('#dashDate').addEventListener('change', loadDashboard);
    if ($('#btnRefreshDash')) $('#btnRefreshDash').addEventListener('click', loadDashboard);
    if ($('#btnDashNewOrder')) {
        $('#btnDashNewOrder').addEventListener('click', () => {
            resetCart();
            switchTab('billingTab');
        });
    }

    $$('[data-dash-go]').forEach((el) => {
        el.addEventListener('click', () => switchTab(el.dataset.dashGo));
    });

    $$('[data-dash-orders]').forEach((el) => {
        el.addEventListener('click', () => {
            const st = el.dataset.dashOrders;
            state.orderStatusFilter = st;
            $$('#orderStatusFilter .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.status === st));
            if (st === 'settled' || st === 'void') {
                $('#orderDateFilter').value = $('#dashDate').value || fmtDateInput(new Date());
            }
            switchTab('ordersTab');
        });
    });

    if ($('#btnViewModified')) {
        $('#btnViewModified').addEventListener('click', () => {
            const list = (state.dashData && state.dashData.alerts && state.dashData.alerts.modified_orders) || [];
            $('#dashDetailsTitle').textContent = 'Modified Orders (After Bill Printed)';
            $('#dashDetailsBody').innerHTML = list.length
                ? '<table class="data-table"><thead><tr><th>Order</th><th>Table</th><th>Printed</th><th>Modified</th><th class="text-right">Total</th></tr></thead><tbody>' +
                  list.map((o) => (
                      '<tr>' +
                          '<td><strong>' + escapeHtml(o.invoice_number || o.order_number) + '</strong></td>' +
                          '<td>' + escapeHtml(o.table_code || o.order_type) + '</td>' +
                          '<td>' + escapeHtml((o.bill_printed_at || '').slice(11, 16)) + '</td>' +
                          '<td>' + escapeHtml((o.updated_at || '').slice(11, 16)) + '</td>' +
                          '<td class="text-right">' + fmtMoney(o.grand_total) + '</td>' +
                      '</tr>'
                  )).join('') + '</tbody></table>'
                : '<p class="muted-text" style="text-align:center;padding:1.25rem;">No modified orders on this date.</p>';
            openModal('dashDetailsModal');
        });
    }

    if ($('#btnViewCancelledKot')) {
        $('#btnViewCancelledKot').addEventListener('click', () => {
            const list = (state.dashData && state.dashData.alerts && state.dashData.alerts.cancelled_kots) || [];
            $('#dashDetailsTitle').textContent = 'Cancelled KOTs';
            $('#dashDetailsBody').innerHTML = list.length
                ? '<table class="data-table"><thead><tr><th>KOT</th><th>Order</th><th>Table</th><th>Time</th><th>Reason</th></tr></thead><tbody>' +
                  list.map((k) => (
                      '<tr>' +
                          '<td><strong>#' + k.kot_number + '</strong></td>' +
                          '<td>' + escapeHtml(k.order_number) + '</td>' +
                          '<td>' + escapeHtml(k.table_label) + '</td>' +
                          '<td>' + escapeHtml((k.updated_at || '').slice(11, 16)) + '</td>' +
                          '<td>' + escapeHtml(k.void_reason || '-') + '</td>' +
                      '</tr>'
                  )).join('') + '</tbody></table>'
                : '<p class="muted-text" style="text-align:center;padding:1.25rem;">No cancelled KOTs on this date.</p>';
            openModal('dashDetailsModal');
        });
    }

    if ($('#btnPrintTopItems')) {
        $('#btnPrintTopItems').addEventListener('click', () => {
            const items = (state.dashData && state.dashData.top_items) || [];
            const d = (state.dashData && state.dashData.date) || fmtDateInput(new Date());
            const printArea = $('#printArea');
            printArea.innerHTML =
                '<div class="receipt-center">' +
                    '<div class="receipt-title">' + escapeHtml(state.settings.store_name || 'The Italian Pantry') + '</div>' +
                    '<div><b>TOP SELLING ITEMS</b></div>' +
                    '<div>Date: ' + escapeHtml(d) + '</div>' +
                '</div>' +
                '<hr class="receipt-hr">' +
                (items.length
                    ? '<table class="receipt-table"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Amt</th></tr></thead><tbody>' +
                      items.map((it) => '<tr><td>' + escapeHtml(it.item_name) + '</td><td class="r">' + it.total_qty + '</td><td class="r">' + Number(it.total_revenue).toFixed(2) + '</td></tr>').join('') +
                      '</tbody></table>'
                    : '<div class="receipt-center">No sales recorded.</div>') +
                '<hr class="receipt-hr">';
            setTimeout(() => window.print(), 100);
        });
    }

    $$('.nav-tab').forEach((btn) => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Modal close buttons
    $$('[data-close]').forEach((btn) => {
        btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    $$('.modal-overlay').forEach((overlay) => {
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.classList.remove('active');
        });
    });

    // -----------------------------------------------------------------------
    // Settings
    // -----------------------------------------------------------------------
    function applyPaperWidthClass() {
        document.body.classList.remove('paper-58mm', 'paper-80mm');
        document.body.classList.add(state.settings.paper_width === '58mm' ? 'paper-58mm' : 'paper-80mm');
    }

    async function loadSettings() {
        const data = await api('settings.php');
        state.settings = Object.assign({}, state.settings, data);
        applyPaperWidthClass();
        $('#storeTagline').textContent = state.settings.tax_inclusive === '1' ? 'POS · GST Incl.' : 'POS · GST Excl.';
    }

    function populateSettingsForm() {
        $('#setStoreName').value = state.settings.store_name || '';
        $('#setStorePhone').value = state.settings.store_phone || '';
        $('#setStoreAddress').value = state.settings.store_address || '';
        $('#setGstin').value = state.settings.gstin || '';
        $('#setFssai').value = state.settings.fssai || '';
        $('#setInvoicePrefix').value = state.settings.invoice_prefix || 'TIP';
        $('#setDefaultGst').value = state.settings.default_gst_rate || '5.00';
        $('#setTaxInclusive').value = state.settings.tax_inclusive === '1' ? '1' : '0';
        $('#setPaperWidth').value = state.settings.paper_width === '58mm' ? '58mm' : '80mm';
        $('#setUpiId').value = state.settings.upi_id || '';
        $('#setAutoPrintKot').value = state.settings.auto_print_kot === '1' ? '1' : '0';
        $('#setReceiptFooter').value = state.settings.receipt_footer || '';
        $('#setGoogleReviewUrl').value = state.settings.google_review_url || '';
    }

    $('#settingsForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        try {
            const data = await api('settings.php', {
                method: 'PUT',
                body: {
                    store_name: $('#setStoreName').value.trim(),
                    store_phone: $('#setStorePhone').value.trim(),
                    store_address: $('#setStoreAddress').value.trim(),
                    gstin: $('#setGstin').value.trim(),
                    fssai: $('#setFssai').value.trim(),
                    invoice_prefix: $('#setInvoicePrefix').value.trim(),
                    default_gst_rate: $('#setDefaultGst').value,
                    tax_inclusive: $('#setTaxInclusive').value,
                    paper_width: $('#setPaperWidth').value,
                    upi_id: $('#setUpiId').value.trim(),
                    auto_print_kot: $('#setAutoPrintKot').value,
                    receipt_footer: $('#setReceiptFooter').value.trim(),
                    google_review_url: $('#setGoogleReviewUrl').value.trim(),
                },
            });
            state.settings = Object.assign({}, state.settings, data);
            applyPaperWidthClass();
            $('#storeTagline').textContent = state.settings.tax_inclusive === '1' ? 'POS · GST Incl.' : 'POS · GST Excl.';
            renderCart();
            showToast('Settings saved!', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    $('#changePasswordForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        try {
            await api('auth.php?action=change_password', {
                method: 'POST',
                body: {
                    current_password: $('#cpCurrent').value,
                    new_password: $('#cpNew').value,
                },
            });
            $('#cpCurrent').value = '';
            $('#cpNew').value = '';
            showToast('Password updated successfully!', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    // -----------------------------------------------------------------------
    // Menu & Categories
    // -----------------------------------------------------------------------
    async function loadMenu() {
        const data = await api('menu.php?include_unavailable=1');
        state.categories = data.categories || [];
        state.menuItems = data.items || [];
        renderCategoryPills();
        renderMenuGrid();
        renderMenuManager();
    }

    function renderCategoryPills() {
        const wrap = $('#categoryPills');
        if (!wrap) return;
        let html = '<button class="cat-pill ' + (state.activeCategory === 'all' ? 'active' : '') + '" data-cat="all">' + escapeHtml(t('all_items', 'All Items')) + '</button>';
        state.categories.forEach((cat) => {
            const active = String(state.activeCategory) === String(cat.id) ? 'active' : '';
            html += '<button class="cat-pill ' + active + '" data-cat="' + cat.id + '">' + escapeHtml(cat.name) + '</button>';
        });
        wrap.innerHTML = html;
        wrap.querySelectorAll('.cat-pill').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.activeCategory = btn.dataset.cat;
                renderCategoryPills();
                renderMenuGrid();
            });
        });
    }

    function renderMenuGrid() {
        const grid = $('#menuGrid');
        const q = state.searchQuery.trim().toLowerCase();
        const filtered = state.menuItems.filter((item) => {
            if (state.activeCategory !== 'all' && String(item.category_id) !== String(state.activeCategory)) {
                return false;
            }
            if (state.vegOnly && !item.is_veg) {
                return false;
            }
            if (q && !item.name.toLowerCase().includes(q) && !(item.category_name || '').toLowerCase().includes(q)) {
                return false;
            }
            return true;
        });

        if (!filtered.length) {
            grid.innerHTML = '<div class="empty-state"><i class="fas fa-utensils"></i><p>No menu items match your filter.</p></div>';
            return;
        }

        grid.innerHTML = filtered.map((item) => {
            const unavailClass = item.is_available ? '' : ' unavailable';
            const imgHtml = item.image_url
                ? '<img src="' + escapeHtml(item.image_url) + '" alt="' + escapeHtml(item.name) + '" loading="lazy">'
                : '<i class="fas fa-utensils"></i>';
            const soldOut = item.is_available ? '' : '<span class="sold-out-tag">OUT</span>';
            const dotClass = item.is_veg ? 'veg-dot' : 'veg-dot non-veg';
            return (
                '<button type="button" class="menu-card' + unavailClass + '" data-id="' + item.id + '">' +
                    '<div class="menu-card-img">' + imgHtml + soldOut + '</div>' +
                    '<div class="menu-card-body">' +
                        '<div class="menu-card-top">' +
                            '<span class="menu-card-title">' + escapeHtml(item.name) + '</span>' +
                            '<span class="' + dotClass + '" title="' + (item.is_veg ? 'Veg' : 'Non-Veg') + '"></span>' +
                        '</div>' +
                        '<div class="menu-card-price-row">' +
                            '<span class="menu-card-price">' + fmtMoney(item.price) + '</span>' +
                            '<span class="menu-card-gst">' + item.gst_rate + '% GST</span>' +
                        '</div>' +
                    '</div>' +
                '</button>'
            );
        }).join('');

        grid.querySelectorAll('.menu-card').forEach((card) => {
            card.addEventListener('click', () => {
                const item = state.menuItems.find((m) => String(m.id) === card.dataset.id);
                if (!item) return;
                if (!item.is_available) {
                    showToast(item.name + ' is currently marked out of stock.', 'error');
                    return;
                }
                addItemToCart(item);
            });
        });
    }

    $('#menuSearch').addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        renderMenuGrid();
    });

    $('#btnVegOnly').addEventListener('click', function() {
        state.vegOnly = !state.vegOnly;
        this.classList.toggle('active', state.vegOnly);
        renderMenuGrid();
    });

    // Menu Manager CRUD
    function renderMenuManager() {
        const catWrap = $('#menuMgrCategories');
        catWrap.innerHTML = state.categories.map((cat) => (
            '<span class="cat-chip">' +
                escapeHtml(cat.name) +
                ' <button type="button" data-del-cat="' + cat.id + '" title="Delete Category">&times;</button>' +
            '</span>'
        )).join('');

        catWrap.querySelectorAll('[data-del-cat]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!(await window.posConfirm('Delete Category', 'Delete this menu category?'))) return;
                try {
                    const data = await api('menu.php?action=category&id=' + btn.dataset.delCat, { method: 'DELETE' });
                    state.categories = data.categories;
                    state.menuItems = data.items;
                    renderCategoryPills();
                    renderMenuGrid();
                    renderMenuManager();
                    showToast('Category deleted.', 'success');
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });

        const tbody = $('#menuTableBody');
        if (!state.menuItems.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="muted-text">No menu items yet. Click Add Menu Item or Import Website Menu.</td></tr>';
            return;
        }
        tbody.innerHTML = state.menuItems.map((it) => {
            const dotClass = it.is_veg ? 'veg-dot' : 'veg-dot non-veg';
            return (
                '<tr>' +
                    '<td><strong>' + escapeHtml(it.name) + '</strong></td>' +
                    '<td>' + escapeHtml(it.category_name || '') + '</td>' +
                    '<td><span class="' + dotClass + '"></span> ' + (it.is_veg ? 'Veg' : 'Non-Veg') + '</td>' +
                    '<td>' + fmtMoney(it.price) + '</td>' +
                    '<td>' + it.gst_rate + '%</td>' +
                    '<td>' +
                        '<label class="switch">' +
                            '<input type="checkbox" data-toggle-item="' + it.id + '"' + (it.is_available ? ' checked' : '') + '>' +
                            '<span class="slider"></span>' +
                        '</label>' +
                    '</td>' +
                    '<td class="text-right">' +
                        '<button class="btn btn-outline btn-sm" data-edit-item="' + it.id + '"><i class="fas fa-edit"></i></button> ' +
                        '<button class="btn btn-outline btn-sm" data-del-item="' + it.id + '"><i class="fas fa-trash"></i></button>' +
                    '</td>' +
                '</tr>'
            );
        }).join('');

        tbody.querySelectorAll('[data-toggle-item]').forEach((chk) => {
            chk.addEventListener('change', async () => {
                try {
                    const data = await api('menu.php?action=toggle_availability', {
                        method: 'POST',
                        body: { id: Number(chk.dataset.toggleItem), is_available: chk.checked ? 1 : 0 },
                    });
                    state.menuItems = data.items;
                    renderMenuGrid();
                    showToast(chk.checked ? 'Item marked available.' : 'Item marked out of stock.', 'success');
                } catch (err) {
                    chk.checked = !chk.checked;
                    showToast(err.message, 'error');
                }
            });
        });

        tbody.querySelectorAll('[data-edit-item]').forEach((btn) => {
            btn.addEventListener('click', () => openMenuItemModal(Number(btn.dataset.editItem)));
        });
        tbody.querySelectorAll('[data-del-item]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!(await window.posConfirm('Delete Menu Item', 'Delete this menu item permanently?'))) return;
                try {
                    const data = await api('menu.php?id=' + btn.dataset.delItem, { method: 'DELETE' });
                    state.menuItems = data.items;
                    renderMenuGrid();
                    renderMenuManager();
                    showToast('Menu item deleted.', 'success');
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });
    }

    function openMenuItemModal(itemId = null) {
        const catSel = $('#miCategory');
        catSel.innerHTML = state.categories.map((c) => '<option value="' + c.id + '">' + escapeHtml(c.name) + '</option>').join('');

        if (itemId) {
            const it = state.menuItems.find((m) => m.id === itemId);
            if (!it) return;
            $('#menuItemModalTitle').textContent = 'Edit Menu Item';
            $('#miId').value = it.id;
            $('#miName').value = it.name;
            $('#miCategory').value = it.category_id;
            $('#miPrice').value = it.price;
            $('#miGst').value = it.gst_rate;
            $('#miVeg').value = String(it.is_veg ? 1 : 0);
            $('#miDesc').value = it.description || '';
            $('#miImage').value = it.image_url || '';
            $('#miAvailable').checked = !!it.is_available;
        } else {
            $('#menuItemModalTitle').textContent = 'Add Menu Item';
            $('#miId').value = '';
            $('#miName').value = '';
            $('#miPrice').value = '';
            $('#miGst').value = state.settings.default_gst_rate || '5';
            $('#miVeg').value = '1';
            $('#miDesc').value = '';
            $('#miImage').value = '';
            $('#miAvailable').checked = true;
        }
        openModal('menuItemModal');
    }

    $('#btnAddMenuItem').addEventListener('click', () => openMenuItemModal(null));

    $('#btnAddCategory').addEventListener('click', () => {
        window.posOpenFormModal({
            title: 'Add Menu Category',
            submitLabel: 'Add Category',
            fields: [
                { name: 'name', label: 'Category Name', placeholder: 'e.g. Wood-Fired Pizza', required: true },
            ],
            onSubmit: async (vals) => {
                const name = vals.name.trim();
                if (!name) throw new Error('Category name is required.');
                const data = await api('menu.php?action=category', {
                    method: 'POST',
                    body: { name },
                });
                state.categories = data.categories;
                renderCategoryPills();
                renderMenuManager();
                showToast('Category added!', 'success');
            },
        });
    });

    $('#menuItemForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        const id = $('#miId').value;
        const payload = {
            id: id ? Number(id) : undefined,
            name: $('#miName').value.trim(),
            category_id: Number($('#miCategory').value),
            price: Number($('#miPrice').value),
            gst_rate: Number($('#miGst').value),
            is_veg: Number($('#miVeg').value),
            description: $('#miDesc').value.trim(),
            image_url: $('#miImage').value.trim(),
            is_available: $('#miAvailable').checked ? 1 : 0,
        };
        try {
            const data = await api('menu.php', {
                method: id ? 'PUT' : 'POST',
                body: payload,
            });
            state.categories = data.categories;
            state.menuItems = data.items;
            closeModal('menuItemModal');
            renderCategoryPills();
            renderMenuGrid();
            renderMenuManager();
            showToast(id ? 'Item updated!' : 'Item added!', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    $('#btnImportWebsite').addEventListener('click', async () => {
        try {
            let websiteFood = [];
            if (typeof PANTRY_STORAGE !== 'undefined' && PANTRY_STORAGE.load) {
                const siteData = await PANTRY_STORAGE.load(null);
                if (siteData && Array.isArray(siteData.food)) {
                    websiteFood = siteData.food;
                }
            }
            if (!websiteFood.length) {
                showToast('No website food items found in storage.js / localStorage.', 'error');
                return;
            }
            const res = await api('menu.php?action=import_website', {
                method: 'POST',
                body: { items: websiteFood },
            });
            state.categories = res.menu.categories;
            state.menuItems = res.menu.items;
            renderCategoryPills();
            renderMenuGrid();
            renderMenuManager();
            showToast('Imported ' + res.imported + ' item(s), skipped ' + res.skipped + ' existing. Set prices in Menu Manager.', 'success');
        } catch (err) {
            showToast('Import failed: ' + err.message, 'error');
        }
    });

    // -----------------------------------------------------------------------
    // Tables
    // -----------------------------------------------------------------------
    async function loadTables() {
        const rows = await api('tables.php');
        state.tables = rows || [];
        renderTableSelect();
        renderTablesGrid();
        renderSettingsTables();
        updateBadges();
    }

    function renderTableSelect() {
        const sel = $('#tableSelect');
        const current = String(state.cart.tableId || '');
        let html = '<option value="">Select Table...</option>';
        state.tables.forEach((t) => {
            const label = t.status === 'occupied' && String(t.order_id) !== String(state.cart.orderId)
                ? t.code + ' (Occupied)'
                : t.code + ' - ' + t.name;
            html += '<option value="' + t.id + '">' + escapeHtml(label) + '</option>';
        });
        sel.innerHTML = html;
        sel.value = current;
    }

    function renderTablesGrid() {
        const container = $('#tablesZoneContainer');
        if (!container) return;
        if (!state.tables.length) {
            container.innerHTML = '<div class="empty-state">No tables configured. Add tables in Settings.</div>';
            return;
        }

        // Group tables by zone
        const zones = {};
        state.tables.forEach((tbl) => {
            const z = tbl.zone || 'Main Hall';
            if (!zones[z]) zones[z] = [];
            zones[z].push(tbl);
        });

        const stateLabelMap = {
            free: t('state_free', 'Free'),
            running: t('state_running', 'Running'),
            kot: t('state_kot', 'KOT Sent'),
            printed: t('state_printed', 'Bill Printed'),
        };

        container.innerHTML = Object.keys(zones).map((zoneName) => {
            const cardsHtml = zones[zoneName].map((tbl) => {
                const occ = tbl.status === 'occupied';
                const tState = tbl.table_state || (occ ? 'running' : 'free');
                const heldClass = tbl.is_held ? ' state-held' : '';
                const badgeText = tbl.is_held ? t('state_held', 'On Hold') : (stateLabelMap[tState] || tState);
                return (
                    '<div class="table-card state-' + tState + heldClass + (occ ? ' occupied' : '') + '" data-table-id="' + tbl.id + '" data-order-id="' + (tbl.order_id || '') + '">' +
                        '<div class="table-card-head">' +
                            '<span class="table-code">' + escapeHtml(tbl.code) + '</span>' +
                            '<span class="status-pill">' + escapeHtml(badgeText) + '</span>' +
                        '</div>' +
                        '<div class="muted-text">' + escapeHtml(tbl.name) + ' · ' + tbl.capacity + ' seats</div>' +
                        (occ
                            ? '<div class="table-amount">' + fmtMoney(tbl.grand_total) + '</div>' +
                              '<div class="muted-text">' + tbl.item_count + ' items · ' + tbl.elapsed_minutes + 'm ago</div>'
                            : '<div class="muted-text" style="margin-top:0.5rem;">Tap to start order</div>') +
                    '</div>'
                );
            }).join('');

            return (
                '<div class="zone-section">' +
                    '<h3 class="zone-heading">' + escapeHtml(zoneName) + '</h3>' +
                    '<div class="tables-grid">' + cardsHtml + '</div>' +
                '</div>'
            );
        }).join('');

        container.querySelectorAll('.table-card').forEach((card) => {
            card.addEventListener('click', async () => {
                const orderId = card.dataset.orderId;
                const tableId = card.dataset.tableId;
                if (orderId) {
                    await loadOrderIntoCart(Number(orderId));
                    switchTab('billingTab');
                } else {
                    resetCart();
                    setOrderType('dine_in');
                    state.cart.tableId = tableId;
                    $('#tableSelect').value = tableId;
                    switchTab('billingTab');
                }
            });
        });
    }

    function renderSettingsTables() {
        const tbody = $('#settingsTablesBody');
        tbody.innerHTML = state.tables.map((tRow) => (
            '<tr>' +
                '<td><strong>' + escapeHtml(tRow.code) + '</strong></td>' +
                '<td>' + escapeHtml(tRow.zone || 'Main Hall') + '</td>' +
                '<td>' + tRow.capacity + '</td>' +
                '<td class="text-right">' +
                    '<button class="btn btn-outline btn-sm" data-edit-tbl="' + tRow.id + '"><i class="fas fa-edit"></i></button> ' +
                    '<button class="btn btn-outline btn-sm" data-del-tbl="' + tRow.id + '"><i class="fas fa-trash"></i></button>' +
                '</td>' +
            '</tr>'
        )).join('');

        tbody.querySelectorAll('[data-edit-tbl]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const tRow = state.tables.find((x) => x.id === Number(btn.dataset.editTbl));
                if (!tRow) return;
                $('#tableModalTitle').textContent = 'Edit Table';
                $('#tblId').value = tRow.id;
                $('#tblCode').value = tRow.code;
                $('#tblName').value = tRow.name;
                $('#tblZone').value = tRow.zone || 'AC Hall';
                $('#tblCapacity').value = tRow.capacity;
                openModal('tableModal');
            });
        });

        tbody.querySelectorAll('[data-del-tbl]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                if (!(await window.posConfirm('Remove Table', 'Remove this table from the floor plan?'))) return;
                try {
                    await api('tables.php?id=' + btn.dataset.delTbl, { method: 'DELETE' });
                    await loadTables();
                    showToast('Table removed.', 'success');
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });
    }

    $('#btnRefreshTables').addEventListener('click', loadTables);
    $('#btnAddTable').addEventListener('click', () => {
        $('#tableModalTitle').textContent = 'Add Table';
        $('#tblId').value = '';
        $('#tblCode').value = '';
        $('#tblName').value = '';
        $('#tblZone').value = 'AC Hall';
        $('#tblCapacity').value = '4';
        openModal('tableModal');
    });

    $('#tableForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        const id = $('#tblId').value;
        try {
            await api('tables.php', {
                method: id ? 'PUT' : 'POST',
                body: {
                    id: id ? Number(id) : undefined,
                    code: $('#tblCode').value.trim(),
                    name: $('#tblName').value.trim(),
                    zone: $('#tblZone').value.trim() || 'AC Hall',
                    capacity: Number($('#tblCapacity').value),
                },
            });
            closeModal('tableModal');
            await loadTables();
            showToast(id ? 'Table updated!' : 'Table added!', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    // Print Branded Table QR Cards / Standees (outlet-scoped!)
    $('#btnPrintTableQrs').addEventListener('click', () => {
        if (!state.tables.length) return showToast('No tables to print QR codes for.', 'error');
        const outletSlug = (state.activeOutlet && state.activeOutlet.slug) ? state.activeOutlet.slug : 'italian-pantry';
        const baseOrderUrl = window.location.href.replace(/index\.html.*$/, '').replace(/\?.*$/, '').replace(/\/$/, '') + '/order.html?outlet=' + encodeURIComponent(outletSlug) + '&table=';
        const storeName = (state.activeOutlet && state.activeOutlet.name) || state.settings.store_name || 'The Italian Pantry';
        const tagline = (state.activeOutlet && state.activeOutlet.tagline) || 'by The Food Canvas';
        const logoSrc = (state.activeOutlet && state.activeOutlet.logo_url) || '../images/logo-round-png-01 (2).png';
        const igHandle = (state.activeOutlet && state.activeOutlet.instagram_handle) || '@the.italianpantry';
        const phoneLine = state.settings.store_phone ? '<div class="qr-tent-phone">' + escapeHtml(state.settings.store_phone) + '</div>' : '';
        const printArea = $('#printArea');

        printArea.innerHTML =
            '<div class="qr-sheet-grid">' +
            state.tables.map((tbl) => (
                '<div class="qr-tent-card">' +
                    '<div class="qr-tent-banner">' +
                        '<img src="' + escapeHtml(logoSrc) + '" alt="' + escapeHtml(storeName) + '" class="qr-tent-logo">' +
                        '<div class="qr-tent-brand">' + escapeHtml(storeName) + '</div>' +
                        '<div class="qr-tent-tagline">' + escapeHtml(tagline) + '</div>' +
                    '</div>' +
                    '<div class="qr-tent-tricolor">' +
                        '<span class="tri-green"></span><span class="tri-white"></span><span class="tri-red"></span>' +
                    '</div>' +
                    '<div class="qr-tent-body">' +
                        '<div class="qr-tent-table-pill">TABLE ' + escapeHtml(tbl.code) + '</div>' +
                        (tbl.zone ? '<div class="qr-tent-zone">' + escapeHtml(tbl.zone) + '</div>' : '') +
                        '<div class="qr-tent-frame">' +
                            '<div class="qr-box" id="tblQr_' + escapeHtml(tbl.code) + '"></div>' +
                        '</div>' +
                        '<div class="qr-tent-cta">Scan to Browse Menu &amp; Order</div>' +
                        '<div class="qr-tent-sub">Powered by The Food Canvas</div>' +
                    '</div>' +
                    '<div class="qr-tent-footer">' +
                        '<div class="qr-tent-ig"><i class="fab fa-instagram"></i> Follow us: <strong>' + escapeHtml(igHandle) + '</strong></div>' +
                        phoneLine +
                    '</div>' +
                '</div>'
            )).join('') +
            '</div>';

        if (typeof QRCode !== 'undefined') {
            state.tables.forEach((tbl) => {
                const target = printArea.querySelector('#tblQr_' + tbl.code);
                if (target) {
                    new QRCode(target, {
                        text: baseOrderUrl + encodeURIComponent(tbl.code),
                        width: 148,
                        height: 148,
                        colorDark: '#1a1a1a',
                        colorLight: '#ffffff',
                    });
                }
            });
        }
        document.body.classList.add('print-qr-sheet');
        // Give logo image & QR canvas a brief moment to paint before print dialog
        setTimeout(() => {
            window.print();
            setTimeout(() => document.body.classList.remove('print-qr-sheet'), 400);
        }, 350);
    });

    // -----------------------------------------------------------------------
    // Cart & Order Calculation (mirrors pos/includes/calculations.php)
    // -----------------------------------------------------------------------
    function setOrderType(type) {
        state.cart.orderType = type;
        $$('.type-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.type === type));
        if (type === 'dine_in') {
            $('#dineInFields').classList.remove('hidden');
            $('#customerFields').classList.add('hidden');
        } else {
            $('#dineInFields').classList.add('hidden');
            $('#customerFields').classList.remove('hidden');
            $('#custAddress').classList.toggle('hidden', type !== 'delivery');
        }
    }

    $$('.type-btn').forEach((btn) => {
        btn.addEventListener('click', () => setOrderType(btn.dataset.type));
    });

    $('#tableSelect').addEventListener('change', (e) => {
        state.cart.tableId = e.target.value;
    });
    $('#dineInCustomer').addEventListener('input', (e) => {
        state.cart.customerName = e.target.value;
    });
    $('#custName').addEventListener('input', (e) => {
        state.cart.customerName = e.target.value;
    });
    $('#custPhone').addEventListener('input', (e) => {
        state.cart.customerPhone = e.target.value;
    });
    $('#custAddress').addEventListener('input', (e) => {
        state.cart.customerAddress = e.target.value;
    });
    $('#orderNotes').addEventListener('input', (e) => {
        state.cart.notes = e.target.value;
    });
    $('#discountType').addEventListener('change', (e) => {
        state.cart.discountType = e.target.value;
        const valInput = $('#discountValue');
        valInput.disabled = e.target.value === 'none';
        if (e.target.value === 'none') {
            valInput.value = '0';
            state.cart.discountValue = 0;
        }
        renderTotals();
    });
    $('#discountValue').addEventListener('input', (e) => {
        state.cart.discountValue = Math.max(0, Number(e.target.value) || 0);
        renderTotals();
    });

    function computeCartTotals() {
        const taxInclusive = state.settings.tax_inclusive === '1';
        let subtotal = 0;
        const lines = state.cart.items.map((it) => {
            const lineGross = Number((it.unit_price * it.qty).toFixed(2));
            subtotal += lineGross;
            return { lineGross, gstRate: Number(it.gst_rate) || 0 };
        });
        subtotal = Number(subtotal.toFixed(2));

        let discountAmount = 0;
        if (subtotal > 0) {
            if (state.cart.discountType === 'percent') {
                const pct = Math.min(100, Math.max(0, Number(state.cart.discountValue) || 0));
                discountAmount = Number((subtotal * (pct / 100)).toFixed(2));
            } else if (state.cart.discountType === 'flat') {
                discountAmount = Number(Math.min(subtotal, Math.max(0, Number(state.cart.discountValue) || 0)).toFixed(2));
            }
        }

        let taxableTotal = 0;
        let cgstTotal = 0;
        let sgstTotal = 0;
        let remDisc = discountAmount;

        lines.forEach((l, idx) => {
            let lineDisc = 0;
            if (subtotal > 0 && discountAmount > 0) {
                if (idx === lines.length - 1) {
                    lineDisc = Number(remDisc.toFixed(2));
                } else {
                    lineDisc = Number((discountAmount * (l.lineGross / subtotal)).toFixed(2));
                    remDisc -= lineDisc;
                }
            }
            const net = Math.max(0, Number((l.lineGross - lineDisc).toFixed(2)));
            let taxable = net;
            let tax = 0;
            if (taxInclusive) {
                taxable = l.gstRate > 0 ? Number((net / (1 + l.gstRate / 100)).toFixed(2)) : net;
                tax = Number((net - taxable).toFixed(2));
            } else {
                tax = Number((net * (l.gstRate / 100)).toFixed(2));
            }
            const cgst = Number((tax / 2).toFixed(2));
            const sgst = Number((tax - cgst).toFixed(2));
            taxableTotal += taxable;
            cgstTotal += cgst;
            sgstTotal += sgst;
        });

        taxableTotal = Number(taxableTotal.toFixed(2));
        cgstTotal = Number(cgstTotal.toFixed(2));
        sgstTotal = Number(sgstTotal.toFixed(2));

        const preRound = taxInclusive
            ? Number((subtotal - discountAmount).toFixed(2))
            : Number((taxableTotal + cgstTotal + sgstTotal).toFixed(2));
        const grandTotal = Math.round(preRound);
        const roundOff = Number((grandTotal - preRound).toFixed(2));

        return { subtotal, discountAmount, taxableTotal, cgstTotal, sgstTotal, roundOff, grandTotal };
    }

    function addItemToCart(menuItem) {
        const existing = state.cart.items.find((it) => it.menu_item_id === menuItem.id && !it.item_note);
        if (existing) {
            existing.qty += 1;
        } else {
            state.cart.items.push({
                id: null,
                menu_item_id: menuItem.id,
                item_name: menuItem.name,
                unit_price: Number(menuItem.price),
                gst_rate: Number(menuItem.gst_rate),
                is_veg: menuItem.is_veg,
                qty: 1,
                item_note: '',
                kot_sent_qty: 0,
            });
        }
        renderCart();
    }

    function resetCart() {
        state.cart = {
            orderId: null,
            orderNumber: null,
            orderType: 'dine_in',
            tableId: '',
            customerName: '',
            customerPhone: '',
            customerAddress: '',
            notes: '',
            isHeld: 0,
            billPrinted: 0,
            discountType: 'none',
            discountValue: 0,
            items: [],
        };
        setOrderType('dine_in');
        $('#tableSelect').value = '';
        $('#dineInCustomer').value = '';
        $('#custName').value = '';
        $('#custPhone').value = '';
        $('#custAddress').value = '';
        $('#orderNotes').value = '';
        $('#discountType').value = 'none';
        $('#discountValue').value = '0';
        $('#discountValue').disabled = true;
        closeMobileCart();
        renderTableSelect();
        renderCart();
    }

    $('#btnNewOrder').addEventListener('click', resetCart);

    function openMobileCart() {
        $('#cartPane').classList.add('drawer-open');
        $('#mobileCartBackdrop').classList.add('open');
    }
    function closeMobileCart() {
        $('#cartPane').classList.remove('drawer-open');
        $('#mobileCartBackdrop').classList.remove('open');
    }
    $('#mobileCartBar').addEventListener('click', openMobileCart);
    $('#btnCloseMobileCart').addEventListener('click', closeMobileCart);
    $('#mobileCartBackdrop').addEventListener('click', closeMobileCart);

    function renderCart() {
        const orderLabel = state.cart.orderNumber ? state.cart.orderNumber : t('new_order', 'New Order');
        $('#currentOrderLabel').innerHTML = escapeHtml(orderLabel) + (state.cart.isHeld ? ' <span class="held-mini-tag">HOLD</span>' : '');
        const holdSpan = $('#btnToggleHold span');
        if (holdSpan) holdSpan.textContent = state.cart.isHeld ? t('unhold_btn', 'Resume') : t('hold_btn', 'Hold');

        const wrap = $('#cartItems');
        if (!state.cart.items.length) {
            wrap.innerHTML = '<div class="empty-state"><i class="fas fa-shopping-basket"></i><p>' + escapeHtml(t('empty_cart', 'Tap menu items to add to order')) + '</p></div>';
            renderTotals();
            return;
        }

        wrap.innerHTML = state.cart.items.map((it, idx) => {
            const sentBadge = it.kot_sent_qty > 0
                ? '<span class="kot-sent-tag">KOT: ' + it.kot_sent_qty + '</span>'
                : '';
            const noteHtml = it.item_note
                ? '<div class="cart-item-note">Note: ' + escapeHtml(it.item_note) + '</div>'
                : '';
            return (
                '<div class="cart-item">' +
                    '<div class="cart-item-info">' +
                        '<div class="cart-item-name">' + escapeHtml(it.item_name) + '</div>' +
                        '<div class="cart-item-sub">' + fmtMoney(it.unit_price) + ' · ' + it.gst_rate + '% ' + sentBadge + '</div>' +
                        noteHtml +
                        '<div class="cart-item-links">' +
                            '<button type="button" data-note="' + idx + '"><i class="fas fa-sticky-note"></i> Note</button>' +
                            '<button type="button" class="rm" data-rm="' + idx + '"><i class="fas fa-times"></i> Remove</button>' +
                        '</div>' +
                    '</div>' +
                    '<div class="cart-item-controls">' +
                        '<div class="qty-stepper">' +
                            '<button type="button" data-dec="' + idx + '">−</button>' +
                            '<span>' + it.qty + '</span>' +
                            '<button type="button" data-inc="' + idx + '">+</button>' +
                        '</div>' +
                        '<span class="cart-item-line">' + fmtMoney(it.unit_price * it.qty) + '</span>' +
                    '</div>' +
                '</div>'
            );
        }).join('');

        wrap.querySelectorAll('[data-inc]').forEach((b) => {
            b.addEventListener('click', () => {
                state.cart.items[Number(b.dataset.inc)].qty += 1;
                renderCart();
            });
        });
        wrap.querySelectorAll('[data-dec]').forEach((b) => {
            b.addEventListener('click', () => {
                const idx = Number(b.dataset.dec);
                const item = state.cart.items[idx];
                if (item.qty > 1) {
                    item.qty -= 1;
                } else {
                    state.cart.items.splice(idx, 1);
                }
                renderCart();
            });
        });
        wrap.querySelectorAll('[data-rm]').forEach((b) => {
            b.addEventListener('click', () => {
                state.cart.items.splice(Number(b.dataset.rm), 1);
                renderCart();
            });
        });
        wrap.querySelectorAll('[data-note]').forEach((b) => {
            b.addEventListener('click', () => {
                const idx = Number(b.dataset.note);
                $('#noteItemIndex').value = idx;
                $('#noteModalTitle').textContent = 'Note: ' + state.cart.items[idx].item_name;
                $('#noteItemText').value = state.cart.items[idx].item_note || '';
                openModal('noteModal');
            });
        });

        renderTotals();
    }

    $('#noteForm').addEventListener('submit', function(e) {
        e.preventDefault();
        const idx = Number($('#noteItemIndex').value);
        if (state.cart.items[idx]) {
            state.cart.items[idx].item_note = $('#noteItemText').value.trim();
        }
        closeModal('noteModal');
        renderCart();
    });

    function renderTotals() {
        const totals = computeCartTotals();
        $('#totSubtotal').textContent = fmtMoney(totals.subtotal);
        $('#rowDiscount').classList.toggle('hidden', totals.discountAmount <= 0);
        $('#totDiscount').textContent = '-' + fmtMoney(totals.discountAmount);
        $('#labelTaxable').textContent = state.settings.tax_inclusive === '1' ? 'Taxable (excl. GST)' : t('taxable_value', 'Taxable Value');
        $('#totTaxable').textContent = fmtMoney(totals.taxableTotal);
        $('#totCgst').textContent = fmtMoney(totals.cgstTotal);
        $('#totSgst').textContent = fmtMoney(totals.sgstTotal);
        $('#rowRoundOff').classList.toggle('hidden', Math.abs(totals.roundOff) < 0.005);
        $('#totRoundOff').textContent = (totals.roundOff >= 0 ? '+' : '') + fmtMoney(totals.roundOff);
        $('#totGrand').textContent = fmtMoney(totals.grandTotal);

        const totalQty = state.cart.items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
        const mobSum = $('#mobileCartSummary');
        if (mobSum) mobSum.textContent = totalQty + (totalQty === 1 ? ' item' : ' items') + ' · ' + fmtMoney(totals.grandTotal);
    }

    async function loadOrderIntoCart(orderId) {
        const order = await api('orders.php?id=' + orderId);
        state.cart = {
            orderId: order.id,
            orderNumber: order.order_number,
            orderType: order.order_type,
            tableId: order.table_id ? String(order.table_id) : '',
            customerName: order.customer_name || '',
            customerPhone: order.customer_phone || '',
            customerAddress: order.customer_address || '',
            notes: order.notes || '',
            isHeld: Number(order.is_held) || 0,
            billPrinted: Number(order.bill_printed) || 0,
            discountType: order.discount_type || 'none',
            discountValue: Number(order.discount_value) || 0,
            items: (order.items || []).map((it) => ({
                id: it.id,
                menu_item_id: it.menu_item_id,
                item_name: it.item_name,
                unit_price: Number(it.unit_price),
                gst_rate: Number(it.gst_rate),
                is_veg: it.is_veg,
                qty: Number(it.qty),
                item_note: it.item_note || '',
                kot_sent_qty: Number(it.kot_sent_qty) || 0,
            })),
        };
        setOrderType(state.cart.orderType);
        renderTableSelect();
        $('#tableSelect').value = state.cart.tableId;
        $('#dineInCustomer').value = state.cart.customerName;
        $('#custName').value = state.cart.customerName;
        $('#custPhone').value = state.cart.customerPhone;
        $('#custAddress').value = state.cart.customerAddress;
        $('#orderNotes').value = state.cart.notes;
        $('#discountType').value = state.cart.discountType;
        $('#discountValue').value = state.cart.discountValue;
        $('#discountValue').disabled = state.cart.discountType === 'none';
        renderCart();
    }

    async function saveOrder(sendKot) {
        if (!state.cart.items.length) {
            showToast('Add at least one item to the order.', 'error');
            return null;
        }
        if (state.cart.orderType === 'dine_in' && !state.cart.tableId) {
            showToast('Please select a dine-in table.', 'error');
            return null;
        }
        const payload = {
            id: state.cart.orderId || undefined,
            order_type: state.cart.orderType,
            table_id: state.cart.orderType === 'dine_in' ? Number(state.cart.tableId) : null,
            customer_name: state.cart.customerName,
            customer_phone: state.cart.customerPhone,
            customer_address: state.cart.customerAddress,
            notes: state.cart.notes,
            discount_type: state.cart.discountType,
            discount_value: Number(state.cart.discountValue) || 0,
            send_kot: !!sendKot,
            items: state.cart.items,
        };

        const isUpdate = !!state.cart.orderId;
        const endpoint = isUpdate ? ('orders.php' + (sendKot ? '?action=send_kot' : '')) : 'orders.php';
        const data = await api(endpoint, {
            method: isUpdate ? 'PUT' : 'POST',
            body: payload,
        });

        await loadOrderIntoCart(data.order.id);
        await Promise.all([loadTables(), loadOrders()]);

        if (sendKot) {
            if (data.kot) {
                showToast('KOT #' + data.kot.kot_number + ' sent to kitchen!', 'success');
                if (state.settings.auto_print_kot === '1') {
                    printKot(data.kot, data.order);
                }
            } else {
                showToast('Order saved. No new items to send to kitchen.', 'info');
            }
        } else {
            showToast('Order ' + data.order.order_number + ' saved!', 'success');
        }
        return data;
    }

    $('#btnSendKot').addEventListener('click', async () => {
        try {
            await saveOrder(true);
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    $('#btnPrintDraftBill').addEventListener('click', async () => {
        try {
            const saved = await saveOrder(false);
            if (!saved) return;
            await api('orders.php?action=mark_printed', {
                method: 'PUT',
                body: { order_id: saved.order.id },
            });
            state.cart.billPrinted = 1;
            await loadTables();
            printInvoice(saved.order);
            showToast('Bill printed — table marked Printed.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    $('#btnToggleHold').addEventListener('click', async () => {
        try {
            let orderId = state.cart.orderId;
            if (!orderId) {
                const saved = await saveOrder(false);
                if (!saved) return;
                orderId = saved.order.id;
            }
            const nextHeld = state.cart.isHeld ? 0 : 1;
            await api('orders.php?action=toggle_hold', {
                method: 'PUT',
                body: { order_id: orderId, is_held: nextHeld },
            });
            state.cart.isHeld = nextHeld;
            await Promise.all([loadTables(), loadOrders()]);
            renderCart();
            showToast(nextHeld ? 'Order placed on Hold.' : 'Order resumed.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    // -----------------------------------------------------------------------
    // Payment Settlement Modal
    // -----------------------------------------------------------------------
    function getOrderSettleBlockReason(order) {
        const unsentQty = (order.items || []).reduce((sum, it) => sum + Math.max(0, (Number(it.qty) || 0) - (Number(it.kot_sent_qty) || 0)), 0);
        if (unsentQty > 0) {
            return 'Cannot settle bill yet: ' + unsentQty + ' item(s) have not been sent to the kitchen. Click "Save & KOT" first.';
        }
        const activeKots = (order.kots || []).filter((k) => k.status !== 'void');
        if (!activeKots.length) {
            return 'Cannot settle bill yet: send the order to the kitchen (KOT) and mark it Served first.';
        }
        const unserved = activeKots
            .filter((k) => k.status !== 'served')
            .map((k) => 'KOT #' + k.kot_number + ' (' + k.status + ')');
        if (unserved.length) {
            return 'Cannot settle bill until all food is served. Pending: ' + unserved.join(', ') + '.';
        }
        return null;
    }

    async function openPaymentModal() {
        try {
            const saved = await saveOrder(false);
            if (!saved) return;
            const blockReason = getOrderSettleBlockReason(saved.order);
            if (blockReason) {
                showToast(blockReason, 'error');
                return;
            }
            state.pendingOrderForPay = saved.order;
            $('#payOrderLabel').textContent = saved.order.order_number + (saved.order.table_code ? ' · ' + saved.order.table_code : '');
            $('#payGrandTotal').textContent = fmtMoney(saved.order.grand_total);
            $('#payCustName').value = saved.order.customer_name || '';
            $('#payCustPhone').value = saved.order.customer_phone || '';
            state.paymentRows = [{ method: 'cash', amount: saved.order.grand_total, reference_no: '' }];
            renderPaymentRows();
            openModal('payModal');
            if (!$('#payCustName').value.trim()) {
                setTimeout(() => $('#payCustName').focus(), 80);
            } else if ($('#payCustPhone').value.replace(/\D/g, '').length < 10) {
                setTimeout(() => $('#payCustPhone').focus(), 80);
            }
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    $('#btnOpenPay').addEventListener('click', openPaymentModal);

    $$('.pay-quick-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (!state.pendingOrderForPay) return;
            state.paymentRows = [{
                method: btn.dataset.method,
                amount: state.pendingOrderForPay.grand_total,
                reference_no: '',
            }];
            renderPaymentRows();
        });
    });

    $('#btnAddSplitRow').addEventListener('click', () => {
        if (!state.pendingOrderForPay) return;
        const entered = state.paymentRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const remaining = Math.max(0, Number((state.pendingOrderForPay.grand_total - entered).toFixed(2)));
        state.paymentRows.push({ method: 'upi', amount: remaining, reference_no: '' });
        renderPaymentRows();
    });

    function renderPaymentRows() {
        const wrap = $('#paymentRows');
        wrap.innerHTML = state.paymentRows.map((row, idx) => (
            '<div class="payment-row">' +
                '<select class="form-control form-control-sm" data-pm-idx="' + idx + '">' +
                    '<option value="cash"' + (row.method === 'cash' ? ' selected' : '') + '>Cash</option>' +
                    '<option value="upi"' + (row.method === 'upi' ? ' selected' : '') + '>UPI</option>' +
                    '<option value="card"' + (row.method === 'card' ? ' selected' : '') + '>Card</option>' +
                '</select>' +
                '<input type="number" class="form-control form-control-sm" data-pa-idx="' + idx + '" min="0" step="0.01" value="' + row.amount + '" placeholder="Amount">' +
                '<input type="text" class="form-control form-control-sm" data-pr-idx="' + idx + '" value="' + escapeHtml(row.reference_no || '') + '" placeholder="Ref / UTR (opt)">' +
                (state.paymentRows.length > 1
                    ? '<button type="button" class="btn btn-outline btn-sm" data-pdel-idx="' + idx + '">&times;</button>'
                    : '<span></span>') +
            '</div>'
        )).join('');

        wrap.querySelectorAll('[data-pm-idx]').forEach((el) => {
            el.addEventListener('change', () => {
                state.paymentRows[Number(el.dataset.pmIdx)].method = el.value;
                updatePayBalance();
            });
        });
        wrap.querySelectorAll('[data-pa-idx]').forEach((el) => {
            el.addEventListener('input', () => {
                state.paymentRows[Number(el.dataset.paIdx)].amount = Number(el.value) || 0;
                updatePayBalance();
            });
        });
        wrap.querySelectorAll('[data-pr-idx]').forEach((el) => {
            el.addEventListener('input', () => {
                state.paymentRows[Number(el.dataset.prIdx)].reference_no = el.value.trim();
            });
        });
        wrap.querySelectorAll('[data-pdel-idx]').forEach((el) => {
            el.addEventListener('click', () => {
                state.paymentRows.splice(Number(el.dataset.pdelIdx), 1);
                renderPaymentRows();
            });
        });

        updatePayBalance();
    }

    function buildUpiUri(amount, note) {
        const upi = (state.settings.upi_id || '').trim();
        if (!upi) return '';
        const params = new URLSearchParams({
            pa: upi,
            pn: state.settings.store_name || 'The Italian Pantry',
            am: Number(amount).toFixed(2),
            cu: 'INR',
            tn: note || 'POS Bill',
        });
        return 'upi://pay?' + params.toString();
    }

    function updatePayBalance() {
        if (!state.pendingOrderForPay) return;
        const total = Number(state.pendingOrderForPay.grand_total) || 0;
        const entered = state.paymentRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const diff = Number((entered - total).toFixed(2));
        $('#payEntered').textContent = fmtMoney(entered);
        if (diff >= -0.01) {
            $('#payBalanceLabel').textContent = diff > 0.01 ? 'Change Due' : 'Balanced';
            $('#payBalance').textContent = fmtMoney(Math.max(0, diff));
        } else {
            $('#payBalanceLabel').textContent = 'Remaining';
            $('#payBalance').textContent = fmtMoney(Math.abs(diff));
        }

        // Show UPI QR preview if UPI method selected & UPI ID configured
        const upiRow = state.paymentRows.find((r) => r.method === 'upi' && Number(r.amount) > 0);
        const qrWrap = $('#payUpiQrWrap');
        const qrEl = $('#payUpiQr');
        if (upiRow && state.settings.upi_id && typeof QRCode !== 'undefined') {
            qrWrap.classList.remove('hidden');
            qrEl.innerHTML = '';
            const uri = buildUpiUri(upiRow.amount, state.pendingOrderForPay.order_number);
            new QRCode(qrEl, { text: uri, width: 120, height: 120 });
            $('#payUpiLabel').textContent = 'Scan to pay ' + fmtMoney(upiRow.amount) + ' (' + state.settings.upi_id + ')';
        } else {
            qrWrap.classList.add('hidden');
        }
    }

    $('#btnConfirmPay').addEventListener('click', async () => {
        if (!state.pendingOrderForPay) return;
        const custName = $('#payCustName').value.trim();
        const custPhone = $('#payCustPhone').value.trim();
        const phoneDigits = custPhone.replace(/\D/g, '');
        if (!custName) {
            $('#payCustName').focus();
            showToast('Customer name is required to settle the bill.', 'error');
            return;
        }
        if (phoneDigits.length < 10) {
            $('#payCustPhone').focus();
            showToast('Please enter a valid 10-digit customer phone number.', 'error');
            return;
        }
        const btn = $('#btnConfirmPay');
        btn.disabled = true;
        try {
            const data = await api('payments.php', {
                method: 'POST',
                body: {
                    order_id: state.pendingOrderForPay.id,
                    customer_name: custName,
                    customer_phone: custPhone,
                    payments: state.paymentRows.map((r) => ({
                        method: r.method,
                        amount: Number(r.amount) || 0,
                        tendered_amount: r.method === 'cash' ? (Number(r.amount) || 0) : null,
                        reference_no: r.reference_no || '',
                    })),
                },
            });
            const shouldPrint = $('#chkPrintAfterPay').checked;
            closeModal('payModal');
            closeMobileCart();
            resetCart();
            state.lastSettledOrder = data.order;
            await Promise.all([loadTables(), loadOrders()]);
            showToast('Settled! Invoice ' + data.invoice_number, 'success');
            $('#settledInvoiceText').textContent = 'Invoice: ' + data.invoice_number;
            $('#settledAmountText').textContent = 'Total Paid: ' + fmtMoney(data.order.grand_total);
            openModal('settledModal');
            if (shouldPrint) {
                printInvoice(data.order);
            }
        } catch (err) {
            showToast(err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    });

    function buildWhatsappBillUrl(order) {
        const s = state.settings;
        const lines = [];
        lines.push('*' + (s.store_name || 'The Italian Pantry') + '*');
        if (s.store_address) lines.push(s.store_address);
        if (s.gstin) lines.push('GSTIN: ' + s.gstin);
        lines.push('------------------------');
        lines.push('Invoice: ' + (order.invoice_number || order.order_number));
        lines.push('Date: ' + (order.settled_at || order.created_at || '').slice(0, 16));
        lines.push('------------------------');
        (order.items || []).forEach((it) => {
            lines.push(it.qty + ' x ' + it.item_name + ' - ' + fmtMoney(it.line_total));
        });
        lines.push('------------------------');
        if (Number(order.discount_amount) > 0) lines.push('Discount: -' + fmtMoney(order.discount_amount));
        lines.push('Taxable: ' + fmtMoney(order.taxable_amount));
        lines.push('CGST: ' + fmtMoney(order.cgst_amount) + ' | SGST: ' + fmtMoney(order.sgst_amount));
        lines.push('*Grand Total: ' + fmtMoney(order.grand_total) + '*');
        if (order.payments && order.payments.length) {
            lines.push('Paid via: ' + order.payments.map((p) => p.method.toUpperCase()).join(', '));
        }
        lines.push('');
        lines.push(s.receipt_footer || 'Thank you for dining with us!');
        if (s.google_review_url) {
            lines.push('');
            lines.push('Loved your meal? Rate us on Google:');
            lines.push(s.google_review_url);
        }
        const digits = String(order.customer_phone || '').replace(/\D/g, '');
        const waPhone = digits.length === 10 ? '91' + digits : digits;
        return 'https://wa.me/' + waPhone + '?text=' + encodeURIComponent(lines.join('\n'));
    }

    $('#btnSettledWhatsapp').addEventListener('click', () => {
        if (!state.lastSettledOrder) return;
        window.open(buildWhatsappBillUrl(state.lastSettledOrder), '_blank', 'noopener');
    });

    $('#btnSettledPrint').addEventListener('click', () => {
        if (!state.lastSettledOrder) return;
        printInvoice(state.lastSettledOrder);
    });

    // -----------------------------------------------------------------------
    // Orders & Invoices History
    // -----------------------------------------------------------------------
    let latestOpenCount = 0;

    async function loadOrders() {
        const params = new URLSearchParams();
        if (state.orderStatusFilter === 'held') {
            params.set('status', 'open');
            params.set('held', '1');
        } else {
            params.set('status', state.orderStatusFilter);
        }
        if (state.orderStatusFilter !== 'open' && state.orderStatusFilter !== 'held' && $('#orderDateFilter').value) {
            params.set('date', $('#orderDateFilter').value);
        }
        const q = $('#orderSearchInput').value.trim();
        if (q) params.set('q', q);

        const rows = await api('orders.php?' + params.toString());
        if (state.orderStatusFilter === 'open') {
            latestOpenCount = rows.length;
        } else {
            try {
                const openOnly = await api('orders.php?status=open');
                latestOpenCount = openOnly.length;
            } catch (e) { /* ignore */ }
        }
        updateBadges();

        const tbody = $('#ordersTableBody');
        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="8" class="muted-text">No orders found.</td></tr>';
            return;
        }
        tbody.innerHTML = rows.map((o) => {
            const typeLabel = o.order_type === 'dine_in'
                ? 'Dine-in' + (o.table_code ? ' · ' + o.table_code : '')
                : (o.order_type === 'delivery' ? 'Delivery' : 'Takeaway');
            const holdTag = o.is_held ? ' <span class="held-mini-tag">HOLD</span>' : '';
            const printedTag = o.bill_printed && o.status === 'open' ? ' <span class="held-mini-tag" style="color:#81d4fa;background:rgba(41,182,246,0.2);">PRINTED</span>' : '';
            const title = o.invoice_number
                ? '<strong>' + escapeHtml(o.invoice_number) + '</strong><br><span class="muted-text">' + escapeHtml(o.order_number) + '</span>'
                : '<strong>' + escapeHtml(o.order_number) + '</strong>' + holdTag + printedTag;
            const timeStr = (o.settled_at || o.created_at || '').slice(11, 16);
            let actions = '';
            if (o.status === 'open') {
                actions += '<button class="btn btn-gold btn-sm" data-ord-open="' + o.id + '">Open</button> ';
                actions += '<button class="btn btn-outline btn-sm" data-ord-kot="' + o.id + '" title="Reprint Latest KOT"><i class="fas fa-fire"></i></button> ';
                actions += '<button class="btn btn-outline btn-sm" data-ord-void="' + o.id + '" data-ord-num="' + escapeHtml(o.order_number) + '" title="Void"><i class="fas fa-ban"></i></button>';
            } else if (o.status === 'settled') {
                actions += '<button class="btn btn-success btn-sm" data-ord-wa="' + o.id + '" title="Send on WhatsApp"><i class="fab fa-whatsapp"></i></button> ';
                actions += '<button class="btn btn-outline btn-sm" data-ord-print="' + o.id + '"><i class="fas fa-print"></i> Bill</button> ';
                actions += '<button class="btn btn-outline btn-sm" data-ord-void="' + o.id + '" data-ord-num="' + escapeHtml(o.invoice_number || o.order_number) + '" title="Void"><i class="fas fa-ban"></i></button>';
            } else {
                actions += '<span class="muted-text">' + escapeHtml(o.void_reason || 'Voided') + '</span>';
            }

            return (
                '<tr>' +
                    '<td>' + title + '</td>' +
                    '<td>' + escapeHtml(typeLabel) + '</td>' +
                    '<td>' + escapeHtml(o.customer_name || '-') + (o.customer_phone ? '<br><span class="muted-text">' + escapeHtml(o.customer_phone) + '</span>' : '') + '</td>' +
                    '<td>' + o.item_count + '</td>' +
                    '<td><strong>' + fmtMoney(o.grand_total) + '</strong></td>' +
                    '<td>' + escapeHtml((o.payment_methods || '-').toUpperCase()) + '</td>' +
                    '<td>' + escapeHtml(timeStr) + '</td>' +
                    '<td class="text-right">' + actions + '</td>' +
                '</tr>'
            );
        }).join('');

        tbody.querySelectorAll('[data-ord-open]').forEach((b) => {
            b.addEventListener('click', async () => {
                await loadOrderIntoCart(Number(b.dataset.ordOpen));
                switchTab('billingTab');
            });
        });
        tbody.querySelectorAll('[data-ord-wa]').forEach((b) => {
            b.addEventListener('click', async () => {
                const order = await api('orders.php?id=' + b.dataset.ordWa);
                window.open(buildWhatsappBillUrl(order), '_blank', 'noopener');
            });
        });
        tbody.querySelectorAll('[data-ord-print]').forEach((b) => {
            b.addEventListener('click', async () => {
                const order = await api('orders.php?id=' + b.dataset.ordPrint);
                printInvoice(order);
            });
        });
        tbody.querySelectorAll('[data-ord-kot]').forEach((b) => {
            b.addEventListener('click', async () => {
                const order = await api('orders.php?id=' + b.dataset.ordKot);
                if (order.kots && order.kots.length) {
                    printKot(order.kots[0], order);
                } else {
                    showToast('No KOT sent for this order yet.', 'info');
                }
            });
        });
        tbody.querySelectorAll('[data-ord-void]').forEach((b) => {
            b.addEventListener('click', () => {
                $('#voidOrderId').value = b.dataset.ordVoid;
                $('#voidOrderLabel').textContent = 'Void order ' + b.dataset.ordNum + '?';
                $('#voidReason').value = '';
                openModal('voidModal');
            });
        });
    }

    $$('#orderStatusFilter .seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            $$('#orderStatusFilter .seg-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            state.orderStatusFilter = btn.dataset.status;
            loadOrders();
        });
    });

    $('#orderDateFilter').addEventListener('change', loadOrders);
    $('#orderSearchInput').addEventListener('input', loadOrders);
    $('#btnRefreshOrders').addEventListener('click', loadOrders);

    $('#voidForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        try {
            await api('orders.php?action=void', {
                method: 'POST',
                body: {
                    order_id: Number($('#voidOrderId').value),
                    void_reason: $('#voidReason').value.trim(),
                },
            });
            closeModal('voidModal');
            if (String(state.cart.orderId) === $('#voidOrderId').value) {
                resetCart();
            }
            await Promise.all([loadTables(), loadOrders()]);
            showToast('Order voided.', 'success');
        } catch (err) {
            showToast(err.message, 'error');
        }
    });

    function updateBadges() {
        const occ = state.tables.filter((tRow) => tRow.status === 'occupied').length;
        $('#occupiedBadge').textContent = occ;
        $('#openOrdersBadge').textContent = latestOpenCount;
    }

    // -----------------------------------------------------------------------
    // QR Table Order Approval Queue
    // -----------------------------------------------------------------------
    async function loadQrQueue() {
        try {
            const data = await api('qr_orders.php');
            const reqs = data.requests || [];
            const currentIds = new Set(reqs.map((r) => r.id));
            if (state.qrInitDone) {
                let hasNew = false;
                currentIds.forEach((id) => {
                    if (!state.lastQrIds.has(id)) hasNew = true;
                });
                if (hasNew) {
                    playChime();
                    showToast('New QR Table Order waiting for approval!', 'info');
                }
            }
            state.lastQrIds = currentIds;
            state.qrInitDone = true;
            state.qrRequests = reqs;

            const badge = $('#qrPendingBadge');
            const btn = $('#btnOpenQrQueue');
            badge.textContent = reqs.length;
            badge.classList.toggle('hidden', reqs.length === 0);
            btn.classList.toggle('has-pending', reqs.length > 0);
            renderQrQueue();
        } catch (e) { /* silent on background poll */ }
    }

    function renderQrQueue() {
        const wrap = $('#qrQueueList');
        if (!wrap) return;
        if (!state.qrRequests.length) {
            wrap.innerHTML = '<div class="empty-state">No pending QR orders right now.</div>';
            return;
        }
        wrap.innerHTML = state.qrRequests.map((r) => (
            '<div class="qr-req-card">' +
                '<div class="qr-req-head">' +
                    '<strong>Table ' + escapeHtml(r.table_code) + (r.table_zone ? ' · ' + escapeHtml(r.table_zone) : '') + '</strong>' +
                    '<span class="muted-text">' + (r.elapsed_minutes || 0) + 'm ago</span>' +
                '</div>' +
                ((r.customer_name || r.customer_phone)
                    ? '<div class="muted-text">' + escapeHtml(r.customer_name || 'Guest') + (r.customer_phone ? ' · ' + escapeHtml(r.customer_phone) : '') + '</div>'
                    : '') +
                '<ul class="qr-req-items">' +
                    (r.items || []).map((it) => '<li><span><b>' + it.qty + '×</b> ' + escapeHtml(it.item_name) + '</span><span>' + fmtMoney(it.unit_price * it.qty) + '</span></li>').join('') +
                '</ul>' +
                (r.notes ? '<div class="muted-text"><em>Note: ' + escapeHtml(r.notes) + '</em></div>' : '') +
                '<div class="qr-req-actions">' +
                    '<button type="button" class="btn btn-success btn-sm" data-qr-approve="' + r.id + '"><i class="fas fa-check"></i> Approve &amp; Send KOT</button>' +
                    '<button type="button" class="btn btn-outline btn-sm" data-qr-reject="' + r.id + '"><i class="fas fa-times"></i> Reject</button>' +
                '</div>' +
            '</div>'
        )).join('');

        wrap.querySelectorAll('[data-qr-approve]').forEach((b) => {
            b.addEventListener('click', async () => {
                b.disabled = true;
                try {
                    const res = await api('qr_orders.php?action=approve', { method: 'POST', body: { id: Number(b.dataset.qrApprove) } });
                    showToast('QR order approved! KOT #' + res.kot_number + ' sent to kitchen.', 'success');
                    await Promise.all([loadQrQueue(), loadTables(), loadOrders()]);
                } catch (err) {
                    showToast(err.message, 'error');
                    b.disabled = false;
                }
            });
        });

        wrap.querySelectorAll('[data-qr-reject]').forEach((b) => {
            b.addEventListener('click', async () => {
                try {
                    await api('qr_orders.php?action=reject', { method: 'POST', body: { id: Number(b.dataset.qrReject) } });
                    showToast('QR request rejected.', 'info');
                    await loadQrQueue();
                } catch (err) {
                    showToast(err.message, 'error');
                }
            });
        });
    }

    $('#btnOpenQrQueue').addEventListener('click', async () => {
        await loadQrQueue();
        openModal('qrQueueModal');
    });
    $('#btnRefreshQrQueue').addEventListener('click', loadQrQueue);

    // Language Switcher Events
    $$('#langSwitch .lang-btn').forEach((btn) => {
        btn.addEventListener('click', () => applyLanguage(btn.dataset.lang));
    });

    // Register lightweight PWA Service Worker
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(() => {});
    }

    // (Reports & Analytics Hub is handled by pos/reports.js)

    // -----------------------------------------------------------------------
    // Thermal Printing (58mm / 80mm GST Invoice & KOT)
    // -----------------------------------------------------------------------
    function printInvoice(order) {
        const s = state.settings;
        const itemsHtml = (order.items || []).map((it) => (
            '<tr>' +
                '<td>' + escapeHtml(it.item_name) + '</td>' +
                '<td class="r">' + it.qty + '</td>' +
                '<td class="r">' + Number(it.unit_price).toFixed(2) + '</td>' +
                '<td class="r">' + Number(it.line_total).toFixed(2) + '</td>' +
            '</tr>'
        )).join('');

        const payHtml = (order.payments || []).map((p) => (
            '<div class="receipt-row"><span>' + p.method.toUpperCase() + (p.reference_no ? ' (' + escapeHtml(p.reference_no) + ')' : '') + '</span><span>' + fmtMoney(p.amount) + '</span></div>'
        )).join('');

        const typeLabel = order.order_type === 'dine_in'
            ? 'Dine-in' + (order.table_code ? ' / ' + order.table_code : '')
            : (order.order_type === 'delivery' ? 'Delivery' : 'Takeaway');

        const printArea = $('#printArea');
        printArea.innerHTML =
            '<div class="receipt-center">' +
                '<div class="receipt-title">' + escapeHtml(s.store_name || 'The Italian Pantry') + '</div>' +
                (s.store_address ? '<div>' + escapeHtml(s.store_address) + '</div>' : '') +
                (s.store_phone ? '<div>Ph: ' + escapeHtml(s.store_phone) + '</div>' : '') +
                (s.gstin ? '<div>GSTIN: ' + escapeHtml(s.gstin) + '</div>' : '') +
                (s.fssai ? '<div>FSSAI: ' + escapeHtml(s.fssai) + '</div>' : '') +
            '</div>' +
            '<hr class="receipt-hr">' +
            '<div class="receipt-row"><span><b>TAX INVOICE</b></span><span>' + escapeHtml(order.invoice_number || order.order_number) + '</span></div>' +
            '<div class="receipt-row"><span>Type: ' + escapeHtml(typeLabel) + '</span><span>' + escapeHtml((order.settled_at || order.created_at || '').slice(0, 16)) + '</span></div>' +
            (order.customer_name ? '<div>Cust: ' + escapeHtml(order.customer_name) + (order.customer_phone ? ' (' + escapeHtml(order.customer_phone) + ')' : '') + '</div>' : '') +
            (order.customer_address ? '<div>Addr: ' + escapeHtml(order.customer_address) + '</div>' : '') +
            '<hr class="receipt-hr">' +
            '<table class="receipt-table"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amt</th></tr></thead><tbody>' +
            itemsHtml +
            '</tbody></table>' +
            '<hr class="receipt-hr">' +
            '<div class="receipt-row"><span>Subtotal</span><span>' + fmtMoney(order.subtotal) + '</span></div>' +
            (Number(order.discount_amount) > 0 ? '<div class="receipt-row"><span>Discount</span><span>-' + fmtMoney(order.discount_amount) + '</span></div>' : '') +
            '<div class="receipt-row"><span>Taxable Value</span><span>' + fmtMoney(order.taxable_amount) + '</span></div>' +
            '<div class="receipt-row"><span>CGST</span><span>' + fmtMoney(order.cgst_amount) + '</span></div>' +
            '<div class="receipt-row"><span>SGST</span><span>' + fmtMoney(order.sgst_amount) + '</span></div>' +
            (Math.abs(Number(order.round_off)) >= 0.01 ? '<div class="receipt-row"><span>Round Off</span><span>' + fmtMoney(order.round_off) + '</span></div>' : '') +
            '<hr class="receipt-hr">' +
            '<div class="receipt-row receipt-grand"><span>TOTAL</span><span>' + fmtMoney(order.grand_total) + '</span></div>' +
            (payHtml ? '<hr class="receipt-hr">' + payHtml : '') +
            (s.upi_id ? '<div class="receipt-qr"><div id="receiptQr"></div><div>UPI: ' + escapeHtml(s.upi_id) + '</div></div>' : '') +
            '<hr class="receipt-hr">' +
            '<div class="receipt-center">' + escapeHtml(s.receipt_footer || 'Thank you!') + '</div>';

        if (s.upi_id && typeof QRCode !== 'undefined') {
            const qrTarget = printArea.querySelector('#receiptQr');
            if (qrTarget) {
                new QRCode(qrTarget, { text: buildUpiUri(order.grand_total, order.invoice_number || order.order_number), width: 100, height: 100 });
            }
        }

        setTimeout(() => window.print(), 120);
    }

    function printKot(kot, order) {
        const printArea = $('#printArea');
        const itemsHtml = (kot.items || []).map((it) => (
            '<tr>' +
                '<td><b>' + it.qty + ' x</b> ' + escapeHtml(it.item_name) + (it.item_note ? '<br><i>&nbsp;&nbsp;* ' + escapeHtml(it.item_note) + '</i>' : '') + '</td>' +
            '</tr>'
        )).join('');

        printArea.innerHTML =
            '<div class="receipt-center">' +
                '<div class="receipt-title">' + (kot.is_delta ? 'ADD-ON KOT' : 'KOT') + ' #' + kot.kot_number + '</div>' +
                '<div><b>' + escapeHtml(kot.table_label || order.order_type) + '</b></div>' +
                '<div>' + escapeHtml((kot.created_at || '').slice(0, 16)) + ' · ' + escapeHtml(order.order_number || '') + '</div>' +
            '</div>' +
            '<hr class="receipt-hr">' +
            '<table class="receipt-table"><tbody>' + itemsHtml + '</tbody></table>' +
            (kot.order_note ? '<hr class="receipt-hr"><div><b>Note:</b> ' + escapeHtml(kot.order_note) + '</div>' : '') +
            '<hr class="receipt-hr">';

        setTimeout(() => window.print(), 100);
    }

    // -----------------------------------------------------------------------
    // Keyboard Shortcuts
    // -----------------------------------------------------------------------
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            $$('.modal-overlay.active').forEach((m) => m.classList.remove('active'));
            return;
        }
        if ($('#posApp').classList.contains('hidden')) return;
        const tag = (e.target.tagName || '').toLowerCase();
        if (e.key === '/' && tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
            e.preventDefault();
            switchTab('billingTab');
            $('#menuSearch').focus();
        } else if (e.key === 'F8') {
            e.preventDefault();
            $('#btnSendKot').click();
        } else if (e.key === 'F9') {
            e.preventDefault();
            $('#btnOpenPay').click();
        }
    });

    bootAuth();
});
