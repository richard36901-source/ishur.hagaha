/* ============================================================================
   ishur.io · ledger.js · the "תנועות" tab: every ₪ in and out, one row each (28/11/2026)
   ----------------------------------------------------------------------------
   Richard 28/11: "אני רוצה שיהיה אקסל מלא של הכנסה הוצאה כל אחד בשורה ברגע שזה קורה
   (באותו האקסל הראשי) ויהיה למעלה סך הכל".

   A new tab in the main sheet. Rows 1-4 are frozen: the totals (live formulas over
   the rows below, with an optional date range), a note, the header. Data from row 5:
     תאריך · שעה · סוג · קטגוריה · תיאור · סכום ₪ · מע"מ בתוכו · אמצעי/מקור · מזהה ייחודי · הערה
   A payment is a positive amount, an expense a negative one.

   The rows are built from the SAME answer the money page reads (/api/cost-log + Meta's
   daily spend), so the tab's totals are the page's totals for the same dates. Two
   differences, both on purpose:
     · the demo event's income is left out (client name starting "דמו", token 09806420…);
     · WhatsApp / calls / ad spend are written per CLOSED day, so today's metered costs
       arrive tomorrow morning.

   One id rule everywhere (live, the daily sweep, the backfill):
     pay:<Grow ref | sheet:tok8>   a payment            fee:<same>   Grow's fee on it
     wa:<day> calls:<day> ads:<day> a metered cost of one closed day
     vexp:<receipt>                 a vendor receipt (Make, Anthropic, a Retell/Telnyx top-up)
     fixed:<month>:<name>           a recurring cost with no receipt (a SIM), or its estimate
     evx:<tok8>:<id>                a per-event cost typed on the money page
   The tab is append-only. A row is never edited: an amount that changed gets a
   correction row "<id>~2" with the difference, an estimate that was replaced by its
   real receipt gets a reversal row. A payment row is never reversed automatically.

   Idempotency: before writing, the flush reads the id column of the tab itself. The
   sheet is the index, so a re-run, a replayed IPN, or a write whose answer was lost
   can never add a row twice.

   Safety:
     · Off unless KV cfg:ledger_tab is {"value":"on"} (or the plain text on).
     · The IPN only writes one KV key (ledgerq:*). It never talks to Google and never throws.
     · A failed read or write leaves the queue as it is (30 days); the next tick retries.
       After 3 failed ticks in a row, and then every 6 hours, Slack hears about it.
     · A sweep over a partial read (income cut short, Meta not answering or answering
       nothing, an empty cost log) writes nothing, and is not tried again for an hour.
     · A sweep that wants more than MAX_SWEEP_CHANGES corrections + reversals writes
       nothing and tells Slack: that is what one short read would look like.
     · The payment log is read 45 days back (ops-money buildIncomeDays); older payments are
       rebuilt from the sheet row and can lose their Grow reference. So the sweep leaves
       payment and fee rows older than PAY_SWEEP_DAYS alone, and a sheet-only payment is
       not added when the tab already holds a payment of the same day and sum.
   §1 pure (test/ledger.test.mjs) · §2 I/O
   ========================================================================== */
import { vatOf, classifyPay, feeOf, loadFeeCfg, methodKey, USD_ILS } from './ops-money.js';
import { loadVexp, loadShare, isCallVendor, rowIls, chargeLabel } from './vendorexp.js';
import { NO_FX } from './fx.js';
import { sheetHookFetch } from './sheetsdirect.js';
import { bookId } from './evlog.js';

export const LEDGER_TAB = 'תנועות';
export const LEDGER_HEADER = ['תאריך', 'שעה', 'סוג', 'קטגוריה', 'תיאור', 'סכום ₪', 'מע"מ בתוכו', 'אמצעי/מקור', 'מזהה ייחודי', 'הערה'];
export const FIRST_ROW = 5;                     /* rows 1-4 are the frozen top */
export const DEMO_TOK8 = ['09806420'];
export const REVERSIBLE = ['wa', 'calls', 'ads', 'fixed', 'vexp', 'evx'];   /* never pay / fee */
export const MAX_SWEEP_CHANGES = 35;            /* a month of calls:<day> rows giving way to its first top-up is 31 */
export const PAY_SWEEP_DAYS = 40;               /* inside the 45 days the payment log is read */
const IN = 'הכנסה', OUT = 'הוצאה';
const KIND_HE = { package: 'חבילה', addon: 'תוספת', hostess: 'דיילות', design: 'עיצוב' };
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const jp = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const ilDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts));
const ilHm = (ts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ts));
const shift = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/* ══ §1 pure ═══════════════════════════════════════════════════════════════ */

/* the demo events of a cost-log answer: token 09806420…, or a client / event name that STARTS with דמו
   ("שיר מדמוני" is a real client, the word has to open the name) */
