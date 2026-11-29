/* ============================================================================
   ishur.io · the client board's first-run video and guided tour (28/11/2026)
   ----------------------------------------------------------------------------
   Replaces assets/tour.js (removed). account.html loads this file too and hands its own short list through
   IshurTour.start('account', steps): the same card and spotlight, no video, no "?" button there.
   Everything lives here and in board-guide.css; the board only loads this file
   and calls IshurGuide.boardReady({ token, demo, staff, over }) from render().

   What it does
     · first entry to an event's board on this device → a short intro video
       (poster first, the file is fetched only when play is pressed) → the tour.
       Once per event per device (ishur_guide:<token>); a device that already saw
       the old tour (ishur_tour_dashboard) is not interrupted again.
     · never by itself for the team (data.viewer.staff or a back-office session in
       this browser), in the site's preview embed, inside the app, or after the event.
     · only after the terms window (IshurConsent.ready) has let the visitor in, and never over another open window.
     · a "?" button in the header reopens the tour or the video at any time.

   The tour
     · the overlay is position:fixed and drawn in viewport coordinates, so it can
       never change the page's size or scroll (the old tour's cards were absolute
       in the document and stretched it).
     · the page scrolls only when the step's element (and room for the card) is
       not on screen, and the card is placed only after the scroll has ended.
     · the cut-out follows the element every frame (late cards, translations,
       a redraw that replaces the node).
     · steps name their element by a list of selectors; a missing one is skipped,
       a folded section is opened for its step and folded back afterwards.

   Other code may use:
     IshurGuide.tour()            start the tour            [data-guide-open="tour"]
     IshurGuide.video()           open the intro video      [data-guide-open="video"]
     IshurGuide.close()
     IshurGuide.current()         { id, i, n, el, ready, scrolled, cut:{x,y,w,h}, pad, folds } | null   (folds: sections opened for this step)
     IshurGuide.STEPS             the step list (ids + selectors) — add selectors here when a section is renamed.
                                  A page element can also name its step itself: data-tour="<step id>" wins over every selector.
   ========================================================================== */
