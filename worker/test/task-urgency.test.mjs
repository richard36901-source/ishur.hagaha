// node --test worker/test/task-urgency.test.mjs — 16/12/2026 Richard: a task has an urgency, and a new task reaches the
// person it is given to: our app push by default, WhatsApp from Noa's number behind cfg:task_wa, Slack behind cfg:task_slack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shabbatHold } from '../index.js';
import { handleTeam, listOrder, urgencyError, summaryOf, openInvoiceTask, drainTaskNotices, URGENCIES, URGENCY_HE } from '../teamissues.js';
import { taskWaText, mayNow, announceTask } from '../task-notify.js';
import { pushTask, handleStaffPushKind, endpointHash } from '../staff-push.js';
import { planUserChange, publicUser, userPhone } from '../auth.js';
import { HOLD_TEMPLATE } from '../wa-hold.js';

/* fake people only */
const A = 'dana@example.test', B = 'yoav@example.test', C = 'noam@example.test', PA = '972500007001', PB = '972500007002';
const DAY = Date.parse('2026-12-16T10:00:00Z');      /* Wednesday 12:00 in Israel */
const NIGHT = Date.parse('2026-12-16T21:30:00Z');    /* Wednesday 23:30 */
const MORNING = Date.parse('2026-12-17T07:05:00Z');  /* Thursday 09:05 */
const EARLY = Date.parse('2026-12-17T06:50:00Z');    /* Thursday 08:50 */
const SHABBAT = Date.parse('2026-12-19T10:00:00Z');  /* Saturday 12:00 */
const SUN_EARLY = Date.parse('2026-12-20T03:00:00Z');/* Sunday 05:00: still held */
const SUN_9 = Date.parse('2026-12-20T07:10:00Z');    /* Sunday 09:10 */
const H = 3600e3;
function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), getWithMetadata: async () => ({ value: null }) };
}
const users = (extra = {}) => ({
  ['user:' + A]: JSON.stringify({ email: A, name: 'דנה', role: 'owner', pages: 'all', layers: 'all', active: true, phone: PA }),
  ['user:' + B]: JSON.stringify({ email: B, name: 'יואב', role: 'staff', pages: 'all', layers: 'all', active: true, phone: PB }),
  ['user:' + C]: JSON.stringify({ email: C, name: 'נועם', role: 'staff', pages: ['sales'], layers: [], active: true }),
  ...extra,
});
/* every sender is a recorder: nothing real can leave a test */
function mkD(now) {
  const log = { slack: [], push: [], wa: [], tmpl: [] };
  const d = {
    okJson: o => new Response(JSON.stringify(o), { status: 200 }), deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }),
    isAdmin: (_e, k) => k === 'k', now: () => d.t, t: now, notifyEvent: async () => ({ id: 'n1' }),
    slackSend: async (_e, text) => { log.slack.push(text); },
    pushTask: async (_e, email, id) => { log.push.push({ email, id }); return { ok: true, sent: 1 }; },
    sendText: async (_e, to, text) => { log.wa.push({ to, text }); return { ok: true }; },
    sendTemplate: async (_e, to, name, _p, _i, _l, ch) => { log.tmpl.push({ to, name, ch }); return { ok: true }; },
    shabbatHold, ownerPhone: '972500000000', log,
  };
  return d;
}
const call = async (env, who, body, d) => {
  const r = await handleTeam(new Request('https://x/api/team', { method: 'POST', headers: who ? { 'x-ishur-user': who } : {}, body: JSON.stringify({ admin_key: 'k', ...body }) }), env, '', d);
  return { status: r.status, ...(await r.json()) };
};
const openWin = (phone, now) => ({ ['conv:' + phone]: JSON.stringify({ last_in_ts: now - 2 * H, last_in_line: 'client' }) });
const mk = (env, d, from, to, extra = {}) => call(env, from, { action: 'create', type: 'request', title: 'להזמין פרחים לאולם', assignee: to, ...extra }, d);

