// 10/12/2026 · a client arranged the hall four times and nothing was kept: the seating page saves by itself after
// every change, and the server refused after 60 map saves (30 guest saves) an hour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('../../seating.html', import.meta.url), 'utf8');

test('the hourly room for seating saves fits a page that saves after every change', () => {
  const m = /const SEAT_SAVES_PER_HOUR = (\d+);/.exec(src);
  assert.ok(m, 'one named limit');
  assert.ok(Number(m[1]) >= 1000, 'at least 1000 saves an hour');
  assert.match(src, /overBudget\(env, 'rl:seating:' \+ token, SEAT_SAVES_PER_HOUR, 3600\)/);
  assert.match(src, /Array\.isArray\(b\.tables\) && await overBudget\(env, 'rl:seatplan:' \+ tok, SEAT_SAVES_PER_HOUR, 3600\)/, 'a read of the map is not counted');
  assert.doesNotMatch(src, /'rl:seat(plan|ing):' \+ \w+, \d+,/, 'no small fixed number left');
});

test('the page sends the map only when it changed and tries a failed save again', () => {
  assert.match(page, /sendPlan = plan !== planSent/);
  assert.match(page, /sendPlan \? postJson\('seatplan'/);
  assert.match(page, /failN\+\+;[\s\S]{0,400}autoT = setTimeout\(function \(\) \{ \$\('save'\)\.click\(\); \}/, 'a failed save is retried by itself');
});

test('a map that did not load is never saved over', () => {
  assert.match(page, /if \(!p \|\| p\.ok !== true \|\| !Array\.isArray\(p\.tables\)\) \{[^\n]*loadFail = true;[^\n]*return; \}/);
  assert.match(page, /if \(loadFail\) \{ clearTimeout\(autoT\);[^\n]*return; \}/, 'the save handler stops first');
});

test('the seating screen is never handed an older copy of the hall from the browser', () => {
  const ux = readFileSync(new URL('../../assets/ux.js', import.meta.url), 'utf8');
  assert.match(ux, /var EDIT_PAGE = \/\\\/seating\(\\\.html\)\?\$\/\.test\(location\.pathname\);/);
  assert.match(ux, /if \(!isApi \|\| fresh \|\| EDIT_PAGE\) return origFetch\(url, opts\);/);
});
