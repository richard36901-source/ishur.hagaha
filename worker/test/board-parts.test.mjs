// 28/11 the event's own buttons on the board (Esti's record, labels only): counts, chips, row line — now in assets/custom-buttons.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../../dashboard.html', import.meta.url), 'utf8');
const IC = { svg: n => '<svg data-ic="' + n + '"></svg>' };
function load() { const win = { IshurIcons: IC }; vm.runInContext(readFileSync(new URL('../../assets/custom-buttons.js', import.meta.url), 'utf8'), vm.createContext({ window: win, document: {}, Array, Object, String, Number, JSON })); return win.IshurChoices; }
const C = load();
const FX = JSON.parse(readFileSync(new URL('./fixtures/board-parts.json', import.meta.url), 'utf8'));

test('fixture: counts per part (confirmed only), records and people, plus confirmed with no part', () => {
  const c = JSON.parse(JSON.stringify(C.counts(FX)));
  assert.deepEqual(c, { none: { n: 1, seats: 2 }, kotel: { n: 1, seats: 2 }, restaurant: { n: 1, seats: 3 }, both: { n: 2, seats: 5 } });
  const s = C.summary(FX);
  assert.match(s, /<b data-noi18n>כותל<\/b> <span class="bp-n">1 רשומות · 2 אנשים<\/span>/);
  assert.match(s, /<b data-noi18n>מסעדה<\/b> <span class="bp-n">1 רשומות · 3 אנשים<\/span>/);
  assert.match(s, /<b data-noi18n>כותל \+ מסעדה<\/b> <span class="bp-n">2 רשומות · 5 אנשים<\/span>/);
  assert.match(s, /אישר\/ה, בלי בחירה<\/span> <span class="bp-n">1 רשומות · 2 אנשים/);
});
test('row line and filter: the part shows on a confirmed row; a declined guest with a stale part shows none', () => {
  const g = id => FX.guests.find(x => x.id === id);
  /* 29/11 (Richard): the chosen button is the row's STATUS chip now ("מגיעים " + label unless the map gives its own phrase), not a second line */
  assert.equal(C.line(FX, g('g2')), '');
  assert.equal(C.statusText(FX, g('g2')), 'מגיעים מסעדה');
  assert.equal(C.statusText(FX, g('g5')), null, 'a declined guest with a stale part keeps the page\'s own word');
  assert.equal(C.statusText(FX, g('g6')), 'מגיעים · בלי בחירה');
  assert.equal(C.statusText({ ...FX, parts: { ...FX.parts, hide_unchosen: true } }, g('g6')), 'מגיעים');
  assert.equal(C.statusText({ ...FX, parts: { ...FX.parts, choices: JSON.parse(JSON.stringify(C.choices(FX))).map(c => c.id === 'restaurant' ? { ...c, phrase: 'מגיעים למסעדה' } : c) } }, g('g2')), 'מגיעים למסעדה');
  assert.deepEqual(FX.guests.filter(x => C.match(FX, x, 'bp-both')).map(x => x.id), ['g3', 'g4']);
  assert.deepEqual(FX.guests.filter(x => C.match(FX, x, 'bp-none')).map(x => x.id), ['g6']);
});
test('labels are escaped; an event without parts shows nothing', () => {
  const X = { ...FX, parts: { ...FX.parts, labels: { ...FX.parts.labels, kotel: '<img src=x>' } } };
  assert.ok(!/<img/.test(C.summary(X)) && /&lt;img/.test(C.summary(X)));
  const N = { guests: FX.guests };
  assert.equal(C.on(N), false); assert.equal(C.summary(N), ''); assert.equal(C.line(N, FX.guests[0]), '');
});
test('the board wires it in: script, summary above the chips, chips, filter, row line, CSV column, guest sheet, preview, editor', () => {
  assert.match(html, /<script src="assets\/custom-buttons\.js\?v=[a-z0-9]+"><\/script>/);   /* 29/11: versions are content stamps (scripts/stamp-assets.py) */
  /* 29/11 (Richard): no own-buttons section and no count lines — the buttons are the statuses: tiles, chips, row chips, the status menu */
  assert.ok(!/CH\(\)\.mountSummary\(/.test(html) && !/modChoices/.test(html), 'no summary lines, no modules-choices section');
  const mods = readFileSync(new URL('../../assets/board-modules.js', import.meta.url), 'utf8');
  assert.ok(!/sec\.id = 'modChoices'/.test(mods));
  assert.match(html, /var ct = bpOn\(\) \? CH\(\)\.tiles\(data\) : null/); assert.match(html, /var own = statusWord\(g\);/);
  assert.match(html, /JSON\.stringify\(bpOn\(\) \? \{ token: token, guest_id: cur, outcome: outcome, party: n, choice: pick \}/);
  assert.match(html, /if \(bpOn\(\)\) \{ CH\(\)\.chips\(data, list\)\.forEach/);
  assert.match(html, /else if \(\/\^bp-\/\.test\(filter\)\) \{ if \(!bpMatch\(g, filter\)\) return false; \}/);
  assert.match(html, /var fq = bpLine\(g\) \+ fqLine\(g\);/);
  assert.match(html, /if \(bpOn\(\)\) head\.push\('בחירה בכפתורים'\);/);
  assert.match(html, /\(CH\(\) \? CH\(\)\.editField\(data, g\) : ''\)/);
  assert.match(html, /IshurCustomButtons\.previewTexts\(data\)/);
  assert.match(html, /IshurCustomButtons\.mount\(box\.querySelector\('#cbHost'\), ct && ct\.buttons\)/);
  assert.ok(!/📍/.test(readFileSync(new URL('../../assets/custom-buttons.js', import.meta.url), 'utf8')));
});
