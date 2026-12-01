import { HttpError, json, now, id, DAY, limit, audit, isLocal, isEmail } from './util.js';
import { notify, notifyReviewers } from './mail.js';
import * as data from './data.js';
import { FIELD_KEYS, IMAGE_LIMITS, FIELDS, checkListing, completeness, diff, emailProvesDomain, hostOf, sniffImage, project, validSlug } from '../shared/listing.mjs';

const EDITABLE = ['draft', 'changes_requested'];
export const note = (v, max) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]/g, ' ').trim().slice(0, max);
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));

export async function syncPublished(env, local) {
  const { results } = await env.DB.prepare("SELECT r.*, u.email FROM change_requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.status = 'approved' LIMIT 50").all();
  if (!results.length) return 0;
  const done = await data.ledger(env);
  let n = 0;
  for (const r of results) {
    const x = done[r.publish_id];
    if (!x) continue;
    const moved = await env.DB.prepare("UPDATE change_requests SET status = ?, reviewer_note = CASE WHEN ? THEN reviewer_note ELSE ? END, updated_at = ? WHERE id = ? AND status = 'approved'")
      .bind(x.ok ? 'published' : 'failed', x.ok ? 1 : 0, note(x.error, 500), now(), r.id).run();
    if (!moved.meta.changes) continue;
    n++;
    await audit(env, 'system', x.ok ? 'published' : 'failed', r.id, x.ok ? '' : x.error);
    const title = JSON.parse(r.data).title;
    if (x.ok && r.email) await notify(env, local, r.email, r.kind === 'new' ? `${title} is now listed on CRE Software Directory` : `Your ${title} update is live`,
      `Hi,\n\n${r.kind === 'new' ? `${title} is now listed:` : `Your changes to ${title} are live:`}\n${env.SITE}/products/${r.slug}/\n\nYou can add a badge that links to your listing:\n${env.SITE}/badges/?p=${r.slug}\n\nTo change anything, sign in and edit your listing. We review every change before it goes live.\n\nCRE Software Directory`);
    if (!x.ok) await notifyReviewers(env, local, `Publishing failed: ${title}`, `An approved change could not be merged.\n\n${x.error}\n\nOpen the review page to look at it.`);
  }
  return n;
}

