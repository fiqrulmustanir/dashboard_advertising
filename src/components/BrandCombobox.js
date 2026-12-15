import { tr } from '../utils/i18n.js';
import { searchBrands } from '../services/brandIndexer.js';

/** Search text is a draft; only an option from BRAND becomes the active filter. */
export function attachBrandCombobox(root, brands, selected, onChange, label = 'Brand') {
  const input = root.querySelector('#filter-brand');
  const list = root.querySelector('#filter-brand-options');
  const toggle = root.querySelector('#filter-brand-toggle');
  let committed = brands.find(brand => normalize(brand) === normalize(selected)) || '';
  let options = [];
  let active = -1;
  input.value = committed;
  input.dataset.selectedBrand = committed;

  function normalize(value) { return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  function close() {
    list.classList.remove('open');
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }
  function select(value, notify = true) {
    committed = value;
    input.value = value;
    input.dataset.selectedBrand = value;
    close();
    if (notify) onChange();
  }
  function highlight(index) {
    active = index;
    options.forEach((option, i) => option.element.classList.toggle('active', i === active));
    const item = options[active]?.element;
    if (item) {
      input.setAttribute('aria-activedescendant', item.id);
      item.scrollIntoView({ block: 'nearest' });
    }
  }
  function open(query = '') {
    const matches = searchBrands(normalize(query), brands, brands.length);
    list.replaceChildren();
    options = ['', ...matches].map((brand, index) => {
      const item = root.ownerDocument.createElement('div');
      item.id = `filter-brand-option-${index}`;
      item.className = 'autocomplete-item';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(brand === committed));
      item.textContent = brand || `${tr("Semua")} ${label}`;
      item.addEventListener('click', () => select(brand));
      list.appendChild(item);
      return { value: brand, element: item };
    });
    if (!matches.length) {
      const message = root.ownerDocument.createElement('div');
      message.className = 'autocomplete-empty';
      message.setAttribute('role', 'status');
      message.textContent = `${label} ${tr('tidak ditemukan')}`;
      list.appendChild(message);
    }
    active = -1;
    input.removeAttribute('aria-activedescendant');
    list.classList.add('open');
    input.setAttribute('aria-expanded', 'true');
  }

  input.addEventListener('focus', () => open());
  input.addEventListener('input', () => {
    if (!input.value) select('');
    open(input.value);
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (input.getAttribute('aria-expanded') !== 'true') open(input.value === committed ? '' : input.value);
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      highlight(active === -1 ? (direction === 1 ? 0 : options.length - 1) : (active + direction + options.length) % options.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const match = active >= 0 ? options[active]?.value : brands.find(brand => normalize(brand) === normalize(input.value));
      if (match !== undefined) select(match);
      else if (!input.value.trim()) select('');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      input.value = committed;
      close();
    }
  });
  list.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('mousedown', event => event.preventDefault());
  toggle.addEventListener('click', () => {
    const wasOpen = input.getAttribute('aria-expanded') === 'true';
    input.focus();
    if (wasOpen) { input.value = committed; close(); }
    else open();
  });
  root.addEventListener('focusout', event => {
    if (root.contains(event.relatedTarget)) return;
    const match = brands.find(brand => normalize(brand) === normalize(input.value));
    if (match !== undefined && match !== committed) select(match);
    input.value = committed;
    close();
  });
  return { reset: () => select('', false) };
}