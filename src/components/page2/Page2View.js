import { tr } from '../../utils/i18n.js';
import { attachTableExcel } from '../../utils/tableExcel.js';
/**
 * Page 2: Campaign Performance — Kuponku Period Comparison
 *
 * Layout:
 *   - Header + date range pair (Periode 1 vs Periode 2)
 *   - Left panel : KPI kartu Periode 1  |  Right panel: KPI kartu Periode 2
 *   - Comparison table : setiap baris = satu tanggal, ditampilkan berdampingan
 */
import { formatNumber, formatPercent, formatDate } from '../../utils/formatters.js';
import { createDownloadButton, captureElementAsJpg } from '../../utils/reportDownloader.js';

let _allKuponku = []; // Complete dataset, independent of global filters.
let _periodsInitialized = false;
const _ranges = { left: { start: '', end: '' }, right: { start: '', end: '' } };

function periodLabel(range) {
  return range.start && range.end
    ? formatDate(range.start) + ' - ' + formatDate(range.end)
    : tr("Pilih tanggal mulai dan selesai");
}

function syncRangeControls(root = document) {
  for (const side of ['left', 'right']) {
    const range = _ranges[side];
    const start = root.querySelector('#p2-start-' + side);
    const end = root.querySelector('#p2-end-' + side);
    if (start) { start.value = range.start; }
    if (end) { end.value = range.end; end.min = range.start; }
  }
}

function filterByPeriod(kuponku, range) {
  if (!range.start || !range.end) return [];
  return kuponku.filter(r => {
    const date = String(r.tanggal || r.start_date || '').slice(0, 10);
    return date >= range.start && date <= range.end;
  });
}

/** Hitung KPI total dari satu set baris kuponku */
function calcKPI(rows) {
  const days = groupByDate(rows);
  return {
    campaigns: days.reduce((s, r) => s + r.campaigns, 0),
    broadcast_success: rows.reduce((s, r) => s + (r.broadcast_success || 0), 0),
    redeem: rows.reduce((s, r) => s + (r.redeem || r.report_sistem || 0), 0),
  };
}

/**
 * Kelompokkan baris per tanggal (tanggal -> ISO string YYYY-MM-DD)
 * Gunakan `tanggal` (field utama). Jika null, fallback ke start_date.
 * Aggregate per tanggal: sum jumlah_sms, broadcast_success, report_sistem
 */
function groupByDate(rows) {
  const map = new Map();
  rows.forEach(r => {
    const key = r.tanggal || r.start_date || null;
    if (!key) return;
    const day = String(key).substring(0, 10); // YYYY-MM-DD
    if (!map.has(day)) {
      map.set(day, { tanggal: day, brands: new Set(), broadcast_success: 0, redeem: 0 });
    }
    const entry = map.get(day);
    if (r.brand) entry.brands.add(r.brand);
    entry.broadcast_success += (r.broadcast_success || 0);
    entry.redeem += (r.redeem || r.report_sistem || 0);
  });
  // Convert Sets to sizes
  map.forEach(entry => {
    entry.campaigns = entry.brands.size;
    delete entry.brands;
  });
  // Sort ascending by date
  return Array.from(map.values()).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
}

// ──────────────────────────────────────────────────────
// Render helpers
// ──────────────────────────────────────────────────────

/** Render independent date ranges for each comparison period. */
function renderKpiPanel(side, kpi) {
  const title = side === 'left' ? tr("Periode 1") : tr("Periode 2");
  return '<div class="p2-kpi-panel p2-kpi-' + side + '">' +
    '<div class="p2-panel-header">' +
      '<span class="p2-month-label p2-panel-title">' + title + '</span>' +
      '<div class="p2-date-field" data-html2canvas-ignore><label class="p2-month-label" for="p2-start-' + side + ("\">" + tr("Tanggal mulai") + "</label>") +
      '<input type="date" id="p2-start-' + side + ("\" class=\"p2-month-select\" aria-label=\"" + tr("Tanggal mulai") + " ") + title + '"></div>' +
      '<div class="p2-date-field" data-html2canvas-ignore><label class="p2-month-label" for="p2-end-' + side + ("\">" + tr("Tanggal selesai") + "</label>") +
      '<input type="date" id="p2-end-' + side + ("\" class=\"p2-month-select\" aria-label=\"" + tr("Tanggal selesai") + " ") + title + '"></div>' +
      '<span class="p2-month-badge">' + periodLabel(_ranges[side]) + '</span>' +
    '</div>' +
    '<div class="p2-kpi-grid" id="p2-kpi-grid-' + side + '">' + renderKpiCards(kpi) + '</div>' +
  '</div>';
}

