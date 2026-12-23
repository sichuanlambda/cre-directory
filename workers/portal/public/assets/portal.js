import { h, api, act, button, render, signInCard, navFor, chip, when, ago, listingForm, preview, thread, fold, bars, toast, meter, logoOf, SITE, show, arrival } from './ui.js';

let schema, limits, topics, me, cur;
const SECTIONS = [
  { id: 'basics', title: 'Basics', text: 'What buyers read first.', keys: ['title', 'url', 'tagline', 'short_description', 'description', 'categories'] },
  { id: 'audience', title: 'Who it is for', text: 'Used in filters and search.', keys: ['roles', 'company_sizes', 'property_types', 'deployment'] },
  { id: 'pricing', title: 'Pricing', text: 'We check this against your pricing page. Leave out what you do not publish.', keys: ['pricing_model', 'starting_price', 'free_trial', 'free_tier', 'plans'] },
  { id: 'features', title: 'Features and integrations', text: 'Group features the way your customers talk about them.', keys: ['feature_groups', 'integrations', 'api_docs_url'] },
  { id: 'company', title: 'Company', text: 'Helps us confirm who is behind the product.', keys: ['company_name', 'founded', 'headquarters'] },
];
const OPEN = ['draft', 'submitted', 'changes_requested'];
const q = new URLSearchParams(location.search);
const go = hash => { if ((location.hash || '#') === hash) route(); else location.hash = hash; };
const dialog = (...kids) => { const d = h('dialog', {}, kids); document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal(); return d; };
const store = { get: () => { try { return localStorage.getItem('cre-current'); } catch { return null; } }, set: v => { try { localStorage.setItem('cre-current', v); } catch { /* private window */ } } };

// Nearly everyone manages one product, so the portal is about that one. Others sit behind a small switch.
function products() {
  const mine = me.access.filter(a => a.status === 'approved').map(a => ({ key: a.slug, slug: a.slug, title: a.title, access: a, req: me.requests.find(r => r.kind === 'edit' && r.slug === a.slug && OPEN.includes(r.status)), last: me.requests.find(r => r.slug === a.slug && !OPEN.includes(r.status)) }));
  const fresh = me.requests.filter(r => r.kind === 'new' && !(r.status === 'published' && mine.some(m => m.slug === r.slug)) && !(r.slug && mine.some(m => m.slug === r.slug))).map(r => ({ key: r.id, id: r.id, title: r.title, req: r, isNew: true }));
  const alive = fresh.filter(f => f.req.status !== 'rejected');
  return [...mine, ...alive, ...(mine.length || alive.length ? [] : fresh.slice(0, 1))];
}
async function route() {
  window.onbeforeunload = null;
  try { me = await api('GET', '/me'); } catch (e) { if (e.status === 401) return landing(); return render(h('p', { class: 'note bad' }, e.message)); }
  if (!me.user.agreed && !me.user.isAdmin) return agreeFirst();
  if (!schema) ({ fields: schema, images: limits, topics } = await api('GET', '/schema'));
  const draft = q.get('draft'), claim = q.get('claim');
  let find = '';
  if (draft || claim) {
    history.replaceState(null, '', '/' + location.hash); q.delete('draft'); q.delete('claim');
    if (draft) { try { const { id } = await api('POST', '/requests', { kind: 'new', from: draft }); store.set(id); location.hash = '#edit'; return route(); } catch (e) { toast(e.message); } }
    if (claim && me.access.some(a => a.slug === claim && a.status === 'approved')) store.set(claim);
    else if (claim) find = claim.replace(/-/g, ' ');
  }
  const all = products(), m = /^#r\/([0-9a-f-]{36})$/.exec(location.hash);
  if (m) { const r = me.requests.find(x => x.id === m[1]); const p = r && all.find(x => x.id === r.id || x.slug === r.slug); if (p) store.set(p.key); if (p && r && OPEN.includes(r.status)) { history.replaceState(null, '', '#edit'); } else if (r) { cur = p || null; nav('Account'); return past(m[1]).catch(fail); } }
  cur = all.find(p => p.key === store.get()) || all[0] || null;
  if (find && !(cur && !all.length)) { nav('Account'); return another(find); }
  if (location.hash === '#account') { nav('Account'); return account(all); }
  if (location.hash === '#another') { nav('Account'); return another(''); }
  if (!cur) { nav(''); return welcome(find); }
  const page = { '#edit': ['Edit', edit], '#analytics': ['Analytics', analytics], '#market': ['Market', market], '#badge': ['Badge', badgePage] }[location.hash] || ['Overview', overview];
  if (cur.isNew && !['Overview', 'Edit'].includes(page[0])) { page[0] = 'Overview'; page[1] = overview; }
  nav(page[0]);
  page[1]().catch(fail);
}
const fail = e => render(h('p', { class: 'note bad' }, e.message), h('a', { href: '#' }, 'Back'));
function nav(now) {
  const all = products(), links = cur ? [['Overview', '#'], ['Edit', '#edit'], ...(cur.isNew ? [] : [['Analytics', '#analytics'], ['Market', '#market'], ['Badge', '#badge']]), ['Account', '#account']] : [['Account', '#account']];
  navFor(me.user, [...links, ...(me.user.isAdmin ? [['Review', '/admin']] : [])], now);
  if (all.length > 1) { const s = h('select', { 'aria-label': 'Product' }, all.map(p => h('option', { value: p.key }, p.title))); s.value = cur?.key || ''; s.addEventListener('change', () => { store.set(s.value); location.hash = ''; route(); }); document.getElementById('nav').prepend(s); }
}

/* ---- terms, once per version ---- */
function agreeFirst() {
  document.getElementById('nav').replaceChildren(h('button', { type: 'button', onclick: async () => { await api('POST', '/auth/sign-out', {}); location.assign('/'); } }, 'Sign out'));
  const yes = h('input', { type: 'checkbox', required: true }), news = h('input', { type: 'checkbox' }), b = h('button', { class: 'btn primary', type: 'submit' }, 'Continue');
  news.checked = me.user.marketing;
  const f = h('form', { class: 'card gap' }, h('label', { class: 'tick' }, yes, h('span', {}, 'I agree to the ', h('a', { href: '/terms', target: '_blank' }, 'terms'), ' and have read the ', h('a', { href: '/privacy', target: '_blank' }, 'privacy page'), '.')),
    h('label', { class: 'tick' }, news, h('span', {}, me.terms.marketing, ' ', h('span', { class: 'muted' }, '(optional)'))), h('div', { class: 'acts gap' }, b));
  f.addEventListener('submit', act(b, async () => { await api('POST', '/me/terms', { version: me.terms.version, agree: yes.checked, marketing: news.checked }); route(); }));
  render(h('div', { class: 'big' }, h('h1', {}, me.user.before ? 'Our terms have changed' : 'One last thing'), h('p', { class: 'lead' }, me.user.before ? 'Please read them before you carry on. Your listing and drafts are untouched.' : `You are signed in as ${me.user.email}. Agree to the terms to manage your listing.`), f));
}

