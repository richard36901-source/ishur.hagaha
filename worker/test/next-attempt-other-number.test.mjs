/* 29/12/26 (Richard):
   1. "שאם נמסר ממספר א ונכשל פעם הבאה זה שולח ממספר ב. זה החוק" — the next template to a guest
      whose last message failed from one guest number goes from the other one.
   2. "מה קורה עם כל אלה שנשלח אליהם ונכשל? אמור היה לצאת להם כבר אתמול" — the daily retry was
      cut off before it reopened anybody: the failed-guest scan read ~5,000 keys one by one.
   Offline: fake KV, fake Graph API, clock pinned. Fake phones only. */
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { sendTemplate, pickGuestPhone, _resetBudgetMemory } from '../whatsapp.js';
import { avoidFailedNumber, lastFailKey, lastFailedFrom, noteFailedFrom } from '../failover.js';
import { autoretryDue } from '../eventday.js';
import { undeliveredByEvent } from '../undelivered.js';
import { normPhone } from '../lib.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init)); let gets = 0, live = 0, peak = 0;
  return {
    m, stats: () => ({ gets, peak }),
    get: async (k, type) => { gets++; live++; peak = Math.max(peak, live); await new Promise(r => setTimeout(r, 1)); live--; if (!m.has(k)) return null; const v = m.get(k); return type === 'json' ? JSON.parse(v) : v; },
    put: async (k, v) => { m.set(k, String(v)); },
    delete: async k => { m.delete(k); },
    list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }),
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }),
  };
}
const TUE_11 = Date.parse('2026-12-01T09:00:00Z');   /* Tue 11:00 Israel */
const P = '972501234567';
let sent = []; let realFetch;
function installFetch() {
  realFetch = globalThis.fetch; sent = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
    const m = u.match(/graph\.facebook\.com\/v\d+\.\d+\/([^/?]+)\/messages$/);
    if (m && init.method === 'POST') { sent.push({ pid: m[1], body: JSON.parse(init.body) }); return json({ messages: [{ id: 'wamid.' + m[1] + sent.length }] }); }
    if (/message_templates/.test(u)) return json({ data: [] });
    return json({});
  };
}
const envOf = (store = {}, extra = {}) => ({ RATE: kv(store), WA_PHONE_ID_GUESTS: 'A', WA_PHONE_IDS_GUESTS: 'B', WA_TOKEN_GUESTS: 't', WA_TOKEN: 'tc', WA_PHONE_ID: 'C', GUEST_FAILOVER: 'on', SLACK_STRICT: '1', ...extra });
const send = env => sendTemplate(env, P, 'ishur_invite', ['דנה', 'יום שלישי'], '', 'he', 'guests', { token: 'tok1', wave: 1 });
const posts = () => sent.filter(x => x.body && x.body.type === 'template');

beforeEach(() => { _resetBudgetMemory(); installFetch(); mock.timers.enable({ apis: ['Date'], now: TUE_11 }); });
afterEach(() => { globalThis.fetch = realFetch; mock.timers.reset(); });

/* ── the rule: failed from A → the next one from B ───────────────────────── */
test('rule: the pure choice — another open number wins over the one that failed, none open → no choice', () => {
  assert.equal(avoidFailedNumber([{ id: 'A' }, { id: 'B' }], 'A'), 'B');
  assert.equal(avoidFailedNumber([{ id: 'A' }, { id: 'B' }], 'B'), 'A');
  assert.equal(avoidFailedNumber([{ id: 'A' }], 'A'), '');
  assert.equal(avoidFailedNumber([{ id: 'A' }, { id: 'B' }], ''), '');
});

test('rule: the guest is pinned to A and the last message failed from A → the next template goes from B', async () => {
  const env = envOf({ ['gph:' + P]: 'A', [lastFailKey(P)]: 'A' });
  assert.equal(await pickGuestPhone(env, { template: true, to: P }), 'B');
  const r = await send(env);
  assert.equal(r.ok, true);
  assert.deepEqual(posts().map(x => x.pid), ['B']);
});

