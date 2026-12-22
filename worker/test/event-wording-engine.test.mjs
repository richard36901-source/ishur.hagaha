// node --test worker/test/event-wording-engine.test.mjs — the event's own wording through the REAL send engine
// (index.js sendWave, Richard 22/12/2026). What reaches Meta's /messages door for a reminder wave: the own wording with
// no body values once approved; the older sign-off copy with its six values when there is no approved own wording (the
// events that already have one keep sending exactly what they sent); the house reminder when Meta refuses the own one.
// Nothing here sends a real message. All names are invented.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { _sendWave } from '../index.js';
import { withAccepted } from '../consent.js';
import * as W from '../event-wording.js';
import * as ER from '../event-reminder.js';

const N6673 = '1107514695777584';
const TOK = 'd2d6fcf5-0000-4000-8000-0000000000ee';
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const tiers = JSON.stringify({ tier: 'TIER_250', numbers: [{ id: N6673, tier: 'TIER_250' }] });
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, { v: String(v) }]));
  return { m, get: async k => (m.has(k) ? m.get(k).v : null), put: async (k, v, o = {}) => { m.set(k, { v: String(v), meta: o.metadata }); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
const OWN = W.nameFor(TOK, 'reminder', 1), SIGN = ER.tmplNameFor(TOK, 1);
const TEXT = 'שלום! הוזמנתם לחתונה של דנה ויואב.\n\nנשמח לדעת אם תגיעו\nמשפחת ישראלי';
let realFetch, sent = [], refuse = new Set();
function snapshot() {
  const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = 'לקוח'; ev[5] = 'חתונה'; ev[6] = '2099-01-01'; ev[7] = 'כן'; ev[34] = 'דנה ויואב'; ev[8] = '100'; ev[36] = '19:30'; ev[37] = 'חיפה'; ev[38] = 'אולם הדוגמה';
  const g = Array(31).fill(''); g[28] = TOK; g[2] = 'G1'; g[3] = 'רותם'; g[4] = '0501114444'; g[5] = '2';
  return { events: { values: [ev] }, guests: { values: [g] } };
}
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url), json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
    if (u === 'https://hook.test/status') return json(snapshot());
    if (u === 'https://hook.test/events') return json({});
    if (/graph\.facebook\.com\/v21\.0\/\d+\/messages$/.test(u)) {
      const b = JSON.parse(init.body); sent.push(b);
      if (b.type === 'template' && refuse.has(b.template.name)) return json({ error: { code: 132001, message: 'Template name does not exist in the translation' } }, 404);
      return json({ messages: [{ id: 'wamid.' + sent.length }] });
    }
    if (/message_templates/.test(u)) { const name = decodeURIComponent((u.match(/name=([^&]+)/) || [])[1] || ''); return json({ data: [{ name, status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'x {{1}} {{2}} {{3}} {{4}} {{5}} {{6}}' }] }] }); }
    return json({});
  };
});
after(() => { globalThis.fetch = realFetch; });
const env0 = (store = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', WA_PHONE_ID_GUESTS: N6673, WA_TOKEN_GUESTS: 't', WA_VERIFY: 'v', HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events',
  RATE: kv(withAccepted({ 'wa:cap': tiers, [`gsend:${N6673}:${day}`]: '3', ['token:' + TOK]: JSON.stringify({ phone: '972521234567', name: 'לקוח', clientId: 'c1' }), ...store })) });
