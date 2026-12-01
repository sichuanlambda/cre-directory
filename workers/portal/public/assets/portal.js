import { h, api, act, button, render, signInCard, navFor, chip, when, ago, listingForm, preview, thread, toast, meter, logoOf, SITE, show } from './ui.js';

let schema, limits, topics, me;
const SECTIONS = [
  { id: 'basics', title: 'Basics', text: 'What buyers read first.', keys: ['title', 'url', 'tagline', 'short_description', 'description', 'categories'] },
  { id: 'audience', title: 'Who it is for', text: 'Used in filters and search.', keys: ['roles', 'company_sizes', 'property_types', 'deployment'] },
  { id: 'pricing', title: 'Pricing', text: 'We check this against your pricing page. Leave out what you do not publish.', keys: ['pricing_model', 'starting_price', 'free_trial', 'free_tier', 'plans'] },
  { id: 'features', title: 'Features and integrations', text: 'Group features the way your customers talk about them.', keys: ['feature_groups', 'integrations', 'api_docs_url'] },
  { id: 'company', title: 'Company', text: 'Helps us confirm who is behind the product.', keys: ['company_name', 'founded', 'headquarters'] },
];
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };
const q = new URLSearchParams(location.search);
const dialog = (...kids) => { const d = h('dialog', {}, kids); document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal(); return d; };

