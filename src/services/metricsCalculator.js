import { normalizeMonth } from './dataTransformer.js';
import { calcChannelUsageTotals } from './channelMetrics.js';

export function applyFilters(data, filters = {}) {
  return data.filter(row => {
    if (filters.year && row.year !== filters.year) return false;
    if (filters.months && filters.months.length > 0 && !filters.months.includes(row.month)) return false;
    if (filters.brand && filters.brand.trim() !== '') {
      const q = filters.brand.trim().toLowerCase();
      const matchBrand = (row.brand || '').toLowerCase().includes(q);
      const matchMerchant = (row.nama_merchant || '').toLowerCase().includes(q);
      const matchCompany = (row.nama_perusahaan || '').toLowerCase().includes(q);
      if (!matchBrand && !matchMerchant && !matchCompany) return false;
    }
    if (filters.subProducts && filters.subProducts.length > 0 && !filters.subProducts.includes(row.sub_produk)) return false;
    if (filters.paymentStatus && filters.paymentStatus !== 'All') {
      if (filters.paymentStatus === 'Paid' && row.status_payment !== 'PAID') return false;
      if (filters.paymentStatus === 'Outstanding' && row.status_payment === 'PAID') return false;
    }
    return true;
  });
}

export function filterHppRows(hppData = [], filters = {}) {
  return hppData.filter(row => {
    if (filters.year && parseInt(String(row.tahun), 10) !== parseInt(String(filters.year), 10)) return false;
    if (filters.months && filters.months.length > 0) {
      const monthIdx = normalizeMonth(row.bulan || '');
      if (!monthIdx || !filters.months.includes(monthIdx)) return false;
    }
    return true;
  });
}

export function computeAllMetrics(rekapData, hppData, filters = {}, channelData = {}) {
  const filtered = applyFilters(rekapData, filters);
  const revenueInvoice = filtered.reduce((sum, row) => sum + (row.revenue_dpp || 0), 0);

  // Overview totals all channels for its period; per-tab brand/company selections stay local.
  const usage = calcChannelUsageTotals({ ...channelData, rekap: rekapData }, {
    year: filters.year,
    months: filters.months,
  });
  const revenueUsage = usage.total;
  const filteredHpp = filterHppRows(hppData, filters);
  const totalHPP = filteredHpp.reduce((sum, row) => sum + (row.hpp || 0), 0);
  const gop = revenueUsage - totalHPP;
  const gopMargin = revenueUsage === 0 ? 0 : (gop / revenueUsage) * 100;

  return {
    revenueInvoice,
    revenueUsage,
    totalHPP,
    gop,
    gopMargin,
    revenueInvoiceRowCount: filtered.length,
    revenueUsageRowCount: usage.rowCount,
    hppRowCount: filteredHpp.length,
    filteredData: filtered,
  };
}
