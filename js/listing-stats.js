/* Counts page views, listing views and clicks to a vendor's site, for the vendor portal.
   No cookies, nothing stored in the browser. A view counts once someone has spent a few seconds here and
   done something, so automated visits are left out. A listing page also reports that it loaded, with a
   hint when the browser is being driven by a program, so vendors can see how many visits were automated. */
(function () {
  var me = document.currentScript, to = me && me.dataset.to, l = document.getElementById('listing');
  if (!to || window.creStats) return;
  window.creStats = 1;
  var slug = l ? l.dataset.slug : '', hosts = l ? (l.dataset.hosts || '').split(',') : [], from = '', path = '';
  try {
    if (document.referrer) {
      var u = new URL(document.referrer);
      from = u.hostname;
      if (u.origin === location.origin) path = u.pathname.replace(/index\.html$/, '');
    }
  } catch (e) { /* none */ }
  var page = location.pathname.replace(/index\.html$/, '');
  var driven = !!navigator.webdriver || !navigator.languages || !navigator.languages.length || (!outerWidth && !outerHeight);
  function send(k, x) { try { navigator.sendBeacon(to, JSON.stringify({ k: k, s: slug, p: page, r: from, f: path, a: x ? 1 : 0 })); } catch (e) { /* ignore */ } }
  if (slug) send('l', driven);
  if (driven) return;
  var seen = 0, acted = false, counted = false, timer = setInterval(function () {
    if (document.visibilityState === 'visible') seen++;
    if (seen >= 4 && acted) view();
  }, 1000);
  function view() { if (counted) return; counted = true; clearInterval(timer); send(slug ? 'v' : 'p'); }
  ['scroll', 'pointerdown', 'pointermove', 'keydown', 'touchstart'].forEach(function (n) { addEventListener(n, function () { acted = true; }, { passive: true, once: true }); });
  // Links into the vendor portal carry the page they were clicked on, so we can see what brings sign-ups.
  function mark(e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (a && to === a.origin + '/t' && !/[?&]from=/.test(a.search)) a.search += (a.search ? '&' : '?') + 'from=' + encodeURIComponent(page);
  }
  addEventListener('click', mark, true); addEventListener('auxclick', mark, true);
  // On guides, comparisons and alternatives: a click on a tool's own link, with the page it came from.
  if (!slug) {
    var out = function (e) {
      var a = e.target && e.target.closest && e.target.closest('a[data-vendor]');
      if (!a || (e.type === 'auxclick' && e.button !== 1)) return;
      view(); slug = a.dataset.vendor; send('o'); slug = '';
    };
    addEventListener('click', out, true); addEventListener('auxclick', out, true);
    return;
  }
  function click(e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || !a.hostname || hosts.indexOf(a.hostname.replace(/^www\./, '')) < 0) return;
    view(); send('c');
  }
  addEventListener('click', click, true);
  addEventListener('auxclick', function (e) { if (e.button === 1) click(e); }, true);
})();
