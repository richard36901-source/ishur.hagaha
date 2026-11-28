// node --test worker/test/tried-reach-slots.test.mjs — "ניסינו להשיג" with callback windows (28/11, tried-reach.js):
// the Shabbat rule, which day a window lands on, a tap (stored + monday + Slack + the answer), the passed window,
// Friday / Shabbat, typed words, one tap per message id, the reminder, the Meta payloads, the template that is
// submitted, the page contract (POST states + the callback on the lead) and the monday webhook registrar.
// Meta, monday and Slack are fakes; the clock is fixed; nothing leaves the machine.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { shabbatHold } from '../index.js';
import { shabbatQuiet, reachOpen, nextReachAt, resolveCallback, slotFromMessage, slotAllowed, SLOTS, bodyFor, replyFor, slackFor, PROPOSED_SLOTS, TEMPLATE_SLOTS,
  triedReach, drainTriedReach, handleReachReply, remindCallbacks, callbackView, callbackOfLead, mondayCallbackColumns, reachWebhook, reachHookUrl, COOLDOWN_MS } from '../tried-reach.js';
import { templatePayload } from '../tmpl-create.js';
import { makeStore } from '../store.js';
import { listNotifications } from '../notify.js';
import { MCOL, BOARD } from '../leads-sync.js';

/* Israel is UTC+2 in late November. 2026-11-25 Wed, 26 Thu, 27 Fri, 28 Sat, 29 Sun, 30 Mon. */
const IL = (day, hm) => Date.parse(`2026-11-${day}T${hm}:00+02:00`);
function kv(init = {}) {
  const m = new Map(Object.entries(init)), md = new Map();   /* keeps key metadata, as KV does (the in-app notification ring lives there) */
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) md.set(k, o.metadata); }, delete: async k => { m.delete(k); md.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: md.get(name) })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
function deps(o = {}) {
  const sent = [], slack = [], found = [];
  return { sent, slack, found,
    sendClient: async (env, phone, name, params, ctx) => { sent.push({ kind: 'template', phone, name, params, ctx }); return { ok: true, id: 'wamid.T' }; },
    sendText: async (env, phone, text, ch, ctx) => { sent.push({ kind: 'text', phone, text, ch }); return { ok: true, id: 'wamid.X' }; },
    sendReplyButtons: async (env, phone, text, buttons, ch) => { sent.push({ kind: 'buttons', phone, text, buttons, ch }); return { ok: true, id: 'wamid.B' }; },
    sendingPaused: async () => !!o.paused,
    slackSend: async (env, text, opts) => { slack.push({ text, opts, keyed: true }); },
    slackPost: async (env, text, opts) => { slack.push({ text, opts }); },
    mondayFindLead: async (env, phone) => { found.push(phone); return o.item ? { found: true, id: o.item } : { found: false }; } };
}
function fakeStore(rows = {}) {
  const acts = [], leads = new Map(Object.entries(rows));
  return { acts, leads, appendActivity: async a => { acts.push(a); return a; }, get: async (t, id) => leads.get(id) || null,
    upsert: async (t, row) => { leads.set(row.id, { ...(leads.get(row.id) || {}), ...row }); return leads.get(row.id); } };
}
function fakeGql() { const calls = []; const f = async (env, query, variables) => { calls.push({ query, variables }); return { change_multiple_column_values: { id: variables.i }, create_webhook: { id: '777' }, delete_webhook: { id: '777' } }; }; f.calls = calls; return f; }
const P = '972521234567', L = { phone: '0521234567', name: 'דנה לוי', item_id: '101' };
const tapTemplate = (id, slot, title) => ({ id, type: 'button', button: { payload: slot, text: title || SLOTS.find(s => s.id === slot).title } });
const tapSession = (id, slot) => ({ id, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: slot, title: SLOTS.find(s => s.id === slot).title } } });
const text = (id, body) => ({ id, type: 'text', text: { body } });

/* ── the Shabbat rule and the hours ───────────────────────────────────────── */
test('the Shabbat rule is index.js shabbatHold, hour for hour, over two weeks', () => {
  for (let t = IL(22, '00:00'); t < IL(22, '00:00') + 14 * 86400e3; t += 1800e3) assert.equal(shabbatQuiet(t), shabbatHold(t), new Date(t).toISOString());
});
test('nothing starts Friday 14:00 → Sunday: Friday 13:59 is open, 14:00 is not, and the wait ends Sunday 10:00', () => {
  assert.equal(reachOpen(IL(27, '13:59')), true);
  assert.equal(reachOpen(IL(27, '14:00')), false);
  assert.equal(reachOpen(IL(27, '17:00')), false);
  assert.equal(reachOpen(IL(28, '12:00')), false);
  assert.equal(reachOpen(IL(29, '09:59')), false);
  assert.equal(reachOpen(IL(29, '10:00')), true);
  assert.equal(nextReachAt(IL(27, '15:00')), IL(29, '10:00'));
  assert.equal(nextReachAt(IL(28, '21:00')), IL(29, '10:00'));
});
test('a press on Friday afternoon / Shabbat is queued to Sunday 10:00 with reason shabbat; a late-night press with reason hours; nothing is sent', async () => {
  for (const [day, hm] of [[27, '15:00'], [27, '20:30'], [28, '11:00']]) {
    const env = { RATE: kv() }, d = deps();
    const r = await triedReach(env, d, { lead: L }, { now: IL(day, hm), store: fakeStore() });
    assert.deepEqual([r.body.ok, r.body.state, r.body.reason, r.body.due], [true, 'queued', 'shabbat', new Date(IL(29, '10:00')).toISOString()], `${day} ${hm}`);
    assert.equal(d.sent.length, 0);
    assert.equal((await drainTriedReach(env, d, { now: IL(28, '12:00') })).sent, 0, 'the cron does not send on Shabbat');
    assert.equal(d.sent.length, 0);
    assert.equal((await drainTriedReach(env, d, { now: IL(29, '10:00') })).sent, 1);
    assert.equal(d.sent[0].name, TEMPLATE_SLOTS);
  }
  const r = await triedReach({ RATE: kv() }, deps(), { lead: L }, { now: IL(25, '22:00') });
  assert.deepEqual([r.body.state, r.body.reason, r.body.due], ['queued', 'hours', new Date(IL(26, '10:00')).toISOString()]);
});