function renderKpiCards(kpi) {
  const cards = [
    { label: tr('Jumlah Campaign'), value: formatNumber(kpi.campaigns), sub: 'Brand / Merchant' },
    { label: tr('SMS Sukses'), value: formatNumber(kpi.broadcast_success), sub: 'Total Success Broadcast' },
    { label: 'Redeem', value: formatNumber(kpi.redeem), sub: 'Total Success Redeem' },
  ];
  return cards.map(c =>
    '<div class="kpi-card p2-mini-kpi">' +
      '<div class="kpi-card-header">' +
        '<div class="kpi-card-title">' + c.label + '</div></div>' +
      '<div class="kpi-card-value">' + c.value + '</div>' +
      '<div class="kpi-card-subtitle">' + c.sub + '</div>' +
    '</div>'
  ).join('');
}

/** Render tabel perbandingan per tanggal */
function renderComparisonTable(rowsA, rowsB) {
  const daysA = groupByDate(rowsA);
  const daysB = groupByDate(rowsB);

  const labelA = periodLabel(_ranges.left);
  const labelB = periodLabel(_ranges.right);

  // Align by day offset within each period, preserving dates across months/years.
  const dayOffset = (date, start) => Math.round((Date.parse(date) - Date.parse(start)) / 86400000) + 1;
  const domSetA = new Map(daysA.map(d => [dayOffset(d.tanggal, _ranges.left.start), d]));
  const domSetB = new Map(daysB.map(d => [dayOffset(d.tanggal, _ranges.right.start), d]));
  const sortedDoms = [...new Set([...domSetA.keys(), ...domSetB.keys()])].sort((a, b) => a - b);

  if (sortedDoms.length === 0) {
    return '<div class="p2-empty-state">' +
      '<div class="p2-empty-icon">📅</div>' +
      ("<div class=\"p2-empty-text\">" + tr("Pilih rentang tanggal untuk melihat perbandingan aktivitas harian") + "</div>") +
    '</div>';
  }

  const totA = {
    campaigns: daysA.reduce((s, r) => s + r.campaigns, 0),
    broadcast_success: daysA.reduce((s, r) => s + r.broadcast_success, 0),
    redeem: daysA.reduce((s, r) => s + r.redeem, 0),
  };
  const totB = {
    campaigns: daysB.reduce((s, r) => s + r.campaigns, 0),
    broadcast_success: daysB.reduce((s, r) => s + r.broadcast_success, 0),
    redeem: daysB.reduce((s, r) => s + r.redeem, 0),
  };

  // Delta indicator arrow helper comparing B (right) vs A (left)
  function delta(valB, valA) {
    if (valA == null && valB == null) return '<span class="p2-cell-delta p2-delta-neutral">=</span>';
    const numB = valB ?? 0;
    const numA = valA ?? 0;
    if (numB > numA) return '<span class="p2-cell-delta p2-delta-up">▲</span>';
    if (numB < numA) return '<span class="p2-cell-delta p2-delta-down">▼</span>';
    return '<span class="p2-cell-delta p2-delta-neutral">=</span>';
  }

  const bodyRows = sortedDoms.map((dom, idx) => {
    const a = domSetA.get(dom);
    const b = domSetB.get(dom);
    const isOdd = idx % 2 === 1;
    const zebraClass = isOdd ? 'p2-row-zebra' : '';

    // Determine highlight side
    const highlightClass = !a && b ? 'p2-row-only-b'
      : a && !b ? 'p2-row-only-a'
      : !a || !b ? ''
      : a.campaigns > b.campaigns ? 'p2-row-higher-a'
      : a.campaigns < b.campaigns ? 'p2-row-higher-b' : '';

    // Side A cells
    const cellsA = a ? (
      '<td class="p2-cmp-num p2-col-sms-a">' + formatNumber(a.campaigns) + '</td>' +
      '<td class="p2-cmp-num p2-col-bc-a">' + formatNumber(a.broadcast_success) + '</td>' +
      '<td class="p2-cmp-num p2-col-rd-a">' + formatNumber(a.redeem) + '</td>'
    ) : (
      ("<td class=\"p2-cmp-num p2-col-empty\" colspan=\"3\"><span class=\"p2-no-data\">" + tr("Tidak ada data") + "</span></td>")
    );

    const aCamp = a ? a.campaigns : null;
    const aBc = a ? a.broadcast_success : null;
    const aRd = a ? a.redeem : null;

    // Side B cells with inline delta on the left of each value
    const cellsB = b ? (
      '<td class="p2-cmp-num p2-col-sms-b"><span class="p2-val-wrap">' + delta(b.campaigns, aCamp) + '<span>' + formatNumber(b.campaigns) + '</span></span></td>' +
      '<td class="p2-cmp-num p2-col-bc-b"><span class="p2-val-wrap">' + delta(b.broadcast_success, aBc) + '<span>' + formatNumber(b.broadcast_success) + '</span></span></td>' +
      '<td class="p2-cmp-num p2-col-rd-b"><span class="p2-val-wrap">' + delta(b.redeem, aRd) + '<span>' + formatNumber(b.redeem) + '</span></span></td>'
    ) : (
      ("<td class=\"p2-cmp-num p2-col-empty\" colspan=\"3\"><span class=\"p2-no-data\">" + tr("Tidak ada data") + "</span></td>")
    );

    const dayLabel = String(dom).padStart(2, '0');
    const dateStrA = a ? '<div class="p2-date-pill p2-date-a">' + formatDate(a.tanggal) + '</div>' : '';
    const dateStrB = b ? '<div class="p2-date-pill p2-date-b">' + formatDate(b.tanggal) + '</div>' : '';

    return '<tr class="p2-data-row ' + zebraClass + ' ' + highlightClass + '">' +
      '<td class="p2-cmp-day"><span class="p2-day-badge">' + dayLabel + '</span></td>' +
      '<td class="p2-date-cell">' + dateStrA + '</td>' +
      cellsA +
      '<td class="p2-date-cell">' + dateStrB + '</td>' +
      cellsB +
    '</tr>';
  }).join('');

  // Totals row with inline delta on Side B
  const totRow = '<tr class="p2-total-row">' +
    '<td class="p2-cmp-day"><span class="p2-day-badge p2-day-sum">∑</span></td>' +
    '<td class="p2-date-cell"><span class="p2-total-label">TOTAL ' + labelA + '</span></td>' +
    '<td class="p2-cmp-num p2-col-sms-a p2-total-val">' + formatNumber(totA.campaigns) + '</td>' +
    '<td class="p2-cmp-num p2-col-bc-a p2-total-val">' + formatNumber(totA.broadcast_success) + '</td>' +
    '<td class="p2-cmp-num p2-col-rd-a p2-total-val">' + formatNumber(totA.redeem) + '</td>' +
    '<td class="p2-date-cell"><span class="p2-total-label">TOTAL ' + labelB + '</span></td>' +
    '<td class="p2-cmp-num p2-col-sms-b p2-total-val"><span class="p2-val-wrap">' + delta(totB.campaigns, totA.campaigns) + '<span>' + formatNumber(totB.campaigns) + '</span></span></td>' +
    '<td class="p2-cmp-num p2-col-bc-b p2-total-val"><span class="p2-val-wrap">' + delta(totB.broadcast_success, totA.broadcast_success) + '<span>' + formatNumber(totB.broadcast_success) + '</span></span></td>' +
    '<td class="p2-cmp-num p2-col-rd-b p2-total-val"><span class="p2-val-wrap">' + delta(totB.redeem, totA.redeem) + '<span>' + formatNumber(totB.redeem) + '</span></span></td>' +
  '</tr>';

  return '<div class="p2-cmp-table-wrap">' +
    '<table class="p2-cmp-table">' +
      '<thead>' +
        '<tr>' +
          ("<th class=\"p2-th-day\" rowspan=\"2\">" + tr("Hari ke-") + "</th>") +
          ("<th class=\"p2-th-date p2-th-a\" rowspan=\"2\">" + tr("Tanggal") + "</th>") +
          '<th class="p2-th-group p2-th-a" colspan="3">' +
            '<span class="p2-th-group-dot p2-dot-a"></span>' + labelA +
          '</th>' +
          ("<th class=\"p2-th-date p2-th-b\" rowspan=\"2\">" + tr("Tanggal") + "</th>") +
          '<th class="p2-th-group p2-th-b" colspan="3">' +
            '<span class="p2-th-group-dot p2-dot-b"></span>' + labelB +
          '</th>' +
        '</tr>' +
        '<tr>' +
          '<th class="p2-th-sub p2-th-a-sub">Campaign</th>' +
          ("<th class=\"p2-th-sub p2-th-a-sub\">" + tr("SMS Sukses") + "</th>") +
          '<th class="p2-th-sub p2-th-a-sub">Redeem</th>' +
          '<th class="p2-th-sub p2-th-b-sub">Campaign</th>' +
          ("<th class=\"p2-th-sub p2-th-b-sub\">" + tr("SMS Sukses") + "</th>") +
          '<th class="p2-th-sub p2-th-b-sub">Redeem</th>' +
        '</tr>' +
      '</thead>' +
      '<tbody>' + bodyRows + totRow + '</tbody>' +
    '</table>' +
  '</div>';
}

