/* AUT-1236 (15/12/2026): closings go back to Meta.
   1. a CRM stage event for instant-form leads (lead_id), once per lead + status
   2. a manual client who really paid reports a Purchase
   3. the Purchase carries the browser ids kept on the lead + external_id + lead_id
   Everything is off without META_CRM_EVENTS = "1"; tests and staging-without-a-test-code never send. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capiLeadStage, leadStageToMeta, capiSkip, capiBody, capiPurchase, keepLeadMatch, leadMetaIds, LEAD_STAGE_EVENT, crmEventsOn, boardStatusToMeta, BOARD_LABEL_STAGE, metaAds } from '../ads.js';
import { logStatus, onBoardStatus } from '../lead-status-log.js';
import { MONDAY_TO_STATUS } from '../crm.js';
import { kvStore, withLeadStatusHook, onLeadStatus } from '../store.js';
import { createManualClient } from '../manual-client.js';

function memKv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
}
const LEAD = '1234567890123456789';   /* 19 digits: past what a JS number holds exactly */
const PHONE = '972541112233';          /* not a test phone */
const envOn = (over = {}) => ({ META_ADS_TOKEN: 't', META_CRM_EVENTS: '1', RATE: memKv(), ...over });
const catcher = (ok = true) => { const calls = []; const fn = async (e, path, method, payload) => { calls.push({ path, method, payload, ev: JSON.parse(payload.data)[0], raw: payload.data }); return { ok, status: ok ? 200 : 400, data: ok ? {} : { error: { message: 'bad' } } }; }; fn.calls = calls; return fn; };

test('the switch is off by default: nothing is sent', async () => {
  const send = catcher(); const env = envOn({ META_CRM_EVENTS: undefined });
  assert.equal(crmEventsOn(env), false);
  assert.deepEqual(await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'new' }, { metaAds: send }), { skip: 'off' });
  assert.equal(send.calls.length, 0);
});

test('1 · a stage event: system_generated, lead_id as a bare integer, hashed phone + mail, crm custom data', async () => {
  const send = catcher(); const env = envOn();
  const r = await capiLeadStage(env, { leadId: LEAD, phone: PHONE, email: ' A@b.co ', status: 'talking', createdAt: '2026-12-01T10:00:00Z', now: Date.parse('2026-12-15T10:00:00Z') }, { metaAds: send });
  assert.equal(r.sent, 'LeadContacted');
  const c = send.calls[0], ev = c.ev;
  assert.equal(c.method, 'POST'); assert.match(c.path, /\/events$/);
  assert.equal(ev.action_source, 'system_generated'); assert.equal(ev.event_name, 'LeadContacted');
  assert.ok(c.raw.includes('"lead_id":' + LEAD + ','), 'the id is not quoted and not rounded');
  assert.match(ev.user_data.ph[0], /^[0-9a-f]{64}$/); assert.match(ev.user_data.em[0], /^[0-9a-f]{64}$/);
  assert.deepEqual(ev.custom_data, { event_source: 'crm', lead_event_source: 'ishur' });
  assert.equal(ev.event_id, 'ls_' + LEAD + '_talking');
  assert.equal(c.payload.test_event_code, undefined);
});

test('1 · every status has an event; a closing carries value and ILS', async () => {
  assert.deepEqual(Object.keys(LEAD_STAGE_EVENT).sort(), ['closed', 'lost', 'new', 'not_relevant', 'quoted', 'talking']);
  /* no stage reuses a name the pixel already sends, so the site's own counts do not move */
  for (const n of Object.values(LEAD_STAGE_EVENT)) assert.ok(!['Lead', 'LeadStart', 'InitiateCheckout', 'Purchase', 'PageView'].includes(n), n);
  assert.equal(new Set(Object.values(LEAD_STAGE_EVENT)).size, 6);
  const send = catcher(); const env = envOn();
  for (const st of Object.keys(LEAD_STAGE_EVENT)) await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: st, value: 399 }, { metaAds: send });
  assert.equal(send.calls.length, 6);
  const closed = send.calls.find(c => c.ev.event_name === 'LeadConverted').ev;
  assert.equal(closed.custom_data.value, 399); assert.equal(closed.custom_data.currency, 'ILS');
  for (const c of send.calls.filter(c => c.ev.event_name !== 'LeadConverted')) assert.equal(c.ev.custom_data.value, undefined);
});

