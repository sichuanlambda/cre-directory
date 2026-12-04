export const now = () => Date.now();
export const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const id = () => crypto.randomUUID();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

export async function hmac(env, text) {
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) throw new HttpError(503, 'Sign-in is not set up yet.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.AUTH_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
export function equal(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

export class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});

export function failure(e, path) {
  if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
  console.log('error', path, e && e.stack);
  return json({ error: 'Something went wrong on our side. Please try again.' }, 500);
}
export async function readJson(request, max = 120000) {
  if (!/^application\/json\b/.test(request.headers.get('Content-Type') || '')) throw new HttpError(415, 'Send JSON.');
  const t = await request.text();
  if (t.length > max) throw new HttpError(413, 'That is too large.');
  try { const v = JSON.parse(t || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* below */ }
  throw new HttpError(400, 'Send JSON.');
}

// Counts first, so parallel requests cannot slip under the limit together.
export async function limit(env, key, max, windowMs) {
  const t = now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END RETURNING count`
  ).bind(key, t, t - windowMs).first();
  if (row.count > max) throw new HttpError(429, 'Too many attempts. Please wait a while and try again.');
}
export const audit = (env, actor, action, target, detail = '') =>
  env.DB.prepare('INSERT INTO audit_log (at, actor, action, target, detail) VALUES (?,?,?,?,?)').bind(now(), actor, action, target, String(detail).slice(0, 2000)).run();

// Dev helpers work only on localhost with DEV=1, which is set in .dev.vars and never deployed.
export const isLocal = (env, request) => env.DEV === '1' && ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname);
export const isEmail = e => typeof e === 'string' && e.length <= 120 && /^[^\s@<>"(),:;\\[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e);
