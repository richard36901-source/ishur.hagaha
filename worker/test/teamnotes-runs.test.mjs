// 06/12 Richard: "לא כל הודעה זה משימה" — Shalev's 11 messages at 12:51 became 11 tasks
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChatter, noteIsTask, noteRuns, runIsTask, overdueNotes, mergeNotes, saveNote, listNotes } from '../teamnotes.js';
import { noteAsItem } from '../teamissues.js';

const T0 = Date.parse('2026-12-06T10:51:00Z');
const burst = ['מגיע', 'והזמנה', 'סייב דה דייט', '2 הזמנות', 'לא לא', '2 הזמנות במקום 1', 'אז כמה תוספת?', 'אם היא רוצה לשלוח הזמנה נוספת פעמיים']
  .map((text, i) => ({ key: `teamnote:${T0 + i * 20e3}:m${i}`, ts: T0 + i * 20e3, at: new Date(T0 + i * 20e3).toISOString(), text, status: 'open' }));

test('fragments never make a task on their own', () => {
  for (const t of ['מגיע', 'לא לא', 'והזמנה', '👍', '2 הזמנות', 'אוקיי!']) { assert.equal(isChatter(t), true, t); assert.equal(noteIsTask(t), false, t); }
  assert.equal(noteIsTask('משימה להוריד את יוסי'), true);
  assert.equal(noteIsTask('תוכל לבדוק את הלוח של אלה?'), true);
});

test("a burst within minutes is ONE task, its whole text the body", () => {
  const runs = noteRuns(burst);
  assert.equal(runs.length, 1); assert.equal(runs[0].keys.length, 8);
  assert.equal(runIsTask(runs[0]), true);
  const it = noteAsItem(runs[0]);
  assert.equal(it.title, 'סייב דה דייט'); assert.match(it.text, /מגיע\n[\s\S]*פעמיים/); assert.equal(it.from_notes.length, 8);
});

test('a gap of more than five minutes starts a new run; a run of chatter alone is not a task', () => {
  const a = [{ key: 'teamnote:1000000000000:a', ts: 1e12, text: 'מגיע', status: 'open' }, { key: 'teamnote:1000000010000:b', ts: 1e12 + 1e4, text: 'לא לא', status: 'open' },
    { key: 'teamnote:1000000900000:c', ts: 1e12 + 9e5, text: 'תבטל בבקשה את ההזמנה של כהן', status: 'open' }];
  const runs = noteRuns(a);
  assert.equal(runs.length, 2); assert.equal(runIsTask(runs[0]), false); assert.equal(runIsTask(runs[1]), true);
  assert.equal(overdueNotes(a, 1e12 + 30 * 3600e3).length, 1, 'one alert, for the request only');
});

test('merge: the notes become one closed request with a title, nothing deleted', async () => {
  const m = new Map(); const env = { RATE: { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) } };
  const keys = [];
  for (const [i, t] of ['מגיע', 'והזמנה', 'סייב דה דייט'].entries()) keys.push(await saveNote(env, { id: 'x' + i, ts: T0 + i * 4e5, text: t }));
  const ok = await mergeNotes(env, keys, { title: 'אלה קדושי: Save the Date', result: 'טופל: Save the Date נבנה ונמכר לאלה' });
  assert.equal(ok.length, 3); assert.equal(m.size, 3, 'nothing deleted');
  const runs = noteRuns(await listNotes(env, { days: 7, now: T0 + 1e6 }));
  assert.equal(runs.length, 1); assert.equal(runs[0].status, 'done'); assert.equal(runs[0].title, 'אלה קדושי: Save the Date');
  const it = noteAsItem(runs[0]); assert.equal(it.status, 'closed'); assert.equal(it.title, 'אלה קדושי: Save the Date');
});
