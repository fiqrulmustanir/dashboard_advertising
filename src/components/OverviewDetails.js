import { Chart, BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend } from 'chart.js';
import { computeOverviewDetails, selectDetailRows, aggregateOverviewDetails, sumRows } from '../services/overviewDetails.js';
import { formatIDR, formatDate, formatCompact, formatPercent, getMonthName } from '../utils/formatters.js';
import { tr } from '../utils/i18n.js';
import { icon } from '../utils/icons.js';
import { dashboardHref } from '../services/dashboardRoute.js';
import './overviewDetails.css';
import { attachTableExcel } from '../utils/tableExcel.js';

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const titles = { 'revenue-usage': 'Revenue Usage', 'revenue-invoice': 'Revenue Invoice', hpp: 'HPP', gop: 'GOP' };
const usageColumns = [
  ['period', 'Periode', 'period'], ['channel', 'Channel'], ['brand', 'Brand'], ['merchant', 'Merchant/Perusahaan'],
  ['invoice', 'Invoice'], ['sales', 'Sales'], ['payment_method', 'Metode Pembayaran'], ['amount', 'Nominal Usage', 'money'],
];
const invoiceColumns = [
  ['date_invoice', 'Tanggal Invoice', 'date'], ['invoice', 'No. Invoice'], ['nama_merchant', 'Merchant'],
  ['brand', 'Brand'], ['sales', 'Sales'], ['sub_produk', 'Subproduk'], ['revenue_dpp', 'Revenue DPP', 'money'],
  ['status_payment', 'Status Pembayaran'],
];
const hppColumns = [['tahun', 'Tahun'], ['bulan', 'Bulan'], ['sub_product', 'Subproduk'], ['hpp', 'Nominal HPP', 'money']];
let active = null;

function periodLabel(key) {
  if (!key || key === 'unknown') return tr('Periode tidak tersedia');
  const [year, month] = key.split('-');
  return month ? `${getMonthName(Number(month))} ${year}` : year;
}

function cell(value, type) {
  if (type === 'money') return formatIDR(value);
  if (type === 'period') return periodLabel(value);
  if (value === '' || value == null) return '—';
  return type === 'date' ? formatDate(value) : String(value);
}

/** Each table owns its pagination/search state; all rows remain available. */
function createTable(title, rows, columns, amountKey) {
  const section = document.createElement('section');
  section.className = 'overview-detail-table';
  section.innerHTML = `<div class="overview-detail-table-heading"><h3>${escape(title)}</h3>
    <label>${tr('Cari dalam tabel')}<input type="search" placeholder="${tr('Cari...')}"></label></div>
    <p class="overview-detail-table-status" role="status"></p>
    <div class="overview-detail-scroll" tabindex="0" role="region" aria-label="${escape(title)}">
      <table class="data-table"><caption class="overview-sr-only">${escape(title)}</caption>
      <thead><tr>${columns.map(([, label, type]) => `<th scope="col"${type === 'money' ? ' class="table-numeric"' : ''}>${escape(tr(label))}</th>`).join('')}</tr></thead>
      <tbody></tbody></table></div>
    <div class="overview-detail-pagination"><button type="button" data-prev>${tr('Sebelumnya')}</button>
      <span></span><button type="button" data-next>${tr('Berikutnya')}</button></div>`;
  let page = 1;
  let matching = rows;
  const size = 25;
  const body = section.querySelector('tbody');
  const previous = section.querySelector('[data-prev]');
  const next = section.querySelector('[data-next]');
  function render() {
    const pages = Math.max(1, Math.ceil(matching.length / size));
    page = Math.min(page, pages);
    body.innerHTML = matching.slice((page - 1) * size, page * size).map(row => `<tr>${columns.map(([key, , type]) =>
      `<td${type === 'money' ? ' class="table-numeric"' : ''}>${escape(cell(row[key], type))}</td>`).join('')}</tr>`).join('')
      || `<tr><td colspan="${columns.length}">${tr('Tidak ada data untuk pilihan ini.')}</td></tr>`;
    section.querySelector('[role="status"]').textContent = `${matching.length} / ${rows.length} ${tr('baris')} · ${tr('Total hasil pencarian')}: ${formatIDR(sumRows(matching, amountKey))}`;
    section.querySelector('.overview-detail-pagination span').textContent = `${tr('Halaman')} ${page} / ${pages}`;
    previous.disabled = page === 1;
    next.disabled = page === pages;
  }
  section.querySelector('input').addEventListener('input', event => {
    const query = event.target.value.trim().toLocaleLowerCase();
    matching = rows.filter(row => columns.some(([key, , type]) => cell(row[key], type).toLocaleLowerCase().includes(query)));
    page = 1;
    render();
  });
  previous.onclick = () => { page--; render(); };
  next.onclick = () => { page++; render(); };
  attachTableExcel(section.querySelector('table'), {
    title,
    getData: () => ({ title, headers: columns.map(([, label]) => tr(label)),
      rows: matching.map(row => columns.map(([key, , type]) =>
        type === 'money' ? (row[key] ?? 0) : cell(row[key], type))) }),
  });
  render();
  return section;
}

