import * as XLSX from 'xlsx';
import { parseDate, parseNumber } from './dataTransformer.js';

const normalize = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// Match explicit column names; never infer a monetary balance from OVERDUE.
const fields = {
  company: ['NAMA MERCHANT'],
  brand: ['NAMA BRAND', 'BRAND'], sales: ['SALES'], date: ['INVOICE DATE', 'DATE', 'TANGGAL'], dueDate: ['DUE DATE'], paymentDate: ['TGL BAYAR'],
  overdue: ['OVERDUE'], amount: ['GRAND TOTAL'],
  invoice: ['NAMA INVOICE'], tax: ['JENIS PAJAK'], dpp: ['NILAI INVOICE DPP', 'NILAI INVOICE (DPP'],
  ppn: ['NILAI PPN'], pph: ['NILAI PPH 23'], status: ['STATUS'],
};
function readTable(workbook, required) {
  const matches = [];
  for (const name of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: null, raw: true });
    for (let index = 0; index < rows.length; index++) {
      const headers = rows[index].map(normalize);
      const columns = Object.fromEntries(Object.entries(fields).map(([key, aliases]) => [key, aliases.map(a => headers.indexOf(normalize(a))).find(index => index >= 0) ?? -1]));
      if (required.every(key => columns[key] >= 0)) {
        matches.push({ name, rows: rows.slice(index + 1), columns });
        break;
      }
    }
  }
  if (matches.length !== 1) throw new Error(`Struktur workbook Outstanding perlu diperiksa: tabel ${required.join(', ')} tidak ditemukan secara unik.`);
  const { rows, columns } = matches[0];
  return rows.filter(row => row.some(v => v !== null && v !== '') && !row.some(v => /^(GRANDTOTAL|SUBTOTAL|TOTAL)$/.test(normalize(v))))
    .map(row => Object.fromEntries(Object.entries(columns).map(([key, index]) => [key, index < 0 ? null : row[index]])));
}
export function parseOutstandingWorkbook(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] !== 80 || bytes[1] !== 75) throw new Error('Sumber Outstanding bukan file XLSX; periksa izin unduh SharePoint.');
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: false });
  const outstanding = readTable(workbook, ['company', 'brand', 'sales', 'date', 'overdue', 'status']);
  const bupot = readTable(workbook, ['sales', 'invoice', 'tax', 'dpp', 'ppn', 'pph', 'paymentDate']);
  return {
    // Workbook OVERDUE = due date - today: late invoices have negative values.
    outstanding: outstanding.filter(r => r.brand && parseNumber(r.overdue) <= -60 && String(r.status ?? '').trim().toUpperCase() !== 'DONE')
      .map(r => ({ company: String(r.company ?? '').trim(), brand: String(r.brand), sales: String(r.sales ?? ''), date: parseDate(r.date), dueDate: parseDate(r.dueDate), overdue: String(r.overdue ?? ''), status: String(r.status ?? '').trim(), amount: r.amount == null ? null : parseNumber(r.amount) })),
    bupot: bupot.filter(r => r.invoice).map(r => ({ sales: String(r.sales ?? ''), invoice: String(r.invoice), tax: String(r.tax ?? ''), date: parseDate(r.paymentDate), paymentDate: parseDate(r.paymentDate), dpp: parseNumber(r.dpp), ppn: parseNumber(r.ppn), pph: parseNumber(r.pph) })),
  };
}
export async function fetchOutstandingData() {
  try {
    const response = await fetch('/data_outstanding.xlsx', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Workbook Outstanding belum tersedia (HTTP ${response.status}).`);
    return parseOutstandingWorkbook(await response.arrayBuffer());
  } catch (error) {
    return { outstanding: [], bupot: [], outstandingError: error.message };
  }
}