async function route() {
  window.onbeforeunload = null;
  try { me = await api('GET', '/me'); } catch (e) { if (e.status === 401) return landing(); return render(h('p', { class: 'note bad' }, e.message)); }
  if (!schema) ({ fields: schema, images: limits, topics } = await api('GET', '/schema'));
  // Links from the site and from our emails.
  const draft = q.get('draft'), claim = q.get('claim');
  if (draft || claim) {
    history.replaceState(null, '', '/' + location.hash); q.delete('draft'); q.delete('claim');
    try { if (draft) return go('#r/' + (await api('POST', '/requests', { kind: 'new', from: draft })).id); } catch (e) { toast(e.message); }
    if (claim && me.access.some(a => a.slug === claim && a.status === 'approved')) return go('#l/' + claim);
    if (claim) return home(claim.replace(/-/g, ' '));
  }
  let m;
  const fail = e => render(h('p', { class: 'note bad' }, e.message), h('a', { href: '#' }, 'Back to your listings'));
  if ((m = /^#r\/([0-9a-f-]{36})$/.exec(location.hash))) { nav('Submissions'); return request(m[1]).catch(fail); }
  if ((m = /^#l\/([a-z0-9-]{1,60})$/.exec(location.hash))) { nav('Listings'); return listing(m[1]).catch(fail); }
  if (location.hash === '#submissions') return submissions();
  if (location.hash === '#account') return account();
  home();
}
const nav = cur => navFor(me.user, [['Listings', '#'], ['Submissions', '#submissions', me.requests.filter(r => r.status === 'changes_requested').length], ['Account', '#account'], ...(me.user.isAdmin ? [['Review', '/admin']] : [])], cur);
const start = (kind, slug, from) => async () => go('#r/' + (await api('POST', '/requests', { kind, slug, from })).id);

function landing() {
  document.getElementById('nav').replaceChildren(h('a', { href: SITE }, 'Directory'));
  const faq = (a, b) => h('details', { class: 'q' }, h('summary', {}, a), h('p', {}, b));
  render(h('div', { class: 'hero' }, h('div', {}, h('h1', {}, 'Keep your listing accurate'), h('p', { class: 'lead' }, 'Add your product to CRE Software Directory, or update the listing you already have. It is free, and we review every change before it goes live.'),
    h('ol', { class: 'steps' }, h('li', {}, h('b', {}, 'Sign in with your work email'), 'An email on your own domain lets you edit your listing straight away.'), h('li', {}, h('b', {}, 'Send your changes'), 'Pricing, features, screenshots and company details. Save a draft and come back any time.'), h('li', {}, h('b', {}, 'We check and publish'), 'If something needs a change we write to you. When it is live you get the link and a badge for your site.'))),
    signInCard(() => route())),
  h('div', { class: 'split' }, h('div', { class: 'card' }, h('h3', {}, 'You keep up to date'), h('ul', {}, ['Name, website and descriptions', 'Categories and audience', 'Pricing and plans', 'Features and integrations', 'Logo and screenshots'].map(x => h('li', {}, x)))), h('div', { class: 'card' }, h('h3', {}, 'Our editors decide'), h('ul', {}, ['Pros and cons', 'Guide rankings and comparisons', 'What gets listed', 'Featured placement, kept separate from reviews'].map(x => h('li', {}, x))))),
  h('h2', {}, 'Questions'), faq('What gets listed?', 'Software that commercial real estate teams can buy or use today, from a company we can identify, with at least one independent source. Very new products may be asked to come back later.'), faq('My email is not on the company domain. Can I still edit?', 'Yes, once we confirm your connection. Ask for access and tell us how to check it.'), faq('Can I change pros, cons or a ranking?', 'No, but you can ask us to correct something. Send a link that backs it up from your listing page.'), faq('Does it cost anything?', 'Listings and updates are free. Featured placement is separate, and it does not change reviews or rankings.'));
}

function claimCard(p, proof) {
  const why = h('textarea', { rows: 3 }), c = h('div', { class: 'card' });
  const ask = h('div', { hidden: true, class: 'gap' }, h('label', { class: 'f' }, h('span', { class: 'l' }, 'How can we confirm you work there?'), why, h('span', { class: 'hint' }, 'Your role, and a team page or LinkedIn profile we can check.')), button('Send request', 'primary sm', async () => { await api('POST', '/claims', { slug: p.slug, note: why.value }); toast('Request sent'); route(); }));
  c.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, p.title), h('a', { class: 'small', href: `${SITE}/products/${p.slug}/`, target: '_blank', rel: 'noopener' }, p.domain)), proof ? button('Manage this listing', 'primary', async () => { await api('POST', '/claims', { slug: p.slug }); go('#l/' + p.slug); }) : button('Ask for access', '', async () => { ask.hidden = !ask.hidden; if (!ask.hidden) why.focus(); })), ask);
  return c;
}
function home(find = '') {
  nav('Listings');
  const mine = me.access.filter(a => a.status === 'approved'), other = me.access.filter(a => a.status !== 'approved'), drafts = me.requests.filter(r => ['draft', 'changes_requested'].includes(r.status));
  const out = h('div', { class: 'results' }), s = h('input', { type: 'search', placeholder: 'Product name or website', 'aria-label': 'Find a listing' }); s.value = find;
  let t;
  const look = async () => { const l = s.value.trim().length < 2 ? [] : await api('GET', '/listings?q=' + encodeURIComponent(s.value)).catch(() => []); out.replaceChildren(...l.map(p => (mine.some(a => a.slug === p.slug) ? h('div', { class: 'card row' }, h('span', {}, p.title), h('a', { class: 'btn sm', href: '#l/' + p.slug }, 'Open')) : claimCard(p, me.suggested.some(x => x.slug === p.slug)))), ...(s.value.trim().length > 1 && !l.length ? [h('p', { class: 'muted small' }, 'Nothing found. You can add it as a new tool.')] : [])); };
  s.addEventListener('input', () => { clearTimeout(t); t = setTimeout(look, 250); });
  render(h('div', { class: 'row' }, h('h1', {}, 'Your listings'), button('Add a new tool', mine.length ? '' : 'primary', start('new'))),
    drafts.filter(r => r.status === 'changes_requested').map(r => h('p', { class: 'note warn' }, `${r.title} needs a change before it can go live. `, h('a', { href: '#r/' + r.id }, 'See our note'))),
    me.suggested.length > 0 && [h('h2', {}, 'These match your email'), me.suggested.map(p => claimCard(p, true))],
    h('div', { class: 'gap' }), mine.length ? mine.map(a => { const open = me.requests.find(r => r.slug === a.slug && ['draft', 'submitted', 'changes_requested', 'approved'].includes(r.status)); return h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'row grow' }, logoOf(a.logo, a.title), h('div', { class: 'grow' }, h('h3', {}, a.title), h('p', { class: 'small muted' }, a.tagline), open && h('p', { class: 'small gap' }, chip(open.status)))), h('div', {}, meter(a.complete)), h('div', { class: 'acts' }, h('a', { class: 'btn', href: '#l/' + a.slug }, 'Manage'), open ? h('a', { class: 'btn primary', href: '#r/' + open.id }, ['draft', 'changes_requested'].includes(open.status) ? 'Continue edit' : 'Open edit') : button('Edit', 'primary', start('edit', a.slug))))); }) : h('div', { class: 'card empty' }, h('h3', {}, 'No listings yet'), 'Find your product below, or add it if it is not in the directory.'),
    other.length > 0 && [h('h2', {}, 'Access requests'), other.map(a => h('div', { class: 'card row' }, h('span', { class: 'grow' }, a.title), chip(a.status)))],
    me.earlier.filter(x => !x.product_slug && x.status === 'pending').length > 0 && [h('h2', {}, 'Sent with the old form'), h('p', { class: 'small muted' }, 'Pick one up here and we will fill in what you already sent.'), h('div', { class: 'gap' }), me.earlier.filter(x => !x.product_slug && x.status === 'pending').map(x => h('div', { class: 'card row' }, h('span', { class: 'grow' }, x.tool_name), button('Continue here', 'sm', start('new', null, x.id))))],
    h('h2', {}, 'Find your listing'), h('div', { class: 'card' }, s, out));
  if (find) { look(); s.scrollIntoView({ block: 'center' }); }
}