export function demoTok8s(events = []) {
  const s = new Set(DEMO_TOK8);
  for (const e of events || []) if (/^\s*דמו/.test(String(e.client || '')) || /^\s*דמו/.test(String(e.name || ''))) s.add(String(e.token8 || e.tok8 || ''));
  return s;
}
export function isDemoDeal(deal, events = []) {
  const demo = demoTok8s(events);
  if (deal.tok8) return demo.has(String(deal.tok8));
  if (/^\s*דמו/.test(String(deal.name || ''))) return true;
  /* an answer from before this build carries no token on a deal: the demo event's own row (same title, same sum, not through Grow) */
  return (events || []).some((e) => demo.has(String(e.token8 || '')) && deal.method === 'direct' && Number(e.sum_ils) === Number(deal.sum) && String(e.name || '') === String(deal.name || ''));
}

/* the one id rule for a payment. '' = the deal carries nothing stable (an answer from before this build) */
export function payKey(d) {
  if (d.source === 'grow' && d.ref) return String(d.ref);
  if (d.grow_ref) return String(d.grow_ref);
  if (d.tok8) return 'sheet:' + d.tok8;
  if (d.ref && d.source !== 'sheet') return String(d.ref);
  return '';
}
const kindOfDesc = (desc) => (/תוספת|שדרוג|הרחב|שליחה נוספת/.test(desc) ? 'addon' : /\d{2,4}\s*(?:מוזמנים|רשומות)/.test(desc) ? 'package' : /דייל/.test(desc) ? 'hostess' : /עיצוב|design/i.test(desc) ? 'design' : 'package');
const METHOD_HE = { card: 'Grow · אשראי', bit: 'Grow · ביט', direct: 'ישיר (לא דרך Grow)' };

/* one payment → its income row and, when Grow took a fee, the fee row */
export function dealRows(day, d, weakN = 0) {
  const key = payKey(d), id = key || `~${day}:${r2(d.sum)}:${weakN}`;
  const kind = d.kind || kindOfDesc(String(d.desc || ''));
  const who = [d.name, d.desc].map((x) => String(x || '').trim()).filter(Boolean).join(' · ') || 'תשלום';
  const ref = key && !/^sheet:/.test(key) ? ' · ' + key : '';
  const rows = [{ day, time: d.at ? ilHm(d.at) : '', type: IN, cat: KIND_HE[kind] || 'חבילה', desc: who, amount: r2(d.sum), vat: vatOf(d.sum),
    src: (METHOD_HE[d.method] || 'Grow') + ref, id: 'pay:' + id, note: d.split ? 'כולל ' + d.split : '', weak: !key || undefined }];
  if (Number(d.fee) > 0) rows.push({ day, time: d.at ? ilHm(d.at) : '', type: OUT, cat: 'סליקה', desc: 'עמלת Grow · ' + (String(d.name || '').trim() || 'תשלום ₪' + r2(d.sum)), amount: -r2(d.fee), vat: 0,
    src: 'Grow' + ref, id: 'fee:' + id, note: d.fee_actual ? '' : 'לפי התעריף', weak: !key || undefined });
  return rows;
}

/* The money page's two answers → ledger rows.
     cost     = the /api/cost-log answer {days, income, fixed, extras, events}
     adByDay  = {day: ₪}  Meta's daily spend
     topups   = [{ref, day, vendor, ils, label}] the call vendors' receipts; null = not known (the calls stay per day)
   22/12: each day row of the cost log carries usd_ils, the Bank of Israel rate of that day; its USD cents are priced by it.
   usdIls is used only for a row that has none (the labelled fallback of fx.js).
   A metered row of `today` is marked open: the day has not closed yet. */
