import { HttpError, json, now, hmac, limit, isLocal, DAY, HOUR } from './util.js';
import * as data from './data.js';
import { hostOf } from '../shared/listing.mjs';

// Counts for listing pages. The page only reports a view after a person has read it for a few seconds
// and scrolled, clicked, typed or touched, which leaves out nearly all automated visits. A listing page
// also reports each load at once, so vendors can see how much of their traffic was automated.
export const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|curl|wget|python|axios|node-fetch|monitor|scan|facebookexternalhit|embedly/i;
// Cloud and hosting networks: a page load from one is nearly always automated. Cloudflare (13335) is
// left out on purpose, since its WARP app carries ordinary people.
const CLOUD_ASN = new Set([16509, 14618, 8987, 15169, 396982, 19527, 8075, 14061, 16276, 24940, 63949, 31898, 45102, 37963, 132203, 45090, 51167, 20473, 12876, 60781, 28753, 9009, 60068, 212238, 36352, 46606, 22612, 47583, 135377, 55286, 26496, 32244, 8100, 53667, 211252, 49981, 213230, 62567, 133199, 54290, 25820, 40021]);
const CLOUD_ORG = /amazon|google cloud|azure|digitalocean|ovh|hetzner|linode|oracle cloud|alibaba|tencent|contabo|vultr|choopa|scaleway|leaseweb|m247|datacamp|colocrossing|hostinger|ionos|hosting|data ?cent(?:er|re)/i;
export const SOURCES = [
  ['ai', 'ChatGPT', /(^|\.)(chatgpt\.com|chat\.openai\.com)$/], ['ai', 'Perplexity', /(^|\.)perplexity\.ai$/], ['ai', 'Claude', /(^|\.)claude\.ai$/],
  ['ai', 'Gemini', /^gemini\.google\.com$/], ['ai', 'Copilot', /^copilot\.microsoft\.com$/], ['ai', 'Meta AI', /(^|\.)meta\.ai$/], ['ai', 'Grok', /(^|\.)grok\.com$/],
  ['ai', 'DeepSeek', /^chat\.deepseek\.com$/], ['ai', 'You.com', /(^|\.)you\.com$/], ['ai', 'Phind', /(^|\.)phind\.com$/],
  ['search', 'Google', /(^|\.)google\.[a-z.]{2,6}$/], ['search', 'Bing', /(^|\.)bing\.com$/], ['search', 'DuckDuckGo', /(^|\.)duckduckgo\.com$/],
  ['search', 'Yahoo', /(^|\.)yahoo\.[a-z.]{2,6}$/], ['search', 'Ecosia', /(^|\.)ecosia\.org$/], ['search', 'Brave', /^search\.brave\.com$/], ['search', 'Kagi', /(^|\.)kagi\.com$/],
  ['search', 'Yandex', /(^|\.)yandex\.[a-z.]{2,6}$/], ['search', 'Baidu', /(^|\.)baidu\.com$/], ['search', 'Naver', /(^|\.)naver\.com$/],
  ['social', 'LinkedIn', /(^|\.)(linkedin\.com|lnkd\.in)$/], ['social', 'X', /(^|\.)(x\.com|twitter\.com|t\.co)$/], ['social', 'Facebook', /(^|\.)facebook\.com$/],
  ['social', 'Reddit', /(^|\.)reddit\.com$/], ['social', 'YouTube', /(^|\.)youtube\.com$/], ['social', 'Hacker News', /^news\.ycombinator\.com$/],
];
const today = (t = now()) => new Date(t).toISOString().slice(0, 10);
const host = v => (typeof v === 'string' ? v.toLowerCase().replace(/^www\./, '').slice(0, 120) : '');

// Where a person came from, in a few words we can show the vendor.
function sourceOf(env, p, from, path, pages) {
  if (!from) return 'direct';
  if (from === host(new URL(env.SITE).hostname)) {
    const f = typeof path === 'string' ? path.slice(0, 160) : '';
    return f === '/' || pages.includes(f) ? f : 'directory';
  }
  if (from === p.domain || from.endsWith('.' + p.domain)) return 'own';
  const hit = SOURCES.find(([, , re]) => re.test(from));
  if (hit) return `${hit[0]}:${hit[1]}`;
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(from) ? `site:${from}` : 'direct';
}

