/* ============================================================================
   ishur.io · assets/terms.js · the words one event reads on the client pages
   ----------------------------------------------------------------------------
   26/11: for everyone, a guest who has not answered reads "מתלבטים" and a guest
   who answered "not sure" reads "אולי". 28/11 Richard: one event keeps the
   wording it had ("אצל שוהם שיישאר כמו שהיה"). The worker says which:
   /api/status and /api/account/me carry  terms: 'legacy'  for that event
   (worker/terms.js, KV terms:<token>). No flag = the current words.

   This file is the pages' ONE mapping layer. A page writes its texts in the
   current words, wrapped once:   IshurTerms.t('מתלבטים')
   and gets the same string back, or, for a legacy event, the exact string that
   stood there before commit e936a6a (26/11). It is a table of whole strings, not
   a word swap: "אולי" was "לא בטוחים" on the main tiles and "מתלבטים" in the
   sub-event tiles and the answer menu, and "מתלבטים" is a current word and an
   old word with two different meanings. Labels that come from the worker (send
   schedule, add-on quote, sub-event status) arrive already mapped and are NOT
   passed through here again.

   Other languages: the page still writes Hebrew and assets/i18n.js translates
   by the Hebrew text. The old Hebrew texts have their old translations in
   assets/i18n/legacy/<lang>.json (taken from git history by
   scripts/build-legacy-terms.mjs). They are fetched only for a legacy event and
   handed to i18n.js, which reads them before its own dictionaries.
   ========================================================================== */
(function () {
  'use strict';
  /* current text → the text before 26/11.  "text@place" = the same current text had another old form in that place. */
  var OLD = {
    /* board: tiles, filters, row chips, CSV export (STATUS) */
    'אולי': 'לא בטוחים',
    'מתלבטים': 'לא ענו',
    'כמה אישרו, כמה לא מגיעים וכמה עדיין מתלבטים. המספרים מתעדכנים לבד, ולחיצה על קובייה מסננת את הרשימה.': 'כמה אישרו, כמה לא מגיעים וכמה עדיין לא ענו. המספרים מתעדכנים לבד, ולחיצה על קובייה מסננת את הרשימה.',   /* the guided tour, step 1 (assets/board-guide.js) */
    /* board: sub-event card (tiles, filters) */
    'אולי@sub': 'מתלבטים',
    /* board: message preview */
    'תזכורת למתלבטים': 'תזכורת למי שלא ענה',
    'תזכורת שנייה למתלבטים': 'תזכורת שנייה למי שלא ענה',
    '3 הודעות אישורי הגעה (הזמנה + 2 תזכורות למתלבטים)': '3 הודעות אישורי הגעה (הזמנה + 2 תזכורות למי שלא ענה)',
    'אותה הודעה שוב, רק למתלבטים ולמי שענה אולי': 'אותה הודעה שוב, רק למי שעוד לא ענה',
    /* board: first-visit tour */
    'המספרים האלה מתעדכנים בזמן אמת: כמה אישרו, כמה מגיעים בפועל, כמה סירבו ומי עדיין מתלבט.': 'המספרים האלה מתעדכנים בזמן אמת: כמה אישרו, כמה מגיעים בפועל, כמה סירבו ומי עוד לא ענה.',
    'הרשימה המלאה, עם סטטוס לכל אחד. לוחצים על שם כדי לערוך, ומסננים לפי מי שאישר או מי שעדיין מתלבט.': 'הרשימה המלאה, עם סטטוס לכל אחד. לוחצים על שם כדי לערוך, ומסננים לפי מי שאישר או עוד לא ענה.',
    /* board: the answer menu on a row and its toast */
    '? אולי': '? מתלבטים',
    'סומן: אולי': 'סומן: מתלבטים',
    /* board: answers per send round */
    ' · אולי ': ' · מתלבטים ',
    /* board: the calls add-on card */
    ' מוזמנים עדיין מתלבטים': ' מוזמנים עדיין לא ענו',
    /* board: the extra-send popup */
    'הסבב הנוסף נשלח רק למתלבטים, והמחיר לפי הכמות שלהם.': 'הסבב הנוסף נשלח רק למי שעוד לא ענה, והמחיר לפי הכמות שלהם.',
    'למתלבטים · ': 'למי שלא ענה · ',
    /* print list (checklist.html): the "also the unsure" switch. Its two name tags are CSS, keyed on html[data-terms] there. */
    'גם אולי': 'גם מתלבטים',
    /* personal area: the numbers on an event card, the tour */
    ' עדיין מתלבטים': ' עוד לא ענו',
    'כל אירוע שרכשתם מופיע כאן. לחיצה על אירוע קרוב פותחת את לוח הבקרה שלו: מי אישר, מי עדיין מתלבט, ומה יוצא מתי.': 'כל אירוע שרכשתם מופיע כאן. לחיצה על אירוע קרוב פותחת את לוח הבקרה שלו: מי אישר, מי עוד לא ענה, ומה יוצא מתי.'
  };
  /* for the translation overlay only (scripts/build-legacy-terms.mjs): texts the page builds from a piece above and a
     number. [current form, old form] as i18n.js sees them, numbers as {n}. */
  var I18N_FORMS = [
    ['אולי · {n}', 'מתלבטים · {n}']   /* a sub-event filter chip */
  ];

  var mode = '';            /* '' = current words · 'legacy' */
  var raw = Object.create(null), loading = Object.create(null);   /* lang → the old translations */
  var BASE = (function () { try { var cs = document.currentScript && document.currentScript.src; return cs ? cs.replace(/terms\.js(\?.*)?$/, 'i18n/legacy/') : 'assets/i18n/legacy/'; } catch (e) { return 'assets/i18n/legacy/'; } })();
  var V = '20261128a';

  /* one text. m = the mode of one event when a page shows several (the personal area); otherwise the page's mode. */
  function t(s, place, m) {
    if ((m == null ? mode : m) !== 'legacy') return s;
    var k = place ? s + '@' + place : s;
    return OLD[k] != null ? OLD[k] : (OLD[s] != null ? OLD[s] : s);
  }

  /* i18n.js and this file load in either order; whoever comes second calls sync() */
  function sync() {
    var I = window.IshurI18n;
    if (!I || !I.legacy) return;
    var lang = I.get ? I.get() : 'he';
    if (mode !== 'legacy') { I.legacy(false); return; }
    I.legacy(true, lang, raw[lang] || null);
    if (lang === 'he' || raw[lang] || loading[lang]) return;
    loading[lang] = 1;
    fetch(BASE + lang + '.json?v=' + V).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      loading[lang] = 0;
      if (j && typeof j === 'object') { raw[lang] = j; if (mode === 'legacy' && window.IshurI18n && IshurI18n.get() === lang) IshurI18n.legacy(true, lang, j); }
    })['catch'](function () { loading[lang] = 0; });
  }

  function set(m) {
    var next = m === 'legacy' ? 'legacy' : '';
    if (next === mode) return;
    mode = next;
    try { if (mode) document.documentElement.setAttribute('data-terms', mode); else document.documentElement.removeAttribute('data-terms'); } catch (e) {}
    sync();
  }

  window.IshurTerms = { t: t, set: set, get: function () { return mode; }, sync: sync, _old: OLD, _forms: I18N_FORMS };
})();
