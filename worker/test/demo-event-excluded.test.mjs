import test from 'node:test';
import assert from 'node:assert/strict';
import { isTestEventRow } from '../dashboard.js';

const row = (o) => { const r = Array(40).fill(''); r[1] = o.token || 'aaaaaaaa-0000-4000-8000-000000000000'; r[2] = o.client || ''; r[3] = o.phone || '0521234567'; r[34] = o.name || ''; return r; };
test('05/12: the demo event is not a sale, a real client whose name only contains the letters is', () => {
  assert.equal(isTestEventRow(row({ client: 'דמו נועה ויונתן' })), true);
  assert.equal(isTestEventRow(row({ client: 'דמו' })), true);
  assert.equal(isTestEventRow(row({ client: 'נועה ויונתן', name: 'דמו חתונה' })), true);
  assert.equal(isTestEventRow(row({ client: 'נועה ויונתן' })), false);
  assert.equal(isTestEventRow(row({ client: 'דמואל כהן' })), false, 'a name that starts with the same letters is a real client');
  assert.equal(isTestEventRow(row({ client: 'אבי דמו' })), false);
  assert.equal(isTestEventRow(row({ client: 'בדיקה' })), true);
});
