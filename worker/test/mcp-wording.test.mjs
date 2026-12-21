/* 21/12/2026 Richard: two more MCP action tools (mcp-actions.js), invite_wording_submit and reminder_signoff_submit, and
   Meta's decision afterwards through event_board (ask_meta). Each hands a wording to Meta for review; neither sends anything
   to a guest. Same two steps as the other action tools: call 1 changes nothing and shows the exact text, call 2 runs it once.
   Test data: invented names, .test addresses. No request leaves this file: globalThis.fetch is a stub where a real handler runs. */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { actions, actionList, metaWording, ACT_SCOPE, CONFIRM_TTL, ACT_LIMIT } from '../mcp-actions.js';
import { MCP_SCOPE, TOOLS, handleRpc } from '../mcp.js';
import worker from '../index.js';

const OWNER = 'owner@example.test', STAFF = 'staff@example.test', KEY = 'test-admin-key-0123456789';
const TOKEN = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb', T8 = 'aaaaaaaa';
const NOON = Date.parse('2026-12-16T10:00:00Z');   /* a Wednesday, 12:00 in Israel */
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

const WORDING = 'משפחות בדיקה שמחות להזמינכם לחתונת דנה ויואב לבדיקה.\nנשמח לראותכם ביום שלישי בגן האירועים לבדיקה.';
const SIGNOFF = 'מחכים לכם בשמחה\nמשפחות בדיקה א ובדיקה ב';
const HOUSE_BODY = 'היי {{1}}, רצינו להזכיר: {{2}} של {{3}} בתאריך {{4}}.\nנשמח לדעת אם תגיעו.', HOUSE_FOOTER = 'נשלח ע"י ishur.io', HOUSE_BTNS = ['מגיע/ה', 'לא מגיע/ה', 'אולי'];
const houseComponents = () => [{ type: 'BODY', text: HOUSE_BODY, example: { body_text: [['דנה', 'חתונה', 'נועה ועידו', '01.01.2027']] } }, { type: 'FOOTER', text: HOUSE_FOOTER }, { type: 'BUTTONS', buttons: HOUSE_BTNS.map(text => ({ type: 'QUICK_REPLY', text })) }];
const ARGS = { invite_wording_submit: { event_id: T8, text: WORDING }, reminder_signoff_submit: { event_id: T8, signoff: SIGNOFF } };
const PATH = { invite_wording_submit: '/api/custom-template', reminder_signoff_submit: '/api/event-reminder' };
const BODY = { invite_wording_submit: { token: TOKEN, action: 'set', text: WORDING }, reminder_signoff_submit: { token: TOKEN, action: 'set', signoff: SIGNOFF } };
const SHOWN = { invite_wording_submit: WORDING, reminder_signoff_submit: HOUSE_BODY + '\n\n' + SIGNOFF };

/* the stub back office: what the two routes would answer; every call is recorded */
function mkDeps(over = {}, st = {}) {
  const calls = [], audits = [], state = { houseBody: HOUSE_BODY, ...st };
  const routes = {
    '/api/custom-template': b => (b.action === 'set' ? (state.inviteAnswer || { ok: true, custom: { n: 1, name: 'ishur_c_aaaaaaaa_1', text: b.text, status: 'PENDING', id: '9000000000000001' }, why: '' }) : { ok: true, custom: state.custom || null }),
    '/api/event-reminder': b => (b.action === 'set' && b.dry === true ? (state.dry || { ok: true, rec: null, why: '', same: false, base: 'hazmana_ishur', dry: true, payload: { name: 'hazmana_ishur_ev_aaaaaaaa_1', language: 'he', category: 'UTILITY', components: [{ type: 'BODY', text: state.houseBody + '\n\n' + b.signoff }, { type: 'FOOTER', text: HOUSE_FOOTER }, { type: 'BUTTONS', buttons: HOUSE_BTNS.map(text => ({ type: 'QUICK_REPLY', text })) }] } })
      : b.action === 'set' ? (state.remAnswer || { ok: true, rec: { n: 1, name: 'hazmana_ishur_ev_aaaaaaaa_1', signoff: b.signoff, status: 'PENDING' }, why: '', same: false, base: 'hazmana_ishur' })
        : b.action === 'check' ? (state.rec ? { ok: true, rec: state.rec, base: 'hazmana_ishur', in_use: state.rec.status === 'APPROVED' } : { ok: false, why: 'no-record', base: 'hazmana_ishur' })
          : { ok: true, rec: state.rec || null, base: 'hazmana_ishur', in_use: false }),
  };
  return { calls, audits, state, audit: async (env, r) => { audits.push(r); }, overBudget: async () => false,
    eventGuests: async (env, t8) => (t8 === T8 ? { token: TOKEN, name: 'חתונת בדיקה א', guests: [] } : null),
    fetchMain: async rq => { const p = new URL(rq.url).pathname, body = await rq.json(); calls.push({ p, body, user: rq.headers.get('x-ishur-user') }); const f = routes[p]; const j = f ? f(body) : { ok: false, error: 'no-route' }; return new Response(JSON.stringify(j), { status: f ? 200 : 404 }); },
    ...over };
}
const mkC = (env = envAct(), deps = mkDeps(), over = {}) => ({ env, ctx, deps, email: OWNER, scope: [MCP_SCOPE, ACT_SCOPE], grant: 'a'.repeat(32), ...over });
const run = async (c, name, args) => { const r = await actions.call(c, name, args); const text = r.content[0].text; return { isError: r.isError, text, j: text.startsWith('{') ? JSON.parse(text) : null }; };
/* a submission = a "set" that is not the dry run */
const submits = c => c.deps.calls.filter(x => Object.values(PATH).includes(x.p) && x.body.action === 'set' && x.body.dry !== true);
const xKeys = env => [...env.RATE.m.keys()].filter(k => k.startsWith('mcpo:x:'));
const strip = b => { const { admin_key, ...rest } = b; return rest; };

