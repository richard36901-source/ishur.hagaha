/* Who did not get a wave message, per event: dead numbers (wdead:), guests with strikes
   (wfail:) and guests with only a failure code (wferr:), each one only while no wsent:
   says the message went out since. Moved out of index.js on 29/12/26 so it has a test. */
import { normPhone, kvPrefixPar } from './lib.js';

export async function undeliveredByEvent(env, raw) {
  /* 29/12 (Richard: "מה קורה עם כל אלה שנשלח אליהם ונכשל? אמור היה לצאת כבר אתמול"): this scan read ~5,000 keys one after the
     other (9 minutes in the morning job), so the pacer tick that carries the daily retry was cut off before it reopened anybody,
     two days in a row. The three lists and the "was it sent since" marks are now read in parallel, 40 at a time. Same result. */
  const out = {};
  const [fails, dead, errs] = await Promise.all([kvPrefixPar(env, 'wfail:'), kvPrefixPar(env, 'wdead:'), kvPrefixPar(env, 'wferr:')]);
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