export function destroyOverviewDetails() {
  active?.destroy();
  active = null;
}

export function updateOverviewDetails(rekap, hpp, filters, channels) {
  active?.update(rekap, hpp, filters, channels);
}

export function openOverviewDetail(id) {
  active?.open(id, true);
}

export function createOverviewDetails(rekap, hpp, filters, channels, selectedKey = 'revenue-usage') {
  destroyOverviewDetails();
  const root = document.createElement('section');
  root.className = 'overview-details detail-page page-container';
  root.id = 'kpi-details-page';
  root.setAttribute('aria-label', tr('Rincian KPI'));
  root.innerHTML = `<header class="detail-page-header">
    <a class="detail-back-link" href="${dashboardHref()}">${icon('arrowLeft')} ${tr('Kembali ke overview')}</a>
    <div class="detail-page-heading"><div><p class="detail-eyebrow">${tr('Analisis finansial')}</p>
      <h1 tabindex="-1">${tr('Rincian KPI')}</h1><p class="detail-page-description">${tr('Telusuri angka, pahami kontribusi, dan lihat setiap transaksi.')}</p></div>
      <span class="detail-page-badge">${icon('kpi-details')} ${tr('4 indikator utama')}</span></div>
    </header>
    <div class="detail-page-filter"></div>
    <nav class="kpi-detail-tabs" aria-label="${tr('Pilih rincian KPI')}">${Object.entries(titles).map(([key, title], index) =>
      `<a href="${dashboardHref('kpi-details', key)}" data-kpi="${key}" aria-controls="detail-kpi-${key}"><span class="detail-tab-label"><span class="detail-tab-number">0${index + 1}</span>${title}</span><strong></strong></a>`).join('')}</nav>
    <div class="detail-hero" aria-live="polite"><div><p class="detail-eyebrow">${tr('Indikator terpilih')}</p><h2></h2><p class="detail-hero-description"></p></div>
      <div class="detail-hero-value"><span class="detail-period-label"></span><strong></strong><span class="detail-row-count"></span></div></div>`;
  let model = computeOverviewDetails(rekap, hpp, filters, channels);
  let currentFilters = filters;
  let selected = Object.hasOwn(titles, selectedKey) ? selectedKey : 'revenue-usage';
  const panels = new Map();
  const charts = new Map();
  const options = new Map();

  function renderHeading() {
    const usage = sumRows(model.usage, 'amount');
    const hpp = sumRows(model.hpp, 'hpp');
    const amounts = { 'revenue-usage': usage, 'revenue-invoice': sumRows(model.invoice, 'revenue_dpp'), hpp, gop: usage - hpp };
    const descriptions = {
      'revenue-usage': 'Pemakaian dari Kuponku, SMS, Medsos, dan WABA.',
      'revenue-invoice': 'Pendapatan DPP dari setiap invoice pada periode terpilih.',
      hpp: 'Biaya per periode dan subproduk, lengkap dengan tren dan rinciannya.',
      gop: 'Bandingkan pendapatan usage dengan biaya untuk memahami laba operasional.',
    };
    root.querySelectorAll('[data-kpi]').forEach(link => {
      link.querySelector('strong').textContent = formatIDR(amounts[link.dataset.kpi]);
      if (link.dataset.kpi === selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    root.dataset.kpi = selected;
    root.querySelector('.detail-hero h2').textContent = titles[selected];
    root.querySelector('.detail-hero-description').textContent = tr(descriptions[selected]);
    root.querySelector('.detail-hero-value strong').textContent = formatIDR(amounts[selected]);
    const months = currentFilters.months?.length ? currentFilters.months.map(getMonthName).join(', ') : tr('Semua Bulan');
    root.querySelector('.detail-period-label').textContent = `${months} · ${currentFilters.year || tr('Semua Tahun')}`;
    const count = selected === 'revenue-usage' ? model.usage.length : selected === 'revenue-invoice' ? model.invoice.length : model.hpp.length;
    root.querySelector('.detail-row-count').textContent = selected === 'gop'
      ? `Margin ${formatPercent(usage ? (usage - hpp) / usage * 100 : 0)}` : `${count} ${tr('baris data')}`;
  }

  function clearChart(key) { charts.get(key)?.destroy(); charts.delete(key); }
  function drawChart(key, canvas, groups, groupBy) {
    clearChart(key);
    if (!canvas.isConnected) return;
    const style = getComputedStyle(document.documentElement);
    const color = style.getPropertyValue('--color-text-muted').trim() || '#687383';
    const grid = style.getPropertyValue('--color-border').trim() || '#dce1e8';
    const datasets = (key === 'hpp' ? [['hpp', 'HPP', '--chart-orange']]
      : [['usage', 'Revenue Usage', '--chart-blue'], ['hpp', 'HPP', '--chart-orange'], ['gop', 'GOP', '--chart-green']])
      .map(([metric, label, token]) => ({ label, data: groups.map(row => row[metric]), backgroundColor: style.getPropertyValue(token).trim(), borderRadius: 4, maxBarThickness: 40 }));
    charts.set(key, new Chart(canvas, {
      type: 'bar',
      data: { labels: groups.map(row => groupBy === 'subproduct' ? row.key || tr('Tanpa subproduk') : periodLabel(row.key)), datasets },
      options: { responsive: true, maintainAspectRatio: false, animation: false, color,
        interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color } }, tooltip: { callbacks: { label: context => `${context.dataset.label}: ${formatIDR(context.raw)}` } } },
        scales: { x: { ticks: { color }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color, callback: value => formatCompact(value) }, grid: { color: grid } } },
      },
    }));
  }

  function renderPanel(key) {
    const panel = panels.get(key);
    clearChart(key);
    const content = panel.querySelector('.overview-detail-content');
    content.replaceChildren();
    if (panel.hidden) return;
    if (key === 'revenue-usage' || key === 'revenue-invoice') {
      content.appendChild(createTable(titles[key], key === 'revenue-usage' ? model.usage : model.invoice,
        key === 'revenue-usage' ? usageColumns : invoiceColumns, key === 'revenue-usage' ? 'amount' : 'revenue_dpp'));
      return;
    }
    const state = options.get(key);
    const available = key === 'hpp' ? model.hpp : [...model.usage, ...model.hpp];
    const periods = [...new Set(available.map(row => row.period || 'unknown'))].sort();
    const products = [...new Set(model.hpp.map(row => row.sub_product || 'unknown'))].sort();
    if (!periods.includes(state.period)) state.period = '';
    if (!products.includes(state.subproduct)) state.subproduct = '';
    const controls = document.createElement('div');
    controls.className = 'overview-detail-controls';
    const select = (name, label, entries) => `<label>${tr(label)}<select name="${name}">${entries.map(([value, text]) => `<option value="${escape(value)}"${state[name] === value ? ' selected' : ''}>${escape(text)}</option>`).join('')}</select></label>`;
    controls.innerHTML = select('period', 'Periode', [['', tr('Semua periode utama')], ...periods.map(period => [period, periodLabel(period)])])
      + (key === 'hpp' ? select('subproduct', 'Subproduk', [['', tr('Semua subproduk')], ...products.map(product => [product, product === 'unknown' ? tr('Tanpa subproduk') : product])]) : '')
      + select('groupBy', 'Kelompokkan grafik', [['month', tr('Bulanan')], ['year', tr('Tahunan')], ...(key === 'hpp' ? [['subproduct', tr('Subproduk')]] : [])]);
    controls.addEventListener('change', event => {
      state[event.target.name] = event.target.value;
      const name = event.target.name;
      renderPanel(key);
      content.querySelector(`[name="${name}"]`)?.focus();
    });
    content.appendChild(controls);
    const costs = selectDetailRows(model.hpp, state.period, key === 'hpp' ? state.subproduct : '');
    const usage = key === 'gop' ? selectDetailRows(model.usage, state.period) : [];
    const totalUsage = sumRows(usage, 'amount');
    const totalHpp = sumRows(costs, 'hpp');
    const summary = document.createElement('div');
    summary.className = 'overview-detail-summary';
    summary.setAttribute('role', 'status');
    const summaryValues = key === 'hpp' ? [['HPP', formatIDR(totalHpp)], [tr('Baris biaya'), String(costs.length)]]
      : [['Revenue Usage', formatIDR(totalUsage)], ['HPP', formatIDR(totalHpp)], ['GOP', formatIDR(totalUsage - totalHpp)], ['Margin', formatPercent(totalUsage ? (totalUsage - totalHpp) / totalUsage * 100 : 0)]];
    summary.innerHTML = summaryValues.map(([label, value]) => `<div><span>${escape(label)}</span><strong>${escape(value)}</strong></div>`).join('');
    content.appendChild(summary);
    const note = document.createElement('p');
    note.className = 'overview-detail-note';
    note.textContent = tr(key === 'hpp' ? 'Filter rincian mempersempit periode utama. Nilai kartu di atas tetap mengikuti periode utama.'
      : 'GOP = Revenue Usage − HPP. HPP tersedia per periode dan subproduk, sehingga GOP tidak dialokasikan per invoice.');
    content.appendChild(note);
    const groups = aggregateOverviewDetails(usage, costs, state.groupBy);
    if (groups.length) {
      const chartCard = document.createElement('section');
      chartCard.className = 'detail-chart-card';
      chartCard.innerHTML = `<div class="detail-chart-heading"><div><p class="detail-eyebrow">${tr('Visualisasi')}</p><h3>${tr(key === 'hpp' ? 'Distribusi biaya' : 'Pendapatan, biaya & laba')}</h3></div><span>${tr(state.groupBy === 'month' ? 'Bulanan' : state.groupBy === 'year' ? 'Tahunan' : 'Subproduk')}</span></div>`;
      const wrap = document.createElement('div');
      wrap.className = 'overview-detail-chart';
      const canvas = document.createElement('canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', key === 'hpp' ? tr('Grafik HPP') : tr('Grafik Revenue Usage, HPP, dan GOP'));
      wrap.appendChild(canvas);
      chartCard.appendChild(wrap);
      content.appendChild(chartCard);
      requestAnimationFrame(() => { if (canvas.isConnected && !panel.hidden) drawChart(key, canvas, groups, state.groupBy); });
      const chartData = document.createElement('details');
      const chartSummary = document.createElement('summary');
      chartSummary.textContent = tr('Lihat angka grafik');
      chartData.appendChild(chartSummary);
      chartData.appendChild(createTable(tr('Data grafik'), groups.map(row => ({ ...row,
        label: state.groupBy === 'subproduct' ? row.key || tr('Tanpa subproduk') : periodLabel(row.key),
      })), [['label', state.groupBy === 'subproduct' ? 'Subproduk' : 'Periode'],
        ...(key === 'gop' ? [['usage', 'Revenue Usage', 'money']] : []), ['hpp', 'HPP', 'money'],
        ...(key === 'gop' ? [['gop', 'GOP', 'money']] : [])], key === 'hpp' ? 'hpp' : 'gop'));
      chartCard.appendChild(chartData);
    }
    if (key === 'gop') content.appendChild(createTable('Revenue Usage', usage, usageColumns, 'amount'));
    content.appendChild(createTable('HPP', costs, hppColumns, 'hpp'));
  }

  for (const [key, title] of Object.entries(titles)) {
    const panel = document.createElement('section');
    panel.className = 'overview-detail-panel';
    panel.id = `detail-kpi-${key}`;
    panel.hidden = key !== selected;
    panel.setAttribute('aria-label', `${tr('Rincian')} ${title}`);
    panel.innerHTML = '<div class="overview-detail-content"></div>';
    panels.set(key, panel);
    options.set(key, { period: '', subproduct: '', groupBy: 'month' });
    root.appendChild(panel);
  }
  function open(key, focus = false) {
    if (!panels.has(key)) return;
    if (key !== selected) {
      selected = key;
      for (const [panelKey, panel] of panels) { panel.hidden = panelKey !== key; renderPanel(panelKey); }
      renderHeading();
    }
    if (focus) root.querySelector(`[data-kpi="${key}"]`)?.focus({ preventScroll: true });
  }
  const observer = new MutationObserver(() => {
    for (const [key, chart] of [...charts]) {
      const state = options.get(key);
      const costs = selectDetailRows(model.hpp, state.period, key === 'hpp' ? state.subproduct : '');
      const usage = key === 'gop' ? selectDetailRows(model.usage, state.period) : [];
      drawChart(key, chart.canvas, aggregateOverviewDetails(usage, costs, state.groupBy), state.groupBy);
    }
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  active = {
    open,
    update(nextRekap, nextHpp, nextFilters, nextChannels) {
      model = computeOverviewDetails(nextRekap, nextHpp, nextFilters, nextChannels);
      currentFilters = nextFilters;
      renderHeading();
      for (const key of panels.keys()) { options.set(key, { period: '', subproduct: '', groupBy: options.get(key).groupBy }); renderPanel(key); }
    },
    destroy() { observer.disconnect(); for (const key of charts.keys()) clearChart(key); },
  };
  renderHeading();
  renderPanel(selected);
  return root;
}