/* ---- signed out ---- */
let counted = false;
function landing() {
  if (!counted) { counted = true; api('POST', '/visit', { ...arrival, driven: !!navigator.webdriver }).catch(() => {}); }
  document.getElementById('nav').replaceChildren(h('a', { href: SITE }, 'Directory'));
  const faq = (a, b) => h('details', { class: 'q' }, h('summary', {}, a), h('p', {}, b));
  render(h('div', { class: 'hero' }, h('div', {}, h('h1', {}, 'Your product, in front of commercial real estate buyers'), h('p', { class: 'lead' }, 'Add your listing to CRE Software Directory, keep it accurate, and see how many people view it and visit your site. It is free.'),
    h('ol', { class: 'steps' }, h('li', {}, h('b', {}, 'Sign in with your work email'), 'If your product is already listed, you can manage it straight away.'), h('li', {}, h('b', {}, 'Fill in your listing'), 'Pricing, features, screenshots and company details. We review it before it goes live, and every change after that.'), h('li', {}, h('b', {}, 'Add your badge'), 'Show buyers you are listed. It links to your profile.'))),
    signInCard(() => route())),
  h('h2', {}, 'Questions'), faq('What gets listed?', 'Software that commercial real estate teams can buy or use today, from a company we can identify, with at least one independent source. Very new products may be asked to come back later.'), faq('Can I change my listing later?', 'Any time. Each change is reviewed before it goes live, and your current listing stays up meanwhile. You can keep editing while a change is in review.'), faq('My email is not on the company domain. Can I still edit?', 'Yes, once we confirm your connection.'), faq('Who writes the pros and cons?', 'Our editors, along with guides and rankings. You can ask us to correct something.'), faq('Does it cost anything?', 'Listings and updates are free. Featured placement is separate, and it does not change reviews or rankings.'));
}

/* ---- first visit, and the tucked-away second product ---- */
function claimCard(p, proof) {
  const why = h('textarea', { rows: 3 }), c = h('div', { class: 'card' });
  const ask = h('div', { hidden: true, class: 'gap' }, h('label', { class: 'f' }, h('span', { class: 'l' }, 'How can we confirm you work there?'), why, h('span', { class: 'hint' }, 'Your role, and a team page or LinkedIn profile we can check.')), button('Send request', 'primary sm', async () => { await api('POST', '/claims', { slug: p.slug, note: why.value }); toast('Request sent'); go('#'); }));
  c.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, p.title), h('a', { class: 'small', href: `${SITE}/products/${p.slug}/`, target: '_blank', rel: 'noopener' }, p.domain)), proof ? button('Yes, this is ours', 'primary', async () => { await api('POST', '/claims', { slug: p.slug }); store.set(p.slug); go('#'); }) : button('Ask for access', '', async () => { ask.hidden = !ask.hidden; if (!ask.hidden) why.focus(); })), ask);
  return c;
}
function finder(find) {
  const out = h('div', { class: 'results' }), s = h('input', { type: 'search', placeholder: 'Your product name or website', 'aria-label': 'Find your product' }); s.value = find; let t;
  const look = async () => { const l = s.value.trim().length < 2 ? [] : await api('GET', '/listings?q=' + encodeURIComponent(s.value)).catch(() => []); out.replaceChildren(...l.map(p => claimCard(p, me.suggested.some(x => x.slug === p.slug))), ...(s.value.trim().length > 1 && !l.length ? [h('p', { class: 'small muted' }, 'Not listed yet. You can add it below.')] : [])); };
  s.addEventListener('input', () => { clearTimeout(t); t = setTimeout(look, 250); }); if (find) look();
  return h('div', {}, s, out);
}
const startNew = async from => { const { id } = await api('POST', '/requests', { kind: 'new', from }); store.set(id); go('#edit'); };
const waiting = () => me.access.filter(a => a.status !== 'approved').map(a => h('div', { class: 'state ' + (a.status === 'denied' ? 'bad' : 'warn') }, h('div', { class: 'grow' }, h('b', {}, a.title), h('p', { class: 'small' }, a.status === 'denied' ? 'We could not confirm your connection to this company.' : 'We are confirming that you work there. We will email you.')), chip(a.status)));
const oldForm = () => me.earlier.filter(x => !x.product_slug && x.status === 'pending');
function welcome(find) {
  const old = oldForm(), s = me.suggested;
  render(h('div', { class: 'big' }, h('h1', {}, s.length ? 'Is this your product?' : old.length ? 'Pick up where you left off' : 'Let us find your product'), h('p', { class: 'lead' }, s.length ? 'It is already in the directory and matches your email.' : old.length ? 'You sent this to us before. We will fill in what you wrote.' : 'It may already be in the directory.'), waiting(), h('div', { class: 'gap' }),
    s.map(p => claimCard(p, true)), old.map(x => h('div', { class: 'card row' }, h('h3', { class: 'grow' }, x.tool_name), button('Continue', 'primary', () => startNew(x.id)))),
    h('div', { class: 'card' }, h('h3', {}, s.length || old.length ? 'Something else?' : 'Search the directory'), h('div', { class: 'gap' }), finder(find)),
    h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('h3', {}, 'Not listed yet?'), h('p', { class: 'small muted' }, 'Add it now. You can save a draft and come back.')), button('Add your product', s.length || old.length ? '' : 'primary', () => startNew()))));
}
function another(find) {
  render(h('div', { class: 'big' }, h('a', { class: 'small', href: '#account' }, 'Account'), h('h1', { class: 'gap' }, 'Manage another product'), h('p', { class: 'lead' }, 'For companies with more than one product in the directory.'), waiting(), h('div', { class: 'gap' }), me.suggested.map(p => claimCard(p, true)), h('div', { class: 'card' }, h('h3', {}, 'Already listed'), h('div', { class: 'gap' }), finder(find)), h('div', { class: 'card row' }, h('p', { class: 'grow' }, 'Not listed yet'), button('Add a product', '', () => startNew())), oldForm().map(x => h('div', { class: 'card row' }, h('span', { class: 'grow' }, `${x.tool_name}, sent with the old form`), button('Continue', 'sm', () => startNew(x.id))))));
}

/* ---- state of the listing, said plainly ---- */
function stateBar(r, live) {
  // A bar with its own button replaces the page's Edit button, so there is never two of them.
  const bar = (k, t, p, ...a) => { a = a.filter(Boolean); return h('div', { class: 'state ' + k, role: 'status', 'data-act': a.length ? '1' : null }, h('i', { class: 'ic', 'aria-hidden': 'true' }), h('div', { class: 'grow' }, h('b', {}, t), p && h('p', { class: 'small' }, p)), a.length > 0 && h('div', { class: 'acts' }, a)); };
  const ed = (label, c = 'primary') => h('a', { class: 'btn ' + c, href: '#edit' }, label);
  // Nothing in progress: the page header already says it is live.
  if (!r) return null;
  const stays = live ? ' Your live listing has not changed.' : '';
  if (r.status === 'draft') return bar('', live ? 'You have changes you have not sent' : 'Your listing is not sent yet', live ? `Send them for review when you are ready.${stays}` : 'Finish it and send it for review.', ed(live ? 'Continue editing' : 'Finish your listing'));
  if (r.status === 'changes_requested') return bar('warn', 'We need a change before this can go live', r.reviewer_note || 'See our note.', ed('Make the change'));
  if (r.status === 'submitted' && (r.unsent || r.editing)) return bar('warn', 'In review, with newer edits you have not sent', `We are reviewing what you last sent.${stays} Send an update so we review your latest edits.`, ed('Review and send update'));
  if (r.status === 'submitted') return bar('', live ? 'Your changes are in review' : 'Your listing is in review', `${live ? 'They go live once we approve them.' : 'We will email you when there is a decision.'}${stays} You can keep editing and send updates meanwhile.`, ed('Keep editing', ''));
  if (['approving', 'approved', 'failed'].includes(r.status)) return bar('ok', 'Approved', 'It is being published, usually within a few minutes.');
  if (r.status === 'published') return bar('ok', live ? 'Your listing is live' : 'Your product is listed', live ? `Your last update was published ${ago(r.updated_at)}.` : 'We are setting up your access and will email you.', live ? null : h('a', { class: 'btn', href: `${SITE}/products/${r.slug}/` }, 'View it'));
  return bar('bad', 'Not accepted this time', r.reviewer_note || '', button('Start again from this', '', async () => { const { id } = await api('POST', '/requests', { kind: 'new', copy: r.id }); store.set(id); go('#edit'); }));
}

