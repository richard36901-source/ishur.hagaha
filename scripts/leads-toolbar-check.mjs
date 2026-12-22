// node scripts/leads-toolbar-check.mjs [shots-dir]
// 22/12 the leads toolbar (next/leads.html .bar .row2) in a real browser; every /api/ call is answered here, nothing leaves the machine.
// Checks: ONE "סינון" button holds the four filters (each still filters), it shows how many are on, "ניקוי הכל" clears them,
// keyboard access, the search field takes all the free width of its row (1000 and 1440), "רענון ממאנדיי" / "כל העמודות" / "⋯"
// are gone (a saved "all columns" choice falls back), "ניהול סטטוסים" opens from the status control of a lead, the phone layout,
// "תסריטי שיחה" under ניהול, the staff page inside the installed app, no script errors.
// Pass condition: the last line reads "N passed, 0 failed". Fake names only; the screenshots carry a TEST label.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 300) + ']' : '')); };

const STATUSES = ['חדש', 'נשלח פרטים', 'לא ענה', 'שיחה חוזרת', 'סגר', 'לא רלוונטי'];
const COLORS = { status: { 'חדש': '#579BFC', 'נשלח פרטים': '#FDAB3D', 'לא ענה': '#E2445C', 'שיחה חוזרת': '#9D50DD', 'סגר': '#00C875', 'לא רלוונטי': '#C4C4C4' }, owner: { 'עובדת א': '#FF158A', 'עובד ב': '#0086C0' } };
const now = new Date().toISOString();
const mk = (id, name, phone, o = {}) => ({ id, item_id: id.slice(1), name, phone, phone_text: '', event: 'חתונה', guests: 300, visits: 2, stage: 'שלח טופס', package: '', price: null, source: 'fb / paid', ad: '', status: 'שיחה חוזרת', owner: 'עובדת א', dial: false, notes: '', next: '', touch_text: '', group: 'לידים', created_at: '2026-12-01T08:00:00Z', first_at: '2026-12-01', m_at: '2026-12-01T08:00:00Z', touch_at: '2026-12-01T08:00:00Z', email: '', client_token: '', ...o });
/* 4 fake leads: each filter has an answer that is not "all" */
const LEADS = [
  mk('m1', 'בדיקה אלף', '972500000001', { status: 'חדש', owner: 'עובדת א', source: 'fb / paid' }),
  mk('m2', 'בדיקה בית', '972500000002', { status: 'חדש', owner: 'עובד ב', source: 'google / cpc', created_at: now, first_at: now }),
  mk('m3', 'בדיקה גימל', '972500000003', { status: 'לא ענה', owner: 'עובדת א', source: 'google / cpc' }),
  mk('m4', 'בדיקה דלת', '972500000004', { status: 'סגר', owner: '', source: 'fb / paid' }),
];
function answer(p) {
  const name = p.replace(/^\/api\//, '').split('?')[0];
  if (name === 'crm/leads/board') return { ok: true, monday: 'ok', items: LEADS, cursor: Date.now(), synced_at: now, statuses: STATUSES, owners: ['עובדת א', 'עובד ב'], colors: COLORS };
  if (name === 'crm/leads/changes') return { ok: true, monday: 'ok', cursor: Date.now(), synced_at: now, items: [], deleted: [] };
  if (name === 'leads-monday') return { ok: true, updates: [], labels: STATUSES.map((s, i) => ({ id: i, name: s, color: COLORS.status[s] })), rev: 'r1', palette: COLORS.status };
  if (name === 'leads') return { ok: true, leads: [] };
  if (name === 'team' && teamAns) return teamAns;
  return { ok: true };
}
let teamAns = null;   /* what /api/team says about the signed-in person (the tasks panel reads it and marks an admin) */
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme, ls = {}, meDelay = 0, at = '/next/leads.html') {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme });
  await cx.addInitScript(([sc, ls]) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); for (const k in ls) localStorage.setItem(k, ls[k]); } catch (e) {} }, [scheme, ls]);
  const page = await cx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errs.push('console: ' + m.text()); });   /* a failed load is counted below, by its address: only requests this check itself blocks (outside the machine) are let go */
  page.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url().slice(base.length)); });
  page.on('requestfailed', r => { if (r.url().startsWith(base)) errs.push('failed ' + r.url().slice(base.length)); });
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: H, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/auth/me') { if (meDelay) await new Promise(r => setTimeout(r, meDelay)); return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ ok: true, user: { email: 'tester@example.test', name: 'בודקת', role: 'staff', roles: ['sales'], acts: ['status_labels'], pages: 'all' } }) }); }
    if (u.pathname === '/api/admin/home') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(answer(c.p)) })) }) });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(answer(u.pathname + u.search)) });
  });
  await page.goto(base + at);
  if (/leads\.html/.test(at)) await page.waitForSelector('#rows .lead[data-p]', { state: 'attached' }); await page.waitForTimeout(700);
  return { cx, page, errs };
}
const shot = async (page, name) => {
  if (!shots) return;
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'testLabel'; d.textContent = 'TEST · נתוני בדיקה, שמות בדויים'; d.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;background:#B00020;color:#fff;font:700 12px/1 system-ui;padding:6px 10px;border-radius:0 0 8px 0;pointer-events:none'; document.body.appendChild(d); });
  await page.screenshot({ path: path.join(shots, 'TEST-' + name + '.png') });
  await page.evaluate(() => document.getElementById('testLabel').remove());
};
const rowsN = (page) => page.$$eval('#rows .lead[data-p]', r => r.length);
const names = (page) => page.$$eval('#rows .lead[data-p]', r => r.map(x => x.getAttribute('data-p')).sort().join(','));
/* the page dresses a select as its own menu (#<id>Btn): the choice is made the way a person makes it */
async function pick(page, id, text) {
  if (await page.$eval('#fltPop', p => p.hidden)) { await page.click('#fltBtn'); await page.waitForSelector('#fltPop:not([hidden])'); }
  await page.click('#' + id + 'Btn'); await page.waitForSelector('.im-pop.in');
  await page.locator('.im-pop.in .im-o').filter({ hasText: text }).first().click({ timeout: 5000 }); await page.waitForTimeout(250);
}
const vis = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return !!(e && e.getClientRects().length); }, sel);
const src = (page, word) => pick(page, 'srcSel', word || 'כל המקורות');
const btnT = (page) => page.$eval('#fltBtn', b => b.textContent.trim());
/* the row's geometry: every visible child in the flow, the gaps between them, and the room the search field has */
const geo = (page) => page.evaluate(() => {
  const row = document.querySelector('.bar .row2'), cs = getComputedStyle(row), R = row.getBoundingClientRect();
  const inner = R.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), gap = parseFloat(cs.columnGap) || 0;
  const kids = [...row.children].filter(e => e.getClientRects().length && getComputedStyle(e).position !== 'absolute' && getComputedStyle(e).position !== 'fixed' && getComputedStyle(e).visibility !== 'hidden');
  const bx = kids.map(e => { const r = e.getBoundingClientRect(), m = getComputedStyle(e); return { id: e.id || e.className, w: r.width, l: r.left, r: r.right, t: r.top, ml: parseFloat(m.marginLeft) || 0, mr: parseFloat(m.marginRight) || 0 }; }).sort((a, b) => b.r - a.r);   /* RTL: the first child is the rightmost */
  const q = bx.find(b => b.id === 'q'), others = bx.filter(b => b.id !== 'q');
  const free = inner - others.reduce((s, b) => s + b.w + b.ml + b.mr, 0) - gap * (bx.length - 1);
  let hole = 0; for (let i = 1; i < bx.length; i++) hole = Math.max(hole, bx[i - 1].l - bx[i].r - gap);
  return { inner: Math.round(inner), gap, q: q && Math.round(q.w * 10) / 10, free: Math.round(free * 10) / 10, hole: Math.round(hole * 10) / 10, oneLine: bx.every(b => Math.abs(b.t - bx[0].t) < 30), kids: bx.map(b => b.id + ':' + Math.round(b.w)).join(' '), sw: document.documentElement.scrollWidth, vw: innerWidth };
});

