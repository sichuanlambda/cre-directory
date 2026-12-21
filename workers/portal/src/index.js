// CRE Software Directory vendor portal: sign in, claim or submit a listing, propose changes.
// Nothing a vendor does here reaches the site until someone in ADMIN_EMAILS approves it.
// /r is for readers of the directory: a saved workspace, reminders and price reports. It shares nothing
// with /api but the emailed code and the users table.
import { HttpError, json, isLocal, readJson as body, failure } from './util.js';
import * as auth from './auth.js';
import * as vendor from './vendor.js';
import * as admin from './admin.js';
import * as readers from './readers.js';
import * as jobs from './reader-jobs.js';
import { shell, privacy } from './pages.js';
import { collect } from './stats.js';
import { FIELDS, IMAGE_LIMITS } from '../shared/listing.mjs';

async function api(request, env, url) {
  const m = request.method, p = url.pathname.slice(4), seg = p.split('/').filter(Boolean);
  // Every change must come from a page on this origin.
  if (m !== 'GET' && request.headers.get('Origin') !== url.origin) throw new HttpError(403, 'Open the portal directly to do this.');
  if (m === 'POST' && p === '/auth/code') return auth.requestCode(env, request, await body(request));
  if (m === 'POST' && p === '/auth/verify') return auth.verifyCode(env, request, await body(request));
  if (m === 'POST' && p === '/auth/sign-out') return auth.signOut(env, request);
  if (m === 'GET' && p === '/schema') return json({ fields: FIELDS, images: IMAGE_LIMITS, topics: vendor.TOPICS }, 200, { 'Cache-Control': 'public, max-age=300' });

  const user = await auth.currentUser(env, request);
  if (!user) throw new HttpError(401, 'Please sign in.');
  if (p === '/me') { if (m === 'GET') return vendor.me(env, request, user); if (m === 'PATCH') return vendor.updateMe(env, user, await body(request)); if (m === 'DELETE') return vendor.deleteMe(env, user); }
  if (m === 'GET' && p === '/me/export') return vendor.exportMe(env, user);
  if (m === 'POST' && p === '/auth/sign-out-everywhere') return auth.signOutEverywhere(env, user);
  if (m === 'GET' && p === '/duplicates') return vendor.duplicates(env, url);
  if (seg[0] === 'listings' && seg[1]) {
    if (m === 'GET' && seg.length === 2) return vendor.listingPage(env, user, seg[1]);
    if (m === 'GET' && seg[2] === 'stats') return vendor.listingStats(env, user, seg[1], url);
    if (m === 'GET' && seg[2] === 'market') return vendor.listingMarket(env, user, seg[1]);
    if (m === 'POST' && seg[2] === 'badge-check') { await body(request); return vendor.badgeCheck(env, request, user, seg[1]); }
    if (m === 'POST' && seg[2] === 'invites') return vendor.invite(env, request, user, seg[1], await body(request));
    if (m === 'POST' && seg[2] === 'requests') return vendor.ask(env, request, user, seg[1], await body(request));
    if (m === 'DELETE' && seg[2] === 'access') return vendor.leave(env, user, seg[1]);
  }
  if (m === 'GET' && p === '/listings') return vendor.search(env, url);
  if (m === 'POST' && p === '/claims') return vendor.claim(env, request, user, await body(request));
  if (m === 'POST' && p === '/requests') return vendor.createRequest(env, user, await body(request));
  if (seg[0] === 'requests' && seg[1]) {
    const rid = seg[1];
    if (seg.length === 2) { if (m === 'GET') return vendor.getRequest(env, user, rid); if (m === 'PUT') return vendor.saveRequest(env, user, rid, await body(request)); if (m === 'DELETE') return vendor.removeRequest(env, user, rid); }
    if (m === 'POST' && seg[2] === 'submit') return vendor.submitRequest(env, request, user, rid, await body(request));
    if (m === 'POST' && seg[2] === 'discard') return vendor.discard(env, user, rid, await body(request));
    if (m === 'POST' && seg[2] === 'withdraw') return vendor.withdraw(env, user, rid, await body(request));
    if (m === 'POST' && seg[2] === 'messages') return vendor.postMessage(env, request, user, rid, await body(request));
    if (m === 'POST' && seg[2] === 'uploads') return vendor.upload(env, request, user, rid, url);
  }
  if (seg[0] === 'uploads' && seg.length === 2) { if (m === 'GET') return vendor.showUpload(env, user, seg[1]); if (m === 'DELETE') return vendor.removeUpload(env, user, seg[1], url); }

  if (seg[0] === 'admin') {
    if (!user.isAdmin) throw new HttpError(404, 'Not found.');
    if (m === 'GET' && seg[1] === 'queue') return admin.queue(env, request);
    if (seg[1] === 'requests' && seg[2]) { if (m === 'GET' && seg.length === 3) return admin.show(env, seg[2]); if (m === 'POST' && seg[3] === 'decision') return admin.decide(env, request, user, seg[2], await body(request)); if (m === 'POST' && seg[3] === 'messages') return admin.message(env, request, user, seg[2], await body(request)); if (m === 'PUT' && seg[3] === 'note') return admin.internalNote(env, seg[2], await body(request)); }
    if (m === 'GET' && seg[1] === 'legacy') return admin.legacy(env);
    if (m === 'POST' && seg[1] === 'legacy' && seg[2]) return admin.decideLegacy(env, request, user, seg[2], await body(request));
    if (m === 'POST' && seg[1] === 'asks' && seg[2]) return admin.decideAsk(env, request, user, seg[2], await body(request));
    if (m === 'GET' && seg[1] === 'people') return admin.people(env, url);
    if (m === 'POST' && seg[1] === 'access' && seg[3] === 'revoke') return admin.revoke(env, user, seg[2]);
    if (m === 'GET' && seg[1] === 'activity') return admin.activity(env, url);
    if (m === 'GET' && seg[1] === 'health') return admin.health(env);
    if (m === 'POST' && seg[1] === 'users' && seg[3] === 'unblock') return admin.unblock(env, user, seg[2]);
    if (m === 'POST' && seg[1] === 'claims' && seg[2]) return admin.decideClaim(env, request, user, seg[2], await body(request));
    if (m === 'POST' && seg[1] === 'users' && seg[3] === 'block') return admin.block(env, user, seg[2]);
  }
  throw new HttpError(404, 'Not found.');
}

