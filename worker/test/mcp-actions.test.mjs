/* 16/12/2026 Richard: the MCP action tools (mcp-actions.js), phase B. Their own switch and scope; two steps (a preview that
   changes nothing, then a one-use confirm id); the back office's own handlers and rules; a journal line per execution.
   Test data: invented names, .test addresses, test phones (05000052xx). */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actions, ACTIONS, actionList, actOn, noLift, eventOfSnapshot, onGuestList, ACT_SCOPE, CONFIRM_TTL, ACT_LIMIT } from '../mcp-actions.js';
import { leadSendOpen } from '../crm.js';
import { mcpOauthRoute } from '../mcp-oauth.js';
import { MCP_SCOPE, TOOLS } from '../mcp.js';
import worker, { shabbatHold } from '../index.js';

const OWNER = 'owner@example.test', STAFF = 'staff@example.test', KEY = 'test-admin-key-0123456789';
const TOKEN = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb', T8 = 'aaaaaaaa', CLIENT = '972500005201', LEAD = '972500005202', GUESTLINE = '972500005203', ONLIST = '972500005211';
/* Wednesday 16/12/2026: noon, 22:00 (quiet), 08:30 (quiet); Saturday 19/12 noon (Shabbat) — Israel is UTC+2 in December */
const NOON = Date.parse('2026-12-16T10:00:00Z'), NIGHT = Date.parse('2026-12-16T20:00:00Z'), EARLY = Date.parse('2026-12-17T06:30:00Z'), SHABBAT = Date.parse('2026-12-19T10:00:00Z');
const at = ms => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: ms }); };
test.afterEach(() => mock.timers.reset());

function memKv(init = {}) {
  const m = new Map(Object.entries(init)), meta = new Map(), puts = [];
  return { m, puts, get: async k => (m.has(k) ? m.get(k) : null), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }),
    put: async (k, v, o = {}) => { m.set(k, String(v)); if (o.metadata) meta.set(k, o.metadata); puts.push({ k, ttl: o.expirationTtl }); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) };
}
const users = () => ({ ['user:' + OWNER]: JSON.stringify({ email: OWNER, name: 'בעלים לבדיקה', role: 'owner', pages: 'all', layers: 'all', active: true }), ['user:' + STAFF]: JSON.stringify({ email: STAFF, name: 'עובדת לבדיקה', role: 'staff', pages: 'all', layers: 'all', active: true }) });
const envAct = (extra = {}, kv = {}) => ({ MCP_ON: '1', MCP_ACT_ON: '1', ADMIN_KEY: KEY, RATE: memKv({ ...users(), ...kv }), ...extra });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const GUESTS = [{ id: 'g1', name: 'אורח בדיקה אחת', phone: '972500005211', rsvp: 'מגיע', people: '2' }, { id: 'g2', name: 'אורחת בדיקה שתיים', phone: '0500005212', rsvp: '', people: '' }, { id: 'g3', name: 'אורחת בדיקה שתיים', phone: '0500005213', rsvp: 'לא מגיע', people: '' }];
const LEADS = [{ id: 'm7001', name: 'ליד בדיקה אחת', phone: '0500005202', status: 'חדש', next: '' }, { id: 'm7002', name: 'ליד בדיקה כפול', phone: '0500005204', status: 'בטיפול', next: '2026-12-20' }, { id: 'm7003', name: 'ליד בדיקה כפול', phone: '0500005204', status: 'חדש', next: '' }];
const TEMPLATES = [{ name: 'ishur_test_followup', lang: 'he', body: 'שלום {{1}}, רצינו לבדוק מה שלומך לקראת {{2}}.', params: ['שם', 'אירוע'], supported: true }, { name: 'ishur_test_old', lang: 'he', body: 'x', params: [], supported: false }];
/* the stub back office: what its routes would answer; every call is recorded */
function mkDeps(over = {}, st = {}) {
  const calls = [], audits = [];
  const state = { line: { channel: 'client', kind: 'client', phone_id: '1', label: 'נועה · 4499' }, windowOpen: true, send: { ok: true, id: 'wamid.TESTtest1234567890', status: 'sent', who: 'בעלים לבדיקה', channel: 'client' }, ...st };
  const quietNow = () => { const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(new Date())); return h >= 21 || h < 9; };
  const routes = {
    '/api/inbox/state': b => ({ ok: true, phone: b.phone, line: state.line, window: { open: state.windowOpen }, quiet: { quiet: quietNow(), rule: 'client', from: '21:00', until: '09:00' } }),
    '/api/inbox/templates': () => ({ ok: true, channel: 'client', templates: TEMPLATES }),
    '/api/board-event': b => (b.tok8 === T8 ? { ok: true, token: TOKEN, name: 'חתונת בדיקה א', client: 'לקוחה לבדיקה', client_phone: '0500005201', cancelled: !!state.cancelled } : { ok: false, error: 'event-not-found' }),
    '/api/inbox/send': b => (quietNow() && b.confirm_quiet !== true ? { ok: false, error: 'needs-confirm' } : state.send),
    '/api/answers-log': () => ({ ok: true, guest_id: 'g2', rsvp: 'מגיע', party: 3 }),
    '/api/event-settings': b => ({ ok: true, settings: { gift_on_yes: true, gift_on_no: true, gift_on_thanks: false, call_window: null, ...(b.settings || {}) } }),
    '/api/team': b => ({ ok: true, item: { id: 'ti_test_1', title: b.title }, notified: true }),
    '/api/crm/leads/board': () => ({ ok: true, items: LEADS, statuses: ['חדש', 'בטיפול', 'סגר', 'לא רלוונטי'] }),
    '/api/crm/leads/m7001/call-log': b => (state.leadAnswer || { ok: true, lead: { id: 'm7001', status: b.status || 'חדש' } }),
  };
  return { calls, audits, state, audit: async (env, r) => { audits.push(r); }, overBudget: async () => false, shabbatHold: () => shabbatHold(), leadHoursOpen: () => leadSendOpen(Date.now()), guestPhone: async (env, phone) => phone === ONLIST,
    listEvents: async () => [{ t8: T8, name: 'חתונת בדיקה א', date: '2026-12-20' }],
    eventGuests: async (env, t8) => (t8 === T8 ? { token: TOKEN, name: 'חתונת בדיקה א', guests: GUESTS } : null),
    fetchMain: async rq => { const p = new URL(rq.url).pathname, body = await rq.json(); calls.push({ p, body, user: rq.headers.get('x-ishur-user') }); const f = routes[p]; const j = f ? f(body) : { ok: false, error: 'no-route' }; return new Response(JSON.stringify(j), { status: f && j.ok !== false || j.error === 'needs-confirm' ? 200 : j.error === 'conflict' ? 409 : 404 }); },
    ...over };
}
const mkC = (env = envAct(), deps = mkDeps(), over = {}) => ({ env, ctx, deps, email: OWNER, scope: [MCP_SCOPE, ACT_SCOPE], grant: 'a'.repeat(32), ...over });
const run = async (c, name, args) => { const r = await actions.call(c, name, args); const text = r.content[0].text; return { isError: r.isError, text, j: text.startsWith('{') ? JSON.parse(text) : null }; };
const WRITE_PATHS = ['/api/inbox/send', '/api/answers-log', '/api/team', '/api/crm/leads/m7001/call-log'];
const writes = c => c.deps.calls.filter(x => WRITE_PATHS.includes(x.p) && (x.p !== '/api/team' || x.body.action) || (x.p === '/api/event-settings' && x.body.settings));
const xKeys = env => [...env.RATE.m.keys()].filter(k => k.startsWith('mcpo:x:'));
/* one valid first step per tool */
const ARGS = { send_message: { phone: '0500005202', text: 'שלום, זו הודעת בדיקה.' }, guest_answer_set: { event_id: T8, guest: 'אורח בדיקה אחת', answer: 'not_coming', reason: 'ביקש בטלפון' },
  event_settings_change: { event_id: T8, gift_on_no: false }, lead_update: { phone: '0500005202', note: 'ביקשה שנחזור ביום ראשון', status: 'בטיפול' }, team_task_create: { type: 'request', title: 'משימת בדיקה', text: 'פרטים לבדיקה' } };

