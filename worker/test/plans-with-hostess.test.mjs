import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('11/12 Richard: "מה נמכר" names the package with its hostesses', () => {
  const page = readFileSync(new URL('../../next/admin.html', import.meta.url), 'utf8');
  const a = page.indexOf('  function planWithHostess('), b = page.indexOf('  function renderPlans()');
  assert.ok(a > 0 && b > a);
  const f = new Function(page.slice(a, b) + '; return planWithHostess;')();
  assert.equal(f('הכל כלול', 0), 'הכל כלול בלבד');
  assert.equal(f('הכל כלול', 1), 'הכל כלול + דיילת אחת');
  assert.equal(f('הכל כלול', 2), 'הכל כלול + 2 דיילות');
  assert.equal(f('פרמיום', 3), 'פרמיום + 3 דיילות');
  assert.equal(f('', undefined), 'ללא חבילה בלבד');
  assert.match(page, /var p = planWithHostess\(e\.plan, e\.hostesses\);/);
  const w = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(w, /e\.hostesses = Math\.max\(0, Math\.min\(9, Number\(h && h\.n\) \|\| 0\)\)/);
});