// ──────────────────────────────────────────────────────
// Inline CSS (injected once)
// ──────────────────────────────────────────────────────
function injectPage2Styles() {
  if (document.getElementById('p2-styles')) return;
  const style = document.createElement('style');
  style.id = 'p2-styles';
  style.textContent = `
    /* ── KPI Panels ── */
    .p2-comparison-panels {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      margin-bottom: 24px;
    }
    .p2-kpi-panel {
      background: var(--color-bg-card);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      padding: 20px;
    }
    .p2-kpi-panel.p2-kpi-left  { border-top: 3px solid var(--chart-blue); }
    .p2-kpi-panel.p2-kpi-right { border-top: 3px solid var(--chart-orange); }
    .p2-panel-header {
      display: flex; align-items: center; gap: 10px;
      margin-bottom: 16px; flex-wrap: wrap;
    }
    .p2-panel-title { flex-basis: 100%; }
    .p2-date-field { display: flex; flex: 1 1 160px; min-width: 0; flex-direction: column; gap: 6px; }
    .p2-date-field input { width: 100%; min-width: 0; box-sizing: border-box; }
    .p2-month-label { font-weight: var(--font-semibold); color: var(--color-text); font-size: var(--text-sm); white-space: nowrap; }
    .p2-month-select {
      padding: 5px 10px; border-radius: var(--radius-sm);
      border: 1px solid var(--color-border);
      background: var(--color-bg-input, var(--color-bg));
      color: var(--color-text); font-size: var(--text-sm); cursor: pointer;
    }
    .p2-month-badge { font-size: var(--text-xs); color: var(--color-text-muted); margin-left: auto; }
    .p2-kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .p2-mini-kpi { min-width: 0; padding: 12px 10px !important; overflow-wrap: anywhere; }
    .p2-mini-kpi .kpi-card-header { justify-content: flex-start; gap: 6px; }
    .p2-mini-kpi .kpi-card-icon { width: 24px; height: 24px; font-size: 14px; }
    .p2-mini-kpi .kpi-card-title { font-size: 10px; letter-spacing: 0; }
    .p2-mini-kpi .kpi-card-value { font-size: var(--text-xl) !important; }

    /* ── Section shell ── */
    .p2-cmp-section {
      background: var(--color-bg-card);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg);
      overflow: hidden;
    }
    .p2-cmp-section-header {
      padding: 16px 20px; border-bottom: 1px solid var(--color-border);
      display: flex; align-items: center; gap: 10px;
    }
    .p2-cmp-section-title { font-weight: var(--font-semibold); color: var(--color-text); font-size: var(--text-base); }

    /* ── Empty state ── */
    .p2-empty-state {
      display: flex; flex-direction: column; align-items: center;
      justify-content: center; padding: 56px 24px; gap: 12px;
    }
    .p2-empty-icon { font-size: 40px; opacity: .5; }
    .p2-empty-text { color: var(--color-text-muted); font-size: var(--text-sm); }

    /* ── Table wrapper ── */
    .p2-cmp-table-wrap { overflow-x: auto; max-height: 600px; overflow-y: auto; }
    .p2-cmp-table {
      width: 100%; border-collapse: collapse;
      font-size: var(--text-sm);
    }

    /* ── Sticky header ── */
    .p2-cmp-table thead {
      position: sticky; top: 0; z-index: 2;
      background: var(--color-bg-card);
    }
    .p2-cmp-table thead th {
      padding: 10px 12px;
      border-bottom: 2px solid var(--color-border);
      white-space: nowrap;
    }
    .p2-cmp-table tbody td {
      padding: 9px 12px;
      border-bottom: 1px solid var(--color-border);
      vertical-align: middle;
    }

    /* ── Header groups ── */
    .p2-th-group {
      text-align: center; font-weight: var(--font-bold); font-size: var(--text-xs);
      letter-spacing: .04em; text-transform: uppercase; padding: 8px 12px;
    }
    .p2-th-group-dot {
      display: inline-block; width: 8px; height: 8px;
      border-radius: 50%; margin-right: 6px; vertical-align: middle;
    }
    .p2-dot-a { background: #6366f1; }
    .p2-dot-b { background: #f59e0b; }
    .p2-th-a { background: var(--color-surface); color: var(--color-text-muted); }
    .p2-th-b { background: var(--color-surface); color: var(--color-text-muted); }
    .p2-th-a-sub { background: var(--color-surface); color: var(--color-text-muted); font-size: var(--text-xs); font-weight: var(--font-semibold); text-align: right; border-left: 2px solid var(--chart-blue); }
    .p2-th-b-sub { background: var(--color-surface); color: var(--color-text-muted); font-size: var(--text-xs); font-weight: var(--font-semibold); text-align: right; border-left: 2px solid var(--chart-orange); }
    .p2-th-day {
      text-align: center; width: 48px; font-size: var(--text-xs);
      font-weight: var(--font-bold); color: var(--color-text-muted);
      background: var(--color-bg);
    }
    .p2-th-date {
      font-size: var(--text-xs); font-weight: var(--font-semibold);
      color: var(--color-text-muted); background: var(--color-bg);
      white-space: nowrap;
    }
    .p2-th-delta {
      text-align: center; width: 32px; font-size: var(--text-xs);
      color: var(--color-text-muted); background: var(--color-bg);
    }

    /* ── Day badge ── */
    .p2-day-badge {
      display: inline-flex; align-items: center; justify-content: center;
      width: 28px; height: 28px; border-radius: 50%;
      background: var(--color-bg); border: 1px solid var(--color-border);
      font-size: var(--text-xs); font-weight: var(--font-bold);
      color: var(--color-text-muted);
    }
    .p2-day-sum { background: var(--color-primary); color: #fff; border-color: transparent; }
    .p2-cmp-day { text-align: center; width: 48px; }

    /* ── Date pill ── */
    .p2-date-cell { white-space: nowrap; }
    .p2-date-pill {
      display: inline-block; padding: 2px 8px; border-radius: 99px;
      font-size: 11px; font-weight: var(--font-medium);
      background: var(--color-surface); color: var(--color-text-muted);
    }
    .p2-date-a { border-left: 2px solid var(--chart-blue); }
    .p2-date-b { border-left: 2px solid var(--chart-orange); }

    /* ── Numeric cells & Inline Delta ── */
    .p2-cmp-num { text-align: right; font-variant-numeric: tabular-nums; }
    .p2-val-wrap {
      display: inline-flex;
      align-items: center;
      justify-content: flex-end;
      gap: 6px;
    }
    .p2-cell-delta {
      font-size: 10px;
      font-weight: var(--font-bold);
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      user-select: none;
    }
    .p2-delta-up { color: #4ade80; }
    .p2-delta-down { color: #f87171; }
    .p2-delta-neutral { color: var(--color-text-muted); opacity: .6; }
    .p2-col-sms-a   { color: var(--color-text); }
    .p2-col-bc-a    { color: var(--color-text); }
    .p2-col-rd-a    { color: var(--color-text); }
    .p2-col-sms-b   { color: var(--color-text); }
    .p2-col-bc-b    { color: var(--color-text); }
    .p2-col-rd-b    { color: var(--color-text); }
    .p2-col-empty   { text-align: center; }
    .p2-no-data     { color: var(--color-text-muted); opacity: .5; font-size: var(--text-xs); font-style: italic; }

    /* ── Row states ── */
    .p2-data-row:hover td { background: rgba(255,255,255,0.025) !important; }
    .p2-row-zebra td { background: rgba(255,255,255,0.012); }
    .p2-row-higher-a td { background: rgba(99,102,241,0.06) !important; }
    .p2-row-higher-b td { background: rgba(245,158,11,0.06) !important; }
    .p2-row-only-a td { opacity: .7; }
    .p2-row-only-b td { opacity: .7; }

    /* ── Totals row ── */
    .p2-total-row td {
      font-weight: var(--font-bold);
      background: var(--color-bg) !important;
      border-top: 2px solid var(--color-border);
      border-bottom: none;
    }
    .p2-total-val { font-size: var(--text-base) !important; font-weight: var(--font-bold); }
    .p2-total-label {
      font-size: var(--text-xs); font-weight: var(--font-semibold);
      color: var(--color-text-muted); text-transform: uppercase; letter-spacing: .04em;
      white-space: nowrap;
    }
    .p2-col-sms-a.p2-total-val { color: var(--chart-blue); }
    .p2-col-sms-b.p2-total-val { color: var(--chart-orange); }

    @media (max-width: 900px) {
      .p2-comparison-panels { grid-template-columns: 1fr; }
    }
  `;
  document.head.appendChild(style);
}

