// The Italian Pantry POS - Kitchen Display Screen (KDS)

document.addEventListener('DOMContentLoaded', function() {
    let csrfToken = '';
    let muted = false;
    let knownPendingIds = new Set();
    let initialLoadDone = false;
    let pollTimer = null;

    const $ = (sel) => document.querySelector(sel);

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : String(str);
        return div.innerHTML;
    }

    function showToast(msg, type = 'info') {
        const el = document.createElement('div');
        el.className = 'toast ' + type;
        el.textContent = msg;
        $('#toastContainer').appendChild(el);
        setTimeout(() => el.remove(), 3000);
    }

    function playChime() {
        if (muted) return;
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            const ctx = new Ctx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(660, ctx.currentTime);
            osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
            gain.gain.setValueAtTime(0.18, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.45);
        } catch (e) { /* audio blocked until user gesture */ }
    }

    async function fetchCsrf() {
        const res = await fetch('api/auth.php', { credentials: 'same-origin' });
        const json = await res.json();
        if (!json.ok || !json.data.authenticated) {
            return false;
        }
        csrfToken = json.data.csrfToken || '';
        const outlet = json.data.activeOutlet;
        if (outlet) {
            $('#kdsOutletTitle').textContent = 'Kitchen · ' + outlet.name;
            if (outlet.logo_url) $('#kdsOutletLogo').src = outlet.logo_url;
            document.title = 'Kitchen Display - ' + outlet.name;
        }
        const user = json.data.user || {};
        const perms = Array.isArray(user.permissions) ? user.permissions : [];
        const canBill = !!user.is_super_admin || perms.includes('billing') || perms.includes('dashboard') || perms.includes('tables');
        if ($('#kdsBillingLink')) $('#kdsBillingLink').classList.toggle('hidden', !canBill);
        return true;
    }

    async function loadKots() {
        try {
            const res = await fetch('api/kitchen.php', { credentials: 'same-origin' });
            if (res.status === 401) {
                $('#kdsGrid').classList.add('hidden');
                $('#kdsAuthMsg').classList.remove('hidden');
                $('#kdsDot').classList.add('offline');
                $('#kdsSyncLabel').textContent = 'Login required';
                if (pollTimer) clearInterval(pollTimer);
                return;
            }
            const json = await res.json();
            if (!json.ok) throw new Error(json.error || 'Failed to load KOTs');

            $('#kdsDot').classList.remove('offline');
            $('#kdsSyncLabel').textContent = 'Live · ' + (json.data.server_time || '').slice(11, 19);
            $('#kdsAuthMsg').classList.add('hidden');
            $('#kdsGrid').classList.remove('hidden');

            const kots = json.data.kots || [];
            const currentPending = new Set(kots.filter((k) => k.status === 'pending').map((k) => k.id));

            if (initialLoadDone) {
                let hasNew = false;
                currentPending.forEach((id) => {
                    if (!knownPendingIds.has(id)) hasNew = true;
                });
                if (hasNew) {
                    playChime();
                    showToast('New KOT received!', 'success');
                }
            }
            knownPendingIds = currentPending;
            initialLoadDone = true;

            renderKots(kots);
        } catch (err) {
            $('#kdsDot').classList.add('offline');
            $('#kdsSyncLabel').textContent = 'Offline';
        }
    }

    function renderKots(kots) {
        const grid = $('#kdsGrid');
        if (!kots.length) {
            grid.innerHTML = '<div class="empty-state"><i class="fas fa-check-circle"></i><p>All caught up! No active kitchen tickets.</p></div>';
            return;
        }

        grid.innerHTML = kots.map((k) => {
            const age = Number(k.elapsed_minutes) || 0;
            const ageClass = k.status === 'served' ? 'status-served' : (age >= 20 ? 'age-late' : (age >= 10 ? 'age-warn' : 'age-fresh'));
            const itemsHtml = (k.items || []).map((it) => (
                '<div class="kot-item-row">' +
                    '<span class="kot-qty">' + it.qty + '×</span>' +
                    '<div><div>' + escapeHtml(it.item_name) + '</div>' +
                    (it.item_note ? '<div class="kot-item-note">* ' + escapeHtml(it.item_note) + '</div>' : '') +
                    '</div>' +
                '</div>'
            )).join('');

            let actionBtn = '';
            if (k.status === 'pending') {
                actionBtn = '<button class="btn btn-gold btn-sm" data-set-status="preparing" data-id="' + k.id + '">Start Preparing</button>';
            } else if (k.status === 'preparing') {
                actionBtn = '<button class="btn btn-success btn-sm" data-set-status="ready" data-id="' + k.id + '">Mark Ready</button>';
            } else if (k.status === 'ready') {
                actionBtn = '<button class="btn btn-primary btn-sm" data-set-status="served" data-id="' + k.id + '">Served</button>';
            } else {
                actionBtn = '<span class="muted-text" style="flex:1;text-align:center;">Served</span>';
            }

            return (
                '<article class="kot-card ' + ageClass + '">' +
                    '<div class="kot-card-head">' +
                        '<div>' +
                            '<strong>#' + k.kot_number + ' · ' + escapeHtml(k.table_label) + '</strong>' +
                            (k.is_delta ? '<span class="kot-badge delta">ADD</span>' : '') +
                            '<span class="kot-badge">' + escapeHtml(k.status) + '</span>' +
                        '</div>' +
                        '<span class="kot-timer">' + age + 'm</span>' +
                    '</div>' +
                    '<div class="kot-card-items">' + itemsHtml + '</div>' +
                    (k.order_note ? '<div class="kot-order-note">Order note: ' + escapeHtml(k.order_note) + '</div>' : '') +
                    '<div class="kot-card-actions">' +
                        actionBtn +
                        '<button class="btn btn-outline btn-sm" style="flex:0 0 auto;" data-print-kot="' + k.id + '" title="Reprint KOT"><i class="fas fa-print"></i></button>' +
                    '</div>' +
                '</article>'
            );
        }).join('');

        grid.querySelectorAll('[data-set-status]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                await updateKotStatus(Number(btn.dataset.id), btn.dataset.setStatus);
            });
        });

        grid.querySelectorAll('[data-print-kot]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const kot = kots.find((x) => x.id === Number(btn.dataset.printKot));
                if (!kot) return;
                const itemsHtml = (kot.items || []).map((it) => (
                    '<tr><td><b>' + it.qty + ' x</b> ' + escapeHtml(it.item_name) + (it.item_note ? '<br><i>&nbsp;&nbsp;* ' + escapeHtml(it.item_note) + '</i>' : '') + '</td></tr>'
                )).join('');
                $('#printArea').innerHTML =
                    '<div class="receipt-center"><div class="receipt-title">' + (kot.is_delta ? 'ADD-ON KOT' : 'KOT') + ' #' + kot.kot_number + '</div>' +
                    '<div><b>' + escapeHtml(kot.table_label) + '</b></div>' +
                    '<div>' + escapeHtml((kot.created_at || '').slice(0, 16)) + ' · ' + escapeHtml(kot.order_number || '') + '</div></div>' +
                    '<hr class="receipt-hr"><table class="receipt-table"><tbody>' + itemsHtml + '</tbody></table>' +
                    (kot.order_note ? '<hr class="receipt-hr"><div><b>Note:</b> ' + escapeHtml(kot.order_note) + '</div>' : '') +
                    '<hr class="receipt-hr">';
                setTimeout(() => window.print(), 100);
            });
        });
    }

    async function updateKotStatus(id, status) {
        try {
            const res = await fetch('api/kitchen.php?action=status', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-Token': csrfToken,
                },
                credentials: 'same-origin',
                body: JSON.stringify({ id, status }),
            });
            const json = await res.json();
            if (!json.ok) throw new Error(json.error || 'Update failed');
            await loadKots();
        } catch (err) {
            showToast(err.message, 'error');
        }
    }

    $('#btnToggleMute').addEventListener('click', function() {
        muted = !muted;
        this.innerHTML = muted
            ? '<i class="fas fa-volume-mute"></i> Muted'
            : '<i class="fas fa-volume-up"></i> Sound On';
    });

    $('#btnKdsRefresh').addEventListener('click', loadKots);

    if ($('#btnKdsLogout')) {
        $('#btnKdsLogout').addEventListener('click', async () => {
            try {
                await fetch('api/auth.php?action=logout', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
                    credentials: 'same-origin',
                    body: '{}',
                });
            } catch (e) { /* ignore */ }
            window.location.href = 'index.html';
        });
    }

    (async () => {
        const ok = await fetchCsrf();
        if (!ok) {
            $('#kdsGrid').classList.add('hidden');
            $('#kdsAuthMsg').classList.remove('hidden');
            $('#kdsDot').classList.add('offline');
            $('#kdsSyncLabel').textContent = 'Login required';
            return;
        }
        await loadKots();
        pollTimer = setInterval(loadKots, 5000);
    })();
});
