// node --test worker/test/lead-stats.test.mjs — 05/12/2026 lead analytics (lead-stats.js) and the status log (lead-status-log.js):
// Israel weekday/hour buckets across both DST changes, medians and durations, the join of calls to a lead by normalised phone,
// "never guess a close time", who may read the route, the sealed call days, and that every status change we see is written down.
// monday is a fake function in this file; nothing leaves the machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ilParts, ilNoon, median, mean, outcomeKind, arrivalOf, dedupeLog, actsSummary, endOf, callRows, callsByPhone, factsOf, aggregate, handleLeadStats, loadCalls, MAX_BUILD, WON, NOT_RELEVANT } from '../lead-stats.js';
import { logStatus, markSince, readStatusLog } from '../lead-status-log.js';
import { handleMondayWebhook, reconcileLeads, editLead, boardLeads, BOARD, MCOL } from '../leads-sync.js';
import { accessOf } from '../crew.js';
import { makeStore } from '../store.js';

const J = JSON.stringify, H = 3600e3, D = 24 * H, T = s => Date.parse(s);
function kv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map();
  return { m, meta, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) };
}

/* ── time ── */
test('Israel weekday and hour: summer and winter, both sides of each clock change, and midnight is hour 0', () => {
  assert.deepEqual(ilParts(T('2026-10-24T20:30:00Z')), { day: '2026-10-24', hour: 23, dow: 6 }, 'the last summer evening (UTC+3): Saturday 23:30');
  assert.deepEqual(ilParts(T('2026-10-25T20:30:00Z')), { day: '2026-10-25', hour: 22, dow: 0 }, 'one day later the clock is UTC+2: Sunday 22:30');
  assert.deepEqual(ilParts(T('2026-03-26T21:30:00Z')), { day: '2026-03-26', hour: 23, dow: 4 }, 'the last winter evening: Thursday 23:30');
  assert.deepEqual(ilParts(T('2026-03-27T21:30:00Z')), { day: '2026-03-28', hour: 0, dow: 6 }, 'after the spring change the same UTC time is already Saturday 00:30');
  assert.deepEqual(ilParts(T('2026-12-01T22:00:00Z')), { day: '2026-12-02', hour: 0, dow: 3 }, 'midnight is 0, never 24');
  for (const day of ['2026-07-01', '2026-12-01', '2026-10-25', '2026-03-27']) assert.deepEqual([ilParts(ilNoon(day)).day, ilParts(ilNoon(day)).hour], [day, 12], day);
});
test('median and mean: odd, even, empty, and values that are not numbers are left out', () => {
  assert.equal(median([5, 1, 3]), 3); assert.equal(median([4, 1, 3, 2]), 2.5); assert.equal(median([]), null); assert.equal(median([7, null, NaN, undefined]), 7);
  assert.equal(mean([1, 2, 6]), 3); assert.equal(mean([]), null);
});
test('won and lost are exact labels: "סגר במקום אחר" is a loss, not a close', () => {
  assert.equal(outcomeKind('סגר'), 'won'); assert.equal(outcomeKind('סגר במקום אחר'), 'lost'); assert.equal(outcomeKind('לא רלוונטי'), 'lost');
  for (const s of ['חדש', 'לא ענה', 'שיחה חוזרת', 'נשלח פרטים', '']) assert.equal(outcomeKind(s), 'open', s);
});

