const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toUpperCase();

/** Usage has its own date per source, independent of campaign END DATE. */
export function getKuponkuUsageRows(kuponku = [], rekap = []) {
  const rows = [];
  const add = (row, kind, date, amount) => {
    rows.push({
      brand: row.brand,
      invoice: row.invoice,
      provider: row.provider || '',
      nama_perusahaan: row.nama_perusahaan || row.nama_merchant,
      payment_method: { creditLimit: 'CREDIT LIMIT', prepaid: 'PREPAID', deposit: 'DEPOSIT' }[kind],
      sales: row.sales,
      kind,
      amount: amount || 0,
      year: date ? Number(date.slice(0, 4)) : null,
      month: date ? Number(date.slice(5, 7)) : null,
    });
  };
  for (const row of rekap) {
    if (normalize(row.type) === 'CREDIT LIMIT') {
      add(row, 'creditLimit', row.date_invoice, row.revenue_dpp);
    }
  }
  for (const row of kuponku) {
    const method = normalize(row.payment_method);
    if (method === 'PREPAID') add(row, 'prepaid', row.tanggal_usage, row.budget);
    if (method === 'DEPOSIT') add(row, 'deposit', row.tanggal_usage, row.nominal);
  }
  return rows;
}

export function calcKuponkuUsageKpis(rows) {
  const totals = { total: 0, creditLimit: 0, prepaid: 0, deposit: 0 };
  for (const row of rows) {
    totals[row.kind] += row.amount;
    totals.total += row.amount;
  }
  return totals;
}