export async function me(env, request, user) {
  await syncPublished(env, isLocal(env, request)).catch(e => console.log('sync', e.message));
  const [access, requests, idx] = await Promise.all([
    env.DB.prepare('SELECT id, slug, status, method, created_at FROM listing_access WHERE user_id = ? ORDER BY created_at').bind(user.id).all(),
    env.DB.prepare('SELECT id, kind, slug, status, version, data, reviewer_note, updated_at, submitted_at FROM change_requests WHERE user_id = ? ORDER BY updated_at DESC LIMIT 60').bind(user.id).all(),
    data.index(env),
  ]);
  const earlier = await env.DB.prepare('SELECT id, tool_name, website, status, product_slug, submitted_at FROM submissions WHERE lower(email) = ? ORDER BY submitted_at DESC LIMIT 20').bind(user.email).all()
    .catch(() => ({ results: [] }));
  const title = Object.fromEntries(idx.map(p => [p.slug, p.title]));
  const live = {};
  await Promise.all(access.results.filter(a => a.status === 'approved').slice(0, 20).map(async a => { live[a.slug] = await data.listing(env, a.slug).catch(() => null); }));
  const asks = await env.DB.prepare('SELECT id, slug, topic, body, status, reply, created_at FROM editorial_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 40').bind(user.id).all();
  return json({
    user: { email: user.email, name: user.name, role: user.role, notify: user.notify, isAdmin: user.isAdmin },
    asks: asks.results,
    access: access.results.map(a => { const l = live[a.slug]; return { ...a, title: title[a.slug] || a.slug, logo: l?.logo || '', updated: l?.updated || '', tagline: l?.data.tagline || '', complete: l && completeness(l.data, { logo: l.logo, screenshots: l.screenshots?.length }) }; }),
    requests: requests.results.map(r => ({ ...r, data: undefined, title: JSON.parse(r.data).title || 'Untitled tool', reviewer_note: ['changes_requested', 'rejected'].includes(r.status) ? r.reviewer_note : '' })),
    earlier: earlier.results,
    suggested: idx.filter(p => p.open && emailProvesDomain(user.email, p.domain) && !access.results.some(a => a.slug === p.slug)).slice(0, 8),
  });
}
export async function updateMe(env, user, body) {
  const pref = user.isAdmin && ['each', 'daily', 'off'].includes(body.notify) ? body.notify : user.notify;
  await env.DB.prepare('UPDATE users SET name = ?, role = ?, notify = ? WHERE id = ?').bind(note(body.name, 80), note(body.role, 80), pref, user.id).run();
  return json({ ok: true });
}
// Removes the person. Approved changes stay (they are public listing facts) but lose the link to them.
export async function deleteMe(env, user) {
  const q = (s, ...a) => env.DB.prepare(s).bind(...a);
  await env.DB.batch([
    q('DELETE FROM messages WHERE request_id IN (SELECT id FROM change_requests WHERE user_id = ?)', user.id),
    q('DELETE FROM editorial_requests WHERE user_id = ?', user.id),
    q('DELETE FROM invites WHERE email = ? OR invited_by = ?', user.email, user.email),
    q("DELETE FROM uploads WHERE user_id = ?", user.id),
    q("DELETE FROM change_requests WHERE user_id = ? AND status NOT IN ('approving','approved','published','failed')", user.id),
    q("UPDATE change_requests SET user_id = NULL, vendor_note = '', internal_note = '' WHERE user_id = ?", user.id),
    q('DELETE FROM listing_access WHERE user_id = ?', user.id),
    q('DELETE FROM sessions WHERE user_id = ?', user.id),
    q('DELETE FROM login_challenges WHERE email = ?', user.email),
    q('DELETE FROM users WHERE id = ?', user.id),
  ]);
  return json({ ok: true });
}

export async function search(env, url) {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 60);
  if (q.length < 2) return json([]);
  return json((await data.index(env)).filter(p => p.open && (p.title.toLowerCase().includes(q) || p.domain.includes(q))).slice(0, 12));
}

export async function claim(env, request, user, body) {
  await limit(env, `claim:${user.id}`, 10, DAY);
  const p = (await data.index(env)).find(x => x.slug === body.slug && x.open);
  if (!p) throw new HttpError(404, 'Listing not found.');
  const auto = emailProvesDomain(user.email, p.domain);
  const why = note(body.note, 1000);
  if (!auto && why.length < 10) throw new HttpError(400, 'Tell us your role and how we can confirm you work there.');
  // Only a pending request can be replaced; a decision stands.
  await env.DB.prepare(`INSERT INTO listing_access (id, user_id, slug, status, method, note, created_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(user_id, slug) DO UPDATE SET status = excluded.status, method = excluded.method, note = excluded.note, created_at = excluded.created_at WHERE listing_access.status = 'pending'`)
    .bind(id(), user.id, p.slug, auto ? 'approved' : 'pending', auto ? 'domain' : 'manual', why, now()).run();
  const row = await env.DB.prepare('SELECT status FROM listing_access WHERE user_id = ? AND slug = ?').bind(user.id, p.slug).first();
  await audit(env, user.id, 'claim_' + row.status, p.slug);
  if (row.status === 'pending') await notifyReviewers(env, isLocal(env, request), `Access request: ${p.title}`, `${user.email} asked to manage ${p.title}.\n\n${why}\n\n${new URL(request.url).origin}/admin`);
  return json({ ok: true, status: row.status });
}
const hasAccess = (env, user, slug) => env.DB.prepare("SELECT 1 FROM listing_access WHERE user_id = ? AND slug = ? AND status = 'approved'").bind(user.id, slug).first();

