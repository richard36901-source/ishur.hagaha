// node scripts/repcall-ui-smoke.mjs — the recorded-dial hook (assets/repcall.js: IshurRepCall.button / .dial) on a small harness page
// that renders rows the way a list page would (the real lead / client rows are rebuilt on another branch and call the same hook),
// plus the switch on next/team.html, in a real browser,
// with /api/rep-call answered here. The button shows only when the server says this person may dial; a refused or failed
// status keeps it hidden; a click asks, then posts action:'dial' with the row's phone. Nothing leaves the machine.
// PW_PATH=$HOME/.ship-studio/playwright-env/node_modules/playwright/index.mjs (the default below)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const HARNESS = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><script src="/config.js"></script><script src="/assets/ux.js"></script><script src="/assets/repcall.js"></script></head><body>
<div id="rows"></div><button id="menuDial">menu</button><script>
var LEADS = [{ phone: '0522222222', name: 'יוסי כהן', type: 'lead', id: '972522222222' }, { phone: '972521111111', name: 'דנה לוי', type: 'lead', id: '972521111111' }, { phone: '052-987-6543', name: 'נועם ושירה', type: 'client', id: 'aaaaaaaa-1111-4222-8333-444444444444', token: 'aaaaaaaa-1111-4222-8333-444444444444', event: 'החתונה' }, { phone: 'not a phone', name: 'בלי מספר' }];
window.rowClicks = 0;
document.getElementById('rows').innerHTML = LEADS.map(function (l) { return '<div class="row" onclick="window.rowClicks++"><b>' + l.name + '</b> <a href="tel:+972500000000">tel</a> ' + (window.IshurRepCall ? IshurRepCall.button(l) : '') + '</div>'; }).join('');
document.getElementById('menuDial').onclick = function () { IshurRepCall.dial(LEADS[2]).then(function (j) { window.menuResult = j; }); };
</script></body></html>`;
const server = http.createServer((q, r) => { if (q.url.split('?')[0] === '/__repcall.html') { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(HARNESS); return; } const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }

const ACK = 'ידוע לי שהשיחות שאני מבצע/ת דרך המערכת מוקלטות ונשמרות';
const ALLOWED = { ok: true, can_dial: true, reason: '', enabled: true, configured: true, admin: false, my_phone: '050•••••33', shabbat: false, open_now: { lead: true, client: true }, retention_months: 12, live: null, needs_ack: false, ack: { at: '2026-11-29T08:00:00.000Z' }, ack_text: ACK, notice: 'off' };
async function run(label, status, { key = 'us.test', statusCode = 200 } = {}) {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'he-IL' });
  await cx.addInitScript(k => { try { if (k) localStorage.setItem('ishur_calls_key', k); } catch (e) {} }, key);
  const page = await cx.newPage(); const reqs = [], errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const body = rq.method() === 'POST' ? JSON.parse(rq.postData() || '{}') : null;
    const json = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(o) });
    if (rq.method() === 'OPTIONS') return json({});
    if (u.pathname === '/api/rep-call') {
      reqs.push(body);
      if (body.action === 'status') return status === 'network-fail' ? route.abort() : json(status, statusCode);
      if (body.action === 'ack') return json({ ok: true, ack: { at: new Date().toISOString() }, already: false });
      if (body.action === 'dial') return json({ ok: true, he: 'מצלצל אליך עכשיו', call: { id: 'rep_test00_0123456789ab', state: 'ringing_rep', to: '052•••••11', name: body.ref.name, kind: 'lead', created: Date.now(), ended_at: 0 } });
      if (body.action === 'get') return json({ ok: true, call: { id: body.id, state: 'ringing_customer', name: 'דנה לוי', to: '052•••••11', ended_at: 0 } });
      if (body.action === 'hangup') return json({ ok: true, call: { id: body.id, state: 'ended', name: 'דנה לוי', ended_at: Date.now(), end_he: 'בוטלה' } });
    }
    return json({ ok: false });
  });
  await page.goto(base + '/__repcall.html');
  await page.waitForSelector('[data-repcall]', { state: 'attached', timeout: 10000 });
  await page.waitForTimeout(500);
  const count = await page.locator('[data-repcall]').count();
  const visible = await page.locator('[data-repcall]').first().isVisible();
  const tel = await page.locator('a[href^="tel:"]').first().isVisible();
  return { label, cx, page, reqs, errs, count, visible, tel };
}

console.log('allowed (role + switch on + phone on file):');
let r = await run('allowed', ALLOWED);
ok(r.count === 3, 'every row with a real phone carries the button; the row without one gets none', r.count + ' buttons');
ok(r.visible, 'the button is visible');
ok(r.tel, 'the plain tel: icon is still there next to it');
ok(r.reqs.filter(x => x.action === 'status').length === 1 && r.reqs[0].admin_key === 'us.test', 'one status call, with the session');
ok((await r.page.locator('[data-repcall]').first().getAttribute('aria-label')) === 'חיוג מוקלט' && /מוקלט/.test(await r.page.locator('[data-repcall]').first().getAttribute('title')), 'it is labelled "חיוג מוקלט" (label + tooltip), unlike the plain tel: icon');

const phone = await r.page.locator('[data-repcall]').first().getAttribute('data-repcall');
await r.page.locator('[data-repcall]').first().click();
ok(!r.reqs.some(x => x.action === 'dial'), 'a click asks first, nothing is dialled yet');
await r.page.getByRole('button', { name: 'חייג', exact: true }).click();
await r.page.waitForSelector('#repcall-bar', { timeout: 5000 });
const dial = r.reqs.find(x => x.action === 'dial');
ok(dial && dial.phone === phone && phone === '972522222222' && dial.ref.type === 'lead' && dial.ref.name === 'יוסי כהן', 'confirm → POST action:dial with the row phone (normalised) and name', dial ? dial.phone + ' · ' + dial.ref.name : '');
ok((await r.page.evaluate(() => window.rowClicks)) === 0, 'the click did not reach the row behind it');
const box = await r.page.locator('[data-repcall]').first().boundingBox();
/* 29/11 design language: one icon-button size (ic-btn ic-btn-icon ic-btn-sm = 36×36; 44×44 under 700px) */
ok(box && Math.round(box.width) === 36 && Math.round(box.height) === 36, 'the button is a 36×36 icon', box ? Math.round(box.width) + '×' + Math.round(box.height) : '');
ok(dial && dial.rep_phone === undefined && dial.from === undefined, 'the page sends no rep phone and no caller id');
ok((await r.page.locator('#repcall-bar').innerText()).includes('מצלצל אליך'), 'the live bar says the rep\'s phone is ringing');
await r.page.locator('[data-repcall-end]').click();
await r.page.waitForSelector('#repcall-bar', { state: 'detached', timeout: 5000 });
ok(r.reqs.some(x => x.action === 'hangup'), '"סיום" posts action:hangup and the bar goes away');
/* the hook without a button: IshurRepCall.dial(target), a client with its event token */
ok(await r.page.evaluate(() => IshurRepCall.can() === true && typeof IshurRepCall.button === 'function' && typeof IshurRepCall.dial === 'function'), 'the hook is there: can(), button(), dial()');
r.reqs.length = 0;
await r.page.locator('#menuDial').click();
await r.page.getByRole('button', { name: 'חייג', exact: true }).click();
await r.page.waitForFunction(() => window.menuResult && window.menuResult.ok, null, { timeout: 5000 });
const md = r.reqs.find(x => x.action === 'dial');
ok(md && md.phone === '972529876543' && md.ref.type === 'client' && md.ref.token === 'aaaaaaaa-1111-4222-8333-444444444444', 'dial(target) asks, then posts the client phone and the event token');
ok(!r.errs.length, 'no page errors', r.errs.join(' | '));
await r.cx.close();

/* the first press of a rep who has not confirmed yet: the statement is asked once, stored, and only then the dial is offered */
console.log('allowed, but the recording statement is not confirmed yet:');
r = await run('needs-ack', { ...ALLOWED, can_dial: false, reason: 'ack-required', needs_ack: true, ack: null });
ok(r.visible, 'the button is visible (only her confirmation is missing)');
await r.page.locator('[data-repcall]').first().click();
await r.page.waitForSelector('text=' + ACK, { timeout: 5000 });
ok(!r.reqs.some(x => x.action === 'ack' || x.action === 'dial'), 'the statement is shown first; nothing is stored or dialled yet');
await r.page.getByRole('button', { name: 'מאשר/ת', exact: true }).click();
await r.page.getByRole('button', { name: 'חייג', exact: true }).click();
await r.page.waitForSelector('#repcall-bar', { timeout: 5000 });
const seq = r.reqs.map(x => x.action).filter(a => a === 'ack' || a === 'dial');
ok(seq.join(',') === 'ack,dial' && r.reqs.find(x => x.action === 'ack').agree === true, 'confirm → action:ack agree:true, then the ordinary dial', seq.join(','));
await r.page.locator('[data-repcall-end]').click();
await r.page.waitForSelector('#repcall-bar', { state: 'detached', timeout: 5000 });
r.reqs.length = 0;
await r.page.locator('[data-repcall]').nth(1).click();
await r.page.getByRole('button', { name: 'חייג', exact: true }).click();
await r.page.waitForSelector('#repcall-bar', { timeout: 5000 });
ok(!r.reqs.some(x => x.action === 'ack'), 'the second call does not ask again');
ok(!r.errs.length, 'no page errors', r.errs.join(' | '));
await r.cx.close();
console.log('needs the statement, and she says no:');
r = await run('needs-ack-no', { ...ALLOWED, can_dial: false, reason: 'ack-required', needs_ack: true, ack: null });
await r.page.locator('[data-repcall]').first().click();
await r.page.waitForSelector('text=' + ACK, { timeout: 5000 });
await r.page.keyboard.press('Escape');
await r.page.waitForTimeout(400);
ok(!r.reqs.some(x => x.action === 'ack' || x.action === 'dial'), 'closing the statement stores nothing and dials nothing');
await r.cx.close();

for (const [label, status, opt] of [
  ['role not allowed', { ok: true, can_dial: false, reason: 'role' }],
  ['switch off', { ok: true, can_dial: false, reason: 'off', enabled: false }],
  ['no phone on file', { ok: true, can_dial: false, reason: 'no-rep-phone', enabled: true }],
  ['server refuses (403)', { ok: false, error: 'bad-admin-key' }, { statusCode: 403 }],
  ['status request fails', 'network-fail'],
  ['truthy-but-not-true can_dial', { ok: true, can_dial: 'yes' }],
  ['not signed in (no key)', ALLOWED, { key: '' }],
]) {
  console.log(label + ':');
  r = await run(label, status, opt || {});
  ok(r.count === 3 && !r.visible, 'the button is hidden');
  ok(r.tel, 'the plain tel: icon still shows');
  await r.page.locator('[data-repcall]').first().dispatchEvent('click');
  await r.page.waitForTimeout(200);
  ok(!r.reqs.some(x => x.action === 'dial'), 'a forced click dials nothing');
  ok((await r.page.evaluate(() => IshurRepCall.dial({ phone: '0522222222' }))) === null, 'dial(target) resolves null and asks nothing');
  if (label.startsWith('not signed in')) ok(r.reqs.length === 0, 'no status call without a session');
  ok(!r.errs.length, 'no page errors', r.errs.join(' | '));
  await r.cx.close();
}

async function open(file, handler, key = 'us.test') {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'he-IL' });
  await cx.addInitScript(k => { try { localStorage.setItem('ishur_calls_key', k); } catch (e) {} }, key);
  const page = await cx.newPage(); const reqs = [], errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    let body = null; try { body = rq.method() === 'POST' ? JSON.parse(rq.postData() || '{}') : null; } catch (e) {}
    const json = (o, st = 200) => route.fulfill({ status: st, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(o) });
    if (rq.method() === 'OPTIONS') return json({});
    reqs.push({ path: u.pathname, body });
    return json(handler(u.pathname, body || {}) || { ok: true });
  });
  await page.goto(base + file);
  return { cx, page, reqs, errs };
}
/* ── the team page (מוקד): the state for whoever may dial, the on/off switch for an admin only ── */
const CALLERS = { ok: true, month: '2026-11', me: null, callers: [], shifts: [], owners: {} };
for (const [label, admin] of [['team · admin', true], ['team · rep (not admin)', false]]) {
  console.log(label + ':');
  let enabled = false, acked = false, notice = 'off';
  const t = await open('/next/team.html', (p, b) => {
    if (p === '/api/callers') return CALLERS;
    if (p === '/api/rep-call' && b.action === 'switch') { enabled = !!b.on; return { ok: true, enabled }; }
    if (p === '/api/rep-call' && b.action === 'ack') { acked = b.agree === true; return { ok: true, ack: { at: '2026-11-29T10:00:00.000Z' } }; }
    if (p === '/api/rep-call' && b.action === 'notice') { notice = b.on ? 'on' : 'off'; return { ok: true, notice }; }
    if (p === '/api/rep-call') return { ...ALLOWED, enabled, can_dial: enabled && acked, reason: enabled ? (acked ? '' : 'ack-required') : 'off', he: enabled ? '' : 'החיוג המוקלט כבוי.', admin, needs_ack: enabled && !acked, ack: acked ? { at: '2026-11-29T10:00:00.000Z' } : null, notice, ...(admin ? { missing: [], acks: [{ email: 'rep@example.com', name: 'דנה', at: '2026-11-29T08:00:00.000Z' }] } : {}) };
  });
  await t.page.waitForSelector('#rcBox:not([hidden])', { timeout: 10000 });
  ok((await t.page.locator('#rcState').innerText()) === 'כבוי', 'it shows "כבוי" (the default)');
  ok((await t.page.locator('#rcKeep').innerText()).includes('12 חודשים'), 'it shows the retention: 12 months');
  ok((await t.page.locator('#rcBtn').isVisible()) === admin, admin ? 'an admin sees the switch' : 'a rep does not see the switch');
  ok((await t.page.locator('#rcAckMe').innerText()).includes(ACK) && /עוד לא אישרת/.test(await t.page.locator('#rcAckMe').innerText()), 'the statement is shown, with "עוד לא אישרת"');
  ok((await t.page.locator('#rcAcks').innerText()).includes('דנה') === admin, admin ? 'an admin sees who confirmed and when' : 'a rep does not see the others');
  ok((await t.page.locator('#rcNoticeBox').isVisible()) === admin, admin ? 'an admin sees the notice setting' : 'a rep does not see the notice setting');
  await t.page.locator('#rcAckBtn').click();
  await t.page.waitForFunction(() => /אישרת ב-/.test(document.getElementById('rcAckMe').textContent), null, { timeout: 5000 });
  ok(t.reqs.some(x => x.body && x.body.action === 'ack' && x.body.agree === true) && !(await t.page.locator('#rcAckBtn').isVisible()), '"אישור" posts action:ack agree:true; the page shows the date and the button goes');
  if (admin) {
    ok(/כבויה/.test(await t.page.locator('#rcNotice').innerText()), 'the notice reads "כבויה" (the default)');
    await t.page.locator('#rcNoticeBtn').click();
    await t.page.waitForFunction(() => /מופעלת/.test(document.getElementById('rcNotice').textContent), null, { timeout: 5000 });
    ok(t.reqs.some(x => x.body && x.body.action === 'notice' && x.body.on === true), 'the notice button posts action:notice on:true');
  }
  if (admin) {
    await t.page.locator('#rcBtn').click();
    ok(!t.reqs.some(x => x.body && x.body.action === 'switch'), 'pressing "הפעלה" asks first');
    await t.page.getByRole('button', { name: 'הפעלה', exact: true }).last().click();
    await t.page.waitForFunction(() => document.getElementById('rcState').textContent === 'מופעל', null, { timeout: 5000 });
    const sw = t.reqs.find(x => x.body && x.body.action === 'switch');
    ok(sw && sw.body.on === true, 'confirm → POST action:switch on:true, and the page now says "מופעל"');
    ok((await t.page.locator('#rcBtn').innerText()) === 'כיבוי', 'the button turns into "כיבוי"');
  }
  ok(!t.errs.length, 'no page errors', t.errs.join(' | '));
  await t.cx.close();
}

/* ── the calls log (next/admin.html?view=calls): a rep's call as a row, built with the REAL worker functions ── */
console.log('calls log · a rep row:');
{
  const { rowFromAudit, matches } = await import(root + 'worker/calls-log.js');
  const { callView, aggregateDay } = await import(root + 'worker/calls-totals.js');
  const now = Date.now(), ID = 'rep_mabc1234_0123456789ab';
  const recs = [
    { kind: 'call', ts: now - 20 * 60e3, area: 'דנה', phone: '972521234567', ok: true, cost: 0.17, detail: '', data: { call_id: ID, agent: 'דנה', kind: 'rep', rep_email: 'rep@example.com', customer_kind: 'lead', guest_name: 'יוסי כהן', duration_s: 65, answer: 'שיחה', outcome: '', disconnection: '', recording: '/rec/' + ID, recording_name: 'x.mp3' } },
    { kind: 'call', ts: now - 40 * 60e3, area: 'שיר', phone: '972529999999', token: '0a1b2c3d-1111-4222-8333-444455556666', ok: true, cost: 0.4, detail: '', data: { call_id: 'call_0001abcdef0123456789', agent: 'שיר', guest_name: 'אורח אחד', guest_id: 'G1', event_name: 'חתונה', outcome: 'מגיע', answer: 'מגיע', duration_s: 30, recording: '' } }];
  const rows = recs.map(rowFromAudit).map(r => ({ ...r, ...callView(r) }));
  const today = rows[0].day, agg = aggregateDay(recs, today);
  ok(agg.calls === 1 && agg.sec === 30, 'the tiles\' aggregate counts Shir\'s call only (30 s), not the rep\'s 65 s', JSON.stringify(agg));
  const asked = [];
  const cl = await open('/next/admin.html?view=calls', (pth, b) => {
    const one = (name, body) => {
      if (name === 'calls-log') { if (body.count_day) { const rs = rows.filter(r => r.day === body.count_day && matches(r, body)); return { ok: true, day: body.count_day, calls: rs.length, review: 0, cost: 0 }; }
        asked.push(body.kind || ''); return { ok: true, rows: rows.filter(r => matches(r, { agent: body.agent, kind: body.kind, state: body.state, q: body.q })), cursor: null, queue: [], window: { open: true } }; }
      if (name === 'calls-totals') { const per = { from: today, to: today, calls: agg.calls, answered: agg.answered, seconds: agg.sec, minutes: 0.5, cost_ils: 0.4, cost_rows_ils: 0.4, complete: true }; return { ok: true, today, periods: { today: per, week: per, month: per, all: per }, partial: false, pending: 0 }; }
      if (name === 'auth/me') return { ok: false };
      return { ok: true };
    };
    if (pth === '/api/admin/home') return { results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(one(String(c.p).replace(/^\/api\//, ''), c.b || {})) })) };
    return one(pth.replace(/^\/api\//, ''), b);
  }, 'test-key');
  await cl.page.waitForSelector('.clx .x-row[data-i]', { timeout: 15000 });
  const repRow = cl.page.locator('.clx .x-row[data-i]', { hasText: 'יוסי כהן' });
  ok(await repRow.count() === 1, 'the rep\'s call is a row in the new log');
  const txt = await repRow.innerText();
  ok(/דנה/.test(txt) && /נציג\/ה/.test(txt) && /שיחה/.test(txt) && !/בלי תשובה/.test(txt), 'the row says agent "דנה", type "נציג/ה", result "שיחה"', txt.replace(/\s+/g, ' ').slice(0, 90));
  ok(await repRow.locator('[data-act=play]:not([disabled])').count() === 1, 'it has a play button (a recording exists)');
  await repRow.locator('[data-act=open]').click();
  await cl.page.waitForSelector('.clx .x-player[data-id="' + ID + '"]', { timeout: 5000 });
  ok(await cl.page.locator('.clx [data-act=dl]').count() === 1 && await cl.page.locator('.clx [data-act=link]').count() === 1, 'expanded: the player, "הורדת הקלטה" and the share link, like any other row');
  await cl.page.locator('.clx .x-seg[data-f=kind] button[data-v=rep]').click();
  await cl.page.waitForFunction(() => document.querySelectorAll('.clx .x-row[data-i]').length === 1, null, { timeout: 5000 });
  ok(asked.includes('rep') && /יוסי כהן/.test(await cl.page.locator('.clx .x-row[data-i]').first().innerText()), 'the "נציגות" filter asks the server for kind:rep and leaves only the rep\'s call');
  ok(!cl.errs.length, 'no page errors', cl.errs.join(' | '));
  await cl.cx.close();
}
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} checks passed`);
process.exit(fail ? 1 : 0);
