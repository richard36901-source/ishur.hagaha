/* 16/12 Richard: "תוסיף למשימות רמת דחיפות: דחוף / היום / בזמן הקרוב / השבוע / ללא דחיפות" — assets/teampanel.js.
   Serves the repo, loads a bare page with the panel, stubs POST /api/team (stateful; nothing real is written or sent; fake names).
   Checks at 390x844 and 1280x800: a task is added with each urgency, the row shows the label (colour only on דחוף / היום),
   the list is sorted by urgency, the urgency is changed on an open task, targets ≥ 44px, radius ≤ 8px, no page errors.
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
    const rows = await page.$$eval('.tp-row', a => a.map(r => ({ t: r.querySelector('b').textContent, u: (r.querySelector('.tp-u') || {}).textContent || '', c: r.querySelector('.tp-u') ? getComputedStyle(r.querySelector('.tp-u')).color : '', ink: getComputedStyle(r.querySelector('.tp-m')).color })));
    ok(rows.map(r => r.t).join('|') === 'משימה דחוף|משימה היום|משימה בזמן הקרוב|משימה השבוע|משימה ללא דחיפות|משימה ישנה בלי דחיפות', tag + ': the list is sorted urgent → today → soon → week → none (an old task without the field is last)', rows.map(r => r.t).join('|'));
    ok(rows.map(r => r.u).join('|') === 'דחוף|היום|בזמן הקרוב|השבוע||', tag + ': each row shows its label; "ללא דחיפות" shows nothing', rows.map(r => r.u).join('|'));
    ok(rows[0].c !== rows[2].c && rows[1].c !== rows[2].c && rows[0].c !== rows[1].c && rows[2].c === rows[3].c, tag + ': only דחוף and היום carry a colour', rows.slice(0, 4).map(r => r.c).join(' '));
    ok(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(await page.$eval('.tp-body', e => e.textContent)), tag + ': no emoji in the list');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/urgency-${tag}-2-list-sorted.png` });
    /* change it on an open task: "השבוע" → "דחוף" */
    await page.click('.tp-row:has-text("משימה השבוע")'); await page.waitForSelector('.tp-d .tp-durg select', { timeout: 4000 });
    const dsel = await page.$eval('.tp-d .tp-durg select', s => { const r = s.getBoundingClientRect(); return { v: s.value, h: Math.round(r.height), w: Math.round(r.width), rad: parseFloat(getComputedStyle(s).borderTopLeftRadius) }; });
    ok(dsel.v === 'week' && dsel.h >= 44 && dsel.w >= 44 && dsel.rad <= 8, tag + ': the open task shows its urgency in a 44px control', JSON.stringify(dsel));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/urgency-${tag}-3-task-open.png` });
    await page.selectOption('.tp-d .tp-durg select', 'urgent'); await page.waitForTimeout(400);
    const uc = calls.filter(c => c.action === 'urgency');
    ok(uc.length === 1 && uc[0].urgency === 'urgent' && /^tinew/.test(uc[0].id), tag + ': the change is one "urgency" write', JSON.stringify(uc));
    ok(await page.$eval('.tp-d .tp-durg select', s => s.value) === 'urgent', tag + ': the task now says דחוף');
    ok(/דחיפות: השבוע ← דחוף/.test(await page.$eval('.tp-d', e => e.textContent)), tag + ': the change is written in the task history');
    if (vp.width < 900) { await page.click('.tp-dbar .tp-ib'); await page.waitForTimeout(200); }
    const after = await page.$$eval('.tp-row', a => a.map(r => r.querySelector('b').textContent + ':' + ((r.querySelector('.tp-u') || {}).textContent || '')));
    ok(after[0] === 'משימה השבוע:דחוף' && after[1] === 'משימה דחוף:דחוף', tag + ': the list follows: the changed task is on top with the new label', after.slice(0, 3).join(' | '));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/urgency-${tag}-4-after-change.png` });
    /* a task that is not mine to change shows a label, not a control: the tap on an alert arrives as #team=<id> */
    full.push({ id: 'tiforeign001', type: 'request', title: 'משימה של אחרים', opener: OTHER, assignee: OTHER, status: 'open', urgency: 'today', updated_at: '2026-12-16T08:00:00Z', created_at: '2026-12-16T08:00:00Z', comments: [], history: [] });
    await page.evaluate(() => { location.hash = '#team=tiforeign001'; }); await page.waitForFunction(() => /משימה של אחרים/.test((document.querySelector('.tp-d h3') || {}).textContent || ''), null, { timeout: 4000 }).catch(() => {});
    ok(/משימה של אחרים/.test(await page.$eval('.tp-d h3', e => e.textContent).catch(() => '')), tag + ': a change of the address to #team=<id> opens that task (the alert tap)');
    ok(!(await page.$('.tp-d .tp-durg select')) && (await page.$eval('.tp-d .tp-durg .tp-u', e => e.textContent).catch(() => '')) === 'היום', tag + ': not the opener and not the assignee → a label, no control');
    await page.close();
    ok(!errs.length, tag + ': no page errors', errs.join(' | '));
  }
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