/* ── which day a window lands on ──────────────────────────────────────────── */
const day = (slot, now) => { const c = resolveCallback(slot, now); return [c.date, c.from, c.to, c.day, c.day_he]; };
test('a window that has not passed → today; one that has → the next calling day', () => {
  assert.deepEqual(day('tr:2', IL(25, '12:00')), ['2026-11-25', '13:00', '17:00', 'today', 'היום']);
  assert.deepEqual(day('tr:1', IL(25, '12:00')), ['2026-11-25', '10:00', '13:00', 'today', 'היום'], 'inside the window, an hour left');
  assert.deepEqual(day('tr:1', IL(25, '12:50')), ['2026-11-26', '10:00', '13:00', 'tomorrow', 'מחר'], 'ten minutes left is a passed window');
  assert.deepEqual(day('tr:1', IL(25, '13:00')), ['2026-11-26', '10:00', '13:00', 'tomorrow', 'מחר']);
  assert.deepEqual(day('tr:3', IL(25, '21:30')), ['2026-11-26', '17:00', '20:00', 'tomorrow', 'מחר']);
  assert.deepEqual(day('tr:3', IL(25, '08:00')), ['2026-11-25', '17:00', '20:00', 'today', 'היום']);
  const c = resolveCallback('tr:2', IL(25, '12:00'));
  assert.deepEqual([c.start, c.end, c.label], [IL(25, '13:00'), IL(25, '17:00'), 'היום 13:00–17:00']);
  assert.equal(resolveCallback('tr:9', IL(25, '12:00')), null);
});
test('Friday takes only the first window, Shabbat none', () => {
  assert.equal(slotAllowed(5, SLOTS[0]), true); assert.equal(slotAllowed(5, SLOTS[1]), false); assert.equal(slotAllowed(5, SLOTS[2]), false);
  for (const s of SLOTS) assert.equal(slotAllowed(6, s), false);
  /* Thursday evening */
  assert.deepEqual(day('tr:1', IL(26, '19:50')), ['2026-11-27', '10:00', '13:00', 'tomorrow', 'מחר'], 'Friday morning is a calling time');
  assert.deepEqual(day('tr:2', IL(26, '19:50')), ['2026-11-29', '13:00', '17:00', 'later', 'ביום ראשון'], 'not Friday afternoon, not Shabbat');
  assert.deepEqual(day('tr:3', IL(26, '19:50')), ['2026-11-29', '17:00', '20:00', 'later', 'ביום ראשון']);
  /* Friday */
  assert.deepEqual(day('tr:1', IL(27, '11:00')), ['2026-11-27', '10:00', '13:00', 'today', 'היום']);
  assert.deepEqual(day('tr:3', IL(27, '11:00')), ['2026-11-29', '17:00', '20:00', 'later', 'ביום ראשון']);
  assert.deepEqual(day('tr:1', IL(27, '15:00')), ['2026-11-29', '10:00', '13:00', 'later', 'ביום ראשון']);
  /* Shabbat: the lead answers when they like; the call is on Sunday */
  assert.deepEqual(day('tr:1', IL(28, '12:00')), ['2026-11-29', '10:00', '13:00', 'tomorrow', 'מחר']);
  assert.deepEqual(day('tr:2', IL(28, '23:30')), ['2026-11-29', '13:00', '17:00', 'tomorrow', 'מחר']);
  /* no window ever lands on a Saturday or a Friday afternoon */
  for (let t = IL(22, '00:00'); t < IL(22, '00:00') + 14 * 86400e3; t += 3600e3) for (const s of SLOTS) {
    const c = resolveCallback(s.id, t), dow = new Date(c.date + 'T12:00:00Z').getUTCDay();
    assert.notEqual(dow, 6); if (dow === 5) assert.equal(s.id, 'tr:1');
    assert.equal(shabbatQuiet(c.start), false); assert.ok(c.end - t >= 15 * 60e3);
  }
});
test('the words: the question, the answer, the Slack line', () => {
  assert.equal(bodyFor('דנה'), 'היי דנה, ניסינו להשיג אותך בנוגע לאישורי ההגעה לאירוע 🙂 אל דאגה, נחייג שוב בהמשך. מתי נוח שנחזור אליך?');
  assert.equal(replyFor(resolveCallback('tr:2', IL(25, '12:00'))), 'מעולה, נחזור אליך היום בין 13:00 ל-17:00 🙏');
  assert.equal(replyFor(resolveCallback('tr:1', IL(25, '18:00'))), 'מעולה, נחזור אליך מחר בין 10:00 ל-13:00 🙏');
  assert.equal(replyFor(resolveCallback('tr:3', IL(26, '19:50'))), 'מעולה, נחזור אליך ביום ראשון בין 17:00 ל-20:00 🙏');
  assert.equal(slackFor('דנה לוי', resolveCallback('tr:2', IL(25, '12:00'))), '📞 דנה לוי ביקש/ה שנחזור בין 13:00 ל-17:00 (היום)');
  assert.equal(slackFor('דנה לוי', resolveCallback('tr:1', IL(25, '18:00'))), '📞 דנה לוי ביקש/ה שנחזור בין 10:00 ל-13:00 (מחר)');
  assert.equal(slackFor('', resolveCallback('tr:3', IL(26, '19:50'))), '📞 ליד ביקש/ה שנחזור בין 17:00 ל-20:00 (יום ראשון 29.11)');
  assert.deepEqual(SLOTS.map(s => s.title), ['10:00–13:00', '13:00–17:00', '17:00–20:00']);
  for (const s of SLOTS) assert.ok([...s.title].length <= 20, 'a session button title is at most 20 characters');
});
test('which window a message picks: our id, a template payload, or a button with our title; anything else is not a tap', () => {
  assert.equal(slotFromMessage(tapSession('a', 'tr:1')), 'tr:1');
  assert.equal(slotFromMessage(tapTemplate('a', 'tr:3')), 'tr:3');
  assert.equal(slotFromMessage({ type: 'button', button: { text: '13:00-17:00', payload: '13:00-17:00' } }), 'tr:2', 'a template without payloads sends the title back');
  assert.equal(slotFromMessage({ type: 'button', button: { text: 'מגיע', payload: 'מגיע' } }), '');
  assert.equal(slotFromMessage(text('a', '13:00–17:00')), '', 'typed words are never a tap');
  assert.equal(slotFromMessage(text('a', 'אחרי 6')), '');
});

