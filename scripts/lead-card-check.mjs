#!/usr/bin/env node
/* 07/12/2026 Richard, the lead card batch: "מתי לחייג" presets + our time control, the side switch "עדכונים | תסריט שיחה"
   with the yellow reading marker, "מחיר העסקה" (catalog, special price, back to the catalog), the quick outcomes on the
   title line, name/phone edited in place, "הפוך ללקוח" (managers only, prefilled popup), the owners manager allows reorder.
   Stubs every /api/* call and records what the page posts. CHECK_BASE=https://staging.ishur.io runs it on staging;
   SHOTS=<dir> keeps screenshots. */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = process.cwd();
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = process.env.CHECK_BASE || ('http://127.0.0.1:' + server.address().port), SHOTS = process.env.SHOTS || '';
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const b = await chromium.launch({ channel: 'chrome' });
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };
const LEAD = (price) => ({ id: 'm01', item_id: '01', name: 'בדיקה', phone: '972500000101', event: 'חתונה', guests: 200, visits: 1, status: 'חדש', owner: 'נועה', next: '', notes: 'הערה ישנה', price, group: 'לידים', created_at: '2026-12-06T08:00:00Z', first_at: '2026-12-06', touch_at: '2026-12-06T08:00:00Z' });
const PB = { script: '# פתיחה\n"שלום, מדברת מאישור"\n\n"מה התאריך?"', branches: '', objections: '"יקר" → "יש חבילה בסיס"', close: '', notes: {}, links: [] };

async function open({ manager = true, price = null } = {}) {
  const BOARD = { ok: true, monday: 'ok', cursor: 1, synced_at: '2026-12-06T08:00:00Z', statuses: ['חדש', 'לא ענה', 'סגר'], owners: ['ריצארד', 'נועה', 'שלו'],
    colors: { status: {}, owner: {} }, items: [LEAD(price)] };
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'fixture-shared-key'); localStorage.removeItem('ishur_lu_side'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = [], posts = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === new URL(BASE).origin && !u.pathname.startsWith('/api/')) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    let j = {}; try { j = JSON.parse(route.request().postData() || '{}'); } catch (e) {} posts.push({ path: u.pathname, j, method: route.request().method() });
    if (u.pathname === '/api/crm/leads/board') return route.fulfill({ json: BOARD });
    if (u.pathname === '/api/admin/invoices') return route.fulfill(manager ? { json: { ok: true, owner: true, manager: true, map: {} } } : { status: 403, json: { ok: false, error: 'manager-only' } });
    if (u.pathname === '/api/playbook') return route.fulfill({ json: { ok: true, playbook: PB } });
    if (u.pathname === '/api/leads-monday' && j.labels === 'get') return route.fulfill({ json: { ok: true, revision: 'R9', palette: { stuck_red: '#df2f4a', done_green: '#00c875', explosive: '#c4c4c4' }, labels: [{ id: 1, label: 'ריצארד', color: 'stuck_red' }, { id: 2, label: 'נועה', color: 'done_green' }, { id: 3, label: 'שלו', color: 'explosive' }] } });
    if (u.pathname === '/api/admin/manual-client') return route.fulfill({ json: { ok: true, token: 't', total: 279, board: 'https://ishur.io/dashboard.html?t=t', lead: { linked: true, closed: true } } });
    if (/^\/api\/crm\/leads\/m01$/.test(u.pathname) && route.request().method() === 'POST') return route.fulfill({ json: { ok: true, lead: { ...BOARD.items[0], ...(j.fields || {}) } } });
    if (/^\/api\/crm\/leads\/m01$/.test(u.pathname)) return route.fulfill({ json: { ok: true, lead: BOARD.items[0], notes: [], activities: [], facts: { records: 200, pkg: 'פרמיום', event: 'חתונה', event_date: '2027-03-01' } } });
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true, items: [], rows: [], updates: [] } }); });
  await p.goto(BASE + '/next/leads.html'); await p.waitForTimeout(1200);
  await p.locator('.lead[data-p="m01"] [data-tog]').first().click(); await p.waitForTimeout(900);
  return { p, ctx, errs, posts };
}

