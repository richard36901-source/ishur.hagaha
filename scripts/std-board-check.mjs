// PW_PATH=…/playwright/index.mjs node <repo>/scripts/std-board-check.mjs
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
const ev = () => { const r = Array(47).fill(''); r[1] = TOK; r[2] = 'קדושי'; r[3] = '0521234567'; r[5] = 'חתונה'; r[6] = day(90); r[7] = 'כן'; r[31] = 'פרמיום'; r[34] = 'אלה ודני'; r[36] = '19:30'; r[37] = 'תל אביב'; r[38] = 'אולם'; r[39] = day(40); r[43] = 'כן'; return r; };
const g = i => { const r = Array(47).fill(''); r[2] = 'G' + i; r[3] = 'אורח ' + i; r[4] = '05000000' + (10 + i); r[5] = '1'; r[28] = TOK; return r; };
const raw = { events: { values: [ev()] }, guests: { values: [0, 1, 2, 3].map(g) } };
let STD = null, calls = [];
const status = () => ({ ...buildDashboard(TOK, raw, 0, STD ? { std: STD } : {}), ok: true });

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
    if (u.pathname === '/api/media') { const pd = route.request().postData() || ''; calls.push({ path: '/api/media', std: /name="purpose"\r\n\r\nstd_image/.test(pd), img: /name="image"/.test(pd) }); if (STD) STD = { ...STD, img: base + '/logo.png?v=2' }; return route.fulfill({ status: 200, json: { ok: true, std_image_url: base + '/logo.png?v=2' }, headers: { 'Access-Control-Allow-Origin': '*' } }); }
    if (u.pathname === '/api/senddate') { if (STD) STD = { ...STD, rec: { ...STD.rec, date: body.date } }; return route.fulfill({ status: 200, json: { ok: true, send: body.send, date: body.date }, headers: { 'Access-Control-Allow-Origin': '*' } }); }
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
  /* without the add-on */
  STD = null; calls = [];
  let o = await open(w, h); let r = await rows(o.p);
  ok(r.length > 0 && !r.some(x => x.t === 'Save the Date'), 'no add-on → no Save the Date row', JSON.stringify(r.map(x => x.t)));
  await o.ctx.close();
  /* bought, no day yet → first row, a day picker */
  STD = { rec: { on: true, date: '' }, count: 0, dead: 0, flag: false }; calls = [];
  o = await open(w, h); r = await rows(o.p);
  ok(r[0] && r[0].t === 'Save the Date' && /ההזמנה/.test((r[1] || {}).t || ''), 'two invitations: Save the Date first, then the invitation', JSON.stringify(r.slice(0, 2).map(x => x.t)));
  ok(r[0] && r[0].pick && /תאריך/.test(r[0].w), 'no day yet → a "בחירת תאריך" button and a waiting-for-a-day state', JSON.stringify(r[0]));
  /* picking a day */
  await o.p.evaluate(() => { const t = document.querySelector('#sendsCard .sec-tog'); if (t && t.getAttribute('aria-expanded') === 'false') t.click(); });   /* the section starts folded */
  await o.p.waitForTimeout(300);
  await o.p.evaluate(() => document.querySelector('#sends .send-edit.pick').click());
  await o.p.waitForTimeout(400);
  const picked = await o.p.evaluate(() => { const b = document.querySelector('#dpop'); return !!b && !b.hidden && getComputedStyle(b).display !== 'none'; });
  ok(picked, 'the day picker opens');
  await o.ctx.close();
  /* scheduled, then sending, then sent — never an answers "i" */
  /* 06/12 its own image: none → "חסרה תמונה ל-Save the Date" + an upload button; the upload posts purpose=std_image */
  STD = { rec: { on: true, date: day(10) }, count: 0, dead: 0, flag: false }; calls = [];
  o = await open(w, h); r = await rows(o.p);
  ok(r[0] && /חסרה תמונה ל-Save the Date/.test(r[0].w), 'no image → the row says "חסרה תמונה ל-Save the Date"', JSON.stringify(r[0]));
  await o.p.evaluate(() => { const t = document.querySelector('#sendsCard .sec-tog'); if (t && t.getAttribute('aria-expanded') === 'false') t.click(); });
  await o.p.waitForTimeout(300);
  ok(await o.p.evaluate(() => !!document.querySelector('#sends [data-std-up]') && !document.querySelector('#sends .std-th')), 'no image → an upload button, no thumbnail');
  const [fc] = await Promise.all([o.p.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), o.p.evaluate(() => document.querySelector('#sends [data-std-up]').click())]);
  if (fc) await fc.setFiles({ name: 'std.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(root, 'logo.png')) });
  await o.p.waitForTimeout(600);
  const up = calls.find(c => c.path === '/api/media' && 'std' in c);
  ok(!!fc && up && up.std && up.img, 'the upload posts the file with purpose=std_image', JSON.stringify(up || null));
  ok(await o.p.evaluate(() => !!document.querySelector('#sends .std-th img')), 'after the upload the thumbnail shows at once');
  r = await rows(o.p);
  ok(r[0] && !/חסרה תמונה/.test(r[0].w), 'after the upload the "missing" note is gone', JSON.stringify(r[0]));
  await o.ctx.close();
  /* with an image: thumbnail, a tap opens it big, Escape closes it */
  STD = { rec: { on: true, date: day(10) }, count: 0, dead: 0, flag: false, img: base + '/logo.png?v=1' }; calls = [];
  o = await open(w, h);
  await o.p.evaluate(() => { const t = document.querySelector('#sendsCard .sec-tog'); if (t && t.getAttribute('aria-expanded') === 'false') t.click(); });
  await o.p.waitForTimeout(300);
  const th = await o.p.evaluate(() => { const i = document.querySelector('#sends .std-th img'); return i ? { ok: i.complete && i.naturalWidth > 0, w: i.getBoundingClientRect().width } : null; });
  ok(th && th.ok && th.w >= 40, 'image → a loaded thumbnail on the Save the Date row', JSON.stringify(th));
  await o.p.click('#sends .std-th');
  await o.p.waitForTimeout(300);
  const big = await o.p.evaluate(() => { const b = document.querySelector('.std-big img'); return b ? Math.round(b.getBoundingClientRect().width) : 0; });
  ok(big > th.w * 2, 'a tap opens it big', 'width ' + big);
  ok(!calls.some(c => c.path === '/api/preview-messages'), 'the tap does not open the row preview instead');
  await o.p.keyboard.press('Escape'); await o.p.waitForTimeout(200);
  ok(await o.p.evaluate(() => !document.querySelector('.std-big')), 'Escape closes it');
  ok(o.errs.length === 0, 'image: no script errors', o.errs.join(' | ').slice(0, 300));
  await o.ctx.close();
  const IMG = base + '/logo.png?v=1';
  for (const [st, label, re] of [[{ rec: { on: true, date: day(10) }, count: 0, dead: 0, flag: false, img: IMG }, 'scheduled', /מתוזמן ל-/],
    [{ rec: { on: true, date: day(0) }, count: 2, dead: 1, flag: false }, 'sending', /נשלח ל-2 מתוך 4 · לא נמסרו 1/],
    [{ rec: { on: true, date: day(-1) }, count: 4, dead: 0, flag: true }, 'sent', /נשלח ל-4 מתוך 4/]]) {
    STD = st; calls = [];
    o = await open(w, h); r = await rows(o.p);
    ok(r[0] && r[0].t === 'Save the Date' && re.test(r[0].w) && !r[0].i, `${label}: delivery state only, no answers`, JSON.stringify(r[0]));
    ok(o.errs.length === 0, `${label}: no script errors`, o.errs.join(' | ').slice(0, 300));
    await o.ctx.close();
  }
}
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} passed${fail ? ' · ' + fail + ' FAILED' : ''}`);
process.exit(fail ? 1 : 0);
