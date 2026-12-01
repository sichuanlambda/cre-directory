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
console.log('Portal http://localhost:8790   Site http://localhost:8792');
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { clearInterval(timer); web.kill(); t.stop(); process.exit(0); });
