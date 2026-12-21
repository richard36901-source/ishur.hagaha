/* 21/12/2026 Richard: "לא צריך לעדכן לקוח בסטטוס שליחות בוואטסאפ, מי שרוצה נתונים יכנס לדשבורד".
   The switch cfg `client_status_wa` (client-status.js), default OFF: a WhatsApp to the client whose purpose is send / RSVP
   numbers does not go out. What is proven here, on the REAL daily engine with a fake KV, sheet and Meta (every send is
   counted at the Graph /messages call, not from the engine's own answer):
     · switch at its default / "off" / unreadable → the week-before report (ishur_doch) is not sent, not marked, not alerted
     · switch "on" → it goes out once, with the four numbers and the board link, and is marked
     · the old wrap-up ishur_syum (carries the numbers) follows the switch; ishur_syum_v3 (feedback request) does not
     · in the SAME switch-off run the other client messages still go out: the missing-list reminder, the upgrade offer
     · the planner (automations.js) does not plan a report the engine will not send
   Clock: Tue 03/11/2026 10:00 IL. Every name and number here is made up. */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { _runDailyEngine } from '../index.js';
import { _resetBudgetMemory } from '../whatsapp.js';
import { clientStatusOn, CLIENT_STATUS_KEY } from '../client-status.js';
import { SETTINGS, validateEdit, editableFor, withCfg, clearCfgMemo } from '../cfg.js';
import { handleAutomations } from '../automations.js';
import { buildDashboard } from '../dashboard.js';

const NOW = Date.parse('2026-11-03T08:00:00Z');   /* Tue 10:00 IL */
const TODAY = '2026-11-03', IN5 = '2026-11-08', YESTERDAY = '2026-11-02', IN12 = '2026-11-15';
const TOK = 'abcd1234-1111-4111-8111-111111111111';      /* the event 5 days ahead: the report's window */
const TOK_PEND = 'abcd1234-2222-4222-8222-222222222222'; /* paid yesterday, no list yet */
const TOK_UP = 'abcd1234-3333-4333-8333-333333333333';   /* בסיס, 12 days ahead, most guests silent */
const TOK_END = 'abcd1234-4444-4444-8444-444444444444';  /* ended yesterday */
const CLIENT = '972509999999', CLIENT_UP = '972508888888', CLIENT_END = '972507777777', CLIENT_PEND = '972506666666';
const ON = { [CLIENT_STATUS_KEY]: JSON.stringify({ value: 'on' }) };
const OFF = { [CLIENT_STATUS_KEY]: JSON.stringify({ value: 'off' }) };

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m,
    get: async (k, type) => { if (!m.has(k)) return null; const v = m.get(k); return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
function eventRow({ token = TOK, date = IN5, phone = '0509999999', plan = 'הכל כלול', owner = 'בדיקה אלף', hosts = 'דוגמה ובדיקה', wave1 = '2026-10-20' } = {}) {   /* a send date: the event is fully set up */
  const ev = new Array(50).fill('');
  ev[1] = token; ev[2] = owner; ev[3] = phone; ev[5] = 'חתונה'; ev[6] = date; ev[7] = 'כן';
  ev[31] = plan; ev[34] = hosts; ev[36] = '19:30'; ev[37] = 'עיר לדוגמה'; ev[38] = 'אולם לדוגמה'; ev[43] = 'כן'; ev[39] = wave1;
  return ev;
}
function guestRow({ token = TOK, id, name, phone, rsvp = '', party = '' }) {
  const g = new Array(31).fill(''); g[2] = id; g[3] = name; g[4] = phone; g[8] = '2026-10-20'; g[13] = party; g[15] = rsvp; g[28] = token; return g;   /* g[8]: the invitation went out */
}
/* 2 coming (3 diners), 1 not coming, 2 without an answer */
const GUESTS = [
  guestRow({ id: 'g1', name: 'אורח א', phone: '0501111101', rsvp: 'מגיע', party: '2' }),
  guestRow({ id: 'g2', name: 'אורח ב', phone: '0501111102', rsvp: 'מגיע', party: '1' }),
  guestRow({ id: 'g3', name: 'אורח ג', phone: '0501111103', rsvp: 'לא מגיע' }),
  guestRow({ id: 'g4', name: 'אורח ד', phone: '0501111104' }),
  guestRow({ id: 'g5', name: 'אורח ה', phone: '0501111105' }),
];

let sent, snapshot, realFetch;
function installFetch() {
  realFetch = globalThis.fetch; sent = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
    if (u === 'https://hook.test/status') return json(snapshot);
    const m = u.match(/graph\.facebook\.com\/v\d+\.\d+\/([^/?]+)\/messages$/);
    if (m && init.method === 'POST') { sent.push({ pid: m[1], body: JSON.parse(init.body) }); return json({ messages: [{ id: 'wamid.E' + sent.length }] }); }
    if (/message_templates/.test(u)) {
      const name = decodeURIComponent((u.match(/name=([^&]+)/) || [])[1] || '');
      return json({ data: [{ name, status: 'APPROVED', category: 'UTILITY', components: [] }] });
    }
    return json({});
  };
}
/* wave 1 of every test event already went out: only the client stages are in play */
const WAVES = Object.fromEntries([TOK, TOK_UP, TOK_END].map(t => ['wave:' + t + ':1', '2026-10-20']));
const env = (store = {}, extra = {}) => ({ RATE: kv({ ...WAVES, ...store }), HOOK_STATUS: 'https://hook.test/status', HOOK_EVENTS: 'https://hook.test/events',
  WA_PHONE_ID_GUESTS: 'A', WA_PHONE_IDS_GUESTS: 'B', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'tc', WA_PHONE_ID: 'C', ADMIN_KEY: 'k', ...extra });
