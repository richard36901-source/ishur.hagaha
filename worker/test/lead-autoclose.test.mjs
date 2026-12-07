import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shouldAutoClose, autoClosePlan, autoCloseBackfill, AUTO_CLOSE_STATUS, AUTO_CLOSE_NOTE } from '../leads-sync.js';

const L = (id, phone, status) => ({ id: 'm' + id, item_id: String(id), name: 'n' + id, phone, status });

test('open leads close; closed, lost and not-relevant leads are never touched', () => {
  assert.equal(shouldAutoClose(L(1, '972522629310', 'חדש')), true);
  assert.equal(shouldAutoClose(L(1, '972522629310', 'לא ענה')), true);
  assert.equal(shouldAutoClose(L(1, '972522629310', '')), true);
  for (const s of ['סגר', 'נסגר', 'לא רלוונטי', 'לא מעוניין']) assert.equal(shouldAutoClose(L(1, '972522629310', s)), false, s);
  assert.equal(shouldAutoClose({ id: 'x', status: 'חדש' }), false);
});

test('plan matches the paid phones only', () => {
  const leads = [L(1, '972522629310', 'חדש'), L(2, '972500000000', 'חדש'), L(3, '972522629310', 'סגר'), L(4, '', 'חדש')];
  assert.deepEqual(autoClosePlan(leads, ['972522629310']).map(l => l.id), ['m1']);
  assert.deepEqual(autoClosePlan(leads, []), []);
});

function envWith(items) {
  const kv = new Map([['mlb:snap', JSON.stringify({ at: Date.now(), started: Date.now(), items: Object.fromEntries(items.map(i => [i.id, i])), labels: {} })]]);
  return { RATE: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); }, list: async () => ({ keys: [] }) } };
}

test('backfill: dry lists, real run edits once per open paid lead with the status and the log line', async () => {
  const items = [L(1, '972522629310', 'חדש'), L(2, '972500000001', 'חדש'), L(3, '972500000002', 'סגר')];
  const env = envWith(items);
  const store = { all: async () => [{ phone: '972522629310', client_token: 'tok1' }, { phone: '972500000002', client_token: 'tok2' }, { phone: '972500000001' }] };
  const dry = await autoCloseBackfill(env, store, { dry: true });
  assert.deepEqual(dry.map(x => x.id), ['m1']);
  const calls = [];
  const out = await autoCloseBackfill(env, store, { edit: async (e, id, body, o) => { calls.push({ id, body, who: o.who }); return { status: 200, body: { ok: true } }; } });
  assert.deepEqual(calls, [{ id: 'm1', body: { fields: { status: AUTO_CLOSE_STATUS, note: AUTO_CLOSE_NOTE } }, who: 'אוטומטי' }]);
  assert.equal(out[0].ok, true);
});

test('the payment path calls the auto-close after crmOnPaid and skips simulated payments', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const i = src.indexOf('await crmOnPaid(env, { phone, token');
  const j = src.indexOf('autoCloseByPhone(env, phone)', i);
  assert.ok(i > 0 && j > i && j - i < 600);
  assert.match(src.slice(i, j), /if \(!flat\._simulated\)/);
  assert.match(src, /'\/api\/admin\/leads-autoclose'[\s\S]{0,300}isAdmin\(env, b\.admin_key\)[\s\S]{0,200}dry: b\.dry !== false/);
});