test('the list: seven action tools, each two-step, none deletes, pays or sends to many; shown only with the scope and the switch', async () => {
  at(NOON);
  assert.deepEqual(ACTIONS.map(t => t.name), ['send_message', 'guest_answer_set', 'event_settings_change', 'lead_update', 'team_task_create', 'invite_wording_submit', 'reminder_signoff_submit']);
  for (const t of actionList()) {
    assert.deepEqual(Object.keys(t).sort(), ['annotations', 'description', 'inputSchema', 'name', 'title']);
    assert.equal(t.annotations.readOnlyHint, false); assert.equal(t.inputSchema.additionalProperties, false); assert.ok('confirm_id' in t.inputSchema.properties);
    assert.match(t.description, /TWO STEPS/); assert.match(t.description, /"שלח"/); assert.match(t.description, /Never confirm on your own/);
    assert.doesNotMatch(t.name, /delete|remove|refund|invoice|pay|charge|blast|bulk|user|role|grant/);
    assert.equal(JSON.stringify(t.inputSchema).includes('token'), false); assert.doesNotMatch(JSON.stringify(t.inputSchema), /confirm_quiet|allow_shabbat|force/);
    assert.equal(TOOLS.some(r => r.name === t.name), false);
  }
  assert.deepEqual((await actions.list(mkC())).map(t => t.name), ACTIONS.map(t => t.name));
  /* scope missing, grant missing, switch off: nothing is listed */
  assert.deepEqual(await actions.list(mkC(envAct(), mkDeps(), { scope: [MCP_SCOPE] })), []);
  assert.deepEqual(await actions.list(mkC(envAct(), mkDeps(), { scope: [ACT_SCOPE] })), [], 'act without read is not a connection of ours');
  assert.deepEqual(await actions.list(mkC(envAct(), mkDeps(), { grant: '' })), []);
  for (const env of [envAct({ MCP_ACT_ON: undefined }), envAct({ MCP_ACT_ON: '0' }), envAct({ MCP_ACT_ON: 'true' }), envAct({}, { 'cfg:mcp_act': 'off' }), envAct({}, { 'cfg:mcp_act': '{"value":"off"}' }), envAct({ MCP_ON: '0' }), envAct({}, { 'cfg:mcp': 'off' })]) { assert.equal(await actOn(env), false); assert.deepEqual(await actions.list(mkC(env)), []); }
  assert.equal(await actOn(envAct()), true);
  assert.equal(await actOn({ MCP_ON: '1', MCP_ACT_ON: '1', RATE: { get: async () => { throw new Error('kv'); } } }), false, 'a switch that cannot be read is closed');
  assert.doesNotMatch(readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8'), /^\s*MCP_ACT_ON\s*=/m, 'the action switch is not turned on in the repo');
});

for (const name of Object.keys(ARGS)) {
  test(name + ': scope missing and switch off refuse; the preview changes nothing; the confirm id runs it once; an expired, reused or foreign id is refused; a journal line', async () => {
    at(NOON);
    /* scope missing */
    let c = mkC(envAct(), mkDeps(), { scope: [MCP_SCOPE] }); let r = await run(c, name, ARGS[name]);
    assert.equal(r.isError, true); assert.match(r.text, /^Error: this connection may only read/); assert.equal(c.deps.calls.length, 0); assert.deepEqual(xKeys(c.env), []);
    /* switch off, both ways, also for step 2 */
    for (const env of [envAct({ MCP_ACT_ON: '0' }), envAct({}, { 'cfg:mcp_act': 'off' })]) { c = mkC(env); for (const a of [ARGS[name], { confirm_id: 'cf_' + 'a'.repeat(48) }]) { r = await run(c, name, a); assert.equal(r.isError, true); assert.match(r.text, /^Error: the action tools are switched off/); } assert.equal(c.deps.calls.length, 0); }

    /* step 1: the preview */
    c = mkC(); const before = new Map(c.env.RATE.m);
    r = await run(c, name, ARGS[name]); assert.equal(r.isError, false, r.text);
    assert.deepEqual([r.j.step, r.j.nothing_was_done, r.j.blocked_now, r.j.expires_in_seconds], ['preview', true, null, 600]); assert.match(r.j.confirm_id, /^cf_[0-9a-f]{48}$/); assert.match(r.j.next, /explicit word/);
    assert.deepEqual(writes(c), [], 'no write route was called'); assert.equal(c.deps.audits.length, 0, 'a preview is not journaled');
    const added = [...c.env.RATE.m.keys()].filter(k => !before.has(k)); assert.equal(added.length, 1); assert.match(added[0], /^mcpo:x:[0-9a-f]{64}$/, 'the one thing kept is the confirm record, under a hash of the id');
    for (const [k, v] of before) assert.equal(c.env.RATE.m.get(k), v);
    assert.equal(c.env.RATE.puts.at(-1).ttl, CONFIRM_TTL); assert.equal(JSON.stringify([...c.env.RATE.m]).includes(r.j.confirm_id), false);
    assert.equal(r.text.includes(TOKEN), false); assert.equal(r.text.includes(KEY), false); assert.doesNotMatch(r.text, /9725000052\d\d|05000052\d\d/, 'no full phone in a preview');
    for (const x of c.deps.calls) assert.equal(x.user, OWNER);
    const id = r.j.confirm_id;

    /* step 2 with anything beside the id, with another tool, another connection, another person: refused, nothing runs */
    assert.match((await run(c, name, { ...ARGS[name], confirm_id: id })).text, /^Error: step 2 takes confirm_id alone/);
    const other = Object.keys(ARGS).find(n => n !== name);
    assert.match((await run(c, other, { confirm_id: id })).text, /^Error: this confirm id is not valid here/);
    assert.match((await run({ ...c, grant: 'b'.repeat(32) }, name, { confirm_id: id })).text, /^Error: this confirm id is not valid here/);
    assert.match((await run({ ...c, email: STAFF }, name, { confirm_id: id })).text, /^Error: this confirm id is not valid here/);
    for (const bad of ['', 'cf_' + '0'.repeat(48), id + 'a', 12345]) assert.equal((await run(c, name, { confirm_id: bad })).isError, true);
    assert.deepEqual(writes(c), []); assert.equal(c.deps.audits.length, 0);

    /* step 2: runs exactly the kept request, once */
    r = await run(c, name, { confirm_id: id }); assert.equal(r.isError, false, r.text); assert.deepEqual([r.j.step, r.j.ok], ['done', true]);
    const w = writes(c); assert.equal(w.length, 1); assert.equal(w[0].user, OWNER); assert.equal(w[0].body.admin_key, KEY);
    for (const k of ['confirm_quiet', 'allow_shabbat', 'force', 'fresh', 'confirm']) assert.equal(JSON.stringify(w[0].body).includes('"' + k + '"'), false, k);
    assert.equal(c.deps.audits.length, 1); const row = c.deps.audits[0];
    assert.deepEqual([row.area, row.action, row.ok], ['MCP', 'פעולה: ' + name, true]); assert.ok(row.detail.startsWith(OWNER + ' · ')); assert.doesNotMatch(row.detail, /9725000052\d\d|05000052\d\d/); assert.equal(row.detail.includes(TOKEN), false); assert.equal(row.detail.includes(id), false);
    assert.deepEqual(xKeys(c.env), [], 'the id is gone');
    r = await run(c, name, { confirm_id: id }); assert.equal(r.isError, true); assert.match(r.text, /^Error: this confirm id is not valid here, has expired or was already used/);
    assert.equal(writes(c).length, 1, 'a second confirm runs nothing'); assert.equal(c.deps.audits.length, 1);

    /* expired: 10 minutes and a second later */
    c = mkC(); const p2 = (await run(c, name, ARGS[name])).j; at(NOON + CONFIRM_TTL * 1000 + 1000);
    r = await run(c, name, { confirm_id: p2.confirm_id }); assert.equal(r.isError, true); assert.match(r.text, /expired/); assert.deepEqual(writes(c), []); assert.deepEqual(xKeys(c.env), []);
    at(NOON);
    /* the handler refuses or throws: said so, journaled as failed, and the id is spent all the same */
    c = mkC(envAct(), mkDeps()); const p3 = (await run(c, name, ARGS[name])).j; const orig = c.deps.fetchMain;
    c.deps.fetchMain = async rq => { const p = new URL(rq.url).pathname; if (p.startsWith('/api/inbox/state') || p === '/api/crm/leads/board') return orig(rq); throw new Error('boom ' + KEY); };
    r = await run(c, name, { confirm_id: p3.confirm_id }); assert.equal(r.isError, true); assert.deepEqual([r.j.step, r.j.ok], ['done', false]); assert.equal(r.text.includes(KEY), false);
    assert.deepEqual([c.deps.audits.length, c.deps.audits[0].ok, c.deps.audits[0].review], [1, false, true]); assert.equal(c.deps.audits[0].detail.includes(KEY), false);
  });
}

test('the hourly limit: the 31st executed action on one connection is refused and journaled; a counter that fails stops actions', async () => {
  at(NOON);
  const seen = []; let n = 0;
  const c = mkC(envAct(), mkDeps({ overBudget: async (env, key, limit, win) => { seen.push([key, limit, win]); return ++n > limit; } }));
  for (let i = 0; i < ACT_LIMIT; i++) { const p = (await run(c, 'team_task_create', ARGS.team_task_create)).j; assert.equal((await run(c, 'team_task_create', { confirm_id: p.confirm_id })).j.ok, true); }
  const p = (await run(c, 'team_task_create', ARGS.team_task_create)).j, r = await run(c, 'team_task_create', { confirm_id: p.confirm_id });
  assert.equal(r.isError, true); assert.match(r.j.result, /more than 30 actions in an hour/); assert.equal(writes(c).length, 30);
  assert.deepEqual(seen[0], ['rl:mcpact:' + 'a'.repeat(32), 30, 3600]); assert.equal(seen.length, 31, 'previews are not counted');
  assert.deepEqual([c.deps.audits.length, c.deps.audits.at(-1).ok], [31, false]);
  const c2 = mkC(envAct(), mkDeps({ overBudget: async () => { throw new Error('kv'); } })), p2 = (await run(c2, 'team_task_create', ARGS.team_task_create)).j;
  assert.equal((await run(c2, 'team_task_create', { confirm_id: p2.confirm_id })).j.ok, false); assert.deepEqual(writes(c2), []);
});

test('send_message: the preview names the person, the last 4 digits and the exact text; quiet hours, Shabbat, the window, the template list and the guests line block it', async () => {
  at(NOON);
  let c = mkC(), r = await run(c, 'send_message', { event_id: T8, text: 'שלום, הטבלה מוכנה. אפשר להתקשר ל-0500005299.' });
  assert.deepEqual(r.j.to, { name: 'לקוחה לבדיקה', phone_last4: '***5201', who: 'the client of the event "חתונת בדיקה א"' });
  assert.deepEqual([r.j.action, r.j.kind, r.j.from_line, r.j.blocked_now], ['send a WhatsApp message', 'text', 'נועה · 4499', null]);
  assert.equal(r.j.exact_text, 'שלום, הטבלה מוכנה. אפשר להתקשר ל-0500005299.', 'the text is shown word for word, as the owner dictated it');
  assert.deepEqual(c.deps.calls.map(x => x.p), ['/api/board-event', '/api/inbox/state']);
  r = await run(c, 'send_message', { confirm_id: r.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result], [true, 'sent']);
  assert.deepEqual(writes(c).map(x => [x.p, x.body]), [['/api/inbox/send', { phone: CLIENT, kind: 'text', text: 'שלום, הטבלה מוכנה. אפשר להתקשר ל-0500005299.', admin_key: KEY }]]);
  assert.match(c.deps.audits[0].detail, /^owner@example\.test · הודעה \(טקסט\) אל לקוחה לבדיקה \*\*\*5201 · sent$/);
  /* a template: found on the line's approved list, its text filled */
  c = mkC(envAct(), mkDeps({}, { windowOpen: false }));
  r = await run(c, 'send_message', { phone: '050-000-5202', template: 'ishur_test_followup', template_params: ['דנה', 'החתונה'] });
  assert.deepEqual([r.j.blocked_now, r.j.kind, r.j.template, r.j.exact_text, r.j.to.phone_last4], [null, 'template', 'ishur_test_followup', 'שלום דנה, רצינו לבדוק מה שלומך לקראת החתונה.', '***5202']);
  await run(c, 'send_message', { confirm_id: r.j.confirm_id });
  assert.deepEqual(writes(c)[0].body, { phone: LEAD, kind: 'template', template: { name: 'ishur_test_followup', lang: 'he', params: ['דנה', 'החתונה'] }, admin_key: KEY });

  const blockedCase = async (c, args, re) => { const x = await run(c, 'send_message', args); assert.equal(x.isError, false); assert.match(x.j.blocked_now, re); assert.equal('confirm_id' in x.j, false, 'nothing blocked gets an id'); assert.match(x.j.next, /nothing to confirm/); assert.deepEqual(xKeys(c.env), []); assert.deepEqual(writes(c), []); };
  for (const [name, a] of [['unknown template', { phone: '0500005202', template: 'ishur_nope' }], ['an unsupported one', { phone: '0500005202', template: 'ishur_test_old' }], ['wrong number of values', { phone: '0500005202', template: 'ishur_test_followup', template_params: ['x'] }]]) await blockedCase(mkC(), a, /^template-guard/);
  await blockedCase(mkC(envAct(), mkDeps({}, { windowOpen: false })), ARGS.send_message, /^window-closed/);
  await blockedCase(mkC(envAct(), mkDeps({}, { line: { channel: 'guests', kind: 'guests', phone_id: '9', label: 'מספר האורחים (שיר)' } })), ARGS.send_message, /^number-separation/);
  await blockedCase(mkC(envAct(), mkDeps({}, { line: { error: 'wa-not-configured', channel: 'client' } })), ARGS.send_message, /^line-not-ready/);
  for (const t of [NIGHT, EARLY]) { at(t); await blockedCase(mkC(), ARGS.send_message, /^quiet-hours: no message to a client or a lead from 21:00 to 09:00/); await blockedCase(mkC(), { phone: '0500005202', template: 'ishur_test_followup', template_params: ['a', 'b'] }, /^quiet-hours/); }
  at(SHABBAT); assert.equal(shabbatHold(), true);
  await blockedCase(mkC(), { phone: '0500005202', template: 'ishur_test_followup', template_params: ['a', 'b'] }, /^shabbat-hold/);
  await blockedCase(mkC(), ARGS.send_message, /^shabbat-hold: nothing is sent from this connector/);
  await blockedCase(mkC(), { event_id: T8, text: 'x' }, /^shabbat-hold/);
  at(Date.parse('2026-12-18T12:30:00Z')); await blockedCase(mkC(), ARGS.send_message, /^shabbat-hold/);   /* Friday 14:30 */
  at(Date.parse('2026-12-20T03:30:00Z')); await blockedCase(mkC(), { event_id: T8, text: 'x' }, /^shabbat-hold/);   /* Sunday 05:30 */

  /* lead hours: a number that is not the client of an event, only 10:00-20:00; the client of an event from 09:00 to 21:00 */
  for (const t of ['2026-12-16T07:30:00Z', '2026-12-16T18:30:00Z']) {   /* Wednesday 09:30 and 20:30 */
    at(Date.parse(t)); await blockedCase(mkC(), ARGS.send_message, /^lead-hours/);
    assert.equal((await run(mkC(), 'send_message', { event_id: T8, text: 'x' })).j.blocked_now, null);
  }
  /* a number that is on a guest list never gets a message from Noa's line, even when the line resolver would say "client" */
  at(NOON); await blockedCase(mkC(), { phone: '0500005211', text: 'x' }, /^number-separation: this number is on a guest list/);
  await blockedCase(mkC(), { phone: '0500005211', template: 'ishur_test_followup', template_params: ['a', 'b'] }, /^number-separation: this number is on a guest list/);
  /* a rule that cannot be asked blocks: a missing or a failing check is never a pass */
  await blockedCase(mkC(envAct(), mkDeps({ shabbatHold: undefined })), ARGS.send_message, /^shabbat-hold/);
  await blockedCase(mkC(envAct(), mkDeps({ shabbatHold: () => { throw new Error('x'); } })), { event_id: T8, text: 'x' }, /^shabbat-hold/);
  await blockedCase(mkC(envAct(), mkDeps({ leadHoursOpen: undefined })), ARGS.send_message, /^lead-hours/);
  await blockedCase(mkC(envAct(), mkDeps({ guestPhone: undefined })), ARGS.send_message, /^number-separation: the guest lists could not be read/);
  await blockedCase(mkC(envAct(), mkDeps({ guestPhone: async () => { throw new Error('no-snapshot'); } })), ARGS.send_message, /^number-separation: the guest lists could not be read/);
  assert.equal((await run(mkC(envAct(), mkDeps({ guestPhone: undefined, leadHoursOpen: undefined })), 'send_message', { event_id: T8, text: 'x' })).j.blocked_now, null, 'the client of an event needs neither');
  /* a template to a person who did not write in the last 24 hours: allowed (as in the back office), and said in the preview */
  assert.match((await run(mkC(envAct(), mkDeps({}, { windowOpen: false })), 'send_message', { phone: '0500005202', template: 'ishur_test_followup', template_params: ['a', 'b'] })).j.warnings[0], /opens a new conversation/);

  /* previewed at 20:55, confirmed at 21:01: the rule is asked again and the message does not leave */
  at(Date.parse('2026-12-16T18:55:00Z')); c = mkC(); let p = (await run(c, 'send_message', { event_id: T8, text: 'שלום, זו הודעת בדיקה.' })).j; assert.equal(p.blocked_now, null);   /* the client of an event: until 21:00 */
  /* a lead previewed at 19:55 and confirmed at 20:01: lead hours are asked again too */
  { at(Date.parse('2026-12-16T17:55:00Z')); const cl = mkC(), pl = (await run(cl, 'send_message', ARGS.send_message)).j; assert.equal(pl.blocked_now, null); at(Date.parse('2026-12-16T18:01:00Z')); const rl = await run(cl, 'send_message', { confirm_id: pl.confirm_id }); assert.match(rl.j.result, /^blocked: lead-hours/); assert.deepEqual(writes(cl), []); at(Date.parse('2026-12-16T18:55:00Z')); }
  at(Date.parse('2026-12-16T19:01:00Z')); r = await run(c, 'send_message', { confirm_id: p.confirm_id });
  assert.equal(r.isError, true); assert.match(r.j.result, /^blocked: quiet-hours/); assert.deepEqual(writes(c), []);
  assert.deepEqual([c.deps.audits[0].ok, c.deps.audits[0].action], [false, 'פעולה: send_message']);
  assert.equal((await run(c, 'send_message', { confirm_id: p.confirm_id })).isError, true, 'and the id is spent');
  /* the 24 hours ran out between the preview and the confirm */
  at(NOON); c = mkC(); p = (await run(c, 'send_message', ARGS.send_message)).j; c.deps.state.windowOpen = false;
  r = await run(c, 'send_message', { confirm_id: p.confirm_id }); assert.match(r.j.result, /^blocked: window-closed/); assert.deepEqual(writes(c), []);
  /* even if this file's own check were wrong, the handler's answer is reported as a block, and no lift is ever sent */
  at(NIGHT); c = mkC(); const rec = { tool: 'send_message', grant: c.grant, email: OWNER, meta: { byPhone: true }, exec: { path: '/api/inbox/send', body: { phone: LEAD, kind: 'text', text: 'x' } }, what: 'בדיקה', exp: Date.now() + 60000 };
  const realRecheck = ACTIONS[0].recheck; ACTIONS[0].recheck = async () => '';
  try { const idx = 'cf_' + 'c'.repeat(48), h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(idx)))].map(b => b.toString(16).padStart(2, '0')).join(''); await c.env.RATE.put('mcpo:x:' + h, JSON.stringify(rec));
    r = await run(c, 'send_message', { confirm_id: idx }); assert.deepEqual([r.j.ok, r.j.result], [false, 'blocked by quiet hours']); assert.equal('confirm_quiet' in writes(c)[0].body, false); } finally { ACTIONS[0].recheck = realRecheck; }
  /* bad arguments */
  at(NOON);
  for (const a of [{}, { phone: '0500005202' }, { text: 'x' }, { phone: '0500005202', event_id: T8, text: 'x' }, { phone: '0500005202', text: 'x', template: 'y' }, { phone: '123', text: 'x' }, { phone: '+15551234567', text: 'x' }, { phone: 972500005202, text: 'x' }, { phone: '0500005202', text: '' }, { phone: '0500005202', text: 'x'.repeat(1001) },
    { phone: '0500005202', text: 'x', template_params: ['a'] }, { phone: '0500005202', template: 'Bad Name' }, { event_id: 'zz', text: 'x' }, { event_id: 'dddddddd', text: 'x' }, { phone: '0500005202', text: 'x', confirm_quiet: true }, { phone: '0500005202', text: 'x', channel: 'guests' }, { phone: '0500005202', text: 'x', force: true }]) {
    const c3 = mkC(), x = await run(c3, 'send_message', a); assert.equal(x.isError, true, JSON.stringify(a)); assert.deepEqual(writes(c3), []); assert.deepEqual(xKeys(c3.env), []);
  }
  assert.equal((await run(mkC(envAct(), mkDeps({}, { cancelled: true })), 'send_message', { event_id: T8, text: 'x' })).j.warnings[0], 'this event is cancelled');
  assert.throws(() => noLift({ a: { confirm_quiet: true } })); assert.throws(() => noLift({ allow_shabbat: false })); assert.throws(() => noLift({ force: 1 })); assert.deepEqual(noLift({ phone: 'x' }), { phone: 'x' });
});

