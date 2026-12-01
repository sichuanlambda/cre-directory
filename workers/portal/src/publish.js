import { HttpError } from './util.js';

// One commit with the approved change and its images. The Build workflow then merges it into
// products.json (scripts/portal-apply.mjs) and rebuilds the site.
async function gh(env, method, path, body) {
  const r = await fetch(`${env.GITHUB_API || 'https://api.github.com'}/repos/${env.REPO}${path}`, {
    method, headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, 'User-Agent': 'cre-portal', Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) { const e = new Error(`GitHub ${method} ${path} ${r.status}`); e.status = r.status; throw e; }
  return r.json();
}
const b64 = bytes => { let s = ''; const u = new Uint8Array(bytes); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };

export async function fileExists(env, path) {
  try { await gh(env, 'GET', `/contents/${path}?ref=${env.BRANCH}`); return true; } catch (e) { if (e.status === 404) return false; throw e; }
}
export async function repoAccess(env) {
  if (!env.GITHUB_TOKEN) return 'missing';
  try { const r = await gh(env, 'GET', ''); return r.permissions?.push === false ? 'read only' : 'ok'; } catch (e) { return `error ${e.status || ''}`.trim(); }
}
export async function commitFiles(env, message, files) {
  if (!env.GITHUB_TOKEN) throw new HttpError(503, 'Publishing is not set up yet.');
  const tree = [];
  for (const f of files) {
    if (f.remove) { tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null }); continue; }
    const blob = await gh(env, 'POST', '/git/blobs', { content: b64(typeof f.content === 'string' ? new TextEncoder().encode(f.content) : f.content), encoding: 'base64' });
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  // Other commits land on main often (new submissions), so retry on top of the new head.
  for (let i = 0; ; i++) {
    const head = (await gh(env, 'GET', `/git/ref/heads/${env.BRANCH}`)).object.sha;
    const base = (await gh(env, 'GET', `/git/commits/${head}`)).tree.sha;
    const t = await gh(env, 'POST', '/git/trees', { base_tree: base, tree });
    const c = await gh(env, 'POST', '/git/commits', { message, tree: t.sha, parents: [head] });
    try { await gh(env, 'PATCH', `/git/refs/heads/${env.BRANCH}`, { sha: c.sha, force: false }); return c.sha; } catch (e) { if (i >= 3 || ![409, 422].includes(e.status)) throw e; }
  }
}
