// node scripts/leads-popup-check.mjs [shots-dir]
// 05/12 the leads screen's updates window (next/leads.html #lup) in a real browser, every /api/ call answered here:
// nothing reaches monday, WhatsApp, Grow or a phone line. Pass condition: the last line reads "N passed, 0 failed".
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = [path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs')].find(p => fs.existsSync(p));
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 300) + ']' : '')); };

const STATUSES = ['חדש', 'נשלח פרטים', 'לא ענה', 'שיחה חוזרת', 'סגר', 'לא רלוונטי'];
const COLORS = { status: { 'חדש': '#579BFC', 'נשלח פרטים': '#FDAB3D', 'לא ענה': '#E2445C', 'שיחה חוזרת': '#9D50DD', 'סגר': '#00C875', 'לא רלוונטי': '#C4C4C4' }, owner: { 'שלו': '#FF158A', 'ריצארד': '#0086C0' } };
const mk = (id, name, phone, o = {}) => ({ id, item_id: id.slice(1), name, phone, phone_text: '', event: 'חתונה', guests: 300, visits: 2, stage: 'שלח טופס', package: '', price: null, source: 'fb / paid', ad: '', status: 'שיחה חוזרת', owner: 'שלו', dial: false, notes: '', next: '', touch_text: '', group: 'לידים', created_at: '2026-12-01T08:00:00Z', first_at: '2026-12-01', m_at: '2026-12-01T08:00:00Z', touch_at: '2026-12-01T08:00:00Z', email: '', client_token: '', ...o });
let LEADS, calls, saveAnswer, sendAnswer, FACTS;
const reset = () => { LEADS = [mk('m1', 'דנה לוי', '972521111111', { notes: '01.12 שלו · דיברנו, רוצה הצעה\nנכתב במאנדיי: לחזור בערב' }), mk('m2', 'יוסי כהן', '972522222222', { status: 'חדש', guests: null, first_at: '2026-12-03T09:30:00Z', touch_text: 'נועה · 28/11 · ' + 'טקסט ארוך מאוד של עדכון אחרון '.repeat(8) }), mk('m3', 'בלי טלפון', '', { phone_text: '12345', status: 'חדש' })]; calls = []; saveAnswer = null; sendAnswer = null; FACTS = { m1: { records: 150 } }; };
function answer(p, b, method) {
  const name = p.replace(/^\/api\//, '').split('?')[0];
  calls.push({ name, method, b });
  if (name === 'crm/leads/board') return { ok: true, monday: 'ok', items: LEADS, cursor: Date.now(), synced_at: new Date().toISOString(), statuses: STATUSES, owners: ['שלו', 'ריצארד'], colors: COLORS };
  if (name === 'crm/leads/changes') return { ok: true, monday: 'ok', cursor: Date.now(), synced_at: new Date().toISOString(), items: [], deleted: [] };
  if (name === 'leads-monday') return { ok: true, updates: [{ text: 'עדכון ממאנדיי', who: 'נועה', at: '2026-12-02T09:00:00Z' }] };
  if (name === 'leads') return { ok: true, leads: [] };
  if (name === 'rep-call') { if (!repCan) return { ok: true, can_dial: false, reason: 'role' }; if (b && b.action === 'dial') return { ok: true, call: { id: 'c1', state: 'ringing_rep', name: 'דנה לוי', to: b.phone } }; if (b && b.action === 'get') return { ok: true, call: { id: 'c1', state: 'ringing_rep', name: 'דנה לוי' } }; return { ok: true, can_dial: true }; }
  const m = /^crm\/leads\/(m\d+)(?:\/(call-log|quote|send|tried-reach))?$/.exec(name);
  if (m) {
    const l = LEADS.find(x => x.id === m[1]); if (!l) return { __status: 404, ok: false, error: 'not-found' };
    if (!m[2] && method !== 'POST') return { ok: true, lead: l, notes: [{ at: '2026-12-01T10:00:00Z', author: 'שלו', text: 'דיברנו, רוצה הצעה' }], activities: [{ at: '2026-12-01T09:00:00Z', kind: 'status', text: 'סטטוס: חדש → שיחה חוזרת', meta: { who: 'ריצארד' } }], facts: FACTS[l.id] || {}, quote: null };
    if (m[2] === 'call-log') {
      if (saveAnswer) { const f = saveAnswer; saveAnswer = null; return f(l); }
      if (b.status) l.status = b.status; if (b.next) l.next = b.next;
      FACTS[l.id] = { ...(FACTS[l.id] || {}), ...(b.facts || {}) };
      return { ok: true, lead: { ...l }, facts: FACTS[l.id], reach: b.reach ? { ok: true, state: 'sent', he: 'נשלח' } : null, saved_at: new Date().toISOString() };
    }
    if (m[2] === 'quote') return { ok: true, link: 'https://pay.test/q1', quote: { id: 'q1', sum: 590, description: b.records + ' רשומות בסיס' }, suggested_text: 'היי דנה 🙂\nמצרפת את הקישור לתשלום: ' + b.records + ' רשומות · ₪590\nhttps://pay.test/q1' };
    if (m[2] === 'send') { if (sendAnswer) return sendAnswer(b); return b.confirm === true ? { ok: true, sent: true } : { ok: true, preview: true, confirm_required: true, to: '052*****111', text: b.text }; }
    if (m[2] === 'tried-reach') return { ok: true, state: 'sent', he: 'נשלח' };
    return { ok: true, lead: l, saved_at: new Date().toISOString() };
  }
  return { ok: true };
}
let repCan = false;
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme) {
  reset();
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: H, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/admin/home') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(answer(c.p, c.b, c.b ? 'POST' : 'GET')) })) }) });
    const o = answer(u.pathname + u.search, b, rq.method()), st = (o && o.__status) || 200; if (o) delete o.__status;
    return route.fulfill({ status: st, contentType: 'application/json', headers: H, body: JSON.stringify(o) });
  });
  await page.goto(base + '/next/leads.html');
  await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(400);
  return { cx, page, errs };
}
const shown = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').length, sel);
const maxRadius = (page, sel) => page.evaluate((sel) => { let m = 0, who = ''; document.querySelectorAll(sel).forEach(r => { [r, ...r.querySelectorAll('*')].forEach(el => { if (!el.getClientRects().length) return; const v = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0; if (v > m) { m = v; who = el.tagName + '.' + el.className; } }); }); return [m, who]; }, sel);
const posts = (kind, from = 0) => calls.slice(from).filter(c => c.method === 'POST' && new RegExp('^crm/leads/m\\d+/' + kind + '$').test(c.name));