/* every WhatsApp call that left for this phone, whatever its type or line */
const toPhone = ph => sent.filter(s => s.body.to === ph);
const tmplTo = (ph, re) => toPhone(ph).filter(s => s.body.type === 'template' && re.test(s.body.template.name));
const paramsOf = b => ((((b.template || {}).components || []).find(c => c.type === 'body') || { parameters: [] }).parameters || []).map(p => p.text);
const DOCH = /^ishur_doch/, SYUM_OLD = /^ishur_syum(_f)?$/, SYUM_V3 = /^ishur_syum_v3/;
const keysOf = (e, p) => [...e.RATE.m.keys()].filter(k => k.startsWith(p));

beforeEach((t) => { t.mock.timers.enable({ apis: ['Date'], now: NOW }); _resetBudgetMemory(); installFetch(); });
afterEach((t) => { globalThis.fetch = realFetch; t.mock.timers.reset(); });

const REPORT_SNAP = () => ({ events: { values: [eventRow()] }, guests: { values: GUESTS } });

/* ── the switch itself ───────────────────────────────────────────────────── */
test('switch: off by default; only a stored "on" turns it on; a KV read that fails is off', async () => {
  assert.equal(await clientStatusOn({ RATE: kv() }), false, 'no key → off');
  assert.equal(await clientStatusOn({}), false, 'no KV → off');
  assert.equal(await clientStatusOn({ RATE: kv(ON) }), true);
  assert.equal(await clientStatusOn({ RATE: kv(OFF) }), false);
  assert.equal(await clientStatusOn({ RATE: kv(OFF), CLIENT_STATUS_WA: 'on' }), false, 'the stored value wins over the env var');
  assert.equal(await clientStatusOn({ RATE: kv({ [CLIENT_STATUS_KEY]: '{broken' }) }), false);
  assert.equal(await clientStatusOn({ RATE: { get: async () => { throw new Error('kv down'); } }, CLIENT_STATUS_WA: 'on' }), false, 'a failed read is off, never on');
  assert.equal(await clientStatusOn({ RATE: kv(ON), __cfg: { client_status_wa: 'off' } }), false);
  assert.equal(await clientStatusOn({ RATE: kv(), __cfg: { client_status_wa: 'on' } }), true);
  assert.equal(await clientStatusOn({ RATE: kv(), CLIENT_STATUS_WA: 'on' }), true, 'the env var works when nothing is stored');
});

