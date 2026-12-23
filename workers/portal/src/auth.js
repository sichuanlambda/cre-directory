import { HttpError, id, json, now, MIN, HOUR, DAY, hmac, equal, randomToken, limit, audit, isEmail, isLocal } from './util.js';
import { send, admins } from './mail.js';
import { index } from './data.js';
import { emailProvesDomain } from '../shared/listing.mjs';

const COOKIE = '__Host-cre_session';
const VENDOR_SESSION = 14 * DAY, ADMIN_SESSION = 12 * HOUR;
const ip = r => r.headers.get('CF-Connecting-IP') || 'local';

// One code flow for vendors and readers, with shared limits. The kind is part of the stored key, so a code
// asked for on the public site cannot open a portal session, and a portal code cannot open a reader one.
const challengeKey = (env, kind, challenge) => hmac(env, `${kind === 'reader' ? 'rch' : 'ch'}:${challenge}`);

export async function requestCode(env, request, body, kind = 'vendor') {
  const email = String(body.email || '').trim().toLowerCase();
  if (!isEmail(email)) throw new HttpError(400, 'Enter a valid email address.');
  await limit(env, `code-ip:${(await hmac(env, 'ip:' + ip(request))).slice(0, 24)}`, 10, HOUR);
  await limit(env, `code-email:${(await hmac(env, 'em:' + email)).slice(0, 24)}`, 5, HOUR);
  await limit(env, 'code-all', 200, HOUR);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
  const challenge = randomToken();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_challenges WHERE expires_at < ?').bind(now() - DAY),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
    env.DB.prepare('DELETE FROM reader_sessions WHERE expires_at < ?').bind(now()),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now() - 2 * DAY),
    env.DB.prepare('INSERT INTO login_challenges (id, email, code_hash, created_at, expires_at) VALUES (?,?,?,?,?)')
      .bind(await challengeKey(env, kind, challenge), email, await hmac(env, `code:${challenge}:${code}`), now(), now() + 10 * MIN),
  ]);
  await send(env, isLocal(env, request), email, `${code} is your CRE Software Directory code`,
    `Your sign-in code is ${code}\n\nIt works for 10 minutes${kind === 'reader' ? `, and only for your saved workspace on ${new URL(env.SITE).host}` : ''}. If you did not ask for it, you can ignore this email.\n\nCRE Software Directory\n${env.SITE}`);
  return json({ ok: true, challenge });
}

// Spends the code and returns the person it belongs to. Starting a session is up to the caller.
export async function redeemCode(env, request, body, kind) {
  const challenge = String(body.challenge || ''), code = String(body.code || '').replace(/\D/g, '');
  if (!/^[0-9a-f]{64}$/.test(challenge) || code.length !== 6) throw new HttpError(400, 'Enter the 6-digit code from your email.');
  await limit(env, `verify-ip:${(await hmac(env, 'ip:' + ip(request))).slice(0, 24)}`, 40, HOUR);
  const bad = () => { throw new HttpError(400, 'That code is wrong or has expired. Ask for a new one.'); };
  const key = await challengeKey(env, kind, challenge);
  // Spend an attempt before comparing, so guesses in parallel still count.
  const ch = await env.DB.prepare('UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ? AND used_at IS NULL AND attempts < 5 AND expires_at > ? RETURNING email, code_hash')
    .bind(key, now()).first();
  if (!ch || !equal(ch.code_hash, await hmac(env, `code:${challenge}:${code}`))) bad();
  const used = await env.DB.prepare('UPDATE login_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(now(), key).run();
  if (!used.meta.changes) bad();
  await env.DB.prepare('INSERT INTO users (id, email, created_at, last_login_at) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET last_login_at = excluded.last_login_at')
    .bind(id(), ch.email, now(), now()).run();
  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(ch.email).first();
  if (user.status !== 'active') throw new HttpError(403, 'This account is closed.');
  return user;
}

export async function verifyCode(env, request, body) {
  const user = await redeemCode(env, request, body, 'vendor');
  // Invitations from a colleague: the same proof rules apply as for anyone else.
  const { results: invites } = await env.DB.prepare('SELECT * FROM invites WHERE email = ?').bind(user.email).all();
  if (invites.length) {
    const idx = await index(env).catch(() => []);
    for (const v of invites) {
      const p = idx.find(x => x.slug === v.slug && x.open);
      if (!p) continue;
      await env.DB.prepare('INSERT INTO listing_access (id, user_id, slug, status, method, note, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING')
        .bind(id(), user.id, v.slug, emailProvesDomain(user.email, p.domain) ? 'approved' : 'pending', 'invite', `Invited by ${v.invited_by}`, now()).run();
      await env.DB.prepare('DELETE FROM invites WHERE id = ?').bind(v.id).run();
    }
  }
  const ttl = admins(env).includes(user.email) ? ADMIN_SESSION : VENDOR_SESSION;
  const token = randomToken();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)').bind(await hmac(env, 's:' + token), user.id, now(), now() + ttl).run();
  await audit(env, user.id, 'sign_in', user.id);
  return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${ttl / 1000}` });
}

const tokenOf = r => (/(?:^|;\s*)__Host-cre_session=([0-9a-f]{64})(?:;|$)/.exec(r.headers.get('Cookie') || '') || [])[1];

export async function currentUser(env, request) {
  const token = tokenOf(request);
  if (!token) return null;
  const u = await env.DB.prepare(`SELECT u.*, s.created_at AS session_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`)
    .bind(await hmac(env, 's:' + token), now()).first();
  if (!u) return null;
  // Checked on every request, so removing someone from ADMIN_EMAILS takes effect at once.
  u.isAdmin = admins(env).includes(u.email) && now() - u.session_at < ADMIN_SESSION;
  return u;
}
export async function signOutEverywhere(env, user) {
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
  return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0` });
}
export async function signOut(env, request) {
  const token = tokenOf(request);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hmac(env, 's:' + token)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0` });
}
