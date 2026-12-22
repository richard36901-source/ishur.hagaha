/* ============================================================================
   ishur.io · books.js · the "כספים" + "סיכום" tabs: every ₪ in and out, one row per document (22/12/2026)
   ----------------------------------------------------------------------------
   Richard 22/12: one place with a row per income and per expense, tagged, the bottom line under it, every cost
   exact with its document number, the currency charged, the Bank of Israel rate of its day, the card, and
   profit / income / expenses per day, week, month, quarter, year and all time.

   ONE source: the rows are the lines of the one profit calculation (profit.js profitReport over
   ops-money.profitInputs). Nothing here computes a cost or a fee. So each month of the tab equals
   /api/ops/profit to the agora, by construction, and test/books.test.mjs + scripts/books-check.mjs prove it.

   One row is one document. A receipt that is partly ishur's and partly shared (Make 91%, Cloudflare above its
   base fee) is ONE row with two amounts: "נספר ברווח" and "משותף · לא נוכה". Every total of the summary tab is
   a SUMIFS over the "נספר ברווח" column, so a flagged or shared row keeps its amount on screen and never moves
   the bottom line.

   VAT: profit.js takes the VAT of a MONTH's income (net of refunds). The month's VAT is spread over that month's
   payment and refund rows to the agora (largest remainder), so days, weeks, months, quarters and years add up.

   The tab is rewritten whole on every write (one batchUpdate, built from one profit object): no append, no
   correction rows, so an id can never appear twice. A build over a cut payments read, or with a duplicate id,
   writes nothing.

   KV: cfg:books_tab {"value":"on"} = the automatic write (twice a day, and after a money change).
       books:notes {flags:[…], cards:{<document>:{last4, ils}}} = rows that are NOT counted and wait for a decision,
       and the card of a charge. Kept in KV, not in code: the repository is public.
       books:sids = the two sheet ids this module created (it never writes over a tab it did not create).
   §1 pure · §2 sheet cells · §3 I/O
   ========================================================================== */
import { profitInputs } from './ops-money.js';
import { profitReport, feeExVat, fxTable, isHostessLabel, PROFIT_FROM, TOOLS } from './profit.js';
import { AD_ACCOUNT } from './profit-sources.js';
import { sheetHookFetch } from './sheetsdirect.js';
import { bookId } from './evlog.js';

export const ROWS_TAB = 'כספים', SUM_TAB = 'סיכום';
export const HEADER = ['תאריך', 'שעה', 'סוג', 'קטגוריה', 'ספק או לקוח', 'מה זה ועבור מה', 'מספר מסמך', 'חשבונית מורנינג', 'אסמכתא Grow', 'מטבע החיוב', 'סכום במטבע', 'שער יציג של היום',
  'סכום ₪ (מלא)', 'נספר ברווח ₪', 'משותף · לא נוכה ₪', 'מע"מ בתוכו ₪', 'כרטיס', '₪ שחויב בכרטיס', 'הפרש שער ₪', 'בסיס', 'אומת', 'מקור הנתון', 'אירוע / קמפיין', 'נספר', 'מזהה ייחודי', 'הערה'];
export const COL = Object.fromEntries(['day', 'time', 'type', 'cat', 'party', 'desc', 'doc', 'morning', 'grow', 'cur', 'amt', 'fx', 'full', 'counted', 'shared', 'vat', 'card', 'card_ils', 'fx_diff', 'basis', 'verified', 'source', 'event', 'is_counted', 'id', 'note'].map((k, i) => [k, i]));
export const FIRST_ROW = 4;                    /* rows 1-3: title, note, header */
export const T = { in: 'הכנסה', refund: 'החזר', out: 'הוצאה', shared: 'משותף', flag: 'מסומן', info: 'מידע' };
export const CAT = { wa: 'וואטסאפ', calls: 'שיחות', ads: 'פרסום', hostess: 'דיילות', event: 'עלויות אירוע', fixed: 'קבועות וכלים', manual: 'ידני', fees: 'עמלות סליקה' };
export const CAT_KEYS = ['wa', 'calls', 'ads', 'hostess', 'event', 'fixed', 'manual', 'fees'];
export const V = { yes: 'כן', metered: 'מדוד · בלי מסמך', est: 'הערכה', hand: 'הוזן ביד · בלי מסמך', internal: 'רישום פנימי · בלי מסמך', flag: 'מסומן · לא נספר', info: 'מידע · לא נספר' };
const KIND_HE = { package: 'חבילה', addon: 'תוספת', hostess: 'דיילות', design: 'עיצוב' };
const METHOD_HE = { card: 'כרטיס אשראי', bit: 'ביט', transfer: 'העברה בנקאית', direct: 'ישירות (לא דרך Grow)' };

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cents = (n) => Math.round((Number(n) || 0) * 100);
const jp = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const ilHm = (ts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ts));
const shift = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; };
export const daySerial = (day) => Math.round((Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5);
export const serialDay = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(Number(n)) * 864e5).toISOString().slice(0, 10);

/* ══ §1 pure ══════════════════════════════════════════════════════════════ */

/* spread `total` (₪) over signed weights, to the agora: every part is its exact share rounded down, and the agorot
   left go to the largest remainders. The parts add up to `total` exactly. */
