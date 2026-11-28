/* 28/11 Richard: "תעשה שמהטלפון גם אפשר יהיה לכתוב באינבוקס". Phone check of both inboxes at 390x844:
   inbox.html (fetch stubbed with a fixture list + a long thread) and ops.html?mock=1#/inbox.
   Passes when: list → open thread → back works, the composer textarea and its send button sit inside the viewport,
   the textarea's computed font-size is 16px (no iOS focus zoom), and nothing scrolls sideways.
   Usage: node scripts/inbox-mobile-check.mjs [shotDir]   (PW_PATH=/path/to/playwright-core to point at an install;
   uses the installed Google Chrome, no browser download). Exit 0 = every check passed. */
import { readFileSync, existsSync, statSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || join(ROOT, 'docs/ops-screens');
mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const ok = (c, name, extra = '') => { if (!c) fails++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? ' · ' + extra : '')); };

async function loadPlaywright() {
  for (const p of [process.env.PW_PATH, 'playwright', 'playwright-core'].filter(Boolean)) { try { return await import(p.startsWith('/') ? pathToFileURL(join(p, 'index.mjs')) : p); } catch (e) { /* next */ } }
  const base = join(homedir(), '.npm/_npx');
  if (existsSync(base)) for (const d of readdirSync(base)) for (const n of ['playwright', 'playwright-core']) { const p = join(base, d, 'node_modules', n, 'index.mjs'); if (existsSync(p)) { try { return await import(pathToFileURL(p)); } catch (e) { /* next */ } } }
  return null;
}
const pw = await loadPlaywright();
if (!pw) { console.log('could not verify: Playwright not importable (set PW_PATH)'); process.exit(2); }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const srv = createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = join(ROOT, u === '/' ? 'inbox.html' : u); if (!f.startsWith(ROOT) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(0);
const base = `http://127.0.0.1:${srv.address().port}`;

/* fixtures: 14 conversations, one with 60 messages so the thread is longer than the screen */
const now = Date.now(), P = '972500000101';
const convs = Array.from({ length: 14 }, (_, i) => ({ phone: '9725000001' + String(i).padStart(2, '0'), msgs: 3, last_ts: now - i * 3600e3, last_dir: i % 2 ? 'out' : 'in', last_text: 'הודעה אחרונה בשיחה מספר ' + i + ' עם טקסט ארוך שנחתך', first_ts: now - 9 * 864e5, ch: ['client'], name: i % 3 ? 'לקוח ' + i : '', wa_name: 'וואטסאפ ' + i, kind: i % 4 ? 'לקוח' : 'אורח', event: i % 2 ? 'החתונה של דנה ויואב' : '' }));
convs[1].phone = P;
const messages = Array.from({ length: 60 }, (_, i) => ({ ts: now - (60 - i) * 300e3, dir: i % 3 ? 'in' : 'out', type: 'text', ch: 'client', text: i % 5 ? 'הודעה ' + i : 'הודעה ארוכה ' + i + ' עם קישור https://ishur.io/rsvp.html?t=abcdefghijklmnop וטקסט שממשיך הלאה', ok: true, status: 'read', id: 'wamid.' + i, ...(i === 59 ? { dir: 'out', phone_app: true, who: 'ריצ׳רד (מהטלפון)' } : {}) }));
const list = { ok: true, conversations: convs, total: convs.length, counts: { all: 14, client: 12, guests: 2 } };
/* next/inbox.html asks /api/inbox/state for the line, the 24h window and quiet hours before it lets anyone type */
const state = { ok: true, phone: P, line: { channel: 'client', kind: 'client', label: 'נועה · 4499' }, window: { open: true, last_in_ts: now - 600e3, closes_at: now + 20 * 3600e3 }, quiet: { quiet: false, rule: 'clients', until: '09:00' }, who: { name: 'בדיקה' }, limits: { text: 4096, caption: 1024, media: {} } };
const thread = { ok: true, phone: P, wa_name: 'וואטסאפ 1', nonrelevant: false, ai_off: true, ai_off_perm: false, human: true, messages };

let browser;
try { browser = await pw.chromium.launch({ channel: 'chrome' }); } catch (e) { browser = await pw.chromium.launch(); }
const vp = { width: 390, height: 844 };
const inView = (r) => r && r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= vp.width + 0.5 && r.y + r.h <= vp.height + 0.5;
const rect = (pg, sel) => pg.$eval(sel, (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; }).catch(() => null);
const noSideScroll = (pg) => pg.evaluate(() => [document.documentElement.scrollWidth, document.body.scrollWidth, innerWidth]);

console.log('inbox.html @ 390x844');
for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: scheme, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'test-key'); } catch (e) {} });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (rt) => {
    const u = rt.request().url();
    if (/\/api\/inbox\/state/.test(u)) return rt.fulfill({ contentType: 'application/json', body: JSON.stringify(state) });
    if (/\/api\/inbox/.test(u)) { const b = JSON.parse(rt.request().postData() || '{}'); return rt.fulfill({ contentType: 'application/json', body: JSON.stringify(b.phone ? thread : list) }); }
    if (/fonts\.(googleapis|gstatic)/.test(u)) return rt.fulfill({ status: 200, body: '' });
    return rt.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(base + '/next/inbox.html');   /* 28/11: the root page only redirects here now */
  await pg.waitForSelector('#convList .conv', { timeout: 8000 });
  const w0 = await noSideScroll(pg);
  ok(w0[0] <= w0[2] && w0[1] <= w0[2], scheme + ': list has no sideways scroll', w0.join('/'));
  if (scheme === 'light') await pg.screenshot({ path: join(SHOTS, 'inbox-390-list.png') });
  await pg.click('#convList .conv:nth-child(2)');
  await pg.waitForSelector('#thread .msg', { timeout: 8000 });
  const st = await pg.evaluate(() => ({ listHidden: getComputedStyle(document.getElementById('listCol')).display === 'none', back: !!document.getElementById('backBtn').offsetParent, fs: getComputedStyle(document.getElementById('txt')).fontSize, msgs: document.querySelectorAll('#thread .msg').length, atBottom: (() => { const t = document.getElementById('thread'); return t.scrollHeight - t.scrollTop - t.clientHeight < 4; })(), who: [...document.querySelectorAll('#thread .msg .who')].map((x) => x.textContent), bar: (() => { const b = document.querySelector('.ibar'); return b ? getComputedStyle(b).display : 'none'; })() }));
  ok(st.listHidden && st.back, scheme + ': thread replaces the list, back button shown');
  ok(st.msgs === 60, scheme + ': all 60 messages rendered', String(st.msgs));
  ok(st.fs === '16px', scheme + ': composer textarea font-size 16px', st.fs);
  ok(st.atBottom, scheme + ': thread opens scrolled to the newest message');
  ok(st.who.includes('מהטלפון (וואטסאפ)') && !st.who.some((x) => /ריצ/.test(x)), scheme + ': phone-app message labelled neutrally', st.who.join('|'));
  ok(st.bar === 'none', scheme + ': admin tab bar hidden while a thread is open', st.bar);
  for (const sel of ['#txt', '#send', '#tmplBtn']) { const r = await rect(pg, sel); ok(inView(r), scheme + ': ' + sel + ' inside the 390x844 viewport', JSON.stringify(r)); }
  /* nothing on top of the composer: the element at each control's centre is the control itself */
  for (const sel of ['#txt', '#send', '#tmplBtn']) { const top = await pg.$eval(sel, (el) => { const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); const hitL = document.elementFromPoint(b.x + b.width - 6, b.y + b.height - 6); return [hit === el || el.contains(hit), hitL === el || el.contains(hitL), hit && (hit.id || hit.className), hitL && (hitL.id || hitL.className)]; }); ok(top[0] && top[1], scheme + ': ' + sel + ' is not covered by another element', top.slice(2).join('/')); }
  const w1 = await noSideScroll(pg);
  ok(w1[0] <= w1[2] && w1[1] <= w1[2], scheme + ': thread has no sideways scroll', w1.join('/'));
  await pg.tap('#txt'); await pg.fill('#txt', 'בדיקה מהטלפון');
  ok((await pg.$eval('#txt', (t) => t.value)) === 'בדיקה מהטלפון', scheme + ': can type in the composer');
  const r2 = await rect(pg, '#txt'); ok(inView(r2), scheme + ': textarea still inside the viewport after focus', JSON.stringify(r2));
  await pg.screenshot({ path: join(SHOTS, 'inbox-390-thread-' + scheme + '.png') });
  /* reading older messages: the 10 s refresh must not jump back to the bottom */
  await pg.$eval('#thread', (t) => { t.scrollTop = 200; });
  await pg.evaluate(() => document.getElementById('refresh').click()); await pg.waitForTimeout(400);   /* the page's own refresh; its button sits in the header the admin bar replaces */
  const top = await pg.$eval('#thread', (t) => t.scrollTop);
  ok(Math.abs(top - 200) < 5, scheme + ': refresh keeps the reading position', String(top));
  await pg.click('#backBtn');
  ok(await pg.evaluate(() => getComputedStyle(document.getElementById('listCol')).display !== 'none'), scheme + ': back returns to the list');
  ok(errs.length === 0, scheme + ': no page errors', errs.slice(0, 2).join(' | '));
  await ctx.close();
}

