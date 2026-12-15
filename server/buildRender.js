import { spawnSync } from 'node:child_process';
// Explicit remote build on every platform, including local smoke tests.
const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  stdio: 'inherit', env: { ...process.env, VITE_DATA_MODE: 'remote', VITE_USE_MOCK_DATA: 'false' },
});
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