test('guest_answer_set, event_settings_change, team_task_create: the exact request, the from → to, and the arguments that are refused', async () => {
  at(NOON);
  let c = mkC(), r = await run(c, 'guest_answer_set', { event_id: T8, phone_last4: '5212', answer: 'coming', people: 3 });
  assert.deepEqual([r.j.guest, r.j.change, r.j.event], [{ name: 'אורחת בדיקה שתיים', phone_last4: '***5212' }, { from: 'no_answer', to: 'coming', people: 3 }, { event_id: T8, name: 'חתונת בדיקה א' }]);
  await run(c, 'guest_answer_set', { confirm_id: r.j.confirm_id });
  assert.deepEqual(writes(c).map(x => [x.p, x.body]), [['/api/answers-log', { token: TOKEN, guest_id: 'g2', action: 'set', rsvp: 'מגיע', party: 3, who: 'Claude (MCP)', admin_key: KEY }]]);
  assert.match(c.deps.audits[0].detail, /אורחת בדיקה שתיים \*\*\*5212 · אירוע aaaaaaaa: no_answer → coming 3 · saved$/);
  r = await run(mkC(), 'guest_answer_set', { event_id: T8, guest: 'אורחת בדיקה שתיים', answer: 'maybe' }); assert.equal(r.isError, true); assert.match(r.text, /2 guests match: אורחת בדיקה שתיים \*\*\*5212, אורחת בדיקה שתיים \*\*\*5213/);
  for (const a of [{ event_id: T8, guest: 'לא קיים', answer: 'coming' }, { event_id: T8, guest: 'אורח בדיקה אחת', answer: 'מגיע' }, { event_id: T8, guest: 'אורח בדיקה אחת', answer: 'coming', people: 31 }, { event_id: T8, guest: 'אורח בדיקה אחת', answer: 'maybe', people: 2 }, { event_id: T8, answer: 'coming' },
    { event_id: T8, guest: 'אורח בדיקה אחת', phone_last4: '5211', answer: 'coming' }, { event_id: 'dddddddd', guest: 'x', answer: 'coming' }, { event_id: TOKEN, guest: 'x', answer: 'coming' }, { event_id: T8, guest: 'אורח בדיקה אחת', answer: 'coming', guest_id: 'g3' }]) { const c2 = mkC(), x = await run(c2, 'guest_answer_set', a); assert.equal(x.isError, true, JSON.stringify(a)); assert.deepEqual(xKeys(c2.env), []); }

  c = mkC(); r = await run(c, 'event_settings_change', { event_id: T8, gift_on_thanks: true, call_window_start: '17:00', call_window_end: '19:30' });
  assert.deepEqual(r.j.changes, [{ setting: 'gift_on_thanks', from: false, to: true }, { setting: 'call_window', from: 'the default window', to: '17:00-19:30' }]);
  assert.deepEqual(c.deps.calls.map(x => [x.p, Object.keys(x.body).sort()]), [['/api/event-settings', ['admin_key', 'token']]], 'the look at the present settings carries no settings');
  await run(c, 'event_settings_change', { confirm_id: r.j.confirm_id });
  assert.deepEqual(writes(c)[0].body, { token: TOKEN, settings: { gift_on_thanks: true, call_window: { start: '17:00', end: '19:30' } }, admin_key: KEY });
  for (const a of [{ event_id: T8 }, { event_id: T8, gift_on_no: 'no' }, { event_id: T8, call_window_start: '17:00' }, { event_id: T8, call_window_start: '25:00', call_window_end: '26:00' }, { event_id: T8, guest_name: false }, { event_id: T8, ask_seats: false }, { event_id: T8, questions: {} }, { event_id: T8, parents: { bride: 'x' } }, { gift_on_no: false }]) assert.equal((await run(mkC(), 'event_settings_change', a)).isError, true, JSON.stringify(a));

  c = mkC(); r = await run(c, 'team_task_create', { type: 'issue', title: 'תקלה לבדיקה', text: 'מה קרה ומתי', assignee: 'Staff@Example.test', event_id: T8 });
  assert.deepEqual([r.j.type, r.j.title, r.j.assignee, r.j.event, r.j.exact_text], ['issue', 'תקלה לבדיקה', STAFF, { event_id: T8, name: 'חתונת בדיקה א' }, 'מה קרה ומתי']);
  r = await run(c, 'team_task_create', { confirm_id: r.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result, r.j.item_id], [true, 'opened', 'ti_test_1']);
  assert.deepEqual(writes(c)[0].body, { action: 'create', type: 'issue', title: 'תקלה לבדיקה', text: 'מה קרה ומתי', assignee: STAFF, event: { t8: T8, name: 'חתונת בדיקה א', date: '2026-12-20' }, admin_key: KEY });
  assert.equal((await run(mkC(), 'team_task_create', ARGS.team_task_create)).j.assignee, OWNER, 'no assignee = the owner');
  for (const a of [{ title: 'x' }, { type: 'note', title: 'xx' }, { type: 'issue', title: 'x' }, { type: 'issue', title: 'xx', assignee: 'not-an-email' }, { type: 'issue', title: 'xx', event_id: 'dddddddd' }, { type: 'issue', title: 'xx', status: 'done' }, { type: 'issue', title: 'xx', action: 'archive' }]) assert.equal((await run(mkC(), 'team_task_create', a)).isError, true, JSON.stringify(a));
});

