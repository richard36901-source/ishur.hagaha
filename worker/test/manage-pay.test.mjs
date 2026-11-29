// node --test worker/test/manage-pay.test.mjs — 29/11 "ניהול לקוח": what the event got (free vs paid), payment links
// (custom title, fixed board items, special price), one send to the client with the night / Shabbat / 24h rules,
// idempotency, the IPN of a custom link, and the board's gifts_from_us. Grow (Make hook), Graph, Slack are stubbed.
import { test, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker, { _parseAddonDesc as parseAddonDesc } from '../index.js';
import { withAccepted } from '../consent.js';
import { classifyAddons, giftsFromUs, addonDesc, upgradeDesc, customDesc, sendGate, customRefOf, GATE_HE } from '../manage-pay.js';
import { termsText } from '../terms.js';

const TOK = 'abcdef12-0000-4000-8000-0000000000aa', T8 = TOK.slice(0, 8);
const PHONE = '972501234567';
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, String(v)]));
  return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }),
    getWithMetadata: async () => ({ value: null }) };
}
function snapshot() {
  const ev = Array(50).fill(''); ev[1] = TOK; ev[2] = 'דנה כהן'; ev[3] = '0501234567'; ev[5] = 'חתונה'; ev[6] = '2027-03-01'; ev[7] = 'כן'; ev[31] = 'פרמיום'; ev[32] = '300'; ev[34] = 'דנה ואבי';
  const g = (i, rsvp) => { const r = Array(31).fill(''); r[28] = TOK; r[2] = 'G' + i; r[3] = 'אורח ' + i; r[4] = '0520000' + String(100 + i); r[15] = rsvp; return r; };
  return { events: { values: [ev] }, guests: { values: [g(1, 'מגיע'), g(2, ''), g(3, ''), g(4, 'לא מגיע')] } };
}
let realFetch, calls = [];
const hookBodies = () => calls.filter(c => c.u === 'https://hook.test/grow-link').map(c => JSON.parse(c.body));
const graphSends = () => calls.filter(c => /graph\.facebook\.com\/v\d+\.\d+\/N\/messages/.test(c.u)).map(c => JSON.parse(c.body));
let tmplStatus = 'REJECTED';
before(() => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); calls.push({ u, body: init.body && typeof init.body === 'string' ? init.body : '' });
    if (u === 'https://hook.test/status') return new Response(JSON.stringify(snapshot()));
    if (u === 'https://hook.test/grow-link') return new Response(JSON.stringify({ url: 'https://pay.grow.link/L' + calls.length }));
    if (u === 'https://hook.test/grow') return new Response('ok', { status: 200 });
    if (/message_templates/.test(u)) return new Response(JSON.stringify({ data: [{ name: 'ishur_kishur_tashlum', status: tmplStatus }] }));
    if (/graph\.facebook\.com\/v\d+\.\d+\/N\/messages/.test(u)) return new Response(JSON.stringify({ messages: [{ id: 'wamid.T' + calls.length }] }));
    return new Response('{}');
  };
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-02T10:00:00+02:00') });   /* Wednesday 10:00 Israel */
});
after(() => { globalThis.fetch = realFetch; mock.timers.reset(); });
beforeEach(() => { calls = []; tmplStatus = 'REJECTED'; mock.timers.setTime(Date.parse('2026-12-02T10:00:00+02:00')); });
const at = iso => mock.timers.setTime(Date.parse(iso));
const env = (init = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', GROW_KEY: 'gk', HOOK_STATUS: 'https://hook.test/status', HOOK_GROW: 'https://hook.test/grow', GROW_LINK_HOOK: 'https://hook.test/grow-link',
  SLACK_ALERT_HOOK: 'https://hook.test/slack', SLACK_HOOK: 'https://hook.test/slack', WA_PHONE_ID_CLIENT: 'N', WA_TOKEN: 'ct',
  RATE: kv(withAccepted({ ['token:' + TOK]: JSON.stringify({ phone: PHONE, name: 'דנה כהן' }), ...init })) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const post = async (e, path, body, key = 'k') => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify({ admin_key: key, ...body }) }), e, ctx); let j = null; try { j = await r.json(); } catch {} return { status: r.status, body: j }; };