/* ── a tap ────────────────────────────────────────────────────────────────── */
test('a tap on a window: stored on the lead, monday gets "שיחה חוזרת" + the time, Slack + in-app, the answer goes back; the same message id is one tap', async () => {
  const env = { RATE: kv(), MONDAY_API_TOKEN: 'tok' }, d = deps(), st = fakeStore({ ['L' + P]: { id: 'L' + P, phone: P, name: 'דנה לוי', status: 'new' } }), gql = fakeGql();
  assert.equal((await triedReach(env, d, { lead: L, who: 'שלו' }, { now: IL(25, '12:00'), store: st })).body.state, 'sent');
  /* the template went out with the three payloads */
  assert.deepEqual(d.sent[0].ctx.components, [0, 1, 2].map(i => ({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: 'tr:' + (i + 1) }] })));
  const r = await handleReachReply(env, d, { from: P, msg: tapTemplate('wamid.IN1', 'tr:2') }, { now: IL(25, '12:30'), store: st, gql });
  assert.deepEqual([r.handled, r.kind, r.replied, r.monday.ok, r.callback.date, r.callback.from, r.callback.to, r.callback.day], [true, 'slot', true, true, '2026-11-25', '13:00', '17:00', 'today']);
  /* our store: the callback + the follow-up */
  const row = st.leads.get('L' + P);
  assert.deepEqual([row.callback_date, row.callback_from, row.callback_to, row.callback_slot, row.callback_status, row.next_action_at], ['2026-11-25', '13:00', '17:00', 'tr:2', 'שיחה חוזרת', new Date(IL(25, '13:00')).toISOString()]);
  assert.match(row.next_action_text, /שיחה חוזרת 13:00–17:00/);
  assert.ok(st.acts.some(a => a.kind === 'reach' && a.dir === 'in' && a.meta.state === 'callback' && /ביקש\/ה שנחזור היום 13:00–17:00/.test(a.text)), 'activity on the lead');
  const kvcb = JSON.parse(env.RATE.m.get('reachcb:' + P));
  assert.deepEqual([kvcb.date, kvcb.from, kvcb.to, kvcb.item_id, kvcb.reminded], ['2026-11-25', '13:00', '17:00', '101', false]);
  /* monday: the item the press came from (no board scan), status + date with the time in UTC */
  assert.equal(gql.calls.length, 1); assert.equal(d.found.length, 0);
  assert.match(gql.calls[0].query, /change_multiple_column_values/);
  assert.deepEqual([gql.calls[0].variables.b, gql.calls[0].variables.i], [BOARD, '101']);
  assert.deepEqual(JSON.parse(gql.calls[0].variables.v), { [MCOL.status]: { label: 'שיחה חוזרת' }, [MCOL.next]: { date: '2026-11-25', time: '11:00:00' } });
  /* the team */
  assert.equal(d.slack.length, 1);
  assert.equal(d.slack[0].text.split('\n')[0], '📞 דנה לוי ביקש/ה שנחזור בין 13:00 ל-17:00 (היום)');
  assert.equal(d.slack[0].keyed, undefined, 'a plain one-off line, not a keyed alert that can be merged away'); assert.equal(d.slack[0].opts.oneoff, true);
  assert.ok([...env.RATE.m.keys()].some(k => k.startsWith('ntf:r:')), 'an in-app notification');
  const ntf = (await listNotifications(env, { now: IL(25, '12:31') })).items || [];
  assert.deepEqual(ntf.filter(n => n.rule === 'lead_callback').map(n => [n.title_he, n.channels.includes('slack')]), [['דנה לוי ביקש/ה שנחזור היום 13:00–17:00', false]], 'in-app only: Slack already has the 📞 line');
  /* the lead */
  const replies = d.sent.filter(s => s.kind === 'text');
  assert.deepEqual(replies.map(s => [s.phone, s.ch, s.text]), [[P, 'client', 'מעולה, נחזור אליך היום בין 13:00 ל-17:00 🙏']]);
  /* Meta delivers the same message again */
  const again = await handleReachReply(env, d, { from: P, msg: tapTemplate('wamid.IN1', 'tr:2') }, { now: IL(25, '12:31'), store: st, gql });
  assert.deepEqual([again.handled, again.repeat], [true, true]);
  assert.equal(gql.calls.length, 1); assert.equal(d.slack.length, 1); assert.equal(d.sent.filter(s => s.kind === 'text').length, 1);
  /* a second, different tap changes the window */
  const r2 = await handleReachReply(env, d, { from: P, msg: tapTemplate('wamid.IN2', 'tr:3') }, { now: IL(25, '12:40'), store: st, gql });
  assert.equal(r2.callback.from, '17:00'); assert.equal(st.leads.get('L' + P).callback_from, '17:00'); assert.equal(gql.calls.length, 2);
});
test('the window already passed → tomorrow, in the answer, in Slack and on monday', async () => {
  const env = { RATE: kv(), MONDAY_API_TOKEN: 'tok' }, d = deps(), st = fakeStore({ ['L' + P]: { id: 'L' + P } }), gql = fakeGql();
  await triedReach(env, d, { lead: L }, { now: IL(25, '12:00'), store: st });
  const r = await handleReachReply(env, d, { from: P, msg: tapTemplate('wamid.IN1', 'tr:1') }, { now: IL(25, '15:00'), store: st, gql });
  assert.deepEqual([r.callback.date, r.callback.day], ['2026-11-26', 'tomorrow']);
  assert.equal(d.sent.at(-1).text, 'מעולה, נחזור אליך מחר בין 10:00 ל-13:00 🙏');
  assert.equal(d.slack[0].text.split('\n')[0], '📞 דנה לוי ביקש/ה שנחזור בין 10:00 ל-13:00 (מחר)');
  assert.deepEqual(JSON.parse(gql.calls[0].variables.v)[MCOL.next], { date: '2026-11-26', time: '08:00:00' });
  assert.equal(st.leads.get('L' + P).callback_date, '2026-11-26');
});
test('a tap on Thursday evening / Friday / Shabbat: Friday only for the first window, otherwise Sunday; the answer names the day', async () => {
  const run = async (now, slot) => {
    const env = { RATE: kv(), MONDAY_API_TOKEN: 'tok' }, d = deps(), gql = fakeGql();
    await triedReach(env, d, { lead: L }, { now: IL(26, '12:00') });
    const r = await handleReachReply(env, d, { from: P, msg: tapSession('wamid.' + now, slot) }, { now, gql });
    return [r.callback.date, d.sent.at(-1).text, JSON.parse(gql.calls[0].variables.v)[MCOL.next].date];
  };
  assert.deepEqual(await run(IL(26, '19:50'), 'tr:1'), ['2026-11-27', 'מעולה, נחזור אליך מחר בין 10:00 ל-13:00 🙏', '2026-11-27']);
  assert.deepEqual(await run(IL(26, '19:50'), 'tr:2'), ['2026-11-29', 'מעולה, נחזור אליך ביום ראשון בין 13:00 ל-17:00 🙏', '2026-11-29']);
  assert.deepEqual(await run(IL(27, '16:00'), 'tr:3'), ['2026-11-29', 'מעולה, נחזור אליך ביום ראשון בין 17:00 ל-20:00 🙏', '2026-11-29']);
  assert.deepEqual(await run(IL(28, '10:30'), 'tr:1'), ['2026-11-29', 'מעולה, נחזור אליך מחר בין 10:00 ל-13:00 🙏', '2026-11-29']);
});
test('typed words ("אחרי 6", "מחר בבוקר") are kept as written and flagged for a person: no parsing, no answer, no monday write; once per question', async () => {
  const env = { RATE: kv(), MONDAY_API_TOKEN: 'tok' }, d = deps(), st = fakeStore({ ['L' + P]: { id: 'L' + P } }), gql = fakeGql();
  await triedReach(env, d, { lead: L }, { now: IL(25, '12:00'), store: st });
  const sentBefore = d.sent.length;
  const r = await handleReachReply(env, d, { from: P, msg: text('wamid.T1', 'אחרי 6'), kind: 'text' }, { now: IL(25, '12:20'), store: st, gql });
  assert.deepEqual(r, { handled: false, kind: 'text', text: 'אחרי 6' }, 'the message goes on to the inbox as usual');
  const row = st.leads.get('L' + P);
  assert.deepEqual([row.callback_text, row.callback_date], ['אחרי 6', '']);
  assert.equal(callbackOfLead(row, IL(25, '12:21')).needs_time, true);
  assert.ok(st.acts.some(a => a.meta.state === 'callback_text' && /אחרי 6/.test(a.text)));
  assert.equal(d.sent.length, sentBefore, 'nothing is sent back');
  assert.equal(gql.calls.length, 0);
  assert.equal(d.slack.length, 1); assert.match(d.slack[0].text, /כתב\/ה מתי לחזור: "אחרי 6"/); assert.match(d.slack[0].text, /ידנית/);
  /* the next message is ordinary conversation */
  assert.equal(await handleReachReply(env, d, { from: P, msg: text('wamid.T2', 'תודה') }, { now: IL(25, '12:22'), store: st, gql }), null);
  assert.equal(d.slack.length, 1);
  /* but a button after the words still sets the window */
  const tap = await handleReachReply(env, d, { from: P, msg: tapTemplate('wamid.T3', 'tr:3') }, { now: IL(25, '12:25'), store: st, gql });
  assert.equal(tap.handled, true); assert.deepEqual([st.leads.get('L' + P).callback_text, st.leads.get('L' + P).callback_from], ['', '17:00']);
});
test('words that are not an answer to our message: no question waiting, an old question, "הסר" — untouched', async () => {
  const d = deps();
  assert.equal(await handleReachReply({ RATE: kv() }, d, { from: P, msg: text('w1', 'מחר בבוקר') }, { now: IL(25, '12:00') }), null, 'we never asked');
  const env = { RATE: kv() };
  await triedReach(env, d, { lead: L }, { now: IL(25, '12:00') });
  assert.equal(await handleReachReply(env, d, { from: P, msg: text('w2', 'הסר'), kind: 'optout' }, { now: IL(25, '12:05') }), null);
  assert.equal(await handleReachReply(env, d, { from: P, msg: text('w3', 'מחר בבוקר') }, { now: IL(29, '12:01') }), null, 'four days later it is a new conversation');
  assert.equal(await handleReachReply(env, d, { from: P, msg: { id: 'w4', type: 'image', image: { id: 'x' } } }, { now: IL(25, '12:06') }), null);
  assert.equal(d.slack.length, 0);
  /* a button that only looks like ours (title, no id) from a number we never asked */
  assert.equal(await handleReachReply({ RATE: kv() }, d, { from: P, msg: { id: 'w5', type: 'button', button: { text: '13:00–17:00', payload: '13:00–17:00' } } }, { now: IL(25, '12:00') }), null);
});
test('a tap from a lead whose press did not come from a monday item: found by phone; not on the board → still stored, answered and announced', async () => {
  const env = { RATE: kv(), MONDAY_API_TOKEN: 'tok' }, gql = fakeGql();
  let d = deps({ item: '555' });
  const r = await handleReachReply(env, d, { from: P, msg: tapSession('wamid.A', 'tr:2'), name: 'דני' }, { now: IL(25, '11:00'), gql });
  assert.deepEqual([r.monday.ok, r.monday.id, gql.calls[0].variables.i], [true, '555', '555']);
  assert.equal(d.slack[0].text.split('\n')[0], '📞 דני ביקש/ה שנחזור בין 13:00 ל-17:00 (היום)');
  d = deps();
  const r2 = await handleReachReply({ RATE: kv(), MONDAY_API_TOKEN: 'tok' }, d, { from: P, msg: tapSession('wamid.B', 'tr:2') }, { now: IL(25, '11:00'), gql: fakeGql() });
  assert.deepEqual([r2.handled, r2.monday.ok, r2.monday.why, r2.replied], [true, false, 'not-found', true]);
  assert.equal(d.slack.length, 1);
  /* monday sync switched off → no write */
  const g3 = fakeGql();
  const r3 = await handleReachReply({ RATE: kv(), MONDAY_API_TOKEN: 'tok', CRM_MONDAY_SYNC: 'off' }, deps({ item: '555' }), { from: P, msg: tapSession('wamid.C', 'tr:2') }, { now: IL(25, '11:00'), gql: g3 });
  assert.equal(r3.monday.why, 'sync-off'); assert.equal(g3.calls.length, 0);
});
test('off switch / opt-out / sending paused: the tap is recorded and the team hears, nothing is sent to the lead', async () => {
  for (const [envx, o] of [[{ TRIED_REACH: 'off' }, {}], [{}, { paused: true }], [{ __kv: { ['optout:' + P]: '1' } }, {}]]) {
    const env = { RATE: kv(envx.__kv || {}), MONDAY_API_TOKEN: 'tok', TRIED_REACH: envx.TRIED_REACH }, d = deps(o);
    const r = await handleReachReply(env, d, { from: P, msg: tapSession('wamid.O', 'tr:1') }, { now: IL(25, '10:30'), gql: fakeGql() });
    assert.deepEqual([r.handled, r.replied], [true, false]);
    assert.equal(d.sent.length, 0); assert.equal(d.slack.length, 1);
  }
});