test('the two wording tools are listed with the action scope and the switch, and not without them; each is two-step and takes no token', async () => {
  at(NOON);
  const names = l => l.map(t => t.name);
  const listed = await actions.list(mkC());
  for (const name of Object.keys(ARGS)) {
    assert.ok(names(listed).includes(name), name + ' is listed');
    const t = actionList().find(x => x.name === name);
    assert.equal(t.annotations.readOnlyHint, false); assert.equal(t.inputSchema.additionalProperties, false); assert.deepEqual(Object.keys(t.inputSchema.properties).sort(), ['confirm_id', 'event_id', name === 'invite_wording_submit' ? 'text' : 'signoff'].sort());
    assert.match(t.description, /TWO STEPS/); assert.match(t.description, /Never confirm on your own/); assert.match(t.description, /Nothing is sent to a guest/);
    assert.equal(JSON.stringify(t.inputSchema).includes('token'), false); assert.equal(JSON.stringify(t.inputSchema).includes('admin'), false);
    assert.equal(TOOLS.some(r => r.name === name), false, 'not among the read tools');
  }
  /* MCP_ACT_ON off (the variable or the KV switch), the scope missing, the grant missing: neither tool is listed */
  for (const env of [envAct({ MCP_ACT_ON: undefined }), envAct({ MCP_ACT_ON: '0' }), envAct({}, { 'cfg:mcp_act': 'off' }), envAct({ MCP_ON: '0' })]) assert.deepEqual(await actions.list(mkC(env)), []);
  assert.deepEqual(await actions.list(mkC(envAct(), mkDeps(), { scope: [MCP_SCOPE] })), []);
  assert.deepEqual(await actions.list(mkC(envAct(), mkDeps(), { grant: '' })), []);
  /* and through tools/list of the server itself */
  const rpcList = async c => (await handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, c)).result.tools.map(t => t.name);
  const on = await rpcList(mkC(envAct(), { ...mkDeps(), actions })); for (const name of Object.keys(ARGS)) assert.ok(on.includes(name));
  const off = await rpcList(mkC(envAct({ MCP_ACT_ON: '0' }), { ...mkDeps(), actions })); for (const name of Object.keys(ARGS)) assert.equal(off.includes(name), false);
});