/* ── A. urgency ─────────────────────────────────────────────────────────── */
test('urgency: five values with the Hebrew labels he wrote; the default is none; a wrong value is refused', async () => {
  assert.deepEqual(URGENCIES, ['urgent', 'today', 'soon', 'week', 'none']);
  assert.deepEqual(URGENCY_HE, { urgent: 'דחוף', today: 'היום', soon: 'בזמן הקרוב', week: 'השבוע', none: 'ללא דחיפות' });
  const env = { RATE: kv(users()) }, d = mkD(DAY);
  const c0 = await mk(env, d, A, B);
  assert.equal(c0.ok, true); assert.equal(c0.item.urgency, 'none', 'created without it → none');
  assert.equal('urg' in summaryOf(c0.item), false, 'none is not written into the index row');
  const bad = await mk(env, d, A, B, { urgency: 'asap' });
  assert.deepEqual([bad.ok, bad.error], [false, 'bad-urgency']);
  for (const u of URGENCIES) { const c = await mk(env, d, A, B, { urgency: u }); assert.equal(c.item.urgency, u); assert.equal(JSON.parse(env.RATE.m.get('teamissue:' + c.item.id)).urgency, u); }
  const idx = JSON.parse(env.RATE.m.get('teamissueidx'));
  assert.deepEqual(idx.map(r => r.urg || 'none').sort(), ['none', 'none', 'soon', 'today', 'urgent', 'week'].sort(), 'the index carries it');
  assert.deepEqual((await call(env, A, { op: 'me' }, d)).urgency_he, URGENCY_HE, 'the panel gets the labels');
  assert.ok((await call(env, B, { op: 'list' }, d)).items.some(r => r.urg === 'urgent'), 'and the list rows');
});
test('urgency: the list is sorted by urgency first, then by the order it had (status, newest change)', () => {
  const rows = [
    { id: 'n1', status: 'open', updated_at: '2026-12-16T09:00:00Z' },
    { id: 'w1', urg: 'week', status: 'open', updated_at: '2026-12-16T09:00:00Z' },
    { id: 't2', urg: 'today', status: 'in_progress', updated_at: '2026-12-16T11:00:00Z' },
    { id: 'u1', urg: 'urgent', status: 'done', updated_at: '2026-12-10T09:00:00Z' },
    { id: 't1', urg: 'today', status: 'open', updated_at: '2026-12-16T08:00:00Z' },
    { id: 's1', urg: 'soon', status: 'open', updated_at: '2026-12-16T09:00:00Z' },
    { id: 't0', urg: 'today', status: 'open', updated_at: '2026-12-16T10:00:00Z' },
    { id: 'x', urg: 'nonsense', status: 'open', updated_at: '2026-12-16T12:00:00Z' },
  ];
  assert.deepEqual(rows.slice().sort(listOrder).map(r => r.id), ['u1', 't0', 't1', 't2', 's1', 'w1', 'x', 'n1']);
});
test('urgency: the opener or the assignee changes it later, with a history line; nobody else; not on a closed task', async () => {
  const env = { RATE: kv(users()) }, d = mkD(DAY);
  const id = (await mk(env, d, B, C, { urgency: 'week' })).item.id;
  const by = await call(env, C, { action: 'urgency', id, urgency: 'urgent' }, d);
  assert.equal(by.ok, true); assert.equal(by.item.urgency, 'urgent');
  assert.deepEqual([by.item.history.at(-1).by, by.item.history.at(-1).urg, by.item.history.at(-1).note], [C, 'urgent', 'דחיפות: השבוע ← דחוף']);
  assert.equal(by.item.status, 'open', 'the status does not move');
  assert.equal(JSON.parse(env.RATE.m.get('teamissueidx')).find(r => r.id === id).urg, 'urgent');
  assert.equal((await call(env, B, { action: 'urgency', id, urgency: 'none' }, d)).item.urgency, 'none', 'the opener too');
  assert.equal('urg' in JSON.parse(env.RATE.m.get('teamissueidx')).find(r => r.id === id), false);
  assert.equal((await call(env, B, { action: 'urgency', id, urgency: 'none' }, d)).error, 'same-urgency');
  assert.equal((await call(env, B, { action: 'urgency', id, urgency: 'now' }, d)).error, 'bad-urgency');
  assert.equal((await call(env, A, { action: 'urgency', id, urgency: 'today' }, d)).error, 'not-yours', 'an admin who only sees it may not');
  assert.equal((await call(env, B, { op: 'urgency', id, urgency: 'today' }, d)).status, 400, 'a write is never taken as a read');
  assert.equal(urgencyError({ opener: B, assignee: C, status: 'closed', urgency: 'week' }, B, 'today'), 'closed');
  assert.equal(d.log.slack.length, 1, 'a change of urgency tells nobody (only the creation did)');
});

