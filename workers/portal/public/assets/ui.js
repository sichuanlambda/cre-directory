// DOM helpers. Text always goes in as text, never as HTML.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(x => x != null && x !== false).map(x => (x instanceof Node ? x : String(x))));
  return el;
}
export const $app = document.getElementById('app'), $nav = document.getElementById('nav'), SITE = document.body.dataset.site;
export const render = (...k) => { $app.replaceChildren(...k.flat(Infinity).filter(Boolean)); scrollTo(0, 0); };
export async function api(method, path, body, raw) {
  const r = await fetch('/api' + path, { method, headers: raw ? { 'Content-Type': raw.type } : body ? { 'Content-Type': 'application/json' } : {}, body: raw || (body ? JSON.stringify(body) : undefined) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Please try again.'), { status: r.status, data: d });
  return d;
}
// Runs an async action from a button, with the error shown next to it.
export function act(btn, fn) {
  return async e => {
    e?.preventDefault?.();
    const b = btn || e.currentTarget, host = b.closest('.card,.bar,form') || b.parentElement;
    host.querySelector(':scope > .note.bad.act')?.remove();
    b.disabled = true;
    try { await fn(e); } catch (x) { host.append(h('p', { class: 'note bad act', role: 'alert' }, x.message)); if (x.status === 401) setTimeout(() => location.reload(), 1500); } finally { b.disabled = false; }
  };
}
export const button = (label, cls, fn) => { const b = h('button', { type: 'button', class: 'btn ' + cls }, label); b.addEventListener('click', act(b, fn)); return b; };
export const when = t => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const STATUS = { draft: ['Draft', ''], submitted: ['In review', 'info'], approving: ['In review', 'info'], changes_requested: ['Needs a change', 'warn'], approved: ['Approved, going live', 'ok'], published: ['Live', 'ok'], failed: ['Approved, being fixed', 'warn'], rejected: ['Not accepted', 'bad'], pending: ['Waiting for us', 'warn'], denied: ['Not confirmed', 'bad'], processed: ['Listed', 'ok'] };
export const chip = s => h('span', { class: 'chip ' + (STATUS[s]?.[1] || '') }, STATUS[s]?.[0] || s);

export function signIn(onDone, admin) {
  let challenge;
  const email = h('input', { type: 'email', required: true, autocomplete: 'email', id: 'email', placeholder: 'you@company.com' });
  const code = h('input', { type: 'text', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, id: 'code', required: true });
  const step = h('div');
  const first = () => {
    const b = h('button', { class: 'btn primary', type: 'submit' }, 'Email me a code');
    const f = h('form', {}, h('label', { class: 'f' }, h('span', { class: 'l' }, 'Work email'), email, !admin && h('span', { class: 'hint' }, "Use your company address. It is how we know you work there.")), b);
    f.addEventListener('submit', act(b, async () => { challenge = (await api('POST', '/auth/code', { email: email.value })).challenge; second(); }));
    step.replaceChildren(f);
  };
  const second = () => {
    const b = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
    const f = h('form', {}, h('p', { class: 'small' }, `We sent a 6-digit code to ${email.value}. It works for 10 minutes.`), h('br'), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Code'), code), h('div', { class: 'acts' }, b, h('button', { type: 'button', class: 'link', onclick: first }, 'Use another email')));
    f.addEventListener('submit', act(b, async () => { await api('POST', '/auth/verify', { challenge, code: code.value }); onDone(); }));
    step.replaceChildren(f); code.focus();
  };
  first();
  render(h('div', { class: 'auth' }, h('h1', {}, admin ? 'Review queue' : 'Manage your listing'), h('p', { class: 'lead' }, admin ? 'Sign in with a reviewer email.' : 'Sign up or sign in to add your product, or update a listing you already have. We review everything before it goes live. Listings are free.'), h('div', { class: 'card' }, step)));
}
export function navFor(user, refresh) {
  $nav.replaceChildren(h('span', {}, user.email), ...(user.isAdmin ? [h('a', { href: location.pathname === '/admin' ? '/' : '/admin' }, location.pathname === '/admin' ? 'Vendor view' : 'Review queue')] : []), h('button', { type: 'button', onclick: async () => { await api('POST', '/auth/sign-out', {}); location.assign('/'); } }, 'Sign out'));
}

/* ---- listing form, shared by the vendor editor and the review page ---- */
export function listingForm(schema, data, { base = null, only = null, onchange = () => {} } = {}) {
  const get = {}, box = {}, root = h('div');
  const errBox = k => h('span', { class: 'err', id: `e-${k}`, hidden: true });
  const field = (k, f, control, hint, group) => {
    const e = errBox(k), label = [f.label, f.required && h('span', { class: 'req' }, ' *')];
    const el = group ? h('fieldset', {}, h('legend', {}, label), control, hint && h('span', { class: 'hint' }, hint), e) : h('label', { class: 'f' }, h('span', { class: 'l' }, label), control, hint && h('span', { class: 'hint' }, hint), e);
    box[k] = el; return el;
  };
  const HINTS = { tagline: 'One plain sentence about what it does.', description: 'What it does, who it is for and how it is sold. Plain facts; please leave out superlatives.', roles: 'One per line, such as Property Managers.', integrations: 'One per line. Only list integrations your customers can use today.', starting_price: 'Such as $49/month. Leave empty if pricing is quote-based.', categories: 'Choose up to three.', api_docs_url: 'Only if buyers can read it without signing in.' };
  for (const [k, f] of Object.entries(schema)) {
    if (only && !only.includes(k)) continue;
    const v = data[k];
    if (f.type === 'text' || f.type === 'url' || f.type === 'long') {
      const i = f.type === 'long' ? h('textarea', { rows: 7, maxLength: f.max }) : h('input', { type: f.type === 'url' ? 'url' : 'text', maxLength: f.max || 200, placeholder: f.type === 'url' ? 'https://' : '' });
      i.value = v || '';
      const count = f.max && f.max > 80 ? h('span', { class: 'hint' }) : null, upd = () => count && (count.textContent = `${i.value.trim().length} of ${f.max} characters`); upd();
      i.addEventListener('input', upd); get[k] = () => i.value; root.append(field(k, f, [i, count].filter(Boolean), HINTS[k]));
    } else if (f.type === 'choice') {
      const opts = v && !f.options.includes(v) ? [v, ...f.options] : f.options;
      const s = h('select', {}, h('option', { value: '' }, 'Choose one'), opts.map(o => h('option', { value: o }, o))); s.value = v || ''; get[k] = () => s.value; root.append(field(k, f, s, HINTS[k]));
    } else if (f.type === 'enum') {
      const opts = [...f.options, ...(v || []).filter(x => !f.options.includes(x))], cb = opts.map(o => h('input', { type: 'checkbox', value: o, checked: (v || []).includes(o) }));
      // Keeps the existing order, because the first category is the main one.
      get[k] = () => { const on = cb.filter(c => c.checked).map(c => c.value); return [...(v || []).filter(x => on.includes(x)), ...on.filter(x => !(v || []).includes(x))]; };
      root.append(field(k, f, h('div', { class: 'checks' }, cb.map(c => h('label', {}, c, c.value))), k === 'categories' && v?.length ? `Choose up to three. ${v[0]} is the main one.` : HINTS[k], true));
    } else if (f.type === 'list') {
      const t = h('textarea', { rows: 4 }); t.value = (v || []).join('\n'); get[k] = () => t.value.split('\n').map(s => s.trim()).filter(Boolean); root.append(field(k, f, t, HINTS[k]));
    } else if (f.type === 'bool') {
      const c = h('input', { type: 'checkbox', checked: v === true }); get[k] = () => c.checked; const el = h('div', {}, h('label', { class: 'tick' }, c, f.label), errBox(k)); box[k] = el; root.append(el);
    } else if (f.type === 'year') {
      const i = h('input', { type: 'number', min: 1850, max: new Date().getFullYear() }); i.value = v || ''; get[k] = () => (i.value === '' ? null : Number(i.value)); root.append(field(k, f, i));
    } else if (f.type === 'rows') {
      const list = h('div'), rows = [];
      const add = (r = {}) => { const cols = Object.entries(f.columns).map(([c, max]) => { const i = h('input', { type: 'text', maxLength: max, placeholder: c[0].toUpperCase() + c.slice(1), 'aria-label': `Plan ${c}` }); i.value = r[c] || ''; return [c, i]; }); const row = { cols }; const el = h('div', { class: 'sub' }, h('div', { class: 'line three' }, cols.map(x => x[1]), h('button', { type: 'button', class: 'btn sm', onclick: () => { rows.splice(rows.indexOf(row), 1); el.remove(); onchange(); } }, 'Remove'))); rows.push(row); list.append(el); };
      (v || []).forEach(add); get[k] = () => rows.map(r => Object.fromEntries(r.cols.map(([c, i]) => [c, i.value]))).filter(r => Object.values(r).some(Boolean));
      root.append(field(k, f, [list, h('button', { type: 'button', class: 'btn sm', onclick: () => rows.length < f.max && add() }, 'Add a plan')], null, true));
    } else if (f.type === 'groups') {
      const list = h('div'), groups = [];
      const addG = (g = { features: [{}] }) => {
        const name = h('input', { type: 'text', maxLength: f.nameMax, placeholder: 'Group, such as Reporting', 'aria-label': 'Feature group name' }); name.value = g.name || '';
        const fl = h('div'), feats = [], G = { name, feats };
        const addF = (x = {}) => { const a = h('input', { type: 'text', maxLength: f.nameMax, placeholder: 'Feature', 'aria-label': 'Feature name' }), b = h('input', { type: 'text', maxLength: f.descMax, placeholder: 'One sentence about it', 'aria-label': 'Feature description' }); a.value = x.name || ''; b.value = x.description || ''; const F = { a, b }, el = h('div', { class: 'line' }, a, b, h('button', { type: 'button', class: 'btn sm', onclick: () => { feats.splice(feats.indexOf(F), 1); el.remove(); onchange(); } }, 'Remove')); feats.push(F); fl.append(el); };
        (g.features || []).forEach(addF);
        const el = h('div', { class: 'sub' }, h('div', { class: 'line' }, name, h('span'), h('button', { type: 'button', class: 'btn sm', onclick: () => { groups.splice(groups.indexOf(G), 1); el.remove(); onchange(); } }, 'Remove group')), fl, h('button', { type: 'button', class: 'btn sm', onclick: () => feats.length < f.itemsMax && addF() }, 'Add a feature'));
        groups.push(G); list.append(el);
      };
      (v || []).forEach(addG); get[k] = () => groups.map(g => ({ name: g.name.value, features: g.feats.map(x => ({ name: x.a.value, description: x.b.value })).filter(x => x.name || x.description) })).filter(g => g.name || g.features.length);
      root.append(field(k, f, [list, h('button', { type: 'button', class: 'btn sm', onclick: () => groups.length < f.max && addG() }, 'Add a feature group')], null, true));
    }
  }
  root.addEventListener('input', onchange);
  return {
    el: root,
    value: () => ({ ...data, ...Object.fromEntries(Object.entries(get).map(([k, g]) => [k, g()])) }),
    errors: map => { let first; for (const [k, el] of Object.entries(box)) { const m = (map || {})[k], e = el.querySelector(`#e-${k}`); el.classList.toggle('bad', !!m); e.hidden = !m; e.textContent = m ? m.join(' ') : ''; if (m && !first) first = el; } return first; },
    base,
  };
}
export function show(f, v) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '(empty)';
  if (f.type === 'bool') return v ? 'Yes' : 'No';
  if (f.type === 'rows') return v.map(r => [r.name, r.price, r.description].filter(Boolean).join(' | ')).join('\n');
  if (f.type === 'groups') return v.map(g => `${g.name}\n${g.features.map(x => `  ${x.name}${x.description ? ': ' + x.description : ''}`).join('\n')}`).join('\n');
  return Array.isArray(v) ? v.join(f.type === 'list' ? '\n' : ', ') : String(v);
}
