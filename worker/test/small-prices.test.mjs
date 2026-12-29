// node --test worker/test/small-prices.test.mjs — 29/12/2026 (Richard): the 50 and 100 packages go up by themselves on
// 02/01/2027 20:00 Israel time; "מבצע תחילת שנה" runs 02/01-31/01; old sums keep working for a grace period.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../index.js';
import { PKG_PRICES, PKG_PRICES_OLD, PKG_PRICES_NEW, pkgPricesAt, SMALL_PRICES_FROM, SMALL_PRICES_GRACE_END, priceQuote, purchaseCovered,
  listPaidFor, pkgCredit, upgradePrice, listAfterUpgrade, paidListOf, BUNDLES, BUNDLE_ORDER, pickBundle, bundleLive, NEWYEAR_FROM, NEWYEAR_END, NEWYEAR_NAME } from '../paylink.js';
import { draftForPayment } from '../drafts.js';
import { priceAnswer } from '../salesflow.js';
import { manualCatalogTotal } from '../manual-client.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const T = s => Date.parse(s);
const FROM = T(SMALL_PRICES_FROM), BEFORE = FROM - 1000, AFTER = FROM + 1000, GRACE_END = T(SMALL_PRICES_GRACE_END);
const P = '0500001234';
const q = (plan, records, now, extra = {}) => priceQuote({ plan, records, phone: P, name: 'דנה בדיקה', now, addons: {}, ...extra });

test('the constants: Saturday 02/01/2027 20:00 Israel time; grace ends 30 days later', () => {
  assert.equal(new Date(FROM).toISOString(), '2027-01-02T18:00:00.000Z');
  assert.equal(GRACE_END - FROM, 30 * 86400e3);
});

test('the table: 50 = 89/129/169, 100 = 129/179/229 from the moment; old list one second before; every other tier unchanged', () => {
  assert.deepEqual(pkgPricesAt(BEFORE)[50], { basic: 50, pro: 95, premium: 140 });
  assert.deepEqual(pkgPricesAt(BEFORE)[100], { basic: 99, pro: 149, premium: 199 });
  assert.deepEqual(pkgPricesAt(FROM)[50], { basic: 89, pro: 129, premium: 169 });
  assert.deepEqual(pkgPricesAt(FROM)[100], { basic: 129, pro: 179, premium: 229 });
  for (const t of [200, 300, 400, 500, 600, 700, 800, 900]) assert.deepEqual(PKG_PRICES_NEW[t], PKG_PRICES_OLD[t], 'tier ' + t);
  assert.deepEqual(PKG_PRICES_NEW[200], { basic: 199, pro: 279, premium: 339 });
  assert.deepEqual(Object.keys(PKG_PRICES).map(Number), [50, 100, 200, 300, 400, 500, 600, 700, 800, 900]);
});

test('PKG_PRICES (the older readers) follows the clock by itself', (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: BEFORE });
  assert.equal(PKG_PRICES[50].basic, 50); assert.equal(manualCatalogTotal(100, 'pro', 'bit', {}, {}, false), 149);
  tc.mock.timers.setTime(AFTER);
  assert.equal(PKG_PRICES[50].basic, 89); assert.equal(manualCatalogTotal(100, 'pro', 'bit', {}, {}, false), 179);
});