export function buildLedgerRows(cost, adByDay = {}, { from = '0000-00-00', to = '9999-99-99', today = to, usdIls = USD_ILS, topups = null, includeDemo = false } = {}) {
  cost = cost || {};
  const rows = [], excluded = [], inR = (d) => d >= from && d <= to;
  for (const day of Object.keys(cost.income || {}).sort()) {
    if (!inR(day)) continue;
    const weak = {};
    for (const d of (cost.income[day].deals || [])) {
      if (!includeDemo && isDemoDeal(d, cost.events)) { excluded.push({ day, name: d.name || '', sum: r2(d.sum), vat: vatOf(d.sum), fee: r2(d.fee), why: 'demo' }); continue; }
      const k = r2(d.sum) + '|' + (d.name || ''); weak[k] = (weak[k] || 0) + 1;
      rows.push(...dealRows(day, d, weak[k]));
    }
    /* 16/12 refunds: a row of its own on the day the money went back, a NEGATIVE income (the totals sum by the סוג column,
       so income and the VAT inside it both drop). Its id is the credit invoice: stable, written once. */
    for (const x of (cost.income[day].refund_deals || [])) {
      if (!includeDemo && x.tok8 && demoTok8s(cost.events).has(String(x.tok8))) continue;
      rows.push({ day, time: x.at ? ilHm(x.at) : '', type: IN, cat: 'זיכוי', desc: ['זיכוי', x.name, x.reason].map((v) => String(v || '').trim()).filter(Boolean).join(' · '), amount: -r2(x.sum), vat: -vatOf(x.sum),
        src: 'חשבונית זיכוי' + (x.credit_invoice ? ' ' + x.credit_invoice : ''), id: `refund:${x.tok8 || ''}:${x.credit_invoice || day}`, note: x.original_invoice ? 'מול חשבונית ' + x.original_invoice : '' });
    }
  }
  const topMonths = new Set((topups || []).map((t) => String(t.day).slice(0, 7)));
  const rateOf = (r) => (Number(r.usd_ils) > 0 ? Number(r.usd_ils) : usdIls);
  for (const r of cost.days || []) {
    const day = r.date; if (!inR(day)) continue;
    const open = day >= today || undefined;
    const wa = r2((Number(r.wa_cost_usd_cents) || 0) / 100 * rateOf(r));
    if (wa > 0) rows.push({ day, time: '', type: OUT, cat: 'וואטסאפ', desc: `הודעות וואטסאפ · ${Number(r.wa_tmpl) || 0} תבניות מתוך ${Number(r.wa_out) || 0} הודעות`, amount: -wa, vat: 0, src: 'API · Meta WhatsApp', id: 'wa:' + day, note: r.wa_cost_ils == null ? 'הערכה לפי מספר התבניות' : '', open });
    const calls = r2((Number(r.shir_cost_usd_cents) || 0) / 100 * rateOf(r));
    if (calls > 0 && !topMonths.has(day.slice(0, 7))) rows.push({ day, time: '', type: OUT, cat: 'שיחות', desc: r.shir_usage_usd_cents != null ? 'שיחות · טעינת יתרה' : (Number(r.sms_cost_usd_cents) > 0 ? 'שיחות + SMS לאורחים · שימוש יומי' : 'שיחות · שימוש יומי'),   /* 22/12: the day's SMS (smscost) sits in the same usage */ amount: -calls, vat: 0, src: 'API · Retell', id: 'calls:' + day, note: '', open: r.shir_usage_usd_cents != null ? undefined : open });
  }
  for (const t of topups || []) if (inR(t.day) && t.day <= today && Number(t.ils) > 0) rows.push({ day: t.day, time: '', type: OUT, cat: 'שיחות', desc: t.label || t.vendor, amount: -r2(t.ils), vat: 0, src: 'קבלה ' + t.ref, id: 'vexp:' + t.ref, note: '' });
  for (const [day, v] of Object.entries(adByDay || {})) {
    if (!inR(day) || !(r2(v) > 0)) continue;
    rows.push({ day, time: '', type: OUT, cat: 'פרסום', desc: 'פרסום במטא', amount: -r2(v), vat: 0, src: 'API · Meta Ads', id: 'ads:' + day, note: '', open: day >= today || undefined });
  }
  for (const [m, items] of Object.entries(cost.fixed || {})) {
    const seen = {};
    for (const x of items || []) {
      const day = m + '-' + String(x.day || 10).padStart(2, '0');
      if (!inR(day) || day > today || !(Number(x.ils) > 0)) continue;
      if (x.actual && x.ref) { rows.push({ day, time: '', type: OUT, cat: 'ספק', desc: x.name, amount: -r2(x.ils), vat: 0, src: 'קבלה ' + x.ref, id: 'vexp:' + x.ref, note: '' }); continue; }
      const slug = String(x.id || x.name || '').trim().replace(/\s+/g, '_').slice(0, 40); seen[slug] = (seen[slug] || 0) + 1;
      rows.push({ day, time: '', type: OUT, cat: 'קבועות', desc: x.name, amount: -r2(x.ils), vat: 0, src: 'עלות קבועה', id: `fixed:${m}:${slug}` + (seen[slug] > 1 ? '#' + seen[slug] : ''), note: x.approx ? 'הערכה עד שתגיע קבלה' : '' });
    }
  }
  for (const x of cost.extras || []) {
    if (!x.day || !inR(x.day) || !(Number(x.ils) > 0)) continue;
    rows.push({ day: x.day, time: '', type: OUT, cat: /דייל/.test(String(x.label || '')) ? 'דיילות' : 'אירוע', desc: (x.label || 'עלות אירוע') + (x.name ? ' · ' + x.name : ''), amount: -r2(x.ils), vat: 0, src: 'הוזן ידנית', id: `evx:${x.tok8 || ''}:${x.id || x.day}`, note: '' });
  }
  rows.sort((a, b) => a.day.localeCompare(b.day) || (a.type === b.type ? 0 : a.type === IN ? -1 : 1) || a.id.localeCompare(b.id));
  return { rows, excluded };
}

