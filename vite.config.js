import { defineConfig, loadEnv } from 'vite';
import fs from 'node:fs';
import { manualSyncPlugin } from './server/manualSync.js';
import { localWorkbookAssets } from './server/localWorkbookAssets.js';
// Keep the previous public/dist directories untouched for comparison and rollback.
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const remote = env.VERCEL === '1' || env.RENDER === 'true' || env.VITE_DATA_MODE === 'remote';
  return {
    define: { 'import.meta.env.VITE_REMOTE_DATA': JSON.stringify(String(remote)) },
    plugins: [manualSyncPlugin(), ...(remote ? [] : [localWorkbookAssets()]), ...(remote ? [{
      name: 'public-icons-only',
      generateBundle() {
        for (const name of ['favicon.svg', 'icons.svg']) this.emitFile({ type: 'asset', fileName: name, source: fs.readFileSync(new URL(`./public/${name}`, import.meta.url)) });
      },
    }] : [])],
    server: { watch: { ignored: ['**/public-excel/*.xlsx', '**/dist-excel/**'] } },
    publicDir: remote ? false : 'public-excel',
    build: { outDir: 'dist-excel' },
  };
});