/* ── desktop: 1000 and 1440, light and dark ── */
for (const [vw, scheme] of [[1000, 'light'], [1440, 'light'], [1440, 'dark'], [1000, 'dark']]) {
  console.log('\nleads toolbar ' + vw + ' ' + scheme);
  const { page, cx, errs } = await open({ width: vw, height: 900 }, scheme);
  const g = await geo(page);
  ok(g.q && Math.abs(g.q - g.free) <= 1, vw + ': the search field is as wide as the free room of its row', JSON.stringify(g));
  ok(g.hole <= 1 && g.oneLine, vw + ': one line, no empty hole between the controls', 'hole=' + g.hole);
  ok(g.sw <= g.vw, vw + ': the page does not scroll sideways', g.sw + '/' + g.vw);
  await shot(page, 'leads-toolbar-' + vw + '-' + scheme);
  ok(vw < 1200 ? g.q >= 450 : g.q >= 900, vw + ': the search field is wide', g.q + 'px');
  const ctl = await page.evaluate(() => { const v = (sel) => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length).length; return { flt: v('.bar .row2 > #fltBtn'), sel: v('.bar .row2 select, .bar .row2 > .im-btn, .bar .row2 .im-btn'), chips: v('.bar .row2 .ic-chip'), refresh: document.querySelectorAll('#refresh').length, vt: document.querySelectorAll('#viewTog').length, more: document.querySelectorAll('.lb-more, .lb-menu').length, monday: [...document.querySelectorAll('.bar [title], .bar [aria-label]')].filter(e => /מאנדיי/.test((e.title || '') + (e.getAttribute('aria-label') || ''))).length, t: document.getElementById('fltBtn').textContent.trim(), pop: document.getElementById('fltPop').hidden }; });
  ok(ctl.flt === 1 && ctl.sel === 0 && ctl.chips === 0 && ctl.t === 'סינון' && ctl.pop, vw + ': the row has ONE filter button "סינון", no dropdown and no chip beside it, the popup is closed', JSON.stringify(ctl));
  ok(ctl.refresh === 0 && ctl.vt === 0 && ctl.more === 0 && ctl.monday === 0, vw + ': no "רענון ממאנדיי", no "כל העמודות", no "⋯"', JSON.stringify(ctl));
  if (scheme === 'light') {
    /* the four filters, through the one button */
    ok(await rowsN(page) === 4 && /^4 לידים/.test(await page.$eval('#meta', e => e.textContent)), vw + ': all 4 leads listed at the start, the total stays in the title', await page.$eval('#meta', e => e.textContent));
    await page.click('#fltBtn'); await page.waitForSelector('#fltPop:not([hidden])');
    const pop = await page.evaluate(() => { const p = document.getElementById('fltPop'), r = p.getBoundingClientRect(); return { groups: [...p.querySelectorAll('.lf-g > span')].map(x => x.textContent).join('|'), btns: [...p.querySelectorAll('.im-btn')].filter(b => b.getClientRects().length).map(b => b.id + ':' + Math.round(b.getBoundingClientRect().height)).join(' '), clear: p.querySelector('#fltClear').textContent + (p.querySelector('#fltClear').disabled ? ' (off)' : ''), inView: r.left >= 0 && r.right <= innerWidth, radius: Math.max(...[p, ...p.querySelectorAll('*')].map(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0)), exp: document.getElementById('fltBtn').getAttribute('aria-expanded'), focus: document.activeElement.id }; });
    ok(pop.groups === 'מהיר|מקור|טיפול|סטטוס' && pop.btns === 'fSelBtn:44 srcSelBtn:44 owSelBtn:44 stSelBtn:44' && pop.clear === 'ניקוי הכל (off)' && pop.inView && pop.radius <= 8 && pop.exp === 'true', vw + ': the popup has the four groups, 44px controls, "ניקוי הכל", radius ≤ 8px, inside the screen', JSON.stringify(pop));
    await shot(page, 'leads-filter-open-' + vw + '-' + scheme);
    await pick(page, 'fSel', 'נכנסו היום'); ok(await names(page) === 'm2' && await btnT(page) === 'סינון · 1', vw + ': the quick filter "נכנסו היום" filters; the button says "סינון · 1"', await names(page) + ' / ' + await btnT(page));
    await pick(page, 'fSel', 'הכל'); ok(await rowsN(page) === 4 && await btnT(page) === 'סינון', vw + ': quick filter back to "הכל", the count is gone');
    await src(page, 'גוגל'); ok(await names(page) === 'm2,m3', vw + ': the source filter filters', await names(page));
    await pick(page, 'owSel', 'עובד ב'); ok(await names(page) === 'm2' && (await page.$eval('#shown', e => e.textContent)) === '1 מוצגים' && await btnT(page) === 'סינון · 2', vw + ': source + owner together; the shown count follows; the button says "סינון · 2"', await names(page) + ' / ' + await btnT(page));
    await shot(page, 'leads-filter-two-active-' + vw + '-' + scheme);
    await page.click('#fltClear'); await page.waitForTimeout(250);
    ok(await rowsN(page) === 4 && await btnT(page) === 'סינון' && await page.$eval('#fltBtn', b => !b.classList.contains('on')) && await page.evaluate(() => ['srcSel', 'owSel', 'stSel', 'fSel'].map(i => document.getElementById(i).value).join('|')) === 'הכל|||all', vw + ': "ניקוי הכל" puts every filter back', await page.evaluate(() => ['srcSel', 'owSel', 'stSel', 'fSel'].map(i => document.getElementById(i).value).join('|')));
    await pick(page, 'owSel', 'בלי מטפל'); ok(await names(page) === 'm4', vw + ': the owner filter "בלי מטפל" filters', await names(page));
    await pick(page, 'owSel', 'טיפול: כולם'); ok(await rowsN(page) === 4, vw + ': owner back to all');
    await pick(page, 'stSel', 'לא ענה'); ok(await names(page) === 'm3' && await btnT(page) === 'סינון · 1', vw + ': the status filter filters', await names(page));
    await pick(page, 'stSel', 'סטטוס: הכל'); ok(await rowsN(page) === 4, vw + ': status back to all');
    /* keyboard: Escape closes the popup and gives the focus back; Enter opens it and the focus goes to the first filter; the arrows choose */
    await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    ok(await page.$eval('#fltPop', p => p.hidden) && await page.evaluate(() => document.activeElement.id) === 'fltBtn', vw + ': Escape closes the popup, the focus is back on the button', await page.evaluate(() => document.activeElement.id));
    await page.keyboard.press('Enter'); await page.waitForTimeout(200);
    ok(await page.$eval('#fltPop', p => !p.hidden) && await page.evaluate(() => document.activeElement.id) === 'fSelBtn', vw + ': Enter opens it, the focus is on the first filter', await page.evaluate(() => document.activeElement.id));
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await page.waitForSelector('.im-pop.in'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    ok(await page.$eval('#owSel', e => e.value) === 'עובדת א' && await names(page) === 'm1,m3', vw + ': keyboard only: Tab to "טיפול", Enter, arrow, Enter picks an owner and filters', await page.$eval('#owSel', e => e.value) + ' ' + await names(page));
    await page.click('#q'); await page.waitForTimeout(150); ok(await page.$eval('#fltPop', p => p.hidden), vw + ': a click outside closes the popup, the filter stays on');
    await page.fill('#q', 'גימל'); await page.waitForTimeout(200); ok(await names(page) === 'm3', vw + ': the search works together with a filter', await names(page)); await page.fill('#q', ''); await page.waitForTimeout(200);
    const g2 = await geo(page); ok(Math.abs(g2.q - g2.free) <= 1 && g2.hole <= 1 && g2.oneLine, vw + ': with a filter on ("סינון · 1" + the shown count) the search still fills the row, one line', JSON.stringify(g2));
    await page.click('#fltBtn'); await page.click('#fltClear'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  }
  await page.locator('#rows .lead[data-p="m1"] .stc').first().click(); await page.waitForSelector('.im-pop.in');
  const foot = await page.locator('.im-pop.in .im-f').innerText().catch(() => '');
  ok(/ניהול סטטוסים/.test(foot), vw + ': the status menu of a lead ends with "ניהול סטטוסים"', foot);
  if (vw === 1440) await shot(page, 'leads-status-menu-' + scheme);
  await page.locator('.im-pop.in .im-f').click(); await page.waitForTimeout(500);
  const dlg = await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open], .mc-dlg, [role=dialog]')].filter(e => e.getClientRects().length).map(e => e.textContent.trim().slice(0, 40)); return d.join(' || '); });
  ok(/ניהול סטטוסים/.test(dlg), vw + ': that entry opens the "ניהול סטטוסים" dialog', dlg);
  if (vw === 1440) await shot(page, 'leads-status-manager-' + scheme);
  ok(!errs.length, vw + ' ' + scheme + ': no script or console errors', errs.join(' | '));
  await cx.close();
}

