import { tr } from '../../utils/i18n.js';
import { attachTableExcel } from '../../utils/tableExcel.js';
/**
 * Page 3: Channel — Cross-Media Ad Statistics
 * 4 channel pillars: Kuponku, WABA, Medsos, SMS
 * Channel selector tabs and per-channel metrics.
 */
import { formatPercent, formatNumber, formatIDR, getMonthName } from '../../utils/formatters.js';
import { t } from '../../utils/i18n.js';
import { calcKuponkuChannelKpis, calcKuponkuStatusSummary, getCurrentStatusPeriod, calcWabaChannelKpis, calcMedsosChannelKpis, calcSmsChannelKpis } from '../../services/channelMetrics.js';
import { createDownloadButton, captureElementAsJpg } from '../../utils/reportDownloader.js';
import { Chart, BarController, BarElement, LineController, LineElement, PointElement,
         CategoryScale, LinearScale, Tooltip, Legend, DoughnutController, ArcElement } from 'chart.js';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement,
  CategoryScale, LinearScale, Tooltip, Legend, DoughnutController, ArcElement);

let activeChannel = 'kuponku';
let activeKuponkuTab = 'status';
let currentFilters = {};
let statusPeriod = getCurrentStatusPeriod();
const initialReportMonth = `${statusPeriod.year}-${String(statusPeriod.month).padStart(2, '0')}`;
let reportRange = { start: initialReportMonth, end: initialReportMonth };
let bakRange = { start: initialReportMonth, end: initialReportMonth };
let chartInstances = {};
let currentChannelData = { kuponku: [], waba: [], medsos: [], sms: [] };

function formatMonthRange(range) {
  if (!range?.start || !range?.end) return '—';
  const start = `${getMonthName(Number(range.start.slice(5, 7)))} ${range.start.slice(0, 4)}`;
  const end = `${getMonthName(Number(range.end.slice(5, 7)))} ${range.end.slice(0, 4)}`;
  return start === end ? start : `${start} – ${end}`;
}

function setChannelData(channelData) {
  currentChannelData = {
    allKuponku: channelData?.allKuponku ?? channelData?.kuponkuChannel ?? channelData?.kuponku ?? [],
    kuponku: channelData?.filteredKuponku ?? channelData?.kuponkuChannel ?? channelData?.kuponku ?? [],
    kuponkuUsage: channelData?.kuponkuUsage ?? { total: 0, creditLimit: 0, prepaid: 0, deposit: 0 },
    kuponkuUsageRows: channelData?.kuponkuUsageRows ?? [],
    waba: channelData?.filteredWaba ?? channelData?.waba ?? [],
    medsos: channelData?.filteredMedsos ?? channelData?.medsos ?? [],
    sms: channelData?.filteredSms ?? channelData?.sms ?? [],
  };
}

const CHANNELS = [
  { id: 'kuponku', label: 'Kuponku' },
  { id: 'waba', label: 'WABA' },
  { id: 'medsos', label: 'Medsos' },
  { id: 'sms', label: 'SMS LBA/TGT' },
];

export function getActivePage3Channel() { return activeChannel; }

