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
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} checks passed`);
process.exit(fail ? 1 : 0);
