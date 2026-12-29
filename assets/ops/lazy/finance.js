/* כספים (#/finance, g f) · GET /api/ops/finance?range — revenue by kind, P&L + margin per month,
   costs (vendors, fixed monthly editor, ad spend, manual vendor entries), per-event economics,
   invoices (resend behind a typed confirm), cash view, MoM growth + cumulative totals.
   Lazy module (outside the counted budget). Numbers marked "≈" are estimates (see data.estimates). */
import { esc, fmtN, fmtDate, Skeleton, Button, Drawer, confirmTyped, toast, busy, thSort, savedSort } from '../ui.js';
import { ensureCss, stackedBars, lineChart, tableView, ils, pct, signed, rangeSeg, hBars } from './charts.js';

export const KIND_HE = { package: 'חבילות', addon: 'תוספות', hostess: 'דיילות', design: 'עיצוב' };
const VENDOR_HE = { cloudflare: 'Cloudflare', monday: 'Monday', make: 'Make', anthropic: 'Anthropic', telnyx: 'Telnyx', retell: 'Retell', other: 'אחר' };
const LS = 'ops:fin';
const monthHe = (m) => { const [y, mo] = String(m).split('-'); return mo + '/' + String(y).slice(2); };
const tile = (label, value, sub = '') => `<div class="tile"><span class="sub">${esc(label)}</span><b class="num" style="font-size:22px">${value}</b>${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;

export function tiles(d) {
  const last = d.pnl[d.pnl.length - 1] || {}, gl = d.growth.length, g = d.growth[gl - 1] || {}, gc = (gl > 1 && d.range && g.month === String(d.range.to).slice(0, 7) ? d.growth[gl - 2] : g) || {};
  return `<div class="mny-grid">${tile('הכנסות בטווח', esc(ils(d.revenue.total)), fmtN(d.revenue.payments) + ' תשלומים')}
${tile('רווח נקי החודש (עד היום)', signed(last.net), 'מרווח ' + esc(pct(last.margin_pct)))}
${tile('צמיחה מול חודש קודם', esc(gc.mom_pct == null ? '—' : (gc.mom_pct > 0 ? '+' : '') + fmtN(gc.mom_pct) + '%'), 'חודש מלא אחרון ' + esc(monthHe(gc.month || '')))}
${tile('מצטבר', esc(ils(g.cum_revenue)), 'רווח מצטבר ' + signed(g.cum_net))}
${tile('חובות פתוחים', esc(ils((d.cash.hostess_owed || 0) + (d.cash.meta_ads_owed || 0))), 'דיילות ' + esc(ils(d.cash.hostess_owed)) + ' · מטא ' + esc(ils(d.cash.meta_ads_owed)))}</div>`;
}
export function revenueCard(d, st) {
  const s = d.revenue.series, keys = d.revenue.kinds;
  return `<section class="card"><div class="mny-h"><h2 class="h2">הכנסות ₪ לפי ${d.range.group === 'day' ? 'יום' : d.range.group === 'week' ? 'שבוע' : 'חודש'}</h2><span class="sp"></span>${rangeSeg(st.range)}</div>
