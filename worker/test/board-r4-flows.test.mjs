/* 29/11/2026 board round 4, the flows (Richard):
   · "כמה תהיו?" off through the real webhook, also when the "coming" answer is one of the event's own buttons; on the
     phone a "yes" without a number takes the record's number; the approval is an entry on the consent proof page
   · one send row of "לוח השליחות" as the guests of THIS event get it (POST /api/preview-messages {send}), for every
     send key, with the conditional parts on and off; the wave's preview is the template the real wave sends
   · Shir's variables (ask_seats, the shuttle fields, the own question's answers) as a real call carries them
   · the answers log gets the board's status words (own buttons with phrases, the event's wording mode)
   Nothing here sends a real message, calls Retell or writes to a real sheet. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { _sendWave } from '../index.js';
import { withAccepted } from '../consent.js';
import { buildCallPayload } from '../shir.js';
import { shirFollowupVars, questionMessage, SEATS_OFF } from '../event-settings.js';
import { sendKind, SEND_KEYS, waveTemplate, callPreview, bubbleOf } from '../send-preview.js';
import { handleAnswersLog } from '../answers-log.js';

const N6673 = '1107514695777584';
const TOK = 'c1c5fcf5-0000-4000-8000-0000000000dd';
const PHONE = '972501113333';
const BIT = 'https://www.bitpay.co.il/app/me/ABC';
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
/* the templates "Meta" holds: body, footer, buttons (with their types), header */
const QR = t => ({ type: 'QUICK_REPLY', text: t });
const HOUSE = [QR('מגיע/ה'), QR('לא מגיע/ה'), QR('עדיין לא ידוע')];
const INV = 'שלום {{1}}! הוזמנתם ל{{2}} של {{3}} ב-{{4}} בשעה {{5}}, {{6}}. תגיעו?';
const TMPL = {
  hazmana_ishur: { body: INV, footer: 'נשלח ע"י ishur.io', buttons: HOUSE },
  hazmana_ishur_anon: { body: 'שלום! הוזמנתם ל{{1}} של {{2}} ב-{{3}} בשעה {{4}}, {{5}}. תגיעו?', footer: 'נשלח ע"י ishur.io', buttons: HOUSE },
  hazmana_ishur_img_u: { body: INV, footer: 'נשלח ע"י ishur.io', buttons: HOUSE, header: 'IMAGE' },
  hazmana_ishur_yn: { body: INV, footer: 'נשלח ע"י ishur.io', buttons: HOUSE.slice(0, 2) },
  hazmana_ishur_serious: { body: 'שלום {{1}},\nאנו מתכבדים להזמינכם ל{{2}} של {{3}}. {{4}} {{5}} {{6}}', footer: 'נשלח ע"י ishur.io', buttons: HOUSE },
  ishur_c_c1c5fcf5_1: { body: 'משפחה יקרה, מחכים לכם בשמחה שלנו!', footer: 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"', buttons: [QR('מגיע לכותל'), QR('מגיע למסעדה'), QR('לא מגיע/ה')] },
  ishur_parts_demo: { body: 'שלום {{1}}, בר המצווה של יונתן: לאן תגיעו?', footer: '', buttons: [QR('מגיע לכותל'), QR('מגיע למסעדה'), QR('לא מגיע/ה')] },
  ishur_toda_matana_v3: { body: 'תודה {{1}} שחגגתם איתנו את {{2}}!', footer: '', buttons: [{ type: 'URL', text: 'למתנה' }] },
  ishur_toda_orach_v2: { body: 'תודה {{1}} שחגגתם איתנו את {{2}}!', footer: '', buttons: [] },
  ishur_toda_orach: { body: 'תודה {{1}} שחגגתם איתנו את {{2}}!', footer: '', buttons: [] },
};
let realFetch, sent = [], sheetWrites = [], guestRsvp = '', invited = '3', seatedTable = '', plan = '', artwork = '';
function snapshot() {
  const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = 'לקוח'; ev[5] = 'חתונה'; ev[6] = '2099-01-01'; ev[7] = 'כן'; ev[34] = 'שוהם ושי'; ev[8] = '100'; ev[36] = '19:30'; ev[37] = 'רמת גן'; ev[38] = 'הגן הקסום'; ev[31] = plan; ev[44] = artwork;
  const g = Array(31).fill(''); g[28] = TOK; g[2] = 'G9'; g[3] = 'דנה'; g[4] = '0501113333'; g[5] = invited; g[15] = guestRsvp; g[30] = seatedTable;
  const g2 = Array(31).fill(''); g2[28] = TOK; g2[2] = 'G10'; g2[3] = 'יוסי'; g2[4] = '0502224444'; g2[5] = '2'; g2[15] = 'מגיע'; g2[13] = '3';
  return { events: { values: [ev] }, guests: { values: [g, g2] } };
}
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), json = o => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u === 'https://hook.test/status') return json(snapshot());
    if (u === 'https://hook.test/events') { try { sheetWrites.push(JSON.parse(init.body)); } catch { sheetWrites.push(init.body); } return json({}); }
    if (/graph\.facebook\.com\/v21\.0\/\d+\/messages$/.test(u)) { sent.push(JSON.parse(init.body)); return json({ messages: [{ id: 'wamid.' + sent.length }] }); }
    if (/message_templates/.test(u)) {
      const name = decodeURIComponent((u.match(/name=([^&]+)/) || [])[1] || '');
      const t = TMPL[name] || { body: 'היי {{1}}, ' + name + ' {{2}} {{3}} {{4}} {{5}}', footer: '', buttons: [{ type: 'URL', text: 'ניווט' }] };
      const components = [{ type: 'BODY', text: t.body }];
      if (t.header) components.unshift({ type: 'HEADER', format: t.header });
      if (t.footer) components.push({ type: 'FOOTER', text: t.footer });
      if (t.buttons.length) components.push({ type: 'BUTTONS', buttons: t.buttons });
      return json({ data: [{ name, status: 'APPROVED', category: 'UTILITY', components }] });
    }
    return json({});
  };
});
after(() => { globalThis.fetch = realFetch; });

