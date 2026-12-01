import { h, api, act, button, render, signIn, navFor, chip, when, listingForm, SITE, show } from './ui.js';

let schema, limits;
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };
async function route() {
  let me;
  try { me = await api('GET', '/me'); } catch (e) { if (e.status === 401) return signIn(() => route()); return render(h('p', { class: 'note bad' }, e.message)); }
  navFor(me.user);
  if (!schema) ({ fields: schema, images: limits } = await api('GET', '/schema'));
  const m = /^#r\/([0-9a-f-]{36})$/.exec(location.hash);
  if (m) return editor(m[1]).catch(e => render(h('p', { class: 'note bad' }, e.message), h('a', { href: '#' }, 'Back')));
  dashboard(me);
}

const start = (kind, slug) => async () => go('#r/' + (await api('POST', '/requests', { kind, slug })).id);
function dashboard(me) {
  const mine = me.access.filter(a => a.status === 'approved'), other = me.access.filter(a => a.status !== 'approved');
  const out = h('div', { class: 'results' }), why = h('textarea', { rows: 2, placeholder: 'Your role, and how we can confirm it (a team page or LinkedIn profile)' });
  const q = h('input', { type: 'search', placeholder: 'Product name or website', 'aria-label': 'Find a listing' });
  let t;
  const claimCard = (p, proof) => {
    const c = h('div', { class: 'card' });
    c.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, p.title), h('a', { class: 'small', href: `${SITE}/products/${p.slug}/`, target: '_blank', rel: 'noopener' }, p.domain)), proof ? button('Manage this listing', 'primary', async () => { await api('POST', '/claims', { slug: p.slug }); route(); }) : button('Ask for access', '', async () => {
      if (!c.contains(why)) { why.value = ''; c.append(h('br'), h('label', { class: 'f' }, h('span', { class: 'l' }, 'How can we confirm you work there?'), why)); why.focus(); return; }
      const r = await api('POST', '/claims', { slug: p.slug, note: why.value }); void r; route();
    })));
    return c;
  };
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { const l = q.value.trim().length < 2 ? [] : await api('GET', '/listings?q=' + encodeURIComponent(q.value)).catch(() => []); out.replaceChildren(...l.map(p => claimCard(p, me.suggested.some(s => s.slug === p.slug))), ...(q.value.trim().length > 1 && !l.length ? [h('p', { class: 'muted small' }, 'Nothing found. Add it as a new tool below.')] : [])); }, 250); });
  const del = async () => { if (!confirm('Delete your account? Drafts and access are removed. Listings stay on the site.')) return; await api('DELETE', '/me'); location.assign('/'); };
  render(
    h('h1', {}, 'Your listings'), h('p', { class: 'lead' }, 'Make changes whenever you like. We check each one, usually against your website, before it goes live.'),
    me.suggested.length > 0 && [h('h2', {}, 'Matches your email'), me.suggested.map(p => claimCard(p, true))],
    h('h2', {}, 'Listings you manage'),
    mine.length ? mine.map(a => h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, a.title), h('a', { class: 'small', href: `${SITE}/products/${a.slug}/`, target: '_blank', rel: 'noopener' }, 'View listing')), h('div', { class: 'acts' }, h('a', { class: 'btn', href: `${SITE}/badges/?p=${a.slug}`, target: '_blank', rel: 'noopener' }, 'Get badge'), button('Edit', 'primary', start('edit', a.slug)))))) : h('div', { class: 'card empty' }, 'None yet. Find your listing or add your tool below.'),
    other.length > 0 && [h('h2', {}, 'Access requests'), other.map(a => h('div', { class: 'card row' }, h('span', {}, a.title), chip(a.status)))],
    me.requests.length > 0 && [h('h2', {}, 'Your submissions'), me.requests.map(r => h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, r.title), h('span', { class: 'small muted' }, `${r.kind === 'new' ? 'New listing' : 'Edit'}, ${when(r.updated_at)}`)), h('div', { class: 'acts' }, chip(r.status), h('a', { class: 'btn sm', href: '#r/' + r.id }, ['draft', 'changes_requested'].includes(r.status) ? 'Continue' : 'Open'))), r.reviewer_note && h('p', { class: 'note warn' }, r.reviewer_note)))],
    me.earlier.length > 0 && [h('h2', {}, 'Sent with the old form'), me.earlier.map(s => h('div', { class: 'card row' }, h('span', { class: 'grow' }, s.tool_name), s.product_slug ? h('a', { href: `${SITE}/products/${s.product_slug}/` }, 'View listing') : chip(s.status === 'pending' ? 'submitted' : s.status)))],
    h('h2', {}, 'Find your listing'), h('div', { class: 'card' }, q, out),
    h('h2', {}, 'Not in the directory yet?'), h('div', { class: 'card' }, h('div', { class: 'row' }, h('p', { class: 'grow' }, 'Add software that commercial real estate teams can buy or use today.'), button('Add a new tool', 'primary', start('new')))),
    h('p', { class: 'small muted' }, h('br'), h('button', { type: 'button', class: 'link', onclick: del }, 'Delete my account')));
}

// Redraws the picture before upload, which resizes it and drops hidden data such as location.
async function shrink(file, max, bytes) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('Use a PNG, JPEG or WebP image.'); });
  for (let side = max; side >= 160; side = Math.round(side * 0.8)) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = h('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/webp', 0.86));
    if (b && b.size <= bytes) return b.type ? b : new Blob([b], { type: 'image/png' });
  }
  throw new Error('That image is too large.');
}

