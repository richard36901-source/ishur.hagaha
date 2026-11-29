/* ishur.io · recorded dial for the reps (28/11/2026, worker/rep-calls.js)
   This file owns the "חיוג מוקלט" button. Pages do not build it themselves; a row that wants it calls the hook,
   feature-detected, and puts the returned HTML next to its phone number:

     var rc = window.IshurRepCall ? IshurRepCall.button({ phone: lead.phone, type: 'lead', id: lead.phone, name: lead.name }) : '';
     // a client row adds the event token (the server uses it to tell a client from a lead):
     //   IshurRepCall.button({ phone: e.phone, type: 'client', id: e.token, token: e.token, name: e.client, event: e.name })

   · button(target) → an HTML string ('' for a number that is not a phone). The button is the design language's icon button, 36×36 (44×44 under 700px), carries
     its own CSS and click handling (it stops the click, so a clickable row does not open), and is display:none until the
     SERVER says this signed-in person may dial (POST /api/rep-call {action:'status'} → can_dial: role, switch, configuration,
     her own phone on file). A failed or refused status leaves every button hidden. Rows painted later need nothing more.
   · dial(target) → Promise<json|null>: the same confirm + dial without a button (a menu item, a card action). Resolves null
     when this person may not dial or said no.
   · The first time a rep presses it she is asked ONCE to confirm "ידוע לי שהשיחות שאני מבצע/ת דרך המערכת מוקלטות ונשמרות" (the server
     stores who / when: action 'ack'); until then the server refuses to dial. Pages need to do nothing for it.
   · can() → true once the server allowed it; ready → the Promise of the first status answer; state.status holds it.
   · html.repcall-on is set while dialling is allowed, for a page that wants to make room for the icon.
   The plain tel: icon is the unrecorded phone dialler and is not ours. target = { phone, type: 'lead'|'client'|'guest', id, token, name, event }. */