const openConv = (minsAgo = 60, line = 'client') => JSON.stringify({ last_in_ts: Date.now() - minsAgo * 60000, last_in_line: line });

/* ── pure: free vs paid ── */
const REC = {
  gaddbonus: '2', gadd: '1',
  addon: JSON.stringify({ n: 52, ref: 'R-ADD', at: '2026-11-20T10:00:00Z', before: 300, after: 352 }),
  callsaddon: JSON.stringify({ ref: 'R-CALLS', at: '2026-11-21T10:00:00Z', sum: 172 }),
  extrasend: JSON.stringify({ at: '2026-11-22T10:00:00Z', scope: 'unanswered', ref: 'admin' }),
  msg: { postpone: JSON.stringify({ ref: 'R-PP', at: '2026-11-23T10:00:00Z', sum: 40 }) },
  hostess: JSON.stringify({ n: 1, ref: 'admin', at: '2026-11-24T10:00:00Z' }),
  design: JSON.stringify({ status: 'paid', ref: 'admin', with: 'grant', at: '2026-11-25T10:00:00Z' }),
  invoices: [{ ref: 'R-ADD', kind: 'תוספת', sum: 65 }, { ref: 'R-CALLS', kind: 'סבב שיחות', sum: 172 }],
};
test('classifyAddons: team grants are free, purchases are paid with their sum, package add-ons are included', () => {
  const it = classifyAddons(REC);
  const by = (src, kind) => it.find(x => x.src === src && (!kind || x.kind === kind));
  assert.deepEqual([by('gaddbonus').status, by('gaddbonus').n], ['free', 2]);
  assert.deepEqual([by('addon').status, by('addon').n, by('addon').sum], ['paid', 50, 65], 'the paid records = addon.n minus what the team granted');
  assert.deepEqual([by('callsaddon').status, by('callsaddon').sum], ['paid', 172]);
  assert.deepEqual([by('extrasend').status, by('extrasend').scope, by('extrasend').label], ['free', 'unanswered', 'שליחה נוספת למתלבטים']);
  assert.deepEqual([by('msgaddon').status, by('msgaddon').sum], ['paid', 40]);
  assert.equal(by('hostess').status, 'free'); assert.equal(by('design').status, 'free');
  /* the older shapes */
  const old = classifyAddons({ callsaddon: '2026-11-01T09:00:00.000Z', extrasend: '2026-11-02T09:00:00.000Z' });
  assert.equal(old.find(x => x.kind === 'calls').status, 'free', 'a plain ISO callsaddon = the old admin grant');
  assert.equal(old.find(x => x.kind === 'extrasend').status, 'included', 'a plain ISO extrasend = bought with the package');
  assert.equal(classifyAddons({ callsaddon: JSON.stringify({ ref: 'PKG1', at: 'x', sum: '' }) })[0].status, 'included', 'calls bought with the package');
  assert.equal(classifyAddons({ callsaddon: JSON.stringify({ ref: 'admin', at: 'x', scope: 'all' }) })[0].status, 'free');
  assert.deepEqual(classifyAddons({}), []);
});
test('giftsFromUs: only free items, and never a ref, a sum or who granted it', () => {
  const g = giftsFromUs(classifyAddons(REC));
  assert.deepEqual(g.map(x => x.kind).sort(), ['design', 'extrasend', 'guests', 'hostess']);
  for (const x of g) { assert.deepEqual(Object.keys(x).sort(), ['at', 'kind', 'label', 'n', 'scope']); }
  assert.ok(!JSON.stringify(g).includes('R-'), 'no payment ref'); assert.ok(!JSON.stringify(g).includes('admin'));
  assert.ok(!g.some(x => x.kind === 'calls' || x.kind === 'postpone'), 'paid add-ons are not gifts');
  /* a round the team armed by hand has no ref (it may be the plan's own round): listed for the team, never a gift */
  const cr = classifyAddons({ callround: JSON.stringify({ at: '2026-12-01', guest_ids: ['a'], set_at: '2026-11-30T10:00:00Z' }) });
  assert.equal(cr[0].status, 'team'); assert.equal(giftsFromUs(cr).length, 0);
  /* the client paid for the extra send, then the team scheduled it through the grant dialog (ref becomes 'admin'): still paid */
  const regrant = classifyAddons({ extrasend: JSON.stringify({ at: 'x', scope: 'unanswered', ref: 'admin' }), invoices: [{ ref: '536647591', kind: 'שליחה נוספת', sum: 50 }] });
  assert.equal(regrant[0].status, 'paid'); assert.equal(giftsFromUs(regrant).length, 0);
  /* a package with 2 hostesses + 1 granted by the team: the gift is ONE hostess */
  const host = classifyAddons({ paid: JSON.stringify({ tier: 300, hostess: 2 }), hostess: JSON.stringify({ n: 3, ref: 'admin', at: 'x' }) });
  assert.deepEqual(giftsFromUs(host).map(g => [g.kind, g.n, g.label]), [['hostess', 1, 'דיילת אחת']]);
  assert.ok(host.some(x => x.kind === 'hostess' && x.status === 'included' && x.n === 2));
});

