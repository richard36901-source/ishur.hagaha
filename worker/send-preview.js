/* ============================================================================
   ishur.io · send-preview.js · one row of "לוח השליחות" as a guest will get it (29/11/2026, Richard)
   ----------------------------------------------------------------------------
   The board's send rows (dashboard.js: invite · reminder · extra · calls · calls_r<k> · calls2 · event_day ·
   day_after) each open a preview of exactly that send for THIS event. Nothing here keeps a copy of a message:

     waves      the template the wave would pick now (the same choice sendWave makes: the client's approved
                wording on wave 1, video / image header on wave 1, the reminder control on wave 2, the chosen
                style, the two-button twin of a yes/no event, the no-name copy) and its text as Meta holds it
     event_day  the day-before message and the event-morning one, from the engine's own resolvers
     day_after  the thank-you the engine would pick (with or without the gift button)
     calls      Shir's first sentence and what she is told to ask, from buildCallPayload — the variables a real
                call carries

   The A/B arm of a guest (ab.js, off unless AB_ENABLED) is not shown: it is drawn per guest at send time.

   §1 pure · §2 the wave's template (KV reads) · §3 the call
   Used by POST /api/preview-messages {token, send:'<key>'} (index.js). Read-only.
   ========================================================================== */
import { usable as signoffUsable } from './invite-signoff.js';
import { styledTemplate } from './invite-styles.js';
import { decideGuestName, anonTwin } from './guest-name.js';
import { btnMapOf, DEFAULT_BUTTONS } from './btn-map.js';
import { pickEventReminder, isRemindWave } from './event-reminder.js';
import { pick as pickWording, kindOfWave, wordingFor as ownWordingFor } from './event-wording.js';
import { buildCallPayload, eventFacts } from './shir.js';
import { shirFollowupVars, legacyShuttleSettings, Q_ORDER } from './event-settings.js';

/* ── §1 pure ──────────────────────────────────────────────────────────────── */

/* a board send key → what it is. null = not a send row. */
export function sendKind(key) {
  const k = String(key || '');
  if (k === 'invite') return { kind: 'wave', wave: 1 };
  if (k === 'reminder') return { kind: 'wave', wave: 2 };
  if (k === 'reminder2') return { kind: 'wave', wave: 4 };   /* 21/12: the second reminder is the same message, on its own day */
  if (k === 'extra') return { kind: 'wave', wave: 3 };
  if (k === 'calls' || k === 'calls2' || /^calls_r\d$/.test(k)) return { kind: 'call', addon: k === 'calls2' };
  if (k === 'event_day') return { kind: 'day' };
  if (k === 'day_after') return { kind: 'thanks' };
  return null;
}
export const SEND_KEYS = ['invite', 'reminder', 'extra', 'calls', 'calls_r2', 'calls2', 'event_day', 'day_after'];

export const fillBody = (body, params) => String(body || '').replace(/\{\{(\d+)\}\}/g, (m, i) => String((params || [])[Number(i) - 1] ?? ''));

/* one bubble from a template's text (t = {body, footer, buttons, btypes, header, header_format}) */
export function bubbleOf(t, params, media = {}) {
  if (!t || !t.body) return null;
  const hf = String(t.header_format || '').toUpperCase();
  return {
    text: fillBody(t.body, params), footer: String(t.footer || ''),
    header: hf === 'TEXT' ? fillBody(t.header, params) : '',
    image: hf === 'IMAGE' && media.image ? String(media.image) : '',
    video: hf === 'VIDEO' && media.video ? String(media.video) : '',
    buttons: (t.buttons || []).map(String),
    /* 'link' = a button that opens a page (navigation, gift); 'reply' = an answer button */
    button_kinds: (t.buttons || []).map((x, i) => (/URL/i.test(String((t.btypes || [])[i] || '')) ? 'link' : 'reply')),
  };
}

/* ── §2 the wave's template ───────────────────────────────────────────────────
   The same decisions, in the same order, as sendWave (index.js). d: { customTemplateFor(env, token) }.
   → { template, params, media:{image, video}, custom, src } */
