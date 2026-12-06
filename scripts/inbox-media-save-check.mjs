#!/usr/bin/env node
/* inbox-media-save-check: save buttons on photos/videos + save-as invitation / Save the Date (06/12/2026) in next/inbox.html (05/12/2026).
   Renders the real page against a fixture thread and checks every sender label, the line under the name,
   the owner rows in the timeline and the list rows. No network, no sends.
   Usage: PW_PATH=/path/to/playwright node scripts/inbox-who-check.mjs [shotDir] */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const shotDir = process.argv[2] || '';
const loadPw = async () => { for (const p of [process.env.PW_PATH, 'playwright', 'playwright-core'].filter(Boolean)) { try { return await import(p.startsWith('/') ? pathToFileURL(join(p, 'index.mjs')) : p); } catch (e) { /* next */ } } return null; };
const pw = await loadPw();
if (!pw) { console.log('could not verify: Playwright not importable (set PW_PATH)'); process.exit(2); }
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/json' };
const srv = http.createServer(async (q, r) => { try { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const b = await readFile(join(ROOT, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${srv.address().port}`;


const now = Date.now(), H = 3600e3, P = '972507382838', TOK = '9cc7f9ba-0e65-426b-b7d9-d50848c52bcb';
const PNG = await readFile(join(ROOT, 'logo.png'));
const messages = [
  { ts: now - 3 * H, dir: 'in', type: 'image', ch: 'client', media: { id: '1201410168980912', mime: 'image/png' } },
  { ts: now - 2 * H, dir: 'in', type: 'image', ch: 'client', media: { id: '29512015675073615', mime: 'image/png' } },
  { ts: now - 1 * H, dir: 'in', type: 'text', ch: 'client', text: 'הנה התמונות' },
];
const convs = [{ phone: P, msgs: 3, last_ts: now - H, last_dir: 'in', last_text: 'הנה התמונות', first_ts: now - 3 * H, ch: ['client'], name: 'אלה' }];
const list = { ok: true, conversations: convs, total: 1, counts: { all: 1, client: 1, guests: 0 } };
const thread = { ok: true, phone: P, wa_name: 'אלה', ai_off: true, human: true, messages };
let browser;
try { browser = await pw.chromium.launch({ channel: 'chrome' }); } catch (e) { browser = await pw.chromium.launch(); }
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' · ' + JSON.stringify(extra) : '')); } };
const errs = [], media = [], dls = [];
try {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'he-IL', acceptDownloads: true });
  await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'fixture-key'); } catch (e) {} });
  const page = await cx.newPage();
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', d => d.accept());
  await page.route('**/*', async (rt) => {
    const u = new URL(rt.request().url());
    if (u.origin === base) return rt.continue();
    const hd = { 'access-control-allow-origin': '*' };
    const json = (o) => rt.fulfill({ status: 200, contentType: 'application/json', headers: hd, body: JSON.stringify(o) });
    if (rt.request().method() === 'OPTIONS') return rt.fulfill({ status: 204, headers: { ...hd, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname === '/api/media') { const pd = rt.request().postData() || ''; media.push({ std: /name="purpose"\r\n\r\nstd_image/.test(pd), tok: pd.includes(TOK), img: /name="image"/.test(pd) }); return json({ ok: true }); }
    let b = {}; try { b = JSON.parse(rt.request().postData() || '{}'); } catch (e) {}
    if (u.pathname === '/api/media-dl') { dls.push(b.id); return rt.fulfill({ status: 200, contentType: 'image/png', headers: hd, body: PNG }); }
    if (u.pathname === '/api/inbox-events') return json({ ok: true, events: b.phone === P ? [{ token: TOK, name: 'נעם ונעמה', date: '2027-01-24', std: true }] : [] });
    if (/\/api\/inbox\/state/.test(u.pathname)) return json({ ok: true, phone: P, line: { channel: 'client', kind: 'client', label: 'נועה · 4499' }, window: { open: true }, quiet: { quiet: false } });
    if (/\/api\/inbox\/send/.test(u.pathname)) return json({ ok: false, error: 'fixture-no-send' });
    if (/\/api\/inbox$/.test(u.pathname)) return json(b.phone ? thread : list);
    if (/\/api\/auth\/me/.test(u.pathname)) return json({ ok: true, user: { email: 'x@fixture.test', name: 'בדיקה', roles: ['admin'], pages: 'all' }, menu: [], all_acts: [] });
    return json({ ok: true });
  });
  await page.goto(base + '/next/inbox.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#convList .conv', { timeout: 15000 });
  await page.click('#convList .conv');
  await page.waitForSelector('#thread .msg .msave', { timeout: 10000 });
  await page.waitForTimeout(800);
  const st = await page.$$eval('#thread .msg', els => els.filter(e => e.querySelector('.mact')).map(e => ({ save: !!e.querySelector('.msave'), inv: (e.querySelector('[data-to="invite"]') || {}).textContent || '', std: (e.querySelector('[data-to="std"]') || {}).textContent || '', img: !!e.querySelector('img.pic') })));
  ok(st.length === 2 && st.every(x => x.save), 'both photos have a "שמירה" button', st);
  ok(st.every(x => /שמירה כתמונת ההזמנה/.test(x.inv) && /שמירה כתמונת Save the Date/.test(x.std)), 'client with an event (bought STD): both "save as" actions show', st);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }).catch(() => null), page.click('#thread .msg .msave >> nth=1')]);
  ok(dl && /^תמונה-2838-\d{4}-\d\d-\d\d\.png$/.test(dl.suggestedFilename()), '"שמירה" downloads the file with a proper name', dl && dl.suggestedFilename());
  await page.click('#thread .msg [data-to="std"] >> nth=1');
  await page.waitForTimeout(400);
  const okBtn = await page.$('.ux-dlg.on button.ok');
  if (okBtn) { await okBtn.click(); }
  await page.waitForTimeout(800);
  ok(media.length === 1 && media[0].std && media[0].tok && media[0].img, 'after confirm: posts the image to /api/media as purpose=std_image for the event', media);
  await page.click('#thread .msg [data-to="invite"] >> nth=0');
  await page.waitForTimeout(400);
  const okBtn2 = await page.$('.ux-dlg.on button.ok'); if (okBtn2) await okBtn2.click();
  await page.waitForTimeout(800);
  ok(media.length === 2 && !media[1].std && media[1].tok && media[1].img, 'save as invitation: /api/media without purpose (the invitation image)', media[1]);
  ok(errs.length === 0, 'no script errors', errs);
} finally { await browser.close(); srv.close(); }
console.log(`\n${pass}/${pass + fail} passed${fail ? ' · ' + fail + ' FAILED' : ''}`);
process.exit(fail ? 1 : 0);