test('1 · dedupe: the same lead + status goes once; another status goes; a failed send can go again', async () => {
  const send = catcher(); const env = envOn();
  assert.ok((await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'new' }, { metaAds: send })).sent);
  assert.deepEqual(await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'new' }, { metaAds: send }), { skip: 'already-sent' });
  assert.ok((await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'quoted' }, { metaAds: send })).sent);
  assert.equal(send.calls.length, 2);
  const bad = catcher(false); const env2 = envOn();
  assert.ok((await capiLeadStage(env2, { leadId: LEAD, phone: PHONE, status: 'new' }, { metaAds: bad })).error);
  assert.equal(env2.RATE.m.has('capils:' + LEAD + ':new'), false, 'a refused event leaves no mark');
  assert.ok((await capiLeadStage(env2, { leadId: LEAD, phone: PHONE, status: 'new' }, { metaAds: send })).sent);
});

test('1 · event_time is never before the lead was created', async () => {
  const send = catcher(); const env = envOn();
  const now = Date.parse('2026-12-15T10:00:00Z');
  await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'new', createdAt: '2026-12-15T10:05:00Z', now }, { metaAds: send });
  assert.equal(send.calls[0].ev.event_time, Math.floor(Date.parse('2026-12-15T10:05:00Z') / 1000));
  await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'talking', createdAt: '2026-12-01T10:00:00Z', now }, { metaAds: send });
  assert.equal(send.calls[1].ev.event_time, Math.floor(now / 1000));
});

test('tests never reach Meta: test phone, TEST- ref, simulated, test tag, staging without a test code', async () => {
  const env = envOn();
  assert.equal(capiSkip(env, { phone: '972500005001' }), 'test-phone');
  assert.equal(capiSkip(env, { phone: PHONE, ref: 'TEST-1' }), 'test-ref');
  assert.equal(capiSkip(env, { phone: PHONE, simulated: true }), 'simulated');
  assert.equal(capiSkip(env, { phone: PHONE, tags: ['בדיקה'] }), 'test-tag');
  assert.equal(capiSkip(envOn({ STAGING: '1' }), { phone: PHONE }), 'staging-without-test-code');
  assert.equal(capiSkip(envOn({ STAGING: '1', META_TEST_EVENT_CODE: 'TEST123' }), { phone: PHONE }), '');
  assert.equal(capiSkip(env, { phone: PHONE }), '');
  const send = catcher();
  assert.deepEqual(await capiLeadStage(env, { leadId: LEAD, phone: '972500005001', status: 'new' }, { metaAds: send }), { skip: 'test-phone' });
  assert.equal(send.calls.length, 0);
  assert.equal(capiBody(envOn({ META_TEST_EVENT_CODE: 'TEST123' }), { a: 1 }).test_event_code, 'TEST123');
});

test('1 · only a lead with a Meta lead id is reported; the id comes from the record or from mleadid:<phone>', async () => {
  const send = catcher(); const env = envOn();
  assert.deepEqual(await leadStageToMeta(env, { phone: PHONE, status: 'talking', source: 'web' }, { metaAds: send }), { skip: 'not-a-meta-form-lead' });
  await env.RATE.put('mleadid:' + PHONE, JSON.stringify({ id: LEAD, at: '2026-12-10T08:00:00Z' }));
  assert.ok((await leadStageToMeta(env, { phone: PHONE, status: 'talking', source: 'meta_form' }, { metaAds: send })).sent);
  const env2 = envOn();
  assert.ok((await leadStageToMeta(env2, { phone: PHONE, status: 'closed', paid_sum: 249, origin: { meta_lead_id: LEAD } }, { metaAds: send })).sent);
  assert.equal(send.calls[1].ev.custom_data.value, 249);
});

