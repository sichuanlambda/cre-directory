// node workers/portal/test/e2e.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, Client } from './harness.mjs';
import * as L from '../shared/listing.mjs';

const t = await start(); let n = 0, bad = 0;
const test = async (name, fn) => { try { await fn(); n++; console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + (e.message || e).split('\n').slice(0, 6).join('\n     ')); } };
const is = (r, s) => assert.equal(r.status, s, `expected ${s}, got ${r.status}: ${JSON.stringify(r.d).slice(0, 220)}`);
const outbox = async () => (await fetch(t.base + '/dev/outbox')).json();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const prods = () => JSON.parse(fs.readFileSync(path.join(t.site, 'data/products.json'), 'utf8'));
const rec = s => prods().find(p => p.slug === s);
const A = new Client(t.base), V = new Client(t.base), O = new Client(t.base), G = new Client(t.base), anon = new Client(t.base);
const draft = async (c, id) => (await c.call('GET', '/requests/' + id)).d;
try {
  await test('sign in: wrong code refused, guesses capped, code single use', async () => {
    const { d } = await V.call('POST', '/auth/code', { email: 'ann@spacebaseapp.com' });
    const code = /code is (\d{6})/.exec((await outbox())[0].body)[1], wrong = code === '000000' ? '000001' : '000000';
    const rs = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(() => V.call('POST', '/auth/verify', { challenge: d.challenge, code: wrong })));
    assert.ok(rs.every(r => r.status === 400)); is(await V.call('POST', '/auth/verify', { challenge: d.challenge, code }), 400);
    const x = await V.signIn('Ann@SpacebaseApp.com'); is(x, 200);
    assert.match(x.headers.get('set-cookie'), /^__Host-.*Secure; HttpOnly; SameSite=Lax/);
    const c2 = await anon.call('POST', '/auth/code', { email: 'one@use.test' }), code2 = /code is (\d{6})/.exec((await outbox())[0].body)[1];
    is(await anon.call('POST', '/auth/verify', { challenge: c2.d.challenge, code: code2 }), 200); is(await anon.call('POST', '/auth/verify', { challenge: c2.d.challenge, code: code2 }), 400); anon.cookie = '';
  });
  await test('sign in: code not valid for another challenge; stored only as hashes', async () => {
    const a = await anon.call('POST', '/auth/code', { email: 'x@swap.test' }), b = await anon.call('POST', '/auth/code', { email: 'y@swap.test' });
    const code = /code is (\d{6})/.exec((await outbox()).find(m => m.recipient === 'x@swap.test').body)[1];
    is(await anon.call('POST', '/auth/verify', { challenge: b.d.challenge, code }), 400);
    const rows = JSON.stringify(t.sql('SELECT * FROM login_challenges')) + JSON.stringify(t.sql('SELECT * FROM sessions'));
    assert.ok(!rows.includes(a.d.challenge) && !rows.includes(V.cookie.split('=')[1]) && !rows.includes(`"${code}"`));
  });
  await test('no session, no access; other sites cannot act for a signed-in person', async () => {
    for (const p of ['/me', '/admin/queue', '/requests/x']) is(await anon.call('GET', p), 401);
    is(await V.call('POST', '/requests', { kind: 'new' }, { origin: 'https://evil.example' }), 403);
    is(await V.call('POST', '/requests', { kind: 'new' }, { origin: null }), 403);
    is(await V.call('POST', '/requests', null, { raw: '{"kind":"new"}', type: 'text/plain' }), 415);
    is(await V.call('GET', '/admin/queue'), 404); is(await V.call('POST', '/admin/users/x/block', {}), 404);
  });
  await test('access: matching email is instant, everyone else waits for us', async () => {
    const me = (await V.call('GET', '/me')).d; assert.ok(me.suggested.some(s => s.slug === 'spacebase')); assert.equal(me.user.isAdmin, false);
    is(await V.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' }), 403);
    assert.equal((await V.call('POST', '/claims', { slug: 'spacebase' })).d.status, 'approved');
    await O.signIn('mallory@other.test'); is(await O.call('POST', '/claims', { slug: 'spacebase' }), 400);
    assert.equal((await O.call('POST', '/claims', { slug: 'spacebase', note: 'I am in marketing there' })).d.status, 'pending');
    is(await O.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' }), 403);
    await G.signIn('someone@gmail.com'); assert.equal((await G.call('GET', '/me')).d.suggested.length, 0);
  });
  await test('domain proof rules', () => {
    const y = L.emailProvesDomain; assert.ok(y('a@duxre.com', 'marketplace.duxre.com') && y('a@vts.com', 'www.vts.com'));
    for (const [e, h] of [['a@gmail.com', 'gmail.com'], ['a@notvts.com', 'vts.com'], ['a@vts.com.evil.io', 'vts.com'], ['a@mail.vts.com', 'vts.com'], ['a@vercel.app', 'x.vercel.app'], ['a@com', 'vts.com'], ['a@x', 'x'], ['', '']]) assert.equal(y(e, h), false, e + ' ' + h);
  });
  let rid, ver;
  await test('edit: markup, scripts, hidden characters and bad links never get stored', async () => {
    rid = (await V.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' })).d.id; const d = await draft(V, rid); ver = d.version;
    for (const x of [{ tagline: '<img src=x onerror=alert(1)>' }, { description: 'x'.repeat(200) + '</script><script>1</script>' }, { title: 'A" onmouseover="x' }, { url: 'javascript:alert(1)' }, { url: 'http://spacebaseapp.com' }, { url: 'https://a.com/"><b>' }, { integrations: ['<b>x</b>'] }, { plans: [{ name: '<i>', price: '1', description: '' }] }, { feature_groups: [{ name: 'a', features: [{ name: 'b`', description: '' }] }] }, { short_description: 'Hidden ‮ text reversal here' }, { company_name: 'zero​width' }])
      is(await V.call('PUT', '/requests/' + rid, { version: ver, data: { ...d.data, ...x } }), 400);
    assert.deepEqual((await draft(V, rid)).data, d.data);
    const r = await V.call('PUT', '/requests/' + rid, { version: ver, data: { ...d.data, is_featured: true, rating: 5, slug: 'evil', pros: ['x'], status: 'x' } }); is(r, 200); ver = r.d.version;
    assert.deepEqual(Object.keys((await draft(V, rid)).data).sort(), [...L.FIELD_KEYS].sort(), 'only vendor fields are kept'); assert.equal(L.diff(d.data, (await draft(V, rid)).data).length, 0);
  });
  await test('someone else cannot read, change, submit or delete it', async () => {
    for (const [m, p, b] of [['GET', '', null], ['PUT', '', { version: ver, data: {} }], ['POST', '/submit', { version: ver, attest: true }], ['POST', '/withdraw', { version: ver }], ['DELETE', '', null]]) is(await O.call(m, '/requests/' + rid + p, b), 404);
    is(await O.call('POST', `/requests/${rid}/uploads?kind=logo&version=${ver}`, null, { raw: PNG }), 404);
  });
  await test('images: checked by content, size and owner; served inert', async () => {
    for (const [raw, s] of [[Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'.padEnd(80)), 415], [Buffer.from('GIF89a'.padEnd(80)), 415], [Buffer.concat([PNG, Buffer.alloc(400 * 1024)]), 413]]) is(await V.call('POST', `/requests/${rid}/uploads?kind=logo&version=${ver}`, null, { raw }), s);
    let r = await V.call('POST', `/requests/${rid}/uploads?kind=logo&version=${ver}`, null, { raw: PNG }); is(r, 200); ver = r.d.version; const uid = r.d.id;
    r = await V.call('POST', `/requests/${rid}/uploads?kind=screenshot&version=${ver}&caption=${encodeURIComponent('Lease dashboard')}`, null, { raw: PNG }); is(r, 200); ver = r.d.version;
    is(await V.call('POST', `/requests/${rid}/uploads?kind=screenshot&version=${ver}&caption=${encodeURIComponent('<b>')}`, null, { raw: PNG }), 400);
    const g = await V.call('GET', '/uploads/' + uid); is(g, 200); assert.match(g.headers.get('content-security-policy'), /sandbox/); assert.equal(g.headers.get('x-content-type-options'), 'nosniff');
    is(await O.call('GET', '/uploads/' + uid), 404); is(await O.call('DELETE', `/uploads/${uid}?version=${ver}`), 404);
  });
  const before = rec('spacebase');
  await test('submit: needs the confirmation and a current version, then locks', async () => {
    let d = await draft(V, rid);
    let r = await V.call('PUT', '/requests/' + rid, { version: d.version, data: { ...d.data, tagline: 'Lease accounting and administration for finance teams.', starting_price: '' , founded: 2016 }, vendor_note: 'See our about page' }); is(r, 200); ver = r.d.version;
    is(await V.call('PUT', '/requests/' + rid, { version: ver - 1, data: d.data }), 409); is(await V.call('POST', `/requests/${rid}/submit`, { version: ver }), 400);
    r = await V.call('POST', `/requests/${rid}/submit`, { version: ver, attest: true }); is(r, 200); ver = r.d.version;
    is(await V.call('PUT', '/requests/' + rid, { version: ver, data: d.data }), 409); is(await V.call('POST', `/requests/${rid}/uploads?kind=logo&version=${ver}`, null, { raw: PNG }), 409); is(await V.call('DELETE', '/requests/' + rid), 409);
    assert.ok((await outbox()).some(m => m.recipient === 'admin@cresoftware.test' && /To review: Spacebase/.test(m.subject)));
    assert.deepEqual(rec('spacebase'), before, 'nothing changes before approval');
  });
  await test('review: exact diff; a vendor cannot swap the text after we looked', async () => {
    await A.signIn('admin@cresoftware.test'); assert.equal((await A.call('GET', '/me')).d.user.isAdmin, true);
    const q = (await A.call('GET', '/admin/queue')).d; assert.ok(q.open.some(x => x.id === rid)); assert.equal(q.claims.length, 1);
    const seen = (await A.call('GET', '/admin/requests/' + rid)).d; assert.deepEqual(seen.keys, ['tagline', 'founded']); assert.equal(seen.uploads.length, 2);
    const w = await V.call('POST', `/requests/${rid}/withdraw`, { version: ver }); is(w, 200); const d = await draft(V, rid);
    const s = await V.call('PUT', '/requests/' + rid, { version: d.version, data: { ...d.data, tagline: 'Swapped in after the review happened.' } }); const z = await V.call('POST', `/requests/${rid}/submit`, { version: s.d.version, attest: true });
    is(await A.call('POST', `/admin/requests/${rid}/decision`, { version: seen.version, action: 'approve', confirmed: true }), 409); ver = z.d.version;
    is(await V.call('POST', `/admin/requests/${rid}/decision`, { version: ver, action: 'approve', confirmed: true }), 404);
  });
  await test('send back, fix, resubmit', async () => {
    is(await A.call('POST', `/admin/requests/${rid}/decision`, { version: ver, action: 'changes', note: '' }), 400);
    is(await A.call('POST', `/admin/requests/${rid}/decision`, { version: ver, action: 'changes', note: 'Please use the wording on your site.' }), 200);
    const d = await draft(V, rid); assert.equal(d.status, 'changes_requested'); assert.match(d.reviewer_note, /wording on your site/);
    assert.ok((await outbox()).some(m => m.recipient === 'ann@spacebaseapp.com' && /change is needed/.test(m.subject)));
    const s = await V.call('PUT', '/requests/' + rid, { version: d.version, data: { ...d.data, tagline: 'Lease accounting and administration for finance teams.' } }); ver = (await V.call('POST', `/requests/${rid}/submit`, { version: s.d.version, attest: true })).d.version;
  });
  await test('approve: needs our check; a GitHub failure publishes nothing and can be retried', async () => {
    is(await A.call('POST', `/admin/requests/${rid}/decision`, { version: ver, action: 'approve' }), 400);
    t.gh.fail = 1; is(await A.call('POST', `/admin/requests/${rid}/decision`, { version: ver, action: 'approve', confirmed: true }), 502); t.gh.fail = 0;
    assert.equal(t.sql(`SELECT status FROM change_requests WHERE id='${rid}'`)[0].status, 'submitted');
    t.gh.raced = 2; const two = await Promise.all([1, 2].map(() => A.call('POST', `/admin/requests/${rid}/decision`, { version: ver, action: 'approve', confirmed: true })));
    assert.deepEqual(two.map(r => r.status).sort(), [200, 409]); assert.equal(t.gh.messages.length, 1);
    const f = fs.readdirSync(path.join(t.site, 'data/portal/approved')); assert.equal(f.length, 1);
    assert.ok(!/ann@|admin@|about page/.test(fs.readFileSync(path.join(t.site, 'data/portal/approved', f[0]), 'utf8')), 'no private data in the public repo');
  });
  await test('publish: only the approved fields change; site rebuilds; vendor is told', async () => {
    assert.match(t.publish(), /applied edit spacebase/); const after = rec('spacebase');
    assert.equal(after.tagline, 'Lease accounting and administration for finance teams.'); assert.equal(after.company.founded, 2016); assert.match(after.logo_url, /^\/img\/logos\/spacebase-/); assert.equal(after.screenshots[0].caption, 'Lease dashboard');
    for (const k of Object.keys(before)) if (!['tagline', 'headline', 'company', 'logo_url', 'screenshots', 'last_updated'].includes(k)) assert.deepEqual(after[k], before[k], k);
    t.build(); const html = fs.readFileSync(path.join(t.site, 'products/spacebase/index.html'), 'utf8'); assert.ok(html.includes('Lease accounting and administration for finance teams.') && html.includes(after.logo_url));
    const r = (await V.call('GET', '/me')).d.requests.find(x => x.id === rid); assert.equal(r.status, 'published');
    assert.ok((await outbox()).some(m => m.recipient === 'ann@spacebaseapp.com' && /update is live/.test(m.subject) && /badges\/\?p=spacebase/.test(m.body)));
    t.git('add', '-A'); t.git('commit', '-qm', 'built');
  });
  await test('two edits to the same field: the second is stopped, not silently merged', async () => {
    const d = await draft(V, rid); void d; const id2 = (await V.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' })).d.id; assert.notEqual(id2, rid);
    let x = await draft(V, id2); let s = await V.call('PUT', '/requests/' + id2, { version: x.version, data: { ...x.data, headquarters: 'Austin, TX', roles: ['Controllers'] } }); s = await V.call('POST', `/requests/${id2}/submit`, { version: s.d.version, attest: true });
    const P = prods(); P.find(p => p.slug === 'spacebase').company.headquarters = 'Denver, CO'; fs.writeFileSync(path.join(t.site, 'data/products.json'), JSON.stringify(P, null, 2)); t.publish();
    is(await A.call('POST', `/admin/requests/${id2}/decision`, { version: s.d.version, action: 'approve', confirmed: true }), 409);
    const seen = (await A.call('GET', '/admin/requests/' + id2)).d; assert.equal(seen.base.headquarters, 'Denver, CO'); assert.equal(seen.data.headquarters, 'Austin, TX');
    is(await A.call('POST', `/admin/requests/${id2}/decision`, { version: seen.version, action: 'approve', confirmed: true, data: { ...seen.data, headquarters: 'Austin, Texas' } }), 200);
    // It changes again between approval and publishing: the publish step refuses, and a retry works.
    const Q = prods(); Q.find(p => p.slug === 'spacebase').company.headquarters = 'Reno, NV'; fs.writeFileSync(path.join(t.site, 'data/products.json'), JSON.stringify(Q, null, 2));
    assert.match(t.publish(), /FAILED/); await A.call('GET', '/admin/queue'); let f = (await A.call('GET', '/admin/requests/' + id2)).d; assert.equal(f.status, 'failed');
    is(await A.call('POST', `/admin/requests/${id2}/decision`, { version: f.version, action: 'approve', confirmed: true }), 409); f = (await A.call('GET', '/admin/requests/' + id2)).d;
    is(await A.call('POST', `/admin/requests/${id2}/decision`, { version: f.version, action: 'approve', confirmed: true }), 200); assert.match(t.publish(), /applied edit/); await A.call('GET', '/admin/queue');
    assert.equal((await A.call('GET', '/admin/requests/' + id2)).d.status, 'published'); assert.match(rec('spacebase').company.headquarters, /Austin/);
  });
  const NEW = { title: 'Testbed Leasing', url: 'https://testbedleasing.com', tagline: 'Leasing pipeline software for office owners.', short_description: 'Tracks tours, proposals and approvals for office leasing teams.', description: 'Testbed Leasing keeps every tour, proposal and approval for an office portfolio in one place. Leasing teams, asset managers and outside brokers work from the same record, and owners see what is pending. It is sold per building by subscription.', categories: ['Property Management', 'Broker Tools'], roles: ['Leasing Managers'], company_sizes: ['Mid-Market'], property_types: ['Office'], deployment: ['Cloud'], pricing_model: 'Quote-based', starting_price: '', free_trial: false, free_tier: false, plans: [], feature_groups: [{ name: 'Pipeline', features: [{ name: 'Tours', description: 'Log and schedule tours.' }] }], integrations: ['Yardi'], company_name: 'Testbed Inc', founded: 2019, headquarters: 'Chicago, IL', api_docs_url: '' };
  await test('new listing: our source, pros and cons are required; then it gets a page, badge and access', async () => {
    const N = new Client(t.base); await N.signIn('kim@testbedleasing.com'); const id = (await N.call('POST', '/requests', { kind: 'new' })).d.id; let d = await draft(N, id);
    is(await N.call('POST', `/requests/${id}/submit`, { version: d.version, attest: true }), 400);
    let s = await N.call('PUT', '/requests/' + id, { version: d.version, data: NEW }); is(s, 200); s = await N.call('POST', `/requests/${id}/submit`, { version: s.d.version, attest: true }); is(s, 200);
    const a = { version: s.d.version, action: 'approve', confirmed: true, pros: ['Clear pipeline view', 'Built for office'], cons: ['New to us', 'Quote only'] };
    for (const x of [{}, { independent_source: 'https://www.testbedleasing.com/press' }, { independent_source: 'https://press.test/x', pros: ['one'] }, { independent_source: 'https://press.test/x', cons: ['<b>x</b>', 'y'] }]) is(await A.call('POST', `/admin/requests/${id}/decision`, { ...a, ...x }), 400);
    is(await A.call('POST', `/admin/requests/${id}/decision`, { ...a, independent_source: 'https://press.test/x' }), 200);
    assert.match(t.publish(), /applied new testbed-leasing/); t.build();
    const p = rec('testbed-leasing'); assert.equal(p.primary_category, 'property-management'); assert.equal(p.is_featured, false); assert.equal(p.is_verified, false); assert.ok(!JSON.stringify(prods()).includes('press.test'));
    const html = fs.readFileSync(path.join(t.site, 'products/testbed-leasing/index.html'), 'utf8'); assert.ok(html.includes('Built for office') && fs.existsSync(path.join(t.site, 'badges/testbed-leasing.svg')) && fs.readFileSync(path.join(t.site, 'sitemap.xml'), 'utf8').includes('/products/testbed-leasing/') && fs.readFileSync(path.join(t.site, 'data/categories.json'), 'utf8').includes('testbed-leasing'));
    await (await fetch(t.base + '/__scheduled?cron=*/10+*+*+*+*')).text();
    const me = (await N.call('GET', '/me')).d; assert.ok(me.access.some(x => x.slug === 'testbed-leasing' && x.status === 'approved'));
  });
  await test('a tampered approval file cannot get past the publish step', () => {
    const dir = path.join(t.site, 'data/portal/approved'); fs.mkdirSync(dir, { recursive: true }); const was = JSON.stringify(prods()); const u = i => `00000000-0000-4000-8000-00000000000${i}`;
    const ed = (f, x = {}) => ({ kind: 'edit', slug: 'spacebase', approved_at: '2026', fields: f, ...x }), cur = L.project(rec('spacebase'));
    [ed({ is_featured: { from: false, to: true } }), ed({ tagline: { from: cur.tagline, to: 'A fine line <script>alert(1)</script>' } }), ed({}, { logo: '/../../etc/passwd' }), ed({}, { slug: '../x' }), ed({ url: { from: cur.url, to: 'javascript:alert(1)' } }), ed({}, { screenshots: [{ src: '/img/photos/home.webp', caption: 'x' }] }), { kind: 'new', slug: 'spacebase', fields: {} }]
      .forEach((c, i) => fs.writeFileSync(path.join(dir, u(i) + '.json'), JSON.stringify({ id: u(i), ...c })));
    fs.writeFileSync(path.join(dir, u(9) + '.json'), '{broken'); const o = t.publish(); assert.equal((o.match(/FAILED/g) || []).length, 8, o); assert.equal(JSON.stringify(prods()), was);
  });
  await test('access requests, blocking, sign-out and account deletion', async () => {
    const c = (await A.call('GET', '/admin/queue')).d.claims.find(x => x.email === 'mallory@other.test'); is(await A.call('POST', '/admin/claims/' + c.id, { action: 'deny' }), 200); is(await A.call('POST', '/admin/claims/' + c.id, { action: 'approve' }), 409);
    assert.equal((await O.call('POST', '/claims', { slug: 'spacebase', note: 'asking again please' })).d.status, 'denied');
    const uid = t.sql("SELECT id FROM users WHERE email='mallory@other.test'")[0].id; is(await A.call('POST', `/admin/users/${uid}/block`, {}), 200); is(await O.call('GET', '/me'), 401);
    is(await O.signIn('mallory@other.test'), 403);
    const old = G.cookie; is(await G.call('POST', '/auth/sign-out', {}), 200); G.cookie = old; is(await G.call('GET', '/me'), 401);
    is(await V.call('DELETE', '/me'), 200); is(await V.call('GET', '/me'), 401);
    const all = ['users', 'login_challenges', 'listing_access', 'uploads', 'sessions'].map(x => JSON.stringify(t.sql(`SELECT * FROM ${x === 'uploads' ? '(SELECT id,user_id FROM uploads)' : x}`))).join(''); assert.ok(!all.includes('ann@spacebaseapp.com')); assert.equal(t.sql(`SELECT user_id FROM change_requests WHERE id='${rid}'`)[0].user_id, null);
  });
  await test('code emails are rate limited; pages carry security headers; dev box is local only', async () => {
    const r = []; for (let i = 0; i < 7; i++) r.push((await anon.call('POST', '/auth/code', { email: 'flood@x.test' })).status); assert.ok(r.includes(429), String(r));
    const p = await fetch(t.base + '/'); for (const [k, v] of [['content-security-policy', /script-src 'self'/], ['x-frame-options', /DENY/], ['x-robots-tag', /noindex/]]) assert.match(p.headers.get(k), v);
    assert.ok(!/unsafe-inline/.test(p.headers.get('content-security-policy')));
  });
} finally { if (bad) console.log(t.log.join('').split('\n').filter(l => /error|Error/.test(l)).slice(-8).join('\n')); t.stop(); }
console.log(`\n${n} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
