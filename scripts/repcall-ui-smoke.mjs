// node scripts/repcall-ui-smoke.mjs — the recorded-dial button (assets/repcall.js) on next/leads.html?demo=1 in a real browser,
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
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }

const ALLOWED = { ok: true, can_dial: true, reason: '', enabled: true, configured: true, admin: false, my_phone: '050•••••33', shabbat: false, open_now: { lead: true, client: true }, retention_months: 12, live: null };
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
      if (body.action === 'dial') return json({ ok: true, he: 'מצלצל אליך עכשיו', call: { id: 'rep_test00_0123456789ab', state: 'ringing_rep', to: '052•••••11', name: body.ref.name, kind: 'lead', created: Date.now(), ended_at: 0 } });
      if (body.action === 'get') return json({ ok: true, call: { id: body.id, state: 'ringing_customer', name: 'דנה לוי', to: '052•••••11', ended_at: 0 } });
      if (body.action === 'hangup') return json({ ok: true, call: { id: body.id, state: 'ended', name: 'דנה לוי', ended_at: Date.now(), end_he: 'בוטלה' } });
    }
    return json({ ok: false });
  });
  await page.goto(base + '/next/leads.html?demo=1');
  await page.waitForSelector('[data-repcall]', { state: 'attached', timeout: 10000 });
  await page.waitForTimeout(500);
  const count = await page.locator('[data-repcall]').count();
  const visible = await page.locator('[data-repcall]').first().isVisible();
  const tel = await page.locator('a[href^="tel:"]').first().isVisible();
  return { label, cx, page, reqs, errs, count, visible, tel };
}

console.log('allowed (role + switch on + phone on file):');
let r = await run('allowed', ALLOWED);
ok(r.count >= 3, 'every lead row carries the recorded-dial button', r.count + ' buttons');
ok(r.visible, 'the button is visible');
ok(r.tel, 'the plain tel: icon is still there next to it');
ok(r.reqs.filter(x => x.action === 'status').length === 1 && r.reqs[0].admin_key === 'us.test', 'one status call, with the session');
ok((await r.page.locator('[data-repcall]').first().getAttribute('aria-label')) === 'חיוג מוקלט' && /מוקלט/.test(await r.page.locator('[data-repcall]').first().getAttribute('title')), 'it is labelled "חיוג מוקלט" (label + tooltip), unlike the plain tel: icon');
if (process.argv[2]) await r.page.screenshot({ path: path.join(process.argv[2], 'repcall-leads.png') });
const phone = await r.page.locator('[data-repcall]').first().getAttribute('data-repcall');
await r.page.locator('[data-repcall]').first().click();
ok(!r.reqs.some(x => x.action === 'dial'), 'a click asks first, nothing is dialled yet');
await r.page.getByRole('button', { name: 'חייג', exact: true }).click();
await r.page.waitForSelector('#repcall-bar', { timeout: 5000 });
const dial = r.reqs.find(x => x.action === 'dial');
ok(dial && dial.phone === phone && dial.ref.type === 'lead' && !!dial.ref.name, 'confirm → POST action:dial with the row phone and name', dial ? dial.phone + ' · ' + dial.ref.name : '');
ok(dial && dial.rep_phone === undefined && dial.from === undefined, 'the page sends no rep phone and no caller id');
ok((await r.page.locator('#repcall-bar').innerText()).includes('מצלצל אליך'), 'the live bar says the rep\'s phone is ringing');
await r.page.locator('[data-repcall-end]').click();
await r.page.waitForSelector('#repcall-bar', { state: 'detached', timeout: 5000 });
ok(r.reqs.some(x => x.action === 'hangup'), '"סיום" posts action:hangup and the bar goes away');
ok(!r.errs.length, 'no page errors', r.errs.join(' | '));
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
  ok(r.count >= 3 && !r.visible, 'the button is hidden');
  ok(r.tel, 'the plain tel: icon still shows');
  await r.page.locator('[data-repcall]').first().dispatchEvent('click');
  await r.page.waitForTimeout(200);
  ok(!r.reqs.some(x => x.action === 'dial'), 'a forced click dials nothing');
  if (label.startsWith('not signed in')) ok(r.reqs.length === 0, 'no status call without a session');
  ok(!r.errs.length, 'no page errors', r.errs.join(' | '));
  await r.cx.close();
}

