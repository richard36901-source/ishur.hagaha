import test from 'node:test'; import assert from 'node:assert/strict';
import { isTeamUpdate, teamUpdateCounts } from '../leads-monday.js';
test('06/12 updates bubble: team notes count, Noa call logs do not', () => {
  assert.equal(isTeamUpdate('לא עונה'), true);
  assert.equal(isTeamUpdate('נועה · לא ענה · ניסיון 1/5\nהקלטה: https://go.ishur.io/rec/call_x'), false);
  assert.equal(isTeamUpdate('שיחה\nהקלטה: https://go.ishur.io/rec/call_y'), false);
  assert.equal(isTeamUpdate('  '), false);
  assert.deepEqual(teamUpdateCounts([{ id: 1, updates: [{ text_body: 'א' }, { text_body: 'נועה · שיחה' }, { text_body: 'ב' }] }, { id: 2, updates: [] }]), { '1': 2 });
});
