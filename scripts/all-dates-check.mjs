// PW_PATH=…/playwright/index.mjs node scripts/all-dates-check.mjs
// 06/12/2026 Richard: "כל תאריך אני רוצה לשנות כל עוד זה לא שבת!" — every row's date can change, on the client board
// (dashboard.html) and in the admin client window (next/clients.html → מצב ושליחות). /api/status answers with the worker's
// own buildDashboard; every other host is refused. No order rule: out of order → a gentle note, never a block.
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
const ilDay = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + d * 864e5));
const wd = s => new Date(s + 'T12:00:00Z').getUTCDay();
const nextWd = (from, want) => { for (let i = 0; i < 14; i++) { const s = ilDay(from + i); if (want(wd(s))) return s; } };
const ev = () => { const r = Array(47).fill(''); r[1] = TOK; r[2] = 'קדושי'; r[3] = '0521234567'; r[5] = 'חתונה'; r[6] = ilDay(80); r[7] = 'כן'; r[31] = 'הכל כלול'; r[34] = 'אלה ודני'; r[36] = '19:30'; r[37] = 'תל אביב'; r[38] = 'אולם'; r[39] = ilDay(30); r[40] = ilDay(40); r[43] = 'כן'; return r; };
const g = i => { const r = Array(47).fill(''); r[2] = 'G' + i; r[3] = 'אורח ' + i; r[4] = '05000000' + (10 + i); r[5] = '1'; r[28] = TOK; return r; };
const raw = { events: { values: [ev()] }, guests: { values: [0, 1, 2, 3].map(g) } };
let SENT = {}, posts = [];
const status = () => ({ ...buildDashboard(TOK, raw, 0, SENT), ok: true });
const EDIT = ['std', 'invite', 'reminder', 'reminder2', 'calls', 'calls_r2', 'calls_r3'];

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
async function ctxFor(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'he-IL' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_tour_dashboard', '1'); localStorage.setItem('ishur_calls_key', 'fixture-key'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch {}
    posts.push({ path: u.pathname, body: b });
    const J = o => route.fulfill({ status: 200, json: o, headers: { 'Access-Control-Allow-Origin': '*' } });
    if (u.pathname === '/api/status') {
      if (b.view === 'biz') return J({ ok: true, events: [{ token: TOK, client: 'אלה קדושי', name: 'החתונה של אלה ודני', occasion: 'חתונה', date: ilDay(80), sum: 379, paid_at: '2026-12-01', paid_ts: '2026-12-01T10:00:00Z', phone: '0521234567', plan: 'הכל כלול', tier: '300', file_uploaded: true, guests: 4, confirmed: 0, declined: 0, undecided: 0, pending: 4 }], subevents: [] });
      return J(status());
    }
    if (u.pathname === '/api/send-date' || u.pathname === '/api/board-move') {
      const key = b.send || b.type, d = String(b.date || '').slice(0, 10);
      if (wd(d) === 6) return J({ ok: false, error: 'shabbat' });
      if (/^calls/.test(key) && wd(d) === 5) return J({ ok: false, error: 'friday-calls' });
      if (key === 'std') SENT.std = { ...SENT.std, rec: { ...SENT.std.rec, date: d } };
      else if (key === 'reminder2') SENT.rem2 = d;
      else if (key === 'calls') SENT.callDate = d;
      else if (/^calls_r/.test(key)) SENT.callRoundDays = { ...(SENT.callRoundDays || {}), [key.slice(-1)]: d };
      else if (key === 'invite' || key === 'w1') raw.events.values[0][39] = d;
      else if (key === 'reminder' || key === 'w2') raw.events.values[0][40] = d;
      return J({ ok: true, send: key, date: d });
    }
    return J({ ok: true });
  });
  return { p, ctx, errs };
}
const reset = () => { SENT = { std: { rec: { on: true, date: ilDay(20) }, count: 0, dead: 0, flag: false, img: base + '/logo.png' }, rem2: ilDay(45) }; posts = []; raw.events.values[0][39] = ilDay(30); raw.events.values[0][40] = ilDay(40); };

