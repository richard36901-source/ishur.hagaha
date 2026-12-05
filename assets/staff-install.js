/* 05/12/2026 Richard: a button for the workers to put the system on the home screen (needed for alerts on an iPhone).
   Loaded by next/assets/adminbar.js (every back-office page: since 05/12 night a row inside the account menu, slot [data-acct-slot])
   and by crew.html (a rep or a hostess has no rail: a button with words).
   Android / desktop Chrome: the browser's own install prompt. iPhone: the three steps in a small sheet.
   Nothing shows when the page already runs from the home screen. */
(function () {
  'use strict';
  if (window.IshurStaffInstall) return;
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var iosOther = isIOS && /CriOS|FxiOS|EdgiOS|GSA\//.test(ua);
  var onCrew = /\/crew(\.html)?$/.test(location.pathname), sid = /[?&]sid=/.test(location.search);
  /* the staff page has its own home-screen entry; a hostess on her personal link keeps the address she has */
  if (onCrew && !sid && !document.querySelector('link[rel="manifest"]')) { var l = document.createElement('link'); l.rel = 'manifest'; l.href = '/crew.webmanifest'; document.head.appendChild(l); }
  var deferred = null, btn = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; });
  window.addEventListener('appinstalled', function () { standalone = true; if (btn) btn.remove(); close(); });
  var CSS = '.si-btn{display:inline-grid;place-items:center;width:44px;height:44px;border:1px solid transparent;border-radius:8px;background:none;color:inherit;cursor:pointer;padding:0}.si-btn svg{width:20px;height:20px}' +
    '.si-btn:hover{background:rgba(127,127,127,.14)}.si-btn:focus-visible{outline:2px solid #A8853C;outline-offset:2px}.si-btn.txt{width:auto;min-height:44px;gap:.4rem;padding:0 .7rem;display:inline-flex;align-items:center;font:inherit;font-size:.82rem;font-weight:600;border-color:var(--line,#d9d4c8)}' +
    '.si-back{position:fixed;inset:0;z-index:9000;background:rgba(10,20,15,.45);display:grid;place-items:end center;padding:16px}@media(min-width:640px){.si-back{place-items:center}}' +
    '.si-sheet{width:min(420px,100%);background:var(--paper,#fff);color:var(--ink,#16241d);border-radius:8px;padding:18px 18px 14px;box-shadow:0 12px 40px rgba(0,0,0,.25);direction:rtl;text-align:right;font-family:inherit}' +
    '.si-sheet h3{margin:0 0 .5rem;font-size:1.05rem}.si-sheet ol{margin:.2rem 0 .8rem;padding-inline-start:1.2rem;line-height:1.9;font-size:.92rem}.si-sheet p{margin:0 0 .8rem;font-size:.92rem;line-height:1.6}' +
    '.si-row{display:flex;gap:.5rem;justify-content:flex-start}.si-row button{min-height:44px;padding:0 1rem;border-radius:8px;border:1px solid var(--line,#d9d4c8);background:none;color:inherit;font:inherit;font-weight:600;cursor:pointer}.si-row .go{background:#0F4C35;border-color:#0F4C35;color:#fff}';
  var ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.2"/><path d="M12 7.5v6M9.4 11.2l2.6 2.600 2.600-2.600M10.500 18h3"/></svg>';
  function css() { if (document.getElementById('si-css')) return; var s = document.createElement('style'); s.id = 'si-css'; s.textContent = CSS; document.head.appendChild(s); }
  function close() { var b = document.getElementById('siBack'); if (b) b.remove(); var a = document.querySelector('.ibar-acct'); if (btn && btn.offsetParent !== null) btn.focus(); else if (a && a.offsetParent !== null) a.focus(); }
  function steps() {
    if (iosOther) return '<p>באייפון ההוספה למסך הבית עובדת מספארי.</p><ol><li>פותחים את הכתובת הזו ב<b>ספארי</b></li><li>לוחצים על כפתור השיתוף בתחתית</li><li>בוחרים <b>"הוספה למסך הבית"</b> ואז <b>"הוסף"</b></li></ol>';
    if (isIOS) return '<ol><li>לוחצים על כפתור השיתוף בתחתית ספארי</li><li>בוחרים <b>"הוספה למסך הבית"</b></li><li>לוחצים <b>"הוסף"</b></li></ol><p>אחרי זה פותחים את המערכת מהסמל שבמסך הבית.</p>';
    if (/Android/.test(ua)) return '<ol><li>פותחים את תפריט הדפדפן (שלוש הנקודות)</li><li>בוחרים <b>"הוספה למסך הבית"</b> או <b>"התקנת האפליקציה"</b></li></ol>';
    return '<ol><li>בכרום: לוחצים על סמל ההתקנה בקצה שורת הכתובת, או תפריט ← <b>"התקנת ishur"</b></li><li>בספארי במק: קובץ ← <b>"הוספה ל-Dock"</b></li></ol>';
  }
  function open() {
    css(); if (document.getElementById('siBack')) return;
    var back = document.createElement('div'); back.id = 'siBack'; back.className = 'si-back';
    back.innerHTML = '<div class="si-sheet" role="dialog" aria-modal="true" aria-labelledby="siT"><h3 id="siT">הוספה למסך הבית</h3>' +
      (deferred ? '<p>המערכת תיפתח כמו אפליקציה, בלחיצה אחת מהמסך הראשי.</p>' : steps()) +
      '<div class="si-row">' + (deferred ? '<button type="button" class="go" data-si-go>הוספה</button>' : '') + '<button type="button" data-si-x>סגירה</button></div></div>';
    back.addEventListener('click', function (e) {
      if (e.target === back || e.target.closest('[data-si-x]')) return close();
      if (e.target.closest('[data-si-go]') && deferred) { var d = deferred; deferred = null; d.prompt(); close(); }
    });
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { document.removeEventListener('keydown', esc); close(); } });
    document.body.appendChild(back); (back.querySelector('[data-si-go]') || back.querySelector('[data-si-x]')).focus();
  }
  function make(withText, row) {
    css(); var b = document.createElement('button'); b.type = 'button'; b.id = 'siBtn'; b.className = row ? 'ibar-arow' : 'si-btn' + (withText ? ' txt' : '');
    b.title = 'הוספה למסך הבית'; if (!row) b.setAttribute('aria-label', 'הוספה למסך הבית'); b.innerHTML = ICON + (row ? '<span>התקנה כאפליקציה</span>' : withText ? '<span>למסך הבית</span>' : '');
    b.addEventListener('click', open); return b;
  }
  function mount() {
    if (standalone || document.getElementById('siBtn')) return true;
    var slot = document.querySelector('[data-acct-slot]');
    if (slot) { btn = make(false, true); slot.appendChild(btn); return true; }
    var role = document.getElementById('meRole');
    if (onCrew && role && !document.documentElement.classList.contains('cw-adm') && role.textContent) { btn = make(true); role.parentNode.parentNode.appendChild(btn); return true; }
    return false;
  }
  var n = 0, iv = setInterval(function () { if (mount() || ++n > 40) clearInterval(iv); }, 250);
  window.IshurStaffInstall = { open: open, standalone: function () { return standalone; } };
})();
