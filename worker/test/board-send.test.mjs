// node --test worker/test/board-send.test.mjs — the "+" of the send board (board-send.js): an added send for a chosen day.
// Fake KV, fake senders, fake Meta. Nothing here reaches a network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleBoardSend, runBoardSends, readJob, readIndex, listPublic, dayError, textError, lastDay, summaryHe, publicJob, TAG, TMPL_NAME, SWITCH } from '../board-send.js';
import { undeliveredByEvent } from '../undelivered.js';

const TOK = 'aaaaaaaa-1111-4222-8333-444444444444', TOK2 = 'bbbbbbbb-1111-4222-8333-444444444444';
const TODAY = '2027-01-05', TOMORROW = '2027-01-06';   /* a Tuesday and a Wednesday */
const NOON = Date.parse('2027-01-05T09:00:00Z');       /* 11:00 in Israel */
const P = n => '97250000' + String(1000 + n);
const TEXT = 'שלום, רצינו לעדכן שהאירוע מתחיל בשעה שמונה בערב. מחכים לכם!';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', cursor } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true, cursor: undefined }) };
}
const evRow = (token, name, date, cancelled = '') => { const r = Array(40).fill(''); r[1] = token; r[2] = name; r[5] = 'חתונה'; r[6] = date; r[27] = cancelled; r[34] = name; return r; };
const gRow = (token, id, name, phone, rsvp = '') => { const r = Array(30).fill(''); r[2] = id; r[3] = name; r[4] = phone; r[15] = rsvp; r[28] = token; return r; };
function world(over = {}) {
  const raw = { events: { values: [evRow(TOK, 'דנה ויואב בדיקה', '2027-01-20'), evRow(TOK2, 'אירוע אחר בדיקה', '2027-01-25')] },
    guests: { values: [gRow(TOK, 'g1', 'דנה בדיקה', P(1)), gRow(TOK, 'g2', 'יואב בדיקה', P(2), 'מגיע'), gRow(TOK, 'g3', 'רות בדיקה', P(3), 'לא מגיע'), gRow(TOK, 'g4', 'גיל בדיקה', P(4), 'מתלבט'), gRow(TOK2, 'x1', 'אחר בדיקה', P(9))] } };
  const env = { RATE: kv(over.kv || {}) };
  const sent = [], meta = [], logs = [], slack = [];
  const state = { day: TODAY, hm: '11:00', ms: NOON, open: true, status: 'PENDING', lead: true, remaining: 500, paused: false, failed: over.failed || [] };
  const d = {
    deny: (status, error) => new Response(JSON.stringify({ ok: false, error }), { status }),
    okJson: o => new Response(JSON.stringify(o), { status: 200 }),
    access: async (rq, e, key) => (key === 'k' ? { me: { name: 'בודק', email: 't@example.test' }, lead: state.lead, owner: state.lead } : null),
    now: () => ({ day: state.day, hm: state.hm, ms: state.ms }),
    snapshot: async () => raw, normPhone: p => String(p || '').replace(/\D/g, ''), noContact: () => false, paused: async () => state.paused,
    sendWindowState: () => ({ open: state.open }), guestCapacity: async () => ({ remaining: state.remaining }), pace: 25,
    phoneBlocked: async (e, p) => !!(over.blocked || []).includes(p), wrongNum: async () => false,
    undelivered: async () => ({ [TOK]: { name: 'x', list: state.failed } }), blastsOff: async () => false,
    templateStatus: async (e, name) => { meta.push(['status', name]); return state.status; },
    meta: async (e, path, body) => { meta.push([path, body]); return over.metaFail ? { error: { message: 'bad' } } : { id: 'T1', status: 'PENDING' }; },
    waba: 'WABA',
    sendTemplate: async (e, to, name, params, img, lang, channel, ctx) => { sent.push({ via: 'custom', to, name, params, channel, ctx }); return over.sendFail && over.sendFail(to) ? { ok: false, error: 'x' } : { ok: true }; },
    resendInvitation: async (e, phone, ctx) => { sent.push({ via: 'invite', to: phone, ctx }); return { ok: true }; },
    sendConfirmed: async (e, token, gid, ctx) => { sent.push({ via: 'confirmed', gid, ctx }); return gid === 'g2' ? { ok: true } : { ok: false, skip: true, error: 'not-confirmed' }; },
    logEvent: async (e, row) => { logs.push(row); }, slackSend: async (e, t) => { slack.push(t); },
  };
  const call = async (body, key = 'k') => { const r = await handleBoardSend(new Request('https://x/api/board-send', { method: 'POST', body: JSON.stringify({ admin_key: key, ...body }) }), env, '', d); return { status: r.status, j: await r.json() }; };
  return { env, d, raw, state, sent, meta, logs, slack, call };
}
const tick = w => runBoardSends(w.env, w.d);

