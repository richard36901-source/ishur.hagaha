/* 07/12 Richard: "make the team tasks easier to use" — assets/teampanel.js.
   Serves the repo, loads a bare page with the panel, stubs POST /api/team (stateful, nothing real is written or sent).
   Checks: the quick-add line on top (Enter adds, with the picked person), open/done switch with counts, one tap marks
   a task done / closes a done task, the empty state, 44px targets, radius ≤ 8px, light + dark. SHOTS=<dir> keeps shots.
   Usage: PW_PATH=<playwright/index.mjs> node scripts/team-easy-check.mjs   Exit 0 = all passed. */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0, passes = 0;
const ok = (c, n, x = '') => { c ? passes++ : fails++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (x ? ' · ' + x : '')); };
const pw = await import(pathToFileURL(process.env.PW_PATH || 'playwright'));
const SHOTS = process.env.SHOTS || '';
const srv = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/t.html') { const th = u.searchParams.get('th') || 'light'; res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(`<!doctype html><html dir="rtl" data-theme="${th}"><body style="background:${th === 'dark' ? '#0e120f' : '#fff'}"><script>localStorage.setItem("ishur_calls_key","us.test");sessionStorage.setItem("ishur_tp_open","1")</script><script src="/assets/teampanel.js"></script></body></html>`); }
  const p = join(ROOT, decodeURIComponent(u.pathname));
  if (!p.startsWith(ROOT) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': extname(p) === '.js' ? 'text/javascript' : 'text/plain' }); res.end(readFileSync(p));
}).listen(0);
const port = srv.address().port, ME = 'me@x.test', DEV = 'dev@x.test';
const browser = await pw.chromium.launch({ channel: 'chrome' });
try {
  for (const th of ['light', 'dark']) {
    const items = [
      { id: 'a1', type: 'request', title: 'להתקשר לאולם', opener: DEV, assignee: ME, status: 'open', updated_at: '2026-12-06T10:00:00Z' },
      { id: 'a2', type: 'issue', title: 'באג בטופס', opener: ME, assignee: DEV, status: 'done', updated_at: '2026-12-06T09:00:00Z' },
      { id: 'a3', type: 'request', title: 'ישנה', opener: ME, assignee: ME, status: 'closed', updated_at: '2026-12-01T09:00:00Z' }];
    const calls = [];
    const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.route(u => /\/api\/team$/.test(String(u)), async route => {
      const b = JSON.parse(route.request().postData() || '{}'); calls.push(b);
      const base = { ok: true, me: { email: ME, name: 'אני', roles: [] }, team: [{ email: ME, name: 'אני' }, { email: DEV, name: 'דב' }], items, counts: {}, types: { request: 'בקשה', issue: 'באג' }, status_he: { open: 'פתוח', in_progress: 'בטיפול', done: 'בוצע', closed: 'סגור' } };
      if (b.action === 'create') { const it = { id: 'n' + calls.length, type: b.type, title: b.title, opener: ME, assignee: b.assignee, status: 'open', updated_at: new Date().toISOString(), comments: [] }; items.push(it); return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...base, item: it }) }); }
      if (b.action === 'status') { const it = items.find(i => i.id === b.id); it.status = b.to; return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...base, item: { ...it, comments: [] } }) }); }
      if (b.action === 'status-many') { const done = b.moves.map(m => { const it = items.find(i => i.id === m.id); const from = it.status; it.status = m.to; return { id: m.id, from, to: m.to }; }); return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...base, done, failed: [] }) }); }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(base) });
    });
    await page.route(u => !String(u).startsWith(`http://localhost:${port}/`) && !/\/api\/team$/.test(String(u)), r => r.fulfill({ status: 204, body: '' }));
    await page.goto(`http://localhost:${port}/t.html?th=${th}`);
    await page.waitForSelector('.tp .tp-add input', { timeout: 6000 });
    const first = await page.evaluate(() => { const b = document.querySelector('.tp-body'); return b.firstElementChild && b.firstElementChild.className; });
    ok(first === 'tp-add', th + ': the add line is the first thing in the list', first);
    const who = await page.$eval('.tp-add select', s => ({ v: s.value, o: [...s.options].map(o => o.textContent) }));
    ok(who.v === ME && who.o.join(',') === 'אני,דב', th + ': assignee picker, "אני" by default', JSON.stringify(who));
    ok(/פתוחות · 1/.test(await page.$eval('.tp-st', e => e.textContent)) && /בוצעו · 1/.test(await page.$eval('.tp-st', e => e.textContent)), th + ': open / done switch with counts', await page.$eval('.tp-st', e => e.textContent));
    /* one tap: a1 (assigned to me, open) → done; a2 (I opened it, done) → close */
    const ones = await page.$$eval('.tp-line', ls => ls.map(l => ({ t: l.querySelector('.tp-row b').textContent, a: l.querySelector('.tp-done1').getAttribute('aria-label') })));
    ok(ones.length === 1 && /סימון כבוצע/.test(ones[0].a), th + ': "פתוחים אליי": one-tap "done" on my open task', JSON.stringify(ones));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/team-panel-${th}.png` });
    /* 15/12: the client + assignee line opens only when the task box has focus, and the client is a button */
    await page.fill('.tp-add input', 'טיוטה'); await page.waitForTimeout(250);   /* 15/12: the second line shows only while the box has text */
    /* 15/12 Richard ("ענק מידי"): the open / done / archive switch is a compact 32px bar at the bottom */
    const stH = await page.$$eval('.tp-st button', a => a.map(e => Math.round(e.getBoundingClientRect().height)));
    ok(stH.length === 3 && stH.every(h => h >= 32), th + ': status switch has three views, 32px high', JSON.stringify(stH));
    const sizes = await page.$$eval('.tp-add input, .tp-add select, .tp-evbtn, .tp-addgo, .tp-done1', a => a.filter(e => e.offsetParent !== null).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0]; }));
    ok(sizes.every(s => s[0] >= 44 && s[1] >= 44 && s[2] <= 8), th + ': targets ≥ 44px, radius ≤ 8px', JSON.stringify(sizes));
    /* the client list (closed until asked for) is measured open */
    await page.click('.tp-evbtn'); await page.waitForTimeout(300);
    const pop = await page.$$eval('.tp-evpop input, .tp-evpop button', a => a.filter(e => e.offsetParent !== null).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    ok(pop.length >= 3 && pop.every(s => s[1] >= 44), th + ': client list: tabs, search and rows ≥ 44px high', JSON.stringify(pop));
    await page.click('.tp-evbtn'); await page.waitForTimeout(150);
    await page.click('.tp-line:has-text("להתקשר לאולם") .tp-done1'); await page.waitForTimeout(400);
    const st = calls.filter(c => c.action === 'status');
    ok(st.length === 1 && st[0].id === 'a1' && st[0].to === 'done', th + ': one tap sends status → done', JSON.stringify(st));
    await page.click('.tp-tabs button[aria-label^="משימות שאני פתחתי"]'); await page.waitForTimeout(200);
    const ones2 = await page.$$eval('.tp-line', ls => ls.map(l => ({ t: l.querySelector('.tp-row b').textContent, a: l.querySelector('.tp-done1').getAttribute('aria-label') })));
    ok(ones2.length === 1 && ones2[0].t === 'באג בטופס' && /סגירה/.test(ones2[0].a), th + ': "פתחתי": one-tap close only on the done task', JSON.stringify(ones2));
    await page.click('.tp-line:has-text("באג בטופס") .tp-done1'); await page.waitForTimeout(400);
    ok(calls.filter(c => c.action === 'status').at(-1).to === 'closed', th + ': one tap closes a done task I opened');
    ok(/בוצעו · 2/.test(await page.$eval('.tp-st', e => e.textContent)), th + ': the closed one moved to "בוצעו"', await page.$eval('.tp-st', e => e.textContent));
    ok(await page.$('.tp-undobtn') !== null, th + ': closing offers undo');
    await page.click('.tp-tabs button[aria-label^="משימות שלי"]'); await page.waitForTimeout(200);
    /* quick add: Enter, then to someone else */
    await page.fill('.tp-add input', 'x'); await page.press('.tp-add input', 'Enter'); await page.waitForTimeout(200);
    ok(/שתי אותיות/.test(await page.$eval('.tp-addmsg', e => e.textContent)) && !calls.some(c => c.action === 'create'), th + ': one letter is not added, says why');
    await page.fill('.tp-add input', 'לשלוח חשבונית לכהן'); await page.press('.tp-add input', 'Enter'); await page.waitForTimeout(500);
    let cr = calls.filter(c => c.action === 'create');
    ok(cr.length === 1 && cr[0].title === 'לשלוח חשבונית לכהן' && cr[0].assignee === ME && cr[0].type === 'request', th + ': Enter adds the task (to me)', JSON.stringify(cr[0]));
    ok(await page.$eval('.tp-add input', e => e.value === '' && document.activeElement === e), th + ': the line is cleared and keeps focus for the next one');
    ok(await page.$$eval('.tp-row b', a => a.some(b => b.textContent === 'לשלוח חשבונית לכהן')), th + ': the new task shows in the list');
    await page.fill('.tp-add input', 'לבדוק את הדוח'); await page.waitForTimeout(150);   /* 15/12: text opens the second line */
    { await page.fill('.tp-add input', ''); await page.waitForTimeout(120); const hid = await page.$eval('.tp-add select', e => e.offsetParent === null); ok(hid, th + ': an emptied task box hides the client and assignee line'); await page.fill('.tp-add input', 'לבדוק את הדוח'); await page.waitForTimeout(120); }
    await page.selectOption('.tp-add select', DEV); await page.fill('.tp-add input', 'לבדוק את הדוח'); await page.click('.tp-addgo'); await page.waitForTimeout(500);
    cr = calls.filter(c => c.action === 'create');
    ok(cr.length === 2 && cr[1].assignee === DEV, th + ': the picked person gets it');
    ok(/נוספה לדב/.test(await page.$eval('.tp-addmsg', e => e.textContent)), th + ': says who got it', await page.$eval('.tp-addmsg', e => e.textContent));
    await page.click('.tp-st button:has-text("בוצעו")'); await page.waitForTimeout(150);
    ok(await page.$$eval('.tp-row.closed', a => a.length) >= 1 && !(await page.$('.tp-done1')), th + ': "בוצעו" lists closed tasks, no one-tap there');
    await page.close();
    ok(!errs.length, th + ': no page errors', errs.join(' | '));
  }
  /* empty state, clean */
  const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
  await page.route(u => /\/api\/team$/.test(String(u)), r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, me: { email: ME, name: 'אני', roles: [] }, team: [{ email: ME, name: 'אני' }], items: [], counts: {}, types: {}, status_he: {} }) }));
  await page.route(u => !String(u).startsWith(`http://localhost:${port}/`) && !/\/api\/team$/.test(String(u)), r => r.fulfill({ status: 204, body: '' }));
  await page.goto(`http://localhost:${port}/t.html`); await page.waitForSelector('.tp-empty2', { timeout: 6000 });
  ok(/אין משימות פתוחות אלייך/.test(await page.$eval('.tp-empty2', e => e.textContent)) && /Enter/.test(await page.$eval('.tp-empty2', e => e.textContent)), 'empty state says what to do');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/team-panel-empty.png` });
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
