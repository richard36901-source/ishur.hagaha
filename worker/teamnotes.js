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
  /* 06/12: one alert per run of messages that is a task, not one per message */
  return noteRuns(notes).filter(r => r.status === 'open' && runIsTask(r) && now - r.ts >= OPEN_ALERT_MS);
}

/* ── 06/12 Richard ("לא כל הודעה זה משימה"): Shalev writes in bursts — "מגיע", "והזמנה", "סייב דה דייט", "2 הזמנות".
   A run of messages less than RUN_GAP_MS apart is ONE request (the whole run is its text); a fragment of one or two
   words never makes a task on its own; a run is a task only when one of its messages is (the "משימה" word or a request). */
export const RUN_GAP_MS = 5 * 60 * 1000;
export function isChatter(text) {
  const t = String(text || '').replace(/[\u200e\u200f]/g, '').trim();
  if (!t) return true;
  if (MARK_RE.test(t)) return false;
  const words = t.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return words.length <= 2;
}
export function noteIsTask(text) { return !isChatter(text) && classifyNote(text).task; }
export function noteRuns(notes, gap = RUN_GAP_MS) {
  const list = (notes || []).slice().sort((a, b) => a.ts - b.ts);
  const byKey = new Map(), runs = [];
  for (const n of list) {
    /* an explicit merge (merged_into) joins that note's run whatever the gap */
    const host = n.merged_into && byKey.get(n.merged_into);
    const last = runs[runs.length - 1];
    const run = host || (last && !n.run_title && n.ts - last.end <= gap && !last.sealed ? last : null);
    if (run) { run.notes.push(n); run.end = Math.max(run.end, n.ts); byKey.set(n.key, run); continue; }
    const r = { key: n.key, ts: n.ts, end: n.ts, notes: [n] }; runs.push(r); byKey.set(n.key, r);
  }
  return runs.map(r => {
    const first = r.notes[0], done = r.notes.every(x => x.status === 'done');
    const lastDone = r.notes.map(x => x.done_at || '').sort().pop() || '';
    return { key: r.key, keys: r.notes.map(x => x.key), ts: r.ts, at: first.at, title: first.run_title || '',
      text: r.notes.map(x => String(x.text || '')).join('\n'), texts: r.notes.map(x => String(x.text || '')),
      status: done ? 'done' : 'open', result: first.result || '', done_at: done ? lastDone : '', force: !!first.run_title };
  });
}
/* a run is a task: forced (merged), or one of its messages is a request — or, with at least one real sentence in it,
   the run says enough (6+ words together) to be a hand-over rather than chatter */
export function runIsTask(run) {
  if (!run) return false;
  if (run.force) return true;
  const texts = run.texts || [run.text];
  if (texts.some(noteIsTask)) return true;
  const words = texts.join(' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean).length;
  return texts.some(t => !isChatter(t)) && words >= 6;
}
/* 06/12: several notes made into one closed request (the cleanup of a burst): the first carries the title and the result */
export async function mergeNotes(env, keys, { title, result }) {
  const ok = [];
  for (const [i, key] of keys.entries()) {
    if (!/^teamnote:\d{13}:[A-Za-z0-9]+$/.test(String(key || ''))) continue;
    let v = null; try { v = JSON.parse((await env.RATE.get(key)) || 'null'); } catch {}
    if (!v) continue;
    const at = new Date().toISOString();
    const nv = i === 0 ? { ...v, status: 'done', run_title: String(title || '').slice(0, 120), result: String(result || '').slice(0, 300), done_at: at }
      : { ...v, status: 'done', merged_into: keys[0], result: 'מוזג לבקשה אחת', done_at: at };
    await env.RATE.put(key, JSON.stringify(nv), { expirationTtl: TTL });
    ok.push(key);
  }
  return ok;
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