export async function createRequest(env, user, body) {
  await limit(env, `create:${user.id}`, 30, DAY);
  const t = now(), rid = id();
  if (body.kind === 'edit') {
    if (!validSlug(body.slug) || !await hasAccess(env, user, body.slug)) throw new HttpError(403, 'You do not have access to this listing yet.');
    const open = await env.DB.prepare("SELECT id FROM change_requests WHERE user_id = ? AND slug = ? AND kind = 'edit' AND status IN ('draft','submitted','changes_requested','approving')").bind(user.id, body.slug).first();
    if (open) return json({ id: open.id });
    const live = JSON.stringify((await data.listing(env, body.slug)).data);
    await env.DB.prepare("INSERT INTO change_requests (id, user_id, kind, slug, base, data, created_at, updated_at) VALUES (?,?,'edit',?,?,?,?,?)").bind(rid, user.id, body.slug, live, live, t, t).run();
  } else if (body.kind === 'new') {
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM change_requests WHERE user_id = ? AND kind = 'new' AND status IN ('draft','submitted','changes_requested')").bind(user.id).first();
    if (n.n >= 5) throw new HttpError(429, 'You have 5 open submissions. Finish or delete one first.');
    const start = project({});
    let from = null, hint = '';
    // Continue something sent through the old form with this same email.
    if (body.from) {
      from = await env.DB.prepare('SELECT * FROM submissions WHERE id = ? AND lower(email) = ?').bind(String(body.from), user.email).first();
      if (!from) throw new HttpError(404, 'We could not find that submission for your email.');
      const had = await env.DB.prepare('SELECT id FROM change_requests WHERE source_submission = ? AND user_id = ?').bind(from.id, user.id).first();
      if (had) return json({ id: had.id });
      const keep = (k, v) => { const c = checkListing({ [k]: v }, [k]); if (c.ok) start[k] = c.value[k]; };
      keep('title', from.tool_name); keep('url', from.website); keep('short_description', from.description);
      const cats = String(from.category || '').split(',').map(s => s.trim()).filter(s => FIELDS.categories.options.includes(s)).slice(0, 3);
      if (cats.length) start.categories = cats;
      hint = note([from.pricing && `Pricing: ${from.pricing}`, from.notes].filter(Boolean).join('\n\n'), 2000);
    }
    await env.DB.prepare("INSERT INTO change_requests (id, user_id, kind, data, vendor_note, source_submission, created_at, updated_at) VALUES (?,?,'new',?,?,?,?,?)").bind(rid, user.id, JSON.stringify(start), hint, from?.id ?? null, t, t).run();
  } else throw new HttpError(400, 'Unknown request type.');
  return json({ id: rid });
}