/* ── one lead ── */
test('when a lead came in: the item time; an earlier "first seen" day wins and then the hour is unknown', () => {
  assert.deepEqual(arrivalOf({ created_at: '2026-11-10T08:00:00Z', first_at: '2026-11-10' }), { ts: T('2026-11-10T08:00:00Z'), hour: true });
  assert.deepEqual(arrivalOf({ created_at: '2026-11-10T08:00:00Z', first_at: '' }), { ts: T('2026-11-10T08:00:00Z'), hour: true });
  assert.deepEqual(arrivalOf({ created_at: '2026-11-10T08:00:00Z', first_at: '2026-10-02' }), { ts: ilNoon('2026-10-02'), hour: false }, 'put into monday after the fact');
  assert.deepEqual(arrivalOf({ created_at: '2026-11-10T08:00:00Z', first_at: '2026-11-12' }), { ts: T('2026-11-10T08:00:00Z'), hour: true }, 'a later date does not move it');
  assert.equal(arrivalOf({ created_at: '', first_at: '' }), null);
});
test('the status log without repeats: the webhook and the screen edit recording one change count once', () => {
  const log = dedupeLog([{ i: '1', t: 'סגר', at: 30 }, { i: '1', t: 'לא ענה', at: 10 }, { i: '1', t: 'סגר', at: 31 }, { i: '2', t: 'סגר', at: 5 }, { i: '1', t: 'חדש', at: 40 }, { i: '1', t: 'סגר', at: 50 }]);
  assert.deepEqual(log.map(e => [e.i, e.t, e.at]), [['2', 'סגר', 5], ['1', 'לא ענה', 10], ['1', 'סגר', 30], ['1', 'חדש', 40], ['1', 'סגר', 50]]);
});
test('a timeline becomes counts: messages each way, failed sends and double presses left out, status edits read from the text', () => {
  const s = actsSummary([
    { kind: 'wa_out', dir: 'out', at: '2026-11-10T08:05:00Z' }, { kind: 'wa_in', dir: 'in', at: '2026-11-10T08:09:00Z' }, { kind: 'wa_out', dir: 'out', at: '2026-11-10T08:01:00Z', meta: { ok: false } },
    { kind: 'reach', dir: 'out', at: '2026-11-11T10:00:00Z', meta: { state: 'sent' } }, { kind: 'reach', dir: 'out', at: '2026-11-11T10:00:05Z', meta: { state: 'repeat' } }, { kind: 'reach', dir: 'in', at: '2026-11-11T11:00:00Z', meta: { state: 'callback' } },
    { kind: 'status', at: '2026-11-12T09:00:00Z', text: 'סטטוס: לא ענה → לא רלוונטי · מחיר: 100 → 200' }, { kind: 'status', at: '2026-11-12T10:00:00Z', text: 'טיפול: שלו → נועה' }, { kind: 'note', at: '2026-11-12T10:00:00Z', text: 'x' }], 7);
  assert.deepEqual(s, { at: 7, wi: 1, wo: 1, o: [T('2026-11-10T08:05:00Z')], r: [T('2026-11-11T10:00:00Z')], st: [[T('2026-11-12T09:00:00Z'), 'לא ענה', 'לא רלוונטי']] });
});
test('when a lead closed: the log first, then the payment, then a screen edit, and never a guess', () => {
  const won = { status: WON, m_at: '2026-11-20T00:00:00Z' }, nr = { status: NOT_RELEVANT };
  assert.deepEqual(endOf(won, { log: [{ t: WON, at: 100 }, { t: 'חדש', at: 200 }, { t: WON, at: 300, x: 1 }], crm: { closed_at: '2026-11-15T10:00:00Z' } }), { at: 300, src: 'log', approx: true }, 'the last time it reached the status it has now');
  assert.deepEqual(endOf(won, { log: [{ t: 'לא ענה', at: 100 }], crm: { closed_at: '2026-11-15T10:00:00Z' } }), { at: T('2026-11-15T10:00:00Z'), src: 'payment', approx: false });
  assert.deepEqual(endOf(nr, { crm: { closed_at: '2026-11-15T10:00:00Z' }, acts: { st: [[50, 'חדש', 'לא ענה'], [60, 'לא ענה', NOT_RELEVANT]] } }), { at: 60, src: 'screen', approx: false }, 'a payment time never dates a loss');
  assert.equal(endOf(won, {}), null, 'no record of the change: unknown, not "last updated in monday"');
  assert.equal(endOf({ status: 'לא ענה' }, { log: [{ t: 'לא ענה', at: 5 }] }), null, 'an open lead has no end');
});
const callRec = (phone, at, o = {}) => ({ id: 'c' + at, kind: 'call', area: o.area || 'נועה', phone, ts: T(at), at, data: { agent: o.agent || 'נועה', call_id: 'c' + at, duration_s: o.dur ?? 40, outcome: o.dur === 0 ? '' : 'שיחה', disconnection: o.disc || '', ...(o.rep ? { kind: 'rep' } : {}) } });
test('calls: only lead and rep calls are kept, the phone is normalised, and they join the lead by that phone', () => {
  const rows = callRows([callRec('972501234567', '2026-11-10T09:00:00Z'), callRec('0501234567', '2026-11-11T09:00:00Z', { rep: true, dur: 0 }), callRec('972509999999', '2026-11-10T09:00:00Z', { agent: 'שיר', area: 'שיר' }),
    callRec('972501234567', '2026-11-10T09:05:00Z', { area: 'בקרה' }), callRec('972555077733', '2026-11-10T09:00:00Z'), callRec('', '2026-11-10T09:00:00Z', { rep: true }), null]);
  assert.deepEqual(rows, [['972501234567', T('2026-11-10T09:00:00Z'), 1, 'lead'], ['972501234567', T('2026-11-11T09:00:00Z'), 0, 'rep']], 'a guest call, a quality note, an inbound call on our own line and a call with no phone are not lead calls');
  const by = callsByPhone([...rows].reverse());
  assert.deepEqual(by.get('972501234567').map(r => r[1]), [T('2026-11-10T09:00:00Z'), T('2026-11-11T09:00:00Z')]); assert.equal(by.get('972500000000'), undefined);
});
test('one lead: calls are counted until the close, the first touch is the earliest one after it came in, a touch from before is not a response', () => {
  const lead = { id: 'm1', item_id: '1', name: 'דנה', phone: '972501234567', source: 'fb / paid', status: WON, created_at: '2026-11-10T08:00:00Z', first_at: '2026-11-10' };
  const A = T('2026-11-10T08:00:00Z');
  const f = factsOf(lead, { log: [{ t: WON, at: A + 3 * D }], acts: { wi: 2, wo: 3, o: [A - H, A + 10 * 60e3], r: [A + 5 * H, A + 4 * D], st: [] }, calls: [['972501234567', A + 2 * H, 0, 'lead'], ['972501234567', A + D, 1, 'rep'], ['972501234567', A + 5 * D, 1, 'rep']] });
  assert.deepEqual([f.calls, f.answered, f.reach, f.wa_in, f.wa_out], [2, 1, 1, 2, 3]);
  assert.deepEqual([f.first_ms, f.first_kind, f.dur_ms, f.end_src, f.end_approx, f.kind, f.sk], [10 * 60e3, 'wa', 3 * D, 'log', false, 'won', 'מטא']);
  const open = factsOf({ ...lead, status: 'לא ענה' }, { calls: [['972501234567', A + 2 * H, 0, 'lead'], ['972501234567', A + 9 * D, 1, 'rep']] });
  assert.deepEqual([open.calls, open.answered, open.first_ms, open.first_kind, open.end_at, open.dur_ms, open.wa_in], [2, 1, 2 * H, 'call', 0, null, null], 'no timeline read yet: WhatsApp is unknown, not zero');
  const late = factsOf({ ...lead, first_at: '2026-10-01' }, { log: [{ t: WON, at: A }], acts: { wi: 0, wo: 1, o: [A], r: [], st: [] } });
  assert.deepEqual([late.hour, late.first_ms, late.end_approx], [false, null, true], 'without an arrival hour there is no first-response time and the duration is marked approximate');
  assert.equal(factsOf(lead, { crm: { closed_at: '2026-11-09T08:00:00Z' } }).dur_ms, 0, 'paid before the item existed: zero, never negative');
});

