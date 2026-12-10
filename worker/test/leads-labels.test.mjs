// node --test worker/test/leads-labels.test.mjs — 07/12/2026 a lead by hand, and the status labels, from the leads screen.
// /api/leads-monday with a fake monday gql: admin only, name+phone required, exactly one create_item and no send;
// the labels save is one update_status_column with every existing id kept, and nothing else is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleLeadsMonday } from '../leads-monday.js';
import { currentLabels, planLabels, leadCreateVars, STATUS_COLORS } from '../leads-labels.js';
import { MCOL } from '../leads-sync.js';

const SETTINGS = JSON.stringify({ done_colors: [1], labels: { 0: 'נשלח פרטים', 1: 'סגר', 2: 'לא ענה', 5: 'חדש' },
  labels_positions_v2: { 0: 3, 1: 2, 2: 1, 5: 0 },
  labels_colors: { 0: { color: '#fdab3d' }, 1: { color: '#00c875' }, 2: { color: '#df2f4a' }, 5: { color: '#c4c4c4' } } });
const kv = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); } }; };
function harness() {
  const q = [];
  const gql = async (env, query, vars) => {
    q.push({ query, vars });
    if (/create_item/.test(query)) return { create_item: { id: '999' } };
    if (/update_status_column/.test(query)) return { update_status_column: { id: 'status' } };
    if (/revision settings_str/.test(query)) return { boards: [{ columns: [{ id: 'status', revision: 'R1', settings_str: SETTINGS }] }] };
    throw new Error('unexpected query ' + query);
  };
  const env = { MONDAY_API_TOKEN: 't', RATE: kv({ 'mlb:snap': JSON.stringify({ items: {}, labels: { status: ['x'], colors: { status: {}, owner: { a: '#000000' } } } }) }) };
  const d = { okJson: (o, _, s = 200) => new Response(JSON.stringify(o), { status: s }), deny: (s, why) => new Response(JSON.stringify({ ok: false, error: why }), { status: s }), isAdmin: (_, k) => k === 'k', gql };
  const call = async body => { const r = await handleLeadsMonday(new Request('https://x/', { method: 'POST', body: JSON.stringify(body) }), env, 'o', d); return { status: r.status, j: await r.json() }; };
  return { q, env, call };
}
const muts = q => q.filter(x => /^mutation/.test(x.query));

test('pure: labels in monday order with their colour; the plan keeps ids, refuses deleting, bad colours and duplicates', () => {
  const cur = currentLabels(SETTINGS);
  assert.deepEqual(cur.map(l => l.label), ['חדש', 'לא ענה', 'סגר', 'נשלח פרטים']);
  assert.deepEqual(cur.map(l => l.color), ['explosive', 'stuck_red', 'done_green', 'working_orange']);
  const all = cur.map(l => ({ id: l.id, label: l.label, color: l.color }));
  assert.equal(planLabels(cur, all.slice(1)).why, 'cannot-delete');
  assert.equal(planLabels(cur, [...all, { label: 'חדש', color: 'purple' }]).why, 'duplicate-label');
  assert.equal(planLabels(cur, [...all, { label: 'חם', color: 'pink' }]).why, 'bad-color');
  const p = planLabels(cur, [all[1], { ...all[0], label: 'חדש!' }, ...all.slice(2), { label: 'חם', color: 'purple' }]);
  assert.equal(p.ok, true);
  assert.deepEqual(p.labels.map(l => [l.id, l.label, l.index]), [[2, 'לא ענה', 0], [5, 'חדש!', 1], [1, 'סגר', 2], [0, 'נשלח פרטים', 3], [undefined, 'חם', 4]]);
  assert.equal(p.labels.find(l => l.id === 1).is_done, true, 'the done label stays done');
  assert.ok(Object.keys(STATUS_COLORS).length >= 40);
});