/* ── a Google user (us. session) whose "status_labels" permission arrives late, after the rows were painted ── */
{
  console.log('\nleads: a signed-in user, the permission answer comes 1.5s after the first paint');
  const { page, cx, errs } = await open({ width: 1440, height: 900 }, 'light', { ishur_calls_key: 'us.test-session' }, 1500);
  await page.waitForTimeout(2200);
  await page.locator('#rows .lead[data-p="m1"] .stc').first().click(); await page.waitForSelector('.im-pop.in');
  const foot = await page.locator('.im-pop.in .im-f').innerText({ timeout: 2000 }).catch(() => '');
  ok(/ניהול סטטוסים/.test(foot), 'signed-in user: the status menu of a lead ends with "ניהול סטטוסים" although the permission came after the rows', foot || 'no footer row');
  if (foot) { await page.locator('.im-pop.in .im-f').click(); await page.waitForTimeout(500);
    const dlg = await page.evaluate(() => [...document.querySelectorAll('dialog[open], .mc-dlg, [role=dialog]')].filter(e => e.getClientRects().length).map(e => e.textContent.trim().slice(0, 40)).join(' || '));
    ok(/ניהול סטטוסים/.test(dlg), 'signed-in user: the entry opens the dialog', dlg); }
  ok(!errs.length, 'signed-in user: no script or console errors', errs.join(' | '));
  await cx.close();
}

