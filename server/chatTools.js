import { gunzipSync } from 'node:zlib';
import { computeAllMetrics } from '../src/services/metricsCalculator.js';
import { computeSalesRevenue } from '../src/services/salesRevenue.js';
import {
  calcMedsosChannelKpis,
  calcSmsChannelKpis,
  calcWabaChannelKpis,
  filterChannelUsageRows,
} from '../src/services/channelMetrics.js';
import { validateSnapshotData } from '../src/services/snapshotSchema.js';
import { loadDepositData } from './depositData.js';
import { fetchPromaxPages } from './promaxData.js';
import { campaignBrands } from '../api/kuponku-promax.js';

const MONTH_ALIASES = {
  januari: 1, jan: 1, january: 1,
  februari: 2, feb: 2, february: 2,
  maret: 3, mar: 3, march: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6, june: 6,
  juli: 7, jul: 7, july: 7,
  agustus: 8, agu: 8, aug: 8, august: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nov: 11,
  desember: 12, des: 12, dec: 12, december: 12,
};

const MONTH_NAMES_ID = [
  '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const QUERYABLE_DATASETS = {
  rekap: { label: 'REKAP Invoice', defaultMetric: 'revenue_dpp', fields: ['brand', 'sales', 'provider', 'sub_produk', 'status_payment', 'status_bukpot', 'month', 'year'] },
  kuponkuChannel: { label: 'Kuponku Channel', defaultMetric: 'nominal', fields: ['brand', 'sales', 'provider', 'payment_method', 'status', 'status_approval_bak', 'month', 'year'] },
  sms: { label: 'SMS', defaultMetric: 'total', fields: ['brand', 'sales', 'provider', 'type', 'status_payment', 'month', 'year'] },
  medsos: { label: 'Medsos', defaultMetric: 'total_usage', fields: ['brand', 'sales', 'provider', 'placement', 'goals', 'status_campaign', 'month', 'year'] },
  waba: { label: 'WABA', defaultMetric: 'total_price', fields: ['brand', 'sales', 'provider', 'type', 'month', 'year'] },
  hpp: { label: 'HPP', defaultMetric: 'hpp', fields: ['sub_product', 'bulan', 'tahun'] },
  belumAdaReport: { label: 'Belum Ada Report', defaultMetric: 'nominal_pipeline', fields: ['brand', 'provider', 'status_report', 'status_approval_bak', 'month', 'year'] },
  bakCampaign: { label: 'BAK Campaign', defaultMetric: 'nominal', fields: ['brand', 'provider', 'status_approval_bak', 'month', 'year'] },
  outstanding: { label: 'Outstanding (> 60 hari)', defaultMetric: 'amount', fields: ['brand', 'company', 'sales', 'status', 'overdue'] },
  bupot: { label: 'Bupot', defaultMetric: 'dpp', fields: ['sales', 'tax', 'invoice'] },
};

const NUMERIC_METRICS = new Set([
  'revenue_dpp', 'total_revenue', 'nominal', 'budget', 'total', 'total_usage',
  'total_price', 'hpp', 'nominal_pipeline', 'amount', 'dpp', 'ppn', 'pph',
  'broadcast_success', 'report_sistem', 'jumlah_sms', 'impression', 'terkirim_sistem',
]);

export const ALLOWED_INTENTS = [
  'overview_summary',
  'top_brands',
  'channel_summary',
  'sales_summary',
  'outstanding_summary',
  'deposit_summary',
  'payment_method_summary',
  'belum_ada_report',
  'bak_campaign',
  'entity_lookup',
  'compare_brands',
  'query_table',
  'promax_summary',
  'help',
];

const ADMIN_ONLY_INTENTS = new Set([
  'overview_summary',
  'top_brands',
  'channel_summary',
  'sales_summary',
  'outstanding_summary',
  'deposit_summary',
  'payment_method_summary',
  'belum_ada_report',
  'bak_campaign',
  'entity_lookup',
  'compare_brands',
  'query_table',
]);

const STOPWORDS = new Set([
  'di', 'ke', 'dari', 'dan', 'atau', 'yang', 'untuk', 'pada', 'dengan', 'ini', 'itu',
  'apa', 'siapa', 'mana', 'kapan', 'berapa', 'bagaimana', 'gimana', 'tolong', 'cek',
  'cari', 'tampilkan', 'lihat', 'list', 'daftar', 'ringkasan', 'summary', 'overview',
  'total', 'top', 'terbesar', 'tertinggi', 'terbanyak', 'terendah', 'paling', 'besar',
  'tinggi', 'banyak', 'bandingkan', 'compare', 'vs', 'versus', 'lawan', 'dengan',
  'kalau', 'jika', 'bulan', 'tahun', 'periode', 'semua', 'data', 'brand', 'merchant',
  'perusahaan', 'sales', 'pic', 'channel', 'kanal', 'revenue', 'omzet', 'usage',
  'hpp', 'gop', 'margin', 'payment', 'method', 'metode', 'bayar', 'pembayaran',
  'status', 'outstanding', 'tunggakan', 'overdue', 'deposit', 'saldo', 'balance',
  'report', 'belum', 'ada', 'bak', 'campaign', 'kuponku', 'promax', 'performax',
  'sms', 'medsos', 'waba', 'bupot', 'invoice', 'rekap', 'saat', 'nya', 'methodnya',
  'brandnya', 'salesnya', 'statusnya', 'harganya', 'angkanya', 'dong', 'ya', 'yah',
  'mas', 'bro', 'min', 'admin', 'bisa', 'mau', 'minta', 'ada', 'yang', 'lain',
  ...Object.keys(MONTH_ALIASES),
]);

let cachedSnapshotVersion = null;
let cachedSnapshotData = null;
let cachedEntityIndexVersion = null;
let cachedEntityIndex = null;

// ─── Fuzzy Matching Helpers (Levenshtein Distance) ───

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const prev = new Array(n + 1);
  const curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

