import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { CENTER_CITIES, isCenterCity } from '../travel-zone.js';

/* same rule as worker/index.js hostess quote: center -> 0, else 250 (1) / 500 (2+) */
const travel = (city, n = 1) => (isCenterCity(city) ? 0 : (n >= 2 ? 500 : 250));

test('free zone: Beer Sheva to Herzliya incl. Beit Shemesh', () => {
  for (const c of ['באר שבע', 'בית שמש', 'הרצליה', 'אשקלון', 'תל אביב', 'נתיבות', 'אופקים']) assert.equal(travel(c), 0, c);
});
test('outside zone keeps the fee', () => {
  for (const c of ['ירושלים', 'נתניה', 'חיפה', 'מבשרת ציון', 'אילת']) assert.equal(travel(c), 250, c);
  assert.equal(travel('ירושלים', 2), 500);
});
test('worker quote uses the shared list', () => {
  const src = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ CENTER_CITIES \} from '\.\/travel-zone\.js'/);
  assert.match(src, /const center = CENTER_CITIES\.some/);
  assert.doesNotMatch(src, /const CENTER = \[/);
});
test('browser config.js list equals worker list', () => {
  const src = fs.readFileSync(new URL('../../config.js', import.meta.url), 'utf8');
  const m = src.match(/centerCities: (\[[^\]]*\])/);
  const browser = vm.runInNewContext(m[1]).map(s => s.replace(/"/g, ''));
  assert.deepEqual([...browser].sort(), [...CENTER_CITIES].sort());
});
