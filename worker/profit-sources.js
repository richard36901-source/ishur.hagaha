/* profit-sources.js — the outside numbers profit.js needs, each read once and kept in KV (22/12/2026):
   · fxusd            Bank of Israel representative USD rate per day, from 2026-09-01
   · wameta:<month>   Meta's own WhatsApp spend per WABA per day (USD), pricing_analytics
   · adsact:<month>   Meta's own ad spend of ad account META_AD_ACCOUNT only (ILS)
   · morningchk       Morning documents against payment rows (the daily two-way check)
   A closed month is read once and kept; the running month is read again every few hours.
   Every reader answers { ok:false, error } instead of guessing: the caller then labels its line unverified. */
import { PROFIT_FROM, monthsFrom, morningGaps, isIshurDoc } from './profit.js';
import { token as morningToken } from './invoice.js';

const jp = (s) => { try { return JSON.parse(s); } catch { return null; } };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const GRAPH = 'https://graph.facebook.com/v21.0';
const GUEST_WABA = '1378764257421712', PORTFOLIO_WABA = '2815615772154486';
const HOURS = 3600e3;
export const AD_ACCOUNT = 'act_1944903292858482';   /* ishur's ad account; nothing else is ever summed */
const nextMonth = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
const kvGet = async (env, k) => (env.RATE ? jp(await env.RATE.get(k).catch(() => null)) : null);
const kvPut = async (env, k, v, ttl) => { if (env.RATE) await env.RATE.put(k, JSON.stringify(v), ttl ? { expirationTtl: ttl } : undefined).catch(() => {}); };

/* ── Bank of Israel ── */
export function parseBoiCsv(text) {
  const lines = String(text || '').trim().split(/\r?\n/); if (lines.length < 2) return {};
  const head = lines[0].split(','), iDay = head.indexOf('TIME_PERIOD'), iVal = head.indexOf('OBS_VALUE'); if (iDay < 0 || iVal < 0) return {};
  const out = {};
  for (const l of lines.slice(1)) { const c = l.split(','), day = String(c[iDay] || '').slice(0, 10), v = Number(c[iVal]); if (/^\d{4}-\d{2}-\d{2}$/.test(day) && v > 2 && v < 6) out[day] = v; }
  return out;
}
export async function loadFx(env, today, { fetchFn = fetch, fresh = false } = {}) {
  const c = await kvGet(env, 'fxusd');
  const last = c && c.rates ? Object.keys(c.rates).sort().pop() : '';
  if (!fresh && c && c.rates && Date.now() - c.at < 12 * HOURS && last) return { ok: true, rates: c.rates, last, at: c.at };
  const url = `https://edge.boi.gov.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0/RER_USD_ILS?startperiod=${PROFIT_FROM.slice(0, 8)}01&endperiod=${today}&format=csv`;
  let why = '';
  const res = await fetchFn(url, { headers: { Accept: 'text/csv, */*', 'User-Agent': 'Mozilla/5.0 (compatible; ishur-finance/1.0)', 'Accept-Language': 'en' } }).catch((e) => { why = 'fetch ' + String((e && e.message) || e).slice(0, 80); return null; });
  const body = res ? await res.text().catch(() => '') : '';
  const rates = res && res.ok ? parseBoiCsv(body) : {};
  if (!Object.keys(rates).length) { why = why || `http ${res ? res.status : '?'} ${body.slice(0, 80).replace(/\s+/g, ' ')}`;
    return c && c.rates ? { ok: true, stale: true, rates: c.rates, last, at: c.at, error: why } : { ok: false, error: 'boi-unreachable: ' + why, rates: {} }; }
  const merged = { ...((c && c.rates) || {}), ...rates };
  await kvPut(env, 'fxusd', { at: Date.now(), rates: merged });
  return { ok: true, rates: merged, last: Object.keys(merged).sort().pop(), at: Date.now() };
}

