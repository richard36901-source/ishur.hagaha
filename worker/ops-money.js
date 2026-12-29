/* ============================================================================
   ishur.io · ops-money.js · Phase 4c of the ops center (03/11/2026)
   ----------------------------------------------------------------------------
   The four screens כספים / פרסום / תבניות / פידבקים. ops.js routes them:
     GET  /api/ops/finance?range=   revenue mix, P&L + margin per month, costs, invoices,
                                    per-event economics, cash view, MoM growth, cumulative
     POST /api/ops/finance          {set_manual:{month, vendor, ils}} → costman:<YYYY-MM>
     POST /api/ops/invoice-resend   {token, confirm} — re-sends an EXISTING invoice link (typed confirm,
                                    client hours only, template invoicetmpl); without confirm = preview
     GET  /api/ops/ads?range=       campaigns → ad sets → ads: spend, leads, CPL, ROAS; traffic; Shalev read-only
     GET  /api/ops/templates        every template on the 3 WABAs + per-template performance + pending age
     POST /api/ops/template-variant {waba, name, new_name, confirm} — copies a template's components under a
                                    new name and submits it to Meta (the same Graph POST meta-admin uses)
     GET  /api/ops/feedback         feedback list, per-event roll-up, average trend
   Every GET is cached in KV (RATE) for 5–10 min; ?fresh=1 bypasses.
   §1 pure (unit-tested in test/ops-money.test.mjs) · §2 I/O
   ========================================================================== */
import { rangeOf, bucketOf, clientHoursOpen } from './crm.js';
import { HOSTESS_PRICE, DESIGN_PRICE, alcoholPrice } from './paylink.js';
import { makeStore } from './store.js';
import { computeTemplateStats, compactRecord } from './template-stats.js';
import { readRefunds, refundByTok8 } from './refunds.js';   /* 16/12 refunds come off income */
import { loadVexp, loadShare, monthFixedItems, callTopups, rowIls, isCallVendor, rowCounted, chargeLabel } from './vendorexp.js';   /* 26/11 the real vendor charges */
import { PROFIT_FROM, profitReport, asPnl, eventView, eventLine, vendorOf, monthsFrom, feeExVat, eventCostRows, hostessCosts, isHostessLabel, alcoholIncome } from './profit.js';   /* 22/12 the one profit calculation */
import { loadFx, loadMetaWa, loadMetaAds, loadMorningCheck, runMorningCheck } from './profit-sources.js';
import { fxOf, fxInfo, NO_FX, BAKED_USD, FLAT_OTHER, FX_FALLBACK } from './fx.js';
import { readShifts } from './hostess-pay.js';
import { OWNER_PHONE } from './evlog.js';   /* 29/12 the pay-clock shifts are the hostess cost of an event */
import { callUsd } from './calls-log.js';   /* 22/12 every USD amount is priced by the Bank of Israel rate of its day */

/* 22/12: no longer a rate anyone multiplies by. It is only the labelled fallback of fx.js (the table could not be read),
   kept under the old name for the modules and scripts that import it as their default. */
export const USD_ILS = FX_FALLBACK;
export const SHALEV_CAMPAIGN = '120250670197650731';
export const WABAS = [
  { key: 'guests', waba: '1378764257421712', he: 'אורחים (שיר)' },
  { key: 'portfolio', waba: '2815615772154486', he: 'לקוחות · פורטפוליו' },
  { key: 'old', waba: '1060242146337688', he: 'לקוחות · 4499' },
];
export const MANUAL_VENDORS = ['cloudflare', 'monday', 'make', 'anthropic', 'telnyx', 'retell', 'other'];
const r2 = x => Math.round((Number(x) || 0) * 100) / 100;
const ilDay = ts => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts));
const num = v => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;

/* ══ §1 pure ═══════════════════════════════════════════════════════════════ */

/* one Grow IPN pay row → revenue lines by kind. A package payment that also carries hostesses or
   design is split at list price (HOSTESS_PRICE / DESIGN_PRICE): that split is an ESTIMATE. */
export const NOT_ISHUR = /תמיכה\s*חודשית|ריטיינר|retainer|אוטוסקייל|autoscale/i;
export function classifyPay(row, { parsePaidDesc = () => null } = {}) {
  if (!row || row.kind !== 'pay') return null;
  const f = (row.data && row.data.ipn) || {};
  const sum = num(f.paymentSum || f.sum || f.amount || f.transactionSum);
  if (!sum) return null;
  const desc = String(f.paymentDesc || f.description || f.productName || '');
  /* 26/11 Richard: the Grow account also takes AutoScale payments ("תמיכה חודשית" ₪295) — not ishur revenue */
  if (NOT_ISHUR.test(desc)) return null;
  const ref = String(f.asmachta || f.transactionId || f.transactionCode || row.id || '');
  const phone = String(f.payerPhone || f.phone || row.phone || '').replace(/\D/g, '').replace(/^0/, '972');
  const tokM = desc.match(/·\s*([0-9a-f]{8})\s*$/);
  const base = { day: ilDay(row.ts), at: Number(row.ts) || undefined, ref, phone, method: String(f.paymentType || f.paymentMethod || f.transactionType || ''), name: String(f.fullName || f.payerName || f.name || ''), desc: desc.slice(0, 80), sum, tok8: tokM ? tokM[1] : String(row.token || '').slice(0, 8) };
  /* 07/12: descriptions are "<what> · <detail> · <tok8>". Classify by the FIRST segment only: a detail such as
     "· 120 מוזמנים" on an add-on, or "תשלום נוסף: 100 מוזמנים נוספים · tok8" (manage-pay customDesc), was read as a
     package; "+ עיצוב הזמנה במתנה" (free design in a hostess bundle) took ₪ off the package as a design line. */
  const head = desc.split('·')[0].trim();
  const isAddon = /תוספת|שדרוג|הרחב|תשלום\s*נוסף/.test(head);
  const pkg = isAddon ? null : parsePaidDesc(head);
  const lines = [];
  if (pkg && /\d{2,4}\s*(?:מוזמנים|רשומות)/.test(head)) {
    let rest = sum;
    if (pkg.hostess) { const h = Math.min(rest, HOSTESS_PRICE[pkg.hostess] || HOSTESS_PRICE[2] || 0); if (h > 0) { lines.push({ kind: 'hostess', ils: h, estimated: true }); rest -= h; } }
    if (/עיצוב|design/i.test(desc) && !/עיצוב[^·+]*במתנה/.test(desc)) { const d = Math.min(rest, DESIGN_PRICE); if (d > 0) { lines.push({ kind: 'design', ils: d, estimated: true }); rest -= d; } }
    /* 29/12 ניהול אלכוהול bought with the package: its list price is named as an add-on line (an estimate, like the two above) */
    if (/ניהול אלכוהול/.test(desc)) { const a = Math.min(rest, alcoholPrice(!!pkg.hostess)); if (a > 0) { lines.push({ kind: 'addon', ils: a, estimated: true, alcohol: true }); rest -= a; } }
    lines.unshift({ kind: 'package', ils: r2(rest), estimated: lines.length > 0 });
  } else if (/^תוספת:\s*ניהול אלכוהול/.test(head)) lines.push({ kind: 'addon', ils: sum, estimated: false, alcohol: true });   /* 29/12 bought from the client board */
  else if (/דייל/.test(head)) lines.push({ kind: 'hostess', ils: sum, estimated: false });
  else if (/עיצוב|design/i.test(head)) lines.push({ kind: 'design', ils: sum, estimated: false });
  else lines.push({ kind: 'addon', ils: sum, estimated: false });
  return { ...base, lines };
}

/* sheet fallback: a paid event with no pay audit row (audit pay rows start 22/10) counts as a package */
/* 16/12 refunds: a cancelled event's sheet row is dropped whole (nothing is known about the money). When a refund IS recorded
   for it (refundedTok8), the row stays and the refund comes off on its own day: what was not given back remains income. */
