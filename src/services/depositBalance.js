// In-memory only: no financial data is persisted in browser storage.
export function createDepositClient({ fetchImpl = (...args) => fetch(...args), now = () => Date.now() } = {}) {
  let cached = null;
  let fetchedAt = 0;
  let pending = null;
  return {
    peek: () => cached,
    read({ refresh = false } = {}) {
      if (pending) return pending;
      if (!refresh && cached && now() - fetchedAt < 300000) return Promise.resolve(cached);
      pending = (async () => {
        const response = await fetchImpl(`/api/deposit-balance${refresh ? '?refresh=1' : ''}`, {
          cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(250000),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok || !Array.isArray(data.rows)) throw new Error(data.message || 'Gagal mengambil Saldo Deposit dari Account Balances.');
        cached = data;
        fetchedAt = data.stale ? 0 : now();
        return data;
      })().finally(() => { pending = null; });
      return pending;
    },
  };
}

export const depositClient = createDepositClient();
