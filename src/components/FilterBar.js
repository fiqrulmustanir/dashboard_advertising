import { tr, t } from '../utils/i18n.js';
import { attachBrandCombobox } from './BrandCombobox.js';

const MONTHS = [
  { value: '', labelKey: 'filter.allMonths' },
  { value: '1', labelKey: 'month.jan' },
  { value: '2', labelKey: 'month.feb' },
  { value: '3', labelKey: 'month.mar' },
  { value: '4', labelKey: 'month.apr' },
  { value: '5', labelKey: 'month.may' },
  { value: '6', labelKey: 'month.jun' },
  { value: '7', labelKey: 'month.jul' },
  { value: '8', labelKey: 'month.aug' },
  { value: '9', labelKey: 'month.sep' },
  { value: '10', labelKey: 'month.oct' },
  { value: '11', labelKey: 'month.nov' },
  { value: '12', labelKey: 'month.dec' },
];

export function createFilterBar(onFilterChange, initialState = null, brandList = [], { showBrand = false, companyMode = false } = {}) {
  const bar = document.createElement('div');
  bar.className = 'filter-bar animate-fade-in-up stagger-1';
  bar.id = 'filter-bar';

  const defaults = getDefaultFilters();
  const s = { ...defaults, ...initialState };
  const entityLabel = companyMode ? tr('Perusahaan') : 'Brand';
  const selectedYear = s.year == null ? '' : s.year.toString();
  const years = [...new Set([2025, 2026, defaults.year, ...(s.year ? [s.year] : [])])].sort((a, b) => a - b);

  bar.innerHTML = `
    <div class="filter-group">
      <label class="filter-label" for="filter-year">${t('filter.year')}</label>
      <select class="filter-select" id="filter-year">
        <option value="" ${selectedYear === '' ? 'selected' : ''}>${t('filter.allYears') || tr('Semua Tahun')}</option>
        ${years.map(year => `<option value="${year}" ${selectedYear === String(year) ? 'selected' : ''}>${year}</option>`).join('')}
      </select>
    </div>

    <div class="filter-group">
      <label class="filter-label" for="filter-month">${t('filter.month')}</label>
      <select class="filter-select" id="filter-month">
        ${MONTHS.map(m => `<option value="${m.value}" ${(s.months && s.months.length && s.months[0].toString() === m.value) ? 'selected' : ''}>${t(m.labelKey)}</option>`).join('')}
      </select>
    </div>

    ${showBrand ? `
      <div class="filter-group">
        <label class="filter-label" for="filter-brand">${entityLabel}</label>
        <div class="brand-combobox" id="filter-brand-combobox">
          <input class="filter-input" id="filter-brand" type="text" role="combobox"
            autocomplete="off" placeholder="${tr('Semua')} ${entityLabel} / ${tr('cari')} ${entityLabel.toLowerCase()}..." aria-autocomplete="list"
            aria-expanded="false" aria-controls="filter-brand-options">
          <button type="button" id="filter-brand-toggle" aria-label="${tr('Tampilkan pilihan')} ${entityLabel.toLowerCase()}" aria-controls="filter-brand-options">▾</button>
          <div class="autocomplete-dropdown" id="filter-brand-options" role="listbox" aria-label="${tr('Pilihan')} ${entityLabel.toLowerCase()}"></div>
        </div>
      </div>
    ` : ''}
    <button class="filter-reset-btn" id="filter-reset">↺ ${t('filter.reset')}</button>
  `;

  const brandCombo = showBrand ? attachBrandCombobox(
    bar.querySelector('#filter-brand-combobox'), brandList, s.brand,
    () => onFilterChange(getFilterState(bar)),
    entityLabel,
  ) : null;

  bar.querySelectorAll('.filter-select').forEach(select => {
    select.addEventListener('change', () => onFilterChange(getFilterState(bar)));
  });

  bar.querySelector('#filter-reset').addEventListener('click', () => {
    const current = getDefaultFilters();
    const yearSelect = bar.querySelector('#filter-year');
    if (!years.includes(current.year)) {
      const option = document.createElement('option');
      option.value = String(current.year);
      option.textContent = String(current.year);
      yearSelect.appendChild(option);
      years.push(current.year);
    }
    yearSelect.value = String(current.year);
    bar.querySelector('#filter-month').value = String(current.months[0]);
    brandCombo?.reset();
    onFilterChange(getFilterState(bar));
  });

  return bar;
}

function getFilterState(bar) {
  const yearVal = bar.querySelector('#filter-year').value;
  const monthVal = bar.querySelector('#filter-month').value;

  return {
    year: yearVal ? parseInt(yearVal, 10) : null,
    months: monthVal ? [parseInt(monthVal, 10)] : [],
    brand: bar.querySelector('#filter-brand')?.dataset.selectedBrand || '',
    subProducts: [],
    paymentStatus: 'All',
  };
}

export function getDefaultFilters(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Makassar', year: 'numeric', month: 'numeric' }).formatToParts(now);
  return {
    year: Number(parts.find(part => part.type === 'year').value),
    months: [Number(parts.find(part => part.type === 'month').value)],
    brand: '',
    subProducts: [],
    paymentStatus: 'All',
  };
}
