#!/usr/bin/env node
/* inbox-who-check: "who handles, who spoke when" in next/inbox.html (05/12/2026).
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

const now = Date.now(), H = 3600e3, P = '972500000201', P2 = '972500000202', P3 = '972500000203';
const at = (hAgo) => now - hAgo * H;
const messages = [
  { ts: at(50), dir: 'out', type: 'template', ch: 'client', text: 'ברוכים הבאים', ok: true, id: 'm1', who: 'נועה (מערכת)' },
  { ts: at(49), dir: 'in', type: 'text', ch: 'client', text: 'היי, יש לי שאלה' },
  { ts: at(48), dir: 'out', type: 'text', ch: 'client', text: 'בטח, מה השאלה?', ok: true, id: 'm2', who: 'שלו' },
  { ts: at(30), dir: 'out', type: 'text', ch: 'client', text: 'עונה מהטלפון', ok: true, id: 'm3', who: 'מהטלפון (וואטסאפ)', phone_app: true },
  { ts: at(29), dir: 'out', type: 'text', ch: 'client', text: 'תודה שפניתם', ok: true, id: 'm4', who: 'הודעה אוטומטית (אפליקציית וואטסאפ)', phone_app: true, app_auto: true },
  { ts: at(28), dir: 'out', type: 'text', ch: 'client', text: 'שם ישן', ok: true, id: 'm5', who: 'ריצ׳רד' },
  { ts: at(27), dir: 'out', type: 'text', ch: 'client', text: 'בלי שם', ok: true, id: 'm6' },
  { ts: at(26), dir: 'out', type: 'text', ch: 'client', text: 'נכשלה', ok: false, error: 'x', who: 'דנה' },
  { ts: at(3), dir: 'out', type: 'text', ch: 'client', text: 'תזכורת', ok: true, id: 'm7', who: 'נועה (מענה אוטומטי)' },
  { ts: at(2), dir: 'in', type: 'text', ch: 'client', text: 'ומה עם המחיר?' },
];
const convs = [
  { phone: P, msgs: 10, last_ts: at(2), last_dir: 'in', last_text: 'ומה עם המחיר?', first_ts: at(50), ch: ['client'], name: 'לקוחה א' },
  { phone: P2, msgs: 2, last_ts: at(5), last_dir: 'out', last_who: 'שלו', last_text: 'נדבר מחר', first_ts: at(9), ch: ['client'], name: 'לקוח ב' },
  { phone: P3, msgs: 2, last_ts: at(6), last_dir: 'out', last_who: 'שיר (מערכת)', last_text: 'הזמנה', first_ts: at(9), ch: ['guests'], name: 'אורח ג', gnum: '6673' },
  { phone: '972500000206', msgs: 2, last_ts: at(6.5), last_dir: 'out', last_who: 'מאנדיי', last_text: 'ניסינו להשיג', first_ts: at(9), ch: ['guests'], name: 'אורח ו', gnum: '9799' },
  { phone: '972500000204', msgs: 2, last_ts: at(7), last_dir: 'out', last_who: 'מהטלפון (וואטסאפ)', last_text: 'מהנייד', first_ts: at(9), ch: ['client'], name: 'לקוח ד' },
  { phone: '972500000205', msgs: 2, last_ts: at(8), last_dir: 'out', last_text: 'ישן', first_ts: at(9), ch: ['client'], name: 'לקוח ה' },
];
const list = { ok: true, conversations: convs, total: convs.length, counts: { all: 6, client: 4, guests: 2 } };
const state = { ok: true, phone: P, line: { channel: 'client', kind: 'client', label: 'נועה · 4499' }, window: { open: true, last_in_ts: at(2), closes_at: now + 20 * H }, quiet: { quiet: false, rule: 'clients', until: '09:00' }, who: { name: 'בדיקה' }, limits: { text: 4096, caption: 1024, media_mb: 16 }, templates: [] };
const thread = { ok: true, phone: P, wa_name: '', nonrelevant: false, ai_off: true, ai_off_perm: false, human: true, own: { owner: '972500000900', name: 'דנה', at: new Date(at(40)).toISOString() }, own_log: [{ at: new Date(at(47)).toISOString(), name: 'שלו', by: 'ריצ׳רד' }, { at: new Date(at(40)).toISOString(), name: 'דנה', by: 'שלו' }], messages };
const callers = { ok: true, me: null, callers: [{ phone: '972500000900', name: 'דנה' }, { phone: '972500000901', name: 'שלו' }], shifts: [], owners: { [P]: { owner: '972500000900', name: 'דנה' } } };

let browser;
try { browser = await pw.chromium.launch({ channel: 'chrome' }); } catch (e) { browser = await pw.chromium.launch(); }
let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' · ' + JSON.stringify(extra) : '')); } };
const errs = [];
try {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'he-IL' });
  await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'fixture-key'); } catch (e) {} });
  const page = await cx.newPage();
  page.on('pageerror', e => errs.push(String(e)));
  const posts = [];
  await page.route('**/*', async (rt) => {
    const u = new URL(rt.request().url());
    if (u.origin === base) {
      return rt.continue();
    }
    const json = (o) => rt.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
    if (rt.request().method() === 'OPTIONS') return rt.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    let b = {}; try { b = JSON.parse(rt.request().postData() || '{}'); } catch (e) {}
    posts.push({ path: u.pathname, body: b });
    if (/\/api\/inbox\/state/.test(u.pathname)) return json(state);
    if (/\/api\/inbox\/send/.test(u.pathname)) return json({ ok: false, error: 'fixture-no-send' });
    if (/\/api\/inbox$/.test(u.pathname)) return json(b.phone ? (b.phone === P ? thread : { ok: true, phone: b.phone, messages: [] }) : b.channel ? { ...list, conversations: convs.filter(c => c.ch.includes(b.channel)) } : list);
    if (/\/api\/callers/.test(u.pathname)) return json(callers);
    if (/\/api\/auth\/me/.test(u.pathname)) return json({ ok: true, user: { email: 'x@fixture.test', name: 'בדיקה', roles: ['admin'], pages: 'all' }, menu: [], all_acts: [] });
    return json({ ok: true });
  });
  await page.goto(base + '/next/inbox.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#convList .conv', { timeout: 15000 });

  console.log('list rows');
  const rows = await page.$$eval('#convList .conv', els => els.map(e => ({ t: e.querySelector('.prev').textContent, waiting: e.classList.contains('waiting'), own: (e.querySelector('.own') || {}).textContent || '' })));
  ok(rows[0].waiting && !/↩/.test(rows[0].t), 'customer wrote last: row is marked "waiting", no sender prefix', rows[0]);
  ok(rows[0].own === 'דנה', 'row shows the owner name', rows[0]);
  ok(/^↩ שלו: נדבר מחר/.test(rows[1].t) && !rows[1].waiting, 'a person answered last: "↩ שלו:"', rows[1]);
  ok(/^↩ אוטומטי: הזמנה/.test(rows[2].t), 'automatic message last: "↩ אוטומטי:"', rows[2]);
  ok(/^↩ אוטומטי: ניסינו להשיג/.test(rows[3].t), 'a monday automation is automatic, not a person', rows[3]);
  ok(/^↩ מהטלפון: מהנייד/.test(rows[4].t), 'phone app last: "↩ מהטלפון:"', rows[4]);
  ok(/^↩ ישן$/.test(rows[5].t), 'old row without a stored sender: no invented name', rows[5]);
  ok(await page.$eval('#numF', e => e.hidden), 'the number chips are hidden outside the guests tab');

  ok((await page.textContent('#waitN')) === '(1)', 'the "מחכות לתשובה" chip counts the rows where the customer wrote last', await page.textContent('#waitN'));
  await page.click('#waitBtn');
  ok((await page.locator('#convList .conv').count()) === 1 && (await page.getAttribute('#waitBtn', 'aria-pressed')) === 'true', 'the chip leaves only the waiting conversations');
  await page.click('#waitBtn');
  ok((await page.locator('#convList .conv').count()) === 6, 'pressing it again shows all conversations');
  await page.click('#tabGuests'); await page.waitForFunction(() => !document.getElementById('numF').hidden);
  const chips = await page.$$eval('#numF button', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
  ok(chips.join('|') === 'שני המספרים|6673 (1)|9799 (1)', 'guests tab: a chip per guest number with its count', chips);
  await page.click('#numF button[data-num="9799"]');
  const only = await page.$$eval('#convList .conv .cname', els => els.map(e => e.textContent));
  ok(only.length === 1 && /אורח ו/.test(only[0]) && /9799/.test(only[0]), 'the 9799 chip leaves only the conversations on that number, and the row carries the number', only);
  await page.click('#tabAll'); await page.waitForFunction(() => document.querySelectorAll('#convList .conv').length === 6);
  console.log('thread');
  await page.click('#convList .conv');
  await page.waitForSelector('#thread .msg', { timeout: 15000 });
  await page.waitForFunction(() => !document.getElementById('pTalk').hidden);
  const whos = await page.$$eval('#thread .msg', els => els.map(e => ({ txt: (e.querySelector('.txt') || {}).textContent || '', who: (e.querySelector('.who') || {}).textContent || '', kind: (e.querySelector('.who') || { dataset: {} }).dataset.kind || '', tip: (e.querySelector('.who') || {}).title || '' })));
  const by = (t) => whos.find(w => w.txt.includes(t)) || {};
  ok(by('ברוכים הבאים').who === 'אוטומטי · נועה (מערכת)' && by('ברוכים הבאים').kind === 'auto', 'system message reads "אוטומטי · נועה (מערכת)"', by('ברוכים הבאים'));
  ok(by('בטח, מה השאלה').who === 'שלו' && by('בטח, מה השאלה').kind === 'person', 'a person: her name', by('בטח, מה השאלה'));
  ok(by('עונה מהטלפון').who === 'מהטלפון (וואטסאפ)' && by('עונה מהטלפון').kind === 'phone' && /לא יודעת מי כתב/.test(by('עונה מהטלפון').tip), 'phone app: neutral label "מהטלפון (וואטסאפ)" + honest tooltip', by('עונה מהטלפון'));
  ok(by('תודה שפניתם').who === 'אוטומטי · אפליקציית וואטסאפ' && by('תודה שפניתם').kind === 'auto', 'phone app automatic reply is automatic', by('תודה שפניתם'));
  ok(by('שם ישן').who === 'ריצארד', 'old spelling is shown as ריצארד', by('שם ישן'));
  ok(by('בלי שם').who === '', 'no stored sender: no label', by('בלי שם'));
  ok(by('היי, יש לי שאלה').who === '', 'incoming message has no sender label', by('היי, יש לי שאלה'));
  const talk = await page.$$eval('#pTalk span[data-k]', els => Object.fromEntries(els.map(e => [e.dataset.k, e.textContent])));
  ok(/^מטפלת: דנה · מאז /.test(talk.own || ''), 'line: owner + since', talk.own);
  ok(/^הלקוח כתב: היום |^הלקוח כתב: אתמול /.test(talk.in || ''), 'line: when the customer wrote last', talk.in);
  ok(/^ענה אחרון מאיתנו: ריצארד · /.test(talk.human || ''), 'line: last human answer = ריצארד (the failed one from דנה and the nameless one do not count)', talk.human);
  ok(/^אוטומטי אחרון: /.test(talk.auto || ''), 'line: last automatic message', talk.auto);
  ok(talk.wait === 'מחכה לתשובה מאיתנו', 'line: customer wrote after our last message → "מחכה לתשובה מאיתנו"', talk.wait);
  const sys = await page.$$eval('#thread .sysrow', els => els.map(e => e.textContent));
  ok(sys.length === 2 && /^השיחה שויכה לשלו · על ידי ריצארד · \d\d:\d\d$/.test(sys[0]) && /^השיחה שויכה לדנה · על ידי שלו/.test(sys[1]), 'owner changes sit in the timeline, in order', sys);
  const order = await page.$$eval('#thread > *', els => els.map(e => e.className.includes('sysrow') ? 'S' : e.className.includes('msg') ? (e.querySelector('.txt') || {}).textContent || 'm' : '').filter(Boolean));
  const iS1 = order.indexOf('S'), iQ = order.findIndex(x => x.includes('בטח, מה השאלה')), iPh = order.findIndex(x => x.includes('עונה מהטלפון'));
  ok(iQ > -1 && iS1 > iQ && iS1 < iPh, 'the first owner row sits between the messages of its time', { iS1, iQ, iPh });
  if (shotDir) await page.screenshot({ path: join(shotDir, 'inbox-who-desktop.png') });

  console.log('second paint keeps the line; another conversation clears it');
  await page.evaluate(() => new Promise(r => setTimeout(r, 300)));
  ok(await page.$eval('#pTalk', e => !e.hidden && e.children.length >= 4), 'line still there after the list refresh');
  await page.click('#convList .conv:nth-child(2)');
  await page.waitForFunction(() => document.getElementById('pName').textContent.includes('לקוח ב'));
  await page.evaluate(() => new Promise(r => setTimeout(r, 400)));
  const t2 = await page.$eval('#pTalk', e => e.textContent);
  ok(!/דנה|ריצארד/.test(t2), 'the other conversation does not show the first one\'s line', t2);
  ok(!posts.some(p => /inbox\/send/.test(p.path)), 'no send request was made');
  ok(errs.length === 0, 'no page errors', errs);

  console.log('mobile 390');
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' });
  await m.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'fixture-key'); } catch (e) {} });
  const mp = await m.newPage();
  await mp.route('**/*', async (rt) => {
    const u = new URL(rt.request().url()); if (u.origin === base) return rt.continue();
    const json = (o) => rt.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
    if (rt.request().method() === 'OPTIONS') return rt.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    let b = {}; try { b = JSON.parse(rt.request().postData() || '{}'); } catch (e) {}
    if (/\/api\/inbox\/state/.test(u.pathname)) return json(state);
    if (/\/api\/inbox$/.test(u.pathname)) return json(b.phone ? thread : list);
    if (/\/api\/callers/.test(u.pathname)) return json(callers);
    if (/\/api\/auth\/me/.test(u.pathname)) return json({ ok: true, user: { email: 'x@fixture.test', name: 'בדיקה', roles: ['admin'], pages: 'all' }, menu: [], all_acts: [] });
    return json({ ok: true });
  });
  await mp.goto(base + '/next/inbox.html', { waitUntil: 'domcontentloaded' });
  await mp.waitForSelector('#convList .conv'); await mp.click('#convList .conv');
  await mp.waitForFunction(() => !document.getElementById('pTalk').hidden);
  const box = await mp.$eval('#pTalk', e => { const r = e.getBoundingClientRect(); return { x: r.x, w: r.width, right: r.right, sw: document.documentElement.scrollWidth }; });
  ok(box.x >= 0 && box.right <= 390.5 && box.sw <= 390, 'the line fits a 390px screen, no sideways scroll', box);
  if (shotDir) await mp.screenshot({ path: join(shotDir, 'inbox-who-mobile.png') });
} finally { await browser.close(); srv.close(); }
console.log(`\n${pass} passed, ${fail} failed`);
console.log(fail ? 'FAIL' : 'PASS');
process.exit(fail ? 1 : 0);