/* 1. manager, no saved price */
{ const { p, ctx, errs, posts } = await open({ manager: true, price: null });
  /* quick outcomes on the title line */
  const tt = await p.evaluate(() => { const t = document.querySelector('#luF .ttl'), q = t && t.querySelector('.lu-quick'); const a = t.querySelector('.lu-ttlt').getBoundingClientRect(), r = q && q.getBoundingClientRect(); return { inTitle: !!q, sameRow: q ? Math.abs(a.top + a.height / 2 - (r.top + r.height / 2)) < 12 : false, titleRight: q ? a.left > r.left : false, own: document.querySelectorAll('#luF > .lu-quick').length, h: q ? [...q.querySelectorAll('button')].map(x => x.getBoundingClientRect().height) : [] }; });
  ok('quick: on the "עדכון חדש" line, title on the right, buttons on the left, no row of their own', tt.inTitle && tt.sameRow && tt.titleRight && tt.own === 0, JSON.stringify(tt));
  ok('quick: 34px on desktop (07/12 coordinator: smaller there, 44px stays on a phone)', tt.h.length === 2 && tt.h.every(h => h >= 34), JSON.stringify(tt.h));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/card-1440.png` });
  /* price: catalog 200 · פרמיום, compact, ₪ inside, nothing written on render */
  const pr = p.locator('#luS .lu-prin');
  ok('price: filled from the catalog (200 פרמיום = 279)', (await pr.inputValue()) === '279', await pr.inputValue());
  const bx = await pr.boundingBox(); ok('price: compact ~110×36, 14px', bx && Math.abs(bx.width - 110) <= 2 && Math.abs(bx.height - 36) <= 2 && (await pr.evaluate(e => getComputedStyle(e).fontSize)) === '14px', JSON.stringify(bx));
  ok('price: ₪ inside the field', await p.locator('#luS .lu-pr .lu-cur').isVisible());
  ok('price: nothing saved on render', !posts.some(x => /crm\/leads\/m01$/.test(x.path) && x.method === 'POST'));
  await pr.click(); await pr.press('Tab'); await p.waitForTimeout(200);
  ok('price: a blur without a change saves nothing', !posts.some(x => /crm\/leads\/m01$/.test(x.path) && x.method === 'POST'));
  await pr.fill('250'); await pr.press('Enter'); await pr.blur(); await p.waitForTimeout(400);
  const sv = posts.filter(x => /crm\/leads\/m01$/.test(x.path) && x.method === 'POST').at(-1);
  ok('price: an override posts the price with the catalog for the server log', sv && sv.j.fields.price === 250 && sv.j.price_log && sv.j.price_log.catalog === 279, JSON.stringify(sv && sv.j));
  await p.waitForTimeout(300);
  ok('price: "מחיר מיוחד" marker and the way back', await p.locator('#luS .lu-spc').isVisible() && await p.locator('#luS [data-prback]').isVisible());
  await p.locator('#luS [data-prback]').click(); await p.waitForTimeout(400);
  const rb = posts.filter(x => /crm\/leads\/m01$/.test(x.path) && x.method === 'POST').at(-1);
  ok('price: back to the catalog posts a restore', rb && rb.j.fields.price === 279 && rb.j.price_log && rb.j.price_log.restore === true, JSON.stringify(rb && rb.j));
  /* side switch + script + marker */
  ok('side: "עדכונים" is the default', (await p.locator('[data-sidesw="feed"]').getAttribute('aria-selected')) === 'true' && await p.locator('#luFeed').isVisible());
  await p.locator('[data-sidesw="script"]').click(); await p.waitForTimeout(500);
  ok('side: the script shows from /api/playbook (the same source as the "תסריט שיחה" page)', await p.locator('#luScript').isVisible() && /שלום, מדברת מאישור/.test(await p.locator('#luScript').innerText()) && !(await p.locator('#luFeed').isVisible()));
  ok('side: the choice is remembered', (await p.evaluate(() => localStorage.getItem('ishur_lu_side'))) === 'script');
  const para = p.locator('#luScript .pbs-p').nth(1); await para.hover(); await p.waitForTimeout(250);
  const bg = await para.evaluate(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).borderTopLeftRadius]);
  ok('marker: hover = soft yellow, radius 6px', bg[0] === 'rgba(255, 221, 87, 0.45)' && bg[1] === '6px', JSON.stringify(bg));
  await para.click(); await p.locator('#luScript .pbs-p').nth(0).hover(); await p.waitForTimeout(200);
  ok('marker: a click pins it (the hover elsewhere does not move it)', await para.evaluate(e => e.classList.contains('pin') && e.classList.contains('hl')) && !(await p.locator('#luScript .pbs-p').nth(0).evaluate(e => e.classList.contains('hl'))));
  await para.click(); await p.waitForTimeout(100);
  ok('marker: a second click unpins', !(await para.evaluate(e => e.classList.contains('pin'))));
  ok('marker: only on the script (feed and form have none)', (await p.locator('#luF .hl, #luFeed .hl').count()) === 0);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/card-script-1440.png` });
  ok('side: drag wall still there', (await p.locator('#luSplit').count()) === 1);
  /* "מתי לחייג" presets in the update form */
  await p.locator('#luF textarea[data-c="note"]').click(); await p.waitForTimeout(200);
  await p.locator('#luF input[data-c="next"] + .im-btn, #luF .im-btn.im-date').first().click(); await p.waitForTimeout(300);
  const pop = p.locator('.im-pop.in');
  const chips = await pop.locator('.im-pre button').allInnerTexts();
  ok('presets: five chips above the calendar', chips.join('|') === 'היום|מחר|עוד שבוע|עוד חודש|עוד חודשיים', chips.join('|'));
  ok('presets: no native time input; hour + minute selects ≥44px', (await pop.locator('input[type=time]').count()) === 0 && (await pop.locator('select[data-th]').evaluate(e => e.getBoundingClientRect().height)) >= 44 && (await pop.locator('select[data-tmm] option').allInnerTexts()).join(',') === '--,00,15,30,45');
  ok('presets: no second "היום" at the bottom, "ללא תאריך" kept', (await pop.locator('[data-today]').count()) === 0 && (await pop.locator('[data-clear]').count()) === 1);
  const nBefore = posts.length;
  await pop.locator('.im-pre button', { hasText: 'מחר' }).click(); await p.waitForTimeout(200);
  const want = await p.evaluate(() => window.IshurWhen.preset('tomorrow', new Date()));
  ok('presets: "מחר" fills the date and 10:00, saves nothing', (await pop.locator('select[data-th]').inputValue()) === '10' && (await pop.locator('select[data-tmm]').inputValue()) === '00' && (await pop.locator('.im-d.cur').getAttribute('data-d')) === want.slice(0, 10) && posts.length === nBefore, want);
  await pop.locator('select[data-th]').selectOption('12'); await pop.locator('[data-ok]').click(); await p.waitForTimeout(200);
  ok('presets: editable, then שמירה puts the value in the field', (await p.locator('#luF input[data-c="next"]').inputValue()) === want.slice(0, 10) + 'T12:00');
  /* name / phone in place */
  await p.locator('#luH [data-hedit="name"]').click(); await p.waitForTimeout(150);
  const ni = p.locator('#luH .lu-hin'); ok('name: becomes an input in the same place, no popup', (await ni.count()) === 1 && (await p.locator('.ic-dlg').count()) === 0);
  await ni.fill('בדיקה חדשה'); await ni.press('Escape'); await p.waitForTimeout(200);
  ok('name: Escape cancels (nothing posted, the card stays open)', !posts.some(x => x.method === 'POST' && x.j.fields && x.j.fields.name) && await p.locator('#lup').isVisible() && /בדיקה/.test(await p.locator('#luH [data-hedit="name"]').innerText()));
  await p.locator('#luH [data-hedit="name"]').click(); await p.locator('#luH .lu-hin').fill('בדיקה לוי'); await p.locator('#luH .lu-hin').press('Enter'); await p.waitForTimeout(300);
  ok('name: Enter saves through the lead edit', posts.some(x => x.method === 'POST' && /crm\/leads\/m01$/.test(x.path) && x.j.fields.name === 'בדיקה לוי'));
  await p.locator('#luH [data-hedit="phone"]').click(); await p.locator('#luH .lu-hin').fill('03-5551234'); await p.locator('#luH .lu-hin').press('Enter'); await p.waitForTimeout(200);
  ok('phone: not a mobile → inline error, nothing saved', /נייד ישראלי/.test(await p.locator('#luHerr').innerText()) && !posts.some(x => x.j.fields && x.j.fields.phone));
  await p.locator('#luH .lu-hin').fill('052-555-1234'); await p.locator('#luH .lu-hin').blur(); await p.waitForTimeout(300);
  ok('phone: blur saves the mobile (972…)', posts.some(x => x.j.fields && x.j.fields.phone === '972525551234'));
  /* "הפוך ללקוח" */
  const toc = p.locator('#luA [data-toclient]'); ok('convert: button shown to a manager', await toc.isVisible());
  await toc.click(); await p.waitForTimeout(400);
  const dlg = p.locator('.ic-dlg').last();
  const hdrName = (await p.locator('#luH [data-hedit="name"]').innerText()).trim();   /* the stub answers each save with its own copy, so the name is whatever the card shows now */
  const v = await dlg.evaluate(d => ({ name: d.querySelector('input[type=text]').value, phone: d.querySelector('input[type=tel]').value, rec: d.querySelector('select[aria-label="רשומות"]').value, plan: d.querySelector('select[aria-label="חבילה"]').value, total: d.querySelector('input[name=total]').value, info: (d.querySelector('[data-lead-info]') || {}).innerText || '' }));
  ok('convert: prefilled from the lead (name, phone, records, package, deal price, event, owner, notes)', v.name === hdrName && /052/.test(v.phone) && v.rec === '200' && v.plan === 'pro' && v.total === '279' && /חתונה/.test(v.info) && /נועה/.test(v.info) && /הערה ישנה/.test(v.info), JSON.stringify(v));
  await dlg.getByRole('radio', { name: 'ביט' }).click(); await dlg.getByRole('button', { name: 'פתיחת לקוח' }).click(); await p.waitForTimeout(400);
  const mc = posts.find(x => x.path === '/api/admin/manual-client');
  ok('convert: posts the same manual-client call with the lead id and event', mc && mc.j.lead_id === 'm01' && mc.j.occasion === 'חתונה' && mc.j.event_date === '2027-03-01' && mc.j.total === '279', JSON.stringify(mc && mc.j));
  ok('convert: says the lead was closed', /הליד סומן סגר/.test(await dlg.innerText()));
  await dlg.getByRole('button', { name: 'סגירה' }).click().catch(() => {});
  ok('no page errors', !errs.length, errs.join(' | ')); await ctx.close(); }

