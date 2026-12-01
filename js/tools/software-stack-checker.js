(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
  // Compares the chosen rows of data/tool-index.json. Pure, so it can be tested.
  function check(sel, owners) {
    const links = [], overlaps = [], families = [];
    for (let i = 0; i < sel.length; i++) for (let j = i + 1; j < sel.length; j++) {
      const a = sel[i], b = sel[j], hit = (x, y) => x.ints.some(n => norm(n) === norm(y.title) || y.aka.some(k => norm(k) === norm(n)));
      const ab = hit(a, b), ba = hit(b, a);
      if (ab || ba) links.push({ a, b, by: ab && ba ? 'both listings' : ab ? a.title : b.title });
      if (a.cat && a.cat === b.cat) overlaps.push({ a, b });
    }
    for (const o of owners || []) { const mine = sel.filter(p => o.products.includes(p.slug)); if (mine.length > 1) families.push({ owner: o.owner, mine }); }
    const alone = sel.filter(p => !links.some(l => l.a === p || l.b === p));
    return { links, overlaps, families, alone, sameOwner: (a, b) => families.find(f => f.mine.includes(a) && f.mine.includes(b)) };
  }
  return {
    slug: 'software-stack-checker', title: 'CRE software stack checker', check,
    mount(root, kit) {
      const { el } = kit, W = window.CREWorkspace;
      root.replaceChildren(el('p', { class: 'tool-note', text: 'Loading the directory...' }));
      const get = (u, d) => fetch(u).then(r => r.ok ? r.json() : d).catch(() => d);
      Promise.all([fetch('/data/tool-index.json').then(r => r.json()), get('/data/ownership.json', { owners: [] })]).then(([idx, own]) => {
        const by = new Map(idx.tools.map(t => [t.slug, t]));
        const hash = (new URLSearchParams(location.hash.slice(1)).get('t') || '').split(',').filter(s => by.has(s));
        let sel = hash.length ? hash : W ? Object.entries(W.get().tools).filter(([s, t]) => t.status === 'using' && by.has(s)).map(([s]) => s) : [];
        const price = {}; if (W) for (const [s, t] of Object.entries(W.get().tools)) if (t.price != null) price[s] = t.price;
        let used = false;
        const list = el('datalist', { id: 'stack-names' }, idx.tools.map(t => el('option', { value: t.title })));
        const input = el('input', { id: 'stack-add', type: 'text', list: 'stack-names', placeholder: 'Start typing a product name', autocomplete: 'off' });
        const msg = el('p', { class: 'tool-note', role: 'status' }), chips = el('div', { class: 'stack-chips' }), out = el('div', { 'aria-live': 'polite' });
        function add() {
          const n = norm(input.value); if (!n) return;
          const t = idx.tools.find(x => norm(x.title) === n) || idx.tools.find(x => x.aka.some(k => norm(k) === n)) || idx.tools.find(x => norm(x.title).startsWith(n));
          if (!t) { msg.textContent = `"${input.value}" is not in the directory.`; return; }
          msg.textContent = ''; input.value = ''; if (!sel.includes(t.slug) && sel.length < 25) sel.push(t.slug);
          if (!used) { used = true; kit.track('Tool used', { tool: 'software-stack-checker' }); } paint();
        }
        function paint() {
          history.replaceState(null, '', location.pathname + (sel.length ? '#t=' + sel.join(',') : ''));
          const tools = sel.map(s => by.get(s)), r = check(tools, own.owners), sum = sel.reduce((a, s) => a + (price[s] || 0), 0);
          chips.replaceChildren(...tools.map(t => el('div', { class: 'stack-chip' }, el('a', { href: `/products/${t.slug}/`, text: t.title }), el('span', { class: 'muted', text: t.price || 'Quote on request' }),
            el('label', {}, 'You pay / month ', el('input', { type: 'text', inputmode: 'decimal', value: price[t.slug] ?? '', 'aria-label': `What you pay for ${t.title} each month`, onchange: e => { const v = parseFloat(e.target.value.replace(/[$,]/g, '')); if (isFinite(v) && v >= 0) price[t.slug] = v; else delete price[t.slug]; paint(); } })),
            el('button', { type: 'button', class: 'link-btn', 'aria-label': `Remove ${t.title}`, onclick: () => { sel = sel.filter(s => s !== t.slug); paint(); } }, 'Remove'))));
          if (tools.length < 2) return out.replaceChildren(el('p', { class: 'tool-note', text: 'Add at least two products to see overlaps, connections and shared owners.' }));
          out.replaceChildren(kit.results({
            headline: { label: 'Your stack', value: `${tools.length} tools, ${r.overlaps.length} possible overlap${r.overlaps.length === 1 ? '' : 's'}, ${r.links.length} listed connection${r.links.length === 1 ? '' : 's'}`, note: sum ? `You entered $${Math.round(sum).toLocaleString('en-US')} a month, $${Math.round(sum * 12).toLocaleString('en-US')} a year.` : 'Enter what you pay to total the cost.' },
            tables: [r.overlaps.length && { title: 'Same main category', columns: ['Tools', 'Category', 'What to check'], rows: r.overlaps.map(o => [`${o.a.title} and ${o.b.title}`, o.a.catName, r.sameOwner(o.a, o.b) ? 'Same owner. Ask if one license covers both.' : 'Who uses which, and for what job?']) },
              r.links.length && { title: 'Listed connections', columns: ['Tools', 'Where it is listed'], rows: r.links.map(l => [`${l.a.title} and ${l.b.title}`, l.by]), note: 'From the integrations vendors name. Depth varies, so confirm which records sync and which way.' },
              r.families.length && { title: 'Same owner', columns: ['Owner', 'Your tools'], rows: r.families.map(f => [f.owner, f.mine.map(m => m.title).join(', ')]), note: 'Negotiate these together, and ask whether the products are being merged.' },
              r.alone.length && { title: 'No listed connection to the rest of your stack', columns: ['Tool', 'Category'], rows: r.alone.map(t => [{ value: t.title, href: `/products/${t.slug}/` }, t.catName]), note: 'No listing names the connection. One may still exist, through an export, an API or Zapier.' }].filter(Boolean),
          }));
        }
        const s = kit.saveBar(() => sel.length ? { tool: 'software-stack-checker', title: 'Software stack', url: location.pathname + location.hash, summary: sel.slice(0, 4).map((x, i) => ({ label: `Tool ${i + 1}`, value: by.get(x).title })) } : null, [
          W && { label: 'Mark all as in use', run: say => { sel.forEach(x => W.saveTool(x, by.get(x).title, { status: 'using', ...(price[x] != null ? { price: price[x] } : {}) })); say('Added to your workspace.'); } },
          { label: 'Copy link', run: say => { (navigator.clipboard ? navigator.clipboard.writeText(location.href) : Promise.reject()).then(() => say('Link copied. Prices you typed are not in it.')).catch(() => prompt('Copy this link', location.href)); } },
          { label: 'Print', run: () => window.print() }].filter(Boolean));
        root.replaceChildren(el('form', { class: 'stack-form', onsubmit: e => { e.preventDefault(); add(); } }, el('label', { for: 'stack-add', text: 'Add the software you use' }), el('span', { class: 'row' }, input, el('button', { type: 'submit', class: 'cta-btn cta-btn-sm' }, 'Add')), list, msg), chips, out, s.bar); paint();
      }).catch(() => root.replaceChildren(el('div', { class: 'tool-error', text: 'The directory data did not load. Reload the page to try again.' })));
    },
  };
})());
