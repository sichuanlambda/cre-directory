import { h, api, button, render, signInCard, navFor, chip, when, ago, listingForm, preview, thread, toast, words, bars, SITE, show } from './ui.js';

let schema, me, Q;
const TABS = [['Queue', '#'], ['Access', '#access'], ['Editorial', '#editorial'], ['Old form', '#old'], ['People', '#people'], ['Signups', '#signups'], ['Activity', '#activity'], ['Health', '#health']];
const REPLIES = {
  'Pricing needs a source': 'Please publish these prices on your site, or send us a link, so we can check them. We only list prices buyers can confirm.',
  'Wording too promotional': 'Please describe what the product does in plain terms. We leave out superlatives and claims we cannot check.',
  'Use a company email': 'Please sign in with an email on your company domain, or reply with a team page or LinkedIn profile that shows you work there.',
  'Claim we cannot confirm': 'We could not confirm this on your site or elsewhere. Please send a link, or leave it out.',
  'Too new for now': 'The product looks promising, but it is too new for us to verify independently. You are welcome to submit again once there is an outside source, such as press, a review site or an app store page.',
  'Not commercial real estate': 'Thanks for sending this. The directory covers software for commercial real estate teams, and this does not look like a fit.',
};
async function route() {
  try { me = await api('GET', '/me'); } catch (e) { if (e.status !== 401) return render(h('p', { class: 'note bad' }, e.message)); document.getElementById('nav').replaceChildren(); return render(h('div', { class: 'hero' }, h('div', {}, h('h1', {}, 'Review queue'), h('p', { class: 'lead' }, 'For our editors. Vendors, ', h('a', { href: '/' }, 'go to your listings'), '.')), signInCard(route, true))); }
  if (!me.user.isAdmin) { navFor(me.user, [['Listings', '/']]); return render(h('h1', {}, 'Not a reviewer account'), h('p', { class: 'lead' }, 'If it should be, sign out and sign in again. Reviewer sessions last 12 hours.')); }
  schema ||= (await api('GET', '/schema')).fields;
  const id = /^#([0-9a-f-]{36})$/.exec(location.hash), tab = id ? TABS[0] : TABS.find(t => t[1] === (location.hash || '#')) || TABS[0];
  const fail = e => render(h('p', { class: 'note bad' }, e.message), h('a', { href: '#' }, 'Back to the queue'));
  try {
    Q = await api('GET', '/admin/queue');
    const n = { Queue: Q.open.filter(r => ['submitted', 'failed'].includes(r.status)).length, Access: Q.claims.length, Editorial: Q.asks.length, 'Old form': Q.old };
    navFor(me.user, [...TABS.map(t => [t[0], t[1], n[t[0]]]), ['Vendor view', '/']], tab[0]);
    await (id ? detail(id[1]) : { Queue: queue, Access: access, Editorial: editorial, 'Old form': old, People: people, Signups: signups, Activity: activity, Health: health }[tab[0]]());
  } catch (e) { fail(e); }
}
const listLink = slug => h('a', { class: 'small', href: `${SITE}/products/${slug}/`, target: '_blank', rel: 'noopener' }, 'View listing');
const empty = t => h('div', { class: 'card empty' }, t);

