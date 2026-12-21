/* 22/12/2026 Richard: "תדליק אסמס לכל האירועים אחרי שזה באמת מוכן ורק למי שווצאפ אליו נכשל שלוש פעמים... זה שלב לפני
   שהם עוברים לשיחה... אל תשכח לכלול עלויות להודעות האלה.. בכל המקומות הרלוונטים במערכת".
   Fake names and test phones only (9725000050xx). Nothing here reaches Telnyx: every request goes to a fake. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shabbatHold } from '../index.js';
import { smsWhy, smsReason, smsEventWhy, smsCallHold, smsPartCents, smsFallbackTick, runSmsFallback, smsDryAll, handleSmsFallback, sendSms, SMS_PART_CENTS, SMS_CALL_GAP_H, SMS_BALANCE_FLOOR } from '../sms-fallback.js';
import { expenseMix, smsSection } from '../bills.js';
import { applyToSeries } from '../vendorexp.js';

const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const money = readFileSync(new URL('../ops-money.js', import.meta.url), 'utf8');
const admin = readFileSync(new URL('../../next/admin.html', import.meta.url), 'utf8');
function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }) };
}
const TOK = 'aaaaaaaa-1111-2222-3333-444444444444', T2 = 'cccccccc-1111-2222-3333-444444444444';
const P = n => '9725000050' + String(n).padStart(2, '0');
const TUE_NOON = Date.parse('2026-12-15T10:00:00Z');   /* Tuesday 12:00 in Israel */
const evRow = (o = {}) => { const r = Array(48).fill(''); r[1] = o.tok || TOK; r[2] = 'לקוח בדיקה'; r[5] = 'חתונה'; r[6] = o.date || '2027-01-20'; r[7] = 'כן'; r[34] = 'דנה ויוסי'; return r; };
const gRow = (n, o = {}) => { const r = Array(31).fill(''); r[2] = 'G-' + (o.tok || TOK).slice(0, 8) + '-' + n; r[3] = 'אורח ' + n; r[4] = '0' + P(n).slice(3); r[5] = '2'; r[15] = o.rsvp || ''; r[28] = o.tok || TOK; return r; };
const snap = (guests, evs = [evRow()]) => ({ events: { values: evs }, guests: { values: guests } });
const dead = (code, ...ns) => Object.fromEntries(ns.map(n => [`wdead:${TOK}:1:${P(n)}`, code]));
const telnyx = (data = {}) => { const calls = []; const f = async (url, init) => { calls.push(JSON.parse(init.body)); return new Response(JSON.stringify({ data: { id: 'msg-' + calls.length, ...data } }), { status: 200 }); }; f.calls = calls; return f; };
/* the production shape: the switch, every event in, no per-event flag */
const allEnv = (init = {}, extra = {}) => ({ SMS_FALLBACK: '1', SMS_ALL_EVENTS: '1', TELNYX_KEY: 'k-test', TELNYX_SMS_PROFILE: 'prof-test', RATE: kv(init), ...extra });
const deps = (o = {}) => ({ now: TUE_NOON, shabbatHold, allowTest: true, ...o });

