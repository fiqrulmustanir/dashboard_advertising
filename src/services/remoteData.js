import { validateSnapshotData } from './snapshotSchema.js';

export async function decodeSnapshot(snapshot) {
  if (snapshot?.format !== 'gzip-base64-v1' || !snapshot.version || !Number.isFinite(Date.parse(snapshot.updatedAt))) {
    throw new Error('Versi data tidak valid. Data sebelumnya dipertahankan.');
  }
  const bytes = Uint8Array.from(atob(snapshot.payload), char => char.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const json = await new Response(stream).text();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json));
  const hash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  if (hash !== snapshot.version) throw new Error('Data unduhan tidak utuh. Silakan coba lagi.');
  return { data: validateSnapshotData(JSON.parse(json)), updatedAt: snapshot.updatedAt, version: snapshot.version };
}

export async function fetchRemoteData({ refresh = false, fetchImpl = fetch, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  // Another visitor may be creating the initial snapshot; wait without starting another download.
  const deadline = Date.now() + 270000;
  for (;;) {
    const response = await fetchImpl('/api/update-data', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Dashboard-Update': '1' },
      body: JSON.stringify({ action: refresh ? 'refresh' : 'read' }),
      signal: AbortSignal.timeout(260000),
    });
    if (!refresh && [409, 429].includes(response.status) && Date.now() + 5000 < deadline) { await wait(5000); continue; }
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      const error = new Error(result.message || 'Data belum dapat dimuat. Silakan coba lagi.');
      error.status = response.status;
      throw error;
    }
    return decodeSnapshot(result.snapshot);
  }
}
