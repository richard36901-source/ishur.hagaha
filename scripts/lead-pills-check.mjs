#!/usr/bin/env node
/* 07/12 Richard: the lead card's status (update form) and owner are coloured pills with no box; a click opens the same dropdown
   as the row; the owner dropdown ends with "ניהול צבעים", which opens the owner colours manager (saved through /api/leads-monday
   {column:'owner'}). Keyboard: Enter opens, arrows move, Enter picks, Escape closes. Hit area 44px. Stubs every /api/* call.
   CHECK_BASE=https://staging.ishur.io runs it on staging; SHOTS=<dir> keeps screenshots at 1440 and 390. */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = process.cwd();
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = process.env.CHECK_BASE || ('http://127.0.0.1:' + server.address().port), SHOTS = process.env.SHOTS || '';
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const b = await chromium.launch({ channel: 'chrome' });
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };
const L = (id, name, status, owner) => ({ id, name, phone: '9725000001' + id.slice(-2), event: 'חתונה', guests: 200, visits: 1, status, owner, next: '', notes: '', group: 'לידים', created_at: '2026-12-06T08:00:00Z', first_at: '2026-12-06', touch_at: '2026-12-06T08:00:00Z' });
const BOARD = { ok: true, monday: 'ok', cursor: 1, synced_at: '2026-12-06T08:00:00Z', statuses: ['חדש', 'לא ענה', 'סגר'], owners: ['ריצארד', 'נועה', 'שלו'],
  colors: { status: { 'חדש': '#579bfc', 'לא ענה': '#df2f4a', 'סגר': '#00c875' }, owner: { 'ריצארד': '#df2f4a', 'נועה': '#00c875', 'שלו': '#c4c4c4' } }, items: [L('m01', 'בדיקה', 'חדש', 'נועה')] };
const OWN = { ok: true, revision: 'R9', palette: { explosive: '#c4c4c4', stuck_red: '#df2f4a', done_green: '#00c875', purple: '#9d50dd' },
  labels: [{ id: 1, label: 'ריצארד', color: 'stuck_red' }, { id: 2, label: 'נועה', color: 'done_green' }, { id: 3, label: 'שלו', color: 'explosive' }] };
