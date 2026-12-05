// node --test worker/test/users-menu.test.mjs — 05/12/2026 (Richard): the users screen follows the side rail, and under each
// section the owner picks which tabs of the row under the top bar a person gets (user.hide).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MENU, TAB_HREFS, PAGES, planUserChange, publicUser, hiddenTabs } from '../auth.js';
import { PAGE_OF } from '../roles.js';

const html = fs.readFileSync(new URL('../../next/users.html', import.meta.url), 'utf8');
const nextAccess = new Function(html.split('/*ACCESS*/')[1].split('/*END*/')[0] + '; return nextAccess;')();
const IDS = PAGES.map(p => p.id), tap = (v, t) => nextAccess(v, t, MENU, IDS);
const OWNER = { email: 'o@x.co', role: 'owner', active: true };

test('the menu: every section is a known page id, every tab is a link the role map knows, and the side rail order is kept', () => {
  assert.deepEqual(MENU.filter(m => !m.corner).map(m => m.label), ['נתונים', 'מכירות', 'לקוחות', 'שליחות ושיחות', 'צוות']);   /* 05/12 evening, Richard: דיילות moved under לקוחות */
  /* 05/12 later the same evening, Richard: דיילות moved again, into the new צוות section */
  assert.deepEqual(MENU.find(m => m.id === 'journal').tabs, [{ href: 'calendar.html', label: 'דיילות' }]);
  assert.ok(!MENU.find(m => m.id === 'clients').tabs.some(t => t.href === 'calendar.html'));
  for (const m of MENU) { assert.ok(IDS.includes(m.id), m.id); for (const t of m.tabs) { assert.ok(PAGE_OF[t.href] !== undefined, t.href); assert.equal(PAGE_OF[t.href], t.page || m.id, t.href + ' sits under the page that guards it'); } }
  const bar = fs.readFileSync(new URL('../../next/assets/adminbar.js', import.meta.url), 'utf8');
  for (const m of MENU) for (const t of m.tabs) assert.ok(bar.includes(`{ href: '${t.href}', label: '${t.label}' }`), 'the bar writes the same tab: ' + t.href);
});
test('hide is stored only for real tabs, kept when a change does not mention it, and never applies to the owner', () => {
  let r = planUserChange(OWNER, { email: 's@x.co', pages: ['sales'], hide: ['leads.html#script', 'nope.html', 'leads.html#script', 7] }, null);
  assert.deepEqual(r.user.hide, ['leads.html#script']);
  r = planUserChange(OWNER, { email: 's@x.co', name: 'ש' }, r.user); assert.deepEqual(r.user.hide, ['leads.html#script']);
  assert.deepEqual(publicUser(r.user).hide, ['leads.html#script']);
  assert.deepEqual(hiddenTabs({ role: 'owner', hide: ['leads.html'] }), []); assert.deepEqual(hiddenTabs({ role: 'staff' }), []);
  assert.equal(planUserChange({ email: 's@x.co', role: 'staff', active: true }, { email: 's@x.co', hide: [] }, r.user).error, 'owner-only');
});
test('taps: a section switches its page; a tab is hidden and shown again; closing a section clears its hidden tabs', () => {
  let v = tap({ pages: [], hide: [] }, { sec: 'sales' }); assert.deepEqual(v, { pages: ['sales'], hide: [] });
  v = tap(v, { tab: 'leads.html#script', of: 'sales' }); assert.deepEqual(v.hide, ['leads.html#script']);
  v = tap(v, { tab: 'team.html', of: 'sales' }); assert.deepEqual(v.hide, ['leads.html#script', 'team.html']);
  v = tap(v, { tab: 'leads.html#script', of: 'sales' }); assert.deepEqual(v.hide, ['team.html']);
  assert.deepEqual(tap(v, { tab: 'inbox.html', of: 'sends' }), v, 'a tab of a closed section does nothing');
  v = tap(v, { sec: 'sales' }); assert.deepEqual(v, { pages: [], hide: [] });
});
test('taps: the money tabs under נתונים carry the money page with them', () => {
  let v = tap({ pages: [], hide: [] }, { sec: 'data' }); assert.deepEqual(v.pages, ['data', 'money']);
  v = tap(v, { tab: 'bills.html', of: 'data' }); assert.deepEqual(v, { pages: ['data', 'money'], hide: ['bills.html'] });
  v = tap(v, { tab: 'report.html', of: 'data' }); v = tap(v, { tab: 'admin.html?view=money', of: 'data' });
  assert.deepEqual(v, { pages: ['data'], hide: [] }, 'the last money tab off = the money page off');
  v = tap(v, { tab: 'report.html', of: 'data' }); assert.deepEqual(v.pages, ['data', 'money']); assert.deepEqual(v.hide.sort(), ['admin.html?view=money', 'bills.html'], 'only the tab she tapped is shown');
  v = tap(v, { tab: 'admin.html', of: 'data' }); assert.ok(v.hide.includes('admin.html')); assert.deepEqual(v.pages, ['data', 'money']);
});
test('taps: "everything" gives all pages with nothing hidden, and takes it all away on the second tap', () => {
  let v = tap({ pages: ['sales'], hide: ['team.html'] }, { sec: '*' }); assert.deepEqual(v, { pages: 'all', hide: [] });
  assert.deepEqual(tap(v, { sec: '*' }), { pages: [], hide: [] });
  assert.deepEqual(tap({ pages: 'all', hide: [] }, { tab: 'team.html', of: 'sales' }), { pages: 'all', hide: ['team.html'] });
  assert.equal(TAB_HREFS.length, new Set(TAB_HREFS).size);
});
