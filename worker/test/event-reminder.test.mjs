// node --test worker/test/event-reminder.test.mjs — an event's own reminder wording (Richard 21/12, event-reminder.js).
// The house reminder + the client's sign-off, as the event's own Meta template. Used on the reminder waves (2 and 4) only
// once Meta approved it; pending / rejected / a different base / a yes-no twin → the house reminder, never a held wave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ER from '../event-reminder.js';
import { waveTemplate, wavePreview, sendKind } from '../send-preview.js';
import { nameFamily, decideGuestName } from '../guest-name.js';
import { msgTypeOf } from '../template-stats.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); } };
}
const TOKEN = 'abcdef12-0000-4000-8000-000000000001';
const SIGN = 'נתראה בשמחות\nמשפחת ישראלי';   /* invented names */
const HOUSE = { name: 'hazmana_ishur_v2', category: 'MARKETING', language: 'he', components: [
  { type: 'BODY', text: 'שלום {{1}}! הוזמנתם ל{{2}} של {{3}}.\n\nבתאריך {{4}}\nבשעה {{5}}\n{{6}}\n\nנשמח לדעת אם תגיעו:', example: { body_text: [['דנה', 'חתונה', 'נועה ועידו', '01.01.2027', '19:30', 'אולם, עיר']] } },
  { type: 'FOOTER', text: 'נשלח ע"י ishur.io' },
  { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'מגיע/ה' }, { type: 'QUICK_REPLY', text: 'לא מגיע/ה' }, { type: 'QUICK_REPLY', text: 'עדיין לא ידוע' }] }] };
