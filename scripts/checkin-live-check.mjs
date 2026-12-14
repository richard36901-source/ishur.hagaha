// PW_PATH=…/playwright/index.mjs node scripts/checkin-live-check.mjs
// 13/12 the event-day check-in sheet on the client board, in a real browser, every /api/ call answered here:
//   · a mark made on another device shows without a reload (the 5 s poll)
//   · a guest who arrived gets a table box even when they never confirmed
//   · "הוספת אורח שלא ברשימה": no phone, posts walkin, the row appears confirmed + arrived with its table
//   · a search with no result offers to add that name
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const PW = process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const { buildDashboard } = await import(path.join(root, 'worker/dashboard.js'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0; const ok = (c, name, extra = '') => { if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };
const T = 'aaaaaaaa-2222-3333-4444-555555555555';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const ev = Array(47).fill(''); ev[1] = T; ev[2] = 'כהן'; ev[3] = '0521234567'; ev[5] = 'חתונה'; ev[6] = today; ev[7] = 'כן'; ev[31] = 'הכל כלול'; ev[34] = 'נטלי ויוחאי'; ev[39] = '2026-11-20';
const G = [['דנה אישרה', 'מגיע', 2], ['יוסי אישר', 'מגיע', 3], ['רון לא ענה', '', 0]];
const gRow = i => { const r = Array(47).fill(''); r[2] = 'G-aaaaaaaa-' + (i + 1); r[3] = G[i][0]; r[4] = '052000000' + i; r[5] = '1'; r[13] = G[i][2] ? String(G[i][2]) : ''; r[15] = G[i][1]; r[28] = T; return r; };
const ARR = {}; const calls = [];
const status = () => { const s = buildDashboard(T, { events: { values: [ev] }, guests: { values: G.map((_, i) => gRow(i)) } }, 0, { 1: 1 }); s.guests.forEach(g => { g.arrived = ARR[g.id] || 0; }); s.checkin = { enabled: true, hostess: true, event_day: true, arrived_total: 0, arrived_people: 0 }; return s; };
const br = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' })); const ctx = await br.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && /walkin/.test(m.text())) errs.push(m.text()); });
await ctx.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.origin === base) return route.continue();
  if (!u.pathname.startsWith('/api/')) return route.abort();
  let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch {}
  calls.push({ path: u.pathname, body: b });
  let j = { ok: true };
  if (u.pathname === '/api/status') j = status();
  else if (u.pathname === '/api/checkin' && b.list) j = { ok: true, arrived: { ...ARR } };
  else if (u.pathname === '/api/checkin') { if (b.arrived) ARR[b.guest_id] = b.arrived; else delete ARR[b.guest_id]; j = { ok: true, guest_id: b.guest_id, arrived: b.arrived }; }
  else if (u.pathname === '/api/guest-add' && b.walkin) { ARR['G-aaaaaaaa-9'] = b.party; j = { ok: true, walkin: true, guest_id: 'G-aaaaaaaa-9', name: b.name, party: b.party, table: b.table, table_saved: true }; }
  else if (u.pathname === '/api/guest-add') j = { ok: true, used: 0, left: 10, limit: 10, tier: { cap: 0, used: 0, left: 0 } };
  return route.fulfill({ status: 200, json: j, headers: { 'Access-Control-Allow-Origin': '*' } });
});
await p.goto(base + '/dashboard.html?t=' + T); await p.waitForSelector('#rows .row', { timeout: 15000 });
await p.addStyleTag({ content: '.ig-root{display:none!important;pointer-events:none!important}' });   /* the first-visit guide is not under test */
ok(await p.locator('#walkinBtn').count() === 1, 'the add-a-walk-in button is above the list on the event day');
ok(await p.locator('#rows .row', { hasText: 'רון לא ענה' }).locator('.tbl-in').count() === 0, 'a guest who did not confirm and did not arrive has no table box');
/* another device marks רון */
ARR['G-aaaaaaaa-3'] = 2;
const t0 = Date.now();
await p.waitForFunction(() => [...document.querySelectorAll('#rows .row')].some(r => /רון/.test(r.textContent) && /✓ 2/.test(r.textContent)), null, { timeout: 12000 }).catch(() => {});
const ron = p.locator('#rows .row', { hasText: 'רון לא ענה' });
ok(/✓ 2/.test(await ron.textContent()), 'a mark from another device shows without a reload', ((Date.now() - t0) / 1000).toFixed(1) + ' s');
ok(await ron.locator('.tbl-in').count() === 1, 'the guest who arrived now has a table box');
ok(/הגיעו 2 אנשים/.test(await p.locator('#listSum').textContent()), 'the arrived total follows', (await p.locator('#listSum').textContent()).slice(0, 40));
/* search with no result → add that name */
await p.fill('#gsearch', 'משה חדש');
await p.waitForFunction(() => /משה חדש/.test(document.getElementById('walkinBtn').textContent));
ok(true, 'a search with no result offers to add that name', await p.locator('#walkinBtn').textContent());
await p.click('#walkinBtn');
ok(await p.inputValue('#wkName') === 'משה חדש', 'the dialog opens with the searched name');
await p.fill('#wkParty', '3'); await p.fill('#wkTable', '12'); await p.click('#wkSave');
await p.waitForFunction(() => [...document.querySelectorAll('#rows .row')].some(r => /משה חדש/.test(r.textContent)), null, { timeout: 8000 }).catch(() => {});
const w = calls.find(c => c.path === '/api/guest-add' && c.body.walkin);
ok(w && w.body.name === 'משה חדש' && w.body.party === 3 && w.body.table === '12' && !w.body.phone, 'the request is a walk-in: name, 3, table 12, no phone');
const row = p.locator('#rows .row', { hasText: 'משה חדש' });
ok(await row.count() === 1 && /✓ 3/.test(await row.textContent()), 'the new guest is in the list, marked arrived 3');
ok(await row.locator('.tbl-in').inputValue().catch(() => '') === '12', 'with table 12');
await p.waitForTimeout(7000);
ok(await p.locator('#rows .row', { hasText: 'משה חדש' }).count() === 1, 'the next poll keeps the new guest');
ok(!errs.length, 'no page errors', errs.join(' | ').slice(0, 200));
await br.close(); server.close();
console.log(fail ? `\n${fail} FAILED` : '\nall passed'); process.exit(fail ? 1 : 0);