test('pure: day rules, text rules, the last day, the summary line', () => {
  const base = { evDate: '2027-01-20', today: TODAY, hm: '11:00' };
  assert.equal(dayError({ ...base, kind: 'invite', day: TODAY }), '');
  assert.equal(dayError({ ...base, kind: 'custom', day: TODAY }), 'custom-from-tomorrow');
  assert.equal(dayError({ ...base, kind: 'custom', day: TOMORROW }), '');
  assert.equal(dayError({ ...base, kind: 'invite', day: '2027-01-04' }), 'date-in-past');
  assert.equal(dayError({ ...base, kind: 'invite', day: TODAY, hm: '19:05' }), 'too-late-today');
  assert.equal(dayError({ ...base, kind: 'invite', day: '2027-01-09' }), 'shabbat');
  assert.equal(dayError({ ...base, kind: 'invite', day: TOMORROW, noContact: d => d === TOMORROW }), 'no-contact-day');
  assert.equal(dayError({ ...base, kind: 'invite', day: '2027-01-19' }), 'too-close');
  assert.equal(dayError({ ...base, kind: 'custom', day: '2027-01-19' }), '');
  assert.equal(dayError({ ...base, kind: 'custom', day: '2027-01-20' }), 'event-day');
  assert.equal(dayError({ ...base, kind: 'custom', day: 'x' }), 'bad-date');
  assert.equal(textError('קצר', TOK), 'text-too-short');
  assert.equal(textError(TEXT, TOK), '');
  assert.equal(textError(TEXT + ' {{1}}', TOK), 'no-placeholders');
  assert.equal(textError(TEXT + ' https://evil.example.com/x', TOK), 'foreign-link');
  assert.equal(textError(TEXT + ' bit.ly/abc', TOK), 'foreign-link');
  assert.equal(textError(TEXT + ' https://ishur.io/e/' + TOK, TOK), '');
  assert.equal(textError(TEXT + ' https://ishur.io/e/' + TOK2, TOK), 'foreign-link', 'another event\'s link');
  assert.equal(textError('א'.repeat(901), TOK), 'text-too-long');
  assert.equal(lastDay('custom', '2027-01-20', TOMORROW), '2027-01-09');
  assert.equal(lastDay('custom', '2027-01-08', TOMORROW), '2027-01-07');
  assert.equal(lastDay('invite', '2027-01-08', TOMORROW), '2027-01-06');
  assert.equal(summaryHe({ name: 'נעמה ונעם', kind: 'confirmed', rule: 'failed', n: 25, day: '2026-12-30' }), "נעמה ונעם · תזכורת · 25 אורחים שנכשלו · יום ד' 30/12");
  assert.equal(TAG('abc'), 'bs-abc'); assert.ok(!TAG('abc').includes(':'));
  assert.equal(TMPL_NAME(TOK, 2), 'ishur_b_aaaaaaaa_2');
});

test('who may use it: no key → 403, a team member who is not owner / manager → 403, nothing written', async () => {
  const w = world();
  assert.equal((await w.call({ action: 'list' }, 'wrong')).status, 403);
  w.state.lead = false;
  const r = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TODAY });
  assert.equal(r.status, 403); assert.equal(r.j.error, 'not-allowed');
  assert.equal(w.env.RATE.m.size, 0);
});