/* ── a device that saved the old "כל העמודות" view: it falls back to the normal row ── */
{
  console.log('\nleads: a saved "all columns" choice');
  const a = await open({ width: 1440, height: 900 }, 'light', { ishur_leads_view: 'all' });
  const b = await open({ width: 1440, height: 900 }, 'light');
  const look = (page) => page.evaluate(() => ({ cls: document.documentElement.classList.contains('lv-all'), saved: localStorage.getItem('ishur_leads_view'), head: [...document.querySelectorAll('#hd > *')].filter(e => e.getClientRects().length).map(e => e.textContent.trim()).join('|'), rows: document.querySelectorAll('#rows .lead[data-p]').length, sw: document.documentElement.scrollWidth, listScroll: document.getElementById('list') ? document.getElementById('list').scrollWidth - document.getElementById('list').clientWidth : 0 }));
  const la = await look(a.page), lb = await look(b.page);
  ok(!la.cls && la.saved === null && la.rows === 4 && la.head === lb.head && la.head.split('|').length < 10 && la.listScroll <= 1, 'saved "all": the rows load in the normal view (same columns as a fresh device), the saved choice is dropped', JSON.stringify(la));
  await a.page.locator('#rows .lead[data-p="m1"] .n').first().click(); await a.page.waitForSelector('#lup.in', { timeout: 5000 }).catch(() => {});
  ok(await a.page.$eval('#lup', e => e.classList.contains('in')).catch(() => false), 'saved "all": a click on a row opens the lead card, as in the normal view');
  ok(!a.errs.length && !b.errs.length, 'saved "all": no script or console errors', a.errs.concat(b.errs).join(' | ')); await a.cx.close(); await b.cx.close();
}

