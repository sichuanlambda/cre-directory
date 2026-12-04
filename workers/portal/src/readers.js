import { HttpError, json, now, id, HOUR, DAY, hmac, equal, randomToken, limit, readJson, failure, isLocal } from './util.js';
import { requestCode, redeemCode } from './auth.js';
import { admins } from './mail.js';
import * as data from './data.js';
import { unsubscribePage } from './pages.js';
import { emailDomain, isFreeMail } from '../shared/listing.mjs';

// Accounts for people who read the directory. They sign in from the public site, which is another origin,
// so these routes use a bearer token and never look at cookies. /api never looks at the token.
const SESSION = 60 * DAY, MAX_SESSIONS = 10, MAX_BYTES = 200 * 1024, MAX_TOOLS = 300, MAX_RUNS = 100;
export const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;
// A range is shown only from this many reports, by people at this many companies.
const MIN_REPORTS = 8, MIN_COMPANIES = 5;
const BASES = ['total', 'per_user', 'per_unit'], KINDS = ['reminders', 'alerts'];
const siteOf = env => new URL(env.SITE).origin;

export async function handle(request, env, url) {
  const mine = request.headers.get('Origin') === siteOf(env);
  if (request.method === 'OPTIONS') return new Response(null, { status: mine ? 204 : 403, headers: { Vary: 'Origin', ...(mine ? { 'Access-Control-Allow-Origin': siteOf(env), 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' } : {}) } });
  let res;
  try { res = await route(request, env, url, mine); } catch (e) { res = failure(e, url.pathname); }
  // Errors carry the header too, or the site could not read why something failed.
  res.headers.set('Vary', 'Origin');
  if (mine) res.headers.set('Access-Control-Allow-Origin', siteOf(env));
  return res;
}

async function route(request, env, url, mine) {
  const m = request.method, p = url.pathname.slice(2), seg = p.split('/').filter(Boolean);
  if (m !== 'GET' && !mine) throw new HttpError(403, 'Open the directory to do this.');
  if (m === 'POST' && p === '/auth/code') return requestCode(env, request, await readJson(request), 'reader');
  if (m === 'POST' && p === '/auth/verify') return verify(env, request, url, await readJson(request));
  if (m === 'POST' && p === '/auth/sign-out') return signOut(env, request);

  const user = await currentReader(env, request);
  if (!user) throw new HttpError(401, 'Please sign in.');
  if (m === 'POST' && p === '/auth/sign-out-everywhere') { await env.DB.prepare('DELETE FROM reader_sessions WHERE user_id = ?').bind(user.id).run(); return json({ ok: true }); }
  if (p === '/me') { if (m === 'GET') return json(await me(env, user)); if (m === 'PATCH') return settings(env, user, await readJson(request)); if (m === 'DELETE') return remove(env, user); }
  if (m === 'GET' && p === '/me/export') return exportAll(env, user);
  if (p === '/workspace') { if (m === 'GET') return json(await stored(env, user)); if (m === 'PUT') return save(env, request, user); }
  if (m === 'POST' && p === '/prices') return report(env, user, await readJson(request));
  if (m === 'GET' && seg[0] === 'prices' && seg.length === 2) return prices(env, user, seg[1], url);
  throw new HttpError(404, 'Not found.');
}

/* ---- sign in ---- */
const tokenOf = r => (/^Bearer ([0-9a-f]{64})$/i.exec(r.headers.get('Authorization') || '') || [])[1]?.toLowerCase();
const hashOf = (env, token) => hmac(env, 'r:' + token);

async function verify(env, request, url, body) {
  const user = await redeemCode(env, request, body, 'reader'), token = randomToken(), t = now(), q = (s, ...a) => env.DB.prepare(s).bind(...a);
  await env.DB.batch([
    q('INSERT INTO reader_prefs (user_id, created_at, last_event) SELECT ?, ?, COALESCE(MAX(id), 0) FROM reader_events WHERE true ON CONFLICT DO NOTHING', user.id, t),
    q('INSERT INTO reader_sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)', await hashOf(env, token), user.id, t, t + SESSION),
    q('DELETE FROM reader_sessions WHERE user_id = ?1 AND token_hash NOT IN (SELECT token_hash FROM reader_sessions WHERE user_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ?2)', user.id, MAX_SESSIONS),
    // Scheduled email has no request to read our own address from, so keep the one people sign in at.
    q("INSERT INTO reader_state (key, value) VALUES ('origin', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value != excluded.value", isLocal(env, request) ? url.origin : `https://${url.host}`),
  ]);
  return json({ token, email: user.email, expires: t + SESSION });
}
// No admin or listing rights here, whoever the person is elsewhere.
async function currentReader(env, request) {
  const token = tokenOf(request);
  return token ? env.DB.prepare("SELECT u.id, u.email, u.created_at, u.last_login_at, p.reminders, p.alerts, p.last_event FROM reader_sessions s JOIN users u ON u.id = s.user_id JOIN reader_prefs p ON p.user_id = u.id WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'")
    .bind(await hashOf(env, token), now()).first() : null;
}
async function signOut(env, request) {
  const token = tokenOf(request);
  if (token) await env.DB.prepare('DELETE FROM reader_sessions WHERE token_hash = ?').bind(await hashOf(env, token)).run();
  return json({ ok: true });
}

/* ---- account ---- */
async function me(env, user) {
  const w = await env.DB.prepare('SELECT version, updated FROM reader_workspaces WHERE user_id = ?').bind(user.id).first();
  return { email: user.email, settings: { reminders: !!user.reminders, alerts: !!user.alerts }, workspace: w || null };
}
async function settings(env, user, body) {
  for (const k of KINDS) {
    if (!(k in body)) continue;
    if (typeof body[k] !== 'boolean') throw new HttpError(400, 'Choose on or off.');
    // Turned back on, alerts start from now rather than catching up on everything missed.
    await env.DB.prepare(`UPDATE reader_prefs SET ${k} = ?1${k === 'alerts' ? ', last_event = CASE WHEN alerts = 0 AND ?1 = 1 THEN (SELECT COALESCE(MAX(id), 0) FROM reader_events) ELSE last_event END' : ''} WHERE user_id = ?2`).bind(body[k] ? 1 : 0, user.id).run();
    user[k] = body[k];
  }
  return json(await me(env, user));
}
async function exportAll(env, user) {
  const all = async s => (await env.DB.prepare(s).bind(user.id).all()).results;
  const w = await stored(env, user);
  return json({
    account: { email: user.email, created_at: user.created_at, last_login_at: user.last_login_at }, settings: (await me(env, user)).settings,
    workspace: w.version ? w : null, prices: await all('SELECT slug, year, monthly_usd, basis, quantity, term_months, at FROM price_reports WHERE user_id = ? ORDER BY at'),
    sign_ins: await all('SELECT created_at, expires_at FROM reader_sessions WHERE user_id = ? ORDER BY created_at'), tools_followed: await all('SELECT slug, status, renewal, notice_days, added, updated FROM reader_tools WHERE user_id = ? ORDER BY slug'),
    reminders_sent: await all('SELECT slug, renewal, notice_days, step, at FROM reader_sent WHERE user_id = ? ORDER BY at'), last_emails: await all('SELECT reminded_on, alerted_on, last_event FROM reader_prefs WHERE user_id = ?'),
  });
}
// Everything from the reader side goes. The person goes too, unless the vendor portal still needs them.
async function remove(env, user) {
  const q = (s, ...a) => env.DB.prepare(s).bind(...a), mine = ['listing_access', 'change_requests', 'editorial_requests', 'uploads', 'messages'];
  await env.DB.batch([
    ...['reader_sessions', 'reader_prefs', 'reader_workspaces', 'reader_tools', 'reader_sent', 'price_reports'].map(t => q(`DELETE FROM ${t} WHERE user_id = ?`, user.id)),
    q('DELETE FROM login_challenges WHERE email = ?', user.email),
    q(`DELETE FROM users WHERE id = ?1 AND ?2 = 0 AND name = '' AND role = '' AND notify = 'each' AND NOT EXISTS (SELECT 1 FROM invites i WHERE i.invited_by = users.email)${mine.map(t => ` AND NOT EXISTS (SELECT 1 FROM ${t} x WHERE x.user_id = users.id)`).join('')}`, user.id, admins(env).includes(user.email) ? 1 : 0),
    q('DELETE FROM sessions WHERE user_id = ?1 AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = ?1)', user.id),
  ]);
  return json({ ok: true });
}

/* ---- workspace ---- */
async function stored(env, user) {
  const w = await env.DB.prepare('SELECT version, updated, data FROM reader_workspaces WHERE user_id = ?').bind(user.id).first();
  return w ? { version: w.version, updated: w.updated, data: JSON.parse(w.data) } : { version: 0, data: null };
}
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, n) => {
  if (typeof v !== 'string') return '';
  const s = v.replace(/\r\n?/g, '\n');
  if (CONTROL.test(s)) throw new HttpError(400, 'A saved text has a character we do not accept.');
  return s.slice(0, n);
};
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
// The same rules as clean() in js/workspace.js on the site. Keep the two in step.
export function clean(d) {
  if (!isObj(d) || d.v !== 1) throw new HttpError(400, 'We do not know this kind of workspace. Reload the page and try again.');
  const out = { v: 1, updated: num(d.updated), profile: {}, tools: {}, runs: [] };
  for (const k of ['role', 'units', 'size', 'property', 'state']) if (isObj(d.profile) && d.profile[k]) out.profile[k] = str(String(d.profile[k]), 60);
  for (const [slug, t] of Object.entries(isObj(d.tools) ? d.tools : {}).slice(0, MAX_TOOLS)) {
    if (!SLUG.test(slug) || !isObj(t)) continue;
    const price = t.price === '' || t.price == null ? NaN : Number(t.price), nd = t.noticeDays === '' || t.noticeDays == null ? NaN : Number(t.noticeDays);
    out.tools[slug] = { title: str(t.title, 120) || slug, at: num(t.at), status: ['considering', 'using', 'ruled-out'].includes(t.status) ? t.status : 'considering', note: str(t.note, 2000),
      price: Number.isFinite(price) && price >= 0 ? price : null, renewal: isDate(t.renewal) ? t.renewal : '', noticeDays: nd >= 0 && nd <= 730 ? Math.round(nd) : null };
  }
  for (const r of (Array.isArray(d.runs) ? d.runs : []).slice(0, MAX_RUNS)) {
    // A path on the site and nothing else: "//x" would be another site.
    if (!isObj(r) || typeof r.url !== 'string' || !/^\/(?!\/)[a-z0-9/-]+(#.*)?$/i.test(r.url)) continue;
    out.runs.push({ id: str(String(r.id || ''), 40) || id().slice(0, 8), tool: str(r.tool, 80), title: str(r.title, 120), name: str(r.name, 80), url: str(r.url, 4000), at: num(r.at),
      summary: (Array.isArray(r.summary) ? r.summary : []).slice(0, 6).map(s => ({ label: str(s?.label, 80), value: str(s?.value, 80) })) });
  }
  return out;
}
async function save(env, request, user) {
  await limit(env, `r-save:${user.id}`, 240, HOUR);
  const big = () => new HttpError(413, 'Your workspace is too large to sync. Remove some notes or saved runs.');
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BYTES) throw big();
  const body = await readJson(request, MAX_BYTES), base = body.baseVersion;
  if (!Number.isInteger(base) || base < 0) throw new HttpError(400, 'Say which version this is based on.');
  const text = JSON.stringify(clean(body.data)), t = now(), q = (s, ...a) => env.DB.prepare(s).bind(...a);
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw big();
  // reader_tools is rebuilt from whatever is stored, so a save that lost the race changes nothing there.
  const [w] = await env.DB.batch([
    base ? q('UPDATE reader_workspaces SET version = version + 1, data = ?, updated = ? WHERE user_id = ? AND version = ?', text, t, user.id, base)
      // The account must still exist: it may have been deleted on another device a moment ago.
      : q('INSERT INTO reader_workspaces (user_id, version, data, updated) SELECT user_id, 1, ?, ? FROM reader_prefs WHERE user_id = ? ON CONFLICT DO NOTHING', text, t, user.id),
    q("DELETE FROM reader_tools WHERE user_id = ?1 AND slug NOT IN (SELECT j.key FROM reader_workspaces w, json_each(w.data, '$.tools') j WHERE w.user_id = ?1)", user.id),
    q(`INSERT INTO reader_tools (user_id, slug, status, renewal, notice_days, added, updated)
      SELECT w.user_id, j.key, json_extract(j.value, '$.status'), json_extract(j.value, '$.renewal'), json_extract(j.value, '$.noticeDays'), ?2, ?2 FROM reader_workspaces w, json_each(w.data, '$.tools') j WHERE w.user_id = ?1
      ON CONFLICT(user_id, slug) DO UPDATE SET status = excluded.status, renewal = excluded.renewal, notice_days = excluded.notice_days, updated = excluded.updated
      WHERE status != excluded.status OR renewal != excluded.renewal OR notice_days IS NOT excluded.notice_days`, user.id, t),
  ]);
  if (!w.meta.changes) throw new HttpError(409, 'Your workspace changed on another device.', await stored(env, user));
  return json({ version: base + 1, updated: t });
}

/* ---- what people pay ---- */
// Reports count for 36 months, by when they were filed and by the year they are about.
const monthsAgo = n => { const d = new Date(now()); d.setUTCMonth(d.getUTCMonth() - n); return d; };
async function report(env, user, body) {
  await limit(env, `r-price:${user.id}`, 30, DAY);
  const whole = (v, max) => v == null || (Number.isInteger(v) && v >= 1 && v <= max), usd = typeof body.monthly_usd === 'number' ? Math.round(body.monthly_usd * 100) / 100 : NaN, first = monthsAgo(36).getUTCFullYear(), last = new Date(now()).getUTCFullYear();
  if (!(usd > 0 && usd <= 1e6)) throw new HttpError(400, 'Enter the monthly price in US dollars.');
  if (!BASES.includes(body.basis)) throw new HttpError(400, 'Say whether that is the total, per user or per unit.');
  if (!Number.isInteger(body.year) || body.year < first || body.year > last) throw new HttpError(400, `Enter a year from ${first} to ${last}.`);
  if (!whole(body.quantity, 1e7)) throw new HttpError(400, 'Enter how many users or units, or leave it empty.');
  if (!whole(body.term_months, 120)) throw new HttpError(400, 'Enter the length of the contract in months, or leave it empty.');
  if (!(await data.index(env)).some(x => x.slug === body.slug)) throw new HttpError(404, 'Listing not found.');
  await env.DB.prepare(`INSERT INTO price_reports (user_id, slug, year, monthly_usd, basis, quantity, term_months, at) SELECT user_id, ?, ?, ?, ?, ?, ?, ? FROM reader_prefs WHERE user_id = ?
    ON CONFLICT(user_id, slug, year) DO UPDATE SET monthly_usd = excluded.monthly_usd, basis = excluded.basis, quantity = excluded.quantity, term_months = excluded.term_months, at = excluded.at`)
    .bind(body.slug, body.year, usd, body.basis, body.quantity ?? null, body.term_months ?? null, now(), user.id).run();
  return json({ ok: true });
}
// Who counts as a separate source. Work mail: the company's own domain, so subdomains are one. Free mail: the
// mailbox, without the parts that still reach the same person.
export function sourceOf(email) {
  const d = emailDomain(email);
  if (isFreeMail(d)) { const g = /^(gmail|googlemail)\.com$/.test(d), name = email.toLowerCase().split('@')[0].split('+')[0]; return `${g ? name.replace(/\./g, '') : name}@${g ? 'gmail.com' : d}`; }
  const parts = d.split('.');
  return parts.slice(parts.length > 2 && /^(co|com|org|net|gov|ac|edu)$/.test(parts.at(-2)) && parts.at(-1).length === 2 ? -3 : -2).join('.');
}
const at = (a, f) => { const i = (a.length - 1) * f, lo = Math.floor(i); return a[lo] + ((a[lo + 1] ?? a[lo]) - a[lo]) * (i - lo); };
const round2 = v => Number(v.toPrecision(2));
async function prices(env, user, slug, url) {
  if (!SLUG.test(slug)) throw new HttpError(404, 'Listing not found.');
  await limit(env, `r-prices:${user.id}`, 300, HOUR);
  if (!await env.DB.prepare('SELECT 1 FROM price_reports WHERE user_id = ? LIMIT 1').bind(user.id).first()) return json({ n: null, reason: 'contribute' });
  const since = monthsAgo(36), { results } = await env.DB.prepare("SELECT p.user_id, p.basis, p.monthly_usd, u.email FROM price_reports p JOIN users u ON u.id = p.user_id AND u.status = 'active' WHERE p.slug = ? AND p.at >= ? AND p.year >= ? ORDER BY p.year DESC, p.at DESC LIMIT 5000").bind(slug, since.getTime(), since.getUTCFullYear()).all();
  const groups = BASES.map(basis => {
    // One number per person, their latest, so nobody counts twice by reporting several years.
    const seen = new Set(), rows = results.filter(r => r.basis === basis && !seen.has(r.user_id) && seen.add(r.user_id));
    // Free mailboxes count as reports but never as companies, so a few throwaway addresses cannot expose one firm's price.
    return { basis, rows, companies: new Set(rows.filter(r => !isFreeMail(emailDomain(r.email))).map(r => sourceOf(r.email))).size };
  }).filter(g => g.rows.length >= MIN_REPORTS && g.companies >= MIN_COMPANIES);
  const want = url.searchParams.get('basis'), g = BASES.includes(want) ? groups.find(x => x.basis === want) : groups.sort((a, b) => b.rows.length - a.rows.length)[0];
  if (!g) return json({ n: null, reason: 'too_few' });
  const a = g.rows.map(r => r.monthly_usd).sort((x, y) => x - y);
  // Two significant figures, so nobody's exact price can be worked back out.
  return json({ n: a.length, basis: g.basis, p25: round2(at(a, 0.25)), median: round2(at(a, 0.5)), p75: round2(at(a, 0.75)) });
}

/* ---- unsubscribe ---- */
const signature = (env, uid, kind) => hmac(env, `unsub:${kind}:${uid}`);
export const unsubscribeUrl = async (env, origin, uid, kind) => `${origin}/r/unsubscribe?u=${uid}&k=${kind}&t=${await signature(env, uid, kind)}`;
// Opened from an email, so there is no session and no site origin. The signature in the link is what allows it.
// Opening it does nothing, because mail scanners open every link.
export async function unsubscribe(env, request, url, headers) {
  const u = url.searchParams.get('u') || '', k = url.searchParams.get('k'), t = url.searchParams.get('t') || '', m = request.method;
  if (!['GET', 'HEAD', 'POST'].includes(m)) return new Response(null, { status: 405 });
  const page = (state, status = 200) => new Response(m === 'HEAD' ? null : unsubscribePage(env, state, k), { status, headers });
  if (!KINDS.includes(k) || !equal(t, await signature(env, u, k))) return page('bad', 400);
  if (m !== 'POST') return page('ask');
  await env.DB.prepare(`UPDATE reader_prefs SET ${k} = 0 WHERE user_id = ?`).bind(u).run();
  return page('done');
}