// ──────────────────────────────────────────────────────
// Main re-render for the comparison section
// ──────────────────────────────────────────────────────
function refreshComparisonUI(root = document) {
  syncRangeControls(root);
  const rowsA = filterByPeriod(_allKuponku, _ranges.left);
  const rowsB = filterByPeriod(_allKuponku, _ranges.right);
  const kpiA = calcKPI(rowsA);
  const kpiB = calcKPI(rowsB);

  const gridA = root.querySelector('#p2-kpi-grid-left');
  const gridB = root.querySelector('#p2-kpi-grid-right');
  if (gridA) {
    const drA = kpiA.jumlah_sms > 0 ? formatPercent((kpiA.broadcast_success / kpiA.jumlah_sms) * 100) : '—';
    const rrA = kpiA.broadcast_success > 0 ? formatPercent((kpiA.redeem / kpiA.broadcast_success) * 100) : '—';
    gridA.innerHTML = renderKpiCards(kpiA, drA, rrA);
  }
  if (gridB) {
    const drB = kpiB.jumlah_sms > 0 ? formatPercent((kpiB.broadcast_success / kpiB.jumlah_sms) * 100) : '—';
    const rrB = kpiB.broadcast_success > 0 ? formatPercent((kpiB.redeem / kpiB.broadcast_success) * 100) : '—';
    gridB.innerHTML = renderKpiCards(kpiB, drB, rrB);
  }

  const badgeA = root.querySelector('.p2-kpi-left .p2-month-badge');
  const badgeB = root.querySelector('.p2-kpi-right .p2-month-badge');
  if (badgeA) badgeA.textContent = periodLabel(_ranges.left);
  if (badgeB) badgeB.textContent = periodLabel(_ranges.right);

  const tableContainer = root.querySelector('#p2-cmp-table-container');
  if (tableContainer) {
    tableContainer.innerHTML = renderComparisonTable(rowsA, rowsB);
    const table = tableContainer.querySelector('table');
    if (table) attachTableExcel(table, { title: tr('Tabel perbandingan harian') });
  }

  const tableTitle = root.querySelector('#p2-cmp-title');
  if (tableTitle) {
    tableTitle.textContent = tr("Tabel perbandingan harian");
  }
}

