// CRE Software Directory vendor portal: sign in, claim or submit a listing, propose changes.
// Nothing a vendor does here reaches the site until someone in ADMIN_EMAILS approves it.
import { HttpError, json, isLocal } from './util.js';
import * as auth from './auth.js';
import * as vendor from './vendor.js';
import * as admin from './admin.js';
import { shell, privacy, terms } from './pages.js';
import * as consent from './consent.js';
import * as signups from './signups.js';
import { collect } from './stats.js';
import { FIELDS, IMAGE_LIMITS } from '../shared/listing.mjs';

async function body(request) {
  if (!/^application\/json\b/.test(request.headers.get('Content-Type') || '')) throw new HttpError(415, 'Send JSON.');
  const t = await request.text();
  if (t.length > 120000) throw new HttpError(413, 'That is too large.');
  try { const v = JSON.parse(t || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* below */ }
  throw new HttpError(400, 'Send JSON.');
}

async function api(request, env, url) {
  const m = request.method, p = url.pathname.slice(4), seg = p.split('/').filter(Boolean);
  // Every change must come from a page on this origin.
  if (m !== 'GET' && request.headers.get('Origin') !== url.origin) throw new HttpError(403, 'Open the portal directly to do this.');
  if (m === 'POST' && p === '/auth/code') return auth.requestCode(env, request, await body(request));
  if (m === 'POST' && p === '/auth/verify') return auth.verifyCode(env, request, await body(request));
  if (m === 'POST' && p === '/auth/sign-out') return auth.signOut(env, request);
  if (m === 'POST' && p === '/visit') return signups.visit(env, request, await body(request));
  if (m === 'GET' && p === '/schema') return json({ fields: FIELDS, images: IMAGE_LIMITS, topics: vendor.TOPICS }, 200, { 'Cache-Control': 'public, max-age=300' });

  const user = await auth.currentUser(env, request);
  if (!user) throw new HttpError(401, 'Please sign in.');
  if (p === '/me') { if (m === 'GET') return vendor.me(env, request, user); if (m === 'PATCH') return vendor.updateMe(env, user, await body(request)); if (m === 'DELETE') return vendor.deleteMe(env, user); }
  if (m === 'GET' && p === '/me/export') return vendor.exportMe(env, user);
  if (m === 'POST' && p === '/auth/sign-out-everywhere') return auth.signOutEverywhere(env, user);
  if (m === 'POST' && p === '/me/terms') return consent.accept(env, user, await body(request));
  // Their own account and data above stay reachable without agreeing; everything below needs it.
  if (!user.isAdmin && !consent.agreed(user)) throw new HttpError(403, 'We have added terms for the vendor portal. Reload this page to read them and carry on.', { needsTerms: true });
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
    if (m === 'GET' && seg[1] === 'signups') return signups.report(env, url);
    if (m === 'GET' && seg[1] === 'contacts.csv') return signups.contacts(env, request, user);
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
      if (url.pathname === '/dev/outbox' && isLocal(env, request)) return json((await env.DB.prepare('SELECT * FROM dev_outbox ORDER BY id DESC LIMIT 40').all()).results);
      if (url.pathname === '/t') return request.method === 'POST' ? await collect(env, request) : new Response(null, { status: 405 });
      if (url.pathname === '/healthz') return new Response('ok', { headers: { 'Cache-Control': 'no-store' } });
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/admin')) return new Response(shell(url.pathname === '/admin' ? 'admin' : 'portal', env), { headers: pageHeaders(env) });
      if (request.method === 'GET' && url.pathname === '/privacy') return new Response(privacy(env), { headers: pageHeaders(env) });
      if (request.method === 'GET' && url.pathname === '/terms') return new Response(terms(env), { headers: pageHeaders(env) });
      if (url.pathname === '/unsubscribe' && ['GET', 'POST'].includes(request.method)) { const r = await consent.unsubscribe(env, request, url); return new Response(r.html, { status: r.status, headers: pageHeaders(env) }); }
      return new Response('Not found', { status: 404 });
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, e.status);
      console.log('error', url.pathname, e && e.stack);
      return json({ error: 'Something went wrong on our side. Please try again.' }, 500);
    }
  },
  async scheduled(event, env) { await vendor.syncPublished(env, false).catch(e => console.log('sync', e.message)); await admin.daily(env, new Date(event.scheduledTime)); },
};