const ownRec = (o = {}) => JSON.stringify({ kind: 'reminder', n: 1, name: OWN, base: 'hazmana_ishur', text: TEXT, body: TEXT, footer: W.HOUSE_FOOTER, buttons: ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'], want: 'UTILITY', category: 'UTILITY', status: 'APPROVED', id: '900', ...o });
/* a sign-off record of the shape the events of 21/12 hold: no field of the new mechanism */
const signRec = JSON.stringify({ n: 1, name: SIGN, base: 'hazmana_ishur', signoff: 'נתראה\nמשפחת ישראלי', status: 'APPROVED', id: '111' });
async function run(store, wave) {
  sent = []; const env = env0(store), snap = snapshot();
  const res = await _sendWave(env, snap.events.values[0], TOK, snap.guests.values, { key: wave, col: 38 + wave }, false, { left: 25 });
  return { res, env, tmpl: sent.filter(s => s.type === 'template').map(s => ({ name: s.template.name, params: (((s.template.components || []).find(c => c.type === 'body') || {}).parameters || []).map(p => p.text) })) };
}

test('an event with only the approved sign-off copy sends exactly what it sent before: its name, six values', async () => {
  for (const wave of [2, 4]) {
    const r = await run({ [ER.KEY(TOK)]: signRec }, wave);
    assert.equal(r.tmpl.length, 1, JSON.stringify(r.res)); assert.equal(r.tmpl[0].name, SIGN, 'wave ' + wave);
    assert.deepEqual(r.tmpl[0].params.slice(0, 3), ['רותם', 'חתונה', 'דנה ויואב']); assert.equal(r.tmpl[0].params.length, 6);
  }
});

test('a wording that waits at Meta, or was refused, changes nothing: the sign-off copy, or the house reminder, goes out', async () => {
  for (const status of ['PENDING', 'REJECTED', 'REPLACED']) {
    const a = await run({ [ER.KEY(TOK)]: signRec, [W.KEY(TOK, 'reminder')]: ownRec({ status }) }, 2);
    assert.equal(a.tmpl[0].name, SIGN, status); assert.equal(a.tmpl[0].params.length, 6);
    const b = await run({ [W.KEY(TOK, 'reminder')]: ownRec({ status }) }, 2);
    assert.equal(b.tmpl[0].name, 'hazmana_ishur', status); assert.equal(b.tmpl[0].params.length, 6);
  }
});

test('the approved own wording goes out as it is, with no body values, on both reminder waves; never on the invitation or the extra send', async () => {
  for (const wave of [2, 4]) {
    const r = await run({ [W.KEY(TOK, 'reminder')]: ownRec(), [ER.KEY(TOK)]: signRec }, wave);
    assert.equal(r.tmpl.length, 1); assert.deepEqual(r.tmpl[0], { name: OWN, params: [] }, 'wave ' + wave);
  }
  for (const wave of [1, 3]) {
    const r = await run({ [W.KEY(TOK, 'reminder')]: ownRec() }, wave);
    assert.equal(r.tmpl[0].name, 'hazmana_ishur', 'wave ' + wave); assert.equal(r.tmpl[0].params.length, 6);
  }
  const x = await run({ [W.KEY(TOK, 'extra')]: ownRec({ kind: 'extra', name: W.nameFor(TOK, 'extra', 1) }) }, 3);
  assert.deepEqual(x.tmpl[0], { name: W.nameFor(TOK, 'extra', 1), params: [] });
});

test('Meta refuses the own wording at the door: the same guest gets the sign-off copy (or the house reminder) at once', async () => {
  refuse = new Set([OWN]);
  try {
    const a = await run({ [W.KEY(TOK, 'reminder')]: ownRec(), [ER.KEY(TOK)]: signRec }, 2);
    assert.deepEqual(a.tmpl.map(t => t.name), [OWN, SIGN]); assert.equal(a.tmpl[1].params.length, 6);
    const b = await run({ [W.KEY(TOK, 'reminder')]: ownRec() }, 2);
    assert.deepEqual(b.tmpl.map(t => t.name), [OWN, 'hazmana_ishur']); assert.equal(b.tmpl[1].params.length, 6);
    refuse = new Set([OWN, SIGN]);
    const c = await run({ [W.KEY(TOK, 'reminder')]: ownRec(), [ER.KEY(TOK)]: signRec }, 2);
    assert.deepEqual(c.tmpl.map(t => t.name), [OWN, SIGN, 'hazmana_ishur'], 'both copies refused: the house reminder');
  } finally { refuse = new Set(); }
});

test('a yes/no event: the own wording was made on the three-button base, so the two-button twin goes out, not the own wording', async () => {
  const r = await run({ [W.KEY(TOK, 'reminder')]: ownRec(), ['yesno:' + TOK]: '1', 'tmplyn:hazmana_ishur': 'hazmana_ishur_yn' }, 2);
  assert.equal(r.tmpl[0].name, 'hazmana_ishur_yn'); assert.equal(r.tmpl[0].params.length, 6);
  const own2 = await run({ [W.KEY(TOK, 'reminder')]: ownRec({ base: 'hazmana_ishur_yn' }), ['yesno:' + TOK]: '1', 'tmplyn:hazmana_ishur': 'hazmana_ishur_yn' }, 2);
  assert.deepEqual(own2.tmpl[0], { name: OWN, params: [] }, 'made on the twin: it goes');
});
