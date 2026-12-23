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
export const render = (...k) => { $app.replaceChildren(...k.flat(Infinity).filter(Boolean)); scrollTo(0, 0); $app.focus({ preventScroll: true }); };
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
    const b = btn || e.currentTarget, host = b.closest('dialog,.card,.bar,form') || b.parentElement;
    host.querySelector(':scope > .note.bad.act')?.remove();
    b.disabled = true;
    try { await fn(e); } catch (x) { host.append(h('p', { class: 'note bad act', role: 'alert' }, x.message)); if (x.status === 401) setTimeout(() => location.reload(), 1500); } finally { b.disabled = false; }
  };
}
export const button = (label, cls, fn) => { const b = h('button', { type: 'button', class: 'btn ' + cls }, label); b.addEventListener('click', act(b, fn)); return b; };
export const when = t => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const STATUS = { draft: ['Not sent yet', ''], submitted: ['In review', 'info'], approving: ['In review', 'info'], changes_requested: ['Needs a change', 'warn'], approved: ['Approved, going live', 'ok'], published: ['Live', 'ok'], failed: ['Approved, being fixed', 'warn'], rejected: ['Not accepted', 'bad'], pending: ['Waiting for us', 'warn'], denied: ['Not confirmed', 'bad'], processed: ['Listed', 'ok'], invited: ['Invited', ''], open: ['With our editors', 'info'], done: ['Done', 'ok'], declined: ['Not changed', 'warn'], blocked: ['Blocked', 'bad'], active: ['Active', 'ok'] };
export const chip = s => h('span', { class: 'chip ' + (STATUS[s]?.[1] || '') }, STATUS[s]?.[0] || s);

export const toast = t => { const e = h('div', { class: 'toast', role: 'status' }, t); document.body.append(e); setTimeout(() => e.remove(), 3200); };
export const ago = t => { if (!t) return ''; const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : when(t); };
export const logoOf = (src, title) => (src ? h('img', { class: 'logo', src: src.startsWith('/') ? SITE + src : src, alt: '' }) : h('span', { class: 'logo none', 'aria-hidden': 'true' }, (title || '?')[0].toUpperCase()));
export const fold = (title, ...k) => h('details', { class: 'card fold' }, h('summary', {}, title), k);
export const meter = c => (c ? h('div', {}, h('span', { class: 'small muted' }, `${c.score}% filled in`), h('progress', { max: 100, value: c.score, 'aria-label': `${c.score}% filled in` })) : null);