/* ── pure: every description the admin mints is read back by the IPN as the same add-on ── */
test('descriptions: each board item (also in the legacy words) parses back to its kind, scope and event', () => {
  const L = [['שליחה נוספת לכולם', 'extrasend', 'all'], ['שליחה נוספת למתלבטים', 'extrasend', 'unanswered'], ['סבב שיחות AI למתלבטים', 'calls'], ['סבב שיחות נוסף למי שלא ענה', 'calls'],
    ['הודעת דחייה/עדכון', 'postpone'], ['הודעת ביטול', 'cancel'], ['הפעלת הודעות לנרשמים מהקישור', 'selfreg']];
  for (const [label, kind, scope] of L) for (const lab of [label, termsText(label, 'legacy')]) {
    const a = parseAddonDesc(addonDesc(lab, 40, T8));
    assert.equal(a && a.kind, kind, lab); assert.equal(a.tok8, T8, lab); if (scope) assert.equal(a.scope, scope, lab);
  }
  const u = parseAddonDesc(upgradeDesc('שדרוג חבילה ל-400 מוזמנים הכל כלול', T8));
  assert.deepEqual([u.kind, u.tier, u.plan, u.tok8], ['upgrade', 400, 'premium', T8]);
  assert.equal(customDesc('הדפסת שלטים', T8), 'תשלום נוסף: הדפסת שלטים · ' + T8);
  assert.equal(customRefOf({ cField1: 'ishur-pl:0123456789ab' }), '0123456789ab');
  assert.equal(customRefOf({ cField1: TOK }), '');
});

/* ── pure: the send gate ── */
test('sendGate: night, Shabbat, closed window without template are refused; open window = text; approved template outside', () => {
  const T = iso => Date.parse(iso);
  const open = { last_in_ts: T('2026-12-02T09:00:00+02:00') };
  assert.equal(sendGate({ now: T('2026-12-02T22:00:00+02:00'), conv: open }).error, 'night');
  assert.equal(sendGate({ now: T('2026-12-03T08:30:00+02:00'), conv: open }).error, 'night');
  assert.equal(sendGate({ now: T('2026-12-04T15:00:00+02:00'), conv: open }).error, 'shabbat', 'Friday 15:00');
  assert.equal(sendGate({ now: T('2026-12-05T12:00:00+02:00'), conv: open }).error, 'shabbat', 'Saturday');
  assert.equal(sendGate({ now: T('2026-12-06T05:30:00+02:00'), conv: open }).error, 'shabbat', 'Sunday 05:30');
  assert.equal(sendGate({ now: T('2026-12-02T10:00:00+02:00'), conv: open }).via, 'text');
  const closed = sendGate({ now: T('2026-12-04T10:00:00+02:00'), conv: open });
  assert.deepEqual([closed.ok, closed.error, closed.he], [false, 'window-closed', 'החלון של 24 שעות סגור — העתיקו את הקישור ושלחו ידנית']);
  assert.equal(sendGate({ now: T('2026-12-04T10:00:00+02:00'), conv: open, template: { name: 'x', approved: false } }).error, 'window-closed');
  assert.deepEqual([sendGate({ now: T('2026-12-04T10:00:00+02:00'), conv: open, template: { name: 'x', approved: true } }).via], ['template']);
  assert.equal(sendGate({ now: T('2026-12-02T10:00:00+02:00'), conv: { ...open, last_in_line: 'guests' } }).error, 'window-closed', 'a message to the guests number does not open 4499');
});