${stackedBars(s, keys, { labels: KIND_HE, title: 'הכנסות לפי סוג', xLabel: (b) => (d.range.group === 'month' ? monthHe(b) : fmtDate(b + 'T12:00:00Z')) })}
<p class="sub">${keys.map((k) => esc(KIND_HE[k]) + ' ' + esc(ils(d.revenue.by_kind[k]))).join(' · ')}${d.revenue.entries.some((e) => e.lines.some((l) => l.estimated)) ? ' · <span class="est">≈ פיצול חבילה+דיילות/עיצוב לפי מחירון</span>' : ''}</p>
${tableView([{ he: 'תקופה', k: 'bucket' }, ...keys.map((k) => ({ he: KIND_HE[k], num: true, f: (r) => esc(ils(r[k])) })), { he: 'סה״כ', num: true, f: (r) => esc(ils(r.total)) }, { he: 'תשלומים', k: 'payments', num: true }], s)}</section>`;
}
/* 22/12: the months, the growth and the events of the ONE profit calculation (worker/profit.js) replace the older arithmetic */
export function withProfit(d) {
  const p = d && d.profit; if (!p || !Array.isArray(p.pnl)) return { ...d, pnl: [], growth: [], events: [], profit_missing: true };   /* the older numbers are never drawn in its place */
  const from = String((d.range && d.range.from) || '').slice(0, 7);
  return { ...d, pnl: p.pnl.filter((x) => !from || x.month >= from).map((x) => ({ manual_items: {}, ...((d.pnl || []).find((o) => o.month === x.month) || {}), ...x })), growth: p.growth || d.growth, events: p.events || d.events, one_calc: true };
}
export function pnlCard(d) {
  const rows = d.pnl;
  if (d.one_calc) return pnlCardOne(d, rows);
  if (d.profit_missing) return `<section class="card"><div class="mny-h"><h2 class="h2">רווח ishur ₪ לפי חודש</h2></div><p class="sub">הרווח לא חושב כרגע${d.profit_error ? ' (' + esc(d.profit_error) + ')' : ''}. המספרים לא מוצגים עד שהחישוב חוזר.</p></section>`;
  const chart = lineChart([{ key: 'rev', label: 'הכנסות', points: rows.map((p) => ({ x: p.month, y: p.revenue })) }, { key: 'cost', label: 'הוצאות', points: rows.map((p) => ({ x: p.month, y: p.costs.total })) }, { key: 'net', label: 'רווח נקי', points: rows.map((p) => ({ x: p.month, y: p.net })) }], { xLabel: monthHe, title: 'רווח והפסד לפי חודש' });
  const tr = (p) => `<tr><td>${esc(monthHe(p.month))}</td><td class="num">${esc(ils(p.revenue))}</td><td class="num">${esc(ils(p.costs.wa))}${p.wa_estimated ? '<span class="est"> ≈</span>' : ''}</td><td class="num">${esc(ils(p.costs.calls))}<span class="est"> ≈</span></td><td class="num">${esc(ils(p.costs.hostess))}</td><td class="num">${esc(ils(p.costs.ads))}</td><td class="num">${esc(ils(p.costs.fixed))}</td><td class="num">${esc(ils(p.costs.manual))}</td><td class="num">${signed(p.gross)}</td><td class="num"><b>${signed(p.net)}</b></td><td class="num">${esc(pct(p.margin_pct))}</td></tr>`;
  return `<section class="card"><div class="mny-h"><h2 class="h2">רווח והפסד ₪ · מרווח לפי חודש</h2></div>${chart}
<div class="mny-scroll"><table class="tbl"><thead><tr><th>חודש</th><th>הכנסות</th><th>וואטסאפ</th><th>שיחות</th><th>דיילות</th><th>פרסום</th><th>קבועות</th><th>ספקים</th><th>גולמי</th><th>נקי</th><th>מרווח</th></tr></thead><tbody>${rows.map(tr).join('')}</tbody></table></div>
<p class="sub">גולמי = הכנסות − וואטסאפ − שיחות − דיילות. נקי = גולמי − פרסום − הוצאות קבועות − ספקים ידניים. ≈ = הערכה. דולר לשקל: ${esc((d.fx && d.fx.fallback ? 'שער חלופי ' + d.usd_ils + ' ₪ לדולר: שער בנק ישראל לא נקרא' : 'שער יציג של בנק ישראל ליום החיוב (היום ' + d.usd_ils + ')'))}.</p></section>`;
}
export function growthCard(d) {
  const g = d.growth;
  return `<section class="card"><div class="mny-h"><h2 class="h2">צמיחה חודשית ומצטבר</h2></div>${lineChart([{ key: 'cr', label: 'הכנסות מצטברות', points: g.map((x) => ({ x: x.month, y: x.cum_revenue })) }, { key: 'cn', label: 'רווח מצטבר', points: g.map((x) => ({ x: x.month, y: x.cum_net })) }], { xLabel: monthHe, title: 'מצטבר' })}
