import { tr } from '../../utils/i18n.js';
import { attachTableExcel } from '../../utils/tableExcel.js';
import { formatIDR, formatDate } from '../../utils/formatters.js';

let activeTab = 'outstanding';
const now = new Date();
let month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
let range = { start: '', end: '' };
const tableFilters = { outstanding: { company: '', brand: '', sales: '' }, bupot: { sales: '', invoice: '' } };
const normalizeFilter = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('id');
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
export function createOutstandingView(data = {}) {
  const root = element('div', null, 'page-container outstanding-page');
  const heading = element('div', null, 'page-header');
  heading.append(element('h1', 'Outstanding'), element('p', tr("Tagihan tertunda dan rekap bukti potong."), 'page-description'));
  root.append(heading);
  const tabs = element('div', null, 'outstanding-tabs');
  tabs.setAttribute('role', 'tablist');
  const content = element('section');
  content.id = 'outstanding-content';
  content.setAttribute('role', 'tabpanel');
  function render() {
    tabs.replaceChildren();
    for (const [key, label] of [['outstanding', 'OUTSTANDING'], ['bupot', 'BUPOT']]) {
      const button = element('button', label);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(activeTab === key));
      button.setAttribute('aria-controls', content.id);
      button.onclick = () => { activeTab = key; render(); };
      tabs.append(button);
    }
    content.replaceChildren();
    if (activeTab === 'bupot') {
      const label = element('label', (tr("Bulan bayar") + " "), 'outstanding-period');
      const input = element('input');
      input.type = 'month'; input.value = month;
      input.onchange = () => { month = input.value; render(); };
      label.append(input); content.append(label);
    } else {
      const controls = element('div', null, 'outstanding-period');
      for (const [key, title] of [['start', tr("Dari bulan")], ['end', tr("Sampai bulan")]]) {
        const label = element('label', `${title} `);
        const input = element('input');
        input.type = 'month'; input.value = range[key]; input.id = `outstanding-${key}`;
        input.onchange = () => { range = { ...range, [key]: input.value }; render(); };
        label.append(input); controls.append(label);
      }
      const reset = element('button', tr("Semua bulan"));
      reset.type = 'button'; reset.onclick = () => { range = { start: '', end: '' }; render(); };
      controls.append(reset); content.append(controls);
      if (range.start && range.end && range.start > range.end) {
        const notice = element('p', tr("Bulan awal tidak boleh melewati bulan akhir."), 'outstanding-notice');
        notice.setAttribute('role', 'alert'); content.append(notice); return;
      }
    }
    if (data.outstandingError || !Array.isArray(data.outstanding) || !Array.isArray(data.bupot)) {
      const notice = element('p', tr(data.outstandingError || 'Workbook Outstanding belum terhubung. Perbarui data setelah sumber dikonfigurasi.'), 'outstanding-notice');
      notice.setAttribute('role', 'status'); content.append(notice); return;
    }
    const all = data.outstanding.filter(row => {
      if (!range.start && !range.end) return true;
      const period = row.date?.slice(0, 7);
      return period && (!range.start || period >= range.start) && (!range.end || period <= range.end);
    });
    const periodRows = activeTab === 'outstanding' ? all : data.bupot.filter(r => month && r.paymentDate?.slice(0, 7) === month);
    const filters = tableFilters[activeTab];
    const options = {};
    for (const key of Object.keys(filters)) {
      options[key] = new Map();
      periodRows.forEach(row => {
        const value = normalizeFilter(row[key]);
        if (value) options[key].set(value, String(row[key]).trim());
      });
      if (filters[key] && !options[key].has(filters[key])) filters[key] = '';
    }
    const rows = periodRows.filter(row => Object.entries(filters).every(([key, value]) => !value || normalizeFilter(row[key]) === value));
    if (activeTab === 'outstanding') {
      if (data.outstanding.some(row => !Object.hasOwn(row, 'status') || !Object.hasOwn(row, 'company'))) {
        content.append(element('p', tr("Klik Update Data untuk memuat Perusahaan dan filter terbaru pada data Outstanding."), 'outstanding-notice'));
        return;
      }
      const card = element('div', null, 'outstanding-total');
      card.append(element('h2', 'Grand Total'));
      const complete = rows.every(r => Number.isFinite(r.amount));
      card.append(element('strong', complete ? formatIDR(rows.reduce((s, r) => s + r.amount, 0)) : '—'));
      if (!complete) card.append(element('p', tr("Nilai Outstanding belum tersedia untuk menghitung Grand Total.")));
      content.append(card);
    } else if (data.bupot.some(row => !Object.hasOwn(row, 'paymentDate'))) {
      content.append(element('p', tr("Klik Update Data untuk menggunakan Tgl Bayar sebagai referensi bulan BUPOT."), 'outstanding-notice'));
      return;
    }
    const columns = activeTab === 'outstanding'
      ? [[tr("PERUSAHAAN"), 'company'], ['BRAND', 'brand'], ['SALES', 'sales'], ['INVOICE DATE', 'date'], ['DUE DATE', 'dueDate'], ['OVERDUE', 'overdue'], [tr("NOMINAL"), 'amount']]
      : [['Sales', 'sales'], [tr("Nama Invoice"), 'invoice'], [tr("Jenis Pajak"), 'tax'], [tr("NILAI INVOICE (DPP)"), 'dpp'], [tr("Nilai PPN"), 'ppn'], [tr("Nilai PPH 23"), 'pph']];
    const wrapper = element('div', null, 'outstanding-table-wrap');
    const table = element('table');
    const head = element('thead'); const header = element('tr');
    columns.forEach(([label, key]) => {
      const th = element('th'); th.scope = 'col'; th.append(element('span', label));
      if (['amount', 'dpp', 'ppn', 'pph', 'overdue'].includes(key)) th.className = 'table-numeric';
      if (Object.hasOwn(filters, key)) {
        const select = element('select', null, 'outstanding-column-filter');
        select.setAttribute('aria-label', `Filter ${label}`);
        select.dataset.column = key;
        const any = element('option', tr("Semua")); any.value = ''; select.append(any);
        [...options[key]].sort((a, b) => a[1].localeCompare(b[1], 'id')).forEach(([value, name]) => {
          const option = element('option', name); option.value = value; select.append(option);
        });
        select.value = filters[key];
        select.onchange = () => {
          filters[key] = select.value; render();
          content.querySelector(`select[data-column="${key}"]`)?.focus();
        };
        th.append(select);
      }
      header.append(th);
    });
    head.append(header); table.append(head);
    const body = element('tbody');
    rows.forEach(row => {
      const tr = element('tr');
      columns.forEach(([, key]) => tr.append(element('td', ['amount', 'dpp', 'ppn', 'pph'].includes(key) ? (Number.isFinite(row[key]) ? formatIDR(row[key]) : '—') : ['date', 'dueDate'].includes(key) ? (row[key] ? formatDate(row[key]) : '—') : row[key] || '—', ['amount', 'dpp', 'ppn', 'pph', 'overdue'].includes(key) ? 'table-numeric' : '')));
      body.append(tr);
    });
    if (!rows.length) { const row = element('tr'); const td = element('td', tr("Tidak ada data pada periode ini.")); td.colSpan = columns.length; row.append(td); body.append(row); }
    table.append(body); wrapper.append(table); content.append(wrapper);
    attachTableExcel(table, { title: activeTab === 'outstanding' ? 'Outstanding' : 'BUPOT',
      getData: () => ({ title: activeTab === 'outstanding' ? 'Outstanding' : 'BUPOT',
        headers: columns.map(([label]) => label),
        rows: rows.map(row => columns.map(([, key]) => ['date', 'dueDate'].includes(key)
          ? (row[key] ? formatDate(row[key]) : '—') : (row[key] ?? '—'))) }),
    });
    content.append(element('p', `${rows.length}${tr(" baris")}`, 'outstanding-count'));
  }
  root.append(tabs, content); render(); return root;
}
