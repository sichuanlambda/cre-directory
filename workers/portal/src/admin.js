import { HttpError, json, now, id, audit, isLocal, MIN, DAY } from './util.js';
import { notify, admins } from './mail.js';
import * as data from './data.js';
import { commitFiles, fileExists, repoAccess } from './publish.js';
import { syncPublished, uploadsFor, adoptWork, carryOver, note as cleanNote } from './vendor.js';
import { FIELDS, FIELD_KEYS, checkListing, checkField, diff, emailProvesDomain, hostOf, reviewFlags, same, slugify, validSlug } from '../shared/listing.mjs';

const text = (v, max) => String(v ?? '').trim().slice(0, max);

export async function queue(env, request) {
  await syncPublished(env, isLocal(env, request)).catch(e => console.log('sync', e.message));
  const list = where => env.DB.prepare(`SELECT r.id, r.kind, r.slug, r.status, r.version, r.data, r.submitted_at, r.decided_at, r.reviewer_note, u.email, (SELECT COUNT(*) FROM audit_log l WHERE l.target = r.id AND l.action = 'update') AS updates FROM change_requests r LEFT JOIN users u ON u.id = r.user_id WHERE ${where}`).all()
    .then(x => x.results.map(r => ({ ...r, data: undefined, title: JSON.parse(r.data).title })));
  const [open, recent, claims, asks, old, stats] = await Promise.all([
    list("r.status IN ('submitted','approving','approved','failed') ORDER BY r.status = 'submitted' DESC, r.submitted_at LIMIT 100"),
    list("r.status IN ('published','rejected','changes_requested') AND r.decided_at IS NOT NULL ORDER BY r.decided_at DESC LIMIT 25"),
    env.DB.prepare("SELECT a.id, a.slug, a.note, a.created_at, u.email, u.name FROM listing_access a JOIN users u ON u.id = a.user_id WHERE a.status = 'pending' ORDER BY a.created_at LIMIT 100").all(),
    env.DB.prepare("SELECT e.*, u.email FROM editorial_requests e LEFT JOIN users u ON u.id = e.user_id WHERE e.status = 'open' ORDER BY e.created_at LIMIT 100").all(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = 'pending'").first().catch(() => ({ n: 0 })),
    env.DB.prepare("SELECT SUM(status = 'published') AS published, SUM(status = 'rejected') AS rejected, AVG(CASE WHEN decided_at IS NOT NULL AND submitted_at IS NOT NULL THEN decided_at - submitted_at END) AS avg_ms FROM change_requests WHERE decided_at > ?").bind(now() - 30 * DAY).first(),
  ]);
  return json({ open, recent, claims: claims.results, asks: asks.results, old: old.n, stats });
}

async function load(env, rid) {
  const r = await env.DB.prepare('SELECT r.*, u.email, u.name, u.status AS user_status FROM change_requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ?').bind(String(rid)).first();
  if (!r || r.status === 'draft') throw new HttpError(404, 'Not found.');
  return { ...r, base: r.base && JSON.parse(r.base), data: JSON.parse(r.data) };
}
export async function show(env, rid) {
  const r = await load(env, rid), host = hostOf(r.data.url);
  const keys = r.kind === 'edit' ? diff(r.base, r.data) : FIELD_KEYS;
  const [uploads, created, idx, live, messages, events, others] = await Promise.all([uploadsFor(env, r.id), r.kind === 'new' ? data.domainCreated(host) : null, data.index(env), r.slug && r.kind === 'edit' ? data.listing(env, r.slug).catch(() => null) : null,
    env.DB.prepare('SELECT m.author, m.body, m.at, u.email FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.request_id = ? ORDER BY m.at').bind(r.id).all(),
    env.DB.prepare('SELECT action, at, detail FROM audit_log WHERE target = ? ORDER BY at').bind(r.id).all(),
    r.user_id ? env.DB.prepare('SELECT status, COUNT(*) AS n FROM change_requests WHERE user_id = ? GROUP BY status').bind(r.user_id).all() : { results: [] }]);
  const flags = reviewFlags({ kind: r.kind, base: r.base, next: r.data, keys, email: r.email || '' });
  if (r.kind === 'new') {
    const months = created && (Date.now() - Date.parse(created)) / (30.4 * 24 * 60 * MIN);
    flags.unshift(created ? (months < 12 ? `Domain is under a year old (registered ${created}).` : `Domain registered ${created}.`) : 'Could not read the domain registration date; check WHOIS.');
    for (const p of idx.filter(p => p.domain === host || p.title.toLowerCase() === r.data.title.toLowerCase())) flags.unshift(`Possible duplicate of ${p.title} (/products/${p.slug}/).`);
  }
  return json({ id: r.id, kind: r.kind, slug: r.slug || slugify(r.data.title), status: r.status, version: r.version, base: r.base, data: r.data, keys, flags, uploads, vendor_note: r.vendor_note, reviewer_note: r.reviewer_note, internal_note: r.internal_note, editing: !!r.work, proof: emailProvesDomain(r.email || '', host), submitted_at: r.submitted_at, messages: messages.results, events: events.results, others: others.results, live: live && { logo: live.logo, screenshots: live.screenshots || [], pros: live.pros || [], cons: live.cons || [] }, email: r.email, name: r.name, user_id: r.user_id, commit_sha: r.commit_sha, review: r.review && JSON.parse(r.review) });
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
    // Unsent edits become the vendor's next draft, so they carry on from their latest words.
    const u = await set(status, ", reviewer_note = ?, decided_at = ?, decided_by = ?, data = CASE WHEN ? AND work IS NOT NULL THEN json_extract(work, '$.data') ELSE data END, vendor_note = CASE WHEN ? AND work IS NOT NULL THEN json_extract(work, '$.vendor_note') ELSE vendor_note END, work = NULL, work_version = work_version + 1", msg, now(), admin.email, status === 'changes_requested' ? 1 : 0, status === 'changes_requested' ? 1 : 0);
    if (!u.meta.changes) throw new HttpError(409, 'Someone has already handled this one.');
    await env.DB.batch(adoptWork(env, r.id));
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
  const review = { confirmed: body.confirmed === true, independent_source: '', pros: [], cons: [], declined: [] };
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
    // Publish only the ticked fields; the rest stay as they are on the live listing.
    if (Array.isArray(body.accept)) {
      review.declined = keys.filter(k => !body.accept.includes(k)).map(k => FIELDS[k].label);
      keys = keys.filter(k => body.accept.includes(k));
      next = { ...r.base, ...Object.fromEntries(keys.map(k => [k, next[k]])) };
    }
  }
  const c = checkListing(next, keys, r.base);
  if (!c.ok) throw new HttpError(400, 'Some fields need fixing.', { errors: c.errors });
  next = { ...next, ...c.value };
  let { results: images } = await env.DB.prepare('SELECT * FROM uploads WHERE request_id = ? AND staged = 0 ORDER BY created_at').bind(r.id).all();
  if (Array.isArray(body.images)) { if (images.some(x => !body.images.includes(x.id))) review.declined.push('Some images'); images = images.filter(x => body.images.includes(x.id)); }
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
  // Read after the status changed, so an autosave that landed mid-approval is not lost.
  const latest = await env.DB.prepare('SELECT work FROM change_requests WHERE id = ?').bind(r.id).first();
  const draft = await carryOver(env, r, latest?.work ? JSON.parse(latest.work) : null, next, slug);
  await env.DB.prepare('UPDATE change_requests SET work = NULL WHERE id = ?').bind(r.id).run();
  // A new listing's submitter manages it if their email proves the domain, or if the reviewer says so.
  if (r.kind === 'new' && r.user_id) await env.DB.prepare("INSERT INTO listing_access (id, user_id, slug, status, method, note, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING")
    .bind(id(), r.user_id, slug, emailProvesDomain(r.email, hostOf(next.url)) || body.grant === true ? 'approved' : 'pending', 'submitted', 'Submitted the original listing.', now()).run();
  if (review.declined.length && r.email) await notify(env, local, r.email, `Your ${next.title} update was approved in part`, `Hi,\n\nWe approved your update, apart from: ${review.declined.join(', ')}.\n${msg ? `\n${msg}\n` : ''}\nYou can reply or send another change: ${new URL(request.url).origin}/#r/${r.id}\n\nCRE Software Directory`);
  return json({ ok: true, commit: sha, declined: review.declined, draft });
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
    env.DB.prepare('DELETE FROM reader_sessions WHERE user_id = ?').bind(u.id),
    env.DB.prepare("UPDATE change_requests SET status = 'rejected', reviewer_note = 'Account closed.', decided_at = ?, decided_by = ? WHERE user_id = ? AND status IN ('draft','submitted','changes_requested')").bind(now(), admin.email, u.id),
    env.DB.prepare("UPDATE listing_access SET status = 'denied' WHERE user_id = ?").bind(u.id),
  ]);
  await audit(env, admin.id, 'block', u.id);
  return json({ ok: true });
}