/* (an event's own-buttons template set by the team is NOT the wave's template: see `alt` in wavePreview) */
export async function waveTemplate(env, token, ev, wave, d = {}) {
  const c = i => String((ev && ev[i]) || '').trim();
  const kv = async k => (env && env.RATE ? env.RATE.get(k).catch(() => null) : null);
  const occasion = c(5) || 'אירוע', hosts = c(34) || 'בעלי השמחה';
  const date = d.heDate ? d.heDate(c(6)) : c(6), time = c(36) || 'בשעות הערב';
  const venue = [c(38), c(37)].filter(Boolean).join(', ') || 'פרטים בהמשך';
  const invite = c(44);
  const inviteTmpl = (await kv('invitetmpl')) || 'hazmana_ishur';
  const remindTmpl = (String((env && env.AB_AUTOROTATE) || '') === 'on' && await kv('ab:control:reminder')) || inviteTmpl;
  const imgTmpl = await kv('invitetmpl_img'), vidTmpl = await kv('invitetmpl_vid');
  const hasVideo = !!(vidTmpl && await kv('vidok:' + token));
  const videoUrl = hasVideo ? 'https://go.ishur.io/vid/' + token : '';
  const useVid = !!(videoUrl && wave === 1), useImg = !useVid && !!(imgTmpl && invite && wave === 1);
  const name = d.guestName || 'דנה';
  /* 21/12 invite-signoff.js: a sign-off wording written by the setup step counts only while the event still has the values in its text */
  const custom = wave === 1 && d.customTemplateFor ? signoffUsable(await d.customTemplateFor(env, token), { occasion, hosts, date, time, venue }) : null;
  if (custom) {
    const hd = String(custom.header || 'NONE');
    return { template: custom.name, params: [], media: { image: hd === 'IMAGE' ? invite : '', video: hd === 'VIDEO' ? videoUrl : '' }, custom, src: 'custom' };
  }
  const base = useVid ? vidTmpl : useImg ? imgTmpl : (isRemindWave(wave) ? remindTmpl : inviteTmpl);
  const chosen = await styledTemplate(env, token, useVid ? 'vid' : useImg ? 'img' : 'text', base);
  const yn = await kv('yesno:' + token) ? await kv('tmplyn:' + chosen) : null;
  /* 22/12 event-wording.js: the event's own approved wording of this wave (a fixed text, no body values); it wins over the sign-off copy */
  const ownRec = kindOfWave(wave) ? await (d.wordingFor || ownWordingFor)(env, token, kindOfWave(wave)).catch(() => null) : null;
  const ownName = pickWording(ownRec, { kind: kindOfWave(wave), chosen: yn || chosen });
  if (ownName) return { template: ownName, params: [], media: { image: '', video: '' }, custom: null, ownWording: ownRec, src: 'own-wording' };
  /* 21/12 event-reminder.js: the event's own approved copy of the reminder (same variables and buttons, its sign-off in the body) */
  const er = !yn && isRemindWave(wave) && d.eventReminderFor ? await d.eventReminderFor(env, token) : null;
  const erName = er ? pickEventReminder(er, { wave, chosen }) : '';
  if (erName) return { template: erName, params: [name, occasion, hosts, date, time, venue], media: { image: '', video: '' }, custom: null, eventReminder: er, src: 'event-reminder' };
  return { template: yn || chosen, params: [name, occasion, hosts, date, time, venue], media: { image: useImg ? invite : '', video: useVid ? videoUrl : '' }, custom: null, src: yn ? 'yesno' : chosen !== base ? 'style' : 'house' };
}

