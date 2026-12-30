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
]);

let cachedSnapshotVersion = null;
let cachedSnapshotData = null;
let cachedEntityIndexVersion = null;
let cachedEntityIndex = null;

function getEntityIndex(data, version) {
  if (cachedEntityIndexVersion === version && cachedEntityIndex) return cachedEntityIndex;
  const counts = new Map();
  const add = (raw) => {
    const val = String(raw || '').trim().replace(/\s+/g, ' ');
    if (val.length < 3) return;
    const norm = val.toLowerCase();
    // Ignore generic noise tokens
    if (/^(n\/a|none|null|total|all|paid|done|yes|no|sms|waba|medsos|kuponku|regular|broadcast|active|inactive|pending|deposit|prepaid)$/i.test(norm)) return;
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
  // Sort longest first so "burger king indonesia" wins over "burger"
  cachedEntityIndex = [...counts.entries()]
    .map(([norm, info]) => ({ norm, label: info.label, count: info.count }))
    .sort((a, b) => b.norm.length - a.norm.length || b.count - a.count);
  cachedEntityIndexVersion = version;
  return cachedEntityIndex;
}

export function findEntityInMessage(message, data, version) {
  if (!message || !data) return null;
  const lower = String(message).toLowerCase().replace(/\s+/g, ' ');
  const index = getEntityIndex(data, version);
  for (const entry of index) {
    // Word-boundary check so short names don't match inside unrelated words
    const escaped = entry.norm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(lower)) {
      return entry.label;
    }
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
      if (new RegExp(`\\b${alias}\\b`, 'i').test(lower)) {
        months.push(num);
      }
    }
    months = [...new Set(months)].sort((a, b) => a - b);
  }

  return { year, months };
}

function extractLimit(text, fallback = 5) {
  const match = String(text || '').toLowerCase().match(/\btop\s*(\d{1,2})\b|\b(\d{1,2})\s*(besar|terbesar|teratas)\b/);
  const val = Number(match?.[1] || match?.[2] || fallback);
  return Number.isFinite(val) && val > 0 ? Math.min(val, 15) : fallback;
}

function describePeriod({ year, months }) {
  if (months?.length && year) return `${months.map(m => MONTH_NAMES_ID[m]).join(', ')} ${year}`;
  if (months?.length) return `${months.map(m => MONTH_NAMES_ID[m]).join(', ')} (semua tahun)`;
  if (year) return `Tahun ${year}`;
  return 'Semua periode tersedia';
}

export function classifyIntentRuleBased(message, now = new Date()) {
  const lower = String(message || '').toLowerCase().trim();
  const period = extractPeriodFromText(lower, now);
  const limit = extractLimit(lower, 5);

  if (/\b(halo|hai|hi|hello|bantuan|help|bisa apa|menu|panduan)\b/.test(lower)) {
    return { intent: 'help', ...period, limit, query: '' };
  }
  if (/\b(promax|performax|kuponku\s+promax|campaign\s+performax)\b/.test(lower)) {
    return { intent: 'promax_summary', ...period, limit, query: '' };
  }
  if (/\b(deposit|saldo|balance|account\s+balance)\b/.test(lower)) {
    return { intent: 'deposit_summary', ...period, limit, query: '' };
  }
  if (/\b(payment\s*method|metode\s*bayar|metode\s*pembayaran|cara\s*bayar|status\s*payment|status\s*pembayaran|prepaid|postpaid|credit\s*limit)\b/.test(lower)) {
    return { intent: 'payment_method_summary', ...period, limit, query: '' };
  }
  if (/\bbelum\s+ada\s+report\b|\bbelum\s+report\b|\bstatus\s+report\b/.test(lower)) {
    return { intent: 'belum_ada_report', ...period, limit, query: '' };
  }
  if (/\bbak\s+campaign\b|\bapproval\s+bak\b|\bstatus\s+bak\b/.test(lower)) {
    return { intent: 'bak_campaign', ...period, limit, query: '' };
  }
  if (/\b(outstanding|tunggakan|piutang|overdue|belum\s+bayar|jatuh\s+tempo|bupot)\b/.test(lower)) {
    return { intent: 'outstanding_summary', ...period, limit, query: '' };
  }
  if (/\b(sales|pic|marketing|account\s+executive)\b/.test(lower)) {
    return { intent: 'sales_summary', ...period, limit, query: '' };
  }
  if (/\b(brand|merchant|klien|client|perusahaan)\b/.test(lower)) {
    return { intent: 'top_brands', ...period, limit, query: '' };
  }
  if (/\b(channel|kanal|sms|medsos|waba|whatsapp|kuponku)\b/.test(lower)) {
    return { intent: 'channel_summary', ...period, limit, query: '' };
  }
  if (/\b(revenue|omzet|omset|pendapatan|hpp|gop|margin|usage|ringkasan|overview|rekap|total)\b/.test(lower)) {
    return { intent: 'overview_summary', ...period, limit, query: '' };
  }

  return { intent: 'help', ...period, limit, query: '' };
}