async function own(env, user, rid) {
  const r = await env.DB.prepare('SELECT * FROM change_requests WHERE id = ? AND user_id = ?').bind(String(rid), user.id).first();
  if (!r) throw new HttpError(404, 'Not found.');
  return r;
}
export const uploadsFor = async (env, rid) => (await env.DB.prepare('SELECT id, kind, ext, caption FROM uploads WHERE request_id = ? ORDER BY created_at').bind(rid).all()).results;
const thread = async (env, rid) => (await env.DB.prepare('SELECT author, body, at FROM messages WHERE request_id = ? ORDER BY at').bind(rid).all()).results;
// Vendor-safe history: what happened and when, never who or why on our side.
const history = async (env, rid) => (await env.DB.prepare("SELECT action, at FROM audit_log WHERE target = ? AND action IN ('submit','withdraw','changes_requested','rejected','approve','published') ORDER BY at").bind(rid).all()).results;
async function liveFor(env, slug) { const l = slug ? await data.listing(env, slug).catch(() => null) : null; return l && { logo: l.logo, screenshots: l.screenshots || [], pros: l.pros || [], cons: l.cons || [], updated: l.updated }; }
const grade = (d, uploads, live) => completeness(d, { logo: live?.logo || uploads.some(u => u.kind === 'logo'), screenshots: uploads.filter(u => u.kind === 'screenshot').length || live?.screenshots?.length });
const view = async (env, r, uploads, live) => ({
  live, complete: grade(JSON.parse(r.data), uploads, live), messages: await thread(env, r.id), history: await history(env, r.id), submitted_at: r.submitted_at,
  id: r.id, kind: r.kind, slug: r.slug, status: r.status, version: r.version, base: r.base && JSON.parse(r.base), data: JSON.parse(r.data), vendor_note: r.vendor_note,
  reviewer_note: ['changes_requested', 'rejected'].includes(r.status) ? r.reviewer_note : '', declined: r.status === 'published' ? (JSON.parse(r.review || '{}').declined || []) : [], uploads,
});
export async function getRequest(env, user, rid) {
  const r = await own(env, user, rid);
  return json(await view(env, r, await uploadsFor(env, r.id), await liveFor(env, r.slug)));
}
export async function postMessage(env, request, user, rid, body) {
  await limit(env, `msg:${user.id}`, 30, DAY);
  const r = await own(env, user, rid), text = note(body.body, 2000);
  if (!r.submitted_at) throw new HttpError(400, 'Send this for review first.');
  if (text.length < 2) throw new HttpError(400, 'Write a message first.');
  await env.DB.prepare("INSERT INTO messages (id, request_id, author, user_id, body, at) VALUES (?,?,'vendor',?,?,?)").bind(id(), r.id, user.id, text, now()).run();
  await notifyReviewers(env, isLocal(env, request), `Message about ${JSON.parse(r.data).title}`, `${user.email} wrote:\n\n${text}\n\n${new URL(request.url).origin}/admin#${r.id}`);
  return json({ messages: await thread(env, r.id) });
}

const clean = input => Object.fromEntries(FIELD_KEYS.map(k => [k, input && Object.hasOwn(input, k) ? input[k] : undefined]));
export async function saveRequest(env, user, rid, body) {
  const r = await own(env, user, rid);
  if (!EDITABLE.includes(r.status)) throw new HttpError(409, 'This is with our reviewers. Withdraw it to make changes.');
  const base = r.base && JSON.parse(r.base), input = clean(body.data);
  const keys = base ? FIELD_KEYS.filter(k => JSON.stringify(input[k]) !== JSON.stringify(base[k])) : FIELD_KEYS;
  const c = checkListing(input, keys, base);
  const next = { ...(base || project({})), ...c.value };
  const s = JSON.stringify(next);
  if (s.length > 40000) throw new HttpError(413, 'That is too much text for one listing.');
  // Drafts may be incomplete, but markup is never stored.
  const unsafe = Object.values(c.errors).flat().find(e => /cannot contain|do not accept|start with https/.test(e));
  if (unsafe) throw new HttpError(400, unsafe, { errors: c.errors });
  const u = await env.DB.prepare(`UPDATE change_requests SET data = ?, vendor_note = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND status IN ('draft','changes_requested') RETURNING version`)
    .bind(s, note(body.vendor_note, 2000), now(), r.id, Number(body.version)).first();
  if (!u) throw new HttpError(409, 'This was changed in another tab. Reload to see the latest.');
  return json({ version: u.version, errors: c.errors, changed: base ? diff(base, next) : null, complete: grade(next, await uploadsFor(env, r.id), await liveFor(env, r.slug)) });
}

