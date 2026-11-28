/* ishur motion (28/11/2026 board-speed) — the script half of assets/motion.css. Page code calls these instead of
   writing its own transitions. Everything is safe to call twice, mid-way, and with reduced motion (then it just sets
   the end state). No dependencies; nothing runs until it is called, except the three document listeners at the bottom.

     IshurMotion.open(el) / close(el) / toggle(el)          [data-collapse]
     IshurMotion.show(el) / hide(el)                        any element; uses the hidden attribute for the end state
     IshurMotion.sheet.open(el, {onClose}) / .close(el)     [data-sheet]; backdrop, Esc, drag down to dismiss, focus returns
     IshurMotion.popover.open(el, trigger) / .close(el)     [data-popover]; grows from the trigger; outside click / Esc closes
     IshurMotion.insert(el) / remove(el)                    a list row in / out (remove() takes it out of the DOM at the end)
     IshurMotion.flip(container, change)                    rows that move when `change()` reorders or filters them
     IshurMotion.transition(change)                         a same-page view transition where the browser has one

   Declarative: data-motion-toggle="#id" on a button toggles that collapse (and keeps aria-expanded);
   data-sheet-open="#id" opens a sheet; data-sheet-close inside one closes it. */
(function () {
  'use strict';
  if (window.IshurMotion) return;
  var reduce = false;
  try { var mq = window.matchMedia('(prefers-reduced-motion: reduce)'); reduce = mq.matches; (mq.addEventListener || mq.addListener).call(mq, 'change', function (e) { reduce = e.matches; }); } catch (e) {}
  var raf = window.requestAnimationFrame ? function (f) { return window.requestAnimationFrame(f); } : function (f) { return setTimeout(f, 16); };
  var seq = 0, pressSel = '[data-press]';
  /* run `done` when el's transition ends, or after `ms` if it never fires; a later call on the same element cancels it */
  function after(el, ms, done) {
    var id = ++seq; el.__m = id;
    if (reduce) { done(); return; }
    var fin = function (e) { if (e && e.target !== el) return; if (el.__m !== id) return; el.__m = 0; el.removeEventListener('transitionend', fin); clearTimeout(t); done(); };
    var t = setTimeout(fin, ms + 80); el.addEventListener('transitionend', fin);
  }
  function cancel(el) { el.__m = 0; }

  /* ── collapse ── */
  function setOpen(el, on) {
    if (!el) return; on = !!on; cancel(el);
    el.setAttribute('data-collapse', ''); el.setAttribute('data-open', on ? 'true' : 'false');
    var id = el.id; if (id) { var bs = document.querySelectorAll('[data-motion-toggle="#' + id + '"]'); for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-expanded', on ? 'true' : 'false'); }
    try { el.dispatchEvent(new CustomEvent('ishur:motion', { detail: { open: on } })); } catch (e) {}
  }
  function isOpen(el) { return !!el && el.getAttribute('data-open') === 'true'; }

  /* ── show / hide ── */
  function show(el) {
    if (!el) return; cancel(el);
    if (!el.hidden && el.getAttribute('data-show') === 'in') return;
    if (el.hidden) { el.setAttribute('data-show', 'pre'); el.hidden = false; void el.offsetWidth; }
    el.setAttribute('data-show', 'in');
  }
  function hide(el) {
    if (!el || el.hidden) return;
    el.setAttribute('data-show', 'out');
    after(el, 240, function () { el.hidden = true; });
  }

  /* ── sheet ── */
  var sheets = [];
  function backdropOf(el) {
    var b = el.__mBackdrop; if (b) return b;
    b = document.createElement('div'); b.setAttribute('data-sheet-backdrop', ''); b.setAttribute('data-open', 'false');
    b.addEventListener('click', function () { closeSheet(el); });
    el.parentNode.insertBefore(b, el); el.__mBackdrop = b; return b;
  }
  function focusables(el) { return el.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'); }
  function openSheet(el, opts) {
    if (!el || isOpen(el)) return; cancel(el);
    el.__mOpts = opts || {}; el.__mReturn = document.activeElement;
    el.hidden = false; el.setAttribute('role', el.getAttribute('role') || 'dialog'); el.setAttribute('aria-modal', 'true');
    var b = backdropOf(el); void el.offsetWidth;
    el.style.removeProperty('--m-drag'); el.setAttribute('data-open', 'true'); b.setAttribute('data-open', 'true');
    sheets.push(el); drag(el);
    var f = focusables(el); if (f.length) { try { f[0].focus({ preventScroll: true }); } catch (e) {} }
  }
  function closeSheet(el) {
    if (!el || !isOpen(el)) return;
    el.setAttribute('data-open', 'false'); el.classList.remove('is-dragging'); el.style.removeProperty('--m-drag');
    if (el.__mBackdrop) el.__mBackdrop.setAttribute('data-open', 'false');
    var i = sheets.indexOf(el); if (i >= 0) sheets.splice(i, 1);
    after(el, 320, function () { el.hidden = true; });
    var r = el.__mReturn; if (r && r.focus) { try { r.focus({ preventScroll: true }); } catch (e) {} }
    var o = el.__mOpts; if (o && o.onClose) { try { o.onClose(); } catch (e) {} }
  }
  /* drag down to dismiss: from the handle ([data-sheet-handle]) anywhere, or from the sheet itself while it is scrolled to the top.
     Released past a third of its height, or flicked down faster than 0.5 px/ms → closes; otherwise springs back. */
  function drag(el) {
    if (el.__mDrag) return; el.__mDrag = 1;
    var y0 = 0, y = 0, t0 = 0, on = false, id = null;
    el.addEventListener('pointerdown', function (e) {
      if (!isOpen(el) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (window.matchMedia && window.matchMedia('(min-width: 720px)').matches) return;
      var handle = e.target.closest && e.target.closest('[data-sheet-handle]');
      if (!handle && (el.scrollTop > 0 || (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')))) return;
      y0 = e.clientY; y = 0; t0 = e.timeStamp; on = false; id = e.pointerId;
    });
    el.addEventListener('pointermove', function (e) {
      if (id !== e.pointerId) return;
      var d = e.clientY - y0;
      if (!on) { if (d < 8) return; on = true; el.classList.add('is-dragging'); try { el.setPointerCapture(id); } catch (x) {} }
      y = Math.max(0, d); el.style.setProperty('--m-drag', y + 'px');
      if (el.__mBackdrop) el.__mBackdrop.style.opacity = String(Math.max(0, 1 - y / el.offsetHeight));
    });
    var end = function (e) {
      if (id !== e.pointerId) return; id = null;
      if (!on) return; on = false; el.classList.remove('is-dragging');
      if (el.__mBackdrop) el.__mBackdrop.style.opacity = '';
      var v = y / Math.max(1, e.timeStamp - t0);
      if (y > el.offsetHeight / 3 || v > .5) closeSheet(el); else el.style.removeProperty('--m-drag');
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }

  /* ── popover ── */
  var pops = [];
  function openPop(el, trigger) {
    if (!el) return; cancel(el);
    el.hidden = false; el.setAttribute('data-popover', '');
    if (trigger && trigger.getBoundingClientRect) {
      var a = trigger.getBoundingClientRect(), b = el.getBoundingClientRect();
      /* the menu is still at scale .92 around its old origin: the rect is close enough to place the origin on the trigger */
      var ox = Math.min(b.width, Math.max(0, a.left + a.width / 2 - b.left)), oy = Math.min(b.height, Math.max(0, a.top + a.height / 2 - b.top));
      el.style.transformOrigin = Math.round(ox) + 'px ' + Math.round(oy) + 'px';
      trigger.setAttribute('aria-expanded', 'true'); el.__mTrigger = trigger;
    }
    void el.offsetWidth; el.setAttribute('data-open', 'true');
    if (pops.indexOf(el) < 0) pops.push(el);
  }
  function closePop(el) {
    if (!el || !isOpen(el)) return;
    el.setAttribute('data-open', 'false');
    var i = pops.indexOf(el); if (i >= 0) pops.splice(i, 1);
    if (el.__mTrigger) el.__mTrigger.setAttribute('aria-expanded', 'false');
    after(el, 180, function () { el.hidden = true; });
  }

  /* ── list rows ── */
  function insert(el) { if (!el) return; el.setAttribute('data-item', 'pre'); void el.offsetWidth; el.setAttribute('data-item', 'in'); }
  function remove(el, done) {
    if (!el || !el.parentNode) return;
    var kids = el.parentNode.children, first = {}, i;
    for (i = 0; i < kids.length; i++) first[i] = kids[i].getBoundingClientRect().top;
    el.setAttribute('data-item', 'out');
    after(el, 180, function () {
      var p = el.parentNode; if (!p) return;
      var rest = []; for (i = 0; i < p.children.length; i++) if (p.children[i] !== el) rest.push([p.children[i], first[i]]);
      p.removeChild(el); slide(rest); if (done) done();
    });
  }
  /* FLIP: each [el, oldTop] is put back where it was with a transform, then released */
  function slide(pairs) {
    if (reduce) return;
    var moved = [];
    pairs.forEach(function (x) { var d = x[1] - x[0].getBoundingClientRect().top; if (Math.abs(d) > 1 && Math.abs(d) < 1200) { x[0].classList.remove('m-flip'); x[0].style.transform = 'translateY(' + d + 'px)'; moved.push(x[0]); } });
    if (!moved.length) return;
    void document.body.offsetWidth;
    raf(function () { moved.forEach(function (el) { el.classList.add('m-flip'); el.style.transform = ''; after(el, 240, function () { el.classList.remove('m-flip'); }); }); });
  }
  function flip(container, change) {
    if (!container || reduce || container.children.length > 300) { change(); return; }   /* a long list is not worth 300 rects: it just changes */
    var before = [], i; for (i = 0; i < container.children.length; i++) before.push([container.children[i], container.children[i].getBoundingClientRect().top]);
    change();
    var pairs = before.filter(function (x) { return x[0].parentNode === container; });
    var known = before.map(function (x) { return x[0]; });
    for (i = 0; i < container.children.length; i++) if (known.indexOf(container.children[i]) < 0) insert(container.children[i]);
    slide(pairs);
  }
  function transition(change) {
    if (reduce || !document.startViewTransition || document.documentElement.classList.contains('in-app')) { change(); return; }
    try { document.startViewTransition(change); } catch (e) { change(); }
  }

  /* ── declarative wiring ── */
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var tg = t.closest('[data-motion-toggle]'); if (tg) { var el = document.querySelector(tg.getAttribute('data-motion-toggle')); if (el) setOpen(el, !isOpen(el)); return; }
    var so = t.closest('[data-sheet-open]'); if (so) { openSheet(document.querySelector(so.getAttribute('data-sheet-open'))); return; }
    var sc = t.closest('[data-sheet-close]'); if (sc) { closeSheet(sc.closest('[data-sheet]')); return; }
    if (pops.length) pops.slice().forEach(function (p) { if (!p.contains(t) && !(p.__mTrigger && p.__mTrigger.contains(t))) closePop(p); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (pops.length) { closePop(pops[pops.length - 1]); return; }
    if (sheets.length) closeSheet(sheets[sheets.length - 1]);
  });
  /* the press state on touch arrives at once (":active" waits for the browser to rule out a scroll) */
  document.addEventListener('pointerdown', function (e) {
    var p = e.target && e.target.closest && e.target.closest(pressSel); if (!p || p.disabled) return;
    p.classList.add('m-press'); p.classList.add('is-pressed');
    var up = function () { p.classList.remove('is-pressed'); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); };
    window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
  }, { passive: true });

  /* a page names its own pressable controls once, instead of putting data-press on each */
  function pressOn(sel) { if (sel) pressSel += ', ' + sel; }
  window.IshurMotion = { pressOn: pressOn, open: function (el) { setOpen(el, true); }, close: function (el) { setOpen(el, false); }, toggle: function (el) { setOpen(el, !isOpen(el)); }, isOpen: isOpen,
    show: show, hide: hide, sheet: { open: openSheet, close: closeSheet }, popover: { open: openPop, close: closePop },
    insert: insert, remove: remove, flip: flip, transition: transition, reduced: function () { return reduce; } };
})();
