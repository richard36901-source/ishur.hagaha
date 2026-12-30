/* 30/12/2026 · ניהול אלכוהול ordered on the marketing site (assets/popup.js → /api/hostess-check).
   Always +590 on top of the hostess order, only with hostesses, only while ALCOHOL_ADDON is on. Fake names and phones only. */
import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { priceQuote, readQuoteRef } from '../paylink.js';
import { withAccepted } from '../consent.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, String(v)]));
  return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async () => ({ value: null }) };
}
let realFetch, calls = [];
const hookBodies = () => calls.filter(c => c.u === 'https://hook.test/grow-link').map(c => JSON.parse(c.body));
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); calls.push({ u, body: init.body && typeof init.body === 'string' ? init.body : '' });
    if (u === 'https://hook.test/status') return new Response(JSON.stringify({ events: { values: [] }, guests: { values: [] } }));
    if (u === 'https://hook.test/grow-link') return new Response(JSON.stringify({ url: 'https://pay.grow.link/L' + calls.length }));
    return new Response('{}');
  };
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-30T10:00:00+02:00') });
});
after(() => { globalThis.fetch = realFetch; mock.timers.reset(); });
beforeEach(() => { calls = []; });
const env = (sw = 'on', init = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', GROW_KEY: 'gk', HOOK_STATUS: 'https://hook.test/status', HOOK_GROW: 'https://hook.test/grow', GROW_LINK_HOOK: 'https://hook.test/grow-link',
  SLACK_ALERT_HOOK: 'https://hook.test/slack', SLACK_HOOK: 'https://hook.test/slack', ...(sw == null ? {} : { ALCOHOL_ADDON: sw }), RATE: kv(withAccepted(init)) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
let ip = 0;
const post = async (e, path, body) => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.' + (++ip % 250) }, body: JSON.stringify(body) }), e, ctx); let j = null, t = ''; try { t = await r.text(); j = JSON.parse(t); } catch {} return { status: r.status, body: j, text: t }; };
const order = (extra = {}) => ({ date: '2027-03-01', city: 'תל אביב', guests: '100', plan: 'premium', name: 'דנה בדיקה', phone: '0500000101', occasion: 'wedding', ...extra });
const CLOCKS = ['2026-12-30T10:00:00+02:00', '2027-01-01T10:00:00+02:00', '2027-01-10T10:00:00+02:00', '2027-02-10T10:00:00+02:00'];

test('the site learns the switch from the Worker: /api/alcohol {action:"state"} needs no token and gives only on + price', async () => {
  assert.deepEqual((await post(env('on'), '/api/alcohol', { action: 'state' })).body, { ok: true, on: true, price: 590 });
  assert.deepEqual((await post(env('off'), '/api/alcohol', { action: 'state' })).body, { ok: true, on: false, price: 590 });
  assert.equal((await post(env(null), '/api/alcohol', { action: 'state' })).body.on, false, 'a missing switch is off');
  assert.equal((await post(env('on'), '/api/alcohol', { action: 'get' })).status, 404, 'everything else still needs the event token');
});

test('hostess order with alcohol: the sum is the hostess sum + 590 on every date, for 1 and 2 hostesses, in the centre and outside it', async () => {
  let seen = 0;
  for (const clock of CLOCKS) {
    mock.timers.setTime(Date.parse(clock));
    for (const guests of ['100', '200', '300', '500', '800']) for (const plan of ['basic', 'pro', 'premium']) for (const city of ['תל אביב', 'קריית שמונה']) for (const design of [false, true]) {
      const tag = `${clock.slice(0, 10)} · ${guests} · ${plan} · ${city} · design ${design}`;
      const plain = (await post(env('on'), '/api/hostess-check', order({ guests, plan, city, design, link: false }))).body;
      calls = [];
      const withA = (await post(env('on'), '/api/hostess-check', order({ guests, plan, city, design, alcohol: true }))).body;
      assert.equal(plain.ok, true, tag); assert.equal(withA.ok, true, tag);
      assert.equal('alcohol' in plain, false, tag); assert.equal(plain.alcohol_on, true, tag);
      assert.equal(withA.alcohol, true, tag); assert.equal(withA.alcohol_price, 590, tag);
      assert.equal(withA.total, plain.total + 590, tag);
      assert.equal(withA.n, plain.n, tag); assert.equal(withA.travel, plain.travel, tag);
      /* the link is minted by the Worker for exactly that sum, and carries the code alc:1 with the hostesses */
      const h = hookBodies(); assert.equal(h.length, 1, tag);
      assert.equal(h[0].sum, withA.total, tag); assert.match(h[0].description, /ניהול אלכוהול/, tag);
      const code = readQuoteRef({ cField2: h[0].cField2 }).code;
      assert.equal(code.alcohol, true, tag); assert.equal(code.hostesses, withA.n, tag); assert.ok(code.hostesses > 0, tag);
      assert.match(h[0].cField2, /;alc:1$/, tag);
      /* the one price function agrees: the same order priced by priceQuote differs from it by exactly the same 590 */
      const q = a => priceQuote({ plan: code.plan, records: Number(guests), phone: '0500000101', name: 'דנה בדיקה', occasion: 'wedding', now: Date.parse(clock), addons: { hostesses: withA.n, design, travel: withA.travel > 0, alcohol: a } });
      const q1 = q(true), q0 = q(false); assert.equal(q1.ok, true, tag);
      assert.equal(q1.quote.sum - q0.quote.sum, 590, tag);
      assert.equal(q1.quote.lines.filter(l => l.key === 'alcohol').length, 1, tag);
      seen++;
    }
  }
  assert.equal(seen, 4 * 5 * 3 * 2 * 2);
});

test('a named offer (vip1990) keeps its price and gets the same +590', async () => {
  mock.timers.setTime(Date.parse(CLOCKS[3]));
  const plain = (await post(env('on'), '/api/hostess-check', order({ guests: '300', offer: 'vip1990', link: false }))).body;
  const withA = (await post(env('on'), '/api/hostess-check', order({ guests: '300', offer: 'vip1990', alcohol: true, link: false }))).body;
  assert.equal(plain.bundle.key, 'vip1990'); assert.equal(plain.total, 1990); assert.equal(withA.total, 2580); assert.equal(withA.bundle.key, 'vip1990');
});

test('switch off or missing: the add-on is dropped, the order is the plain hostess order', async () => {
  mock.timers.setTime(Date.parse(CLOCKS[0]));
  for (const sw of ['off', null, 'yes']) {
    calls = [];
    const plain = (await post(env(sw), '/api/hostess-check', order({ link: false }))).body;
    const j = (await post(env(sw), '/api/hostess-check', order({ alcohol: true }))).body;
    assert.equal(j.alcohol_on, false); assert.equal('alcohol' in j, false); assert.equal(j.total, plain.total);
    const h = hookBodies(); assert.equal(h.length, 1); assert.equal(h[0].sum, plain.total);
    assert.doesNotMatch(h[0].description, /אלכוהול/); assert.doesNotMatch(String(h[0].cField2), /alc/);
  }
});

test('alcohol without hostesses is refused: the site route without hostesses never prices it, and the board add-on mode ignores it', async () => {
  mock.timers.setTime(Date.parse(CLOCKS[0]));
  const e = env('on');
  const r = await post(e, '/api/quote-from-site', { plan: 'pro', guests: '100', name: 'דנה בדיקה', phone: '0500000101', occasion: 'wedding', alcohol: true, addons: { alcohol: true } });
  for (const h of hookBodies()) { assert.doesNotMatch(String(h.description), /אלכוהול/); assert.doesNotMatch(String(h.cField1) + String(h.cField2), /alc/); }
  assert.ok(!r.body || !/אלכוהול/.test(JSON.stringify(r.body)));
  assert.equal(priceQuote({ plan: 'pro', records: 100, phone: '0500000101', name: 'דנה בדיקה', addons: { alcohol: true } }).why, 'alcohol-without-hostesses');
  /* a string "true" or 1 is not a yes */
  for (const v of ['true', 1, 'yes']) assert.equal('alcohol' in (await post(e, '/api/hostess-check', order({ alcohol: v, link: false }))).body, false);
});

test('payment of the site order: the package opens and alcohol:<tok8> is granted with who, when, sum and ref; the plain hostess order grants nothing', async () => {
  for (const clock of CLOCKS) for (const guests of ['100', '300']) {
    mock.timers.setTime(Date.parse(clock)); calls = [];
    const e = env('on');
    const j = (await post(e, '/api/hostess-check', order({ guests, alcohol: true }))).body;
    const h = hookBodies()[0], ref = 'ST-' + clock.slice(5, 10) + '-' + guests;
    const r = await post(e, '/api/grow-ipn?k=gk', { paymentDesc: h.description, paymentSum: String(j.total), asmachta: ref, payerPhone: '0500000101', fullName: 'דנה בדיקה', cField1: h.cField1, cField2: h.cField2 });
    assert.equal(r.text, 'ok', clock + ' ' + guests);
    const token = e.RATE.m.get('grow:' + ref); assert.match(token, /^[0-9a-f-]{36}$/);
    const a = JSON.parse(e.RATE.m.get('alcohol:' + token.slice(0, 8)));
    assert.equal(a.token, token); assert.equal(a.ref, ref); assert.equal(a.src, 'package'); assert.equal(a.sum, 590); assert.match(a.at, /^20\d\d-/); assert.equal(a.who.phone, '972500000101');
    assert.equal(JSON.parse(e.RATE.m.get('hostess:' + token)).n, j.n, 'the hostesses are granted with it');
    assert.deepEqual(JSON.parse(e.RATE.m.get('alcoholidx')), [token.slice(0, 8)]);
  }
  /* the same order without the add-on */
  mock.timers.setTime(Date.parse(CLOCKS[0])); calls = [];
  const e2 = env('on'); const j2 = (await post(e2, '/api/hostess-check', order({}))).body; const h2 = hookBodies()[0];
  assert.equal((await post(e2, '/api/grow-ipn?k=gk', { paymentDesc: h2.description, paymentSum: String(j2.total), asmachta: 'ST-PLAIN', payerPhone: '0500000101', fullName: 'דנה בדיקה', cField1: h2.cField1, cField2: h2.cField2 })).text, 'ok');
  assert.equal([...e2.RATE.m.keys()].some(k => k.startsWith('alcohol:')), false);
  /* paid 590 less than the order with the add-on: the code is not trusted, nothing is granted */
  calls = []; const e3 = env('on'); const j3 = (await post(e3, '/api/hostess-check', order({ alcohol: true }))).body; const h3 = hookBodies()[0];
  await post(e3, '/api/grow-ipn?k=gk', { paymentDesc: h3.description, paymentSum: String(j3.total - 590), asmachta: 'ST-LOW', payerPhone: '0500000101', fullName: 'דנה בדיקה', cField1: h3.cField1, cField2: h3.cField2 });
  assert.equal([...e3.RATE.m.keys()].some(k => k.startsWith('alcohol:')), false, 'a payment that does not cover the add-on does not grant it');
});

test('3 hostesses are not reachable from the site route (it gives 1 or 2); priceQuote prices 3 hostesses + alcohol with the same 590', () => {
  const now = Date.parse(CLOCKS[0]);
  const q = a => priceQuote({ plan: 'premium', records: 800, phone: '0500000101', name: 'דנה בדיקה', occasion: 'wedding', now, addons: { hostesses: 3, alcohol: a } });
  assert.equal(q(true).ok, true); assert.equal(q(true).quote.hostesses, 3); assert.equal(q(true).quote.sum - q(false).quote.sum, 590);
});

test('the Worker cannot mint the link: no url comes back, so the page has nothing to pay through but its WhatsApp handoff', async () => {
  mock.timers.setTime(Date.parse(CLOCKS[0])); calls = [];
  const e = env('on'); delete e.GROW_LINK_HOOK;
  const j = (await post(e, '/api/hostess-check', order({ alcohol: true }))).body;
  assert.equal(j.ok, true); assert.equal(j.url, ''); assert.equal(j.alcohol, true); assert.equal(hookBodies().length, 0);
});