function similarity(a, b) {
  const maxLen = Math.max(a.length, b.length);
  if (!maxLen) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

function tokenizeQuery(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function fuzzyHasWord(tokens, keywords, minSim = 0.78) {
  for (const token of tokens) {
    if (token.length < 3) continue;
    for (const kw of keywords) {
      if (token === kw) return true;
      if (Math.abs(token.length - kw.length) <= 2 && kw.length >= 4 && similarity(token, kw) >= minSim) {
        return true;
      }
    }
  }
  return false;
}

function getEntityIndex(data, version) {
  if (cachedEntityIndexVersion === version && cachedEntityIndex) return cachedEntityIndex;
  const counts = new Map();
  const add = (raw) => {
    const val = String(raw || '').trim().replace(/\s+/g, ' ');
    if (val.length < 3) return;
    const norm = val.toLowerCase();
    if (/^(n\/a|none|null|total|all|paid|done|yes|no|sms|waba|medsos|kuponku|regular|broadcast|active|inactive|pending|deposit|prepaid|credit limit|unknown|portal)$/i.test(norm)) return;
    if (!counts.has(norm)) counts.set(norm, { label: val, count: 0 });
    counts.get(norm).count++;
  };
  for (const key of ['rekap', 'kuponkuChannel', 'sms', 'medsos', 'waba', 'belumAdaReport', 'bakCampaign', 'outstanding']) {
    for (const row of data[key] || []) {
      add(row.brand);
      add(row.nama_merchant);
      add(row.nama_perusahaan);
    }
  }
  cachedEntityIndex = [...counts.entries()]
    .map(([norm, info]) => ({
      norm,
      label: info.label,
      count: info.count,
      wordCount: norm.split(/\s+/).length,
    }))
    .sort((a, b) => b.norm.length - a.norm.length || b.count - a.count);
  cachedEntityIndexVersion = version;
  return cachedEntityIndex;
}

export function findEntitiesInMessage(message, data, version, maxResults = 2) {
  if (!message || !data) return [];
  const lower = String(message).toLowerCase().replace(/\s+/g, ' ');
  const index = getEntityIndex(data, version);
  const found = [];
  const usedRanges = [];

  // Pass 1: exact word-boundary matches (longest first)
  for (const entry of index) {
    if (found.length >= maxResults) break;
    const escaped = entry.norm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = lower.match(new RegExp(`(?:^|[^a-z0-9])(${escaped})(?:$|[^a-z0-9])`, 'i'));
    if (match) {
      const start = match.index;
      const end = start + match[0].length;
      if (usedRanges.some(([s, e]) => !(end <= s || start >= e))) continue;
      usedRanges.push([start, end]);
      found.push({ label: entry.label, matched: match[1], exact: true, score: 1 });
    }
  }
  if (found.length >= maxResults) return found;

  // Pass 2: fuzzy n-gram matching for typos (e.g. "burgr king", "indomret", "burger kng")
  const tokens = tokenizeQuery(message);
  const candidates = [];
  for (let n = 1; n <= Math.min(3, tokens.length); n++) {
    for (let i = 0; i <= tokens.length - n; i++) {
      const slice = tokens.slice(i, i + n);
      if (slice.every(t => STOPWORDS.has(t) || /^\d+$/.test(t) || t.length < 3)) continue;
      // Trim leading/trailing stopwords so "di burger kng" -> "burger kng"
      if (STOPWORDS.has(slice[0]) || STOPWORDS.has(slice[slice.length - 1])) continue;
      const phrase = slice.join(' ');
      if (phrase.length < 4) continue;
      candidates.push({ phrase, wordCount: n });
    }
  }

  const scored = [];
  for (const cand of candidates) {
    let best = null;
    for (const entry of index) {
      if (found.some(f => f.label.toLowerCase() === entry.norm)) continue;
      if (Math.abs(entry.wordCount - cand.wordCount) > 1) continue;
      if (Math.abs(entry.norm.length - cand.phrase.length) > Math.max(2, Math.floor(entry.norm.length * 0.3))) continue;
      const score = similarity(cand.phrase, entry.norm);
      const minThreshold = entry.norm.length <= 5 ? 0.8 : 0.72;
      if (score >= minThreshold && (!best || score > best.score || (score === best.score && entry.count > best.count))) {
        best = { label: entry.label, matched: cand.phrase, exact: false, score, count: entry.count };
      }
    }
    if (best) scored.push(best);
  }

  scored.sort((a, b) => b.score - a.score || b.count - a.count);
  for (const item of scored) {
    if (found.length >= maxResults) break;
    if (found.some(f => f.label.toLowerCase() === item.label.toLowerCase())) continue;
    found.push({ label: item.label, matched: item.matched, exact: false, score: item.score });
  }

  return found;
}

export function findEntityInMessage(message, data, version) {
  return findEntitiesInMessage(message, data, version, 1)[0]?.label || null;
}

function findEntityFromHistory(history, data, version) {
  if (!Array.isArray(history) || !history.length) return null;
  for (let i = history.length - 1; i >= 0; i--) {
    const text = String(history[i]?.text || '');
    const hit = findEntitiesInMessage(text, data, version, 1)[0];
    if (hit) return { ...hit, fromHistory: true };
  }
  return null;
}

export function decodeServerSnapshot(snapshot) {
  if (snapshot?.format === 'raw-v1' && snapshot?.data) {
    return { data: validateSnapshotData(snapshot.data), updatedAt: snapshot.updatedAt, version: snapshot.version };
  }
  if (!snapshot?.version || !snapshot?.payload || snapshot.format !== 'gzip-base64-v1') {
    throw new Error('Snapshot data belum tersedia.');
  }
  if (cachedSnapshotVersion === snapshot.version && cachedSnapshotData) {
    return { data: cachedSnapshotData, updatedAt: snapshot.updatedAt, version: snapshot.version };
  }
  const json = gunzipSync(Buffer.from(snapshot.payload, 'base64')).toString('utf8');
  const parsed = validateSnapshotData(JSON.parse(json));
  cachedSnapshotVersion = snapshot.version;
  cachedSnapshotData = parsed;
  return { data: parsed, updatedAt: snapshot.updatedAt, version: snapshot.version };
}

function formatRupiah(value) {
  const num = Number(value) || 0;
  return 'Rp ' + new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Math.round(num));
}

function formatNumber(value) {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Math.round(Number(value) || 0));
}

function formatDateTimeId(iso) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return 'belum tercatat';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso)) + ' WITA';
}

function currentWitaParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  return {
    year: Number(parts.find(p => p.type === 'year')?.value),
    month: Number(parts.find(p => p.type === 'month')?.value),
  };
}

function extractPeriodFromText(text, now = new Date()) {
  const lower = String(text || '').toLowerCase();
  const current = currentWitaParts(now);
  let year = null;
  let months = [];

  const yearMatch = lower.match(/\b(202[0-9])\b/);
  if (yearMatch) year = Number(yearMatch[1]);

  if (/\bbulan\s+ini\b|\bthis\s+month\b/.test(lower)) {
    year = year ?? current.year;
    months = [current.month];
  } else if (/\bbulan\s+lalu\b|\blast\s+month\b/.test(lower)) {
    if (current.month === 1) {
      year = year ?? current.year - 1;
      months = [12];
    } else {
      year = year ?? current.year;
      months = [current.month - 1];
    }
  } else if (/\btahun\s+ini\b|\bthis\s+year\b/.test(lower)) {
    year = year ?? current.year;
  } else if (/\btahun\s+lalu\b|\blast\s+year\b/.test(lower)) {
    year = year ?? current.year - 1;
  } else {
    for (const [alias, num] of Object.entries(MONTH_ALIASES)) {
      if (new RegExp(`\\b${alias}\\b`, 'i').test(lower)) months.push(num);
    }
    months = [...new Set(months)].sort((a, b) => a - b);
  }

  return { year, months };
}

function extractLimit(text, fallback = 5) {
  const match = String(text || '').toLowerCase().match(/\btop\s*(\d{1,2})\b|\b(\d{1,2})\s*(besar|terbesar|teratas|tertinggi|terbanyak)\b/);
  const val = Number(match?.[1] || match?.[2] || fallback);
  return Number.isFinite(val) && val > 0 ? Math.min(val, 15) : fallback;
}

