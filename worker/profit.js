/* profit.js — the ONE calculation of ishur's profit per month (22/12/2026, Richard).
   Every surface that shows profit calls profitReport() here: the ops finance screen and the MCP
   finance tool (/api/ops/finance), the periodic report, the per-event profit and /api/cost-log.
   Pure: no KV, no network. ops-money.js (buildProfit) gathers the rows and hands them in.

   Richard's rules:
   · counted from 2026-09-01.
   · prices include 18% VAT: vat = gross × 18/118; profit is taken from the revenue without VAT.
   · Grow fee BEFORE VAT: card / Apple Pay / Google Pay 1.4% + ₪1.20, Bit 1.7% + ₪1.20, bank transfer ₪1.00.
     A fee read off Grow's own report wins over the tariff. A payment that did not go through Grow has no fee.
   · USD rows use the Bank of Israel rate of their own day; the flat rate is only a labelled fallback.
   · only ishur costs reduce the profit. Shared tools are listed below it and never deducted:
     Anthropic (shown from 2026-10 only), Monday, the part of Make that is not ishur, Cloudflare's base fee.
   · a fixed (recurring / manual) line counts only when that vendor has no real receipt in that month.
   · a failed charge is never a cost. A line with no real bill behind it is labelled unverified. */

export const PROFIT_FROM = '2026-09-01';
export const VAT_PCT = 18;
export const FX_FALLBACK = 3.7;
export const FEE_RULES = { card: { pct: 1.4, fixed: 1.2 }, bit: { pct: 1.7, fixed: 1.2 }, transfer: { pct: 0, fixed: 1 }, direct: { pct: 0, fixed: 0 } };
/* ishur = the part of the vendor's bill that is ishur's cost; the rest is a shared tool */
export const TOOLS = {
  make: { name: 'Make', ishur: 0.91 },            /* org "Richard Main" only (vendorexp.normRow drops other orgs); ishur ≈ 91% of its credits */
  anthropic: { name: 'Anthropic', ishur: 0, from: '2026-10' },
  monday: { name: 'Monday', ishur: 0 },
  cloudflare: { name: 'Cloudflare', ishur: 1, base_usd: 5 },   /* the $5 Workers base fee is shared; usage above it is ishur */
  retell: { name: 'Retell', ishur: 1 },
  telnyx: { name: 'Telnyx', ishur: 1 },
};
const ALIASES = [['make', /\bmake\b|celonis|מייק/i], ['cloudflare', /cloudflare|cf_workers|קלאוד\s*פלייר|קלאודפלייר/i], ['monday', /monday|מאנדיי|מנדיי/i],
  ['anthropic', /anthropic|claude|אנתרופיק|קלוד/i], ['retell', /retell|ריטל/i], ['telnyx', /telnyx|טלניקס/i]];
export const vendorOf = (name) => { const s = String(name || ''); const a = ALIASES.find((x) => x[1].test(s)); return a ? a[0] : ''; };
export const COST_LINES = ['wa', 'calls', 'ads', 'hostess', 'event', 'fixed', 'manual'];
/* 22/12 (Richard): a cost typed on an event (evextra:<tok8>, /api/event-cost) lowers the profit of the month of its day.
   ₪ as typed, no exchange rate. Hostess pay is already counted from the assignments, so a typed row that names a hostess
   (דייל…) on an event that has assignment pay is the same money: it counts only for the part ABOVE that event's assignment
   pay (rows taken oldest first). The covered part is listed in `ignored` with why 'hostess-in-assignments'.
   extras: [{tok8, id, label, ils, day}]. assigned: {tok8: ₪ of the counted assignments}. */
export const isHostessLabel = (s) => /דייל|hostess/i.test(String(s || ''));
export function eventCostRows(extras = [], assigned = {}) {
  const left = {}, out = [];
  const rows = (extras || []).filter((x) => x && Number(x.ils) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(x.day || ''))).slice().sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.id || '').localeCompare(String(b.id || '')));
  for (const x of rows) {
    const t = String(x.tok8 || ''), ils = r2(x.ils), base = { line: 'event', name: String(x.label || 'עלות אירוע'), day: String(x.day), tok8: t, verified: false, source: 'event-cost' };
    let cover = 0;
    if (isHostessLabel(x.label) && t) { if (left[t] == null) left[t] = Number(assigned[t]) || 0; cover = r2(Math.min(ils, left[t])); left[t] = r2(left[t] - cover); }
    if (ils - cover > 0.004) out.push({ ...base, ils: r2(ils - cover) });
    if (cover > 0.004) out.push({ ...base, ils: cover, covered: true });
  }
  return out;
}

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
/* 29/12 the hostess pay of each event, from the two places it is kept. asg: the assignment rows with a typed `pay`
   (hostess_assignments). shifts: the pay-clock shifts of the pay screen (hostess-pay.js readShifts: {tok8, phone, date, hours, mode, rate, amount}).
   An event with assignment pay keeps it and its shifts are not added (the same money).
   Richard 29/12: a shift of Richard or Shalev (`own` phones) costs nothing, the whole sum is profit. Any other hostess is paid by the
   hour (her own rate, else HOSTESS_HOUR) plus HOSTESS_TRAVEL per shift; a sum typed per event is the whole pay as typed.
   A shift paid by the hour with no hours yet is not a cost of 0: the event is listed in `missing`, and its line carries no %. */