const pageHeaders = env => ({
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000', 'X-Robots-Tag': 'noindex', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' " + new URL(env.SITE).origin + "; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(request, env, url);
      if (url.pathname === '/r/unsubscribe') return await readers.unsubscribe(env, request, url, pageHeaders(env));
      if (url.pathname.startsWith('/r/')) return await readers.handle(request, env, url);
      if (url.pathname === '/dev/outbox' && isLocal(env, request)) return json((await env.DB.prepare('SELECT * FROM dev_outbox ORDER BY id DESC LIMIT 40').all()).results);
      // Runs the daily reader emails as if it were another time, for the tests. Local only, like the outbox.
      if (url.pathname === '/dev/readers' && request.method === 'POST' && isLocal(env, request)) return json(await jobs.run(env, true, new Date(url.searchParams.get('at')), Number(url.searchParams.get('cap')) || undefined));
      if (url.pathname === '/t') return request.method === 'POST' ? await collect(env, request) : new Response(null, { status: 405 });
      if (url.pathname === '/healthz') return new Response('ok', { headers: { 'Cache-Control': 'no-store' } });
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/admin')) return new Response(shell(url.pathname === '/admin' ? 'admin' : 'portal', env), { headers: pageHeaders(env) });
      if (request.method === 'GET' && url.pathname === '/privacy') return new Response(privacy(env), { headers: pageHeaders(env) });
      return new Response('Not found', { status: 404 });
    } catch (e) { return failure(e, url.pathname); }
  },
  // A failed sync is logged and never holds up the daily tidying. Reader emails go out even when the vendor
  // work before them fails, and that failure is still reported.
  async scheduled(event, env) {
    const at = new Date(event.scheduledTime);
    try {
      await vendor.syncPublished(env, false).catch(e => console.log('sync', e.message));
      await admin.daily(env, at);
    } finally { await jobs.run(env, false, at); }
  },
};