export function spread(total, weights) {
  const target = cents(total), sum = weights.reduce((t, w) => t + (Number(w) || 0), 0);
  if (!weights.length) return [];
  if (!sum) { const out = weights.map(() => 0); out[0] = target; return out.map((c) => c / 100); }
  const raw = weights.map((w) => target * (Number(w) || 0) / sum), base = raw.map((x) => Math.floor(x + 1e-9));
  let left = target - base.reduce((t, x) => t + x, 0);
  const order = raw.map((x, i) => [x - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) base[order[k][1]]++;
  if (left) base[0] += left;      /* cannot happen with sane input; the total still holds */
  return base.map((c) => c / 100);
}

/* The Morning invoice number of each payment. Never a guess: the number kept with an add-on payment, then the event's own
   invoice for its package payment (once), then a Morning document of the same day and sum only when exactly one payment
   and exactly one document fit. Anything else stays empty. A number is given to one payment only.
   entries: profit entries. evByTok: {tok8: {invoice}} (the sheet's invoice cell "1234 · url"). addonInv: {growRef: number}.
   docs: Morning documents [{number, type, day, ils}] or null. → Map(entry → number) */
export function morningNumbers(entries, { tokOf = (e) => e.tok8 || '', evByTok = {}, addonInv = {}, docs = null } = {}) {
  const out = new Map(), used = new Set(), give = (e, n) => { n = String(n || '').trim(); if (!n || used.has(n) || out.has(e)) return false; used.add(n); out.set(e, n); return true; };
  const refOf = (e) => String((e.source === 'grow' ? e.ref : e.grow_ref) || '');
  for (const e of entries) { const n = addonInv[refOf(e)]; if (n) give(e, n); }
  const seenTok = new Set();
  for (const e of entries) {
    if (out.has(e)) continue;
    const t = tokOf(e), isPkg = !e.lines || !e.lines[0] || e.lines[0].kind === 'package';
    if (!t || !isPkg || seenTok.has(t)) continue;
    const m = String((evByTok[t] && evByTok[t].invoice) || '').match(/^\s*(\d{3,})\b/);
    seenTok.add(t); if (m) give(e, m[1]);
  }
  if (Array.isArray(docs)) {
    const free = docs.filter((d) => d && d.type !== 330 && !used.has(String(d.number))), key = (day, ils) => day + '|' + cents(ils);
    const byDoc = {}, byPay = {};
    for (const d of free) (byDoc[key(d.day, d.ils)] = byDoc[key(d.day, d.ils)] || []).push(d);
    for (const e of entries) if (!out.has(e)) (byPay[key(e.day, e.sum)] = byPay[key(e.day, e.sum)] || []).push(e);
    for (const [k, pays] of Object.entries(byPay)) if (pays.length === 1 && byDoc[k] && byDoc[k].length === 1) give(pays[0], byDoc[k][0].number);
  }
  return out;
}

const SOURCE_HE = (s) => {
  s = String(s || '');
  if (s.startsWith('receipt:')) return ['חיוב', V.yes, 'קבלת הספק (גיליון ההוצאות)'];
  if (s === 'meta-pricing_analytics') return ['שימוש', V.metered, 'Meta · pricing analytics'];
  if (s.startsWith('meta-insights')) return ['שימוש', V.metered, 'Meta · חשבון המודעות'];
  if (s === 'usage') return ['שימוש', V.metered, 'מונה השיחות של המערכת'];
  if (s === 'estimate') return ['הערכה', V.est, 'הערכה לפי מספר ההודעות'];
  if (s === 'kv-adspend' || s === 'manual' || s === 'manual-month') return ['הוזן ביד', V.hand, 'הוזן ביד בדף הכספים'];
  if (s === 'fixed-list') return ['הערכה', V.hand, 'רשימת העלויות הקבועות'];
  if (s === 'assignments') return ['חיוב', V.internal, 'שיבוצי הדיילות'];
  if (s === 'event-cost') return ['הוזן ביד', V.hand, 'עלות שהוזנה לאירוע'];
  return ['', V.hand, s];
};
const PARTY = (l) => (l.vendor && TOOLS[l.vendor] ? TOOLS[l.vendor].name : l.line === 'wa' || l.line === 'ads' ? 'Meta' : l.line === 'hostess' ? 'דיילות' : '');

/* The rows. x = ops-money.profitInputs(), rep = profit.profitReport() of the same x.
   extra: { morningDocs, addonInv, adsDaily: {month: [{day, id, name, ils}]}, usage: {vendor: {day: usd}}, notes: {flags, cards}, }
   → { rows, warnings: {hostess: [...]}, }   A row: the COL keys. Amounts are signed: money in is +, money out is −. */
export function buildRows(x, rep, extra = {}) {
  const rows = [], rate = fxTable(x.fx || {}), notes = extra.notes || {}, cards = notes.cards || {};
  const evByTok = Object.fromEntries((x.events || []).map((e) => [e.tok8, e]));
  const tokOf = x.tokOf || ((e) => e.tok8 || '');
  const evLabel = (t) => (t ? [t, evByTok[t] && evByTok[t].name, evByTok[t] && evByTok[t].date].filter(Boolean).join(' · ') : '');
  /* a row with no document gets its id from its day and label: two such rows on one day (the same typed cost twice) are two rows the profit counts, so the second id gets "#2". A document id is never changed: twice there is a real duplicate and stops the write */
  const seen = new Map();
  const push = (r) => { if (r.id && !r.doc) { const k = seen.get(r.id) || 0; seen.set(r.id, k + 1); if (k) r = { ...r, id: `${r.id}#${k + 1}` }; } rows.push({ time: '', party: '', desc: '', doc: '', morning: '', grow: '', cur: 'ILS', amt: 0, fx: '', full: 0, counted: 0, shared: 0, vat: '', card: '', card_ils: '', fx_diff: '', basis: '', verified: '', source: '', event: '', note: '', ...r }); return rows[rows.length - 1]; };

  /* ── money in: one row per payment, one per refund ── */
  const nums = morningNumbers(x.entries || [], { tokOf, evByTok, addonInv: extra.addonInv || {}, docs: extra.morningDocs || null });
  const gapPay = new Set(); for (const m of rep.months) for (const g of m.gaps || []) if (g.kind === 'payment-without-invoice') gapPay.add(String(g.ref));
  for (const e of x.entries || []) {
    const growRef = String((e.source === 'grow' ? e.ref : e.grow_ref) || ''), mn = nums.get(e) || '', t = tokOf(e), f = feeExVat(e, { actual: x.actual || {} });
    const kinds = [...new Set((e.lines || []).map((l) => KIND_HE[l.kind] || l.kind))].join(' + ') || 'חבילה';
    push({ day: e.day, time: e.at ? ilHm(e.at) : '', type: T.in, cat: kinds, party: e.name || (evByTok[t] && evByTok[t].name) || '', desc: [e.desc, METHOD_HE[f.method]].filter(Boolean).join(' · '),
      doc: mn || growRef, morning: mn, grow: growRef, amt: r2(e.sum), full: r2(e.sum), counted: r2(e.sum), basis: 'חיוב', verified: mn || growRef ? V.yes : V.hand,
      source: e.source === 'grow' ? (e.from_screen ? 'מסך העסקאות של Grow' : 'Grow · הודעת תשלום') : 'גיליון האירועים', event: evLabel(t), id: 'pay:' + e.ref,
      note: [mn ? '' : 'חשבונית מורנינג לא שויכה', gapPay.has(String(e.ref)) ? 'בבדיקת מורנינג: תשלום בלי חשבונית תואמת' : ''].filter(Boolean).join(' · ') });
    if (f.ils > 0) push({ day: e.day, time: e.at ? ilHm(e.at) : '', type: T.out, cat: CAT.fees, party: 'Grow', desc: `עמלת סליקה · ${METHOD_HE[f.method] || f.method} · על תשלום של ₪${r2(e.sum)}`, grow: growRef,
      amt: -f.ils, full: -f.ils, counted: -f.ils, basis: f.actual ? 'חיוב' : 'הערכה', verified: f.actual ? V.metered : V.est, source: f.actual ? 'דוח העמלות של Grow' : 'תעריף Grow (לפני מע"מ)', event: evLabel(t), id: 'fee:' + e.ref });
  }
  for (const r of x.refunds || []) {
    const n = String(r.credit_invoice_number || '').trim(), a = r2(r.amount_ils);
    push({ day: r.day, type: T.refund, cat: 'החזר ללקוח', party: r.name || (evByTok[r.tok8] && evByTok[r.tok8].name) || '', desc: ['זיכוי', r.reason, r.original_invoice_number ? 'לחשבונית ' + r.original_invoice_number : ''].filter(Boolean).join(' · '),
      doc: n, morning: n, amt: -a, full: -a, counted: -a, basis: 'חיוב', verified: n ? V.yes : V.hand, source: 'רישום ההחזרים', event: evLabel(r.tok8), id: 'refund:' + (n || `${r.tok8}:${r.day}:${cents(a)}`) });
  }
  /* the month's VAT, spread over its payment and refund rows */
  for (const m of rep.months) {
    const mine = rows.filter((r) => (r.type === T.in || r.type === T.refund) && String(r.day).slice(0, 7) === m.month);
    if (!mine.length) continue;
    const parts = spread(m.vat, mine.map((r) => r.counted));
    mine.forEach((r, i) => { r.vat = parts[i]; });
  }

  /* ── money out: the lines of the profit calculation, the shared part of a receipt on the same row ── */
  for (const m of rep.months) {
    const made = [];
    for (const l of m.lines) {
      const ref = String(l.source || '').startsWith('receipt:') ? String(l.source).slice(8) : '', [basis, verified, source] = SOURCE_HE(l.source);
      const day = isDay(l.day) ? l.day : m.month + '-01', usd = l.usd != null;
      const daily = l.line === 'ads' && String(l.source || '').startsWith('meta-insights') ? adsSplit(l, (extra.adsDaily || {})[m.month]) : null;
      if (daily) { for (const a of daily) push({ day: a.day, type: T.out, cat: CAT.ads, party: 'Meta', desc: a.name, amt: -a.ils, full: -a.ils, counted: -a.ils, basis, verified, source, event: a.campaign || '', id: a.id, note: a.note || '' }); continue; }
      const row = push({ day, type: T.out, cat: CAT[l.line] || l.line, party: PARTY(l), desc: l.name + (l.line === 'ads' ? ' · סכום חודשי (אין פירוט יומי)' : ''), doc: ref, cur: usd ? 'USD' : 'ILS', amt: usd ? -r2(l.usd) : -l.ils, fx: usd ? l.fx : '',
        full: -l.ils, counted: -l.ils, basis, verified, source, event: l.tok8 ? evLabel(l.tok8) : '', id: ref ? 'vexp:' + ref : `${l.line}:${day}:${l.tok8 ? l.tok8 + ':' : ''}${l.name}` });
      made.push({ l, row });
    }
    for (const s of m.shared || []) {
      const hit = made.find((p) => !p.taken && (p.l.line === 'fixed' || p.l.line === 'manual') && p.l.name === s.name && (p.l.day || '') === (s.day || '') && (p.l.source || '') === (s.source || p.l.source || ''));
      if (hit) { hit.taken = true; hit.row.shared = -s.ils; hit.row.full = r2(hit.row.counted - s.ils); if (hit.row.cur === 'ILS') hit.row.amt = hit.row.full; hit.row.note = 'חלק מהמסמך משותף לעסקים אחרים ולא נוכה'; continue; }
      const ref = String(s.source || '').startsWith('receipt:') ? String(s.source).slice(8) : '', [basis, verified, source] = SOURCE_HE(s.source || 'fixed-list');
      const day = isDay(s.day) ? s.day : m.month + '-01', usd = s.usd != null;
      push({ day, type: T.shared, cat: 'כלים משותפים', party: (TOOLS[s.vendor] && TOOLS[s.vendor].name) || '', desc: s.name, doc: ref, cur: usd ? 'USD' : 'ILS', amt: usd ? -r2(s.usd) : -s.ils, fx: usd ? s.fx : '',
        full: -s.ils, shared: -s.ils, basis, verified, source, id: ref ? 'vexp:' + ref : `shared:${day}:${s.name}`, note: 'משותף · לא נוכה' });
    }
    /* invoices of Morning with no payment behind them: shown, never counted */
    for (const g of m.gaps || []) {
      const held = g.number != null && rows.find((r) => r.doc === String(g.number));
      if (held) { held.note = [held.note, 'בבדיקת מורנינג המסמך הזה נשאר בלי שורה תואמת (סכום או חודש שונים)'].filter(Boolean).join(' · '); continue; }
      if (g.kind === 'invoice-without-payment') push({ day: g.day, type: T.flag, cat: 'חשבונית בלי תשלום', desc: 'חשבונית במורנינג שאין מולה תשלום רשום', doc: String(g.number), morning: String(g.number), amt: r2(g.ils), full: r2(g.ils), basis: 'חיוב', verified: V.flag, source: 'בדיקת מורנינג היומית', id: 'gap:inv:' + g.number, note: 'ממתין לבירור · לא נספר' });
      if (g.kind === 'credit-without-refund') push({ day: g.day, type: T.flag, cat: 'זיכוי בלי החזר', desc: 'חשבונית זיכוי במורנינג שאין מולה החזר רשום', doc: String(g.number), morning: String(g.number), amt: -r2(g.ils), full: -r2(g.ils), basis: 'חיוב', verified: V.flag, source: 'בדיקת מורנינג היומית', id: 'gap:credit:' + g.number, note: 'ממתין לבירור · לא נספר' });
    }
    /* calls: the counted figure is what the carriers charged. What the meter says the calls used, as its own line. */
    if (m.lines.some((l) => l.line === 'calls' && String(l.source || '').startsWith('receipt:'))) for (const [vendor, days] of Object.entries(extra.usage || {})) {
      let usd = 0, ils = 0, last = '';
      for (const [d, v] of Object.entries(days || {})) if (String(d).slice(0, 7) === m.month && Number(v) > 0) { usd += Number(v); ils += Number(v) * rate(d).rate; if (d > last) last = d; }
      if (usd > 0) push({ day: last, type: T.info, cat: 'שיחות · שימוש מדוד', party: (TOOLS[vendor] && TOOLS[vendor].name) || vendor, desc: `שימוש מדוד בחודש ${m.month} (החיוב שנספר הוא הטעינות)`, cur: 'USD', amt: -r2(usd), full: -r2(ils), basis: 'שימוש', verified: V.info, source: 'מונה השיחות של המערכת', id: `usage:${vendor}:${m.month}` });
    }
  }

  /* ── rows that wait for a decision (KV books:notes). Never counted. One that has since arrived as a real row is dropped. ── */
  const haveDoc = new Set(rows.filter((r) => r.doc).map((r) => String(r.doc)));
  for (const f of Array.isArray(notes.flags) ? notes.flags : []) {
    if (!f || !isDay(f.day) || !f.id || (f.doc && haveDoc.has(String(f.doc)))) continue;
    const cur = String(f.currency || 'ILS').toUpperCase(), amt = Math.abs(Number(f.amount) || 0), q = cur === 'USD' ? rate(f.day) : null, ils = f.ils != null ? Math.abs(Number(f.ils)) : cur === 'USD' ? amt * q.rate : amt, sign = f.income ? 1 : -1;
    push({ day: f.day, type: T.flag, cat: String(f.cat || 'לבירור'), party: String(f.vendor || ''), desc: String(f.desc || ''), doc: String(f.doc || ''), cur, amt: sign * r2(amt), fx: q ? q.rate : '', full: sign * r2(ils), card: String(f.card || ''), basis: String(f.basis || 'חיוב'), verified: V.flag,
      source: String(f.source || 'בדיקת ההתאמות 22/12/2026'), id: 'flag:' + f.id, note: String(f.note || 'ממתין להחלטה') });
  }
  /* the card of a charge, where a card statement or the vendor's receipt names it */
  for (const r of rows) {
    const c = r.doc && cards[r.doc]; if (!c) continue;
    if (c.last4) r.card = String(c.last4).slice(-4);
    if (Number(c.ils) > 0) { r.card_ils = r2(c.ils); r.fx_diff = r2(r2(c.ils) - Math.abs(r.full)); }
  }
  const ORDER = [T.in, T.refund, T.out, T.shared, T.flag, T.info];
  rows.sort((a, b) => String(a.day).localeCompare(String(b.day)) || ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || String(a.id).localeCompare(String(b.id)));
  for (const r of rows) r.is_counted = r.type === T.in || r.type === T.refund || r.type === T.out ? 'כן' : 'לא';

  /* events that were paid for hostesses and carry no hostess cost */
  const paid = {}, cost = {};
  for (const e of x.entries || []) { const t = tokOf(e) || 'ref:' + e.ref; for (const l of e.lines || []) if (l.kind === 'hostess') { const o = (paid[t] = paid[t] || { ils: 0, day: e.day, name: e.name || '' }); o.ils = r2(o.ils + (Number(l.ils) || 0)); } }
  for (const c of x.costs || []) if (c.tok8 && (c.line === 'hostess' || (c.line === 'event' && isHostessLabel(c.name)))) cost[c.tok8] = r2((cost[c.tok8] || 0) + (Number(c.ils) || 0));
  const hostess = Object.entries(paid).filter(([t]) => !(cost[t] > 0)).map(([t, o]) => ({ tok8: t.startsWith('ref:') ? '' : t, name: (evByTok[t] && evByTok[t].name) || o.name, day: o.day, event_day: (evByTok[t] && evByTok[t].date) || '', paid_ils: o.ils })).sort((a, b) => a.day.localeCompare(b.day));
  return { rows, warnings: { hostess } };
}

/* one month's ad spend as rows per day and campaign. The month figure of the profit calculation stays the truth: the
   daily rows are cut to it with one visible difference row. A daily read that is far from the month is not used. */
export function adsSplit(line, daily) {
  if (!Array.isArray(daily) || !daily.length) return null;
  const month = String(line.day || '').slice(0, 7), list = daily.filter((a) => a && String(a.day).slice(0, 7) === month && Number(a.ils) > 0).map((a) => ({ day: a.day, ils: r2(a.ils), name: 'קמפיין · ' + (a.name || a.id), campaign: String(a.name || a.id || ''), id: `ads:${a.day}:${a.id}` }));
  const sum = r2(list.reduce((t, a) => t + a.ils, 0)), diff = r2(line.ils - sum);
  if (!list.length || Math.abs(diff) > Math.max(1, 0.02 * line.ils)) return null;
  if (Math.abs(diff) > 0.004) list.push({ day: list[list.length - 1].day, ils: diff, name: 'הפרש בין הפירוט היומי לסך החודשי של חשבון המודעות', campaign: '', id: `ads:${month}:diff`, note: 'שורת התאמה: הסך החודשי של Meta הוא הקובע' });
  return list;
}

/* the same sums the summary tab's formulas make, in code: per month, and all time */
export function totals(rows) {
  const months = {};
  const M = (k) => (months[k] = months[k] || { month: k, revenue: 0, vat: 0, costs: Object.fromEntries(CAT_KEYS.map((c) => [c, 0])), shared: 0 });
  const catKey = Object.fromEntries(CAT_KEYS.map((k) => [CAT[k], k]));
  for (const r of rows) {
    const m = M(String(r.day).slice(0, 7));
    if (r.type === T.in || r.type === T.refund) { m.revenue += cents(r.counted); m.vat += cents(r.vat); }
    else if (r.type === T.out) m.costs[catKey[r.cat]] -= cents(r.counted);
    m.shared -= cents(r.shared);
  }
  const out = Object.values(months).sort((a, b) => a.month.localeCompare(b.month)).map((m) => {
    const costs = Object.fromEntries(CAT_KEYS.map((k) => [k, m.costs[k] / 100])), total = CAT_KEYS.reduce((t, k) => t + m.costs[k], 0);
    return { month: m.month, revenue: m.revenue / 100, vat: m.vat / 100, net: (m.revenue - m.vat) / 100, costs: { ...costs, total: total / 100 }, profit: (m.revenue - m.vat - total) / 100, shared: m.shared / 100 };
  });
  const sum = (f) => r2(out.reduce((t, m) => t + f(m), 0));
  return { months: out, total: { revenue: sum((m) => m.revenue), vat: sum((m) => m.vat), net: sum((m) => m.net), costs: sum((m) => m.costs.total), profit: sum((m) => m.profit), shared: sum((m) => m.shared) } };
}

/* (b) and (c) of the pass condition, on the rows themselves */
export function checkRows(rows) {
  const dup = (key) => { const seen = new Map(), out = []; for (const r of rows) { const v = String(r[key] || ''); if (!v) continue; if (seen.has(v)) out.push(v); seen.set(v, true); } return [...new Set(out)]; };
  const unmarked = rows.filter((r) => !r.doc && (!r.verified || r.verified === V.yes)).map((r) => r.id);
  const by = {}; for (const r of rows) if (r.verified !== V.yes) by[r.verified] = r2((by[r.verified] || 0) + Math.abs(r.counted || r.full));
  const counted = r2(rows.filter((r) => r.verified !== V.yes && r.is_counted === 'כן').reduce((t, r) => t + Math.abs(r.counted), 0));
  return { dup_docs: dup('doc'), dup_ids: dup('id'), no_doc_unmarked: unmarked, not_verified_ils: by, not_verified_counted_ils: counted, fx_diff_ils: r2(rows.reduce((t, r) => t + (Number(r.fx_diff) || 0), 0)) };
}

/* (a): the rows against the profit calculation they came from → the list of differences (empty = equal to 0.00) */
export function compareToProfit(tot, rep) {
  const diffs = [], eq = (what, a, b) => { if (cents(a) !== cents(b)) diffs.push({ what, books: r2(a), profit: r2(b) }); };
  const byMonth = Object.fromEntries(tot.months.map((m) => [m.month, m]));
  for (const m of rep.months) {
    const b = byMonth[m.month] || { revenue: 0, vat: 0, net: 0, costs: Object.fromEntries([...CAT_KEYS, 'total'].map((k) => [k, 0])), profit: 0, shared: 0 };
    eq(m.month + ' revenue', b.revenue, m.revenue); eq(m.month + ' vat', b.vat, m.vat); eq(m.month + ' net', b.net, m.net);
    for (const k of CAT_KEYS) eq(m.month + ' ' + k, b.costs[k], m.costs[k] || 0);
    eq(m.month + ' costs', b.costs.total, m.costs.total); eq(m.month + ' profit', b.profit, m.profit); eq(m.month + ' shared', b.shared, m.shared_total);
  }
  for (const k of ['revenue', 'vat', 'net', 'costs', 'profit', 'shared']) eq('total ' + k, tot.total[k], rep.total[k]);
  return diffs;
}

/* ══ §2 the two tabs as cells ══════════════════════════════════════════════
   A cell: a string (text), a number (₪), {d:'YYYY-MM-DD'} (a date), {f:'=…'} (a formula), {n, p} (a number with its own pattern). */
const D = (day) => (isDay(day) ? { d: day } : '');
const F = (f) => ({ f });
export function rowsMatrix(rows, { at = '' } = {}) {
  const n = rows.length, last = FIRST_ROW + n - 1, L = (i) => colLetter(i), rng = (k) => `${L(COL[k])}${FIRST_ROW}:${L(COL[k])}${Math.max(last, FIRST_ROW)}`;
  const m = [
    ['כספים · כל הכנסה וכל הוצאה, שורה לכל מסמך', '', '', '', '', `עודכן: ${at}`],
    ['הלשונית נכתבת מחדש אוטומטית מחישוב הרווח האחד של המערכת. לא לערוך כאן: שינוי ביד יימחק בכתיבה הבאה. הכנסה בפלוס, הוצאה במינוס. רק העמודה "נספר ברווח" נכנסת לשורה התחתונה; "משותף" ו"מסומן" מוצגים ולא מנוכים.'],
    HEADER.slice(),
    ...rows.map((r) => [D(r.day), r.time, r.type, r.cat, r.party, r.desc, r.doc, r.morning, r.grow, r.cur, r.amt, r.fx === '' ? '' : { n: r.fx, p: '0.0000' }, r.full, r.counted, r.shared, r.vat === '' ? '' : r.vat, r.card, r.card_ils, r.fx_diff, r.basis, r.verified, r.source, r.event, r.is_counted, r.id, r.note]),
    [],
  ];
  const blank = () => Array(HEADER.length).fill('');
  const line = (label, cells) => { const a = blank(); a[COL.desc] = label; for (const [k, f] of Object.entries(cells)) a[COL[k]] = F(f); return a; };
  const N = rng('counted'), P = rng('vat'), C = rng('type');
  m.push(line('שורה תחתונה · סה"כ הכנסות (כולל מע"מ, אחרי החזרים)', { counted: `=ROUND(SUMIFS(${N},${C},"${T.in}")+SUMIFS(${N},${C},"${T.refund}"),2)` }));
  m.push(line('שורה תחתונה · מע"מ בתוך ההכנסות', { counted: `=ROUND(SUM(${P}),2)` }));
  m.push(line('שורה תחתונה · סה"כ הוצאות', { counted: `=ROUND(-SUMIFS(${N},${C},"${T.out}"),2)` }));
  m.push(line('שורה תחתונה · רווח (הכנסות פחות מע"מ פחות הוצאות)', { counted: `=ROUND(SUM(${N})-SUM(${P}),2)` }));
  m.push(line('לא נוכה · כלים משותפים', { counted: `=ROUND(-SUM(${rng('shared')}),2)` }));
  m.push(line('הפרש שער · כרטיס מול שער יציג (רק שורות שיש להן שורת כרטיס)', { counted: `=ROUND(SUM(${rng('fx_diff')}),2)` }));
  return m;
}
export const colLetter = (i) => { let s = '', n = i + 1; while (n > 0) { const k = (n - 1) % 26; s = String.fromCharCode(65 + k) + s; n = Math.floor((n - 1) / 26); } return s; };

export const SUM_HEADER = ['תקופה', 'מתאריך', 'עד תאריך', 'הכנסות (כולל מע"מ, אחרי החזרים)', 'מע"מ', 'הכנסות נטו', ...CAT_KEYS.map((k) => CAT[k]), 'סה"כ הוצאות', 'רווח', 'משותף · לא נוכה', 'שורות'];
/* the formulas of one summary row: everything is a SUMIFS over the rows tab between the dates in B and C of the same row */
export function sumRowFormulas(r) {
  const R = `'${ROWS_TAB}'!`, c = (k) => `${R}$${colLetter(COL[k])}$${FIRST_ROW}:$${colLetter(COL[k])}`, dates = `${c('day')},">="&$B${r},${c('day')},"<="&$C${r}`;
  const out = [];
  out.push(`=ROUND(SUMIFS(${c('counted')},${c('type')},"${T.in}",${dates})+SUMIFS(${c('counted')},${c('type')},"${T.refund}",${dates}),2)`);
  out.push(`=ROUND(SUMIFS(${c('vat')},${dates}),2)`);
  out.push(`=ROUND(D${r}-E${r},2)`);
  for (const k of CAT_KEYS) out.push(`=ROUND(-SUMIFS(${c('counted')},${c('type')},"${T.out}",${c('cat')},"${CAT[k]}",${dates}),2)`);
  const g = colLetter(6), h = colLetter(6 + CAT_KEYS.length - 1), o = colLetter(6 + CAT_KEYS.length), p = colLetter(7 + CAT_KEYS.length);
  out.push(`=ROUND(SUM(${g}${r}:${h}${r}),2)`);
  out.push(`=ROUND(F${r}-${o}${r},2)`);
  out.push(`=ROUND(-SUMIFS(${c('shared')},${dates}),2)`);
  out.push(`=COUNTIFS(${c('is_counted')},"כן",${dates})`);
  void p;
  return out;
}
const sunday = (day) => shift(day, -new Date(day + 'T12:00:00Z').getUTCDay());
/* the summary tab. Returns the matrix and where its blocks are (for the check that reads the evaluated cells back). */
export function summaryMatrix(rows, { today, at = '', warnings = {} } = {}) {
  const m = [], where = { periods: [], months: [], quarters: [], years: [], weeks: [], days: [], totals: {} };
  const W = SUM_HEADER.length, add = (a = []) => { m.push(a); return m.length; };
  const data = (label, from, to) => { const r = m.length + 1; add([label, from, to, ...sumRowFormulas(r).map(F)]); return r; };
  const totalRow = (label, a, b) => { const r = m.length + 1, cells = [label, '', '']; for (let i = 3; i < W; i++) cells.push(F(`=ROUND(SUM(${colLetter(i)}${a}:${colLetter(i)}${b}),2)`)); add(cells); return r; };
  add(['סיכום כספים · רווח, הכנסות והוצאות לפי תקופה', '', '', `עודכן: ${at}`]);
  add(['כל מספר כאן הוא נוסחה חיה על הלשונית "כספים". הכנסות כולל מע"מ ואחרי החזרים; רווח = הכנסות פחות מע"מ פחות הוצאות. שבוע = ראשון עד שבת. לא לערוך: הלשונית נכתבת מחדש אוטומטית.']);
  add([]);
  add(SUM_HEADER.slice());
  const t = 'TODAY()';
  const P = [['היום', `=${t}`, `=${t}`], ['אתמול', `=${t}-1`, `=${t}-1`], ['השבוע', `=${t}-WEEKDAY(${t})+1`, `=${t}-WEEKDAY(${t})+7`], ['שבוע שעבר', `=${t}-WEEKDAY(${t})-6`, `=${t}-WEEKDAY(${t})`],
    ['החודש', `=EOMONTH(${t},-1)+1`, `=EOMONTH(${t},0)`], ['חודש קודם', `=EOMONTH(${t},-2)+1`, `=EOMONTH(${t},-1)`], ['הרבעון', `=DATE(YEAR(${t}),INT((MONTH(${t})-1)/3)*3+1,1)`, `=EOMONTH(DATE(YEAR(${t}),INT((MONTH(${t})-1)/3)*3+1,1),2)`],
    ['השנה', `=DATE(YEAR(${t}),1,1)`, `=DATE(YEAR(${t}),12,31)`]];
  for (const [label, a, b] of P) where.periods.push({ label, row: data(label, { f: a, date: true }, { f: b, date: true }) });
  const days = [...new Set(rows.filter((r) => isDay(r.day)).map((r) => r.day))].sort(), first = PROFIT_FROM, lastDay = [today, days[days.length - 1] || today].sort().pop();
  where.totals.all = data('מאז ההתחלה', D(first), D('2999-12-31')); where.all = { from: first, to: '2999-12-31' }; where.periods.push({ label: 'מאז ההתחלה', row: where.totals.all });
  const block = (title) => { add([]); add([title]); add(SUM_HEADER.slice()); };
  block('לפי חודש');
  const months = []; for (let mo = first.slice(0, 7); mo <= lastDay.slice(0, 7);) { months.push(mo); const [y, k] = mo.split('-').map(Number); mo = k === 12 ? `${y + 1}-01` : `${y}-${String(k + 1).padStart(2, '0')}`; }
  for (const mo of months) where.months.push({ month: mo, from: mo + '-01', to: monthEnd(mo), row: data('חודש ' + mo, D(mo + '-01'), D(monthEnd(mo))) });
  where.totals.months = totalRow('סה"כ החודשים', where.months[0].row, where.months[where.months.length - 1].row);
  block('לפי רבעון');
  const quarters = [...new Set(months.map((mo) => `${mo.slice(0, 4)}-Q${Math.floor((Number(mo.slice(5)) - 1) / 3) + 1}`))];
  for (const q of quarters) { const y = q.slice(0, 4), k = Number(q.slice(6)), a = `${y}-${String(3 * k - 2).padStart(2, '0')}`, b = `${y}-${String(3 * k).padStart(2, '0')}`; where.quarters.push({ quarter: q, from: a + '-01', to: monthEnd(b), row: data('רבעון ' + k + ' · ' + y, D(a + '-01'), D(monthEnd(b))) }); }
  where.totals.quarters = totalRow('סה"כ הרבעונים', where.quarters[0].row, where.quarters[where.quarters.length - 1].row);
  block('לפי שנה');
  for (const y of [...new Set(months.map((mo) => mo.slice(0, 4)))]) where.years.push({ year: y, from: y + '-01-01', to: y + '-12-31', row: data('שנת ' + y, D(y + '-01-01'), D(y + '-12-31')) });
  where.totals.years = totalRow('סה"כ השנים', where.years[0].row, where.years[where.years.length - 1].row);
  block('לפי שבוע (ראשון עד שבת)');
  for (let w = sunday(first); w <= lastDay; w = shift(w, 7)) where.weeks.push({ week: w, from: w, to: shift(w, 6), row: data('שבוע ' + w.slice(8) + '/' + w.slice(5, 7), D(w), D(shift(w, 6))) });
  where.totals.weeks = totalRow('סה"כ השבועות', where.weeks[0].row, where.weeks[where.weeks.length - 1].row);
  block('לפי יום (ימים שיש בהם תנועה)');
  for (const d of days.length ? days : [today]) where.days.push({ day: d, from: d, to: d, row: data(d.slice(8) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4), D(d), D(d)) });
  where.totals.days = totalRow('סה"כ הימים', where.days[0].row, where.days[where.days.length - 1].row);

  /* the checks: every split of the same rows must give the same all-time figures */
  const pc = colLetter(7 + CAT_KEYS.length), dc = 'D', oc = colLetter(6 + CAT_KEYS.length), A = where.totals.all;
  add([]); add(['בדיקות (כל ההפרשים חייבים להיות 0.00)', '', '', 'הכנסות', 'הוצאות', 'רווח']);
  where.checks = [];
  for (const [label, key] of [['חודשים מול מאז ההתחלה', 'months'], ['רבעונים מול מאז ההתחלה', 'quarters'], ['שנים מול מאז ההתחלה', 'years'], ['שבועות מול מאז ההתחלה', 'weeks'], ['ימים מול מאז ההתחלה', 'days']]) {
    const r = where.totals[key]; where.checks.push({ label, row: add([label, '', '', F(`=ROUND(${dc}${r}-${dc}${A},2)`), F(`=ROUND(${oc}${r}-${oc}${A},2)`), F(`=ROUND(${pc}${r}-${pc}${A},2)`)]) });
  }
  const R = `'${ROWS_TAB}'!`, c = (k) => `${R}$${colLetter(COL[k])}$${FIRST_ROW}:$${colLetter(COL[k])}`;
  add([]); add(['כמה מהסכומים שנספרו אינם מגובים במספר מסמך', '', '', '₪']);
  where.unverified = [];
  for (const v of [V.metered, V.est, V.hand, V.internal]) where.unverified.push({ label: v, row: add([v, '', '', F(`=ROUND(SUMPRODUCT((${c('verified')}="${v}")*(${c('is_counted')}="כן")*ABS(${c('counted')})),2)`)]) });
  where.unverified_total = add(['סה"כ לא מגובה במסמך (נספר ברווח)', '', '', F(`=ROUND(SUM(D${where.unverified[0].row}:D${where.unverified[where.unverified.length - 1].row}),2)`)]);
  where.fx_diff = add(['הפרש שער · כרטיס מול שער יציג (₪)', '', '', F(`=ROUND(SUM(${c('fx_diff')}),2)`), F(`=COUNT(${c('card_ils')})`), 'מספר השורות שיש להן שורת כרטיס']);
  where.shared = add(['כלים משותפים · לא נוכה (₪)', '', '', F(`=ROUND(-SUM(${c('shared')}),2)`)]);
  add([]); add(['מסומנים · מוצגים ולא נספרו (ממתינים להחלטה)', '', '', '₪', 'שורות']);
  where.flags = [];
  for (const cat of [...new Set(rows.filter((r) => r.type === T.flag).map((r) => r.cat))].sort()) where.flags.push({ cat, row: add([cat, '', '', F(`=ROUND(SUMIFS(${c('full')},${c('type')},"${T.flag}",${c('cat')},"${cat.replace(/"/g, '""')}"),2)`), F(`=COUNTIFS(${c('type')},"${T.flag}",${c('cat')},"${cat.replace(/"/g, '""')}")`)]) });
  if (!where.flags.length) add(['אין שורות מסומנות']);
  add([]); add(['שיחות · מה שחויב (נספר) מול השימוש המדוד', 'מתאריך', 'עד תאריך', 'חויב ₪', 'שימוש מדוד ₪', 'הפרש ₪']);
  where.calls = [];
  for (const mo of months) { const r = m.length + 1; where.calls.push({ month: mo, row: add(['חודש ' + mo, D(mo + '-01'), D(monthEnd(mo)),
    F(`=ROUND(-SUMIFS(${c('counted')},${c('cat')},"${CAT.calls}",${c('day')},">="&$B${r},${c('day')},"<="&$C${r}),2)`), F(`=ROUND(-SUMIFS(${c('full')},${c('type')},"${T.info}",${c('day')},">="&$B${r},${c('day')},"<="&$C${r}),2)`), F(`=ROUND(D${r}-E${r},2)`)]) }); }
  add([]);
  const hs = warnings.hostess || [];
  add([hs.length ? `אזהרה · אירועים עם דיילות בלי עלות דיילת רשומה: ${hs.length} · שולם ₪${r2(hs.reduce((s, h) => s + h.paid_ils, 0))} על דיילות ולא נרשמה עלות, ולכן הרווח גבוה מהאמיתי` : 'דיילות: לכל אירוע ששולם עליו דיילות רשומה עלות']);
  if (hs.length) { add(['תאריך התשלום', 'אירוע', 'תאריך האירוע', 'שולם על דיילות ₪', 'עלות דיילת רשומה ₪']); for (const h of hs) add([D(h.day), [h.tok8, h.name].filter(Boolean).join(' · '), D(h.event_day), h.paid_ils, 0]); }
  return { matrix: m, where };
}

