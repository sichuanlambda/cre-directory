/* My workspace: saved tools, calculator runs and renewal dates, kept in this browser (localStorage). Nothing is sent anywhere unless a reader signs in.
   Every page loads this file. With accounts switched on (accounts_url in data/site.json), js/accounts.js can sync it for a signed-in reader. */
(function () {
  'use strict';
  const KEY = 'cre-workspace', MAX_RUNS = 100, MAX_TOOLS = 300;
  const blank = () => ({ v: 1, updated: 0, profile: {}, tools: {}, runs: [] });
  const store = {
    read() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } },
    write(data) { try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; } },
  };
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const STATUS = ['considering', 'using', 'ruled-out'];
  // Everything read back (from storage or an imported file) goes through here, so a bad file cannot break or inject into a page.
  function clean(d) {
    const out = blank();
    if (!d || typeof d !== 'object') return out;
    out.updated = Number(d.updated) || 0;
    for (const k of ['role', 'units', 'size', 'property', 'state']) if (d.profile && d.profile[k]) out.profile[k] = str(String(d.profile[k]), 60);
    for (const [slug, t] of Object.entries(d.tools || {}).slice(0, MAX_TOOLS)) {
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(slug) || !t || typeof t !== 'object') continue;
      const price = Number(t.price), nd = Number(t.noticeDays);
      out.tools[slug] = { title: str(t.title, 120) || slug, at: Number(t.at) || 0, status: STATUS.includes(t.status) ? t.status : 'considering', note: str(t.note, 2000),
        price: t.price !== '' && t.price != null && isFinite(price) && price >= 0 ? price : null, renewal: isDate(t.renewal) ? t.renewal : '', noticeDays: t.noticeDays !== '' && t.noticeDays != null && isFinite(nd) && nd >= 0 && nd <= 730 ? Math.round(nd) : null };
    }
    for (const r of (Array.isArray(d.runs) ? d.runs : []).slice(0, MAX_RUNS)) {
      if (!r || typeof r !== 'object' || !/^\/[a-z0-9/-]+(#.*)?$/i.test(r.url || '')) continue;
      out.runs.push({ id: str(String(r.id || ''), 40) || String(Math.random()).slice(2), tool: str(r.tool, 80), title: str(r.title, 120), name: str(r.name, 80), url: str(r.url, 4000), at: Number(r.at) || 0,
        summary: (Array.isArray(r.summary) ? r.summary : []).slice(0, 6).map(s => ({ label: str(s && s.label, 80), value: str(s && s.value, 80) })), data: typeof r.data === 'string' ? r.data.slice(0, 60000) : undefined });
    }
    return out;
  }
  let state = clean(store.read());
  const subs = [];
  const emit = () => subs.forEach(f => { try { f(state); } catch (e) { /* one listener must not stop the others */ } });
  function commit(change) {
    // Read first so two open tabs do not overwrite each other.
    state = clean(store.read()); change(state); state.updated = Date.now();
    const ok = store.write(state); emit(); if (ok) window.dispatchEvent(new Event('cre-workspace-edit')); return ok;
  }
  window.addEventListener('storage', e => { if (e.key === KEY) { state = clean(store.read()); emit(); } });
  const W = window.CREWorkspace = {
    get: () => JSON.parse(JSON.stringify(state)),
    on: f => { subs.push(f); },
    has: slug => !!state.tools[slug],
    saveTool: (slug, title, patch) => commit(s => { s.tools[slug] = { title, at: Date.now(), status: 'considering', note: '', price: null, renewal: '', noticeDays: null, ...s.tools[slug], ...patch }; }),
    updateTool: (slug, patch) => commit(s => { if (s.tools[slug]) Object.assign(s.tools[slug], patch); }),
    removeTool: slug => commit(s => { delete s.tools[slug]; }),
    addRun: run => commit(s => { s.runs.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now(), ...run }); s.runs = s.runs.slice(0, MAX_RUNS); }),
    renameRun: (id, name) => commit(s => { const r = s.runs.find(x => x.id === id); if (r) r.name = String(name).slice(0, 80); }),
    removeRun: id => commit(s => { s.runs = s.runs.filter(x => x.id !== id); }),
    setProfile: p => commit(s => { Object.assign(s.profile, p); }),
    exportJSON: () => JSON.stringify(state, null, 2),
    importJSON: text => { let d; try { d = JSON.parse(text); } catch (e) { return false; } if (!d || d.v !== 1) return false; const add = clean(d); return commit(s => { s.tools = { ...s.tools, ...add.tools }; const ids = new Set(s.runs.map(r => r.id)); s.runs = s.runs.concat(add.runs.filter(r => !ids.has(r.id))).slice(0, MAX_RUNS); Object.assign(s.profile, add.profile); }); },
    // Used by js/accounts.js when a reader is signed in: swap in a merged copy without marking it as a new edit.
    replace: d => { state = clean(d); const ok = store.write(state); emit(); return ok; },
    clear: () => commit(s => { Object.assign(s, blank()); }),
  };

  const track = (name, props) => { try { if (window.plausible) window.plausible(name, { props }); } catch (e) { /* optional */ } };
  function navLink() {
    const links = document.querySelector('nav .nav-links');
    if (!links) return;
    let a = links.querySelector('a[data-workspace]');
    const n = Object.keys(state.tools).length + state.runs.length;
    if (!n) { if (a) a.remove(); return; }
    if (!a) { a = document.createElement('a'); a.href = '/workspace/'; a.dataset.workspace = ''; if (location.pathname === '/workspace/') a.className = 'active'; links.append(a); }
    a.textContent = `Saved (${n})`;
  }
  function saveButton() {
    const m = /^\/products\/([A-Za-z0-9_-]+)\/$/.exec(location.pathname), box = document.querySelector('.hero-actions'), h1 = document.querySelector('.product-hero h1');
    if (!m || !box || !h1 || box.querySelector('[data-save]')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.save = ''; b.className = 'cta-btn cta-btn-outline';
    const paint = () => { const on = W.has(m[1]); b.textContent = on ? '✓ Saved' : 'Save'; b.setAttribute('aria-pressed', String(on)); b.title = on ? 'Remove from your workspace' : 'Save to your workspace on this device'; };
    b.addEventListener('click', () => { if (W.has(m[1])) W.removeTool(m[1]); else { if (!W.saveTool(m[1], h1.textContent.trim())) { b.textContent = 'This browser blocks saving'; return; } track('Save tool', { slug: m[1] }); } });
    W.on(paint); paint(); box.append(b);
  }
  // Guides and comparisons: save every tool on the page to the shortlist in one press.
  function saveList() {
    const guide = /^\/guides\/[a-z0-9-]+\.html$/.test(location.pathname), cmp = /^\/compare\/[^/]+\/$/.test(location.pathname);
    if (!guide && !cmp) return;
    const found = new Map(), slugOf = a => (/^\/products\/([A-Za-z0-9_-]+)\/$/.exec(a.getAttribute('href') || '') || [])[1];
    if (guide) for (const h of document.querySelectorAll('article h3')) { const m = /^\s*\d+\.\s+(.+)/.exec(h.textContent), box = m && h.parentElement.parentElement, a = box && box.querySelector('a[href^="/products/"]'); if (a && slugOf(a)) found.set(slugOf(a), m[1].trim()); }
    else for (const a of document.querySelectorAll('.cmp-table thead a[href^="/products/"]')) { const t = a.textContent.trim(); if (t && slugOf(a)) found.set(slugOf(a), t); }
    if (found.size < 2) return;
    const at = guide ? document.querySelector('article header') : document.querySelector('.cmp-table-wrap');
    if (!at) return;
    const b = document.createElement('button'), bar = document.createElement('div');
    b.type = 'button'; b.className = 'cta-btn cta-btn-outline cta-btn-sm'; b.style.cssText = 'font-family:inherit;cursor:pointer;border-width:1px';
    const left = () => [...found].filter(([k]) => !W.has(k));
    const paint = () => { const n = left().length; b.textContent = n ? `Save ${n === found.size ? 'these' : 'the other'} ${n} tool${n === 1 ? '' : 's'} to my shortlist` : '✓ All saved. Open my workspace'; };
    b.addEventListener('click', () => { const l = left(); if (!l.length) { location.href = '/workspace/'; return; } if (!l.every(([k, t]) => W.saveTool(k, t))) { b.textContent = 'This browser blocks saving'; return; } track('Save list', { page: location.pathname }); });
    W.on(paint); paint(); bar.style.cssText = guide ? 'margin:-20px 0 32px' : 'margin:16px 0'; bar.append(b); at.after(bar);
  }
  const start = () => { W.on(navLink); navLink(); saveButton(); saveList(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