export async function collect(env, request) {
  const done = new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': new URL(env.SITE).origin, 'Cache-Control': 'no-store', Vary: 'Origin' } });
  // Anything unexpected is ignored quietly; a visitor never sees an error from this.
  try {
    if (request.headers.get('Origin') !== new URL(env.SITE).origin) return done;
    const ua = request.headers.get('User-Agent') || '', robot = ua.length < 20 || BOT.test(ua);
    const raw = await request.text();
    if (raw.length > 600) return done;
    const b = JSON.parse(raw), kind = { c: 'clicks', v: 'views', p: 'page', l: 'load', o: 'out' }[b.k];
    // Robots are only ever counted as a load, never as a view or a click.
    if (!kind || (robot && kind !== 'load')) return done;
    const p = kind === 'page' ? null : (await data.index(env)).find(x => x.slug === b.s && x.open);
    const page = kind === 'page' || kind === 'out' ? String(b.p || '').slice(0, 160) : `/products/${b.s}/`;
    if (kind !== 'page' && !p) return done;
    const ip = request.headers.get('CF-Connecting-IP') || 'local', day = today();
    await limit(env, `st:${(await hmac(env, `st:${day}:${ip}`)).slice(0, 24)}`, 300, DAY);
    // The same person on the same day, for linking their pages. The key changes daily and cannot be traced back.
    const vk = (await hmac(env, `visit:${day}:${ip}:${ua}`)).slice(0, 32);
    if (kind === 'load') {
      const cf = request.cf || {}, auto = b.a === 1 || robot || CLOUD_ASN.has(Number(cf.asn)) || CLOUD_ORG.test(String(cf.asOrganization || ''));
      if (await mark(env, vk, 'L' + p.slug, auto)) await env.DB.prepare('INSERT INTO stats_daily (slug, day, loads, auto) VALUES (?1, ?2, 1, ?3) ON CONFLICT(slug, day) DO UPDATE SET loads = loads + 1, auto = auto + ?3').bind(p.slug, day, auto ? 1 : 0).run();
      return done;
    }
    // One view and one click per person, per page, per day.
    const first = async what => (await env.DB.prepare('INSERT INTO stats_seen (key, at) VALUES (?, ?) ON CONFLICT DO NOTHING').bind((await hmac(env, `seen:${day}:${what}:${ip}:${ua}`)).slice(0, 32), now()).run()).meta.changes > 0;
    // A click on this tool's own link from a guide, comparison or alternatives page.
    if (kind === 'out') {
      if ((await data.refs(env)).pages.includes(page) && await first(`out:${page}:${p.slug}`)) await env.DB.prepare('INSERT INTO stats_out (slug, day, path, clicks) VALUES (?1, ?2, ?3, 1) ON CONFLICT(slug, day, path) DO UPDATE SET clicks = clicks + 1').bind(p.slug, day, page).run();
      return done;
    }
    // A page view is an impression for every product the page shows (data/portal/refs.json, from the build).
    const refs = await data.refs(env);
    if (kind !== 'clicks' && refs.pages.includes(page) && await first(`page:${page}`)) {
      await env.DB.prepare('INSERT INTO stats_pages (path, day, views) VALUES (?1, ?2, 1) ON CONFLICT(path, day) DO UPDATE SET views = views + 1').bind(page, day).run();
      if (kind === 'page') await trail(env, day, vk, 'P' + page);
    }
    if (!p || !await first(`${kind}:${p.slug}`)) return done;
    const from = host(b.r);
    const badge = kind === 'views' && from && (from === p.domain || from.endsWith('.' + p.domain)) ? 1 : 0;
    await env.DB.prepare(`INSERT INTO stats_daily (slug, day, views, clicks, badge) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(slug, day) DO UPDATE SET views = views + ?3, clicks = clicks + ?4, badge = badge + ?5`)
      .bind(p.slug, day, kind === 'views' ? 1 : 0, kind === 'clicks' ? 1 : 0, badge).run();
    if (kind === 'views') await viewed(env, request, p, day, vk, sourceOf(env, p, from, b.f, refs.pages));
  } catch { /* ignored */ }
  return done;
}