(function () {
  'use strict';
  var S = { can: false, needsAck: false, ackText: '', status: null, live: null, timer: 0 };
  /* 29/11 the look is the design language's icon button (assets/controls.css: ic-btn ic-btn-secondary ic-btn-icon ic-btn-sm, 36px;
     44px on phones); this CSS only hides it until dialling is allowed and draws the red "recording" dot */
  var CSS = '.repcall-btn{display:none;position:relative;flex:none}' +
    'html.repcall-on .repcall-btn{display:inline-flex}.repcall-btn:disabled{cursor:wait}.repcall-btn .dot{position:absolute;top:4px;inset-inline-end:4px;width:7px;height:7px;border-radius:50%;background:#C0392B}' +
    '.repcall-bar{position:fixed;inset-inline:0;bottom:0;z-index:95;display:flex;gap:.7rem;align-items:center;justify-content:center;flex-wrap:wrap;padding:.6rem .9rem;background:var(--card,#fff);color:var(--ink,#1B2420);border-top:1px solid var(--line,#E3E1D8);font-size:.86rem}' +
    '@media (max-width:700px){.repcall-btn{width:44px;height:44px}}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function key() { try { return localStorage.getItem('ishur_calls_key') || ''; } catch (e) { return ''; } }
  function url() { var c = window.ISHUR_CONFIG; return c && c.endpoint ? c.endpoint('callers').replace(/\/api\/callers$/, '/api/rep-call') : '/api/rep-call'; }
  function api(body) {
    body = body || {}; body.admin_key = key();
    return fetch(url(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); }).catch(function () { return null; });
  }
  function toast(m) { if (window.IshurUX && IshurUX.toast) IshurUX.toast(m, 5000); else if (window.console) console.log(m); }
  function ask(text) { return window.askConfirm ? window.askConfirm(text, { title: 'חיוג מוקלט', ok: 'חייג' }) : Promise.resolve(window.confirm(text)); }
  /* the one-time recording statement: asked on her first press, stored by the server with her account and the time */
  function ensureAck() {
    if (!S.needsAck) return Promise.resolve(true);
    var text = (S.ackText || 'ידוע לי שהשיחות שאני מבצע/ת דרך המערכת מוקלטות ונשמרות') + '.';
    return (window.askConfirm ? window.askConfirm(text, { title: 'אישור חד-פעמי', ok: 'מאשר/ת' }) : Promise.resolve(window.confirm(text))).then(function (yes) {
      if (!yes) return false;
      return api({ action: 'ack', agree: true }).then(function (j) { if (j && j.ok) { S.needsAck = false; return true; } toast('האישור לא נשמר. לנסות שוב.'); return false; });
    });
  }
  function css() {
    if (document.getElementById('repcall-css')) return; var s = document.createElement('style'); s.id = 'repcall-css'; s.textContent = CSS; document.head.appendChild(s);
    if (!document.querySelector('link[href*="controls.css"]')) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/assets/controls.css'; document.head.insertBefore(l, document.head.firstChild); }   /* the button's look, before the page's own styles */
  }

  function btn(phone, ref) {
    var d = String(phone || '').replace(/\D/g, ''); if (/^0\d{8,9}$/.test(d)) d = '972' + d.slice(1);
    if (!/^972\d{8,9}$/.test(d)) return '';
    ref = ref || {};
    return '<button type="button" class="repcall-btn ic-btn ic-btn-secondary ic-btn-icon ic-btn-sm" data-repcall="' + d + '" data-rc-type="' + esc(ref.type || '') + '" data-rc-id="' + esc(ref.id || '') + '" data-rc-token="' + esc(ref.token || '') +
      '" data-rc-name="' + esc(ref.name || '') + '" data-rc-event="' + esc(ref.event || '') + '" title="חיוג מוקלט: הטלפון שלך מצלצל, ואז הלקוח" aria-label="חיוג מוקלט"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg><span class="dot" aria-hidden="true"></span></button>';
  }
  function bar(call) {
    var el = document.getElementById('repcall-bar');
    if (!call || call.ended_at) { if (el) el.remove(); if (call && call.end_he) toast((call.name ? call.name + ': ' : '') + call.end_he + (call.recorded ? ' · ההקלטה נשמרה' : '')); return; }
    if (!el) { el = document.createElement('div'); el.id = 'repcall-bar'; el.className = 'repcall-bar'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    var he = { ringing_rep: 'מצלצל אליך…', ringing_customer: 'מצלצל ל' + (call.name || 'לקוח') + '…', notice: 'מושמעת הודעת ההקלטה…', bridged: 'בשיחה מוקלטת עם ' + (call.name || call.to) }[call.state] || '';
    el.innerHTML = '<span>' + esc(he) + '</span><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm" data-repcall-end="' + esc(call.id) + '">סיום</button>';
  }
  function watch(id) {
    clearInterval(S.timer); var n = 0;
    S.timer = setInterval(function () {
      if (++n > 900) { clearInterval(S.timer); return; }
      api({ action: 'get', id: id }).then(function (j) { if (!j || !j.ok) return; S.live = j.call; bar(j.call); if (j.call.ended_at) { clearInterval(S.timer); S.live = null; } });
    }, 4000);
  }
  function norm(p) { var d = String(p || '').replace(/\D/g, ''); if (/^0\d{8,9}$/.test(d)) d = '972' + d.slice(1); return /^972\d{8,9}$/.test(d) ? d : ''; }
  /* the hook for pages: one target object in, the button HTML out */
  function button(t) { t = t || {}; return btn(t.phone, t); }
  /* the same flow without a button */
  function dialTarget(t) {
    t = t || {}; var d = norm(t.phone);
    if (!S.can || !d) return Promise.resolve(null);
    return ensureAck().then(function (okd) { return okd ? ask('הטלפון שלך יצלצל. אחרי שתעני, ' + (t.name || '0' + d.slice(3)) + ' יצלצל, והשיחה תוקלט.') : false; }).then(function (yes) {
      if (!yes) return null;
      return api({ action: 'dial', phone: d, ref: { type: t.type || '', id: t.id || '', token: t.token || '', name: t.name || '', event: t.event || '' } }).then(function (j) {
        if (j && j.ok && j.call) { S.live = j.call; bar(j.call); watch(j.call.id); } else toast((j && j.he) || 'החיוג לא יצא. לנסות שוב.');
        return j;
      });
    });
  }
  function dial(b) {
    var name = b.getAttribute('data-rc-name') || '', d = b.getAttribute('data-repcall');
    ensureAck().then(function (okd) { return okd ? ask('הטלפון שלך יצלצל. אחרי שתעני, ' + (name || '0' + d.slice(3)) + ' יצלצל, והשיחה תוקלט.') : false; }).then(function (yes) {
      if (!yes) return;
      b.disabled = true;
      api({ action: 'dial', phone: d, ref: { type: b.getAttribute('data-rc-type'), id: b.getAttribute('data-rc-id'), token: b.getAttribute('data-rc-token'), name: name, event: b.getAttribute('data-rc-event') } }).then(function (j) {
        b.disabled = false;
        if (!j) { toast('החיוג לא יצא. לנסות שוב.'); return; }
        /* a dial that went out shows in the bar at the bottom (with "סיום"); a toast there would sit on top of it */
        if (j.ok && j.call) { S.live = j.call; bar(j.call); watch(j.call.id); }
        else toast(j.he || 'החיוג לא יצא');
      });
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-repcall]');
    if (b) { e.preventDefault(); e.stopPropagation(); if (S.can && !b.disabled) dial(b); return; }
    var x = e.target.closest && e.target.closest('[data-repcall-end]');
    if (x) { x.disabled = true; api({ action: 'hangup', id: x.getAttribute('data-repcall-end') }).then(function (j) { if (j && j.ok) bar(j.call); }); }
  }, true);

  function init() {
    css();
    if (!key()) return Promise.resolve(null);
    return api({ action: 'status' }).then(function (j) {
      /* needs_ack: everything is in place except her one-time confirmation → the button shows, and the first press asks for it */
      S.status = j; S.needsAck = !!(j && j.ok && j.needs_ack === true); S.ackText = (j && j.ack_text) || '';
      S.can = !!(j && j.ok && (j.can_dial === true || S.needsAck));
      document.documentElement.classList.toggle('repcall-on', S.can);
      if (S.can && j.live) { S.live = j.live; bar(j.live); watch(j.live.id); }
      return j;
    });
  }
  var R = window.IshurRepCall = { init: init, button: button, btn: btn, dial: dialTarget, can: function () { return S.can; }, api: api, state: S, ready: null };
  R.ready = new Promise(function (res) { var go = function () { init().then(res); }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go(); });
})();