test('lead_update: the exact request of the leads screen, never a field that sends or counts a call; who matches; the statuses of the board', async () => {
  at(NOON);
  let c = mkC(), r = await run(c, 'lead_update', ARGS.lead_update);
  assert.deepEqual([r.j.lead, r.j.change, r.j.exact_text], [{ lead_id: 'm7001', name: 'ליד בדיקה אחת', phone_last4: '***5202' }, { status: { from: 'חדש', to: 'בטיפול' }, note_added: true }, 'ביקשה שנחזור ביום ראשון']);
  r = await run(c, 'lead_update', { confirm_id: r.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result], [true, 'saved']);
  assert.deepEqual(writes(c).map(x => [x.p, x.body]), [['/api/crm/leads/m7001/call-log', { note: 'ביקשה שנחזור ביום ראשון', status: 'בטיפול', base: { status: 'חדש', next: '' }, admin_key: KEY }]]);
  for (const k of ['reach', 'call', 'outcome', 'facts']) assert.equal(k in writes(c)[0].body, false, k);
  assert.match(c.deps.audits[0].detail, /ליד ליד בדיקה אחת \*\*\*5202 \(m7001\): סטטוס חדש → בטיפול, הערה · saved$/);
  /* a note alone, by name; a status alone */
  c = mkC(); r = await run(c, 'lead_update', { name: 'ליד בדיקה אחת', note: 'הערה בלבד' }); await run(c, 'lead_update', { confirm_id: r.j.confirm_id });
  assert.deepEqual(writes(c)[0].body, { note: 'הערה בלבד', base: { status: 'חדש', next: '' }, admin_key: KEY });
  /* two leads with one phone: listed with their ids, then named by lead_id */
  r = await run(mkC(), 'lead_update', { phone: '0500005204', status: 'סגר' }); assert.equal(r.isError, true); assert.match(r.text, /2 leads match: m7002 ליד בדיקה כפול \*\*\*5204 \[בטיפול\], m7003 ליד בדיקה כפול \*\*\*5204 \[חדש\]\. Name one by lead_id/);
  /* the board changed since the preview: the handler refuses, said as it is */
  c = mkC(envAct(), mkDeps({}, { leadAnswer: { ok: false, error: 'conflict', fields: ['status'] } })); r = await run(c, 'lead_update', ARGS.lead_update); r = await run(c, 'lead_update', { confirm_id: r.j.confirm_id });
  assert.deepEqual([r.isError, r.j.ok], [true, false]); assert.match(r.j.result, /changed on the board since the preview/); assert.equal(c.deps.audits[0].ok, false);
  for (const a of [{ phone: '0500005202' }, { note: 'x' }, { phone: '0500005202', name: 'x', note: 'x' }, { phone: '0500005299', note: 'x' }, { phone: '0500005202', status: 'סטטוס שלא קיים' }, { lead_id: 'L972500005202', note: 'x' }, { lead_id: 'm7001/../x', note: 'x' }, { phone: '0500005202', note: 'x'.repeat(481) },
    { phone: '0500005202', note: 'x', reach: true }, { phone: '0500005202', note: 'x', owner: 'נועה' }, { phone: '0500005202', note: 'x', price: 100 }, { phone: '0500005202', note: 'x', outcome: 'ענה' }]) { const c2 = mkC(), x = await run(c2, 'lead_update', a); assert.equal(x.isError, true, JSON.stringify(a)); assert.deepEqual(xKeys(c2.env), []); }
  assert.match((await run(mkC(), 'lead_update', { phone: '0500005202', status: 'סטטוס שלא קיים' })).text, /status must be one of: חדש, בטיפול, סגר, לא רלוונטי/);
});