/* ── phone 390 ── */
for (const scheme of ['light', 'dark']) {
  console.log('\nleads toolbar 390 ' + scheme);
  const { page, cx, errs } = await open({ width: 390, height: 844 }, scheme);
  const p = await page.evaluate(() => { const row = document.querySelector('.bar .row2').getBoundingClientRect(), q = document.getElementById('q').getBoundingClientRect(), f = document.getElementById('fltBtn').getBoundingClientRect(); return { q: Math.round(q.width), row: Math.round(row.width), qh: Math.round(q.height), f: Math.round(f.height), fw: Math.round(f.width), below: f.top >= q.bottom - 1, n: [...document.querySelectorAll('.bar .row2 > *')].filter(e => e.getClientRects().length && getComputedStyle(e).position !== 'absolute').map(e => e.id || e.className.split(' ')[0]).join(' '), refresh: document.querySelectorAll('#refresh').length, sw: document.documentElement.scrollWidth }; });
  ok(Math.abs(p.q - p.row) <= 1 && p.below, '390: the search has its own full line, the filter button is under it', JSON.stringify(p));
  ok(p.f >= 44 && p.qh >= 44 && p.refresh === 0, '390: the "סינון" button and the search are 44px tall; no refresh button', p.f + ',' + p.qh);
  ok(p.sw <= 390, '390: no sideways scroll', p.sw);
  await page.click('#fltBtn'); await page.waitForSelector('#fltPop:not([hidden])');
  const pp = await page.evaluate(() => { const r = document.getElementById('fltPop').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), hs: [...document.querySelectorAll('#fltPop .im-btn, #fltClear')].map(b => Math.round(b.getBoundingClientRect().height)).join() }; });
  ok(pp.l >= 0 && pp.r <= 390 && pp.hs === '44,44,44,44,44', '390: the popup is inside the screen, every control 44px', JSON.stringify(pp));
  await shot(page, 'leads-filter-open-390-' + scheme);
  await pick(page, 'fSel', 'נכנסו היום'); ok(await names(page) === 'm2', '390: the quick filter filters', await names(page));
  await pick(page, 'fSel', 'הכל');
  await src(page, 'גוגל'); ok(await names(page) === 'm2,m3', '390: the source filter filters', await names(page));
  await pick(page, 'owSel', 'עובד ב'); ok(await names(page) === 'm2' && await btnT(page) === 'סינון · 2', '390: the owner filter filters too (it was not on the phone before); "סינון · 2"', await names(page) + ' / ' + await btnT(page));
  await page.click('#fltClear'); await page.waitForTimeout(250);
  await pick(page, 'stSel', 'סגר'); ok(await names(page) === 'm4', '390: the status filter filters', await names(page));
  await page.click('#fltClear'); await page.waitForTimeout(250); ok(await rowsN(page) === 4 && await btnT(page) === 'סינון', '390: "ניקוי הכל" brings all the leads back');
  await page.keyboard.press('Escape'); await page.waitForTimeout(150); ok(await page.$eval('#fltPop', p => p.hidden), '390: Escape closes the popup');
  await shot(page, 'leads-toolbar-390-' + scheme);
  ok(!errs.length, '390 ' + scheme + ': no script or console errors', errs.join(' | '));
  await cx.close();
}

