import { t, tr } from '../../utils/i18n.js';
import { formatIDR } from '../../utils/formatters.js';
import { depositClient } from '../../services/depositBalance.js';
import { prepareDepositRows } from '../../services/depositDisplay.js';
import { attachThemedAutocomplete } from '../ThemedAutocomplete.js';
import { attachTableExcel } from '../../utils/tableExcel.js';

let selectedBrand = '';
let midQuery = '';
const normalize = value => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('id');
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function createDepositBalanceView() {
  const root = element('div', null, 'page-container outstanding-page deposit-page');
  const heading = element('div', null, 'page-header');
  heading.append(element('h1', t('nav.deposit')), element('p', tr('Saldo akun dari Account Balances.'), 'page-description'));
  const content = element('section');
  const controls = element('div', null, 'outstanding-period');
  const refresh = element('button', tr('Perbarui Saldo Deposit'));
  refresh.type = 'button';
  const status = element('span'); status.setAttribute('role', 'status');
  controls.append(refresh, status);
  root.append(heading, controls, content);
  let snapshot = depositClient.peek();
  let rows = snapshot ? prepareDepositRows(snapshot.rows) : null;
  function render() {
    content.replaceChildren();
    const brands = new Map(rows.map(row => [normalize(row.brand), row.brand]));
    if (!brands.has(selectedBrand)) selectedBrand = '';
    const filtered = rows.filter(row => (!selectedBrand || normalize(row.brand) === selectedBrand)
      && (!midQuery || normalize(String(row.mid || '')).includes(normalize(midQuery))));
    const card = element('div', null, 'outstanding-total');
    card.append(element('h2', 'TOTAL DEPOSIT'), element('strong', formatIDR(filtered.reduce((sum, row) => sum + row.amount, 0))));
    const wrapper = element('div', null, 'outstanding-table-wrap');
    const table = element('table');
    const head = element('thead');
    const header = element('tr');
    const brand = element('th'); brand.scope = 'col';
    const brandHeader = element('div', null, 'deposit-brand-header');
    const brandLabel = element('label', 'Account Name'); brandLabel.htmlFor = 'deposit-brand-filter';
    const input = element('input', null, 'outstanding-column-filter');
    input.type = 'search';
    input.id = 'deposit-brand-filter';
    input.setAttribute('aria-label', 'Filter Account Name');
    input.placeholder = tr('Ketik untuk mencari akun');
    input.setAttribute('list', 'deposit-brand-options');
    input.autocomplete = 'off';
    const options = element('datalist');
    options.id = 'deposit-brand-options';
    [...brands].sort((a, b) => a[1].localeCompare(b[1], 'id')).forEach(([value, name]) => {
      const option = element('option'); option.value = name; options.append(option);
    });
    input.value = brands.get(selectedBrand) || '';
    input.oninput = () => {
      const value = normalize(input.value);
      // Typing narrows the native suggestions; apply only a known Brand or clear.
      if (value !== selectedBrand && (!value || brands.has(value))) {
        selectedBrand = value; render(); content.querySelector('#deposit-brand-filter')?.focus();
      }
    };
    input.onchange = () => {
      if (input.value && !brands.has(normalize(input.value))) input.value = brands.get(selectedBrand) || '';
    };
    brandHeader.append(brandLabel, input);
    brand.append(brandHeader, options);
    const balance = element('th', 'Balance Amount', 'table-numeric'); balance.scope = 'col';
    const mid = element('th'); mid.scope = 'col';
    const midHeader = element('div', null, 'deposit-brand-header');
    const midLabel = element('label', 'MID'); midLabel.htmlFor = 'deposit-mid-filter';
    const midInput = element('input', null, 'outstanding-column-filter');
    midInput.id = 'deposit-mid-filter';
    midInput.type = 'search';
    midInput.placeholder = tr('Ketik untuk mencari MID');
    midInput.setAttribute('aria-label', 'Filter MID');
    midInput.setAttribute('list', 'deposit-mid-options');
    midInput.autocomplete = 'off';
    midInput.value = midQuery;
    const midOptions = element('datalist'); midOptions.id = 'deposit-mid-options';
    [...new Set(rows.map(row => String(row.mid || '').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b)).forEach(value => {
        const option = element('option'); option.value = value; midOptions.append(option);
      });
    midInput.oninput = () => {
      const caret = midInput.selectionStart;
      midQuery = midInput.value;
      render();
      const next = content.querySelector('#deposit-mid-filter');
      next?.focus();
      if (caret !== null) next?.setSelectionRange(caret, caret);
    };
    midHeader.append(midLabel, midInput);
    mid.append(midHeader, midOptions);
    header.append(mid, brand, balance); head.append(header); table.append(head);
    const body = element('tbody');
    filtered.forEach(row => {
      const line = element('tr');
      line.append(element('td', row.mid || '—'), element('td', row.brand), element('td', formatIDR(row.amount), 'table-numeric'));
      body.append(line);
    });
    if (!filtered.length) {
      const line = element('tr'); const cell = element('td', tr('Belum ada data Saldo Deposit.')); cell.colSpan = 3; line.append(cell); body.append(line);
    }
    table.append(body); wrapper.append(table);
    content.append(card);
    if (snapshot?.updatedAt) {
      const updated = element('p', `${tr('Saldo diperbarui:')} ${new Date(snapshot.updatedAt).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })} WITA`, 'outstanding-count');
      updated.style.marginBottom = '12px';
      content.append(updated);
    }
    content.append(wrapper, element('p', `${filtered.length}${tr(' baris')}`, 'outstanding-count'));
    attachTableExcel(table, { title: t('nav.deposit'),
      getData: () => ({ title: t('nav.deposit'), headers: ['MID', 'Account Name', 'Balance Amount'],
        rows: filtered.map(row => [String(row.mid || '—'), row.brand, row.amount]) }),
    });
    options.remove();
    midOptions.remove();
    attachThemedAutocomplete(input, [...brands.values()].sort(), value => {
      selectedBrand = normalize(value);
      render();
      content.querySelector('#deposit-brand-filter')?.focus();
    });
    attachThemedAutocomplete(midInput, [...new Set(rows.map(row => String(row.mid || '').trim()).filter(Boolean))].sort(), value => {
      midQuery = value;
      render();
      content.querySelector('#deposit-mid-filter')?.focus();
    });
  }
  async function load(force = false) {
    if (refresh.disabled) return;
    refresh.disabled = true; content.setAttribute('aria-busy', 'true');
    status.textContent = tr(rows ? 'Memperbarui saldo… Data terakhir tetap ditampilkan.' : 'Memuat Saldo Deposit…');
    if (rows) render();
    else content.replaceChildren(element('p', tr('Memuat Saldo Deposit…'), 'outstanding-notice'));
    try {
      snapshot = await depositClient.read({ refresh: force });
      rows = prepareDepositRows(snapshot.rows); render();
      status.textContent = snapshot.stale ? `${tr(snapshot.message)} ${tr('Data terakhir tetap ditampilkan.')}` : '';
    } catch (error) {
      status.textContent = '';
      if (rows) render();
      else {
        content.replaceChildren();
        const card = element('div', null, 'outstanding-total'); card.append(element('h2', 'TOTAL DEPOSIT'), element('strong', '—'));
        content.append(card);
      }
      const notice = element('p', tr(error.name === 'TimeoutError' ? 'Pengambilan Saldo Deposit dari Account Balances melewati batas waktu. Data lengkap belum tersedia. Silakan coba lagi.' : error.message) + (rows ? ` ${tr('Data terakhir tetap ditampilkan.')}` : ''), 'outstanding-notice');
      notice.setAttribute('role', 'alert'); content.append(notice);
    } finally { refresh.disabled = false; content.setAttribute('aria-busy', 'false'); }
  }
  refresh.onclick = () => load(true);
  load();
  return root;
}