export async function unblock(env, admin, uid) {
  const u = await env.DB.prepare("UPDATE users SET status = 'active' WHERE id = ? AND status = 'blocked' RETURNING id").bind(String(uid)).first();
  if (!u) throw new HttpError(404, 'Not found.');
  await audit(env, admin.id, 'unblock', u.id);
  return json({ ok: true });
}
export async function internalNote(env, rid, body) {
  const u = await env.DB.prepare("UPDATE change_requests SET internal_note = ? WHERE id = ? AND status != 'draft'").bind(cleanNote(body.internal_note, 4000), String(rid)).run();
  if (!u.meta.changes) throw new HttpError(404, 'Not found.');
  return json({ ok: true });
}
export async function message(env, request, admin, rid, body) {
  const r = await load(env, rid), text2 = cleanNote(body.body, 2000);
  if (text2.length < 2) throw new HttpError(400, 'Write a message first.');
  if (!r.email) throw new HttpError(409, 'That account was deleted.');
  await env.DB.prepare("INSERT INTO messages (id, request_id, author, user_id, body, at) VALUES (?,?,'reviewer',?,?,?)").bind(id(), r.id, admin.id, text2, now()).run();
  await notify(env, isLocal(env, request), r.email, `A question about ${r.data.title}`, `Hi,\n\n${text2}\n\nReply here: ${new URL(request.url).origin}/#r/${r.id}\n\nCRE Software Directory`);
  return json({ ok: true });
}
export async function decideAsk(env, request, admin, aid, body) {
  const reply = cleanNote(body.reply, 2000);
  if (!['done', 'declined'].includes(body.action)) throw new HttpError(400, 'Unknown action.');
  if (reply.length < 5) throw new HttpError(400, 'Write a short reply; it is sent to the vendor.');
  const a = await env.DB.prepare("UPDATE editorial_requests SET status = ?, reply = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'open' RETURNING user_id, slug, topic").bind(body.action, reply, now(), admin.email, String(aid)).first();
  if (!a) throw new HttpError(409, 'Someone has already handled this one.');
  await audit(env, admin.id, 'editorial_' + body.action, a.slug);
  const u = a.user_id && await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(a.user_id).first();
  if (u) await notify(env, isLocal(env, request), u.email, `About your request: ${a.topic}`, `Hi,\n\n${reply}\n\n${env.SITE}/products/${a.slug}/\n\nCRE Software Directory`);
  return json({ ok: true });
}

