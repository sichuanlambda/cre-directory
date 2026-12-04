// node workers/portal/test/readers.mjs
// Reader accounts. Every port is free when the run starts, so this can run beside e2e.mjs and preview.mjs.
import assert from 'node:assert/strict';
import http from 'node:http';
import { start, Client } from './harness.mjs';
import { sourceOf, clean } from '../src/readers.js';

// The public site, as far as the worker is concerned: one file that the tests change day by day.
let feed = null;
const web = http.createServer((q, r) => { if (q.url.split('?')[0] !== '/data/tool-index.json' || feed === null) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(typeof feed === 'string' ? feed : JSON.stringify(feed)); });
await new Promise(r => web.listen(0, '127.0.0.1', r));
const SITE = `http://127.0.0.1:${web.address().port}`;
const t = await start({ siteUrl: SITE }); let n = 0, bad = 0;
const exec = s => t.d1('execute', 'cre-submissions', '--command', s), one = s => t.sql(s)[0];
const clear = () => exec("DELETE FROM rate_limits WHERE key LIKE 'code-%' OR key LIKE 'verify-ip:%'");
const test = async (name, fn) => { try { clear(); await fn(); n++; console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + (e.stack || String(e)).split('\n').slice(0, 7).join('\n     ')); } };
const is = (r, s) => assert.equal(r.status, s, `expected ${s}, got ${r.status}: ${JSON.stringify(r.d).slice(0, 220)}`);
const outbox = async () => (await fetch(t.base + '/dev/outbox')).json();
const mailTo = async (who, re = /./) => (await outbox()).filter(m => m.recipient === who && re.test(m.subject) && !/is your CRE/.test(m.subject));
const DAY = 864e5, T0 = Date.now(), day = d => new Date(T0 + d * DAY).toISOString().slice(0, 10);
// Runs the daily work as if it were 15:00 UTC, d days from now. Days only go forward in this file.
const cron = async (d, { cap, hour = '15' } = {}) => (await fetch(`${t.base}/dev/readers?at=${day(d)}T${hour}:00:00Z${cap ? `&cap=${cap}` : ''}`, { method: 'POST' })).json();
class Reader {
  constructor(email = '') { this.email = email; this.token = ''; }
  async call(method, p, body, { origin = SITE, headers = {}, raw } = {}) {
    const r = await fetch(t.base + '/r' + p, { method, headers: { ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}), ...(origin ? { Origin: origin } : {}), ...(body || raw ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: raw || (body ? JSON.stringify(body) : undefined) });
    const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x; } return { status: r.status, d, headers: r.headers };
  }
  async code(email = this.email) { const r = await this.call('POST', '/auth/code', { email }); is(r, 200); return { challenge: r.d.challenge, code: /code is (\d{6})/.exec((await outbox()).find(m => m.recipient === email.toLowerCase() && /is your CRE/.test(m.subject)).body)[1] }; }
  async signIn(email = this.email) { this.email = email; const r = await this.call('POST', '/auth/verify', await this.code(email)); if (r.status === 200) this.token = r.d.token; return r; }
  async put(tools, extra = {}) { const w = (await this.call('GET', '/workspace')).d; return this.call('PUT', '/workspace', { baseVersion: w.version, data: { v: 1, updated: Date.now(), profile: {}, runs: [], ...extra, tools } }); }
}
const reader = async email => { const r = new Reader(email); is(await r.signIn(), 200); return r; };
const tool = x => ({ title: 'Tool', at: 1, status: 'considering', note: '', price: null, renewal: '', noticeDays: null, ...x });
const uid = e => one(`SELECT id FROM users WHERE email='${e}'`)?.id;
let R;
try {
  await test('sign in: code checks, single use, one row per person, only hashes stored', async () => {
    const r = new Reader('Buyer@Owner.test'), c = await r.code(), wrong = c.code === '000000' ? '000001' : '000000';
    is(await r.call('POST', '/auth/code', { email: 'nope' }), 400);
    is(await r.call('POST', '/auth/verify', { challenge: c.challenge, code: wrong }), 400);
    const ok = await r.call('POST', '/auth/verify', c); is(ok, 200); assert.match(ok.d.token, /^[0-9a-f]{64}$/); assert.equal(ok.d.email, 'buyer@owner.test'); assert.ok(Math.abs(ok.d.expires - Date.now() - 60 * DAY) < 60e3); assert.equal(ok.headers.get('set-cookie'), null);
    is(await r.call('POST', '/auth/verify', c), 400);
    const k = await r.code(), rs = await Promise.all([1, 2, 3, 4, 5, 6].map(() => r.call('POST', '/auth/verify', { challenge: k.challenge, code: k.code === '111111' ? '222222' : '111111' }))); assert.ok(rs.every(x => x.status === 400)); is(await r.call('POST', '/auth/verify', k), 400);
    R = r; r.token = ok.d.token; r.email = ok.d.email; const me = (await r.call('GET', '/me')).d; assert.deepEqual(me, { email: 'buyer@owner.test', settings: { reminders: true, alerts: true }, workspace: null });
    assert.equal(t.sql("SELECT COUNT(*) AS n FROM users WHERE email='buyer@owner.test'")[0].n, 1); assert.ok(!JSON.stringify(t.sql('SELECT * FROM reader_sessions')).includes(r.token));
    for (const h of ['', 'Bearer ', 'Bearer ' + 'a'.repeat(64), 'Basic ' + r.token, r.token]) is(await new Reader().call('GET', '/me', null, { headers: h ? { Authorization: h } : {} }), 401);
  });
  await test('tokens: a reader token is nothing to /api, a vendor session is nothing to /r, codes do not cross', async () => {
    const V = new Client(t.base); is(await V.signIn('buyer@owner.test'), 200); const vt = V.cookie.split('=')[1]; assert.match(vt, /^[0-9a-f]{64}$/);
    const api = (headers, p = '/me') => new Client(t.base).call('GET', p, null, { headers });
    for (const p of ['/me', '/me/export', '/admin/queue', '/listings/spacebase']) { is(await api({ Authorization: 'Bearer ' + R.token }, p), 401); is(await api({ Cookie: '__Host-cre_session=' + R.token }, p), 401); }
    const anon = new Reader(); for (const p of ['/me', '/workspace', '/me/export', '/prices/spacebase']) { is(await anon.call('GET', p, null, { headers: { Cookie: V.cookie } }), 401); is(await anon.call('GET', p, null, { headers: { Authorization: 'Bearer ' + vt } }), 401); is(await anon.call('GET', p, null, { headers: { Cookie: '__Host-cre_session=' + R.token } }), 401); }
    is(await anon.call('DELETE', '/me', null, { headers: { Cookie: V.cookie } }), 401);
    const c = await new Reader('cross@owner.test').code(); is(await V.call('POST', '/auth/verify', c), 400); is(await new Reader().call('POST', '/auth/verify', c), 200);
    const v = await new Client(t.base).call('POST', '/auth/code', { email: 'cross2@owner.test' }), code = /code is (\d{6})/.exec((await outbox())[0].body)[1]; is(await new Reader().call('POST', '/auth/verify', { challenge: v.d.challenge, code }), 400);
    assert.equal(t.sql("SELECT COUNT(*) AS n FROM users WHERE email='buyer@owner.test'")[0].n, 1, 'vendor and reader are one person');
    is(await V.call('POST', '/auth/sign-out-everywhere', {}), 200); is(await R.call('GET', '/me'), 200);
  });
  await test('an admin email, or an invited colleague, signing in as a reader gets reader rights only', async () => {
    const A = await reader('admin@cresoftware.test'), raw = JSON.stringify((await A.call('GET', '/me')).d); assert.ok(!/admin"?:|isAdmin/.test(raw));
    for (const p of ['/admin/queue', '/admin/people', '/me']) for (const headers of [{ Authorization: 'Bearer ' + A.token }, { Cookie: '__Host-cre_session=' + A.token }]) is(await new Client(t.base).call('GET', p, null, { headers }), 401);
    is(await A.call('GET', '/admin/queue'), 404);
    exec(`INSERT INTO invites (id, email, slug, invited_by, created_at) VALUES ('i1','colleague@spacebaseapp.com','spacebase','x@spacebaseapp.com',${Date.now()})`); await reader('colleague@spacebaseapp.com');
    assert.equal(one('SELECT COUNT(*) AS n FROM listing_access').n, 0); assert.equal(one('SELECT COUNT(*) AS n FROM invites').n, 1);
  });
  await test('CORS: only the site, on every answer, and never with credentials; changes need its origin', async () => {
    const pre = (origin, p = '/workspace') => new Reader().call('OPTIONS', p, null, { origin, headers: { 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    const ok = await pre(SITE); is(ok, 204); assert.equal(ok.headers.get('access-control-allow-origin'), SITE); for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) assert.ok(ok.headers.get('access-control-allow-methods').includes(m)); assert.match(ok.headers.get('access-control-allow-headers'), /Authorization, Content-Type/); assert.equal(ok.headers.get('access-control-allow-credentials'), null); assert.match(ok.headers.get('vary'), /Origin/);
    for (const o of ['https://evil.example', 'null', SITE + '.evil.example', SITE.replace('http:', 'https:'), t.base]) { const x = await pre(o); is(x, 403); assert.equal(x.headers.get('access-control-allow-origin'), null); const g = await R.call('GET', '/me', null, { origin: o }); assert.equal(g.headers.get('access-control-allow-origin'), null, o); }
    for (const [r, s] of [[await R.call('GET', '/me'), 200], [await new Reader().call('GET', '/me'), 401], [await R.call('GET', '/nothing'), 404], [await R.call('PUT', '/workspace', null, { raw: '{' }), 400]]) { is(r, s); assert.equal(r.headers.get('access-control-allow-origin'), SITE); assert.equal(r.headers.get('access-control-allow-credentials'), null); }
    for (const o of ['https://evil.example', t.base, null]) { is(await R.call('POST', '/auth/code', { email: 'a@b.test' }, { origin: o }), 403); is(await R.call('PUT', '/workspace', { baseVersion: 0, data: { v: 1 } }, { origin: o }), 403); is(await R.call('PATCH', '/me', { alerts: false }, { origin: o }), 403); is(await R.call('DELETE', '/me', null, { origin: o }), 403); }
    is(await R.call('GET', '/me', null, { origin: null }), 200); assert.equal((await fetch(t.base + '/api/me', { headers: { Origin: SITE } })).headers.get('access-control-allow-origin'), null);
  });
  await test('workspace: round trip, versions, and a conflict hands back the newer copy', async () => {
    assert.deepEqual((await R.call('GET', '/workspace')).d, { version: 0, data: null });
    const data = { v: 1, updated: 5, profile: { role: 'Owner', units: '120' }, tools: { spacebase: tool({ title: 'Spacebase', status: 'using', note: 'Line one\nLine\ttwo', price: 250.5, renewal: '2031-01-31', noticeDays: 60 }) }, runs: [{ id: 'r1', tool: 'roi', title: 'ROI', name: 'Mine', url: '/tools/roi/#a=1', at: 7, summary: [{ label: 'Saved', value: '$1' }] }] };
    is(await R.call('PUT', '/workspace', { baseVersion: 4, data }), 409); const a = await R.call('PUT', '/workspace', { baseVersion: 0, data }); is(a, 200); assert.equal(a.d.version, 1);
    const g = (await R.call('GET', '/workspace')).d; assert.equal(g.version, 1); assert.deepEqual(g.data, data); const me = (await R.call('GET', '/me')).d.workspace; assert.equal(me.version, 1); assert.ok(me.updated > T0);
    is(await R.call('PUT', '/workspace', { baseVersion: 0, data: { v: 1 } }), 409);
    const two = await Promise.all(['tactic', 'iris'].map(s => R.call('PUT', '/workspace', { baseVersion: 1, data: { v: 1, tools: { [s]: tool() } } }))); assert.deepEqual(two.map(x => x.status).sort(), [200, 409]);
    const lost = two.find(x => x.status === 409).d, won = (await R.call('GET', '/workspace')).d; assert.equal(lost.version, 2); assert.deepEqual(lost.data, won.data);
    assert.deepEqual(t.sql(`SELECT slug FROM reader_tools WHERE user_id='${uid(R.email)}'`).map(x => x.slug), Object.keys(won.data.tools), 'the lookup table follows the copy that won');
    for (const b of [-1, 1.5, '2', null, undefined]) is(await R.call('PUT', '/workspace', { baseVersion: b, data }), 400);
    const other = await reader('other@elsewhere.test'); assert.deepEqual((await other.call('GET', '/workspace')).d, { version: 0, data: null });
  });
  await test('workspace: cleaned like the site does, and refused when it is too big or not ours', async () => {
    const many = Object.fromEntries(Array.from({ length: 320 }, (_, i) => ['t' + i, { status: 'using' }])), runs = Array.from({ length: 120 }, (_, i) => ({ id: 'r' + i, url: '/tools/x/' }));
    const r = await R.put({ '__proto__x': tool(), '../x': tool(), 'a b': tool(), bad: 5, ok: { title: 'T'.repeat(300), note: 'n'.repeat(5000), price: -1, renewal: '2026-02-31', noticeDays: 9999, status: 'owner', secret: 1 }, pr: { price: '12.5', renewal: '2028-02-29', noticeDays: '45.4', at: '1e999' } }, { profile: { role: 'R'.repeat(90), evil: 'x', size: 7 }, extra: 1, runs: [{ id: 'k', url: '/tools/a/#x', data: 'D'.repeat(1000), summary: Array(9).fill({ label: 'l', value: 'v', z: 1 }) }, { url: 'https://evil.example' }, { url: '//evil' }, { url: 'javascript:1' }, null] }); is(r, 200);
    const d = (await R.call('GET', '/workspace')).d.data; assert.deepEqual(Object.keys(d).sort(), ['profile', 'runs', 'tools', 'updated', 'v']); assert.deepEqual(Object.keys(d.tools), ['ok', 'pr']);
    assert.deepEqual(d.tools.ok, { title: 'T'.repeat(120), at: 0, status: 'considering', note: 'n'.repeat(2000), price: null, renewal: '', noticeDays: null }); assert.deepEqual([d.tools.pr.price, d.tools.pr.renewal, d.tools.pr.noticeDays, d.tools.pr.at, d.tools.pr.title], [12.5, '2028-02-29', 45, 0, 'pr']);
    assert.deepEqual(d.profile, { role: 'R'.repeat(60), size: '7' }); assert.equal(d.runs.length, 1); assert.ok(!('data' in d.runs[0])); assert.equal(d.runs[0].summary.length, 6); assert.deepEqual(Object.keys(d.runs[0].summary[0]), ['label', 'value']);
    is(await R.put(many, { runs }), 200); const m = (await R.call('GET', '/workspace')).d; assert.equal(Object.keys(m.data.tools).length, 300); assert.equal(m.data.runs.length, 100); assert.equal(one(`SELECT COUNT(*) AS n FROM reader_tools WHERE user_id='${uid(R.email)}'`).n, 300);
    for (const x of ['bell\u0007', 'del\u007f', 'c1\u0085', 'nul\u0000']) { is(await R.put({ ok: tool({ note: x }) }), 400); is(await R.put({ ok: tool({ title: x }) }), 400); is(await R.put({}, { profile: { role: x } }), 400); is(await R.put({}, { runs: [{ url: '/tools/x/', name: x }] }), 400); }
    is(await R.put({ ok: tool({ note: 'a\r\nb' }) }), 200); assert.equal((await R.call('GET', '/workspace')).d.data.tools.ok.note, 'a\nb');
    const big = Object.fromEntries(Array.from({ length: 120 }, (_, i) => ['b' + i, tool({ note: 'x'.repeat(1900) })])), v = (await R.call('GET', '/workspace')).d.version; is(await R.put(big), 413);
    is(await R.put(Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['b' + i, tool({ note: '\u4e00'.repeat(1900) })]))), 413); is(await R.put({ ok: tool() }, { runs: [{ url: '/tools/x/', data: 'D'.repeat(210000) }] }), 413);
    for (const x of [null, [], 'x', {}, { v: 2 }, { v: '1' }]) is(await R.call('PUT', '/workspace', { baseVersion: v, data: x }), 400);
    is(await R.call('PUT', '/workspace', null, { raw: '{"baseVersion":0}', headers: { 'Content-Type': 'text/plain' } }), 415); assert.equal((await R.call('GET', '/workspace')).d.version, v, 'nothing refused was stored');
    assert.equal(clean({ v: 1, tools: { constructor: { title: 'C' } } }).tools.constructor.title, 'C'); is(await R.put({}), 200); assert.equal(one(`SELECT COUNT(*) AS n FROM reader_tools WHERE user_id='${uid(R.email)}'`).n, 0);
  });
  await test('settings: on and off, one at a time', async () => {
    let r = await R.call('PATCH', '/me', { alerts: false, email: 'x@y.test' }); is(r, 200); assert.deepEqual(r.d.settings, { reminders: true, alerts: false }); assert.equal(r.d.email, R.email);
    is(await R.call('PATCH', '/me', { reminders: 'no' }), 400); r = await R.call('PATCH', '/me', { alerts: true }); assert.deepEqual(r.d.settings, { reminders: true, alerts: true });
  });

  /* ---- reminders ---- */
  let due;
  await test('reminders: once each at 60, 30 and 7 days; late runs catch up with one; nothing after the date', async () => {
    const A = due = await reader('remind@owner.test'); is(await A.put({ spacebase: tool({ title: 'Space\nbase', status: 'using', renewal: day(150), noticeDays: 60 }), iris: tool({ status: 'considering', renewal: day(150), noticeDays: 60 }), tactic: tool({ status: 'using', renewal: day(150) }), vts: tool({ status: 'using', noticeDays: 30 }) }), 200);
    const late = await reader('late@owner.test'); is(await late.put({ iris: tool({ title: 'IRIS', status: 'using', renewal: day(120), noticeDays: 30 }) }), 200);
    assert.deepEqual(await cron(1, { hour: '13' }), { skipped: 'early' }); const c = await cron(1); assert.equal(c.index, 'missing'); assert.equal(c.reminders, 0); assert.equal((await cron(29)).reminders, 0);
    // Only the first person here, so the other one's run is late later on.
    exec("UPDATE reader_prefs SET reminders = 0 WHERE user_id IN (SELECT id FROM users WHERE email='late@owner.test')");
    assert.equal((await cron(30)).reminders, 1); assert.equal((await cron(30)).reminders, 0); assert.equal((await cron(31)).reminders, 0); let m = await mailTo(A.email); assert.equal(m.length, 1); assert.equal(m[0].subject, 'Space base: your notice date is in 60 days'); assert.match(m[0].body, /With 60 days of notice/); assert.ok(m[0].body.includes(`${SITE}/workspace/`));
    is(await A.put({ spacebase: tool({ title: 'Spacebase', status: 'using', renewal: day(150), noticeDays: 60, note: 'changed only the note', price: 10 }) }), 200); assert.equal((await cron(59)).reminders, 0);
    assert.equal((await cron(60)).reminders, 1); assert.equal((await cron(61)).reminders, 0); m = await mailTo(A.email); assert.equal(m.length, 2); assert.match(m[0].subject, /Spacebase.* in 30 days/);
    exec("UPDATE reader_prefs SET reminders = 1 WHERE user_id IN (SELECT id FROM users WHERE email='late@owner.test')");
    // Nothing ran for over three weeks: both are inside the 7 day step now.
    assert.equal((await cron(84)).reminders, 2); assert.equal((await cron(85)).reminders, 0); assert.equal((await cron(90)).reminders, 0); assert.equal((await cron(91)).reminders, 0);
    m = await mailTo(A.email); assert.equal(m.length, 3); assert.match(m[0].subject, /in 6 days/); const l = await mailTo('late@owner.test'); assert.equal(l.length, 1, 'one late email, not three'); assert.match(l[0].subject, /IRIS.* in 6 days/);
  });
  await test('reminders: a new date starts the schedule again; going back does not repeat what was sent', async () => {
    const put = r => due.put({ spacebase: tool({ title: 'Spacebase', status: 'using', renewal: r, noticeDays: 60 }) }); is(await put(day(260)), 200);
    assert.equal((await cron(139)).reminders, 0); assert.equal((await cron(140)).reminders, 1); assert.equal((await cron(141)).reminders, 0); assert.equal((await mailTo(due.email)).length, 4);
    is(await put(day(150)), 200); assert.equal((await cron(142)).reminders, 0); is(await put(day(260)), 200); assert.equal((await cron(143)).reminders, 0, 'the 60 day one was already sent for this date');
    assert.equal((await cron(170)).reminders, 1); assert.equal((await mailTo(due.email)).length, 5); is(await due.put({}), 200);
  });
  await test('reminders: a step already behind when the date is entered is not sent; the next one is', async () => {
    const A = await reader('soon@owner.test'); is(await A.put({ iris: tool({ title: 'IRIS', status: 'using', renewal: day(225), noticeDays: 0 }) }), 200); const s = `user_id='${uid(A.email)}'`;
    // As if it was entered on day 180, which is 45 days before.
    exec(`UPDATE reader_tools SET updated = ${T0 + 180 * DAY} WHERE ${s}`); assert.equal((await cron(181)).reminders, 0); assert.equal((await cron(194)).reminders, 0); assert.equal((await cron(195)).reminders, 1);
    assert.equal((await cron(218)).reminders, 1); assert.equal((await cron(225)).reminders, 0); assert.equal((await mailTo(A.email)).length, 2);
  });
  await test('reminders: several due the same day are one email; work is capped and carries on; settings, blocking and failed sends', async () => {
    const on = { status: 'using', renewal: day(400), noticeDays: 30 }, P = []; for (const i of [1, 2, 3]) { const x = await reader(`cap${i}@owner.test`); is(await x.put({ iris: tool({ title: 'IRIS', ...on }), tactic: tool({ title: 'Tactic', ...on }) }), 200); P.push(x); }
    const off = await reader('quiet@owner.test'); await off.put({ iris: tool(on) }); is(await off.call('PATCH', '/me', { reminders: false }), 200); const shut = await reader('shut@owner.test'); await shut.put({ iris: tool(on) }); exec("UPDATE users SET status='blocked' WHERE email='shut@owner.test'"); is(await shut.call('GET', '/me'), 401); is(await shut.signIn(), 403);
    assert.equal((await cron(310, { cap: 2 })).reminders, 2); assert.equal((await cron(310, { cap: 2 })).reminders, 1); assert.equal((await cron(310, { cap: 2 })).reminders, 0);
    for (const x of P) { const m = await mailTo(x.email); assert.equal(m.length, 1); assert.equal(m[0].subject, '2 notice dates are coming up'); assert.ok(/IRIS/.test(m[0].body) && /Tactic/.test(m[0].body)); }
    assert.equal((await mailTo(off.email)).length, 0); assert.equal((await mailTo(shut.email)).length, 0);
    // The real schedule has no mail service here, so every send fails. Nothing is marked as sent, and it goes out the next day.
    const before = one('SELECT COUNT(*) AS n FROM reader_sent').n, f = await fetch(`${t.base}/cdn-cgi/handler/scheduled?time=${Date.parse(day(340) + 'T15:00:00Z')}`); assert.equal(f.status, 200); assert.equal(one('SELECT COUNT(*) AS n FROM reader_sent').n, before); assert.equal(one(`SELECT COUNT(*) AS n FROM reader_prefs WHERE reminded_on='${day(340)}'`).n, 3, 'the schedule reached the reader work');
    assert.equal((await cron(340)).reminders, 0); const two = await Promise.all([cron(341), cron(341)]); assert.equal(two[0].reminders + two[1].reminders, 3, 'two runs at once'); assert.equal((await cron(342)).reminders, 0); for (const x of P) assert.equal((await mailTo(x.email)).length, 2);
  });

  /* ---- alerts ---- */
  const tools = (n, f = {}) => ({ categories: [], tools: [...Array.from({ length: n }, (_, i) => ({ slug: 'x' + i, title: 'X' + i, price: '$' + i })), { slug: 'spacebase', title: 'Spacebase', price: '$10/month' }, { slug: 'iris', title: 'IRIS', price: '' }, { slug: 'tactic', title: 'Tactic', price: '$5' }].map(x => ({ ...x, ...f[x.slug] })).filter(x => !f[x.slug]?.gone) });
  let S, U;
  await test('alerts: the first look is silent; then one email per person per day about what changed', async () => {
    exec('DELETE FROM reader_tools'); S = await reader('saver@owner.test'); U = await reader('second@owner.test'); const off = await reader('noalerts@owner.test');
    for (const x of [S, off]) is(await x.put({ spacebase: tool(), iris: tool({ status: 'ruled-out' }) }), 200); is(await U.put({ iris: tool(), x1: tool() }), 200); is(await off.call('PATCH', '/me', { alerts: false }), 200);
    feed = tools(40); let r = await cron(350); assert.equal(r.index, 'first'); assert.equal(r.alerts, 0); assert.equal((await cron(350)).index, 'done'); assert.equal((await cron(351)).index, '0 changes');
    feed = tools(40, { spacebase: { price: '$12/month' }, iris: { gone: 1 }, tactic: { title: 'Renamed' } }); r = await cron(352, { cap: 1 }); assert.equal(r.index, '2 changes'); assert.equal(r.alerts, 1);
    const two = await Promise.all([cron(352), cron(352)]); assert.equal(two[0].alerts + two[1].alerts, 1, 'the rest, once'); assert.equal((await cron(352)).alerts, 0);
    const a = await mailTo(S.email), b = await mailTo(U.email); assert.equal(a.length, 1); assert.equal(a[0].subject, '2 changes to tools you saved'); assert.ok(a[0].body.includes('Spacebase: the price on our page is now "$12/month". It was "$10/month".') && a[0].body.includes('IRIS is no longer in the directory.') && !/Renamed|Tactic/.test(a[0].body)); assert.equal(b.length, 1); assert.equal(b[0].subject, 'IRIS is no longer in the directory'); assert.ok(!/Spacebase/.test(b[0].body)); assert.equal((await mailTo('noalerts@owner.test')).length, 0);
    assert.equal((await cron(353)).alerts, 0); assert.equal((await mailTo(S.email)).length, 1);
  });
  await test('alerts: a broken, missing or reworded index tells nobody; the last good one is kept', async () => {
    const good = feed; for (const [bad, want] of [[tools(15), 'broken'], [{ tools: [] }, 'broken'], ['<html>', 'missing'], ['{}', 'missing'], [null, 'missing']]) { feed = bad; const r = await cron(354); assert.equal(r.index, want); assert.equal(r.alerts, 0); }
    feed = good; const r = await cron(354); assert.equal(r.index, '0 changes'); assert.equal(r.alerts, 0);
    feed = { tools: good.tools.map(x => ({ ...x, price: 'From ' + x.price })) }; const w = await cron(355); assert.equal(w.index, '0 changes'); assert.equal(w.alerts, 0); assert.equal((await mailTo(S.email)).length, 1);
    feed = { tools: feed.tools.map(x => (x.slug === 'spacebase' ? { ...x, price: '' } : x)) }; assert.equal((await cron(356)).alerts, 1); const m = await mailTo(S.email); assert.equal(m.length, 2); assert.equal(m[0].subject, 'Spacebase: the listed price changed'); assert.ok(m[0].body.includes('now "not listed". It was "From $12/month"'));
  });
  await test('alerts: not about changes from before someone saved the tool or while alerts were off; failed sends wait a day', async () => {
    const E = await reader('newer@owner.test'); is(await E.put({ spacebase: tool() }), 200); exec(`UPDATE reader_tools SET added = ${T0 + 400 * DAY} WHERE user_id='${uid(E.email)}'`);
    is(await U.put({ spacebase: tool() }), 200); is(await U.call('PATCH', '/me', { alerts: false }), 200); const price = p => { feed = { tools: feed.tools.map(x => (x.slug === 'spacebase' ? { ...x, price: p } : x)) }; };
    price('$20'); const f = await fetch(`${t.base}/cdn-cgi/handler/scheduled?time=${Date.parse(day(360) + 'T15:00:00Z')}`); assert.equal(f.status, 200); assert.equal(one("SELECT COUNT(*) AS n FROM reader_events WHERE now='$20'").n, 1); assert.equal((await mailTo(S.email)).length, 2); assert.equal((await cron(360)).alerts, 0);
    is(await U.call('PATCH', '/me', { alerts: true }), 200); assert.equal((await cron(361)).alerts, 1); assert.equal((await mailTo(S.email)).length, 3); assert.equal((await mailTo(E.email)).length, 0); assert.equal((await mailTo(U.email)).length, 1);
    price('$30'); assert.equal((await cron(362)).alerts, 2); assert.equal((await mailTo(U.email)).length, 2);
  });
  await test('unsubscribe: opening the link does nothing, the button works, a changed link does not', async () => {
    const body = (await mailTo(S.email))[0].body, link = /Stop these emails: (\S+)/.exec(body)[1], u = new URL(link), prefs = async () => (await S.call('GET', '/me')).d.settings; assert.equal(u.origin, t.base); assert.equal(u.searchParams.get('k'), 'alerts');
    for (const m of ['GET', 'HEAD', 'GET']) { const r = await fetch(link, { method: m }); assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy'), /default-src 'none'/); if (m === 'GET') assert.match(await r.text(), /<form method="post"><button/); } assert.deepEqual(await prefs(), { reminders: true, alerts: true });
    const other = uid(U.email); for (const [k, v] of [['t', 'a'.repeat(64)], ['t', ''], ['k', 'reminders'], ['k', 'x'], ['u', other]]) { const x = new URL(link); x.searchParams.set(k, v); for (const method of ['GET', 'POST']) { const r = await fetch(x, { method }); assert.equal(r.status, 400, `${k} ${method}`); assert.ok(!(await r.text()).includes('<form')); } }
    assert.deepEqual(await prefs(), { reminders: true, alerts: true }); assert.deepEqual((await U.call('GET', '/me')).d.settings, { reminders: true, alerts: true }); assert.equal((await fetch(link, { method: 'DELETE' })).status, 405);
    const r = await fetch(link, { method: 'POST', body: new URLSearchParams(), headers: { Origin: 'null' } }); assert.equal(r.status, 200); assert.match(await r.text(), /will not get alerts about tools/); assert.deepEqual(await prefs(), { reminders: true, alerts: false });
    feed = { tools: feed.tools.map(x => (x.slug === 'spacebase' ? { ...x, price: '$99' } : x)) }; const was = (await mailTo(S.email)).length; await cron(365); assert.equal((await mailTo(S.email)).length, was); assert.ok((await mailTo(due.email)).every(m => /k=reminders/.test(m.body)));
  });

  /* ---- prices ---- */
  // Puts reports in directly: [email, monthly price, basis, year, age in days].
  let pn = 0; const seed = (slug, rows) => exec(rows.map(([e, p, b = 'total', y = new Date().getUTCFullYear(), age = 1]) => { const i = 'seed' + pn++; return `INSERT INTO users (id, email, created_at) VALUES ('${i}','${e}',1) ON CONFLICT(email) DO NOTHING; INSERT INTO price_reports (user_id, slug, year, monthly_usd, basis, at) SELECT id,'${slug}',${y},${p},'${b}',${Date.now() - age * DAY} FROM users WHERE email='${e}'`; }).join('; '));
  let P;
  await test('prices: checked against the directory, one per person per tool per year', async () => {
    P = await reader('payer@prices.test'); const y = new Date().getUTCFullYear(), ok = { slug: 'spacebase', monthly_usd: 100.129, basis: 'total', quantity: null, year: y, term_months: null };
    for (const x of [{ slug: 'no-such-tool' }, { slug: '../x' }, { slug: null }]) is(await P.call('POST', '/prices', { ...ok, ...x }), 404);
    for (const x of [{ monthly_usd: 0 }, { monthly_usd: -5 }, { monthly_usd: '100' }, { monthly_usd: 2e6 }, { monthly_usd: null }, { basis: 'per_sqft' }, { year: y + 1 }, { year: y - 4 }, { year: '2026' }, { quantity: 0 }, { quantity: 1.5 }, { quantity: 'x' }, { term_months: 500 }]) is(await P.call('POST', '/prices', { ...ok, ...x }), 400);
    assert.deepEqual((await P.call('GET', '/prices/spacebase')).d, { n: null, reason: 'contribute' }); is(await P.call('POST', '/prices', ok), 200); is(await P.call('POST', '/prices', { ...ok, monthly_usd: 120, quantity: 4, basis: 'per_user' }), 200); is(await P.call('POST', '/prices', { ...ok, year: y - 1 }), 200);
    const rows = t.sql(`SELECT year, monthly_usd, basis, quantity FROM price_reports WHERE user_id='${uid(P.email)}' ORDER BY year`); assert.deepEqual(rows, [{ year: y - 1, monthly_usd: 100.13, basis: 'total', quantity: null }, { year: y, monthly_usd: 120, basis: 'per_user', quantity: 4 }]); assert.deepEqual((await P.call('GET', '/prices/spacebase')).d, { n: null, reason: 'too_few' });
    is(await P.call('GET', '/prices/..%2fx'), 404); is(await new Reader().call('GET', '/prices/spacebase'), 401); is(await new Reader().call('POST', '/prices', ok), 401);
  });
  await test('prices: shown to people who gave one, from eight people at five companies, recent only, rounded', async () => {
    const get = async (s = 'iris', q = '') => (await P.call('GET', `/prices/${s}${q}`)).d, few = { n: null, reason: 'too_few' };
    seed('iris', [['a@one.test', 111], ['b@one.test', 222], ['c@one.test', 333], ['d@mail.one.test', 444], ['e@two.test', 555], ['f@three.test', 666], ['g@four.test', 777]]); assert.deepEqual(await get(), few, 'seven reports, four companies');
    seed('iris', [['same+1@gmail.com', 1], ['other@gmail.com', 2], ['third@outlook.com', 3]]); assert.deepEqual(await get(), few, 'free mail is never a company');
    seed('iris', [['h@five.test', 888]]); const r = await get(); assert.equal(r.n, 11); assert.equal(r.basis, 'total'); assert.deepEqual([r.p25, r.median, r.p75], [57, 330, 610]); assert.deepEqual(Object.keys(r).sort(), ['basis', 'median', 'n', 'p25', 'p75']);
    exec("DELETE FROM price_reports WHERE slug='iris' AND user_id IN (SELECT id FROM users WHERE email='g@four.test')"); assert.deepEqual(await get(), few, 'back to four companies');
    seed('tactic', [1, 2, 3, 4, 5, 6, 7].map(i => [`p${i}@c${i}.test`, i * 1234])); assert.deepEqual(await get('tactic'), few, 'seven reports are too few'); seed('tactic', [['p8@c8.test', 8 * 1234]]); const g = await get('tactic'); assert.equal(g.n, 8); assert.deepEqual([g.p25, g.median, g.p75], [3400, 5600, 7700]); assert.deepEqual(await get('tactic', '?basis=per_user'), few); assert.equal((await get('tactic', '?basis=total')).n, 8);
    const N = await reader('lurker@prices.test'); assert.deepEqual((await N.call('GET', '/prices/tactic')).d, { n: null, reason: 'contribute' });
    const y = new Date().getUTCFullYear(); exec(`UPDATE price_reports SET at = ${Date.now() - 37 * 31 * DAY} WHERE slug='tactic' AND user_id IN (SELECT id FROM users WHERE email='p8@c8.test')`); assert.deepEqual(await get('tactic'), few, 'filed over 36 months ago'); exec(`UPDATE price_reports SET at = ${Date.now()}, year = ${y - 4} WHERE slug='tactic' AND user_id IN (SELECT id FROM users WHERE email='p8@c8.test')`); assert.deepEqual(await get('tactic'), few, 'about a year too long ago');
    seed('tactic', [['p4@c4.test', 9, 'total', y - 1], ['p4@c4.test', 9, 'total', y - 2]]); assert.deepEqual(await get('tactic'), few, 'more years from one person are not more people');
    for (const [a, b] of [['a@x.co.uk', 'b@mail.x.co.uk'], ['A.B+c@Gmail.com', 'ab@googlemail.com'], ['x+1@outlook.com', 'x@outlook.com']]) assert.equal(sourceOf(a), sourceOf(b)); for (const [a, b] of [['a@x.co.uk', 'a@y.co.uk'], ['a.b@outlook.com', 'ab@outlook.com'], ['a@gmail.com', 'b@gmail.com']]) assert.notEqual(sourceOf(a), sourceOf(b));
  });
  await test('vendors see how many saved their listing, from five up, and never who', async () => {
    const V = new Client(t.base); await V.signIn('ann@spacebaseapp.com'); await V.call('POST', '/claims', { slug: 'spacebase' }); const saves = async () => (await V.call('GET', '/listings/spacebase/stats?weeks=4')).d; exec("DELETE FROM reader_tools WHERE slug='spacebase'");
    exec([1, 2, 3, 4].map(i => `INSERT INTO reader_tools (user_id, slug, status, added, updated) VALUES ('sv${i}','spacebase','using',1,1)`).join(';')); assert.equal((await saves()).saves, null); is(await P.put({ spacebase: tool({ note: 'private' }) }), 200); const s = await saves(); assert.equal(s.saves, 5); assert.ok(!/payer|sv1|private/.test(JSON.stringify(s))); assert.equal(s.weeks.length, 4);
    const page = (await V.call('GET', '/listings/spacebase')).d; assert.equal(page.stats.saves, 5); assert.ok(!/payer@/.test(JSON.stringify(page))); is(await P.put({}), 200); assert.equal((await saves()).saves, null);
  });

  /* ---- leaving ---- */
  const READER_TABLES = ['reader_prefs', 'reader_sessions', 'reader_workspaces', 'reader_tools', 'reader_sent', 'price_reports'], left = id => READER_TABLES.filter(x => one(`SELECT COUNT(*) AS n FROM ${x} WHERE user_id='${id}'`).n);
  await test('export: everything about this person and nobody else', async () => {
    is(await P.put({ iris: tool({ status: 'using', note: 'my note', renewal: '2031-05-05', noticeDays: 30 }) }), 200); exec(`INSERT INTO reader_sent (user_id, slug, renewal, notice_days, step, at) VALUES ('${uid(P.email)}','iris','2031-05-05',30,60,1)`); const r = await P.call('GET', '/me/export'); is(r, 200); const d = r.d;
    assert.equal(d.account.email, P.email); assert.deepEqual(d.settings, { reminders: true, alerts: true }); assert.equal(d.workspace.data.tools.iris.note, 'my note'); assert.equal(d.prices.length, 2); assert.ok(d.sign_ins.length >= 1); assert.equal(d.tools_followed.length, 1); assert.equal(d.reminders_sent.length, 1); assert.equal(d.last_emails.length, 1);
    const raw = JSON.stringify(d); assert.ok(!/one\.test|gmail|token|hash/.test(raw)); assert.ok(!raw.includes(P.token));
  });
  await test('delete: reader data goes; the person goes only when the vendor side is empty', async () => {
    const id = uid(P.email); is(await P.call('DELETE', '/me', null, { origin: 'https://evil.example' }), 403); is(await P.call('DELETE', '/me'), 200); assert.deepEqual(left(id), []); assert.equal(uid(P.email), undefined); is(await P.call('GET', '/me'), 401); is(await P.call('PUT', '/workspace', { baseVersion: 0, data: { v: 1 } }), 401);
    const V = new Client(t.base); await V.signIn('both@spacebaseapp.com'); await V.call('POST', '/claims', { slug: 'spacebase' }); const B = await reader('both@spacebaseapp.com'); is(await B.put({ iris: tool() }), 200); const bid = uid(B.email); is(await B.call('DELETE', '/me'), 200); assert.deepEqual(left(bid), []); assert.equal(uid(B.email), bid); is(await V.call('GET', '/me'), 200); is(await V.call('GET', '/listings/spacebase'), 200); is(await B.call('GET', '/me'), 401);
    is(await B.signIn(), 200); assert.deepEqual((await B.call('GET', '/workspace')).d, { version: 0, data: null }); is(await B.put({ iris: tool() }), 200); is(await V.call('DELETE', '/me'), 200); is(await V.call('GET', '/me'), 401); is(await B.call('GET', '/me'), 200); assert.equal(one(`SELECT COUNT(*) AS n FROM listing_access WHERE user_id='${bid}'`).n, 0); is(await B.call('DELETE', '/me'), 200); assert.equal(uid(B.email), undefined);
    const W = new Client(t.base); await W.signIn('onlysession@x.test'); const w = await reader('onlysession@x.test'), wid = uid(w.email); is(await w.call('DELETE', '/me'), 200); assert.equal(uid(w.email), undefined); is(await W.call('GET', '/me'), 401); assert.equal(one(`SELECT COUNT(*) AS n FROM sessions WHERE user_id='${wid}'`).n, 0);
    const N = new Client(t.base); await N.signIn('named@x.test'); await N.call('PATCH', '/me', { name: 'Nia', role: 'Ops' }); const nr = await reader('named@x.test'); is(await nr.call('DELETE', '/me'), 200); assert.equal((await N.call('GET', '/me')).d.user.name, 'Nia'); const A = await reader('admin@cresoftware.test'); is(await A.call('DELETE', '/me'), 200); assert.ok(uid('admin@cresoftware.test'));
  });
  await test('sessions: ten at most, oldest out; sign out one or all; they expire; the vendor side is untouched', async () => {
    const email = 'many@x.test', V = new Client(t.base); await V.signIn(email); const all = []; for (let i = 0; i < 12; i++) { if (i % 4 === 3) clear(); all.push(await reader(email)); }
    const st = await Promise.all(all.map(async x => (await x.call('GET', '/me')).status)); assert.deepEqual(st, [401, 401, ...Array(10).fill(200)]); assert.equal(one(`SELECT COUNT(*) AS n FROM reader_sessions WHERE user_id='${uid(email)}'`).n, 10);
    is(await all[2].call('POST', '/auth/sign-out'), 200); is(await all[2].call('GET', '/me'), 401); is(await all[3].call('GET', '/me'), 200); is(await new Reader().call('POST', '/auth/sign-out-everywhere'), 401); is(await all[3].call('POST', '/auth/sign-out-everywhere'), 200); for (const x of all) is(await x.call('GET', '/me'), 401); is(await V.call('GET', '/me'), 200);
    const E = await reader(email); is(await E.call('GET', '/me'), 200); exec(`UPDATE reader_sessions SET expires_at = ${Date.now() - 1} WHERE user_id='${uid(email)}'`); is(await E.call('GET', '/me'), 401);
    const A = new Client(t.base); await A.signIn('admin@cresoftware.test'); const X = await reader('toblock@x.test'); is(await A.call('POST', `/admin/users/${uid(X.email)}/block`, {}), 200); is(await X.call('GET', '/me'), 401); is(await A.call('POST', `/admin/users/${uid(X.email)}/unblock`, {}), 200); is(await X.call('GET', '/me'), 401, 'an old token does not come back');
  });
  await test('limits: codes share the vendor limit; guesses, saves and price reports are capped', async () => {
    const L = await reader('limits@x.test'), y = new Date().getUTCFullYear(), id = uid(L.email); const mix = []; for (let i = 0; i < 6; i++) mix.push((await (i % 2 ? new Client(t.base) : new Reader()).call('POST', '/auth/code', { email: 'mix@x.test' })).status); assert.equal(mix[5], 429, String(mix));
    const v = []; for (let i = 0; i < 42; i++) v.push((await new Reader().call('POST', '/auth/verify', { challenge: 'a'.repeat(64), code: '123456' })).status); assert.ok(v.includes(429)); assert.equal(v[0], 400);
    const p = []; for (let i = 0; i < 31; i++) p.push((await L.call('POST', '/prices', { slug: 'iris', monthly_usd: 5, basis: 'total', year: y })).status); assert.deepEqual([p[29], p[30]], [200, 429]);
    is(await L.put({}), 200); exec(`UPDATE rate_limits SET count = 240 WHERE key = 'r-save:${id}'`); const r = await L.put({}); is(r, 429); assert.equal(r.headers.get('access-control-allow-origin'), SITE);
  });
  await test('privacy page covers readers; the test hook needs a post; tidying runs once a day', async () => {
    const p = await (await fetch(t.base + '/privacy')).text(); assert.match(p, /<h2>Reader accounts<\/h2>/); assert.ok(!/[\u2013\u2014]/.test(p)); assert.equal((await fetch(t.base + '/dev/readers?at=2030-01-01T15:00:00Z')).status, 404);
    exec(`INSERT INTO reader_sent (user_id, slug, renewal, notice_days, step, at) VALUES ('gone','iris','2020-01-01',30,7,1)`); await cron(370, { hour: '14' }); assert.equal(one("SELECT COUNT(*) AS n FROM reader_sent WHERE user_id='gone'").n, 0); assert.equal(one('SELECT COUNT(*) AS n FROM reader_sessions').n, 0);
  });
} finally { if (bad) console.log(t.log.join('').split('\n').filter(l => /error|Error/.test(l)).slice(-8).join('\n')); t.stop(); web.close(); }
console.log(`\n${n} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
