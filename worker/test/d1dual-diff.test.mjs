// node --test worker/test/d1dual-diff.test.mjs — D1 gate 2 (31/12): the nightly sample diff and the nightly wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meterEnv, setKvTap } from '../kvmeter.js';
import { installD1Dual, d1Drain, d1Answer, dualDiff, dualNightly, sampleEvents, _resetD1Write, DUAL_FLAG, SAMPLE_EVENTS, SAMPLE_GUESTS, MAX_KV_READS, SETTLE_MS } from '../d1write.js';
import { reconcile, reconcileNightly, handleD1Mirror, FLAG_KEY, _resetD1Memo } from '../d1mirror.js';
import { fakeD1, fakeKv } from '../d1/testkit.mjs';

const ilDay = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ms));
const TODAY = ilDay(Date.now());
const tok = n => `${String(n).repeat(8)}-0000-4000-8000-000000000001`;
const phone = (e, i) => '9725' + String(e) + String(1000000 + i);
const BODY = 'טקסט סודי של הודעה';
/* tonight's window of an 80-guest event: the i-th guest number in it (1-based numbers) */
const WIN = (Math.floor(Date.now() / 86400e3) * SAMPLE_GUESTS) % 80;
const inWin = i => ((WIN + i) % 80) + 1;
/* 5 events around today (4 live, 1 cancelled), 80 guests each */
function sheet(edit = {}) {
  const day = d => ilDay(Date.now() + d * 86400e3);
  const events = [[1, 0], [2, 2], [3, -1], [4, 40], [5, 1]].map(([n, d]) => { const r = Array(45).fill(''); r[1] = tok(n); r[2] = 'לקוחה בדיקה ' + n; r[6] = day(d); if (n === 5) r[27] = 'בוטל'; return r; });
  const guests = [];
  for (const n of [1, 2, 3, 4, 5]) for (let i = 1; i <= 80; i++) {
    const r = Array(31).fill(''); const id = `G-${String(n).repeat(8)}-${i}`;
    r[2] = id; r[3] = 'דנה בדיקה ' + i; r[4] = phone(n, i); r[8] = 'נשלח'; r[13] = i % 3 ? '' : '2'; r[15] = edit[id] !== undefined ? edit[id] : (i % 2 ? 'מגיע' : ''); r[21] = ''; r[28] = tok(n); guests.push(r);
  }
  return { ok: true, events: { values: events }, guests: { values: guests }, leads: { values: [] } };
}
async function world({ dual = true, upTo } = {}) {
  const raw = fakeKv({ [FLAG_KEY]: JSON.stringify({ value: 'on' }), ...(dual ? { [DUAL_FLAG]: JSON.stringify({ value: 'on' }) } : {}) });
  const db = fakeD1(upTo ? { upTo } : {});
  const env = meterEnv({ DB: db, RATE: raw }); _resetD1Memo(env); _resetD1Write(env); installD1Dual(env, setKvTap);
  await reconcile(env, sheet(), { quiet: true });
  return { env, raw, db };
}
/* a day of real traffic for the sampled events, written through the wrapped KV */
async function traffic(env) {
  for (const n of [1, 2, 3]) for (let i = 1; i <= 80; i++) {
    const id = `G-${String(n).repeat(8)}-${i}`, p = phone(n, i);
    await env.RATE.put(`wsent:${tok(n)}:1:${p}`, '1', { expirationTtl: 30 * 86400 });
    await env.RATE.put(`wst:${tok(n)}:1:${p}`, i % 4 ? 'delivered' : 'read');
    if (i % 10 === 0) { await env.RATE.put(`wferr:${tok(n)}:2:${p}`, '131026'); await env.RATE.put(`wdead:${tok(n)}:2:${p}`, '131026'); }
    if (i % 7 === 0) await env.RATE.put(`shirtry:${id}:${TODAY}`, '1', { expirationTtl: 2 * 86400 });
    if (i % 2) { await env.RATE.put('rsvpfinal:' + id, 'מגיע'); d1Answer(env, { guest_id: id, rsvp: 'מגיע', ts: new Date().toISOString(), confirmed: true }); }
    if (i <= 10) await env.RATE.put(`log:${p}:${Date.now() + i}`, JSON.stringify({ dir: 'out', text: BODY + ' ' + i, status: 'sent', at: new Date().toISOString() }));
  }
  await env.RATE.put('teamissue:t1', JSON.stringify({ id: 't1', title: 'משימה', status: 'open', created_at: new Date().toISOString() }));
  await env.RATE.put('recmeta:call_1', JSON.stringify({ at: new Date().toISOString(), phone: phone(1, 1), token: tok(1), bytes: 10, duration_ms: 5000 }));
  await d1Drain(env, { stats: true });
}
/* the diff judges only rows older than ten minutes: make the rows of `traffic` eleven minutes old */
function age(db) {
  const ms = SETTLE_MS + 60e3;
  for (const c of ['sent_ms', 'fail_ms', 'err_ms', 'dead_ms', 'dlv_ms']) db.db.prepare(`UPDATE sends SET ${c} = ${c} - ${ms}`).run();
  for (const t of ['marks', 'messages', 'team_items']) db.db.prepare(`UPDATE ${t} SET at_ms = at_ms - ${ms}`).run();
  for (const r of db.rows('SELECT id, at FROM answers_history')) db.db.prepare('UPDATE answers_history SET at = ? WHERE id = ?').run(new Date(Date.parse(r.at) - ms).toISOString(), r.id);
}

