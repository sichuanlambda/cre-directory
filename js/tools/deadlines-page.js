/* Filters and calendar export for /cre-deadlines/. */
(function () {
  const K = window.CREKit, $ = id => document.getElementById(id), items = [...document.querySelectorAll('.deadline')];
  if (!K || !items.length) return;
  const d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const hash = new URLSearchParams(location.hash.slice(1));
  const pick = (id, k) => { const v = hash.get(k); if (v && [...$(id).options].some(o => o.value === v)) $(id).value = v; };
  pick('d-place', 'place'); pick('d-group', 'kind');
  const on = e => { const p = $('d-place').value, g = $('d-group').value; return (!p || e.dataset.place === p || ($('d-fed').checked && e.dataset.place === 'US')) && (!g || e.dataset.group === g); };
  function go(user) {
    let n = 0, next = 0;
    items.forEach(e => { e.hidden = !on(e); e.classList.toggle('past', e.dataset.date < today); if (!e.hidden) { n++; if (e.dataset.date >= today) next++; } });
    document.querySelectorAll('section.month').forEach(s => { s.hidden = ![...s.querySelectorAll('.deadline')].some(e => !e.hidden); });
    $('d-count').textContent = `${n} dates shown, ${next} still ahead. Each links to the official page.`;
    if (user) { const q = new URLSearchParams(); if ($('d-place').value) q.set('place', $('d-place').value); if ($('d-group').value) q.set('kind', $('d-group').value); history.replaceState(null, '', location.pathname + (q.toString() ? '#' + q : '')); }
  }
  ['d-place', 'd-group', 'd-fed'].forEach(id => $(id).addEventListener('change', () => { K.track('Tool used', { tool: 'cre-deadlines' }); go(true); }));
  $('d-ics').addEventListener('click', () => {
    const list = items.filter(e => !e.hidden && e.dataset.date >= today);
    if (!list.length) { $('d-msg').textContent = 'No future dates match.'; return; }
    K.download('cre-deadlines.ics', 'text/calendar', K.ics(list.map(e => ({ id: e.id, date: e.dataset.date, title: `${e.querySelector('h3').textContent} (${e.dataset.place})`, note: `${e.querySelector('p').textContent} Confirm at ${e.querySelector('a').href}`, alarmDays: [30, 7] }))));
    K.track('Tool export', { tool: 'cre-deadlines' }); $('d-msg').textContent = `${list.length} dates downloaded.`;
  });
  go(false);
})();