function submissions() {
  nav('Submissions');
  render(h('h1', {}, 'Submissions'), h('p', { class: 'lead' }, 'Drafts, and everything you have sent us.'), h('div', { class: 'gap' }),
    me.requests.length ? me.requests.map(r => h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, r.title), h('span', { class: 'small muted' }, `${r.kind === 'new' ? 'New listing' : 'Edit'}, updated ${ago(r.updated_at)}`)), h('div', { class: 'acts' }, chip(r.status), h('a', { class: 'btn sm', href: '#r/' + r.id }, ['draft', 'changes_requested'].includes(r.status) ? 'Continue' : 'Open'))), r.reviewer_note && h('p', { class: 'note warn' }, r.reviewer_note))) : h('div', { class: 'card empty' }, h('h3', {}, 'Nothing here yet'), 'Edits and new tools show up here.'),
    me.earlier.length > 0 && [h('h2', {}, 'Sent with the old form'), me.earlier.map(x => h('div', { class: 'card row' }, h('span', { class: 'grow' }, x.tool_name), x.product_slug ? h('a', { href: `${SITE}/products/${x.product_slug}/` }, 'View listing') : chip(x.status === 'pending' ? 'submitted' : x.status)))]);
}

function account() {
  nav('Account');
  const name = h('input', { type: 'text', maxLength: 80, autocomplete: 'name' }), role = h('input', { type: 'text', maxLength: 80, autocomplete: 'organization-title' }), pref = h('select', {}, h('option', { value: 'each' }, 'Each time'), h('option', { value: 'daily' }, 'Once a day'), h('option', { value: 'off' }, 'Never'));
  name.value = me.user.name; role.value = me.user.role; pref.value = me.user.notify;
  render(h('h1', {}, 'Account'), h('div', { class: 'card gap' }, h('p', {}, 'Signed in as ', h('b', {}, me.user.email)), h('div', { class: 'gap' }), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Your name'), name), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Job title'), role, h('span', { class: 'hint' }, 'Helps us review. Colleagues on the same listing can see it. Never published.')), me.user.isAdmin && h('label', { class: 'f' }, h('span', { class: 'l' }, 'Review emails'), pref), button('Save', 'primary', async () => { await api('PATCH', '/me', { name: name.value, role: role.value, notify: pref.value }); toast('Saved'); })),
    h('h2', {}, 'Your information'), h('div', { class: 'card' }, h('div', { class: 'acts' }, h('a', { class: 'btn', href: '/api/me/export' }, 'Download my information'), button('Sign out everywhere', '', async () => { await api('POST', '/auth/sign-out-everywhere', {}); location.assign('/'); }), button('Delete my account', 'danger', async () => {
      const d = dialog(h('h2', {}, 'Delete your account?'), h('p', {}, 'Your details, drafts, messages and access are removed now and cannot be restored. Published listings stay, without your name.'), h('div', { class: 'acts gap' }, button('Delete my account', 'danger', async () => { await api('DELETE', '/me'); location.assign('/'); }), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Keep it')));
    })), h('p', { class: 'hint' }, h('a', { href: '/privacy' }, 'What we keep and why'))));
}