/* the four numbers of the top rows, computed the way the sheet's formulas compute them */
export function ledgerTotals(rows) {
  let income = 0, expenses = 0, vat = 0;
  for (const r of rows || []) { if (r.type === IN) income += r.amount; else expenses -= r.amount; vat += Number(r.vat) || 0; }   /* by the סוג column, not by sign: a reversed expense is a positive amount and still an expense */
  income = r2(income); expenses = r2(expenses); vat = r2(vat);
  const before = r2(income - expenses);
  return { income, expenses, vat, profit_before_vat: before, profit_after_vat: r2(before - vat), rows: (rows || []).length };
}

/* ── the sheet ── */
export const daySerial = (day) => Math.round((Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5);
export const serialDay = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(Number(n)) * 864e5).toISOString().slice(0, 10);
const str = (v) => ({ userEnteredValue: { stringValue: String(v ?? '') } });
const numCell = (v, pattern = '#,##0.00') => ({ userEnteredValue: { numberValue: Number(v) || 0 }, userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern } } });
const dateCell = (day) => ({ userEnteredValue: { numberValue: daySerial(day) }, userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'dd/mm/yyyy' } } });
/* text is always a stringValue (a client's name can never become a formula); the amounts are real numbers, or the totals read 0 */
export const rowCells = (r) => [dateCell(r.day), str(r.time), str(r.type), str(r.cat), str(r.desc), numCell(r.amount), numCell(r.vat), str(r.src), str(r.id), str(r.note)];
export function appendRequest(sheetId, rows) {
  return { appendCells: { sheetId, rows: rows.map((r) => ({ values: rowCells(r) })), fields: 'userEnteredValue,userEnteredFormat.numberFormat' } };
}
/* rows 1-4. G2 / H2 are an optional date range (empty = everything). Income and expenses are summed by the סוג column
   (a correction that lowers an expense is a positive amount and must not count as income). VAT is the SUM of the per-row column:
   the money page rounds the VAT of each payment, so SUM(income)×18/118 would be a few agorot off. */
export function topRows() {
  const rng = `A${FIRST_ROW}:A,">="&N($G$2),A${FIRST_ROW}:A,"<="&IF($H$2="",2958465,$H$2)`;
  const C = `C${FIRST_ROW}:C`, F = `F${FIRST_ROW}:F`, G = `G${FIRST_ROW}:G`;
  return [
    ['סה״כ הכנסות', 'סה״כ הוצאות', 'מע״מ בהכנסות (18/118)', 'רווח לפני מע״מ', 'רווח אחרי מע״מ', 'מספר תנועות', 'מתאריך', 'עד תאריך', 'טווח ריק = כל התנועות', ''],
    [`=SUMIFS(${F},${C},"${IN}",${rng})`, `=-SUMIFS(${F},${C},"${OUT}",${rng})`, `=SUMIFS(${G},${rng})`, '=A2-B2', '=D2-C2', `=COUNTIFS(${rng})`, '', '', '', ''],
    ['כל שורה נכתבת אוטומטית ברגע שהתנועה קורית. הכנסה בפלוס, הוצאה במינוס. לא לערוך ולא למחוק שורות מתחת לכותרת.', '', '', '', '', '', '', '', '', ''],
    LEDGER_HEADER,
  ];
}
export function headerRequest(sheetId) {
  const bold = { textFormat: { bold: true } }, money = { numberFormat: { type: 'NUMBER', pattern: '#,##0.00' } }, date = { numberFormat: { type: 'DATE', pattern: 'dd/mm/yyyy' } };
  const t = topRows();
  const cell = (v, ri, ci) => {
    if (ri === 1) return v ? { userEnteredValue: { formulaValue: v }, userEnteredFormat: { ...bold, ...(ci === 5 ? { numberFormat: { type: 'NUMBER', pattern: '0' } } : money) } } : { userEnteredFormat: ci === 6 || ci === 7 ? date : {} };
    return { userEnteredValue: { stringValue: v }, userEnteredFormat: ri === 2 ? {} : bold };
  };
  return { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: t.map((row, ri) => ({ values: row.map((v, ci) => cell(v, ri, ci)) })), fields: 'userEnteredValue,userEnteredFormat.textFormat,userEnteredFormat.numberFormat' } };
}