/* ── 1. who qualifies ── */
test('the rule: three counted failures or 131026 (not on WhatsApp) qualify; the cap of OUR number and "stopped marketing" never do', () => {
  /* the status webhook writes wdead in three cases only; the SMS rule reads the code it left */
  assert.ok(src.includes("const terminal = code === '131026' || (lifecycle && /^(131049|130472|131050)$/.test(code));"));
  assert.ok(src.includes('const n = terminal ? 3 : (parseInt(await env.RATE.get(fk) || \'0\', 10) || 0) + 1;'));
  assert.ok(src.includes('if (n >= 3) {\n                await env.RATE.put(`wdead:${m.token}:${m.wave}:${m.phone}`'));
  assert.ok(src.includes('if (capHit && capN > 3) {\n                await env.RATE.put(`wdead:${m.token}:${m.wave}:${m.phone}`, code'));
  for (const c of ['131026', '131049', '130472', '131053', '131000', '']) assert.equal(smsWhy(c), '', c);
  for (const c of ['131048', '130429', '131042']) assert.equal(smsWhy(c), 'whatsapp-cap', c);
  assert.equal(smsWhy('131050'), 'stopped-marketing');
  assert.equal(smsReason('131026'), 'לא בוואטסאפ (131026, סופי)');
  assert.equal(smsReason('131049'), 'וואטסאפ נכשל 3 פעמים');
});
test('the tick: a cap code, 131050 and a phone that once answered 131050 get no SMS; an answered guest gets none', async () => {
  const env = allEnv({ ...dead('131026', 1), ...dead('131049', 2), ...dead('131048', 3), ...dead('130429', 4), ...dead('131042', 5), ...dead('131050', 6), ...dead('131049', 7), ...dead('131026', 8),
    ['nomkt:' + P(7)]: '2026-12-10T10:00:00Z' });
  const raw = snap([1, 2, 3, 4, 5, 6, 7].map(n => gRow(n)).concat([gRow(8, { rsvp: 'מגיע' })])), f = telnyx();
  const r = await smsFallbackTick(env, TOK, deps({ raw, fetch: f }));
  assert.deepEqual(f.calls.map(c => c.to), ['+' + P(1), '+' + P(2)]);
  assert.deepEqual(r.skipped, { 'whatsapp-cap': 3, 'stopped-marketing': 2, answered: 1 });
  assert.deepEqual([r.sent, r.failed], [2, 0]);
  /* the webhook leaves the mark the moment Meta says 131050, whatever the wave */
  assert.ok(src.includes("if (code === '131050') await env.RATE.put('nomkt:' + m.phone,"));
});
test('the dry run counts everybody who qualifies, says why each one does, prices it, and writes nothing', async () => {
  const env = allEnv({ ...dead('131026', 1), ...dead('131049', 2, 3), ...dead('131048', 4) }, { SMS_FALLBACK: undefined, SMS_PART_CENTS: '23.1' });
  const before = env.RATE.m.size, f = telnyx();
  const r = await smsFallbackTick(env, TOK, deps({ raw: snap([1, 2, 3, 4].map(n => gRow(n))), fetch: f, dry: true, cap: 2 }));
  assert.deepEqual([r.eligible, r.list.length, r.truncated, r.est_cents], [3, 2, true, 69.3]);
  assert.deepEqual(r.list.map(x => [x.name, x.reason, x.parts, x.cents]), [['אורח 1', 'לא בוואטסאפ (131026, סופי)', 1, 23.1], ['אורח 2', 'וואטסאפ נכשל 3 פעמים', 1, 23.1]]);
  assert.equal(r.list[0].text, 'דנה ויוסי 20.1 לאישור הגעה: https://ishur.io/rsvp.html?g=XXXXXXXX');
  assert.deepEqual([f.calls.length, env.RATE.m.size, r.skipped['whatsapp-cap']], [0, before, 1]);
});

/* ── 2. every event, one switch per event to take it out ── */
test('every event is in without a tick while SMS_ALL_EVENTS is on; smsoff takes one event out and wins over the old flag', async () => {
  assert.equal(await smsEventWhy(allEnv(), TOK), '');
  assert.equal(await smsEventWhy(allEnv({ ['smsoff:' + TOK]: '1' }), TOK), 'event-off');
  assert.equal(await smsEventWhy(allEnv({ ['smsoff:' + TOK]: '1', ['smsfb:' + TOK]: '1' }), TOK), 'event-off');
  assert.equal(await smsEventWhy(allEnv({}, { SMS_ALL_EVENTS: undefined }), TOK), 'flag-off', 'without the all-events switch the per-event flag decides, as before');
  assert.equal(await smsEventWhy(allEnv({ ['smsfb:' + TOK]: '1' }, { SMS_ALL_EVENTS: undefined }), TOK), '');
  const off = allEnv({ ...dead('131026', 1), ['smsoff:' + TOK]: '1' }), f = telnyx();
  const r = await smsFallbackTick(off, TOK, deps({ raw: snap([gRow(1)]), fetch: f }));
  assert.deepEqual([r.skipped_why, r.sent, f.calls.length], ['event-off', 0, 0]);
  /* the global switch still closes everything */
  const noSwitch = allEnv(dead('131026', 1), { SMS_FALLBACK: undefined });
  assert.deepEqual(await runSmsFallback(noSwitch, deps({ raw: snap([gRow(1)]), fetch: f })), { ok: true, skipped: 'off' });
  assert.equal(f.calls.length, 0);
  assert.match(src, /const EVENT_FLAGS = \[[^\]]*'smsoff'/);
});
test('the pacer: every future event, the nearest first, one shared cap; an event that is switched off is skipped', async () => {
  const T3 = 'dddddddd-1111-2222-3333-444444444444';
  const raw = snap([gRow(1), gRow(2), gRow(3, { tok: T2 }), gRow(4, { tok: T3 })], [evRow({ date: '2027-03-01' }), evRow({ tok: T2, date: '2027-01-05' }), evRow({ tok: T3, date: '2027-01-02' })]);
  const env = allEnv({ ...dead('131026', 1, 2), [`wdead:${T2}:1:${P(3)}`]: '131049', [`wdead:${T3}:1:${P(4)}`]: '131026', ['smsoff:' + T3]: '1' });
  const f = telnyx();
  const r = await runSmsFallback(env, deps({ raw, fetch: f, cap: 2 }));
  assert.deepEqual(f.calls.map(c => c.to), ['+' + P(3), '+' + P(1)], 'T2 (5 January) before the March event; T3 is off; the cap is shared');
  assert.deepEqual([r.sent, r.failed, r.events], [2, 0, 2]);
});