async function listing(slug) {
  const l = await api('GET', '/listings/' + slug), open = l.requests.find(r => ['draft', 'submitted', 'changes_requested', 'approved'].includes(r.status));
  const code = `<a href="${SITE}/products/${slug}/" title="${l.title} on CRE Software Directory"><img src="${SITE}/badges/${slug}.svg" alt="${l.title} is listed on CRE Software Directory" height="44"></a>`;
  const ta = h('textarea', { rows: 3, readOnly: true, 'aria-label': 'Badge code' }); ta.value = code;
  const inv = h('input', { type: 'email', placeholder: 'colleague@company.com', 'aria-label': 'Colleague email' }), topic = h('select', {}, topics.map(t => h('option', { value: t }, t))), body = h('textarea', { rows: 4, maxLength: 2000 });
  render(h('a', { class: 'small', href: '#' }, 'Your listings'), h('div', { class: 'row gap' }, h('div', { class: 'row grow' }, logoOf(l.logo, l.title), h('div', { class: 'grow' }, h('h1', {}, l.title), h('span', { class: 'small muted' }, l.updated ? `Last updated ${when(l.updated)}` : ''))), h('div', { class: 'acts' }, h('a', { class: 'btn', href: `${SITE}/products/${slug}/`, target: '_blank', rel: 'noopener' }, 'View live page'), open ? h('a', { class: 'btn primary', href: '#r/' + open.id }, 'Open your edit') : button('Edit listing', 'primary', start('edit', slug)))),
    h('div', { class: 'edit' }, h('div', {},
      h('div', { class: 'card' }, h('h2', {}, 'Your badge'), h('p', { class: 'small muted' }, 'Add it to your site. It links to your listing.'), h('div', { class: 'thumbs' }, h('img', { src: `${SITE}/badges/${slug}.svg`, alt: 'Your badge' })), ta, h('div', { class: 'acts gap' }, button('Copy code', 'sm', async () => { ta.select(); await navigator.clipboard.writeText(code).catch(() => document.execCommand('copy')); toast('Copied'); }), h('a', { class: 'small', href: `${SITE}/badges/?p=${slug}`, target: '_blank', rel: 'noopener' }, 'Other badges'))),
      h('div', { class: 'card' }, h('h2', {}, 'People'), l.team.map(p => h('div', { class: 'row' }, h('span', { class: 'grow' }, p.name ? `${p.name}${p.role ? `, ${p.role}` : ''}` : p.email), h('span', { class: 'small muted' }, p.name ? p.email : ''))), l.invited.map(p => h('div', { class: 'row' }, h('span', { class: 'grow muted' }, p.email), chip('invited'))), h('div', { class: 'row gap' }, h('div', { class: 'grow' }, inv), button('Invite', '', async () => { await api('POST', `/listings/${slug}/invites`, { email: inv.value }); toast('Invitation sent'); listing(slug); })), h('p', { class: 'hint' }, 'Colleagues on your company domain can edit as soon as they sign in. We confirm anyone else first.'), button('Stop managing this listing', 'sm', async () => { if (!confirm('Give up access to this listing?')) return; await api('DELETE', `/listings/${slug}/access`); go('#'); })),
      h('div', { class: 'card' }, h('h2', {}, 'Ask our editors'), h('p', { class: 'small muted' }, 'For the parts we write: pros, cons, guides and comparisons. We read every request; the decision is editorial.'), h('div', { class: 'gap' }), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Topic'), topic), h('label', { class: 'f' }, h('span', { class: 'l' }, 'What should we look at?'), body, h('span', { class: 'hint' }, 'Include a link that backs it up.')), button('Send request', '', async () => { await api('POST', `/listings/${slug}/requests`, { topic: topic.value, body: body.value }); toast('Sent to our editors'); listing(slug); }), l.asks.map(a => h('div', { class: 'sub gap' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, a.topic), chip(a.status)), h('p', { class: 'small' }, a.body), a.reply && h('p', { class: 'note' }, a.reply))))),
    h('div', { class: 'side' }, h('div', { class: 'card' }, h('h3', {}, 'What buyers would miss'), meter(l.complete), l.complete.missing.length ? h('ul', { class: 'todo' }, l.complete.missing.map(x => h('li', {}, x))) : h('p', { class: 'small gap' }, 'Nothing obvious. Nice.'), h('p', { class: 'hint' }, 'This does not affect rankings.')), preview(l.data, { logo: l.logo, pros: l.pros, cons: l.cons }))));
}

// Redraws the picture before upload, which resizes it and drops hidden data such as location.
async function shrink(file, max, bytes) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('Use a PNG, JPEG or WebP image.'); });
  for (let side = max; side >= 160; side = Math.round(side * 0.8)) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = h('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/webp', 0.86));
    if (b && b.size <= bytes) return b;
  }
  throw new Error('That image is too large.');
}
const EVENTS = { submit: 'Sent for review', withdraw: 'Withdrawn', changes_requested: 'We asked for a change', rejected: 'Not accepted', approve: 'Approved', published: 'Live on the site' };