test('new lead: admin only, name + phone required, exactly one create_item and nothing else', async () => {
  const h = harness();
  assert.equal((await h.call({ admin_key: 'no', create_lead: { name: 'א', phone: '0525551234' } })).status, 403);
  assert.equal((await h.call({ admin_key: 'k', create_lead: { name: '', phone: '0525551234' } })).status, 400);
  assert.equal((await h.call({ admin_key: 'k', create_lead: { name: 'א', phone: '123' } })).status, 400);
  assert.equal(h.q.length, 0, 'nothing reached monday');
  const r = await h.call({ admin_key: 'k', create_lead: { name: 'דנה לוי', phone: '+972 52-555-1234', event: 'חתונה', note: 'שילמה בביט' } });
  assert.equal(r.status, 200); assert.equal(r.j.id, '999');
  assert.equal(h.q.length, 1); assert.match(h.q[0].query, /^mutation\(\$b:ID!,\$n:String!,\$v:JSON!\)\{ create_item\(/);
  const v = JSON.parse(h.q[0].vars.v);
  assert.deepEqual(v[MCOL.status], { label: 'חדש' }); assert.equal(v[MCOL.phone].phone, '0525551234'); assert.equal(v[MCOL.source], 'ידני');
  assert.equal(v[MCOL.event], 'חתונה'); assert.equal(v[MCOL.notes].text, 'שילמה בביט'); assert.equal(v[MCOL.dial], undefined, 'Noa is never asked to dial');
  assert.equal(h.q[0].vars.n, 'דנה לוי');
  assert.equal(leadCreateVars({ name: 'x', phone: '0525551234' }).ok, true);
});

test('labels save: admin only, exactly one column-settings mutation, no item writes, screen copy follows', async () => {
  const h = harness();
  assert.equal((await h.call({ admin_key: 'no', labels: 'get' })).status, 403);
  const g = await h.call({ admin_key: 'k', labels: 'get' });
  assert.equal(g.j.ok, true); assert.equal(g.j.revision, 'R1'); assert.equal(g.j.labels.length, 4);
  h.q.length = 0;
  const list = g.j.labels.map(l => ({ id: l.id, label: l.label, color: l.color })).reverse().concat([{ label: 'חם', color: 'purple' }]);
  const s = await h.call({ admin_key: 'k', labels: 'save', revision: 'R1', list });
  assert.equal(s.j.ok, true, JSON.stringify(s.j));
  const m = muts(h.q); assert.equal(m.length, 1); assert.match(m[0].query, /update_status_column\(board_id:\$b,id:\$c,revision:\$r,settings:\$s\)/);
  assert.equal(m[0].vars.c, 'status'); assert.equal(m[0].vars.r, 'R1'); assert.equal(m[0].vars.s.labels.length, 5);
  assert.ok(!h.q.some(x => /create_item|change_multiple_column_values|change_column_value|create_update/.test(x.query)));
  const snap = JSON.parse(h.env.RATE.m.get('mlb:snap'));
  assert.deepEqual(snap.labels.status, ['נשלח פרטים', 'סגר', 'לא ענה', 'חדש', 'חם']); assert.equal(snap.labels.colors.status['חם'], '#9d50dd'); assert.equal(snap.labels.colors.owner.a, '#000000');
});

test('labels save: a deleted label, or a column changed in monday meanwhile, writes nothing', async () => {
  const h = harness();
  const cur = currentLabels(SETTINGS).map(l => ({ id: l.id, label: l.label, color: l.color }));
  const del = await h.call({ admin_key: 'k', labels: 'save', revision: 'R1', list: cur.slice(1) });
  assert.equal(del.j.ok, false); assert.equal(del.j.why, 'cannot-delete'); assert.deepEqual(del.j.labels, ['חדש']);
  const old = await h.call({ admin_key: 'k', labels: 'save', revision: 'OLD', list: cur });
  assert.equal(old.j.why, 'changed-in-monday');
  assert.equal(muts(h.q).length, 0);
});

test('07/12 owner colours: the owner column, colours and order (no rename, add or delete); the screen copy follows', async () => {
  const h = harness();
  const g = await h.call({ admin_key: 'k', labels: 'get', column: 'owner' });
  assert.equal(g.j.ok, true);
  assert.ok(h.q[0].query.includes(MCOL.owner) && !h.q[0].query.includes('"status"'), 'the owner column is read');
  const all = g.j.labels.map(l => ({ id: l.id, label: l.label, color: l.color }));
  /* 07/12 v2 Richard: reorder is now allowed (drag like the statuses); a repeated id is refused */
  for (const bad of [all.slice(1), [...all, { label: 'חדש2', color: 'purple' }], [all[0], all[0], ...all.slice(2)], [{ ...all[0], label: 'שם אחר' }, ...all.slice(1)]]) {
    const r = await h.call({ admin_key: 'k', labels: 'save', column: 'owner', revision: 'R1', list: bad });
    assert.equal(r.j.ok, false); assert.equal(r.j.why, 'owner-colors-only');
  }
  assert.equal(muts(h.q).length, 0, 'nothing written for a refused plan');
  const r = await h.call({ admin_key: 'k', labels: 'save', column: 'owner', revision: 'R1', list: [{ ...all[0], color: 'purple' }, ...all.slice(1)] });
  assert.equal(r.j.ok, true);
  const m = muts(h.q); assert.equal(m.length, 1); assert.equal(m[0].vars.c, MCOL.owner);
  const snap = JSON.parse(h.env.RATE.m.get('mlb:snap'));
  assert.equal(snap.labels.colors.owner[all[0].label], STATUS_COLORS.purple);
  assert.deepEqual(snap.labels.status, ['x'], 'the status names are untouched');
  /* reorder: saved on the monday owner column with the new positions, the screen copy keeps the order */
  const rev = [all[1], all[0], ...all.slice(2)];
  const r2 = await h.call({ admin_key: 'k', labels: 'save', column: 'owner', revision: 'R1', list: rev });
  assert.equal(r2.j.ok, true, JSON.stringify(r2.j));
  const m2 = muts(h.q).at(-1); assert.equal(m2.vars.c, MCOL.owner);
  assert.deepEqual(m2.vars.s.labels.map(l => [l.id, l.index]), rev.map((l, i) => [l.id, i]));
  assert.deepEqual(JSON.parse(h.env.RATE.m.get('mlb:snap')).labels.owner, rev.map(l => l.label));
});

test('two statuses with one colour are refused before monday is called (10/12: monday answers INVALID_INPUT)', () => {
  const cur = [{ id: 1, label: 'א', color: 'purple' }, { id: 2, label: 'ב', color: 'blackish' }];
  const all = cur.map(l => ({ id: l.id, label: l.label, color: l.color }));
  const r = planLabels(cur, [...all, { label: 'רשימה שחורה', color: 'blackish' }]);
  assert.equal(r.ok, false); assert.equal(r.why, 'duplicate-color'); assert.deepEqual(r.labels, ['ב', 'רשימה שחורה']);
  assert.equal(planLabels(cur, [...all, { label: 'רשימה שחורה', color: 'dark_red' }]).ok, true);
});
