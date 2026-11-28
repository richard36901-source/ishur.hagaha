// 28/11 btn-map.js on the board: part counts beside the totals, a chip per part, the part on the guest row
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../../dashboard.html', import.meta.url), 'utf8');
const a = html.indexOf('/* BPARTS-START */'), b = html.indexOf('/* BPARTS-END */');
assert.ok(a > 0 && b > a, 'the parts block is in dashboard.html');
const esc = "function escH(x) { return String(x == null ? '' : x).replace(/[&<>\"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); }";
const IC = { svg: n => '<svg data-ic="' + n + '"></svg>' };
const mk = data => new Function('data', 'IshurIcons', esc + html.slice(a, b) + '\nreturn { bpOn, bpCounts, bpMatch, bpLine, bpSummary, bpOf };')(data, IC);
const FX = JSON.parse(readFileSync(new URL('./fixtures/board-parts.json', import.meta.url), 'utf8'));

test('fixture: counts per part (confirmed only), records and people, plus confirmed with no part', () => {
  const B = mk(FX);
  assert.deepEqual(B.bpCounts(), { kotel: { n: 1, seats: 2 }, restaurant: { n: 1, seats: 3 }, both: { n: 2, seats: 5 }, none: { n: 1, seats: 2 } });
  const s = B.bpSummary();
  assert.match(s, /<b>כותל<\/b> · 1 רשומות \(2 אנשים\)/);
  assert.match(s, /<b>מסעדה<\/b> · 1 רשומות \(3 אנשים\)/);
  assert.match(s, /<b>כותל \+ מסעדה<\/b> · 2 רשומות \(5 אנשים\)/);
  assert.match(s, /אישרו בלי לבחור · 1 \(2\)/);
});
test('row line and filter: the part shows on a confirmed row; a declined guest with a stale part shows none', () => {
  const B = mk(FX), g = id => FX.guests.find(x => x.id === id);
  assert.equal(B.bpLine(g('g2')), '<div class="row-fq"><svg data-ic="pin"></svg>מסעדה</div>');
  assert.equal(B.bpLine(g('g5')), '');
  assert.deepEqual(FX.guests.filter(x => B.bpMatch(x, 'bp-both')).map(x => x.id), ['g3', 'g4']);
  assert.deepEqual(FX.guests.filter(x => B.bpMatch(x, 'bp-none')).map(x => x.id), ['g6']);
});
test('labels are escaped; an event without parts shows nothing', () => {
  const B = mk({ ...FX, parts: { ...FX.parts, labels: { ...FX.parts.labels, kotel: '<img src=x>' } } });
  assert.ok(!/<img/.test(B.bpSummary()) && /&lt;img/.test(B.bpSummary()));
  const N = mk({ guests: FX.guests });
  assert.equal(N.bpOn(), false); assert.equal(N.bpSummary(), ''); assert.equal(N.bpLine(FX.guests[0]), '');
});
test('the board wires it in: summary above the chips, chips, filter, row line, CSV column', () => {
  assert.match(html, /\$\('filters'\)\.innerHTML = bpSummary\(\) \+ opts\.map\(/);
  assert.match(html, /else if \(\/\^bp-\/\.test\(filter\)\) \{ if \(!bpMatch\(g, filter\)\) return false; \}/);
  assert.match(html, /var fq = bpLine\(g\) \+ fqLine\(g\);/);
  assert.match(html, /if \(bpOn\(\)\) head\.push\('חלק באירוע'\);/);
});
test('line icons, not emoji: pin icon on the board and the answers page', () => {
  const icons = readFileSync(new URL('../../assets/icons.js', import.meta.url), 'utf8');
  assert.match(icons, /\n    pin: '<path/);
  const ans = readFileSync(new URL('../../answers.html', import.meta.url), 'utf8');
  assert.match(ans, /assets\/icons\.js/); assert.match(ans, /IshurIcons\.svg\('pin'\)/);
  const blk = html.slice(a, b) + html.slice(html.indexOf("if (bpOn()) BP_KEYS"), html.indexOf("fqSteps().forEach(function (st) {\n      opts.push("));
  assert.ok(!/📍/.test(blk) && !/📍/.test(ans));
});
