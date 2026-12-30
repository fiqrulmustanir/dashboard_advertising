import { DatabaseSync } from 'node:sqlite';

const TABLE_SCHEMAS = [
  {
    table: 'rekap',
    sourceKey: 'rekap',
    description: 'Data REKAP invoice & revenue (per invoice).',
    columns: [
      ['brand', 'TEXT'], ['nama_merchant', 'TEXT'], ['provider', 'TEXT'],
      ['invoice', 'TEXT'], ['date_invoice', 'TEXT'], ['due_date', 'TEXT'],
      ['sales', 'TEXT'], ['sub_produk', 'TEXT'], ['campaign', 'TEXT'],
      ['type', 'TEXT'], ['revenue_dpp', 'REAL'], ['total_revenue', 'REAL'],
      ['status_payment', 'TEXT'], ['status_bukpot', 'TEXT'],
      ['month', 'INTEGER'], ['year', 'INTEGER'],
    ],
  },
  {
    table: 'kuponku_channel',
    sourceKey: 'kuponkuChannel',
    description: 'Data campaign Kuponku (termasuk payment_method & status BAK).',
    columns: [
      ['tanggal', 'TEXT'], ['start_date', 'TEXT'], ['end_date', 'TEXT'],
      ['sales', 'TEXT'], ['payment_method', 'TEXT'], ['invoice', 'TEXT'],
      ['brand', 'TEXT'], ['nama_perusahaan', 'TEXT'], ['provider', 'TEXT'],
      ['status', 'TEXT'], ['status_approval_bak', 'TEXT'],
      ['jumlah_sms', 'REAL'], ['broadcast_success', 'REAL'], ['report_sistem', 'REAL'],
      ['bak', 'REAL'], ['nominal', 'REAL'], ['budget', 'REAL'], ['total', 'REAL'],
      ['month', 'INTEGER'], ['year', 'INTEGER'],
    ],
  },
  {
    table: 'sms',
    sourceKey: 'sms',
    description: 'Data usage & campaign SMS.',
    columns: [
      ['date', 'TEXT'], ['provider', 'TEXT'], ['invoice', 'TEXT'],
      ['nama_perusahaan', 'TEXT'], ['brand', 'TEXT'], ['sales', 'TEXT'],
      ['type', 'TEXT'], ['sms_order', 'REAL'], ['sms_komersil', 'REAL'],
      ['total', 'REAL'], ['hpp', 'REAL'], ['status_payment', 'TEXT'],
      ['month', 'INTEGER'], ['year', 'INTEGER'],
    ],
  },
  {
    table: 'medsos',
    sourceKey: 'medsos',
    description: 'Data campaign & usage Media Sosial.',
    columns: [
      ['date', 'TEXT'], ['provider', 'TEXT'], ['invoice', 'TEXT'],
      ['brand', 'TEXT'], ['nama_perusahaan', 'TEXT'], ['nama_campaign', 'TEXT'],
      ['sales', 'TEXT'], ['placement', 'TEXT'], ['goals', 'TEXT'],
      ['status_campaign', 'TEXT'], ['total_usage', 'REAL'], ['hpp', 'REAL'], ['dpp', 'REAL'],
      ['month', 'INTEGER'], ['year', 'INTEGER'],
    ],
  },
  {
    table: 'waba',
    sourceKey: 'waba',
    description: 'Data campaign & usage WhatsApp Business API.',
    columns: [
      ['date', 'TEXT'], ['provider', 'TEXT'], ['invoice', 'TEXT'],
      ['nama_perusahaan', 'TEXT'], ['sales', 'TEXT'], ['brand', 'TEXT'],
      ['type', 'TEXT'], ['impression', 'REAL'], ['terkirim_sistem', 'REAL'],
      ['total_price', 'REAL'], ['hpp', 'REAL'], ['usage', 'REAL'],
      ['month', 'INTEGER'], ['year', 'INTEGER'],
    ],
  },
  {
    table: 'hpp',
    sourceKey: 'hpp',
    description: 'Data biaya HPP per bulan dan sub_product.',
    columns: [
      ['tahun', 'INTEGER'], ['bulan', 'TEXT'], ['sub_product', 'TEXT'], ['hpp', 'REAL'],
    ],
  },
  {
    table: 'belum_ada_report',
    sourceKey: 'belumAdaReport',
    description: 'Daftar campaign yang belum ada report.',
    columns: [
      ['tanggal', 'TEXT'], ['provider', 'TEXT'], ['brand', 'TEXT'], ['nama_perusahaan', 'TEXT'],
      ['start_date', 'TEXT'], ['end_date', 'TEXT'], ['status_report', 'TEXT'],
      ['status_approval_bak', 'TEXT'], ['nominal_pipeline', 'REAL'],
      ['month', 'INTEGER'], ['year', 'INTEGER'],
    ],
  },
  {
    table: 'bak_campaign',
    sourceKey: 'bakCampaign',
    description: 'Data status approval BAK campaign.',
    columns: [
      ['tanggal', 'TEXT'], ['provider', 'TEXT'], ['brand', 'TEXT'], ['nama_perusahaan', 'TEXT'],
      ['status_approval_bak', 'TEXT'], ['nominal', 'REAL'],
      ['month', 'INTEGER'], ['year', 'INTEGER'],
    ],
  },
  {
    table: 'outstanding',
    sourceKey: 'outstanding',
    description: 'Invoice outstanding (overdue > 60 hari dan belum DONE).',
    columns: [
      ['company', 'TEXT'], ['brand', 'TEXT'], ['sales', 'TEXT'],
      ['date', 'TEXT'], ['dueDate', 'TEXT'], ['overdue', 'TEXT'],
      ['status', 'TEXT'], ['amount', 'REAL'],
    ],
  },
  {
    table: 'bupot',
    sourceKey: 'bupot',
    description: 'Data bukti potong (bupot) pajak.',
    columns: [
      ['sales', 'TEXT'], ['invoice', 'TEXT'], ['tax', 'TEXT'],
      ['paymentDate', 'TEXT'], ['dpp', 'REAL'], ['ppn', 'REAL'], ['pph', 'REAL'],
    ],
  },
];