export function createPage3View(channelData, filters, onFilterChange, onChannelChange) {
  const container = document.createElement('div');
  container.className = 'page-container page-3-container';
  container.id = 'page-3-container';

  setChannelData(channelData);
  currentFilters = filters || {};

  const header = document.createElement('div');
  header.className = 'page-header animate-fade-in-up stagger-1';
  header.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
      <div>
        <h1 style="font-size:var(--text-2xl);font-weight:var(--font-bold);color:var(--color-text);">
          ${t('nav.settlement')}
        </h1>
        <p class="page-description">${tr('Usage dan hasil campaign di setiap kanal.')}</p>
      </div>
    </div>
  `;
  container.appendChild(header);

  // ── Channel Selector Tabs ──────────────────────────────────
  const tabBar = document.createElement('div');
  tabBar.id = 'p3-channel-tabs';
  tabBar.className = 'workspace-tabs';
  tabBar.setAttribute('aria-label', tr("Pilih kanal"));
  CHANNELS.forEach(ch => {
    const btn = document.createElement('button');
    btn.dataset.channel = ch.id;
    btn.textContent = ch.id === 'medsos' ? tr('Media sosial') : ch.label;
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(activeChannel === ch.id));
    btn.addEventListener('click', () => {
      activeChannel = ch.id;
      document.querySelectorAll('#p3-channel-tabs button').forEach(b => {
        b.setAttribute('aria-pressed', String(b.dataset.channel === ch.id));
      });
      renderChannelContent(currentChannelData);
      onChannelChange?.(activeChannel);
    });
    tabBar.appendChild(btn);
  });
  container.appendChild(tabBar);

  const filterSlot = document.createElement('div');
  filterSlot.id = 'p3-filter-slot';
  container.appendChild(filterSlot);

  // ── Download action bar ───────────────────────────
  const downloadBar = document.createElement('div');
  downloadBar.className = 'report-download-bar';

  const btnKpi = createDownloadButton(tr('Unduh Laporan (JPG)'), async () => {
    const contentEl = document.getElementById('p3-channel-content');
    if (!contentEl || !contentEl.firstElementChild) {
      throw new Error(tr("KPI channel tidak ditemukan"));
    }
    const today = new Date().toISOString().slice(0, 10);
    const channelObj = CHANNELS.find(c => c.id === activeChannel);
    const channelLabel = activeChannel === 'medsos' ? tr('Media sosial') : channelObj ? channelObj.label : activeChannel.toUpperCase();

    const yearLabel = currentFilters?.year ? `${currentFilters.year}` : tr("Semua Tahun");
    const monthLabel = currentFilters?.months?.length ? getMonthName(currentFilters.months[0]) : tr("Semua Bulan");
    const periodLabel = currentFilters?.months?.length ? `${monthLabel} ${yearLabel}` : yearLabel;

    const entityLabel = (activeChannel === 'waba' || activeChannel === 'medsos') ? tr("Perusahaan") : 'Brand';
    const entityValue = currentFilters?.brand || `${tr("Semua")} ${entityLabel}`;

    const filterList = [
      { label: ("📡 " + tr("Kanal")), value: channelLabel },
      { label: ("📅 " + tr("Periode")), value: periodLabel },
      { label: `🏷️ ${entityLabel}`, value: entityValue },
    ];

    if (activeChannel === 'kuponku') {
      filterList.push({ label: ("📑 " + tr("Belum Ada Report")), value: formatMonthRange(reportRange) });
      filterList.push({ label: ("📋 " + tr("Rentang BAK")), value: formatMonthRange(bakRange) });
    }

    await captureElementAsJpg(contentEl, `laporan-kpi-channel-${activeChannel}-${today}`, {
      header: {
        title: `Channel Statistics — ${channelLabel}`,
        subtitle: `${tr('Statistik operasional & performa metrik kanal ')}${channelLabel}`,
        filters: filterList,
      },
    });
  });
  downloadBar.appendChild(btnKpi);

  container.appendChild(downloadBar);

  // ── Channel Content Area ──────────────────────────────────
  const contentArea = document.createElement('div');
  contentArea.id = 'p3-channel-content';
  container.appendChild(contentArea);


  // Initial render
  requestAnimationFrame(() => {
    if (container.isConnected) renderChannelContent(currentChannelData);
  });

  return container;
}

// Passthrough for main.js compatibility
export function updatePage3View(channelData, filters) {
  setChannelData(channelData);
  if (filters) currentFilters = filters;
  renderChannelContent(currentChannelData);
}

// ── Channel Renderers ──────────────────────────────────
function renderChannelContent({ kuponku, allKuponku, kuponkuUsage, waba, medsos, sms }) {
  const container = document.getElementById('p3-channel-content');
  if (!container) return;
  container.innerHTML = '';

  // Destroy existing chart instances
  Object.values(chartInstances).forEach(c => { try { c.destroy(); } catch(e) {} });
  chartInstances = {};

  switch (activeChannel) {
    case 'kuponku': renderKuponkuSection(container, kuponku, allKuponku, kuponkuUsage); break;
    case 'waba': renderWabaSection(container, waba); break;
    case 'medsos': renderMedsosSection(container, medsos); break;
    case 'sms': renderSmsSection(container, sms); break;
  }
}

// ── KUPONKU SECTION ──────────────────────────────────
function renderKuponkuSection(container, kuponku, allKuponku, usage) {
  const kpi = calcKuponkuChannelKpis(kuponku);
  const renderCard = ({ id, icon, title, value, sub }) => `
    <div class="kpi-card p3-kuponku-card" id="${id}">
      <div class="kpi-card-header">
        <div class="kpi-card-title">${title}</div>
      </div>
      <div class="kpi-card-value">${value}</div>
      <div class="kpi-card-subtitle">${sub}</div>
    </div>
  `;
  container.innerHTML = `
    <section class="p3-metric-group" aria-labelledby="p3-performance-heading">
      <header class="p3-metric-group-heading">
        <h2 id="p3-performance-heading">${tr('Performa Campaign')}</h2>
        <p>${tr('Hasil penukaran, konversi, dan pengiriman SMS.')}</p>
      </header>
      <div class="p3-metrics-grid p3-performance-grid">
        ${[
        { id: 'p3-kuponku-redeem', icon: '🎟️', title: tr("REDEEM (REPORT SISTEM)"), value: formatNumber(kpi.redeem), sub: tr("Total penukaran berhasil") },
        { id: 'p3-kuponku-conversion', icon: '📈', title: 'CONVERSION RATE', value: formatPercent(kpi.conversionRate, 2), sub: 'Success Redeem / Success Broadcast' },
        { id: 'p3-kuponku-sms', icon: '💬', title: 'BROADCAST SUCCESS', value: formatNumber(kpi.broadcast), sub: 'Total Broadcast SMS' },
        { id: 'p3-kuponku-jumlah-sms', icon: '📩', title: tr("JUMLAH SMS"), value: formatNumber(kpi.sms), sub: 'Total SMS' },
        ].map(renderCard).join('')}
      </div>
    </section>
    <section class="p3-metric-group" aria-labelledby="p3-funds-heading">
      <header class="p3-metric-group-heading">
        <h2 id="p3-funds-heading">${tr('Penggunaan Dana')}</h2>
        <p>${tr('Total penggunaan dan rincian sumber dana.')}</p>
      </header>
      <div class="p3-metrics-grid p3-funds-grid">
        ${[
        { id: 'p3-kuponku-usage-total', icon: '💰', title: 'TOTAL USAGE', value: formatIDR(usage.total), sub: tr("Kredit Limit + Prepaid + Deposit") },
        { id: 'p3-kuponku-usage-credit', icon: '💳', title: tr("USAGE KREDIT LIMIT"), value: formatIDR(usage.creditLimit), sub: 'Revenue DPP · Date Invoice' },
        { id: 'p3-kuponku-usage-prepaid', icon: '📲', title: tr("USAGE PREPAID"), value: formatIDR(usage.prepaid), sub: tr("Budget · Tanggal Usage") },
        { id: 'p3-kuponku-usage-deposit', icon: '🏦', title: tr("USAGE DEPOSIT"), value: formatIDR(usage.deposit), sub: tr("Nominal · Tanggal Usage") },
        ].map(renderCard).join('')}
      </div>
      <div class="p3-funds-bak">
        ${renderCard({ id: 'p3-kuponku-nominal', icon: '💰', title: tr("Nominal BAK"), value: formatIDR(kpi.nominal), sub: tr("Total nominal BAK") })}
      </div>
    </section>
    <div class="workspace-tabs" aria-label="${tr('Detail Kuponku')}">
      <button type="button" id="p3-kuponku-tab-status" aria-controls="p3-status-container">${tr('Belum Ada Report/BAK')}</button>
      <button type="button" id="p3-kuponku-tab-usage" aria-controls="p3-kuponku-usage-container">${tr('Detail Usage')}</button>
    </div>
    <div id="p3-status-container">${renderKuponkuStatusSection(allKuponku)}</div>
    <div id="p3-kuponku-usage-container"></div>
  `;
  container.querySelector('#p3-kuponku-usage-container').appendChild(
    renderUsageTable(currentChannelData.kuponkuUsageRows, 'kuponku', 'amount', true)
  );
  const selectTab = tab => {
    activeKuponkuTab = tab;
    container.querySelector('#p3-status-container').hidden = tab !== 'status';
    container.querySelector('#p3-kuponku-usage-container').hidden = tab !== 'usage';
    for (const id of ['status', 'usage']) {
      container.querySelector(`#p3-kuponku-tab-${id}`).setAttribute('aria-pressed', String(tab === id));
    }
  };
  for (const tab of ['status', 'usage']) {
    container.querySelector(`#p3-kuponku-tab-${tab}`).addEventListener('click', () => selectTab(tab));
  }
  selectTab(activeKuponkuTab);
  bindStatusFilters(container);
}