test('rule: then B fails → the mark moves to B and the attempt after that goes from A again', async () => {
  const env = envOf({ ['gph:' + P]: 'A', [lastFailKey(P)]: 'A' });
  await noteFailedFrom(env, P, 'B');
  assert.equal(await lastFailedFrom(env, P), 'B');
  assert.equal(await pickGuestPhone(env, { template: true, to: P }), 'A');
});

test('rule: no failure on record → the thread stays on the pinned number, exactly as before', async () => {
  const env = envOf({ ['gph:' + P]: 'A' });
  assert.equal(await pickGuestPhone(env, { template: true, to: P }), 'A');
  const env2 = envOf({ ['gph:' + P]: 'B' });
  assert.equal(await pickGuestPhone(env2, { template: true, to: P }), 'B');
});

test('rule: kill switch GUEST_FAILOVER off → the mark is ignored', async () => {
  const env = envOf({ ['gph:' + P]: 'A', [lastFailKey(P)]: 'A' }, { GUEST_FAILOVER: 'off' });
  assert.equal(await lastFailedFrom(env, P), '');
  assert.equal(await pickGuestPhone(env, { template: true, to: P }), 'A');
});

test('rule: only one guest number → nothing changes, and one send only', async () => {
  const env = envOf({ ['gph:' + P]: 'A', [lastFailKey(P)]: 'A' }, { WA_PHONE_IDS_GUESTS: '' });
  assert.equal(await pickGuestPhone(env, { template: true, to: P }), 'A');
  await send(env);
  assert.equal(posts().length, 1);
});

test('rule: the other number is held at the cap → no send from a held number (the guards stay)', async () => {
  const env = envOf({ ['gph:' + P]: 'A', [lastFailKey(P)]: 'A', 'wacap:B': new Date(TUE_11).toISOString(), 'wacapuntil:B': String(TUE_11 + 3600e3) });
  const pid = await pickGuestPhone(env, { template: true, to: P });
  assert.notEqual(pid, 'B');
});

test('rule: a reply inside the guest window still goes from the number the guest wrote to', async () => {
  const env = envOf({ ['gph:' + P]: 'A', [lastFailKey(P)]: 'A' });
  assert.equal(await pickGuestPhone(env, { template: false, to: P }), 'A');
});

test('rule: every switch leaves one journal line, and one send per attempt', async () => {
  const env = envOf({ ['gph:' + P]: 'A', [lastFailKey(P)]: 'A' });
  await send(env);
  assert.equal(posts().length, 1);
  const logged = [...env.RATE.m.entries()].some(([k, v]) => /ניסיון נוסף מהמספר השני/.test(String(v)) || /ניסיון נוסף מהמספר השני/.test(k));
  assert.ok(logged, 'the switch is in the event log');
});

/* ── the daily retry: when may it start ──────────────────────────────────── */
test('daily retry: starts when unmarked, never again after it ran, again 20 minutes after a scan that was cut off', () => {
  const now = Date.parse('2026-12-29T07:40:00Z');
  assert.equal(autoretryDue(null, now), true);
  assert.equal(autoretryDue('', now), true);
  assert.equal(autoretryDue('1', now), false);
  assert.equal(autoretryDue('run:' + (now - 5 * 60e3), now), false);
  assert.equal(autoretryDue('run:' + (now - 21 * 60e3), now), true);
  assert.equal(autoretryDue('garbage', now), false);
});