/* 2. not a manager: no convert button */
{ const { p, ctx, errs } = await open({ manager: false });
  ok('convert: hidden for a non-manager', (await p.locator('#luA [data-toclient]').count()) === 0);
  ok('no page errors (non-manager)', !errs.length, errs.join(' | ')); await ctx.close(); }

/* 3. a saved price different from the catalog shows "מחיר מיוחד" with no new log */
{ const { p, ctx, posts } = await open({ price: 300 });
  ok('special: a saved 300 vs catalog 279 → marker, value kept, nothing posted', (await p.locator('#luS .lu-prin').inputValue()) === '300' && await p.locator('#luS .lu-spc').isVisible() && !posts.some(x => /crm\/leads\/m01$/.test(x.path) && x.method === 'POST'));
  /* owners manager: the drag handle is there for owners too */
  await p.evaluate(() => { const s = document.querySelector('#luA .ow-p'); s.dispatchEvent(new CustomEvent('im:foot', { bubbles: true })); }); await p.waitForTimeout(500);
  const od = p.locator('.ic-dlg').last();
  ok('owners: the colours dialog shows a drag handle per owner, names read-only', (await od.locator('ol li').count()) === 3 && (await od.locator('ol li [draggable], ol li .lm-h, ol li button[aria-label*="גרירה"], ol li [data-h]').count()) >= 3 && (await od.locator('ol input[readonly]').count()) === 3, await od.innerText().catch(() => ''));
  await ctx.close(); }

await b.close(); server.close();
const bad = res.filter(x => !x).length; console.log(`\n${res.length - bad}/${res.length} passed`); process.exit(bad ? 1 : 0);