/* ── 3. the calls' money ── */
test('the balance floor: under it nothing goes out; a run stops before it would cross it; an unknown balance does not close the gate', async () => {
  const raw = snap([1, 2, 3, 4].map(n => gRow(n)));
  const low = allEnv({ ...dead('131026', 1), 'bill:telnyx': JSON.stringify({ available: 9.99 }) }), f0 = telnyx();
  const r0 = await smsFallbackTick(low, TOK, deps({ raw, fetch: f0 }));
  assert.deepEqual([r0.skipped_why, f0.calls.length], ['balance-low', 0]);
  assert.equal(SMS_BALANCE_FLOOR, 10);
  /* $10.30 at 23.1 cents: two messages leave 9.838 under the floor, so the third does not go */
  const near = allEnv({ ...dead('131026', 1, 2, 3, 4), 'bill:telnyx': JSON.stringify({ available: 10.3 }) }, { SMS_PART_CENTS: '23.1' }), f1 = telnyx();
  const r1 = await smsFallbackTick(near, TOK, deps({ raw, fetch: f1 }));
  assert.deepEqual([r1.sent, r1.stopped, f1.calls.length], [2, 'balance-low', 2]);
  assert.equal(near.RATE.m.has(`smsfb:${TOK}:${P(3)}`), false, 'the guest the run stopped before keeps their one SMS');
  const pacer = await runSmsFallback(allEnv({ ...dead('131026', 1, 2, 3, 4), 'bill:telnyx': JSON.stringify({ available: 10.3 }) }, { SMS_PART_CENTS: '23.1' }), deps({ raw, fetch: telnyx() }));
  assert.deepEqual([pacer.sent, pacer.stopped], [2, 'balance-low']);
  const custom = allEnv({ ...dead('131026', 1), 'bill:telnyx': JSON.stringify({ available: 4 }) }, { SMS_BALANCE_FLOOR: '3' }), f2 = telnyx();
  assert.equal((await smsFallbackTick(custom, TOK, deps({ raw, fetch: f2 }))).sent, 1);
  const unknown = allEnv(dead('131026', 1)), f3 = telnyx();
  assert.equal((await smsFallbackTick(unknown, TOK, deps({ raw, fetch: f3 }))).sent, 1);
  const dry = await smsFallbackTick(low, TOK, deps({ raw, fetch: f0, dry: true }));
  assert.ok(dry.gates.includes('balance-low'));
});

