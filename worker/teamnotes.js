/* ============================================================================
   ishur.io · teamnotes.js · requests the team writes to Richard (24/11/2026)
   ----------------------------------------------------------------------------
   Shalev hands Richard work by writing from the business line (Noa, the client
   number) to his own WhatsApp. Those messages reach the Worker as phone echoes.
   Richard, 24/11: nothing here may depend on an assistant being awake ("מה
   דיברנו על תלות?"). So the Worker itself keeps every such note as an open
   request, and the ops brain raises it in Slack when it stays open too long.
   Whoever handles it (a person on the ops screen, or an assistant) closes it.

   KV  teamnote:<ts13>:<id tail>  = { at, text, type, status:'open'|'done', result?, done_at?, linear? }   90 days
   One key per note: a burst of messages never races on one document.

   04/12/2026 (Richard): the permanent queue is Linear. A note that is a task or a request also
   becomes a Linear issue with the label "בקשות שלו" (index.js keepTeamNote → linearTeamNoteIssue);
   the local routine noa-notes-scan pulls the open ones, does them and closes them. A note that
   starts with the word "משימה" is always a task; without it, only a clear request is (classifyNote).
   The KV note and the six-hour alert stay as they were: nothing is lost if Linear is down.
   ========================================================================== */
const TTL = 90 * 86400;
export const OPEN_ALERT_MS = 6 * 3600 * 1000;
const digits = p => String(p || '').replace(/\D/g, '');

/* a note = typed by a person on the client line's phone, to the owner's own number, with words in it */
export function isTeamNote({ peer, owner, ch, appAuto, text }) {
  return !!owner && digits(peer) === digits(owner) && ch === 'client' && !appAuto && String(text || '').trim().length >= 3;
}
export function noteKey(ts, id) { return 'teamnote:' + String(ts).padStart(13, '0') + ':' + (String(id || '').replace(/[^A-Za-z0-9]/g, '').slice(-16) || 'x'); }