const SCHEMA_TEXT = TABLE_SCHEMAS
  .map(t => `- ${t.table}(${t.columns.map(([c, type]) => `${c} ${type}`).join(', ')}) -- ${t.description}`)
  .join('\n');

const FORBIDDEN_SQL = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|PRAGMA|ATTACH|DETACH|VACUUM|REINDEX|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|LOAD_EXTENSION)\b/i;

let cachedDbVersion = null;
let cachedDb = null;

function getSqliteForSnapshot(data, version) {
  if (cachedDb && cachedDbVersion === version) return cachedDb;
  if (cachedDb) {
    try { cachedDb.close(); } catch {}
  }
  const db = new DatabaseSync(':memory:');
  for (const spec of TABLE_SCHEMAS) {
    const colDefs = spec.columns.map(([c, type]) => `"${c}" ${type}`).join(', ');
    db.exec(`CREATE TABLE "${spec.table}" (${colDefs})`);
    const rows = Array.isArray(data?.[spec.sourceKey]) ? data[spec.sourceKey] : [];
    if (!rows.length) continue;
    const colNames = spec.columns.map(([c]) => c);
    const placeholders = colNames.map(() => '?').join(', ');
    const stmt = db.prepare(`INSERT INTO "${spec.table}" (${colNames.map(c => `"${c}"`).join(', ')}) VALUES (${placeholders})`);
    db.exec('BEGIN');
    try {
      for (const row of rows) {
        const values = spec.columns.map(([c, type]) => {
          const val = row?.[c];
          if (val == null || val === '') return type === 'REAL' || type === 'INTEGER' ? 0 : '';
          if (type === 'REAL') return Number(val) || 0;
          if (type === 'INTEGER') return parseInt(String(val), 10) || 0;
          return String(val);
        });
        stmt.run(...values);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  cachedDb = db;
  cachedDbVersion = version;
  return db;
}

export function validateReadOnlySql(rawSql) {
  let sql = String(rawSql || '').trim();
  // Strip optional trailing semicolon only
  sql = sql.replace(/;\s*$/, '').trim();
  if (!sql) throw new Error('Query SQL kosong.');
  if (sql.includes(';')) throw new Error('Hanya satu statement SQL yang diizinkan.');
  if (/--|\/\*/.test(sql)) throw new Error('Komentar SQL tidak diizinkan.');
  if (!/^(SELECT|WITH)\b/i.test(sql)) throw new Error('Hanya query SELECT read-only yang diizinkan.');
  if (FORBIDDEN_SQL.test(sql)) throw new Error('Query mengandung perintah yang tidak diizinkan.');
  if (!/\bLIMIT\s+\d+\b/i.test(sql)) {
    sql = `${sql} LIMIT 25`;
  }
  return sql;
}

export function executeReadOnlySql(data, version, rawSql) {
  const safeSql = validateReadOnlySql(rawSql);
  const db = getSqliteForSnapshot(data, version);
  const stmt = db.prepare(safeSql);
  const rows = stmt.all().slice(0, 25);
  return { sql: safeSql, rows };
}

function isMoneyColumn(col) {
  return /(revenue|dpp|nominal|budget|total|usage|price|hpp|amount|pipeline|ppn|pph|selisih)/i.test(col)
    && !/(count|jml|jumlah|qty|baris|campaign|sms|redeem|broadcast|impression)/i.test(col);
}

function formatCell(col, value) {
  if (value == null || value === '') return '-';
  if (typeof value === 'number') {
    if (isMoneyColumn(col)) {
      return 'Rp ' + new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Math.round(value));
    }
    return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(value);
  }
  return String(value);
}

export function formatSqlResultAnswer(rows, sql, updatedAt) {
  const dateLabel = updatedAt && Number.isFinite(Date.parse(updatedAt))
    ? new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(updatedAt)) + ' WITA'
    : 'belum tercatat';

  if (!rows.length) {
    return {
      source: 'SQL Lokal (Schema-Only Groq)',
      updatedAt,
      answer: `Tidak ditemukan data yang cocok dengan pertanyaan tersebut.\n\nSumber: Snapshot SharePoint (update: ${dateLabel}).`,
    };
  }

  const cols = Object.keys(rows[0]);
  const lines = rows.map((row, idx) => {
    const parts = cols.map(c => `${c}: ${formatCell(c, row[c])}`);
    return `${idx + 1}. ${parts.join(' | ')}`;
  });

  return {
    source: 'SQL Lokal (Schema-Only Groq)',
    updatedAt,
    answer: [
      `Hasil analisis (${rows.length} baris):`,
      '',
      ...lines,
      '',
      `Sumber: Snapshot SharePoint (update: ${dateLabel}).`,
    ].join('\n'),
  };
}

function buildSqlSystemPrompt(now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return [
    'Kamu adalah generator SQL SQLite read-only untuk dashboard advertising Bahasa Indonesia.',
    `Tanggal hari ini (WITA): ${today}.`,
    'Balas HANYA JSON valid dengan format: {"sql":"SELECT ...","canAnswer":true}',
    'Jika pertanyaan benar-benar di luar data schema (sapaan/cuaca/umum), balas: {"sql":"","canAnswer":false}',
    'Aturan SQL WAJIB:',
    '1. Gunakan HANYA satu statement SELECT read-only (tanpa titik koma, tanpa komentar).',
    '2. Untuk pencocokan teks brand/nama gunakan case-insensitive (LOWER/UPPER/LIKE) dan TRIM().',
    '3. Abaikan nilai kosong: TRIM(COALESCE(kolom, \'\')) <> \'\'.',
    '4. Gunakan GROUP BY UPPER(TRIM(brand)) saat menghitung brand agar duplikasi huruf besar/kecil tergabung.',
    '5. Gunakan GROUP_CONCAT(DISTINCT ...) saat diminta menampilkan daftar nilai (seperti daftar payment_method).',
    '6. Selalu tambahkan LIMIT maksimal 25 jika mengembalikan banyak baris.',
    '7. Jangan mengarang nama tabel atau kolom di luar schema berikut:',
    SCHEMA_TEXT,
  ].join('\n');
}

function parseJsonLoose(text) {
  const str = String(text || '').trim();
  try { return JSON.parse(str); } catch {}
  const match = str.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

/**
 * Schema-Only Text-to-SQL via Groq Free Tier.
 * Sends ONLY the table schema + user question (NEVER sends row values or financial numbers).
 * Executes the generated SELECT strictly locally in-memory using node:sqlite.
 */
export async function runGroqSqlAgent(message, { data, version, updatedAt, env = process.env, fetchImpl = fetch, history = [], now = new Date() } = {}) {
  const apiKey = env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  const model = env.GROQ_MODEL?.trim() || 'llama-3.3-70b-versatile';
  const messages = [{ role: 'system', content: buildSqlSystemPrompt(now) }];

  if (Array.isArray(history) && history.length) {
    for (const h of history.slice(-4)) {
      if (h?.role === 'user') {
        messages.push({ role: 'user', content: String(h.text || '').slice(0, 200) });
      }
    }
  }
  messages.push({ role: 'user', content: String(message || '').slice(0, 500) });

  const response = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 300,
      response_format: { type: 'json_object' },
      messages,
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    throw new Error(`Groq API HTTP ${response.status}`);
  }

  const body = await response.json();
  const parsed = parseJsonLoose(body?.choices?.[0]?.message?.content);
  if (!parsed || parsed.canAnswer === false || !parsed.sql) {
    return null;
  }

  const { sql, rows } = executeReadOnlySql(data, version, parsed.sql);
  const formatted = formatSqlResultAnswer(rows, sql, updatedAt);
  return {
    ...formatted,
    intent: 'sql_query',
    engine: `groq-sql:${model}`,
    sql,
  };
}
