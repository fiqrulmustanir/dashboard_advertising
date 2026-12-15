import * as XLSX from 'xlsx';

export const normalizeHeader = value => String(value ?? '').trim().toLowerCase()
  .replace(/[\s.\/]+/g, '_').replace(/[^\w_]/g, '');

// Each group is a required field, with explicitly supported alternative names.
export const sheetHeaders = {
  'REKAP REVENUE & OS ADV 2025': ['invoice', 'date_invoice', ['revenue_dpp', 'revanue_dpp']],
  'USAGE ADV 2025': ['tahun', 'bulan', 'usage'],
  HPP: ['tahun', 'bulan', 'hpp'],
  Kuponku: ['brand', 'payment_method', 'end_date'],
  'SUMMARY KUPONKU': [['bulan', 'month'], ['operator', 'tsel_campaign', 'tsel_campaigns', 'tsel_jumlah_campaign']],
  'BELUM ADA REPORT': ['brand', 'end_date', 'report_sistem'],
  'BAK CAMPAIGN': ['brand', 'start_date', 'end_date'],
};

export function findHeaderRow(rows, required, label, cellValue = value => value) {
  const index = rows.findIndex(row => {
    const names = new Set((row || []).map(value => normalizeHeader(cellValue(value))));
    return required.every(field => (Array.isArray(field) ? field : [field]).some(name => names.has(name)));
  });
  if (index < 0) throw new Error(`Header ${label} tidak ditemukan: ${required.map(field => [].concat(field).join('/')).join(', ')}.`);
  return index;
}

export function readWorksheet(worksheet, label, required = sheetHeaders[label], options = {}) {
  if (!worksheet || !worksheet['!ref']) return [];
  if (!required) throw new Error(`Definisi header ${label} belum tersedia.`);
  const preview = XLSX.utils.sheet_to_json(worksheet, { header: 1, range: 0, raw: true, defval: null, blankrows: true });
  const headerRow = findHeaderRow(preview, required, label);
  return XLSX.utils.sheet_to_json(worksheet, { range: headerRow, raw: true, defval: null, ...options })
    .map(row => {
      const result = Object.fromEntries(Object.entries(row).map(([key, value]) => [normalizeHeader(key), value]));
      Object.defineProperty(result, '__rowNum__', { value: row.__rowNum__ });
      return result;
    });
}
