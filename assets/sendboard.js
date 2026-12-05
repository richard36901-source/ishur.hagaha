/* ishur.io · send board renderer ("נשלחו מתוך כמה", Richard 01/11)
   One call: POST /api/send-board {admin_key, token?}. Until that route is
   deployed the page falls back to send-board.fixture.json (built from live
   data by worker/scripts/build-send-board-fixture.mjs) and says so on screen.
   Used by calendar.html (full) and admin.html "אירועים קרובים" (compact).
   IshurSendBoard.mount(el, { api: fn(path, body) → Promise<json|null>, compact, token }) */
(function () {
  'use strict';
  var CSS = '' +
    '.sbx{--sb-ok:var(--good,var(--ok,#2E7D5B));--sb-bad:var(--warn,#A8402F);--sb-gold:var(--gold,#B4884A);--sb-mute:var(--ink3,#7F8C86);--sb-rail:var(--rail,#F0EFE9);font-size:.86rem}' +
    'html[data-theme=dark] .sbx{--sb-ok:#7BC9A4;--sb-bad:#F08A8A;--sb-rail:#232A25}' +
    '.sbx .sb-note{font-size:.74rem;color:var(--sb-mute);background:var(--sb-rail);border-radius:10px;padding:.45rem .7rem;margin:0 0 .6rem}' +
    '.sbx .sb-note b{color:var(--ink,#1B2620)}' +
    '.sbx .sb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:.6rem}' +
    '.sbx .sb-ev{background:var(--card,#fff);border:1px solid var(--line,#E1E4DE);border-radius:14px;padding:.75rem .9rem}' +
    '.sbx .sb-evh{display:flex;justify-content:space-between;align-items:baseline;gap:.6rem;margin-bottom:.35rem}' +
    '.sbx .sb-evh .n{font-weight:600;font-size:.98rem}.sbx .sb-evh .d{font-size:.76rem;color:var(--sb-mute);white-space:nowrap}' +
    '.sbx .sb-row{border-top:1px solid var(--line,#E1E4DE);padding:.5rem 0 .45rem}' +
    '.sbx .sb-top{display:flex;align-items:baseline;gap:.5rem;flex-wrap:wrap}' +
    '.sbx .sb-type{font-weight:600;font-size:.84rem;min-width:7.5rem}' +
    '.sbx .sb-main{font-variant-numeric:tabular-nums;font-size:.84rem;flex:1}' +
    '.sbx .sb-main b{font-size:.98rem}' +
    '.sbx .sb-i{flex:none}' +
    '.sbx .sb-bar{display:flex;height:6px;border-radius:99px;overflow:hidden;background:var(--sb-rail);margin:.35rem 0 .3rem}' +
    '.sbx .sb-bar i{display:block;height:100%}' +
    '.sbx .sb-chips{display:flex;gap:.25rem;flex-wrap:wrap}' +
    '.sbx .sb-c{font-size:.7rem;padding:.08rem .5rem;border-radius:99px;background:var(--sb-rail);color:var(--ink2,#4E5C55);white-space:nowrap}' +
    '.sbx .sb-c.ok{background:rgba(46,125,91,.14);color:var(--sb-ok)}.sbx .sb-c.bad{background:rgba(168,64,47,.13);color:var(--sb-bad)}' +
    '.sbx .sb-c.wait{background:rgba(180,136,74,.16);color:#8A5A00}html[data-theme=dark] .sbx .sb-c.wait{color:#E3AA4C}' +
    '.sbx .sb-c.inf{border:1px dashed var(--sb-mute);background:transparent}' +
    '.sbx .sb-empty{color:var(--sb-mute);font-size:.82rem;padding:.6rem 0}' +
    /* 02/11 the cap panel */
    '.sbx .sb-cap{background:var(--card,#fff);border:1px solid var(--line,#E1E4DE);border-radius:14px;padding:.7rem .9rem;margin:0 0 .7rem}' +
    '.sbx .sb-cap.warn{border-color:var(--sb-bad);box-shadow:inset 0 0 0 1px var(--sb-bad)}' +
    '.sbx .sb-caph{display:flex;flex-wrap:wrap;gap:.3rem .8rem;align-items:baseline;font-variant-numeric:tabular-nums}.sbx .sb-caph b{font-size:1rem}' +
    '.sbx .sb-nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:.4rem;margin:.5rem 0}' +
    '.sbx .sb-num{background:var(--sb-rail);border-radius:10px;padding:.4rem .6rem;font-size:.78rem;font-variant-numeric:tabular-nums}.sbx .sb-num .ph{direction:ltr;unicode-bidi:embed;font-weight:600}' +
    '.sbx .sb-plan{width:100%;border-collapse:collapse;font-size:.78rem;font-variant-numeric:tabular-nums}.sbx .sb-plan td,.sbx .sb-plan th{padding:.25rem .3rem;border-top:1px solid var(--line,#E1E4DE);text-align:right}' +
    '.sbx .sb-plan tr.over td{color:var(--sb-bad);font-weight:600}.sbx .sb-alert{color:var(--sb-bad);font-weight:600;font-size:.8rem;margin:.3rem 0 0}' +
    /* the ⓘ sheet */
    '.sb-bg{z-index:90}.sb-sh{max-width:640px}.sb-sh header b{font-size:.98rem}' +
    '.sb-tabs{display:flex;gap:.3rem;flex-wrap:wrap;padding:.55rem 1rem;border-bottom:1px solid var(--line,#E1E4DE)}' +
    '.sb-list{overflow:auto;padding:.2rem 1rem 1rem;flex:1}' +
    '.sb-p{display:grid;grid-template-columns:1fr auto;gap:.1rem .6rem;padding:.45rem 0;border-bottom:1px solid var(--line,#E1E4DE);font-size:.82rem}' +
    '.sb-p .ph{direction:ltr;unicode-bidi:embed;font-variant-numeric:tabular-nums;color:var(--ink3,#7F8C86);font-size:.76rem}' +
    '.sb-p .w{grid-column:1/-1;font-size:.74rem;color:var(--ink2,#4E5C55)}.sb-p .t{font-size:.74rem;color:var(--ink3,#7F8C86);text-align:left;white-space:nowrap}' +
    '@media (max-width:600px){.sbx .sb-type{min-width:0;width:100%}}';
  /* 29/11: the info button, the people popup, its close and its tabs are the design language (assets/controls.css: .ic-help,
     .ic-dlg-bg / .ic-dlg / .ic-dlg-x, .ic-chip). A page that does not load controls.css yet keeps the old look below. */
  var LEGACY = '' +
    '.sbx .sb-i{font:inherit;border:1px solid var(--line,#E1E4DE);background:transparent;color:var(--ink2,#4E5C55);width:26px;height:26px;border-radius:50%;cursor:pointer;flex:none;font-size:.8rem;line-height:1}' +
    '.sbx .sb-i:hover,.sbx .sb-i:focus-visible{border-color:var(--sb-gold);outline:none}' +
    '.sb-bg{position:fixed;inset:0;background:rgba(15,46,34,.45);display:flex;align-items:center;justify-content:center;padding:1rem;z-index:90}' +
    '.sb-sh{background:var(--card,#fff);color:var(--ink,#1B2620);border:1px solid var(--line,#E1E4DE);border-radius:16px;width:100%;max-width:640px;max-height:84vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.3)}' +
    '.sb-sh header{display:flex;justify-content:space-between;align-items:center;gap:.6rem;padding:.8rem 1rem;border-bottom:1px solid var(--line,#E1E4DE)}' +
    '.sb-sh header b{font-size:.98rem}.sb-sh header button{border:none;background:var(--rail,#F0EFE9);color:inherit;width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:1rem}' +
    '.sb-tabs button{font:inherit;font-size:.74rem;padding:.2rem .6rem;border-radius:99px;border:1px solid var(--line,#E1E4DE);background:transparent;color:inherit;cursor:pointer}' +
    '.sb-tabs button[aria-pressed=true]{background:var(--ink,#1B2620);color:var(--card,#fff);border-color:var(--ink,#1B2620)}' +
    '@media (max-width:600px){.sb-sh{max-height:92vh}}';

  var BUCKETS = [
    ['delivered', 'נמסר, לא נקרא'], ['read', 'נמסר ונקרא'], ['no_status', 'נשלח, בלי סטטוס'], ['failed', 'נכשל'],
    ['pending', 'ממתין'], ['answered', 'ענו'], ['skipped', 'דילוג'], ['dropped', 'דולג (לא נשלח באיחור)'], ['unknown', 'לא ידוע']
  ];
  var FAIL_HE = { cap: 'תקרה', notwa: 'לא בוואטסאפ', blocked: 'חסם', experiment: 'ניסוי מטא', other: 'אחר' };
  var PEND_HE = { reopened: 'נפתח מחדש', hold: 'השהיה', cap: 'תקרה', window: 'חלון', scheduled: 'מתוכנן', queue: 'בתור' };
  var CODE_HE = { 131048: 'תקרת שליחה של מטא (Spam rate limit)', 131049: 'מטא עצרה — מגבלת שיווק לאורח', 131047: 'עברו 24 שעות — רק תבנית', 131042: 'בעיית תשלום בחשבון מטא', 130472: 'המספר בניסוי של מטא' };

  /* 02/11 (Richard): the cap, per number, and the next 3 days vs the room */
  function hm(ms) { if (!ms) return ''; var d = new Date(ms); return isNaN(d) ? '' : d.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); }
  /* when the send window is closed: the next time it opens (Sun-Thu 09:00-20:30, Fri 09:00-13:00), as Hebrew text */
  function nextOpenHe(now) {
    var DAYS = { Sun: 'ראשון', Mon: 'שני', Tue: 'שלישי', Wed: 'רביעי', Thu: 'חמישי', Fri: 'שישי', Sat: 'שבת' };
    var f = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
    function at(ms) { var o = {}; f.formatToParts(new Date(ms)).forEach(function (x) { o[x.type] = x.value; }); return { d: o.weekday, m: (Number(o.hour) % 24) * 60 + Number(o.minute) }; }
    var t0 = now || Date.now(), d0 = at(t0).d;
    for (var i = 0; i < 4 * 24 * 4; i++) {
      var a = at(t0 + i * 15 * 6e4);
      if (a.d !== 'Sat' && a.m >= 540 && a.m <= (a.d === 'Fri' ? 780 : 1230)) return (a.d === d0 && i < 96 ? 'היום' : 'יום ' + DAYS[a.d]) + ' 09:00';
    }
    return '';
  }
  function closedOf(d) {
    var g = (d && d.gates) || {};
    if (g.paused) return { he: 'כל השליחות מושהות', st: 'מושהה' };
    if (g.window && g.window.open === false) {
      var nx = nextOpenHe(), why = { shabbat: 'שבת', 'friday-window': 'שישי אחרי 13:00', hours: 'מחוץ לשעות השליחה' }[g.window.why] || 'חלון השליחה סגור';
      return { he: why + ' · לא יוצא עכשיו' + (nx ? ' · יוצא מ' + nx : ''), st: nx ? 'יוצא ' + nx : 'ממתין לחלון השליחה', nx: nx };
    }
    return null;
  }
  function capHtml(c, closed) {
    if (!c) return '';
    var scope = c.scope === 'number' ? 'לכל מספר בנפרד' : 'משותפת לכל המספרים (תיק עסקי אחד)';
    var nums = (c.numbers || []).map(function (n) {
      return '<div class="sb-num"><span class="ph">' + esc(n.label || n.id) + '</span> · ' + esc(n.tier || 'דרגה לא ידועה') + ' (' + n.limit + ')<br>' +
        'היום ' + n.day_used + ' · 24 שעות ' + n.rolling_used + ' · נשאר <b>' + n.remaining + '</b>' +
        (n.held ? '<br><span style="color:var(--sb-bad)">בתקרה' + (n.held_until ? ' עד ' + esc(hm(n.held_until)) : ' (עד שמטא תשחרר)') + '</span>' : '') +
        (n.frees_at ? '<br><span style="color:var(--sb-mute)">המקום הבא מתפנה ' + esc(hm(n.frees_at)) + '</span>' : '') + '</div>';
    }).join('');
    /* a Saturday sends nothing: its planned count moves to the next day's row, and that row is checked against its room again */
    var carry = 0, rows = (c.plan || []).map(function (d, i) {
      var sat = new Date(d.day + 'T12:00:00Z').getUTCDay() === 6;
      if (sat) { carry += d.planned; return '<tr><td>' + dmy(d.day) + '</td><td>' + d.planned + '</td><td>·</td><td>שבת · לא יוצא' + (d.planned ? ', עובר ליום ראשון' : '') + '</td></tr>'; }
      var got = carry, planned = d.planned + got, over = planned > d.capacity; carry = 0;
      return '<tr class="' + (over ? 'over' : '') + '"><td>' + dmy(d.day) + '</td><td>' + planned + (got ? ' <span style="color:var(--sb-mute)">(' + got + ' מהשבת)</span>' : '') + '</td><td>' + d.capacity + '</td><td>' +
        (over ? 'חסרים ' + (planned - d.capacity) + ' — יחכו בתור' : (closed && i === 0 && planned) ? esc(closed.st) : 'נכנס') + '</td></tr>';
    }).join('');
    return '<div class="sb-cap' + (c.warning ? ' warn' : '') + '"><div class="sb-caph"><b>תקרת שליחה לאורחים</b><span>נשארו <b>' + c.remaining + '</b> מתוך ' + c.limit + ' · נוצלו ' + c.used + ' ב-24 שעות</span><span style="color:var(--sb-mute);font-size:.74rem">' + scope + '</span></div>' +
      '<div class="sb-nums">' + nums + '</div>' +
      '<table class="sb-plan"><thead><tr><th>יום</th><th>מתוכנן</th><th>מקום</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' +
      (c.warning ? '<p class="sb-alert">⚠ מתוכנן יותר ממה שנכנס בתקרה. המערכת לא תשלח מעבר — השאר נשאר בתור ויוצא כשמתפנה מקום.</p>' : '') + '</div>';
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function ph(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('972') === 0) { var l = '0' + d.slice(3); return l.length === 10 ? l.slice(0, 3) + '-' + l.slice(3, 6) + '-' + l.slice(6) : l; } return d; }
  function when(ts) { if (!ts) return ''; var d = new Date(ts); return isNaN(d) ? '' : d.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); }
  function dmy(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; }
  function injectCss() { if (document.getElementById('sbx-css')) return; var s = document.createElement('style'); s.id = 'sbx-css'; s.textContent = CSS + (document.querySelector('link[href*="controls.css"]') ? '' : LEGACY); document.head.appendChild(s); }
  /* pages without their own night switch follow the OS, same rule as admin.html:499 */
  function themeFromOs() {
    if (document.documentElement.getAttribute('data-theme')) return;
    var t = null; try { t = localStorage.getItem('ishur_theme'); } catch (e) {}
    if (!t && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) t = 'dark';
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  }

  function rowHtml(ev, t, ei, ti, simple) {
    var Z = ev.invited, X = t.delivered, Y = t.sent;
    var pct = function (n) { return Z ? Math.max(0, Math.min(100, n / Z * 100)) : 0; };
    /* 16/11 Richard: inside a client's popup only the progress of each send — one line, one bar; the full breakdown stays behind the ⓘ */
    if (simple) {
      var A = t.audience || Z, p2 = function (n) { return A ? Math.max(0, Math.min(100, n / A * 100)) : 0; };
      var state = !Y && t.pending.total ? 'מתוכנן' + (t.due ? ' ל-' + dmy(t.due) : '') : !Y ? 'עוד לא יצא' : 'נמסרו <b>' + X + '</b> מתוך <b>' + A + '</b>' + (t.failed.total ? ' · ' + t.failed.total + ' נכשלו' : '');
      return '<div class="sb-row sb-s"><div class="sb-top"><span class="sb-type">' + esc(t.he) + '</span><span class="sb-main">' + state + '</span>' +
        (t.people ? '<button type="button" class="sb-i ic-help" data-e="' + ei + '" data-t="' + ti + '" aria-label="פירוט · ' + esc(t.he) + '">ⓘ</button>' : '') + '</div>' +
        '<div class="sb-bar" aria-hidden="true"><i style="width:' + p2(X) + '%;background:var(--sb-ok)"></i><i style="width:' + p2(t.failed.total) + '%;background:var(--sb-bad)"></i></div></div>';
    }
    var bar = '<div class="sb-bar" aria-hidden="true">' +
      '<i style="width:' + pct(t.read) + '%;background:var(--sb-ok)"></i>' +
      '<i style="width:' + pct(X - t.read) + '%;background:var(--sb-ok);opacity:.55"></i>' +
      '<i style="width:' + pct(t.no_status) + '%;background:var(--sb-gold)"></i>' +
      '<i style="width:' + pct(t.failed.total) + '%;background:var(--sb-bad)"></i>' +
      '<i style="width:' + pct(t.pending.reopened) + '%;background:var(--sb-gold);opacity:.45"></i></div>';
    var chips = [];
    chips.push('<span class="sb-c ok">נמסר ' + X + '</span>');
    chips.push('<span class="sb-c ok">נקרא ' + t.read + '</span>');
    if (t.no_status) chips.push('<span class="sb-c">בלי סטטוס ' + t.no_status + '</span>');
    if (t.failed.total) {
      var parts = Object.keys(FAIL_HE).filter(function (k) { return t.failed[k]; }).map(function (k) { return FAIL_HE[k] + ' ' + t.failed[k]; });
      chips.push('<span class="sb-c bad">נכשל ' + t.failed.total + ' · ' + parts.join(' · ') + '</span>');
      /* 02/11: by Meta code — the five Richard named always first */
      var codes = t.failed.codes || {}, named = ['131048', '131049', '131047', '131042', '130472'];
      named.forEach(function (c) { if (codes[c]) chips.push('<span class="sb-c bad" title="' + esc(CODE_HE[c] || '') + '">' + c + ' ×' + codes[c] + '</span>'); });
      var rest = Object.keys(codes).filter(function (c) { return named.indexOf(c) < 0; }).reduce(function (n, c) { return n + codes[c]; }, 0);
      if (rest) chips.push('<span class="sb-c bad" title="' + esc(Object.keys(codes).filter(function (c) { return named.indexOf(c) < 0; }).join(', ')) + '">קודים אחרים ×' + rest + '</span>');
    } else chips.push('<span class="sb-c">נכשל 0</span>');
    if (t.pending.total) {
      var pp = Object.keys(PEND_HE).filter(function (k) { return t.pending[k]; }).map(function (k) { return PEND_HE[k] + ' ' + t.pending[k] + (k === 'scheduled' && t.due ? ' (' + dmy(t.due) + ')' : ''); });
      chips.push('<span class="sb-c wait">ממתין ' + t.pending.total + ' · ' + pp.join(' · ') + '</span>');
    }
    chips.push('<span class="sb-c">ענו ' + t.answered + '</span>');
    if (t.due) chips.push('<span class="sb-c" title="מועד השליחה המתוכנן">מועד ' + dmy(t.due) + '</span>');
    if (t.skipped) chips.push('<span class="sb-c">דילוג ' + t.skipped + '</span>');
    if (t.dropped) chips.push('<span class="sb-c inf" title="יום-לפני שלא יצא עד יום האירוע — לא נשלח באיחור; האורח מקבל רק את הודעת יום האירוע">דולג ' + t.dropped + '</span>');
    if (t.unknown) chips.push('<span class="sb-c inf" title="נשלח לפני שיומן הביקורת התחיל, או מחוץ לחלון — אין נתון מסירה">לא ידוע ' + t.unknown + '</span>');
    if (t.inferred) chips.push('<span class="sb-c inf" title="בלי סמני KV: נפתח-מחדש מול נכשל-סופי הוסק מכללי הקוד">' + t.inferred + ' מוסקים</span>');
    var aud = t.audience !== Z ? ' <span style="color:var(--sb-mute);font-size:.74rem">(קהל ההודעה: ' + t.audience + ')</span>' : '';
    return '<div class="sb-row"><div class="sb-top"><span class="sb-type">' + esc(t.he) + '</span>' +
      '<span class="sb-main">נמסרו <b>' + X + '</b> / נשלחו <b>' + Y + '</b> / מתוך <b>' + Z + '</b> מוזמנים' + aud + '</span>' +
      (t.people ? '<button type="button" class="sb-i ic-help" data-e="' + ei + '" data-t="' + ti + '" aria-label="מי בכל קבוצה · ' + esc(t.he) + '">ⓘ</button>' : '') +
      '</div>' + bar + '<div class="sb-chips">' + chips.join('') + '</div></div>';
  }

  function sheet(ev, t) {
    var bg = document.createElement('div'); bg.className = 'sb-bg ic-dlg-bg';
    var first = BUCKETS.filter(function (b) { return (t.people[b[0]] || []).length; })[0];
    var cur = first ? first[0] : 'delivered';
    bg.innerHTML = '<div class="sb-sh ic-dlg ic-dlg-wide" role="dialog" aria-modal="true" aria-label="' + esc(ev.name + ' · ' + t.he) + '">' +
      '<header class="ic-dlg-h"><b>' + esc(ev.name) + ' · ' + esc(t.he) + '</b><button type="button" class="ic-dlg-x" aria-label="סגירה">✕</button></header>' +
      '<div class="sb-tabs">' + BUCKETS.map(function (b) { var n = (t.people[b[0]] || []).length; return n ? '<button type="button" class="ic-chip" data-b="' + b[0] + '" aria-pressed="' + (b[0] === cur) + '">' + b[1] + ' ' + n + '</button>' : ''; }).join('') + '</div>' +
      '<div class="sb-list"></div></div>';
    function paint() {
      var list = (t.people[cur] || []).slice().sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
      bg.querySelector('.sb-list').innerHTML = list.length ? list.map(function (p) {
        var why = p.code ? p.code + ' · ' + (p.why || '') : (p.reason_he || p.why || (p.rsvp ? 'תשובה: ' + p.rsvp : ''));
        if (p.reason_he && p.code) why = p.reason_he + ' · ' + p.code + ' · ' + (p.why || '');
        return '<div class="sb-p"><div><b>' + esc(p.name || 'ללא שם') + '</b> <span class="ph">' + ph(p.phone) + '</span></div>' +
          '<div class="t">' + esc(when(p.at)) + (p.number ? ' · מ-' + esc(p.number) : '') + (p.src === 'kv' ? ' · KV' : '') + '</div>' +
          (why ? '<div class="w">' + esc(why) + '</div>' : '') + '</div>';
      }).join('') : '<p class="sb-empty">אין אף אחד בקבוצה הזו.</p>';
    }
    function close() { bg.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    bg.addEventListener('click', function (e) {
      if (e.target === bg || e.target.closest('header button')) return close();
      var b = e.target.closest('.sb-tabs button'); if (!b) return;
      cur = b.dataset.b; bg.querySelectorAll('.sb-tabs button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); paint();
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg); paint();
    var x = bg.querySelector('header button'); if (x) x.focus();
  }

  /* 09/11 (Richard): send priority, the same order the worker uses — events today,
     then tomorrow's day-before, then waves 1–2, then the rest. Exact counts, which of
     them fit in the room left now, what is frozen, and what is due in the next 7 days. */
  function addDays(iso, n) { var t = Date.parse(iso + 'T12:00:00Z'); return new Date(t + n * 864e5).toISOString().slice(0, 10); }
  function priorityHtml(d) {
    var closed = closedOf(d);
    var today = d.today || new Date().toISOString().slice(0, 10), tomorrow = addDays(today, 1), week = addDays(today, 7);
    var items = [], frozen = [], future = [];
    (d.events || []).forEach(function (ev) {
      if (!ev.date || ev.date < today) return;
      (ev.types || []).forEach(function (t) {
        var p = t.pending || {}, total = p.total || 0; if (!total) return;
        var hold = (p.hold || 0) + (ev.held ? total - (p.hold || 0) - (p.scheduled || 0) : 0);
        var tier = 0, why = '';
        if ((t.key === 'eventday' || t.key === 'table') && ev.date === today) { tier = 1; why = 'האירוע היום'; }
        else if (t.key === 'daybefore' && ev.date === tomorrow) { tier = 2; why = 'האירוע מחר'; }
        else if ((t.key === 'w1' || t.key === 'w2' || t.key === 'w3') && ev.date <= today) { return; }   /* no invitation on the event day itself */
        else if (t.due && t.due <= today && (t.key === 'w1' || t.key === 'w2')) { tier = 3; why = t.key === 'w1' ? 'גל ראשון' : 'גל שני'; }
        else if (t.due && t.due <= today && t.key !== 'eventday' && t.key !== 'table' && t.key !== 'daybefore') { tier = 4; why = 'שאר השליחות'; }
        var n = Math.max(0, total - hold - (tier ? 0 : (p.scheduled || 0)));
        if ((ev.held || hold) && (ev.held ? total - (p.scheduled || 0) : hold) > 0) frozen.push({ ev: ev, t: t, n: ev.held ? total - (p.scheduled || 0) : hold });
        if (tier && n && !ev.held) items.push({ tier: tier, why: why, ev: ev, t: t, n: n });
        else if (!tier && t.due && t.due > today && t.due <= week && (p.scheduled || 0) && !ev.held) future.push({ ev: ev, t: t, n: p.scheduled, due: t.due });
      });
    });
    items.sort(function (a, b) { return a.tier - b.tier || (a.ev.date < b.ev.date ? -1 : a.ev.date > b.ev.date ? 1 : 0); });
    var c = d.cap || {}, room = Math.max(0, Number(c.remaining) || 0), cum = 0;
    var frees = (c.numbers || []).map(function (x) { return x.frees_at; }).filter(Boolean).sort()[0];
    var rows = items.map(function (it, i) {
      cum += it.n; var fits = cum <= room, part = !fits && cum - it.n < room;
      var st = closed ? '<span class="sb-c wait">' + esc(closed.st) + '</span>' : fits ? '<span class="sb-c ok">יוצא עכשיו</span>' : part ? '<span class="sb-c wait">' + (room - (cum - it.n)) + ' עכשיו, ' + (cum - room) + ' כשיתפנה מקום</span>' : '<span class="sb-c wait">ממתין למקום' + (frees ? ' · מתפנה ' + esc(hm(frees)) : '') + '</span>';
      return '<tr><td><b>' + (i + 1) + '</b></td><td>' + esc(it.ev.name) + '<br><span style="color:var(--sb-mute)">' + dmy(it.ev.date) + ' · ' + esc(it.why) + '</span></td><td>' + esc(it.t.he) + '</td><td><b>' + it.n + '</b></td><td>' + st + '</td></tr>';
    }).join('');
    var total = items.reduce(function (a, x) { return a + x.n; }, 0);
    var head = closed ? '<div class="sb-caph"><b>סדר עדיפות לשליחה</b><span>' + esc(closed.he) + ' · ממתינות <b>' + total + '</b></span></div>' : ('<div class="sb-caph"><b>סדר עדיפות לשליחה · היום</b><span>ממתינות <b>' + total + '</b> · מקום פנוי עכשיו <b>' + room + '</b>' + (total > room && frees ? ' · המקום הבא מתפנה ' + esc(hm(frees)) : '') + '</span></div>');
    var body = rows ? '<table class="sb-plan"><thead><tr><th>#</th><th>אירוע</th><th>מה</th><th>כמה</th><th>מצב</th></tr></thead><tbody>' + rows + '</tbody></table>' : '<p class="sb-empty">אין שליחות שממתינות היום.</p>';
    var fr = frozen.length ? '<p class="sb-note" style="margin:.5rem 0 0"><b>מוקפאים (לא יוצאים עד שחרור):</b> ' + frozen.map(function (x) { return esc(x.ev.name) + ' · ' + esc(x.t.he) + ' ' + x.n; }).join(' · ') + '</p>' : '';
    future.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
    var fu = future.length ? '<p class="sb-note" style="margin:.4rem 0 0"><b>ב-7 הימים הקרובים:</b> ' + future.map(function (x) { return dmy(x.due) + ' ' + esc(x.ev.name) + ' · ' + esc(x.t.he) + ' ' + x.n; }).join(' · ') + '</p>' : '';
    return '<div class="sb-cap">' + head + body + fr + fu + '<p class="sb-note" style="margin:.4rem 0 0">הסדר: אירוע היום → יום-לפני לאירוע של מחר → גל 1 וגל 2 → שאר השליחות. אותו סדר שהמערכת עובדת לפיו.</p></div>';
  }

  function render(el, d, opt) {
    var evs = (d.events || []).filter(function (e) { return e.types && e.types.length; });
    if (opt.token) evs = evs.filter(function (e) { return e.token === opt.token || e.short === String(opt.token).slice(0, 8); });
    var note = '';
    if (d.__fixture) note = '<p class="sb-note"><b>נתוני דוגמה</b> · הנתיב /api/send-board עוד לא פרוס, אז מוצג קובץ שנבנה מנתונים חיים ב-' + esc(when(d.fixture && d.fixture.built_at)) + '. ' + esc((d.fixture && d.fixture.note) || '') + '</p>';
    else note = '<p class="sb-note">מקור: סטטוסי מסירה של מטא (wa_status) מול ההודעות שיצאו (wa_out), לפי מזהה ההודעה · ' + esc(d.window_days || '') + ' ימי יומן' + (d.cached ? ' · מהמטמון' : '') + ' · עודכן ' + esc(when(d.generated_at)) + '</p>';
    /* 16/11: the order of sends and the cap live under שליחות ושיחות (only: 'plan'); a client's popup shows only that client's progress (simple) */
    if (opt.only === 'plan') { el.innerHTML = priorityHtml(d) + capHtml(d.cap, closedOf(d)); return; }
    if (opt.simple) note = '';
    else { if (!opt.token) note += priorityHtml(d); note += capHtml(d.cap, closedOf(d)); }
    /* 03/11: linked sub-events (שבת חתן): one message type each, own markers */
    var subs = (d.subevents || []).filter(function (x) { return !opt.token || x.token.slice(0, 8) === String(opt.token).slice(0, 8) || x.parent.slice(0, 8) === String(opt.token).slice(0, 8); });
    var subHtml = subs.length ? '<div class="sb-grid">' + subs.map(function (x) {
      return '<div class="sb-ev"><div class="sb-evh"><span class="n">' + esc(x.name) + ' · תת-אירוע</span><span class="d">' + esc(x.template) + ' · אורח ' + esc(x.parent.slice(0, 8)) + '</span></div>' +
        x.types.map(function (t) { return '<p class="sb-note"><b>' + esc(t.he) + '</b> · נשלחו ' + t.sent + ' מתוך ' + t.invited + ' · נמסרו ' + t.delivered + ' · נקראו ' + t.read + ' · נכשלו ' + t.failed + ' · ממתינים ' + t.pending + ' · ענו ' + t.replied + (x.empty_phone_rows ? ' · <span style="color:var(--sb-bad)">' + x.empty_phone_rows + ' שורות בלי טלפון</span>' : '') + '</p>'; }).join('') + '</div>';
    }).join('') + '</div>' : '';
    if (!evs.length) { el.innerHTML = note + (subHtml || '<p class="sb-empty">' + (opt.simple ? 'עוד לא יצאו שליחות לאירוע הזה.' : 'אין אירועים פעילים עם שליחות.') + '</p>'); return; }
    el.innerHTML = note + subHtml + '<div class="sb-grid">' + evs.map(function (ev, ei) {
      var types = opt.compact ? ev.types.filter(function (t) { return t.sent || t.pending.reopened || t.pending.queue || t.pending.window || t.pending.cap || t.pending.hold; }) : ev.types;
      if (opt.compact && !types.length) types = ev.types.slice(0, 1);
      return '<div class="sb-ev" data-tok="' + esc(ev.short) + '">' + (opt.simple ? '' : '<div class="sb-evh"><span class="n">' + esc(ev.name) + (ev.held ? ' · <span style="color:var(--sb-bad)">בהשהיה</span>' : '') + '</span><span class="d">' + dmy(ev.date) + ' · ' + ev.invited + ' מוזמנים</span></div>') +
        types.map(function (t) { return rowHtml(ev, t, ei, ev.types.indexOf(t), opt.simple); }).join('') + '</div>';
    }).join('') + '</div>';
    el.onclick = function (e) {
      var b = e.target.closest('.sb-i'); if (!b) return;
      var ev = evs[Number(b.dataset.e)], t = ev.types[Number(b.dataset.t)];
      sheet(ev, t);
    };
  }

  function mount(el, opt) {
    opt = opt || {}; injectCss(); themeFromOs();
    el.classList.add('sbx');
    el.innerHTML = '<p class="sb-empty">טוען את לוח המסירה…</p>';
    /* the popup of one client reads the shared board (one 5-minute cache for everybody) and shows only its own event */
    var body = opt.token && !opt.simple ? { token: opt.token } : {};
    if (opt.simple || opt.only) el.innerHTML = '<p class="sb-empty">טוען. בפעם הראשונה זה לוקח עד דקה וחצי, אחר כך מיידי.</p>';
    function fixture() {
      return fetch((opt.fixtureUrl || 'send-board.fixture.json') + '?v=1', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (d) d.__fixture = true; return d; });
    }
    return Promise.resolve(opt.api('send-board', body)).catch(function () { return null; })
      .then(function (d) { return d && d.ok && d.events ? d : fixture(); })
      .then(function (d) { if (!d) { el.innerHTML = '<p class="sb-empty">לוח המסירה לא נטען.</p>'; return; } render(el, d, opt); return d; })
      .catch(function () { el.innerHTML = '<p class="sb-empty">לוח המסירה לא נטען.</p>'; });
  }
  window.IshurSendBoard = { mount: mount };
})();
