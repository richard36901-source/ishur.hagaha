/* ============================================================================
   ishur.io · assets/board-modules.js · the client board, 28/11/2026 (Richard)
   ----------------------------------------------------------------------------
   Loaded by dashboard.html after its own script. Four things:

   1. MODULE SECTIONS — one section per follow-up question that is ON for the
      event (shuttle / food / the client's own; the older bus question is the
      shuttle module of its event). Counts, who answered what, set / clear by
      hand, add a guest only there, export, print. Off = no section.
      The same controls are offered in a guest's ⋯ menu and edit sheet
      (IshurMods.controlsHtml). Worker: POST /api/guest-answer, /api/guest-add.
   2. "מה נשלח לאורחים" (#journeyCard) — the whole guest journey as steps: a
      switch where the client may choose, a lock and one line of why where not.
      Turning a question on opens its details right under the switch.
   3. The advanced settings that stayed in "קישורים והגדרות" (parents, Shir's
      hours) and the guest-name choice under the invitation wording — each
      setting has ONE control on the board.
   4. "איך זה עובד" — a "?" beside every option plays a WhatsApp-style chat of
      what a guest will see. Every text and button in it comes from the Worker
      (/api/event-settings → journey, /api/preview-messages → replies and
      messages), never from a copy kept here.

   Statuses are never written here: a guest's status label comes from the page
   (B.status), which goes through assets/terms.js.
   ========================================================================== */
