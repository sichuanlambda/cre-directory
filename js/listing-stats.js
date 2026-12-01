/* Counts a listing page view and clicks to the vendor's site, for the vendor portal.
   No cookies, nothing stored in the browser. A view counts once someone has spent a few seconds here and
   done something, so automated visits are left out. */
(function () {
  var me = document.currentScript, to = me && me.dataset.to, slug = me && me.dataset.slug, hosts = ((me && me.dataset.hosts) || '').split(',');
  if (!to || !slug || navigator.webdriver) return;
  var from = '';
  try { from = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { /* none */ }
  function send(k) { try { navigator.sendBeacon(to, JSON.stringify({ k: k, s: slug, r: from })); } catch (e) { /* ignore */ } }
  var seen = 0, acted = false, counted = false, timer = setInterval(function () {
    if (document.visibilityState === 'visible') seen++;
    if (seen >= 4 && acted && !counted) { counted = true; clearInterval(timer); send('v'); }
  }, 1000);
  ['scroll', 'pointerdown', 'pointermove', 'keydown', 'touchstart'].forEach(function (n) { addEventListener(n, function () { acted = true; }, { passive: true, once: true }); });
  function click(e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.hostname.replace(/^www\./, '');
    if (h && hosts.indexOf(h) > -1) { if (!counted) { counted = true; clearInterval(timer); send('v'); } send('c'); }
  }
  addEventListener('click', click, true);
  addEventListener('auxclick', function (e) { if (e.button === 1) click(e); }, true);
})();
