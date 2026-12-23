// node workers/portal/test/e2e.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, Client } from './harness.mjs';
import * as L from '../shared/listing.mjs';

const t = await start(); let n = 0, bad = 0;
// The tests sign many people in from one address, so clear that one counter between groups.
const test = async (name, fn) => { try { t.d1('execute', 'cre-submissions', '--command', "DELETE FROM rate_limits WHERE key LIKE 'code-ip:%' OR key LIKE 'verify-ip:%'"); await fn(); n++; console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + (e.message || e).split('\n').slice(0, 6).join('\n     ')); } };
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
  await test('submit: needs the confirmation and a current version; nothing changes before approval', async () => {
    let d = await draft(V, rid);
    let r = await V.call('PUT', '/requests/' + rid, { version: d.version, data: { ...d.data, tagline: 'Lease accounting and administration for finance teams.', starting_price: '' , founded: 2016 }, vendor_note: 'See our about page' }); is(r, 200); ver = r.d.version;
    is(await V.call('PUT', '/requests/' + rid, { version: ver - 1, data: d.data }), 409); is(await V.call('POST', `/requests/${rid}/submit`, { version: ver }), 400);
    r = await V.call('POST', `/requests/${rid}/submit`, { version: ver, attest: true }); is(r, 200); ver = r.d.version;
    is(await V.call('DELETE', '/requests/' + rid), 409); assert.ok((await outbox()).some(m => m.recipient === 'ann@spacebaseapp.com' && /We have your changes/.test(m.subject) && /stays as it is until we approve/.test(m.body)));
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
    const all = ['users', 'login_challenges', 'listing_access', 'uploads', 'sessions', 'messages', 'editorial_requests', 'invites'].map(x => JSON.stringify(t.sql(`SELECT * FROM ${x === 'uploads' ? '(SELECT id,user_id FROM uploads)' : x}`))).join(''); assert.ok(!all.includes('ann@spacebaseapp.com')); assert.equal(t.sql(`SELECT user_id FROM change_requests WHERE id='${rid}'`)[0].user_id, null);
  });
  const W = new Client(t.base);
  await test('partial approval: only ticked fields and images go live; the vendor is told', async () => {
    await W.signIn('lee@spacebaseapp.com'); await W.call('POST', '/claims', { slug: 'spacebase' }); const id = (await W.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' })).d.id; let d = await draft(W, id);
    let u = await W.call('POST', `/requests/${id}/uploads?kind=logo&version=${d.version}`, null, { raw: PNG }); const logoId = u.d.id;
    let s = await W.call('PUT', '/requests/' + id, { version: u.d.version, data: { ...d.data, short_description: 'Lease accounting software that the reviewer accepts.', company_name: 'Not This Inc' } }); assert.deepEqual(s.d.changed, ['short_description', 'company_name']); assert.ok(s.d.complete.score > 0);
    s = await W.call('POST', `/requests/${id}/submit`, { version: s.d.version, attest: true }); const was = rec('spacebase');
    const r = await A.call('POST', `/admin/requests/${id}/decision`, { version: s.d.version, action: 'approve', confirmed: true, accept: ['short_description'], images: [], note: 'We keep the legal name as filed.' }); is(r, 200); assert.deepEqual(r.d.declined, ['Company legal or trading name', 'Some images']);
    assert.match(t.publish(), /applied edit spacebase \(1 fields\)/); const p = rec('spacebase'); assert.match(p.short_description, /reviewer accepts/); assert.equal(p.company.name, was.company.name); assert.equal(p.logo_url, was.logo_url);
    assert.ok((await outbox()).some(m => m.recipient === 'lee@spacebaseapp.com' && /approved in part/.test(m.subject) && /Company legal or trading name/.test(m.body) && /as filed/.test(m.body)));
    await W.call('GET', '/me'); assert.deepEqual((await draft(W, id)).declined, ['Company legal or trading name', 'Some images']); is(await W.call('GET', '/uploads/' + logoId), 200);
    const id2 = (await W.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' })).d.id; d = await draft(W, id2); s = await W.call('PUT', '/requests/' + id2, { version: d.version, data: { ...d.data, headquarters: 'Boise, ID' } }); s = await W.call('POST', `/requests/${id2}/submit`, { version: s.d.version, attest: true });
    is(await A.call('POST', `/admin/requests/${id2}/decision`, { version: s.d.version, action: 'approve', confirmed: true, accept: [] }), 400); is(await A.call('POST', `/admin/requests/${id2}/decision`, { version: s.d.version, action: 'reject', note: 'Not this time, thanks.' }), 200);
  });
  await test('messages: both sides, only on their own submission; internal notes stay internal', async () => {
    const id = (await W.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' })).d.id; let d = await draft(W, id); is(await W.call('POST', `/requests/${id}/messages`, { body: 'hello there' }), 400);
    let s = await W.call('PUT', '/requests/' + id, { version: d.version, data: { ...d.data, headquarters: 'Boise, ID' } }); s = await W.call('POST', `/requests/${id}/submit`, { version: s.d.version, attest: true });
    is(await W.call('POST', `/requests/${id}/messages`, { body: 'Our filing is here: https://example.test <b>' }), 200); is(await A.call('POST', `/admin/requests/${id}/messages`, { body: 'Thanks, checking.' }), 200);
    const X = new Client(t.base); await X.signIn('x@stranger.test'); is(await X.call('POST', `/requests/${id}/messages`, { body: 'let me in' }), 404); is(await X.call('POST', `/admin/requests/${id}/messages`, { body: 'x y z' }), 404);
    is(await A.call('PUT', `/admin/requests/${id}/note`, { internal_note: 'SECRET-NOTE check WHOIS' }), 200); const seen = JSON.stringify(await draft(W, id)); assert.ok(seen.includes('Thanks, checking.') && !seen.includes('SECRET-NOTE') && !seen.includes('admin@'));
    assert.ok((await outbox()).some(m => m.recipient === 'lee@spacebaseapp.com' && /A question about/.test(m.subject))); assert.equal((await A.call('GET', '/admin/requests/' + id)).d.messages.length, 2);
    const dump = JSON.stringify((await W.call('GET', '/me/export')).d); assert.ok(dump.includes('Our filing') && !dump.includes('SECRET-NOTE')); is(await W.call('POST', `/requests/${id}/withdraw`, { version: s.d.version }), 200);
  });
  await test('team: invitations follow the same proof rules; outsiders see nothing', async () => {
    const X = new Client(t.base); await X.signIn('y@stranger.test'); is(await X.call('GET', '/listings/spacebase'), 403); is(await X.call('POST', '/listings/spacebase/invites', { email: 'a@b.test' }), 403); is(await X.call('POST', '/listings/spacebase/requests', { topic: 'Correct a pro or con', body: 'x'.repeat(40) }), 403);
    is(await W.call('POST', '/listings/spacebase/invites', { email: 'not-an-email' }), 400); is(await W.call('POST', '/listings/spacebase/invites', { email: 'new@spacebaseapp.com' }), 200); is(await W.call('POST', '/listings/spacebase/invites', { email: 'agency@partner.test' }), 200);
    const N = new Client(t.base), P = new Client(t.base); await N.signIn('new@spacebaseapp.com'); await P.signIn('agency@partner.test');
    assert.equal((await N.call('GET', '/me')).d.access[0].status, 'approved'); assert.equal((await P.call('GET', '/me')).d.access[0].status, 'pending'); is(await P.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' }), 403);
    const l = (await N.call('GET', '/listings/spacebase')).d; assert.deepEqual(l.team.map(x => x.email).sort(), ['lee@spacebaseapp.com', 'new@spacebaseapp.com']); assert.ok(l.complete.score > 0 && l.pros.length);
    is(await N.call('DELETE', '/listings/spacebase/access'), 200); is(await N.call('GET', '/listings/spacebase'), 403);
    let last; for (let i = 0; i < 12; i++) last = await W.call('POST', '/listings/spacebase/invites', { email: `p${i}@many.test` }); is(last, 429);
  });
  await test('editorial requests: asked, answered once, vendor is told', async () => {
    is(await W.call('POST', '/listings/spacebase/requests', { topic: 'Free money', body: 'x'.repeat(40) }), 400); is(await W.call('POST', '/listings/spacebase/requests', { topic: 'Correct a pro or con', body: 'short' }), 400);
    is(await W.call('POST', '/listings/spacebase/requests', { topic: 'Correct a pro or con', body: 'The con about ERP is out of date, see our docs page.' }), 200);
    const a = (await A.call('GET', '/admin/queue')).d.asks[0]; is(await W.call('POST', '/admin/asks/' + a.id, { action: 'done', reply: 'self serve' }), 404); is(await A.call('POST', '/admin/asks/' + a.id, { action: 'done', reply: '' }), 400);
    is(await A.call('POST', '/admin/asks/' + a.id, { action: 'done', reply: 'Updated, thank you.' }), 200); is(await A.call('POST', '/admin/asks/' + a.id, { action: 'done', reply: 'Updated, thank you.' }), 409);
    assert.equal((await W.call('GET', '/listings/spacebase')).d.asks[0].reply, 'Updated, thank you.'); assert.ok((await outbox()).some(m => m.recipient === 'lee@spacebaseapp.com' && /About your request/.test(m.subject)));
  });
  await test('old form: seen by reviewers, continued only by its sender, repo queue kept in step', async () => {
    for (const [i, n, w, e] of [['2026-12-01-old-one', 'Old One', 'https://oldone.test', 'pat@oldone.test'], ['2026-12-01-junk', 'Junk', 'https://junk.test', 'j@junk.test'], ['2026-12-01-sb', 'Spacebase', 'https://spacebaseapp.com', 'z@spacebaseapp.com']]) {
      t.d1('execute', 'cre-submissions', '--command', `INSERT INTO submissions (id, tool_name, website, email, category, description, pricing, notes, submitted_at) VALUES ('${i}','${n}','${w}','${e}','Property Management, Nonsense','A tool that does a useful thing.','From 5','n','2026-12-01T00:00:00Z')`);
      fs.writeFileSync(path.join(t.site, `data/submissions/pending/${i}.json`), '{}'); }
    t.git('add', '-A'); t.git('commit', '-qm', 'old');
    is(await W.call('GET', '/admin/legacy'), 404); const l = (await A.call('GET', '/admin/legacy')).d; assert.equal(l.length, 3); assert.equal(l.find(x => x.tool_name === 'Spacebase').listed.slug, 'spacebase'); assert.equal((await A.call('GET', '/admin/queue')).d.old, 3);
    is(await W.call('POST', '/requests', { kind: 'new', from: '2026-12-01-old-one' }), 404);
    is(await A.call('POST', '/admin/legacy/2026-12-01-old-one', { action: 'invite' }), 200); assert.ok((await outbox()).some(m => m.recipient === 'pat@oldone.test' && /\?draft=2026-12-01-old-one/.test(m.body)));
    const P = new Client(t.base); await P.signIn('pat@oldone.test'); const id = (await P.call('POST', '/requests', { kind: 'new', from: '2026-12-01-old-one' })).d.id; const d = await draft(P, id); assert.equal(d.data.title, 'Old One'); assert.deepEqual(d.data.categories, ['Property Management']); assert.equal((await P.call('POST', '/requests', { kind: 'new', from: '2026-12-01-old-one' })).d.id, id);
    is(await A.call('POST', '/admin/legacy/2026-12-01-junk', { action: 'reject', reason: '' }), 400); is(await A.call('POST', '/admin/legacy/2026-12-01-junk', { action: 'reject', reason: 'Not real estate software.' }), 200); is(await A.call('POST', '/admin/legacy/2026-12-01-junk', { action: 'reject', reason: 'Not real estate software.' }), 409);
    assert.ok(!fs.existsSync(path.join(t.site, 'data/submissions/pending/2026-12-01-junk.json'))); const f = fs.readFileSync(path.join(t.site, 'data/submissions/rejected/2026-12-01-junk.json'), 'utf8'); assert.ok(f.includes('Not real estate') && !f.includes('j@junk.test'));
    is(await A.call('POST', '/admin/legacy/2026-12-01-sb', { action: 'done', slug: 'nope-nope' }), 400); is(await A.call('POST', '/admin/legacy/2026-12-01-sb', { action: 'done', slug: 'spacebase' }), 200); assert.ok(fs.existsSync(path.join(t.site, 'data/submissions/processed/2026-12-01-sb.json')));
  });
  await test('people, removing access, activity and health are reviewer-only and work', async () => {
    for (const p of ['people', 'activity', 'health', 'legacy']) is(await W.call('GET', '/admin/' + p), 404);
    const id = (await W.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' })).d.id; let d = await draft(W, id), s = await W.call('PUT', '/requests/' + id, { version: d.version, data: { ...d.data, headquarters: 'Fargo, ND' } }); s = await W.call('POST', `/requests/${id}/submit`, { version: s.d.version, attest: true });
    const u = (await A.call('GET', '/admin/people?q=lee@')).d[0]; is(await A.call('POST', `/admin/access/${u.access.find(a => a.slug === 'spacebase').id}/revoke`, {}), 200);
    is(await A.call('POST', `/admin/requests/${id}/decision`, { version: s.d.version, action: 'approve', confirmed: true }), 404); d = await draft(W, id); is(await W.call('POST', `/requests/${id}/submit`, { version: d.version, attest: true }), 403); assert.equal((await W.call('POST', '/claims', { slug: 'spacebase' })).d.status, 'denied');
    const act = (await A.call('GET', '/admin/activity')).d; assert.ok(act.some(e => e.action === 'revoke') && !act.some(e => e.action === 'sign_in')); const h = (await A.call('GET', '/admin/health')).d; assert.ok(h.every(x => x.ok), JSON.stringify(h));
    const m = (await A.call('GET', '/admin/people?q=mallory')).d[0]; is(await A.call('POST', `/admin/users/${m.id}/unblock`, {}), 200); is(await new Client(t.base).signIn('mallory@other.test'), 200);
  });
  await test('review emails: once a day or off is respected; sign out everywhere works', async () => {
    is(await A.call('PATCH', '/me', { name: 'Rev', role: 'Editor', notify: 'off' }), 200); const n = (await outbox()).filter(m => /^Access request/.test(m.subject)).length; const X = new Client(t.base); await X.signIn('q@quiet.test'); is(await X.call('POST', '/claims', { slug: 'spacebase', note: 'I run marketing there' }), 200); assert.equal((await outbox()).filter(m => /^Access request/.test(m.subject)).length, n);
    is(await X.call('PATCH', '/me', { notify: 'daily' }), 200); assert.equal((await X.call('GET', '/me')).d.user.notify, 'each'); const Y = new Client(t.base); await Y.signIn('q@quiet.test'); is(await X.call('POST', '/auth/sign-out-everywhere', {}), 200); is(await Y.call('GET', '/me'), 401); is(await A.call('PATCH', '/me', { name: 'Rev', role: 'Editor', notify: 'each' }), 200);
  });
  await test('duplicate check, privacy page and health check', async () => {
    const X = new Client(t.base); await X.signIn('d@dup.test'); assert.equal((await X.call('GET', '/duplicates?url=' + encodeURIComponent('https://www.spacebaseapp.com/x'))).d[0].slug, 'spacebase'); assert.deepEqual((await X.call('GET', '/duplicates?url=&title=')).d, []);
    const p = await fetch(t.base + '/privacy'); assert.equal(p.status, 200); assert.match(p.headers.get('content-security-policy'), /default-src 'none'/); assert.equal(await (await fetch(t.base + '/healthz')).text(), 'ok');
  });
  await test('site: off means no portal links; on adds them; badges never break; browser data is made safe', () => {
    const page = f => fs.readFileSync(path.join(t.site, f), 'utf8'); fs.writeFileSync(path.join(t.site, 'data/site.json'), '{}'); t.build(); for (const f of ['products/spacebase/index.html', 'submit.html', 'badges/index.html']) assert.ok(!/vendors\.example\.test|Vendor sign-in|listing-stats/.test(page(f)), f);
    fs.writeFileSync(path.join(t.site, 'data/site.json'), '{"portal_url":"https://vendors.example.test/"}'); const iss = path.join(t.site, 'data/badges-issued.json'); fs.writeFileSync(iss, JSON.stringify([...JSON.parse(fs.readFileSync(iss, 'utf8')), 'ceviche-top.svg', 'ceviche-top-old-guide.svg'])); t.build();
    assert.ok(page('products/spacebase/index.html').includes('https://vendors.example.test/?claim=spacebase') && !page('products/spacebase/index.html').includes('Submit a correction or claim')); assert.match(page('submit.html'), /Sign in to the vendor portal/); assert.match(page('products/tactic/index.html'), /<template id="listing" data-slug="tactic" data-hosts="gettactic\.com">/); for (const f of ['products/tactic/index.html', 'categories/site-selection/index.html', 'guides/site-selection.html', 'index.html']) assert.equal((page(f).match(/listing-stats\.js\?v=[^"]*" data-to="https:\/\/vendors\.example\.test\/t"/g) || []).length, 1, f); assert.match(page('about.html'), /Vendor sign-in/);
    for (const f of ['ceviche-top', 'ceviche-top-old-guide']) assert.equal(page(`badges/${f}.svg`), page('badges/ceviche.svg')); assert.ok(page('badges/procore-top.svg') !== page('badges/procore.svg'));
    // Unlocked badges: only for guides that really rank the product, and never a bigger claim than the rank.
    let count = 0; for (const p of JSON.parse(page('badges/badges.json'))) for (const b of p.b) { assert.ok(fs.existsSync(path.join(t.site, 'badges', b.f)), b.f); if (b.k !== 'top') continue; count++; const g = page(`guides/${b.g}.html`); assert.ok(g.includes(`href="/products/${p.s}/"`) && new RegExp(`<h3[^>]*>\\s*${b.r}\\.\\s`).test(g), `${p.s} in ${b.g}`); assert.ok(b.r <= b.t && b.t <= b.n && (b.t === 1) === (b.r === 1), JSON.stringify(b)); }
    assert.ok(count > 200); assert.ok(!page('badges/ceviche.svg').includes('M5 21V7') && page('badges/ceviche.svg').includes('M4 4h56v16'));
    const safeData = new Function(/function safeData[\s\S]*?\n}\n/.exec(page('js/app.js'))[0] + 'return safeData;')(); const x = safeData({ title: '"><script>', url: 'javascript:alert(1)', a: [{ src: 'data:text/html,1' }], logo_url: '//evil.test/x.png', ok_url: 'https://a.test', n: 3 }); assert.deepEqual(x, { title: '&quot;&gt;&lt;script&gt;', url: '', a: [{ src: '' }], logo_url: '', ok_url: 'https://a.test', n: 3 });
  });
  await test('editing during review: reviewers see only what was sent; updates replace it and keep the place in the queue', async () => {
    const E = new Client(t.base); await E.signIn('edit@gettactic.com'); await E.call('POST', '/claims', { slug: 'tactic' }); const id = (await E.call('POST', '/requests', { kind: 'edit', slug: 'tactic' })).d.id; let d = await draft(E, id);
    let s = await E.call('PUT', '/requests/' + id, { version: d.version, wv: d.wv, data: { ...d.data, tagline: 'Desk and room booking for hybrid offices, version one.' } }); s = await E.call('POST', `/requests/${id}/submit`, { version: s.d.version, wv: s.d.wv, attest: true }); is(s, 200); const at = s.d.submitted_at;
    const seen = (await A.call('GET', '/admin/requests/' + id)).d; is(await E.call('POST', `/requests/${id}/submit`, { version: s.d.version, wv: s.d.wv, attest: true }), 400);
    is(await E.call('PUT', '/requests/' + id, { version: s.d.version, wv: s.d.wv, data: { ...s.d.data, tagline: '<b>x</b> not allowed here' } }), 400);
    let w = await E.call('PUT', '/requests/' + id, { version: s.d.version, wv: s.d.wv, data: { ...s.d.data, tagline: 'Desk and room booking for hybrid offices, version two.' } }); is(w, 200); assert.equal(w.d.unsent, true); assert.equal(w.d.version, s.d.version);
    is(await E.call('PUT', '/requests/' + id, { version: s.d.version, wv: s.d.wv, data: s.d.data }), 409);
    let u = await E.call('POST', `/requests/${id}/uploads?kind=screenshot&version=${w.d.version}&wv=${w.d.wv}&caption=Floor%20plan`, null, { raw: PNG }); is(u, 200); assert.equal(u.d.uploads.length, 1);
    let now = (await A.call('GET', '/admin/requests/' + id)).d; assert.equal(now.version, seen.version); assert.match(now.data.tagline, /version one/); assert.equal(now.uploads.length, 0); assert.equal(now.editing, true); assert.ok(!JSON.stringify(now).includes('version two'));
    u = await E.call('POST', `/requests/${id}/submit`, { version: u.d.version, wv: u.d.wv, attest: true }); is(u, 200); assert.equal(u.d.unsent, false); assert.equal(u.d.submitted_at, at); assert.ok((await outbox()).some(m => /Updated while in review: Tactic/.test(m.subject)));
    is(await A.call('POST', `/admin/requests/${id}/decision`, { version: seen.version, action: 'approve', confirmed: true }), 409); now = (await A.call('GET', '/admin/requests/' + id)).d; assert.match(now.data.tagline, /version two/); assert.equal(now.uploads.length, 1); assert.equal((await A.call('GET', '/admin/queue')).d.open.find(x => x.id === id).updates, 1);
    // Discard goes back to what was sent.
    w = await E.call('PUT', '/requests/' + id, { version: u.d.version, wv: u.d.wv, data: { ...u.d.data, tagline: 'Desk and room booking for hybrid offices, version oops.' } }); const del = await E.call('DELETE', `/uploads/${u.d.uploads[0].id}?version=${w.d.version}&wv=${w.d.wv}`); is(del, 200); assert.equal(del.d.uploads.length, 0); assert.equal((await A.call('GET', '/admin/requests/' + id)).d.uploads.length, 1);
    const back = await E.call('POST', `/requests/${id}/discard`, { version: del.d.version, wv: del.d.wv }); is(back, 200); assert.match(back.d.data.tagline, /version two/); assert.equal(back.d.uploads.length, 1); assert.equal(back.d.unsent, false);
    // Newer unsent edits survive the approval as a fresh draft; only the reviewed version is published.
    w = await E.call('PUT', '/requests/' + id, { version: back.d.version, wv: back.d.wv, data: { ...back.d.data, headquarters: 'Provo, UT' }, vendor_note: 'next' }); is(await E.call('POST', `/requests/${id}/uploads?kind=logo&version=${w.d.version}&wv=${w.d.wv}`, null, { raw: PNG }), 200);
    const ok = await A.call('POST', `/admin/requests/${id}/decision`, { version: now.version, action: 'approve', confirmed: true }); is(ok, 200); assert.ok(ok.d.draft); is(await E.call('PUT', '/requests/' + id, { version: w.d.version, wv: w.d.wv + 1, data: w.d.data }), 409);
    t.publish(); const p = rec('tactic'); assert.match(p.tagline, /version two/); assert.ok(p.company.headquarters !== 'Provo, UT'); assert.equal(p.screenshots[0].caption, 'Floor plan'); assert.ok(!/tactic-[0-9a-f]{8}/.test(p.logo_url));
    d = await draft(E, ok.d.draft); assert.equal(d.status, 'draft'); assert.equal(d.data.headquarters, 'Provo, UT'); assert.match(d.data.tagline, /version two/); assert.equal(d.vendor_note, 'next'); assert.deepEqual(d.uploads.map(x => x.kind), ['logo']); assert.deepEqual(L.diff(d.base, d.data), ['headquarters']);
    // A request for changes hands back their latest words; a stranger can do none of this.
    s = await E.call('POST', `/requests/${d.id}/submit`, { version: d.version, wv: d.wv, attest: true }); is(s, 200); w = await E.call('PUT', '/requests/' + d.id, { version: s.d.version, wv: s.d.wv, data: { ...s.d.data, headquarters: 'Ogden, UT' } });
    const X = new Client(t.base); await X.signIn('z@stranger.test'); is(await X.call('POST', `/requests/${d.id}/discard`, { version: w.d.version, wv: w.d.wv }), 404);
    is(await A.call('POST', `/admin/requests/${d.id}/decision`, { version: s.d.version, action: 'changes', note: 'Please add a link.' }), 200); const again = await draft(E, d.id); assert.equal(again.status, 'changes_requested'); assert.equal(again.data.headquarters, 'Ogden, UT');
    is(await E.call('DELETE', '/requests/' + d.id), 200);
  });
  await test('a declined new listing can be started again; reviewers can hand over a new listing', async () => {
    const N = new Client(t.base); await N.signIn('founder@gmail.com'); const id = (await N.call('POST', '/requests', { kind: 'new' })).d.id; let d = await draft(N, id);
    const data = { ...NEW, title: 'Second Testbed', url: 'https://secondtestbed.com' }; let s = await N.call('PUT', '/requests/' + id, { version: d.version, data }); s = await N.call('POST', `/requests/${id}/submit`, { version: s.d.version, attest: true }); is(s, 200); assert.ok((await outbox()).some(m => m.recipient === 'founder@gmail.com' && /We have your listing/.test(m.subject)));
    is(await N.call('POST', '/requests', { kind: 'new', copy: id }), 400); is(await A.call('POST', `/admin/requests/${id}/decision`, { version: s.d.version, action: 'reject', note: 'Too new for now, sorry.' }), 200);
    const c = (await N.call('POST', '/requests', { kind: 'new', copy: id })).d.id; d = await draft(N, c); assert.equal(d.data.title, 'Second Testbed'); s = await N.call('POST', `/requests/${c}/submit`, { version: d.version, attest: true });
    is(await A.call('POST', `/admin/requests/${c}/decision`, { version: s.d.version, action: 'approve', confirmed: true, independent_source: 'https://press.test/y', pros: ['One', 'Two'], cons: ['Three', 'Four'], grant: true }), 200); t.publish(); assert.ok((await N.call('GET', '/me')).d.access.some(a => a.slug === 'second-testbed' && a.status === 'approved'));
  });
  await test('analytics: counts people once a day, ignores bots and other sites, and only the team sees it', async () => {
    const S = 'http://127.0.0.1:8763', UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/537.36 Chrome/142 Safari/537.36', hit = (b, h = {}) => fetch(t.base + '/t', { method: 'POST', headers: { Origin: S, 'User-Agent': UA, 'Content-Type': 'text/plain', ...h }, body: typeof b === 'string' ? b : JSON.stringify(b) });
    for (let i = 0; i < 3; i++) assert.equal((await hit({ k: 'v', s: 'tactic', r: '' })).status, 204);
    await hit({ k: 'v', s: 'tactic', r: 'www.gettactic.com' }, { 'User-Agent': UA + ' Two' }); await hit({ k: 'c', s: 'tactic' }); await hit({ k: 'c', s: 'tactic' });
    for (const [b, h] of [[{ k: 'v', s: 'tactic' }, { Origin: 'https://evil.example', 'User-Agent': UA + ' Three' }], [{ k: 'v', s: 'tactic' }, { 'User-Agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' }], [{ k: 'v', s: 'tactic' }, { 'User-Agent': 'HeadlessChrome/142 Mozilla/5.0 something' }], [{ k: 'x', s: 'tactic' }, {}], [{ k: 'v', s: 'no-such-listing' }, {}], ['{nope', {}], ['x'.repeat(900), {}]]) assert.equal((await hit(b, h)).status, 204);
    assert.equal((await fetch(t.base + '/t')).status, 405);
    const E = new Client(t.base); await E.signIn('stats@gettactic.com'); await E.call('POST', '/claims', { slug: 'tactic' }); const r = (await E.call('GET', '/listings/tactic/stats?weeks=4')).d; assert.deepEqual(r.total, { impressions: 0, views: 2, clicks: 1, badge: 1 }); assert.equal(r.weeks.length, 4); assert.equal(r.weeks[3].views, 2); assert.equal(r.previous, null); assert.equal((await E.call('GET', '/listings/tactic/stats?weeks=9999')).d.weeks.length, 12);
    // Every week is seven whole days, back to back, ending today.
    assert.equal(r.weeks[3].to, new Date().toISOString().slice(0, 10)); for (const [i, w] of r.weeks.entries()) { assert.equal((Date.parse(w.to) - Date.parse(w.from)) / 864e5, 6); if (i) assert.equal((Date.parse(w.from) - Date.parse(r.weeks[i - 1].to)) / 864e5, 1); }
    // Impressions: a view of any page the product is on, once per person per day, and no others.
    const refs = JSON.parse(fs.readFileSync(path.join(t.site, 'data/portal/refs.json'), 'utf8')), on = refs.by.tactic.map(i => refs.pages[i]), cat = on.find(p => p.startsWith('/categories/')), other = refs.pages.find(p => !on.includes(p) && !p.startsWith('/products/')), open = JSON.parse(fs.readFileSync(path.join(t.site, 'data/portal/index.json'), 'utf8')).filter(x => x.open).map(x => `/products/${x.slug}/`), listing = on.find(p => open.includes(p)), closed = on.find(p => p.startsWith('/products/') && !open.includes(p)); assert.ok(closed); await hit({ k: 'p', p: closed }); assert.ok(cat && other && listing && !on.includes('/products/tactic/'));
    for (let i = 0; i < 3; i++) await hit({ k: 'p', p: cat }); await hit({ k: 'p', p: cat }, { 'User-Agent': UA + ' Four' }); await hit({ k: 'p', p: other }); await hit({ k: 'p', p: '/made/up/' }); await hit({ k: 'p', p: cat }, { Origin: 'https://evil.example', 'User-Agent': UA + ' Five' }); await hit({ k: 'v', s: listing.split('/')[2] });
    const im = (await E.call('GET', '/listings/tactic/stats?weeks=4')).d; assert.equal(im.total.impressions, 4); assert.equal(im.total.views, 2); assert.equal(im.pages, on.length); assert.equal(im.places[0].path, cat); assert.equal(t.sql("SELECT COUNT(*) AS n FROM stats_pages WHERE path = '/made/up/'")[0].n, 0);
    const X = new Client(t.base); await X.signIn('w@stranger.test'); is(await X.call('GET', '/listings/tactic/stats?weeks=4'), 403); is(await anon.call('GET', '/listings/tactic/stats'), 401);
    const raw = JSON.stringify(t.sql('SELECT * FROM stats_seen')) + JSON.stringify(t.sql('SELECT * FROM stats_daily')); assert.ok(!/127\.0\.0\.1|Mozilla|gettactic/.test(raw)); assert.equal(t.sql("SELECT COUNT(*) AS n FROM stats_daily WHERE slug = 'tactic'")[0].n, 1);
  });
  await test('insights: people against automated, where people came from, what else they opened, and the market tab', async () => {
    const S = 'http://127.0.0.1:8763', UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/537.36 Chrome/142 Safari/537.36 Insights', hit = (b, who, h = {}) => fetch(t.base + '/t', { method: 'POST', headers: { Origin: S, 'User-Agent': who, 'Content-Type': 'text/plain', ...h }, body: JSON.stringify(b) });
    const refs = JSON.parse(fs.readFileSync(path.join(t.site, 'data/portal/refs.json'), 'utf8')), on = refs.by.ceviche.map(i => refs.pages[i]), cat = on.find(p => p.startsWith('/categories/')), guide = refs.pages.find(p => p.startsWith('/guides/'));
    assert.ok(cat && guide);
    const dom = JSON.parse(fs.readFileSync(path.join(t.site, 'data/portal/index.json'), 'utf8')).find(x => x.slug === 'ceviche').domain;
    const E = new Client(t.base); await E.signIn(`ins@${dom}`); is(await E.call('POST', '/claims', { slug: 'ceviche' }), 200);
    const before = (await E.call('GET', '/listings/ceviche/stats?weeks=4')).d, v0 = before.visits || { loads: 0, people: 0, auto: 0, quick: 0 }, s0 = Object.fromEntries(before.sources.map(x => [x.src, x.n])), a0 = Object.fromEntries([...before.also.products.map(x => [x.slug, x.n]), ...before.also.pages.map(x => [x.path, x.n])]);
    // A reads ceviche after arriving from a category page, opens a guide, then reads karmen after an AI answer.
    await hit({ k: 'l', s: 'ceviche', a: 0 }, UA + ' A'); await hit({ k: 'l', s: 'ceviche', a: 0 }, UA + ' A'); await hit({ k: 'v', s: 'ceviche', r: '127.0.0.1', f: cat }, UA + ' A');
    await hit({ k: 'p', p: guide }, UA + ' A'); await hit({ k: 'l', s: 'karmen' }, UA + ' A'); await hit({ k: 'v', s: 'karmen', r: 'chatgpt.com' }, UA + ' A');
    // B is a driven browser, a crawler only ever counts as a load, C leaves at once, E has an old page with no load ping.
    await hit({ k: 'l', s: 'ceviche', a: 1 }, UA + ' B'); await hit({ k: 'l', s: 'ceviche' }, 'Googlebot/2.1 (+http://www.google.com/bot.html)'); await hit({ k: 'v', s: 'ceviche' }, 'Googlebot/2.1 (+http://www.google.com/bot.html)');
    await hit({ k: 'l', s: 'ceviche' }, UA + ' C'); await hit({ k: 'v', s: 'ceviche', r: '' }, UA + ' E');
    // F looked automated at first (a VPN, say) and then read the page like a person.
    await hit({ k: 'l', s: 'ceviche', a: 1 }, UA + ' F'); await hit({ k: 'v', s: 'ceviche', r: 'www.google.com' }, UA + ' F');
    const r = (await E.call('GET', '/listings/ceviche/stats?weeks=4')).d;
    const v = r.visits; assert.deepEqual([v.loads - v0.loads, v.people - v0.people, v.auto - v0.auto, v.quick - v0.quick], [6, 3, 2, 1]);
    const s1 = Object.fromEntries(r.sources.map(x => [x.src, x.n])); for (const k of [cat, 'direct', 'search:Google']) assert.equal(s1[k] - (s0[k] || 0), 1, k);
    const a1 = Object.fromEntries([...r.also.products.map(x => [x.slug, x.n]), ...r.also.pages.map(x => [x.path, x.n])]); for (const k of ['karmen', guide]) assert.equal(a1[k] - (a0[k] || 0), 1, k);
    assert.equal(t.sql("SELECT src FROM stats_from WHERE slug = 'karmen'")[0].src, 'ai:ChatGPT'); assert.equal(t.sql("SELECT n FROM stats_also WHERE slug = 'karmen' AND ref = 'ceviche'")[0].n, 1);
    const m = (await E.call('GET', '/listings/ceviche/market')).d; assert.ok(m.competitors.some(c => c.slug === 'karmen' && c.co === 1), JSON.stringify(m.competitors.slice(0, 3))); assert.equal(m.lists.length, on.length); assert.ok(Array.isArray(m.fresh));
    assert.ok(!m.competitors.some(c => 'views' in c || 'n' in c), 'no other vendor numbers');
    const X = new Client(t.base); await X.signIn('m@stranger.test'); is(await X.call('GET', '/listings/ceviche/market'), 403); is(await anon.call('GET', '/listings/ceviche/market'), 401);
    const raw = ['stats_trail', 'stats_from', 'stats_also', 'stats_geo'].map(x => JSON.stringify(t.sql(`SELECT * FROM ${x}`))).join(''); assert.ok(!/127\.0\.0\.1|Mozilla|Googlebot/.test(raw));
    // Trails go after two days.
    t.sql(`UPDATE stats_trail SET at = ${Date.now() - 3 * 864e5}`); const d = new Date(); d.setUTCHours(14, 2, 0, 0); const out = await (await fetch(`${t.base}/cdn-cgi/local/scheduled?cron=*/10+*+*+*+*&time=${d.getTime()}`)).text(); assert.equal(t.sql('SELECT COUNT(*) AS n FROM stats_trail')[0].n, 0, out);
  });
  await test('terms: needed before anything else; marketing email is separate, off by default and easy to stop', async () => {
    const N = new Client(t.base); await N.signIn('new@terms.test', { terms: false });
    const m = (await N.call('GET', '/me')).d; assert.equal(m.user.agreed, false); assert.equal(m.user.marketing, false);
    const no = await N.call('POST', '/requests', { kind: 'new' }); is(no, 403); is(await N.call('GET', '/me/export'), 200);
    is(await N.call('POST', '/me/terms', { version: m.terms.version, agree: false }), 400); is(await N.call('POST', '/me/terms', { version: '2020-01-01', agree: true }), 409);
    is(await N.call('POST', '/me/terms', { version: m.terms.version, agree: true }), 200); is(await N.call('POST', '/requests', { kind: 'new' }), 200);
    const row = () => t.sql("SELECT * FROM users WHERE email = 'new@terms.test'")[0]; assert.equal(row().marketing, 0); assert.ok(row().terms_at > 0);
    is(await N.call('PATCH', '/me', { name: 'New', role: '', notify: 'daily', marketing: true }), 200); assert.equal(row().marketing, 1); assert.ok(row().marketing_at > 0);
    is(await N.call('GET', '/admin/contacts.csv'), 404); is(await N.call('GET', '/admin/signups'), 404);
    const csv = await (await fetch(t.base + '/api/admin/contacts.csv', { headers: { Cookie: A.cookie } })).text(); assert.match(csv, /new@terms\.test/); assert.ok(!csv.includes('lee@spacebaseapp.com'));
    const link = csv.match(/http[^"]*\/unsubscribe\?[^"]*/)[0], at = t.base + link.slice(link.indexOf('/unsubscribe'));
    assert.equal((await fetch(at)).status, 200); assert.equal(row().marketing, 1); assert.equal((await fetch(at.slice(0, -2) + 'zz', { method: 'POST' })).status, 400); assert.equal(row().marketing, 1);
    assert.equal((await fetch(at, { method: 'POST' })).status, 200); assert.equal(row().marketing, 0);
    for (const p of ['/terms', '/privacy']) assert.equal((await fetch(t.base + p)).status, 200);
  });
  await test('signups: visits, codes and the page they came from; no visitor is stored', async () => {
    const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/537.36 Chrome/142 Safari/537.36', S = 'http://127.0.0.1:8763';
    const visit = (b, ua = UA) => fetch(t.base + '/api/visit', { method: 'POST', headers: { Origin: t.base, 'Content-Type': 'application/json', 'User-Agent': ua }, body: JSON.stringify(b) });
    const n = () => t.sql("SELECT COALESCE(SUM(n), 0) AS n FROM portal_daily WHERE step = 'visit' AND src = '/guides/crm.html'")[0].n;
    for (let i = 0; i < 3; i++) await visit({ from: '/guides/crm.html' }); await visit({ from: '/guides/crm.html' }, 'Googlebot/2.1 (+http://www.google.com/bot.html)'); await visit({ from: '/guides/crm.html', driven: true }, UA + ' Two'); assert.equal(n(), 1);
    const V = new Client(t.base), { d } = await V.call('POST', '/auth/code', { email: 'from@source.test', from: '/guides/crm.html' }); assert.ok(d.challenge);
    assert.equal(t.sql("SELECT src FROM login_challenges WHERE email = 'from@source.test'")[0].src, '/guides/crm.html');
    const r = (await A.call('GET', '/admin/signups?weeks=4')).d; assert.equal(r.weeks.length, 4); assert.ok(r.steps.signups > 3 && r.steps.visits >= 1 && r.steps.codes >= 1); assert.ok(r.steps.live <= r.steps.sent || r.steps.live <= r.steps.started); assert.ok(r.sources.some(x => x.src === '/guides/crm.html' && x.visits === 1)); assert.ok(!r.recent.some(u => u.email.startsWith('admin@')));
    // Clicks from a guide straight to a vendor: once per person per day, real pages only.
    const refs = JSON.parse(fs.readFileSync(path.join(t.site, 'data/portal/refs.json'), 'utf8')), g = refs.pages.find(p => p.startsWith('/guides/')), out = p => fetch(t.base + '/t', { method: 'POST', headers: { Origin: S, 'User-Agent': UA, 'Content-Type': 'text/plain' }, body: JSON.stringify({ k: 'o', s: 'tactic', p }) });
    await out(g); await out(g); await out('/made/up/'); assert.deepEqual(t.sql("SELECT path, clicks FROM stats_out WHERE slug = 'tactic'"), [{ path: g, clicks: 1 }]);
    assert.ok(!/127\.0\.0\.1|Mozilla/.test(JSON.stringify(t.sql('SELECT * FROM portal_daily')) + JSON.stringify(t.sql('SELECT * FROM stats_out'))));
  });
  await test('badge: finds it on the vendor\'s own homepage, never on an address someone typed', async () => {
    const E = new Client(t.base); await E.signIn('badge@gettactic.com'); await E.call('POST', '/claims', { slug: 'tactic' }); const f = path.join(t.site, 'data/portal/listings/tactic.json'), l = JSON.parse(fs.readFileSync(f, 'utf8')), set = u => fs.writeFileSync(f, JSON.stringify({ ...l, data: { ...l.data, url: u } }));
    set(`http://127.0.0.1:${t.aux}/vendor-without`); let r = await E.call('POST', '/listings/tactic/badge-check', { url: `http://127.0.0.1:${t.aux}/vendor-with` }); is(r, 200); assert.equal(r.d.found, false);
    set(`http://127.0.0.1:${t.aux}/vendor-with`); r = await E.call('POST', '/listings/tactic/badge-check', {}); assert.equal(r.d.found, true); set(`http://127.0.0.1:${t.aux}/vendor-broken`); is(await E.call('POST', '/listings/tactic/badge-check', {}), 502);
    fs.writeFileSync(f, JSON.stringify(l)); const page = (await E.call('GET', '/listings/tactic')).d; assert.equal(page.badge.check.found, 1); assert.ok(page.badge.list.length && page.badge.list[0].src.endsWith('/badges/tactic.svg')); const X = new Client(t.base); await X.signIn('v@stranger.test'); is(await X.call('POST', '/listings/tactic/badge-check', {}), 403);
  });
  await test('code emails are rate limited; pages carry security headers; dev box is local only', async () => {
    const r = []; for (let i = 0; i < 7; i++) r.push((await anon.call('POST', '/auth/code', { email: 'flood@x.test' })).status); assert.ok(r.includes(429), String(r));
    const many = []; for (let i = 0; i < 12; i++) many.push((await anon.call('POST', '/auth/code', { email: `n${i}@spray.test` })).status); assert.ok(many.includes(429), 'per-address limit: ' + many);
    const p = await fetch(t.base + '/'); for (const [k, v] of [['content-security-policy', /script-src 'self'/], ['x-frame-options', /DENY/], ['x-robots-tag', /noindex/]]) assert.match(p.headers.get(k), v);
    assert.ok(!/unsafe-inline/.test(p.headers.get('content-security-policy')));
  });
} finally { if (bad) console.log(t.log.join('').split('\n').filter(l => /error|Error/.test(l)).slice(-8).join('\n')); t.stop(); }
console.log(`\n${n} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
