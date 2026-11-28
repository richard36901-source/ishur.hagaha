/* ============================================================================
   ishur.io · inbound.js · small, pure rules for the client/lead side (02/11)
   ----------------------------------------------------------------------------
   Pulled out of index.js so they can be tested without a Worker:
     · isAppAutoReply()   — the WhatsApp Business app's away/greeting message
                            comes back as an echo, exactly like Richard typing.
     · chaseStopReason()  — whether the "לא סיימת" sequence must stop for a lead.
     · leadAlertHeader()  — the Slack title for a lead that may already exist.
   ========================================================================== */

/* The away message configured in the WhatsApp Business app on 4499. Meta
   delivers it as an smb_message_echoes echo, ~0.5 s BEFORE the inbound that
   triggered it (02/11 15:38:26 / 16:42:35), with nothing in the payload that
   tells it apart from a human reply. Matched by its fixed opening; if the
   text in the app changes, WA_APP_AUTOREPLY (a regex source) overrides it. */
export const APP_AUTOREPLY_DEFAULT = '^\\s*היי 🙂 הגעתם לאישורי הגעה';
export function isAppAutoReply(text, env) {
  const t = String(text || '');
  if (!t) return false;
  let re;
  try { re = new RegExp((env && env.WA_APP_AUTOREPLY) || APP_AUTOREPLY_DEFAULT, 'u'); } catch { re = new RegExp(APP_AUTOREPLY_DEFAULT, 'u'); }
  return re.test(t);
}

/* Inbound counts as "they are talking to us" from a little BEFORE the lead
   record's own clock: a WhatsApp-first lead's message is logged ~1 s before
   noteLead stamps rec.at (Maya 02/11: inbound 10:24:06.939, rec.at
   10:24:07.953), and the old strict ">" let the chase fire 41 minutes later. */
export const REPLY_GRACE_MS = 10 * 60 * 1000;

/* conv:<phone> as touchConversation keeps it. last_in_ts exists since 02/11;
   older records only know the LAST message, which an echo (Richard, or the
   app's away message) overwrites with dir 'out'. */
export function lastInboundTs(conv) {
  if (!conv || typeof conv !== 'object') return 0;
  if (Number(conv.last_in_ts)) return Number(conv.last_in_ts);
  return conv.last_dir === 'in' ? Number(conv.last_ts) || 0 : 0;
}

/* '' = keep chasing; anything else = settle the lead with that reason.
   rec: the lead:<phone> record; conv: conv:<phone>; human: the human:/aioff:
   marker value (truthy when somebody took the chat from the phone/inbox). */
export function chaseStopReason({ rec, conv, human }) {
  if (!rec) return '';
  /* they wrote to us first on WhatsApp: "ראינו שהתחלתם להזמין … ולא סיימתם"
     is simply false for them, and a person is already in the conversation */
  if ((rec.types || []).includes('whatsapp_in') || rec.page === 'whatsapp') return 'whatsapp-first';
  if (human) return 'human';
  const since = Date.parse(rec.at || '1970-01-01') - REPLY_GRACE_MS;
  const inTs = lastInboundTs(conv);
  if (inTs && inTs > since) return 'answered';
  return '';
}

/* Slack title for a lead event, honest about whether we already knew them */
export function leadAlertHeader(source, known) {
  const src = source === 'meta' ? 'מטופס מטא' : source === 'whatsapp' ? 'מוואטסאפ (נועה 4499)' : '';
  if (known === 'client') return `🔁 *לקוח קיים ${source === 'meta' ? 'מילא טופס מטא' : 'כתב'}*`;
  if (known === 'lead') return `🔁 *ליד קיים ${source === 'meta' ? 'מילא טופס מטא' : 'חזר'}* (כבר במערכת)`;
  if (known === 'monday') return `🆕 *ליד ${src}* (כבר היה במאנדיי, עודכן)`;
  return `🆕 *ליד חדש ${src}*`;
}

/* 28/11 Richard: "שהכל יהיה מדוייק לפי שעות וסדר כרונולוגי". The inbox logged an inbound / phone-app echo at the
   moment the webhook ARRIVED (Date.now()). Meta delivers late and in batches, so a reply could sort before the
   message it answered, and the app's away message (an echo ~0.5 s before its inbound) sorted ahead of it.
   The log time is now Meta's own msg.timestamp (whole seconds) in ms plus a sub-second offset from the wamid
   (stable, so a Meta retry lands on the same key). Within one second an inbound takes 0-249 ms and an echo
   500-999 ms: the app's away message, or a reply typed on the phone, is never shown above the message it answers.
   An inbound is never later than now (our own auto-reply is logged with Date.now() and must stay after it).
   Missing, unreadable, ahead of now (clock skew) or older than 7 days → the arrival time, as before.
   Two messages that still meet on one key are separated by freeLogTs (index.js). */
export const MSG_TS_PAST_MS = 7 * 86400 * 1000;
export function msgTime(msg, now = Date.now(), { echo = false } = {}) {
  const sec = Number(msg && msg.timestamp);
  if (!Number.isFinite(sec) || sec <= 0) return now;
  const base = Math.floor(sec) * 1000;
  if (base > now || base < now - MSG_TS_PAST_MS) return now;
  const id = String((msg && msg.id) || '');
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return echo ? base + 500 + (h % 500) : Math.min(base + (h % 250), now);
}
/* the first free log:<phone>:<ts> at or after ts. The same message (same wamid in the stored record) keeps its key;
   another message already there moves this one a millisecond on. One KV read in the normal case. */
export async function freeLogTs(env, phone, ts, wid) {
  for (let i = 0; i < 8; i++) {
    let v = null;
    try { v = await env.RATE.get('log:' + phone + ':' + (ts + i)); } catch { return ts + i; }
    if (v == null) return ts + i;
    try { if (wid && JSON.parse(v).wid === wid) return ts + i; } catch {}
  }
  return ts + 8;
}
/* the label on a message typed in the WhatsApp app on our number: anyone on the team may be holding that phone */
export const PHONE_APP_WHO = 'מהטלפון (וואטסאפ)';
