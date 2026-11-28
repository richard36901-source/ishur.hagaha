/* 28/11/2026 the board's module sections (board-modules.js) and the switches behind "מה נשלח לאורחים":
   pure rules, the real routes (worker.fetch, no network), and the WhatsApp flow end to end with a stubbed Graph API.
   Nothing here sends a real message or writes to a real sheet. */
import { test, before, after } from 'node:test';
import { withAccepted } from '../consent.js';   /* 28/11: the client of these events has accepted the terms on the board (consent.js gates the board routes) — same as the other board fixtures */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { sayDeclined, GIFT_VARIANTS } from '../index.js';
import { moduleDefs, normAnswer, checkAnswer, setModuleAnswer, legacyAnswersById } from '../board-modules.js';
import { normQuestions, questionMessage, parseFollowupAnswer, shirFollowupVars, legacyShuttleSettings, normalizeSettings, giftSwitchOn, journeyTexts, followupsFromRetell, saveRetellFollowups, FOOD_OPTIONS, OPTION_MAX } from '../event-settings.js';

const N6673 = '1107514695777584';
const TOK = 'c1c5fcf5-0000-4000-8000-0000000000cc';
const PHONE = '972501113333';
const BIT = 'https://www.bitpay.co.il/app/me/ABC';
const BUS = { id: 'bus', label: 'הסעה מבאר שבע', q: 'במידה ותהיה הסעה מבאר שבע, תרצו להצטרף?', yes: 'כן 🚌', no: 'לא' };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const tiers = JSON.stringify({ tier: 'TIER_250', numbers: [{ id: N6673, tier: 'TIER_250' }] });
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, { v: String(v) }]));
  return {
    m, peek: k => (m.has(k) ? m.get(k).v : null),
    get: async k => (m.has(k) ? m.get(k).v : null),
    put: async (k, v, o = {}) => { m.set(k, { v: String(v), meta: o.metadata }); },
    delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: m.get(name).meta })), list_complete: true }),
    getWithMetadata: async () => ({ value: null }),
  };
}
let realFetch, sent = [], sheetWrites = [], guestRsvp = '';
function snapshot() {
  const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = 'לקוח'; ev[5] = 'חתונה'; ev[6] = '2099-01-01'; ev[7] = 'כן'; ev[34] = 'שוהם ושי'; ev[8] = '100';
  const g = Array(31).fill(''); g[28] = TOK; g[2] = 'G9'; g[3] = 'דנה'; g[4] = '0501113333'; g[15] = guestRsvp;
  const g2 = Array(31).fill(''); g2[28] = TOK; g2[2] = 'G10'; g2[3] = 'יוסי'; g2[4] = '0502224444'; g2[15] = 'מגיע'; g2[16] = '3';
  return { events: { values: [ev] }, guests: { values: [g, g2] } };
}
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://hook.test/status') return new Response(JSON.stringify(snapshot()), { status: 200 });
    if (u === 'https://hook.test/events') { try { sheetWrites.push(JSON.parse(init.body)); } catch { sheetWrites.push(init.body); } return new Response('{}', { status: 200 }); }
    if (/graph\.facebook\.com\/v21\.0\/\d+\/messages$/.test(u)) { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ messages: [{ id: 'wamid.' + sent.length }] })); }
    return new Response('{}', { status: 200 });
  };
});
after(() => { globalThis.fetch = realFetch; });

