// node --test worker/test/teamnotes-linear.test.mjs — 04/12 a team note that is a task becomes a Linear issue (the permanent queue)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyNote, noteIssue, linkNote, saveNote, closeNote, listNotes, TASK_MARKER } from '../teamnotes.js';

const kv = () => { const m = new Map(); return { get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), _m: m }; };

test('the marker word at the start always makes a task, and is stripped from the title', () => {
  assert.equal(TASK_MARKER, 'משימה');
  for (const t of ['משימה להוריד את זיו מהרשימה', 'משימה: להוריד את זיו מהרשימה', '  משימה - להוריד את זיו מהרשימה', '*משימה* להוריד את זיו מהרשימה', 'משימה\nלהוריד את זיו מהרשימה']) {
    const c = classifyNote(t); assert.equal(c.task, true, t); assert.equal(c.marked, true, t); assert.equal(c.body, 'להוריד את זיו מהרשימה', t);
  }
  assert.deepEqual(classifyNote('משימה הלקוח שילם'), { task: true, marked: true, body: 'הלקוח שילם' }, 'the word decides, whatever follows');
  assert.equal(classifyNote('משימה').body, 'משימה');
  assert.equal(classifyNote('משימות להיום נגמרו').marked, false, 'another word that starts the same is not the marker');
  assert.equal(classifyNote('יש לי משימה בשבילך').marked, false, 'only at the start');
});
test('without the marker: a request is a task, plain information is not', () => {
  for (const t of ['תוריד את זיו מהרשימה של יעל', 'אפשר לבדוק למה לא נשלח לאורחים של דנה?', 'בלוח של יעל כהן צריך שיהיו שמות מלאים', 'להוסיף 20 רשומות לאסתי', 'ותתקן גם את השעה', 'יש תקלה בלוח של מור', 'מה קורה עם האירוע של שני?', 'הקישור לא עובד']) {
    assert.equal(classifyNote(t).task, true, t); assert.equal(classifyNote(t).marked, false, t);
  }
  for (const t of ['הלקוח שילם', 'דיברתי עם יעל, הכל טוב', 'האירוע של דנה עבר בשלום', 'תודה', 'סגרתי עם אסתי על 250 מוזמנים']) assert.equal(classifyNote(t).task, false, t);
});
test('the issue keeps the original words, who wrote, when in Israel time, and the note key', () => {
  const it = noteIssue({ key: 'teamnote:1796395800000:ABC', text: 'משימה: להוריד את זיו\nמהרשימה של יעל', at: Date.parse('2026-12-04T14:50:00Z'), type: 'text', marked: true });
  assert.equal(it.title, 'שלו: להוריד את זיו מהרשימה של יעל');
  assert.ok(it.description.includes('> משימה: להוריד את זיו\n> מהרשימה של יעל'), 'the original text, untouched');
  assert.ok(it.description.includes('שלו, מהקו של נועה')); assert.ok(it.description.includes('04.12.2026, 16:50') || it.description.includes('04/12/2026, 16:50'), it.description);
  assert.ok(it.description.includes('`teamnote:1796395800000:ABC`')); assert.ok(it.description.includes('מתחילה במילה "משימה"'));
  const img = noteIssue({ key: 'k', text: 'תבדוק את זה', at: 0, type: 'image', marked: false });
  assert.ok(img.description.includes('רק הכיתוב')); assert.ok(img.description.includes('ניסוח של בקשה'));
  assert.ok(noteIssue({ key: 'k', text: 'תבדוק ' + 'א'.repeat(400), at: 0, type: 'text' }).title.length <= 120);
});
test('the Linear number is kept on the note and survives closing', async () => {
  const env = { RATE: kv() }; const ts = Date.parse('2026-12-04T14:50:00Z');
  const k = await saveNote(env, { id: 'wamid.X1', ts, text: 'משימה לבדוק', type: 'text' });
  assert.equal(await linkNote(env, k, { identifier: 'AUT-1', url: 'https://linear.app/x/AUT-1' }), true);
  assert.equal(await linkNote(env, 'teamnote:0000000000001:none', { identifier: 'AUT-1' }), false);
  assert.equal(await linkNote(env, k, {}), false);
  await closeNote(env, k, 'בוצע');
  const [n] = await listNotes(env, { days: 7, now: ts });
  assert.equal(n.status, 'done'); assert.deepEqual(n.linear, { id: 'AUT-1', url: 'https://linear.app/x/AUT-1' });
});
test('wiring: KV first, Linear only for a task and only where switched on, never twice for one message; staging route is staging + admin only', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const f = src.slice(src.indexOf('async function keepTeamNote('), src.indexOf('/* 12/11 Richard: a design request must not be missed'));
  assert.ok(f.indexOf("'tnid:' + mid") > 0 && f.indexOf('dup: true') < f.indexOf('await saveNote('), 'a repeated delivery stops before anything is written');
  assert.ok(f.indexOf('await saveNote(') < f.indexOf('linearTeamNoteIssue('), 'the KV note is written before Linear is called');
  assert.ok(/if \(c\.task && !inRun && env\.TEAMNOTE_LINEAR === 'on'\)/.test(f), '06/12: and one issue per burst');
  assert.ok(/labelIds: \[TEAMNOTE_LABEL\]/.test(src));
  const r = src.slice(src.indexOf("url.pathname === '/api/staging-teamnote'"), src.indexOf("url.pathname === '/api/staging-probe'"));
  assert.ok(r.indexOf('isStaging(env)') > 0 && r.indexOf('isStaging(env)') < r.indexOf('isAdmin(env, b.admin_key)') && r.indexOf('isAdmin(env, b.admin_key)') < r.indexOf('keepTeamNote('));
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.equal((toml.match(/^TEAMNOTE_LINEAR/gm) || []).length, 1); assert.ok(toml.indexOf('TEAMNOTE_LINEAR') > toml.indexOf('[env.staging.vars]'), 'staging only until Richard says go');
});