/* ── 4. what it costs, and where the cost lands ── */
test('the price: the configured rate per part, or the price Telnyx itself returns; it lands on the mark, the event and the day', async () => {
  assert.equal(SMS_PART_CENTS, 4); assert.equal(smsPartCents({}), 4); assert.equal(smsPartCents({ SMS_PART_CENTS: '23.1' }), 23.1); assert.equal(smsPartCents({ SMS_PART_CENTS: 'x' }), 4);
  const raw = snap([gRow(1), gRow(2)]);
  const env = allEnv(dead('131026', 1, 2), { SMS_PART_CENTS: '23.1' }), f = telnyx(), cost = [];
  const r = await smsFallbackTick(env, TOK, deps({ raw, fetch: f, addEvCost: async (e, t, c) => { cost.push([t, c]); } }));
  assert.deepEqual(cost, [[TOK, 23.1], [TOK, 23.1]]);
  assert.equal(r.cents, 46.2);
  const mark = JSON.parse(env.RATE.m.get(`smsfb:${TOK}:${P(1)}`));
  assert.deepEqual([mark.st, mark.parts, mark.cents, mark.code], ['sent', 1, 23.1, '131026']);
  assert.equal(mark.text, f.calls[0].text, 'the record holds the exact text that went out');
  assert.equal(env.RATE.m.get('smscost:2026-12-15'), '46.2');
  /* Telnyx's own number wins when the answer carries it */
  const env2 = allEnv(dead('131026', 1), { SMS_PART_CENTS: '23.1' }), cost2 = [];
  await smsFallbackTick(env2, TOK, deps({ raw, fetch: telnyx({ parts: 2, cost: { amount: '0.4620', currency: 'USD' } }), addEvCost: async (e, t, c) => { cost2.push(c); } }));
  assert.deepEqual(cost2, [46.2]);
  assert.deepEqual((({ parts, cents }) => [parts, cents])(await sendSms(env2, P(2), 'בדיקה', { fetch: telnyx({ cost: { amount: '0.231', currency: 'USD' } }), allowTest: true })), [1, 23.1]);
  /* a failed send costs nothing */
  const env3 = allEnv(dead('131026', 1), { SMS_PART_CENTS: '23.1' }), cost3 = [];
  await smsFallbackTick(env3, TOK, deps({ raw, fetch: async () => new Response('{}', { status: 503 }), addEvCost: async (e, t, c) => { cost3.push(c); } }));
  assert.deepEqual([cost3, env3.RATE.m.has('smscost:2026-12-15'), JSON.parse(env3.RATE.m.get(`smsfb:${TOK}:${P(1)}`)).cents], [[], false, 0]);
});
test('the event cost: addEvCost turns the USD cents into agorot, and the nightly rebuild keeps the SMS from the marks', () => {
  /* 23.1 cents ≥ 1 → × USD_ILS agorot (the calls take the same path) */
  assert.ok(src.includes('const agorot = cents < 1 ? cents * 100 : cents * USD_ILS;'));
  const a = src.indexOf('async function rebuildEventCosts'), body = src.slice(a, a + 5200);
  assert.ok(body.includes("await kvPrefix(env, 'smsfb:')") && body.includes("j.st === 'sent' ? Number(j.cents) || 0 : 0") && body.includes('per[t8] = (per[t8] || 0) + cents / 100 * USD_ILS'));
  assert.ok(body.indexOf("kvPrefix(env, 'smsfb:')") < body.indexOf("env.RATE.put('evcost:' + t8"), 'the SMS are in the sum before the event cost is written');
  /* the pacer hands addEvCost to the SMS step */
  assert.ok(src.includes('return { isAdmin, shabbatHold, phoneBlocked, wrongNum, logEvent, addEvCost, overBudget, pubIdOf,'));
});
test('the money pages: the day\'s SMS joins the carrier usage before the top-ups replace it (never twice), and has its own number', () => {
  for (const fn of ['async function costLogData', 'async function handleOpsStats']) {
    const a = src.indexOf(fn), body = src.slice(a, a + 3800);
    const sms = body.indexOf('await smsCostSeries(env, day);'), top = body.indexOf('await vexpSeries(env, days, day);');
    assert.ok(sms > 0 && sms < top, fn);
  }
  assert.ok(src.includes("r.shir_cost_usd_cents += c; r.sms_cost_usd_cents = (r.sms_cost_usd_cents || 0) + c;"));
  /* a month with a recorded top-up: the top-up stands in for the usage, SMS included */
  const series = [{ date: '2026-12-10', shir_cost_usd_cents: 300 + 46.2, sms_cost_usd_cents: 46.2 }, { date: '2026-11-10', shir_cost_usd_cents: 100 + 23.1, sms_cost_usd_cents: 23.1 }];
  applyToSeries(series, { '2026-12': [{ vendor: 'telnyx', day: '2026-12-05', amount: 20, currency: 'USD', ref: 'r1' }] }, {});
  assert.equal(series.find(s => s.date === '2026-12-10').shir_cost_usd_cents, 0, 'the top-up month: usage is not added on top of the top-up');
  assert.equal(series.find(s => s.date === '2026-11-10').shir_cost_usd_cents, 123.1, 'a month without a top-up keeps calls + SMS usage');
  /* the finance month (ops-money.js) follows the same order */
  const u = money.indexOf('for (const [day, v] of Object.entries(smscost))'), t = money.indexOf('const t = callTopups(vx[m], share); if (t) M(m).calls =');
  assert.ok(u > 0 && u < t);
  assert.ok(money.includes('x.calls += ils; x.sms += ils;') && money.includes('sms_usage: r2(c.sms || 0)'));
  /* the page says what the number holds */
  assert.ok(admin.includes('* הוצאות = הודעות וואטסאפ + שיחות שיר + SMS לאורחים שהוואטסאפ לא הגיע אליהם'));
  assert.ok(admin.includes('<th>שיחות שיר+נועה + SMS + וואטסאפ</th>') && admin.includes('<th>שיחות + SMS ₪</th>') && admin.includes('שיחות שיר ונועה + SMS לאורחים'));
});
test('the vendor bills: the month\'s SMS is its own row (only in a month that has any) and is part of the month total', () => {
  const sec = smsSection({ smscost: { '2026-12-15': '46.2', '2026-12-16': '23.1', '2026-11-30': '500' }, month: '2026-12', asOf: 'x' });
  assert.deepEqual([sec.usd, sec.ils, sec.by_day.length], [0.69, 2.55, 2]);
  const base = { wa: { ils: 10 }, calls: { total: { retell_ils: 5, telnyx_ils: 1 } }, ads: { month_spend: 0 }, fixedItems: [], month: '2026-12' };
  const without = expenseMix(base), withSms = expenseMix({ ...base, sms: sec });
  assert.equal(without.rows.some(r => r.key === 'sms'), false);
  assert.deepEqual(withSms.rows.find(r => r.key === 'sms'), { key: 'sms', he: 'SMS לאורחים (Telnyx)', ils: 2.55, estimated: false });
  assert.equal(Math.round((withSms.ils - without.ils) * 100) / 100, 2.55);
  assert.equal(expenseMix({ ...base, sms: smsSection({ smscost: {}, month: '2026-12', asOf: 'x' }) }).rows.some(r => r.key === 'sms'), false);
});