test('sampleEvents: the live events nearest to today, at most three, never a cancelled one', () => {
  const s = sampleEvents(sheet(), TODAY);
  assert.equal(SAMPLE_EVENTS, 3);
  assert.deepEqual(s.map(e => e.token), [tok(1), tok(3), tok(2)]);
});

test('a clean day: every sampled value matches, KV is read by key only (zero list calls), reads are capped', async () => {
  const { env, raw } = await world(); await traffic(env); age(env.DB);
  raw.n.list = 0; const gets0 = raw.n.get;
  const rep = await dualDiff(env, sheet());
  assert.equal(raw.n.list, 0, 'never list()');
  assert.equal(rep.ok, true); assert.equal(rep.diff, 0, JSON.stringify(rep.fams)); assert.equal(rep.kv_only, 0);
  assert.deepEqual(rep.events, ['11111111', '33333333', '22222222']);
  for (const f of ['guests', 'sends', 'calls', 'answers', 'messages', 'team']) { assert.ok(rep.fams[f].checked > 0, f + ' was sampled'); assert.equal(rep.fams[f].match, rep.fams[f].checked, f); }
  assert.equal(SAMPLE_GUESTS, 10); assert.equal(MAX_KV_READS, 300);
  assert.equal(rep.fams.guests.checked, 3 * 10 * 4, '3 events × 10 guests × 4 fields');
  assert.equal(rep.fams.sends.checked, 3 * 10 * 2 * 3, '3 events × 10 guests × 2 waves × 3 markers');
  assert.equal(rep.kv_reads, raw.n.get - gets0, 'every KV read is counted');
  assert.ok(rep.kv_reads <= 280, 'reads: ' + rep.kv_reads); assert.equal(rep.capped, false); assert.equal(rep.kv_errors, 0);
});

test('rows younger than ten minutes are not judged (KV and D1 may not agree yet)', async () => {
  const { env } = await world(); await traffic(env); age(env.DB);
  env.DB.db.prepare('UPDATE sends SET dlv = ? WHERE dlv_ms IS NOT NULL').run('failed');
  assert.equal((await dualDiff(env, sheet())).fams.sends.diff, 30, 'ten minutes old: judged');
  env.DB.db.prepare('UPDATE sends SET dlv_ms = ?').run(Date.now());
  assert.equal((await dualDiff(env, sheet())).fams.sends.diff, 0, 'fresh: not judged');
});