test('events / event: the lists the dialog needs, without full phones', async () => {
  const w = world({ failed: [{ phone: P(1), wave: '1', kind: 'retry' }, { phone: P(4), wave: '1', kind: 'dead' }] });
  const ev = await w.call({ action: 'events' });
  assert.deepEqual(ev.j.events.map(e => e.tok8), ['aaaaaaaa', 'bbbbbbbb']);
  const one = await w.call({ action: 'event', tok8: 'aaaaaaaa' });
  assert.deepEqual(one.j.counts, { all: 3, failed: 1, dead: 1, coming: 1, declined: 1 });
  assert.deepEqual(one.j.messages.map(m => m.key), ['invite', 'confirmed', 'custom']);
  assert.equal(one.j.messages.find(m => m.key === 'custom').days[0], TOMORROW, 'a new text: tomorrow is the first day offered');
  assert.equal(one.j.messages.find(m => m.key === 'invite').days[0], TODAY);
  assert.ok(!JSON.stringify(one.j).includes(P(1)), 'no full phone leaves the server');
  assert.equal(one.j.guests.length, 3); assert.equal(one.j.guests[0].tail, P(1).slice(-4));
});

test('create an existing message for everyone: scheduled → sent on its day, once, through the existing sender', async () => {
  const w = world();
  const pv = await w.call({ action: 'preview', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TOMORROW });
  assert.equal(pv.j.summary, "דנה ויואב בדיקה · הזמנה · 3 אורחים · יום ד' 6/1"); assert.equal(pv.j.changed, false);
  assert.equal((await readIndex(w.env)).length, 0, 'a preview writes nothing');
  const r = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TOMORROW });
  assert.equal(r.j.ok, true); assert.equal(r.j.changed, true); assert.equal(r.j.job.state, 'scheduled'); assert.equal(r.j.job.can_cancel, true);
  assert.match(r.j.job.by, /בודק/);
  const id = r.j.job.id;
  assert.deepEqual(await readIndex(w.env), [id]);
  await tick(w); assert.equal(w.sent.length, 0, 'not before its day');
  w.state.day = TOMORROW; w.state.ms = NOON + 864e5;
  const t1 = await tick(w);
  assert.deepEqual(w.sent.map(s => s.to), [P(1), P(2), P(4)], 'the guest who said no is not written to');
  assert.ok(w.sent.every(s => s.via === 'invite' && s.ctx.wave === 'bs-' + id && s.ctx.token === TOK), 'event-scoped, tagged for the journal');
  assert.equal(t1.jobs[0].done, true);
  const j = await readJob(w.env, id);
  assert.equal(j.state, 'done'); assert.equal(j.sent_n, 3); assert.equal(j.total, 3);
  await tick(w); await tick(w);
  assert.equal(w.sent.length, 3, 'two more pacer ticks send nothing');
  assert.equal(w.env.RATE.m.get(`bsm:${id}:${P(1)}`), '1');
  assert.equal(w.env.RATE.m.get(`gday:${P(1)}:${TOMORROW}`), TOK, 'the one-a-day guard knows');
});

test('no double send when a tick is cut in the middle of a send: the marker is written before the send', async () => {
  const w = world();
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'one', ids: ['g1'], day: TODAY });
  const id = j.job.id; assert.equal(j.job.who_he, 'דנה בדיקה');
  let seen = null;
  w.d.resendInvitation = async (e, phone) => { seen = w.env.RATE.m.get(`bsm:${id}:${phone}`); throw new Error('cut'); };
  await tick(w);
  assert.equal(seen, 'try', 'the marker exists while the sender runs');
  let calls = 0; w.d.resendInvitation = async () => { calls++; return { ok: true }; };
  await tick(w); await tick(w);
  assert.equal(calls, 0, 'nobody knows if the cut send left, so this guest is never tried again');
  const job = await readJob(w.env, id);
  assert.equal(job.state, 'done'); assert.equal(job.failed_n, 1); assert.equal(job.sent_n, 0);
});

