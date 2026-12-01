// node workers/portal/test/preview.mjs
// A full local copy to click through: portal on :8790, the site on :8792. Codes and notices show at
// http://localhost:8790/dev/outbox. Reviewer sign-in: admin@cresoftware.test. Nothing leaves this machine.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { start } from './harness.mjs';

const t = await start({ siteUrl: 'http://localhost:8792' });
const web = spawn('python3', ['-m', 'http.server', '8792', '--bind', '127.0.0.1', '--directory', t.site], { stdio: 'ignore' });
const dir = path.join(t.site, 'data/portal/approved');
const timer = setInterval(() => { if (fs.existsSync(dir) && fs.readdirSync(dir).some(f => f.endsWith('.json'))) { console.log(t.publish()); t.build(); t.git('add', '-A'); try { t.git('commit', '-qm', 'built'); } catch { /* nothing new */ } } }, 2000);
// Sample work, so there is something to review.
if (process.argv.includes('--seed')) {
  const { Client } = await import('./harness.mjs'); const c = new Client(t.base); await c.signIn('ann@spacebaseapp.com'); await c.call('POST', '/claims', { slug: 'spacebase' });
  const id = (await c.call('POST', '/requests', { kind: 'edit', slug: 'spacebase' })).d.id, d = (await c.call('GET', '/requests/' + id)).d, s = await c.call('PUT', '/requests/' + id, { version: d.version, vendor_note: 'Sample edit for trying the review queue.', data: { ...d.data, tagline: 'Lease accounting and lease administration in one system.', headquarters: 'Austin, TX', short_description: 'The leading lease accounting platform, trusted by 500 customers.' } });
  await c.call('POST', `/requests/${id}/submit`, { version: s.d.version, attest: true }); await c.call('POST', '/listings/spacebase/requests', { topic: 'Include us in a guide', body: 'Could you look at us for the accounting and finance guide? Our docs: https://spacebaseapp.com' });
  const g = new Client(t.base); await g.signIn('jamie@gmail.com'); await g.call('POST', '/claims', { slug: 'iris', note: 'I run marketing for IRIS. My profile is on the team page.' });
  t.d1('execute', 'cre-submissions', '--command', "INSERT INTO submissions (id, tool_name, website, email, category, description, submitted_at) VALUES ('2026-11-30-sample','Sample Tool','https://sample-tool.example','ann@spacebaseapp.com','Property Management','A sample sent through the old form.','2026-11-30T09:00:00Z')");
}
setInterval(() => { try { t.d1('execute', 'cre-submissions', '--command', 'DELETE FROM rate_limits'); } catch { /* busy */ } }, 120e3);
console.log('Portal http://localhost:8790   Site http://localhost:8792');
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { clearInterval(timer); web.kill(); t.stop(); process.exit(0); });
