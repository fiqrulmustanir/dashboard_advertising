import { tr } from '../utils/i18n.js';
import { attachTableExcel } from '../utils/tableExcel.js';
import { formatIDR, formatNumber } from '../utils/formatters.js';
import { computeSalesRevenue, searchSalesRevenue, filterSalesRevenue } from '../services/salesRevenue.js';

// One delegated listener also covers remounts without retaining detached panels.
let outsidePointerListenerInstalled = false;

export function createSalesRevenue(channelData, filters, state = {}, onChange = () => {}) {
  if (!outsidePointerListenerInstalled) {
    document.addEventListener('pointerdown', event => {
      const openPicker = document.querySelector('#sales-revenue .sales-revenue-picker[open]');
      if (openPicker && !event.composedPath().includes(openPicker)) openPicker.open = false;
    }, true);
    outsidePointerListenerInstalled = true;
  }
  const selected = new Set(state.selected || []);
  const section = document.createElement('section');
  section.id = 'sales-revenue';
  section.className = 'sales-revenue';
  section.setAttribute('aria-labelledby', 'sales-revenue-title');
  section.innerHTML = `
    <div class="sales-revenue-heading">
      <h2 id="sales-revenue-title">${tr('Revenue per Sales')}</h2>
      <div class="sales-revenue-search">
        <span class="sales-revenue-label">Sales</span>
        <div class="sales-revenue-controls">
          <details class="sales-revenue-picker">
            <summary id="sales-revenue-selection-label"></summary>
            <div class="sales-revenue-menu">
              <label for="sales-revenue-query">${tr('Cari sales')}</label>
              <input id="sales-revenue-query" type="search" autocomplete="off" placeholder="${tr('Ketik nama atau alias sales')}">
              <div id="sales-revenue-options" role="group" aria-label="${tr('Pilih sales')}"></div>
            </div>
          </details>
          <button type="button" id="sales-revenue-reset">${tr('Reset')}</button></div>
        <div id="sales-revenue-selected" class="sales-revenue-selected"></div>
      </div>
    </div>
    <div class="sales-revenue-cards" aria-live="polite">
      <div class="kpi-card kpi-card--blue"><div class="kpi-card-title">Revenue Usage</div>
        <div id="sales-revenue-usage" class="kpi-card-value"></div><div id="sales-usage-count" class="kpi-card-subtitle"></div></div>
      <div class="kpi-card kpi-card--green"><div class="kpi-card-title">Revenue Invoice</div>
        <div id="sales-revenue-invoice" class="kpi-card-value"></div><div id="sales-invoice-count" class="kpi-card-subtitle"></div></div>
    </div>
    <div class="sales-revenue-table-wrap" tabindex="0" role="region" aria-label="${tr('Revenue per Sales')}">
      <table class="data-table"><thead><tr><th scope="col">Sales</th><th scope="col" class="table-numeric">Revenue Usage</th>
        <th scope="col" class="table-numeric">Revenue Invoice</th></tr></thead><tbody></tbody></table>
    </div>
    <p class="sales-revenue-note">${tr('Invoice: DPP. Nama sales kosong: Tanpa sales.')}</p>`;
  const input = section.querySelector('input');
  input.value = state.query || '';
  let summary;
  attachTableExcel(section.querySelector('table'), {
    title: tr('Revenue per Sales'),
    getData: () => ({ title: tr('Revenue per Sales'), headers: ['Sales', 'Revenue Usage', 'Revenue Invoice'],
      rows: filterSalesRevenue(summary.rows, [...selected]).map(row =>
        [row.sales || tr('Tanpa sales'), row.revenueUsage, row.revenueInvoice]) }),
  });
  const notify = () => onChange({ query: input.value, selected: [...selected] });
  function renderSelection() {
    section.querySelector('#sales-revenue-selection-label').textContent = selected.size
      ? `${selected.size} ${tr('sales dipilih')}` : tr('Semua sales');
    const chips = section.querySelector('#sales-revenue-selected');
    chips.replaceChildren();
    for (const name of selected) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${name || tr('Tanpa sales')} ×`;
      button.setAttribute('aria-label', `${tr('Hapus pilihan')} ${name || tr('Tanpa sales')}`);
      button.addEventListener('click', () => {
        selected.delete(name);
        notify();
        renderSelection();
        renderResults();
        section.querySelector('summary').focus();
      });
      chips.appendChild(button);
    }
    section.querySelectorAll('#sales-revenue-options input').forEach(checkbox => {
      checkbox.checked = selected.has(checkbox.value);
    });
  }
  function renderOptions() {
    const list = section.querySelector('#sales-revenue-options');
    list.replaceChildren();
    const names = summary.rows.map(row => row.sales);
    const matches = searchSalesRevenue(names.map(sales => ({ sales })), input.value, tr('Tanpa sales'));
    for (const { sales } of matches) {
      const label = document.createElement('label');
      label.className = 'sales-revenue-option';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = sales;
      checkbox.checked = selected.has(sales);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) selected.add(sales);
        else selected.delete(sales);
        notify();
        renderSelection();
        renderResults();
      });
      const text = document.createElement('span');
      text.textContent = sales || tr('Tanpa sales');
      label.append(checkbox, text);
      list.appendChild(label);
    }
    if (!matches.length) {
      const message = document.createElement('p');
      message.textContent = tr('Sales tidak ditemukan.');
      message.setAttribute('role', 'status');
      list.appendChild(message);
    }
  }
  function renderResults() {
    const rows = filterSalesRevenue(summary.rows, [...selected]);
    const totals = rows.reduce((sum, row) => {
      for (const key of Object.keys(sum)) sum[key] += row[key];
      return sum;
    }, { revenueUsage: 0, revenueInvoice: 0, usageCount: 0, invoiceCount: 0 });
    section.querySelector('#sales-revenue-usage').textContent = formatIDR(totals.revenueUsage);
    section.querySelector('#sales-revenue-invoice').textContent = formatIDR(totals.revenueInvoice);
    section.querySelector('#sales-usage-count').textContent = formatNumber(totals.usageCount) + tr(' baris data ditemukan');
    section.querySelector('#sales-invoice-count').textContent = formatNumber(totals.invoiceCount) + tr(' baris data ditemukan');
    const body = section.querySelector('tbody');
    body.replaceChildren();
    for (const row of rows) {
      const line = document.createElement('tr');
      for (const [index, value] of [row.sales || tr('Tanpa sales'), formatIDR(row.revenueUsage), formatIDR(row.revenueInvoice)].entries()) {
        const cell = document.createElement(index === 0 ? 'th' : 'td');
        if (index === 0) cell.scope = 'row';
        else cell.className = 'table-numeric';
        cell.textContent = value;
        line.appendChild(cell);
      }
      body.appendChild(line);
    }
    if (!rows.length) {
      const cell = document.createElement('td');
      cell.colSpan = 3;
      cell.className = 'sales-revenue-empty';
      cell.textContent = tr('Tidak ada data untuk sales dan periode ini.');
      const line = document.createElement('tr');
      line.appendChild(cell);
      body.appendChild(line);
    }
  }
  section.updateRevenue = (data, period) => {
    summary = computeSalesRevenue(data, period);
    const available = new Set(summary.rows.map(row => row.sales));
    let selectionChanged = false;
    for (const name of selected) {
      if (!available.has(name)) { selected.delete(name); selectionChanged = true; }
    }
    if (selectionChanged) notify();
    renderOptions();
    renderSelection();
    renderResults();
  };
  input.addEventListener('input', () => { notify(); renderOptions(); });
  const picker = section.querySelector('details');
  picker.addEventListener('keydown', event => {
    if (event.key === 'Escape') { picker.open = false; section.querySelector('summary').focus(); }
  });
  picker.addEventListener('focusout', event => {
    if (event.relatedTarget && !picker.contains(event.relatedTarget)) picker.open = false;
  });
  section.querySelector('#sales-revenue-reset').addEventListener('click', () => {
    input.value = '';
    selected.clear();
    notify();
    renderOptions();
    renderSelection();
    renderResults();
    picker.open = false;
  });
  section.updateRevenue(channelData, filters);
  return section;
}

export function updateSalesRevenue(channelData, filters) {
  document.getElementById('sales-revenue')?.updateRevenue(channelData, filters);
}