/* the tab as read back (A5:I, unformatted) → what is already written, per base id */
export function parseHave(values = []) {
  const m = new Map();
  for (const v of values || []) {
    const id = String((v || [])[8] || '').trim(); if (!id) continue;
    const base = id.split('~')[0], h = m.get(base) || { sum: 0, vat: 0, n: 0, day: '' };
    h.sum = r2(h.sum + (Number(v[5]) || 0)); h.vat = r2(h.vat + (Number(v[6]) || 0)); h.n++;
    if (!h.day) h.day = typeof v[0] === 'number' ? serialDay(v[0]) : String(v[0] || '').slice(0, 10);
    m.set(base, h);
  }
  return m;
}
/* what to append. `have` is updated as rows are taken, so two queue items with the same id add one row.
     correct → an id whose amount changed gets a correction row with the difference
     reverse → {from, to}: a written id of a reversible kind inside those dates that is no longer wanted is reversed */
export function diffRows(want, have, { correct = false, reverse = null } = {}) {
  const out = [], wanted = new Set((want || []).map((w) => w.id)), used = new Set();
  /* a payment known only from its sheet row: the same payment may already be in the tab under its Grow reference (written live, before it aged out of the payment log) */
  const twin = (w) => { for (const [base, h] of have) if (/^pay:/.test(base) && !wanted.has(base) && !used.has(base) && h.day === w.day && Math.abs(h.sum - r2(w.amount)) < 0.005) { used.add(base); return true; } return false; };
  for (const w of want || []) {
    const h = have.get(w.id);
    if (!h && /^pay:(sheet:|~)/.test(w.id) && twin(w)) continue;
    if (!h) { const { weak, open, ...row } = w; out.push(row); have.set(w.id, { sum: r2(w.amount), vat: r2(w.vat), n: 1, day: w.day }); continue; }
    if (!correct || Math.abs(r2(w.amount) - h.sum) < 0.005) continue;
    const { weak, open, ...row } = w;
    out.push({ ...row, time: '', cat: w.cat, amount: r2(w.amount - h.sum), vat: r2((Number(w.vat) || 0) - h.vat), id: `${w.id}~${h.n + 1}`, note: `תיקון: הסכום עודכן מ-${Math.abs(h.sum).toFixed(2)} ל-${Math.abs(r2(w.amount)).toFixed(2)}` });
    h.sum = r2(w.amount); h.vat = r2(w.vat); h.n++;
  }
  if (reverse) for (const [base, h] of have) {
    if (wanted.has(base) || !REVERSIBLE.includes(base.split(':')[0]) || !h.day || h.day < reverse.from || h.day > reverse.to || Math.abs(h.sum) < 0.005) continue;
    out.push({ day: h.day, time: '', type: h.sum < 0 ? OUT : IN, cat: 'תיקון', desc: 'ביטול שורה · ' + base, amount: r2(-h.sum), vat: r2(-h.vat), src: 'התאמה אוטומטית', id: `${base}~${h.n + 1}`, note: 'השורה כבר לא בדף הכספים (הוחלפה בחיוב בפועל או הוסרה)' });
    h.sum = 0; h.vat = 0; h.n++;
  }
  return out;
}

