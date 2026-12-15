import { tr } from '../utils/i18n.js';

export function attachThemedAutocomplete(input, values, onSelect) {
  input.removeAttribute('list');
  const list = document.createElement('div');
  list.id = `${input.id}-suggestions`;
  list.className = 'p3-usage-options';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', input.getAttribute('aria-label'));
  input.after(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  const normalize = value => String(value).trim().toLowerCase();
  let matches = [], active = -1;
  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }
  function select(value) {
    close();
    input.value = value;
    onSelect(value);
  }
  function open() {
    const rect = input.getBoundingClientRect();
    Object.assign(list.style, {
      left: `${rect.left}px`, top: `${rect.bottom + 4}px`, width: `${rect.width}px`,
      maxHeight: `${Math.max(60, Math.min(240, window.innerHeight - rect.bottom - 12))}px`,
    });
    matches = ['', ...values.filter(value => normalize(value).includes(normalize(input.value)))];
    active = -1;
    list.replaceChildren();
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
    input.removeAttribute('aria-activedescendant');
  }
  input.addEventListener('focus', open);
  input.addEventListener('input', () => { if (input.isConnected) open(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') { close(); return; }
    if (event.key === 'Enter' && active >= 0) { event.preventDefault(); select(matches[active]); return; }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    if (list.hidden) open();
    active = (active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
    [...list.children].forEach((option, index) => option.setAttribute('aria-selected', String(index === active)));
    input.setAttribute('aria-activedescendant', list.children[active].id);
    list.children[active].scrollIntoView({ block: 'nearest' });
  });
  input.closest('.outstanding-table-wrap')?.addEventListener('scroll', close);
}