/* what the formulas of one summary row add up to, in code (the same rule: the "נספר ברווח" column between two dates) */
export function rangeSums(rows, from, to) {
  let rev = 0, vat = 0, shared = 0, n = 0; const cat = Object.fromEntries(CAT_KEYS.map((k) => [CAT[k], 0]));
  for (const r of rows) {
    if (!(r.day >= from && r.day <= to)) continue;
    if (r.type === T.in || r.type === T.refund) rev += cents(r.counted);
    if (r.vat !== '') vat += cents(r.vat);
    if (r.type === T.out && cat[r.cat] != null) cat[r.cat] -= cents(r.counted);
    shared -= cents(r.shared); if (r.is_counted === 'כן') n++;
  }
  const costs = CAT_KEYS.map((k) => cat[CAT[k]]), total = costs.reduce((t, c) => t + c, 0);
  return [rev, vat, rev - vat, ...costs, total, rev - vat - total, shared].map((c) => c / 100).concat(n);
}
/* (d): days, weeks, months, quarters and years of the same rows against the all-time figures → differences */
export function checkAdditive(rows, where) {
  const all = rangeSums(rows, where.all.from, where.all.to), diffs = [];
  for (const key of ['months', 'quarters', 'years', 'weeks', 'days']) {
    const sum = Array(all.length).fill(0);
    for (const w of where[key]) rangeSums(rows, w.from, w.to).forEach((v, i) => { sum[i] += cents(v); });
    sum.forEach((c, i) => { if (i < all.length - 1 && c !== cents(all[i])) diffs.push({ what: `sum of ${key} · ${SUM_HEADER[i + 3]}`, parts: c / 100, all_time: all[i] }); });
  }
  return diffs;
}

