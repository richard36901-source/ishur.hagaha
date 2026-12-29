// node scripts/human-cc-check.mjs [shots dir] — 29/12 the page "מוקד אנושי" (next/humancc.html) in a real browser.
// A local server serves the site's own files; POST /api/cc is answered by the REAL route (worker/cc.js + cc-board.js) over an
// in-memory KV with made-up people, so the page and the route are checked together. The carrier is a stub: nothing is dialled,
// nothing leaves the machine. Screenshots are labelled -TEST.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { handleCc, ilDay } from '../worker/cc.js';
import { boardAction } from '../worker/cc-board.js';
import { okJson, deny, isAdmin } from '../worker/lib.js';
import { rowFromAudit } from '../worker/calls-log.js';

const root = new URL('..', import.meta.url).pathname, shots = process.argv[2] || '';
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const J = JSON.stringify, NOW0 = Date.parse('2026-12-24T10:00:00Z');   /* Thursday 12:00 in Israel */
const DANA = '972500000011', MAYA = '972500000012', NOA = '972500000013', BOSS = '972500000099';
const WHO = { owner: 'owner@example.test', rep: 'dana@example.test' };
const IN_ID = 'in_abcdef12_0123456789ab', REP_ID = 'rep_abcdef12_0123456789ab', day = ilDay(NOW0);
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); return { m,
  get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
const seeded = () => kv({
  ['caller:' + DANA]: J({ name: 'דנה בדיקה', email: WHO.rep, active: true }), ['caller:' + MAYA]: J({ name: 'מאיה בדיקה', email: 'maya@example.test', active: true }), ['caller:' + NOA]: J({ name: 'נועה בדיקה', email: 'noa@example.test', active: true }),
  ['caller:' + BOSS]: J({ name: 'מנהל בדיקה', email: WHO.owner, active: true }),
  ['callshift:' + DANA]: J({ in: NOW0 - 95 * 60e3 }), ['callshift:' + NOA]: J({ in: NOW0 - 40 * 60e3 }),
  ['cclive:' + IN_ID]: '1', ['ccin:' + IN_ID]: J({ id: IN_ID, created: NOW0 - 200e3, from: '972500000555', state: 'bridged', bridged_at: NOW0 - 133e3, who: { kind: 'lead', name: 'ליד בדיקה' }, agent: { phone: NOA, name: 'נועה בדיקה', leg: 'agentleg1' }, agents: [], ai: 0, steps: {} }),
  'repbusy:maya@example.test': REP_ID, ['repcall:' + REP_ID]: J({ id: REP_ID, provider: 'telnyx', created: NOW0 - 100e3, bridged_at: NOW0 - 47e3, from: '+972770000000', to: '972500000556', kind: 'client', rep: { email: 'maya@example.test', name: 'מאיה בדיקה', phone: MAYA }, ref: { name: 'לקוח בדיקה' }, rep_leg: 'repleg1', steps: {} }),
  [`cctalk:${DANA}:${day}`]: J({ s: 760, n: 3 }), [`ccstat:${DANA}:${day}`]: J({ miss: 1, max: 421, last: NOW0 - 25 * 60e3 }), [`cctalk:${NOA}:${day}`]: J({ s: 4500, n: 9 }), [`ccstat:${NOA}:${day}`]: J({ miss: 0, max: 1900, last: NOW0 - 9 * 60e3 }),
  ['ccmiss:' + day]: J({ n: 2 }), ['recmeta:' + REP_ID.replace('ab', 'cd')]: J({ bytes: 2048 }) });
const REC_ID = REP_ID.replace('ab', 'cd');
/* the rows of the calls list go through the REAL mapper (calls-log.js rowFromAudit) from audit records with the fields the two
   finalize paths write (rep-calls.js: an outgoing recorded call · cc-inbound.js: an incoming call nobody answered) */
const CALLS = [
  { ts: Date.now() - 50 * 60e3, phone: '972500000555', area: 'דנה בדיקה', detail: '', data: { call_id: REC_ID, agent: 'דנה בדיקה', kind: 'rep', rep_email: WHO.rep, customer_kind: 'lead', guest_name: 'ליד בדיקה', event_name: '', duration_s: 421, answer: 'שיחה', outcome: '', disconnection: '', recording: '/rec/' + REC_ID, recording_name: 'x.mp3', provider: 'telnyx' } },
  { ts: Date.now() - 26 * 3600e3, phone: '972500000557', area: 'מוקד', data: { call_id: 'in_abcdef12_0123456789ff', agent: 'מוקד', kind: 'rep', direction: 'inbound', from: '972500000557', rep_email: '', customer_kind: 'unknown', guest_name: '', event_name: '', duration_s: 0, answer: 'שיחה שלא נענתה', outcome: '', disconnection: 'cc:missed', recording: '', recording_name: '', provider: 'telnyx' } } ].map(r => rowFromAudit(r));

let store = kv(), tick = 0; const posts = [], carrier = [];
const r2 = { get: async k => (k === 'rec/' + REC_ID ? { arrayBuffer: async () => new Uint8Array(2048).fill(7).buffer } : null), put: async () => {} };
const env = () => ({ RATE: store, ADMIN_KEY: 'k', TELNYX_KEY: 'tk', TELNYX_CC_APP_ID: 'app1', CC_NUMBER: '', AUDIT_R2: r2, AI: { run: async () => ({ text: 'x' }) } });
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => { if (String(u).startsWith('https://api.telnyx.com/')) { carrier.push(JSON.parse(init.body || '{}')); return new Response(J({ data: { call_control_id: 'sup' + carrier.length } }), { status: 200 }); } return realFetch(u, init); };
const deps = () => ({ okJson, deny, isAdmin, now: () => NOW0 + (tick += 1000), rolesOf: async (_e, w) => (w === WHO.owner ? ['admin'] : ['sales']), logEvent: async () => {}, slackPost: async () => {},
  tx: async (_e, _p, body) => { carrier.push(body); return { ok: true, status: 200, data: { call_control_id: 'sup' + carrier.length } }; },
  transcribeAudio: async () => 'שלום, מדברת דנה מאישור. רציתי לוודא שקיבלתם את ההזמנה.', board: (e, a, b, x) => boardAction(e, a, b, x) });
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname;
  const send = (code, type, body) => { r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); r.end(body); };
  if (p.startsWith('/api/')) {
    const chunks = []; for await (const c of q) chunks.push(c); let b = {}; try { b = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
    if (p === '/api/cc' && q.method === 'POST') {
      /* what authGate does on the real worker: a session becomes the admin key + x-ishur-user */
      const headers = { 'Content-Type': 'application/json' }, m = /^us\.(\w+)$/.exec(String(b.admin_key || ''));
      if (m && WHO[m[1]]) { headers['x-ishur-user'] = WHO[m[1]]; b.admin_key = 'k'; }
      posts.push(b);
      const res = await handleCc(new Request('http://x/api/cc', { method: 'POST', headers, body: J(b) }), env(), '', deps());
      return send(res.status, 'application/json', await res.text());
    }
    if (p === '/api/calls-log') { posts.push({ ...b, route: 'calls-log' }); return send(200, 'application/json', J({ ok: true, rows: store.m.size ? CALLS : [], cursor: null })); }
    if (p === '/api/call-link') return send(200, 'application/json', J({ ok: true, url: 'https://go.ishur.io/rec/x?e=1&s=2', days: 7 }));
    return send(200, 'application/json', J({ ok: false }));
  }
  if (p === '/config.js') return send(200, MIME['.js'], fs.readFileSync(path.join(root, 'config.js'), 'utf8') + `\n;window.ISHUR_CONFIG.endpoint=function(k){return '/api/'+k;};`);
  const f = path.join(root, decodeURIComponent(p));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, 'text/plain', 'not found');
  send(200, MIME[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f));
});
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0; const ok = (c, name, x = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (x ? '  [' + String(x).slice(0, 260) + ']' : '')); };
const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
async function open(as, { w = 390, h = 844, dark = false } = {}) {
  const cx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1, locale: 'he-IL', colorScheme: dark ? 'dark' : 'light' });
  await cx.addInitScript(([a, d]) => { try { localStorage.setItem('ishur_calls_key', 'us.' + a); localStorage.setItem('ishur_theme', d ? 'dark' : 'light'); } catch (e) {} }, [as, dark]);
  const page = await cx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_NAME_NOT_RESOLVED|net::ERR/.test(m.text())) errs.push('console: ' + m.text()); });
  await page.goto(base + '/next/humancc.html'); await page.waitForTimeout(1200);
  return { cx, page, errs, shot: async name => { if (shots) await page.screenshot({ path: path.join(shots, name + '-TEST.png'), fullPage: true }); } };
}
const txt = (page, sel) => page.evaluate(s => (document.querySelector(s) || {}).innerText || '', sel);
const confirmOk = async page => { await page.waitForTimeout(350); const b = await page.$('dialog[open] button.ok, .ux-dlg button.ok, dialog[open] .ic-btn-primary'); if (b) { await b.click(); await page.waitForTimeout(500); } return !!b; };