function queue() {
  const s = h('input', { type: 'search', placeholder: 'Search by product or email', 'aria-label': 'Search' }), k = h('select', { 'aria-label': 'Type' }, h('option', { value: '' }, 'All types'), h('option', { value: 'new' }, 'New listings'), h('option', { value: 'edit' }, 'Edits')), st = h('select', { 'aria-label': 'Status' }, h('option', { value: 'open' }, 'Needs us'), h('option', { value: 'recent' }, 'Recently decided')), box = h('div');
  const days = Q.open.filter(r => r.status === 'submitted').map(r => (Date.now() - r.submitted_at) / 864e5), avg = Q.stats.avg_ms ? Q.stats.avg_ms / 864e5 : null;
  const line = r => h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, r.title), h('span', { class: 'small muted' }, `${r.kind === 'new' ? 'New listing' : 'Edit'} from ${r.email || 'a deleted account'}, ${ago(r.submitted_at)}${r.updates ? `, updated ${r.updates === 1 ? 'once' : r.updates + ' times'}` : ''}`)), h('div', { class: 'acts' }, chip(r.status), h('a', { class: 'btn sm' + (['submitted', 'failed'].includes(r.status) ? ' primary' : ''), href: '#' + r.id }, r.status === 'submitted' ? 'Review' : 'Open'))), r.status === 'failed' && h('p', { class: 'note bad' }, r.reviewer_note));
  const draw = () => { const t = s.value.trim().toLowerCase(), l = Q[st.value].filter(r => (!k.value || r.kind === k.value) && (!t || `${r.title} ${r.email}`.toLowerCase().includes(t))); box.replaceChildren(...(l.length ? l.map(line) : [empty('Nothing here.')])); };
  [s, k, st].forEach(x => x.addEventListener('input', draw)); draw();
  render(h('h1', {}, 'Review queue'), h('div', { class: 'stats' }, [[days.length, 'waiting'], [days.length ? Math.floor(Math.max(...days)) + 'd' : '0d', 'oldest'], [avg == null ? 'n/a' : avg < 1 ? '<1d' : avg.toFixed(1) + 'd', 'average to decide, 30 days'], [Q.stats.published || 0, 'published, 30 days'], [Q.stats.rejected || 0, 'declined, 30 days']].map(([a, b]) => h('div', {}, h('b', {}, a), h('span', {}, b)))), h('div', { class: 'filters' }, s, k, st), box);
}
function access() {
  render(h('h1', {}, 'Access requests'), h('p', { class: 'lead' }, 'People whose email does not prove they work at the company.'), h('div', { class: 'gap' }), Q.claims.length ? Q.claims.map(c => { const n = h('input', { type: 'text', placeholder: 'Optional note if you decline', 'aria-label': 'Note' }), d = action => async () => { await api('POST', '/admin/claims/' + c.id, { action, note: n.value }); toast('Done'); route(); }; return h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', { class: 'grow' }, c.slug), listLink(c.slug)), h('p', { class: 'small muted' }, `${c.email}${c.name ? ` (${c.name})` : ''}, ${ago(c.created_at)}`), h('p', { class: 'note plain' }, c.note || 'No note.'), n, h('div', { class: 'acts gap' }, button('Give access', 'primary', d('approve')), button('Decline', 'danger', d('deny')))); }) : empty('Nobody is waiting.'));
}
function editorial() {
  render(h('h1', {}, 'Editorial requests'), h('p', { class: 'lead' }, 'Asks about the parts we write. Make any change in the repo, then reply here.'), h('div', { class: 'gap' }), Q.asks.length ? Q.asks.map(a => { const t = h('textarea', { rows: 3, 'aria-label': 'Reply' }), d = action => async () => { await api('POST', '/admin/asks/' + a.id, { action, reply: t.value }); toast('Reply sent'); route(); }; return h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', { class: 'grow' }, `${a.topic}: ${a.slug}`), listLink(a.slug)), h('p', { class: 'small muted' }, `${a.email || 'a deleted account'}, ${ago(a.created_at)}`), h('p', { class: 'note plain' }, a.body), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Reply to the vendor'), t), h('div', { class: 'acts' }, button('Reply: done', 'primary', d('done')), button('Reply: no change', '', d('declined')))); }) : empty('No open requests.'));
}
async function old() {
  const l = await api('GET', '/admin/legacy'), s = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search' }), box = h('div');
  const card = x => {
    const why = h('input', { type: 'text', placeholder: 'Reason (saved in the public repo)', 'aria-label': 'Reason' }), slug = h('input', { type: 'text', placeholder: 'Listing address, such as spacebase', 'aria-label': 'Listing address' }); slug.value = x.listed?.slug || '';
    const c = h('div', { class: 'card' }), d = (action, extra) => async () => { await api('POST', '/admin/legacy/' + x.id, { action, ...extra() }); if (action === 'invite') return toast('Invitation sent'); c.remove(); toast('Done'); };
    c.append(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h3', {}, x.tool_name), h('span', { class: 'small muted' }, `${x.website} | ${x.email} | ${x.submitted_at.slice(0, 10)}`)), x.listed && h('span', { class: 'chip ok' }, `Listed as ${x.listed.title}`), !x.proof && h('span', { class: 'chip warn' }, 'Email does not match site')), x.description && h('p', { class: 'small gap' }, x.description), x.notes && h('p', { class: 'note plain' }, x.notes),
      h('div', { class: 'acts gap' }, button('Invite to finish it here', 'sm', d('invite', () => ({})))), h('div', { class: 'row gap' }, h('div', { class: 'grow' }, slug), button('Mark as listed', 'sm', d('done', () => ({ slug: slug.value.trim() })))), h('div', { class: 'row gap' }, h('div', { class: 'grow' }, why), button('Decline', 'sm danger', d('reject', () => ({ reason: why.value })))));
    return c;
  };
  const draw = () => { const t = s.value.trim().toLowerCase(), m = l.filter(x => !t || `${x.tool_name} ${x.website} ${x.email}`.toLowerCase().includes(t)); box.replaceChildren(...(m.length ? m.map(card) : [empty('Nothing waiting.')])); };
  s.addEventListener('input', draw); draw();
  render(h('h1', {}, 'Old form'), h('p', { class: 'lead' }, 'Sent through the public form. Nobody is emailed unless you choose Invite.'), h('div', { class: 'filters' }, s), box);
}
async function people() {
  const s = h('input', { type: 'search', placeholder: 'Email, name or listing', 'aria-label': 'Search people' }), box = h('div'); let t;
  const draw = async () => { const l = await api('GET', '/admin/people?q=' + encodeURIComponent(s.value)); box.replaceChildren(...(l.length ? l.map(u => h('div', { class: 'card' }, h('div', { class: 'row topline' }, h('div', { class: 'grow' }, h('h3', {}, u.email), h('span', { class: 'small muted' }, [u.name, u.role, `joined ${when(u.created_at)}`, `last in ${ago(u.last_login_at)}`, `${u.published} published`, `${u.rejected} declined`].filter(Boolean).join(', '))), u.reviewer && h('span', { class: 'chip info' }, 'Reviewer'), chip(u.status), u.status === 'blocked' ? button('Unblock', 'sm', async () => { await api('POST', `/admin/users/${u.id}/unblock`, {}); draw(); }) : !u.reviewer && button('Block', 'sm danger', async () => { if (confirm(`Block ${u.email}? Their open submissions are declined.`)) { await api('POST', `/admin/users/${u.id}/block`, {}); draw(); } })), u.access.map(a => h('div', { class: 'row gap' }, h('span', { class: 'grow' }, a.slug, h('span', { class: 'small muted' }, ` (${a.method})`)), chip(a.status === 'approved' ? 'active' : a.status), a.status === 'approved' && button('Remove access', 'sm', async () => { if (confirm(`Remove ${u.email} from ${a.slug}?`)) { await api('POST', `/admin/access/${a.id}/revoke`, {}); draw(); } }))))) : [empty('Nobody found.')])); };
  s.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 250); }); await draw();
  render(h('h1', {}, 'People'), h('div', { class: 'filters' }, s), box);
}
const placeName = s => { if (!s) return 'Not recorded'; if (s === 'direct') return 'Direct or unknown'; if (s === 'directory') return 'The directory, page unknown'; if (s === '/') return 'Home page'; if (s.startsWith('/')) return s.replace(/\.html$/, '').replace(/^\/|\/$/g, '').replace(/^products\//, 'Listing: ').replace(/^guides\//, 'Guide: ').replace(/^compare\//, 'Comparison: ').replace(/^alternatives\//, 'Alternatives: ').replace(/^categories\//, 'Category: ').replace(/-/g, ' '); return s.replace(/^(search|ai|social|site):/, ''); };
async function signups() {
  let n = 12; const body = h('div'), seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' });
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '');
  const table = (head, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, c)))))));
  const draw = async () => {
    seg.replaceChildren(...[4, 12, 26].map(d => h('button', { type: 'button', 'aria-pressed': String(d === n), onclick: () => { n = d; draw(); } }, `${d} weeks`)));
    const s = await api('GET', `/admin/signups?weeks=${n}`), t = s.steps, tracked = s.since ? `Portal visits count once per person per day and code requests count each time, both since ${new Date(s.since + 'T00:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}. The rest covers everyone who signed up in this period.` : 'The first two steps start counting with the next visitor.';
    const steps = [['Opened the portal, signed out', t.visits, ''], ['Asked for a code with a new email', t.codes, ''], ['Signed up', t.signups, ''], ['Started or claimed a listing', t.started, pct(t.started, t.signups)], ['Sent it for review', t.sent, pct(t.sent, t.signups)], ['Manages a live listing', t.live, pct(t.live, t.signups)]];
    body.replaceChildren(h('div', { class: 'stats' }, [[s.total, 'vendor accounts'], [s.last28, `new in 28 days, ${s.before28} in the 28 before`], [s.agreed, 'agreed to the terms'], [s.marketing, 'said yes to marketing email']].map(([a, b]) => h('div', {}, h('b', {}, a), h('span', {}, b)))),
      h('div', { class: 'card gap' }, h('h2', {}, 'New accounts per week'), bars(s.weeks, 'signups', 'Signups')),
      h('div', { class: 'card' }, h('h2', {}, 'How far they get'), table(['Step', 'People', 'Of signups'], steps), h('p', { class: 'hint gap' }, tracked)),
      h('div', { class: 'card' }, h('h2', {}, 'Where they come from'), s.sources.length ? table(['Page or place', 'Portal visits', 'Signups'], s.sources.map(x => [placeName(x.src), x.visits, x.signups])) : h('p', { class: 'small muted' }, 'Nothing yet.'), s.unknown > 0 && h('p', { class: 'hint gap' }, `${s.unknown} of these accounts signed up before we recorded this.`)),
      s.out.length > 0 && h('div', { class: 'card' }, h('h2', {}, 'Clicks to vendors from guides and comparisons'), table(['Page', 'Clicks'], s.out.map(x => [h('a', { href: SITE + x.path, target: '_blank', rel: 'noopener' }, placeName(x.path)), x.n]))) || '',
      h('div', { class: 'card' }, h('h2', {}, 'Latest accounts'), table(['Email', 'Joined', 'Came from', 'Progress', 'Terms', 'Marketing'], s.recent.map(u => [u.email, ago(u.at), placeName(u.from), u.step, u.agreed ? 'Agreed' : 'Not yet', u.marketing ? 'Yes' : 'No']))),
      h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('h3', {}, 'Marketing list'), h('p', { class: 'small muted' }, 'Only people who ticked the box, each with their own unsubscribe link. Put that link in every marketing email.')), s.marketing ? h('a', { class: 'btn', href: '/api/admin/contacts.csv' }, `Download ${s.marketing} ${s.marketing === 1 ? 'contact' : 'contacts'}`) : h('span', { class: 'small muted' }, 'Nobody yet')));
  };
  render(h('div', { class: 'row' }, h('div', { class: 'grow' }, h('h1', {}, 'Signups'), h('p', { class: 'lead' }, 'Vendor accounts. Reviewers are left out.')), seg), body);
  await draw();
}
const SAY = { terms_accept: 'agreed to the terms', marketing_on: 'said yes to marketing email', marketing_off: 'stopped marketing email', export_contacts: 'downloaded the marketing list', submit: 'sent for review', update: 'sent an update', withdraw: 'withdrew', approve: 'approved', published: 'went live', failed: 'failed to publish', changes_requested: 'asked for a change', rejected: 'declined', claim_approved: 'got access by domain', claim_pending: 'asked for access', claim_denied: 'asked again', claim_approve: 'gave access', claim_deny: 'declined access', block: 'blocked', unblock: 'unblocked', revoke: 'removed access', invite: 'invited a colleague', leave: 'left', editorial_done: 'answered a request', editorial_declined: 'declined a request', legacy_invite: 'invited an old submission', legacy_rejected: 'declined an old submission', legacy_processed: 'matched an old submission' };
async function activity() {
  const body = h('tbody'), more = button('Show more', '', async () => add(await api('GET', '/admin/activity?before=' + last))); let last;
  const add = l => { l.forEach(e => body.append(h('tr', {}, h('td', {}, new Date(e.at).toLocaleString()), h('td', {}, e.actor), h('td', {}, SAY[e.action] || e.action), h('td', {}, e.title ? h('a', { href: '#' + e.target }, e.title) : e.target), h('td', {}, /^[0-9a-f]{40}$/.test(e.detail) ? e.detail.slice(0, 7) : e.detail)))); last = l.at(-1)?.id; more.hidden = l.length < 60; };
  add(await api('GET', '/admin/activity'));
  render(h('h1', {}, 'Activity'), h('div', { class: 'card gap scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Who', 'Did', 'What', 'Detail'].map(x => h('th', {}, x)))), body)), h('div', { class: 'gap' }, more));
}
async function health() {
  const l = await api('GET', '/admin/health');
  render(h('h1', {}, 'Health'), h('div', { class: 'gap' }), l.map(x => h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('h3', {}, x.name), h('span', { class: 'small muted' }, x.note)), h('span', { class: 'chip ' + (x.ok ? 'ok' : 'bad') }, x.ok ? 'OK' : 'Needs attention'))));
}

