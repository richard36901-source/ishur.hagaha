/* 06/12 Ella Kedoshi: a Grow "Payment Links" IPN carries no cField1 and no "· tok8" suffix.
   The custom link must still be found by phone + sum + title, never become a new event. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickCustom, customRefByIndex, indexCustom, customIndexKey } from '../manage-pay.js';

const kv = () => { const m = new Map(); return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, v); } }; };
const ELLA_IPN = { paymentDesc: 'תשלום נוסף: שליחת Save the Date', paymentSum: '35', asmachta: '539779132', payerPhone: '0507382838', paymentSource: 'Payment Links' };

test('the real Ella IPN finds her minted link by phone + sum + title', async () => {
  const env = { RATE: kv() };
  await env.RATE.put('plrec:74126700ff73', JSON.stringify({ token: '9cc7f9ba-0e65-426b-b7d9-d50848c52bcb', sum: 35 }));
  await indexCustom(env, '972507382838', { id: '74126700ff73', sum: 35, desc: 'תשלום נוסף: שליחת Save the Date · 9cc7f9ba', at: '2026-12-06T11:09:53.290Z' });
  assert.equal(await customRefByIndex(env, ELLA_IPN), '74126700ff73');
});

test('a different sum, title or phone does not match', async () => {
  const env = { RATE: kv() };
  await env.RATE.put('plrec:a1', JSON.stringify({ token: 't', sum: 35 }));
  await indexCustom(env, '0507382838', { id: 'a1', sum: 35, desc: 'תשלום נוסף: שליחת Save the Date · 9cc7f9ba', at: '2026-12-06T11:00:00Z' });
  assert.equal(await customRefByIndex(env, { ...ELLA_IPN, paymentSum: '36' }), '');
  assert.equal(await customRefByIndex(env, { ...ELLA_IPN, paymentDesc: 'תשלום נוסף: משהו אחר' }), '');
  assert.equal(await customRefByIndex(env, { ...ELLA_IPN, payerPhone: '0501111111' }), '');
  assert.equal(await customRefByIndex(env, { ...ELLA_IPN, paymentDesc: '200 מוזמנים הכל כלול' }), '');
});

test('a link already paid is not matched again; the next unpaid one is', async () => {
  const env = { RATE: kv() };
  await env.RATE.put('plrec:old', JSON.stringify({ token: 't', sum: 35, paid: { ref: 'x' } }));
  await env.RATE.put('plrec:new', JSON.stringify({ token: 't', sum: 35 }));
  await indexCustom(env, '0507382838', { id: 'new', sum: 35, desc: 'תשלום נוסף: שליחת Save the Date · 9cc7f9ba', at: '2026-12-06T10:00:00Z' });
  await indexCustom(env, '0507382838', { id: 'old', sum: 35, desc: 'תשלום נוסף: שליחת Save the Date · 9cc7f9ba', at: '2026-12-06T11:00:00Z' });
  assert.equal(await customRefByIndex(env, ELLA_IPN), 'new');
  await env.RATE.put('plrec:new', JSON.stringify({ token: 't', sum: 35, paid: { ref: 'y' } }));
  assert.equal(await customRefByIndex(env, ELLA_IPN), '');
});

test('index key is the normalised phone', () => {
  assert.equal(customIndexKey('050-7382838'), customIndexKey('972507382838'));
  assert.equal(pickCustom([], ELLA_IPN), '');
});