/* ── Meta WhatsApp: actual spend per WABA ── */
async function wabaMonth(w, month, now, fetchFn) {
  const start = Math.floor(Date.parse(month + '-01T00:00:00Z') / 1000), end = Math.min(Math.floor(Date.parse(nextMonth(month) + '-01T00:00:00Z') / 1000), Math.floor(now / 1000));
  const f = `pricing_analytics.start(${start}).end(${end}).granularity(DAILY)`;
  const r = await fetchFn(`${GRAPH}/${w.waba}?fields=${encodeURIComponent(f)}`, { headers: { Authorization: 'Bearer ' + w.tok } }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  const pa = j && j.pricing_analytics && j.pricing_analytics.data;
  if (!pa) return { name: w.name, waba: w.waba, error: (j && j.error && j.error.message) || 'http ' + (r ? r.status : 'unreachable') };
  const days = {};
  for (const blk of pa) for (const p of (blk && blk.data_points) || []) { const t = Number(p && p.start) * 1000; const day = Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 10) : month + '-01'; days[day] = (days[day] || 0) + (Number(p.cost) || 0); }
  return { name: w.name, waba: w.waba, usd: r2(Object.values(days).reduce((a, b) => a + b, 0)), days };
}
/* sentDays: days on which the system itself sent templates (wastat). Meta answering "no spend" for a month that has them is not believed. */
export async function loadMetaWa(env, d, months, today, { fetchFn = fetch, fresh = false, now = Date.now(), sentDays = [] } = {}) {
  const seenW = new Set();
  const wabas = [{ name: 'guests', waba: GUEST_WABA, tok: env.WA_TOKEN_GUESTS }, { name: 'portfolio', waba: PORTFOLIO_WABA, tok: env.WA_TOKEN_GUESTS }, { name: 'client', waba: d.clientWaba ? d.clientWaba(env) : '', tok: d.clientToken ? d.clientToken(env) : '' }].filter((w) => w.tok && w.waba && !seenW.has(w.waba) && seenW.add(w.waba));
  const out = {};
  for (const m of months) {
    const c = await kvGet(env, 'wameta:' + m), cur = m === today.slice(0, 7);
    if (!fresh && c && c.ok && (c.closed || now - c.at < 6 * HOURS)) { out[m] = c; continue; }
    if (!wabas.length) { out[m] = { ok: false, error: 'no-whatsapp-token' }; continue; }
    const per = await Promise.all(wabas.map((w) => wabaMonth(w, m, now, fetchFn)));
    /* the guests WABA is the one that must answer; another WABA the token cannot read is named, not fatal */
    const bad = per.filter((p) => p.error && p.name === 'guests');
    const total0 = per.reduce((t, p) => t + (p.usd || 0), 0);
    if (!bad.length && !(total0 > 0) && sentDays.some((x) => String(x).slice(0, 7) === m)) bad.push({ name: 'guests', error: 'meta-returned-no-spend-for-a-month-with-sends' });
    if (bad.length) { out[m] = c && c.ok ? { ...c, stale: true } : { ok: false, error: bad.map((p) => `${p.name}: ${p.error}`).join(' | ').slice(0, 300), wabas: per.map((p) => ({ name: p.name, waba: p.waba, usd: p.usd, error: p.error })) }; continue; }
    const days = {}; for (const p of per) for (const [day, v] of Object.entries(p.days || {})) days[day] = r2((days[day] || 0) + v);
    /* closed only once Meta had three days after the month's end to settle it */
    const rec = { ok: true, at: now, closed: !cur && now > Date.parse(nextMonth(m) + '-04T00:00:00Z'), days, usd: r2(Object.values(days).reduce((a, b) => a + b, 0)), wabas: per.map((p) => ({ name: p.name, waba: p.waba, usd: p.usd, ...(p.error ? { error: String(p.error).slice(0, 160) } : {}) })) };
    await kvPut(env, 'wameta:' + m, rec); out[m] = rec;
  }
  return out;
}

