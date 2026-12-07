/* ============================================================================
   ishur.io · our own dropdown and date popover (28/11 Richard: nothing opens the
   browser's grey native menu; every choice looks like the rest of the system)
   ----------------------------------------------------------------------------
   Include the script and every <select> and <input type="date"> on the page is
   taken over, also ones drawn later:
     · the native control stays in the DOM, hidden, and keeps its value, classes
       and data attributes. A choice sets its value and fires a bubbling
       "change" (dates also "input"), so existing handlers work unchanged.
     · a <button class="im-btn + the control's own classes"> stands in for it.
       Style it by class (.ow, .mg-in…), not by tag.
     · <select data-im="parent">: the parent element is the trigger (a coloured
       status block that already shows the label).
     · <option data-pill="background:…;color:…">: the option is drawn as a pill.
     · data-im="off" leaves a control native.
     · window.ISHUR_MENU_OPTIN = true before this script: only <select data-im …> are taken over.
     · "im:open" is fired on the native control just before its menu opens (a page with hundreds of rows fills the
       option list then, instead of writing it into every row).
   The menu sits over the page's sheets and dialogs (z-index 9500) and under the toast.
   Desktop: a popover under the trigger, flips up near the bottom. Phones
   (≤ 768px): a bottom sheet with 44px rows. Keyboard: arrows, Home/End,
   Enter/Space, Esc, type-ahead. Light + dark through the page's CSS variables.
   ========================================================================== */