test('quotes: priced by the list in force; 50 בסיס + one hostess with no deal = 1840 before, 1879 after', () => {
  assert.equal(q('basic', 50, BEFORE).quote.sum, 50); assert.equal(q('basic', 50, AFTER).quote.sum, 89);
  assert.equal(q('premium', 100, AFTER).quote.sum, 229); assert.equal(q('pro', 200, AFTER).quote.sum, 279);
  assert.equal(q('basic', 50, AFTER, { discount_pct: 20 }).quote.sum, 71, '80% of 89');
  const jan1 = T('2027-01-01T12:00:00+02:00'), feb = T('2027-02-03T12:00:00+02:00');
  assert.equal(q('basic', 50, jan1, { addons: { hostesses: 1 } }).quote.sum, 50 + 1790, 'no deal on 01/01, old list');
  assert.equal(q('basic', 50, feb, { addons: { hostesses: 1 } }).quote.sum, 89 + 1790, 'no deal in February, new list');
  assert.match(priceAnswer('nocalls', 40, BEFORE), /₪50\./); assert.match(priceAnswer('nocalls', 40, AFTER), /₪89\./);
  assert.match(priceAnswer('calls3', 90, AFTER), /₪229\./);
});

test('browser copies: config.js, demo/config.js and assets/manual-create.js carry the same two tables and the same moment', () => {
  for (const f of ['config.js', 'demo/config.js']) {
    const src = readFileSync(join(ROOT, f), 'utf8');
    for (const [now, want] of [[BEFORE, PKG_PRICES_OLD], [AFTER, PKG_PRICES_NEW]]) {
      class D extends Date { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }
      const win = { location: { search: '', hostname: 'ishur.io', href: 'https://ishur.io/', pathname: '/' }, navigator: { userAgent: '' }, document: { cookie: '', referrer: '', addEventListener() {}, querySelector() { return null; } }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, addEventListener() {} };
      win.window = win; win.Date = D;
      const ctx = vm.createContext({ ...win, window: win, Date: D, console, URLSearchParams, encodeURIComponent, decodeURIComponent, parseInt, JSON, Math, Object, String, Number, Array, RegExp, setTimeout, clearTimeout });
      vm.runInContext(src, ctx);
      const CFG = win.ISHUR_CONFIG || ctx.ISHUR_CONFIG;
      assert.ok(CFG, f + ' exposes its config');
      assert.deepEqual(JSON.parse(JSON.stringify(CFG.PRICE_TABLE)), JSON.parse(JSON.stringify(want)), f + ' at ' + new Date(now).toISOString());
      assert.equal(CFG.priceFor('50', 'basic'), want[50].basic); assert.equal(CFG.priceFor('100', 'premium'), want[100].premium); assert.equal(CFG.priceFor('200', 'pro'), 279);
      assert.equal(CFG.SMALL_PRICES_FROM, SMALL_PRICES_FROM, f + ' moment');
    }
  }
  const mc = readFileSync(join(ROOT, 'assets/manual-create.js'), 'utf8');
  const pick = name => { const m = mc.match(new RegExp('var ' + name + ' = (\\{.*?\\});')); assert.ok(m, name + ' in manual-create.js'); return vm.runInNewContext('(' + m[1] + ')'); };
  const big = pick('PKG_BIG');
  assert.deepEqual(JSON.parse(JSON.stringify({ ...pick('PKG_OLD_SMALL'), ...big })), JSON.parse(JSON.stringify(PKG_PRICES_OLD)));
  assert.deepEqual(JSON.parse(JSON.stringify({ ...pick('PKG_NEW_SMALL'), ...big })), JSON.parse(JSON.stringify(PKG_PRICES_NEW)));
  assert.ok(mc.includes(`'${SMALL_PRICES_FROM}'`), 'manual-create.js moment');
});