/* ── 5. the SMS comes before the call ── */
test('the dialer waits after an SMS: only a mark that says "sent", only inside the gap, only while the switch is on', async () => {
  const at = h => new Date(TUE_NOON - h * 3600e3).toISOString();
  const env = allEnv({ [`smsfb:${TOK}:${P(1)}`]: JSON.stringify({ st: 'sent', at: at(1) }), [`smsfb:${TOK}:${P(2)}`]: JSON.stringify({ st: 'sent', at: at(4.1) }),
    [`smsfb:${TOK}:${P(3)}`]: JSON.stringify({ st: 'failed', at: at(1) }), [`smsfb:${TOK}:${P(4)}`]: JSON.stringify({ st: 'sending', at: at(1) }), [`smsfb:${TOK}:${P(5)}`]: 'not json' });
  assert.equal(SMS_CALL_GAP_H, 4);
  assert.equal(await smsCallHold(env, TOK, P(1), TUE_NOON), true, 'an SMS an hour ago: the guest has time to answer first');
  assert.equal(await smsCallHold(env, TOK, '0' + P(1).slice(3), TUE_NOON), true, 'the number as the sheet writes it');
  assert.equal(await smsCallHold(env, TOK, P(2), TUE_NOON), false, 'past the gap: the call goes');
  for (const n of [3, 4, 5, 6]) assert.equal(await smsCallHold(env, TOK, P(n), TUE_NOON), false, 'a guest the SMS did not reach is never held: ' + n);
  assert.equal(await smsCallHold({ ...env, SMS_FALLBACK: undefined }, TOK, P(1), TUE_NOON), false, 'the switch off: the dialer is as it was');
  assert.equal(await smsCallHold({ ...env, SMS_CALL_GAP_H: '0' }, TOK, P(1), TUE_NOON), false);
  assert.equal(await smsCallHold({ ...env, SMS_CALL_GAP_H: '0.5' }, TOK, P(1), TUE_NOON), false);
  assert.equal(await smsCallHold({ ...env, SMS_CALL_GAP_H: '2' }, TOK, P(1), TUE_NOON), true);
});
test('the dial loop asks the SMS hold and the final-answer mark before the phone rings; a call asked for by name goes through', () => {
  const loop = src.slice(src.indexOf('for (const g of queue) {\n    if (dialed.length >= cap) break;'));
  const hold = loop.indexOf('if (await smsCallHold(env, g.token, g.phone) && !(await env.RATE.get(\'callforce:\' + g.guest_id).catch(() => null))) { blocked++; smsHeld++; continue; }');
  const final = loop.indexOf("env.RATE.get('rsvpfinal:' + g.guest_id)"), dial = loop.indexOf("fetch('https://api.retellai.com/v2/create-phone-call'");
  assert.ok(hold > 0 && hold < dial && final > 0 && final < dial);
  /* the SMS itself never goes to a guest on the event day or the day before: the calls are not pushed past the event */
  assert.ok(readFileSync(new URL('../sms-fallback.js', import.meta.url), 'utf8').includes("if (!retryDayAllowed(date, today)) return 'event-too-close';"));
});

