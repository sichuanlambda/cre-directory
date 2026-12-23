// Runs the real worker locally against a scratch copy of the repo, with a stand-in GitHub API.
// Nothing here touches the network services, the live database or the real repository.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The database commands block this process for seconds, long enough for the server to close an idle
// connection. Let that close be seen before the next request, so it never goes out on a dead socket.
const rawFetch = globalThis.fetch;
globalThis.fetch = async (...a) => { await new Promise(r => setTimeout(r, 10)); await new Promise(r => setImmediate(r)); return rawFetch(...a); };

export const PORTAL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.join(PORTAL, '..', '..');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

const freePort = () => new Promise((ok, no) => { const s = net.createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const taken = port => new Promise(ok => { const s = net.createServer(); s.once('error', () => ok(true)); s.listen(port, '127.0.0.1', () => s.close(() => ok(false))); });

// Without ports it picks free ones, so two runs never share a server.
export async function start({ port, aux, siteUrl = 'http://127.0.0.1:8763' } = {}) {
  port ||= await freePort(); aux ||= await freePort();
  for (const p of [port, aux]) if (await taken(p)) throw new Error(`Port ${p} is in use. Stop the other server first.`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cre-portal-')), site = path.join(tmp, 'site');
  fs.cpSync(REPO, site, { recursive: true, filter: f => !/(^|\/)(\.git|node_modules|\.wrangler|\.dev\.vars)(\/|$)/.test(path.relative(REPO, f)) });
  git(site, 'init', '-q', '-b', 'main'); git(site, 'config', 'user.email', 't@example.test'); git(site, 'config', 'user.name', 'test'); git(site, 'add', '-A'); git(site, 'commit', '-qm', 'start');
  const gh = { fail: 0, blobs: new Map(), trees: new Map(), commits: new Map(), messages: [], raced: 0 };
  let n = 0; const sha = () => (++n).toString(16).padStart(40, 'a');
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), send = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname.startsWith('/data/')) { const f = path.join(site, 'data/portal', path.normalize(u.pathname.slice(6))); if (!fs.existsSync(f)) return send(404, {}); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(fs.readFileSync(f)); }
    if (u.pathname.startsWith('/vendor-')) { res.writeHead(u.pathname === '/vendor-broken' ? 500 : 200, { 'Content-Type': 'text/html' }); return res.end(`<html><body>Hi ${u.pathname === '/vendor-with' ? `<a href="${siteUrl}/products/tactic/"><img src="${siteUrl}/badges/tactic.svg"></a>` : `<a href="${siteUrl}/products/tacticless/">no</a>`}</body></html>`); }
    const body = await new Promise(r => { const c = []; req.on('data', x => c.push(x)); req.on('end', () => r(c.length ? JSON.parse(Buffer.concat(c)) : {})); });
    const p = u.pathname.replace(/^\/gh\/repos\/[^/]+\/[^/]+/, '');
    if (gh.fail) return send(500, {});
    if (p === '') return send(200, { permissions: { push: true } });
    if (p.startsWith('/contents/')) return send(fs.existsSync(path.join(site, p.slice(10))) ? 200 : 404, {});
    if (p === '/git/blobs') { const s = sha(); gh.blobs.set(s, Buffer.from(body.content, 'base64')); return send(201, { sha: s }); }
    if (p === '/git/ref/heads/main') return send(200, { object: { sha: git(site, 'rev-parse', 'HEAD') } });
    if (p.startsWith('/git/commits/')) return send(200, { tree: { sha: 'base' } });
    if (p === '/git/trees') { const s = sha(); gh.trees.set(s, body.tree); return send(201, { sha: s }); }
    if (p === '/git/commits') { const s = sha(); gh.commits.set(s, body); return send(201, { sha: s }); }
    if (p === '/git/refs/heads/main') {
      if (gh.raced > 0) { gh.raced--; return send(422, {}); }
      const c = gh.commits.get(body.sha); gh.messages.push(c.message);
      for (const t of gh.trees.get(c.tree)) { const f = path.join(site, t.path); if (t.sha === null) { fs.unlinkSync(f); continue; } fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, gh.blobs.get(t.sha)); }
      git(site, 'add', '-A'); git(site, 'commit', '-qm', c.message); return send(200, {});
    }
    send(404, {});
  });
  await new Promise(r => server.listen(aux, '127.0.0.1', r));
  const work = path.join(tmp, 'worker');
  fs.cpSync(PORTAL, work, { recursive: true, filter: f => !/(\.wrangler|node_modules|\.dev\.vars)/.test(path.relative(PORTAL, f)) });
  fs.writeFileSync(path.join(work, '.dev.vars'), [`AUTH_SECRET=${'x'.repeat(40)}`, 'ADMIN_EMAILS=admin@cresoftware.test', 'DEV=1', 'GITHUB_TOKEN=local', `DATA_BASE=http://127.0.0.1:${aux}/data`, `GITHUB_API=http://127.0.0.1:${aux}/gh`, `SITE=${siteUrl}`].join('\n') + '\n');
  // CLOUDFLARE_CF_FETCH_ENABLED=false gives every request the same placeholder network details. Otherwise
  // wrangler uses the machine's own, and on a cloud test runner every visit would look automated.
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' }, persist = path.join(tmp, 'state');
  // The local database is shared with the running dev server; wrangler now and then fails with an internal error, so retry.
  const d1 = (...a) => { for (let i = 0; ; i++) { try { return execFileSync('npx', ['wrangler', 'd1', ...a, '--local', '--persist-to', persist], { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }); } catch (e) { if (i >= 2 || !/internal error/i.test(String(e.stderr) + e.message)) throw e; } } };
  d1('execute', 'cre-submissions', '--file', path.join(REPO, 'workers/schema.sql'), '--yes');
  d1('migrations', 'apply', 'cre-submissions');
  const child = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(port), '--persist-to', persist, '--test-scheduled'], { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const log = []; child.stdout.on('data', x => log.push(String(x))); child.stderr.on('data', x => log.push(String(x)));
  const base = `http://localhost:${port}`;
  for (let i = 0; ; i++) { try { if ((await fetch(base)).ok) break; } catch { /* starting */ } if (i > 120) throw new Error('worker did not start\n' + log.join('').slice(-3000)); await new Promise(r => setTimeout(r, 500)); }
  const stop = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } server.close(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); };
  // Never leave a server behind, even when the run is cut short.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => { stop(); process.exit(1); });
  return {
    base, site, gh, aux, stop, git: (...a) => git(site, ...a), log, d1, sql: s => JSON.parse(d1('execute', 'cre-submissions', '--json', '--command', s))[0].results,
    publish() { const o = execFileSync('node', ['scripts/portal-apply.mjs'], { cwd: site, encoding: 'utf8' }); return o; },
    build() { return execFileSync('node', ['scripts/build.js'], { cwd: site, encoding: 'utf8', maxBuffer: 1 << 28 }); },
  };
}
export class Client {
  constructor(base) { this.base = base; this.cookie = ''; }
  async call(method, p, body, { origin = this.base, raw, type, headers = {} } = {}) {
    const r = await fetch(this.base + '/api' + p, { method, headers: { ...(this.cookie ? { Cookie: this.cookie } : {}), ...(method !== 'GET' && origin ? { Origin: origin } : {}), ...(raw ? { 'Content-Type': type || 'image/png' } : body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: raw || (body ? JSON.stringify(body) : undefined) });
    const set = r.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { status: r.status, d, headers: r.headers };
  }
  async signIn(email, { terms = true } = {}) {
    const { d } = await this.call('POST', '/auth/code', { email });
    const box = await (await fetch(this.base + '/dev/outbox')).json();
    const code = /code is (\d{6})/.exec(box.find(m => m.recipient === email.toLowerCase() && /code/.test(m.subject)).body)[1];
    const r = await this.call('POST', '/auth/verify', { challenge: d.challenge, code });
    if (terms && r.status === 200) { const { d: m } = await this.call('GET', '/me'); if (!m.user.agreed) await this.call('POST', '/me/terms', { version: m.terms.version, agree: true }); }
    return r;
  }
}