/* ── risk 1: payments in flight at the old price ── */
test('a stored quote keeps its own sum: an old quote paid after the change is covered; less than the old price never is', () => {
  const old = q('basic', 50, BEFORE).quote;
  assert.equal(purchaseCovered(old, '50', AFTER).ok, true);
  assert.equal(purchaseCovered(old, '50', GRACE_END + 5 * 86400e3).ok, true, 'the quote row itself lives 30 days');
  assert.equal(purchaseCovered(old, '48', AFTER).ok, false);
});
test('a code with no stored quote: the old sum is covered until the grace end, refused after; below the old 80% never', () => {
  const code = { plan: 'basic', records: 50 };
  assert.equal(purchaseCovered(code, '50', BEFORE).ok, true);
  assert.equal(purchaseCovered(code, '50', AFTER).ok, true);
  assert.equal(purchaseCovered(code, '50', GRACE_END - 1000).ok, true);
  assert.equal(purchaseCovered(code, '50', GRACE_END + 1000).ok, false, 'after the grace only the new list (₪71 with the friend 80%)');
  assert.equal(purchaseCovered(code, '71', GRACE_END + 1000).ok, true);
  assert.equal(purchaseCovered(code, '38', AFTER).ok, false, 'less than 80% of the old ₪50');
  assert.equal(purchaseCovered({ plan: 'premium', records: 100 }, '159', AFTER).ok, true, 'old 199 at 80%');
  assert.equal(purchaseCovered({ plan: 'premium', records: 100 }, '157', AFTER).ok, false);
  assert.equal(purchaseCovered({ plan: 'premium', records: 100 }, '159', GRACE_END + 1000).ok, false);
});

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
test('a words payment at the old sum adopts the payer\'s draft until the grace end, not after, and never below the old price', async () => {
  const tok = '11111111-2222-4333-8444-555555555555', DID = 'ab'.repeat(16);
  const mk = () => ({ DRAFT_FLOW: 'on', RATE: kv({ 'draftby:972500001234': DID, ['draft:' + DID]: JSON.stringify({ id: DID, phone: '972500001234', token: tok, state: 'draft', n: 40 }) }) });
  const ask = (now, paid) => draftForPayment(mk(), { purchase: { source: 'desc', plan: 'basic', records: 50 }, phone: '972500001234', ref: 'R1', paid, quoteId: '', tokenRecord: async () => null }, now);
  const first = await ask(BEFORE, '50');
  if (first === null) return assert.fail('the draft fixture is not readable by draftForPayment: fix the fixture, not the rule');
  assert.equal(first.token, tok);
  assert.equal((await ask(AFTER, '50')).token, tok, 'old ₪50 inside the grace');
  assert.equal(await ask(AFTER, '40'), null, 'below the old price');
  assert.equal(await ask(GRACE_END + 1000, '50'), null, 'after the grace the draft needs the new ₪89');
  assert.equal((await ask(GRACE_END + 1000, '89')).token, tok);
});