const env0 = (store = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', WA_PHONE_ID_GUESTS: N6673, WA_TOKEN_GUESTS: 't', WA_VERIFY: 'v', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events',
  RATE: kv(withAccepted({ 'wa:cap': tiers, [`gsend:${N6673}:${day}`]: '3', ['token:' + TOK]: JSON.stringify({ phone: '972521234567', name: 'לקוח', clientId: 'c1' }), ...store })) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
let n = 0;
async function inbound(env, m) {
  const payload = { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: N6673 }, contacts: [{ wa_id: PHONE, profile: { name: 'דנה' } }], messages: [{ id: 'wamid.r4' + (++n), from: PHONE, ...m }] } }] }] };
  const r = await worker.fetch(new Request('https://go.ishur.io/api/wa-webhook?t=v', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }), env, ctx);
  assert.equal(r.status, 200);
}
async function post(env, path, body) {
  const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify(body) }), env, ctx);
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, body: j };
}
const toGuest = () => sent.filter(s => s.to === PHONE);
const bodyText = s => (s.text && s.text.body) || (s.interactive && s.interactive.body && s.interactive.body.text) || '';
const OFF = JSON.stringify({ ask_seats: false });
const MAP = { template: 'ishur_parts_demo', buttons: { 'מגיע לכותל': { rsvp: 'מגיע', choice: 'kotel' }, 'מגיע למסעדה': { rsvp: 'מגיע', choice: 'rest' }, 'לא מגיע/ה': { rsvp: 'לא מגיע', choice: null } },
  choices: [{ id: 'kotel', label: 'כותל', mean: 'yes', phrase: 'מגיעים לכותל' }, { id: 'rest', label: 'מסעדה', mean: 'yes', phrase: 'מגיעים למסעדה' }] };
const preview = (env, send) => post(env, '/api/preview-messages', send ? { token: TOK, send } : { token: TOK });