/* ── the screen's numbers ── */
const row = (o = {}) => ({ id: 'm' + Math.random(), name: '', phone: '', source: '', sk: 'ישיר', status: 'חדש', kind: 'open', at: T('2026-11-10T08:00:00Z'), hour: true, calls: 0, answered: 0, reach: 0, wa_in: 0, wa_out: 0, first_ms: null, first_kind: '', end_at: 0, end_src: '', end_approx: false, dur_ms: null, ...o });
test('the summary: counts, percentages, medians over known times only, calls per closed and per lost lead, best day and hour', () => {
  const sun10 = T('2026-11-08T08:00:00Z'), mon21 = T('2026-11-09T19:00:00Z');   /* Sunday 10:00 and Monday 21:00 in Israel */
  const rows = [
    row({ at: sun10, sk: 'מטא', status: WON, kind: 'won', end_at: mon21, dur_ms: 2 * D, calls: 2, reach: 1, first_ms: 60e3 }),
    row({ at: sun10 + 60e3, sk: 'מטא', status: WON, kind: 'won', end_at: mon21 + D, dur_ms: 4 * D, calls: 1, first_ms: 3 * 60e3 }),
    row({ at: sun10 + 120e3, sk: 'גוגל', status: WON, kind: 'won', calls: 0 }),                                   /* closed, time unknown */
    row({ at: mon21, sk: 'מטא', status: NOT_RELEVANT, kind: 'lost', end_at: mon21 + D, dur_ms: D, calls: 4, first_ms: -5 }),
    row({ at: mon21 + 60e3, sk: 'ישיר', status: 'סגר במקום אחר', kind: 'lost', calls: 0 }),
    row({ at: ilNoon('2026-11-08'), hour: false, sk: 'ישיר' }), row({ at: 0 })];
  const a = aggregate(rows), s = a.summary;
  assert.deepEqual([s.leads, s.won, s.won_pct, s.lost, s.lost_pct, s.not_relevant, s.not_relevant_pct, s.open, a.undated], [6, 3, 50, 2, 33.3, 1, 16.7, 1, 1]);
  assert.deepEqual([s.close_median_ms, s.close_avg_ms, s.close_known, s.lost_median_ms, s.lost_known], [3 * D, 3 * D, 2, D, 1], 'the closed lead with no known time is left out and counted as missing');
  assert.deepEqual([s.first_median_ms, s.first_known], [2 * 60e3, 2], 'a negative first response is not a response');
  assert.deepEqual([s.calls_per_won, s.calls_per_lost], [4 / 3, 2]);
  assert.deepEqual([s.best_arr_dow, s.best_arr_hour, s.best_won_dow, s.best_won_hour], [{ i: 0, n: 4 }, { i: 10, n: 3 }, { i: 1, n: 1 }, { i: 21, n: 2 }]);
  assert.equal(a.arrivals.cells[0][10], 3); assert.equal(a.arrivals.cells[1][21], 2); assert.deepEqual([a.arrivals.n, a.arrivals.no_hour, a.arrivals.dow[0]], [6, 1, 4], 'a lead without an hour counts in its weekday only');
  assert.deepEqual([a.closings.n, a.closings.cells[1][21], a.closings.cells[2][21]], [2, 1, 1], 'closings: won leads with a known time, by the time they closed');
  assert.deepEqual(a.sources, [{ k: 'מטא', n: 3 }, { k: 'ישיר', n: 2 }, { k: 'גוגל', n: 1 }]);
  assert.ok(a.rows[0].at >= a.rows[1].at && a.rows.length === 6);
});
test('the filters: an Israel date range on the arrival day, a source, closed or not closed; an empty set gives nulls, not NaN', () => {
  const rows = [row({ at: T('2026-11-08T21:30:00Z'), sk: 'מטא', status: WON, kind: 'won' }), row({ at: T('2026-11-08T22:30:00Z'), sk: 'מטא' }), row({ at: T('2026-11-20T10:00:00Z'), sk: 'גוגל', status: NOT_RELEVANT, kind: 'lost' })];
  assert.equal(aggregate(rows, { from: '2026-11-08', to: '2026-11-08' }).summary.leads, 1, '00:30 on the 9th in Israel is not the 8th');
  assert.equal(aggregate(rows, { from: '2026-11-09' }).summary.leads, 2); assert.equal(aggregate(rows, { to: '2026-11-09' }).summary.leads, 2);
  assert.deepEqual(aggregate(rows, { source: 'מטא' }).sources.map(x => x.k), ['מטא', 'גוגל'], 'the source list keeps every source of the range');
  assert.equal(aggregate(rows, { source: 'מטא', outcome: 'won' }).summary.leads, 1); assert.equal(aggregate(rows, { outcome: 'notwon' }).summary.leads, 2);
  const e = aggregate(rows, { from: '2027-01-01' }).summary;
  assert.deepEqual([e.leads, e.won_pct, e.close_median_ms, e.calls_per_won, e.best_arr_dow, e.first_median_ms], [0, null, null, null, null, null]);
  assert.equal(aggregate(rows, { from: 'garbage', to: '1' }).summary.leads, 3, 'a date that is not a date filters nothing');
});