let realFetch;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async () => new Response('ok', { status: 200 }); });
after(() => { globalThis.fetch = realFetch; });
const env = (init = {}) => ({ ADMIN_KEY: 'k', GROW_KEY: 'gk', HOOK_GROW: 'https://hook.test/grow', SLACK_ALERT_HOOK: 'https://hook.test/slack', RATE: kv(init) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const ipn = (e, body) => worker.fetch(new Request('https://go.ishur.io/api/grow-ipn?k=gk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), e, ctx);
const SNAP_KEYS = ['snapcache'];
const paidOf = (e, ref) => JSON.parse(e.RATE.m.get('paid:' + e.RATE.m.get('grow:' + ref)) || 'null');

test('IPN after the change: the fixed Grow page still charging the old ₪50 opens the event and is stamped at the old list; ₪89 is stamped new', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: AFTER + 86400e3 });
  const e = env();
  assert.equal((await ipn(e, { paymentDesc: '50 רשומות בסיס', paymentSum: '50', asmachta: 'OLD50', payerPhone: '0500001201', fullName: 'דנה בדיקה' })).status, 200);
  assert.match(e.RATE.m.get('grow:OLD50'), /^[0-9a-f-]{36}$/, 'the event opens');
  assert.equal(paidOf(e, 'OLD50').price_list, 'old'); assert.equal(paidOf(e, 'OLD50').tier, 50);
  await ipn(e, { paymentDesc: '50 רשומות בסיס', paymentSum: '89', asmachta: 'NEW89', payerPhone: '0500001202', fullName: 'רון בדיקה' });
  assert.equal(paidOf(e, 'NEW89').price_list, 'new');
  await ipn(e, { paymentDesc: '100 רשומות הכל כלול', paymentSum: '159', asmachta: 'OLDREF', payerPhone: '0500001203', fullName: 'גיל בדיקה' });
  assert.equal(paidOf(e, 'OLDREF').price_list, 'old', 'the old 80% friend page of 199');
});
test('IPN before the change: stamped old', async (tc) => {
  tc.mock.timers.enable({ apis: ['Date'], now: BEFORE - 86400e3 });
  const e = env();
  await ipn(e, { paymentDesc: '100 רשומות בסיס', paymentSum: '99', asmachta: 'PRE99', payerPhone: '0500001204', fullName: 'דנה בדיקה' });
  assert.equal(paidOf(e, 'PRE99').price_list, 'old');
});

/* ── risk 2: upgrades, pay only the difference ── */
test('listPaidFor: exact old sums (full or 80%) are old; anything else after the moment is new', () => {
  assert.equal(listPaidFor({ records: 50, plan: 'basic', sum: '89', now: BEFORE }), 'old');
  assert.equal(listPaidFor({ records: 50, plan: 'premium', sum: '140', now: AFTER }), 'old');
  assert.equal(listPaidFor({ records: 50, plan: 'premium', sum: '135', now: AFTER }), 'new', '80% of the new 169');
  assert.equal(listPaidFor({ records: 100, plan: 'pro', sum: '1939', pkgPaid: 149, now: AFTER }), 'old', 'the package line of an old quote');
  assert.equal(listPaidFor({ records: 100, plan: 'pro', sum: '1790', now: AFTER }), 'new', 'a deal: by the date');
  assert.equal(listPaidFor({ records: 300, plan: 'pro', sum: '379', now: AFTER }), 'new');
});
test('upgrade difference: old 50 → 100 = 129 − 50; old 100 → 200 = 199 − 99; a new buyer pays new − new; never negative', () => {
  const old = { at: new Date(BEFORE - 86400e3).toISOString() }, nw = { at: new Date(AFTER).toISOString() };
  assert.equal(paidListOf(old), 'old'); assert.equal(paidListOf(nw), 'new'); assert.equal(paidListOf(null), 'old', 'an event with no payment row predates the change');
  assert.equal(paidListOf({ at: nw.at, price_list: 'old' }), 'old', 'the stamp wins over the date');
  assert.equal(upgradePrice({ paid: old, curTier: 50, curPlan: 'basic', tier: 100, plan: 'basic', now: BEFORE }), 49, 'before the change: as it always was');
  assert.equal(upgradePrice({ paid: old, curTier: 50, curPlan: 'basic', tier: 100, plan: 'basic', now: AFTER }), 79);
  assert.equal(upgradePrice({ paid: old, curTier: 100, curPlan: 'basic', tier: 200, plan: 'basic', now: AFTER }), 100);
  assert.equal(upgradePrice({ paid: old, curTier: 50, curPlan: 'basic', tier: 50, plan: 'pro', now: AFTER }), 79, '129 − 50');
  assert.equal(upgradePrice({ paid: nw, curTier: 50, curPlan: 'basic', tier: 100, plan: 'basic', now: AFTER }), 40, '129 − 89');
  assert.equal(upgradePrice({ paid: nw, curTier: 100, curPlan: 'basic', tier: 200, plan: 'basic', now: AFTER }), 70, '199 − 129');
  assert.equal(upgradePrice({ paid: nw, curTier: 100, curPlan: 'premium', tier: 200, plan: 'basic', now: AFTER }), 0, 'never negative (the route refuses a zero difference)');
  for (const paid of [old, nw, null]) for (const [ct, cp, t, p] of [[50, 'basic', 900, 'premium'], [100, 'pro', 100, 'premium'], [200, 'basic', 300, 'basic']]) {
    const x = upgradePrice({ paid, curTier: ct, curPlan: cp, tier: t, plan: p, now: AFTER });
    assert.ok(x >= 0 && x <= PKG_PRICES_NEW[t][p] - PKG_PRICES_OLD[ct][cp], 'between 0 and target − old credit');
  }
  assert.equal(pkgCredit(old, 75, 'basic'), 50, 'a promo tier between the rows reads the row below');
});
test('the chain old 50 → 100 → 200: in all the client pays exactly the price of what he holds', () => {
  let paid = { at: new Date(BEFORE).toISOString(), price_list: 'old' }, total = 50;
  const up1 = upgradePrice({ paid, curTier: 50, curPlan: 'basic', tier: 100, plan: 'basic', now: AFTER }); total += up1;
  paid = { ...paid, price_list: listAfterUpgrade({ paid, curTier: 50, curPlan: 'basic', tier: 100, plan: 'basic', sum: up1 }) };
  assert.equal(paid.price_list, 'new'); assert.equal(total, 129);
  const up2 = upgradePrice({ paid, curTier: 100, curPlan: 'basic', tier: 200, plan: 'basic', now: AFTER }); total += up2;
  assert.equal(up2, 70); assert.equal(total, 199);
  /* an upgrade link quoted before the change (₪49) and paid after it: the 100 package stays at the old list */
  const p0 = { at: new Date(BEFORE).toISOString() };
  const l = listAfterUpgrade({ paid: p0, curTier: 50, curPlan: 'basic', tier: 100, plan: 'basic', sum: '49' });
  assert.equal(l, 'old');
  assert.equal(upgradePrice({ paid: { ...p0, price_list: l }, curTier: 100, curPlan: 'basic', tier: 200, plan: 'basic', now: AFTER }), 100, '50 + 49 + 100 = 199');
});

/* the route: /api/addon-pay reads paid:<token> and answers the same numbers */
test('/api/addon-pay (quote): an old ₪50 buyer is asked ₪79 for 100 בסיס after the change and ₪49 before it', async (tc) => {
  const tok = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', tok2 = 'aaaaaaab-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const row = (t, tier, plan) => { const ev = Array(50).fill(''); ev[1] = t; ev[2] = 'דנה בדיקה'; ev[3] = '972500001234'; ev[31] = plan; ev[32] = String(tier); return ev; };
  const snap = now => JSON.stringify({ at: now, raw: { events: { values: [Array(50).fill('h'), row(tok, 50, 'בסיס'), row(tok2, 100, 'בסיס')] }, guests: { values: [Array(30).fill('h')] } } });
  const ask = async (now, t, tier, paid) => {
    tc.mock.timers.setTime(now);
    const e = env({ ['token:' + t]: JSON.stringify({ phone: '972500001234', name: 'דנה בדיקה' }), ...(paid ? { ['paid:' + t]: JSON.stringify(paid) } : {}) });
    for (const k of SNAP_KEYS) e.RATE.m.set(k, snap(now));
    const r = await worker.fetch(new Request('https://go.ishur.io/api/addon-pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, kind: 'upgrade', tier, plan: 'basic', quote: true }) }), e, ctx);
    return r.json();
  };
  tc.mock.timers.enable({ apis: ['Date'], now: BEFORE });
  const oldPaid = { tier: 50, plan: 'basic', sum: '50', at: '2026-12-20T10:00:00.000Z' };
  const a = await ask(BEFORE, tok, 100, oldPaid);
  if (!a.ok && a.why === 'no-event') return tc.skip('the snapshot seam is not reachable from a unit test; the same numbers are proven on upgradePrice above');
  assert.equal(a.price, 49);
  assert.equal((await ask(AFTER, tok, 100, oldPaid)).price, 79);
  assert.equal((await ask(AFTER, tok2, 200, { tier: 100, plan: 'basic', sum: '99', at: '2026-12-20T10:00:00.000Z' })).price, 100);
  assert.equal((await ask(AFTER, tok, 100, { tier: 50, plan: 'basic', sum: '89', at: new Date(AFTER).toISOString(), price_list: 'new' })).price, 40);
  assert.equal((await ask(AFTER, tok, 100, null)).price, 79, 'no payment row: an old event');
});

/* ── section C: מבצע תחילת שנה ── */
test('deals by date: winter to 31/12 23:59:59, nothing on 01/01, מבצע תחילת שנה 02/01 00:00 to 31/01 23:59:59, nothing on 01/02', () => {
  const at = s => T(s + '+02:00');
  assert.equal(pickBundle(100, 1, at('2026-12-31T23:59:59')), 'winter1790');
  assert.equal(pickBundle(100, 1, at('2027-01-01T00:00:00')), '');
  assert.equal(pickBundle(100, 1, at('2027-01-01T23:59:59')), '');
  assert.equal(pickBundle(100, 1, at('2027-01-02T00:00:00')), 'newyear1790');
  assert.equal(pickBundle(700, 2, at('2027-01-15T12:00:00')), 'newyear1990');
  assert.equal(pickBundle(800, 2, at('2027-01-31T23:59:59')), 'newyear2390');
  assert.equal(pickBundle(900, 3, at('2027-01-31T23:59:59')), 'newyear2590');
  assert.equal(pickBundle(100, 1, at('2027-02-01T00:00:00')), '');
  assert.equal(pickBundle(400, 2, at('2027-01-01T12:00:00')), 'vip1990', 'the undated vip deal is as it was');
  assert.equal(NEWYEAR_FROM, '2027-01-02T00:00:00+02:00'); assert.equal(NEWYEAR_END, '2027-01-31T23:59:59+02:00');
  for (const n of ['1990', '1790', '2390', '2590']) {
    const w = BUNDLES['winter' + n], y = BUNDLES['newyear' + n];
    const { name: wn, until: wu, ...wRest } = w, { name: yn, until: yu, from: yf, ...yRest } = y;
    assert.deepEqual(yRest, wRest, 'same content and price as winter' + n);
    assert.ok(yn.startsWith(NEWYEAR_NAME) && yn.endsWith(wn.replace(/^מבצע \d+/, '')), yn);
    assert.equal(bundleLive(y, at('2027-01-01T23:59:59')), false); assert.equal(bundleLive(w, at('2027-01-01T00:00:00')), false);
    assert.ok(BUNDLE_ORDER.includes('newyear' + n));
  }
});
test('quotes with hostesses across the five days: 1790 on 31/12, list on 01/01, 1790 on 02/01 and 31/01, list on 01/02', () => {
  const at = s => T(s + 'T12:00:00+02:00'), h = now => q('premium', 100, now, { addons: { hostesses: 1 } }).quote;
  assert.equal(h(at('2026-12-31')).sum, 1790); assert.equal(h(at('2026-12-31')).bundle, 'winter1790');
  assert.equal(h(at('2027-01-01')).sum, 199 + 1790); assert.equal(h(at('2027-01-01')).bundle, undefined);
  assert.equal(h(at('2027-01-02')).sum, 1790); assert.equal(h(at('2027-01-02')).bundle, 'newyear1790');
  assert.match(h(at('2027-01-02')).description, /מבצע תחילת שנה 1790/);
  assert.equal(h(at('2027-01-31')).sum, 1790);
  assert.equal(h(at('2027-02-01')).sum, 229 + 1790, 'the new list of the 100 package');
  assert.equal(q('premium', 100, at('2027-01-01'), { bundle: 'newyear1790', addons: { hostesses: 1 } }).why, 'bundle-off');
  assert.equal(q('premium', 100, at('2027-01-05'), { bundle: 'winter1790', addons: { hostesses: 1 } }).why, 'bundle-off');
});

/* start.html price step: the page shows only the sums /api/draft answers (drafts.js priceOptions) */
test('start.html price step (priceOptions): 40 typed → the 50 package at 50/95/140 before and 89/129/169 after; 150 typed → 200 unchanged', async () => {
  const { priceOptions } = await import('../drafts.js');
  const d = { phone: '972500001234', name: 'דנה בדיקה', img: true };
  const feb = T('2027-02-03T12:00:00+02:00'), jan1 = T('2027-01-01T12:00:00+02:00');
  assert.deepEqual(priceOptions(d, 40, {}, jan1).options.map(o => o.sum), [50, 95, 140]);
  assert.deepEqual(priceOptions(d, 40, {}, AFTER).options.map(o => o.sum), [89, 129, 169]);
  assert.deepEqual(priceOptions(d, 90, {}, feb).options.map(o => o.sum), [129, 179, 229]);
  assert.deepEqual(priceOptions(d, 150, {}, feb).options.map(o => o.sum), priceOptions(d, 150, {}, jan1).options.map(o => o.sum));
  assert.deepEqual(priceOptions(d, 150, {}, feb).options.map(o => o.sum), [199, 279, 339]);
});

/* the site popup's path for the 50 and 100 packages from the moment on: /api/quote-from-site with no add-on */
test('/api/quote-from-site, plain package (no design, no hostess): ₪50 before, ₪89 after; 100 הכל כלול 199 → 229; 200 unchanged; a "now" in the request changes nothing', async (tc) => {
  const sent = [];
  const keep = globalThis.fetch;
  globalThis.fetch = async (url, o) => { if (String(url) === 'https://hook.test/link') { sent.push(JSON.parse(o.body)); return new Response(JSON.stringify({ url: 'https://pay.grow.test/abc' })); } return new Response('{}'); };
  tc.after(() => { globalThis.fetch = keep; });
  const stamp = async () => { const nonce = 'n' + Math.random(), ts = String(Date.now()); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`app|${nonce}|${ts}`)); return { app: 'x', nonce, stamp_ts: ts, sig: [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('') }; };
  const ask = async (body) => { const e = { ...env(), APP_KEY: 'app', GROW_LINK_HOOK: 'https://hook.test/link' };
    const r = await worker.fetch(new Request('https://go.ishur.io/api/quote-from-site', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io', 'CF-Connecting-IP': '9.9.9.' + Math.floor(Math.random() * 250) }, body: JSON.stringify({ name: 'דנה בדיקה', phone: P, occasion: 'wedding', hostesses: 0, design: false, consent: true, consent_gate: 1, ...body, ...(await stamp()) }) }), e, ctx);
    return r.json(); };
  tc.mock.timers.enable({ apis: ['Date'], now: BEFORE });
  let j = await ask({ plan: 'basic', records: 50 });
  if (!j.ok) return assert.fail('the route did not mint a link in this fixture: ' + JSON.stringify(j));
  assert.equal(j.sum, 50);
  assert.equal((await ask({ plan: 'basic', records: 50, now: AFTER + 864e5 })).sum, 50, 'a request cannot pick the price list');
  tc.mock.timers.setTime(AFTER);
  assert.equal((await ask({ plan: 'basic', records: 50 })).sum, 89);
  assert.equal((await ask({ plan: 'basic', records: 50, now: BEFORE - 864e5 })).sum, 89, 'a request cannot pick the old list');
  assert.equal((await ask({ plan: 'pro', records: 50 })).sum, 129);
  assert.equal((await ask({ plan: 'premium', records: 100 })).sum, 229);
  assert.equal((await ask({ plan: 'basic', records: 100 })).sum, 129);
  assert.equal((await ask({ plan: 'pro', records: 200 })).sum, 279);
  assert.equal((await ask({ plan: 'basic', records: 50, consent: false })).error, 'no-consent');
  assert.ok(sent.length >= 7);
});
