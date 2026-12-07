#!/usr/bin/env node
/* 07/12/2026 Richard: the PHONE lead card (the sheet in next/leads.html) matches the desktop card:
   no "ניסינו להשיג" button (the tick beside ממתינה / לא ענה, sent only when ticked + לא ענה), the payment link under "⋯",
   סוג אירוע from a list, מוזמנים / רשומות from the tiers or typed, a pressed button = green icon/border only, targets ≥ 44px.
   390×844, light + dark. Stubs every /api/* call. CHECK_BASE=https://staging.ishur.io runs it on staging; SHOTS=<dir> keeps shots. */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = process.cwd();
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = process.env.CHECK_BASE || ('http://127.0.0.1:' + server.address().port), SHOTS = process.env.SHOTS || '';
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const b = await chromium.launch({ channel: 'chrome' });
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };
const LEAD = { id: 'm01', item_id: '01', name: 'בדיקה', phone: '972500000101', event: 'חתונה', guests: 200, visits: 1, status: 'חדש', owner: 'נועה', next: '', notes: '', price: null, group: 'לידים', created_at: '2026-12-06T08:00:00Z', first_at: '2026-12-06', touch_at: '2026-12-06T08:00:00Z' };

for (const theme of ['light', 'dark']) {
  const BOARD = { ok: true, monday: 'ok', cursor: 1, synced_at: '2026-12-06T08:00:00Z', statuses: ['חדש', 'לא ענה', 'סגר'], owners: ['ריצארד', 'נועה'], colors: { status: {}, owner: {} }, items: [LEAD] };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript((t) => { try { localStorage.setItem('ishur_calls_key', 'fixture-shared-key'); localStorage.setItem('ishur_theme', t); } catch (e) {} }, theme);
  const p = await ctx.newPage(); const errs = [], posts = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === new URL(BASE).origin && !u.pathname.startsWith('/api/')) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    let j = {}; try { j = JSON.parse(route.request().postData() || '{}'); } catch (e) {} posts.push({ path: u.pathname, j, method: route.request().method() });
    if (u.pathname === '/api/crm/leads/board') return route.fulfill({ json: BOARD });
    if (u.pathname === '/api/admin/invoices') return route.fulfill({ json: { ok: true, owner: true, manager: true, map: {} } });
    if (u.pathname === '/api/crm/leads/m01/quick') return route.fulfill({ json: route.request().method() === 'POST' ? { ok: true, na: 1, limit: 10, uid: 'u1' } : { ok: true, na: 0, limit: 10 } });
    if (u.pathname === '/api/crm/leads/m01/tried-reach') return route.fulfill({ json: { ok: true, state: 'sent' } });
    if (u.pathname === '/api/crm/leads/m01/call-log') return route.fulfill({ json: { ok: true, lead: LEAD, facts: { event: 'חתונה', ...(j.facts || {}) } } });
    if (/^\/api\/crm\/leads\/m01$/.test(u.pathname)) return route.fulfill({ json: { ok: true, lead: LEAD, notes: [], activities: [], facts: { event: 'חתונה', guests: 200 } } });
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true, items: [], rows: [], updates: [] } }); });
  await p.goto(BASE + '/next/leads.html'); await p.waitForTimeout(1300);
  await p.locator('.lead[data-p="m01"] .n').first().click(); await p.waitForTimeout(900);
  const sh = p.locator('#lsIn');
  ok(`${theme}: the phone card (sheet) opened`, await sh.isVisible());
  ok(`${theme}: no "ניסינו להשיג" button`, (await sh.locator('[data-reach], .ls-reach').count()) === 0);
  ok(`${theme}: no "תשלום" button in the top row`, (await sh.locator('.ls-q [data-pay]').count()) === 0);
  const tick = sh.locator('.ls-quick .lu-qck'); const qb = sh.locator('.ls-quick [data-quick]');
  ok(`${theme}: the tick + ממתינה + לא ענה`, (await tick.count()) === 1 && (await qb.count()) === 2 && /ניסינו להשיג/.test(await tick.innerText()));
  const sizes = await p.evaluate(() => [...document.querySelectorAll('#lsIn button:not([hidden]), #lsIn a.ic-btn, #lsIn select:not([data-cbfor]), #lsIn input[type=text], #lsIn .lu-qck, #lsIn .lu-cbt')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return { t: (e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 18), h: Math.round(r.height), w: Math.round(r.width) }; }));
  const small = sizes.filter(s => s.h < 44 || s.w < 44);
  ok(`${theme}: every control ≥ 44px`, !small.length, JSON.stringify(small));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/sheet-390-${theme}.png` });
  /* list fields */
  const ev = sh.locator('[data-lsfacts] select[data-c="event"]');
  const opts = await ev.evaluate(s => [...s.options].map(o => o.textContent));
  ok(`${theme}: סוג אירוע is a list`, opts.includes('בר מצווה') && opts.includes('חתונה'), opts.join(','));
  /* through the real picker (assets/menu.js), as a finger would */
  await sh.locator('[data-lsfacts] select[data-c="event"] + .im-btn').click(); await p.waitForTimeout(250);
  await p.locator('.im-o', { hasText: 'בר מצווה' }).first().click(); await p.waitForTimeout(400);
  let cl = posts.filter(x => /call-log$/.test(x.path)).at(-1);
  ok(`${theme}: picking an event type saves it (facts only)`, cl && cl.j.facts && cl.j.facts.event === 'בר מצווה' && !cl.j.note && cl.j.reach === false, JSON.stringify(cl && cl.j));
  const tiers = await sh.locator('[data-lsfacts] select[data-cbfor="guests"]').evaluate(s => [...s.options].map(o => o.value).filter(Boolean));
  ok(`${theme}: מוזמנים offers the tiers`, tiers.join(',') === '50,100,200,300,400,500,600,700,800,900', tiers.join(','));
  await sh.locator('[data-lsfacts] select[data-cbfor="guests"]').locator('xpath=..').click(); await p.waitForTimeout(250);
  await p.locator('.im-o', { hasText: /^\s*300\s*$/ }).first().click(); await p.waitForTimeout(400);
  cl = posts.filter(x => /call-log$/.test(x.path)).at(-1);
  ok(`${theme}: a tier saves מוזמנים`, cl && cl.j.facts && cl.j.facts.guests === 300, JSON.stringify(cl && cl.j.facts));
  const rin = sh.locator('[data-lsfacts] input[data-c="records"]'); await rin.fill('235'); await rin.blur(); await p.waitForTimeout(400);
  cl = posts.filter(x => /call-log$/.test(x.path)).at(-1);
  ok(`${theme}: a typed number saves רשומות`, cl && cl.j.facts && cl.j.facts.records === 235, JSON.stringify(cl && cl.j.facts));
  /* "לא ענה" without the tick: nothing sent; with the tick: tried-reach */
  await sh.locator('.ls-quick [data-quick="לא ענה"]').click(); await p.waitForTimeout(500);
  ok(`${theme}: לא ענה without the tick sends nothing`, posts.some(x => /m01\/quick$/.test(x.path) && x.method === 'POST' && x.j.outcome === 'לא ענה') && !posts.some(x => /tried-reach$/.test(x.path)));
  ok(`${theme}: undo bar in the phone card`, await sh.locator('#luUndo [data-qundo]').isVisible());
  await sh.locator('.ls-quick .lu-qck').click(); await p.waitForTimeout(150);
  ok(`${theme}: the tick turns on`, await sh.locator('.ls-quick input[data-qreach]').isChecked());
  await p.waitForTimeout(400); await sh.locator('.ls-quick [data-quick="ממתינה"]').click(); await p.waitForTimeout(500);
  ok(`${theme}: ממתינה with the tick does not send`, !posts.some(x => /tried-reach$/.test(x.path)));
  await sh.locator('.ls-quick input[data-qreach]').check({ force: true }).catch(() => {}); await p.waitForTimeout(150);
  await sh.locator('.ls-quick [data-quick="לא ענה"]').click(); await p.waitForTimeout(600);
  ok(`${theme}: tick + לא ענה sends "ניסינו להשיג" once`, posts.filter(x => /tried-reach$/.test(x.path)).length === 1);
  /* ⋯ menu: payment link inside, and pressed = green border/icon only */
  const mb = sh.locator('[data-lsmore]'); await mb.click(); await p.waitForTimeout(250);
  const menu = p.locator('#lsMore');
  ok(`${theme}: ⋯ opens the menu with "קישורי סליקה"`, await menu.isVisible() && (await menu.locator('[data-pay]').count()) === 1, await menu.innerText().catch(() => ''));
  const st = await mb.evaluate(e => { const c = getComputedStyle(e), card = getComputedStyle(document.querySelector('#lsIn')).backgroundColor; const pine = getComputedStyle(document.documentElement).getPropertyValue('--pine').trim(); return { bg: c.backgroundColor, card, border: c.borderTopColor, color: c.color, pine }; });
  ok(`${theme}: pressed ⋯ keeps its surface, green border + text`, st.bg === st.card && st.border === st.color && st.border !== 'rgb(0, 0, 0)', JSON.stringify(st));
  const mi = await menu.locator('[role=menuitem]').evaluateAll(a => a.map(e => Math.round(e.getBoundingClientRect().height)));
  ok(`${theme}: menu rows ≥ 44px`, mi.length && mi.every(h => h >= 44), mi.join(','));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/sheet-390-${theme}-menu.png` });
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(`${theme}: Esc closes the menu, the card stays`, !(await menu.count()) && await sh.isVisible());
  await mb.click(); await p.waitForTimeout(200); await p.locator('#lsMore [data-pay]').click(); await p.waitForTimeout(600);
  const hs = await p.evaluate(() => ({ h: location.hash, sheet: !document.getElementById("lsheet").classList.contains("in"), form: !!document.querySelector("#pl-gen [data-in=name]") && document.querySelector("#pl-gen [data-in=name]").value }));
  ok(`${theme}: "קישורי סליקה" opens the pay-link form filled with the lead (nothing sent)`, hs.sheet && hs.form === "בדיקה" && !posts.some(x => /paylink|pay-link|quote|send/.test(x.path) && x.method === "POST" && x.j.texts !== "get"), JSON.stringify(hs) + JSON.stringify(posts.filter(x => /paylink|pay-link|quote/.test(x.path)).map(x => x.path + " " + JSON.stringify(x.j).slice(0, 120))));
  ok(`${theme}: no page errors`, !errs.length, errs.join(' | '));
  await ctx.close();
}
await b.close(); server.close();
const bad = res.filter(x => !x).length; console.log(`\n${res.length - bad}/${res.length} ok`); process.exit(bad ? 1 : 0);
