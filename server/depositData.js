// Account Balances API: Bearer authentication, business unit, and page/limit.
export async function loadDepositData(env = process.env, fetchImpl = fetch) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await loadAllPages(env, fetchImpl); }
    catch (error) { if (error.code !== 'DUPLICATE_ACCOUNT' || attempt === 2) throw error; }
  }
}

async function loadAllPages(env, fetchImpl) {
  const endpoint = env.ACCOUNT_BALANCES_API_URL?.trim();
  const token = env.ACCOUNT_BALANCES_API_TOKEN?.trim();
  const unit = env.ACCOUNT_BALANCES_BUSINESS_UNIT?.trim() || 'Advertising';
  // Live endpoint omits currency; the documented currency is IDR.
  const defaultCurrency = env.ACCOUNT_BALANCES_CURRENCY?.trim() || 'IDR';
  if (!endpoint || !token) throw new Error('Sumber Saldo Deposit belum dikonfigurasi.');
  let base;
  try { base = new URL(endpoint); } catch { throw new Error('URL Account Balances tidak valid.'); }
  if (base.protocol !== 'https:' || base.username || base.password || base.hash) throw new Error('URL Account Balances tidak valid.');
  const rows = [], seen = new Set();
  const signal = AbortSignal.timeout(240000);
  for (let page = 1; page <= 1000; page++) {
    const url = new URL(base);
    url.searchParams.set('business_unit', unit);
    url.searchParams.set('page', String(page));
    url.searchParams.set('limit', '100');
    const response = await fetchImpl(url.toString(), {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    });
    if ([401, 403].includes(response.status)) throw new Error('Token Account Balances ditolak. Periksa token dan izin akses.');
    if (!response.ok) throw new Error('Gagal mengambil Saldo Deposit dari Account Balances.');
    const data = await response.json();
    if (data.status !== 'success' || !Array.isArray(data.data) || data.pagination?.page !== page ||
      !Number.isInteger(data.pagination.limit) || data.pagination.limit < 1 || data.pagination.limit > 100 ||
      data.pagination.rows_returned !== data.data.length || data.data.length > data.pagination.limit) {
      throw new Error('Respons Account Balances tidak valid atau tidak lengkap.');
    }
    for (const record of data.data) {
      const id = String(record.accountId ?? record.account_id ?? '').trim();
      const name = record.account_name;
      const raw = record.current_balance ?? record.balance;
      const currency = record.currency ?? defaultCurrency;
      const amount = typeof raw === 'number' ? raw : typeof raw === 'string' && /^-?\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : NaN;
      if (seen.has(id)) {
        const error = new Error('Pagination Account Balances tidak konsisten: akun berulang. Periksa urutan data pada API.');
        error.code = 'DUPLICATE_ACCOUNT'; throw error;
      }
      if (!id || typeof name !== 'string' || !name.trim() || !Number.isFinite(amount) || record.business_unit !== unit || currency !== 'IDR') {
        throw new Error('Data Account Balances tidak valid: periksa ID, unit bisnis, nominal, dan mata uang IDR.');
      }
      seen.add(id);
      rows.push({ accountId: id, mid: String(record.mid ?? '').trim(), brand: name.trim(), accountBrand: record.account_brand ?? null, amount, currency, businessUnit: record.business_unit, sourceUpdatedAt: record.last_updated ?? null, lastTransactionAt: record.last_transaction_date ?? null, lastTopupAt: record.last_topup_date ?? null });
    }
    if (data.data.length < data.pagination.limit) return rows;
  }
  throw new Error('Data Saldo Deposit melebihi batas pengambilan.');
}
