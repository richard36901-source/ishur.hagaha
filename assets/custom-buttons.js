/* ============================================================================
   ishur.io · assets/custom-buttons.js · the client's own answer buttons (Richard 28/11)
   ----------------------------------------------------------------------------
   "בנוסח אישי … 'הוסף כפתור' … ובלוח הבקרה לפי מה שהוסיפו יהיה מוצג … לגבי לא ענו תמיד יישאר מתלבטים."

   Two parts, both used by dashboard.html through a few small hooks:
     IshurCustomButtons — the button editor inside the "נוסח בהתאמה אישית" dialog: the house three to start with,
                          "הוסף כפתור", text (≤ 25, live counter), meaning (מגיע / לא מגיע / אולי, required), an
                          optional label for the board, reorder, delete, preview (the board's own WhatsApp preview).
                          The rules are the worker's (worker/btn-map.js validateButtons) — kept equal by a test.
     IshurChoices       — the board side: data.parts = {choices:[{id,label,mean}], labels, answers:{guest id: id}}.
                          A choice counts only while the guest's answer matches its meaning; a guest who never
                          answered is always the terms word for "no answer" (IshurTerms), never a custom label.
   Strings are Hebrew; assets/i18n.js translates them (assets/i18n/<lang>.json). Icons: assets/icons.js.
   Selects are taken over by assets/menu.js.
   ========================================================================== */