/* cells → the Sheets API. Text is always a stringValue (a client's name can never become a formula). */
const BOLD = { textFormat: { bold: true } }, MONEY = { numberFormat: { type: 'NUMBER', pattern: '#,##0.00' } }, DATE = { numberFormat: { type: 'DATE', pattern: 'dd/mm/yyyy' } };
export function apiCell(c, { bold = false } = {}) {
  const fmt = bold ? { ...BOLD } : {};
  if (c === '' || c == null) return bold ? { userEnteredFormat: fmt } : {};
  if (typeof c === 'number') return { userEnteredValue: { numberValue: c }, userEnteredFormat: { ...fmt, ...MONEY } };
  if (typeof c === 'string') return { userEnteredValue: { stringValue: c }, ...(bold ? { userEnteredFormat: fmt } : {}) };
  if (c.d) return { userEnteredValue: { numberValue: daySerial(c.d) }, userEnteredFormat: { ...fmt, ...DATE } };
  if (c.f) return { userEnteredValue: { formulaValue: c.f }, userEnteredFormat: { ...fmt, ...(c.date ? DATE : /^=COUNT/.test(c.f) ? { numberFormat: { type: 'NUMBER', pattern: '0' } } : MONEY) } };
  if (c.n != null) return { userEnteredValue: { numberValue: Number(c.n) }, userEnteredFormat: { ...fmt, numberFormat: { type: 'NUMBER', pattern: c.p || '0.00' } } };
  return {};
}
/* the same cell as a plain value (what values.update with USER_ENTERED takes): used by the preview and the staging replay */
export const plainCell = (c) => (c === '' || c == null ? '' : typeof c === 'object' ? (c.d ? daySerial(c.d) : c.f ? c.f : c.n != null ? Number(c.n) : '') : c);
export function tabRequests(sheetId, matrix, { frozen = 0, cols, boldRows = [] } = {}) {
  const width = cols || Math.max(...matrix.map((r) => r.length), 1), bold = new Set(boldRows);
  return [
    { updateSheetProperties: { properties: { sheetId, gridProperties: { rowCount: Math.max(matrix.length + 20, 60), columnCount: Math.max(width, 6), frozenRowCount: frozen } }, fields: 'gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount' } },
    { updateCells: { range: { sheetId }, fields: 'userEnteredValue,userEnteredFormat' } },
    { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: matrix.map((r, i) => ({ values: Array.from({ length: width }, (_, j) => apiCell(r[j], { bold: bold.has(i) })) })), fields: 'userEnteredValue,userEnteredFormat.numberFormat,userEnteredFormat.textFormat' } },
  ];
}

