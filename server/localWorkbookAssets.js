import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';

const files = new Map([
  ['/data.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['/data_kuponku.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['/data_outstanding.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['/kuponku_summary.json', 'application/json'],
  ['/data-version.json', 'application/json'],
]);

// Generated/atomically replaced files must not depend on Vite's public-file index.
// Only installed in local development, never in remote deployments.
export function localWorkbookAssets() {
  return {
    name: 'local-workbook-assets',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const pathname = req.url?.split('?')[0];
        if (!files.has(pathname)) return next();
        res.setHeader('Cache-Control', 'no-store');
        if (!['GET', 'HEAD'].includes(req.method)) {
          res.statusCode = 405; res.setHeader('Allow', 'GET, HEAD'); res.end(); return;
        }
        const file = join(server.config.publicDir, pathname.slice(1));
        try {
          const info = await stat(file);
          res.setHeader('Content-Type', files.get(pathname));
          res.setHeader('Content-Length', info.size);
          if (req.method === 'HEAD') { res.end(); return; }
          const stream = createReadStream(file);
          stream.on('error', () => res.destroy());
          res.on('close', () => stream.destroy());
          stream.pipe(res);
        } catch (error) {
          res.statusCode = error.code === 'ENOENT' ? 404 : 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, message: 'File lokal belum tersedia. Jalankan npm run prepare:excel.' }));
        }
      });
    },
  };
}
