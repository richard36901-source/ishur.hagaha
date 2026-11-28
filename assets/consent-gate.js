/* ============================================================================
   ishur.io · consent-gate.js · "לפני שמתחילים" — accepting the terms on entering the board (28/11/2026, Richard)
   ----------------------------------------------------------------------------
   One line in a page's <head>, after config.js (and guard.js where the page has it):
       <script src="assets/consent-gate.js?v=1"></script>
   The app (app/www) carries a copy of this file and of consent-text.js; keep them identical.

   On the setup wizard (upload.html) the tag carries data-mode="setup": no sheet there; the page asks for the box of
   its last step with IshurConsent.inline(container, token, onChange).

   What it does
   · The board: a client with no acceptance of the terms on this event (the team set the event up, or it was sold by
     phone) gets a small sheet: one line, one unticked box ("אני מאשר/ת את תנאי השימוש בלוח הבקרה", the words
     "תנאי השימוש" open the terms), one button. Until it is ticked and sent, the page behind is blurred and can not be
     used. A client who already accepted (at the setup, or here before) is not asked.
   · The terms an event's client accepts are the version in force at its purchase. When that is not the page the site
     serves today, the link opens the kept copy of that version, here and in the page's own "תנאי השימוש" links.
   · A newer terms version asks nobody again (cfg:consent_on_change = off). The two other modes exist for a later
     decision: 'notice' (the sheet "עדכנו את תנאי השימוש" can be closed and returns once a day) and 'block'.
   · A sheet that was shown and not accepted (closed, or the page was left) is reported to the worker too.
   · The team is never asked (the back-office session in this browser travels in x-ishur-staff, as on the board) and
     can not accept for a client.
   · The server holds the same rule (worker/consent.js): the board's data and changes answer 428 "consent-required"
     to a client who has not accepted, so removing this file opens nothing. This file also listens for that answer
     from any call the page makes and opens the sheet then.

   For other code (the board's first-run guide waits for it):
       window.IshurConsent.ready            a Promise, resolved once this visitor may use the page
       document 'ishur:consent-ok'          fired at the same moment (detail: {token, accepted: true|false})
       window.IshurConsent.state            'checking' | 'asking' | 'ok'

   What is sent with the tick (the evidence, worker/consent.js): the sentence exactly as shown and its language, the
   page address, the screen size, when the terms link was opened and whether its end was reached (terms.html reports
   that through same-origin storage), when the box was ticked and when the button was pressed.
   ========================================================================== */