export const HOSTESS_HOUR = 50, HOSTESS_TRAVEL = 50;
export function shiftPay(s, { hour = HOSTESS_HOUR, travel = HOSTESS_TRAVEL } = {}) {
  const rate = Number(s && s.rate) || 0;
  if (s && s.mode === 'event' && rate > 0) return r2(rate);
  const h = Number(s && s.hours) || 0; if (!(h > 0)) return null;
  return r2(h * (rate > 0 ? rate : hour) + travel);
}
export function hostessCosts(asg = [], shifts = [], { from = PROFIT_FROM, own = [], hour = HOSTESS_HOUR, travel = HOSTESS_TRAVEL } = {}) {
  const byTok = {}, rows = [], missing = {}, alcohol = {}, fromAsg = new Set(), mine = new Set((own || []).map((p) => String(p || '').replace(/\D/g, '').slice(-9)).filter(Boolean));
  for (const a of asg || []) {
    const p = Number(a && a.pay) || 0; if (!p || a.status === 'proposed' || !a.date || String(a.date) < from) continue;
    const t8 = String(a.event_token || '').slice(0, 8); byTok[t8] = r2((byTok[t8] || 0) + p); fromAsg.add(t8);
    rows.push({ line: 'hostess', name: 'דיילות', day: String(a.date).slice(0, 10), ils: p, tok8: t8, verified: true, source: 'assignments' });
  }
  for (const s of shifts || []) {
    const t8 = String((s && s.tok8) || ''); if (!t8 || fromAsg.has(t8) || !s.date || String(s.date) < from) continue;
    if (mine.has(String(s.phone || '').replace(/\D/g, '').slice(-9))) continue;   /* the owners work their own events unpaid */
    const p = shiftPay(s, { hour, travel }); if (p == null) { missing[t8] = (missing[t8] || 0) + 1; continue; }
    byTok[t8] = r2((byTok[t8] || 0) + p);
    /* 29/12 ניהול אלכוהול (alcohol.js): the one alcohol hostess is a hostess cost like any other (same line, same rule, counted once);
       her shift carries role 'alcohol', so the event's row can show what the add-on cost */
    if (s.role === 'alcohol') alcohol[t8] = r2((alcohol[t8] || 0) + p);
    rows.push({ line: 'hostess', name: 'דיילות', day: String(s.date).slice(0, 10), ils: p, tok8: t8, verified: true, source: 'shifts' });
  }
  return { byTok, rows, missing, alcohol };
}
/* 29/12 the income of the alcohol add-on per event: the payment lines ops-money.js classifyPay marks `alcohol`. These ₪ are already
   inside the revenue (an add-on payment, or a part of the package payment): this only names them, it never adds them a second time.
   tokOf: the same payment → event matcher the fee uses. */
export function alcoholIncome(entries = [], tokOf = null) {
  const out = {};
  for (const e of entries || []) { const t = (e && e.tok8) || (tokOf ? tokOf(e) : '') || ''; if (!t) continue; for (const l of e.lines || []) if (l && l.alcohol) out[t] = r2((out[t] || 0) + (Number(l.ils) || 0)); }
  return out;
}

export const vatIn = (gross) => r2((Number(gross) || 0) * VAT_PCT / (100 + VAT_PCT));

