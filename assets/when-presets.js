/* 07/12/2026 Richard: "מתי לחייג" preset chips (assets/menu.js, inputs with data-imdt).
   IshurWhen.preset(id, now) → "YYYY-MM-DDTHH:MM" in Israel time. Pure (now is passed in), tested in
   worker/test/when-presets.test.mjs. A preset only fills the picker; nothing is saved until שמירה.
     today  before 10:00 → 10:00 · 10:00–20:00 → the next full half hour (on a half hour: that one), up to 20:00 ·
            after 20:00, or Friday/Saturday → the next allowed day at 10:00
     tomorrow / week / month / month2 → that day at 10:00 (a month on the 31st → the month's last day)
   Friday or Saturday always moves to the next Sunday. */
(function (root) {
  'use strict';
  var IDS = [['today', 'היום'], ['tomorrow', 'מחר'], ['week', 'עוד שבוע'], ['month', 'עוד חודש'], ['month2', 'עוד חודשיים']];
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ilParts(now) {
    var f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    var p = {}; f.formatToParts(now).forEach(function (x) { p[x.type] = x.value; });
    return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute };
  }
  /* calendar math on a plain date (UTC noon: no DST edge) */
  function day(y, m, d) { return new Date(Date.UTC(y, m - 1, d, 12)); }
  function add(dt, n) { return new Date(dt.getTime() + n * 864e5); }
  function addMonths(dt, k) { var y = dt.getUTCFullYear(), m = dt.getUTCMonth() + k, d = dt.getUTCDate(); var last = new Date(Date.UTC(y, m + 1, 0, 12)).getUTCDate(); return new Date(Date.UTC(y, m, Math.min(d, last), 12)); }
  function allowed(dt) { var w = dt.getUTCDay(); return w === 5 ? add(dt, 2) : w === 6 ? add(dt, 1) : dt; }
  function fmt(dt, hm) { return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate()) + 'T' + hm; }
  function preset(id, now) {
    var p = ilParts(now || new Date()), t = day(p.y, p.m, p.d), mins = p.h * 60 + p.mi;
    if (id === 'today') {
      var w = t.getUTCDay();
      if (w === 5 || w === 6) return fmt(allowed(t), '10:00');
      if (mins <= 600) return fmt(t, '10:00');
      var up = Math.ceil(mins / 30) * 30;
      if (up > 1200) return fmt(allowed(add(t, 1)), '10:00');
      return fmt(t, pad(Math.floor(up / 60)) + ':' + pad(up % 60));
    }
    if (id === 'tomorrow') return fmt(allowed(add(t, 1)), '10:00');
    if (id === 'week') return fmt(allowed(add(t, 7)), '10:00');
    if (id === 'month') return fmt(allowed(addMonths(t, 1)), '10:00');
    if (id === 'month2') return fmt(allowed(addMonths(t, 2)), '10:00');
    return '';
  }
  var api = { IDS: IDS, preset: preset };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.IshurWhen = api;
})(typeof window !== 'undefined' ? window : this);