// Where this person came from. Kept for this tab only, so it survives the wait for the code email.
export const arrival = (() => {
  const q = new URLSearchParams(location.search); let a = null;
  try { a = JSON.parse(sessionStorage.getItem('cre-arrival') || 'null'); } catch { /* private window */ }
  if (!a) {
    let ref = ''; try { const u = new URL(document.referrer); if (u.origin !== location.origin) ref = u.hostname; } catch { /* none */ }
    a = { from: q.get('from') || (/^[A-Za-z0-9_-]+$/.test(q.get('claim') || '') ? `/products/${q.get('claim')}/` : ''), ref };
    try { sessionStorage.setItem('cre-arrival', JSON.stringify(a)); } catch { /* private window */ }
  }
  return a;
})();
export function signInCard(onDone, admin) {
  let challenge;
  const email = h('input', { type: 'email', required: true, autocomplete: 'email', id: 'email', placeholder: 'you@company.com' });
  const code = h('input', { type: 'text', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, id: 'code', required: true });
  const step = h('div');
  const send = async () => { challenge = (await api('POST', '/auth/code', { email: email.value, ...arrival })).challenge; };
  const first = () => {
    const b = h('button', { class: 'btn primary', type: 'submit' }, 'Email me a code');
    const f = h('form', {}, h('label', { class: 'f' }, h('span', { class: 'l' }, admin ? 'Reviewer email' : 'Work email'), email, !admin && h('span', { class: 'hint' }, 'Use your company address. It shows us you work there.')), b, !admin && h('p', { class: 'hint' }, 'New here? This creates your account. Read the ', h('a', { href: '/terms' }, 'terms'), ' and ', h('a', { href: '/privacy' }, 'how we use your details'), '.'));
    f.addEventListener('submit', act(b, async () => { await send(); second(); }));
    step.replaceChildren(f);
  };
  const second = () => {
    const b = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
    const again = h('button', { type: 'button', class: 'link' }, 'Send a new code'); again.addEventListener('click', act(again, async () => { await send(); code.value = ''; toast('New code sent'); }));
    const f = h('form', {}, h('p', { class: 'small' }, `We sent a 6-digit code to ${email.value}. It works for 10 minutes.`), h('label', { class: 'f gap' }, h('span', { class: 'l' }, 'Code'), code), h('div', { class: 'acts' }, b, again, h('button', { type: 'button', class: 'link', onclick: first }, 'Use another email')));
    f.addEventListener('submit', act(b, async () => { await api('POST', '/auth/verify', { challenge, code: code.value }); onDone(); }));
    code.value = ''; step.replaceChildren(f); code.focus();
  };
  first();
  return h('div', { class: 'card auth' }, h('h2', {}, admin ? 'Reviewer sign-in' : 'Sign in or sign up'), step);
}
export function navFor(user, links, current) {
  $nav.replaceChildren(...links.map(([label, href, n]) => h('a', { href, 'aria-current': current === label ? 'page' : null }, label, n ? h('span', { class: 'n' }, n) : null)), h('button', { type: 'button', title: user.email, onclick: async () => { await api('POST', '/auth/sign-out', {}); location.assign('/'); } }, 'Sign out'));
}
export function thread(list, me, send, title = 'Messages', hint = '') {
  const box = h('div', { class: 'msgs' }), t = h('textarea', { rows: 3, maxLength: 2000, 'aria-label': 'Message' });
  const draw = l => box.replaceChildren(...l.map(m => h('div', { class: 'msg' + (m.author === me ? ' mine' : '') }, h('small', {}, `${m.author === me ? 'You' : m.author === 'reviewer' ? 'Our reviewers' : m.email || 'Vendor'}, ${when(m.at)}`), m.body)));
  draw(list);
  return h('details', { class: 'card fold', open: list.length > 0 }, h('summary', {}, title, list.length ? h('span', { class: 'chip info' }, list.length) : null), hint && h('p', { class: 'hint' }, hint), box, t, h('div', { class: 'acts gap' }, button('Send', 'sm', async () => { draw(await send(t.value)); t.value = ''; toast('Sent'); })));
}
const svg = (t, a = {}, ...k) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [n, v] of Object.entries(a)) e.setAttribute(n, v); e.append(...k); return e; };
// One measure, one chart, one bar a week. Hover, touch or arrow keys read a week.
const dayText = d => new Date(d + 'T00:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
export function bars(weeks, key, label) {
  const W = 720, H = 180, L = 34, B = 24, T = 10, max = Math.max(...weeks.map(d => d[key])), step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find(x => x * 4 >= max) || Math.ceil(max / 4), top = Math.max(step * Math.ceil(max / step), step * (max ? 1 : 4)), n = weeks.length, bw = (W - L) / n, y = v => T + (H - B - T) * (1 - v / top);
  const say = w => `${dayText(w.from)} to ${dayText(w.to)}`;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', tabindex: '0', 'aria-label': `${label} per week, ${say({ from: weeks[0].from, to: weeks.at(-1).to })}. Total ${weeks.reduce((t, d) => t + d[key], 0)}. Use arrow keys to read each week.` });
  for (let v = 0; v <= top; v += step) root.append(svg('line', { x1: L, x2: W, y1: y(v), y2: y(v), class: v ? 'grid' : 'base' }), svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, v >= 1000 ? `${v / 1000}k` : String(v)));
  const w = Math.max(6, Math.min(40, bw * 0.62)), marks = weeks.map((d, i) => { const x = L + i * bw + (bw - w) / 2, yy = y(d[key]), hh = H - B - yy, r = Math.min(4, w / 2, hh); const m = svg('path', { class: 'bar1', d: hh > 0 ? `M${x} ${H - B}V${yy + r}Q${x} ${yy} ${x + r} ${yy}H${x + w - r}Q${x + w} ${yy} ${x + w} ${yy + r}V${H - B}Z` : '' }); root.append(m); return m; });
  const every = n <= 4 ? 1 : n <= 12 ? 3 : 6;
  weeks.forEach((d, i) => { if ((n - 1 - i) % every === 0) root.append(svg('text', { x: L + i * bw + bw / 2, y: H - 6, 'text-anchor': 'middle' }, dayText(d.to))); });
  const tip = h('div', { class: 'tip', hidden: true }), box = h('div', { class: 'plot' }, root, tip); let at = -1;
  const show1 = i => { marks[at]?.classList.remove('on'); at = i; if (i < 0) { tip.hidden = true; return; } marks[i].classList.add('on'); tip.hidden = false; tip.replaceChildren(h('b', {}, weeks[i][key]), ` ${label.toLowerCase()}, ${say(weeks[i])}`); const r = root.getBoundingClientRect(), x = ((L + i * bw + bw / 2) / W) * r.width; tip.style.left = Math.min(Math.max(x, 100), r.width - 100) + 'px'; };
  const pos = e => { const r = root.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W; show1(x < L ? -1 : Math.min(n - 1, Math.floor((x - L) / bw))); };
  root.addEventListener('pointermove', pos); root.addEventListener('pointerdown', pos); root.addEventListener('pointerleave', () => show1(-1)); root.addEventListener('blur', () => show1(-1));
  root.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show1(Math.min(n - 1, Math.max(0, at < 0 ? n - 1 : at + d))); } });
  return box;
}

