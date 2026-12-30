import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sessionHandler from '../api/session.js';
import updateHandler from '../api/update-data.js';
import depositHandler from '../api/deposit-balance.js';
import promaxHandler from '../api/kuponku-promax.js';
import chatHandler from '../api/chat.js';
import { configured, sendJson } from './dashboardAuth.js';
import { redisConfigured } from './redisStore.js';

const root = fileURLToPath(new URL('../dist-excel/', import.meta.url));
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

export function createDashboardServer({ dist = root, env = process.env, session = sessionHandler, update = updateHandler, deposit = depositHandler } = {}) {
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (pathname === '/healthz') return sendJson(res, 200, { ok: true });
      if (pathname.startsWith('/api/')) {
        const handler = pathname === '/api/session' ? session : pathname === '/api/update-data' ? update : pathname === '/api/deposit-balance' ? deposit : pathname === '/api/kuponku-promax' ? promaxHandler : pathname === '/api/chat' ? chatHandler : null;
        if (!handler) return sendJson(res, 404, { ok: false });
        // Render's edge supplies X-Forwarded-For. Never trust a caller's X-Real-IP.
        const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
        req.headers['x-real-ip'] = env.RENDER === 'true' && isIP(forwarded) ? forwarded : req.socket.remoteAddress;
        const maxBody = pathname === '/api/chat' ? 32768 : 2048;
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > maxBody) { sendJson(res, 413, { ok: false }); req.resume(); return; }
          chunks.push(chunk);
        }
        req.body = Buffer.concat(chunks).toString('utf8');
        return await handler(req, res);
      }
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.setHeader('Allow', 'GET, HEAD');
        return sendJson(res, 405, { ok: false });
      }
      // Only publish the application shell and compiled assets. Never source files,
      // workbooks, local snapshots, environment files, maps or arbitrary dist files.
      let name;
      if (pathname === '/' || pathname === '/index.html') name = 'index.html';
      else if (['/favicon.svg', '/icons.svg'].includes(pathname)) name = pathname.slice(1);
      else if (/^\/assets\/[A-Za-z0-9_-]+\.(js|css)$/.test(pathname)) name = pathname.slice(1);
      else return sendJson(res, 404, { ok: false });
      const file = resolve(dist, name);
      const info = await stat(file);
      if (!info.isFile()) return sendJson(res, 404, { ok: false });
      res.setHeader('Content-Type', mime[extname(file)]);
      res.setHeader('Cache-Control', name.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      res.setHeader('Content-Length', info.size);
      res.end(req.method === 'HEAD' ? undefined : await readFile(file));
    } catch (error) {
      if (res.headersSent) { res.destroy(); return; }
      if (error.code === 'ENOENT') return sendJson(res, 404, { ok: false });
      console.error('[Render server]', error.message);
      sendJson(res, 500, { ok: false, message: 'Layanan tidak tersedia. Silakan coba lagi.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!configured(process.env) || !redisConfigured(process.env)) {
    throw new Error('Configure DASHBOARD_PASSWORD, DASHBOARD_SESSION_SECRET and Redis (REDIS_URL or UPSTASH_REDIS_REST_*) before starting.');
  }
  await stat(resolve(root, 'index.html'));
  const server = createDashboardServer();
  server.listen(Number(process.env.PORT || 10000), '0.0.0.0', () => console.log('Dashboard listening on port ' + (process.env.PORT || 10000)));
  process.on('SIGTERM', () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 25000).unref();
  });
}