function buildIntentPrompt(message, role) {
  const catalog = role === 'performax_viewer'
    ? [
        '- promax_summary: katalog brand atau campaign Kuponku Performax',
        '- help: sapaan atau pertanyaan umum di luar data',
      ]
    : [
        '- overview_summary: ringkasan/total revenue, omzet, usage, HPP, GOP, margin',
        '- channel_summary: breakdown usage per channel (Kuponku, SMS, Medsos, WABA)',
        '- top_brands: peringkat/daftar brand atau merchant berdasarkan usage',
        '- sales_summary: peringkat/revenue per sales atau PIC',
        '- outstanding_summary: tagihan belum bayar, tunggakan, overdue, piutang, bupot',
        '- deposit_summary: saldo deposit atau account balance',
        '- promax_summary: katalog brand atau campaign Kuponku Performax',
        '- help: sapaan atau pertanyaan umum di luar data',
      ];
  return [
    'Kamu adalah router intent read-only untuk dashboard advertising Bahasa Indonesia.',
    'Balas HANYA JSON valid tanpa penjelasan.',
    'Daftar intent:',
    ...catalog,
    'Format: {"intent":"...","year":null,"months":[],"limit":5,"query":""}',
    `Pertanyaan: ${JSON.stringify(String(message || '').slice(0, 500))}`,
  ].join('\n');
}

function sanitizeIntentPayload(raw, role, message, now) {
  const fallback = classifyIntentRuleBased(message, now);
  if (!raw || typeof raw !== 'object') return fallback;
  let intent = String(raw.intent || '').trim();
  if (!ALLOWED_INTENTS.includes(intent)) return fallback;
  // Small local models (e.g. 0.5b) occasionally fall back to "help" on clear domain queries.
  if (intent === 'help' && fallback.intent !== 'help') {
    intent = fallback.intent;
  }
  if (role === 'performax_viewer' && ADMIN_ONLY_INTENTS.has(intent)) {
    return { intent: 'promax_summary', year: null, months: [], limit: 5, query: '' };
  }
  // Keep period extraction 100% deterministic so small local models cannot hallucinate stale years (e.g. 2023).
  const year = fallback.year;
  const months = fallback.months;
  const limit = Number.isInteger(raw.limit) && raw.limit >= 1 && raw.limit <= 15 ? raw.limit : fallback.limit;
  const query = typeof raw.query === 'string' ? raw.query.trim().slice(0, 80) : '';
  return { intent, year, months, limit, query };
}

function parseJsonLoose(text) {
  const str = String(text || '').trim();
  try { return JSON.parse(str); } catch {}
  const match = str.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

export async function classifyIntentHybrid(message, { role = 'admin', env = process.env, fetchImpl = fetch, now = new Date() } = {}) {
  const prompt = buildIntentPrompt(message, role);

  // 1. Self-hosted Ollama (Hybrid Intent-Only: only question text is sent, zero financial data)
  if (env.OLLAMA_URL?.trim()) {
    try {
      const base = env.OLLAMA_URL.trim().replace(/\/+$/, '');
      const model = env.OLLAMA_MODEL?.trim() || 'qwen2.5:1.5b';
      const response = await fetchImpl(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          prompt,
          format: 'json',
          stream: false,
          options: { temperature: 0, num_predict: 120 },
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
      // Fall through cleanly to next engine
    }
  }

  // 2. Optional Groq API free tier (Hybrid Intent-Only: only question text is sent)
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
          max_tokens: 120,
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
      // Fall through cleanly to deterministic rule-based engine
    }
  }

  // 3. Built-in deterministic rule-based engine (0 cost, 0 external calls, 100% local)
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
    return {
      source: 'Snapshot Redis (SharePoint)',
      updatedAt,
      answer: `Tidak ada data usage brand untuk periode ${periodLabel}.`,
    };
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
    return {
      source: 'Snapshot Redis (SharePoint)',
      updatedAt,
      answer: `Tidak ada data sales untuk periode ${periodLabel}.`,
    };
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
    return {
      source: 'Snapshot Redis (Outstanding)',
      updatedAt,
      answer: `Belum ada data outstanding yang tercatat di snapshot saat ini${note}.`,
    };
  }
  const total = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const sorted = [...rows]
    .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))
    .slice(0, params.limit || 5);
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

async function handleDeposit(env, requestImpl) {
  if (!env.ACCOUNT_BALANCES_API_URL || !env.ACCOUNT_BALANCES_API_TOKEN) {
    return {
      source: 'Account Balances API',
      updatedAt: null,
      answer: 'Sumber Saldo Deposit (Account Balances API) belum dikonfigurasi di environment server ini.',
    };
  }
  const rows = await loadDepositData(env, requestImpl);
  const total = rows.reduce((sum, r) => sum + (Number(r.balance ?? r.amount ?? 0) || 0), 0);
  const top = [...rows]
    .sort((a, b) => (Number(b.balance ?? b.amount ?? 0) || 0) - (Number(a.balance ?? a.amount ?? 0) || 0))
    .slice(0, 5);
  return {
    source: 'Account Balances API (Live)',
    updatedAt: new Date().toISOString(),
    answer: [
      `Ringkasan Saldo Deposit Terbaru`,
      `• Jumlah akun: ${formatNumber(rows.length)}`,
      `• Total saldo: ${formatRupiah(total)}`,
      ...(top.length ? [
        '',
        'Top 5 saldo terbesar:',
        ...top.map((r, i) => `${i + 1}. ${r.account_name || r.name || r.brand || r.id || '-'} — ${formatRupiah(r.balance ?? r.amount ?? 0)}`),
      ] : []),
    ].join('\n'),
  };
}