${tableView([{ he: 'חודש', f: (r) => esc(monthHe(r.month)) }, { he: 'הכנסות', num: true, f: (r) => esc(ils(r.revenue)) }, { he: 'שינוי', num: true, f: (r) => esc(r.mom_pct == null ? '—' : fmtN(r.mom_pct) + '%') }, { he: 'מצטבר', num: true, f: (r) => esc(ils(r.cum_revenue)) }, { he: 'רווח מצטבר', num: true, f: (r) => signed(r.cum_net) }], g)}</section>`;
}
/* recurring fixed costs: one row per subscription, counted every month from "מ-" until removed */
export function fixedCard(fx) {
  if (!fx) return `<h3 class="h3">הוצאות קבועות חודשיות</h3>${Skeleton.lines(4)}`;
  const amt = (x) => (x.unknown ? '<span class="badge warn">לא ידוע</span>' : `${x.approx ? '<span class="est">≈ </span>' : ''}${esc(ils(x.ils))}${x.usd ? ` <span class="sub">($${esc(fmtN(x.usd))})</span>` : ''}`);
  const on = fx.items.filter((x) => !x.to_month);
  return `<div class="sec-h" style="margin:0 0 8px"><h3 class="h3" style="margin:0">הוצאות קבועות חודשיות</h3><span class="sp"></span><b class="num">${esc(ils(fx.month_total))}</b><span class="sub">לחודש</span></div>
<p class="sub" style="margin:0 0 8px">כל שורה נספרת בכל חודש מהחודש שבו התחילה, עד שמסירים אותה.</p>
<div class="tbl-wrap"><table class="tbl" data-sort-id="fixed" data-sort-dom><thead><tr>${['שם', 'לחודש', 'מ-', ''].map((h, i) => (h ? thSort(h, i, savedSort('fixed'), i === 1 ? 'n' : '') : '<th></th>')).join('')}</tr></thead><tbody>${on.map((x) => `<tr data-row="${esc(x.id)}"><td data-sv="${esc(x.name)}">${esc(x.name)}</td><td class="n" data-sv="${x.unknown ? -1 : x.ils}">${amt(x)}</td><td class="num" data-sv="${esc(x.from_month)}">${esc(monthHe(x.from_month))}</td><td style="white-space:nowrap"><input class="in num" data-fx-v="${esc(x.id)}" inputmode="decimal" placeholder="₪" aria-label="סכום חדש ל${esc(x.name)}" style="width:84px;height:36px">${Button('עדכון', { size: 'sm', variant: 'ghost', act: 'fx-upd', attr: { 'data-id': x.id } })}${Button('הסרה', { size: 'sm', variant: 'ghost', act: 'fx-rm', attr: { 'data-id': x.id } })}</td></tr>`).join('')}</tbody></table></div>
<div class="bar" style="margin-top:10px"><input class="in" data-fx-new-name placeholder="שם (למשל Make)" aria-label="שם ההוצאה" style="flex:1;min-width:140px"><input class="in num" data-fx-new-ils inputmode="decimal" placeholder="₪ לחודש" aria-label="סכום לחודש" style="width:110px">${Button('הוספה', { act: 'fx-new', variant: 'tint' })}${Button('מספרי Telnyx', { act: 'fx-telnyx', variant: 'ghost', title: 'קריאת המספרים מ-Telnyx' })}</div>`;
}
export function costsCard(d, st) {
  const v = d.vendors || {}, m = st.month || (d.pnl[d.pnl.length - 1] || {}).month, p = d.pnl.find((x) => x.month === m) || { fixed_items: [], manual_items: {} };
  const wabas = (v.meta_wa && v.meta_wa.wabas) || [];
  const bars = [...wabas.filter((w) => !w.error).map((w) => ({ label: 'וואטסאפ · ' + w.name, v: (w.spend_mtd || 0) * d.usd_ils })), { label: 'שיחות (Retell+Telnyx)', v: v.calls_mtd_ils || 0 }, ...Object.entries(p.manual_items || {}).map(([k, x]) => ({ label: VENDOR_HE[k] || k, v: +x || 0 }))].sort((a, b) => b.v - a.v);
  const months = d.pnl.map((x) => x.month);
  return `<section class="card"><div class="mny-h"><h2 class="h2">עלויות וספקים</h2><span class="sp"></span><div class="seg" role="tablist" aria-label="חודש">${months.slice(-4).map((x) => `<button type="button" role="tab" data-act="fin-month" data-v="${esc(x)}" aria-selected="${x === m}">${esc(monthHe(x))}</button>`).join('')}</div></div>