const amp = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const html = (b, seal) => `<a href="${SITE}/products/${cur.slug}/" title="${amp(cur.title)} on CRE Software Directory"><img src="${seal ? b.seal : b.src}" alt="${amp(b.alt)}"${seal ? ' width="120" height="136"' : `${b.w ? ` width="${b.w}"` : ''} height="44"`}></a>`;
const copy = async (text, label = 'Code copied') => { try { await navigator.clipboard.writeText(text); } catch { const t = h('textarea', {}); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); } toast(label); };
const tierOf = b => (b.tier === 1 ? 'No. 1' : `Top ${b.tier || b.of}`);
const unlocked = l => l.badge.list.filter(b => b.kind === 'top');
// "New" until they have seen the badge page once.
const seenBadges = { key: () => 'cre-badges-' + cur.slug, get() { try { return JSON.parse(localStorage.getItem(this.key()) || '[]'); } catch { return []; } }, set(l) { try { localStorage.setItem(this.key(), JSON.stringify(l)); } catch { /* private window */ } } };
function badgeBox(l, full) {
  const best = l.badge.list[0], won = unlocked(l), on = l.badge.check?.found, box = h('div', { class: 'badgebox' + (on ? ' done' : '') });
  const check = button(on ? 'Check again' : 'I added it, check my site', 'ghost', async () => { const r = await api('POST', `/listings/${cur.slug}/badge-check`, {}); if (r.found) { toast('Found it. Nice!'); route(); } else throw new Error(`Not on ${r.page} yet. We look at your homepage, so put it there, in the footer for example.`); });
  box.append(won.length ? h('span', { class: 'ribbon' }, won.length === 1 ? 'Badge unlocked' : `${won.length} badges unlocked`) : '', h('h2', {}, on ? 'Your badge is on your site' : won.length ? `You are ${best.tier === 1 ? 'No. 1' : `a ${tierOf(best)} pick`} in ${best.guide}` : 'Show buyers you are listed'),
    h('p', {}, on ? `We found it on ${l.badge.check.page} on ${when(l.badge.check.checked_at)}.` : won.length ? 'Our editors rank you in this guide. Put the badge on your homepage and buyers can read why.' : 'Put this badge on your homepage. It links to your profile here.'),
    h('div', { class: 'show' }, best.seal && h('img', { src: best.seal, alt: best.alt, width: 120, height: 136 }), h('img', { src: best.src, alt: best.alt })), h('div', { class: 'acts' }, button('Copy badge code', 'primary', () => copy(html(best, !!best.seal))), check, !full && h('a', { class: 'link', href: '#badge' }, won.length > 1 ? `See all ${won.length + 1} badges` : 'All formats')), h('p', { class: 'small' }, 'Paste the code into your site, most often the footer. No scripts and no cookies.'));
  return box;
}
const change = (a, b) => { if (b == null || (!a && !b)) return null; const d = a - b; return h('span', { class: d > 0 ? 'up' : d < 0 ? 'down' : '' }, d === 0 ? 'same as before' : `${d > 0 ? '+' : ''}${d.toLocaleString()} on the period before`); };
const tiles = (s, rate) => h('div', { class: 'tiles' + (rate ? ' four' : '') }, [['Impressions', s.total.impressions, s.previous?.impressions], ['Listing views', s.total.views, s.previous?.views], ['Clicks to your site', s.total.clicks, s.previous?.clicks], ...(rate ? [['Click rate', s.total.views ? Math.round((1000 * s.total.clicks) / s.total.views) / 10 + '%' : 'n/a', null]] : [])].map(([a, b, c]) => h('div', { class: 'tile' }, h('span', {}, a), h('b', {}, typeof b === 'number' ? b.toLocaleString() : b), typeof c === 'number' ? change(b, c) : null)));

async function overview() {
  if (cur.isNew) return overviewNew();
  const [l, r] = await Promise.all([api('GET', '/listings/' + cur.slug), cur.req ? api('GET', '/requests/' + cur.req.id) : null]);
  const last = cur.last && Date.now() - cur.last.updated_at < 14 * 864e5 ? cur.last : null;
  const state = stateBar(r || last, true);
  render(h('div', { class: 'row' }, h('div', { class: 'row grow' }, logoOf(l.logo, l.title), h('div', { class: 'grow' }, h('h1', {}, l.title), h('span', { class: 'small muted' }, l.updated ? `Live, last updated ${when(l.updated)}` : 'Live'))), h('div', { class: 'acts' }, h('a', { class: 'btn', href: `${SITE}/products/${cur.slug}/`, target: '_blank', rel: 'noopener' }, 'View live page'), !state?.dataset.act && h('a', { class: 'btn primary', href: '#edit' }, 'Edit listing'))),
    state,
    h('div', { class: 'duo' }, badgeBox(l), h('div', { class: 'card' }, h('div', { class: 'row head' }, h('h2', { class: 'grow' }, 'Last 4 weeks'), h('a', { class: 'small', href: '#analytics' }, 'Analytics')), tiles(l.stats), h('p', { class: 'hint gap' }, l.stats.since ? (l.stats.total.badge ? `${l.stats.total.badge} ${l.stats.total.badge === 1 ? 'visit' : 'visits'} came from your own site.` : 'A badge on your site brings your visitors here too.') : 'Counting starts with your next visitor.'), h('div', { class: 'gap' }), h('h3', {}, 'What buyers would miss'), meter(l.complete), l.complete.missing.length ? h('ul', { class: 'todo' }, l.complete.missing.slice(0, 5).map(x => h('li', {}, x))) : h('p', { class: 'small gap' }, 'Nothing obvious. Nice.'))),
    h('div', { class: 'gap' }), askBox(l), peopleBox(l));
}
function askBox(l) {
  const topic = h('select', {}, topics.map(t => h('option', { value: t }, t))), body = h('textarea', { rows: 4, maxLength: 2000 }), open = l.asks.filter(a => a.status === 'open').length;
  return fold(`Ask our editors about pros, cons or guides${open ? ` (${open} open)` : ''}`, h('p', { class: 'hint' }, 'We write those parts, so you cannot edit them, but we read every request.'), h('label', { class: 'f gap' }, h('span', { class: 'l' }, 'Topic'), topic), h('label', { class: 'f' }, h('span', { class: 'l' }, 'What should we look at?'), body, h('span', { class: 'hint' }, 'Include a link that backs it up.')), button('Send request', '', async () => { await api('POST', `/listings/${cur.slug}/requests`, { topic: topic.value, body: body.value }); toast('Sent to our editors'); route(); }), l.asks.map(a => h('div', { class: 'sub gap' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, a.topic), chip(a.status)), h('p', { class: 'small' }, a.body), a.reply && h('p', { class: 'note' }, a.reply))));
}
function peopleBox(l) {
  const inv = h('input', { type: 'email', placeholder: 'colleague@company.com', 'aria-label': 'Colleague email' });
  return fold(`People who can edit (${l.team.length})`, l.team.map(p => h('div', { class: 'row' }, h('span', { class: 'grow' }, p.name ? `${p.name}${p.role ? `, ${p.role}` : ''}` : p.email), h('span', { class: 'small muted' }, p.name ? p.email : ''))), l.invited.map(p => h('div', { class: 'row' }, h('span', { class: 'grow muted' }, p.email), chip('invited'))), h('div', { class: 'row gap' }, h('div', { class: 'grow' }, inv), button('Invite', '', async () => { await api('POST', `/listings/${cur.slug}/invites`, { email: inv.value }); toast('Invitation sent'); route(); })), h('p', { class: 'hint' }, 'Colleagues on your company domain can edit as soon as they sign in. We confirm anyone else first.'), h('div', { class: 'gap' }, button('Stop managing this listing', 'sm', async () => { if (!confirm('Give up access to this listing?')) return; await api('DELETE', `/listings/${cur.slug}/access`); go('#'); })));
}
async function overviewNew() {
  const r = await api('GET', '/requests/' + cur.id), at = r.status === 'draft' || r.status === 'changes_requested' ? 0 : r.status === 'published' ? 2 : r.status === 'rejected' ? -1 : 1;
  render(h('h1', {}, r.data.title || 'Your listing'), stateBar(r, false), at >= 0 && h('ol', { class: 'track' }, ['Your listing', 'Our review', 'Live'].map((t, i) => h('li', { class: i < at ? 'done' : i === at ? 'on' : '' }, t))),
    h('div', { class: 'duo' }, h('div', { class: 'badgebox' }, h('h2', {}, 'Your badge comes next'), h('p', {}, 'When your listing is live you get a badge for your site that links to it. We will email you the code.'), h('div', { class: 'show' }, h('img', { src: `${SITE}/img/badge.svg`, alt: 'Listed on CRE Software Directory' }))), h('div', { class: 'card' }, h('h3', {}, 'What buyers would miss'), meter(r.complete), h('ul', { class: 'todo' }, r.complete.missing.map(x => h('li', {}, x))), h('div', { class: 'gap' }), h('a', { class: 'btn primary', href: '#edit' }, OPEN.includes(r.status) ? 'Edit listing' : 'View'))));
}