test('cfg: client_status_wa is an on/off setting, default off, editable on the report node; withCfg carries it', async () => {
  assert.equal(SETTINGS.client_status_wa.default, 'off'); assert.equal(SETTINGS.client_status_wa.type, 'onoff');
  assert.deepEqual(validateEdit('client_status_wa', '', 'on'), { ok: true, value: 'on' });
  assert.deepEqual(validateEdit('client_status_wa', '', 'off'), { ok: true, value: 'off' });
  const row = editableFor('report7', {})[0];
  assert.equal(row.setting, 'client_status_wa'); assert.equal(row.value, 'off'); assert.equal(row.confirm, 'client_status_wa');
  const e = { RATE: kv(ON) }; clearCfgMemo(e);
  assert.equal((await withCfg(e, { fresh: true })).CLIENT_STATUS_WA, 'on');
});

/* ── group (a): the week-before report ───────────────────────────────────── */
test('report7, switch at its default: zero WhatsApp calls to the client, no marker, no failure alert', async () => {
  snapshot = REPORT_SNAP();
  const e = env();
  const res = await _runDailyEngine(e, false, null, { force: true });
  assert.equal(toPhone(CLIENT).length, 0, 'calls to the client: ' + toPhone(CLIENT).map(s => s.body.type + ':' + ((s.body.template || {}).name || '')).join(','));
  assert.equal(sent.filter(s => s.body.type === 'template' && DOCH.test(s.body.template.name)).length, 0);
  assert.equal(e.RATE.m.has('report7:' + TOK), false, 'not marked as sent');
  assert.equal(keysOf(e, 'alertonce:doch:').length, 0, 'a switched-off report is not a failed send');
  assert.ok(!JSON.stringify(res).includes('"sent":false'), 'the engine does not report a failed client send');
});

test('report7, switch stored as "off" (and the env var says on): still zero calls to the client', async () => {
  snapshot = REPORT_SNAP();
  const e = env(OFF, { CLIENT_STATUS_WA: 'on' });
  await _runDailyEngine(e, false, null, { force: true });
  assert.equal(toPhone(CLIENT).length, 0);
  assert.equal(e.RATE.m.has('report7:' + TOK), false);
});

test('report7, switch on: one ishur_doch to the client on the client line, with the numbers and the board link; marked once', async () => {
  snapshot = REPORT_SNAP();
  const e = env(ON);
  await _runDailyEngine(e, false, null, { force: true });
  const m = tmplTo(CLIENT, DOCH);
  assert.equal(m.length, 1);
  assert.equal(m[0].pid, 'C', 'from the client line (Noa), not a guest line');
  const p = paramsOf(m[0].body);
  assert.deepEqual(p.slice(1, 5), ['2', '3', '1', '2'], 'confirmed, diners, declined, pending');
  assert.equal(p[5], 'https://ishur.io/dashboard.html?t=' + TOK);
  assert.equal(e.RATE.m.get('report7:' + TOK), TODAY);
  await _runDailyEngine(e, false, null, { force: true });
  assert.equal(tmplTo(CLIENT, DOCH).length, 1, 'a second run does not send it again');
});