/* ── "כמה תהיו?" off ───────────────────────────────────────────────────────── */
test('seats off + the event\'s own "coming" button: the tap is confirmed with the record\'s number, the choice is kept, nobody is asked how many', async () => {
  const env = env0({ ['evsettings:' + TOK]: OFF, ['btnmap:' + TOK]: JSON.stringify(MAP) });
  sent = []; sheetWrites = []; guestRsvp = ''; invited = '3';
  await inbound(env, { type: 'button', button: { text: 'מגיע לכותל', payload: 'מגיע לכותל' } });
  assert.ok(!toGuest().some(s => /כמה תהיו/.test(bodyText(s))), 'the question is not asked');
  assert.ok(toGuest().some(s => /נרשם, 3 מגיעים/.test(bodyText(s))), 'the confirmation names the number on the record: ' + toGuest().map(bodyText).join(' | '));
  const w = sheetWrites.find(x => x && x.rsvp === 'מגיע');
  assert.ok(w, 'the answer is written'); assert.equal(String(w.party), '3');
  assert.equal(JSON.parse(env.RATE.peek(`bpart:${TOK}:G9`)).part, 'kotel');
  assert.equal(env.RATE.peek('awaitparty:G9'), null, 'no count reminder is armed');
});
test('seats off: a record with no number counts as one; the same button with the question on still asks', async () => {
  const env = env0({ ['evsettings:' + TOK]: OFF, ['btnmap:' + TOK]: JSON.stringify(MAP) });
  sent = []; sheetWrites = []; guestRsvp = ''; invited = '';
  await inbound(env, { type: 'button', button: { text: 'מגיע למסעדה', payload: 'מגיע למסעדה' } });
  assert.ok(toGuest().some(s => /נרשם, 1 מגיעים/.test(bodyText(s))));
  const on = env0({ ['btnmap:' + TOK]: JSON.stringify(MAP) });
  sent = []; invited = '3';
  await inbound(on, { type: 'button', button: { text: 'מגיע לכותל', payload: 'מגיע לכותל' } });
  assert.ok(toGuest().some(s => /כמה תהיו/.test(bodyText(s))), 'asked when the question is on');
  invited = '3';
});
test('seats off on the phone: a "yes" Shir records without a number takes the record\'s number; a number she heard is kept; with the question on nothing changes', async () => {
  const tool = (party, tok = TOK) => ({ name: 'record_rsvp_outcome', args: { outcome: 'מגיע', ...(party ? { party_size: party } : {}) },
    call: { call_id: 'c' + (++n), metadata: { guest_id: 'G9', token: tok, kind: 'guest', tries: 1 }, retell_llm_dynamic_variables: { party_size_invited: '3' } } });
  /* signed the way Retell signs: "v=<ms>,d=<hmac of body + ms>" */
  const hit = async (env0x, body) => {
    const env = { ...env0x, RETELL_KEY: 'rk' }; sheetWrites = [];
    const raw = JSON.stringify(body), ts = String(Date.now()), enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode('rk'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const d = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(raw + ts)))].map(x => x.toString(16).padStart(2, '0')).join('');
    const r = await worker.fetch(new Request('https://go.ishur.io/api/shir-webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Retell-Signature': `v=${ts},d=${d}` }, body: raw }), env, ctx);
    return { r, w: sheetWrites.find(x => x && x.event_type === 'call_result') };
  };
  const off = env0({ ['evsettings:' + TOK]: OFF });
  const a = await hit(off, tool());
  if (!a.w) { assert.fail('the call result was not written (status ' + a.r.status + ')'); }
  assert.equal(a.w.rsvp, 'מגיע'); assert.equal(a.w.party, '3', 'the number written on the record');
  assert.equal((await hit(off, tool(2))).w.party, '2', 'a number the guest said stays');
  assert.equal((await hit(env0({}), tool())).w.party, '__keep__', 'the question on: as before');
});
test('the approval to stop asking is an entry on the consent proof page, with the warning the client saw; the tiles of the terms consent do not move', async () => {
  const env = env0({});
  const before0 = (await post(env, '/api/consent-proof', { admin_key: 'k', token: TOK })).body;
  assert.equal(before0.ok, true);
  const off = await post(env, '/api/event-settings', { token: TOK, settings: { ask_seats: false }, seats_off: { ticked: true, text: SEATS_OFF.approve } });
  assert.equal(off.status, 200);
  const j = (await post(env, '/api/consent-proof', { admin_key: 'k', token: TOK })).body;
  const rec = j.records.find(r => r.kind === 'seats_off');
  assert.ok(rec, 'the record is in the chain the proof page reads'); assert.equal(rec.verified, true); assert.equal(rec.ticked, true);
  assert.equal(rec.sentence.text, SEATS_OFF.approve); assert.equal(j.chain_ok, true);
  assert.deepEqual([j.purchase, j.setup, j.board, j.status], [before0.purchase, before0.setup, before0.board, before0.status], 'it is not a terms consent');
  const h = (await post(env, '/api/consent-proof', { admin_key: 'k', token: TOK, format: 'html' })).body.html;
  assert.match(h, /אישור הלקוח: להפסיק לשאול את האורחים/); assert.ok(h.includes(SEATS_OFF.approve)); assert.match(h, /האזהרה שהוצגה לפני הסימון/); assert.match(h, /לא מומלץ/);
  assert.ok(!/>seats_off</.test(h), 'never the raw kind as a heading');
  await post(env, '/api/event-settings', { token: TOK, settings: { ask_seats: true } });
  const h2 = (await post(env, '/api/consent-proof', { admin_key: 'k', token: TOK, format: 'html' })).body.html;
  assert.match(h2, /השאלה &quot;כמה תהיו\?&quot; הופעלה מחדש/); assert.match(h2, /לא נדרש סימון/);
});
test('the live preview of an editor has its own budget: it can never use up the saves', async () => {
  const env = env0({ ['rl:evset:' + TOK]: '0' });
  for (let i = 0; i < 70; i++) { const r = await post(env, '/api/event-settings', { token: TOK, preview: { questions: { custom: { on: true, q: 'חניה?' } } } }); assert.equal(r.status, 200); }
  assert.equal((await post(env, '/api/event-settings', { token: TOK, settings: { gift_on_yes: false } })).status, 200, 'the save still goes through');
});

