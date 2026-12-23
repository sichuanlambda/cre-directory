import { DAY } from './util.js';
import { notify } from './mail.js';
import { SLUG, unsubscribeUrl } from './readers.js';

// Scheduled email for readers, run every 10 minutes. From 14:00 UTC each day it checks the listings once, then
// sends what is due a little at a time, so one run stays inside Cloudflare's limits (50 queries and 50 outside
// requests on the free plan). What does not fit goes out in the next run, or the next day.
const START = 14, PER_RUN = 30;
const ymd = d => d.toISOString().slice(0, 10);
const line = (v, n) => String(v ?? '').replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().slice(0, n);
const longDate = s => new Date(s + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', dateStyle: 'long' });

export async function run(env, local, when, cap = PER_RUN) {
  if (when.getUTCHours() < START) return { skipped: 'early' };
  const day = ymd(when), origin = (await env.DB.prepare("SELECT value FROM reader_state WHERE key = 'origin'").first())?.value;
  // Nobody has ever signed in, so there is nobody to write to.
  if (!origin) return { skipped: 'no readers' };
  const index = await checkIndex(env, when, day), ctx = { env, local, day, origin, at: when.getTime() };
  const reminders = await sendReminders(ctx, cap), alerts = await sendAlerts(ctx, cap - reminders);
  if (when.getUTCHours() === START && when.getUTCMinutes() < 10) await env.DB.batch([
    env.DB.prepare('DELETE FROM reader_sessions WHERE expires_at < ?').bind(ctx.at), env.DB.prepare('DELETE FROM reader_events WHERE at < ?').bind(ctx.at - 30 * DAY),
    env.DB.prepare('DELETE FROM reader_sent WHERE renewal < ?').bind(ymd(new Date(ctx.at - 30 * DAY))),
  ]);
  return { index, reminders, alerts };
}

/* ---- listing changes ---- */
async function checkIndex(env, when, day) {
  const had = await env.DB.prepare("SELECT value, day FROM reader_state WHERE key = 'index'").first();
  if (had && had.day >= day) return 'done';
  let next;
  try {
    const r = await fetch(`${env.SITE}/data/tool-index.json`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`status ${r.status}`);
    next = Object.fromEntries((await r.json()).tools.filter(t => typeof t?.slug === 'string' && SLUG.test(t.slug)).map(t => [t.slug, [line(t.title, 80) || t.slug, line(t.price, 120)]]));
  } catch (e) { console.log('tool index', e.message); return 'missing'; }
  const prev = had ? JSON.parse(had.value) : {}, was = Object.keys(prev).length, n = Object.keys(next).length;
  // A half-built index would look like hundreds of tools leaving. Keep the last good one and look again later.
  if (!n || n < was * 0.6) { console.log('tool index looks broken', n, 'was', was); return 'broken'; }
  const events = [];
  for (const [slug, [title, price]] of Object.entries(prev)) {
    if (!Object.hasOwn(next, slug)) events.push([slug, title, 'removed', price, '']);
    else if (next[slug][1] !== price) events.push([slug, next[slug][0], 'price', price, next[slug][1]]);
  }
  // Prices changing nearly everywhere at once is us rewording them, not the market.
  const reworded = events.filter(e => e[2] === 'price').length > Math.max(20, was * 0.4), tell = reworded ? events.filter(e => e[2] !== 'price') : events;
  if (reworded) console.log('tool index: prices reworded, not announced');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO reader_events (day, slug, title, kind, was, now, at) SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), ?2 FROM json_each(?3) WHERE true ON CONFLICT DO NOTHING`).bind(day, when.getTime(), JSON.stringify(tell)),
    env.DB.prepare("INSERT INTO reader_state (key, value, day) VALUES ('index', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, day = excluded.day").bind(JSON.stringify(next), day),
  ]);
  return had ? `${tell.length} changes` : 'first';
}
async function sendAlerts({ env, local, day, origin, at }, cap) {
  if (cap <= 0) return 0;
  const top = (await env.DB.prepare('SELECT MAX(id) AS id FROM reader_events').first()).id;
  if (!top) return 0;
  // Only changes since they saved the tool, and up to a week old if sending failed. last_event moves past all of them.
  // CROSS JOIN keeps this order: from the few changes to the people who saved those tools, not through every reader.
  const { results } = await env.DB.prepare(`WITH due AS (SELECT p.user_id, u.email, p.last_event, e.id, e.slug, e.title, e.kind, e.was, e.now FROM reader_events e CROSS JOIN reader_tools t ON t.slug = e.slug AND e.at >= t.added
      CROSS JOIN reader_prefs p ON p.user_id = t.user_id AND p.alerts = 1 AND p.alerted_on < ?1 AND e.id > p.last_event JOIN users u ON u.id = p.user_id AND u.status = 'active' WHERE e.id <= ?3 AND e.at >= ?4)
    SELECT * FROM due WHERE user_id IN (SELECT DISTINCT user_id FROM due ORDER BY user_id LIMIT ?2) ORDER BY user_id, id`).bind(day, cap, top, at - 7 * DAY).all();
  if (!results.length) return 0;
  const people = Map.groupBy(results, r => r.user_id);
  // Claimed before sending, so two runs at once cannot both write to someone.
  const { results: mine } = await env.DB.prepare('UPDATE reader_prefs SET alerted_on = ?1, last_event = ?2 WHERE user_id IN (SELECT value FROM json_each(?3)) AND alerts = 1 AND alerted_on < ?1 RETURNING user_id').bind(day, top, JSON.stringify([...people.keys()])).all();
  const failed = [];
  for (const { user_id } of mine) {
    const list = people.get(user_id), one = list.length === 1 && list[0];
    const text = list.map(e => e.kind === 'removed' ? `${e.title} is no longer in the directory.` : `${e.title}: the price on our page is now "${e.now || 'not listed'}". It was "${e.was || 'not listed'}".\n${env.SITE}/products/${e.slug}/`).join('\n\n');
    const ok = await mail(env, local, origin, { user_id, email: list[0].email }, 'alerts', one ? (one.kind === 'removed' ? `${one.title} is no longer in the directory` : `${one.title}: the listed price changed`) : `${list.length} changes to tools you saved`,
      `${one ? 'A tool you saved has changed.' : 'Some tools you saved have changed.'}\n\n${text}\n\nThis compares our own listings from one day to the next. Check with the vendor before you decide anything.`);
    if (!ok) failed.push([user_id, list[0].last_event]);
  }
  // Not delivered: the same changes are still waiting tomorrow.
  if (failed.length) await env.DB.prepare("UPDATE reader_prefs SET last_event = (SELECT json_extract(value, '$[1]') FROM json_each(?1) WHERE json_extract(value, '$[0]') = reader_prefs.user_id) WHERE last_event = ?2 AND user_id IN (SELECT json_extract(value, '$[0]') FROM json_each(?1))").bind(JSON.stringify(failed), top).run();
  return mine.length;
}

/* ---- renewal reminders ---- */
// Each tool has at most one step due: the tightest of 60, 30 and 7 days that the notice date is inside. A late
// run sends that one and the wider ones are passed over. A step that was already behind when the reader
// entered the date was never due.
async function sendReminders({ env, local, day, origin, at }, cap) {
  const { results } = await env.DB.prepare(`WITH d AS (SELECT user_id, slug, renewal, notice_days, updated, date(renewal, '-' || notice_days || ' days') AS notice FROM reader_tools WHERE status = 'using' AND renewal != '' AND notice_days IS NOT NULL AND renewal BETWEEN ?1 AND date(?1, '+790 days')),
      s AS (SELECT *, CAST(round(julianday(notice) - julianday(?1)) AS INTEGER) AS days FROM d WHERE notice >= ?1),
      b AS (SELECT *, CASE WHEN days <= 7 THEN 7 WHEN days <= 30 THEN 30 ELSE 60 END AS step FROM s WHERE days <= 60),
      due AS (SELECT b.*, u.email FROM b JOIN reader_prefs p ON p.user_id = b.user_id AND p.reminders = 1 AND p.reminded_on < ?1 JOIN users u ON u.id = b.user_id AND u.status = 'active'
        WHERE date(b.notice, '-' || b.step || ' days') >= date(b.updated / 1000, 'unixepoch')
          AND NOT EXISTS (SELECT 1 FROM reader_sent x WHERE x.user_id = b.user_id AND x.slug = b.slug AND x.renewal = b.renewal AND x.notice_days = b.notice_days AND x.step = b.step))
    SELECT due.*, json_extract(w.data, '$.tools."' || due.slug || '".title') AS title FROM due LEFT JOIN reader_workspaces w ON w.user_id = due.user_id
    WHERE due.user_id IN (SELECT user_id FROM due GROUP BY user_id ORDER BY MIN(days), user_id LIMIT ?2) ORDER BY due.days, due.slug`).bind(day, cap).all();
  if (!results.length) return 0;
  const people = Map.groupBy(results, r => r.user_id);
  const { results: mine } = await env.DB.prepare('UPDATE reader_prefs SET reminded_on = ?1 WHERE user_id IN (SELECT value FROM json_each(?2)) AND reminders = 1 AND reminded_on < ?1 RETURNING user_id').bind(day, JSON.stringify([...people.keys()])).all();
  if (!mine.length) return 0;
  // Written down before sending. Only rows that are new here are sent, so nothing goes out twice.
  const rows = mine.flatMap(m => people.get(m.user_id)).map(r => [r.user_id, r.slug, r.renewal, r.notice_days, r.step]);
  const { results: fresh } = await env.DB.prepare(`INSERT INTO reader_sent (user_id, slug, renewal, notice_days, step, at) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), ?1 FROM json_each(?2) WHERE true ON CONFLICT DO NOTHING RETURNING user_id, slug`).bind(at, JSON.stringify(rows)).all();
  const ok = new Set(fresh.map(r => `${r.user_id} ${r.slug}`)), failed = [];
  let n = 0;
  for (const { user_id } of mine) {
    const list = people.get(user_id).filter(r => ok.has(`${user_id} ${r.slug}`)).map(r => ({ ...r, title: line(r.title, 80) || r.slug }));
    if (!list.length) continue;
    n++;
    const left = d => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`), one = list.length === 1 && list[0];
    const text = list.map(r => `${r.title} renews on ${longDate(r.renewal)}. With ${r.notice_days} ${r.notice_days === 1 ? 'day' : 'days'} of notice, the last day to change or cancel is ${longDate(r.notice)}, ${r.days > 1 ? `which is ${left(r.days)}` : left(r.days)}.`).join('\n\n');
    if (!await mail(env, local, origin, { user_id, email: list[0].email }, 'reminders', one ? `${one.title}: your notice date is ${left(one.days)}` : `${list.length} notice dates are coming up`, `${text}\n\nThese are the dates you entered. Check them against your contract.`))
      failed.push(user_id);
  }
  // Not delivered: try again tomorrow.
  if (failed.length) await env.DB.prepare('DELETE FROM reader_sent WHERE at = ?1 AND user_id IN (SELECT value FROM json_each(?2))').bind(at, JSON.stringify(failed)).run();
  return n;
}

async function mail(env, local, origin, to, kind, subject, text) {
  // The mail service takes a few messages a second.
  if (!local) await new Promise(r => setTimeout(r, 600));
  return notify(env, local, to.email, subject, `Hi,\n\n${text}\n\nYour workspace: ${env.SITE}/workspace/\n\nYou get this because ${kind === 'reminders' ? 'renewal reminders are' : 'listing alerts are'} on for your account.\nStop these emails: ${await unsubscribeUrl(env, origin, to.user_id, kind)}\n\nCRE Software Directory`);
}