test('report7, dry run: off → says it is skipped by the switch; on → says who would get it', async () => {
  snapshot = REPORT_SNAP();
  const off = await _runDailyEngine(env(), true, TODAY, {});
  const rows = a => (Array.isArray(a) ? a : (a && (a.results || a.out || a.actions)) || []);
  const all = JSON.stringify(off);
  assert.ok(all.includes('client_status_wa-off'), 'the dry run names the switch');
  assert.ok(!rows(off).some(r => r.token === TOK && r.would_send_to && r.daysLeft !== undefined), 'no report planned');
  const on = JSON.stringify(await _runDailyEngine(env(ON), true, TODAY, {}));
  assert.ok(/"daysLeft":5[^}]*"would_send_to":"0509999999"/.test(on));
  assert.equal(sent.length, 0, 'a dry run sends nothing');
});

/* ── the board keeps the numbers ─────────────────────────────────────────── */
test('the client board still shows the same numbers the report carried (the board code is untouched)', () => {
  const raw = { events: { values: [new Array(50).fill('h'), eventRow()] }, guests: { values: [new Array(31).fill('h'), ...GUESTS] } };
  const t = buildDashboard(TOK, raw, 0, {}).totals;
  assert.equal(t.confirmed, 2); assert.equal(t.confirmed_seats, 3); assert.equal(t.declined, 1); assert.equal(t.pending, 2);
});

/* ── group (b), in the same switch-off run ───────────────────────────────── */
test('switch off: the missing-list reminder (ishur_tzikoret_kovetz) still goes to the client', async () => {
  snapshot = REPORT_SNAP();
  const e = env({ ['pend:' + TOK_PEND]: JSON.stringify({ phone: '0506666666', name: 'בדיקה בית', at: YESTERDAY }) });
  await _runDailyEngine(e, false, null, { force: true });
  const m = tmplTo(CLIENT_PEND, /^ishur_tzikoret_kovetz/);
  assert.equal(m.length, 1); assert.equal(m[0].pid, 'C');
  assert.equal(paramsOf(m[0].body)[1], 'https://ishur.io/upload.html?t=' + TOK_PEND);
  assert.equal(toPhone(CLIENT).length, 0, 'and the report of the other event stays off in this very run');
});

test('switch off: the upgrade offer to a בסיס client (ishur_shidrug) still goes out — left ON, Richard decides', async () => {
  const silent = Array.from({ length: 10 }, (_, i) => guestRow({ token: TOK_UP, id: 'u' + i, name: 'מוזמן ' + i, phone: '05022222' + String(10 + i) }));
  snapshot = { events: { values: [eventRow({ token: TOK_UP, date: IN12, phone: '0508888888', plan: 'בסיס', wave1: '2026-10-28' })] }, guests: { values: silent } };
  const e = env();
  await _runDailyEngine(e, false, null, { force: true });
  const m = tmplTo(CLIENT_UP, /^ishur_shidrug/);
  assert.equal(m.length, 1, 'sent: ' + sent.map(s => s.body.to + ':' + ((s.body.template || {}).name || s.body.type)).join(','));
  assert.equal(paramsOf(m[0].body)[2], '10 מתוך 10');
});

/* ── the wrap-up: v3 is a feedback request (untouched); the old one carries numbers (follows the switch) ── */
const END_SNAP = () => ({ events: { values: [eventRow({ token: TOK_END, date: YESTERDAY, phone: '0507777777' })] },
  guests: { values: GUESTS.map(g => { const c = [...g]; c[28] = TOK_END; return c; }) } });
const BRAIN = { 'brain:cache': JSON.stringify({ active: true, persona: '', faq: [], reviewLink: 'https://example.test/review', testimonialLink: 'https://example.test/clip' }) };
/* the guests' thank-you is already done, so only the client's wrap-up is in play */
const END_KV = { ...BRAIN, ['toda:' + TOK_END]: YESTERDAY };