(function () {
  if (window.IshurMenu) return;
  /* 29/11: the one chevron of the design language (assets/icons.js #ic-chevron, assets/controls.css .ic-chev); the drawn path is the same shape for pages without the icon sprite */
  var CHEV = window.IshurIcons ? '<svg class="im-ch ic-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="#ic-chevron"/></svg>' : '<svg class="im-ch" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5 12 15l5.5-5.5"/></svg>';
  var CAL = '<svg class="im-ch" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
  var CHECK = '<svg class="im-ck" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  var ARROW = function (d) { return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  var MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  var DAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
  var css =
    '.im-native{display:none!important}' +
    '.im-btn{display:inline-flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;max-width:100%;font:inherit;text-align:start;color:var(--ink,#1B2620);background:var(--card,#fff);border:1px solid var(--line,#E1E4DE);border-radius:8px;padding:.45rem .7rem;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '.im-btn .im-l{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.im-btn .im-ch{flex:none;color:var(--ink3,#7F8C86)}' +
    '.im-btn:disabled{opacity:.55;cursor:default}' +
    '.im-btn:focus-visible,[data-im-host]:focus-visible{outline:2px solid var(--pine,#0F4C35);outline-offset:1px}' +
    '.im-btn[aria-expanded=true]{border-color:var(--pine,#0F4C35)}' +
    '[data-im-host]{cursor:pointer}[data-im-host][aria-disabled=true]{cursor:default}' +
    '.im-bg{position:fixed;inset:0;z-index:9500;direction:rtl;font-family:Heebo,system-ui,sans-serif}' +
    '.im-pop{position:fixed;z-index:9501;box-sizing:border-box;min-width:168px;max-width:min(340px,calc(100vw - 16px));max-height:min(380px,calc(100vh - 16px));overflow-y:auto;overscroll-behavior:contain;padding:4px;background:var(--card,#fff);color:var(--ink,#1B2620);border:1px solid var(--line,#E1E4DE);border-radius:8px;box-shadow:0 16px 40px rgba(0,0,0,.18),0 2px 6px rgba(0,0,0,.08);font-size:14px;line-height:1.3;outline:none;opacity:0;transform:translateY(-4px);transition:opacity .12s,transform .16s cubic-bezier(.16,1,.3,1)}' +
    '.im-pop.in{opacity:1;transform:none}' +
    '.im-pop *{box-sizing:border-box}' +
    '.im-t{display:none}' +
    '.im-o{display:flex;align-items:center;gap:8px;min-height:36px;padding:4px 8px;border-radius:6px;cursor:pointer;user-select:none;-webkit-user-select:none}' +
    '.im-o .im-x{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.im-o .im-pl{display:inline-block;max-width:100%;height:24px;line-height:24px;padding:0 10px;border-radius:6px;font-size:12.5px;font-weight:600;background:#7A8A96;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle}' +
    '.im-sep{height:1px;margin:4px 2px;background:var(--line,#E1E4DE)}.im-o.im-f{min-height:44px;color:var(--ink2,#3d4a42);font-size:13.5px}' +
    '.im-o .im-ck{flex:none;color:var(--pine,#0F4C35);visibility:hidden}' +
    '.im-o[aria-selected=true] .im-ck{visibility:visible}' +
    '.im-o[aria-selected=true] .im-x{font-weight:600}' +
    '.im-o.im-a{background:var(--rail,#F3F2EE)}' +
    '.im-o[aria-disabled=true]{opacity:.45;cursor:default}' +
    /* the calendar */
    '.im-cal{padding:8px;min-width:276px}' +
    '.im-ch-row{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:4px}' +
    '.im-ch-row b{font-size:14.5px;font-weight:600}' +
    '.im-nav{display:inline-grid;place-items:center;width:36px;height:36px;border:0;border-radius:6px;background:none;color:var(--ink2,#4E5C55);cursor:pointer}' +
    '.im-nav:hover{background:var(--rail,#F3F2EE)}' +
    '.im-g{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px}' +
    '.im-g span{display:grid;place-items:center;height:26px;font-size:12px;color:var(--ink3,#7F8C86)}' +
    '.im-d{display:grid;place-items:center;height:36px;min-width:36px;border:0;border-radius:6px;background:none;color:inherit;font:inherit;font-size:13.5px;font-variant-numeric:tabular-nums;cursor:pointer}' +
    '.im-d:hover{background:var(--rail,#F3F2EE)}' +
    '.im-d.tod{box-shadow:inset 0 0 0 1px var(--line,#E1E4DE);font-weight:600}' +
    '.im-d.cur{background:var(--pine,#0F4C35);color:#fff;font-weight:600}' +
    'html[data-theme=dark] .im-d.cur{color:#0A2119}' +
    '.im-d:disabled{opacity:.3;cursor:default;background:none}' +
    '.im-d:focus-visible,.im-nav:focus-visible,.im-fb:focus-visible{outline:2px solid var(--pine,#0F4C35);outline-offset:-2px}' +
    '.im-f{display:flex;justify-content:space-between;gap:8px;margin-top:6px;padding-top:6px;border-top:1px solid var(--line,#E1E4DE)}' +
    '.im-fb{min-height:36px;padding:0 12px;border:0;border-radius:6px;background:none;color:var(--pine,#0F4C35);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer}' +
    '.im-fb:hover{background:var(--rail,#F3F2EE)}' +
    /* 07/12 Richard: our own time control (hour + minute, 44px) and the preset chips of "מתי לחייג" */
    '.im-pre{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}.im-pre button{min-height:44px;padding:0 12px;border:1px solid var(--line,#E1E4DE);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit;font-size:13.5px;cursor:pointer}.im-pre button:hover{background:var(--rail,#F3F2EE)}.im-pre button:focus-visible{outline:2px solid var(--pine,#0F4C35);outline-offset:1px}' +
    '.im-tc{display:inline-flex;align-items:center;gap:4px;direction:ltr}.im-tc select{height:44px;min-width:64px;padding:0 6px;border:1px solid var(--line,#E1E4DE);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit;font-size:15px}.im-tm .im-fb[data-ok]{min-height:44px}' +
    '.im-tm{align-items:center}.im-tm label{display:flex;align-items:center;gap:6px;font-size:13.5px;color:var(--ink2,#555)}.im-tm input{height:36px;padding:0 8px;border:1px solid var(--line,#E1E4DE);border-radius:6px;background:var(--card,#fff);color:inherit;font:inherit;font-size:14px}.im-fb[disabled]{opacity:.45;cursor:default}' +
    '@media (max-width:768px){' +
      '.im-bg{background:rgba(15,20,17,.42)}' +
      '.im-pop{left:0!important;right:0!important;top:auto!important;bottom:0!important;width:auto!important;max-width:none;min-width:0;max-height:72vh;border-radius:8px 8px 0 0;border-width:1px 0 0;padding:6px 8px calc(10px + env(safe-area-inset-bottom));font-size:15.5px;transform:translateY(24px)}' +
      '.im-t{display:block;padding:10px 8px 8px;font-size:13px;font-weight:600;color:var(--ink3,#7F8C86)}' +
      '.im-o{min-height:44px;padding:4px 10px}' +
      '.im-o .im-pl{height:28px;line-height:28px;font-size:13.5px}' +
      '.im-cal{padding:8px 8px calc(10px + env(safe-area-inset-bottom))}' +
      '.im-d{height:44px}.im-nav,.im-fb{width:auto;min-width:44px;height:44px;min-height:44px}' +
    '}' +
    '@media (prefers-reduced-motion:reduce){.im-pop{transition:none}}';
  var st = document.createElement('style'); st.setAttribute('data-im', ''); st.textContent = css;
  (document.head || document.documentElement).appendChild(st);

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function phone() { return window.matchMedia('(max-width:768px)').matches; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var m = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2})?$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
  /* 06/12 Richard: <input data-imdt> holds a date and a time ("YYYY-MM-DDTHH:MM"), shown like monday: "07.12.26 10:00" */
  function hm(s) { var m = /T(\d{2}:\d{2})$/.exec(String(s || '')); return m ? m[1] : ''; }
  function dmy(s) { var d = parse(s); return d ? pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + String(d.getFullYear()).slice(2) + (hm(s) ? ' ' + hm(s) : '') : ''; }
  function nameOf(el) {
    var a = el.getAttribute('aria-label'); if (a) return a;
    if (el.id) { try { var l = document.querySelector('label[for="' + el.id + '"]'); if (l) return l.textContent.trim(); } catch (e) {} }
    var p = el.closest && el.closest('label'); if (p) { var c = p.cloneNode(true); [].forEach.call(c.querySelectorAll('select,input,button'), function (x) { x.remove(); }); if (c.textContent.trim()) return c.textContent.trim(); }
    return el.title || '';
  }

  /* ── taking a control over ── */
  var all = [];
  function sync(el) {
    var b = el.__im; if (!b) return;
    if (!el.__imHost) {
      var l = b.querySelector('.im-l'), txt;
      if (el.tagName === 'SELECT') { var o = el.options[el.selectedIndex]; txt = o ? o.textContent : ''; }
      else { txt = dmy(el.value) || el.getAttribute('data-placeholder') || 'בחירת תאריך'; b.classList.toggle('im-empty', !el.value); }
      if (l.textContent !== txt) l.textContent = txt;
      if (b.disabled !== el.disabled) b.disabled = el.disabled;
      if (b.hidden !== el.hidden) b.hidden = el.hidden;
    } else {
      b.setAttribute('aria-disabled', el.disabled ? 'true' : 'false'); b.tabIndex = el.disabled ? -1 : 0;
    }
  }
  function take(el) {
    /* 28/11: a page that opts in (window.ISHUR_MENU_OPTIN, e.g. the board while it has native selects of its own) gets only <select data-im> */
    if (window.ISHUR_MENU_OPTIN && !el.hasAttribute('data-im')) return;
    if (el.__im || el.getAttribute('data-im') === 'off' || el.multiple || el.hasAttribute('data-idate') || el.dataset.enhanced) return;   /* data-idate: assets/datepicker.js already owns that field */
    var b, host = el.getAttribute('data-im') === 'parent';
    if (host) { b = el.parentNode; b.setAttribute('data-im-host', ''); b.setAttribute('role', 'button'); el.__imHost = true; }
    else {
      b = document.createElement('button'); b.type = 'button';
      b.className = 'im-btn ' + (el.tagName === 'SELECT' ? '' : 'im-date ') + el.className;
      if (el.style.cssText) b.style.cssText = el.style.cssText;
      if (el.title) b.title = el.title;
      if (el.id) b.id = el.id + 'Btn';
      b.innerHTML = '<span class="im-l"></span>' + (el.tagName === 'SELECT' ? CHEV : CAL);
      el.parentNode.insertBefore(b, el.nextSibling);
    }
    var nm = nameOf(el); if (nm) b.setAttribute('aria-label', nm);
    b.setAttribute('aria-haspopup', el.tagName === 'SELECT' ? 'listbox' : 'dialog'); b.setAttribute('aria-expanded', 'false');
    el.classList.add('im-native'); el.tabIndex = -1; el.setAttribute('aria-hidden', 'true');
    el.__im = b; b.__imEl = el; all.push(el); sync(el);
  }
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches('select,input[type=date],input[data-imdt]')) take(root);
    var xs = root.querySelectorAll('select,input[type=date],input[data-imdt]'); for (var i = 0; i < xs.length; i++) take(xs[i]);
  }
  var raf = 0;
  function refresh() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; all = all.filter(function (el) { return el.isConnected; }); all.forEach(sync); }); }

  /* ── the popover shell ── */
  var cur = null;
  function close(refocus) {
    if (!cur) return; var c = cur; cur = null;
    c.bg.remove(); c.pop.remove(); c.trigger.setAttribute('aria-expanded', 'false');
    if (refocus !== false) {
      var t = c.trigger;
      if (!t.isConnected) { var q = twin(c); t = q && q.__im; }
      if (t && t.focus) { try { t.focus({ preventScroll: true }); } catch (e) {} }
    }
  }
  /* the page may redraw its rows while a menu is open (a background refresh): the control that replaced ours, by id or by class + data-p */
  function twin(c) {
    var el = c.el, q = el.id ? document.getElementById(el.id) : null;
    if (!q && el.getAttribute('data-p') && el.classList[0]) { try { q = (c.root && c.root.isConnected ? c.root : document).querySelector(el.tagName.toLowerCase() + '.' + el.classList[0] + '[data-p="' + el.getAttribute('data-p') + '"]'); } catch (e) {} }
    if (q) take(q);
    return q && q.__im && q.tagName === el.tagName ? q : null;
  }
  /* → the live control behind the open menu, or null (and the menu closes) when it is gone */
  function live() {
    if (!cur) return null;
    if (cur.el.isConnected) return cur.el;
    var q = twin(cur); if (!q || q.disabled) { close(false); return null; }
    cur.el = q; cur.trigger = q.__im; cur.at = q.__im.getBoundingClientRect(); q.__im.setAttribute('aria-expanded', 'true');
    return q;
  }
  function place(pop, trigger) {
    if (phone()) return;
    var r = trigger.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
    pop.style.minWidth = Math.max(168, Math.min(r.width, 340)) + 'px';
    pop.style.maxHeight = '';
    var w = pop.offsetWidth, h = pop.offsetHeight;
    var rtl = getComputedStyle(trigger).direction === 'rtl';
    var left = rtl ? r.right - w : r.left; left = Math.max(8, Math.min(vw - w - 8, left));
    /* 07/12 Richard: always attached to the trigger: below it, or above when there is more room there; a list
       that does not fit scrolls inside instead of sliding away from the field */
    var below = vh - r.bottom - 12, above = r.top - 12, top;
    if (h <= below || below >= 200 || below >= above) {   /* under the field whenever 200px fit there */ if (h > below) { h = Math.max(120, below); pop.style.maxHeight = h + 'px'; } top = r.bottom + 4; pop.removeAttribute('data-up'); }
    else { if (h > above) { h = Math.max(120, above); pop.style.maxHeight = h + 'px'; } top = r.top - h - 4; pop.setAttribute('data-up', ''); }
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    /* 07/12 Richard: the menu opened far from its trigger. If anything on the page makes "fixed" relative to another box
       (a transform, filter or contain on an ancestor of the menu), measure where it really landed and move it by the difference */
    var tr = pop.style.transition, tf = pop.style.transform; pop.style.transition = 'none'; pop.style.transform = 'none';   /* measured without the open animation's offset */
    var got = pop.getBoundingClientRect(), dx = left - got.left, dy = top - got.top;
    pop.style.transform = tf; void pop.offsetWidth; pop.style.transition = tr;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) { pop.style.left = (left + dx) + 'px'; pop.style.top = (top + dy) + 'px'; }
  }
  /* the page scrolls or resizes under an open menu: it stays under its trigger */
  function follow(e) { if (e && e.target && cur && cur.pop && cur.pop.contains && e.target.nodeType === 1 && cur.pop.contains(e.target)) return; if (!cur || phone() || !cur.trigger || !cur.trigger.isConnected) return; var r = cur.trigger.getBoundingClientRect(); if (!r.width && !r.height) return; place(cur.pop, cur.trigger); }
  window.addEventListener('resize', follow); document.addEventListener('scroll', follow, true);
  function shell(trigger, el, role, title) {
    close(false);
    var bg = document.createElement('div'); bg.className = 'im-bg';
    var pop = document.createElement('div'); pop.className = 'im-pop'; pop.setAttribute('role', role); pop.tabIndex = -1; pop.dir = 'rtl';
    if (title) pop.setAttribute('aria-label', title);
    pop.style.fontFamily = getComputedStyle(trigger).fontFamily;
    document.body.appendChild(bg); document.body.appendChild(pop);
    bg.addEventListener('pointerdown', function (e) { e.preventDefault(); close(); });
    trigger.setAttribute('aria-expanded', 'true');
    cur = { bg: bg, pop: pop, trigger: trigger, el: el, root: trigger.closest('[role=dialog]'), at: trigger.getBoundingClientRect() };
    return pop;
  }
  function reveal(pop, trigger) { place(pop, trigger); requestAnimationFrame(function () { pop.classList.add('in'); }); }

  /* ── a select as a list ── */
  function openSelect(trigger, el) {
    var title = nameOf(el), pop = shell(trigger, el, 'listbox', title), opts = [].slice.call(el.options), act = Math.max(0, el.selectedIndex);
    pop.innerHTML = (title ? '<div class="im-t">' + esc(title) + '</div>' : '') + opts.map(function (o, i) {
      var pill = o.getAttribute('data-pill');
      return '<div class="im-o" role="option" id="im-o-' + i + '" data-i="' + i + '" aria-selected="' + (i === el.selectedIndex) + '"' + (o.disabled ? ' aria-disabled="true"' : '') + '>' +
        '<span class="im-x">' + (pill != null ? '<span class="im-pl" style="' + esc(pill) + '">' + esc(o.textContent) + '</span>' : esc(o.textContent)) + '</span>' + CHECK + '</div>';
    }).join('');
    /* 07/12 opt-in footer row: <select data-im-foot="ניהול צבעים"> → a last row; Enter/click fires "im:foot" on the select */
    var foot = el.getAttribute('data-im-foot');
    if (foot) pop.innerHTML += '<div class="im-sep" role="separator"></div><div class="im-o im-f" role="option" id="im-o-' + opts.length + '" data-i="' + opts.length + '" aria-selected="false"><span class="im-x">⚙ ' + esc(foot) + '</span></div>';
    var N = opts.length + (foot ? 1 : 0), dis = function (i) { return i < opts.length && opts[i].disabled; };
    var rows = pop.querySelectorAll('.im-o');
    function mark(i, scroll) { act = i; for (var k = 0; k < rows.length; k++) rows[k].classList.toggle('im-a', k === i); pop.setAttribute('aria-activedescendant', 'im-o-' + i); if (scroll && rows[i]) rows[i].scrollIntoView({ block: 'nearest' }); }
    function step(d) { var i = act; for (var k = 0; k < N; k++) { i = (i + d + N) % N; if (!dis(i)) break; } mark(i, true); }
    function pick(i) {
      if (i === opts.length && foot) { var tf = live() || el; close(); try { tf.dispatchEvent(new CustomEvent('im:foot', { bubbles: true })); } catch (x) {} return; }
      if (dis(i)) return;
      var t = live(); if (!t) return; if (t.options.length !== opts.length) ask(t); if (t.options.length !== opts.length) { close(); return; }
      var changed = t.selectedIndex !== i; close();
      if (changed) { t.selectedIndex = i; sync(t); t.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    pop.addEventListener('click', function (e) { var o = e.target.closest('.im-o'); if (o) pick(+o.dataset.i); });
    pop.addEventListener('pointermove', function (e) { var o = e.target.closest('.im-o'); if (o && +o.dataset.i !== act) mark(+o.dataset.i, false); });
    var buf = '', bt = 0;
    pop.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k === 'ArrowDown') { e.preventDefault(); step(1); }
      else if (k === 'ArrowUp') { e.preventDefault(); step(-1); }
      else if (k === 'Home') { e.preventDefault(); act = -1; step(1); }
      else if (k === 'End') { e.preventDefault(); act = N; step(-1); }
      else if (k === 'Enter' || (k === ' ' && !buf)) { e.preventDefault(); pick(act); }
      else if (k === 'Tab') { e.preventDefault(); close(); }
      else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        clearTimeout(bt); buf += k.toLowerCase(); bt = setTimeout(function () { buf = ''; }, 700);
        for (var j = 1; j <= opts.length; j++) { var i = (act + (buf.length > 1 ? j - 1 : j)) % opts.length; if (!opts[i].disabled && opts[i].textContent.trim().toLowerCase().indexOf(buf) === 0) { mark(i, true); break; } }
      }
    });
    mark(act, false); reveal(pop, trigger); pop.focus({ preventScroll: true });
    if (rows[act]) rows[act].scrollIntoView({ block: 'nearest' });
  }

  /* ── a date as a small calendar ── */
  function openDate(trigger, el) {
    var title = nameOf(el), pop = shell(trigger, el, 'dialog', title || 'בחירת תאריך'); pop.classList.add('im-cal');
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var sel = parse(el.value), focus = sel || today, mn = parse(el.min), mx = parse(el.max);
    var withT = el.hasAttribute('data-imdt'), tm = hm(el.value) || '';
    function off(d) { return (mn && d < mn) || (mx && d > mx); }
    /* hour + minute selects (15-minute steps, 08–21); a stored time off that grid is kept as an extra option, unchanged */
    function timeCtl(v) {
      var m = /^(\d{2}):(\d{2})$/.exec(v || ''), H = m ? m[1] : '', M = m ? m[2] : '', hs = [], ms = ['00', '15', '30', '45'];
      for (var i = 8; i <= 21; i++) hs.push(pad(i)); if (H && hs.indexOf(H) < 0) hs.push(H); if (M && ms.indexOf(M) < 0) ms.push(M);
      hs.sort(); ms.sort();
      var opt = function (list, cur) { return '<option value="">--</option>' + list.map(function (x) { return '<option' + (x === cur ? ' selected' : '') + '>' + x + '</option>'; }).join(''); };
      return '<span class="im-tc"><select data-im="off" data-th aria-label="שעה">' + opt(hs, H) + '</select>:<select data-im="off" data-tmm aria-label="דקות">' + opt(ms, M) + '</select></span>';
    }
    function readTm() { var a = pop.querySelector('[data-th]'), b = pop.querySelector('[data-tmm]'); if (!a || !a.value) return ''; return a.value + ':' + (b && b.value ? b.value : '00'); }
    function draw(keep) {
      var y = focus.getFullYear(), m = focus.getMonth(), first = new Date(y, m, 1), n = new Date(y, m + 1, 0).getDate(), h = '';
      h += (title ? '<div class="im-t">' + esc(title) + '</div>' : '') + (withT && window.IshurWhen ? '<div class="im-pre" role="group" aria-label="קיצורים">' + window.IshurWhen.IDS.map(function (x) { return '<button type="button" data-pre="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' : '') + '<div class="im-ch-row"><button type="button" class="im-nav" data-nav="-1" aria-label="החודש הקודם">' + ARROW('m9 6 6 6-6 6') + '</button><b aria-live="polite">' + MONTHS[m] + ' ' + y + '</b><button type="button" class="im-nav" data-nav="1" aria-label="החודש הבא">' + ARROW('m15 6-6 6 6 6') + '</button></div><div class="im-g">';
      DAYS.forEach(function (d) { h += '<span aria-hidden="true">' + d + '</span>'; });
      for (var i = 0; i < first.getDay(); i++) h += '<i></i>';
      for (var d = 1; d <= n; d++) {
        var dt = new Date(y, m, d), v = iso(dt);
        h += '<button type="button" class="im-d' + (+dt === +today ? ' tod' : '') + (sel && +dt === +sel ? ' cur' : '') + '" data-d="' + v + '" tabindex="' + (+dt === +focus ? 0 : -1) + '"' + (off(dt) ? ' disabled' : '') + ' aria-label="' + d + ' ב' + MONTHS[m] + ' ' + y + '"' + (sel && +dt === +sel ? ' aria-pressed="true"' : '') + '>' + d + '</button>';
      }
      if (withT) h += '</div><div class="im-f im-tm"><label>שעה ' + timeCtl(tm) + '</label><button type="button" class="im-fb" data-ok' + (sel ? '' : ' disabled') + '>שמירה</button>';
      h += '</div><div class="im-f">' + (withT ? '' : '<button type="button" class="im-fb" data-today>היום</button>') + (el.required || el.min ? '' : '<button type="button" class="im-fb" data-clear>ללא תאריך</button>')   /* a field with an earliest date is one that needs a date */ + '</div>';
      pop.innerHTML = h; place(pop, cur ? cur.trigger : trigger);
      if (keep !== false) { var b = pop.querySelector('.im-d[tabindex="0"]'); if (b) b.focus({ preventScroll: true }); }
    }
    function set(v) {
      var t = live(); if (!t) return;
      var changed = t.value !== v; close();
      if (changed) { t.value = v; sync(t); t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    pop.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.dataset.nav) { focus = new Date(focus.getFullYear(), focus.getMonth() + (+t.dataset.nav), 1); draw(false); pop.querySelector('[data-nav="' + t.dataset.nav + '"]').focus({ preventScroll: true }); }
      else if (t.dataset.d) { if (withT) { sel = parse(t.dataset.d); focus = sel; draw(false); var ti = pop.querySelector('[data-th]'); if (ti) ti.focus(); } else set(t.dataset.d); }
      else if (t.hasAttribute('data-ok')) { var tv = readTm(); if (sel) set(iso(sel) + (tv ? 'T' + tv : '')); }
      else if (t.dataset.pre && window.IshurWhen) { var pv = window.IshurWhen.preset(t.dataset.pre, new Date()); sel = parse(pv); focus = sel; tm = hm(pv); draw(false); var okb = pop.querySelector('[data-ok]'); if (okb) okb.focus({ preventScroll: true }); }   /* fills only; שמירה saves */
      else if (t.hasAttribute('data-today')) { if (!off(today)) { if (withT) { sel = new Date(today); focus = sel; draw(false); } else set(iso(today)); } }
      else if (t.hasAttribute('data-clear')) set('');
    });
    pop.addEventListener('change', function (e) { if (e.target.hasAttribute && (e.target.hasAttribute('data-th') || e.target.hasAttribute('data-tmm'))) tm = readTm(); });
    pop.addEventListener('keydown', function (e) {
      if (withT && e.key === 'Enter' && e.target.hasAttribute && (e.target.hasAttribute('data-th') || e.target.hasAttribute('data-tmm'))) { e.preventDefault(); var ok = pop.querySelector('[data-ok]'); if (ok && !ok.disabled) ok.click(); return; }
      var k = e.key, mv = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 7, ArrowUp: -7 }[k];
      if (mv && e.target.classList.contains('im-d')) { e.preventDefault(); focus = new Date(focus.getFullYear(), focus.getMonth(), focus.getDate() + mv); draw(); }
      else if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); focus = new Date(focus.getFullYear(), focus.getMonth() + (k === 'PageDown' ? 1 : -1), focus.getDate()); draw(); }
      else if (k === 'Tab') {   /* keep the focus inside the calendar */
        var f = [].slice.call(pop.querySelectorAll('button:not([disabled]):not([tabindex="-1"])')), i = f.indexOf(document.activeElement);
        e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    });
    draw(false); reveal(pop, trigger);
    var b = pop.querySelector('.im-d[tabindex="0"]'); (b && !b.disabled ? b : pop).focus({ preventScroll: true });
  }

  /* a long list may draw each select with its current option only and fill the rest when its menu is about to open:
     the page listens for "im:open" (it bubbles) and writes the full option list into the select */
  function ask(el) { try { el.dispatchEvent(new CustomEvent('im:open', { bubbles: true })); } catch (e) {} }
  function openFor(trigger) {
    var el = trigger.__imEl; if (!el || el.disabled || !el.isConnected) return;
    if (cur && cur.trigger === trigger) { close(); return; }
    ask(el); sync(el);
    if (el.tagName === 'SELECT') openSelect(trigger, el); else openDate(trigger, el);
  }
  function triggerOf(t) { var b = t && t.closest ? t.closest('.im-btn,[data-im-host]') : null; return b && b.__imEl ? b : null; }

  /* 07/12 Richard: a click anywhere outside the open menu closes it (not only on its own backdrop or button) */
  document.addEventListener('pointerdown', function (e) { if (cur && cur.pop && !cur.pop.contains(e.target) && !(cur.trigger && cur.trigger.contains(e.target))) close(false); }, true);
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.im-pop')) return;
    var b = triggerOf(e.target); if (b) { e.preventDefault(); openFor(b); }
    refresh();
  });
  document.addEventListener('keydown', function (e) {
    if (cur && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }   /* Esc closes the menu only, not the sheet under it */
    if (cur) return;
    var b = triggerOf(e.target); if (!b || b !== e.target) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (b.hasAttribute('data-im-host') && (e.key === 'Enter' || e.key === ' '))) { e.preventDefault(); e.stopPropagation(); openFor(b); }
  }, true);
  document.addEventListener('change', refresh, true);
  /* the popover hangs on its trigger: when the trigger moves (the page scrolled, the window changed) it closes */
  function moved() { if (!live() || phone()) return; var r = cur.trigger.getBoundingClientRect(); if (Math.abs(r.top - cur.at.top) > 2 || Math.abs(r.left - cur.at.left) > 2) close(false); }
  window.addEventListener('resize', moved);
  window.addEventListener('scroll', moved, true);
  window.addEventListener('popstate', function () { close(false); });

  function start() {
    scan(document.body);
    new MutationObserver(function (ms) {
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i];
        if (m.type === 'childList') { for (var j = 0; j < m.addedNodes.length; j++) scan(m.addedNodes[j]); }
      }
      refresh();
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden'] });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  window.IshurMenu = { foot: true, lazy: true /* fires "im:open" */, scan: function (root) { scan(root || document.body); }, refresh: refresh, close: function () { close(false); }, isOpen: function () { return !!cur; } };
})();
