/* /workspace/: everything saved on this device. */
document.addEventListener('DOMContentLoaded', function () {
  const K = window.CREKit, W = window.CREWorkspace, root = document.getElementById('ws-root');
  if (!root || !K || !W) return;
  const { el, F } = K, d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const money = n => '$' + Math.round(n).toLocaleString('en-US');
  const notice = t => t.renewal && F.isoToUTC(t.renewal) ? F.addDays(t.renewal, -(t.noticeDays || 0)) : '';
  const STATUS = [['considering', 'Considering'], ['using', 'Using'], ['ruled-out', 'Ruled out']];
  const num = s => { const v = parseFloat(String(s).replace(/[$,\s]/g, '')); return isFinite(v) && v >= 0 ? v : null; };
  function toolCard(slug, t) {
    const f = (id, label, input, cls) => el('div', { class: 'tool-field' + (cls ? ' ' + cls : '') }, el('label', { for: `${id}-${slug}`, text: label }), input);
    const by = notice(t), left = by ? F.daysBetween(today, by) : null;
    const set = patch => { W.updateTool(slug, patch); };
    const status = el('select', { id: `st-${slug}`, onchange: e => { set({ status: e.target.value }); paint(); } }, STATUS.map(s => el('option', { value: s[0], text: s[1], selected: s[0] === t.status })));
    return el('div', { class: 'ws-tool' }, el('div', { class: 'ws-head' }, el('a', { href: `/products/${slug}/`, text: t.title }), el('button', { type: 'button', class: 'link-btn', onclick: () => { W.removeTool(slug); paint(); }, 'aria-label': `Remove ${t.title}` }, 'Remove')),
      by ? el('p', { class: 'tool-flag ' + (left < 45 ? 'warn' : 'info'), text: left >= 0 ? `Send notice by ${F.fmt(by, 'date')}, in ${left} days.` : `The notice date was ${F.fmt(by, 'date')}. Check whether it renewed, then update the renewal date.` }) : null,
      el('div', { class: 'ws-fields' }, f('st', 'Status', status),
        f('pr', 'You pay or were quoted, per month', el('input', { id: `pr-${slug}`, type: 'text', inputmode: 'decimal', value: t.price == null ? '' : String(t.price), onchange: e => { set({ price: num(e.target.value) }); paint(); } })),
        f('rn', 'Renews on', el('input', { id: `rn-${slug}`, type: 'date', value: t.renewal || '', onchange: e => { set({ renewal: e.target.value }); paint(); } })),
        f('nd', 'Notice, in days', el('input', { id: `nd-${slug}`, type: 'text', inputmode: 'numeric', value: t.noticeDays == null ? '' : String(t.noticeDays), onchange: e => { const v = num(e.target.value); set({ noticeDays: v == null ? null : Math.min(730, Math.round(v)) }); paint(); } })),
        f('nt', 'Notes', el('textarea', { id: `nt-${slug}`, rows: 2, maxlength: 2000, value: t.note || '', onchange: e => set({ note: e.target.value }) }), 'wide')));
  }
  function paint() {
    const s = W.get(), tools = Object.entries(s.tools).sort((a, b) => STATUS.findIndex(x => x[0] === a[1].status) - STATUS.findIndex(x => x[0] === b[1].status) || a[1].title.localeCompare(b[1].title));
    const msg = el('span', { class: 'tool-msg', role: 'status' });
    const file = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: () => { const x = file.files[0]; if (!x) return; if (x.size > 4e6) { msg.textContent = 'That file is too large to be a workspace backup.'; return; } const r = new FileReader(); r.onload = () => { if (W.importJSON(String(r.result))) paint(); else msg.textContent = 'That is not a workspace backup.'; }; r.readAsText(x); } });
    const manage = el('section', { class: 'ws-section' }, el('h2', { text: 'Back up or move' }), el('p', { class: 'tool-note', text: 'Everything here is stored in this browser only. Clearing site data removes it, so download a backup if you rely on it.' }),
      el('div', { class: 'tool-actions' }, el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: () => K.download('cre-workspace.json', 'application/json', W.exportJSON()) }, 'Download backup'), el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: () => file.click() }, 'Restore a backup'), file,
        tools.length ? el('button', { type: 'button', class: 'cta-btn cta-btn-outline cta-btn-sm', onclick: () => K.download('cre-software-list.csv', 'text/csv;charset=utf-8', '﻿' + K.csv([['Tool', 'Status', 'Per month', 'Renews on', 'Notice days', 'Send notice by', 'Notes', 'Listing']].concat(tools.map(([k, t]) => [t.title, (STATUS.find(x => x[0] === t.status) || [])[1], t.price, t.renewal, t.noticeDays, notice(t), t.note, 'https://cresoftware.tech/products/' + k + '/'])))) }, 'Download list (CSV)') : null,
        tools.length || s.runs.length ? el('button', { type: 'button', class: 'link-btn', onclick: () => { if (confirm('Delete everything saved in this browser? This cannot be undone.')) { W.clear(); paint(); } } }, 'Delete everything') : null, msg));
    if (!tools.length && !s.runs.length) return root.replaceChildren(el('div', { class: 'ws-empty' }, el('p', {}, el('strong', { text: 'Nothing saved yet.' })), el('p', {}, 'Press Save on any product page, or in the ', el('a', { href: '/free-tools/cre-software-finder/' }, 'software finder'), '. Save a run in any of the ', el('a', { href: '/free-tools/' }, 'free tools'), ' to reopen it here with the same inputs.'), el('p', { class: 'tool-note', text: 'No account needed. It stays in this browser.' })), manage);
    const using = tools.filter(([, t]) => t.status === 'using'), cost = using.reduce((a, [, t]) => a + (t.price || 0), 0);
    const due = tools.filter(([, t]) => t.status === 'using' && notice(t) >= today && notice(t)).sort((a, b) => notice(a[1]).localeCompare(notice(b[1])));
    root.replaceChildren(
      el('section', { class: 'ws-section' }, el('div', { class: 'ref-facts' }, [['Considering', String(tools.filter(([, t]) => t.status === 'considering').length)], ['Using', String(using.length)], ['Monthly cost entered', cost ? money(cost) : 'None yet'], ['Next notice date', due.length ? F.fmt(notice(due[0][1]), 'date') : 'None set', due.length ? due[0][1].title : '']].map(([l, v, n]) => el('div', { class: 'tool-stat' }, el('span', { class: 'label', text: l }), el('span', { class: 'amount', text: v }), n ? el('span', { class: 'sub', text: n }) : null))),
        el('div', { class: 'tool-actions' }, due.length ? el('button', { type: 'button', class: 'cta-btn cta-btn-sm', onclick: () => K.download('software-renewals.ics', 'text/calendar', K.ics(due.map(([k, t]) => ({ id: 'renewal-' + k + '-' + t.renewal, date: notice(t), title: `Last day to give notice: ${t.title}`, note: `Renews ${t.renewal}.`, alarmDays: [60, 30, 7] })))) }, 'Add notice dates to my calendar') : null,
          el('a', { class: 'cta-btn cta-btn-outline cta-btn-sm', href: '/free-tools/software-stack-checker/' }, 'Check my stack'), el('a', { class: 'cta-btn cta-btn-outline cta-btn-sm', href: '/free-tools/vendor-scorecard/' }, 'Score my shortlist'), el('a', { class: 'cta-btn cta-btn-outline cta-btn-sm', href: '/free-tools/software-rfp-builder/' }, 'Build questions'))),
      tools.length ? el('section', { class: 'ws-section' }, el('h2', { text: 'Tools' }), tools.map(([k, t]) => toolCard(k, t))) : null,
      s.runs.length ? el('section', { class: 'ws-section' }, el('h2', { text: 'Saved runs' }), s.runs.map(r => el('div', { class: 'ws-run' }, el('div', {}, el('a', { href: r.url, text: r.name || r.title }), el('div', { class: 'sum', text: `${r.name ? r.title + '. ' : ''}${r.summary.map(x => `${x.label}: ${x.value}`).join('; ')}` })), el('div', { class: 'sum' }, r.at ? new Date(r.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' : '', el('button', { type: 'button', class: 'link-btn', onclick: () => { W.removeRun(r.id); paint(); }, 'aria-label': `Remove ${r.name || r.title}` }, 'Remove'))))) : null, manage);
  }
  paint();
  window.addEventListener('cre-workspace-synced', paint);
});
