import { readXlsxResponse } from './xlsxResponse.js';
let cached = null;

export async function fetchKuponkuExcel(url, onProgress = () => {}) {
  // 1. First attempt: fetch pre-aggregated compact JSON summary (~400KB, <30ms)
  try {
    const summaryUrl = url.replace(/data_kuponku\.xlsx(\?.*)?$/i, 'kuponku_summary.json$1') || '/kuponku_summary.json';
    const jsonRes = await fetch(summaryUrl, { cache: 'no-store' });
    if (jsonRes.ok) {
      const jsonContentType = jsonRes.headers.get('content-type') || '';
      if (jsonContentType.includes('application/json') || summaryUrl.includes('.json')) {
        onProgress('Memuat ringkasan data Kuponku…');
        const rows = await jsonRes.json();
        if (Array.isArray(rows) && rows.length > 0) {
          cached = { url, hash: 'summary-json', rows };
          return rows;
        }
      }
    }
  } catch (err) {
    console.warn('[Kuponku] Ringkasan JSON belum tersedia, beralih ke XLSX...', err);
  }

  // 2. Fallback: stream and parse full XLSX in worker
  onProgress('Mengunduh Excel Kuponku…');
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error('HTTP error KUPONKU XLSX! status: ' + response.status);
  const buffer = await readXlsxResponse(response, 'data_kuponku.xlsx');
  onProgress('Memeriksa perubahan data…');
  const digest = globalThis.crypto?.subtle ? await globalThis.crypto.subtle.digest('SHA-256', buffer) : null;
  const hash = digest ? Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('') : null;
  if (hash && cached?.url === url && cached.hash === hash) {
    onProgress('Data Kuponku tidak berubah; menggunakan hasil yang sudah diolah.');
    return cached.rows;
  }
  const rows = await new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./kuponkuExcel.worker.js', import.meta.url), { type: 'module' });
    const finish = (error, rows) => {
      clearTimeout(timeout);
      worker.terminate();
      if (error) reject(error); else resolve(rows);
    };
    const timeout = setTimeout(() => finish(new Error('Pemrosesan Excel melebihi 3 menit. Coba muat ulang.')), 180000);
    worker.onmessage = ({ data }) => {
      if (data.progress) { onProgress(data.progress); return; }
      if (data.error || !Array.isArray(data.rows)) finish(new Error(data.error || 'Hasil Excel tidak valid.'));
      else finish(null, data.rows);
    };
    worker.onerror = event => finish(new Error(event.message || 'Worker Excel gagal.'));
    worker.onmessageerror = () => finish(new Error('Hasil worker Excel gagal dibaca.'));
    try { worker.postMessage(buffer, [buffer]); } catch (error) { finish(error); }
  });
  cached = hash ? { url, hash, rows } : null;
  return rows;
}
