/* ishur board skeleton (28/11/2026 board-speed) — the script half of assets/skeleton.css.
     IshurSkeleton.wait(token)   the board is about to ask for its data: hold every open section at its known height and
                                 draw blocks where the tiles and the first guest rows will be
     IshurSkeleton.done(token)   real data is drawn: release the holds and remember each open section's real height
     IshurSkeleton.rows(n)       n guest-row blocks, as a string (the list uses it under a partial first paint)
   Heights are kept per event and per screen width (ishur_board_h:<s|l>:<token8> = {"<section key>": px}); they hold no
   personal data. Without storage the measured defaults in skeleton.css apply. */
(function () {
  'use strict';
  if (window.IshurSkeleton) return;
  var b = function (cls, style) { return '<i class="sk' + (cls ? ' ' + cls : '') + '"' + (style ? ' style="' + style + '"' : '') + '></i>'; };
  var rep = function (n, f) { var s = ''; for (var i = 0; i < n; i++) s += f(i); return s; };
  var row = function () { return '<div class="sk-row" aria-hidden="true"><span class="sk-n">' + b() + b() + '</span>' + b('sk-s') + b('sk-c') + '</div>'; };
  function rows(n) { return rep(n, row); }
  function key(token) { return 'ishur_board_h:' + (window.innerWidth < 700 ? 's' : 'l') + ':' + String(token || 'demo').slice(0, 8); }
  function read(token) { try { var o = JSON.parse(localStorage.getItem(key(token)) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function open() { return document.querySelectorAll('#main > section.card[data-section]:not(.sec-closed):not([hidden])'); }
  var waiting = false, filled = [];
  function wait(token) {
    try {
      var known = read(token), list = open();
      var top = document.querySelector('header.top'); if (top && known._top > 0 && known._top < 600) top.style.minHeight = known._top + 'px';
      for (var i = 0; i < list.length; i++) { var h = known[list[i].getAttribute('data-section')]; if (h > 0 && h < 6000) list[i].style.minHeight = h + 'px'; list[i].setAttribute('aria-busy', 'true'); }
      var k = document.getElementById('kpis'); if (k && !k.children.length) { k.innerHTML = rep(6, function () { return '<div class="sk-kpi" aria-hidden="true">' + b() + b() + '</div>'; }); k.classList.add('sk-kpis'); filled.push(k); }
      var r = document.getElementById('rows'); if (r && !r.children.length) { r.innerHTML = rows(6); filled.push(r); }
      document.documentElement.classList.add('sk-wait'); waiting = true;
    } catch (e) {}
  }
  function done(token) {
    try {
      if (!waiting) return; waiting = false;
      document.documentElement.classList.remove('sk-wait');
      var all = document.querySelectorAll('#main > section.card[data-section]');
      for (var i = 0; i < all.length; i++) { all[i].style.minHeight = ''; all[i].removeAttribute('aria-busy'); }
      var top = document.querySelector('header.top'); if (top) top.style.minHeight = '';
      for (var j = 0; j < filled.length; j++) { filled[j].classList.remove('sk-kpis'); if (filled[j].querySelector('.sk-row, .sk-kpi')) filled[j].innerHTML = ''; }
      filled = [];
      /* once the page has settled, remember what each open section really measures on this device */
      setTimeout(function () { try { var m = {}, list = open(); for (var n = 0; n < list.length; n++) { var hh = Math.round(list[n].getBoundingClientRect().height); if (hh > 0) m[list[n].getAttribute('data-section')] = hh; } var tp = document.querySelector('header.top'); if (tp) m._top = Math.round(tp.getBoundingClientRect().height); localStorage.setItem(key(token), JSON.stringify(m)); } catch (e) {} }, 1500);
    } catch (e) {}
  }
  window.IshurSkeleton = { wait: wait, done: done, rows: rows, heights: read };
})();
