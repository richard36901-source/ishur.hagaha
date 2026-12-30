/* 15/12/2026 Richard: SMS only for the guests WhatsApp could not reach, so they need no call; whoever answers through
   the SMS link drops out of the call round. Fake names and test phones only (9725000050xx). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { shabbatHold } from '../index.js';
import { smsParts, smsText, smsLink, mintGuestKey, resolveGuestKey, sendSms, smsGate, eventBlock, smsFallbackTick, runSmsFallback, SMS_ANSWER_LABEL } from '../sms-fallback.js';
import { decide } from '../staging-guard.js';
import { buildCallQueue } from '../dashboard.js';

const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
const TOK = 'aaaaaaaa-1111-2222-3333-444444444444';
const P = n => '9725000050' + String(n).padStart(2, '0');
const TUE_NOON = Date.parse('2026-12-15T10:00:00Z');   /* Tuesday 12:00 in Israel */
const evRow = (o = {}) => { const r = Array(48).fill(''); r[1] = o.tok || TOK; r[2] = 'לקוח בדיקה'; r[5] = 'חתונה'; r[6] = o.date || '2027-01-20'; r[7] = 'כן'; r[27] = o.cancel ? 'כן' : ''; r[34] = o.hosts || 'דנה ויוסי'; return r; };
const gRow = (n, o = {}) => { const r = Array(31).fill(''); r[2] = 'G-aaaaaaaa-' + n; r[3] = o.name || 'אורח ' + n; r[4] = '0' + P(n).slice(3); r[5] = '2'; r[15] = o.rsvp || ''; r[21] = o.call || ''; r[28] = o.tok || TOK; return r; };
const snap = (guests, ev = evRow()) => ({ events: { values: [ev] }, guests: { values: guests }, leads: { values: [] } });
const dead = (...ns) => Object.fromEntries(ns.map(n => [`wdead:${TOK}:1:${P(n)}`, '131026']));
const telnyx = () => { const calls = []; const f = async (url, init) => { calls.push({ url: String(url), init, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ data: { id: 'msg-' + calls.length } }), { status: 200 }); }; f.calls = calls; return f; };
const onEnv = (init = {}, extra = {}) => ({ SMS_FALLBACK: '1', TELNYX_KEY: 'k-test', TELNYX_SMS_PROFILE: 'prof-test', RATE: kv({ ['smsfb:' + TOK]: '1', ...init }), ...extra });
const deps = (o = {}) => ({ now: TUE_NOON, shabbatHold, allowTest: true, ...o });

/* ── 1. the text ── */
test('the text: hosts, date, "לאישור הגעה:" and the link; a typical event fits ONE 70-character part', () => {
  const link = smsLink('Ab3dE5gH');
  assert.equal(link, 'https://ishur.io/rsvp.html?g=Ab3dE5gH'); assert.equal(link.length, 37);
  const t = smsText({ hosts: 'דנה ויוסי', occasion: 'חתונה', date: '2027-01-20' }, link);
  assert.equal(t, 'דנה ויוסי 20.1 לאישור הגעה: https://ishur.io/rsvp.html?g=Ab3dE5gH');
  assert.equal(t.length, 65); assert.equal(smsParts(t), 1);
  /* names of up to 12 characters with a two-digit day and month still fit one part */
  const t12 = smsText({ hosts: 'אריאלה ודניאל'.slice(0, 12), occasion: 'חתונה', date: '2027-12-20' }, link);
  assert.ok(t12.length <= 70 && smsParts(t12) === 1, t12.length + ' ' + t12);
});
test('the text: long names cannot fit one part — the warm wording goes out in TWO parts (documented cost: 2 × $0.04)', () => {
  const t = smsText({ hosts: 'אלכסנדרה ובנימין', occasion: 'בר מצווה', date: '2027-10-12' }, smsLink('Ab3dE5gH'));
  assert.equal(t, 'הוזמנתם לבר מצווה של אלכסנדרה ובנימין ב-12.10. לאישור הגעה: https://ishur.io/rsvp.html?g=Ab3dE5gH');
  assert.equal(smsParts(t), 2); assert.ok(t.length <= 134);
});
test('the text: no hosts cell → no name at all (never the paying client); no error wording; part maths', () => {
  const t = smsText({ hosts: '', occasion: 'חתונה', date: '2027-01-20' }, smsLink('Ab3dE5gH'));
  assert.equal(t, 'החתונה 20.1 לאישור הגעה: https://ishur.io/rsvp.html?g=Ab3dE5gH');   /* the fuller wording is 73 characters: the one-part form wins */
  assert.equal(smsParts(t), 1);
  assert.ok(!/שגיאה|נכשל|תקלה/.test(t));
  assert.deepEqual([smsParts(''), smsParts('א'.repeat(70)), smsParts('א'.repeat(71)), smsParts('א'.repeat(134)), smsParts('א'.repeat(135)), smsParts('a'.repeat(160)), smsParts('a'.repeat(161))], [0, 1, 2, 2, 3, 1, 2]);
});