export async function submitRequest(env, request, user, rid, body) {
  await limit(env, `submit:${user.id}`, 20, DAY);
  const r = await own(env, user, rid);
  if (!EDITABLE.includes(r.status)) throw new HttpError(409, 'This has already been submitted.');
  if (body.attest !== true) throw new HttpError(400, 'Confirm that you are authorised to submit this.');
  let base = r.base && JSON.parse(r.base), next = JSON.parse(r.data), keys = FIELD_KEYS;
  if (r.kind === 'edit') {
    if (!await hasAccess(env, user, r.slug)) throw new HttpError(403, 'You no longer have access to this listing.');
    // Carry the person's own changes onto the listing as it is now.
    keys = diff(base, next);
    base = (await data.listing(env, r.slug, true)).data;
    next = { ...base, ...pick(next, keys) };
    keys = diff(base, next);
    if (!keys.length && !(await uploadsFor(env, r.id)).length) throw new HttpError(400, 'Nothing has changed yet.');
  }
  const c = checkListing(next, keys, base);
  if (!c.ok) throw new HttpError(400, 'Some fields need fixing before you can submit.', { errors: c.errors });
  const u = await env.DB.prepare(`UPDATE change_requests SET status = 'submitted', base = ?, data = ?, version = version + 1, submitted_at = ?, updated_at = ? WHERE id = ? AND version = ? AND status IN ('draft','changes_requested') RETURNING version`)
    .bind(base && JSON.stringify(base), JSON.stringify({ ...next, ...c.value }), now(), now(), r.id, Number(body.version)).first();
  if (!u) throw new HttpError(409, 'This was changed in another tab. Reload to see the latest.');
  await audit(env, user.id, 'submit', r.id);
  await notifyReviewers(env, isLocal(env, request), `To review: ${next.title} (${r.kind === 'new' ? 'new listing' : 'edit'})`, `${user.email} submitted ${r.kind === 'new' ? 'a new listing' : 'changes'} for ${next.title}.\n\n${new URL(request.url).origin}/admin#${r.id}`);
  return json({ ok: true, version: u.version });
}
export async function withdraw(env, user, rid, body) {
  const r = await own(env, user, rid);
  const u = await env.DB.prepare("UPDATE change_requests SET status = 'draft', version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND status = 'submitted' RETURNING version").bind(now(), r.id, Number(body.version)).first();
  if (!u) throw new HttpError(409, 'This can no longer be withdrawn.');
  await audit(env, user.id, 'withdraw', r.id);
  return json({ ok: true, version: u.version });
}
export async function removeRequest(env, user, rid) {
  const r = await own(env, user, rid);
  const d = await env.DB.prepare("DELETE FROM change_requests WHERE id = ? AND status IN ('draft','changes_requested')").bind(r.id).run();
  if (!d.meta.changes) throw new HttpError(409, 'Only drafts can be deleted.');
  await env.DB.batch([env.DB.prepare('DELETE FROM uploads WHERE request_id = ?').bind(r.id), env.DB.prepare('DELETE FROM messages WHERE request_id = ?').bind(r.id)]);
  return json({ ok: true });
}

