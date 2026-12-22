/* fx.js — the ONE way a USD amount becomes ₪ on every money screen (22/12/2026, Richard).
   The rate is the Bank of Israel representative rate of the charge's own day: the table profit-sources.loadFx reads
   (KV `fxusd`) through the lookup profit.fxTable. There is no second reader and no second lookup.
   A day with no published rate takes the last one before it. When the table cannot be read at all the flat
   FX_FALLBACK is used and the view says so (fallback: true): every answer that shows money carries that state.

   · fxView(rates, meta)   pure. { rate(day), ils(usd, day), unbake(ils, day), quote(day), ok, fallback, stale, last, error }
   · fxFor(env, today)     reads the table (kept a few minutes per isolate), never throws
   · fxOf(env, d, today)   what the route builders call: the injected reader d.fx, else the labelled fallback
   · fxInfo(fx, today)     the small object an answer shows: the real rate of today, or the fallback with its reason

   BAKED_USD: amounts that were WRITTEN in ₪ at the old flat 3.7 (wacost:<day>, the audit `cost` of a call, evcost) are
   turned back to USD by that same 3.7 and then priced by the day's rate. EUR / GBP have no table: they stay flat, labelled. */
import { fxTable, FX_FALLBACK } from './profit.js';
import { loadFx } from './profit-sources.js';

export { FX_FALLBACK };
export const BAKED_USD = 3.7;
export const FLAT_OTHER = { EUR: 4, GBP: 4.7 };
const r4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

export function fxView(rates, meta = {}) {
  const table = rates && typeof rates === 'object' ? rates : {};
  const quote = fxTable(table), has = Object.keys(table).some((k) => Number(table[k]) > 0);
  const first = has ? Object.keys(table).filter((k) => Number(table[k]) > 0).sort()[0] : '';
  /* a day before the table's first day (it starts 2026-09-01) takes the first published rate: the nearest real one, never the flat one */
  const rate = (day) => { const k = String(day || '').slice(0, 10) || '9999-99-99', q = quote(k); return q.fallback && has ? Number(table[first]) : q.rate; };
  return { quote, rate, ils: (usd, day) => (Number(usd) || 0) * rate(day), unbake: (ils, day) => { const r = rate(day), n = Number(ils) || 0; return r === BAKED_USD ? n : n / BAKED_USD * r; },
    ok: has && meta.ok !== false, fallback: !has, stale: !!meta.stale, last: meta.last || (has ? Object.keys(table).sort().pop() : ''),
    error: has ? (meta.stale ? String(meta.error || '') : '') : String(meta.error || 'fx-table-not-read') };
}
/* `none`: nobody asked for the table (a pure call, a test). A reader that asked and failed has fallback without `none`: that one is an alert. */
export const NO_FX = { ...fxView({}, { ok: false, error: 'fx-table-not-read' }), none: true };

const memo = new WeakMap();   /* per KV binding: one read serves the requests of the next minutes */
const MEMO_MS = 5 * 60e3;
export async function fxFor(env, today, { fresh = false, fetchFn } = {}) {
  const key = env && env.RATE && typeof env.RATE === 'object' ? env.RATE : null, hit = key && memo.get(key);
  if (!fresh && hit && Date.now() - hit.at < MEMO_MS && hit.today === today) return hit.view;
  let r = null;
  try { r = await loadFx(env, today, { fresh, ...(fetchFn ? { fetchFn } : {}) }); } catch (e) { r = { ok: false, rates: {}, error: 'fx-read-threw: ' + String((e && e.message) || e).slice(0, 80) }; }
  const view = fxView((r && r.rates) || {}, r || {});
  if (key) memo.set(key, { at: Date.now(), today, view });
  return view;
}
export async function fxOf(env, d, today) {
  if (d && typeof d.fx === 'function') { try { const v = await d.fx(env, today); if (v && typeof v.rate === 'function') return v; } catch (e) { /* the labelled fallback below */ } }
  return NO_FX;
}
/* what an answer shows next to its ₪: never a bare flat number without its label */
export function fxInfo(fx, today) {
  const v = fx || NO_FX, q = v.quote(String(today || '9999-99-99'));
  return { source: v.fallback ? 'fallback' : 'bank-of-israel', usd_ils: r4(q.rate), rate_day: q.day || '', last: v.last || '', fallback: !!v.fallback, stale: !!v.stale,
    ...(v.error ? { error: v.error } : {}),
    he: v.fallback ? 'שער חלופי ' + FX_FALLBACK + ' (שער בנק ישראל לא נקרא)' : 'שער יציג של בנק ישראל ליום החיוב' + (v.stale ? ' (הטבלה לא התעדכנה)' : '') };
}
