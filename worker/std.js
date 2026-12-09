/* 06/12/2026 Richard: "Save the Date" — a paid add-on (₪35) that sends ONE message to the same guest list on a day
   of its own, before the main invitation. No reminders, no RSVP buttons, no answer tracking: only an
   "add to calendar" URL button (/cal/<public id>.ics). The board shows it as its own row with delivery state only.
   State: KV std:<token> = {on, date, ref, at}. Sends reuse the wave engine as wave key 'std'
   (wsent:<token>:std:<phone>, wave:<token>:std when done). */

export const STD_TEMPLATE = 'save_the_date_ishur';
/* 06/12 Richard ("למה אני לא יכול לראות את התמונה של הסייב דה דייט"): the Save the Date carries its OWN image, apart
   from the invitation design. Template with an IMAGE header + the same body + the calendar URL button. With no image
   uploaded (KV stdimg:<token>) nothing sends; the board says so. The old text-only template is not used any more. */
export const STD_IMG_TEMPLATE = 'save_the_date_img';
export const STD_NOIMG_HE = 'חסרה תמונה ל-Save the Date';
export const STD_PRICE = 35;
export const STD_LABEL = 'שליחת Save the Date';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function parseStd(v) {
  let o = null;
  try { o = typeof v === 'string' ? JSON.parse(v || 'null') : v; } catch { return null; }
  if (!o || !o.on) return null;
  return { on: true, date: ISO.test(String(o.date || '')) ? String(o.date) : '', ref: String(o.ref || ''), at: String(o.at || '') };
}

/* '' when the day is fine for the Save the Date; else an error code */
export function stdDateError(date, { today, invite = '', evDate = '' }) {
  if (!ISO.test(String(date || ''))) return 'bad-date';
  if (date < today) return 'past';
  /* 06/12 Richard: no order rule against the invitation any more (the board warns) */
  if (ISO.test(evDate) && date >= evDate) return 'after-event';
  if (new Date(date + 'T12:00:00Z').getUTCDay() === 6) return 'shabbat';
  return '';
}

/* the engine may send today: a day is set, it came (claimable 3 days like every wave), the invitation has not
   gone before it, and the event is still ahead */
export function stdDue(rec, { today, invite = '', evDate = '' }) {
  if (!rec || !rec.on || !rec.date) return false;
  const late = Math.round((Date.parse(today) - Date.parse(rec.date)) / 864e5);
  if (late < 0 || late > 3) return false;
  if (ISO.test(evDate) && evDate < today) return false;
  return true;
}

const dm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/* the board row: delivery state only, never answers */
export function stdRow(rec, { count = 0, total = 0, dead = 0, flag = false, todayIso, ilHour = 12, img = '', approval = '' }) {
  if (!rec || !rec.on) return null;
  const d = rec.date;
  const of = total ? ` מתוך ${total}` : '';
  const fail = dead ? ` · לא נמסרו ${dead}` : '';
  let status, state_he;
  if (!d) { status = 'scheduled'; state_he = 'עוד לא נקבע תאריך'; }
  else if (flag || (total && count >= total)) { status = 'sent'; state_he = `נשלח ל-${count}${of}${fail}`; }
  else if (d > todayIso || (d === todayIso && ilHour < 9)) { status = 'scheduled'; state_he = `מתוזמן ל-${dm(d)} · מ-09:00`; }
  else if (count > 0) { status = 'running'; state_he = `בשליחה · נשלח ל-${count}${of}${fail}`; }
  else if (d < todayIso) { status = 'passed'; state_he = dead ? `לא נשלח${fail}` : 'לא נשלח'; }
  else { status = 'scheduled'; state_he = `מתוזמן להיום · מ-09:00`; }
  /* nothing has gone yet and there is no image: the send waits for it, whatever the day */
  const noimg = !img && (status === 'scheduled' || (status === 'passed' && !count));
  if (noimg && d) state_he = STD_NOIMG_HE + ` · ${dm(d)}`;   /* no day yet: picking the day comes first */
  /* 07/12 Richard: the Meta review state of the template this event will send, on the row while nothing has gone */
  const approval_he = stdApprovalHe(approval);
  if (approval_he && !count && status !== 'sent') state_he += ' · ' + approval_he;
  return { key: 'std', label: 'Save the Date', date: d, status, editable: status === 'scheduled', pick: !d, sent_n: count, state_he, std: true, img: img || '', noimg, approval: String(approval || '').toUpperCase(), approval_he };
}