export function payMethod(e) {
  const ref = String((e && (e.source === 'grow' ? e.ref : e.grow_ref)) || '');
  if (!e || (e.source !== 'grow' && !ref)) return 'direct';
  const m = String(e.method || '');
  if (/העברה|transfer/i.test(m)) return 'transfer';
  if (/bit|ביט/i.test(m) || /^1[5-9]\d{7}$/.test(ref)) return 'bit';
  return 'card';
}
/* the clearing fee of one payment, before VAT */
export function feeExVat(e, { rules = FEE_RULES, actual = {} } = {}) {
  const method = payMethod(e), ref = String((e.source === 'grow' ? e.ref : e.grow_ref) || '');
  if (method === 'direct') return { ils: 0, method, actual: true };
  if (ref && actual && actual[ref] != null) return { ils: r2(actual[ref]), method, actual: true };
  const r = rules[method] || rules.card;
  return { ils: r2((Number(e.sum) || 0) * r.pct / 100 + r.fixed), method, actual: false };
}
/* fx: { 'YYYY-MM-DD': rate }. A day with no published rate (Friday, Saturday, holiday) takes the last one before it. */
export function fxTable(fx) {
  const days = Object.keys(fx || {}).filter((k) => Number(fx[k]) > 0).sort();
  return (day) => {
    let lo = 0, hi = days.length - 1, hit = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (days[mid] <= day) { hit = mid; lo = mid + 1; } else hi = mid - 1; }
    return hit < 0 ? { rate: FX_FALLBACK, fallback: true } : { rate: Number(fx[days[hit]]), day: days[hit] };
  };
}
const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; };
export function monthsFrom(from, to) { const out = []; let m = from.slice(0, 7); while (m <= to.slice(0, 7)) { out.push(m); const [y, mo] = m.split('-').map(Number); m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; } return out; }

/* One month. entries: revenue entries of ops-money.revenueEntries ({day, sum, ref, source, method, grow_ref}).
   refunds: [{day, amount_ils}]. costs: [{line, name, day, ils | usd, vendor?, receipt?, recurring?, failed?, verified?, source?}]. */
