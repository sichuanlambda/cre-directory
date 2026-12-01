(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const ROLES = [['', 'Any role'], ['broker', 'Broker or agent'], ['manager', 'Property manager'], ['owner', 'Owner or asset manager'], ['investor', 'Investor, acquisitions or fund'], ['developer', 'Developer'], ['contractor', 'Contractor'], ['lender', 'Lender'], ['appraiser', 'Appraiser'], ['tenant', 'Occupier or corporate real estate']];
  const ROLE_RE = { broker: /broker|agent|realtor|leasing team/i, manager: /property manag|community manag|leasing|facilit|operations/i, owner: /owner|asset manag|landlord|portfolio/i, investor: /invest|acqui|fund|underwrit|analyst|syndicat|sponsor/i, developer: /develop|site selection|land|planner|architect/i, contractor: /contract|estimat|project manag|superintend|builder/i, lender: /lend|bank|servic|credit|loan/i, appraiser: /apprais|valu/i, tenant: /tenant|occupier|corporate real estate|workplace|retailer|franchis/i };
  const SIZES = [['', 'Any size'], ['Solo', 'Just me'], ['Small', 'Small team'], ['Mid-Market', 'Mid-size company'], ['Enterprise', 'Large company']];
  const PROPS = [['', 'Any property type'], ['office', 'Office'], ['retail', 'Retail'], ['industrial', 'Industrial'], ['multifamily', 'Multifamily'], ['residential', 'Single-family or small rentals'], ['land', 'Land'], ['storage', 'Self storage'], ['hotel', 'Hotel'], ['senior', 'Senior living'], ['association', 'HOA or condo']];
  const PROP_RE = { office: /office/i, retail: /retail|shopping|restaurant/i, industrial: /industrial|flex|warehouse/i, multifamily: /multi-?family|apartment|student/i, residential: /single|residential|rental/i, land: /land|agricult|farm/i, storage: /storage/i, hotel: /hotel|hospitality|short-term|vacation/i, senior: /senior|assisted/i, association: /hoa|association|condo|co-op/i };
  const BUDGET = [['', 'Any pricing'], ['free', 'Free plan'], ['trial', 'Free trial'], ['price', 'Publishes a price']];
  // Pure scoring, so it can be tested without a browser. p is a row of data/tool-index.json.
  function score(p, q) {
    const why = [], miss = []; let s = 0;
    if (q.cat) { if (p.cat === q.cat) { s += 30; why.push('Main category'); } else if (p.cats.includes(q.cat)) { s += 18; why.push('Also in this category'); } else return null; }
    if (q.role) { if (p.roles.some(r => ROLE_RE[q.role].test(r))) { s += 20; why.push('Built for this role'); } else miss.push('Role not listed'); }
    if (q.size) { if (p.sizes.includes(q.size) || (q.size === 'Solo' && p.sizes.includes('Individual'))) { s += 12; why.push('Fits this company size'); } else if (p.sizes.length) miss.push('Aimed at other company sizes'); }
    if (q.prop) { if (p.props.some(r => PROP_RE[q.prop].test(r))) { s += 12; why.push('Covers this property type'); } else if (p.props.some(r => /commercial|all/i.test(r)) && !['residential', 'association', 'senior'].includes(q.prop)) { s += 5; why.push('Commercial, type not itemized'); } else if (p.props.length) miss.push('Property type not listed'); }
    if (q.budget === 'free') { if (!p.free) return null; why.push('Has a free plan'); }
    if (q.budget === 'trial') { if (!p.trial) return null; why.push('Has a free trial'); }
    if (q.budget === 'price') { if (!p.price) return null; why.push('Publishes a price'); }
    if (q.works) { const t = q.works.trim().toLowerCase(), hit = t && p.ints.find(i => i.toLowerCase().includes(t)); if (t && hit) { s += 25; why.push(`Lists a ${hit} integration`); } else if (t) miss.push(`No ${q.works.trim()} integration listed`); }
    if (q.text) { const t = q.text.trim().toLowerCase(); if (t) { if ((p.title + ' ' + p.desc + ' ' + p.feats).toLowerCase().includes(t)) { s += 22; why.push(`Mentions "${q.text.trim()}"`); } else miss.push(`Does not mention "${q.text.trim()}"`); } }
    if (p.api) s += 1; if (p.price) s += 2; s += Math.min(6, p.depth);
    return { p, s, why, miss };
  }
  const rank = (rows, q) => rows.map(p => score(p, q)).filter(Boolean).sort((a, b) => b.s - a.s || a.p.title.localeCompare(b.p.title));
  return {
    slug: 'cre-software-finder', title: 'CRE software finder', rank, score,
    mount(root, kit) {
      const { el } = kit, W = window.CREWorkspace, hash = new URLSearchParams(location.hash.slice(1)), saved = W ? W.get().profile : {};
      const q = { cat: hash.get('cat') || '', role: hash.get('role') || saved.role || '', size: hash.get('size') || saved.size || '', prop: hash.get('prop') || saved.property || '', budget: hash.get('budget') || '', works: hash.get('works') || '', text: hash.get('text') || '' };
      root.replaceChildren(el('p', { class: 'tool-note', text: 'Loading the directory...' }));
      Promise.all([fetch('/data/tool-index.json').then(r => r.json())]).then(([idx]) => {
        let used = false, shown = 12;
        const list = el('div', { class: 'finder-list', 'aria-live': 'polite' }), count = el('p', { class: 'tool-note' });
        const sel = (id, label, opts) => { const s = el('select', { id: 'q-' + id, onchange: () => { q[id] = s.value; go(); } }, opts.map(o => el('option', { value: o[0], text: o[1] }))); s.value = opts.some(o => o[0] === q[id]) ? q[id] : ''; q[id] = s.value; return el('div', { class: 'tool-field' }, el('label', { for: 'q-' + id, text: label }), el('span', { class: 'tool-input' }, s)); };
        const txt = (id, label, ph) => { const i = el('input', { id: 'q-' + id, type: 'text', value: q[id], placeholder: ph, maxlength: 60, oninput: () => { q[id] = i.value; clearTimeout(txt.t); txt.t = setTimeout(go, 200); } }); return el('div', { class: 'tool-field' }, el('label', { for: 'q-' + id, text: label }), el('span', { class: 'tool-input' }, i)); };
        const form = el('form', { class: 'tool-form', onsubmit: e => e.preventDefault() },
          sel('cat', 'What do you need?', [['', 'Any category']].concat(idx.categories.map(c => [c.slug, c.name]))), sel('role', 'Your role', ROLES), sel('size', 'Company size', SIZES), sel('prop', 'Property type', PROPS), sel('budget', 'Pricing', BUDGET),
          txt('works', 'Connects to', 'Yardi, QuickBooks, Salesforce'), txt('text', 'Mentions', 'lease abstraction, 1099, DCF'),
          W && el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: e => { W.setProfile({ role: q.role, size: q.size, property: q.prop }); e.target.textContent = 'Remembered on this device'; } }, 'Remember my role and type'));
        function card(r) {
          const b = el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm' });
          const paint = () => { b.textContent = W && W.has(r.p.slug) ? '✓ Saved' : 'Save'; };
          b.addEventListener('click', () => { if (!W) return; if (W.has(r.p.slug)) W.removeTool(r.p.slug); else { W.saveTool(r.p.slug, r.p.title); kit.track('Save tool', { slug: r.p.slug }); } paint(); }); paint();
          return el('div', { class: 'finder-card' }, el('div', { class: 'finder-main' }, el('a', { class: 'finder-title', href: `/products/${r.p.slug}/`, text: r.p.title }), el('span', { class: 'finder-price', text: r.p.price || (r.p.free ? 'Free plan' : 'Quote on request') }), el('p', { text: r.p.desc }),
            el('p', { class: 'finder-why' }, r.why.map(w => el('span', { class: 'yes', text: w })), r.miss.map(w => el('span', { class: 'no', text: w })))), el('div', { class: 'finder-side' }, W && b));
        }
        function go() {
          if (!used && Object.values(q).some(Boolean)) { used = true; kit.track('Tool used', { tool: 'cre-software-finder' }); }
          const res = rank(idx.tools, q), any = Object.values(q).some(Boolean);
          const h = new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString(); history.replaceState(null, '', location.pathname + (h ? '#' + h : ''));
          count.textContent = !any ? `Choose a need to narrow ${idx.tools.length} tools.` : res.length ? `${res.length} tools match. Best fit first, from what each listing says. Placement cannot be bought.` : 'Nothing matches all of that. Loosen the pricing or category filter.';
          list.replaceChildren(...(any ? res.slice(0, shown).map(card) : []), any && res.length > shown ? el('button', { type: 'button', class: 'cta-btn cta-btn-outline', onclick: () => { shown += 12; go(); } }, 'Show more') : '');
        }
        const s = kit.saveBar(() => { const r = rank(idx.tools, q).slice(0, 4); return Object.values(q).some(Boolean) ? { tool: 'cre-software-finder', title: 'CRE software finder', url: location.pathname + location.hash, summary: r.map((x, i) => ({ label: `Match ${i + 1}`, value: x.p.title })) } : null; }, [
          { label: 'Download CSV', run: say => { const r = rank(idx.tools, q); kit.download('cre-software-matches.csv', 'text/csv;charset=utf-8', '﻿' + kit.csv([['Tool', 'Category', 'Published price', 'Why it matched', 'Check', 'Listing']].concat(r.slice(0, 60).map(x => [x.p.title, x.p.catName, x.p.price || 'Quote on request', x.why.join('; '), x.miss.join('; '), 'https://cresoftware.tech/products/' + x.p.slug + '/'])))); say('Downloaded the top matches.'); } }]);
        root.replaceChildren(el('div', { class: 'tool-grid' }, form, el('div', { class: 'tool-side' }, count, list, s.bar))); go();
      }).catch(() => root.replaceChildren(el('div', { class: 'tool-error', text: 'The directory data did not load. Reload the page to try again.' })));
    },
  };
})());
