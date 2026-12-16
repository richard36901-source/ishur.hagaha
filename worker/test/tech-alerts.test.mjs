/* 16/12/2026 — Richard: technical faults stay out of his Slack unless nobody fixed them for two hours. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { techAlertHold, TECH_ALERT_KEYS, TECH_ESCALATE_MS, TECH_FRESH_MS } from '../slack.js';
const kv = () => { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); } }; };
const T0 = Date.parse('2026-12-16T10:00:00Z');

test('a technical fault is held, and held again while it is younger than two hours', async () => {
  const env = { RATE: kv() };
  assert.equal(await techAlertHold(env, 'pacer_crash', { where: 'פייסר', what: 'נפל' }, T0), true);
  assert.equal(await techAlertHold(env, 'pacer_crash', {}, T0 + TECH_ESCALATE_MS - 1), true);
  assert.equal(JSON.parse(env.RATE.m.get('techal:pacer_crash')).n, 2);
});
test('a fault that still comes back after two hours reaches Slack once, then is held again', async () => {
  const env = { RATE: kv() };
  await techAlertHold(env, 'engine_crash', {}, T0);
  assert.equal(await techAlertHold(env, 'engine_crash', {}, T0 + TECH_ESCALATE_MS), false);
  assert.equal(await techAlertHold(env, 'engine_crash', {}, T0 + TECH_ESCALATE_MS + 600e3), true);
});
test('a fault that was quiet for a day starts a new two-hour count', async () => {
  const env = { RATE: kv() };
  await techAlertHold(env, 'backup_fail', {}, T0);
  assert.equal(await techAlertHold(env, 'backup_fail', {}, T0 + TECH_FRESH_MS + 1), true);
  assert.equal(JSON.parse(env.RATE.m.get('techal:backup_fail')).n, 1);
});
test('money, balances, a lost answer and an unknown key are never held', async () => {
  const env = { RATE: kv() };
  for (const k of ['telnyx_balance', 'retell_billing', 'billing_check', 'rsvp_write_fail', 'engine_no_sheet', 'engine_paused', 'otp_4499', 'something_new', ''])
    assert.equal(await techAlertHold(env, k, {}, T0), false, k);
  for (const k of ['telnyx_balance', 'retell_billing', 'billing_check', 'rsvp_write_fail', 'cac_red']) assert.ok(!TECH_ALERT_KEYS.includes(k), k);
});
test('without KV, or when the record cannot be written, nothing is hidden', async () => {
  assert.equal(await techAlertHold({}, 'pacer_crash', {}, T0), false);
  assert.equal(await techAlertHold({ RATE: { get: async () => null, put: async () => { throw new Error('x'); } } }, 'pacer_crash', {}, T0), false);
});
test('alert() asks the hold before Slack and after the journal, and the list route is admin only', () => {
  const s = readFileSync(new URL('../slack.js', import.meta.url), 'utf8'), i = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  const a = s.slice(s.indexOf('export async function alert('));
  assert.ok(a.indexOf('await logEvent(') < a.indexOf('await techAlertHold(') && a.indexOf('await techAlertHold(') < a.indexOf('await slackSend('));
  assert.match(i, /pathname === '\/api\/tech-alerts'[\s\S]{0,200}isAdmin\(env, b\.admin_key\)/);
});
