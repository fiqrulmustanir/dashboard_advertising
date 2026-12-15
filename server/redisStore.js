import { createHash } from 'node:crypto';
import { createClient } from 'redis';

const clients = new Map();

// One shared connection per process; node-redis reconnects automatically.
function sharedClient(url, password) {
  let client = clients.get(url);
  if (!client) {
    client = createClient({ url, password: password || undefined, socket: { connectTimeout: 5000 } });
    client.on('error', error => console.error('[Redis]', error.message));
    client.connect().catch(() => {});
    clients.set(url, client);
  }
  return client;
}

// REDIS_URL accepts "host:port", "redis://host:port" or "rediss://host:port" (TLS).
export function redisUrl(env = process.env) {
  const value = env.REDIS_URL?.trim();
  if (!value) return '';
  return /^rediss?:\/\//.test(value) ? value : `redis://${value}`;
}

// Upstash REST is the fallback when REDIS_URL is not set (dev/Vercel).
function upstashTransport(env, fetchImpl) {
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url?.startsWith('https://') || !token) throw new Error('Penyimpanan dashboard belum dikonfigurasi.');
  return async args => {
    const response = await fetchImpl(url, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('Penyimpanan dashboard tidak dapat diakses.');
    const body = await response.json();
    if (body.error) throw new Error('Operasi penyimpanan dashboard gagal.');
    return body.result;
  };
}

export const redisConfigured = env => Boolean(redisUrl(env) || (env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN));

export function createRedisStore(env = process.env, getClient = sharedClient, fetchImpl = fetch) {
  const url = redisUrl(env);
  let send;
  if (url) {
    const client = getClient(url, env.REDIS_PASSWORD);
    send = args => client.sendCommand(args.map(String));
  } else {
    send = upstashTransport(env, fetchImpl);
  }
  const namespace = env.DASHBOARD_CACHE_NAMESPACE || `aptana:${env.VERCEL_ENV || 'development'}:${env.VERCEL_GIT_COMMIT_REF || 'main'}`;
  const key = name => `${namespace}:${name}`;
  async function command(...args) {
    let timer;
    try {
      return await Promise.race([
        send(args),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 15000); }),
      ]);
    } catch (error) {
      throw new Error(url ? 'Penyimpanan dashboard tidak dapat diakses.' : error.message);
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    async read() { const value = await command('GET', key('snapshot')); return value ? JSON.parse(value) : null; },
    async acquire(owner) { return await command('SET', key('refresh-lock'), owner, 'NX', 'EX', 280) === 'OK'; },
    async release(owner) {
      return command('EVAL', "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end", 1, key('refresh-lock'), owner);
    },
    async publish(owner, snapshot) {
      const result = await command('EVAL', "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET', KEYS[2], ARGV[2]); return 1", 2, key('refresh-lock'), key('snapshot'), owner, JSON.stringify(snapshot));
      if (result !== 1) throw new Error('Pembaruan kedaluwarsa. Silakan coba lagi.');
    },
    async allow(bucket, limit, seconds) {
      const digest = createHash('sha256').update(bucket).digest('hex');
      const count = await command('EVAL', "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end; return n", 1, key(`rate:${digest}`), seconds);
      return count <= limit;
    },
  };
}