(function () {
  'use strict';
  var MAX = 6, CHARS = 25, LABEL = 30;
  var DEFAULTS = [{ text: 'מגיע/ה', mean: 'yes' }, { text: 'לא מגיע/ה', mean: 'no' }, { text: 'עדיין לא ידוע', mean: 'maybe' }];
  var MEANS = [['yes', 'מגיע'], ['no', 'לא מגיע'], ['maybe', 'אולי']];
  var STATUS_OF = { yes: 'confirmed', no: 'declined', maybe: 'undecided' };
  var ERR = {
    'no-buttons': 'צריך לפחות כפתור אחד', 'too-many': 'עד 6 כפתורים', empty: 'כפתור בלי טקסט',
    'too-long': 'עד 25 תווים לכפתור', 'emoji-only': 'כפתור צריך מילים, לא רק אימוג׳י', 'bad-chars': 'בלי סוגריים בכפתור',
    duplicate: 'שני כפתורים עם אותו טקסט', 'no-meaning': 'חסרה משמעות לכפתור', 'need-yes': 'צריך לפחות כפתור אחד שמשמעותו מגיע',
    'need-no': 'צריך לפחות כפתור אחד שמשמעותו לא מגיע'
  };
  function T(s) { return window.IshurTerms ? window.IshurTerms.t(s) : s; }
  function ic(n) { return window.IshurIcons ? window.IshurIcons.svg(n) : ''; }
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function len(s) { return Array.from(String(s || '')).length; }
  function normText(s) {
    return String(s == null ? '' : s).replace(/[‎‏‪-‮⁦-⁩]/g, '')
      .replace(/[\p{Extended_Pictographic}️‍]/gu, ' ').replace(/[!.,?׃:;"'()\-–]/g, ' ')
      .replace(/מגיע\/ה|מגיעה|מגיעים|מגיעות/g, 'מגיע').replace(/\s+/g, ' ').trim();
  }

  /* the same rules as worker/btn-map.js validateButtons → {buttons} | {error, at} */
  function validate(list) {
    if (!Array.isArray(list) || !list.length) return { error: 'no-buttons' };
    if (list.length > MAX) return { error: 'too-many' };
    var out = [], seen = {};
    for (var i = 0; i < list.length; i++) {
      var x = list[i] || {};
      var text = String(x.text == null ? '' : x.text).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!text) return { error: 'empty', at: i };
      if (len(text) > CHARS) return { error: 'too-long', at: i };
      if (!/[\p{L}\p{N}]/u.test(text)) return { error: 'emoji-only', at: i };
      if (/[{}<>]/.test(text)) return { error: 'bad-chars', at: i };
      var k = normText(text); if (seen[k]) return { error: 'duplicate', at: i }; seen[k] = 1;
      if (!STATUS_OF[x.mean]) return { error: 'no-meaning', at: i };
      out.push({ text: text, mean: x.mean, label: String(x.label == null ? '' : x.label).replace(/\s+/g, ' ').replace(/[{}<>]/g, '').trim().slice(0, LABEL) });
    }
    if (!out.some(function (b) { return b.mean === 'yes'; })) return { error: 'need-yes' };
    if (!out.some(function (b) { return b.mean === 'no'; })) return { error: 'need-no' };
    return { buttons: out };
  }

  /* ── the editor ─────────────────────────────────────────────────────────── */
  var state = { list: null, draft: null };
  function rowHtml(b, i, n) {
    var c = len(b.text);
    return '<div class="cb-row" data-i="' + i + '" style="border:1px solid var(--bdr,#e1e4de);border-radius:8px;padding:.5rem;margin:0 0 .45rem">' +
      '<div style="display:flex;gap:.35rem;align-items:center">' +
        '<input class="cb-text" maxlength="' + CHARS + '" value="' + esc(b.text) + '" aria-label="טקסט הכפתור" placeholder="טקסט הכפתור" style="flex:1;min-width:0;padding:.5rem;border:1px solid var(--bdr);border-radius:8px;font:inherit">' +
        '<span class="cb-n" style="font-size:.74rem;color:' + (c > CHARS ? 'var(--warn,#a3321f)' : 'var(--ink3)') + ';min-width:3.2em;text-align:center;direction:ltr">' + c + '/' + CHARS + '</span>' +
      '</div>' +
      '<div style="display:flex;gap:.35rem;align-items:center;flex-wrap:wrap;margin-top:.4rem">' +
        '<select data-im="" class="cb-mean" aria-label="מה המשמעות">' + '<option value="">מה המשמעות?</option>' + MEANS.map(function (m) { return '<option value="' + m[0] + '"' + (b.mean === m[0] ? ' selected' : '') + '>' + esc(T(m[1])) + '</option>'; }).join('') + '</select>' +
        '<input class="cb-label" maxlength="' + LABEL + '" value="' + esc(b.label || '') + '" aria-label="שם קצר לתצוגה בלוח" placeholder="שם קצר לתצוגה בלוח (לא חובה)" style="flex:1;min-width:8rem;padding:.45rem;border:1px solid var(--bdr);border-radius:8px;font:inherit;font-size:.84rem">' +
        '<span style="display:inline-flex;gap:.2rem">' +
          '<button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon cb-up" aria-label="למעלה"' + (i === 0 ? ' disabled' : '') + '>' + ic('up') + '</button>' +
          '<button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon cb-down" aria-label="למטה"' + (i === n - 1 ? ' disabled' : '') + '>' + ic('down') + '</button>' +
          '<button type="button" class="ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon cb-del" aria-label="מחיקת הכפתור"' + (n <= 1 ? ' disabled' : '') + '>' + ic('trash') + '</button>' +
        '</span>' +
      '</div></div>';
  }
  /* the message (one translatable text) and the row it is about, marked */
  function showErr(host, v) {
    host.querySelector('.cb-err').textContent = v.error ? (ERR[v.error] || v.error) : '';
    var rows = host.querySelectorAll('.cb-row');
    for (var i = 0; i < rows.length; i++) { var bad = v.error && v.at === i; rows[i].style.borderColor = bad ? 'var(--warn,#a3321f)' : ''; if (bad) rows[i].setAttribute('aria-invalid', 'true'); else rows[i].removeAttribute('aria-invalid'); }
  }
  function paint(host) {
    var l = state.list, v = validate(l);
    host.querySelector('.cb-list').innerHTML = l.map(function (b, i) { return rowHtml(b, i, l.length); }).join('');
    var add = host.querySelector('.cb-add'); add.disabled = l.length >= MAX;
    host.querySelector('.cb-cap').textContent = l.length + ' מתוך ' + MAX + ' כפתורים';
    showErr(host, v);
    if (window.IshurMenu) window.IshurMenu.scan(host);
  }
  function mount(host, initial) {
    var src = Array.isArray(initial) && initial.length ? initial : DEFAULTS;
    state.list = src.map(function (b) { return { text: b.text || '', mean: b.mean || '', label: b.label || '' }; });
    host.innerHTML = '<div class="cb" style="margin:.4rem 0 .6rem">' +
      '<div style="font-weight:700;font-size:.9rem;margin:0 0 .2rem">כפתורי התשובה</div>' +
      '<p style="margin:0 0 .45rem;font-size:.8rem;color:var(--ink2)"><span>לכל כפתור בוחרים מה המשמעות: מגיע, לא מגיע או אולי. כך הספירה, שאלת הכמות, התזכורות והשיחות ממשיכים לעבוד.</span> <span>מי שלא עונה נשאר תמיד:</span> <b class="cb-pend">' + esc(T('מתלבטים')) + '</b></p>' +
      '<div class="cb-list"></div>' +
      '<div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap"><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm cb-add">' + ic('plus') + 'הוסף כפתור</button><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm cb-pv">' + ic('phone') + 'תצוגה מקדימה</button><span class="cb-cap" style="font-size:.76rem;color:var(--ink3)"></span></div>' +
      '<p class="cb-err" role="alert" style="margin:.35rem 0 0;font-size:.8rem;color:var(--warn,#a3321f);min-height:1.1em"></p></div>';
    var box = host.querySelector('.cb');
    box.addEventListener('input', function (e) {
      var r = e.target.closest('.cb-row'); if (!r) return; var i = +r.dataset.i;
      if (e.target.classList.contains('cb-text')) { state.list[i].text = e.target.value; var c = len(e.target.value), n = r.querySelector('.cb-n'); n.textContent = c + '/' + CHARS; n.style.color = c > CHARS ? 'var(--warn,#a3321f)' : 'var(--ink3)'; }
      if (e.target.classList.contains('cb-label')) state.list[i].label = e.target.value;
      showErr(box, validate(state.list));
    });
    box.addEventListener('change', function (e) {
      if (!e.target.classList.contains('cb-mean')) return;
      var r = e.target.closest('.cb-row'); state.list[+r.dataset.i].mean = e.target.value; paint(box);
    });
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || b.disabled) return;
      var r = b.closest('.cb-row'), i = r ? +r.dataset.i : -1, l = state.list, t;
      if (b.classList.contains('cb-add')) { if (l.length < MAX) l.push({ text: '', mean: '', label: '' }); paint(box); var ins = box.querySelectorAll('.cb-text'); if (ins.length) ins[ins.length - 1].focus(); return; }
      if (b.classList.contains('cb-up') && i > 0) { t = l[i - 1]; l[i - 1] = l[i]; l[i] = t; }
      else if (b.classList.contains('cb-down') && i < l.length - 1) { t = l[i + 1]; l[i + 1] = l[i]; l[i] = t; }
      else if (b.classList.contains('cb-del') && l.length > 1) l.splice(i, 1);
      else if (b.classList.contains('cb-pv')) { state.draft = l.map(function (x) { return x.text; }).filter(Boolean); var pb = document.getElementById('pvBtn'); if (pb) pb.click(); state.draft = null; return; }
      else return;
      paint(box);
    });
    paint(box);
  }
  /* → undefined (the house three, nothing to send) | {buttons} | {error, msg} */
  function value() {
    if (!state.list) return undefined;
    var v = validate(state.list);
    if (v.error) return { error: v.error, at: v.at, msg: ERR[v.error] || v.error };
    var same = v.buttons.length === DEFAULTS.length && v.buttons.every(function (b, i) { return b.text === DEFAULTS[i].text && b.mean === DEFAULTS[i].mean && !b.label; });
    return same ? undefined : { buttons: v.buttons };
  }
  /* the buttons the WhatsApp preview shows: the editor's draft, then an approved (or waiting) own set, then the house three */
  function previewTexts(data) {
    if (state.draft && state.draft.length) return state.draft.slice();
    var ct = data && data.custom_template;
    if (ct && Array.isArray(ct.buttons) && ct.buttons.length && (ct.status === 'APPROVED' || ct.status === 'PENDING')) return ct.buttons.map(function (b) { return b.text; });
    return null;
  }
  function errText(code) { return ERR[code] || 'לא הצלחנו להגיש, נסו שוב'; }

  window.IshurCustomButtons = { mount: mount, value: value, validate: validate, previewTexts: previewTexts, errText: errText, MAX: MAX, CHARS: CHARS, DEFAULTS: DEFAULTS };

  /* ── the board ──────────────────────────────────────────────────────────── */
  function choices(data) {
    var p = data && data.parts; if (!p) return [];
    if (Array.isArray(p.choices) && p.choices.length) return p.choices;
    return Object.keys(p.labels || {}).map(function (id) { return { id: id, label: p.labels[id], mean: 'yes' }; });   /* the first record */
  }
  function byId(data) { var o = {}; choices(data).forEach(function (c) { o[c.id] = c; }); return o; }
  function on(data) { return choices(data).length > 0; }
  function of(data, g) {
    var a = data && data.parts && data.parts.answers, c = g && g.id && a ? byId(data)[a[g.id]] : null;
    return c && STATUS_OF[c.mean] === g.status ? c.id : '';
  }
  /* 29/11 (Richard): on an event with its own buttons the buttons ARE the statuses — no generic "אישרו" anywhere.
     phrase(c) = how a guest who chose it reads on the board ("מגיעים לכותל"): the map's own phrase, or "מגיעים " + label
     for a coming button and the label itself for the others. */
  function phrase(c) { return c ? (c.phrase || (c.mean === 'yes' ? 'מגיעים ' + c.label : c.label)) : ''; }
  function ofMean(data, m) { return choices(data).filter(function (c) { return c.mean === m; }); }
  /* the words of one guest's status: the chosen button, "מגיעים · בלי בחירה" for a yes without one, else null (the page's own word) */
  function statusText(data, g) {
    if (!on(data) || !g) return null;
    var id = of(data, g);
    if (id) { var c = byId(data)[id]; if (c.mean === 'yes' || ofMean(data, c.mean).length > 1) return phrase(c); return null; }
    if (g.status === 'confirmed') return hideNone(data) ? 'מגיעים' : 'מגיעים · בלי בחירה';
    return null;
  }
  /* the status tiles: [{k (filter key), label, people, records, raw (label is ours, translate it)}] for coming, and for "not coming" when it has several buttons */
  function tiles(data) {
    var c = counts(data), out = { yes: [], no: [], maybe: ofMean(data, 'maybe').length > 0 };
    ofMean(data, 'yes').forEach(function (x) { out.yes.push({ k: 'bp-' + x.id, label: x.label, people: c[x.id].seats, records: c[x.id].n }); });
    if (c.none.n && !hideNone(data)) out.yes.push({ k: 'bp-none', label: 'מגיעים · בלי בחירה', people: c.none.seats, records: c.none.n, raw: true });
    var nos = ofMean(data, 'no');
    if (nos.length > 1) nos.forEach(function (x) { var seats = 0; (data.guests || []).forEach(function (g) { if (of(data, g) === x.id) seats += Number(g.seats) || 1; }); out.no.push({ k: 'bp-' + x.id, label: x.label, people: seats, records: c[x.id].n }); });
    return out;
  }
  function hideNone(data) { return !!(data && data.parts && data.parts.hide_unchosen); }
  function label(data, id) { var c = byId(data)[id]; return c ? c.label : id; }
  function counts(data) {
    var out = { none: { n: 0, seats: 0 } }, bi = byId(data);
    choices(data).forEach(function (c) { out[c.id] = { n: 0, seats: 0 }; });
    (data.guests || []).forEach(function (g) {
      var id = of(data, g);
      if (id) { out[id].n++; if (g.status === 'confirmed') out[id].seats += Number(g.seats) || 1; }
      else if (g.status === 'confirmed') { out.none.n++; out.none.seats += Number(g.seats) || 1; }
    });
    return out;
  }
  function match(data, g, k) { return k === 'bp-none' ? (g.status === 'confirmed' && !of(data, g)) : of(data, g) === k.slice(3); }
  function line() { return ''; }   /* 29/11: the chosen button is the row's status chip now (statusText), not a second line */
  /* tiles under each attendance group that has own buttons; a group without any shows nothing */
  function summary(data) {
    if (!on(data)) return '';
    var c = counts(data), groups = [['yes', 'אישרו'], ['no', 'לא מגיעים'], ['maybe', 'אולי']];
    return '<div class="bp-sum" id="bpSum" style="display:flex;flex-direction:column;gap:.3rem;font-size:.86rem;margin:.2rem 0 .5rem">' + groups.map(function (gr) {
      var cs = choices(data).filter(function (x) { return x.mean === gr[0]; });
      if (!cs.length) return '';
      var num = function (x) { return '<span class="bp-n">' + (gr[0] === 'yes' ? x.n + ' רשומות · ' + x.seats + ' אנשים' : x.n + ' רשומות') + '</span>'; };
      var tiles = cs.map(function (x) { return '<span data-bp="' + esc(x.id) + '"><b data-noi18n>' + esc(x.label) + '</b> ' + num(c[x.id]) + '</span>'; });
      if (gr[0] === 'yes' && c.none.n) tiles.push('<span data-bp="none" style="color:var(--ink3)"><span>אישר/ה, בלי בחירה</span> ' + num(c.none) + '</span>');
      return '<div data-bp-group="' + gr[0] + '" style="display:flex;flex-wrap:wrap;gap:.3rem .9rem;align-items:baseline"><span style="font-weight:700;color:var(--ink2)">' + esc(T(gr[1])) + '</span>' + tiles.join('') + '</div>';
    }).join('') + '</div>';
  }
  /* the tiles as their own block right before the chip row (never inside it: the row is a scroller) */
  function mountSummary(filters, data) {
    if (!filters || !filters.parentNode) return;
    var el = document.getElementById('bpSumWrap');
    var html = summary(data);
    if (!html) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'bpSumWrap'; el.style.cssText = 'padding:0 1rem'; filters.parentNode.insertBefore(el, filters); }
    el.innerHTML = html;
  }
  function chips(data, list) {
    if (!on(data)) return [];
    /* 29/11: a chip per button that is a status of its own (every coming button; the others only when there are several of that meaning) */
    var out = choices(data).filter(function (x) { return x.mean === 'yes' || ofMean(data, x.mean).length > 1; }).map(function (x) { return { k: 'bp-' + x.id, l: '<span data-noi18n>' + esc(x.label) + '</span>', n: list.filter(function (g) { return match(data, g, 'bp-' + x.id); }).length }; });
    /* 28/11 (Richard): shown only while somebody is in it, and never on an event that hides it (parts.hide_unchosen) */
    var none = list.filter(function (g) { return match(data, g, 'bp-none'); }).length;
    if (none && !hideNone(data)) out.push({ k: 'bp-none', l: 'מגיעים · בלי בחירה', n: none });
    return out;
  }
  function csv(data, g) { var id = of(data, g); return id ? label(data, id) : ''; }
  /* the guest sheet: a select with the choices that match the guest's answer ('' = none) */
  function editField(data, g) {
    if (!on(data)) return '';
    var cs = choices(data).filter(function (x) { return STATUS_OF[x.mean] === g.status; });
    if (!cs.length) return '';
    var cur = of(data, g);
    return '<label style="display:block;font-size:.82rem;margin-bottom:.3rem">בחירה בכפתורים</label><select data-im="" id="geChoice" style="width:100%;margin-bottom:.9rem"><option value="">בלי בחירה</option>' +
      cs.map(function (x) { return '<option data-noi18n value="' + esc(x.id) + '"' + (x.id === cur ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') + '</select>';
  }
  /* → null (unchanged) | Promise<bool> */
  function saveFrom(box, data, g, token, endpoint) {
    var el = box && box.querySelector('#geChoice'); if (!el) return null;
    var v = el.value || '', cur = of(data, g); if (v === cur) return null;
    return fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token, guest_id: g.id, choice: v }) })
      .then(function (r) { return r.json(); }).then(function (j) {
        if (!j || !j.ok) return false;
        data.parts.answers = data.parts.answers || {}; if (v) data.parts.answers[g.id] = v; else delete data.parts.answers[g.id];
        return true;
      }).catch(function () { return false; });
  }
  window.IshurChoices = { phrase: phrase, ofMean: ofMean, statusText: statusText, tiles: tiles, byId: byId, hideNone: hideNone, mountSummary: mountSummary, on: on, of: of, label: label, choices: choices, counts: counts, match: match, line: line, summary: summary, chips: chips, csv: csv, editField: editField, saveFrom: saveFrom };
})();