test('a send the sender refuses cleanly is tried again, three times at most', async () => {
  const w = world();
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'one', ids: ['g1'], day: TOMORROW, text: TEXT });
  w.state.status = 'APPROVED'; w.state.day = TOMORROW;
  w.d.sendTemplate = async (e, to) => { w.sent.push(to); return { ok: false, error: '131000' }; };
  for (let i = 0; i < 5; i++) await tick(w);
  assert.equal(w.sent.length, 3);
  const job = await readJob(w.env, j.job.id);
  assert.equal(job.state, 'done'); assert.equal(job.sent_n, 0); assert.equal(job.failed_n, 3);
});

test('a new text: today is refused on the server; submitted to Meta as UTILITY; waits; sent after approval', async () => {
  const w = world();
  const no = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'all', day: TODAY, text: TEXT });
  assert.equal(no.j.ok, false); assert.equal(no.j.error, 'custom-from-tomorrow'); assert.equal(w.meta.length, 0, 'nothing went to Meta');
  const bad = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'all', day: TOMORROW, text: TEXT + ' http://x.example.com' });
  assert.equal(bad.j.error, 'foreign-link'); assert.equal(w.meta.length, 0);
  const r = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'all', day: TOMORROW, text: TEXT });
  assert.equal(r.j.job.state, 'waiting'); assert.equal(r.j.job.meta_he, 'ממתין לאישור'); assert.equal(r.j.job.tmpl, 'ishur_b_aaaaaaaa_1');
  const [path, body] = w.meta[0];
  assert.equal(path, 'WABA/message_templates'); assert.equal(body.category, 'UTILITY'); assert.equal(body.allow_category_change, false);
  assert.equal(body.components[0].text, TEXT); assert.equal(body.components[1].type, 'FOOTER');
  const id = r.j.job.id;
  w.state.day = TOMORROW;
  await tick(w);
  assert.equal(w.sent.length, 0, 'its day came, Meta has not answered: nothing leaves');
  assert.equal((await readJob(w.env, id)).wait, 'template');
  w.state.status = 'APPROVED';
  await tick(w);
  assert.deepEqual(w.sent.map(s => [s.via, s.to, s.name, s.params.length, s.channel]), [P(1), P(2), P(4)].map(p => ['custom', p, 'ishur_b_aaaaaaaa_1', 0, 'guests']));
  const j = await readJob(w.env, id);
  assert.equal(j.state, 'done'); assert.equal(j.meta, 'APPROVED'); assert.equal(publicJob(j).meta_he, 'מאושר');
  const second = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'all', day: '2027-01-07', text: TEXT });
  assert.equal(second.j.job.tmpl, 'ishur_b_aaaaaaaa_2', 'a new name per text');
});

test('a new text Meta rejects: cancelled with a plain reason, nothing sent, Slack told once', async () => {
  const w = world();
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'all', day: TOMORROW, text: TEXT });
  w.state.status = 'REJECTED'; w.state.day = TOMORROW;
  await tick(w); await tick(w);
  const job = await readJob(w.env, j.job.id);
  assert.equal(job.state, 'rejected'); assert.match(job.why_he, /מטא לא אישרה/); assert.equal(publicJob(job).meta_he, 'לא אושר');
  assert.equal(w.sent.length, 0); assert.equal(w.slack.length, 1);
});

test('Meta refuses the submission itself: nothing is saved', async () => {
  const w = world({ metaFail: true });
  const r = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'all', day: TOMORROW, text: TEXT });
  assert.equal(r.j.ok, false); assert.equal(r.j.error, 'meta-submit');
  assert.equal((await readIndex(w.env)).length, 0);
});

test('cancel: until it starts; then it is refused; a cancelled send never leaves', async () => {
  const w = world();
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TOMORROW });
  const c = await w.call({ action: 'cancel', id: j.job.id });
  assert.equal(c.j.changed, true); assert.equal(c.j.job.state, 'cancelled');
  w.state.day = TOMORROW; await tick(w);
  assert.equal(w.sent.length, 0);
  assert.deepEqual(await listPublic(w.env), [], 'a cancelled send is not on the board');
  const b = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TOMORROW });
  await tick(w);
  const late = await w.call({ action: 'cancel', id: b.j.job.id });
  assert.equal(late.j.ok, false); assert.equal(late.j.error, 'already-going');
  assert.equal((await w.call({ action: 'cancel', id: 'nope12' })).j.error, 'bad-id');
});