(function () {
  'use strict';
  if (window.IshurConsent) return;
  var W = window, D = document;
  var CFG = W.ISHUR_CONFIG || null, ENV = W.ISHUR_ENV || null;
  var BASE = '';
  try { BASE = ENV && ENV.api ? String(ENV.api).replace(/\/$/, '') : (CFG && CFG.endpoint ? String(CFG.endpoint('status') || '').replace(/\/api\/status$/, '') : ''); } catch (e) {}
  var SITE = ENV && ENV.site ? String(ENV.site).replace(/\/$/, '') + '/' : '';
  var SELF = (D.currentScript && D.currentScript.src) || '';
  var MODE = (D.currentScript && D.currentScript.getAttribute('data-mode')) || 'board';
  var qs; try { qs = new URLSearchParams(location.search); } catch (e) { qs = { get: function () { return null; } }; }
  var pageToken = String(qs.get('t') || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(pageToken)) pageToken = '';
  var demo = qs.get('demo') != null && qs.get('demo') !== '0' && !pageToken;

  var ls = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
  /* the team: the back-office session kept in this browser (never a raw key) */
  var STAFF = '';
  (function () { var a = ls.get('ishur_calls_key') || ''; if (/^(us|sess)\./.test(a)) STAFF = a; else { var b = ls.get('ishur_session') || ''; if (/^us\./.test(b)) STAFF = b; } })();

  var resolveReady, settled = false;
  var api = W.IshurConsent = { state: 'checking', ready: new Promise(function (r) { resolveReady = r; }) };
  function ok(token, accepted) {
    api.state = 'ok';
    if (settled) return; settled = true;
    resolveReady({ token: token || '', accepted: !!accepted });
    try { D.dispatchEvent(new CustomEvent('ishur:consent-ok', { detail: { token: token || '', accepted: !!accepted } })); } catch (e) {}
  }
  var okKey = function (t) { return 'ishur_consent_ok:' + String(t).slice(0, 8); };

  /* ── the network: one wrapper around fetch for this page's calls to the worker ── */
  var f0 = W.fetch ? W.fetch.bind(W) : null;
  var hold = null;          /* while the first answer about this visitor is on its way, the page's own calls wait (4s at most) */
  var sawBlock = false;     /* a call of the page was refused: after the tick the page starts over */
  function isApi(u) { return !!BASE && u.indexOf(BASE + '/api/') === 0; }
  function tokenOf(o) { try { var b = o && typeof o.body === 'string' ? JSON.parse(o.body) : null; return b && /^[0-9a-f-]{36}$/.test(String(b.token || '')) ? String(b.token) : ''; } catch (e) { return ''; } }
  if (f0) W.fetch = function (u, o) {
    var url = String((u && u.url) || u || '');
    if (!isApi(url) || url.indexOf(BASE + '/api/consent') === 0 || typeof u !== 'string') return f0(u, o);
    var opts = Object.assign({}, o || {});
    if (STAFF) { try { var h = new Headers(opts.headers || {}); if (!h.has('x-ishur-staff')) h.set('x-ishur-staff', STAFF); opts.headers = h; } catch (e) {} }
    var marked = url + (url.indexOf('?') === -1 ? '?' : '&') + 'cg=1';   /* tells the worker this page can show the sheet */
    var go = function () {
      return f0(marked, opts).then(function (res) {
        if (res.status === 428) {
          res.clone().json().then(function (j) {
            if (j && j.error === 'consent-required' && MODE === 'board') { sawBlock = true; ask(tokenOf(opts) || pageToken); }
          }).catch(function () {});
        }
        return res;
      });
    };
    return hold ? hold.then(go, go) : go();
  };
  /* the client's signed-in session (phone + code), when there is one: the record then says "entered with the code".
     The worker keeps only a short fingerprint of it. */
  function sessionNow() { var s = ls.get('ishur_acct_session') || ''; if (!s && ENV) { try { s = JSON.parse(ls.get('ishurapp_session') || '""') || ''; } catch (e) {} } return s; }
  function call(body) {
    var bs = sessionNow(); if (bs) body.board_session = bs;
    var headers = { 'Content-Type': 'application/json' };
    if (STAFF) headers['x-ishur-staff'] = STAFF;
    return f0(BASE + '/api/consent', { method: 'POST', headers: headers, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j || {} }; }, function () { return { status: r.status, body: {} }; }); });
  }

  /* ── texts ── */
  var HE = { s: ['קראתי את ', 'תנאי השימוש', ' ואני מסכים/ה להם'], b: ['אני מאשר/ת את ', 'תנאי השימוש', ' בלוח הבקרה'], title: 'לפני שמתחילים', text: 'כדי להשתמש בלוח הבקרה צריך לאשר את תנאי השימוש.', go: 'אישור והמשך',
    title2: 'עדכנו את תנאי השימוש', text2: 'כדי להמשיך להשתמש בלוח הבקרה צריך לאשר את הגרסה המעודכנת.', later: 'לא עכשיו', need: 'כדי לסיים צריך לסמן את אישור תנאי השימוש',
    staff: 'מחוברים כצוות: רק הלקוח מאשר את תנאי השימוש. ההגדרות יישמרו, והלקוח יאשר בכניסה שלו ללוח הבקרה.',
    fail: 'האישור לא נשמר כרגע. נסו שוב בעוד רגע.', help: 'עדיין לא מסתדר? כתבו לנו בוואטסאפ ונסדר את זה יחד.', team: 'החיבור של הצוות למערכת פג. היכנסו מחדש למערכת הניהול ורעננו את הדף.' };
  var RTL = { he: 1, ar: 1, yi: 1 };
  function langNow() {
    var l = 'he';
    try { var I = W.IshurI18n; l = (I && (typeof I.get === 'function' ? I.get() : I.lang)) || ''; } catch (e) {}
    /* the page's language script may still be on its way: the same choice it will read (?lang=, then this device's) */
    if (!l || l === 'he') { var q = qs.get('lang') || ls.get('ishur_lang') || ''; if (/^[a-z]{2}$/.test(q)) l = q; }
    if (!l) l = D.documentElement.getAttribute('lang') || 'he';
    return String(l).slice(0, 2);
  }
  function texts(then) {
    if (W.ISHUR_CONSENT_TEXT) return then(W.ISHUR_CONSENT_TEXT);
    var s = D.createElement('script'), done = false, fin = function () { if (done) return; done = true; then(W.ISHUR_CONSENT_TEXT || { he: HE }); };
    s.src = SELF ? SELF.replace(/consent-gate\.js.*$/, 'consent-text.js?v=1') : 'assets/consent-text.js?v=1';
    s.onload = fin; s.onerror = fin; setTimeout(fin, 2500);
    (D.head || D.documentElement).appendChild(s);
  }

  /* ── the sheet ── */
  var CSS = '.icg-bg{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,46,34,.28);font-family:Heebo,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}' +
    '.icg{width:100%;max-width:400px;background:#fff;color:#1B2620;border:1px solid #E3E1D8;border-radius:8px;padding:22px 20px 18px;box-shadow:0 12px 40px rgba(15,46,34,.18);line-height:1.55;box-sizing:border-box}' +
    '.icg *{box-sizing:border-box}.icg h2{margin:0 0 6px;font-size:1.12rem;font-weight:700;color:#0F2E22}.icg p{margin:0;font-size:.92rem;color:#4A554C}' +
    '.icg label{display:flex;gap:10px;align-items:flex-start;margin:16px 0 0;padding:12px;border:1px solid #E3E1D8;border-radius:8px;font-size:.94rem;cursor:pointer;min-height:48px}' +
    '.icg input[type=checkbox]{flex:none;width:22px;height:22px;margin:1px 0 0;accent-color:#0F4C35}.icg a{color:#0F4C35;text-decoration:underline;font-weight:600}' +
    '.icg button{display:block;width:100%;margin-top:14px;min-height:48px;border:0;border-radius:8px;background:#0F4C35;color:#fff;font:inherit;font-size:1rem;font-weight:600;cursor:pointer}' +
    '.icg button[disabled]{background:#E3E1D8;color:#7A8279;cursor:default}.icg button.icg-later{background:transparent;color:#4A554C;font-weight:500;margin-top:6px;min-height:44px}html[data-theme=dark] .icg button.icg-later{background:transparent;color:#C3CCC5}.icg .icg-m{min-height:1.2em;margin-top:10px;font-size:.84rem;color:#4A554C}' +
    '.icg-in{display:flex;gap:10px;align-items:flex-start;margin:14px 0 10px;padding:12px;border:1px solid #D9D6CB;border-radius:8px;font-size:.92rem;line-height:1.5;cursor:pointer;text-align:start;min-height:48px;background:#fff;color:#1B2620}' +
    '.icg-in input{flex:none;width:22px;height:22px;margin:1px 0 0;accent-color:#0F4C35}.icg-in a{color:#0F4C35;text-decoration:underline;font-weight:600}.icg-in:focus-within{border-color:#0F4C35}' +
    '.icg-note{margin:14px 0 10px;padding:10px 12px;border:1px solid #D9D6CB;border-radius:8px;font-size:.86rem;line-height:1.5;color:#4A554C;background:#FAF8F1;text-align:start}' +
    'html[data-theme=dark] .icg-in{background:#1A201C;color:#ECEFEA;border-color:#2A322C}html[data-theme=dark] .icg-in a{color:#7BC9A4}html[data-theme=dark] .icg-note{background:#1A201C;color:#C3CCC5;border-color:#2A322C}' +
    '.icg label:focus-within{border-color:#0F4C35}.icg button:focus-visible,.icg a:focus-visible{outline:2px solid #A8853C;outline-offset:2px}' +
    'html[data-theme=dark] .icg{background:#1A201C;color:#ECEFEA;border-color:#2A322C}html[data-theme=dark] .icg h2{color:#ECEFEA}html[data-theme=dark] .icg p,html[data-theme=dark] .icg .icg-m{color:#C3CCC5}' +
    'html[data-theme=dark] .icg label{border-color:#2A322C}html[data-theme=dark] .icg a{color:#7BC9A4}html[data-theme=dark] .icg button{background:#2C7A5B}html[data-theme=dark] .icg button[disabled]{background:#2A322C;color:#93A097}' +
    'html[data-theme=dark] .icg input[type=checkbox]{accent-color:#2C7A5B}html[data-theme=dark] .icg-bg{background:rgba(0,0,0,.45)}' +
    'html.icg-on body>*:not(.icg-bg){filter:blur(7px);pointer-events:none!important;-webkit-user-select:none;user-select:none}html.icg-on,html.icg-on body{overflow:hidden}' +
    '@media (max-width:480px){.icg-bg{align-items:flex-end;padding:0}.icg{max-width:none;border-radius:8px 8px 0 0;border-bottom:0;padding-bottom:calc(18px + env(safe-area-inset-bottom,0px))}}' +
    '@media (prefers-reduced-motion:no-preference){.icg{animation:icg-in .22s ease-out both}@keyframes icg-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}}';

  var open = false;
  var watch = null;
  function cover(on) {
    var root = D.documentElement; root.classList.toggle('icg-on', on);
    var mark = function () { try { Array.prototype.forEach.call(D.body.children, function (el) { if (el.classList.contains('icg-bg')) return; if (on) { if (!el.hasAttribute('inert')) { el.setAttribute('inert', ''); el.setAttribute('data-icg-inert', ''); } } else if (el.hasAttribute('data-icg-inert')) { el.removeAttribute('inert'); el.removeAttribute('data-icg-inert'); } }); } catch (e) {} };
    mark();
    /* whatever the page adds to itself while the sheet is up (a toast, a guide, a late section) is behind it too */
    try { if (watch) { watch.disconnect(); watch = null; } if (on && W.MutationObserver) { watch = new MutationObserver(mark); watch.observe(D.body, { childList: true }); } } catch (e) {}
  }
  function el(tag, cls, text) { var e = D.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function css() { if (!D.getElementById('icg-css')) { var st = el('style'); st.id = 'icg-css'; st.textContent = CSS; (D.head || D.documentElement).appendChild(st); } }
  function pick(T) { var lang = langNow(); if (!T[lang]) lang = 'he'; return { lang: lang, X: T[lang] || T.he || HE }; }
  function screenOf() { return (W.innerWidth || 0) + 'x' + (W.innerHeight || 0) + '@' + (W.devicePixelRatio || 1); }
  function appOf() { var inApp = !!ENV || /[?&]app=1(&|$)/.test(location.search) || D.documentElement.classList.contains('in-app'); return inApp ? 'app' + (ENV && ENV.version ? ' ' + ENV.version : '') : ''; }
  /* the sentence with its link, and what happened to it */
  function sentence(parts, info) {
    var ev = { id: Math.random().toString(36).slice(2, 12), opened: '', opens: 0, tick: '' };
    var span = el('span', 'icg-s'), link = el('a', '', parts[1]);
    var own = info && info.terms && info.terms.url;      /* the event's own terms version, when it is not today's page */
    link.href = own || ((SITE || '') + 'terms.html?c=' + ev.id); link.target = '_blank'; link.rel = 'noopener';
    link.addEventListener('click', function () { ev.opens++; if (!ev.opened) ev.opened = new Date().toISOString(); });
    span.appendChild(D.createTextNode(parts[0])); span.appendChild(link); span.appendChild(D.createTextNode(parts[2]));
    return { span: span, link: link, ev: ev, payload: function (lang, via) {
      var read = null; try { read = JSON.parse(ls.get('ishur_terms_read:' + ev.id) || 'null'); } catch (e) {}
      return { ticked: true, sentence: span.textContent, lang: lang, page: location.href, via: via, app: appOf(), screen: screenOf(),
        opened: (read && read.opened) || ev.opened, opens: ev.opens, end: (read && read.end) || '', tick: ev.tick, go: new Date().toISOString() };
    } };
  }
  /* the page's own "תנאי השימוש" links open the event's version too */
  function ownTermsLinks(info) {
    var u = info && info.terms && info.terms.url; if (!u) return;
    var run = function () { try { Array.prototype.forEach.call(D.querySelectorAll('a[href*="terms.html"]'), function (a) { if (!a.closest('.icg,.icg-in')) { a.href = u; a.target = '_blank'; a.rel = 'noopener'; } }); } catch (e) {} };
    if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', run); else run();
    setTimeout(run, 3000);
  }

  function ask(token, info) {
    if (open || !token) return;
    open = true; api.state = 'asking';
    var start = function () { texts(function (T) { draw(token, T, info || {}); }); };
    var go = function () { if (D.body) start(); else D.addEventListener('DOMContentLoaded', start); };
    if (info) return go();
    call({ action: 'state', token: token }).then(function (r) { info = r.body || {}; go(); }, function () { info = {}; go(); });
  }

  function draw(token, T, info) {
    var p = pick(T), lang = p.lang, X = p.X;
    var changed = info.reason === 'changed', canClose = changed && info.mode === 'notice';
    css();
    var bg = el('div', 'icg-bg'); bg.setAttribute('data-noi18n', ''); bg.setAttribute('dir', RTL[lang] ? 'rtl' : 'ltr'); bg.setAttribute('lang', lang);
    var card = el('div', 'icg'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', 'icg-t');
    var h = el('h2', '', changed ? X.title2 : X.title); h.id = 'icg-t'; card.appendChild(h);
    var msg = el('div', 'icg-m'); msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');

    /* a team member whose sign-in ran out: no box to tick, the way back in instead */
    if (STAFF) {
      card.appendChild(el('p', '', X.team));
      var lb = el('button', '', 'כניסת צוות'); lb.type = 'button'; lb.onclick = function () { location.href = (SITE || '/') + 'next/login.html'; };
      card.appendChild(lb); bg.appendChild(card); D.body.appendChild(bg); cover(true); return;
    }

    card.appendChild(el('p', '', changed ? X.text2 : X.text));
    var S = sentence(X.b, info), ev = S.ev, shownAt = new Date().toISOString(), finished = false;
    var label = el('label'), box = el('input'); box.type = 'checkbox'; box.id = 'icg-box'; S.link.id = 'icg-terms';
    label.appendChild(box); label.appendChild(S.span); card.appendChild(label);
    var btn = el('button', '', X.go); btn.type = 'button'; btn.id = 'icg-go'; btn.disabled = true;
    card.appendChild(btn);
    if (canClose) { var later = el('button', 'icg-later', X.later); later.type = 'button'; later.id = 'icg-later'; card.appendChild(later); later.addEventListener('click', function () { notAccepted('closed'); ls.set(laterKey(token), new Date().toISOString().slice(0, 10)); close(); ok(token, false); }); }
    card.appendChild(msg);
    bg.appendChild(card); D.body.appendChild(bg); cover(true);
    try { box.focus({ preventScroll: true }); } catch (e) {}

    /* shown and not accepted: told to the worker once (it keeps at most one an hour) */
    function notAccepted(outcome) {
      if (finished) return; finished = true;
      try { f0(BASE + '/api/consent', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'shown', token: token, board_session: sessionNow() || undefined, outcome: outcome, shown_at: shownAt, closed_at: new Date().toISOString(),
        consent: { sentence: S.span.textContent, lang: lang, page: location.href, app: appOf(), screen: screenOf(), opened: ev.opened, opens: ev.opens, tick: ev.tick } }) }).catch(function () {}); } catch (e) {}
    }
    W.addEventListener('pagehide', function () { if (open) notAccepted('left'); });
    function close() { cover(false); if (bg.parentNode) bg.parentNode.removeChild(bg); open = false; }

    box.addEventListener('change', function () { btn.disabled = !box.checked; ev.tick = box.checked ? new Date().toISOString() : ''; msg.textContent = ''; });
    var tries = 0, busy = false;
    btn.addEventListener('click', function () {
      if (busy || !box.checked) return;
      busy = true; btn.disabled = true; tries++; msg.textContent = '';
      call({ action: 'accept', token: token, attempt: tries, consent: S.payload(lang, 'sheet') })
        .then(function (r) {
          busy = false;
          if (r.status === 200 && r.body.ok) return done();
          if (r.status === 403 && r.body.error === 'staff-cannot-accept') { msg.textContent = X.team; return; }
          failed();
        }, function () { busy = false; failed(); });
    });
    function failed() {
      btn.disabled = !box.checked; msg.textContent = X.fail;
      if (tries >= 3) {
        msg.textContent = ''; var a = el('a', '', X.help);
        a.href = (CFG && CFG.waLink) ? CFG.waLink('היי, לא מצליח לאשר את תנאי השימוש בלוח הבקרה') : 'https://wa.me/' + ((ENV && ENV.whatsapp) || '972559504499');
        a.target = '_blank'; a.rel = 'noopener'; msg.appendChild(a);
      }
    }
    function done() {
      finished = true; ls.set(okKey(token), '1'); close();
      /* a call of this page was refused while the sheet was up: a web page starts over; the app listens for the event and loads again */
      if (sawBlock && !ENV) { api.state = 'ok'; location.reload(); return; }
      settled = false; api.ready = Promise.resolve({ token: token, accepted: true }); ok(token, true);
    }
  }
  var laterKey = function (t) { return 'ishur_consent_later:' + String(t).slice(0, 8); };

  /* ── the box of the setup wizard's last step ──
     IshurConsent.inline(container, token, onChange) → onChange(ctl) on every change; ctl = { need, staff, checked, payload() }.
     need: the save waits for the tick. payload(): the JSON string that goes in the form field 'consent'. */
  api.inline = function (box, token, onChange) {
    var ctl = { need: true, staff: false, checked: false, ready: false, payload: function () { return ''; }, focus: function () {} };
    var tell = function () { try { onChange && onChange(ctl); } catch (e) {} };
    var render = function (info) {
      texts(function (T) {
        var p = pick(T), X = p.X; css(); box.innerHTML = ''; box.setAttribute('data-noi18n', ''); box.setAttribute('dir', RTL[p.lang] ? 'rtl' : 'ltr');
        ctl.ready = true; ctl.staff = !!info.staff; ctl.need = info.ok === false || info.need_setup == null ? true : !!info.need_setup; ctl.hint = X.need;
        if (ctl.staff || STAFF) { ctl.staff = true; ctl.need = false; box.appendChild(el('p', 'icg-note', X.staff)); return tell(); }
        if (!ctl.need) return tell();
        var S = sentence(X.s, info), label = el('label', 'icg-in'), cb = el('input'); cb.type = 'checkbox'; cb.id = 'consentChk'; S.link.id = 'consentTerms';
        label.appendChild(cb); label.appendChild(S.span); box.appendChild(label);
        cb.addEventListener('change', function () { ctl.checked = cb.checked; S.ev.tick = cb.checked ? new Date().toISOString() : ''; tell(); });
        ctl.payload = function () { return cb.checked ? JSON.stringify(S.payload(p.lang, 'inline')) : ''; };
        ctl.focus = function () { try { label.scrollIntoView({ block: 'center' }); cb.focus({ preventScroll: true }); } catch (e) {} };
        tell();
      });
    };
    if (!f0 || !BASE || !token) { render({ need_setup: true }); return ctl; }
    call({ action: 'state', token: token }).then(function (r) { var j = r.status === 200 ? r.body : {}; ownTermsLinks(j); render(j); }, function () { render({}); });
    return ctl;
  };

  /* ── on load ── */
  if (MODE !== 'board') { ok('', false); return; }
  if (!f0 || !BASE || demo) { ok('', false); return; }
  if (!pageToken) { ok('', false); return; }                 /* the app, the personal area: the worker's answer opens the sheet when it is needed */
  var cached = !!ls.get(okKey(pageToken)) && !STAFF;         /* accepted on this device before: the page's calls do not wait */
  var first = call({ action: 'state', token: pageToken, entry: 'board', page: location.href, lang: langNow() }).then(function (r) {
    var j = r.status === 200 && r.body.ok ? r.body : null;
    if (j) ownTermsLinks(j);
    if (j && j.need_board) {
      /* a newer terms version in 'notice' mode: once a day, and the page works meanwhile */
      if (j.reason === 'changed' && j.mode === 'notice') { if (ls.get(laterKey(pageToken)) !== new Date().toISOString().slice(0, 10)) ask(pageToken, j); else ok(pageToken, false); return; }
      ask(pageToken, j); return;
    }
    if (j && !j.staff) ls.set(okKey(pageToken), '1');
    ok(pageToken, false);
  }, function () { ok(pageToken, false); });               /* no answer: the page goes on, and the worker still decides */
  /* the page's own calls wait for that answer, so the board is not drawn and then covered — never longer than 4 seconds */
  if (!cached) hold = Promise.race([first, new Promise(function (r) { setTimeout(r, 4000); })]).then(function () { if (api.state === 'asking' && !settled) return api.ready; }).then(function () { hold = null; }, function () { hold = null; });
})();