function describePeriod({ year, months }) {
  if (months?.length && year) return `${months.map(m => MONTH_NAMES_ID[m]).join(', ')} ${year}`;
  if (months?.length) return `${months.map(m => MONTH_NAMES_ID[m]).join(', ')} (semua tahun)`;
  if (year) return `Tahun ${year}`;
  return 'Semua periode tersedia';
}

function detectAnalyticalQuery(lower, tokens, period, limit) {
  // "bulan mana revenue 2026 paling tinggi"
  if (/\bbulan\s+(mana|apa)\b/.test(lower)) {
    if (fuzzyHasWord(tokens, ['revenue', 'omzet', 'omset', 'invoice', 'dpp'])) {
      return { intent: 'query_table', ...period, limit: /\b(tertinggi|terbesar|paling)\b/.test(lower) ? 3 : 12, query: '', tableQuery: { dataset: 'rekap', groupBy: 'month', agg: 'sum', metric: 'revenue_dpp', sort: /\b(terendah|terkecil)\b/.test(lower) ? 'asc' : 'desc' } };
    }
    if (fuzzyHasWord(tokens, ['kuponku', 'nominal'])) {
      return { intent: 'query_table', ...period, limit: 3, query: '', tableQuery: { dataset: 'kuponkuChannel', groupBy: 'month', agg: 'sum', metric: 'nominal', sort: 'desc' } };
    }
    if (fuzzyHasWord(tokens, ['sms'])) {
      return { intent: 'query_table', ...period, limit: 3, query: '', tableQuery: { dataset: 'sms', groupBy: 'month', agg: 'sum', metric: 'total', sort: 'desc' } };
    }
    if (fuzzyHasWord(tokens, ['medsos'])) {
      return { intent: 'query_table', ...period, limit: 3, query: '', tableQuery: { dataset: 'medsos', groupBy: 'month', agg: 'sum', metric: 'total_usage', sort: 'desc' } };
    }
    if (fuzzyHasWord(tokens, ['waba'])) {
      return { intent: 'query_table', ...period, limit: 3, query: '', tableQuery: { dataset: 'waba', groupBy: 'month', agg: 'sum', metric: 'total_price', sort: 'desc' } };
    }
  }
  // "siapa sales dengan outstanding terbanyak"
  if (fuzzyHasWord(tokens, ['sales', 'pic']) && fuzzyHasWord(tokens, ['outstanding', 'tunggakan', 'overdue'])) {
    return { intent: 'query_table', ...period, limit, query: '', tableQuery: { dataset: 'outstanding', groupBy: 'sales', agg: 'sum', metric: 'amount', sort: 'desc' } };
  }
  // "provider paling banyak / terbesar"
  if (fuzzyHasWord(tokens, ['provider', 'operator'])) {
    const dataset = fuzzyHasWord(tokens, ['sms']) ? 'sms' : fuzzyHasWord(tokens, ['medsos']) ? 'medsos' : fuzzyHasWord(tokens, ['waba']) ? 'waba' : 'kuponkuChannel';
    return { intent: 'query_table', ...period, limit, query: '', tableQuery: { dataset, groupBy: 'provider', agg: 'sum', metric: QUERYABLE_DATASETS[dataset].defaultMetric, sort: 'desc' } };
  }
  // "brand mana paling banyak di belum ada report"
  if (/\bbelum\s+ada\s+report\b|\bbelum\s+report\b/.test(lower) && /\b(brand|mana|terbanyak|terbesar)\b/.test(lower)) {
    return { intent: 'query_table', ...period, limit, query: '', tableQuery: { dataset: 'belumAdaReport', groupBy: 'brand', agg: 'count', metric: 'nominal_pipeline', sort: 'desc' } };
  }
  // "bandingkan X vs Y"
  if (/\b(bandingkan|compare|vs|versus|lawan)\b/.test(lower)) {
    return { intent: 'compare_brands', ...period, limit, query: '' };
  }
  return null;
}

export function classifyIntentRuleBased(message, now = new Date()) {
  const lower = String(message || '').toLowerCase().trim();
  const tokens = tokenizeQuery(lower);
  const period = extractPeriodFromText(lower, now);
  const limit = extractLimit(lower, 5);

  const analytical = detectAnalyticalQuery(lower, tokens, period, limit);
  if (analytical) return analytical;

  if (/\b(halo|hai|hi|hello|bantuan|help|bisa apa|menu|panduan)\b/.test(lower)) {
    return { intent: 'help', ...period, limit, query: '' };
  }
  if (fuzzyHasWord(tokens, ['promax', 'performax'])) {
    return { intent: 'promax_summary', ...period, limit, query: '' };
  }
  if (fuzzyHasWord(tokens, ['deposit', 'saldo', 'balance'])) {
    return { intent: 'deposit_summary', ...period, limit, query: '' };
  }
  if (fuzzyHasWord(tokens, ['payment', 'method', 'metode', 'pembayaran', 'bayar', 'prepaid', 'postpaid'])) {
    return { intent: 'payment_method_summary', ...period, limit, query: '' };
  }
  if (/\bbelum\s+ada\s+report\b|\bbelum\s+report\b|\bstatus\s+report\b/.test(lower)) {
    return { intent: 'belum_ada_report', ...period, limit, query: '' };
  }
  if (/\bbak\s+campaign\b|\bapproval\s+bak\b|\bstatus\s+bak\b/.test(lower)) {
    return { intent: 'bak_campaign', ...period, limit, query: '' };
  }
  if (fuzzyHasWord(tokens, ['outstanding', 'tunggakan', 'piutang', 'overdue', 'bupot'])) {
    return { intent: 'outstanding_summary', ...period, limit, query: '' };
  }
  if (fuzzyHasWord(tokens, ['sales', 'marketing'])) {
    return { intent: 'sales_summary', ...period, limit, query: '' };
  }
  if (fuzzyHasWord(tokens, ['brand', 'merchant', 'klien', 'client', 'perusahaan'])) {
    return { intent: 'top_brands', ...period, limit, query: '' };
  }
  if (fuzzyHasWord(tokens, ['channel', 'kanal', 'sms', 'medsos', 'waba', 'whatsapp', 'kuponku'])) {
    return { intent: 'channel_summary', ...period, limit, query: '' };
  }
  if (fuzzyHasWord(tokens, ['revenue', 'omzet', 'omset', 'pendapatan', 'hpp', 'gop', 'margin', 'usage', 'ringkasan', 'overview', 'rekap', 'total'])) {
    return { intent: 'overview_summary', ...period, limit, query: '' };
  }

  return { intent: 'help', ...period, limit, query: '' };
}