/* ---- submissions from the old public form ---- */
export async function legacy(env) {
  const [{ results }, idx] = await Promise.all([
    env.DB.prepare("SELECT id, tool_name, website, email, category, description, pricing, relationship, notes, submitted_at FROM submissions WHERE status = 'pending' ORDER BY submitted_at DESC LIMIT 200").all().catch(() => ({ results: [] })), data.index(env)]);
  return json(results.map(s => { const h = hostOf(s.website), hit = idx.find(p => p.domain === h); return { ...s, listed: hit ? { slug: hit.slug, title: hit.title } : null, proof: emailProvesDomain(s.email, h) }; }));
}
export async function decideLegacy(env, request, admin, sid, body) {
  const s = await env.DB.prepare("SELECT * FROM submissions WHERE id = ? AND status = 'pending'").bind(String(sid)).first();
  if (!s) throw new HttpError(409, 'Someone has already handled this one.');
  if (body.action === 'invite') {
    await notify(env, isLocal(env, request), s.email, `Finish your ${String(s.tool_name).replace(/\s+/g, ' ').slice(0, 60)} submission`, `Hi,\n\nThanks for submitting ${String(s.tool_name).slice(0, 60)}. You can now finish and manage your listing yourself. What you sent is already filled in:\n\n${new URL(request.url).origin}/?draft=${encodeURIComponent(s.id)}\n\nSign in with this email address. We review everything before it goes live.\n\nCRE Software Directory`);
    await audit(env, admin.id, 'legacy_invite', s.id);
    return json({ ok: true });
  }
  if (!['reject', 'done'].includes(body.action)) throw new HttpError(400, 'Unknown action.');
  const reason = cleanNote(body.reason, 300), slug = String(body.slug || '');
  if (body.action === 'reject' && reason.length < 5) throw new HttpError(400, 'Add a short reason. It is saved in the public repo.');
  if (body.action === 'done' && !(await data.index(env)).some(p => p.slug === slug)) throw new HttpError(400, 'Enter the address of the listing it became.');
  const status = body.action === 'reject' ? 'rejected' : 'processed', day = new Date().toISOString().slice(0, 10);
  // Keep the repo's own queue in step. The public copy never has the email.
  const from = `data/submissions/pending/${s.id}.json`;
  if (/^[\w-]{1,120}$/.test(s.id) && env.GITHUB_TOKEN && await fileExists(env, from)) {
    const copy = { tool_name: s.tool_name, website: s.website, email: '[redacted - contact info kept off the public repo]', category: s.category, description: s.description, pricing: s.pricing, submitter_name: s.submitter_name, relationship: s.relationship, notes: s.notes, screenshot_urls: s.screenshot_urls, submitted_at: s.submitted_at, source: s.source, status, ...(status === 'rejected' ? { rejected_reason: reason } : { product_slug: slug }), processed_at: day };
    await commitFiles(env, `Submission ${status}: ${s.id}`, [{ path: from, remove: true }, { path: `data/submissions/${status}/${s.id}.json`, content: JSON.stringify(copy, null, 2) + '\n' }]);
  }
  await env.DB.prepare('UPDATE submissions SET status = ?, rejected_reason = ?, product_slug = ?, processed_at = ? WHERE id = ?').bind(status, status === 'rejected' ? reason : null, status === 'processed' ? slug : null, day, s.id).run();
  await audit(env, admin.id, 'legacy_' + status, s.id);
  return json({ ok: true });
}

