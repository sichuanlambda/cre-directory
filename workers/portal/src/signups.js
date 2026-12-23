// Who signs up, where they come from and how far they get. For reviewers only.
import { json, now, hmac, limit, audit, DAY, HOUR } from './util.js';
import { admins } from './mail.js';
import { SOURCES, BOT } from './stats.js';
import { unsubscribeUrl } from './consent.js';

const day = (t = now()) => new Date(t).toISOString().slice(0, 10);
// A page on the directory, a known place, another site, or 'direct'. Never a full outside address.
export function placeOf(env, from, ref) {
  const f = String(from || '');
  if (/^\/[A-Za-z0-9\-_/.]{0,120}$/.test(f)) return f;
  const h = String(ref || '').toLowerCase().replace(/^www\./, '').slice(0, 120);
  if (!h) return 'direct';
  if (h === new URL(env.SITE).hostname.replace(/^www\./, '')) return 'directory';
  const hit = SOURCES.find(([, , re]) => re.test(h));
  if (hit) return `${hit[0]}:${hit[1]}`;
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? `site:${h}` : 'direct';
}
export const count = (env, step, src) => env.DB.prepare('INSERT INTO portal_daily (day, step, src, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT(day, step, src) DO UPDATE SET n = n + 1').bind(day(), step, src).run();
// Someone opened the portal without being signed in. Once per person per day.
export async function visit(env, request, body) {
  const ua = request.headers.get('User-Agent') || '';
  if (body.driven === true || ua.length < 20 || BOT.test(ua)) return json({ ok: true });
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  await limit(env, `pv:${(await hmac(env, `pv:${day()}:${ip}`)).slice(0, 24)}`, 60, HOUR);
  const first = (await env.DB.prepare('INSERT INTO stats_seen (key, at) VALUES (?, ?) ON CONFLICT DO NOTHING').bind((await hmac(env, `portal:${day()}:${ip}:${ua}`)).slice(0, 32), now()).run()).meta.changes > 0;
  if (first) await count(env, 'visit', placeOf(env, body.from, body.ref));
  return json({ ok: true });
}

export async function report(env, url) {
  const weeks = [4, 12, 26].includes(Number(url.searchParams.get('weeks'))) ? Number(url.searchParams.get('weeks')) : 12;
  const mine = admins(env), not = `email NOT IN (${mine.map(() => '?').join(',') || "''"})`, end = Date.parse(day()) + DAY, from = end - weeks * 7 * DAY;
  const q = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
  const [people, visits, sent, live, claimed, clicks] = await Promise.all([
    q(`SELECT id, email, created_at, signup_from, terms_at, terms_version, marketing FROM users WHERE ${not} ORDER BY created_at DESC`, ...mine),
    q('SELECT step, src, SUM(n) AS n FROM portal_daily WHERE day >= ? GROUP BY step, src', day(from)),
    q('SELECT DISTINCT user_id AS id FROM change_requests WHERE submitted_at IS NOT NULL AND user_id IS NOT NULL'),
    q("SELECT user_id AS id FROM change_requests WHERE status = 'published' AND user_id IS NOT NULL UNION SELECT user_id FROM listing_access WHERE status = 'approved'"),
    q('SELECT user_id AS id FROM change_requests WHERE user_id IS NOT NULL UNION SELECT user_id FROM listing_access'),
    q('SELECT path, SUM(clicks) AS n FROM stats_out WHERE day >= ? GROUP BY path ORDER BY n DESC LIMIT 8', day(from)),
  ]);
  const since = (await env.DB.prepare('SELECT MIN(day) AS d FROM portal_daily').first())?.d || null;
  const set = l => new Set(l.map(x => x.id)), S = set(sent), L = set(live), C = set(claimed), now28 = end - 28 * DAY, inRange = people.filter(u => u.created_at >= from), sum = (step, src) => visits.filter(v => v.step === step && (src == null || v.src === src)).reduce((t, v) => t + v.n, 0);
  const srcs = {};
  for (const v of visits) if (v.step === 'visit') (srcs[v.src] ||= { visits: 0, signups: 0 }).visits += v.n;
  for (const u of inRange) if (u.signup_from) (srcs[u.signup_from] ||= { visits: 0, signups: 0 }).signups++;
  return json({
    weeks: Array.from({ length: weeks }, (_, i) => { const a = from + i * 7 * DAY, b = a + 7 * DAY; return { from: day(a), to: day(b - 1), signups: people.filter(u => u.created_at >= a && u.created_at < b).length }; }),
    total: people.length, last28: people.filter(u => u.created_at >= now28).length, before28: people.filter(u => u.created_at >= now28 - 28 * DAY && u.created_at < now28).length,
    agreed: people.filter(u => u.terms_at).length, marketing: people.filter(u => u.marketing).length,
    // Visits and codes are only known from the day this began; the rest is known for everyone.
    since, steps: { visits: sum('visit'), codes: sum('code'), signups: inRange.length, started: inRange.filter(u => C.has(u.id)).length, sent: inRange.filter(u => S.has(u.id)).length, live: inRange.filter(u => L.has(u.id)).length },
    sources: Object.entries(srcs).map(([src, v]) => ({ src, ...v })).sort((a, b) => b.signups - a.signups || b.visits - a.visits).slice(0, 12), unknown: inRange.filter(u => !u.signup_from).length,
    recent: people.slice(0, 15).map(u => ({ email: u.email, at: u.created_at, from: u.signup_from, agreed: !!u.terms_at, marketing: !!u.marketing, step: L.has(u.id) ? 'Manages a live listing' : S.has(u.id) ? 'Sent a listing' : C.has(u.id) ? 'Started a listing' : 'Signed up' })),
    out: clicks,
  });
}
// Only people who ticked the box, each with their own unsubscribe link. A spreadsheet must never run a
// name as a formula, so anything starting like one gets a leading quote.
export async function contacts(env, request, admin) {
  const { results } = await env.DB.prepare("SELECT id, email, name, role, marketing_at FROM users WHERE marketing = 1 AND status = 'active' ORDER BY marketing_at").all();
  const cell = v => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; }, origin = new URL(request.url).origin;
  const access = (await env.DB.prepare("SELECT user_id, slug FROM listing_access WHERE status = 'approved'").all()).results, rows = [['email', 'name', 'job_title', 'listings', 'agreed_on', 'unsubscribe_link']];
  for (const u of results) rows.push([u.email, u.name, u.role, access.filter(a => a.user_id === u.id).map(a => a.slug).join(' '), day(u.marketing_at), await unsubscribeUrl(env, origin, u.id)]);
  await audit(env, admin.id, 'export_contacts', 'marketing', String(results.length));
  return new Response(rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="marketing-contacts-${day()}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
