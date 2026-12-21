import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* 21/12 Richard: "מה נמכר" shows each package's share of the revenue, by sum.
   The page code runs as it is: the slice below is the real planWithHostess + planShare + renderPlans. */
const page = readFileSync(new URL('../../next/admin.html', import.meta.url), 'utf8');
const a = page.indexOf('  function planWithHostess('), b = page.indexOf('  /* ══ traffic, funnel and campaigns');

function run(events) {
  assert.ok(a > 0 && b > a);
  const els = { planRows: { innerHTML: '' }, planEmpty: { hidden: false } };
  const f = new Function('bizEvents', '$', 'esc', 'syncFolds', page.slice(a, b) + '; renderPlans(); return planShare;');
  const planShare = f(events, id => els[id], s => String(s), () => {});
  const rows = els.planRows.innerHTML.split('</tr>').filter(Boolean).map(r => r.replace(/<tr>/, '').split('</td>').filter(Boolean).map(c => c.replace(/<td[^>]*>/, '')));
  return { rows, planShare, els };
}
const ev = (plan, hostesses, sum, n) => Array.from({ length: n }, (_, i) => ({ paid: true, cancelled: false, plan, hostesses, sum: i === 0 ? sum - Math.floor(sum / n) * (n - 1) : Math.floor(sum / n) }));

test('the share of each package is its revenue out of the table total, one decimal', () => {
  /* the five rows of Richard's screenshot of 21/12: 2,983 / 4,059 / 4,889 / 11,740 / 1,690 = 25,361 */
  const { rows } = run([...ev('בסיס', 0, 2983, 23), ...ev('פרמיום', 0, 4059, 18), ...ev('הכל כלול', 0, 4889, 13), ...ev('הכל כלול', 2, 11740, 6), ...ev('בסיס', 3, 1690, 1)]);
  assert.deepEqual(rows.map(r => r.length), [6, 6, 6, 6, 6]);
  assert.deepEqual(rows.map(r => [r[1], r[2], r[4]]), [
    ['בסיס בלבד', '23', '11.8%'], ['פרמיום בלבד', '18', '16.0%'], ['הכל כלול בלבד', '13', '19.3%'], ['הכל כלול + 2 דיילות', '6', '46.3%'], ['בסיס + 3 דיילות', '1', '6.7%'],
  ]);
  const sum = rows.reduce((s, r) => s + parseFloat(r[4]), 0);
  assert.ok(Math.abs(sum - 100) <= 0.3, 'shares add up to 100 within rounding, got ' + sum);
  /* the money and the average cells did not move */
  assert.equal(rows[3][3], (11740).toLocaleString('he-IL'));
  assert.equal(rows[3][5], Math.round(11740 / 6).toLocaleString('he-IL'));
});

test('one package is 100%; cancelled and unpaid events are outside the total; no revenue shows a dash', () => {
  const one = run([{ paid: true, plan: 'בסיס', hostesses: 0, sum: 130 }, { paid: false, plan: 'פרמיום', hostesses: 0, sum: 900 }, { paid: true, cancelled: true, plan: 'פרמיום', hostesses: 0, sum: 900 }]);
  assert.deepEqual(one.rows.map(r => [r[1], r[4]]), [['בסיס בלבד', '100.0%']]);
  assert.equal(one.planShare(0, 0), '–');
  assert.equal(one.planShare(50, 0), '–');
  assert.equal(one.planShare(1, 3), '33.3%');
  const none = run([]);
  assert.equal(none.rows.length, 0);
  assert.equal(none.els.planEmpty.hidden, false);
});

test('the header has the column, between the revenue and the average', () => {
  assert.match(page, /<th>הכנסות ₪<\/th><th>% מההכנסות<\/th><th>ממוצע ₪<\/th><\/tr><\/thead>\s*<tbody id="planRows">/);
});