/* ── B. the new-task notice ─────────────────────────────────────────────── */
test('the WhatsApp text: who, the title, the urgency when there is one, the text (300), the link', () => {
  const it = { id: 'tiabc12345', title: 'להזמין פרחים לאולם', text: 'עד יום חמישי', urgency: 'today' };
  assert.equal(taskWaText(it, 'דנה'), 'משימה חדשה מדנה: להזמין פרחים לאולם\nדחיפות: היום\nעד יום חמישי\nhttps://ishur.io/next/admin.html#team=tiabc12345');
  assert.equal(taskWaText({ ...it, text: '', urgency: 'none' }, 'דנה'), 'משימה חדשה מדנה: להזמין פרחים לאולם\nhttps://ishur.io/next/admin.html#team=tiabc12345');
  assert.equal(taskWaText({ ...it, text: 'א'.repeat(900) }, 'דנה').split('\n')[2].length, 300);
});
test('default: a new task for someone else → ONE app push, no WhatsApp, and the Slack line as before', async () => {
  const env = { RATE: kv({ ...users(), ...openWin(PB, DAY) }) }, d = mkD(DAY);
  const c = await mk(env, d, A, B, { urgency: 'today' });
  assert.deepEqual(d.log.push, [{ email: B, id: c.item.id }]);
  assert.equal(d.log.wa.length + d.log.tmpl.length, 0, 'cfg:task_wa is not set → WhatsApp stays off');
  assert.equal(d.log.slack.length, 1); assert.match(d.log.slack[0], /בקשת לקוח חדשה/);
  assert.equal(c.notified.task.queued, false);
  /* "0" is off as well */
  await env.RATE.put('cfg:task_wa', '0'); await mk(env, d, A, B);
  assert.equal(d.log.wa.length, 0); assert.equal(d.log.push.length, 2);
});
test('my own task: no push, no WhatsApp, no Slack', async () => {
  const env = { RATE: kv({ ...users(), 'cfg:task_wa': '1', ...openWin(PA, DAY) }) }, d = mkD(DAY);
  const c = await mk(env, d, A, A, { urgency: 'urgent' });
  assert.equal(c.ok, true); assert.equal(d.log.push.length + d.log.wa.length + d.log.tmpl.length + d.log.slack.length, 0);
  assert.equal(c.notified.task.why, 'own-task'); assert.equal(env.RATE.m.has('taskwaq'), false);
});
test('cfg:task_wa "1": the assignee gets the WhatsApp from Noa\'s line at once in the day; no phone → no WhatsApp and no error', async () => {
  const env = { RATE: kv({ ...users(), 'cfg:task_wa': '1', ...openWin(PB, DAY) }) }, d = mkD(DAY);
  const c = await mk(env, d, A, B, { urgency: 'soon', text: 'שלושה זרים' });
  assert.deepEqual(d.log.wa, [{ to: PB, text: `משימה חדשה מדנה: להזמין פרחים לאולם\nדחיפות: בזמן הקרוב\nשלושה זרים\nhttps://ishur.io/next/admin.html#team=${c.item.id}` }]);
  assert.equal(d.log.tmpl.length, 0, 'an open window: no template'); assert.equal(d.log.push.length, 1, 'the push goes as well');
  assert.deepEqual(c.notified.task.wa, { ok: true });
  const n = await mk(env, d, A, C);   /* נועם has no phone on the record */
  assert.equal(n.ok, true); assert.equal(d.log.wa.length, 1); assert.deepEqual(n.notified.task.wa, { ok: false, why: 'no-phone' });
  assert.equal(d.log.push.at(-1).email, C, 'the push does not need a phone');
});
test('cfg:task_wa "1", closed 24h window: through holdIfClosed. The text is kept, the template nudge goes, no free text is tried', async () => {
  const env = { RATE: kv({ ...users(), 'cfg:task_wa': '1', ['conv:' + PB]: JSON.stringify({ last_in_ts: DAY - 30 * H, last_in_line: 'client' }) }) }, d = mkD(DAY);
  const c = await mk(env, d, A, B, { urgency: 'today' });
  assert.equal(d.log.wa.length, 0);
  assert.deepEqual(d.log.tmpl, [{ to: PB, name: HOLD_TEMPLATE, ch: 'client' }]);
  const held = JSON.parse(env.RATE.m.get('wahold:' + PB));
  assert.equal(held.length, 1); assert.match(held[0].text, /^משימה חדשה מדנה: להזמין פרחים לאולם\nדחיפות: היום\n/);
  assert.deepEqual(c.notified.task.wa, { ok: true, held: true, asked: true });
  assert.equal(env.RATE.m.has('human:' + PB), false, 'a task notice is not "a person took the conversation"');
});
test('night (21:00-09:00): a task that is not urgent waits in the queue; an urgent one goes at once', async () => {
  const env = { RATE: kv({ ...users(), 'cfg:task_wa': '1', ...openWin(PB, NIGHT) }) }, d = mkD(NIGHT);
  const q = await mk(env, d, A, B, { urgency: 'today' });
  assert.equal(d.log.push.length + d.log.wa.length + d.log.tmpl.length, 0);
  assert.deepEqual([q.notified.task.queued, q.notified.task.why], [true, 'night']);
  assert.deepEqual(JSON.parse(env.RATE.m.get('taskwaq')).map(x => x.id), [q.item.id]);
  const u = await mk(env, d, A, B, { urgency: 'urgent' });
  assert.deepEqual(d.log.push, [{ email: B, id: u.item.id }]); assert.equal(d.log.wa.length, 1); assert.match(d.log.wa[0].text, /דחיפות: דחוף/);
  assert.equal(JSON.parse(env.RATE.m.get('taskwaq')).length, 1, 'the urgent one is not queued');
  assert.equal(mayNow({ urgency: 'urgent' }, NIGHT, false), true); assert.equal(mayNow({ urgency: 'today' }, NIGHT, false), false);
  assert.equal(mayNow({}, Date.parse('2026-12-16T19:00:00Z'), false), false, '21:00 sharp is night'); assert.equal(mayNow({}, Date.parse('2026-12-16T18:59:00Z'), false), true);
});
test('the drain: nothing before 09:00; at the first tick after 09:00 each waiting task goes ONCE, oldest first', async () => {
  const env = { RATE: kv({ ...users(), 'cfg:task_wa': '1', ...openWin(PB, MORNING) }) }, d = mkD(NIGHT);
  const first = (await mk(env, d, A, B, { urgency: 'week', title: 'ראשונה' })).item.id; d.t = NIGHT + 60e3;
  const second = (await mk(env, d, A, B, { title: 'שנייה' })).item.id;
  const closed = (await mk(env, d, A, B, { title: 'נסגרה בלילה' })).item.id;
  await call(env, A, { action: 'status', id: closed, to: 'closed' }, d);
  assert.deepEqual(await drainTaskNotices(env, d, EARLY), { sent: 0, left: 2 }, '08:50: still night (the closed one is dropped)');
  assert.equal(d.log.push.length + d.log.wa.length, 0);
  assert.deepEqual(await drainTaskNotices(env, d, MORNING), { sent: 2, left: 0 });
  assert.deepEqual(d.log.push.map(p => p.id), [first, second]); assert.deepEqual(d.log.wa.map(w => w.text.split('\n')[0]), ['משימה חדשה מדנה: ראשונה', 'משימה חדשה מדנה: שנייה']);
  assert.equal(env.RATE.m.has('taskwaq'), false);
  assert.deepEqual(await drainTaskNotices(env, d, MORNING + 600e3), { sent: 0, left: 0 }, 'the next tick sends nothing again');
  assert.equal(d.log.push.length, 2); assert.equal(d.log.wa.length, 2);
});
test('Shabbat (Friday 14:00 → Sunday 06:00): nothing goes, urgent included; it waits for the first allowed tick', async () => {
  const env = { RATE: kv({ ...users(), 'cfg:task_wa': '1', ...openWin(PB, Date.parse('2026-12-20T06:00:00Z')) }) }, d = mkD(SHABBAT);   /* she wrote on Sunday 06:00 Israel time: the window is open at both ticks */
  const u = await mk(env, d, A, B, { urgency: 'urgent' }), n = await mk(env, d, A, B, { urgency: 'today' });
  assert.equal(d.log.push.length + d.log.wa.length + d.log.tmpl.length, 0);
  assert.deepEqual([u.notified.task.queued, u.notified.task.why], [true, 'shabbat']);
  assert.deepEqual(await drainTaskNotices(env, d, SHABBAT + H), { sent: 0, left: 2 });
  assert.deepEqual(await drainTaskNotices(env, d, SUN_EARLY), { sent: 0, left: 2 }, 'Sunday 05:00 is still held');
  assert.deepEqual(await drainTaskNotices(env, d, Date.parse('2026-12-20T04:10:00Z')), { sent: 1, left: 1 }, 'Sunday 06:10: the urgent one goes, the other waits for 09:00');
  assert.deepEqual(d.log.push.map(p => p.id), [u.item.id]);
  assert.deepEqual(await drainTaskNotices(env, d, SUN_9), { sent: 1, left: 0 });
  assert.deepEqual(d.log.push.map(p => p.id), [u.item.id, n.item.id]); assert.equal(d.log.wa.length, 2);
  /* a caller that hands in no Shabbat clock never sends at once */
  const e2 = { RATE: kv(users()) }; const r = await announceTask(e2, { id: 'tiabc12345', opener: A, assignee: B, urgency: 'urgent' }, { pushTask: async () => { throw new Error('must not push'); } }, DAY);
  assert.equal(r.queued, true);
});
test('cfg:task_slack "0": a new task posts nothing to Slack; a comment still does. No senders wired → the route works as before', async () => {
  const env = { RATE: kv({ ...users(), 'cfg:task_slack': '0' }) }, d = mkD(DAY);
  const c = await mk(env, d, A, B);
  assert.equal(d.log.slack.length, 0); assert.equal(d.log.push.length, 1);
  await call(env, B, { action: 'comment', id: c.item.id, text: 'על זה' }, d);
  assert.equal(d.log.slack.length, 1); assert.match(d.log.slack[0], /תגובה חדשה/);
  assert.equal(d.log.push.length, 1, 'a comment is not pushed'); assert.equal(d.log.wa.length, 0);
  const bare = { okJson: d.okJson, deny: d.deny, isAdmin: d.isAdmin, notifyEvent: d.notifyEvent };
  const b = await mk({ RATE: kv(users()) }, bare, A, B, { urgency: 'urgent' });
  assert.equal(b.ok, true); assert.equal(b.notified.task.why, 'no-sender');
});
test('the invoice task (a second way a task is born) is announced the same way when the senders are handed in', async () => {
  const env = { RATE: kv({ ...users(), ['user:richardtomskiy@gmail.com']: JSON.stringify({ email: 'richardtomskiy@gmail.com', name: 'בעלים', role: 'owner', pages: 'all', active: true }) }) }, d = mkD(DAY);
  const T = '11111111-2222-3333-4444-555555555555';
  const r = await openInvoiceTask(env, { token: T, name: 'לקוח בדיקה', total: 100, method: 'bit', by: B }, DAY, d);
  assert.deepEqual(d.log.push, [{ email: 'richardtomskiy@gmail.com', id: r.id }]);
  await openInvoiceTask({ RATE: kv(users()) }, { token: T, name: 'לקוח בדיקה', total: 100, method: 'bit', by: B }, DAY);
  assert.equal(d.log.push.length, 1, 'without them nothing is sent');
});