for (const w of [1440, 390]) {
  const ctx = await b.newContext({ viewport: { width: w, height: w > 500 ? 900 : 844 }, locale: 'he-IL' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'fixture-shared-key'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = [], posts = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === new URL(BASE).origin && !u.pathname.startsWith('/api/')) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    let j = {}; try { j = JSON.parse(route.request().postData() || '{}'); } catch (e) {} posts.push({ path: u.pathname, j });
    if (u.pathname === '/api/crm/leads/board') return route.fulfill({ json: BOARD });
    if (u.pathname === '/api/leads-monday' && j.labels) return route.fulfill({ json: j.labels === 'get' ? OWN : { ok: true } });
    if (/^\/api\/crm\/leads\/m01$/.test(u.pathname)) return route.fulfill({ json: { ok: true, lead: { ...BOARD.items[0], ...(j.fields || {}) } } });
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true, items: [], rows: [] } }); });
  await p.goto(BASE + '/next/leads.html'); await p.waitForTimeout(1200);
  /* 07/12 the row's chat bubble opens the card with the WhatsApp chat in it, and the page stays */
  if (w > 500) {
    await p.locator('.lead[data-p="m01"] a[data-chat]').first().click(); await p.waitForTimeout(600);
    ok(`${w}: chat bubble → card with the chat open, no inbox page`, (await p.locator('#lup').isVisible()) && (await p.locator('#luChat iframe').count()) === 1 && /\/next\/leads/.test(p.url()) && !/inbox/.test(p.url()) && !(await p.locator('#luF').isVisible()));
    await p.locator('#luA [data-more]').click(); await p.waitForTimeout(200);
    ok(`${w}: ⋯ menu has no "אינבוקס"`, !/אינבוקס/.test(await p.locator('#luMore').innerText()));
    await p.keyboard.press('Escape'); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  }
  await p.locator('.lead[data-p="m01"] [data-tog]').first().click(); await p.waitForTimeout(500);
  if (w < 500) { await p.locator('.ls-upd:visible, [data-upd]:visible').first().click(); await p.waitForTimeout(500); }   /* on a phone the row opens the sheet; "עדכון" opens the card */
  await p.locator('#luF textarea[data-c="note"]').click(); await p.waitForTimeout(200);   /* the form opens its fields on the first tap */
  const fst = p.locator('#luF .lu-fst .stc'), owc = p.locator('#luA .lu-ow .stc');
  ok(`${w}: no boxed status button left`, (await p.locator('.lu-stbtn').count()) === 0);
  ok(`${w}: form status is a coloured pill`, (await fst.count()) === 1 && (await fst.evaluate(e => getComputedStyle(e).backgroundColor)) === 'rgb(87, 155, 252)');
  ok(`${w}: owner is a coloured pill, no box`, (await owc.count()) === 1 && (await owc.evaluate(e => getComputedStyle(e).backgroundColor)) === 'rgb(0, 200, 117)' && (await p.locator('#luA .lu-ow .im-btn').count()) === 0);
  for (const [n, loc] of [['status', fst], ['owner', owc]]) { const bx = await loc.boundingBox(); ok(`${w}: ${n} hit area ≥44px`, bx && bx.height >= 44 && bx.width >= 44, JSON.stringify(bx)); }
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/pills-${w}.png` });
  /* keyboard on the status pill: Enter opens the row's dropdown, arrow + Enter picks, the pill follows; nothing saved yet */
  await fst.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
  ok(`${w}: Enter opens the status dropdown`, await p.locator('.im-pop.in').isVisible());
  ok(`${w}: status dropdown ends with "ניהול סטטוסים"`, /ניהול סטטוסים/.test(await p.locator('.im-pop.in .im-f').innerText().catch(() => '')));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/status-menu-${w}.png` });
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(`${w}: Escape closes only the dropdown`, (await p.locator('.im-pop.in').count()) === 0 && await p.locator('#lup').isVisible());
  /* the textarea first: after Escape headless Chrome keeps the document focus on <body> until a real click */
  await p.locator('#luF textarea[data-c="note"]').click(); await fst.focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(250);
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok(`${w}: arrow + Enter sets the form status`, (await p.locator('#luF .lu-fst .stc').innerText()).trim() === 'לא ענה');
  ok(`${w}: the form status waits for "שמירת העדכון"`, !posts.some(x => /crm\/leads\/m01(\/call-log)?$/.test(x.path) && (x.j.fields || x.j.status)));
  /* owner: click opens, last row "ניהול צבעים" (reached by arrows) opens the colours manager */
  await owc.click(); await p.waitForTimeout(250);
  ok(`${w}: click opens the owner dropdown`, await p.locator('.im-pop.in').isVisible());
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/owner-menu-${w}.png` });
  await p.keyboard.press('End'); await p.waitForTimeout(50);
  ok(`${w}: End reaches "ניהול צבעים"`, /ניהול צבעים/.test(await p.locator('.im-pop.in .im-o.im-a').innerText()));
  const fb = await p.locator('.im-pop.in .im-f').boundingBox(); ok(`${w}: footer row 44px`, fb && fb.height >= 44, JSON.stringify(fb));
  await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  const dlg = p.locator('.ic-dlg').last();
  ok(`${w}: "ניהול צבעים" opens the owner colours manager`, (await dlg.isVisible()) && /ניהול צבעים/.test(await dlg.innerText()) && posts.some(x => x.path === '/api/leads-monday' && x.j.labels === 'get' && x.j.column === 'owner'));
  ok(`${w}: names read-only, no add`, (await dlg.locator('input[readonly]').count()) === 3);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/owner-colors-${w}.png` });
  await dlg.getByRole('button', { name: 'צבע' }).first().click(); await p.waitForTimeout(150);
  await p.locator('.sm-pal [role=option][aria-label="purple"]').click();
  await dlg.getByRole('button', { name: 'שמירה' }).click(); await p.waitForTimeout(400);
  const sv = posts.find(x => x.j.labels === 'save');
  ok(`${w}: save posts column owner, same names, new colour`, sv && sv.j.column === 'owner' && sv.j.list.map(x => x.label).join() === 'ריצארד,נועה,שלו' && sv.j.list[0].color === 'purple');
  /* owner pick from the card saves at once, like the row */
  await p.keyboard.press('Escape').catch(() => {}); await p.waitForTimeout(300);
  ok(`${w}: no page errors`, !errs.length, errs.join(' | '));
  await ctx.close();
}
await b.close(); server.close();
console.log(`\n${res.filter(Boolean).length}/${res.length} passed`); process.exit(res.every(Boolean) ? 0 : 1);