export function revenueEntries(payRows, events = [], { parsePaidDesc, refundedTok8 = null } = {}) {
  const seen = new Set(), out = [];
  const byPhone = {}, pkgTok = new Set();   /* pkgTok: events whose PACKAGE payment is a Grow row here */
  for (const r of payRows || []) {
    const c = classifyPay(r, { parsePaidDesc }); if (!c || seen.has(c.ref)) continue; seen.add(c.ref);
    out.push({ ...c, source: 'grow' }); if (c.phone) byPhone[c.phone.slice(-9)] = true;
    if (c.tok8 && c.lines[0] && c.lines[0].kind === 'package') pkgTok.add(c.tok8);
  }
  for (const e of events) {
    if (!e.paid || (e.cancelled && !(refundedTok8 && refundedTok8.has(e.tok8))) || !e.paid_day || !e.sum) continue;
    /* a cancelled row kept only because of its refund must not be a second copy of the Grow payment (the payer's phone and the
       reference can both differ from the event's): the package of this very event already came in above */
    if (e.cancelled && pkgTok.has(e.tok8)) continue;
    /* 28/11: a demo event ("דמו …") marked paid by hand is not money; a real payment for it would be a Grow row above */
    if (/^\s*דמו(?:\s|$)/.test(String(e.client || '')) || /^\s*דמו(?:\s|$)/.test(String(e.name || ''))) continue;
    if (e.phone && byPhone[String(e.phone).replace(/\D/g, '').slice(-9)]) continue;
    /* 16/11: the payer's phone can differ from the event's (שרון, 03/11: ₪178 counted and her ₪99 row again) — the sheet keeps the Grow ref */
    if (e.ref && seen.has(e.ref)) continue;
    out.push({ day: e.paid_day, ref: 'sheet:' + e.tok8, phone: e.phone || '', name: e.name, desc: e.plan, sum: e.sum, tok8: e.tok8, lines: [{ kind: 'package', ils: e.sum, estimated: false }], source: 'sheet', grow_ref: /^\d{8,11}$/.test(String(e.ref || '')) ? e.ref : '' });   /* grow_ref: a real Grow reference (digits) → paid through Grow before the payment log existed, so it carried Grow's fee; a hand-opened event (BIT-…) did not */
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/* 16/11: payments read off Grow's own transaction screen (KV growtx = [{ref, day, sum, desc}]) for the months the
   payment log does not reach. Grow is the truth: a transaction already known by its ref is left alone; a sheet row
   that is the same payment (same Grow ref, or same day and sum) is replaced by it, keeping the client's name. */
export function mergeGrowTx(entries, growtx, { parsePaidDesc } = {}) {
  const out = (entries || []).slice(), refs = new Set(out.filter((e) => e.source === 'grow').map((e) => String(e.ref)));
  for (const g of growtx || []) {
    const ref = String(g.ref || ''); if (!ref || refs.has(ref) || !(Number(g.sum) > 0)) continue;
    const i = out.findIndex((e) => e.source === 'sheet' && (e.grow_ref === ref || (e.day === g.day && Number(e.sum) === Number(g.sum))));
    const old = i >= 0 ? out.splice(i, 1)[0] : null;
    const c = classifyPay({ kind: 'pay', ts: Date.parse(g.day + 'T12:00:00Z'), data: { ipn: { paymentSum: String(g.sum), paymentDesc: g.desc || '', asmachta: ref } } }, { parsePaidDesc });
    if (!c) continue;
    out.push({ ...c, day: g.day, name: (old && old.name) || g.name || '', tok8: (old && old.tok8) || c.tok8 || '', source: 'grow', from_screen: true });
    refs.add(ref);
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

export const REV_KINDS = ['package', 'addon', 'hostess', 'design'];
export function revenueSeries(entries, { from, to, group }, refunds = []) {
  const m = {};
  for (let d = from; d <= to; d = new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10)) { const k = bucketOf(d, group); m[k] = m[k] || { bucket: k, package: 0, addon: 0, hostess: 0, design: 0, total: 0, payments: 0 }; }
  for (const e of entries) {
    if (e.day < from || e.day > to) continue;
    const s = m[bucketOf(e.day, group)]; if (!s) continue;
    s.payments++;
    for (const l of e.lines) { s[l.kind] = r2(s[l.kind] + l.ils); s.total = r2(s.total + l.ils); }
  }
  /* 16/12: a refund comes off the total of its own day (the kinds stay what was sold) */
  for (const x of refunds || []) { if (!x || x.day < from || x.day > to) continue; const s = m[bucketOf(x.day, group)]; if (!s) continue; const a = Number(x.amount_ils) || 0; s.refunds = r2((s.refunds || 0) + a); s.total = r2(s.total - a); }
  return Object.values(m).sort((a, b) => a.bucket.localeCompare(b.bucket));
}

/* 16/11 (Richard): what the client pays INCLUDES VAT, so it is not ours. VAT on sales only; input VAT on
   expenses is deliberately not offset ("מע"מ עסקאות בלבד"). */
export const VAT_RATE = 0.18;
export const vatOf = (gross) => r2((Number(gross) || 0) * VAT_RATE / (1 + VAT_RATE));
/* Grow's clearing fee per payment. Grow's API and IPN carry no fee, so it is computed from the tariff kept in KV
   cfg:growfee = { card:{pct,fixed}, bit:{pct,fixed}, vat_on_fee:true } (calibrated against Grow's own screen).
   A payment that never went through Grow (a sheet row: Bit transfer straight to Richard) has no fee. */
export const methodKey = (m, ref = '') => (/bit|ביט|paybox|פייבוקס/i.test(String(m || '')) || /^1[5-9]\d{7}$/.test(String(ref || '')) ? 'bit' : 'card');   /* Grow's bit references are 9 digits starting 1 (17/18…), cards 53…, Apple Pay 50… (card rate) */
export function feeOf(entry, cfg, actual = null) {
  const ref = entry && (entry.source === 'grow' ? entry.ref : entry.grow_ref);
  if (!entry || (entry.source !== 'grow' && !ref)) return { ils: 0, known: true };
  /* Grow rounds the fee to the agora, then adds VAT on that rounded fee (199 → 3.99 + 0.72) */
  const withVat = (fee) => (cfg && cfg.vat_on_fee === false ? r2(fee) : r2(r2(fee) + r2(r2(fee) * VAT_RATE)));
  if (actual && actual[ref] != null) return { ils: withVat(Number(actual[ref])), known: true, actual: true };   /* read off Grow's own screen */
  const r = cfg && (cfg[methodKey(entry.method, ref)] || cfg.card);
  if (!r) return { ils: 0, known: false };
  const base = (Number(entry.sum) || 0) * (Number(r.pct) || 0) / 100 + (Number(r.fixed) || 0);
  return { ils: withVat(base), known: true };
}

/* P&L for one month. revenue is what clients paid (VAT included); vat is taken off first.
   variable = WhatsApp + calls + hostess pay + clearing fees + per-event costs; net also subtracts ads, fixed, manual vendors. */
export function pnlMonth({ month, revenue = 0, vat = 0, fees = 0, event_costs = 0, wa = 0, calls = 0, hostess = 0, ads = 0, fixed = 0, manual = 0 }) {
  const ex = r2(revenue - vat);
  const variable = r2(wa + calls + hostess + fees + event_costs);
  const gross = r2(ex - variable);
  const costs = r2(variable + ads + fixed + manual);
  const net = r2(ex - costs);
  return { month, revenue: r2(revenue), vat: r2(vat), revenue_ex_vat: ex,
    costs: { wa: r2(wa), calls: r2(calls), hostess: r2(hostess), fees: r2(fees), event: r2(event_costs), ads: r2(ads), fixed: r2(fixed), manual: r2(manual), total: costs },
    gross, net, gross_margin_pct: ex > 0 ? Math.round(1000 * gross / ex) / 10 : null, margin_pct: ex > 0 ? Math.round(1000 * net / ex) / 10 : null };
}

/* months[] (sorted) → growth vs previous month + running totals */
export function growth(months) {
  let cr = 0, cn = 0, prev = null;
  return months.map(p => {
    cr = r2(cr + p.revenue); cn = r2(cn + p.net);
    const g = prev && prev.revenue > 0 ? Math.round(1000 * (p.revenue - prev.revenue) / prev.revenue) / 10 : null;
    prev = p;
    return { month: p.month, revenue: p.revenue, net: p.net, mom_pct: g, cum_revenue: cr, cum_net: cn };
  });
}

export function monthsBetween(from, to) { const out = []; let m = from.slice(0, 7); while (m <= to.slice(0, 7)) { out.push(m); const [y, mo] = m.split('-').map(Number); m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; } return out; }

/* per event: revenue (sheet sum + matching add-on pay lines), messages, calls, hostess pay, margin.
   msgs = evcost (₪, all spend on the event) − calls from the audit: an estimate when evcost lags. */
/* what an event paid on top of its package (add-ons, hostess, design), from the Grow rows that name the event */
/* tokOf (23/12, Richard: an event that paid ₪353 in three payments showed ₪149): the same payment → event matcher the fee
   uses (the row's own event id, else its payment reference, else the payer's phone). Without it only a row that names its
   event counted, so the fee and the cost of a paid add-on reached the event and its income did not. */
export function addonByTok(entries, tokOf) {
  const extra = {};
  for (const e of entries || []) {
    if (e.source !== 'grow') continue;
    let t = e.tok8 || '';
    /* a row matched only by the payer's reference or phone counts when it is an add-on payment and nothing else: a package
       payment found that way is the event's own sum on the sheet (with the hostess / design split inside it), never added again */
    if (!t && tokOf && !(e.lines || []).some(l => l.kind === 'package')) t = tokOf(e) || '';
    if (t) for (const l of e.lines || []) if (l.kind !== 'package') extra[t] = r2((extra[t] || 0) + l.ils);
  }
  return extra;
}
/* addonIls (22/12): the add-ons from ALL the payment rows of the one calculation (buildProfit, from 2026-09). Without it they come
   from `entries`, which the finance screen cuts to its date range: an add-on older than the range would leave its event's line. */
export function eventEconomics(events, { entries = [], evcostIls = {}, callsIls = {}, hostessPay = {}, hostessMissing = {}, extraIls = {}, feeByTok = {}, vat = false, refundIls = {}, withCancelled = false, addonIls = null, alcohol = null } = {}) {
  const extra = addonIls || addonByTok(entries);
  /* withCancelled (22/12): the overview table also needs the paid events that were cancelled (Richard 05/12: a cancelled event with
     no refund still counts). They come marked `cancelled`; the default list, and every total built from it, stays without them. */
  return events.filter(e => e.paid && (withCancelled || !e.cancelled)).map(e => {
    const calls = r2(callsIls[e.tok8] || 0);
    const total = r2(evcostIls[e.tok8] || 0);
    const msgs = r2(Math.max(0, total - calls));
    const hostess = r2(hostessPay[e.tok8] || 0);
    const refunded = r2(refundIls[e.tok8] || 0), revenue = r2(e.sum + (extra[e.tok8] || 0) - refunded);   /* 16/12: net of what was given back */
    const v = vat ? vatOf(revenue) : 0, fee = r2(feeByTok[e.tok8] || 0), extra_cost = r2(extraIls[e.tok8] || 0), base = r2(revenue - v);
    const margin = r2(base - fee - msgs - calls - hostess - extra_cost);
    const hmiss = Number(hostessMissing[e.tok8]) || 0;   /* 29/12 shifts of this event with no pay yet: the line carries no % */
    return { tok8: e.tok8, token: e.token, name: e.name, date: e.date, plan: e.plan, ...(e.cancelled ? { cancelled: true } : {}), revenue, ...(refunded ? { refunded } : {}), vat: v, fee, msgs_cost: msgs, calls_cost: calls, hostess_pay: hostess, ...(hmiss ? { hostess_missing: hmiss } : {}), ...(alcohol && alcohol.income && alcohol.income[e.tok8] != null ? { alcohol_income: alcohol.income[e.tok8], alcohol_pay: r2((alcohol.pay || {})[e.tok8] || 0) } : {}), extra_cost, margin, margin_pct: base > 0 && !hmiss ? Math.round(1000 * margin / base) / 10 : null };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/* the ₪ of one audit call row: its USD (calls-log callUsd: data.cost_usd_cents, else the stored ₪ turned back by the old flat rate)
   × the Bank of Israel rate of the call's day. A row that was reported in ₪ keeps its ₪. */
export function callRowIls(c, fx = NO_FX, d = null) {
  const t = Number(c && c.ts) || Date.parse((c && c.at) || '') || 0, day = t ? (d && d.ilDate ? d.ilDate(new Date(t)) : new Date(t + 2 * 3600e3).toISOString().slice(0, 10)) : '';
  const usd = callUsd(c);
  return usd == null || (fx || NO_FX).fallback ? Number(c && c.cost) || 0 : fx.ils(usd, day);
}

export function invoiceRows(events, invByToken = {}) {
  return events.filter(e => e.paid && !e.cancelled).map(e => {
    const inv = invByToken[e.token] || null;
    const url = (inv && (inv.url || inv.link)) || (/^https?:/.test(e.invoice || '') ? e.invoice : '');
    const number = (inv && (inv.number || inv.num)) || (!url && e.invoice ? e.invoice : '');
    return { token: e.token, tok8: e.tok8, name: e.name, phone: e.phone || '', sum: e.sum, paid_day: e.paid_day || '', status: url || number ? 'issued' : 'pending', number: String(number || ''), url, at: (inv && inv.at) || '' };
  }).sort((a, b) => String(b.paid_day).localeCompare(String(a.paid_day)));
}

/* ── ads ── */
export const leadsOfActions = (actions = []) => {
  let n = 0; for (const a of actions || []) if (a.action_type === 'offsite_conversion.fb_pixel_lead') n = Number(a.value) || 0;
  if (!n) for (const a of actions || []) if (a.action_type === 'lead') n = Number(a.value) || 0;
  return n;
};
/* insight rows (level=ad) + CRM leads (origin.campaign / origin.ad names) + revenue per phone → tree with ROAS.
   ROAS = revenue from leads attributed to the campaign that closed ÷ spend. Leads with no campaign land in
   `unattributed`. Blended ROAS (all revenue ÷ all spend) is reported separately. */
/* Campaign comparison (Richard 03/11 20:40): per campaign and ad set: spend, impressions, clicks, leads, CPL,
   leads → quoted → closed, close rate, cost per CLOSED client, avg deal (closed revenue ÷ closes), avg gross profit
   per client (deal − WhatsApp/call/hostess cost of that client, costByPhone), ROAS. Leads attach to the campaign
   by origin.campaign (name) and to the ad set by origin.adset when the lead carries it. */
const QUOTED_UP = new Set(['quoted', 'closed']);
export function adsTree(rows, { leads = [], revenueByPhone = {}, costByPhone = {}, shalev = SHALEV_CAMPAIGN } = {}) {
  const camps = {};
  for (const r of rows || []) {
    const c = camps[r.campaign_id] = camps[r.campaign_id] || { id: r.campaign_id, name: r.campaign_name || r.campaign_id, read_only: r.campaign_id === shalev, owner: r.campaign_id === shalev ? 'שלו' : '', spend: 0, impressions: 0, clicks: 0, leads: 0, adsets: {} };
    const s = c.adsets[r.adset_id] = c.adsets[r.adset_id] || { id: r.adset_id, name: r.adset_name || r.adset_id, spend: 0, impressions: 0, clicks: 0, leads: 0, ads: [] };
    const ad = { id: r.ad_id, name: r.ad_name || r.ad_id, spend: r2(r.spend), impressions: Number(r.impressions) || 0, clicks: Number(r.inline_link_clicks || r.clicks) || 0, leads: leadsOfActions(r.actions) };
    s.ads.push(ad);
    for (const o of [c, s]) { o.spend = r2(o.spend + ad.spend); o.impressions += ad.impressions; o.clicks += ad.clicks; o.leads += ad.leads; }
  }
  const byName = {}; for (const c of Object.values(camps)) byName[String(c.name).trim()] = c;
  const unattributed = { leads: 0, closed: 0, revenue: 0 };
  const z = () => ({ crm_leads: 0, quoted: 0, closed: 0, revenue: 0, cost: 0 });
  for (const c of Object.values(camps)) { Object.assign(c, z()); for (const s of Object.values(c.adsets)) Object.assign(s, z()); }
  for (const l of leads) {
    const nm = String((l.origin && l.origin.campaign) || '').trim();
    const c = nm ? byName[nm] : null;
    const rev = r2(revenueByPhone[String(l.phone || '').slice(-9)] || 0);
    const won = l.status === 'closed' || rev > 0, cost = r2(costByPhone[String(l.phone || '').slice(-9)] || 0);
    const tgt = c || (l.source === 'meta_form' ? unattributed : null); if (!tgt) continue;
    const an = String((l.origin && l.origin.adset) || '').trim(), s = c && an ? Object.values(c.adsets).find((x) => String(x.name).trim() === an) : null;
    if (!c) { tgt.leads++; if (won) { tgt.closed++; tgt.revenue = r2(tgt.revenue + rev); } continue; }
    for (const o of [c, s].filter(Boolean)) {
      o.crm_leads++;
      if (won || QUOTED_UP.has(l.status)) o.quoted++;
      if (won) { o.closed++; o.revenue = r2(o.revenue + rev); o.cost = r2(o.cost + cost); }
    }
  }
  const unit = o => { const base = o.crm_leads || o.leads || 0; return { close_rate_pct: base ? Math.round(1000 * (o.closed || 0) / base) / 10 : null, cost_per_closed: o.closed ? r2(o.spend / o.closed) : null,
    avg_deal: o.closed ? r2(o.revenue / o.closed) : null, avg_gross: o.closed ? r2((o.revenue - (o.cost || 0)) / o.closed) : null, roas: o.spend > 0 && o.revenue != null ? r2(o.revenue / o.spend) : null }; };
  const fin = o => ({ ...o, cpl: o.leads ? r2(o.spend / o.leads) : null, ctr_pct: o.impressions ? Math.round(10000 * o.clicks / o.impressions) / 100 : null, ...(o.revenue != null ? unit(o) : {}) });
  const campaigns = Object.values(camps).map(c => ({ ...fin(c), roas: c.spend > 0 ? r2(c.revenue / c.spend) : null,
    adsets: Object.values(c.adsets).map(s => ({ ...fin(s), ads: s.ads.map(fin).sort((a, b) => b.spend - a.spend) })).sort((a, b) => b.spend - a.spend) })).sort((a, b) => b.spend - a.spend);
  const tot = campaigns.reduce((t, c) => ({ spend: r2(t.spend + c.spend), impressions: t.impressions + c.impressions, clicks: t.clicks + c.clicks, leads: t.leads + c.leads, crm_leads: t.crm_leads + c.crm_leads, quoted: t.quoted + c.quoted, revenue: r2(t.revenue + c.revenue), closed: t.closed + c.closed, cost: r2(t.cost + c.cost) }), { spend: 0, impressions: 0, clicks: 0, leads: 0, crm_leads: 0, quoted: 0, revenue: 0, closed: 0, cost: 0 });
  const u = unit(tot);
  return { campaigns, unattributed, totals: { ...tot, cpl: tot.leads ? r2(tot.spend / tot.leads) : null, roas_attributed: u.roas, close_rate_pct: u.close_rate_pct, cost_per_closed: u.cost_per_closed, avg_deal: u.avg_deal, avg_gross: u.avg_gross } };
}

/* ── fixed costs (Richard 03/11 20:35): a fixed cost is RECURRING every month from from_month until removed
   (to_month set). KV `fixedcosts` = [{id, name, ils, usd, from_month, to_month, approx, unknown, source}].
   unknown rows (subscription exists, amount not set yet) count 0 and show "לא ידוע". Legacy per-month
   `fixedcost:<YYYY-MM>` lists still count for their own month. ── */
export const FIXED_DEFAULTS = (from) => [
  { id: 'sim4499', name: 'SIM 4499 (נועה)', ils: 19.8, from_month: from, source: 'known' },
  { id: 'sim6673', name: 'SIM אורחים 6673', ils: 10, from_month: from, source: 'known' },
  { id: 'sim9799', name: 'SIM אורחים 3089799', ils: 10, from_month: from, source: 'known' },
  { id: 'cf_workers', name: 'Cloudflare Workers Paid', usd: 5, from_month: from, source: 'known' },
  ...['Retell', 'Make', 'Monday', 'Anthropic'].map((n) => ({ id: n.toLowerCase(), name: n, from_month: from, unknown: true, source: 'manual' })),
];
/* a row entered in USD is stored with its ₪ at the old flat rate (one meaning for every stored row); fixedUsd() finds it and the readers price the USD by the day rate */
export function normFixed(x, usdIls = BAKED_USD) {
  const usd = x.usd != null && x.usd !== '' ? Math.max(0, Number(x.usd) || 0) : null;
  const ils = x.ils != null && x.ils !== '' ? Math.max(0, Number(x.ils) || 0) : usd != null ? r2(usd * usdIls) : 0;
  const m = (v) => (/^\d{4}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  return { id: String(x.id || x.name || '').slice(0, 40).replace(/\s+/g, '_') || 'fx' + Date.now(), name: String(x.name || '').slice(0, 60), ils: r2(ils), usd,
    from_month: m(x.from_month) || '2026-01', to_month: m(x.to_month), approx: !!x.approx, unknown: !!x.unknown && !(Number(x.ils) || Number(x.usd)), source: String(x.source || 'manual').slice(0, 20),
    day: Math.min(28, Math.max(1, Math.round(Number(x.day)) || 10)) };   /* 16/11: the day of the month it is charged on (calendar view) */
}
export const fixedActive = (x, month) => x.from_month <= month && (!x.to_month || month <= x.to_month);
/* a recurring row that was entered in USD: its stored ₪ is that USD at the old flat rate (normFixed), so the USD is the truth */
export const fixedUsd = (x) => (x && !x.unknown && Number(x.usd) > 0 && Math.abs((Number(x.ils) || 0) - r2(Number(x.usd) * BAKED_USD)) < 0.011 ? Number(x.usd) : null);
/* fx (fx.js view) given: a USD row is priced by the rate of its charge day in that month; without it the stored ₪ stands */
export function fixedForMonth(items, month, legacy = [], fx = null) {
  const rec = (items || []).filter((x) => fixedActive(x, month)).map((x) => { const usd = fixedUsd(x), day = x.day || 10;
    return { name: x.name, ils: x.unknown ? 0 : usd != null && fx ? r2(usd * fx.rate(`${month}-${String(day).padStart(2, '0')}`)) : x.ils, unknown: !!x.unknown, approx: !!x.approx, recurring: true, id: x.id, day, ...(usd != null ? { usd } : {}) }; });
  const old = (legacy || []).map((x) => ({ name: x.name, ils: Number(x.ils) || 0, recurring: false }));
  return { items: [...rec, ...old], total: r2([...rec, ...old].reduce((t, x) => t + (x.ils || 0), 0)) };
}
/* Telnyx numbers → one recurring row. monthly cost from the API when it carries one, else $1/number marked ≈ */
export function telnyxFixed(numbers, from) {
  const ns = numbers || []; if (!ns.length) return null;
  const known = ns.map((n) => Number((n.cost_information && n.cost_information.monthly_cost) || n.monthly_recurring_cost || NaN));
  const exact = known.every((v) => Number.isFinite(v));
  return { id: 'telnyx_numbers', name: `מספרי Telnyx (${ns.length})`, usd: r2(exact ? known.reduce((a, b) => a + b, 0) : ns.length * 1), approx: !exact, from_month: from, source: 'telnyx' };
}
/* apply one edit: add / update / remove (remove = end it last month, the history keeps it) */
export function editFixed(items, b, thisMonth) {
  const list = (items || []).map((x) => ({ ...x }));
  const it = b.item ? normFixed(b.item) : null, i = it ? list.findIndex((x) => x.id === it.id) : -1;
  if (b.action === 'add' && it) { if (i >= 0) it.id += '_' + list.length; list.push(it); }
  else if (b.action === 'update' && it && i >= 0) list[i] = { ...list[i], ...it };
  else if (b.action === 'remove' && b.id) { const j = list.findIndex((x) => x.id === b.id); if (j >= 0) { const [y, mo] = thisMonth.split('-').map(Number), prev = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`; if (list[j].from_month > prev) list.splice(j, 1); else list[j].to_month = prev; } }
  return list;
}

export async function loadFixed(env, month) {
  if (!env.RATE) return FIXED_DEFAULTS(month).map((x) => normFixed(x));
  const raw = await env.RATE.get('fixedcosts').catch(() => null);
  if (raw) { try { return (JSON.parse(raw) || []).map((x) => normFixed(x)); } catch (e) { /* fall through to the defaults */ } }
  const seed = FIXED_DEFAULTS(month).map((x) => normFixed(x));
  await env.RATE.put('fixedcosts', JSON.stringify(seed)).catch(() => {});
  return seed;
}
/* POST /api/fixedcost {action:'list'|'add'|'update'|'remove'|'telnyx', item?, id?}. 'telnyx' reads GET /v2/phone_numbers. */
export async function fixedCostAction(env, b, month, fetchFn = fetch, fx = null) {
  let list = await loadFixed(env, month);
  if (b.action === 'telnyx') {
    if (!env.TELNYX_KEY) return { ok: false, error: 'no-telnyx-key', items: list };
    const r = await fetchFn('https://api.telnyx.com/v2/phone_numbers?page[size]=250', { headers: { Authorization: 'Bearer ' + env.TELNYX_KEY } }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    const row = j && Array.isArray(j.data) ? telnyxFixed(j.data, month) : null;
    if (!row) return { ok: false, error: 'telnyx-read-failed', items: list };
    const i = list.findIndex((x) => x.id === row.id); const n = normFixed(i >= 0 ? { ...row, from_month: list[i].from_month } : row);
    if (i >= 0) list[i] = n; else list.push(n);
  } else if (['add', 'update', 'remove'].includes(b.action)) list = editFixed(list, b, month);
  if (b.action && b.action !== 'list' && env.RATE) { await env.RATE.put('fixedcosts', JSON.stringify(list)); await env.RATE.delete('opsfin:90d').catch(() => {}); await env.RATE.delete('incdays').catch(() => {}); }
  /* what is STORED keeps its ₪ at the old flat rate; what is SHOWN is the USD priced by the rate of this month's charge day (fx given) */
  const shown = fx ? list.map((x) => { const usd = fixedUsd(x); return usd == null ? x : { ...x, ils: r2(usd * fx.rate(`${month}-${String(x.day || 10).padStart(2, '0')}`)), fx: fx.rate(`${month}-${String(x.day || 10).padStart(2, '0')}`) }; }) : list;
  return { ok: true, items: shown, month_total: fixedForMonth(list, month, [], fx).total, ...(fx ? { fx: fxInfo(fx, month + '-28') } : {}) };
}

/* ── templates ── */
export function aggregateTemplates(lists, stats = [], { seen = {}, now = Date.now() } = {}) {
  const perf = {};
  for (const s of stats) { const p = perf[s.template] = perf[s.template] || { sends: 0, delivered: 0, read: 0, failed: 0, rejected: 0, replies72: 0, cost: 0 }; for (const k of Object.keys(p)) p[k] = r2(p[k] + (Number(s[k]) || 0)); }
  const out = [];
  for (const w of lists) for (const t of w.templates || []) {
    const p = perf[t.name] || { sends: 0, delivered: 0, read: 0, failed: 0, rejected: 0, replies72: 0, cost: 0 };
    const pending = /PENDING|IN_APPEAL/.test(String(t.status || ''));
    const first = seen[w.key + ':' + t.name];
    out.push({ waba: w.key, waba_id: w.waba, waba_he: w.he, id: String(t.id || ''), name: t.name, language: t.language || '', status: t.status || '', category: t.category || '',
      quality: (t.quality_score && t.quality_score.score) || '', rejected_reason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : '',
      ...p, delivery_rate: p.sends - p.rejected > 0 ? Math.round(1000 * p.delivered / (p.sends - p.rejected)) / 10 : null, read_rate: p.delivered ? Math.round(1000 * p.read / p.delivered) / 10 : null,
      pending, pending_since: pending && first ? first : null, pending_age_days: pending && first ? Math.floor((now - Date.parse(first)) / 864e5) : null });
  }
  const ord = { REJECTED: 0, PAUSED: 1, DISABLED: 1, PENDING: 2, IN_APPEAL: 2, APPROVED: 3 };
  out.sort((a, b) => (ord[a.status] ?? 4) - (ord[b.status] ?? 4) || b.sends - a.sends || a.name.localeCompare(b.name));
  const by_status = {}; for (const t of out) by_status[t.status] = (by_status[t.status] || 0) + 1;
  return { templates: out, by_status, errors: lists.filter(w => w.error).map(w => ({ waba: w.key, error: w.error })) };
}
/* first time a template is seen in a pending state → its "pending since" (KV map, merged) */
export function updateSeen(seen, lists, nowIso) {
  const next = { ...seen };
  for (const w of lists) for (const t of w.templates || []) { const k = w.key + ':' + t.name; if (/PENDING|IN_APPEAL/.test(String(t.status || ''))) { if (!next[k]) next[k] = nowIso; } else delete next[k]; }
  return next;
}
/* the variant: same components, new name (lowercase a-z0-9_) */
export function variantPayload(tpl, newName) {
  if (!/^[a-z0-9_]{3,60}$/.test(String(newName || ''))) return { error: 'bad-name' };
  if (!tpl || !Array.isArray(tpl.components)) return { error: 'no-source' };
  const components = tpl.components.map(c => { const x = { ...c }; delete x.example_handle; return x; });
  return { payload: { name: newName, language: tpl.language || 'he', category: tpl.category || 'UTILITY', components } };
}

/* ── feedback ── */
export function feedbackRollup(list, { group = 'week' } = {}) {
  const ok = list.filter(f => f.nps || f.exp);
  const avg = xs => { const v = xs.filter(x => x != null && x !== '').map(Number).filter(Number.isFinite); return v.length ? Math.round(10 * v.reduce((a, b) => a + b, 0) / v.length) / 10 : null; };
  const ev = {};
  for (const f of list) { const e = ev[f.token] = ev[f.token] || { token: f.token, name: f.name || '', date: f.date || '', occasion: f.occasion || '', n: 0, nps: [], exp: [], notes: 0, review_clicks: 0 }; e.n++; e.nps.push(f.nps); e.exp.push(f.exp); if (f.note) e.notes++; if (f.clicked_review) e.review_clicks++; }
  const events = Object.values(ev).map(e => ({ ...e, avg_nps: avg(e.nps), avg_exp: avg(e.exp), nps: undefined, exp: undefined, review_url: 'https://ishur.io/feedback.html?t=' + e.token })).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const tb = {};
  for (const f of ok) { if (!f.at) continue; const k = bucketOf(String(f.at).slice(0, 10), group); const t = tb[k] = tb[k] || { bucket: k, nps: [], exp: [] }; t.nps.push(f.nps); t.exp.push(f.exp); }
  const trend = Object.values(tb).map(t => ({ bucket: t.bucket, n: t.nps.length, avg_nps: avg(t.nps), avg_exp: avg(t.exp) })).sort((a, b) => a.bucket.localeCompare(b.bucket));
  const promoters = ok.filter(f => Number(f.nps) >= 9).length, detractors = ok.filter(f => Number(f.nps) && Number(f.nps) <= 6).length;
  return { events, trend, totals: { n: list.length, rated: ok.length, avg_nps: avg(ok.map(f => f.nps)), avg_exp: avg(ok.map(f => f.exp)), nps_score: ok.length ? Math.round(100 * (promoters - detractors) / ok.length) : null, notes: list.filter(f => f.note).length, left: list.filter(f => f.left).length } };
}

/* sheet event rows → the fields money needs */
export function eventsForMoney(raw, { isTestEventRow = () => false, planKeyOf = () => '' } = {}) {
  const out = [];
  for (const ev of (raw && raw.events && raw.events.values) || []) {
    const token = String(ev[1] || '').trim(); if (!token || isTestEventRow(ev)) continue;
    const m = String(ev[25] || '').match(/\d{4}-\d{2}-\d{2}/);
    out.push({ token, tok8: token.slice(0, 8), name: String(ev[34] || ev[2] || '').trim(), client: String(ev[2] || '').trim(), phone: String(ev[3] || '').replace(/\D/g, ''), date: String(ev[6] || '').trim().slice(0, 10),
      plan: String(ev[31] || '').trim() || planKeyOf(ev), paid: String(ev[7] || '').trim() === 'כן', cancelled: String(ev[27] || '').trim() === 'כן', paid_day: m ? m[0] : '', sum: num(ev[8]), invoice: String(ev[9] || '').trim(), ref: String(ev[45] || '').trim() });
  }
  return out;
}

/* ── 16/11 trading-journal calendar: one cell per day of a month ──
   Every ₪ that came in and went out, on the day it happened: payments (with VAT and clearing fee taken off),
   WhatsApp + calls (their own day), hostess pay (shift day), per-event costs (their day), fixed subscriptions and
   manual vendors (the day they are charged, default the 10th), ad spend (monthly total spread evenly: an estimate
   until daily spend is stored). Days after `today` stay empty. */
export const daysInMonth = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
export function calendarMonth({ month, today, entries = [], feeCfg = null, feeActual = null, wa = {}, calls = {}, ads = 0, adsDaily = null, fixedItems = [], manualItems = {}, hostess = [], extras = [] } = {}) {
  const n = daysInMonth(month), last = today && today.slice(0, 7) === month ? +today.slice(8, 10) : (today && today.slice(0, 7) < month ? 0 : n);
  const days = [];
  for (let i = 1; i <= n; i++) days.push({ day: `${month}-${String(i).padStart(2, '0')}`, future: i > last, revenue: 0, vat: 0, fees: 0, payments: 0,
    costs: { wa: 0, calls: 0, hostess: 0, event: 0, ads: 0, fixed: 0, manual: 0 }, deals: [], items: [], fee_unknown: false });
  const at = (d) => (String(d || '').slice(0, 7) === month ? days[+String(d).slice(8, 10) - 1] : null);
  const add = (c, key, ils, label, est) => { if (!c || c.future || !(ils > 0)) return; c.costs[key] = r2(c.costs[key] + ils); c.items.push({ kind: key, label, ils: r2(ils), estimated: !!est }); };
  for (const e of entries) {
    const c = at(e.day); if (!c) continue;
    const f = feeOf(e, feeCfg, feeActual);
    c.revenue = r2(c.revenue + e.sum); c.vat = r2(c.vat + vatOf(e.sum)); c.fees = r2(c.fees + f.ils); c.payments++; if (!f.known) c.fee_unknown = true;
    c.deals.push({ name: e.name || '', desc: e.desc || '', sum: e.sum, fee: f.ils, fee_known: f.known, method: e.source === 'grow' ? methodKey(e.method, e.ref) : 'direct', tok8: e.tok8 || '' });
  }
  for (const [d, v] of Object.entries(wa)) add(at(d), 'wa', Number(v && v.ils != null ? v.ils : v) || 0, 'וואטסאפ', v && v.estimated);
  for (const [d, v] of Object.entries(calls)) add(at(d), 'calls', Number(v) || 0, 'שיחות', true);
  for (const a of hostess) add(at(a.date), 'hostess', Number(a.pay) || 0, 'דיילת' + (a.hostess_name ? ' · ' + a.hostess_name : ''));
  for (const x of extras) add(at(x.day), 'event', Number(x.ils) || 0, (x.label || 'עלות אירוע') + (x.name ? ' · ' + x.name : ''));
  for (const x of fixedItems) if (!x.unknown) add(days[Math.min(n, x.day || 10) - 1], 'fixed', Number(x.ils) || 0, x.name, x.approx);
  for (const [k, v] of Object.entries(manualItems)) add(days[9], 'manual', Number(v) || 0, 'ספק · ' + k);
  if (adsDaily) for (const [d, v] of Object.entries(adsDaily)) add(at(d), 'ads', Number(v) || 0, 'פרסום במטא');
  else if (ads > 0 && last > 0) for (let i = 0; i < last; i++) add(days[i], 'ads', ads / last, 'פרסום במטא', true);
  const tot = { revenue: 0, vat: 0, fees: 0, costs: 0, net: 0, payments: 0, green: 0, red: 0, by_cost: { wa: 0, calls: 0, hostess: 0, event: 0, ads: 0, fixed: 0, manual: 0, fees: 0 } };
  for (const c of days) {
    c.cost_total = r2(Object.values(c.costs).reduce((a, b) => a + b, 0) + c.fees);
    c.net = r2(c.revenue - c.vat - c.cost_total);
    c.active = c.payments > 0 || c.cost_total > 0;
    c.tone = !c.active ? 'none' : c.net > 0 ? 'profit' : c.net < 0 ? 'loss' : 'none';
    tot.revenue = r2(tot.revenue + c.revenue); tot.vat = r2(tot.vat + c.vat); tot.fees = r2(tot.fees + c.fees); tot.costs = r2(tot.costs + c.cost_total); tot.net = r2(tot.net + c.net); tot.payments += c.payments;
    if (c.tone === 'profit') tot.green++; else if (c.tone === 'loss') tot.red++;
    for (const k of Object.keys(c.costs)) tot.by_cost[k] = r2(tot.by_cost[k] + c.costs[k]);
    tot.by_cost.fees = r2(tot.by_cost.fees + c.fees);
  }
  tot.revenue_ex_vat = r2(tot.revenue - tot.vat);
  return { month, days, totals: tot, fee_configured: !!feeCfg };
}
/* KV list() lags its own writes, so a row typed a moment ago can be missing from the prefix read. /api/event-cost notes the
   events it changed (evxrecent = {tok8: ms}); for 10 minutes those events are read by key, which sees the write. map: {tok8: raw}. */
export async function recentEventCosts(env, map) {
  if (!env || !env.RATE) return map;
  let rec = null; try { rec = JSON.parse(await env.RATE.get('evxrecent') || 'null'); } catch {}
  for (const [t8, at] of Object.entries(rec || {})) { if (!(Date.now() - Number(at) < 10 * 60e3) || !/^[0-9a-f]{8}$/.test(t8)) continue;
    const v = await env.RATE.get('evextra:' + t8).catch(() => undefined); if (v === undefined) continue; if (v) map[t8] = v; else delete map[t8]; }
  return map;
}
/* per-event costs Richard types in (hostess wages, a courier, anything): evextra:<tok8> = [{id,label,ils,day}] */
export function editEventCosts(list, b, today) {
  const cur = Array.isArray(list) ? list.slice() : [];
  if (b.remove) return { ok: true, list: cur.filter((x) => x.id !== String(b.remove)) };
  const ils = Number(b.ils);
  if (!Number.isFinite(ils) || ils <= 0) return { ok: false, error: 'bad-amount' };
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(b.day || '')) ? String(b.day) : today;
  cur.push({ id: 'x' + Date.now().toString(36) + cur.length, label: String(b.label || 'עלות').slice(0, 60), ils: r2(ils), day });
  return { ok: true, list: cur };
}

/* ══ §2 I/O ════════════════════════════════════════════════════════════════ */
async function cached(env, key, ttlMs, fresh, fn) {
  if (!fresh && env.RATE) { try { const hit = JSON.parse((await env.RATE.get(key)) || 'null'); if (hit && Date.now() - hit.at < ttlMs) return { ...hit.data, cached: true }; } catch {} }
  const data = await fn();
  if (env.RATE) await env.RATE.put(key, JSON.stringify({ at: Date.now(), data }), { expirationTtl: Math.ceil(ttlMs / 1000) + 60 }).catch(() => {});
  return { ...data, cached: false };
}
const jp = v => { try { return JSON.parse(v); } catch { return null; } };
const kvMap = async (d, env, p) => (d.kvPrefix ? d.kvPrefix(env, p).catch(() => ({})) : {});

async function storeAll(env, t) { try { return await makeStore(env).all(t); } catch { return []; } }

/* 16/11: what came in, per day, for the daily report + journal on the admin board: payments (Grow IPN rows, plus
   sheet rows that never went through Grow), VAT inside them, Grow's clearing fee (actual where read, else tariff). */
export const FEE_DEFAULT = { card: { pct: 1.4, fixed: 1.2 }, bit: { pct: 1.7, fixed: 1.2 }, vat_on_fee: true };   /* calibrated 16/11 on 17 Nov payments: 16 exact */
export async function loadFeeCfg(env) {
  const [c, a] = env.RATE ? await Promise.all([env.RATE.get('cfg:growfee').catch(() => null), env.RATE.get('growfeeact').catch(() => null)]) : [null, null];
  return { cfg: jp(c) || FEE_DEFAULT, actual: jp(a) || {} };
}
export function incomeDays(entries, { cfg, actual, refunds = [] } = {}) {
  const out = {};
  for (const e of entries) {
    const d = out[e.day] = out[e.day] || { revenue: 0, vat: 0, fees: 0, payments: 0, fee_estimated: false, deals: [] };
    const f = feeOf(e, cfg, actual);
    d.revenue = r2(d.revenue + e.sum); d.vat = r2(d.vat + vatOf(e.sum)); d.fees = r2(d.fees + f.ils); d.payments++;
    const viaGrow = e.source === 'grow' || !!e.grow_ref;
    if (viaGrow && !f.actual) d.fee_estimated = true;
    /* 28/11 ledger.js: ref / tok8 / source / grow_ref / kind / at / fee_actual identify the payment for the "תנועות" tab. The sums above are untouched. */
    const est = (e.lines || []).filter((l, i) => i > 0 && l.estimated).map((l) => `${({ hostess: 'דיילות', design: 'עיצוב' })[l.kind] || l.kind} ₪${l.ils}`).join(', ');
    d.deals.push({ name: e.name || '', desc: e.desc || '', sum: e.sum, fee: f.ils, method: viaGrow ? methodKey(e.method, e.source === 'grow' ? e.ref : e.grow_ref) : 'direct',
      ref: String(e.ref || ''), tok8: e.tok8 || '', source: e.source || '', grow_ref: e.grow_ref || '', kind: (e.lines && e.lines[0] && e.lines[0].kind) || '', at: e.from_screen ? undefined : e.at, fee_actual: !!f.actual, split: est ? est + ' (חלוקה משוערת)' : '' });
  }
  /* 16/12 refunds (refunds.js): on the day the money went back the income drops by the refund and by the VAT inside it.
     Grow's fee on the first payment stays a cost; `payments` and `deals` stay what came in. A day with no refund is unchanged. */
  for (const x of refunds || []) {
    const a = r2(x && x.amount_ils); if (!(a > 0) || !x.day) continue;
    const d = out[x.day] = out[x.day] || { revenue: 0, vat: 0, fees: 0, payments: 0, fee_estimated: false, deals: [] };
    d.revenue = r2(d.revenue - a); d.vat = r2(d.vat - vatOf(a)); d.refunds = r2((d.refunds || 0) + a);
    (d.refund_deals = d.refund_deals || []).push({ name: x.name || '', sum: a, vat: vatOf(a), tok8: x.tok8 || '', credit_invoice: String(x.credit_invoice_number || ''), original_invoice: String(x.original_invoice_number || ''), reason: x.reason || '', at: Date.parse(x.at || '') || undefined });
  }
  return out;
}
/* 16/11: the payment rows of the last `days`, day by day. One long read of the log was cut by its time budget after about two
   weeks, so by the end of a month the early payments would have dropped out. A day that is over does not change any more:
   its payment rows are read once and kept (KV payday:<day>). Today and yesterday are always read live. A cold start fills
   at most `maxFill` missing days per call and says `truncated` until the rest is in; `oldest` is the earliest day covered. */
export const dayList = (from, today) => { const out = []; for (let t = Date.parse(today + 'T12:00:00Z'); t >= Date.parse(from + 'T12:00:00Z'); t -= 864e5) out.push(new Date(t).toISOString().slice(0, 10)); return out; };
export async function payRowsByDay(env, d, { from, today, maxFill = 12, opsBudget = 2800 } = {}) {
  const items = [], yday = new Date(Date.parse(today + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
  let truncated = false, filled = 0, oldest = null, used = 0; const gaps = [];
  /* one request can afford about 3,000 log operations in all. A busy day (a big wave) needs most of that by itself,
     so a past day gets whatever is left, and filling stops when too little remains for a whole day. */
  const readDay = (day, budget) => d.auditQueryEx(env, { from: day.replace(/-/g, ''), to: day.replace(/-/g, ''), kind: 'pay', limit: 5000, budget }).catch(() => ({ items: [], truncated: true, ops: budget }));
  for (const day of dayList(from, today)) {
    const live = day >= yday;
    if (!live && env.RATE) { const c = jp(await env.RATE.get('payday:' + day).catch(() => null)); if (Array.isArray(c)) { items.push(...c); oldest = day; continue; }
      /* a day too big to read in one request even with the whole budget: what was read is kept, the day is named as partial, and it is not tried again on every call */
      const x = jp(await env.RATE.get('paydayx:' + day).catch(() => null)); if (x && Array.isArray(x.items)) { items.push(...x.items); gaps.push(day); oldest = day; continue; } }
    const left = opsBudget - used;
    if (!live && (filled >= maxFill || left < 300)) { truncated = true; break; }      /* the days after this one (older) wait for the next call */
    const r = await readDay(day, live ? Math.max(300, Math.min(900, left)) : left); used += Number(r.ops) || 0; if (!live) filled++;
    if (r.truncated && !live && left >= 2000 && env.RATE) { await env.RATE.put('paydayx:' + day, JSON.stringify({ items: r.items || [], at: new Date().toISOString() }), { expirationTtl: 400 * 86400 }).catch(() => {}); items.push(...(r.items || [])); gaps.push(day); oldest = day; truncated = true; break; }
    if (r.truncated) { truncated = true; if (!live) break; }
    items.push(...(r.items || [])); oldest = day;
    if (!live && !r.truncated && env.RATE) await env.RATE.put('payday:' + day, JSON.stringify(r.items || []), { expirationTtl: 400 * 86400 }).catch(() => {});
  }
  return { items, truncated, gaps, oldest_ts: oldest ? Date.parse(oldest + 'T00:00:00Z') : null };
}
export async function buildIncomeDays(env, d, { raw, days = 45, fresh = false } = {}) {
  /* the payment log is read day by day: 45 days is seconds, 150 took 37s. Older payments come from the sheet rows. Cached an hour. */
  if (!fresh && env.RATE) { const c = jp(await env.RATE.get('incdays').catch(() => null)); if (c && Date.now() - c.at < 60 * 60e3) return c.data; }   /* a new payment deletes the key (processGrowPayment), so an hour is safe */
  const today = d.ilDate(new Date()), from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10), far = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
  const pay = await payRowsByDay(env, d, { from, today });
  const growtx = env.RATE ? jp(await env.RATE.get('growtx').catch(() => null)) || [] : [];
  const refunds = await readRefunds(env), refundedTok8 = new Set(refunds.map((x) => x.tok8));
  const entries = mergeGrowTx(revenueEntries(pay.items, eventsForMoney(raw, d), { parsePaidDesc: d.parsePaidDesc || (() => null), refundedTok8 }), growtx, { parsePaidDesc: d.parsePaidDesc || (() => null) });
  const fee = await loadFeeCfg(env), fx = await fxOf(env, d, today);
  const fixedRec = await loadFixed(env, today.slice(0, 7));
  const vxMonths = monthsBetween(far, today), [vx, share] = await Promise.all([loadVexp(env, vxMonths), loadShare(env)]);
  /* 26/11: a recurring row gives way to that vendor's real charges (on their own days); call top-ups are in the series, not here */
  const fixed = {}; for (const m of vxMonths) fixed[m] = monthFixedItems(fixedForMonth(fixedRec, m, [], fx).items.filter((x) => !x.unknown && x.ils > 0).map((x) => ({ name: x.name, ils: x.ils, day: x.day || 10, approx: m === today.slice(0, 7) ? true : undefined })), vx[m], share, fx).filter((x) => x.ils > 0);
  /* `oldest` = how far back the payment log was really read (it is read newest first, so a cut read loses the oldest days) */
  const data = { income: incomeDays(entries, { ...fee, refunds }), fixed, fx: fxInfo(fx, today), vat_rate: VAT_RATE, fee_cfg: fee.cfg, truncated: !!pay.truncated, oldest: pay.oldest_ts || null, gaps: pay.gaps || [] };
  if (env.RATE) await env.RATE.put('incdays', JSON.stringify({ at: Date.now(), data }), { expirationTtl: 3600 }).catch(() => {});
  return data;
}

export async function buildFinance(env, d, { range = '90d', fresh = false, balances = null } = {}) {
  const today = d.ilDate(new Date());
  const r = rangeOf(range, today);
  return cached(env, `opsfin:${range}`, 5 * 60e3, fresh, async () => {
    const raw = await d.snapshotCached(env).catch(() => null);
    const events = eventsForMoney(raw, d);
    const aq = kind => d.auditQueryEx(env, { from: r.from.replace(/-/g, ''), to: today.replace(/-/g, ''), kind, limit: 20000, budget: 1500 }).catch(() => ({ items: [], truncated: true }));
    const smscost = await kvMap(d, env, 'smscost:');   /* 22/12: the SMS to guests WhatsApp could not reach, USD cents per day */
    const [pay, calls, shircost, evcost, adspend, fixedcost, costman, invKv, asg, bal] = await Promise.all([aq('pay'), aq('call'),
      kvMap(d, env, 'shircost:'), kvMap(d, env, 'evcost:'), kvMap(d, env, 'adspend:'), kvMap(d, env, 'fixedcost:'), kvMap(d, env, 'costman:'), kvMap(d, env, 'invoice:'),
      storeAll(env, 'hostess_assignments'), balances ? balances().catch(() => null) : null]);
    const fixedRec = await loadFixed(env, today.slice(0, 7));
    const fx = await fxOf(env, d, today);   /* 22/12: the Bank of Israel rate of each cost's own day (fx.js); the flat rate only as its labelled fallback */
    const growtx = env.RATE ? jp(await env.RATE.get('growtx').catch(() => null)) || [] : [];
    const refunds = await readRefunds(env), refundedTok8 = new Set(refunds.map((x) => x.tok8));
    const entries = mergeGrowTx(revenueEntries(pay.items, events, { parsePaidDesc: d.parsePaidDesc || (() => null), refundedTok8 }), growtx, { parsePaidDesc: d.parsePaidDesc || (() => null) });
    const series = revenueSeries(entries, r, refunds);
    /* the carrier usage per month, for the "calls this month" tile and the SMS part. The month's money itself is profit.js (22/12). */
    const mo = {}; const M = m => (mo[m] = mo[m] || { calls: 0, sms: 0 });
    for (const [day, v] of Object.entries(shircost)) M(day.slice(0, 7)).calls += fx.ils((Number(v) || 0) / 100, String(day).replace(/^shircost:/, ''));
    /* 22/12: SMS is carrier usage from the Telnyx balance, so it sits in the same line as the calls (costs.calls) and a
       month with recorded top-ups replaces both below: never counted twice. `sms` says how much of the usage is SMS. */
    for (const [day, v] of Object.entries(smscost)) { const dk = String(day).replace(/^smscost:/, ''), x = M(dk.slice(0, 7)), ils = fx.ils((Number(v) || 0) / 100, dk); x.calls += ils; x.sms += ils; }
    const hostessPay = {}; let owed = 0, paidOut = 0;
    for (const a of asg) {
      const p = Number(a.pay) || 0; if (!p || a.status === 'proposed') continue;
      const t8 = String(a.event_token || '').slice(0, 8); hostessPay[t8] = (hostessPay[t8] || 0) + p;
      if (a.status === 'paid') paidOut += p; else owed += p;
    }
    const finMonths = monthsBetween(r.from, today), [vx, share] = await Promise.all([loadVexp(env, finMonths), loadShare(env)]);
    for (const m of finMonths) { const t = callTopups(vx[m], share); if (t) M(m).calls = (vx[m] || []).filter((r) => isCallVendor(r.vendor)).reduce((a, r) => a + rowIls(r, share, fx), 0); }   /* 26/11: top-ups replace the per-call usage */
    /* what the screen edits per month (manual vendor amounts) and the SMS part of the carrier usage */
    const months = finMonths.map(m => { const c = mo[m] || { calls: 0, sms: 0 }; return { month: m, manual_items: jp(costman['costman:' + m] ?? costman[m]) || {}, sms_usage: r2(c.sms || 0) }; });
    /* 22/12: `profit` = the ONE profit calculation (profit.js): months from 2026-09 with VAT, fees, daily USD rate and Meta's own spend, and the events by the same rule.
       `pnl`, `growth` and `events` are the same rows again under their older names (Richard 22/12: the older arithmetic is gone). When the calculation
       could not be built they are empty and `profit_error` says why: never a second formula. */
    let prErr = ''; const pr = await buildProfit(env, d, { fresh }).catch((e) => { prErr = String((e && e.message) || e).slice(0, 200); return null; });
    /* per event. A call row: the USD cents it was written with (22/12), else its ₪ `cost` that was written at the old flat rate, both priced by the call's day.
       evcost:<tok8> is one running ₪ sum written at the old flat rate with no day in it: it is priced by the rate of the event's day (today for a future event). */
    const callsIls = {}; for (const c of calls.items || []) { const t8 = String(c.token || '').slice(0, 8); if (t8) callsIls[t8] = (callsIls[t8] || 0) + callRowIls(c, fx, d); }
    const evDay = Object.fromEntries(events.map((e) => [e.tok8, e.date && e.date < today ? e.date : today]));
    const evcostIls = {}; for (const [k, v] of Object.entries(evcost)) { const t8 = k.replace(/^evcost:/, ''); evcostIls[t8] = fx.unbake((Number(v) || 0) / 100, evDay[t8] || today); }
    const invByToken = {}; for (const [k, v] of Object.entries(invKv)) invByToken[k.replace(/^invoice:/, '')] = jp(v);
    const meta = bal && bal.vendors ? Object.fromEntries(bal.vendors.map(v => [v.vendor, v])) : {};
    const fxi0 = fxInfo(fx, today);
    /* every paid event by the one rule. The cancelled ones go beside the list (`cancelled_events`), outside events_profit, so
       events + unattributed still equals the total; the overview table of the admin page reads both (GET /api/ops/event-lines). */
    const evRows = pr && Array.isArray(pr.months) ? eventEconomics(events, { entries, evcostIls, callsIls, hostessPay: pr.hostess_by_tok || hostessPay, hostessMissing: pr.hostess_missing || {}, refundIls: refundByTok8(refunds), vat: true, feeByTok: pr.fee_by_tok || {}, extraIls: pr.extra_by_tok || {}, addonIls: pr.addon_by_tok || null, alcohol: pr.alcohol_by_tok || null, withCancelled: true }) : [];
    const prof = pr && Array.isArray(pr.months) ? { ...profitBlock(pr, evRows.filter((x) => !x.cancelled)), cancelled_events: evRows.filter((x) => x.cancelled).map(eventLine) } : null;
    const perMonth = Object.fromEntries(months.map((x) => [x.month, x])), fromM = r.from.slice(0, 7);
    const pnl = prof ? prof.pnl.filter((x) => x.month >= fromM).map((x) => ({ ...x, manual_items: (perMonth[x.month] || {}).manual_items || {}, sms_usage: (perMonth[x.month] || {}).sms_usage || 0 })) : [];
    return { ok: true, at: new Date().toISOString(), range: r, usd_ils: fxi0.usd_ils, fx: fxi0,
      revenue: { series, kinds: REV_KINDS, total: r2(series.reduce((s, x) => s + x.total, 0)), payments: series.reduce((s, x) => s + x.payments, 0),
        by_kind: Object.fromEntries(REV_KINDS.map(k => [k, r2(series.reduce((s, x) => s + x[k], 0))])), refunds: r2(series.reduce((s, x) => s + (x.refunds || 0), 0)), entries: entries.filter(e => e.day >= r.from).slice(-300).reverse() },
      pnl, growth: growth(pnl),
      vendors: { meta_wa: meta.meta_wa ? { spend_mtd_usd: meta.meta_wa.amount, wabas: meta.meta_wa.extra.wabas || [] } : null,
        telnyx: meta.telnyx ? { balance_usd: meta.telnyx.amount } : null, meta_ads: meta.meta_ads ? { owed_ils: meta.meta_ads.extra.balance_owed, spent_ils: meta.meta_ads.extra.amount_spent } : null,
        calls_mtd_ils: r2((mo[today.slice(0, 7)] || {}).calls || 0), manual_vendors: MANUAL_VENDORS },
      adspend: Object.fromEntries(Object.entries(adspend).map(([k, v]) => [k.replace(/^adspend:/, ''), Number(v) || 0])),
      fixed_recurring: fixedRec,
      fixedcost: Object.fromEntries(Object.entries(fixedcost).map(([k, v]) => [k.replace(/^fixedcost:/, ''), jp(v) || []])),
      events: prof ? prof.events : [],
      ...(prof ? { profit: prof } : { profit_error: prErr || 'profit-not-built' }),   /* never a silent fall back to the older numbers */
      invoices: invoiceRows(events, invByToken),
      cash: { hostess_owed: r2(owed), hostess_paid: r2(paidOut), meta_ads_owed: meta.meta_ads ? meta.meta_ads.extra.balance_owed : null, telnyx_balance_usd: meta.telnyx ? meta.telnyx.amount : null },
      estimates: ['revenue split of package payments that include hostesses/design (list price)', 'WhatsApp = Meta\'s own spend of the month; an estimate (tmpl × $0.0053) only for a month Meta did not answer', 'calls ₪ = Retell USD + SMS (Telnyx USD), each × the Bank of Israel rate of its day' + (fx.fallback ? ' — NOT READ: flat fallback ' + FX_FALLBACK : ''), 'per-event msgs = evcost − audited calls (evcost priced by the rate of the event day)'],
      audit_truncated: !!(pay.truncated || calls.truncated), sources: { snapshot: !!raw, pay_rows: (pay.items || []).length, hostess_assignments: asg.length } };
  });
}

export async function setManualCost(env, b) {
  const m = String(b.month || ''), v = String(b.vendor || ''), ils = Number(b.ils);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return { status: 400, body: { ok: false, error: 'bad-month' } };
  if (!MANUAL_VENDORS.includes(v)) return { status: 400, body: { ok: false, error: 'unknown-vendor', vendors: MANUAL_VENDORS } };
  if (!Number.isFinite(ils) || ils < 0) return { status: 400, body: { ok: false, error: 'bad-amount' } };
  const cur = jp(await env.RATE.get('costman:' + m)) || {}; cur[v] = Math.round(ils * 100) / 100;
  await env.RATE.put('costman:' + m, JSON.stringify(cur));
  return { status: 200, body: { ok: true, month: m, manual: cur } };
}

/* re-send an invoice that ALREADY exists. Preview without confirm; confirm must equal the token's first 8. */
export async function invoiceResend(env, d, b, now = Date.now()) {
  const token = String(b.token || '').trim(); if (!/^[0-9a-f-]{36}$/.test(token)) return { status: 400, body: { ok: false, error: 'bad-token' } };
  const inv = jp(await env.RATE.get('invoice:' + token));
  const url = inv && (inv.url || inv.link);
  if (!url) return { status: 404, body: { ok: false, error: 'no-invoice' } };
  const raw = await d.snapshotCached(env).catch(() => null);
  const ev = eventsForMoney(raw, d).find(e => e.token === token);
  const phone = d.normPhone(String(b.phone || (ev && ev.phone) || ''));
  const tmpl = await env.RATE.get('invoicetmpl');
  const word = token.slice(0, 8);
  const preview = { token, name: ev ? ev.name : '', phone, url, number: inv.number || inv.num || '', template: tmpl || null, confirm_required: word };
  if (String(b.confirm || '') !== word) return { status: 200, body: { ok: true, preview, applied: false } };
  if (!tmpl) return { status: 409, body: { ok: false, error: 'no-invoice-template', preview } };
  if (!phone) return { status: 409, body: { ok: false, error: 'no-phone', preview } };
  if (!clientHoursOpen(now)) return { status: 409, body: { ok: false, error: 'outside-client-hours', he: 'אין הודעות ללקוחות בין 21:00 ל-09:00', preview } };
  if (!d.sendClient) return { status: 501, body: { ok: false, error: 'send-not-wired' } };
  const first = ((ev && ev.client) || '').split(' ')[0] || 'לקוח יקר';
  const sent = await d.sendClient(env, phone, tmpl, [first, url], { token });
  if (d.auditRecord) await d.auditRecord(env, { kind: 'admin', area: 'חשבוניות', action: 'חשבונית נשלחה שוב מהמרכז', ok: !!(sent && sent.ok), phone, token, detail: url }).catch(() => {});
  return { status: 200, body: { ok: !!(sent && sent.ok), applied: true, error: sent && !sent.ok ? sent.error : undefined, preview } };
}

export async function buildAds(env, d, { range = '30d', fresh = false } = {}) {
  const today = d.ilDate(new Date());
  const r = rangeOf(range, today);
  return cached(env, `opsads:${range}`, 10 * 60e3, fresh, async () => {
    const tr = encodeURIComponent(JSON.stringify({ since: r.from, until: r.to }));
    const fields = 'campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,inline_link_clicks,actions';
    const [ins, leads, clients, fin, traffic] = await Promise.all([
      d.metaAds ? d.metaAds(env, `/${d.META_AD_ACCOUNT}/insights?level=ad&time_range=${tr}&fields=${fields}&limit=500`, 'GET').catch(() => null) : null,
      storeAll(env, 'leads'), storeAll(env, 'clients'),
      buildFinance(env, d, { range, fresh: false }).catch(() => null),
      d.trafficReport ? d.trafficReport(env, Math.min(90, r.days)).catch(() => null) : null]);
    const rows = (ins && ins.ok && ins.data && ins.data.data) || [];
    const revenueByPhone = {};
    for (const e of (fin && fin.revenue && fin.revenue.entries) || []) if (e.phone) { const k = String(e.phone).slice(-9); revenueByPhone[k] = r2((revenueByPhone[k] || 0) + e.sum); }
    for (const c of clients) if (c.phone && c.paid_sum && !revenueByPhone[String(c.phone).slice(-9)]) revenueByPhone[String(c.phone).slice(-9)] = num(c.paid_sum);
    const inRange = l => { const day = l.created_at ? ilDay(Date.parse(l.created_at)) : ''; return day >= r.from && day <= r.to; };
    /* variable cost per paying client (WhatsApp + calls + hostess pay), keyed like revenueByPhone */
    const costByPhone = {}, byTok8 = {}; for (const c of clients) if (c.phone && c.token) byTok8[String(c.token).slice(0, 8)] = String(c.phone).slice(-9);
    for (const e of (fin && fin.events) || []) { const ph = byTok8[e.tok8]; if (ph) costByPhone[ph] = r2((costByPhone[ph] || 0) + (e.msgs_cost || 0) + (e.calls_cost || 0) + (e.hostess_pay || 0)); }
    const tree = adsTree(rows, { leads: leads.filter(inRange), revenueByPhone, costByPhone });
    const revenue = fin && fin.revenue ? fin.revenue.total : null;
    return { ok: true, at: new Date().toISOString(), range: r, ...tree, shalev_campaign: SHALEV_CAMPAIGN,
      blended: { revenue, spend: tree.totals.spend, roas: revenue != null && tree.totals.spend > 0 ? r2(revenue / tree.totals.spend) : null },
      traffic: traffic ? { days: traffic.days || traffic.series || null, today: traffic.today || null, totals: traffic.totals || null } : null,
      meta_error: ins && !ins.ok ? JSON.stringify(ins.data || '').slice(0, 200) : (ins ? '' : 'no META_ADS_TOKEN') };
  });
}

function wabaToken(env, d, key) { return key === 'guests' || key === 'portfolio' ? env.WA_TOKEN_GUESTS : env.WA_TOKEN; }
/* ONE request per WABA; paging followed only when Meta says there is more, and only
   while the shared page allowance lasts (subrequest cap: see buildTemplates). */
async function listTemplates(env, d, w, fetchFn = fetch, allowance = { extra: 2 }) {
  const tok = wabaToken(env, d, w.key); if (!tok) return { ...w, templates: [], error: 'no-token' };
  const out = []; let url = `https://graph.facebook.com/v21.0/${w.waba}/message_templates?fields=name,status,category,quality_score,rejected_reason,id,last_updated_time,language&limit=200`;
  for (let i = 0; url; i++) {
    const res = await fetchFn(url, { headers: { Authorization: 'Bearer ' + tok } }).catch(() => null);
    const j = res ? await res.json().catch(() => null) : null;
    if (!j || !j.data) return { ...w, templates: out, error: (j && j.error && j.error.message) || 'http ' + (res ? res.status : 'unreachable') };
    out.push(...j.data); url = j.paging && j.paging.next;
    if (url && allowance.extra-- <= 0) { return { ...w, templates: out, error: 'paging-capped' }; }
  }
  return { ...w, templates: out };
}
const TPL_TTL = 10 * 60e3, TPL_AUDIT_OPS = 10;
export const tplKey = range => 'ops:templates:' + range;
/* Subrequest budget per cold call: KV cache get 1 + WABA lists 3 (+≤2 paging) + tplseen get/put 2
   + audit ops ≤10 (list + record reads, one queryEx) + cache put 1 = ≤19. Warm call: 1. */
export async function buildTemplates(env, d, { fresh = false, days = 7, range = null, fetchFn = fetch } = {}) {
  const rg = range || (days + 'd'); const nd = Math.max(1, Math.min(30, parseInt(rg, 10) || 7)); const key = tplKey(nd + 'd');
  let hit = null;
  if (env.RATE) { try { hit = JSON.parse((await env.RATE.get(key)) || 'null'); } catch { hit = null; } }
  if (!fresh && hit && Date.now() - hit.at < TPL_TTL) return { ...hit.data, cached: true };
  try {
    const allowance = { extra: 2 };
    const lists = await Promise.all(WABAS.map(w => listTemplates(env, d, w, fetchFn, allowance)));
    if (lists.every(w => w.error && !w.templates.length)) throw new Error('all-wabas-failed');
    let stats = [], partial = false;
    try {
      const today = ilDay(Date.now()).replace(/-/g, ''), from = ilDay(Date.now() - (nd - 1) * 86400e3).replace(/-/g, '');
      const q = await d.auditQueryEx(env, { from, to: today, limit: 20000, budget: TPL_AUDIT_OPS });
      const rows = (q.items || []).map(compactRecord).filter(Boolean);
      stats = computeTemplateStats(rows, { now: Date.now() }).rows; partial = !!q.truncated;
    } catch { partial = true; }
    const seen0 = jp(env.RATE ? await env.RATE.get('tplseen') : null) || {};
    const seen = updateSeen(seen0, lists, new Date().toISOString());
    if (env.RATE) await env.RATE.put('tplseen', JSON.stringify(seen)).catch(() => {});
    const data = { ok: true, at: new Date().toISOString(), days: nd, stats_partial: partial, wabas: WABAS, ...aggregateTemplates(lists, stats, { seen }) };
    if (env.RATE) await env.RATE.put(key, JSON.stringify({ at: Date.now(), data }), { expirationTtl: 7 * 86400 }).catch(() => {});
    return { ...data, cached: false };
  } catch (e) {
    if (hit && hit.data) return { ...hit.data, cached: true, stale: true, stale_error: String((e && e.message) || e).slice(0, 120) };
    return { ok: false, error: 'templates-unavailable', detail: String((e && e.message) || e).slice(0, 120), templates: [], by_status: {}, errors: [] };
  }
}
export async function templateVariant(env, d, b, fetchFn = fetch) {
  const w = WABAS.find(x => x.key === b.waba); if (!w) return { status: 400, body: { ok: false, error: 'unknown-waba', wabas: WABAS.map(x => x.key) } };
  const tok = wabaToken(env, d, w.key); if (!tok) return { status: 503, body: { ok: false, error: 'no-token' } };
  const name = String(b.name || ''), nn = String(b.new_name || '');
  const res = await fetchFn(`https://graph.facebook.com/v21.0/${w.waba}/message_templates?name=${encodeURIComponent(name)}&fields=name,language,category,components`, { headers: { Authorization: 'Bearer ' + tok } }).catch(() => null);
  const j = res ? await res.json().catch(() => null) : null;
  const src = ((j && j.data) || []).find(t => t.name === name);
  const v = variantPayload(src, nn); if (v.error) return { status: 400, body: { ok: false, error: v.error } };
  if (String(b.confirm || '') !== nn) return { status: 200, body: { ok: true, applied: false, confirm_required: nn, preview: v.payload } };
  const pr = await fetchFn(`https://graph.facebook.com/v21.0/${w.waba}/message_templates`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(v.payload) }).catch(() => null);
  const pj = pr ? await pr.json().catch(() => ({})) : {};
  if (env.RATE) for (const r of ['7d', '14d', '30d']) await env.RATE.delete(tplKey(r)).catch(() => {});
  return { status: 200, body: { ok: !!(pr && pr.ok), applied: true, meta: pj } };
}

export async function buildFeedback(env, d, { fresh = false, group = 'week' } = {}) {
  return cached(env, 'opsfb:' + group, 5 * 60e3, fresh, async () => {
    const raw = await d.snapshotCached(env).catch(() => null);
    const evs = {}; for (const r of ((raw && raw.events && raw.events.values) || [])) { const t = String(r[1] || '').trim(); if (t) evs[t] = { name: String(r[34] || r[2] || '').trim(), client: String(r[2] || '').trim(), occasion: String(r[5] || '').trim(), date: String(r[6] || '').trim().slice(0, 10), plan: String(r[31] || '').trim() }; }
    const all = await kvMap(d, env, 'fb:');
    const list = [];
    for (const [k, s] of Object.entries(all)) {
      const v = jp(s); if (!v) continue;
      const [token, who] = k.replace(/^fb:/, '').split(':');
      list.push({ token, who: who === '2' ? 2 : 1, ...(evs[token] || {}), nps: v.nps || null, exp: v.exp || null, route: v.route || '', note: v.note || '', at: v.at || v.note_at || '', clicked_clip: v.clicked_clip || '', clicked_review: v.clicked_review || '', left: v.left || '' });
    }
    list.sort((x, y) => String(y.at).localeCompare(String(x.at)));
    return { ok: true, at: new Date().toISOString(), feedback: list, ...feedbackRollup(list, { group }) };
  });
}

/* ── 22/12/2026: ONE profit calculation ─────────────────────────────────────────────────────────
   profitInputs gathers every row from 2026-09-01; profit.js does all the arithmetic. buildFinance, the periodic
   report, the per-event list, /api/cost-log and the MCP finance tool all read buildProfit, so they cannot disagree. */
const strip = (o, p) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [String(k).replace(p, ''), v]));
const FLAT = FLAT_OTHER;   /* fx.js. BAKED_USD (fx.js): wacost / the fixed list were written in ₪ at the old flat 3.7: turned back to USD, then priced by the day's rate */
const FAILED_RE = /fail|declin|unsuccess|נכשל|נדח/i;
export async function profitInputs(env, d, { fresh = false } = {}) {
  const today = d.ilDate(new Date()), months = monthsFrom(PROFIT_FROM, today);
  const raw = await d.snapshotCached(env).catch(() => null), events = eventsForMoney(raw, d);
  const pay = await payRowsByDay(env, d, { from: PROFIT_FROM, today, maxFill: 30 });
  const growtx = env.RATE ? jp(await env.RATE.get('growtx').catch(() => null)) || [] : [];
  const refunds = (await readRefunds(env)).filter((x) => String(x.day) >= PROFIT_FROM), refundedTok8 = new Set(refunds.map((x) => x.tok8));
  const ppd = d.parsePaidDesc || (() => null);
  const entries = mergeGrowTx(revenueEntries(pay.items, events, { parsePaidDesc: ppd, refundedTok8 }), growtx, { parsePaidDesc: ppd }).filter((e) => e.day >= PROFIT_FROM && e.day <= today);
  const [fee, fixedcost, costman, asg, vx, share, fixedRec, fxr, morning] = await Promise.all([loadFeeCfg(env),
    kvMap(d, env, 'fixedcost:').then((o) => strip(o, /^fixedcost:/)), kvMap(d, env, 'costman:').then((o) => strip(o, /^costman:/)), storeAll(env, 'hostess_assignments'), loadVexp(env, months), loadShare(env), loadFixed(env, today.slice(0, 7)),
    loadFx(env, today, { fresh }), loadMorningCheck(env)]);
  /* the per-day KV maps (hundreds of reads) are read only for what the real source did not give: one request has a read allowance,
     and the 09:00 tick shares it with the pacer */
  const lazy = (p) => kvMap(d, env, p + ':').then((o) => strip(o, new RegExp('^' + p + ':')));
  let [wameta, adsact] = await Promise.all([loadMetaWa(env, d, months, today, { fresh }), loadMetaAds(env, d, months, today, { fresh })]);
  let wacost = {}, wastat = {}, shircost = {}, smscost = {}, adspend = {};
  const hasTop = (m) => (vx[m] || []).some((r) => isCallVendor(r.vendor) && rowCounted(r, share) && !FAILED_RE.test(String(r.desc || '')));
  if (months.some((m) => !(wameta[m] && wameta[m].ok && wameta[m].usd > 0))) {
    [wacost, wastat] = await Promise.all([lazy('wacost'), lazy('wastat')]);
    const sentDays = Object.entries(wastat).filter(([, v]) => Number((jp(v) || {}).tmpl) > 0).map(([day]) => day);
    for (const m of months) if (wameta[m] && wameta[m].ok && !(wameta[m].usd > 0) && sentDays.some((x) => String(x).slice(0, 7) === m)) wameta[m] = { ok: false, error: 'meta-returned-no-spend-for-a-month-with-sends' };
  }
  if (months.some((m) => !hasTop(m))) [shircost, smscost] = await Promise.all([lazy('shircost'), lazy('smscost')]);
  if (months.some((m) => !(adsact[m] && adsact[m].ok))) adspend = await lazy('adspend');
  const costs = [], inM = (day, m) => String(day).slice(0, 7) === m;
  for (const m of months) {
    /* WhatsApp: Meta's own spend per WABA; only when Meta did not answer, the old per-day estimate, labelled */
    const wm = wameta[m];
    if (wm && wm.ok) { for (const [day, usd] of Object.entries(wm.days || {})) if (usd > 0) costs.push({ line: 'wa', name: 'WhatsApp · Meta', day, usd, verified: true, source: 'meta-pricing_analytics' }); }
    else for (const day of new Set([...Object.keys(wacost), ...Object.keys(wastat)])) { if (!inM(day, m)) continue;
      const usd = wacost[day] != null ? (Number(wacost[day]) || 0) / BAKED_USD : (Number((jp(wastat[day]) || {}).tmpl) || 0) * 0.0053;
      costs.push({ line: 'wa', name: 'WhatsApp · הערכה', day, usd, verified: false, source: 'estimate' }); }
    /* calls + SMS: the carrier's real top-up receipts when the month has any, else the metered usage (no bill behind it) */
    const rows = (vx[m] || []).filter((r) => rowCounted(r, share)).map((r) => ({ ...r, failed: FAILED_RE.test(String(r.desc || '')) }));
    const money = (r) => (r.currency === 'USD' ? { usd: r.amount } : { ils: r.amount * (FLAT[r.currency] || 1) });
    const tops = rows.filter((r) => isCallVendor(r.vendor));
    if (tops.some((r) => !r.failed)) for (const r of tops) costs.push({ line: 'calls', name: chargeLabel(r), day: r.day, ...money(r), vendor: r.vendor, receipt: true, verified: true, failed: r.failed, source: 'receipt:' + r.ref });   /* 22/12: the receipt number travels with the row (books.js), as on the tools below */
    else { for (const [day, v] of Object.entries(shircost)) if (inM(day, m)) costs.push({ line: 'calls', name: 'Retell · שימוש', day, usd: (Number(v) || 0) / 100, vendor: 'retell', verified: false, source: 'usage' });
      for (const [day, v] of Object.entries(smscost)) if (inM(day, m)) costs.push({ line: 'calls', name: 'Telnyx · SMS', day, usd: (Number(v) || 0) / 100, vendor: 'telnyx', verified: false, source: 'usage' }); }
    /* ads: the ad account's own spend; the hand-kept number only when Meta did not answer */
    const aa = adsact[m];
    if (aa && aa.ok) costs.push({ line: 'ads', name: 'Meta ads', day: m + '-01', ils: aa.ils, verified: true, source: 'meta-insights:' + aa.account_id });
    else if (Number(adspend[m]) > 0) costs.push({ line: 'ads', name: 'Meta ads · רישום ידני', day: m + '-01', ils: Number(adspend[m]), verified: false, source: 'kv-adspend' });
    /* real receipts of the tools, then the fixed list (profit.js drops a fixed line whose vendor has a receipt this month) */
    for (const r of rows.filter((x) => !isCallVendor(x.vendor))) costs.push({ line: 'fixed', name: chargeLabel(r), day: r.day, ...money(r), vendor: r.vendor, receipt: true, verified: true, failed: r.failed, source: 'receipt:' + r.ref });
    for (const x of fixedForMonth(fixedRec, m, jp(fixedcost[m]) || []).items) { if (x.unknown || !(x.ils > 0)) continue;
      const day = `${m}-${String(Math.min(28, Number(x.day) || 10)).padStart(2, '0')}`, vendor = vendorOf(x.id) || vendorOf(x.name);
      costs.push({ line: 'fixed', name: x.name, day, ...(x.usd != null ? { usd: x.usd } : x.id === 'cf_workers' ? { usd: x.ils / BAKED_USD } : { ils: x.ils }), vendor, recurring: true, verified: false, source: x.recurring ? 'fixed-list' : 'manual-month' }); }
    for (const [v, ils] of Object.entries(jp(costman[m]) || {})) if (Number(ils) > 0) costs.push({ line: 'manual', name: v, day: m + '-01', ils: Number(ils), vendor: vendorOf(v), verified: false, source: 'manual' });
  }
  /* 29/12: the hostess pay of an event = its assignment pay, else its pay-clock shifts (the rows of the pay screen). Before this only the
     assignment store was read, it was empty, and a ₪1,990 hostess event showed a 95% margin. A shift with no pay yet is `missing`, not 0. */
  const shiftRows = env.RATE && d.kvPrefix ? await readShifts(env, { kvPrefix: d.kvPrefix }).then((x) => x.shifts).catch(() => []) : [];
  /* Richard 29/12: his own shifts and Shalev's cost nothing. KV cfg:unpaid_staff = the phones whose shifts are not a cost (the owner is always one). */
  const unpaid = env.RATE ? jp(await env.RATE.get('cfg:unpaid_staff').catch(() => null)) : null;
  const hc = hostessCosts(asg, shiftRows, { own: [env.OWNER_PHONE || OWNER_PHONE, ...(Array.isArray(unpaid) ? unpaid : [])] }), asgByTok = hc.byTok, hostessMissing = hc.missing;
  for (const c of hc.rows) costs.push(c);
  /* 22/12 (Richard): the costs typed on an event (evextra:<tok8>) are a cost of the month of their day. A typed hostess row is not
     counted a second time over the assignment pay of the same event (profit.eventCostRows). */
  const evx = await kvMap(d, env, 'evextra:').then((o) => strip(o, /^evextra:/)).catch(() => ({})), typed = [];
  await recentEventCosts(env, evx);
  for (const [t8, v] of Object.entries(evx)) for (const x of jp(v) || []) typed.push({ tok8: t8, ...x });
  for (const x of typed) if (isHostessLabel(x.label) && Number(x.ils) > 0) delete hostessMissing[x.tok8];   /* the pay was typed on the event itself */
  const extraByTok = {};
  for (const c of eventCostRows(typed.filter((x) => String(x.day || '') >= PROFIT_FROM && String(x.day || '') <= today.slice(0, 7) + '-31'), asgByTok)) { costs.push(c); if (!c.covered && c.tok8) extraByTok[c.tok8] = r2((extraByTok[c.tok8] || 0) + c.ils); }
  /* the fee of each payment, per event: by the token in the payment, else the Grow reference the sheet keeps, else the payer's phone */
  const byRef = {}, byPhone = {}; for (const e of events) { if (e.ref) byRef[e.ref] = e.tok8; const p9 = String(e.phone || '').slice(-9); if (p9) byPhone[p9] = byPhone[p9] === undefined ? e.tok8 : ''; }
  const tokOf = (e) => e.tok8 || byRef[e.ref] || byPhone[String(e.phone || '').slice(-9)] || '';
  return { today, months, events, entries, refunds, costs, extraByTok, hostessByTok: asgByTok, hostessMissing, alcoholPay: hc.alcohol || {}, fx: fxr.rates || {}, actual: fee.actual || {}, share, tokOf,
    flags: { truncated: !!pay.truncated, gaps: morning && morning.ok ? morning.gaps : null },
    sources: { fx: { ok: !!fxr.ok, last: fxr.last || '', stale: !!fxr.stale, error: fxr.error || '' }, payments_read_cut: !!pay.truncated, payments_from: pay.oldest_ts ? new Date(pay.oldest_ts).toISOString().slice(0, 10) : '',
      whatsapp: Object.fromEntries(months.map((m) => [m, wameta[m] && wameta[m].ok ? { ok: true, usd: wameta[m].usd, wabas: wameta[m].wabas } : { ok: false, error: (wameta[m] && wameta[m].error) || 'not-read' }])),
      ads: Object.fromEntries(months.map((m) => [m, adsact[m] && adsact[m].ok ? { ok: true, ils: adsact[m].ils, account_id: adsact[m].account_id } : { ok: false, error: (adsact[m] && adsact[m].error) || 'not-read' }])),
      morning: morning ? { ok: !!morning.ok, at: morning.at, count: morning.count, gap_ils: morning.gap_ils } : null } };
}
/* the overview table of the admin page: one line per paid event, from the finance answer (same builder, same 5-minute cache), nothing computed again */
export async function buildEventLines(env, d, { fresh = false } = {}) {
  const f = await buildFinance(env, d, { range: '90d', fresh });
  if (!f || !f.profit) return { ok: false, error: (f && f.profit_error) || 'profit-not-built', events: [], cancelled: [] };
  const slim = ({ token: _t, ...x }) => x;
  return { ok: true, at: f.at, cached: !!f.cached, vat_pct: f.profit.vat_pct, events: (f.profit.events || []).map(slim), cancelled: (f.profit.cancelled_events || []).map(slim) };
}
/* what every surface shows: the months, the same months in the screen's row shape, and the events by the same rule */
export function profitBlock(pr, eventRows = null) {
  const { fee_by_tok, extra_by_tok, addon_by_tok, hostess_by_tok, hostess_missing, alcohol_by_tok, cached: _c, ...rest } = pr; const pnl = pr.months.map((m) => ({ ...asPnl(m), fixed_items: m.lines.filter((l) => l.line === 'fixed').map((l) => ({ name: l.name, ils: l.ils, actual: !!l.verified })), wa_estimated: m.unverified.includes('wa'), calls_estimated: m.unverified.includes('calls') }));
  const v = eventRows ? eventView(eventRows, pr) : null;
  return { ...rest, pnl, growth: growth(pnl), ...(v ? { events: v.events, events_profit: v.events_profit, unattributed: v.unattributed } : {}) };
}
export async function buildProfit(env, d, { fresh = false } = {}) {
  return cached(env, 'profit:v1', 10 * 60e3, fresh, async () => {
    const x = await profitInputs(env, d, { fresh });
    const rep = profitReport({ entries: x.entries, refunds: x.refunds, costs: x.costs, fx: x.fx, actual: x.actual, share: x.share, today: x.today, flags: x.flags });
    const feeByTok = {};
    for (const e of x.entries) { const t = x.tokOf(e); if (t) feeByTok[t] = r2((feeByTok[t] || 0) + feeExVat(e, { actual: x.actual }).ils); }
    /* the payment rows of this build, for the daily Morning check: it must not gather everything a second time in the same tick */
    if (env.RATE) await env.RATE.put('profit:rows', JSON.stringify({ at: Date.now(), today: x.today, entries: x.entries.map((e) => ({ day: e.day, sum: e.sum, ref: e.ref })), refunds: x.refunds.map((r) => ({ day: r.day, amount_ils: r.amount_ils })) }), { expirationTtl: 3600 }).catch(() => {});
    /* 22/12: the same payments, refunds and fees per DAY, for the journal on the money page. Each month's days add up to the month above. */
    const incomeDays = {}, D = (day) => (incomeDays[day] = incomeDays[day] || { revenue: 0, refunds: 0, fees: 0, payments: 0 });
    for (const e of x.entries) { const o = D(e.day); o.revenue = r2(o.revenue + (Number(e.sum) || 0)); o.fees = r2(o.fees + feeExVat(e, { actual: x.actual }).ils); o.payments++; }
    for (const r of x.refunds) { if (!r.day) continue; const o = D(r.day); o.refunds = r2(o.refunds + (Number(r.amount_ils) || 0)); }
    return { ok: true, at: new Date().toISOString(), ...rep, income_days: incomeDays, fee_by_tok: feeByTok, extra_by_tok: x.extraByTok || {}, hostess_by_tok: x.hostessByTok || {}, hostess_missing: x.hostessMissing || {}, addon_by_tok: addonByTok(x.entries, x.tokOf), alcohol_by_tok: { income: alcoholIncome(x.entries, x.tokOf), pay: x.alcoholPay || {} }, sources: x.sources };
  });
}
/* the Slack key of the open gap: the documents (or payment refs) that make it, so the same gap is one condition and another document is a new one */
export const morningGapKey = (list) => ((list || []).length ? 'morning_gap:' + [...new Set(list.map((x) => String(x.number || x.ref || x.kind)))].sort().join(',').slice(0, 90) : '');
/* the daily two-way check: Morning documents against payment rows. Returns the gaps; the caller alerts (Slack, never WhatsApp). */
export async function morningCheck(env, d) {
  let x = env.RATE ? jp(await env.RATE.get('profit:rows').catch(() => null)) : null;
  if (!x || !(Date.now() - x.at < 30 * 60e3) || x.today !== d.ilDate(new Date())) { await buildProfit(env, d, { fresh: false }); x = env.RATE ? jp(await env.RATE.get('profit:rows').catch(() => null)) : null; }
  if (!x) x = await profitInputs(env, d, {});
  const rec = await runMorningCheck(env, { entries: x.entries, refunds: x.refunds, today: x.today });
  if (rec.ok && env.RATE) await env.RATE.delete('profit:v1').catch(() => {});   /* the months re-read the fresh gaps */
  return rec;
}