function buildIntentPrompt(message, role, history = []) {
  const catalog = role === 'performax_viewer'
    ? [
        '- promax_summary: katalog brand atau campaign Kuponku Performax',
        '- help: sapaan atau pertanyaan umum di luar data',
      ]
    : [
        '- overview_summary: ringkasan/total revenue, omzet, usage, HPP, GOP, margin',
        '- channel_summary: breakdown usage per channel (Kuponku, SMS, Medsos, WABA)',
        '- top_brands: peringkat/daftar brand berdasarkan usage',
        '- sales_summary: peringkat/revenue per sales',
        '- payment_method_summary: payment method / status pembayaran',
        '- outstanding_summary: tagihan belum bayar, tunggakan, overdue, bupot',
        '- belum_ada_report: daftar campaign belum ada report',
        '- bak_campaign: status approval BAK campaign',
        '- deposit_summary: saldo deposit / account balance',
        '- compare_brands: membandingkan dua brand',
        '- entity_lookup: informasi detail brand tertentu',
        '- query_table: agregasi/filter bebas (isi tableQuery: {dataset, groupBy, agg, metric, sort})',
        '- promax_summary: katalog brand atau campaign Kuponku Performax',
        '- help: sapaan atau pertanyaan umum di luar data',
      ];
  const recent = Array.isArray(history) && history.length
    ? ['Konteks singkat sebelumnya:', ...history.slice(-4).map(h => `${h.role}: ${String(h.text || '').slice(0, 120)}`)].join('\n')
    : '';
  return [
    'Kamu adalah router intent read-only untuk dashboard advertising Bahasa Indonesia.',
    'Balas HANYA JSON valid tanpa penjelasan.',
    'Daftar intent:',
    ...catalog,
    'Format: {"intent":"...","year":null,"months":[],"limit":5,"query":"","tableQuery":null}',
    ...(recent ? [recent] : []),
    `Pertanyaan: ${JSON.stringify(String(message || '').slice(0, 500))}`,
  ].join('\n');
}

function sanitizeTableQuery(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const dataset = String(raw.dataset || '').trim();
  const spec = QUERYABLE_DATASETS[dataset];
  if (!spec) return null;
  const groupBy = spec.fields.includes(String(raw.groupBy || '').trim()) ? String(raw.groupBy).trim() : spec.fields[0];
  const agg = ['sum', 'count', 'avg'].includes(raw.agg) ? raw.agg : 'sum';
  const metric = NUMERIC_METRICS.has(String(raw.metric || '').trim()) ? String(raw.metric).trim() : spec.defaultMetric;
  const sort = raw.sort === 'asc' ? 'asc' : 'desc';
  return { dataset, groupBy, agg, metric, sort };
}

function sanitizeIntentPayload(raw, role, message, now) {
  const fallback = classifyIntentRuleBased(message, now);
  if (!raw || typeof raw !== 'object') return fallback;
  let intent = String(raw.intent || '').trim();
  if (!ALLOWED_INTENTS.includes(intent)) return fallback;
  if (intent === 'help' && fallback.intent !== 'help') {
    intent = fallback.intent;
  }
  if (role === 'performax_viewer' && ADMIN_ONLY_INTENTS.has(intent)) {
    return { intent: 'promax_summary', year: null, months: [], limit: 5, query: '', tableQuery: null };
  }
  // Keep period extraction 100% deterministic so small local models cannot hallucinate stale years.
  const year = fallback.year;
  const months = fallback.months;
  const limit = Number.isInteger(raw.limit) && raw.limit >= 1 && raw.limit <= 15 ? raw.limit : fallback.limit;
  const query = typeof raw.query === 'string' ? raw.query.trim().slice(0, 80) : '';
  const tableQuery = fallback.tableQuery || sanitizeTableQuery(raw.tableQuery);
  return { intent, year, months, limit, query, tableQuery };
}

