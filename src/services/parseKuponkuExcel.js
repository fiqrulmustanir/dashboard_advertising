import * as XLSX from 'xlsx';
import { transformKuponkuData } from './dataTransformer.js';
import { findHeaderRow } from './worksheetHeaders.js';

const needed = new Set(['date', 'tanggal', 'merchant_name', 'brand', 'total_success_broadcast', 'total_success_redeem', 'total_broadcast', 'jumlah_sms']);
const normalize = value => String(value).trim().toLowerCase().replace(/[\s.\/]+/g, '_').replace(/[^\w_]/g, '');

export function parseKuponkuExcel(buffer, onProgress = () => {}, { aggregate = false } = {}) {
  onProgress('Membaca sheet Report Daily…');
  const workbook = XLSX.read(buffer, {
    type: 'array', dense: true, cellDates: false, sheets: ['Report Daily'],
    cellText: false, cellHTML: false, cellFormula: false, cellStyles: false,
  });
  const sheet = workbook.Sheets['Report Daily'];
  if (!sheet) throw new Error('Sheet Report Daily tidak ditemukan pada Excel Kuponku.');
  if (!sheet['!ref']) return [];
  const headerRow = findHeaderRow(sheet,
    [['date', 'tanggal'], ['merchant_name', 'brand'], 'total_success_broadcast', 'total_success_redeem'], 'Report Daily', cell => cell?.v);
  const headers = sheet[headerRow] || [];
  const seen = new Map();
  const columns = [];
  headers.forEach((cell, index) => {
    const name = String(cell?.v ?? '__EMPTY');
    const count = seen.get(name) || 0;
    seen.set(name, count + 1);
    const key = normalize(count ? name + '_' + count : name);
    if (needed.has(key)) columns.push({ index, key });
  });
  if (!columns.length) throw new Error('Kolom data Report Daily tidak dikenali.');
  const keys = new Set(columns.map(column => column.key));
  if (!(keys.has('date') || keys.has('tanggal')) || !(keys.has('merchant_name') || keys.has('brand'))
      || !keys.has('total_success_broadcast') || !keys.has('total_success_redeem')) {
    throw new Error('Kolom wajib Report Daily tidak lengkap.');
  }
  const result = [];
  const grouped = new Map();
  const end = XLSX.utils.decode_range(sheet['!ref']).e.r;
  for (let rowIndex = headerRow + 1; rowIndex <= end; rowIndex++) {
    const cells = sheet[rowIndex];
    if (!cells?.some(cell => cell && cell.t !== 'z' && cell.v != null)) continue;
    const row = {};
    for (const { index, key } of columns) {
      const cell = cells[index];
      row[key] = cell?.t === 'e' ? null : cell?.v ?? null;
    }
    const record = transformKuponkuData([row])[0];
    if (!aggregate) result.push(record);
    else if (record.tanggal && record.brand) {
      const key = JSON.stringify([record.tanggal, record.brand]);
      const previous = grouped.get(key);
      if (!previous) grouped.set(key, record);
      else for (const field of ['broadcast_success', 'redeem', 'jumlah_sms', 'report_sistem']) previous[field] += record[field];
    }
    if (rowIndex % 25000 === 0) onProgress('Mengolah baris ' + rowIndex.toLocaleString('id-ID') + ' dari ' + end.toLocaleString('id-ID') + '…');
  }
  return aggregate ? [...grouped.values()] : result;
}