async function request(rid) {
  const r = await api('GET', '/requests/' + rid), can = ['draft', 'changes_requested'].includes(r.status);
  let { version, uploads, complete } = r, dirty = false, saving = null, timer, shot = null;
  const head = [h('a', { href: '#submissions', class: 'small' }, 'Submissions'), h('div', { class: 'row gap' }, h('h1', { class: 'grow' }, r.kind === 'new' ? (r.data.title || 'Add a new tool') : `Edit ${r.data.title}`), chip(r.status))];
  if (r.reviewer_note) head.push(h('p', { class: 'note warn' }, r.reviewer_note));
  const talk = r.submitted_at ? thread(r.messages, 'vendor', async body => (await api('POST', `/requests/${rid}/messages`, { body })).messages) : null;
  const past = r.history.length > 0 && h('div', { class: 'card' }, h('h3', {}, 'History'), h('ul', { class: 'time' }, r.history.map(e => h('li', {}, `${EVENTS[e.action]}, ${when(e.at)}`))));
  const logoNow = () => { const u = uploads.find(x => x.kind === 'logo'); return u ? h('img', { class: 'logo', src: '/api/uploads/' + u.id, alt: '' }) : r.live?.logo; };

  if (!can) {
    const keys = Object.keys(schema).filter(k => (r.base ? JSON.stringify(r.base[k]) !== JSON.stringify(r.data[k]) : show(schema[k], r.data[k]) !== '(empty)'));
    return render(head, h('div', { class: 'edit' }, h('div', {}, r.declined.length > 0 && h('p', { class: 'note warn' }, `Published without: ${r.declined.join(', ')}.`),
      h('div', { class: 'card' }, h('h2', {}, r.kind === 'new' ? 'What you sent' : 'What you changed'), keys.map(k => [h('h3', {}, schema[k].label), h('p', { class: 'note plain' }, show(schema[k], r.data[k]))]), uploads.length > 0 && h('div', { class: 'thumbs' }, uploads.map(u => h('figure', {}, h('img', { src: '/api/uploads/' + u.id, alt: u.caption || u.kind }), h('figcaption', {}, u.caption || u.kind))))), talk,
      r.status === 'submitted' && h('div', { class: 'card row gap' }, h('span', { class: 'grow' }, 'We are looking at this. Withdraw it if you need to change something.'), button('Withdraw', '', async () => { await api('POST', `/requests/${rid}/withdraw`, { version }); request(rid); })),
      r.status === 'published' && h('div', { class: 'card row gap' }, h('span', { class: 'grow' }, 'This is live.'), h('a', { class: 'btn', href: `${SITE}/products/${r.slug}/`, target: '_blank', rel: 'noopener' }, 'View it'))), h('div', { class: 'side' }, past, preview(r.data, { logo: logoNow(), pros: r.live?.pros, cons: r.live?.cons }))));
  }

  const status = h('span', { class: 'small muted', role: 'status' }, 'Saved'), vnote = h('textarea', { rows: 4, maxLength: 2000 }); vnote.value = r.vendor_note;
  const pv = h('div'), todo = h('div', { class: 'card' }), jump = h('div', { class: 'jump', role: 'navigation', 'aria-label': 'Sections' }), dup = h('div');
  const drawSide = () => { pv.replaceChildren(preview(form.value(), { logo: logoNow(), pros: r.live?.pros, cons: r.live?.cons })); todo.replaceChildren(h('h3', {}, 'What buyers would miss'), meter(complete), complete.missing.length ? h('ul', { class: 'todo' }, complete.missing.map(x => h('li', {}, x))) : h('p', { class: 'small gap' }, 'Nothing obvious. Nice.')); };
  const drawJump = bad => jump.replaceChildren(...[...SECTIONS, { id: 'images', title: 'Images' }, { id: 'send', title: 'Note to us' }].map(s => h('a', { href: '#', class: bad?.includes(s.id) ? 'fix' : '', onclick: e => { e.preventDefault(); document.getElementById('s-' + s.id)?.scrollIntoView({ behavior: 'smooth' }); } }, s.title)));
  const mark = errs => { drawJump(form.badSections(errs)); return form.errors(errs); };
  const touch = () => { dirty = true; status.textContent = 'Not saved yet'; clearTimeout(timer); timer = setTimeout(() => save(true).catch(e => { status.textContent = e.message; }), 2500); clearTimeout(shot); shot = setTimeout(drawSide, 400); };
  const form = listingForm(schema, r.data, { base: r.base, sections: SECTIONS, onchange: touch }); vnote.addEventListener('input', touch);
  // One save at a time, so autosave and the buttons never fight over the version.
  const save = async quiet => {
    clearTimeout(timer);
    while (saving) await saving.catch(() => {});
    if (quiet && !dirty) return null;
    const p = (async () => {
      const sent = JSON.stringify([form.value(), vnote.value]);
      status.textContent = 'Saving';
      try {
        const s = await api('PUT', '/requests/' + rid, { version, data: JSON.parse(sent)[0], vendor_note: vnote.value });
        version = s.version; complete = s.complete; dirty = sent !== JSON.stringify([form.value(), vnote.value]);
        status.textContent = s.changed ? `Saved. ${s.changed.length} ${s.changed.length === 1 ? 'field' : 'fields'} changed` : 'Saved'; mark({}); drawSide(); return s;
      } catch (e) { status.textContent = 'Not saved'; if (e.data?.errors) { const f = mark(e.data.errors); if (!quiet) f?.scrollIntoView({ block: 'center' }); } throw e; }
    })();
    saving = p; try { return await p; } finally { saving = null; }
  };
  const gallery = h('section', { class: 'card sect', id: 's-images' });
  const drawGallery = () => gallery.replaceChildren(h('h2', {}, 'Images'), h('p', { class: 'muted small' }, 'PNG, JPEG or WebP. We resize them in your browser and remove hidden data.'), ...['logo', 'screenshot'].flatMap(kind => {
    const list = uploads.filter(u => u.kind === kind), cap = h('input', { type: 'text', maxLength: 120, placeholder: 'What the screenshot shows', 'aria-label': 'Screenshot caption' }), file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': kind === 'logo' ? 'New logo' : 'New screenshot' }), add = h('button', { type: 'button', class: 'btn sm' }, 'Upload');
    add.addEventListener('click', act(add, async () => { if (!file.files[0]) throw new Error('Choose an image first.'); if (kind === 'screenshot' && cap.value.trim().length < 4) throw new Error('Say what the screenshot shows.'); await save(true); const b = await shrink(file.files[0], kind === 'logo' ? 400 : 1400, limits[kind]); ({ version, uploads } = await api('POST', `/requests/${rid}/uploads?kind=${kind}&version=${version}&caption=${encodeURIComponent(cap.value)}`, null, b)); drawGallery(); drawSide(); toast('Added'); }));
    const live = kind === 'logo' ? (r.live?.logo ? [{ src: r.live.logo, caption: 'Current logo' }] : []) : r.live?.screenshots || [];
    return [h('h3', { class: 'gap' }, kind === 'logo' ? 'Logo' : 'Screenshots'), (list.length || live.length) ? h('div', { class: 'thumbs' }, list.length ? list.map(u => h('figure', {}, h('img', { src: '/api/uploads/' + u.id, alt: u.caption || kind }), h('figcaption', {}, u.caption || 'New logo'), button('Remove', 'sm', async () => { await save(true); ({ version, uploads } = await api('DELETE', `/uploads/${u.id}?version=${version}`)); drawGallery(); drawSide(); }))) : live.map(x => h('figure', {}, h('img', { src: x.src.startsWith('/') ? SITE + x.src : x.src, alt: x.caption || kind }), h('figcaption', {}, x.caption || 'On your listing now')))) : h('p', { class: 'small muted' }, 'None yet.'), (kind === 'logo' || list.length < limits.screenshots) && h('div', { class: 'sub' }, file, kind === 'screenshot' && h('div', { class: 'gap' }, cap), h('div', { class: 'acts gap' }, add)), h('p', { class: 'hint' }, kind === 'logo' ? 'A new logo replaces the current one once approved.' : `Up to ${limits.screenshots}. New screenshots replace the ones on your listing.`)];
  }).filter(Boolean));
  const review = async () => {
    await save();
    const now = form.value(), changed = Object.keys(schema).filter(k => r.base && JSON.stringify(r.base[k]) !== JSON.stringify(now[k])), ok = h('input', { type: 'checkbox' });
    const d = dialog(h('h2', {}, 'Send for review'), r.kind === 'edit' ? [h('p', {}, changed.length ? 'You changed:' : 'You added images.'), h('ul', {}, changed.map(k => h('li', {}, schema[k].label)), uploads.length > 0 && h('li', {}, `${uploads.length} ${uploads.length === 1 ? 'image' : 'images'}`))] : h('p', {}, 'We check new products against your website and an independent source. We email you either way.'),
      r.kind === 'new' && complete.missing.length > 0 && h('p', { class: 'note warn' }, `Still missing: ${complete.missing.join(', ')}. You can send it anyway.`), h('label', { class: 'tick' }, ok, 'I work for this company, or am authorised to submit for it, and this is accurate.'),
      h('div', { class: 'acts gap' }, button('Send for review', 'primary', async () => { if (!ok.checked) throw new Error('Tick the box to confirm you are authorised.'); try { await api('POST', `/requests/${rid}/submit`, { version, attest: true }); } catch (e) { if (e.data?.errors) { d.close(); mark(e.data.errors)?.scrollIntoView({ block: 'center' }); toast('Some fields need fixing'); return; } throw e; } dirty = false; d.close(); toast('Sent for review'); request(rid); }), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Keep editing')));
  };
  if (r.kind === 'new') {
    let t; const check = () => { clearTimeout(t); t = setTimeout(async () => { const v = form.value(), l = await api('GET', `/duplicates?url=${encodeURIComponent(v.url)}&title=${encodeURIComponent(v.title)}`).catch(() => []); dup.replaceChildren(...(l.length ? [h('p', { class: 'note warn' }, 'This may already be listed: ', l.map((p, i) => [i ? ', ' : '', h('a', { href: '/?claim=' + p.slug }, p.title)]), '. If that is your product, edit that listing instead.')] : [])); }, 700); };
    form.section('basics').addEventListener('input', check); check();
  }
  drawGallery(); drawJump();
  render(head, h('p', { class: 'lead' }, r.kind === 'new' ? 'Fill in what buyers need to know. Only the starred fields are required.' : 'Change what is out of date. Pros, cons and rankings are written by us.'), jump, dup,
    h('div', { class: 'edit' }, h('div', {}, form.el, gallery, h('section', { class: 'card sect', id: 's-send' }, h('h2', {}, 'Note to our reviewers'), h('p', { class: 'muted small' }, 'Not published. Links that back up your changes help us approve them sooner.'), h('label', { class: 'f' }, vnote)), talk,
      h('div', { class: 'bar row' }, status, h('div', { class: 'acts' }, button('Delete draft', 'danger', async () => { if (!confirm('Delete this draft?')) return; clearTimeout(timer); dirty = false; await api('DELETE', '/requests/' + rid); go('#submissions'); }), button('Save', '', () => save()), button('Send for review', 'primary', review)))),
    h('div', { class: 'side' }, todo, h('p', { class: 'small muted' }, 'Preview'), pv, past)));
  drawSide();
  window.onbeforeunload = e => { if (dirty) e.preventDefault(); };
}
addEventListener('hashchange', route);
route();
