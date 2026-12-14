// PW_PATH=…/playwright/index.mjs node scripts/seating-walkin-check.mjs
// 14/12 the seating screen on the event day: a tap marks who arrived, and a guest who is not on the list is added without a phone, with a table.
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
const gRow = i => { const r = Array(47).fill(''); r[2] = 'G-aaaaaaaa-' + (i + 1); r[3] = G[i][0]; r[4] = '052000000' + i; r[5] = '1'; r[13] = G[i][2] ? String(G[i][2]) : ''; r[15] = G[i][1]; r[28] = T; if (i < 2) r[30] = '7'; return r; };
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
  else if (u.pathname === '/api/seatplan') j = { ok: true, tables: [{ name: '7', shape: 'round', x: 60, y: 80, w: 120, h: 120 }], groups: {}, items: [], splits: {} };
  else if (u.pathname === '/api/checkin' && b.list) j = { ok: true, arrived: { ...ARR } };
  else if (u.pathname === '/api/checkin') { if (b.arrived) ARR[b.guest_id] = b.arrived; else delete ARR[b.guest_id]; j = { ok: true, guest_id: b.guest_id, arrived: b.arrived }; }
  else if (u.pathname === '/api/guest-add' && b.walkin) { ARR['G-aaaaaaaa-9'] = b.party; j = { ok: true, walkin: true, guest_id: 'G-aaaaaaaa-9', name: b.name, party: b.party, table: b.table, table_saved: true }; }
  else if (u.pathname === '/api/guest-add') j = { ok: true, used: 0, left: 10, limit: 10, tier: { cap: 0, used: 0, left: 0 } };
  return route.fulfill({ status: 200, json: j, headers: { 'Access-Control-Allow-Origin': '*' } });
});
await p.addInitScript(() => { try { localStorage.setItem('ishur_seat_guide', '1'); localStorage.setItem('ishur_seat_view', 'guests'); } catch (e) {} });
await p.goto(base + '/seating.html?t=' + T); await p.waitForSelector('#list .g[data-id]', { timeout: 15000 });
await p.evaluate(() => { const r = document.querySelector('#viewSeg input[value="guests"]'); if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); } });
ok(await p.locator('#list .ck').count() === 3, 'every guest row has an arrival button', String(await p.locator('#list .ck').count()));
await p.locator('#list .g[data-id="G-aaaaaaaa-2"] .ck').click(); await p.waitForTimeout(400);
const c1 = calls.filter(c => c.path === '/api/checkin' && !c.body.list).pop();
ok(c1 && c1.body.guest_id === 'G-aaaaaaaa-2' && c1.body.arrived === 3, 'a tap posts the arrival with the party size', JSON.stringify(c1 && c1.body));
ok((await p.locator('#list .g[data-id="G-aaaaaaaa-2"] .ck').textContent()).includes('✓ 3'), 'the row shows ✓ 3');
ok(await p.locator('#wkAdd').isVisible(), 'the add-guest button shows on the event day');
await p.fill('#q', 'סבתא חדשה'); await p.waitForTimeout(300);
ok((await p.locator('#wkAdd').textContent()).includes('סבתא חדשה'), 'a search with no result offers to add that name', await p.locator('#wkAdd').textContent());
await p.locator('#wkAdd').click(); await p.waitForSelector('#wkName');
ok(await p.inputValue('#wkName') === 'סבתא חדשה', 'the dialog opens with the searched name');
await p.fill('#wkParty', '2'); await p.fill('#wkTable', '7'); await p.locator('#wkSave').click(); await p.waitForTimeout(600);
const c2 = calls.filter(c => c.path === '/api/guest-add').pop();
ok(c2 && c2.body.walkin === true && c2.body.name === 'סבתא חדשה' && c2.body.party === 2 && c2.body.table === '7' && !('phone' in c2.body), 'the request is a walk-in with name, 2, table 7 and no phone', JSON.stringify(c2 && c2.body));
const row = p.locator('#list .g[data-id="G-aaaaaaaa-9"]');
ok(await row.count() === 1, 'the new guest is in the list');
ok(await row.count() === 1 && (await row.textContent()).includes('✓ 2') && (await row.locator('.at').textContent()).trim() === '7', 'the new guest shows ✓ 2 and table 7');
// the hall view on a wide screen: the card beside a table
const p2 = await ctx.newPage(); await p2.setViewportSize({ width: 1400, height: 900 }); p2.on('pageerror', e => errs.push(String(e)));
await p2.addInitScript(() => { try { localStorage.setItem('ishur_seat_guide', '1'); localStorage.setItem('ishur_seat_view', 'canvas'); } catch (e) {} });
await p2.goto(base + '/seating.html?t=' + T); await p2.waitForSelector('.tbl', { timeout: 15000 });
const seatCls = async () => p2.evaluate(() => { const t = [...document.querySelectorAll('.tbl')].find(x => x.querySelector('.tn').textContent.trim() === '7'); return { on: t.querySelectorAll('.seat.on').length, wait: t.querySelectorAll('.seat.wait').length, closed: t.classList.contains('closed') }; });
let sc = await seatCls();
ok(sc.on === 3 && sc.wait === 2 && !sc.closed, 'seats: the 3 who arrived are full dots, the 2 still awaited are rings (table 7 holds 2 + 3)', JSON.stringify(sc));
await p2.evaluate(() => { const t = [...document.querySelectorAll('.tbl')].find(x => x.querySelector('.tn').textContent.trim() === '7'); const r = t.getBoundingClientRect(); const o = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1, pointerType: 'mouse', button: 0 }; t.dispatchEvent(new PointerEvent('pointerdown', o)); document.dispatchEvent(new PointerEvent('pointerup', o)); });
await p2.waitForSelector('.pop .pck', { timeout: 5000 });
ok(await p2.locator('.pop .pck').count() >= 2, 'the card beside the table has an arrival button per guest', String(await p2.locator('.pop .pck').count()));
await p2.locator('.pop #pClose').click(); await p2.waitForTimeout(900);
const c3 = calls.filter(c => c.path === '/api/checkin' && !c.body.list && c.body.guest_id === 'G-aaaaaaaa-1').pop();
ok(c3 && c3.body.arrived === 2, 'closing the table marks the guest who was missing', JSON.stringify(c3 && c3.body));
sc = await seatCls();
ok(sc.closed && sc.wait === 0, 'the table shows as closed and every seat is full', JSON.stringify(sc));
await p2.selectOption('.pop #tkind', 'משפחת כלה'); await p2.waitForTimeout(300);
ok(await p2.evaluate(() => [...document.querySelectorAll('.tbl .tk')].some(x => x.textContent === 'משפחת כלה')), 'the table kind shows on the table');
await p2.waitForTimeout(3500);
const sp = calls.filter(c => c.path === '/api/seatplan' && Array.isArray(c.body.tables)).pop();
ok(sp && sp.body.tables.some(t => t.name === '7' && t.kind === 'משפחת כלה'), 'the kind is saved with the map', JSON.stringify(sp && sp.body.tables.map(t => [t.name, t.kind])));
await p2.locator('.pop #pWalk').click(); await p2.waitForSelector('#wkName');
ok(await p2.inputValue('#wkTable') === '7', 'adding a guest from the card fills this table');
await p2.keyboard.press('Escape');
// event day: a full table still takes a guest, and says it holds more people than seats
await p2.fill('.pop #tcap', '5'); await p2.locator('.pop #tcap').dispatchEvent('change'); await p2.waitForTimeout(200);
await p2.evaluate(() => { const r = document.querySelector('#list .g[data-id="G-aaaaaaaa-3"]'); const b = r.getBoundingClientRect(); const o = { bubbles: true, clientX: b.left + 60, clientY: b.top + b.height / 2, pointerId: 2, pointerType: 'mouse', button: 0 }; r.dispatchEvent(new PointerEvent('pointerdown', o)); document.dispatchEvent(new PointerEvent('pointerup', o)); });
const dlg = await p2.waitForSelector('#stn', { timeout: 4000 }).catch(() => null);
ok(!!dlg, 'a tap on a guest opens the table dialog');
if (dlg) { await p2.fill('#stn', '7'); await p2.keyboard.press('Enter'); await p2.waitForTimeout(400); }
const ov = await p2.evaluate(() => { const t = [...document.querySelectorAll('.tbl')].find(x => x.querySelector('.tn').textContent.trim() === '7'); const r = document.querySelector('#list .g[data-id="G-aaaaaaaa-3"] .at'); return { over: t.classList.contains('over'), tc: t.querySelector('.tc').textContent, at: r ? r.textContent.trim() : '' }; });
ok(ov.at === '7' && ov.over && /\+1/.test(ov.tc), 'on the event day a full table takes one more and shows +1', JSON.stringify(ov));
const z0 = await p2.locator('#zVal').textContent();
await p2.evaluate(() => { const f = document.getElementById('fscroll'), r = f.getBoundingClientRect(); f.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true, clientX: r.left + 200, clientY: r.top + 200 })); });
const z1 = await p2.locator('#zVal').textContent();
ok(parseInt(z1) > parseInt(z0), 'a trackpad pinch zooms the hall', z0 + ' → ' + z1);
const pan = await p2.evaluate(async () => { const f = document.getElementById('fscroll'); f.scrollLeft = 0; f.scrollTop = 0; const r = f.getBoundingClientRect(); const w = document.getElementById('world'); const at = { clientX: r.left + r.width - 80, clientY: r.top + r.height - 80 }; const tgt = document.elementFromPoint(at.clientX, at.clientY); tgt.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, pointerId: 5, ...at })); document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', pointerId: 5, clientX: at.clientX - 300, clientY: at.clientY - 200 })); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 5 })); return { l: f.scrollLeft, t: f.scrollTop, sw: f.scrollWidth, cw: f.clientWidth }; });
ok(pan.sw > pan.cw * 2 && pan.l >= 290 && pan.t >= 190, 'the hall is a wide board and a drag on the empty floor moves it', JSON.stringify(pan));
ok(!errs.length, 'no page errors', errs.join(' | ').slice(0, 300));
await br.close(); server.close();
console.log(fail ? 'FAIL ' + fail : 'PASS'); process.exit(fail ? 1 : 0);
