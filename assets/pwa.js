/* 03/11 · "הוסיפו למסך הבית" for the client dashboard. Loaded by dashboard.html only.
   Registers sw.js with scope "dashboard.html", remembers the event token for the
   home-screen launch (start_url has no token), and shows the explainer card:
     iOS Safari → share → "הוספה למסך הבית"; Android/Chrome → beforeinstallprompt.
   Hidden once running installed (display-mode: standalone) or after "×". */
(function () {
  'use strict';
  var KEY_T = 'ishur_pwa_t', KEY_X = 'ishur_pwa_x';
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var qs = new URLSearchParams(location.search);
  var t = (qs.get('t') || '').trim();
  if (/^[0-9a-f-]{36}$/i.test(t)) ls(KEY_T, t);

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js', { scope: 'dashboard.html' })['catch'](function () {}); });
    /* 28/11 board-speed: the page now opens from the copy on the device while sw.js fetches the current one behind it.
       When that one differs, sw.js says so. A board nobody has touched yet (no tap, no key, open for under 10 seconds)
       loads once more and is the current one; a board in use is left alone and is current on the next open. At most one
       such reload a minute, so two fixes in a row can never loop a client's screen. */
    try {
      var touched = false, t0 = Date.now();
      ['pointerdown', 'keydown', 'touchstart', 'input'].forEach(function (ev) { window.addEventListener(ev, function () { touched = true; }, { capture: true, passive: true }); });
      navigator.serviceWorker.addEventListener('message', function (e) {
        if (!e.data || e.data.type !== 'ishur-shell-update') return;
        try {
          var last = Number(sessionStorage.getItem('ishur_shell_rl')) || 0;
          if (touched || Date.now() - t0 > 10000 || Date.now() - last < 60000 || document.visibilityState !== 'visible') return;
          sessionStorage.setItem('ishur_shell_rl', String(Date.now()));
        } catch (x) { return; }
        location.reload();
      });
      if (navigator.serviceWorker.startMessages) navigator.serviceWorker.startMessages();
    } catch (e) {}
  }

  var deferred = null;
  function card() { return document.getElementById('pwaCard'); }
  /* 26/11 Richard: two boxes with swipe + dots — "add to home screen" (when the browser can) and our App Store app.
     Both stay for now; the home-screen box goes once the app covers everything. */
  var APP_URL = 'https://apps.apple.com/il/app/id6837931770';
  var BADGE = 'https://toolbox.marketingtools.apple.com/api/v2/badges/download-on-the-app-store/black/he-il';
  var CSS = '.pw-car{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;direction:rtl}.pw-car::-webkit-scrollbar{display:none}' +
    '.pw-sl{flex:0 0 100%;scroll-snap-align:start;box-sizing:border-box}.pw-dots{display:flex;justify-content:center;gap:6px;margin-top:.7rem}' +
    '.pw-dot{width:7px;height:7px;border-radius:4px;border:none;padding:0;background:var(--bdr,#ccc);cursor:pointer;transition:width .2s}.pw-dot.on{width:18px;background:var(--green2,#0F4C35)}' +
    '.pw-app{display:flex;flex-direction:column;align-items:center;gap:.55rem;text-align:center}.pw-app img{height:46px;width:auto;display:block}' +
    '.pw-soon{font-size:.74rem;color:var(--ink3,#7F8C86);border:1px solid var(--bdr,#E1E4DE);border-radius:6px;padding:.15rem .55rem}';
  var lastMode = '', forced = false;
  function ic(n) { return window.IshurIcons ? IshurIcons.svg(n) : ''; }
  function paint(mode) {
    var c = card(); if (!c) return;
    if (mode !== undefined) lastMode = mode || '';
    /* 23/12: after its ✕ the card is gone from the board for good; the account menu can still open it in a window (forced) */
    if (standalone || (ls(KEY_X) && !forced)) { c.hidden = true; return; }
    if (!document.getElementById('pw-css')) { var st = document.createElement('style'); st.id = 'pw-css'; st.textContent = CSS; document.head.appendChild(st); }
    var b = c.querySelector('[data-pwa-body]'), slides = [], titles = [];
    if (lastMode === 'ios') {
      slides.push('<p style="margin:0 0 .4rem">כך הלוח נפתח כמו אפליקציה, בלחיצה אחת:</p><ol style="margin:0;padding-inline-start:1.2rem;line-height:1.8">' +
        '<li>לוחצים על כפתור השיתוף ' + ic('share') + 'בתחתית ספארי</li><li>בוחרים <b>"הוספה למסך הבית"</b></li><li>לוחצים <b>"הוסף"</b></li></ol>');
      titles.push(['install', 'הוסיפו למסך הבית']);
    } else if (lastMode === 'android') {
      slides.push('<p style="margin:0 0 .6rem">כך הלוח נפתח כמו אפליקציה, בלחיצה אחת מהמסך הראשי.</p><button type="button" class="ic-btn ic-btn-primary ic-btn-sm" data-pwa-install>הוספה למסך הבית</button>');
      titles.push(['install', 'הוסיפו למסך הבית']);
    }
    slides.push('<div class="pw-app"><p style="margin:0">האפליקציה של אישורי הגעה זמינה עכשיו באפסטור</p>' +
      '<a href="' + APP_URL + '" target="_blank" rel="noopener" aria-label="הורדה מהאפסטור"><img src="' + BADGE + '" alt="Download on the App Store"></a>' +
      '<span class="pw-soon">אנדרואיד · בקרוב</span></div>');
    titles.push(['phone', 'הורידו את האפליקציה']);
    b.innerHTML = '<div class="pw-car">' + slides.map(function (h) { return '<div class="pw-sl">' + h + '</div>'; }).join('') + '</div>' +
      (slides.length > 1 ? '<div class="pw-dots">' + slides.map(function (_, i) { return '<button type="button" class="pw-dot' + (i ? '' : ' on') + '" aria-label="תיבה ' + (i + 1) + '"></button>'; }).join('') + '</div>' : '');
    var head = c.querySelector('.card-h span');
    /* 28/11: a line icon + the title (no emoji), see assets/icons.js */
    function title(t) { if (!head || !t) return; head.innerHTML = ic(t[0]); head.appendChild(document.createTextNode(t[1])); }
    title(titles[0]);
    var car = b.querySelector('.pw-car'), dots = b.querySelectorAll('.pw-dot');
    function at() { return Math.round(Math.abs(car.scrollLeft) / Math.max(1, car.clientWidth)); }
    car.addEventListener('scroll', function () { var i = at(); for (var j = 0; j < dots.length; j++) dots[j].classList.toggle('on', i === j); title(titles[i] || titles[0]); }, { passive: true });
    for (var k = 0; k < dots.length; k++) (function (i) { dots[i].addEventListener('click', function () { car.scrollTo({ left: -i * car.clientWidth, behavior: 'smooth' }); }); })(k);
    c.hidden = false;
  }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; paint('android'); });
  window.addEventListener('appinstalled', function () { standalone = true; deferred = null; paint(); });
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-pwa-x]')) { ls(KEY_X, '1'); paint(); return; }
    if (e.target.closest('[data-pwa-install]') && deferred) {
      deferred.prompt();
      (deferred.userChoice || Promise.resolve({})).then(function (r) { if (r && r.outcome === 'accepted') { ls(KEY_X, '1'); } deferred = null; paint(); });
    }
  });
  function boot() { if (isIOS) paint('ios'); else paint(''); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.IshurPwa = { savedToken: function () { return ls(KEY_T) || ''; }, standalone: function () { return standalone; },
    canShow: function () { return !standalone && !!card(); }, show: function (on) { forced = !!on; paint(); } };
})();