/* ---- listing form, shared by the vendor editor and the review page ---- */
export function listingForm(schema, data, { base = null, only = null, sections = null, onchange = () => {} } = {}) {
  const get = {}, box = {}, all = h('div'), secEl = {};
  if (sections) for (const s of sections) { secEl[s.id] = h('section', { class: 'card sect', id: 's-' + s.id }, h('h2', {}, s.title), h('p', { class: 'muted small' }, s.text)); all.append(secEl[s.id]); }
  const sectionOf = k => sections && secEl[sections.find(s => s.keys.includes(k))?.id];
  let root = all;
  const errBox = k => h('span', { class: 'err', id: `e-${k}`, hidden: true });
  const field = (k, f, control, hint, group) => {
    const e = errBox(k), label = [f.label, f.required && h('span', { class: 'req' }, ' *')];
    const el = group ? h('fieldset', {}, h('legend', {}, label), control, hint && h('span', { class: 'hint' }, hint), e) : h('label', { class: 'f' }, h('span', { class: 'l' }, label), control, hint && h('span', { class: 'hint' }, hint), e);
    box[k] = el; return el;
  };
  const HINTS = { tagline: 'One plain sentence about what it does.', description: 'What it does, who it is for and how it is sold. Plain facts; please leave out superlatives.', roles: 'One per line, such as Property Managers.', integrations: 'One per line. Only list integrations your customers can use today.', starting_price: 'Such as $49/month. Leave empty if pricing is quote-based.', categories: 'Choose up to three.', api_docs_url: 'Only if buyers can read it without signing in.' };
  for (const [k, f] of Object.entries(schema)) {
    if (only && !only.includes(k)) continue;
    root = sectionOf(k) || all;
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
      const checks = h('div', { class: 'checks' }, cb.map(c => h('label', {}, c, c.value)));
      if (k !== 'categories') root.append(field(k, f, checks, HINTS[k], true));
      else {
        const base = get[k], main = h('select', { 'aria-label': 'Main category' }), wrap = h('label', { class: 'f gap' }, h('span', { class: 'l' }, 'Main category'), main);
        const sync = () => { const on = base(), keep = on.includes(main.value) ? main.value : on[0]; main.replaceChildren(...on.map(o => h('option', { value: o }, o))); if (keep) main.value = keep; wrap.hidden = on.length < 2; cb.forEach(c => { c.disabled = !c.checked && on.length >= f.max; }); };
        checks.addEventListener('change', sync); sync();
        get[k] = () => { const on = base(); return main.value && on.includes(main.value) ? [main.value, ...on.filter(x => x !== main.value)] : on; };
        root.append(field(k, f, [checks, wrap], HINTS[k], true));
      }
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
      root.append(field(k, f, [list, h('button', { type: 'button', class: 'btn sm', onclick: () => { if (rows.length < f.max) add(); } }, 'Add a plan')], null, true));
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
      root.append(field(k, f, [list, h('button', { type: 'button', class: 'btn sm', onclick: () => { if (groups.length < f.max) addG(); } }, 'Add a feature group')], null, true));
    }
  }
  all.addEventListener('input', onchange); all.addEventListener('change', onchange);
  return {
    el: all, section: id => secEl[id],
    badSections: map => (sections || []).filter(s => s.keys.some(k => map?.[k])).map(s => s.id),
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

// Marks the words that differ. Falls back to plain text for long values.
export function words(a, b) {
  const A = a.split(/(\s+)/), B = b.split(/(\s+)/);
  if (A.length * B.length > 250000) return [[a], [b]];
  const L = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const x = [], y = []; let i = 0, j = 0; const m = t => (/\S/.test(t) ? h('mark', {}, t) : t);
  while (i < A.length || j < B.length) { if (i < A.length && j < B.length && A[i] === B[j]) { x.push(A[i++]); y.push(B[j++]); } else if (j >= B.length || (i < A.length && L[i + 1][j] >= L[i][j + 1])) x.push(m(A[i++])); else y.push(m(B[j++])); }
  return [x, y];
}
// A quick look at the listing as buyers will see it. Not pixel-exact.
export function preview(d, { logo, pros, cons } = {}) {
  const list = a => h('ul', {}, a.map(x => h('li', {}, x)));
  const price = d.starting_price || (d.free_tier ? 'Free plan' : d.pricing_model) || 'Not set';
  return h('div', { class: 'pv' }, h('div', { class: 'ph' }, logo instanceof Node ? logo : logoOf(logo, d.title), h('div', {}, h('b', {}, d.title || 'Product name'), h('p', {}, d.tagline || 'Your tagline'), h('div', { class: 'tags' }, (d.categories || []).map(c => h('span', {}, c))))),
    h('div', { class: 'pb' }, h('h4', {}, 'About'), h('p', {}, d.description || 'Your description appears here.'), h('h4', {}, 'Pricing'), h('p', {}, price + (d.free_trial ? ', free trial' : '')), (d.plans || []).length > 0 && list(d.plans.map(p => `${p.name}: ${p.price}`)),
      (d.roles || []).length > 0 && [h('h4', {}, 'Who it is for'), h('p', {}, d.roles.join(', '))], (d.feature_groups || []).map(g => [h('h4', {}, g.name || 'Features'), list(g.features.map(x => x.name).filter(Boolean))]), (d.integrations || []).length > 0 && [h('h4', {}, 'Integrations'), h('p', {}, d.integrations.join(', '))],
      h('h4', {}, 'Pros and cons'), pros?.length ? [list(pros), h('p', { class: 'muted' }, 'Cons'), list(cons || [])] : h('p', { class: 'muted' }, 'Written by our editors.')));
}
