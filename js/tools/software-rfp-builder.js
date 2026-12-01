(function (T) { if (typeof module === 'object' && module.exports) module.exports = T; else window.CRETool = T; })((function () {
  const B = typeof module === 'object' && module.exports ? require('./rfp-questions.js') : window.CRERFP;
  const build = cat => { const c = B.byCategory[cat]; return (c ? [{ name: c.name, q: c.q }] : []).concat(B.core).map(s => ({ name: s.name, q: s.q.map(t => ({ t, on: true, must: false })) })); };
  return {
    slug: 'software-rfp-builder', title: 'Software RFP and demo question builder', build,
    mount(root, kit) {
      const { el } = kit, W = window.CREWorkspace, hash = new URLSearchParams(location.hash.slice(1)), KEY = 'cre-rfp-draft';
      let d = null; try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { d = null; }
      const fresh = cat => ({ cat, project: '', due: '', vendors: [], sections: build(cat) });
      const ok = x => x && typeof x === 'object' && Array.isArray(x.sections) && Array.isArray(x.vendors) && x.sections.every(s => s && typeof s.name === 'string' && Array.isArray(s.q));
      if (!ok(d) || (hash.get('cat') && hash.get('cat') !== d.cat)) d = fresh(hash.get('cat') || 'property-management');
      const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* drafts are a convenience */ } };
      const body = el('div', {}), count = el('p', { class: 'tool-note', role: 'status' });
      const picked = () => d.sections.flatMap(s => s.q.filter(x => x.on).map(x => ({ section: s.name, ...x })));
      const title = () => d.project || `${(B.byCategory[d.cat] || { name: 'Software' }).name} software request`;
      const asText = () => [title(), d.due ? `Answers due: ${kit.F.fmt(d.due, 'date')}` : '', '', 'Answer each question in writing. Mark anything that is not available today.', ...d.sections.filter(s => s.q.some(x => x.on)).flatMap(s => ['', s.name.toUpperCase(), ...s.q.filter(x => x.on).map((x, i) => `${i + 1}. ${x.must ? '[Must have] ' : ''}${x.t}`)])].join('\n');
      const asRows = () => [['Section', 'Question', 'Must have'].concat(d.vendors.length ? d.vendors : ['Vendor 1', 'Vendor 2', 'Vendor 3'])].concat(picked().map(x => [x.section, x.t, x.must ? 'Yes' : '']));
      const note = () => { const n = picked(); count.textContent = `${n.length} questions, ${n.filter(x => x.must).length} must-haves.`; };
      function paint() {
        body.replaceChildren(...d.sections.map((s, si) => el('section', { class: 'rfp-section' }, el('h3', { text: s.name }), s.q.map((x, i) => el('div', { class: 'rfp-q' + (x.on ? '' : ' off') },
          el('input', { type: 'checkbox', checked: x.on, 'aria-label': 'Include this question', onchange: e => { x.on = e.target.checked; keep(); paint(); } }),
          el('textarea', { rows: x.t.length > 85 ? 2 : 1, 'aria-label': 'Question', value: x.t, oninput: e => { x.t = e.target.value.slice(0, 600); keep(); } }),
          el('label', { class: 'rfp-must' }, el('input', { type: 'checkbox', checked: x.must, onchange: e => { x.must = e.target.checked; keep(); note(); } }), ' Must have'))),
          el('button', { type: 'button', class: 'link-btn', onclick: () => { d.sections[si].q.push({ t: '', on: true, must: false }); keep(); paint(); const a = body.querySelectorAll('.rfp-section')[si].querySelectorAll('textarea'); a[a.length - 1].focus(); } }, 'Add a question'))));
        note();
      }
      const vend = el('input', { id: 'rfp-v', type: 'text', value: d.vendors.join(', '), placeholder: 'Yardi, MRI, AppFolio', maxlength: 300, oninput: () => { d.vendors = vend.value.split(',').map(x => x.trim()).filter(Boolean).slice(0, 8); keep(); } });
      const savedNames = W ? Object.values(W.get().tools).filter(t => t.status === 'considering').map(t => t.title).slice(0, 8) : [];
      const cat = el('select', { id: 'rfp-c', onchange: () => { if (picked().some(x => x.must) && !confirm('Start over with questions for this category?')) { cat.value = d.cat; return; } d = { ...fresh(cat.value), project: d.project, due: d.due, vendors: d.vendors }; keep(); paint(); kit.track('Tool used', { tool: 'software-rfp-builder' }); } }, Object.entries(B.byCategory).map(([k, v]) => el('option', { value: k, text: v.name })));
      cat.value = B.byCategory[d.cat] ? d.cat : 'property-management';
      const f = (id, label, input, help) => el('div', { class: 'tool-field' }, el('label', { for: id, text: label }), el('span', { class: 'tool-input' }, input), help && el('small', {}, help));
      const form = el('form', { class: 'tool-form', onsubmit: e => e.preventDefault() }, f('rfp-c', 'What are you buying?', cat),
        f('rfp-p', 'Project name', el('input', { id: 'rfp-p', type: 'text', value: d.project, maxlength: 100, placeholder: 'Optional', oninput: e => { d.project = e.target.value; keep(); } })),
        f('rfp-d', 'Answers due', el('input', { id: 'rfp-d', type: 'date', value: d.due, oninput: e => { d.due = e.target.value; keep(); } })),
        f('rfp-v', 'Vendors', vend, savedNames.length ? el('button', { type: 'button', class: 'link-btn', onclick: () => { vend.value = savedNames.join(', '); vend.dispatchEvent(new Event('input')); } }, `Use my ${savedNames.length} saved tools`) : 'Separate names with commas.'), count);
      const s = kit.saveBar(() => ({ tool: 'software-rfp-builder', title: 'RFP and demo questions', url: location.pathname + '#cat=' + d.cat, summary: [{ label: 'Project', value: title() }, { label: 'Questions', value: String(picked().length) }, { label: 'Must-haves', value: String(picked().filter(x => x.must).length) }] }), [
        { label: 'Download CSV', run: say => { kit.download('software-rfp.csv', 'text/csv;charset=utf-8', '﻿' + kit.csv(asRows())); kit.track('Tool export', { tool: 'software-rfp-builder' }); say('One column per vendor for their answers.'); } },
        { label: 'Copy as text', run: say => { (navigator.clipboard ? navigator.clipboard.writeText(asText()) : Promise.reject()).then(() => say('Copied. Paste it into an email or document.')).catch(() => { kit.download('software-rfp.txt', 'text/plain', asText()); }); } },
        { label: 'Print', run: () => window.print() }, { label: 'Start over', run: () => { if (confirm('Clear your edits and start over?')) { d = fresh(cat.value); vend.value = ''; keep(); paint(); } } }]);
      root.replaceChildren(el('div', { class: 'tool-grid' }, form, el('div', { class: 'tool-side' }, s.bar, body))); paint();
    },
  };
})());