/* ── routes ── */
test('event-addons: admin only; lists free vs paid, the package, the board items with prices', async () => {
  const e = env({ ['paid:' + TOK]: JSON.stringify({ tier: 300, plan: 'פרמיום', sum: '379', at: '2026-11-01' }), ['gaddbonus:' + TOK]: '2',
    ['callsaddon:' + TOK]: JSON.stringify({ ref: 'admin', at: '2026-11-21T10:00:00Z', scope: 'all' }),
    ['msgaddon:' + TOK + ':postpone']: JSON.stringify({ ref: 'R-PP', at: '2026-11-23T10:00:00Z', sum: 40 }) });
  assert.equal((await post(e, '/api/admin/event-addons', { token: TOK }, 'nope')).status, 403);
  const r = await post(e, '/api/admin/event-addons', { token: TOK });
  assert.equal(r.status, 200); const j = r.body;
  assert.deepEqual(j.items.map(x => [x.kind, x.status]).sort(), [['calls', 'free'], ['guests', 'free'], ['postpone', 'paid']]);
  assert.equal(j.items.find(x => x.kind === 'postpone').sum, 40);
  assert.equal(j.package.tier, 300);
  assert.ok(j.fixed.find(x => x.key === 'extrasend_all' && x.price > 0 && x.n === 4));
  assert.ok(j.fixed.find(x => x.key === 'calls' && x.n === 2), 'calls for the 2 unanswered');
  assert.ok(j.fixed.some(x => x.kind === 'upgrade'), 'upgrade options');
  assert.ok(!JSON.stringify(j).includes(PHONE), 'the browser never gets the phone');
  assert.equal(j.gate.error, 'window-closed');
});
test('paylink custom: Make gets the client and a marked description; the link is recorded; nothing is sent', async () => {
  const e = env();
  const r = await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'custom', title: 'הדפסת שלטים', sum: 120, link_event: true } });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  const h = hookBodies(); assert.equal(h.length, 1);
  assert.equal(h[0].description, 'תשלום נוסף: הדפסת שלטים · ' + T8); assert.equal(h[0].sum, 120);
  assert.equal(h[0].phone, '0501234567'); assert.match(h[0].cField1, /^ishur-pl:[0-9a-f]{12}$/);
  const id = h[0].cField1.slice(9);
  assert.equal(JSON.parse(e.RATE.m.get('plrec:' + id)).token, TOK);
  assert.equal(JSON.parse(e.RATE.m.get('paylinks:' + TOK)).length, 1);
  assert.equal(graphSends().length, 0);
  /* without the event binding: no tok8 at the end */
  calls = []; await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'custom', title: 'משהו', sum: 10, link_event: false } });
  assert.equal(hookBodies()[0].description, 'תשלום נוסף: משהו');
  /* validation */
  assert.equal((await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'custom', title: 'x', sum: 10 } })).body.error, 'bad-title');
  assert.equal((await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'custom', title: 'כותרת', sum: 0 } })).body.error, 'bad-sum');
});
test('paylink fixed: list price, or a special price with the SAME add-on description (so the payment still activates it)', async () => {
  const e = env();
  const list = (await post(e, '/api/admin/event-addons', { token: TOK })).body.fixed.find(x => x.key === 'calls');
  calls = [];
  const a = await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'fixed', key: 'calls' } });
  assert.equal(a.body.ok, true); const h1 = hookBodies()[0];
  assert.equal(h1.sum, list.price); assert.equal(h1.cField1, TOK);
  calls = [];
  const b = await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'fixed', key: 'calls', override: 5 } });
  assert.equal(b.body.ok, true); assert.equal(b.body.link.override, true); assert.equal(b.body.link.list_price, list.price);
  const h2 = hookBodies()[0];
  assert.equal(h2.sum, 5); assert.equal(h2.description, h1.description);
  const pa = parseAddonDesc(h2.description); assert.equal(pa.kind, 'calls'); assert.equal(pa.tok8, T8);
  assert.equal((await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'fixed', key: 'calls', override: list.price + 1 } })).body.error, 'bad-override');
});
test('paylink-send: refused at night, on Shabbat and with the window closed — and nothing is minted then', async () => {
  const e = env({ ['conv:' + PHONE]: openConv(60) });
  const spec = { mode: 'custom', title: 'הדפסת שלטים', sum: 120 };
  at('2026-12-02T22:30:00+02:00');
  let r = await post(e, '/api/admin/paylink-send', { token: TOK, idem: 'idem-night-1', spec });
  assert.deepEqual([r.body.ok, r.body.error], [false, 'night']);
  at('2026-12-05T11:00:00+02:00');
  r = await post(e, '/api/admin/paylink-send', { token: TOK, idem: 'idem-shab-1', spec });
  assert.deepEqual([r.body.ok, r.body.error], [false, 'shabbat']);
  at('2026-12-04T10:00:00+02:00');   /* Friday morning, the last message was two days ago */
  r = await post(e, '/api/admin/paylink-send', { token: TOK, idem: 'idem-closed-1', spec });
  assert.deepEqual([r.body.ok, r.body.error, r.body.he], [false, 'window-closed', GATE_HE['window-closed']]);
  assert.equal(hookBodies().length, 0, 'no link minted for a refused send'); assert.equal(graphSends().length, 0);
});
test('paylink-send: inside the window one text goes out; the same click twice sends once', async () => {
  const e = env({ ['conv:' + PHONE]: openConv(30) });
  const spec = { mode: 'custom', title: 'הדפסת שלטים', sum: 120 };
  const r = await post(e, '/api/admin/paylink-send', { token: TOK, idem: 'idem-open-001', spec });
  assert.equal(r.body.ok, true, JSON.stringify(r.body)); assert.equal(r.body.via, 'text');
  const g = graphSends(); assert.equal(g.length, 1); assert.equal(g[0].to, PHONE);
  assert.match(g[0].text.body, /^הדפסת שלטים: ₪120\nhttps:\/\/pay\.grow\.link\//);
  const again = await post(e, '/api/admin/paylink-send', { token: TOK, idem: 'idem-open-001', spec });
  assert.equal(again.body.duplicate, true); assert.equal(graphSends().length, 1); assert.equal(hookBodies().length, 1);
  const l = JSON.parse(e.RATE.m.get('paylinks:' + TOK)); assert.equal(l.length, 1); assert.equal(l[0].sent.length, 1); assert.equal(l[0].sent[0].via, 'text');
  /* resend a recorded link by id: no new mint */
  calls = [];
  const re = await post(e, '/api/admin/paylink-send', { token: TOK, idem: 'idem-open-002', id: l[0].id });
  assert.equal(re.body.ok, true); assert.equal(hookBodies().length, 0); assert.equal(graphSends().length, 1);
  assert.equal((await post(e, '/api/admin/paylink-send', { token: TOK, idem: 'x' })).status, 400, 'an idem key is required');
});
test('paylink-send: window closed + an APPROVED client template named in KV → the template, with first name / item / link', async () => {
  tmplStatus = 'APPROVED';
  const e = env({ ['conv:' + PHONE]: openConv(3 * 24 * 60), paylinktmpl: 'ishur_kishur_tashlum' });
  const r = await post(e, '/api/admin/paylink-send', { token: TOK, idem: 'idem-tmpl-001', spec: { mode: 'custom', title: 'הדפסת שלטים', sum: 120 } });
  assert.equal(r.body.ok, true, JSON.stringify(r.body)); assert.equal(r.body.via, 'template');
  const t = graphSends()[0]; assert.equal(t.type, 'template');
  const params = t.template.components.find(c => c.type === 'body').parameters.map(p => p.text);
  assert.equal(params[0], 'דנה'); assert.equal(params[1], 'הדפסת שלטים · ₪120'); assert.match(params[2], /^https:\/\/pay\.grow\.link\//);
});
test('IPN of a custom link: paid for THAT event, never a new event, nothing switched on', async () => {
  const e = env({ ['conv:' + PHONE]: openConv(30) });
  await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'custom', title: 'סבב שיחות מיוחד', sum: 99 } });
  const h = hookBodies()[0];
  const before = [...e.RATE.m.keys()].filter(k => k.startsWith('token:')).length;
  const ipn = await worker.fetch(new Request('https://go.ishur.io/api/grow-ipn?k=gk', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentDesc: h.description, paymentSum: '99', asmachta: 'A-777', payerPhone: '0549999999', fullName: 'מישהו אחר', cField1: h.cField1, cField2: TOK }) }), e, ctx);
  assert.equal(await ipn.text(), 'addon-applied');
  assert.equal([...e.RATE.m.keys()].filter(k => k.startsWith('token:')).length, before, 'no new event token');
  assert.equal(e.RATE.m.get('callsaddon:' + TOK), undefined, 'a free title that says "סבב שיחות" switches nothing on');
  assert.ok(JSON.parse(e.RATE.m.get('plrec:' + h.cField1.slice(9))).paid, 'the record knows it was paid');
});
test('IPN: a custom title that says "עיצוב הזמנה" is still our custom link (not the design flow)', async () => {
  const e = env();
  await post(e, '/api/admin/paylink', { token: TOK, spec: { mode: 'custom', title: 'עיצוב הזמנה נוסף', sum: 79 } });
  const h = hookBodies()[0];
  const ipn = await worker.fetch(new Request('https://go.ishur.io/api/grow-ipn?k=gk', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentDesc: h.description, paymentSum: '79', asmachta: 'A-778', payerPhone: '0501234567', fullName: 'דנה כהן', cField1: h.cField1, cField2: TOK }) }), e, ctx);
  assert.equal(await ipn.text(), 'addon-applied');
  assert.equal(e.RATE.m.get('design:' + TOK), undefined, 'the design flow was not opened');
});
test('status (the board): gifts_from_us lists the free grants only, no refs or sums', async () => {
  const e = env({ ['gaddbonus:' + TOK]: '2', ['callsaddon:' + TOK]: JSON.stringify({ ref: 'R-CALLS', at: '2026-11-21T10:00:00Z', sum: 172 }),
    ['extrasend:' + TOK]: JSON.stringify({ at: '2026-11-22T10:00:00Z', scope: 'unanswered', ref: 'admin' }) });
  const nonce = 'n1', ts = String(Date.now());
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${e.APP_KEY}|${nonce}|${ts}`));
  const sig = [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  const r = await worker.fetch(new Request('https://go.ishur.io/api/status', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify({ token: TOK, app: 'x', nonce, stamp_ts: ts, sig }) }), e, ctx);
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j).slice(0, 200));
  assert.deepEqual(j.gifts_from_us.map(x => [x.kind, x.n, x.scope]).sort(), [['extrasend', 0, 'unanswered'], ['guests', 2, '']]);
  const s = JSON.stringify(j.gifts_from_us); assert.ok(!/R-CALLS|172|admin|ref|sum/.test(s), s);
  assert.equal(j.gifts_from_us.find(x => x.kind === 'extrasend').label, 'שליחה נוספת למתלבטים');
  /* a legacy-terms event (Shoham) reads its old words */
  const e2 = env({ ['gaddbonus:' + TOK]: '2', ['extrasend:' + TOK]: JSON.stringify({ at: '2026-11-22T10:00:00Z', scope: 'unanswered', ref: 'admin' }), ['terms:' + TOK]: 'legacy' });   /* fresh env: the board answer is cached per event */
  const r2 = await worker.fetch(new Request('https://go.ishur.io/api/status', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify({ token: TOK, app: 'x', nonce, stamp_ts: ts, sig }) }), e2, ctx);
  const j2 = await r2.json();
  assert.equal(j2.gifts_from_us.find(x => x.kind === 'extrasend').label, 'שליחה נוספת ללא ענו');
  assert.equal(j2.gifts_from_us.find(x => x.kind === 'guests').label, '2 רשומות נוספות');
  /* nothing given → an empty list (the board hides the block) */
  const e3 = env({ ['callsaddon:' + TOK]: JSON.stringify({ ref: 'R-CALLS', at: 'x', sum: 172 }) });
  const r3 = await worker.fetch(new Request('https://go.ishur.io/api/status', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify({ token: TOK, app: 'x', nonce, stamp_ts: ts, sig }) }), e3, ctx);
  assert.deepEqual((await r3.json()).gifts_from_us, []);
});