function bindStatusFilters(root) {
  for (const field of ['start', 'end']) {
    const input = root.querySelector('#p3-report-' + field);
    input.addEventListener('change', () => {
      const start = root.querySelector('#p3-report-start');
      const end = root.querySelector('#p3-report-end');
      start.setCustomValidity('');
      end.setCustomValidity('');
      if (!start.value || !end.value || start.value > end.value) {
        input.setCustomValidity('Pilih rentang bulan lengkap; bulan akhir harus sama atau setelah bulan awal.');
        input.reportValidity();
        return;
      }
      reportRange = { start: start.value, end: end.value };
      root.querySelector('#p3-status-container').innerHTML = renderKuponkuStatusSection(currentChannelData.allKuponku);
      bindStatusFilters(root);
      root.querySelector('#p3-report-' + field).focus();
    });
  }
  for (const field of ['start', 'end']) {
    const input = root.querySelector('#p3-bak-' + field);
    input.addEventListener('change', () => {
      const start = root.querySelector('#p3-bak-start');
      const end = root.querySelector('#p3-bak-end');
      start.setCustomValidity('');
      end.setCustomValidity('');
      if (!start.value || !end.value || start.value > end.value) {
        input.setCustomValidity('Pilih rentang bulan lengkap; bulan akhir harus sama atau setelah bulan awal.');
        input.reportValidity();
        return;
      }
      bakRange = { start: start.value, end: end.value };
      root.querySelector('#p3-status-container').innerHTML = renderKuponkuStatusSection(currentChannelData.allKuponku);
      bindStatusFilters(root);
      root.querySelector('#p3-bak-' + field).focus();
    });
  }
}