test('a planted difference in every family is found, counted and named by guest id, with no phone and no message text', async () => {
  const { env, raw, db } = await world(); await traffic(env); age(env.DB);
  const s = sheet();
  const g = i => `G-11111111-${inWin(i)}`, ph = i => phone(1, inWin(i));
  const odd = [0, 1].map(inWin).find(n => n % 2);                            /* a guest with an answer */
  db.db.prepare('UPDATE sends SET dlv = ? WHERE token = ? AND wave = ? AND phone = ?').run('failed', tok(1), '1', ph(0));     /* sends: a wrong status */
  db.db.prepare("INSERT OR REPLACE INTO marks (fam, k, guest_id, day, value, at_ms) VALUES ('shirtry', ?, ?, ?, '1', 1)").run(`${g(1)}:${TODAY}`, g(1), TODAY);   /* calls: a try D1 has and KV may not */
  raw.m.delete(`shirtry:${g(1)}:${TODAY}`);
  db.db.prepare("UPDATE marks SET value = 'לא מגיע' WHERE fam = 'rsvpfinal' AND k = ?").run(`G-11111111-${odd}`);                 /* answers: the marker */
  db.db.prepare('UPDATE guests SET rsvp = ? WHERE key = ?').run('לא מגיע', g(2));                                                 /* guests: the mirror row */
  db.db.prepare('UPDATE messages SET body = ?').run('אחר');                           /* messages */
  db.db.prepare("UPDATE team_items SET status = 'done'").run();                                                                   /* team */
  db.db.prepare('UPDATE calls SET duration_ms = 1').run();                                                                        /* calls: the kept record */
  const rep = await dualDiff(env, s);
  for (const f of ['guests', 'sends', 'calls', 'answers', 'messages', 'team']) assert.ok(rep.fams[f].diff >= 1, f + ': ' + JSON.stringify(rep.fams[f]));
  assert.equal(rep.fams.sends.diff, 1); assert.equal(rep.fams.guests.diff, 1); assert.equal(rep.fams.calls.diff, 2); assert.equal(rep.fams.messages.diff, 20); assert.equal(rep.fams.team.diff, 1);
  assert.ok(rep.examples.some(x => x.fam === 'guests' && x.what === 'rsvp' && x.id === g(2)));
  /* what leaves the Worker: the Slack line and the run-log row */
  const posts = [];
  const night = await dualNightly(env, s, { slackPost: async (_e, t) => { posts.push(t); } });
  assert.equal(night.problem, 'diff'); assert.equal(night.posted, true); assert.equal(posts.length, 1);
  const note = db.row("SELECT note FROM mirror_runs WHERE kind = 'dualdiff' ORDER BY id DESC").note;
  for (const text of [posts[0], note, JSON.stringify(rep)]) {
    assert.equal(/9725\d{8}/.test(text), false, 'no phone number');
    assert.equal(text.includes('טקסט סודי'), false, 'no message text'); assert.equal(text.includes('דנה בדיקה'), false, 'no guest name');
  }
  assert.match(posts[0], /D1 · כתיבה כפולה/); assert.match(posts[0], /שליחות: 1 הבדלים/);
});

test('values KV holds from before the switch are reported as kv_only (the backfill gap), not as a difference', async () => {
  const { env, raw } = await world(); await traffic(env); age(env.DB);
  const even = [0, 1].map(inWin).find(n => n % 2 === 0);                          /* a guest of tonight's window with no final answer */
  raw.m.set(`wsent:${tok(1)}:2:${phone(1, inWin(0))}`, '1'); raw.m.set(`wsent:${tok(1)}:2:${phone(1, inWin(1))}`, '1'); raw.m.set(`rsvpfinal:G-11111111-${even}`, 'לא מגיע');
  const rep = await dualDiff(env, sheet());
  assert.equal(rep.diff, 0); assert.equal(rep.kv_only, 3); assert.equal(rep.fams.sends.kv_only, 2); assert.equal(rep.fams.answers.kv_only, 1);
  const posts = []; const night = await dualNightly(env, sheet(), { slackPost: async (_e, t) => { posts.push(t); } });
  assert.equal(night.problem, ''); assert.equal(posts.length, 0, 'the known gap does not ring every night');
});

test('an answer changed by hand in the sheet shows as history-vs-sheet', async () => {
  const { env } = await world(); await traffic(env); age(env.DB);
  const edit = {}; for (let i = 1; i <= 80; i++) edit[`G-11111111-${i}`] = 'לא מגיע';
  const rep = await dualDiff(env, sheet(edit));
  assert.equal(rep.fams.answers.diff, 5, 'the five guests of the window who had answered');
  assert.ok(rep.examples.some(x => x.what === 'history-vs-sheet'));
});