for (const name of Object.keys(ARGS)) {
  test(name + ': call 1 changes nothing and returns the exact text; call 2 sends one request to the right route with the kept body, once; a journal line', async () => {
    at(NOON);
    /* the scope missing, the switch off: refused, the back office is not asked */
    let c = mkC(envAct(), mkDeps(), { scope: [MCP_SCOPE] }), r = await run(c, name, ARGS[name]);
    assert.equal(r.isError, true); assert.match(r.text, /^Error: this connection may only read/); assert.equal(c.deps.calls.length, 0);
    for (const env of [envAct({ MCP_ACT_ON: '0' }), envAct({}, { 'cfg:mcp_act': 'off' })]) { c = mkC(env); for (const a of [ARGS[name], { confirm_id: 'cf_' + 'a'.repeat(48) }]) { r = await run(c, name, a); assert.equal(r.isError, true); assert.match(r.text, /^Error: the action tools are switched off/); } assert.equal(c.deps.calls.length, 0); }

    /* call 1 */
    c = mkC(); const before = new Map(c.env.RATE.m);
    r = await run(c, name, ARGS[name]); assert.equal(r.isError, false, r.text);
    assert.deepEqual([r.j.step, r.j.nothing_was_done, r.j.blocked_now, r.j.expires_in_seconds], ['preview', true, null, CONFIRM_TTL]); assert.match(r.j.confirm_id, /^cf_[0-9a-f]{48}$/);
    assert.equal(r.j.exact_text, SHOWN[name], 'the exact text Meta gets');
    assert.deepEqual(r.j.event, { event_id: T8, name: 'חתונת בדיקה א' });
    assert.deepEqual(submits(c), [], 'nothing was submitted'); assert.equal(c.deps.audits.length, 0, 'a preview is not journaled');
    const added = [...c.env.RATE.m.keys()].filter(k => !before.has(k)); assert.equal(added.length, 1); assert.match(added[0], /^mcpo:x:[0-9a-f]{64}$/, 'the one thing kept is the confirm record');
    for (const [k, v] of before) assert.equal(c.env.RATE.m.get(k), v);
    assert.equal(r.text.includes(TOKEN), false, 'the full event token is not in the preview'); assert.equal(r.text.includes(KEY), false, 'the admin key is not in the preview');
    for (const x of c.deps.calls) { assert.equal(x.user, OWNER); assert.equal(x.p, PATH[name], 'call 1 asks only this tool\'s own route'); }
    const id = r.j.confirm_id;

    /* call 2 with anything beside the id, another tool, another connection, another person: refused, nothing is submitted */
    assert.match((await run(c, name, { ...ARGS[name], confirm_id: id })).text, /^Error: step 2 takes confirm_id alone/);
    const other = Object.keys(ARGS).find(n => n !== name);
    assert.match((await run(c, other, { confirm_id: id })).text, /^Error: this confirm id is not valid here/);
    assert.match((await run({ ...c, grant: 'b'.repeat(32) }, name, { confirm_id: id })).text, /^Error: this confirm id is not valid here/);
    assert.match((await run({ ...c, email: STAFF }, name, { confirm_id: id })).text, /^Error: this confirm id is not valid here/);
    assert.deepEqual(submits(c), []); assert.equal(c.deps.audits.length, 0);

    /* call 2: exactly one request, to the right route, with the body that was kept at call 1 */
    r = await run(c, name, { confirm_id: id }); assert.equal(r.isError, false, r.text); assert.deepEqual([r.j.step, r.j.ok, r.j.result, r.j.status], ['done', true, 'submitted to Meta for review', 'PENDING']);
    const w = submits(c); assert.equal(w.length, 1); assert.equal(w[0].p, PATH[name]); assert.equal(w[0].user, OWNER);
    assert.deepEqual(strip(w[0].body), BODY[name]); assert.equal(w[0].body.admin_key, KEY, 'the Worker\'s own key, put in by the Worker');
    assert.equal(r.text.includes(KEY), false); assert.equal(r.text.includes(TOKEN), false);
    assert.equal(c.deps.audits.length, 1); const row = c.deps.audits[0];
    assert.deepEqual([row.area, row.action, row.ok], ['MCP', 'פעולה: ' + name, true]); assert.ok(row.detail.startsWith(OWNER + ' · ')); assert.equal(row.detail.includes(TOKEN), false); assert.equal(row.detail.includes(KEY), false);
    assert.deepEqual(xKeys(c.env), [], 'the id is gone');
    r = await run(c, name, { confirm_id: id }); assert.equal(r.isError, true); assert.match(r.text, /already used/); assert.equal(submits(c).length, 1, 'a second confirm submits nothing');

    /* expired: 10 minutes and a second later */
    c = mkC(); const p2 = (await run(c, name, ARGS[name])).j; at(NOON + CONFIRM_TTL * 1000 + 1000);
    r = await run(c, name, { confirm_id: p2.confirm_id }); assert.equal(r.isError, true); assert.match(r.text, /expired/); assert.deepEqual(submits(c), []);
    at(NOON);
    /* the 30-an-hour limit holds here too: refused, journaled, nothing submitted; a counter that fails stops it as well */
    for (const overBudget of [async () => true, async () => { throw new Error('kv'); }]) {
      c = mkC(envAct(), mkDeps({ overBudget })); const p3 = (await run(c, name, ARGS[name])).j;
      r = await run(c, name, { confirm_id: p3.confirm_id }); assert.equal(r.isError, true); assert.match(r.j.result, new RegExp('more than ' + ACT_LIMIT + ' actions in an hour'));
      assert.deepEqual(submits(c), []); assert.deepEqual([c.deps.audits.length, c.deps.audits[0].ok, c.deps.audits[0].review], [1, false, true]);
    }
  });

  test(name + ': a lifted field is refused, as an argument and inside a kept request; the kept request can only be a "set"', async () => {
    at(NOON);
    for (const k of ['force', 'confirm_quiet', 'allow_shabbat', 'dry', 'admin_key', 'token', 'buttons', 'action']) {
      const c = mkC(), r = await run(c, name, { ...ARGS[name], [k]: true });
      assert.equal(r.isError, true, k); assert.match(r.text, /^Error: unknown argument/); assert.equal(c.deps.calls.length, 0); assert.deepEqual(xKeys(c.env), []);
    }
    /* somebody changes the kept request between the two calls: the door refuses it and nothing reaches the route */
    const tamper = async change => {
      const c = mkC(), p = (await run(c, name, ARGS[name])).j, key = xKeys(c.env)[0], rec = JSON.parse(c.env.RATE.m.get(key));
      change(rec.exec.body); c.env.RATE.m.set(key, JSON.stringify(rec));
      const r = await run(c, name, { confirm_id: p.confirm_id });
      assert.equal(r.isError, true, r.text); assert.equal(r.j.ok, false); assert.deepEqual(submits(c), [], 'nothing was submitted');
      assert.equal(c.deps.calls.filter(x => x.body.action === 'drop' || x.body.force || x.body.confirm_quiet).length, 0);
      assert.deepEqual([c.deps.audits.length, c.deps.audits[0].ok], [1, false], 'the refusal is journaled');
      return r.j.result;
    };
    for (const k of ['force', 'confirm_quiet', 'allow_shabbat', 'override', 'skip_guard']) assert.match(await tamper(b => { b[k] = true; }), /not-allowed|may not lift/, k);
    assert.match(await tamper(b => { b.action = 'drop'; }), /not-allowed/);
    assert.match(await tamper(b => { b.dry = true; }), /not-allowed/);
    assert.match(await tamper(b => { b.buttons = [{ text: 'x' }]; }), /not-allowed/);
  });
}