/* ── the push itself (staff-push.js) ────────────────────────────────────── */
test('pushTask: an empty push per device + a 10-minute mark the service worker reads once; nothing about the task travels in the push', async () => {
  const EP = 'https://fcm.googleapis.com/fcm/send/abc123', EP2 = 'https://web.push.apple.com/QWxx';
  const jwk = await crypto.subtle.exportKey('jwk', (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])).privateKey);
  const env = { VAPID_PUBLIC: 'BPub', VAPID_PRIVATE_JWK: JSON.stringify(jwk), RATE: kv({ ['staffpush:' + B]: JSON.stringify({ subs: [{ endpoint: EP }, { endpoint: EP2 }] }) }) };
  const hits = []; const fetcher = async (u, init) => { hits.push({ u, body: init.body, len: init.headers['Content-Length'] }); return { status: 201 }; };
  const r = await pushTask(env, B, 'tiabc12345', { now: NIGHT, fetcher });   /* night: the hours are the caller's (urgent goes at night) */
  assert.deepEqual([r.ok, r.sent, r.devices], [true, 2, 2]);
  assert.deepEqual(hits.map(h => [h.u, h.body, h.len]), [[EP, undefined, '0'], [EP2, undefined, '0']], 'no payload');
  assert.equal(env.RATE.m.get('staffpushk:' + await endpointHash(EP)), JSON.stringify([{ kind: 'task', id: 'tiabc12345' }]));
  const d = { okJson: o => new Response(JSON.stringify(o)), deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }) };
  const ask = async ep => (await handleStaffPushKind(new Request('https://x/api/staff-push-kind', { method: 'POST', body: JSON.stringify({ endpoint: ep }) }), env, '', d)).json();
  assert.deepEqual(await ask(EP), { ok: true, kind: 'task', id: 'tiabc12345' }, 'only the kind and the id');
  assert.deepEqual(await ask(EP), { ok: true, kind: '' }, 'read once');
  assert.deepEqual(await ask('https://evil.example/x'), { ok: true, kind: '' });
  assert.deepEqual(await ask(EP2), { ok: true, kind: 'task', id: 'tiabc12345' }, 'each device has its own mark');
  /* the morning drain sends several in a row to one device: each alert gets its own task, in order, and then nothing is guessed */
  await pushTask(env, B, 'tifirst00001', { fetcher }); await pushTask(env, B, 'tisecond0001', { fetcher });
  assert.deepEqual([(await ask(EP)).id, (await ask(EP)).id, (await ask(EP)).kind], ['tifirst00001', 'tisecond0001', '']);
  hits.length = 2; await env.RATE.delete('staffpushk:' + await endpointHash(EP2));
  /* off switch, no device, a bad id */
  await env.RATE.put('cfg:staff_push', '0'); assert.equal((await pushTask(env, B, 'tiabc12345', { fetcher })).why, 'off'); await env.RATE.delete('cfg:staff_push');
  assert.equal((await pushTask(env, C, 'tiabc12345', { fetcher })).why, 'no-device');
  assert.equal((await pushTask(env, B, '../x', { fetcher })).why, 'bad-input');
  assert.equal((await pushTask({ RATE: env.RATE }, B, 'tiabc12345', { fetcher })).why, 'not-ready');
  assert.equal(hits.length, 2);
});

