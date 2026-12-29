/* ============================================================================
   ishur.io · assets/crew.js · the staff page (crew.html), 04/12/2026
   ----------------------------------------------------------------------------
   One page for the four roles. The server (worker/crew.js) decides who is asking
   and what she may see; this file only draws what came back: the tabs are
   me.screens, the buttons are me.can. Nothing here is a permission check.
     hostess   crew.html?s=<her personal link id>   (the same id as staff.html)
     team      the back-office session in localStorage (ishur_calls_key)
   Screens: week · avail · hours · calendar · team · settings  (location.hash)
   No answer is kept in the browser (pay data stays on the server).
   ========================================================================== */
(function () {
  'use strict';
  var CFG = window.ISHUR_CONFIG || {}, $ = function (id) { return document.getElementById(id); };
  var sid = ((location.search.match(/[?&]s=([0-9a-f]{24})(?:&|$)/i) || [])[1] || '').toLowerCase();
  var key = ''; try { key = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
  var API = CFG.endpoint ? CFG.endpoint('crew') : '/api/crew';
  var DOC_API = API.replace(/\/api\/crew$/, '/api/crew-doc');
  var S = { me: null, today: '', view: '', arg: '', month: '', calFrom: '', calMode: 'week', calKind: 'rep', events: null, seq: 0 };
  var DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'], DAY1 = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  var MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  var TABS = { week: ['השבוע', 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4'], avail: ['זמינות', 'M5 12l4 4 10-10'], hours: ['שעות ושכר', 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z'],
    calendar: ['שיבוץ', 'M4 5h16v15H4zM4 9h16M9 13h2M13 13h2M9 16h2'], attend: ['נוכחות', 'M9 12l2 2 4-4M12 3a9 9 0 100 18 9 9 0 000-18z'], team: ['צוות', 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 19c0-3 3-5 6-5s6 2 6 5M17 11a2.5 2.5 0 100-5M21 19c0-2-1.5-3.6-4-4.4'], settings: ['הגדרות', 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4'] };
  var FLAG = { overlap: 'כבר משובצת בשעות האלה', shabbat: 'שבת או שישי אחרי 13:00', holiday: 'חג או ערב חג', unavailable: 'סומן "לא זמינה"', 'same-day': 'אירוע נוסף באותו יום' };
  var SOFT = { closed: 'המוקד סגור עכשיו. פתוח שוב ביום ראשון.', 'bad-hours': 'שעת הסיום צריכה להיות אחרי שעת ההתחלה', 'too-long': 'משמרת עד 12 שעות', 'past-date': 'אפשר לשנות רק מהיום והלאה', 'bad-date': 'צריך לבחור תאריך', 'bad-range': 'צריך שעת התחלה ושעת סיום', 'reason-required': 'צריך לכתוב סיבה לתיקון', future: 'אי אפשר לדווח שעות שעוד לא היו', 'unknown-shift': 'המשמרת כבר לא קיימת, רעננו', 'unknown-person': 'האדם הזה כבר לא ברשימה', 'too-many': 'יותר מדי תאריכים, מוחקים ישנים קודם', 'no-rate': 'קודם מגדירים לה תעריף, במסך הצוות', 'nothing-to-pay': 'אין סכום לתשלום בחודש הזה', 'not-in-payroll': 'בעלים לא מקבלים שכר מכאן', 'not-bought': 'האירוע הזה לא הזמין דיילות' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function first(n) { return String(n || '').split(' ')[0]; }
  function dm(date) { return date.slice(8, 10) + '/' + date.slice(5, 7); }
  function dowOf(date) { var p = date.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); }
  function addDays(date, n) { var p = date.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10); }
  function hmTs(ts) { return new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); }
  function num(n) { return (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('he-IL'); }
  /* hours as people say them: "32 שעות 41 דקות" (Richard 05/12/26) */
  function hparts(n) { var m = Math.round((Number(n) || 0) * 60); return [Math.floor(m / 60), m % 60]; }
  function hrs(n) { var p = hparts(n), sm = function (t) { return '<small>' + t + '</small>'; };
    if (!p[0] && !p[1]) return '0 ' + sm('שעות');
    return (p[0] ? (p[0] === 1 ? sm('שעה') : p[0].toLocaleString('he-IL') + ' ' + sm('שעות')) : '') + (p[0] && p[1] ? ' ' : '') + (p[1] ? (p[1] === 1 ? sm('דקה') : p[1] + ' ' + sm('דקות')) : ''); }
  function hclock(n) { var p = hparts(n); return p[0] + ':' + (p[1] < 10 ? '0' : '') + p[1]; }
  function ils(n) { return '₪' + (Math.round(Number(n) || 0)).toLocaleString('he-IL'); }
  function monthHe(m) { return MONTHS[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4); }
  function monthAdd(m, n) { var y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n; return new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7); }
  function fmtPhone(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('972') === 0) { var l = '0' + d.slice(3); return l.length === 10 ? l.slice(0, 3) + '-' + l.slice(3, 6) + '-' + l.slice(6) : l; } return d; }
  function can(a) { return !!(S.me && S.me.can && S.me.can.indexOf(a) >= 0); }
  function span(s) { return s.from && s.to ? s.from + '–' + s.to : s.from || ''; }
  function flagsHe(f) { return (f || []).map(function (x) { return FLAG[x] || ''; }).filter(Boolean).join(' · '); }

  var toastT = null;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2600); }

  /* → the answer, or {ok:false, status} when nothing came back */
  function api(body) {
    body = body || {}; if (sid) body.s = sid; else body.admin_key = key;
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
      return r.json().then(function (j) { if (j && typeof j === 'object') { j.status = r.status; return j; } return { ok: false, status: r.status }; }, function () { return { ok: false, status: r.status }; });
    }).catch(function () { return { ok: false, status: 0 }; });
  }
  /* one request per tap: the button is off until the real answer lands */
  function busy(btn, p) { if (btn) { if (btn.disabled) return Promise.resolve(null); btn.disabled = true; } return p.then(function (j) { if (btn) btn.disabled = false; return j; }); }
  function said(j) { if (!j || j.ok) return false; if (j.error && SOFT[j.error]) toast(SOFT[j.error]); else toast('לא נשמר כרגע, נסו שוב'); return true; }

  /* ── frame ── */
  function skeleton() { $('view').innerHTML = '<div class="sk" style="height:2rem;width:45%"></div><div class="sk" style="height:6rem"></div><div class="sk" style="height:3.4rem"></div><div class="sk" style="height:3.4rem"></div><div class="sk" style="height:3.4rem"></div>'; }
  function gate() { $('app').hidden = true; $('gate').hidden = false; $('gateT').innerHTML = sid ? 'הקישור לא מזוהה. בקשו מאיתנו קישור חדש.' : 'נדרשת כניסה. <a class="link" href="/next/login.html?back=' + (/^\/next\//.test(location.pathname) ? '%2Fnext%2Fcrew.html' : '%2Fcrew.html') + '">לכניסה</a>'; }   /* 22/12 the back-office copy (/next/crew.html) comes back to itself, so the installed app stays inside its own area */
  function frame(j) {
    S.me = j.me; S.today = j.today;
    /* 22/12 /next/crew.html is the back-office door (owner, manager). Anyone else gets the staff's own address, with its own home-screen app, as before */
    if (/^\/next\//.test(location.pathname) && j.me.role !== 'owner' && j.me.role !== 'manager') { location.replace('/crew.html' + location.search + location.hash); return; }
    $('meName').textContent = j.me.name || ''; $('meRole').textContent = j.me.role_he || '';
    /* 05/12 Richard: for him and Shalev this is a back-office page like the others: the same rail and top row (no rail for a rep or a hostess) */
    if (!sid && (j.me.role === 'owner' || j.me.role === 'manager') && !document.getElementById('cwBar')) { document.documentElement.classList.add('cw-adm'); var sb = document.createElement('script'), bl = document.querySelector('link[rel="cw-bar"]'); sb.id = 'cwBar'; sb.src = (bl && bl.getAttribute('href')) || '/next/assets/adminbar.js';   /* 29/12 the stamped address the page carries */
      sb.onerror = function () { document.documentElement.classList.remove('cw-adm'); };   /* no bar = her own tabs come back, never a page with no way around */
      document.head.appendChild(sb); }
    /* 29/12 evening, Richard: inside the back office the top row "צוות" is the only row; the settings sit behind a small gear */
    var gr = $('gearRow'); if (gr) { gr.hidden = (j.me.screens || []).indexOf('settings') < 0; var ga = gr.querySelector('a'); if (S.view === 'settings') ga.setAttribute('aria-current', 'page'); else ga.removeAttribute('aria-current'); }
    var tabs = j.me.screens || [];
    $('tabs').innerHTML = tabs.map(function (v) { var t = TABS[v]; return '<a href="#' + v + '" data-tab="' + v + '"' + (v === S.view ? ' aria-current="page"' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + t[1] + '"/></svg><span>' + t[0] + '</span></a>'; }).join('');
    $('tabs').hidden = tabs.length < 2; $('app').hidden = false; $('gate').hidden = true;
  }
  function parseHash() { var h = (location.hash || '').replace(/^#/, ''), i = h.indexOf(':'); return { view: i < 0 ? h : h.slice(0, i), arg: i < 0 ? '' : h.slice(i + 1) }; }
  function go() {
    var h = parseHash(); S.view = TABS[h.view] ? h.view : 'week'; S.arg = h.arg;
    S.sum = null;   /* the month's numbers are read again whenever she comes back to a screen */
    if (S.me && S.me.screens.indexOf(S.view) < 0 && !(S.view === 'avail' && S.arg && can('avail.any'))) { S.view = S.me.screens[0] || 'week'; S.arg = ''; }
    load(true);
  }
  function readBody() {
    var b = { action: 'read', view: S.view };
    if (S.view === 'avail' && S.arg) b.pid = S.arg;
    if (S.view === 'hours' && S.month) b.month = S.month;
    if (S.view === 'calendar' && S.calFrom) { b.from = S.calFrom; b.to = addDays(S.calFrom, S.calMode === 'month' ? 41 : 6); }
    if (S.view === 'attend' && S.attFrom) b.from = S.attFrom;
    if (S.view === 'team') { b.from = S.today || undefined; b.to = S.today || undefined; }
    return b;
  }
  function load(withSkeleton) {
    var seq = ++S.seq; if (withSkeleton) skeleton();
    return api(readBody()).then(function (j) {
      if (seq !== S.seq) return;
      if (!j.ok) {
        if (j.status === 403 && S.view !== 'week') { location.hash = '#week'; return; }   /* a screen that is not hers: back to her week */
        if (j.status === 403) return gate();
        $('view').innerHTML = '<div class="card"><p>הדף לא נטען כרגע.</p><div class="acts"><button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="reload">לנסות שוב</button></div></div>'; return;
      }
      frame(j); paint(j);
    });
  }
  function paint(j) {
    var v = $('view');
    v.innerHTML = (VIEWS[j.view] || weekView)(j);
    S.last = j;
    if ((j.view === 'calendar' || j.view === 'week') && can('shift.assign') && key && S.events === null) loadEvents();
    if (j.view === 'week' && S.sum == null) loadSum();
  }

  /* ── השבוע ── */
  function tile(k, v, s, href, cls) { var t = href ? 'a' : 'div'; return '<' + t + ' class="tile' + (cls ? ' ' + cls : '') + '"' + (href ? ' href="' + href + '"' : '') + '><div class="k">' + k + '</div><div class="v">' + v + '</div>' + (s ? '<div class="s">' + s + '</div>' : '') + '</' + t + '>'; }
  function dayName(date) { return date === S.today ? 'היום' : date === addDays(S.today, 1) ? 'מחר' : 'יום ' + DAYS[dowOf(date)]; }
  function daysTo(date) { var a = S.today.split('-'), b = date.split('-'); return Math.round((Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000); }
  function missOf(e) { return Math.max(0, (Number(e.need) || 0) - (e.assigned || []).length); }
  function missHe(n) { return n === 1 ? 'חסרה דיילת' : 'חסרות ' + n + ' דיילות'; }
  /* the month in two numbers, for the top of "השבוע": one more read of the hours screen (the server decides what she may see) */
  function loadSum() {
    if (S.sumBusy) return; S.sumBusy = true;
    api({ action: 'read', view: 'hours' }).then(function (j) {
      S.sumBusy = false;
      if (!j || !j.ok) S.sum = false;
      else if (j.mine) S.sum = { hours: j.mine.hours, pay: j.mine.pay || null };
      else { var hours = 0, earned = 0, track = 0, norate = 0; (j.people || []).forEach(function (p) { hours += p.hours; if (p.pay) { if (p.pay.missing_rate) norate++; else { earned += p.pay.earned; track += p.pay.on_track; } } });
        S.sum = { hours: hours, team: (j.people || []).length, pay: j.sees_pay ? { earned: earned, on_track: track } : null, norate: j.sees_pay ? norate : 0 }; }
      repaint('week');
    });
  }
  /* draw the open screen again from what is already here (never while a small form is open on it) */
  function repaint(view) {
    if (S.view !== view || !S.last || S.last.view !== view || document.querySelector('.slot .ask, .fixbox .ask')) return;
    var y = window.scrollY; $('view').innerHTML = VIEWS[view](S.last); window.scrollTo(0, y);
  }
  function myTiles() {
    var m = S.sum; if (m === false) return '';
    if (!m) return '<div class="tiles">' + tile('שעות החודש', '…') + tile('הרווחת החודש', '…') + '</div>';
    return '<div class="tiles">' + tile('שעות החודש', hrs(m.hours), '', '#hours') + (m.pay ? (m.pay.missing_rate ? tile('שכר החודש', '—', 'עוד לא הוגדר תעריף', '#hours') : tile('הרווחת החודש', ils(m.pay.earned), 'בדרך ל־' + ils(m.pay.on_track), '#hours')) : '') + '</div>';
  }
  function dayRows(days, shifts, fmt, emptyText, extra) {
    return days.map(function (d) {
      var mine = shifts.filter(function (s) { return s.date === d.date; }), more = extra ? extra(d) : '';
      return '<div class="day' + (d.date === S.today ? ' today' : '') + '"><div class="d"><b>' + (d.date === S.today ? 'היום' : 'יום ' + DAYS[d.dow]) + '</b><span>' + dm(d.date) + '</span></div><div>' +
        (mine.length || more ? '<div class="chips">' + mine.map(fmt).join('') + more + '</div>' : '<div class="none">' + (d.holiday ? 'חג' : emptyText) + '</div>') + '</div></div>';
    }).join('');
  }
  function weekView(j) { var out = weekView0(j); if (S.me.role === 'hostess' && out.indexOf('id="calBox"') < 0) out += '<div class="acts"><button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="cal-link" data-scope="me">היומן שלי בנייד</button></div><div id="calBox"></div>'; return out; }
  function weekView0(j) {
    var role = S.me.role, h = '', today = S.today;
    if (j.people) {   /* owner / manager: what needs her today, then who works when */
      var names = {}; j.people.forEach(function (p) { names[p.pid] = p.name; });
      var on = Object.keys(j.on_shift || {}), todays = j.shifts.filter(function (s) { return s.date === today; }), repsT = todays.filter(function (s) { return s.kind === 'rep'; }).length;
      var last = j.days.length ? j.days[j.days.length - 1].date : today;
      var miss = S.evOk ? (S.events || []).filter(function (e) { return e.date >= today && e.date <= last && missOf(e) > 0; }) : null, m = S.sum;
      h += '<h1>השבוע</h1>';
      if (!j.people.length) return h + '<p class="empty">עוד אין אנשי צוות. מוסיפים מוקדנית במסך המוקד ודיילת במסך הדיילות, ואז משבצים כאן.</p><div class="acts"><a class="ic-btn ic-btn-secondary ic-btn-sm" href="/next/team.html">למסך המוקד</a><a class="ic-btn ic-btn-secondary ic-btn-sm" href="/next/calendar.html">למסך הדיילות</a></div>';
      h += '<div class="tiles sum" id="sum">' +
        tile('במשמרת עכשיו', on.length, on.length ? on.map(function (pid) { return '<span class="on"><i></i>' + esc(names[pid] || '') + ' · מ-' + hmTs(j.on_shift[pid].since) + '</span>'; }).join(' ') : 'אין מוקדנית במשמרת כרגע.') +
        tile('משובצות היום', todays.length, todays.length ? repsT + ' במוקד · ' + (todays.length - repsT) + ' באירועים' : 'אין שיבוץ היום', '#calendar') +
        (miss ? tile('אירועים בלי דיילת', miss.length, miss.length ? 'הקרוב: ' + esc(miss[0].name || 'אירוע') + ' · ' + dayName(miss[0].date) + ' <span class="num">' + dm(miss[0].date) + '</span>' : 'כל האירועים בשבועיים הקרובים משובצים', '/next/calendar.html', miss.length ? 'warn' : '') : key && S.events === null ? tile('אירועים בלי דיילת', '…') : '') +
        (m === false ? '' : !m ? tile('שעות החודש', '…') : tile('שעות החודש', hrs(m.hours), m.pay ? ils(m.pay.earned) + ' עד היום · בדרך ל־' + ils(m.pay.on_track) : m.team + ' בצוות', '#hours')) + '</div>';
      if (m && m.norate && can('pay.rates')) h += '<a class="flagrow" href="#team">' + (m.norate === 1 ? 'לעובדת אחת עוד אין תעריף' : 'ל־' + m.norate + ' עובדות עוד אין תעריף') + ' · לקביעת תעריף</a>';
      var extra = function (d) { return (miss || []).filter(function (e) { return e.date === d.date; }).map(function (e) { return '<a class="chip miss" href="/next/calendar.html"><b>' + esc(e.name || 'אירוע') + '</b>' + missHe(missOf(e)) + '</a>'; }).join(''); };
      var busy = j.days.filter(function (d) { return d.date === today || j.shifts.some(function (s) { return s.date === d.date; }) || extra(d); });
      h += '<h2>השבועיים הקרובים</h2><div class="card">' + dayRows(busy, j.shifts, function (s) { return s.kind === 'rep' ? '<span class="chip"><b>' + esc(names[s.pid] || '') + '</b><span class="hm" dir="ltr">' + esc(span(s)) + '</span></span>' : '<span class="chip h"><b>' + esc(names[s.pid] || '') + '</b>' + esc(s.name || 'אירוע') + '</span>'; }, 'אין שיבוץ', extra) + '</div>';
      if (busy.length < j.days.length) h += '<p class="m">בשאר הימים עד <span class="num">' + dm(last) + '</span> אין שיבוץ.</p>';
      h += '<div class="acts"><a class="ic-btn ic-btn-primary ic-btn-sm" href="#calendar">לשיבוץ משמרות</a><a class="ic-btn ic-btn-secondary ic-btn-sm" href="/next/calendar.html">דיילות ואירועים</a><a class="ic-btn ic-btn-secondary ic-btn-sm" href="/next/team.html">מוקד</a></div>';
      return h;
    }
    h += '<h1>היי ' + esc(first(S.me.name)) + '</h1>';
    var withShift = j.days.filter(function (d) { return j.shifts.some(function (s) { return s.date === d.date; }); });
    if (role === 'rep') {
      var os = j.on_shift, nowHm = j.now ? hmTs(j.now) : '00:00', next = j.shifts.filter(function (s) { return s.date > today || (s.date === today && String((os ? s.from : s.to) || '') > nowHm); })[0];
      h += '<div class="card"><h3 id="clockState">' + (os ? '<span class="on"><i></i>במשמרת מ-' + hmTs(os.since) + '</span>' : 'לא במשמרת') + '</h3><div class="m">' + (next ? 'המשמרת הבאה: ' + dayName(next.date) + ' <span class="hm" dir="ltr">' + esc(span(next)) + '</span>' : 'אין משמרת מתוכננת בשבועיים הקרובים.') + '</div>' +
        '<button class="ic-btn ' + (os ? 'ic-btn-secondary' : 'ic-btn-primary') + ' cw-main" data-act="clock" data-on="' + (os ? '0' : '1') + '">' + (os ? 'יציאה מהמשמרת' : 'כניסה למשמרת') + '</button><div class="m cw-hint">השעות נספרות מהכניסה עד היציאה.</div></div>';
      h += myTiles();
      h += '<h2>המשמרות שלי</h2>' + (withShift.length ? '<div class="card">' + dayRows(withShift, j.shifts, function (s) { return '<span class="chip"><b class="hm" dir="ltr">' + esc(span(s)) + '</b>' + (s.note ? esc(s.note) : '') + '</span>'; }, 'אין משמרת') + '</div>' : '<p class="empty">אין משמרות מתוכננות בשבועיים הקרובים. כשמעדכנים זמינות, קל יותר לשבץ אותך.</p>');
      h += '<div class="acts"><a class="ic-btn ic-btn-secondary ic-btn-sm" href="/next/leads.html">לתור הלידים והשיחות</a><a class="ic-btn ic-btn-secondary ic-btn-sm" href="#avail">הזמינות שלי</a><button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="cal-link" data-scope="me">היומן שלי בנייד</button></div><div id="calBox"></div>';
      return h;
    }
    /* hostess: her events, and the attendance report she already knows (staff.html, with a live photo) */
    var mine = j.shifts.filter(function (s) { return s.date === today; }), report = 'staff.html?s=' + encodeURIComponent(sid), nx = j.shifts.filter(function (s) { return s.date > today; })[0];
    if (mine.length) h += '<div class="card"><h3>האירוע היום: ' + esc(mine[0].name || '') + '</h3><div class="m">' + esc(mine[0].city || '') + '</div><a class="ic-btn ic-btn-primary cw-main" href="' + report + '">דיווח הגעה ועזיבה</a></div>';
    else if (nx) h += '<div class="card"><div class="m">האירוע הבא</div><h3>' + esc(nx.name || 'אירוע') + '</h3><div class="m">' + esc(nx.city ? nx.city + ' · ' : '') + dayName(nx.date) + ' <span class="num">' + dm(nx.date) + '</span> · ' + (daysTo(nx.date) === 1 ? 'מחר' : 'בעוד ' + daysTo(nx.date) + ' ימים') + '</div></div>';
    h += myTiles();
    h += '<h2>האירועים שלי</h2>';
    h += j.shifts.length ? j.shifts.map(function (s) { return '<div class="card row"><div><h3>' + esc(s.name || 'אירוע') + '</h3><div class="m">' + esc(s.city || '') + '</div></div><div style="text-align:end"><b>' + (s.date === today ? 'היום' : 'יום ' + DAYS[dowOf(s.date)]) + '</b><div class="m num">' + dm(s.date) + '</div></div></div>'; }).join('') : '<p class="empty">אין אירועים משובצים בשבועיים הקרובים. כשמעדכנים זמינות, קל יותר לשבץ אותך.</p>';
    h += '<div class="acts">' + (mine.length ? '' : '<a class="ic-btn ic-btn-secondary ic-btn-sm" href="' + report + '">לדף דיווח הנוכחות</a>') + '<a class="ic-btn ic-btn-secondary ic-btn-sm" href="#avail">הזמינות שלי</a></div>';
    return h;
  }

  /* ── זמינות ── */
  function slotKind(v) { return v === 'off' ? 'off' : v === 'on' ? 'on' : Array.isArray(v) ? 'hours' : 'free'; }
  function seg(name, cur, opts) { return '<div class="ic-seg" role="radiogroup">' + opts.map(function (o) { return '<label><input type="radio" name="' + name + '" value="' + o[0] + '"' + (o[0] === cur ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</div>'; }
  function hoursRow(id, r, show) { r = r || { from: '10:00', to: '16:00' }; return '<div class="hrs form" id="' + id + '"' + (show ? '' : ' hidden') + '><label>משעה<input type="time" class="f" value="' + esc(r.from) + '"></label><label>עד שעה<input type="time" class="t" value="' + esc(r.to) + '"></label><button class="ic-btn ic-btn-primary ic-btn-sm" data-act="av-save">שמירה</button></div>'; }
  function availView(j) {
    var a = j.avail || { weekly: {}, ex: {} }, other = S.me.pid !== j.pid, h = '';
    if (other) { var p = ((S.people || []).filter(function (x) { return x.pid === j.pid; })[0] || {}); h += '<a class="link" href="#team">→ לצוות</a><h1>הזמינות של ' + esc(p.name || '') + '</h1>'; }
    else h += '<h1>הזמינות שלי</h1><p class="m" style="margin:-.5rem 0 .8rem">לפי זה משבצים אותך. אפשר לשנות מהיום והלאה.</p>';
    h += '<h2>שבוע רגיל</h2><div class="card">';
    for (var d = 0; d < 7; d++) { var w = a.weekly[d], k = slotKind(w);
      h += '<div class="av" data-dow="' + d + '"><div class="t"><b>יום ' + DAYS[d] + '</b>' + seg('w' + d, k, [['free', 'כל היום'], ['hours', 'בשעות'], ['off', 'לא']]) + '</div>' + hoursRow('wh' + d, Array.isArray(w) ? w[0] : null, k === 'hours') + '</div>'; }
    h += '</div><h2>תאריכים מסוימים</h2>';
    var ex = Object.keys(a.ex).filter(function (x) { return x >= S.today; }).sort();
    h += ex.length ? '<div class="card">' + ex.map(function (date) { var v = a.ex[date], k2 = slotKind(v);
      return '<div class="row" style="padding:.35rem 0"><div><b>יום ' + DAYS[dowOf(date)] + ' <span class="num">' + dm(date) + '</span></b><div class="m' + (k2 === 'off' ? ' st-off' : '') + '">' + (k2 === 'off' ? 'לא זמינות' : k2 === 'on' ? 'זמינות כל היום' : '<span dir="ltr" class="hm">' + v.map(span).join(', ') + '</span>') + '</div></div><button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="ex-clear" data-date="' + date + '">ביטול</button></div>'; }).join('') + '</div>' : '<p class="empty">אין תאריכים מיוחדים. אפשר להוסיף יום חופש או יום עם שעות אחרות.</p>';
    h += '<div class="card" id="exForm"><div class="form"><label>תאריך<input type="date" id="exDate" min="' + S.today + '"></label>' + seg('exKind', 'off', [['off', 'לא זמינות'], ['hours', 'בשעות'], ['on', 'כל היום']]) + hoursRow('exHours', null, false).replace('data-act="av-save"', 'data-act="noop" hidden') +
      '<button class="ic-btn ic-btn-primary" data-act="ex-add">הוספת תאריך</button><div class="note" id="exNote"></div></div></div>';
    return h;
  }
  function availPatch(btn, patch) {
    var b = { action: 'avail-set', patch: patch }; if (S.view === 'avail' && S.arg) b.pid = S.arg;
    return busy(btn, api(b)).then(function (j) { if (!j || said(j)) { load(false); return; } S.last.avail = j.avail; var y = window.scrollY; $('view').innerHTML = availView(S.last); window.scrollTo(0, y); toast('נשמר'); });
  }

  /* ── שעות ושכר ── */
  function monthBar(m) { return '<div class="mon"><button class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-act="month" data-n="-1" aria-label="החודש הקודם">›</button><b>' + monthHe(m) + '</b><button class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-act="month" data-n="1" aria-label="החודש הבא"' + (m >= S.today.slice(0, 7) ? ' disabled' : '') + '>‹</button></div>'; }
  function payTiles(p, hours) {
    var h = '<div class="tiles t3"><div class="tile"><div class="k">שעות החודש</div><div class="v">' + hrs(hours) + '</div></div>';
    if (p) h += p.missing_rate ? '<div class="tile"><div class="k">שכר החודש</div><div class="v">—</div><div class="s">עוד לא הוגדר תעריף</div></div>' :
      '<div class="tile"><div class="k">הרווחת החודש</div><div class="v">' + ils(p.earned) + '</div><div class="s">' + (p.mode === 'hour' ? ils(p.rate) + ' לשעה' : ils(p.rate) + ' לאירוע') + '</div></div><div class="tile"><div class="k">בדרך ל־</div><div class="v">' + ils(p.on_track) + '</div><div class="s">' + (p.planned ? 'כולל משמרות שעוד מתוכננות' + (p.estimate ? ' (הערכה)' : '') : 'אין עוד משמרות מתוכננות') + '</div></div>';
    return h + '</div>';
  }
  function rowsTable(person, editable) {
    if (!person.rows.length) return '<p class="empty">אין שעות בחודש הזה.</p>';
    var host = person.role === 'hostess';
    return '<div class="scroll"><table class="tbl"><thead><tr><th>תאריך</th>' + (host ? '<th>אירוע</th>' : '') + '<th>כניסה</th><th>יציאה</th><th class="n">שעות</th>' + (editable ? '<th></th>' : '') + '</tr></thead><tbody>' + person.rows.map(function (r, i) {
      return '<tr><td class="n" style="text-align:start">' + dm(r.date) + '</td>' + (host ? '<td>' + esc(r.event || '') + '</td>' : '') + '<td class="hm">' + (r.from || '—') + '</td><td class="hm">' + (r.open ? '<span class="on"><i></i>במשמרת</span>' : r.to || (r.ahead ? '' : '—')) + '</td><td class="n">' + (r.ahead && !r.hours ? '<span class="m">מתוכנן</span>' : hclock(r.hours)) + (r.manual ? ' <span class="m" title="תוקן ידנית">✎</span>' : '') + '</td>' +
        (editable ? '<td class="n">' + (r.open ? '' : '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="fix-open" data-pid="' + person.pid + '" data-i="' + i + '">תיקון</button>') + '</td>' : '') + '</tr>';
    }).join('') + '</tbody></table></div>';
  }
  function auditList(list, withBy) {
    if (!list || !list.length) return '';
    return '<h2>תיקוני שעות</h2><div class="card">' + list.map(function (a) { var was = a.was ? (a.was.in || '—') + '–' + (a.was.out || '—') : 'לא דווח', now = a.now ? (a.now.in || '—') + '–' + (a.now.out || '—') : 'הוסר';
      return '<div class="row" style="padding:.35rem 0;align-items:flex-start"><div><b class="num">' + dm(a.date) + '</b> <span dir="ltr" class="hm">' + esc(was) + '</span> ← <span dir="ltr" class="hm">' + esc(now) + '</span><div class="m">' + esc(a.reason || '') + (withBy && a.name ? ' · ' + esc(a.name) : '') + (withBy && a.by ? ' · תיקון של ' + esc(String(a.by).split('@')[0]) : '') + '</div></div></div>'; }).join('') + '</div>';
  }
  /* 29/12 payroll: role chips, what is owed / paid / open, the "paid" mark for an agent's month, the agreement one tap away */
  function roleChips(p) { var rs = p.roles && p.roles.length ? p.roles : [p.role]; return '<span class="p-chips" style="margin-inline:0 .4rem">' + rs.map(function (r) { return '<span' + (r === p.role ? ' class="on"' : '') + '>' + (r === 'rep' ? 'מוקדנית' : 'דיילת') + '</span>'; }).join('') + '</span>'; }
  function payBox(p, j) {
    var doc = p.doc ? '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="doc-open" data-pid="' + p.pid + '">ההסכם שלה</button>' : '';
    if (!j.sees_pay || !p.balance || p.pay.missing_rate) return doc ? '<div class="acts paybox">' + doc + '</div>' : '';
    var b = p.balance, h = '<div class="paybox"><div class="pay3"><div><span>מגיע לה</span><b class="num">' + ils(b.owed) + '</b></div><div><span>שולם</span><b class="num">' + ils(b.paid) + '</b></div><div class="' + (b.open > 0 ? 'open' : '') + '"><span>פתוח</span><b class="num">' + ils(b.open) + '</b></div></div>';
    if (p.role !== 'rep') h += '<p class="m">אפשר לסמן את כל החודש כאן, או כל אירוע לחוד במסך תשלום הדיילות.</p>';
    if (p.paid) h += '<p class="m paid-line">שולם ' + ils(p.paid.amount) + ' ב־<span class="num">' + dm(p.paid.date) + '</span> · ' + esc(p.paid.method_he) + (p.paid.ref ? ' · אסמכתה ' + esc(p.paid.ref) : '') + (b.open > 0 ? (p.role === 'rep' ? '. נוספו שעות אחרי התשלום.' : '. נוספו אירועים אחרי התשלום.') : '') + '</p>';
    h += '<div class="acts">' + (b.open > 0 ? '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="paid-open" data-pid="' + p.pid + '">' + (p.paid ? 'עדכון התשלום' : 'סימון החודש כשולם') + '</button>' : '') + (p.paid ? '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="paid-off" data-pid="' + p.pid + '">ביטול הסימון</button>' : '') + doc + '</div><div class="paidform"></div></div>';
    return h;
  }
  function paidForm(p, j) {
    return '<div class="form"><div class="f2"><label>תאריך התשלום<input type="date" class="pd" max="' + S.today + '" value="' + S.today + '"></label><label>איך שולם<select class="pmth">' + (j.methods || []).map(function (m) { return '<option value="' + m.id + '">' + m.he + '</option>'; }).join('') + '</select></label></div>' +
      '<label>אסמכתה (לא חובה)<input type="text" class="pref" maxlength="80" placeholder="מספר העברה, שם החשבונית"></label><div class="acts"><button class="ic-btn ic-btn-primary ic-btn-sm" data-act="paid-save" data-pid="' + p.pid + '">שמירה: שולם ' + ils(p.balance.owed) + '</button><button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="paid-cancel">ביטול</button></div></div>';
  }
  function hoursView(j) {
    S.month = j.month; var h = '<h1>' + (j.mine ? 'שעות ושכר' : 'שעות הצוות') + '</h1>' + monthBar(j.month);
    if (j.mine) return h + payTiles(j.mine.pay, j.mine.hours) + '<div class="card">' + rowsTable(j.mine, false) + '</div>' + auditList(j.audit, false);
    var names = {}, tot = { h: 0, e: 0, t: 0, no: 0 }; j.people.forEach(function (p) { names[p.pid] = p.name; tot.h += p.hours; if (p.pay) { if (p.pay.missing_rate) tot.no++; else { tot.e += p.pay.earned; tot.t += p.pay.on_track; } } });
    var open = 0, paidSum = 0; j.people.forEach(function (p) { if (p.balance && p.pay && !p.pay.missing_rate) { open += p.balance.open; paidSum += p.balance.paid; } });
    if (j.people.length) h += '<div class="tiles">' + tile('סך השעות החודש', hrs(tot.h), j.people.length + ' בצוות') + (j.sees_pay ? tile('שכר עד היום', ils(tot.e), 'צפי לסוף החודש ' + ils(tot.t) + (tot.no ? ' · ' + tot.no + ' בלי תעריף' : '')) + tile('פתוח לתשלום', ils(open), 'שולם עד היום ' + ils(paidSum), '', open > 0 ? 'warn' : '') : '') + '</div>';
    h += j.people.length ? j.people.map(function (p) {
      return '<details class="card" data-person="' + p.pid + '"><summary><div><h3>' + esc(p.name) + '</h3><div class="m">' + roleChips(p) + p.shifts + ' משמרות</div></div><div style="text-align:end"><div class="big">' + hrs(p.hours) + '</div>' + (p.pay && !p.pay.missing_rate ? '<div class="m num">' + ils(p.pay.earned) + ' · בדרך ל־' + ils(p.pay.on_track) + '</div>' : p.pay ? '<div class="m st-off">אין תעריף</div>' : p.unpaid ? '<div class="m">בעלים · לא בשכר</div>' : '') + (p.balance && !p.pay.missing_rate && p.balance.owed > 0 ? '<div class="paychip ' + (p.balance.open > 0 ? 'open' : 'done') + '">' + (p.balance.open > 0 ? 'פתוח ' + ils(p.balance.open) : 'שולם') + '</div>' : '') + '</div></summary>' +
        payBox(p, j) + rowsTable(p, can('hours.fix')) + (can('hours.fix') && p.role === 'rep' ? '<div class="acts"><button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="fix-open" data-pid="' + p.pid + '" data-i="-1">הוספת משמרת שלא דווחה</button></div>' : '') + '<div class="fixbox"></div></details>';
    }).join('') : '<p class="empty">עוד אין אנשי צוות, אז אין שעות להציג. מוסיפים מוקדנית במסך המוקד ודיילת במסך הדיילות.</p>';
    if (!j.sees_pay && j.people.length) h += '<p class="m">סכומי השכר גלויים לבעלים בלבד.</p>';
    return h + auditList((j.audit || []).map(function (a) { return Object.assign({}, a, { name: names[a.pid] || '' }); }), true);
  }
  function fixForm(p, i) {
    var r = i >= 0 ? p.rows[i] : null, host = p.role === 'hostess';
    return '<div class="ask" style="display:block"><b>' + (r ? 'תיקון ' + dm(r.date) : 'משמרת שלא דווחה') + '</b><div class="form">' + (r ? '' : '<label>תאריך<input type="date" class="fd" max="' + S.today + '" value="' + S.today + '"></label>') +
      '<div class="f2"><label>כניסה<input type="time" class="fi" value="' + esc(r && r.from || '') + '"></label><label>יציאה<input type="time" class="fo" value="' + esc(r && r.to || '') + '"></label></div><label>סיבת התיקון<input type="text" class="fr" maxlength="120" placeholder="למשל: שכחה לצאת מהמשמרת"></label>' +
      '<div class="acts"><button class="ic-btn ic-btn-primary ic-btn-sm" data-act="fix-save" data-pid="' + p.pid + '" data-i="' + i + '">שמירת התיקון</button>' + (r && !host ? '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="fix-remove" data-pid="' + p.pid + '" data-i="' + i + '">הסרת המשמרת</button>' : '') + '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="fix-close">ביטול</button></div><div class="note">התיקון נרשם עם השם שלך והסיבה.</div></div></div>';
  }

  /* ── שיבוץ ── */
  function weekStart(date) { return addDays(date, -dowOf(date)); }
  function loadEvents() {
    S.events = []; S.evOk = false;
    fetch(CFG.endpoint('journalHostess'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key }) }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok && Array.isArray(j.events)) { S.events = j.events; S.evOk = true; repaint(S.view); }
    }).catch(function () {});
  }
  function calView(j) {
    S.calFrom = j.from; S.people = j.people;
    var names = {}; j.people.forEach(function (p) { names[p.pid] = p.name; });
    var reps = j.people.filter(function (p) { return p.role === 'rep'; }), hosts = j.people.filter(function (p) { return p.role === 'hostess'; });
    var host = S.arg === 'host'; S.calKind = host ? 'host' : 'rep';   /* 05/12 Richard: two kinds of planning, call-centre reps and hostesses, one at a time */
    var month = S.calMode === 'month', title = month ? monthHe(addDays(j.from, 10).slice(0, 7)) : dm(j.from) + '–' + dm(addDays(j.from, 6));
    /* 29/12 Richard: the week as ONE board (#calendar): the three call-centre shifts and the events, day by day. The list by day
       (#calendar:list, #calendar:host) and the month stay one tap away. */
    var board = !month && !S.arg, modeSeg = seg('calMode', month ? 'month' : board ? 'board' : 'week', [['board', 'לוח'], ['week', 'רשימה'], ['month', 'חודש']]);
    var h = '<h1>' + (board || month ? 'סידור עבודה' : 'שיבוץ משמרות') + '</h1><div class="mon"><button class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-act="cal-nav" data-n="-1" aria-label="הקודם">›</button><b class="num">' + title + '</b><button class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-act="cal-nav" data-n="1" aria-label="הבא">‹</button></div>' +
      '<div class="row" style="margin-bottom:.7rem">' + modeSeg + '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="cal-today">היום</button></div>' + (board || month ? '' : '<div class="row" style="margin-bottom:.55rem">' + seg('calKind', S.calKind, [['rep', 'מוקדניות'], ['host', 'דיילות']]) + '</div>');
    if (board) return h + boardView(j);
    if (month) {
      var mid = addDays(j.from, 10).slice(0, 7);
      h += '<div class="grid">' + DAY1.map(function (d) { return '<div class="wd">' + d + '</div>'; }).join('') + j.days.map(function (d) {
        var ss = j.shifts.filter(function (s) { return s.date === d.date; }), r = ss.filter(function (s) { return s.kind === 'rep'; }).length, ho = ss.length - r, warn = ss.some(function (s) { return (s.flags || []).length; });
        return '<button class="cell' + (d.date.slice(0, 7) !== mid ? ' out' : '') + (d.date === S.today ? ' today' : '') + (d.rep_closed ? ' closed' : '') + '" data-act="cal-day" data-date="' + d.date + '" aria-label="' + dm(d.date) + '"><span class="dn">' + Number(d.date.slice(8)) + '</span>' + (r ? '<span class="ct">' + r + ' מוקד</span>' : '') + (ho ? '<span class="ct">' + ho + ' דיילות</span>' : '') + (warn ? '<span class="ct w">לבדוק</span>' : '') + '</button>';
      }).join('') + '</div><p class="m" style="margin-top:.6rem">לחיצה על יום פותחת את השבוע שלו.</p>';
      return h + monthEvents(j, mid, names);
    }
    /* 05/12 night, Richard: the week is built for him from the workers' availability, with a priority per worker; he edits by hand after, and copies the whole week as text for the workers' group */
    h += '<div class="row planbar" style="margin-bottom:.7rem;flex-wrap:wrap;gap:.5rem;justify-content:flex-start">' + (host ? (j.people.some(function (x) { return x.role === 'hostess'; }) ? '<button class="ic-btn ic-btn-primary ic-btn-sm" data-act="hplan-open">שיבוץ אוטומטי לדיילות</button>' : '') : !reps.length ? '' : '<button class="ic-btn ic-btn-primary ic-btn-sm" data-act="plan-open">שיבוץ אוטומטי לשבוע</button>') +
      '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="week-copy">העתקת הלו״ז לקבוצה</button><button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="avail-msg">הודעת "עדכנו זמינות"</button><button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="cal-link" data-scope="' + (host ? 'host' : 'rep') + '">יומן ' + (host ? 'הדיילות' : 'המוקדניות') + ' בנייד</button></div><div id="planBox"></div>';
    var past = j.days.filter(function (d) { return d.date < S.today; }).length, fold = past > 0 && past < j.days.length && !S.calPast;
    if (fold) h += '<button class="ic-btn ic-btn-ghost ic-btn-sm cw-past" data-act="cal-past">' + (past === 1 ? 'יום אחד שעבר השבוע' : past + ' ימים שעברו השבוע') + ' · הצגה</button>';
    h += j.days.filter(function (d) { return !fold || d.date >= S.today; }).map(function (d) {
      var ss = j.shifts.filter(function (s) { return s.date === d.date && (s.kind === 'rep') !== host; }), evs = host ? (S.events || []).filter(function (e) { return e.date === d.date && (e.need > 0 || (e.assigned || []).length); }) : [];
      var off = j.people.filter(function (p) { var a = (j.avail[p.pid] || {})[d.date]; return (p.role === 'rep') !== host && a && a.state === 'off'; }).map(function (p) { return p.name; });
      var x = '<div class="card" data-day="' + d.date + '"><div class="row"><div><h3>' + (d.date === S.today ? 'היום · ' : '') + 'יום ' + DAYS[d.dow] + ' <span class="num m">' + dm(d.date) + '</span></h3>' + (host ? '' : d.holiday ? '<div class="m">חג או ערב חג: אין משמרות מוקד</div>' : d.dow === 6 ? '<div class="m">שבת: אין משמרות מוקד</div>' : '') + '</div>' +
        (host || d.rep_closed || d.date < S.today || !reps.length ? '' : '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="shift-open" data-date="' + d.date + '">משמרת מוקד</button>') + '</div>';
      if (ss.length) x += '<div class="chips" style="margin-top:.5rem">' + ss.map(function (s) {
        var f = flagsHe(s.flags);
        return '<span class="chip' + (s.kind === 'hostess' ? ' h' : '') + (f ? ' flag' : '') + '"' + (f ? ' title="' + esc(f) + '"' : '') + '><b>' + esc(names[s.pid] || '') + '</b>' + (s.kind === 'rep' ? '<span class="hm" dir="ltr">' + esc(span(s)) + '</span>' : esc(s.name || 'אירוע')) + (f ? '<span class="flagt">' + esc(f) + '</span>' : '') +
          '<button class="x" data-act="' + (s.kind === 'rep' ? 'shift-del' : 'host-off') + '" data-id="' + esc(s.id) + '" data-date="' + s.date + '" data-pid="' + s.pid + '" data-name="' + esc(s.name || '') + '" aria-label="הסרת ' + esc(names[s.pid] || '') + '">×</button></span>';
      }).join('') + '</div>';
      x += evs.map(function (e) {
        var have = (e.assigned || []).length, free = hosts.filter(function (p) { return (e.assigned || []).indexOf(p.phone) < 0; });
        return '<div class="row" style="margin-top:.55rem;flex-wrap:wrap"><div><b>' + esc(e.name || 'אירוע') + '</b><div class="m">' + esc([e.city, e.time].filter(Boolean).join(' · ')) + ' · ' + have + ' מתוך ' + (e.need || have) + ' דיילות' + (missOf(e) && e.date >= S.today ? ' · <span class="st-off">' + missHe(missOf(e)) + '</span>' : '') + '</div></div>' +
          (free.length ? '<div class="form" style="margin:0"><select data-act="host-on" data-tok8="' + esc(e.tok8) + '" data-date="' + e.date + '" data-name="' + esc(e.name || '') + '" data-city="' + esc(e.city || '') + '" aria-label="שיבוץ דיילת"><option value="">שיבוץ דיילת</option>' + free.map(function (p) { var a = (j.avail[p.pid] || {})[e.date]; return '<option value="' + p.pid + '">' + esc(p.name) + (a && a.state === 'off' ? ' (לא זמינה)' : '') + '</option>'; }).join('') + '</select></div>' : '') + '</div>';
      }).join('');
      if (!ss.length && !evs.length) x += '<div class="m" style="margin-top:.3rem">אין שיבוץ</div>';
      if (off.length) x += '<div class="m" style="margin-top:.45rem">לא זמינות: ' + esc(off.join(', ')) + '</div>';
      return x + '<div class="slot"></div></div>';
    }).join('');
    if (!reps.length && !hosts.length) h += '<p class="empty">עוד אין אנשי צוות לשבץ. מוסיפים מוקדנית במסך המוקד ודיילת במסך הדיילות.</p>';
    return h;
  }
  /* the month's events with the hostesses' names (hostesses are booked more than a week ahead) */
  function monthEvents(j, mid, names) {
    var by = {}, keys = [];
    j.shifts.filter(function (s) { return s.kind === 'hostess' && s.date.slice(0, 7) === mid; }).forEach(function (s) { var k = s.date + '|' + (s.tok8 || s.name); if (!by[k]) { by[k] = { date: s.date, tok8: s.tok8, name: s.name || 'אירוע', city: s.city || '', who: [], need: 0 }; keys.push(k); } by[k].who.push(first(names[s.pid])); });
    (S.evOk ? S.events : []).forEach(function (e) { if (e.date.slice(0, 7) !== mid || !(e.need > 0 || (e.assigned || []).length)) return; var k = e.date + '|' + e.tok8; if (!by[k]) { by[k] = { date: e.date, tok8: e.tok8, name: e.name || 'אירוע', city: e.city || '', who: [], need: 0 }; keys.push(k); } by[k].need = Number(e.need) || 0; });
    keys.sort();
    return '<h2>אירועים ב' + monthHe(mid) + '</h2>' + (keys.length ? '<div class="card mev">' + keys.map(function (k) { var e = by[k], miss = Math.max(0, e.need - e.who.length);
      return '<button class="mrow" data-act="cal-day" data-date="' + e.date + '"><span class="md"><b>' + DAY1[dowOf(e.date)] + '</b> <span class="num">' + dm(e.date) + '</span></span><span class="mn"><b>' + esc(e.name) + '</b>' + (e.city ? '<span class="m"> · ' + esc(e.city) + '</span>' : '') + '<span class="mw">' + (e.who.length ? esc(e.who.join(', ')) : '') + (miss && e.date >= S.today ? '<span class="st-off">' + (e.who.length ? ' · ' : '') + missHe(miss) + '</span>' : !e.who.length ? '<span class="m">בלי דיילת</span>' : '') + '</span></span></button>'; }).join('') + '</div>' : '<p class="empty">אין אירועים עם דיילות בחודש הזה.</p>');
  }

  /* ── the week board ── */
  function minOf(hm) { var m = /^(\d\d):(\d\d)$/.exec(String(hm || '')); return m ? +m[1] * 60 + +m[2] : -1; }
  function slotOfShift(s, slots) {   /* the row a shift sits in: the slot it shares the most time with */
    var best = '', top = 0; slots.forEach(function (sl) { var o = Math.min(minOf(s.to), minOf(sl.to)) - Math.max(minOf(s.from), minOf(sl.from)); if (o > top) { top = o; best = sl.id; } });
    return best || (minOf(s.from) < minOf(slots[0].from) ? slots[0].id : slots[slots.length - 1].id);
  }
  function openOn(d, sl) { return !d.rep_closed && !(d.dow === 5 && minOf(sl.to) > 13 * 60); }
  /* why an agent cannot take this shift ('' = she can) and whether she said so herself */
  function repState(j, p, d, sl) {
    var a = (j.avail[p.pid] || {})[d.date], said = ((j.said || {})[p.pid] || {})[d.date];
    if (j.shifts.some(function (s) { return s.kind === 'rep' && s.pid === p.pid && s.date === d.date && minOf(s.from) < minOf(sl.to) && minOf(sl.from) < minOf(s.to); })) return { no: 'כבר משובצת בשעות האלה' };
    if (a && a.state === 'off') return { no: 'סימנה שהיא לא זמינה' };
    if (a && a.state === 'ranges' && !a.ranges.some(function (r) { return minOf(r.from) <= minOf(sl.from) && minOf(r.to) >= minOf(sl.to); })) return { no: 'זמינה רק ' + a.ranges.map(span).join(', ') };
    return { no: '', said: !!(said && said.indexOf(sl.id) >= 0) || !!(a && a.state === 'ranges') };
  }
  function hostState(j, p, date, tok8) {
    var a = (j.avail[p.pid] || {})[date], said = ((j.said || {})[p.pid] || {})[date];
    if (j.shifts.some(function (s) { return s.kind === 'hostess' && s.pid === p.pid && s.date === date && s.tok8 !== tok8; })) return { no: 'משובצת לאירוע אחר באותו יום' };
    if (a && a.state === 'off') return { no: 'סימנה שהיא לא זמינה' };
    return { no: '', said: !!(said && said.length) };
  }
  function dayEvents(j, date) {
    var evs = (S.evOk ? S.events : []).filter(function (e) { return e.date === date && (e.need > 0 || (e.assigned || []).length); }).map(function (e) { return { tok8: e.tok8, name: e.name || 'אירוע', city: e.city || '', time: e.time || '', need: Number(e.need) || 0 }; });
    j.shifts.forEach(function (s) { if (s.kind === 'hostess' && s.date === date && !evs.some(function (e) { return e.tok8 === s.tok8; })) evs.push({ tok8: s.tok8, name: s.name || 'אירוע', city: s.city || '', time: '', need: 0 }); });
    evs.forEach(function (e) { e.who = j.shifts.filter(function (s) { return s.kind === 'hostess' && s.date === date && s.tok8 === e.tok8; }); e.miss = Math.max(0, e.need - e.who.length); });
    return evs;
  }
  function cellHtml(j, d, row, names) {
    var past = d.date < S.today, inner = '', cls = 'bc', off = false;
    if (row === 'ev') {
      var evs = dayEvents(j, d.date), hosts = j.people.filter(function (p) { return p.role === 'hostess'; });
      inner = evs.map(function (e) { return '<span class="be"><b>' + esc(e.name) + '</b>' + e.who.map(function (s) { return '<span class="bn h">' + esc(first(names[s.pid])) + '</span>'; }).join('') + (e.miss && !past ? '<span class="bm">' + missHe(e.miss) + '</span>' : '') + '</span>'; }).join('');
      if (!past && evs.some(function (e) { return e.miss; })) inner += hosts.filter(function (p) { var st = hostState(j, p, d.date, ''); return !st.no && st.said; }).map(function (p) { return '<span class="ba">' + esc(first(p.name)) + '</span>'; }).join('');
      if (!evs.length) { off = true; inner = '<span class="bx">—</span>'; }
    } else {
      var sl = j.slots.filter(function (x) { return x.id === row; })[0], mine = j.shifts.filter(function (s) { return s.kind === 'rep' && s.date === d.date && slotOfShift(s, j.slots) === row; });
      if (!openOn(d, sl) && !mine.length) { off = true; inner = '<span class="bx">סגור</span>'; }
      else {
        inner = mine.map(function (s) { var own = s.from !== sl.from || s.to !== sl.to; return '<span class="bn' + ((s.flags || []).length ? ' w' : '') + '">' + esc(first(names[s.pid])) + (own ? '<small dir="ltr">' + esc(span(s)) + '</small>' : '') + '</span>'; }).join('');
        if (!past) inner += j.people.filter(function (p) { if (p.role !== 'rep') return false; var st = repState(j, p, d, sl); return !st.no && st.said; }).map(function (p) { return '<span class="ba">' + esc(first(p.name)) + '</span>'; }).join('');
        if (!inner) inner = '<span class="bx' + (past ? '' : ' need') + '">' + (past ? '—' : 'פנוי') + '</span>';
      }
    }
    var label = 'יום ' + DAYS[d.dow] + ' ' + dm(d.date) + ' · ' + (row === 'ev' ? 'אירועים' : j.slots.filter(function (x) { return x.id === row; })[0].he);
    return '<button class="' + cls + (d.date === S.today ? ' today' : '') + (off ? ' off' : '') + (S.cell && S.cell.date === d.date && S.cell.row === row ? ' sel' : '') + '" data-act="cell" data-date="' + d.date + '" data-row="' + row + '" aria-label="' + esc(label) + '"' + (off || past ? ' disabled' : '') + '>' + inner + '</button>';
  }
  function boardView(j) {
    var names = {}; j.people.forEach(function (p) { names[p.pid] = p.name; });
    var days = j.days.slice(0, 7), rows = j.slots.map(function (sl) { return { id: sl.id, he: sl.he, sub: sl.from + '–' + sl.to }; }).concat([{ id: 'ev', he: 'אירועים', sub: 'דיילות' }]);
    var reps = j.people.some(function (p) { return p.role === 'rep'; }), hosts = j.people.some(function (p) { return p.role === 'hostess'; });
    var h = '<div class="row planbar" style="margin-bottom:.7rem;flex-wrap:wrap;gap:.5rem;justify-content:flex-start"><button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="week-copy">העתקת הלו״ז לקבוצה</button><button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="avail-msg">קישור הזמינות לקבוצה</button>' +
      (reps ? '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="plan-open">שיבוץ אוטומטי למוקד</button>' : '') + (hosts ? '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="hplan-open">שיבוץ אוטומטי לדיילות</button>' : '') + '</div><div id="planBox"></div>';
    if (!reps && !hosts) return h + '<p class="empty">עוד אין אנשי צוות לשבץ. מגייסים במסך הגיוס, ואז משבצים כאן.</p>';
    var rh = function (r) { return '<th scope="row"><b>' + r.he + '</b><small dir="ltr">' + r.sub + '</small></th>'; }, dh = function (d) { return '<b>' + DAY1[d.dow] + '</b><small class="num">' + dm(d.date) + '</small>'; };
    /* wide: the days are the columns. narrow (a phone): the days are the rows, so nothing scrolls sideways. */
    h += '<div class="bd wide"><table><thead><tr><th></th>' + days.map(function (d) { return '<th scope="col"' + (d.date === S.today ? ' class="today"' : '') + '>' + dh(d) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + rh(r) + days.map(function (d) { return '<td>' + cellHtml(j, d, r.id, names) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
    h += '<div class="bd narrow"><table><thead><tr><th></th>' + rows.map(function (r) { return '<th scope="col"><b>' + r.he + '</b></th>'; }).join('') + '</tr></thead><tbody>' +
      days.map(function (d) { return '<tr><th scope="row"' + (d.date === S.today ? ' class="today"' : '') + '>' + dh(d) + '</th>' + rows.map(function (r) { return '<td>' + cellHtml(j, d, r.id, names) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
    h += '<p class="m bkey"><span class="bn">משובצת</span><span class="ba">סימנה שיכולה</span><span class="m">לוחצים על משבצת כדי לשבץ</span></p><div id="cellBox">' + (S.cell ? cellPanel(j, S.cell) : '') + '</div>';
    return h;
  }
  function pRow(name, sub, btn, cls) { return '<div class="prow' + (cls ? ' ' + cls : '') + '"><div><b>' + esc(name) + '</b>' + (sub ? '<div class="m">' + esc(sub) + '</div>' : '') + '</div>' + (btn || '') + '</div>'; }
  function cellPanel(j, c) {
    var d = j.days.filter(function (x) { return x.date === c.date; })[0]; if (!d) return '';
    var names = {}; j.people.forEach(function (p) { names[p.pid] = p.name; });
    var h = '<div class="card" id="cellCard"><div class="row"><h3>יום ' + DAYS[d.dow] + ' <span class="num m">' + dm(d.date) + '</span> · ', close = '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="cell-close">סגירה</button>';
    if (c.row !== 'ev') {
      var sl = j.slots.filter(function (x) { return x.id === c.row; })[0], mine = j.shifts.filter(function (s) { return s.kind === 'rep' && s.date === d.date && slotOfShift(s, j.slots) === c.row; });
      h += sl.he + ' <span class="hm m" dir="ltr">' + sl.from + '–' + sl.to + '</span></h3>' + close + '</div>';
      h += mine.map(function (s) { return pRow(names[s.pid] || '', 'משובצת ' + span(s) + (flagsHe(s.flags) ? ' · ' + flagsHe(s.flags) : ''), '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="cell-rep-off" data-id="' + esc(s.id) + '" data-date="' + s.date + '">הסרה</button>', 'in'); }).join('');
      var yes = '', maybe = '', no = '';
      j.people.filter(function (p) { return p.role === 'rep' && !mine.some(function (s) { return s.pid === p.pid; }); }).forEach(function (p) { var st = repState(j, p, d, sl), b = '<button class="ic-btn ' + (st.said ? 'ic-btn-primary' : 'ic-btn-secondary') + ' ic-btn-sm" data-act="cell-rep-on" data-pid="' + p.pid + '" data-date="' + d.date + '" data-from="' + sl.from + '" data-to="' + sl.to + '">שיבוץ</button>';
        if (st.no) no += pRow(p.name, st.no, '<button class="ic-btn ic-btn-secondary ic-btn-sm" disabled>שיבוץ</button>', 'no'); else if (st.said) yes += pRow(p.name, 'סימנה שיכולה', b); else maybe += pRow(p.name, 'לא מילאה זמינות', b); });
      h += yes + maybe + no; if (!mine.length && !yes && !maybe && !no) h += '<p class="empty">עוד אין מוקדניות בצוות.</p>';
    } else {
      h += 'אירועים</h3>' + close + '</div>';
      if (!S.evOk) h += '<p class="m">רשימת האירועים עוד נטענת.</p>';
      dayEvents(j, d.date).forEach(function (e) {
        h += '<h4 class="pev">' + esc(e.name) + ' <span class="m">' + esc([e.city, e.time].filter(Boolean).join(' · ')) + (e.need ? ' · ' + e.who.length + ' מתוך ' + e.need + ' דיילות' : '') + '</span></h4>';
        h += e.who.map(function (s) { return pRow(names[s.pid] || '', 'משובצת', '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="cell-host-off" data-pid="' + s.pid + '" data-tok8="' + esc(e.tok8) + '" data-date="' + d.date + '" data-name="' + esc(e.name) + '">הסרה</button>', 'in'); }).join('');
        if (!e.miss) { h += '<p class="m">' + (e.need ? 'האירוע משובץ במלואו.' : 'האירוע לא הזמין דיילות.') + '</p>'; return; }
        var yes = '', maybe = '', no = '';
        j.people.filter(function (p) { return p.role === 'hostess' && !e.who.some(function (s) { return s.pid === p.pid; }); }).forEach(function (p) { var st = hostState(j, p, d.date, e.tok8), b = '<button class="ic-btn ' + (st.said ? 'ic-btn-primary' : 'ic-btn-secondary') + ' ic-btn-sm" data-act="cell-host-on" data-pid="' + p.pid + '" data-tok8="' + esc(e.tok8) + '" data-date="' + d.date + '" data-name="' + esc(e.name) + '" data-city="' + esc(e.city) + '">שיבוץ</button>';
          if (st.no) no += pRow(p.name, st.no, '<button class="ic-btn ic-btn-secondary ic-btn-sm" disabled>שיבוץ</button>', 'no'); else if (st.said) yes += pRow(p.name, 'סימנה שיכולה', b); else maybe += pRow(p.name, 'לא מילאה זמינות', b); });
        h += yes + maybe + no;
      });
    }
    return h + '</div>';
  }

  var PRIO = [[1, 'פחות משמרות'], [2, 'רגיל'], [3, 'יותר משמרות']];
  function planForm(c, j) {
    var reps = j.people.filter(function (p) { return p.role === 'rep'; }), rows = c.slots.concat([{ from: '', to: '', count: 1 }]).slice(0, 4);
    return '<div class="card" id="planCard"><h3>שיבוץ אוטומטי · ' + dm(j.from) + '–' + dm(addDays(j.from, 6)) + '</h3><div class="m">המערכת משבצת רק את מי שזמינה לכל המשמרת, ולא נוגעת במשמרות שכבר קיימות. שום דבר לא נשמר לפני שמאשרים.</div>' +
      '<h4 style="margin:.8rem 0 .3rem;font-size:.9rem">המשמרות הרצויות בכל יום עבודה</h4>' + rows.map(function (r, i) {
        return '<div class="f2 pslot" style="display:grid;grid-template-columns:1fr 1fr 5.5rem;gap:.5rem;margin-bottom:.4rem"><label>משעה<input type="time" class="pf" value="' + esc(r.from) + '"></label><label>עד שעה<input type="time" class="pt" value="' + esc(r.to) + '"></label><label>כמה<input type="number" class="pc" min="1" max="6" inputmode="numeric" value="' + (r.count || 1) + '"></label></div>';
      }).join('') +
      '<h4 style="margin:.8rem 0 .3rem;font-size:.9rem">תעדוף</h4>' + reps.map(function (p) {
        return '<div class="row" style="margin-bottom:.35rem"><span>' + esc(p.name) + '</span><select class="pw" data-pid="' + p.pid + '" aria-label="תעדוף של ' + esc(p.name) + '" style="max-width:11rem">' + PRIO.map(function (o) { return '<option value="' + o[0] + '"' + ((c.weights[p.pid] || 2) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
      }).join('') +
      '<div class="acts" style="margin-top:.7rem"><button class="ic-btn ic-btn-primary ic-btn-sm" data-act="plan-preview">הצגת הצעה</button><button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="plan-close">ביטול</button></div><div id="planOut"></div></div>';
  }
  /* 05/12 hostesses: the plan goes by event (one event = one shift) */
  function hplanEvents(j) { return (S.events || []).filter(function (e) { return e.date >= j.from && e.date <= j.to && e.date >= S.today && missOf(e) > 0; }); }
  function hplanForm(c, j) {
    var hosts = j.people.filter(function (p) { return p.role === 'hostess'; }), evs = hplanEvents(j);
    return '<div class="card" id="hplanCard"><h3>שיבוץ אוטומטי לדיילות · ' + dm(j.from) + '–' + dm(j.to) + '</h3><div class="m">המערכת משבצת רק דיילת שזמינה ביום האירוע, ולא משבצת דיילת לשני אירועים באותו יום. היא לא נוגעת בשיבוץ שכבר קיים. שום דבר לא נשמר לפני שמאשרים.</div>' +
      '<p class="m" style="margin:.5rem 0 0">' + (evs.length ? 'אירועים שחסרה בהם דיילת בתקופה הזאת: <b class="num">' + evs.length + '</b>' : 'אין אירועים שחסרה בהם דיילת בתקופה הזאת.') + '</p>' +
      '<h4 style="margin:.8rem 0 .3rem;font-size:.9rem">תעדוף</h4>' + hosts.map(function (p) {
        return '<div class="row" style="margin-bottom:.35rem"><span>' + esc(p.name) + '</span><select class="hpw" data-pid="' + p.pid + '" aria-label="תעדוף של ' + esc(p.name) + '" style="max-width:11rem">' + PRIO.map(function (o) { return '<option value="' + o[0] + '"' + ((c.weights[p.pid] || 2) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>';
      }).join('') +
      '<div class="acts" style="margin-top:.7rem">' + (evs.length ? '<button class="ic-btn ic-btn-primary ic-btn-sm" data-act="hplan-preview">הצגת הצעה</button>' : '') + '<button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="plan-close">' + (evs.length ? 'ביטול' : 'סגירה') + '</button></div><div id="hplanOut"></div></div>';
  }
  function hplanOut(r, j) {
    var names = {}; j.people.forEach(function (p) { names[p.pid] = p.name; });
    var by = {}, order = []; r.assign.forEach(function (a) { var k = a.date + '|' + a.tok8; if (!by[k]) { by[k] = { a: a, who: [] }; order.push(k); } by[k].who.push(names[a.pid] || ''); });
    var h = '<h4 style="margin:.9rem 0 .3rem;font-size:.9rem">ההצעה</h4>';
    if (!r.assign.length) h += '<p class="m">אין שיבוץ חדש להציע: אף דיילת לא זמינה באירועים שחסרים.</p>';
    h += order.map(function (k) { var x = by[k]; return '<div class="row hprow" style="align-items:flex-start;margin-bottom:.3rem"><b>' + esc(x.a.name || 'אירוע') + ' <span class="m">· יום ' + DAYS[dowOf(x.a.date)] + ' <span class="num">' + dm(x.a.date) + '</span>' + (x.a.city ? ' · ' + esc(x.a.city) : '') + '</span></b><span style="text-align:end">' + x.who.map(esc).join('<br>') + '</span></div>'; }).join('');
    if (r.gaps.length) h += '<p class="st-off" style="margin:.5rem 0 0">חסרה דיילת: ' + r.gaps.map(function (g) { return esc(g.name || 'אירוע') + ' ' + dm(g.date) + (g.missing > 1 ? ' (' + g.missing + ')' : ''); }).join(' · ') + '</p>';
    h += '<p class="m" style="margin:.5rem 0 0">אירועים לדיילת אחרי ההצעה (כולל 4 השבועות שלפני): ' + j.people.filter(function (p) { return p.role === 'hostess'; }).map(function (p) { return esc(p.name) + ' <span class="num">' + (r.load[p.pid] || 0) + '</span>'; }).join(' · ') + '</p>';
    if (r.assign.length) h += '<div class="acts" style="margin-top:.7rem"><button class="ic-btn ic-btn-primary ic-btn-sm" data-act="hplan-save">שמירת ' + r.assign.length + ' שיבוצים</button></div>';
    return h;
  }
  function planOut(r, j) {
    var names = {}; j.people.forEach(function (p) { names[p.pid] = p.name; });
    var days = {}; r.shifts.forEach(function (s) { (days[s.date] = days[s.date] || []).push(s); });
    var h = '<h4 style="margin:.9rem 0 .3rem;font-size:.9rem">ההצעה</h4>';
    if (!r.shifts.length) h += '<p class="m">אין משמרות חדשות להציע: הכל כבר משובץ, או שאף אחת לא זמינה.</p>';
    h += Object.keys(days).sort().map(function (d) { return '<div class="row" style="align-items:flex-start;margin-bottom:.3rem"><b>יום ' + DAYS[dowOf(d)] + ' <span class="num m">' + dm(d) + '</span></b><span style="text-align:end">' + days[d].map(function (s) { return esc(names[s.pid] || '') + ' <span class="hm" dir="ltr">' + esc(span(s)) + '</span>'; }).join('<br>') + '</span></div>'; }).join('');
    if (r.gaps.length) h += '<p class="st-off" style="margin:.5rem 0 0">חסר שיבוץ: ' + r.gaps.map(function (g) { return 'יום ' + DAYS[dowOf(g.date)] + ' ' + dm(g.date) + ' ' + esc(span(g)) + (g.missing > 1 ? ' (' + g.missing + ')' : ''); }).join(' · ') + '</p>';
    h += '<p class="m" style="margin:.5rem 0 0">שעות בשבוע אחרי ההצעה: ' + j.people.filter(function (p) { return p.role === 'rep'; }).map(function (p) { return esc(p.name) + ' ' + hclock(r.hours[p.pid] || 0); }).join(' · ') + '</p>';
    if (r.shifts.length) h += '<div class="acts" style="margin-top:.7rem"><button class="ic-btn ic-btn-primary ic-btn-sm" data-act="plan-save">שמירת ' + r.shifts.length + ' משמרות</button></div>';
    return h;
  }
  function weekText(j) {
    var names = {}; j.people.forEach(function (p) { names[p.pid] = p.name; });
    var L = ['לו״ז השבוע ' + dm(j.from) + '–' + dm(addDays(j.from, 6)), ''];
    j.days.slice(0, 7).forEach(function (d) {
      var reps = j.shifts.filter(function (s) { return s.date === d.date && s.kind === 'rep'; }), ev = {};
      j.shifts.filter(function (s) { return s.date === d.date && s.kind === 'hostess'; }).forEach(function (s) { var k = s.tok8 || s.name; (ev[k] = ev[k] || { name: s.name || 'אירוע', city: s.city, who: [] }).who.push(names[s.pid] || ''); });
      var evs = Object.keys(ev).map(function (k) { return ev[k]; });
      if (!reps.length && !evs.length) return;
      L.push('*יום ' + DAYS[d.dow] + ' ' + dm(d.date) + '*');
      reps.forEach(function (s) { L.push('מוקד ' + s.from + '–' + s.to + ' · ' + (names[s.pid] || '')); });
      evs.forEach(function (e) { L.push('דיילות · ' + e.name + (e.city ? ' (' + e.city + ')' : '') + ' · ' + e.who.filter(Boolean).join(', ')); });
      L.push('');
    });
    return L.length > 2 ? L.join('\n').trim() : '';
  }
  function copyText(t, ok) { var done = function () { toast(ok); }; if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(done, function () { fallbackCopy(t); done(); }); fallbackCopy(t); done(); }
  function fallbackCopy(t) { var ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} ta.remove(); }
  function shiftForm(date, j) {
    var reps = j.people.filter(function (p) { return p.role === 'rep'; });
    return '<div class="ask" style="display:block"><div class="form"><label>מוקדנית<select class="sp">' + reps.map(function (p) { var a = (j.avail[p.pid] || {})[date]; return '<option value="' + p.pid + '">' + esc(p.name) + (a ? (a.state === 'off' ? ' (לא זמינה)' : ' (' + a.ranges.map(span).join(', ') + ')') : '') + '</option>'; }).join('') + '</select></label>' +
      '<div class="f2"><label>משעה<input type="time" class="sf" value="10:00"></label><label>עד שעה<input type="time" class="st" value="' + (dowOf(date) === 5 ? '13:00' : '14:00') + '"></label></div><label>הערה (לא חובה)<input type="text" class="sn" maxlength="80"></label>' +
      '<div class="acts"><button class="ic-btn ic-btn-primary ic-btn-sm" data-act="shift-save" data-date="' + date + '">שמירת המשמרת</button><button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="slot-close">ביטול</button></div><div class="note bad"></div></div></div>';
  }
  function askAnyway(slot, text, onYes) {
    slot.innerHTML = '<div class="ask"><span>' + esc(text) + '</span><button class="ic-btn ic-btn-primary ic-btn-sm" data-yes>לשבץ בכל זאת</button><button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="slot-close">ביטול</button></div>';
    slot.querySelector('[data-yes]').addEventListener('click', function () { onYes(this); });
  }

  /* ── צוות ── */
  function teamView(j) {
    S.people = j.people;
    var h = '<h1>הצוות</h1>', owner = can('pay.rates');
    if (owner && j.people.length) { var noRate = j.people.filter(function (p) { return !p.unpaid && !(j.pay && j.pay[p.pid] && j.pay[p.pid].rate); }).length, heads = {}; j.people.forEach(function (p) { heads[p.phone || p.pid] = 1; }); var noDoc = j.people.filter(function (p) { return !(j.docs && j.docs[p.pid]); }).length;
      h += '<div class="tiles c3">' + tile('בצוות', Object.keys(heads).length) + tile('בלי תעריף', noRate, '', '', noRate ? 'warn' : '') + tile('בלי הסכם', noDoc) + '</div>'; }
    /* 24/12 Richard: the team list was two screens of tall cards. A search and a role filter above it; on a wide screen each person is one row (crew.css). */
    if (j.people.length > 3) h += '<div class="teamq"><input id="teamQ" type="search" placeholder="חיפוש לפי שם או טלפון" aria-label="חיפוש בצוות"><select id="teamRole" aria-label="תפקיד"><option value="">כל התפקידים</option><option value="rep">מוקדניות</option><option value="host">דיילות</option></select><span class="m" id="teamN"></span></div>';
    /* 29/12 Richard: one person = one block. A second role of the same phone sits under the same name, titled by the role. */
    var seenPh = {};
    h += j.people.length ? j.people.map(function (p) {
      var multi = (p.roles || []).length > 1, second = multi && seenPh[p.phone]; seenPh[p.phone] = 1;
      var roleHe = p.role === 'rep' ? 'מוקדנית' : 'דיילת';
      var pay = j.pay && j.pay[p.pid], x = '<div class="card' + (multi ? (second ? ' p-more' : ' p-first') : '') + '" data-person="' + p.pid + '" data-role="' + (p.role === 'rep' ? 'rep' : 'host') + '" data-q="' + esc((p.name + ' ' + fmtPhone(p.phone) + ' ' + String(p.phone || '')).toLowerCase()) + '"><div class="row"><div>' + (second ? '<h3 class="p-role">גם ' + roleHe + '</h3>' : '<h3>' + esc(p.name) + (multi ? ' <span class="p-chips"><span>דיילת</span><span>מוקדנית</span></span>' : '') + '</h3>') + '<div class="m">' + (second ? '' : roleHe + ' · <span dir="ltr">' + esc(fmtPhone(p.phone)) + '</span>') + (p.unpaid && owner ? (second ? '' : ' · ') + 'בעלים, בלי שכר' : p.unpaid ? '' : owner ? '<span class="st-off norate"' + (pay && pay.rate ? ' hidden' : '') + '>' + (second ? '' : ' · ') + 'אין תעריף</span>' : '') + '</div></div><a class="ic-btn ic-btn-secondary ic-btn-sm" href="#avail:' + p.pid + '">זמינות</a></div>';
      if (can('pay.rates') && p.unpaid) x += '<div class="m rated-none">שכר: לא מחושב (בעלים)</div>';
      else if (can('pay.rates')) x += '<details class="rated"><summary><span class="m">שכר: ' + (pay && pay.rate ? '<b class="num">' + ils(pay.rate) + '</b>' + (pay.mode === 'hour' ? ' לשעה' : p.role === 'rep' ? ' למשמרת' : ' לאירוע') : '<span class="st-off">עוד לא נקבע</span>') + '</span><span class="ic-btn ic-btn-secondary ic-btn-sm">' + (pay && pay.rate ? 'שינוי' : 'קביעת תעריף') + '</span></summary><div class="form rate"><label>שכר לפי<select class="pm"><option value="hour"' + (pay && pay.mode === 'hour' ? ' selected' : '') + '>שעה</option><option value="event"' + (!pay || pay.mode !== 'hour' ? ' selected' : '') + '>' + (p.role === 'rep' ? 'משמרת' : 'אירוע') + '</option></select></label><label>תעריף (₪)<input type="number" class="pr" inputmode="decimal" min="0" step="1" value="' + (pay && pay.rate ? pay.rate : '') + '" placeholder="עוד לא נקבע"></label><button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="rate-save" data-pid="' + p.pid + '">שמירה</button></div></details>';
      if (can('pay.rates')) { var dc = j.docs && j.docs[p.pid];
        x += '<div class="row doc"><div class="m">הסכם: ' + (dc ? esc(dc.name || 'קובץ') + ' · ' + dm(String(dc.at).slice(0, 10)) : 'עוד לא הועלה') + '</div><div class="acts" style="margin-top:0">' +
          (dc ? '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="doc-open" data-pid="' + p.pid + '">הצגה</button>' : '') +
          '<label class="ic-btn ic-btn-secondary ic-btn-sm" style="cursor:pointer">' + (dc ? 'החלפה' : 'העלאת הסכם') + '<input type="file" class="docf" data-pid="' + p.pid + '" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic" hidden></label>' +
          (dc ? '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="doc-del" data-pid="' + p.pid + '">מחיקה</button>' : '') + '</div></div>'; }
      else if (pay) x += '<div class="m" style="margin-top:.4rem">' + (pay.rate ? ils(pay.rate) + (pay.mode === 'hour' ? ' לשעה' : p.role === 'rep' ? ' למשמרת' : ' לאירוע') : 'אין תעריף') + '</div>';
      return x + '</div>';
    }).join('') : '<p class="empty">עוד אין אנשי צוות. מוסיפים מוקדנית במסך המוקד ודיילת במסך הדיילות, והן מופיעות כאן.</p>';
    return h + '<div class="acts"><a class="ic-btn ic-btn-secondary ic-btn-sm" href="/next/team.html">הוספת מוקדנית</a><a class="ic-btn ic-btn-secondary ic-btn-sm" href="/next/calendar.html">הוספת דיילת</a></div>';
  }

  function teamFilter() {
    var q = document.getElementById('teamQ'), r = document.getElementById('teamRole'); if (!q) return;
    var t = q.value.trim().toLowerCase().replace(/-/g, ''), role = r ? r.value : '', n = 0;
    [].forEach.call(document.querySelectorAll('div.card[data-person]'), function (c) {
      var hit = (!t || c.getAttribute('data-q').replace(/-/g, '').indexOf(t) >= 0) && (!role || c.getAttribute('data-role') === role);
      c.hidden = !hit; if (hit) n++; });
    var out = document.getElementById('teamN'); if (out) out.textContent = (t || role) ? n + ' מתאימים' : '';
  }
  document.addEventListener('input', function (e) { if (e.target && (e.target.id === 'teamQ' || e.target.id === 'teamRole')) teamFilter(); });
  document.addEventListener('change', function (e) { if (e.target && e.target.id === 'teamRole') teamFilter(); });

  /* ── הגדרות (בעלים) ── */
  function settingsView(j) {
    var c = j.cfg || {};
    return '<h1>הגדרות צוות</h1><div class="card row"><div><h3>המנהלת רואה סכומי שכר</h3><div class="m">כשזה כבוי היא רואה שעות ומשמרות בלבד. תעריפים קובע רק הבעלים.</div></div><label class="ic-switch"><input type="checkbox" id="cfgPay"' + (c.manager_sees_pay ? ' checked' : '') + ' aria-label="המנהלת רואה סכומי שכר"><i></i></label></div>' +
      '<div class="card"><h3>אורך אירוע להערכת שכר</h3><div class="m">לדיילת בשכר שעתי, אירוע שעוד לא היה מחושב לפי מספר השעות הזה.</div><div class="form"><div class="f2"><label>שעות<input type="number" id="cfgHours" min="1" max="16" step="1" inputmode="numeric" value="' + (c.event_hours || 6) + '"></label><div style="align-self:end"><button class="ic-btn ic-btn-secondary" data-act="cfg-hours">שמירה</button></div></div></div></div>' +
      '<div class="card" id="cfgShifts"><h3>שעות המשמרות במוקד</h3><div class="m">שלוש המשמרות שבלוח השבועי ובקישור הזמינות.</div><div class="form">' + [['m', 'בוקר'], ['n', 'צהריים'], ['e', 'ערב']].map(function (x) { var v = (c.shifts || {})[x[0]] || {}; return '<div class="f3 shrow" data-id="' + x[0] + '"><b>' + x[1] + '</b><label>מ־<input type="time" class="sf" value="' + esc(v.from || '') + '"></label><label>עד<input type="time" class="st" value="' + esc(v.to || '') + '"></label></div>'; }).join('') + '<div class="acts"><button class="ic-btn ic-btn-secondary" data-act="cfg-shifts">שמירה</button></div></div></div>' +
      '<h2>מי רואה מה</h2><div class="card"><div class="scroll"><table class="tbl"><thead><tr><th>תפקיד</th><th>מסכים</th><th>שכר</th></tr></thead><tbody>' +
      '<tr><td>בעלים</td><td>הכול</td><td>רואה וקובע</td></tr><tr><td>מנהלת</td><td>השבוע, שיבוץ, נוכחות, צוות, שעות</td><td>' + (c.manager_sees_pay ? 'רואה' : 'לא רואה') + '</td></tr><tr><td>מוקדנית</td><td>המשמרות, הזמינות והשעות שלה</td><td>רק שלה</td></tr><tr><td>דיילת</td><td>האירועים, הזמינות והשעות שלה</td><td>רק שלה</td></tr></tbody></table></div></div>';
  }

  /* ── נוכחות (29/12): one week. An agent: available, on calls, calls, actions, per day. A hostess: her reports per event. ── */
  function dur(sec) { var m = Math.round((Number(sec) || 0) / 60); return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2); }
  function attendView(j) {
    S.attFrom = j.from; var now = j.from === weekStart(S.today);
    var h = '<h1>נוכחות</h1><div class="mon"><button class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-act="att-nav" data-n="-1" aria-label="השבוע הקודם">›</button><b class="num">' + dm(j.from) + '–' + dm(j.to) + '</b><button class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-act="att-nav" data-n="1" aria-label="השבוע הבא"' + (now ? ' disabled' : '') + '>‹</button></div>';
    h += '<h2>מוקד</h2>';
    var reps = j.reps || [];
    if (!reps.length) h += '<p class="empty">עוד אין מוקדניות בצוות.</p>';
    reps.forEach(function (r) {
      var days = j.dates.filter(function (d) { return r.days[d]; }), low = days.filter(function (d) { return r.days[d].low; }).length;
      h += '<details class="card att" data-person="' + r.pid + '"' + (reps.length === 1 ? ' open' : '') + '><summary><div><h3>' + esc(r.name) + '</h3><div class="m">' + (days.length ? 'זמינה ' + dur(r.tot.avail) + ' שעות · בשיחות ' + dur(r.tot.talk) + ' · ' + r.tot.calls + ' שיחות · ' + r.tot.acts + ' פעולות' : 'לא הייתה במשמרת בשבוע הזה') + '</div></div>' + (low ? '<span class="att-flag">' + (low === 1 ? 'יום אחד' : low + ' ימים') + ' כמעט בלי שיחות</span>' : '') + '</summary>';
      if (!r.login) h += '<p class="m">עוד אין לה כניסה למערכת, ולכן אין פעולות להציג. מגדירים במסך המוקד.</p>';
      days.forEach(function (d) { var x = r.days[d], pct = x.avail ? Math.min(100, Math.round(x.talk / x.avail * 100)) : 0;
        h += '<div class="att-day"><div class="att-h"><b>יום ' + DAYS[dowOf(d)] + ' <span class="num m">' + dm(d) + '</span></b><span class="m hm" dir="ltr">' + x.shifts.map(function (sft) { return esc(sft.from + '–' + (sft.to || 'עכשיו')); }).join(', ') + '</span></div>' +
          '<p class="att-line">' + (x.open ? 'זמינה כבר ' : 'הייתה זמינה ') + '<b class="num">' + dur(x.avail) + '</b> שעות · בשיחות <b class="num">' + dur(x.talk) + '</b> · <b class="num">' + x.calls + '</b> שיחות · <b class="num">' + x.acts + '</b> פעולות</p>' +
          (x.avail ? '<div class="att-bar" role="img" aria-label="' + pct + ' אחוז מהזמן בשיחות"><i style="width:' + pct + '%"></i></div><div class="m att-key"><span>בשיחות ' + pct + '%</span><span>זמינה בלי שיחה ' + (100 - pct) + '%</span></div>' : '') +
          (x.low ? '<p class="att-low">רוב המשמרת בלי שיחות</p>' : '') +
          (x.log.length ? '<details class="att-log"><summary>מה עשתה במערכת (' + x.log.length + ')</summary><ul>' + x.log.map(function (a) { return '<li><span class="num hm" dir="ltr">' + esc(a.t) + '</span> ' + esc(a.a) + '</li>'; }).join('') + '</ul></details>' : '') + '</div>'; });
      h += '</details>';
    });
    h += '<h2>דיילות</h2>';
    var hosts = j.hosts || [], base = /^https?:/.test(API) ? API.replace(/\/api\/crew.*$/, '') : location.origin, KIND = { arrive: 'הגעה', chuppah: 'חופה', leave: 'עזיבה', note: 'הערה' };
    if (!hosts.length) h += '<p class="empty">אין אירועים עם דיילות בשבוע הזה.</p>';
    hosts.forEach(function (p) {
      h += '<div class="card att" data-person="' + p.pid + '"><h3>' + esc(p.name) + '</h3>' + p.events.map(function (e) {
        var none = !e.arrive && !e.leave && !e.tech.length;
        return '<div class="att-day"><div class="att-h"><b>' + esc(e.event || 'אירוע') + '</b><span class="m">יום ' + DAYS[dowOf(e.date)] + ' <span class="num">' + dm(e.date) + '</span>' + (e.city ? ' · ' + esc(e.city) : '') + '</span></div>' +
          (none ? '<p class="att-low">לא דיווחה הגעה</p>' : '<dl class="att-dl"><div><dt>הגיעה</dt><dd class="num">' + (e.arrive ? esc(e.arrive) : '<span class="st-off">לא דיווחה</span>') + '</dd></div><div><dt>אישרה מיקום</dt><dd>' + (e.located ? 'כן' : 'לא') + '</dd></div><div><dt>עזבה</dt><dd class="num">' + (e.leave ? esc(e.leave) : '—') + '</dd></div><div><dt>תמונה</dt><dd>' + (e.photo ? '<a class="link" href="' + esc(base + e.photo) + '" target="_blank" rel="noopener">לצפייה</a>' : 'אין') + '</dd></div></dl>' +
            '<details class="att-log"><summary>פרטים טכניים</summary><ul>' + e.tech.map(function (t) { return '<li>' + esc(KIND[t.kind] || 'דיווח') + ' · דיווחה על <span class="num">' + esc(t.said || '—') + '</span> · התקבל ב־<span class="num">' + esc(t.received || '—') + '</span>' + (t.lat != null ? ' · מיקום <span dir="ltr" class="num">' + esc(t.lat + ', ' + t.lon) + '</span>' + (t.acc != null ? ' (דיוק ' + esc(t.acc) + ' מ׳)' : '') : ' · בלי מיקום') + (t.text ? '<div class="m">' + esc(t.text) + '</div>' : '') + '</li>'; }).join('') + '</ul></details>') + '</div>'; }).join('') + '</div>';
    });
    return h;
  }

  var VIEWS = { week: weekView, avail: availView, hours: hoursView, calendar: calView, attend: attendView, team: teamView, settings: settingsView };

  /* ── actions ── */
  function personOf(pid) { return ((S.last && S.last.people) || []).filter(function (p) { return p.pid === pid; })[0]; }
  function onClick(e) {
    var tab = e.target.closest('[data-tab]');
    if (tab && tab.dataset.tab === S.view && !S.arg) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }   /* the selected tab again: back to the top */
    var b = e.target.closest('[data-act]'); if (!b || b.tagName === 'SELECT') return;
    var act = b.dataset.act, j = S.last;
    if (act === 'reload') return load(true);
    if (act === 'clock') {
      var on = b.dataset.on === '1';
      return busy(b, api({ action: 'clock', on: on })).then(function (r) { if (!r || said(r)) return; j.on_shift = r.on_shift; if (!on) { S.sum = null; loadSum(); } $('view').innerHTML = weekView(j); toast(on ? 'נכנסת למשמרת' : 'יצאת מהמשמרת' + (r.closed ? ' · ' + num(r.closed.hours) + ' שעות' : '')); });
    }
    if (act === 'av-save') { var row = b.closest('.av'), box = b.closest('.hrs'); if (!row) return; return availPatch(b, { dow: Number(row.dataset.dow), value: [{ from: box.querySelector('.f').value, to: box.querySelector('.t').value }] }); }
    if (act === 'ex-clear') return availPatch(b, { date: b.dataset.date, value: null });
    if (act === 'ex-add') {
      var date = $('exDate').value, kind = (document.querySelector('input[name=exKind]:checked') || {}).value || 'off', hb = $('exHours');
      if (!date) { $('exNote').textContent = 'צריך לבחור תאריך'; $('exNote').className = 'note bad'; return; }
      return availPatch(b, { date: date, value: kind === 'hours' ? [{ from: hb.querySelector('.f').value, to: hb.querySelector('.t').value }] : kind });
    }
    if (act === 'month') { S.month = monthAdd(S.month, Number(b.dataset.n)); return load(true); }
    if (act === 'fix-open') { var card = b.closest('[data-person]'), p = personOf(b.dataset.pid); if (card && p) card.querySelector('.fixbox').innerHTML = fixForm(p, Number(b.dataset.i)); return; }
    if (act === 'fix-close') { b.closest('.fixbox').innerHTML = ''; return; }
    if (act === 'fix-save' || act === 'fix-remove') {
      var pp = personOf(b.dataset.pid), i = Number(b.dataset.i), r = i >= 0 ? pp.rows[i] : null, fb = b.closest('.fixbox');
      var body = { action: 'fix', pid: pp.pid, reason: fb.querySelector('.fr').value.trim() };
      if (pp.role === 'hostess') { body.tok8 = r.tok8; body.in = fb.querySelector('.fi').value; body.out = fb.querySelector('.fo').value; }
      else { if (r) body.in_ts = r.in; if (act === 'fix-remove') body.remove = true; else { body.date = r ? r.date : fb.querySelector('.fd').value; body.in = fb.querySelector('.fi').value; body.out = fb.querySelector('.fo').value; } }
      return busy(b, api(body)).then(function (x) { if (!x || said(x)) return; toast('התיקון נשמר'); load(false).then(function () { var d = document.querySelector('[data-person="' + pp.pid + '"]'); if (d) d.open = true; }); });
    }
    if (act === 'cal-past') { S.calPast = true; return repaint('calendar'); }
    if (act === 'att-nav') { S.attFrom = addDays(S.attFrom || weekStart(S.today), 7 * Number(b.dataset.n)); return load(true); }
    if (act === 'paid-open' || act === 'paid-cancel') { var pbx = b.closest('.paybox').querySelector('.paidform'), pp = (j.people || []).filter(function (x) { return x.pid === b.dataset.pid; })[0]; pbx.innerHTML = act === 'paid-open' && pp ? paidForm(pp, j) : ''; return; }
    if (act === 'paid-save' || act === 'paid-off') { var bx = b.closest('.paybox'), body = { action: 'pay-mark', pid: b.dataset.pid, month: j.month, on: act === 'paid-save' };
      if (act === 'paid-off') { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'לבטל את הסימון?'; return; } }
      else { body.date = bx.querySelector('.pd').value; body.method = bx.querySelector('.pmth').value; body.ref = bx.querySelector('.pref').value; }
      return busy(b, api(body)).then(function (x) { if (!x || said(x)) return; j.people = j.people.map(function (q) { return q.pid === x.person.pid ? Object.assign({}, x.person, { doc: q.doc }) : q; }); S.openPerson = x.person.pid; $('view').innerHTML = hoursView(j); var d = $('view').querySelector('details[data-person="' + x.person.pid + '"]'); if (d) d.open = true; toast(act === 'paid-save' ? 'נרשם: שולם' : 'הסימון בוטל'); }); }
    if (act === 'cfg-shifts') { var sh = {}, bad = false; [].forEach.call(document.querySelectorAll('#cfgShifts .shrow'), function (r) { var f = r.querySelector('.sf').value, t = r.querySelector('.st').value; if (!f || !t || t <= f) bad = true; sh[r.dataset.id] = { from: f, to: t }; });
      if (bad) return toast('שעת הסיום צריכה להיות אחרי שעת ההתחלה');
      return busy(b, api({ action: 'cfg-set', cfg: { shifts: sh } })).then(function (x) { if (!x || said(x)) return; j.cfg = x.cfg; $('view').innerHTML = settingsView(j); toast('נשמר'); }); }
    if (act === 'cell') { S.cell = { date: b.dataset.date, row: b.dataset.row }; repaint('calendar'); var cc = $('cellCard'); if (cc) cc.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    if (act === 'cell-close') { S.cell = null; return repaint('calendar'); }
    if (act === 'cell-rep-on') return busy(b, api({ action: 'shift-set', pid: b.dataset.pid, date: b.dataset.date, from: b.dataset.from, to: b.dataset.to })).then(function (x) { if (!x) return; if (x.error === 'confirm' || x.error === 'conflict') return toast('לא שובצה: ' + flagsHe(x.conflicts)); if (said(x)) return; toast('שובצה'); load(false); });
    if (act === 'cell-rep-off') return busy(b, api({ action: 'shift-del', id: b.dataset.id, date: b.dataset.date })).then(function (x) { if (!x || said(x)) return; toast('הוסרה'); load(false); });
    if (act === 'cell-host-on' || act === 'cell-host-off') { var hon = act === 'cell-host-on';
      return busy(b, api({ action: 'host-assign', pid: b.dataset.pid, tok8: b.dataset.tok8, date: b.dataset.date, name: b.dataset.name, city: b.dataset.city || '', on: hon, bought_only: true })).then(function (x) { if (!x) return; if (x.error === 'confirm') return toast('לא שובצה: ' + flagsHe(x.conflicts)); if (said(x)) return; toast(hon ? 'שובצה' : 'הוסרה'); S.events = null; loadEvents(); load(false); }); }
    if (act === 'cal-nav') { S.calPast = false; S.cell = null; var n = Number(b.dataset.n); if (S.calMode === 'month') { var mid = addDays(S.calFrom, 10).slice(0, 7); S.calFrom = weekStart(monthAdd(mid, n) + '-01'); } else S.calFrom = addDays(S.calFrom, 7 * n); return load(true); }
    if (act === 'cal-today') { S.calFrom = S.calMode === 'month' ? weekStart(S.today.slice(0, 7) + '-01') : weekStart(S.today); return load(true); }
    if (act === 'cal-day') { S.calMode = 'week'; S.cell = null; S.calFrom = weekStart(b.dataset.date); if (S.arg) { location.hash = '#calendar'; return; } return load(true); }
    if (act === 'shift-open') { var slot = b.closest('[data-day]').querySelector('.slot'); slot.innerHTML = shiftForm(b.dataset.date, j); return; }
    if (act === 'slot-close') { b.closest('.slot').innerHTML = ''; return; }
    if (act === 'plan-open') return busy(b, api({ action: 'plan-build', from: j.from, cfg: true })).then(function (r) { if (!r || said(r)) return; var box = $('planBox'); if (box) { box.innerHTML = planForm(r, j); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } });
    /* 05/12 a calendar address: the phone's own calendar reads it by itself; nobody can change a shift from there */
    if (act === 'cal-link') {
      var sc = b.dataset.scope || 'me', reset = b.dataset.reset === '1';
      return busy(b, api({ action: 'cal-link', scope: sc, reset: reset })).then(function (r) { if (!r || said(r)) return; var base = /^https?:/.test(API) ? API.replace(/\/api\/crew.*$/, '') : location.origin, url = base + r.path, box = $(sc === 'me' ? 'calBox' : 'planBox'); if (!box) return;
        S.calUrl = url;
        box.innerHTML = '<div class="card" id="calCard"><h3>' + (sc === 'me' ? 'המשמרות שלי ביומן של הנייד' : sc === 'host' ? 'יומן הדיילות' : 'יומן המוקדניות') + '</h3><div class="m">היומן מתעדכן לבד כשהשיבוץ משתנה. הוא לקריאה בלבד: אי אפשר לשנות ממנו משמרת. הקישור אישי, לא מעבירים אותו הלאה.</div>' +
          '<div class="acts" style="margin-top:.6rem"><a class="ic-btn ic-btn-primary ic-btn-sm" href="' + esc(url.replace(/^https?:/, 'webcal:')) + '">הוספה ליומן</a><button class="ic-btn ic-btn-secondary ic-btn-sm" data-act="cal-copy">העתקת הקישור</button><button class="ic-btn ic-btn-ghost ic-btn-sm" data-act="cal-link" data-scope="' + sc + '" data-reset="1">קישור חדש (הישן יפסיק לעבוד)</button></div></div>';
        if (reset) toast('נוצר קישור חדש'); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
    }
    if (act === 'cal-copy') return copyText(S.calUrl || '', 'הקישור הועתק');
    if (act === 'plan-close') { var pb = $('planBox'); if (pb) pb.innerHTML = ''; S.plan = null; S.hplan = null; return; }
    if (act === 'hplan-open') { if (!S.evOk) return toast('רשימת האירועים עוד נטענת, נסו שוב בעוד רגע'); return busy(b, api({ action: 'host-plan', from: j.from, to: j.to, cfg: true })).then(function (r) { if (!r || said(r)) return; var box = $('planBox'); if (box) { box.innerHTML = hplanForm(r, j); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }); }
    if (act === 'hplan-preview') {
      var hw = {}; [].forEach.call($('hplanCard').querySelectorAll('.hpw'), function (x) { hw[x.dataset.pid] = Number(x.value); });
      var evs = hplanEvents(j).map(function (e) { return { tok8: e.tok8, date: e.date, name: e.name, city: e.city, need: e.need }; });
      return busy(b, api({ action: 'host-plan', from: j.from, to: j.to, weights: hw, events: evs })).then(function (r) { if (!r || said(r)) return; S.hplan = r; $('hplanOut').innerHTML = hplanOut(r, j); });
    }
    if (act === 'hplan-save') { if (!S.hplan || !S.hplan.assign.length) return; return busy(b, api({ action: 'host-plan-save', assign: S.hplan.assign })).then(function (r) { if (!r || said(r)) return; S.hplan = null; S.events = null; toast('נשמרו ' + r.saved + ' שיבוצים' + (r.skipped ? ' · ' + r.skipped + ' דולגו' : '')); load(false); }); }
    if (act === 'plan-preview') {
      var card = $('planCard'), slots = [].map.call(card.querySelectorAll('.pslot'), function (r) { return { from: r.querySelector('.pf').value, to: r.querySelector('.pt').value, count: Number(r.querySelector('.pc').value) || 1 }; }).filter(function (x) { return x.from && x.to; }), weights = {};
      [].forEach.call(card.querySelectorAll('.pw'), function (x) { weights[x.dataset.pid] = Number(x.value); });
      if (!slots.length || slots.some(function (x) { return x.to <= x.from; })) return toast('בכל משמרת שעת הסיום אחרי שעת ההתחלה');
      return busy(b, api({ action: 'plan-build', from: j.from, slots: slots, weights: weights })).then(function (r) { if (!r || said(r)) return; S.plan = r; $('planOut').innerHTML = planOut(r, j); });
    }
    if (act === 'plan-save') { if (!S.plan || !S.plan.shifts.length) return; return busy(b, api({ action: 'plan-save', shifts: S.plan.shifts })).then(function (r) { if (!r || said(r)) return; S.plan = null; toast('נשמרו ' + r.saved + ' משמרות' + (r.skipped ? ' · ' + r.skipped + ' דולגו' : '')); load(false); }); }
    if (act === 'week-copy') { var wt = weekText(j); if (!wt) return toast('אין שיבוץ בשבוע הזה'); return copyText(wt, 'הלו״ז הועתק. מדביקים אותו בקבוצה'); }
    if (act === 'avail-msg') return copyText('היי, נא לסמן זמינות לשבוע הבא עד יום חמישי:\n' + location.origin.replace('//go.', '//') + '/week', 'ההודעה הועתקה. מדביקים אותה בקבוצה');   /* 29/12 one link for everybody: the weekly page by phone */
    if (act === 'shift-save') {
      var sl = b.closest('.slot'), sb = { action: 'shift-set', pid: sl.querySelector('.sp').value, date: b.dataset.date, from: sl.querySelector('.sf').value, to: sl.querySelector('.st').value, note: sl.querySelector('.sn').value };
      var send = function (btn) { return busy(btn, api(sb)).then(function (x) {
        if (!x) return;
        if (x.error === 'confirm') { sb.force = true; return askAnyway(sl, flagsHe(x.conflicts) + '.', send); }
        if (x.error === 'conflict') { var nt = sl.querySelector('.note'); if (nt) nt.textContent = 'לא נשמר: ' + flagsHe(x.conflicts); else toast('לא נשמר: ' + flagsHe(x.conflicts)); return; }
        if (said(x)) return; toast('המשמרת נשמרה'); load(false); }); };
      return send(b);
    }
    if (act === 'shift-del' || act === 'host-off') {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'להסיר?'; b.style.color = 'var(--warn)'; b.style.fontSize = '.8rem'; setTimeout(function () { if (b.isConnected) { b.dataset.sure = ''; b.textContent = '×'; b.style.color = ''; b.style.fontSize = ''; } }, 3000); return; }
      var del = act === 'shift-del' ? { action: 'shift-del', id: b.dataset.id, date: b.dataset.date } : { action: 'host-assign', pid: b.dataset.pid, tok8: b.dataset.id.split(':')[0], date: b.dataset.date, name: b.dataset.name, on: false };
      return busy(b, api(del)).then(function (x) { if (!x || said(x)) return; toast('הוסר'); if (act === 'host-off') S.events = null; load(false); });
    }
    if (act === 'doc-open') {
      /* the file comes through a signed-in request; a tab opened after waiting for it is blocked on phones, so the button becomes a link she taps */
      b.disabled = true;
      return fetch(DOC_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key, get: b.dataset.pid }) }).then(function (r) {
        var ct = r.headers.get('Content-Type') || ''; if (!r.ok || ct.indexOf('json') >= 0) throw 0; return r.blob(); }).then(function (bl) {
        var a = document.createElement('a'); a.className = 'ic-btn ic-btn-secondary ic-btn-sm doc-link'; a.href = URL.createObjectURL(bl); a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'לפתיחת הקובץ'; b.replaceWith(a);
      }).catch(function () { b.disabled = false; toast('הקובץ לא נפתח כרגע, נסו שוב'); });
    }
    if (act === 'doc-del') {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'למחוק?'; setTimeout(function () { if (b.isConnected) { b.dataset.sure = ''; b.textContent = 'מחיקה'; } }, 3000); return; }
      b.disabled = true;
      return fetch(DOC_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key, del: b.dataset.pid }) }).then(function (r) { return r.json(); }).then(function (x) { b.disabled = false; if (!x || !x.ok) return toast('לא נמחק כרגע, נסו שוב'); toast('ההסכם נמחק'); load(false); }).catch(function () { b.disabled = false; toast('לא נמחק כרגע, נסו שוב'); });
    }
    if (act === 'rate-save') {
      var pc = b.closest('[data-person]');
      return busy(b, api({ action: 'rate-set', pid: b.dataset.pid, mode: pc.querySelector('.pm').value, rate: pc.querySelector('.pr').value })).then(function (x) { if (!x || said(x)) return; var nr = pc.querySelector('.norate'); if (nr && x.pay) nr.hidden = !!x.pay.rate; toast('התעריף נשמר'); });
    }
    if (act === 'cfg-hours') return busy(b, api({ action: 'cfg-set', cfg: { event_hours: Number($('cfgHours').value) } })).then(function (x) { if (!x || said(x)) return; $('cfgHours').value = x.cfg.event_hours; toast('נשמר'); });
  }
  function onChange(e) {
    var t = e.target, j = S.last;
    if (t.name && /^w[0-6]$/.test(t.name)) { var d = Number(t.name.slice(1)); $('wh' + d).hidden = t.value !== 'hours'; if (t.value !== 'hours') availPatch(null, { dow: d, value: t.value === 'off' ? 'off' : null }); return; }
    if (t.name === 'exKind') { $('exHours').hidden = t.value !== 'hours'; return; }
    if (t.name === 'calKind') { location.hash = t.value === 'host' ? '#calendar:host' : '#calendar:list'; return; }
    if (t.name === 'calMode') { var was = S.calMode; S.cell = null; S.calMode = t.value === 'month' ? 'month' : 'week';
      if (t.value === 'month') S.calFrom = weekStart((S.calFrom > S.today ? S.calFrom : S.today).slice(0, 7) + '-01'); else if (was === 'month') S.calFrom = weekStart(S.today);
      if (t.value === 'week' && !S.arg) { location.hash = '#calendar:list'; return; }   /* the list by day */
      if (t.value === 'board' && S.arg) { location.hash = '#calendar'; return; }
      load(true); return; }
    if (t.classList && t.classList.contains('docf')) {
      var f = t.files && t.files[0]; if (!f) return;
      if (f.size > 5 * 1024 * 1024) { t.value = ''; return toast('הקובץ גדול מדי (עד 5MB)'); }
      var fd = new FormData(); fd.append('pid', t.dataset.pid); fd.append('file', f); t.disabled = true;
      fetch(DOC_API, { method: 'POST', headers: { 'X-Admin-Key': key }, body: fd }).then(function (r) { return r.json(); }).then(function (x) { t.disabled = false; t.value = '';
        if (!x || !x.ok) return toast(x && x.error === 'bad-type' ? 'אפשר להעלות PDF או תמונה' : x && x.error === 'too-big' ? 'הקובץ גדול מדי (עד 5MB)' : 'לא הועלה כרגע, נסו שוב'); toast('ההסכם נשמר'); load(false); }).catch(function () { t.disabled = false; toast('לא הועלה כרגע, נסו שוב'); });
      return;
    }
    if (t.id === 'cfgPay') { t.disabled = true; api({ action: 'cfg-set', cfg: { manager_sees_pay: t.checked } }).then(function (x) { t.disabled = false; if (!x || !x.ok) { t.checked = !t.checked; said(x); return; } j.cfg = x.cfg; $('view').innerHTML = settingsView(j); toast('נשמר'); }); return; }
    if (t.dataset && t.dataset.act === 'host-on' && t.value) {
      var slot = t.closest('[data-day]').querySelector('.slot'), hb = { action: 'host-assign', pid: t.value, tok8: t.dataset.tok8, date: t.dataset.date, name: t.dataset.name, city: t.dataset.city, on: true };
      var send = function (btn) { t.disabled = true; return busy(btn, api(hb)).then(function (x) { t.disabled = false;
        if (!x) return; if (x.error === 'confirm') { hb.force = true; t.value = ''; return askAnyway(slot, flagsHe(x.conflicts) + '.', send); }
        if (said(x)) { t.value = ''; return; } toast('שובצה'); S.events = null; load(false); }); };
      send(null);
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.addEventListener('click', onClick); document.addEventListener('change', onChange);
    window.addEventListener('hashchange', go);
    if (!sid && !key) return gate();
    go();
    /* the clock and the board stay current while the page is open and visible */
    setInterval(function () { if (!document.hidden && S.me && S.view === 'week' && !document.querySelector('.slot .ask, .fixbox .ask')) load(false); }, 60000);
  });
})();
