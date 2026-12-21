/* 22/12/2026 Richard: "תמצא לי ספק אסמס זול יותר" → TextMe behind SMS_PROVIDER. Fake phones and names only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { sendSms, smsProvider, smsConfigured, smsSender } from '../sms-fallback.js';
import { smsSection, expenseMix } from '../bills.js';

const P = '972500005001';
const tm = (x = {}) => ({ SMS_PROVIDER: 'textme', TEXTME_TOKEN: 'tok-test', TEXTME_USER: 'user-test', ...x });
const fake = (answer, status = 200) => { const calls = []; const f = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return { ok: status < 400, status, json: async () => answer }; }; f.calls = calls; return f; };

test('the provider: Telnyx unless SMS_PROVIDER says textme; textme without its token is NOT configured (never a quiet Telnyx send)', () => {
  assert.deepEqual([smsProvider({}), smsProvider(null), smsProvider({ SMS_PROVIDER: 'TextMe' }), smsProvider({ SMS_PROVIDER: 'x' })], ['telnyx', 'telnyx', 'textme', 'telnyx']);
  assert.equal(smsConfigured({ TELNYX_KEY: 'k', TELNYX_SMS_PROFILE: 'p' }), true);
  assert.equal(smsConfigured({ SMS_PROVIDER: 'textme', TELNYX_KEY: 'k', TELNYX_SMS_PROFILE: 'p' }), false);
  assert.equal(smsConfigured(tm()), true);
  assert.deepEqual([smsSender(tm()), smsSender(tm({ TEXTME_SENDER: 'ishurio', TELNYX_SMS_SENDER: 'other' })), smsSender({ TELNYX_SMS_SENDER: 'other' })], ['ishur', 'ishurio', 'other']);
});

test('a TextMe send: one POST to my.textme.co.il/api, Bearer token, local phone form, status 0 + shipment_id = sent', async () => {
  const f = fake({ status: 0, message: 'SMS will be sent', shipment_id: 'S123' });
  const r = await sendSms(tm(), P, 'דוגמה 20.1 לאישור הגעה: https://ishur.io/rsvp.html?g=Ab3dE5gH', { fetch: f, allowTest: true });
  assert.deepEqual(r, { ok: true, id: 'S123', parts: 1 });
  assert.equal(f.calls.length, 1);
  const c = f.calls[0];
  assert.equal(c.url, 'https://my.textme.co.il/api');
  assert.deepEqual([c.init.method, c.init.headers.Authorization, c.init.headers['Content-Type']], ['POST', 'Bearer tok-test', 'application/json']);
  assert.deepEqual(c.body, { sms: { user: { username: 'user-test' }, source: 'ishur', destinations: { phone: '0500005001' }, message: 'דוגמה 20.1 לאישור הגעה: https://ishur.io/rsvp.html?g=Ab3dE5gH' } });
});

test('TextMe refusals are failures even on HTTP 200, with no second request; nothing leaves without a token, on staging, or to a landline', async () => {
  for (const [ans, want] of [[{ status: 4, message: 'Not enough credit' }, 'textme-4 Not enough credit'], [{ status: 515, message: 'Sender not verified' }, 'textme-515 Sender not verified'], [{ status: 0, message: 'no id' }, 'textme-0 no id']]) {
    const f = fake(ans); const r = await sendSms(tm(), P, 'x', { fetch: f, allowTest: true });
    assert.deepEqual([r.ok, r.error, f.calls.length], [false, want, 1]);
  }
  const f500 = fake(null, 500); assert.equal((await sendSms(tm(), P, 'x', { fetch: f500, allowTest: true })).error, 'http-500');
  const down = async () => { throw new Error('net'); };
  assert.equal((await sendSms(tm(), P, 'x', { fetch: down, allowTest: true })).error, 'unreachable');
  const f = fake({ status: 0, shipment_id: 'S' });
  assert.equal((await sendSms({ SMS_PROVIDER: 'textme', TELNYX_KEY: 'k', TELNYX_SMS_PROFILE: 'p' }, P, 'x', { fetch: f, allowTest: true })).error, 'not-configured');
  assert.equal((await sendSms(tm(), '97221234567', 'x', { fetch: f, allowTest: true })).error, 'not-il-mobile');
  assert.equal((await sendSms(tm(), P, 'x', { fetch: f })).error, 'test-phone');
  const stg = await sendSms(tm({ STAGING: '1', ENVIRONMENT: 'staging' }), P, 'x', { fetch: f, allowTest: true });
  assert.equal(f.calls.length, 0, 'none of these reached TextMe: ' + JSON.stringify(stg));
});

test('the bills page names the vendor that sent: TextMe is its own package, marked as an estimate', () => {
  const smscost = { 'smscost:2026-12-22': '16' };
  const a = smsSection({ smscost, month: '2026-12', asOf: 'x' }), b = smsSection({ smscost, month: '2026-12', asOf: 'x', provider: 'textme' });
  assert.deepEqual([a.he, a.estimated, b.he, b.estimated], ['SMS לאורחים (Telnyx)', false, 'SMS לאורחים (TextMe)', true]);
  assert.equal(a.ils, b.ils);
  const row = expenseMix({ sms: b, month: '2026-12' }).rows.find(r => r.key === 'sms');
  assert.deepEqual([row.he, row.estimated, row.ils], ['SMS לאורחים (TextMe)', true, b.ils]);
});