/* ── the phone on the user record ───────────────────────────────────────── */
test('user record: an optional phone, kept as 972…, kept through later edits, removed by an empty value', () => {
  const owner = { email: A, role: 'owner', pages: 'all', layers: 'all', active: true }, staff = { email: B, role: 'staff', pages: 'all', layers: 'all', active: true };
  assert.equal(userPhone('050-000-7002'), '972500007002'); assert.equal(userPhone('+972 50 000 7002'), '972500007002'); assert.equal(userPhone('12345'), '');
  const set = planUserChange(owner, { email: B, phone: '050-000-7002' }, staff, [owner, staff]).user;
  assert.equal(set.phone, '972500007002'); assert.equal(set.role, 'staff'); assert.equal(set.pages, 'all');
  assert.equal(planUserChange(owner, { email: B, name: 'יואב' }, set, [owner, set]).user.phone, '972500007002', 'an edit of something else keeps it');
  assert.equal('phone' in planUserChange(owner, { email: B, phone: '' }, set, [owner, set]).user, false);
  assert.equal('phone' in planUserChange(owner, { email: B, name: 'x' }, staff, [owner, staff]).user, false, 'no phone → no field');
  assert.equal(planUserChange(staff, { email: B, phone: '0500007002' }, staff, [owner, staff]).error, 'owner-only');
  assert.deepEqual(planUserChange(owner, { email: B, phone: '05-typo' }, set, [owner, set]), { ok: false, error: 'bad-phone' }, 'a mistyped number does not wipe the stored one');
  assert.equal(publicUser(set).phone, '972500007002'); assert.equal('phone' in publicUser(staff), false);
});