/* the evaluated cells of the summary tab (read back from Google) against the profit calculation → differences */
export function compareSheet(values, where, rep) {
  const diffs = [], cell = (row, col) => { const v = (values[row - 1] || [])[col]; return typeof v === 'number' ? v : Number(String(v == null ? '' : v).replace(/,/g, '')); };
  const eq = (what, got, want) => { if (!Number.isFinite(got) || cents(got) !== cents(want)) diffs.push({ what, sheet: Number.isFinite(got) ? r2(got) : String(got), profit: r2(want) }); };
  const oc = 6 + CAT_KEYS.length, pc = oc + 1, qc = oc + 2;
  for (const w of where.months) {
    const m = rep.months.find((y) => y.month === w.month); if (!m) { eq(w.month + ' profit (a month the profit does not have)', cell(w.row, pc), 0); continue; }
    eq(w.month + ' revenue', cell(w.row, 3), m.revenue); eq(w.month + ' vat', cell(w.row, 4), m.vat); eq(w.month + ' net', cell(w.row, 5), m.net);
    CAT_KEYS.forEach((k, i) => eq(w.month + ' ' + k, cell(w.row, 6 + i), m.costs[k] || 0));
    eq(w.month + ' costs', cell(w.row, oc), m.costs.total); eq(w.month + ' profit', cell(w.row, pc), m.profit); eq(w.month + ' shared', cell(w.row, qc), m.shared_total);
  }
  const A = where.totals.all;
  eq('all time revenue', cell(A, 3), rep.total.revenue); eq('all time vat', cell(A, 4), rep.total.vat); eq('all time costs', cell(A, oc), rep.total.costs); eq('all time profit', cell(A, pc), rep.total.profit);
  for (const key of ['months', 'quarters', 'years', 'weeks', 'days']) for (const [name, col] of [['revenue', 3], ['costs', oc], ['profit', pc]]) eq(`sum of ${key} ${name} = all time`, cell(where.totals[key], col), cell(A, col));
  for (const c of where.checks || []) for (const col of [3, 4, 5]) eq('check row "' + c.label + '"', cell(c.row, col), 0);
  return diffs;
}