/* ── Shir ─────────────────────────────────────────────────────────────────── */
test('a real call carries ask_seats, the whole shuttle line and the own question\'s answers', () => {
  const s = { ask_seats: false, questions: { shuttle: { on: true, from: 'באר שבע, התחנה המרכזית, רציף 4', to: 'אולם הגן הקסום ברמת גן', time: '18:00', note: 'חזרה בשעה אחת בלילה מאותה נקודה' }, custom: { on: true, q: 'איזו מנה?', buttons: ['בשר', 'דג', 'צמחוני', 'טבעוני'] } } };
  const v = buildCallPayload({ kind: 'guest', phone: '0501113333', name: 'דנה', guest_id: 'G9', token: TOK, event_name: 'שוהם ושי', followups: shirFollowupVars(s) }, '+97233', {}).retell_llm_dynamic_variables;
  assert.equal(v.ask_seats, '', 'off: empty, never braces');
  assert.equal(v.custom_options, 'בשר, דג, צמחוני, טבעוני');
  assert.match(v.shuttle_details, /חזרה בשעה אחת בלילה מאותה נקודה$/, 'not cut at 140');
  assert.match(v.followup_questions, /שאלה של בעלי השמחה: איזו מנה\? \(התשובות האפשריות: בשר, דג, צמחוני, טבעוני\)/);
  const on = buildCallPayload({ kind: 'guest', phone: '0501113333', name: 'דנה', guest_id: 'G9', token: TOK, followups: shirFollowupVars({}) }, '+97233', {}).retell_llm_dynamic_variables;
  assert.equal(on.ask_seats, 'כן'); assert.equal(on.custom_options, '');
  const none = buildCallPayload({ kind: 'guest', phone: '0501113333', name: 'דנה', guest_id: 'G9', token: TOK }, '+97233', {}).retell_llm_dynamic_variables;
  assert.equal(none.ask_seats, '', 'always present'); assert.ok(!JSON.stringify(none).includes('{{'));
});

