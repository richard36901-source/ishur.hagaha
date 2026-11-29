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
     · and either the invitation wave has not gone out yet (scheduled / running / no
       date), or it went out and this guest waits in the late-invite queue
       (lateinv:<token>:<phone>, a guest added after wave 1).
   A failed or retrying guest is never scheduled: it keeps the "לא נמסר" handling.
   A guest the invitation wave skipped (it went out, they got nothing, nothing is
   queued for them) stays "מתלבטים" and shows as "טרם נשלח" in the נכשלו tab, as before.

   Display only. The send engine, audiences and add-on prices keep reading the sheet's
   rsvp column; nothing here changes who gets a message.

   The guest keeps status 'pending' on the wire, with  scheduled: true  beside it, and
   totals carry  scheduled  (records) next to  pending  (records, now without them).
   Older pages that do not know the flag keep showing מתלבטים.
   ========================================================================== */

export const SCHEDULED_HE = 'מתוזמן לשליחה';

/* the invitation wave went out (the board's sends list) */
export function inviteOut(sends) {
  return Array.isArray(sends) && sends.some(s => s && s.key === 'invite' && (s.status === 'sent' || s.status === 'passed'));
}

/* g: { status, sent?, sheet_sent?, late_queued? } · out: inviteOut(...) */
export function isScheduled(g, out) {
  if (!g || g.status !== 'pending') return false;
  if (g.sent === 'sent' || g.sent === 'failed' || g.sent === 'retrying') return false;
  if (g.sheet_sent) return false;
  return out ? !!g.late_queued : true;
}

/* marks every guest (g.scheduled) and recounts totals.scheduled / scheduled_seats / pending (records).
   opts.lateQueued: Set of normalized phones in the late-invite queue. Safe to run twice. Returns the snapshot. */
export function applyScheduled(snapshot, opts = {}) {
  if (!snapshot || !Array.isArray(snapshot.guests)) return snapshot;
  const out = inviteOut(snapshot.sends);
  const late = opts.lateQueued instanceof Set ? opts.lateQueued : null;
  const norm = opts.normPhone || (p => String(p || '').replace(/\D/g, ''));
  let n = 0, seats = 0, pend = 0;
  for (const g of snapshot.guests) {
    /* g._sheet_sent: buildDashboard's non-enumerable mark (a send date in columns I/J/K); never reaches the page */
    const s = isScheduled({ status: g.status, sent: g.sent, sheet_sent: !!g._sheet_sent, late_queued: late ? late.has(norm(g.phone)) : false }, out);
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

/* sheet-only callers (reports, push, admin lists): one event's guest rows → { pending, scheduled }.
   rows: sheet rows of the guests tab for ONE event (col 15 rsvp, 21 call status, 8-10 send dates).
   out: the invitation already went out (wave flag, or any guest of the event has a send date). */
export function splitRows(rows, out) {
  const t = v => String(v ?? '').trim();
  let pending = 0, scheduled = 0;
  const anySent = rows.some(r => t(r[8]) || t(r[9]) || t(r[10]));
  for (const r of rows) {
    const rsvp = t(r[15]);
    if (rsvp === 'מגיע' || rsvp === 'לא מגיע' || rsvp === 'מתלבט') continue;
    const sheetSent = !!(t(r[8]) || t(r[9]) || t(r[10]));
    if (!sheetSent && t(r[21]) !== 'נדרשת שיחה' && !(out || anySent)) scheduled++;
    else pending++;
  }
  return { pending, scheduled };
}

/* the sheet alone (no KV): the event row's invitation day (column AN) is behind us */
export function sheetInviteOut(ev, today) {
  const d = String((ev && ev[39]) || '').trim().slice(0, 10);
  const t = today || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && d < t;
}
