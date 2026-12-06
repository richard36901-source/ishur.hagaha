import test from 'node:test'; import assert from 'node:assert/strict';
import { stripRefuseButton } from '../index.js';
test('06/12 lead follow-ups: the "לא מעוניין" button is removed, the packages link stays', () => {
  const c = [{ type: 'BODY', text: 'היי {{1}}' }, { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'לצפייה בחבילות', url: 'https://ishur.io/' }, { type: 'QUICK_REPLY', text: 'לא מעוניין' }] }];
  const o = stripRefuseButton(c);
  assert.deepEqual(o[1].buttons.map(b => b.text), ['לצפייה בחבילות']);
  assert.equal(o[0].text, 'היי {{1}}');
});
test('06/12 lead follow-ups: a buttons block with only the refusal disappears', () => {
  assert.deepEqual(stripRefuseButton([{ type: 'BODY', text: 'x' }, { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'לא מעוניינת' }] }]).map(c => c.type), ['BODY']);
});
