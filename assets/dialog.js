/* ============================================================================
   ishur.io · assets/dialog.js · the one dialog of the client screens (29/11 round 4)
   ----------------------------------------------------------------------------
   Look: assets/controls.css (.ic-dlg-bg > .ic-dlg, ✕ = .ic-dlg-x). Always CENTRED,
   on every screen size; never a bottom sheet.
     IshurDialog.open({ id, title, html | node, foot, wide, label, onClose, returnFocus })
         → { el, body, foot, close() }     builds backdrop + dialog + header + ✕
     IshurDialog.adopt(box, close, { plain })
         → for a popup that builds its own content: gives it the look (.ic-dlg), the ✕,
           and puts it in the stack. `close` is the popup's own closing function.
     IshurDialog.closed(box)   tell the stack a popup was removed (adopted popups that
                               remove themselves are also noticed on the next key press)
     IshurDialog.top()         the dialog on top, or null
     IshurDialog.toast(text, ms)
   Behaviour, the same for all: Esc closes ONLY the dialog on top; Tab stays inside
   the dialog on top (our own dropdown / date popover of assets/menu.js is mounted on
   <body> and manages its own keys, so it is left alone while it is open); a click on
   the backdrop closes; focus returns to what opened it; dialogs stack in the order
   they were opened (a later one sits above an earlier one).
   ========================================================================== */
(function () {
  'use strict';
  if (window.IshurDialog) return;
  var stack = [];   /* { el, close, back } , last = on top */
  var FOCUS = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  function prune() { stack = stack.filter(function (d) { return d.el.isConnected; }); }
  function top() { prune(); return stack.length ? stack[stack.length - 1] : null; }
  function vis(e) { return !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length); }
  function menuOpen() { return !!document.querySelector('.im-pop,.idp-pop'); }
  function drop(el) { stack = stack.filter(function (d) { return d.el !== el; }); }
  function xBtn(box, close) {
    var x = box.querySelector(':scope > .ic-dlg-x');
    if (!x) { x = document.createElement('button'); x.type = 'button'; x.className = 'ic-dlg-x'; x.setAttribute('aria-label', 'סגירה'); x.textContent = '✕'; box.appendChild(x); }
    x.onclick = function (e) { e.preventDefault(); e.stopPropagation(); close(); };
    return x;
  }
  function push(el, close) {
    drop(el);
    var back = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    var d = { el: el, back: back, close: function () { drop(el); try { close(); } catch (e) {} if (d.back && d.back.isConnected && (!el.isConnected || !vis(el))) { try { d.back.focus({ preventScroll: true }); } catch (e2) {} } } };
    stack.push(d); return d;
  }
  function adopt(box, close, o) {
    if (!box) return null; o = o || {};
    box.classList.add('ic-dlg'); if (o.plain !== false && !box.querySelector(':scope > .ic-dlg-b')) box.classList.add('ic-dlg-plain');
    if (!box.getAttribute('role')) box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    var d = push(box, close || function () { var bg = box.closest('.ic-dlg-bg'); (bg || box).remove(); });
    xBtn(box, d.close);
    /* a popup that redraws its whole content keeps its ✕ */
    if (!box._icMo) { try { box._icMo = new MutationObserver(function () { if (box.isConnected && !box.querySelector(':scope > .ic-dlg-x')) { var t = stack.filter(function (x) { return x.el === box; })[0]; if (t) xBtn(box, t.close); } }); box._icMo.observe(box, { childList: true }); } catch (e) {} }
    var bg = box.parentNode && box.parentNode.classList && box.parentNode.classList.contains('ic-dlg-bg') ? box.parentNode : null;
    if (bg && !bg._icBg) { bg._icBg = 1; bg.addEventListener('mousedown', function (e) { bg._down = e.target === bg; }); bg.addEventListener('click', function (e) { if (e.target === bg && bg._down !== false) { var t = top(); if (t && t.el === box) t.close(); } }); }
    return d;
  }
  function open(o) {
    o = o || {};
    var bg = document.createElement('div'); bg.className = 'ic-dlg-bg'; if (o.id) bg.id = o.id + 'Bg';
    var box = document.createElement('div'); box.className = 'ic-dlg' + (o.wide ? ' ic-dlg-wide' : ''); if (o.id) box.id = o.id;
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    var tid = (o.id || 'icDlg' + Date.now()) + 'T';
    var h = document.createElement('div'); h.className = 'ic-dlg-h'; var t = document.createElement('h3'); t.id = tid; t.textContent = o.title || ''; h.appendChild(t);
    if (o.title) box.setAttribute('aria-labelledby', tid); else if (o.label) box.setAttribute('aria-label', o.label);
    var b = document.createElement('div'); b.className = 'ic-dlg-b';
    if (o.node) b.appendChild(o.node); else if (o.html != null) b.innerHTML = o.html;
    box.appendChild(h); box.appendChild(b);
    var f = null; if (o.foot) { f = document.createElement('div'); f.className = 'ic-dlg-f'; if (typeof o.foot === 'string') f.innerHTML = o.foot; else f.appendChild(o.foot); box.appendChild(f); }
    bg.appendChild(box); document.body.appendChild(bg);
    var d = adopt(box, function () { bg.remove(); if (o.onClose) o.onClose(); }, { plain: false });
    if (o.returnFocus) d.back = o.returnFocus;
    var first = b.querySelector('[autofocus]') || box.querySelector('.ic-dlg-b ' + FOCUS.split(',').join(',.ic-dlg-b ')) || box.querySelector('.ic-dlg-x');
    if (first) { try { first.focus({ preventScroll: true }); } catch (e) {} }
    return { el: box, bg: bg, body: b, foot: f, close: d.close };
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' && e.key !== 'Tab') return;
    var d = top(); if (!d || !vis(d.el)) return;
    /* a popup that is not in the stack (one that manages itself, e.g. the chat preview of assets/board-modules.js) is open
       above the top dialog: the key belongs to it */
    var all = Array.prototype.filter.call(document.querySelectorAll('[role=dialog][aria-modal=true]'), vis), last = all[all.length - 1];
    if (last && last !== d.el && !d.el.contains(last) && (d.el.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
    if (menuOpen()) return;   /* our own dropdown / calendar is open over the dialog: the key is its own */
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); d.close(); return; }
    var f = Array.prototype.filter.call(d.el.querySelectorAll(FOCUS), vis); if (!f.length) { e.preventDefault(); return; }
    var a = document.activeElement, i = f.indexOf(a);
    if (!d.el.contains(a)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    else if (e.shiftKey && i === 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }, true);
  var tEl = null, tT = 0;
  function toast(msg, ms) {
    if (!tEl) { tEl = document.createElement('div'); tEl.className = 'ic-toast'; tEl.setAttribute('role', 'status'); document.body.appendChild(tEl); }
    tEl.textContent = String(msg == null ? '' : msg);
    requestAnimationFrame(function () { tEl.classList.add('is-on'); });
    clearTimeout(tT); tT = setTimeout(function () { tEl.classList.remove('is-on'); }, ms || 2600);
  }
  window.IshurDialog = { open: open, adopt: adopt, closed: function (el) { drop(el); }, top: function () { var d = top(); return d ? d.el : null; }, count: function () { prune(); return stack.length; }, toast: toast };
})();
