// 10/12/2026 · one invited party at two tables (seatplan:<token>.splits)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableFor, tableReply } from '../seating.js';
import { cleanSplits, splitsToKeep, splitCell, MAX_PARTS } from '../seatplan-splits.js';

test('the cell of a split guest names each table once, the first part first', () => {
  assert.equal(splitCell('3', [{ t: '7', n: 2 }]), '3, 7');
  assert.equal(splitCell('3', [{ t: '3', n: 2 }]), '3');
  assert.equal(splitCell('', [{ t: '7', n: 2 }]), '7');
  assert.equal(splitCell('3', [{ t: '', n: 2 }]), '3');
  assert.equal(splitCell('', []), '');
});

test('a guest who is not split keeps the cell exactly as it was', () => {
  for (const t of ['5', 'ראשי', 'קבוצה א', 'שולחן 12']) assert.equal(splitCell(t, []), t);
});

test('only well-formed splits are kept', () => {
  const got = cleanSplits({
    'G-aaaaaaaa-1': { main: '3', parts: [{ t: '7', n: 2 }] },
    'G-aaaaaaaa-L4': { main: ' 3 ', parts: [{ t: 'x'.repeat(40), n: '2' }, { t: '9', n: 0 }, { t: '9', n: 99 }] },
    'not-a-guest': { main: '3', parts: [{ t: '7', n: 2 }] },
    'G-aaaaaaaa-2': { main: '3', parts: [] },
    'G-aaaaaaaa-3': 'text',
  });
  assert.deepEqual(Object.keys(got), ['G-aaaaaaaa-1', 'G-aaaaaaaa-L4']);
  assert.deepEqual(got['G-aaaaaaaa-L4'], { main: '3', parts: [{ t: 'x'.repeat(12), n: 2 }] });
  const many = cleanSplits({ 'G-aaaaaaaa-1': { main: '1', parts: Array.from({ length: 20 }, (_, i) => ({ t: String(i), n: 1 })) } });
  assert.equal(many['G-aaaaaaaa-1'].parts.length, MAX_PARTS);
  assert.deepEqual(cleanSplits(null), {}); assert.deepEqual(cleanSplits([1]), {});
});

test('a save without splits (an older page) keeps the stored ones; an empty object clears them', () => {
  const kept = { 'G-aaaaaaaa-1': { main: '3', parts: [{ t: '7', n: 2 }] } };
  assert.deepEqual(splitsToKeep(undefined, kept), kept);
  assert.deepEqual(splitsToKeep({}, kept), {});
});

test('the worker wires it: the map save keeps splits, the cell has room for two names', () => {
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /const splits = splitsToKeep\(b\.splits, prev && prev\.splits\);/);
  assert.match(src, /JSON\.stringify\(\{ tables, groups, items, splits, at:/);
  assert.match(src, /\.trim\(\)\.slice\(0, CELL_MAX\);\n\s*data\.push\(\{ range: `אורחים!AE/);
});

test('the seating page: a part is its own row, the cell is composed from the parts, the map carries the counts', () => {
  const page = readFileSync(new URL('../../seating.html', import.meta.url), 'utf8');
  assert.match(page, /function cellNow\(g\) \{ return cellOf\(\[g\.table\]\.concat\(partsOf\(g\)/);
  assert.match(page, /var changed = unsaved\(\);/);
  assert.match(page, /splits: splitsNow\(\) \}\); \}/);
  assert.match(page, /applySplits\(p\.splits\);/);
  assert.match(page, /if \(k\.indexOf\('#'\) < 0\) gr\[k\] = groups\[k\];/, 'a part\'s own group key never goes up');
  // the page and the worker compose the cell the same way
  const m = /function cellOf\(names\) \{ (.+?) \}\n/.exec(page); assert.ok(m);
  const cellOf = new Function('names', m[1]);
  for (const [main, parts] of [['3', [{ t: '7', n: 2 }]], ['3', [{ t: '3', n: 1 }]], ['', [{ t: '7', n: 2 }]], ['ראשי', []], ['3', [{ t: '', n: 2 }, { t: '9', n: 1 }]]]) {
    assert.equal(cellOf([main].concat(parts.map(x => x.t))), splitCell(main, parts));
  }
});

test('"which table am I" for a split party names both tables; a guest who is not split reads as before', () => {
  const row = (id, name, table) => { const r = []; r[2] = id; r[3] = name; r[15] = 'מגיע'; r[28] = 'tok'; r[30] = table; return r; };
  const raw = { guests: { values: [row('G-1', 'דנה', '3, 7'), row('G-2', 'יוסי', '3'), row('G-3', 'מאיה', '3')] } };
  assert.match(tableReply(tableFor(raw, { token: 'tok', guest_id: 'G-1' })), /^🪑 שולחנות 3, 7\n/);
  const one = tableReply(tableFor(raw, { token: 'tok', guest_id: 'G-2' }));
  assert.match(one, /^🪑 שולחן 3\n/); assert.match(one, /• יוסי\n• מאיה/);
});

test('the hostess list puts a split party under each of its tables with that table\'s count', () => {
  const page = readFileSync(new URL('../../checklist.html', import.meta.url), 'utf8');
  const cut = (a, b) => page.slice(page.indexOf(a), page.indexOf(b, page.indexOf(a)));
  const code = cut('  var splits = {};', '    return names.length > 1 ?') + "    return names.length > 1 ? names.map(function (t) { return { table: t, n: null, split: true }; }) : [{ table: cell, n: seatsOf(g), split: false }];\n  }";
  const placesOf = new Function('S', 'function tableKey(t) { return String(t || "").trim(); }\n' + code + '\n splits = S; return placesOf;');
  const S = { 'G-1': { main: '3', parts: [{ t: '7', n: 2 }] } };
  assert.deepEqual(placesOf(S)({ id: 'G-1', seats: 5, table: '3, 7' }), [{ table: '7', n: 2, split: true }, { table: '3', n: 3, split: true }]);
  assert.deepEqual(placesOf(S)({ id: 'G-2', seats: 4, table: '3' }), [{ table: '3', n: 4, split: false }]);
  assert.deepEqual(placesOf({})({ id: 'G-1', seats: 5, table: '3, 7' }), [{ table: '3', n: null, split: true }, { table: '7', n: null, split: true }], 'no counts kept: listed under both, no number');
  assert.deepEqual(placesOf(S)({ id: 'G-1', seats: 5, table: '9' }), [{ table: '9', n: 5, split: false }], 'the cell was changed elsewhere: it wins');
});
