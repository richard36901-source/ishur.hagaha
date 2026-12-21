/* ============================================================================
   status-warm.js · 28/11/2026 board-speed (docs/BOARD-SPEED-2026-11-28.md)
   ----------------------------------------------------------------------------
   The client board's data route (/api/status with an event token) read its KV
   keys one after another: about 60 single reads and listings in a row before
   the guest list was even looked at, 2.2 to 4.4 seconds measured in production
   for an 8 KB answer. The route's code is unchanged; this module only STARTS
   the reads it is certain to make, together, the moment the token is known,
   and kvmeter.js hands each later read the promise that is already running.

   Rules: (1) only keys the route reads on EVERY board open are listed, so no
   KV read is added (test/board-speed.test.mjs counts them); (2) nothing is
   started before the token record exists, the sheet snapshot is in hand and
   the board lock has let the caller through
   (a slow sheet read would outlive the warm copies and they would be read
   twice); (3) nothing that decides who may see the board is warmed: the token
   record and the board lock are always read at the moment they are checked;
   (4) the answer is byte for byte the same with BOARD_FAST=0, which switches
   all of this off.
   ========================================================================== */
import { warmKv } from './kvmeter.js';

export const boardFast = env => !(env && String(env.BOARD_FAST) === '0');
const UUID = /^[0-9a-f-]{36}$/;

/* every key the route reads for any event, in the order it reads them */
export function statusWarmPlan(token) {
  const t = token, t8 = token.slice(0, 8), t16 = token.replace(/-/g, '').slice(8, 16);   /* referral.js codeOf / codeOfCommission */
  return {
    gets: ['refcred:' + t8, 'ref:' + t8, 'wave:' + t + ':1', 'wave:' + t + ':2', 'wave:' + t + ':3', 'calldate:' + t, 'esc:' + t, 'nocalls:' + t, 'todadate:' + t,
      'extrasend:' + t, 'callsaddon:' + t, 'clientstop:' + t, 'callround:' + t, 'pubof:' + t, 'venuecommit:' + t, 'msgaddon:' + t + ':cancel', 'msgaddon:' + t + ':postpone',
      'cancelmsg:' + t, 'sentdate:' + t, 'vidok:' + t, 'hostess:' + t, 'hostessplan:' + t, 'hostesstravel:' + t, 'giftlinks:' + t, 'subevents:' + t, 'customtmpl:' + t,
      'invoice:' + t, 'extraq:' + t, 'evsettings:' + t, 'btnmap:' + t, 'terms:' + t,
      /* 29/11 gifts_from_us (manage-pay.js readAddonKv) */ 'paid:' + t, 'gaddbonus:' + t, 'gadd:' + t, 'addon:' + t, 'selfregpaid:' + t, 'design:' + t,
      /* 22/12: reads added to the route since 28/11, each made on every open with no condition before it (index.js, the block after warmStatus) */
      'wave:' + t + ':4', 'callrday:' + t + ':2', 'callrday:' + t + ':3', 'callrday:' + t + ':4', 'addrdate:' + t, 'callreal:' + t,
      'rem2:' + t, 'rem2off:' + t, 'remoff:' + t, 'todaon:' + t, 'std:' + t, 'hostonly:' + t],
    lists: [1, 2, 3, 4].map(n => ({ prefix: `wsent:${t}:${n}:`, limit: 1000 })).concat([
      { prefix: 'wrong:' + t + ':', limit: 1000 }, { prefix: `s5d:${t}:`, limit: 1 }, { prefix: `s5t:${t}:`, limit: 1 }, { prefix: `s3t:${t}:`, limit: 1 },
      { prefix: 'invoice:' + t, limit: 50 },
      /* 22/12: the referral card's two listings (referralSummary → refRecordsOf) */
      { prefix: 'refrec:' + t8 + ':', limit: 500 }, { prefix: 'refrec:' + t16 + ':', limit: 500 }]),
  };
}
/* the token record exists and the sheet is read → every read below starts now */
export function warmStatus(env, token) {
  if (!boardFast(env) || !UUID.test(String(token || ''))) return;
  const p = statusWarmPlan(token); warmKv(env, p.gets, p.lists);
}
/* Server-Timing on the board's answer, so the gain can be read in the browser's network panel after a deploy */
export function timed(res, t0, marks) {
  try { const h = new Headers(res.headers); const parts = Object.entries(marks || {}).map(([k, v]) => `${k};dur=${Math.max(0, Math.round(v))}`); parts.push(`total;dur=${Date.now() - t0}`);
    h.set('Server-Timing', parts.join(', ')); h.set('Timing-Allow-Origin', h.get('Access-Control-Allow-Origin') || '*');
    return new Response(res.body, { status: res.status, headers: h }); } catch { return res; }
}
