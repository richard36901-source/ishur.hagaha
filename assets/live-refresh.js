/* 06/12/2026 Richard: "שלידים ולקוחות יתעדכנו גם בלי שאני עושה ריענון… וגם כשהמחשב עמד ופתחתי, שירענן ברקע".
   One quiet background refresh for the admin pages. IshurLive.every(fn, {ms, busy}) runs fn:
   - every ms (default 45s) while the tab is visible; paused while hidden;
   - at once when the tab comes back, the window gets focus after a while, the network returns,
     or the computer woke from sleep (the 2s heartbeat sees a gap bigger than ms);
   - never while he types (a focused text field), while a dialog/menu/sheet is open, or while busy() says so:
     the refresh waits and runs the moment that ends. fn reuses the page's own load function. */
(function () {
  'use strict';
  if (window.IshurLive) return;
  function typing() {
    var a = document.activeElement;
    if (!a || a === document.body || a === document.documentElement) return false;
    if (a.isContentEditable) return true;
    var t = (a.tagName || '').toLowerCase();
    if (t === 'textarea' || t === 'select') return true;
    if (t !== 'input') return false;
    return !/^(button|submit|checkbox|radio|range|color|file|reset|image)$/i.test(a.type || 'text');
  }
  var LAYERS = 'dialog[open],[role="dialog"][aria-modal="true"],.im-pop,.im-bg,[data-live-hold]';
  function openLayer() {
    var n = document.querySelectorAll(LAYERS);
    for (var i = 0; i < n.length; i++) { var e = n[i]; if (!e.hidden && e.getClientRects().length) return true; }
    return false;
  }
  function every(fn, o) {
    o = o || {};
    var ms = Math.max(5000, o.ms || 45000), busy = o.busy || function () { return false; };
    var last = Date.now(), beat = Date.now(), running = false, pending = false, runs = 0;
    function blocked() { return typing() || (o.layers !== false && openLayer()) || !!busy(); }
    function run(why) {
      if (document.visibilityState !== 'visible') { pending = true; return; }
      if (running) return;
      if (blocked()) { pending = true; return; }
      running = true; pending = false; last = Date.now(); runs++;
      Promise.resolve().then(function () { return fn(why); })['catch'](function () {}).then(function () { running = false; });
    }
    setInterval(function () {
      var now = Date.now(), slept = now - beat > ms; beat = now;
      if (slept) { run('wake'); return; }
      if (pending && now - last > 3000) { run('resume'); return; }
      if (now - last >= ms) run('tick');
    }, 2000);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') run('visible'); });
    window.addEventListener('focus', function () { if (Date.now() - last > 10000) run('focus'); });
    window.addEventListener('online', function () { run('online'); });
    document.addEventListener('focusout', function () { setTimeout(function () { if (pending) run('resume'); }, 0); });
    var h = { now: run, runs: function () { return runs; }, pending: function () { return pending; } };
    (window.__live = window.__live || []).push(h);
    return h;
  }
  window.IshurLive = { every: every, typing: typing, openLayer: openLayer };
})();
