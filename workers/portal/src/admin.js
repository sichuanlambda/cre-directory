import { HttpError, json, now, id, audit, isLocal, MIN } from './util.js';
import { notify } from './mail.js';
import * as data from './data.js';
import { commitFiles } from './publish.js';
import { syncPublished, uploadsFor } from './vendor.js';
import { FIELD_KEYS, checkListing, checkField, diff, emailProvesDomain, hostOf, reviewFlags, same, slugify, validSlug } from '../shared/listing.mjs';

const text = (v, max) => String(v ?? '').trim().slice(0, max);

export async function queue(env, request) {
  await syncPublished(env, isLocal(env, request)).catch(e => console.log('sync', e.message));
  const list = where => env.DB.prepare(`SELECT r.id, r.kind, r.slug, r.status, r.version, r.data, r.submitted_at, r.decided_at, r.reviewer_note, u.email FROM change_requests r LEFT JOIN users u ON u.id = r.user_id WHERE ${where}`).all()
    .then(x => x.results.map(r => ({ ...r, data: undefined, title: JSON.parse(r.data).title })));
  const [open, recent, claims] = await Promise.all([
    list("r.status IN ('submitted','approving','approved','failed') ORDER BY r.status = 'submitted' DESC, r.submitted_at LIMIT 100"),
    list("r.status IN ('published','rejected','changes_requested') AND r.decided_at IS NOT NULL ORDER BY r.decided_at DESC LIMIT 25"),
    env.DB.prepare("SELECT a.id, a.slug, a.note, a.created_at, u.email, u.name FROM listing_access a JOIN users u ON u.id = a.user_id WHERE a.status = 'pending' ORDER BY a.created_at LIMIT 100").all(),
  ]);
  return json({ open, recent, claims: claims.results });
}

async function load(env, rid) {
  const r = await env.DB.prepare('SELECT r.*, u.email, u.name, u.status AS user_status FROM change_requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ?').bind(String(rid)).first();
  if (!r || r.status === 'draft') throw new HttpError(404, 'Not found.');
  return { ...r, base: r.base && JSON.parse(r.base), data: JSON.parse(r.data) };
}
export async function show(env, rid) {
  const r = await load(env, rid), host = hostOf(r.data.url);
  const keys = r.kind === 'edit' ? diff(r.base, r.data) : FIELD_KEYS;
  const [uploads, created, idx] = await Promise.all([uploadsFor(env, r.id), r.kind === 'new' ? data.domainCreated(host) : null, data.index(env)]);
  const flags = reviewFlags({ kind: r.kind, base: r.base, next: r.data, keys, email: r.email || '' });
  if (r.kind === 'new') {
    const months = created && (Date.now() - Date.parse(created)) / (30.4 * 24 * 60 * MIN);
    flags.unshift(created ? (months < 12 ? `Domain is under a year old (registered ${created}).` : `Domain registered ${created}.`) : 'Could not read the domain registration date; check WHOIS.');
    for (const p of idx.filter(p => p.domain === host || p.title.toLowerCase() === r.data.title.toLowerCase())) flags.unshift(`Possible duplicate of ${p.title} (/products/${p.slug}/).`);
  }
  return json({ id: r.id, kind: r.kind, slug: r.slug || slugify(r.data.title), status: r.status, version: r.version, base: r.base, data: r.data, keys, flags, uploads, vendor_note: r.vendor_note, reviewer_note: r.reviewer_note, email: r.email, name: r.name, user_id: r.user_id, commit_sha: r.commit_sha, review: r.review && JSON.parse(r.review) });
}

