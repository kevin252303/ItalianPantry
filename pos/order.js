// The Italian Pantry - Guest QR Table Ordering Client

document.addEventListener('DOMContentLoaded', function() {
    const params = new URLSearchParams(window.location.search);
    const outletSlug = (params.get('outlet') || '').trim().toLowerCase();
    const tableCode = (params.get('table') || '').trim().toUpperCase();

    const state = {
        storeName: 'The Italian Pantry',
        taxInclusive: 0,
        categories: [],
        items: [],
        activeCat: 'all',
        vegOnly: false,
        search: '',
        cart: [], // { menu_item_id, name, price, gst_rate, is_veg, qty, item_note }
    };

    const $ = (sel) => document.querySelector(sel);

    function esc(s) {
        const d = document.createElement('div');
        d.textContent = s == null ? '' : String(s);
        return d.innerHTML;
    }

    function money(n) {
        return '₹' + (Number(n) || 0).toFixed(2);
    }

    function toast(msg, type = 'info') {
        const el = document.createElement('div');
        el.className = 'toast ' + type;
        el.textContent = msg;
        $('#toastContainer').appendChild(el);
        setTimeout(() => el.remove(), 3000);
    }

    async function loadMenu() {
        try {
            const url = 'api/qr_orders.php?action=menu'
                + (outletSlug ? '&outlet=' + encodeURIComponent(outletSlug) : '')
                + (tableCode ? '&table=' + encodeURIComponent(tableCode) : '');
            const res = await fetch(url);
            const json = await res.json();
            if (!json.ok) throw new Error(json.error || 'Could not load menu');
            const d = json.data;
            state.storeName = d.store_name || 'The Italian Pantry';
            state.taxInclusive = d.tax_inclusive || 0;
            state.categories = d.categories || [];
            state.items = d.items || [];

            $('#qrStoreName').textContent = state.storeName;
            if (d.table) {
                $('#qrTableBadge').textContent = d.table.code + (d.table.zone ? ' · ' + d.table.zone : '');
                $('#qrDrawerTitle').textContent = 'Order for ' + d.table.code;
            } else if (tableCode) {
                $('#qrTableBadge').textContent = 'Table ' + tableCode + ' (Not found)';
                $('#qrSubmitBtn').disabled = true;
            } else {
                $('#qrTableBadge').textContent = 'Browse Menu (Scan table QR to order)';
                $('#qrSubmitBtn').disabled = true;
            }

            $('#qrTaxHint').textContent = state.taxInclusive
                ? 'Menu prices are inclusive of GST.'
                : 'Applicable GST will be added on your final bill.';

            renderCategories();
            renderMenu();
        } catch (err) {
            $('#qrMenuList').innerHTML = '<div class="empty-state">' + esc(err.message) + '</div>';
        }
    }

    function renderCategories() {
        const wrap = $('#qrCategories');
        let html = '<button class="cat-pill ' + (state.activeCat === 'all' ? 'active' : '') + '" data-cat="all">All</button>';
        state.categories.forEach((c) => {
            html += '<button class="cat-pill ' + (String(state.activeCat) === String(c.id) ? 'active' : '') + '" data-cat="' + c.id + '">' + esc(c.name) + '</button>';
        });
        wrap.innerHTML = html;
        wrap.querySelectorAll('.cat-pill').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.activeCat = btn.dataset.cat;
                renderCategories();
                renderMenu();
            });
        });
    }

    function getCartQty(menuId) {
        const row = state.cart.find((x) => x.menu_item_id === menuId);
        return row ? row.qty : 0;
    }

    function renderMenu() {
        const q = state.search.trim().toLowerCase();
        const filtered = state.items.filter((it) => {
            if (state.activeCat !== 'all' && String(it.category_id) !== String(state.activeCat)) return false;
            if (state.vegOnly && !it.is_veg) return false;
            if (q && !it.name.toLowerCase().includes(q) && !(it.description || '').toLowerCase().includes(q)) return false;
            return true;
        });

        const list = $('#qrMenuList');
        if (!filtered.length) {
            list.innerHTML = '<div class="empty-state">No dishes match your filter.</div>';
            return;
        }

        list.innerHTML = filtered.map((it) => {
            const qty = getCartQty(it.id);
            const dotClass = it.is_veg ? 'veg-dot' : 'veg-dot non-veg';
            const img = it.image_url
                ? '<img src="' + esc(it.image_url) + '" alt="' + esc(it.name) + '" loading="lazy">'
                : '<i class="fas fa-utensils"></i>';
            const ctrl = qty > 0
                ? '<div class="qty-stepper"><button type="button" data-dec="' + it.id + '">−</button><span>' + qty + '</span><button type="button" data-inc="' + it.id + '">+</button></div>'
                : '<button type="button" class="btn btn-gold btn-sm" data-add="' + it.id + '">Add +</button>';

            return (
                '<div class="qr-menu-card">' +
                    '<div class="qr-menu-thumb">' + img + '</div>' +
                    '<div class="qr-menu-info">' +
                        '<div class="qr-menu-title"><span class="' + dotClass + '"></span> ' + esc(it.name) + '</div>' +
                        (it.description ? '<div class="qr-menu-desc">' + esc(it.description) + '</div>' : '') +
                        '<div class="qr-menu-bottom">' +
                            '<strong class="gold-text">' + money(it.price) + '</strong>' +
                            ctrl +
                        '</div>' +
                    '</div>' +
                '</div>'
            );
        }).join('');

        list.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => changeQty(Number(b.dataset.add), 1)));
        list.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => changeQty(Number(b.dataset.inc), 1)));
        list.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => changeQty(Number(b.dataset.dec), -1)));
    }

    function changeQty(menuId, delta) {
        const idx = state.cart.findIndex((x) => x.menu_item_id === menuId);
        if (idx >= 0) {
            state.cart[idx].qty += delta;
            if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
        } else if (delta > 0) {
            const it = state.items.find((m) => m.id === menuId);
            if (it) {
                state.cart.push({
                    menu_item_id: it.id,
                    name: it.name,
                    price: Number(it.price),
                    gst_rate: Number(it.gst_rate),
                    is_veg: it.is_veg,
                    qty: 1,
                    item_note: '',
                });
            }
        }
        renderMenu();
        updateCartBar();
        renderDrawerItems();
    }

    function updateCartBar() {
        const count = state.cart.reduce((s, r) => s + r.qty, 0);
        const subtotal = state.cart.reduce((s, r) => s + r.price * r.qty, 0);
        const bar = $('#qrCartBar');
        bar.classList.toggle('hidden', count === 0);
        $('#qrCartSummary').textContent = count + (count === 1 ? ' item' : ' items') + ' · ' + money(subtotal);
        $('#qrEstTotal').textContent = money(subtotal);
    }

    function renderDrawerItems() {
        const wrap = $('#qrCartItems');
        if (!state.cart.length) {
            wrap.innerHTML = '<div class="muted-text" style="text-align:center;padding:1rem;">Your order is empty.</div>';
            return;
        }
        wrap.innerHTML = state.cart.map((r) => (
            '<div class="cart-item">' +
                '<div class="cart-item-info">' +
                    '<div class="cart-item-name">' + esc(r.name) + '</div>' +
                    '<div class="cart-item-sub">' + money(r.price) + ' each</div>' +
                '</div>' +
                '<div class="cart-item-controls">' +
                    '<div class="qty-stepper">' +
                        '<button type="button" data-d-dec="' + r.menu_item_id + '">−</button>' +
                        '<span>' + r.qty + '</span>' +
                        '<button type="button" data-d-inc="' + r.menu_item_id + '">+</button>' +
                    '</div>' +
                    '<span class="cart-item-line">' + money(r.price * r.qty) + '</span>' +
                '</div>' +
            '</div>'
        )).join('');
        wrap.querySelectorAll('[data-d-inc]').forEach((b) => b.addEventListener('click', () => changeQty(Number(b.dataset.dInc), 1)));
        wrap.querySelectorAll('[data-d-dec]').forEach((b) => b.addEventListener('click', () => changeQty(Number(b.dataset.dDec), -1)));
    }

    $('#qrSearch').addEventListener('input', (e) => {
        state.search = e.target.value;
        renderMenu();
    });
    $('#qrVegBtn').addEventListener('click', function() {
        state.vegOnly = !state.vegOnly;
        this.classList.toggle('active', state.vegOnly);
        renderMenu();
    });

    $('#qrCartBar').addEventListener('click', () => {
        renderDrawerItems();
        $('#qrCartModal').classList.add('active');
    });
    $('#qrCloseDrawer').addEventListener('click', () => $('#qrCartModal').classList.remove('active'));
    $('#qrContinueBtn').addEventListener('click', () => $('#qrCartModal').classList.remove('active'));
    $('#qrDoneBtn').addEventListener('click', () => $('#qrSuccessModal').classList.remove('active'));

    $('#qrSubmitBtn').addEventListener('click', async () => {
        if (!tableCode) return toast('Scan a valid table QR code first.', 'error');
        if (!state.cart.length) return toast('Please add at least one item.', 'error');
        const btn = $('#qrSubmitBtn');
        btn.disabled = true;
        try {
            const res = await fetch('api/qr_orders.php?action=submit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    outlet_slug: outletSlug,
                    table_code: tableCode,
                    customer_name: $('#qrCustName').value.trim(),
                    customer_phone: $('#qrCustPhone').value.trim(),
                    notes: $('#qrOrderNote').value.trim(),
                    items: state.cart.map((r) => ({ menu_item_id: r.menu_item_id, qty: r.qty, item_note: r.item_note })),
                }),
            });
            const json = await res.json();
            if (!json.ok) throw new Error(json.error || 'Failed to send order');
            $('#qrCartModal').classList.remove('active');
            $('#qrSuccessText').textContent = 'Table ' + tableCode + ' · Request #' + json.data.request_id + '. Our staff will confirm and start preparing your dishes shortly!';
            $('#qrSuccessModal').classList.add('active');
            state.cart = [];
            $('#qrOrderNote').value = '';
            renderMenu();
            updateCartBar();
        } catch (err) {
            toast(err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    });

    loadMenu();
});