const REC = (o = {}) => ({ n: 1, name: ER.tmplNameFor(TOKEN, 1), base: 'hazmana_ishur_v2', signoff: SIGN, body: HOUSE.components[0].text + '\n\n' + SIGN, footer: 'נשלח ע"י ishur.io', buttons: ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'], status: 'APPROVED', id: '111', ...o });
const EV = (() => { const r = []; r[1] = TOKEN; r[5] = 'בר מצווה'; r[6] = '2027-03-01'; r[34] = 'דן ורות ישראלי'; r[36] = '19:00'; r[37] = 'חיפה'; r[38] = 'אולם הדוגמה'; return r; })();
const env = store => ({ RATE: kv({ invitetmpl: 'hazmana_ishur_v2', ...store }), WA_TOKEN_GUESTS: 't' });
const D = { eventReminderFor: ER.eventReminderFor, heDate: s => s.split('-').reverse().join('.') };

test('the name stays in the invitation family: guest name first, counted as a reminder', () => {
  const n = ER.tmplNameFor(TOKEN, 3);
  assert.equal(n, 'hazmana_ishur_ev_abcdef12_3');
  assert.ok(ER.EV_REMIND_RE.test(n));
  assert.equal(nameFamily(n), 'first');
  assert.deepEqual(decideGuestName({ name: n, params: ['רות', 'x'], on: false, twin: '' }), { action: 'neutral', name: n, params: ['אורח יקר', 'x'] });
  assert.equal(msgTypeOf(n, 2), 'reminder');
});

test('the sign-off: one or two lines, no variables', () => {
  assert.deepEqual(ER.cleanSignoff('  נתראה בשמחות \r\n\n  משפחת   ישראלי '), { signoff: SIGN });
  assert.equal(ER.cleanSignoff('').error, 'too-short');
  assert.equal(ER.cleanSignoff('א\nב\nג').error, 'too-many-lines');
  assert.equal(ER.cleanSignoff('שלום {{1}}').error, 'no-placeholders');
  assert.equal(ER.cleanSignoff('א'.repeat(121)).error, 'too-long');
});

test('the copy: the house body + the sign-off, the same variables, footer, buttons and category', () => {
  const b = ER.buildPayload(HOUSE, 'hazmana_ishur_ev_abcdef12_1', SIGN);
  const body = b.payload.components.find(c => c.type === 'BODY');
  assert.equal(body.text, HOUSE.components[0].text + '\n\n' + SIGN);
  assert.ok(body.text.endsWith('משפחת ישראלי'));
  assert.deepEqual(body.text.match(/\{\{\d\}\}/g), ['{{1}}', '{{2}}', '{{3}}', '{{4}}', '{{5}}', '{{6}}']);
  assert.equal(body.example.body_text[0].length, 6);
  assert.equal(b.payload.category, 'MARKETING'); assert.equal(b.payload.language, 'he');
  assert.deepEqual(b.payload.components.find(c => c.type === 'BUTTONS').buttons.map(x => x.text), ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע']);
  assert.equal(b.payload.components.find(c => c.type === 'FOOTER').text, 'נשלח ע"י ishur.io');
  assert.ok(!b.payload.components.some(c => c.type === 'HEADER'));
  /* a base that cannot be copied as is */
  assert.equal(ER.buildPayload({ ...HOUSE, components: [{ type: 'HEADER', format: 'IMAGE' }, ...HOUSE.components] }, 'x', SIGN).error, 'base-has-header');
  assert.equal(ER.buildPayload({ ...HOUSE, components: HOUSE.components.slice(0, 2) }, 'x', SIGN).error, 'base-buttons');
  /* a base without a stored example still gets one value per variable */
  const noEx = ER.buildPayload({ ...HOUSE, components: [{ type: 'BODY', text: HOUSE.components[0].text }, ...HOUSE.components.slice(1)] }, 'x', SIGN);
  assert.equal(noEx.payload.components[0].example.body_text[0].length, 6);
});

test('pick: approved, a reminder wave, the same base, no yes/no twin — else nothing', () => {
  const r = REC();
  assert.equal(ER.pickEventReminder(r, { wave: 2, chosen: 'hazmana_ishur_v2' }), r.name);
  assert.equal(ER.pickEventReminder(r, { wave: 4, chosen: 'hazmana_ishur_v2' }), r.name);
  assert.equal(ER.pickEventReminder(r, { wave: 1, chosen: 'hazmana_ishur_v2' }), '');
  assert.equal(ER.pickEventReminder(r, { wave: 3, chosen: 'hazmana_ishur_v2' }), '');
  assert.equal(ER.pickEventReminder(r, { wave: 2, chosen: 'hazmana_ishur_serious' }), '', 'the house template changed: its copy is stale');
  assert.equal(ER.pickEventReminder(r, { wave: 2, chosen: 'hazmana_ishur_v2', yesno: true }), '');
  for (const status of ['PENDING', 'REJECTED', 'FAILED', 'REPLACED', 'PAUSED', 'DISABLED']) assert.equal(ER.pickEventReminder(REC({ status }), { wave: 2, chosen: 'hazmana_ishur_v2' }), '', status);
  assert.equal(ER.pickEventReminder(null, { wave: 2, chosen: 'hazmana_ishur_v2' }), '');
  assert.equal(ER.pickEventReminder(REC({ name: 'ishur_c_abcdef12_1' }), { wave: 2, chosen: 'hazmana_ishur_v2' }), '', 'never a template of another family');
});

test('the preview follows the engine: waves 2 and 4 use the approved copy with the six values; waves 1 and 3 never', async () => {
  const e = env({ [ER.KEY(TOKEN)]: JSON.stringify(REC()) });
  for (const wave of [2, 4]) {
    const w = await waveTemplate(e, TOKEN, EV, wave, D);
    assert.equal(w.template, 'hazmana_ishur_ev_abcdef12_1'); assert.equal(w.src, 'event-reminder');
    assert.deepEqual(w.params, ['דנה', 'בר מצווה', 'דן ורות ישראלי', '01.03.2027', '19:00', 'אולם הדוגמה, חיפה']);
    assert.deepEqual(w.media, { image: '', video: '' });
  }
  for (const wave of [1, 3]) assert.equal((await waveTemplate(e, TOKEN, EV, wave, D)).template, 'hazmana_ishur_v2');
  assert.deepEqual(sendKind('reminder2'), { kind: 'wave', wave: 4 });
});

test('pending, rejected, no record, a yes/no twin: the house reminder, exactly as before', async () => {
  for (const store of [{}, { [ER.KEY(TOKEN)]: JSON.stringify(REC({ status: 'PENDING' })) }, { [ER.KEY(TOKEN)]: JSON.stringify(REC({ status: 'REJECTED' })) }, { [ER.KEY(TOKEN)]: 'not json' }]) {
    const w = await waveTemplate(env(store), TOKEN, EV, 2, D);
    assert.equal(w.template, 'hazmana_ishur_v2'); assert.equal(w.src, 'house');
  }
  const yn = await waveTemplate(env({ [ER.KEY(TOKEN)]: JSON.stringify(REC()), ['yesno:' + TOKEN]: '1', 'tmplyn:hazmana_ishur_v2': 'hazmana_ishur_v2_yn' }), TOKEN, EV, 2, D);
  assert.equal(yn.template, 'hazmana_ishur_v2_yn');
  /* a caller that does not pass the getter (older callers) is unchanged */
  assert.equal((await waveTemplate(env({ [ER.KEY(TOKEN)]: JSON.stringify(REC()) }), TOKEN, EV, 2, { heDate: D.heDate })).template, 'hazmana_ishur_v2');
});

test('the bubble ends with the sign-off; with the guest name off it opens with the neutral word', async () => {
  const e = env({ [ER.KEY(TOKEN)]: JSON.stringify(REC()) });
  const on = await wavePreview(e, TOKEN, EV, 2, { ...D, guestNameOn: true });
  assert.equal(on.template, 'hazmana_ishur_ev_abcdef12_1');
  assert.ok(on.message.text.startsWith('שלום דנה! הוזמנתם לבר מצווה של דן ורות ישראלי.'));
  assert.ok(on.message.text.endsWith('נתראה בשמחות\nמשפחת ישראלי'));
  assert.deepEqual(on.message.buttons, ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע']);
  const off = await wavePreview(e, TOKEN, EV, 2, { ...D, guestNameOn: false });
  assert.ok(off.message.text.startsWith('שלום אורח יקר!')); assert.ok(off.message.text.endsWith('משפחת ישראלי'));
});

test('submit: one template at Meta per sign-off, the record is PENDING, the base is read from Meta', async () => {
  const posts = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url), json = o => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } });
    if (init.method === 'POST') { posts.push(JSON.parse(init.body)); return json({ id: '900' + posts.length, status: 'PENDING', category: 'MARKETING' }); }
    if (/message_templates\?name=hazmana_ishur_v2/.test(u)) return json({ data: [HOUSE] });
    if (/^https:\/\/graph\.facebook\.com\/v21\.0\/9001\?/.test(u)) return json({ status: 'APPROVED', category: 'MARKETING' });
    return json({ data: [] });
  };
  const e = env({}), logs = [];
  const dry = await ER.submitEventReminder(e, TOKEN, SIGN, 'hazmana_ishur_v2', { fetchFn, dry: true });
  assert.ok(dry.ok && dry.dry && dry.payload.name === 'hazmana_ishur_ev_abcdef12_1'); assert.equal(posts.length, 0); assert.equal(await e.RATE.get(ER.KEY(TOKEN)), null);
  const a = await ER.submitEventReminder(e, TOKEN, SIGN, 'hazmana_ishur_v2', { fetchFn, logEvent: async (x, r) => { logs.push(r); } });
  assert.ok(a.ok); assert.equal(a.rec.status, 'PENDING'); assert.equal(a.rec.name, 'hazmana_ishur_ev_abcdef12_1'); assert.equal(a.rec.base, 'hazmana_ishur_v2'); assert.equal(posts.length, 1);
  assert.equal(await ER.eventReminderFor(e, TOKEN), null, 'pending is not used');
  const again = await ER.submitEventReminder(e, TOKEN, SIGN, 'hazmana_ishur_v2', { fetchFn });
  assert.ok(again.same); assert.equal(posts.length, 1, 'no second copy of the same sign-off');
  /* Meta approves: the cron flips the record, and from then the getter returns it */
  const notes = [];
  const out = await ER.checkEventReminders(e, { fetchFn, kvPrefix: async (x, p) => Object.fromEntries([...x.RATE.m].filter(([k]) => k.startsWith(p)).map(([k, v]) => [k.slice(p.length), v])), notify: async t => { notes.push(t); } });
  assert.equal(out.checked, 1); assert.equal((await ER.eventReminderFor(e, TOKEN)).name, 'hazmana_ishur_ev_abcdef12_1'); assert.equal(notes.length, 1);
  assert.equal((await ER.checkEventReminders(e, { fetchFn, kvPrefix: async () => ({ [TOKEN]: await e.RATE.get(ER.KEY(TOKEN)) }) })).checked, 0, 'only pending records are asked about');
  /* a new sign-off is a new template (n+1); a refused submit is FAILED and never used */
  const b = await ER.submitEventReminder(e, TOKEN, 'להתראות', 'hazmana_ishur_v2', { fetchFn });
  assert.equal(b.rec.name, 'hazmana_ishur_ev_abcdef12_2');
  const bad = await ER.submitEventReminder(env({}), TOKEN, SIGN, 'hazmana_ishur_v2', { fetchFn: async (u, i = {}) => new Response(JSON.stringify(i.method === 'POST' ? { error: { message: 'no' } } : { data: [HOUSE] })) });
  assert.equal(bad.ok, false); assert.equal(bad.rec.status, 'FAILED');
  assert.equal((await ER.submitEventReminder(env({}), TOKEN, SIGN, 'nope', { fetchFn })).why, 'base-not-found');
});