test('wrap-up v3 (feedback request, no numbers), switch off: goes to the client as always', async () => {
  snapshot = END_SNAP();
  const e = env({ ...END_KV, 'eoe:tmpl': 'v3' }, { BRAIN_HOOK: 'https://hook.test/brain' });
  await _runDailyEngine(e, false, null, { force: true });
  const m = tmplTo(CLIENT_END, SYUM_V3);
  assert.equal(m.length, 1, 'sent: ' + sent.map(s => s.body.to + ':' + ((s.body.template || {}).name || s.body.type)).join(','));
  assert.deepEqual(paramsOf(m[0].body).slice(1), ['https://ishur.io/feedback.html?t=' + TOK_END], 'only the feedback link, no numbers');
  assert.equal(e.RATE.m.get('eoe:' + TOK_END), TODAY);
});

test('old wrap-up ishur_syum (with the four numbers), switch off: not sent, not marked', async () => {
  snapshot = END_SNAP();
  const e = env(END_KV, { BRAIN_HOOK: 'https://hook.test/brain' });
  await _runDailyEngine(e, false, null, { force: true });
  assert.equal(toPhone(CLIENT_END).length, 0);
  assert.equal(e.RATE.m.has('eoe:' + TOK_END), false);
  assert.equal(keysOf(e, 'alertonce:syum:').length, 0, 'not reported as a failed send');
});

test('old wrap-up ishur_syum, switch on: sent once with the numbers', async () => {
  snapshot = END_SNAP();
  const e = env({ ...END_KV, ...ON }, { BRAIN_HOOK: 'https://hook.test/brain' });
  await _runDailyEngine(e, false, null, { force: true });
  const m = tmplTo(CLIENT_END, SYUM_OLD);
  assert.equal(m.length, 1);
  assert.deepEqual(paramsOf(m[0].body).slice(1, 5), ['2', '3', '1', '2']);
});

/* ── the planner does not promise what the engine will not send ──────────── */
test('planner: no report7 row with the switch off; the row is back with it on', async () => {
  const plan = async (store) => {
    const e = env(store);
    const req = new Request('https://x.test/api/automations', { method: 'POST', body: JSON.stringify({ admin_key: 'k', fresh: true, live: false, days: 7 }) });
    const j = await (await handleAutomations(req, e, '', { fetchSnapshot: async () => REPORT_SNAP() })).json();
    assert.equal(j.ok, true); assert.equal(j.timeline.ok, true, JSON.stringify(j.timeline).slice(0, 200));
    return JSON.stringify(j.timeline);
  };
  const off = await plan({}), on = await plan(ON);
  assert.ok(!off.includes('"node":"report7"'), 'off: not planned');
  assert.ok(on.includes('"node":"report7"'), 'on: planned');
});