/* the dynamic suffix of the template's URL button (https://go.ishur.io/cal/{{1}}) */
export function stdButton(pub) {
  return [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(pub) + '.ics' }] }];
}

/* 07/12/2026 Richard (client אלה קדושי): "make sure that this is the text that goes out". An event can carry its OWN
   Save the Date wording. It is a fixed-body template of its own on the guests WABA (IMAGE header + the client's text +
   the house sender/opt-out line + the same "הוספה ליומן" URL button). A single {{1}} carrying the whole text is not
   possible: Meta refuses a body that is only a variable, and refuses newlines inside a parameter.
   KV stdtmpl:<token> = {name, body, client_text, at}. Once an event has one, the house template is never used for it:
   until Meta approves, the send holds (template-pending). The preview and the send both read stdMessage(). */
export const STD_SENDER_LINE = 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"';
export const STD_CAL_URL = 'https://go.ishur.io/cal/{{1}}';

export function parseStdTmpl(v) {
  let o = null;
  try { o = typeof v === 'string' ? JSON.parse(v || 'null') : v; } catch { return null; }
  if (!o || !/^[a-z0-9_]{3,60}$/.test(String(o.name || '')) || !String(o.body || '').trim()) return null;
  return { name: String(o.name), body: String(o.body), client_text: String(o.client_text || ''), at: String(o.at || '') };
}

/* the client's words, exactly, then the house line (the house Save the Date carries it in its body too) */
export function stdCustomBody(clientText) {
  return String(clientText || '').replace(/\r\n/g, '\n').trim() + '\n\n' + STD_SENDER_LINE;
}

export const stdFill = (body, params) => String(body || '').replace(/\{\{(\d+)\}\}/g, (m, i) => String(params[Number(i) - 1] ?? ''));

/* ONE builder for the send and for the board preview: which template, which body parameters, and the exact text */
export function stdMessage({ custom = null, houseBody = '', name = '', occasion = '', hosts = '', date = '' }) {
  if (custom) return { template: custom.name, params: [], text: custom.body, custom: true };
  const params = [name, occasion || 'אירוע', hosts || 'בעלי השמחה', date];
  return { template: STD_IMG_TEMPLATE, params, text: stdFill(houseBody, params), custom: false };
}

/* the template-creation input for tmpl-create.js templatePayload() */
export function stdCustomTemplateInput({ name, clientText, headerHandle = '', example = 'sample' }) {
  return { name, category: 'UTILITY', language: 'he', body: stdCustomBody(clientText), example: [],
    ...(headerHandle ? { header_handle: headerHandle } : {}), url_button: { text: 'הוספה ליומן', url: STD_CAL_URL, example: example + '.ics' } };
}

/* Meta's review state in the board's words */
export function stdApprovalHe(st) {
  const s = String(st || '').toUpperCase();
  if (s === 'APPROVED') return 'אושר';
  if (s === 'REJECTED' || s === 'DISABLED' || s === 'PAUSED') return 'נדחה';
  if (s === 'PENDING' || s === 'IN_APPEAL' || s === 'PENDING_DELETION') return 'ממתין לאישור Meta';
  return '';
}

/* 09/12/2026 Richard: a guest who writes that the calendar button does not work gets the link again as plain text.
   True only for words about the calendar together with words of a problem ("לא עובד לי ההוספה ליומן", "היומן לא נפתח"). */
export function calHelpAsked(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 200 || !/יומן/.test(t)) return false;
  return /לא (עובד|עובדת|מוסיף|מוסיפה|נפתח|נפתחת|מצליח|מצליחה|נותן|נשמר|קורה|פועל)|תקלה|בעיה|תקוע|שגיאה/.test(t);
}
export function calHelpText(pub) {
  return 'מצטערים על התקלה 🙏 אפשר להוסיף את האירוע ליומן כאן:\nhttps://go.ishur.io/cal/' + String(pub) + '.ics';
}