export async function decide(env, request, admin, rid, body) {
  const r = await load(env, rid), local = isLocal(env, request), msg = text(body.note, 2000);
  if (!['submitted', 'failed'].includes(r.status) && !(r.status === 'approving' && now() - r.updated_at > 5 * MIN)) throw new HttpError(409, 'Someone has already handled this one.');
  // The exact version that was on screen, so nothing can be swapped in after the review.
  if (Number(body.version) !== r.version) throw new HttpError(409, 'This changed after you opened it. Reload and look again.');
  const set = (status, extra = '', ...args) => env.DB.prepare(`UPDATE change_requests SET status = ?, updated_at = ? ${extra} WHERE id = ? AND version = ? AND status = ?`).bind(status, now(), ...args, r.id, r.version, r.status).run();

  if (body.action === 'changes' || body.action === 'reject') {
    if (msg.length < 5) throw new HttpError(400, 'Write a short note; it is sent to the vendor.');
    const status = body.action === 'reject' ? 'rejected' : 'changes_requested';
    const u = await set(status, ', reviewer_note = ?, decided_at = ?, decided_by = ?', msg, now(), admin.email);
    if (!u.meta.changes) throw new HttpError(409, 'Someone has already handled this one.');
    await audit(env, admin.id, status, r.id, msg);
    if (r.email) await notify(env, local, r.email, status === 'rejected' ? `About your ${r.data.title} submission` : `A change is needed on ${r.data.title}`,
      `Hi,\n\n${status === 'rejected' ? `We are not able to publish your submission for ${r.data.title}.` : `We looked at ${r.data.title} and need a change before it can go live.`}\n\n${msg}\n\n${status === 'rejected' ? '' : `Sign in to update it: ${new URL(request.url).origin}\n\n`}CRE Software Directory`);
    return json({ ok: true });
  }
  if (body.action !== 'approve') throw new HttpError(400, 'Unknown action.');

  let next = r.data, slug = r.slug;
  if (body.data) {
    const edited = Object.fromEntries(FIELD_KEYS.map(k => [k, Object.hasOwn(body.data, k) ? body.data[k] : r.data[k]]));
    next = { ...r.data, ...edited };
  }
  const review = { confirmed: body.confirmed === true, independent_source: '', pros: [], cons: [] };
  if (r.kind === 'new') {
    const src = checkField('url', body.independent_source);
    if (src.errors.length || !src.value) throw new HttpError(400, 'Add the https:// address of an independent source.');
    if (hostOf(src.value) === hostOf(next.url) || hostOf(src.value).endsWith('.' + hostOf(next.url))) throw new HttpError(400, 'The independent source must not be the vendor\'s own site.');
    review.independent_source = src.value;
    for (const k of ['pros', 'cons']) {
      review[k] = (Array.isArray(body[k]) ? body[k] : []).map(x => text(x, 220)).filter(Boolean);
      if (review[k].length < 2) throw new HttpError(400, `Write at least two ${k}. They stay editorial.`);
      if (review[k].some(x => /[<>`]/.test(x))) throw new HttpError(400, `${k} cannot contain < > or backticks.`);
    }
    slug = slugify(next.title);
    if (!validSlug(slug)) throw new HttpError(400, 'The product name does not make a usable page address.');
    if ((await data.index(env, true)).some(p => p.slug === slug)) throw new HttpError(409, `There is already a page at /products/${slug}/.`);
  }
  if (!review.confirmed) throw new HttpError(400, 'Confirm that you checked this against the vendor\'s site.');

  let keys = FIELD_KEYS;
  if (r.kind === 'edit') {
    const live = (await data.listing(env, slug, true)).data;
    const moved = diff(r.base, next).filter(k => !same(live[k], r.base[k]));
    if (moved.length) {
      const mine = diff(r.base, r.data), rebased = { ...live, ...Object.fromEntries(mine.map(k => [k, r.data[k]])) };
      await env.DB.prepare('UPDATE change_requests SET base = ?, data = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').bind(JSON.stringify(live), JSON.stringify(rebased), now(), r.id, r.version).run();
      throw new HttpError(409, 'The live listing changed since this was submitted. Reload to see the new comparison.');
    }
    keys = diff(r.base, next);
  }
  const c = checkListing(next, keys, r.base);
  if (!c.ok) throw new HttpError(400, 'Some fields need fixing.', { errors: c.errors });
  next = { ...next, ...c.value };
  const { results: images } = await env.DB.prepare('SELECT * FROM uploads WHERE request_id = ? ORDER BY created_at').bind(r.id).all();
  if (!keys.length && !images.length) throw new HttpError(400, 'Nothing is left to publish.');

  // A fresh id per attempt, so a retry is never confused with an earlier outcome.
  const pub = id();
  const taken = await set('approving', ', data = ?, slug = ?, publish_id = ?', JSON.stringify(next), slug, pub);
  if (!taken.meta.changes) throw new HttpError(409, 'Someone has already handled this one.');
  // No names, emails or notes: this file is committed to a public repo.
  const change = { id: pub, kind: r.kind, slug, approved_at: new Date().toISOString(), fields: Object.fromEntries(keys.map(k => [k, r.kind === 'edit' ? { from: r.base[k] ?? null, to: next[k] ?? null } : { to: next[k] ?? null }])) };
  if (r.kind === 'new') Object.assign(change, { pros: review.pros, cons: review.cons });
  const files = [], short = pub.slice(0, 8);
  let n = 0;
  for (const x of images) {
    const name = x.kind === 'logo' ? `img/logos/${slug}-${short}.${x.ext}` : `img/screenshots/${slug}/v-${short}-${++n}.${x.ext}`;
    files.push({ path: name, content: new Uint8Array(x.bytes) });
    if (x.kind === 'logo') change.logo = '/' + name; else (change.screenshots ||= []).push({ src: '/' + name, caption: x.caption || `${next.title} screenshot supplied by the vendor` });
  }
  files.push({ path: `data/portal/approved/${pub}.json`, content: JSON.stringify(change, null, 2) + '\n' });
  let sha;
  try { sha = await commitFiles(env, `Vendor ${r.kind === 'new' ? 'listing' : 'update'}: ${next.title.replace(/[\r\n]/g, ' ')}`, files); } catch (e) {
    await env.DB.prepare("UPDATE change_requests SET status = ?, data = ?, slug = ?, updated_at = ? WHERE id = ? AND status = 'approving'").bind(r.status === 'failed' ? 'failed' : 'submitted', JSON.stringify(r.data), r.slug, now(), r.id).run();
    console.log('publish failed', e.message);
    throw e instanceof HttpError ? e : new HttpError(502, 'GitHub did not accept the commit, so nothing was published. Try again.');
  }
  await env.DB.prepare("UPDATE change_requests SET status = 'approved', commit_sha = ?, review = ?, reviewer_note = ?, decided_at = ?, decided_by = ?, updated_at = ? WHERE id = ? AND status = 'approving'")
    .bind(sha, JSON.stringify(review), msg, now(), admin.email, now(), r.id).run();
  await audit(env, admin.id, 'approve', r.id, sha);
  // A new listing's submitter keeps it only if their email proves the domain; otherwise we decide.
  if (r.kind === 'new' && r.user_id) await env.DB.prepare("INSERT INTO listing_access (id, user_id, slug, status, method, note, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING")
    .bind(id(), r.user_id, slug, emailProvesDomain(r.email, hostOf(next.url)) ? 'approved' : 'pending', 'submitted', 'Submitted the original listing.', now()).run();
  return json({ ok: true, commit: sha });
}

export async function decideClaim(env, request, admin, cid, body) {
  if (!['approve', 'deny'].includes(body.action)) throw new HttpError(400, 'Unknown action.');
  const a = await env.DB.prepare("UPDATE listing_access SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending' RETURNING user_id, slug").bind(body.action === 'approve' ? 'approved' : 'denied', now(), admin.email, String(cid)).first();
  if (!a) throw new HttpError(409, 'Someone has already handled this one.');
  await audit(env, admin.id, 'claim_' + body.action, a.slug, a.user_id);
  const u = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(a.user_id).first();
  if (u) await notify(env, isLocal(env, request), u.email, `Your request to manage ${a.slug}`, body.action === 'approve'
    ? `Hi,\n\nYou can now edit this listing:\n${env.SITE}/products/${a.slug}/\n\nSign in to start: ${new URL(request.url).origin}\nWe review every change before it goes live.\n\nCRE Software Directory`
    : `Hi,\n\nWe could not confirm that you work with this company, so we have not given access to the listing.${text(body.note, 500) ? `\n\n${text(body.note, 500)}` : ''}\n\nCRE Software Directory`);
  return json({ ok: true });
}
export async function block(env, admin, uid) {
  const u = await env.DB.prepare('SELECT id, email FROM users WHERE id = ?').bind(String(uid)).first();
  if (!u) throw new HttpError(404, 'Not found.');
  if (u.id === admin.id) throw new HttpError(400, 'You cannot block yourself.');
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET status = 'blocked' WHERE id = ?").bind(u.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
    env.DB.prepare("UPDATE change_requests SET status = 'rejected', reviewer_note = 'Account closed.', decided_at = ?, decided_by = ? WHERE user_id = ? AND status IN ('draft','submitted','changes_requested')").bind(now(), admin.email, u.id),
    env.DB.prepare("UPDATE listing_access SET status = 'denied' WHERE user_id = ?").bind(u.id),
  ]);
  await audit(env, admin.id, 'block', u.id);
  return json({ ok: true });
}