/* ── 2. the personal link ── */
test('the link key: random, says nothing about the phone or the event, resolves only while KV knows it', async () => {
  const env = { RATE: kv() };
  const k1 = await mintGuestKey(env, { token: TOK, guest_id: 'G-aaaaaaaa-1', phone: P(1) }), k2 = await mintGuestKey(env, { token: TOK, guest_id: 'G-aaaaaaaa-1', phone: P(1) });
  assert.match(k1, /^[A-Za-z0-9]{8}$/); assert.notEqual(k1, k2);
  assert.ok(!smsLink(k1).includes(P(1).slice(-7)) && !smsLink(k1).includes(TOK.slice(0, 8)));
  assert.deepEqual(await resolveGuestKey(env, k1), { token: TOK, guest_id: 'G-aaaaaaaa-1', phone: P(1) });
  for (const bad of ['', 'short', 'x'.repeat(40), '../../etc', TOK, k1.slice(0, 7) + '!']) assert.equal(await resolveGuestKey(env, bad), null, bad);
  assert.equal(await resolveGuestKey(env, 'Zz9Zz9Zz'), null);
});

/* ── 3. the sender ── */
test('sendSms: Telnyx with the alphanumeric sender and the profile; refuses what must not get an SMS', async () => {
  const env = { TELNYX_KEY: 'k-test', TELNYX_SMS_PROFILE: 'prof-test', RATE: kv() };
  const f = telnyx();
  const r = await sendSms(env, '050-000-5001', 'שלום', { fetch: f, allowTest: true });
  assert.deepEqual(r, { ok: true, id: 'msg-1', parts: 1 });
  assert.equal(f.calls[0].url, 'https://api.telnyx.com/v2/messages');
  assert.deepEqual(f.calls[0].body, { from: 'ishur', messaging_profile_id: 'prof-test', to: '+' + P(1), text: 'שלום' });
  assert.equal(f.calls[0].init.headers.Authorization, 'Bearer k-test');
  await sendSms({ ...env, TELNYX_SMS_SENDER: 'ishurio' }, P(1), 'x', { fetch: f, allowTest: true });
  assert.equal(f.calls[1].body.from, 'ishurio');
  const n = f.calls.length;
  assert.equal((await sendSms(env, P(1), 'x', { fetch: f })).error, 'test-phone');
  assert.equal((await sendSms(env, '97221234567', 'x', { fetch: f, allowTest: true })).error, 'not-il-mobile');   /* a landline */
  assert.equal((await sendSms(env, '15551234567', 'x', { fetch: f, allowTest: true })).error, 'not-il-mobile');   /* abroad */
  assert.equal((await sendSms(env, P(1), '', { fetch: f, allowTest: true })).error, 'no-text');
  assert.equal((await sendSms({ TELNYX_KEY: 'k' }, P(1), 'x', { fetch: f, allowTest: true })).error, 'not-configured');
  assert.equal(f.calls.length, n, 'a refusal never reaches the network');
  const bad = await sendSms(env, P(1), 'x', { allowTest: true, fetch: async () => new Response(JSON.stringify({ errors: [{ detail: 'Invalid destination' }] }), { status: 400 }) });
  assert.deepEqual(bad, { ok: false, error: 'Invalid destination' });
});
test('sendSms on staging: off the allow-list = refused before the network; on it = the egress guard blocks Telnyx, reported as blocked (never as sent)', async () => {
  const env = { STAGING: '1', STAGING_ALLOWLIST: P(1), TELNYX_KEY: 'k-test', TELNYX_SMS_PROFILE: 'prof-test', RATE: kv() };
  const f = telnyx();
  assert.deepEqual(await sendSms(env, P(2), 'x', { fetch: f, allowTest: true }), { ok: false, blocked: true, error: 'staging-not-allowlisted' });
  assert.equal(f.calls.length, 0);
  /* what the real guard answers for a write to api.telnyx.com */
  const d = decide(env, 'https://api.telnyx.com/v2/messages', 'POST', JSON.stringify({ to: '+' + P(1) }));
  assert.deepEqual([d.ok, d.why], [false, 'read-only-host']);
  const guarded = async () => new Response(JSON.stringify({ ok: false, error: 'staging-blocked', why: d.why }), { status: 403 });
  assert.deepEqual(await sendSms(env, P(1), 'x', { fetch: guarded, allowTest: true }), { ok: false, blocked: true, error: 'staging-blocked' });
});

