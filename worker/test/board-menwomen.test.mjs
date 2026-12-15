/* 15/12/2026: the board reads men / women numbers out of free-text answers (assets/board-modules.js, between the MW markers). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../assets/board-modules.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('/*MW-BEGIN'), src.indexOf('/*MW-END*/'));
const mwParse = new Function(body.slice(body.indexOf('function mwParse')).split('\n  function mwOn')[0] + '\nreturn mwParse;')();
const T = [
  ['2 גברים, 1 נשים', 2, 1], ['2 גברים 1 נשים', 2, 1], ['גברים 2 נשים 1', 2, 1], ['גברים: 3, נשים: 4', 3, 4],
  ['3 נשים ו2 גברים', 2, 3], ['שני גברים ושלוש נשים', 2, 3], ['גבר אחד ואישה אחת', 1, 1], ['גבר ואישה', 1, 1],
  ['2 גברים', 2, 0], ['רק נשים 3', 0, 3], ['אישה אחת', 0, 1], ['2 גברים בלי נשים', 2, 0], ['0 גברים 2 נשים', 0, 2],
  ['נגיע 2 גברים ו 2 נשים בעזרת השם', 2, 2], ['2 בנים 1 בנות', 2, 1], ['10 גברים 12 נשים', 10, 12],
];
for (const [t, m, w] of T) test('reads: ' + t, () => assert.deepEqual(mwParse(t, true), { m, w }));
test('two bare numbers follow the order of the question', () => {
  assert.deepEqual(mwParse('2 1', true), { m: 2, w: 1 });
  assert.deepEqual(mwParse('2, 1', false), { m: 1, w: 2 });
});
for (const t of ['', 'נגיע בשמחה', '3', 'גברים ונשים', 'נגיע 4 אנשים', 'כן', '2 3 4']) test('not guessed: "' + t + '"', () => assert.equal(mwParse(t, true), null));