async function analytics() {
  let n = 12; const body = h('div'), seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' });
  const pageName = p => { const x = p.replace(/\/$/, '').split('/').filter(Boolean), t = (x.at(-1) || '').replace(/\.html$/, '').replace(/-/g, ' '); return { categories: `${t} category`, guides: `${t} guide`, alternatives: `${t} alternatives`, compare: t, products: `${t} listing`, integrations: `${t} integrations`, 'starter-stacks': `${t} stack` }[x[0]] || t || 'home page'; };
  const draw = async () => {
    seg.replaceChildren(...[4, 12, 26].map(d => h('button', { type: 'button', 'aria-pressed': String(d === n), onclick: () => { n = d; draw(); } }, `${d} weeks`)));
    const s = await api('GET', `/listings/${cur.slug}/stats?weeks=${n}`), none = !s.total.views && !s.total.clicks && !s.total.impressions;
    body.replaceChildren(...[h('div', { class: 'card gap' }, tiles(s, true), s.total.badge > 0 && h('p', { class: 'hint gap' }, `${s.total.badge} of these views came from your own site, usually through your badge.`)),
      none && h('div', { class: 'state' }, h('div', { class: 'grow' }, h('b', {}, s.since ? 'No visits in this period' : 'Counting has just started'), h('p', { class: 'small' }, 'A badge on your site and a complete listing both help.')), h('div', { class: 'acts' }, h('a', { class: 'btn primary', href: '#badge' }, 'Get your badge'))),
      visitsCard(s), h('div', { class: 'duo' }, sourcesCard(s, pageName), placesCard(s)),
      h('div', { class: 'card gap' }, h('h2', {}, 'Impressions per week'), bars(s.weeks, 'impressions', 'Impressions'), h('p', { class: 'hint gap' }, `Views of the ${s.pages} pages you appear on, such as category lists, guides and comparisons.`, s.places.length ? [' Most seen on: ', s.places.slice(0, 3).map((p, i) => [i ? ', ' : '', h('a', { href: SITE + p.path, target: '_blank', rel: 'noopener' }, pageName(p.path))]), '.'] : '')),
      h('div', { class: 'card' }, h('h2', {}, 'Listing views per week'), bars(s.weeks, 'views', 'Views')), h('div', { class: 'card' }, h('h2', {}, 'Clicks to your website per week'), bars(s.weeks, 'clicks', 'Clicks'), s.out?.total > 0 && h('p', { class: 'hint gap' }, `Plus ${plural(s.out.total, 'click')} straight from our guides and comparisons, not counted above: `, s.out.pages.map((p, i) => [i ? ', ' : '', h('a', { href: SITE + p.path, target: '_blank', rel: 'noopener' }, pageName(p.path)), ` (${p.n})`]), '.')),
      alsoCard(s, pageName),
      h('p', { class: 'hint gap' }, `A view counts once someone spends a few seconds on a page, once per person per day. Automated visits are left out of every number except the split at the top. We use no cookies and keep only daily totals. Each bar is seven days.${s.since ? ` Counting began ${when(s.since)}.` : ''}`)].filter(Boolean));
  };
  render(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h1', {}, 'Analytics'), h('p', { class: 'lead' }, `How buyers find ${cur.title} and click through.`)), seg), body);
  await draw();
}
/* ---- who visited, from where, and what else they looked at ---- */
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const outLink = (href, text) => h('a', { href: href.startsWith('/') ? SITE + href : href, target: '_blank', rel: 'noopener' }, text);
const meterRows = (rows, empty) => {
  if (!rows.length) return h('p', { class: 'small muted' }, empty);
  const top = Math.max(...rows.map(r => r.n));
  return h('ul', { class: 'mrows' }, rows.map(r => h('li', {}, h('div', { class: 'mtop' }, h('span', { class: 'grow' }, r.label), h('b', {}, r.n.toLocaleString())), h('div', { class: 'mbar' }, h('i', { style: `width:${Math.max(3, Math.round((100 * r.n) / top))}%` })), r.detail && h('span', { class: 'small muted' }, r.detail))));
};
function visitsCard(s) {
  const v = s.visits;
  if (!v || !v.loads) return h('div', { class: 'card gap' }, h('h2', {}, 'Who visited your listing'), h('p', { class: 'small muted' }, 'This splits people from automated visits. It starts with your next visitor.'));
  const parts = [['people', 'People who read it', v.people], ['quick', 'Left within seconds', v.quick], ['auto', 'Automated', v.auto]].filter(x => x[2] > 0);
  const pct = n => Math.round((100 * n) / v.loads);
  return h('div', { class: 'card gap' }, h('div', { class: 'row head' }, h('h2', { class: 'grow' }, 'Who visited your listing'), h('span', { class: 'small muted' }, `${plural(v.loads, 'visit')}${v.since > s.weeks[0].from ? `, since ${when(v.since)}` : ''}`)),
    h('div', { class: 'mix', role: 'img', 'aria-label': parts.map(p => `${p[1]}: ${p[2]}`).join(', ') }, parts.map(([k, , n]) => h('i', { class: k, style: `flex:${n}` }))),
    h('div', { class: 'legend' }, parts.map(([k, t, n]) => h('div', {}, h('span', { class: 'dot ' + k }), h('b', {}, n.toLocaleString()), ` ${t} `, h('span', { class: 'muted' }, `${pct(n)}%`)))),
    h('p', { class: 'hint gap' }, 'Automated means crawlers, headless browsers and traffic from cloud servers. We never count those as views. Crawlers that do not run scripts, which includes most AI crawlers, are not seen at all.'));
}
const GROUPS = [['dir', 'From the directory'], ['search', 'Search engines'], ['ai', 'AI assistants'], ['own', 'Your own site'], ['social', 'Social'], ['site', 'Other sites'], ['direct', 'Direct or unknown']];
function sourcesCard(s, pageName) {
  const g = {};
  for (const r of s.sources || []) {
    const k = r.src.startsWith('/') || r.src === 'directory' ? 'dir' : r.src.split(':')[0], name = r.src.startsWith('/') ? (r.src === '/' ? 'Home page' : r.title || pageName(r.src)) : r.src === 'directory' ? 'Other pages' : r.src.split(':').slice(1).join(':');
    (g[k] = g[k] || { n: 0, parts: [] }).n += r.n; if (name) g[k].parts.push([name, r.n]);
  }
  const rows = GROUPS.filter(([k]) => g[k]).map(([k, label]) => ({ label, n: g[k].n, detail: g[k].parts.slice(0, 3).map(([a, b]) => `${a} ${b}`).join(', ') })).sort((a, b) => b.n - a.n);
  return h('div', { class: 'card' }, h('h2', {}, 'How people found you'), h('div', { class: 'gap' }), meterRows(rows, 'Shows up after your first visitors.'), g.ai && h('p', { class: 'hint gap' }, `${plural(g.ai.n, 'person', 'people')} came from an AI assistant's answer.`));
}
function placesCard(s) {
  let name = c => c; try { const d = new Intl.DisplayNames(undefined, { type: 'region' }); name = c => d.of(c) || c; } catch { /* old browser */ }
  return h('div', { class: 'card' }, h('h2', {}, 'Where they are'), h('div', { class: 'gap' }), meterRows((s.countries || []).map(r => ({ label: name(r.cc), n: r.n })), 'Shows up after your first visitors.'));
}
function alsoCard(s, pageName) {
  const a = s.also || { products: [], pages: [] }, none = !a.products.length && !a.pages.length;
  const list = (rows, href, label) => h('ol', { class: 'ranked' }, rows.map(r => h('li', {}, outLink(href(r), label(r)), h('span', { class: 'muted small' }, plural(r.n, 'person', 'people')))));
  return h('div', { class: 'card gap' }, h('h2', {}, 'What else they looked at'), h('p', { class: 'small muted' }, 'Other products and pages that people who viewed your listing opened the same day.'),
    none ? h('p', { class: 'small muted gap' }, 'Shows up once your visitors look around the directory.') : h('div', { class: 'split2 gap' },
      h('div', {}, h('h3', {}, 'Products'), a.products.length ? list(a.products, r => `/products/${r.slug}/`, r => r.title) : h('p', { class: 'small muted' }, 'None yet.'), a.products.length > 0 && h('a', { class: 'small', href: '#market' }, 'See your market')),
      h('div', {}, h('h3', {}, 'Pages'), a.pages.length ? list(a.pages, r => r.path, r => r.title || pageName(r.path)) : h('p', { class: 'small muted' }, 'None yet.'))));
}

/* ---- market: competitors, newcomers and every list you are on ---- */
const KINDS = [['guide', 'Guides'], ['category', 'Categories'], ['comparison', 'Comparisons'], ['alternatives', 'Alternatives pages'], ['stack', 'Starter stacks'], ['integration', 'Integrations'], ['page', 'Other pages'], ['listing', 'Other product pages']];
async function market() {
  const m = await api('GET', `/listings/${cur.slug}/market`);
  const why = c => [c.vs && h('a', { class: 'chip info', href: SITE + c.vs, target: '_blank', rel: 'noopener' }, 'Compared with you'), c.alt && h('span', { class: 'chip' }, 'On your alternatives page'), c.of && h('span', { class: 'chip' }, 'Lists you as an alternative'), c.co && h('span', { class: 'chip ok' }, `${c.co} of your visitors viewed it`), !c.vs && !c.alt && !c.of && !c.co && c.sim && h('span', { class: 'chip' }, 'Same buyers and category')];
  const comp = h('div', { class: 'card gap' }, h('h2', {}, 'Closest competitors'), h('p', { class: 'small muted' }, 'Ranked by our comparisons and alternatives pages, by what your visitors also viewed, and by category, property type and buyer.'),
    m.competitors.length ? h('ol', { class: 'peers gap' }, m.competitors.map((c, i) => h('li', {}, h('span', { class: 'n' }, String(i + 1)), logoOf(c.logo, c.title), h('div', { class: 'grow' }, outLink(`/products/${c.slug}/`, c.title), h('div', { class: 'why' }, why(c)))))) : h('p', { class: 'small muted gap' }, 'None yet.'));
  const fresh = h('div', { class: 'card' }, h('h2', {}, 'New in your market'), h('p', { class: 'small muted' }, `Listed in the last four months, in ${m.categories.length ? m.categories.join(', ') : 'your categories'} or among your competitors.`),
    m.fresh.length ? h('ul', { class: 'newbies gap' }, m.fresh.map(f => h('li', {}, logoOf(f.logo, f.title), h('div', { class: 'grow' }, outLink(`/products/${f.slug}/`, f.title), h('span', { class: 'small muted' }, [`Listed ${when(f.added)}`, ...f.cats].join(' · '))), h('a', { class: 'btn sm', href: `${SITE}/products/${f.slug}/`, target: '_blank', rel: 'noopener' }, 'View')))) : h('p', { class: 'small muted gap' }, 'Nothing new in the last four months.'));
  const by = {}; for (const l of m.lists) (by[l.kind] = by[l.kind] || []).push(l);
  const ranked = m.lists.filter(l => l.rank), seen = m.lists.reduce((t, l) => t + l.views, 0);
  const group = ([k, label]) => by[k] && h('div', { class: 'lgroup' }, h('h3', {}, label, h('span', { class: 'muted' }, ` ${by[k].length}`)), h('ul', { class: 'lists' }, by[k].slice(0, k === 'listing' ? 6 : 50).map(l => h('li', {}, h('div', { class: 'grow' }, outLink(l.path, l.title || l.path), l.rank && h('span', { class: 'chip ' + (l.tier === 1 ? 'warn' : 'info') }, `No. ${l.rank} of ${l.of}`)), h('span', { class: 'small muted' }, l.views ? plural(l.views, 'view') : '')))), k === 'listing' && by[k].length > 6 && h('p', { class: 'small muted' }, `And ${by[k].length - 6} more product pages that link to you.`));
  const lists = h('div', { class: 'card gap' }, h('div', { class: 'row head' }, h('h2', { class: 'grow' }, 'Lists you are on'), h('span', { class: 'small muted' }, `${plural(m.lists.length, 'page')}${seen ? `, ${plural(seen, 'view')} in 4 weeks` : ''}`)),
    ranked.length > 0 && h('p', { class: 'small' }, `You are ranked in ${plural(ranked.length, 'guide')}. `, h('a', { href: '#badge' }, 'Get the badges')),
    m.lists.length ? KINDS.map(group) : h('p', { class: 'small muted' }, 'No pages link to you yet.'));
  render(h('h1', {}, 'Your market'), h('p', { class: 'lead' }, `Who buyers weigh against ${cur.title}, what is new around you, and every page that shows you.`), comp, fresh, lists,
    h('p', { class: 'hint gap' }, 'We never show another vendor\'s numbers here, only what your own visitors did and what is on our public pages.'));
}
async function badgePage() {
  const l = await api('GET', '/listings/' + cur.slug), page = `${SITE}/products/${cur.slug}/`, won = unlocked(l), listed = l.badge.list.find(b => b.kind === 'listed'), old = seenBadges.get();
  const block = (t, v) => { const a = h('textarea', { rows: 2, readOnly: true, 'aria-label': t }); a.value = v; return h('div', { class: 'gap' }, h('div', { class: 'row' }, h('b', { class: 'grow small' }, t), button('Copy', 'sm', () => copy(v, 'Copied'))), a); };
  const formats = b => h('details', { class: 'q' }, h('summary', {}, 'All formats'), block('Seal, HTML for your website', html(b, true)), block('Strip, HTML for your website', html(b)), block('Markdown, for a README or docs', `[![${b.alt}](${b.src})](${page})`), block('Image addresses', `${b.seal}\n${b.src}`));
  const tierClass = b => (b.kind !== 'top' ? '' : b.tier === 1 ? ' gold' : b.tier === 3 ? ' silver' : b.tier === 5 ? ' bronze' : ' blue');
  const card = (b, title, why) => h('div', { class: 'card won' + tierClass(b) }, h('div', { class: 'row topline' }, h('div', { class: 'grow' }, h('h3', {}, title, b.kind === 'top' && old.length && !old.includes(b.src) ? h('span', { class: 'chip ok' }, 'New') : null), h('p', { class: 'small muted' }, why))),
    h('div', { class: 'shelf two' }, b.seal && h('figure', {}, h('img', { src: b.seal, alt: b.alt, width: 120, height: 136 }), h('figcaption', {}, button('Copy seal', 'sm', () => copy(html(b, true))))), h('figure', {}, h('img', { src: b.src, alt: b.alt, height: 44 }), h('figcaption', {}, button('Copy strip', 'sm', () => copy(html(b)))))), formats(b));
  render(h('h1', {}, won.length ? 'Your badges' : 'Your badge'), h('p', { class: 'lead' }, 'Each one links buyers to your profile. Most companies put it in the footer or next to customer logos.'), h('div', { class: 'gap' }), badgeBox(l, true),
    won.length > 0 && [h('h2', {}, `Unlocked (${won.length})`), h('p', { class: 'small muted' }, 'You earned these by being ranked in our guides. They are only given to products that are.'), h('div', { class: 'shelves gap' }, won.map(b => card(b, `${tierOf(b)} in ${b.guide}`, ['Ranked ', String(b.rank), ' of ', String(b.of), ' in ', h('a', { href: b.page, target: '_blank', rel: 'noopener' }, 'this guide'), '.'])))],
    listed && [h('h2', {}, won.length ? 'Also yours' : 'Listed'), h('div', { class: 'shelves' }, card(listed, 'Listed', 'For every product in the directory.'))],
    h('div', { class: 'card locked gap' }, h('h3', {}, won.length ? 'Unlock more' : 'Unlock a ranked badge'), h('p', { class: 'small' }, 'No. 1, Top 3, Top 5 and Top 10 badges unlock when our editors rank you in a guide. There is one for each guide. Nobody can buy a ranking, but you can ask us to look at you for one.'), h('div', { class: 'acts gap' }, h('a', { class: 'btn sm', href: '#' }, 'Ask our editors'))),
    h('p', { class: 'hint gap' }, 'Images update by themselves. If you leave a guide, that badge turns into your Listed badge.'));
  seenBadges.set(l.badge.list.map(b => b.src));
}

function account(all) {
  const news = h('input', { type: 'checkbox' }), name = h('input', { type: 'text', maxLength: 80, autocomplete: 'name' }), role = h('input', { type: 'text', maxLength: 80, autocomplete: 'organization-title' }), pref = h('select', {}, h('option', { value: 'each' }, 'Each time'), h('option', { value: 'daily' }, 'Once a day'), h('option', { value: 'off' }, 'Never'));
  name.value = me.user.name; role.value = me.user.role; pref.value = me.user.notify; news.checked = me.user.marketing;
  render(h('h1', {}, 'Account'), h('div', { class: 'card gap' }, h('p', {}, 'Signed in as ', h('b', {}, me.user.email)), h('div', { class: 'gap' }), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Your name'), name), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Job title'), role, h('span', { class: 'hint' }, 'Helps us review. Colleagues on the same listing can see it. Never published.')), me.user.isAdmin && h('label', { class: 'f' }, h('span', { class: 'l' }, 'Review emails'), pref), h('label', { class: 'tick' }, news, h('span', {}, me.terms.marketing)), button('Save', 'primary', async () => { await api('PATCH', '/me', { name: name.value, role: role.value, notify: pref.value, marketing: news.checked }); me.user.marketing = news.checked; toast('Saved'); })),
    me.requests.length > 0 && [h('h2', {}, 'What you have sent'), h('div', { class: 'card' }, me.requests.map(r => h('div', { class: 'row gap' }, h('a', { class: 'grow', href: '#r/' + r.id }, `${r.kind === 'new' ? 'New listing' : 'Edit'}: ${r.title}`), h('span', { class: 'small muted' }, ago(r.updated_at)), chip(r.status))))],
    h('h2', {}, 'Your information'), h('div', { class: 'card' }, h('div', { class: 'acts' }, h('a', { class: 'btn', href: '/api/me/export' }, 'Download my information'), button('Sign out everywhere', '', async () => { await api('POST', '/auth/sign-out-everywhere', {}); location.assign('/'); }), button('Delete my account', 'danger', async () => {
      const d = dialog(h('h2', {}, 'Delete your account?'), h('p', {}, 'Your details, drafts, messages and access are removed now and cannot be restored. Published listings stay, without your name.'), h('div', { class: 'acts gap' }, button('Delete my account', 'danger', async () => { await api('DELETE', '/me'); location.assign('/'); }), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Keep it')));
    })), h('p', { class: 'hint' }, h('a', { href: '/privacy' }, 'What we keep and why'))),
    h('p', { class: 'later' }, all.length > 1 ? 'You manage more than one product. Switch between them at the top. ' : 'Does your company have a second product? ', h('a', { href: '#another' }, 'Manage another product')));
}
const EVENTS = { submit: 'Sent for review', update: 'Update sent', withdraw: 'Withdrawn', changes_requested: 'We asked for a change', rejected: 'Not accepted', approve: 'Approved', published: 'Live on the site' };
const talkBox = r => (r.submitted_at ? thread(r.messages, 'vendor', async body => (await api('POST', `/requests/${r.id}/messages`, { body })).messages, 'Questions for our reviewers', 'About this review only. We get an email when you write, and you get one when we reply.') : null);
const pastBox = r => (r.history.length ? fold('History', h('ul', { class: 'time' }, r.history.map(e => h('li', {}, `${EVENTS[e.action]}, ${when(e.at)}`)))) : null);
async function past(id) {
  const r = await api('GET', '/requests/' + id), keys = Object.keys(schema).filter(k => (r.base ? JSON.stringify(r.base[k]) !== JSON.stringify(r.data[k]) : show(schema[k], r.data[k]) !== '(empty)'));
  render(h('a', { class: 'small', href: '#account' }, 'Account'), h('div', { class: 'row gap' }, h('h1', { class: 'grow' }, r.data.title), chip(r.status)), r.reviewer_note && h('p', { class: 'note warn' }, r.reviewer_note), r.declined.length > 0 && h('p', { class: 'note warn' }, `Published without: ${r.declined.join(', ')}.`),
    h('div', { class: 'edit' }, h('div', {}, h('div', { class: 'card' }, h('h2', {}, r.kind === 'new' ? 'What you sent' : 'What you changed'), keys.map(k => [h('h3', {}, schema[k].label), h('p', { class: 'note plain' }, show(schema[k], r.data[k]))]), r.uploads.length > 0 && h('div', { class: 'thumbs' }, r.uploads.map(u => h('figure', {}, h('img', { src: '/api/uploads/' + u.id, alt: u.caption || u.kind }), h('figcaption', {}, u.caption || u.kind))))), talkBox(r)), h('div', { class: 'side' }, pastBox(r))));
}

/* ---- the editor ---- */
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
async function edit() {
  let r;
  if (cur.req && OPEN.includes(cur.req.status)) r = await api('GET', '/requests/' + cur.req.id);
  else if (cur.isNew) return past(cur.id);
  else { // Nothing is stored until the first change.
    const l = await api('GET', '/listings/' + cur.slug);
    r = { id: null, kind: 'edit', slug: cur.slug, status: 'draft', version: 0, wv: 0, base: l.data, data: l.data, vendor_note: '', uploads: [], live: { logo: l.logo, screenshots: l.screenshots, pros: l.pros, cons: l.cons }, complete: l.complete, messages: [], history: [], submitted_at: null, unsent: false, reviewer_note: '' };
  }
  const live = r.kind === 'edit', reviewing = r.status === 'submitted';
  let { id, version, wv, uploads, complete, unsent } = r, dirty = false, saving = null, timer, shot, count = r.base ? Object.keys(schema).filter(k => JSON.stringify(r.base[k]) !== JSON.stringify(r.data[k])).length : 0, ended = false;
  const logoNow = () => { const u = uploads.find(x => x.kind === 'logo'); return u ? h('img', { class: 'logo', src: '/api/uploads/' + u.id, alt: '' }) : r.live?.logo; };
  const status = h('span', { class: 'small muted', role: 'status' }), vnote = h('textarea', { rows: 4, maxLength: 2000 }); vnote.value = r.vendor_note;
  const say = t => { status.textContent = t || (reviewing ? (unsent ? 'Saved. Not sent to our reviewers yet' : 'In review. Nothing new to send') : live ? (count || uploads.length ? `Saved. ${count} ${count === 1 ? 'field' : 'fields'} changed` : 'No changes yet') : 'Saved'); sendBtn.disabled = t === 'Saving' || (reviewing ? !unsent && !dirty : live && !count && !uploads.length && !dirty); };
  const pv = h('div'), todo = h('div', { class: 'card' }), jump = h('div', { class: 'jump', role: 'navigation', 'aria-label': 'Sections' }), dup = h('div');
  const drawSide = () => { pv.replaceChildren(preview(form.value(), { logo: logoNow(), pros: r.live?.pros, cons: r.live?.cons })); todo.replaceChildren(h('h3', {}, 'What buyers would miss'), meter(complete), complete.missing.length ? h('ul', { class: 'todo' }, complete.missing.map(x => h('li', {}, x))) : h('p', { class: 'small gap' }, 'Nothing obvious. Nice.')); };
  const drawJump = bad => jump.replaceChildren(...[...SECTIONS, { id: 'images', title: 'Images' }, { id: 'send', title: 'Note to us' }].map(s => h('a', { href: '#', class: bad?.includes(s.id) ? 'fix' : '', onclick: e => { e.preventDefault(); document.getElementById('s-' + s.id)?.scrollIntoView({ behavior: 'smooth' }); } }, s.title)));
  const mark = errs => { drawJump(form.badSections(errs)); return form.errors(errs); };
  const touch = () => { if (ended) return; dirty = true; say('Not saved yet'); sendBtn.disabled = false; clearTimeout(timer); timer = setTimeout(() => save(true).catch(() => {}), 2500); clearTimeout(shot); shot = setTimeout(drawSide, 400); };
  const form = listingForm(schema, r.data, { base: r.base, sections: SECTIONS, onchange: touch }); vnote.addEventListener('input', touch);
  const ensure = async () => { if (id) return; ({ id } = await api('POST', '/requests', { kind: 'edit', slug: cur.slug })); const f = await api('GET', '/requests/' + id); ({ version, wv } = f); };
  // We decided while they were typing: keep their words in a fresh draft.
  const moveOn = async () => {
    ended = true; clearTimeout(timer); dirty = false;
    const mine = form.value(), was = r.sent || r.data, keys = Object.keys(schema).filter(k => JSON.stringify(mine[k]) !== JSON.stringify(was[k]));
    try {
      const { id: n } = await api('POST', '/requests', { kind: 'edit', slug: (await api('GET', '/requests/' + id)).slug || cur.slug }), d = await api('GET', '/requests/' + n);
      if (keys.length) await api('PUT', '/requests/' + n, { version: d.version, wv: d.wv, data: { ...d.data, ...Object.fromEntries(keys.map(k => [k, mine[k]])) }, vendor_note: vnote.value });
      toast('We just reviewed what you sent. Your newer edits are saved as a new draft.');
    } catch { toast('We just reviewed what you sent.'); }
    route();
  };
  // One save at a time, so autosave and the buttons never fight over the version.
  const save = async quiet => {
    clearTimeout(timer);
    while (saving) await saving.catch(() => {});
    if (!dirty && id) return;
    const p = (async () => {
      const snap = () => JSON.stringify([form.value(), vnote.value]), sent = snap();
      say('Saving');
      try {
        await ensure();
        const s = await api('PUT', '/requests/' + id, { version, wv, data: JSON.parse(sent)[0], vendor_note: vnote.value });
        ({ version, wv, complete, unsent } = s); if (s.changed) count = s.changed.length; dirty = sent !== snap(); say(dirty ? 'Not saved yet' : ''); mark({}); drawSide();
      } catch (e) {
        if (e.status === 409 && e.data?.status) { await moveOn(); return; }
        if (e.status === 409) { const now = await api('GET', '/requests/' + id).catch(() => null); if (now && !OPEN.includes(now.status)) { await moveOn(); return; } }
        say('Not saved'); if (e.data?.errors) { const f = mark(e.data.errors); if (!quiet) f?.scrollIntoView({ block: 'center' }); else status.textContent = e.message; } throw e;
      }
    })();
    saving = p; try { return await p; } finally { saving = null; }
  };
  const gallery = h('section', { class: 'card sect', id: 's-images' });
  const took = x => { ({ version, wv, uploads, complete } = x); unsent = x.unsent; drawGallery(); drawSide(); say(); };
  const drawGallery = () => gallery.replaceChildren(h('h2', {}, 'Images'), h('p', { class: 'muted small' }, 'PNG, JPEG or WebP. We resize them in your browser and remove hidden data.'), ...['logo', 'screenshot'].flatMap(kind => {
    const list = uploads.filter(u => u.kind === kind), cap = h('input', { type: 'text', maxLength: 120, placeholder: 'What the screenshot shows', 'aria-label': 'Screenshot caption' }), file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': kind === 'logo' ? 'New logo' : 'New screenshot' }), add = h('button', { type: 'button', class: 'btn sm' }, 'Upload');
    add.addEventListener('click', act(add, async () => { if (!file.files[0]) throw new Error('Choose an image first.'); if (kind === 'screenshot' && cap.value.trim().length < 4) throw new Error('Say what the screenshot shows.'); await ensure(); await save(true); const b = await shrink(file.files[0], kind === 'logo' ? 400 : 1400, limits[kind]); took(await api('POST', `/requests/${id}/uploads?kind=${kind}&version=${version}&wv=${wv}&caption=${encodeURIComponent(cap.value)}`, null, b)); toast('Added'); }));
    const now = kind === 'logo' ? (r.live?.logo ? [{ src: r.live.logo, caption: 'Current logo' }] : []) : r.live?.screenshots || [];
    return [h('h3', { class: 'gap' }, kind === 'logo' ? 'Logo' : 'Screenshots'), (list.length || now.length) ? h('div', { class: 'thumbs' }, list.length ? list.map(u => h('figure', {}, h('img', { src: '/api/uploads/' + u.id, alt: u.caption || kind }), h('figcaption', {}, u.caption || 'New logo'), button('Remove', 'sm', async () => { await save(true); took(await api('DELETE', `/uploads/${u.id}?version=${version}&wv=${wv}`)); }))) : now.map(x => h('figure', {}, h('img', { src: x.src.startsWith('/') ? SITE + x.src : x.src, alt: x.caption || kind }), h('figcaption', {}, x.caption || 'On your listing now')))) : h('p', { class: 'small muted' }, 'None yet.'), (kind === 'logo' || list.length < limits.screenshots) && h('div', { class: 'sub' }, file, kind === 'screenshot' && h('div', { class: 'gap' }, cap), h('div', { class: 'acts gap' }, add)), h('p', { class: 'hint' }, kind === 'logo' ? 'A new logo replaces the current one once approved.' : `Up to ${limits.screenshots}. New screenshots replace the ones on your listing.`)];
  }).filter(Boolean));
  const send = async () => {
    await save(); if (ended) return;
    const mine = form.value(), from = reviewing ? r.sent : r.base, changed = from ? Object.keys(schema).filter(k => JSON.stringify(from[k]) !== JSON.stringify(mine[k])) : [], ok = h('input', { type: 'checkbox' });
    const d = dialog(h('h2', {}, reviewing ? 'Send an update' : 'Send for review'), reviewing ? h('p', {}, 'Our reviewers will see this instead of what you sent before. You keep your place in the queue.') : live ? h('p', {}, 'We review these changes before they go live. Your current listing stays up until then, and we email you when it is done.') : h('p', {}, 'We check new products against your website and an independent source. We email you either way.'),
      from && [h('p', { class: 'small gap' }, reviewing ? 'New since you last sent:' : 'You changed:'), h('ul', {}, changed.map(k => h('li', {}, schema[k].label)), (reviewing ? unsent && !changed.length : uploads.length > 0) && h('li', {}, changed.length ? 'Images' : 'Images or your note'))],
      r.kind === 'new' && !reviewing && complete.missing.length > 0 && h('p', { class: 'note warn' }, `Still missing: ${complete.missing.join(', ')}. You can send it anyway.`), h('label', { class: 'tick' }, ok, 'I work for this company, or am authorised to submit for it, and this is accurate.'),
      h('div', { class: 'acts gap' }, button(reviewing ? 'Send update' : 'Send for review', 'primary', async () => {
        if (!ok.checked) throw new Error('Tick the box to confirm you are authorised.');
        try { await api('POST', `/requests/${id}/submit`, { version, wv, attest: true }); } catch (e) { if (e.data?.errors) { d.close(); mark(e.data.errors)?.scrollIntoView({ block: 'center' }); toast('Some fields need fixing'); return; } throw e; }
        dirty = false; ended = true; clearTimeout(timer); d.close(); toast(reviewing ? 'Update sent' : 'Sent for review'); go('#');
      }), h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Keep editing')));
  };
  const sendBtn = button(reviewing ? 'Send update' : 'Send for review', 'primary', send);
  if (r.kind === 'new') {
    let t; const check = () => { clearTimeout(t); t = setTimeout(async () => { const v = form.value(), l = await api('GET', `/duplicates?url=${encodeURIComponent(v.url)}&title=${encodeURIComponent(v.title)}`).catch(() => []); dup.replaceChildren(...(l.length ? [h('p', { class: 'note warn' }, 'This may already be listed: ', l.map((p, i) => [i ? ', ' : '', h('a', { href: '/?claim=' + p.slug }, p.title)]), '. If that is yours, manage that listing instead.')] : [])); }, 700); };
    form.section('basics').addEventListener('input', check); check();
  }
  const more = [reviewing && unsent && button('Discard unsent edits', 'sm', async () => { if (!confirm('Go back to what you last sent?')) return; ended = true; clearTimeout(timer); dirty = false; await api('POST', `/requests/${id}/discard`, { version, wv }); route(); }), reviewing && button('Take it out of review', 'sm', async () => { await save(true); await api('POST', `/requests/${id}/withdraw`, { version, wv }); ended = true; route(); }), !reviewing && id && button(live ? 'Discard these changes' : 'Delete draft', 'sm danger', async () => { if (!confirm(live ? 'Discard your changes? Your live listing stays as it is.' : 'Delete this draft?')) return; ended = true; clearTimeout(timer); dirty = false; await api('DELETE', '/requests/' + id); go('#'); })].filter(Boolean);
  drawGallery(); drawJump();
  const says = reviewing ? ['', 'In review. You can keep editing', `${live ? 'Your live listing stays as it is until we approve. ' : ''}Edits here are saved for you. Send an update when you want our reviewers to see them.`] : r.status === 'changes_requested' ? ['warn', 'We need a change before this can go live', r.reviewer_note] : live ? ['', 'Changes are reviewed before they go live', 'Your current listing stays up while we check. We email you when your changes are live.'] : ['', 'We review your listing before it goes live', 'Only the starred fields are required. Your draft saves as you type.'];
  render(h('h1', {}, live ? `Edit ${r.data.title}` : (r.data.title || 'Add your product')), h('div', { class: 'state ' + says[0] }, h('div', { class: 'grow' }, h('b', {}, says[1]), h('p', { class: 'small' }, says[2])), id ? chip(r.status) : null), jump, dup,
    h('div', { class: 'edit' }, h('div', {}, form.el, gallery, h('section', { class: 'card sect', id: 's-send' }, h('h2', {}, 'Note to our reviewers'), h('p', { class: 'muted small' }, 'Not published. Links that back up your changes help us approve them sooner.'), h('label', { class: 'f' }, vnote)), talkBox(r), more.length > 0 && h('div', { class: 'acts gap' }, more),
      h('div', { class: 'bar row' }, status, h('div', { class: 'acts' }, button('Save', '', () => save()), sendBtn))),
    h('div', { class: 'side' }, todo, h('p', { class: 'small muted' }, 'Preview'), pv, pastBox(r))));
  drawSide(); say();
  window.onbeforeunload = e => { if (dirty) e.preventDefault(); };
}
addEventListener('hashchange', route);
route();