/* ── the service worker (next/staff-sw.js), run here with a fake `self` ─── */
test('service worker: an empty push asks what it is about with its own address; task → "משימה חדשה" + the task link; no answer → a neutral line', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../next/staff-sw.js', import.meta.url), 'utf8');
  const run = async (answer, host = 'ishur.io') => {
    const on = {}, shown = [], asked = [];
    const self = { location: { hostname: host }, addEventListener: (n, f) => { on[n] = f; }, skipWaiting() {}, clients: { claim() {} },
      registration: { pushManager: { getSubscription: async () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/dev1' }) }, showNotification: async (t, o) => { shown.push({ t, o }); } } };
    const fetchStub = async (u, init) => { asked.push({ u, init }); if (answer === 'fail') throw new Error('offline'); return { json: async () => answer }; };
    new Function('self', 'fetch', 'setTimeout', src)(self, fetchStub, (f, ms) => setTimeout(f, Math.min(ms, 20)));
    let p; on.push({ waitUntil: x => { p = x; } }); await p;
    return { shown, asked };
  };
  const t = await run({ ok: true, kind: 'task', id: 'tiabc12345' });
  assert.equal(t.asked[0].u, 'https://go.ishur.io/api/staff-push-kind'); assert.deepEqual(JSON.parse(t.asked[0].init.body), { endpoint: 'https://fcm.googleapis.com/fcm/send/dev1' });
  assert.equal(t.shown.length, 1); assert.equal(t.shown[0].t, 'ishur · משימה חדשה'); assert.equal(t.shown[0].o.data.url, '/next/admin.html#team=tiabc12345');
  const inbox = await run({ ok: true, kind: 'inbox' });
  assert.equal(inbox.shown[0].t, 'ishur · תשובה חדשה'); assert.equal(inbox.shown[0].o.data.url, '/next/inbox.html?own=mine', 'a customer answer: as before');
  const bad = await run({ ok: true, kind: 'task', id: '"><x' });
  assert.equal(bad.shown[0].t, 'ishur · עדכון חדש', 'an id that is not a task id never reaches a link');
  assert.equal((await run({ ok: true, kind: '' })).shown[0].t, 'ishur · עדכון חדש', 'nothing known about the push → the neutral line, never a guess');
  const off = await run('fail');
  assert.equal(off.shown.length, 1, 'an alert is always shown'); assert.equal(off.shown[0].t, 'ishur · עדכון חדש');
  assert.equal((await run({ ok: true, kind: '' }, 'staging.ishur.io')).asked[0].u, 'https://go-staging.ishur.io/api/staff-push-kind', 'staging asks the staging Worker');
});

test('the customer-answer alert leaves an "inbox" note, and the question passes the real Worker (gate + CORS) from the site and from staging', async () => {
  const { default: worker } = await import('../index.js');
  const { notifyOwner } = await import('../staff-push.js');
  const EP = 'https://fcm.googleapis.com/fcm/send/dev9';
  const jwk = await crypto.subtle.exportKey('jwk', (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])).privateKey);
  const env = { ADMIN_KEY: 'k', VAPID_PUBLIC: 'BPub', VAPID_PRIVATE_JWK: JSON.stringify(jwk), RATE: kv({ ['staffpush:' + B]: JSON.stringify({ subs: [{ endpoint: EP }] }),
    'convown:972500007009': JSON.stringify({ owner: '972500007002' }), 'caller:972500007002': JSON.stringify({ email: B, active: true }) }) };
  const fetcher = async () => ({ status: 201 });
  assert.equal((await notifyOwner(env, '972500007009', { now: new Date(DAY), fetcher })).ok, true);
  await pushTask(env, B, 'tiabc12345', { now: DAY, fetcher });
  const ask = async origin => { const r = await worker.fetch(new Request('https://go.ishur.io/api/staff-push-kind', { method: 'POST', headers: { Origin: origin, 'User-Agent': 'Mozilla/5.0 Chrome/130' }, body: JSON.stringify({ endpoint: EP }) }), env, { waitUntil() {} }); return { status: r.status, acao: r.headers.get('Access-Control-Allow-Origin'), body: await r.json() }; };
  assert.deepEqual(await ask('https://ishur.io'), { status: 200, acao: 'https://ishur.io', body: { ok: true, kind: 'inbox' } });
  assert.deepEqual(await ask('https://staging.ishur.io'), { status: 200, acao: 'https://staging.ishur.io', body: { ok: true, kind: 'task', id: 'tiabc12345' } });
  assert.deepEqual((await ask('https://ishur.io')).body, { ok: true, kind: '' });
});
