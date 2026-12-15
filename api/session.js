import { sessionUser, configured, sameOrigin, sendJson, parseBody, sessionCookie, clearSessionCookie, authenticateUser } from '../server/dashboardAuth.js';
import { createRedisStore } from '../server/redisStore.js';

export function createSessionHandler({ env = process.env, getStore = () => createRedisStore(env) } = {}) {
  return async (req, res) => {
    if (!['GET', 'POST', 'DELETE'].includes(req.method)) { res.setHeader('Allow', 'GET, POST, DELETE'); return sendJson(res, 405, { ok: false }); }
    if (!configured(env)) return sendJson(res, 503, { ok: false, message: 'Akses dashboard belum dikonfigurasi.' });
    if (req.method === 'GET') {
      const user = sessionUser(req, env);
      return sendJson(res, user ? 200 : 401, { ok: Boolean(user), ...(user ? { user } : {}) });
    }
    if (!sameOrigin(req)) return sendJson(res, 403, { ok: false });
    if (req.method === 'DELETE') { res.setHeader('Set-Cookie', clearSessionCookie()); return sendJson(res, 200, { ok: true }); }
    try {
      const ip = req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
      if (!await getStore().allow(`login:${ip}`, 5, 300)) {
        res.setHeader('Retry-After', '300');
        return sendJson(res, 429, { ok: false, message: 'Terlalu banyak percobaan. Coba lagi dalam lima menit.' });
      }
      let body;
      try { body = parseBody(req); } catch { return sendJson(res, 400, { ok: false, message: 'Permintaan tidak valid.' }); }
      
      const auth = authenticateUser(body.username, body.password, env);
      if (!auth) {
        return sendJson(res, 401, { ok: false, message: 'ID Pengguna atau Kata sandi tidak sesuai.' });
      }

      res.setHeader('Set-Cookie', sessionCookie(env, Date.now(), auth));
      const user = auth;
      return sendJson(res, 200, { ok: true, user });
    } catch {
      return sendJson(res, 503, { ok: false, message: 'Layanan login belum tersedia. Hubungi administrator.' });
    }
  };
}

export default createSessionHandler();
