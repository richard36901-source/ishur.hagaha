import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { giftThanksWait, GIFT_THANKS_PROMO } from '../gifts.js';

test('11/12 Richard: a gift thank-you without our line waits only while its v3 is in review', () => {
  assert.equal(giftThanksWait('ishur_toda_matana', 'PENDING', 1), true);
  assert.equal(giftThanksWait('ishur_toda_matana2', 'PENDING', 4), true);
  assert.equal(giftThanksWait('ishur_toda_matana', 'PENDING', 5), false, 'too late: it goes');
  assert.equal(giftThanksWait('ishur_toda_matana', 'REJECTED', 1), false);
  assert.equal(giftThanksWait('ishur_toda_matana', '', 1), false, 'never submitted');
  assert.equal(giftThanksWait(GIFT_THANKS_PROMO, 'APPROVED', 1), false, 'v3 picked: nothing to wait for');
  assert.equal(giftThanksWait('', 'PENDING', 1), false, 'no gift links: the ordinary thank-you');
});

test('the v3 gift thank-you has our line and the site button, and v3 is first in line', () => {
  const t = JSON.parse(readFileSync(new URL('../templates/ishur_toda_matana_v3.json', import.meta.url), 'utf8')).payload;
  assert.match(t.components.find(c => c.type === 'BODY').text, /יש לכם אירוע בקרוב\?/);
  const b = t.components.find(c => c.type === 'BUTTONS').buttons;
  assert.match(b[0].url, /\/gift\/\{\{1\}\}$/); assert.match(b[1].url, /^https:\/\/ishur\.io\/\?/);
  const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /thanks: \['ishur_toda_matana_v3',/);
  assert.match(src, /if \(!promoWait && planKeyOf\(ev\) !== 'basic'/);
});
