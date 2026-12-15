/* 06/12/2026 Richard: an alert inside the open back-office page: a small pill that drops from the top centre of the screen
   (as if it comes out of the phone's notch) with a short soft sound. Three things only, everything else is in Slack:
   a task that was given to me · a new lead (a click opens the lead's card, next/leads.html#lead=m<id>) · a sale or an
   upgrade (a small celebration for everyone signed in; the amount comes from the server for the owner only).
   The server side is worker/staff-feed.js (POST /api/staff-feed {admin_key, cursor}). Loaded by next/assets/adminbar.js.
   Asks every 30 seconds, only while the tab is in front. The cursor lives in localStorage, so moving between pages loses
   nothing; with no cursor the first answer only says where the end is, so nothing old is shown.
   One pill at a time, 6 seconds each, the rest wait in a line. The sound plays only after the person touched the page,
   and each device can mute it: the "צליל התראות" row in the account menu (localStorage ishur_island_mute). */
(function () {
  'use strict';
  if (window.IshurIsland || /[?&]embed=1/.test(location.search)) return;
  var API = (window.ISHUR_CONFIG && window.ISHUR_CONFIG.endpoint) ? window.ISHUR_CONFIG.endpoint('status').replace(/\/api\/status$/, '') : 'https://go.ishur.io';
  var EVERY = 30000, SHOW_MS = 6000, SALE_MS = 15000,   /* 06/12 Richard: a closed client stays longer */ CUR = 'ishur_island_cur', MUTE = 'ishur_island_mute';
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k) || ''; if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} return ''; }
  function key() { return ls('ishur_calls_key'); }
  var still = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var ICON = {
    task: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.500h6M9 11.500l2 2 4-4"/></svg>',
    lead: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.500 4h3l1.500 4-2 1.500a11 11 0 0 0 5.500 5.500l1.500-2 4 1.500v3a2 2 0 0 1-2.200 2A16 16 0 0 1 4.500 6.200 2 2 0 0 1 6.500 4z"/></svg>',
    sale: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.500l2.500 5.300 5.800.700-4.300 4 1.100 5.700-5.100-2.800-5.100 2.800 1.100-5.700-4.300-4 5.800-.700z"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>',
    snd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.500 9.500v5h3.500l4.500 3.500v-12L8 9.500z"/><path class="isl-w" d="M16 9.200a4 4 0 0 1 0 5.600M18.500 6.800a7.500 7.500 0 0 1 0 10.400"/><path class="isl-o" d="M16.500 9.500l4 5M20.500 9.500l-4 5"/></svg>'
  };
  var CSS = '.isl-wrap{position:fixed;z-index:9100;top:0;left:0;right:0;display:flex;justify-content:center;padding:calc(8px + env(safe-area-inset-top, 0px)) 12px 0;box-sizing:border-box;pointer-events:none}' +
    '.isl{position:relative;pointer-events:auto;display:flex;align-items:center;box-sizing:border-box;min-height:48px;max-width:min(100%,440px);padding:0;background:#0F2E22;color:#F8F4EA;border:1px solid rgba(168,133,60,.55);border-radius:999px;box-shadow:0 10px 30px rgba(0,0,0,.28);font-family:Heebo,system-ui,sans-serif;direction:rtl;text-align:right;' +
    'opacity:0;transform:translateY(-140%) scale(.55,.7);transform-origin:50% 0;transition:transform .45s cubic-bezier(.22,1,.36,1),opacity .2s ease;touch-action:pan-x}' +
    '.isl.in{opacity:1;transform:none}.isl.out{opacity:0;transform:translateY(-140%) scale(.7,.8);transition:transform .28s ease-in,opacity .22s ease-in}' +
    'html[data-theme=dark] .isl{background:#0F4C35;border-color:rgba(199,174,122,.6)}' +
    '.isl-main{display:flex;align-items:center;gap:10px;min-width:0;min-height:48px;margin:0;padding:4px 8px 4px 2px;font:inherit;color:inherit;background:none;border:0;border-radius:999px;text-decoration:none;text-align:right;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '.isl-ic{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:50%;background:rgba(168,133,60,.22);color:#D9C08A}.isl-ic svg{width:18px;height:18px}' +
    '.isl-tx{display:flex;flex-direction:column;min-width:0;line-height:1.3}.isl-t{font-size:.86rem;font-weight:600;white-space:nowrap}.isl-b{font-size:.8rem;font-weight:400;color:rgba(248,244,234,.8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:min(64vw,300px)}' +
    '.isl-x{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:44px;height:44px;margin:0 0 0 2px;padding:0;color:rgba(248,244,234,.7);background:none;border:0;border-radius:50%;cursor:pointer;-webkit-tap-highlight-color:transparent}.isl-x svg{width:16px;height:16px}' +
    '.isl-x:hover{color:#F8F4EA;background:rgba(248,244,234,.08)}.isl-main:focus-visible,.isl-x:focus-visible{outline:2px solid #C7AE7A;outline-offset:-2px}' +
    '.isl.party{border-color:#A8853C;animation:isl-glow 1.4s ease-out .3s 2}.isl.party .isl-ic{background:#A8853C;color:#0F2E22}' +
    '@keyframes isl-glow{0%{box-shadow:0 10px 30px rgba(0,0,0,.28),0 0 0 0 rgba(168,133,60,.55)}100%{box-shadow:0 10px 30px rgba(0,0,0,.28),0 0 0 14px rgba(168,133,60,0)}}' +
    '.isl-c{position:absolute;top:50%;left:50%;width:6px;height:6px;margin:-3px;border-radius:2px;pointer-events:none;opacity:0;animation:isl-pop .95s cubic-bezier(.2,.7,.3,1) .35s 1 both}' +
    '@keyframes isl-pop{0%{opacity:1;transform:translate(0,0) rotate(0)}70%{opacity:1}100%{opacity:0;transform:translate(var(--dx),var(--dy)) rotate(var(--r))}}' +
    '.isl-mute .isl-o{display:none}.isl-mute.off .isl-w{display:none}.isl-mute.off .isl-o{display:inline}' +
    '@media (prefers-reduced-motion:reduce){.isl,.isl.out{transform:none;transition:opacity .2s ease}.isl.party{animation:none}.isl-c{display:none}}';
  function css() { if (document.getElementById('isl-css')) return; var s = document.createElement('style'); s.id = 'isl-css'; s.textContent = CSS; document.head.appendChild(s); }

  /* ── the sound: two soft notes (three for a sale); never before the person touched this page ── */
  var touched = false, ac = null;
  function touch() { touched = true; }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (n) { window.addEventListener(n, touch, { capture: true, passive: true }); });
  function muted() { return ls(MUTE) === '1'; }
  function beep(party) {
    if (muted() || !touched) return false;
    try {
      var A = window.AudioContext || window.webkitAudioContext; if (!A) return false;
      ac = ac || new A(); if (ac.state === 'suspended' && ac.resume) ac.resume();
      var t = ac.currentTime + .02, notes = party ? [784, 988, 1175] : [880, 1175];
      notes.forEach(function (f, i) {
        var o = ac.createOscillator(), g = ac.createGain(), s = t + i * .11;
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(.0001, s); g.gain.exponentialRampToValueAtTime(.05, s + .02); g.gain.exponentialRampToValueAtTime(.0001, s + .22);
        o.connect(g); g.connect(ac.destination); o.start(s); o.stop(s + .25);
      });
      window.__islBeeps = (window.__islBeeps || 0) + 1;
      return true;
    } catch (e) { return false; }
  }

  /* ── the pill ── */
  var wrap = null, cur = null, line = [], timer = null, leftMs = 0, since = 0, seen = {};
  function okUrl(u) { return /^\/next\/[a-z0-9-]+\.html(?:[?#][A-Za-z0-9=&_-]*)?$/.test(String(u || '')) ? String(u) : ''; }
  function arm(ms) { clearTimeout(timer); leftMs = ms; since = Date.now(); timer = setTimeout(function () { hide(); }, ms); }
  function hold() { if (!cur) return; clearTimeout(timer); leftMs = Math.min(2000, Math.max(1200, leftMs - (Date.now() - since))); }   /* a pointer or a finger on it keeps it; it leaves at most 2 seconds after they let go */
  function hide() {
    clearTimeout(timer); var el = cur; if (!el) return; cur = null;
    el.classList.remove('in'); el.classList.add('out');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); if (wrap && !cur && !line.length) { wrap.parentNode.removeChild(wrap); wrap = null; } next(); }, still ? 220 : 300);
  }
  function confetti(el) {
    if (still) return; var cols = ['#A8853C', '#D9C08A', '#2E9E6B', '#F8F4EA'];
    for (var i = 0; i < 14; i++) { var c = document.createElement('i'); c.className = 'isl-c'; c.setAttribute('aria-hidden', 'true');
      var a = Math.PI * (i / 13), d = 70 + (i % 3) * 26;
      c.style.background = cols[i % cols.length]; c.style.setProperty('--dx', Math.round(Math.cos(a) * d * 1.5) + 'px'); c.style.setProperty('--dy', Math.round(18 + Math.sin(a) * d * .8) + 'px'); c.style.setProperty('--r', (i % 2 ? 200 : -160) + 'deg');
      c.style.animationDelay = (.35 + (i % 4) * .04) + 's'; el.appendChild(c); }
    setTimeout(function () { [].forEach.call(el.querySelectorAll('.isl-c'), function (c) { c.parentNode.removeChild(c); }); }, 1700);
  }
  function next() {
    if (cur || !line.length) return;
    var e = line.shift(); css();
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'isl-wrap'; wrap.setAttribute('role', 'status'); wrap.setAttribute('aria-live', 'polite'); document.body.appendChild(wrap); }
    var party = e.kind === 'sale' || e.kind === 'upgrade', url = okUrl(e.url);
    var el = document.createElement('div'); el.className = 'isl' + (party ? ' party' : ''); el.setAttribute('data-kind', e.kind || '');
    var main = document.createElement(url ? 'a' : 'button'); main.className = 'isl-main'; if (url) main.href = url; else main.type = 'button';
    var ic = document.createElement('span'); ic.className = 'isl-ic'; ic.innerHTML = party ? ICON.sale : ICON[e.kind] || ICON.task;
    var tx = document.createElement('span'); tx.className = 'isl-tx';
    var t = document.createElement('span'); t.className = 'isl-t'; t.textContent = String(e.title || '').slice(0, 60); tx.appendChild(t);
    var body = String(e.body || '').slice(0, 120) + (e.amount ? ' · ₪' + String(e.amount).replace(/[^\d.,]/g, '') : '');
    if (body) { var b = document.createElement('span'); b.className = 'isl-b'; b.textContent = body; tx.appendChild(b); }
    main.appendChild(ic); main.appendChild(tx);
    var x = document.createElement('button'); x.type = 'button'; x.className = 'isl-x'; x.setAttribute('aria-label', 'סגירה'); x.title = 'סגירה'; x.innerHTML = ICON.x;
    el.appendChild(main); el.appendChild(x); wrap.appendChild(el); cur = el;
    var swiped = false, p0 = null;
    x.addEventListener('click', function (ev) { ev.stopPropagation(); hide(); });
    main.addEventListener('click', function (ev) {
      if (swiped) { ev.preventDefault(); return; }
      if (url) {   /* already on that page: the address changes, the page opens the card itself (no reload) */
        var a = document.createElement('a'); a.href = url;
        if (a.pathname === location.pathname && a.hash) { ev.preventDefault(); if (location.hash === a.hash) { try { window.dispatchEvent(new HashChangeEvent('hashchange')); } catch (e2) {} } else location.hash = a.hash; }
      }
      hide();
    });
    el.addEventListener('touchstart', function (ev) { var p = ev.touches[0]; p0 = { x: p.clientX, y: p.clientY }; swiped = false; hold(); }, { passive: true });
    el.addEventListener('touchmove', function (ev) { if (!p0) return; var p = ev.touches[0], dy = p.clientY - p0.y, dx = p.clientX - p0.x; if (dy < -18 || Math.abs(dx) > 56) { swiped = true; p0 = null; hide(); } }, { passive: true });
    el.addEventListener('touchend', function () { p0 = null; if (cur === el && !swiped) arm(leftMs); }, { passive: true });
    el.addEventListener('mouseenter', hold); el.addEventListener('mouseleave', function () { if (cur === el) arm(leftMs); });
    el.addEventListener('focusin', hold); el.addEventListener('focusout', function () { if (cur === el) arm(leftMs); });
    void el.offsetWidth; el.classList.add('in');
    if (party) confetti(el);
    beep(party); arm(party ? SALE_MS : SHOW_MS);
  }
  function show(e) { if (!e || !e.title) return; var id = String(e.id || e.n || ''); if (id) { if (seen[id]) return; seen[id] = 1; } logAdd(e); line.push(e); if (line.length > 5) line = line.slice(-5); next(); }
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && cur) hide(); });

  /* ── asking the server ── */
  var busy = false, last = 0;
  function poll() {
    if (busy || !key() || document.visibilityState !== 'visible') return Promise.resolve();
    busy = true; last = Date.now();
    var c = Number(ls(CUR)) || 0;
    return fetch(API + '/api/staff-feed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key(), cursor: c || undefined }) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.ok || !j.signed_in) return;
        if (Number(j.cursor) > c) ls(CUR, String(j.cursor));   /* only forward: a late copy of the feed never moves it back */
        if (c) (j.events || []).forEach(show);
      })['catch'](function () {}).then(function () { busy = false; });
  }
  setInterval(poll, EVERY);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && Date.now() - last > 10000) poll(); });
  setTimeout(poll, 1200);

  /* ── the mute row, in the account menu right after the alerts row (the slot of next/assets/adminbar.js) ── */
  var row = null;
  function paintRow() { if (!row) return; var on = !muted(); row.classList.toggle('off', !on); row.setAttribute('aria-pressed', String(on)); row.title = on ? 'צליל ההתראות פועל במכשיר הזה · לחיצה משתיקה' : 'צליל ההתראות מושתק במכשיר הזה · לחיצה מפעילה'; var l = row.querySelector('.isl-lbl'); if (l) l.textContent = on ? 'צליל התראות: פועל' : 'צליל התראות: מושתק'; }
  function place() { var sa = document.getElementById('saBtn'); if (row && sa && sa.parentNode === row.parentNode && sa.nextSibling !== row) sa.parentNode.insertBefore(row, sa.nextSibling); }
  function mount() {
    if (row) { place(); return !!document.getElementById('saBtn'); }
    var slot = document.querySelector('[data-acct-slot]'); if (!slot) return false;
    if (!key()) return true;
    css(); row = document.createElement('button'); row.type = 'button'; row.id = 'isMute'; row.className = 'ibar-arow isl-mute'; row.innerHTML = ICON.snd + '<span class="isl-lbl"></span>';
    row.addEventListener('click', function (ev) { ev.stopPropagation(); var on = muted(); ls(MUTE, on ? null : '1'); paintRow(); if (on) { touched = true; beep(false); } });
    slot.insertBefore(row, slot.firstChild); place(); paintRow(); return !!document.getElementById('saBtn');
  }
  var n = 0, iv = setInterval(function () { if (mount() || ++n > 40) clearInterval(iv); }, 250);

  /* ── 07/12 Richard: every alert kept in a bell in the top corner, next to the tasks icon; read, open, clear ── */
  var LOG = 'ishur_island_log', SEENT = 'ishur_island_seen_at', bell = null, panel = null;
  function logGet() { try { return JSON.parse(ls(LOG) || '[]') || []; } catch (e) { return []; } }
  function logSet(a) { ls(LOG, a.length ? JSON.stringify(a.slice(-60)) : null); paintBell(); }
  function logAdd(e) { var a = logGet(); a.push({ id: String(e.id || e.n || ''), kind: e.kind || '', title: String(e.title || '').slice(0, 80), body: String(e.body || '').slice(0, 160), url: e.url || '', at: Date.now() }); logSet(a); }
  function unread() { var t = Number(ls(SEENT)) || 0; return logGet().filter(function (x) { return x.at > t; }).length; }
  function hm(t) { var d = new Date(t); return d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', timeZone: 'Asia/Jerusalem' }) + ' ' + d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); }
  function bellCss() {
    if (document.getElementById('islBellCss')) return;
    var st = document.createElement('style'); st.id = 'islBellCss';
    st.textContent = '.isl-bell{position:relative}.isl-bell .isl-n{position:absolute;top:4px;left:4px;min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:#C0392B;color:#fff;font:700 10px/16px system-ui;text-align:center}' +
      /* 15/12 Richard: this list, the tasks panel (assets/teampanel.js .tp) and the account menu (next/assets/adminbar.js .ibar-amenu) are ONE family:
         the same card under the top bar (12px from the edge, 380px wide, radius 8px, 1px line, one shadow), the same 48px head, the same 44px rows (14px / 12px text),
         the same colours (the tasks panel's own, light and dark). A change to one of the three goes into all three. */
      '.isl-pan{--tp-bg:#FBFAF7;--tp-card:#fff;--tp-ink:#1B2620;--tp-ink3:#7F8C86;--tp-line:#E1E4DE;--tp-pine:#0F4C35;--tp-gold:#A8853C;--tp-chip:#F0EFE9;position:fixed;z-index:9050;top:calc(60px + env(safe-area-inset-top,0px));left:12px;width:min(380px,calc(100vw - 24px));max-height:70vh;box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;background:var(--tp-bg);color:var(--tp-ink);border:1px solid var(--tp-line);border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,.25);direction:rtl;font-family:Heebo,system-ui,sans-serif;font-size:13px;line-height:1.45}' +
      'html[data-theme=dark] .isl-pan{--tp-bg:#131714;--tp-card:#1A201C;--tp-ink:#E8EBE7;--tp-ink3:#8D968C;--tp-line:#2A322C;--tp-pine:#7BC9A4;--tp-gold:#C7AE7A;--tp-chip:#232A25}' +
      '.isl-pan header{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;box-sizing:border-box;height:48px;padding:0 12px;border-bottom:1px solid var(--tp-line)}' +
      '.isl-pan header span{font:700 15px/1.3 Heebo,system-ui,sans-serif}' +
      '.isl-pan header button{min-height:44px;min-width:44px;margin-inline-end:-8px;padding:0 8px;background:none;border:0;border-radius:8px;color:var(--tp-pine);font:600 13px Heebo,system-ui,sans-serif;cursor:pointer}.isl-pan header button:disabled{color:var(--tp-ink3);cursor:default}' +
      '.isl-pan ul{list-style:none;margin:0;padding:.45rem .6rem .6rem;overflow:auto}' +
      '.isl-pan li{display:flex;align-items:center;gap:10px;box-sizing:border-box;min-height:44px;margin:0 0 .3rem;padding-inline:10px 0;background:var(--tp-card);border:1px solid var(--tp-line);border-radius:8px}.isl-pan li:last-child{margin-bottom:0}.isl-pan li:hover{border-color:var(--tp-ink3)}' +
      '.isl-pan li a,.isl-pan li .isl-pt{flex:1;min-width:0;padding:6px 0;color:inherit;text-decoration:none}' +
      '.isl-pan b{display:block;font-size:14px;font-weight:600;line-height:1.3}.isl-pan small{display:block;font-size:12px;color:var(--tp-ink3)}' +
      '.isl-pan li button{flex:none;display:grid;place-items:center;width:44px;min-height:44px;padding:0;background:none;border:0;border-radius:8px;color:var(--tp-ink3);cursor:pointer}.isl-pan li button svg{width:16px;height:16px}.isl-pan li button:hover{color:var(--tp-ink)}' +
      '.isl-pan button:focus-visible,.isl-pan a:focus-visible{outline:2px solid var(--tp-gold);outline-offset:-2px}' +
      '.isl-pan .isl-e{margin:0;padding:24px 12px;text-align:center;color:var(--tp-ink3);font-size:13px}' +
      '.isl-ki{flex:none;width:32px;height:32px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;background:var(--tp-chip);color:var(--tp-pine)}.isl-ki svg{width:18px;height:18px}.isl-ki.win{background:rgba(196,160,82,.22);color:#8A6A1F}.isl-ki.lead{background:rgba(46,110,160,.14);color:#2E6EA0}' +
      'html[data-theme=dark] .isl-ki.win{color:#C7AE7A}html[data-theme=dark] .isl-ki.lead{color:#7FB2DA}';
    document.head.appendChild(st);
  }
  function paintBell() { if (!bell) return; var n = unread(), sp = bell.querySelector('.isl-n'); sp.textContent = n > 99 ? '99+' : String(n); sp.hidden = !n; bell.setAttribute('aria-label', 'התראות' + (n ? ' · ' + n + ' חדשות' : '')); if (panel) paintPanel(); }
  function paintPanel() {
    var a = logGet().slice().reverse(); panel.innerHTML = '';
    var h = document.createElement('header'), ht = document.createElement('span'); ht.textContent = 'התראות (' + a.length + ')'; h.appendChild(ht);
    var clr = document.createElement('button'); clr.type = 'button'; clr.textContent = 'ניקוי הכל'; clr.disabled = !a.length; clr.addEventListener('click', function (ev) { ev.stopPropagation(); logSet([]); }); h.appendChild(clr); panel.appendChild(h);
    if (!a.length) { var e0 = document.createElement('p'); e0.className = 'isl-e'; e0.textContent = 'אין התראות'; panel.appendChild(e0); return; }
    var ul = document.createElement('ul');
    a.forEach(function (x) {
      var li = document.createElement('li'), u = okUrl(x.url), m = document.createElement(u ? 'a' : 'div'); m.className = 'isl-pt'; if (u) m.href = u;
      /* 15/12 Richard: the name (who / what about) is the large line, what happened is the small one */
      var win = x.kind === 'sale' || x.kind === 'upgrade';
      var b = document.createElement('b'); b.textContent = (x.body || x.title) + (win ? ' 🎉' : ''); m.appendChild(b);
      if (x.body) { var bd = document.createElement('small'); bd.textContent = x.title; m.appendChild(bd); }
      var tm = document.createElement('small'); tm.textContent = hm(x.at); m.appendChild(tm);
      var del = document.createElement('button'); del.type = 'button'; del.setAttribute('aria-label', 'מחיקה'); del.title = 'מחיקה'; del.innerHTML = ICON.x; del.style.width = '44px';
      del.addEventListener('click', function (ev) { ev.stopPropagation(); logSet(logGet().filter(function (y) { return !(y.at === x.at && y.title === x.title); })); });
      /* 15/12 Richard: an icon per kind, so the list reads at a glance — lead, sale / upgrade (gold), task */
      var ki = document.createElement('span'); ki.className = 'isl-ki' + (win ? ' win' : x.kind === 'lead' ? ' lead' : ''); ki.setAttribute('aria-hidden', 'true'); ki.innerHTML = win ? ICON.sale : ICON[x.kind] || ICON.task;
      li.appendChild(ki); li.appendChild(m); li.appendChild(del); ul.appendChild(li);
    });
    panel.appendChild(ul);
  }
  function togglePanel() {
    if (panel) { panel.remove(); panel = null; return; }
    panel = document.createElement('div'); panel.className = 'isl-pan'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'התראות');
    panel.addEventListener('click', function (ev) { ev.stopPropagation(); });
    document.body.appendChild(panel); ls(SEENT, String(Date.now())); paintBell();
    try { document.dispatchEvent(new CustomEvent('ishur:pop', { detail: 'bell' })); } catch (e) {}   /* 15/12: one popup of the top bar at a time */
  }
  document.addEventListener('ishur:pop', function (ev) { if (ev.detail !== 'bell' && panel) { panel.remove(); panel = null; } });
  document.addEventListener('pointerdown', function (ev) { if (panel && !panel.contains(ev.target) && !(bell && bell.contains(ev.target))) { panel.remove(); panel = null; } }, true);   /* 07/12: any click outside closes it */
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && panel) { panel.remove(); panel = null; } });
  window.addEventListener('storage', function (ev) { if (ev.key === LOG || ev.key === SEENT) paintBell(); });
  function mountBell() {
    if (!key()) return;
    var c = document.querySelector('.ibar-corner'); if (!c) return;
    if (bell && bell.parentNode === c) return;
    bellCss();
    if (!bell) {
      bell = document.createElement('button'); bell.type = 'button'; bell.className = 'ibar-ico isl-bell'; bell.title = 'התראות';
      bell.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg><span class="isl-n" hidden></span>';
      bell.addEventListener('click', function (ev) { ev.stopPropagation(); togglePanel(); });
    }
    var ph = c.querySelector('.isl-bell-ph'); if (ph) c.replaceChild(bell, ph); else c.appendChild(bell); paintBell();
  }
  document.addEventListener('ishur:bar', mountBell);
  /* 07/12 Richard: the bell blinked on every page change (it waited up to 250ms for the bar). Mount the moment .ibar-corner exists. */
  mountBell();
  var bmo = new MutationObserver(function () { mountBell(); if (bell && bell.parentNode) { bmo.disconnect(); clearInterval(biv); } });
  bmo.observe(document.documentElement, { childList: true, subtree: true });
  var bn = 0, biv = setInterval(function () { mountBell(); if (bell && bell.parentNode || ++bn > 40) { clearInterval(biv); bmo.disconnect(); } }, 250);

  window.IshurIsland = { show: show, poll: poll, muted: muted };
})();