test('the guest sheet columns: an event\'s guests by the 8-character id, and whether a number is on any guest list', () => {
  const row = (o) => { const r = Array(45).fill(''); for (const [i, v] of Object.entries(o)) r[i] = v; return r; };
  const OTHER = 'cccccccc-1111-4222-8333-dddddddddddd';
  const raw = { events: { values: [row({ 1: 'token' }), row({ 1: ' ' + TOKEN + ' ', 2: 'לקוחה לבדיקה' }), row({ 1: OTHER })] },
    guests: { values: [row({ 2: 'id' }), row({ 2: 'g1', 3: 'אורח בדיקה אחת', 4: '050-000-5211', 5: '2', 13: '3', 15: 'מגיע', 28: TOKEN }), row({ 2: 'g2', 3: 'אורחת בדיקה שתיים', 4: '972500005212', 5: '4', 28: TOKEN }), row({ 2: 'g9', 3: 'אורח של אירוע אחר', 4: '0500005219', 28: OTHER })] } };
  assert.deepEqual(eventOfSnapshot(raw, T8), { token: TOKEN, guests: [{ id: 'g1', name: 'אורח בדיקה אחת', phone: '050-000-5211', rsvp: 'מגיע', people: '3' }, { id: 'g2', name: 'אורחת בדיקה שתיים', phone: '972500005212', rsvp: '', people: '4' }] });
  for (const bad of ['dddddddd', '', 'token', TOKEN, null]) assert.equal(eventOfSnapshot(raw, bad), null); assert.equal(eventOfSnapshot(null, T8), null);
  const norm = v => { const d = String(v).replace(/\D/g, ''); return d.startsWith('0') ? '972' + d.slice(1) : d; };
  assert.equal(onGuestList(raw, '972500005211', norm), true); assert.equal(onGuestList(raw, '972500005219', norm), true, 'a guest of any event'); assert.equal(onGuestList(raw, LEAD, norm), false);
  for (const none of [null, {}, { guests: {} }]) assert.throws(() => onGuestList(none, LEAD, norm), /no-snapshot/, 'no sheet = no answer, and no answer blocks');
  const idx = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(idx, /guestPhone: async \(env, phone\) => onGuestList\(await readSnapshot\(env, 'guest'\), phone, normPhone\),/);
  assert.match(idx, /const ev = eventOfSnapshot\(await readSnapshot\(env, 'guest'\)\.catch\(\(\) => null\), t8\);/);
  assert.match(idx, /shabbatHold: \(\) => shabbatHold\(\), leadHoursOpen: \(\) => leadSendOpen\(Date\.now\(\)\),/);
});

