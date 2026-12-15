import { getLocale, getLanguage } from './i18n.js';
/**
 * Display Formatting Utilities
 * IDR currency, compact numbers, percentages, dates, deltas.
 */

/**
 * Format number as full IDR currency: Rp 1.250.000
 */
export function formatIDR(value) {
  if (value === null || value === undefined) return 'Rp 0';
  const num = Number(value);
  if (isNaN(num)) return 'Rp 0';

  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(Math.round(num));
  const formatted = abs
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, getLanguage() === 'en' ? ',' : '.');

  return `${sign}Rp ${formatted}`;
}

/**
 * Format number as compact IDR: Rp 1,2M / Rp 500Jt / Rp 2,5T
 */
export function formatCompact(value) {
  if (value === null || value === undefined) return 'Rp 0';
  const num = Number(value);
  if (isNaN(num)) return 'Rp 0';

  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (getLanguage() === 'en') {
    const unit = abs >= 1e12 ? [1e12, 'T'] : abs >= 1e9 ? [1e9, 'B'] : abs >= 1e6 ? [1e6, 'M'] : abs >= 1e3 ? [1e3, 'K'] : [1, ''];
    return `${sign}Rp ${unit[0] === 1 ? Math.round(abs) : (abs / unit[0]).toFixed(unit[0] === 1e3 ? 0 : 1)}${unit[1]}`;
  }

  if (abs >= 1e12) {
    return `${sign}Rp ${(abs / 1e12).toFixed(1).replace('.', ',')}T`;
  }
  if (abs >= 1e9) {
    return `${sign}Rp ${(abs / 1e9).toFixed(1).replace('.', ',')}M`;
  }
  if (abs >= 1e6) {
    return `${sign}Rp ${(abs / 1e6).toFixed(1).replace('.', ',')}Jt`;
  }
  if (abs >= 1e3) {
    return `${sign}Rp ${(abs / 1e3).toFixed(0)}Rb`;
  }
  return `${sign}Rp ${Math.round(abs)}`;
}

/**
 * Format a percentage: 45.32 → "45,3%"
 */
export function formatPercent(value, decimals = 1) {
  if (value === null || value === undefined) return '0%';
  return `${Number(value).toFixed(decimals).replace('.', getLanguage() === 'en' ? '.' : ',')}%`;
}

/**
 * Format ISO date to human-readable: "2025-01-15" → "15 Jan 2025"
 */
export function formatDate(isoString) {
  if (!isoString) return '—';
  const parts = String(isoString).substring(0, 10).split('-');
  if (parts.length !== 3) return isoString;
  const [yyyy, mm, dd] = parts;
  return `${parseInt(dd)} ${getMonthShort(parseInt(mm))} ${yyyy}`;
}

/**
 * Format number with thousand separators.
 */
export function formatNumber(value) {
  if (value === null || value === undefined) return '0';
  return Math.round(Number(value))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, getLanguage() === 'en' ? ',' : '.');
}

/**
 * Get month label from month number.
 */
export function getMonthName(month) {
  if (month >= 1 && month <= 12) return new Intl.DateTimeFormat(getLocale(), { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2025, month - 1, 1)));
  const names = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return names[month] || '';
}

/**
 * Get short month label.
 */
export function getMonthShort(month) {
  if (getLanguage() === 'en') return ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month] || '';
  const names = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return names[month] || '';
}
