import { filterChannelUsageRows } from './channelMetrics.js';
import { applyFilters } from './metricsCalculator.js';
import { normalizeSalesName } from './salesNames.js';

const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ');
const normalize = value => clean(value).toLowerCase();

/** Keep source-specific dates and amounts identical to the Overview totals. */
export function computeSalesRevenue(channelData = {}, filters = {}) {
  const period = { year: filters.year, months: filters.months };
  const sources = filterChannelUsageRows(channelData, period);
  const invoices = applyFilters(channelData.rekap ?? [], period);
  const salesOptions = new Map();
  for (const rows of [...Object.values(sources), invoices]) {
    for (const row of rows) {
      const sales = normalizeSalesName(row.sales);
      if (sales && !salesOptions.has(normalize(sales))) {
        salesOptions.set(normalize(sales), sales);
      }
    }
  }

  const groups = new Map();
  function add(row, metric, amount) {
    const sales = normalizeSalesName(row.sales);
    const key = normalize(sales);
    if (!groups.has(key)) groups.set(key, {
      sales: salesOptions.get(key) || sales,
      revenueUsage: 0, revenueInvoice: 0, usageCount: 0, invoiceCount: 0,
    });
    const group = groups.get(key);
    group[metric] += amount || 0;
    group[metric === 'revenueUsage' ? 'usageCount' : 'invoiceCount']++;
  }
  for (const [source, amount] of Object.entries({ kuponkuUsageRows: 'amount', sms: 'total', medsos: 'total_usage', waba: 'total_price' })) {
    for (const row of sources[source]) add(row, 'revenueUsage', row[amount]);
  }
  for (const row of invoices) add(row, 'revenueInvoice', row.revenue_dpp);
  return {
    salesOptions: [...salesOptions.values()].sort((a, b) => a.localeCompare(b, 'id')),
    rows: [...groups.values()].sort((a, b) => !a.sales ? 1 : !b.sales ? -1 : a.sales.localeCompare(b.sales, 'id')),
  };
}

export function searchSalesRevenue(rows, query, unassignedLabel = 'Tanpa sales') {
  const search = normalize(normalizeSalesName(query) || query);
  // An exact name chosen from suggestions must not include similarly named sales.
  const exact = search && rows.some(row => normalize(row.sales) === search);
  return rows.filter(row => !search || (exact
    ? normalize(row.sales) === search
    : normalize(row.sales || unassignedLabel).includes(search)));
}

/** An empty selection means all sales; an empty name selects unassigned rows. */
export function filterSalesRevenue(rows, selectedSales = []) {
  if (!selectedSales.length) return rows;
  const selected = new Set(selectedSales.map(name => normalize(normalizeSalesName(name))));
  return rows.filter(row => selected.has(normalize(normalizeSalesName(row.sales))));
}