<p class="sub">החודש הנוכחי (ספקים מה-API, ≈ ב-₪): ${wabas.map((w) => esc(w.name) + ' ' + (w.error ? 'שגיאה' : '$' + fmtN(w.spend_mtd) + ' · ' + fmtN(w.volume) + ' שיחות')).join(' · ') || 'אין נתוני וואטסאפ'}${v.telnyx ? ' · יתרת Telnyx $' + esc(fmtN(v.telnyx.balance_usd)) : ''}</p>
${hBars(bars)}
<div class="grid g-2" style="margin-top:12px"><div data-fx-host>${fixedCard(st.fixed)}</div>
<div><h3 class="h3">פרסום · ${esc(monthHe(m))}</h3><div style="display:flex;gap:6px"><input class="in num" data-ad value="${esc(d.adspend[m] ?? '')}" inputmode="decimal" placeholder="₪" aria-label="הוצאת פרסום לחודש" style="width:110px">${Button('שמירה', { size: 'sm', act: 'ad-save' })}</div><p class="sub">מתעדכן אוטומטית מסקירת המודעות; אפשר לתקן ידנית.</p>
<h3 class="h3" style="margin-top:10px">ספק ידני · ${esc(monthHe(m))}</h3><div class="seg" role="tablist" aria-label="ספק">${(v.manual_vendors || []).map((k) => `<button type="button" role="tab" data-act="mv-pick" data-v="${esc(k)}" aria-selected="${st.vendor === k}">${esc(VENDOR_HE[k] || k)}</button>`).join('')}</div>
<div style="display:flex;gap:6px;margin-top:6px"><input class="in num" data-mv value="${esc((p.manual_items || {})[st.vendor] ?? '')}" inputmode="decimal" placeholder="₪" aria-label="סכום לספק" style="width:110px">${Button('שמירה', { size: 'sm', act: 'mv-save' })}</div></div></div></section>`;
}
export function eventsCard(d) {
  const ev = d.events;
  return `<section class="card"><div class="mny-h"><h2 class="h2">כלכלה לפי אירוע</h2><span class="sub">${fmtN(ev.length)} אירועים ששולמו</span></div><div class="mny-scroll"><table class="tbl"><thead><tr><th>אירוע</th><th>תאריך</th><th>הכנסה</th><th>הודעות ≈</th><th>שיחות</th><th>דיילות</th><th>מרווח</th><th>%</th></tr></thead><tbody>
${ev.map((e) => `<tr data-row><td>${esc(e.name)} <span class="muted mono">${esc(e.tok8)}</span>${e.alcohol_income != null ? ` <span class="badge" title="חלק מההכנסה ומעלות הדיילות של האירוע">אלכוהול ${esc(ils(e.alcohol_income))} · דיילת ${esc(ils(e.alcohol_pay || 0))}</span>` : ''}</td><td class="num">${esc(e.date ? fmtDate(e.date + 'T12:00:00Z') : '—')}</td><td class="num">${esc(ils(e.revenue))}</td><td class="num">${esc(ils(e.msgs_cost))}</td><td class="num">${esc(ils(e.calls_cost))}</td><td class="num">${esc(ils(e.hostess_pay))}</td><td class="num"><b>${signed(e.margin)}</b></td><td class="num">${esc(pct(e.margin_pct))}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">אין אירועים ששולמו</td></tr>'}</tbody></table></div></section>`;
}
export function invoicesCard(d) {
  const inv = d.invoices, pend = inv.filter((i) => i.status === 'pending').length;
  return `<section class="card"><div class="mny-h"><h2 class="h2">חשבוניות</h2><span class="badge ${pend ? 'warn' : 'good'}">${pend ? fmtN(pend) + ' ממתינות' : 'הכל הופק'}</span></div><div class="mny-scroll"><table class="tbl"><thead><tr><th>לקוח</th><th>שולם</th><th>סכום</th><th>מצב</th><th>מס׳</th><th></th></tr></thead><tbody>
${inv.map((i) => `<tr><td>${esc(i.name)}</td><td class="num">${esc(i.paid_day ? fmtDate(i.paid_day + 'T12:00:00Z') : '—')}</td><td class="num">${esc(ils(i.sum))}</td><td>${i.status === 'issued' ? '<span class="badge good">הופקה</span>' : '<span class="badge warn">ממתינה</span>'}</td><td class="num">${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.number || 'קישור')}</a>` : esc(i.number || '—')}</td><td>${i.url ? Button('שליחה חוזרת', { size: 'sm', variant: 'ghost', act: 'inv-resend', attr: { 'data-tok': i.token } }) : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">אין</td></tr>'}</tbody></table></div></section>`;
}
export function view(d, st) {
  d = withProfit(d);
  return tiles(d) + revenueCard(d, st) + pnlCard(d) + `<div class="grid g-2">${growthCard(d)}${costsCard(d, st)}</div>` + eventsCard(d) + invoicesCard(d)
    + `<p class="sub">הערכות: ${d.estimates.map(esc).join(' · ')}${d.audit_truncated ? ' · יומן התשלומים נחתך, ייתכן חסר' : ''}${d.cached ? ' · מהמטמון' : ''}</p>`;
}