// Adds an item to today's trail for this person. True the first time.
const mark = async (env, vk, item, auto = false) => (await env.DB.prepare('INSERT INTO stats_trail (vk, item, auto, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(vk, item, auto ? 1 : 0, now()).run()).meta.changes > 0;

async function viewed(env, request, p, day, vk, src) {
  // Square the view with the load: a load that looked automated was a person after all (a VPN, say),
  // and a view whose load never reported still counts as a visit.
  const load = await env.DB.prepare('SELECT auto FROM stats_trail WHERE vk = ? AND item = ?').bind(vk, 'L' + p.slug).first();
  const fix = [env.DB.prepare('INSERT INTO stats_from (slug, day, src, views) VALUES (?1, ?2, ?3, 1) ON CONFLICT(slug, day, src) DO UPDATE SET views = views + 1').bind(p.slug, day, src)];
  if (!load) fix.push(env.DB.prepare('UPDATE stats_daily SET loads = loads + 1 WHERE slug = ? AND day = ?').bind(p.slug, day), env.DB.prepare('INSERT INTO stats_trail (vk, item, auto, at) VALUES (?, ?, 0, ?) ON CONFLICT DO NOTHING').bind(vk, 'L' + p.slug, now()));
  else if (load.auto) fix.push(env.DB.prepare('UPDATE stats_daily SET auto = MAX(auto - 1, 0) WHERE slug = ? AND day = ?').bind(p.slug, day), env.DB.prepare('UPDATE stats_trail SET auto = 0 WHERE vk = ? AND item = ?').bind(vk, 'L' + p.slug));
  const cc = String(request.cf?.country || '');
  if (/^[A-Z]{2}$/.test(cc) && cc !== 'XX') fix.push(env.DB.prepare('INSERT INTO stats_geo (slug, day, cc, views) VALUES (?1, ?2, ?3, 1) ON CONFLICT(slug, day, cc) DO UPDATE SET views = views + 1').bind(p.slug, day, cc));
  await env.DB.batch(fix);
  await trail(env, day, vk, 'V' + p.slug);
}

// What else the same person looked at that day. Each pair is counted once, when its second half arrives:
// listing with listing both ways, and a page for the listing (pages have no vendor to tell).
async function trail(env, day, vk, item) {
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM stats_trail WHERE vk = ?').bind(vk).first();
  if (n >= 60 || !await mark(env, vk, item)) return;
  const { results } = await env.DB.prepare("SELECT item FROM stats_trail WHERE vk = ? AND item != ? AND substr(item, 1, 1) IN ('V', 'P')").bind(vk, item).all();
  const add = (slug, ref) => env.DB.prepare('INSERT INTO stats_also (slug, day, ref, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT(slug, day, ref) DO UPDATE SET n = n + 1').bind(slug, day, ref);
  const me = item.slice(1), bump = [];
  for (const { item: o } of results) {
    const other = o.slice(1);
    if (item[0] === 'V' && o[0] === 'V') bump.push(add(me, other), add(other, me));
    else if (item[0] === 'V') bump.push(add(me, other));
    else if (o[0] === 'V') bump.push(add(other, me));
  }
  if (bump.length) await env.DB.batch(bump.slice(0, 80));
}

// Whole 7-day weeks ending today, so every bar covers the same length of time. With detail, also who
// the visits were, where people came from and what else they looked at, for the latest n weeks.
export async function forListing(env, slug, weeks, detail) {
  const n = [4, 12, 26].includes(weeks) ? weeks : 12, total = 2 * n, from = today(now() - (total * 7 - 1) * DAY);
  const r = await data.refs(env), paths = (r.by[slug] || []).map(i => r.pages[i]);
  const [own, start] = await Promise.all([
    env.DB.prepare('SELECT day, views, clicks, badge FROM stats_daily WHERE slug = ? AND day >= ?').bind(slug, from).all(),
    env.DB.prepare('SELECT MIN(d) AS d FROM (SELECT MIN(day) AS d FROM stats_daily UNION ALL SELECT MIN(day) FROM stats_pages)').first(),
  ]);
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
  const out = { weeks: list.slice(n), total: sum(list.slice(n)), previous: start?.d && start.d <= list[0].from ? sum(list.slice(0, n)) : null, since: start?.d || null, pages: paths.length, places: Object.entries(places).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([path, views]) => ({ path, views })) };
  return detail ? { ...out, ...await details(env, slug, half) } : out;
}

async function details(env, slug, from) {
  const q = (sql, ...a) => env.DB.prepare(sql).bind(slug, from, ...a).all().then(r => r.results);
  const [out, mix, src, geo, also, idx, pe] = await Promise.all([
    q('SELECT path, SUM(clicks) AS n FROM stats_out WHERE slug = ? AND day >= ? GROUP BY path ORDER BY n DESC'),
    // Only days that counted loads, so the split adds up.
    env.DB.prepare('SELECT SUM(loads) AS loads, SUM(auto) AS auto, SUM(views) AS people, MIN(day) AS since FROM stats_daily WHERE slug = ? AND day >= ? AND loads > 0').bind(slug, from).first(),
    q('SELECT src, SUM(views) AS n FROM stats_from WHERE slug = ? AND day >= ? GROUP BY src ORDER BY n DESC'),
    q('SELECT cc, SUM(views) AS n FROM stats_geo WHERE slug = ? AND day >= ? GROUP BY cc ORDER BY n DESC LIMIT 8'),
    q('SELECT ref, SUM(n) AS n FROM stats_also WHERE slug = ? AND day >= ? GROUP BY ref ORDER BY n DESC LIMIT 40'),
    data.index(env), data.peers(env),
  ]);
  const title = Object.fromEntries(idx.filter(x => x.open).map(x => [x.slug, x.title]));
  const people = mix?.people || 0, loads = Math.max(mix?.loads || 0, people), auto = Math.min(mix?.auto || 0, loads - people);
  return {
    visits: mix?.since ? { loads, people, auto, quick: Math.max(0, loads - people - auto), since: mix.since } : null,
    sources: src.map(r => ({ src: r.src, n: r.n, title: r.src.startsWith('/') ? pe.t[r.src] || '' : '' })),
    countries: geo,
    // Clicks to their site straight from guides, comparisons and alternatives, not in the listing's own clicks.
    out: { total: out.reduce((t, r) => t + r.n, 0), pages: out.slice(0, 3).map(r => ({ path: r.path, n: r.n })) },
    also: {
      products: also.filter(r => !r.ref.startsWith('/') && title[r.ref]).slice(0, 8).map(r => ({ slug: r.ref, title: title[r.ref], logo: pe.p[r.ref]?.l || '', n: r.n })),
      pages: also.filter(r => r.ref.startsWith('/')).slice(0, 8).map(r => ({ path: r.ref, title: pe.t[r.ref] || '', n: r.n })),
    },
  };
}

// The competitive picture for one listing, from our own data plus what its visitors looked at. Nothing
// here shows another vendor's numbers: only how often this listing's own visitors also viewed them.
export async function market(env, slug) {
  const [pe, idx, r, found] = await Promise.all([data.peers(env), data.index(env), data.refs(env), badges(env, slug, '')]);
  const me = pe.p[slug] || {}, title = Object.fromEntries(idx.filter(x => x.open).map(x => [x.slug, x.title])), from = today(now() - 83 * DAY);
  const co = (await env.DB.prepare("SELECT ref, SUM(n) AS n FROM stats_also WHERE slug = ? AND day >= ? AND substr(ref, 1, 1) != '/' GROUP BY ref").bind(slug, from).all()).results;
  const score = {}, why = {};
  const add = (s, pts, k, v = true) => { if (s === slug || !title[s]) return; score[s] = (score[s] || 0) + pts; (why[s] = why[s] || {})[k] = v; };
  for (const [o, path] of me.vs || []) add(o, 5, 'vs', path);
  for (const o of me.alt || []) add(o, 3, 'alt');
  for (const o of me.of || []) add(o, 3, 'of');
  // Co-views count, but a busy week should not bury what our editors compare.
  for (const { ref, n } of co) add(ref, Math.min(5.5, 1 + 2 * Math.log2(1 + n)), 'co', n);
  (me.sim || []).forEach((o, i) => add(o, Math.max(0.5, 2 - i * 0.15), 'sim'));
  const competitors = Object.keys(score).sort((a, b) => score[b] - score[a] || title[a].localeCompare(title[b])).slice(0, 10).map(s => ({ slug: s, title: title[s], logo: pe.p[s]?.l || '', ...why[s] }));
  // New: first listed in the last four months, in one of your categories or already a competitor.
  const cutoff = today(now() - 120 * DAY), mine = new Set(me.c || []);
  const fresh = Object.entries(pe.p).filter(([s, x]) => s !== slug && title[s] && x.a && x.a >= cutoff && ((x.c || []).some(c => mine.has(c)) || score[s]))
    .sort((a, b) => b[1].a.localeCompare(a[1].a) || a[0].localeCompare(b[0])).slice(0, 8)
    .map(([s, x]) => ({ slug: s, title: title[s], logo: x.l || '', added: x.a, cats: (x.c || []).filter(c => mine.has(c)).map(c => pe.n[c] || c) }));
  // Every page that shows you, with its views over the last four weeks and your rank where it ranks.
  const paths = (r.by[slug] || []).map(i => r.pages[i]), seen = {}, since = today(now() - 27 * DAY);
  for (let i = 0; i < paths.length; i += 80) {
    const part = paths.slice(i, i + 80);
    for (const x of (await env.DB.prepare(`SELECT path, SUM(views) AS n FROM stats_pages WHERE day >= ? AND path IN (${part.map(() => '?').join(',')}) GROUP BY path`).bind(since, ...part).all()).results) seen[x.path] = x.n;
  }
  const rank = Object.fromEntries(found.filter(b => b.kind === 'top').map(b => [new URL(b.page).pathname, { rank: b.rank, of: b.of, tier: b.tier }]));
  const kind = p => ({ guides: 'guide', categories: 'category', compare: 'comparison', alternatives: 'alternatives', 'starter-stacks': 'stack', integrations: 'integration', products: 'listing' }[p.split('/')[1]] || 'page');
  const lists = paths.map(p => ({ path: p, title: pe.t[p] || '', kind: kind(p), views: seen[p] || 0, ...(rank[p] || {}) })).sort((a, b) => b.views - a.views || a.path.localeCompare(b.path));
  return { competitors, fresh, lists, categories: (me.c || []).map(c => pe.n[c] || c), added: me.a || null };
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
  const site = env.SITE, plain = { kind: 'listed', src: `${site}/badges/${slug}.svg`, w: null, alt: `${title} is listed on CRE Software Directory`, seal: `${site}/badges/${slug}-seal.svg` };
  try {
    const r = await fetch(`${site}/badges/badges.json`, { cf: { cacheTtl: 900, cacheEverything: true } });
    const hit = r.ok && (await r.json()).find(x => x.s === slug);
    if (hit) return hit.b.map(b => ({ kind: b.k, src: `${site}/badges/${b.f}`, w: b.w, alt: b.a, seal: b.sf ? `${site}/badges/${b.sf}` : '', guide: b.gn || '', page: b.g ? `${site}/guides/${b.g}.html` : '', rank: b.r || null, of: b.n || null, tier: b.t || null }));
  } catch { /* plain badge */ }
  return [plain];
}
