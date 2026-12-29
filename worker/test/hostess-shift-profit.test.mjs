/* 29/12/26 (Richard: "איך זה לא מדוייק??"): a ₪1,990 hostess event showed a 95.3% margin because the profit calculation read
   only the assignment store (empty) and not the pay-clock shifts the pay screen uses. The hostess cost of an event is now
   its assignment pay, else its shifts; a shift with no pay yet is "missing" (no %), never a cost of 0. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostessCosts, shiftPay, eventLine, eventView, profitReport } from '../profit.js';
import { eventEconomics } from '../ops-money.js';
import { buildShifts } from '../hostess-pay.js';

const plain = (x) => JSON.parse(JSON.stringify(x));

test('a hostess is paid by the hour plus travel; a sum typed per event is the whole pay', () => {
  const shifts = buildShifts({ stored: { 'aaaaaaaa:972500000001': { date: '2026-12-13', name: 'בדיקה א', in: '18:00', out: '23:00' }, 'aaaaaaaa:972500000002': { date: '2026-12-13', name: 'בדיקה א', mode: 'event', rate: 300 }, 'aaaaaaaa:972500000003': { date: '2026-12-13', name: 'בדיקה א', in: '18:00', out: '22:00' } },
    pay: { '972500000003': { mode: 'hour', rate: 60 } } });
  const hc = hostessCosts([], shifts);
  assert.deepEqual(plain(hc.rows.map((r) => [r.line, r.day, r.ils, r.tok8, r.source])), [['hostess', '2026-12-13', 300, 'aaaaaaaa', 'shifts'], ['hostess', '2026-12-13', 300, 'aaaaaaaa', 'shifts'], ['hostess', '2026-12-13', 290, 'aaaaaaaa', 'shifts']]);
  assert.deepEqual(plain(hc.byTok), { aaaaaaaa: 890 }); assert.deepEqual(plain(hc.missing), {});
  assert.equal(shiftPay({ hours: 5 }), 300, '5 h x 50 + 50 travel'); assert.equal(shiftPay({ hours: 4, rate: 60, mode: 'hour' }), 290); assert.equal(shiftPay({ mode: 'event', rate: 300, hours: 9 }), 300); assert.equal(shiftPay({ hours: 0 }), null);
});

test('a shift by the hour with no hours yet is missing, not ₪0', () => {
  const shifts = buildShifts({ stored: { 'bbbbbbbb:972500000001': { date: '2026-12-13', name: 'בדיקה ב' }, 'bbbbbbbb:972500000002': { date: '2026-12-13', name: 'בדיקה ב' } }, pay: { '972500000001': { mode: 'hour', rate: 53 } } });
  const hc = hostessCosts([], shifts);
  assert.deepEqual(plain(hc.byTok), {}); assert.deepEqual(plain(hc.missing), { bbbbbbbb: 2 }); assert.equal(hc.rows.length, 0);
});

test('the owners work their own events unpaid: no cost and nothing missing, with or without hours', () => {
  const shifts = buildShifts({ stored: { 'bbbbbbbb:972500000001': { date: '2026-12-13', name: 'בדיקה ב' }, 'bbbbbbbb:972500000002': { date: '2026-12-13', name: 'בדיקה ב', in: '18:00', out: '23:00' }, 'bbbbbbbb:972500000003': { date: '2026-12-13', name: 'בדיקה ב', in: '18:00', out: '20:00' } }, pay: { '972500000001': { mode: 'hour', rate: 53 } } });
  const hc = hostessCosts([], shifts, { own: ['972500000001', '050-000-0002', '', null] });
  assert.deepEqual(plain(hc.byTok), { bbbbbbbb: 150 }); assert.deepEqual(plain(hc.missing), {}); assert.equal(hc.rows.length, 1);
});

test('assignment pay wins: the shifts of the same event are not added or flagged; the start date filters both', () => {
  const asg = [{ event_token: 'cccccccc-1', date: '2026-12-10', pay: 400, status: 'done' }, { event_token: 'dddddddd-1', date: '2026-12-10', pay: 400, status: 'proposed' }, { event_token: 'eeeeeeee-1', date: '2026-08-01', pay: 400 }];
  const shifts = [{ tok8: 'cccccccc', date: '2026-12-10', mode: 'event', rate: 250 }, { tok8: 'cccccccc', date: '2026-12-10' }, { tok8: 'dddddddd', date: '2026-12-10', mode: 'event', rate: 250 }, { tok8: 'ffffffff', date: '2026-08-01', mode: 'event', rate: 250 }];
  const hc = hostessCosts(asg, shifts);
  assert.deepEqual(plain(hc.byTok), { cccccccc: 400, dddddddd: 250 });
  assert.deepEqual(plain(hc.missing), {});
  assert.deepEqual(hc.rows.map((r) => r.source), ['assignments', 'shifts']);
});

test('the event line: the pay lowers the profit; a missing pay leaves the line with no %', () => {
  const events = [{ tok8: 'aaaaaaaa', token: 'aaaaaaaa-x', name: 'בדיקה א', date: '2026-12-13', plan: 'הכל כלול', paid: true, sum: 1990 }, { tok8: 'bbbbbbbb', token: 'bbbbbbbb-x', name: 'בדיקה ב', date: '2026-12-13', plan: 'הכל כלול', paid: true, sum: 1990 }];
  const rows = eventEconomics(events, { vat: true, evcostIls: { aaaaaaaa: 49.5, bbbbbbbb: 49.5 }, feeByTok: { aaaaaaaa: 29.06, bbbbbbbb: 29.06 }, hostessPay: { aaaaaaaa: 550 }, hostessMissing: { bbbbbbbb: 2 } });
  const a = rows.find((r) => r.tok8 === 'aaaaaaaa'), b = rows.find((r) => r.tok8 === 'bbbbbbbb');
  assert.equal(a.hostess_pay, 550); assert.equal(a.margin, 1057.88); assert.equal(a.margin_pct, 62.7); assert.equal(a.hostess_missing, undefined);
  assert.equal(b.hostess_missing, 2); assert.equal(b.margin_pct, null, 'no % while the hostess pay is not known'); assert.equal(b.margin, 1607.88);
  const la = eventLine(a), lb = eventLine(b);
  assert.equal(la.profit, 1057.88); assert.equal(la.margin_pct, 62.7);
  assert.equal(lb.margin_pct, null); assert.equal(lb.hostess_missing, 2); assert.equal(lb.profit, 1607.88);
});

test('events + what no event carries = the months, with the shift pay inside both', () => {
  const entries = [{ day: '2026-12-03', sum: 1990, ref: 'r1', source: 'grow', method: 'card', tok8: 'aaaaaaaa' }];
  const hc = hostessCosts([], [{ tok8: 'aaaaaaaa', date: '2026-12-13', mode: 'event', rate: 550 }]);
  const rep = profitReport({ entries, costs: hc.rows, today: '2026-12-29' }), rep0 = profitReport({ entries, costs: [], today: '2026-12-29' });
  assert.equal(rep.total.profit, Math.round((rep0.total.profit - 550) * 100) / 100, 'the month carries the shift pay');
  const rows = eventEconomics([{ tok8: 'aaaaaaaa', token: 'aaaaaaaa-x', name: 'בדיקה א', date: '2026-12-13', plan: 'הכל כלול', paid: true, sum: 1990 }], { vat: true, hostessPay: hc.byTok });
  const v = eventView(rows, rep), v0 = eventView(eventEconomics([{ tok8: 'aaaaaaaa', token: 'aaaaaaaa-x', name: 'בדיקה א', date: '2026-12-13', plan: 'הכל כלול', paid: true, sum: 1990 }], { vat: true }), rep0);
  assert.equal(Math.round((v.events_profit + v.unattributed) * 100) / 100, rep.total.profit);
  assert.equal(v.unattributed, v0.unattributed, 'the pay moved the event and the month by the same sum');
});
