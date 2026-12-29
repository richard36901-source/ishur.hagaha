/* 29/12/26 Richard (halls): a guest list that already says where each guest sits keeps the table.
   The table column is found by its header only; a file without it reads exactly as before. Fake names and numbers only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeGuestColumns, guestsFromRows, tableName, HDR_TABLE } from '../parse.js';
import { saveFileTables, fileTablesWaiting } from '../venue.js';

test('no table header: three values a row, no table on any guest (old behaviour)', () => {
  const ours = [['שם', 'טלפון', 'כמות'], ['דנה בדיקה', '050-0000001', '2']];
  const a = arrangeGuestColumns(ours);
  assert.equal(a.rows, ours, 'the very same rows'); assert.equal(a.cols, undefined);
  assert.deepEqual(guestsFromRows(ours).guests, [{ name: 'דנה בדיקה', phone: '972500000001', party: '2' }]);
  const found = [['טלפון', 'שם מלא', 'כמות מגיעים'], ['0500000004', 'נועה בדיקה', '4']];
  const b = arrangeGuestColumns(found);
  assert.deepEqual(b.rows, [['נועה בדיקה', '0500000004', '4']]); assert.equal('table' in b.cols, false);
  assert.deepEqual(guestsFromRows(found).guests, [{ name: 'נועה בדיקה', phone: '972500000004', party: '4' }]);
  /* four columns with no header at all: the 4th is not guessed to be a table */
  assert.deepEqual(guestsFromRows([['דנה בדיקה', '0500000001', '2', '7']]).guests, [{ name: 'דנה בדיקה', phone: '972500000001', party: '2' }]);
});
test('a hall export with a table column: the 4th value is the table, the count stays the count', () => {
  const rows = [
    ['רשימת מוזמנים · אולם בדיקה', '', '', '', '', ''],
    ['שולחן', 'שם פרטי', 'שם משפחה', 'מוזמנים', 'טלפון נייד', 'סטטוס'],
    ['12', 'דנה', 'בדיקה', '3', '050-000-0001', 'אישר'],
    ['', 'אבי', 'לדוגמה', '2', '+972500000002', ''],
    ['שולחן 7', 'גיל', 'בדיקה', '', '0500000003', 'לא ענה'],
  ];
  const a = arrangeGuestColumns(rows);
  assert.equal(a.layout, 'found'); assert.equal(a.cols.table, 0);
  assert.deepEqual(a.rows, [['דנה בדיקה', '050-000-0001', '3', '12'], ['אבי לדוגמה', '+972500000002', '2', ''], ['גיל בדיקה', '0500000003', '', 'שולחן 7']]);
  assert.deepEqual(guestsFromRows(rows).guests, [
    { name: 'דנה בדיקה', phone: '972500000001', party: '3', table: '12' },
    { name: 'אבי לדוגמה', phone: '972500000002', party: '2' },
    { name: 'גיל בדיקה', phone: '972500000003', party: '1', table: '7' },
  ]);
});
test('our own layout with a headed table column beside it', () => {
  const d = guestsFromRows([['שם', 'טלפון', 'כמות', 'שולחן'], ['דנה בדיקה', '0500000001', '2', '5'], ['אבי בדיקה', '0500000002', '', 'אבירים']]);
  assert.deepEqual(d.guests, [{ name: 'דנה בדיקה', phone: '972500000001', party: '2', table: '5' }, { name: 'אבי בדיקה', phone: '972500000002', party: '1', table: 'אבירים' }]);
  /* the table in column C: it is the table, not the count */
  const c = guestsFromRows([['שם', 'טלפון', 'Table', 'כמות'], ['דנה בדיקה', '0500000001', '14', '3']]);
  assert.deepEqual(c.guests, [{ name: 'דנה בדיקה', phone: '972500000001', party: '3', table: '14' }]);
  const c2 = guestsFromRows([['שם', 'טלפון', 'מספר שולחן'], ['דנה בדיקה', '0500000001', '14']]);
  assert.deepEqual(c2.guests, [{ name: 'דנה בדיקה', phone: '972500000001', party: '1', table: '14' }]);
});
test('the header must BE a table header: "מקומות בשולחן" or a note that mentions a table is not one', () => {
  for (const h of ['שולחן', 'מספר שולחן', "מס' שולחן", 'שולחן מספר', 'Table', 'table no.', 'TABLE NUMBER', 'השולחן']) assert.ok(HDR_TABLE.test(h), h);
  for (const h of ['מקומות בשולחן', 'הערות לשולחן', 'timetable', 'טלפון', '']) assert.ok(!HDR_TABLE.test(h), h);
  assert.equal(tableName(' שולחן 5 '), '5'); assert.equal(tableName('5.0'), '5'); assert.equal(tableName(undefined), ''); assert.equal(tableName('<b>"x"'), 'bx');
});
test('the tables are written after the rows, 400 at a time; what the sheet did not take waits by key and is never dropped', async () => {
  const m = new Map(), env = { RATE: { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); } } };
  const pairs = []; for (let i = 1; i <= 450; i++) pairs.push({ id: 'G-11111111-' + i, table: String(1 + (i % 9)) });
  const calls = [];
  const all = await saveFileTables(env, 'TOK', pairs, { seat: async (t, part) => { calls.push(part.length); return part.length; }, waitMs: 0 });
  assert.deepEqual(all, { saved: 450, waiting: 0 }); assert.deepEqual(calls, [400, 50]); assert.equal(m.size, 0);
  /* the sheet does not show the new rows yet: one more try, then the list waits */
  let n = 0;
  const none = await saveFileTables(env, 'TOK', pairs.slice(0, 3), { seat: async () => { n++; return 0; }, waitMs: 0 });
  assert.deepEqual(none, { saved: 0, waiting: 3 }); assert.equal(n, 2);
  assert.deepEqual(await fileTablesWaiting(env, 'TOK'), pairs.slice(0, 3));
  /* a second try that works */
  let k = 0;
  assert.deepEqual(await saveFileTables(env, 'TOK', pairs.slice(0, 3), { seat: async (t, p) => (++k === 1 ? 0 : p.length), waitMs: 0 }), { saved: 3, waiting: 0 });
  assert.deepEqual(await fileTablesWaiting(env, 'TOK'), []);
  assert.deepEqual(await saveFileTables(env, 'TOK', [], { seat: async () => { throw new Error('not called'); } }), { saved: 0, waiting: 0 });
});
