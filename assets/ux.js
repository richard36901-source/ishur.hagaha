/* ux.js — the admin pages feel instant (Richard, 11/09: "loading, skeletons,
   really pleasant to use").
   1. Read calls to the worker are answered from sessionStorage at once and
      refreshed behind; when the fresh answer differs the page hears
      'ishur:fresh' and repaints (each page calls its own load(true)).
   2. Skeleton shimmer on KPI tiles and empty tables until data lands.
   3. Non-blocking toasts instead of alert().
   4. A soft fade-in so page-to-page never flashes white. */
/* 22/11 Richard: inside the app the language is chosen in חשבון, not by the button on each page */
(function () { try { if (/[?&]app=1(&|$)/.test(location.search) || sessionStorage.getItem('ishur_in_app') === '1') { /* 26/11 the "→ ללוח" button is hidden only for app versions that have swipe-back and the ראשי return (they add
       nav=1 to the board's address); the version Apple is reviewing (build 6) has neither, so it keeps the button */
    var navOk = false; try { if (/[?&]nav=1(&|$)/.test(location.search)) sessionStorage.setItem('ishur_app_nav', '1'); navOk = sessionStorage.getItem('ishur_app_nav') === '1'; } catch (x) {}
    var s = document.createElement('style'); s.textContent = '#langPick{display:none!important}'
    /* 26/11 Richard (app round 9): no web scroll line, no zoom on a double tap, and room at the end for the app's floating tab bar */
    + 'html{scrollbar-width:none;touch-action:manipulation}::-webkit-scrollbar{display:none;width:0;height:0}body{padding-bottom:96px}'
    /* (26/11: the rounder app-only shapes were removed again: Richard chose our own design language, corners up to 8px) */
    /* 26/11 Richard: inside the app the board's event header took too much of the screen: one compact block (name, then
       venue and countdown on one line), same colours and type as the web board */
    + '.top:has(#title){padding-top:.5rem!important;padding-bottom:.55rem!important}.top:has(#title) .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.2rem .6rem}'
    + '.top:has(#title) h1{width:100%;font-size:1.15rem!important;line-height:1.3!important;margin:0!important}.top:has(#title) .lux-rule2{display:none!important}'
    + '.top:has(#title) .sub{margin:0!important;font-size:.82rem!important}.top:has(#title) .cd-wrap{display:inline-block}.top:has(#title) .cd{margin-top:0!important}'
    /* 26/11 Richard: the board's own pages (seating, budget, QR) are part of the app, not "the website": no "→ ללוח"
       button (swipe back or the ראשי tab do that), and a pop-up scrolls itself, not the page behind, and keeps its
       buttons above the app's floating tab bar */
    + (navOk ? '.top #back{display:none!important}' : '') + '[aria-modal=true],.dpop{overscroll-behavior:contain;-webkit-overflow-scrolling:touch;max-height:calc(100vh - 150px)!important}'
    + 'div:has(> [aria-modal=true]){padding-bottom:110px!important}html.modal-open,html.modal-open body{overflow:hidden!important}';
  document.documentElement.classList.add('in-app');
  /* a page of our own site that asks for a new window opens inside the app instead (the table QR page) */
  if (navOk) document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[target=_blank]'); if (!a || !a.href) return;
    try { if (new URL(a.href, location.href).origin === location.origin) { e.preventDefault(); location.href = a.href; } } catch (x) {} }, true);
  /* while a pop-up is open the page under it does not scroll */
  var mo = function () { var on = Array.prototype.some.call(document.querySelectorAll('[aria-modal=true]'), function (m) { return m.getClientRects().length > 0; }); document.documentElement.classList.toggle('modal-open', on); };
  try { new MutationObserver(mo).observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style', 'class'] }); } catch (x) {} document.head.appendChild(s);
  var vp = document.querySelector('meta[name=viewport]'); if (vp) vp.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover');
  /* dragging the page down while typing hides the keyboard, as in iOS apps */
  var y0 = null; document.addEventListener('touchstart', function (e) { y0 = e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
  document.addEventListener('touchmove', function (e) { var a = document.activeElement; if (y0 == null || !a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; if (e.touches[0].clientY - y0 > 4 && !e.target.closest('input,textarea')) { a.blur(); y0 = null; } }, { passive: true });
} } catch (e) {} })();

(function () {
  'use strict';
  var READ_KEYS = { admin_key: 1, view: 1, channel: 1, phone: 1, limit: 1, date: 1, day: 1, action: 1, nonce: 1, stamp_ts: 1, sig: 1, app: 1, token: 1, tokens: 1, agent: 1, month: 1 };
  var READ_ACTIONS = { get: 1, list: 1, '': 1 };
  var css = '' +
    'body{animation:uxIn .18s ease-out}@keyframes uxIn{from{opacity:.55}to{opacity:1}}' +
    '.ux-skel{position:relative;color:transparent!important;border-radius:6px;background:linear-gradient(90deg,rgba(127,127,127,.12) 25%,rgba(127,127,127,.22) 37%,rgba(127,127,127,.12) 63%);background-size:400% 100%;animation:uxSh 1.2s ease-in-out infinite}' +
    '.ux-skel *{visibility:hidden}' +
    '@keyframes uxSh{0%{background-position:100% 0}100%{background-position:0 0}}' +
    'tbody.ux-skel-rows tr td{color:transparent}tbody.ux-skel-rows tr td i{display:block;height:.8em;border-radius:4px;background:linear-gradient(90deg,rgba(127,127,127,.12) 25%,rgba(127,127,127,.22) 37%,rgba(127,127,127,.12) 63%);background-size:400% 100%;animation:uxSh 1.2s ease-in-out infinite}' +
    '.ux-toast{position:fixed;bottom:1.2rem;left:50%;transform:translateX(-50%) translateY(20px);background:var(--ink,#1B2420);color:var(--card,#fff);padding:.6rem 1rem;border-radius:12px;font-size:.85rem;box-shadow:0 8px 24px rgba(0,0,0,.18);opacity:0;transition:opacity .2s,transform .2s;z-index:9999;max-width:90vw;direction:rtl}' +
    '.ux-toast.on{opacity:1;transform:translateX(-50%) translateY(0)}' +
    '@media (prefers-reduced-motion:reduce){body,.ux-skel,tbody.ux-skel-rows tr td i{animation:none!important}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ── toasts ── */
  var toastEl = null, toastT = null;
  function toast(msg, ms) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'ux-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = String(msg || '');
    requestAnimationFrame(function () { toastEl.classList.add('on'); });
    clearTimeout(toastT);
    toastT = setTimeout(function () { toastEl.classList.remove('on'); }, ms || 2600);
  }
  window.alert = function (m) { toast(m, 4000); };

  /* ── a confirm dialog in the site's own style (Richard 11/09: nothing
     unstyled, ever). askConfirm(text, {title, ok, cancel, danger}) → Promise<bool> */
  var dlgCss = '.ux-dlg-bg{position:fixed;inset:0;background:rgba(15,46,34,.5);z-index:9000;opacity:0;transition:opacity .18s}.ux-dlg-bg.on{opacity:1}' +
    '.ux-dlg{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) scale(.96);z-index:9001;background:var(--card,#fff);color:var(--ink,#111827);border:1.5px solid var(--gold,#A8853C);border-radius:8px;padding:1.4rem 1.5rem 1.2rem;max-width:22rem;width:88vw;direction:rtl;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.18);opacity:0;transition:opacity .18s,transform .18s;font-family:inherit}' +
    '.ux-dlg.on{opacity:1;transform:translate(-50%,-50%) scale(1)}' +
    '.ux-dlg h3{font-size:1.05rem;margin:0 0 .4rem;font-weight:600}.ux-dlg p{font-size:.9rem;color:var(--ink2,#374151);margin:0 0 1.1rem;line-height:1.6}' +
    '.ux-dlg .row{display:flex;gap:.5rem;justify-content:center}' +
    '.ux-dlg button:not(.ic-btn):not(.ic-dlg-x){font:inherit;font-size:.9rem;font-weight:600;padding:.6rem 1.2rem;border-radius:8px;cursor:pointer;border:1.5px solid var(--line,#e5e7eb);background:var(--card,#fff);color:var(--ink,#111827);min-width:6.5rem}' +
    '.ux-dlg button.ok:not(.ic-btn){background:var(--green,var(--pine,#0F4C35));color:#fff;border-color:transparent}.ux-dlg button.ok.danger:not(.ic-btn){background:#A8402F}.ux-dlg .row .ic-btn{min-width:6.5rem}.ux-dlg{padding-top:1.6rem}.ux-dlg>.ic-dlg-x{position:absolute;top:4px;inset-inline-end:4px;width:44px;height:44px;padding:0;border:0;border-radius:8px;background:none;color:var(--ink3,#6b7280);font:inherit;font-size:1.05rem;line-height:1;cursor:pointer}' +
    '.ux-dlg button:active{transform:scale(.97)}';
  var st2 = document.createElement('style'); st2.textContent = dlgCss; document.head.appendChild(st2);
  function askConfirm(text, o) {
    o = o || {};
    return new Promise(function (resolve) {
      var bg = document.createElement('div'); bg.className = 'ux-dlg-bg';
      var box = document.createElement('div'); box.className = 'ux-dlg'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      var h = document.createElement('h3'); h.textContent = o.title || 'רגע, לוודא';
      var p = document.createElement('p'); p.textContent = String(text || '');
      var row = document.createElement('div'); row.className = 'row';
      var ok = document.createElement('button'); ok.type = 'button'; var ic = !!document.querySelector('link[href*="controls.css"]');   /* the design language's buttons when the page loads them, the older look otherwise */
      ok.className = (ic ? 'ic-btn ' + (o.danger ? 'ic-btn-danger' : 'ic-btn-primary') + ' ' : '') + 'ok' + (o.danger ? ' danger' : ''); ok.textContent = o.ok || 'כן, להמשיך';
      var no = document.createElement('button'); no.type = 'button'; if (ic) no.className = 'ic-btn ic-btn-secondary'; no.textContent = o.cancel || 'ביטול';
      var x = document.createElement('button'); x.type = 'button'; x.className = 'ic-dlg-x'; x.setAttribute('aria-label', 'סגירה'); x.textContent = '✕';   /* 29/11 the design language: every dialog has its ✕ in the corner */
      row.appendChild(ok); row.appendChild(no); box.appendChild(x); box.appendChild(h); box.appendChild(p); box.appendChild(row);
      document.body.appendChild(bg); document.body.appendChild(box);
      requestAnimationFrame(function () { bg.classList.add('on'); box.classList.add('on'); ok.focus(); });
      function done(v) { bg.classList.remove('on'); box.classList.remove('on'); setTimeout(function () { bg.remove(); box.remove(); }, 200); document.removeEventListener('keydown', onKey); resolve(v); }
      function onKey(e) { if (e.key === 'Escape') done(false); if (e.key === 'Enter') done(true); }
      ok.addEventListener('click', function () { done(true); });
      no.addEventListener('click', function () { done(false); });
      x.addEventListener('click', function () { done(false); });
      bg.addEventListener('click', function () { done(false); });
      document.addEventListener('keydown', onKey);
    });
  }
  window.askConfirm = askConfirm;

  /* ── skeletons ── */
  function skel() {
    var tiles = document.querySelectorAll('.kpi b, .stat b, .cac-main b');
    Array.prototype.forEach.call(tiles, function (b) {
      if (/^[–\-—]?$/.test(b.textContent.trim())) b.classList.add('ux-skel');
    });
    Array.prototype.forEach.call(document.querySelectorAll('table tbody'), function (tb) {
      if (tb.children.length) return;
      var cols = 3;
      var th = tb.parentNode.querySelector('thead tr');
      if (th) cols = th.children.length;
      tb.classList.add('ux-skel-rows');
      for (var r = 0; r < 3; r++) {
        var tr = document.createElement('tr');
        for (var c = 0; c < cols; c++) { var td = document.createElement('td'); td.innerHTML = '<i style="width:' + (40 + ((r * 7 + c * 13) % 50)) + '%"></i>'; tr.appendChild(td); }
        tb.appendChild(tr);
      }
    });
    var mo = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        var t = m.target.nodeType === 3 ? m.target.parentNode : m.target;
        if (!t || !t.classList) return;
        if (t.classList.contains('ux-skel') && !/^[–\-—]?$/.test(t.textContent.trim())) t.classList.remove('ux-skel');
        if (t.classList.contains('ux-skel-rows') && m.type === 'childList' && m.addedNodes.length && !t.querySelector('td > i:only-child')) t.classList.remove('ux-skel-rows');
        if (t.classList.contains('ux-skel-rows') && m.type === 'childList') {
          /* the page replaced our placeholder rows (innerHTML=) */
          var own = t.querySelectorAll('td > i:only-child').length;
          if (!own || own !== t.querySelectorAll('td').length) t.classList.remove('ux-skel-rows');
        }
      });
    });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', skel); else skel();

  /* ── stale-while-revalidate for read calls to the worker ── */
  var CFG = window.ISHUR_CONFIG || window.CFG || null;
  var origFetch = window.fetch.bind(window);
  var fresh = false, dirty = false, inflight = 0, settleT = null;
  /* 10/12: a page where the client edits and saves never starts from an older copy. The seating screen was handed the
     tab's first answer after every refresh: the client saw the hall from before the work, and the next change saved that
     old hall over the new one ("סידרתי 4 פעמים ולא נשמר"). */
  var EDIT_PAGE = /\/seating(\.html)?$/.test(location.pathname);
  function isReadBody(b) {
    for (var k in b) { if (!READ_KEYS[k]) return false; }
    if (b.action != null && !READ_ACTIONS[String(b.action)]) return false;
    return true;
  }
  function keyOf(url, b) {
    var o = {}; Object.keys(b).sort().forEach(function (k) { if (k !== 'admin_key' && k !== 'nonce' && k !== 'stamp_ts' && k !== 'sig') o[k] = b[k]; });
    /* 05/12: the copy belongs to the person who asked. A short fingerprint of her key (never the key itself) is part of the
       name, so a second person signing in on the same tab is not shown the first one's answer (pay, staff). */
    var who = String(b.admin_key || ''), h = 0; for (var i = 0; i < who.length; i++) h = (h * 31 + who.charCodeAt(i)) | 0;
    return 'ishur_swr:' + (who ? (h >>> 0).toString(36) + ':' : '') + url.replace(/^https?:\/\/[^/]+/, '') + ':' + JSON.stringify(o);
  }
  function settle() {
    clearTimeout(settleT);
    settleT = setTimeout(function () {
      if (inflight || !dirty) return;
      /* 28/11 board-speed: the board is redrawn whole when told. A client who is typing, or touched the board a moment
         ago, is not interrupted: the news waits until the hands are off, and the list keeps its scroll place. */
      if (BOARD_PAGE && boardBusy()) { settle(); return; }
      var keep = BOARD_PAGE ? boardScroll() : null;
      dirty = false; fresh = true;
      try { window.dispatchEvent(new CustomEvent('ishur:fresh')); } catch (e) {}
      if (keep) keep();
      setTimeout(function () { fresh = false; }, 4000);
    }, 250);
  }
  /* ── 28/11 board-speed: the client board opens on its last answer ──
     The board's data call (/api/status with the event's token) takes seconds on the server. Its last good answer is
     kept on this device (localStorage, per event, 7 days, three events at most). The FIRST data call of a page load is
     answered from that copy at once while the real call runs; when the real answer differs the page hears
     'ishur:fresh' (it already reloads on it) and is handed that same answer, with no second call. Every later call
     (after an action on the board) goes to the network. A copy is dropped the moment the server refuses the link
     (401/403/404), and an event that ever asked for the code on this device is never opened from a copy.
     IshurUX.boardEarly() starts the real call from the <head>, before the page's own script has even been parsed; the
     page's call joins it. While a copy older than the real answer is on screen for more than 2.5 s, or the network is
     gone, a small "מעודכן ל-HH:MM" chip says so. */
  var BOARD_PAGE = /\/dashboard(\.html)?$/.test(location.pathname);
  if (BOARD_PAGE) { try { var c0 = window.CFG || window.ISHUR_CONFIG, ep = c0 && c0.endpoint && c0.endpoint('status'), og = ep && /^https:\/\/[^/]+/.exec(ep);
    if (og && og[0] !== location.origin) { var pl = document.createElement('link'); pl.rel = 'preconnect'; pl.href = og[0]; pl.crossOrigin = 'anonymous'; document.head.appendChild(pl); } } catch (e) {} }
  var BOARD_TTL = 7 * 86400e3, BOARD_MAX = 3, BOARD_MAX_CHARS = 1500000;
  var boardFly = {}, boardServed = {}, boardHand = null, boardChipT = null;
  function ls(fn) { try { return fn(window.localStorage); } catch (e) { return null; } }
  function boardBody(body) {
    try { var b = JSON.parse(body); if (!b || typeof b.token !== 'string' || !/^[0-9a-f-]{36}$/.test(b.token) || b.admin_key || b.phone || b.view) return null; return b; } catch (e) { return null; }
  }
  function boardKey(b) { return 'ishur_board:' + b.token + (b.preview_checkin ? ':ci' : ''); }
  /* the switch: config.js boardDeviceCopy (off in production). Off → nothing is kept, nothing is shown from the device,
     and whatever an earlier version kept is removed. The early call and the single-call joining work either way. */
  function boardCopyOn() { try { var c = window.ISHUR_CONFIG || window.CFG; return !!(c && c.boardDeviceCopy === true); } catch (e) { return false; } }
  function boardForget() { ls(function (s) { var dead = []; for (var i = 0; i < s.length; i++) { var n = s.key(i); if (n && n.indexOf('ishur_board:') === 0) dead.push(n); } dead.forEach(function (n) { s.removeItem(n); }); }); }
  if (BOARD_PAGE && !boardCopyOn()) boardForget();
  function consentAsking() { try { return !!(window.IshurConsent && window.IshurConsent.state === 'asking'); } catch (e) { return false; } }
  function boardRead(k, token) {
    if (!boardCopyOn()) return null;
    if (consentAsking()) { boardDrop(k); return null; }   /* the terms sheet is up: nothing of the board is shown behind it */
    if (ls(function (s) { return s.getItem('ishur_board_lock:' + token); })) return null;
    var raw = ls(function (s) { return s.getItem(k); }); if (!raw) return null;
    try { var o = JSON.parse(raw); if (!o || typeof o.text !== 'string' || !(Date.now() - o.at < BOARD_TTL)) { boardDrop(k); return null; }
      var j = JSON.parse(o.text); if (!j || j.ok !== true || !j.event || j.limited) { boardDrop(k); return null; } return o; } catch (e) { boardDrop(k); return null; }
  }
  function boardDrop(k) { ls(function (s) { s.removeItem(k); s.removeItem(k + ':ci'); }); }
  /* what is kept is only what the first paint needs: the event, the counts, the plan and the client's own settings,
     and the first screen of the guest list (8 rows) with the phones masked. The full list, the bus list and the guests'
     answers are never written to the device. `partial` tells the page the list is not whole (it shows blocks under the
     8 rows and keeps the list's controls still until the real answer lands). */
  var BOARD_ROWS = 8;
  function boardSlim(text) {
    var j = JSON.parse(text), o = {}, k;
    for (k in j) if (Object.prototype.hasOwnProperty.call(j, k) && k !== 'guests' && k !== 'extra' && k !== 'followups' && k !== 'parts') o[k] = j[k];
    var all = j.guests || [];
    o.guests = all.slice(0, BOARD_ROWS).map(function (g) { var c = {}; for (var f in g) if (Object.prototype.hasOwnProperty.call(g, f)) c[f] = g[f]; var d = String(g.phone || '').replace(/\D/g, ''); c.phone = d ? d.slice(0, 2) + '•••••' + d.slice(-2) : ''; return c; });
    o.partial = { guests: all.length };
    return JSON.stringify(o);
  }
  function boardSave(k, text) {
    if (!boardCopyOn() || consentAsking()) return;
    try { text = boardSlim(text); } catch (e) { boardDrop(k); return; }
    if (text.length > BOARD_MAX_CHARS) { boardDrop(k); return; }
    ls(function (s) {
      var all = []; for (var i = 0; i < s.length; i++) { var n = s.key(i); if (n && n.indexOf('ishur_board:') === 0 && n !== k) { var at = 0; try { at = JSON.parse(s.getItem(n)).at || 0; } catch (e) {} all.push([at, n]); } }
      all.sort(function (a, b) { return b[0] - a[0]; }).slice(BOARD_MAX - 1).forEach(function (x) { s.removeItem(x[1]); });
      try { s.setItem(k, JSON.stringify({ at: Date.now(), text: text })); } catch (e) { try { s.removeItem(k); } catch (e2) {} }
    });
  }
  function boardChip(at, offline) {
    try {
      var el = document.getElementById('ishurAsOf');
      if (!at) { if (el) el.remove(); return; }
      if (!document.body) return;
      if (!el) { el = document.createElement('div'); el.id = 'ishurAsOf'; el.setAttribute('role', 'status'); el.dir = 'rtl';
        el.style.cssText = 'position:fixed;inset-inline-start:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:60;padding:6px 10px;border-radius:8px;font:500 12.5px/1.2 Heebo,system-ui,sans-serif;background:rgba(20,28,24,.86);color:#fff;box-shadow:0 2px 10px rgba(0,0,0,.18);pointer-events:none';
        document.body.appendChild(el); }
      var d = new Date(at), hh = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
      var sameDay = new Date().toDateString() === d.toDateString();
      el.textContent = 'מעודכן ל-' + (sameDay ? '' : ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + ' ') + hh + (offline ? ' · אין חיבור כרגע' : ' · מתעדכן…');
    } catch (e) {}
  }
  function boardNet(url, opts, b, k) {
    if (boardFly[k]) return boardFly[k];
    inflight++;
    var p = origFetch(url, opts).then(function (r) {
      if (r.status === 401 || r.status === 403 || r.status === 404 || r.status === 428) {   /* 428: the terms were not accepted yet (consent.js) */
        boardDrop(boardKey({ token: b.token }));
        if (r.status === 401) ls(function (s) { s.setItem('ishur_board_lock:' + b.token, '1'); });
        if (boardServed[k]) { boardServed[k] = null; boardChip(0); dirty = true; }   /* the page is showing a copy it may no longer see: it reloads and gets this refusal itself */
        return r;
      }
      if (!r.ok) return r;
      return r.clone().text().then(function (t) {
        var good = false; try { var j = JSON.parse(t); good = !!(j && j.ok === true && j.event && !j.limited && !j.events); } catch (e) {}
        if (good) boardSave(k, t);
        if (good && !b.board_session) ls(function (s) { s.removeItem('ishur_board_lock:' + b.token); });   /* opened by the link alone: the lock is off again */
        var shown = boardServed[k];
        if (shown) { boardServed[k] = null; clearTimeout(boardChipT); boardChip(0); if (good) {   /* the copy is a partial one: the real answer always replaces it */ boardHand = { k: k, text: t, at: Date.now() }; dirty = true; } }
        return r;
      });
    });
    boardFly[k] = p;
    var done = function () { inflight--; if (boardFly[k] === p) delete boardFly[k]; settle(); };
    p.then(done, function () { var shown = boardServed[k]; if (shown) { clearTimeout(boardChipT); boardChip(shown.at, true); } done(); });
    return p;
  }
  var boardFirst = {}, boardEarlyP = {}, boardEarlyOk = {};
  var boardTouch = 0;
  if (BOARD_PAGE) ['keydown', 'input', 'pointerdown', 'touchstart', 'wheel'].forEach(function (ev) { try { window.addEventListener(ev, function () { boardTouch = Date.now(); }, { capture: true, passive: true }); } catch (e) {} });
  function boardBusy() {
    try { var a = document.activeElement, tag = a && a.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (a && a.isContentEditable)) return true; } catch (e) {}
    return Date.now() - boardTouch < 1500;
  }
  function boardScroll() {
    try { var r = document.getElementById('rows'); if (!r) return null; var top = r.scrollTop, y = window.pageYOffset; if (!top && !y) return null;
      var put = function () { try { var r2 = document.getElementById('rows'); if (r2 && top && Date.now() - boardTouch > 300) r2.scrollTop = top; } catch (e) {} };
      return function () { setTimeout(put, 60); setTimeout(put, 300); }; } catch (e) { return null; }
  }
  function boardFetch(url, opts, b) {
    var k = boardKey(b);
    if (boardHand && boardHand.k === k && Date.now() - boardHand.at < 60000) { var t = boardHand.text; boardHand = null; return Promise.resolve(new Response(t, { status: 200, headers: { 'Content-Type': 'application/json' } })); }
    boardHand = null;
    var first = !boardFirst[k]; boardFirst[k] = 1;
    var copy = first && !boardEarlyOk[k] ? boardRead(k, b.token) : null;   /* the real answer is already here: no copy is shown before it */
    /* the call that left from the <head> may already have been answered: that answer is this page's first answer */
    var early = first ? boardEarlyP[k] : null; boardEarlyP[k] = null;
    var net = early ? early.then(function (r) { return r; }, function () { return boardNet(url, opts, b, k); }) : boardNet(url, opts, b, k);
    if (!copy) return net.then(function (r) { return r.clone(); });
    boardServed[k] = copy; net.catch(function () {});
    boardChipT = setTimeout(function () { if (boardServed[k]) boardChip(copy.at, false); }, 2500);
    return Promise.resolve(new Response(copy.text, { status: 200, headers: { 'Content-Type': 'application/json' } }));
  }
  /* 28/11 board-speed: the next page starts loading when the finger or the pointer lands on its link (about 100–300 ms
     before the click), so seating, the personal area and the guest-list page open from the browser's own copy. Same-site
     .html links only, each address once, never on a metered "save data" connection. */
  if (BOARD_PAGE) {
    var fetched = {};
    var intent = function (e) {
      try {
        var a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a || a.hasAttribute('download')) return;
        var u = new URL(a.href, location.href);
        if (u.origin !== location.origin || !/\.html$/.test(u.pathname) || u.pathname === location.pathname || fetched[u.href]) return;
        var cn = navigator.connection; if (cn && (cn.saveData || /2g/.test(cn.effectiveType || ''))) return;
        fetched[u.href] = 1;
        var l = document.createElement('link'); l.rel = 'prefetch'; l.href = u.href; l.as = 'document'; document.head.appendChild(l);
      } catch (x) {}
    };
    document.addEventListener('pointerenter', intent, { capture: true, passive: true });
    document.addEventListener('touchstart', intent, { capture: true, passive: true });
  }
  /* from the <head>, right after config.js and guard.js: the board's data call leaves now, not after the whole page is parsed */
  function boardEarly(first) {
    try {
      if (!BOARD_PAGE) return;
      /* inside the app the client's session arrives in the address and is stored by a later script in <head>: the first
         call site (right after guard.js) stands back there, the second one (after that script) sends */
      if (first) { var inApp = /[?&]app=1(&|$)/.test(location.search); try { inApp = inApp || sessionStorage.getItem('ishur_in_app') === '1'; } catch (e0) { inApp = true; } if (inApp) return; }
      var q = new URLSearchParams(location.search), token = (q.get('t') || '').trim();
      /* the home-screen launch has no token in its address (dashboard.html?pwa=1): the page uses the one pwa.js kept, so does this */
      if (!token && q.get('pwa')) token = ls(function (s) { return s.getItem('ishur_pwa_t'); }) || '';
      if (!/^[0-9a-f-]{36}$/.test(token) || q.get('demo') === '1' || q.get('preview') === '1') return;
      var C = window.CFG || window.ISHUR_CONFIG, G = window.IshurGuard;
      if (!C || !C.endpoint || !G || !G.stamp) return;
      var url = C.endpoint('status'); if (!url || (C.isSet && !C.isSet(url))) return;
      var b = { token: token }; if (q.get('checkin') === '1') b.preview_checkin = 1;
      var k = boardKey(b); if (boardFly[k] || boardFirst[k] || boardEarlyP[k]) return;
      /* through window.fetch, so whatever wraps the page's calls wraps this one too (consent-gate.js: the terms sheet holds
         it until the tick, the team's session header rides on it) */
      boardEarlyP[k] = window.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(G.stamp(b)), __early: 1 }); boardEarlyP[k].then(function (r) { if (r && r.ok) boardEarlyOk[k] = 1; }, function () {});
    } catch (e) {}
  }
  window.fetch = function (url, opts) {
    try {
      opts = opts || {};
      var u = String(url);
      var isApi = /\/api\//.test(u) && opts.method === 'POST' && typeof opts.body === 'string';
      /* consent-gate.js adds ?cg=1 to the address; a call marked __early is the one boardEarly() sent through the page's whole fetch chain */
      if (isApi && BOARD_PAGE && /\/api\/status(\?|$)/.test(u)) { var bb = boardBody(opts.body); if (bb) { if (opts.__early) { var ek = boardKey(bb), eo = Object.assign({}, opts); delete eo.__early; return boardNet(url, eo, bb, ek); } return boardFetch(url, opts, bb); } }
      if (!isApi || fresh || EDIT_PAGE) return origFetch(url, opts);
      var b = JSON.parse(opts.body);
      if (!b || !isReadBody(b)) return origFetch(url, opts);
      var k = keyOf(u, b), cached = null;
      try { cached = sessionStorage.getItem(k); } catch (e) {}
      inflight++;
      var net = origFetch(url, opts).then(function (r) {
        if (r.ok) {
          return r.clone().text().then(function (t) {
            /* 26/11 track-speed: only a page that was SHOWN an older copy is told to repaint. With no copy the page
               got this very answer, and 'ishur:fresh' made every admin page and the client board load twice. */
            try { if (t !== cached) { if (cached != null) dirty = true; sessionStorage.setItem(k, t); } } catch (e) {}
            return r;
          });
        }
        return r;
      }).finally(function () { inflight--; settle(); });
      if (cached == null) return net;
      net.catch(function () {});
      return Promise.resolve(new Response(cached, { status: 200, headers: { 'Content-Type': 'application/json' } }));
    } catch (e) { return origFetch(url, opts); }
  };
  /* ── macOS / iOS manners (Richard 11/09, item 32) ──
     ⌘K / Ctrl+K → the page's search box · R → refresh · Esc → close dialog
     pull down at the top on a phone → refresh · the admin date range sticks */
  function refreshPage() {
    try { Object.keys(sessionStorage).forEach(function (k) { if (k.indexOf('ishur_swr:') === 0) sessionStorage.removeItem(k); }); } catch (e) {}
    fresh = true; setTimeout(function () { fresh = false; }, 4000);
    try { window.dispatchEvent(new CustomEvent('ishur:fresh')); } catch (e) {}
    toast('מרענן…', 1200);
  }
  /* ── Richard 20/10: "the boards are not always updated" ──
     Back-office pages refresh themselves: every 5 minutes while the tab is
     visible, and the moment you come back to a tab that sat hidden for more
     than 2 minutes. A small "עודכן HH:MM" stamp (bottom corner) says how old
     what you see is. Client pages (dashboard/upload) are left alone. */
  var ADMIN_PAGE = /^\/(hq|admin|clients|leads|calendar|calls|inbox|ops|brain|ad-report|automations|budget)(\.html)?$/.test(location.pathname) || /^\/?$/.test(location.pathname) && document.querySelector('script[src*="adminbar"]');
  if (ADMIN_PAGE) {
    var lastRefresh = Date.now(), hiddenAt = 0;
    var stamp = document.createElement('div');
    stamp.id = 'ux-stamp';
    stamp.style.cssText = 'position:fixed;bottom:.6rem;inset-inline-start:.8rem;font:500 .7rem/1 Heebo,system-ui,sans-serif;color:#7F8C86;background:rgba(255,255,255,.75);backdrop-filter:blur(6px);padding:.3rem .55rem;border-radius:999px;z-index:900;cursor:pointer;user-select:none';
    stamp.title = 'לחיצה = רענון (או R)';
    function stampNow() { var d = new Date(); stamp.textContent = 'עודכן ' + d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); lastRefresh = Date.now(); }
    stamp.addEventListener('click', refreshPage);
    (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', function () { document.body.appendChild(stamp); stampNow(); }) : (document.body.appendChild(stamp), stampNow()));
    window.addEventListener('ishur:fresh', stampNow);
    setInterval(function () { if (!document.hidden && Date.now() - lastRefresh > 5 * 60 * 1000) refreshPage(); }, 30 * 1000);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 2 * 60 * 1000) refreshPage();
    });
  }
  document.addEventListener('keydown', function (e) {
    var inField = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      var q = document.querySelector('input[type=search], #q, #gsearch, .gsearch, input[placeholder*="חיפוש"]');
      if (q) { e.preventDefault(); q.focus(); q.select && q.select(); }
      return;
    }
    if (!inField && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'r' || e.key === 'R' || e.key === 'ר')) { e.preventDefault(); refreshPage(); return; }
    if (e.key === 'Escape') {
      var bg = document.querySelector('.ux-dlg-bg.on'); if (bg) { bg.click(); return; }
      var back = document.getElementById('backBtn'); if (back && !back.hidden && back.offsetParent) back.click();
    }
  });
  (function pullToRefresh() {
    var y0 = null, pulled = 0, bar = null;
    document.addEventListener('touchstart', function (e) { if (window.scrollY <= 0 && e.touches.length === 1) y0 = e.touches[0].clientY; else y0 = null; }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (y0 == null) return;
      pulled = e.touches[0].clientY - y0;
      if (pulled > 20) {
        if (!bar) { bar = document.createElement('div'); bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:3px;background:var(--gold,#A8853C);z-index:9999;transform-origin:center;transition:transform .1s'; document.body.appendChild(bar); }
        bar.style.transform = 'scaleX(' + Math.min(1, (pulled - 20) / 90) + ')';
      }
    }, { passive: true });
    document.addEventListener('touchend', function () {
      if (y0 != null && pulled > 110) refreshPage();
      if (bar) { bar.remove(); bar = null; }
      y0 = null; pulled = 0;
    }, { passive: true });
  })();
  (function stickyRange() {
    var btns = document.querySelectorAll('.rng[data-d]'); if (!btns.length) return;
    var saved = null; try { saved = localStorage.getItem('ishur_range_days'); } catch (e) {}
    Array.prototype.forEach.call(btns, function (b) {
      b.addEventListener('click', function () { try { localStorage.setItem('ishur_range_days', b.dataset.d); } catch (e) {} });
    });
    if (saved) { var hit = document.querySelector('.rng[data-d="' + saved + '"]'); if (hit) setTimeout(function () { hit.click(); }, 400); }
  })();

  window.IshurUX = { boardEarly: boardEarly, boardForget: boardForget, toast: toast, confirm: askConfirm, refresh: refreshPage, clear: function () { try { Object.keys(sessionStorage).forEach(function (k) { if (k.indexOf('ishur_swr:') === 0) sessionStorage.removeItem(k); }); } catch (e) {} } };
})();
