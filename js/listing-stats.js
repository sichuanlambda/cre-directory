/* Counts page views, listing views and clicks to a vendor's site, for the vendor portal.
   No cookies, nothing stored in the browser. A view counts once someone has spent a few seconds here and
   done something, so automated visits are left out. */
(function () {
  var me = document.currentScript, to = me && me.dataset.to, l = document.getElementById('listing');
  if (!to || navigator.webdriver || window.creStats) return;
  window.creStats = 1;
  var slug = l ? l.dataset.slug : '', hosts = l ? (l.dataset.hosts || '').split(',') : [], from = '';
  try { from = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { /* none */ }
  var page = location.pathname.replace(/index\.html$/, '');
  function send(k) { try { navigator.sendBeacon(to, JSON.stringify({ k: k, s: slug, p: page, r: from })); } catch (e) { /* ignore */ } }
  var seen = 0, acted = false, counted = false, timer = setInterval(function () {
    if (document.visibilityState === 'visible') seen++;
    if (seen >= 4 && acted) view();
  }, 1000);
  function view() { if (counted) return; counted = true; clearInterval(timer); send(slug ? 'v' : 'p'); }
  ['scroll', 'pointerdown', 'pointermove', 'keydown', 'touchstart'].forEach(function (n) { addEventListener(n, function () { acted = true; }, { passive: true, once: true }); });
  if (!slug) return;
  function click(e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || !a.hostname || hosts.indexOf(a.hostname.replace(/^www\./, '')) < 0) return;
    view(); send('c');
  }
  addEventListener('click', click, true);
  addEventListener('auxclick', function (e) { if (e.button === 1) click(e); }, true);
})();
