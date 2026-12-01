import { h, api, button, render, signIn, navFor, chip, when, listingForm, SITE, show } from './ui.js';

let schema;
async function route() {
  let me;
  try { me = await api('GET', '/me'); } catch (e) { return e.status === 401 ? signIn(() => route(), true) : render(h('p', { class: 'note bad' }, e.message)); }
  navFor(me.user);
  if (!me.user.isAdmin) return render(h('h1', {}, 'Not a reviewer account'), h('p', { class: 'lead' }, 'If it should be, sign out and sign in again. Reviewer sessions last 12 hours.'));
  if (!schema) schema = (await api('GET', '/schema')).fields;
  const m = /^#([0-9a-f-]{36})$/.exec(location.hash);
  (m ? detail(m[1]) : queue()).catch(e => render(h('p', { class: 'note bad' }, e.message), h('a', { href: '#' }, 'Back to the queue')));
}
async function queue() {
  const q = await api('GET', '/admin/queue');
  const line = r => h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, r.title), h('span', { class: 'small muted' }, `${r.kind === 'new' ? 'New listing' : 'Edit'} from ${r.email || 'a deleted account'}, ${when(r.submitted_at)}`)), h('div', { class: 'acts' }, chip(r.status), h('a', { class: 'btn sm' + (r.status === 'submitted' ? ' primary' : ''), href: '#' + r.id }, r.status === 'submitted' ? 'Review' : 'Open'))), r.status === 'failed' && h('p', { class: 'note bad' }, r.reviewer_note));
  render(h('h1', {}, 'Review queue'), h('h2', {}, `Waiting (${q.open.filter(r => r.status === 'submitted').length})`), q.open.length ? q.open.map(line) : h('div', { class: 'card empty' }, 'Nothing is waiting.'),
    h('h2', {}, `Access requests (${q.claims.length})`), q.claims.length ? q.claims.map(c => { const n = h('input', { type: 'text', placeholder: 'Optional note if you decline', 'aria-label': 'Note' }); const d = action => async () => { await api('POST', '/admin/claims/' + c.id, { action, note: n.value }); route(); }; return h('div', { class: 'card' }, h('h3', {}, c.slug), h('p', { class: 'small' }, `${c.email}${c.name ? ` (${c.name})` : ''}, ${when(c.created_at)}`), h('p', { class: 'note' }, c.note || 'No note.'), n, h('br'), h('br'), h('div', { class: 'acts' }, button('Give access', 'primary', d('approve')), button('Decline', 'danger', d('deny')), h('a', { href: `${SITE}/products/${c.slug}/`, target: '_blank', rel: 'noopener' }, 'View listing'))); }) : h('div', { class: 'card empty' }, 'None.'),
    q.recent.length > 0 && [h('h2', {}, 'Recently decided'), q.recent.map(line)]);
}
async function detail(id) {
  const r = await api('GET', '/admin/requests/' + id), open = ['submitted', 'failed'].includes(r.status);
  const note = h('textarea', { rows: 3, maxLength: 2000, placeholder: 'Sent to the vendor if you ask for changes or decline' });
  const ok = h('input', { type: 'checkbox' }), src = h('input', { type: 'url', placeholder: 'https://' }), pros = h('textarea', { rows: 4 }), cons = h('textarea', { rows: 4 });
  const lines = t => t.value.split('\n').map(s => s.trim()).filter(Boolean);
  let form = null;
  const edit = h('div'), toggle = button('Edit the wording first', '', async () => { form = listingForm(schema, r.data, { only: r.keys }); edit.replaceChildren(h('div', { class: 'card' }, form.el)); toggle.hidden = true; });
  const send = (action, extra = () => ({})) => async () => { try { await api('POST', `/admin/requests/${id}/decision`, { version: r.version, action, note: note.value, ...extra() }); location.hash = ''; } catch (e) { if (e.data?.errors) (form || (await toggle.click(), form))?.errors?.(e.data.errors); if (e.status === 409 && /changed/.test(e.message)) setTimeout(() => detail(id), 2500); throw e; } };
  const site = r.data.url;
  render(h('a', { href: '#', class: 'small' }, 'Back to the queue'), h('div', { class: 'row' }, h('h1', { class: 'grow' }, r.data.title), chip(r.status)),
    h('p', { class: 'lead' }, `${r.kind === 'new' ? 'New listing' : 'Edit'} from ${r.email || 'a deleted account'}${r.name ? ` (${r.name})` : ''}. `, h('a', { href: site, target: '_blank', rel: 'noopener noreferrer' }, 'Vendor site'), ' ', r.kind === 'edit' && h('a', { href: `${SITE}/products/${r.slug}/`, target: '_blank', rel: 'noopener' }, 'Current listing'), r.kind === 'new' && `Will be /products/${r.slug}/`),
    r.reviewer_note && h('p', { class: 'note warn' }, r.reviewer_note),
    r.flags.length > 0 && h('div', { class: 'note warn' }, h('ul', { class: 'flags' }, r.flags.map(f => h('li', {}, f)))),
    r.vendor_note && [h('h2', {}, 'Their note'), h('p', { class: 'note' }, r.vendor_note)],
    h('h2', {}, r.kind === 'edit' ? r.keys.length === 1 ? '1 field changed' : `${r.keys.length} fields changed` : 'Listing'),
    r.keys.filter(k => r.kind === 'edit' || show(schema[k], r.data[k]) !== '(empty)').map(k => h('div', { class: 'card' }, h('h3', {}, schema[k].label), r.kind === 'edit' ? h('div', { class: 'cmp' }, h('div', { class: 'was' }, h('b', {}, 'Live now'), show(schema[k], r.base[k])), h('div', { class: 'now' }, h('b', {}, 'Proposed'), show(schema[k], r.data[k]))) : h('p', { class: 'note' }, show(schema[k], r.data[k])))),
    r.uploads.length > 0 && [h('h2', {}, 'Images'), h('div', { class: 'card thumbs' }, r.uploads.map(u => h('figure', {}, h('img', { src: '/api/uploads/' + u.id, alt: u.caption || u.kind }), h('figcaption', {}, `${u.kind}${u.caption ? ': ' + u.caption : ''}`))))],
    open && [edit,
      r.kind === 'new' && h('div', { class: 'card' }, h('h3', {}, 'Our part'), h('p', { class: 'small muted' }, 'Required for a new listing. The vendor does not see or write these.'), h('br'), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Independent source'), src, h('span', { class: 'hint' }, 'Press, a registry, an app store or a review site. Not the vendor. Kept private.')), h('div', { class: 'grid2' }, h('label', { class: 'f' }, h('span', { class: 'l' }, 'Pros, one per line'), pros), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Cons, one per line'), cons))),
      h('div', { class: 'bar static' }, h('label', { class: 'f' }, h('span', { class: 'l' }, 'Note'), note), h('label', { class: 'tick' }, ok, 'I checked this against the vendor\'s site.'), h('div', { class: 'acts' }, button('Approve and publish', 'primary', send('approve', () => ({ confirmed: ok.checked, data: form ? form.value() : undefined, independent_source: src.value, pros: lines(pros), cons: lines(cons) }))), toggle, button('Ask for changes', '', send('changes')), button('Decline', 'danger', send('reject')), r.user_id && h('button', { type: 'button', class: 'link', onclick: async () => { if (confirm(`Block ${r.email}? Their open submissions are declined.`)) { await api('POST', `/admin/users/${r.user_id}/block`, {}); location.hash = ''; } } }, 'Block this person')))]);
}
addEventListener('hashchange', route);
route();