test('1 · the store tells the hook about a real status change only, and a failing hook never fails the write', async () => {
  const seen = [];
  onLeadStatus(async (env, row, prev) => { seen.push([prev ? prev.status : null, row.status]); throw new Error('meta is down'); });
  try {
    const s = withLeadStatusHook({}, kvStore(memKv()));
    await s.upsert('leads', { id: 'L1', phone: PHONE, status: 'new', tags: [] });
    await s.upsert('leads', { id: 'L1', name: 'בדיקה' });               /* no status in the patch */
    await s.upsert('leads', { id: 'L1', status: 'new' });               /* same status */
    const row = await s.upsert('leads', { id: 'L1', status: 'talking' });
    assert.equal(row.status, 'talking');
    assert.deepEqual(seen, [[null, 'new'], ['new', 'talking']]);
    /* a closing that gets its paid sum later is told once more; the same sum again is not */
    await s.upsert('leads', { id: 'L1', status: 'closed' });
    await s.upsert('leads', { id: 'L1', status: 'closed', paid_sum: 249 });
    await s.upsert('leads', { id: 'L1', status: 'closed', paid_sum: 249 });
    assert.deepEqual(seen.slice(2), [['talking', 'closed'], ['closed', 'closed']]);
  } finally { onLeadStatus(null); }
});

test('1 · with the switch off the store does no extra read and tells nobody', async () => {
  const seen = []; let on = false;
  onLeadStatus(async (env, row) => { seen.push(row.status); }, () => on);
  try {
    const kv = memKv(); let gets = 0; const s0 = kvStore(kv); const g = s0.get.bind(s0); s0.get = async (...a) => { gets++; return g(...a); };
    const s = withLeadStatusHook({}, s0);
    await s.upsert('leads', { id: 'L2', phone: PHONE, status: 'new', tags: [] });
    assert.equal(gets, 0); assert.deepEqual(seen, []);
    on = true;
    await s.upsert('leads', { id: 'L2', status: 'talking' });
    assert.equal(gets, 1); assert.deepEqual(seen, ['talking']);
  } finally { onLeadStatus(null); }
});

test('1 · a closing waits for the money: no value = nothing sent and nothing locked; with the sum it goes once', async () => {
  const send = catcher(); const env = envOn();
  assert.deepEqual(await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'closed', value: 0 }, { metaAds: send }), { skip: 'closed-without-value' });
  assert.equal(send.calls.length, 0); assert.equal(env.RATE.m.has('capils:' + LEAD + ':closed'), false);
  assert.equal((await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'closed', value: 249 }, { metaAds: send })).sent, 'LeadConverted');
  assert.deepEqual(await capiLeadStage(env, { leadId: LEAD, phone: PHONE, status: 'closed', value: 249 }, { metaAds: send }), { skip: 'already-sent' });
  assert.equal(send.calls.length, 1); assert.equal(send.calls[0].ev.custom_data.value, 249);
});

test('1 · the leads board: its labels map like crm.js, a change is offered for a Meta-form lead only, a closing takes the paid sum', async () => {
  assert.deepEqual(BOARD_LABEL_STAGE, MONDAY_TO_STATUS);
  const send = catcher(); const env = envOn();
  const lead = { phone: PHONE, email: 'a@b.co', created_at: '2026-12-10T08:00:00Z' };
  const store = { rows: {}, get: async (t, id) => store.rows[id] || null };
  assert.deepEqual(await boardStatusToMeta(env, lead, 'שיחה חוזרת', { metaAds: send, store }), { skip: 'not-a-meta-form-lead' });
  await env.RATE.put('mleadid:' + PHONE, JSON.stringify({ id: LEAD, at: '2026-12-10T08:00:00Z' }));
  assert.equal((await boardStatusToMeta(env, lead, 'שיחה חוזרת', { metaAds: send, store })).sent, 'LeadContacted');
  assert.deepEqual(await boardStatusToMeta(env, lead, 'בטיפול', { metaAds: send, store }), { skip: 'already-sent' });   /* the same stage */
  assert.deepEqual(await boardStatusToMeta(env, lead, 'דיילות', { metaAds: send, store }), { skip: 'label-without-stage' });
  assert.deepEqual(await boardStatusToMeta(env, lead, 'סגר', { metaAds: send, store }), { skip: 'closed-without-value' });
  store.rows['L' + PHONE] = { paid_sum: 399 };
  assert.equal((await boardStatusToMeta(env, lead, 'סגר', { metaAds: send, store })).sent, 'LeadConverted');
  assert.equal(send.calls[1].ev.custom_data.value, 399);
  assert.deepEqual(await boardStatusToMeta(envOn({ META_CRM_EVENTS: '0' }), lead, 'סגר', { metaAds: send, store }), { skip: 'off' });
  assert.equal(send.calls.length, 2);
});