/* ── the failed-guest scan: same answer as the one-by-one version, read in parallel ── */
async function oracle(env, raw) {   /* the body that ran until 29/12, kept as the reference */
  const out = {};
  const pre = async p => { const o = {}; for (const k of [...env.RATE.m.keys()].filter(k => k.startsWith(p))) o[k.slice(p.length)] = env.RATE.m.get(k); return o; };
  const fails = await pre('wfail:'), dead = await pre('wdead:');
  const names = {};
  for (const g of (raw && raw.guests && raw.guests.values) || []) { const p = normPhone(g[4] || ''); if (p) names[p] = String(g[3] || '').trim(); }
  const evName = {}; for (const e of (raw && raw.events && raw.events.values) || []) evName[String(e[1] || '').trim()] = String(e[34] || e[2] || '').trim();
  const sentOf = (token, wave, phone) => env.RATE.m.has(`wsent:${token}:${wave}:${phone}`);
  for (const [k, v] of Object.entries(dead)) { const [token, wave, phone] = k.split(':'); if (!sentOf(token, wave, phone)) (out[token] = out[token] || { name: evName[token] || token.slice(0, 8), list: [] }).list.push({ phone, name: names[phone] || '', wave, kind: 'dead', code: v }); }
  for (const [k] of Object.entries(fails)) { const [token, wave, phone] = k.split(':'); if (dead[`${token}:${wave}:${phone}`]) continue; if (!sentOf(token, wave, phone)) (out[token] = out[token] || { name: evName[token] || token.slice(0, 8), list: [] }).list.push({ phone, name: names[phone] || '', wave, kind: 'retry', code: env.RATE.m.get(`wferr:${token}:${wave}:${phone}`) || '' }); }
  const errs = await pre('wferr:');
  for (const [k, v] of Object.entries(errs)) { const [token, wave, phone] = k.split(':'); if (dead[`${token}:${wave}:${phone}`] || fails[`${token}:${wave}:${phone}`]) continue; if (!sentOf(token, wave, phone)) (out[token] = out[token] || { name: evName[token] || token.slice(0, 8), list: [] }).list.push({ phone, name: names[phone] || '', wave, kind: 'held', code: v || '' }); }
  return out;
}
function fixture() {
  const store = {}; const guests = [];
  const ph = i => '97250' + String(1000000 + i);
  for (let i = 0; i < 300; i++) {
    const tok = i % 3 === 0 ? 'aaaaaaaa-0000' : i % 3 === 1 ? 'bbbbbbbb-0000' : 'cccccccc-0000', w = String(1 + (i % 2)), id = `${tok}:${w}:${ph(i)}`;
    guests.push(['', '', '', 'אורח בדיקה ' + i, ph(i)]);
    if (i % 5 === 0) store['wdead:' + id] = '131026';
    if (i % 5 === 1) { store['wfail:' + id] = '1'; store['wferr:' + id] = '131049'; }
    if (i % 5 === 2) store['wferr:' + id] = '131048';
    if (i % 5 === 3) { store['wfail:' + id] = '2'; }                                   /* strikes, the code key expired */
    if (i % 5 === 4) { store['wdead:' + id] = '131026'; store['wfail:' + id] = '3'; store['wferr:' + id] = '131026'; }
    if (i % 7 === 0) store['wsent:' + id] = '2026-12-28';                              /* went out since */
  }
  const raw = { guests: { values: guests }, events: { values: [['', 'aaaaaaaa-0000', 'אירוע בדיקה א'], ['', 'bbbbbbbb-0000', 'אירוע בדיקה ב']] } };
  return { store, raw };
}
const norm = by => Object.fromEntries(Object.entries(by).sort().map(([t, e]) => [t, { name: e.name, list: e.list.slice().sort((a, b) => (a.wave + a.phone + a.kind).localeCompare(b.wave + b.phone + b.kind)) }]));

test('scan: the parallel scan returns exactly what the one-by-one scan returned (dead, strikes, code-only, sent since)', async () => {
  mock.timers.reset();
  const { store, raw } = fixture();
  const env = envOf(store);
  const got = await undeliveredByEvent(env, raw);
  const want = await oracle(env, raw);
  assert.deepEqual(norm(got), norm(want));
  const kinds = new Set(Object.values(got).flatMap(e => e.list.map(g => g.kind)));
  assert.deepEqual([...kinds].sort(), ['dead', 'held', 'retry']);
});

test('scan: the keys are read in parallel, not one after the other', async () => {
  mock.timers.reset();
  const { store, raw } = fixture();
  const env = envOf(store);
  await undeliveredByEvent(env, raw);
  assert.ok(env.RATE.stats().peak >= 20, 'peak of reads in flight: ' + env.RATE.stats().peak);
});