/* ── 22/12 Richard ("בטל"): the status templates are not offered in the inbox template picker ─────────────── */
{
  const { handleInboxCompose } = await import('../inbox-send.js');
  const { isClientStatusTemplate } = await import('../client-status.js');
  const { readFileSync } = await import('node:fs');
  const PH = '972520000099';
  const mkv = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); } }; };
  const envP = (init = {}, extra = {}) => ({ ADMIN_KEY: 'k', WA_PHONE_ID: 'N1', WA_TOKEN: 'ct', RATE: mkv({ ['conv:' + PH]: JSON.stringify({ phone: PH, msgs: 1, ch: ['client'], last_in_ts: Date.now() - 3600e3 }), ...init }), ...extra });
  const T = name => ({ name, status: 'APPROVED', category: 'UTILITY', language: 'he', components: [{ type: 'BODY', text: 'שלום {{1}}' }] });
  const META = ['ishur_doch', 'ishur_doch_f', 'ishur_doch_kod', 'ishur_syum', 'ishur_syum_n', 'ishur_syum_v3', 'ishur_tashlum', 'ishur_shidrug', 'ishur_tzikoret_kovetz'].map(T);
  const dP = () => ({
    okJson: o => new Response(JSON.stringify(o), { status: 200 }), deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }), cors: () => ({}),
    adminKeyOk: async (e, k) => k === 'k', getUser: async () => null, readSession: async () => null,
    fetch: async () => new Response(JSON.stringify({ data: META })),
  });
  const list = async e => {
    const r = await handleInboxCompose(new Request('https://go.ishur.io/api/inbox/templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: 'k', phone: PH }) }), e, '', '/api/inbox/templates', dP());
    return (await r.json()).templates;
  };
  /* what next/inbox.html does with the answer: rows marked off are dropped, unsupported rows cannot be picked */
  const offered = ts => ts.filter(t => !t.off && t.supported).map(t => t.name);
  const STATUS = ['ishur_doch', 'ishur_doch_kod', 'ishur_syum'];
  const OTHER = ['ishur_shidrug', 'ishur_syum_v3', 'ishur_tashlum', 'ishur_tzikoret_kovetz'];

  test('picker: the exact status names and their twins, never ishur_syum_v3', () => {
    for (const n of ['ishur_doch', 'ishur_doch_f', 'ishur_doch_n', 'ishur_doch_kod', 'ishur_syum', 'ishur_syum_f']) assert.equal(isClientStatusTemplate(n), true, n);
    for (const n of ['ishur_syum_v3', 'ishur_shidrug', 'ishur_shidrug_sichot', 'ishur_tashlum', 'ishur_tzikoret_kovetz', 'hazmana_ishur', '']) assert.equal(isClientStatusTemplate(n), false, n);
  });
  test('picker: switch at default → the status templates are marked off and cannot be picked; the others are untouched', async () => {
    const ts = await list(envP());
    for (const n of STATUS) { const t = ts.find(x => x.name === n); assert.ok(t, n + ' is in the answer'); assert.equal(t.supported, false, n); assert.equal(t.off, 'client_status_wa', n); }
    for (const n of OTHER) { const t = ts.find(x => x.name === n); assert.equal(t.supported, true, n); assert.equal(t.off, undefined, n); }
    assert.deepEqual(offered(ts), OTHER);
    assert.ok(!ts.some(t => /_(f|n)$/.test(t.name)), 'a twin does not come back as its own row');
  });
  test('picker: stored "off" beats an env "on"; switch on → the status templates are offered again', async () => {
    assert.deepEqual(offered(await list(envP({ 'cfg:client_status_wa': JSON.stringify({ value: 'off' }) }, { CLIENT_STATUS_WA: 'on' }))), OTHER);
    const on = await list(envP({ 'cfg:client_status_wa': JSON.stringify({ value: 'on' }) }));
    assert.deepEqual(offered(on), [...STATUS, ...OTHER].sort());
    assert.ok(!on.some(t => t.off));
  });
  test('picker: the switch acts on a cached list at once (no wait for the 10-minute cache)', async () => {
    const e = envP();
    assert.deepEqual(offered(await list(e)), OTHER);
    await e.RATE.put('cfg:client_status_wa', JSON.stringify({ value: 'on' }));
    assert.equal(offered(await list(e)).includes('ishur_doch'), true);
    await e.RATE.delete('cfg:client_status_wa');
    assert.deepEqual(offered(await list(e)), OTHER);
  });
  test('picker: the inbox pages drop the rows (next/inbox.html filter; the retired inbox.html list)', () => {
    const next = readFileSync(new URL('../../next/inbox.html', import.meta.url), 'utf8');
    assert.match(next, /TPL = \(d\.templates \|\| \[\]\)\.filter\(function \(t\) \{ return !t\.off; \}\)/);
    const old = readFileSync(new URL('../../inbox.html', import.meta.url), 'utf8');
    const tm = old.slice(old.indexOf('var TMPLS = {'), old.indexOf("var sel = $('tmplSel')"));
    assert.ok(tm.includes("'ishur_tashlum':") && tm.includes("'hazmana_ishur':") && tm.includes("'ishur_shulchan':"));
    assert.ok(!/^\s*'ishur_doch':/m.test(tm) && !/^\s*'ishur_syum':/m.test(tm));
  });
}
