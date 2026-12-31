// node --test worker/test/d1write-answers.test.mjs — D1 gate 2 (31/12): family (d) the answers history, and the party-column pin from gate 1.
// Real SQLite, the real migration files, the real KV wrapper (kvmeter.js) with the real tap. Fake names and phones only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meterEnv, setKvTap } from '../kvmeter.js';
import { installD1Dual, d1Drain, d1Answer, _resetD1Write, DUAL_FLAG } from '../d1write.js';
import { sheetHookFetch, CALL_COLS } from '../sheetsdirect.js';
import { noteHookWrite, noteSheetWrite, readSnapshot, _resetSnapshotState } from '../snapshot.js';
import { fakeD1, fakeKv } from '../d1/testkit.mjs';

const ON = { [DUAL_FLAG]: JSON.stringify({ value: 'on' }) };
const TOK = 'aaaaaaaa-0000-4000-8000-000000000001', T8 = 'aaaaaaaa';
const P1 = '972500001001', P2 = '972500001002', G1 = `G-${T8}-1`, G2 = `G-${T8}-2`;
/* an env the way index.js builds it: the KV wrapper, then the tap */
function mk({ on = true, db = fakeD1(), kv } = {}) {
  const raw = kv || fakeKv(on ? ON : {});
  const env = meterEnv({ DB: db, RATE: raw });
  if (db) { _resetD1Write(env); installD1Dual(env, setKvTap); }
  return { env, raw, db };
}

/* ── 5. (d) answers ─────────────────────────────────────────────────── */
const hookEnv = extra => { const x = mk(extra); x.env.HOOK_EVENTS = 'https://hook.test/events'; x.env.BRAIN_HOOK = 'https://hook.test/brain'; return x; };
const callResult = (o = {}) => JSON.stringify({ event_type: 'call_result', guest_id: G1, rsvp: 'מגיע', party: '3', call_status: 'בוצע', answer: 'ענה', ts: '2027-01-02T23:30:00.000Z', tries: '__keep__', ...o });
test('answers: every call_result the sheet took is one history row; a retry is not a second row; nothing is noted when the write failed', async () => {
  const { env, db } = hookEnv();
  const okJson = async () => new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  const post = (body, fetcher = okJson) => sheetHookFetch(env, env.HOOK_EVENTS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, fetcher);
  const r = await post(callResult()); assert.equal(r.status, 200); assert.equal(await r.text(), '{"ok":true}', 'the response is handed back untouched');
  await post(callResult());                                        /* the outbox replays the very same write */
  await post(callResult({ rsvp: 'לא מגיע', party: '', answer: 'ענה בוואטסאפ', ts: '2027-01-03T12:30:00Z' }));   /* the guest changed the answer */
  await post(callResult({ rsvp: '__keep__', party: '__keep__', call_status: 'לא ענה', answer: 'לא ענה' }));     /* a call with no answer writes no answer */
  await post(callResult({ guest_id: G2, rsvp: '__keep__', party: '2', answer: 'עדכון כמות' }));                 /* party only */
  await post(callResult({ guest_id: G2, rsvp: 'מגיע' }), async () => new Response('busy', { status: 500 }));      /* Make / Sheets refused */
  await post(callResult({ guest_id: G2, rsvp: 'מגיע' }), async () => { throw new Error('network'); }).catch(() => {});
  await post(JSON.stringify({ event_type: 'guests_file', token: TOK }));
  await post(callResult({ guest_id: 'G-bbbbbbbb-9', rsvp: 'מתלבט' }), async () => new Response('Accepted', { status: 200, headers: { 'Content-Type': 'text/plain' } }));
  await d1Drain(env);
  const rows = db.rows('SELECT token, guest_id, rsvp, party, method, answer, call_status, confirmed, day FROM answers_history ORDER BY id').map(x => ({ ...x }));
  assert.deepEqual(rows, [
    { token: T8, guest_id: G1, rsvp: 'מגיע', party: 3, method: null, answer: 'ענה', call_status: 'בוצע', confirmed: 1, day: '2027-01-03' },
    { token: T8, guest_id: G1, rsvp: 'לא מגיע', party: null, method: 'wa', answer: 'ענה בוואטסאפ', call_status: 'בוצע', confirmed: 1, day: '2027-01-03' },
    { token: T8, guest_id: G2, rsvp: null, party: 2, method: null, answer: 'עדכון כמות', call_status: 'בוצע', confirmed: 1, day: '2027-01-03' },
    { token: 'bbbbbbbb', guest_id: 'G-bbbbbbbb-9', rsvp: 'מתלבט', party: 3, method: null, answer: 'ענה', call_status: 'בוצע', confirmed: 0, day: '2027-01-03' },
  ]);
  assert.equal(db.row('SELECT at FROM answers_history ORDER BY id LIMIT 1').at, '2027-01-02T23:30:00.000Z', '23:30 UTC is already 3 January in Israel');
  /* a timestamp that is not an ISO instant is not trusted (dd/mm would be read as mm/dd): the time of the write is used */
  d1Answer(env, { guest_id: G2, rsvp: 'מגיע', ts: '03/01/2027 11:00' }); await d1Drain(env);
  const odd = db.row('SELECT at, day FROM answers_history ORDER BY id DESC LIMIT 1');
  assert.ok(Math.abs(Date.parse(odd.at) - Date.now()) < 5000);
  /* the final-answer marker */
  await env.RATE.put('rsvpfinal:' + G1, 'לא מגיע', { expirationTtl: 400 * 86400 }); await d1Drain(env);
  assert.equal(db.row("SELECT value FROM marks WHERE fam='rsvpfinal' AND k=?", G1).value, 'לא מגיע');
  await env.RATE.delete('rsvpfinal:' + G1); await d1Drain(env);
  assert.equal(db.row("SELECT value FROM marks WHERE fam='rsvpfinal' AND k=?", G1).value, null);
  assert.equal(db.row("SELECT COUNT(*) AS n FROM marks WHERE fam='rsvpfinal'").n, 1);
});

