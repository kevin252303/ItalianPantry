// The Italian Pantry POS - Reports & Analytics Hub (40 Reports across 11 Categories)

document.addEventListener('DOMContentLoaded', function() {
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    let activeReportSlug = 'daily_sales';

    const CATALOG = [
        {
            title: 'Sales & Revenue Reports',
            icon: 'fas fa-dollar-sign',
            tint: 'rt-green',
            items: [
                { slug: 'daily_sales', label: 'Daily Sales Report', icon: 'fas fa-chart-bar', badge: 'Popular', badgeCls: 'popular', preset: 'today' },
                { slug: 'weekly_sales', label: 'Weekly Sales Report', icon: 'fas fa-chart-bar', preset: 'week' },
                { slug: 'monthly_sales', label: 'Monthly Sales Report', icon: 'fas fa-chart-line', preset: 'month' },
                { slug: 'date_range', label: 'Date Range Report', icon: 'fas fa-calendar-alt', preset: 'month' },
                { slug: 'item_sales', label: 'Item-wise Sales', icon: 'fas fa-bullseye', badge: 'New', badgeCls: 'new', preset: 'month' },
                { slug: 'category_sales', label: 'Category-wise Sales', icon: 'fas fa-utensils', badge: 'New', badgeCls: 'new', preset: 'month' },
            ],
        },
        {
            title: 'Payment & Order Analysis',
            icon: 'far fa-credit-card',
            tint: 'rt-sky',
            items: [
                { slug: 'payment_breakdown', label: 'Payment Breakdown', icon: 'far fa-credit-card', preset: 'today' },
                { slug: 'order_types', label: 'Order Types Distribution', icon: 'fas fa-bullseye', preset: 'month' },
                { slug: 'order_details', label: 'Order Details', icon: 'far fa-list-alt', preset: 'today' },
            ],
        },
        {
            title: 'Financial & Audit Reports',
            icon: 'fas fa-chart-bar',
            tint: 'rt-violet',
            items: [
                { slug: 'z_report', label: 'Cashier Closing (Z-Report)', icon: 'fas fa-dollar-sign', badge: 'Critical', badgeCls: 'critical', preset: 'today' },
                { slug: 'discount_report', label: 'Discount Report', icon: 'fas fa-chart-line', badge: 'New', badgeCls: 'new', preset: 'month' },
                { slug: 'void_report', label: 'Void Bill Report', icon: 'fas fa-exclamation-circle', badge: 'New', badgeCls: 'new', preset: 'month' },
            ],
        },
        {
            title: 'Tax & Compliance',
            icon: 'fas fa-landmark',
            tint: 'rt-green',
            items: [
                { slug: 'tax_report', label: 'Tax Report', icon: 'fas fa-rupee-sign', badge: 'New', badgeCls: 'new', preset: 'month' },
            ],
        },
        {
            title: 'Kitchen & Operations',
            icon: 'fas fa-utensils',
            tint: 'rt-blush',
            items: [
                { slug: 'kot_report', label: 'KOT Report', icon: 'fas fa-fire', badge: 'New', badgeCls: 'new', preset: 'today' },
                { slug: 'cancelled_kot', label: 'Cancelled KOT Report', icon: 'fas fa-ban', badge: 'New', badgeCls: 'new', preset: 'month' },
            ],
        },
        {
            title: 'Stock & Inventory Reports',
            icon: 'fas fa-cube',
            tint: 'rt-rose',
            items: [
                { slug: 'stock_value', label: 'Stock Value Report', icon: 'far fa-gem', badge: 'New', badgeCls: 'new', preset: 'today' },
                { slug: 'low_stock', label: 'Low Stock Alerts', icon: 'fas fa-exclamation-triangle', badge: 'Critical', badgeCls: 'critical', preset: 'today' },
                { slug: 'grn_history', label: 'GRN History', icon: 'fas fa-arrow-down', preset: 'month' },
                { slug: 'stock_adjustments', label: 'Stock Adjustments', icon: 'fas fa-bolt', preset: 'month' },
            ],
        },
        {
            title: 'Cost of Goods Sold (COGS)',
            icon: 'fas fa-dollar-sign',
            tint: 'rt-amber',
            items: [
                { slug: 'theoretical_cogs', label: 'Theoretical COGS', icon: 'fas fa-chart-bar', badge: 'Finance', badgeCls: 'finance', preset: 'month' },
                { slug: 'actual_cogs', label: 'Actual COGS', icon: 'fas fa-chart-line', preset: 'month' },
                { slug: 'cogs_variance', label: 'Variance Analysis', icon: 'fas fa-wave-square', preset: 'month' },
            ],
        },
        {
            title: 'Operational & Staff Reports',
            icon: 'fas fa-users',
            tint: 'rt-blush',
            items: [
                { slug: 'staff_performance', label: 'Staff Performance', icon: 'fas fa-users', preset: 'month' },
                { slug: 'hourly_distribution', label: 'Hourly Distribution', icon: 'far fa-clock', preset: 'today' },
                { slug: 'item_modifications', label: 'Item Modifications', icon: 'far fa-edit', preset: 'month' },
                { slug: 'inventory_consumption', label: 'Inventory Consumption', icon: 'fas fa-box-open', badge: 'New', badgeCls: 'new', preset: 'month' },
            ],
        },
        {
            title: 'Customer & Loyalty Reports',
            icon: 'fas fa-users',
            tint: 'rt-sky',
            items: [
                { slug: 'due_payments', label: 'Due Payments Report', icon: 'far fa-credit-card', badge: 'Urgent', badgeCls: 'urgent', preset: 'today' },
                { slug: 'complimentary_orders', label: 'Complimentary Orders', icon: 'fas fa-gift', preset: 'month' },
                { slug: 'customer_crm', label: 'Customer CRM', icon: 'fas fa-user-friends', badge: 'New', badgeCls: 'new', preset: 'month' },
            ],
        },
        {
            title: 'GST Compliance & Tax',
            icon: 'fas fa-building',
            tint: 'rt-peach',
            items: [
                { slug: 'gstr1', label: 'GSTR-1 Report', icon: 'fas fa-file-alt', badge: 'Compliance', badgeCls: 'compliance', preset: 'month' },
                { slug: 'gst_rate_sales', label: 'GST Rate-wise Sales', icon: 'fas fa-chart-bar', badge: 'Critical', badgeCls: 'critical', preset: 'month' },
                { slug: 'daily_sales_summary', label: 'Daily Sales Summary', icon: 'fas fa-chart-bar', preset: 'today' },
                { slug: 'monthly_sales_summary', label: 'Monthly Sales Summary', icon: 'fas fa-chart-line', preset: 'month' },
                { slug: 'tax_breakdown', label: 'Tax Breakdown (CGST/SGST/IGST)', icon: 'fas fa-dollar-sign', badge: 'Finance', badgeCls: 'finance', preset: 'month' },
                { slug: 'taxable_vs_exempt', label: 'Taxable vs Exempt Sales', icon: 'far fa-check-circle', preset: 'month' },
            ],
        },
        {
            title: 'Accounting & Receivables',
            icon: 'fas fa-clipboard-list',
            tint: 'rt-cyan',
            items: [
                { slug: 'payment_mode', label: 'Payment Mode-wise Report', icon: 'far fa-credit-card', preset: 'month' },
                { slug: 'customer_ledger', label: 'Customer Ledger', icon: 'fas fa-users', badge: 'Finance', badgeCls: 'finance', preset: 'month' },
                { slug: 'sales_register', label: 'Sales Register', icon: 'far fa-file-alt', badge: 'Critical', badgeCls: 'critical', preset: 'month' },
                { slug: 'receipt_register', label: 'Receipt Register', icon: 'fas fa-receipt', preset: 'month' },
                { slug: 'profit_loss', label: 'Profit & Loss Summary', icon: 'fas fa-chart-bar', badge: 'Finance', badgeCls: 'finance', preset: 'month' },
            ],
        },
    ];

    function esc(s) {
        const d = document.createElement('div');
        d.textContent = s == null ? '' : String(s);
        return d.innerHTML;
    }

    function fmtDate(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    function applyPreset(preset) {
        const now = new Date();
        let from = new Date(now);
        const to = new Date(now);
        if (preset === 'week') from.setDate(now.getDate() - 6);
        else if (preset === 'month') from = new Date(now.getFullYear(), now.getMonth(), 1);
        $('#reportFrom').value = fmtDate(from);
        $('#reportTo').value = fmtDate(to);
    }

    function renderHub() {
        const mount = $('#repCategoriesMount');
        if (!mount) return;
        let html = CATALOG.map((cat) => (
            '<div class="rep-cat-section">' +
                '<div class="rep-cat-title"><i class="' + cat.icon + '"></i> ' + esc(cat.title) + '</div>' +
                '<div class="rep-cards-grid">' +
                    cat.items.map((it) => (
                        '<button type="button" class="rep-card ' + cat.tint + '" data-open-report="' + it.slug + '" data-preset="' + (it.preset || 'today') + '">' +
                            '<div class="rep-card-top">' +
                                '<i class="' + it.icon + '"></i>' +
                                (it.badge ? '<span class="rep-badge ' + it.badgeCls + '">' + esc(it.badge) + '</span>' : '') +
                            '</div>' +
                            '<div class="rep-card-title">' + esc(it.label) + '</div>' +
                        '</button>'
                    )).join('') +
                '</div>' +
            '</div>'
        )).join('');

        html +=
            '<div class="rep-cat-section">' +
                '<div class="rep-cat-title"><i class="fas fa-bolt"></i> Quick Access</div>' +
                '<div class="rep-quick-grid">' +
                    '<button type="button" class="rep-quick-btn rt-sky" data-open-report="daily_sales" data-preset="today"><i class="fas fa-chart-bar"></i>Today\'s Sales</button>' +
                    '<button type="button" class="rep-quick-btn rt-green" data-open-report="payment_breakdown" data-preset="today"><i class="far fa-credit-card"></i>Payments</button>' +
                    '<button type="button" class="rep-quick-btn rt-amber" data-open-report="low_stock" data-preset="today"><i class="fas fa-exclamation-triangle"></i>Stock Alerts</button>' +
                    '<button type="button" class="rep-quick-btn rt-violet" data-open-report="staff_performance" data-preset="month"><i class="fas fa-users"></i>Staff Stats</button>' +
                '</div>' +
            '</div>';

        mount.innerHTML = html;
        mount.querySelectorAll('[data-open-report]').forEach((btn) => {
            btn.addEventListener('click', () => openReport(btn.dataset.openReport, btn.dataset.preset));
        });
    }

    async function openReport(slug, preset = null) {
        activeReportSlug = slug;
        if (preset) applyPreset(preset);
        else if (!$('#reportFrom').value) applyPreset('today');

        $('#repHubView').classList.add('hidden');
        $('#repViewer').classList.remove('hidden');
        $$('.rep-nav-item').forEach((b) => b.classList.toggle('active', b.dataset.repOpen === slug));
        await runActiveReport();
    }

    async function runActiveReport() {
        const from = $('#reportFrom').value || fmtDate(new Date());
        const to = $('#reportTo').value || from;
        $('#repTitle').textContent = 'Loading report...';
        $('#repTableBody').innerHTML = '';
        try {
            const res = await fetch('api/analytics.php?report=' + encodeURIComponent(activeReportSlug) + '&from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to), { credentials: 'same-origin' });
            const json = await res.json();
            if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to load report');
            const d = json.data;
            $('#repTitle').textContent = d.title;
            $('#repDesc').textContent = d.description + ' (' + d.from + ' to ' + d.to + ')';
            $('#repKpis').innerHTML = (d.kpis || []).map((k) => (
                '<div class="mgr-kpi-box"><span>' + esc(k.label) + '</span><strong>' + esc(k.value) + '</strong></div>'
            )).join('');
            $('#repTableHead').innerHTML = '<tr>' + (d.columns || []).map((c) => '<th>' + esc(c) + '</th>').join('') + '</tr>';
            $('#repTableBody').innerHTML = (d.rows && d.rows.length)
                ? d.rows.map((r) => '<tr>' + r.map((cell) => '<td>' + esc(cell) + '</td>').join('') + '</tr>').join('')
                : '<tr><td colspan="' + (d.columns.length || 1) + '" class="dash-empty">No records found for this date range.</td></tr>';
        } catch (err) {
            $('#repTitle').textContent = 'Error';
            $('#repDesc').textContent = err.message;
        }
    }

    function showHub() {
        $('#repViewer').classList.add('hidden');
        $('#repHubView').classList.remove('hidden');
        $$('.rep-nav-item').forEach((b) => b.classList.toggle('active', b.dataset.repCat === 'all'));
    }

    // Sidebar clicks
    $$('.rep-nav-item[data-rep-cat="all"]').forEach((b) => b.addEventListener('click', showHub));
    $$('.rep-nav-item[data-rep-open]').forEach((b) => b.addEventListener('click', () => openReport(b.dataset.repOpen, 'month')));
    $('#btnRepBack').addEventListener('click', showHub);
    $('#btnRunReport').addEventListener('click', runActiveReport);
    $$('.rep-preset').forEach((b) => b.addEventListener('click', () => { applyPreset(b.dataset.preset); runActiveReport(); }));

    $('#btnExportCsv').addEventListener('click', () => {
        const from = $('#reportFrom').value || fmtDate(new Date());
        const to = $('#reportTo').value || from;
        window.location.href = 'api/analytics.php?format=csv&report=' + encodeURIComponent(activeReportSlug) + '&from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to);
    });

    $('#btnPrintReport').addEventListener('click', () => {
        const title = $('#repTitle').textContent;
        const desc = $('#repDesc').textContent;
        const tableHtml = $('#repTable').outerHTML;
        $('#printArea').innerHTML =
            '<div style="padding:8mm;font-family:Arial,sans-serif;color:#000;">' +
                '<h2 style="margin:0 0 4px;">' + esc(title) + '</h2>' +
                '<p style="margin:0 0 10px;font-size:11px;color:#444;">' + esc(desc) + '</p>' +
                tableHtml +
            '</div>';
        document.body.classList.add('print-qr-sheet');
        setTimeout(() => {
            window.print();
            setTimeout(() => document.body.classList.remove('print-qr-sheet'), 400);
        }, 120);
    });

    renderHub();
});