test('a template-level refusal from Meta is told apart from a guest-level one', () => {
  assert.ok(ER.isTemplateError('132001: template name does not exist')); assert.ok(ER.isTemplateError('(#132015) paused')); assert.ok(ER.isTemplateError('132000'));
  assert.ok(!ER.isTemplateError('131026: undeliverable')); assert.ok(!ER.isTemplateError('131049')); assert.ok(!ER.isTemplateError(''));
});

test('the engine: read once per run, both reminder waves, falls back to the house reminder when Meta refuses the copy', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /const evRemind = !wave\.std && isRemindWave\(wave\.key\) \? await eventReminderFor\(env, token\) : null;/);
  assert.match(src, /const evRem = evRemind && !evRemindOff && !custom && !ynTwin \? pickEventReminder\(evRemind, \{ wave: wave\.key, chosen: chosenTmpl \}\) : '';/);
  assert.match(src, /: evRem\s*\/\*[^*]*\*\/\s*\? await sendTemplate\(env, phone, evRem, \[name, occasion, hosts, date, time, venue\], '', 'he', 'guests', \{ occasion, wave: wave\.key, token, name \}\)/);
  assert.match(src, /if \(evRem && !res\.ok && !res\.held && !res\.permanent && isTemplateError\(res\.error \|\| res\.why\)\) \{\s*evRemindOff = true;[\s\S]{0,500}res = await sendTemplate\(env, phone, chosenTmpl, \[name, occasion, hosts, date, time, venue\]/);
  assert.match(src, /wavePreview\(env, tok, ev, sk\.wave, \{ tmplText, customTemplateFor, eventReminderFor, heDate, guestNameOn: gnOn \}\)/);
  assert.match(src, /opsJob\(env, 'checkCustomTemplates', async \(\) => \{[^\n]*checkEventReminders\(env, \{ kvPrefix, logEvent/);
});

test('through the real send door: Meta refusing the copy (132001 / 132015) comes back as a template error, not held and not permanent', async () => {
  const { sendTemplate, _resetBudgetMemory } = await import('../whatsapp.js');
  const realFetch = globalThis.fetch; const posts = [];
  try {
    for (const [code, message] of [[132001, 'Template name does not exist in the translation'], [132015, 'Template is paused'], [131026, 'Message undeliverable']]) {
      _resetBudgetMemory(); posts.length = 0;
      globalThis.fetch = async (url, init = {}) => {
        const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
        if (/\/messages$/.test(String(url)) && init.method === 'POST') { posts.push(JSON.parse(init.body)); return json({ error: { code, message } }, 400); }
        return json({});
      };
      const e = { RATE: kv({}), WA_PHONE_ID_GUESTS: 'A', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'tc', WA_PHONE_ID: 'C' };
      const res = await sendTemplate(e, '0521230000', 'hazmana_ishur_ev_abcdef12_1', ['רות', 'בר מצווה', 'דן ורות ישראלי', '01.03.2027', '19:00', 'אולם הדוגמה, חיפה'], '', 'he', 'guests', { occasion: 'בר מצווה', wave: 2, token: TOKEN, name: 'רות' });
      assert.equal(res.ok, false); assert.ok(posts.length >= 1); assert.equal(posts[0].template.name, 'hazmana_ishur_ev_abcdef12_1');
      assert.equal(posts[0].template.components.find(c => c.type === 'body').parameters.length, 6);
      assert.ok(!res.held && !res.permanent, 'the engine may retry this guest with the house reminder');
      assert.equal(ER.isTemplateError(res.error || res.why), code !== 131026, String(res.error));
    }
  } finally { globalThis.fetch = realFetch; }
});