test('"only who failed" with a new text: resolved when it is sent, dead numbers never get it', async () => {
  const w = world({ failed: [{ phone: P(1), wave: '1', kind: 'retry' }] });
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'failed', day: TOMORROW, text: TEXT });
  assert.equal(j.job.est, 1);
  /* by the time it is sent the list has changed: g2 failed too, g4 is dead, and g1 also died on wave 2 */
  w.state.failed = [{ phone: P(1), wave: '1', kind: 'retry' }, { phone: P(1), wave: '2', kind: 'dead' }, { phone: P(2), wave: '1', kind: 'held' }, { phone: P(4), wave: '1', kind: 'dead' }];
  w.state.status = 'APPROVED'; w.state.day = TOMORROW;
  await tick(w);
  assert.deepEqual(w.sent.map(s => s.to), [P(2)], 'the list of the send day, without the dead');
  assert.equal((await readJob(w.env, j.job.id)).total, 1);
});

test('a number that died after the list was frozen is skipped at its turn (wdead on any wave)', async () => {
  const w = world();
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'pick', ids: ['g1', 'g2', 'g3'], day: TODAY });
  assert.equal(j.job.est, 2, 'the guest who said no is not counted');
  w.state.remaining = 1; await tick(w);
  assert.deepEqual(w.sent.map(s => s.to), [P(1)], 'the daily capacity cut the tick');
  assert.equal((await readJob(w.env, j.job.id)).state, 'sending');
  await w.env.RATE.put(`wdead:${TOK}:3:${P(2)}`, '131026');
  w.state.remaining = 50; await tick(w);
  assert.equal(w.sent.length, 1);
  const job = await readJob(w.env, j.job.id);
  assert.equal(job.state, 'done'); assert.equal(job.skipped_n, 1); assert.equal(job.sent_n, 1);
});

test('held event, general pause, the switch, a closed window: nothing leaves; released → it leaves', async () => {
  const w = world();
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TODAY });
  await w.env.RATE.put('hold:' + TOK, '1');
  await tick(w); assert.equal(w.sent.length, 0); assert.equal((await readJob(w.env, j.job.id)).wait, 'hold');
  assert.equal(publicJob(await readJob(w.env, j.job.id)).wait_he, 'האירוע עצור. יוצא כשמשחררים אותו');
  await w.env.RATE.delete('hold:' + TOK);
  w.state.paused = true; assert.equal((await tick(w)).paused, true); assert.equal(w.sent.length, 0);
  w.state.paused = false;
  await w.env.RATE.put('auto:off:' + SWITCH, '1');
  assert.equal((await tick(w)).off, true); assert.equal(w.sent.length, 0);
  const blocked = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TODAY });
  assert.equal(blocked.j.error, 'off', 'the switch also stops new ones');
  await w.env.RATE.delete('auto:off:' + SWITCH);
  w.state.open = false; await tick(w); assert.equal(w.sent.length, 0); assert.equal((await readJob(w.env, j.job.id)).wait, 'window');
  w.state.open = true; w.state.hm = '19:10'; await tick(w); assert.equal(w.sent.length, 0);
  w.state.hm = '11:00'; w.state.remaining = 0; await tick(w); assert.equal(w.sent.length, 0); assert.equal((await readJob(w.env, j.job.id)).wait, 'cap');
  w.state.remaining = 100; await tick(w);
  assert.equal(w.sent.length, 3);
});

test('a held event cannot get a new send; a cancelled or passed event ends the job without sending', async () => {
  const w = world({ kv: { ['hold:' + TOK]: '1' } });
  assert.equal((await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TODAY })).j.error, 'event-stopped');
  const w2 = world();
  const { j } = await w2.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TOMORROW });
  w2.raw.events.values[0][27] = 'כן'; w2.state.day = TOMORROW;
  await tick(w2);
  assert.equal(w2.sent.length, 0); assert.equal((await readJob(w2.env, j.job.id)).state, 'missed');
});

