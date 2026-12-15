import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const COOKIE = '__Host-aptana-session';
const USERS_FILE = fileURLToPath(new URL('./users.json', import.meta.url));

export function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

export function loadUsers(env = process.env) {
  const users = {};

  // 1. Load from server/users.json if file exists
  try {
    if (fs.existsSync(USERS_FILE)) {
      const data = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
      if (typeof data === 'object' && data !== null) {
        for (const [u, p] of Object.entries(data)) {
          if (u && p && typeof p === 'string') users[u.trim()] = p;
        }
      }
    }
  } catch (err) {
    console.warn('[Auth] Gagal membaca server/users.json:', err.message);
  }

  // 2. Load from DASHBOARD_USERS env variable (JSON or user:pass,user2:pass2)
  if (env.DASHBOARD_USERS) {
    try {
      const parsed = JSON.parse(env.DASHBOARD_USERS);
      if (typeof parsed === 'object' && parsed !== null) {
        for (const [u, p] of Object.entries(parsed)) {
          if (u && p && typeof p === 'string') users[u.trim()] = p;
        }
      }
    } catch {
      String(env.DASHBOARD_USERS).split(',').forEach(pair => {
        const idx = pair.indexOf(':');
        if (idx > 0) {
          const u = pair.slice(0, idx).trim();
          const p = pair.slice(idx + 1).trim();
          if (u && p) users[u] = p;
        }
      });
    }
  }

  // 3. Fallback: DASHBOARD_PASSWORD mapped to "admin"
  if (env.DASHBOARD_PASSWORD && env.DASHBOARD_PASSWORD.length >= 8) {
    if (!users.admin) {
      users.admin = env.DASHBOARD_PASSWORD;
    }
  }

  if (env.DASHBOARD_PERFORMAX_USERNAME?.trim() && env.DASHBOARD_PERFORMAX_PASSWORD) {
    const username = env.DASHBOARD_PERFORMAX_USERNAME.trim();
    // Never replace an existing full-access account with the limited account.
    if (!Object.keys(users).some(u => u.toLowerCase() === username.toLowerCase())) users[username] = env.DASHBOARD_PERFORMAX_PASSWORD;
  }
  return users;
}

function userProfile(username, env) {
  const role = username.toLowerCase() === env.DASHBOARD_PERFORMAX_USERNAME?.trim().toLowerCase() ? 'performax_viewer' : 'admin';
  return { username, name: username, role };
}

export function configured(env) {
  const hasSecret = env.DASHBOARD_SESSION_SECRET?.length >= 32;
  const hasPass = Boolean(env.DASHBOARD_PASSWORD?.length >= 16 || Object.keys(loadUsers(env)).length > 0);
  return hasSecret && hasPass;
}

function digest(value) { return createHash('sha256').update(value).digest(); }

function sign(value, env) {
  const secret = env.DASHBOARD_PASSWORD || 'aptana-session-master-secret';
  return createHmac('sha256', env.DASHBOARD_SESSION_SECRET).update(secret).update(value).digest('base64url');
}

export function passwordMatches(value, env) {
  return configured(env) && typeof value === 'string' && env.DASHBOARD_PASSWORD && timingSafeEqual(digest(value), digest(env.DASHBOARD_PASSWORD));
}

export function authenticateUser(username, password, env = process.env) {
  if (typeof password !== 'string' || !password || !configured(env)) return null;
  const users = loadUsers(env);

  const safeCheck = (inputPass, targetPass) => {
    try {
      return timingSafeEqual(digest(inputPass), digest(targetPass));
    } catch {
      return false;
    }
  };

  // If specific username provided
  if (username && typeof username === 'string') {
    const key = username.trim().toLowerCase();
    const matchedKey = Object.keys(users).find(u => u.toLowerCase() === key);
    if (matchedKey && safeCheck(password, users[matchedKey])) {
      return userProfile(matchedKey, env);
    }
  }

  // Fallback: match DASHBOARD_PASSWORD directly (automated tests or master key)
  if ((!username || username.trim().toLowerCase() === 'admin') && env.DASHBOARD_PASSWORD && safeCheck(password, env.DASHBOARD_PASSWORD)) {
    return userProfile('admin', env);
  }

  // If username omitted, check if password matches any configured user
  if (!username) {
    for (const [u, p] of Object.entries(users)) {
      if (safeCheck(password, p)) {
        return userProfile(u, env);
      }
    }
  }

  return null;
}

export function sessionCookie(env, now = Date.now(), user = { username: 'admin' }) {
  const value = Buffer.from(JSON.stringify({ username: user.username, expires: Math.floor(now / 1000) + 8 * 3600 })).toString('base64url');
  return `${COOKIE}=${value}.${sign(value, env)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`;
}

export function clearSessionCookie() { return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`; }

export function authenticated(req, env, now = Date.now()) {
  return Boolean(sessionUser(req, env, now));
}

export function sessionUser(req, env, now = Date.now()) {
  if (!configured(env)) return null;
  const value = String(req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (!value) return null;
  const [payload, signature, extra] = value.split('.');
  if (extra || !signature || !timingSafeEqual(digest(signature), digest(sign(payload, env)))) return null;
  try {
    const { username, expires } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!Number.isFinite(expires) || expires <= now / 1000 || expires > now / 1000 + 28800 || !Object.hasOwn(loadUsers(env), username)) return null;
    return userProfile(username, env);
  } catch { return null; }
}

export function sameOrigin(req) {
  try {
    const origin = new URL(req.headers.origin);
    return origin.protocol === 'https:' && origin.host === req.headers.host && req.headers['sec-fetch-site'] !== 'cross-site';
  } catch { return false; }
}

export function parseBody(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new Error('Gunakan JSON.');
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  if (!body || typeof body !== 'object' || JSON.stringify(body).length > 2048) throw new Error('Permintaan tidak valid.');
  return body;
}
