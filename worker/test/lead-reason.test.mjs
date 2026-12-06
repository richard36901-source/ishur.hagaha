/* 06/12 Richard: a refusal reason in the lead card ("רצו מתנות באשראי"), kept in the facts and written in the note */
import test from 'node:test';
import assert from 'node:assert/strict';
import { callNoteOf } from '../crm.js';
test('a known reason is kept and written', () => { const r = callNoteOf({ facts: { reason: 'רצו מתנות באשראי' } }); assert.equal(r.facts.reason, 'רצו מתנות באשראי'); assert.match(r.text, /סיבת סירוב: רצו מתנות באשראי/); });
test('an unknown reason is dropped', () => { assert.equal(callNoteOf({ facts: { reason: 'בדיחה' } }).facts.reason, undefined); });
