/* 16/12 Richard: "תוסיף למשימות רמת דחיפות: דחוף / היום / בזמן הקרוב / השבוע / ללא דחיפות" — assets/teampanel.js.
   Serves the repo, loads a bare page with the panel, stubs POST /api/team (stateful; nothing real is written or sent; fake names).
   Checks at 390x844 and 1280x800: a task is added with each urgency, the row shows the urgency as an icon (16/12 evening, Richard:
   "דחיפות בכיתוב במקום אייקון?"; the label is in aria-label and title; colour only on דחוף / היום, a different shape per level),
   the people on a row are pictures or initial tiles with no names, the list is sorted by urgency, the urgency is changed on an open task,
   targets ≥ 44px, radius ≤ 8px, no page errors.
   Then the phone add line at 390x844 and 360x800, with long names, with and without assets/menu.js (the host script that redraws every select):
   the client field is hidden with its line and shown with it, ≥ 44px, not cut, its list opens as wide as the line inside the panel, and a picked client reaches the created task.
   Usage: PW_PATH=<playwright/index.mjs> SHOTS=<dir> node scripts/team-urgency-check.mjs   Exit 0 = all passed. */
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
  if (u.pathname === '/t.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end('<!doctype html><html dir="rtl" data-theme="light"><body style="background:#fff;margin:0"><div style="padding:8px;font:12px system-ui;color:#888">TEST · נתוני בדיקה</div><script>localStorage.setItem("ishur_calls_key","us.test");sessionStorage.setItem("ishur_tp_open","1")</script><script src="/assets/teampanel.js"></script></body></html>'); }
  if (u.pathname === '/p.html') { const dark = u.searchParams.get('theme') === 'dark'; res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(`<!doctype html><html dir="rtl" lang="he" data-theme="${dark ? 'dark' : 'light'}"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="background:${dark ? '#0E110F' : '#fff'};margin:0"><div style="position:fixed;top:0;left:0;right:0;z-index:999;height:12px;font:9px/12px system-ui;text-align:center;color:#888;pointer-events:none">TEST · נתוני בדיקה · שמות בדויים</div><script>localStorage.setItem("ishur_calls_key","us.test");sessionStorage.setItem("ishur_tp_open","1");window.IshurFaces={find:function(n,e){return e==="yoav@example.test"?{img:"data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#6B8F7B"/><circle cx="4" cy="3" r="1.6" fill="#fff"/><rect x="1.5" y="5.2" width="5" height="3" rx="1.5" fill="#fff"/></svg>')}:null}}</script>${u.searchParams.get('host') === 'menu' ? '<script src="/assets/menu.js"></script>' : ''}<script src="/assets/teampanel.js"></script></body></html>`); }
  const p = join(ROOT, decodeURIComponent(u.pathname));
  if (!p.startsWith(ROOT) || !existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': extname(p) === '.js' ? 'text/javascript' : 'text/plain' }); res.end(readFileSync(p));
}).listen(0);
const port = srv.address().port, ME = 'dana@example.test', OTHER = 'yoav@example.test';
const HE = { urgent: 'דחוף', today: 'היום', soon: 'בזמן הקרוב', week: 'השבוע', none: 'ללא דחיפות' };
const sum = it => ({ id: it.id, type: it.type, title: it.title, opener: it.opener, assignee: it.assignee, status: it.status, updated_at: it.updated_at, ...(it.urgency && it.urgency !== 'none' ? { urg: it.urgency } : {}) });
const browser = await pw.chromium.launch({ channel: 'chrome' });
try {
  for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const tag = vp.width + 'x' + vp.height, full = [{ id: 'tiold0000001', type: 'request', title: 'משימה ישנה בלי דחיפות', opener: OTHER, assignee: ME, status: 'open', updated_at: '2026-12-16T08:00:00Z', comments: [], history: [{ by: OTHER, at: '2026-12-16T08:00:00Z', to: 'open' }] }];
    const calls = [];
    const page = await browser.newPage({ viewport: vp });
    const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.route(u => /\/api\/team$/.test(String(u)), async route => {
      const b = JSON.parse(route.request().postData() || '{}'); calls.push(b);
      const base = { ok: true, me: { email: ME, name: 'דנה', roles: [] }, team: [{ email: ME, name: 'דנה' }, { email: OTHER, name: 'יואב' }], items: full.map(sum), counts: {}, types: { request: 'בקשה', issue: 'באג' }, status_he: { open: 'פתוח', in_progress: 'בטיפול', done: 'בוצע', closed: 'סגור' }, urgency_he: HE };
      const send = o => route.fulfill({ contentType: 'application/json', body: JSON.stringify(o) });
      if (b.action === 'create') { const it = { id: 'tinew' + String(calls.length).padStart(7, '0'), type: b.type, title: b.title, text: b.text || '', opener: ME, assignee: b.assignee, status: 'open', urgency: b.urgency || 'none', updated_at: new Date().toISOString(), created_at: new Date().toISOString(), comments: [], history: [{ by: ME, at: new Date().toISOString(), to: 'open' }] }; full.push(it); return send({ ok: true, item: it, counts: {} }); }
      if (b.action === 'urgency') { const it = full.find(i => i.id === b.id); const was = it.urgency || 'none'; it.urgency = b.urgency; it.updated_at = new Date().toISOString(); it.history.push({ by: ME, at: it.updated_at, from: it.status, to: it.status, urg: b.urgency, note: `דחיפות: ${HE[was]} ← ${HE[b.urgency]}` }); return send({ ok: true, item: it, counts: {} }); }
      if (b.op === 'get') return send({ ok: true, item: full.find(i => i.id === b.id) });
      return send(base);
    });
    await page.route(u => !String(u).startsWith(`http://localhost:${port}/`) && !/\/api\/team$/.test(String(u)), r => r.fulfill({ status: 204, body: '' }));
    await page.goto(`http://localhost:${port}/t.html`);
    await page.waitForSelector('.tp .tp-add input', { timeout: 6000 });
    /* the control: hidden until the box has text, then one line with the client, the person and the urgency */
    ok(await page.$eval('.tp-add select.tp-urg', e => e.offsetParent === null), tag + ': the urgency control is hidden while the box is empty');
    await page.fill('.tp-add input', 'טיוטה'); await page.waitForTimeout(150);
    const opts = await page.$eval('.tp-add select.tp-urg', s => ({ v: s.value, o: [...s.options].map(o => o.textContent) }));
    ok(opts.v === 'none' && opts.o.join(' / ') === 'דחוף / היום / בזמן הקרוב / השבוע / ללא דחיפות', tag + ': the five urgencies, in his words; "ללא דחיפות" by default', JSON.stringify(opts));
    const geo = await page.$$eval('.tp-add input, .tp-add select, .tp-evbtn, .tp-addgo, .tp-mic', a => a.filter(e => e.offsetParent !== null).map(e => { const r = e.getBoundingClientRect(); return [e.className || e.tagName, Math.round(r.width), Math.round(r.height), parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, Math.round(r.left), Math.round(r.right)]; }));
    const box = await page.$eval('.tp', e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
    ok(geo.length === 6 && geo.every(g => g[1] >= 44 && g[2] >= 44 && g[3] <= 8), tag + ': add row: six controls, each ≥ 44px, radius ≤ 8px', JSON.stringify(geo.map(g => g.slice(1, 4))));
    ok(geo.every(g => g[4] >= box[0] && g[5] <= box[1]), tag + ': nothing spills out of the panel', JSON.stringify(box));
    ok(await page.$eval('.tp-add', f => { const s = f.querySelector('select.tp-urg'), i = s.parentNode.querySelector('.tp-ui'); return !!i && /u-none/.test(i.className) && !!i.querySelector('svg') && !!(i.compareDocumentPosition(s) & 4); }), tag + ': the add line has an icon before the urgency control');
    await page.selectOption('.tp-add select.tp-urg', 'today');
    ok(await page.$eval('.tp-add .tp-uw .tp-ui', i => /u-today/.test(i.className)), tag + ': that icon follows the chosen level'); await page.selectOption('.tp-add select.tp-urg', 'none');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/urgency-${tag}-1-add-row.png` });
    /* one task per urgency, added from the least urgent to the most (so the order on screen is the sort, not the time) */
    for (const u of ['none', 'week', 'soon', 'today', 'urgent']) {
      await page.fill('.tp-add input', 'משימה ' + HE[u]); await page.waitForTimeout(80);
      await page.selectOption('.tp-add select.tp-urg', u); await page.press('.tp-add input', 'Enter'); await page.waitForTimeout(350);
    }
    const cr = calls.filter(c => c.action === 'create');
    ok(cr.length === 5 && cr.map(c => c.urgency).join(',') === 'none,week,soon,today,urgent', tag + ': each create carries its urgency', cr.map(c => c.urgency).join(','));
    await page.fill('.tp-add input', 'x'); await page.waitForTimeout(100);
    ok(await page.$eval('.tp-add select.tp-urg', s => s.value) === 'none', tag + ': after an add the control is back on "ללא דחיפות"');
    await page.fill('.tp-add input', ''); await page.waitForTimeout(100);
    const rows = await page.$$eval('.tp-row', a => a.map(r => ({ t: r.querySelector('b').textContent, u: r.querySelector('.tp-u') ? r.querySelector('.tp-u').getAttribute('aria-label') || '' : '', c: r.querySelector('.tp-u') ? getComputedStyle(r.querySelector('.tp-u')).color : '', ink: getComputedStyle(r.querySelector('.tp-m')).color })));
    ok(rows.map(r => r.t).join('|') === 'משימה דחוף|משימה היום|משימה בזמן הקרוב|משימה השבוע|משימה ללא דחיפות|משימה ישנה בלי דחיפות', tag + ': the list is sorted urgent → today → soon → week → none (an old task without the field is last)', rows.map(r => r.t).join('|'));
    ok(rows.map(r => r.u).join('|') === 'דחיפות: דחוף|דחיפות: היום|דחיפות: בזמן הקרוב|דחיפות: השבוע||', tag + ': each row carries its urgency in the icon\'s aria-label; "ללא דחיפות" shows nothing', rows.map(r => r.u).join('|'));
    /* 16/12 evening: the icon itself, and the people */
    const ic = await page.$$eval('.tp-row .tp-u', a => a.map(e => ({ txt: e.textContent, role: e.getAttribute('role'), title: e.title, al: e.getAttribute('aria-label'), svg: (e.querySelector('svg') || {}).innerHTML || '', cls: e.className, w: Math.round(e.getBoundingClientRect().width), vb: e.querySelector('svg') ? e.querySelector('svg').getAttribute('viewBox') : '' })));
    ok(ic.length === 4 && ic.every(i => i.txt === '' && i.svg && i.role === 'img' && i.title === i.al && i.vb === '0 0 24 24' && i.w >= 13 && i.w <= 14 && !/tp-chip/.test(i.cls)), tag + ': the urgency on a row is a 13–14px line icon with no text (role img, title = aria-label)', JSON.stringify(ic.map(i => [i.txt, i.role, i.w, i.cls])));
    ok(new Set(ic.map(i => i.svg)).size === 4 && ic.map(i => i.cls.match(/u-\w+/)[0]).join(',') === 'u-urgent,u-today,u-soon,u-week', tag + ': a different drawing for each of the four levels', ic.map(i => i.svg.length).join(','));
    const ppl = await page.$$eval('.tp-row', a => a.map(r => ({ meta: r.querySelector('.tp-m').textContent, av: [...r.querySelectorAll('.tp-ppl .tp-av')].map(e => [e.getAttribute('aria-label'), e.title, e.tagName === 'IMG' ? '' : e.textContent, Math.round(e.getBoundingClientRect().width), parseFloat(getComputedStyle(e).borderTopLeftRadius)]) })));
    ok(ppl.every(r => !/דנה|יואב|אני/.test(r.meta)), tag + ': no person\'s name is written on a row', ppl.map(r => r.meta).join(' | '));
    ok(ppl.slice(0, 5).every(r => r.av.length === 1 && r.av[0][0] === 'דנה' && r.av[0][1] === 'דנה' && r.av[0][2] === 'ד') && ppl[5].av.map(a => a[0]).join('←') === 'יואב←דנה' && ppl[5].av.map(a => a[2]).join('') === 'יד', tag + ': a person is a tile with the first letter and the name in aria-label and title; opener = assignee shows one', JSON.stringify(ppl.map(r => r.av.map(a => a[0] + ':' + a[2]))));
    ok(ppl.every(r => r.av.every(a => a[3] === 18 && a[4] <= 8)), tag + ': the tiles are 18px, radius ≤ 8px', JSON.stringify(ppl[5].av));
    ok(rows[0].c !== rows[2].c && rows[1].c !== rows[2].c && rows[0].c !== rows[1].c && rows[2].c === rows[3].c, tag + ': only דחוף and היום carry a colour', rows.slice(0, 4).map(r => r.c).join(' '));
    ok(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(await page.$eval('.tp-body', e => e.textContent)), tag + ': no emoji in the list');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/urgency-${tag}-2-list-sorted.png` });
    /* change it on an open task: "השבוע" → "דחוף" */
    await page.click('.tp-row:has-text("משימה השבוע")'); await page.waitForSelector('.tp-d .tp-durg select', { timeout: 4000 });
    const dsel = await page.$eval('.tp-d .tp-durg select', s => { const r = s.getBoundingClientRect(); return { v: s.value, h: Math.round(r.height), w: Math.round(r.width), rad: parseFloat(getComputedStyle(s).borderTopLeftRadius) }; });
    ok(dsel.v === 'week' && dsel.h >= 44 && dsel.w >= 44 && dsel.rad <= 8, tag + ': the open task shows its urgency in a 44px control', JSON.stringify(dsel));
    ok(await page.$eval('.tp-d .tp-durg', e => { const i = e.querySelector('.tp-ui'), s = e.querySelector('select'); return !!i && /u-week/.test(i.className) && !!i.querySelector('svg') && !!(i.compareDocumentPosition(s) & 4); }), tag + ': the open task has the level\'s icon before its control');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/urgency-${tag}-3-task-open.png` });
    await page.selectOption('.tp-d .tp-durg select', 'urgent'); await page.waitForTimeout(400);
    const uc = calls.filter(c => c.action === 'urgency');
    ok(uc.length === 1 && uc[0].urgency === 'urgent' && /^tinew/.test(uc[0].id), tag + ': the change is one "urgency" write', JSON.stringify(uc));
    ok(await page.$eval('.tp-d .tp-durg select', s => s.value) === 'urgent', tag + ': the task now says דחוף');
    ok(/דחיפות: השבוע ← דחוף/.test(await page.$eval('.tp-d', e => e.textContent)), tag + ': the change is written in the task history');
    if (vp.width < 900) { await page.click('.tp-dbar .tp-ib'); await page.waitForTimeout(200); }
    const after = await page.$$eval('.tp-row', a => a.map(r => r.querySelector('b').textContent + ':' + (r.querySelector('.tp-u') ? r.querySelector('.tp-u').getAttribute('aria-label') : '')));
    ok(after[0] === 'משימה השבוע:דחיפות: דחוף' && after[1] === 'משימה דחוף:דחיפות: דחוף', tag + ': the list follows: the changed task is on top with the new icon label', after.slice(0, 3).join(' | '));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/urgency-${tag}-4-after-change.png` });
    /* a task that is not mine to change shows a label, not a control: the tap on an alert arrives as #team=<id> */
    full.push({ id: 'tiforeign001', type: 'request', title: 'משימה של אחרים', opener: OTHER, assignee: OTHER, status: 'open', urgency: 'today', updated_at: '2026-12-16T08:00:00Z', created_at: '2026-12-16T08:00:00Z', comments: [], history: [] });
    await page.evaluate(() => { location.hash = '#team=tiforeign001'; }); await page.waitForFunction(() => /משימה של אחרים/.test((document.querySelector('.tp-d h3') || {}).textContent || ''), null, { timeout: 4000 }).catch(() => {});
    ok(/משימה של אחרים/.test(await page.$eval('.tp-d h3', e => e.textContent).catch(() => '')), tag + ': a change of the address to #team=<id> opens that task (the alert tap)');
    ok(!(await page.$('.tp-d .tp-durg select')) && (await page.$eval('.tp-d .tp-durg .tp-u', e => e.textContent).catch(() => '')) === 'היום', tag + ': not the opener and not the assignee → a label, no control');
    ok(await page.$eval('.tp-d .tp-durg', e => { const i = e.querySelector('.tp-ui'); return !!i && /u-today/.test(i.className) && !!i.querySelector('svg') && !!(i.compareDocumentPosition(e.querySelector('.tp-u')) & 4); }).catch(() => false), tag + ': that label has the icon in front of it');
    await page.close();
    ok(!errs.length, tag + ': no page errors', errs.join(' | '));
  }
  /* ── 16/12 evening, Richard: "ולמה אין לי בחירת לקוח בתצוגת טלפון". The phone add line, long names, with and without assets/menu.js ── */
  const LONG = 'long@example.test', TEAM = [{ email: ME, name: 'דנה' }, { email: LONG, name: 'אלכסנדרה ברקוביץ' }, { email: OTHER, name: 'יואב' }, { email: 'desk@example.test', name: 'מוקד השיחות' }];
  const EVS = [{ t8: 'aaaaaaaa', name: 'נועה ואיתי בדיקה', date: '2027-01-10' }, { t8: 'bbbbbbbb', name: 'משפחת לדוגמה חתונה ארוכה מאוד', date: '2027-02-02' }];
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) for (const host of ['plain', 'menu']) for (const theme of ['light', 'dark']) {
    if (theme === 'dark' && !(SHOTS && vp.width === 390 && host === 'menu')) continue;   /* dark: the two pictures only */
    const tag = `phone ${vp.width}x${vp.height} ${host}${theme === 'dark' ? ' dark' : ''}`, calls = [];
    const items = [
      { id: 'tiph00000001', type: 'request', title: 'להתקשר לספק הפרחים', opener: OTHER, assignee: ME, status: 'open', updated_at: '2026-12-16T08:00:00Z', urg: 'urgent', ev: 'נועה ואיתי בדיקה', n: 2 },
      { id: 'tiph00000002', type: 'request', title: 'לשלוח הצעת מחיר', opener: LONG, assignee: ME, status: 'in_progress', updated_at: '2026-12-16T08:10:00Z', urg: 'today' },
      { id: 'tiph00000003', type: 'request', title: 'לבדוק רשימת מוזמנים', opener: ME, assignee: ME, status: 'open', updated_at: '2026-12-16T08:20:00Z', urg: 'soon' },
      { id: 'tiph00000004', type: 'request', title: 'לעדכן את דף האירוע', opener: OTHER, assignee: ME, status: 'open', updated_at: '2026-12-16T08:30:00Z', urg: 'week' },
      { id: 'tiph00000005', type: 'request', title: 'לסדר את התיקייה', opener: ME, assignee: ME, status: 'open', updated_at: '2026-12-16T08:40:00Z' }];
    const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.route(u => /\/api\/team$/.test(String(u)), async route => {
      const b = JSON.parse(route.request().postData() || '{}'); calls.push(b);
      const send = o => route.fulfill({ contentType: 'application/json', body: JSON.stringify(o) });
      if (b.op === 'events') return send({ ok: true, events: EVS, leads: [] });
      if (b.action === 'create') { const it = { id: 'tiphnew' + String(calls.length).padStart(5, '0'), type: b.type, title: b.title, text: '', opener: ME, assignee: b.assignee, status: 'open', urgency: b.urgency || 'none', event: b.event || null, updated_at: new Date().toISOString(), created_at: new Date().toISOString(), comments: [], history: [] }; items.push({ id: it.id, type: it.type, title: it.title, opener: ME, assignee: it.assignee, status: 'open', updated_at: it.updated_at, ...(b.event ? { ev: b.event.name } : {}) }); return send({ ok: true, item: it, counts: {} }); }
      return send({ ok: true, me: { email: ME, name: 'דנה', roles: [] }, team: TEAM, items, counts: {}, types: { request: 'בקשה', issue: 'באג' }, status_he: { open: 'פתוח', in_progress: 'בטיפול', done: 'בוצע', closed: 'סגור' }, urgency_he: HE });
    });
    await page.route(u => !String(u).startsWith(`http://localhost:${port}/`) && !/\/api\/team$/.test(String(u)), r => r.fulfill({ status: 204, body: '' }));
    await page.addInitScript(who => { try { sessionStorage.setItem('ishur_tp_who', who); } catch (e) {} }, LONG);
    await page.goto(`http://localhost:${port}/p.html?host=${host}&theme=${theme}`);
    await page.waitForSelector('.tp .tp-row', { timeout: 6000 }); await page.waitForTimeout(250);
    const vis = () => page.$$eval('.tp-add > *', a => a.filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0).map(e => (e.className || e.tagName).split(' ')[0]));
    if (theme === 'light') {
      const v0 = await vis();
      ok(v0.length === 3 && await page.$eval('.tp-add input', e => e.getBoundingClientRect().width) >= 200, tag + ': an empty box shows the box, the microphone and "+" only (the line of three is hidden as one), and the box keeps its width', v0.join(',') + ' · box ' + Math.round(await page.$eval('.tp-add input', e => e.getBoundingClientRect().width)));
      /* the rows on a phone: pictures and tiles, no names */
      const pr = await page.$$eval('.tp-row', a => a.map(r => ({ meta: r.querySelector('.tp-m').textContent, u: r.querySelector('.tp-u') ? r.querySelector('.tp-u').getAttribute('aria-label') : '', av: [...r.querySelectorAll('.tp-ppl .tp-av')].map(e => e.tagName + ':' + e.getAttribute('aria-label') + ':' + (e.tagName === 'IMG' ? e.alt : e.textContent)), arrows: r.querySelectorAll('.tp-ppl .tp-arw').length, over: r.scrollWidth > r.clientWidth })));
      ok(pr.length === 5 && pr.every(r => !/דנה|יואב|אלכסנדרה|ברקוביץ|מוקד|אני/.test(r.meta)), tag + ': no person\'s name on any row', pr.map(r => r.meta).join(' | '));
      ok(pr[0].av.join(' ') === 'IMG:יואב:יואב SPAN:דנה:ד' && pr[0].arrows === 1 && pr[1].av.join(' ') === 'SPAN:אלכסנדרה ברקוביץ:א SPAN:דנה:ד' && pr[2].av.join(' ') === 'SPAN:דנה:ד' && pr[2].arrows === 0, tag + ': a picture where there is one, a letter tile where not, each with its name in aria-label; opener = assignee shows one', JSON.stringify(pr.map(r => r.av)));
      ok(pr.map(r => r.u).join('|') === 'דחיפות: דחוף|דחיפות: היום|דחיפות: בזמן הקרוב|דחיפות: השבוע|' && pr.every(r => !r.over), tag + ': the urgency icons carry their labels, and no row is wider than the list', pr.map(r => r.u).join('|'));
      const cutm = await page.$$eval('.tp-row .tp-m', a => a.map(m => { const b = m.getBoundingClientRect(); return [...m.children].filter(c => !c.classList.contains('tp-cl')).every(c => { const r = c.getBoundingClientRect(); return r.left >= b.left - .5 && r.right <= b.right + .5 && c.scrollWidth <= c.clientWidth + 1; }); }));
      ok(cutm.every(Boolean), tag + ': on a row the icon, the people, the time and the reply count are whole (only a long client name may be shortened)', JSON.stringify(cutm));
    }
    if (SHOTS && vp.width === 390 && host === 'menu') await page.screenshot({ path: `${SHOTS}/phone-390x844-${theme}-1-list.png` });
    await page.fill('.tp-add > input', 'לתאם פגישה'); await page.waitForTimeout(250);
    const g = await page.evaluate(() => {
      const R = e => { const r = e.getBoundingClientRect(); return { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom, w: Math.round(r.width), h: Math.round(r.height) }; };
      const f = document.querySelector('.tp-add'), ev = f.querySelector('.tp-evbtn'), lbl = f.querySelector('.tp-evl'), ww = f.querySelector('.tp-ww'), uw = f.querySelector('.tp-uw');
      return { vw: innerWidth, vh: innerHeight, tp: R(document.querySelector('.tp')), form: R(f), ev: R(ev), who: R(ww), urg: R(uw), cut: lbl.scrollWidth - lbl.clientWidth, lbl: lbl.textContent, opt: getComputedStyle(lbl.querySelector('.tp-evopt')).display, whoTxt: [...ww.querySelectorAll('*')].filter(e => { if (!e.getClientRects().length || e.children.length) return false; for (let n = e; n && n !== ww; n = n.parentElement) if (getComputedStyle(n).opacity === '0') return false; return true; }).map(e => e.textContent).join(''), whoAv: (ww.querySelector('.tp-wf .tp-av') || { getAttribute() { return ''; } }).getAttribute('aria-label'), urgIc: !!uw.querySelector('.tp-ui svg'), evIc: !!ev.querySelector('.tp-evi svg'), rad: [ev, ww, uw].map(e => parseFloat(getComputedStyle(e).borderTopLeftRadius)) };
    });
    if (theme === 'light') {
      const three = [g.ev, g.who, g.urg];
      ok(three.every(r => r.h >= 44 && r.w >= 44) && g.rad.every(r => r <= 8), tag + ': the line shows the client, the person and the urgency, each ≥ 44px, radius ≤ 8px', JSON.stringify(three.map(r => [r.w, r.h])));
      ok(three.every(r => Math.abs(r.y0 - g.ev.y0) < 1) && g.ev.y0 > g.form.y0 + 44, tag + ': the three are on one line, the second of the add row');
      ok(three.every(r => r.x0 >= g.tp.x0 && r.x1 <= g.tp.x1 && r.x0 >= 0 && r.x1 <= g.vw && r.y1 <= g.vh), tag + ': none is outside the panel or the screen', JSON.stringify([g.tp.x0, g.tp.x1, g.vw]));
      ok(g.ev.w >= 120 && g.cut <= 0 && g.evIc, tag + ': the client field is ≥ 120px wide with a person icon, and its word is not cut', `w ${g.ev.w} cut ${g.cut} "${g.lbl}" (${g.opt})`);
      ok(g.who.w <= 64 && g.whoAv === 'אלכסנדרה ברקוביץ' && g.whoTxt === 'א', tag + ': the person is a tile (the name is in aria-label and inside the list), so a long name takes no room', `w ${g.who.w} "${g.whoTxt}" ${g.whoAv}`);
      ok(await page.$eval('.tp-add select:not(.tp-urg)', s => s.value + '|' + [...s.options].map(o => o.textContent).join(',')) === LONG + '|אני,אלכסנדרה ברקוביץ,יואב,מוקד השיחות', tag + ': the list of people keeps the names');
    }
    /* 17/12: the person and the urgency are really operated on the phone line. On a page with assets/menu.js that is a tap on the (see-through) button it draws and a tap in its list. */
    if (theme === 'light') {
      const pick = async (wrap, sel, label, value) => {
        let pop = null;
        if (host === 'menu') { await page.tap(wrap + ' .im-btn'); await page.waitForSelector('.im-pop .im-o', { timeout: 4000 }); await page.waitForTimeout(250); pop = await page.$eval('.im-pop', e => { const r = e.getBoundingClientRect(); return { in: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.width > 0, oh: Math.min(...[...e.querySelectorAll('.im-o')].map(o => Math.round(o.getBoundingClientRect().height))) }; }); await page.tap(`.im-pop .im-o:has-text("${label}")`); }
        else await page.selectOption(sel, value);
        await page.waitForTimeout(250); return pop;
      };
      const whoNow = () => page.evaluate(() => { const w = document.querySelector('.tp-add .tp-ww'), a = w.querySelector('.tp-wf .tp-av'); return w.querySelector('select').value + '|' + a.getAttribute('aria-label') + '|' + (a.tagName === 'IMG' ? 'IMG' : a.textContent) + '|' + w.title; });
      const p1 = await pick('.tp-add .tp-ww', '.tp-add select:not(.tp-urg)', 'יואב', OTHER);
      ok(await whoNow() === OTHER + '|יואב|IMG|למי: יואב', tag + ': a tap on the person tile opens the list, and a pick changes the person, the tile and its label', await whoNow());
      const p2 = await pick('.tp-add .tp-ww', '.tp-add select:not(.tp-urg)', 'אלכסנדרה ברקוביץ', LONG);
      ok(await whoNow() === LONG + '|אלכסנדרה ברקוביץ|א|למי: אלכסנדרה ברקוביץ', tag + ': and a second pick changes it again', await whoNow());
      const p3 = await pick('.tp-add .tp-uw', '.tp-add select.tp-urg', 'היום', 'today');
      ok(await page.$eval('.tp-add .tp-uw', w => w.querySelector('select').value + '|' + w.querySelector('.tp-ui').className) === 'today|tp-ui u-today', tag + ': the urgency control is operated the same way and its icon follows');
      if (host === 'menu') ok([p1, p2, p3].every(p => p && p.in), tag + ': the lists that assets/menu.js opens for the person and the urgency are inside the screen', JSON.stringify([p1, p2, p3]));
    }
    /* the list of clients */
    await page.tap('.tp-evbtn'); await page.waitForSelector('.tp-evpop:not([hidden]) .tp-evo', { timeout: 4000 }); await page.waitForTimeout(200);
    const pop = await page.evaluate(() => { const R = e => e.getBoundingClientRect(), p = R(document.querySelector('.tp-evpop')), t = R(document.querySelector('.tp')), f = R(document.querySelector('.tp-add')); return { x0: p.left, x1: p.right, y0: p.top, y1: p.bottom, w: Math.round(p.width), fw: Math.round(f.width), tp: [t.left, t.right, t.top, t.bottom], vh: innerHeight, vw: innerWidth, o: [...document.querySelectorAll('.tp-evo')].map(e => [e.clientWidth, e.scrollWidth, Math.round(R(e).height), e.textContent]), top: (() => { const e = document.querySelector('.tp-evo'), r = R(e), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && e.contains(hit); })() }; });
    if (theme === 'light') {
      ok(pop.x0 >= pop.tp[0] && pop.x1 <= pop.tp[1] && pop.y0 >= pop.tp[2] && pop.y1 <= pop.tp[3] && pop.y1 <= pop.vh && pop.x1 <= pop.vw, tag + ': the list of clients opens fully inside the panel and the screen', JSON.stringify([pop.x0, pop.x1, pop.y0, pop.y1, pop.tp]));
      ok(pop.w >= pop.fw - 2 && pop.w >= 300, tag + ': the list is as wide as the add line, not as its button', `${pop.w} of ${pop.fw}`);
      ok(pop.o.length === 2 && pop.o.every(o => o[1] <= o[0] && o[2] >= 44) && pop.top, tag + ': each suggestion is whole (not cut), ≥ 44px, and nothing lies over it', JSON.stringify(pop.o.map(o => o.slice(0, 3))));
    }
    if (SHOTS && vp.width === 390 && host === 'menu') await page.screenshot({ path: `${SHOTS}/phone-390x844-${theme}-2-client-list.png` });
    if (theme === 'light') {
      await page.tap('.tp-evo:has-text("משפחת לדוגמה חתונה ארוכה מאוד")'); await page.waitForTimeout(200);
      ok(await page.$eval('.tp-evpop', e => e.hidden) && await page.$eval('.tp-evbtn', e => e.classList.contains('has') && e.querySelector('.tp-evl').textContent) === 'משפחת לדוגמה חתונה ארוכה מאוד', tag + ': a tap on a suggestion picks it and closes the list');
      if (SHOTS && vp.width === 390 && host === 'menu') await page.screenshot({ path: `${SHOTS}/phone-390x844-light-3-client-picked.png` });
      await page.press('.tp-add > input', 'Enter'); await page.waitForTimeout(450);
      const cr = calls.filter(c => c.action === 'create');
      ok(cr.length === 1 && cr[0].event && cr[0].event.name === 'משפחת לדוגמה חתונה ארוכה מאוד' && cr[0].event.t8 === 'bbbbbbbb' && cr[0].assignee === LONG && cr[0].title === 'לתאם פגישה', tag + ': the created task carries the picked client (and the chosen person)', JSON.stringify(cr.map(c => [c.title, c.assignee, c.event])));
      ok(cr.length === 1 && cr[0].urgency === 'today', tag + ': the created task carries the picked urgency', JSON.stringify(cr.map(c => c.urgency)));
      ok((await vis()).length === 3, tag + ': after the add the line of three is hidden again');
      await page.tap('.tp-tabs button[aria-label^="משימות שאני פתחתי"]'); await page.waitForTimeout(250);
      ok(await page.$eval('.tp-row:has-text("לתאם פגישה") .tp-cl', e => e.textContent).catch(() => '') === 'משפחת לדוגמה חתונה ארוכה מאוד', tag + ': and its row (in the list of what I opened) shows that client');
      ok(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(await page.$eval('.tp', e => e.textContent)), tag + ': no emoji');
      ok(!errs.length, tag + ': no page errors', errs.join(' | '));
    }
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
