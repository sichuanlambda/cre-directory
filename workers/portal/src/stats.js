import { HttpError, json, now, hmac, limit, isLocal, DAY, HOUR } from './util.js';
import * as data from './data.js';
import { hostOf } from '../shared/listing.mjs';

// Counts for listing pages. The page only reports after a person has read it for a few seconds and
// scrolled, clicked, typed or touched, which leaves out nearly all automated visits.
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|curl|wget|python|axios|node-fetch|monitor|scan|facebookexternalhit|embedly/i;
const today = (t = now()) => new Date(t).toISOString().slice(0, 10);

export async function collect(env, request) {
  const done = new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': new URL(env.SITE).origin, 'Cache-Control': 'no-store', Vary: 'Origin' } });
  // Anything unexpected is ignored quietly; a visitor never sees an error from this.
  try {
    if (request.headers.get('Origin') !== new URL(env.SITE).origin) return done;
    const ua = request.headers.get('User-Agent') || '';
    if (ua.length < 20 || BOT.test(ua)) return done;
    const raw = await request.text();
    if (raw.length > 400) return done;
    const b = JSON.parse(raw), kind = { c: 'clicks', v: 'views', p: 'page' }[b.k];
    if (!kind) return done;
    const p = kind === 'page' ? null : (await data.index(env)).find(x => x.slug === b.s && x.open);
    const page = kind === 'page' ? String(b.p || '').slice(0, 160) : `/products/${b.s}/`;
    if (kind !== 'page' && !p) return done;
    const ip = request.headers.get('CF-Connecting-IP') || 'local', day = today();
    await limit(env, `st:${(await hmac(env, `st:${day}:${ip}`)).slice(0, 24)}`, 300, DAY);
    // One view and one click per person, per page, per day. The key changes daily and cannot be traced back.
    const first = async what => (await env.DB.prepare('INSERT INTO stats_seen (key, at) VALUES (?, ?) ON CONFLICT DO NOTHING').bind((await hmac(env, `seen:${day}:${what}:${ip}:${ua}`)).slice(0, 32), now()).run()).meta.changes > 0;
    // A page view is an impression for every product the page shows (data/portal/refs.json, from the build).
    if (kind !== 'clicks' && (await data.refs(env)).pages.includes(page) && await first(`page:${page}`)) {
      await env.DB.prepare('INSERT INTO stats_pages (path, day, views) VALUES (?1, ?2, 1) ON CONFLICT(path, day) DO UPDATE SET views = views + 1').bind(page, day).run();
    }
    if (!p || !await first(`${kind}:${p.slug}`)) return done;
    const from = typeof b.r === 'string' ? b.r.toLowerCase().replace(/^www\./, '').slice(0, 120) : '';
    const badge = kind === 'views' && from && (from === p.domain || from.endsWith('.' + p.domain)) ? 1 : 0;
    await env.DB.prepare(`INSERT INTO stats_daily (slug, day, views, clicks, badge) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(slug, day) DO UPDATE SET views = views + ?3, clicks = clicks + ?4, badge = badge + ?5`)
      .bind(p.slug, day, kind === 'views' ? 1 : 0, kind === 'clicks' ? 1 : 0, badge).run();
  } catch { /* ignored */ }
  return done;
}