test('1 · the status log tells the hook after it wrote the change, and a failing hook never fails the log', async () => {
  const seen = []; const env = { RATE: memKv() };
  onBoardStatus(async (e, x) => { seen.push(x); throw new Error('meta is down'); });
  try {
    assert.equal(await logStatus(env, '123', 'חדש', 'סגר', { now: 1000, via: 'webhook' }), true);
    assert.equal(await logStatus(env, '123', 'סגר', 'סגר', { now: 2000 }), false);   /* not a change */
    assert.deepEqual(seen, [{ itemId: '123', from: 'חדש', to: 'סגר', via: 'webhook' }]);
    assert.ok(env.RATE.m.has('lsc:123:1000'));
  } finally { onBoardStatus(null); }
});

test('staging never writes real data to Meta: no test code = refused, a non-event write = refused, an event gets the test code', async () => {
  const realFetch = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: init.body ? Object.fromEntries(init.body) : null }); return new Response('{}', { status: 200 }); };
  try {
    const st = { META_ADS_TOKEN: 't', STAGING: '1' };
    assert.equal((await metaAds(st, '/123/events', 'POST', { data: [{ a: 1 }] })).ok, false);
    assert.equal((await metaAds({ ...st, META_TEST_EVENT_CODE: 'TEST1' }, '/23850000000000000', 'POST', { status: 'DELETED' })).ok, false);
    assert.equal(sent.length, 0, 'nothing left the worker');
    await metaAds({ ...st, META_TEST_EVENT_CODE: 'TEST1' }, '/123/events', 'POST', { data: [{ a: 1 }] });
    assert.equal(sent[0].body.test_event_code, 'TEST1');
    await metaAds(st, '/act_1/insights', 'GET');
    assert.equal(sent.length, 2, 'reads still pass');
    /* production: the body is exactly what the caller gave */
    await metaAds({ META_ADS_TOKEN: 't', META_TEST_EVENT_CODE: 'TEST1' }, '/123/events', 'POST', { data: [{ a: 1 }] });
    assert.deepEqual(Object.keys(sent[2].body), ['data']);
  } finally { globalThis.fetch = realFetch; }
});

