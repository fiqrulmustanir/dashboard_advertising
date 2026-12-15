import fs from 'fs';
import { loadEnv } from 'vite';
import { parseOutstandingWorkbook } from './src/services/outstandingData.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = { ...loadEnv('development', __dirname, ''), ...process.env };

// Pastikan folder public ada
const PUBLIC_DIR = path.join(__dirname, 'public-excel');
if (!fs.existsSync(PUBLIC_DIR)) fs.mkdirSync(PUBLIC_DIR, { recursive: true });

// ── File 1: Data utama (REKAP, USAGE, HPP, dll.) ──────────────────
const MAIN_URL = env.SHAREPOINT_MAIN_URL;
const MAIN_DEST = path.join(PUBLIC_DIR, 'data.xlsx');

// ── File 2: Kuponku Report Daily (Page 2) ─────────────────────────
const KUPONKU_URL = env.SHAREPOINT_KUPONKU_URL;
const KUPONKU_DEST = path.join(PUBLIC_DIR, 'data_kuponku.xlsx');


const outstandingUrl = env.SHAREPOINT_OUTSTANDING_URL;
const LOCAL_ONLY = process.argv.includes('--local');
const RUN_ONCE = true;

// Replace complete files so requests cannot read a partially written file.
async function writeAtomic(dest, data) {
  const temporary = `${dest}.${randomUUID()}.tmp`;
  const attempts = 10;
  const retryable = new Set(['EPERM', 'EACCES', 'EBUSY']);
  try {
    fs.writeFileSync(temporary, data, { flag: 'wx' });
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        fs.renameSync(temporary, dest);
        return;
      } catch (error) {
        if (!retryable.has(error.code) || attempt === attempts) throw error;
        if (attempt === 1) {
          console.warn(`[SYNC] ${path.basename(dest)}: penggantian ditolak (${error.code}); mencoba ulang hingga ${attempts} kali.`);
        }
        await new Promise(resolve => setTimeout(resolve, Math.min(250 * 2 ** (attempt - 1), 2000)));
      }
    }
  } catch (error) {
    error.syncStage = 'publish';
    error.message = `Gagal menerbitkan ${dest}: ${error.message}. File tujuan tidak dihapus. Periksa proses yang membuka file dan izin folder jika kegagalan berulang.`;
    throw error;
  } finally {
    // A cleanup failure must not hide the original publishing error.
    try {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    } catch (error) {
      console.warn(`[SYNC] File sementara belum dapat dibersihkan: ${temporary} (${error.code})`);
    }
  }
}

async function publishData(dest, data) {
  await writeAtomic(dest, data);
  const distDir = path.join(__dirname, 'dist-excel');
  if (fs.existsSync(distDir)) {
    await writeAtomic(path.join(distDir, path.basename(dest)), data);
  }
}

const META_FILE = path.join(PUBLIC_DIR, '.sync_meta.json');

function loadMeta() {
  try {
    if (fs.existsSync(META_FILE)) return JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
  } catch {}
  return {};
}

function saveMeta(meta) {
  try {
    fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2), 'utf8');
  } catch {}
}

async function downloadOne(label, url, dest) {
  let downloadSignal;
  console.log(`[${new Date().toISOString()}] [${label}] Memeriksa status file di SharePoint...`);
  try {
    const meta = loadMeta();
    let etag = null;
    let contentLength = null;

    try {
      const headRes = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(10000) });
      if (headRes.ok) {
        etag = headRes.headers.get('etag');
        contentLength = headRes.headers.get('content-length');
      }
    } catch (e) {
      console.warn(`[${label}] HEAD check gagal, akan mengunduh langsung:`, e.message);
    }

    const prev = meta[label];
    const isUpToDate = prev && etag && prev.etag === etag && fs.existsSync(dest);

    if (isUpToDate) {
      console.log(`[${new Date().toISOString()}] [${label}] ✓ File di SharePoint tidak berubah (ETag match). Menggunakan cache lokal.`);
      return { ok: true, changed: false };
    }

    console.log(`[${new Date().toISOString()}] [${label}] Mengunduh data terbaru dari SharePoint...`);
    downloadSignal = AbortSignal.timeout(240000);
    const response = await fetch(url, { signal: downloadSignal });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (label === 'OUTSTANDING') parseOutstandingWorkbook(buffer);
    await publishData(dest, buffer);

    // Downloads run concurrently; merge against the latest metadata so a
    // completed source cannot erase another source's freshly saved ETag.
    const latestMeta = loadMeta();
    latestMeta[label] = {
      etag: etag || response.headers.get('etag') || '',
      contentLength: contentLength || String(buffer.length),
      updatedAt: new Date().toISOString(),
    };
    saveMeta(latestMeta);

    console.log(`[${new Date().toISOString()}] [${label}] ✓ ${(buffer.length / 1024).toFixed(0)} KB → ${path.basename(dest)}`);
    return { ok: true, changed: true };
  } catch (err) {
    if (downloadSignal?.aborted) err = new Error('Download timeout (240 seconds).');
    console.error(`[${new Date().toISOString()}] [${label}] ✗ ${err.message}`);
    return { ok: false, changed: false, error: err.message };
  }
}

const KUPONKU_SUMMARY_DEST = path.join(PUBLIC_DIR, 'kuponku_summary.json');

async function generateKuponkuSummary(sourceXlsx, destJson) {
  const { prepareLocalData } = await import('./server/prepareLocalData.js');
  prepareLocalData(path.dirname(sourceXlsx));
  for (const name of ['kuponku_summary.json', 'data-version.json']) {
    const file = path.join(path.dirname(destJson), name);
    await publishData(file, fs.readFileSync(file));
  }
}

async function syncAll() {
  if (LOCAL_ONLY) {
    if (!fs.existsSync(MAIN_DEST) || !fs.existsSync(KUPONKU_DEST)) {
      console.error('Excel lokal belum tersedia. Jalankan npm run prepare:excel.');
      process.exitCode = 1;
    } else {
      console.log('Mode Excel lokal: menghasilkan ringkasan Kuponku jika diperlukan.');
      await generateKuponkuSummary(KUPONKU_DEST, KUPONKU_SUMMARY_DEST);
    }
    return;
  }
  const missing = ['SHAREPOINT_MAIN_URL', 'SHAREPOINT_KUPONKU_URL'].filter(key => !env[key]?.trim());
  if (missing.length) {
    console.error(`Konfigurasi belum diisi: ${missing.join(', ')}. Isi di .env.local atau environment server.`);
    process.exitCode = 1;
    return;
  }
  const results = await Promise.all([
    downloadOne('MAIN', MAIN_URL, MAIN_DEST),
    downloadOne('KUPONKU', KUPONKU_URL, KUPONKU_DEST),
    ...(outstandingUrl ? [downloadOne('OUTSTANDING', outstandingUrl, path.join(PUBLIC_DIR, 'data_outstanding.xlsx'))] : []),
  ]);

  if (results.every(result => result.ok)) {
    await generateKuponkuSummary(KUPONKU_DEST, KUPONKU_SUMMARY_DEST);
  }

  if (RUN_ONCE && results.some(r => !r.ok)) process.exitCode = 1;
}

// Manual sync: run once, without a recurring timer.
async function runSyncLoop() {
  try { await syncAll(); }
  catch (error) { console.error('Sinkronisasi gagal:', error); process.exitCode = 1; }
}
runSyncLoop();
console.log('Sinkronisasi manual dimulai.');
