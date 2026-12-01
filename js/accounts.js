/* Reader accounts: sign in with an emailed code, keep the workspace in sync, get reminders, compare prices.
   Loaded only when accounts_url is set in data/site.json. API: workers/portal, routes under /r. */
(function (root, make) { const x = make(); if (typeof module === 'object' && module.exports) module.exports = x; else x.start(); })(this, function () {
  'use strict';
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Three-way merge. Whatever changed here since the last sync wins for that item; everything else comes from the server.
  function merge(base, local, remote) {
    const map = (b, l, r) => { const out = {}; for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) { const changed = !same(l[k], b[k]); const v = changed ? l[k] : r[k]; if (v !== undefined) out[k] = v; } return out; };
    const byId = a => Object.fromEntries((a || []).map(x => [x.id, x]));
    const b = base || { profile: {}, tools: {}, runs: [] };
    return { v: 1, updated: Math.max(local.updated || 0, remote.updated || 0), profile: map(b.profile || {}, local.profile || {}, remote.profile || {}), tools: map(b.tools || {}, local.tools || {}, remote.tools || {}), runs: Object.values(map(byId(b.runs), byId(local.runs), byId(remote.runs))).sort((x, y) => y.at - x.at).slice(0, 100) };
  }
  function start() {
    const API = (document.currentScript && document.currentScript.dataset.accounts) || '', W = window.CREWorkspace, KEY = 'cre-account';
    if (!API) return;
    const read = () => { try { const a = JSON.parse(localStorage.getItem(KEY) || 'null'); return a && typeof a.token === 'string' && a.expires > Date.now() ? a : null; } catch (e) { return null; } };
    const write = a => { try { if (a) localStorage.setItem(KEY, JSON.stringify(a)); else localStorage.removeItem(KEY); } catch (e) { /* signed out on next load */ } };
    let acc = read(), busy = false, again = false;
    const call = async (method, p, body) => {
      const r = await fetch(API + '/r' + p, { method, headers: { ...(acc ? { Authorization: 'Bearer ' + acc.token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      let d = {}; try { d = await r.json(); } catch (e) { /* empty body */ }
      if (r.status === 401 && acc) { acc = null; write(null); paint(); }
      return { status: r.status, d };
    };
    async function sync() {
      if (!acc || !W) return; if (busy) { again = true; return; }
      busy = true;
      try {
        let r = await call('GET', '/workspace'); if (r.status !== 200) return;
        for (let i = 0; i < 3; i++) {
          const remote = r.d.data || { profile: {}, tools: {}, runs: [] }, local = W.get(), next = merge(acc.base, local, remote);
          if (same({ ...next, updated: 0 }, { ...remote, v: 1, updated: 0 })) { W.replace(next); acc = { ...acc, base: W.get(), version: r.d.version, at: Date.now() }; write(acc); break; }
          const put = await call('PUT', '/workspace', { baseVersion: r.d.version || 0, data: next });
          if (put.status === 200) { W.replace(next); acc = { ...acc, base: W.get(), version: put.d.version, at: Date.now() }; write(acc); break; }
          if (put.status !== 409) break;
          r = put;
        }
      } catch (e) { /* offline: the next edit or visit tries again */ } finally { busy = false; if (again) { again = false; sync(); } }
    }
    let t; window.addEventListener('cre-workspace-edit', () => { clearTimeout(t); t = setTimeout(sync, 1500); });
    window.addEventListener('storage', e => { if (e.key === KEY) acc = read(); });

    const el = (...a) => window.CREKit.el(...a);
    let panel = null, challenge = null, mail = '';
    function paint() {
      const host = document.getElementById('ws-root'); if (!host || !window.CREKit) return;
      if (!panel) { panel = el('section', { class: 'ws-section ws-account' }); host.before(panel); }
      const msg = el('p', { class: 'tool-note', role: 'status' }), say = x => { msg.textContent = x; };
      if (acc) {
        const box = el('div', {});
        panel.replaceChildren(el('h2', { text: 'Your account' }), el('p', {}, 'Signed in as ', el('strong', { text: acc.email }), '. Your workspace syncs to every device you sign in on.'), box, msg,
          el('div', { class: 'tool-actions' }, el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: async () => { await call('POST', '/auth/sign-out', {}).catch(() => {}); acc = null; write(null); paint(); } }, 'Sign out'),
            el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: async () => { const r = await call('POST', '/auth/sign-out-everywhere', {}).catch(() => ({ status: 0, d: {} })); if (r.status === 200) { acc = null; write(null); paint(); } else say(r.d.error || 'That did not work.'); } }, 'Sign out everywhere'),
            el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: async () => { const r = await call('GET', '/me/export'); if (r.status === 200) window.CREKit.download('cre-account.json', 'application/json', JSON.stringify(r.d, null, 2)); else say(r.d.error || 'That did not work.'); } }, 'Download my data'),
            el('button', { type: 'button', class: 'link-btn', onclick: async () => { if (!confirm('Delete your account and everything we keep in it? The copy in this browser stays.')) return; const r = await call('DELETE', '/me'); if (r.status === 200) { acc = null; write(null); paint(); } else say(r.d.error || 'That did not work.'); } }, 'Delete account')));
        call('GET', '/me').then(r => {
          if (r.status !== 200) return; const s = r.d.settings || {};
          const opt = (k, label) => el('label', { class: 'ws-opt' }, el('input', { type: 'checkbox', checked: !!s[k], onchange: async e => { const x = await call('PATCH', '/me', { [k]: e.target.checked }); say(x.status === 200 ? 'Saved.' : x.d.error || 'That did not work.'); } }), ' ' + label);
          box.replaceChildren(opt('reminders', 'Email me 60, 30 and 7 days before a notice date'), opt('alerts', 'Email me when a tool I saved changes its price or leaves the directory'));
        }).catch(() => say('We could not reach your account just now. This browser copy still works.'));
        prices();
        return;
      }
      const go = async e => {
        e.preventDefault();
        try {
          if (!challenge) { mail = panel.querySelector('#acc-email').value.trim(); const r = await call('POST', '/auth/code', { email: mail }); if (r.status !== 200) return say(r.d.error || 'That did not work.'); challenge = r.d.challenge; paint(); return; }
          const r = await call('POST', '/auth/verify', { challenge, code: panel.querySelector('#acc-code').value });
          if (r.status !== 200) return say(r.d.error || 'That did not work.');
          acc = { token: r.d.token, email: r.d.email, expires: r.d.expires, base: null, version: 0 }; challenge = null; write(acc); window.CREKit.track('Reader signed in'); paint(); sync();
        } catch (err) { say('We could not reach the account service. Try again in a minute.'); }
      };
      panel.replaceChildren(el('h2', { text: 'Keep this on every device' }), el('p', { class: 'tool-note', text: 'Sign in with an emailed code. No password. You get your workspace anywhere, renewal reminders, and alerts when a tool you saved changes its price.' }),
        el('form', { class: 'ws-signin', onsubmit: go }, challenge
          ? el('div', { class: 'tool-field' }, el('label', { for: 'acc-code', text: `Code sent to ${mail}` }), el('input', { id: 'acc-code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 8, required: true }))
          : el('div', { class: 'tool-field' }, el('label', { for: 'acc-email', text: 'Email' }), el('input', { id: 'acc-email', type: 'email', autocomplete: 'email', required: true, maxlength: 200, value: mail })),
          el('button', { type: 'submit', class: 'cta-btn cta-btn-sm' }, challenge ? 'Sign in' : 'Send me a code'), challenge ? el('button', { type: 'button', class: 'link-btn', onclick: () => { challenge = null; paint(); } }, 'Use another email') : null), msg,
        el('p', { class: 'tool-note' }, 'Vendors never see who saved what, and we do not sell it. ', el('a', { href: API + '/privacy' }, 'Privacy')));
    }
    // What other readers pay, for tools in use with a price entered. Share one to see the ranges.
    async function prices() {
      if (!W) return;
      const mine = Object.entries(W.get().tools).filter(([, x]) => x.status === 'using' && x.price > 0).slice(0, 12); if (!mine.length) return;
      const list = el('div', {}), money = n => '$' + Math.round(n).toLocaleString('en-US');
      panel.append(el('h3', { text: 'What others pay' }), el('p', { class: 'tool-note', text: 'Share what you pay and see the middle of the range. A range appears once eight people at five or more companies have shared. Your entry is never shown on its own.' }), list);
      for (const [slug, x] of mine) {
        const out = el('span', { class: 'tool-note' }), basis = el('select', { 'aria-label': `How ${x.title} is charged` }, [['total', 'in total'], ['per_user', 'per user'], ['per_unit', 'per unit']].map(o => el('option', { value: o[0], text: o[1] })));
        const show = r => { out.textContent = r.d.n ? `${r.d.n} reports: ${money(r.d.p25)} to ${money(r.d.p75)}, middle ${money(r.d.median)} a month` : r.d.reason === 'too_few' ? 'Not enough reports yet.' : 'Share yours to see the range.'; };
        list.append(el('div', { class: 'ws-run' }, el('span', {}, `${x.title}, ${money(x.price)} a month `, basis), el('span', {}, out, ' ', el('button', { type: 'button', class: 'link-btn', onclick: async () => { const r = await call('POST', '/prices', { slug, monthly_usd: x.price, basis: basis.value, quantity: null, year: new Date().getFullYear(), term_months: null }); if (r.status !== 200) { out.textContent = r.d.error || 'That did not work.'; return; } show(await call('GET', '/prices/' + slug)); } }, 'Share'))));
        call('GET', '/prices/' + slug).then(show).catch(() => {});
      }
    }
    const begin = () => { paint(); if (acc && (location.pathname === '/workspace/' || !acc.at || Date.now() - acc.at > 300000)) sync().then(() => { if (location.pathname === '/workspace/') window.dispatchEvent(new Event('cre-workspace-synced')); }); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin); else begin();
  }
  return { merge, start };
});