test('2 · a manual client who paid reports a Purchase by the manual ref; a gift and an unpaid one do not', async () => {
  const src = readFileSync(new URL('../manual-client.js', import.meta.url), 'utf8');
  assert.match(src, /if \(v\.paid && v\.method !== 'none' && v\.total > 0 && d\.reportPurchase\) meta = await d\.reportPurchase\(env, \{ phone: v\.phone, value: v\.total, ref \}\)/);
  const idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(idx, /reportPurchase: async \(e, x\) => \{ if \(!crmEventsOn\(e\)\) return \{ skip: 'off' \}; const why = capiSkip\(e, \{ phone: x\.phone, ref: x\.ref \}\); if \(why\) return \{ skip: why \}; await capiPurchase\(e, \{ phone: x\.phone, value: x\.value, ref: x\.ref, source: 'system' \}\)/);
  /* the real function with a stub pipeline */
  const run = async (body) => {
    const RATE = memKv(); const reported = [];
    const d = { manager: true, user: 'u', uuid: () => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', now: () => Date.parse('2026-12-15T10:00:00Z'),
      runPayment: async f => { await RATE.put('grow:' + f.asmachta, '11111111-2222-3333-4444-555555555555'); return new Response('ok', { status: 200 }); },
      reportPurchase: async (e, x) => { reported.push(x); return { sent: true }; } };
    const r = await createManualClient({ RATE }, body, d);
    return { r, reported };
  };
  const base = { name: 'לקוח בדיקה', phone: '0541112233', records: 100, plan: 'basic' };
  const paid = await run({ ...base, method: 'bit', total: 99 });
  assert.equal(paid.r.ok, true, JSON.stringify(paid.r));
  assert.equal(paid.reported.length, 1);
  assert.equal(paid.reported[0].ref, 'MANUAL-aaaaaaaabbbb'); assert.equal(paid.reported[0].value, 99); assert.equal(paid.reported[0].phone, PHONE);
  const zero = await run({ ...base, method: 'cash', total: 0 });
  assert.equal(zero.r.ok, true, JSON.stringify(zero.r)); assert.equal(zero.reported.length, 0, 'nothing paid, nothing reported');
  const gift = await run({ ...base, method: 'none', total: 0 });
  assert.equal(gift.r.ok, true, JSON.stringify(gift.r));
  assert.equal(gift.reported.length, 0, 'a gift is not a purchase');
});

test('2 + 3 · the Purchase: a manual one is system_generated with event_id pur_<ref>; with the switch on it carries the kept ids', async () => {
  const realFetch = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: Object.fromEntries(init.body) }); return new Response('{}', { status: 200 }); };
  try {
    const env = envOn();
    await keepLeadMatch(env, PHONE, { fbp: 'fb.1.1.2', fbc: 'fb.1.1.CLICK', ip: '1.2.3.4', ua: 'UA' });
    await keepLeadMatch(env, PHONE, { fbp: 'fb.1.9.9', fbc: 'fb.1.9.LATER' });   /* the first click stays */
    await env.RATE.put('mleadid:' + PHONE, JSON.stringify({ id: LEAD, at: '2026-12-10T08:00:00Z' }));
    assert.equal((await leadMetaIds(env, PHONE)).fbc, 'fb.1.1.CLICK');
    await capiPurchase(env, { phone: PHONE, value: 399, ref: 'MANUAL-abc', source: 'system' });
    await capiPurchase(env, { phone: PHONE, email: 'a@b.co', value: 249, ref: 'R1' });
    const [man, web] = sent.map(x => JSON.parse(x.body.data)[0]);
    assert.equal(man.action_source, 'system_generated'); assert.equal(man.event_source_url, undefined); assert.equal(man.event_id, 'pur_MANUAL-abc'); assert.equal(man.custom_data.value, 399);
    assert.equal(web.action_source, 'website'); assert.equal(web.event_id, 'pur_R1');
    assert.equal(web.user_data.fbp, 'fb.1.1.2'); assert.equal(web.user_data.fbc, 'fb.1.1.CLICK'); assert.equal(web.user_data.client_ip_address, '1.2.3.4'); assert.equal(web.user_data.client_user_agent, 'UA');
    assert.match(web.user_data.external_id[0], /^[0-9a-f]{64}$/);
    assert.ok(sent[1].body.data.includes('"lead_id":' + LEAD), 'the instant-form lead id rides on the purchase');
    /* switch off: exactly the old event */
    sent.length = 0;
    await capiPurchase({ META_ADS_TOKEN: 't', RATE: env.RATE }, { phone: PHONE, email: 'a@b.co', value: 249, ref: 'R2' });
    const old = JSON.parse(sent[0].body.data)[0];
    assert.deepEqual(Object.keys(old.user_data).sort(), ['em', 'ph']); assert.equal(old.action_source, 'website'); assert.equal(old.event_source_url, 'https://ishur.io/thanks.html');
    assert.equal(sent[0].body.test_event_code, undefined);
  } finally { globalThis.fetch = realFetch; }
});

test('wiring: the pull keeps the lead id, the site form keeps the browser ids, the store hook is registered', () => {
  const idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(idx, /await env\.RATE\.put\('mleadid:' \+ phone, JSON\.stringify\(\{ id: String\(l\.id\), at: l\.created_time \}\)/);
  assert.match(idx, /if \(crmEventsOn\(env\) && stampFields\.phone\) await keepLeadMatch\(env, stampFields\.phone, capiX\)/);
  assert.match(idx, /onLeadStatus\(\(env, row\) => leadStageToMeta\(env, row\), env => crmEventsOn\(env\)\);/);
  assert.match(idx, /onBoardStatus\(async \(env, x\) => \{ if \(!crmEventsOn\(env\)\) return; const lead = await storedLead\(env, x\.itemId\); if \(lead\) await boardStatusToMeta\(env, lead, x\.to\); \}\);/);
  assert.match(idx, /if \(phone && crmEventsOn\(env\)\) await capiLeadStage\(env, \{ leadId: String\(l\.id\), phone, email, status: 'new', createdAt: l\.created_time \}\)/);
  /* the Grow purchase call is untouched */
  assert.match(idx, /if \(!flat\._simulated\) \{ try \{ await capiPurchase\(env, \{ phone, email, value: parseFloat\(sum\) \|\| 0, ref \}\); \} catch \{\} \}/);
});