/* ── 6. the dry run of every event ── */
test('the dry run of every future event: per event who qualifies and the price, phones masked, nothing sent, nothing written — also while the switch is off', async () => {
  const PAST = 'eeeeeeee-1111-2222-3333-444444444444';
  const raw = snap([gRow(1), gRow(2, { rsvp: 'לא מגיע' }), gRow(3, { tok: T2 }), gRow(4, { tok: PAST })], [evRow({ date: '2027-03-01' }), evRow({ tok: T2, date: '2027-01-05' }), evRow({ tok: PAST, date: '2026-12-01' })]);
  const env = allEnv({ ...dead('131026', 1, 2), [`wdead:${T2}:1:${P(3)}`]: '131048', [`wdead:${PAST}:1:${P(4)}`]: '131026', 'bill:telnyx': JSON.stringify({ available: 24.2 }) }, { SMS_FALLBACK: undefined, SMS_PART_CENTS: '23.1' });
  /* the route never lets a test phone through, so the phones here are ordinary-looking fakes of the same shape */
  const real = n => '9725412300' + String(n).padStart(2, '0');
  for (const [k, v] of [...env.RATE.m]) { const m = /^(wdead:.*:)9725000050(\d\d)$/.exec(k); if (m) { env.RATE.m.delete(k); env.RATE.m.set(m[1] + real(Number(m[2])), v); } }
  for (const g of raw.guests.values) g[4] = '0' + real(Number(String(g[2]).split('-')[2])).slice(3);
  const before = env.RATE.m.size, f = telnyx();
  const r = await smsDryAll(env, deps({ raw, fetch: f, allowTest: false }));
  assert.deepEqual([r.ok, r.dry, r.future_events, r.eligible, r.est_cents, r.balance_usd, r.floor_usd, r.part_cents], [true, true, 2, 1, 23.1, 24.2, 10, 23.1]);
  assert.deepEqual(r.events.map(e => [e.tok8, e.date, e.dead, e.eligible]), [['cccccccc', '2027-01-05', 1, 0], ['aaaaaaaa', '2027-03-01', 2, 1]], 'the past event is not there; the nearest is first');
  assert.deepEqual(r.events[0].skipped, { 'whatsapp-cap': 1 });
  assert.deepEqual(r.events[1].skipped, { answered: 1 });
  assert.deepEqual(r.events[1].list, [{ name: 'אורח 1', phone: '…0001', code: '131026', reason: 'לא בוואטסאפ (131026, סופי)', parts: 1, cents: 23.1 }]);
  assert.ok(r.events[1].gates.includes('off'));
  assert.ok(!JSON.stringify(r).includes(real(1)));
  assert.deepEqual([f.calls.length, env.RATE.m.size], [0, before]);
  /* the route: admin only, {all:true} is always dry */
  const req = body => new Request('https://go.ishur.io/api/sms-fallback', { method: 'POST', body: JSON.stringify(body) });
  const d = { ...deps({ raw, fetch: f, allowTest: false }), isAdmin: (e, k) => k === 'k' };
  assert.equal((await handleSmsFallback(req({ admin_key: 'x', all: true }), env, '', d)).status, 403);
  assert.equal((await handleSmsFallback(req({ admin_key: 'k', all: true, dry: false }), env, '', d)).status, 400);
  const j = await (await handleSmsFallback(req({ admin_key: 'k', all: true, dry: true }), env, '', d)).json();
  assert.deepEqual([j.dry, j.eligible, j.events.length], [true, 1, 2]);
  assert.deepEqual([f.calls.length, env.RATE.m.size], [0, before]);
});