async function editor(rid) {
  const r = await api('GET', '/requests/' + rid);
  let { version, uploads } = r, dirty = false;
  const can = ['draft', 'changes_requested'].includes(r.status), title = r.data.title || 'New tool';
  const head = [h('a', { href: '#', class: 'small' }, 'Back to your listings'), h('div', { class: 'row' }, h('h1', { class: 'grow' }, r.kind === 'new' ? (r.data.title || 'Add a new tool') : `Edit ${title}`), chip(r.status))];
  if (r.reviewer_note) head.push(h('p', { class: 'note warn' }, r.reviewer_note));
  if (!can) {
    const keys = Object.keys(schema).filter(k => !r.base || JSON.stringify(r.base[k]) !== JSON.stringify(r.data[k]));
    return render(head, h('div', { class: 'card' }, keys.map(k => [h('h3', {}, schema[k].label), h('p', { class: 'note' }, show(schema[k], r.data[k]))]), gallery(false)),
      r.status === 'submitted' && h('div', { class: 'bar row' }, h('span', { class: 'grow' }, 'We are looking at this. Withdraw it if you need to change something.'), button('Withdraw', '', async () => { await api('POST', `/requests/${rid}/withdraw`, { version }); editor(rid); })));
  }
  const status = h('span', { class: 'small muted' }, 'Saved'), vnote = h('textarea', { rows: 3, maxLength: 2000 }); vnote.value = r.vendor_note;
  const touch = () => { dirty = true; status.textContent = 'Not saved yet'; };
  const form = listingForm(schema, r.data, { base: r.base, onchange: touch }); vnote.addEventListener('input', touch);
  const save = async () => {
    try { const s = await api('PUT', '/requests/' + rid, { version, data: form.value(), vendor_note: vnote.value }); version = s.version; dirty = false; status.textContent = s.changed ? `Saved, ${s.changed.length} ${s.changed.length === 1 ? 'field' : 'fields'} changed` : 'Saved'; form.errors({}); return s; } catch (e) { if (e.data?.errors) form.errors(e.data.errors)?.scrollIntoView({ block: 'center' }); throw e; }
  };
  function gallery(edit) {
    const box = h('div');
    const draw = () => box.replaceChildren(...['logo', 'screenshot'].flatMap(kind => {
      const list = uploads.filter(u => u.kind === kind), cap = h('input', { type: 'text', maxLength: 120, placeholder: 'What the screenshot shows', 'aria-label': 'Screenshot caption' }), file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': kind === 'logo' ? 'New logo' : 'New screenshot' }), add = h('button', { type: 'button', class: 'btn sm' }, 'Upload');
      add.addEventListener('click', act(add, async () => { if (!file.files[0]) throw new Error('Choose an image first.'); if (dirty) await save(); const b = await shrink(file.files[0], kind === 'logo' ? 400 : 1400, limits[kind]); const x = await api('POST', `/requests/${rid}/uploads?kind=${kind}&version=${version}&caption=${encodeURIComponent(cap.value)}`, null, b); ({ version, uploads } = x); draw(); }));
      if (!edit && !list.length) return [];
      return [h('h3', {}, kind === 'logo' ? 'Logo' : 'Screenshots'), h('div', { class: 'thumbs' }, list.map(u => h('figure', {}, h('img', { src: '/api/uploads/' + u.id, alt: u.caption || kind }), h('figcaption', {}, u.caption), edit && button('Remove', 'sm', async () => { if (dirty) await save(); ({ version, uploads } = await api('DELETE', `/uploads/${u.id}?version=${version}`)); draw(); })))), edit && (kind === 'logo' || list.length < limits.screenshots) && h('div', { class: 'sub' }, file, kind === 'screenshot' && cap, h('div', { class: 'acts' }, add)), edit && h('p', { class: 'hint' }, kind === 'logo' ? 'Replaces the current logo once approved.' : `Up to ${limits.screenshots}. New screenshots replace the ones on your listing.`)];
    }).filter(Boolean));
    draw(); return box;
  }
  const attest = h('input', { type: 'checkbox' });
  render(head, h('p', { class: 'lead muted' }, r.kind === 'new' ? 'Fill in what buyers need to know. We check it against your website and at least one independent source.' : 'Change what is out of date. Pros, cons, rankings and placement are written by us.'), h('br'),
    h('div', { class: 'card' }, form.el), h('div', { class: 'card' }, gallery(true)),
    h('div', { class: 'card' }, h('label', { class: 'f' }, h('span', { class: 'l' }, 'Note to our reviewers'), vnote, h('span', { class: 'hint' }, 'Not published. Links that back up your changes help us approve them sooner.'))),
    h('div', { class: 'bar' }, h('label', { class: 'tick' }, attest, 'I work for this company, or am authorised to submit for it, and this is accurate.'), h('div', { class: 'row' }, status, h('div', { class: 'acts' }, button('Delete draft', 'danger', async () => { if (confirm('Delete this draft?')) { await api('DELETE', '/requests/' + rid); dirty = false; go('#'); } }), button('Save draft', '', save), button('Send for review', 'primary', async () => {
      if (!attest.checked) throw new Error('Tick the box to confirm you are authorised.');
      await save();
      try { await api('POST', `/requests/${rid}/submit`, { version, attest: true }); } catch (e) { if (e.data?.errors) form.errors(e.data.errors)?.scrollIntoView({ block: 'center' }); throw e; }
      editor(rid);
    })))));
  window.onbeforeunload = e => { if (dirty) e.preventDefault(); };
}
addEventListener('hashchange', () => { window.onbeforeunload = null; route(); });
route();
