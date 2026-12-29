/* 29/12/26 Richard: a hall system's export (iPlan and the like) goes in as the guest list without arranging columns in Excel.
   Fake names and numbers only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeGuestColumns, guestsFromRows } from '../parse.js';

test('our own three columns are left exactly as they were', () => {
  const rows = [['שם', 'טלפון', 'כמות'], ['דנה בדיקה', '050-0000001', '2'], ['אבי בדיקה', '0500000002', '']];
  assert.equal(arrangeGuestColumns(rows).layout, 'as-is');
  const r = guestsFromRows(rows);
  assert.deepEqual(r.guests.map(g => [g.name, g.party]), [['דנה בדיקה', '2'], ['אבי בדיקה', '1']]);
});

test('a hall export: title rows, first and last name apart, table and status columns, phone in column E', () => {
  const rows = [
    ['רשימת מוזמנים · אולם בדיקה', '', '', '', '', ''],
    ['שולחן', 'שם פרטי', 'שם משפחה', 'מוזמנים', 'טלפון נייד', 'סטטוס'],
    ['12', 'דנה', 'בדיקה', '3', '050-000-0001', 'אישר'],
    ['', 'אבי', 'לדוגמה', '2', '+972500000002', ''],
    ['7', 'גיל', 'בדיקה', '', '0500000003', 'לא ענה'],
  ];
  const a = arrangeGuestColumns(rows);
  assert.equal(a.layout, 'found'); assert.equal(a.cols.phone, 4); assert.equal(a.cols.header_row, 1);
  const r = guestsFromRows(rows);
  assert.deepEqual(r.guests.map(g => [g.name, g.phone, g.party]), [['דנה בדיקה', '972500000001', '3'], ['אבי לדוגמה', '972500000002', '2'], ['גיל בדיקה', '972500000003', '1']]);
  assert.equal(r.skipped.length, 0);
});

test('one name column called "שם מלא", phone first, the table number is not taken as the count', () => {
  const rows = [['טלפון', 'שם מלא', 'שולחן', 'כמות מגיעים'], ['0500000004', 'נועה בדיקה', '15', '4'], ['0500000005', 'רון בדיקה', '3', '1']];
  const r = guestsFromRows(rows);
  assert.deepEqual(r.guests.map(g => [g.name, g.party]), [['נועה בדיקה', '4'], ['רון בדיקה', '1']]);
});

test('no header at all: the phone column is found by its content, the name is the text column, small numbers are the count', () => {
  const rows = [['0500000006', 'מיכל בדיקה', '2'], ['0500000007', 'עומר בדיקה', '5'], ['0500000008', 'טל בדיקה', '1']];
  const r = guestsFromRows(rows);
  assert.deepEqual(r.guests.map(g => [g.name, g.party]), [['מיכל בדיקה', '2'], ['עומר בדיקה', '5'], ['טל בדיקה', '1']]);
});

test('a bad number still reaches the report, a duplicate is still left out, the same header on a second tab is dropped', () => {
  const rows = [['שם', 'הערה', 'נייד'], ['דנה בדיקה', '', '0500000001'], ['שם', 'הערה', 'נייד'], ['אבי בדיקה', '', '0500000001'], ['גיל בדיקה', '', '03-1234567'], ['רון בדיקה', '', '0500000009']];
  const r = guestsFromRows(rows);
  assert.deepEqual(r.guests.map(g => g.name), ['דנה בדיקה', 'רון בדיקה']);
  assert.deepEqual(r.skipped.map(x => x.why), ['מספר כפול — מופיע כבר בשורה קודמת', 'מספר הטלפון לא תקין']);
});

test('a sheet with no phone column anywhere is left as it is (the old report explains what is wrong)', () => {
  const rows = [['שם', 'עיר'], ['דנה בדיקה', 'חיפה']];
  assert.equal(arrangeGuestColumns(rows).layout, 'as-is');
});
