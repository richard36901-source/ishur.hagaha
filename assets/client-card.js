/* assets/client-card.js — the client card of next/clients.html: hostesses on the event, the status strip, the list rows
   that still need a hostess.

   ONE source of truth, the staff module (worker/crew.js, the hostess screen):
     read   POST /api/journal-hostess {}                               → events[{tok8, date, need, assigned:[phone]}], staff[{phone, name}]
            POST /api/crew {action:'read', view:'team', from, to}      → people, shifts, avail (who is free on a date)
     write  POST /api/crew {action:'host-assign', pid, tok8, date, on} → {assigned:[phone]}  (KV hostassign:<tok8> + the pay shift)
   `force` is never sent from here: a clash or a day off comes back as {ok:false, error:'confirm', conflicts} and is shown.
   Assigning sends nothing. The only message tied to an assignment is the existing event-day cron (worker/hostess-pay.js
   hostessDayMessages, from 09:00 on the event day): so an assignment made ON the event day asks first.

   window.IshurClientCard: load · info · needs · label · sortFirst · sortRows · freeOf · nextSend · attention · stripHost · hostBlock · pick · remove
   The functions that only compute are also what worker/test/client-card.test.mjs runs. */
(function (root) {
  'use strict';
  if (root.IshurClientCard) return;
  var OVER_MS = 120000;   /* KV list() lags its own writes: the answer of a write wins over a read for two minutes */
  var S = { state: 'none', ev: {}, staff: {}, over: {}, alc: {} };   /* alc (29/12 worker/alcohol.js): {tok8: {phone}} of the events that bought ניהול אלכוהול */
  var ALC_MISSING = 'ניהול אלכוהול · חסרה דיילת';
  var CONFLICT_HE = { 'same-day': 'משובצת לאירוע נוסף באותו יום', unavailable: 'סימנה שהיא לא זמינה', overlap: 'כבר משובצת בשעות האלה', shabbat: 'שבת', holiday: 'חג או ערב חג' };
  var PHONE = /^9725\d{8}$/;

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function today(now) { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(now || Date.now())); } catch (e) { return new Date(now || Date.now()).toISOString().slice(0, 10); } }
  function validDate(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')); }
  function dmy(d) { var s = String(d || '').slice(0, 10); return validDate(s) ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(2, 4) : s; }
  function daysTo(date, now) { return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(today(now) + 'T00:00:00Z')) / 864e5); }
  function local(ph) { return '0' + String(ph).slice(3); }

  /* the answer of /api/journal-hostess → the store. → true when it was a usable answer */
  function take(j) {
    if (!j || j.ok !== true || !Array.isArray(j.events)) return false;
    var ev = {}, staff = {};
    (j.staff || []).forEach(function (s) { if (s && PHONE.test(String(s.phone)) && s.name) staff[s.phone] = String(s.name); });
    j.events.forEach(function (x) {
      if (!x || !/^[0-9a-f]{8}$/.test(String(x.tok8 || '')) || ev[x.tok8]) return;   /* the first row of an event is the one on its own date */
      ev[x.tok8] = { date: String(x.date || '').slice(0, 10), need: Math.max(0, Math.round(Number(x.need) || 0)), assigned: (Array.isArray(x.assigned) ? x.assigned : []).map(String), name: String(x.name || ''), city: String(x.city || '') };
    });
    var alc = {}; if (j.alcohol && typeof j.alcohol === 'object') Object.keys(j.alcohol).forEach(function (t) { var a = j.alcohol[t]; if (/^[0-9a-f]{8}$/.test(t) && a) alc[t] = { phone: PHONE.test(String(a.phone || '')) ? String(a.phone) : '' }; });
    S.ev = ev; S.staff = staff; S.alc = alc; S.state = 'ok';
    return true;
  }
  /* api(name, body) → fetch Response promise (the page's own caller). Never throws; a refusal (not a team lead) is remembered. */
  function load(api) {
    return api('journalHostess', { live: 1 }).then(function (r) {
      if (r.status === 403) { S.state = 'denied'; return false; }
      return (r.ok ? r.json() : Promise.resolve(null)).then(function (j) { if (take(j)) return true; if (S.state !== 'ok') S.state = 'fail'; return false; });
    }).catch(function () { if (S.state !== 'ok') S.state = 'fail'; return false; });
  }
  /* what the staff module knows about this event's hostesses. null = not known (not loaded, refused, failed): show nothing */
  function info(e, now) {
    if (S.state !== 'ok' || !e || !e.token) return null;
    var t8 = String(e.token).slice(0, 8), x = S.ev[t8] || null, o = S.over[t8];
    var date = validDate(x && x.date) ? x.date : String(e.date || '').slice(0, 10);
    var asg = x ? x.assigned : [];
    if (o && (now || Date.now()) - o.at < OVER_MS) asg = o.assigned;
    asg = asg.filter(function (ph) { return PHONE.test(ph); });
    var need = x ? x.need : 0;
    return { tok8: t8, date: date, need: need, missing: Math.max(0, need - asg.length), days: validDate(date) ? daysTo(date, now) : null,
      assigned: asg.map(function (ph) { return { phone: ph, name: S.staff[ph] || local(ph) }; }), name: (x && x.name) || e.name || e.client || '', city: (x && x.city) || '' };
  }
  /* does this row still need a hostess? Past, cancelled and held events never do. → null | {missing, days, urgent, label} */
  function needs(e, fl, now) {
    var i = info(e, now);
    if (!i || i.days === null || i.days < 0 || (e && e.cancelled) || (fl && fl.hold)) return null;
    var al = alcohol(e), alMiss = !!(al && al.missing);   /* 29/12: an event that bought ניהול אלכוהול needs its one alcohol hostess too */
    if (!i.missing && !alMiss) return null;
    var urgent = i.days <= 7;
    if (!i.missing) return { missing: 0, alcohol: true, days: i.days, urgent: urgent, label: urgent ? label(0, i.days).replace('חסרה דיילת', ALC_MISSING) : ALC_MISSING };
    var out = { missing: i.missing, days: i.days, urgent: urgent, label: label(i.missing, urgent ? i.days : null) };
    if (alMiss) { out.alcohol = true; out.label += ' + אלכוהול'; }
    return out;
  }
  /* the alcohol add-on of this event. null = not bought (or not known). → {phone, name, missing} */
  function alcohol(e) {
    if (S.state !== 'ok' || !e || !e.token) return null;
    var a = S.alc[String(e.token).slice(0, 8)]; if (!a) return null;
    return { phone: a.phone, name: a.phone ? (S.staff[a.phone] || local(a.phone)) : '', missing: !a.phone };
  }
  function label(missing, days) {
    var base = missing > 1 ? 'חסרות ' + missing + ' דיילות' : 'חסרה דיילת';
    if (days === null || days === undefined) return base;
    return base + ' · ' + (days === 0 ? 'היום' : days === 1 ? 'מחר' : 'עוד ' + days + ' ימים');
  }
  /* rows that need a hostess first (the nearest event first among them); every other row keeps its place */
  function sortFirst(rows, needOf) {
    return rows.map(function (e, i) { return { e: e, i: i, n: needOf(e) }; }).sort(function (a, b) {
      if (!a.n !== !b.n) return a.n ? -1 : 1;
      if (a.n && b.n && a.n.days !== b.n.days) return a.n.days - b.n.days;
      return a.i - b.i;
    }).map(function (x) { return x.e; });
  }
  /* the clients table sorted by one column. k: name | state | date | rsvp | pack | paid | closed; dir: asc | desc.
     A row with no value for the column (no date, no list, nothing paid) is last in both directions. Equal rows keep their order.
     stateOf(e) → the text of the row's status pill (the page's own rowState). */
  function sortRows(rows, k, dir, stateOf) {
    var num = function (v) { var t = String(v == null ? '' : v).replace(/[^\d.]/g, ''); return t === '' ? null : Number(t); };
    var dt = function (v) { var t = String(v || '').slice(0, 10); return validDate(t) ? t : null; };
    var val = { name: function (e) { return String(e.client || e.name || '').trim() || null; }, state: function (e) { return (stateOf && stateOf(e)) || null; },
      date: function (e) { return dt(e.date); }, closed: function (e) { return dt(e.paid_at); },
      rsvp: function (e) { return Number(e.guests) > 0 ? Number(e.confirmed) || 0 : null; }, pack: function (e) { return String(e.plan || '').trim() || null; }, paid: function (e) { return num(e.sum); } }[k];
    if (!val) return rows.slice();
    var sgn = dir === 'desc' ? -1 : 1;
    return rows.map(function (e, i) { return { e: e, i: i, v: val(e) }; }).sort(function (a, b) {
      if ((a.v === null) !== (b.v === null)) return a.v === null ? 1 : -1;
      if (a.v === null) return a.i - b.i;
      var c = typeof a.v === 'number' ? a.v - b.v : String(a.v).localeCompare(String(b.v), 'he', { numeric: true });
      if (!c && k === 'pack') c = (num(a.e.tier) || 0) - (num(b.e.tier) || 0);
      return c ? c * sgn : a.i - b.i;
    }).map(function (x) { return x.e; });
  }
  /* who is free on the event's date, from the team read of /api/crew. The same two rules as worker/crew.js conflictsOf for a
     hostess: not on another event that day, and no full day off. Whoever is already on this event is left out. */
  function freeOf(team, i) {
    if (!team || team.ok !== true || !Array.isArray(team.people) || !i) return null;
    var have = {}; i.assigned.forEach(function (a) { have[a.phone] = 1; });
    return team.people.filter(function (p) {
      if (!p || p.role !== 'hostess' || !/^h9725\d{8}$/.test(String(p.pid)) || have[String(p.pid).slice(1)]) return false;
      var a = (team.avail || {})[p.pid];
      if (a && a[i.date] && a[i.date].state === 'off') return false;
      return !(team.shifts || []).some(function (s) { return s && s.kind === 'hostess' && s.pid === p.pid && s.date === i.date && s.tok8 !== i.tok8; });
    }).map(function (p) { return { pid: p.pid, phone: String(p.pid).slice(1), name: String(p.name || '') }; });
  }
  /* the next send of the event, from the sends of the board read (status view:'dashboard'). → null | {label, date, state, state_he} */
  function nextSend(sends, now) {
    var t = today(now), run = null, next = null;
    (sends || []).forEach(function (s) {
      if (!s) return;
      var d = String(s.date || '').slice(0, 10);
      if (s.status === 'running' && !run) run = s;
      if (s.status === 'scheduled' && validDate(d) && d >= t && (!next || d < String(next.date).slice(0, 10))) next = s;
    });
    var s = run || next; if (!s) return null;
    return { label: String(s.label || ''), date: String(s.date || '').slice(0, 10), state: s.status, state_he: s.status === 'running' ? 'בתהליך' : 'מתוזמן' };
  }
  var SEND_HE = { sent: 'בוצע', running: 'בתהליך', scheduled: 'מתוזמן', passed: 'עבר' };
  /* the open items of the event, the most urgent first. x = {payWait, stdPending, invitePending, host: needs()} */
  function attention(e, fl, x) {
    e = e || {}; fl = fl || {}; x = x || {};
    var out = [], h = x.host || null, future = !validDate(String(e.date || '').slice(0, 10)) || String(e.date).slice(0, 10) >= today(x.now);
    if (e.cancelled) return out;
    if (fl.client_stop) out.push({ key: 'client-stop', tone: 'crit', text: 'הלקוח עצר את השליחות', tab: 'client' });
    else if (fl.hold) out.push({ key: 'hold', tone: 'crit', text: 'השליחות מוקפאות', tab: 'client' });
    if (x.payWait) out.push({ key: 'unpaid', tone: 'crit', text: 'ממתין לתשלום', tab: 'pay' });   /* the mark the owner sets in the card (admin action pay-wait) */
    if (h && h.urgent) out.push({ key: 'host', tone: 'crit', text: h.label, tab: 'overview' });
    if (x.invitePending) out.push({ key: 'wording', tone: 'warn', text: 'נוסח ההזמנה ממתין לאישור Meta', tab: 'sends' });
    if (x.stdPending) out.push({ key: 'std-wording', tone: 'warn', text: 'נוסח Save the Date ממתין לאישור Meta', tab: 'sends' });
    if (future && !e.file_uploaded) out.push({ key: 'no-list', tone: 'warn', text: 'אין רשימת מוזמנים', tab: 'overview' });
    if (h && !h.urgent) out.push({ key: 'host', tone: 'warn', text: h.label, tab: 'overview' });
    if (fl.active === false && !fl.hold && !fl.client_stop) out.push({ key: 'inactive', tone: 'warn', text: 'האירוע מסומן לא פעיל', tab: 'client' });
    return out;
  }
  function stripHost(i) {
    if (!i) return '';
    if (!i.need) return i.assigned.length ? 'שויכו ' + i.assigned.length : 'לא הוזמנו';
    if (i.missing) return i.missing === 1 ? 'חסרה 1' : 'חסרות ' + i.missing;
    return 'שויכו ' + i.assigned.length + ' מתוך ' + i.need;
  }
  /* the "דיילות" block of the card (inner HTML). '' = nothing to show. 29/12: with one more line when the event bought ניהול אלכוהול
     (the alcohol hostess is assigned on the hostess calendar, where the day's staff is in view). */
  function hostBlock(e, now) {
    var h = hostBlockOf(e, now), al = alcohol(e); if (!al) return h;
    var d = String((info(e, now) || {}).date || '');
    return h + '<p class="cc-line" data-host="alcohol"><span>' + (al.missing ? ALC_MISSING : 'ניהול אלכוהול · ' + esc(al.name)) + '</span><span aria-hidden="true"> · </span><a class="cc-link" href="calendar.html' + (validDate(d) ? '#d=' + d : '') + '">' + (al.missing ? 'שיבוץ ביומן הדיילות' : 'ביומן הדיילות') + '</a></p>';
  }
  function hostBlockOf(e, now) {
    var i = info(e, now); if (!i) return '';
    if (!i.need && !i.assigned.length) return '<p class="cc-line" data-host="none"><span>לא הוזמנו דיילות</span><span aria-hidden="true"> · </span><button type="button" class="cc-link" data-cc="host-add">הוספה</button></p>';
    var past = i.days !== null && i.days < 0, urgent = i.missing && i.days !== null && i.days <= 7 && !past;
    var head = '<div class="cc-hh"><span class="cc-count num" data-host="count">' + (i.need ? i.assigned.length + ' מתוך ' + i.need : String(i.assigned.length)) + '</span>' +
      (i.missing && !past ? '<span class="cr-b ' + (urgent ? 'crit' : 'warn') + '" data-host="missing">' + esc(label(i.missing, urgent ? i.days : null)) + '</span>' : i.need ? '<span class="cr-b good" data-host="full">שויכו כולן</span>' : '') +
      (validDate(i.date) ? '<span class="mg-note num">' + esc(dmy(i.date)) + '</span>' : '') + '</div>';
    var rows = i.assigned.map(function (a) {
      return '<div class="cc-hr" data-host-row="' + esc(a.phone) + '"><span class="cc-hn" dir="auto">' + esc(a.name) + '</span><button type="button" class="cc-rm ic-btn ic-btn-secondary ic-btn-sm" data-cc="host-rm" data-phone="' + esc(a.phone) + '" aria-label="הסרת ' + esc(a.name) + ' מהאירוע">הסרה</button></div>';
    }).join('');
    var add = i.missing && !past ? '<div class="cc-ha"><button type="button" class="mg-btn p ic-btn ic-btn-primary" data-cc="host-pick" aria-haspopup="dialog" aria-expanded="false">שיוך דיילת</button></div>' : '';
    return head + (rows || '<p class="mg-note cc-pad">עוד לא שויכה דיילת לאירוע.</p>') + add;
  }

  /* ── the list of the free hostesses, opened in place (from a list row or from the card) ── */
  var open = null;
  function closePick(focus) {
    if (!open) return;
    document.removeEventListener('keydown', open.key, true); document.removeEventListener('pointerdown', open.out, true);
    root.removeEventListener('resize', open.close);
    open.el.remove(); var a = open.anchor; open = null;
    if (a && a.isConnected) { a.setAttribute('aria-expanded', 'false'); if (focus) a.focus(); }
  }
  function place(el, anchor) {
    var vw = document.documentElement.clientWidth, vh = root.innerHeight;
    if (vw <= 600) { el.style.left = '12px'; el.style.right = '12px'; el.style.width = 'auto'; el.style.top = 'auto'; el.style.bottom = '12px'; return; }
    var r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    var left = Math.max(12, Math.min(vw - w - 12, r.right - w)), top = r.bottom + 6;
    if (top + h > vh - 12) top = Math.max(12, r.top - h - 6);
    el.style.left = left + 'px'; el.style.top = top + 'px';
  }
  /* o = {api, toast, confirm, done, staffUrl} */
  function pick(anchor, e, o) {
    var same = open && open.anchor === anchor; closePick(); if (same) return;
    var i = info(e); if (!i || !validDate(i.date)) { o.toast('לאירוע אין תאריך, אי אפשר לשייך'); return; }
    var el = document.createElement('div'); el.className = 'cc-pick'; el.id = 'ccPick'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'שיוך דיילת'); el.setAttribute('data-live-hold', '');
    el.innerHTML = '<div class="cc-pick-h"><b>דיילות פנויות ב-<span class="num">' + esc(dmy(i.date)) + '</span></b>' + (i.need ? '<span class="mg-note num" data-pick="count">' + i.assigned.length + ' מתוך ' + i.need + '</span>' : '') + '</div><div class="cc-pick-b" data-pick="body"><p class="mg-note cc-pad" role="status">טוען…</p></div>';
    document.body.appendChild(el); anchor.setAttribute('aria-expanded', 'true');
    var body = el.querySelector('[data-pick="body"]');
    var st = { el: el, anchor: anchor, close: function () { closePick(); },
      key: function (ev) { if (ev.key === 'Escape' && !document.querySelector('.ux-dlg,.ic-dlg')) { ev.preventDefault(); ev.stopPropagation(); closePick(true); } },
      out: function (ev) { if (!el.contains(ev.target) && ev.target !== anchor && !(anchor.contains && anchor.contains(ev.target)) && !(ev.target.closest && ev.target.closest('.ux-dlg,.ux-dlg-bg,.ic-dlg,.ic-dlg-bg'))) closePick(); } };
    open = st; document.addEventListener('keydown', st.key, true); document.addEventListener('pointerdown', st.out, true); root.addEventListener('resize', st.close);
    place(el, anchor);
    var staffUrl = o.staffUrl || '/crew.html';
    function fill(note) {
      return o.api('crew', { action: 'read', view: 'team', from: i.date, to: i.date, live: 1 }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (team) {
        if (open !== st) return;
        var list = freeOf(team, i), top = note ? '<p class="cc-pick-n" role="alert">' + esc(note) + '</p>' : '';
        if (!list) body.innerHTML = top + '<p class="mg-note cc-pad" data-pick="fail">הרשימה לא נטענה. <a href="' + esc(staffUrl) + '" target="_blank" rel="noopener">למסך הצוות</a></p>';
        else if (!list.length) body.innerHTML = top + '<p class="cc-pad" data-pick="none">אין דיילת פנויה ב-<span class="num">' + esc(dmy(i.date)) + '</span></p><a class="cc-pick-l" href="' + esc(staffUrl) + '" target="_blank" rel="noopener">למסך הצוות</a>';
        else body.innerHTML = top + list.map(function (p) { return '<button type="button" class="cc-opt" data-pick-phone="' + esc(p.phone) + '"><span dir="auto">' + esc(p.name) + '</span></button>'; }).join('');
        place(el, anchor);
        var f = body.querySelector('.cc-opt, a'); if (f) f.focus({ preventScroll: true });
      });
    }
    body.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-pick-phone]'); if (!b || b.disabled) return;
      var phone = b.dataset.pickPhone, name = b.textContent.trim();
      /* the event-day cron writes to an assigned hostess from 09:00 on the event day: an assignment made that day asks first */
      var ask = i.days === 0 ? o.confirm('האירוע היום. אחרי השיוך ' + name + ' מקבלת היום הודעת וואטסאפ אוטומטית עם קישור הדיווח שלה (ההודעה הקבועה של יום האירוע).', { title: 'לשייך דיילת לאירוע של היום?', ok: 'שיוך' }) : Promise.resolve(true);
      ask.then(function (yes) {
        if (!yes || open !== st) return;
        [].forEach.call(body.querySelectorAll('.cc-opt'), function (x) { x.disabled = true; });
        set(o.api, i, phone, true).then(function (r) {
          if (r.ok) { var left = Math.max(0, i.need - r.assigned.length); closePick(); o.toast('שויכה: ' + name + (left ? ' · ' + label(left, null) : '')); o.done(); return; }
          if (open !== st) return;
          fill(r.error === 'confirm' ? 'לא שויכה: ' + (r.conflicts.map(function (c) { return CONFLICT_HE[c] || c; }).join(', ') || 'יש התנגשות') + '. משבצים בכל זאת רק ממסך הצוות.' : r.error === 'not-allowed' || r.error === 'no-access' ? 'אין הרשאה לשבץ.' : 'לא שויכה. לנסות שוב.');
        });
      });
    });
    fill('');
  }
  function set(api, i, phone, on) {
    return api('crew', { action: 'host-assign', pid: 'h' + phone, tok8: i.tok8, date: i.date, name: i.name, city: i.city, on: !!on }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok === true && Array.isArray(j.assigned)) {
        var a = j.assigned.map(String);
        S.over[i.tok8] = { assigned: a, at: Date.now() };
        if (S.ev[i.tok8]) S.ev[i.tok8].assigned = a.slice();
        return { ok: true, assigned: a };
      }
      return { ok: false, error: (j && j.error) || 'failed', conflicts: (j && j.conflicts) || [] };
    }).catch(function () { return { ok: false, error: 'network', conflicts: [] }; });
  }
  function remove(e, phone, o) {
    var i = info(e); if (!i) return Promise.resolve(false);
    var who = (i.assigned.filter(function (a) { return a.phone === phone; })[0] || {}).name || local(phone);
    return o.confirm(who + ' יורדת מהאירוע הזה. לא נשלחת לה הודעה.', { title: 'להסיר את הדיילת מהאירוע?', ok: 'הסרה', danger: true }).then(function (yes) {
      if (!yes) return false;
      return set(o.api, i, phone, false).then(function (r) { o.toast(r.ok ? 'הוסרה: ' + who : 'לא הוסרה. לנסות שוב.'); if (r.ok) o.done(); return r.ok; });
    });
  }

  root.IshurClientCard = { load: load, info: info, needs: needs, alcohol: alcohol, label: label, sortFirst: sortFirst, sortRows: sortRows, freeOf: freeOf, nextSend: nextSend, attention: attention, stripHost: stripHost, hostBlock: hostBlock,
    pick: pick, remove: remove, closePick: closePick, state: function () { return S.state; }, SEND_HE: SEND_HE, dmy: dmy, _take: take, _store: S };
})(typeof window !== 'undefined' ? window : globalThis);