test('late: after its last day nothing is sent; blocked phones and another event\'s message today are respected', async () => {
  const w = world({ blocked: [P(2)] });
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TODAY });
  await w.env.RATE.put(`gday:${P(4)}:${TODAY}`, TOK2);
  await tick(w);
  assert.deepEqual(w.sent.map(s => s.to), [P(1)], 'blocked is skipped; the guest another event wrote to today waits');
  assert.equal((await readJob(w.env, j.job.id)).state, 'sending');
  w.state.day = '2027-01-09';   /* past last (today + 3) */
  await tick(w);
  const job = await readJob(w.env, j.job.id);
  assert.equal(w.sent.length, 1); assert.equal(job.state, 'done'); assert.match(job.why_he, /יצאו 1 מתוך 3/);
});

test('the confirmed reminder goes through its own sender by guest id; not-confirmed guests are skipped', async () => {
  const w = world();
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'confirmed', rule: 'all', day: TODAY });
  await tick(w);
  assert.deepEqual(w.sent.map(s => s.gid), ['g1', 'g2', 'g4']);
  const job = await readJob(w.env, j.job.id);
  assert.equal(job.sent_n, 1); assert.equal(job.skipped_n, 2); assert.equal(job.state, 'done');
});

test('the invitation to "only who failed" reopens them for the wave engine (the retry-failed step) and notes the day for the board', async () => {
  const w = world({ kv: { [`wferr:${TOK}:1:${P(1)}`]: '131049', [`wave:${TOK}:1`]: '1', [`gday:${P(1)}:${TODAY}`]: TOK },
    failed: [{ phone: P(1), wave: '1', kind: 'held' }, { phone: P(4), wave: '1', kind: 'dead' }] });
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'failed', day: TODAY });
  assert.equal(j.job.reopen, true);
  await tick(w);
  assert.equal(w.sent.length, 0, 'this path does not send by itself');
  assert.equal(w.env.RATE.m.has(`wferr:${TOK}:1:${P(1)}`), false);
  assert.equal(w.env.RATE.m.has(`wave:${TOK}:1`), false, 'the wave is open again');
  assert.equal(w.env.RATE.m.get('pacer:pending'), TODAY);
  assert.deepEqual(JSON.parse(w.env.RATE.m.get('reopen:' + TODAY)).by, { aaaaaaaa: { w1: 1 } });
  const job = await readJob(w.env, j.job.id);
  assert.equal(job.state, 'done'); assert.equal(job.reopened_n, 1); assert.match(job.why_he, /1 אורחים חזרו לתור/);
  await tick(w);
  assert.deepEqual(JSON.parse(w.env.RATE.m.get('reopen:' + TODAY)).by, { aaaaaaaa: { w1: 1 } }, 'not counted twice');
});

test('undeliveredByEvent { only }: the same rule over one event\'s keys', async () => {
  const env = { RATE: kv({ [`wferr:${TOK}:1:${P(1)}`]: '131049', [`wfail:${TOK}:2:${P(2)}`]: '2', [`wdead:${TOK}:1:${P(4)}`]: '131026',
    [`wferr:${TOK}:1:${P(5)}`]: 'x', [`wsent:${TOK}:1:${P(5)}`]: '1', [`wferr:${TOK2}:1:${P(9)}`]: 'x' }) };
  const raw = { events: { values: [evRow(TOK, 'דנה ויואב בדיקה', '2027-01-20')] }, guests: { values: [gRow(TOK, 'g1', 'דנה בדיקה', P(1))] } };
  const all = await undeliveredByEvent(env, raw), one = await undeliveredByEvent(env, raw, { only: TOK });
  const norm = o => (o.list || []).map(g => `${g.phone}|${g.wave}|${g.kind}`).sort();
  assert.deepEqual(norm(one[TOK]), norm(all[TOK]));
  assert.deepEqual(norm(one[TOK]), [`${P(1)}|1|held`, `${P(2)}|2|retry`, `${P(4)}|1|dead`]);
  assert.deepEqual(Object.keys(one), [TOK], 'the other event is not read');
});