export function monthProfit({ month, entries = [], refunds = [], costs = [], fx = null, actual = {}, share = {}, today = '', flags = {} }) {
  const rate = typeof fx === 'function' ? fx : fxTable(fx);
  const inM = (d) => String(d || '').slice(0, 7) === month;
  let revenue = 0, fees = 0, payments = 0, feeEst = 0; const byMethod = {};
  for (const e of entries) {
    if (!inM(e.day)) continue;
    const f = feeExVat(e, { actual });
    revenue += Number(e.sum) || 0; fees += f.ils; payments++; if (!f.actual) feeEst++;
    const b = (byMethod[f.method] = byMethod[f.method] || { payments: 0, sum: 0, fee: 0 }); b.payments++; b.sum = r2(b.sum + (Number(e.sum) || 0)); b.fee = r2(b.fee + f.ils);
  }
  const refunded = r2(refunds.filter((x) => inM(x.day)).reduce((t, x) => t + (Number(x.amount_ils) || 0), 0));
  revenue = r2(revenue - refunded);
  const vat = vatIn(revenue), net = r2(revenue - vat);

  const rows = [], ignored = [], fxUsed = { min: null, max: null, fallback: false };
  for (const c of costs) {
    if (!inM(c.day)) continue;
    if (c.failed) { ignored.push({ name: c.name, why: 'failed-charge' }); continue; }
    if (c.covered) { ignored.push({ name: c.name, ils: r2(c.ils), why: 'hostess-in-assignments' }); continue; }
    let ils = Number(c.ils) || 0, usd, fxr;
    if (c.usd != null) { const q = rate(c.day); usd = Number(c.usd) || 0; fxr = q.rate; ils = usd * q.rate; if (q.fallback) fxUsed.fallback = true; fxUsed.min = fxUsed.min == null ? q.rate : Math.min(fxUsed.min, q.rate); fxUsed.max = fxUsed.max == null ? q.rate : Math.max(fxUsed.max, q.rate); }
    if (!(ils > 0)) continue;
    rows.push({ ...c, vendor: c.vendor || vendorOf(c.name), ils, usd, fx: fxr });
  }
  /* a fixed line stands only when the vendor sent no real receipt this month */
  const receipted = new Set(rows.filter((x) => x.receipt && x.vendor).map((x) => x.vendor));
  const kept = [];
  for (const x of rows) {
    if (!x.receipt && x.vendor && receipted.has(x.vendor) && (x.line === 'fixed' || x.line === 'manual')) { ignored.push({ name: x.name, ils: r2(x.ils), why: 'receipt-exists' }); continue; }
    kept.push(x);
  }
  /* ishur's part against the shared part */
  const lines = [], shared = [];
  const cfBase = { left: 0 }; { const q = rate(monthEnd(month) < today || !today ? monthEnd(month) : today); cfBase.left = TOOLS.cloudflare.base_usd * q.rate; }
  for (const x of kept) {
    const t = TOOLS[x.vendor], out = { line: x.line, name: x.name, ils: r2(x.ils), verified: !!x.verified, source: x.source || '', ...(x.day ? { day: x.day } : {}),   /* day: the charge day, so the journal can place the line (22/12) */ ...(x.usd != null ? { usd: r2(x.usd), fx: x.fx } : {}), ...(x.vendor ? { vendor: x.vendor } : {}), ...(x.line === 'event' && x.tok8 ? { tok8: x.tok8 } : {}) };
    if (!t || (x.line !== 'fixed' && x.line !== 'manual')) { lines.push(out); continue; }
    if (t.from && month < t.from) { ignored.push({ name: x.name, ils: r2(x.ils), why: 'before-' + t.from }); continue; }
    let part = share && share[x.vendor] != null && x.vendor === 'make' ? Number(share[x.vendor]) : t.ishur, mine = x.ils * part;
    if (x.vendor === 'cloudflare') { const base = Math.min(mine, cfBase.left); cfBase.left -= base; mine -= base; }
    if (mine > 0.004) lines.push({ ...out, ils: r2(mine) });
    if (x.ils - mine > 0.004) shared.push({ name: out.name, vendor: x.vendor, ils: r2(x.ils - mine), verified: out.verified, ...(x.day ? { day: x.day } : {}), ...(out.source ? { source: out.source } : {}), ...(out.usd != null ? { usd: out.usd, fx: out.fx } : {}) });   /* 22/12 books.js: the shared part keeps its receipt, so one document is one row */
  }
  const c = Object.fromEntries(COST_LINES.map((k) => [k, r2(lines.filter((l) => l.line === k).reduce((t, l) => t + l.ils, 0))]));
  fees = r2(fees);
  const total = r2(fees + COST_LINES.reduce((t, k) => t + c[k], 0));
  const profit = r2(net - total);
  const gaps = (flags.gaps && flags.gaps[month]) || [], gapIls = r2(gaps.reduce((t, g) => t + Math.abs(Number(g.ils) || 0), 0));
  const why = [];
  if (!today || monthEnd(month) >= today) why.push('month-not-ended');
  if (feeEst) why.push('grow-report-missing');           /* fees by the tariff, not by Grow's own report */
  if (flags.truncated) why.push('payments-read-cut');
  if (fxUsed.fallback) why.push('fx-fallback');           /* a USD row priced by the flat rate: the Bank of Israel table was not read */
  if (flags.gaps == null) why.push('morning-not-checked'); else if (gapIls > 1) why.push('morning-gap');
  return { month, revenue, refunds: refunded, vat, net, payments, by_method: byMethod, fees, fees_estimated: feeEst,
    costs: { ...c, fees, total }, lines, profit, margin_pct: net > 0 ? Math.round(1000 * profit / net) / 10 : null,
    shared, shared_total: r2(shared.reduce((t, s) => t + s.ils, 0)),
    unverified: [...new Set(lines.filter((l) => !l.verified).map((l) => l.line === 'fixed' || l.line === 'manual' ? l.name : l.line))].filter((u) => u !== 'event'),   /* a typed event cost is a hand entry by design, not a missing source */
    ignored, fx: fxUsed, open: why.length > 0, open_why: why, gaps, gap_ils: gapIls };
}

export function profitReport(input) {
  const today = input.today || '', fx = fxTable(input.fx);
  const months = monthsFrom(PROFIT_FROM, today || PROFIT_FROM).map((month) => monthProfit({ ...input, month, fx }));
  const sum = (k) => r2(months.reduce((t, m) => t + (Number(m[k]) || 0), 0));
  return { from: PROFIT_FROM, to: today, vat_pct: VAT_PCT, fee_rules: FEE_RULES, months,
    total: { revenue: sum('revenue'), vat: sum('vat'), net: sum('net'), fees: sum('fees'), costs: r2(months.reduce((t, m) => t + m.costs.total, 0)), profit: sum('profit'), shared: sum('shared_total') },
    open_months: months.filter((m) => m.open).map((m) => m.month), alerts: months.filter((m) => m.gap_ils > 1).map((m) => ({ month: m.month, gap_ils: m.gap_ils, gaps: m.gaps })) };
}