/* ---- people, activity, health ---- */
export async function people(env, url) {
  const q = `%${(url.searchParams.get('q') || '').trim().toLowerCase().replace(/[%_\\]/g, '').slice(0, 80)}%`;
  const { results } = await env.DB.prepare(`SELECT u.id, u.email, u.name, u.role, u.status, u.created_at, u.last_login_at,
      (SELECT COUNT(*) FROM change_requests r WHERE r.user_id = u.id AND r.status = 'published') AS published, (SELECT COUNT(*) FROM change_requests r WHERE r.user_id = u.id AND r.status = 'rejected') AS rejected
    FROM users u WHERE u.email LIKE ?1 OR lower(u.name) LIKE ?1 OR u.id IN (SELECT user_id FROM listing_access WHERE slug LIKE ?1) ORDER BY u.last_login_at DESC LIMIT 60`).bind(q).all();
  const ids = results.map(r => r.id);
  const acc = ids.length ? (await env.DB.prepare(`SELECT id, user_id, slug, status, method FROM listing_access WHERE user_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
  return json(results.map(u => ({ ...u, access: acc.filter(a => a.user_id === u.id), reviewer: admins(env).includes(u.email) })));
}
export async function revoke(env, admin, aid) {
  const a = await env.DB.prepare("UPDATE listing_access SET status = 'denied', decided_at = ?, decided_by = ? WHERE id = ? RETURNING user_id, slug").bind(now(), admin.email, String(aid)).first();
  if (!a) throw new HttpError(404, 'Not found.');
  // Their open work on that listing goes back to a draft they can no longer send.
  await env.DB.prepare("UPDATE change_requests SET status = 'draft', version = version + 1, work_version = work_version + 1 WHERE user_id = ? AND slug = ? AND kind = 'edit' AND status = 'submitted'").bind(a.user_id, a.slug).run();
  await audit(env, admin.id, 'revoke', a.slug, a.user_id);
  return json({ ok: true });
}
export async function activity(env, url) {
  const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
  return json((await env.DB.prepare("SELECT l.id, l.at, l.action, l.target, l.detail, COALESCE(u.email, l.actor) AS actor, json_extract(r.data, '$.title') AS title FROM audit_log l LEFT JOIN users u ON u.id = l.actor LEFT JOIN change_requests r ON r.id = l.target WHERE l.id < ? AND l.action != 'sign_in' ORDER BY l.id DESC LIMIT 60").bind(before).all()).results);
}
export async function health(env) {
  const [idx, gh, stuck] = await Promise.all([data.index(env, true).catch(() => null), repoAccess(env), env.DB.prepare("SELECT COUNT(*) AS n FROM change_requests WHERE status IN ('approved','approving') AND updated_at < ?").bind(now() - 30 * MIN).first()]);
  return json([
    { name: 'Email sending', ok: env.DEV === '1' || !!(env.RESEND_API_KEY && env.MAIL_FROM), note: env.DEV === '1' ? 'Local preview: mail is only stored here.' : env.RESEND_API_KEY && env.MAIL_FROM ? `From ${env.MAIL_FROM}` : 'Set RESEND_API_KEY and MAIL_FROM.' },
    { name: 'Replies to our email', ok: !!env.MAIL_REPLY_TO || env.DEV === '1', note: env.MAIL_REPLY_TO ? `Go to ${env.MAIL_REPLY_TO}` : 'No reply address is set, so replies go to the sending address.' },
    { name: 'Publishing to GitHub', ok: gh === 'ok', note: gh === 'ok' ? `${env.REPO}, branch ${env.BRANCH}` : `GitHub token: ${gh}` },
    { name: 'Directory data', ok: !!idx?.length, note: idx ? `${idx.length} products` : 'Not reachable.' },
    { name: 'Waiting to go live', ok: !stuck.n, note: stuck.n ? `${stuck.n} approved more than 30 minutes ago; check the Build workflow.` : 'Nothing is stuck.' },
    { name: 'Reviewers', ok: admins(env).length > 0, note: admins(env).join(', ') },
  ]);
}

// Runs with the 10-minute schedule: a daily summary for reviewers who chose it, and tidying.
export async function daily(env, at = new Date()) {
  if (at.getUTCHours() !== 14 || at.getUTCMinutes() >= 10) return;
  // Tidying first, so a failed email never keeps stored data past the times the privacy page gives.
  const old = now() - 365 * DAY;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM uploads WHERE request_id IN (SELECT id FROM change_requests WHERE status = 'draft' AND updated_at < ?)").bind(old),
    env.DB.prepare("DELETE FROM change_requests WHERE status = 'draft' AND updated_at < ?").bind(old),
    env.DB.prepare('DELETE FROM invites WHERE created_at < ?').bind(now() - 60 * DAY),
    env.DB.prepare('DELETE FROM stats_seen WHERE at < ?').bind(now() - 2 * DAY),
    env.DB.prepare('DELETE FROM stats_trail WHERE at < ?').bind(now() - 2 * DAY),
    // Images live in the repo once published; the private copies are not needed for long.
    env.DB.prepare("DELETE FROM uploads WHERE request_id IN (SELECT id FROM change_requests WHERE status IN ('published','rejected') AND updated_at < ?)").bind(now() - 90 * DAY),
  ]);
  const n = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM change_requests WHERE status = 'submitted') AS r, (SELECT COUNT(*) FROM listing_access WHERE status = 'pending') AS c, (SELECT COUNT(*) FROM editorial_requests WHERE status = 'open') AS e").first();
  if (!(n.r + n.c + n.e)) return;
  const list = admins(env), { results } = await env.DB.prepare(`SELECT email FROM users WHERE notify = 'daily' AND email IN (${list.map(() => '?').join(',') || "''"})`).bind(...list).all();
  for (const u of results) await notify(env, false, u.email, `${n.r + n.c + n.e} waiting for review`, `Submissions: ${n.r}\nAccess requests: ${n.c}\nEditorial requests: ${n.e}\n\nOpen the review queue in the vendor portal.`).catch(e => console.log('daily', e.message));
}
