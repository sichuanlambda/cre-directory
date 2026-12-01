(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const F = typeof module === 'object' && module.exports ? require('./format.js') : window.CREFormat;
  const SAMPLE = 'Suite,Tenant,SF,Annual Rent,Lease Start,Lease End\n100,Harbor Dental,4200,113400,2021-04-01,2028-03-31\n110,Northside Coffee,1800,57600,2023-06-01,2027-05-31\n120,Vacant,2600,,,\n200,Keller Insurance,5400,140400,2019-01-01,2026-12-31\n210,Brightline Physical Therapy,6100,164700,2022-09-01,2032-08-31\n220,Summit Title,3300,85800,2020-07-01,2027-06-30\n300,Ridge Capital,9800,274400,2024-02-01,2034-01-31\n310,Vacant,1500,,,';
  // RFC 4180 style parser. Picks tab, semicolon or comma from the first line.
  function parseCSV(text) {
    const t = String(text).replace(/^﻿/, ''), first = t.split(/\r?\n/)[0] || '', sep = first.includes('\t') ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < t.length; i++) { const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && cell === '') q = true; else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c; }
    if (cell !== '' || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
    return rows.map(r => r.map(x => x.trim())).filter(r => r.some(Boolean));
  }
  const money = s => { const t = String(s == null ? '' : s).trim(); if (!t) return null; const neg = /^\(.*\)$/.test(t), n = parseFloat(t.replace(/[^0-9.-]/g, '')); return isFinite(n) ? (neg ? -Math.abs(n) : n) : null; };
  const pad = n => String(n).padStart(2, '0'), MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // US month/day order. Returns ISO, or null when the text is not a real date.
  function date(s) {
    const t = String(s == null ? '' : s).trim(); if (!t) return null; let m, iso = null;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t))) iso = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t))) iso = `${m[3].length === 2 ? (+m[3] > 69 ? '19' : '20') + m[3] : m[3]}-${pad(m[1])}-${pad(m[2])}`;
    else if ((m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(t)) && MON.includes(m[1].toLowerCase())) iso = `${m[3]}-${pad(MON.indexOf(m[1].toLowerCase()) + 1)}-${pad(m[2])}`;
    else if ((m = /^(\d{1,2})[ -]([a-z]{3})[a-z]*[ -](\d{2,4})$/i.exec(t)) && MON.includes(m[2].toLowerCase())) iso = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${pad(MON.indexOf(m[2].toLowerCase()) + 1)}-${pad(m[1])}`;
    return iso && F.isoToUTC(iso) ? iso : null;
  }
  const GUESS = { tenant: /tenant|lessee|occupant|resident|^name$/i, unit: /suite|unit|space|bay|^apt/i, sf: /sq\.? ?f|square|^sf$|\bsf\b|rsf|area|gla/i, rent: /rent|base|charge/i, start: /start|commence|from|move.?in|begin/i, end: /end|expir|^to$|move.?out|termin/i };
  function guess(head) { const m = {}; for (const k of ['sf', 'start', 'end', 'tenant', 'unit', 'rent']) { const c = head.map((h, i) => [h, i]).filter(([h, i]) => GUESS[k].test(h) && !Object.values(m).includes(i)); const pick = k === 'rent' ? (c.find(([h]) => /annual|year/i.test(h)) || c.find(([h]) => /month/i.test(h)) || c.find(([h]) => !/psf|per|\/ ?sf|start|date|free/i.test(h)) || c[0]) : c[0]; m[k] = pick ? pick[1] : -1; } return m; }
  const guessPeriod = h => /psf|per s|\/ ?sf/i.test(h || '') ? 'psf' : /month|mo\b/i.test(h || '') ? 'month' : 'year';
  function analyze(rows, map, period, asof) {
    const get = (r, k) => map[k] >= 0 ? r[map[k]] : '', out = [], flags = [];
    rows.forEach((r, i) => {
      const tenant = (get(r, 'tenant') || '').trim(), unit = (get(r, 'unit') || '').trim(), sf = money(get(r, 'sf')), raw = money(get(r, 'rent'));
      if (/^(grand |sub)?totals?\b/i.test(tenant) || /^(grand |sub)?totals?\b/i.test(unit)) return;
      const rent = raw == null ? null : period === 'month' ? raw * 12 : period === 'psf' ? (sf ? raw * sf : null) : raw;
      const s = date(get(r, 'start')), e = date(get(r, 'end')), vacant = /^(vacant|available|empty)?$/i.test(tenant) || (/vacant/i.test(tenant));
      out.push({ line: i + 2, tenant: tenant || 'Vacant', unit, sf: sf || 0, rent: rent || 0, start: s, end: e, vacant, rawEnd: get(r, 'end'), rawSf: sf, rawRent: rent });
    });
    const occ = out.filter(x => !x.vacant), tot = out.reduce((a, x) => a + x.sf, 0), osf = occ.reduce((a, x) => a + x.sf, 0), rent = occ.reduce((a, x) => a + x.rent, 0);
    const live = occ.filter(x => x.end && x.end >= asof), yrs = x => F.daysBetween(asof, x.end) / 365.25;
    const lsf = live.reduce((a, x) => a + x.sf, 0), lr = live.reduce((a, x) => a + x.rent, 0);
    const waltSf = lsf ? live.reduce((a, x) => a + yrs(x) * x.sf, 0) / lsf : null, waltRent = lr ? live.reduce((a, x) => a + yrs(x) * x.rent, 0) / lr : null;
    const name = x => `${x.tenant}${x.unit ? ` (${x.unit})` : ''}`;
    const list = (a, n = 6) => a.slice(0, n).map(name).join(', ') + (a.length > n ? ` and ${a.length - n} more` : '');
    const f = (arr, text, kind = 'warn') => { if (arr.length) flags.push({ kind, text: `${text}: ${list(arr)}.` }); };
    f(occ.filter(x => x.end && x.end < asof), 'Lease end date has passed, so check for holdover or month to month');
    f(occ.filter(x => !x.end && x.rawEnd), 'Lease end is not a date we can read'); f(occ.filter(x => !x.end && !x.rawEnd), 'No lease end date');
    f(occ.filter(x => x.rawRent == null), 'No rent'); f(occ.filter(x => x.rawRent === 0), 'Rent is zero', 'info'); f(occ.filter(x => !x.rawSf && map.sf >= 0), 'No square feet');
    f(occ.filter(x => x.start && x.end && x.start > x.end), 'Start date is after end date'); f(out.filter(x => x.vacant && x.rent > 0), 'Marked vacant but has rent');
    const seen = new Map(), dup = []; out.forEach(x => { if (!x.unit) return; const k = x.unit.toLowerCase(); if (seen.has(k)) dup.push(x); else seen.set(k, 1); }); f(dup, 'Suite appears more than once', 'info');
    const psf = occ.filter(x => x.sf && x.rent).map(x => x.rent / x.sf).sort((a, b) => a - b), med = psf.length ? psf[Math.floor(psf.length / 2)] : 0;
    if (psf.length > 3) f(occ.filter(x => x.sf && x.rent && (x.rent / x.sf > med * 2.5 || x.rent / x.sf < med / 2.5)), `Rent per square foot is far from the middle ($${med.toFixed(2)})`, 'info');
    const by = {}; live.forEach(x => { const y = x.end.slice(0, 4); by[y] = by[y] || { sf: 0, rent: 0, n: 0 }; by[y].sf += x.sf; by[y].rent += x.rent; by[y].n++; });
    const groups = new Map(); occ.forEach(x => { const k = x.tenant.toLowerCase(); const g = groups.get(k) || { tenant: x.tenant, sf: 0, rent: 0, end: '' }; g.sf += x.sf; g.rent += x.rent; if (x.end && x.end > g.end) g.end = x.end; groups.set(k, g); });
    const top = [...groups.values()].sort((a, b) => b.rent - a.rent);
    return { out, tot, osf, rent, waltSf, waltRent, by, top, flags, occ, live, lr, next24: live.filter(x => x.end < F.addMonths(asof, 24)).reduce((a, x) => a + x.rent, 0) };
  }
  const report = (a) => {
    const top5 = a.top.slice(0, 5).reduce((s, x) => s + x.rent, 0);
    return {
      headline: { label: 'Annual base rent', value: a.rent, fmt: 'usd', note: a.osf ? `$${(a.rent / a.osf).toFixed(2)} per occupied square foot, ${a.occ.length} leased lines.` : `${a.occ.length} leased lines.` },
      stats: [a.tot ? { label: 'Occupied', value: a.osf / a.tot * 100, fmt: 'pct1', note: `${Math.round(a.osf).toLocaleString('en-US')} of ${Math.round(a.tot).toLocaleString('en-US')} SF` } : { label: 'Leased lines', value: a.occ.length / (a.out.length || 1) * 100, fmt: 'pct1' }, { label: 'WALT by rent', value: a.waltRent == null ? 'n/a' : a.waltRent.toFixed(2) + ' years' }, { label: 'WALT by area', value: a.waltSf == null ? 'n/a' : a.waltSf.toFixed(2) + ' years' }, { label: 'Rent expiring in 24 months', value: a.rent ? a.next24 / a.rent * 100 : 0, fmt: 'pct1' }, { label: 'Largest tenant', value: a.rent && a.top[0] ? a.top[0].rent / a.rent * 100 : 0, fmt: 'pct1', note: a.top[0] ? a.top[0].tenant : '' }, { label: 'Top five tenants', value: a.rent ? top5 / a.rent * 100 : 0, fmt: 'pct1' }],
      flags: a.flags,
      tables: [
        { title: 'Expirations by year', columns: ['Year', { label: 'Leases', fmt: 'num' }, { label: 'SF', fmt: 'num' }, { label: 'Annual rent', fmt: 'usd' }, { label: 'Share of rent', fmt: 'pct1' }], rows: Object.keys(a.by).sort().map(y => [y, a.by[y].n, Math.round(a.by[y].sf), a.by[y].rent, a.rent ? a.by[y].rent / a.rent * 100 : 0]) },
        { title: 'Largest tenants', columns: ['Tenant', { label: 'SF', fmt: 'num' }, { label: 'Annual rent', fmt: 'usd' }, { label: 'Share of rent', fmt: 'pct1' }, { label: 'Last expiration', fmt: 'date' }], rows: a.top.slice(0, 10).map(t => [t.tenant, Math.round(t.sf), t.rent, a.rent ? t.rent / a.rent * 100 : 0, { value: t.end, fmt: 'date' }]) }],
      notes: ['WALT is the weighted average remaining lease term. Leases with a past or missing end date are left out of it and listed above. Renewal options and termination rights are not considered.'],
    };
  };
  return {
    slug: 'rent-roll-analyzer', title: 'Rent roll analyzer', parseCSV, date, guess, guessPeriod, analyze, report, SAMPLE,
    mount(root, kit) {
      const { el } = kit; let rows = [], head = [], map = {}, period = 'year', last = null, used = false;
      const now = new Date(), asof = el('input', { id: 'rr-asof', type: 'date', value: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, oninput: () => run() });
      const box = el('textarea', { id: 'rr-text', rows: 8, spellcheck: 'false', placeholder: 'Paste rows from Excel, with the header row first' });
      const file = el('input', { id: 'rr-file', type: 'file', accept: '.csv,.tsv,.txt,text/csv', onchange: () => { const f = file.files[0]; if (!f) return; if (f.size > 3e6) { out.replaceChildren(el('div', { class: 'tool-error', text: 'That file is over 3 MB. Export only the rent roll columns.' })); return; } const r = new FileReader(); r.onload = () => { box.value = String(r.result); load(); }; r.readAsText(f); } });
      const maps = el('div', { class: 'rr-maps' }), out = el('div', { 'aria-live': 'polite' });
      function load() {
        const p = parseCSV(box.value); if (p.length < 2) { maps.replaceChildren(); last = null; return out.replaceChildren(el('div', { class: 'tool-error', text: 'Paste a header row and at least one line.' })); }
        // Skip title lines above the header: use the first row where at least three columns are recognized.
        let h = p.findIndex((r, i) => i < 15 && Object.values(guess(r)).filter(x => x >= 0).length >= 3); if (h < 0) h = 0;
        head = p[h]; rows = p.slice(h + 1); map = guess(head); period = guessPeriod(head[map.rent]);
        if (!used) { used = true; kit.track('Tool used', { tool: 'rent-roll-analyzer' }); }
        const opt = (k, label) => { const s = el('select', { id: 'rr-' + k, onchange: () => { map[k] = +s.value; if (k === 'rent') { period = guessPeriod(head[map.rent]); per.value = period; } run(); } }, el('option', { value: -1, text: 'Not in my file' }), head.map((c, i) => el('option', { value: i, text: c || `Column ${i + 1}` }))); s.value = String(map[k]); return el('div', { class: 'tool-field' }, el('label', { for: 'rr-' + k, text: label }), el('span', { class: 'tool-input' }, s)); };
        const per = el('select', { id: 'rr-per', onchange: () => { period = per.value; run(); } }, [['year', 'Per year'], ['month', 'Per month'], ['psf', 'Per SF per year']].map(o => el('option', { value: o[0], text: o[1] }))); per.value = period;
        maps.replaceChildren(opt('tenant', 'Tenant'), opt('unit', 'Suite or unit'), opt('sf', 'Square feet'), opt('rent', 'Rent'), el('div', { class: 'tool-field' }, el('label', { for: 'rr-per', text: 'Rent is' }), el('span', { class: 'tool-input' }, per)), opt('start', 'Lease start'), opt('end', 'Lease end'));
        run();
      }
      function run() { if (!rows.length || !F.isoToUTC(asof.value)) return; if (map.rent < 0 && map.sf < 0) { last = null; return out.replaceChildren(el('div', { class: 'tool-error', text: 'Choose which columns hold rent or square feet.' })); } last = report(analyze(rows, map, period, asof.value)); out.replaceChildren(kit.results(last)); }
      const s = kit.saveBar(() => last ? { tool: 'rent-roll-analyzer', title: 'Rent roll analyzer', url: location.pathname, summary: [last.headline].concat(last.stats).slice(0, 4).map(x => ({ label: x.label, value: F.fmt(x.value, x.fmt) })) } : null, [
        { label: 'Download summary CSV', run: say => { if (!last) return say('Load a rent roll first.'); kit.download('rent-roll-summary.csv', 'text/csv;charset=utf-8', '﻿' + kit.csv([[last.headline.label, F.fmt(last.headline.value, 'usd')], ...last.stats.map(x => [x.label, F.fmt(x.value, x.fmt)]), [], ...last.flags.map(x => ['Check', x.text]), ...last.tables.flatMap(t => [[], [t.title], t.columns.map(c => c.label || c), ...t.rows.map(r => r.map((v, i) => v && typeof v === 'object' ? F.fmt(v.value, v.fmt) : F.fmt(v, typeof v === 'string' ? 'text' : (t.columns[i] || {}).fmt)))])])); say('Downloaded.'); } },
        { label: 'Print', run: () => window.print() }, { label: 'Clear', run: () => { box.value = ''; file.value = ''; rows = []; last = null; maps.replaceChildren(); out.replaceChildren(); } }]);
      root.replaceChildren(el('p', { class: 'tool-flag info', text: 'Your rent roll stays in this browser. Nothing is uploaded, and Save keeps only the summary.' }),
        el('div', { class: 'rr-input' }, el('label', { for: 'rr-text', text: 'Rent roll' }), box, el('p', { class: 'tool-actions' }, el('button', { type: 'button', class: 'cta-btn cta-btn-sm', onclick: load }, 'Analyze'), el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: () => { box.value = SAMPLE; load(); } }, 'Try a sample'), el('label', { class: 'rr-filelabel', for: 'rr-file' }, 'or open a CSV file '), file), el('div', { class: 'tool-field' }, el('label', { for: 'rr-asof', text: 'As of' }), el('span', { class: 'tool-input' }, asof))), maps, out, s.bar);
    },
  };
})());
