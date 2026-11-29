/* 29/11/2026 board asks (Richard): the extra round's send time, the gift "active" verdict, the address-reminder day */
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstSentAt } from '../send-plan.js';
import { buildDashboard } from '../dashboard.js';

const TTL = 120 * 86400;
/* Shoham's wave-3 keys as listed on 29/11: 139 hand-written skip markers (25/11 20:23, 30-day TTL) + 137 real sends */
const SKIP = [1798230171, 1798230197], REAL = [1806305565, 1806307870];
const NOW = Date.parse('2026-11-29T12:00:00Z');

test('ask 5: a skip marker with another TTL is not the send time (Shoham, extra round 29/11)', () => {
  assert.equal(firstSentAt([...SKIP, ...REAL], TTL), '2026-08-27 23:22');   /* the bug: the old reading, no bounds */
  assert.equal(firstSentAt([...SKIP, ...REAL], TTL, { notBefore: '2026-11-29', now: NOW }), '2026-11-29 09:32');
  /* a 400-day /api/skip marker derives a time in the future: never the send time */
  const future = Math.round(Date.parse('2026-11-20T08:00:00Z') / 1000) + 400 * 86400;
  assert.equal(firstSentAt([future, ...REAL], TTL, { notBefore: '2026-11-29', now: NOW }), '2026-11-29 09:32');
  /* only markers → no time at all, rather than a wrong one */
  assert.equal(firstSentAt(SKIP, TTL, { notBefore: '2026-11-29', now: NOW }), '');
  /* the old call shape still works */
  assert.match(firstSentAt([Date.parse('2026-11-25T08:12:30Z') / 1000 + 100], 100), /^2026-11-25 10:12$/);
});

test('ask 5: the board row reads the bounded time', () => {
  const T = '41630865-537d-446c-abf0-a8bb24cd7019';
  const row = Array(45).fill(''); row[1] = T; row[6] = '2099-12-02'; row[31] = 'הכל כלול'; row[39] = '2099-11-09'; row[40] = '2099-11-22'; row[41] = '2026-11-29';
  const raw = { events: { values: [Array(45).fill('h'), row] }, guests: { values: [] } };
  const d = buildDashboard(T, raw, 0, { 3: true, extraPaid: true, count: { 3: 4 }, sentAt: { 3: '2026-08-27 23:22' }, sentExp: { 3: [...SKIP, ...REAL] }, sentTtl: TTL });
  const x = d.sends.find(s => s.key === 'extra');
  assert.ok(x, 'extra row');
  assert.equal(x.sent_at, '2026-11-29 09:32');
  assert.match(x.state_he, /^נשלח ב-29\/11 09:32/);
});

import { giftView, giftActive } from '../gifts.js';
import { giftLinkOk } from '../links.js';
test('ask 3: the board shows gifts as active only when sending is on AND a real Bit / PayBox link exists', () => {
  const bit = 'https://www.bitpay.co.il/app/share-info?i=-D0SvMDc&j=true';   /* Shoham's stored link: a real one */
  assert.deepEqual(giftView({ on: true, bit, paybox: '' }), { bit, paybox: '', on: true, active: true });
  assert.equal(giftView({ on: true, bit: '', paybox: '' }).active, false, 'on without a link');
  assert.equal(giftView({ on: false, bit, paybox: '' }).active, false, 'a link with sending off');
  assert.equal(giftView(null).active, false);
  assert.deepEqual(giftView(null), { bit: '', paybox: '', on: false, active: false });
  /* a link the save route lets through (subdomain of an allowed host) but no gift send uses: off on the board too */
  const sub = 'https://pay.bit.co.il/abc';
  assert.equal(giftLinkOk(sub), true);
  assert.equal(giftActive({ on: true, bit: sub }), false);
  assert.equal(giftView({ on: true, bit: sub }).active, false);
});