/* ── the reminder ─────────────────────────────────────────────────────────── */
test('Slack about ten minutes before the window starts, once; a window that was already running at the tap gets none', async () => {
  const env = { RATE: kv(), MONDAY_API_TOKEN: 'tok' }, d = deps();
  await triedReach(env, d, { lead: L }, { now: IL(25, '10:00') });
  await handleReachReply(env, d, { from: P, msg: tapSession('wamid.R', 'tr:2') }, { now: IL(25, '10:05'), gql: fakeGql() });
  d.slack.length = 0;
  assert.equal((await remindCallbacks(env, d, { now: IL(25, '12:40') })).reminded, 0);
  assert.equal((await remindCallbacks(env, d, { now: IL(25, '12:50') })).reminded, 1);
  assert.equal(d.slack.length, 1); assert.match(d.slack[0].text, /^⏰ בעוד כ-10 דקות: לחזור לדנה לוי \(ביקש\/ה בין 13:00 ל-17:00\)/);
  assert.match(d.slack[0].text, /052-123-4567/);
  assert.equal((await remindCallbacks(env, d, { now: IL(25, '13:00') })).reminded, 0, 'once');
  assert.equal(d.slack.length, 1);
  /* tapped inside the window: the 📞 line was the notice */
  const env2 = { RATE: kv() }, d2 = deps();
  await handleReachReply(env2, d2, { from: P, msg: tapSession('wamid.R2', 'tr:2') }, { now: IL(25, '14:00'), gql: fakeGql() });
  assert.equal((await remindCallbacks(env2, d2, { now: IL(25, '14:10') })).reminded, 0);
  /* a window for tomorrow is not announced today, and a missed one is not announced late */
  const env3 = { RATE: kv() }, d3 = deps();
  await handleReachReply(env3, d3, { from: P, msg: tapSession('wamid.R3', 'tr:1') }, { now: IL(25, '18:00'), gql: fakeGql() });
  assert.equal((await remindCallbacks(env3, d3, { now: IL(25, '19:50') })).reminded, 0);
  assert.equal((await remindCallbacks(env3, d3, { now: IL(26, '09:50') })).reminded, 1);
  const env4 = { RATE: kv({ ['reachcb:' + P]: JSON.stringify({ phone: P, name: 'x', from: '10:00', to: '13:00', start: IL(25, '10:00'), end: IL(25, '13:00'), reminded: false }) }) };
  assert.equal((await remindCallbacks(env4, deps(), { now: IL(25, '13:10') })).reminded, 0);
});

