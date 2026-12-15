import { getKuponkuUsageRows, calcKuponkuUsageKpis } from './kuponkuUsage.js';

function applyChannelFilters(data, filters = {}) {
  return data.filter(row => {
    if (filters.year && row.year !== filters.year) return false;
    if (filters.months && filters.months.length > 0 && !filters.months.includes(row.month)) return false;
    if (filters.brand && filters.brand.trim() !== '') {
      const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
      const q = normalize(filters.brand);
      const matches = filters.brandMatch === 'exact'
        ? normalize(row.brand) === q
        : normalize(row.brand).includes(q);
      if (!matches) return false;
    }
    return true;
  });
}

function countCampaignRows(rows) {
  return rows.filter(row => row.date || row.nama_perusahaan || row.start_date).length;
}

export function calcMedsosChannelKpis(rows) {
  return {
    campaigns: countCampaignRows(rows),
    usage: rows.reduce((sum, row) => sum + (row.total_usage || 0), 0),
  };
}

export function calcSmsChannelKpis(rows) {
  return rows.reduce((totals, row) => {
    totals.hpp += row.hpp || 0;
    totals.usage += row.total || 0;
    totals.order += row.sms_order || 0;
    totals.komersil += row.sms_komersil || 0;
    return totals;
  }, { hpp: 0, usage: 0, order: 0, komersil: 0 });
}

export function calcWabaChannelKpis(rows) {
  const totals = { usage: 0, impression: 0, sent: 0, campaigns: 0 };
  for (const row of rows) {
    totals.usage += row.total_price || 0;
    totals.impression += row.impression || 0;
    totals.sent += row.terkirim_sistem || 0;
  }
  totals.campaigns = countCampaignRows(rows);
  return totals;
}

export function calcKuponkuChannelKpis(rows) {
  const totals = rows.reduce((result, row) => {
    result.redeem += row.report_sistem || 0;
    result.broadcast += row.broadcast_success || 0;
    result.sms += row.jumlah_sms || 0;
    result.bak += row.bak || 0;
    result.nominal += row.nominal || 0;
    return result;
  }, { redeem: 0, broadcast: 0, sms: 0, bak: 0, nominal: 0 });
  return { ...totals, conversionRate: totals.broadcast > 0 ? totals.redeem / totals.broadcast * 100 : 0 };
}

export function getCurrentStatusPeriod(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Makassar', year: 'numeric', month: 'numeric' }).formatToParts(now);
  return { year: Number(parts.find(part => part.type === 'year').value), month: Number(parts.find(part => part.type === 'month').value) };
}

export function calcKuponkuStatusSummary(rows, period = getCurrentStatusPeriod(), reportRange = null, bakRange = null) {
  if (!Number.isInteger(period.year) || !Number.isInteger(period.month) || period.month < 1 || period.month > 12) {
    throw new RangeError('Periode ringkasan status tidak valid.');
  }
  const { year, month } = period;
  const selectedMonth = `${year}-${String(month).padStart(2, '0')}`;
  const range = reportRange ?? { start: selectedMonth, end: selectedMonth };
  const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  if (!validMonth(range.start) || !validMonth(range.end) || range.start > range.end) {
    throw new RangeError('Rentang bulan Belum Ada Report tidak valid.');
  }
  const bRange = bakRange ?? { start: selectedMonth, end: selectedMonth };
  if (!validMonth(bRange.start) || !validMonth(bRange.end) || bRange.start > bRange.end) {
    throw new RangeError('Rentang bulan BAK tidak valid.');
  }
  const result = { year, month, belumAdaReport: 0, bak: 0, finance: 0, client: 0, portal: 0, unclassified: 0 };
  const amount = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  for (const row of rows) {
    const status = String(row.status || '').trim().toUpperCase();
    const endDate = String(row.end_date || '');
    const endMonth = endDate.slice(0, 7);
    if (status === 'NONE' && validMonth(endMonth) && endMonth >= range.start && endMonth <= range.end) {
      result.belumAdaReport += amount(row.report_sistem) * 5000;
    }
    if (status !== 'BAK' || !validMonth(endMonth) || endMonth < bRange.start || endMonth > bRange.end) continue;
    const nominal = amount(row.nominal);
    result.bak += nominal;
    const approval = String(row.status_approval_bak || '').trim().toUpperCase();
    if (approval === 'FINANCE') result.finance += nominal;
    else if (approval === 'CLIENT') result.client += nominal;
    else if (approval === 'PORTAL') result.portal += nominal;
    else result.unclassified += nominal;
  }
  return result;
}

export function filterChannelUsageRows(channelData, filters) {
  const kuponkuUsageRows = applyChannelFilters(
    getKuponkuUsageRows(channelData.kuponkuChannel ?? channelData.kuponku, channelData.rekap),
    { ...filters, brand: filters.kuponkuBrand ?? filters.brand },
  );
  const sms = applyChannelFilters(channelData.sms ?? [], filters);
  const medsosCompany = String(filters.medsosCompany || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const medsos = applyChannelFilters(channelData.medsos ?? [], { ...filters, brand: '' }).filter(row =>
    !medsosCompany || String(row.nama_perusahaan || '').trim().replace(/\s+/g, ' ').toLowerCase() === medsosCompany,
  );
  // WABA has a company slicer independent of the other channels' BRAND slicer.
  const company = String(filters.company || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const waba = applyChannelFilters(channelData.waba ?? [], { ...filters, brand: '' }).filter(row =>
    !company || String(row.nama_perusahaan || '').trim().replace(/\s+/g, ' ').toLowerCase() === company,
  );

  return { kuponkuUsageRows, sms, medsos, waba };
}

export function calcChannelUsageTotals(channelData = {}, filters = {}) {
  const { kuponkuUsageRows, sms, medsos, waba } = filterChannelUsageRows(channelData, filters);
  const byChannel = {
    kuponku: calcKuponkuUsageKpis(kuponkuUsageRows).total,
    waba: calcWabaChannelKpis(waba).usage,
    medsos: calcMedsosChannelKpis(medsos).usage,
    sms: calcSmsChannelKpis(sms).usage,
  };
  return {
    byChannel,
    total: Object.values(byChannel).reduce((sum, usage) => sum + usage, 0),
    rowCount: kuponkuUsageRows.length + waba.length + medsos.length + sms.length,
  };
}

export function computeChannelMetrics(channelData, filters = {}) {
  const kuponku = applyChannelFilters(channelData.kuponkuChannel ?? channelData.kuponku ?? [],
    { ...filters, brand: filters.kuponkuBrand ?? filters.brand });
  const { kuponkuUsageRows, sms, medsos, waba } = filterChannelUsageRows(channelData, filters);

  return {
    kuponkuUsage: calcKuponkuUsageKpis(kuponkuUsageRows),
    kuponkuUsageRows,
    filteredKuponku: kuponku,
    allKuponku: channelData.kuponkuChannel ?? channelData.kuponku ?? [],
    filteredSms: sms,
    filteredMedsos: medsos,
    filteredWaba: waba,
  };
}