test('nightly: a clean night with the switch on posts nothing and logs its verdict; lost writes post; the switch off runs no query', async () => {
  const { env, raw, db } = await world(); await traffic(env); age(env.DB);
  const posts = []; const deps = { readSnapshot: async () => sheet(), slackPost: async (_e, t) => { posts.push(t); } };
  const r1 = await reconcileNightly(env, deps);
  assert.equal(r1.ok, true); assert.equal(r1.posted, false); assert.equal(r1.dual.problem, ''); assert.equal(r1.dual.posted, false); assert.equal(posts.length, 0);
  const note = JSON.parse(db.row("SELECT note FROM mirror_runs WHERE kind = 'dualdiff' ORDER BY id DESC").note);
  assert.equal(note.ok, true); assert.equal(note.diff, 0); assert.ok(note.counters.find(c => c.fam === 'sends').written > 0);
  assert.equal(raw.n.list, 0);
  /* a day on which copies were lost */
  db.db.prepare("UPDATE dual_stats SET failed = 7, dropped = 2 WHERE fam = 'sends'").run();
  const r2 = await reconcileNightly(env, deps);
  assert.equal(r2.dual.problem, 'lost-writes'); assert.equal(posts.length, 1); assert.match(posts[0], /שליחות: 7 כתיבות נכשלו, 2 לא נוסו/);
  /* the hand route */
  const d = { isAdmin: (_e, k) => k === 'k', deny: (s, e) => ({ s, e }), okJson: x => x, readSnapshot: async () => sheet(), slackPost: deps.slackPost };
  const st = await handleD1Mirror(new Request('https://x.test/api/d1-mirror', { method: 'POST', body: JSON.stringify({ admin_key: 'k', action: 'dual-status' }) }), env, '', d);
  assert.equal(st.flag, true); assert.equal(st.migrated, true); assert.ok(st.diffs.length >= 2);
  const dd = await handleD1Mirror(new Request('https://x.test/api/d1-mirror', { method: 'POST', body: JSON.stringify({ admin_key: 'k', action: 'dual-diff' }) }), env, '', d);
  assert.equal(dd.ok, true); assert.equal(posts.length, 1, 'the hand diff is quiet unless asked');
  assert.deepEqual(await handleD1Mirror(new Request('https://x.test/api/d1-mirror', { method: 'POST', body: JSON.stringify({ admin_key: 'no', action: 'dual-diff' }) }), env, '', d), { s: 403, e: 'bad-admin-key' });
});

test('nightly with the switch OFF on a database that has only migration 0001 (production right after the deploy): no error, no post, no query on a new table', async () => {
  const { env, raw, db } = await world({ dual: false, upTo: 1 });
  const seen = []; const prep = db.prepare; db.prepare = sql => { seen.push(sql); return prep(sql); };
  const posts = [];
  const r = await reconcileNightly(env, { readSnapshot: async () => sheet(), slackPost: async (_e, t) => { posts.push(t); } });
  assert.equal(r.ok, true); assert.equal(r.clean, true); assert.equal(r.dual, undefined); assert.equal(posts.length, 0);
  assert.equal(seen.some(q => /dual_stats|marks|sent_ms|answers_history|dualdiff/.test(q)), false);
  assert.equal(raw.gets[DUAL_FLAG], 1);
  assert.deepEqual(await dualNightly(env, sheet(), {}), { ok: false, skipped: 'off' });
});

test('KV that stops answering: the unread values are not differences, the night is reported as a check that failed', async () => {
  const { env, raw, db } = await world(); await traffic(env); age(env.DB);
  let n = 0; const get = raw.get.bind(raw);
  raw.get = async k => { if (/^(wsent|wdead|wst|shirtry|rsvpfinal|log|teamissue|recmeta):/.test(k) && ++n > 20) throw new Error('KV down'); return get(k); };
  const rep = await dualDiff(env, sheet());
  assert.equal(rep.ok, false); assert.equal(rep.error, 'kv-read-failed'); assert.equal(rep.diff, 0, JSON.stringify(rep.fams)); assert.ok(rep.kv_errors > 5);
  const posts = []; const night = await dualNightly(env, sheet(), { slackPost: async (_e, t) => { posts.push(t); } });
  assert.equal(night.problem, 'failed'); assert.equal(posts.length, 1); assert.match(posts[0], /הבדיקה נכשלה/);
  assert.equal(JSON.parse(db.row("SELECT note FROM mirror_runs WHERE kind = 'dualdiff' ORDER BY id DESC").note).ok, false);
});

test('the read cap holds whatever is asked for: a whole-event sample stops at 300 KV reads and judges only what it read', async () => {
  const { env, raw } = await world(); await traffic(env); age(env.DB);
  const gets0 = raw.n.get;
  const rep = await dualDiff(env, sheet(), { guests: 80, events: 3, maxKv: 100000 });
  assert.ok(raw.n.get - gets0 <= MAX_KV_READS, 'reads: ' + (raw.n.get - gets0)); assert.equal(rep.capped, true); assert.equal(rep.diff, 0);
});