export async function upload(env, request, user, rid, url) {
  await limit(env, `upload:${user.id}`, 40, DAY);
  const r = await own(env, user, rid);
  if (!EDITABLE.includes(r.status)) throw new HttpError(409, 'This is with our reviewers. Withdraw it to make changes.');
  const kind = url.searchParams.get('kind');
  if (!['logo', 'screenshot'].includes(kind)) throw new HttpError(400, 'Unknown image type.');
  const max = IMAGE_LIMITS[kind];
  if (Number(request.headers.get('Content-Length') || 0) > max) throw new HttpError(413, `Images must be under ${Math.round(max / 1024)} KB.`);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > max) throw new HttpError(413, `Images must be under ${Math.round(max / 1024)} KB.`);
  const ext = sniffImage(bytes);
  if (!ext) throw new HttpError(415, 'Use a PNG, JPEG or WebP image.');
  const caption = kind === 'screenshot' ? note(url.searchParams.get('caption'), 120) : '';
  if (/[<>`"]/.test(caption)) throw new HttpError(400, 'Captions cannot contain < > ` or quotes.');
  // Claim the version first, so a submit in another tab cannot race past an image change.
  const u = await env.DB.prepare("UPDATE change_requests SET version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND status IN ('draft','changes_requested') RETURNING version").bind(now(), r.id, Number(url.searchParams.get('version'))).first();
  if (!u) throw new HttpError(409, 'This was changed in another tab. Reload to see the latest.');
  const have = await uploadsFor(env, r.id), uid = id();
  if (kind === 'logo') await env.DB.prepare("DELETE FROM uploads WHERE request_id = ? AND kind = 'logo'").bind(r.id).run();
  else if (have.filter(x => x.kind === 'screenshot').length >= IMAGE_LIMITS.screenshots) throw new HttpError(400, `You can add up to ${IMAGE_LIMITS.screenshots} screenshots.`, { version: u.version });
  await env.DB.prepare('INSERT INTO uploads (id, request_id, user_id, kind, ext, bytes, caption, created_at) VALUES (?,?,?,?,?,?,?,?)').bind(uid, r.id, user.id, kind, ext, bytes, caption, now()).run();
  return json({ id: uid, version: u.version, uploads: await uploadsFor(env, r.id) });
}
export async function removeUpload(env, user, uid, url) {
  const x = await env.DB.prepare('SELECT request_id FROM uploads WHERE id = ? AND user_id = ?').bind(String(uid), user.id).first();
  if (!x) throw new HttpError(404, 'Not found.');
  const u = await env.DB.prepare("UPDATE change_requests SET version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND status IN ('draft','changes_requested') RETURNING version").bind(now(), x.request_id, Number(url.searchParams.get('version'))).first();
  if (!u) throw new HttpError(409, 'This was changed in another tab, or is with our reviewers.');
  await env.DB.prepare('DELETE FROM uploads WHERE id = ?').bind(String(uid)).run();
  return json({ version: u.version, uploads: await uploadsFor(env, x.request_id) });
}
export async function showUpload(env, user, uid) {
  const x = await env.DB.prepare('SELECT user_id, ext, bytes FROM uploads WHERE id = ?').bind(String(uid)).first();
  if (!x || (x.user_id !== user.id && !user.isAdmin)) throw new HttpError(404, 'Not found.');
  return new Response(new Uint8Array(x.bytes), { headers: { 'Content-Type': { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[x.ext], 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin' } });
}

/* ---- one listing: team, editorial requests ---- */
async function needAccess(env, user, slug) {
  if (!validSlug(slug) || !await hasAccess(env, user, slug)) throw new HttpError(403, 'You do not have access to this listing.');
}
export async function listingPage(env, user, slug) {
  await needAccess(env, user, slug);
  const l = await data.listing(env, slug);
  const [team, invited, asks, reqs] = await Promise.all([
    env.DB.prepare("SELECT u.email, u.name, u.role, a.created_at FROM listing_access a JOIN users u ON u.id = a.user_id WHERE a.slug = ? AND a.status = 'approved' ORDER BY a.created_at").bind(slug).all(),
    env.DB.prepare('SELECT email, created_at FROM invites WHERE slug = ? AND invited_by = ?').bind(slug, user.email).all(),
    env.DB.prepare('SELECT id, topic, body, status, reply, created_at FROM editorial_requests WHERE slug = ? AND user_id = ? ORDER BY created_at DESC').bind(slug, user.id).all(),
    env.DB.prepare("SELECT id, status, updated_at FROM change_requests WHERE slug = ? AND user_id = ? ORDER BY updated_at DESC LIMIT 20").bind(slug, user.id).all(),
  ]);
  return json({ slug, title: l.data.title, data: l.data, logo: l.logo, screenshots: l.screenshots || [], pros: l.pros || [], cons: l.cons || [], updated: l.updated, complete: completeness(l.data, { logo: l.logo, screenshots: l.screenshots?.length }), team: team.results, invited: invited.results, asks: asks.results, requests: reqs.results });
}
export async function invite(env, request, user, slug, body) {
  await needAccess(env, user, slug);
  const email = String(body.email || '').trim().toLowerCase();
  if (!isEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
  // No custom text, so this cannot be used to send someone a message of your choosing.
  await limit(env, `invite:${user.id}`, 10, DAY);
  await limit(env, `invite-to:${email}`, 3, DAY);
  const l = await data.listing(env, slug);
  await env.DB.prepare('INSERT INTO invites (id, email, slug, invited_by, created_at) VALUES (?,?,?,?,?) ON CONFLICT(email, slug) DO UPDATE SET invited_by = excluded.invited_by, created_at = excluded.created_at').bind(id(), email, slug, user.email, now()).run();
  await audit(env, user.id, 'invite', slug);
  await notify(env, isLocal(env, request), email, `${l.data.title} on CRE Software Directory`, `Hi,\n\n${user.email} invited you to help manage the ${l.data.title} listing.\n\nSign in with this email address to start: ${new URL(request.url).origin}\n${emailProvesDomain(email, hostOf(l.data.url)) ? '' : 'We will confirm your connection to the company before you can edit.\n'}\nIf you were not expecting this, you can ignore it.\n\nCRE Software Directory`);
  return json({ ok: true });
}
export async function leave(env, user, slug) {
  await env.DB.prepare('DELETE FROM listing_access WHERE user_id = ? AND slug = ?').bind(user.id, String(slug)).run();
  await audit(env, user.id, 'leave', String(slug));
  return json({ ok: true });
}
export const TOPICS = ['Include us in a guide', 'Correct a pro or con', 'Something else is wrong', 'Remove or merge a listing'];
export async function ask(env, request, user, slug, body) {
  await needAccess(env, user, slug);
  await limit(env, `ask:${user.id}`, 10, DAY);
  const text = note(body.body, 2000);
  if (!TOPICS.includes(body.topic)) throw new HttpError(400, 'Choose a topic.');
  if (text.length < 20) throw new HttpError(400, 'Tell us a little more, with a link that backs it up if you can.');
  await env.DB.prepare('INSERT INTO editorial_requests (id, user_id, slug, topic, body, created_at) VALUES (?,?,?,?,?,?)').bind(id(), user.id, slug, body.topic, text, now()).run();
  await notifyReviewers(env, isLocal(env, request), `Editorial request: ${slug}`, `${user.email}\n${body.topic}\n\n${text}\n\n${new URL(request.url).origin}/admin#editorial`);
  return json({ ok: true });
}
export async function duplicates(env, url) {
  const host = hostOf(url.searchParams.get('url') || ''), t = (url.searchParams.get('title') || '').trim().toLowerCase();
  if (!host && t.length < 2) return json([]);
  return json((await data.index(env)).filter(p => (host && p.domain === host) || (t && p.title.toLowerCase() === t)).slice(0, 5));
}
export async function exportMe(env, user) {
  const all = async s => (await env.DB.prepare(s).bind(user.id).all()).results;
  const out = {
    account: { email: user.email, name: user.name, role: user.role, created_at: user.created_at }, listings: await all('SELECT slug, status, method, note, created_at FROM listing_access WHERE user_id = ?'),
    submissions: (await all('SELECT id, kind, slug, status, data, vendor_note, created_at, updated_at FROM change_requests WHERE user_id = ?')).map(r => ({ ...r, data: JSON.parse(r.data) })),
    messages: await all('SELECT m.request_id, m.author, m.body, m.at FROM messages m JOIN change_requests r ON r.id = m.request_id WHERE r.user_id = ?'), requests: await all('SELECT slug, topic, body, status, reply, created_at FROM editorial_requests WHERE user_id = ?'),
  };
  return new Response(JSON.stringify(out, null, 2), { headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="cre-software-account.json"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