/* ── 4. the trigger ── */
test('the tick: one SMS to each guest with a wdead mark and no answer; everyone else is skipped; a second run sends nothing', async () => {
  const env = onEnv({ ...dead(1, 2, 3, 4, 5, 6), [`wdead:${TOK}:1:${P(8)}`]: '131050', [`wdead:${TOK}:2:${P(7)}`]: '131026',   /* a reminder that failed is not our case */
    'rsvpfinal:G-aaaaaaaa-3': 'מגיע', [`smsfb:${TOK}:${P(4)}`]: '{"st":"sent"}', ['optout:' + P(5)]: '1' });
  const raw = snap([gRow(1), gRow(2, { rsvp: 'לא מגיע' }), gRow(3), gRow(4), gRow(5), gRow(7), gRow(8)]);   /* 6 is no longer on the list */
  const f = telnyx(), logs = [], cost = [];
  const seenBefore = [];
  const f2 = async (u, i) => { seenBefore.push(JSON.parse(env.RATE.m.get(`smsfb:${TOK}:${P(1)}`)).st); return f(u, i); };
  const d = deps({ raw, fetch: f2, phoneBlocked: async (e, p) => !!(await e.RATE.get('optout:' + p)), wrongNum: async () => false, logEvent: async (e, r) => { logs.push(r); }, addEvCost: async (e, t, c) => { cost.push(c); } });
  const r = await smsFallbackTick(env, TOK, d);
  assert.deepEqual([r.ok, r.dead, r.sent, r.failed], [true, 7, 1, 0]);
  assert.deepEqual(r.skipped, { answered: 2, 'already-sent': 1, optout: 1, 'not-on-list': 1, 'stopped-marketing': 1 });   /* 131050: asked WhatsApp to stop our marketing */
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].body.to, '+' + P(1));
  assert.deepEqual(seenBefore, ['sending'], 'the mark is in KV before the request leaves');
  const mark = JSON.parse(env.RATE.m.get(`smsfb:${TOK}:${P(1)}`));
  assert.deepEqual([mark.st, mark.id], ['sent', 'msg-1']);
  /* the text carries the link whose key resolves to THIS guest */
  const text = f.calls[0].body.text, key = text.split('?g=')[1];
  assert.equal(text, 'דנה ויוסי 20.1 לאישור הגעה: https://ishur.io/rsvp.html?g=' + key);
  assert.deepEqual(await resolveGuestKey(env, key), { token: TOK, guest_id: 'G-aaaaaaaa-1', phone: P(1) });
  assert.ok(!text.includes(TOK) && !text.includes('go.ishur.io'));
  assert.deepEqual(cost, [4]); assert.equal(logs[0].data.channel, 'sms');
  const again = await smsFallbackTick(env, TOK, d);
  assert.equal(again.sent, 0); assert.equal(f.calls.length, 1, 'never twice');
});
test('the tick: the per-run cap; a failed send keeps its mark (no second SMS); three failures in a row stop the run', async () => {
  const env = onEnv(dead(1, 2, 3, 4, 5));
  const raw = snap([1, 2, 3, 4, 5].map(n => gRow(n)));
  const f = telnyx();
  const r = await smsFallbackTick(env, TOK, deps({ raw, fetch: f, cap: 2 }));
  assert.deepEqual([r.sent, r.truncated, f.calls.length], [2, true, 2]);
  let n = 0; const down = async () => { n++; return new Response('{}', { status: 503 }); };
  const env2 = onEnv(dead(1, 2, 3, 4, 5));
  const r2 = await smsFallbackTick(env2, TOK, deps({ raw, fetch: down }));
  assert.deepEqual([r2.sent, r2.failed, r2.stopped, n], [0, 3, 'carrier', 3]);
  assert.equal(JSON.parse(env2.RATE.m.get(`smsfb:${TOK}:${P(1)}`)).st, 'failed');
  assert.equal(env2.RATE.m.has(`smsfb:${TOK}:${P(4)}`), false, 'the guests after the stop keep their one SMS');
});
test('the tick is OFF unless the env switch AND the event flag are on; never on staging; test phones never (outside unit tests)', async () => {
  const raw = snap([gRow(1)]);
  for (const [why, env] of [['off', onEnv(dead(1), { SMS_FALLBACK: undefined })], ['off', onEnv(dead(1), { SMS_FALLBACK: 'true' })],
    ['staging', onEnv(dead(1), { STAGING: '1', STAGING_ALLOWLIST: P(1) })], ['not-configured', onEnv(dead(1), { TELNYX_SMS_PROFILE: '' })]]) {
    const f = telnyx(); const r = await smsFallbackTick(env, TOK, deps({ raw, fetch: f }));
    assert.deepEqual([r.skipped_why, r.sent, f.calls.length], [why, 0, 0], why);
  }
  const noFlag = onEnv(dead(1)); noFlag.RATE.m.delete('smsfb:' + TOK);
  const f = telnyx();
  assert.equal((await smsFallbackTick(noFlag, TOK, deps({ raw, fetch: f }))).skipped_why, 'flag-off');
  const r = await smsFallbackTick(onEnv(dead(1)), TOK, deps({ raw, fetch: f, allowTest: false }));
  assert.deepEqual([r.sent, r.skipped['test-phone'], f.calls.length], [0, 1, 0]);
  assert.ok(!src.includes('allowTest'), 'index.js never passes allowTest');
});
test('the house rules: nothing 21:00–09:00, nothing Friday 14:00 → Sunday 06:00, nothing on a no-contact day or while paused', async () => {
  const raw = snap([gRow(1)]);
  const at = iso => Date.parse(iso);
  const closed = [['2026-12-15T19:30:00Z', 'quiet-hours'],   /* Tue 21:30 */ ['2026-12-15T05:30:00Z', 'quiet-hours'],   /* Tue 07:30 */
    ['2026-12-15T18:40:00Z', 'hours'],                        /* Tue 20:40: after the guest window */
    ['2026-12-18T12:30:00Z', 'shabbat'],                      /* Fri 14:30 */ ['2026-12-19T10:00:00Z', 'shabbat'],   /* Sat noon */
    ['2026-12-19T18:00:00Z', 'shabbat'],                      /* Motzei Shabbat 20:00 */ ['2026-12-20T03:30:00Z', 'shabbat'],   /* Sun 05:30 */
    ['2026-12-18T11:30:00Z', 'friday-window'],                /* Fri 13:30 */ ['2027-04-22T09:00:00Z', 'no-contact-day']];   /* Pesach */
  for (const [iso, why] of closed) {
    const f = telnyx(); const env = onEnv(dead(1));
    assert.equal(await smsGate(env, { now: at(iso), shabbatHold }), why, iso);
    const r = await smsFallbackTick(env, TOK, deps({ raw, fetch: f, now: at(iso) }));
    assert.deepEqual([r.skipped_why, f.calls.length], [why, 0], iso);
    assert.equal((await runSmsFallback(env, deps({ raw, fetch: f, now: at(iso) }))).skipped, why, iso);
  }
  for (const iso of ['2026-12-15T10:00:00Z', '2026-12-20T08:00:00Z' /* Sun 10:00 */, '2026-12-18T08:00:00Z' /* Fri 10:00 */]) assert.equal(await smsGate(onEnv(), { now: at(iso), shabbatHold }), '', iso);
  assert.equal(await smsGate(onEnv({ paused: '1' }), { now: TUE_NOON, shabbatHold }), 'paused');
  assert.equal(await smsGate(onEnv(), { now: TUE_NOON }), 'shabbat', 'no Shabbat check wired = closed');
});
test('the event guards: past, cancelled, held, client stop, hostess-only, the event day and the day before — nothing goes out', async () => {
  const cases = [[snap([gRow(1)], evRow({ date: '2026-12-01' })), {}, 'past'], [snap([gRow(1)], evRow({ cancel: true })), {}, 'cancelled'],
    [snap([gRow(1)], evRow({ date: '2026-12-15' })), {}, 'event-too-close'], [snap([gRow(1)], evRow({ date: '2026-12-16' })), {}, 'event-too-close'],
    [snap([gRow(1)]), { ['hold:' + TOK]: '1' }, 'hold'], [snap([gRow(1)]), { ['clientstop:' + TOK]: '1' }, 'client-stop'], [snap([gRow(1)]), { ['hostonly:' + TOK]: '1' }, 'host-only'],
    [snap([gRow(1)], evRow({ tok: 'bbbbbbbb-1111-2222-3333-444444444444' })), {}, 'event-not-found']];
  for (const [raw, marks, why] of cases) {
    const env = onEnv({ ...dead(1), ...marks }), f = telnyx();
    assert.equal(await eventBlock(env, raw, TOK, '2026-12-15'), why);
    const r = await smsFallbackTick(env, TOK, deps({ raw, fetch: f }));
    assert.deepEqual([r.skipped_why, r.sent, f.calls.length], [why, 0, 0], why);
  }
  assert.equal(await eventBlock(onEnv(), snap([]), TOK, '2026-12-15'), '');
});
test('a dry run lists who WOULD get it and the closed gates, sends nothing and writes nothing — also while the feature is off', async () => {
  const env = onEnv(dead(1, 2), { SMS_FALLBACK: undefined }); const before = env.RATE.m.size, f = telnyx();
  const r = await smsFallbackTick(env, TOK, deps({ raw: snap([gRow(1), gRow(2, { rsvp: 'מגיע' })]), fetch: f, dry: true, now: Date.parse('2026-12-19T10:00:00Z') }));
  assert.deepEqual(r.gates, ['off', 'shabbat']);
  assert.deepEqual(r.list.map(x => [x.name, x.code, x.would]), [['אורח 1', '131026', true]]);
  assert.deepEqual([r.sent, f.calls.length, env.RATE.m.size], [0, 0, before]);
});
test('the pacer side: env switch first, once an hour, only flagged future events, one shared cap', async () => {
  const T2 = 'cccccccc-1111-2222-3333-444444444444';
  const raw = { events: { values: [evRow(), evRow({ tok: T2 })] }, guests: { values: [gRow(1), gRow(2), gRow(3, { tok: T2 })] } };
  const off = onEnv(dead(1, 2), { SMS_FALLBACK: undefined }); const size = off.RATE.m.size;
  assert.deepEqual(await runSmsFallback(off, deps({ raw })), { ok: true, skipped: 'off' });
  assert.equal(off.RATE.m.size, size, 'off costs no write');
  const env = onEnv({ ...dead(1, 2), [`wdead:${T2}:1:${P(3)}`]: '131026' }), f = telnyx();   /* T2 has no flag */
  const r = await runSmsFallback(env, deps({ raw, fetch: f }));
  assert.deepEqual([r.events, r.sent], [1, 2]);
  assert.deepEqual(f.calls.map(c => c.body.to), ['+' + P(1), '+' + P(2)]);
  assert.equal((await runSmsFallback(env, deps({ raw, fetch: f }))).skipped, 'this-hour-done');
  assert.equal((await runSmsFallback(onEnv(dead(1), { STAGING: '1' }), deps({ raw, fetch: f }))).skipped, 'staging');
  /* wired in the pacer behind the switch, as a plain call */
  assert.ok(src.includes("if (env.SMS_FALLBACK === '1' && sendWin.open) { try { out.sms = await runSmsFallback(env,"));
});

