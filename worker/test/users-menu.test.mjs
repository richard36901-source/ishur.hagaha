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
  let r = planUserChange(OWNER, { email: 's@x.co', pages: ['sales'], hide: ['leads.html#paylink', 'nope.html', 'leads.html#paylink', 7] }, null);
  assert.deepEqual(r.user.hide, ['leads.html#paylink']);
  r = planUserChange(OWNER, { email: 's@x.co', name: 'ש' }, r.user); assert.deepEqual(r.user.hide, ['leads.html#paylink']);
  assert.deepEqual(publicUser(r.user).hide, ['leads.html#paylink']);
  assert.deepEqual(hiddenTabs({ role: 'owner', hide: ['leads.html'] }), []); assert.deepEqual(hiddenTabs({ role: 'staff' }), []);
  assert.equal(planUserChange({ email: 's@x.co', role: 'staff', active: true }, { email: 's@x.co', hide: [] }, r.user).error, 'owner-only');
});
test('taps: a section switches its page; a tab is hidden and shown again; closing a section clears its hidden tabs', () => {
  let v = tap({ pages: [], hide: [] }, { sec: 'sales' }); assert.deepEqual(v, { pages: ['sales'], hide: [] });
  v = tap(v, { tab: 'leads.html#paylink', of: 'sales' }); assert.deepEqual(v.hide, ['leads.html#paylink']);
  v = tap(v, { tab: 'team.html', of: 'sales' }); assert.deepEqual(v.hide, ['leads.html#paylink', 'team.html']);
  v = tap(v, { tab: 'leads.html#paylink', of: 'sales' }); assert.deepEqual(v.hide, ['team.html']);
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

/* ── 05/12 what a worker may DO in client management ── */
import { actGroupOf as _ag, allowedActs as _aa, actBlocked as _ab, planUserChange as _puc, publicUser as _pu, authGate as _gate, createSession as _cs } from '../auth.js';
test('actions: the three groups by route and by the action in the body; a read is never an action', () => {
  assert.equal(_ag('/api/resend', {}), 'guest_send'); assert.equal(_ag('/api/guests-reset', {}), 'delete'); assert.equal(_ag('/api/grant-addon', {}), 'payment');
  assert.equal(_ag('/api/admin/action', { action: 'call-round' }), 'guest_send'); assert.equal(_ag('/api/admin/action', { action: 'pay-wait' }), 'payment'); assert.equal(_ag('/api/admin/action', { action: 'status' }), '');
  assert.equal(_ag('/api/event-cost', { action: 'list' }), ''); assert.equal(_ag('/api/event-cost', { action: 'add' }), 'payment'); assert.equal(_ag('/api/client-file', { action: 'delete-note' }), 'delete');
  assert.equal(_ag('/api/inbox/send', {}), '', 'answering a conversation is the work itself'); assert.equal(_ag('/api/crew', { action: 'shift-del' }), '');
});
test('actions: the owner and a person with every page keep all three; a worker starts with none; the owner\'s choice is kept', () => {
  /* 07/12: four more switches exist (manual_client, manual_lead, status_labels, quote_texts; own test below); these lines check the first three */
  const B3 = ['guest_send', 'delete', 'payment'], aa3 = u => _aa(u).filter(id => B3.includes(id));
  assert.deepEqual(_aa({ role: 'owner' }).length, 6);   /* 07/12 v3: manual_client left the switches (manager role) */ assert.deepEqual(aa3({ role: 'staff', pages: 'all' }).length, 3);
  assert.deepEqual(aa3({ role: 'staff', pages: ['sales'] }), []); assert.deepEqual(aa3({ role: 'staff', pages: ['sales'], acts: ['delete', 'x'] }), ['delete']);
  assert.deepEqual(aa3({ role: 'staff', pages: 'all', acts: [] }), [], 'an explicit empty list beats the default'); assert.deepEqual(_aa({ role: 'staff', pages: [], active: false, acts: 'all' }), []);
  assert.equal(_ab({ role: 'staff', pages: ['clients'] }, '/api/resend', {}), 'guest_send'); assert.equal(_ab({ role: 'staff', pages: ['clients'], acts: ['guest_send'] }, '/api/resend', {}), '');
  const owner = { role: 'owner', email: 'o@x.io' }, ex = { email: 'w@x.io', role: 'staff', pages: ['clients'], layers: [] };
  const r = _puc(owner, { email: 'w@x.io', acts: ['payment', 'nope'] }, ex, [owner, ex]); assert.deepEqual(r.user.acts, ['payment']);
  assert.equal(_puc(owner, { email: 'w@x.io', name: 'ו' }, ex, [owner, ex]).user.acts, undefined, 'nothing stored until the owner chooses');
  assert.deepEqual(aa3({ email: 'a@x.io', role: 'staff', pages: 'all', layers: 'all' }), B3); assert.equal(_pu({ role: 'owner', email: 'o@x.io' }).acts, 'all'); assert.deepEqual(_pu(ex).acts, []);
});
test('actions 07/12: manual client and status labels default to Richard and Shalev only; manual lead to whoever sees sales; a saved choice is kept', () => {
  assert.deepEqual(_aa({ role: 'staff', email: 'w@x.io', pages: 'all' }).filter(id => id === 'manual_client' || id === 'status_labels' || id === 'quote_texts'), []);
  assert.equal(_ab({ role: 'staff', email: 'w@x.io', pages: ['sales'] }, '/api/lead-quote', { texts: 'save' }), 'quote_texts'); assert.equal(_ab({ role: 'staff', email: 'w@x.io', pages: ['sales'] }, '/api/lead-quote', { texts: 'get' }), '');
  assert.deepEqual(_aa({ role: 'staff', email: 'w@x.io', pages: ['sales'] }), ['manual_lead']);
  assert.deepEqual(_aa({ role: 'staff', email: 'w@x.io', pages: ['clients'] }), []);
  assert.deepEqual(_aa({ role: 'staff', email: 'w@x.io', pages: ['sales'], acts: [], acts_v: 2 }), [], 'a choice saved since 07/12 turns the default off');
  const owner = { role: 'owner', email: 'o@x.io' }, ex = { email: 'w@x.io', role: 'staff', pages: ['sales'], layers: [] };
  const r = _puc(owner, { email: 'w@x.io', acts: [] }, ex, [owner, ex]); assert.equal(r.user.acts_v, 2); assert.deepEqual(_aa(r.user), []);
  assert.equal(_ab({ role: 'staff', email: 'w@x.io', pages: ['clients'] }, '/api/admin/manual-client', {}), '', '07/12 v3: no per-user switch; the route itself asks for the manager role');
  assert.equal(_ab({ role: 'staff', email: 'w@x.io', pages: ['sales'] }, '/api/leads-monday', { create_lead: {} }), '');
  assert.equal(_ab({ role: 'staff', email: 'w@x.io', pages: ['sales'] }, '/api/leads-monday', { labels: 'save' }), 'status_labels');
  assert.equal(_ab({ role: 'staff', email: 'w@x.io', pages: ['sales'] }, '/api/leads-monday', { labels: 'get' }), '');
});
test('actions: the gate refuses a blocked action before any handler, lets a read and an allowed action through', async () => {
  const m = new Map(), RATE = { get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, list: async () => ({ keys: [], list_complete: true }) };
  const env = { RATE, ADMIN_KEY: 'K' };
  m.set('user:w@x.io', JSON.stringify({ email: 'w@x.io', role: 'staff', pages: ['clients'], layers: [], active: true }));
  const sess = await _cs(env, 'w@x.io'); const tok = typeof sess === 'string' ? sess : sess.token || sess.session;
  const req = (path, body) => new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': '50' }, body: JSON.stringify({ admin_key: tok, ...body }) });
  let g = await _gate(req('/api/resend', { token: 't' }), env, null, {}); assert.ok(g.response, 'refused'); assert.equal(g.response.status, 403); assert.equal((await g.response.json()).error, 'action-blocked');
  g = await _gate(req('/api/event-cost', { action: 'list' }), env, null, {}); assert.ok(!g.response && g.user);
  g = await _gate(req('/api/inbox/send', { text: 'x' }), env, null, {}); assert.ok(!g.response && g.user);
  m.set('user:w@x.io', JSON.stringify({ email: 'w@x.io', role: 'staff', pages: ['clients'], layers: [], active: true, acts: ['guest_send'] }));
  g = await _gate(req('/api/resend', { token: 't' }), env, null, {}); assert.ok(!g.response && g.user, 'opened by the owner');
});