/* ── 1. an empty store: what production holds today ── */
console.log('empty store');
{ const { cx, page, errs, shot } = await open('owner');
  const main = await txt(page, '#main');
  ok(await page.isVisible('#main') && !(await page.isVisible('#gate')), 'the page opens for the owner');
  ok(/מחוברות עכשיו/.test(main) && (await txt(page, '#tConn')) === '0' && (await txt(page, '#tMiss')) === '0' && /0:00 דקות/.test(await txt(page, '#tTalk')), 'the five tiles read zero', await txt(page, '#tiles'));
  ok(/עוד אין נציגות במוקד/.test(await txt(page, '#agents')), 'no agents: one calm line', await txt(page, '#agents'));
  ok(/עוד אין נציגות/.test(await txt(page, '#history')) && /עוד אין שיחות/.test(await txt(page, '#calls')), 'history and calls say there is nothing yet');
  ok(/עוד לא נרכש מספר למוקד/.test(await txt(page, '#numbers')) && /עוד לא הוגדר מספר יוצא/.test(await txt(page, '#numbers')), 'the numbers card says no number was bought', await txt(page, '#numbers'));
  ok(!(await page.isChecked('#swWhisper')) && !(await page.isChecked('#swTranscribe')), 'whisper and transcription are off');
  ok(!/undefined|NaN|null|\{|\[object/.test(main), 'no raw values on the page');
  ok(!errs.length, 'no script errors', errs.join(' | ')); await shot('humancc-empty-390x844'); await cx.close(); }

/* ── 2. a working day ── */
console.log('a working day'); store = seeded(); posts.length = 0;
{ const { cx, page, errs, shot } = await open('owner');
  const rows = await page.$$eval('#agents .agent', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  ok(rows.length === 4 && /^(מאיה|נועה) בדיקה/.test(rows[0]) && /^(מאיה|נועה) בדיקה/.test(rows[1]) && /^דנה בדיקה/.test(rows[2]) && /^מנהל בדיקה/.test(rows[3]), 'in a call first, then available, then the rest', rows.map(r => r.slice(0, 22)).join(' | '));
  const noa = rows.find(r => /^נועה/.test(r)), maya = rows.find(r => /^מאיה/.test(r)), dana = rows.find(r => /^דנה/.test(r));
  ok(/בשיחה 2:1\d/.test(noa) && /שיחה נכנסת · ליד בדיקה/.test(noa) && /9 שיחות היום/.test(noa) && /1:15 שעות/.test(noa), 'an incoming call: "בשיחה 2:13", who, calls and talk time today', noa);
  ok(/בשיחה 0:4\d|בשיחה 0:5\d/.test(maya) && /שיחה יוצאת · לקוח בדיקה/.test(maya) && /עוד לא דיברה היום/.test(maya), 'an outgoing recorded call counts as "בשיחה"', maya);
  ok(/זמינה/.test(dana) && /זמינה מ-10:25/.test(dana) && /3 שיחות היום/.test(dana) && /12:40 דקות/.test(dana) && /שיחה אחרונה 11:35/.test(dana), 'available: since when, calls, talk time, last call', dana);
  ok(/לא במשמרת/.test(rows[3]), 'not on shift', rows[3]);
  ok((await txt(page, '#tConn')) === '2' && (await txt(page, '#tCall')) === '2' && (await txt(page, '#tCalls')) === '12' && /1:27 שעות/.test(await txt(page, '#tTalk')) && (await txt(page, '#tMiss')) === '2', 'tiles: 2 connected, 2 in a call, 12 calls, 1:27 hours, 2 not answered', await txt(page, '#tiles'));
  const t1 = await txt(page, '#agents .pill.call .hn'); await page.waitForTimeout(2100); const t2 = await txt(page, '#agents .pill.call .hn');
  ok(t1 !== t2, 'the call clock runs between two reads', t1 + ' → ' + t2);
  ok((await page.$$('[data-join=monitor]')).length === 2 && (await page.$$('[data-join=whisper]')).length === 0, 'two "האזנה" buttons, and no "לחישה" while its switch is off');
  const body = await txt(page, 'body');
  ok(!/in_abcdef|rep_abcdef|97250|agentleg|repleg/.test(body) && !/[{}]/.test(body), 'no ids, full phone numbers or JSON on the page');

  /* listen: silent */
  await page.click('#agents .agent:has-text("נועה בדיקה") [data-join=monitor]'); await page.waitForTimeout(500);
  ok(posts.some(b => b.action === 'supervise' && b.id === IN_ID && b.mode === 'monitor') && carrier.length === 1 && carrier[0].supervisor_role === 'monitor' && carrier[0].to === '+' + BOSS && carrier[0].supervise_call_control_id === 'agentleg1', 'האזנה on the incoming call rings the manager as a silent monitor of the agent leg', J(carrier[0]).slice(0, 200));
  ok(/לענות כדי להאזין/.test(await txt(page, '.ux-toast')), 'the manager is told her phone rings', await txt(page, '.ux-toast'));
  await page.click('#agents .agent:has-text("מאיה בדיקה") [data-join=monitor]'); await page.waitForTimeout(500);
  ok(carrier.length === 2 && carrier[1].supervisor_role === 'monitor' && carrier[1].supervise_call_control_id === 'repleg1' && carrier[1].from === '+972770000000', 'האזנה on the outgoing call supervises the rep leg', J(carrier[1] || {}).slice(0, 200));

  /* whisper: off → on (asked first) → the button → asked again → the carrier gets "whisper" */
  await page.click('label.ic-switch:has(#swWhisper)'); const asked = await confirmOk(page); await page.waitForTimeout(900);
  ok(asked && store.m.get('ccset:whisper') === 'on' && (await page.$$('[data-join=whisper]')).length === 2, 'turning the whisper switch on asks first, saves, and the "לחישה" buttons appear', String(store.m.get('ccset:whisper')));
  await page.click('#agents .agent:has-text("נועה בדיקה") [data-join=whisper]'); const asked2 = await confirmOk(page);
  ok(asked2 && carrier.length === 3 && carrier[2].supervisor_role === 'whisper' && carrier[2].supervise_call_control_id === 'agentleg1', 'לחישה asks, then joins as "whisper" on the agent leg', J(carrier[2] || {}).slice(0, 200));
  ok(carrier.every(c => c.supervisor_role === 'monitor' || c.supervisor_role === 'whisper'), 'the carrier never gets another role');

  /* routing */
  const names = () => page.$$eval('#routing .route .who b', els => els.map(e => e.textContent));
  const before = await names();
  ok(before.length === 4 && /לקוח שכבר דיבר עם נציגה/.test(await txt(page, '.rule')), 'the routing list shows every agent under a one-line rule', before.join(','));
  await page.click('#routing .route:nth-child(1) [data-mv="1"]'); await page.waitForTimeout(700);
  let saved = JSON.parse(store.m.get('ccset:routing') || '{}'); const after = await names();
  ok(after[0] === before[1] && after[1] === before[0] && saved.order && saved.order.length === 4 && saved.by === WHO.owner, 'the down arrow moves an agent and the order is saved', after.join(',') + ' ' + J(saved.order));
  await page.click('#routing .route:nth-child(1) label.ic-switch'); await page.waitForTimeout(700);
  saved = JSON.parse(store.m.get('ccset:routing') || '{}');
  ok(saved.off.length === 1 && saved.off[0] === saved.order[0] && /לא מקבלת שיחות נכנסות/.test(await txt(page, '#routing .route:nth-child(1)')), 'the switch takes an agent out of the incoming calls', J(saved.off));
  await page.waitForTimeout(5600);
  ok((await names()).join() === after.join() && !(await page.isChecked('#routing .route:nth-child(1) input[type=checkbox]')), 'the next read keeps the saved order and switch');
  ok(store.m.get('ccset:inbound') === undefined, 'nothing on the page turned the incoming calls on');

  /* history */
  const h = (await txt(page, '#history')).replace(/\s+/g, ' ');
  ok(/נועה בדיקה/.test(h) && /1:15 שעות/.test(h) && /8:20 דקות/.test(h) && /31:40 דקות/.test(h) && /7:01 דקות/.test(h), 'history today: talk time, average call, longest call per agent', h.slice(0, 240));
  await page.click('#range label:has(input[value=month])'); await page.waitForTimeout(700);
  ok(posts.some(b => b.action === 'history' && b.range === 'month') && /נועה בדיקה/.test(await txt(page, '#history')), 'the 30-day view is read and shown');

  /* the calls, the recording and the transcript */
  const calls = await page.$$eval('#calls .callr', els => els.map(e => e.innerText.replace(/\s+/g, ' ')));
  ok(CALLS.every(c => c.kind === 'rep') && calls.length === 2 && /ליד בדיקה/.test(calls[0]) && /יוצאת · דנה בדיקה · היום/.test(calls[0]) && /7:01 דקות/.test(calls[0]) && /050-000-0557/.test(calls[1]) && /שיחה שלא נענתה/.test(calls[1]) && /נכנסת/.test(calls[1]), 'the agents\' calls: direction, agent, when, length, result', calls.join(' | '));
  ok(posts.some(b => b.route === 'calls-log' && b.kind === 'rep'), 'the list asks the calls log for the human calls only');
  await page.click('#calls .callr:nth-child(1)'); await page.waitForTimeout(700);
  let dr = await txt(page, '#calls .drawer');
  ok((await page.$$('#calls .drawer .recp')).length === 1 && /אין תמלול לשיחה הזו/.test(dr) && (await page.$$('[data-make]')).length === 0 && /העתקת קישור להקלטה/.test(dr), 'the drawer: a player, "אין תמלול לשיחה הזו", no transcribe button while the switch is off', dr.replace(/\s+/g, ' '));
  await page.click('label.ic-switch:has(#swTranscribe)'); await confirmOk(page); await page.waitForTimeout(900);
  ok(store.m.get('ccset:transcribe') === 'on' && (await page.$$('[data-make]')).length === 1, 'with transcription on, the drawer offers "להכין תמלול"');
  await page.click('[data-make]'); await page.waitForTimeout(800); dr = await txt(page, '#calls .drawer');
  ok(/שלום, מדברת דנה מאישור/.test(dr) && !!store.m.get('cctr:' + REC_ID), 'pressing it shows the transcript and keeps it', dr.replace(/\s+/g, ' ').slice(0, 120));
  ok(!errs.length, 'no script errors', errs.join(' | ')); await shot('humancc-day-390x844');

  /* a second read shows a changed state (nothing in the page or its helpers caches the board) */
  const c = JSON.parse(store.m.get('ccin:' + IN_ID)); c.ended_at = NOW0; store.m.set('ccin:' + IN_ID, J(c)); store.m.delete('cclive:' + IN_ID);
  await page.waitForTimeout(5600);
  const noa2 = (await page.$$eval('#agents .agent', els => els.map(e => e.innerText.replace(/\s+/g, ' ')))).find(r => /^נועה/.test(r));
  ok(/זמינה/.test(noa2) && !/בשיחה/.test(noa2) && (await txt(page, '#tCall')) === '1', 'after the call ended the next read shows her available', noa2);

  /* hidden tab: no reads; back: a read at once */
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(300); const n0 = posts.filter(b => b.action === 'board').length; await page.waitForTimeout(6500);
  ok(posts.filter(b => b.action === 'board').length === n0, 'no board reads while the tab is hidden');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(900);
  ok(posts.filter(b => b.action === 'board').length === n0 + 1, 'one read at once when the tab is visible again');
  await cx.close(); }

/* ── 3. desktop and dark, and a person who is not a manager ── */
console.log('desktop, dark, not a manager'); store = seeded();
{ const { cx, page, errs, shot } = await open('owner', { w: 1440, h: 900 });
  await page.click('#calls .callr:nth-child(1)'); await page.waitForTimeout(600);
  const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  ok(!over && (await page.isVisible('#history table')) && !errs.length, 'desktop: the history is a table, nothing overflows, no errors', errs.join(' | ')); await shot('humancc-day-1440x900'); await page.evaluate(() => scrollTo(0, 0)); if (shots) await page.screenshot({ path: path.join(shots, 'humancc-day-1440x900-top-TEST.png') }); await cx.close(); }
{ const { cx, page, errs, shot } = await open('owner', { dark: true });
  const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const small = await page.$$eval('#main button, #main label.ic-switch, #main .callr, #main .ic-seg label', els => els.filter(e => e.offsetParent && e.getBoundingClientRect().height < 40).map(e => (e.textContent || e.className).trim().slice(0, 20)));
  ok(!over && !errs.length, 'phone, dark: nothing overflows sideways, no errors', errs.join(' | '));
  ok(!small.length, 'every control on the phone is at least 40px tall', small.join(','));
  await shot('humancc-day-dark-390x844'); await cx.close(); }
{ const { cx, page, errs } = await open('rep');
  ok(await page.isVisible('#noRole') && !(await page.isVisible('#main')) && /למנהלים בלבד/.test(await txt(page, '#noRole')), 'a rep gets one calm line and no data', await txt(page, 'body'));
  await page.waitForTimeout(5600);
  ok(posts.filter(b => b.action === 'board').length >= 1 && !errs.length, 'and the page stops asking', errs.join(' | ')); await cx.close(); }

await browser.close(); server.close(); console.log(`\n${n - fail} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