/* ── one send row ─────────────────────────────────────────────────────────── */
test('send keys: every row of the board has a kind; anything else is refused', async () => {
  assert.deepEqual(SEND_KEYS.map(k => sendKind(k).kind), ['wave', 'wave', 'wave', 'call', 'call', 'call', 'day', 'thanks']);
  assert.equal(sendKind('calls_r3').kind, 'call'); assert.equal(sendKind('nope'), null);
  assert.equal((await preview(env0({}), 'nope')).status, 400);
});
test('invite / reminder / extra: the house template with the event\'s details, its footer and its three answer buttons; without the name when the event sends without', async () => {
  plan = ''; artwork = '';
  const env = env0({});
  for (const k of ['invite', 'reminder', 'extra']) {
    const r = (await preview(env, k)).body;
    assert.equal(r.ok, true, k); assert.equal(r.kind, 'wave'); assert.equal(r.messages.length, 1, 'exactly and only that send');
    const m = r.messages[0];
    assert.equal(m.text, 'שלום דנה! הוזמנתם לחתונה של שוהם ושי ב-01.01.2099 בשעה 19:30, הגן הקסום, רמת גן. תגיעו?', k);
    assert.deepEqual(m.buttons, ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע']); assert.deepEqual(m.button_kinds, ['reply', 'reply', 'reply']); assert.equal(m.footer, 'נשלח ע"י ishur.io');
    assert.deepEqual(r.notes, [], 'an invitation carries no gift link and no table');
  }
  const noName = (await preview(env0({ ['evsettings:' + TOK]: JSON.stringify({ guest_name: false }) }), 'invite')).body.messages[0];
  assert.match(noName.text, /^שלום אורח יקר! הוזמנתם/, 'the neutral word when there is no approved copy');
  const twin = (await preview(env0({ ['evsettings:' + TOK]: JSON.stringify({ guest_name: false }), 'tmplanon:hazmana_ishur': 'hazmana_ishur_anon' }), 'invite')).body.messages[0];
  assert.match(twin.text, /^שלום! הוזמנתם לחתונה של שוהם ושי/, 'the no-name copy when Meta approved it');
});
test('invite: the client\'s approved wording and buttons on wave 1 only; the chosen style; the two-button twin of a yes/no event; the picture header', async () => {
  const custom = { ['customtmpl:' + TOK]: JSON.stringify({ name: 'ishur_c_c1c5fcf5_1', status: 'APPROVED', text: 'משפחה יקרה, מחכים לכם בשמחה שלנו!', header: 'NONE' }) };
  const c = (await preview(env0(custom), 'invite')).body;
  assert.equal(c.messages[0].text, 'משפחה יקרה, מחכים לכם בשמחה שלנו!'); assert.deepEqual(c.messages[0].buttons, ['מגיע לכותל', 'מגיע למסעדה', 'לא מגיע/ה']);
  assert.match((await preview(env0(custom), 'reminder')).body.messages[0].text, /^שלום דנה! הוזמנתם/, 'the reminder is the house wording');
  const pending = (await preview(env0({ ['customtmpl:' + TOK]: JSON.stringify({ name: 'ishur_c_c1c5fcf5_1', status: 'PENDING', text: 'x' }) }), 'invite')).body;
  assert.match(pending.messages[0].text, /^שלום דנה! הוזמנתם/, 'a wording Meta has not approved is not shown as what goes out');
  const st = (await preview(env0({ ['invstyle:' + TOK]: 'serious', 'stmplok:hazmana_ishur_serious': '1' }), 'invite')).body;
  assert.match(st.messages[0].text, /^שלום דנה,\nאנו מתכבדים להזמינכם לחתונה של שוהם ושי/);
  const yn = (await preview(env0({ ['yesno:' + TOK]: '1', 'tmplyn:hazmana_ishur': 'hazmana_ishur_yn' }), 'invite')).body;
  assert.deepEqual(yn.messages[0].buttons, ['מגיע/ה', 'לא מגיע/ה']);
  artwork = 'https://go.ishur.io/img/pub123';
  const img = (await preview(env0({ invitetmpl_img: 'hazmana_ishur_img_u' }), 'invite')).body;
  assert.equal(img.messages[0].image, 'https://go.ishur.io/img/pub123'); assert.equal(img.template, 'hazmana_ishur_img_u');
  assert.equal((await preview(env0({ invitetmpl_img: 'hazmana_ishur_img_u' }), 'reminder')).body.messages[0].image, '', 'the picture rides on the first wave only');
  artwork = '';
  const bm = (await preview(env0({ ['btnmap:' + TOK]: JSON.stringify(MAP) }), 'invite')).body;
  assert.match(bm.messages[0].text, /^שלום דנה! הוזמנתם/, 'a team-set button map does not change what the wave sends');
  assert.equal(bm.alt.text, 'שלום דנה, בר המצווה של יונתן: לאן תגיעו?', 'the event\'s own-buttons message rides beside it'); assert.deepEqual(bm.alt.buttons, ['מגיע לכותל', 'מגיע למסעדה', 'לא מגיע/ה']);
  assert.equal((await preview(env0({ ['btnmap:' + TOK]: JSON.stringify(MAP) }), 'reminder')).body.alt, undefined);
  assert.equal(c.alt, undefined, 'the client\'s own approved wording already carries its buttons');
});
test('the wave\'s preview is the template the real wave sends: same name, same parameters, same header', async () => {
  const run = async (store, wave, art) => {
    artwork = art || ''; guestRsvp = '';
    const env = env0(store); sent = [];
    const snap = snapshot(), ev = snap.events.values[0];
    const res = await _sendWave(env, ev, TOK, snap.guests.values.slice(0, 1), { key: wave, col: 38 + wave }, false, { left: 25 });
    const msg = sent.find(s => s.type === 'template');
    assert.ok(msg, 'the wave sent a template (' + JSON.stringify(res) + ')');
    const comp = t => (msg.template.components || []).find(c => c.type === t) || {};
    const real = { name: msg.template.name, params: (comp('body').parameters || []).map(p => p.text), image: (((comp('header').parameters || [])[0] || {}).image || {}).link || '' };
    const pv = await waveTemplate(env0(store), TOK, ev, wave, { customTemplateFor: async (e, t) => { try { const r = JSON.parse(await e.RATE.get('customtmpl:' + t)); return r && r.status === 'APPROVED' ? r : null; } catch { return null; } }, heDate: s => s.split('-').reverse().join('.') });
    assert.equal(pv.template, real.name, 'template of wave ' + wave);
    assert.deepEqual(pv.params, real.params, 'parameters of wave ' + wave);
    assert.equal(pv.media.image, real.image, 'header image of wave ' + wave);
    artwork = '';
  };
  await run({}, 1); await run({}, 2); await run({}, 3);
  await run({ invitetmpl: 'hazmana_ishur_v2' }, 1);
  await run({ ['invstyle:' + TOK]: 'serious', 'stmplok:hazmana_ishur_serious': '1' }, 1);
  await run({ ['yesno:' + TOK]: '1', 'tmplyn:hazmana_ishur': 'hazmana_ishur_yn' }, 2);
  await run({ invitetmpl_img: 'hazmana_ishur_img_u' }, 1, 'https://go.ishur.io/img/pub123');
  await run({ invitetmpl_img: 'hazmana_ishur_img_u' }, 2, 'https://go.ishur.io/img/pub123');
  await run({ ['customtmpl:' + TOK]: JSON.stringify({ name: 'ishur_c_c1c5fcf5_1', status: 'APPROVED', text: 'x', header: 'NONE' }) }, 1);
});
test('event_day: the day-before and event-morning messages; the note says whether the gift link and the table number are in', async () => {
  plan = ''; seatedTable = '';
  const bare = (await preview(env0({}), 'event_day')).body;
  assert.equal(bare.ok, true); assert.equal(bare.kind, 'day'); assert.ok(bare.messages.length >= 1); assert.ok(bare.messages.every(m => m.key === 'daybefore' || m.key === 'eventday'));
  assert.deepEqual(bare.notes, [{ key: 'gift', on: false }, { key: 'table', on: false }]);
  assert.match(bare.messages[0].text, /דנה/);
  seatedTable = '5';
  const full = (await preview(env0({ ['giftlinks:' + TOK]: JSON.stringify({ on: true, bit: BIT, paybox: '' }) }), 'event_day')).body;
  assert.deepEqual(full.notes, [{ key: 'gift', on: true }, { key: 'table', on: true }]);
  seatedTable = '';
  const off = (await preview(env0({ ['giftlinks:' + TOK]: JSON.stringify({ on: false, bit: BIT, paybox: '' }) }), 'event_day')).body;
  assert.deepEqual(off.notes[0], { key: 'gift', on: false }, 'links saved but switched off');
});
test('day_after: the thank-you with the gift button only when links are active and the switch is on; not in the basic plan', async () => {
  plan = '';
  const gl = { ['giftlinks:' + TOK]: JSON.stringify({ on: true, bit: BIT, paybox: '' }), 'tmplok:ishur_toda_matana_v3': '1' };
  const none = (await preview(env0({}), 'day_after')).body;
  assert.equal(none.kind, 'thanks'); assert.equal(none.messages.length, 1); assert.deepEqual(none.notes, [{ key: 'gift', on: false }]);
  assert.match(none.messages[0].text, /^תודה דנה/);
  const withGift = (await preview(env0(gl), 'day_after')).body;
  assert.deepEqual(withGift.notes, [{ key: 'gift', on: true }]); assert.deepEqual(withGift.messages[0].button_kinds, ['link'], 'the gift button is a link');
  const sw = (await preview(env0({ ...gl, ['evsettings:' + TOK]: JSON.stringify({ gift_on_thanks: false }) }), 'day_after')).body;
  assert.deepEqual(sw.notes, [{ key: 'gift', on: false }], 'the client turned the gift off in the thank-you');
  plan = 'בסיס';
  const basic = (await preview(env0({}), 'day_after')).body;
  assert.equal(basic.messages.length, 0); assert.equal(basic.why, 'not-in-plan'); assert.deepEqual(basic.notes, []);
  plan = '';
});
test('call rounds: Shir\'s real first sentence and what she is told to ask; "how many" only when the event asks it; the older bus question is there once', async () => {
  for (const k of ['calls', 'calls_r2', 'calls2']) {
    const r = (await preview(env0({}), k)).body;
    assert.equal(r.kind, 'call', k); assert.deepEqual(r.messages, []);
    assert.match(r.call.opening, /מדברת שיר/); assert.match(r.call.opening, /בשם שוהם ושי/); assert.match(r.call.opening, /חתונה/);
    assert.deepEqual(r.call.asks, [{ key: 'seats', text: '' }]);
  }
  const q = { ask_seats: false, questions: { shuttle: { on: true, from: 'באר שבע', to: 'האולם', time: '18:00' }, food: { on: true }, custom: { on: true, q: 'תצטרכו חניה?', buttons: ['כן', 'לא'] } } };
  const c = (await preview(env0({ ['evsettings:' + TOK]: JSON.stringify(q) }), 'calls')).body.call;
  assert.equal(c.ask_seats, false);
  assert.deepEqual(c.asks.map(a => a.key), ['shuttle', 'food', 'custom']);
  assert.match(c.asks[0].text, /מבאר שבע להאולם, יציאה משוערת 18:00/); assert.match(c.asks[2].text, /תצטרכו חניה\? \(התשובות האפשריות: כן, לא\)/);
  const bus = (await preview(env0({ ['extraq:' + TOK]: JSON.stringify({ id: 'bus', label: 'הסעה מבאר שבע', q: 'תרצו להצטרף?', yes: 'כן', no: 'לא' }), ['evsettings:' + TOK]: JSON.stringify({ questions: { food: { on: true } } }) }), 'calls')).body.call;
  assert.deepEqual(bus.asks.map(a => a.key), ['seats', 'shuttle', 'food'], 'the older question is the shuttle question, asked once');
  assert.equal(callPreview([], {}).asks.length, 1);
});
test('a bubble keeps the header and tells a link button from an answer button', () => {
  const b = bubbleOf({ body: 'שלום {{1}}', header: 'ל{{2}}', header_format: 'TEXT', buttons: ['ניווט', 'מגיע'], btypes: ['URL', 'QUICK_REPLY'] }, ['דנה', 'חתונה']);
  assert.equal(b.header, 'לחתונה'); assert.deepEqual(b.button_kinds, ['link', 'reply']); assert.equal(bubbleOf(null, []), null);
});
test('the whole preview is unchanged for the board\'s older call (no send key)', async () => {
  const r = (await preview(env0({}))).body;
  assert.equal(r.ok, true); assert.ok(Array.isArray(r.messages)); assert.ok(r.replies && r.replies.ask_party); assert.equal(r.send, undefined);
});

/* ── own question / shuttle (the editor's three states) ───────────────────── */
test('own question: no answers or one → free text; two or three → reply buttons; four to six → a list; the shuttle question carries from / to / time / note', () => {
  const q = b => questionMessage('custom', { questions: { custom: { on: true, q: 'איזו מנה?', buttons: b } } });
  assert.match(q([]).text, /אפשר לענות כאן בהודעה/); assert.match(q(['אחד']).text, /אפשר לענות כאן בהודעה/);
  assert.equal(q(['א', 'ב']).kind, 'buttons'); assert.equal(q(['א', 'ב', 'ג']).buttons.length, 3);
  for (const n4 of [4, 5, 6]) { const m = q(['א', 'ב', 'ג', 'ד', 'ה', 'ו'].slice(0, n4)); assert.equal(m.kind, 'list'); assert.equal(m.rows.length, n4); }
  const sh = questionMessage('shuttle', { questions: { shuttle: { on: true, from: 'חיפה', to: 'אולם הגן', time: '17:30', note: 'איסוף ממרכז חורב' } } });
  assert.equal(sh.text, '🚌 יש הסעה לאירוע: מחיפה לאולם הגן, יציאה משוערת 17:30. איסוף ממרכז חורב\nתרצו להצטרף?');
});

/* ── the answers log ──────────────────────────────────────────────────────── */
test('answers log: the board\'s parts (choices with phrases, each guest\'s choice) and the event\'s wording mode ride with the rows', async () => {
  const deps = { adminKeyOk: async (e, k) => k === 'k', auditQuery: async () => [], okJson: o => new Response(JSON.stringify(o)), deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }), isAdmin: (e, k) => k === 'k', readSnapshot: async () => snapshot(), ilDate: () => day, normPhone: p => p, logEvent: async () => {}, writeAnswer: async () => true };
  const call = async env => (await handleAnswersLog(new Request('https://x/api/answers-log', { method: 'POST', body: JSON.stringify({ admin_key: 'k', token: TOK }) }), env, '', deps)).json();
  guestRsvp = 'מגיע';
  const env = { RATE: kv({ ['btnmap:' + TOK]: JSON.stringify(MAP), ['terms:' + TOK]: 'legacy' }) };
  await env.RATE.put(`bpart:${TOK}:G9`, '{}', { metadata: { p: 'kotel', r: 'מגיע' } });
  const j = await call(env);
  assert.equal(j.ok, true); assert.equal(j.board.terms, 'legacy');
  assert.equal(j.board.parts.choices.find(c => c.id === 'kotel').phrase, 'מגיעים לכותל'); assert.equal(j.board.parts.answers.G9, 'kotel');
  const plain = await call({ RATE: kv({}) });
  assert.equal(plain.board.parts, null); assert.equal(plain.board.terms, '');
  guestRsvp = '';
  const page = fs.readFileSync(new URL('../../answers.html', import.meta.url), 'utf8');
  assert.match(page, /assets\/terms\.js/); assert.match(page, /assets\/custom-buttons\.js/); assert.match(page, /IshurChoices\.statusText\(BOARD/);
  assert.ok(!/p-none">מתלבטים</.test(page) && !/p-maybe">אולי</.test(page), 'no status word is written past the terms layer');
});

