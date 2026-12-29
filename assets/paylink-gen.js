/* ishur.io · structured pay-link generator (03/11, pay links v2).
   Admin picks package, records and add-ons; the Worker prices it (POST
   /api/pay-link with records → server sum) and returns a Grow link. The live
   total here is a preview mirroring the same tables; the server's number is
   the one on the link. No native selects/checkboxes: dropdowns and toggles
   are buttons. Usage: IshurPayLinkGen.mount(containerId, adminKey). */
(function (root) {
  var RATES = { msg: 0.30, call: 2, base: 20 };   /* worker ADDON_RATES */
  var PLAN_HE = { basic: 'בסיס', pro: 'פרמיום', premium: 'הכל כלול' };
  var CALLS_INCLUDED = { pro: 1, premium: 1 };
  /* 29/12 ניהול אלכוהול באירוע (worker/paylink.js ALCOHOL_PRICE): ₪590, only as an add-on to a purchase with our hostesses.
     The question appears under the hostess choice, only when hostesses were chosen and while the Worker says the add-on is on
     (switch ALCOHOL_ADDON); the server prices and refuses it without hostesses. */
  var ALCOHOL = 590;
  var ALCOHOL_WHAT = 'דיילת אחת שלנו אחראית רק על האלכוהול, עד 00:00: סופרת את הבקבוקים בתחילת האירוע, מוציאה לבר בשלבים, מחזירה את מה שנשאר סגור, והלקוח מקבל סיכום.';
  function alcoholLine(s, h) { return s.alcohol && s.alcohol_on && h ? { label: 'ניהול אלכוהול באירוע', price: ALCOHOL } : null; }

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function hostessPrices(cfg) {
    var out = {}; ((cfg.HOSTESS && cfg.HOSTESS.tiers) || []).forEach(function (t) { out[t.count] = t.price; }); return out;
  }
  function travelFor(cfg, n) { return cfg.HOSTESS && cfg.HOSTESS.travelFor ? cfg.HOSTESS.travelFor(n) : (n >= 2 ? 500 : 250); }
  function tiers(cfg) { return Object.keys(cfg.PRICE_TABLE || {}).map(Number).sort(function (a, b) { return a - b; }); }

  /* Richard 03/11 20:20 (final rules, same as worker/paylink.js priceQuote):
     hostesses → ALWAYS the bundle (הכל כלול + hostesses, one price; "בלי שיחות"
     keeps the price, plan basic). Up to 700: 1 ₪1,790 / 2 ₪1,990; above 700:
     2 ₪2,390 / 3 ₪2,590. Design and calls inside a bundle are "כלול" ₪0. */
  function bundleTable(cfg, records) { return cfg.bundleTable ? cfg.bundleTable(records) : (Number(records) > 700 ? { 2: 2390, 3: 2590 } : { 1: 1790, 2: 1990 }); }
  function coerce(cfg, records, n) {
    n = Number(n) || 0; if (!n) return { n: 0, note: '' };
    if (bundleTable(cfg, records)[n]) return { n: n, note: '' };
    return { n: 2, note: Number(records) > 700 ? 'מעל 700 רשומות: מינימום 2 דיילות' : '3 דיילות רק מעל 700 רשומות: עודכן ל-2' };
  }
  function price(s, cfg) {
    var lines = [], pt = (cfg.PRICE_TABLE || {})[s.records];
    if (!pt) return { lines: [], total: 0 };
    var co = coerce(cfg, s.records, s.hostesses), h = co.n;
    var b = h && cfg.bundlePick ? cfg.bundlePick(s.records, h) : null;
    var wave = Math.ceil(RATES.msg * s.records + RATES.base);
    if (b) {
      var hl = h === 1 ? 'דיילת אחת' : h + ' דיילות', plan = s.no_calls ? 'basic' : 'premium';
      lines.push({ label: s.records + ' רשומות · ' + (s.no_calls ? 'חבילה + דיילות, בלי שיחות (' + hl + ')' : 'הכל כלול + ' + hl), price: b.total });
      if (s.design) lines.push({ label: 'עיצוב ההזמנה במתנה', price: 0, incl: true });
      if (s.travel) lines.push({ label: 'נסיעות דיילות', price: b.travel != null ? b.travel : travelFor(cfg, h) });
      if (s.extra_wave) lines.push({ label: 'גל תזכורת שלישי', price: wave });
      if (alcoholLine(s, h)) lines.push(alcoholLine(s, h));
      return { lines: lines, total: lines.reduce(function (a, l) { return a + l.price; }, 0), bundle: cfg.bundleKeyOf ? cfg.bundleKeyOf(b) : 'bundle', bundleTotal: b.total, plan: plan, hostesses: h, note: co.note };
    }
    if (!pt[s.plan]) return { lines: [], total: 0 };
    lines.push({ label: s.records + ' רשומות ' + PLAN_HE[s.plan], price: pt[s.plan] });
    if (s.design) lines.push({ label: 'עיצוב הזמנה', price: cfg.DESIGN_PRICE || 79 });
    var hp = hostessPrices(cfg);
    if (h && hp[h]) lines.push({ label: h === 1 ? 'דיילת אחת' : h + ' דיילות', price: hp[h] });
    if (s.travel && h) lines.push({ label: 'נסיעות דיילות', price: travelFor(cfg, h) });
    if (s.extra_wave) lines.push({ label: 'גל תזכורת שלישי', price: wave });
    if (s.calls && !CALLS_INCLUDED[s.plan]) lines.push({ label: 'שיחות AI למתלבטים', price: Math.ceil(RATES.call * s.records + RATES.base) });
    if (alcoholLine(s, h)) lines.push(alcoholLine(s, h));
    return { lines: lines, total: lines.reduce(function (a, l) { return a + l.price; }, 0), plan: s.plan, hostesses: h, note: co.note };
  }
  function phoneOk(p) { var d = String(p || '').replace(/\D/g, ''); return /^05\d{8}$/.test(d) || /^9725\d{8}$/.test(d); }
  function problems(s) {
    var out = [];
    if (String(s.name || '').trim().length < 2) out.push('שם לקוח');
    if (!phoneOk(s.phone)) out.push('טלפון נייד ישראלי');
    if (!s.occasion) out.push('סוג אירוע');
    if (s.event_date && !/^\d{4}-\d{2}-\d{2}$/.test(s.event_date)) out.push('תאריך');
    return out;
  }
  function waText(link) { return 'היי, בהמשך לשיחה שלנו, זה הקישור לתשלום: ' + link; }
  function waHref(phone, link) {
    var d = String(phone || '').replace(/\D/g, ''); if (/^0/.test(d)) d = '972' + d.slice(1);
    return 'https://wa.me/' + d + '?text=' + encodeURIComponent(waText(link));
  }

  /* 03/11 layout (Richard): ONE card, form-like. One field per row, label above, aligned widths:
     name → phone → occasion → date → package → records → add-ons (checklist, price at the row end)
     → total (big) → one filled primary action. Secondary buttons are quiet tinted, 44px, radius 10. */
  function dd(id, label, value, opts, open) {
    var cur = opts.filter(function (o) { return String(o.v) === String(value); })[0];
    return '<div class="plg-f plg-dd' + (open ? ' open' : '') + '"><span class="lbl" id="plg-l-' + id + '">' + esc(label) + '</span>' +
      '<button type="button" class="plg-ddb ic-select" data-dd="' + id + '" aria-haspopup="listbox" aria-labelledby="plg-l-' + id + '" aria-expanded="' + (open ? 'true' : 'false') + '"><span>' + esc(cur ? cur.t : 'בחירה') + '</span>' + CHEV + '</button>' +
      (open ? '<div class="plg-ddl ic-menu" role="listbox">' + opts.map(function (o) {
        return '<button type="button" class="ic-menu-i" role="option" aria-selected="' + (String(o.v) === String(value)) + '" data-set="' + id + '" data-v="' + esc(o.v) + '"' + (o.off ? ' disabled' : '') + '>' + esc(o.t) + '</button>';
      }).join('') + '</div>' : '') + '</div>';
  }
  /* 12/11 Richard: nothing on this form is a dead spot — a chip that cannot be chosen answers the click with the reason */
  function tg(key, label, on, extra, off, why) {
    return '<button type="button" class="plg-tg ic-chip' + (on ? ' on is-on' : '') + (off ? ' off' : '') + '" role="checkbox" aria-checked="' + (!!on) + '" data-tg="' + key + '"' + (off ? ' aria-disabled="true" data-why="' + esc(why || 'לא זמין בבחירה הנוכחית') + '"' : '') + '>' +
      '<span class="box" aria-hidden="true">' + (on ? '✓' : '') + '</span><span class="t">' + esc(label) + '</span><b>' + esc(extra || '') + '</b></button>';
  }
  var CHEV = '<svg class="ic-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5 12 15l5.5-5.5"/></svg>';
  function money(n) { return '₪' + Number(n || 0).toLocaleString('he-IL'); }
  function field(label, html) { return '<label class="plg-f"><span class="lbl">' + esc(label) + '</span>' + html + '</label>'; }

  function render(s, cfg) {
    var pr = price(s, cfg), hp = hostessPrices(cfg), recs = tiers(cfg);
    var occ = (cfg.OCCASIONS || []).map(function (o) { return { v: o.value, t: o.label }; });
    var bt = bundleTable(cfg, s.records), big = Number(s.records) > 700;
    var hostOpts = [0, 1, 2, 3].map(function (n) {
      return { v: n, t: n === 0 ? 'בלי דיילות' : (n === 1 ? 'דיילת אחת' : n + ' דיילות') + (bt[n] ? ' · הכל כלול ' + money(bt[n]) : (n === 3 ? ' · רק מעל 700 רשומות' : ' · מעל 700 מינימום 2')), off: n > 0 && !bt[n] };
    });
    var inB = !!pr.bundle;
    var miss = problems(s);
    var wave = Math.ceil(RATES.msg * s.records + RATES.base), callsP = Math.ceil(RATES.call * s.records + RATES.base);
    return '<div class="plg">' +
      field('שם הלקוח *', '<input data-in="name" value="' + esc(s.name) + '" autocomplete="off">') +
      field('טלפון *', '<input data-in="phone" inputmode="tel" dir="ltr" placeholder="05X-XXXXXXX" value="' + esc(s.phone) + '">') +
      dd('occasion', 'סוג אירוע *', s.occasion, occ, s.open === 'occasion') +
      '<div class="plg-f"><span class="lbl">תאריך האירוע (לא חובה)</span><input data-in="event_date" data-idate="free" type="date" value="' + esc(s.event_date) + '"></div>' +
      (inB ? '<div class="plg-f"><span class="lbl">חבילה</span><div class="plg-list">' + tg('no_calls', 'בלי שיחות בכלל (אותו מחיר, חבילת בסיס)', s.no_calls, s.no_calls ? 'חבילה + דיילות' : 'הכל כלול') + '</div></div>'
        : dd('plan', 'חבילה', s.plan, ['basic', 'pro', 'premium'].map(function (k) { return { v: k, t: PLAN_HE[k] }; }), s.open === 'plan')) +
      dd('records', 'רשומות', s.records, recs.map(function (n) { return { v: n, t: 'עד ' + n + ' רשומות' }; }), s.open === 'records') +
      '<div class="plg-f"><span class="lbl">תוספות</span><div class="plg-list">' +
        '<div class="plg-li">' + dd('hostesses', 'דיילות באירוע', s.hostesses, hostOpts, s.open === 'hostesses') + '<b>' + (inB ? money(pr.bundleTotal) : (s.hostesses && hp[s.hostesses] ? money(hp[s.hostesses]) : '')) + '</b></div>' +
        (pr.note ? '<div class="plg-li"><span class="plg-miss">' + esc(pr.note) + '</span></div>' : '') +
        (s.alcohol_on && pr.hostesses ? '<span class="plg-br" aria-hidden="true"></span>' + tg('alcohol', 'להוסיף ניהול אלכוהול?', s.alcohol, money(ALCOHOL)) +
          '<button type="button" class="plg-what" data-plg="alc-what" aria-expanded="' + (!!s.alc_what) + '">מה זה ניהול אלכוהול?</button>' + (s.alc_what ? '<div class="plg-li plg-whatb"><span>' + esc(ALCOHOL_WHAT) + '</span></div>' : '') : '') +
        tg('design', inB ? 'עיצוב ההזמנה במתנה' : 'עיצוב הזמנה', s.design, inB ? 'כלול · ' + money(0) : money(cfg.DESIGN_PRICE || 79)) +
        tg('travel', 'נסיעות (מחוץ למרכז)', s.travel && s.hostesses, s.hostesses ? money(inB && cfg.bundlePick(s.records, pr.hostesses).travel != null ? cfg.bundlePick(s.records, pr.hostesses).travel : travelFor(cfg, pr.hostesses || s.hostesses)) : 'רק עם דיילות', !s.hostesses, 'נסיעות מתווספות רק כשיש דיילות. בחרו קודם דיילות') +
        tg('extra_wave', 'גל תזכורת שלישי', s.extra_wave, money(wave)) +
        (inB ? (s.no_calls ? '' : tg('calls', 'סבב שיחות AI', false, 'כלול · ' + money(0), true, 'סבב השיחות כבר כלול בחבילה הזו'))
          : tg('calls', 'סבב שיחות AI', s.calls && !CALLS_INCLUDED[s.plan], CALLS_INCLUDED[s.plan] ? 'כלול בחבילה' : money(callsP), !!CALLS_INCLUDED[s.plan], 'סבב השיחות כבר כלול בחבילה הזו')) +
      '</div></div>' +
      '<div class="plg-sum">' + pr.lines.map(function (l) { return '<div><span>' + esc(l.label) + '</span><span>' + money(l.price) + '</span></div>'; }).join('') +
        '<div class="tot"><span>סה"כ</span><span>' + money(pr.total) + '</span></div>' +
        '<div class="note">הסכום הסופי מחושב בשרת מאותן טבלאות</div></div>' +
      '<div class="plg-act">' +
        '<button type="button" class="plg-btn p ic-btn ic-btn-primary" data-plg="make"' + (s.busy ? ' disabled' : '') + (miss.length ? ' aria-disabled="true"' : '') + '>' + (s.busy ? 'יוצר…' : 'צור קישור') + '</button>' +
        (miss.length ? '<span class="plg-miss">חסר: ' + esc(miss.join(', ')) + '</span>' : '') +
        (s.err ? '<span class="plg-miss">' + esc(s.err) + '</span>' : '') +
      '</div>' +
      (s.url ? '<div class="plg-out"><div class="u">' + esc(s.url) + '</div>' +
        '<div class="d">' + esc(s.desc || '') + ' · ' + money(s.serverSum) + '</div>' +
        '<div class="plg-act"><button type="button" class="plg-btn ic-btn ic-btn-secondary ic-btn-sm" data-plg="copy">' + (s.copied ? '✓ הועתק' : 'העתקת קישור') + '</button>' +
        '<a class="plg-btn ic-btn ic-btn-secondary ic-btn-sm" data-plg="wa" target="_blank" rel="noopener" href="' + esc(waHref(s.phone, s.url)) + '">שליחה בוואטסאפ ללקוח</a></div></div>' : '') +
      '</div>';
  }

  /* tokens = the ishur.io brand set (assets/ops/ops.css :root), with the admin pages' own vars as fallbacks */
  var CSS = '.plg-card{--b:var(--pine,#0F4C35);--b2:#0A3826;--b4:#F3F8F5;--ln:var(--line,#E1E4DE);--r:8px;background:var(--card,#fff);border:1px solid var(--ln);border-radius:8px;padding:1.1rem 1.2rem;margin-top:.5rem;box-shadow:0 1px 3px rgba(15,46,34,.05),0 14px 40px rgba(15,46,34,.06);display:flex;flex-direction:column;gap:1.2rem}' +
    'html[data-theme=dark] .plg-card{--b2:#7BC9A4;--b4:#132B20}' +
    '.plg{display:flex;flex-direction:column;gap:.95rem;max-width:34rem}' +
    '.plg .lbl{display:block;font-size:.78rem;font-weight:600;color:var(--ink2,#4E5C55);margin-bottom:.35rem}' +
    '.plg-f{display:flex;flex-direction:column;position:relative}' +
    '.plg-f input{font:inherit;font-size:.92rem;height:44px;padding:0 .8rem;border:1px solid var(--ln);border-radius:var(--r);background:var(--card,#fff);color:var(--ink,#1B2620);width:100%;box-sizing:border-box}' +
    '.plg-f input:focus{outline:none;border-color:var(--b);box-shadow:0 0 0 3px rgba(15,76,53,.12)}' +
    '.plg-ddb{display:flex;width:100%}.plg-ddb>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.plg-ddl{position:absolute;z-index:20;inset-inline:0;top:100%;margin-top:.25rem;display:flex;flex-direction:column;max-height:16rem;overflow:auto}' +
    '.plg-ddl .ic-menu-i{white-space:nowrap}.plg-ddl .ic-menu-i[aria-selected=true]{font-weight:600;color:var(--green2,#0A3826)}.plg-ddl .ic-menu-i:disabled{cursor:not-allowed}' +
    '.plg-list{border:1px solid var(--ln);border-radius:8px;overflow:visible}' +
    '.plg-li{display:grid;grid-template-columns:1fr auto;align-items:center;gap:.8rem;min-height:52px;padding:.4rem .9rem;border-bottom:1px solid var(--ln)}' +
    '.plg-li .plg-dd .lbl{margin-bottom:.2rem}.plg-li b,.plg-tg b{font-variant-numeric:tabular-nums;font-weight:600;color:var(--ink2,#4E5C55);min-width:4.5rem;text-align:end}' +
    '.plg-tg .box{width:1rem;height:1rem;border:1.5px solid currentColor;border-radius:4px;display:inline-grid;place-items:center;font-size:.65rem;flex:none}.plg-tg:disabled,.plg-tg.off{opacity:.6}' +
    '.plg-tg b{font-variant-numeric:tabular-nums;font-weight:600}' +
    '.plg .plg-btn[aria-disabled=true]{pointer-events:auto}' +
    '.plg-sum{font-size:.86rem;display:flex;flex-direction:column;gap:.25rem}.plg-sum div{display:flex;justify-content:space-between;gap:1rem;color:var(--ink2,#4E5C55)}' +
    '.plg-sum .tot{color:var(--ink,#1B2620);font-weight:600;font-size:1rem;align-items:baseline;border-top:2px solid var(--ln);padding-top:.6rem;margin-top:.35rem;font-variant-numeric:tabular-nums}.plg-sum .tot span:last-child{font-family:Rubik,inherit;font-size:1.9rem;letter-spacing:-.02em}.plg-sum .note{font-size:.72rem;color:var(--ink3,#7F8C86)}' +
    '.plg-act{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}' +
    '.plg-br{flex-basis:100%;height:0}.plg-tg[data-tg=alcohol]{min-height:44px}.plg-what{font:inherit;font-size:.78rem;min-height:44px;padding:0 .3rem;border:0;background:none;color:var(--b2);text-decoration:underline;cursor:pointer}.plg-whatb{flex-basis:100%;font-size:.8rem;color:var(--ink2,#4E5C55);line-height:1.5}' +
    'html[data-theme=dark] .plg-card{--b4:#1C2E25;--b2:#8FD3AE}' +
    '.plg-miss{font-size:.8rem;color:#A8402F}.plg-out{display:flex;flex-direction:column;gap:.5rem;padding-top:.9rem;border-top:1px solid var(--ln)}.plg-out .u{font-size:.8rem;direction:ltr;text-align:left;word-break:break-all;color:var(--ink2,#4E5C55);background:var(--b4);border-radius:var(--r);padding:.55rem .7rem}.plg-out .d{font-size:.8rem;color:var(--ink2,#4E5C55)}' +
    '.plg-saved{border-top:1px solid var(--ln);padding-top:1rem}.plg-saved h3{font-size:.95rem;margin:0 0 .5rem;display:flex;gap:.5rem;flex-wrap:wrap;align-items:baseline}.plg-saved h3 span{font-size:.72rem;font-weight:500;color:var(--ink3,#7F8C86)}' +
    '.plg-card .lk{border-radius:8px;border-inline-start-width:4px}.plg-card .lk input{height:36px;border-radius:8px}' +
    /* 09/11 (Richard): "קצר וקולע" — the same form, compact: fields in a grid, add-ons as one row of pills, total + button on one line */
    '.plg{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.6rem .7rem;max-width:none;align-items:end}' +
    '.plg .lbl{margin-bottom:.2rem;font-size:.72rem}.plg-f input{height:38px;font-size:.88rem}' +
    '.plg > .plg-f:nth-child(-n+4){grid-column:span 1}@media (max-width:900px){.plg{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
    '.plg > .plg-f:has(.plg-list){grid-column:1/-1}' +
    '.plg-list{border:0;display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}' +
    '.plg-li{border:0;padding:0;min-height:0;display:flex;gap:.4rem;align-items:center;width:auto}.plg-li .plg-dd .lbl{display:none}.plg-li .plg-ddb{width:auto;min-width:9rem}.plg-li b{min-width:0}' +
    '.plg-tg{gap:.4rem}.plg-tg b{min-width:0;font-size:.78rem}' +
    '.plg-sum{grid-column:1/span 2;flex-direction:row;flex-wrap:wrap;align-items:baseline;gap:.3rem .9rem}.plg-sum div{font-size:.78rem}.plg-sum .tot{border:0;padding:0;margin:0;order:-1;gap:.4rem}.plg-sum .tot span:last-child{font-size:1.35rem}.plg-sum .note{display:none}' +
    '.plg-act{grid-column:3/-1;justify-content:flex-end}' +
    '.plg-out{grid-column:1/-1;flex-direction:row;flex-wrap:wrap;align-items:center;padding-top:.5rem}.plg-out .u{flex:1;min-width:14rem;padding:.4rem .6rem}' +
    '@media (max-width:900px){.plg-sum,.plg-act{grid-column:1/-1;justify-content:flex-start}}';

  /* 29/11: the design language (assets/controls.css): the dropdown trigger = .ic-select + the one chevron, its list =
     .ic-menu / .ic-menu-i, the add-ons = .ic-chip (on = .is-on), the actions = .ic-btn (צור קישור primary 44, copy + WhatsApp
     secondary sm). An aria-disabled "צור קישור" still answers the click (it jumps to what is missing). A page that does not
     load controls.css (the retired admin.html / leads.html) keeps the old look below, in the old order. */
  var CSS_IC = '.plg-tg b{color:inherit}' +   /* the price on an add-on chip takes the chip's colour (filled when on) */
    '.plg-card .isel-btn,.plg-card .isel-native,.plg-card input{border-radius:8px}';   /* the date field of assets/datepicker.js inside the card: radius 8 like the rest (picker.css draws 9) */
  var LEGACY = '' +
    '.plg-ddb .ic-chev{display:none}' +
    '.plg-ddb{text-align:start;cursor:pointer;display:flex;align-items:center;justify-content:space-between}.plg-ddb::after{content:"";width:7px;height:7px;border:solid var(--ink3,#7F8C86);border-width:0 1.5px 1.5px 0;transform:rotate(45deg) translateY(-2px)}' +
    '.plg-ddb{font:inherit;font-size:.92rem;height:44px;padding:0 .8rem;border:1px solid var(--ln);border-radius:var(--r);background:var(--card,#fff);color:var(--ink,#1B2620);width:100%;box-sizing:border-box;cursor:pointer;align-items:center;justify-content:space-between}.plg-ddb:focus-visible{outline:none;border-color:var(--b);box-shadow:0 0 0 3px rgba(15,76,53,.12)}' +
    '.plg-ddl{position:absolute;z-index:20;inset-inline:0;top:100%;margin-top:.25rem;background:var(--card,#fff);border:1px solid var(--ln);border-radius:var(--r);box-shadow:0 8px 28px rgba(0,0,0,.12);display:flex;flex-direction:column;max-height:16rem;overflow:auto;padding:.25rem}' +
    '.plg-ddl{background:var(--card,#fff);border:1px solid var(--ln);border-radius:var(--r);box-shadow:0 8px 28px rgba(0,0,0,.12);padding:.25rem}' +
    '.plg-ddl button{font:inherit;font-size:.88rem;text-align:start;min-height:40px;padding:0 .7rem;border:0;border-radius:8px;background:none;color:var(--ink,#1B2620);cursor:pointer;white-space:nowrap}.plg-ddl button[aria-selected=true]{font-weight:700;color:var(--b)}.plg-ddl button:hover{background:var(--b4)}.plg-ddl button:disabled{opacity:.45;cursor:not-allowed}' +
    '.plg-tg{display:grid;grid-template-columns:1fr auto;align-items:center;gap:.8rem;min-height:52px;padding:.4rem .9rem;border-bottom:1px solid var(--ln)}' +
    '.plg-tg{grid-template-columns:auto 1fr auto;width:100%;font:inherit;font-size:.92rem;border:0;border-bottom:1px solid var(--ln);background:none;color:var(--ink,#1B2620);cursor:pointer;text-align:start}.plg-tg:last-child{border-bottom:0}.plg-tg:hover:not(:disabled){background:var(--b4)}' +
    '.plg-tg .box{width:1.25rem;height:1.25rem;border:1.5px solid var(--ln);border-radius:6px;display:inline-grid;place-items:center;font-size:.75rem}.plg-tg.on .box{background:var(--b);color:#fff;border-color:var(--b)}.plg-tg:disabled,.plg-tg.off{opacity:.6}.plg-btn[aria-disabled=true]{opacity:.6}' +
    '.plg-btn,.plg-card .sbtn{font:inherit;font-size:.9rem;font-weight:600;height:44px;padding:0 1.1rem;border-radius:var(--r);border:1px solid rgba(15,76,53,.2);background:var(--b4);color:var(--b2);cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:.4rem;text-decoration:none;transition:background .15s,transform .1s}' +
    'html[data-theme=dark] .plg-btn.p,html[data-theme=dark] .plg-card .sbtn.p{color:#0A2119}html[data-theme=dark] .plg-card{--b4:#1C2E25;--b2:#8FD3AE}.plg-btn:active,.plg-card .sbtn:active{transform:scale(.97)}.plg-btn.p,.plg-card .sbtn.p{background:var(--b);border-color:transparent;color:#fff}.plg-btn:disabled{opacity:.45;cursor:not-allowed}.plg-card .sbtn.d{background:none;border-color:transparent;color:#A8402F}' +
    '.plg-card .isel-btn,.plg-card .isel-native,.plg-card input,.plg-card .sbtn,.plg-card button{border-radius:8px}' +
    '.plg-btn[aria-disabled=true]{opacity:.6}' +
    '.plg-ddb{height:38px;font-size:.88rem}' +
    '.plg-li .plg-ddb{height:34px;border-radius:8px;font-size:.82rem}' +
    '.plg-tg{display:inline-flex;width:auto;min-height:34px;padding:0 .7rem 0 .5rem;border:1px solid var(--ln)!important;border-radius:8px;gap:.4rem;font-size:.82rem;background:var(--card,#fff)}.plg-tg.on{border-color:var(--b)!important;background:var(--b4)}.plg-tg b{min-width:0;font-size:.78rem}.plg-tg .box{width:1rem;height:1rem;font-size:.65rem}' +
    '.plg-btn{height:38px}';

  function fresh() { return { plan: 'basic', records: 100, hostesses: 0, no_calls: false, design: false, travel: false, extra_wave: false, calls: false, alcohol: false, alcohol_on: false, name: '', phone: '', occasion: '', event_date: '', open: '', busy: false, url: '', err: '' }; }
  function payload(s, cfg) {
    cfg = cfg || root.ISHUR_CONFIG || {};
    var pr = price(s, cfg), h = pr.hostesses != null ? pr.hostesses : (Number(s.hostesses) || 0), plan = pr.bundle ? pr.plan : s.plan;
    return { plan: plan, records: Number(s.records), name: String(s.name).trim(), phone: String(s.phone).trim(), occasion: s.occasion, event_date: s.event_date || '',
      no_calls: !!(pr.bundle && s.no_calls),
      addons: { design: !!s.design, hostesses: h, travel: !!(s.travel && h), extra_wave: !!s.extra_wave, calls: !!(!pr.bundle && s.calls && !CALLS_INCLUDED[plan]), alcohol: !!(s.alcohol && s.alcohol_on && h) } };
  }

  function mount(id, key) {
    var doc = root.document, host = doc.getElementById(id), cfg = root.ISHUR_CONFIG;
    if (!host || !cfg || host.dataset.plg) return;
    host.dataset.plg = '1';
    var st = doc.createElement('style'); st.textContent = CSS + (doc.querySelector('link[href*="controls.css"]') ? CSS_IC : LEGACY); doc.head.appendChild(st);
    var BASE = cfg.endpoint('status').replace(/\/api\/status$/, '');
    var s = fresh();
    root.fetch(BASE + '/api/alcohol-admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key, action: 'state' }) })
      .then(function (r) { return r.json(); }).then(function (j) { if (j && j.ok && j.on) { s.alcohol_on = true; draw(); } }).catch(function () {});
    function draw() { host.innerHTML = render(s, cfg); if (root.IshurDate && root.IshurDate.enhanceAll) { try { root.IshurDate.enhanceAll(host); } catch (e) {} } }
    function changed() { s.url = ''; s.err = ''; s.copied = false; }
    host.addEventListener('click', function (ev) {
      var b = ev.target.closest('button,a'); if (!b || !host.contains(b)) { return; }
      if (b.dataset.dd) { s.open = s.open === b.dataset.dd ? '' : b.dataset.dd; draw(); return; }
      if (b.dataset.set) {
        var k = b.dataset.set, v = b.dataset.v;
        s[k] = (k === 'records' || k === 'hostesses') ? Number(v) : v;
        if (k === 'hostesses' && !s.hostesses) { s.travel = false; s.no_calls = false; s.alcohol = false; s.alc_what = false; }
        s.open = ''; changed(); draw(); return;
      }
      if (b.dataset.tg && b.getAttribute('aria-disabled') === 'true') { s.err = b.dataset.why || ''; draw(); return; }
      if (b.dataset.tg) { s[b.dataset.tg] = !s[b.dataset.tg]; changed(); draw(); return; }
      if (b.dataset.plg === 'alc-what') { s.alc_what = !s.alc_what; draw(); return; }
      if (b.dataset.plg === 'copy') {
        var done = function () { s.copied = true; draw(); };
        if (root.navigator.clipboard && root.navigator.clipboard.writeText) root.navigator.clipboard.writeText(s.url).then(done, function () {});
        return;
      }
      if (b.dataset.plg === 'make') {
        if (problems(s).length) {
          /* go to the first thing that is missing instead of doing nothing */
          var need = !String(s.name || '').trim() || String(s.name).trim().length < 2 ? 'name' : !phoneOk(s.phone) ? 'phone' : '';
          if (need) { var f = host.querySelector('[data-in="' + need + '"]'); if (f) f.focus(); }
          else if (!s.occasion) { s.open = 'occasion'; draw(); }
          return;
        }
        s.busy = true; s.err = ''; draw();
        var body = Object.assign({ admin_key: key }, payload(s, cfg));
        root.fetch(BASE + '/api/pay-link', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(root.IshurGuard ? root.IshurGuard.stamp(body) : body) })
          .then(function (r) { return r.json().catch(function () { return { ok: false, why: 'http-' + r.status }; }); })
          .then(function (j) {
            s.busy = false;
            if (j && j.ok && j.url) { s.url = j.url; s.desc = j.description; s.serverSum = j.sum; }
            else s.err = 'לא נוצר קישור' + (j && (j.why || j.error || j.make) ? ': ' + (j.why || j.error || j.make) : '');
            draw();
          }, function () { s.busy = false; s.err = 'לא נוצר קישור: אין חיבור'; draw(); });
      }
    });
    host.addEventListener('change', function (ev) { var k = ev.target.dataset && ev.target.dataset.in; if (k !== 'event_date') return; s[k] = ev.target.value; changed(); var o = host.querySelector('.plg-out'); if (o) o.remove(); refreshBar(); });
    host.addEventListener('input', function (ev) { var k = ev.target.dataset && ev.target.dataset.in; if (!k) return; s[k] = ev.target.value; if (s.url) { changed(); var o = host.querySelector('.plg-out'); if (o) o.remove(); } refreshBar(); });
    /* typing must not lose focus: only the button bar re-renders while typing */
    function refreshBar() {
      var mk = host.querySelector('[data-plg="make"]'), miss = problems(s), bar = mk && mk.parentNode;
      if (!mk) return; if (miss.length) mk.setAttribute('aria-disabled', 'true'); else mk.removeAttribute('aria-disabled');
      var old = bar.querySelector('.plg-miss'); if (old) old.remove();
      if (miss.length) { var sp = doc.createElement('span'); sp.className = 'plg-miss'; sp.textContent = 'חסר: ' + miss.join(', '); bar.appendChild(sp); }
    }
    /* 16/11: opening a dropdown re-renders the form, so by the time the click reaches the document its target is
       already detached and host.contains() says "outside" — the list closed the instant it opened (Richard:
       "אי אפשר לבחור שום דבר"). The path the event travelled still holds the form. */
    doc.addEventListener('click', function (ev) {
      if (!s.open) return;
      var path = ev.composedPath ? ev.composedPath() : [];
      if (path.indexOf(host) >= 0 || host.contains(ev.target)) return;
      s.open = ''; draw();
    });
    draw();
  }

  /* 07/12 Richard: "מחיר העסקה" of a lead from the catalog — the same price() the quote and the payment link use.
     f = {records, guests, pkg}: records (else guests) → the smallest tier that holds it; pkg = the recommended package
     label of the lead card (בסיס / פרמיום / הכל כלול / הכל כלול + דיילת / + N דיילות); hostesses travel included.
     → the total (₪) or null when the lead lacks a package or a size. */
  var PKG_OF = { 'בסיס': ['basic', 0], 'פרמיום': ['pro', 0], 'הכל כלול': ['premium', 0], 'הכל כלול + דיילת': ['premium', 1], 'הכל כלול + 2 דיילות': ['premium', 2], 'הכל כלול + 3 דיילות': ['premium', 3] };
  function leadCatalog(f, cfg) {
    cfg = cfg || root.ISHUR_CONFIG || {}; f = f || {};
    var pk = PKG_OF[String(f.pkg || '').trim()], want = Number(f.records) || Number(f.guests) || 0, ts = tiers(cfg);
    if (!pk || !want || !ts.length) return null;
    var rec = ts[ts.length - 1]; for (var i = 0; i < ts.length; i++) if (ts[i] >= want) { rec = ts[i]; break; }
    var s = fresh(); s.records = rec; s.plan = pk[0]; s.hostesses = pk[1]; s.travel = pk[1] > 0;
    var pr = price(s, cfg); return pr.total > 0 ? pr.total : null;
  }
  var api = { mount: mount, render: render, price: price, coerce: coerce, problems: problems, payload: payload, waText: waText, waHref: waHref, fresh: fresh, leadCatalog: leadCatalog, PKG_OF: PKG_OF };
  root.IshurPayLinkGen = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