/* the month in the shape the ops finance screen has always read (pnl rows) */
export function asPnl(m) {
  const gross = r2(m.net - m.costs.wa - m.costs.calls - m.costs.hostess - (m.costs.event || 0) - m.costs.fees);
  return { month: m.month, revenue: m.revenue, vat: m.vat, revenue_ex_vat: m.net,
    costs: { wa: m.costs.wa, calls: m.costs.calls, hostess: m.costs.hostess, fees: m.costs.fees, event: m.costs.event || 0, ads: m.costs.ads, fixed: m.costs.fixed, manual: m.costs.manual, total: m.costs.total },
    gross, net: m.profit, gross_margin_pct: m.net > 0 ? Math.round(1000 * gross / m.net) / 10 : null, margin_pct: m.margin_pct,
    shared: m.shared, shared_total: m.shared_total, open: m.open, open_why: m.open_why, unverified: m.unverified, fees_estimated: m.fees_estimated };
}

/* one event, by the same VAT rule. ev: {revenue (gross, net of refunds), fee, msgs_cost, calls_cost, hostess_pay, extra_cost}
   alcohol_income / alcohol_pay (29/12) ride along for the row: they are parts of revenue and hostess_pay, not added to either. */
export function eventLine(ev) {
  const revenue = r2(ev.revenue), vat = vatIn(revenue), net = r2(revenue - vat);
  const costs = r2((Number(ev.fee) || 0) + (Number(ev.msgs_cost) || 0) + (Number(ev.calls_cost) || 0) + (Number(ev.hostess_pay) || 0) + (Number(ev.extra_cost) || 0));
  const profit = r2(net - costs);
  return { ...ev, revenue, vat, net, margin: profit, profit, margin_pct: net > 0 && !ev.hostess_missing ? Math.round(1000 * profit / net) / 10 : null };   /* 29/12 no % while a hostess shift of the event has no pay yet */
}
/* events + what no event carries (ads, fixed costs, the WhatsApp/calls spend not tied to an event, income with no event) = the months */
export function eventView(events, report) {
  const rows = (events || []).map(eventLine), of = r2(rows.reduce((t, e) => t + e.profit, 0));
  return { events: rows, events_profit: of, unattributed: r2(report.total.profit - of), total_profit: report.total.profit };
}

/* Morning documents against payment rows, both ways, per month. docs: ishur income documents
   [{number, type, day, ils}] (320 invoice-receipt, 330 credit). entries/refunds as above. A document that a credit note
   cancelled in full needs no payment row. */
export const isIshurDoc = (d) => /אישורי הגעה|ishur/i.test(String((d && d.description) || ''));
export function morningGaps({ docs = [], entries = [], refunds = [], from = PROFIT_FROM, to = '9999' } = {}) {
  const out = {}; const M = (m) => (out[m] = out[m] || []);
  const months = new Set([...docs.map((d) => d.day.slice(0, 7)), ...entries.map((e) => e.day.slice(0, 7))]);
  for (const m of [...months].sort()) {
    if (m < from.slice(0, 7) || m > to.slice(0, 7)) continue;
    const inv = docs.filter((d) => d.type !== 330 && d.day.slice(0, 7) === m && d.ils > 0).map((d) => ({ ...d }));
    const credits = docs.filter((d) => d.type === 330 && d.day.slice(0, 7) === m).map((d) => ({ ...d }));
    const pays = entries.filter((e) => e.day.slice(0, 7) === m).map((e) => ({ ref: e.ref, day: e.day, ils: r2(e.sum) }));
    const take = (list, ils) => { const i = list.findIndex((x) => !x.used && Math.abs(x.ils - ils) < 0.01); if (i < 0) return null; list[i].used = true; return list[i]; };
    for (const d of inv) if (take(pays, d.ils)) d.used = true;
    /* what is left: a credit note first cancels an invoice that has no payment row, else it documents a refund */
    const refs = refunds.filter((x) => String(x.day).slice(0, 7) === m).map((x) => ({ ils: r2(x.amount_ils) }));
    for (const c of credits) { if (take(inv, c.ils)) { c.used = true; continue; } if (take(refs, c.ils)) c.used = true; }
    for (const d of inv) if (!d.used) M(m).push({ kind: 'invoice-without-payment', number: d.number, day: d.day, ils: d.ils });
    for (const p of pays) if (!p.used) M(m).push({ kind: 'payment-without-invoice', ref: p.ref, day: p.day, ils: p.ils });
    for (const c of credits) if (!c.used) M(m).push({ kind: 'credit-without-refund', number: c.number, day: c.day, ils: c.ils });
    if (!out[m]) out[m] = [];
  }
  return out;
}
