/* 09/12/2026 Richard: a hostess-only client ("רק דיילות", hostonly:<token>, manual-client.js).
   Nothing is sent to its guests, so nobody ever answers: every guest it uploads counts as "מגיע".
   The rule is applied where the sheet is read (index.js readSnapshot), so the board, the seating page, the entrance
   list and every report see the same thing. A guest whose answer was set by hand keeps it. */
let MEMO = { at: 0, set: new Set() };
export async function hostOnlyTokens(env, now = Date.now()) {
  if (now - MEMO.at < 60000) return MEMO.set;
  try {
    const r = await env.RATE.list({ prefix: 'hostonly:', limit: 1000 });
    MEMO = { at: now, set: new Set(((r && r.keys) || []).map(k => String(k.name).slice('hostonly:'.length))) };
  } catch {}
  return MEMO.set;
}
export function resetHostOnlyMemo() { MEMO = { at: 0, set: new Set() }; }
/* raw = the snapshot; tokens = Set of hostess-only event tokens. Guests tab: col 28 = event token, col 15 = the answer. */
export function confirmHostOnlyGuests(raw, tokens) {
  if (!raw || !raw.guests || !Array.isArray(raw.guests.values) || !tokens || !tokens.size) return 0;
  let n = 0;
  for (const g of raw.guests.values) {
    if (!Array.isArray(g) || !tokens.has(String(g[28] || '').trim()) || String(g[15] || '').trim()) continue;
    while (g.length < 16) g.push('');
    g[15] = 'מגיע'; g.hostAuto = true; n++;   /* 31/12: the board shows no status for this guest (nobody answered) */
  }
  return n;
}