// ── WABA SECTION ──────────────────────────────────
function renderKuponkuStatusSection(rows) {
  const summary = calcKuponkuStatusSummary(rows, statusPeriod, reportRange, bakRange);
  const monthLabel = value => `${getMonthName(Number(value.slice(5, 7)))} ${value.slice(0, 4)}`;
  const reportLabel = reportRange.start === reportRange.end ? monthLabel(reportRange.start) : `${monthLabel(reportRange.start)} - ${monthLabel(reportRange.end)}`;
  const bakLabel = bakRange.start === bakRange.end ? monthLabel(bakRange.start) : `${monthLabel(bakRange.start)} - ${monthLabel(bakRange.end)}`;
  return `
    <section class="p3-status-section" aria-label="${tr("Ringkasan status laporan dan BAK")}">
      <div class="p3-status-grid">
        <article class="kpi-card p3-status-card">
          <div class="p3-status-card-heading">
            <h3 class="kpi-card-title">${tr("Belum Ada Report")}</h3>
            <span class="p3-status-period">${reportLabel}</span>
          </div>
          <div class="p3-status-filters" role="group" aria-label="${tr("Rentang bulan Belum Ada Report")}">
            <div class="filter-group"><label class="filter-label" for="p3-report-start">${tr("Dari bulan")}</label>
              <input class="filter-input" type="month" id="p3-report-start" value="${reportRange.start}" required></div>
            <div class="filter-group"><label class="filter-label" for="p3-report-end">${tr("Sampai bulan")}</label>
              <input class="filter-input" type="month" id="p3-report-end" value="${reportRange.end}" required></div>
          </div>
          <div class="kpi-card-value" id="p3-status-none">${formatIDR(summary.belumAdaReport)}</div>
          <p class="kpi-card-subtitle">${tr("Total REPORT SISTEM")}</p>
        </article>
        <article class="kpi-card p3-status-card">
          <div class="p3-status-card-heading">
            <h3 class="kpi-card-title">BAK</h3>
            <span class="p3-status-period">${bakLabel}</span>
          </div>
          <div class="p3-status-filters" role="group" aria-label="${tr("Rentang bulan BAK")}">
            <div class="filter-group"><label class="filter-label" for="p3-bak-start">${tr("Dari bulan")}</label>
              <input class="filter-input" type="month" id="p3-bak-start" value="${bakRange.start}" required></div>
            <div class="filter-group"><label class="filter-label" for="p3-bak-end">${tr("Sampai bulan")}</label>
              <input class="filter-input" type="month" id="p3-bak-end" value="${bakRange.end}" required></div>
          </div>
          <div class="kpi-card-value" id="p3-status-bak">${formatIDR(summary.bak)}</div>
          <p class="kpi-card-subtitle">${tr("Total nominal BAK")}</p>
        </article>
      </div>
      <div class="p3-approval-section" aria-labelledby="p3-approval-title">
        <div class="p3-approval-heading">
          <h3 id="p3-approval-title">${tr('Persetujuan BAK')}</h3>
          <span class="p3-status-period">${tr('Status BAK')} &middot; ${bakLabel}</span>
        </div>
        <dl class="p3-bak-breakdown">
          <div class="kpi-card"><dt class="kpi-card-title">BAK FINANCE</dt><dd class="kpi-card-value" id="p3-bak-finance">${formatIDR(summary.finance)}</dd></div>
          <div class="kpi-card"><dt class="kpi-card-title">BAK CLIENT</dt><dd class="kpi-card-value" id="p3-bak-client">${formatIDR(summary.client)}</dd></div>
          <div class="kpi-card"><dt class="kpi-card-title">BAK PORTAL</dt><dd class="kpi-card-value" id="p3-bak-portal">${formatIDR(summary.portal)}</dd></div>
        </dl>
      </div>
    </section>
  `;
}