/* ── Shir's prompt change (prepared, never applied from here) ─────────────── */
test('shir-ask-seats: the planned change appends the block once, reads only variables a call really carries, and adds the three answer fields the worker reads', async () => {
  const { planChange, MARK, BLOCK, TOOL_PARAMS } = await import('../scripts/shir-ask-seats.mjs');
  const llm = { general_prompt: 'את שיר.\n"כן" → "מעולה! כמה תהיו?"\n', general_tools: [{ type: 'custom', name: 'record_rsvp_outcome', parameters: { type: 'object', properties: { outcome: { type: 'string' }, party_size: { type: 'integer' } }, required: ['outcome'] } }] };
  const a = planChange(llm);
  assert.ok(a.patch.general_prompt.startsWith('את שיר.\n"כן" → "מעולה! כמה תהיו?"'), 'the live prompt is kept whole'); assert.ok(a.patch.general_prompt.includes(MARK));
  assert.deepEqual(Object.keys(a.patch.general_tools[0].parameters.properties), ['outcome', 'party_size', 'shuttle', 'food', 'custom_answer']);
  assert.deepEqual(a.patch.general_tools[0].parameters.required, ['outcome'], 'nothing becomes required');
  const again = planChange({ ...llm, ...a.patch });
  assert.deepEqual(again.patch, {}, 'a second run changes nothing');
  /* every {{variable}} in the block is one the dialer sends, so Shir never reads braces */
  const sent = Object.keys(buildCallPayload({ kind: 'guest', phone: '0501113333', name: 'דנה', guest_id: 'G9', token: TOK }, '+97233', {}).retell_llm_dynamic_variables);
  const used = [...new Set([...BLOCK.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]))];
  assert.ok(used.includes('ask_seats') && used.includes('custom_options') && used.includes('shuttle_details'));
  assert.deepEqual(used.filter(v => !sent.includes(v)), [], 'no variable the worker does not send');
  /* and the fields it asks Shir to send are the ones the webhook reads */
  const src = fs.readFileSync(new URL('../event-settings.js', import.meta.url), 'utf8');
  for (const k of Object.keys(TOOL_PARAMS)) assert.ok(new RegExp('src\\.' + k + '\\b').test(src), k);
  assert.equal(planChange({ general_prompt: 'x', general_tools: [] }).patch.general_tools, undefined);
});

