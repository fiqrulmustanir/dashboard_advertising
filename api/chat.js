import { sessionUser, configured, sameOrigin, sendJson } from '../server/dashboardAuth.js';
import { createRedisStore } from '../server/redisStore.js';
import { classifyIntentHybrid, runChatTool, decodeServerSnapshot } from '../server/chatTools.js';
import { runGroqSqlAgent } from '../server/sqlAgent.js';

function parseChatBody(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    throw new Error('Gunakan JSON.');
  }
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  if (!body || typeof body !== 'object') throw new Error('Permintaan tidak valid.');
  const message = String(body.message || '').trim();
  if (!message || message.length > 500) {
    throw new Error('Pertanyaan harus diisi (maksimal 500 karakter).');
  }
  const history = Array.isArray(body.history)
    ? body.history
        .slice(-6)
        .filter(item => item && (item.role === 'user' || item.role === 'assistant'))
        .map(item => ({ role: item.role, text: String(item.text || '').slice(0, 300) }))
    : [];
  return { message, history };
}

export function createChatHandler({
  env = process.env,
  getStore = () => createRedisStore(env),
  fetchImpl = fetch,
  now = () => Date.now(),
} = {}) {
  return async (req, res) => {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { ok: false });
    }
    if (!configured(env)) {
      return sendJson(res, 503, { ok: false, message: 'Akses dashboard belum dikonfigurasi.' });
    }
    const user = sessionUser(req, env, now());
    if (!user) {
      return sendJson(res, 401, { ok: false, message: 'Silakan masuk kembali.' });
    }
    if (!sameOrigin(req)) {
      return sendJson(res, 403, { ok: false, message: 'Origin permintaan tidak diizinkan.' });
    }

    let message;
    let history;
    try {
      ({ message, history } = parseChatBody(req));
    } catch (error) {
      return sendJson(res, 400, { ok: false, message: error.message || 'Permintaan tidak valid.' });
    }

    let store;
    let snapshot = null;
    try {
      store = getStore();
      if (!await store.allow(`chat:${user.username}`, 20, 60)) {
        res.setHeader('Retry-After', '60');
        return sendJson(res, 429, { ok: false, message: 'Terlalu banyak pertanyaan. Tunggu sebentar lalu coba lagi.' });
      }
      snapshot = await store.read();
    } catch (error) {
      console.warn('[Ask AI] Redis unavailable:', error.message);
    }

    try {
      // Schema-Only Text-to-SQL via Groq Free Tier (0% raw data sent; admin only; skips live APIs)
      const isLiveApiQuestion = /\b(deposit|saldo|balance|promax|performax)\b/i.test(message);
      if (env.GROQ_API_KEY?.trim() && user.role === 'admin' && snapshot && !isLiveApiQuestion) {
        try {
          const { data, updatedAt, version } = decodeServerSnapshot(snapshot);
          const sqlResult = await runGroqSqlAgent(message, {
            data,
            version,
            updatedAt,
            env,
            fetchImpl,
            history,
            now: new Date(now()),
          });
          if (sqlResult) {
            return sendJson(res, 200, {
              ok: true,
              answer: sqlResult.answer,
              source: sqlResult.source,
              updatedAt: sqlResult.updatedAt,
              intent: sqlResult.intent,
              engine: sqlResult.engine,
            });
          }
        } catch (sqlErr) {
          console.warn('[Ask AI Groq SQL fallback]', sqlErr.message);
        }
      }

      const intentPayload = await classifyIntentHybrid(message, {
        role: user.role,
        env,
        fetchImpl,
        now: new Date(now()),
        history,
      });
      const result = await runChatTool(intentPayload, {
        role: user.role,
        snapshot,
        env,
        fetchImpl,
        rawMessage: message,
        history,
      });
      return sendJson(res, 200, {
        ok: true,
        answer: result.answer,
        source: result.source,
        updatedAt: result.updatedAt,
        intent: intentPayload.intent,
        engine: intentPayload.engine,
      });
    } catch (error) {
      console.error('[Ask AI]', error.message);
      return sendJson(res, 500, {
        ok: false,
        message: 'Maaf, gagal memproses pertanyaan saat ini. Silakan coba lagi.',
      });
    }
  };
}

export default createChatHandler();
