/* 29/12 Richard: "מה שבטלפון שירגיש קצת יותר אפליקציה, נוח, נייטיב" — the part that must run BEFORE the first paint.
   Loaded in <head> WITHOUT defer by every back-office page, above adminbar.js (which is deferred and so arrives too late
   for any of this). Phone widths only (≤768px, the same line the bar itself switches at); the computer gets nothing.
     1. the theme (light / dark) is on the page before anything is drawn
     2. the place of the bottom bar (and of the row of parts on top) is kept from the first frame, with the bar's own
        colour, so nothing jumps when the bar arrives; adminbar.js takes the marks off when it mounts
     3. the phone's status bar gets the bar's colour (theme-color)
     4. pages cross-fade into each other where the browser knows how (View Transitions); nothing elsewhere
     5. the opening screen: the app icon on the brand colour — the same colour and icon the installed app's own launch
        screen shows, so one flows into the other. Only on a cold start of the INSTALLED app, under 600 ms, never
        between pages, never with reduced motion.
   No library, no network call, no storage of anything about a person. */
(function () {
  try {
    var d = document, root = d.documentElement;
    if (/[?&]embed=1/.test(location.search)) return;   /* a frame inside center.html: the shell has the bar */
    var mm = function (q) { try { return !!(window.matchMedia && matchMedia(q).matches); } catch (e) { return false; } };
    /* 1. the same rule as the bar's own (next/assets/adminbar.js tApply): a saved choice wins, otherwise the device decides */
    var t = ''; try { t = localStorage.getItem('ishur_theme') || ''; } catch (e) {}
    if (t === 'dark' || (t !== 'light' && mm('(prefers-color-scheme: dark)'))) root.setAttribute('data-theme', 'dark');

    var PINE = '#0A2119';   /* the bar and the top row: the same in light and in dark */
    var css = '@media screen and (max-width:768px){' +
        'html.af-ph body{padding-bottom:calc(56px + env(safe-area-inset-bottom))!important}' +
        'html.af-ph::after{content:"";position:fixed;left:0;right:0;bottom:0;height:calc(56px + env(safe-area-inset-bottom));background:' + PINE + ';box-shadow:0 -.5px 0 rgba(199,174,122,.45);z-index:60;pointer-events:none}' +
        'html.af-ph.af-sub body{padding-top:calc(54px + env(safe-area-inset-top))!important}' +
        'html.af-ph.af-sub body::before{content:"";position:fixed;left:0;right:0;top:0;height:calc(54px + env(safe-area-inset-top));box-sizing:border-box;background:' + PINE + ';border-bottom:1px solid rgba(199,174,122,.22);z-index:59;pointer-events:none}' +
        'html.af-boot::before{content:"";position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483000;background:#0F2E22 url(/assets/icons/icon-192.png?v=2) center / 96px 96px no-repeat;opacity:1;transition:opacity .18s ease;pointer-events:none}' +
        'html.af-boot.af-out::before{opacity:0}' +
      '}' +
      '@media screen and (max-width:768px) and (prefers-reduced-motion:no-preference){' +
        '@view-transition{navigation:auto}' +
        '::view-transition-old(root),::view-transition-new(root){animation-duration:.14s;animation-timing-function:ease}' +
      '}';
    var st = d.createElement('style'); st.id = 'afCss'; st.textContent = css; (d.head || root).appendChild(st);

    /* 2. which pages carry the row of parts on top: the bar writes it down the first time it draws each page (ishur_af_sub);
          until then "yes", which is true for nearly every page */
    var m = /[?&]view=([a-z]+)/.exec(location.search), key = (location.pathname.split('/').pop() || 'admin.html') + '?' + (m ? m[1] : '');
    var sub = 1; try { var map = JSON.parse(localStorage.getItem('ishur_af_sub') || '{}'); if (map && map[key] === 0) sub = 0; } catch (e) {}
    root.classList.add('af-ph'); if (sub) root.classList.add('af-sub');
    /* a page whose bar never arrives (a script that failed to load) must not keep an empty bar */
    window.addEventListener('load', function () { setTimeout(function () { if (!d.querySelector('nav.ibar')) root.classList.remove('af-ph', 'af-sub'); }, 1500); });

    /* 3. the status bar of the phone: the bar's colour. Only on the phone, so the title bar of the app on a computer stays as it is. */
    var mq = window.matchMedia ? matchMedia('(max-width:768px)') : null;
    var paintMeta = function () {
      var el = d.querySelector('meta[name="theme-color"][data-af]');
      if (mq && mq.matches) { if (!el) { el = d.createElement('meta'); el.name = 'theme-color'; el.setAttribute('data-af', ''); (d.head || root).appendChild(el); } el.content = PINE; }
      else if (el) el.remove();
    };
    paintMeta(); if (mq) { if (mq.addEventListener) mq.addEventListener('change', paintMeta); else if (mq.addListener) mq.addListener(paintMeta); }

    /* 5. the opening screen. A cold start of the installed app = the first page of a visit, in standalone mode. The start time is
          kept for the visit, so a page that only passes the person on (admin.html → her own home page) carries the same
          opening on instead of starting a second one; 400 ms after the start no page shows it again. */
    var standalone = navigator.standalone === true || mm('(display-mode: standalone)');
    if (!standalone || !(mq && mq.matches) || mm('(prefers-reduced-motion: reduce)')) return;
    var now = Date.now(), t0 = 0;
    try { t0 = Number(sessionStorage.getItem('ishur_af_boot')) || 0; if (!t0) { t0 = now; sessionStorage.setItem('ishur_af_boot', String(t0)); } } catch (e) { return; }
    var HOLD = 260, MAX = 400, FADE = 180;   /* at least 260 ms on screen, fading by 400 ms at the latest, gone 180 ms later: 580 ms at most */
    if (now - t0 >= MAX) return;
    root.classList.add('af-boot');
    var done = false, out = function () {
      if (done) return; done = true; root.classList.add('af-out');
      setTimeout(function () { root.classList.remove('af-boot', 'af-out'); window.__afBootMs = Date.now() - t0; }, FADE);
    };
    var ready = function () { setTimeout(out, Math.max(0, HOLD - (Date.now() - t0))); };
    if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', ready); else ready();
    setTimeout(out, Math.max(0, MAX - (now - t0)));
  } catch (e) {}
})();