/* ══ §3 I/O ════════════════════════════════════════════════════════════════ */
export async function booksOn(env) {
  try { const v = env.RATE ? await env.RATE.get('cfg:books_tab') : null; if (!v) return false; const j = jp(v); return (j && typeof j === 'object' ? j.value : v) === 'on'; } catch { return false; }
}
export async function booksDirty(env) { try { if (env.RATE) await env.RATE.put('books:dirty', String(Date.now()), { expirationTtl: 7 * 86400 }); } catch {} }
export async function loadNotes(env) { const n = env.RATE ? jp(await env.RATE.get('books:notes').catch(() => null)) : null; return { flags: Array.isArray(n && n.flags) ? n.flags : [], cards: (n && n.cards && typeof n.cards === 'object' && n.cards) || {} }; }
export function cleanNotes(n) {
  const s = (v, k) => String(v == null ? '' : v).slice(0, k), flags = [];
  for (const f of Array.isArray(n && n.flags) ? n.flags : []) { if (!f || !isDay(f.day) || !f.id || !(Number(f.amount) > 0 || Number(f.ils) > 0)) return { error: 'bad-flag', flag: f && f.id };
    flags.push({ id: s(f.id, 60), day: f.day, cat: s(f.cat, 60), vendor: s(f.vendor, 60), desc: s(f.desc, 200), doc: s(f.doc, 80), currency: s(f.currency || 'ILS', 3).toUpperCase(), amount: Number(f.amount) || 0, ...(f.ils != null ? { ils: Number(f.ils) } : {}), card: String(f.card || '').replace(/\D/g, '').slice(-4), note: s(f.note, 200), ...(f.income ? { income: true } : {}) }); }
  if (new Set(flags.map((f) => f.id)).size !== flags.length) return { error: 'duplicate-flag-id' };
  const cards = {};
  for (const [doc, c] of Object.entries((n && n.cards) || {})) { const last4 = String((c && c.last4) || '').replace(/\D/g, '').slice(-4); if (!last4 && !(Number(c && c.ils) > 0)) continue; cards[s(doc, 80)] = { ...(last4 ? { last4 } : {}), ...(Number(c.ils) > 0 ? { ils: Number(c.ils) } : {}) }; }
  return { flags, cards };
}