export async function saveNote(env, { id, ts, text, type }) {
  if (!env || !env.RATE) return null;
  const key = noteKey(ts, id);
  await env.RATE.put(key, JSON.stringify({ at: new Date(ts).toISOString(), text: String(text || '').slice(0, 1200), type: String(type || 'text'), status: 'open' }), { expirationTtl: TTL });
  return key;
}
export async function listNotes(env, { days = 7, now = Date.now() } = {}) {
  if (!env || !env.RATE) return [];
  const out = []; let cursor;
  do {
    const page = await env.RATE.list({ prefix: 'teamnote:', cursor, limit: 1000 });
    for (const k of page.keys || []) {
      const ts = Number(String(k.name).split(':')[1]) || 0;
      if (now - ts > days * 86400e3) continue;
      let v = null; try { v = JSON.parse((await env.RATE.get(k.name)) || 'null'); } catch {}
      if (v) out.push({ key: k.name, ts, ...v });
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return out.sort((a, b) => a.ts - b.ts);
}
export async function closeNote(env, key, result) {
  if (!env || !env.RATE || !/^teamnote:\d{13}:[A-Za-z0-9]+$/.test(String(key || ''))) return false;
  let v = null; try { v = JSON.parse((await env.RATE.get(key)) || 'null'); } catch {}
  if (!v) return false;
  await env.RATE.put(key, JSON.stringify({ ...v, status: 'done', result: String(result || '').slice(0, 300), done_at: new Date().toISOString() }), { expirationTtl: TTL });
  return true;
}
/* what the ops brain raises: a note still open after OPEN_ALERT_MS */
export function overdueNotes(notes, now = Date.now()) {
  return (notes || []).filter(n => n.status === 'open' && now - n.ts >= OPEN_ALERT_MS);
}

/* ── 04/12: which notes become a Linear issue (pure) ─────────────────────────
   "משימה ..." / "משימה: ..." / "משימה - ..." at the start = always a task; the word is stripped from
   the title. Without it: a request (a verb asking for a change / check / removal / addition / fix,
   "צריך", "אפשר", "בבקשה", a fault word, or a question) is a task, plain information is not.
   When in doubt it is a task: an extra issue costs a minute, a lost request costs a client. */
export const TASK_MARKER = 'משימה';
const HE = 'א-ת';
const MARK_RE = new RegExp('^[\\s\\u200e\\u200f*_~"\'׳״]*' + TASK_MARKER + '(?![' + HE + '])[\\s:;,.!\\-–—*_~]*');
const ASK_WORDS = ['להוריד', 'תוריד', 'להסיר', 'תסיר', 'למחוק', 'תמחק', 'לבטל', 'תבטל', 'להוסיף', 'תוסיף', 'לצרף', 'תצרף', 'לבדוק', 'תבדוק', 'לברר', 'תברר',
  'לתקן', 'תתקן', 'לסדר', 'תסדר', 'לשנות', 'תשנה', 'לעדכן', 'תעדכן', 'להחליף', 'תחליף', 'להעביר', 'תעביר', 'להחזיר', 'תחזיר', 'לשלוח', 'תשלח',
  'לפתוח', 'תפתח', 'לסגור', 'תסגור', 'להפעיל', 'תפעיל', 'לכבות', 'תכבה', 'לעצור', 'תעצור', 'להגדיל', 'תגדיל', 'להקטין', 'תקטין', 'לעשות', 'תעשה',
  'תוכל', 'אפשר', 'בבקשה', 'צריך', 'צריכה', 'צריכים', 'חייב', 'חייבים', 'דחוף', 'מבקש', 'מבקשת', 'מבקשים', 'רוצה', 'רוצים', 'תקלה', 'באג', 'לא עובד', 'לא נשלח', 'לא מופיע', 'לא רואה', 'שגוי', 'טעות'];
const ASK_RE = new RegExp('(^|[^' + HE + '])[והשכל]?(' + ASK_WORDS.join('|') + ')');
export function classifyNote(text) {
  const t = String(text || '').trim();
  const m = t.match(MARK_RE);
  if (m) { const body = t.slice(m[0].length).trim(); return { task: true, marked: true, body: body || t }; }
  return { task: ASK_RE.test(t) || /[?？]/.test(t), marked: false, body: t };
}
/* the issue Linear gets: the original words untouched, who wrote, when (Israel time), and the KV key that ties the two together */
export function noteIssue({ key, text, at, type, marked }) {
  const body = classifyNote(text).body.replace(/\s+/g, ' ');
  const when = new Date(at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return {
    title: ('שלו: ' + body).slice(0, 120),
    description: ['**בקשה מהצוות בוואטסאפ**', '', String(text || '').split('\n').map(l => '> ' + l).join('\n'), '',
      '- מי כתבה: שלו, מהקו של נועה (4499) אל ריצארד', '- מתי: ' + when + ' (שעון ישראל)',
      '- סוג ההודעה: ' + (type || 'text') + (type && type !== 'text' ? ' (מגיע רק הכיתוב, בלי התמונה)' : ''),
      '- למה נפתחה: ' + (marked ? 'ההודעה מתחילה במילה "' + TASK_MARKER + '"' : 'ניסוח של בקשה'), '- מפתח: `' + key + '`'].join('\n'),
  };
}
/* the issue's number and link are kept on the note, so the ops screen and the routine see the pair */
export async function linkNote(env, key, issue) {
  if (!env || !env.RATE || !issue || !issue.identifier) return false;
  let v = null; try { v = JSON.parse((await env.RATE.get(key)) || 'null'); } catch {}
  if (!v) return false;
  await env.RATE.put(key, JSON.stringify({ ...v, linear: { id: String(issue.identifier), url: String(issue.url || '') } }), { expirationTtl: TTL });
  return true;
}