/* ── 22/12 "תסריטי שיחה" left the sales row and sits in ניהול (next/assets/adminbar.js) ── */
const bar = (page) => page.evaluate(() => { const vis = e => !!(e && e.getClientRects().length); const t = a => (a.querySelector('.lf') || a).textContent.trim();
  return { rail: [...document.querySelectorAll('nav.ibar a.on')].filter(vis).map(t), row: (document.querySelector('.ibar-sub') || { getAttribute: () => '' }).getAttribute('aria-label'),
    pills: [...document.querySelectorAll('.ibar-sub a')].filter(vis).map(a => a.textContent.trim()), pillOn: [...document.querySelectorAll('.ibar-sub a.on')].map(a => a.textContent.trim()).join(),
    any: [...document.querySelectorAll('nav.ibar a, .ibar-sub a, .ibar-menu a, .ibar-tmenu a')].filter(vis).filter(a => /תסריטי שיחה/.test(a.textContent)).length,
    fold: !!(document.getElementById('pbfold') || {}).open, edit: vis(document.getElementById('pb-edit-btn')), list: vis(document.getElementById('rows')) }; });
for (const scheme of ['light', 'dark']) {
  console.log('\nnav: "תסריטי שיחה" in ניהול, ' + scheme);
  let o = await open({ width: 1440, height: 900 }, scheme); let s = await bar(o.page);
  ok(s.rail.join() === 'מכירות' && s.row === 'מכירות' && !s.pills.includes('תסריטי שיחה') && s.pills.join('|') === 'לידים|קישורים|הפניות ושגרירים|מוקד', 'leads page: the sales row has no "תסריטי שיחה", only מכירות is lit in the rail', JSON.stringify(s));
  await o.page.goto(base + '/next/leads.html#lead=m1'); await o.page.waitForTimeout(500); s = await bar(o.page);
  ok(s.rail.join() === 'מכירות', 'a link to one lead (#lead=…) keeps the rail on מכירות', s.rail.join());
  await o.cx.close();
  o = await open({ width: 1440, height: 900 }, scheme, {}, 0, '/next/admin.html?view=ctl'); s = await bar(o.page);
  ok(s.rail.join() === 'ניהול' && s.pills.includes('תסריטי שיחה'), 'admin: the ניהול row lists "תסריטי שיחה"', JSON.stringify([s.rail, s.pills]));
  await o.page.locator('.ibar-sub a', { hasText: 'תסריטי שיחה' }).click(); await o.page.waitForSelector('#pb-edit-btn', { timeout: 8000 }).catch(() => {}); await o.page.waitForTimeout(700); s = await bar(o.page);
  ok(/leads\.html#script$/.test(o.page.url()) && s.rail.join() === 'ניהול' && s.row === 'ניהול' && s.pillOn === 'תסריטי שיחה', 'opened from ניהול: the rail shows ניהול, its row is on top, "תסריטי שיחה" is the lit pill', JSON.stringify([o.page.url().slice(base.length), s.rail, s.row, s.pillOn]));
  ok(s.fold && s.edit && !s.list, 'the page shows the scripts with the "עריכה" button, and not the leads list', JSON.stringify([s.fold, s.edit, s.list]));
  await shot(o.page, 'nav-script-in-management-' + scheme);
  await o.page.evaluate(() => { location.hash = ''; }); await o.page.waitForTimeout(400); s = await bar(o.page);
  ok(s.rail.join() === 'מכירות' && s.row === 'מכירות', 'back to the list (no #part): the rail and the row go back to מכירות without a reload', JSON.stringify([s.rail, s.row]));
  ok(!o.errs.length, 'nav ' + scheme + ': no script or console errors', o.errs.join(' | ')); await o.cx.close();
}
{
  console.log('\nnav: a limited signed-in user');
  for (const at of ['/next/leads.html', '/next/leads.html#script']) {
    const o = await open({ width: 1440, height: 900 }, 'light', { ishur_calls_key: 'us.test-session' }, 0, at); const s = await bar(o.page);
    ok(s.any === 0 && s.rail.join() === 'מכירות', 'limited user at ' + at.slice(6) + ': no "תסריטי שיחה" link anywhere in the bar, the rail stays on מכירות', JSON.stringify([s.any, s.rail, s.pills]));
    await o.cx.close();
  }
}

/* a signed-in admin (Google session): the admin mark is kept from the last visit, or arrives a moment after the bar is built */
for (const kept of [true, false]) {
  teamAns = { ok: true, me: { email: 'admin@example.test', name: 'מנהלת בדיקה', roles: ['admin'] }, team: [], items: [], counts: {}, pages: [], page_of: {} };
  const o = await open({ width: 1440, height: 900 }, 'light', Object.assign({ ishur_calls_key: 'us.test-admin' }, kept ? { ishur_adm: '1' } : {}), 0, '/next/leads.html#script');
  await o.page.waitForTimeout(1500); const s = await bar(o.page);
  ok(s.rail.join() === 'ניהול' && s.row === 'ניהול' && s.pillOn === 'תסריטי שיחה' && s.edit, 'signed-in admin at leads.html#script, the admin mark ' + (kept ? 'kept from before' : 'arrives after the bar') + ': ניהול in the rail and in the row', JSON.stringify([s.rail, s.row, s.pillOn, s.edit]));
  ok(!o.errs.length, 'signed-in admin: no script or console errors', o.errs.join(' | ')); await o.cx.close(); teamAns = null;
}

/* ── 22/12 the staff page inside the installed app "ishur · ניהול": the back office opens /next/crew.html (inside the app's scope) ── */
{
  console.log('\nstaff page inside the installed app');
  const man = JSON.parse(fs.readFileSync(path.join(root, 'next/manifest.webmanifest'), 'utf8'));
  ok(man.scope === '/next/' && man.start_url === '/next/admin.html?pwa=1' && man.name === 'ishur · ניהול', 'the app keeps its name, start address and scope', JSON.stringify([man.name, man.start_url, man.scope]));
  const strip = (f) => fs.readFileSync(path.join(root, f), 'utf8').split('\n').filter(l => !/^<!-- 22\/12 TWIN of/.test(l) && !/^<link rel="manifest" href="\/next\/manifest\.webmanifest">$/.test(l)).join('\n');
  ok(strip('next/crew.html') === strip('crew.html') && fs.readFileSync(path.join(root, 'next/crew.html'), 'utf8') !== fs.readFileSync(path.join(root, 'crew.html'), 'utf8'), 'next/crew.html is /crew.html line for line, plus its comment and the manifest line');
  const inScope = (u) => new URL(u).pathname.startsWith(man.scope);
  const o = await open({ width: 1440, height: 900 }, 'light', {}, 0, '/next/team.html');
  const links = await o.page.$$eval('a[href*="crew.html"]', as => as.map(a => a.href));
  ok(links.length >= 2 && links.every(inScope), 'back office (team page + the bar): every link to the staff page is inside the app scope', links.map(l => l.slice(base.length)).join(' '));
  await o.cx.close();
  const c = await open({ width: 1440, height: 900 }, 'light', {}, 0, '/next/calendar.html');
  const l2 = await c.page.$$eval('a[href*="crew.html"]', as => as.map(a => a.href));
  ok(l2.length >= 1 && l2.every(inScope), 'calendar page: the same', l2.map(l => l.slice(base.length)).join(' ')); await c.cx.close();
  /* the page itself under /next/: its files load, it names the back-office app, and a signed-out person is sent back to this same address */
  const cx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL' }); const page = await cx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message)); page.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url().slice(base.length)); });
  await cx.route('**/*', route => { const u = new URL(route.request().url()); if (u.origin === base) return route.continue(); if (!u.pathname.startsWith('/api/')) return route.abort(); return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: '{"ok":false}' }); });
  await page.goto(base + '/next/crew.html'); await page.waitForSelector('#gate:not([hidden])'); await page.waitForTimeout(400);
  const st = await page.evaluate(() => ({ man: [...document.querySelectorAll('link[rel=manifest]')].map(l => l.getAttribute('href')).join(), back: (document.querySelector('#gateT a') || {}).href || '', path: location.pathname }));
  ok(inScope(base + st.path) && st.man === '/next/manifest.webmanifest', '/next/crew.html: inside the scope, one manifest, the back-office one (the staff app manifest is not added)', JSON.stringify(st));
  ok(/back=%2Fnext%2Fcrew\.html$/.test(st.back), '/next/crew.html signed out: the sign-in link comes back to /next/crew.html', st.back.slice(base.length));
  await page.goto(base + '/crew.html'); await page.waitForSelector('#gate:not([hidden])'); await page.waitForTimeout(400);
  const st2 = await page.evaluate(() => ({ man: [...document.querySelectorAll('link[rel=manifest]')].map(l => l.getAttribute('href')).join(), back: (document.querySelector('#gateT a') || {}).href || '' }));
  ok(st2.man === '/crew.webmanifest' && /back=%2Fcrew\.html$/.test(st2.back), '/crew.html (the staff\'s own address) is as before: its own app manifest, its own way back', JSON.stringify(st2));
  ok(!errs.length, 'staff page: no script errors, no missing file', errs.join(' | ')); await cx.close();
}

await browser.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