/* Meta's spend per day and campaign for the months of the report (the read the campaign page makes). null = not read. */
export async function loadAdsDaily(env, d, from, to) {
  if (!d || !d.metaAds) return null;
  const acct = d.adAccount || AD_ACCOUNT;
  const range = encodeURIComponent(JSON.stringify({ since: from, until: to })), out = {};
  let path = `/${acct}/insights?level=campaign&time_increment=1&time_range=${range}&fields=campaign_id,campaign_name,spend,date_start&limit=500`;
  for (let page = 0; path && page < 8; page++) {
    const r = await d.metaAds(env, path, 'GET').catch(() => null);
    if (!r || !r.ok || !r.data || !Array.isArray(r.data.data)) return null;
    for (const a of r.data.data) { const day = String(a.date_start || ''), ils = Number(a.spend) || 0; if (!isDay(day) || !(ils > 0)) continue; (out[day.slice(0, 7)] = out[day.slice(0, 7)] || []).push({ day, id: String(a.campaign_id || ''), name: String(a.campaign_name || ''), ils }); }
    const after = r.data.paging && r.data.paging.next && r.data.paging.cursors && r.data.paging.cursors.after;
    if (r.data.paging && r.data.paging.next && !after) return null;      /* more pages and no cursor: not a whole read */
    path = after ? path.replace(/&after=[^&]*/, '') + '&after=' + encodeURIComponent(after) : '';
    if (page === 7 && path) return null;
  }
  return out;
}

