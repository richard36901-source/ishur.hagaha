/* ============================================================================
   ishur.io · scheduled.js · "מתוזמן לשליחה" vs "מתלבטים" (29/11/2026, Richard, permanent rule)
   ----------------------------------------------------------------------------
   Richard 29/11 ("חוק קבוע"): a guest with no answer reads "מתלבטים" only after an
   invitation was actually sent to them. Before that nothing went out, so they read
   "מתוזמן לשליחה" and the מתלבטים counter is 0 until the first send.

   A guest is SCHEDULED when all of these hold:
     · status 'pending' (no answer; 'awaiting_call' is already in the call process)
     · nothing ever reached WhatsApp for them: the board's per-guest state (KV) is not
       sent / failed / retrying, and the sheet has no send date (columns I/J/K)
     · and we will send to them: not a wrong number ("טעות"), not opted out / blocked.
   That covers a list before wave 1, a wave still in its queue, a wave whose day passed
   with nothing sent (hold / pause), and a guest added after wave 1 (late invite).
   A failed or retrying guest is never scheduled: it keeps the "לא נמסר" handling.
   A guest we will never message (wrong number, opted out) stays "מתלבטים".

   Display only. The send engine, audiences and add-on prices keep reading the sheet's
   rsvp column; nothing here changes who gets a message.

   The guest keeps status 'pending' on the wire, with  scheduled: true  beside it, and
   totals carry  scheduled / scheduled_seats  next to  pending  (records, now without them).
   Older pages that do not know the flag keep showing מתלבטים.
   ========================================================================== */

export const SCHEDULED_HE = 'מתוזמן לשליחה';

/* g: { status, sent?, sheet_sent?, never? } */
export function isScheduled(g) {
  if (!g || g.status !== 'pending') return false;
  if (g.sent === 'sent' || g.sent === 'failed' || g.sent === 'retrying') return false;
  if (g.sheet_sent || g.never) return false;
  return true;
}

/* marks every guest (g.scheduled) and recounts totals.scheduled / scheduled_seats / pending (records).
   opts.never: Set of guest ids or normalized phones we will not message (wrong number, opt-out, block).
   Safe to run twice. Returns the snapshot. */
export function applyScheduled(snapshot, opts = {}) {
  if (!snapshot || !Array.isArray(snapshot.guests)) return snapshot;
  const never = opts.never instanceof Set ? opts.never : null;
  const norm = opts.normPhone || (p => String(p || '').replace(/\D/g, ''));
  let n = 0, seats = 0, pend = 0;
  for (const g of snapshot.guests) {
    /* g._sheet_sent: buildDashboard's non-enumerable mark (a send date in columns I/J/K); never reaches the page */
    const nv = !!never && (never.has(String(g.id || '')) || never.has(norm(g.phone)));
    const s = isScheduled({ status: g.status, sent: g.sent, sheet_sent: !!g._sheet_sent, never: nv });
    g.scheduled = s;
    if (s) { n++; seats += Number(g.seats) || 1; }
    else if (g.status === 'pending') pend++;
  }
  const t = snapshot.totals = snapshot.totals || {};
  t.scheduled = n;
  t.scheduled_seats = seats;
  t.pending = pend;
  return snapshot;
}

/* sheet-only callers (personal area, ops, admin list, app push): one event's guest rows → { pending, scheduled }.
   rows: sheet rows of the guests tab for ONE event (col 15 rsvp, 21 call status, 8-10 send dates).
   Without the per-guest WhatsApp state a failed guest cannot be told from an unsent one, so the split is by the
   event: while no guest of it has a send date nothing went out and every unanswered guest is scheduled; once one
   has, they all count as מתלבטים (the board itself, /api/status, splits per guest). */
export function splitRows(rows) {
  const t = v => String(v ?? '').trim();
  const list = rows || [];
  const anySent = list.some(r => t(r[8]) || t(r[9]) || t(r[10]));
  let pending = 0, scheduled = 0;
  for (const r of list) {
    const rsvp = t(r[15]);
    if (rsvp === 'מגיע' || rsvp === 'לא מגיע' || rsvp === 'מתלבט') continue;
    if (!anySent && t(r[21]) !== 'נדרשת שיחה') scheduled++;
    else pending++;
  }
  return { pending, scheduled };
}
