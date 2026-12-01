#!/usr/bin/env node
/**
 * Tests for the free tools: each calculator is checked against a figure worked out another way
 * (closed form, brute force, or by hand), plus bad inputs. Run: node scripts/test-tools.js
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const T = s => require(path.join(ROOT, 'js/tools', `${s}.js`));
let n = 0, bad = 0;
const ok = (name, cond, got) => { n++; if (!cond) { bad++; console.log(`FAIL ${name}`, got === undefined ? '' : got); } };
const near = (name, a, b, tol = 0.01) => ok(name, typeof a === 'number' && Math.abs(a - b) <= tol, `${a} vs ${b}`);
const defaults = t => Object.fromEntries(t.fields.map(f => [f.id, f.default]));
const stat = (r, l) => (r.stats.find(s => s.label.startsWith(l)) || {}).value;

// Every declarative tool: defaults work, nothing is NaN, blank inputs never throw.
for (const t of JSON.parse(fs.readFileSync(path.join(ROOT, 'data/free-tools.json'))).tools) {
  const tool = T(t.slug); if (!tool.calc) continue;
  const r = tool.calc({ ...defaults(tool), ...(t.example || {}) });
  ok(`${t.slug} defaults`, !r.error, r.error);
  ok(`${t.slug} no NaN`, !/NaN|Infinity|undefined/.test(JSON.stringify(r, (k, v) => typeof v === 'number' && !isFinite(v) ? 'NaN' : v)));
  for (const f of tool.fields) for (const v of [null, f.type === 'select' ? f.options[0].value : 0, -5, 1e12]) {
    if (f.type === 'select' && (v === null || typeof v === 'number')) continue;
    try { const x = tool.calc({ ...defaults(tool), ...(t.example || {}), [f.id]: v }); ok(`${t.slug} ${f.id}=${v} is an error or has numbers`, x.error || !/NaN/.test(JSON.stringify(x, (k, q) => typeof q === 'number' && isNaN(q) ? 'NaN' : q))); } catch (e) { ok(`${t.slug} ${f.id}=${v} threw`, false, e.message); }
  }
}
{ // Loan sizing: payment by amortizing month by month must reach zero at the end of the term.
  const L = T('cre-loan-sizing-calculator'), v = defaults(L), r = L.calc(v); let b = r.headline.value; const p = stat(r, 'Monthly payment');
  for (let m = 0; m < 360; m++) b = b * (1 + v.rate / 1200) - p;
  near('loan amortizes to zero', b, 0, 0.5);
  near('DSCR test binds exactly', v.noi / (p * 12), 1.25, 1e-9);
  let c = r.headline.value; for (let m = 0; m < 120; m++) c = c * (1 + v.rate / 1200) - p;
  near('balloon', stat(r, 'Balance after'), c, 0.5);
  const io = L.calc({ ...v, io: true }); near('interest only payment', stat(io, 'Monthly payment'), io.headline.value * v.rate / 1200, 0.01); near('interest only balloon', stat(io, 'Balance after'), io.headline.value, 0.01);
  near('debt yield binds', L.calc({ ...v, minDy: 12 }).headline.value, v.noi / 0.12, 0.01);
  near('zero rate', L.constant(0, 25, false), 1 / 300, 1e-12);
  near('refi gap', stat(L.calc({ ...v, payoff: 7000000, costs: 0 }), 'Gap to fund'), 7000000 - r.headline.value, 0.01);
}
{ // Net effective rent: flat lease with nothing given away equals face rent; hand check with free rent and TI.
  const N = T('net-effective-rent-calculator'), base = { sf: 1000, disc: 8 };
  const flat = N.run({ ...base, rentX: 30, bumpX: 0, termX: 60, freeX: 0, tiX: 0, opexX: 0, commX: 0 }, 'X');
  near('flat lease', flat.ner, 30, 1e-9); near('flat lease PV', flat.nerPv, 30, 1e-9);
  const h = N.run({ ...base, rentX: 24, bumpX: 0, termX: 60, freeX: 6, tiX: 10, opexX: 0, commX: 5 }, 'X');
  near('hand check', h.ner, (24 * 4.5 * 1000 - 10000 - 24 * 4.5 * 1000 * 0.05) / 1000 / 5, 1e-9);
  near('tenant', h.tenant, (24 * 4.5 - 10) / 5, 1e-9);
}
{ // CAM: worked by hand.
  const C = T('cam-reconciliation-calculator'), v = defaults(C), r = C.calc(v);
  const varUp = 120000 * 95 / 85, ctl = 180000 + varUp, pool = ctl + 260000 + ctl * 0.05;
  near('CAM default', stat(r, 'Tenant share for the year'), pool * 0.05, 0.01);
  const cap = C.calc({ ...v, cap: 5, prior: 280000 }); near('CAM cap', stat(cap, 'Recoverable pool'), 294000 * 1.05 + 260000, 0.01);
  near('base year', stat(C.calc({ ...v, mode: 'base', base: pool - 10000 }), 'Tenant share for the year'), 500, 0.01);
  near('below base year is zero', stat(C.calc({ ...v, mode: 'base', base: 9e6 }), 'Tenant share for the year'), 0, 1e-9);
  near('half year', stat(C.calc({ ...v, months: 6 }), 'Tenant share for the year'), pool * 0.025, 0.01);
  near('no gross-up above target', stat(C.calc({ ...v, occ: 97 }), 'Recoverable pool'), 300000 * 1.05 + 260000, 0.01);
}
{ // Lease liability: closed-form annuity, and the schedule runs to zero.
  const A = T('lease-liability-calculator'), v = { rent: 1000, bump: 0, term: 36, free: 0, timing: 'arrears', rate: 6, idc: 0, inc: 0 }, i = 0.005;
  near('annuity', A.schedule(v).pv, 1000 * (1 - Math.pow(1 + i, -36)) / i, 1e-6);
  near('annuity due', A.schedule({ ...v, timing: 'advance' }).pv, 1000 * (1 - Math.pow(1 + i, -36)) / i * (1 + i), 1e-6);
  for (const t of ['advance', 'arrears']) { const s = A.schedule({ ...v, timing: t, bump: 3, free: 2, idc: 500, inc: 2000 }), l = s.rows[s.rows.length - 1]; near(`liability ends at zero ${t}`, l.close, 0, 1e-6); near(`ROU ends at zero ${t}`, l.rou, 0, 1e-6); near(`interest totals ${t}`, s.rows.reduce((a, r) => a + r.interest, 0), s.total - s.pv, 1e-6); }
  ok('zero rate', Math.abs(A.schedule({ ...v, rate: 0 }).pv - 36000) < 1e-9);
}
{ // LL97: by hand from the law and rule.
  const P = T('ll97-penalty-calculator'), v = { t1: 'Office', s1: 100000, t2: '', t3: '', kwh: 1000000, therms: 50000, steam: 1000, oil2: 100, oil4: 10 };
  near('2024 emissions', P.emissions(v, '2024'), 288.962 + 50000 * 100 * 0.00005311 + 1194000 * 0.00004493 + 13800 * 0.00007421 + 1460 * 0.00007529, 1e-9);
  near('2030 emissions', P.emissions(v, '2030'), 145 + 50000 * 100 * 0.00005311 + 1194000 * 0.0000432 + 13800 * 0.00007421 + 1460 * 0.00007529, 1e-9);
  near('office limit', P.limit(v, '2024'), 758, 1e-9); near('office limit 2030', P.limit(v, '2030'), 269.0852, 1e-9);
  const D = require(path.join(ROOT, 'js/tools/ll97-data.js')); ok('60 property types', D.rows.length === 60); ok('limits never rise', D.rows.filter(r => r[2] < r[3]).length === 0);
}
{ // Renewal dates.
  const R = T('contract-renewal-calculator'), v = { vendor: '', start: '2026-03-15', term: 12, again: 12, notice: 60, cost: 18000, inc: 7, asof: '2026-12-01' }, r = R.calc(v);
  ok('renewal', r.dates.ren === '2027-03-15', r.dates.ren); ok('notice', r.dates.by === '2027-01-14', r.dates.by);
  const m = R.calc({ ...v, asof: '2027-02-01' }); ok('missed notice moves to next term', m.dates.ren === '2028-03-15' && m.flags[0].kind === 'warn', m.dates.ren);
  ok('month end', R.nextRenewal('2024-01-31', 1, 1, '2024-01-01') === '2024-02-29'); ok('month end does not drift', R.nextRenewal('2024-01-31', 1, 1, '2024-03-01') === '2024-03-31');
  near('cost', stat(r, 'Cost of missing'), 19260, 0.001);
}
{ // Property management prices at the edges of tiers and minimums.
  const { plans } = require(path.join(ROOT, 'js/tools/pm-pricing-data.js')), C = (s, p) => plans.find(x => x.slug === s && x.plan.startsWith(p)).cost;
  near('Propertyware minimum', C('propertyware', 'Basic')(100, true), 250); near('Propertyware above', C('propertyware', 'Basic')(400, true), 400);
  near('Yardi min', C('yardi', 'Breeze, residential')(50, true), 100); near('Yardi commercial', C('yardi', 'Breeze, commercial')(300, true), 600);
  near('DoorLoop 100', C('doorloop', 'One')(100, true), 250); near('DoorLoop 200', C('doorloop', 'One')(200, true), 400);
  near('TurboTenant 10', C('turbo-tenant', 'Essentials')(10, true) * 12, 149); near('TurboTenant 11', C('turbo-tenant', 'Essentials')(11, true) * 12, 199); near('TurboTenant 61', C('turbo-tenant', 'Pro')(61, true) * 12, 999);
  near('Landlord Studio', C('landlord-studio', 'Pro')(10, false), 15 + 7 * 1.2); near('STRATAFOLIO', C('stratafolio', 'Essential')(5, true), 160);
  const products = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/products.json'))).map(p => p.slug)); for (const p of plans) ok(`listed ${p.slug}`, products.has(p.slug));
  const M = T('property-management-software-cost-calculator'); ok('managers do not see landlord plans', !M.price({ units: 5, type: 'residential', who: 'manager', bill: 'year' }).some(p => p.slug === 'rentredi'));
}
{ // Rent roll.
  const R = T('rent-roll-analyzer'), p = R.parseCSV('Suite,Tenant,SF,Annual Rent,Lease Start,Lease End\n1,"Smith, Jones & Co",1000,"$20,000",1/1/2024,12/31/2028\n2,Vacant,1000,,,\n3,"Say ""Hi""",2000,"60,000.00",2024-05-01,2026-11-30\nTotal,,4000,80000,,');
  ok('quotes', p[1][1] === 'Smith, Jones & Co' && p[3][1] === 'Say "Hi"'); const map = R.guess(p[0]); const a = R.analyze(p.slice(1), map, 'year', '2026-12-01');
  near('rent excludes totals', a.rent, 80000); near('area', a.tot, 4000); near('occupied', a.osf, 3000); ok('expired lease flagged', a.flags.some(f => /has passed/.test(f.text) && /Say/.test(f.text)));
  near('WALT leaves out expired', a.waltRent, 761 / 365.25, 1e-9);
  near('monthly rent', R.analyze([['1', 'A', '100', '10', '', '2030-01-01']], map, 'month', '2026-12-01').rent, 120); near('psf rent', R.analyze([['1', 'A', '100', '10', '', '2030-01-01']], map, 'psf', '2026-12-01').rent, 1000);
  ok('tabs', R.parseCSV('a\tb\n1\t2')[1][1] === '2'); ok('bad date', R.date('13/45/2026') === null); ok('excel style', R.date('31-Dec-27') === '2027-12-31');
}
{ // Scorecard, finder, stack checker, RFP.
  const S = T('vendor-scorecard'); near('weights', S.total([5, 0], [3, 1]).pct, 75); ok('blank is not zero', S.total([5, null], [1, 1]).pct === 100); ok('nothing scored', S.total([null], [1]).pct === null);
  const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tool-index.json'))), F = T('cre-software-finder');
  const free = F.rank(idx.tools, { cat: '', role: '', size: '', prop: '', budget: 'free', works: '', text: '' }); ok('free filter is strict', free.length > 20 && free.every(x => x.p.free));
  const pm = F.rank(idx.tools, { cat: 'property-management', role: 'manager', size: '', prop: '', budget: '', works: 'quickbooks', text: '' }); ok('integration ranks first', pm[0].p.ints.some(i => /quickbooks/i.test(i))); ok('category is strict', pm.every(x => x.p.cats.includes('property-management')));
  const K = T('software-stack-checker'), row = (slug, cat, ints = []) => ({ slug, title: slug, cat, ints, aka: [] });
  const r = K.check([row('a', 'x', ['B']), row('b', 'x'), row('c', 'y')], [{ owner: 'O', products: ['a', 'c'] }]); ok('link', r.links.length === 1); ok('overlap', r.overlaps.length === 1); ok('owner', r.families[0].mine.length === 2); ok('alone', r.alone.length === 1 && r.alone[0].slug === 'c');
  const B = T('software-rfp-builder'); ok('rfp has core and category', B.build('lending-debt').length === 7);
}
{ // Workspace sync: three-way merge.
  const { merge } = require(path.join(ROOT, 'js/accounts.js')), W = (tools, runs = []) => ({ v: 1, updated: 1, profile: {}, tools, runs });
  ok('first sign-in keeps both sides', Object.keys(merge(null, W({ a: 1 }), W({ b: 2 })).tools).sort().join() === 'a,b');
  ok('delete here stays deleted', !('a' in merge(W({ a: 1, b: 1 }), W({ b: 1 }), W({ a: 1, b: 1 })).tools));
  ok('delete there stays deleted', !('a' in merge(W({ a: 1, b: 1 }), W({ a: 1, b: 1 }), W({ b: 1 })).tools));
  ok('edit here beats old copy there', merge(W({ a: 1 }), W({ a: 2 }), W({ a: 1 })).tools.a === 2);
  ok('edit there arrives', merge(W({ a: 1 }), W({ a: 1 }), W({ a: 3 })).tools.a === 3);
  ok('edit both, here wins', merge(W({ a: 1 }), W({ a: 2 }), W({ a: 3 })).tools.a === 2);
  ok('runs merge newest first', merge(W({}, [{ id: 'x', at: 1 }]), W({}, [{ id: 'x', at: 1 }, { id: 'y', at: 5 }]), W({}, [{ id: 'x', at: 1 }, { id: 'z', at: 9 }])).runs.map(r => r.id).join() === 'z,y,x');
}
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