/* everything one build needs, read once. → { ok, rows, tot, rep, checks, diffs, warnings, tabs, where, at, today } */
export async function buildBooks(env, d, { fresh = true } = {}) {
  const x = await profitInputs(env, d, { fresh });
  const rep = profitReport({ entries: x.entries, refunds: x.refunds, costs: x.costs, fx: x.fx, actual: x.actual, share: x.share, today: x.today, flags: x.flags });
  const kv = async (k) => (env.RATE ? jp(await env.RATE.get(k).catch(() => null)) : null);
  const tokens = Object.fromEntries((x.events || []).map((e) => [e.tok8, e.token]));
  const addonInv = {};
  await Promise.all((x.entries || []).filter((e) => e.source === 'grow' && e.lines && e.lines[0] && e.lines[0].kind !== 'package').map(async (e) => {
    const t = tokens[x.tokOf(e)]; if (!t) return; const inv = await kv(`invoice:${t}:${e.ref}`); const n = inv && (inv.number || inv.num); if (n) addonInv[String(e.ref)] = String(n); }));
  const md = await kv('morningdocs'), notes = await loadNotes(env);
  const usage = {};
  if (d && d.kvPrefix && rep.months.some((m) => m.lines.some((l) => l.line === 'calls' && String(l.source || '').startsWith('receipt:')))) {
    const [sh, sm] = await Promise.all([d.kvPrefix(env, 'shircost:').catch(() => ({})), d.kvPrefix(env, 'smscost:').catch(() => ({}))]);
    usage.retell = Object.fromEntries(Object.entries(sh || {}).map(([k, v]) => [k.replace(/^shircost:/, ''), (Number(v) || 0) / 100]));
    usage.telnyx = Object.fromEntries(Object.entries(sm || {}).map(([k, v]) => [k.replace(/^smscost:/, ''), (Number(v) || 0) / 100]));
  }
  const adsDaily = rep.months.some((m) => m.lines.some((l) => l.line === 'ads' && String(l.source || '').startsWith('meta-insights'))) ? await loadAdsDaily(env, d, PROFIT_FROM, x.today).catch(() => null) : null;
  const { rows, warnings } = buildRows(x, rep, { morningDocs: md && Array.isArray(md.docs) ? md.docs : null, addonInv, adsDaily, usage, notes });
  const tot = totals(rows), checks = checkRows(rows), diffs = compareToProfit(tot, rep);
  const at = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(new Date());
  const sum = summaryMatrix(rows, { today: x.today, at, warnings });
  const cut = !!(x.flags && x.flags.truncated);
  const additive = checkAdditive(rows, sum.where);
  return { ok: !diffs.length && !additive.length && !checks.dup_ids.length && !checks.dup_docs.length && !checks.no_doc_unmarked.length && !cut, payments_read_cut: cut, additive, at, today: x.today, rows, tot, checks, diffs, warnings, where: sum.where,
    tabs: { rows: rowsMatrix(rows, { at }), summary: sum.matrix },
    profit: { months: rep.months.map((m) => ({ month: m.month, revenue: m.revenue, vat: m.vat, net: m.net, costs: m.costs, profit: m.profit, shared_total: m.shared_total })), total: rep.total }, sources: x.sources };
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
/* the two tabs: found by the ids this module kept, created when missing. A tab of the same name that this module did not
   create is never written over (adopt: true takes it, on the owner's word). */
export async function ensureTabs(env, { adopt = false, fetcher = fetch } = {}) {
  const book = bookId(env), meta = await proxy(env, `spreadsheets/${book}`, { q: [['fields', 'sheets.properties']] }, fetcher);
  if (!meta || !Array.isArray(meta.sheets)) return { error: env.BRAIN_HOOK ? 'sheet-not-readable' : 'no-sheet-hook' };
  const kept = (env.RATE ? jp(await env.RATE.get('books:sids').catch(() => null)) : null) || {}, out = {}, add = [];
  for (const [key, title] of [['rows', ROWS_TAB], ['summary', SUM_TAB]]) {
    const hit = meta.sheets.find((s) => s.properties && s.properties.title === title);
    if (hit && kept[key] !== hit.properties.sheetId && !adopt) return { error: 'tab-exists-not-ours', tab: title };
    if (hit) out[key] = hit.properties.sheetId; else add.push([key, title]);
  }
  if (add.length) {
    const res = await proxy(env, `spreadsheets/${book}:batchUpdate`, { method: 'POST', payload: { requests: add.map(([, title]) => ({ addSheet: { properties: { title, rightToLeft: true, tabColor: { red: 0.06, green: 0.3, blue: 0.21 } } } })) } }, fetcher);
    if (!res || !Array.isArray(res.replies)) return { error: 'tab-not-created' };
    add.forEach(([key], i) => { out[key] = res.replies[i] && res.replies[i].addSheet && res.replies[i].addSheet.properties.sheetId; });
    if (add.some(([key]) => out[key] == null)) return { error: 'tab-not-created' };
  }
  if (env.RATE) await env.RATE.put('books:sids', JSON.stringify(out)).catch(() => {});
  return out;
}
export async function writeBooks(env, d, { adopt = false, fetcher = fetch } = {}) {
  const b = await buildBooks(env, d, { fresh: true });
  if (!b.ok) return { ok: false, error: b.payments_read_cut ? 'payments-read-cut' : 'build-not-clean', diffs: b.diffs, additive: b.additive, checks: b.checks };
  const ids = await ensureTabs(env, { adopt, fetcher }); if (ids.error) return { ok: false, ...ids };
  const book = bookId(env), heads = (m) => m.map((r, i) => (r.length && r.every((c, j) => typeof c === 'string') && r.length >= 4 ? i : -1)).filter((i) => i >= 0);
  const requests = [...tabRequests(ids.rows, b.tabs.rows, { frozen: FIRST_ROW - 1, cols: HEADER.length, boldRows: [0, 2, ...b.tabs.rows.map((r, i) => (i > b.rows.length + 2 ? i : -1)).filter((i) => i >= 0)] }),
    ...tabRequests(ids.summary, b.tabs.summary, { frozen: 4, cols: SUM_HEADER.length, boldRows: [0, ...heads(b.tabs.summary)] })];
  const res = await proxy(env, `spreadsheets/${book}:batchUpdate`, { method: 'POST', payload: { requests } }, fetcher);
  if (!res || !Array.isArray(res.replies)) return { ok: false, error: 'sheet-write-failed' };
  const rec = { at: new Date().toISOString(), rows: b.rows.length, profit: b.tot.total.profit, where: b.where };
  if (env.RATE) { await env.RATE.put('books:last', JSON.stringify(rec)).catch(() => {}); await env.RATE.delete('books:dirty').catch(() => {}); }
  return { ok: true, rows: b.rows.length, total: b.tot.total, checks: b.checks };
}
/* read the summary tab's evaluated cells back and hold them against the profit calculation of this minute */
export async function verifyBooks(env, d, { fetcher = fetch } = {}) {
  const b = await buildBooks(env, d, { fresh: true });
  const got = await proxy(env, `spreadsheets/${bookId(env)}/values/${SUM_TAB}!A1:${colLetter(SUM_HEADER.length - 1)}${b.tabs.summary.length}`, { q: [['valueRenderOption', 'UNFORMATTED_VALUE']] }, fetcher);
  if (!got || !Array.isArray(got.values)) return { ok: false, error: env.BRAIN_HOOK ? 'sheet-not-readable' : 'no-sheet-hook' };
  const diffs = compareSheet(got.values, b.where, b.profit);
  /* the bottom line under the rows of the first tab: the same evaluated cells against the same profit */
  const r0 = FIRST_ROW + b.rows.length + 1, tot = (b.profit && b.profit.total) || {};
  const low = await proxy(env, `spreadsheets/${bookId(env)}/values/${ROWS_TAB}!${colLetter(COL.counted)}${r0}:${colLetter(COL.counted)}${r0 + 4}`, { q: [['valueRenderOption', 'UNFORMATTED_VALUE']] }, fetcher);
  const lowVals = (low && Array.isArray(low.values)) ? low.values : [];
  [['revenue', tot.revenue], ['vat', tot.vat], ['costs', tot.costs], ['profit', tot.profit], ['shared', tot.shared]].forEach(([k, want], i) => {
    const v = (lowVals[i] || [])[0];
    if (typeof v !== 'number' || Math.round(v * 100) !== Math.round((Number(want) || 0) * 100)) diffs.push({ what: `bottom line of the rows tab · ${k}`, sheet: v === undefined ? '' : v, profit: Number(want) || 0 });
  });
  return { ok: !diffs.length, diffs, rows: b.rows.length, note: diffs.length ? 'a difference right after a money change can be the tab waiting for its next write: write, then verify again' : undefined };
}
/* the automatic write: twice a day (force), and after a money change once the tab is 30 minutes old */
export async function booksTick(env, d, { force = false, fetcher = fetch } = {}) {
  if (!env.RATE || !(await booksOn(env))) return { idle: 'off' };
  if (!force) { const dirty = Number(await env.RATE.get('books:dirty').catch(() => 0)) || 0; if (!dirty) return { idle: 'clean' }; const last = jp(await env.RATE.get('books:last').catch(() => null)); if (last && Date.now() - Date.parse(last.at) < 30 * 60e3) return { idle: 'recent' }; }
  const out = await writeBooks(env, d, { fetcher }).catch((e) => ({ ok: false, error: String(e && e.message) }));
  if (!out.ok) { let n = 1; try { n = (Number(await env.RATE.get('books:fails')) || 0) + 1; await env.RATE.put('books:fails', String(n), { expirationTtl: 7 * 86400 }); } catch {}
    if ((n === 3 || n % 12 === 0) && d && d.alert) await d.alert(env, 'גיליון כספים', `הכתיבה ללשונית "${ROWS_TAB}" נכשלה ${n} פעמים ברצף. הנתונים עצמם תקינים בדף הכספים; הלשונית תיכתב שוב בריצה הבאה.`, String(out.error || ''), { key: 'books_tab_fail', sev: 'P2' }).catch(() => {}); }
  else await env.RATE.delete('books:fails').catch(() => {});
  return out;
}

/* POST /api/books {admin_key, action}
     status                 the switch and the last write
     preview                the rows, the sums, the checks and the two tabs as plain cells. Writes nothing.
     write {confirm:"books"}  rewrite the two tabs now (adopt:true takes over a tab of the same name)
     verify                 read the summary tab back from Google and compare it to the profit calculation
     on / off               the automatic write
     notes-get / notes-set {notes}   the flagged rows and the cards (replaces the whole list) */
export async function booksAction(env, b, d) {
  const action = String((b && b.action) || 'status');
  if (action === 'status') return { ok: true, on: await booksOn(env), tabs: [ROWS_TAB, SUM_TAB], last: env.RATE ? jp(await env.RATE.get('books:last').catch(() => null)) : null, dirty: !!(env.RATE && await env.RATE.get('books:dirty').catch(() => null)), fails: Number(env.RATE && await env.RATE.get('books:fails').catch(() => 0)) || 0 };
  if (action === 'on' || action === 'off') { await env.RATE.put('cfg:books_tab', JSON.stringify({ value: action })); return { ok: true, on: action === 'on' }; }
  if (action === 'notes-get') return { ok: true, notes: await loadNotes(env) };
  if (action === 'notes-set') { const n = cleanNotes(b.notes); if (n.error) return { ok: false, ...n }; await env.RATE.put('books:notes', JSON.stringify(n)); await booksDirty(env); return { ok: true, flags: n.flags.length, cards: Object.keys(n.cards).length }; }
  if (action === 'preview') {
    const x = await buildBooks(env, d, { fresh: b.fresh !== false });
    const plain = (m) => m.map((r) => r.map(plainCell));
    return { ok: x.ok, at: x.at, today: x.today, payments_read_cut: x.payments_read_cut, total: x.tot.total, months: x.tot.months, profit: x.profit, diffs: x.diffs, additive: x.additive, checks: x.checks, warnings: x.warnings, where: x.where, sources: x.sources,
      rows: b.rows === false ? undefined : x.rows, tabs: b.tabs ? { rows: plain(x.tabs.rows), summary: plain(x.tabs.summary) } : undefined };
  }
  if (action === 'write') { if (String(b.confirm || '') !== 'books') return { ok: false, error: 'confirm-required', confirm: 'books' }; return writeBooks(env, d, { adopt: b.adopt === true }); }
  if (action === 'verify') return verifyBooks(env, d);
  return { ok: false, error: 'unknown-action', actions: ['status', 'preview', 'write', 'verify', 'on', 'off', 'notes-get', 'notes-set'] };
}