function renderWabaSection(container, waba) {
  const kpi = calcWabaChannelKpis(waba);
  container.innerHTML = `
    <div class="p3-metrics-grid">
      ${[
        { icon: '💰', title: 'USAGE', value: formatIDR(kpi.usage), sub: 'Total Price' },
        { icon: '👁', title: 'IMPRESSION', value: formatNumber(kpi.impression), sub: 'Total impression' },
                { icon: '📤', title: tr("TERKIRIM SUKSES"), value: formatNumber(kpi.sent), sub: tr("Terkirim Sistem") },
        { icon: '📋', title: tr("JUMLAH CAMPAIGN"), value: formatNumber(kpi.campaigns), sub: tr("Jumlah baris campaign") },
      ].map(c => `
        <div class="kpi-card">
          <div class="kpi-card-title">${c.title}</div>
          <div class="kpi-card-value">${c.value}</div>
          <div class="kpi-card-subtitle">${c.sub}</div>
        </div>
      `).join('')}
    </div>
  `;
  container.appendChild(renderUsageTable(waba, 'waba', 'total_price'));
}

function renderUsageTable(rows, channel, usageKey, showPaymentMethod = false) {
  const columns = [
    { key: 'invoice', label: tr('FAKTUR') },
    { key: 'nama_perusahaan', label: tr('NAMA PERUSAHAAN') },
    ...(channel !== 'sms' ? [{ key: 'brand', label: 'BRAND' }] : []),
    ...(channel === 'kuponku' ? [{ key: 'provider', label: 'PROVIDER' }] : []),
    ...(showPaymentMethod ? [{ key: 'payment_method', label: tr('METODE PEMBAYARAN') }] : []),
  ];
  const filters = {};
  const section = document.createElement('section');
  section.className = 'p3-usage-detail';
  section.setAttribute('aria-labelledby', `p3-${channel}-usage-title`);
  section.innerHTML = `
    <h2 id="p3-${channel}-usage-title" class="data-table-title">${tr('Detail Usage')}</h2>
    <div class="p3-usage-table-wrap" tabindex="0" role="region" aria-label="${tr('Detail Usage')} ${channel.toUpperCase()}">
      <table class="data-table">
        <thead><tr>${columns.map(col => `<th scope="col">${col.label}</th>`).join('')}<th scope="col">USAGE</th></tr>
          <tr class="p3-usage-filters">${columns.map(col => `<td data-label="${col.label}"><div id="p3-${channel}-filter-${col.key}"></div></td>`).join('')}<td></td></tr>
        </thead>
        <tbody id="p3-${channel}-usage-body"></tbody>
      </table>
    </div>
  `;
  const body = section.querySelector(`#p3-${channel}-usage-body`);
  const normalize = value => String(value ?? '').trim().toLowerCase();
  for (const column of columns) {
    const slot = section.querySelector(`#p3-${channel}-filter-${column.key}`);
    const dropdown = column.key === 'payment_method';
    const input = document.createElement(dropdown ? 'select' : 'input');
    input.className = 'filter-input outstanding-column-filter';
    input.setAttribute('aria-label', `${tr('Filter')} ${column.label}`);
    const options = dropdown ? ['CREDIT LIMIT', 'PREPAID', 'DEPOSIT']
      : [...new Set(rows.map(row => String(row[column.key] || '—')))].sort((a, b) => a.localeCompare(b));
    const list = dropdown ? input : document.createElement('div');
    let matches = [], active = -1;
    const close = () => {
      if (dropdown) return;
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    };
    const select = value => {
      input.value = value;
      filters[column.key] = normalize(value);
      renderRows();
      close();
    };
    const open = () => {
      if (dropdown || !input.getBoundingClientRect) return;
      const rect = input.getBoundingClientRect();
      list.style.left = `${rect.left}px`;
      list.style.top = `${rect.bottom + 4}px`;
      list.style.width = `${rect.width}px`;
      list.style.maxHeight = `${Math.max(60, Math.min(240, window.innerHeight - rect.bottom - 12))}px`;
      list.replaceChildren();
      matches = ['', ...options.filter(value => normalize(value).includes(normalize(input.value)))];
      active = -1;
      input.removeAttribute('aria-activedescendant');
      matches.forEach((value, index) => {
        const option = document.createElement('div');
        option.id = `${list.id}-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.textContent = value || tr('Semua');
        option.addEventListener('pointerdown', event => { event.preventDefault(); select(value); });
        list.appendChild(option);
      });
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    };
    if (dropdown) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = tr('Semua');
      list.appendChild(option);
    } else {
      input.type = 'search';
      input.placeholder = tr('Cari...');
      list.id = `p3-${channel}-options-${column.key}`;
      list.className = 'p3-usage-options';
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', column.label);
      list.hidden = true;
      input.setAttribute('role', 'combobox');
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-controls', list.id);
      input.setAttribute('aria-expanded', 'false');
      input.addEventListener('focus', open);
      input.addEventListener('blur', close);
      input.addEventListener('keydown', event => {
        if (event.key === 'Escape') { close(); return; }
        if (event.key === 'Enter' && active >= 0) {
          event.preventDefault(); select(matches[active]); return;
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        if (list.hidden) open();
        active = (active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
        [...list.children].forEach((item, index) => item.setAttribute('aria-selected', String(index === active)));
        const item = list.children[active];
        if (item) { input.setAttribute('aria-activedescendant', item.id); item.scrollIntoView({ block: 'nearest' }); }
      });
      section.querySelector('.p3-usage-table-wrap')?.addEventListener('scroll', close);
      slot.appendChild(list);
    }
    for (const value of dropdown ? options : []) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      list.appendChild(option);
    }
    input.addEventListener(dropdown ? 'change' : 'input', () => {
      filters[column.key] = normalize(input.value);
      renderRows();
      if (!dropdown) open();
    });
    slot.appendChild(input);
  }
  function renderRows() {
    body.replaceChildren();
    const filtered = rows.filter(row => columns.every(({ key }) => !filters[key]
      || (key === 'payment_method' ? normalize(row[key]) === filters[key]
        : normalize(row[key] || '—').includes(filters[key]))));
  for (const row of filtered) {
    const tr = document.createElement('tr');
    const values = columns.map(({ key }) => row[key] || '—');
    values.push(formatIDR(row[usageKey] || 0));
    for (const [index, value] of values.entries()) {
      const cell = document.createElement('td');
      cell.setAttribute('data-label', columns[index]?.label || 'USAGE');
      cell.textContent = value;
      tr.appendChild(cell);
    }
    body.appendChild(tr);
  }
  if (!filtered.length) {
    const emptyRow = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = columns.length + 1;
    cell.textContent = tr('Tidak ada data');
    emptyRow.appendChild(cell);
    body.appendChild(emptyRow);
  }
  }
  renderRows();
  attachTableExcel(section.querySelector('table'), {
    title: `${tr('Detail Usage')} ${channel.toUpperCase()}`,
    getData: () => ({ title: `${tr('Detail Usage')} ${channel.toUpperCase()}`,
      headers: [...columns.map(col => col.label), 'USAGE'],
      rows: rows.filter(row => columns.every(({ key }) => !filters[key]
        || (key === 'payment_method' ? normalize(row[key]) === filters[key]
          : normalize(row[key] || '—').includes(filters[key]))))
        .map(row => [...columns.map(({ key }) => row[key] || '—'), row[usageKey] || 0]) }),
  });
  return section;
}

function renderMedsosSection(container, medsos) {
  const kpi = calcMedsosChannelKpis(medsos);
  container.innerHTML = `
    <div class="p3-metrics-grid">
      ${[
        { icon: '📋', title: tr("JUMLAH CAMPAIGN"), value: formatNumber(kpi.campaigns), sub: tr("Jumlah baris campaign") },
        { icon: '💰', title: 'USAGE', value: formatIDR(kpi.usage), sub: 'Total Usage' },
      ].map(c => `
        <div class="kpi-card">
          <div class="kpi-card-title">${c.title}</div>
          <div class="kpi-card-value">${c.value}</div>
          <div class="kpi-card-subtitle">${c.sub}</div>
        </div>
      `).join('')}
    </div>
  `;
  container.appendChild(renderUsageTable(medsos, 'medsos', 'total_usage'));
}

function renderSmsSection(container, sms) {
  const kpi = calcSmsChannelKpis(sms);
  container.innerHTML = `
    <div class="p3-metrics-grid">
      ${[
        { icon: '💰', title: 'HPP', value: formatIDR(kpi.hpp), sub: 'Total HPP' },
        { icon: '📊', title: 'USAGE', value: formatIDR(kpi.usage), sub: 'Total' },
        { icon: '📩', title: tr("SMS ORDER"), value: formatNumber(kpi.order), sub: tr("Total pesanan SMS") },
        { icon: '📤', title: tr("SMS KOMERSIL"), value: formatNumber(kpi.komersil), sub: tr("Total SMS komersil") },
      ].map(c => `
        <div class="kpi-card">
          <div class="kpi-card-title">${c.title}</div>
          <div class="kpi-card-value">${c.value}</div>
          <div class="kpi-card-subtitle">${c.sub}</div>
        </div>
      `).join('')}
    </div>
  `;
  container.appendChild(renderUsageTable(sms, 'sms', 'total'));
}