/* ── Meta ads: actual spend of the one ad account ── */
export async function loadMetaAds(env, d, months, today, { fresh = false, now = Date.now() } = {}) {
  const acct = String(d.META_AD_ACCOUNT || AD_ACCOUNT), id = acct.replace(/^act_/, ''), out = {};
  for (const m of months) {
    const c = await kvGet(env, 'adsact:' + m), cur = m === today.slice(0, 7);
    if (!fresh && c && c.ok && c.account_id === id && (c.closed || now - c.at < 6 * HOURS)) { out[m] = c; continue; }
    if (!d.metaAds || !acct) { out[m] = { ok: false, error: 'no-meta-ads-token' }; continue; }
    const [y, mo] = m.split('-').map(Number), until = cur ? today : `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`;
    const tr = encodeURIComponent(JSON.stringify({ since: m + '-01', until }));
    const r = await d.metaAds(env, `/${acct}/insights?level=account&fields=spend,account_id,account_currency&time_range=${tr}&limit=50`, 'GET').catch(() => null);
    if (!r || !r.ok || !r.data || r.data.error || !Array.isArray(r.data.data)) { out[m] = c && c.ok ? { ...c, stale: true } : { ok: false, error: String((r && r.data && r.data.error && r.data.error.message) || (r ? 'graph ' + r.status : 'no-meta-ads-token')).slice(0, 200) }; continue; }
    const rows = (r.data.data || []).filter((x) => String(x.account_id) === id);     /* this account only, never another one the token can see */
    const cur3 = (rows[0] && rows[0].account_currency) || 'ILS';
    if (cur3 !== 'ILS') { out[m] = { ok: false, error: 'account-currency-' + cur3 }; continue; }
    const rec = { ok: true, at: now, closed: !cur && now > Date.parse(nextMonth(m) + '-04T00:00:00Z'), account_id: id, ils: r2(rows.reduce((t, x) => t + (Number(x.spend) || 0), 0)), until };
    await kvPut(env, 'adsact:' + m, rec); out[m] = rec;
  }
  return out;
}

/* ── Morning documents ── */
const MORNING_API = 'https://api.greeninvoice.co.il/api/v1';
export async function morningDocs(env, { from = PROFIT_FROM, to, fetchFn = fetch } = {}) {
  const tok = await morningToken(env).catch(() => null); if (!tok) return { ok: false, error: 'morning-auth' };
  const docs = [];
  for (let page = 1; page <= 20; page++) {
    const r = await fetchFn(MORNING_API + '/documents/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ page, pageSize: 100, fromDate: from, toDate: to, sort: 'documentDate' }) }).catch(() => null);
    const j = r && r.ok ? await r.json().catch(() => null) : null;
    if (!j || !Array.isArray(j.items)) return { ok: false, error: 'morning-search ' + (r ? r.status : 'unreachable') };
    docs.push(...j.items); if (j.items.length < 100) break;
  }
  /* 320 = invoice-receipt, 330 = credit note; the same Morning account also bills AutoScale, so ishur documents only */
  /* a credit note often says only "זיכוי מלא לחשבונית 1218": it is ishur's when it names an ishur invoice by its number */
  const mine = new Set(docs.filter((x) => x.type === 320 && isIshurDoc(x)).map((x) => String(x.number)));
  const names = (x) => (String(x.description || '').match(/\d{3,}/g) || []).some((n) => mine.has(n));
  return { ok: true, total: docs.length, docs: docs.filter((x) => (x.type === 320 && isIshurDoc(x)) || (x.type === 330 && (isIshurDoc(x) || names(x)))).map((x) => ({ number: String(x.number), type: x.type, day: String(x.documentDate).slice(0, 10), ils: r2(x.amount) })) };
}
/* run the check and keep the answer; buildProfit reads it back to mark a month open */
export async function runMorningCheck(env, { entries, refunds, today, fetchFn = fetch } = {}) {
  const m = await morningDocs(env, { to: today, fetchFn });
  if (!m.ok) return { ok: false, error: m.error, at: new Date().toISOString() };
  await kvPut(env, 'morningdocs', { at: new Date().toISOString(), docs: m.docs }, 40 * 86400);   /* 22/12 books.js: the document numbers, for the invoice column of the money tab */
  const gaps = morningGaps({ docs: m.docs, entries, refunds, to: today });
  const list = Object.entries(gaps).flatMap(([month, g]) => g.map((x) => ({ month, ...x })));
  const rec = { ok: true, at: new Date().toISOString(), day: today, documents: m.docs.length, payments: entries.length, gaps, count: list.length, gap_ils: r2(list.reduce((t, x) => t + x.ils, 0)) };
  await kvPut(env, 'morningchk', rec);
  return rec;
}
export const loadMorningCheck = (env) => kvGet(env, 'morningchk');
export const profitMonths = (today) => monthsFrom(PROFIT_FROM, today);
