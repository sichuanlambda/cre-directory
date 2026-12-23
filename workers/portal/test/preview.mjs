// node workers/portal/test/preview.mjs
// A full local copy to click through: portal on :8790, the site on :8792. Codes and notices show at
// http://localhost:8790/dev/outbox. Reviewer sign-in: admin@cresoftware.test. Nothing leaves this machine.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { start } from './harness.mjs';

const t = await start({ port: 8790, aux: 8791, siteUrl: 'http://localhost:8792' });
// In this scratch copy only: switch on the links and the counter, as they will be at launch.
if (process.argv.includes('--seed')) { fs.writeFileSync(path.join(t.site, 'data/site.json'), '{"portal_url":"http://localhost:8790"}'); t.build(); }
const web = spawn('python3', ['-m', 'http.server', '8792', '--bind', '127.0.0.1', '--directory', t.site], { stdio: 'ignore' });
const dir = path.join(t.site, 'data/portal/approved');
const timer = setInterval(() => { if (fs.existsSync(dir) && fs.readdirSync(dir).some(f => f.endsWith('.json'))) { console.log(t.publish()); t.build(); t.git('add', '-A'); try { t.git('commit', '-qm', 'built'); } catch { /* nothing new */ } } }, 2000);
// Sample work, so there is something to review.
if (process.argv.includes('--seed')) {
  const { Client } = await import('./harness.mjs'); const c = new Client(t.base); await c.signIn('ann@spacebaseapp.com'); await c.call('POST', '/claims', { slug: 'spacebase' });
  const id = (await c.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' })).d.id, d = (await c.call('GET', '/requests/' + id)).d, s = await c.call('PUT', '/requests/' + id, { version: d.version, vendor_note: 'Sample edit for trying the review queue.', data: { ...d.data, tagline: 'Lease accounting and lease administration in one system.', headquarters: 'Austin, TX', short_description: 'The leading lease accounting platform, trusted by 500 customers.' } });
  await c.call('POST', `/requests/${id}/submit`, { version: s.d.version, attest: true }); await c.call('POST', '/listings/spacebase/requests', { topic: 'Include us in a guide', body: 'Could you look at us for the accounting and finance guide? Our docs: https://spacebaseapp.com' });
  // Sample numbers, so Analytics has something to draw.
  const rows = [], seen = [], pages = ['/categories/accounting-finance/', '/categories/property-management/', '/products/visuallease/'];
  for (let i = 200; i >= 0; i--) { const day = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), v = Math.max(0, Math.round(2 + 2 * Math.sin(i / 9) + (200 - i) / 45 + (i % 7 < 2 ? -2 : 1))); rows.push(`('spacebase','${day}',${v},${Math.max(0, Math.round(v / 4 + (i % 3) - 1))},${i < 30 && i % 4 === 0 ? 1 : 0})`); pages.forEach((p, k) => seen.push(`('${p}','${day}',${Math.max(0, v * (3 - k) + (i % 5))})`)); }
  t.d1('execute', 'cre-submissions', '--command', `INSERT INTO stats_daily (slug, day, views, clicks, badge) VALUES ${rows.join(',')}`);
  t.d1('execute', 'cre-submissions', '--command', `INSERT INTO stats_pages (path, day, views) VALUES ${seen.join(',')}`);
  // Plotzy, with the fuller picture: people against automated visits, sources, places and co-views.
  const P = new Client(t.base); await P.signIn('nathan@plotzy.ai'); await P.call('POST', '/claims', { slug: 'Plotzy' });
  const refs = JSON.parse(fs.readFileSync(path.join(t.site, 'data/portal/refs.json'), 'utf8')), peers = JSON.parse(fs.readFileSync(path.join(t.site, 'data/portal/peers.json'), 'utf8'));
  const on = refs.by.Plotzy.map(i => refs.pages[i]), pick = (a, i) => a[i % a.length], q = [], ins = (tb, cols, rows) => rows.length && q.push(`INSERT INTO ${tb} (${cols}) VALUES ${rows.join(',')}`);
  const dir = ['/categories/site-selection/', ...on.filter(x => /^\/(compare|guides|alternatives)\//.test(x))].slice(0, 6), others = [...(peers.p.Plotzy.sim || []), ...(peers.p.Plotzy.vs || []).map(x => x[0])], pagesSeen = on.filter(x => /^\/(compare|guides)\//.test(x)).slice(0, 5);
  const daily = [], from = [], geo = [], also = [], seen2 = [];
  for (let i = 120; i >= 0; i--) {
    const day = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), v = Math.max(1, Math.round(3 + 2 * Math.sin(i / 6) + (120 - i) / 30)), auto = Math.round(v * 1.6 + (i % 4)), quick = Math.round(v * 0.5);
    daily.push(`('Plotzy','${day}',${v},${Math.max(0, Math.round(v / 3 - (i % 2)))},${i % 9 === 0 ? 1 : 0},${v + auto + quick},${auto})`);
    const split = [['search:Google', 0.3], [pick(dir, i), 0.22], ['ai:ChatGPT', 0.14], [pick(dir, i + 1), 0.1], ['search:Bing', 0.06], ['ai:Perplexity', 0.05], ['social:LinkedIn', 0.04], ['own', 0.03], ['site:biggerpockets.com', 0.02], ['direct', 0.04]];
    const src = {}; for (const [k, w] of split) src[k] = (src[k] || 0) + Math.round(v * w + ((i + k.length) % 3 === 0 ? 1 : 0)); for (const [k, n] of Object.entries(src)) if (n) from.push(`('Plotzy','${day}','${k}',${n})`);
    for (const [cc, w] of [['US', 0.78], ['CA', 0.08], ['GB', 0.05], ['AU', 0.04], ['IN', 0.03], ['DE', 0.02]]) { const n = Math.round(v * w + (i % 5 === 0 && cc === 'GB' ? 1 : 0)); if (n) geo.push(`('Plotzy','${day}','${cc}',${n})`); }
    others.slice(0, 7).forEach((o, k) => { const n = Math.max(0, Math.round(v / (k + 2) - ((i + k) % 3 === 0 ? 1 : 0))); if (n) also.push(`('Plotzy','${day}','${o}',${n})`); });
    pagesSeen.forEach((pg, k) => { const n = Math.max(0, Math.round(v / (k + 2.5))); if (n) also.push(`('Plotzy','${day}','${pg}',${n})`); });
    on.slice(0, 40).forEach((pg, k) => seen2.push(`('${pg}','${day}',${Math.max(0, Math.round(v * (k < 3 ? 3 - k : 0.4)) + (i % 3))})`));
  }
  ins('stats_daily', 'slug, day, views, clicks, badge, loads, auto', daily); ins('stats_from', 'slug, day, src, views', from); ins('stats_geo', 'slug, day, cc, views', geo); ins('stats_also', 'slug, day, ref, n', also);
  for (const x of seen2) q.push(`INSERT INTO stats_pages (path, day, views) VALUES ${x} ON CONFLICT(path, day) DO UPDATE SET views = views + excluded.views`);
  const sqlFile = path.join(t.site, '..', 'seed.sql'); fs.writeFileSync(sqlFile, q.join(';\n') + ';\n'); t.d1('execute', 'cre-submissions', '--file', sqlFile, '--yes');
  const g = new Client(t.base); await g.signIn('jamie@gmail.com'); await g.call('POST', '/claims', { slug: 'iris', note: 'I run marketing for IRIS. My profile is on the team page.' });
  // Made-up accounts, visits and clicks, so the Signups tab has something to draw.
  const srcs = ['/products/yardi/', 'search:Google', '/guides/crm.html', 'direct', '/', 'ai:ChatGPT', '/categories/site-selection/', ''], U = [], PD = [], OUT = [], ago = i => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
  [70, 61, 55, 47, 40, 36, 31, 27, 24, 20, 17, 13, 9, 6, 4, 2].forEach((d, i) => { const at = Date.now() - d * 864e5, yes = i % 3 !== 1; U.push(`('00000000-0000-4000-8000-0000000000${String(10 + i)}','person${i + 1}@vendor${i + 1}.example',${at},${at},'${srcs[i % 8]}','${yes ? '2026-12-22' : ''}',${yes ? at : 'NULL'},${yes && i % 2 ? 1 : 0},${yes && i % 2 ? at : 'NULL'})`); });
  for (let i = 27; i >= 0; i--) srcs.slice(0, 7).forEach((x, k) => { if ((i + k) % 3 === 0) PD.push(`('${ago(i)}','visit','${x}',${1 + (k % 2)})`); if ((i + k) % 9 === 0) PD.push(`('${ago(i)}','code','${x}',1)`); });
  ['/guides/crm.html', '/compare/yardi-vs-appfolio/', '/alternatives/costar/'].forEach((x, k) => { for (let i = 0; i < 20; i += k + 2) OUT.push(`('spacebase','${ago(i)}','${x}',${3 - k})`); });
  t.d1('execute', 'cre-submissions', '--command', `INSERT INTO users (id, email, created_at, last_login_at, signup_from, terms_version, terms_at, marketing, marketing_at) VALUES ${U.join(',')}; INSERT OR REPLACE INTO portal_daily (day, step, src, n) VALUES ${PD.join(',')}; INSERT INTO stats_out (slug, day, path, clicks) VALUES ${OUT.join(',')}`);
  t.d1('execute', 'cre-submissions', '--command', "INSERT INTO submissions (id, tool_name, website, email, category, description, submitted_at) VALUES ('2026-11-30-sample','Sample Tool','https://sample-tool.example','ann@spacebaseapp.com','Property Management','A sample sent through the old form.','2026-11-30T09:00:00Z')");
}
setInterval(() => { try { t.d1('execute', 'cre-submissions', '--command', 'DELETE FROM rate_limits'); } catch { /* busy */ } }, 120e3);
console.log('Portal http://localhost:8790   Site http://localhost:8792');
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { clearInterval(timer); web.kill(); t.stop(); process.exit(0); });