/* ── clients page: the same button, with the event token so the server can tell a client from a lead ── */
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
const TOK = 'aaaaaaaa-1111-4222-8333-444444444444';
const EVENTS = [{ token: TOK, client: 'נועם ושירה', name: 'החתונה של נועם ושירה', phone: '0529876543', date: '2027-03-10', guests: 200, confirmed: 20, declined: 3 }];
for (const [label, status, want] of [['clients · allowed', ALLOWED, true], ['clients · role not allowed', { ok: true, can_dial: false, reason: 'role' }, false]]) {
  console.log(label + ':');
  const c = await open('/next/clients.html', (p, b) => p === '/api/rep-call' ? (b.action === 'status' ? status : { ok: true, call: { id: 'rep_test00_0123456789ab', state: 'ringing_rep', name: 'נועם ושירה', ended_at: 0 } })
    : p === '/api/status' ? { ok: true, events: EVENTS, subevents: [] } : p === '/api/client-flags' ? { ok: true, flags: {} } : p === '/api/feedback-list' ? { ok: true, feedback: [] } : { ok: true });
  await c.page.waitForSelector('[data-repcall]', { state: 'attached', timeout: 10000 });
  await c.page.waitForTimeout(600);
  const b = c.page.locator('[data-repcall]').first();
  ok((await b.isVisible()) === want, want ? 'the button is visible on the client row' : 'the button is hidden');
  ok((await b.getAttribute('data-repcall')) === '972529876543' && (await b.getAttribute('data-rc-token')) === TOK && (await b.getAttribute('data-rc-type')) === 'client', 'it carries the client phone and the event token');
  if (want) {
    const box = await b.boundingBox(), cell = await c.page.locator('.c-ph').first().boundingBox();
    ok(box && cell && box.x >= cell.x - 1 && box.x + box.width <= cell.x + cell.width + 1, 'it sits inside the phone column (nothing covered)', box && cell ? Math.round(box.x) + '…' + Math.round(box.x + box.width) + ' in ' + Math.round(cell.x) + '…' + Math.round(cell.x + cell.width) : '');
    if (process.argv[2]) await c.page.screenshot({ path: path.join(process.argv[2], 'repcall-clients.png') });
    await b.click();
    await c.page.getByRole('button', { name: 'חייג', exact: true }).click();
    await c.page.waitForSelector('#repcall-bar', { timeout: 5000 });
    const dl = c.reqs.find(x => x.path === '/api/rep-call' && x.body.action === 'dial');
    ok(dl && dl.body.phone === '972529876543' && dl.body.ref.token === TOK, 'confirm → dial with the client phone and token; the row menu did not open instead');
  }
  ok(!c.errs.length, 'no page errors', c.errs.join(' | '));
  await c.cx.close();
}

/* ── the team page (מוקד): the state for whoever may dial, the on/off switch for an admin only ── */
const CALLERS = { ok: true, month: '2026-11', me: null, callers: [], shifts: [], owners: {} };
for (const [label, admin] of [['team · admin', true], ['team · rep (not admin)', false]]) {
  console.log(label + ':');
  let enabled = false;
  const t = await open('/next/team.html', (p, b) => {
    if (p === '/api/callers') return CALLERS;
    if (p === '/api/rep-call' && b.action === 'switch') { enabled = !!b.on; return { ok: true, enabled }; }
    if (p === '/api/rep-call') return { ...ALLOWED, enabled, can_dial: enabled, reason: enabled ? '' : 'off', he: enabled ? '' : 'החיוג המוקלט כבוי.', admin, ...(admin ? { missing: [] } : {}) };
  });
  await t.page.waitForSelector('#rcBox:not([hidden])', { timeout: 10000 });
  ok((await t.page.locator('#rcState').innerText()) === 'כבוי', 'it shows "כבוי" (the default)');
  ok((await t.page.locator('#rcKeep').innerText()).includes('12 חודשים'), 'it shows the retention: 12 months');
  ok((await t.page.locator('#rcBtn').isVisible()) === admin, admin ? 'an admin sees the switch' : 'a rep does not see the switch');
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
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} checks passed`);
process.exit(fail ? 1 : 0);
