/* ishur.io · profit-statement.js · "שורה תחתונה" on the money screen (Richard 22/12/2026)
   The block shows exactly what the ONE profit calculation returns (worker/profit.js → /api/ops/profit, the `profit`
   object that rides on /api/cost-log). Nothing is calculated here: this file only ADDS UP the months of a period
   and lays the answer out. Rates, VAT, the clearing fee per payment method, which fixed row gives way to a real
   receipt and which part of a tool is shared are all decided by the worker.

   IshurStatement.periods(profit)        → [{key:'all'|'YYYY-MM', label}]
   IshurStatement.build(profit, key)     → the numbers of that period (see below), or null when there is no answer
   IshurStatement.html(st, opts)         → the block's HTML
   IshurStatement.rowsHtml(profit)       → the table under it, one row per period */
(function (root) {
  'use strict';
  var r2 = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
  var LINE_HE = { wa: 'הודעות וואטסאפ', calls: 'שיחות שיר ונועה + SMS לאורחים', ads: 'פרסום (מטא, לפי החיוב בפועל)', hostess: 'דיילות', event: 'עלויות שהוזנו לאירועים' };
  var WHY_HE = { 'month-not-ended': 'החודש עוד לא נגמר', 'grow-report-missing': 'עמלות לפי התעריף (דוח Grow לא נטען)', 'payments-read-cut': 'יומן התשלומים לא נקרא עד הסוף',
    'fx-fallback': 'שער בנק ישראל לא נקרא, חושב בשער חלופי', 'morning-not-checked': 'לא נבדק מול חשבוניות Morning', 'morning-gap': 'פער מול חשבוניות Morning' };
  var IGN_HE = { 'receipt-exists': 'יש קבלה אמיתית של הספק בחודש הזה', 'failed-charge': 'חיוב שנכשל' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function monthsOf(profit) { return profit && Array.isArray(profit.months) ? profit.months : []; }
  function label(m) { return Number(m.slice(5, 7)) + '/' + m.slice(0, 4); }

  function periods(profit) {
    var ms = monthsOf(profit).map(function (m) { return m.month; }).sort().reverse();
    return [{ key: 'all', label: 'כל הזמן (מ-' + String((profit && profit.from) || '').split('-').reverse().join('/') + ')' }].concat(ms.map(function (m) { return { key: m, label: label(m) }; }));
  }

  /* the period's numbers: sums of the worker's months, line by line */
  function build(profit, key) {
    var all = monthsOf(profit); if (!all.length) return null;
    var ms = key && key !== 'all' ? all.filter(function (m) { return m.month === key; }) : all;
    if (!ms.length) return null;
    var st = { key: key || 'all', months: ms.map(function (m) { return m.month; }), revenue: 0, refunds: 0, vat: 0, net: 0, payments: 0, fees: 0, fees_estimated: 0, total: 0, profit: 0,
      costs: { wa: 0, calls: 0, ads: 0, hostess: 0, event: 0, fixed: 0, manual: 0 }, lines: [], shared: [], shared_total: 0, ignored: [], open: [], alerts: [], unverified: [], fx: { min: null, max: null, fallback: false }, ads_failed: [] };
    var lineBy = {}, sharedBy = {}, unv = {};
    ms.forEach(function (m) {
      st.revenue += m.revenue; st.refunds += m.refunds || 0; st.vat += m.vat; st.net += m.net; st.payments += m.payments || 0; st.fees += m.fees; st.fees_estimated += m.fees_estimated || 0;
      st.total += m.costs.total; st.profit += m.profit; st.shared_total += m.shared_total || 0;
      Object.keys(st.costs).forEach(function (k) { st.costs[k] += Number(m.costs[k]) || 0; });
      (m.lines || []).forEach(function (l) {
        var id = l.line + '|' + (l.line === 'fixed' || l.line === 'manual' ? l.name : '');
        var x = lineBy[id] || (lineBy[id] = { line: l.line, name: l.line === 'fixed' || l.line === 'manual' ? l.name : LINE_HE[l.line] || l.name, ils: 0, usd: null, verified: true, n: 0 });
        x.ils += l.ils; x.n++; if (l.usd != null) x.usd = (x.usd || 0) + l.usd; if (!l.verified) x.verified = false;
      });
      (m.shared || []).forEach(function (s) { var y = sharedBy[s.name] || (sharedBy[s.name] = { name: s.name, vendor: s.vendor, ils: 0 }); y.ils += s.ils; });
      (m.ignored || []).forEach(function (g) { st.ignored.push({ month: m.month, name: g.name, ils: g.ils, why: g.why }); });
      (m.unverified || []).forEach(function (u) { unv[u] = true; });
      if (m.open) st.open.push({ month: m.month, why: m.open_why || [] });
      if (m.gap_ils > 1) st.alerts.push({ month: m.month, gap_ils: m.gap_ils });
      if (m.fx) { if (m.fx.fallback) st.fx.fallback = true; if (m.fx.min != null) st.fx.min = st.fx.min == null ? m.fx.min : Math.min(st.fx.min, m.fx.min); if (m.fx.max != null) st.fx.max = st.fx.max == null ? m.fx.max : Math.max(st.fx.max, m.fx.max); }
      var a = profit.sources && profit.sources.ads && profit.sources.ads[m.month]; if (a && a.ok === false) st.ads_failed.push(m.month);
    });
    var order = { ads: 1, calls: 2, wa: 3, hostess: 4, event: 4.5, fixed: 5, manual: 6 };
    st.lines = Object.keys(lineBy).map(function (k) { var x = lineBy[k]; x.ils = r2(x.ils); if (x.usd != null) x.usd = r2(x.usd); return x; }).sort(function (a, b) { return (order[a.line] - order[b.line]) || (b.ils - a.ils); });
    st.shared = Object.keys(sharedBy).map(function (k) { var y = sharedBy[k]; y.ils = r2(y.ils); return y; }).sort(function (a, b) { return b.ils - a.ils; });
    st.unverified = Object.keys(unv);
    ['revenue', 'refunds', 'vat', 'net', 'fees', 'total', 'profit', 'shared_total'].forEach(function (k) { st[k] = r2(st[k]); });
    Object.keys(st.costs).forEach(function (k) { st.costs[k] = r2(st.costs[k]); });
    st.margin_pct = st.net > 0 ? Math.round(1000 * st.profit / st.net) / 10 : null;
    if (profit.sources && profit.sources.fx && profit.sources.fx.ok === false) st.fx.fallback = true;
    return st;
  }

  function html(st, opts) {
    opts = opts || {};
    if (!st) return '<p style="color:var(--ink3);margin:0">החישוב האחיד של הרווח לא נטען כרגע. לא מוצג כאן חישוב אחר במקומו.</p>';
    var f = function (n) { return Math.round(n).toLocaleString('he-IL'); };
    var line = function (l, v, css) { return '<div style="display:flex;justify-content:space-between;gap:.6rem;padding:.28rem 0;border-bottom:1px solid var(--line)' + (css || '') + '"><span>' + l + '</span><b style="font-variant-numeric:tabular-nums;white-space:nowrap">' + f(v) + ' ₪</b></div>'; };
    var small = function (t) { return ' <small style="color:var(--ink3)">' + t + '</small>'; };
    var head = function (t) { return '<div style="color:var(--ink3);font-size:.74rem;margin:.5rem 0 .2rem">' + t + '</div>'; };
    var pos = function (v) { return ';color:' + (v >= 0 ? '#0F4C35' : '#A8402F'); };
    var h = head('הכנסות');
    h += line('הכנסות כולל מע"מ (' + st.payments + ' תשלומים' + (st.refunds ? ', אחרי זיכויים של ' + f(st.refunds) + ' ₪' : '') + ')', st.revenue);
    h += line('מע"מ בתוך ההכנסות (18%)', st.vat);
    h += line('<b>הכנסות בלי מע"מ</b>', st.net, ';border-bottom:2px solid var(--line)');
    h += head('הוצאות של ishur');
    st.lines.forEach(function (x) {
      var tag = (x.line === 'fixed' || x.line === 'manual' ? small(x.verified ? 'קבלה' : 'קבוע, בלי קבלה') : (x.line === 'event' ? small('הוזן ביד') : x.verified ? '' : small('הערכה'))) + (x.usd != null ? small('$' + x.usd.toLocaleString('he-IL')) : '');
      h += line('&nbsp;&nbsp;' + esc((opts.labels && opts.labels[x.line]) || x.name) + tag, x.ils);   /* the page may name the usage lines itself */
    });
    h += line('&nbsp;&nbsp;עמלות סליקה (Grow, לפי אמצעי התשלום, לפני מע"מ)' + (st.fees_estimated ? small('לפי התעריף ב-' + st.fees_estimated + ' תשלומים') : ''), st.fees);
    h += line('<b>סה"כ הוצאות</b>', st.total, ';border-bottom:2px solid var(--line)');
    h += line('<b>רווח</b>' + (st.margin_pct != null ? small(st.margin_pct + '% מההכנסות בלי מע"מ') : ''), st.profit, pos(st.profit));
    var taxPct = Number(opts.taxPct) || 0, tax = Math.max(0, st.profit) * taxPct / 100;
    if (taxPct > 0) h += line('הפרשה למס הכנסה ' + taxPct + '%', tax);
    h += line('<b>נשאר בכיס</b>', st.profit - tax, ';border-bottom:none;font-size:1rem' + pos(st.profit - tax));
    if (st.shared.length) {
      h += head('כלים משותפים · מוצגים בנפרד, לא יורדים מהרווח של ishur');
      st.shared.forEach(function (s) { h += line('&nbsp;&nbsp;' + esc(s.name), s.ils, ';color:var(--ink2)'); });
      h += line('סה"כ כלים משותפים (לא נוכה)', st.shared_total, ';border-bottom:none;color:var(--ink2)');
    }
    var notes = [];
    notes.push(st.fx.fallback ? '<b style="color:#A8402F">שער הדולר של בנק ישראל לא נקרא: שורות בדולר חושבו בשער חלופי.</b>'
      : 'דולר לפי השער היציג של בנק ישראל ביום החיוב' + (st.fx.min != null ? ' (' + (st.fx.min === st.fx.max ? st.fx.min : st.fx.min + ' עד ' + st.fx.max) + ')' : '') + '.');
    notes.push('להפריש בצד: מע"מ ' + f(st.vat) + ' ₪' + (taxPct > 0 ? ' + מס הכנסה ' + f(tax) + ' ₪ = <b>' + f(st.vat + tax) + ' ₪</b>' : '') + '.');
    var dup = st.ignored.filter(function (g) { return g.why === 'receipt-exists'; });
    if (dup.length) notes.push('לא נספרו (' + IGN_HE['receipt-exists'] + '): ' + dup.map(function (g) { return esc(g.name) + (g.ils ? ' ₪' + f(g.ils) : '') + (st.months.length > 1 ? ' ' + label(g.month) : ''); }).join(' · ') + '.');
    var hdup = st.ignored.filter(function (g) { return g.why === 'hostess-in-assignments'; });   /* 22/12 a typed hostess cost that the assignments already count */
    if (hdup.length) notes.push('לא נספרו פעמיים (שכר דיילת שכבר נספר מהשיבוצים של אותו אירוע): ' + hdup.map(function (g) { return esc(g.name) + (g.ils ? ' ₪' + f(g.ils) : '') + (st.months.length > 1 ? ' ' + label(g.month) : ''); }).join(' · ') + '.');
    var failed = st.ignored.filter(function (g) { return g.why === 'failed-charge'; });
    if (failed.length) notes.push('חיובים שנכשלו ולא נספרו: ' + failed.map(function (g) { return esc(g.name); }).join(' · ') + '.');
    if (st.open.length) notes.push('<b>חודשים פתוחים:</b> ' + st.open.map(function (o) { return label(o.month) + ' (' + o.why.map(function (w) { return WHY_HE[w] || esc(w); }).join(', ') + ')'; }).join(' · ') + '.');
    if (st.alerts.length) notes.push('<b style="color:#A8402F">התראה:</b> ' + st.alerts.map(function (a) { return label(a.month) + ' פער של ' + f(a.gap_ils) + ' ₪ מול Morning'; }).join(' · ') + '.');
    if (st.ads_failed.length) notes.push('<b style="color:#A8402F">הוצאת הפרסום לא נקראה ממטא</b> ב-' + st.ads_failed.map(label).join(', ') + ': נלקח הסכום שהוזן ידנית, אם הוזן.');
    return h + '<p style="font-size:.68rem;color:var(--ink3);margin:.5rem 0 0;line-height:1.6">' + notes.join('<br>') + '</p>';
  }

  /* a free range of days (the range tiles, the averages table), from the same months. A month that is wholly inside the range
     counts exactly as the worker returned it, so a whole month or "all time" equals the bottom line. A month that is only partly
     inside is split: income, VAT and fees by the share of that month's income that fell in the range (revByDay: {day: ₪}), the
     other costs by the share of its days. `partial` says that a split was made. Days before the report starts are not counted. */
  function range(profit, from, to, today, revByDay) {
    var ms = monthsOf(profit); if (!ms.length || !from || !to) return null;
    var T = function (d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); }, D = function (t) { return new Date(t).toISOString().slice(0, 10); };
    var o = { from: from, to: to, revenue: 0, vat: 0, net: 0, fees: 0, costs: 0, total: 0, profit: 0, shared_total: 0, partial: false, months: [], open: [], before: !!(profit.from && from < profit.from) };
    ms.forEach(function (m) {
      var s = m.month + '-01', e = D(Date.UTC(+m.month.slice(0, 4), +m.month.slice(5, 7), 0)), end = today && today < e ? today : e;
      if (end < s) return;
      var a = from > s ? from : s, b = to < end ? to : end; if (a > b) return;
      var span = Math.round((T(end) - T(s)) / 864e5) + 1, part = Math.round((T(b) - T(a)) / 864e5) + 1, fd = part / span, fr = fd;
      if (fd < 1 && revByDay) { var tot = 0, got = 0; for (var t = T(s); t <= T(end); t += 864e5) { var d = D(t), v = Number(revByDay[d]) || 0; tot += v; if (d >= a && d <= b) got += v; } if (tot > 0) fr = got / tot; }
      if (fd < 1) o.partial = true;
      o.revenue += m.revenue * fr; o.vat += m.vat * fr; o.net += m.net * fr; o.fees += m.fees * fr;
      o.costs += (m.costs.total - m.fees) * fd; o.shared_total += (m.shared_total || 0) * fd;
      o.months.push(m.month); if (m.open) o.open.push(m.month);
    });
    if (!o.months.length) return o.before ? o : null;
    o.total = o.fees + o.costs; o.profit = o.net - o.total;
    ['revenue', 'vat', 'net', 'fees', 'costs', 'total', 'profit', 'shared_total'].forEach(function (k) { o[k] = r2(o[k]); });
    o.margin_pct = o.net > 0 ? Math.round(1000 * o.profit / o.net) / 10 : null;
    return o;
  }

  /* the table under the block: the same periods, one row each */
  function rowsHtml(profit) {
    var f = function (n) { return Math.round(n).toLocaleString('he-IL'); };
    var col = function (v) { return 'style="font-weight:600;color:' + (v >= 0 ? '#0F4C35' : '#A8402F') + '"'; };
    return periods(profit).map(function (p) {
      var st = build(profit, p.key); if (!st) return '';
      return '<tr' + (p.key === 'all' ? ' style="font-weight:600"' : '') + '><td>' + esc(p.key === 'all' ? 'כל הזמן' : p.label) + (st.open.length && p.key !== 'all' ? ' <small style="color:var(--ink3)">פתוח</small>' : '') + '</td><td>' + f(st.revenue) + '</td><td>' + f(st.fees) + '</td><td>' + f(st.costs.wa + st.costs.calls) + '</td><td>' + f(st.costs.ads) +
        '</td><td>' + f(st.costs.fixed + st.costs.manual + st.costs.hostess + (st.costs.event || 0)) + '</td><td>' + f(st.total) + '</td><td>' + f(st.vat) + '</td><td ' + col(st.profit) + '>' + f(st.profit) + '</td><td>' + f(st.shared_total) + '</td></tr>';
    }).join('');
  }

  var api = { periods: periods, build: build, html: html, rowsHtml: rowsHtml, range: range, LINE_HE: LINE_HE, WHY_HE: WHY_HE };
  root.IshurStatement = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