/* ── the client board ── */
for (const [w, h] of [[1440, 900], [390, 844]]) {
  console.log(`\nboard ${w}×${h}`);
  reset();
  let o = await ctxFor(w, h);
  await o.p.goto(`${base}/dashboard.html?t=${TOK}`);
  await o.p.waitForSelector('#sends .send', { state: 'attached', timeout: 10000 }).catch(() => {});
  await o.p.evaluate(() => { const t = document.querySelector('#sendsCard .sec-tog'); if (t && t.getAttribute('aria-expanded') === 'false') t.click(); });
  await o.p.waitForTimeout(400);
  const rows = await o.p.evaluate(() => { const s = window.__board ? null : null; return Array.from(document.querySelectorAll('#sends .send')).map(r => ({ t: (r.querySelector('.send-t') || {}).textContent || '', btn: !!r.querySelector('.send-edit') })); });
  const want = ['Save the Date', 'ההזמנה ואישור ההגעה', 'תזכורת למתלבטים', 'תזכורת שנייה למתלבטים', 'שיחה טלפונית למתלבטים · סבב 1', 'שיחה טלפונית למתלבטים · סבב 2', 'שיחה טלפונית למתלבטים · סבב 3'];
  for (const t of want) { const r = rows.find(x => x.t === t); ok(r && r.btn, `"${t}": has a date button`, JSON.stringify(r || null)); }
  /* round 2 → a Sunday-to-Thursday day: posts send-date {send:'calls_r2'} */
  const sun = nextWd(50, x => x === 0), fri = nextWd(50, x => x === 5);
  const idx = await o.p.evaluate(() => Array.from(document.querySelectorAll('#sends .send')).findIndex(r => /סבב 2/.test(r.textContent)));
  const pick = async (d) => {
    await o.p.evaluate(i => document.querySelectorAll('#sends .send')[i].querySelector('.send-edit').click(), idx);
    await o.p.waitForSelector('#dpop #dpopIn', { state: 'attached', timeout: 4000 }); await o.p.waitForTimeout(300);
    await o.p.evaluate(d => { const i = document.getElementById('dpopIn'); i.value = d; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('dpopOk').click(); }, d);
    await o.p.waitForTimeout(700);
  };
  posts = []; await pick(fri);
  ok(!posts.some(x => x.path === '/api/send-date') && /שישי/.test(await o.p.$eval('#dpopErr', e => e.textContent)), 'a Friday for a call round is refused on the page');
  await o.p.keyboard.press('Escape'); await o.p.waitForTimeout(200);
  posts = []; await pick(sun);
  const pr = posts.find(x => x.path === '/api/send-date');
  ok(pr && pr.body.send === 'calls_r2' && pr.body.date === sun, 'round 2 saves through send-date {send:calls_r2}', JSON.stringify(pr && pr.body));
  await o.p.evaluate(() => window.dispatchEvent(new Event('ishur:fresh'))); await o.p.waitForTimeout(900);
  const seen = await o.p.evaluate(() => Array.from(document.querySelectorAll('#sends .send')).map(r => (r.querySelector('.send-t') || {}).textContent + '=' + ((r.querySelector('.send-w') || {}).textContent || '')));
  ok(await o.p.evaluate(() => !!document.getElementById('orderNote')) === false, 'in order: no note ' + JSON.stringify(seen), JSON.stringify(status().sends.map(x => x.key + ':' + x.date)));
  /* out of order: the second reminder before the first → saved, a gentle note, no block */
  ok(o.errs.length === 0, 'board: no script errors', o.errs.join(' | ').slice(0, 300));
  await o.ctx.close();
  SENT.rem2 = ilDay(35);
  o = await ctxFor(w, h);
  await o.p.goto(`${base}/dashboard.html?t=${TOK}`);
  await o.p.waitForSelector('#sends .send', { state: 'attached', timeout: 10000 }); await o.p.waitForTimeout(800);
  const note = await o.p.evaluate(() => (document.getElementById('orderNote') || {}).textContent || '');
  ok(/לא בסדר הרגיל/.test(note), 'out of order → a gentle note on the board', note + JSON.stringify(await o.p.evaluate(() => Array.from(document.querySelectorAll('#sends .send .send-w')).map(x => x.textContent))));
  ok(o.errs.length === 0, 'board: no script errors', o.errs.join(' | ').slice(0, 300));
  await o.ctx.close();
}

/* ── the admin client window ── */
console.log('\nadmin 1440×900');
reset();
let a = await ctxFor(1440, 900);
await a.p.goto(`${base}/next/clients.html`);
await a.p.waitForSelector(`#list .cr[data-t="${TOK}"]`, { timeout: 15000 });
await a.p.click(`#list .cr[data-t="${TOK}"] [data-go=manage]`).catch(async () => a.p.click(`#list .cr[data-t="${TOK}"] .c-n`));
await a.p.waitForSelector('#pop .pop'); await a.p.waitForTimeout(400);
await a.p.evaluate(() => { const b = document.querySelector('#pop [data-mgcat="state"]'); if (b) b.click(); });
await a.p.waitForSelector('#popSum table.sends', { timeout: 10000 }).catch(() => {});
await a.p.waitForTimeout(400);
const arows = await a.p.$$eval('#popSum table.sends tr', trs => trs.map(tr => ({ t: tr.cells[0].textContent, inp: !!tr.querySelector('input[type=date][data-move]'), mv: (tr.querySelector('[data-move]') || {}).dataset ? tr.querySelector('[data-move]') && tr.querySelector('[data-move]').dataset.move : '' })));
for (const [t, mv] of [['Save the Date', 'std'], ['תזכורת שנייה למתלבטים', 'reminder2'], ['שיחה טלפונית למתלבטים · סבב 2', 'calls_r2'], ['שיחה טלפונית למתלבטים · סבב 3', 'calls_r3'], ['שיחה טלפונית למתלבטים · סבב 1', 'calls']]) {
  const r = arows.find(x => x.t === t); ok(r && r.inp && r.mv === mv, `admin "${t}": a date field (${mv})`, JSON.stringify(r || null));
}
const sun = nextWd(52, x => x === 0);
posts = []; SENT.rem2 = ilDay(35);   /* the reload after the save shows the second reminder before the first */
await a.p.evaluate(({ d }) => { const i = document.querySelector('#popSum [data-move="calls_r3"]'); i.value = d; i.dispatchEvent(new Event('change', { bubbles: true })); }, { d: sun });
await a.p.waitForTimeout(400);
const okB = await a.p.$('.ux-dlg.on button.ok'); if (okB) await okB.click();
await a.p.waitForTimeout(800);
const bm = posts.find(x => x.path === '/api/board-move');
ok(bm && bm.body.type === 'calls_r3' && bm.body.date === sun, 'admin: round 3 saves through board-move {type:calls_r3}', JSON.stringify(bm && bm.body));

ok(/לא בסדר הרגיל/.test(await a.p.$eval('#popSum', b => b.textContent)), 'admin: out of order → a gentle note');
ok(a.errs.length === 0, 'admin: no script errors', a.errs.join(' | ').slice(0, 300));
await a.ctx.close();
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} passed${fail ? ' · ' + fail + ' FAILED' : ''}`);
process.exit(fail ? 1 : 0);
