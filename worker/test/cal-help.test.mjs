import test from 'node:test';
import assert from 'node:assert/strict';
import { calHelpAsked, calHelpText } from '../std.js';

test('calendar help: only calendar words together with problem words', () => {
  for (const t of ['לא עובד לי ההוספה ליומן', 'היומן לא נפתח', 'הכפתור של היומן לא מוסיף', 'יש תקלה בהוספה ליומן']) assert.equal(calHelpAsked(t), true, t);
  for (const t of ['', 'מגיעים', 'הוספתי ליומן תודה', 'לא מגיע', 'לא עובד לי הקישור', 'טעות']) assert.equal(calHelpAsked(t), false, t);
});
test('calendar help text carries the public calendar link', () => {
  assert.match(calHelpText('abc'), /https:\/\/go\.ishur\.io\/cal\/abc\.ics$/);
});
