#!/usr/bin/env node
/* 07/12/2026 Richard: the desktop lead card's header: the lead facts and the "מחיר העסקה" box on ONE line, nothing cut off.
   1440 and 1280 wide, a lead with every fact filled. Stubs every /api/* call. CHECK_BASE=https://staging.ishur.io runs it on staging; SHOTS=<dir> keeps shots. */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = process.cwd();
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = process.env.CHECK_BASE || ('http://127.0.0.1:' + server.address().port), SHOTS = process.env.SHOTS || '';
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const b = await chromium.launch({ channel: 'chrome' });
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };
const LEAD = { id: 'm01', item_id: '01', name: 'אורית בן חיים לוי', phone: '972500000101', event: 'בר מצווה', guests: 350, visits: 3, status: 'חדש', owner: 'נועה', next: '2026-12-09T10:00', notes: '', price: 1490, package: 'עד 400', stage: 'InitiateCheckout · 600', source: 'fb / paid', email: 'orit.benhaim@example.com', group: 'לידים', created_at: '2026-12-06T08:00:00Z', first_at: '2026-12-06', touch_at: '2026-12-06T08:00:00Z' };
const FACTS = { records: 400, guests: 350, pkg: 'הכל כלול + 2 דיילות', event: 'בר מצווה', event_date: '2027-03-01', calls: 'כן' };
for (const w of [1440, 1280]) for (const theme of ['light', 'dark']) {
  const BOARD = { ok: true, monday: 'ok', cursor: 1, synced_at: '2026-12-06T08:00:00Z', statuses: ['חדש', 'לא ענה', 'סגר'], owners: ['ריצארד', 'נועה'], colors: { status: {}, owner: {} }, items: [LEAD] };
  const ctx = await b.newContext({ viewport: { width: w, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript((t) => { try { localStorage.setItem('ishur_calls_key', 'fixture-shared-key'); localStorage.setItem('ishur_theme', t); } catch (e) {} }, theme);
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === new URL(BASE).origin && !u.pathname.startsWith('/api/')) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    if (u.pathname === '/api/crm/leads/board') return route.fulfill({ json: BOARD });
    if (u.pathname === '/api/admin/invoices') return route.fulfill({ json: { ok: true, owner: true, manager: true, map: {} } });
    if (/^\/api\/crm\/leads\/m01$/.test(u.pathname)) return route.fulfill({ json: { ok: true, lead: LEAD, notes: [], activities: [], facts: FACTS } });
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true, items: [], rows: [], updates: [] } }); });
  await p.goto(BASE + '/next/leads.html'); await p.waitForTimeout(1300);
  await p.locator('.lead[data-p="m01"] [data-tog]').first().click(); await p.waitForTimeout(1200);
  const m = await p.evaluate(() => {
    const strip = document.querySelector('#luIn .lu-strip'); if (!strip) return null;
    const items = [...strip.querySelectorAll('.lu-kv .kt')].filter(e => e.offsetParent);
    const rs = items.map(e => { const r = e.getBoundingClientRect(); return { t: e.querySelector('dt').textContent, top: Math.round(r.top), bot: Math.round(r.bottom), mid: Math.round(r.top + r.height / 2), l: Math.round(r.left), r: Math.round(r.right) }; });
    const pr = strip.querySelector('.kt.ed'), sr = strip.getBoundingClientRect(), card = document.querySelector('#luIn').getBoundingClientRect();
    /* a fact may sit past the strip's edge only inside the sideways-scrolling facts row (clipped by it, never drawn over the buttons) */
    const kv0 = strip.querySelector(".lu-kv.tiles:not(.lu-edit)"); const kvBox = strip.querySelector('.lu-kv.tiles:not(.lu-edit)').getBoundingClientRect();
    const clipped = (kvBox.left < card.left || kvBox.right > card.right) ? ["facts row outside the card"] : rs.filter(x => (x.l < kvBox.left - 1 || x.r > kvBox.right + 1) && !(kv0.scrollWidth > kv0.clientWidth)).map(x => x);
    /* facts past the row edge are inside the sideways scroll (the row clips them); reachable by scrolling */
    const prR = pr.getBoundingClientRect(), prCut = prR.left < sr.left - 1 || prR.right > sr.right + 1;
    const btns = [...document.querySelectorAll('#luIn .lu-nav button, #luIn [data-luclose]')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect());
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const overBtn = btns.some(bb => hit(bb, sr) || hit(bb, kvBox)) || btns.length === 0;
    const over = [...strip.querySelectorAll('dd')].filter(d => d.scrollWidth > d.clientWidth + 1).map(d => d.textContent.slice(0, 20));
    const kv = strip.querySelector('.lu-kv.tiles:not(.lu-edit)'), scrolls = kv.scrollWidth > kv.clientWidth;
    const inp = strip.querySelector('.lu-prin'), cur = strip.querySelector('.lu-cur'), ir = inp.getBoundingClientRect(), cr = cur.getBoundingClientRect();
    const cs = getComputedStyle(inp), padR = parseFloat(cs.paddingRight);
    const shekelClear = cr.left >= ir.right - padR - 1;
    return { n: rs.length, price: !!pr && !!pr.offsetParent, spread: Math.max(...rs.map(x => x.mid)) - Math.min(...rs.map(x => x.mid)), clipped: clipped.map(x => x.t || x), over, prCut, overBtn, nbtn: btns.length, scrolls, shekelClear, rs };
  });
  ok(`${w} ${theme}: header strip found, price box in it`, m && m.price && m.n >= 6, m && m.n);
  ok(`${w} ${theme}: facts + price on one line`, m && m.spread <= 4, m && JSON.stringify(m.rs.map(x => x.t + '@' + x.mid)));
  ok(`${w} ${theme}: price box whole, no fact outside the card, the arrows / X not covered`, m && !m.prCut && !m.clipped.length && !m.over.length && !m.overBtn, m && JSON.stringify({ prCut: m.prCut, clipped: m.clipped, over: m.over, overBtn: m.overBtn, nbtn: m.nbtn, scrolls: m.scrolls }));
  ok(`${w} ${theme}: ₪ does not cover the number`, m && m.shekelClear);
  ok(`${w} ${theme}: no page errors`, !errs.length, errs.join(' | '));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/card-header-${w}-${theme}.png` });
  await ctx.close();
}
await b.close(); server.close();
const bad = res.filter(x => !x).length; console.log(`\n${res.length - bad}/${res.length} ok`); process.exit(bad ? 1 : 0);