/* ── against the back office's real handlers (worker.fetchMain), on an in-memory store ── */
const realDeps = (over = {}) => mkDeps({ fetchMain: (r, e, c) => worker.fetchMain(r, e, c), ...over });

test('real handlers: a team task is really opened by the owner; an event setting is really saved and the others stay', async () => {
  at(NOON);
  const env = envAct({}, { ['token:' + TOKEN]: JSON.stringify({ token: TOKEN, paid: true }) }), c = mkC(env, realDeps());
  let p = await run(c, 'team_task_create', { type: 'request', title: 'בקשת לקוח לבדיקה', text: 'לבדוק את הטבלה' }); assert.equal(p.isError, false, p.text);
  assert.equal([...env.RATE.m.keys()].some(k => /^team/.test(k) && !/^teamrole/.test(k) && env.RATE.m.get(k).includes('בקשת לקוח לבדיקה')), false, 'the preview opened nothing');
  let r = await run(c, 'team_task_create', { confirm_id: p.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result], [true, 'opened'], r.text); assert.ok(r.j.item_id);
  const saved = [...env.RATE.m.values()].map(v => { try { return JSON.parse(v); } catch { return null; } }).find(v => v && v.id === r.j.item_id);
  assert.deepEqual([saved.title, saved.type, saved.opener, saved.assignee, saved.status], ['בקשת לקוח לבדיקה', 'request', OWNER, OWNER, 'open'], 'opened by the signed-in owner, not by "Claude"');
  /* an urgency the panel does not know: the handler says so */
  p = await run(c, 'team_task_create', { type: 'issue', title: 'משימה עם דחיפות לא קיימת', urgency: 'zzz' }); r = await run(c, 'team_task_create', { confirm_id: p.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result], [false, 'bad-urgency']);
  /* an assignee who is not on the team: the handler says so */
  p = await run(c, 'team_task_create', { type: 'issue', title: 'משימה למישהו זר', assignee: 'stranger@example.test' }); r = await run(c, 'team_task_create', { confirm_id: p.j.confirm_id });
  assert.deepEqual([r.isError, r.j.ok, r.j.result], [true, false, 'unknown-assignee']); assert.equal(c.deps.audits.at(-1).ok, false);

  await env.RATE.put('evsettings:' + TOKEN, JSON.stringify({ gift_on_yes: false, parents: { bride: 'הורי הכלה לבדיקה', groom: '', hosts: '' } }));
  p = await run(c, 'event_settings_change', { event_id: T8, gift_on_no: false }); assert.equal(p.isError, false, p.text);
  assert.deepEqual(p.j.changes, [{ setting: 'gift_on_no', from: true, to: false }]);
  assert.equal(JSON.parse(env.RATE.m.get('evsettings:' + TOKEN)).gift_on_no, undefined, 'the preview saved nothing');
  r = await run(c, 'event_settings_change', { confirm_id: p.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result], [true, 'saved'], r.text);
  const s = JSON.parse(env.RATE.m.get('evsettings:' + TOKEN)); assert.deepEqual([s.gift_on_no, s.gift_on_yes, s.parents.bride], [false, false, 'הורי הכלה לבדיקה']);
  /* the leads board is not connected here (no monday token): the real route says so, nothing is saved, and it is journaled as failed */
  const cl = mkC(env, realDeps()); const realFetchMain = cl.deps.fetchMain, stubBoard = mkDeps().fetchMain;
  cl.deps.fetchMain = (rq, e, x) => (new URL(rq.url).pathname === '/api/crm/leads/board' ? stubBoard(rq) : realFetchMain(rq, e, x));
  p = await run(cl, 'lead_update', ARGS.lead_update); assert.equal(p.isError, false, p.text); r = await run(cl, 'lead_update', { confirm_id: p.j.confirm_id });
  assert.deepEqual([r.isError, r.j.ok], [true, false], r.text); assert.match(r.j.result, /^(sync-off|no-token)$/); assert.equal(cl.deps.audits.at(-1).ok, false);
  /* a window the handler does not accept is refused by the handler */
  p = await run(c, 'event_settings_change', { event_id: T8, call_window_start: '03:00', call_window_end: '04:00' }); r = await run(c, 'event_settings_change', { confirm_id: p.j.confirm_id });
  assert.equal(r.j.ok, false, 'the legal calling window cannot be widened: ' + r.text); assert.equal(JSON.parse(env.RATE.m.get('evsettings:' + TOKEN)).call_window || null, null);
});

