import { randomUUID } from 'node:crypto';
import { authenticated, sessionUser, configured, sameOrigin, sendJson, parseBody } from '../server/dashboardAuth.js';
import { createRedisStore } from '../server/redisStore.js';
import { loadSourceData } from '../server/workbookData.js';
import { createSnapshot } from '../server/snapshot.js';

export function createUpdateHandler({ env = process.env, getStore = () => createRedisStore(env), load = () => loadSourceData(env), now = () => Date.now() } = {}) {
  return async (req, res) => {
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { ok: false }); }
    if (!configured(env)) return sendJson(res, 503, { ok: false, message: 'Akses dashboard belum dikonfigurasi.' });
    if (!authenticated(req, env, now())) return sendJson(res, 401, { ok: false, message: 'Silakan masuk kembali.' });
    if (sessionUser(req, env, now())?.role === 'performax_viewer') return sendJson(res, 403, { ok: false, message: 'Akun ini hanya dapat mengakses Kuponku Performax.' });
    if (!sameOrigin(req) || req.headers['x-dashboard-update'] !== '1') return sendJson(res, 403, { ok: false });
    let action;
    try { action = parseBody(req).action; } catch { return sendJson(res, 400, { ok: false }); }
    if (!['read', 'refresh'].includes(action)) return sendJson(res, 400, { ok: false });
    let store, owner;
    try {
      store = getStore();
      const previous = await store.read();
      if (previous && action === 'read') return sendJson(res, 200, { ok: true, snapshot: previous });
      if (!await store.allow('refresh', 1, 60)) {
        res.setHeader('Retry-After', '60');
        return sendJson(res, 429, { ok: false, message: 'Pembaruan baru saja dijalankan. Tunggu satu menit lalu coba lagi.' });
      }
      const candidate = randomUUID();
      if (!await store.acquire(candidate)) {
        res.setHeader('Retry-After', '5');
        return sendJson(res, 409, { ok: false, message: 'Pembaruan lain sedang berjalan.' });
      }
      owner = candidate;
      const data = await load();
      const snapshot = createSnapshot(data, new Date(now()));
      // A timed-out job cannot overwrite a newer snapshot.
      await store.publish(owner, snapshot);
      return sendJson(res, 200, { ok: true, snapshot });
    } catch (error) {
      console.error('[Dashboard update]', error.message);
      return sendJson(res, 502, { ok: false, message: 'Pembaruan gagal. Data terakhir tetap tersimpan. Silakan coba lagi.' });
    } finally {
      if (owner) await store.release(owner).catch(() => {});
    }
  };
}

export default createUpdateHandler();
