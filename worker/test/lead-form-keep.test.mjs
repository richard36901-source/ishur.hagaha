// node --test worker/test/lead-form-keep.test.mjs — 19/12 Richard: "שליד לא יאבד כש-Make לא מאשר את הכתיבה לגיליון".
// A signed site-form lead that Make refuses (HTTP 500) or cannot be reached for is kept in our own system with nochase
// (no automatic WhatsApp template), the sheet write is queued for retry, and the daily cap holds. Fake names, fake hook.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const RealDate = Date; const NOW = RealDate.parse('2026-12-17T10:00:00Z');   /* a Thursday, 12:00 in Israel */
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
globalThis.Date = FakeDate;
const { default: worker } = await import('../index.js');

function kv() { const m = new Map(); return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) }; }
let realFetch, mode = 'refuse', templates = 0;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async (u, init = {}) => {
  const s = String(u);
  if (s === 'https://hook.test/leads') { if (mode === 'throw') throw new Error('network'); return new Response('no', { status: 500 }); }
  if (/graph\.facebook\.com\/.*\/messages/.test(s)) { templates++; return new Response('{"messages":[{"id":"x"}]}'); }
  return new Response('{}'); }; });
after(() => { globalThis.fetch = realFetch; globalThis.Date = RealDate; });
const ctx = { waitUntil: p => { if (p && p.catch) p.catch(() => {}); }, passThroughOnException: () => {} };
const env = () => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_LEADS: 'https://hook.test/leads', WA_TOKEN: 't', WA_PHONE_ID_CLIENT: 'NOA', RATE: kv() });
const stamp = () => { const nonce = crypto.randomBytes(8).toString('hex'), stamp_ts = String(NOW); return { app: 'ishur-web', nonce, stamp_ts, sig: crypto.createHash('sha256').update(`app|${nonce}|${stamp_ts}`).digest('hex') }; };
const lead = (e, phone, ip) => worker.fetch(new Request('https://go.ishur.io/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, Origin: 'https://ishur.io' },
  body: JSON.stringify({ ...stamp(), phone, name: 'נועם דמה', occasion: 'חתונה', event_type: 'lead_submitted' }) }), e, ctx);
const rec = (e, p) => JSON.parse(e.RATE.m.get('lead:' + p) || 'null');
const queued = e => [...e.RATE.m.keys()].filter(k => k.startsWith('sheetq:')).length;

test('Make refuses (500): the lead is kept with nochase and the sheet write is queued', async () => {
  mode = 'refuse'; const e = env();
  const r = await lead(e, '0501230001', '10.0.0.1');
  assert.equal(r.status, 500);   /* the site sees the same answer as before */
  const l = rec(e, '972501230001');
  assert.ok(l, 'kept in our system'); assert.equal(l.nochase, 'sheet');
  assert.equal(queued(e), 1);
});

test('Make unreachable (throws): the lead is still kept, same 502 to the site', async () => {
  mode = 'throw'; const e = env();
  const r = await lead(e, '0501230002', '10.0.0.2');
  assert.equal(r.status, 502);
  assert.equal(rec(e, '972501230002').nochase, 'sheet');
  assert.equal(queued(e), 1);
});

test('the cap: a sixth phone from one IP in a day is not kept', async () => {
  mode = 'refuse'; const e = env();
  for (let i = 0; i < 6; i++) await lead(e, '05012301' + String(10 + i), '10.0.0.3');
  const kept = [...e.RATE.m.keys()].filter(k => k.startsWith('lead:')).length;
  assert.equal(kept, 5);
});

test('no automatic template went out for any refused lead', () => { assert.equal(templates, 0); });