/* ── the status log ── */
const ENV = st => ({ RATE: st, MONDAY_API_TOKEN: 't', MONDAY_WEBHOOK_SECRET: 's', ADMIN_KEY: 'k' });
const g = it => ({ id: it.id, name: it.name || 'ליד ' + it.id, state: 'active', created_at: it.created_at || '2026-11-10T08:00:00Z', updated_at: it.updated_at || '2026-11-16T08:00:00Z', group: { id: 'g', title: 'פעילים' }, board: { id: BOARD },
  column_values: [{ id: MCOL.status, text: it.status, label: it.status, value: '{}' }, { id: MCOL.phone, text: it.phone || '', value: '{}' }, { id: MCOL.source, text: it.source || '', value: '""' }, { id: MCOL.first, text: it.first || '', value: '{}' }] });
function monday(items) {
  const calls = [];
  const gql = async (env, q, v) => {
    calls.push(q);
    if (/^mutation/.test(q)) { const it = items.find(x => x.id === v.i), c = JSON.parse(v.v); if (c[MCOL.status]) it.status = c[MCOL.status].label; it.updated_at = new Date(T(it.updated_at || '2026-11-16T08:00:00Z') + 60e3).toISOString(); return { change_multiple_column_values: { id: it.id, updated_at: it.updated_at } }; }
    if (/columns\(ids/.test(q)) return { boards: [{ columns: [] }] };
    if (/items_page/.test(q)) return { boards: [{ items_page: { cursor: null, items: items.map(g) } }] };
    return { items: items.filter(x => v.i.includes(x.id)).map(g) };
  };
  return { gql, calls };
}
const hook = (env, gql, id, now) => handleMondayWebhook(new Request('https://x/webhooks/monday-leads?k=s', { method: 'POST', body: J({ event: { boardId: BOARD, pulseId: id } }) }), env, new URL('https://x/webhooks/monday-leads?k=s'), { gql, now });
const logOf = async st => (await readStatusLog({ RATE: st })).entries.map(e => [e.i, e.f, e.t, e.at, e.v, e.x]);

test('the log itself: one key per change, read back oldest first from the listing; nothing for "no change" or an empty status', async () => {
  const st = kv(), env = { RATE: st };
  assert.equal(await logStatus(env, '7', 'חדש', 'חדש'), false); assert.equal(await logStatus(env, '7', 'חדש', ''), false); assert.equal(await logStatus(env, '', 'חדש', 'סגר'), false); assert.equal(await logStatus({}, '7', 'חדש', 'סגר'), false);
  assert.equal(await logStatus(env, '7', 'לא ענה', 'סגר', { now: 2000, via: 'screen' }), true); assert.equal(await logStatus(env, 'm7', 'חדש', 'לא ענה', { now: 9000, at: 1000, via: 'recon', approx: true }), true);
  assert.deepEqual(await logOf(st), [['7', 'חדש', 'לא ענה', 1000, 'recon', 1], ['7', 'לא ענה', 'סגר', 2000, 'screen', 0]]);
  assert.equal(await markSince(env, 500), 500); assert.equal(await markSince(env, 900), 500, 'the start is written once'); assert.equal((await readStatusLog(env)).since, 500);
  assert.deepEqual([...st.m.keys()].sort(), ['lsc:7:1000', 'lsc:7:2000', 'lsc:since']);
});
test('the first read of the board after a deploy logs nothing: a lead that closed long ago is not stamped "closed now"', async () => {
  const st = kv(), env = ENV(st), items = [{ id: '101', status: 'סגר', phone: '050-123-4567' }, { id: '102', status: 'חדש', phone: '050-123-4568' }], m = monday(items);
  assert.equal((await reconcileLeads(env, { gql: m.gql, now: T('2026-12-05T08:00:00Z') })).first, true);
  assert.deepEqual(await logOf(st), []); assert.equal((await readStatusLog(env)).since, T('2026-12-05T08:00:00Z'), 'but the log is marked live from this moment');
  assert.deepEqual(await hook(env, m.gql, '101', T('2026-12-05T08:01:00Z')).then(r => r.json()), { ok: true, id: 'm101', changed: false }); assert.deepEqual(await logOf(st), [], 'a webhook with no status change logs nothing');
  items.push({ id: '103', status: 'סגר', phone: '050-123-4569' });
  await hook(env, m.gql, '103', T('2026-12-05T08:02:00Z')); assert.deepEqual(await logOf(st), [], 'a lead seen for the first time is never logged');
});
test('a status change in monday is logged by the webhook with the time it arrived; the same webhook twice logs once', async () => {
  const st = kv(), env = ENV(st), items = [{ id: '101', status: 'חדש', phone: '050-123-4567' }], m = monday(items);
  await reconcileLeads(env, { gql: m.gql, now: T('2026-12-05T08:00:00Z') });
  items[0].status = 'לא רלוונטי'; items[0].updated_at = '2026-12-05T09:00:00Z';
  const at = T('2026-12-05T09:00:03Z'); await hook(env, m.gql, '101', at); await hook(env, m.gql, '101', at + 2000);
  assert.deepEqual(await logOf(st), [['101', 'חדש', 'לא רלוונטי', at, 'webhook', 0]]);
});
test('a change the webhook missed is logged by the healing read, marked approximate, at the time monday last touched the item', async () => {
  const st = kv(), env = ENV(st), items = [{ id: '101', status: 'חדש', phone: '050-123-4567' }, { id: '102', status: 'חדש', phone: '050-123-4568', updated_at: '2026-11-16T08:00:00Z' }], m = monday(items);
  await reconcileLeads(env, { gql: m.gql, now: T('2026-12-05T08:00:00Z') });
  items[0].status = 'סגר'; items[0].updated_at = '2026-12-05T09:30:00Z';
  await reconcileLeads(env, { gql: m.gql, now: T('2026-12-05T10:00:00Z') });
  assert.deepEqual(await logOf(st), [['101', 'חדש', 'סגר', T('2026-12-05T09:30:00Z'), 'recon', 1]]);
  await reconcileLeads(env, { gql: m.gql, now: T('2026-12-05T10:05:00Z') }); assert.equal((await logOf(st)).length, 1, 'the next read finds nothing new');
});
test('an edit from the leads screen is logged once monday accepted it; an edit of another field is not; and nothing but the one edit is written to monday', async () => {
  const st = kv(), env = ENV(st), items = [{ id: '101', status: 'לא ענה', phone: '050-123-4567' }], m = monday(items);
  await reconcileLeads(env, { gql: m.gql, now: T('2026-12-05T08:00:00Z') });
  const now = T('2026-12-05T11:00:00Z');
  assert.equal((await editLead(env, 'm101', { fields: { status: 'סגר' }, base: { status: 'לא ענה' } }, { gql: m.gql, now })).status, 200);
  assert.equal((await editLead(env, 'm101', { fields: { price: 900 } }, { gql: m.gql, now: now + 1000 })).status, 200);
  assert.equal((await editLead(env, 'm101', { fields: { status: 'מומצא' } }, { gql: m.gql, now: now + 2000 })).status, 400);
  await hook(env, m.gql, '101', now + 3000);
  assert.deepEqual(await logOf(st), [['101', 'לא ענה', 'סגר', now, 'screen', 0]]);
  assert.equal(m.calls.filter(q => /^mutation/.test(q)).length, 2, 'the two accepted edits; the log itself writes nothing to monday');
});

/* ── the route ── */
const WHO = { owner: 'richardtomskiy@gmail.com', manager: 'shalevdrix3@gmail.com', rep: 'dana@example.test', nobody: 'nobody@example.test' };
const PEOPLE = { ['user:' + WHO.owner]: J({ email: WHO.owner, name: 'ריצארד', role: 'owner', pages: 'all', active: true }), ['user:' + WHO.manager]: J({ email: WHO.manager, name: 'שלו', role: 'staff', pages: 'all', active: true }),
  ['user:' + WHO.rep]: J({ email: WHO.rep, name: 'דנה', role: 'staff', pages: ['sales'], active: true }), ['user:' + WHO.nobody]: J({ email: WHO.nobody, name: 'אורח', role: 'staff', pages: [], active: true }), 'caller:972500000011': J({ name: 'דנה', email: WHO.rep, active: true }) };
const NOW = T('2026-10-30T10:00:00Z');
function deps(audit = {}, seen = []) {
  return { now: NOW, isAdmin: (env, k) => !!k && k === env.ADMIN_KEY, access: accessOf, store: env => makeStore(env),
    okJson: (o) => new Response(J(o), { status: 200 }), deny: (code, error) => new Response(J({ ok: false, error }), { status: code }),
    auditQueryEx: async (env, q) => { seen.push(q.from); assert.equal(q.from, q.to, 'one Israel day per read'); assert.equal(q.kind, 'call'); const v = audit[q.from]; return v === 'cut' ? { items: [], truncated: true, failed: 0 } : { items: v || [], truncated: false, failed: 0 }; } };
}
const ask = (env, d, who, body = {}) => handleLeadStats(new Request('https://x/api/lead-stats', { method: 'POST', headers: who ? { 'x-ishur-user': WHO[who] } : {}, body: J({ admin_key: 'k', ...body }) }), env, '', d);
async function world() {
  const st = kv(PEOPLE), env = ENV(st);
  const items = [{ id: '1', name: 'דנה כהן', status: 'סגר', phone: '050-123-4567', source: 'fb / paid', created_at: '2026-10-25T08:00:00Z' }, { id: '2', name: 'יוסי לוי', status: 'לא רלוונטי', phone: '050-123-4568', source: 'google', created_at: '2026-10-26T09:00:00Z' },
    { id: '3', name: 'מיכל', status: 'לא ענה', phone: '050-123-4569', source: '', created_at: '2026-10-28T19:00:00Z' }, { id: '4', name: 'ישן', status: 'סגר', phone: '', source: '', created_at: '2026-10-27T08:00:00Z', first: '2026-09-01' }];
  await reconcileLeads(env, { gql: monday(items).gql, now: NOW - 60e3 });
  const store = makeStore(env);
  await store.upsert('leads', { id: 'L972501234567', phone: '972501234567', status: 'closed', closed_at: '2026-10-27T08:00:00Z', created_at: '2026-10-25T08:00:00Z' });
  await store.appendActivity({ entity_type: 'lead', entity_id: 'L972501234567', kind: 'wa_out', dir: 'out', text: 'היי', at: '2026-10-25T08:02:00Z' });
  await store.appendActivity({ entity_type: 'lead', entity_id: 'L972501234567', kind: 'wa_in', dir: 'in', text: 'שלום', at: '2026-10-25T08:05:00Z' });
  await store.appendActivity({ entity_type: 'lead', entity_id: 'L972501234568', kind: 'reach', dir: 'out', text: 'ניסינו', at: '2026-10-26T12:00:00Z', meta: { state: 'sent' } });
  await logStatus(env, '2', 'לא ענה', 'לא רלוונטי', { now: T('2026-10-29T09:00:00Z'), via: 'webhook' });
  const audit = { 20261025: [callRec('972501234567', '2026-10-25T09:00:00Z', { dur: 0 })], 20261026: [callRec('972501234567', '2026-10-26T09:00:00Z', { rep: true }), callRec('972507777777', '2026-10-26T09:00:00Z', { agent: 'שיר', area: 'שיר' })], 20261029: [callRec('0501234569', '2026-10-29T10:00:00Z')] };
  return { st, env, audit };
}
test('the route answers the owner and the manager only: a rep, a signed-in nobody and a wrong key get 403 and no data', async () => {
  const { env, audit } = await world(), d = deps(audit);
  for (const who of ['owner', 'manager']) { const r = await ask(env, d, who); assert.equal(r.status, 200, who); assert.equal((await r.json()).ok, true); }
  for (const who of ['rep', 'nobody']) { const r = await ask(env, d, who), t = await r.text(); assert.equal(r.status, 403, who); assert.deepEqual(JSON.parse(t), { ok: false, error: 'not-allowed' }); assert.ok(!/97250|דנה כהן/.test(t)); }
  assert.equal((await ask(env, d, 'owner', { admin_key: 'wrong' })).status, 403); assert.equal((await ask(env, d, 'owner', { admin_key: '' })).status, 403);
  assert.equal((await handleLeadStats(new Request('https://x/api/lead-stats', { method: 'POST', body: 'not json' }), env, '', d)).status, 400);
  assert.equal((await ask({ ADMIN_KEY: 'k' }, d, 'owner')).status, 503);
});
test('the route: the call history is built a few days per request and each finished day is read once; a day whose read was cut is asked again, never stored half', async () => {
  const { st, env, audit } = await world(), seen = [], d = deps({ ...audit, 20261023: 'cut' }, seen);
  let j = await (await ask(env, d, 'owner')).json();
  assert.deepEqual([j.partial, j.pending.call_days, seen.length], [true, 4, MAX_BUILD + 2], 'three finished days + today and yesterday');
  assert.deepEqual(seen.slice(0, 3), ['20261028', '20261027', '20261026'], 'newest first');
  j = await (await ask(env, d, 'owner')).json(); assert.deepEqual([j.pending.call_days, j.pending.failed_days, seen.length], [2, 1, MAX_BUILD + 2 + 3], 'today and yesterday are kept for ten minutes');
  j = await (await ask(env, d, 'owner')).json(); assert.deepEqual([j.partial, j.pending.call_days, j.pending.failed_days], [true, 1, 1], 'the cut day stays pending');
  d.auditQueryEx = deps(audit, seen).auditQueryEx;
  j = await (await ask(env, d, 'owner')).json(); assert.deepEqual([j.partial, j.pending.call_days, j.pending.timelines], [false, 0, 0]);
  const n = seen.length; await ask(env, d, 'owner'); assert.equal(seen.length, n, 'nothing is read again once it is built');
  assert.deepEqual(Object.keys(JSON.parse(st.m.get('lstat:calls:2026-10')).days).sort(), ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28']);
  const calls = await loadCalls(env, d, NOW); assert.equal(calls.rows.length, 3, 'the guest call is not in it');
});
test('the route: one lead end to end — came in, calls, WhatsApp, first touch, time to close — and the filters reach the numbers', async () => {
  const { env, audit } = await world(), d = deps(audit), realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('the analytics route must not call out'); };
  try {
    for (let i = 0; i < 3; i++) await ask(env, d, 'owner');
    const j = await (await ask(env, d, 'manager')).json(), by = Object.fromEntries(j.rows.map(r => [r.name, r]));
    const a = by['דנה כהן'], A = T('2026-10-25T08:00:00Z');
    assert.deepEqual([a.phone, a.sk, a.kind, a.at, a.calls, a.answered, a.wa_in, a.wa_out, a.first_ms, a.first_kind, a.end_at, a.end_src, a.dur_ms], ['972501234567', 'מטא', 'won', A, 2, 1, 1, 1, 120e3, 'wa', T('2026-10-27T08:00:00Z'), 'payment', 2 * D]);
    const b = by['יוסי לוי']; assert.deepEqual([b.kind, b.reach, b.calls, b.end_src, b.end_at, b.first_kind, b.first_ms], ['lost', 1, 0, 'log', T('2026-10-29T09:00:00Z'), 'reach', 3 * H]);
    const c = by['מיכל']; assert.deepEqual([c.kind, c.calls, c.answered, c.end_at, c.dur_ms, c.wa_in], ['open', 1, 1, 0, null, 0], 'the call is joined although the log wrote the phone as 050…');
    const o = by['ישן']; assert.deepEqual([o.kind, o.hour, o.end_at, o.dur_ms], ['won', false, 0, null], 'closed long ago with no record of when: unknown');
    assert.deepEqual([j.summary.leads, j.summary.won, j.summary.close_known, j.summary.close_median_ms, j.summary.not_relevant, j.summary.first_known], [4, 2, 1, 2 * D, 1, 3], 'three leads have a first touch: a WhatsApp after 2 minutes, a reach press after 3 hours, a call the next day');
    assert.deepEqual([j.coverage.total, j.coverage.ended, j.coverage.ended_known, j.coverage.ended_by, j.coverage.calls_since, j.today], [4, 3, 2, { log: 1, payment: 1, screen: 0 }, '2026-10-22', '2026-10-30']);
    assert.equal(j.arrivals.cells[0][10], 1, 'Sunday 25/10 10:00, the first day of winter time'); assert.equal(j.arrivals.no_hour, 1); assert.equal(j.closings.cells[2][10], 1);
    const f = await (await ask(env, d, 'owner', { from: '2026-10-26', to: '2026-10-28', outcome: 'notwon' })).json();
    assert.deepEqual([f.summary.leads, f.rows.map(r => r.name).sort(), f.sources.map(s => s.k).sort()], [2, ['יוסי לוי', 'מיכל'], ['גוגל', 'ישיר']]);
    assert.equal((await (await ask(env, d, 'owner', { source: 'מטא' })).json()).summary.leads, 1);
  } finally { globalThis.fetch = realFetch; }
});
test('the route with nothing stored yet: an honest empty answer', async () => {
  const st = kv(PEOPLE), j = await (await ask(ENV(st), deps({}), 'owner')).json();
  assert.deepEqual([j.ok, j.summary.leads, j.rows, j.coverage.synced_at, j.coverage.log_since], [true, 0, [], 0, 0]);
  assert.deepEqual((await boardLeads(ENV(st))).items, []);
});

/* the same gate through the worker's own fetch: the route is wired, a Google session keeps its identity all the way in,
   and the page's way of signing (the session in admin_key) works */
test('wiring: POST /api/lead-stats through the worker — the owner and the manager get the numbers, a rep and a stranger are refused by the role gate, the batch route does not carry it', async () => {
  const { default: worker } = await import('../index.js'); const { createSession } = await import('../auth.js');
  const st = kv({ ...PEOPLE, ['user:' + WHO.owner]: J({ email: WHO.owner, name: 'ריצארד', role: 'owner', pages: 'all', layers: [], active: true }) }), env = ENV(st), ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  await reconcileLeads(env, { gql: monday([{ id: '1', name: 'דנה כהן', status: 'סגר', phone: '050-123-4567', created_at: '2026-12-01T08:00:00Z' }]).gql, now: Date.now() - 60e3 });
  const post = async (path, body) => { const r = await worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, body: J(body) }), env, ctx); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {} return { status: r.status, j, t }; };
  const S = {}; for (const who of Object.keys(WHO)) S[who] = await createSession(env, WHO[who]);
  const realFetch = globalThis.fetch; globalThis.fetch = async () => { throw new Error('no request may leave'); };
  try {
    for (const who of ['owner', 'manager']) { const r = await post('/api/lead-stats', { admin_key: S[who] }); assert.equal(r.status, 200, who + ' ' + r.t.slice(0, 200)); assert.deepEqual([r.j.ok, r.j.summary.leads, r.j.rows[0].name, r.j.rows[0].phone], [true, 1, 'דנה כהן', '972501234567'], who); }
    for (const who of ['rep', 'nobody']) for (const body of [{ admin_key: S[who] }, { session: S[who] }]) { const r = await post('/api/lead-stats', body); assert.equal(r.status, 403, who); assert.equal(r.j.error, 'not-allowed', who + ': refused by the role gate, not by the key'); assert.ok(!/97250|דנה כהן/.test(r.t)); }
    assert.equal((await post('/api/lead-stats', { admin_key: 'us.' + 'f'.repeat(64) })).status, 403, 'a session nobody holds');
    assert.equal((await post('/api/lead-stats', {})).status, 403);
    const get = await worker.fetch(new Request('https://go.ishur.io/api/lead-stats?admin_key=k', { headers: { 'X-Admin-Key': 'k' } }), env, ctx); assert.notEqual(get.status, 200, 'never a GET: nothing about a lead on an address');
    const home = await post('/api/admin/home', { admin_key: S.rep, want: ['lead-stats'] }); assert.ok(!/97250|דנה כהן/.test(home.t), 'the batch route does not serve it');
  } finally { globalThis.fetch = realFetch; }
});
