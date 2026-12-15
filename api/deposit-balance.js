import { authenticated, sessionUser, sendJson } from '../server/dashboardAuth.js';
import { loadDepositData } from '../server/depositData.js';

export function createDepositHandler({ env = process.env, authorize = req => authenticated(req, env), load = () => loadDepositData(env), now = () => Date.now(), store = null } = {}) {
  let cached = null;
  let pending = null;
  const maxAge = 5 * 60 * 1000;
  return async (req, res) => {
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return sendJson(res, 405, { ok: false }); }
    if (!authorize(req)) return sendJson(res, 401, { ok: false, message: 'Silakan masuk kembali.' });
    if (sessionUser(req, env)?.role === 'performax_viewer') return sendJson(res, 403, { ok: false, message: 'Akun ini hanya dapat mengakses Kuponku Performax.' });
    try {
      const refresh = new URL(req.url || '/', 'http://localhost').searchParams.get('refresh') === '1';
      if (!cached && store) cached = await store.read();
      if (!refresh && cached && store) {
        const stale = now() - cached.time >= maxAge;
        return sendJson(res, 200, { ok: true, ...cached.data, stale, ...(stale ? { message: 'Menampilkan saldo tersimpan. Klik Perbarui Saldo Deposit untuk mengambil data terbaru.' } : {}) });
      }
      if (!refresh && cached && now() - cached.time < maxAge) return sendJson(res, 200, { ok: true, ...cached.data });
      if (!pending) {
        pending = Promise.resolve().then(load).then(async rows => {
          const time = now();
          cached = { time, data: { rows, updatedAt: new Date(time).toISOString() } };
          if (store) await store.write(cached).catch(() => console.warn('[Deposit] Could not persist local snapshot.'));
          return cached.data;
        }).finally(() => { pending = null; });
      }
      return sendJson(res, 200, { ok: true, ...await pending });
    } catch (error) {
      const message = error.name === 'TimeoutError' ? 'Pengambilan Saldo Deposit dari Account Balances melewati batas waktu. Data lengkap belum tersedia. Silakan coba lagi.' : null;
      const messages = ['Pagination Account Balances tidak konsisten: akun berulang. Periksa urutan data pada API.', 'Token Account Balances ditolak. Periksa token dan izin akses.', 'Respons Account Balances tidak valid atau tidak lengkap.', 'Data Account Balances tidak valid: periksa ID, unit bisnis, nominal, dan mata uang IDR.', 'Sumber Saldo Deposit belum dikonfigurasi.', 'URL Account Balances tidak valid.', 'Data Saldo Deposit melebihi batas pengambilan.'];
      const detail = message || (messages.includes(error.message) ? error.message : 'Gagal mengambil Saldo Deposit dari Account Balances.');
      if (cached) return sendJson(res, 200, { ok: true, ...cached.data, stale: true, message: detail });
      return sendJson(res, 502, { ok: false, message: detail });
    }
  };
}

export default createDepositHandler();