(function () {
  'use strict';
  if (window.IshurGuide) return;

  var SRC = (document.currentScript && document.currentScript.src) || 'assets/board-guide.js';
  var BASE = SRC.replace(/board-guide\.js(\?.*)?$/, '');
  /* the stamp on board-guide.css and on the video files. The page stamps this script by its content (scripts/stamp-assets.py);
     this file's own assets are not in the page, so bump BUILD whenever the css or a file under assets/guide/ changes. */
  var BUILD = '20261129f', VER = BUILD;
  var MEDIA = BASE + 'guide/';
  var PAD = 6, GAP = 12, EDGE = 8, RADIUS = 8;

  /* ── the look comes from board-guide.css; nothing opens before it has loaded ── */
  var cssReady = new Promise(function (res) {
    var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = BASE + 'board-guide.css?v=' + VER;
    l.onload = function () { res(true); }; l.onerror = function () { res(false); };
    document.head.appendChild(l);
    setTimeout(function () { res(!!l.sheet); }, 4000);
  });

  /* ── storage: the board's own per-device prefs when present, always in try/catch ── */
  var mem = {};
  function get(k) { try { if (window.IshurBoardPrefs) return IshurBoardPrefs.get(k); var v = localStorage.getItem(k); if (v != null) return v; } catch (e) {} return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; }
  function set(k, v) { mem[k] = v; try { if (window.IshurBoardPrefs) IshurBoardPrefs.set(k, v); else localStorage.setItem(k, v); } catch (e) {} }
  function raw(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }

  var QS; try { QS = new URLSearchParams(location.search); } catch (e) { QS = { get: function () { return null; } }; }
  var ctx = { token: (QS.get('t') || '').trim(), demo: QS.get('demo') === '1' || location.hash === '#demo', staff: false, over: false, ready: false };
  function key() { return 'ishur_guide:' + (ctx.token || (ctx.demo ? 'demo' : 'board')); }
  function inApp() { return document.documentElement.classList.contains('in-app'); }
  function preview() { return QS.get('preview') === '1' || document.body.classList.contains('preview'); }
  /* the team: the worker recognised a staff viewer, or the back office is signed in on this browser */
  function staff() { return !!(ctx.staff || document.getElementById('staffBadge') || raw('ishur_calls_key') || /^us\./.test(raw('ishur_session'))); }
  function seen() { return !!(get(key()) || raw('ishur_tour_dashboard')); }
  function reduced() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }
  function rtl() { try { return getComputedStyle(document.documentElement).direction === 'rtl'; } catch (e) { return true; } }
  function T(s) { return window.IshurTerms ? IshurTerms.t(s) : s; }
  function track(ev, p) { try { if (window.posthog && posthog.capture) posthog.capture(ev, p || {}); } catch (e) {} }
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ── the steps. sel: first match that is on the page and fits the screen wins. ── */
  var CH = { see: 'מה רואים בלוח', guests: 'המוזמנים שלכם', invite: 'ההזמנה', sends: 'מתי ההודעות יוצאות', self: 'עושים לבד', help: 'עזרה' };
  var STEPS = [
    { id: 'status', ch: 'see', sel: ['[data-tour="status"]', '#kpis', '#statusCard', '[data-section="status"]'],
      title: 'המצב במבט אחד', text: 'כמה אישרו, כמה לא מגיעים וכמה עדיין מתלבטים. המספרים מתעדכנים לבד, ולחיצה על קובייה מסננת את הרשימה.' },
    { id: 'filters', ch: 'guests', sel: ['[data-tour="filters"]', '#filters'],
      title: 'סינון הרשימה', text: 'לחצו על קבוצה כדי לראות רק אותה: מי אישר, מי לא מגיע ומי עוד לא ענה.' },
    { id: 'search', ch: 'guests', sel: ['[data-tour="search"]', '.gsearch-w', '#gsearch'],
      title: 'חיפוש מוזמן', text: 'הקלידו שם, טלפון או מספר שולחן. הרשימה מצטמצמת תוך כדי הקלדה.' },
    { id: 'row', ch: 'guests', sel: ['[data-tour="row"]', '#rows > :first-child', '.rows-h'],
      title: 'עדכון תשובה בעצמכם', text: 'מישהו ענה לכם בטלפון? לחצו על שלוש הנקודות בסוף השורה שלו ובחרו תשובה. לחיצה על השם פותחת עריכה של השם והטלפון.' },
    { id: 'export', ch: 'guests', sel: ['[data-tour="export"]', '#guestsCard .gl-acts', '#exportCsv'],
      title: 'ייצוא, הדפסה והושבה', text: 'מכאן מורידים את הרשימה לאקסל, מדפיסים אותה ומסדרים את השולחנות.' },
    { id: 'add', ch: 'guests', sel: ['[data-tour="add"]', '#gaddCard .gadd', '#tierAdd .gadd', '#gaddCard', '#tierAdd', '[data-section="add-guests"] > .card-h'],
      title: 'הוספת מוזמן', text: 'שכחתם מישהו? ממלאים שם, טלפון וכמה מגיעים, ולוחצים שליחה. אם ההזמנות כבר יצאו, הוא מקבל הזמנה מיד.' },
    { id: 'invite', ch: 'invite', sel: ['[data-tour="invite"]', '#mediaCard > .card-b', '#mediaPrev', '#mediaCard', '[data-section="invite"] > .card-h'],
      title: 'ההזמנה שלכם', text: 'זו התמונה או הסרטון שהמוזמנים מקבלים. אפשר להחליף אותם בעצמכם עד 48 שעות לפני השליחה הראשונה.' },
    { id: 'wording', ch: 'invite', sel: ['[data-tour="wording"]', '#ctBlock', '#pvBtn'],
      title: 'נוסח ההזמנה', text: 'בוחרים נוסח אחר או כותבים נוסח אישי. הכפתור "איך זה נראה למוזמנים" מראה את ההודעה בדיוק כמו בוואטסאפ.' },
    { id: 'names', ch: 'invite', sel: ['[data-tour="names"]', '#ctGn'],
      title: 'עם שם או בלי שם', text: 'כאן מחליטים אם ההודעות פונות לכל מוזמן בשמו, או נשלחות בלי שם.' },
    { id: 'sends', ch: 'sends', sel: ['[data-tour="sends"]', '#sends', '#sendsCard', '[data-section="sends"] > .card-h'],
      title: 'לוח השליחות', text: 'כל שורה היא סבב: ההזמנה, התזכורות, השיחות והודעת יום האירוע. ליד כל סבב רשום מתי הוא יוצא.' },
    { id: 'state', ch: 'sends', sel: ['[data-tour="send-state"]', '#sends .send.sent', '#sends .send:first-child', '#sends > :first-child'],
      title: 'מתוזמן, בתהליך, בוצע', text: 'מתוזמן: הסבב ייצא בתאריך שלו. בתהליך: ההודעות יוצאות עכשיו. בוצע: הסבב הסתיים, והאות i מראה את התוצאות.' },
    { id: 'date', ch: 'sends', sel: ['[data-tour="send-date"]', '#sends .send-edit', '#changeNote'],
      title: 'שינוי תאריך', text: 'רוצים להזיז סבב? לוחצים על "שינוי תאריך" ובוחרים יום אחר. אפשר עד 06:00 בבוקר של יום השליחה.' },
    { id: 'journey', ch: 'self', sel: ['[data-tour="journey"]', '#journeyCard', '#journeyBody > :first-child', '[data-section="journey"] > .card-h'],
      title: 'התאמה אישית', text: 'כאן מחליטים מה האורחים נשאלים אחרי שהם מאשרים הגעה: הסעה, מנה או שאלה משלכם. מפעילים, שומרים, וזה נכנס לתוקף.' },
    { id: 'modules', ch: 'self', sel: ['[data-tour="modules"]', '[data-section="modules-shuttle"]', '[data-section="modules-food"]', '[data-section="modules-choices"]', '[data-section="modules-custom"]', '[data-section^="modules-"] > .card-h', '[data-mod] > .card-h', '#extraCard'],
      title: 'הסעות ומנות', text: 'כאן רואים מי ביקש הסעה ואיזו מנה כל אחד בחר, כדי להעביר לאולם ולחברת ההסעות.' },
    { id: 'gifts', ch: 'self', sel: ['[data-tour="gifts"]', '#giftBox', '#giftsCard', '[data-section="gifts"] > .card-h'],
      title: 'מתנות', text: 'מדביקים קישור ביט או פייבוקס ושומרים. מי שמאשר הגעה מקבל את הקישור יחד עם האישור.',
      /* the section that also holds the navigation link and the group link */
      alt: [{ when: '#giftsCard #navIn, #giftsCard #shareTxt', title: 'מתנות וקישורים', text: 'קישור למתנה, קישור ניווט וקישור לקבוצת הוואטסאפ, במקום אחד. מדביקים, שומרים, והאורחים מקבלים אותם בהודעות.' }] },
    { id: 'links', ch: 'self', sel: ['[data-tour="links"]', '#shareTxt', '#shareCard .card-h', '[data-section="links"] > .card-h'],
      title: 'קישור לקבוצה', text: 'שלחו את ההודעה הזו לקבוצת הוואטסאפ של המשפחה. מי שנרשם דרכה נכנס לרשימה לבד.' },
    { id: 'addons', ch: 'self', sel: ['[data-tour="addons"]', '#addonsHead', '#addonsCard .card-h', '[data-section="addons"] > .card-h'],
      title: 'שדרוגים ותוספות', text: 'צריכים סבב שיחות, שליחה נוספת או עוד מוזמנים? מזמינים כאן ומשלמים בקישור מאובטח.' },
    { id: 'stop', ch: 'self', sel: ['[data-tour="stop"]', '#stopCard', '#stopCard .card-h', '[data-section="account"] > .card-h'],
      title: 'עצירה או ביטול', text: 'האירוע נדחה או בוטל? כאן עוצרים את כל השליחות בלחיצה אחת, ואפשר להודיע למוזמנים.' },
    { id: 'account', ch: 'help', sel: ['[data-tour="account"]', '#acctBtn'],
      title: 'האירועים שלי וההגדרות', text: 'הכפתור הזה פותח את האזור האישי ואת ההגדרות: מכאן מחליפים אירוע ומשנים את שפת הלוח.',
      /* the settings window that also holds the invoices and the stop button */
      alt: [{ when: '#settingsDlg, [data-set="stop"], #set-stop', title: 'האירועים שלי וההגדרות', text: 'הכפתור הזה פותח את ההגדרות: כאן מחליפים אירוע, משנים את שפת הלוח, מוצאים את החשבוניות ועוצרים את השליחות.' }] },
    { id: 'help', ch: 'help', sel: ['#igHelp', '[data-tour="help"]', '#wa'],
      title: 'צריכים עזרה?', text: 'הכפתור הזה פותח שוב את הסיור ואת סרטון ההכרות. ולכל שאלה אנחנו זמינים בוואטסאפ.' }
  ];

  /* ── finding a step's element ── */
  function shown(el) {
    if (!el || !el.isConnected) return false;
    var r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    var cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  /* what is folded on the way up from el (el included): each entry knows how to open and how to put back */
  function folds(el) {
    var out = [];
    for (var p = el; p && p !== document.body; p = p.parentElement) (function (p) {
      if (p.classList.contains('sec-closed')) out.push({ open: function () { p.classList.remove('sec-closed'); aria(p, true); }, back: function () { p.classList.add('sec-closed'); aria(p, false); } });
      else if (p.tagName === 'DETAILS' && !p.open) out.push({ open: function () { p.open = true; }, back: function () { p.open = false; } });
      else if (p.classList.contains('acc-body') && !p.classList.contains('open')) out.push({ open: function () { p.classList.add('open'); }, back: function () { p.classList.remove('open'); } });
      else if (p.classList.contains('collapsed') || p.classList.contains('is-collapsed') || p.classList.contains('is-closed')) {
        var had = ['collapsed', 'is-collapsed', 'is-closed'].filter(function (c) { return p.classList.contains(c); });
        out.push({ open: function () { had.forEach(function (c) { p.classList.remove(c); }); aria(p, true); }, back: function () { had.forEach(function (c) { p.classList.add(c); }); aria(p, false); } });
      }
      else if (p.getAttribute('data-collapsed') === 'true' || p.getAttribute('data-open') === 'false') {
        var a = p.getAttribute('data-collapsed') === 'true' ? ['data-collapsed', 'false', 'true'] : ['data-open', 'true', 'false'];
        out.push({ open: function () { p.setAttribute(a[0], a[1]); aria(p, true); }, back: function () { p.setAttribute(a[0], a[2]); aria(p, false); } });
      }
    })(p);
    return out;
  }
  function aria(sec, open) { var b = sec.querySelector('.sec-tog,[data-sec-tog]'); if (b && b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', open ? 'true' : 'false'); }
  /* last resort for a layout this file does not know: press the section's own toggle, and press it again to put it back */
  function toggleOf(el) {
    var sec = el.closest && el.closest('section,[data-sec],.card'); if (!sec) return null;
    var b = sec.querySelector('[aria-expanded="false"][aria-controls],.sec-tog[aria-expanded="false"]'); if (!b) return null;
    return { open: function () { b.click(); }, back: function () { if (b.isConnected && b.getAttribute('aria-expanded') === 'true') b.click(); } };
  }
  function insets() {
    var p = probe(); var st = p ? getComputedStyle(p) : null;
    var top = (st && parseFloat(st.paddingTop)) || 0, bot = (st && parseFloat(st.paddingBottom)) || 0;
    return { top: top + EDGE, bottom: bot + (inApp() ? 96 : 0) + EDGE };   /* 96px: the app's floating tab bar (assets/ux.js) */
  }
  var probeEl = null;
  function probe() { if (!probeEl || !probeEl.isConnected) { probeEl = h('div', 'ig-probe'); document.body.appendChild(probeEl); } return probeEl; }
  function vp() { return { w: document.documentElement.clientWidth || window.innerWidth, h: window.innerHeight }; }

  /* resolve(step, keep): the element to point at. keep=true leaves the folded sections open and returns how to fold them back. */
  function resolve(step, keep) {
    var v = vp(), ins = insets(), room = v.h - ins.top - ins.bottom - CARD_EST - GAP * 2 - PAD * 2, firstOk = null;
    for (var i = 0; i < step.sel.length; i++) {
      var el = null; try { el = document.querySelector(step.sel[i]); } catch (e) {}
      if (!el || el.closest('[hidden]')) continue;
      var f = folds(el); f.forEach(function (x) { x.open(); });
      if (!shown(el)) { var t = !f.length && toggleOf(el); if (t) { t.open(); f.push(t); } }
      var ok = shown(el), fits = ok && el.getBoundingClientRect().height <= room;
      if (ok && fits) { if (!keep) undo(f); return { el: el, back: f }; }
      undo(f);
      if (ok && !firstOk) firstOk = step.sel[i];
    }
    if (firstOk) { var e2 = document.querySelector(firstOk), f2 = folds(e2); f2.forEach(function (x) { x.open(); }); if (!keep) undo(f2); return { el: e2, back: f2 }; }
    return null;
  }
  function undo(list) { for (var i = (list || []).length - 1; i >= 0; i--) { try { list[i].back(); } catch (e) {} } }
  var CARD_EST = 230;

  /* ── shared: focus trap ── */
  function trap(box, e) {
    if (e.key !== 'Tab') return;
    var f = Array.prototype.filter.call(box.querySelectorAll('button,[href],video[controls],[tabindex]:not([tabindex="-1"])'), function (x) { return !x.disabled && x.offsetParent !== null; });
    if (!f.length) { e.preventDefault(); return; }
    var first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || !box.contains(a))) { e.preventDefault(); last.focus({ preventScroll: true }); }
    else if (!e.shiftKey && (a === last || !box.contains(a))) { e.preventDefault(); first.focus({ preventScroll: true }); }
  }
  function refocus(el) { try { if (el && el.isConnected && el.focus) el.focus({ preventScroll: true }); } catch (e) {} }

  /* ══ the tour ══════════════════════════════════════════════════════════════ */
  var S = null;   /* the running tour */
  function tour(opts) {
    opts = opts || {};
    if (S || M) return Promise.resolve(false);
    var opener = opts.opener || document.activeElement;
    return cssReady.then(function (ok) {
      if (!ok || S || M) return false;
      var src = opts.steps || STEPS;
      var list = src.filter(function (s) { return !!resolve(s, false); });
      if (!list.length) return false;
      var root = h('div', 'ig-root');
      root.innerHTML = '<svg class="ig-dim" aria-hidden="true" focusable="false"><path fill-rule="evenodd"/></svg><div class="ig-ring" aria-hidden="true"></div>' +
        '<div class="ig-card" role="dialog" aria-modal="true" aria-labelledby="igT" aria-describedby="igX" tabindex="-1">' +
        '<button type="button" class="ig-x" data-g="close" aria-label="סגירת הסיור"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button>' +
        '<div class="ig-eye"><span class="ig-ch"></span><span class="ig-n" aria-live="polite"></span></div>' +
        '<h3 class="ig-t" id="igT"></h3><p class="ig-p" id="igX"></p>' +
        '<div class="ig-dots" aria-hidden="true"></div>' +
        '<div class="ig-b"><button type="button" class="ig-btn" data-g="prev">הקודם</button><button type="button" class="ig-btn ig-go" data-g="next">הבא</button><button type="button" class="ig-skip" data-g="skip">דלגו על הסיור</button></div></div>';
      document.body.appendChild(root);
      S = { root: root, path: root.querySelector('path'), ring: root.querySelector('.ig-ring'), card: root.querySelector('.ig-card'),
            list: list, all: src, done: opts.done || null, i: -1, id: '', el: null, back: [], ready: false, scrolled: false, run: 0, opener: opener, cut: null, last: '', auto: !!opts.auto };
      S.card.addEventListener('click', function (e) {
        var b = e.target.closest('[data-g]'); if (!b) return;
        var g = b.getAttribute('data-g'); if (g === 'next') next(); else if (g === 'prev') prev(); else close(g === 'skip' ? 'skip' : 'close');
      });
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
      if (window.ResizeObserver) { S.ro = new ResizeObserver(place); S.ro.observe(S.card); S.ro.observe(document.documentElement); }
      S.raf = requestAnimationFrame(tick);
      track('guide_started', { steps: list.length, auto: !!opts.auto });
      go(0, 1);
      return true;
    });
  }
  function onKey(e) {
    if (!S) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close('esc'); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); var fwd = (e.key === 'ArrowLeft') === rtl(); if (fwd) next(); else prev(); return; }
    trap(S.card, e);
  }
  function next() { if (!S || !S.ready) return; if (S.i >= S.list.length - 1) close('done'); else go(S.i + 1, 1); }
  function prev() { if (S && S.ready && S.i > 0) go(S.i - 1, -1); }

  function go(i, dir) {
    if (!S) return;
    var run = ++S.run; S.ready = false; S.root.classList.remove('ig-on');
    undo(S.back); S.back = [];
    /* the page may have changed since the last step: rebuild the list around where we are */
    var cur = S.list[i] || S.list[S.i];
    S.list = S.all.filter(function (s) { return s === cur || !!resolve(s, false); });
    i = Math.max(0, S.list.indexOf(cur));
    var hit = null;
    while (i >= 0 && i < S.list.length && !(hit = resolve(S.list[i], true))) { S.list.splice(i, 1); if (dir < 0) i--; }
    if (!hit) { if (dir < 0 && S.list.length) { go(0, 1); return; } close('done'); return; }
    var step = S.list[i]; S.i = i; S.id = step.id; S.el = hit.el; S.back = hit.back; S.sel = step;
    paint(step);
    var y0 = window.scrollY;
    /* scroll only when the element, with room for the card beside it, is not already on screen */
    var need = !fitsNow(hit.el);
    if (need) {
      var r = hit.el.getBoundingClientRect(), v = vp(), ins = insets(), ch = S.card.offsetHeight || CARD_EST;
      var group = r.height + PAD * 2 + GAP + ch, free = v.h - ins.top - ins.bottom;
      var want = ins.top + Math.max(PAD, (free - group) / 2 + PAD);
      var smooth = !reduced();
      try { window.scrollBy({ top: r.top - want, left: 0, behavior: smooth ? 'smooth' : 'auto' }); } catch (e) { window.scrollBy(0, r.top - want); }
    }
    settle(run, function () {
      if (!S || S.run !== run) return;
      /* a page that scrolls inside its own container, not the window */
      if (need && !onScreen(S.el)) { try { S.el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) {} }
      S.scrolled = Math.abs(window.scrollY - y0) > 0.5;
      place(); S.ready = true; S.root.classList.add('ig-on');
      refocus(S.card.querySelector('.ig-go'));
      track('guide_step', { id: step.id, i: i + 1, n: S.list.length });
    });
  }
  function onScreen(el) { var r = el.getBoundingClientRect(), v = vp(), ins = insets(); return r.top - PAD >= ins.top - EDGE && r.bottom + PAD <= v.h - ins.bottom + EDGE && r.width > 0; }
  function fitsNow(el) {
    if (!onScreen(el)) return false;
    var r = el.getBoundingClientRect(), v = vp(), ins = insets(), ch = S.card.offsetHeight || CARD_EST, cw = S.card.offsetWidth || 320;
    var below = v.h - ins.bottom - (r.bottom + PAD) - GAP, above = (r.top - PAD) - ins.top - GAP;
    var side = Math.max(r.left - PAD - GAP - EDGE, v.w - (r.right + PAD) - GAP - EDGE);
    return ch <= below || ch <= above || (cw <= side && ch <= v.h - ins.top - ins.bottom);
  }
  /* wait until the page has stopped moving: same scroll position and same element position for 140ms */
  function settle(run, done) {
    var t0 = performance.now(), still = t0, ly = window.scrollY, lt = S.el.getBoundingClientRect().top;
    (function loop() {
      if (!S || S.run !== run) return;
      var now = performance.now(), y = window.scrollY, t = S.el.isConnected ? S.el.getBoundingClientRect().top : lt;
      if (Math.abs(y - ly) > 0.5 || Math.abs(t - lt) > 0.5) { still = now; ly = y; lt = t; }
      if (now - still >= 140 || now - t0 > 2500) { done(); return; }
      requestAnimationFrame(loop);
    })();
  }
  /* a step may carry other words for a board that is built differently: the first alt whose `when` is on the page wins */
  function words(step) {
    for (var k = 0; k < (step.alt || []).length; k++) { try { if (document.querySelector(step.alt[k].when)) return step.alt[k]; } catch (e) {} }
    return step;
  }
  function paint(step) {
    var c = S.card, n = S.list.length, i = S.i, w = words(step);
    c.querySelector('.ig-ch').textContent = T(CH[step.ch] || '');
    c.querySelector('.ig-n').textContent = 'שלב ' + (i + 1) + ' מתוך ' + n;
    c.querySelector('.ig-t').textContent = T(w.title);
    c.querySelector('.ig-p').textContent = T(w.text);
    var d = c.querySelector('.ig-dots'); d.textContent = '';
    for (var k = 0; k < n; k++) d.appendChild(h('i', k === i ? 'on' : (k < i ? 'was' : '')));
    c.querySelector('[data-g="prev"]').hidden = i === 0;
    c.querySelector('[data-g="next"]').textContent = i === n - 1 ? 'סיום' : 'הבא';
    c.querySelector('[data-g="skip"]').hidden = i === n - 1;
  }
  /* every frame: the element moved, grew, or was replaced by a redraw → follow it */
  function tick() {
    if (!S) return;
    S.raf = requestAnimationFrame(tick);
    if (!S.el || !S.el.isConnected || (S.ready && !shown(S.el))) {
      if (!S.ready) return;
      var hit = resolve(S.sel, true);
      if (hit) { undo(S.back); S.back = hit.back; hit.back.forEach(function (x) { x.open(); }); S.el = hit.el; S.last = ''; }
      else { go(S.i, 1); return; }
    }
    var r = S.el.getBoundingClientRect(), sig = r.left + ',' + r.top + ',' + r.width + ',' + r.height + ',' + window.innerWidth + ',' + window.innerHeight;
    if (sig !== S.last) place();
  }
  function place() {
    if (!S || !S.el || !S.el.isConnected) return;
    var r = S.el.getBoundingClientRect(), v = vp(), ins = insets();
    S.last = r.left + ',' + r.top + ',' + r.width + ',' + r.height + ',' + window.innerWidth + ',' + window.innerHeight;
    /* the cut-out: the element + PAD, never past the screen's edge */
    var x = Math.max(0, r.left - PAD), y = Math.max(0, r.top - PAD), x2 = Math.min(v.w, r.right + PAD), y2 = Math.min(v.h, r.bottom + PAD);
    var w = Math.max(0, x2 - x), hh = Math.max(0, y2 - y), rad = Math.min(RADIUS, w / 2, hh / 2);
    S.cut = { x: x, y: y, w: w, h: hh };
    var W = Math.max(v.w, window.innerWidth), H = v.h;
    S.path.setAttribute('d', 'M0 0H' + W + 'V' + H + 'H0Z' + (w && hh ? 'M' + (x + rad) + ' ' + y + 'h' + (w - 2 * rad) + 'a' + rad + ' ' + rad + ' 0 0 1 ' + rad + ' ' + rad + 'v' + (hh - 2 * rad) + 'a' + rad + ' ' + rad + ' 0 0 1 -' + rad + ' ' + rad + 'h-' + (w - 2 * rad) + 'a' + rad + ' ' + rad + ' 0 0 1 -' + rad + ' -' + rad + 'v-' + (hh - 2 * rad) + 'a' + rad + ' ' + rad + ' 0 0 1 ' + rad + ' -' + rad + 'Z' : ''));
    S.ring.style.transform = 'translate(' + x + 'px,' + y + 'px)'; S.ring.style.width = w + 'px'; S.ring.style.height = hh + 'px';
    /* the card: below when it fits, else above, else beside, else wherever there is more room — always inside the screen */
    var c = S.card, cw = c.offsetWidth, ch = c.offsetHeight;
    var below = v.h - ins.bottom - y2 - GAP, above = y - ins.top - GAP, cx, cy;
    cx = x + w / 2 - cw / 2;
    if (ch <= below) cy = y2 + GAP;
    else if (ch <= above) cy = y - GAP - ch;
    else {
      var right = v.w - x2 - GAP - EDGE, left = x - GAP - EDGE;
      if (cw <= right || cw <= left) { cx = cw <= (rtl() ? left : right) ? (rtl() ? x - GAP - cw : x2 + GAP) : (cw <= right ? x2 + GAP : x - GAP - cw); cy = y + hh / 2 - ch / 2; }
      else cy = below >= above ? v.h - ins.bottom - ch : ins.top;
    }
    cx = Math.max(EDGE, Math.min(v.w - cw - EDGE, cx));
    cy = Math.max(ins.top, Math.min(v.h - ins.bottom - ch, cy));
    c.style.transform = 'translate(' + Math.round(cx) + 'px,' + Math.round(cy) + 'px)';
  }
  function close(why) {
    if (!S) return;
    var s = S; S = null;
    cancelAnimationFrame(s.raf); if (s.ro) s.ro.disconnect();
    document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true);
    undo(s.back); s.root.remove();
    refocus(s.opener && s.opener.isConnected && s.opener !== document.body ? s.opener : document.getElementById('igHelp'));
    track('guide_closed', { why: why || 'close', at: s.id, i: s.i + 1, n: s.list.length });
    if (s.done) { try { s.done(why); } catch (e) {} }
  }

  /* ══ the intro video ═══════════════════════════════════════════════════════ */
  var M = null;
  function wide() { return window.innerWidth >= 900 && window.innerHeight >= 600; }
  function mediaName() { return 'board-intro-' + (wide() ? 'wide' : 'phone'); }
  /* video(opts): opts.auto = the first-run flow (a file that does not load → straight to the tour) */
  var VIDEO_ON = !!(window.ISHUR_CONFIG && window.ISHUR_CONFIG.boardIntroVideo === true) || window.__ishurIntroVideo === true || /[?&]introvideo=1/.test(location.search);
  function video(opts) {
    opts = opts || {};
    if (S || M) return Promise.resolve(false);
    /* 29/11: the intro video waits for Richard's approval — until ISHUR_CONFIG.boardIntroVideo is true the first run goes straight to the tour */
    if (!VIDEO_ON) return tour({ opener: opts.opener || document.activeElement, auto: opts.auto });
    var opener = opts.opener || document.activeElement, name = mediaName();
    return cssReady.then(function (ok) {
      if (!ok || S || M) return false;
      return new Promise(function (res) {
        /* the poster decides: no poster (offline, file missing) → no video modal, the tour starts instead */
        var img = new Image(), done = false;
        var t = setTimeout(function () { fin(false); }, 6000);
        function fin(good) { if (done) return; done = true; clearTimeout(t); if (!good) { track('guide_video_unavailable', { at: 'poster' }); tour({ opener: opener, auto: opts.auto }).then(res); return; } openModal(img, name, opener, opts); res(true); }
        img.onload = function () { fin(true); }; img.onerror = function () { fin(false); };
        img.alt = ''; img.src = MEDIA + name + '.jpg?v=' + VER;
      });
    });
  }
  function openModal(img, name, opener, opts) {
    if (S || M) return;
    var root = h('div', 'ig-m');
    root.innerHTML = '<div class="ig-mbox ' + (name.indexOf('wide') > 0 ? 'wide' : 'tall') + '" role="dialog" aria-modal="true" aria-labelledby="igMT" aria-describedby="igMS" tabindex="-1">' +
      '<button type="button" class="ig-x" data-m="close" aria-label="סגירה"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></button>' +
      '<h2 class="ig-mt" id="igMT">הכירו את לוח הבקרה</h2><p class="ig-ms" id="igMS">דקה אחת, ותדעו לעשות כמעט הכל בעצמכם.</p>' +
      '<div class="ig-stage"><button type="button" class="ig-play" data-m="play" aria-label="הפעלת הסרטון"><span class="ig-pb" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></span></button></div>' +
      '<div class="ig-mb"><button type="button" class="ig-btn ig-go" data-m="tour">להתחיל סיור מודרך</button><button type="button" class="ig-btn" data-m="skip">דילוג על הסרטון</button></div>' +
      '<button type="button" class="ig-skip ig-never" data-m="never">אל תציג שוב</button></div>';
    var box = root.querySelector('.ig-mbox'), stage = root.querySelector('.ig-stage'), playB = root.querySelector('.ig-play');
    img.className = 'ig-poster'; playB.insertBefore(img, playB.firstChild);
    if (!opts.auto) { root.querySelector('[data-m="skip"]').hidden = true; root.querySelector('.ig-never').hidden = true; }
    document.body.appendChild(root);
    M = { root: root, box: box, opener: opener, auto: !!opts.auto, vid: null };
    function key(e) { if (!M) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeModal('esc'); return; } trap(box, e); }
    M.key = key; document.addEventListener('keydown', key, true);
    function play() {
      if (M.vid) return;
      var v = document.createElement('video'); v.className = 'ig-video'; v.controls = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'; v.poster = img.src;
      v.setAttribute('aria-label', 'סרטון הכרות עם לוח הבקרה, עם כתוביות');
      var failed = false, left = 2;
      function fail() { if (failed || !M) return; failed = true; track('guide_video_unavailable', { at: 'file' }); toTour(); }
      ['mp4', 'webm'].forEach(function (ext) { var s = document.createElement('source'); s.src = MEDIA + name + '.' + ext + '?v=' + VER; s.type = 'video/' + ext; s.addEventListener('error', function () { if (--left <= 0) fail(); }); v.appendChild(s); });
      v.addEventListener('error', fail);
      v.addEventListener('ended', function () { if (M) { box.classList.add('ended'); refocus(root.querySelector('[data-m="tour"]')); } });
      M.vid = v; stage.textContent = ''; stage.appendChild(v); box.classList.add('playing');
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      refocus(v); track('guide_video_play', { name: name, auto: M.auto });
    }
    function toTour() { var op = M && M.opener, a = M && M.auto; closeModal('tour', true); tour({ opener: op, auto: a }); }
    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-m]'); if (!b) return;
      var m = b.getAttribute('data-m');
      if (m === 'play') play(); else if (m === 'tour' || m === 'skip') toTour(); else closeModal(m);
    });
    requestAnimationFrame(function () { root.classList.add('ig-on'); refocus(playB); });
    track('guide_video_shown', { name: name, auto: !!opts.auto });
  }
  function closeModal(why, quiet) {
    if (!M) return;
    var m = M; M = null;
    document.removeEventListener('keydown', m.key, true);
    if (m.vid) { try { m.vid.pause(); m.vid.removeAttribute('src'); m.vid.textContent = ''; m.vid.load(); } catch (e) {} }
    m.root.remove();
    if (!quiet) refocus(m.opener && m.opener.isConnected && m.opener !== document.body ? m.opener : document.getElementById('igHelp'));
    track('guide_video_closed', { why: why || 'close' });
  }

  /* ══ the "?" button and its short menu ═════════════════════════════════════ */
  function helpButton() {
    if (document.getElementById('igHelp') || inApp() || preview()) return;
    /* a page on the design language (body.ic-scope, assets/controls.css): the "?" is one of its buttons, in the header's own button row
       (.top-acts, next to the theme and account buttons) and its menu is an ic-menu. Other pages keep the guide's own look. */
    var ds = document.body.classList.contains('ic-scope'), row = ds && document.querySelector('header .top-acts');
    var host = row || document.querySelector('header.top') || document.querySelector('header');
    var w = h('div', 'ig-help' + (row ? ' ig-in' : host ? '' : ' ig-float') + (ds ? ' ig-ds' : ''));
    var bc = ds ? 'ic-btn ' + (host ? 'ic-btn-inverse ic-btn-sm' : 'ic-btn-primary') + ' ic-btn-icon ig-hb' : 'ig-hb', mc = ds ? 'ig-menu ic-menu' : 'ig-menu', ic = ds ? ' class="ic-menu-i"' : '';
    w.innerHTML = '<button type="button" class="' + bc + '" id="igHelp" aria-haspopup="true" aria-expanded="false" aria-controls="igMenu" aria-label="עזרה והדרכה"><span aria-hidden="true">?</span></button>' +
      '<div class="' + mc + '" id="igMenu" role="menu" hidden>' +
      '<button type="button"' + ic + ' role="menuitem" data-guide-open="tour">סיור מודרך</button>' +
      (VIDEO_ON ? '<button type="button"' + ic + ' role="menuitem" data-guide-open="video">סרטון הכרות</button>' : '') +
      '<a' + ic + ' role="menuitem" data-ig-wa target="_blank" rel="noopener" hidden>דברו איתנו בוואטסאפ</a></div>';
    (host || document.body).appendChild(w);
    var b = w.querySelector('#igHelp'), m = w.querySelector('#igMenu');
    function shut(focus) { if (m.hidden) return; m.hidden = true; b.setAttribute('aria-expanded', 'false'); if (focus) refocus(b); }
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (!m.hidden) { shut(); return; }
      var wa = document.getElementById('wa'), a = m.querySelector('[data-ig-wa]');
      if (wa && wa.getAttribute('href') && wa.getAttribute('href') !== '#') { a.href = wa.href; a.hidden = false; } else a.hidden = true;
      m.hidden = false; b.setAttribute('aria-expanded', 'true'); refocus(m.querySelector('[role=menuitem]'));
    });
    document.addEventListener('click', function (e) { if (!w.contains(e.target)) shut(); });
    w.addEventListener('keydown', function (e) {
      if (m.hidden) return;
      if (e.key === 'Escape') { e.stopPropagation(); shut(true); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      var it = Array.prototype.filter.call(m.querySelectorAll('[role=menuitem]'), function (x) { return !x.hidden; }), k = it.indexOf(document.activeElement);
      e.preventDefault(); refocus(it[(k + (e.key === 'ArrowDown' ? 1 : it.length - 1)) % it.length]);
    });
    w.addEventListener('click', function (e) { if (e.target.closest('[role=menuitem]')) shut(); });
  }
  /* anything on the page may carry data-guide-open="tour|video" (and the old data-tour-open) */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-guide-open],[data-tour-open]'); if (!a) return;
    e.preventDefault();
    var opener = document.getElementById('igHelp') || a;
    if (pageSteps && !ctx.ready) { startPage(pageName, null, { force: true, opener: a }); return; }
    if (a.getAttribute('data-guide-open') === 'video') video({ opener: opener }); else tour({ opener: opener });
  });

  /* ══ first run ═════════════════════════════════════════════════════════════ */
  var tried = {};
  function eligible() { return ctx.ready && !inApp() && !preview() && !staff() && !ctx.over && !seen(); }
  /* another window is open over the board (a date to pick, a confirm, the code screen) → not now */
  function busy() {
    var main = document.getElementById('main'); if (main && main.hidden) return true;
    if (window.IshurConsent && IshurConsent.state === 'asking') return true;
    /* only a window that is actually on screen: the board keeps its dialogs (#settingsDlg, #tierPop) in the page, hidden, between uses */
    return Array.prototype.some.call(document.querySelectorAll('.dpop,.kpad,.ux-dlg,.icg,[aria-modal="true"]:not(.ig-card):not(.ig-mbox)'), function (el) {
      return !el.closest('[hidden]') && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    });
  }
  function boardReady(c) {
    c = c || {};
    if (c.token != null) ctx.token = String(c.token || '').trim();
    if (c.demo != null) ctx.demo = !!c.demo;
    ctx.staff = !!c.staff; ctx.over = !!c.over; ctx.ready = true;
    helpButton();
    var k = key(); if (tried[k]) return; tried[k] = 1;
    if (!eligible()) return;
    /* after the terms window (assets/consent-gate.js) has let the visitor in, and not on top of another open window:
       a few tries, a second apart, then it is left for the "?" button */
    var tries = 0;
    function go() {
      if (!eligible() || S || M) return;
      if (busy()) { if (++tries < 12) setTimeout(go, 1000); return; }
      set(k, new Date().toISOString().slice(0, 10));   /* shown once: from here on only the "?" button opens it */
      video({ auto: true });
    }
    var c = window.IshurConsent, started = false;
    function begin(ms) { if (started) return; started = true; setTimeout(go, ms); }
    if (c && c.state !== 'ok' && c.ready && c.ready.then) {
      c.ready.then(function () { begin(500); }, function () { begin(500); });
      setTimeout(function () { begin(0); }, 8000);   /* a gate that never answers must not hold the first run for good: go() still waits while its window is up */
    } else begin(600);
  }

  window.IshurGuide = { boardReady: boardReady, tour: tour, video: video, STEPS: STEPS,
    close: function () { if (S) close('api'); if (M) closeModal('api'); },
    seen: seen, eligible: eligible,
    current: function () { return S ? { id: S.id, i: S.i, n: S.list.length, el: S.el, ready: S.ready, scrolled: S.scrolled, cut: S.cut, pad: PAD, folds: S.back.length } : null; },
    modal: function () { return M ? { auto: M.auto, playing: !!M.vid } : null; } };
  /* the board asks IshurTour.seen('dashboard') before it opens its own "pick a date" window: keep answering.
     Whoever never gets the first-run flow (the team) counts as having seen it, so that window is not held back. */
  /* other pages (the personal area) hand their own short list: IshurTour.start(page, [{ el, title, text }], { force }).
     Once per device (ishur_tour_<page>), never inside the app; [data-tour-open] on that page opens it again. */
  var pageSteps = null, pageName = '';
  function startPage(page, steps, opts) {
    opts = opts || {};
    pageName = page; if (steps) pageSteps = steps.map(function (x, i) { return { id: page + '-' + (i + 1), ch: '', sel: [x.el], title: x.title, text: x.text }; });
    if (inApp() || S || M || !pageSteps || !pageSteps.length) return false;
    if (!opts.force && raw('ishur_tour_' + page)) return false;
    tour({ steps: pageSteps, opener: opts.opener, done: function (why) { try { localStorage.setItem('ishur_tour_' + page, why === 'done' ? 'done' : 'skip'); } catch (e) {} } });
    return true;
  }
  window.IshurTour = { start: function (page, steps, opts) { return page && page !== 'dashboard' ? startPage(page, steps, opts) : false; }, close: window.IshurGuide.close,
    seen: function (page) {
      if (page && page !== 'dashboard') return !!raw('ishur_tour_' + page);
      if (S || M) return false;   /* a guide window is open right now: the board keeps its own windows back */
      return seen() || (ctx.ready && !inApp() && (staff() || preview() || ctx.over));
    } };
})();