for (const scheme of ['light', 'dark']) {
  console.log('\nחלון העדכונים 1440x900-' + scheme);
  const { page, cx, errs } = await open({ width: 1440, height: 900 }, scheme);
  const R = '#rows .lead[data-p="m1"]';
  ok(await shown(page, R + ' .upb') === 1 && (await page.$eval(R + ' .upb', b => b.textContent.trim())) === '2', 'the row has an updates bubble with the number of notes', await page.$eval(R + ' .upb', b => b.textContent.trim()));
  ok(await shown(page, '#rows .lead[data-p="m2"] .upb') === 1 && (await page.$eval('#rows .lead[data-p="m2"] .upb', b => b.textContent.trim())) === '', 'a lead without notes still has the bubble, without a number');
  ok(await shown(page, '#lup') === 0, 'the window is closed until the bubble is pressed');
  await page.click(R + ' .upb'); await page.waitForSelector('#lup.in'); await page.waitForTimeout(500);
  const g = await page.evaluate(() => { const r = document.getElementById('luIn').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(innerWidth - r.right), t: Math.round(r.top), b: Math.round(innerHeight - r.bottom), w: Math.round(r.width), role: document.getElementById('luIn').getAttribute('role'), lock: getComputedStyle(document.documentElement).overflow, title: document.getElementById('luN').textContent }; });
  ok(Math.abs(g.l - g.r) <= 2 && Math.abs(g.t - g.b) <= 2 && g.w <= 980 && g.l > 100 && g.role === 'dialog', 'the bubble opens a window in the middle of the screen', JSON.stringify(g));
  ok(g.title === 'דנה לוי' && g.lock === 'hidden', 'the window is about this lead and the page behind does not scroll', g.title);
  ok(await shown(page, '#lsheet') === 0 && !(await page.$eval('#more-m1', m => m.classList.contains('on'))), 'the bubble opens only the window: no sheet, no drawer under the row');
  const feed = await page.$$eval('#luFeed .lu-e', es => es.map(e => ({ who: e.querySelector('.lh b').textContent, tag: (e.querySelector('.lh i') || {}).textContent || '', time: !!e.querySelector('time'), text: e.querySelector('p').textContent, cls: e.className })));
  ok(feed.length === 4, 'the log lists our note, monday\'s update, the history line and the monday-only note line', feed.map(f => f.who + ':' + f.text).join(' | '));
  ok(feed[0].who === 'נועה' && feed[0].tag === 'מאנדיי' && feed[1].who === 'שלו' && feed[1].text === 'דיברנו, רוצה הצעה' && feed[2].who === 'ריצארד', 'every update carries the name of who wrote it, newest first', feed.map(f => f.who).join());
  ok(feed.slice(0, 3).every(f => f.time) && feed[3].text === 'נכתב במאנדיי: לחזור בערב' && !feed.some((f, i) => i > 1 && /דיברנו/.test(f.text)), 'dated entries show their time; a note already in our log is not listed twice');
  ok(/150/.test(await page.$eval('#luS', s => s.textContent)) && (await page.$eval('#luForm [data-c="records"]', i => i.value)) === '150' && (await page.$eval('#luForm [data-c="guests"]', i => i.value)) === '300', 'the fixed fields come filled with what is known (300 guests, 150 records)');
  ok(await shown(page, '#lup select, #lup input[type=date]') === 0, 'no native select or date input in the window');
  const [rad, who] = await maxRadius(page, '#lup'); ok(rad <= 8, 'radius ≤ 8px in the window', rad + 'px ' + who);
  if (shots) await page.screenshot({ path: path.join(shots, 'lup-1440-' + scheme + '.png') });

  /* an empty save says so and asks monday nothing */
  let c0 = calls.length;
  await page.click('#lup [data-usave]'); await page.waitForTimeout(150);
  ok(posts('call-log', c0).length === 0 && /אין מה לשמור/.test(await page.$eval('#luForm .lu-msg', m => m.textContent)), 'an empty update is not sent; the form says what is missing');

  /* a call that was not answered: one tap marks it, the status follows, one save */
  await page.click('#lup [data-oc="לא ענה"]'); await page.waitForTimeout(100);
  ok(await page.$eval('#lup [data-cst="לא ענה"]', b => b.getAttribute('aria-pressed') === 'true') && await page.$eval('#luForm', f => f.classList.contains('call')), '"לא ענה" marks the status "לא ענה" by itself and turns the form into a call summary');
  await page.fill('#luForm textarea[data-c="note"]', 'צלצל ולא ענה, לנסות מחר בבוקר');
  await page.fill('#luForm [data-c="guests"]', '350');
  await page.click('#luForm .im-btn.im-date'); await page.waitForSelector('.im-pop.im-cal.in');
  /* 06/12 Richard: the call date carries a time, like monday: a day, then the hour, then שמירה */
  await page.click('.im-pop .im-d:not(.cur):not([disabled]) >> nth=20'); await page.waitForTimeout(100);
  ok(await page.$('.im-pop.im-cal.in [data-tm]') !== null, 'the calendar asks for the hour after the day');
  await page.fill('.im-pop [data-tm]', '10:30'); await page.click('.im-pop [data-ok]'); await page.waitForTimeout(200);
  ok(/^\d{2}\.\d{2}\.\d{2} 10:30$/.test(await page.$eval('#luForm .im-btn.im-date .im-l', e => e.textContent)), 'the field shows the date and the hour');
  ok((await page.$eval('#luForm textarea[data-c="note"]', t => t.value)) === 'צלצל ולא ענה, לנסות מחר בבוקר' && (await page.$eval('#luForm [data-c="guests"]', t => t.value)) === '350', 'choosing the date does not lose what was typed');
  c0 = calls.length;
  await page.click('#lup [data-usave]'); await page.waitForTimeout(450);
  const sv = posts('call-log', c0);
  ok(sv.length === 1 && sv[0].name === 'crm/leads/m1/call-log', 'the save is ONE request: POST crm/leads/<id>/call-log', sv.map(c => c.name).join());
  const sb = (sv[0] || {}).b || {};
  ok(sb.outcome === 'לא ענה' && sb.note === 'צלצל ולא ענה, לנסות מחר בבוקר' && sb.status === 'לא ענה' && /^\d{4}-\d{2}-\d{2}T10:30$/.test(sb.next || '') && sb.base && sb.base.status === 'שיחה חוזרת' && sb.call === true && sb.reach === false, 'it carries the outcome, the words, the new status, the next call and the status it replaces', JSON.stringify(sb).slice(0, 260));
  ok(sb.facts && sb.facts.guests === 350 && sb.facts.records === undefined && sb.facts.event === undefined && sb.author === undefined && sb.who === undefined, 'only the fact that changed is sent (350 guests); the page never claims an author name', JSON.stringify(sb.facts));
  ok((await page.$eval(R + ' .stc', e => e.innerText.trim())) === 'לא ענה' && (await page.$eval('#luH .mp', e => e.textContent)) === 'לא ענה', 'the row and the window show the new status');
  ok((await page.$eval('#luForm textarea[data-c="note"]', t => t.value)) === '' && await page.$eval('#lup [data-cst="לא ענה"]', b => b.getAttribute('aria-pressed') === 'false') && await shown(page, '#lup') === 1, 'after the save the form is clean and the window stays open');
  ok(/350/.test(await page.$eval('#luS', s => s.textContent)), 'the side shows the new number of guests');

  /* monday refuses: nothing is lost */
  saveAnswer = () => ({ __status: 502, ok: false, error: 'monday-failed', why: 'אין חיבור למאנדיי' });
  await page.fill('#luForm textarea[data-c="note"]', 'עדכון שלא נשמר'); await page.click('#lup [data-usave]'); await page.waitForTimeout(400);
  ok(/לא נשמר/.test(await page.$eval('#luForm .lu-msg', m => m.textContent)) && (await page.$eval('#luForm textarea[data-c="note"]', t => t.value)) === 'עדכון שלא נשמר', 'a save that fails says so and keeps the words in the form');
  /* monday changed the status meanwhile */
  saveAnswer = (l) => ({ __status: 409, ok: false, error: 'conflict', fields: ['status'], lead: { ...l, status: 'סגר' } });
  await page.click('#lup [data-stopen]'); await page.click('#lup [data-cst="חדש"]'); await page.click('#lup [data-usave]'); await page.waitForTimeout(400);
  ok(/השתנו במאנדיי/.test(await page.$eval('#luForm .lu-msg', m => m.textContent)) && (await page.$eval('#luH .mp', e => e.textContent)) === 'סגר' && (await page.$eval('#luForm textarea[data-c="note"]', t => t.value)) === 'עדכון שלא נשמר', 'a status changed in monday meanwhile: the window shows monday\'s value and keeps the words');
  /* "ניסינו להשיג" with the save */
  await page.fill('#luForm textarea[data-c="note"]', 'ניסיון שני'); await page.check('#luForm [data-c="reach"]');
  c0 = calls.length; await page.click('#lup [data-usave]'); await page.waitForTimeout(400);
  ok(posts('call-log', c0).length === 1 && posts('call-log', c0)[0].b.reach === true && posts('tried-reach', c0).length === 0, '"ניסינו להשיג" is asked for inside the same save (the server sends it)');

  /* the offer */
  c0 = calls.length;
  await page.click('#lup [data-offer]'); await page.waitForSelector('#luOf .plg'); await page.waitForTimeout(200);
  const of = await page.evaluate(() => ({ name: document.querySelector('#luOf [data-in="name"]').value, phone: document.querySelector('#luOf [data-in="phone"]').value, rec: document.querySelector('#luOf [data-dd="records"]').textContent, occ: document.querySelector('#luOf [data-dd="occasion"]').textContent, miss: (document.querySelector('#luOf .plg-miss') || {}).textContent || '' }));
  ok(of.name === 'דנה לוי' && /052/.test(of.phone) && /150|200/.test(of.rec) && /חתונה/.test(of.occ) && !of.miss, 'the offer form opens filled from the lead: name, phone, records, event type', JSON.stringify(of));
  await page.click('#luOf [data-plg="make"]'); await page.waitForSelector('#lup .lu-ores'); await page.waitForTimeout(200);
  const qp = posts('quote', c0);
  ok(qp.length === 1 && qp[0].name === 'crm/leads/m1/quote' && qp[0].b.plan === 'basic' && qp[0].b.records > 0 && qp[0].b.occasion, 'creating the link posts once to crm/leads/<id>/quote with the plan and the records', JSON.stringify(qp[0] && qp[0].b).slice(0, 200));
  const text0 = await page.$eval('#lup [data-otext]', t => t.value);
  ok(/pay\.test\/q1/.test(text0) && /pay\.test\/q1/.test(await page.$eval('#lup .lu-ores .u', u => u.textContent)) && /590/.test(await page.$eval('#lup .lu-ores b', u => u.textContent)), 'the answer shows the sum, the link and a ready message with the link in it');
  ok(posts('send', c0).length === 0, 'creating the link sends nothing to the lead');
  if (shots) await page.screenshot({ path: path.join(shots, 'lup-offer-1440-' + scheme + '.png') });
  await page.click('#lup [data-osend]'); await page.waitForSelector('.ux-dlg.on');
  let sp = posts('send', c0);
  ok(sp.length === 1 && sp[0].b.confirm === undefined && sp[0].b.lead_hours === true && sp[0].b.text === text0, 'pressing send first asks the server for a preview (no confirm), with the lead hours rule on');
  ok(/052\*+111/.test(await page.$eval('.ux-dlg p', p => p.textContent)), 'the person is asked before anything is sent, with the masked number');
  await page.click('.ux-dlg .row button:not(.ok)'); await page.waitForTimeout(350);
  ok(posts('send', c0).length === 1 && await page.$eval('#lup [data-osend]', b => !b.disabled), '"ביטול" sends nothing');
  await page.click('#lup [data-osend]'); await page.waitForSelector('.ux-dlg.on'); await page.click('.ux-dlg .ok'); await page.waitForTimeout(450);
  sp = posts('send', c0);
  ok(sp.length === 3 && sp[2].b.confirm === true && sp[2].b.lead_hours === true && await page.$eval('#lup [data-osend]', b => b.disabled && b.textContent.trim() === 'נשלח'), 'only after "שליחה" the message is sent (confirm:true), once; the button reads "נשלח"');
  /* the server refuses (hours / the 24h window): the reason is shown, nothing is sent again */
  await page.click('#lup [data-offer]'); await page.waitForSelector('#luOf .plg'); await page.click('#luOf [data-plg="make"]'); await page.waitForSelector('#lup .lu-ores');
  sendAnswer = () => ({ ok: false, error: 'lead-hours', why: 'ללידים שולחים בין 10:00 ל-20:00' });
  await page.click('#lup [data-osend]'); await page.waitForTimeout(400);
  ok(/10:00 ל-20:00/.test(await page.$eval('#luO .lu-msg', m => m.textContent)) && !(await page.$('.ux-dlg.on')), 'outside the lead hours the server refuses and the window shows why');

  /* Esc closes, the page scrolls again */
  await page.keyboard.press('Escape'); await page.waitForTimeout(350);
  ok(await shown(page, '#lup') === 0 && await page.evaluate(() => getComputedStyle(document.documentElement).overflow !== 'hidden'), 'Esc closes the window, the page scrolls again');

  /* the phone number is the call */
  const ph = await page.$(R + ' button.ph[data-call]');
  ok(!!ph && /052/.test(await ph.textContent()) && await shown(page, R + ' a[href^="tel:"]') === 0, 'the number in the row is a button (the call); 05/12 Richard: no second call button beside it');
  await page.evaluate(() => { window.__nav = []; window.open = (u, t) => { window.__nav.push([u, t]); return null; }; });   /* a headless browser has no dialler: the request to dial is recorded instead */
  await ph.click(); await page.waitForSelector('#lup.in'); await page.waitForTimeout(300);
  ok(await page.$eval('#luForm', f => f.classList.contains('call')) && /סיכום שיחה/.test(await page.$eval('#luForm .ttl', t => t.textContent)) && (await page.$eval('#luN', t => t.textContent)) === 'דנה לוי', 'a click on the number opens the call summary of that lead');
  ok(JSON.stringify(await page.evaluate(() => window.__nav)) === '[["tel:+972521111111","_self"]]' && calls.filter(c => c.name === 'rep-call' && c.b && c.b.action === 'dial').length === 0, 'this person may not use the recorded line, so the phone\'s own dialler is asked for the number, once', JSON.stringify(await page.evaluate(() => window.__nav)));
  const at = await page.evaluate(() => { const e = document.elementFromPoint(20, 20); return e ? e.tagName + '#' + e.id + '.' + e.className : 'none'; });
  await page.mouse.click(20, 20); await page.waitForTimeout(350);
  ok(await shown(page, '#lup') === 0, 'a click on the dark area closes the window', at + ' ' + page.url());
  /* a lead without a phone: the window opens, the actions that need a phone are off */
  await page.click('#rows .lead[data-p="m3"] .upb'); await page.waitForSelector('#lup.in'); await page.waitForTimeout(300);
  ok(await page.$('#luA [data-call]') === null && await page.$('#luA a[data-chat]') === null && await page.$eval('#luA [data-offer]', b => b.disabled) && await page.$eval('#luForm [data-c="reach"]', b => b.disabled), 'a lead without a phone: no call, no inbox, no offer, no "ניסינו להשיג"');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}

