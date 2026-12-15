import * as XLSX from 'xlsx';
import { t } from './i18n.js';

/** Export displayed table cells, retaining grouped headers and totals. */
function tableWorksheet(table) {
  if (!table) throw new Error(t('table.excelUnavailable'));
  const copy = table.cloneNode(true);
  copy.querySelectorAll('input, select, datalist, button, svg, .sort-icon, [role="listbox"], [data-export-ignore]').forEach(node => node.remove());
  // Filter controls are UI, not an additional column-heading row.
  copy.querySelectorAll('thead tr').forEach(row => {
    if (!row.querySelector('th')) row.remove();
  });
  copy.querySelectorAll('tbody tr').forEach(row => {
    // Empty-state messages span the table and are not records.
    if (row.cells.length === 1 && row.cells[0].colSpan > 1) row.remove();
  });
  copy.querySelectorAll('th, td').forEach(cell => {
    // Separate badges/deltas from adjacent values without exporting their markup.
    const walker = copy.ownerDocument.createTreeWalker(cell, 4 /* SHOW_TEXT */);
    const parts = [];
    while (walker.nextNode()) parts.push(walker.currentNode.textContent.trim());
    cell.textContent = parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  });
  // Keep identifiers, localized dates, and formatted amounts exactly as displayed.
  return XLSX.utils.table_to_sheet(copy, { raw: true });
}

/** Data providers supply all matching rows for paginated tables, before slicing. */
export function createExcelWorkbook({ table, headers, rows, title = 'Data' }) {
  const sheet = headers
    ? XLSX.utils.aoa_to_sheet([headers, ...rows])
    : tableWorksheet(table);
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  sheet['!cols'] = Array.from({ length: range.e.c + 1 }, (_, col) => {
    let width = 12;
    for (let row = 0; row <= Math.min(range.e.r, 200); row++) {
      width = Math.max(width, String(sheet[XLSX.utils.encode_cell({ r: row, c: col })]?.v ?? '').length + 2);
    }
    return { wch: Math.min(width, 48) };
  });
  const workbook = XLSX.utils.book_new();
  const sheetName = String(title).replace(/[\\/?*\[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31).replace(/'+$/g, '') || 'Data';
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  return workbook;
}

export function createExcelDownloadButton(getData) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-export btn-export-excel';
  button.textContent = t('table.exportExcel');
  button.title = t('table.excelHint');
  let error;
  button.addEventListener('click', event => {
    event.stopPropagation();
    if (button.disabled) return;
    button.disabled = true;
    error?.remove();
    try {
      const data = getData();
      const workbook = createExcelWorkbook(data);
      const filename = String(data.title || 'Data').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 120) || 'Data';
      XLSX.writeFile(workbook, `${filename}.xlsx`, { compression: true });
    } catch (cause) {
      console.error('[TableExcel]', cause);
      error = document.createElement('span');
      error.className = 'table-excel-error';
      error.setAttribute('role', 'alert');
      error.textContent = t('table.excelError');
      button.after(error);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

/** Place the action outside the scroll area so it stays reachable on mobile. */
export function attachTableExcel(table, { title, getData } = {}) {
  const toolbar = document.createElement('div');
  toolbar.className = 'table-excel-toolbar';
  const name = title || table.caption?.textContent?.trim() || 'Data';
  const button = createExcelDownloadButton(getData || (() => ({ table, title: name })));
  button.setAttribute('aria-label', `${t('table.exportExcel')}: ${name}`);
  toolbar.appendChild(button);
  table.parentElement.before(toolbar);
  return button;
}
