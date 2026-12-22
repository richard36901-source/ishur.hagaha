/* ============================================================================
   ishur.io · assets/event-wording.js · "נוסח אישי" for every message (Richard 22/12/2026)
   ----------------------------------------------------------------------------
   One block for the client board (dashboard.html) and for the team's ניהול לקוח (next/clients.html):
   a row per message type with its state (ממתין לאישור / אושר / נדחה), until when it can be changed, and an editor
   with a live preview. The exact message (text + footer + buttons) is built by the Worker (/api/event-wording,
   action:'preview'), from the same builder that makes Meta's payload; this file never keeps a copy of a house text.

   IshurWording.mount(host, { token, endpoint, adminKey?, staff?, inviteEndpoint?, toast?, waLink? })
     staff: also the invitation row (through /api/custom-template), the template name, Meta's own words and "בדיקה מול Meta".
   Customer page rule: never an error word. A call that fails says "לא הצלחנו כרגע" and offers WhatsApp.
   ========================================================================== */
(function () {
  'use strict';
  var CSS = '' +
    '.ew{font-size:.9rem;color:var(--ink,#1c1c1a)}' +
    '.ew-row{display:flex;align-items:center;gap:.6rem;padding:.6rem 0;border-top:1px solid var(--line,#e4e2dc)}' +
    '.ew-row:first-child{border-top:0}' +
    '.ew-main{flex:1;min-width:0}' +
    '.ew-l{font-weight:600}' +
    '.ew-s{font-size:.78rem;color:var(--ink3,#6b6a65);margin-top:.15rem;line-height:1.45}' +
    '.ew-chip{display:inline-block;font-size:.72rem;font-weight:600;border-radius:6px;padding:.1rem .45rem;margin-inline-start:.4rem;background:var(--bg2,#f2f2ee);color:var(--ink2,#44433f)}' +
    '.ew-chip.ok{background:rgba(31,122,77,.12);color:var(--green2,#1f7a4d)}.ew-chip.wait{background:rgba(154,91,0,.1);color:#9A5B00}.ew-chip.no{background:rgba(163,50,31,.1);color:var(--warn,#a3321f)}' +
    '.ew-btn{min-height:44px;padding:0 .9rem;border-radius:8px;border:1px solid var(--line,#d8d6cf);background:var(--card,#fff);color:var(--ink,#1c1c1a);font:inherit;font-size:.86rem;font-weight:600;cursor:pointer;white-space:nowrap}' +
    '.ew-btn.pri{background:var(--ink,#1c1c1a);color:var(--bg,#fff);border-color:var(--ink,#1c1c1a)}' +
    '.ew-btn:disabled{opacity:.5;cursor:default}' +
    '.ew-btn.block{display:block;width:100%;margin-top:.5rem}' +
    '.ew-bg{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9000;display:flex;align-items:flex-end;justify-content:center}' +
    '@media(min-width:640px){.ew-bg{align-items:center}}' +
    '.ew-dlg{background:var(--card,#fff);color:var(--ink,#1c1c1a);width:100%;max-width:520px;max-height:92vh;overflow:auto;border-radius:8px 8px 0 0;padding:1rem 1rem 1.2rem;direction:rtl;text-align:right}' +
    '@media(min-width:640px){.ew-dlg{border-radius:8px}}' +
    '.ew-dlg h3{margin:0 0 .3rem;font-size:1.02rem;font-weight:600}' +
    '.ew-p{margin:0 0 .6rem;font-size:.84rem;color:var(--ink2,#44433f);line-height:1.5}' +
    '.ew-imp{font-size:.82rem;color:#9A5B00;background:rgba(154,91,0,.08);border-radius:8px;padding:.5rem .65rem;margin:0 0 .6rem;line-height:1.5}' +
    '.ew-ta{width:100%;box-sizing:border-box;min-height:9.5rem;border:1px solid var(--line,#d8d6cf);border-radius:8px;padding:.6rem .7rem;font:inherit;font-size:16px;line-height:1.5;background:transparent;color:inherit;resize:vertical}' +
    '.ew-cnt{font-size:.74rem;color:var(--ink3,#6b6a65);text-align:left;direction:ltr;margin:.15rem 0 .5rem}' +
    '.ew-pvh{font-size:.78rem;font-weight:600;color:var(--ink3,#6b6a65);margin:.5rem 0 .3rem}' +
    '.ew-bub{background:#e7f6dc;color:#111;border-radius:8px;padding:.55rem .7rem;font-size:.88rem;line-height:1.5;white-space:pre-wrap;word-break:break-word;max-width:26rem}' +
    '.ew-bub .f{display:block;margin-top:.4rem;font-size:.72rem;color:#5d6b57}' +
    '.ew-bbs{display:flex;flex-direction:column;gap:3px;margin-top:3px;max-width:26rem}' +
    '.ew-bb{background:#fff;color:#0a7cff;border:1px solid #dfe5da;border-radius:8px;text-align:center;font-size:.84rem;padding:.4rem}' +
    '.ew-msg{min-height:1.2em;font-size:.82rem;color:var(--ink2,#44433f);margin:.4rem 0 0}' +
    '.ew-msg a{color:inherit;font-weight:600}' +
    '.ew-meta{font-size:.74rem;color:var(--ink3,#6b6a65);direction:ltr;text-align:right;margin-top:.15rem}';
  function css() { if (document.getElementById('ewCss')) return; var s = document.createElement('style'); s.id = 'ewCss'; s.textContent = CSS; document.head.appendChild(s); }
  function esc(x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dm(iso) { return iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : ''; }
  var HOUSE_FOOTER = 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"';
  var INVITE_BTNS = ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'];
  /* the invitation's own words about Meta's review and whose responsibility the timing is (dashboard.html, 21/10 and 22/10) */
  var IMPORTANT = '<b>חשוב:</b> נוסח אישי עובר אישור של וואטסאפ. בדרך כלל זה לוקח עד שעה, ולפעמים עד 24 שעות. השאירו מספיק זמן לפני מועד השליחה, ובדקו כאן לפני יום השליחה שהנוסח אושר. אם הוא לא יאושר עד אז, ההודעה תצא בנוסח הרגיל.';
  var RESP = 'באחריותכם לוודא לפני מועד השליחה שכתוב כאן "אושר".';

  function bubble(m) {
    if (!m || !m.text) return '';
    return '<div class="ew-bub">' + esc(m.text) + (m.footer ? '<span class="f">' + esc(m.footer) + '</span>' : '') + '</div>' +
      ((m.buttons || []).length ? '<div class="ew-bbs">' + m.buttons.map(function (b) { return '<div class="ew-bb">' + esc(b) + '</div>'; }).join('') + '</div>' : '');
  }

  function mount(host, o) {
    if (!host || !o || !o.token) return null;
    css();
    var staff = !!o.staff, data = null;
    var toast = o.toast || function () {};
    var wa = o.waLink ? o.waLink('היי, אשמח לעזרה עם נוסח ההודעות לאירוע שלנו') : '';
    var quiet = 'לא הצלחנו כרגע.' + (wa && !staff ? ' <a href="' + esc(wa) + '" target="_blank" rel="noopener">אפשר לכתוב לנו בוואטסאפ</a>' : ' נסו שוב בעוד רגע.');
    function post(url, body) {
      var p = Object.assign({ token: o.token }, o.adminKey ? { admin_key: o.adminKey } : {}, body || {});
      return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(window.IshurGuard ? IshurGuard.stamp(p) : p) }).then(function (r) { return r.json(); });
    }
    function inviteKind(iv) {
      var st = String(iv.status || '').toUpperCase();
      var he = st === 'APPROVED' ? 'אושר' : st === 'PENDING' ? 'ממתין לאישור' : (st === 'REJECTED' || st === 'FAILED') ? 'נדחה' : '';
      return { kind: 'invite', label: 'ההזמנה', ext: true, on: true, min: 20, max: 1024, promo: '', left: 6,
        rec: he ? { status: st, status_he: he, reason_he: '', text: iv.text || '', footer: HOUSE_FOOTER, buttons: INVITE_BTNS } : null,
        house: null, current: st === 'APPROVED' ? 'own' : 'house', meta_reason: iv.reason || '',
        cutoff: iv.sent ? { open: false, until: '', why: 'already-sent' } : { open: true, until: iv.date || '', why: '' } };
    }
    function rows() {
      var ks = (data.kinds || []).filter(function (k) { return k.on !== false; });
      if (staff && data.invite) ks = [inviteKind(data.invite)].concat(ks);
      return ks;
    }
    function lockLine(k) {
      var c = k.cutoff || {};
      if (c.why === 'already-sent') return 'ההודעה כבר נשלחה, הנוסח נעול.';
      if (!c.open) return 'נעול: השליחה של היום כבר יצאה לדרך.';
      if (k.kind === 'invite') return c.until ? 'אפשר לשנות עד שההזמנות יוצאות (' + dm(c.until) + ').' : 'אפשר לשנות עד שההזמנות יוצאות.';
      return c.until ? 'אפשר לשנות עד 06:00 ביום השליחה (' + dm(c.until) + ').' : 'אפשר לשנות עד 06:00 ביום השליחה.';
    }
    function nowLine(k) {
      var r = k.rec;
      if (r && r.status_he === 'אושר') return 'יוצא בנוסח שלכם.';
      if (r && r.status_he === 'ממתין לאישור') return 'עד האישור יוצא ' + (k.current === 'signoff' ? 'הנוסח הרגיל עם החתימה שלכם.' : 'הנוסח הרגיל.') + ' ' + RESP;
      if (r && r.status_he === 'נדחה') return 'וואטסאפ לא אישרו את הנוסח' + (r.reason_he ? ' (' + r.reason_he + ')' : '') + '. יוצא הנוסח הרגיל; אפשר לערוך ולהגיש שוב.';
      return k.current === 'signoff' ? 'יוצא הנוסח הרגיל עם החתימה שלכם.' : 'יוצא הנוסח הרגיל.';
    }
    function paint() {
      if (!data) { host.innerHTML = ''; return; }
      var ks = rows();
      host.innerHTML = '<div class="ew">' + ks.map(function (k) {
        var r = k.rec, cls = r ? (r.status_he === 'אושר' ? 'ok' : r.status_he === 'ממתין לאישור' ? 'wait' : 'no') : '';
        return '<div class="ew-row" data-ew="' + k.kind + '"><div class="ew-main"><div class="ew-l">' + esc(k.label) +
          '<span class="ew-chip ' + cls + '">' + esc(r && r.status_he ? r.status_he : 'הנוסח הרגיל') + '</span></div>' +
          '<div class="ew-s">' + esc(nowLine(k)) + ' ' + esc(lockLine(k)) + '</div>' +
          (staff && (k.template || k.base) ? '<div class="ew-meta">' + esc([k.template, k.meta_status, k.category, k.meta_reason, k.base ? 'base ' + k.base : ''].filter(Boolean).join(' · ')) + '</div>' : '') +
          '</div><button type="button" class="ew-btn" data-ew-edit="' + k.kind + '"' + (k.cutoff && k.cutoff.why === 'already-sent' ? ' disabled' : (!k.cutoff.open && !staff ? ' disabled' : '')) + '>שינוי נוסח</button></div>';
      }).join('') + '</div>';
    }
    function load() {
      /* live: 1 → never ux.js's kept copy of an older answer (a wording's state must be the real one) */
      return post(o.endpoint, { live: 1 }).then(function (j) { data = j && j.ok ? j : null; paint(); return data; }).catch(function () { data = null; paint(); return null; });
    }
    function edit(kind) {
      var k = rows().filter(function (x) { return x.kind === kind; })[0]; if (!k) return;
      var bg = document.createElement('div'); bg.className = 'ew-bg';
      var cur = k.rec && k.rec.text ? k.rec.text : '';
      bg.innerHTML = '<div class="ew-dlg" role="dialog" aria-modal="true" aria-label="נוסח אישי">' +
        '<h3>נוסח אישי · ' + esc(k.label) + '</h3>' +
        '<p class="ew-p">כתבו את ההודעה בדיוק כמו שתרצו שהמוזמנים יקבלו. בלי שם האורח (אי אפשר להכניס שדות). ' + (k.promo ? 'מתחת לטקסט שלכם תמיד מופיעה שורה שלנו והכפתור לאתר.' : 'כפתורי התשובה והשורה התחתונה נשארים כמו בנוסח הרגיל.') + '</p>' +
        '<p class="ew-imp">' + IMPORTANT + '</p>' +
        '<p class="ew-p"><b>' + esc(lockLine(k)) + '</b>' + (k.left != null && !k.ext ? ' נשארו ' + k.left + ' שינויים להודעה הזו.' : '') + '</p>' +
        '<textarea class="ew-ta" id="ewTa" maxlength="' + (k.max || 900) + '" aria-label="הנוסח שלכם"></textarea>' +
        '<div class="ew-cnt" id="ewCnt"></div>' +
        '<div class="ew-pvh">כך ההודעה תיראה</div><div id="ewPv"></div>' +
        (k.house ? '<details style="margin-top:.6rem"><summary class="ew-pvh" style="cursor:pointer;min-height:44px;display:flex;align-items:center">הנוסח הרגיל (לדוגמה, עם שם האורח)</summary>' + bubble(k.house) + '</details>' : '') +
        '<p class="ew-msg" id="ewMsg" aria-live="polite"></p>' +
        '<button type="button" class="ew-btn pri block" id="ewGo">המשך לתצוגה סופית</button>' +
        (k.rec && k.rec.status_he ? '<button type="button" class="ew-btn block" id="ewDrop">חזרה לנוסח הרגיל</button>' : '') +
        (staff && !k.ext && k.template ? '<button type="button" class="ew-btn block" id="ewChk">בדיקה מול Meta</button>' : '') +
        '<button type="button" class="ew-btn block" id="ewX">ביטול</button></div>';
      document.body.appendChild(bg);
      var ta = bg.querySelector('#ewTa'), pv = bg.querySelector('#ewPv'), msg = bg.querySelector('#ewMsg'), go = bg.querySelector('#ewGo'), cnt = bg.querySelector('#ewCnt');
      var frame = k.rec && k.rec.footer ? k.rec : k.house || { footer: HOUSE_FOOTER, buttons: k.promo ? [] : INVITE_BTNS };
      var confirmed = null;   /* the server's exact message, once shown */
      var soonOk = false;
      ta.value = cur;
      function local() {
        var t = ta.value.replace(/\s+$/, '');
        cnt.textContent = t.length + ' / ' + (k.max || 900);
        pv.innerHTML = t ? bubble({ text: t + (k.promo ? '\n\n' + k.promo : ''), footer: frame.footer, buttons: frame.buttons }) : '<div class="ew-s">ההודעה תופיע כאן בזמן הכתיבה.</div>';
        if (confirmed) { confirmed = null; soonOk = false; go.textContent = 'המשך לתצוגה סופית'; msg.textContent = ''; }
      }
      ta.addEventListener('input', local); local();
      function close() { bg.remove(); document.removeEventListener('keydown', onKey); }
      function onKey(e) { if (e.key === 'Escape') close(); }
      document.addEventListener('keydown', onKey);
      bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
      bg.querySelector('#ewX').addEventListener('click', close);
      function fail(j) { go.disabled = false; msg.innerHTML = j && j.why_he ? esc(j.why_he) : quiet; }
      go.addEventListener('click', function () {
        var text = ta.value.trim();
        if (text.length < (k.min || 20)) { msg.textContent = 'הנוסח קצר מדי'; return; }
        if (/\{\{|\}\}/.test(text)) { msg.textContent = 'בלי סוגריים מסולסלים'; return; }
        go.disabled = true; msg.textContent = '';
        if (k.ext) {   /* the invitation keeps its own route; its message is the text + the house footer and buttons */
          if (!confirmed) { confirmed = text; go.disabled = false; go.textContent = 'הגשה לאישור וואטסאפ'; msg.textContent = 'זו ההודעה שתוגש לאישור. ' + RESP; return; }
          post(o.inviteEndpoint, { action: 'set', text: text }).then(function (j) {
            if (!j || !j.ok) { go.disabled = false; msg.innerHTML = j && j.error === 'already-sent' ? 'ההזמנות כבר יצאו' : quiet; return; }
            close(); toast('הוגש לאישור וואטסאפ'); load();
          }).catch(function () { fail(null); });
          return;
        }
        if (!confirmed || confirmed !== text) {
          post(o.endpoint, { action: 'preview', kind: kind, text: text }).then(function (j) {
            if (!j || !j.ok) return fail(j);
            confirmed = text; pv.innerHTML = bubble(j.preview);
            go.disabled = false; go.textContent = 'הגשה לאישור וואטסאפ';
            msg.textContent = 'זו ההודעה המדויקת שתוגש לאישור. ' + RESP;
          }).catch(function () { fail(null); });
          return;
        }
        /* the invitation's 25-hour rule: a send that is close is said first, and the client presses again knowing it */
        if (k.soon && !staff && !soonOk) { soonOk = true; go.disabled = false; go.textContent = 'הבנתי, להגיש'; msg.textContent = k.soon_he || ''; return; }
        go.textContent = 'מגישים…';
        post(o.endpoint, Object.assign({ action: 'set', kind: kind, text: text }, k.soon && !staff ? { ack_soon: true } : {})).then(function (j) {
          if (!j || !j.ok) { go.textContent = 'הגשה לאישור וואטסאפ'; return fail(j); }
          close(); toast(j.same ? 'הנוסח הזה כבר הוגש' : 'הוגש לאישור וואטסאפ'); load();
        }).catch(function () { go.textContent = 'הגשה לאישור וואטסאפ'; fail(null); });
      });
      var dr = bg.querySelector('#ewDrop');
      if (dr) dr.addEventListener('click', function () {
        dr.disabled = true;
        (k.ext ? Promise.resolve({ ok: false }) : post(o.endpoint, { action: 'drop', kind: kind })).then(function (j) {
          if (!j || !j.ok) { dr.disabled = false; msg.innerHTML = k.ext ? 'את נוסח ההזמנה מחליפים בנוסח חדש, או כותבים לנו.' : quiet; return; }
          close(); toast('חזרנו לנוסח הרגיל'); load();
        }).catch(function () { dr.disabled = false; msg.innerHTML = quiet; });
      });
      var ck = bg.querySelector('#ewChk');
      if (ck) ck.addEventListener('click', function () {
        ck.disabled = true;
        post(o.endpoint, { action: 'check', kind: kind }).then(function (j) { ck.disabled = false; msg.textContent = j && j.ok ? 'Meta: ' + (j.meta_status || 'אין רשומה') + (j.meta_reason ? ' · ' + j.meta_reason : '') : 'לא נקרא'; load(); }).catch(function () { ck.disabled = false; msg.textContent = 'לא נקרא'; });
      });
      setTimeout(function () { try { ta.focus(); } catch (e) {} }, 50);
    }
    host.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-ew-edit]'); if (b && !b.disabled && host.contains(b)) edit(b.getAttribute('data-ew-edit')); });
    load();
    return { reload: load };
  }
  window.IshurWording = { mount: mount };
})();
