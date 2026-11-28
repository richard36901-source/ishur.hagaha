/* ishur board skeleton (28/11/2026 board-speed) — the script half of assets/skeleton.css. NOT wired into dashboard.html yet.
     IshurSkeleton.html('guests')     the blocks for one section's body, as a string (also usable as static markup)
     IshurSkeleton.mount(root?)       fills every [data-section] that has a [data-sk-body] placeholder; sets html.sk-wait
     IshurSkeleton.done(section?)     real data is drawn: the blocks go, the held heights are released (all, or one section)
   The blocks carry aria-hidden; the section gets aria-busy while it waits. */
(function () {
  'use strict';
  if (window.IshurSkeleton) return;
  var b = function (cls, style) { return '<i class="sk' + (cls ? ' ' + cls : '') + '"' + (style ? ' style="' + style + '"' : '') + '></i>'; };
  var rep = function (n, f) { var s = ''; for (var i = 0; i < n; i++) s += f(i); return s; };
  var W = [58, 74, 46, 66, 52, 70];
  var T = {
    status: function () { return '<div class="sk-kpis">' + rep(6, function () { return '<div class="sk-kpi">' + b() + b() + '</div>'; }) + '</div><div class="sk-prog">' + b() + '</div>'; },
    guests: function () {
      return '<div class="sk-filters">' + rep(5, function (i) { return b('', 'width:' + W[i] * 1.4 + 'px'); }) + '</div><div class="sk-search">' + b() + '</div><div class="sk-sum">' + b() + '</div><div class="sk-rowsh"></div>' +
        '<div class="sk-rows">' + rep(6, function () { return '<div class="sk-row"><span class="sk-n">' + b() + b() + '</span>' + b('sk-s') + b('sk-c') + '</div>'; }) + '</div>';
    },
    sends: function () { return rep(6, function () { return '<div class="sk-send">' + b() + b() + '</div>'; }); },
    invite: function () { return b('sk-media') + b('sk-line w60') + b('sk-line w40'); },
    _default: function () { return b('sk-line w80') + b('sk-line w60') + b('sk-line w40'); }
  };
  function html(name) { return '<div class="sk-body" aria-hidden="true">' + (T[name] || T._default)() + '</div>'; }
  function mount(root) {
    root = root || document;
    var list = root.querySelectorAll('[data-section]');
    for (var i = 0; i < list.length; i++) {
      var s = list[i], slot = s.querySelector('[data-sk-body]');
      if (!slot || s.getAttribute('data-sk') === 'closed') continue;
      slot.innerHTML = html(s.getAttribute('data-section')); s.setAttribute('aria-busy', 'true');
    }
    document.documentElement.classList.add('sk-wait');
  }
  function done(name) {
    var list = document.querySelectorAll(name ? '[data-section="' + name + '"]' : '[data-section]');
    for (var i = 0; i < list.length; i++) {
      var s = list[i], slot = s.querySelector('[data-sk-body]');
      if (slot) { slot.innerHTML = ''; slot.hidden = true; }
      s.removeAttribute('aria-busy'); s.style.minHeight = 'auto';
    }
    if (!name) { document.documentElement.classList.remove('sk-wait'); for (var j = 0; j < list.length; j++) list[j].style.minHeight = ''; }
  }
  window.IshurSkeleton = { html: html, mount: mount, done: done };
})();