console.log('inbox.html @ 1440x900 (desktop unchanged)');
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'test-key'); } catch (e) {} });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (rt) => { const u = rt.request().url(); if (/\/api\/inbox\/state/.test(u)) return rt.fulfill({ contentType: 'application/json', body: JSON.stringify(state) });
    if (/\/api\/inbox/.test(u)) { const b = JSON.parse(rt.request().postData() || '{}'); return rt.fulfill({ contentType: 'application/json', body: JSON.stringify(b.phone ? thread : list) }); } return rt.fulfill({ status: 200, body: '' }); });
  const pg = await ctx.newPage();
  await pg.goto(base + '/next/inbox.html'); await pg.waitForSelector('#convList .conv'); await pg.click('#convList .conv:nth-child(2)'); await pg.waitForSelector('#thread .msg');
  const d = await pg.evaluate(() => ({ list: getComputedStyle(document.getElementById('listCol')).display !== 'none', h: document.getElementById('txt').getBoundingClientRect().height, fs: getComputedStyle(document.getElementById('txt')).fontSize }));
  ok(d.list && d.h > 30 && d.h < 60, 'desktop: list and thread side by side, composer one line', JSON.stringify(d));
  await pg.fill('#txt', 'שורה\nשנייה\nשלישית'); await pg.dispatchEvent('#txt', 'input');
  const h2 = await pg.$eval('#txt', (t) => t.getBoundingClientRect().height);
  ok(h2 > d.h && h2 <= 162, 'desktop: composer grows with the text, capped', String(h2));
  for (const sel of ['#txt', '#send', '#tmplBtn']) { const r = await rect(pg, sel); ok(r && r.y + r.h <= 900 && r.x >= 0, 'desktop: ' + sel + ' on screen', JSON.stringify(r)); }
  await pg.screenshot({ path: join(SHOTS, 'inbox-1440-thread.png') });
  await ctx.close();
}