const env0 = (store = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', WA_PHONE_ID_GUESTS: N6673, WA_TOKEN_GUESTS: 't', WA_VERIFY: 'v', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events',
  RATE: kv(withAccepted({ 'wa:cap': tiers, [`gsend:${N6673}:${day}`]: '3', ['token:' + TOK]: JSON.stringify({ phone: '972521234567', name: 'לקוח', clientId: 'c1' }), ...store })) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
let n = 0;
async function inbound(env, m) {
  const payload = { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: N6673 }, contacts: [{ wa_id: PHONE, profile: { name: 'דנה' } }],
    messages: [{ id: 'wamid.bm' + (++n), from: PHONE, ...m }] } }] }] };
  const r = await worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=v', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }), env, ctx);
  assert.equal(r.status, 200);
}
async function post(env, path, body) {
  const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify(body) }), env, ctx);
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, body: j };
}
const stamped = async (e, body) => { const nonce = 'n1', ts = String(Date.now()); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${e.APP_KEY}|${nonce}|${ts}`)); return { ...body, app: 'x', nonce, stamp_ts: ts, sig: [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('') }; };
const toGuest = () => sent.filter(s => s.to === PHONE);
const bodyText = s => (s.text && s.text.body) || (s.interactive && s.interactive.body && s.interactive.body.text) || '';
const btn = (id, title) => ({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title } } });
const yes = () => ({ type: 'button', button: { text: 'מגיע/ה', payload: 'מגיע/ה' } });
const S = q => JSON.stringify({ questions: q });

/* ── pure ── */
test('modules: only what is on, in order; the older bus question is the shuttle module of its event', () => {
  assert.deepEqual(moduleDefs(null, null), []);
  const d = moduleDefs({ questions: { shuttle: { on: true, details: 'מחיפה' }, food: { on: true }, custom: { on: true, q: 'חניה?' } } }, null);
  assert.deepEqual(d.map(x => x.key), ['shuttle', 'food', 'custom']);
  assert.deepEqual(d[1].options, FOOD_OPTIONS); assert.equal(d[0].q, 'מחיפה'); assert.equal(d[2].q, 'חניה?');
  assert.deepEqual(moduleDefs({ questions: { custom: { on: true, q: '' } } }, null), [], 'a question with no text is off');
  const l = moduleDefs({ questions: { food: { on: true } } }, BUS);
  assert.deepEqual(l.map(x => [x.key, !!x.legacy]), [['shuttle', true], ['food', false]]);
  assert.equal(l[0].q, BUS.q); assert.equal(l[0].label, 'הסעה מבאר שבע');
  assert.equal(moduleDefs({ questions: { shuttle: { on: true } } }, BUS).filter(x => x.key === 'shuttle').length, 1, 'never two shuttle modules');
});
test('answers: only a value the module offers; empty clears; text is cleaned', () => {
  const [sh, fo, cu] = moduleDefs({ questions: { shuttle: { on: true }, food: { on: true }, custom: { on: true, q: 'x?' } } }, null);
  assert.deepEqual(normAnswer(sh, 'כן'), { ok: true, value: 'כן' });
  assert.deepEqual(normAnswer(sh, ''), { ok: true, value: '' });
  assert.deepEqual(normAnswer(sh, null), { ok: true, value: '' });
  assert.equal(normAnswer(sh, 'אולי').ok, false);
  assert.equal(normAnswer(sh, true).ok, false);
  assert.deepEqual(normAnswer(fo, 'טבעוני'), { ok: true, value: 'טבעוני' });
  assert.equal(normAnswer(fo, 'פליאו').ok, false);
  assert.deepEqual(normAnswer(cu, ' שני <b>רכבים</b> https://x.co.il '), { ok: true, value: 'שני b רכבים /b' });
  assert.equal(checkAnswer([sh], { key: 'food', value: 'רגיל' }).error, 'module-off');
  assert.equal(checkAnswer([sh], { key: 'shuttle', value: 'x' }).error, 'bad-answer');
  assert.equal(checkAnswer([sh], { key: 'shuttle', value: 'לא' }).value, 'לא');
});
test('food options: the client\'s own list, WhatsApp limits, buttons up to three and a list above; taps and typed words map to it', () => {
  assert.deepEqual(normQuestions({ food: { on: true } }).food.options, FOOD_OPTIONS);
  const q = normQuestions({ food: { on: true, options: ['בשרי', ' דגים ', 'בשרי', 'טבעוני', 'x'.repeat(40), '<b>'] } });
  assert.deepEqual(q.food.options, ['בשרי', 'דגים', 'טבעוני', 'x'.repeat(OPTION_MAX), 'b']);
  assert.equal(normQuestions({ food: { on: true, options: ['רק אחד'] } }).food.options.length, FOOD_OPTIONS.length, 'fewer than two → the defaults');
  assert.equal(normQuestions({ food: { on: true, options: Array.from({ length: 14 }, (_, i) => 'מנה ' + i) } }).food.options.length, 10);
  const three = { questions: { food: { on: true, options: ['בשרי', 'דגים', 'טבעוני'] } } };
  const m3 = questionMessage('food', three);
  assert.equal(m3.kind, 'buttons'); assert.deepEqual(m3.buttons.map(b => b.title), ['בשרי', 'דגים', 'טבעוני']);
  const m5 = questionMessage('food', { questions: { food: { on: true } } });
  assert.equal(m5.kind, 'list'); assert.equal(m5.rows.length, 5);
  for (const b of m3.buttons) assert.ok(b.title.length <= 20);
  const o = { foodOptions: ['בשרי', 'דגים', 'טבעוני'] };
  assert.deepEqual(parseFollowupAnswer('food', '', 'fq:food:1', o), { answer: 'דגים' });
  assert.equal(parseFollowupAnswer('food', '', 'fq:food:4', o), null, 'a tap on a row this event does not offer is not an answer');
  assert.deepEqual(parseFollowupAnswer('food', 'דגים', '', o), { answer: 'דגים' });
  assert.deepEqual(parseFollowupAnswer('food', 'טבעונית', '', o), { answer: 'טבעוני' });
  assert.equal(parseFollowupAnswer('food', 'צמחוני', '', o), null, 'not offered here');
  assert.deepEqual(parseFollowupAnswer('food', 'צמחוני', ''), { answer: 'צמחוני' }, 'the defaults still work without options');
  assert.equal(shirFollowupVars(three).food_options, 'בשרי, דגים, טבעוני');
});
test('own question: optional answer buttons beside "דילוג"; without them it stays free text', () => {
  const s = { questions: { custom: { on: true, q: 'תצטרכו חניה?', buttons: ['כן', 'לא', 'שלישי'] } } };
  const m = questionMessage('custom', s);
  assert.deepEqual(m.buttons.map(b => b.title), ['כן', 'לא', 'שלישי']); assert.equal(m.text, 'תצטרכו חניה?');   /* 29/11: up to six answers, no "דילוג" beside them */
  assert.deepEqual(parseFollowupAnswer('custom', '', 'fq:custom:1', { customButtons: ['כן', 'לא'] }), { answer: 'לא' });
  assert.deepEqual(parseFollowupAnswer('custom', '', 'fq:custom:skip', {}), { answer: '' });
  assert.match(questionMessage('custom', { questions: { custom: { on: true, q: 'חניה?' } } }).text, /אפשר לענות כאן בהודעה/);
});
test('settings: the two new gift switches default on, are kept when not sent, and the preview texts come from the same functions', async () => {
  const d = normalizeSettings({}, null);
  assert.equal(d.gift_on_no, true); assert.equal(d.gift_on_thanks, true); assert.equal(d.gift_on_yes, true);
  const off = normalizeSettings({ gift_on_no: false, gift_on_thanks: false }, null);
  assert.equal(normalizeSettings({ guest_name: false }, off).gift_on_no, false);
  assert.equal(normalizeSettings({ guest_name: false }, off).gift_on_thanks, false);
  const env = { RATE: kv({ ['evsettings:' + TOK]: JSON.stringify({ gift_on_thanks: false }) }) };
  assert.equal(await giftSwitchOn(env, TOK, 'gift_on_thanks'), false);
  assert.equal(await giftSwitchOn(env, TOK, 'gift_on_no'), true);
  assert.equal(await giftSwitchOn({ RATE: kv() }, TOK, 'gift_on_no'), true, 'no record = on, as before the switch existed');
  const s = { questions: { shuttle: { on: true, details: 'מחיפה ב-18:00' }, food: { on: true, options: ['בשרי', 'דגים'] }, custom: { on: true, q: 'חניה?' } } };
  const j = journeyTexts(s, TOK);
  assert.equal(j.shuttle.text, questionMessage('shuttle', s).text);
  assert.deepEqual(j.food.buttons, ['בשרי', 'דגים']); assert.equal(j.food.kind, 'buttons');
  assert.equal(j.custom.text, questionMessage('custom', s).text);
  assert.match(j.shuttle.shir, /מחיפה ב-18:00/); assert.match(j.food.shir, /בשרי, דגים/); assert.match(j.custom.shir, /חניה\?/);
  assert.match(j.gift_yes, /go\.ishur\.io\/gift\/c1c5fcf5$/);
});
test('Shir\'s call: a food answer is kept only when this event offers it', async () => {
  const body = v => ({ name: 'record_rsvp_outcome', args: { outcome: 'מגיע', food: v }, call: { metadata: { guest_id: 'G9', token: TOK } } });
  assert.equal(followupsFromRetell(body('דגים')), null, 'the default list does not know it');
  const env = { RATE: kv({ ['evsettings:' + TOK]: S({ food: { on: true, options: ['בשרי', 'דגים'] } }) }) };
  assert.equal((await saveRetellFollowups(env, body('דגים'))).food, 'דגים');
  assert.equal(await saveRetellFollowups(env, body('צמחוני')), null);
});

/* ── KV ── */
test('manual answers land where the automatic ones live; clearing removes one answer, then the record', async () => {
  const env = { RATE: kv() };
  const [sh, fo] = moduleDefs({ questions: { shuttle: { on: true }, food: { on: true } } }, null);
  const g = { guest_id: 'G9', phone: PHONE, name: 'דנה' };
  assert.deepEqual(await setModuleAnswer(env, TOK, g, sh, 'כן'), { shuttle: 'כן', food: '', custom: '', via: 'manual' });
  await setModuleAnswer(env, TOK, g, fo, 'טבעוני');
  assert.equal(JSON.parse(env.RATE.peek(`fqa:${TOK}:G9`)).food, 'טבעוני');
  assert.deepEqual(env.RATE.m.get(`fqa:${TOK}:G9`).meta, { s: 'כן', f: 'טבעוני', c: '', v: 'manual' });
  assert.deepEqual(await setModuleAnswer(env, TOK, g, sh, ''), { shuttle: '', food: 'טבעוני', custom: '', via: 'manual' });
  await setModuleAnswer(env, TOK, g, fo, '');
  assert.equal(env.RATE.peek(`fqa:${TOK}:G9`), null);
  const [leg] = moduleDefs(null, BUS);
  assert.deepEqual(await setModuleAnswer(env, TOK, g, leg, 'כן'), { shuttle: 'כן' });
  assert.equal(JSON.parse(env.RATE.peek(`xqa:${TOK}:${PHONE}`)).a, 'כן');
  assert.equal(env.RATE.peek(`fqa:${TOK}:G9`), null, 'the legacy event writes only the legacy store');
  assert.deepEqual(await legacyAnswersById(env, TOK, [{ id: 'G9', phone: PHONE }, { id: 'G10', phone: '972502224444' }]), { G9: 'כן' });
  await setModuleAnswer(env, TOK, g, leg, '');
  assert.equal(env.RATE.peek(`xqa:${TOK}:${PHONE}`), null);
});

/* ── routes ── */
test('POST /api/guest-answer: validation, the write, the log line with who did it', async () => {
  const env = env0({ ['evsettings:' + TOK]: S({ shuttle: { on: true }, food: { on: true } }) });
  assert.equal((await post(env, '/api/guest-answer', { token: 'nope', guest_id: 'G9', key: 'shuttle', value: 'כן' })).status, 404);
  assert.equal((await post(env, '/api/guest-answer', { token: TOK, guest_id: 'G9', key: 'custom', value: 'x' })).status, 422, 'a module that is off');
  assert.equal((await post(env, '/api/guest-answer', { token: TOK, guest_id: 'G9', key: 'food', value: 'פיצה' })).status, 422);
  assert.equal((await post(env, '/api/guest-answer', { token: TOK, guest_id: 'G-other', key: 'shuttle', value: 'כן' })).status, 404, 'a guest of another event');
  assert.equal(env.RATE.peek(`fqa:${TOK}:G9`), null, 'nothing was written by the refused calls');
  const r = await post(env, '/api/guest-answer', { token: TOK, guest_id: 'G9', key: 'shuttle', value: 'כן' });
  assert.equal(r.status, 200); assert.deepEqual(r.body.answers, { shuttle: 'כן', food: '', custom: '', via: 'manual' });
  const c = await post(env, '/api/guest-answer', { token: TOK, guest_id: 'G9', key: 'shuttle', value: '' });
  assert.equal(c.status, 200); assert.equal(env.RATE.peek(`fqa:${TOK}:G9`), null);
  const src = fs.readFileSync(new URL('../board-modules.js', import.meta.url), 'utf8');
  assert.match(src, /area: 'לוח לקוח', action: `\$\{\(who && who\.label\) \|\| 'הלקוח'\}: /, 'logged as done by the client or the team');
  assert.equal(sent.filter(s => s.to === PHONE || s.to === '972502224444').length, 0, 'marking by hand sends nothing');
});
test('status: the modules and every answer ride in the board data; the legacy event shows its shuttle module with the old answers', async () => {
  const env = env0({ ['extraq:' + TOK]: JSON.stringify(BUS), ['evsettings:' + TOK]: S({ food: { on: true } }) });
  await env.RATE.put(`xqa:${TOK}:972502224444`, '{}', { metadata: { a: 'כן', name: 'יוסי' } });
  await post(env, '/api/guest-answer', { token: TOK, guest_id: 'G9', key: 'shuttle', value: 'לא' });
  await post(env, '/api/guest-answer', { token: TOK, guest_id: 'G9', key: 'food', value: 'צמחוני' });
  const r = await post(env, '/api/status', await stamped(env, { token: TOK }));
  assert.equal(r.status, 200);
  const f = r.body.followups;
  assert.deepEqual(f.steps.map(s => [s.key, !!s.legacy]), [['shuttle', true], ['food', false]]);
  assert.equal(f.steps[0].q, BUS.q); assert.deepEqual(f.steps[1].options, FOOD_OPTIONS);
  assert.equal(f.answers.G10.shuttle, 'כן'); assert.equal(f.answers.G9.shuttle, 'לא'); assert.equal(f.answers.G9.food, 'צמחוני');
  assert.equal(r.body.extra.yes.length, 1, 'the older board data is still there for the app');
  const st = await post(env, '/api/event-settings', { token: TOK });
  assert.equal(st.body.legacy_shuttle.q, BUS.q);
  const before = env.RATE.peek('evsettings:' + TOK);
  const pv = await post(env, '/api/event-settings', { token: TOK, preview: { questions: { food: { on: true, options: ['בשרי', 'דגים'] }, custom: { on: true, q: 'חניה?', buttons: ['כן', 'לא'] } } } });
  assert.equal(pv.body.preview, true); assert.deepEqual(pv.body.journey.food.buttons, ['בשרי', 'דגים']); assert.deepEqual(pv.body.journey.custom.buttons, ['כן', 'לא']);
  assert.equal(env.RATE.peek('evsettings:' + TOK), before, 'a preview saves nothing');
  const sv = await post(env, '/api/event-settings', { token: TOK, settings: { questions: { shuttle: { on: true, details: 'x' }, food: { on: true } } } });
  assert.equal(sv.body.settings.questions.shuttle.on, false, 'the new shuttle switch can not be turned on beside the older question');
});
test('add a guest from a module: a bad answer adds nobody; a good one adds the guest and the answer', async () => {
  const env = env0({ ['evsettings:' + TOK]: S({ food: { on: true } }) });
  sheetWrites = []; sent = [];
  const bad = await post(env, '/api/guest-add', { token: TOK, name: 'רות', phone: '0503335555', party: 2, answer: { key: 'food', value: 'פיצה' } });
  assert.equal(bad.status, 422); assert.equal(sheetWrites.length, 0);
  const off = await post(env, '/api/guest-add', { token: TOK, name: 'רות', phone: '0503335555', party: 2, answer: { key: 'shuttle', value: 'כן' } });
  assert.equal(off.status, 422); assert.equal(sheetWrites.length, 0);
  const ok = await post(env, '/api/guest-add', { token: TOK, name: 'רות', phone: '0503335555', party: 2, answer: { key: 'food', value: 'טבעוני' } });
  assert.equal(ok.status, 200); assert.equal(ok.body.ok, true); assert.match(ok.body.guest_id, /^G-c1c5fcf5-\d+$/);
  assert.equal(sheetWrites.length, 1, 'one normal guest row');
  assert.equal(JSON.parse(env.RATE.peek(`fqa:${TOK}:${ok.body.guest_id}`)).food, 'טבעוני');
  assert.equal(ok.body.answers.food, 'טבעוני');
  assert.equal(sent.length, 0, 'no invitation: the first wave has not gone out');
  const dup = await post(env, '/api/guest-add', { token: TOK, name: 'רות', phone: '0501113333', party: 1, answer: { key: 'food', value: 'רגיל' } });
  assert.equal(dup.body.error, 'duplicate', 'the same rules as adding a guest today');
});