function pnlCardOne(d, rows) {
  const chart = lineChart([{ key: 'rev', label: 'הכנסות', points: rows.map((p) => ({ x: p.month, y: p.revenue })) }, { key: 'cost', label: 'הוצאות', points: rows.map((p) => ({ x: p.month, y: p.costs.total })) }, { key: 'net', label: 'רווח ishur', points: rows.map((p) => ({ x: p.month, y: p.net })) }], { xLabel: monthHe, title: 'רווח והפסד לפי חודש' });
  const est = '<span class="est"> ≈</span>';
  const tr = (p) => `<tr><td>${esc(monthHe(p.month))}${p.open ? ' <span class="est">פתוח</span>' : ''}</td><td class="num">${esc(ils(p.revenue))}</td><td class="num">${esc(ils(p.vat))}</td><td class="num">${esc(ils(p.revenue_ex_vat))}</td><td class="num">${esc(ils(p.costs.fees))}${p.fees_estimated ? est : ''}</td><td class="num">${esc(ils(p.costs.wa))}${p.wa_estimated ? est : ''}</td><td class="num">${esc(ils(p.costs.calls))}${p.calls_estimated ? est : ''}</td><td class="num">${esc(ils(r2c(p.costs.hostess + (p.costs.event || 0))))}</td><td class="num">${esc(ils(p.costs.ads))}</td><td class="num">${esc(ils(r2c(p.costs.fixed + p.costs.manual)))}</td><td class="num"><b>${signed(p.net)}</b></td><td class="num">${esc(pct(p.margin_pct))}</td><td class="num">${esc(ils(p.shared_total || 0))}</td></tr>`;
  const sh = rows.filter((p) => (p.shared || []).length).map((p) => `${esc(monthHe(p.month))}: ${p.shared.map((x) => esc(x.name) + ' ' + esc(ils(x.ils))).join(', ')}`).join(' · ');
  return `<section class="card"><div class="mny-h"><h2 class="h2">רווח ishur ₪ לפי חודש</h2></div>${chart}
<div class="mny-scroll"><table class="tbl"><thead><tr><th>חודש</th><th>הכנסות</th><th>מע״מ</th><th>בלי מע״מ</th><th>עמלות Grow</th><th>וואטסאפ</th><th>שיחות</th><th>דיילות ועלויות אירוע</th><th>פרסום</th><th>כלים</th><th>רווח ishur</th><th>מרווח</th><th>כלים משותפים</th></tr></thead><tbody>${rows.map(tr).join('')}</tbody></table></div>
<p class="sub">רווח = הכנסות בלי מע״מ − עמלות − וואטסאפ − שיחות − דיילות − פרסום − כלים של ishur. כלים משותפים מוצגים ולא יורדים מהרווח${sh ? ' (' + sh + ')' : ''}. ≈ = אין חשבון אמיתי מאחורי המספר. פתוח = החודש עוד לא נסגר מול Grow ומול Morning. דולר לפי שער בנק ישראל של יום החיוב.</p></section>`;
}
const r2c = (n) => Math.round((Number(n) || 0) * 100) / 100;

