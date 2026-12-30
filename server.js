// server.js - Local development server with upload & image rescue support
// Run with: node server.js
// Open: http://localhost:3000/backup-images.html or http://localhost:3000/admin.html

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const UPLOAD_DIR = path.join(ROOT_DIR, 'images', 'uploads');
const POS_DATA_DIR = path.join(ROOT_DIR, 'pos', 'data');
const POS_STORE_FILE = path.join(POS_DATA_DIR, 'dev-store.json');
const posSessions = new Map();

function posNow() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function posToday() {
    return posNow().slice(0, 10);
}

function posFyLabel() {
    const d = new Date();
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    return m >= 4 ? `${y}-${String(y + 1).slice(-2)}` : `${y - 1}-${String(y).slice(-2)}`;
}

function posHashPassword(pw) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(pw, salt, 32).toString('hex');
    return `${salt}:${derived}`;
}

function posVerifyPassword(pw, stored) {
    const parts = String(stored || '').split(':');
    if (parts.length !== 2) return false;
    const derived = crypto.scryptSync(pw, parts[0], 32);
    const expected = Buffer.from(parts[1], 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function posDefaultStore() {
    return {
        nextIds: { users: 1, categories: 7, items: 7, tables: 11, orders: 1, orderItems: 1, kots: 1, kotItems: 1, payments: 1, qrRequests: 1, qrItems: 1 },
        counters: {},
        users: [],
        settings: {
            store_name: 'The Italian Pantry',
            store_address: 'Ahmedabad, Gujarat',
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
            google_review_url: 'https://www.google.com/search?sca_esv=1aa2181320e8cba3&sxsrf=ANbL-n6O9xd0wrwde5k8Vc5V10_5Zk5Ljw:1781373694204&si=AL3DRZEsmMGCryMMFSHJ3StBhOdZ2-6yYkXd_doETEE1OR-qOWW7Jan7UtVdwbzfbEWFW6l9wLrC17M89AlI3gBLKH_H4o-AZgJziBsKcJ-jrPKP_vuXb7kyFfoOJhs5rnJbgNXtuHfebMebmQiyjVsewNeb-BFfQw%3D%3D&q=The+Italian+Pantry+Reviews&sa=X&ved=2ahUKEwjF_ISS5oSVAxWLS2wGHXkRLz4Q0bkNegQIOxAF&biw=1536&bih=730&dpr=1.25',
            loyalty_enabled: '1',
            loyalty_points_per_100: '5',
            loyalty_point_value: '1.00',
            webhook_url: '',
            razorpay_key_id: '',
            swiggy_outlet_id: '',
            zomato_outlet_id: '',
            tally_enabled: '0',
        },
        categories: [
            { id: 1, name: 'Starters', sort_order: 1, is_active: 1 },
            { id: 2, name: 'Pasta', sort_order: 2, is_active: 1 },
            { id: 3, name: 'Pizza', sort_order: 3, is_active: 1 },
            { id: 4, name: 'Beverages', sort_order: 4, is_active: 1 },
            { id: 5, name: 'Desserts', sort_order: 5, is_active: 1 },
            { id: 6, name: 'Pantry Retail', sort_order: 6, is_active: 1 },
        ],
        menuItems: [
            { id: 1, category_id: 6, external_id: 'food-1', name: 'Extra Virgin Olive Oil (250ml)', description: 'Cold-pressed Tuscan olives, rich peppery finish.', image_url: '../images/olive-oil.jpg', price: 650, gst_rate: 5, is_veg: 1, is_available: 1, sort_order: 1 },
            { id: 2, category_id: 2, external_id: 'food-2', name: 'Artisan Penne Arrabbiata', description: 'Bronze-drawn pasta in spicy San Marzano garlic tomato sauce.', image_url: 'https://images.unsplash.com/photo-1621996346565-e3dbc353d2e5?auto=format&fit=crop&w=400&q=80', price: 380, gst_rate: 5, is_veg: 1, is_available: 1, sort_order: 1 },
            { id: 3, category_id: 3, external_id: 'seed-pizza-1', name: 'Margherita Napoletana', description: 'San Marzano tomatoes, fresh buffalo mozzarella, basil.', image_url: '../images/plate.jpg', price: 420, gst_rate: 5, is_veg: 1, is_available: 1, sort_order: 1 },
            { id: 4, category_id: 1, external_id: 'seed-starter-1', name: 'Classic Bruschetta', description: 'Toasted sourdough with marinated tomatoes, basil & EVOO.', image_url: '../images/bread.jpg', price: 260, gst_rate: 5, is_veg: 1, is_available: 1, sort_order: 1 },
            { id: 5, category_id: 4, external_id: 'seed-bev-1', name: 'Iced Lemon Espresso', description: 'Double shot Italian espresso over ice with citrus twist.', image_url: '', price: 180, gst_rate: 5, is_veg: 1, is_available: 1, sort_order: 1 },
            { id: 6, category_id: 5, external_id: 'seed-des-1', name: 'Classic Tiramisu', description: 'Mascarpone cream layered with espresso-soaked savoiardi.', image_url: '', price: 320, gst_rate: 5, is_veg: 1, is_available: 1, sort_order: 1 },
        ],
        tables: Array.from({ length: 10 }, (_, i) => ({
            id: i + 1,
            code: `T${i + 1}`,
            name: `Table ${i + 1}`,
            zone: i < 6 ? 'AC Hall' : 'Outdoor',
            capacity: i >= 6 ? (i === 9 ? 8 : 6) : (i < 2 ? 2 : 4),
            is_active: 1,
            sort_order: i + 1,
        })),
        orders: [],
        orderItems: [],
        kots: [],
        kotItems: [],
        payments: [],
        qrRequests: [],
        qrItems: [],
    };
}

function posEnsureV3(store) {
    if (!store.roles) {
        store.roles = [
            { id: 1, name: 'Admin', description: 'Full access to all POS, stock, and settings modules.', permissions: ['dashboard', 'billing', 'tables', 'orders', 'menu', 'recipes', 'stock', 'roles', 'staff', 'loyalty', 'expenses', 'reports', 'settings', 'integrations', 'kitchen'], is_system: 1 },
            { id: 2, name: 'Manager', description: 'Runs daily operations, stock, expenses, and reports.', permissions: ['dashboard', 'billing', 'tables', 'orders', 'menu', 'recipes', 'stock', 'loyalty', 'expenses', 'reports', 'kitchen'], is_system: 1 },
            { id: 3, name: 'Cashier', description: 'Takes orders, prints bills, settles payments, and manages loyalty.', permissions: ['dashboard', 'billing', 'tables', 'orders', 'loyalty'], is_system: 1 },
            { id: 4, name: 'Waiter', description: 'Views tables, creates dine-in orders, and sends KOTs.', permissions: ['tables', 'billing', 'orders'], is_system: 1 },
            { id: 5, name: 'Kitchen', description: 'Uses Kitchen Display Screen to prepare and serve KOTs.', permissions: ['kitchen'], is_system: 1 },
        ];
    }
    if (!store.ingredients) {
        store.ingredients = [
            { id: 1, name: 'Buffalo Mozzarella', unit: 'g', current_stock: 3000, min_stock: 800, unit_cost: 1.2 },
            { id: 2, name: 'San Marzano Sauce', unit: 'ml', current_stock: 5000, min_stock: 1000, unit_cost: 0.35 },
            { id: 3, name: 'Artisan Penne Pasta', unit: 'g', current_stock: 6000, min_stock: 1500, unit_cost: 0.4 },
            { id: 4, name: 'Extra Virgin Olive Oil', unit: 'ml', current_stock: 4000, min_stock: 750, unit_cost: 1.5 },
            { id: 5, name: 'Sourdough Bread', unit: 'pcs', current_stock: 40, min_stock: 10, unit_cost: 28 },
            { id: 6, name: 'Mascarpone Cream', unit: 'g', current_stock: 1500, min_stock: 500, unit_cost: 1.4 },
        ];
    }
    if (!store.stockMovements) store.stockMovements = [];
    if (!store.recipes) store.recipes = [];
    if (!store.customers) store.customers = [];
    if (!store.loyaltyTxns) store.loyaltyTxns = [];
    if (!store.expenses) store.expenses = [];
    store.nextIds = Object.assign({ roles: 6, ingredients: 7, stockMovements: 1, recipes: 1, customers: 1, loyaltyTxns: 1, expenses: 1 }, store.nextIds);
}

const ALL_PERM_KEYS = [
    'dashboard', 'billing', 'tables', 'orders', 'menu', 'recipes',
    'stock', 'roles', 'staff', 'loyalty', 'expenses', 'reports',
    'settings', 'integrations', 'outlets', 'kitchen',
];

function posGetUserPerms(rawStore, user) {
    if (!user) return [];
    if (user.is_super_admin) return [...ALL_PERM_KEYS];
    let perms = [];
    if (user.role_id) {
        const r = rawStore.roles.find((x) => x.id === Number(user.role_id));
        if (r && Array.isArray(r.permissions)) perms = r.permissions;
    }
    if (!perms.length && user.role) {
        const r = rawStore.roles.find((x) => x.name.toLowerCase() === String(user.role).toLowerCase());
        if (r && Array.isArray(r.permissions)) perms = r.permissions;
    }
    return [...new Set(perms.filter((p) => p !== 'outlets'))];
}

function posCalcTier(spend) {
    if (spend >= 20000) return 'Platinum';
    if (spend >= 7500) return 'Gold';
    if (spend >= 2000) return 'Silver';
    return 'Bronze';
}

function posReadStore() {
    if (!fs.existsSync(POS_DATA_DIR)) {
        fs.mkdirSync(POS_DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(POS_STORE_FILE)) {
        const s = posDefaultStore();
        fs.writeFileSync(POS_STORE_FILE, JSON.stringify(s, null, 2));
        return s;
    }
    return JSON.parse(fs.readFileSync(POS_STORE_FILE, 'utf-8'));
}

const OUTLET_SCOPED_ARRAYS = [
    'categories', 'menuItems', 'tables', 'orders', 'kots',
    'payments', 'qrRequests', 'ingredients', 'stockMovements',
    'recipes', 'customers', 'loyaltyTxns', 'expenses',
];

function posEnsureV4(raw) {
    posEnsureV3(raw);
    if (!Array.isArray(raw.outlets) || !raw.outlets.length) {
        raw.outlets = [{
            id: 1,
            slug: 'italian-pantry',
            name: 'The Italian Pantry',
            tagline: 'IL BELL FAR NIENTE',
            logo_url: '../images/logo-round-png-01 (2).png',
            address: 'Ahmedabad, Gujarat',
            phone: '',
            gstin: '',
            fssai: '',
            invoice_prefix: 'TIP',
            instagram_handle: '@the.italianpantry',
            is_active: 1,
        }];
    }
    raw.nextIds = Object.assign({ outlets: 2 }, raw.nextIds);
    OUTLET_SCOPED_ARRAYS.forEach((key) => {
        if (!Array.isArray(raw[key])) raw[key] = [];
        raw[key].forEach((row) => {
            if (row && !row.outlet_id) row.outlet_id = 1;
        });
    });
    if (!raw.outletSettings) {
        raw.outletSettings = { 1: Object.assign({}, raw.settings || {}) };
    }
    if (!raw.outletCounters) {
        raw.outletCounters = { 1: Object.assign({}, raw.counters || {}) };
    }
    raw.users.forEach((u) => {
        if (u.is_super_admin === undefined) {
            u.is_super_admin = (u.role === 'admin' && !u.outlet_id) ? 1 : 0;
        }
    });
}

function posCreateOutletView(raw, outletId) {
    const oid = Number(outletId) || 1;
    if (!raw.outletSettings[oid]) {
        const o = raw.outlets.find((x) => x.id === oid);
        raw.outletSettings[oid] = {
            store_name: o ? o.name : 'Outlet',
            store_address: o ? (o.address || '') : '',
            store_phone: o ? (o.phone || '') : '',
            gstin: o ? (o.gstin || '') : '',
            fssai: o ? (o.fssai || '') : '',
            invoice_prefix: o ? (o.invoice_prefix || 'OUT') : 'OUT',
            default_gst_rate: '5.00',
            tax_inclusive: '0',
            paper_width: '80mm',
            upi_id: '',
            receipt_footer: o ? `Thank you for visiting ${o.name}!` : 'Thank you!',
            auto_print_kot: '0',
            google_review_url: '',
            loyalty_enabled: '1',
            loyalty_points_per_100: '5',
            loyalty_point_value: '1.00',
            webhook_url: '',
            razorpay_key_id: '',
            swiggy_outlet_id: '',
            zomato_outlet_id: '',
            tally_enabled: '0',
        };
    }
    if (!raw.outletCounters[oid]) raw.outletCounters[oid] = {};
    const view = {
        __parent: raw,
        __outletId: oid,
        nextIds: raw.nextIds,
        outlets: raw.outlets,
        users: raw.users,
        roles: raw.roles,
        orderItems: raw.orderItems,
        kotItems: raw.kotItems,
        qrItems: raw.qrItems,
        settings: raw.outletSettings[oid],
        counters: raw.outletCounters[oid],
    };
    OUTLET_SCOPED_ARRAYS.forEach((key) => {
        view[key] = raw[key].filter((row) => Number(row.outlet_id || 1) === oid);
    });
    return view;
}

function posWriteStore(store) {
    if (!fs.existsSync(POS_DATA_DIR)) {
        fs.mkdirSync(POS_DATA_DIR, { recursive: true });
    }
    if (store && store.__parent) {
        const raw = store.__parent;
        const oid = store.__outletId;
        OUTLET_SCOPED_ARRAYS.forEach((key) => {
            const others = raw[key].filter((row) => Number(row.outlet_id || 1) !== oid);
            const mine = (store[key] || []).map((row) => Object.assign({}, row, { outlet_id: oid }));
            raw[key] = others.concat(mine);
        });
        raw.outletSettings[oid] = store.settings;
        raw.outletCounters[oid] = store.counters;
        fs.writeFileSync(POS_STORE_FILE, JSON.stringify(raw, null, 2));
        return;
    }
    fs.writeFileSync(POS_STORE_FILE, JSON.stringify(store, null, 2));
}

function posNextId(store, key) {
    const id = store.nextIds[key] || 1;
    store.nextIds[key] = id + 1;
    return id;
}

function posNextCounter(store, series) {
    const next = (store.counters[series] || 0) + 1;
    store.counters[series] = next;
    return next;
}

function posCalcTotals(items, discountType = 'none', discountValue = 0, taxInclusive = false) {
    let subtotal = 0;
    const prepared = items.map((it) => {
        const unitPrice = Math.max(0, Number(it.unit_price) || 0);
        const qty = Math.max(1, parseInt(it.qty, 10) || 1);
        const gstRate = Math.max(0, Math.min(28, Number(it.gst_rate ?? 5) || 0));
        const lineTotal = Number((unitPrice * qty).toFixed(2));
        subtotal += lineTotal;
        return { ...it, unit_price: Number(unitPrice.toFixed(2)), qty, gst_rate: Number(gstRate.toFixed(2)), line_total: lineTotal };
    });
    subtotal = Number(subtotal.toFixed(2));
    const dType = ['none', 'percent', 'flat'].includes(discountType) ? discountType : 'none';
    let dVal = Math.max(0, Number(discountValue) || 0);
    let discountAmount = 0;
    if (subtotal > 0) {
        if (dType === 'percent') {
            dVal = Math.min(100, dVal);
            discountAmount = Number((subtotal * (dVal / 100)).toFixed(2));
        } else if (dType === 'flat') {
            discountAmount = Number(Math.min(subtotal, dVal).toFixed(2));
        }
    }
    let taxableTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let remDisc = discountAmount;
    prepared.forEach((line, idx) => {
        let lineDisc = 0;
        if (subtotal > 0 && discountAmount > 0) {
            if (idx === prepared.length - 1) lineDisc = Number(remDisc.toFixed(2));
            else {
                lineDisc = Number((discountAmount * (line.line_total / subtotal)).toFixed(2));
                remDisc -= lineDisc;
            }
        }
        const net = Math.max(0, Number((line.line_total - lineDisc).toFixed(2)));
        let taxable = net;
        let tax = 0;
        if (taxInclusive) {
            taxable = line.gst_rate > 0 ? Number((net / (1 + line.gst_rate / 100)).toFixed(2)) : net;
            tax = Number((net - taxable).toFixed(2));
        } else {
            tax = Number((net * (line.gst_rate / 100)).toFixed(2));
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
    return {
        items: prepared,
        subtotal,
        discount_type: dType,
        discount_value: Number(dVal.toFixed(2)),
        discount_amount: discountAmount,
        taxable_amount: taxableTotal,
        cgst_amount: cgstTotal,
        sgst_amount: sgstTotal,
        round_off: roundOff,
        grand_total: grandTotal,
        tax_inclusive: taxInclusive ? 1 : 0,
    };
}

function posParseCookies(header) {
    const out = {};
    String(header || '').split(';').forEach((pair) => {
        const idx = pair.indexOf('=');
        if (idx > 0) out[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    });
    return out;
}

function posGetSession(req, res) {
    const cookies = posParseCookies(req.headers.cookie);
    let sid = cookies.TIP_POS_DEV_SESSION;
    if (!sid || !posSessions.has(sid)) {
        sid = crypto.randomBytes(24).toString('hex');
        posSessions.set(sid, { user: null, csrfToken: crypto.randomBytes(24).toString('hex') });
        res.setHeader('Set-Cookie', `TIP_POS_DEV_SESSION=${sid}; Path=/; HttpOnly; SameSite=Lax`);
    }
    return posSessions.get(sid);
}

function posSendJson(res, status, payload) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
}

function posBuildMenuPayload(store, includeUnavailable = true) {
    const cats = [...store.categories].sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name));
    const catMap = Object.fromEntries(cats.map((c) => [c.id, c]));
    let items = store.menuItems.map((m) => ({ ...m, category_name: (catMap[m.category_id] || {}).name || '' }));
    if (!includeUnavailable) items = items.filter((m) => m.is_available && (catMap[m.category_id] || {}).is_active);
    return { categories: cats, items };
}

function posBuildTablesPayload(store) {
    return store.tables.filter((t) => t.is_active).sort((a, b) => (String(a.zone || '').localeCompare(String(b.zone || ''))) || (a.sort_order - b.sort_order)).map((t) => {
        const openOrder = store.orders.find((o) => o.table_id === t.id && o.status === 'open');
        const itemCount = openOrder ? store.orderItems.filter((oi) => oi.order_id === openOrder.id).reduce((s, x) => s + x.qty, 0) : 0;
        const kotCount = openOrder ? store.kots.filter((k) => k.order_id === openOrder.id && k.status !== 'void').length : 0;
        const elapsed = openOrder ? Math.max(0, Math.floor((Date.now() - new Date(openOrder.created_at.replace(' ', 'T')).getTime()) / 60000)) : 0;
        let tableState = 'free';
        if (openOrder) {
            if (openOrder.bill_printed) tableState = 'printed';
            else if (kotCount > 0) tableState = 'kot';
            else tableState = 'running';
        }
        return {
            ...t,
            zone: t.zone || 'Main Hall',
            status: openOrder ? 'occupied' : 'free',
            table_state: tableState,
            is_held: openOrder ? (openOrder.is_held ? 1 : 0) : 0,
            bill_printed: openOrder ? (openOrder.bill_printed ? 1 : 0) : 0,
            kot_count: kotCount,
            order_id: openOrder ? openOrder.id : null,
            order_number: openOrder ? openOrder.order_number : null,
            grand_total: openOrder ? openOrder.grand_total : 0,
            item_count: itemCount,
            elapsed_minutes: elapsed,
        };
    });
}

function posBuildFullOrder(store, orderId) {
    const order = store.orders.find((o) => o.id === Number(orderId));
    if (!order) return null;
    const table = store.tables.find((t) => t.id === order.table_id);
    const items = store.orderItems.filter((oi) => oi.order_id === order.id);
    const payments = store.payments.filter((p) => p.order_id === order.id);
    const kots = store.kots.filter((k) => k.order_id === order.id).sort((a, b) => b.id - a.id).map((k) => ({
        ...k,
        items: store.kotItems.filter((ki) => ki.kot_id === k.id),
    }));
    return {
        ...order,
        table_code: table ? table.code : null,
        table_name: table ? table.name : null,
        items,
        payments,
        kots,
    };
}

function posCreateDeltaKot(store, order, tableLabel, isDelta) {
    const oItems = store.orderItems.filter((oi) => oi.order_id === order.id);
    const delta = oItems.filter((oi) => oi.qty > (oi.kot_sent_qty || 0)).map((oi) => ({
        order_item_id: oi.id,
        item_name: oi.item_name,
        qty: oi.qty - (oi.kot_sent_qty || 0),
        item_note: oi.item_note || '',
        itemRef: oi,
    }));
    if (!delta.length) return null;
    const today = posToday();
    const kot = {
        id: posNextId(store, 'kots'),
        order_id: order.id,
        kot_number: posNextCounter(store, `KOT-${today}`),
        kot_date: today,
        order_type: order.order_type,
        table_label: tableLabel,
        customer_label: order.customer_name || '',
        order_note: order.notes || '',
        is_delta: isDelta ? 1 : 0,
        status: 'pending',
        created_at: posNow(),
        updated_at: posNow(),
    };
    store.kots.push(kot);
    const items = delta.map((d) => {
        const ki = { id: posNextId(store, 'kotItems'), kot_id: kot.id, order_item_id: d.order_item_id, item_name: d.item_name, qty: d.qty, item_note: d.item_note };
        store.kotItems.push(ki);
        d.itemRef.kot_sent_qty = d.itemRef.qty;
        return ki;
    });
    return { ...kot, items };
}

function handlePosDevApi(req, res, pathname, query) {
    const session = posGetSession(req, res);
    const method = req.method.toUpperCase();
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
        let body = {};
        if (chunks.length) {
            try { body = JSON.parse(Buffer.concat(chunks).toString('utf-8')); } catch (e) { return posSendJson(res, 400, { ok: false, error: 'Invalid JSON' }); }
        }
        const endpoint = pathname.replace('/pos/api/', '');
        const rawStore = posReadStore();
        posEnsureV4(rawStore);

        const getActiveOutletId = () => {
            if (session.user && !session.user.is_super_admin && session.user.outlet_id) {
                return Number(session.user.outlet_id);
            }
            return Number(session.activeOutletId) || 1;
        };
        const getActiveOutlet = (oid) => rawStore.outlets.find((o) => o.id === Number(oid)) || rawStore.outlets[0];
        let store = posCreateOutletView(rawStore, getActiveOutletId());

        const checkCsrf = () => {
            if (method === 'GET' || method === 'HEAD') return true;
            const tok = req.headers['x-csrf-token'] || '';
            if (!tok || tok !== session.csrfToken) {
                posSendJson(res, 403, { ok: false, error: 'Invalid or missing CSRF token.' });
                return false;
            }
            return true;
        };
        const checkAuth = () => {
            if (!session.user) {
                posSendJson(res, 401, { ok: false, error: 'Authentication required.' });
                return false;
            }
            return true;
        };
        const checkPerm = (allowed) => {
            if (!checkAuth()) return false;
            if (session.user.is_super_admin) return true;
            const list = Array.isArray(allowed) ? allowed : [allowed];
            const perms = posGetUserPerms(rawStore, session.user);
            if (list.some((p) => perms.includes(p))) return true;
            posSendJson(res, 403, { ok: false, error: 'You do not have permission to access this module.' });
            return false;
        };

        // auth.php
        if (endpoint === 'auth.php') {
            if (method === 'GET') {
                if (session.user) session.user.permissions = posGetUserPerms(rawStore, session.user);
                const activeOutlet = session.user ? getActiveOutlet(getActiveOutletId()) : null;
                const outlets = session.user ? (session.user.is_super_admin ? rawStore.outlets : [activeOutlet]) : [];
                return posSendJson(res, 200, { ok: true, data: { companyName: 'The Food Canvas', authenticated: !!session.user, setupRequired: rawStore.users.length === 0, user: session.user, activeOutlet, outlets, csrfToken: session.csrfToken } });
            }
            const action = query.action || '';
            if (action === 'setup') {
                if (rawStore.users.length > 0) return posSendJson(res, 403, { ok: false, error: 'Initial setup already completed.' });
                const username = String(body.username || 'admin').trim();
                const displayName = String(body.display_name || 'Food Canvas Admin').trim();
                const password = String(body.password || '');
                if (username.length < 3 || password.length < 6) return posSendJson(res, 400, { ok: false, error: 'Username min 3 chars, password min 6 chars.' });
                const user = { id: posNextId(rawStore, 'users'), username, display_name: displayName, password_hash: posHashPassword(password), role: 'admin', role_id: null, outlet_id: null, is_super_admin: 1, is_active: 1 };
                rawStore.users.push(user);
                posWriteStore(rawStore);
                session.user = { id: user.id, username: user.username, display_name: user.display_name, role: user.role, role_id: null, outlet_id: null, is_super_admin: 1, permissions: [...ALL_PERM_KEYS] };
                session.activeOutletId = 1;
                session.csrfToken = crypto.randomBytes(24).toString('hex');
                return posSendJson(res, 201, { ok: true, data: { companyName: 'The Food Canvas', user: session.user, activeOutlet: getActiveOutlet(1), outlets: rawStore.outlets, csrfToken: session.csrfToken } });
            }
            if (action === 'login') {
                const user = rawStore.users.find((u) => u.username === String(body.username || '').trim() && u.is_active);
                if (!user || !posVerifyPassword(String(body.password || ''), user.password_hash)) {
                    return posSendJson(res, 401, { ok: false, error: 'Invalid username or password.' });
                }
                const isSuper = user.is_super_admin ? 1 : 0;
                const uOid = user.outlet_id ? Number(user.outlet_id) : null;
                const sessUser = { id: user.id, username: user.username, display_name: user.display_name, role: user.role, role_id: user.role_id || null, outlet_id: uOid, is_super_admin: isSuper };
                sessUser.permissions = posGetUserPerms(rawStore, sessUser);
                session.user = sessUser;
                session.activeOutletId = isSuper ? 1 : (uOid || 1);
                session.csrfToken = crypto.randomBytes(24).toString('hex');
                const ao = getActiveOutlet(session.activeOutletId);
                return posSendJson(res, 200, { ok: true, data: { companyName: 'The Food Canvas', user: session.user, activeOutlet: ao, outlets: isSuper ? rawStore.outlets : [ao], csrfToken: session.csrfToken } });
            }
            if (action === 'switch_outlet') {
                if (!checkAuth() || !checkCsrf()) return;
                if (!session.user.is_super_admin) return posSendJson(res, 403, { ok: false, error: 'Super Admin access required.' });
                const target = rawStore.outlets.find((o) => o.id === Number(body.outlet_id));
                if (!target) return posSendJson(res, 404, { ok: false, error: 'Outlet not found.' });
                session.activeOutletId = target.id;
                return posSendJson(res, 200, { ok: true, data: { activeOutlet: target, outlets: rawStore.outlets } });
            }
            if (action === 'logout') {
                if (!checkCsrf()) return;
                session.user = null;
                return posSendJson(res, 200, { ok: true, data: { loggedOut: true } });
            }
            if (action === 'change_password') {
                if (!checkAuth() || !checkCsrf()) return;
                const user = rawStore.users.find((u) => u.id === session.user.id);
                if (!user || !posVerifyPassword(String(body.current_password || ''), user.password_hash)) {
                    return posSendJson(res, 400, { ok: false, error: 'Current password is incorrect.' });
                }
                if (String(body.new_password || '').length < 6) return posSendJson(res, 400, { ok: false, error: 'New password must be at least 6 characters.' });
                user.password_hash = posHashPassword(String(body.new_password));
                posWriteStore(rawStore);
                return posSendJson(res, 200, { ok: true, data: { updated: true } });
            }
            return posSendJson(res, 400, { ok: false, error: 'Unknown auth action.' });
        }

        // Resolve outlet slug for public guest QR endpoints
        if (endpoint === 'qr_orders.php' && (query.action === 'menu' || query.action === 'submit')) {
            const slug = String(query.outlet || body.outlet_slug || '').trim().toLowerCase();
            const targetOutlet = (slug ? rawStore.outlets.find((o) => o.slug.toLowerCase() === slug && o.is_active) : null) || rawStore.outlets[0];
            store = posCreateOutletView(rawStore, targetOutlet.id);
        }

        // Public guest endpoints for qr_orders.php (no auth required)
        if (endpoint === 'qr_orders.php' && method === 'GET' && query.action === 'menu') {
            const tableCode = String(query.table || '').trim().toUpperCase();
            const tbl = tableCode ? (store.tables.find((t) => t.is_active && t.code.toUpperCase() === tableCode) || null) : null;
            const mPayload = posBuildMenuPayload(store, false);
            return posSendJson(res, 200, {
                ok: true,
                data: {
                    store_name: store.settings.store_name,
                    tax_inclusive: store.settings.tax_inclusive === '1' ? 1 : 0,
                    default_gst_rate: Number(store.settings.default_gst_rate) || 5,
                    table: tbl,
                    categories: mPayload.categories,
                    items: mPayload.items,
                },
            });
        }
        if (endpoint === 'qr_orders.php' && method === 'POST' && query.action === 'submit') {
            const tableCode = String(body.table_code || '').trim().toUpperCase();
            const tbl = store.tables.find((t) => t.is_active && t.code.toUpperCase() === tableCode);
            if (!tbl) return posSendJson(res, 404, { ok: false, error: `Table "${tableCode}" not found.` });
            const rawItems = Array.isArray(body.items) ? body.items : [];
            const cleanItems = rawItems.map((r) => {
                const m = store.menuItems.find((x) => x.id === Number(r.menu_item_id) && x.is_available);
                if (!m) return null;
                return { menu_item_id: m.id, item_name: m.name, unit_price: m.price, gst_rate: m.gst_rate, is_veg: m.is_veg, qty: Math.max(1, parseInt(r.qty, 10) || 1), item_note: String(r.item_note || '').trim() };
            }).filter(Boolean);
            if (!cleanItems.length) return posSendJson(res, 400, { ok: false, error: 'Please add at least one available item.' });
            if (!Array.isArray(store.qrRequests)) store.qrRequests = [];
            if (!Array.isArray(store.qrItems)) store.qrItems = [];
            const qrReq = { id: posNextId(store, 'qrRequests'), table_id: tbl.id, table_code: tbl.code, customer_name: String(body.customer_name || '').trim(), customer_phone: String(body.customer_phone || '').trim(), notes: String(body.notes || '').trim(), status: 'pending', approved_order_id: null, created_at: posNow(), updated_at: posNow() };
            store.qrRequests.push(qrReq);
            cleanItems.forEach((ci) => store.qrItems.push({ ...ci, id: posNextId(store, 'qrItems'), qr_request_id: qrReq.id }));
            posWriteStore(store);
            return posSendJson(res, 201, { ok: true, data: { request_id: qrReq.id, table_code: tbl.code, item_count: cleanItems.length, message: 'Order request sent!' } });
        }

        if (!checkAuth()) return;
        if (!checkCsrf()) return;

        // Authenticated qr_orders.php (staff queue / approve / reject)
        if (endpoint === 'qr_orders.php') {
            if (!Array.isArray(store.qrRequests)) store.qrRequests = [];
            if (!Array.isArray(store.qrItems)) store.qrItems = [];
            if (method === 'GET') {
                const pending = store.qrRequests.filter((r) => r.status === 'pending').map((r) => {
                    const tbl = store.tables.find((t) => t.id === r.table_id);
                    const items = store.qrItems.filter((qi) => qi.qr_request_id === r.id);
                    return {
                        ...r,
                        table_name: tbl ? tbl.name : r.table_code,
                        table_zone: tbl ? (tbl.zone || 'Main Hall') : '',
                        elapsed_minutes: Math.max(0, Math.floor((Date.now() - new Date(r.created_at.replace(' ', 'T')).getTime()) / 60000)),
                        items,
                        estimated_subtotal: Number(items.reduce((s, it) => s + it.unit_price * it.qty, 0).toFixed(2)),
                    };
                });
                return posSendJson(res, 200, { ok: true, data: { pending_count: pending.length, requests: pending } });
            }
            const reqId = Number(body.id || body.request_id);
            const qr = store.qrRequests.find((r) => r.id === reqId && r.status === 'pending');
            if (!qr) return posSendJson(res, 409, { ok: false, error: 'QR request not found or already processed.' });
            if (query.action === 'reject') {
                qr.status = 'rejected';
                qr.updated_at = posNow();
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: { id: reqId, status: 'rejected' } });
            }
            if (query.action === 'approve') {
                const qItems = store.qrItems.filter((qi) => qi.qr_request_id === qr.id);
                let openOrd = store.orders.find((o) => o.table_id === qr.table_id && o.status === 'open');
                let isDelta = false;
                if (openOrd) {
                    isDelta = true;
                    qItems.forEach((qi) => {
                        store.orderItems.push({ id: posNextId(store, 'orderItems'), order_id: openOrd.id, menu_item_id: qi.menu_item_id, item_name: qi.item_name, unit_price: qi.unit_price, gst_rate: qi.gst_rate, is_veg: qi.is_veg, qty: qi.qty, item_note: qi.item_note, kot_sent_qty: 0, line_total: Number((qi.unit_price * qi.qty).toFixed(2)) });
                    });
                    const allItems = store.orderItems.filter((oi) => oi.order_id === openOrd.id);
                    const totals = posCalcTotals(allItems, openOrd.discount_type, openOrd.discount_value, openOrd.tax_inclusive === 1);
                    Object.assign(openOrd, { subtotal: totals.subtotal, discount_amount: totals.discount_amount, taxable_amount: totals.taxable_amount, cgst_amount: totals.cgst_amount, sgst_amount: totals.sgst_amount, round_off: totals.round_off, grand_total: totals.grand_total, updated_at: posNow() });
                } else {
                    const ymd = posToday().replace(/-/g, '');
                    const seq = posNextCounter(store, `ORD-${ymd}`);
                    const totals = posCalcTotals(qItems, 'none', 0, store.settings.tax_inclusive === '1');
                    openOrd = { id: posNextId(store, 'orders'), order_number: `ORD-${ymd}-${String(seq).padStart(3, '0')}`, invoice_number: null, order_type: 'dine_in', table_id: qr.table_id, customer_name: qr.customer_name || '', customer_phone: qr.customer_phone || '', customer_address: '', notes: qr.notes ? `QR: ${qr.notes}` : 'QR Order', status: 'open', is_held: 0, bill_printed: 0, bill_printed_at: null, subtotal: totals.subtotal, discount_type: 'none', discount_value: 0, discount_amount: 0, taxable_amount: totals.taxable_amount, cgst_amount: totals.cgst_amount, sgst_amount: totals.sgst_amount, round_off: totals.round_off, grand_total: totals.grand_total, tax_inclusive: totals.tax_inclusive, void_reason: null, created_at: posNow(), updated_at: posNow(), settled_at: null };
                    store.orders.push(openOrd);
                    totals.items.forEach((it) => store.orderItems.push({ ...it, id: posNextId(store, 'orderItems'), order_id: openOrd.id, kot_sent_qty: 0 }));
                }
                const kot = posCreateDeltaKot(store, openOrd, qr.table_code, isDelta);
                qr.status = 'approved';
                qr.approved_order_id = openOrd.id;
                qr.updated_at = posNow();
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: { id: reqId, status: 'approved', order_id: openOrd.id, kot_number: kot ? kot.kot_number : null, is_delta: isDelta } });
            }
        }

        // outlets.php (The Food Canvas multi-outlet management & HQ summary)
        if (endpoint === 'outlets.php') {
            if (method === 'GET' && query.action === 'hq_summary') {
                if (!session.user.is_super_admin) return posSendJson(res, 403, { ok: false, error: 'Super Admin access required.' });
                const date = /^\d{4}-\d{2}-\d{2}$/.test(query.date || '') ? query.date : posToday();
                let totRev = 0, totOrd = 0, totTax = 0;
                const summary = rawStore.outlets.map((o) => {
                    const oOrds = rawStore.orders.filter((x) => Number(x.outlet_id || 1) === o.id && x.status === 'settled' && String(x.settled_at || '').slice(0, 10) === date);
                    const openCnt = rawStore.orders.filter((x) => Number(x.outlet_id || 1) === o.id && x.status === 'open').length;
                    const tblCnt = rawStore.tables.filter((x) => Number(x.outlet_id || 1) === o.id && x.is_active).length;
                    const rev = Number(oOrds.reduce((s, x) => s + x.grand_total, 0).toFixed(2));
                    const tax = Number(oOrds.reduce((s, x) => s + x.cgst_amount + x.sgst_amount, 0).toFixed(2));
                    totRev += rev; totOrd += oOrds.length; totTax += tax;
                    return { id: o.id, slug: o.slug, name: o.name, invoice_prefix: o.invoice_prefix, is_active: o.is_active, tables: tblCnt, open_orders: openCnt, settled_orders: oOrds.length, revenue: rev, tax };
                });
                return posSendJson(res, 200, { ok: true, data: { company: 'The Food Canvas', date, totals: { outlets: rawStore.outlets.length, revenue: Number(totRev.toFixed(2)), orders: totOrd, tax: Number(totTax.toFixed(2)) }, outlets: summary } });
            }
            if (method === 'GET') {
                const ao = getActiveOutlet(getActiveOutletId());
                return posSendJson(res, 200, { ok: true, data: { company: 'The Food Canvas', active_outlet_id: ao.id, outlets: session.user.is_super_admin ? rawStore.outlets : [ao] } });
            }
            if (!session.user.is_super_admin) return posSendJson(res, 403, { ok: false, error: 'Super Admin access required.' });
            if (method === 'POST') {
                const name = String(body.name || '').trim();
                const slug = String(body.slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                if (!name || !slug) return posSendJson(res, 400, { ok: false, error: 'Outlet name and slug required.' });
                if (rawStore.outlets.some((o) => o.slug === slug)) return posSendJson(res, 409, { ok: false, error: 'Outlet slug already exists.' });
                const prefix = (String(body.invoice_prefix || name.replace(/[^a-z]/gi, '').slice(0, 4)).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'OUT');
                const newOutlet = {
                    id: posNextId(rawStore, 'outlets'),
                    slug,
                    name,
                    tagline: String(body.tagline || 'by The Food Canvas'),
                    logo_url: String(body.logo_url || '../images/logo-round-png-01 (2).png'),
                    address: String(body.address || ''),
                    phone: String(body.phone || ''),
                    gstin: String(body.gstin || ''),
                    fssai: String(body.fssai || ''),
                    invoice_prefix: prefix,
                    instagram_handle: String(body.instagram_handle || ''),
                    is_active: 1,
                };
                rawStore.outlets.push(newOutlet);
                for (let i = 1; i <= 4; i++) {
                    rawStore.tables.push({ id: posNextId(rawStore, 'tables'), outlet_id: newOutlet.id, code: `T${i}`, name: `Table ${i}`, zone: 'Main Hall', capacity: 4, is_active: 1, sort_order: i });
                }
                ['Starters', 'Mains', 'Beverages'].forEach((cn, idx) => {
                    rawStore.categories.push({ id: posNextId(rawStore, 'categories'), outlet_id: newOutlet.id, name: cn, sort_order: idx + 1, is_active: 1 });
                });
                posWriteStore(rawStore);
                return posSendJson(res, 201, { ok: true, data: { outlets: rawStore.outlets } });
            }
            if (method === 'PUT') {
                const o = rawStore.outlets.find((x) => x.id === Number(body.id));
                if (!o) return posSendJson(res, 404, { ok: false, error: 'Outlet not found.' });
                Object.assign(o, {
                    name: String(body.name || o.name).trim(),
                    tagline: String(body.tagline ?? o.tagline),
                    address: String(body.address ?? o.address),
                    phone: String(body.phone ?? o.phone),
                    gstin: String(body.gstin ?? o.gstin),
                    fssai: String(body.fssai ?? o.fssai),
                    invoice_prefix: String(body.invoice_prefix || o.invoice_prefix).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || o.invoice_prefix,
                    instagram_handle: String(body.instagram_handle ?? o.instagram_handle),
                    is_active: body.is_active === 0 ? 0 : 1,
                });
                posWriteStore(rawStore);
                return posSendJson(res, 200, { ok: true, data: { outlets: rawStore.outlets } });
            }
        }

        // dashboard.php
        if (endpoint === 'dashboard.php' && method === 'GET') {
            const date = /^\d{4}-\d{2}-\d{2}$/.test(String(query.date || '')) ? query.date : posToday();
            const activeTables = store.tables.filter((t) => t.is_active);
            const totalTables = activeTables.length;
            let occupied = 0, billRequested = 0, expectingVacant = 0, holdCount = 0;
            activeTables.forEach((t) => {
                const openOrd = store.orders.find((o) => o.table_id === t.id && o.status === 'open');
                if (openOrd) {
                    occupied++;
                    if (openOrd.bill_printed) billRequested++;
                    if (openOrd.is_held) holdCount++;
                    const activeKots = store.kots.filter((k) => k.order_id === openOrd.id && k.status !== 'void');
                    const unservedKots = activeKots.filter((k) => k.status !== 'served');
                    const unsentItems = store.orderItems.filter((oi) => oi.order_id === openOrd.id && oi.qty > (oi.kot_sent_qty || 0));
                    if (activeKots.length > 0 && unservedKots.length === 0 && unsentItems.length === 0) {
                        expectingVacant++;
                    }
                }
            });
            const available = Math.max(0, totalTables - occupied);
            const occupancyRate = totalTables > 0 ? Math.round((occupied / totalTables) * 100) : 0;

            const settled = store.orders.filter((o) => o.status === 'settled' && String(o.settled_at || '').slice(0, 10) === date);
            const voided = store.orders.filter((o) => o.status === 'void' && String(o.created_at || '').slice(0, 10) === date);
            const dueOrders = store.orders.filter((o) => o.status === 'open');

            let totalRevenue = 0, totalDiscount = 0, totalTax = 0, compCount = 0, compWaived = 0;
            const typeStats = {
                dine_in: { amount: 0, count: 0 },
                takeaway: { amount: 0, count: 0 },
                delivery: { amount: 0, count: 0 },
            };
            settled.forEach((o) => {
                totalRevenue += o.grand_total;
                totalDiscount += o.discount_amount;
                totalTax += o.cgst_amount + o.sgst_amount;
                if (typeStats[o.order_type]) {
                    typeStats[o.order_type].amount += o.grand_total;
                    typeStats[o.order_type].count++;
                }
                if (o.grand_total <= 0.001 && o.subtotal > 0) {
                    compCount++;
                    compWaived += o.subtotal;
                }
            });

            const modifiedOrders = store.orders.filter((o) =>
                o.bill_printed && o.bill_printed_at && o.updated_at > o.bill_printed_at && String(o.created_at || '').slice(0, 10) === date
            ).map((o) => {
                const t = store.tables.find((x) => x.id === o.table_id);
                return { id: o.id, order_number: o.order_number, invoice_number: o.invoice_number, order_type: o.order_type, table_code: t ? t.code : null, grand_total: o.grand_total, bill_printed_at: o.bill_printed_at, updated_at: o.updated_at, status: o.status };
            });

            const cancelledKots = store.kots.filter((k) => k.status === 'void' && String(k.created_at || '').slice(0, 10) === date).map((k) => {
                const o = store.orders.find((x) => x.id === k.order_id);
                return { id: k.id, kot_number: k.kot_number, table_label: k.table_label, order_type: k.order_type, created_at: k.created_at, updated_at: k.updated_at, order_number: o ? o.order_number : '', void_reason: o ? o.void_reason : '' };
            });

            const settledIds = new Set(settled.map((o) => o.id));
            const itemMap = {};
            store.orderItems.filter((oi) => settledIds.has(oi.order_id)).forEach((oi) => {
                if (!itemMap[oi.item_name]) itemMap[oi.item_name] = { item_name: oi.item_name, total_qty: 0, total_revenue: 0 };
                itemMap[oi.item_name].total_qty += oi.qty;
                itemMap[oi.item_name].total_revenue += oi.line_total;
            });
            const topItems = Object.values(itemMap).sort((a, b) => b.total_qty - a.total_qty).slice(0, 10).map((it) => ({
                ...it,
                total_revenue: Number(it.total_revenue.toFixed(2)),
            }));

            return posSendJson(res, 200, {
                ok: true,
                data: {
                    date,
                    updated_at: posNow(),
                    floor: {
                        total_tables: totalTables,
                        available,
                        occupied,
                        bill_requested: billRequested,
                        expecting_vacant: expectingVacant,
                        occupancy_rate: occupancyRate,
                        hold_count: holdCount,
                        reserved_count: 0,
                    },
                    metrics: {
                        total_revenue: Number(totalRevenue.toFixed(2)),
                        total_orders: settled.length,
                        dine_in_amount: Number(typeStats.dine_in.amount.toFixed(2)),
                        dine_in_count: typeStats.dine_in.count,
                        pickup_amount: Number(typeStats.takeaway.amount.toFixed(2)),
                        pickup_count: typeStats.takeaway.count,
                        delivery_amount: Number(typeStats.delivery.amount.toFixed(2)),
                        delivery_count: typeStats.delivery.count,
                        total_discount: Number(totalDiscount.toFixed(2)),
                        complimentary_count: compCount,
                        complimentary_waived: Number(compWaived.toFixed(2)),
                        cancelled_count: voided.length,
                        cancelled_amount: Number(voided.reduce((s, o) => s + o.grand_total, 0).toFixed(2)),
                        due_count: dueOrders.length,
                        due_amount: Number(dueOrders.reduce((s, o) => s + o.grand_total, 0).toFixed(2)),
                        total_tax: Number(totalTax.toFixed(2)),
                    },
                    alerts: {
                        modified_count: modifiedOrders.length,
                        modified_orders: modifiedOrders,
                        cancelled_kot_count: cancelledKots.length,
                        cancelled_kots: cancelledKots,
                    },
                    top_items: topItems,
                },
            });
        }

        // roles_staff.php (outlet-scoped & permission-checked)
        if (endpoint === 'roles_staff.php') {
            if (!checkPerm(['roles', 'staff'])) return;
            const isSuper = !!session.user.is_super_admin;
            const activeOid = getActiveOutletId();
            const entity = query.entity || 'roles';
            const listStaff = () => rawStore.users
                .filter((u) => isSuper || (!u.is_super_admin && Number(u.outlet_id || 1) === activeOid))
                .map((u) => {
                    const r = rawStore.roles.find((x) => x.id === u.role_id);
                    const o = rawStore.outlets.find((x) => x.id === Number(u.outlet_id));
                    return { id: u.id, username: u.username, display_name: u.display_name, phone: u.phone || '', role: u.role, role_id: u.role_id || null, role_name: r ? r.name : u.role, outlet_id: u.outlet_id || null, outlet_name: o ? o.name : (u.is_super_admin ? 'All Outlets (HQ)' : '-'), is_super_admin: u.is_super_admin ? 1 : 0, join_date: u.join_date || null, is_active: u.is_active ? 1 : 0 };
                });
            if (method === 'GET') return posSendJson(res, 200, { ok: true, data: { roles: rawStore.roles, staff: listStaff() } });
            if (entity === 'roles') {
                if (!isSuper) return posSendJson(res, 403, { ok: false, error: 'Only The Food Canvas Super Admin can modify roles.' });
                if (method === 'POST') {
                    const name = String(body.name || '').trim();
                    if (!name) return posSendJson(res, 400, { ok: false, error: 'Role name required.' });
                    if (rawStore.roles.some((r) => r.name.toLowerCase() === name.toLowerCase())) return posSendJson(res, 409, { ok: false, error: 'Role exists.' });
                    rawStore.roles.push({ id: posNextId(rawStore, 'roles'), name, description: String(body.description || ''), permissions: Array.isArray(body.permissions) ? body.permissions.filter((p) => p !== 'outlets') : [], is_system: 0 });
                    posWriteStore(rawStore);
                    return posSendJson(res, 201, { ok: true, data: { roles: rawStore.roles } });
                }
                if (method === 'DELETE') {
                    const id = Number(query.id || body.id);
                    const r = rawStore.roles.find((x) => x.id === id);
                    if (!r) return posSendJson(res, 404, { ok: false, error: 'Role not found.' });
                    if (r.is_system) return posSendJson(res, 409, { ok: false, error: 'System role cannot be deleted.' });
                    rawStore.roles = rawStore.roles.filter((x) => x.id !== id);
                    posWriteStore(rawStore);
                    return posSendJson(res, 200, { ok: true, data: { roles: rawStore.roles } });
                }
            }
            if (entity === 'staff') {
                if (method === 'POST') {
                    const username = String(body.username || '').trim();
                    const displayName = String(body.display_name || '').trim();
                    const password = String(body.password || '');
                    if (username.length < 3 || !displayName || password.length < 6) return posSendJson(res, 400, { ok: false, error: 'Valid name, username (3+), and password (6+) required.' });
                    if (rawStore.users.some((u) => u.username === username)) return posSendJson(res, 409, { ok: false, error: 'Username already exists.' });
                    const role = rawStore.roles.find((r) => r.id === Number(body.role_id));
                    const assignOid = (isSuper && body.outlet_id) ? Number(body.outlet_id) : activeOid;
                    rawStore.users.push({ id: posNextId(rawStore, 'users'), username, display_name: displayName, phone: String(body.phone || ''), password_hash: posHashPassword(password), role: role ? role.name.toLowerCase() : 'staff', role_id: role ? role.id : null, outlet_id: assignOid, is_super_admin: 0, join_date: posToday(), is_active: 1 });
                    posWriteStore(rawStore);
                    return posSendJson(res, 201, { ok: true, data: { staff: listStaff() } });
                }
                if (method === 'PUT') {
                    const u = rawStore.users.find((x) => x.id === Number(body.id));
                    if (!u) return posSendJson(res, 404, { ok: false, error: 'Staff not found.' });
                    if (!isSuper && (u.is_super_admin || Number(u.outlet_id || 1) !== activeOid)) {
                        return posSendJson(res, 403, { ok: false, error: 'You can only manage staff assigned to your own outlet.' });
                    }
                    const role = rawStore.roles.find((r) => r.id === Number(body.role_id));
                    Object.assign(u, { display_name: String(body.display_name || u.display_name), phone: String(body.phone ?? u.phone ?? ''), role_id: role ? role.id : u.role_id, role: role ? role.name.toLowerCase() : u.role, is_active: body.is_active ? 1 : 0 });
                    posWriteStore(rawStore);
                    return posSendJson(res, 200, { ok: true, data: { staff: listStaff() } });
                }
            }
        }

        // inventory.php
        if (endpoint === 'inventory.php') {
            const entity = query.entity || 'stock';
            const withStatus = () => store.ingredients.map((i) => ({ ...i, stock_status: i.current_stock <= 0 ? 'critical' : (i.current_stock <= i.min_stock ? 'low' : 'ok') })).sort((a, b) => a.name.localeCompare(b.name));
            const groupedRecipes = () => {
                const map = {};
                store.recipes.forEach((r) => {
                    const m = store.menuItems.find((x) => x.id === r.menu_item_id);
                    const ing = store.ingredients.find((x) => x.id === r.ingredient_id);
                    if (!m || !ing) return;
                    if (!map[m.id]) map[m.id] = { menu_item_id: m.id, menu_item_name: m.name, menu_price: m.price, total_cost: 0, ingredients: [] };
                    const lc = Number((r.qty_per_serving * ing.unit_cost).toFixed(2));
                    map[m.id].total_cost = Number((map[m.id].total_cost + lc).toFixed(2));
                    map[m.id].ingredients.push({ id: r.id, ingredient_id: ing.id, ingredient_name: ing.name, unit: ing.unit, qty_per_serving: r.qty_per_serving, line_cost: lc });
                });
                return Object.values(map);
            };
            if (method === 'GET') {
                const moves = [...store.stockMovements].sort((a, b) => b.id - a.id).slice(0, 40).map((sm) => {
                    const ing = store.ingredients.find((x) => x.id === sm.ingredient_id);
                    return { ...sm, ingredient_name: ing ? ing.name : '', unit: ing ? ing.unit : '' };
                });
                return posSendJson(res, 200, { ok: true, data: { ingredients: withStatus(), movements: moves, recipes: groupedRecipes() } });
            }
            if (entity === 'stock') {
                if (query.action === 'move' && method === 'POST') {
                    const ing = store.ingredients.find((x) => x.id === Number(body.ingredient_id));
                    const qty = Math.abs(Number(body.qty) || 0);
                    if (!ing || qty <= 0) return posSendJson(res, 400, { ok: false, error: 'Valid ingredient and positive qty required.' });
                    const type = ['purchase', 'waste', 'adjustment'].includes(body.change_type) ? body.change_type : 'purchase';
                    const delta = type === 'waste' ? -qty : qty;
                    ing.current_stock = Math.max(0, Number((ing.current_stock + delta).toFixed(3)));
                    if (type === 'purchase' && body.unit_cost !== undefined && body.unit_cost !== '') ing.unit_cost = Math.max(0, Number(body.unit_cost) || 0);
                    store.stockMovements.push({ id: posNextId(store, 'stockMovements'), ingredient_id: ing.id, change_type: type, qty_delta: delta, unit_cost: Number(body.unit_cost) || 0, note: String(body.note || ''), created_at: posNow() });
                    posWriteStore(store);
                    return posSendJson(res, 200, { ok: true, data: { ingredients: withStatus() } });
                }
                if (method === 'POST') {
                    const name = String(body.name || '').trim();
                    if (!name) return posSendJson(res, 400, { ok: false, error: 'Ingredient name required.' });
                    store.ingredients.push({ id: posNextId(store, 'ingredients'), name, unit: String(body.unit || 'g'), current_stock: Math.max(0, Number(body.current_stock) || 0), min_stock: Math.max(0, Number(body.min_stock) || 0), unit_cost: Math.max(0, Number(body.unit_cost) || 0) });
                    posWriteStore(store);
                    return posSendJson(res, 201, { ok: true, data: { ingredients: withStatus() } });
                }
                if (method === 'DELETE') {
                    const id = Number(query.id || body.id);
                    store.ingredients = store.ingredients.filter((x) => x.id !== id);
                    store.recipes = store.recipes.filter((x) => x.ingredient_id !== id);
                    posWriteStore(store);
                    return posSendJson(res, 200, { ok: true, data: { ingredients: withStatus() } });
                }
            }
            if (entity === 'recipe') {
                if (method === 'POST') {
                    const mid = Number(body.menu_item_id), iid = Number(body.ingredient_id), q = Math.max(0.001, Number(body.qty_per_serving) || 0);
                    const ex = store.recipes.find((r) => r.menu_item_id === mid && r.ingredient_id === iid);
                    if (ex) ex.qty_per_serving = q;
                    else store.recipes.push({ id: posNextId(store, 'recipes'), menu_item_id: mid, ingredient_id: iid, qty_per_serving: q });
                    posWriteStore(store);
                    return posSendJson(res, 201, { ok: true, data: { recipes: groupedRecipes() } });
                }
                if (method === 'DELETE') {
                    const id = Number(query.id || body.id);
                    store.recipes = store.recipes.filter((x) => x.id !== id);
                    posWriteStore(store);
                    return posSendJson(res, 200, { ok: true, data: { recipes: groupedRecipes() } });
                }
            }
        }

        // loyalty.php
        if (endpoint === 'loyalty.php') {
            if (method === 'GET') {
                const q = String(query.q || '').trim().toLowerCase();
                let list = [...store.customers];
                if (q) list = list.filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q));
                list.sort((a, b) => b.total_spend - a.total_spend);
                return posSendJson(res, 200, {
                    ok: true,
                    data: {
                        customers: list,
                        transactions: store.loyaltyTxns.slice(-30).reverse(),
                        config: {
                            loyalty_enabled: store.settings.loyalty_enabled || '1',
                            loyalty_points_per_100: Number(store.settings.loyalty_points_per_100) || 5,
                            loyalty_point_value: Number(store.settings.loyalty_point_value) || 1,
                        },
                    },
                });
            }
            if (query.action === 'adjust' && method === 'POST') {
                const c = store.customers.find((x) => x.id === Number(body.customer_id));
                const pts = parseInt(body.points, 10) || 0;
                if (!c || !pts) return posSendJson(res, 400, { ok: false, error: 'Valid customer and points required.' });
                c.points_balance = Math.max(0, c.points_balance + pts);
                store.loyaltyTxns.push({ id: posNextId(store, 'loyaltyTxns'), customer_id: c.id, order_id: null, txn_type: 'adjust', points: pts, note: String(body.note || ''), created_at: posNow() });
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: { updated: true } });
            }
        }

        // expenses.php
        if (endpoint === 'expenses.php') {
            if (method === 'GET') {
                const month = query.month || posToday().slice(0, 7);
                const exps = store.expenses.filter((e) => String(e.expense_date).startsWith(month)).sort((a, b) => b.expense_date.localeCompare(a.expense_date));
                const totalExp = Number(exps.reduce((s, e) => s + e.amount, 0).toFixed(2));
                const rev = Number(store.orders.filter((o) => o.status === 'settled' && String(o.settled_at || '').startsWith(month)).reduce((s, o) => s + o.grand_total, 0).toFixed(2));
                return posSendJson(res, 200, { ok: true, data: { month, expenses: exps, total_expenses: totalExp, month_revenue: rev, net_profit: Number((rev - totalExp).toFixed(2)), by_category: [] } });
            }
            if (method === 'POST') {
                const title = String(body.title || '').trim();
                const amount = Number(body.amount) || 0;
                if (!title || amount <= 0) return posSendJson(res, 400, { ok: false, error: 'Title and positive amount required.' });
                store.expenses.push({ id: posNextId(store, 'expenses'), expense_date: body.expense_date || posToday(), category: String(body.category || 'Other'), title, amount: Number(amount.toFixed(2)), payment_method: body.payment_method || 'cash', notes: String(body.notes || '') });
                posWriteStore(store);
                return posSendJson(res, 201, { ok: true, data: { created: true } });
            }
            if (method === 'DELETE') {
                const id = Number(query.id || body.id);
                store.expenses = store.expenses.filter((x) => x.id !== id);
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: { deleted: true } });
            }
        }

        // settings.php
        if (endpoint === 'settings.php') {
            if (method === 'GET') return posSendJson(res, 200, { ok: true, data: store.settings });
            Object.keys(store.settings).forEach((k) => {
                if (Object.prototype.hasOwnProperty.call(body, k)) {
                    let v = String(body[k] ?? '').trim();
                    if (k === 'invoice_prefix') v = (v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'TIP');
                    if (k === 'tax_inclusive' || k === 'auto_print_kot') v = (body[k] === true || v === '1' || v === 'true') ? '1' : '0';
                    if (k === 'paper_width') v = v === '58mm' ? '58mm' : '80mm';
                    if (k === 'default_gst_rate') v = Math.max(0, Math.min(28, Number(v) || 0)).toFixed(2);
                    store.settings[k] = v;
                }
            });
            posWriteStore(store);
            return posSendJson(res, 200, { ok: true, data: store.settings });
        }

        // menu.php
        if (endpoint === 'menu.php') {
            if (method === 'GET') return posSendJson(res, 200, { ok: true, data: posBuildMenuPayload(store, query.include_unavailable !== '0') });
            const action = query.action || '';
            if (action === 'import_website') {
                const incoming = Array.isArray(body.items) ? body.items : [];
                let imported = 0, skipped = 0;
                const defGst = Number(store.settings.default_gst_rate) || 5;
                incoming.forEach((row) => {
                    const name = String(row.name || '').trim();
                    if (!name) return;
                    const extId = String(row.id || `web-${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`).trim();
                    if (store.menuItems.some((m) => m.external_id === extId)) { skipped++; return; }
                    const catName = String(row.category || 'General').trim() || 'General';
                    let cat = store.categories.find((c) => c.name.toLowerCase() === catName.toLowerCase());
                    if (!cat) {
                        cat = { id: posNextId(store, 'categories'), name: catName, sort_order: 99, is_active: 1 };
                        store.categories.push(cat);
                    }
                    let img = String(row.image || '').trim();
                    if (img.startsWith('data:')) img = '';
                    else if (img && !img.startsWith('http') && !img.startsWith('../') && !img.startsWith('/')) img = `../${img}`;
                    store.menuItems.push({ id: posNextId(store, 'items'), category_id: cat.id, external_id: extId, name, description: String(row.description || ''), image_url: img, price: Number(row.price) || 0, gst_rate: defGst, is_veg: 1, is_available: 1, sort_order: 0 });
                    imported++;
                });
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: { imported, skipped, menu: posBuildMenuPayload(store, true) } });
            }
            if (action === 'category') {
                if (method === 'POST') {
                    const name = String(body.name || '').trim();
                    if (!name) return posSendJson(res, 400, { ok: false, error: 'Category name required.' });
                    if (store.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) return posSendJson(res, 409, { ok: false, error: 'Category exists.' });
                    store.categories.push({ id: posNextId(store, 'categories'), name, sort_order: Number(body.sort_order) || 0, is_active: 1 });
                    posWriteStore(store);
                    return posSendJson(res, 201, { ok: true, data: posBuildMenuPayload(store, true) });
                }
                if (method === 'DELETE') {
                    const id = Number(query.id || body.id);
                    if (store.menuItems.some((m) => m.category_id === id)) return posSendJson(res, 409, { ok: false, error: 'Move or delete items in this category first.' });
                    store.categories = store.categories.filter((c) => c.id !== id);
                    posWriteStore(store);
                    return posSendJson(res, 200, { ok: true, data: posBuildMenuPayload(store, true) });
                }
            }
            if (action === 'toggle_availability') {
                const it = store.menuItems.find((m) => m.id === Number(body.id));
                if (!it) return posSendJson(res, 404, { ok: false, error: 'Item not found.' });
                it.is_available = body.is_available ? 1 : 0;
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: posBuildMenuPayload(store, true) });
            }
            if (method === 'POST') {
                const name = String(body.name || '').trim();
                const catId = Number(body.category_id);
                if (!name || !catId) return posSendJson(res, 400, { ok: false, error: 'Name and category required.' });
                store.menuItems.push({
                    id: posNextId(store, 'items'),
                    category_id: catId,
                    external_id: null,
                    name,
                    description: String(body.description || ''),
                    image_url: String(body.image_url || ''),
                    price: Math.max(0, Number(body.price) || 0),
                    gst_rate: Math.max(0, Math.min(28, Number(body.gst_rate ?? 5) || 0)),
                    is_veg: body.is_veg ? 1 : 0,
                    is_available: body.is_available === 0 ? 0 : 1,
                    sort_order: 0,
                });
                posWriteStore(store);
                return posSendJson(res, 201, { ok: true, data: posBuildMenuPayload(store, true) });
            }
            if (method === 'PUT') {
                const it = store.menuItems.find((m) => m.id === Number(body.id));
                if (!it) return posSendJson(res, 404, { ok: false, error: 'Item not found.' });
                Object.assign(it, {
                    category_id: Number(body.category_id) || it.category_id,
                    name: String(body.name || it.name).trim(),
                    description: String(body.description ?? it.description),
                    image_url: String(body.image_url ?? it.image_url),
                    price: Math.max(0, Number(body.price) || 0),
                    gst_rate: Math.max(0, Math.min(28, Number(body.gst_rate ?? it.gst_rate) || 0)),
                    is_veg: body.is_veg ? 1 : 0,
                    is_available: body.is_available ? 1 : 0,
                });
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: posBuildMenuPayload(store, true) });
            }
            if (method === 'DELETE') {
                const id = Number(query.id || body.id);
                store.menuItems = store.menuItems.filter((m) => m.id !== id);
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: posBuildMenuPayload(store, true) });
            }
        }

        // tables.php
        if (endpoint === 'tables.php') {
            if (method === 'GET') return posSendJson(res, 200, { ok: true, data: posBuildTablesPayload(store) });
            if (method === 'POST') {
                const code = String(body.code || '').trim().toUpperCase();
                if (!code) return posSendJson(res, 400, { ok: false, error: 'Table code required.' });
                const zone = String(body.zone || 'AC Hall').trim() || 'Main Hall';
                const ex = store.tables.find((t) => t.code === code);
                if (ex) { ex.name = body.name || `Table ${code}`; ex.zone = zone; ex.capacity = Number(body.capacity) || 4; ex.is_active = 1; }
                else store.tables.push({ id: posNextId(store, 'tables'), code, name: String(body.name || `Table ${code}`).trim(), zone, capacity: Number(body.capacity) || 4, is_active: 1, sort_order: store.tables.length + 1 });
                posWriteStore(store);
                return posSendJson(res, 201, { ok: true, data: posBuildTablesPayload(store) });
            }
            if (method === 'PUT') {
                const t = store.tables.find((x) => x.id === Number(body.id));
                if (!t) return posSendJson(res, 404, { ok: false, error: 'Table not found.' });
                t.code = String(body.code || t.code).trim().toUpperCase();
                t.name = String(body.name || t.name).trim();
                t.zone = String(body.zone || t.zone || 'AC Hall').trim();
                t.capacity = Number(body.capacity) || t.capacity;
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: posBuildTablesPayload(store) });
            }
            if (method === 'DELETE') {
                const id = Number(query.id || body.id);
                if (store.orders.some((o) => o.table_id === id && o.status === 'open')) return posSendJson(res, 409, { ok: false, error: 'Table has an open order.' });
                const t = store.tables.find((x) => x.id === id);
                if (t) t.is_active = 0;
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: posBuildTablesPayload(store) });
            }
        }

        // orders.php
        if (endpoint === 'orders.php') {
            if (method === 'GET') {
                if (query.id) {
                    const o = posBuildFullOrder(store, query.id);
                    return o ? posSendJson(res, 200, { ok: true, data: o }) : posSendJson(res, 404, { ok: false, error: 'Order not found.' });
                }
                let list = [...store.orders];
                if (query.status) list = list.filter((o) => o.status === query.status);
                if (query.held === '1') list = list.filter((o) => o.status === 'open' && o.is_held === 1);
                if (query.type) list = list.filter((o) => o.order_type === query.type);
                if (query.date) list = list.filter((o) => (o.created_at || '').slice(0, 10) === query.date);
                if (query.q) {
                    const q = query.q.toLowerCase();
                    list = list.filter((o) => [o.order_number, o.invoice_number, o.customer_name, o.customer_phone].some((v) => String(v || '').toLowerCase().includes(q)));
                }
                list.sort((a, b) => b.created_at.localeCompare(a.created_at));
                const enriched = list.map((o) => {
                    const t = store.tables.find((x) => x.id === o.table_id);
                    const ic = store.orderItems.filter((oi) => oi.order_id === o.id).reduce((s, x) => s + x.qty, 0);
                    const pms = [...new Set(store.payments.filter((p) => p.order_id === o.id).map((p) => p.method))].join(',');
                    return { ...o, table_code: t ? t.code : null, table_name: t ? t.name : null, item_count: ic, payment_methods: pms };
                });
                return posSendJson(res, 200, { ok: true, data: enriched });
            }
            const action = query.action || '';
            if (method === 'POST' && action === 'void') {
                const order = store.orders.find((o) => o.id === Number(body.order_id || body.id));
                if (!order) return posSendJson(res, 404, { ok: false, error: 'Order not found.' });
                order.status = 'void';
                order.void_reason = String(body.void_reason || '').trim();
                store.kots.forEach((k) => { if (k.order_id === order.id && ['pending', 'preparing'].includes(k.status)) k.status = 'void'; });
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: posBuildFullOrder(store, order.id) });
            }
            const resolveItems = (raw) => (Array.isArray(raw) ? raw : []).map((r) => {
                const m = r.menu_item_id ? store.menuItems.find((x) => x.id === Number(r.menu_item_id)) : null;
                if (m) return { id: r.id || null, menu_item_id: m.id, item_name: m.name, unit_price: m.price, gst_rate: m.gst_rate, is_veg: m.is_veg, qty: Math.max(1, parseInt(r.qty, 10) || 1), item_note: String(r.item_note || '').trim(), kot_sent_qty: Math.max(0, parseInt(r.kot_sent_qty, 10) || 0) };
                return { id: r.id || null, menu_item_id: null, item_name: String(r.item_name || ''), unit_price: Number(r.unit_price) || 0, gst_rate: Number(r.gst_rate ?? 5) || 0, is_veg: r.is_veg ? 1 : 0, qty: Math.max(1, parseInt(r.qty, 10) || 1), item_note: String(r.item_note || '').trim(), kot_sent_qty: Math.max(0, parseInt(r.kot_sent_qty, 10) || 0) };
            }).filter((x) => x.item_name);

            if (method === 'POST') {
                const items = resolveItems(body.items);
                if (!items.length) return posSendJson(res, 400, { ok: false, error: 'Order needs at least one item.' });
                const orderType = ['dine_in', 'takeaway', 'delivery'].includes(body.order_type) ? body.order_type : 'dine_in';
                const tableId = (orderType === 'dine_in' && body.table_id) ? Number(body.table_id) : null;
                if (tableId && store.orders.some((o) => o.table_id === tableId && o.status === 'open')) return posSendJson(res, 409, { ok: false, error: 'Selected table already has an open order.' });
                const totals = posCalcTotals(items, body.discount_type, body.discount_value, store.settings.tax_inclusive === '1');
                const ymd = posToday().replace(/-/g, '');
                const seq = posNextCounter(store, `ORD-${ymd}`);
                const order = {
                    id: posNextId(store, 'orders'),
                    order_number: `ORD-${ymd}-${String(seq).padStart(3, '0')}`,
                    invoice_number: null,
                    order_type: orderType,
                    table_id: tableId,
                    customer_name: String(body.customer_name || '').trim(),
                    customer_phone: String(body.customer_phone || '').trim(),
                    customer_address: String(body.customer_address || '').trim(),
                    notes: String(body.notes || '').trim(),
                    status: 'open',
                    is_held: 0,
                    bill_printed: 0,
                    bill_printed_at: null,
                    subtotal: totals.subtotal,
                    discount_type: totals.discount_type,
                    discount_value: totals.discount_value,
                    discount_amount: totals.discount_amount,
                    taxable_amount: totals.taxable_amount,
                    cgst_amount: totals.cgst_amount,
                    sgst_amount: totals.sgst_amount,
                    round_off: totals.round_off,
                    grand_total: totals.grand_total,
                    tax_inclusive: totals.tax_inclusive,
                    void_reason: null,
                    created_at: posNow(),
                    updated_at: posNow(),
                    settled_at: null,
                };
                store.orders.push(order);
                totals.items.forEach((it) => {
                    store.orderItems.push({ ...it, id: posNextId(store, 'orderItems'), order_id: order.id, kot_sent_qty: 0 });
                });
                let kot = null;
                if (body.send_kot) {
                    const tbl = tableId ? store.tables.find((t) => t.id === tableId) : null;
                    kot = posCreateDeltaKot(store, order, tbl ? tbl.code : orderType.toUpperCase().replace('_', '-'), false);
                }
                posWriteStore(store);
                return posSendJson(res, 201, { ok: true, data: { order: posBuildFullOrder(store, order.id), kot } });
            }
            if (method === 'PUT' && action === 'mark_printed') {
                const order = store.orders.find((o) => o.id === Number(body.order_id || body.id));
                if (!order) return posSendJson(res, 404, { ok: false, error: 'Order not found.' });
                order.bill_printed = 1;
                order.bill_printed_at = posNow();
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: posBuildFullOrder(store, order.id) });
            }
            if (method === 'PUT' && action === 'toggle_hold') {
                const order = store.orders.find((o) => o.id === Number(body.order_id || body.id));
                if (!order) return posSendJson(res, 404, { ok: false, error: 'Order not found.' });
                order.is_held = body.is_held ? 1 : 0;
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: posBuildFullOrder(store, order.id) });
            }
            if (method === 'PUT') {
                const order = store.orders.find((o) => o.id === Number(body.id || body.order_id));
                if (!order) return posSendJson(res, 404, { ok: false, error: 'Order not found.' });
                if (order.status !== 'open') return posSendJson(res, 409, { ok: false, error: 'Only open orders can be modified.' });
                const oldItems = store.orderItems.filter((oi) => oi.order_id === order.id);
                const oldSentMap = Object.fromEntries(oldItems.map((oi) => [oi.id, oi.kot_sent_qty || 0]));
                const hadPrevKot = oldItems.some((oi) => (oi.kot_sent_qty || 0) > 0);
                const items = resolveItems(body.items).map((it) => ({
                    ...it,
                    kot_sent_qty: it.id && oldSentMap[it.id] !== undefined ? Math.min(oldSentMap[it.id], it.qty) : Math.min(it.kot_sent_qty, it.qty),
                }));
                const totals = posCalcTotals(items, body.discount_type ?? order.discount_type, body.discount_value ?? order.discount_value, order.tax_inclusive === 1);
                Object.assign(order, {
                    order_type: ['dine_in', 'takeaway', 'delivery'].includes(body.order_type) ? body.order_type : order.order_type,
                    table_id: body.order_type === 'dine_in' && body.table_id ? Number(body.table_id) : null,
                    customer_name: String(body.customer_name ?? order.customer_name).trim(),
                    customer_phone: String(body.customer_phone ?? order.customer_phone).trim(),
                    customer_address: String(body.customer_address ?? order.customer_address).trim(),
                    notes: String(body.notes ?? order.notes).trim(),
                    subtotal: totals.subtotal,
                    discount_type: totals.discount_type,
                    discount_value: totals.discount_value,
                    discount_amount: totals.discount_amount,
                    taxable_amount: totals.taxable_amount,
                    cgst_amount: totals.cgst_amount,
                    sgst_amount: totals.sgst_amount,
                    round_off: totals.round_off,
                    grand_total: totals.grand_total,
                    updated_at: posNow(),
                });
                store.orderItems = store.orderItems.filter((oi) => oi.order_id !== order.id);
                totals.items.forEach((it) => {
                    store.orderItems.push({ ...it, id: posNextId(store, 'orderItems'), order_id: order.id });
                });
                let kot = null;
                if (action === 'send_kot' || body.send_kot) {
                    const tbl = order.table_id ? store.tables.find((t) => t.id === order.table_id) : null;
                    kot = posCreateDeltaKot(store, order, tbl ? tbl.code : order.order_type.toUpperCase().replace('_', '-'), hadPrevKot);
                }
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: { order: posBuildFullOrder(store, order.id), kot } });
            }
        }

        // payments.php
        if (endpoint === 'payments.php' && method === 'POST') {
            const order = store.orders.find((o) => o.id === Number(body.order_id));
            if (!order) return posSendJson(res, 404, { ok: false, error: 'Order not found.' });
            if (order.status !== 'open') return posSendJson(res, 409, { ok: false, error: 'Order is already settled or voided.' });
            const oItems = store.orderItems.filter((oi) => oi.order_id === order.id);
            const unsentQty = oItems.reduce((sum, oi) => sum + Math.max(0, (oi.qty || 0) - (oi.kot_sent_qty || 0)), 0);
            if (unsentQty > 0) {
                return posSendJson(res, 409, { ok: false, error: `Cannot settle bill yet: ${unsentQty} item(s) have not been sent to the kitchen. Click "Save & KOT" first.` });
            }
            const activeKots = store.kots.filter((k) => k.order_id === order.id && k.status !== 'void').sort((a, b) => a.kot_number - b.kot_number);
            if (!activeKots.length) {
                return posSendJson(res, 409, { ok: false, error: 'Cannot settle bill yet: send the order to the kitchen (KOT) and mark it Served first.' });
            }
            const unserved = activeKots.filter((k) => k.status !== 'served').map((k) => `KOT #${k.kot_number} (${k.status})`);
            if (unserved.length) {
                return posSendJson(res, 409, { ok: false, error: `Cannot settle bill until all food is served. Pending: ${unserved.join(', ')}.` });
            }
            const custName = String(body.customer_name !== undefined ? body.customer_name : (order.customer_name || '')).trim();
            const custPhone = String(body.customer_phone !== undefined ? body.customer_phone : (order.customer_phone || '')).trim();
            const phoneDigits = custPhone.replace(/\D/g, '');
            if (!custName) return posSendJson(res, 400, { ok: false, error: 'Customer name is required to settle the bill.' });
            if (phoneDigits.length < 10) return posSendJson(res, 400, { ok: false, error: 'A valid customer phone number (at least 10 digits) is required to settle the bill.' });
            const pays = (Array.isArray(body.payments) ? body.payments : []).filter((p) => Number(p.amount) > 0);
            const totalPaid = pays.reduce((s, p) => s + Number(p.amount), 0);
            if (totalPaid + 0.01 < order.grand_total) return posSendJson(res, 400, { ok: false, error: 'Payment total is less than grand total.' });
            const prefix = (store.settings.invoice_prefix || 'TIP').toUpperCase();
            const fy = posFyLabel();
            const seq = posNextCounter(store, `INV-${prefix}-${fy}`);
            order.invoice_number = `${prefix}/${fy}/${String(seq).padStart(4, '0')}`;
            order.customer_name = custName;
            order.customer_phone = custPhone;
            order.status = 'settled';
            order.settled_at = posNow();
            let rem = order.grand_total;
            pays.forEach((p) => {
                const applied = Math.min(Number(p.amount), Math.max(0, Number(rem.toFixed(2))));
                const tendered = p.method === 'cash' ? Number(p.tendered_amount ?? p.amount) : null;
                const change = p.method === 'cash' && tendered > applied ? Number((tendered - applied).toFixed(2)) : 0;
                store.payments.push({ id: posNextId(store, 'payments'), order_id: order.id, method: p.method, amount: Number(applied.toFixed(2)), tendered_amount: tendered, change_due: change, reference_no: String(p.reference_no || ''), paid_at: posNow() });
                rem -= applied;
            });

            // Auto-deduct recipe ingredients on settlement
            const soldItems = store.orderItems.filter((oi) => oi.order_id === order.id);
            soldItems.forEach((oi) => {
                if (!oi.menu_item_id) return;
                store.recipes.filter((r) => r.menu_item_id === oi.menu_item_id).forEach((rec) => {
                    const ing = store.ingredients.find((x) => x.id === rec.ingredient_id);
                    if (ing) {
                        const dq = Number((rec.qty_per_serving * oi.qty).toFixed(3));
                        ing.current_stock = Math.max(0, Number((ing.current_stock - dq).toFixed(3)));
                        store.stockMovements.push({ id: posNextId(store, 'stockMovements'), ingredient_id: ing.id, change_type: 'order_deduct', qty_delta: -dq, unit_cost: 0, note: `Invoice ${order.invoice_number}`, created_at: posNow() });
                    }
                });
            });

            // Auto-upsert CRM customer & award loyalty points
            const normPhone = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : phoneDigits;
            const lEnabled = store.settings.loyalty_enabled !== '0';
            const ptsPer100 = Math.max(0, Number(store.settings.loyalty_points_per_100) || 5);
            const earned = lEnabled ? Math.floor((order.grand_total / 100) * ptsPer100) : 0;
            let cust = store.customers.find((c) => c.phone === normPhone);
            if (cust) {
                cust.name = custName;
                cust.total_visits += 1;
                cust.total_spend = Number((cust.total_spend + order.grand_total).toFixed(2));
                cust.points_balance += earned;
                cust.tier = posCalcTier(cust.total_spend);
                cust.last_visit = posNow();
            } else {
                cust = { id: posNextId(store, 'customers'), phone: normPhone, name: custName, total_visits: 1, total_spend: order.grand_total, points_balance: earned, tier: posCalcTier(order.grand_total), last_visit: posNow(), created_at: posNow() };
                store.customers.push(cust);
            }
            if (earned > 0) {
                store.loyaltyTxns.push({ id: posNextId(store, 'loyaltyTxns'), customer_id: cust.id, order_id: order.id, txn_type: 'earn', points: earned, note: `Invoice ${order.invoice_number}`, created_at: posNow() });
            }

            posWriteStore(store);
            return posSendJson(res, 200, { ok: true, data: { invoice_number: order.invoice_number, order: posBuildFullOrder(store, order.id) } });
        }

        // kitchen.php
        if (endpoint === 'kitchen.php') {
            if (method === 'GET') {
                const rank = { pending: 0, preparing: 1, ready: 2, served: 3 };
                const kots = store.kots.filter((k) => {
                    if (['pending', 'preparing', 'ready'].includes(k.status)) return true;
                    if (k.status === 'served') return (Date.now() - new Date(k.updated_at.replace(' ', 'T')).getTime()) < 3600000;
                    return false;
                }).sort((a, b) => (rank[a.status] - rank[b.status]) || a.created_at.localeCompare(b.created_at)).map((k) => {
                    const ord = store.orders.find((o) => o.id === k.order_id);
                    return {
                        ...k,
                        order_number: ord ? ord.order_number : '',
                        order_status: ord ? ord.status : '',
                        elapsed_minutes: Math.max(0, Math.floor((Date.now() - new Date(k.created_at.replace(' ', 'T')).getTime()) / 60000)),
                        items: store.kotItems.filter((ki) => ki.kot_id === k.id),
                    };
                });
                const ao = getActiveOutlet(getActiveOutletId());
                return posSendJson(res, 200, { ok: true, data: { kots, outlet: { id: ao.id, name: ao.name, logo_url: ao.logo_url || '' }, server_time: posNow() } });
            }
            if (method === 'POST') {
                const kot = store.kots.find((k) => k.id === Number(body.id || body.kot_id));
                if (!kot || !['pending', 'preparing', 'ready', 'served'].includes(body.status)) return posSendJson(res, 400, { ok: false, error: 'Invalid KOT ID or status.' });
                kot.status = body.status;
                kot.updated_at = posNow();
                posWriteStore(store);
                return posSendJson(res, 200, { ok: true, data: { id: kot.id, status: kot.status } });
            }
        }

        // analytics.php (All 40 reports matching LiveRestro hub)
        if (endpoint === 'analytics.php' && method === 'GET') {
            const report = String(query.report || 'daily_sales').toLowerCase().replace(/[^a-z0-9_\-]/g, '');
            const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || '') ? query.from : posToday();
            const to = /^\d{4}-\d{2}-\d{2}$/.test(query.to || '') ? query.to : from;
            const fmt = (n) => (Number(n) || 0).toFixed(2);
            const inRange = (dt) => { const d = String(dt || '').slice(0, 10); return d >= from && d <= to; };
            const sendRep = (title, category, description, kpis, columns, rows) => {
                if (query.format === 'csv') {
                    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tip-${report}-${from}-to-${to}.csv"` });
                    res.end([columns, ...rows].map((r) => r.map(esc).join(',')).join('\n'));
                    return;
                }
                return posSendJson(res, 200, { ok: true, data: { report, title, category, description, from, to, kpis, columns, rows } });
            };

            const settled = store.orders.filter((o) => o.status === 'settled' && inRange(o.settled_at));
            const settledIds = new Set(settled.map((o) => o.id));
            const allInRange = store.orders.filter((o) => inRange(o.settled_at || o.created_at));
            const voided = store.orders.filter((o) => o.status === 'void' && inRange(o.created_at));

            if (['daily_sales', 'daily_sales_summary', 'weekly_sales', 'monthly_sales', 'monthly_sales_summary', 'date_range'].includes(report)) {
                const byDay = {};
                settled.forEach((o) => {
                    const d = String(o.settled_at || '').slice(0, 10);
                    if (!byDay[d]) byDay[d] = { cnt: 0, sub: 0, disc: 0, taxb: 0, cgst: 0, sgst: 0, tot: 0 };
                    byDay[d].cnt++; byDay[d].sub += o.subtotal; byDay[d].disc += o.discount_amount;
                    byDay[d].taxb += o.taxable_amount; byDay[d].cgst += o.cgst_amount; byDay[d].sgst += o.sgst_amount; byDay[d].tot += o.grand_total;
                });
                const rows = Object.keys(byDay).sort().map((d) => [d, byDay[d].cnt, fmt(byDay[d].sub), fmt(byDay[d].disc), fmt(byDay[d].taxb), fmt(byDay[d].cgst), fmt(byDay[d].sgst), fmt(byDay[d].tot)]);
                const rev = settled.reduce((s, o) => s + o.grand_total, 0);
                const disc = settled.reduce((s, o) => s + o.discount_amount, 0);
                const tax = settled.reduce((s, o) => s + o.cgst_amount + o.sgst_amount, 0);
                return sendRep('Sales Report', 'Sales & Revenue', 'Day-by-day settled sales, discounts, and GST totals.', [{ label: 'Total Revenue', value: `₹${fmt(rev)}` }, { label: 'Orders', value: settled.length }, { label: 'Discounts', value: `₹${fmt(disc)}` }, { label: 'Total GST', value: `₹${fmt(tax)}` }], ['Date', 'Orders', 'Subtotal (₹)', 'Discount (₹)', 'Taxable (₹)', 'CGST (₹)', 'SGST (₹)', 'Grand Total (₹)'], rows);
            }
            if (report === 'item_sales') {
                const map = {};
                store.orderItems.filter((oi) => settledIds.has(oi.order_id)).forEach((oi) => {
                    if (!map[oi.item_name]) map[oi.item_name] = { qty: 0, rev: 0 };
                    map[oi.item_name].qty += oi.qty; map[oi.item_name].rev += oi.line_total;
                });
                const rows = Object.entries(map).sort((a, b) => b[1].qty - a[1].qty).map(([n, v]) => [n, v.qty, fmt(v.rev / v.qty), fmt(v.rev)]);
                return sendRep('Item-wise Sales', 'Sales & Revenue', 'Quantity sold and revenue per menu item.', [{ label: 'Unique Items', value: rows.length }, { label: 'Total Qty', value: rows.reduce((s, r) => s + r[1], 0) }], ['Item Name', 'Qty Sold', 'Avg Rate (₹)', 'Gross Sales (₹)'], rows);
            }
            if (report === 'category_sales') {
                const map = {};
                store.orderItems.filter((oi) => settledIds.has(oi.order_id)).forEach((oi) => {
                    const m = store.menuItems.find((x) => x.id === oi.menu_item_id);
                    const c = m ? store.categories.find((x) => x.id === m.category_id) : null;
                    const cn = c ? c.name : 'Uncategorized';
                    if (!map[cn]) map[cn] = { qty: 0, rev: 0 };
                    map[cn].qty += oi.qty; map[cn].rev += oi.line_total;
                });
                const rows = Object.entries(map).sort((a, b) => b[1].rev - a[1].rev).map(([k, v]) => [k, v.qty, fmt(v.rev)]);
                return sendRep('Category-wise Sales', 'Sales & Revenue', 'Revenue share grouped by menu category.', [{ label: 'Categories', value: rows.length }], ['Category', 'Qty Sold', 'Gross Sales (₹)'], rows);
            }
            if (report === 'payment_breakdown' || report === 'payment_mode') {
                const map = {};
                store.payments.filter((p) => settledIds.has(p.order_id)).forEach((p) => {
                    const m = p.method.toUpperCase();
                    if (!map[m]) map[m] = { orders: new Set(), amt: 0 };
                    map[m].orders.add(p.order_id); map[m].amt += p.amount;
                });
                const rows = Object.entries(map).map(([m, v]) => [m, v.orders.size, fmt(v.amt)]);
                const tot = rows.reduce((s, r) => s + Number(r[2]), 0);
                return sendRep(report === 'payment_mode' ? 'Payment Mode-wise Report' : 'Payment Breakdown', 'Payments & Orders', 'Collected amount grouped by Cash, UPI, and Card.', [{ label: 'Total Collected', value: `₹${fmt(tot)}` }], ['Payment Mode', 'Transactions', 'Total Amount (₹)'], rows);
            }
            if (report === 'order_types') {
                const map = {};
                settled.forEach((o) => {
                    const k = o.order_type.toUpperCase().replace('_', ' ');
                    if (!map[k]) map[k] = { cnt: 0, amt: 0 };
                    map[k].cnt++; map[k].amt += o.grand_total;
                });
                const rows = Object.entries(map).map(([k, v]) => [k, v.cnt, fmt(v.amt / v.cnt), fmt(v.amt)]);
                return sendRep('Order Types Distribution', 'Payments & Orders', 'Comparison across Dine-in, Takeaway, and Delivery.', [{ label: 'Orders', value: settled.length }], ['Order Type', 'Orders', 'Avg Bill (₹)', 'Total Revenue (₹)'], rows);
            }
            if (report === 'order_details' || report === 'sales_register') {
                const src = report === 'sales_register' ? allInRange : settled;
                const rows = src.map((o) => {
                    const t = store.tables.find((x) => x.id === o.table_id);
                    return [o.invoice_number || '-', o.order_number, String(o.settled_at || o.created_at).slice(0, 16), o.order_type.toUpperCase(), t ? t.code : '-', o.customer_name || '-', o.customer_phone || '-', o.status.toUpperCase(), fmt(o.taxable_amount), fmt(o.cgst_amount + o.sgst_amount), fmt(o.grand_total)];
                });
                return sendRep(report === 'sales_register' ? 'Sales Register' : 'Order Details', report === 'sales_register' ? 'Accounting' : 'Payments & Orders', 'Chronological audit trail of orders and bills.', [{ label: 'Records', value: rows.length }], ['Invoice No', 'Order No', 'Date/Time', 'Type', 'Table', 'Customer', 'Phone', 'Status', 'Taxable (₹)', 'GST (₹)', 'Total (₹)'], rows);
            }
            if (report === 'z_report') {
                const rev = settled.reduce((s, o) => s + o.grand_total, 0);
                const disc = settled.reduce((s, o) => s + o.discount_amount, 0);
                const cgst = settled.reduce((s, o) => s + o.cgst_amount, 0);
                const sgst = settled.reduce((s, o) => s + o.sgst_amount, 0);
                const pm = { CASH: 0, UPI: 0, CARD: 0 };
                store.payments.filter((p) => settledIds.has(p.order_id)).forEach((p) => { pm[p.method.toUpperCase()] = (pm[p.method.toUpperCase()] || 0) + p.amount; });
                return sendRep('Cashier Closing (Z-Report)', 'Financial & Audit', 'End-of-day shift closing reconciliation summary.', [{ label: 'Net Collection', value: `₹${fmt(rev)}` }, { label: 'Cash Drawer', value: `₹${fmt(pm.CASH)}` }, { label: 'UPI + Card', value: `₹${fmt(pm.UPI + pm.CARD)}` }], ['Metric', 'Value'], [['Settled Orders', settled.length], ['Gross Sales', `₹${fmt(rev)}`], ['Discounts', `₹${fmt(disc)}`], ['CGST', `₹${fmt(cgst)}`], ['SGST', `₹${fmt(sgst)}`], ['Expected Cash', `₹${fmt(pm.CASH)}`], ['UPI Received', `₹${fmt(pm.UPI)}`], ['Card Received', `₹${fmt(pm.CARD)}`], ['Voided Bills', voided.length]]);
            }
            if (report === 'discount_report') {
                const list = settled.filter((o) => o.discount_amount > 0);
                const rows = list.map((o) => [o.invoice_number || o.order_number, String(o.settled_at).slice(0, 16), o.customer_name || '-', `${o.discount_type.toUpperCase()} ${o.discount_value}`, fmt(o.subtotal), fmt(o.discount_amount), fmt(o.grand_total)]);
                return sendRep('Discount Report', 'Financial & Audit', 'Settled bills with discounts applied.', [{ label: 'Discounted Bills', value: rows.length }, { label: 'Total Discounted', value: `₹${fmt(list.reduce((s, o) => s + o.discount_amount, 0))}` }], ['Invoice', 'Date/Time', 'Customer', 'Rule', 'Subtotal (₹)', 'Discount (₹)', 'Net Total (₹)'], rows);
            }
            if (report === 'void_report') {
                const rows = voided.map((o) => [o.invoice_number || o.order_number, String(o.created_at).slice(0, 16), o.order_type.toUpperCase(), o.customer_name || '-', fmt(o.grand_total), o.void_reason || '-']);
                return sendRep('Void Bill Report', 'Financial & Audit', 'Cancelled/voided bills with reasons.', [{ label: 'Voided Bills', value: rows.length }], ['Order/Invoice', 'Date/Time', 'Type', 'Customer', 'Amount (₹)', 'Reason'], rows);
            }
            if (['tax_report', 'tax_breakdown', 'gstr1'].includes(report)) {
                const rows = settled.map((o) => [o.invoice_number, String(o.settled_at).slice(0, 10), o.customer_name || 'Walk-in', fmt(o.taxable_amount), fmt(o.cgst_amount), fmt(o.sgst_amount), '0.00', fmt(o.grand_total)]);
                const cg = settled.reduce((s, o) => s + o.cgst_amount, 0);
                const sg = settled.reduce((s, o) => s + o.sgst_amount, 0);
                return sendRep(report === 'gstr1' ? 'GSTR-1 B2C Export Report' : 'Tax Breakdown (CGST/SGST/IGST)', 'GST Compliance & Tax', 'Invoice-level taxable value and GST split.', [{ label: 'CGST', value: `₹${fmt(cg)}` }, { label: 'SGST', value: `₹${fmt(sg)}` }, { label: 'Total GST', value: `₹${fmt(cg + sg)}` }], ['Invoice No', 'Date', 'Customer', 'Taxable (₹)', 'CGST (₹)', 'SGST (₹)', 'IGST (₹)', 'Invoice Total (₹)'], rows);
            }
            if (report === 'gst_rate_sales' || report === 'taxable_vs_exempt') {
                const map = {};
                store.orderItems.filter((oi) => settledIds.has(oi.order_id)).forEach((oi) => {
                    const r = Number(oi.gst_rate) || 0;
                    if (!map[r]) map[r] = { qty: 0, gross: 0 };
                    map[r].qty += oi.qty; map[r].gross += oi.line_total;
                });
                const rows = Object.entries(map).map(([r, v]) => { const t = v.gross * (Number(r) / 100); return [`${r}% GST${Number(r) === 0 ? ' (Exempt)' : ''}`, v.qty, fmt(v.gross), fmt(t / 2), fmt(t / 2)]; });
                return sendRep(report === 'taxable_vs_exempt' ? 'Taxable vs Exempt Sales' : 'GST Rate-wise Sales', 'GST Compliance & Tax', 'Sales grouped by GST slab.', [{ label: 'Slabs', value: rows.length }], ['GST Slab', 'Qty Sold', 'Gross (₹)', 'Est. CGST (₹)', 'Est. SGST (₹)'], rows);
            }
            if (report === 'kot_report' || report === 'cancelled_kot') {
                const list = store.kots.filter((k) => inRange(k.created_at) && (report !== 'cancelled_kot' || k.status === 'void'));
                const rows = list.map((k) => { const o = store.orders.find((x) => x.id === k.order_id); return [`#${k.kot_number}`, o ? o.order_number : '-', k.table_label, k.order_type.toUpperCase(), k.is_delta ? 'ADD-ON' : 'INITIAL', k.status.toUpperCase(), String(k.created_at).slice(0, 16), (o && o.void_reason) || '-']; });
                return sendRep(report === 'cancelled_kot' ? 'Cancelled KOT Report' : 'KOT Report', 'Kitchen & Operations', 'Kitchen ticket history and cancellations.', [{ label: 'Total KOTs', value: rows.length }], ['KOT', 'Order No', 'Table', 'Type', 'Kind', 'Status', 'Created', 'Reason'], rows);
            }
            if (report === 'stock_value' || report === 'low_stock') {
                const list = store.ingredients.filter((i) => report !== 'low_stock' || i.current_stock <= i.min_stock);
                const rows = list.map((i) => [i.name, `${i.current_stock} ${i.unit}`, `${i.min_stock} ${i.unit}`, fmt(i.unit_cost), fmt(i.current_stock * i.unit_cost), i.current_stock <= 0 ? 'CRITICAL' : (i.current_stock <= i.min_stock ? 'LOW' : 'OK')]);
                return sendRep(report === 'low_stock' ? 'Low Stock Alerts' : 'Stock Value Report', 'Stock & Inventory', 'Raw ingredient valuation and reorder alerts.', [{ label: 'Items', value: rows.length }, { label: 'Total Value', value: `₹${fmt(list.reduce((s, i) => s + i.current_stock * i.unit_cost, 0))}` }], ['Ingredient', 'Current Stock', 'Min Alert', 'Unit Cost (₹)', 'Value (₹)', 'Status'], rows);
            }
            if (['grn_history', 'stock_adjustments', 'inventory_consumption'].includes(report)) {
                const types = report === 'grn_history' ? ['purchase'] : (report === 'inventory_consumption' ? ['order_deduct'] : ['waste', 'adjustment']);
                const rows = store.stockMovements.filter((sm) => types.includes(sm.change_type) && inRange(sm.created_at)).map((sm) => { const ing = store.ingredients.find((x) => x.id === sm.ingredient_id); return [String(sm.created_at).slice(0, 16), ing ? ing.name : '-', sm.change_type.toUpperCase(), `${sm.qty_delta} ${ing ? ing.unit : ''}`, fmt(sm.unit_cost), sm.note || '-']; });
                return sendRep(report.replace(/_/g, ' ').toUpperCase(), 'Stock & Inventory', 'Stock movement history.', [{ label: 'Entries', value: rows.length }], ['Date/Time', 'Ingredient', 'Type', 'Qty Delta', 'Unit Cost (₹)', 'Note'], rows);
            }
            if (['theoretical_cogs', 'actual_cogs', 'cogs_variance'].includes(report)) {
                let thTotal = 0; const dishMap = {};
                store.orderItems.filter((oi) => settledIds.has(oi.order_id)).forEach((oi) => {
                    store.recipes.filter((r) => r.menu_item_id === oi.menu_item_id).forEach((r) => {
                        const ing = store.ingredients.find((x) => x.id === r.ingredient_id);
                        if (!ing) return;
                        const c = oi.qty * r.qty_per_serving * ing.unit_cost;
                        thTotal += c;
                        if (!dishMap[oi.item_name]) dishMap[oi.item_name] = { qty: 0, cost: 0 };
                        dishMap[oi.item_name].qty += oi.qty; dishMap[oi.item_name].cost += c;
                    });
                });
                const actTotal = store.stockMovements.filter((sm) => ['order_deduct', 'waste'].includes(sm.change_type) && inRange(sm.created_at)).reduce((s, sm) => { const ing = store.ingredients.find((x) => x.id === sm.ingredient_id); return s + Math.abs(sm.qty_delta) * (ing ? ing.unit_cost : 0); }, 0);
                if (report === 'theoretical_cogs') {
                    return sendRep('Theoretical COGS', 'COGS', 'Recipe-based expected ingredient cost.', [{ label: 'Theoretical COGS', value: `₹${fmt(thTotal)}` }], ['Dish', 'Qty Sold', 'Recipe Cost (₹)'], Object.entries(dishMap).map(([n, v]) => [n, v.qty, fmt(v.cost)]));
                }
                return sendRep(report === 'actual_cogs' ? 'Actual COGS' : 'COGS Variance Analysis', 'COGS', 'Expected recipe cost vs actual usage + waste.', [{ label: 'Theoretical', value: `₹${fmt(thTotal)}` }, { label: 'Actual', value: `₹${fmt(actTotal)}` }, { label: 'Variance', value: `₹${fmt(actTotal - thTotal)}` }], ['Metric', 'Amount (₹)'], [['Theoretical COGS', fmt(thTotal)], ['Actual COGS', fmt(actTotal)], ['Variance', fmt(actTotal - thTotal)]]);
            }
            if (report === 'hourly_distribution') {
                const map = {};
                settled.forEach((o) => { const h = String(o.settled_at || '').slice(11, 13) + ':00'; if (!map[h]) map[h] = { cnt: 0, amt: 0 }; map[h].cnt++; map[h].amt += o.grand_total; });
                return sendRep('Hourly Sales Distribution', 'Operational', 'Peak hour analysis.', [{ label: 'Hours Active', value: Object.keys(map).length }], ['Hour', 'Orders', 'Revenue (₹)'], Object.entries(map).sort().map(([h, v]) => [h, v.cnt, fmt(v.amt)]));
            }
            if (report === 'staff_performance') {
                const rows = store.users.map((u) => [u.display_name, u.role, u.is_active ? 'Active' : 'Inactive']);
                return sendRep('Staff Directory & Status', 'Operational', 'Active POS staff accounts.', [{ label: 'Total Staff', value: rows.length }], ['Name', 'Role', 'Status'], rows);
            }
            if (report === 'item_modifications') {
                const rows = store.orders.filter((o) => o.bill_printed && o.bill_printed_at && o.updated_at > o.bill_printed_at && inRange(o.created_at)).map((o) => [o.invoice_number || o.order_number, String(o.bill_printed_at).slice(0, 16), String(o.updated_at).slice(0, 16), fmt(o.grand_total)]);
                return sendRep('Item Modifications', 'Operational', 'Orders edited after draft bill print.', [{ label: 'Modified', value: rows.length }], ['Order/Invoice', 'Printed At', 'Modified At', 'Final Total (₹)'], rows);
            }
            if (report === 'due_payments') {
                const due = store.orders.filter((o) => o.status === 'open');
                const rows = due.map((o) => { const t = store.tables.find((x) => x.id === o.table_id); return [o.order_number, t ? t.code : o.order_type.toUpperCase(), o.customer_name || '-', o.customer_phone || '-', String(o.created_at).slice(0, 16), fmt(o.grand_total)]; });
                return sendRep('Due Payments Report', 'Customer & Loyalty', 'Open bills awaiting settlement.', [{ label: 'Due Orders', value: rows.length }, { label: 'Due Amount', value: `₹${fmt(due.reduce((s, o) => s + o.grand_total, 0))}` }], ['Order No', 'Table/Type', 'Customer', 'Phone', 'Opened At', 'Due (₹)'], rows);
            }
            if (report === 'complimentary_orders') {
                const comp = settled.filter((o) => o.grand_total <= 0.001 && o.subtotal > 0);
                const rows = comp.map((o) => [o.invoice_number || o.order_number, String(o.settled_at).slice(0, 16), o.customer_name || '-', fmt(o.subtotal)]);
                return sendRep('Complimentary Orders', 'Customer & Loyalty', 'Bills waived at ₹0.', [{ label: 'Count', value: rows.length }], ['Invoice', 'Date/Time', 'Customer', 'Waived Value (₹)'], rows);
            }
            if (report === 'customer_crm' || report === 'customer_ledger') {
                const rows = [...store.customers].sort((a, b) => b.total_spend - a.total_spend).map((c) => [c.name, c.phone, c.total_visits, fmt(c.total_spend), c.points_balance, c.tier, String(c.last_visit || '').slice(0, 16)]);
                return sendRep(report === 'customer_ledger' ? 'Customer Ledger' : 'Customer CRM & Loyalty', 'Customer & Loyalty', 'Repeat customers and loyalty balances.', [{ label: 'Customers', value: rows.length }], ['Name', 'Phone', 'Visits', 'Total Spend (₹)', 'Points', 'Tier', 'Last Visit'], rows);
            }
            if (report === 'receipt_register') {
                const rows = store.payments.filter((p) => inRange(p.paid_at)).map((p) => { const o = store.orders.find((x) => x.id === p.order_id); return [String(p.paid_at).slice(0, 16), (o && o.invoice_number) || '-', (o && o.customer_name) || '-', p.method.toUpperCase(), fmt(p.amount), p.reference_no || '-']; });
                return sendRep('Receipt Register', 'Accounting', 'All payment receipts.', [{ label: 'Receipts', value: rows.length }], ['Paid At', 'Invoice No', 'Customer', 'Mode', 'Amount (₹)', 'Reference'], rows);
            }
            if (report === 'profit_loss') {
                const rev = settled.reduce((s, o) => s + o.grand_total, 0);
                const tax = settled.reduce((s, o) => s + o.cgst_amount + o.sgst_amount, 0);
                const disc = settled.reduce((s, o) => s + o.discount_amount, 0);
                const exp = store.expenses.filter((e) => inRange(e.expense_date)).reduce((s, e) => s + e.amount, 0);
                const netRev = rev - tax;
                const netProfit = netRev - exp;
                return sendRep('Profit & Loss Summary', 'Accounting', 'Revenue, GST, and operating expenses.', [{ label: 'Net Revenue', value: `₹${fmt(netRev)}` }, { label: 'Expenses', value: `₹${fmt(exp)}` }, { label: 'Net Profit', value: `₹${fmt(netProfit)}` }], ['Line Item', 'Amount (₹)'], [['Gross Collections (incl. GST)', fmt(rev)], ['Less: GST', fmt(tax)], ['Net Revenue', fmt(netRev)], ['Discounts Given', fmt(disc)], ['Less: Expenses', fmt(exp)], ['Estimated Net Profit', fmt(netProfit)]]);
            }
            return posSendJson(res, 404, { ok: false, error: `Unknown report: ${report}` });
        }

        // reports.php
        if (endpoint === 'reports.php' && method === 'GET') {
            const from = query.from || posToday();
            const to = query.to || from;
            const inRange = (dt) => {
                const d = String(dt || '').slice(0, 10);
                return d >= from && d <= to;
            };
            const settled = store.orders.filter((o) => o.status === 'settled' && inRange(o.settled_at));
            const voided = store.orders.filter((o) => o.status === 'void' && inRange(o.created_at));
            if (query.format === 'csv') {
                const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                const rows = [['Invoice No', 'Order No', 'Date/Time', 'Order Type', 'Table', 'Customer', 'Phone', 'Status', 'Subtotal', 'Discount', 'Taxable Value', 'CGST', 'SGST', 'Round Off', 'Grand Total', 'Payments', 'Void Reason']];
                [...settled, ...voided].forEach((o) => {
                    const t = store.tables.find((x) => x.id === o.table_id);
                    const pm = store.payments.filter((p) => p.order_id === o.id).map((p) => `${p.method.toUpperCase()}:${p.amount.toFixed(2)}`).join(' | ');
                    rows.push([o.invoice_number || '', o.order_number, o.settled_at || o.created_at, o.order_type, t ? t.code : '', o.customer_name || '', o.customer_phone || '', o.status, o.subtotal.toFixed(2), o.discount_amount.toFixed(2), o.taxable_amount.toFixed(2), o.cgst_amount.toFixed(2), o.sgst_amount.toFixed(2), o.round_off.toFixed(2), o.grand_total.toFixed(2), pm, o.void_reason || '']);
                });
                res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="italian-pantry-sales-${from}-to-${to}.csv"` });
                res.end(rows.map((r) => r.map(esc).join(',')).join('\n'));
                return;
            }
            const totalCollected = settled.reduce((s, o) => s + o.grand_total, 0);
            const payMap = { cash: { count: 0, amount: 0 }, upi: { count: 0, amount: 0 }, card: { count: 0, amount: 0 } };
            const settledIds = new Set(settled.map((o) => o.id));
            store.payments.filter((p) => settledIds.has(p.order_id)).forEach((p) => {
                if (payMap[p.method]) { payMap[p.method].count++; payMap[p.method].amount += p.amount; }
            });
            const otMap = {};
            const hrMap = {};
            settled.forEach((o) => {
                if (!otMap[o.order_type]) otMap[o.order_type] = { order_type: o.order_type, order_count: 0, total_amount: 0 };
                otMap[o.order_type].order_count++;
                otMap[o.order_type].total_amount += o.grand_total;
                const hr = parseInt(String(o.settled_at || '').slice(11, 13), 10) || 0;
                if (!hrMap[hr]) hrMap[hr] = { hour: hr, order_count: 0, total_amount: 0 };
                hrMap[hr].order_count++;
                hrMap[hr].total_amount += o.grand_total;
            });
            const itemMap = {};
            store.orderItems.filter((oi) => settledIds.has(oi.order_id)).forEach((oi) => {
                if (!itemMap[oi.item_name]) itemMap[oi.item_name] = { item_name: oi.item_name, total_qty: 0, total_revenue: 0 };
                itemMap[oi.item_name].total_qty += oi.qty;
                itemMap[oi.item_name].total_revenue += oi.line_total;
            });
            return posSendJson(res, 200, {
                ok: true,
                data: {
                    from,
                    to,
                    summary: {
                        order_count: settled.length,
                        gross_sales: Number(settled.reduce((s, o) => s + o.subtotal, 0).toFixed(2)),
                        total_discount: Number(settled.reduce((s, o) => s + o.discount_amount, 0).toFixed(2)),
                        total_taxable: Number(settled.reduce((s, o) => s + o.taxable_amount, 0).toFixed(2)),
                        total_cgst: Number(settled.reduce((s, o) => s + o.cgst_amount, 0).toFixed(2)),
                        total_sgst: Number(settled.reduce((s, o) => s + o.sgst_amount, 0).toFixed(2)),
                        total_round_off: Number(settled.reduce((s, o) => s + o.round_off, 0).toFixed(2)),
                        total_collected: Number(totalCollected.toFixed(2)),
                        avg_order_value: settled.length ? Number((totalCollected / settled.length).toFixed(2)) : 0,
                        void_count: voided.length,
                        void_amount: Number(voided.reduce((s, o) => s + o.grand_total, 0).toFixed(2)),
                    },
                    payments: ['cash', 'upi', 'card'].map((m) => ({ method: m, count: payMap[m].count, amount: Number(payMap[m].amount.toFixed(2)) })),
                    order_types: Object.values(otMap),
                    top_items: Object.values(itemMap).sort((a, b) => b.total_qty - a.total_qty).slice(0, 15),
                    hourly: Object.values(hrMap).sort((a, b) => a.hour - b.hour),
                },
            });
        }

        posSendJson(res, 404, { ok: false, error: 'Unknown POS API endpoint.' });
    });
}

// Ensure images/uploads directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

// Helper: download image from remote URL (following redirects)
function downloadRemoteImage(remoteUrl, targetPath, callback) {
    const parsed = url.parse(remoteUrl);
    const client = parsed.protocol === 'http:' ? http : https;

    const req = client.get(remoteUrl, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Referer': ''
        }
    }, (res) => {
        // Handle HTTP redirects
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            let redirectUrl = res.headers.location;
            if (!redirectUrl.startsWith('http')) {
                redirectUrl = url.resolve(remoteUrl, redirectUrl);
            }
            return downloadRemoteImage(redirectUrl, targetPath, callback);
        }

        if (res.statusCode !== 200) {
            return callback(new Error(`Remote returned HTTP ${res.statusCode}`));
        }

        const fileStream = fs.createWriteStream(targetPath);
        res.pipe(fileStream);

        fileStream.on('finish', () => {
            fileStream.close(() => callback(null));
        });

        fileStream.on('error', (err) => {
            fs.unlink(targetPath, () => {});
            callback(err);
        });
    });

    req.on('error', (err) => callback(err));
    req.setTimeout(20000, () => {
        req.destroy();
        callback(new Error('Request timed out'));
    });
}

const server = http.createServer((req, res) => {
    // CORS headers for all local requests
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    const parsedUrl = url.parse(req.url, true);
    let pathname = decodeURIComponent(parsedUrl.pathname);

    // -------------------------------------------------------------------------
    // Handle /upload.php endpoint locally
    // -------------------------------------------------------------------------
    if (pathname === '/upload.php' || pathname === 'upload.php') {
        let bodyChunks = [];
        req.on('data', chunk => bodyChunks.push(chunk));
        req.on('end', () => {
            const buffer = Buffer.concat(bodyChunks);
            const contentType = req.headers['content-type'] || '';

            // 1. Check for fetch_url (Remote image rescue mode)
            let fetchUrl = parsedUrl.query.fetch_url || '';
            let customName = parsedUrl.query.name || '';

            if (contentType.includes('multipart/form-data')) {
                const bodyStr = buffer.toString('binary');
                const matchFetch = bodyStr.match(/name="fetch_url"[\r\n]+([^\r\n]+)/);
                if (matchFetch && matchFetch[1]) fetchUrl = matchFetch[1].trim();

                const matchName = bodyStr.match(/name="name"[\r\n]+([^\r\n]+)/);
                if (matchName && matchName[1]) customName = matchName[1].trim();
            } else if (contentType.includes('application/x-www-form-urlencoded')) {
                const params = new URLSearchParams(buffer.toString('utf-8'));
                if (params.get('fetch_url')) fetchUrl = params.get('fetch_url');
                if (params.get('name')) customName = params.get('name');
            }

            if (fetchUrl) {
                const safeName = (customName || 'rescued').replace(/[^a-zA-Z0-9_\-]/g, '_');
                const ext = path.extname(url.parse(fetchUrl).pathname) || '.jpg';
                const filename = `${safeName}_${Date.now()}${ext.includes('.') ? ext : '.jpg'}`;
                const targetPath = path.join(UPLOAD_DIR, filename);

                downloadRemoteImage(fetchUrl, targetPath, (err) => {
                    res.writeHead(err ? 500 : 200, { 'Content-Type': 'application/json' });
                    if (err) {
                        res.end(JSON.stringify({ success: false, error: err.message, url: fetchUrl }));
                    } else {
                        res.end(JSON.stringify({
                            success: true,
                            url: `images/uploads/${filename}`,
                            filename: filename,
                            original_url: fetchUrl
                        }));
                    }
                });
                return;
            }

            // 2. Direct file upload multipart parsing
            if (contentType.includes('multipart/form-data')) {
                const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
                if (!boundaryMatch) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: 'Invalid multipart boundary' }));
                    return;
                }
                const boundary = boundaryMatch[1] || boundaryMatch[2];
                const parts = buffer.toString('binary').split('--' + boundary);

                let fileData = null;
                let originalFilename = 'upload.jpg';

                for (let part of parts) {
                    if (part.includes('filename="')) {
                        const filenameMatch = part.match(/filename="([^"]+)"/);
                        if (filenameMatch) originalFilename = filenameMatch[1];

                        const headerEndIndex = part.indexOf('\r\n\r\n');
                        if (headerEndIndex !== -1) {
                            let fileContent = part.substring(headerEndIndex + 4);
                            if (fileContent.endsWith('\r\n')) {
                                fileContent = fileContent.slice(0, -2);
                            }
                            fileData = Buffer.from(fileContent, 'binary');
                        }
                    }
                }

                if (fileData) {
                    const ext = path.extname(originalFilename) || '.jpg';
                    const base = path.basename(originalFilename, ext).replace(/[^a-zA-Z0-9_\-]/g, '_');
                    const filename = `${base}_${Date.now()}${ext}`;
                    const targetPath = path.join(UPLOAD_DIR, filename);

                    fs.writeFileSync(targetPath, fileData);

                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({
                        success: true,
                        url: `images/uploads/${filename}`,
                        filename: filename
                    }));
                    return;
                }
            }

            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'active', message: 'Local upload endpoint is ready' }));
        });
        return;
    }

    // -------------------------------------------------------------------------
    // Local POS Dev API (/pos/api/*.php) & security blocks mirroring .htaccess
    // -------------------------------------------------------------------------
    if (pathname.startsWith('/pos/api/')) {
        handlePosDevApi(req, res, pathname, parsedUrl.query || {});
        return;
    }
    if (/^\/pos\/(config\.php|config\.example\.php|schema\.sql|includes\/|data\/)/i.test(pathname)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('403 Forbidden');
        return;
    }

    // -------------------------------------------------------------------------
    // Serve static files
    // -------------------------------------------------------------------------
    if (pathname === '/') pathname = '/index.html';
    if (pathname === '/pos' || pathname === '/pos/') pathname = '/pos/index.html';
    const filePath = path.join(ROOT_DIR, pathname);

    // Security check: ensure file path is inside ROOT_DIR
    if (!filePath.startsWith(ROOT_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }

    fs.stat(filePath, (err, stats) => {
        if (err || !stats.isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('404 Not Found');
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';

        res.writeHead(200, { 'Content-Type': contentType });
        fs.createReadStream(filePath).pipe(res);
    });
});

server.listen(PORT, () => {
    console.log(`\n======================================================`);
    console.log(` The Italian Pantry - Local Development Server Running`);
    console.log(`======================================================`);
    console.log(` > Website:       http://localhost:${PORT}/index.html`);
    console.log(` > Admin Panel:   http://localhost:${PORT}/admin.html`);
    console.log(` > POS Terminal:  http://localhost:${PORT}/pos/`);
    console.log(` > Kitchen KDS:   http://localhost:${PORT}/pos/kitchen.html`);
    console.log(` > Image Rescue:  http://localhost:${PORT}/backup-images.html`);
    console.log(` > Uploads:       ${UPLOAD_DIR}`);
    console.log(`======================================================\n`);
});