test('invite_wording_submit: a text with {{ }}, under 20 or over 1024 characters is refused at call 1; the handler\'s refusals are told as they are', async () => {
  at(NOON);
  const bad = [['{{1}} ' + WORDING, /\{\{ \}\} variables/], [WORDING + ' }}', /\{\{ \}\} variables/], ['קצר מדי לבדיקה', /20 to 1024/], ['א'.repeat(19), /20 to 1024/], ['   ' + 'א'.repeat(19) + '   ', /20 to 1024/], ['א'.repeat(1025), /20 to 1024/], [12345, /20 to 1024/], [null, /20 to 1024/]];
  for (const [text, why] of bad) {
    const c = mkC(), r = await run(c, 'invite_wording_submit', { event_id: T8, text });
    assert.equal(r.isError, true, String(text).slice(0, 20)); assert.match(r.text, why); assert.equal(c.deps.calls.length, 0, 'the back office is not asked'); assert.deepEqual(xKeys(c.env), [], 'no confirm id');
  }
  /* the two ends of the range are taken, as they are */
  for (const text of ['א'.repeat(20), 'א'.repeat(1024)]) { const r = await run(mkC(), 'invite_wording_submit', { event_id: T8, text }); assert.equal(r.isError, false, r.text); assert.equal(r.j.exact_text, text); assert.equal(r.j.characters, text.length); }
  /* a Windows line end is not part of the wording */
  let c = mkC(), p = (await run(c, 'invite_wording_submit', { event_id: T8, text: '  ' + WORDING.replace('\n', '\r\n') + '\n' })).j; assert.equal(p.exact_text, WORDING);
  await run(c, 'invite_wording_submit', { confirm_id: p.confirm_id }); assert.equal(submits(c)[0].body.text, WORDING);
  /* an event that is not there, an id that is not an id */
  for (const event_id of ['bbbbbbbb', TOKEN, 'AAAAAAAA', undefined]) { c = mkC(); const r = await run(c, 'invite_wording_submit', { event_id, text: WORDING }); assert.equal(r.isError, true); assert.deepEqual(xKeys(c.env), []); assert.deepEqual(submits(c), []); }
  /* the wording that is at Meta now is shown in the preview */
  c = mkC(envAct(), mkDeps({}, { custom: { name: 'ishur_c_aaaaaaaa_2', status: 'REJECTED', text: 'נוסח קודם לבדיקה' } }));
  assert.deepEqual((await run(c, 'invite_wording_submit', ARGS.invite_wording_submit)).j.wording_now, { template: 'ishur_c_aaaaaaaa_2', status: 'REJECTED' });
  /* what the handler answers at call 2 */
  const said = async inviteAnswer => { const cc = mkC(envAct(), mkDeps({}, { inviteAnswer })), pv = (await run(cc, 'invite_wording_submit', ARGS.invite_wording_submit)).j, r = await run(cc, 'invite_wording_submit', { confirm_id: pv.confirm_id }); assert.equal(submits(cc).length, 1); assert.equal(cc.deps.audits[0].ok, r.j.ok); return [r.isError, r.j.ok, r.j.result]; };
  assert.deepEqual(await said({ ok: false, error: 'already-sent' }), [true, false, 'refused: the first round of this event already went out']);
  assert.deepEqual(await said({ ok: false, error: 'slow-down' }), [true, false, 'refused: more than 6 submissions for this event in a day']);
  assert.deepEqual(await said({ ok: false, custom: { name: 'ishur_c_aaaaaaaa_3', status: 'FAILED', reason: 'סיבת דחייה לבדיקה' }, why: '' }), [true, false, 'סיבת דחייה לבדיקה']);
  assert.deepEqual(await said({ ok: false, why: 'wa-not-configured' }), [true, false, 'wa-not-configured']);
});

