/* Who did not get a wave message, per event: dead numbers (wdead:), guests with strikes
   (wfail:) and guests with only a failure code (wferr:), each one only while no wsent:
   says the message went out since. Moved out of index.js on 29/12/26 so it has a test. */
import { normPhone, kvPrefixPar } from './lib.js';

/* 29/12 the send board: `only` = one event's token → the same scan over that event's keys alone (a few dozen keys, not ~5,000).
   The rule below is not touched: one rule for the morning list, the daily retry, "retry-failed" and the board. */
export async function undeliveredByEvent(env, raw, { only = '' } = {}) {
  /* 29/12 (Richard: "מה קורה עם כל אלה שנשלח אליהם ונכשל? אמור היה לצאת כבר אתמול"): this scan read ~5,000 keys one after the
     other (9 minutes in the morning job), so the pacer tick that carries the daily retry was cut off before it reopened anybody,
     two days in a row. The three lists and the "was it sent since" marks are now read in parallel, 40 at a time. Same result. */
  const out = {};
  const scoped = async p => { if (!only) return kvPrefixPar(env, p); const o = await kvPrefixPar(env, p + only + ':'); return Object.fromEntries(Object.entries(o).map(([k, v]) => [only + ':' + k, v])); };
  const [fails, dead, errs] = await Promise.all([scoped('wfail:'), scoped('wdead:'), scoped('wferr:')]);
  const names = {};
  for (const g of (raw && raw.guests && raw.guests.values) || []) { const p = normPhone(g[4] || ''); if (p) names[p] = String(g[3] || '').trim(); }
  const evName = {}; for (const e of (raw && raw.events && raw.events.values) || []) evName[String(e[1] || '').trim()] = String(e[34] || e[2] || '').trim();
  const ids = [...new Set([...Object.keys(dead), ...Object.keys(fails), ...Object.keys(errs)])], sent = {};
  for (let i = 0; i < ids.length; i += 40) { const part = ids.slice(i, i + 40); const vals = await Promise.all(part.map(id => env.RATE.get('wsent:' + id).catch(() => null))); part.forEach((id, j) => { sent[id] = !!vals[j]; }); }
  const add = (id, row) => { const [token, wave, phone] = id.split(':'); (out[token] = out[token] || { name: evName[token] || token.slice(0, 8), list: [] }).list.push({ phone, name: names[phone] || '', wave, ...row }); };
  for (const [id, v] of Object.entries(dead)) if (!sent[id]) add(id, { kind: 'dead', code: v });
  for (const id of Object.keys(fails)) { if (id in dead) continue; if (!sent[id]) add(id, { kind: 'retry', code: errs[id] || '' }); }
  /* Richard 21/10 (Hadar, 100 guests): a send refused by Meta's daily cap (131048) left only wferr behind, so the retry list
     never saw it and the wave closed over it. Count every wferr without a wsent as undelivered. */
  for (const [id, v] of Object.entries(errs)) { if (id in dead || id in fails) continue; if (!sent[id]) add(id, { kind: 'held', code: v || '' }); }
  return out;
}

/* 29/12 (Richard: "כל שליחה שיוצאת תופיע שם"): the guests a retry reopened on a day, per event and wave, written by the
   very step that reopens them (the daily retry in runPacer, "retry-failed", a board send to "only who failed").
   reopen:<day> = { at, by: { <tok8>: { w1: n, w2: n … } } }. The send board reads it to show the resend on the day it
   really leaves. A count only: it sends nothing and nothing reads it to decide a send. */
export const REOPEN_KEY = day => 'reopen:' + day;
export async function noteReopen(env, day, token, list) {
  if (!env || !env.RATE || !day || !token) return null;
  const add = {};
  for (const g of list || []) { const w = 'w' + String((g && g.wave) || ''); if (/^w[1-4]$/.test(w)) add[w] = (add[w] || 0) + 1; }
  if (!Object.keys(add).length) return null;
  let rec = null; try { rec = JSON.parse((await env.RATE.get(REOPEN_KEY(day))) || 'null'); } catch {}
  rec = rec && rec.by ? rec : { by: {} };
  /* a guest is counted once a day per wave, however many times the step runs (a pacer tick that was cut repeats it) */
  const t8 = String(token).slice(0, 8), seen = new Set(((rec.p = rec.p || {})[t8]) || []);
  for (const g of list || []) { const w = String((g && g.wave) || ''); if (/^[1-4]$/.test(w) && g.phone) seen.add(w + ':' + g.phone); else if (/^[1-4]$/.test(w)) seen.add(w + ':?' + seen.size); }
  rec.p[t8] = [...seen];
  const cur = rec.by[t8] = {};
  for (const k of seen) { const w = 'w' + k[0]; cur[w] = (cur[w] || 0) + 1; }
  rec.at = new Date().toISOString();
  await env.RATE.put(REOPEN_KEY(day), JSON.stringify(rec), { expirationTtl: 40 * 86400 }).catch(() => {});
  return rec;
}
export async function readReopens(env, days) {
  const out = {};
  await Promise.all((days || []).map(async day => { try { const r = JSON.parse((await env.RATE.get(REOPEN_KEY(day))) || 'null'); if (r && r.by) out[day] = r.by; } catch {} }));
  return out;
}