function parseJsonLoose(text) {
  const str = String(text || '').trim();
  try { return JSON.parse(str); } catch {}
  const match = str.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

export async function classifyIntentHybrid(message, { role = 'admin', env = process.env, fetchImpl = fetch, now = new Date(), history = [] } = {}) {
  const prompt = buildIntentPrompt(message, role, history);

  // 1. Self-hosted Ollama (Hybrid Intent-Only: zero financial numbers sent out)
  if (env.OLLAMA_URL?.trim()) {
    try {
      const base = env.OLLAMA_URL.trim().replace(/\/+$/, '');
      const model = env.OLLAMA_MODEL?.trim() || 'qwen2.5:0.5b';
      const response = await fetchImpl(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          prompt,
          format: 'json',
          stream: false,
          options: { temperature: 0, num_predict: 160 },
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (response.ok) {
        const body = await response.json();
        const parsed = parseJsonLoose(body?.response);
        if (parsed) {
          return { ...sanitizeIntentPayload(parsed, role, message, now), engine: `ollama:${model}` };
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  // 2. Optional Groq API free tier (Hybrid Intent-Only)
  if (env.GROQ_API_KEY?.trim()) {
    try {
      const model = env.GROQ_MODEL?.trim() || 'llama-3.1-8b-instant';
      const response = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.GROQ_API_KEY.trim()}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 160,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: prompt }],
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const body = await response.json();
        const parsed = parseJsonLoose(body?.choices?.[0]?.message?.content);
        if (parsed) {
          return { ...sanitizeIntentPayload(parsed, role, message, now), engine: `groq:${model}` };
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  // 3. Built-in deterministic fuzzy rule-based engine
  return { ...classifyIntentRuleBased(message, now), engine: 'local-rules' };
}

function buildChannelData(data) {
  return {
    rekap: data.rekap || [],
    kuponku: data.kuponku || [],
    kuponkuChannel: data.kuponkuChannel || [],
    sms: data.sms || [],
    medsos: data.medsos || [],
    waba: data.waba || [],
    summaryKuponku: data.summaryKuponku || [],
  };
}

function matchesEntity(row, needle) {
  const q = String(needle || '').trim().toLowerCase();
  if (!q) return false;
  return ['brand', 'nama_merchant', 'nama_perusahaan', 'company', 'sales'].some(field =>
    String(row?.[field] || '').toLowerCase().includes(q)
  );
}

function matchesPeriod(row, params) {
  if (params.year && Number(row?.year ?? row?.tahun) !== Number(params.year)) return false;
  if (params.months?.length && !params.months.includes(Number(row?.month))) return false;
  return true;
}

function countField(rows, field) {
  const map = new Map();
  for (const r of rows) {
    const val = String(r?.[field] || '').trim() || '(Kosong)';
    map.set(val, (map.get(val) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function formatCorrectionNote(hits) {
  const notes = hits
    .filter(h => !h.exact && h.matched)
    .map(h => `"${h.matched}" → "${h.label}"`);
  if (hits.some(h => h.fromHistory)) {
    return `(menggunakan konteks sebelumnya: ${hits.map(h => `"${h.label}"`).join(', ')})`;
  }
  return notes.length ? `(koreksi typo otomatis: ${notes.join(', ')})` : '';
}

function handleQueryTable(data, params, updatedAt, entityFilter = '', note = '') {
  const tq = params.tableQuery;
  if (!tq || !QUERYABLE_DATASETS[tq.dataset]) {
    return handleOverview(data, params, updatedAt);
  }
  const spec = QUERYABLE_DATASETS[tq.dataset];
  const rawRows = Array.isArray(data[tq.dataset]) ? data[tq.dataset] : [];
  const rows = rawRows.filter(r => matchesPeriod(r, params) && (!entityFilter || matchesEntity(r, entityFilter)));
  const periodLabel = describePeriod(params);

  if (!rows.length) {
    return {
      source: `Snapshot (${spec.label})`,
      updatedAt,
      answer: `Tidak ada data di ${spec.label}${entityFilter ? ` untuk "${entityFilter}"` : ''} pada periode ${periodLabel}.`,
    };
  }

  const groups = new Map();
  for (const r of rows) {
    let keyVal = r?.[tq.groupBy];
    if (tq.groupBy === 'month') {
      const m = Number(keyVal);
      keyVal = m >= 1 && m <= 12 ? MONTH_NAMES_ID[m] : '(Tanpa Bulan)';
    } else {
      keyVal = String(keyVal ?? '').trim() || '(Kosong)';
    }
    if (!groups.has(keyVal)) groups.set(keyVal, { label: keyVal, sum: 0, count: 0 });
    const g = groups.get(keyVal);
    g.sum += Number(r?.[tq.metric]) || 0;
    g.count += 1;
  }

  const valueOf = (g) => {
    if (tq.agg === 'count') return g.count;
    if (tq.agg === 'avg') return g.count ? g.sum / g.count : 0;
    return g.sum;
  };
  const ranked = [...groups.values()]
    .sort((a, b) => (tq.sort === 'asc' ? valueOf(a) - valueOf(b) : valueOf(b) - valueOf(a)))
    .slice(0, params.limit || 5);

  const isCount = tq.agg === 'count';
  const lines = [
    `Analisis ${spec.label}${entityFilter ? ` — ${entityFilter}` : ''} (${periodLabel})`,
    `Dikelompokkan per: ${tq.groupBy} (${isCount ? 'jumlah baris' : `${tq.agg} ${tq.metric}`})`,
    ...(note ? [note] : []),
    '',
    ...ranked.map((g, i) => {
      const formatted = isCount ? `${formatNumber(g.count)} baris` : `${formatRupiah(valueOf(g))} (${formatNumber(g.count)} baris)`;
      return `${i + 1}. ${g.label}: ${formatted}`;
    }),
    '',
    `Sumber data: ${spec.label} (update: ${formatDateTimeId(updatedAt)}).`,
  ];
  return { source: `Query Table (${spec.label})`, updatedAt, answer: lines.join('\n') };
}

function summarizeBrandCompact(data, entity, params) {
  const rekapRows = (data.rekap || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const kcRows = (data.kuponkuChannel || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const smsRows = (data.sms || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const medsosRows = (data.medsos || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const wabaRows = (data.waba || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const outRows = (data.outstanding || []).filter(r => matchesEntity(r, entity));

  const invoiceDpp = rekapRows.reduce((s, r) => s + (Number(r.revenue_dpp) || 0), 0);
  const usageTotal =
    kcRows.reduce((s, r) => s + (Number(r.nominal) || 0), 0) +
    smsRows.reduce((s, r) => s + (Number(r.total) || 0), 0) +
    medsosRows.reduce((s, r) => s + (Number(r.total_usage) || 0), 0) +
    wabaRows.reduce((s, r) => s + (Number(r.total_price) || 0), 0);
  const outTotal = outRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const pm = countField(kcRows, 'payment_method').map(([k, v]) => `${k} (${v})`).join(', ') || '-';
  return { entity, invoiceDpp, usageTotal, rekapCount: rekapRows.length, kcCount: kcRows.length, outTotal, outCount: outRows.length, pm };
}

function handleCompareBrands(data, params, hits, updatedAt) {
  const periodLabel = describePeriod(params);
  const note = formatCorrectionNote(hits);
  const lines = [
    `Perbandingan Brand — ${hits.map(h => h.label).join(' vs ')} (${periodLabel})`,
    ...(note ? [note] : []),
  ];
  for (const hit of hits) {
    const s = summarizeBrandCompact(data, hit.label, params);
    lines.push(
      '',
      `• ${s.entity}:`,
      `  - Revenue Invoice (DPP): ${formatRupiah(s.invoiceDpp)} (${formatNumber(s.rekapCount)} baris)`,
      `  - Total Usage / Nominal: ${formatRupiah(s.usageTotal)} (Kuponku: ${formatNumber(s.kcCount)} campaign)`,
      `  - Payment Method: ${s.pm}`,
      `  - Outstanding (> 60 hari): ${formatRupiah(s.outTotal)} (${formatNumber(s.outCount)} item)`,
    );
  }
  lines.push('', `Sumber data: Snapshot SharePoint — Semua Sheet (update: ${formatDateTimeId(updatedAt)}).`);
  return { source: 'Perbandingan Brand (Semua Sheet)', updatedAt, answer: lines.join('\n') };
}

function handleOverview(data, params, updatedAt) {
  const channelData = buildChannelData(data);
  const filters = { year: params.year || undefined, months: params.months || [] };
  const m = computeAllMetrics(data.rekap || [], data.hpp || [], filters, channelData);
  const periodLabel = describePeriod(params);
  return {
    source: 'Snapshot Redis (SharePoint)',
    updatedAt,
    answer: [
      `Ringkasan Advertising — ${periodLabel}`,
      `• Revenue Invoice (DPP): ${formatRupiah(m.revenueInvoice)} (${formatNumber(m.revenueInvoiceRowCount)} baris)`,
      `• Revenue Usage: ${formatRupiah(m.revenueUsage)} (${formatNumber(m.revenueUsageRowCount)} baris)`,
      `• Total HPP: ${formatRupiah(m.totalHPP)}`,
      `• GOP: ${formatRupiah(m.gop)} (Margin ${m.gopMargin.toFixed(1)}%)`,
      '',
      `Sumber data: Snapshot SharePoint (update: ${formatDateTimeId(updatedAt)}).`,
    ].join('\n'),
  };
}

function handleChannels(data, params, updatedAt) {
  const channelData = buildChannelData(data);
  const sources = filterChannelUsageRows(channelData, { year: params.year || undefined, months: params.months || [] });
  const kuponkuTotal = (sources.kuponkuUsageRows || []).reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const sms = calcSmsChannelKpis(sources.sms || []);
  const medsos = calcMedsosChannelKpis(sources.medsos || []);
  const waba = calcWabaChannelKpis(sources.waba || []);
  const total = kuponkuTotal + sms.usage + medsos.usage + waba.usage;
  const periodLabel = describePeriod(params);
  return {
    source: 'Snapshot Redis (SharePoint)',
    updatedAt,
    answer: [
      `Ringkasan Usage per Channel — ${periodLabel}`,
      `• Kuponku: ${formatRupiah(kuponkuTotal)} (${formatNumber((sources.kuponkuUsageRows || []).length)} baris)`,
      `• SMS: ${formatRupiah(sms.usage)} (HPP: ${formatRupiah(sms.hpp)})`,
      `• Medsos: ${formatRupiah(medsos.usage)} (${formatNumber(medsos.campaigns)} campaign)`,
      `• WABA: ${formatRupiah(waba.usage)} (${formatNumber(waba.sent)} terkirim)`,
      `Total Usage: ${formatRupiah(total)}`,
      '',
      `Sumber data: Snapshot SharePoint (update: ${formatDateTimeId(updatedAt)}).`,
    ].join('\n'),
  };
}

function handleTopBrands(data, params, updatedAt) {
  const channelData = buildChannelData(data);
  const sources = filterChannelUsageRows(channelData, { year: params.year || undefined, months: params.months || [] });
  const byBrand = new Map();
  const add = (brand, amount) => {
    const label = String(brand || '').trim() || 'Tanpa Brand';
    const key = label.toLowerCase();
    if (!byBrand.has(key)) byBrand.set(key, { brand: label, usage: 0 });
    byBrand.get(key).usage += Number(amount) || 0;
  };
  for (const r of sources.kuponkuUsageRows || []) add(r.brand, r.amount);
  for (const r of sources.sms || []) add(r.brand, r.total);
  for (const r of sources.medsos || []) add(r.brand, r.total_usage);
  for (const r of sources.waba || []) add(r.brand, r.total_price);

  const ranked = [...byBrand.values()].sort((a, b) => b.usage - a.usage).slice(0, params.limit || 5);
  const periodLabel = describePeriod(params);
  if (!ranked.length) {
    return { source: 'Snapshot Redis (SharePoint)', updatedAt, answer: `Tidak ada data usage brand untuk periode ${periodLabel}.` };
  }
  return {
    source: 'Snapshot Redis (SharePoint)',
    updatedAt,
    answer: [
      `Top ${ranked.length} Brand berdasarkan Usage — ${periodLabel}`,
      ...ranked.map((item, idx) => `${idx + 1}. ${item.brand}: ${formatRupiah(item.usage)}`),
      '',
      `Sumber data: Snapshot SharePoint (update: ${formatDateTimeId(updatedAt)}).`,
    ].join('\n'),
  };
}

function handleSales(data, params, updatedAt) {
  const channelData = buildChannelData(data);
  const result = computeSalesRevenue(channelData, { year: params.year || undefined, months: params.months || [] });
  const ranked = [...result.rows].sort((a, b) => b.revenueUsage - a.revenueUsage).slice(0, params.limit || 5);
  const periodLabel = describePeriod(params);
  if (!ranked.length) {
    return { source: 'Snapshot Redis (SharePoint)', updatedAt, answer: `Tidak ada data sales untuk periode ${periodLabel}.` };
  }
  return {
    source: 'Snapshot Redis (SharePoint)',
    updatedAt,
    answer: [
      `Top ${ranked.length} Sales berdasarkan Revenue Usage — ${periodLabel}`,
      ...ranked.map((row, idx) => `${idx + 1}. ${row.sales || 'Tanpa sales'} — Usage: ${formatRupiah(row.revenueUsage)} | Invoice: ${formatRupiah(row.revenueInvoice)}`),
      '',
      `Sumber data: Snapshot SharePoint (update: ${formatDateTimeId(updatedAt)}).`,
    ].join('\n'),
  };
}

function handleOutstanding(data, params, updatedAt) {
  const rows = Array.isArray(data.outstanding) ? data.outstanding : [];
  if (!rows.length) {
    const note = data.outstandingError ? ` (${data.outstandingError})` : '';
    return { source: 'Snapshot Redis (Outstanding)', updatedAt, answer: `Belum ada data outstanding yang tercatat di snapshot saat ini${note}.` };
  }
  const total = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const sorted = [...rows].sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0)).slice(0, params.limit || 5);
  return {
    source: 'Snapshot Redis (Outstanding)',
    updatedAt,
    answer: [
      `Ringkasan Outstanding (> 60 hari, belum DONE)`,
      `• Jumlah tagihan: ${formatNumber(rows.length)} item`,
      `• Total nilai: ${formatRupiah(total)}`,
      '',
      `Top ${sorted.length} terbesar:`,
      ...sorted.map((r, i) => `${i + 1}. ${r.brand || r.company || '-'} (${r.sales || '-'}) — ${r.amount == null ? 'N/A' : formatRupiah(r.amount)} | overdue: ${r.overdue}`),
      '',
      `Sumber data: Workbook Outstanding (update: ${formatDateTimeId(updatedAt)}).`,
    ].join('\n'),
  };
}

function handlePaymentMethod(data, params, updatedAt, entityFilter = '', note = '') {
  const periodLabel = describePeriod(params);
  const kcRows = (data.kuponkuChannel || []).filter(r => matchesPeriod(r, params) && (!entityFilter || matchesEntity(r, entityFilter)));
  const rekapRows = (data.rekap || []).filter(r => matchesPeriod(r, params) && (!entityFilter || matchesEntity(r, entityFilter)));
  const smsRows = (data.sms || []).filter(r => matchesPeriod(r, params) && (!entityFilter || matchesEntity(r, entityFilter)));

  const pmCounts = new Map();
  for (const r of kcRows) {
    const pm = String(r.payment_method || '').trim() || '(Kosong)';
    if (!pmCounts.has(pm)) pmCounts.set(pm, { count: 0, total: 0 });
    const entry = pmCounts.get(pm);
    entry.count++;
    entry.total += Number(r.nominal || r.total || r.budget || 0);
  }
  const rekapStatus = countField(rekapRows, 'status_payment');
  const smsStatus = countField(smsRows, 'status_payment');

  const lines = [
    entityFilter
      ? `Payment Method & Status Pembayaran — ${entityFilter} (${periodLabel})`
      : `Ringkasan Payment Method & Status Pembayaran (${periodLabel})`,
    ...(note ? [note] : []),
  ];

  if (pmCounts.size) {
    lines.push('', '• Kuponku Channel (payment_method):');
    for (const [pm, info] of [...pmCounts.entries()].sort((a, b) => b[1].count - a[1].count)) {
      lines.push(`  - ${pm}: ${formatNumber(info.count)} baris${info.total ? ` (${formatRupiah(info.total)})` : ''}`);
    }
  } else {
    lines.push('', '• Kuponku Channel: tidak ada baris payment_method yang cocok.');
  }

  if (rekapStatus.length) {
    lines.push('', '• Status Payment di REKAP:');
    for (const [st, cnt] of rekapStatus) lines.push(`  - ${st}: ${formatNumber(cnt)} baris`);
  }
  if (smsStatus.length) {
    lines.push('', '• Status Payment di SMS:');
    for (const [st, cnt] of smsStatus) lines.push(`  - ${st}: ${formatNumber(cnt)} baris`);
  }

  lines.push('', `Sumber data: Snapshot SharePoint (update: ${formatDateTimeId(updatedAt)}).`);
  return { source: 'Snapshot SharePoint (Semua Sheet)', updatedAt, answer: lines.join('\n') };
}

function handleBelumAdaReport(data, params, updatedAt) {
  const rows = (data.belumAdaReport || []).filter(r => matchesPeriod(r, params));
  const periodLabel = describePeriod(params);
  if (!rows.length) {
    return { source: 'Snapshot Redis (BELUM ADA REPORT)', updatedAt, answer: `Tidak ada data Belum Ada Report untuk periode ${periodLabel}.` };
  }
  const pipeline = rows.reduce((sum, r) => sum + (Number(r.nominal_pipeline) || 0), 0);
  const top = [...rows].sort((a, b) => (Number(b.nominal_pipeline) || 0) - (Number(a.nominal_pipeline) || 0)).slice(0, params.limit || 5);
  return {
    source: 'Snapshot Redis (BELUM ADA REPORT)',
    updatedAt,
    answer: [
      `Ringkasan Belum Ada Report — ${periodLabel}`,
      `• Jumlah item: ${formatNumber(rows.length)}`,
      `• Total nominal pipeline: ${formatRupiah(pipeline)}`,
      '',
      `Top ${top.length}:`,
      ...top.map((r, i) => `${i + 1}. ${r.brand || r.nama_perusahaan || '-'} (${r.provider || '-'}) — ${formatRupiah(r.nominal_pipeline)} | ${r.status_report || '-'}`),
      '',
      `Sumber data: Snapshot SharePoint (update: ${formatDateTimeId(updatedAt)}).`,
    ].join('\n'),
  };
}

function handleBakCampaign(data, params, updatedAt) {
  const rows = (data.bakCampaign || []).filter(r => matchesPeriod(r, params));
  const periodLabel = describePeriod(params);
  if (!rows.length) {
    return { source: 'Snapshot Redis (BAK CAMPAIGN)', updatedAt, answer: `Tidak ada data BAK Campaign untuk periode ${periodLabel}.` };
  }
  const statuses = countField(rows, 'status_approval_bak');
  return {
    source: 'Snapshot Redis (BAK CAMPAIGN)',
    updatedAt,
    answer: [
      `Ringkasan BAK Campaign — ${periodLabel}`,
      `• Jumlah item: ${formatNumber(rows.length)}`,
      ...(statuses.length ? ['', 'Status approval BAK:', ...statuses.slice(0, 6).map(([s, c]) => `  - ${s}: ${formatNumber(c)} baris`)] : []),
      '',
      `Sumber data: Snapshot SharePoint (update: ${formatDateTimeId(updatedAt)}).`,
    ].join('\n'),
  };
}

function handleEntityLookup(data, params, entity, updatedAt, note = '') {
  const periodLabel = describePeriod(params);
  const rekapRows = (data.rekap || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const kcRows = (data.kuponkuChannel || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const smsRows = (data.sms || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const medsosRows = (data.medsos || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const wabaRows = (data.waba || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));
  const outRows = (data.outstanding || []).filter(r => matchesEntity(r, entity));
  const barRows = (data.belumAdaReport || []).filter(r => matchesEntity(r, entity) && matchesPeriod(r, params));

  const totalMatches = rekapRows.length + kcRows.length + smsRows.length + medsosRows.length + wabaRows.length + outRows.length + barRows.length;
  if (!totalMatches) {
    return {
      source: 'Snapshot SharePoint (Semua Sheet)',
      updatedAt,
      answer: `Tidak ditemukan data untuk "${entity}" pada periode ${periodLabel}. Coba sebut tanpa tahun atau cek ejaan nama brand.`,
    };
  }

  const lines = [
    `Ringkasan Lengkap: ${entity} — ${periodLabel}`,
    ...(note ? [note] : []),
  ];

  if (kcRows.length) {
    const pmCounts = countField(kcRows, 'payment_method');
    const kcNominal = kcRows.reduce((s, r) => s + (Number(r.nominal) || 0), 0);
    lines.push('', `• Kuponku (${formatNumber(kcRows.length)} campaign, nominal ${formatRupiah(kcNominal)}):`);
    lines.push(`  Payment method: ${pmCounts.map(([k, v]) => `${k} (${v})`).join(', ')}`);
    const bakStatuses = countField(kcRows, 'status_approval_bak');
    if (bakStatuses.length) lines.push(`  Status BAK: ${bakStatuses.slice(0, 4).map(([k, v]) => `${k} (${v})`).join(', ')}`);
  }

  if (rekapRows.length) {
    const rev = rekapRows.reduce((s, r) => s + (Number(r.revenue_dpp) || 0), 0);
    const pay = countField(rekapRows, 'status_payment');
    const subs = countField(rekapRows, 'sub_produk');
    const sales = countField(rekapRows, 'sales').filter(([k]) => k !== '(Kosong)');
    lines.push('', `• REKAP Invoice (${formatNumber(rekapRows.length)} baris, DPP ${formatRupiah(rev)}):`);
    lines.push(`  Status payment: ${pay.map(([k, v]) => `${k} (${v})`).join(', ')}`);
    if (subs.length) lines.push(`  Sub produk: ${subs.slice(0, 4).map(([k, v]) => `${k} (${v})`).join(', ')}`);
    if (sales.length) lines.push(`  Sales: ${sales.slice(0, 4).map(([k]) => k).join(', ')}`);
  }

  if (smsRows.length) {
    const total = smsRows.reduce((s, r) => s + (Number(r.total) || 0), 0);
    const pay = countField(smsRows, 'status_payment');
    lines.push('', `• SMS: ${formatNumber(smsRows.length)} baris, usage ${formatRupiah(total)} | status: ${pay.map(([k, v]) => `${k} (${v})`).join(', ')}`);
  }
  if (medsosRows.length) {
    const total = medsosRows.reduce((s, r) => s + (Number(r.total_usage) || 0), 0);
    lines.push('', `• Medsos: ${formatNumber(medsosRows.length)} baris, usage ${formatRupiah(total)}`);
  }
  if (wabaRows.length) {
    const total = wabaRows.reduce((s, r) => s + (Number(r.total_price) || 0), 0);
    lines.push('', `• WABA: ${formatNumber(wabaRows.length)} baris, usage ${formatRupiah(total)}`);
  }
  if (barRows.length) {
    const pipe = barRows.reduce((s, r) => s + (Number(r.nominal_pipeline) || 0), 0);
    lines.push('', `• Belum Ada Report: ${formatNumber(barRows.length)} baris (pipeline ${formatRupiah(pipe)})`);
  }
  if (outRows.length) {
    const total = outRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    lines.push('', `• Outstanding (> 60 hari): ${formatNumber(outRows.length)} tagihan (${formatRupiah(total)})`);
  }

  lines.push('', `Sumber data: Snapshot SharePoint — Semua Sheet (update: ${formatDateTimeId(updatedAt)}).`);
  return { source: 'Snapshot SharePoint (Semua Sheet)', updatedAt, answer: lines.join('\n') };
}

async function handleDeposit(env, requestImpl) {
  if (!env.ACCOUNT_BALANCES_API_URL || !env.ACCOUNT_BALANCES_API_TOKEN) {
    return { source: 'Account Balances API', updatedAt: null, answer: 'Sumber Saldo Deposit (Account Balances API) belum dikonfigurasi di environment server ini.' };
  }
  const rows = await loadDepositData(env, requestImpl);
  const total = rows.reduce((sum, r) => sum + (Number(r.balance ?? r.amount ?? 0) || 0), 0);
  const top = [...rows].sort((a, b) => (Number(b.balance ?? b.amount ?? 0) || 0) - (Number(a.balance ?? a.amount ?? 0) || 0)).slice(0, 5);
  return {
    source: 'Account Balances API (Live)',
    updatedAt: new Date().toISOString(),
    answer: [
      `Ringkasan Saldo Deposit Terbaru`,
      `• Jumlah akun: ${formatNumber(rows.length)}`,
      `• Total saldo: ${formatRupiah(total)}`,
      ...(top.length ? ['', 'Top 5 saldo terbesar:', ...top.map((r, i) => `${i + 1}. ${r.account_name || r.name || r.brand || r.id || '-'} — ${formatRupiah(r.balance ?? r.amount ?? 0)}`)] : []),
    ].join('\n'),
  };
}

async function handlePromax(env, requestImpl) {
  if (!env.KUPONKU_PROMAX_API_KEY || !env.KUPONKU_PROMAX_BASE_URL) {
    return { source: 'Kuponku Performax API', updatedAt: null, answer: 'API Kuponku Performax belum dikonfigurasi di environment server ini.' };
  }
  const campaigns = await fetchPromaxPages(env, 'campaigns', {}, requestImpl);
  const brands = campaignBrands(campaigns);
  return {
    source: 'Kuponku Performax API (Live)',
    updatedAt: new Date().toISOString(),
    answer: [
      `Ringkasan Katalog Kuponku Performax`,
      `• Total brand aktif/terdaftar: ${formatNumber(brands.length)}`,
      `• Total campaign: ${formatNumber(campaigns.length)}`,
      ...(brands.length ? ['', `Contoh brand: ${brands.slice(0, 8).map(b => b.name).join(', ')}${brands.length > 8 ? ', …' : ''}`] : []),
    ].join('\n'),
  };
}

function handleHelp(role, updatedAt) {
  const tips = role === 'performax_viewer'
    ? ['• "Ringkasan katalog Kuponku Performax"']
    : [
        '• "Ringkasan revenue bulan ini" / "Bulan mana revenue 2026 paling tinggi?"',
        '• "Payment method burgr king 2026" (tahan typo!)',
        '• "Bandingkan Burger King vs KFC 2026"',
        '• "Kalau di 2025 bagaimana?" (mengingat konteks chat)',
        '• "Siapa sales dengan outstanding terbanyak?"',
        '• "Top 5 brand berdasarkan usage"',
        '• "Belum ada report bulan ini"',
        '• "Cek saldo deposit terbaru"',
      ];
  return { source: 'Asisten Lokal', updatedAt, answer: ['Aku bisa bantu menjawab dari semua data dashboard berikut:', ...tips].join('\n') };
}

export async function runChatTool(intentPayload, { role = 'admin', snapshot = null, env = process.env, fetchImpl = fetch, rawMessage = '', history = [] } = {}) {
  if (role === 'performax_viewer' && ADMIN_ONLY_INTENTS.has(intentPayload.intent)) {
    return { source: 'Kontrol Akses (RBAC)', updatedAt: null, answer: 'Akun ini hanya memiliki akses ke data Kuponku Performax.' };
  }

  if (intentPayload.intent === 'promax_summary') return handlePromax(env, fetchImpl);
  if (intentPayload.intent === 'deposit_summary') return handleDeposit(env, fetchImpl);
  if (!snapshot) {
    if (intentPayload.intent === 'help') return handleHelp(role, null);
    return { source: 'Snapshot Redis', updatedAt: null, answer: 'Snapshot data belum tersedia. Klik tombol perbarui data di dashboard terlebih dahulu.' };
  }

  const { data, updatedAt, version } = decodeServerSnapshot(snapshot);
  const directHits = role === 'admin' ? findEntitiesInMessage(rawMessage, data, version, 2) : [];

  // Multi-turn follow-up: inherit last mentioned brand if the user asks "kalau 2025 bagaimana?" / "payment methodnya?"
  let hits = directHits;
  const isFollowUp = /\b(kalau|klo|gimana|bagaimana|terus|lalu|juga|nya)\b/i.test(rawMessage) && (intentPayload.year || intentPayload.months?.length || intentPayload.intent === 'payment_method_summary' || intentPayload.intent === 'help');
  if (role === 'admin' && !hits.length && isFollowUp && intentPayload.intent !== 'query_table') {
    const prev = findEntityFromHistory(history, data, version);
    if (prev) hits = [prev];
  }

  const note = formatCorrectionNote(hits);

  // Compare 2+ brands side-by-side
  if (role === 'admin' && (intentPayload.intent === 'compare_brands' || /\b(bandingkan|compare|vs|versus)\b/i.test(rawMessage))) {
    if (hits.length >= 2) return handleCompareBrands(data, intentPayload, hits, updatedAt);
    return {
      source: 'Perbandingan Brand',
      updatedAt,
      answer: hits.length === 1
        ? `Baru menemukan 1 brand ("${hits[0].label}") dari pertanyaanmu. Pastikan nama brand kedua ada di data (contoh: "bandingkan ${hits[0].label} vs <brand lain>").`
        : 'Belum menemukan dua nama brand yang cocok di data untuk dibandingkan. Cek ejaan nama kedua brand lalu coba lagi.',
    };
  }

  // Generic analytical table query (e.g. "bulan mana revenue 2026 paling tinggi?")
  if (intentPayload.intent === 'query_table' && intentPayload.tableQuery) {
    return handleQueryTable(data, intentPayload, updatedAt, hits[0]?.label || '', note);
  }

  // Auto-route entity questions (exact or typo-corrected) across ALL sheets
  if (hits.length && ['help', 'entity_lookup', 'payment_method_summary', 'overview_summary', 'top_brands'].includes(intentPayload.intent)) {
    if (intentPayload.intent === 'payment_method_summary' || fuzzyHasWord(tokenizeQuery(rawMessage), ['payment', 'method', 'metode', 'pembayaran', 'bayar'])) {
      return handlePaymentMethod(data, intentPayload, updatedAt, hits[0].label, note);
    }
    return handleEntityLookup(data, intentPayload, hits[0].label, updatedAt, note);
  }

  switch (intentPayload.intent) {
    case 'overview_summary': return handleOverview(data, intentPayload, updatedAt);
    case 'channel_summary': return handleChannels(data, intentPayload, updatedAt);
    case 'top_brands': return handleTopBrands(data, intentPayload, updatedAt);
    case 'sales_summary': return handleSales(data, intentPayload, updatedAt);
    case 'outstanding_summary': return handleOutstanding(data, intentPayload, updatedAt);
    case 'payment_method_summary': return handlePaymentMethod(data, intentPayload, updatedAt);
    case 'belum_ada_report': return handleBelumAdaReport(data, intentPayload, updatedAt);
    case 'bak_campaign': return handleBakCampaign(data, intentPayload, updatedAt);
    default: return handleHelp(role, updatedAt);
  }
}