test('reminder_signoff_submit: {{ }}, under 2 or over 120 characters, or 3 lines are refused at call 1; the preview is the handler\'s own dry run; a house reminder that changed blocks the confirm', async () => {
  at(NOON);
  const bad = [['בברכה {{1}}', /\{\{ \}\} variables/], ['}} בברכה', /\{\{ \}\} variables/], ['א', /2 to 120/], ['  א  ', /2 to 120/], ['א'.repeat(121), /2 to 120/], ['שורה א\nשורה ב\nשורה ג', /1 or 2 lines/], [7, /2 to 120/], [null, /2 to 120/]];
  for (const [signoff, why] of bad) {
    const c = mkC(), r = await run(c, 'reminder_signoff_submit', { event_id: T8, signoff });
    assert.equal(r.isError, true, String(signoff).slice(0, 20)); assert.match(r.text, why); assert.equal(c.deps.calls.length, 0, 'the back office is not asked'); assert.deepEqual(xKeys(c.env), []);
  }
  /* call 1 asks the route with dry: true, and only reads */
  let c = mkC(), p = (await run(c, 'reminder_signoff_submit', ARGS.reminder_signoff_submit)).j;
  assert.deepEqual(c.deps.calls.map(x => strip(x.body)), [{ token: TOKEN, action: 'set', signoff: SIGNOFF, dry: true }, { token: TOKEN }]);
  assert.deepEqual([p.house_template, p.new_template, p.category, p.footer, p.buttons, p.signoff_now], ['hazmana_ishur', 'hazmana_ishur_ev_aaaaaaaa_1', 'UTILITY', HOUSE_FOOTER, HOUSE_BTNS, null]);
  /* the handler refuses the sign-off in its dry run: call 1 says why, no confirm id */
  for (const why of ['too-many-lines', 'no-placeholders', 'base-not-found', 'wa-not-configured', 'base-has-header']) {
    c = mkC(envAct(), mkDeps({}, { dry: { ok: false, rec: null, why, same: false, base: 'hazmana_ishur' } })); const r = await run(c, 'reminder_signoff_submit', ARGS.reminder_signoff_submit);
    assert.equal(r.isError, true); assert.match(r.text, new RegExp('does not take this sign-off: ' + why)); assert.deepEqual(xKeys(c.env), []); assert.deepEqual(submits(c), []);
  }
  /* a dry answer that is not a dry answer (a route that would have submitted) is never shown as a preview */
  c = mkC(envAct(), mkDeps({}, { dry: { ok: true, rec: { name: 'x', status: 'PENDING' }, base: 'hazmana_ishur' } })); assert.equal((await run(c, 'reminder_signoff_submit', ARGS.reminder_signoff_submit)).isError, true); assert.deepEqual(xKeys(c.env), []);
  /* the same sign-off is already at Meta: the preview says so, and so does the handler's answer */
  const rec = { name: 'hazmana_ishur_ev_aaaaaaaa_1', status: 'APPROVED', signoff: SIGNOFF, base: 'hazmana_ishur' };
  c = mkC(envAct(), mkDeps({}, { rec, remAnswer: { ok: true, rec, why: '', same: true, base: 'hazmana_ishur' } })); p = (await run(c, 'reminder_signoff_submit', ARGS.reminder_signoff_submit)).j;
  assert.deepEqual(p.signoff_now, { template: 'hazmana_ishur_ev_aaaaaaaa_1', status: 'APPROVED', same_signoff: true });
  let r = await run(c, 'reminder_signoff_submit', { confirm_id: p.confirm_id }); assert.deepEqual([r.j.ok, r.j.result, r.j.status], [true, 'this sign-off is already at Meta', 'APPROVED']);
  /* Meta did not take it: told with Meta's reason, journaled as failed */
  c = mkC(envAct(), mkDeps({}, { remAnswer: { ok: false, rec: { name: 'hazmana_ishur_ev_aaaaaaaa_1', status: 'FAILED', reason: 'סיבת דחייה לבדיקה' }, why: '', same: false } })); p = (await run(c, 'reminder_signoff_submit', ARGS.reminder_signoff_submit)).j;
  r = await run(c, 'reminder_signoff_submit', { confirm_id: p.confirm_id }); assert.deepEqual([r.isError, r.j.ok, r.j.result, c.deps.audits[0].ok], [true, false, 'סיבת דחייה לבדיקה', false]);
  /* the house reminder changes after the preview: what Meta would get is no longer what was shown, so nothing is submitted */
  c = mkC(); p = (await run(c, 'reminder_signoff_submit', ARGS.reminder_signoff_submit)).j; c.deps.state.houseBody = 'נוסח בית חדש לבדיקה {{1}}';
  r = await run(c, 'reminder_signoff_submit', { confirm_id: p.confirm_id }); assert.equal(r.isError, true); assert.match(r.j.result, /^blocked: the house reminder changed since the preview/); assert.deepEqual(submits(c), []); assert.equal(c.deps.audits[0].ok, false);
});