test('answers: a batch correction of column P (not a call_result) is noted too, with the guest id of the row; other columns are not', async () => {
  const guests = [1, 2, 3].map(i => { const r = Array(31).fill(''); r[2] = `G-${T8}-${i}`; r[4] = '05000010' + i; r[15] = 'מגיע'; r[28] = TOK; return r; });
  const { env, db } = hookEnv();
  env.HOOK_STATUS = 'https://hook.test/status';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ events: { values: [] }, guests: { values: guests }, leads: { values: [] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    _resetSnapshotState(env);
    const snap = await readSnapshot(env, 'write');
    assert.equal(snap.guests.values.length, 3, 'the fixture snapshot was read');
    await noteSheetWrite(env, [{ range: 'אורחים!P3', values: [['']] }, { range: 'אורחים!N3', values: [['']] }, { range: 'אורחים!V3', values: [['נדרשת שיחה']] }, { range: 'אורחים!V4', values: [['']] }]);
    await noteSheetWrite(env, [{ range: 'אורחים!P3', values: [['']] }, { range: 'אורחים!N3', values: [['']] }]);   /* the same correction replayed inside the minute */
    await d1Drain(env);
    const rows = db.rows('SELECT guest_id, rsvp, party, method, confirmed FROM answers_history').map(x => ({ ...x }));
    assert.deepEqual(rows, [{ guest_id: `G-${T8}-2`, rsvp: '', party: null, method: 'manual', confirmed: 1 }]);
  } finally { globalThis.fetch = realFetch; }
});

test('fix-first item of gate 1: noteHookWrite patches the party count into column N (13), the column sheetsdirect writes; column Q (16) is untouched', async () => {
  assert.equal(CALL_COLS.party, 13); assert.equal(CALL_COLS.rsvp, 15);
  const guests = [1, 2].map(i => { const r = Array(31).fill(''); r[2] = `G-${T8}-${i}`; r[16] = 'keep-me'; r[28] = TOK; return r; });
  const { env } = hookEnv({ on: false }); env.HOOK_STATUS = 'https://hook.test/status';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ events: { values: [] }, guests: { values: guests }, leads: { values: [] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    _resetSnapshotState(env);
    await readSnapshot(env, 'write'); await new Promise(r => setTimeout(r, 3));
    await noteHookWrite(env, JSON.stringify({ event_type: 'call_result', guest_id: G2, rsvp: 'מגיע', party: '5' }));
    const g = (await readSnapshot(env, 'guest')).guests.values[1];
    assert.equal(g[CALL_COLS.party], '5'); assert.equal(g[CALL_COLS.rsvp], 'מגיע'); assert.equal(g[16], 'keep-me');
  } finally { globalThis.fetch = realFetch; }
});
