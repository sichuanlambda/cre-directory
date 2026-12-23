// Terms, marketing consent and unsubscribing. The two are separate on purpose: everyone agrees to the
// terms, and only people who tick the box get marketing email.
import { HttpError, json, now, hmac, equal, audit } from './util.js';
import { page } from './pages.js';

// Change this date whenever the terms or the marketing wording change in a way people should agree to again.
export const TERMS = '2026-12-22';
export const MARKETING_TEXT = 'Send me news, tips and offers from CRE Software Directory by email. I can stop any time.';
export const agreed = user => user.terms_version === TERMS;

export async function accept(env, user, body) {
  if (body.version !== TERMS) throw new HttpError(409, 'The terms changed while this page was open. Please reload.');
  if (body.agree !== true) throw new HttpError(400, 'Please agree to the terms to continue.');
  await env.DB.prepare('UPDATE users SET terms_version = ?, terms_at = ? WHERE id = ?').bind(TERMS, now(), user.id).run();
  await audit(env, user.id, 'terms_accept', user.id, TERMS);
  if (typeof body.marketing === 'boolean') await setMarketing(env, user, body.marketing, 'terms page');
  return json({ ok: true });
}
// Records what they agreed to and when, so we can show it later.
export async function setMarketing(env, user, on, how) {
  if (!!user.marketing === on) return;
  await env.DB.prepare('UPDATE users SET marketing = ?, marketing_at = ? WHERE id = ?').bind(on ? 1 : 0, now(), user.id).run();
  await audit(env, user.id, on ? 'marketing_on' : 'marketing_off', user.id, on ? `${how}, ${TERMS}: ${MARKETING_TEXT}` : how);
}

const key = async (env, uid) => (await hmac(env, 'unsub:' + uid)).slice(0, 40);
export const unsubscribeUrl = async (env, origin, uid) => `${origin}/unsubscribe?u=${uid}&k=${await key(env, uid)}`;
// Opening the link only shows a button, because mail scanners open links. The button, or a mail app's
// one-click unsubscribe, does the work. No sign-in needed.
export async function unsubscribe(env, request, url) {
  const uid = url.searchParams.get('u') || '', k = url.searchParams.get('k') || '', say = (t, inner) => page(env, t, 'Email', `<main class="wrap prose" id="app"><h1>${t}</h1>${inner}</main>`);
  if (!/^[0-9a-f-]{36}$/.test(uid) || !equal(k, await key(env, uid))) return { status: 400, html: say('This link does not work', '<p>Copy the whole link from the email, or sign in and turn marketing email off under Account.</p>') };
  if (request.method === 'POST') {
    const user = await env.DB.prepare('SELECT id, marketing FROM users WHERE id = ?').bind(uid).first();
    if (user) await setMarketing(env, user, false, 'unsubscribe link');
    return { status: 200, html: say('You are unsubscribed', '<p>We will not send you marketing email. You will still get messages about your own listing and sign-in codes.</p>') };
  }
  return { status: 200, html: say('Stop marketing email?', `<p>You will still get messages about your own listing and sign-in codes.</p><form method="post" action="/unsubscribe?u=${uid}&amp;k=${k}"><button class="btn primary" type="submit">Unsubscribe</button></form>`) };
}