/* ── 5. the answer through the link, and the dialer ── */
let realFetch, hookBodies, SNAP;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async (url, init) => {
  if (String(url) === 'https://hook.test/status') return new Response(JSON.stringify(SNAP));
  if (String(url) === 'https://hook.test/events') { try { hookBodies.push(JSON.parse(init.body)); } catch {} return new Response('{}'); }
  return new Response('{}'); }; });
after(() => { globalThis.fetch = realFetch; });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const wEnv = (init = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events', RATE: kv({ ['token:' + TOK]: JSON.stringify({ clientId: 'C1', name: 'לקוח בדיקה' }), ...init }) });
let ipN = 0;
const post = (e, path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.8.7.' + (++ipN) }, body: JSON.stringify(body) }), e, ctx);

test('the link opens for its guest: name and the PUBLIC event id — never the event token, never the phone', async () => {
  SNAP = snap([gRow(1, { name: 'רותם בדיקה' })]); hookBodies = [];
  const e = wEnv(); const key = await mintGuestKey(e, { token: TOK, guest_id: 'G-aaaaaaaa-1', phone: P(1) });
  const res = await post(e, '/api/rsvp-g', { g: key }); const j = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual([j.ok, j.name, j.invited, j.answer], [true, 'רותם בדיקה', 2, '']);
  assert.match(j.t, /^[0-9a-f-]{36}$/); assert.notEqual(j.t, TOK);
  assert.equal(await e.RATE.get('pubtok:' + j.t), TOK, 'the public id the guest pages already use');
  const text = JSON.stringify(j);
  assert.ok(!text.includes(TOK) && !text.includes(P(1)) && !text.includes(P(1).slice(3)), text);
  assert.equal((await (await post(e, '/api/rsvp-info', { token: j.t })).json()).hosts, 'דנה ויוסי', 'rsvp.html loads the event with it');
  assert.equal(hookBodies.length, 0, 'looking writes nothing');
  for (const g of ['Zz9Zz9Zz', '', TOK, key + 'x'.repeat(20)]) assert.equal((await post(e, '/api/rsvp-g', { g, answer: 'yes' })).status, 404);
  assert.equal(hookBodies.length, 0);
});
test('coming / not coming / maybe go through the SAME writer a WhatsApp answer uses, labelled SMS — and the dialer drops the guest', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-22T10:00:00Z') });   /* 30/12 clock pin: the fixture event is on 2027-01-20 and the link refuses an answer after the event; a week after the SMS (TUE_NOON), before the event */
  SNAP = snap([gRow(1, { call: 'נדרשת שיחה' })]); hookBodies = [];
  const e = wEnv(); const key = await mintGuestKey(e, { token: TOK, guest_id: 'G-aaaaaaaa-1', phone: P(1) });
  const yes = await (await post(e, '/api/rsvp-g', { g: key, answer: 'yes', party: 3 })).json();
  assert.deepEqual([yes.ok, yes.answer, yes.party], [true, 'yes', 3]);
  const w = hookBodies.filter(b => b.event_type === 'call_result');
  assert.equal(w.length, 1);
  assert.deepEqual([w[0].guest_id, w[0].rsvp, w[0].party, w[0].answer, w[0].call_status, w[0].tries], ['G-aaaaaaaa-1', 'מגיע', '3', SMS_ANSWER_LABEL, '', '__keep__']);
  assert.equal(SMS_ANSWER_LABEL, 'ענה בקישור SMS');
  /* the dialer's last look before every dial is this key (index.js runShirDispatch) */
  assert.equal(await e.RATE.get('rsvpfinal:G-aaaaaaaa-1'), 'מגיע');
  assert.equal(JSON.parse(await e.RATE.get(`smsans:${TOK}:${P(1)}`)).a, 'מגיע');
  const no = await post(e, '/api/rsvp-g', { g: key, answer: 'no' });
  assert.equal(no.status, 200);
  assert.deepEqual([hookBodies[1].rsvp, hookBodies[1].party], ['לא מגיע', '__keep__']);
  assert.equal(await e.RATE.get('rsvpfinal:G-aaaaaaaa-1'), 'לא מגיע');
  /* "maybe" is not a final answer: as on WhatsApp, the mark is lifted and the guest may still be called */
  await post(e, '/api/rsvp-g', { g: key, answer: 'maybe' });
  assert.deepEqual([hookBodies[2].rsvp, hookBodies[2].call_status], ['מתלבט', '__keep__']);
  assert.equal(await e.RATE.get('rsvpfinal:G-aaaaaaaa-1'), null);
  assert.equal((await post(e, '/api/rsvp-g', { g: key, answer: 'whatever' })).status, 400);
  /* the count is held to the invitation: 2 invited → at most 5 */
  await post(e, '/api/rsvp-g', { g: key, answer: 'yes', party: 19 });
  assert.equal(hookBodies[3].party, '5');
});
test('the dialer: the SMS answer is the same mark and the same sheet value every other answer leaves', () => {
  /* the route hands the answer to writeGuestReply; writeGuestReply marks the final answer; the dial loop reads the mark first */
  assert.ok(src.includes("writeAnswer: (e, guest, outcome, party) => writeGuestReply(e, guest, outcome, party) };\n}\nexport function shabbatHold"));
  const a = src.indexOf('async function writeGuestReply'); assert.ok(src.slice(a, a + 1100).includes('markFinalAnswer(env, guest.guest_id, outcome)'));
  const loop = src.slice(src.indexOf('for (const g of queue) {\n    if (dialed.length >= cap) break;'));
  const look = loop.indexOf("env.RATE.get('rsvpfinal:' + g.guest_id)"), dial = loop.indexOf("fetch('https://api.retellai.com/v2/create-phone-call'");
  assert.ok(look > 0 && look < dial);
  /* and once the sheet carries the answer, the queue itself shows it as final (runShirDispatch removes those rows) */
  const ev = evRow(); ev[31] = 'הכל כלול';
  const intl = (n, o) => { const r = gRow(n, o); r[4] = P(n); return r; };   /* the call queue takes the number as the sheet stores it for dialling */
  const q = buildCallQueue(snap([intl(1, { call: 'נדרשת שיחה', rsvp: 'מגיע' }), intl(2, { call: 'נדרשת שיחה' })], ev), 3, new Set([TOK])).queue;
  assert.equal(q.length, 2);
  assert.deepEqual(q.filter(g => g.rsvp !== 'מגיע' && g.rsvp !== 'לא מגיע').map(g => g.guest_id), ['G-aaaaaaaa-2']);
});
test('a past or cancelled event: the link answers softly and writes nothing', async () => {
  hookBodies = [];
  SNAP = snap([gRow(1)], evRow({ date: '2020-01-01' }));
  const e = wEnv(); const key = await mintGuestKey(e, { token: TOK, guest_id: 'G-aaaaaaaa-1', phone: P(1) });
  const r = await post(e, '/api/rsvp-g', { g: key, answer: 'yes' });
  assert.deepEqual([r.status, (await r.json()).error], [410, 'event-passed']);
  SNAP = snap([gRow(1)], evRow({ cancel: true }));
  assert.equal((await post(wEnv({ ['smsg:' + key]: await e.RATE.get('smsg:' + key) }), '/api/rsvp-g', { g: key, answer: 'yes' })).status, 404);
  assert.equal(hookBodies.length, 0);
});

/* ── 6. the team route and the flag ── */
test('/api/sms-fallback: admin key, dry by default, phones masked, counts for the event', async () => {
  SNAP = snap([gRow(1, { name: 'רותם בדיקה' })]); hookBodies = [];
  const e = wEnv({ ...dead(1), ['smsfb:' + TOK]: '1', [`smsans:${TOK}:${P(9)}`]: '{}' });
  assert.equal((await post(e, '/api/sms-fallback', { admin_key: 'wrong', token: TOK })).status, 403);
  const j = await (await post(e, '/api/sms-fallback', { admin_key: 'k', token: TOK })).json();
  assert.equal(j.dry, true); assert.ok(j.gates.includes('off'));
  assert.equal(j.dead, 1); assert.equal(j.sent, 0); assert.deepEqual([j.list.length, j.skipped['test-phone']], [0, 1]);   /* a test phone is never texted through the route */
  assert.ok(!JSON.stringify(j).includes(P(1)));
  assert.equal(j.stats.sms_answered, 1);
  /* a real run without the switch sends nothing either */
  const real = await (await post(e, '/api/sms-fallback', { admin_key: 'k', token: TOK, dry: false })).json();
  assert.deepEqual([real.dry, real.skipped_why, real.sent], [false, 'off', 0]);
  assert.equal(e.RATE.m.has(`smsfb:${TOK}:${P(1)}`), false);
});
test('the team route is a guest send for permissions and for the manual-sends switch; an SMS answer is its own method in the answers log', async () => {
  const { actGroupOf } = await import('../auth.js'); const { methodOf, METHODS } = await import('../answers-log.js');
  assert.equal(actGroupOf('/api/sms-fallback', { dry: false }), 'guest_send'); assert.equal(actGroupOf('/api/sms-fallback', {}), 'guest_send');
  assert.equal(actGroupOf('/api/sms-fallback', { dry: true }), '');
  const a = src.indexOf("url.pathname === '/api/sms-fallback'"); assert.ok(src.slice(a, a + 200).includes('manualBlastsOff(request, env, origin)'));
  const g = gRow(1, { rsvp: 'מגיע' }); g[22] = SMS_ANSWER_LABEL;
  assert.deepEqual([methodOf(g), METHODS.sms], ['sms', 'קישור ב-SMS']);
  assert.ok(!/^ענה($| - )/.test(SMS_ANSWER_LABEL), 'never read as an answer given on a phone call (dashboard.js byPhone)');
});
test('the event flag smsfb is a known flag and switches through /api/event-flag', async () => {
  assert.match(src, /const EVENT_FLAGS = \[[^\]]*'smsfb'/);
  const e = wEnv();
  assert.equal((await (await post(e, '/api/event-flag', { admin_key: 'k', token: TOK, flag: 'smsfb', on: true })).json()).on, true);
  assert.ok(await e.RATE.get('smsfb:' + TOK));
  assert.equal((await (await post(e, '/api/event-flag', { admin_key: 'k', token: TOK, flag: 'smsfb' })).json()).on, true);
  await post(e, '/api/event-flag', { admin_key: 'k', token: TOK, flag: 'smsfb', on: false });
  assert.equal(await e.RATE.get('smsfb:' + TOK), null);
});
test('rsvp.html reads g, asks the new route, and without g still posts to rsvp-self as before; the marketing page is untouched', () => {
  const page = readFileSync(new URL('../../rsvp.html', import.meta.url), 'utf8');
  assert.ok(page.includes("get('g')") && page.includes("CFG.endpoint('rsvp-g')") && page.includes("if (guest) { sendG('yes'); return; }"));
  assert.ok(page.includes("fetch(CFG.endpoint('rsvp-self'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token, name: name, phone: phone, party: party }) })"));
});
