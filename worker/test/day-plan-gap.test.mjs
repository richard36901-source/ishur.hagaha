// 04/12/2026 — Richard: "אין בדיקה יומית של מתוכנן מול מה שבאמת יצא · תטפל".
// The brain check day_plan_gap: after the day's windows close, everything planned for today that did not go out in
// full becomes ONE P1 finding with the Slack key stuck:daygap:<day>. Plus: an extra call round reads "בוצע" on the
// board only after a call of the event really rang (callreal:<token>).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECKS, dayClosed, dayGapItems } from '../brain.js';
import { slackImportant } from '../slack.js';
import { buildDashboard } from '../dashboard.js';

const TODAY = '2026-12-06';
const at = hm => Date.parse(`${TODAY}T${hm}:00+02:00`);
const kv = (o = {}) => { const m = new Map(Object.entries(o)); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); } }; };
const item = (id, kind, status, done_n, planned_n, extra = {}) => ({ id, kind, status, done_n, planned_n, label_he: id, planned_at: new Date(at('10:00')).toISOString(), reason_he: '', ...extra });
const PLAN = items => ({ today: TODAY, days: [{ day: TODAY, items }] });

test('dayClosed: Sun–Thu from 20:40, Friday from 13:10, never on Shabbat', () => {
  assert.equal(dayClosed({ dow: 'Sun', h: 20, m: 30 }), false);
  assert.equal(dayClosed({ dow: 'Sun', h: 20, m: 40 }), true);
  assert.equal(dayClosed({ dow: 'Thu', h: 23, m: 0 }), true);
  assert.equal(dayClosed({ dow: 'Fri', h: 13, m: 0 }), false);
  assert.equal(dayClosed({ dow: 'Fri', h: 13, m: 10 }), true);
  assert.equal(dayClosed({ dow: 'Sat', h: 22, m: 0 }), false);
});

test('dayGapItems: missed, unfinished and never-started rows are gaps; done rows, rows not due yet and context rows are not', () => {
  const items = [
    item('call:hodaya', 'call', 'missed', 0, 99, { reason_he: 'חלון השיחות סגור' }),
    item('send:w2', 'send', 'in_progress', 40, 113),
    item('send:never', 'send', 'waiting', 0, 20),
    item('send:done', 'send', 'done', 130, 130),
    item('call:rolled', 'call', 'done', 30, 30, { reason_he: '30 חיוגים · 12 נשארו למחר' }),
    item('send:later', 'send', 'waiting', 0, 10, { planned_at: new Date(at('23:30')).toISOString() }),
    item('event:x', 'event', 'missed', 0, 1),
    item('cron:backup', 'cron', 'missed', 0, 0, { reason_he: 'לא רץ' }),
  ];
  assert.deepEqual(dayGapItems(PLAN(items), { today: TODAY, now: at('20:45') }).map(i => i.id), ['call:hodaya', 'send:w2', 'send:never', 'cron:backup']);
  assert.deepEqual(dayGapItems(PLAN([]), { today: TODAY, now: at('20:45') }), []);
  assert.deepEqual(dayGapItems(null, { today: TODAY }), []);
});

test('brain day_plan_gap: silent while the windows are open, one P1 with the list after they close, silent when the plan is stale or clean', async () => {
  const chk = CHECKS.find(c => c.id === 'day_plan_gap'); assert.ok(chk);
  const plan = PLAN([item('call:hodaya', 'call', 'missed', 0, 99, { label_he: 'סבב שיחות של שיר · הודיה ולירן', reason_he: 'לא חויג' }), item('send:done', 'send', 'done', 5, 5)]);
  const env = { RATE: kv({ 'plan:today': JSON.stringify({ at: at('20:44'), data: plan }) }) };
  const ctx = now => ({ env, d: {}, now, today: TODAY, log: () => {} });
  assert.deepEqual(await chk.run(ctx(at('15:00'))), [], 'mid-day: nothing');
  const f = await chk.run(ctx(at('20:45')));
  assert.equal(f.length, 1);
  assert.equal(f[0].id, 'day_plan_gap:' + TODAY); assert.equal(f[0].severity, 'P1'); assert.equal(f[0].slack_key, 'stuck:daygap:' + TODAY);
  assert.match(f[0].title_he, /סוף יום: 1 דברים שתוכננו להיום לא יצאו במלואם/);
  assert.match(f[0].detail, /סבב שיחות של שיר · הודיה ולירן: 0 מתוך 99 · לא חויג/);
  assert.equal(slackImportant('🚨 *מוח · ' + f[0].title_he + '*', { key: f[0].slack_key }), true, 'reaches Slack through the strict gate');
  assert.deepEqual(await chk.run(ctx(at('22:30'))), [], 'a plan older than 25 minutes is not trusted');
  env.RATE.m.set('plan:today', JSON.stringify({ at: at('20:44'), data: PLAN([item('send:done', 'send', 'done', 5, 5)]) }));
  assert.deepEqual(await chk.run(ctx(at('20:45'))), [], 'everything went out: nothing');
});