/* ── cooldown and queue with the new message ──────────────────────────────── */
test('cooldown: a second press inside ten minutes sends nothing; after it, the message goes again', async () => {
  const env = { RATE: kv({ ['conv:' + P]: JSON.stringify({ last_in_ts: IL(25, '11:00') }) }) }, d = deps();
  assert.deepEqual([(await triedReach(env, d, { lead: L }, { now: IL(25, '12:00') })).body.state, d.sent[0].kind], ['sent', 'buttons']);
  const rep = await triedReach(env, d, { lead: L }, { now: IL(25, '12:00') + COOLDOWN_MS - 1 });
  assert.deepEqual([rep.body.ok, rep.body.state, rep.body.prior], [true, 'repeat', 'sent']); assert.equal(d.sent.length, 1);
  assert.equal((await triedReach(env, d, { lead: L }, { now: IL(25, '12:00') + COOLDOWN_MS })).body.state, 'sent'); assert.equal(d.sent.length, 2);
});
test('queue: a night press keeps the monday item, goes out at 10:00 as the buttons message / template, and a tap then lands on that item', async () => {
  const env = { RATE: kv(), MONDAY_API_TOKEN: 'tok' }, d = deps(), gql = fakeGql();
  const q = await triedReach(env, d, { lead: L }, { now: IL(25, '21:10') });
  assert.deepEqual([q.body.state, q.body.reason, q.body.he.includes('10:00')], ['queued', 'hours', true]);
  assert.equal((await triedReach(env, d, { lead: L }, { now: IL(25, '21:12') })).body.state, 'repeat');
  assert.equal(d.sent.length, 0);
  assert.equal((await drainTriedReach(env, d, { now: IL(26, '10:00') })).sent, 1);
  assert.deepEqual([d.sent[0].kind, d.sent[0].name, d.sent[0].ctx.components.length], ['template', TEMPLATE_SLOTS, 3]);
  await handleReachReply(env, d, { from: P, msg: tapTemplate('wamid.Q', 'tr:1') }, { now: IL(26, '10:20'), gql });
  assert.equal(gql.calls[0].variables.i, '101'); assert.equal(d.found.length, 0);
});