async function detail(id) {
  const r = await api('GET', '/admin/requests/' + id), open = ['submitted', 'failed'].includes(r.status);
  const note = h('textarea', { rows: 4, maxLength: 2000 }), pick = h('select', { 'aria-label': 'Saved replies' }, h('option', { value: '' }, 'Insert a saved reply'), Object.keys(REPLIES).map(k => h('option', { value: k }, k)));
  pick.addEventListener('change', () => { if (pick.value) { note.value = (note.value ? note.value.trim() + '\n\n' : '') + REPLIES[pick.value]; pick.value = ''; note.focus(); } });
  const tick = t => { const c = h('input', { type: 'checkbox' }); return [c, h('label', { class: 'tick' }, c, t)]; };
  const checks = (r.kind === 'new' ? ['The site is live and the product can be bought or used today', 'The company is identifiable', 'The facts match the vendor\'s site', 'The wording is plain and has no claims we cannot check'] : ['The changes match the vendor\'s site', 'The wording is plain and has no claims we cannot check']).map(tick);
  const src = h('input', { type: 'url', placeholder: 'https://' }), pros = h('textarea', { rows: 4 }), cons = h('textarea', { rows: 4 }), lines = t => t.value.split('\n').map(s => s.trim()).filter(Boolean);
  const accept = new Map(), imgs = new Map(); let form = null; const [grant, grantTick] = tick(`Let ${r.email} manage this listing`);
  const editBox = h('div'), toggle = button('Edit the wording first', '', async () => { form = listingForm(schema, r.data, { only: r.keys }); editBox.replaceChildren(h('h2', {}, 'Your edits'), h('div', { class: 'card' }, form.el)); toggle.hidden = true; editBox.scrollIntoView({ behavior: 'smooth' }); });
  const send = (action, extra = () => ({})) => async () => {
    try { const d = await api('POST', `/admin/requests/${id}/decision`, { version: r.version, action, note: note.value, ...extra() }); toast(action === 'approve' ? (d.declined?.length ? 'Approved in part' : 'Approved, going live') : 'Sent'); location.hash = ''; } catch (e) { if (e.data?.errors && form) form.errors(e.data.errors)?.scrollIntoView({ block: 'center' }); if (e.status === 409 && /changed/.test(e.message)) setTimeout(route, 2500); throw e; }
  };
  const approve = () => ({ confirmed: checks.every(c => c[0].checked), data: form ? form.value() : undefined, independent_source: src.value, pros: lines(pros), cons: lines(cons), grant: grant.checked, ...(r.kind === 'edit' ? { accept: [...accept].filter(([, c]) => c.checked).map(([k]) => k) } : {}), images: [...imgs].filter(([, c]) => c.checked).map(([k]) => k) });
  const field = k => {
    const f = schema[k], now = show(f, r.data[k]);
    if (r.kind !== 'edit') return h('div', { class: 'card' }, h('h3', {}, f.label), h('p', { class: 'note plain' }, now));
    const c = h('input', { type: 'checkbox', checked: true }), was = show(f, r.base[k]), [a, b] = ['(empty)'].includes(was) ? [[was], [now]] : words(was, now), cmp = h('div', { class: 'cmp' }, h('div', { class: 'was' }, h('b', {}, 'Live now'), a), h('div', { class: 'now' }, h('b', {}, 'Proposed'), b));
    accept.set(k, c); c.addEventListener('change', () => cmp.classList.toggle('off', !c.checked));
    return h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', { class: 'grow' }, f.label), open && h('label', { class: 'tick small' }, c, 'Publish this')), cmp);
  };
  const fig = u => { const c = h('input', { type: 'checkbox', checked: true }); imgs.set(u.id, c); return h('figure', {}, h('img', { src: '/api/uploads/' + u.id, alt: u.caption || u.kind }), h('figcaption', {}, u.kind === 'logo' ? 'New logo' : u.caption), open && h('label', { class: 'tick small' }, c, 'Publish this')); };
  const liveImg = x => h('figure', {}, h('img', { src: x.src.startsWith('/') ? SITE + x.src : x.src, alt: x.caption || '' }), h('figcaption', {}, x.caption));
  const inote = h('textarea', { rows: 3, maxLength: 4000, 'aria-label': 'Internal note' }); inote.value = r.internal_note;
  const before = r.others.map(o => `${o.n} ${{ published: 'published', rejected: 'declined', submitted: 'waiting', draft: 'in draft', changes_requested: 'sent back', approved: 'approved', failed: 'failed', approving: 'publishing' }[o.status]}`).join(', ');
  const up = r.uploads.find(u => u.kind === 'logo');
  render(h('a', { href: '#', class: 'small' }, 'Queue'), h('div', { class: 'row gap' }, h('h1', { class: 'grow' }, r.data.title), chip(r.status)),
    h('p', { class: 'lead' }, `${r.kind === 'new' ? 'New listing' : 'Edit'} from ${r.email || 'a deleted account'}${r.name ? ` (${r.name})` : ''}, ${ago(r.submitted_at)}.`),
    h('div', { class: 'acts gap' }, h('a', { class: 'btn sm', href: r.data.url, target: '_blank', rel: 'noopener noreferrer' }, 'Vendor site'), r.kind === 'edit' ? h('a', { class: 'btn sm', href: `${SITE}/products/${r.slug}/`, target: '_blank', rel: 'noopener' }, 'Live listing') : h('span', { class: 'small muted' }, `Will be /products/${r.slug}/`)),
    r.editing && open && h('p', { class: 'note' }, 'They are still editing. You are looking at what they last sent, and only that can be approved. Anything newer becomes their next draft.'),
    r.events.some(e => e.action === 'update') && open && h('p', { class: 'note' }, `Updated ${r.events.filter(e => e.action === 'update').length} ${r.events.filter(e => e.action === 'update').length === 1 ? 'time' : 'times'} since it was first sent. The latest version is below.`),
    r.reviewer_note && h('p', { class: 'note warn' }, r.reviewer_note), r.review?.declined?.length > 0 && h('p', { class: 'note warn' }, `Published without: ${r.review.declined.join(', ')}.`),
    h('div', { class: 'edit' }, h('div', {},
      r.flags.length > 0 && h('div', { class: 'note warn' }, h('b', {}, 'Look twice'), h('ul', { class: 'flags' }, r.flags.map(f => h('li', {}, f)))),
      r.vendor_note && h('div', { class: 'card' }, h('h3', {}, 'Their note'), h('p', { class: 'note plain' }, r.vendor_note)),
      h('h2', {}, r.kind === 'edit' ? (r.keys.length === 1 ? '1 field changed' : `${r.keys.length} fields changed`) : 'Listing'), r.keys.filter(k => r.kind === 'edit' || show(schema[k], r.data[k]) !== '(empty)').map(field),
      r.uploads.length > 0 && [h('h2', {}, 'Images'), h('div', { class: 'card' }, h('div', { class: 'thumbs' }, r.uploads.map(fig)), r.live && [h('h3', { class: 'gap' }, 'On the listing now'), h('div', { class: 'thumbs' }, up && r.live.logo && liveImg({ src: r.live.logo, caption: 'Logo' }), r.uploads.some(u => u.kind === 'screenshot') && r.live.screenshots.map(liveImg))])],
      editBox,
      open && [r.kind === 'new' && h('div', { class: 'card gap' }, h('h2', {}, 'Our part'), h('p', { class: 'small muted' }, 'Required for a new listing. The vendor does not see or write these.'), h('div', { class: 'gap' }), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Independent source'), src, h('span', { class: 'hint' }, 'Press, a registry, an app store or a review site. Not the vendor. Kept private.')), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Pros, one per line, at least two'), pros), h('label', { class: 'f' }, h('span', { class: 'l' }, 'Cons, one per line, at least two'), cons), r.proof ? h('p', { class: 'hint' }, 'Their email matches the site, so they can manage the listing once it is live.') : grantTick),
        h('div', { class: 'bar static' }, h('h2', {}, 'Decide'), h('div', { class: 'gap' }), checks.map(c => c[1]), h('label', { class: 'f gap' }, h('span', { class: 'l' }, 'Note to the vendor'), note, h('span', { class: 'hint' }, 'Sent if you ask for changes, decline, or publish only part.')), h('div', { class: 'row' }, h('div', { class: 'grow' }, pick)), h('div', { class: 'acts gap' }, button('Approve and publish', 'primary', send('approve', approve)), toggle, button('Ask for changes', '', send('changes')), button('Decline', 'danger', send('reject')), r.user_id && h('button', { type: 'button', class: 'link', onclick: async () => { if (confirm(`Block ${r.email}? Their open submissions are declined.`)) { await api('POST', `/admin/users/${r.user_id}/block`, {}); location.hash = ''; } } }, 'Block this person')))],
      h('div', { class: 'gap' }), r.email && thread(r.messages, 'reviewer', async body => { await api('POST', `/admin/requests/${id}/messages`, { body }); return (await api('GET', '/admin/requests/' + id)).messages; }, 'Questions for the vendor', 'They get an email with your message.')),
    h('div', { class: 'side' }, h('div', { class: 'card' }, h('h3', {}, 'Internal note'), h('p', { class: 'hint' }, 'Only reviewers see this.'), h('div', { class: 'gap' }), inote, h('div', { class: 'acts gap' }, button('Save note', 'sm', async () => { await api('PUT', `/admin/requests/${id}/note`, { internal_note: inote.value }); toast('Saved'); }))),
      h('div', { class: 'card' }, h('h3', {}, 'This person'), h('p', { class: 'small' }, before ? `Their submissions: ${before}.` : 'No history.')), h('div', { class: 'card' }, h('h3', {}, 'History'), h('ul', { class: 'time' }, r.events.map(e => h('li', {}, `${SAY[e.action] || e.action}, ${when(e.at)}`)))), h('p', { class: 'small muted' }, 'Preview'), preview(r.data, { logo: up ? h('img', { class: 'logo', src: '/api/uploads/' + up.id, alt: '' }) : r.live?.logo, pros: r.live?.pros, cons: r.live?.cons }))));
}
addEventListener('hashchange', route);
route();
