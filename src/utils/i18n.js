import { messages } from './messages.js';

const dictionary = {
  'table.exportExcel': { id: 'Unduh Excel', en: 'Download Excel' },
  'table.excelHint': { id: 'Unduh semua baris sesuai filter dan pencarian tabel (.xlsx)', en: 'Download all rows matching the table filters and search (.xlsx)' },
  'table.excelError': { id: 'Gagal mengunduh Excel. Silakan coba lagi.', en: 'Unable to download Excel. Please try again.' },
  'table.excelUnavailable': { id: 'Tabel belum tersedia.', en: 'The table is not available yet.' },

  // Navigation
  'nav.executive': { id: 'Ringkasan', en: 'Overview' },
  'nav.kpiDetails': { id: 'Rincian KPI', en: 'KPI Details' },
  'nav.channel': { id: 'Kampanye', en: 'Campaign' },
  'nav.outstanding': { id: 'Outstanding', en: 'Outstanding' },
  'nav.deposit': { id: 'Saldo Deposit', en: 'Deposit Balance' },
  'nav.promax': { id: 'Kuponku Performax', en: 'Kuponku Performax' },
  'nav.settlement': { id: 'Kanal', en: 'Channel' },
  'nav.collapse': { id: 'Tutup Menu', en: 'Collapse Menu' },

  // Filters
  'filter.year': { id: 'Tahun', en: 'Year' },
  'filter.allYears': { id: 'Semua Tahun', en: 'All Years' },
  'filter.month': { id: 'Bulan', en: 'Month' },
  'filter.all': { id: 'Semua Status', en: 'All Status' },
  'filter.allMonths': { id: 'Semua Bulan', en: 'All Months' },
  'filter.reset': { id: 'Reset Filter', en: 'Reset Filters' },

  // Months
  'month.jan': { id: 'Januari', en: 'January' },
  'month.feb': { id: 'Februari', en: 'February' },
  'month.mar': { id: 'Maret', en: 'March' },
  'month.apr': { id: 'April', en: 'April' },
  'month.may': { id: 'Mei', en: 'May' },
  'month.jun': { id: 'Juni', en: 'June' },
  'month.jul': { id: 'Juli', en: 'July' },
  'month.aug': { id: 'Agustus', en: 'August' },
  'month.sep': { id: 'September', en: 'September' },
  'month.oct': { id: 'Oktober', en: 'October' },
  'month.nov': { id: 'November', en: 'November' },
  'month.dec': { id: 'Desember', en: 'December' },

  // KPI Cards
  'kpi.revenueUsage': { id: 'Revenue Usage', en: 'Revenue Usage' },
  'kpi.revenueInvoice': { id: 'Revenue Invoice', en: 'Revenue Invoice' },
  'kpi.hpp': { id: 'HPP', en: 'HPP' },
  'kpi.gop': { id: 'GOP', en: 'GOP' },
};

let currentLang = 'id';
try {
  if (localStorage.getItem('appLang') === 'en') currentLang = 'en';
} catch {}

function syncDocumentLanguage() {
  if (typeof document === 'undefined') return;
  document.documentElement?.setAttribute('lang', currentLang);
  document.title = currentLang === 'en' ? 'Aptana — Advertising Dashboard' : 'Aptana — Dashboard Advertising';
}
syncDocumentLanguage();

export function tr(text) {
  const progress = typeof text === 'string' && text.match(/^Mengolah baris ([\d.]+) dari ([\d.]+)…$/);
  if (progress && currentLang === 'en') return `Processing row ${progress[1].replaceAll('.', ',')} of ${progress[2].replaceAll('.', ',')}…`;
  const original = Object.hasOwn(messages, text) ? text : Object.keys(messages).find(key => messages[key] === text) ?? text;
  return currentLang === 'en' ? messages[original] ?? text : original;
}

export function getLocale() {
  return currentLang === 'en' ? 'en-GB' : 'id-ID';
}

export function t(key) {
  if (dictionary[key] && dictionary[key][currentLang]) {
    return dictionary[key][currentLang];
  }
  return key;
}

export function setLanguage(lang) {
  if (lang === 'en' || lang === 'id') {
    currentLang = lang;
    try { localStorage.setItem('appLang', lang); } catch {}
    syncDocumentLanguage();
  }
}

export function getLanguage() {
  return currentLang;
}
