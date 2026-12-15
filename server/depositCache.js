import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
export function createLocalDepositCache(root, env) {
  const identity = ['account-balances-v2', root, ...['ACCOUNT_BALANCES_API_URL', 'ACCOUNT_BALANCES_API_TOKEN', 'ACCOUNT_BALANCES_BUSINESS_UNIT', 'ACCOUNT_BALANCES_CURRENCY'].map(key => env[key] || '')];
  const directory = path.join(tmpdir(), 'aptana-deposit-cache');
  const file = path.join(directory, createHash('sha256').update(JSON.stringify(identity)).digest('hex') + '.json');
  return {
    async read() {
      try {
        const value = JSON.parse(await readFile(file, 'utf8'));
        if (!Number.isFinite(value.time) || !Number.isFinite(Date.parse(value.data?.updatedAt)) || !Array.isArray(value.data?.rows) || !value.data.rows.every(row => typeof row.brand === 'string' && Number.isFinite(row.amount))) return null;
        return value;
      } catch { return null; }
    },
    async write(value) {
      await mkdir(directory, { recursive: true });
      const temporary = file + '.' + randomUUID();
      await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
      await rename(temporary, file);
    },
  };
}