/* ── 22/12 Richard: "שיצא רק חלק אחד תמיד" ── */
test('SMS_ONE_PART: every wording is one part, the link stays whole; without the switch the wording is as it was', async () => {
  const { smsText, smsParts, smsLink, smsOnePart } = await import('../sms-fallback.js');
  const link = smsLink('Ab3dE5gH'), on = smsOnePart({ SMS_ONE_PART: '1' });
  assert.deepEqual([smsOnePart({}).onePart, smsOnePart(null).onePart, on.onePart], [false, false, true]);
  const cases = [
    [{ hosts: 'דנה ויוסי', occasion: 'חתונה', date: '2027-01-20' }, 'דנה ויוסי 20.1 לאישור הגעה: ' + link],
    [{ hosts: 'אלכסנדרה ובנימין', occasion: 'בר מצווה', date: '2027-10-12' }, 'אלכסנדרה ובנימין 12.10 לאישור: ' + link],
    [{ hosts: 'אבי ורות לוי', occasion: 'חתונה', date: '2027-01-06' }, 'אבי ורות לוי 6.1 לאישור הגעה: ' + link],
    [{ hosts: 'משפחת דוגמה לדוגמה ארוכה', occasion: 'חתונה', date: '2027-12-20' }, 'משפחת דוגמה לדוגמה ארוכה 20.12 ' + link],
    [{ hosts: 'שם ארוך מאוד מאוד של משפחה לדוגמה בלבד', occasion: 'חתונה', date: '2027-12-20' }, null],
    [{ hosts: '', occasion: 'חתונה', date: '2027-01-20' }, 'החתונה 20.1 לאישור הגעה: ' + link],
  ];
  for (const [ev, want] of cases) {
    const t = smsText(ev, link, on);
    assert.equal(smsParts(t), 1, t.length + ' ' + t); assert.ok(t.endsWith(link), t);
    if (want) assert.equal(t, want);
  }
  assert.equal(smsText(cases[4][0], link, on), 'שם ארוך מאוד מאוד של משפחה ' + link);
  assert.equal(smsParts(smsText(cases[1][0], link)), 2, 'the default is unchanged');
});

/* ── 22/12 the cheaper vendor: TextMe has its own package, the Telnyx floor does not hold it ── */
test('SMS_PROVIDER=textme: the run goes through TextMe even when the Telnyx balance is under the floor, priced by SMS_PART_CENTS', async () => {
  const raw = snap([1, 2].map(n => gRow(n)));
  const calls = [], f = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ status: 0, message: 'SMS will be sent', shipment_id: 'S' + calls.length }) }; };
  const env = allEnv({ ...dead('131026', 1, 2), 'bill:telnyx': JSON.stringify({ available: 1 }) }, { SMS_PROVIDER: 'textme', TEXTME_TOKEN: 'tok-test', TEXTME_USER: 'user-test', SMS_PART_CENTS: '1.6', SMS_ONE_PART: '1' });
  const r = await smsFallbackTick(env, TOK, deps({ raw, fetch: f }));
  assert.deepEqual([r.sent, r.failed, calls.length, r.cents], [2, 0, 2, 3.2]);
  assert.ok(calls.every(c => c.url === 'https://my.textme.co.il/api' && /^05\d{8}$/.test(c.body.sms.destinations.phone)));
  /* textme chosen but no token: closed, and never a Telnyx send in its place */
  const env2 = allEnv({ ...dead('131026', 1) }, { SMS_PROVIDER: 'textme' }), calls2 = [];
  const r2 = await smsFallbackTick(env2, TOK, deps({ raw, fetch: async (u) => { calls2.push(u); return { ok: true, status: 200, json: async () => ({}) }; } }));
  assert.deepEqual([r2.skipped_why, calls2.length], ['not-configured', 0]);
});
