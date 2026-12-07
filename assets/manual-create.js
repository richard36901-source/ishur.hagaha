/* 07/12/2026 Richard: a small "+" on the clients and leads screens opens one popup.
   · IshurManual.client(onDone) → POST /api/admin/manual-client  (worker/manual-client.js): name + phone required,
     paid yes/no, any package, any add-on, free. Nothing is sent to the client; the popup shows the board link.
   · IshurManual.lead(onDone)   → POST /api/leads-monday {create_lead} (worker/leads-labels.js): one monday item, status חדש.
   · IshurActs.can(id)          → Promise<bool>: the per-person switch from the users screen (auth.js ACTS).
     The shared admin key (no user session) is the owner's key: allowed. The server checks again either way.
   Uses the design-language dialog (assets/controls.css .ic-dlg). */
(function () {
  'use strict';
  if (window.IshurManual) return;
  var API = (window.ISHUR_CONFIG && window.ISHUR_CONFIG.endpoint) ? window.ISHUR_CONFIG.endpoint('status').replace(/\/api\/status$/, '') : 'https://go.ishur.io';
  function key() { try { return localStorage.getItem('ishur_calls_key') || ''; } catch (e) { return ''; } }
  function post(path, body) {
    return fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ admin_key: key() }, body)) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'http-' + r.status }; }); })
      .catch(function () { return { ok: false, error: 'network' }; });
  }
  var mePromise = null;
  var IshurActs = {
    can: function (id) {
      var k = key(); if (!k) return Promise.resolve(false);
      if (!/^us\./.test(k)) return Promise.resolve(true);
      if (!mePromise) mePromise = post('/api/auth/me', { session: k, admin_key: undefined }).then(function (j) { return j && j.ok && j.user ? j.user : null; });
      return mePromise.then(function (u) { if (!u) return false; if (u.role === 'owner') return true; var a = u.acts; return a === 'all' ? true : Array.isArray(a) && a.indexOf(id) >= 0; });
    }
  };

  var TIERS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];   /* mirrors worker/paylink.js RECORD_TIERS; the server checks */
  var PLANS = [['basic', 'בסיס'], ['pro', 'פרמיום'], ['premium', 'הכל כלול']];
  var ADDONS = [['design', 'עיצוב הזמנה'], ['extra_wave', 'שליחה נוספת'], ['calls', 'סבב שיחות'], ['std', 'Save the Date'], ['selfreg', 'הודעות לנרשמים מהקישור'], ['travel', 'נסיעות דיילת']];
  var ERR = { 'no-name': 'חסר שם', 'bad-phone': 'מספר הטלפון לא תקין (נייד ישראלי)', 'bad-records': 'בחרו כמות רשומות', 'bad-plan': 'בחרו חבילה',
    'bad-admin-key': 'אין הרשאה', 'action-blocked': 'הפעולה לא פתוחה למשתמש שלך', 'pipeline-failed': 'הלקוח לא נפתח. נסו שוב.', 'monday-create-failed': 'מאנדיי לא קיבל את הליד. נסו שוב.', network: 'אין חיבור. נסו שוב.' };
  function errHe(j) { var e = (j && (j.why || j.error)) || ''; return ERR[e] || (j && j.message_he) || 'לא נשמר' + (e ? ' (' + e + ')' : ''); }

  var CSS = '.mc-f{display:flex;flex-direction:column;gap:.7rem}.mc-f label{display:flex;flex-direction:column;gap:.25rem;font-size:.85rem;font-weight:600}' +
    '.mc-f input[type=text],.mc-f input[type=tel],.mc-f select,.mc-f textarea{min-height:44px;box-sizing:border-box;border-radius:8px;border:1px solid var(--line,#ccd);padding:0 .7rem;font:inherit;background:var(--card,#fff);color:inherit}' +
    '.mc-f textarea{min-height:72px;padding:.5rem .7rem}.mc-row{display:grid;grid-template-columns:1fr 1fr;gap:.6rem}' +
    '.mc-ck{display:flex!important;flex-direction:row!important;align-items:center;gap:.5rem;min-height:44px;font-weight:500!important}.mc-ck input{width:20px;height:20px}' +
    '.mc-ad{display:grid;grid-template-columns:1fr 1fr;gap:0 .6rem}.mc-err{color:#c0392b;font-size:.85rem;min-height:1.1em;margin:0}' +
    '.mc-ok a{word-break:break-all}.mc-plus{min-width:44px;min-height:44px;font-size:1.3rem;line-height:1;padding:0}';
  function css() { if (document.getElementById('mcCss')) return; var s = document.createElement('style'); s.id = 'mcCss'; s.textContent = CSS; document.head.appendChild(s); }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag); attrs = attrs || {};
    for (var k in attrs) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'cls') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); }); return e;
  }
  /* one dialog: title, body, primary button. Returns {bg, body, ok, err, close} */
  function dialog(title, okText) {
    css();
    var bg = el('div', { cls: 'ic-dlg-bg' }); bg.style.zIndex = '9000';
    var box = el('div', { cls: 'ic-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    var x = el('button', { type: 'button', cls: 'ic-dlg-x', 'aria-label': 'סגירה', text: '✕' });
    var body = el('div', { cls: 'ic-dlg-b' }), err = el('p', { cls: 'mc-err', role: 'alert' });
    var ok = el('button', { type: 'button', cls: 'ok ic-btn ic-btn-primary', text: okText }), no = el('button', { type: 'button', cls: 'ic-btn ic-btn-secondary', text: 'ביטול' });
    box.appendChild(el('div', { cls: 'ic-dlg-h' }, [el('h3', { text: title })])); box.appendChild(x); box.appendChild(body);
    box.appendChild(el('div', { cls: 'row ic-dlg-f' }, [ok, no])); bg.appendChild(box); document.body.appendChild(bg);
    function close() { bg.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    x.addEventListener('click', close); no.addEventListener('click', close);
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    return { bg: bg, body: body, ok: ok, no: no, err: err, close: close };
  }
  function field(label, input) { return el('label', null, [document.createTextNode(label), input]); }
  function check(label, name) { var i = el('input', { type: 'checkbox', name: name }); return { wrap: el('label', { cls: 'mc-ck' }, [i, document.createTextNode(label)]), input: i }; }
  function busy(d, on, text) { d.ok.disabled = on; if (text) d.ok.textContent = text; }

  function client(onDone) {
    var d = dialog('לקוח חדש (ידני)', 'פתיחת לקוח');
    var name = el('input', { type: 'text', autocomplete: 'off', required: '', 'aria-required': 'true' });
    var phone = el('input', { type: 'tel', inputmode: 'tel', autocomplete: 'off', placeholder: '05X-XXX-XXXX', required: '', 'aria-required': 'true' });
    var rec = el('select', { 'aria-label': 'רשומות' }, TIERS.map(function (t) { return el('option', { value: String(t), text: 'עד ' + t }); })); rec.value = '100';
    var plan = el('select', { 'aria-label': 'חבילה' }, PLANS.map(function (p) { return el('option', { value: p[0], text: p[1] }); })); plan.value = 'pro';
    var host = el('select', { 'aria-label': 'דיילות' }, [0, 1, 2, 3].map(function (n) { return el('option', { value: String(n), text: n ? n + (n === 1 ? ' דיילת' : ' דיילות') : 'בלי דיילות' }); }));
    var paid = check('שילם (ביט / מזומן / העברה)', 'paid');
    var ad = ADDONS.map(function (a) { var c = check(a[1], a[0]); return { id: a[0], c: c }; });
    var grid = el('div', { cls: 'mc-ad' }, ad.map(function (a) { return a.c.wrap; }));
    var form = el('div', { cls: 'mc-f' }, [
      el('p', { style: 'margin:0', text: 'ללא חיוב וללא קישור תשלום. לא נשלחת הודעה ללקוח: בסוף מופיע הקישור ללוח, ואתם שולחים אותו.' }),
      field('שם *', name), field('טלפון *', phone),
      el('div', { cls: 'mc-row' }, [field('רשומות', rec), field('חבילה', plan)]),
      field('דיילות', host), paid.wrap, el('div', { style: 'font-weight:600;font-size:.85rem', text: 'תוספות (בחינם)' }), grid, d.err]);
    d.body.appendChild(form); setTimeout(function () { name.focus(); }, 30);
    d.ok.addEventListener('click', function () {
      d.err.textContent = '';
      if (!name.value.trim()) { d.err.textContent = 'חסר שם'; name.focus(); return; }
      if (!phone.value.trim()) { d.err.textContent = 'חסר טלפון'; phone.focus(); return; }
      var addons = { hostesses: Number(host.value) || 0 }; ad.forEach(function (a) { addons[a.id] = a.c.input.checked; });
      busy(d, true, 'פותח…');
      post('/api/admin/manual-client', { name: name.value.trim(), phone: phone.value.trim(), paid: paid.input.checked, records: Number(rec.value), plan: plan.value, addons: addons }).then(function (j) {
        if (!j || !j.ok) { busy(d, false, 'פתיחת לקוח'); d.err.textContent = errHe(j); return; }
        d.body.innerHTML = ''; d.ok.remove(); d.no.textContent = 'סגירה';
        var a = el('a', { href: j.board, target: '_blank', rel: 'noopener', text: j.board });
        var cp = el('button', { type: 'button', cls: 'ic-btn ic-btn-secondary', text: 'העתקת הקישור' });
        cp.addEventListener('click', function () { try { navigator.clipboard.writeText(j.board); cp.textContent = 'הועתק'; } catch (e) {} });
        d.body.appendChild(el('div', { cls: 'mc-f mc-ok' }, [el('p', { style: 'margin:0;font-weight:700', text: 'הלקוח נפתח' + (j.paid ? ' · שולם' : ' · לא שולם') }), el('p', { style: 'margin:0', text: 'הקישור ללוח של הלקוח (לשלוח לו בעצמכם):' }), a, cp]));
        if (onDone) onDone(j);
      });
    });
    return d;
  }

  function lead(onDone) {
    var d = dialog('ליד חדש', 'שמירה');
    var name = el('input', { type: 'text', autocomplete: 'off', required: '', 'aria-required': 'true' });
    var phone = el('input', { type: 'tel', inputmode: 'tel', autocomplete: 'off', placeholder: '05X-XXX-XXXX', required: '', 'aria-required': 'true' });
    var ev = el('input', { type: 'text', autocomplete: 'off', placeholder: 'חתונה, בר מצווה…' });
    var note = el('textarea', { rows: '2' });
    d.body.appendChild(el('div', { cls: 'mc-f' }, [el('p', { style: 'margin:0', text: 'הליד נפתח במאנדיי בסטטוס "חדש". לא נשלחת לו הודעה ולא מחייגים אליו.' }),
      field('שם *', name), field('טלפון *', phone), field('סוג אירוע', ev), field('הערה', note), d.err]));
    setTimeout(function () { name.focus(); }, 30);
    d.ok.addEventListener('click', function () {
      d.err.textContent = '';
      if (!name.value.trim()) { d.err.textContent = 'חסר שם'; name.focus(); return; }
      if (!phone.value.trim()) { d.err.textContent = 'חסר טלפון'; phone.focus(); return; }
      busy(d, true, 'שומר…');
      post('/api/leads-monday', { create_lead: { name: name.value.trim(), phone: phone.value.trim(), event: ev.value.trim(), note: note.value.trim() } }).then(function (j) {
        if (!j || !j.ok) { busy(d, false, 'שמירה'); d.err.textContent = errHe(j); return; }
        d.close(); if (onDone) onDone(j);
      });
    });
    return d;
  }

  /* a "+" button placed right after an element (the search box), shown only when the switch is on */
  function plus(after, act, label, onClick) {
    if (!after || !after.parentNode) return null;
    css();
    var b = el('button', { type: 'button', cls: 'mc-plus ic-btn ic-btn-secondary ic-btn-sm', title: label, 'aria-label': label, text: '+' });
    b.hidden = true; after.parentNode.insertBefore(b, after.nextSibling);
    b.addEventListener('click', onClick);
    IshurActs.can(act).then(function (ok) { b.hidden = !ok; });
    return b;
  }

  window.IshurActs = IshurActs;
  window.IshurManual = { client: client, lead: lead, plus: plus, dialog: dialog, post: post, el: el };
})();
