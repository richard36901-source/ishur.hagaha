/* 07/12/2026 Richard: a small "+" on the clients and leads screens opens one popup.
   · IshurManual.client(onDone) → POST /api/admin/manual-client  (worker/manual-client.js): name + phone required,
     07/12 v3: payment method (required), invoice yes/no (managers), the total prefilled from the catalog, each add-on free/paid at its catalog value, total paid (required). Nothing is sent to the client; the popup shows the board link.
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
  /* 07/12 v3: manual clients + invoices follow the manager role; the server answers (the invoices route refuses everyone else) */
  var mgrPromise = null;
  function isManager() {
    if (!mgrPromise) mgrPromise = post('/api/admin/invoices', { tokens: [] }).then(function (j) { return !!(j && j.ok && (j.manager || j.owner)); });
    return mgrPromise;
  }
  var IshurActs = {
    manager: isManager,
    can: function (id) {
      var k = key(); if (!k) return Promise.resolve(false);
      if (id === 'manual_client') return isManager();
      if (!/^us\./.test(k)) return Promise.resolve(true);
      if (!mePromise) mePromise = post('/api/auth/me', { session: k, admin_key: undefined }).then(function (j) { return j && j.ok && j.user ? j.user : null; });
      return mePromise.then(function (u) { if (!u) return false; if (u.role === 'owner') return true; var a = u.acts; return a === 'all' ? true : Array.isArray(a) && a.indexOf(id) >= 0; });
    }
  };

  var TIERS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];   /* mirrors worker/paylink.js RECORD_TIERS; the server checks */
  var PLANS = [['basic', 'בסיס'], ['pro', 'פרמיום'], ['premium', 'הכל כלול']];
  var ADDONS = [['design', 'עיצוב הזמנה'], ['extra_wave', 'שליחה נוספת'], ['calls', 'סבב שיחות נוסף'], ['std', 'Save the Date'], ['selfreg', 'הודעות לנרשמים מהקישור'], ['travel', 'נסיעות דיילת']];
  var ERR = { 'no-name': 'חסר שם', 'bad-phone': 'מספר הטלפון לא תקין (נייד ישראלי)', 'bad-records': 'בחרו כמות רשומות', 'no-hostesses': 'בחרו כמה דיילות', 'bad-plan': 'בחרו חבילה', 'no-method': 'בחרו אמצעי תשלום', 'no-total': 'מלאו את הסכום ששולם', 'manager-only': 'פתיחת לקוח ידנית פתוחה למנהלים בלבד',
    'bad-admin-key': 'אין הרשאה', 'action-blocked': 'הפעולה לא פתוחה למשתמש שלך', 'pipeline-failed': 'הלקוח לא נפתח. נסו שוב.', 'monday-create-failed': 'מאנדיי לא קיבל את הליד. נסו שוב.', network: 'אין חיבור. נסו שוב.' };
  function errHe(j) { var e = (j && (j.why || j.error)) || ''; return ERR[e] || (j && j.message_he) || 'לא נשמר' + (e ? ' (' + e + ')' : ''); }

  var CSS = '.mc-f{display:flex;flex-direction:column;gap:.7rem}.mc-f label{display:flex;flex-direction:column;gap:.25rem;font-size:.85rem;font-weight:600}' +
    '.mc-f input[type=text],.mc-f input[type=tel],.mc-f select,.mc-f textarea{min-height:44px;box-sizing:border-box;border-radius:8px;border:1px solid var(--line,#ccd);padding:0 .7rem;font:inherit;background:var(--card,#fff);color:inherit}' +
    '.mc-f textarea{min-height:72px;padding:.5rem .7rem}.mc-row{display:grid;grid-template-columns:1fr 1fr;gap:.6rem}' +
    '.mc-ck{display:flex!important;flex-direction:row!important;align-items:center;gap:.5rem;min-height:44px;font-weight:500!important}.mc-ck input{width:20px;height:20px}' +
    '.mc-ad{display:grid;grid-template-columns:1fr 1fr;gap:0 .6rem}.mc-err{color:#c0392b;font-size:.85rem;min-height:1.1em;margin:0}' +
    '.mc-f [hidden]{display:none!important}.mc-lbl{font-weight:600;font-size:.85rem}.mc-seg{display:flex;flex-wrap:wrap;gap:.35rem}.mc-seg button{min-height:44px;padding:0 .8rem;border-radius:8px;border:1px solid var(--line,#ccd);background:var(--card,#fff);color:inherit;font:inherit;cursor:pointer}' +
    '.mc-seg button.on{background:var(--brand,#0F4C35);border-color:var(--brand,#0F4C35);color:#fff;font-weight:600}.mc-seg-sm button{padding:0 .6rem;font-size:.85rem}' +
    '.mc-ads{display:flex;flex-direction:column}.mc-arow{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:.5rem;border-bottom:1px solid var(--line,#eef)}.mc-al{font-size:.9rem;padding-inline-start:.2rem}.mc-pr{font-size:.85rem;opacity:.75;white-space:nowrap}' +
    '.mc-info{display:grid;grid-template-columns:auto 1fr;gap:.2rem .7rem;margin:0;font-size:.85rem}.mc-info dt{opacity:.7}.mc-info dd{margin:0}.mc-dup{font-size:.9rem;display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}.mc-dup .ic-btn{min-height:44px;display:inline-flex;align-items:center}' +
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

  /* 07/12 v2: the catalog value of each add-on for a new event (mirrors worker/manual-client.js manualAddonPrices; the server recomputes) */
  var HOST_PRICE = { 1: 1790, 2: 1990 };
  /* 07/12 v3: the package catalog price (mirrors worker/paylink.js PKG_PRICES) for the prefill of "סכום ששולם" */
  /* 29/12: two lists and one moment (the 50 and 100 packages go up on 02/01/2027 20:00 Israel time): the same as paylink.js; worker/test/small-prices.test.mjs compares */
  var PKG_BIG = { 200: { basic: 199, pro: 279, premium: 339 }, 300: { basic: 299, pro: 379, premium: 449 }, 400: { basic: 399, pro: 489, premium: 559 }, 500: { basic: 499, pro: 589, premium: 669 }, 600: { basic: 599, pro: 699, premium: 789 }, 700: { basic: 699, pro: 819, premium: 919 }, 800: { basic: 799, pro: 929, premium: 1049 }, 900: { basic: 899, pro: 1049, premium: 1179 } };
  var PKG_OLD_SMALL = { 50: { basic: 50, pro: 95, premium: 140 }, 100: { basic: 99, pro: 149, premium: 199 } };
  var PKG_NEW_SMALL = { 50: { basic: 89, pro: 129, premium: 169 }, 100: { basic: 129, pro: 179, premium: 229 } };
  var SMALL_PRICES_FROM = '2027-01-02T20:00:00+02:00';
  function pkgRow(rec) { var sm = Date.now() >= Date.parse(SMALL_PRICES_FROM) ? PKG_NEW_SMALL : PKG_OLD_SMALL; return sm[rec] || PKG_BIG[rec]; }
  function addonPrice(id, records, host) {
    var n = Number(records) || 0;
    if (id === 'design') return 79; if (id === 'std') return 35;
    if (id === 'hostesses') return HOST_PRICE[host] || 0; if (id === 'travel') return host ? 250 : 0;   /* 07/12 v3: flat ₪250 */
    if (id === 'extra_wave') return Math.ceil(0.30 * n + 20); if (id === 'calls') return Math.ceil(2 * n + 20);
    if (id === 'selfreg') return Math.ceil(0.30 * n * 3 + 20); return 0;
  }
  var METHODS = [['bit', 'ביט'], ['paybox', 'פייבוקס'], ['cash', 'מזומן'], ['transfer', 'העברה'], ['none', 'ללא תשלום']];
  function seg(items, name) {
    var wrap = el('div', { cls: 'mc-seg', role: 'radiogroup', 'aria-label': name }), val = '', btns = [], cb = null;
    items.forEach(function (it) {
      var b = el('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'data-v': it[0], text: it[1] });
      b.addEventListener('click', function () { set(it[0]); if (cb) cb(val); });
      btns.push(b); wrap.appendChild(b);
    });
    function set(v) { val = v; btns.forEach(function (b) { var on = b.getAttribute('data-v') === v; b.setAttribute('aria-checked', on ? 'true' : 'false'); b.classList.toggle('on', on); }); }
    return { wrap: wrap, get: function () { return val; }, set: set, on: function (f) { cb = f; } };
  }

  /* 07/12 "הפוך ללקוח": pre = {lead_id, name, phone, records, plan, hostesses, total, occasion, event_date, info:[[label, value]…]}
     fills the same popup; nothing is typed twice. The server links the client to the lead and closes it. */
  function client(onDone, pre) {
    pre = pre || {};
    var d = dialog(pre.lead_id ? 'הפיכת הליד ללקוח' : 'לקוח חדש (ידני)', 'פתיחת לקוח');
    var name = el('input', { type: 'text', autocomplete: 'off', required: '', 'aria-required': 'true' });
    var phone = el('input', { type: 'tel', inputmode: 'tel', autocomplete: 'off', placeholder: '05X-XXX-XXXX', required: '', 'aria-required': 'true' });
    var rec = el('select', { 'aria-label': 'רשומות' }, TIERS.map(function (t) { return el('option', { value: String(t), text: 'עד ' + t }); })); rec.value = TIERS.indexOf(Number(pre.records)) >= 0 ? String(pre.records) : '100';
    var plan = el('select', { 'aria-label': 'חבילה' }, PLANS.map(function (p) { return el('option', { value: p[0], text: p[1] }); })); plan.value = /^(basic|pro|premium)$/.test(pre.plan || '') ? pre.plan : 'pro';
    var host = el('select', { 'aria-label': 'דיילות', name: 'hostesses' }, [0, 1, 2, 3].map(function (n) { return el('option', { value: String(n), text: n ? n + (n === 1 ? ' דיילת' : ' דיילות') : 'בלי דיילות' }); }));
    var method = seg(METHODS, 'אמצעי תשלום');
    /* 09/12 Richard: "רק דיילות" — hostesses at the event and nothing else: no messages, no calls. He can still upload a list. */
    var honly = check('רק דיילות באירוע (בלי אישורי הגעה, בלי הודעות ובלי שיחות)', 'hostess_only'); if (pre.hostess_only) honly.input.checked = true;
    var inv = check('להפיק חשבונית', 'invoice'), mgr = false; inv.wrap.hidden = true;
    IshurActs.manager().then(function (y) { mgr = !!y; refresh(); });   /* 07/12 v3: the invoice box is for managers only */
    var total = el('input', { type: 'text', inputmode: 'decimal', name: 'total', autocomplete: 'off', required: '', 'aria-required': 'true' });
    var totalTouched = false; total.addEventListener('input', function () { totalTouched = true; });
    if (pre.hostesses) host.value = String(Math.max(0, Math.min(3, Number(pre.hostesses) || 0)));
    if (pre.total != null && pre.total !== '' && Number(pre.total) >= 0) { total.value = String(pre.total); totalTouched = true; }   /* the deal price (מחיר העסקה) */
    if (pre.name) name.value = pre.name; if (pre.phone) phone.value = pre.phone;
    /* one row per add-on: [✓ name · ₪value] [חינם | בתשלום]; hostesses use the select above */
    var rows = [{ id: 'hostesses', label: 'דיילות', sel: host }].concat(ADDONS.map(function (a) { return { id: a[0], label: a[1] }; }));
    rows.forEach(function (r) {
      if (!r.sel) r.c = check(r.label, r.id);
      r.price = el('span', { cls: 'mc-pr' });
      r.pay = seg([['free', 'חינם'], ['paid', 'בתשלום']], 'תשלום ' + r.label); r.pay.set('free'); r.pay.wrap.classList.add('mc-seg-sm'); r.pay.wrap.setAttribute('data-addon', r.id);
      r.on = function () { return r.sel ? Number(r.sel.value) > 0 : r.c.input.checked; };
      r.wrap = el('div', { cls: 'mc-arow', 'data-addon-row': r.id }, [r.sel ? r.sel : r.c.wrap, r.price, r.pay.wrap]);
    });
    var planField = null, wasHo = false;
    function refresh() {
      var ho = honly.input.checked;
      if (ho && !wasHo) { if (!(Number(host.value) > 0)) host.value = '2'; rows.forEach(function (r) { if (r.id === 'hostesses') r.pay.set('paid'); else if (r.c && r.id !== 'travel') r.c.input.checked = false; }); }
      wasHo = ho;
      rows.forEach(function (r) { r.wrap.hidden = ho && r.id !== 'hostesses' && r.id !== 'travel'; });
      if (planField) planField.hidden = ho;
      var m = method.get(), none = m === 'none', hv = Number(host.value) || 0, sum = 0;
      inv.wrap.hidden = none || !m || !mgr; if (none || !mgr) inv.input.checked = false;
      rows.forEach(function (r) {
        var v = addonPrice(r.id, rec.value, hv); r.price.textContent = '₪' + v.toLocaleString('he-IL');
        r.pay.wrap.hidden = !r.on() || none; if (none) r.pay.set('free');
        if (r.on() && r.pay.get() === 'paid') sum += v;
      });
      if (!none && !ho) sum += (pkgRow(rec.value) && pkgRow(rec.value)[plan.value]) || 0;
      if (!totalTouched) total.value = m ? String(Math.round(sum * 100) / 100) : '';
    }
    honly.input.addEventListener('change', refresh);
    method.on(refresh); [rec, host, plan].forEach(function (x) { x.addEventListener('input', refresh); x.addEventListener('change', refresh); });
    rows.forEach(function (r) { if (r.c) r.c.input.addEventListener('change', refresh); r.pay.on(refresh); });
    var info = (pre.info || []).filter(function (x) { return x && x[1]; });
    var form = el('div', { cls: 'mc-f' }, [
      el('p', { style: 'margin:0', text: 'ללא קישור תשלום. לא נשלחת הודעה ללקוח: בסוף מופיע הקישור ללוח, ואתם שולחים אותו.' }),
      info.length ? el('dl', { cls: 'mc-info', 'data-lead-info': '' }, info.reduce(function (a, x) { a.push(el('dt', { text: x[0] })); a.push(el('dd', { text: String(x[1]) })); return a; }, [])) : null,
      field('שם *', name), field('טלפון *', phone), honly.wrap,
      el('div', { cls: 'mc-row' }, [field('רשומות', rec), (planField = field('חבילה', plan))]),
      el('div', { cls: 'mc-lbl', text: 'אמצעי תשלום *' }), method.wrap, inv.wrap,
      el('div', { cls: 'mc-lbl', text: 'תוספות' }), el('div', { cls: 'mc-ads' }, rows.map(function (r) { return r.wrap; })),
      field('סכום ששולם (₪) *', total), d.err]);
    d.body.appendChild(form); refresh(); setTimeout(function () { name.focus(); }, 30);
    var force = false;
    d.ok.addEventListener('click', function () {
      d.err.textContent = '';
      if (!name.value.trim()) { d.err.textContent = 'חסר שם'; name.focus(); return; }
      if (!phone.value.trim()) { d.err.textContent = 'חסר טלפון'; phone.focus(); return; }
      if (!method.get()) { d.err.textContent = 'בחרו אמצעי תשלום'; return; }
      if (honly.input.checked && !(Number(host.value) > 0)) { d.err.textContent = 'בחרו כמה דיילות'; host.focus(); return; }
      if (!/^\d+(\.\d+)?$/.test(String(total.value).trim())) { d.err.textContent = 'מלאו את הסכום ששולם (0 אם לא שולם)'; total.focus(); return; }
      var addons = { hostesses: Number(host.value) || 0 }, addonPaid = {};
      rows.forEach(function (r) { if (r.c) addons[r.id] = r.c.input.checked; if (r.on()) addonPaid[r.id] = r.pay.get() === 'paid'; });
      busy(d, true, 'פותח…');
      var payload = { name: name.value.trim(), phone: phone.value.trim(), method: method.get(), invoice: mgr && inv.input.checked,
        total: total.value.trim(), addon_paid: addonPaid, records: Number(rec.value), plan: plan.value, addons: addons };
      if (honly.input.checked) payload.hostess_only = true;
      if (pre.lead_id) { payload.lead_id = pre.lead_id; if (pre.occasion) payload.occasion = pre.occasion; if (pre.event_date) payload.event_date = pre.event_date; if (force) payload.force = true; }
      post('/api/admin/manual-client', payload).then(function (j) {
        if (j && j.why === 'duplicate' && j.existing) {   /* a client with this phone and event exists: warn, offer to open it, or open a new one anyway */
          busy(d, false, 'פתיחה בכל זאת'); force = true;
          d.err.textContent = '';
          var ex = j.existing, wrap = el('div', { cls: 'mc-dup', role: 'alert' }, [document.createTextNode('כבר יש לקוח עם הטלפון והאירוע האלה' + (ex.name ? ': ' + ex.name : '') + (ex.date ? ' · ' + ex.date.split('-').reverse().join('.') : '') + '. '),
            el('a', { href: ex.board, target: '_blank', rel: 'noopener', text: 'פתיחת הלקוח הקיים', cls: 'ic-btn ic-btn-secondary ic-btn-sm' })]);
          var old = d.body.querySelector('.mc-dup'); if (old) old.remove(); d.err.parentNode.insertBefore(wrap, d.err); return;
        }
        if (!j || !j.ok) { busy(d, false, 'פתיחת לקוח'); d.err.textContent = errHe(j); return; }
        d.body.innerHTML = ''; d.ok.remove(); d.no.textContent = 'סגירה';
        var a = el('a', { href: j.board, target: '_blank', rel: 'noopener', text: j.board });
        var cp = el('button', { type: 'button', cls: 'ic-btn ic-btn-secondary', text: 'העתקת הקישור' });
        cp.addEventListener('click', function () { try { navigator.clipboard.writeText(j.board); cp.textContent = 'הועתק'; } catch (e) {} });
        var head = 'הלקוח נפתח · ₪' + (j.total || 0) + (j.lead ? (j.lead.closed ? ' · הליד סומן סגר' : ' · הליד לא עודכן, לבדוק') : '') + (j.invoice ? (j.invoice_made ? ' · חשבונית הופקה' : ' · החשבונית לא הופקה, לבדוק') : '');
        d.body.appendChild(el('div', { cls: 'mc-f mc-ok' }, [el('p', { style: 'margin:0;font-weight:700', text: head }), el('p', { style: 'margin:0', text: 'הקישור ללוח של הלקוח (לשלוח לו בעצמכם):' }), a, cp]));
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
