/* ============================================================================
   ishur.io · humancc.js · the page "מוקד אנושי" (next/humancc.html), 29/12/2026
   ----------------------------------------------------------------------------
   The manager's day-to-day page of the HUMAN call centre. Everything is read from POST /api/cc
   (worker/cc-board.js): action board every 5 seconds while the tab is visible (it stops when the tab
   is hidden and reads at once when it is back), history on demand, and the list of the agents'
   calls from the calls log (POST /api/calls-log, kind 'rep').
   Nothing here turns the centre on, dials a customer or sends a message. Listening rings the
   manager's OWN phone. A clock between two reads runs in the page.
   ========================================================================== */
(function () {
  var CFG = window.ISHUR_CONFIG, $ = function (id) { return document.getElementById(id); };
  var key = ''; try { key = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
  var BASE = ''; try { BASE = CFG.endpoint('status').replace(/\/api\/status$/, ''); } catch (e) {}
  var POLL_MS = 5000, B = null, skew = 0, timer = null, tick = null, routeBusy = 0, R = null, range = 'today';
  var C = { rows: [], cursor: null, open: '', loaded: false }, TR = {};

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(t) { if (window.IshurUX && IshurUX.toast) IshurUX.toast(t); }
  function confirmAsk(t, ok) { return window.askConfirm ? askConfirm(t, { ok: ok }) : Promise.resolve(window.confirm(t)); }
  function post(name, body) {
    body = body || {}; body.admin_key = key;
    return fetch(BASE + '/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { if (r.status === 403) return { ok: false, error: 'gate' }; return r.json(); }).catch(function () { return null; });
  }
  function cc(body) { return post('cc', body); }

  /* 133 → "2:13 דקות" · 3900 → "1:05 שעות" */
  function clock(sec) { sec = Math.max(0, Math.round(Number(sec) || 0)); var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return h ? h + ':' + ('0' + m).slice(-2) : m + ':' + ('0' + s).slice(-2); }
  function dur(sec) { sec = Math.max(0, Math.round(Number(sec) || 0)); return '<span class="hn">' + clock(sec) + '</span> <span class="hu">' + (sec >= 3600 ? 'שעות' : 'דקות') + '</span>'; }
  function hm(ts) { return new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); }
  function dm(ts) { return new Date(ts).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', timeZone: 'Asia/Jerusalem' }); }
  function sameDay(a, b) { return dm(a) === dm(b); }
  function now() { return Date.now() + skew; }
  function fmtPhone(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('972') === 0) d = '0' + d.slice(3); return d.length === 10 ? d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6) : d; }
  var STATE = { call: 'בשיחה', ringing: 'מצלצל', available: 'זמינה', 'break': 'בהפסקה', off: 'לא במשמרת' };
  var UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
  var DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

  /* ── the board ── */
  function stateText(a) {
    if (a.state === 'call') return STATE.call + ' <span class="hn" data-since="' + a.since + '">' + clock((now() - a.since) / 1000) + '</span>';
    return STATE[a.state] || STATE.off;
  }
  function subText(a) {
    if (a.call) return (a.call.dir === 'in' ? 'שיחה נכנסת · ' : 'שיחה יוצאת · ') + esc(a.call.who);
    if (a.state === 'available') return 'זמינה מ-' + hm(a.since);
    if (a.state === 'break') return 'בהפסקה מ-' + hm(a.since);
    return '';
  }
  function agentRow(a) {
    var join = a.call && a.call.can_join && B.me.can_join;
    return '<div class="row agent"><div class="who"><b>' + esc(a.name) + '</b><span class="pill ' + a.state + '"><i></i>' + stateText(a) + '</span><span class="sub">' + subText(a) + '</span></div>'
      + '<div class="facts"><span><b>' + a.answered + '</b> שיחות היום</span><span><b>' + dur(a.talk_s) + '</b> זמן שיחה</span><span>' + (a.last ? 'שיחה אחרונה <b>' + hm(a.last) + '</b>' : 'עוד לא דיברה היום') + '</span></div>'
      + (join ? '<div class="acts"><button class="ic-btn ic-btn-secondary ic-btn-sm" data-join="monitor" data-id="' + esc(a.call.id) + '">האזנה</button>'
        + (B.switches.whisper ? '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-join="whisper" data-id="' + esc(a.call.id) + '">לחישה</button>' : '') + '</div>' : '') + '</div>';
  }
  function paintBoard() {
    var t = B.tiles;
    [['tConn', t.connected], ['tCall', t.in_call], ['tCalls', t.calls], ['tMiss', t.missed]].forEach(function (x) { $(x[0]).textContent = x[1]; $(x[0]).classList.remove('sk'); });
    $('tTalk').innerHTML = dur(t.talk_s); $('tTalk').classList.remove('sk');
    $('tMiss').parentNode.classList.toggle('alert', t.missed > 0);
    $('agents').innerHTML = B.agents.length ? B.agents.map(agentRow).join('') : '<div class="row"><p class="empty">עוד אין נציגות במוקד. מוסיפים נציגה בעמוד <a href="/next/team.html">מוקד</a>.</p></div>';
    $('waiting').innerHTML = (B.waiting || []).map(function (w) { return '<div class="wait"><b>' + esc(w.who) + '</b> · ' + esc(w.state) + ' · מחכה <span class="hn" data-since="' + w.since + '">' + clock((now() - w.since) / 1000) + '</span> דקות</div>'; }).join('');
    var anyLive = B.agents.some(function (a) { return a.call && a.call.can_join; });
    $('joinHint').hidden = !(anyLive && !B.me.can_join);
    $('joinHint').textContent = 'כדי להאזין צריך שהנייד שלך יהיה רשום בעמוד "מוקד", עם המייל שאיתו נכנסת.';
    if (!routeBusy) { R = B.routing.map(function (r) { return { aid: r.aid, name: r.name, on: r.on, available: r.available }; }); paintRouting(); }
    else B.routing.forEach(function (r) { (R || []).forEach(function (x) { if (x.aid === r.aid) x.available = r.available; }); });
    paintNumbers();
    if (document.activeElement !== $('swWhisper')) $('swWhisper').checked = !!B.switches.whisper;
    if (document.activeElement !== $('swTranscribe')) $('swTranscribe').checked = !!B.switches.transcribe;
    $('swTranscribe').disabled = !B.switches.transcribe_ready && !B.switches.transcribe;
    if (!B.switches.transcribe_ready) $('trNote').textContent = 'שירות התמלול עוד לא מחובר למערכת.';
  }
  function load() {
    if (document.hidden) return Promise.resolve();
    return cc({ action: 'board' }).then(function (j) {
      if (!j) return;
      if (j.error === 'gate') { stop(); $('gate').hidden = false; $('main').hidden = true; return; }
      if (!j.ok) { stop(); $('noRole').hidden = false; $('main').hidden = true; return; }
      B = j; skew = (j.at || Date.now()) - Date.now(); window.__hccReads = (window.__hccReads || 0) + 1;
      paintBoard();
    });
  }
  function start() { if (timer) return; load(); timer = setInterval(load, POLL_MS); tick = setInterval(function () { var els = document.querySelectorAll('[data-since]'); for (var i = 0; i < els.length; i++) els[i].textContent = clock((now() - Number(els[i].getAttribute('data-since'))) / 1000); }, 1000); }
  function stop() { clearInterval(timer); clearInterval(tick); timer = tick = null; }

  /* ── listen / whisper ── */
  $('agents').addEventListener('click', function (e) {
    var b = e.target.closest('[data-join]'); if (!b) return;
    var mode = b.getAttribute('data-join'), id = b.getAttribute('data-id');
    var go = function () { b.disabled = true; cc({ action: 'supervise', id: id, mode: mode }).then(function (r) { b.disabled = false; toast((r && r.he) || 'ההאזנה לא התחברה. לנסות שוב.'); }); };
    if (mode === 'whisper') confirmAsk('הטלפון שלך יצלצל. הנציגה תשמע אותך, הלקוח לא. להתחיל?', 'להתחיל').then(function (y) { if (y) go(); }); else go();
  });

  /* ── routing ── */
  function paintRouting() {
    var n = 0;
    $('routing').innerHTML = (R || []).length ? R.map(function (r, i) {
      if (r.on) n++;
      return '<div class="row route' + (r.on ? '' : ' offr') + '"><span class="ord">' + (r.on ? n : '') + '</span><div class="who"><b>' + esc(r.name) + '</b><span class="sub">' + (r.on ? (r.available ? 'זמינה עכשיו' : 'לא זמינה עכשיו') : 'לא מקבלת שיחות נכנסות') + '</span></div>'
        + '<span class="mv"><button type="button" data-mv="-1" data-i="' + i + '" aria-label="להעלות את ' + esc(r.name) + '"' + (i === 0 ? ' disabled' : '') + '>' + UP + '</button><button type="button" data-mv="1" data-i="' + i + '" aria-label="להוריד את ' + esc(r.name) + '"' + (i === R.length - 1 ? ' disabled' : '') + '>' + DOWN + '</button></span>'
        + '<label class="ic-switch"><input type="checkbox" data-ron="' + i + '" aria-label="' + esc(r.name) + ' מקבלת שיחות נכנסות"' + (r.on ? ' checked' : '') + '><i></i></label></div>';
    }).join('') : '';
  }
  function saveRouting(before) {
    routeBusy++; paintRouting();
    cc({ action: 'routing', order: R.map(function (r) { return r.aid; }), off: R.filter(function (r) { return !r.on; }).map(function (r) { return r.aid; }) }).then(function (j) {
      setTimeout(function () { routeBusy--; }, 400);
      if (!j || !j.ok) { R = before; paintRouting(); toast('השינוי לא נשמר. לנסות שוב.'); } else toast('נשמר.');
    });
  }
  $('routing').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mv]'); if (!b || b.disabled) return;
    var i = Number(b.getAttribute('data-i')), j = i + Number(b.getAttribute('data-mv')); if (j < 0 || j >= R.length) return;
    var before = R.map(function (r) { return { aid: r.aid, name: r.name, on: r.on, available: r.available }; }); var x = R[i]; R[i] = R[j]; R[j] = x; saveRouting(before);
  });
  $('routing').addEventListener('change', function (e) {
    var c = e.target.closest('[data-ron]'); if (!c) return;
    var before = R.map(function (r) { return { aid: r.aid, name: r.name, on: r.on, available: r.available }; }); R[Number(c.getAttribute('data-ron'))].on = c.checked; saveRouting(before);
  });

  /* ── history ── */
  function paintHistory(h) {
    if (!h || !h.ok) { $('history').innerHTML = '<p class="empty">הסיכום לא נטען. <button class="ic-btn ic-btn-secondary ic-btn-sm" id="histRetry">לנסות שוב</button></p>'; return; }
    if (!h.rows.length) { $('history').innerHTML = '<p class="empty">עוד אין נציגות במוקד.</p>'; return; }
    var cell = function (r) { return [r.calls, r.answered, r.missed, dur(r.talk_s), r.answered ? dur(r.avg_s) : '–', r.max_s ? dur(r.max_s) : '–']; };
    var head = ['צלצלו אליה', 'ענתה', 'לא ענתה', 'זמן שיחה', 'שיחה ממוצעת', 'השיחה הארוכה'];
    var html = '<div class="tblw"><table class="tbl"><thead><tr><th>נציגה</th>' + head.map(function (x) { return '<th>' + x + '</th>'; }).join('') + '</tr></thead><tbody>'
      + h.rows.map(function (r) { return '<tr><td>' + esc(r.name) + '</td>' + cell(r).map(function (x) { return '<td>' + x + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody>'
      + (h.rows.length > 1 ? '<tfoot><tr><td>סך הכול</td><td>' + h.total.calls + '</td><td>' + h.total.answered + '</td><td>' + h.total.missed + '</td><td>' + dur(h.total.talk_s) + '</td><td></td><td></td></tr></tfoot>' : '') + '</table></div>';
    html += '<div class="rows hcards">' + h.rows.map(function (r) { var c = cell(r); return '<div class="hcard"><b>' + esc(r.name) + '</b><div class="facts">' + head.map(function (x, i) { return '<span>' + x + ' <b>' + c[i] + '</b></span>'; }).join('') + '</div></div>'; }).join('') + '</div>';
    $('history').innerHTML = html;
  }
  function loadHistory() { $('history').innerHTML = '<div class="rows"><div class="row skrow"></div></div>'; var r = range; cc({ action: 'history', range: r }).then(function (h) { if (r === range) paintHistory(h); }); }
  $('range').addEventListener('change', function (e) { if (e.target.name === 'range') { range = e.target.value; loadHistory(); } });
  $('history').addEventListener('click', function (e) { if (e.target.id === 'histRetry') loadHistory(); });

  /* ── the calls of the agents ── */
  function isoDay(ts) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts)); }
  function callRow(c) {
    var inb = /^in_/.test(c.id), who = c.name || fmtPhone(c.phone) || 'מספר לא מוכר', talked = c.duration_s > 0;
    var open = C.open === c.id;
    var h = '<div class="row callr" role="button" tabindex="0" aria-expanded="' + open + '" data-call="' + esc(c.id) + '"><div class="who"><b>' + esc(who) + '</b><span class="pill ' + (talked ? 'ok' : 'no') + '">' + esc(c.answer || (talked ? 'שיחה' : 'לא נענתה')) + '</span>'
      + '<span class="sub">' + (inb ? 'נכנסת' : 'יוצאת') + ' · ' + esc(c.agent) + ' · ' + (sameDay(c.ts, Date.now()) ? 'היום' : dm(c.ts)) + ' ' + hm(c.ts) + '</span></div>'
      + '<span class="len">' + (talked ? dur(c.duration_s) : '') + '</span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></div>';
    if (open) h += '<div class="drawer" data-drawer="' + esc(c.id) + '">' + drawer(c) + '</div>';
    return h;
  }
  function drawer(c) {
    var t = TR[c.id], h = '';
    h += c.recording && window.IshurRec ? IshurRec.html({ id: c.id, name: c.recording_name, duration_s: c.duration_s }) : '<p class="m">אין הקלטה לשיחה הזו.</p>';
    h += '<h3>תמלול</h3>';
    var text = (t && t.text) || c.transcript || '';
    if (!t && !text) h += '<div class="skrow" style="height:44px;border-radius:8px"></div>';
    else if (text) h += '<p class="txt" dir="auto">' + esc(text) + '</p>';
    else h += '<p class="m">אין תמלול לשיחה הזו.</p>';
    h += '<div class="dacts">' + (t && !text && t.can_make ? '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-make="' + esc(c.id) + '">להכין תמלול</button>' : '')
      + (c.recording ? '<button class="ic-btn ic-btn-secondary ic-btn-sm" data-link="' + esc(c.id) + '">העתקת קישור להקלטה</button>' : '') + '</div>';
    return h;
  }
  function paintCalls() {
    $('calls').innerHTML = C.rows.length ? C.rows.map(callRow).join('') : (C.loaded ? '<div class="row"><p class="empty">עוד אין שיחות של נציגות בשבוע האחרון.</p></div>' : '<div class="row skrow"></div>');
    $('callsMore').hidden = !C.cursor;
  }
  function loadCalls(more) {
    var to = isoDay(Date.now()), from = isoDay(Date.now() - 6 * 86400e3), body = { kind: 'rep', from: from, to: to, limit: 30 };
    if (more && C.cursor) body.cursor = C.cursor;
    $('callsMore').disabled = true;
    post('calls-log', body).then(function (j) {
      $('callsMore').disabled = false; C.loaded = true;
      if (j && j.ok) { C.rows = (more ? C.rows : []).concat(j.rows || []); C.cursor = j.cursor || null; }
      paintCalls();
    });
  }
  function openCall(id) {
    if (window.IshurRec) IshurRec.pauseAll($('calls'));
    C.open = C.open === id ? '' : id; paintCalls();
    if (C.open && !TR[id]) cc({ action: 'transcript', id: id }).then(function (t) { TR[id] = (t && t.ok) ? t : { text: '', can_make: false }; if (C.open === id) repaintDrawer(id); });
  }
  function repaintDrawer(id) {
    var el = document.querySelector('[data-drawer="' + id + '"]'), c = C.rows.filter(function (x) { return x.id === id; })[0];
    if (el && c && !el.querySelector('.recp[data-state=playing]')) el.innerHTML = drawer(c);
  }
  $('calls').addEventListener('click', function (e) {
    var mk = e.target.closest('[data-make]');
    if (mk) { mk.disabled = true; mk.textContent = 'מכין תמלול…'; var id = mk.getAttribute('data-make');
      cc({ action: 'transcribe', id: id }).then(function (r) { if (r && r.ok) { TR[id] = { text: r.text, can_make: false }; } else { mk.disabled = false; mk.textContent = 'להכין תמלול'; toast((r && r.he) || 'התמלול לא הצליח. אפשר לנסות שוב.'); } if (r && r.ok) repaintDrawer(id); }); return; }
    var ln = e.target.closest('[data-link]');
    if (ln) { ln.disabled = true; post('call-link', { id: ln.getAttribute('data-link') }).then(function (r) { ln.disabled = false;
      if (r && r.ok && r.url) { var done = function () { toast('הקישור הועתק. הוא פתוח ' + r.days + ' ימים.'); }; if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(r.url).then(done, function () { window.prompt('הקישור להקלטה', r.url); }); else window.prompt('הקישור להקלטה', r.url); }
      else toast('אין קישור להקלטה הזו.'); }); return; }
    if (e.target.closest('.drawer')) return;
    var row = e.target.closest('[data-call]'); if (row) openCall(row.getAttribute('data-call'));
  });
  $('calls').addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-call]')) { e.preventDefault(); openCall(e.target.getAttribute('data-call')); } });
  $('callsMore').addEventListener('click', function () { loadCalls(true); });

  /* ── numbers and switches ── */
  function paintNumbers() {
    var n = B.numbers, card = function (title, x, none, onT, offT) {
      return '<div class="ncard"><h3>' + title + '</h3><div class="big hn">' + (x.number ? esc(x.number) : '–') + '</div><div class="st ' + (x.on && x.ready ? 'on' : 'offs') + '">' + (!x.number || !x.ready ? none : x.on ? onT : offT) + '</div></div>';
    };
    $('numbers').innerHTML = card('מספר המוקד · שיחות נכנסות', n.inbound, n.inbound.number ? 'ההגדרה של המספר עוד לא הושלמה.' : 'עוד לא נרכש מספר למוקד.', 'פעיל: שיחות מופנות לנציגות.', 'כבוי: מי שמתקשר שומע צליל תפוס.')
      + card('מספר יוצא · חיוג מוקלט', n.outbound, n.outbound.number ? 'ההגדרה של החיוג עוד לא הושלמה.' : 'עוד לא הוגדר מספר יוצא.', 'פעיל: הלקוח רואה את המספר הזה.', 'כבוי: הנציגות לא מחייגות דרך המערכת.')
      + '<div class="ncard"><h3>הטלפונים של הנציגות</h3>' + (n.agents.length ? '<ul>' + n.agents.map(function (a) { return '<li><span>' + esc(a.name) + '</span><span class="hn">' + esc(a.phone) + '</span></li>'; }).join('') + '</ul>' : '<div class="st offs">עוד אין נציגות.</div>') + '</div>';
  }
  function bindSwitch(id, name, askOn) {
    $(id).addEventListener('change', function () {
      var el = this, on = el.checked;
      var go = function () { cc({ action: 'set', name: name, on: on }).then(function (r) { if (!r || !r.ok) { el.checked = !on; toast('השינוי לא נשמר. לנסות שוב.'); } else { toast(on ? 'הופעל.' : 'כובה.'); el.blur(); load(); if (name === 'transcribe') { TR = {}; if (C.open) openCallRefresh(); } } }); };
      if (on) confirmAsk(askOn, 'הפעלה').then(function (y) { if (y) go(); else el.checked = false; }); else go();
    });
  }
  function openCallRefresh() { var id = C.open; cc({ action: 'transcript', id: id }).then(function (t) { TR[id] = (t && t.ok) ? t : { text: '', can_make: false }; if (C.open === id) repaintDrawer(id); }); }
  bindSwitch('swWhisper', 'whisper', 'להפעיל לחישה? ליד כל שיחה חיה יופיע כפתור "לחישה". הנציגה תשמע את המנהל, הלקוח לא.');
  bindSwitch('swTranscribe', 'transcribe', 'להפעיל תמלול? בכל שיחה מוקלטת יופיע כפתור "להכין תמלול". יש עלות קטנה לכל שיחה שמתמללים.');

  /* ── start ── */
  if (!key) { $('gate').hidden = false; return; }
  $('main').hidden = false;
  if (window.IshurRec) IshurRec.bind($('calls'));
  document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });
  if (!document.hidden) start();
  loadHistory(); loadCalls(false);
})();