test('real handlers: the inbox composer\'s own quiet-hours rule stops the same request at night, and lets it out by day', async () => {
  const sent = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (u, init) => { sent.push({ u: String(u), body: init && init.body ? JSON.parse(init.body) : null }); return new Response(JSON.stringify({ messages: [{ id: 'wamid.TESTREAL0000000001' }] }), { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    const mk = () => envAct({ WA_PHONE_ID_CLIENT: '100000000000001', WA_TOKEN: 'test-wa-token' }, { ['conv:' + LEAD]: JSON.stringify({ last_in_ts: Date.now() - 3600e3, last_in_line: 'client', last_in_kind: 'client', ch: ['client'] }) });
    /* night: the tool blocks at the preview, from the handler's own state route */
    at(NIGHT); let env = mk(), c = mkC(env, realDeps());
    let p = await run(c, 'send_message', ARGS.send_message); assert.equal(p.isError, false, p.text); assert.match(p.j.blocked_now, /^quiet-hours/); assert.equal('confirm_id' in p.j, false);
    /* and the handler itself, given exactly the request this tool builds, answers needs-confirm and sends nothing */
    const direct = await worker.fetchMain(new Request('https://go.ishur.io/api/inbox/send', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-key': KEY, 'x-ishur-user': OWNER }, body: JSON.stringify({ phone: LEAD, kind: 'text', text: ARGS.send_message.text, admin_key: KEY }) }), env, ctx);
    assert.equal((await direct.json()).error, 'needs-confirm'); assert.deepEqual(sent.filter(x => /graph\.facebook\.com/.test(x.u)), []);
    /* day: the same request leaves, once, from the client line, with the owner as the sender */
    at(NOON); env = mk(); c = mkC(env, realDeps());
    p = await run(c, 'send_message', ARGS.send_message); assert.equal(p.j.blocked_now, null, p.text); assert.equal(p.j.from_line, 'נועה · 4499'); assert.deepEqual(sent.filter(x => /graph\.facebook\.com/.test(x.u)), [], 'the preview sent nothing');
    const r = await run(c, 'send_message', { confirm_id: p.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result], [true, 'sent'], r.text);
    const out = sent.filter(x => /graph\.facebook\.com/.test(x.u) && x.body && x.body.type === 'text'); assert.equal(out.length, 1); assert.match(out[0].u, /\/100000000000001\/messages$/); assert.deepEqual([out[0].body.to, out[0].body.text.body], [LEAD, ARGS.send_message.text]);
    assert.equal((await run(c, 'send_message', { confirm_id: p.j.confirm_id })).isError, true); assert.equal(sent.filter(x => x.body && x.body.type === 'text').length, 1, 'a reused id sends nothing more');
    /* nobody wrote in the last 24 hours: free text is blocked */
    await env.RATE.put('conv:' + LEAD, JSON.stringify({ last_in_ts: Date.now() - 30 * 3600e3, last_in_line: 'client', last_in_kind: 'client', ch: ['client'] }));
    assert.match((await run(c, 'send_message', ARGS.send_message)).j.blocked_now, /^window-closed/);
    /* a guest (last wrote to the guests line): never from here */
    await env.RATE.put('conv:' + GUESTLINE, JSON.stringify({ last_in_ts: Date.now() - 60000, last_in_line: 'guests', last_in_kind: 'guests', ch: ['guests'] }));
    const g = await run(c, 'send_message', { phone: '0500005203', text: 'x' }); assert.ok(/^(number-separation|line-not-ready)/.test(g.j.blocked_now), g.text);
  } finally { globalThis.fetch = realFetch; }
});

test('through /mcp with a real token: tools/list shows the action tools only to a connection that was given act; the read tools stay ten', async () => {
  const { webcrypto, createHash, randomBytes } = await import('node:crypto');
  const b64u = v => Buffer.from(v).toString('base64url'), GCID = 'test-client.apps.googleusercontent.com', HOST = 'https://go-staging.ishur.io', CB = 'https://claude.ai/api/mcp/auth_callback';
  const pair = await webcrypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwks = [{ ...(await webcrypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'kid1', use: 'sig' }];
  const gjwt = async nonce => { const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'kid1', typ: 'JWT' })) + '.' + b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud: GCID, exp: Math.floor(Date.now() / 1000) + 600, email: OWNER, email_verified: true, nonce })); return head + '.' + b64u(new Uint8Array(await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(head)))); };
  const env = envAct({}, { 'cfg:google_client_id': GCID, 'auth:jwks': JSON.stringify({ at: Date.now(), keys: jwks }) }), d = mkDeps({ homeReadOk: () => true });
  const go = async (path, init = {}) => mcpOauthRoute(new Request(HOST + path, init), env, ctx, d);
  const form = o => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
  const connect = async act => {
    const client = await (await go('/oauth/register', { method: 'POST', body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CB] }) })).json();
    const verifier = b64u(randomBytes(32)), html = await (await go('/authorize?' + new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: CB, scope: 'ishur.read', state: 's', code_challenge: b64u(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', resource: HOST + '/mcp' }))).text();
    const r = await go('/authorize', form({ handle: /name="handle" value="([^"]+)"/.exec(html)[1], decision: 'approve', credential: await gjwt(/nonce:"([0-9a-f]{32})"/.exec(html)[1]), ...(act ? { act: '1' } : {}) }));
    return (await (await go('/oauth/token', form({ grant_type: 'authorization_code', code: new URL(r.headers.get('location')).searchParams.get('code'), redirect_uri: CB, client_id: client.client_id, code_verifier: verifier }))).json()).access_token;
  };
  const rpc = async (tok, method, params) => (await (await go('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json());
  const reader = await connect(false), actor = await connect(true);
  assert.equal((await rpc(reader, 'tools/list')).result.tools.length, 10);
  const all = (await rpc(actor, 'tools/list')).result.tools; assert.deepEqual(all.slice(10).map(t => t.name), ACTIONS.map(t => t.name)); assert.ok(all.slice(0, 10).every(t => t.annotations.readOnlyHint === true)); assert.ok(all.slice(10).every(t => t.annotations.readOnlyHint === false));
  /* a read-only connection that names an action tool is refused; an unknown tool is still unknown */
  let r = await rpc(reader, 'tools/call', { name: 'team_task_create', arguments: ARGS.team_task_create }); assert.equal(r.result.isError, true); assert.match(r.result.content[0].text, /may only read/);
  assert.equal((await rpc(actor, 'tools/call', { name: 'wa_blast', arguments: {} })).error.code, -32602);
  /* the acting connection: preview, then confirm, through the route */
  r = await rpc(actor, 'tools/call', { name: 'team_task_create', arguments: ARGS.team_task_create }); const pv = JSON.parse(r.result.content[0].text); assert.equal(pv.step, 'preview');
  r = await rpc(actor, 'tools/call', { name: 'team_task_create', arguments: { confirm_id: pv.confirm_id } }); assert.equal(JSON.parse(r.result.content[0].text).ok, true);
  assert.equal(d.audits.filter(a => a.action === 'פעולה: team_task_create').length, 1);
  /* the action switch goes off: the same token lists ten tools again and cannot act, and reading goes on */
  await env.RATE.put('cfg:mcp_act', 'off');
  assert.equal((await rpc(actor, 'tools/list')).result.tools.length, 10);
  assert.match((await rpc(actor, 'tools/call', { name: 'team_task_create', arguments: ARGS.team_task_create })).result.content[0].text, /switched off/);
  assert.equal((await rpc(actor, 'tools/call', { name: 'list_events', arguments: {} })).result.isError, false);
});

test('this file: no business rule of its own to lift, only the allowed routes, no log line', () => {
  const src = readFileSync(new URL('../mcp-actions.js', import.meta.url), 'utf8');
  assert.deepEqual([...src.matchAll(/^import .* from '([^']+)';/gm)].map(m => m[1]), ['./mcp.js']);
  assert.doesNotMatch(src, /console\.(log|warn|error|info)/); assert.doesNotMatch(src, /\.RATE\.list\(/);
  assert.doesNotMatch(src, /confirm_quiet\s*:|allow_shabbat\s*:|force\s*:\s*true/);
  assert.doesNotMatch(src, /reach\s*:|outcome\s*:|call\s*:\s*true/);
  for (const p of ['/api/wa-send', '/api/blast', '/api/oneoff', '/api/refund', '/api/invoice', '/api/auth/users', '/api/grant', 'delete']) assert.equal(src.includes("'" + p + "'"), false, p);
});

test('19/12 single use under a race: two step-2 calls with the same confirm id at the same moment run the action once (Durable Object claim); a claim that cannot be reached runs nothing', async () => {
  const held = new Set();
  const lockNs = { idFromName: n => n, get: n => ({ fetch: async () => { await new Promise(r => setTimeout(r, 5)); const ok = !held.has(n); held.add(n); return new Response(JSON.stringify({ ok })); } }) };
  const slowKv = kv => { const g = kv.get.bind(kv); kv.get = async (...a) => { const v = await g(...a); await new Promise(r => setTimeout(r, 1)); return v; }; return kv; };
  const env = envAct(); slowKv(env.RATE);
  const claim = async (e, n) => (await (await lockNs.get(lockNs.idFromName(n)).fetch()).json()).ok;
  const c = mkC(env, mkDeps({ claimOnce: claim })); const p = (await run(c, 'team_task_create', ARGS.team_task_create)).j;
  const [a, b] = await Promise.all([run(c, 'team_task_create', { confirm_id: p.confirm_id }), run(c, 'team_task_create', { confirm_id: p.confirm_id })]);
  assert.equal([a, b].filter(r => !r.isError && r.j.ok).length, 1, 'exactly one runs');
  assert.equal(writes(c).length, 1, 'one write reached the system');
  const c2 = mkC(envAct(), mkDeps({ claimOnce: async () => { throw new Error('down'); } })); const p2 = (await run(c2, 'team_task_create', ARGS.team_task_create)).j;
  const r2 = await run(c2, 'team_task_create', { confirm_id: p2.confirm_id }); assert.equal(r2.isError, true); assert.match(r2.text, /single-use/); assert.deepEqual(writes(c2), []);
});