test('the invitation sender\'s own limit (3 an hour per phone) and an unread list: nobody is marked failed, the send waits', async () => {
  const w = world();
  const { j } = await w.call({ action: 'create', tok8: 'aaaaaaaa', kind: 'invite', rule: 'all', day: TODAY });
  w.d.resendInvitation = async (e, phone) => { w.sent.push(phone); return phone === P(1) ? { ok: false, why: 'too-many' } : { ok: true }; };
  await tick(w);
  let job = await readJob(w.env, j.job.id);
  assert.equal(job.state, 'sending'); assert.equal(job.sent_n, 2); assert.equal(job.failed_n, 0);
  assert.equal(w.env.RATE.m.has(`bsm:${j.job.id}:${P(1)}`), false, 'open again, without a strike');
  w.d.resendInvitation = async () => ({ ok: false, why: 'reader-failed' });
  await tick(w);
  job = await readJob(w.env, j.job.id);
  assert.equal(job.failed_n, 0); assert.equal(job.state, 'sending'); assert.equal(job.wait, 'window');
  w.d.resendInvitation = async () => ({ ok: true });
  await tick(w);
  assert.equal((await readJob(w.env, j.job.id)).state, 'done');
});

/* ── the wiring in index.js: the real deps object, the real route, one real pacer step. fetch is closed: nothing may leave ── */
test('index.js wiring: every dep board-send.js reads exists; /api/board-send answers through the Worker; a tick with the real deps runs', async () => {
  const { default: worker, _boardSendDeps } = await import('../index.js');
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../board-send.js', import.meta.url), 'utf8');
  const realFetch = globalThis.fetch, asked = [];
  globalThis.fetch = async u => { asked.push(String(u)); return new Response('{}'); };
  try {
    const env = { ADMIN_KEY: 'k', RATE: kv(), WA_TOKEN_GUESTS: 't' };
    const d = _boardSendDeps(env);
    const used = [...new Set([...src.matchAll(/\bd\.([a-zA-Z]+)\(/g)].map(m => m[1]))];
    assert.ok(used.length >= 15, 'the scan finds the deps: ' + used.length);
    for (const n of used) assert.equal(typeof d[n], 'function', 'deps.' + n);
    assert.equal(typeof d.waba, 'string'); assert.ok(d.waba);
    const now = d.now(); assert.match(now.day, /^\d{4}-\d{2}-\d{2}$/); assert.match(now.hm, /^\d{2}:\d{2}$/);
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
    const post = (body, key = 'k') => worker.fetch(new Request('https://go.ishur.io/api/board-send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: key, ...body }) }), env, ctx);
    assert.equal((await post({ action: 'list' }, 'wrong')).status, 403);
    const r = await post({ action: 'list' });
    assert.equal(r.status, 200); const j = await r.json();
    assert.equal(j.ok, true); assert.deepEqual(j.jobs, []); assert.equal(j.off, false);
    /* a job for a far day, straight in the KV: the real step reads it and leaves it alone */
    await env.RATE.put('boardsend:t1test', JSON.stringify({ id: 't1test', token: TOK, name: 'x', kind: 'invite', rule: 'all', day: '2999-01-01', last: '2999-01-04', state: 'scheduled' }));
    await env.RATE.put('boardsend:index', JSON.stringify(['t1test']));
    const out = await runBoardSends(env, { ...d, pace: 25 });
    assert.deepEqual(out, { ok: true, jobs: [{ id: 't1test', waiting: 'day' }] });
    assert.equal((await (await post({ action: 'list' })).json()).jobs[0].state, 'scheduled');
    assert.ok(!asked.some(u => /graph\.facebook\.com/.test(u)), 'nothing asked Meta: ' + asked.join(' '));
  } finally { globalThis.fetch = realFetch; }
});
