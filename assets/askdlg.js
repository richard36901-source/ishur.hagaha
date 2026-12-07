/* 07/12/26 our own dialogs for pages that must not use the browser's confirm/alert/prompt
   (Richard: never Chrome's built-in dialogs). Self-contained: no fetch wrapping, so it is
   safe on pages that do not load ux.js.
   askConfirm(text, {title, ok, cancel, danger}) → Promise<bool>   (kept if ux.js already set it)
   askText(text, {title, ok, cancel, value, placeholder, type, copy}) → Promise<string|null>
     copy:true shows the text read-only and selected, for a manual copy. */
(function () {
  if (window.askText) return;
  var css = '.ux-dlg-bg{position:fixed;inset:0;background:rgba(15,46,34,.5);z-index:9000;opacity:0;transition:opacity .18s}.ux-dlg-bg.on{opacity:1}' +
    '.ux-dlg{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) scale(.96);z-index:9001;background:var(--card,#fff);color:var(--ink,#111827);border:1.5px solid var(--gold,#A8853C);border-radius:8px;padding:1.6rem 1.5rem 1.2rem;max-width:22rem;width:88vw;direction:rtl;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.18);opacity:0;transition:opacity .18s,transform .18s;font-family:inherit}' +
    '.ux-dlg.on{opacity:1;transform:translate(-50%,-50%) scale(1)}' +
    '.ux-dlg h3{font-size:1.05rem;margin:0 0 .4rem;font-weight:600}.ux-dlg p{font-size:.9rem;color:var(--ink2,#374151);margin:0 0 1.1rem;line-height:1.6;white-space:pre-line}' +
    '.ux-dlg .row{display:flex;gap:.5rem;justify-content:center}' +
    '.ux-dlg button:not(.ic-dlg-x){font:inherit;font-size:.9rem;font-weight:600;padding:.6rem 1.2rem;min-height:44px;border-radius:8px;cursor:pointer;border:1.5px solid var(--line,#e5e7eb);background:var(--card,#fff);color:var(--ink,#111827);min-width:6.5rem}' +
    '.ux-dlg button.ok{background:var(--green,var(--pine,#0F4C35));color:#fff;border-color:transparent}.ux-dlg button.ok.danger{background:#A8402F}' +
    '.ux-dlg>.ic-dlg-x{position:absolute;top:4px;inset-inline-end:4px;width:44px;height:44px;padding:0;border:0;border-radius:8px;background:none;color:var(--ink3,#6b7280);font:inherit;font-size:1.05rem;line-height:1;cursor:pointer}' +
    '.ux-dlg .ux-in{display:block;width:100%;box-sizing:border-box;min-height:44px;margin:0 0 1rem;padding:.55rem .7rem;border:1.5px solid var(--line,#e5e7eb);border-radius:8px;font:inherit;font-size:.95rem;background:var(--card,#fff);color:var(--ink,#111827);text-align:start}' +
    '.ux-dlg textarea.ux-in{min-height:7rem;resize:vertical;direction:rtl}';
  function addCss() { if (document.getElementById('ux-askdlg-css')) return; var s = document.createElement('style'); s.id = 'ux-askdlg-css'; s.textContent = css; document.head.appendChild(s); }
  function open(text, o, withInput) {
    o = o || {}; addCss();
    return new Promise(function (resolve) {
      var bg = document.createElement('div'); bg.className = 'ux-dlg-bg';
      var box = document.createElement('div'); box.className = 'ux-dlg'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      var h = document.createElement('h3'); h.textContent = o.title || (withInput ? (o.copy ? 'העתקה ידנית' : 'עוד פרט אחד') : 'רגע, לוודא');
      var p = document.createElement('p'); p.textContent = String(text || '');
      var inp = null;
      if (withInput) {
        inp = document.createElement(o.copy ? 'textarea' : 'input'); inp.className = 'ux-in';
        if (!o.copy) { inp.type = o.type || 'text'; if (o.type === 'tel') inp.dir = 'ltr'; }
        else inp.readOnly = true;
        inp.value = o.value == null ? '' : String(o.value); if (o.placeholder) inp.placeholder = o.placeholder;
      }
      var row = document.createElement('div'); row.className = 'row';
      var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'ok' + (o.danger ? ' danger' : ''); ok.textContent = o.ok || (o.copy ? 'סגירה' : withInput ? 'שמירה' : 'כן, להמשיך');
      var no = document.createElement('button'); no.type = 'button'; no.textContent = o.cancel || 'ביטול';
      var x = document.createElement('button'); x.type = 'button'; x.className = 'ic-dlg-x'; x.setAttribute('aria-label', 'סגירה'); x.textContent = '✕';
      row.appendChild(ok); if (!o.copy && !o.noCancel) row.appendChild(no);
      box.appendChild(x); box.appendChild(h); if (text) box.appendChild(p); if (inp) box.appendChild(inp); box.appendChild(row);
      document.body.appendChild(bg); document.body.appendChild(box);
      requestAnimationFrame(function () { bg.classList.add('on'); box.classList.add('on'); if (inp) { inp.focus(); inp.select(); } else ok.focus(); });
      function done(v) { bg.classList.remove('on'); box.classList.remove('on'); setTimeout(function () { bg.remove(); box.remove(); }, 200); document.removeEventListener('keydown', onKey); resolve(v); }
      var yes = function () { return withInput ? (o.copy ? null : inp.value) : true; }, nay = withInput ? null : false;
      function onKey(e) { if (e.key === 'Escape') done(nay); if (e.key === 'Enter' && !(inp && inp.tagName === 'TEXTAREA')) { e.preventDefault(); done(yes()); } }
      ok.addEventListener('click', function () { done(yes()); });
      no.addEventListener('click', function () { done(nay); });
      x.addEventListener('click', function () { done(nay); });
      bg.addEventListener('click', function () { done(nay); });
      document.addEventListener('keydown', onKey);
    });
  }
  if (!window.askConfirm) window.askConfirm = function (t, o) { return open(t, o, false); };
  window.askText = function (t, o) { return open(t, o, true); };
  /* a page without ux.js still has the native alert: show ours instead */
  if (/\[native code\]/.test(String(window.alert))) window.alert = function (m) { open(m, { title: 'הודעה', ok: 'הבנתי', noCancel: true }, false); };
  window.askCopy = function (txt, title) { return open('', { copy: true, value: txt, title: title }, true); };
})();
