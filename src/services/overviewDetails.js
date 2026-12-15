import { applyFilters, filterHppRows } from './metricsCalculator.js';
import { filterChannelUsageRows } from './channelMetrics.js';
import { normalizeMonth } from './dataTransformer.js';

export function periodKey(row) {
  const year = Number(row.year);
  const month = Number(row.month);
  return year > 0 && month >= 1 && month <= 12
    ? `${year}-${String(month).padStart(2, '0')}` : '';
}

export const sumRows = (rows, key) => rows.reduce((sum, row) => sum + (row[key] || 0), 0);

/** Use exactly the same source selection, dates and amount fields as the cards. */
export function computeOverviewDetails(rekap = [], hpp = [], filters = {}, channels = {}) {
  const sources = filterChannelUsageRows({ ...channels, rekap }, { year: filters.year, months: filters.months });
  const usage = [];
  for (const [source, channel, amount] of [
    ['kuponkuUsageRows', 'Kuponku', 'amount'], ['sms', 'SMS', 'total'],
    ['medsos', 'Medsos', 'total_usage'], ['waba', 'WABA', 'total_price'],
  ]) {
    for (const row of sources[source]) usage.push({
      year: row.year, month: row.month, period: periodKey(row), channel,
      brand: row.brand, merchant: row.nama_perusahaan || row.nama_merchant,
      invoice: row.invoice, sales: row.sales, payment_method: row.payment_method,
      amount: row[amount] || 0,
    });
  }
  return {
    usage,
    invoice: applyFilters(rekap, filters),
    hpp: filterHppRows(hpp, filters).map(row => {
      const normalized = { ...row, year: Number(row.tahun), month: normalizeMonth(row.bulan || '') };
      return { ...normalized, period: periodKey(normalized) };
    }),
  };
}

/** Empty period means all; unknown dates stay visible as their own explicit bucket. */
export function selectDetailRows(rows, period = '', subproduct = '') {
  return rows.filter(row => (!period || (row.period || 'unknown') === period)
    && (!subproduct || (row.sub_product || 'unknown') === subproduct));
}

export function aggregateOverviewDetails(usage, hpp, groupBy = 'month') {
  const groups = new Map();
  const add = (row, metric, amount) => {
    const key = groupBy === 'subproduct' ? row.sub_product || ''
      : groupBy === 'year' ? String(row.year || '') : row.period;
    if (!groups.has(key)) groups.set(key, { key, usage: 0, hpp: 0, gop: 0 });
    groups.get(key)[metric] += amount || 0;
  };
  for (const row of usage) add(row, 'usage', row.amount);
  for (const row of hpp) add(row, 'hpp', row.hpp);
  return [...groups.values()].sort((a, b) => a.key ? b.key ? a.key.localeCompare(b.key) : -1 : 1)
    .map(row => ({ ...row, gop: row.usage - row.hpp }));
}
