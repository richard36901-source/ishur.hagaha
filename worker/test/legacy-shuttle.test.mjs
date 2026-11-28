import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyShuttleSettings, shirFollowupVars } from '../event-settings.js';

const BUS = { id: 'bus', label: 'הסעה מבאר שבע', q: 'במידה ותהיה הסעה…', yes: 'כן', no: 'לא' };
test('the older bus question becomes Shir\'s shuttle question when the event has no new settings (Shalev 26/11)', () => {
  const v = shirFollowupVars(legacyShuttleSettings(null, BUS));
  assert.equal(v.ask_shuttle, 'כן'); assert.equal(v.shuttle_details, 'מבאר שבע'); assert.match(v.followup_questions, /הסעה/);
});
test('a new shuttle question wins; the older one stays on beside other new questions (28/11); no question → nothing asked', () => {
  const own = { questions: { shuttle: { on: true, details: 'מחיפה' } } };
  assert.equal(legacyShuttleSettings(own, BUS), own);
  const s = { questions: { food: { on: true } } };
  const v2 = shirFollowupVars(legacyShuttleSettings(s, BUS));
  assert.equal(v2.ask_shuttle, 'כן'); assert.equal(v2.shuttle_details, 'מבאר שבע'); assert.equal(v2.ask_food, 'כן');
  assert.equal(legacyShuttleSettings(s, null), s);
  assert.equal(shirFollowupVars(legacyShuttleSettings(null, null)).ask_shuttle, '');
  assert.equal(shirFollowupVars(legacyShuttleSettings(null, { id: 'other', q: 'x' })).ask_shuttle, '');
});