/* ── after the review: the three places the switch also has to reach ──────── */
test('seats off after a count reminder was armed: the reminder is dropped, never sent', async t => {
  const { _drainPartyNudges } = await import('../index.js');
  /* a weekday noon in Israel, three hours after the guest said yes (the send window is open, the first reminder is due) */
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-01T10:00:00Z').getTime() });
  const armed = JSON.stringify({ at: Date.now() - 3 * 3600e3, phone: PHONE, ch: 'guests', token: TOK, nudges: 0 });
  guestRsvp = 'מגיע';
  const off = env0({ 'awaitparty:G9': armed, ['evsettings:' + TOK]: OFF });
  sent = [];
  const r = await _drainPartyNudges(off);
  assert.equal(r.sent, 0, JSON.stringify(r)); assert.equal(toGuest().length, 0, 'nothing is sent to the guest'); assert.equal(off.RATE.peek('awaitparty:G9'), null, 'and the reminder is gone');
  const on = env0({ 'awaitparty:G9': armed });
  sent = [];
  const r2 = await _drainPartyNudges(on);
  assert.equal(r2.sent, 1, 'with the question on the reminder goes out as before: ' + JSON.stringify(r2)); assert.ok(toGuest().some(s => /כמה תגיעו/.test(bodyText(s))));
  guestRsvp = '';
});
test('seats off on the phone: a number Shir recorded mid-call is not replaced by the record\'s number when the end-of-call report arrives without one', async () => {
  const env = { ...env0({ ['evsettings:' + TOK]: OFF }), RETELL_KEY: 'rk' };
  const signed = async body => {
    const raw = JSON.stringify(body), ts = String(Date.now()), enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode('rk'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const d = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(raw + ts)))].map(x => x.toString(16).padStart(2, '0')).join('');
    return worker.fetch(new Request('https://go.ishur.io/api/shir-webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Retell-Signature': `v=${ts},d=${d}` }, body: raw }), env, ctx);
  };
  const call = { call_id: 'cEND1', metadata: { guest_id: 'G9', token: TOK, kind: 'guest', tries: 1 }, retell_llm_dynamic_variables: { party_size_invited: '3' } };
  sheetWrites = [];
  await signed({ name: 'record_rsvp_outcome', args: { outcome: 'מגיע', party_size: 4 }, call });
  assert.equal(sheetWrites.find(x => x && x.event_type === 'call_result').party, '4');
  sheetWrites = [];
  await signed({ event: 'call_analyzed', call: { ...call, call_status: 'ended', disconnection_reason: 'agent_hangup', start_timestamp: Date.now() - 60000, end_timestamp: Date.now(), call_analysis: { custom_analysis_data: { outcome: 'מגיע' } } } });
  const late = sheetWrites.filter(x => x && x.event_type === 'call_result');
  assert.ok(late.every(w => w.party !== '3'), 'the end-of-call report never writes the invited number over the 4: ' + JSON.stringify(late.map(w => w.party)));
});
test('the shuttle section\'s question line is built from from / to / time / note; the call preview says whether Shir\'s prompt already reads ask_seats', async () => {
  const { moduleDefs } = await import('../board-modules.js');
  const s = { questions: { shuttle: { on: true, from: 'חיפה', to: 'אולם הגן', time: '17:30' } } };
  assert.equal(moduleDefs(s, null)[0].q, 'מחיפה לאולם הגן, יציאה משוערת 17:30');
  assert.equal(moduleDefs({ questions: { shuttle: { on: true, details: 'מחיפה ב-17:00' } } }, null)[0].q, 'מחיפה ב-17:00', 'the older single line still reads');
  const st = (await post(env0({ ['evsettings:' + TOK]: JSON.stringify(s) }), '/api/event-settings', { token: TOK })).body;
  assert.equal(st.shuttle_line, 'מחיפה לאולם הגן, יציאה משוערת 17:30');
  assert.equal((await preview(env0({ ['evsettings:' + TOK]: OFF }), 'calls')).body.call.prompt_ready, false, 'not yet: the board must not say Shir stopped asking');
  assert.equal((await preview(env0({ ['evsettings:' + TOK]: OFF, 'cfg:shir_after_yes': '1' }), 'calls')).body.call.prompt_ready, true);
  const { planChange } = await import('../scripts/shir-ask-seats.mjs');
  assert.ok(planChange({ general_prompt: 'x', general_tools: [{ name: 'record_rsvp_outcome', parameters: { type: 'object', properties: {}, required: ['outcome', 'party_size'] } }] }).notes.some(n => /WARNING: party_size is REQUIRED/.test(n)));
});