/* a sweep may correct and reverse only over a whole, healthy read */
export function sweepHealth(data) {
  const c = data && data.cost;
  if (!c || c.ok !== true) return 'cost-log-failed';
  if (c.income_truncated) return 'income-truncated';
  if (!Array.isArray(c.days) || !c.days.length) return 'cost-days-empty';
  if (!c.income || !Object.keys(c.income).length) return 'income-empty';
  if (!data.ads_ok) return 'meta-ads-failed';
  if (!data.adByDay || !Object.keys(data.adByDay).length) return 'meta-ads-empty';   /* "no spend at all" and "Meta answered nothing" look the same; neither may reverse two months of ad rows */
  return '';
}
export const sweepWindow = (today) => { const [y, m] = today.slice(0, 7).split('-').map(Number); return { from: (m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`) + '-01', to: today }; };

/* ══ §2 I/O ════════════════════════════════════════════════════════════════ */
const QTTL = 30 * 86400;
export async function ledgerOn(env) {
  if (!env || !env.RATE) return false;
  try { const raw = await env.RATE.get('cfg:ledger_tab'); const v = jp(raw); return v && typeof v === 'object' ? v.value === 'on' || v.value === true : String(raw || '').trim() === 'on'; } catch { return false; }
}
/* one KV write. Never throws. */
export async function ledgerEnqueue(env, item) {
  try {
    if (!env || !env.RATE || !item || !Array.isArray(item.rows) || !item.rows.length) return false;
    await env.RATE.put(`ledgerq:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`, JSON.stringify(item), { expirationTtl: QTTL });
    return true;
  } catch { return false; }
}
/* the IPN, the moment it lands: the same classification the money page applies to the same notification */
export async function ledgerOnIpn(env, flat, { parsePaidDesc = () => null, now = Date.now() } = {}) {
  try {
    if (!(await ledgerOn(env))) return { ok: true, skipped: 'off' };
    const c = classifyPay({ kind: 'pay', ts: now, data: { ipn: flat || {} } }, { parsePaidDesc });
    if (!c || !c.ref) return { ok: true, skipped: 'not-counted' };
    if (/^\s*דמו/.test(c.name)) return { ok: true, skipped: 'demo' };
    const fee = await loadFeeCfg(env).catch(() => ({ cfg: null, actual: {} }));
    const e = { ...c, source: 'grow' }, f = feeOf(e, fee.cfg, fee.actual);
    const est = c.lines.filter((l) => l.estimated && l.kind !== c.lines[0].kind).map((l) => `${KIND_HE[l.kind]} ₪${l.ils}`).join(', ');
    const rows = dealRows(c.day, { name: c.name, desc: c.desc, sum: c.sum, fee: f.ils, fee_actual: !!f.actual, method: methodKey(c.method, c.ref), ref: c.ref, source: 'grow', tok8: c.tok8, kind: c.lines[0].kind, at: now, split: est ? est + ' (חלוקה משוערת)' : '' });
    return { ok: await ledgerEnqueue(env, { mode: 'add', rows }), rows: rows.length };
  } catch (e) { return { ok: false, why: String(e && e.message) }; }
}
/* something the money page shows has changed (a receipt came in, a cost was typed): look again on the next tick */
export async function requestSweep(env) {
  try { if (await ledgerOn(env)) await env.RATE.put('ledger:sweep', '1', { expirationTtl: 3 * 86400 }); } catch {}
}
/* the call vendors' receipts as ledger rows need them (the cost log only carries their per-day sum) */
export async function loadTopups(env, months, fx = NO_FX) {
  const [vx, share] = await Promise.all([loadVexp(env, months), loadShare(env)]);
  const out = [];
  for (const rows of Object.values(vx)) for (const r of rows) if (isCallVendor(r.vendor)) out.push({ ref: r.ref, day: r.day, vendor: r.vendor, ils: rowIls(r, share, fx), label: chargeLabel(r) });
  return out;
}

async function proxy(env, path, { method, payload, q = [] } = {}, fetcher) {
  if (!env.BRAIN_HOOK) return null;
  const body = { url: path };
  if (method) body.method = method;
  if (payload !== undefined) body.payload = JSON.stringify(payload);
  if (q[0]) { body.qk1 = q[0][0]; body.qv1 = q[0][1]; }
  if (q[1]) { body.qk2 = q[1][0]; body.qv2 = q[1][1]; }
  const r = await sheetHookFetch(env, env.BRAIN_HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, fetcher).catch(() => null);
  if (!r || !r.ok) return null;
  try { return await r.json(); } catch { return null; }
}
/* find or create the tab and write rows 1-4 once */
export async function ensureLedgerTab(env, fetcher = fetch) {
  const cached = await env.RATE.get('ledger:sid').catch(() => null);
  if (cached) return Number(cached);
  const book = bookId(env);
  const meta = await proxy(env, `spreadsheets/${book}`, { q: [['fields', 'sheets.properties']] }, fetcher);
  if (!meta || !Array.isArray(meta.sheets)) return null;
  const found = meta.sheets.find((s) => s.properties && s.properties.title === LEDGER_TAB);
  let sid = found ? found.properties.sheetId : null;
  if (sid == null) {
    const res = await proxy(env, `spreadsheets/${book}:batchUpdate`, { method: 'POST', payload: { requests: [{ addSheet: { properties: { title: LEDGER_TAB, rightToLeft: true,
      gridProperties: { frozenRowCount: FIRST_ROW - 1, columnCount: LEDGER_HEADER.length }, tabColor: { red: 0.06, green: 0.3, blue: 0.21 } } } }] } }, fetcher);
    sid = res && res.replies && res.replies[0] && res.replies[0].addSheet && res.replies[0].addSheet.properties.sheetId;
    if (sid == null) return null;
  }
  const hdr = await proxy(env, `spreadsheets/${book}:batchUpdate`, { method: 'POST', payload: { requests: [headerRequest(sid)] } }, fetcher);
  if (!hdr || !Array.isArray(hdr.replies)) return null;
  await env.RATE.put('ledger:sid', String(sid)).catch(() => {});
  return sid;
}

async function fail(env, deps, why, pending) {
  let n = 1;
  try { n = (Number(await env.RATE.get('ledger:fails')) || 0) + 1; await env.RATE.put('ledger:fails', String(n), { expirationTtl: 7 * 86400 }); } catch {}
  if ((n === 3 || (n > 3 && n % 36 === 0)) && deps.alert) {
    await deps.alert(env, 'גיליון תנועות', `הכתיבה ללשונית "${LEDGER_TAB}" נכשלה ${n} פעמים ברצף. השורות שמורות בתור ונשלחות שוב כל 10 דקות, שום דבר לא אבד.`, `${why} · ממתינות: ${pending}`, { key: 'ledger_tab_fail', sev: 'P2' }).catch(() => {});
  }
  return { ok: false, why, fails: n, pending };
}

/* The 10-minute tick. deps: { alert, sweepData({from, today, fresh}) → {cost, adByDay, ads_ok, topups}, today, hour, fetcher }
   opts.sweep = true forces the sweep; opts.extra = one more queue item (the backfill) handled in this same pass. */
export async function ledgerTick(env, deps = {}, opts = {}) {
  if (!env || !env.RATE) return { ok: false, why: 'kv-not-bound' };
  if (!(await ledgerOn(env))) return { ok: true, idle: 'off' };
  const fetcher = deps.fetcher || fetch, today = deps.today || ilDay(Date.now());
  const hour = deps.hour != null ? deps.hour : Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hour12: false }).format(new Date())) % 24;
  if (await env.RATE.get('ledger:lock').catch(() => null)) return { ok: true, idle: 'locked' };
  await env.RATE.put('ledger:lock', '1', { expirationTtl: 120 }).catch(() => {});
  try {
    const page = await env.RATE.list({ prefix: 'ledgerq:', limit: 200 }).catch(() => null);
    const keys = ((page && page.keys) || []).map((k) => k.name), items = [], bad = [];
    for (const k of keys) { const it = jp(await env.RATE.get(k).catch(() => null)); if (it && Array.isArray(it.rows)) items.push({ key: k, ...it }); else bad.push(k); }
    if (opts.extra) items.push(opts.extra);
    /* the sweep: once a day after 06:00 (the day that just closed), and whenever something asked for it */
    let sweep = null, sweepSkip = '';
    const flagged = !!(await env.RATE.get('ledger:sweep').catch(() => null));
    const daily = hour >= 6 && !(await env.RATE.get('ledger:swept:' + today).catch(() => null));
    const waiting = !opts.sweep && !!(await env.RATE.get('ledger:sweepwait').catch(() => null));   /* an unhealthy read is not repeated every 10 minutes */
    if ((opts.sweep || ((flagged || daily) && !waiting)) && deps.sweepData) {
      const win = sweepWindow(today);
      let data = await deps.sweepData({ from: win.from, today, fresh: false }).catch(() => null);
      sweepSkip = sweepHealth(data);
      let built = sweepSkip ? null : buildLedgerRows(data.cost, data.adByDay, { from: win.from, to: today, today, topups: data.topups });
      if (built && built.rows.some((r) => r.weak)) {   /* an income answer cached before this build: read it again, whole */
        data = await deps.sweepData({ from: win.from, today, fresh: true }).catch(() => null);
        sweepSkip = sweepHealth(data);
        built = sweepSkip ? null : buildLedgerRows(data.cost, data.adByDay, { from: win.from, to: today, today, topups: data.topups });
        if (built && built.rows.some((r) => r.weak)) { sweepSkip = 'income-without-refs'; built = null; }
      }
      const payFrom = shift(today, -PAY_SWEEP_DAYS);
      if (built) sweep = { mode: 'sync', rows: built.rows.filter((r) => !r.open && !(/^(pay|fee):/.test(r.id) && r.day < payFrom)), window: win };
      if (sweepSkip) await env.RATE.put('ledger:sweepwait', '1', { expirationTtl: 3600 }).catch(() => {});
    }
    if (!items.length && !sweep) {
      for (const k of bad) await env.RATE.delete(k).catch(() => {});
      return sweepSkip ? fail(env, deps, 'sweep:' + sweepSkip, 0) : { ok: true, idle: 'empty' };   /* an unhealthy sweep counts as a failed tick: Slack hears on the third (they are an hour apart) */
    }
    const pending = items.reduce((n, i) => n + i.rows.length, 0) + (sweep ? sweep.rows.length : 0);
    const sid = await ensureLedgerTab(env, fetcher);
    if (sid == null) return fail(env, deps, 'no-tab', pending);
    const book = bookId(env);
    const got = await proxy(env, `spreadsheets/${book}/values:batchGet`, { q: [['ranges', `'${LEDGER_TAB}'!A${FIRST_ROW}:I`], ['valueRenderOption', 'UNFORMATTED_VALUE']] }, fetcher);
    if (!got || !Array.isArray(got.valueRanges)) return fail(env, deps, 'read-failed', pending);
    const have = parseHave(got.valueRanges[0].values || []);
    let rows = [];
    for (const it of items) rows.push(...diffRows(it.rows, have, {}));
    if (sweep) {
      const sw = diffRows(sweep.rows, have, { correct: true, reverse: sweep.window }), changes = sw.filter((r) => /~\d+$/.test(r.id)).length;
      if (changes > MAX_SWEEP_CHANGES && !opts.force) {   /* nothing of this sweep is written; the queue's own rows still are */
        sweepSkip = `too-many-changes:${changes}`; sweep = null;
        await env.RATE.put('ledger:sweepwait', '1', { expirationTtl: 3600 }).catch(() => {});
        if (deps.alert) await deps.alert(env, 'גיליון תנועות', `הסריקה היומית רצתה לתקן או לבטל ${changes} שורות בלשונית "${LEDGER_TAB}" בבת אחת. זה נראה כמו קריאה חסרה, אז לא נכתב כלום.`, 'אם השינוי אמיתי: POST /api/ledger {action:"sweep", force:true}', { key: 'ledger_tab_sweep', sev: 'P2' }).catch(() => {});
      } else rows.push(...sw);
    }
    const CAP = 2000, capped = rows.length > CAP;
    if (capped) rows = rows.slice(0, CAP);
    if (rows.length) {
      const res = await proxy(env, `spreadsheets/${book}:batchUpdate`, { method: 'POST', payload: { requests: [appendRequest(sid, rows)] } }, fetcher);
      if (!res || !Array.isArray(res.replies)) return fail(env, deps, 'append-failed', pending);
    }
    if (!capped) {
      for (const k of [...items.map((i) => i.key).filter(Boolean), ...bad]) await env.RATE.delete(k).catch(() => {});
      if (sweep) { await env.RATE.delete('ledger:sweep').catch(() => {}); await env.RATE.put('ledger:swept:' + today, '1', { expirationTtl: 3 * 86400 }).catch(() => {}); }
    }
    await env.RATE.delete('ledger:fails').catch(() => {});
    const out = { ok: true, appended: rows.length, queued_items: items.length, swept: !!sweep, sweep_skipped: sweepSkip || undefined, capped: capped || undefined, at: new Date().toISOString() };
    await env.RATE.put('ledger:last', JSON.stringify(out), { expirationTtl: 30 * 86400 }).catch(() => {});
    if (sweepSkip) return { ok: false, why: 'sweep:' + sweepSkip, appended: rows.length };
    return out;
  } finally { await env.RATE.delete('ledger:lock').catch(() => {}); }
}

/* POST /api/ledger {admin_key, action}
     status                       the switch, the queue, the last flush
     preview  {from, to}          the rows a backfill would write and their totals. Writes nothing.
     backfill {from, to, confirm:"ledger"}   only with the switch on: every missing row of the range, once
     flush / sweep                run the tick now */
export async function ledgerAction(env, b, deps = {}) {
  const today = deps.today || ilDay(Date.now());
  const action = String(b.action || 'status');
  if (action === 'status') {
    const page = env.RATE ? await env.RATE.list({ prefix: 'ledgerq:', limit: 200 }).catch(() => null) : null;
    return { ok: true, on: await ledgerOn(env), tab: LEDGER_TAB, queued: ((page && page.keys) || []).length, fails: Number(env.RATE && await env.RATE.get('ledger:fails').catch(() => 0)) || 0, last: jp(env.RATE && await env.RATE.get('ledger:last').catch(() => null)) };
  }
  if (action === 'flush' || action === 'sweep') return ledgerTick(env, deps, { sweep: action === 'sweep', force: action === 'sweep' && b.force === true });
  if (action === 'preview' || action === 'backfill') {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(b.from || '')) ? b.from : '2026-08-30', to = /^\d{4}-\d{2}-\d{2}$/.test(String(b.to || '')) ? b.to : today;
    if (!deps.sweepData) return { ok: false, error: 'no-data-source' };
    const data = await deps.sweepData({ from, today, fresh: true }).catch(() => null);
    const bad = sweepHealth(data); if (bad) return { ok: false, error: bad };
    const built = buildLedgerRows(data.cost, data.adByDay, { from, to, today, topups: data.topups });
    const closed = built.rows.filter((r) => !r.open);
    const out = { ok: true, from, to, totals: ledgerTotals(built.rows), totals_closed_days: ledgerTotals(closed), excluded: built.excluded, weak_ids: built.rows.filter((r) => r.weak).length };
    if (action === 'preview') return { ...out, rows: built.rows };
    if (!(await ledgerOn(env))) return { ...out, ok: false, error: 'switch-off', hint: 'KV cfg:ledger_tab = {"value":"on"}' };
    if (String(b.confirm || '') !== 'ledger') return { ...out, ok: false, error: 'confirm-required', confirm: 'ledger' };
    if (out.weak_ids) return { ...out, ok: false, error: 'income-without-refs' };
    const written = await ledgerTick(env, deps, { extra: { mode: 'add', rows: closed } });
    return { ...out, ok: !!(written && written.ok && !written.idle), error: written && written.idle ? 'not-written:' + written.idle : written && !written.ok ? written.why : undefined, written };
  }
  return { ok: false, error: 'unknown-action', actions: ['status', 'preview', 'backfill', 'flush', 'sweep'] };
}