export default {
  skeleton: () => Skeleton.tiles(5) + Skeleton.card(6) + Skeleton.table(8),
  async mount(el, ctx) {
    ensureCss();
    let saved = {}; try { saved = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { /* private */ }
    const st = { range: saved.range || '90d', month: '', vendor: 'cloudflare', fixed: null };
    const fxPost = async (b) => { st.fixed = await ctx.api.post('/fixedcost', b); const h = el.querySelector('[data-fx-host]'); if (h) h.innerHTML = fixedCard(st.fixed); };
    let data = null;
    const paint = () => { if (data) el.innerHTML = view(data, st); };
    ctx.api.post('/fixedcost', { action: 'list' }).then((r) => { st.fixed = r; const h = el.querySelector('[data-fx-host]'); if (h) h.innerHTML = fixedCard(r); }).catch(() => { st.fixed = { items: [], month_total: 0 }; });
    const load = async (fresh) => {
      const c = ctx.api.cached('finance', { range: st.range }); if (c && !data) { data = c.data; paint(); }
      try { data = await ctx.api.get('finance', fresh ? { range: st.range, fresh: '1' } : { range: st.range }); paint(); } catch (e) { if (!data) el.innerHTML = ctx.errorBox(e); }
    };
    ctx.on(el, 'click', async (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act, m = st.month || (data.pnl[data.pnl.length - 1] || {}).month;
      if (act === 'mny-range') { st.range = b.dataset.v; try { localStorage.setItem(LS, JSON.stringify({ range: st.range })); } catch (x) {} data = null; el.innerHTML = Skeleton.tiles(5) + Skeleton.card(6); load(); }
      else if (act === 'fin-month') { st.month = b.dataset.v; paint(); }
      else if (act === 'mv-pick') { st.vendor = b.dataset.v; paint(); }
      else if (act === 'fx-new') { const n = el.querySelector('[data-fx-new-name]').value.trim(), v = el.querySelector('[data-fx-new-ils]').value; if (!n) return; await busy(b, () => fxPost({ action: 'add', item: { name: n, ils: v === '' ? undefined : Number(v), unknown: v === '' } })); toast('נוספה הוצאה קבועה · נרשם ביומן השינויים'); load(true); }
      else if (act === 'fx-upd') { const v = el.querySelector(`[data-fx-v="${CSS.escape(b.dataset.id)}"]`).value; if (v === '' || !Number.isFinite(Number(v))) return; await busy(b, () => fxPost({ action: 'update', item: { id: b.dataset.id, ils: Number(v), unknown: false } })); toast('עודכן'); load(true); }
      else if (act === 'fx-rm') { await busy(b, () => fxPost({ action: 'remove', id: b.dataset.id })); toast('הוסר מהחודש הבא והלאה'); load(true); }
      else if (act === 'fx-telnyx') { await busy(b, () => fxPost({ action: 'telnyx' })); toast('מספרי Telnyx עודכנו'); load(true);
      } else if (act === 'ad-save') { const v = Number(el.querySelector('[data-ad]').value); if (!Number.isFinite(v)) return; await busy(b, async () => { await ctx.api.post('/adspend', { month: m, ils: v }); toast('נשמר', 'good'); await load(true); }); }
      else if (act === 'mv-save') { const v = Number(el.querySelector('[data-mv]').value); if (!Number.isFinite(v)) return; await busy(b, async () => { await ctx.api.post('finance', { set_manual: { month: m, vendor: st.vendor, ils: v }, range: st.range }); toast('נשמר', 'good'); await load(true); }); }
      else if (act === 'inv-resend') {
        const pre = await ctx.api.post('invoice-resend', { token: b.dataset.tok }).catch((x) => { toast('השרת סירב: ' + x.message, 'crit'); return null; }); if (!pre) return;
        const p = pre.preview || {};
        const ok = await confirmTyped({ title: 'שליחה חוזרת של חשבונית', body: `<p>${esc(p.name)} · <span dir="ltr">${esc(p.phone)}</span></p><p>תבנית <b class="mono">${esc(p.template || 'אין תבנית מאושרת')}</b> עם הקישור <a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.number || 'חשבונית')}</a>. נשלח רק בשעות 09:00–21:00.</p>`, word: p.confirm_required, action: 'שלח' });
        if (!ok) return;
        await busy(b, async () => { const r = await ctx.api.post('invoice-resend', { token: b.dataset.tok, confirm: p.confirm_required }, { soft: true }); toast(r.ok ? 'נשלחה' : 'לא נשלחה: ' + (r.he || r.error || ''), r.ok ? 'good' : 'crit'); });
      }
    });
    await load();
    ctx.poll(() => load(), 5 * 60e3);
  },
};