/* ── against the real handlers (worker.fetchMain) on an in-memory store; Meta is a stub that records every request ── */
function metaStub() {
  const net = [], J = o => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
  const state = { decision: 'APPROVED' };
  const fn = async (u, init = {}) => {
    const url = String(u), m = String(init.method || 'GET').toUpperCase(); let body = null; try { body = typeof init.body === 'string' ? JSON.parse(init.body) : null; } catch {}
    net.push({ url, m, body });
    if (!/^https:\/\/graph\.facebook\.com\//.test(url)) return J({ ok: true });
    const path = url.split('?')[0];
    if (m === 'POST' && /\/message_templates$/.test(path)) return J({ id: '9000000000000001', status: 'PENDING', category: body && body.category });
    if (m === 'GET' && /\/message_templates$/.test(path)) return J({ data: [{ name: decodeURIComponent((/[?&]name=([^&]+)/.exec(url) || [])[1] || ''), status: 'APPROVED', category: 'UTILITY', language: 'he', components: houseComponents() }] });
    if (m === 'GET' && /\/9000000000000001$/.test(path)) return J({ name: 'x', status: state.decision, category: 'UTILITY', rejected_reason: state.decision === 'REJECTED' ? 'סיבת דחייה לבדיקה' : 'NONE' });
    return J({});
  };
  const meta = () => net.filter(x => /graph\.facebook\.com/.test(x.url));
  return { fn, net, state, meta, posts: () => meta().filter(x => x.m !== 'GET'), sends: () => net.filter(x => /\/messages(\?|$)/.test(x.url)) };
}
const realDeps = (over = {}) => mkDeps({ fetchMain: (r, e, c) => worker.fetchMain(r, e, c), metaWording: (c, t8) => metaWording(c, t8), ...over });
const realEnv = (kv = {}) => envAct({ WA_TOKEN_GUESTS: 'test-wa-token-guests' }, { ['token:' + TOKEN]: JSON.stringify({ token: TOKEN, paid: true }), ...kv });
const wordingKeys = env => [...env.RATE.m.keys()].filter(k => /^(customtmpl|remindtmpl|btnmap):/.test(k));

test('real handlers, invite_wording_submit: call 1 asks Meta nothing and saves nothing; call 2 submits the shown text once; the handler refuses after the first round', async () => {
  at(NOON); const stub = metaStub(), realFetch = globalThis.fetch; globalThis.fetch = stub.fn;
  try {
    let env = realEnv(), c = mkC(env, realDeps());
    const p = await run(c, 'invite_wording_submit', ARGS.invite_wording_submit); assert.equal(p.isError, false, p.text); assert.equal(p.j.exact_text, WORDING); assert.equal(p.j.wording_now, null);
    assert.deepEqual(stub.meta(), [], 'call 1: no request to Meta at all'); assert.deepEqual(wordingKeys(env), [], 'call 1: no wording record');
    let r = await run(c, 'invite_wording_submit', { confirm_id: p.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result, r.j.template, r.j.status], [true, 'submitted to Meta for review', 'ishur_c_aaaaaaaa_1', 'PENDING'], r.text);
    const posts = stub.posts(); assert.equal(posts.length, 1, 'exactly one submission'); assert.match(posts[0].url, /\/1378764257421712\/message_templates$/);
    assert.equal(posts[0].body.components.find(x => x.type === 'BODY').text, WORDING, 'Meta got the text that was shown'); assert.equal(posts[0].body.name, 'ishur_c_aaaaaaaa_1');
    const saved = JSON.parse(env.RATE.m.get('customtmpl:' + TOKEN)); assert.deepEqual([saved.text, saved.status, saved.id], [WORDING, 'PENDING', '9000000000000001']);
    assert.deepEqual(stub.sends(), [], 'no message to anybody');
    /* a reused id submits nothing more */
    assert.equal((await run(c, 'invite_wording_submit', { confirm_id: p.j.confirm_id })).isError, true); assert.equal(stub.posts().length, 1);
    /* the next preview shows the wording that is at Meta now */
    assert.deepEqual((await run(c, 'invite_wording_submit', { event_id: T8, text: WORDING + ' גרסה שנייה.' })).j.wording_now, { template: 'ishur_c_aaaaaaaa_1', status: 'PENDING' });

    /* the first round of this event went out: the handler refuses at call 2, and Meta gets nothing */
    env = realEnv({ ['wave:' + TOKEN + ':1']: '1' }); c = mkC(env, realDeps()); const n0 = stub.posts().length;
    const p2 = await run(c, 'invite_wording_submit', ARGS.invite_wording_submit); r = await run(c, 'invite_wording_submit', { confirm_id: p2.j.confirm_id });
    assert.deepEqual([r.isError, r.j.ok, r.j.result], [true, false, 'refused: the first round of this event already went out']); assert.equal(stub.posts().length, n0); assert.deepEqual(wordingKeys(env), []); assert.equal(c.deps.audits.at(-1).ok, false);
    /* the handler's own rules, asked with exactly the request this tool builds but a text the tool would not have let through */
    for (const [text, error] of [['קצר', 'text-too-short'], [WORDING + ' {{1}}', 'no-placeholders']]) {
      const direct = await worker.fetchMain(new Request('https://go.ishur.io/api/custom-template', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-key': KEY, 'x-ishur-user': OWNER }, body: JSON.stringify({ token: TOKEN, action: 'set', text, admin_key: KEY }) }), realEnv(), ctx);
      assert.equal((await direct.json()).error, error);
    }
    assert.equal(stub.posts().length, n0);
  } finally { globalThis.fetch = realFetch; }
});

test('real handlers, reminder_signoff_submit: call 1 is the dry run (Meta is only read, nothing is saved) and shows the whole body; call 2 submits that body once', async () => {
  at(NOON); const stub = metaStub(), realFetch = globalThis.fetch; globalThis.fetch = stub.fn;
  try {
    const env = realEnv(), c = mkC(env, realDeps());
    const p = await run(c, 'reminder_signoff_submit', ARGS.reminder_signoff_submit); assert.equal(p.isError, false, p.text);
    assert.equal(p.j.exact_text, HOUSE_BODY + '\n\n' + SIGNOFF, 'the house reminder, then the sign-off'); assert.deepEqual([p.j.footer, p.j.buttons, p.j.new_template], [HOUSE_FOOTER, HOUSE_BTNS, 'hazmana_ishur_ev_aaaaaaaa_1']);
    assert.ok(stub.meta().length >= 1); assert.deepEqual(stub.posts(), [], 'call 1: Meta is only read'); assert.deepEqual(wordingKeys(env), [], 'call 1: no wording record');
    let r = await run(c, 'reminder_signoff_submit', { confirm_id: p.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result, r.j.template, r.j.status], [true, 'submitted to Meta for review', 'hazmana_ishur_ev_aaaaaaaa_1', 'PENDING'], r.text);
    const posts = stub.posts(); assert.equal(posts.length, 1, 'exactly one submission'); assert.match(posts[0].url, /\/1378764257421712\/message_templates$/);
    assert.equal(posts[0].body.components.find(x => x.type === 'BODY').text, p.j.exact_text, 'Meta got the body that was shown');
    assert.deepEqual(posts[0].body.components.find(x => x.type === 'BUTTONS').buttons.map(b => b.text), HOUSE_BTNS);
    const saved = JSON.parse(env.RATE.m.get('remindtmpl:' + TOKEN)); assert.deepEqual([saved.signoff, saved.status, saved.body], [SIGNOFF, 'PENDING', p.j.exact_text]);
    assert.deepEqual(stub.sends(), [], 'no message to anybody');
    /* the same sign-off again: the handler answers that it is already there, and Meta gets no second copy */
    const p2 = await run(c, 'reminder_signoff_submit', ARGS.reminder_signoff_submit); assert.deepEqual(p2.j.signoff_now, { template: 'hazmana_ishur_ev_aaaaaaaa_1', status: 'PENDING', same_signoff: true });
    r = await run(c, 'reminder_signoff_submit', { confirm_id: p2.j.confirm_id }); assert.deepEqual([r.j.ok, r.j.result], [true, 'this sign-off is already at Meta']); assert.equal(stub.posts().length, 1);
    /* the handler's own rule, on a sign-off the tool would not have let through */
    const direct = await worker.fetchMain(new Request('https://go.ishur.io/api/event-reminder', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-key': KEY, 'x-ishur-user': OWNER }, body: JSON.stringify({ token: TOKEN, action: 'set', signoff: 'א\nב\nג', admin_key: KEY }) }), realEnv(), ctx);
    assert.equal((await direct.json()).why, 'too-many-lines'); assert.equal(stub.posts().length, 1);
  } finally { globalThis.fetch = realFetch; }
});

test('Meta\'s decision afterwards: event_board with ask_meta asks both routes\' "check", for a read-only connection too; without ask_meta it asks nothing more', async () => {
  at(NOON); const stub = metaStub(), realFetch = globalThis.fetch; globalThis.fetch = stub.fn;
  try {
    const env = realEnv(), c = mkC(env, realDeps());
    /* nothing was submitted yet */
    assert.deepEqual(await metaWording(c, T8), { invitation_wording: null, reminder_signoff: null }); assert.deepEqual(stub.meta(), []);
    for (const name of Object.keys(ARGS)) { const p = await run(c, name, ARGS[name]); assert.equal((await run(c, name, { confirm_id: p.j.confirm_id })).j.ok, true); }
    const n0 = stub.posts().length; assert.equal(n0, 2);
    /* Meta approved both */
    let w = await metaWording(c, T8);
    assert.deepEqual([w.invitation_wording.template, w.invitation_wording.status, w.invitation_wording.text], ['ishur_c_aaaaaaaa_1', 'APPROVED', WORDING]);
    assert.deepEqual([w.reminder_signoff.template, w.reminder_signoff.status, w.reminder_signoff.signoff, w.reminder_signoff.house_template, w.reminder_signoff.in_use], ['hazmana_ishur_ev_aaaaaaaa_1', 'APPROVED', SIGNOFF, 'hazmana_ishur', true]);
    assert.equal(JSON.parse(env.RATE.m.get('remindtmpl:' + TOKEN)).status, 'APPROVED');
    /* Meta rejects: the reason is told */
    stub.state.decision = 'REJECTED'; w = await metaWording(c, T8);
    assert.deepEqual([w.invitation_wording.status, w.reminder_signoff.status, w.reminder_signoff.reason, w.reminder_signoff.in_use], ['REJECTED', 'REJECTED', 'סיבת דחייה לבדיקה', false]);
    assert.equal(stub.posts().length, n0, 'asking Meta submits nothing'); assert.deepEqual(stub.sends(), [], 'and sends nothing');
    assert.equal(JSON.stringify(w).includes(TOKEN), false); assert.equal(JSON.stringify(w).includes(KEY), false);
    for (const bad of ['bbbbbbbb', TOKEN, '']) await assert.rejects(() => metaWording(c, bad));

    /* through the read tool, as a connection that may only read */
    const board = { ok: true, token: TOKEN, name: 'חתונת בדיקה א', client: 'לקוחה לבדיקה', custom: { name: 'ishur_c_aaaaaaaa_1', status: 'REJECTED', text: WORDING } };
    const calls = [], d = realDeps({ homeReadOk: () => true, actions });
    const real = d.fetchMain; d.fetchMain = async (rq, e, x) => { const p = new URL(rq.url).pathname; calls.push(p); return p === '/api/board-event' ? new Response(JSON.stringify(board), { status: 200 }) : real(rq, e, x); };
    const reader = mkC(env, d, { scope: [MCP_SCOPE] });
    const call = async args => { const r = (await handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'event_board', arguments: args } }, reader)).result; return { isError: r.isError, text: r.content[0].text }; };
    let r = await call({ event_id: T8 }); assert.equal(r.isError, false, r.text); assert.equal('meta_wording' in JSON.parse(r.text), false); assert.deepEqual(calls, ['/api/board-event'], 'without ask_meta: the one read it always made');
    calls.length = 0; r = await call({ event_id: T8, ask_meta: true }); assert.equal(r.isError, false, r.text);
    assert.deepEqual(calls, ['/api/board-event', '/api/custom-template', '/api/event-reminder']);
    const j = JSON.parse(r.text); assert.deepEqual([j.meta_wording.invitation_wording.status, j.meta_wording.reminder_signoff.status, j.meta_wording.reminder_signoff.signoff], ['REJECTED', 'REJECTED', SIGNOFF]);
    assert.equal(r.text.includes(TOKEN), false); assert.equal(r.text.includes(KEY), false);
    for (const ask_meta of ['yes', 1]) assert.match((await call({ event_id: T8, ask_meta })).text, /^Error: ask_meta must be true or false/);
    assert.equal(stub.posts().length, n0);
    /* a server that was not handed the check says so, and the plain read still works */
    const bare = mkC(env, { ...d, metaWording: undefined }, { scope: [MCP_SCOPE] });
    assert.equal((await handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'event_board', arguments: { event_id: T8, ask_meta: true } } }, bare)).result.content[0].text, 'Error: not-available');
  } finally { globalThis.fetch = realFetch; }
});