// ──────────────────────────────────────────────────────
// Capture seluruh tabel (tanpa batasan scroll/overflow) sebagai JPG
// ──────────────────────────────────────────────────────
async function captureFullTableAsJpg(tableEl, filename) {
  const doc = tableEl.ownerDocument;
  const view = doc.defaultView;
  await doc.fonts?.ready;

  // Buat kontainer sementara di luar layar yang tidak di-clip
  const wrapper = doc.createElement('div');
  wrapper.style.cssText = [
    'position:fixed',
    'top:0',
    'left:0',
    'z-index:-9999',
    'pointer-events:none',
    'overflow:visible',
    'padding:24px',
    'background:' + (view.getComputedStyle(doc.documentElement).getPropertyValue('--color-bg').trim() || '#ffffff'),
    'width:max-content',
    'max-width:none',
  ].join(';');

  // Clone tabel & tempel ke wrapper
  const clone = tableEl.cloneNode(true);
  clone.style.cssText = 'width:max-content;max-width:none;';
  wrapper.appendChild(clone);
  doc.body.appendChild(wrapper);

  try {
    await captureElementAsJpg(wrapper, filename, { scale: 2, quality: 0.95 });
  } finally {
    wrapper.remove();
  }
}

// ──────────────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────────────

export function createPage2View(channelData) {
  injectPage2Styles();

  _allKuponku = channelData.kuponku || [];

  if (!_periodsInitialized) {
    const months = [...new Set(_allKuponku.map(r => String(r.tanggal || r.start_date || '').slice(0, 7))
      .filter(value => /^\d{4}-\d{2}$/.test(value)))].sort();
    const fullMonth = month => {
      if (!month) return { start: '', end: '' };
      const [year, number] = month.split('-').map(Number);
      const lastDay = new Date(year, number, 0).getDate();
      return { start: month + '-01', end: month + '-' + lastDay };
    };
    _ranges.left = fullMonth(months.at(-2) || months.at(-1));
    _ranges.right = fullMonth(months.at(-1));
    _periodsInitialized = true;
  }
  const container = document.createElement('div');
  container.className = 'page-container page-2-container';
  container.id = 'page-2-container';

  // Header
  const header = document.createElement('div');
  header.className = 'page-header';
  header.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">' +
      '<div>' +
        '<h1 style="font-size:var(--text-2xl);font-weight:var(--font-bold);color:var(--color-text);">' +
          tr('Kampanye') +
        '</h1>' +
        '<p style="color:var(--color-text-muted);font-size:var(--text-sm);margin-top:2px;">' +
          tr("Bandingkan campaign, SMS sukses, dan redeem Kuponku antarperiode.") +
        '</p>' +
      '</div>' +
    '</div>';
  container.appendChild(header);

  // Comparison Panels
  const panelsRow = document.createElement('div');
  panelsRow.className = 'p2-comparison-panels';
  panelsRow.innerHTML =
    renderKpiPanel('left', calcKPI([])) +
    renderKpiPanel('right', calcKPI([]));
  const downloadBar = document.createElement('div');
  downloadBar.className = 'report-download-bar';
  downloadBar.appendChild(createDownloadButton(tr('Unduh Laporan (JPG)'), async () => {
    for (const side of ['left', 'right']) {
      const { start, end } = _ranges[side];
      const endInput = container.querySelector('#p2-end-' + side);
      if (!start || !end || start > end || !endInput.checkValidity()) {
        throw new Error(tr("Pilih tanggal mulai dan selesai yang valid untuk kedua periode."));
      }
    }
    const filename = `laporan-kpi-kuponku-${_ranges.left.start}_${_ranges.left.end}-vs-${_ranges.right.start}_${_ranges.right.end}`;
    const periodLeft = `${formatDate(_ranges.left.start)} ${tr('s/d')} ${formatDate(_ranges.left.end)}`;
    const periodRight = `${formatDate(_ranges.right.start)} ${tr('s/d')} ${formatDate(_ranges.right.end)}`;

    await captureElementAsJpg(panelsRow, filename, {
      header: {
        title: tr("Campaign Performance — Perbandingan Kuponku"),
        subtitle: tr("Analitik efektivitas kampanye voucher & perbandingan performa antar periode"),
        filters: [
          { label: "📅 " + tr("Periode 1 (Kiri)"), value: periodLeft },
          { label: "📅 " + tr("Periode 2 (Kanan)"), value: periodRight },
        ],
      },
    });
  }));
  container.appendChild(downloadBar);
  container.appendChild(panelsRow);

  // Daily Comparison Table
  const tableSection = document.createElement('div');
  tableSection.className = 'p2-cmp-section';
  tableSection.id = 'p2-cmp-section';
  tableSection.innerHTML =
    '<div class="p2-cmp-section-header" style="display:flex;align-items:center;gap:12px;">' +
      ("<span class=\"p2-cmp-section-title\" id=\"p2-cmp-title\">" + tr("Tabel perbandingan harian") + "</span>") +
      '<div id="p2-table-download-slot" style="margin-left:auto;"></div>' +
    '</div>' +
    '<div id="p2-cmp-table-container"></div>';

  // Tombol download tabel — seluruh baris & kolom sebagai JPG
  const btnDownloadTable = createDownloadButton(tr("Unduh Tabel (JPG)"), async () => {
    const tableEl = container.querySelector('#p2-cmp-table-container .p2-cmp-table');
    if (!tableEl) throw new Error(tr("Tabel perbandingan belum tersedia. Pilih periode terlebih dahulu."));
    const labelA = _ranges.left.start && _ranges.left.end
      ? `${_ranges.left.start}_${_ranges.left.end}` : 'periode1';
    const labelB = _ranges.right.start && _ranges.right.end
      ? `${_ranges.right.start}_${_ranges.right.end}` : 'periode2';
    const filename = `tabel-perbandingan-harian-${labelA}-vs-${labelB}`;
    await captureFullTableAsJpg(tableEl, filename);
  });

  container.appendChild(tableSection);

  tableSection.querySelector('#p2-table-download-slot').appendChild(btnDownloadTable);



  // Period selector event listeners
  container.addEventListener('change', (e) => {
    for (const side of ['left', 'right']) {
      if (e.target.id === 'p2-start-' + side || e.target.id === 'p2-end-' + side) {
        const key = e.target.id === 'p2-start-' + side ? 'start' : 'end';
        const range = _ranges[side];
        const value = e.target.value;
        if (key === 'end' && value && range.start && value < range.start) {
          e.target.setCustomValidity(tr("Tanggal selesai harus sama atau setelah tanggal mulai."));
          e.target.reportValidity();
          return;
        }
        e.target.setCustomValidity('');
        range[key] = value;
        if (key === 'start' && value && range.end && range.end < value) range.end = value;
        container.querySelector('#p2-end-' + side).setCustomValidity('');
        refreshComparisonUI(container);
        return;
      }
    }
  });

  // Render once into the detached page before insertion.
  refreshComparisonUI(container);

  return container;
}

export function updatePage2View(channelData) {
  _allKuponku = channelData.kuponku || [];
  refreshComparisonUI();
}
