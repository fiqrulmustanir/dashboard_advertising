import { execFile } from 'node:child_process';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { authenticateUser } from './dashboardAuth.js';
import { loadEnv } from 'vite';
import { createDepositHandler } from '../api/deposit-balance.js';
import { createLocalDepositCache } from './depositCache.js';
import { createPromaxHandler } from '../api/kuponku-promax.js';
import { syncFailureMessage } from './syncFailure.js';

export function createManualSyncMiddleware(root, execute = execFile, env = process.env) {
  let running = null;
  const sessions = new Map();
  const tokenFor = req => String(req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith('aptana_session='))?.slice('aptana_session='.length);
  const userFor = req => {
    const token = tokenFor(req);
    const session = sessions.get(token);
    if (!session || session.expires <= Date.now()) { sessions.delete(token); return null; }
    return session.user;
  };
  const promax = createPromaxHandler({ env, authorize: req => Boolean(userFor(req)) });
  const deposit = createDepositHandler({ env, store: createLocalDepositCache(root, env), authorize: req => Boolean(userFor(req)) });

  return async (req, res, next) => {
    const pathname = req.url?.split('?')[0];
    if (userFor(req)?.role === 'performax_viewer' && (
      ['/api/deposit-balance', '/api/update-data', '/data-version.json', '/kuponku_summary.json'].includes(pathname) || /\.(xlsx|csv)$/i.test(pathname)
    )) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, message: 'Akun ini hanya dapat mengakses Kuponku Performax.' }));
      return;
    }
    if (pathname === '/api/kuponku-promax') return promax(req, res);
    if (pathname === '/api/deposit-balance') return deposit(req, res);

    // Session endpoint for local Vite dev / preview server
    if (pathname === '/api/session') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      const send = (status, body) => { res.statusCode = status; res.end(JSON.stringify(body)); };

      if (!['GET', 'POST', 'DELETE'].includes(req.method)) {
        res.setHeader('Allow', 'GET, POST, DELETE');
        return send(405, { ok: false });
      }

      const user = userFor(req);

      if (req.method === 'GET') {
        if (user) {
          return send(200, { ok: true, user });
        }
        return send(401, { ok: false });
      }

      if (req.method === 'DELETE') {
        sessions.delete(tokenFor(req));
        res.setHeader('Set-Cookie', [
          'aptana_session=; Path=/; Max-Age=0; SameSite=Lax',
          '__Host-aptana-session=; Path=/; Max-Age=0; SameSite=Lax',
        ]);
        return send(200, { ok: true });
      }

      if (req.method === 'POST') {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(400, { ok: false, message: 'Permintaan tidak valid.' }); }

        const authEnv = {
          DASHBOARD_SESSION_SECRET: 'aptana-dev-secret-123456789012345678901234567890',
          ...env,
        };

        const auth = authenticateUser(body.username, body.password, authEnv);
        if (!auth) {
          return send(401, { ok: false, message: 'ID Pengguna atau Kata sandi tidak sesuai.' });
        }

        const user = auth;
        const devToken = randomBytes(24).toString('base64url');
        for (const [token, session] of sessions) if (session.expires <= Date.now()) sessions.delete(token);
        sessions.set(devToken, { user, expires: Date.now() + 28800000 });
        res.setHeader('Set-Cookie', [
          `aptana_session=${devToken}; Path=/; HttpOnly; Max-Age=28800; SameSite=Lax`,
        ]);
        return send(200, { ok: true, user });
      }
      return next();
    }

    if (pathname !== '/api/update-data') return next();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, body) => { res.statusCode = status; res.end(JSON.stringify(body)); };
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(405, { ok: false }); }
    if (req.headers['x-dashboard-update'] !== '1') return send(403, { ok: false });
    if (req.headers.origin) {
      try { if (new URL(req.headers.origin).host !== req.headers.host) return send(403, { ok: false }); }
      catch { return send(403, { ok: false }); }
    }
    try {
      if (!running) {
        running = new Promise((resolve, reject) => {
          execute(process.execPath, [path.join(root, 'sync.js'), '--once'], {
            cwd: root, windowsHide: true, timeout: 330000, maxBuffer: 1024 * 1024,
          }, (error, stdout, stderr) => {
            if (error) {
              error.stdout = stdout;
              error.stderr = stderr;
              reject(error);
            } else resolve();
          });
        }).finally(() => { running = null; });
      }
      await running;
      send(200, { ok: true });
    } catch (error) {
      const message = syncFailureMessage(error);
      console.error('[Manual sync]', message);
      send(502, { ok: false, message });
    }
  };
}

export function manualSyncPlugin() {
  const install = server => { server.middlewares.use(createManualSyncMiddleware(server.config.root, execFile, { ...loadEnv(server.config.mode, server.config.root, ''), ...process.env })); };
  return { name: 'manual-sharepoint-sync', configureServer: install, configurePreviewServer: install };
}