/* ── the switches really change what goes out (WhatsApp, stubbed Graph API) ── */
test('switch OFF = not asked; ON = asked after the yes; the client\'s food options are the buttons', async () => {
  sent = []; guestRsvp = '';
  const env = env0({});
  await inbound(env, yes()); await inbound(env, { type: 'text', text: { body: '2' } });
  assert.ok(!toGuest().some(s => /הסעה|העדפה באוכל/.test(bodyText(s))), 'no settings → no question');
  sent = [];
  const env2 = env0({ ['evsettings:' + TOK]: S({ shuttle: { on: false, details: 'x' }, food: { on: true, options: ['בשרי', 'דגים', 'טבעוני'] } }) });
  await inbound(env2, yes()); await inbound(env2, { type: 'text', text: { body: '2' } });
  assert.ok(!toGuest().some(s => /הסעה/.test(bodyText(s))), 'shuttle off → not asked');
  const food = toGuest().find(s => /העדפה באוכל/.test(bodyText(s)));
  assert.ok(food, 'food on → asked');
  assert.deepEqual(food.interactive.action.buttons.map(b => b.reply.title), ['בשרי', 'דגים', 'טבעוני']);
  await inbound(env2, btn('fq:food:1', 'דגים'));
  assert.equal(JSON.parse(env2.RATE.peek(`fqa:${TOK}:G9`)).food, 'דגים');
  assert.match(bodyText(toGuest().at(-1)), /תודה, רשמנו/);
  const st = await post(env2, '/api/status', await stamped(env2, { token: TOK }));
  assert.equal(st.body.followups.answers.G9.food, 'דגים', 'and the board shows it');
});
test('a guest whose answer was marked on the board is not asked that question', async () => {
  sent = []; guestRsvp = '';
  const env = env0({ ['evsettings:' + TOK]: S({ shuttle: { on: true }, food: { on: true } }) });
  await post(env, '/api/guest-answer', { token: TOK, guest_id: 'G9', key: 'shuttle', value: 'כן' });
  await inbound(env, yes()); await inbound(env, { type: 'text', text: { body: '2' } });
  assert.ok(!toGuest().some(s => /הסעה/.test(bodyText(s))));
  assert.ok(toGuest().some(s => /העדפה באוכל/.test(bodyText(s))));
});
test('legacy event (Shoham): the older question once, then the new ones; marked on the board → never asked; nothing twice', async () => {
  sent = []; guestRsvp = '';
  const env = env0({ ['extraq:' + TOK]: JSON.stringify(BUS), ['evsettings:' + TOK]: S({ food: { on: true } }) });
  await inbound(env, yes()); await inbound(env, { type: 'text', text: { body: '2' } });
  const asks = () => toGuest().filter(s => bodyText(s) === BUS.q).length;
  assert.equal(asks(), 1, 'the older question, with its own wording');
  assert.ok(!toGuest().some(s => /העדפה באוכל/.test(bodyText(s))), 'the new question waits for the answer');
  await inbound(env, { type: 'text', text: { body: '3' } });
  assert.equal(asks(), 1, 'a second count does not ask again');
  await inbound(env, btn('xq:bus:yes', 'כן 🚌'));
  assert.equal(JSON.parse(env.RATE.peek(`xqa:${TOK}:${PHONE}`)).a, 'כן');
  assert.ok(toGuest().some(s => /העדפה באוכל/.test(bodyText(s))), 'then the food question');
  /* marked by hand first → the guest is never asked about the shuttle */
  sent = [];
  const env2 = env0({ ['extraq:' + TOK]: JSON.stringify(BUS) });
  const r = await post(env2, '/api/guest-answer', { token: TOK, guest_id: 'G9', key: 'shuttle', value: 'לא' });
  assert.equal(r.status, 200); assert.equal(JSON.parse(env2.RATE.peek(`xqa:${TOK}:${PHONE}`)).a, 'לא');
  await inbound(env2, yes()); await inbound(env2, { type: 'text', text: { body: '2' } });
  assert.equal(toGuest().filter(s => bodyText(s) === BUS.q).length, 0);
  /* Shir asks the same shuttle question on a call, beside the new ones */
  const v = shirFollowupVars(legacyShuttleSettings({ questions: { food: { on: true } } }, BUS));
  assert.equal(v.ask_shuttle, 'כן'); assert.equal(v.ask_food, 'כן');
});
test('gift switches: after a yes (gift_on_yes) and after a no (gift_on_no) really change the reply; the thank-you switch is read at the send', async () => {
  const links = { ['giftlinks:' + TOK]: JSON.stringify({ on: true, bit: BIT }) };
  sent = []; guestRsvp = '';
  const on = env0(links);
  await inbound(on, yes()); await inbound(on, { type: 'text', text: { body: '2' } });
  assert.ok(toGuest().some(s => /go\.ishur\.io\/gift\//.test(bodyText(s))), 'on: the confirmation carries the gift line');
  sent = [];
  const off = env0({ ...links, ['evsettings:' + TOK]: JSON.stringify({ gift_on_yes: false }) });
  await inbound(off, yes()); await inbound(off, { type: 'text', text: { body: '2' } });
  assert.ok(!toGuest().some(s => /gift/.test(bodyText(s))), 'off: no gift line');
  const guest = { token: TOK, guest_id: 'G9', name: 'דנה' };
  const said = []; const say = async t => { said.push(t); return { ok: true }; };
  await sayDeclined(env0(links), guest, PHONE, say, 'חבל');
  assert.match(said[0], /go\.ishur\.io\/gift\/c1c5fcf5/);
  const offNo = env0({ ...links, ['evsettings:' + TOK]: JSON.stringify({ gift_on_no: false }) });
  await sayDeclined(offNo, guest, PHONE, say, 'חבל');
  assert.equal(said[1], 'חבל'); assert.equal(offNo.RATE.peek(`gift:${TOK}:${PHONE}`), null, 'and no once-per-guest mark is spent');
  const src = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.ok(src.includes("giftActive(await giftLinksOf(env, token)) && await giftSwitchOn(env, token, 'gift_on_thanks') ? await giftTemplateFor(env, 'thanks') : ''"));
});
test('gift thank-you with our own line: the new template is first in line, keeps the gift button first, and is not submitted from code', () => {
  assert.deepEqual(GIFT_VARIANTS.thanks, ['ishur_toda_matana_v3', 'ishur_toda_matana', 'ishur_toda_matana2']);
  const t = JSON.parse(fs.readFileSync(new URL('../templates/ishur_toda_matana_v3.json', import.meta.url), 'utf8'));
  const c = t.payload.components, body = c.find(x => x.type === 'BODY'), btns = c.find(x => x.type === 'BUTTONS').buttons;
  assert.equal(t.payload.name, 'ishur_toda_matana_v3'); assert.equal(t.payload.category, 'MARKETING');
  assert.equal(btns[0].url, 'https://go.ishur.io/gift/{{1}}', 'giftButtonComponent fills button 0');
  assert.match(btns[1].url, /^https:\/\/ishur\.io\/\?utm_source=whatsapp&utm_medium=toda/); assert.ok(!/\{\{/.test(btns[1].url));
  assert.match(body.text, /אישורי ההגעה האלה יכולים להיות גם שלכם/);
  assert.deepEqual([...body.text.matchAll(/\{\{(\d)\}\}/g)].map(m => m[1]), ['1', '2'], 'the same two variables the sender passes');
  for (const b of btns) assert.ok(b.text.length <= 25);
  assert.ok(body.text.length <= 1024);
});

test('own buttons: "אישר/ה, בלי בחירה" can be hidden per event by the team only; it rides in the board data and survives a new map', async () => {
  const map = { template: 'ishur_c_x_1', buttons: { 'כותל': { rsvp: 'מגיע', choice: 'kotel' }, 'לא מגיע/ה': { rsvp: 'לא מגיע', choice: null } }, choices: [{ id: 'kotel', label: 'כותל', mean: 'yes' }] };
  const env = env0({ ['btnmap:' + TOK]: JSON.stringify(map) });
  let st = await post(env, '/api/status', await stamped(env, { token: TOK }));
  assert.ok(st.body.parts && !('hide_unchosen' in st.body.parts), 'default: shown (the board shows it only while its count is above zero)');
  assert.equal((await post(env, '/api/btnmap', { token: TOK, action: 'hide_unchosen', on: true })).status, 403, 'not without the admin key');
  const r = await post(env, '/api/btnmap', { admin_key: 'k', token: TOK, action: 'hide_unchosen', on: true });
  assert.equal(r.status, 200); assert.equal(r.body.hide_unchosen, true); assert.equal(env.RATE.peek('btnhide:' + TOK), '1');
  st = await post(env, '/api/status', await stamped(env, { token: TOK }));
  assert.equal(st.body.parts.hide_unchosen, true);
  await post(env, '/api/btnmap', { admin_key: 'k', token: TOK, action: 'set', map });
  assert.equal(env.RATE.peek('btnhide:' + TOK), '1', 'a rewritten map does not bring the line back');
  await post(env, '/api/btnmap', { admin_key: 'k', token: TOK, action: 'hide_unchosen', on: false });
  assert.equal(env.RATE.peek('btnhide:' + TOK), null);
  assert.equal(sent.filter(s => s.to === PHONE).length >= 0, true);
});

test('with / without the guest\'s name: free before the first invitation, refused for the client after it; the team\'s route still works', async () => {
  const env = env0({});
  const r0 = await post(env, '/api/event-settings', { token: TOK, settings: { guest_name: false } });
  assert.equal(r0.status, 200); assert.equal(r0.body.settings.guest_name, false); assert.equal(r0.body.name_locked, false);
  await env.RATE.put('wave:' + TOK + ':1', '2026-11-29');
  const r1 = await post(env, '/api/event-settings', { token: TOK, settings: { guest_name: true } });
  assert.equal(r1.status, 409); assert.equal(r1.body.error, 'name-locked');
  assert.equal(JSON.parse(env.RATE.peek('evsettings:' + TOK)).guest_name, false, 'nothing changed');
  const same = await post(env, '/api/event-settings', { token: TOK, settings: { guest_name: false, questions: { food: { on: true } } } });
  assert.equal(same.status, 200, 'sending the same value with other settings is not a change'); assert.equal(same.body.settings.questions.food.on, true);
  assert.equal((await post(env, '/api/event-settings', { token: TOK })).body.name_locked, true);
  const env2 = env0({ ['wlate:' + TOK + ':1']: '1' });
  assert.equal((await post(env2, '/api/event-settings', { token: TOK, settings: { guest_name: false } })).status, 409, 'an abandoned first wave counts too');
  const team = await post(env, '/api/guest-name', { admin_key: 'k', token: TOK, on: true });
  assert.equal(team.status, 200); assert.equal(JSON.parse(env.RATE.peek('evsettings:' + TOK)).guest_name, true);
});
test('own buttons: the status menu sets the answer and the button in one call; a button of another meaning is not kept; a phrase rides in the map', async () => {
  const map = { template: 'ishur_c_x_1', buttons: { 'כותל': { rsvp: 'מגיע', choice: 'kotel' }, 'מסעדה': { rsvp: 'מגיע', choice: 'rest' }, 'לא מגיע/ה': { rsvp: 'לא מגיע', choice: null } },
    choices: [{ id: 'kotel', label: 'כותל', mean: 'yes', phrase: 'מגיעים לכותל' }, { id: 'rest', label: 'מסעדה', mean: 'yes' }] };
  const env = env0({ ['btnmap:' + TOK]: JSON.stringify(map) });
  sheetWrites = [];
  const r = await post(env, '/api/guest-rsvp', { token: TOK, guest_id: 'G9', outcome: 'מגיע', party: 3, choice: 'rest' });
  assert.equal(r.status, 200); assert.equal(r.body.ok, true); assert.equal(r.body.choice, 'rest');
  assert.equal(JSON.parse(env.RATE.peek(`bpart:${TOK}:G9`)).part, 'rest');
  const no = await post(env, '/api/guest-rsvp', { token: TOK, guest_id: 'G9', outcome: 'לא מגיע', choice: 'rest' });
  assert.equal(no.body.choice, ''); assert.equal(env.RATE.peek(`bpart:${TOK}:G9`), null, 'a coming button does not stay on a guest who is not coming');
  const st = await post(env, '/api/status', await stamped(env, { token: TOK }));
  assert.equal(st.body.parts.choices.find(c => c.id === 'kotel').phrase, 'מגיעים לכותל');
  assert.deepEqual(st.body.parts.buttons, ['כותל', 'מסעדה', 'לא מגיע/ה'], 'the real button texts, for the chat preview');
  const plain = await post(env0({}), '/api/guest-rsvp', { token: TOK, guest_id: 'G9', outcome: 'מגיע', party: 2 });
  assert.equal('choice' in plain.body, false, 'an event without own buttons answers as before');
});

test('"כמה תהיו?" off: needs the ticked approval, is kept as evidence in the consent chain, and the yes then takes the record\'s number', async () => {
  const env = env0({});
  const st0 = await post(env, '/api/event-settings', { token: TOK });
  assert.equal(st0.body.settings.ask_seats, true); assert.match(st0.body.seats_off.approve, /מאשר\/ת להפסיק לשאול כמה יגיעו/);
  assert.equal((await post(env, '/api/event-settings', { token: TOK, settings: { ask_seats: false } })).status, 422, 'not without the approval');
  assert.equal((await post(env, '/api/event-settings', { token: TOK, settings: { ask_seats: false }, seats_off: { ticked: true, text: 'something else' } })).status, 422, 'nor with other words');
  const off = await post(env, '/api/event-settings', { token: TOK, settings: { ask_seats: false }, seats_off: { ticked: true, text: st0.body.seats_off.approve } });
  assert.equal(off.status, 200); assert.equal(off.body.settings.ask_seats, false);
  const idx = JSON.parse(env.RATE.peek('consentidx:' + TOK));
  const rec = JSON.parse(env.RATE.peek(idx.at(-1)));
  assert.equal(rec.kind, 'seats_off'); assert.equal(rec.ticked, true); assert.equal(rec.sentence.text, st0.body.seats_off.approve);
  assert.match(rec.sentence.shown, /לא מומלץ/); assert.ok(rec.hash && rec.at && rec.where && rec.actor, 'who, when, from where, sealed into the chain');
  /* the webhook: a yes is confirmed with the number on the record, and nobody is asked how many */
  sent = []; sheetWrites = []; guestRsvp = '';
  await inbound(env, yes());
  assert.ok(!toGuest().some(s => /כמה תהיו/.test(bodyText(s))), 'the question is not asked');
  assert.ok(toGuest().some(s => /נרשם, 1 מגיעים/.test(bodyText(s))), 'the confirmation names the record\'s number');
  assert.equal(env.RATE.peek('awaitparty:G9'), null, 'and no reminder about the count is armed');
  assert.equal(shirFollowupVars(await (await import('../event-settings.js')).getSettings(env, TOK)).ask_seats, '', 'Shir is told not to ask either');
  /* back on: no approval needed, recorded too */
  const on = await post(env, '/api/event-settings', { token: TOK, settings: { ask_seats: true } });
  assert.equal(on.status, 200); assert.equal(JSON.parse(env.RATE.peek(JSON.parse(env.RATE.peek('consentidx:' + TOK)).at(-1))).kind, 'seats_on');
  sent = []; guestRsvp = '';
  await inbound(env, yes());
  assert.ok(toGuest().some(s => /כמה תהיו/.test(bodyText(s))), 'asked again');
});
test('shuttle: from / to / estimated time / note build the question and Shir\'s line; the older single line still reads', () => {
  const s = { questions: { shuttle: { on: true, from: 'באר שבע, תחנה מרכזית', to: 'אולם הגן', time: '18:00', note: 'חזרה ב-01:00' } } };
  assert.equal(questionMessage('shuttle', s).text, '🚌 יש הסעה לאירוע: מבאר שבע, תחנה מרכזית לאולם הגן, יציאה משוערת 18:00. חזרה ב-01:00\nתרצו להצטרף?');
  assert.match(shirFollowupVars(s).shuttle_details, /מבאר שבע, תחנה מרכזית לאולם הגן, יציאה משוערת 18:00/);
  assert.equal(normQuestions({ shuttle: { on: true, time: '25:99', from: '<b>x</b>' } }).shuttle.time, '');
  assert.equal(questionMessage('shuttle', { questions: { shuttle: { on: true, details: 'מחיפה ב-17:00' } } }).text, '🚌 יש הסעה לאירוע: מחיפה ב-17:00\nתרצו להצטרף?');
});
test('own question: up to six answers — two or three as reply buttons, four to six as a list, one alone means free text', () => {
  const q = b => ({ questions: { custom: { on: true, q: 'איזו מנה?', buttons: b } } });
  assert.deepEqual(questionMessage('custom', q(['בשר', 'דג', 'צמחוני'])).buttons.map(x => x.title), ['בשר', 'דג', 'צמחוני']);
  const l = questionMessage('custom', q(['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז']));
  assert.equal(l.kind, 'list'); assert.equal(l.rows.length, 6);
  assert.match(questionMessage('custom', q(['רק אחד'])).text, /אפשר לענות כאן בהודעה/);
  assert.deepEqual(parseFollowupAnswer('custom', '', 'fq:custom:4', { customButtons: ['א', 'ב', 'ג', 'ד', 'ה'] }), { answer: 'ה' });
});
