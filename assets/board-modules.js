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
  /* the open event can change without a reload (the switcher, the home-screen icon): the token is read from the page */
  var tok = B.token, live = /^[0-9a-f-]{36}$/.test(tok || '') && !B.demo;
  function syncTok() {
    var t = B.tokenNow ? B.tokenNow() : B.token; if (t === tok) return false;
    tok = t; live = /^[0-9a-f-]{36}$/.test(tok || '') && !B.demo; return true;
  }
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
    /* 29/11 round 4: the four add-on rows, the gift switches, the approval dialog, a send row that opens its preview */
    '.ic-dlg-f.wa-foot,.ic-dlg-f.wa-acts{flex-direction:row;border-top:1px solid var(--bdr);padding:.75rem 1rem;gap:.5rem}.ic-dlg-f.wa-acts button{flex:none}.jr-row{gap:.6rem}' +
    '.jr-step .ic-row-l b{font-weight:600;margin-inline-end:.35rem}.jr-state{margin:.15rem 0 0;min-height:0;font-size:.8rem;color:var(--green2)}.jr-state:empty{display:none}' +
    '.jr-done{margin:.4rem 0 0;padding:.5rem .65rem;border-radius:8px;background:var(--green4);color:var(--green2);font-size:.86rem;font-weight:600}' +
    '.jr-acts{margin-top:.6rem}.jr-foot{display:block;margin:.8rem 0 0;padding-top:.7rem;border-top:1px solid var(--bdr)}' +
    '.jr-opt .ic-input{flex:1;min-width:0}.jr-cnt{flex:none;min-width:2.6rem;border:0!important;background:none!important;padding:0!important;font-size:.72rem!important;color:var(--ink3);text-align:center;direction:ltr}' +
    '.jr-detail .ic-btn-icon .ic{width:16px;height:16px}.jr-detail .jr-chips .ic-chip{cursor:pointer}' +
    '.jr-warn-t{margin:0 0 .5rem;font-size:.95rem}.jr-warn-b{margin:0 0 .7rem;font-size:.88rem;line-height:1.55;color:var(--ink2)}' +
    '#giftSwitches{margin-top:.9rem;padding-top:.9rem;border-top:1px solid var(--bdr)}#giftSwitches .ic-row{padding:.2rem 0}' +
    '.send-b.ic-go{width:auto;padding:0;gap:.6rem}.send-b.ic-go .send-bt{flex:1;min-width:0}' +
    '@media (hover:hover){.send-b.ic-go:hover .send-t{color:var(--green2)}}' +
    '.wa-body{display:flex;flex-direction:column;gap:.6rem;padding:.7rem}.wa-body .wa-chat{border-radius:8px}.wa-under{display:flex;flex-direction:column;gap:.4rem}' +
    '.wa-media{display:block;width:100%;max-height:13rem;object-fit:cover;border-radius:6px;margin:0 0 .35rem;background:#000}.wa-hdr{display:block;margin:0 0 .2rem}.wa-t{display:block}' +
    '.wa-btns span[data-kind=link]{display:flex;align-items:center;justify-content:center;gap:.3rem}.wa-btns span .ic{width:14px;height:14px}' +
    '.wa-notes:empty{display:none}.wa-note{display:flex;gap:.4rem;align-items:flex-start;margin:0 0 .25rem;font-size:.82rem;line-height:1.45;color:var(--ink2)}.wa-note .ic{flex:none;width:16px;height:16px;margin-top:.1rem}.wa-note[data-on="1"]{color:var(--green2)}' +
    '.wa-call .wa-b.in{border-inline-start:3px solid var(--green2)}' +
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
  /* 29/11 Richard: a section lists only who said yes to it — the shuttle: "כן"; food / own question: a chosen option.
     A "לא" is counted on its tile, never listed (the section is not the guest list again). */
  function listed(g, s) { var v = ansOf(g, s.key); if (!v) return false; return s.kind === 'yn' ? v === 'כן' : v !== 'לא'; }
  function title(s) { return s.key === 'custom' ? 'שאלה נוספת' : (s.label || 'הסעה'); }   /* for the own-buttons section: its label */
  function seats(g) { return Number(g.seats) || 1; }
  function guests() { return (D().guests || []).filter(function (g) { return g.id; }); }
  function locked() { return !live || B.over(); }
  /*MW-BEGIN 15/12 Richard (separate-seating event): when the client's own open question asks about men and women, the
     numbers in each answer are read and added up. An answer that cannot be read is counted apart, never guessed. */
  function mwParse(text, menFirst) {
    var t = ' ' + String(text || '').replace(/[֑-ׇ]/g, '').replace(/[.,;:!?()\-–\/\\+&]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    if (!t.trim()) return null;
    var W = [['אחד', 1], ['אחת', 1], ['שניים', 2], ['שתיים', 2], ['שני', 2], ['שתי', 2], ['שלושה', 3], ['שלוש', 3], ['ארבעה', 4], ['ארבע', 4], ['חמישה', 5], ['חמש', 5], ['שישה', 6], ['שש', 6], ['שבעה', 7], ['שבע', 7], ['שמונה', 8], ['תשעה', 9], ['תשע', 9], ['עשרה', 10], ['עשר', 10]];
    W.forEach(function (w) { t = t.split(' ' + w[0] + ' ').join(' ' + w[1] + ' ').split(' ו' + w[0] + ' ').join(' ' + w[1] + ' '); });
    t = t.replace(/ (?:ללא|בלי|אין|אפס) /g, ' 0 ');
    var M = '(?:גברים|גבר|בנים|בן|זכרים|זכר)', F = '(?:נשים|אישה|אשה|בנות|בת|נקבות|נקבה)';
    var tok = t.trim().split(' '), isM = new RegExp('^ו?' + M + '$'), isF = new RegExp('^ו?' + F + '$'), isN = /^ו?\d{1,2}$/;
    var kinds = tok.map(function (x) { return isM.test(x) ? 'm' : isF.test(x) ? 'f' : isN.test(x) ? 'n' : ''; });
    var num = function (i) { return Number(tok[i].replace(/\D/g, '')); };
    var hasM = kinds.indexOf('m') > -1, hasF = kinds.indexOf('f') > -1, nums = []; kinds.forEach(function (k, i) { if (k === 'n') nums.push(i); });
    if (!hasM && !hasF) {
      /* two bare numbers follow the order of the question */
      if (nums.length === 2 && kinds.filter(Boolean).length === tok.length) { var a = num(nums[0]), b = num(nums[1]); return menFirst === false ? { m: b, w: a } : { m: a, w: b }; }
      return null;
    }
    /* the first of {number, word} says which way the pairs read: "2 גברים" or "גברים 2" */
    var first = ''; for (var i = 0; i < kinds.length && !first; i++) if (kinds[i]) first = kinds[i];
    var before = first === 'n', out = { m: null, w: null };
    kinds.forEach(function (k, i) {
      if (k !== 'm' && k !== 'f') return;
      var j = before ? i - 1 : i + 1, key = k === 'm' ? 'm' : 'w';
      var v = (j >= 0 && j < kinds.length && kinds[j] === 'n') ? num(j) : (/ים$|ות$/.test(tok[i]) ? null : 1);
      if (v === null) { out.bad = true; return; }
      out[key] = (out[key] || 0) + v;
    });
    if (out.bad || (out.m === null && out.w === null)) return null;
    return { m: out.m || 0, w: out.w || 0 };
  }
  function mwOn(s) { return !!s && s.key === 'custom' && !(s.options || []).length && /גברים/.test(s.q || '') && /נשים/.test(s.q || ''); }
  function mwOf(g, s) { var q = String(s.q || ''); return mwParse(ansOf(g, s.key), q.indexOf('גברים') <= q.indexOf('נשים')); }
  function mwTotals(s) {
    var t = { m: 0, w: 0, read: 0, unread: 0 };
    guests().forEach(function (g) { if (!ansOf(g, s.key)) return; var r = mwOf(g, s); if (r) { t.m += r.m; t.w += r.w; t.read++; } else t.unread++; });
    return t;
  }
  /*MW-END*/
  function counts(s) {
    var by = {}, n = 0;
    guests().forEach(function (g) { var v = ansOf(g, s.key); if (!v) return; n++; if (!by[v]) by[v] = { n: 0, seats: 0 }; by[v].n++; by[v].seats += seats(g); });
    return { by: by, n: n };
  }
  /* the short line on a folded header */
  function summary(id) {
    var k = Object.keys(MOD_ID).filter(function (x) { return MOD_ID[x] === id; })[0]; var s = k && stepOf(k);
    if (id === 'journeyCard') { var n = steps().length; return n ? n + ' תוספות פעילות' : ''; }   /* 29/11 Richard: the section is "התאמה אישית" — where the client turns things on; the send schedule is its own section, as it always was */
    if (!s) return '';
    if (mwOn(s)) { var mt = mwTotals(s); return mt.m + ' גברים · ' + mt.w + ' נשים'; }
    var c = counts(s);
    /* 29/11 Richard: the overall number on the header — shuttle: seats and records that asked for it; food / own question:
       how many records answered and how many people they cover */
    if (s.key === 'shuttle') { var y = c.by['כן'] || { n: 0, seats: 0 }; return y.seats + ' מקומות · ' + y.n + ' רשומות'; }
    var ppl = 0; Object.keys(c.by).forEach(function (v) { ppl += c.by[v].seats; });
    return c.n + ' רשומות · ' + ppl + ' אנשים';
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
    var hit = guests().filter(function (g) { return !listed(g, s) && ((g.name || '').toLowerCase().indexOf(q) > -1 || (dg && String(g.phone || '').replace(/\D/g, '').indexOf(dg) > -1)); }).slice(0, 8);
    return hit.length ? hit.map(function (g) { return rowHtml(g, s); }).join('') : '<div class="mod-empty">לא נמצא אורח בלי תשובה שמתאים לחיפוש.</div>';
  }
  function bodyHtml(s) {
    var c = counts(s), u = ui[s.key] || (ui[s.key] = { q: '', name: '', phone: '', party: '1', ans: '' });
    /* 29/11 Richard: a tile per variation, also at zero — every option the client offers (food), כן / לא (shuttle), then
       any older answer that is no longer offered, then who confirmed and has not answered yet. An answer belongs to the
       record (the question is asked once per invitation), so "אנשים" is how many that record confirmed. */
    var keysT = (s.options || []).slice(); Object.keys(c.by).forEach(function (v) { if (keysT.indexOf(v) < 0) keysT.push(v); });
    var wait = { n: 0, seats: 0 }; guests().forEach(function (g) { if (g.status === 'confirmed' && !ansOf(g, s.key)) { wait.n++; wait.seats += seats(g); } });
    var tile = function (lab, x, raw) { return '<span class="mod-chip"' + (raw ? ' data-wait' : ' data-opt="' + esc(lab) + '"') + '><span' + (raw ? '' : ' data-noi18n') + '>' + esc(lab) + '</span><b>' + x.n + '</b><span>רשומות</span><span>·</span><b>' + x.seats + '</b><span>' + (s.key === 'shuttle' ? 'מקומות' : 'אנשים') + '</span></span>'; };
    var chips = keysT.map(function (v) { return tile(v, c.by[v] || { n: 0, seats: 0 }); }).join('') + (keysT.length || wait.n ? tile('טרם ענו', wait, true) : '') +
      (c.n && s.key !== 'shuttle' ? '<p class="jr-note" style="flex-basis:100%;margin:.2rem 0 0">לפי רשומה: התשובה היא של הרשומה כולה, ו"אנשים" הוא מספר המאשרים בה.</p>' : '');
    if (mwOn(s)) {
      var mt = mwTotals(s), big = function (lab, n, at) { return '<span class="mod-chip" ' + at + '><span>' + lab + '</span><b>' + n + '</b></span>'; };
      chips = big('גברים', mt.m, 'data-mw="m"') + big('נשים', mt.w, 'data-mw="w"') + big('סה"כ', mt.m + mt.w, 'data-mw="t"') +
        (mt.unread ? big('תשובות שלא זוהו', mt.unread, 'data-mw="u"') : '') + (wait.n ? tile('טרם ענו', wait, true) : '') +
        '<p class="jr-note" style="flex-basis:100%;margin:.2rem 0 0">הסיכום מחושב מהמספרים שהאורחים כתבו.' + (mt.unread ? ' תשובה שלא זוהתה לא נספרת: אפשר לתקן אותה ברשימה למטה, למשל "2 גברים 1 נשים".' : '') + '</p>';
    }
    var list = guests().filter(function (g) { return listed(g, s); });
    var opts = s.options || [];
    var addAns = opts.length
      ? '<select class="mod-sel" data-madd-ans aria-label="' + esc(title(s)) + '">' + opts.map(function (o) { return '<option data-noi18n value="' + esc(o) + '"' + (o === u.ans ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join('') + '</select>'
      : '<input class="mod-txt" data-madd-ans maxlength="300" placeholder="תשובה" value="' + esc(u.ans) + '">';
    return (s.q ? '<p class="mod-q" data-noi18n>' + esc(s.q) + '</p>' : '') +
      '<div class="mod-counts">' + chips + '</div>' + (c.n ? '' : '<p class="mod-empty" data-empty>עוד אין תשובות. השאלה נשלחת למי שמאשר הגעה.</p>') +
      (list.length ? '<div class="mod-tools"><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm" data-mx="csv">' + IC('download') + 'ייצוא לאקסל</button><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm" data-mx="print">' + IC('printer') + 'הדפסה</button></div>' : '') +
      '<div class="mod-list">' + list.map(function (g) { return rowHtml(g, s); }).join('') + '</div>' +
      (locked() ? '' :
        '<div class="mod-box"><b>סימון ידני לאורח מהרשימה</b><input type="search" class="mod-find" data-mfind placeholder="חיפוש אורח לפי שם או טלפון" value="' + esc(u.q) + '"><div data-mres>' + findHtml(s) + '</div></div>' +
        '<div class="mod-box"><b>הוספת מוזמן רק לכאן</b>' +
        '<div class="mod-addrow" style="margin:0 0 .45rem"><span style="font-size:.82rem">' + esc(title(s)) + '</span>' + addAns + '</div>' +
        '<div class="gadd"><input data-madd-name placeholder="שם" autocomplete="off" value="' + esc(u.name) + '"><input data-madd-phone placeholder="טלפון" inputmode="tel" autocomplete="off" value="' + esc(u.phone) + '"><span class="ic-step"><button type="button" data-step="-1" aria-label="פחות">−</button><input data-madd-party type="number" min="1" max="20" aria-label="כמות" inputmode="numeric" value="' + esc(u.party) + '"><button type="button" data-step="1" aria-label="עוד">+</button></span><button type="button" class="ic-btn ic-btn-primary ic-btn-sm" data-madd>הוספה</button></div>' +
        '<p class="jr-note" style="margin-top:.4rem">נוסף לרשימת המוזמנים הרגילה, מתוך המקומות שבחבילה, ומקבל הזמנה כמו כל מוזמן שמוסיפים.</p>' +
        '<p class="mod-msg" data-madd-msg></p></div>');
  }
  function render() {
    var main = $('main'), anchor = $('modAnchor'); if (!main || !anchor) return;
    if (syncTok()) { S = null; draft = null; PV = null; SPV = {}; rowMsg = {}; patch = {}; ui = {}; var jc = $('journeyCard'); if (jc) jc.hidden = true; loadSettings(); }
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
    var oldCh = $('modChoices'); if (oldCh) oldCh.remove();   /* 29/11 Richard: the own-buttons section is gone — the buttons are the statuses now (tiles, chips, row chips) */
  }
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
      if (j.guest_id && !d.guests.some(function (g) { return g.id === j.guest_id; })) d.guests.push({ id: j.guest_id, name: name, phone: phone.replace(/\D/g, '').replace(/^0/, '972'), seats: party, status: j.sent ? 'pending' : 'scheduled', scheduled: !j.sent });   /* 29/11: not sent yet = מתוזמן לשליחה */
      if (j.guest_id) notePatch(j.guest_id, s.key, ans);
      ui[s.key] = { q: u.q, name: '', phone: '', party: '1', ans: ans };
      B.render();
      var m2 = $(MOD_ID[s.key]) && $(MOD_ID[s.key]).querySelector('[data-madd-msg]'); if (m2) m2.textContent = j.sent ? 'נוסף וההזמנה נשלחה ✓' : 'נוסף ✓ ההזמנה תישלח עם כולם';
    }).catch(function () { btn.disabled = false; msg.textContent = 'לא הצלחנו להוסיף, נסו שוב'; });
  }
  function exportRows(s) { var mw = mwOn(s); return guests().filter(function (g) { return listed(g, s); }).map(function (g) { var r = [g.name || '', g.phone || '', seats(g), ansOf(g, s.key), B.status(g)]; if (mw) { var x = mwOf(g, s); r.push(x ? x.m : '', x ? x.w : ''); } return r; }); }
  function headOf(s) { var h = ['שם', 'טלפון', 'כמות', 'תשובה', 'סטטוס']; return mwOn(s) ? h.concat(['גברים', 'נשים']) : h; }
  function exportCsv(s) {
    var cell = function (v) { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var csv = '﻿' + [headOf(s)].concat(exportRows(s)).map(function (r) { return r.map(cell).join(','); }).join('\r\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = title(s) + '.csv'; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function printList(s) {
    var f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;inset-inline-start:-9999px';
    document.body.appendChild(f);
    var doc = f.contentWindow.document;
    doc.open(); doc.write('<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>' + esc(title(s)) + '</title><style>body{font-family:Heebo,Arial,sans-serif;padding:16px;color:#111}h1{font-size:18px;margin:0 0 4px}p{margin:0 0 12px;color:#555;font-size:13px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:right}th{background:#f3f3f0}</style></head><body><h1>' + esc(title(s)) + '</h1><p>' + esc(s.q || '') + '</p><table><thead><tr>' +
      headOf(s).map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + exportRows(s).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></body></html>'); doc.close();
    setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {} setTimeout(function () { f.remove(); }, 60000); }, 150);
  }
  document.addEventListener('change', function (e) {
    var el = e.target; if (!el || !el.getAttribute) return;
    if (el.hasAttribute('data-ma')) { if (!locked()) saveAnswer(el); return; }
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
      var s = stepOf(sec.getAttribute('data-mod')); if (!s) return;
      if (t.closest('[data-madd]')) { addGuest(sec, s); return; }
      var x = t.closest('[data-mx]'); if (x) { if (x.getAttribute('data-mx') === 'csv') exportCsv(s); else printList(s); return; }
    }
  });

  /* ═══ 2–3. settings: "התאמה אישית" (four add-ons), the gift switches, the guest-name choice ═══
     29/11 (Richard): the section shows ONLY four rows — "כמה תהיו?" (on unless the client approves a warning), the
     shuttle, food, the client's own question. Each row: label · "?" · switch; what a row needs opens right under it and
     is saved by its own button. A save sends the SAVED questions with that one row changed, so an unsaved edit in
     another row is never written by accident, and no row ever sends ask_seats but its own switch. */
  var S = null;       /* the Worker's answer: { settings, journey, legacy_shuttle, limits, food_options, legal, intro, seats_off } */
  var PV = null;      /* /api/preview-messages: { messages:[{key,text,buttons,footer}], replies:{…}, thanks:{…} } */
  var SPV = {};       /* /api/preview-messages {send:key}: one send row as the guests get it, kept per key */
  var draft = null;   /* what the client is editing: { questions:{shuttle,food,custom} } */
  var JP = null;      /* the Worker's texts for the draft (a preview call; nothing is saved by it) */
  var dirty = {}, rowMsg = {}, pvTimer = null, seatsBusy = false;
  var ROWS = ['shuttle', 'food', 'custom'];
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function savedQ(k) { return (((S && S.settings) || {}).questions || {})[k] || {}; }
  function mkRow(k) {
    var q = savedQ(k);
    if (k === 'shuttle') return { on: !!q.on, details: q.details || '', from: q.from || '', to: q.to || '', time: q.time || '', note: q.note || '' };
    if (k === 'food') return { on: !!q.on, options: (q.options || S.food_options || []).slice() };
    return { on: !!q.on, q: q.q || '', buttons: (q.buttons || []).slice() };
  }
  function mkDraft() { draft = { questions: { shuttle: mkRow('shuttle'), food: mkRow('food'), custom: mkRow('custom') } }; JP = S.journey || null; dirty = {}; }
  function J() { return JP || (S && S.journey) || {}; }
  function giftActive() { var g = D().gifts || {}; return g.active != null ? !!g.active : !!(g.on && (g.bit || g.paybox)); }   /* 29/11: the worker's verdict (gifts.js giftView) */
  function gnOn() { return !S || !S.settings || S.settings.guest_name !== false; }
  function seatsOn() { return !S || !S.settings || S.settings.ask_seats !== false; }
  function lim(k, d) { return (S && S.limits && S.limits[k]) || d; }
  function forget() { PV = null; SPV = {}; }   /* what the previews show depends on the settings, the gift links and the name choice */
  function sw(id, on, dis, label, attr) { return '<label class="ic-switch"><input type="checkbox" ' + (attr || 'data-sw') + '="' + id + '"' + (on ? ' checked' : '') + (dis ? ' disabled' : '') + ' aria-label="' + esc(label) + '"><i></i></label>'; }
  function help(k, label) { return '<button type="button" class="ic-help" data-help="' + k + '" aria-label="איך זה עובד" title="איך זה עובד" data-for="' + esc(label) + '">?</button>'; }
  function saveBtn(k) { return '<div class="ic-acts jr-acts"><button type="button" class="ic-btn ic-btn-primary ic-btn-sm" data-save="' + k + '"' + (B.over() ? ' disabled' : '') + '>שמירה</button></div>'; }
  function bubble(m, cls) {
    if (!m) return '';
    var kinds = m.button_kinds || [];
    return '<div class="wa-b ' + (cls || 'in') + '"' + (m.raw ? '' : ' data-noi18n') + '><span class="wa-t">' + esc(m.text || '') + '</span>' + (m.footer ? '<span class="wa-ft">' + esc(m.footer) + '</span>' : '') +
      (m.buttons && m.buttons.length ? '<div class="wa-btns">' + m.buttons.map(function (b, i) { return '<span data-i="' + i + '"' + (kinds[i] === 'link' ? ' data-kind="link"' : '') + '>' + (kinds[i] === 'link' ? IC('link') : '') + esc(b) + '</span>'; }).join('') + '</div>' : '') + '</div>';
  }
  /* a message with a picture, a film or a text header: the header sits above the text, as in WhatsApp */
  function bubbleFull(m, cls) {
    var h = bubble(m, cls); if (!h || !(m.video || m.image || m.header)) return h;
    var media = m.video ? '<video class="wa-media" src="' + esc(m.video) + '" muted playsinline controls preload="metadata"></video>' : m.image ? '<img class="wa-media" src="' + esc(m.image) + '" alt="" loading="lazy">' : '';
    return h.replace('<span class="wa-t">', media + (m.header ? '<b class="wa-hdr">' + esc(m.header) + '</b>' : '') + '<span class="wa-t">');
  }
  function miniPv(k) {
    var m = J()[k]; if (!m) return '';
    var free = k === 'custom' && (m.buttons || []).length <= 1;
    var kind = free ? 'האורח עונה בהודעה משלו' : m.kind === 'list' ? 'נשלח כרשימה נפתחת (יותר משלוש אפשרויות)' : 'נשלח עם כפתורי תשובה';
    return '<div class="jr-pv" data-pvkind="' + (free ? 'text' : m.kind === 'list' ? 'list' : 'buttons') + '"><small><span>כך האורח יקבל את השאלה</span><span> · </span><span>' + kind + '</span></small><div class="wa-chat" style="min-height:0;border-radius:8px">' + bubble(m) + '</div></div>';
  }
  function step(key, ttl, when, ctlHtml, helpKey, detail, badge) {
    return '<div class="jr-step ic-block" data-step="' + key + '"><div class="ic-row jr-row"><span class="ic-row-l jr-main"><b>' + ttl + '</b>' + (badge || '') + '<small class="jr-when">' + when + '</small></span>' + help(helpKey, ttl) + ctlHtml + '</div>' +
      '<p class="jr-state" data-msg="' + key + '" role="status">' + (rowMsg[key] ? '<span>' + esc(rowMsg[key]) + '</span>' : '') + '</p>' + (detail || '') + '</div>';
  }
  function fld(id, f, label, val, max, ph, type) {
    return '<label class="ic-field"><span class="ic-label">' + label + '</span><input class="ic-input" id="' + id + '" data-f="' + f + '"' + (type ? ' type="' + type + '"' : '') + ' maxlength="' + max + '" placeholder="' + esc(ph || '') + '" value="' + esc(val) + '"></label>';
  }
  function detShuttle() {
    var q = draft.questions.shuttle, old = q.details && !(q.from || q.to || q.time || q.note);
    return '<div class="jr-detail" data-det="shuttle"' + (q.on ? '' : ' hidden') + '>' +
      fld('jrShFrom', 'shuttle.from', 'מאיפה', q.from, 60, 'למשל: באר שבע, התחנה המרכזית') +
      fld('jrShTo', 'shuttle.to', 'לאן', q.to, 60, 'מקום האירוע') +
      fld('jrShTime', 'shuttle.time', 'שעה מוערכת', q.time, 5, '18:00', 'text" inputmode="numeric" dir="ltr') +
      fld('jrShNote', 'shuttle.note', 'הערה (לא חובה)', q.note, 80, 'למשל: חזרה בסוף האירוע') +
      (old ? fld('jrShuttleTxt', 'shuttle.details', 'הנוסח שנשמר עד עכשיו (יוחלף כשתמלאו את השדות למעלה)', q.details, 120, '') : '') +
      miniPv('shuttle') + saveBtn('shuttle') + '</div>';
  }
  function detFood() {
    var q = draft.questions.food, max = lim('food', 10), ol = lim('option', 20);
    var rest = (S.food_options || []).filter(function (o) { return q.options.indexOf(o) < 0; });
    return '<div class="jr-detail" data-det="food"' + (q.on ? '' : ' hidden') + '><span class="ic-label">האפשרויות שהאורחים יקבלו, לפי הסדר</span>' +
      q.options.map(function (o, i) { return '<div class="jr-opt"><span data-noi18n>' + esc(o) + '</span><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-fo="up" data-i="' + i + '" aria-label="הזזה למעלה"' + (i ? '' : ' disabled') + '>' + IC('up') + '</button><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-fo="down" data-i="' + i + '" aria-label="הזזה למטה"' + (i < q.options.length - 1 ? '' : ' disabled') + '>' + IC('down') + '</button><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-fo="del" data-i="' + i + '" aria-label="הסרה"' + (q.options.length > 2 ? '' : ' disabled') + '>' + IC('trash') + '</button></div>'; }).join('') +
      (rest.length ? '<div class="jr-chips">' + rest.map(function (o) { return '<button type="button" class="ic-chip" data-fo="add" data-v="' + esc(o) + '"><span>+</span> <span data-noi18n>' + esc(o) + '</span></button>'; }).join('') + '</div>' : '') +
      (q.options.length < max ? '<div class="jr-addrow"><input class="ic-input" id="jrFoodNew" maxlength="' + ol + '" placeholder="אפשרות משלכם"><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm" data-fo="new">הוספה</button></div>' : '') +
      '<p class="jr-note">בין 2 ל-' + max + ' אפשרויות, עד ' + ol + ' תווים לכל אחת. עד שלוש אפשרויות נשלחות ככפתורים, יותר מזה כרשימה נפתחת.</p>' + miniPv('food') + saveBtn('food') + '</div>';
  }
  /* the own question's answers as the worker will keep them: trimmed, no doubles, no empty ones */
  function cleanBtns(list) { var out = []; (list || []).forEach(function (v) { v = String(v || '').replace(/\s+/g, ' ').trim(); if (v && out.indexOf(v) < 0) out.push(v); }); return out; }
  function cbMode(n) { return n >= 4 ? 'list' : n >= 2 ? 'buttons' : 'text'; }
  var CB_MODE = { text: 'בלי כפתורים: האורחים יענו בהודעה משלהם', buttons: 'האורחים יקבלו כפתורי תשובה (עד שלושה)', list: 'האורחים יקבלו רשימה נפתחת (ארבעה עד שישה)' };
  function detCustom() {
    var q = draft.questions.custom, ol = lim('option', 20), max = lim('custom_buttons', 6), n = q.buttons.length;
    return '<div class="jr-detail" data-det="custom"' + (q.on ? '' : ' hidden') + '>' + fld('jrCustomTxt', 'custom.q', 'השאלה שלכם', q.q, 140, 'למשל: תצטרכו חניה?') +
      '<span class="ic-label">כפתורי תשובה · לא חובה</span>' +
      q.buttons.map(function (b, i) { return '<div class="jr-opt" data-cbrow="' + i + '"><input class="ic-input" data-cb="' + i + '" maxlength="' + ol + '" aria-label="כפתור ' + (i + 1) + '" placeholder="כפתור ' + (i + 1) + '" value="' + esc(b) + '"><span class="jr-cnt" data-cbn="' + i + '" data-noi18n>' + String(b).length + '/' + ol + '</span>' +
        '<button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-cbx="up" data-i="' + i + '" aria-label="הזזה למעלה"' + (i ? '' : ' disabled') + '>' + IC('up') + '</button><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-cbx="down" data-i="' + i + '" aria-label="הזזה למטה"' + (i < n - 1 ? '' : ' disabled') + '>' + IC('down') + '</button><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-cbx="del" data-i="' + i + '" aria-label="הסרה">' + IC('trash') + '</button></div>'; }).join('') +
      (n < max ? '<button type="button" class="ic-btn ic-btn-secondary ic-btn-sm" data-cbx="add">' + IC('plus') + '<span>הוסף כפתור</span></button>' : '') +
      '<p class="jr-note" data-cbmode="' + cbMode(cleanBtns(q.buttons).length) + '">' + CB_MODE[cbMode(cleanBtns(q.buttons).length)] + '</p>' +
      '<p class="jr-note">עד ' + max + ' כפתורים, עד ' + ol + ' תווים לכל אחד. שניים או שלושה נשלחים ככפתורים, ארבעה עד שישה כרשימה נפתחת.</p>' + miniPv('custom') + saveBtn('custom') + '</div>';
  }
  function paintJourney() {
    var box = $('journeyBody'), card = $('journeyCard'); if (!box || !S || !draft) return;
    card.hidden = false;
    var q = draft.questions, leg = S.legacy_shuttle, over = B.over(), so = S.seats_off || {};
    var h = '';
    h += step('seats', 'אחרי "מגיע": כמה תהיו?', seatsOn() ? 'כך נספרים המקומות לאולם' : 'כבוי: נרשם המספר שכתוב ברשומה של כל אורח', sw('seats', seatsOn(), over || seatsBusy, 'אחרי "מגיע": כמה תהיו?'), 'count',
      seatsOn() ? '' : '<p class="jr-done" data-seats-done data-noi18n>' + esc(so.done || '') + '</p>');
    h += step('shuttle', 'הסעה', leg ? 'השאלה כבר פעילה באירוע שלכם, בנוסח שסיכמנו איתכם. לשינוי הנוסח דברו איתנו.' : 'שאלה אחרי אישור הגעה: מי מצטרף להסעה', sw('shuttle', leg ? true : q.shuttle.on, !!leg || over, 'הסעה'), 'shuttle',
      leg ? '<div class="jr-detail" data-det="shuttle-legacy"><div class="wa-chat" style="min-height:0;border-radius:8px">' + bubble({ text: leg.q, buttons: leg.buttons }) + '</div></div>' : detShuttle());
    h += step('food', 'העדפות אוכל', 'שאלה אחרי אישור הגעה, עם האפשרויות שתבחרו', sw('food', q.food.on, over, 'העדפות אוכל'), 'food', detFood());
    h += step('custom', 'שאלה משלכם', 'כל שאלה שתרצו, אחרי אישור הגעה', sw('custom', q.custom.on, over, 'שאלה משלכם'), 'custom', detCustom());
    h += '<p class="jr-note jr-foot">שום דבר לא נשלח מכאן. שאלה חדשה תישאל רק את מי שיאשר הגעה מעכשיו והלאה; מי שכבר אישר לא יקבל אותה בדיעבד.</p>';
    var act = document.activeElement, keep = act && box.contains(act) && (act.id || act.getAttribute('data-f') || act.getAttribute('data-cb')) ? { id: act.id, f: act.getAttribute('data-f'), cb: act.getAttribute('data-cb'), a: act.selectionStart } : null;
    box.innerHTML = h;
    if (keep) { var el = keep.id ? $(keep.id) : keep.cb != null ? box.querySelector('[data-cb="' + keep.cb + '"]') : box.querySelector('[data-f="' + keep.f + '"]'); if (el) { el.focus(); try { el.setSelectionRange(keep.a, keep.a); } catch (e) {} } }
    var gnNow = $('advGnNow'); if (gnNow) gnNow.textContent = gnOn() ? 'עם שם האורח' : 'הודעה כללית בלי שם';
  }
  function say(k, text) { rowMsg[k] = text; var m = document.querySelector('#journeyBody [data-msg="' + k + '"]'); if (m) m.innerHTML = text ? '<span>' + esc(text) + '</span>' : ''; }
  function refreshPv() {
    clearTimeout(pvTimer);
    pvTimer = setTimeout(function () {
      call('event-settings', { token: tok, preview: { questions: draft.questions } }).then(function (d) {
        if (!d || !d.ok || !d.journey) return;
        JP = d.journey;
        ROWS.forEach(function (k) { var det = document.querySelector('.jr-detail[data-det="' + k + '"] .jr-pv'); if (det) det.outerHTML = miniPv(k); });
      }).catch(function () {});
    }, 450);
  }
  function touch(k, repaint) {
    dirty[k] = 1; refreshPv();
    if (repaint) paintJourney();
    say(k, 'יש שינויים שלא נשמרו');
  }
  /* what the saved settings mean for the board right now: the module sections follow without a reload */
  function syncSteps() {
    var d = D(), q = (S.settings || {}).questions || {}, leg = S.legacy_shuttle, out = [];
    if (leg) out.push({ key: 'shuttle', kind: 'yn', label: leg.label, q: leg.q, options: ['כן', 'לא'], legacy: true });
    else if (q.shuttle && q.shuttle.on) out.push({ key: 'shuttle', kind: 'yn', label: 'הסעה', q: S.shuttle_line || q.shuttle.details || '', options: ['כן', 'לא'] });
    if (q.food && q.food.on) out.push({ key: 'food', kind: 'choice', label: 'העדפת אוכל', q: '', options: (q.food.options || []).slice() });
    if (q.custom && q.custom.on) out.push({ key: 'custom', kind: 'text', label: 'שאלה נוספת', q: q.custom.q || '', options: (q.custom.buttons || []).slice() });
    if (!out.length) { delete d.followups; return; }
    d.followups = { steps: out, answers: (d.followups && d.followups.answers) || {} };
  }
  /* one row is saved: the saved questions with this row as it is on the screen */
  function saveRow(k, doneText) {
    var row = clone(draft.questions[k]);
    if (k === 'custom') {
      row.q = String(row.q || '').trim(); row.buttons = cleanBtns(row.buttons);
      if (row.on && !row.q) { say(k, 'כתבו את השאלה, או כבו אותה'); var t = $('jrCustomTxt'); if (t) t.focus(); return; }
      if (row.on && row.buttons.length === 1) { say(k, 'כפתור אחד לא מספיק: הוסיפו עוד אחד, או מחקו אותו והאורחים יענו בהודעה'); return; }
    }
    if (k === 'shuttle' && row.on && row.time && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(row.time)) { say(k, 'השעה לא תקינה: כתבו שעה ודקות'); return; }
    var qs = { shuttle: clone(savedQ('shuttle')), food: clone(savedQ('food')), custom: clone(savedQ('custom')) }; qs[k] = row;
    var b = document.querySelector('#journeyBody [data-save="' + k + '"]'); if (b) b.disabled = true;
    say(k, 'שומר…');
    call('event-settings', { token: tok, settings: { questions: qs } }).then(function (d) {
      if (b) b.disabled = false;
      if (!d || !d.ok) { say(k, 'לא נשמר, נסו שוב'); return; }
      S = d; draft.questions[k] = mkRow(k); delete dirty[k]; JP = d.journey; forget();
      rowMsg[k] = doneText || 'נשמר ✓';
      syncSteps(); B.render(); paintJourney();
      if (Object.keys(dirty).length) refreshPv();
    }).catch(function () { if (b) b.disabled = false; say(k, 'לא נשמר, נסו שוב'); });
  }
  /* "כמה תהיו?": turning it off needs the client's tick on the worker's own sentence; back on is one tap */
  function setSeats(on, proof, then) {
    seatsBusy = true;
    var body = { token: tok, settings: { ask_seats: on } }; if (proof) body.seats_off = proof;
    call('event-settings', body).then(function (d) {
      seatsBusy = false;
      if (!d || !d.ok) { then(false); return; }
      S.settings = d.settings; forget(); then(true);
    }).catch(function () { seatsBusy = false; then(false); });
  }
  function seatsWarning() {
    var so = S.seats_off || {}, done = false;
    var dl = dlg({ id: 'seatsDlg', title: 'לפני שמכבים', html:
      '<div data-seats-ask><p class="jr-warn-t"><b data-noi18n>' + esc(so.title || '') + '</b> <span class="ic-badge ic-badge-alert">לא מומלץ</span></p>' +
      '<p class="jr-warn-b" data-noi18n>' + esc(so.body || '') + '</p>' +
      '<label class="ic-check"><input type="checkbox" id="seatsOk"> <span data-noi18n>' + esc(so.approve || '') + '</span></label>' +
      '<p class="jr-state" id="seatsErr" role="alert"></p></div>' +
      '<div data-seats-ok hidden><p class="jr-done" data-noi18n>' + esc(so.done || '') + '</p><p class="jr-note">האישור נשמר אצלנו עם התאריך והשעה. אפשר להפעיל את השאלה מחדש בכל רגע.</p></div>',
      foot: '<button type="button" class="ic-btn ic-btn-secondary" data-seats-no>ביטול</button><button type="button" class="ic-btn ic-btn-danger" data-seats-go disabled>אישור וכיבוי</button>',
      onClose: function () { paintJourney(); if (done) say('seats', so.done || 'בוצע'); } });
    var box = dl.el, ok = box.querySelector('#seatsOk'), go = box.querySelector('[data-seats-go]'), no = box.querySelector('[data-seats-no]'), err = box.querySelector('#seatsErr');
    ok.addEventListener('change', function () { go.disabled = !ok.checked; });
    no.addEventListener('click', function () { dl.close(); });
    go.addEventListener('click', function () {
      if (done) { dl.close(); return; }
      if (!ok.checked) return;
      go.disabled = true; err.textContent = '';
      /* the sentence that is sent is the one the worker served (kept in S), never what the page shows */
      setSeats(false, { ticked: true, text: so.approve }, function (saved) {
        if (!saved) { go.disabled = false; err.textContent = 'לא נשמר, נסו שוב'; return; }
        done = true;
        box.querySelector('[data-seats-ask]').hidden = true; box.querySelector('[data-seats-ok]').hidden = false;
        no.hidden = true; go.disabled = false; go.className = 'ic-btn ic-btn-primary'; go.textContent = 'סגירה'; go.setAttribute('data-seats-close', '');
        box.setAttribute('data-done', '1');
      });
    });
  }
  function onJourneyClick(e) {
    var t = e.target; if (!t.closest) return;
    var sv = t.closest('[data-save]'); if (sv) { saveRow(sv.getAttribute('data-save')); return; }
    var hb = t.closest('[data-help]'); if (hb) { openHelp(hb.getAttribute('data-help')); return; }
    var cb = t.closest('[data-cbx]');
    if (cb) {
      var bs = draft.questions.custom.buttons, ci = Number(cb.getAttribute('data-i')), ca = cb.getAttribute('data-cbx');
      if (ca === 'add' && bs.length < lim('custom_buttons', 6)) bs.push('');
      else if (ca === 'del') bs.splice(ci, 1);
      else if (ca === 'up' && ci > 0) bs.splice(ci - 1, 0, bs.splice(ci, 1)[0]);
      else if (ca === 'down' && ci < bs.length - 1) bs.splice(ci + 1, 0, bs.splice(ci, 1)[0]);
      else return;
      touch('custom', true);
      if (ca === 'add') { var ni = document.querySelector('#journeyBody [data-cb="' + (bs.length - 1) + '"]'); if (ni) ni.focus(); }
      return;
    }
    var fo = t.closest('[data-fo]'); if (!fo) return;
    var o = draft.questions.food.options, i = Number(fo.getAttribute('data-i')), act = fo.getAttribute('data-fo');
    if (act === 'up' && i > 0) o.splice(i - 1, 0, o.splice(i, 1)[0]);
    else if (act === 'down' && i < o.length - 1) o.splice(i + 1, 0, o.splice(i, 1)[0]);
    else if (act === 'del' && o.length > 2) o.splice(i, 1);
    else if (act === 'add' && o.length < lim('food', 10)) o.push(fo.getAttribute('data-v'));
    else if (act === 'new') { var v = String(($('jrFoodNew') || {}).value || '').replace(/\s+/g, ' ').trim().slice(0, lim('option', 20)); if (!v || o.indexOf(v) > -1 || o.length >= lim('food', 10)) return; o.push(v); }
    else return;
    touch('food', true);
  }
  function onJourneyChange(e) {
    var t = e.target, k = t.getAttribute && t.getAttribute('data-sw'); if (!k) return;
    if (k === 'seats') {
      if (!t.checked) { t.checked = true; seatsWarning(); return; }   /* stays on until the approval is saved */
      t.disabled = true; say('seats', 'שומר…');
      setSeats(true, null, function (saved) { paintJourney(); say('seats', saved ? 'נשמר ✓ חוזרים לשאול כמה יגיעו' : 'לא נשמר, נסו שוב'); });
      return;
    }
    var row = draft.questions[k], was = !!savedQ(k).on;
    row.on = t.checked;
    var det = document.querySelector('.jr-detail[data-det="' + k + '"]'); if (det) det.hidden = !t.checked;   /* the details open right under the switch */
    if (!t.checked) { if (was) saveRow(k, 'נשמר ✓ השאלה כבויה'); else { delete dirty[k]; say(k, ''); } return; }
    /* the shuttle goes to the event's venue unless the client writes another place */
    if (k === 'shuttle' && !row.to && !row.details) { var ev = D().event || {}; row.to = String(ev.venue_name || '').slice(0, 60); var ti = $('jrShTo'); if (ti) ti.value = row.to; }
    dirty[k] = 1; refreshPv(); say(k, 'עוד לא נשמר: בדקו את הפרטים ולחצו שמירה');
  }
  function onJourneyInput(e) {
    var el = e.target, f = el.getAttribute && el.getAttribute('data-f'), q = draft.questions, v = el.value;
    if (el.hasAttribute && el.hasAttribute('data-cb')) {
      var i = Number(el.getAttribute('data-cb')); q.custom.buttons[i] = v;
      var c = document.querySelector('#journeyBody [data-cbn="' + i + '"]'); if (c) c.textContent = v.length + '/' + lim('option', 20);
      var md = document.querySelector('#journeyBody [data-cbmode]'), mode = cbMode(cleanBtns(q.custom.buttons).length); if (md) { md.setAttribute('data-cbmode', mode); md.textContent = CB_MODE[mode]; if (window.IshurI18n && IshurI18n.apply) { try { IshurI18n.apply(md); } catch (x) {} } }
      touch('custom', false); return;
    }
    if (!f) return;
    var p = f.split('.');
    if (p[0] === 'shuttle') q.shuttle[p[1]] = v; else if (f === 'custom.q') q.custom.q = v; else return;
    touch(p[0], false);
  }
  /* ── the three gift switches, drawn into the gifts section (IshurModules.renderGiftSwitches(container)) ── */
  var giftBound = null;
  function giftHost() {
    var h = $('giftSwitches'); if (h) return h;
    var gb = $('giftBox'); if (!gb || !gb.parentNode) return null;
    h = document.createElement('div'); h.id = 'giftSwitches'; gb.parentNode.insertBefore(h, gb.nextSibling); return h;
  }
  function renderGiftSwitches(c) {
    c = c || giftHost(); if (!c || !S) return;
    var ga = giftActive(), over = B.over(), s = S.settings || {}, plan = !PV || !PV.thanks || PV.thanks.plan !== false;
    var row = function (k, ttl, when, helpKey, off) {
      return '<div class="ic-row" data-gift="' + k + '"><span class="ic-row-l"><span>' + ttl + '</span><small>' + when + '</small></span>' + help(helpKey, ttl) + sw(k, s[k] !== false && ga && !off, !ga || over || !!off, ttl, 'data-gsw') + '</div>';
    };
    /* already drawn: only the state is refreshed, so a control the client is using is never replaced under the finger */
    var have = c.querySelectorAll('[data-gsw]');
    if (have.length === 3 && c.getAttribute('data-plan') === String(plan)) {
      Array.prototype.forEach.call(have, function (el) { var k = el.getAttribute('data-gsw'), off = k === 'gift_on_thanks' && !plan; if (el.hasAttribute('data-busy')) return; el.checked = s[k] !== false && ga && !off; el.disabled = !ga || over || off; });
      if (c.getAttribute('data-gift-switches') !== (ga ? 'on' : 'off')) { c.setAttribute('data-gift-switches', ga ? 'on' : 'off'); c.querySelector('[data-gift-msg]').innerHTML = ga ? '' : '<span>המתגים נפתחים אחרי שמוסיפים קישור מתנה ומסמנים לשלוח אותו.</span>'; }
      return;
    }
    c.setAttribute('data-plan', String(plan));
    c.setAttribute('data-gift-switches', ga ? 'on' : 'off');
    c.innerHTML = '<div class="ic-block"><p class="ic-block-t">באילו הודעות קישור המתנה מצורף</p>' +
      row('gift_on_yes', 'אחרי אישור הגעה', 'שורה אחת בהודעת האישור, פעם אחת לכל אורח', 'gift_yes') +
      row('gift_on_no', 'למי שלא מגיע', 'בתשובה למי שעונה "לא מגיע", פעם אחת לכל אורח', 'gift_no') +
      row('gift_on_thanks', 'בהודעת התודה אחרי האירוע', plan ? 'כפתור המתנה מצורף להודעת התודה, יום אחרי האירוע' : 'הודעת התודה לא כלולה בחבילת בסיס', 'thanks', !plan) +
      '<p class="jr-state" data-gift-msg role="status">' + (ga ? '' : '<span>המתגים נפתחים אחרי שמוסיפים קישור מתנה ומסמנים לשלוח אותו.</span>') + '</p></div>';
    if (giftBound !== c) {
      giftBound = c;
      c.addEventListener('change', function (e) {
        var t = e.target, k = t.getAttribute && t.getAttribute('data-gsw'); if (!k) return;
        var msg = c.querySelector('[data-gift-msg]'), want = t.checked, st = {}; st[k] = want;
        t.disabled = true; t.setAttribute('data-busy', ''); msg.textContent = 'שומר…';
        call('event-settings', { token: tok, settings: st }).then(function (d) {
          t.disabled = false; t.removeAttribute('data-busy');
          if (!d || !d.ok) { t.checked = !want; msg.textContent = 'לא נשמר, נסו שוב'; return; }
          S.settings = d.settings; forget(); msg.textContent = 'נשמר ✓';
        }).catch(function () { t.disabled = false; t.removeAttribute('data-busy'); t.checked = !want; msg.textContent = 'לא נשמר, נסו שוב'; });
      });
    }
  }
  function paintGn() {
    var on = gnOn(); window.__ishurGuestName = on;
    /* 29/11 Richard: from the first invitation on the choice is gone from the board (not greyed: gone); the worker refuses a change too */
    var gr = $('ctGnRow'); if (gr) { var lk = !!(S && S.name_locked); gr.hidden = lk; gr.style.display = lk ? 'none' : 'flex'; }   /* the row carries an inline display, so the hidden attribute alone did not hide it */
    var box = $('ctGn'); if (box) { box.hidden = false; box.querySelectorAll('input').forEach(function (r) { r.checked = (r.value === '1') === on; }); }
    var n = $('advGnNow'); if (n) n.textContent = on ? 'עם שם האורח' : 'הודעה כללית בלי שם';
  }
  function startSettings() {
    if (!$('journeyBody')) return;
    var jb = $('journeyBody');
    jb.addEventListener('click', onJourneyClick); jb.addEventListener('change', onJourneyChange); jb.addEventListener('input', onJourneyInput);
    /* the ONE guest-name control, under the invitation wording: saves at once, and only this setting */
    if ($('ctGn')) $('ctGn').addEventListener('change', function (e) {
      if (!e.target || e.target.name !== 'ctGn') return;
      $('ctGnMsg').textContent = 'שומר…';
      call('event-settings', { token: tok, settings: { guest_name: e.target.type === 'checkbox' ? e.target.checked : e.target.value === '1' } }).then(function (d) {
        if (d && d.ok) { S.settings.guest_name = d.settings.guest_name; forget(); paintGn(); $('ctGnMsg').textContent = 'נשמר ✓'; try { document.dispatchEvent(new CustomEvent('ishur:guestname')); } catch (x) {} }
        else { paintGn(); $('ctGnMsg').textContent = 'לא נשמר, נסו שוב'; }
      }).catch(function () { paintGn(); $('ctGnMsg').textContent = 'לא נשמר, נסו שוב'; });
    });
    document.addEventListener('ishur:gifts', function () { forget(); if (S) renderGiftSwitches(); });
    loadSettings();
  }
  function loadSettings() {
    if (!live) return;
    var t0 = tok;
    call('event-settings', { token: tok }).then(function (d) {
      if (!d || !d.ok || t0 !== tok) return;
      S = d; rowMsg = {}; mkDraft(); paintGn(); paintJourney(); renderGiftSwitches(); B.render();
      loadPV().then(function () { if (t0 === tok) renderGiftSwitches(); });   /* whether the plan has a thank-you */
    }).catch(function () {});
  }

  /* ═══ 4. the chat a guest will see ═══════════════════════════════════════════
     One player for all of it: the "?" of every option, "איך זה נראה למוזמנים" under the invitation wording, and one row
     of "לוח השליחות". Every text, picture and button comes from the Worker (/api/event-settings → journey,
     /api/preview-messages → replies, messages and {send:key} → that one send). */
  /* every popup of this file is the board's one dialog (assets/dialog.js): centred, ✕, Esc */
  function dlg(o) {
    if (window.IshurDialog) return IshurDialog.open(o);
    var bg = document.createElement('div'); bg.className = 'ic-dlg-bg';
    bg.innerHTML = '<div class="ic-dlg" role="dialog" aria-modal="true" id="' + esc(o.id || '') + '"><div class="ic-dlg-h"><h3>' + esc(o.title || '') + '</h3></div><div class="ic-dlg-b">' + (o.html || '') + '</div>' + (o.foot ? '<div class="ic-dlg-f">' + o.foot + '</div>' : '') + '<button type="button" class="ic-dlg-x" aria-label="סגירה">✕</button></div>';
    function close() { document.removeEventListener('keydown', onKey, true); bg.remove(); if (o.onClose) o.onClose(); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey, true);
    bg.addEventListener('click', function (e) { if (e.target === bg || e.target.closest('.ic-dlg-x')) close(); });
    document.body.appendChild(bg);
    return { el: bg.firstChild, bg: bg, body: bg.querySelector('.ic-dlg-b'), foot: bg.querySelector('.ic-dlg-f'), close: close };
  }
  var INVITE_BTNS = ['מגיע', 'לא מגיע', 'עדיין לא ידוע'];   /* only when the Worker's own preview of the invitation could not be read */
  function loadPV() {
    if (PV) return Promise.resolve(PV);
    return call('preview-messages', { token: tok }).then(function (j) { PV = j && j.ok ? j : { messages: [], replies: {} }; return PV; }).catch(function () { return { messages: [], replies: {} }; });
  }
  function loadSend(key) {
    if (SPV[key]) return Promise.resolve(SPV[key]);
    return call('preview-messages', { token: tok, send: key }).then(function (j) { if (j && j.ok) SPV[key] = j; return j && j.ok ? j : { messages: [], notes: [], why: 'failed' }; }).catch(function () { return { messages: [], notes: [], why: 'failed' }; });
  }
  function msgOf(key) { return ((PV && PV.messages) || []).filter(function (m) { return m.key === key; })[0] || null; }
  /* the invitation bubble of this event: the Worker's preview of the first send; the board's own text only as a fallback */
  function inviteMsg() {
    /* an event with its own answer buttons set by the team: the guests answer on that message, so the flow plays it */
    var m = SPV.invite && (SPV.invite.alt || (SPV.invite.messages && SPV.invite.messages[0]));
    if (m) return clone(m);
    return { text: String(($('ctText') || {}).textContent || '').trim(), buttons: INVITE_BTNS, footer: '' };
  }
  function scene(kind) {
    var R = (PV && PV.replies) || {}, j = J(), leg = S && S.legacy_shuttle;
    var inv = function (tap) { var m = inviteMsg(); m.side = 'in'; m.tap = tap; return m; };
    var b0 = inviteMsg().buttons || INVITE_BTNS, yesTxt = b0[0] || INVITE_BTNS[0], noTxt = b0.length > 1 ? b0[b0.length > 2 ? 1 : b0.length - 1] : INVITE_BTNS[1];
    var noAt = Math.max(0, b0.indexOf(noTxt));
    /* after the tap on "coming": how many (and the count), or — when the event does not ask — the number on the record */
    var counted = { side: 'in', text: R.counted };
    var yes = seatsOn() ? [inv(0), { side: 'out', text: yesTxt }, { side: 'in', text: R.ask_party }, { side: 'out', text: '2' }] : [inv(0), { side: 'out', text: yesTxt }];
    var q = function (m) { var tap = 0; return [{ side: 'in', text: m.text, buttons: m.buttons, tap: tap, cap: m.kind === 'list' ? 'רשימה נפתחת' : '' }, { side: 'out', text: (m.buttons || [])[tap] || '' }]; };
    var free = function (m) { return [{ side: 'in', text: m.text, buttons: m.buttons }, { side: 'cap', text: 'האורח כותב את התשובה שלו' }]; };
    if (kind === 'invite') return { steps: [inv(-1)] };
    /* "איך זה נראה למוזמנים" — the whole flow of THIS event: the invitation with its real text, picture and buttons, a
       tap, how many (when the event asks), then every follow-up that is on, the gift line, the closing reply */
    if (kind === 'flow') {
      var st = yes.concat([{ side: 'in', text: R.counted + (R.gift_active && S.settings.gift_on_yes !== false ? '\n\n' + j.gift_yes : '') }]);
      var asked = 0;
      steps().forEach(function (s2) {
        if (s2.legacy && leg) { st = st.concat(q({ text: leg.q, buttons: leg.buttons })); return; }
        var m = j[s2.key]; if (!m) return; asked++;
        st = st.concat(s2.key === 'custom' && (m.buttons || []).length <= 1 ? free(m) : q(m));
      });
      if (asked) st.push({ side: 'in', text: j.done });
      return { steps: st, note: seatsOn() ? '' : 'האירוע לא שואל כמה יגיעו: נרשם המספר שכתוב ברשומה של האורח.' };
    }
    if (kind === 'count') return seatsOn() ? { steps: yes.concat([counted]) } : { steps: yes.concat([counted]), note: 'השאלה כבויה: נרשם המספר שכתוב ברשומה של האורח.' };
    if (kind === 'shuttle') return leg ? { steps: yes.concat([counted], q({ text: leg.q, buttons: leg.buttons })), shir: j.shuttle && j.shuttle.shir } : { steps: yes.concat([counted], q(j.shuttle), [{ side: 'in', text: j.done }]), shir: j.shuttle.shir };
    if (kind === 'food') return { steps: yes.concat([counted], q(j.food), [{ side: 'in', text: j.done }]), shir: j.food.shir };
    if (kind === 'custom') { var c = j.custom; return { steps: yes.concat([counted], (c.buttons || []).length <= 1 ? free(c) : q(c), [{ side: 'in', text: j.done }]), shir: c.shir }; }
    if (kind === 'gift_yes') return { steps: yes.concat([{ side: 'in', text: R.counted + (R.gift_active ? '\n\n' + j.gift_yes : '') }]), note: R.gift_active ? '' : 'אין כרגע קישור מתנה פעיל, ולכן השורה לא תצורף.' };
    if (kind === 'gift_no') return { steps: [inv(noAt), { side: 'out', text: noTxt }, { side: 'in', text: R.decline_gift || R.declined }], note: R.decline_gift ? '' : 'אין כרגע קישור מתנה פעיל, ולכן זו התשובה הרגילה.' };
    if (kind === 'day') { var a = [msgOf('daybefore'), msgOf('eventday')].filter(Boolean); return { steps: a.map(function (m) { return { side: 'in', text: m.text, buttons: m.buttons, button_kinds: m.button_kinds, footer: m.footer, cap: m.title }; }), note: a.length ? '' : 'ההודעות יוצגו כאן אחרי שיהיו תאריך, שעה וכתובת.' }; }
    if (kind === 'thanks') { var t = msgOf('thanks'); return { steps: t ? [{ side: 'in', text: t.text, buttons: t.buttons, button_kinds: t.button_kinds, footer: t.footer }] : [], note: t ? '' : 'אין הודעת תודה בחבילה הזאת.' }; }
    return { steps: [] };
  }
  /* one row of the send schedule → the steps of its chat (or its call) and the note under it, from real state */
  var NOTE = {
    gift: ['כולל קישור מתנה (הוגדר)', 'קישור המתנה יישלח רק אם תוסיפו קישורי מתנה'],
    table: ['כולל מספר שולחן לאורחים ששובצו', 'מספר השולחן יישלח רק לאורחים ששובצו לשולחן']
  };
  var WHY = { 'not-in-plan': 'אין הודעת תודה בחבילה הזאת.', 'guest-name-hold': 'ההודעה הזאת מחכה לנוסח בלי שם האורח, ולכן אי אפשר להציג אותה עדיין.', 'no-template-text': 'ההודעה תוצג כאן אחרי שיהיו לאירוע תאריך, שעה וכתובת.', failed: 'לא הצלחנו לטעון את התצוגה, נסו שוב.' };
  function sendScene(p) {
    var notes = (p.notes || []).map(function (n) { return { key: n.key, on: !!n.on, text: (NOTE[n.key] || [])[n.on ? 0 : 1] || '' }; }).filter(function (n) { return n.text; });
    if (p.kind === 'call' && p.call) {
      var c = p.call, st = [{ side: 'cap', text: 'שיחת טלפון: כך שיר פותחת' }, { side: 'in', text: c.opening }, { side: 'out', text: 'כן, מגיעים', raw: true }];
      /* until Shir's prompt is updated she still asks on the phone, whatever the switch says: the board tells the truth */
      st.push({ side: 'cap', text: c.ask_seats ? 'שיר שואלת כמה יגיעו' : c.prompt_ready ? 'שיר לא שואלת כמה יגיעו: נרשם המספר שכתוב ברשומה' : 'בשיחות שיר עדיין שואלת כמה יגיעו; אם לא נאמר מספר, נרשם המספר שכתוב ברשומה' });
      (c.asks || []).forEach(function (a) { if (a.key === 'seats' || !a.text) return; st.push({ side: 'cap', text: 'ואז, לפי ההנחיה שהיא מקבלת:' }); st.push({ side: 'in', text: a.text }); });
      return { steps: st, notes: [], call: true, note: 'הדמיה של השיחה עם פרטי האירוע שלכם. שום שיחה לא יוצאת מכאן.' };
    }
    var ms = p.messages || [];
    var steps2 = ms.map(function (m) { var x = clone(m); x.side = 'in'; x.cap = ms.length > 1 ? (m.title || '') : ''; return x; });
    if (p.alt && ms.length) { var al = clone(p.alt); al.side = 'in'; al.cap = 'ההודעה עם הכפתורים של האירוע, נשלחת בנפרד על ידי הצוות'; steps2.push(al); }
    return { steps: steps2, notes: notes, note: ms.length ? '' : (WHY[p.why] || WHY.failed) };
  }
  /* the dialog and its player. load() → a promise of { steps, shir?, note?, notes? } */
  function openChat(o) {
    var d = dlg({ id: 'waHelp', title: o.title || 'איך זה עובד',
      html: '<div class="wa-chat" id="waChat" aria-live="polite"></div><div class="wa-under"><div id="waNotes" class="wa-notes"></div><p class="wa-shir" id="waShir" hidden></p><p class="jr-note" id="waNote" style="margin:0">הדמיה עם פרטי האירוע שלכם. שום דבר לא נשלח מכאן.</p></div>',
      foot: '<button type="button" class="ic-btn ic-btn-secondary" data-wr>ניגון מחדש</button><button type="button" class="ic-btn ic-btn-primary" data-wx>סגירה</button>',
      onClose: function () { timers.forEach(clearTimeout); } });
    var box = d.el, chat = box.querySelector('#waChat'), timers = [], reduce = false, sc = null;
    if (d.foot) d.foot.classList.add('wa-foot');
    if (d.body) d.body.classList.add('wa-body');
    if (o.titleRaw) { var h3 = box.querySelector('.ic-dlg-h h3'); if (h3) h3.setAttribute('data-noi18n', ''); }
    Object.keys(o.attrs || {}).forEach(function (k) { box.setAttribute(k, o.attrs[k]); });
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    box.addEventListener('click', function (e) { if (e.target.closest('[data-wx]')) d.close(); else if (e.target.closest('[data-wr]') && sc) play(); });
    function add(html) { chat.insertAdjacentHTML('beforeend', html); chat.scrollTop = chat.scrollHeight; return chat.lastElementChild; }
    function one(s2) {
      if (s2.cap) add('<div class="wa-cap">' + esc(s2.cap) + '</div>');
      if (s2.side === 'cap') return add('<div class="wa-cap">' + esc(s2.text) + '</div>');
      return add(bubbleFull(s2, s2.side));
    }
    function tap(el, s2) { if (el && s2.tap != null && s2.tap >= 0) { var b = el.querySelector('.wa-btns span[data-i="' + s2.tap + '"]'); if (b) b.classList.add('tap'); } }
    function play() {
      timers.forEach(clearTimeout); timers = []; chat.innerHTML = ''; box.removeAttribute('data-done');
      var list = sc.steps.filter(function (x) { return x && (x.text || x.side === 'cap'); });
      if (reduce) { list.forEach(function (x) { tap(one(x), x); }); box.setAttribute('data-done', '1'); return; }
      var t = 250;
      list.forEach(function (x, i) {
        if (x.side === 'in') { timers.push(setTimeout(function () { add('<div class="wa-dots" data-dots><i></i><i></i><i></i></div>'); }, t)); t += 650; }
        timers.push(setTimeout(function () { var dd = chat.querySelector('[data-dots]'); if (dd) dd.remove(); var el = one(x); if (x.tap != null && x.tap >= 0) timers.push(setTimeout(function () { tap(el, x); }, 550)); }, t));
        t += x.tap != null && x.tap >= 0 ? 1150 : 500;
        if (i === list.length - 1) timers.push(setTimeout(function () { box.setAttribute('data-done', '1'); }, t));
      });
      if (!list.length) box.setAttribute('data-done', '1');
    }
    chat.innerHTML = '<div class="wa-cap">טוען…</div>';
    o.load().then(function (res) {
      if (!box.isConnected) return;
      sc = res || { steps: [] };
      if (sc.call) chat.classList.add('wa-call');
      if (sc.shir) { var sh = box.querySelector('#waShir'); sh.hidden = false; sh.innerHTML = '<span>ובשיחה, שיר מקבלת את ההנחיה:</span> <b data-noi18n>' + esc(sc.shir) + '</b>'; }
      if (sc.notes && sc.notes.length) box.querySelector('#waNotes').innerHTML = sc.notes.map(function (n) { return '<p class="wa-note" data-note="' + esc(n.key) + '" data-on="' + (n.on ? '1' : '0') + '">' + IC(n.on ? 'check' : 'clock') + '<span>' + esc(n.text) + '</span></p>'; }).join('');
      if (sc.note) box.querySelector('#waNote').textContent = sc.note;
      play();
    });
    return d;
  }
  function openHelp(kind) {
    return openChat({ attrs: { 'data-kind': kind }, load: function () { return Promise.all([loadPV(), loadSend('invite')]).then(function () { return scene(kind); }); } });
  }
  /* one row of "לוח השליחות": exactly and only that send */
  function openSend(key, label) {
    return openChat({ title: label || 'תצוגת ההודעה', attrs: { 'data-kind': 'send', 'data-send': key }, load: function () { return loadSend(key).then(sendScene); } });
  }

  /* a short explanation behind a "?" (data-tip): the long paragraphs of the settings live here, not on the page */
  function tip(text) {
    var d = dlg({ id: 'tipPop', title: 'הסבר', html: '<p class="wa-shir" style="font-size:.9rem;color:var(--ink)"></p>', foot: '<button type="button" class="ic-btn ic-btn-primary" data-wx>סגירה</button>' });
    d.el.querySelector('.ic-dlg-b p').textContent = text;
    if (d.foot) d.foot.classList.add('wa-acts');
    d.el.addEventListener('click', function (e) { if (e.target.closest('[data-wx]')) d.close(); });
  }
  document.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var tp = t.closest('[data-tip]'); if (tp) { e.preventDefault(); if (tp.getAttribute('data-tip')) tip(tp.getAttribute('data-tip')); return; }
    var hb = t.closest('[data-help]'); if (hb && !hb.closest('#journeyBody') && live && S) { e.preventDefault(); openHelp(hb.getAttribute('data-help')); return; }
    /* a send row's body opens that send's preview; its own buttons ("שינוי תאריך", the results "i") are not inside it */
    var sr = t.closest('[data-send-pv]'); if (sr && live) { e.preventDefault(); openSend(sr.getAttribute('data-send-pv'), (sr.querySelector('.send-t') || sr).textContent.trim()); return; }
    var sb = t.closest('.ic-step [data-step]');
    if (sb) { var inp = sb.parentNode.querySelector('input'); if (!inp || inp.disabled) return; var v = (parseInt(inp.value, 10) || 0) + Number(sb.getAttribute('data-step')), mn = inp.min === '' ? -Infinity : Number(inp.min), mx = inp.max === '' ? Infinity : Number(inp.max);
      inp.value = String(Math.max(mn, Math.min(mx, v))); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var sr = e.target && e.target.matches && e.target.matches('[data-send-pv]') ? e.target : null; if (!sr || !live) return;
    e.preventDefault(); openSend(sr.getAttribute('data-send-pv'), (sr.querySelector('.send-t') || sr).textContent.trim());
  });

  /* the button under the invitation wording plays the same chat (before the page's older static popup can open) */
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('#pvBtn') : null;
    if (!b || !live || !S) return;
    e.preventDefault(); e.stopImmediatePropagation(); openHelp('flow');
  }, true);

  window.IshurModules = window.IshurMods = { tip: tip, render: render, controlsHtml: controlsHtml, summary: summary, openHelp: openHelp, openSend: openSend, renderGiftSwitches: renderGiftSwitches, sendPreviewOn: function () { return live; },
    state: function () { return { settings: S, draft: draft, journey: J(), preview: PV, sends: SPV }; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startSettings); else startSettings();
  if (B.data()) B.render();
})();