for (const scheme of ['light', 'dark']) {
  console.log('\nחלון העדכונים בטלפון 390x844-' + scheme);
  const { page, cx, errs } = await open({ width: 390, height: 844 }, scheme);
  const R = '#rows .lead[data-p="m1"]';
  ok(await shown(page, R + ' .upb') === 0, 'phone row: no bubble in the row (the row stays name, status, two icons)');
  await page.click(R + ' .n'); await page.waitForSelector('#lsheet.in'); await page.waitForTimeout(400);
  ok(await shown(page, '#lsheet [data-upd]') === 1 && await page.$eval('#lsheet [data-upd]', b => b.getBoundingClientRect().height >= 44), 'the lead\'s sheet has "עדכון וסיכום שיחה", a 44px target');
  await page.click('#lsheet [data-upd]'); await page.waitForSelector('#lup.in'); await page.waitForTimeout(400);
  const g = await page.evaluate(() => { const r = document.getElementById('luIn').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: document.elementFromPoint(195, 30).closest('#lup') !== null }; });
  ok(g.w === 390 && g.h === 844 && g.top, 'on a phone the window takes the whole screen, above the sheet', JSON.stringify(g));
  const small = await page.evaluate(() => [...document.querySelectorAll('#lup button, #lup a, #lup input:not([type=checkbox]), #lup textarea')].filter(b => b.getClientRects().length && b.getBoundingClientRect().height < 44).map(b => (b.textContent || b.getAttribute('data-c') || b.className).trim().slice(0, 18)));
  ok(!small.length, 'every target in the window is ≥ 44px high', small.join(', '));
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 && document.querySelector('#lup .lu-b').scrollWidth <= document.querySelector('#lup .lu-b').clientWidth + 1), 'no sideways scroll');
  ok(await shown(page, '#lup select, #lup input[type=date]') === 0, 'no native select or date input');
  const [rad, who] = await maxRadius(page, '#lup'); ok(rad <= 8, 'radius ≤ 8px', rad + 'px ' + who);
  if (shots) await page.screenshot({ path: path.join(shots, 'lup-390-' + scheme + '.png') });
  const c0 = calls.length;
  await page.click('#lup [data-oc="ענה"]'); await page.fill('#luForm textarea[data-c="note"]', 'סגרנו על חבילת בסיס'); await page.click('#lup [data-stopen]'); await page.click('#lup [data-cst="נשלח פרטים"]');
  await page.click('#lup [data-usave]'); await page.waitForTimeout(450);
  const sv = posts('call-log', c0);
  ok(sv.length === 1 && sv[0].b.outcome === 'ענה' && sv[0].b.status === 'נשלח פרטים' && sv[0].b.note === 'סגרנו על חבילת בסיס', 'a call summary from the phone is saved in one request', JSON.stringify(sv[0] && sv[0].b).slice(0, 200));
  await page.click('#lup [data-luclose]'); await page.waitForTimeout(350);
  ok(await shown(page, '#lup') === 0 && await shown(page, '#lsheet') === 1 && (await page.$eval('#lsheet .stc', e => e.innerText.trim())) === 'נשלח פרטים' && await page.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden'), 'closing the window returns to the sheet, which shows the new status');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}
/* 05/12 Richard: the short row is the default on a wide screen: 8 columns, no sideways scroll, the name opens the lead's card,
   the card holds what the row no longer shows, the call form has the recommended package and with/without calls */
{
  console.log('\n— short row + card · 1440 dark');
  const { page, cx, errs } = await open({ width: 1440, height: 900 }, 'dark');
  const R = '#rows .lead[data-p="m1"]'; await page.waitForSelector(R);
  const vis = sel => page.$$eval(sel, cs => cs.filter(c => c.getClientRects().length).map(c => (c.getAttribute('data-l') || c.textContent || '').trim()));
  if (shots) await page.screenshot({ path: path.join(shots, 'short-row.png') });
  const heads = await vis('#hd > *');
  ok(JSON.stringify(heads.slice().sort()) === JSON.stringify(['שם', 'סטטוס', 'טלפון', 'נכנס לראשונה', 'מתי לחייג', 'עדכונים', 'טיפול'].sort()), 'the short row has 7 columns, no price (Richard 06/12)', heads.join(' · '));
  ok(await page.$eval('#list', l => l.scrollWidth <= l.clientWidth + 1), 'no sideways scroll in the list', String(await page.$eval('#list', l => l.scrollWidth + '/' + l.clientWidth)));
  ok(await page.$eval(R, r => { const b = r.getBoundingClientRect(), l = document.getElementById('list').getBoundingClientRect(); return b.left >= l.left - 1 && b.right <= l.right + 1; }), 'a row ends inside the list');
  const line = await page.evaluate(() => { const x = e => Math.round(e.getBoundingClientRect().right); const hs = [...document.querySelectorAll('#hd > *')].filter(e => e.getClientRects().length).map(x).sort((a, b) => b - a); return [...document.querySelectorAll('#rows .lead')].map(r => [...r.children].filter(e => e.getClientRects().length).map(x).sort((a, b) => b - a)).every(cs => cs.length === hs.length && cs.every((v, i) => Math.abs(v - hs[i]) <= 2)); });
  const pos = await page.evaluate(() => { const x = e => Math.round(e.getBoundingClientRect().right); const v = p => [...p.children].filter(e => e.getClientRects().length).map(e => (e.className || e.tagName).toString().split(' ').slice(0, 2).join('.') + ':' + x(e)).join(' '); return 'HD ' + v(document.getElementById('hd')) + ' || ' + [...document.querySelectorAll('#rows .lead')].map(v).join(' || '); });
  ok(line, 'every cell of every row starts in line with its column header, also with a very long update text', pos);
  const names = await page.$$eval('#rows .lead .n .t', ts => ts.map(t => t.textContent.trim().slice(0, 8)));
  ok(names[0].startsWith('יוסי') && /\d\d:\d\d/.test(await page.$eval('#rows .lead[data-p="m2"] .c-fi .ent', e => e.textContent)), 'the page opens sorted by status ("חדש" first), the newest entry on top, with the day and hour it came in', names.join(',') + ' · ' + await page.$eval('#rows .lead[data-p="m2"] .c-fi .ent', e => e.textContent));
  await page.click(R + ' .n .t'); await page.waitForSelector('#lup.in'); await page.waitForTimeout(300);
  ok((await page.$eval('#luN', t => t.textContent)) === 'דנה לוי', 'a click on the name opens the lead\'s card');
  await page.keyboard.press('Escape'); await page.waitForTimeout(350);
  await page.click(R + ' .c-fi'); await page.waitForSelector('#lup.in'); await page.waitForTimeout(300);
  ok((await page.$eval('#luN', t => t.textContent)) === 'דנה לוי', 'a click on an empty place of the row opens the card too');
  const side = await page.$eval('#luS', e => e.innerText);
  ok(['מקור', 'כניסות לאתר', 'פעולה אחרונה', 'ניסינו להשיג'].every(k => side.includes(k)) && !side.includes('—'), 'the card holds what the row no longer shows, and only what is known', side.replace(/\s+/g, ' ').slice(0, 300));
  await page.click('#lup [data-luclose]'); await page.waitForTimeout(300);
  const order = await page.$$eval('#rows .lead .c-st', cs => cs.map(c => c.innerText.trim().split('\n')[0])), want = STATUSES.filter(x => order.includes(x));
  ok(JSON.stringify([...new Set(order)]) === JSON.stringify(want), 'a sort by status follows the order of the status list', order.join(','));
  await page.evaluate(() => { window.open = () => null; }); await page.click(R + ' button.ph[data-call]'); await page.waitForSelector('#lup.in'); await page.waitForTimeout(300);
  /* the page dresses a select as its own menu: the choice is made the way a person makes it */
  const pick = async (k, v) => { await page.click('#luForm label:has(select[data-c="' + k + '"]) .im-btn'); await page.click('.im-pop >> text="' + v + '"'); await page.waitForTimeout(150); };
  await pick('pkg', 'פרמיום'); await pick('calls', 'בלי שיחות');
  if (shots) await page.screenshot({ path: path.join(shots, 'card-call-form.png') }); await page.fill('#luForm textarea[data-c="note"]', 'המלצתי על פרמיום');
  const c0 = calls.length; await page.click('#lup [data-usave]'); await page.waitForTimeout(450);
  const sv = calls.slice(c0).filter(c => /call-log$/.test(c.name));
  ok(sv.length === 1 && sv[0].b.facts.pkg === 'פרמיום' && sv[0].b.facts.calls === 'בלי שיחות', 'the recommended package and with/without calls are saved with the update', JSON.stringify(sv.map(c => c.b.facts)));
  await page.click('#lup [data-luclose]'); await page.waitForTimeout(300);
  /* 22/12 Richard: "כל העמודות" was removed. The button is gone, and a device that saved that view gets the normal row */
  await page.evaluate(() => localStorage.setItem('ishur_leads_view', 'all')); await page.reload(); await page.waitForSelector('#rows .lead[data-p]'); await page.waitForTimeout(400);
  ok(await page.$$eval('#viewTog', e => e.length) === 0 && (await vis('#hd > *')).length < 21 && await page.$$eval('#rows .lead[data-p]', r => r.length) === LEADS.length && await page.evaluate(() => !document.documentElement.classList.contains('lv-all')), 'no "כל העמודות" button; with a saved "all" view the rows load in the normal view');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}
/* 05/12 the recorded line: a person who MAY dial gets one recorded dial and no phone dialler; the call bar is above the window;
   a typed summary that was closed without a save comes back */
{
  console.log('\n— recorded dial + draft · 1440 light'); repCan = true;
  const { page, cx, errs } = await open({ width: 1440, height: 900 }, 'light');
  await page.waitForSelector('#rows .lead[data-p="m1"] button.ph[data-call]'); await page.waitForFunction(() => window.IshurRepCall && window.IshurRepCall.can());
  await page.evaluate(() => { window.__nav = []; window.open = (u, t) => { window.__nav.push([u, t]); return null; }; });
  await page.click('#rows .lead[data-p="m1"] button.ph[data-call]'); await page.waitForSelector('#lup.in');
  const yes = await page.waitForSelector('.ux-confirm button.ok, .ux-dlg button.ok, [data-ux-ok], .ux-confirm .ic-btn-primary', { timeout: 4000 }).catch(() => null);
  ok(!!yes, 'the recorded dial asks first ("חיוג מוקלט"), above the updates window');
  if (yes) { await yes.click(); await page.waitForSelector('#repcall-bar', { timeout: 4000 }).catch(() => null); }
  const dials = calls.filter(c => c.name === 'rep-call' && c.b && c.b.action === 'dial');
  ok(dials.length === 1 && dials[0].b.phone === '972521111111' && dials[0].b.ref.type === 'lead', 'one recorded dial to the lead\'s number', JSON.stringify(dials.map(d => d.b)));
  ok((await page.evaluate(() => window.__nav)).length === 0, 'the phone\'s own dialler is NOT asked when the recorded line is allowed');
  await page.waitForTimeout(450);   /* the question fades out */
  const top = await page.evaluate(() => { const b = document.getElementById('repcall-bar'); if (!b) return 'no bar'; const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e && b.contains(e) ? 'bar' : (e ? e.tagName + '#' + e.id + '.' + e.className : 'none') + ' z=' + getComputedStyle(b).zIndex; });
  ok(top === 'bar', 'the live-call bar is on top of the updates window', top);
  await page.fill('#luForm textarea[data-c="note"]', 'מילים שלא נשמרו'); await page.click('#lup [data-oc="לא ענה"]');
  await page.keyboard.press('Escape'); await page.waitForTimeout(350);
  ok(await shown(page, '#lup') === 0, 'Esc closes the window');
  await page.click('#rows .lead[data-p="m1"] .upb'); await page.waitForSelector('#lup.in'); await page.waitForTimeout(300);
  ok((await page.$eval('#luForm textarea[data-c="note"]', t => t.value)) === 'מילים שלא נשמרו' && await page.$eval('#lup [data-oc="לא ענה"]', b => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true'), 'the unsaved words and the call result are back when the window is opened again');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close(); repCan = false;
}
/* 05/12 the conversation inside the card, and the inbox narrowed to one person */
{
  console.log('\n— chat in the card · 1440 dark');
  const { page, cx, errs } = await open({ width: 1440, height: 900 }, 'dark');
  await page.route('**/next/inbox.html*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>inbox stub</title>' }));
  await page.waitForSelector('#rows .lead[data-p="m1"] .n'); await page.click('#rows .lead[data-p="m1"] .n'); await page.waitForSelector('#lup.in');
  ok(await page.$eval('#luA a[data-chat]', a => a.getAttribute('href')) === 'inbox.html#p=972521111111&only=1', 'the card links to the inbox on this lead only');
  ok(await shown(page, '#luChat') === 0 && await shown(page, '#luFeed') === 1, 'the conversation is closed until asked for');
  await page.click('#luA [data-luchat]'); await page.waitForTimeout(200);
  const fr = await page.$eval('#luChat iframe', f => [f.getAttribute('src'), Math.round(f.getBoundingClientRect().height)]);
  ok(fr[0] === 'inbox.html?embed=1#p=972521111111&only=1' && fr[1] >= 300 && await shown(page, '#luFeed') === 0 && await page.$eval('#luA [data-luchat]', b => b.getAttribute('aria-pressed')) === 'true', 'the chat button shows this lead\'s conversation inside the card', fr.join(' '));
  await page.click('#luA [data-luchat]'); await page.waitForTimeout(150);
  ok(await page.$('#luChat iframe') === null && await shown(page, '#luFeed') === 1, 'a second click brings the updates back');
  ok(!errs.length, 'no page errors', errs.join(' | '));
  await cx.close();
}
await browser.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