async function handlePromax(env, requestImpl) {
  if (!env.KUPONKU_PROMAX_API_KEY || !env.KUPONKU_PROMAX_BASE_URL) {
    return {
      source: 'Kuponku Performax API',
      updatedAt: null,
      answer: 'API Kuponku Performax belum dikonfigurasi di environment server ini.',
    };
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
      ...(brands.length ? [
        '',
        `Contoh brand: ${brands.slice(0, 8).map(b => b.name).join(', ')}${brands.length > 8 ? ', …' : ''}`,
      ] : []),
    ].join('\n'),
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
  if (params.year && Number(row?.year) !== Number(params.year)) return false;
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

function handlePaymentMethod(data, params, updatedAt, entityFilter = '') {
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

function handleEntityLookup(data, params, entity, updatedAt) {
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

  const lines = [`Ringkasan Lengkap: ${entity} — ${periodLabel}`];

  // Payment method (kuponkuChannel)
  if (kcRows.length) {
    const pmCounts = new Map();
    for (const r of kcRows) {
      const pm = String(r.payment_method || '').trim() || '(Kosong)';
      pmCounts.set(pm, (pmCounts.get(pm) || 0) + 1);
    }
    const kcNominal = kcRows.reduce((s, r) => s + (Number(r.nominal) || 0), 0);
    lines.push('', `• Kuponku (${formatNumber(kcRows.length)} campaign, nominal ${formatRupiah(kcNominal)}):`);
    lines.push(`  Payment method: ${[...pmCounts.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${v})`).join(', ')}`);
    const bakStatuses = countField(kcRows, 'status_approval_bak');
    if (bakStatuses.length) {
      lines.push(`  Status BAK: ${bakStatuses.slice(0, 4).map(([k, v]) => `${k} (${v})`).join(', ')}`);
    }
  }

  // Rekap invoice & status payment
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

  // Other channels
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

function handleHelp(role, updatedAt) {
  const tips = role === 'performax_viewer'
    ? ['• "Ringkasan katalog Kuponku Performax"']
    : [
        '• "Ringkasan revenue bulan ini" / "Ringkasan 2026"',
        '• "Usage per channel bulan lalu"',
        '• "Top 5 brand berdasarkan usage"',
        '• "Payment method Burger King di 2026"',
        '• "Top sales berdasarkan revenue"',
        '• "Daftar outstanding terbesar"',
        '• "Belum ada report bulan ini"',
        '• "Cek saldo deposit terbaru"',
        '• "Ringkasan Kuponku Performax"',
      ];
  return {
    source: 'Asisten Lokal',
    updatedAt,
    answer: [
      'Aku bisa bantu menjawab dari semua data dashboard berikut:',
      ...tips,
    ].join('\n'),
  };
}

export async function runChatTool(intentPayload, { role = 'admin', snapshot = null, env = process.env, fetchImpl = fetch, rawMessage = '' } = {}) {
  if (role === 'performax_viewer' && ADMIN_ONLY_INTENTS.has(intentPayload.intent)) {
    return {
      source: 'Kontrol Akses (RBAC)',
      updatedAt: null,
      answer: 'Akun ini hanya memiliki akses ke data Kuponku Performax.',
    };
  }

  if (intentPayload.intent === 'promax_summary') {
    return handlePromax(env, fetchImpl);
  }
  if (intentPayload.intent === 'deposit_summary') {
    return handleDeposit(env, fetchImpl);
  }
  if (!snapshot) {
    if (intentPayload.intent === 'help') return handleHelp(role, null);
    return {
      source: 'Snapshot Redis',
      updatedAt: null,
      answer: 'Snapshot data belum tersedia. Klik tombol perbarui data di dashboard terlebih dahulu.',
    };
  }

  const { data, updatedAt, version } = decodeServerSnapshot(snapshot);
  const detectedEntity = role === 'admin'
    ? (intentPayload.query || findEntityInMessage(rawMessage, data, version))
    : null;

  // Auto-route entity questions (e.g. "burger king di 2026 bagaimana payment methodnya") across ALL sheets
  if (detectedEntity && ['help', 'entity_lookup', 'payment_method_summary', 'overview_summary', 'top_brands'].includes(intentPayload.intent)) {
    if (intentPayload.intent === 'payment_method_summary' || /\b(payment\s*method|metode\s*bayar|metode\s*pembayaran|cara\s*bayar)\b/i.test(rawMessage)) {
      return handlePaymentMethod(data, intentPayload, updatedAt, detectedEntity);
    }
    return handleEntityLookup(data, intentPayload, detectedEntity, updatedAt);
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
