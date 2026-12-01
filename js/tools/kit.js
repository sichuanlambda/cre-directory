/* Runs the free tools. A tool file sets window.CRETool; a declarative tool has fields + calc(), a custom one has mount(). */
(function () {
  'use strict';
  const F = window.CREFormat;
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v; else if (k === 'checked') e.checked = !!v; else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  };
  const track = (name, props) => { try { if (window.plausible) window.plausible(name, { props }); } catch (e) { /* analytics are optional */ } };
  const download = (name, type, text) => {
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  // A cell starting with = + - @ would run as a formula when the file is opened in a spreadsheet.
  const csvCell = v => { let s = v == null ? '' : String(v); if (/^[=+@\t\r]|^-(?![\d$.])/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = rows => rows.map(r => r.map(csvCell).join(',')).join('\r\n');
  const icsText = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  // events: [{ id, date: 'YYYY-MM-DD', title, note, alarmDays: [30, 7] }], all-day
  const ics = events => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CRE Software Directory//Free tools//EN', 'CALSCALE:GREGORIAN',
    ...events.flatMap(e => ['BEGIN:VEVENT', `UID:${e.id}@cresoftware.tech`, 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d{3}/g, ''), 'DTSTART;VALUE=DATE:' + e.date.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + F.addDays(e.date, 1).replace(/-/g, ''),
      'SUMMARY:' + icsText(e.title), ...(e.note ? ['DESCRIPTION:' + icsText(e.note)] : []), 'TRANSP:TRANSPARENT',
      ...(e.alarmDays || []).flatMap(d => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText(e.title), `TRIGGER:-P${d}D`, 'END:VALARM']), 'END:VEVENT']), 'END:VCALENDAR']
    .map(l => { const out = []; let s = l; while (s.length > 72) { out.push(s.slice(0, 72)); s = ' ' + s.slice(72); } out.push(s); return out.join('\r\n'); }).join('\r\n') + '\r\n';
  const parse = (f, raw) => {
    if (f.type === 'checkbox') return !!raw;
    if (f.type === 'select' || f.type === 'text' || f.type === 'date') return raw == null ? '' : String(raw);
    const v = parseFloat(String(raw == null ? '' : raw).replace(/[$,%\s]/g, ''));
    return isFinite(v) ? v : null;
  };
  const ws = () => window.CREWorkspace;

  function table(t) {
    const cols = t.columns.map(c => typeof c === 'string' ? { label: c } : c);
    return el('div', { class: 'tool-table-block' }, t.title && el('h3', { text: t.title }),
      el('div', { class: 'spec-table-wrap' }, el('table', { class: 'spec-table tool-table' },
        el('thead', {}, el('tr', {}, cols.map(c => el('th', { scope: 'col', class: c.fmt && c.fmt !== 'text' ? 'num' : null, text: c.label })))),
        el('tbody', {}, t.rows.map(r => { const cells = r.cells || r; return el('tr', { class: r.strong ? 'strong' : null }, cells.map((v, i) => {
          const c = cols[i] || {}; const obj = v && typeof v === 'object' && !v.nodeType ? v : null;
          const text = obj ? F.fmt(obj.value, obj.fmt || c.fmt) : (v && v.nodeType) ? v : F.fmt(v, typeof v === 'string' ? 'text' : c.fmt);
          return el(i === 0 ? 'th' : 'td', { scope: i === 0 ? 'row' : null, class: c.fmt && c.fmt !== 'text' ? 'num' : null }, obj && obj.href ? el('a', { href: obj.href }, text) : text);
        })); })))), t.note && el('p', { class: 'tool-note', text: t.note }));
  }
  function results(r) {
    if (r.error) return el('div', { class: 'tool-error', role: 'status', text: r.error });
    return el('div', {},
      r.headline && el('div', { class: 'tool-headline' }, el('span', { class: 'label', text: r.headline.label }), el('span', { class: 'amount', text: F.fmt(r.headline.value, r.headline.fmt) }), r.headline.note && el('span', { class: 'sub', text: r.headline.note })),
      (r.stats || []).length ? el('div', { class: 'tool-stats' }, r.stats.map(s => el('div', { class: 'tool-stat' }, el('span', { class: 'label', text: s.label }), el('span', { class: 'amount', text: F.fmt(s.value, s.fmt) }), s.note && el('span', { class: 'sub', text: s.note })))) : null,
      (r.flags || []).map(f => el('p', { class: 'tool-flag ' + (f.kind || 'info'), text: f.text })),
      (r.tables || []).map(table),
      (r.notes || []).map(t => el('p', { class: 'tool-note', text: t })));
  }
  function saveBar(getRun, extra) {
    const msg = el('span', { class: 'tool-msg', role: 'status' });
    const say = t => { msg.textContent = t; clearTimeout(say.t); say.t = setTimeout(() => { msg.textContent = ''; }, 5000); };
    const name = el('input', { type: 'text', class: 'tool-run-name', placeholder: 'Name this run', 'aria-label': 'Name this run', maxlength: 80 });
    const bar = el('div', { class: 'tool-actions' },
      ws() && el('span', { class: 'tool-save' }, name, el('button', { type: 'button', class: 'cta-btn cta-btn-sm', onclick: () => {
        const run = getRun(); if (!run) return say('Fix the inputs first.');
        const ok = ws().addRun({ ...run, name: name.value.trim() });
        say(ok ? 'Saved to your workspace on this device.' : 'This browser blocks saving.'); if (ok) { track('Save run', { tool: run.tool }); name.value = ''; }
      } }, 'Save')),
      (extra || []).map(b => el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: () => b.run(say) }, b.label)), msg);
    return { bar, say };
  }

  function mountFields(root, T) {
    const vals = {}, inputs = {}, wraps = {};
    const hash = new URLSearchParams(location.hash.slice(1));
    for (const f of T.fields) vals[f.id] = hash.has(f.id) ? parse(f, f.type === 'checkbox' ? hash.get(f.id) === '1' : hash.get(f.id)) : f.default;
    const form = el('form', { class: 'tool-form', onsubmit: e => e.preventDefault(), autocomplete: 'off' });
    const out = el('div', { class: 'tool-out', 'aria-live': 'polite' });
    let group = null, box = form, used = false, last = null;
    for (const f of T.fields) {
      if (f.group !== group) { group = f.group; box = group ? el('fieldset', { class: 'tool-group' }, el('legend', { text: group })) : form; if (group) form.append(box); }
      let input;
      const on = () => { vals[f.id] = f.type === 'checkbox' ? input.checked : parse(f, input.value); if (f.fill) for (const [k, x] of Object.entries(f.fill(vals[f.id]) || {})) { vals[k] = x; inputs[k].value = x; } if (!used) { used = true; track('Tool used', { tool: T.slug }); } update(); };
      if (f.type === 'select') { input = el('select', { id: 'f-' + f.id, onchange: on }, f.options.map(o => el('option', { value: o.value, text: o.label }))); input.value = vals[f.id]; }
      else if (f.type === 'checkbox') input = el('input', { id: 'f-' + f.id, type: 'checkbox', checked: vals[f.id], onchange: on });
      else if (f.type === 'date' || f.type === 'text') input = el('input', { id: 'f-' + f.id, type: f.type, value: vals[f.id] || '', oninput: on, maxlength: f.type === 'text' ? 120 : null });
      else input = el('input', { id: 'f-' + f.id, type: 'text', inputmode: 'decimal', value: vals[f.id] == null ? '' : vals[f.id].toLocaleString('en-US', { maximumFractionDigits: 6, useGrouping: f.type !== 'year' }), oninput: on });
      const unit = f.type === 'money' ? '$' : f.unit || (f.type === 'percent' ? '%' : '');
      inputs[f.id] = input;
      wraps[f.id] = el('div', { class: 'tool-field' + (f.type === 'checkbox' ? ' check' : '') }, el('label', { for: 'f-' + f.id, text: f.label }),
        el('span', { class: 'tool-input' + (f.type === 'money' ? ' pre' : unit ? ' post' : '') }, unit && f.type === 'money' && el('span', { class: 'unit', text: unit }), input, unit && f.type !== 'money' && el('span', { class: 'unit', text: unit })), f.help && el('small', { text: f.help }));
      box.append(wraps[f.id]);
    }
    function update() {
      for (const f of T.fields) wraps[f.id].hidden = f.show ? !f.show(vals) : false;
      let r; try { r = T.calc(vals); } catch (e) { r = { error: 'Check the inputs: ' + e.message }; }
      last = r; out.replaceChildren(results(r));
    }
    const shown = () => T.fields.filter(f => !f.show || f.show(vals));
    const link = () => { const q = new URLSearchParams(); for (const f of shown()) { const v = vals[f.id]; if (v == null || v === '' || v === f.default) continue; q.set(f.id, f.type === 'checkbox' ? (v ? '1' : '0') : v); } return location.origin + location.pathname + (q.toString() ? '#' + q : ''); };
    const flat = r => [[T.title], [], ['Input', 'Value'], ...shown().map(f => [f.label, f.type === 'select' ? (f.options.find(o => o.value === vals[f.id]) || {}).label : vals[f.id]]), [], ['Result', 'Value'],
      ...[r.headline].concat(r.stats || []).filter(Boolean).map(s => [s.label, F.fmt(s.value, s.fmt)]),
      ...(r.tables || []).flatMap(t => [[], [t.title || ''], t.columns.map(c => c.label || c), ...t.rows.map(x => (x.cells || x).map((v, i) => { const c = t.columns[i] || {}; return v && typeof v === 'object' ? F.fmt(v.value, v.fmt || c.fmt) : F.fmt(v, typeof v === 'string' ? 'text' : c.fmt); }))])];
    const s = saveBar(() => last && !last.error ? { tool: T.slug, title: T.title, url: link().replace(location.origin, ''), summary: [last.headline].concat(last.stats || []).filter(Boolean).slice(0, 4).map(x => ({ label: x.label, value: F.fmt(x.value, x.fmt) })) } : null, [
      ...(T.actions || []).map(a => ({ label: a.label, run: say => last && !last.error ? a.run(vals, last, window.CREKit, say) : say('Fix the inputs first.') })),
      { label: 'Copy link', run: say => { const u = link(); (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => say('Link copied. It opens with these inputs.')).catch(() => { prompt('Copy this link', u); }); } },
      { label: 'Download CSV', run: say => { if (last.error) return say('Fix the inputs first.'); download(T.slug + '.csv', 'text/csv;charset=utf-8', '\ufeff' + csv(flat(last))); track('Tool export', { tool: T.slug }); } },
      { label: 'Print', run: () => window.print() },
      { label: 'Reset', run: () => { history.replaceState(null, '', location.pathname); for (const f of T.fields) { vals[f.id] = f.default; if (f.type === 'checkbox') inputs[f.id].checked = f.default; else inputs[f.id].value = f.default == null ? '' : typeof f.default === 'number' ? f.default.toLocaleString('en-US', { maximumFractionDigits: 6, useGrouping: f.type !== 'year' }) : f.default; } update(); } },
    ]);
    root.replaceChildren(el('div', { class: 'tool-grid' }, form, el('div', { class: 'tool-side' }, out, s.bar)));
    update();
    window.addEventListener('hashchange', () => location.reload());
  }

  let dataPromise = null;
  // Product records for tools that search the directory. Same file the homepage uses.
  const products = () => dataPromise = dataPromise || Promise.all([fetch('/data/products.json').then(r => r.json()), fetch('/data/categories.json').then(r => r.json())]).then(([p, c]) => ({ products: p.filter(x => !['unverifiable', 'defunct'].includes(x.status) && !x.not_software), categories: c }));

  window.CREKit = { el, track, download, csv, ics, table, results, saveBar, products, F };
  document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('tool-root'), T = window.CRETool;
    if (!root || !T) return;
    try { if (T.mount) T.mount(root, window.CREKit); else mountFields(root, T); }
    catch (e) { root.prepend(el('div', { class: 'tool-error', text: 'This tool could not start: ' + e.message })); }
  });
})();
