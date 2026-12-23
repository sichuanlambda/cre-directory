import { HttpError, now } from './util.js';

// Plain text only, so nothing a vendor typed can become markup in an inbox.
export async function send(env, local, to, subject, body) {
  if (local) {
    await env.DB.prepare('INSERT INTO dev_outbox (at, recipient, subject, body) VALUES (?,?,?,?)').bind(now(), to, subject, body).run();
    return;
  }
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) throw new HttpError(503, 'Email is not set up yet, so we cannot send a code.');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text: body, ...(env.MAIL_REPLY_TO ? { reply_to: env.MAIL_REPLY_TO } : {}) }),
  });
  if (!r.ok) { console.log('mail failed', r.status); throw new HttpError(502, 'We could not send the email. Please try again.'); }
}
// Notices never block the action they report on. The answer says whether it went out.
export async function notify(env, local, to, subject, body) {
  try { await send(env, local, to, subject, body); return true; } catch (e) { console.log('notice not sent:', e.message); return false; }
}
// Reviewers choose an email each time, one a day, or none. Anyone who has never signed in gets each one.
export async function notifyReviewers(env, local, subject, body) {
  const list = admins(env);
  if (!list.length) return;
  const { results } = await env.DB.prepare(`SELECT email, notify FROM users WHERE email IN (${list.map(() => '?').join(',')})`).bind(...list).all();
  const pref = Object.fromEntries(results.map(r => [r.email, r.notify]));
  for (const a of list) if ((pref[a] || 'each') === 'each') await notify(env, local, a, subject, body);
}
export const admins = env => String(env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
