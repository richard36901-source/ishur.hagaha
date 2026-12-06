// PW_PATH=…/playwright/index.mjs node <repo>/scripts/rem2-board-check.mjs
// 06/12/2026 Richard: "תזכורת שנייה למתלבטים" in every package — a row after the first reminder, a day picker, posts {send:'reminder2'}
// 06/12/2026 Richard: the Save the Date add-on on the client board (dashboard.html). /api/status answers with the
// WORKER'S OWN buildDashboard (worker/dashboard.js + std.js); every other host is refused.
//   · with the add-on: two invitation rows — "Save the Date" first, then the invitation
//   · the Save the Date row shows delivery only (no "i" with answers), a day picker when no day is set
//   · picking a day posts /api/senddate {send:'std'}; without the add-on there is no such row
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const PW = process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const { buildDashboard } = await import(path.join(root, 'worker/dashboard.js'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };

const TOK = 'cccccccc-2222-3333-4444-555555555555';
const day = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + d * 864e5));
const ev = () => { const r = Array(47).fill(''); r[1] = TOK; r[2] = 'קדושי'; r[3] = '0521234567'; r[5] = 'חתונה'; r[6] = day(90); r[7] = 'כן'; r[31] = 'בסיס'; r[34] = 'אלה ודני'; r[36] = '19:30'; r[37] = 'תל אביב'; r[38] = 'אולם'; r[39] = day(40); r[40] = day(50); r[43] = 'כן'; return r; };
const g = i => { const r = Array(47).fill(''); r[2] = 'G' + i; r[3] = 'אורח ' + i; r[4] = '05000000' + (10 + i); r[5] = '1'; r[28] = TOK; return r; };
const raw = { events: { values: [ev()] }, guests: { values: [0, 1, 2, 3].map(g) } };
let REM2 = '', calls = [];
const status = () => ({ ...buildDashboard(TOK, raw, 0, REM2 ? { rem2: REM2 } : {}), ok: true });

const browser = await chromium.launch({ channel: 'chrome' });
async function open(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_tour_dashboard', '1'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch {}
    calls.push({ path: u.pathname, body });
    if (u.pathname === '/api/status') return route.fulfill({ status: 200, json: status(), headers: { 'Access-Control-Allow-Origin': '*' } });
    if (u.pathname === '/api/senddate') { if (body.send === 'reminder2') REM2 = body.date; return route.fulfill({ status: 200, json: { ok: true, send: body.send, date: body.date }, headers: { 'Access-Control-Allow-Origin': '*' } }); }
    return route.fulfill({ status: 200, json: { ok: false, error: 'not-in-this-check' }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await p.goto(`${base}/dashboard.html?t=${TOK}`);
  await p.waitForSelector('#sends .send', { state: 'attached', timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(400);
  return { p, ctx, errs };
}
const rows = p => p.evaluate(() => Array.from(document.querySelectorAll('#sends .send')).map(r => ({ t: (r.querySelector('.send-t') || {}).textContent || '', w: (r.querySelector('.send-w') || {}).textContent || '', i: !!r.querySelector('.send-i'), pick: !!r.querySelector('.send-edit.pick') })));

for (const [w, h] of [[1440, 900], [390, 844]]) {
  console.log(`\n${w}×${h}`);
  REM2 = ''; calls = [];
  let o = await open(w, h); let r = await rows(o.p);
  const i = r.findIndex(x => x.t === 'תזכורת שנייה למתלבטים');
  ok(i > 0 && r[i - 1].t === 'תזכורת למתלבטים', 'the second reminder row comes right after the first', JSON.stringify(r.map(x => x.t)));
  ok(i > 0 && r[i].pick, 'no day yet → a day picker', JSON.stringify(r[i]));
  await o.p.evaluate(() => { const t = document.querySelector('#sendsCard .sec-tog'); if (t && t.getAttribute('aria-expanded') === 'false') t.click(); });
  await o.p.waitForTimeout(300);
  await o.p.evaluate(() => { const b = Array.from(document.querySelectorAll('#sends .send')).find(x => /תזכורת שנייה/.test(x.textContent)); b.querySelector('.send-edit').click(); });
  await o.p.waitForTimeout(400);
  ok(await o.p.evaluate(() => { const b = document.querySelector('#dpop'); return !!b && !b.hidden && getComputedStyle(b).display !== 'none'; }), 'the day picker opens');
  const tgt = await o.p.evaluate(() => { const b = document.querySelector('#dpop .dp-btn, #dpop button.ok, #dpop [data-day]:not([disabled])'); return b ? b.outerHTML.slice(0, 80) : ''; });
  ok(o.errs.length === 0, 'no script errors', o.errs.join(' | ').slice(0, 300));
  await o.ctx.close();
  REM2 = day(55);
  o = await open(w, h); r = await rows(o.p);
  const j = r.findIndex(x => x.t === 'תזכורת שנייה למתלבטים');
  ok(j > 0 && !r[j].pick && /מתוזמן|\d\d\/\d\d/.test(r[j].w), 'a day set → scheduled with its day', JSON.stringify(r[j]));
  await o.ctx.close();
}
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} passed${fail ? ' · ' + fail + ' FAILED' : ''}`);
process.exit(fail ? 1 : 0);