/* ── the board: "בוצע" on an extra round needs a call that really rang ── */
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const evRow = (tok, plan) => { const r = Array(45).fill(''); r[1] = tok; r[6] = day(8); r[31] = plan; r[39] = day(-13); r[40] = day(-6); return r; };
const G = (tok, id, tries, flag, rsvp, ans) => { const g = Array(35).fill(''); g[1] = 'c'; g[2] = id; g[3] = id; g[4] = '97250123456' + id.slice(-1); g[15] = rsvp || ''; g[21] = flag ? 'נדרשת שיחה' : ''; g[22] = ans || ''; g[28] = tok; g[29] = String(tries); return g; };
const RAW = (tok, plan, guests) => ({ events: { values: [Array(45).fill('h'), evRow(tok, plan)] }, guests: { values: [Array(35).fill('h'), ...guests] } });
const row2 = d => d.sends.find(s => s.key === 'calls2');
const OLD = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }) < '2026-12-04';   /* the gate starts with rounds from 02/12 */

test('04/12 board: a hand-set extra round of yesterday that was only flagged is "בתהליך"; after a real ring it is "בוצע"', { skip: OLD }, () => {
  const raw = RAW('TOKR', 'פרמיום', [G('TOKR', 'G1', 1, false, '', 'לא ענה'), G('TOKR', 'G2', 1, false, 'מגיע', 'ענה')]);
  const job = { at: day(-1), n: 1, done: true, ids: ['G1'], prev: { G1: 1 } };
  assert.equal(row2(buildDashboard('TOKR', raw, 0, { callRound: job, callRealKnown: true, callReal: '' })).status, 'running', 'nobody was really rung');
  assert.equal(row2(buildDashboard('TOKR', raw, 0, { callRound: job, callRealKnown: true, callReal: day(-3) })).status, 'running', 'a ring from before the round does not count');
  assert.equal(row2(buildDashboard('TOKR', raw, 0, { callRound: job, callRealKnown: true, callReal: day(-1) })).status, 'sent');
  assert.equal(row2(buildDashboard('TOKR', raw, 0, { callRound: job })).status, 'sent', 'a caller that did not read the mark keeps the old rule');
});

test('04/12 board: a bought round whose day passed without a real ring is "בתהליך" with 0 dialled, not "בוצע · חויגו N" from old tries', { skip: OLD }, () => {
  const raw = RAW('TOKB', 'פרמיום', [G('TOKB', 'G1', 2, false, '', 'לא ענה'), G('TOKB', 'G2', 2, false, '', 'לא ענה'), G('TOKB', 'G3', 1, false, 'מגיע', 'ענה')]);
  const stale = row2(buildDashboard('TOKB', raw, 0, { callsAddon: true, callsAddonAt: day(-1), callRealKnown: true, callReal: '' }));
  assert.equal(stale.status, 'running'); assert.equal(stale.stats.dialed, 0);
  const rang = row2(buildDashboard('TOKB', raw, 0, { callsAddon: true, callsAddonAt: day(-1), callRealKnown: true, callReal: day(-1) }));
  assert.equal(rang.status, 'sent'); assert.equal(rang.stats.dialed, 2);
});