// Whole 7-day weeks ending today, so every bar covers the same length of time.
export async function forListing(env, slug, weeks) {
  const n = [4, 12, 26].includes(weeks) ? weeks : 12, total = 2 * n, from = today(now() - (total * 7 - 1) * DAY);
  const r = await data.refs(env), paths = (r.by[slug] || []).map(i => r.pages[i]);
  const [own, start] = await Promise.all([
    env.DB.prepare('SELECT day, views, clicks, badge FROM stats_daily WHERE slug = ? AND day >= ?').bind(slug, from).all(),
    env.DB.prepare('SELECT MIN(d) AS d FROM (SELECT MIN(day) AS d FROM stats_daily UNION ALL SELECT MIN(day) FROM stats_pages)').first(),
  ]);
  // How many readers keep this tool in their workspace. Hidden below five, so it never points at a person.
  const kept = (await env.DB.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM reader_tools WHERE slug = ?').bind(slug).first()).n;
  const shown = [];
  for (let i = 0; i < paths.length; i += 80) {
    const part = paths.slice(i, i + 80);
    shown.push(...(await env.DB.prepare(`SELECT day, path, views FROM stats_pages WHERE day >= ? AND path IN (${part.map(() => '?').join(',')})`).bind(from, ...part).all()).results);
  }
  const list = Array.from({ length: total }, (_, i) => ({ from: today(now() - ((total - i) * 7 - 1) * DAY), to: today(now() - (total - 1 - i) * 7 * DAY), impressions: 0, views: 0, clicks: 0, badge: 0 }));
  const week = day => list.find(w => day >= w.from && day <= w.to);
  for (const d of own.results) { const w = week(d.day); if (w) { w.views += d.views; w.clicks += d.clicks; w.badge += d.badge; } }
  const places = {}, half = list[n].from;
  for (const d of shown) { const w = week(d.day); if (w) w.impressions += d.views; if (d.day >= half) places[d.path] = (places[d.path] || 0) + d.views; }
  const sum = a => a.reduce((t, w) => ({ impressions: t.impressions + w.impressions, views: t.views + w.views, clicks: t.clicks + w.clicks, badge: t.badge + w.badge }), { impressions: 0, views: 0, clicks: 0, badge: 0 });
  return { weeks: list.slice(n), total: sum(list.slice(n)), previous: start?.d && start.d <= list[0].from ? sum(list.slice(0, n)) : null, since: start?.d || null, pages: paths.length, places: Object.entries(places).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([path, views]) => ({ path, views })), saves: kept >= 5 ? kept : null };
}

// Looks for our badge or a link to the listing on the vendor's own homepage. The address comes from our
// data, never from the person asking.
export async function checkBadge(env, request, user, slug) {
  await limit(env, `badge:${user.id}`, 15, DAY);
  await limit(env, `badge-slug:${slug}`, 10, HOUR);
  const l = await data.listing(env, slug), site = l.data.url;
  let found = false, problem = '';
  try {
    const u = new URL(site);
    if (u.protocol !== 'https:' && !isLocal(env, request)) throw new Error('not https');
    const r = await fetch(u.href, { redirect: 'follow', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': 'CRESoftwareDirectory-BadgeCheck (+https://cresoftware.tech/badges/)', Accept: 'text/html' } });
    if (!r.ok || !/html/i.test(r.headers.get('Content-Type') || '')) throw new Error(`status ${r.status}`);
    const reader = r.body.getReader(), dec = new TextDecoder(); let html = '';
    while (html.length < 1500000) { const { done, value } = await reader.read(); if (done) break; html += dec.decode(value, { stream: true }); }
    reader.cancel().catch(() => {});
    const host = new URL(env.SITE).host.replace(/[.]/g, '\\.');
    found = new RegExp(`${host}/(products/${slug}(/|["'?#])|badges/${slug}(-top[a-z0-9-]*)?\\.svg)`, 'i').test(html);
  } catch (e) { problem = 'We could not read your homepage just now.'; console.log('badge check', slug, e.message); }
  if (!problem) await env.DB.prepare('INSERT INTO badge_checks (slug, found, page, checked_at) VALUES (?,?,?,?) ON CONFLICT(slug) DO UPDATE SET found = excluded.found, page = excluded.page, checked_at = excluded.checked_at').bind(slug, found ? 1 : 0, hostOf(site), now()).run();
  if (problem) throw new HttpError(502, problem);
  return json({ found, checked_at: now(), page: hostOf(site) });
}
export async function badges(env, slug, title) {
  const site = env.SITE, plain = { kind: 'listed', src: `${site}/badges/${slug}.svg`, w: null, alt: `${title} is listed on CRE Software Directory` };
  try {
    const r = await fetch(`${site}/badges/badges.json`, { cf: { cacheTtl: 900, cacheEverything: true } });
    const hit = r.ok && (await r.json()).find(x => x.s === slug);
    if (hit) return hit.b.map(b => ({ kind: b.k, src: `${site}/badges/${b.f}`, w: b.w, alt: b.a, guide: b.gn || '', page: b.g ? `${site}/guides/${b.g}.html` : '', rank: b.r || null, of: b.n || null, tier: b.t || null }));
  } catch { /* plain badge */ }
  return [plain];
}
