// node scripts/leads-toolbar-check.mjs [shots-dir]
// 22/12 the leads toolbar (next/leads.html .bar .row2) in a real browser; every /api/ call is answered here, nothing leaves the machine.
// Checks: the search field takes all the free width of its row (1000 and 1440), the four filters still filter,
// "ניהול סטטוסים" opens from the status control of a lead and is no longer in the "⋯" menu, the phone layout, no script errors.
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
  return { ok: true };
}
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme, ls = {}, meDelay = 0) {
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
  await page.goto(base + '/next/leads.html');
  await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(700);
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
  await page.click('#' + id + 'Btn'); await page.waitForSelector('.im-pop.in');
  await page.locator('.im-pop.in .im-o').filter({ hasText: text }).first().click({ timeout: 5000 }); await page.waitForTimeout(250);
}
const vis = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return !!(e && e.getClientRects().length); }, sel);
/* the source filter is a dropdown on a wide screen and on a phone, and chips in between: the same list either way */
async function src(page, word) {
  if (await vis(page, '#srcSelBtn')) return pick(page, 'srcSel', word || 'כל המקורות');
  await page.locator('#srcSeg [data-src]').filter({ hasText: word || 'הכל' }).first().click(); await page.waitForTimeout(250);
}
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
  if (scheme === 'light') {
    /* the four filters */
    ok(await rowsN(page) === 4 && /^4 לידים/.test(await page.$eval('#meta', e => e.textContent)), vw + ': all 4 leads listed at the start, the total stays in the title', await page.$eval('#meta', e => e.textContent));
    await pick(page, 'fSel', 'נכנסו היום'); ok(await names(page) === 'm2', vw + ': the quick filter "נכנסו היום" filters', await names(page));
    await pick(page, 'fSel', 'הכל'); ok(await rowsN(page) === 4, vw + ': quick filter back to "הכל"');
    await src(page, 'גוגל'); ok(await names(page) === 'm2,m3', vw + ': the source filter filters', await names(page));
    await src(page, ''); ok(await rowsN(page) === 4, vw + ': source back to all');
    await pick(page, 'owSel', 'עובד ב'); ok(await names(page) === 'm2' && (await page.$eval('#shown', e => e.textContent)) === '1 מוצגים', vw + ': the owner filter filters, the shown count follows', await names(page));
    await pick(page, 'owSel', 'טיפול: כולם'); ok(await rowsN(page) === 4, vw + ': owner back to all');
    if (await vis(page, '#stSelBtn')) {   /* up to 1240px the bar has no status dropdown (as before this change): the quick filter carries the statuses there */
      await pick(page, 'stSel', 'לא ענה'); ok(await names(page) === 'm3', vw + ': the status filter filters', await names(page));
      await pick(page, 'stSel', 'סטטוס: הכל'); ok(await rowsN(page) === 4, vw + ': status back to all');
    } else { await pick(page, 'fSel', 'לא ענה'); ok(await names(page) === 'm3', vw + ': no status dropdown at this width; the quick filter filters by status', await names(page)); await pick(page, 'fSel', 'הכל'); }
    await page.fill('#q', 'גימל'); await page.waitForTimeout(200); ok(await names(page) === 'm3', vw + ': the search filters', await names(page)); await page.fill('#q', ''); await page.waitForTimeout(200);
    const g2 = await geo(page); ok(Math.abs(g2.q - g2.free) <= 1, vw + ': the search still fills the row after the filters were used', JSON.stringify([g2.q, g2.free]));
  }
  /* "ניהול סטטוסים": from the status control of a lead, and not in the "⋯" menu */
  await page.click('.bar .lb-more'); await page.waitForSelector('.bar .lb-menu.on');
  const menu = await page.$$eval('.bar .lb-menu > *', b => b.filter(x => x.getClientRects().length).map(x => x.textContent.trim()));
  ok(!menu.some(t => /ניהול סטטוסים/.test(t)), vw + ': the "⋯" menu has no "ניהול סטטוסים"', menu.join(' | '));
  if (vw === 1440) await shot(page, 'leads-toolbar-more-menu-' + scheme);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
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

/* ── phone 390 ── */
for (const scheme of ['light', 'dark']) {
  console.log('\nleads toolbar 390 ' + scheme);
  const { page, cx, errs } = await open({ width: 390, height: 844 }, scheme);
  const p = await page.evaluate(() => { const row = document.querySelector('.bar .row2').getBoundingClientRect(), q = document.getElementById('q').getBoundingClientRect(); const v = (id) => { const e = document.getElementById(id); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().height) : 0; }; return { q: Math.round(q.width), row: Math.round(row.width), qh: Math.round(q.height), f: v('fSelBtn'), s: v('srcSelBtn'), sw: document.documentElement.scrollWidth }; });
  ok(Math.abs(p.q - p.row) <= 1, '390: the search has its own full line', JSON.stringify(p));
  ok(p.f >= 44 && p.s >= 44, '390: the filter buttons are 44px tall', p.f + ',' + p.s);
  ok(p.sw <= 390, '390: no sideways scroll', p.sw);
  await pick(page, 'fSel', 'נכנסו היום'); ok(await names(page) === 'm2', '390: the quick filter filters', await names(page));
  await pick(page, 'fSel', 'הכל');
  await src(page, 'גוגל'); ok(await names(page) === 'm2,m3', '390: the source filter filters', await names(page));
  await src(page, '');
  await shot(page, 'leads-toolbar-390-' + scheme);
  ok(!errs.length, '390 ' + scheme + ': no script or console errors', errs.join(' | '));
  await cx.close();
}

await browser.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
