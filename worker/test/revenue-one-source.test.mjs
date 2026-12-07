// node --test worker/test/revenue-one-source.test.mjs — 07/12/2026 (Richard): one revenue number, one definition, every screen.
// The overview "סיכום מצטבר" (#k-rev) and the profit strip's "כל ההכנסות" both come from IshurProfit.incomeTotal over the
// payment ledger (costlog `income`). Before this, the KPI showed ₪20,593 (ledger) and the strip ₪19,628 (sheet sums per event).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { incomeDays } from '../ops-money.js';

const html = fs.readFileSync(new URL('../../next/admin.html', import.meta.url), 'utf8');
const block = html.split('/*PROFIT*/')[1].split('/*END-PROFIT*/')[0];
const P = new Function(block + '; return IshurProfit;')();
const page = html.split('/*END-PROFIT*/')[1];
const allTime = new Function('IshurProfit', 'incByDay', page.match(/function allTimeIncome\(\) \{[^\n]*\}/)[0] + '; return allTimeIncome();');

/* same input: a package, an add-on with no event, a design payment, a sheet row */
const entries = [
  { day: '2026-11-08', sum: 339, ref: 'a', source: 'grow', lines: [{ kind: 'package', ils: 339 }] },
  { day: '2026-11-08', sum: 220, ref: 'b', source: 'grow', lines: [{ kind: 'addon', ils: 220 }] },
  { day: '2026-11-12', sum: 79, ref: 'c', source: 'grow', lines: [{ kind: 'design', ils: 79 }] },
  { day: '2026-10-01', sum: 149.5, ref: 'sheet:x', source: 'sheet', lines: [{ kind: 'package', ils: 149.5 }] },
];
const byDay = incomeDays(entries, {});

test('the overview KPI path and the profit-strip path give the same total on the same input', () => {
  const want = 339 + 220 + 79 + 149.5;
  assert.equal(P.incomeTotal(byDay).rev, want);
  assert.equal(allTime(P, byDay), want, 'allTimeIncome (overview) is IshurProfit.incomeTotal');
  assert.equal(P.incomeTotal(byDay).payments, 4);
  assert.deepEqual(P.incomeTotal({}), { rev: 0, payments: 0 });
  assert.deepEqual(P.incomeTotal(null), { rev: 0, payments: 0 });
});
test('only one painter of #k-rev, and it reads the ledger, never the sheet sum', () => {
  assert.ok(!/\$\('k-rev'\)\.textContent\s*=\s*\(d\.money/.test(html), 'the sheet revenue_ils is not painted into #k-rev');
  const painters = html.match(/\$\('k-rev'\)/g) || [];
  assert.equal(painters.length, 1, 'k-rev is reached only through paintRevKpi');
  assert.match(page, /function paintRevKpi\(\)[\s\S]{0,400}IshurProfit\.incomeTotal\(incByDay\)/);
  assert.match(page, /IshurProfit\.incomeTotal\(incByDay\)\.rev[^\n]*'כל ההכנסות \(כולל מע״מ\)'/, 'the strip shows the same number under the same name');
  assert.match(page, /'הכנסות מחבילות האירועים שבטבלה'/, 'the per-event subtotal is labelled as a different thing');
});
