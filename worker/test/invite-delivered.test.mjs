/* 13/12 Richard (כחלון: "109 נמסרו" on the invitation row, 197 guests with delivery ticks). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { inviteDeliveredFromGuests, rowStateHe } from '../send-plan.js';

const guests = (d, r, s, none) => [...Array(d).fill({ delivery: 'delivered' }), ...Array(r).fill({ delivery: 'read' }), ...Array(s).fill({ delivery: 'sent' }), ...Array(none).fill({ delivery: '' })];
const row = (o = {}) => { const x = { key: 'invite', status: 'sent', date: '2026-12-08', sent_at: '2026-12-08 09:10', sent_n: 198, delivered_n: 109, ...o }; x.state_he = rowStateHe(x, { today: '2026-12-13' }); return x; };

test('the invitation row follows the guests\' ticks when the counter lost counts', () => {
  const x = row(); assert.match(x.state_he, /109 נמסרו/);
  inviteDeliveredFromGuests([x], guests(30, 167, 1, 8), { today: '2026-12-13' });
  assert.equal(x.delivered_n, 197); assert.equal(x.state_he, 'נשלח ב-08/12 09:10 · 197 נמסרו');
});
test('never above what was sent, never lowers the counter, and only the sent invitation row', () => {
  const a = row({ sent_n: 150 }); inviteDeliveredFromGuests([a], guests(30, 167, 0, 0)); assert.equal(a.delivered_n, 150);
  const b = row({ delivered_n: 190 }); inviteDeliveredFromGuests([b], guests(10, 20, 0, 0)); assert.equal(b.delivered_n, 190); assert.match(b.state_he, /190 נמסרו/);
  const c = row({ key: 'reminder' }); assert.equal(inviteDeliveredFromGuests([c], guests(30, 167, 0, 0)), null); assert.equal(c.delivered_n, 109);
  const d = row({ status: 'scheduled' }); assert.equal(inviteDeliveredFromGuests([d], guests(5, 5, 0, 0)), null);
  assert.equal(inviteDeliveredFromGuests(null, null), null);
});