/* ── the template that is submitted ───────────────────────────────────────── */
test('PROPOSED_SLOTS → the payload /api/tmpl-create sends to Meta: UTILITY, Hebrew, {{1}}, three QUICK_REPLY buttons', () => {
  const p = templatePayload(PROPOSED_SLOTS);
  assert.equal(p.error, undefined);
  assert.deepEqual(p.payload, { name: 'noa_tried_reach_slots', category: 'UTILITY', language: 'he', allow_category_change: false, components: [
    { type: 'BODY', text: 'היי {{1}}, ניסינו להשיג אותך בנוגע לאישורי ההגעה לאירוע 🙂 אל דאגה, נחייג שוב בהמשך. מתי נוח שנחזור אליך?', example: { body_text: [['דנה']] } },
    { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: '10:00–13:00' }, { type: 'QUICK_REPLY', text: '13:00–17:00' }, { type: 'QUICK_REPLY', text: '17:00–20:00' }] }] });
  assert.equal(PROPOSED_SLOTS.line, 'noa');
  assert.equal(PROPOSED_SLOTS.body.replace('{{1}}', 'דנה'), bodyFor('דנה'), 'the template says what the session message says');
});

/* ── what the page reads ──────────────────────────────────────────────────── */
test('callback view: upcoming / now / past by the clock, and the Hebrew line the page shows', () => {
  const c = { date: '2026-11-26', from: '13:00', to: '17:00', slot: 'tr:2', at: 'x' };
  assert.deepEqual([callbackView(c, IL(25, '18:00')).state, callbackView(c, IL(25, '18:00')).he], ['upcoming', 'ביקש/ה שנחזור: מחר 13:00–17:00']);
  assert.deepEqual([callbackView(c, IL(26, '09:00')).state, callbackView(c, IL(26, '09:00')).he], ['upcoming', 'ביקש/ה שנחזור: היום 13:00–17:00']);
  assert.equal(callbackView(c, IL(26, '14:00')).state, 'now');
  assert.deepEqual([callbackView(c, IL(27, '09:00')).state, callbackView(c, IL(27, '09:00')).he], ['past', 'ביקש/ה שנחזור: 26.11 13:00–17:00']);
  assert.deepEqual([callbackView(c, IL(25, '18:00')).start, callbackView(c, IL(25, '18:00')).end], [new Date(IL(26, '13:00')).toISOString(), new Date(IL(26, '17:00')).toISOString()]);
  assert.equal(callbackView(null), null); assert.equal(callbackOfLead({ id: 'L1' }), null);
  assert.deepEqual(mondayCallbackColumns(resolveCallback('tr:3', IL(25, '09:00'))), { [MCOL.status]: { label: 'שיחה חוזרת' }, [MCOL.next]: { date: '2026-11-25', time: '15:00:00' } });
});

/* ── the monday webhook for the button column ─────────────────────────────── */
test('registrar: needs the secret and the column; registers change_specific_column_value on that column once; remove deletes it', async () => {
  const gql = fakeGql();
  assert.equal((await reachWebhook({ RATE: kv(), MONDAY_REACH_COLUMN: 'button_x' }, gql, 'reach-register')).error, 'no-webhook-secret');
  assert.equal((await reachWebhook({ RATE: kv(), MONDAY_WEBHOOK_SECRET: 's' }, gql, 'reach-register')).error, 'no-reach-column');
  assert.equal(gql.calls.length, 0);
  const env = { RATE: kv(), MONDAY_WEBHOOK_SECRET: 's e', MONDAY_REACH_COLUMN: 'button_x' };
  const r = await reachWebhook(env, gql, 'reach-register');
  assert.deepEqual([r.ok, r.registered.id, r.registered.column], [true, '777', 'button_x']);
  assert.match(gql.calls[0].query, /create_webhook\(board_id:\$b,url:\$u,event:change_specific_column_value,config:\$c\)/);
  assert.deepEqual(gql.calls[0].variables, { b: BOARD, u: 'https://go.ishur.io/webhooks/monday-tried-reach?k=s%20e', c: JSON.stringify({ columnId: 'button_x' }) });
  assert.equal(reachHookUrl(env), gql.calls[0].variables.u);
  assert.equal((await reachWebhook(env, gql, 'reach-register')).already, true); assert.equal(gql.calls.length, 1);
  assert.equal((await reachWebhook(env, gql, 'reach-status')).registered.id, '777');
  assert.equal((await reachWebhook(env, gql, 'reach-remove')).registered, null); assert.match(gql.calls[1].query, /delete_webhook/);
  assert.equal(env.RATE.m.has('mlb:reachhook'), false);
});