/* the wave's bubble. d: { tmplText(name), customTemplateFor, heDate, guestNameOn:boolean } → { message|null, template, why? } */
export async function wavePreview(env, token, ev, wave, d = {}) {
  const w = await waveTemplate(env, token, ev, wave, d);
  let name = w.template, params = w.params;
  if (d.guestNameOn === false && params.length) {
    const dec = decideGuestName({ name, params, on: false, twin: await anonTwin(env, name) });
    if (dec.action === 'hold') return { message: null, template: name, why: 'guest-name-hold' };
    name = dec.name; params = dec.params;
  }
  let t = d.tmplText ? await d.tmplText(name) : null;
  /* the client's own wording: what they wrote and sent to Meta is on the event's record */
  if ((!t || !t.body) && w.custom && w.custom.text) {
    const bl = Array.isArray(w.custom.buttons) && w.custom.buttons.length ? w.custom.buttons : DEFAULT_BUTTONS;
    t = { body: String(w.custom.text), footer: 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"', buttons: bl.map(b => String(b.text)), header_format: String(w.custom.header || '') === 'NONE' ? '' : String(w.custom.header || '') };
  }
  if ((!t || !t.body) && w.ownWording && w.ownWording.body) t = { body: String(w.ownWording.body), footer: String(w.ownWording.footer || ''), buttons: (w.ownWording.buttons || []).map(String), header_format: '' };
  /* the event's own reminder: what was sent to Meta is on its record */
  if ((!t || !t.body) && w.eventReminder && w.eventReminder.body) t = { body: String(w.eventReminder.body), footer: String(w.eventReminder.footer || ''), buttons: (w.eventReminder.buttons || []).map(String), header_format: '' };
  const message = bubbleOf(t, params, w.media);
  /* An event whose own answer buttons were set by the team (btn-map.js, not the client's own wording): the wave still
     sends the invitation above; the message with the event's buttons is its own template, sent to each guest once by
     the team (/api/btnmap send). It is shown beside the invitation, never instead of it. {{1}} = the guest's name. */
  let alt = null;
  if (wave === 1 && !w.custom) {
    const bm = await btnMapOf(env, token).catch(() => null);
    if (bm && bm.template && bm.src !== 'custom') {
      let an = bm.template, ap = [d.guestName || 'דנה'];
      if (d.guestNameOn === false) { const dec = decideGuestName({ name: an, params: ap, on: false, twin: await anonTwin(env, an) }); if (dec.action !== 'hold') { an = dec.name; ap = dec.params; } else an = ''; }
      alt = an && d.tmplText ? bubbleOf(await d.tmplText(an), ap, {}) : null;
    }
  }
  return { message, alt, template: name, src: w.src, why: message ? '' : 'no-template-text' };
}

/* ── §3 the call ─────────────────────────────────────────────────────────────
   Shir's first sentence and what she asks after a "yes", from the variables the dialer sends (buildCallPayload).
   o: { settings, extraq, hostSpoken, hostExtra, legacyOpening, guestName, undecided } */
export function callPreview(ev, o = {}) {
  const f = eventFacts(ev);
  const followups = shirFollowupVars(legacyShuttleSettings(o.settings || null, o.extraq || null));
  const g = { kind: 'guest', phone: '', name: o.guestName == null ? 'דנה' : o.guestName, guest_id: 'preview', token: f.token, tries: 0, max_tries: 1,
    client_name: f.client_name, occasion: f.occasion, event_name: f.event_name, event_date: f.event_date, reception_time: f.reception_time,
    venue_name: f.venue_name, venue_city: f.venue_city, party: '2', rsvp: o.undecided ? 'מתלבט' : '',
    host_spoken: o.hostSpoken || '', host_extra: o.hostExtra || '', followups };
  const v = buildCallPayload(g, '', { legacy_opening: !!o.legacyOpening }).retell_llm_dynamic_variables || {};
  /* the lines of followup_questions, in the order they are built (shuttle · food · own), each beside its key */
  const lines = String(v.followup_questions || '').split(' | ').filter(Boolean);
  const on = Q_ORDER.filter(k => (k === 'shuttle' ? v.ask_shuttle : k === 'food' ? v.ask_food : v.custom_question));
  const asks = [];
  if (v.ask_seats) asks.push({ key: 'seats', text: '' });
  on.forEach((k, i) => asks.push({ key: k, text: lines[i] || '' }));
  return { opening: String(v.opening || ''), who: String(v.host_details || ''), ask_seats: !!v.ask_seats, asks };
}
