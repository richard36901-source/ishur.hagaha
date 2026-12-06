/* 05/12: inbox.html?embed=1#p=<phone>&only=1 (the frame inside a lead card): the real inbox page with every API stubbed.
   The list of other conversations is hidden, the pane shows, there is no top bar, and the thread of that phone is asked for.
   Run from the repo root: PW_PATH=…/playwright/index.mjs node scripts/inbox-only-check.mjs */
import http from 'http'; import fs from 'fs'; import path from 'path';
const { chromium } = await import(process.env.PW_PATH);
const ROOT = process.cwd(), MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((q, s) => { let p = decodeURIComponent(q.url.split('?')[0]); const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); s.end(fs.readFileSync(f)); }).listen(0);
const BASE = 'http://127.0.0.1:' + server.address().port; let n = 0, fail = 0;
const ok = (c, t, x) => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + t + (c || x == null ? '' : '  [' + x + ']')); };
const P = '972521111111'; let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const cx = await browser.newContext({ viewport: { width: w, height: h } }), page = await cx.newPage(), asked = [], errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message)));
  await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'k'); } catch (e) {} });
  await page.route(/\/api\//, async (r) => { let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {} const u = new URL(r.request().url()); asked.push(u.pathname + ' ' + JSON.stringify(b).slice(0, 200) + ' ' + u.search);
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, conversations: [{ phone: P, name: 'ליד לדוגמה', last: 'שלום', at: new Date().toISOString() }, { phone: '972520000002', name: 'אחר', last: 'היי', at: new Date().toISOString() }], convs: [], messages: [], thread: [], rows: [], users: [], people: [] }) }); });
  await page.goto(BASE + '/next/inbox.html?embed=1#p=' + P + '&only=1', { waitUntil: 'load' }); await page.waitForTimeout(1200);
  const st = await page.evaluate(() => { const v = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; return { only: document.documentElement.classList.contains('only-one'), list: v(document.getElementById('listCol')), pane: v(document.querySelector('.pane')), bar: v(document.querySelector('nav.ibar, .ibar, #ibar')), side: document.documentElement.scrollWidth > innerWidth + 1 }; });
  ok(st.only && !st.list && st.pane, w + ': only this conversation shows, the list of the others is hidden', JSON.stringify(st));
  ok(!st.bar, w + ': no top bar inside the frame'); ok(!st.side, w + ': no sideways scroll');
  ok(asked.some((a) => a.includes(P)), w + ': the page asks for this phone\'s conversation', asked.slice(0, 6).join(' ; '));
  await page.evaluate(() => { location.hash = '#p=972521111111'; }); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !document.documentElement.classList.contains('only-one')), w + ': without only=1 the usual inbox is back');
  ok(!errs.length, w + ': no page errors', errs.join(' | ')); await cx.close();
}
/* 06/12 a person without the inbox page (worker/inbox-scope.js): the Worker refuses the list and a phone that is not a lead with
   403 {error:'not-open'}. The frame shows one quiet line: no key box, no error wording, no composer, and it stops asking. */
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const cx = await browser.newContext({ viewport: { width: w, height: h } }), page = await cx.newPage(), asked = [], errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message)));
  await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'us.' + 'a'.repeat(64)); } catch (e) {} });
  await page.route(/\/api\//, async (r) => { let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {} const u = new URL(r.request().url()); asked.push(u.pathname + (b.phone ? ' ' + b.phone : ''));
    if (/^\/api\/(inbox|human|media-dl)/.test(u.pathname)) return r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'not-open' }) });
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, callers: [], owners: {}, users: [], people: [] }) }); });
  await page.goto(BASE + '/next/inbox.html?embed=1#p=' + P + '&only=1', { waitUntil: 'load' }); await page.waitForTimeout(1500);
  const st = await page.evaluate(() => { const v = (e) => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; return { gate: v(document.getElementById('gate')), composer: v(document.getElementById('composer')), cbar: v(document.getElementById('cbar')), thread: (document.getElementById('thread') || {}).innerText || '', all: document.body.innerText }; });
  ok(!st.gate, w + ' refused: no key box', JSON.stringify(st).slice(0, 200));
  ok(/השיחה הזו לא מוצגת כאן/.test(st.thread), w + ' refused: one quiet line in place of the conversation', st.thread.slice(0, 120));
  ok(!st.composer && !st.cbar, w + ' refused: no composer and no status line');
  ok(!/שגיאה|תקלה|נכשל|המפתח|לא נטען|403/.test(st.all), w + ' refused: no error wording anywhere on the frame', st.all.replace(/\s+/g, ' ').slice(0, 200));
  const before = asked.filter((a) => a.startsWith('/api/inbox')).length; await page.waitForTimeout(11500);
  ok(asked.filter((a) => a.startsWith('/api/inbox')).length === before, w + ' refused: the frame does not keep asking the server', asked.join(' ; ').slice(0, 300));
  ok(!errs.length, w + ' refused: no page errors', errs.join(' | ')); await cx.close();
}
/* 06/12 the rep's real road: the list is refused (403 not-open), the conversation of the lead and its state are handed over
   with scope 'leads'. She sees the messages and the composer, Noa's switch is not offered, and there is no key box. */
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const cx = await browser.newContext({ viewport: { width: w, height: h } }), page = await cx.newPage(), asked = [], errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message)));
  await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'us.' + 'a'.repeat(64)); } catch (e) {} });
  await page.route(/\/api\//, async (r) => { let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) {} const u = new URL(r.request().url()); asked.push(u.pathname + (b.phone ? ' ' + b.phone : ''));
    const j = (o, s) => r.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.pathname === '/api/inbox' && b.phone === P) return j({ ok: true, phone: P, wa_name: 'ליד לדוגמה', nonrelevant: false, ai_off: false, own: null, own_log: [], scope: 'leads', messages: [{ ts: Date.now() - 600e3, dir: 'in', type: 'text', ch: 'client', text: 'שלום, רציתי פרטים על החבילות' }, { ts: Date.now() - 300e3, dir: 'out', type: 'text', ch: 'client', text: 'בשמחה, שולחת עכשיו', ok: true, status: 'sent' }] });
    if (u.pathname === '/api/inbox/state') return j({ ok: true, phone: P, line: { channel: 'client', kind: 'client', phone_id: '1', label: 'נועה · 4499' }, window: { open: true, last_in_ts: Date.now() - 600e3, closes_at: Date.now() + 23 * 3600e3, left_ms: 23 * 3600e3 }, quiet: { quiet: false }, who: { name: 'דנה', email: 'dana@x.co', via: 'google' }, limits: { text: 4096, caption: 1024, media: {} } });
    if (/^\/api\/(inbox|human|media-dl)/.test(u.pathname)) return j({ ok: false, error: 'not-open' }, 403);
    j({ ok: true, callers: [], owners: {}, users: [], people: [] }); });
  await page.goto(BASE + '/next/inbox.html?embed=1#p=' + P + '&only=1', { waitUntil: 'load' }); await page.waitForTimeout(1500);
  const st = await page.evaluate(() => { const v = (e) => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; const sw = document.getElementById('aiSw'); return { gate: v(document.getElementById('gate')), composer: v(document.getElementById('composer')), txt: v(document.getElementById('txt')), ai: v(sw && sw.closest('label')), thread: (document.getElementById('thread') || {}).innerText || '', all: document.body.innerText }; });
  ok(!st.gate, w + ' lead: no key box although the list was refused', JSON.stringify(st).slice(0, 200));
  ok(/רציתי פרטים על החבילות/.test(st.thread) && /שולחת עכשיו/.test(st.thread), w + ' lead: the conversation of the lead shows', st.thread.slice(0, 160));
  ok(st.composer && st.txt, w + ' lead: she can write a reply');
  ok(!st.ai, w + ' lead: Noa\'s switch is not offered');
  ok(!/לא מוצגת כאן|שגיאה|תקלה|המפתח|לא נטען/.test(st.all), w + ' lead: no refusal line and no error wording', st.all.replace(/\s+/g, ' ').slice(0, 200));
  ok(asked.filter((a) => a === '/api/inbox').length <= 2, w + ' lead: the refused list is not asked again and again', asked.join(' ; ').slice(0, 300));
  ok(!errs.length, w + ' lead: no page errors', errs.join(' | ')); await cx.close();
}
await browser.close(); server.close(); console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
