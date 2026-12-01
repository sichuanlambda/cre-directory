(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const CRIT = [['Covers our must-haves', 5], ['Ease of use for daily users', 4], ['Total cost over three years', 4], ['Integrations we need', 4], ['Data import and export', 3], ['Reporting', 3], ['Security and access control', 3], ['Support and training', 3], ['Vendor stability and roadmap', 2], ['Contract terms', 2]];
  const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
  // Weighted average of the criteria a vendor has been scored on, out of 100. Unscored cells do not count as zero.
  function total(scores, weights) { let a = 0, b = 0, n = 0; scores.forEach((s, i) => { if (s === '' || s == null) return; n++; a += num(s) * num(weights[i]); b += 5 * num(weights[i]); }); return b ? { pct: a / b * 100, scored: n } : { pct: null, scored: n }; }
  function rank(d) { return d.vendors.map((v, j) => ({ v, j, ...total(d.criteria.map((c, i) => (d.scores[i] || [])[j]), d.criteria.map(c => c.w)), flat: total(d.criteria.map((c, i) => (d.scores[i] || [])[j]), d.criteria.map(() => 1)).pct })).filter(x => x.v); }
  return {
    slug: 'vendor-scorecard', title: 'Software vendor scorecard', total, rank,
    mount(root, kit) {
      const { el } = kit, W = window.CREWorkspace, KEY = 'cre-scorecard-draft';
      const saved = W ? Object.values(W.get().tools).filter(t => t.status !== 'ruled-out').map(t => t.title).slice(0, 4) : [];
      const fresh = () => ({ vendors: [...saved, '', '', ''].slice(0, Math.max(3, saved.length)), criteria: CRIT.map(([n, w]) => ({ n, w })), scores: CRIT.map(() => []) });
      let d = null; try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
      if (!d || !Array.isArray(d.vendors) || !Array.isArray(d.criteria) || !Array.isArray(d.scores) || d.criteria.some(c => !c || typeof c.n !== 'string')) d = fresh();
      const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* drafts are a convenience */ } };
      const grid = el('div', { class: 'score-wrap' }), out = el('div', { 'aria-live': 'polite' });
      let used = false;
      const touch = () => { if (!used) { used = true; kit.track('Tool used', { tool: 'vendor-scorecard' }); } keep(); res(); };
      function res() {
        const r = rank(d).filter(x => x.pct != null).sort((a, b) => b.pct - a.pct);
        if (!r.length) return out.replaceChildren(el('p', { class: 'tool-note', text: 'Name your vendors and score each one from 0 to 5. Blank cells are left out, not counted as zero.' }));
        const flat = r.slice().sort((a, b) => b.flat - a.flat)[0], gap = r.length > 1 ? r[0].pct - r[1].pct : null, part = r.filter(x => x.scored < d.criteria.length);
        out.replaceChildren(kit.results({ headline: { label: 'Highest weighted score', value: `${r[0].v}, ${r[0].pct.toFixed(0)} of 100`, note: gap == null ? '' : gap < 3 ? `Only ${gap.toFixed(1)} points ahead of ${r[1].v}. Treat it as a tie and let references decide.` : `${gap.toFixed(1)} points ahead of ${r[1].v}.` },
          flags: [flat.v !== r[0].v && { kind: 'warn', text: `With every weight equal, ${flat.v} would win. The result depends on your weights.` }, part.length && { kind: 'info', text: `Not fully scored: ${part.map(x => `${x.v} (${x.scored} of ${d.criteria.length})`).join(', ')}.` }].filter(Boolean) }),
          el('div', { class: 'score-bars' }, r.map(x => el('div', { class: 'score-bar' }, el('span', { class: 'name', text: x.v }), el('span', { class: 'track' }, (() => { const b = el('span', { class: 'fill' }); b.style.width = x.pct.toFixed(1) + '%'; return b; })()), el('span', { class: 'val', text: x.pct.toFixed(0) })))));
      }
      function paint() {
        const head = el('tr', {}, el('th', { scope: 'col', text: 'Criteria' }), el('th', { scope: 'col', text: 'Weight' }), d.vendors.map((v, j) => el('th', { scope: 'col' }, el('input', { type: 'text', value: v, placeholder: `Vendor ${j + 1}`, 'aria-label': `Vendor ${j + 1} name`, maxlength: 40, oninput: e => { d.vendors[j] = e.target.value.trim(); touch(); } }))));
        const rows = d.criteria.map((c, i) => el('tr', {}, el('th', { scope: 'row' }, el('input', { type: 'text', value: c.n, 'aria-label': 'Criterion', maxlength: 80, oninput: e => { c.n = e.target.value; touch(); } })),
          el('td', {}, el('select', { 'aria-label': `Weight for ${c.n}`, onchange: e => { c.w = +e.target.value; touch(); } }, [0, 1, 2, 3, 4, 5].map(n => el('option', { value: n, selected: n === c.w, text: String(n) })))),
          d.vendors.map((v, j) => el('td', {}, el('select', { 'aria-label': `${d.vendors[j] || 'Vendor ' + (j + 1)}: ${c.n}`, onchange: e => { d.scores[i] = d.scores[i] || []; d.scores[i][j] = e.target.value === '' ? null : +e.target.value; touch(); } }, [['', '-']].concat([0, 1, 2, 3, 4, 5].map(n => [n, String(n)])).map(o => el('option', { value: o[0], selected: String((d.scores[i] || [])[j] ?? '') === String(o[0]), text: o[1] })))))));
        grid.replaceChildren(el('div', { class: 'spec-table-wrap' }, el('table', { class: 'spec-table score-table' }, el('thead', {}, head), el('tbody', {}, rows))),
          el('p', { class: 'tool-actions' }, el('button', { type: 'button', class: 'link-btn', onclick: () => { if (d.criteria.length < 20) { d.criteria.push({ n: 'New criterion', w: 3 }); d.scores.push([]); keep(); paint(); } } }, 'Add a criterion'), el('button', { type: 'button', class: 'link-btn', onclick: () => { if (d.vendors.length < 6) { d.vendors.push(''); keep(); paint(); } } }, 'Add a vendor'),
            el('button', { type: 'button', class: 'link-btn', onclick: () => { if (d.criteria.length > 1) { d.criteria.pop(); d.scores.pop(); keep(); paint(); } } }, 'Remove the last criterion'), el('button', { type: 'button', class: 'link-btn', onclick: () => { if (d.vendors.length > 2) { d.vendors.pop(); d.scores.forEach(s => s.splice(d.vendors.length)); keep(); paint(); } } }, 'Remove the last vendor')));
        res();
      }
      const s = kit.saveBar(() => { const r = rank(d).filter(x => x.pct != null).sort((a, b) => b.pct - a.pct); return r.length ? { tool: 'vendor-scorecard', title: 'Vendor scorecard', url: location.pathname, summary: r.slice(0, 4).map(x => ({ label: x.v, value: x.pct.toFixed(0) + ' of 100' })) } : null; }, [
        { label: 'Download CSV', run: say => { kit.download('vendor-scorecard.csv', 'text/csv;charset=utf-8', '﻿' + kit.csv([['Criteria', 'Weight'].concat(d.vendors.map((v, j) => v || `Vendor ${j + 1}`))].concat(d.criteria.map((c, i) => [c.n, c.w].concat(d.vendors.map((v, j) => (d.scores[i] || [])[j] ?? '')))).concat([['Weighted score of 100', ''].concat(d.vendors.map((v, j) => { const t = total(d.criteria.map((c, i) => (d.scores[i] || [])[j]), d.criteria.map(c => c.w)); return t.pct == null ? '' : t.pct.toFixed(1); }))]))); say('Downloaded.'); } },
        { label: 'Print', run: () => window.print() }, { label: 'Start over', run: () => { if (confirm('Clear all scores?')) { d = fresh(); keep(); paint(); } } }]);
      root.replaceChildren(out, grid, s.bar); paint();
    },
  };
})());
