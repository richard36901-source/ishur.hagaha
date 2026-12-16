/* 05/12/2026 Richard: a worker gets an alert on her computer and phone when a customer answers in a conversation that is
   hers. Since 05/12 night it is the alerts row inside the account menu (the slot [data-acct-slot] of next/assets/adminbar.js; on the phone the slot sits in "עוד"). The server side is worker/staff-push.js; the
   alert itself carries no customer detail. 16/12: the same switch also brings "משימה חדשה" (a task given to me). On an iPhone alerts work only from the home screen, so the bell opens the
   add-to-home-screen sheet there (assets/staff-install.js). */
(function () {
  'use strict';
  if (window.IshurStaffAlerts) return;
  var API = (window.ISHUR_CONFIG && window.ISHUR_CONFIG.endpoint) ? window.ISHUR_CONFIG.endpoint('status').replace(/\/api\/status$/, '') : 'https://go.ishur.io';
  function key() { try { return localStorage.getItem('ishur_calls_key') || ''; } catch (e) { return ''; } }
  function api(body) { body.admin_key = key(); return fetch(API + '/api/staff-push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }); }
  var can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  var ua = navigator.userAgent || '', isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  var BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16.500V11a6 6 0 1 1 12 0v5.500l1.500 2h-15z"/><path d="M10 20.500a2.200 2.200 0 0 0 4 0"/></svg>';
  var CSS = '.sa-btn.on::after{content:"";flex:0 0 auto;margin-inline-start:auto;width:8px;height:8px;border-radius:4px;background:#2E9E6B}' +
    '.sa-tip{position:fixed;z-index:9001;inset-inline:16px;bottom:calc(16px + env(safe-area-inset-bottom));margin:auto;max-width:380px;background:var(--paper,#fff);color:var(--ink,#16241d);border:1px solid var(--line,#d9d4c8);border-radius:8px;padding:.7rem .9rem;font-size:.9rem;line-height:1.5;box-shadow:0 8px 28px rgba(0,0,0,.2);direction:rtl;text-align:right}';
  var btn = null, state = { on: false, key: '', ready: false, signed: false }, reg = null, busy = false;
  function css() { if (document.getElementById('sa-css')) return; var s = document.createElement('style'); s.id = 'sa-css'; s.textContent = CSS; document.head.appendChild(s); }
  function tip(t) { css(); var o = document.getElementById('saTip'); if (o) o.remove(); var d = document.createElement('div'); d.id = 'saTip'; d.className = 'sa-tip'; d.setAttribute('role', 'status'); d.textContent = t; document.body.appendChild(d); setTimeout(function () { d.remove(); }, 5000); }
  function paint() { if (!btn) return; btn.classList.toggle('on', state.on); var t = state.on ? 'התראות פועלות במכשיר הזה · לחיצה מכבה' : 'הפעלת התראות על תשובות בשיחות שלי'; btn.title = t; btn.setAttribute('aria-pressed', String(state.on)); var l = btn.querySelector('.sa-lbl'); if (l) l.textContent = state.on ? 'התראות: פועלות' : 'התראות: כבויות'; }
  function b64(s) { var p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; }
  function sw() { return reg ? Promise.resolve(reg) : navigator.serviceWorker.register('/next/staff-sw.js', { scope: '/next/' }).then(function (r) { reg = r; return r; }); }
  function refresh() {
    if (!can) return api({ action: 'state' }).then(function (j) { state.ready = !!j.ready; state.signed = !!j.signed_in; paint(); })['catch'](function () {});
    return sw().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      return api({ action: 'state', endpoint: sub ? sub.endpoint : '' }).then(function (j) { state.key = j.key || ''; state.ready = !!j.ready; state.signed = !!j.signed_in; state.on = !!(sub && j.mine && Notification.permission === 'granted'); paint(); });
    })['catch'](function () {});
  }
  function click() {
    if (busy) return;
    if (isIOS && !standalone) { if (window.IshurStaffInstall) IshurStaffInstall.open(); tip('באייפון התראות עובדות רק כשהמערכת פתוחה ממסך הבית. מוסיפים למסך הבית, פותחים משם ולוחצים שוב על ״התראות״ בתפריט.'); return; }
    if (!can) return tip('הדפדפן הזה לא תומך בהתראות. אפשר בכרום, באדג׳ או בספארי.');
    if (!state.signed) return tip('התראות אישיות דורשות כניסה עם חשבון גוגל שלך.');
    if (!state.ready || !state.key) return tip('ההתראות עוד לא הופעלו במערכת.');
    busy = true;
    if (state.on) return sw().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) { if (!sub) return; var ep = sub.endpoint; return sub.unsubscribe().then(function () { return api({ action: 'unsub', endpoint: ep }); }); })
      .then(function () { state.on = false; paint(); tip('ההתראות כובו במכשיר הזה.'); })['catch'](function () { tip('לא הצלחנו לכבות. נסו שוב.'); }).then(function () { busy = false; });
    Notification.requestPermission().then(function (p) {
      if (p !== 'granted') { tip('ההתראות חסומות בדפדפן. מאשרים אותן בהגדרות האתר ולוחצים שוב.'); return; }
      return sw().then(function (r) { return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(state.key) }); })
        .then(function (sub) { return api({ action: 'sub', endpoint: sub.endpoint }); })
        .then(function (j) { if (!j || !j.ok) throw new Error('sub'); state.on = true; paint(); tip('ההתראות פועלות. משימה חדשה בשבילך, או תשובה של לקוח בשיחה שלך, יגיעו כהתראה למכשיר הזה.'); });
    })['catch'](function () { tip('לא הצלחנו להפעיל התראות. נסו שוב.'); }).then(function () { busy = false; });
  }
  function mount() {
    if (document.getElementById('saBtn')) return true;
    var slot = document.querySelector('[data-acct-slot]'); if (!slot) return false;
    if (!key()) return true;
    css(); btn = document.createElement('button'); btn.type = 'button'; btn.id = 'saBtn'; btn.className = 'ibar-arow sa-btn'; btn.innerHTML = BELL + '<span class="sa-lbl"></span>'; btn.addEventListener('click', click);
    slot.insertBefore(btn, slot.firstChild); paint(); refresh(); return true;
  }
  /* 05/12 an action the owner closed for this worker (worker/auth.js actBlocked): the server answers 403 'action-blocked'; say it in words on any page */
  try { var f0 = window.fetch; window.fetch = function () { return f0.apply(this, arguments).then(function (r) { if (r && r.status === 403) { try { r.clone().json().then(function (j) { if (j && j.error === 'action-blocked') tip(j.message_he || 'הפעולה הזו לא פתוחה למשתמש שלך.'); })['catch'](function () {}); } catch (e) {} } return r; }); }; } catch (e) {}
  var n = 0, iv = setInterval(function () { if (mount() || ++n > 40) clearInterval(iv); }, 250);
  window.IshurStaffAlerts = { refresh: refresh };
})();
