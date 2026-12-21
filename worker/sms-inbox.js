/* ============================================================================
   ishur.io · sms-inbox.js · every SMS in the inbox, next to the WhatsApp messages (22/12/2026)
   ----------------------------------------------------------------------------
   Richard: "אני רוצה שבאינבוקס גם נראה למי נשלח אסמסים וכל ההתכתבות איתם בדיוק כמו
   שעשינו לווצאפ, כולל מאיזה מספר".

   An SMS is written into the SAME log the inbox reads for WhatsApp (log:<phone>:<ts>),
   so the thread of a person shows it in its place in time, with no second store:

     the SMS we sent      {dir:'out', type:'sms', ch:'sms', text, ok, status, id, who,
                           sms:{from, parts, cents, kind, provider}, tok, at}
     the answer (link)    {dir:'in', type:'sms_answer', ch:'sms', text, via:'sms-link', tok, at}

   ch is 'sms', never 'client' / 'guests': an SMS belongs to neither WhatsApp number, and
   a person who sees only the conversation of a lead (inbox-scope.js leadsView keeps
   ch 'client' only) never gets these rows.

   SMS to Israel is ONE-WAY (sms-fallback.js): the guest cannot reply by SMS, the answer
   comes through the personal link. So nothing here may look like a WhatsApp message that
   came in: conv:<phone> keeps its last_in_ts / last_in_line (the 24-hour WhatsApp window,
   "מחכות לתשובה", the ops "unread") and its ch list exactly as they were. The index gets
   two small fields of its own:  sms_ts = the last SMS sent,  sms_ans = the last link answer.

   status: 'sent' = Telnyx accepted the request and gave an id. There is no delivery
   webhook for SMS in this system, so a row never says delivered / read.
   cents: parts × SMS_PART_CENTS, an estimate (Telnyx's answer is not read for a price).
   Display only: nothing here sends, dials or decides anything.
   ========================================================================== */
import { normPhone } from './lib.js';
import { putLog } from './calendar-log.js';
import { freeLogTs } from './inbound.js';
import { convPutOpts } from './whatsapp.js';

export const SMS_CH = 'sms';
export const SMS_WHO = 'מערכת (SMS)';
export const SMS_LINK_ANSWER = 'ענה דרך הקישור שב-SMS';
const tidy = (v, n) => String(v == null ? '' : v).slice(0, n);

/* conv:<phone>, the inbox list's one key per person. out = true for an SMS we sent, false for a link answer. */
async function touchSms(env, phone, { ts, text, out }) {
  const key = 'conv:' + phone;
  let c = null;
  try { c = JSON.parse(await env.RATE.get(key)); } catch {}
  /* a person with no WhatsApp history at all: SMS goes to guests only, so a reply typed later is offered the guests line */
  if (!c || typeof c !== 'object') c = { phone, msgs: 0, first_ts: ts, ch: ['guests'] };
  c.phone = phone;
  c.msgs = (c.msgs || 0) + 1;
  if (!c.first_ts) c.first_ts = ts;
  if (out) c.sms_ts = Math.max(Number(c.sms_ts) || 0, ts); else c.sms_ans = Math.max(Number(c.sms_ans) || 0, ts);
  if (!(ts < (c.last_ts || 0))) {
    c.last_ts = ts;
    c.last_dir = out ? 'out' : 'sms';   /* never 'in': that is a WhatsApp message waiting for an answer */
    c.last_text = tidy(text, 80);
    if (out) c.last_who = SMS_WHO; else delete c.last_who;
  }
  await env.RATE.put(key, JSON.stringify(c), convPutOpts(c));
}

/* an SMS we sent (or tried to send). m: {phone, text, from, id, ok, error, parts, cents, token, kind, who, now} → the log key, or '' */
export async function logSmsOut(env, m = {}) {
  const phone = normPhone(m.phone || '');
  if (!env || !env.RATE || !phone || !m.text) return '';
  const ok = m.ok === true, ts = await freeLogTs(env, phone, m.now != null ? Number(m.now) : Date.now(), '');
  const key = 'log:' + phone + ':' + ts;
  await putLog(env, key, {
    dir: 'out', type: 'sms', ch: SMS_CH, text: tidy(m.text, 1000),
    ok, error: ok ? '' : tidy(m.error, 160), id: tidy(m.id, 80), status: ok ? 'sent' : 'failed',
    who: tidy(m.who || SMS_WHO, 60),
    sms: { from: tidy(m.from, 20), parts: Number(m.parts) || 0, cents: Number(m.cents) || 0, kind: tidy(m.kind || 'fallback', 20), provider: 'telnyx' },
    tok: tidy(m.token, 8), at: new Date(ts).toISOString(),
  });
  await touchSms(env, phone, { ts, text: 'SMS: ' + m.text, out: true });
  return key;
}

/* the answer the guest gave through the personal link of the SMS. m: {phone, outcome, party, token, now} → the log key, or '' */
export async function logSmsAnswer(env, m = {}) {
  const phone = normPhone(m.phone || '');
  if (!env || !env.RATE || !phone || !m.outcome) return '';
  const ts = await freeLogTs(env, phone, m.now != null ? Number(m.now) : Date.now(), '');
  const key = 'log:' + phone + ':' + ts;
  const text = tidy(m.outcome, 40) + (Number(m.party) > 0 ? ' · ' + Number(m.party) : '');
  await putLog(env, key, { dir: 'in', type: 'sms_answer', ch: SMS_CH, text, via: 'sms-link', tok: tidy(m.token, 8), at: new Date(ts).toISOString() });
  await touchSms(env, phone, { ts, text: SMS_LINK_ANSWER + ': ' + text, out: false });
  return key;
}