(function () {
  'use strict';
  var B = window.__ishurBoard, CFG = window.ISHUR_CONFIG;
  if (!B || !CFG) return;
  var $ = function (id) { return document.getElementById(id); };
  var tok = B.token, live = /^[0-9a-f-]{36}$/.test(tok || '') && !B.demo;
  var IC = function (n) { return window.IshurIcons ? IshurIcons.svg(n) : ''; };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function api(name) { return String(CFG.endpoint('status') || '').replace(/\/api\/status$/, '/api/' + name); }
  function call(name, body) {
    return fetch(api(name), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { j = j || {}; j._s = r.status; return j; }, function () { return { _s: r.status }; }); });
  }
  function toast(t) { if (window.IshurUX && IshurUX.toast) IshurUX.toast(t); }

  var css = '' +
    '.mod-q{margin:0 0 .6rem;font-size:.86rem;color:var(--ink2)}' +
    '.mod-counts{display:flex;flex-wrap:wrap;gap:.4rem;margin:0 0 .7rem}' +
    '.mod-chip{display:inline-flex;gap:.3rem;align-items:baseline;border:1px solid var(--bdr);border-radius:8px;padding:.3rem .6rem;font-size:.82rem;background:var(--bg2)}' +
    '.mod-chip b{font-size:.95rem}' +
    '.mod-tools{display:flex;gap:.4rem;flex-wrap:wrap;margin:0 0 .6rem}' +
    '.mod-row{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(7rem,auto);gap:.5rem;align-items:center;padding:.45rem 0;border-top:1px solid var(--bdr);font-size:.88rem}' +
    '.mod-row .n{min-width:0;overflow:hidden;text-overflow:ellipsis}.mod-row .p{display:block;font-size:.74rem;color:var(--ink3);direction:ltr;text-align:start}' +
    '.mod-row .s{font-size:.78rem;color:var(--ink3);white-space:nowrap}' +
    '.mod-sel,.mod-txt{font:inherit;font-size:.86rem;min-height:36px;padding:.3rem .5rem;border:1.5px solid var(--bdr);border-radius:8px;background:var(--card);color:var(--ink);max-width:100%;min-width:0}' +
    '.mod-empty{font-size:.84rem;color:var(--ink3);padding:.4rem 0}' +
    '.mod-box{margin-top:.8rem;padding:.7rem;border:1.5px dashed var(--bdr);border-radius:8px}' +
    '.mod-box>b{display:block;font-size:.86rem;margin-bottom:.45rem}' +
    '.mod-box input[type=search],.mod-box .gadd input{border-radius:8px}' +
    '.mod-find{width:100%;font:inherit;font-size:.88rem;padding:.5rem .6rem;border:1.5px solid var(--bdr);border-radius:8px;background:var(--card);color:var(--ink)}' +
    '.mod-addrow{display:flex;gap:.45rem;align-items:center;flex-wrap:wrap;margin-top:.45rem}' +
    '.mod-msg{font-size:.8rem;color:var(--ink2);min-height:1.1em;margin:.4rem 0 0}' +
    '.mod-ctls{display:flex;flex-direction:column;gap:.35rem;margin:.2rem 0 .7rem;padding-top:.5rem;border-top:1px solid var(--bdr)}' +
    '.mod-ctl{display:flex;align-items:center;justify-content:space-between;gap:.5rem;font-size:.82rem}' +
    '.mod-ctl>span{display:inline-flex;gap:.3rem;align-items:center;min-width:0}' +
    '.gmenu .mod-ctls{margin:.2rem 0 0;padding:.45rem .35rem .2rem}.gmenu .mod-sel,.gmenu .mod-txt{max-width:9.5rem}' +
    /* the journey */
    '.jr-step{border-top:1px solid var(--bdr);padding:.65rem 0}.jr-step:first-child{border-top:0;padding-top:0}' +
    '.jr-top{display:grid;grid-template-columns:1.6rem minmax(0,1fr) auto auto;gap:.5rem;align-items:center}' +
    '.jr-n{width:1.5rem;height:1.5rem;border-radius:8px;background:var(--green4);color:var(--green2);font-size:.74rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center}' +
    '.jr-main b{display:block;font-size:.9rem;font-weight:600}.jr-when{display:block;font-size:.76rem;color:var(--ink3);line-height:1.45}' +
    '.jr-lock{display:inline-flex;gap:.25rem;align-items:center;font-size:.74rem;color:var(--ink3);border:1px solid var(--bdr);border-radius:8px;padding:.2rem .5rem;white-space:nowrap}' +
    '.jr-help{width:28px;height:28px;border-radius:8px;border:1px solid var(--bdr);background:var(--card);color:var(--ink2);font:inherit;font-weight:700;font-size:.85rem;cursor:pointer;flex:none}' +
    '.jr-help:hover,.jr-help:focus-visible{border-color:var(--green2);color:var(--green2)}' +
    '.jr-detail{margin:.55rem 0 0;padding:.65rem .7rem;border:1px solid var(--bdr);border-radius:8px;background:var(--bg2);margin-inline-start:2.1rem}' +
    '.jr-detail[hidden]{display:none}.jr-detail label{display:block;font-size:.78rem;color:var(--ink2);margin:0 0 .25rem}' +
    '.jr-in{width:100%;font:inherit;font-size:.9rem;padding:.5rem .65rem;border:1.5px solid var(--bdr);border-radius:8px;background:var(--card);color:var(--ink);min-width:0;margin-bottom:.45rem}' +
    '.jr-when a,.jr-note a,.mod-sec .jr-note a,#giftBox p a{color:var(--green2);text-decoration:underline;font:inherit;display:inline;padding:0;margin:0;min-height:0;background:none;border:0;line-height:inherit;position:static}' +
    '.jr-note{font-size:.76rem;color:var(--ink3);line-height:1.5;margin:.2rem 0 .4rem}' +
    '.jr-opt{display:flex;gap:.35rem;align-items:center;margin-bottom:.3rem}.jr-opt span{flex:1;min-width:0;font-size:.88rem;border:1px solid var(--bdr);border-radius:8px;padding:.35rem .55rem;background:var(--card)}' +
    '.jr-mini{width:32px;height:32px;border-radius:8px;border:1px solid var(--bdr);background:var(--card);color:var(--ink2);font:inherit;cursor:pointer;flex:none}.jr-mini:disabled{opacity:.35;cursor:default}' +
    '.jr-addrow{display:flex;gap:.4rem;margin:.4rem 0}.jr-addrow .jr-in{margin:0}' +
    '.jr-chips{display:flex;gap:.3rem;flex-wrap:wrap;margin:.1rem 0 .3rem}.jr-chips button{font:inherit;font-size:.78rem;border:1px dashed var(--bdr);border-radius:8px;background:none;color:var(--ink2);padding:.25rem .55rem;cursor:pointer}' +
    '.jr-pv{margin-top:.5rem}.jr-pv>small{display:block;font-size:.72rem;color:var(--ink3);margin-bottom:.25rem}' +
    '.jr-foot{display:flex;gap:.6rem;align-items:center;justify-content:flex-end;flex-wrap:wrap;margin-top:.8rem;padding-top:.7rem;border-top:1px solid var(--bdr)}' +
    '.jr-foot .jr-note{flex:1 1 16rem;margin:0}' +
    '@media (max-width:480px){.jr-top{gap:.4rem}.jr-top .jr-lock{white-space:normal;max-width:6.5rem;font-size:.7rem}.jr-detail{margin-inline-start:0}.mod-row{grid-template-columns:minmax(0,1fr) auto}.mod-row .c{grid-column:1/-1}}' +
    /* the chat */
    '.wa-bg{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:95;display:flex;align-items:center;justify-content:center;padding:1rem}' +
    '.wa-pop{background:var(--card);color:var(--ink);border-radius:8px;width:100%;max-width:400px;max-height:88vh;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--bdr)}' +
    '.wa-hd{display:flex;align-items:center;justify-content:space-between;gap:.5rem;padding:.7rem .9rem;border-bottom:1px solid var(--bdr)}.wa-hd h3{margin:0;font-size:1rem}' +
    '.wa-chat{flex:1;overflow:auto;background:#ECE5DD;padding:.7rem;display:flex;flex-direction:column;gap:.4rem;min-height:14rem;direction:rtl}' +
    '.wa-b{max-width:86%;padding:.45rem .6rem;border-radius:8px;font-size:.86rem;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;color:#111B21;box-shadow:0 1px 1px rgba(0,0,0,.12)}' +
    '.wa-b.in{background:#fff;align-self:flex-start}.wa-b.out{background:#D9FDD3;align-self:flex-end}' +
    '.wa-btns{display:flex;flex-direction:column;gap:.25rem;margin-top:.4rem}.wa-btns span{display:block;text-align:center;border-top:1px solid rgba(0,0,0,.1);padding:.35rem .2rem 0;color:#027EB5;font-weight:600;font-size:.84rem;border-radius:4px}' +
    '.wa-btns span.tap{background:rgba(2,126,181,.16);outline:2px solid rgba(2,126,181,.5)}' +
    '.wa-ft{display:block;font-size:.68rem;color:#667781;margin-top:.3rem}.wa-cap{align-self:center;font-size:.72rem;background:rgba(255,255,255,.75);color:#54656F;border-radius:8px;padding:.15rem .55rem}' +
    '.wa-dots{align-self:flex-start;background:#fff;border-radius:8px;padding:.5rem .7rem;display:inline-flex;gap:4px}.wa-dots i{width:6px;height:6px;border-radius:50%;background:#8696A0;animation:waDot 1s infinite}.wa-dots i:nth-child(2){animation-delay:.15s}.wa-dots i:nth-child(3){animation-delay:.3s}' +
    '@keyframes waDot{0%,60%,100%{opacity:.3}30%{opacity:1}}' +
    'html[data-theme=dark] .wa-chat{background:#0B141A}html[data-theme=dark] .wa-b{color:#E9EDEF}html[data-theme=dark] .wa-b.in,html[data-theme=dark] .wa-dots{background:#202C33}html[data-theme=dark] .wa-b.out{background:#005C4B}' +
    'html[data-theme=dark] .wa-btns span{color:#53BDEB;border-top-color:rgba(255,255,255,.12)}html[data-theme=dark] .wa-ft{color:#8696A0}html[data-theme=dark] .wa-cap{background:rgba(32,44,51,.9);color:#AEBAC1}' +
    '.wa-foot{padding:.6rem .9rem;border-top:1px solid var(--bdr);display:flex;flex-direction:column;gap:.5rem}.wa-shir{font-size:.8rem;color:var(--ink2);margin:0;line-height:1.5}' +
    '.wa-acts{display:flex;gap:.5rem}.wa-acts button{flex:1}' +
    '@media (max-width:600px){.wa-bg{align-items:flex-end;padding:0}.wa-pop{max-width:none;border-radius:8px 8px 0 0;max-height:92vh;border-bottom:0}}' +
    '@media (prefers-reduced-motion:reduce){.wa-dots i{animation:none}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ═══ 1. module sections ═══════════════════════════════════════════════════ */
  var MOD_ID = { shuttle: 'modShuttle', food: 'modFood', custom: 'modCustom' };
  var MOD_IC = { shuttle: 'bus', food: 'utensils', custom: 'help' };
  var ui = {};      /* per module: what the client typed in "find" and "add", kept across re-renders */
  var patch = {};   /* answers saved from this page in the last minutes: the status read lists KV, which lags its own writes */
  function D() { return B.data() || {}; }
  function steps() { var f = D().followups; return (f && f.steps) || []; }
  function stepOf(k) { return steps().filter(function (s) { return s.key === k; })[0] || null; }
  function answers() { var d = D(); if (!d.followups) return {}; if (!d.followups.answers) d.followups.answers = {}; return d.followups.answers; }
  function applyPatch() {
    var a = answers(), now = Date.now();
    Object.keys(patch).forEach(function (gid) {
      Object.keys(patch[gid]).forEach(function (k) {
        if (now - patch[gid][k].at > 180000) { delete patch[gid][k]; return; }
        if (!a[gid]) a[gid] = {};
        a[gid][k] = patch[gid][k].v;
      });
    });
  }
  function notePatch(gid, k, v) { if (!patch[gid]) patch[gid] = {}; patch[gid][k] = { v: v, at: Date.now() }; applyPatch(); }
  function ansOf(g, k) { var a = answers()[g.id]; return (a && a[k]) || ''; }
  function title(s) { return s.key === 'custom' ? 'שאלה נוספת' : (s.label || 'הסעה'); }   /* for the own-buttons section: its label */
  function seats(g) { return Number(g.seats) || 1; }
  function guests() { return (D().guests || []).filter(function (g) { return g.id; }); }
  function locked() { return !live || B.over(); }
  function counts(s) {
    var by = {}, n = 0;
    guests().forEach(function (g) { var v = ansOf(g, s.key); if (!v) return; n++; if (!by[v]) by[v] = { n: 0, seats: 0 }; by[v].n++; by[v].seats += seats(g); });
    return { by: by, n: n };
  }
  /* the short line on a folded header */
  function summary(id) {
    var k = Object.keys(MOD_ID).filter(function (x) { return MOD_ID[x] === id; })[0]; var s = k && stepOf(k);
    if (id === 'journeyCard') { var n = steps().length; return n ? n + ' תוספות פעילות' : ''; }   /* 29/11 Richard: the section is "התאמה אישית" — where the client turns things on; the send schedule is its own section, as it always was */
    if (id === 'modChoices') return chOn() ? chRows().length + ' בחרו' : '';
    if (!s) return '';
    var c = counts(s);
    if (s.key === 'shuttle') { var y = c.by['כן'] || { n: 0, seats: 0 }; return y.seats + ' מקומות'; }
    return c.n + ' ענו';
  }
  /* one control for one guest and one module: a select of the offered answers, or free text for an open question */
  function ctl(g, s) {
    var cur = ansOf(g, s.key), dis = locked() ? ' disabled' : '', opts = s.options || [];
    var at = ' data-ma="' + esc(s.key) + '" data-gid="' + esc(g.id) + '" data-cur="' + esc(cur) + '" aria-label="' + esc(title(s)) + '"';
    if (!opts.length) return '<input class="mod-txt"' + at + dis + ' value="' + esc(cur) + '" maxlength="300" placeholder="תשובה">';
    var list = opts.slice(); if (cur && list.indexOf(cur) < 0) list.push(cur);
    return '<select class="mod-sel"' + at + dis + '><option value="">—</option>' + list.map(function (o) { return '<option data-noi18n value="' + esc(o) + '"' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>';
  }
  function controlsHtml(gid) {
    var g = guests().filter(function (x) { return x.id === gid; })[0]; var ss = steps();
    if (!g || !ss.length) return '';
    return '<div class="mod-ctls">' + ss.map(function (s) { return '<label class="mod-ctl"><span>' + IC(MOD_IC[s.key]) + '<span>' + esc(title(s)) + '</span></span>' + ctl(g, s) + '</label>'; }).join('') + '</div>';
  }
  function rowHtml(g, s) {
    return '<div class="mod-row" data-gid="' + esc(g.id) + '"><span class="n" data-noi18n>' + (g.name ? esc(g.name) : '—') + '<span class="p">' + esc(g.phone || '') + '</span></span>' +
      '<span class="s"><span>' + seats(g) + '</span> <span>מקומות</span></span><span class="c">' + ctl(g, s) + '</span></div>';
  }
  function findHtml(s) {
    var q = String((ui[s.key] || {}).q || '').trim().toLowerCase(); if (!q) return '';
    var dg = q.replace(/\D/g, '');
    var hit = guests().filter(function (g) { return !ansOf(g, s.key) && ((g.name || '').toLowerCase().indexOf(q) > -1 || (dg && String(g.phone || '').replace(/\D/g, '').indexOf(dg) > -1)); }).slice(0, 8);
    return hit.length ? hit.map(function (g) { return rowHtml(g, s); }).join('') : '<div class="mod-empty">לא נמצא אורח בלי תשובה שמתאים לחיפוש.</div>';
  }
  function bodyHtml(s) {
    var c = counts(s), u = ui[s.key] || (ui[s.key] = { q: '', name: '', phone: '', party: '1', ans: '' });
    var chips = Object.keys(c.by).map(function (v) { return '<span class="mod-chip"><span data-noi18n>' + esc(v) + '</span><b>' + c.by[v].n + '</b><span>רשומות</span>' + (s.key === 'shuttle' ? '<span>·</span><b>' + c.by[v].seats + '</b><span>מקומות</span>' : '') + '</span>'; }).join('');
    var list = guests().filter(function (g) { return ansOf(g, s.key); });
    var opts = s.options || [];
    var addAns = opts.length
      ? '<select class="mod-sel" data-madd-ans aria-label="' + esc(title(s)) + '">' + opts.map(function (o) { return '<option data-noi18n value="' + esc(o) + '"' + (o === u.ans ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>'
      : '<input class="mod-txt" data-madd-ans maxlength="300" placeholder="תשובה" value="' + esc(u.ans) + '">';
    return (s.q ? '<p class="mod-q" data-noi18n>' + esc(s.q) + '</p>' : '') +
      '<div class="mod-counts">' + (chips || '<span class="mod-empty">עוד אין תשובות. השאלה נשלחת למי שמאשר הגעה.</span>') + '</div>' +
      (list.length ? '<div class="mod-tools"><button type="button" class="btn" data-mx="csv">' + IC('download') + 'ייצוא לאקסל</button><button type="button" class="btn" data-mx="print">' + IC('printer') + 'הדפסה</button></div>' : '') +
      '<div class="mod-list">' + list.map(function (g) { return rowHtml(g, s); }).join('') + '</div>' +
      (locked() ? '' :
        '<div class="mod-box"><b>סימון ידני לאורח מהרשימה</b><input type="search" class="mod-find" data-mfind placeholder="חיפוש אורח לפי שם או טלפון" value="' + esc(u.q) + '"><div data-mres>' + findHtml(s) + '</div></div>' +
        '<div class="mod-box"><b>הוספת מוזמן רק לכאן</b>' +
        '<div class="mod-addrow" style="margin:0 0 .45rem"><span style="font-size:.82rem">' + esc(title(s)) + '</span>' + addAns + '</div>' +
        '<div class="gadd"><input data-madd-name placeholder="שם" autocomplete="off" value="' + esc(u.name) + '"><input data-madd-phone placeholder="טלפון" inputmode="tel" autocomplete="off" value="' + esc(u.phone) + '"><span class="ic-step"><button type="button" data-step="-1" aria-label="פחות">−</button><input data-madd-party type="number" min="1" max="20" aria-label="כמות" inputmode="numeric" value="' + esc(u.party) + '"><button type="button" data-step="1" aria-label="עוד">+</button></span><button type="button" class="buy" data-madd>הוספה</button></div>' +
        '<p class="jr-note" style="margin-top:.4rem">נוסף לרשימת המוזמנים הרגילה, מתוך המקומות שבחבילה, ומקבל הזמנה כמו כל מוזמן שמוסיפים.</p>' +
        '<p class="mod-msg" data-madd-msg></p></div>');
  }
  function render() {
    var main = $('main'), anchor = $('modAnchor'); if (!main || !anchor) return;
    applyPatch();
    var on = {};
    steps().forEach(function (s) {
      var id = MOD_ID[s.key]; if (!id) return; on[id] = 1;
      var sec = $(id);
      if (!sec) {
        sec = document.createElement('section'); sec.className = 'card mod-sec'; sec.id = id; sec.setAttribute('data-mod', s.key);
        if (document.documentElement.classList.contains('in-app')) sec.setAttribute('data-v', 'guests');
        sec.innerHTML = '<div class="card-h">' + IC(MOD_IC[s.key]) + '<span data-mtitle></span></div><div class="card-b"></div>';
        main.insertBefore(sec, anchor);
      }
      var tt = sec.querySelector('[data-mtitle]'); if (tt && tt.textContent !== title(s)) tt.textContent = title(s);
      if (tt) { if (s.legacy) tt.setAttribute('data-noi18n', ''); else tt.removeAttribute('data-noi18n'); }   /* the older question's title is the event's own text */
      sec.setAttribute('data-title', title(s));
      sec.querySelector('.card-b').innerHTML = bodyHtml(s);
    });
    Object.keys(MOD_ID).forEach(function (k) { var el = $(MOD_ID[k]); if (el && !on[MOD_ID[k]]) el.remove(); });
    renderChoices(main, anchor);
  }
  /* 28/11 (Richard, evening): the client's own answer buttons (assets/custom-buttons.js) get the same kind of section as
     the shuttle — a tile per button, who chose what, set by hand, export — instead of plain lines above the list. */
  function CHX() { return window.IshurChoices || null; }
  function chOn() { return !!(CHX() && CHX().on(D())); }
  function chRows() { var d = D(), C = CHX(); return guests().filter(function (g) { return C.of(d, g); }); }
  function chCtl(g) {
    var d = D(), C = CHX(), cur = C.of(d, g), want = { confirmed: 'yes', declined: 'no', undecided: 'maybe' }[g.status];
    var cs = C.choices(d).filter(function (x) { return x.mean === want; });
    return '<select class="mod-sel" data-mc data-gid="' + esc(g.id) + '" data-cur="' + esc(cur) + '" aria-label="בחירה בכפתורים"' + (locked() ? ' disabled' : '') + '><option value="">בלי בחירה</option>' +
      cs.map(function (x) { return '<option data-noi18n value="' + esc(x.id) + '"' + (x.id === cur ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') + '</select>';
  }
  function chBody() {
    var d = D(), C = CHX(), c = C.counts(d), list = chRows();
    var tile = function (lab, x, people, raw) { return '<span class="mod-chip"' + (raw ? ' data-none' : '') + '><span' + (raw ? '' : ' data-noi18n') + '>' + esc(lab) + '</span><b>' + x.n + '</b><span>רשומות</span>' + (people ? '<span>·</span><b>' + x.seats + '</b><span>אנשים</span>' : '') + '</span>'; };
    var tiles = C.choices(d).map(function (x) { return tile(x.label, c[x.id], x.mean === 'yes'); });
    if (c.none.n && !C.hideNone(d)) tiles.push(tile('אישר/ה, בלי בחירה', c.none, true, true));
    return '<div class="mod-counts">' + tiles.join('') + '</div>' +
      (list.length ? '<div class="mod-tools"><button type="button" class="btn" data-mx="csv">' + IC('download') + 'ייצוא לאקסל</button><button type="button" class="btn" data-mx="print">' + IC('printer') + 'הדפסה</button></div>' : '') +
      '<div class="mod-list">' + list.map(function (g) { return '<div class="mod-row" data-gid="' + esc(g.id) + '"><span class="n" data-noi18n>' + (g.name ? esc(g.name) : '—') + '<span class="p">' + esc(g.phone || '') + '</span></span><span class="s"><span>' + seats(g) + '</span> <span>אנשים</span></span><span class="c">' + chCtl(g) + '</span></div>'; }).join('') + '</div>';
  }
  function renderChoices(main, anchor) {
    var sec = $('modChoices');
    if (!chOn()) { if (sec) sec.remove(); return; }
    if (!sec) {
      sec = document.createElement('section'); sec.className = 'card mod-sec'; sec.id = 'modChoices'; sec.setAttribute('data-mod', 'choices');
      if (document.documentElement.classList.contains('in-app')) sec.setAttribute('data-v', 'guests');
      sec.innerHTML = '<div class="card-h">' + IC('pin') + '<span>בחירה בכפתורים</span></div><div class="card-b"></div>';
      main.insertBefore(sec, anchor);
    }
    sec.setAttribute('data-title', 'בחירה בכפתורים');
    sec.querySelector('.card-b').innerHTML = chBody();
  }
  function chSave(el) {
    var gid = el.getAttribute('data-gid'), v = el.value || '', was = el.getAttribute('data-cur') || ''; if (v === was) return;
    el.disabled = true;
    call('guest-choice', { token: tok, guest_id: gid, choice: v }).then(function (j) {
      el.disabled = false;
      if (!j || !j.ok) { el.value = was; if (window.IshurMenu) { try { IshurMenu.refresh(el); } catch (e) {} } toast('לא נשמר, נסו שוב'); return; }
      var d = D(); d.parts.answers = d.parts.answers || {}; if (v) d.parts.answers[gid] = v; else delete d.parts.answers[gid];
      toast('נשמר ✓'); setTimeout(B.render, 0);
    }, function () { el.disabled = false; el.value = was; toast('לא נשמר, נסו שוב'); });
  }
  function chExport() { var d = D(), C = CHX(); return chRows().map(function (g) { return [g.name || '', g.phone || '', seats(g), C.label(d, C.of(d, g)), B.status(g)]; }); }
  function saveAnswer(el) {
    var gid = el.getAttribute('data-gid'), key = el.getAttribute('data-ma'), val = String(el.value || '').trim(), was = el.getAttribute('data-cur') || '';
    if (val === was) return;
    el.disabled = true;
    call('guest-answer', { token: tok, guest_id: gid, key: key, value: val }).then(function (j) {
      el.disabled = false;
      if (!j || !j.ok) { el.value = was; if (window.IshurMenu) { try { IshurMenu.refresh(el); } catch (e) {} } toast(j && j.error === 'module-off' ? 'השאלה הזאת כבויה באירוע' : 'לא נשמר, נסו שוב'); return; }
      notePatch(gid, key, j.value || '');
      el.setAttribute('data-cur', j.value || '');
      toast(j.value ? 'נשמר ✓' : 'התשובה נוקתה');
      setTimeout(B.render, 0);   /* outside this chain: a drawing error must never read as "not saved" */
    }, function () { el.disabled = false; el.value = was; toast('לא נשמר, נסו שוב'); });
  }
  function addGuest(sec, s) {
    var u = ui[s.key], msg = sec.querySelector('[data-madd-msg]'), btn = sec.querySelector('[data-madd]');
    var name = String(u.name || '').trim(), phone = String(u.phone || '').trim(), party = Math.max(1, Math.min(20, parseInt(u.party, 10) || 1));
    var ansEl = sec.querySelector('[data-madd-ans]'), ans = String(ansEl ? ansEl.value : '').trim();
    if (!name) { msg.textContent = 'חסר שם'; return; }
    if (phone.replace(/\D/g, '').length < 9) { msg.textContent = 'הטלפון לא נראה תקין'; return; }
    if (!ans) { msg.textContent = 'בחרו תשובה'; return; }
    btn.disabled = true; msg.textContent = 'מוסיף…';
    /* the same two pools as adding a guest today: seats the package still covers first, then the free extras */
    call('guest-add', { token: tok, query: true }).then(function (q) {
      var mode = q && q.tier && q.tier.left > 0 ? 'tier' : 'free';
      return call('guest-add', { token: tok, mode: mode, name: name, phone: phone, party: party, answer: { key: s.key, value: ans } });
    }).then(function (j) {
      btn.disabled = false;
      if (!j || !j.ok) {
        msg.textContent = j && j.error === 'duplicate' ? 'המספר הזה כבר ברשימה' : j && (j.error === 'limit' || j.error === 'tier-full') ? 'אין עוד מקום בחבילה. אפשר להרחיב בשדרוגים ותוספות.' : j && j.error === 'bad-phone' ? 'הטלפון לא תקין' : 'לא הצלחנו להוסיף, נסו שוב';
        return;
      }
      var d = D(); if (!d.guests) d.guests = [];
      if (j.guest_id && !d.guests.some(function (g) { return g.id === j.guest_id; })) d.guests.push({ id: j.guest_id, name: name, phone: phone.replace(/\D/g, '').replace(/^0/, '972'), seats: party, status: 'pending' });
      if (j.guest_id) notePatch(j.guest_id, s.key, ans);
      ui[s.key] = { q: u.q, name: '', phone: '', party: '1', ans: ans };
      B.render();
      var m2 = $(MOD_ID[s.key]) && $(MOD_ID[s.key]).querySelector('[data-madd-msg]'); if (m2) m2.textContent = j.sent ? 'נוסף וההזמנה נשלחה ✓' : 'נוסף ✓ ההזמנה תישלח עם כולם';
    }).catch(function () { btn.disabled = false; msg.textContent = 'לא הצלחנו להוסיף, נסו שוב'; });
  }
  function exportRows(s) { if (s.key === 'choices') return chExport(); return guests().filter(function (g) { return ansOf(g, s.key); }).map(function (g) { return [g.name || '', g.phone || '', seats(g), ansOf(g, s.key), B.status(g)]; }); }
  var HEAD = ['שם', 'טלפון', 'כמות', 'תשובה', 'סטטוס'];
  function exportCsv(s) {
    var cell = function (v) { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var csv = '﻿' + [HEAD].concat(exportRows(s)).map(function (r) { return r.map(cell).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = title(s) + '.csv'; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function printList(s) {
    var f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;inset-inline-start:-9999px';
    document.body.appendChild(f);
    var doc = f.contentWindow.document;
    doc.open(); doc.write('<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>' + esc(title(s)) + '</title><style>body{font-family:Heebo,Arial,sans-serif;padding:16px;color:#111}h1{font-size:18px;margin:0 0 4px}p{margin:0 0 12px;color:#555;font-size:13px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:right}th{background:#f3f3f0}</style></head><body><h1>' + esc(title(s)) + '</h1><p>' + esc(s.q || '') + '</p><table><thead><tr>' +
      HEAD.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + exportRows(s).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></body></html>'); doc.close();
    setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {} setTimeout(function () { f.remove(); }, 60000); }, 150);
  }
  document.addEventListener('change', function (e) {
    var el = e.target; if (!el || !el.getAttribute) return;
    if (el.hasAttribute('data-ma')) { if (!locked()) saveAnswer(el); return; }
    if (el.hasAttribute('data-mc')) { if (!locked()) chSave(el); return; }
  });
  document.addEventListener('input', function (e) {
    var el = e.target, sec = el && el.closest ? el.closest('.mod-sec') : null; if (!sec) return;
    var k = sec.getAttribute('data-mod'), u = ui[k] || (ui[k] = {});
    if (el.hasAttribute('data-mfind')) { u.q = el.value; var s = stepOf(k); var r = sec.querySelector('[data-mres]'); if (s && r) r.innerHTML = findHtml(s); }
    else if (el.hasAttribute('data-madd-name')) u.name = el.value;
    else if (el.hasAttribute('data-madd-phone')) u.phone = el.value;
    else if (el.hasAttribute('data-madd-party')) u.party = el.value;
    else if (el.hasAttribute('data-madd-ans')) u.ans = el.value;
  });
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var sec = t.closest('.mod-sec');
    if (sec) {
      var s = sec.getAttribute('data-mod') === 'choices' ? { key: 'choices', label: 'בחירה בכפתורים', q: '' } : stepOf(sec.getAttribute('data-mod')); if (!s) return;
      if (t.closest('[data-madd]')) { addGuest(sec, s); return; }
      var x = t.closest('[data-mx]'); if (x) { if (x.getAttribute('data-mx') === 'csv') exportCsv(s); else printList(s); return; }
    }
  });

  /* ═══ 2–3. settings: the journey, the advanced card, the guest-name choice ═══ */
  var S = null;       /* the Worker's answer: { settings, journey, legacy_shuttle, limits, food_options, legal, intro } */
  var PV = null;      /* /api/preview-messages: { messages:[{key,text,buttons,footer}], replies:{…}, thanks:{…} } */
  var draft = null;   /* what the client is editing: { questions, gift_on_yes, gift_on_no, gift_on_thanks } */
  var JP = null;      /* the Worker's texts for the draft (a preview call; nothing is saved by it) */
  var openDetail = {};
  var dirty = false, pvTimer = null;
  var LEGAL = { start: '10:00', end: '20:30', fri_start: '09:30', fri_end: '13:00' };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function mkDraft() {
    var s = S.settings || {}, q = s.questions || {};
    draft = { questions: { shuttle: { on: !!(q.shuttle && q.shuttle.on), details: (q.shuttle && q.shuttle.details) || '' }, food: { on: !!(q.food && q.food.on), options: ((q.food && q.food.options) || S.food_options || []).slice() },
      custom: { on: !!(q.custom && q.custom.on), q: (q.custom && q.custom.q) || '', buttons: ((q.custom && q.custom.buttons) || []).slice() } },
      gift_on_yes: s.gift_on_yes !== false, gift_on_no: s.gift_on_no !== false, gift_on_thanks: s.gift_on_thanks !== false };
    JP = S.journey || null; dirty = false;
  }
  function J() { return JP || (S && S.journey) || {}; }
  function giftActive() { var g = D().gifts || {}; return !!(g.on && (g.bit || g.paybox)); }
  function gnOn() { return !S || !S.settings || S.settings.guest_name !== false; }
  function lim(k, d) { return (S && S.limits && S.limits[k]) || d; }
  function sw(id, on, dis, label) { return '<label class="ic-switch"><input type="checkbox" data-sw="' + id + '"' + (on ? ' checked' : '') + (dis ? ' disabled' : '') + ' aria-label="' + esc(label) + '"><i></i></label>'; }
  function lock(why) { return '<span class="jr-lock">' + IC('check') + '<span>' + esc(why) + '</span></span>'; }
  function help(k, label) { return '<button type="button" class="jr-help" data-help="' + k + '" aria-label="איך זה עובד" title="איך זה עובד" data-for="' + esc(label) + '">?</button>'; }
  function bubble(m, cls) {
    if (!m) return '';
    return '<div class="wa-b ' + (cls || 'in') + '" data-noi18n>' + esc(m.text || '') + (m.footer ? '<span class="wa-ft">' + esc(m.footer) + '</span>' : '') +
      (m.buttons && m.buttons.length ? '<div class="wa-btns">' + m.buttons.map(function (b, i) { return '<span data-i="' + i + '">' + esc(b) + '</span>'; }).join('') + '</div>' : '') + '</div>';
  }
  function miniPv(k) {
    var m = J()[k]; if (!m) return '';
    var kind = m.kind === 'list' ? 'נשלח כרשימה נפתחת (יותר משלוש אפשרויות)' : 'נשלח עם כפתורי תשובה';
    return '<div class="jr-pv"><small><span>כך האורח יקבל את השאלה</span><span> · </span><span>' + kind + '</span></small><div class="wa-chat" style="min-height:0;border-radius:8px">' + bubble(m) + '</div></div>';
  }
  function step(n, key, ttl, when, ctlHtml, helpKey, detail) {
    return '<div class="jr-step" data-step="' + key + '"><div class="jr-top"><span class="jr-n">' + n + '</span><div class="jr-main"><b>' + ttl + '</b><span class="jr-when">' + when + '</span></div>' + ctlHtml + (helpKey ? help(helpKey, ttl.replace(/<[^>]+>/g, '')) : '<span></span>') + '</div>' + (detail || '') + '</div>';
  }
  function detShuttle() {
    var q = draft.questions.shuttle;
    return '<div class="jr-detail" data-det="shuttle"' + (q.on ? '' : ' hidden') + '><label for="jrShuttleTxt">מאיפה ומתי (מופיע לאורחים בשאלה)</label><input class="jr-in" id="jrShuttleTxt" data-f="shuttle.details" maxlength="120" placeholder="למשל: מבאר שבע, תחנה מרכזית, 18:00" value="' + esc(q.details) + '">' + miniPv('shuttle') + '</div>';
  }
  function detFood() {
    var q = draft.questions.food, max = lim('food', 10), ol = lim('option', 20);
    var rest = (S.food_options || []).filter(function (o) { return q.options.indexOf(o) < 0; });
    return '<div class="jr-detail" data-det="food"' + (q.on ? '' : ' hidden') + '><label>האפשרויות שהאורחים יקבלו, לפי הסדר</label>' +
      q.options.map(function (o, i) { return '<div class="jr-opt"><span data-noi18n>' + esc(o) + '</span><button type="button" class="jr-mini" data-fo="up" data-i="' + i + '" aria-label="הזזה למעלה"' + (i ? '' : ' disabled') + '>↑</button><button type="button" class="jr-mini" data-fo="down" data-i="' + i + '" aria-label="הזזה למטה"' + (i < q.options.length - 1 ? '' : ' disabled') + '>↓</button><button type="button" class="jr-mini" data-fo="del" data-i="' + i + '" aria-label="הסרה"' + (q.options.length > 2 ? '' : ' disabled') + '>✕</button></div>'; }).join('') +
      (rest.length ? '<div class="jr-chips">' + rest.map(function (o) { return '<button type="button" data-fo="add" data-v="' + esc(o) + '"><span>+</span> <span data-noi18n>' + esc(o) + '</span></button>'; }).join('') + '</div>' : '') +
      (q.options.length < max ? '<div class="jr-addrow"><input class="jr-in" id="jrFoodNew" maxlength="' + ol + '" placeholder="אפשרות משלכם"><button type="button" class="btn" data-fo="new">הוספה</button></div>' : '') +
      '<p class="jr-note">בין 2 ל-' + max + ' אפשרויות, עד ' + ol + ' תווים לכל אחת. עד שלוש אפשרויות נשלחות ככפתורים, יותר מזה כרשימה נפתחת.</p>' + miniPv('food') + '</div>';
  }
  function detCustom() {
    var q = draft.questions.custom, ol = lim('option', 20);
    return '<div class="jr-detail" data-det="custom"' + (q.on ? '' : ' hidden') + '><label for="jrCustomTxt">השאלה שלכם</label><input class="jr-in" id="jrCustomTxt" data-f="custom.q" maxlength="140" placeholder="למשל: תצטרכו חניה?" value="' + esc(q.q) + '">' +
      '<label>כפתורי תשובה · לא חובה (בלי כפתורים האורח עונה בהודעה)</label><div class="jr-addrow"><input class="jr-in" data-f="custom.b0" maxlength="' + ol + '" placeholder="כפתור 1" value="' + esc(q.buttons[0] || '') + '"><input class="jr-in" data-f="custom.b1" maxlength="' + ol + '" placeholder="כפתור 2" value="' + esc(q.buttons[1] || '') + '"></div>' + miniPv('custom') + '</div>';
  }
  function paintJourney() {
    var box = $('journeyBody'), card = $('journeyCard'); if (!box || !S || !draft) return;
    card.hidden = false;
    var q = draft.questions, leg = S.legacy_shuttle, ga = giftActive(), over = B.over();
    var needGift = ga ? '' : '<span> · </span><a href="#giftsCard" data-jump="gift">צריך קישור מתנה פעיל</a>';
    var thanksPlan = !PV || !PV.thanks || PV.thanks.plan !== false;
    var h = '';
    h += step(1, 'invite', 'ההזמנה', '<span>ההודעה הראשונה, לכל הרשימה.</span> <span id="jrGn">' + (gnOn() ? 'עם שם האורח' : 'הודעה כללית בלי שם') + '</span><span> · </span><a href="#ctGn" data-jump="name">לשינוי, מתחת לנוסח ההזמנה</a>', lock('הנוסח: בכרטיס ההזמנה'), 'invite');
    h += step(2, 'remind', esc(B.TT('תזכורת למתלבטים')), '<span>אותה הודעה שוב, בתאריכים של</span> <a href="#sendsCard" data-jump="sends">לוח השליחות</a>', lock('קבוע'), '');
    h += step(3, 'count', 'אחרי "מגיע": כמה תהיו?', 'כך נספרים המקומות לאולם', lock('קבוע'), 'count');
    h += step(4, 'shuttle', 'הסעה', leg ? 'השאלה כבר פעילה באירוע שלכם, בנוסח שסיכמנו איתכם. לשינוי הנוסח דברו איתנו.' : 'שאלה אחרי אישור הגעה: מי מצטרף להסעה', sw('shuttle', leg ? true : q.shuttle.on, !!leg || over, 'הסעה'), 'shuttle',
      leg ? '<div class="jr-detail" data-det="shuttle-legacy"><div class="wa-chat" style="min-height:0;border-radius:8px">' + bubble({ text: leg.q, buttons: leg.buttons }) + '</div></div>' : detShuttle());
    h += step(5, 'food', 'העדפות אוכל', 'שאלה אחרי אישור הגעה, עם האפשרויות שתבחרו', sw('food', q.food.on, over, 'העדפות אוכל'), 'food', detFood());
    h += step(6, 'custom', 'שאלה משלכם', 'כל שאלה שתרצו, אחרי אישור הגעה', sw('custom', q.custom.on, over, 'שאלה משלכם'), 'custom', detCustom());
    h += step(7, 'gift_yes', 'קישור מתנה אחרי אישור הגעה', 'שורה אחת בהודעת האישור, פעם אחת לכל אורח' + needGift, sw('gift_on_yes', draft.gift_on_yes && ga, !ga || over, 'קישור מתנה אחרי אישור הגעה'), 'gift_yes');
    h += step(8, 'gift_no', 'קישור מתנה למי שלא מגיע', 'בתשובה למי שעונה "לא מגיע", פעם אחת לכל אורח' + needGift, sw('gift_on_no', draft.gift_on_no && ga, !ga || over, 'קישור מתנה למי שלא מגיע'), 'gift_no');
    h += step(9, 'day', 'יום לפני ויום האירוע', 'למי שאישר הגעה: שעה, כתובת, ניווט ושולחן. כשקישור המתנה פעיל, כפתור המתנה מצורף להודעה אחת מהן.', lock('קבוע'), 'day');
    h += step(10, 'thanks', 'תודה אחרי האירוע', thanksPlan ? 'יום אחרי האירוע, למי שאישר הגעה. תמיד עם שורה עלינו; אפשר לצרף גם את כפתור המתנה' + needGift : 'לא כלול בחבילת בסיס', thanksPlan ? sw('gift_on_thanks', draft.gift_on_thanks && ga, !ga || over, 'כפתור מתנה בהודעת התודה') : lock('לא בחבילה'), 'thanks');
    h += '<div class="jr-foot"><p class="jr-note">השמירה לא שולחת שום דבר. שאלה חדשה תישאל את מי שיאשר הגעה מעכשיו והלאה (או יעדכן שוב את האישור שלו), וגם בשיחות של שיר. מי שכבר אישר לא יקבל אותה בדיעבד.</p><span id="jrMsg" style="font-size:.8rem;color:var(--ink3)"></span><button type="button" class="buy" id="jrSave"' + (over ? ' disabled' : '') + '>שמירה</button></div>';
    var act = document.activeElement, keep = act && box.contains(act) && (act.id || act.getAttribute('data-f')) ? { id: act.id, f: act.getAttribute('data-f'), a: act.selectionStart } : null;
    box.innerHTML = h;
    if (keep) { var el = keep.id ? $(keep.id) : box.querySelector('[data-f="' + keep.f + '"]'); if (el) { el.focus(); try { el.setSelectionRange(keep.a, keep.a); } catch (e) {} } }
    var gnNow = $('advGnNow'); if (gnNow) gnNow.textContent = gnOn() ? 'עם שם האורח' : 'הודעה כללית בלי שם';
  }
  function touch(repaint) {
    dirty = true; var m = $('jrMsg'); if (m) m.textContent = 'יש שינויים שלא נשמרו';
    clearTimeout(pvTimer);
    pvTimer = setTimeout(function () {
      call('event-settings', { token: tok, preview: { questions: draft.questions } }).then(function (d) {
        if (!d || !d.ok || !d.journey) return;
        JP = d.journey;
        ['shuttle', 'food', 'custom'].forEach(function (k) { var det = document.querySelector('.jr-detail[data-det="' + k + '"] .jr-pv'); if (det) det.outerHTML = miniPv(k); });
      }).catch(function () {});
    }, 450);
    if (repaint) { paintJourney(); var m2 = $('jrMsg'); if (m2) m2.textContent = 'יש שינויים שלא נשמרו'; }
  }
  /* what the saved settings mean for the board right now: the module sections follow without a reload */
  function syncSteps() {
    var d = D(), q = (S.settings || {}).questions || {}, leg = S.legacy_shuttle, out = [];
    if (leg) out.push({ key: 'shuttle', kind: 'yn', label: leg.label, q: leg.q, options: ['כן', 'לא'], legacy: true });
    else if (q.shuttle && q.shuttle.on) out.push({ key: 'shuttle', kind: 'yn', label: 'הסעה', q: q.shuttle.details || '', options: ['כן', 'לא'] });
    if (q.food && q.food.on) out.push({ key: 'food', kind: 'choice', label: 'העדפת אוכל', q: '', options: (q.food.options || []).slice() });
    if (q.custom && q.custom.on) out.push({ key: 'custom', kind: 'text', label: 'שאלה נוספת', q: q.custom.q || '', options: (q.custom.buttons || []).slice() });
    if (!out.length) { delete d.followups; return; }
    d.followups = { steps: out, answers: (d.followups && d.followups.answers) || {} };
  }
  function saveJourney() {
    var q = draft.questions, m = $('jrMsg'), b = $('jrSave');
    if (q.custom.on && !q.custom.q.trim()) { m.textContent = 'כתבו את השאלה, או כבו אותה'; openDetail.custom = 1; var t = $('jrCustomTxt'); if (t) t.focus(); return; }
    b.disabled = true; m.textContent = 'שומר…';
    var body = { questions: q };
    if (giftActive()) { body.gift_on_yes = draft.gift_on_yes; body.gift_on_no = draft.gift_on_no; body.gift_on_thanks = draft.gift_on_thanks; }
    call('event-settings', { token: tok, settings: body }).then(function (d) {
      b.disabled = false;
      if (!d || !d.ok) { m.textContent = 'לא נשמר, נסו שוב'; return; }
      S = d; mkDraft(); PV = null; syncSteps(); B.render(); paintJourney();
      var m2 = $('jrMsg'); if (m2) m2.textContent = 'נשמר ✓';
    }).catch(function () { b.disabled = false; m.textContent = 'לא נשמר, נסו שוב'; });
  }
  function onJourneyClick(e) {
    var t = e.target; if (!t.closest) return;
    if (t.closest('#jrSave')) { saveJourney(); return; }
    var hb = t.closest('[data-help]'); if (hb) { openHelp(hb.getAttribute('data-help')); return; }
    var fo = t.closest('[data-fo]'); if (!fo) return;
    var o = draft.questions.food.options, i = Number(fo.getAttribute('data-i')), act = fo.getAttribute('data-fo');
    if (act === 'up' && i > 0) o.splice(i - 1, 0, o.splice(i, 1)[0]);
    else if (act === 'down' && i < o.length - 1) o.splice(i + 1, 0, o.splice(i, 1)[0]);
    else if (act === 'del' && o.length > 2) o.splice(i, 1);
    else if (act === 'add' && o.length < lim('food', 10)) o.push(fo.getAttribute('data-v'));
    else if (act === 'new') { var v = String(($('jrFoodNew') || {}).value || '').replace(/\s+/g, ' ').trim().slice(0, lim('option', 20)); if (!v || o.indexOf(v) > -1 || o.length >= lim('food', 10)) return; o.push(v); }
    else return;
    touch(true);
  }
  function onJourneyChange(e) {
    var t = e.target, k = t.getAttribute && t.getAttribute('data-sw'); if (!k) return;
    if (/^gift_on_/.test(k)) { draft[k] = t.checked; touch(false); return; }
    draft.questions[k].on = t.checked;
    var det = document.querySelector('.jr-detail[data-det="' + k + '"]'); if (det) det.hidden = !t.checked;   /* the details open right under the switch */
    touch(false);
  }
  function onJourneyInput(e) {
    var f = e.target.getAttribute && e.target.getAttribute('data-f'); if (!f) return;
    var q = draft.questions, v = e.target.value;
    if (f === 'shuttle.details') q.shuttle.details = v;
    else if (f === 'custom.q') q.custom.q = v;
    else if (f === 'custom.b0' || f === 'custom.b1') { var b0 = f === 'custom.b0' ? v : (q.custom.buttons[0] || ''), b1 = f === 'custom.b1' ? v : (q.custom.buttons[1] || ''); q.custom.buttons = [b0, b1]; }
    touch(false);
  }
  /* the advanced card: parents + Shir's hours */
  function times(sel, from, to, val) {
    var m = function (t) { var p = t.split(':'); return +p[0] * 60 + +p[1]; }, out = [];
    for (var x = m(from); x <= m(to); x += 30) out.push(String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'));
    if (out[out.length - 1] !== to) out.push(to);
    sel.innerHTML = out.map(function (t) { return '<option value="' + t + '">' + t + '</option>'; }).join('');
    sel.value = out.indexOf(val) > -1 ? val : (val === undefined ? out[0] : out[out.length - 1]);
  }
  function paintOcc() { var e = window.__ishurEv || {}; var wed = /wedding|חתונה/.test(String(e.occasion || '')); if ($('advCouple')) { $('advCouple').hidden = !wed; $('advHosts').hidden = wed; } }
  function paintAdv() {
    var s = S.settings || {}, p = s.parents || {}, w = s.call_window, L = S.legal || LEGAL; LEGAL = L;
    $('advBride').value = p.bride || ''; $('advGroom').value = p.groom || ''; $('advHosts').value = p.hosts || '';
    var mine = p.bride || p.groom || p.hosts;
    $('advIntroNow').hidden = !(S.intro && !mine);
    if (S.intro && !mine) $('advIntroNow').textContent = 'כרגע שיר אומרת, אם שואלים: "' + S.intro + '". מה שתכתבו כאן יחליף את זה.';
    times($('advStart'), L.start, L.end, w ? w.start : L.start);
    times($('advEnd'), L.start, L.end, w ? w.end : L.end);
    times($('advFriEnd'), '10:00', L.fri_end, w ? w.fri_end : L.fri_end);
    $('advFri').checked = !w || w.fri !== false; $('advFriRow').hidden = !$('advFri').checked;
    $('advWinTip').setAttribute('data-tip', 'ימים א׳–ה׳ בין ' + L.start + ' ל-' + L.end + ', ושישי עד ' + L.fri_end + '. אפשר לצמצם, לא להרחיב.');
    if (window.IshurMenu) ['advStart', 'advEnd', 'advFriEnd'].forEach(function (id) { try { IshurMenu.refresh($(id)); } catch (e) {} });
    paintGn();
  }
  function paintGn() {
    var on = gnOn(); window.__ishurGuestName = on;
    var box = $('ctGn'); if (box) { box.hidden = false; box.querySelectorAll('input').forEach(function (r) { r.checked = (r.value === '1') === on; }); }
    var n = $('advGnNow'); if (n) n.textContent = on ? 'עם שם האורח' : 'הודעה כללית בלי שם';
    var j = $('jrGn'); if (j) j.textContent = on ? 'עם שם האורח' : 'הודעה כללית בלי שם';
  }
  function startSettings() {
    if (!live || !$('advCard')) return;
    paintOcc(); document.addEventListener('ishur:event', paintOcc);
    var jb = $('journeyBody');
    jb.addEventListener('click', onJourneyClick); jb.addEventListener('change', onJourneyChange); jb.addEventListener('input', onJourneyInput);
    $('advFri').addEventListener('change', function () { $('advFriRow').hidden = !$('advFri').checked; $('advMsg').textContent = ''; });   /* the Friday hour opens under its switch */
    /* the ONE guest-name control, under the invitation wording: saves at once, and only this setting */
    if ($('ctGn')) $('ctGn').addEventListener('change', function (e) {
      if (!e.target || e.target.name !== 'ctGn') return;
      $('ctGnMsg').textContent = 'שומר…';
      call('event-settings', { token: tok, settings: { guest_name: e.target.value === '1' } }).then(function (d) {
        if (d && d.ok) { S.settings.guest_name = d.settings.guest_name; PV = null; paintGn(); $('ctGnMsg').textContent = 'נשמר ✓'; try { document.dispatchEvent(new CustomEvent('ishur:guestname')); } catch (x) {} }
        else { paintGn(); $('ctGnMsg').textContent = 'לא נשמר, נסו שוב'; }
      }).catch(function () { paintGn(); $('ctGnMsg').textContent = 'לא נשמר, נסו שוב'; });
    });
    /* a save per area: Shir's hours, and the family details */
    function saveAdv(btn, msg, body) {
      btn.disabled = true; msg.textContent = 'שומר…';
      call('event-settings', { token: tok, settings: body }).then(function (d) {
        btn.disabled = false;
        if (d && d.ok) { S.settings = d.settings; S.intro = d.intro; paintAdv(); msg.textContent = 'נשמר ✓'; }
        else msg.textContent = d && d.error === 'window-too-short' ? 'חלון השיחות צריך להיות לפחות שעה' : 'לא נשמר, נסו שוב';
      }).catch(function () { btn.disabled = false; msg.textContent = 'לא נשמר, נסו שוב'; });
    }
    $('advSave').addEventListener('click', function () {
      saveAdv($('advSave'), $('advMsg'), { call_window: { start: $('advStart').value, end: $('advEnd').value, fri: $('advFri').checked, fri_end: $('advFriEnd').value } });
    });
    $('advSaveFam').addEventListener('click', function () {
      var wed = !$('advCouple').hidden;
      saveAdv($('advSaveFam'), $('advMsgFam'), { parents: wed ? { bride: $('advBride').value.trim(), groom: $('advGroom').value.trim(), hosts: '' } : { bride: '', groom: '', hosts: $('advHosts').value.trim() } });
    });
    document.addEventListener('ishur:gifts', function () { if (S && draft) paintJourney(); });
    call('event-settings', { token: tok }).then(function (d) {
      if (!d || !d.ok) return;
      S = d; mkDraft(); $('advCard').hidden = false; paintAdv(); paintJourney(); B.render();
    }).catch(function () {});
  }

  /* ═══ 4. "איך זה עובד": the chat a guest will see ═══════════════════════════ */
  var INVITE_BTNS = ['מגיע', 'לא מגיע', 'עדיין לא ידוע'];   /* the same three the board's own "איך זה נראה למוזמנים" popup shows */
  function loadPV() {
    if (PV) return Promise.resolve(PV);
    return call('preview-messages', { token: tok }).then(function (j) { PV = j && j.ok ? j : { messages: [], replies: {} }; return PV; }).catch(function () { return { messages: [], replies: {} }; });
  }
  function msgOf(key) { return ((PV && PV.messages) || []).filter(function (m) { return m.key === key; })[0] || null; }
  function scene(kind) {
    var R = (PV && PV.replies) || {}, j = J(), leg = S && S.legacy_shuttle;
    var inviteTxt = String(($('ctText') || {}).textContent || '').trim();
    var inv = function (tap) { return { side: 'in', text: inviteTxt, buttons: INVITE_BTNS, footer: 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"', tap: tap }; };
    var yes = [inv(0), { side: 'out', text: INVITE_BTNS[0] }, { side: 'in', text: R.ask_party }, { side: 'out', text: '2' }];
    var counted = { side: 'in', text: R.counted };
    var q = function (m) { var tap = 0; return [{ side: 'in', text: m.text, buttons: m.buttons, tap: tap, cap: m.kind === 'list' ? 'רשימה נפתחת' : '' }, { side: 'out', text: (m.buttons || [])[tap] || '' }]; };
    if (kind === 'invite') return { steps: [inv(-1)] };
    if (kind === 'count') return { steps: yes.concat([counted]) };
    if (kind === 'shuttle') return leg ? { steps: yes.concat([counted], q({ text: leg.q, buttons: leg.buttons })), shir: j.shuttle && j.shuttle.shir } : { steps: yes.concat([counted], q(j.shuttle), [{ side: 'in', text: j.done }]), shir: j.shuttle.shir };
    if (kind === 'food') return { steps: yes.concat([counted], q(j.food), [{ side: 'in', text: j.done }]), shir: j.food.shir };
    if (kind === 'custom') { var c = j.custom, free = (c.buttons || []).length <= 1; return { steps: yes.concat([counted], free ? [{ side: 'in', text: c.text, buttons: c.buttons }, { side: 'cap', text: 'האורח כותב את התשובה שלו' }] : q(c), [{ side: 'in', text: j.done }]), shir: c.shir }; }
    if (kind === 'gift_yes') return { steps: yes.concat([{ side: 'in', text: R.counted + (R.gift_active ? '\n\n' + j.gift_yes : '') }]), note: R.gift_active ? '' : 'אין כרגע קישור מתנה פעיל, ולכן השורה לא תצורף.' };
    if (kind === 'gift_no') return { steps: [inv(1), { side: 'out', text: INVITE_BTNS[1] }, { side: 'in', text: R.decline_gift || R.declined }], note: R.decline_gift ? '' : 'אין כרגע קישור מתנה פעיל, ולכן זו התשובה הרגילה.' };
    if (kind === 'day') { var a = [msgOf('daybefore'), msgOf('eventday')].filter(Boolean); return { steps: a.map(function (m) { return { side: 'in', text: m.text, buttons: m.buttons, footer: m.footer, cap: m.title }; }), note: a.length ? '' : 'ההודעות יוצגו כאן אחרי שיהיו תאריך, שעה וכתובת.' }; }
    if (kind === 'thanks') { var t = msgOf('thanks'); return { steps: t ? [{ side: 'in', text: t.text, buttons: t.buttons, footer: t.footer }] : [], note: t ? '' : 'אין הודעת תודה בחבילה הזאת.' }; }
    return { steps: [] };
  }
  function openHelp(kind) {
    var bg = document.createElement('div'); bg.className = 'wa-bg'; bg.id = 'waHelp'; bg.setAttribute('data-kind', kind);
    bg.innerHTML = '<div class="wa-pop" role="dialog" aria-modal="true" aria-labelledby="waT"><div class="wa-hd"><h3 id="waT">איך זה עובד</h3><button type="button" class="jr-mini" data-wx aria-label="סגירה">✕</button></div>' +
      '<div class="wa-chat" id="waChat" aria-live="polite"></div><div class="wa-foot"><p class="wa-shir" id="waShir" hidden></p><p class="jr-note" id="waNote" style="margin:0">הדמיה עם פרטי האירוע שלכם. שום דבר לא נשלח מכאן.</p><div class="wa-acts"><button type="button" class="btn" data-wr>ניגון מחדש</button><button type="button" class="buy" data-wx>סגירה</button></div></div></div>';
    document.body.appendChild(bg);
    var chat = bg.querySelector('#waChat'), timers = [], reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    function close() { timers.forEach(clearTimeout); document.removeEventListener('keydown', onKey, true); bg.remove(); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey, true);
    bg.addEventListener('click', function (e) { if (e.target === bg || e.target.closest('[data-wx]')) close(); else if (e.target.closest('[data-wr]')) play(); });
    function add(html) { chat.insertAdjacentHTML('beforeend', html); chat.scrollTop = chat.scrollHeight; return chat.lastElementChild; }
    function one(s2) {
      if (s2.cap) add('<div class="wa-cap">' + esc(s2.cap) + '</div>');
      if (s2.side === 'cap') return add('<div class="wa-cap">' + esc(s2.text) + '</div>');
      return add(bubble(s2, s2.side));
    }
    function tap(el, s2) { if (el && s2.tap != null && s2.tap >= 0) { var b = el.querySelector('.wa-btns span[data-i="' + s2.tap + '"]'); if (b) b.classList.add('tap'); } }
    var sc = null;
    function play() {
      timers.forEach(clearTimeout); timers = []; chat.innerHTML = ''; bg.removeAttribute('data-done');
      var list = sc.steps.filter(function (x) { return x && (x.text || x.side === 'cap'); });
      if (reduce) { list.forEach(function (x) { tap(one(x), x); }); bg.setAttribute('data-done', '1'); return; }
      var t = 250;
      list.forEach(function (x, i) {
        if (x.side === 'in') { timers.push(setTimeout(function () { add('<div class="wa-dots" data-dots><i></i><i></i><i></i></div>'); }, t)); t += 650; }
        timers.push(setTimeout(function () { var d = chat.querySelector('[data-dots]'); if (d) d.remove(); var el = one(x); if (x.tap != null && x.tap >= 0) timers.push(setTimeout(function () { tap(el, x); }, 550)); }, t));
        t += x.tap != null && x.tap >= 0 ? 1150 : 500;
        if (i === list.length - 1) timers.push(setTimeout(function () { bg.setAttribute('data-done', '1'); }, t));
      });
      if (!list.length) bg.setAttribute('data-done', '1');
    }
    chat.innerHTML = '<div class="wa-cap">טוען…</div>';
    loadPV().then(function () {
      if (!document.body.contains(bg)) return;
      sc = scene(kind);
      if (sc.shir) { var sh = bg.querySelector('#waShir'); sh.hidden = false; sh.innerHTML = '<span>ובשיחה, שיר מקבלת את ההנחיה:</span> <b data-noi18n>' + esc(sc.shir) + '</b>'; }
      if (sc.note) bg.querySelector('#waNote').textContent = sc.note;
      play();
    });
    bg.querySelector('[data-wx]').focus();
  }

  /* a short explanation behind a "?" (data-tip): the long paragraphs of the settings live here, not on the page */
  function tip(text) {
    var bg = document.createElement('div'); bg.className = 'wa-bg'; bg.id = 'tipPop';
    bg.innerHTML = '<div class="wa-pop" role="dialog" aria-modal="true" aria-labelledby="tipT"><div class="wa-hd"><h3 id="tipT">הסבר</h3><button type="button" class="jr-mini" data-wx aria-label="סגירה">✕</button></div><div class="wa-foot" style="border-top:0"><p class="wa-shir" style="font-size:.9rem;color:var(--ink)"></p><div class="wa-acts"><button type="button" class="buy" data-wx>סגירה</button></div></div></div>';
    bg.querySelector('p').textContent = text;
    function close() { document.removeEventListener('keydown', onKey, true); bg.remove(); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey, true);
    bg.addEventListener('click', function (e) { if (e.target === bg || e.target.closest('[data-wx]')) close(); });
    document.body.appendChild(bg); bg.querySelector('.wa-acts [data-wx]').focus();
  }
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var tp = t.closest('[data-tip]'); if (tp) { e.preventDefault(); if (tp.getAttribute('data-tip')) tip(tp.getAttribute('data-tip')); return; }
    var hb = t.closest('[data-help]'); if (hb && !hb.closest('#journeyBody') && live && S) { e.preventDefault(); openHelp(hb.getAttribute('data-help')); return; }
    var sb = t.closest('.ic-step [data-step]');
    if (sb) { var inp = sb.parentNode.querySelector('input'); if (!inp || inp.disabled) return; var v = (parseInt(inp.value, 10) || 0) + Number(sb.getAttribute('data-step')), mn = inp.min === '' ? -Infinity : Number(inp.min), mx = inp.max === '' ? Infinity : Number(inp.max);
      inp.value = String(Math.max(mn, Math.min(mx, v))); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }
  });

  window.IshurMods = { tip: tip, render: render, controlsHtml: controlsHtml, summary: summary, openHelp: openHelp, state: function () { return { settings: S, draft: draft, journey: J(), preview: PV }; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startSettings); else startSettings();
  if (B.data()) B.render();
})();