console.log('ops.html?mock=1#/inbox @ 390x844');
{
  const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (rt) => rt.fulfill({ status: 200, body: '' }));
  /* every mock thread 60 messages long: a short thread hides the bug where the composer is pushed below the fold */
  await ctx.route(/\/fixtures\/ops\/thread\.json/, (rt) => {
    const d = JSON.parse(readFileSync(join(ROOT, 'fixtures/ops/thread.json'), 'utf8'));
    for (const t of Object.values(d.by_phone)) { const m0 = t.messages[0] || { dir: 'in', type: 'text', ch: t.channel }; const t0 = Date.parse('2026-11-03T06:00:00Z'); t.messages = Array.from({ length: 60 }, (_, i) => ({ ...m0, id: 'm' + i, ts: t0 + i * 120e3, at: new Date(t0 + i * 120e3).toISOString(), dir: i % 3 ? 'in' : 'out', text: 'הודעה ' + i + (i % 4 ? '' : ' עם עוד קצת טקסט כדי שהבועה תהיה גבוהה יותר משורה אחת') })); }
    return rt.fulfill({ contentType: 'application/json', body: JSON.stringify(d) });
  });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(base + '/ops.html?mock=1#/inbox');
  await pg.waitForSelector('#main .conv', { timeout: 8000 });
  /* a conversation with an open window, so the free-text composer shows (quiet hours would show the morning one) */
  const n = await pg.$$eval('#main .conv', (x) => x.length);
  let done = false;
  for (let i = 0; i < n && !done; i++) {
    await pg.$$eval('#main .conv', (x, j) => x[j].click(), i);
    await pg.waitForSelector('#main .bub, #main .ibx-th .empty', { timeout: 6000 });
    await pg.waitForSelector('#ibx-txt', { timeout: 3000 }).catch(() => {});
    done = !!(await pg.$('#ibx-txt'));
    if (!done) await pg.click('#main [data-act=ibx-back]').catch(() => {});
  }
  ok(done, 'ops: a thread with a composer opened');
  const lay = await pg.evaluate(() => [document.querySelector('.ibx-list').offsetParent === null, !!document.querySelector('.ibx-back').offsetParent, getComputedStyle(document.getElementById('ibx-txt')).fontSize]);
  ok(lay[0] && lay[1], 'ops: thread replaces the list, back button shown');
  ok(lay[2] === '16px', 'ops: composer textarea font-size 16px', lay[2]);
  const btn = (await pg.$('#main .compose [data-act=ibx-send]')) ? '#main .compose [data-act=ibx-send]' : '#main .compose .row .btn';
  for (const sel of ['#ibx-txt', btn]) { const r = await rect(pg, sel); ok(inView(r), 'ops: ' + sel + ' inside the viewport without scrolling', JSON.stringify(r)); }
  /* the "נתוני דמה" badge exists only with ?mock=1 (app.js), never in production: set aside before the cover check */
  await pg.$eval('.mode-mock', (m) => { m.style.display = 'none'; }).catch(() => {});
  for (const sel of ['#ibx-txt', btn]) { const top = await pg.$eval(sel, (el) => { const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return [hit === el || el.contains(hit), hit && (hit.id || hit.className)]; }); ok(top[0], 'ops: ' + sel + ' is not covered by another element', String(top[1])); }
  const tb = await rect(pg, '.tabbar'); const tx = await rect(pg, '#ibx-txt');
  ok(tb && tx && tx.y + tx.h <= tb.y + 0.5, 'ops: composer sits above the bottom tab bar', JSON.stringify({ tb, tx }));
  const w = await noSideScroll(pg); ok(w[0] <= w[2], 'ops: no sideways scroll', w.join('/'));
  ok(await pg.evaluate(() => /שלח/.test(document.querySelector('#main .compose').textContent) || !!document.querySelector('#main [data-act=ibx-queue]')), 'ops: send still needs the typed word (or is a morning queue)');
  const spill = await pg.$$eval('#main .bub', (bs) => bs.filter((b) => b.scrollHeight > b.clientHeight + 1).length);
  ok(spill === 0, 'ops: no bubble spills out of its box', spill + ' spill');
  await pg.screenshot({ path: join(SHOTS, 'ops-inbox-390-thread.png') });
  /* the typed-word rule: send opens the confirm dialog on top of the thread pane, its button stays disabled until שלח is typed */
  if (await pg.$('#main [data-act=ibx-send]')) {
    await pg.fill('#ibx-txt', 'בדיקה מהטלפון');
    await pg.click('#main [data-act=ibx-send]');
    await pg.waitForSelector('.dialog #dlg-in', { timeout: 4000 });
    const dlg = await pg.evaluate(() => { const i = document.querySelector('.dialog #dlg-in'), y = document.querySelector('.dialog [data-act=dlg-yes]'), b = i.getBoundingClientRect(); const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { dis: y.getAttribute('aria-disabled') === 'true' || y.disabled, fs: getComputedStyle(i).fontSize, top: hit === i || i.contains(hit), r: { x: b.x, y: b.y, w: b.width, h: b.height } }; });
    ok(dlg.dis, 'ops: confirm disabled until the word is typed');
    ok(dlg.top && inView(dlg.r), 'ops: confirm input on top of the thread pane, inside the viewport', JSON.stringify(dlg.r));
    ok(dlg.fs === '16px', 'ops: confirm input font-size 16px', dlg.fs);
    await pg.fill('.dialog #dlg-in', 'שלח');
    ok(await pg.$eval('.dialog [data-act=dlg-yes]', (y) => !(y.getAttribute('aria-disabled') === 'true' || y.disabled)), 'ops: typing שלח enables the confirm');
    await pg.screenshot({ path: join(SHOTS, 'ops-inbox-390-confirm.png') });
    await pg.click('.dialog [data-act=dlg-no]');
  } else ok(false, 'ops: free-text send button present');
  ok(errs.length === 0, 'ops: no page errors', errs.slice(0, 2).join(' | '));
  await ctx.close();
}
await browser.close(); srv.close();
console.log(fails ? `FAIL: ${fails} check(s)` : 'PASS');
process.exit(fails ? 1 : 0);