/* ── through the Worker: the Meta payloads, the inbound webhook, the board ── */
let realFetch, realNow, calls, M;
const item = (id, name, phone) => ({ id: String(id), name, state: 'active', created_at: '2026-11-10T08:00:00Z', updated_at: '2026-11-16T08:00:00Z', group: { id: 'g', title: 'פעילים' }, board: { id: BOARD },
  column_values: [{ id: MCOL.phone, text: phone, value: JSON.stringify(phone) }, { id: MCOL.status, text: 'לא ענה', label: 'לא ענה', value: '{}' }] });
before(() => {
  realFetch = globalThis.fetch; realNow = Date.now;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), body = init.body ? String(init.body) : '';
    calls.push({ u, body });
    if (u === 'https://api.monday.com/v2') {
      const { query, variables } = JSON.parse(body);
      if (/mutation/.test(query)) return new Response(JSON.stringify({ data: { change_multiple_column_values: { id: variables.i, updated_at: '2026-11-25T10:00:01Z' } } }));
      if (/items\(ids/.test(query)) return new Response(JSON.stringify({ data: { items: (variables.i || []).map(i => M.get(String(i))).filter(Boolean) } }));
      if (/settings_str/.test(query)) return new Response(JSON.stringify({ data: { boards: [{ columns: [] }] } }));
      if (/items_page/.test(query)) return new Response(JSON.stringify({ data: { boards: [{ items_page: { cursor: null, items: [...M.values()] } }] } }));
      return new Response('{}');
    }
    if (/graph\.facebook\.com\/.*\/messages$/.test(u)) return new Response(JSON.stringify({ messages: [{ id: 'wamid.OUT' + calls.length }] }));
    return new Response('{}');
  };
});
after(() => { globalThis.fetch = realFetch; Date.now = realNow; });
beforeEach(() => { calls = []; M = new Map([['101', item(101, 'דנה לוי', '052-123-4567')]]); Date.now = realNow; });
const wenv = (init = {}, extra = {}) => ({ ADMIN_KEY: 'k', MONDAY_API_TOKEN: 'tok', MONDAY_WEBHOOK_SECRET: 'whsecret', WA_TOKEN: 'watok', WA_PHONE_ID: '4499ID', WA_VERIFY: 'vt', RATE: kv(init), ...extra });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const post = (e, path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k', ...body }) }), e, ctx);
const inbound = (e, msg) => worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=vt', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '4499ID', display_phone_number: '972500004499' }, contacts: [{ profile: { name: 'דנה' }, wa_id: P }], messages: [{ from: P, timestamp: String(Math.floor(Date.now() / 1000)), ...msg }] } }] }] }) }), e, ctx);
const metaSends = () => calls.filter(c => /graph\.facebook\.com\/.*\/messages$/.test(c.u)).map(c => ({ u: c.u, b: JSON.parse(c.body) }));
const mondayWrites = () => calls.filter(c => c.u === 'https://api.monday.com/v2' && /mutation/.test(JSON.parse(c.body).query)).map(c => JSON.parse(c.body).variables);

test('page press outside the 24h window → the template with the three quick-reply payloads, from 4499', async () => {
  Date.now = () => IL(25, '12:00');
  const j = await (await post(wenv(), '/api/crm/leads/m101/tried-reach', {})).json();
  assert.deepEqual([j.ok, j.state, j.via], [true, 'sent', 'template']);
  const s = metaSends(); assert.equal(s.length, 1); assert.match(s[0].u, /\/4499ID\/messages$/);
  assert.equal(s[0].b.template.name, 'noa_tried_reach_slots');
  assert.deepEqual(s[0].b.template.components, [
    { type: 'body', parameters: [{ type: 'text', text: 'דנה' }] },
    ...[0, 1, 2].map(i => ({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: 'tr:' + (i + 1) }] }))]);
});
test('page press inside the 24h window → an interactive message with the three buttons (no template)', async () => {
  Date.now = () => IL(25, '12:00');
  const j = await (await post(wenv({ ['conv:' + P]: JSON.stringify({ last_in_ts: IL(25, '09:30') }) }), '/api/crm/leads/m101/tried-reach', {})).json();
  assert.deepEqual([j.ok, j.state, j.via], [true, 'sent', 'buttons']);
  const s = metaSends(); assert.equal(s.length, 1); assert.match(s[0].u, /\/4499ID\/messages$/);
  assert.deepEqual([s[0].b.to, s[0].b.type, s[0].b.interactive.type, s[0].b.interactive.body.text], [P, 'interactive', 'button', bodyFor('דנה')]);
  assert.deepEqual(s[0].b.interactive.action.buttons, SLOTS.map(x => ({ type: 'reply', reply: { id: x.id, title: x.title } })));
});
test('page press on Friday 15:00 → queued for Sunday 10:00, reason shabbat, no Meta call', async () => {
  Date.now = () => IL(27, '15:00');
  const j = await (await post(wenv(), '/api/crm/leads/m101/tried-reach', {})).json();
  assert.deepEqual([j.ok, j.state, j.reason, j.due], [true, 'queued', 'shabbat', new Date(IL(29, '10:00')).toISOString()]);
  assert.equal(metaSends().length, 0);
});
test('end to end while Noa is OFF: press → the lead taps a window on WhatsApp → answer from 4499, monday updated, and GET board / GET lead carry the callback', async () => {
  Date.now = () => IL(25, '12:00');
  const e = wenv({ 'noa:off': '1' });
  const cur0 = (await (await worker.fetch(new Request('https://go.ishur.io/api/crm/leads/board', { headers: { 'X-Admin-Key': 'k' } }), e, ctx)).json()).cursor;
  assert.equal((await (await post(e, '/api/crm/leads/m101/tried-reach', {})).json()).state, 'sent');
  Date.now = () => IL(25, '12:30');
  const r = await inbound(e, { id: 'wamid.TAP1', type: 'button', button: { payload: 'tr:2', text: '13:00–17:00' }, context: { id: 'wamid.OUT' } });
  assert.equal(r.status, 200);
  const s = metaSends();
  assert.equal(s.length, 2, 'the question and the one answer');
  assert.match(s[1].u, /\/4499ID\/messages$/);
  assert.deepEqual([s[1].b.to, s[1].b.type, s[1].b.text.body], [P, 'text', 'מעולה, נחזור אליך היום בין 13:00 ל-17:00 🙏']);
  const w = mondayWrites(); assert.equal(w.length, 1); assert.equal(w[0].i, '101');
  assert.deepEqual(JSON.parse(w[0].v), { [MCOL.status]: { label: 'שיחה חוזרת' }, [MCOL.next]: { date: '2026-11-25', time: '11:00:00' } });
  /* Meta's retry of the same webhook */
  await inbound(e, { id: 'wamid.TAP1', type: 'button', button: { payload: 'tr:2', text: '13:00–17:00' } });
  assert.equal(metaSends().length, 2); assert.equal(mondayWrites().length, 1);
  /* the page: an open one hears on its next poll, a fresh one on load */
  Date.now = () => IL(25, '12:30') + 30e3;
  const chg = await (await worker.fetch(new Request('https://go.ishur.io/api/crm/leads/changes?since=' + (IL(25, '12:30') - 1), { headers: { 'X-Admin-Key': 'k' } }), e, ctx)).json();
  assert.ok(cur0 > 0); assert.equal(chg.reload, undefined);
  assert.deepEqual((chg.items || []).filter(i => i.id === 'm101').map(i => i.callback && i.callback.he), ['ביקש/ה שנחזור: היום 13:00–17:00'], 'GET changes carries the callback');
  const board = await (await worker.fetch(new Request('https://go.ishur.io/api/crm/leads/board', { headers: { 'X-Admin-Key': 'k' } }), e, ctx)).json();
  const row = board.items.find(i => i.id === 'm101');
  assert.deepEqual([row.callback.date, row.callback.from, row.callback.to, row.callback.state, row.callback.he], ['2026-11-25', '13:00', '17:00', 'upcoming', 'ביקש/ה שנחזור: היום 13:00–17:00']);
  const det = await (await worker.fetch(new Request('https://go.ishur.io/api/crm/leads/m101', { headers: { 'X-Admin-Key': 'k' } }), e, ctx)).json();
  assert.equal(det.lead.callback.he, 'ביקש/ה שנחזור: היום 13:00–17:00');
  assert.ok(det.activities.some(a => a.kind === 'reach' && a.meta && a.meta.state === 'callback'));
  /* the store really is the Worker's own (not a fake) */
  const st = makeStore(e); assert.equal((await st.get('leads', 'L' + P)).callback_slot, 'tr:2');
});
test('inbound typed words after the press: kept on the lead for a person, no automatic answer (Noa off)', async () => {
  Date.now = () => IL(25, '12:00');
  const e = wenv({ 'noa:off': '1' });
  await worker.fetch(new Request('https://go.ishur.io/api/crm/leads/board', { headers: { 'X-Admin-Key': 'k' } }), e, ctx);
  await post(e, '/api/crm/leads/m101/tried-reach', {});
  Date.now = () => IL(25, '12:10');
  await inbound(e, { id: 'wamid.TXT1', type: 'text', text: { body: 'מחר בבוקר' } });
  assert.equal(metaSends().length, 1, 'only our question went out');
  assert.equal(mondayWrites().length, 0);
  Date.now = () => IL(25, '12:10') + 30e3;
  const chg = await (await worker.fetch(new Request('https://go.ishur.io/api/crm/leads/changes?since=' + (IL(25, '12:10') - 1), { headers: { 'X-Admin-Key': 'k' } }), e, ctx)).json();
  assert.deepEqual((chg.items || []).filter(i => i.id === 'm101').map(i => i.callback && i.callback.text), ['מחר בבוקר'], 'an open page gets the typed words on its next poll');
  const board = await (await worker.fetch(new Request('https://go.ishur.io/api/crm/leads/board', { headers: { 'X-Admin-Key': 'k' } }), e, ctx)).json();
  const cb = board.items.find(i => i.id === 'm101').callback;
  assert.deepEqual([cb.text, cb.needs_time, cb.he], ['מחר בבוקר', true, 'כתב/ה מתי לחזור: מחר בבוקר']);
});
test('a message on the GUESTS line with the same button text is not ours', async () => {
  Date.now = () => IL(25, '12:00');
  const e = wenv({}, { WA_PHONE_ID_GUESTS: '6673ID', WA_TOKEN_GUESTS: 'g', WA_VERIFY_GUESTS: 'vg' });
  const r = await worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=vg', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '6673ID' }, contacts: [{ profile: { name: 'x' }, wa_id: P }], messages: [{ from: P, id: 'wamid.G1', timestamp: '1795600000', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'tr:2', title: '13:00–17:00' } } }] } }] }] }) }), e, ctx);
  assert.equal(r.status, 200);
  assert.equal(e.RATE.m.has('reachcb:' + P), false);
  assert.equal(mondayWrites().length, 0);
});
