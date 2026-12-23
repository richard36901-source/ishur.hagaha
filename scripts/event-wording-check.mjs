// PW_PATH=…/playwright/index.mjs node scripts/event-wording-check.mjs [shots-dir]
// 22/12/2026 Richard: "נוסח אישי" for every message. The client board (dashboard.html) and ניהול לקוח (next/clients.html)
// mount the same block (assets/event-wording.js). /api/event-wording is answered here by the WORKER'S OWN handler
// (worker/event-wording.js) on an in-memory store with STAGING=1, so nothing can reach Meta; Meta's template reads are
// answered from a fixture. Every other /api/ call is stubbed. Nothing is sent to anybody. All names are invented.
// Checks: the rows and their state, the 06:00 lock line, the live preview (text + footer + buttons), the server's exact
// preview before submitting, the pending state after it, validation words, the locked state, a quiet failure with the
// WhatsApp link (no error word), touch targets ≥ 44px, radius ≤ 8px, no horizontal scroll, 390 + 1440, light + dark.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const shots = process.argv[2] || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = [process.env.PW_PATH, process.env.PLAYWRIGHT_PATH, path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs')].filter(Boolean).find(p => fs.existsSync(p));
const { chromium } = await import(PW);
const W = await import(path.join(root, 'worker/event-wording.js'));
const { buildDashboard } = await import(path.join(root, 'worker/dashboard.js'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };

const TOK = 'cccccccc-2222-4333-8444-555555555555';
const day = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + d * 864e5));
const dm = iso => iso.slice(8, 10) + '/' + iso.slice(5, 7);
const TEXT = 'שלום! הוזמנתם לבר מצווה של דן.\n\n📅 1.3.2027\n🕐 קבלת פנים 19:00\n📍 אולם הדוגמה, חיפה\n\nנשמח לדעת אם תגיעו\nרות ויואב ישראלי';
const FOOTER = 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"';
const HOUSE = { name: 'hazmana_ishur_v2', category: 'MARKETING', language: 'he', components: [
  { type: 'BODY', text: 'שלום {{1}}! הוזמנתם ל{{2}} של {{3}}.' }, { type: 'FOOTER', text: FOOTER },
  { type: 'BUTTONS', buttons: ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'].map(text => ({ type: 'QUICK_REPLY', text })) }] };
const THANKS = { name: 'ishur_toda_orach_v2', category: 'MARKETING', language: 'he', components: [
  { type: 'BODY', text: 'תודה {{1}}' }, { type: 'FOOTER', text: FOOTER }, { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'רוצים כזה לאירוע שלנו', url: 'https://ishur.io/?utm_source=whatsapp' }] }] };
/* Meta, for this process only: template reads from the fixture; any write is counted and refused */
let metaWrites = 0;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (!/^https:\/\/graph\.facebook\.com\//.test(u)) throw new Error('unexpected fetch ' + u);
  if (init.method && init.method !== 'GET') { metaWrites++; return { json: async () => ({ error: { message: 'blocked in the check' } }) }; }
  const nm = decodeURIComponent((u.split('name=')[1] || '').split('&')[0]);
  return { json: async () => ({ data: nm === HOUSE.name ? [HOUSE] : nm === THANKS.name ? [THANKS] : [] }) };
};
function world(o = {}) {
  const m = new Map();
  const env = { STAGING: '1', WA_TOKEN_GUESTS: 'x', RATE: { get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); } } };
  const remDay = o.locked ? day(0) : o.soon ? day(1) : day(5);
  const info = async () => ({ ok: true, today: day(0), hm: o.locked ? '12:00' : o.soon ? '10:00' : new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()),
    kinds: { reminder: { base: HOUSE.name, legacy: false, house: { text: 'שלום דנה! הוזמנתם לבר מצווה של דן ישראלי.', footer: FOOTER, buttons: ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'] }, sends: [{ date: remDay, sent: false }] },
      extra: { base: HOUSE.name, on: false, house: null, sends: [{ date: '', sent: false }] },
      thanks: { base: THANKS.name, house: { text: 'תודה דנה', footer: FOOTER, buttons: ['רוצים כזה לאירוע שלנו'] }, sends: [{ date: day(41), sent: false }] } },
    extra: { event: { name: 'דן ישראלי', date: day(40) }, invite: { sent: false, date: day(2), status: '', text: '', reason: '' } } });
  const deps = { okJson: j => ({ status: 200, j }), deny: (status, why) => ({ status, j: { ok: false, error: why } }), isAdmin: (_e, k) => k === 'test-key', tokenRecord: async (_e, t) => (t === TOK ? {} : null),
    overBudget: async () => false, logEvent: async () => {}, notify: async () => {}, actor: async () => 'צוות', info, kvPrefix: async () => ({}), eventDate: async () => '', today: () => day(0) };
  return { env, remDay, handle: body => W.handleEventWording({ json: async () => body }, env, '', deps), m };
}
const ev = () => { const r = Array(47).fill(''); r[1] = TOK; r[2] = 'ישראלי'; r[3] = '0521234567'; r[5] = 'בר מצווה'; r[6] = day(40); r[7] = 'כן'; r[31] = 'פרמיום'; r[34] = 'דן ישראלי'; r[36] = '19:00'; r[37] = 'חיפה'; r[38] = 'אולם הדוגמה'; r[39] = day(2); r[40] = day(5); r[43] = 'כן'; return r; };
const g = i => { const r = Array(47).fill(''); r[2] = 'G' + i; r[3] = 'אורח ' + i; r[4] = '05000000' + (10 + i); r[5] = '1'; r[28] = TOK; return r; };
const raw = { events: { values: [ev()] }, guests: { values: [0, 1, 2, 3].map(g) } };
const EVENTS = [{ token: TOK, client: 'ישראלי', name: 'בר המצווה של דן', occasion: 'בר מצווה', date: day(40), sum: 379, paid_at: day(-5), paid_ts: new Date().toISOString(), phone: '0521234567', plan: 'פרמיום', tier: '300', file_uploaded: true, guests: 4, confirmed: 0, declined: 0, undecided: 0, pending: 4 }];

let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
let calls = [];
async function open(url, vp, scheme, wd, o = {}) {
  const cx = await browser.newContext({ viewport: vp, locale: 'he-IL', colorScheme: scheme });
  await cx.addInitScript(sc => { try { localStorage.setItem('ishur_tour_dashboard', '1'); localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'no', until: Date.now() + 864e5 })); localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(obj) });
    if (rq.method() === 'OPTIONS') return json({});
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    const one = async (name, body) => {
      calls.push({ name, body });
      if (name === 'event-wording') { if (o.down) return null; return (await wd.handle(body)).j; }
      if (name === 'status') return body && body.view === 'biz' ? { events: EVENTS, subevents: [], funnel: {} } : { ...buildDashboard(TOK, raw, 0, o.sent ? { 1: true } : {}), ok: true, media: { image_url: '', video_url: '', editable: false, first_send: day(2) } };
      if (name === 'client-flags') return { flags: { [TOK]: { active: true } } };
      if (name === 'custom-template') return body && body.action === 'set' ? { ok: true, custom: { status: 'PENDING', text: body.text, at: new Date().toISOString() } } : { ok: true, custom: null };
      if (name === 'referrals') return { ok: true, refs: [], records: [], claims: [], ledgers: {} };
      if (name === 'feedback-list') return { feedback: [] };
      if (name === 'invite-style') return { ok: true, styles: [], style: '', sent: false };
      if (name === 'auth/me') return { ok: false };
      return { ok: false, error: 'not-in-this-check' };
    };
    if (u.pathname === '/api/admin/home') return json({ results: await Promise.all((b.calls || []).map(async c => ({ s: 200, t: JSON.stringify(await one(c.p.replace(/^\/api\//, ''), c.b)) }))) });
    const out = await one(u.pathname.replace(/^\/api\//, ''), b);
    return out == null ? route.fulfill({ status: 500, contentType: 'text/plain', body: 'down' }) : json(out);
  });
  await page.goto(base + url);
  /* 23/12 Richard: on the client board the wording block moved from under the invitation into "לוח השליחות", a section that
     starts folded. Navigation only: open that section, then every assertion below is the same as before. */
  if (url.startsWith('/dashboard.html')) { await page.waitForFunction(() => !!(window.IshurBoard && document.querySelector('#main > #sendsCard')), null, { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(600); await page.evaluate(() => { try { window.IshurBoard && IshurBoard.open('sends'); } catch (e) {} }); }
  return { cx, page, errs };
}
const shot = async (page, name) => { if (!shots) return; await page.evaluate(() => { const d = document.createElement('div'); d.id = 'testTag'; d.textContent = 'TEST · נתוני בדיקה, שמות בדויים'; d.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;background:#b00020;color:#fff;font:700 13px sans-serif;padding:4px 10px'; document.body.appendChild(d); }); await page.screenshot({ path: path.join(shots, 'TEST-' + name + '.png') }); await page.evaluate(() => { const d = document.getElementById('testTag'); if (d) d.remove(); }); };
const rowsOf = page => page.$$eval('[data-ew]', rs => rs.map(r => ({ k: r.dataset.ew, chip: r.querySelector('.ew-chip').textContent.trim(), s: r.querySelector('.ew-s').textContent.trim(), dis: r.querySelector('[data-ew-edit]').disabled, h: r.querySelector('[data-ew-edit]').getBoundingClientRect().height })));
const BAD = /שגיאה|תקלה|error|failed|undefined|null/i;
async function editorFlow(page, host, tag, wd, staff) {
  await page.click(host + ' [data-ew-edit="reminder"]'); await page.waitForSelector('.ew-dlg');
  const dlgText = await page.$eval('.ew-dlg', d => d.textContent);
  ok(/עובר אישור של וואטסאפ/.test(dlgText) && /תצא בנוסח הרגיל/.test(dlgText), 'the invitation\'s own notice about Meta\'s review is shown');
  ok(dlgText.includes('אפשר לשנות עד 06:00 ביום השליחה (' + dm(wd.remDay) + ')'), 'the editor says until when the wording can be changed');
  /* validation words, no call */
  let c0 = calls.length;
  await page.fill('#ewTa', 'קצר'); await page.click('#ewGo');
  ok((await page.$eval('#ewMsg', e => e.textContent)) === 'הנוסח קצר מדי' && calls.length === c0, 'a short text: a plain word, no call');
  await page.fill('#ewTa', 'שלום {{1}}, נשמח מאוד לדעת אם תגיעו'); await page.click('#ewGo');
  ok((await page.$eval('#ewMsg', e => e.textContent)) === 'בלי סוגריים מסולסלים' && calls.length === c0, 'curly brackets: a plain word, no call');
  await page.fill('#ewTa', 'נשמח לדעת אם תגיעו. מבצע מיוחד למאשרים היום בלבד'); await page.click('#ewGo'); await page.waitForTimeout(300);
  ok(/מבצע או הצעת מכירה/.test(await page.$eval('#ewMsg', e => e.textContent)), 'an offer inside an RSVP message is refused by the server, in plain words');
  /* the live preview while typing */
  await page.fill('#ewTa', TEXT);
  const live = await page.$eval('#ewPv', e => ({ t: e.querySelector('.ew-bub').childNodes[0].textContent, f: e.querySelector('.ew-bub .f').textContent, b: Array.from(e.querySelectorAll('.ew-bb')).map(x => x.textContent) }));
  ok(live.t === TEXT && live.f === FOOTER && live.b.join('|') === 'מגיע/ה|לא מגיע/ה|עדיין לא ידוע', 'the live preview: the exact text, the house footer, the three answer buttons', JSON.stringify(live.b));
  const m = await page.evaluate(() => { const q = s => document.querySelector(s).getBoundingClientRect(); const r = s => parseFloat(getComputedStyle(document.querySelector(s)).borderTopLeftRadius); return { go: q('#ewGo').height, x: q('#ewX').height, rd: Math.max(r('.ew-dlg'), r('#ewGo'), r('.ew-ta'), r('.ew-bub')), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, dw: q('.ew-dlg').width }; });
  ok(m.go >= 44 && m.x >= 44, 'touch targets are at least 44px', m.go + '/' + m.x);
  ok(m.rd <= 8, 'radius is 8px at most', String(m.rd));
  ok(m.sw <= m.cw + 1, 'no horizontal scroll with the editor open', m.sw + '/' + m.cw);
  await shot(page, tag + '-editor');
  /* step 1: the server's exact message; step 2: submit */
  c0 = calls.length;
  await page.click('#ewGo'); await page.waitForFunction(() => document.querySelector('#ewGo').textContent === 'הגשה לאישור וואטסאפ');
  const pv = calls.slice(c0).filter(c => c.name === 'event-wording');
  ok(pv.length === 1 && pv[0].body.action === 'preview' && pv[0].body.text === TEXT && !!pv[0].body.admin_key === staff, 'the first press asks the server for the exact message, nothing is submitted yet');
  ok(!wd.m.has(W.KEY(TOK, 'reminder')), 'nothing was saved by the preview');
  ok(/באחריותכם לוודא/.test(await page.$eval('#ewMsg', e => e.textContent)), 'the responsibility line is shown before submitting');
  await page.click('#ewGo'); await page.waitForSelector('.ew-dlg', { state: 'detached' }); await page.waitForTimeout(350);
  const rec = JSON.parse(wd.m.get(W.KEY(TOK, 'reminder')) || 'null');
  ok(rec && rec.status === 'PENDING' && rec.body === TEXT && rec.name === 'ishur_c_cccccccc_201' && rec.staging === true, 'submitted: the record waits for Meta with the exact text', rec && rec.status);
  const r2 = (await rowsOf(page)).find(r => r.k === 'reminder');
  ok(r2.chip === 'ממתין לאישור' && /עד האישור יוצא הנוסח הרגיל/.test(r2.s), 'the row reads "ממתין לאישור" and says the house wording goes out until then', r2.chip);
  ok(metaWrites === 0, 'nothing was written to Meta', String(metaWrites));
}

for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + '-' + scheme;
  console.log('\nלוח הלקוח ' + tag);
  let wd = world(); calls = [];
  let o = await open('/dashboard.html?t=' + TOK, { width: vw, height: vh }, scheme, wd);
  await o.page.waitForSelector('#ewHost [data-ew]', { timeout: 10000 }).catch(() => {});
  let rows = await rowsOf(o.page);
  ok(rows.map(r => r.k).join(',') === 'reminder,thanks', 'the board lists the reminder and the thank-you (no extra send on this event)', JSON.stringify(rows.map(r => r.k)));
  ok(rows.every(r => r.chip === 'הנוסח הרגיל' && r.h >= 44 && !r.dis), 'both read "הנוסח הרגיל" with a 44px button');
  ok(rows[0].s.includes('אפשר לשנות עד 06:00 ביום השליחה (' + dm(wd.remDay) + ')'), 'the row says until when: 06:00 on the send day', rows[0].s);
  ok(!(calls.find(c => c.name === 'event-wording').body.admin_key), 'the client\'s call carries the event token only');
  await editorFlow(o.page, '#ewHost', 'board-' + tag, wd, false);
  await shot(o.page, 'board-' + tag + '-pending');
  /* the thank-you: our line is always under the client's text */
  await o.page.click('#ewHost [data-ew-edit="thanks"]'); await o.page.waitForSelector('.ew-dlg');
  await o.page.fill('#ewTa', 'תודה רבה שחגגתם איתנו, היה ערב נפלא!');
  ok((await o.page.$eval('#ewPv .ew-bub', e => e.childNodes[0].textContent)) === 'תודה רבה שחגגתם איתנו, היה ערב נפלא!\n\n' + W.PROMO_LINE, 'the thank-you preview keeps our line under the client\'s text');
  ok((await o.page.$$eval('#ewPv .ew-bb', b => b.map(x => x.textContent))).join() === 'רוצים כזה לאירוע שלנו', 'and the site button');
  await o.page.click('#ewX');
  ok(!BAD.test(await o.page.$eval('#ewWrap', e => e.textContent)) && o.errs.length === 0, 'no error word and no page error', o.errs.join(' | '));
  await o.cx.close();

  /* locked: the send day, after 06:00 */
  wd = world({ locked: true }); calls = [];
  o = await open('/dashboard.html?t=' + TOK, { width: vw, height: vh }, scheme, wd);
  await o.page.waitForSelector('#ewHost [data-ew]', { timeout: 10000 }).catch(() => {});
  rows = await rowsOf(o.page);
  ok(rows[0].dis && /נעול/.test(rows[0].s) && !rows[1].dis, 'from 06:00 on the send day the reminder is locked for the client; the thank-you is still open', rows[0].s);
  await o.cx.close();

  /* the invitation already went out (when reminders are really edited): the block is still there and usable */
  wd = world(); calls = [];
  o = await open('/dashboard.html?t=' + TOK, { width: vw, height: vh }, scheme, wd, { sent: true });
  await o.page.waitForSelector('#ewHost [data-ew]', { timeout: 10000 }).catch(() => {});
  ok(/ההזמנות כבר יצאו|ההזמנה הראשונה/.test(await o.page.$eval('#ctNote', e => e.textContent)), 'the board knows the invitation went out');
  ok(await o.page.$eval('#ewHost [data-ew-edit="reminder"]', b => !b.disabled && b.getBoundingClientRect().height >= 44 && b.offsetParent !== null), 'after the invitation went out the reminder wording is still shown and open');
  await o.page.click('#ewHost [data-ew-edit="reminder"]'); ok(!!(await o.page.waitForSelector('.ew-dlg', { timeout: 5000 }).catch(() => null)), 'and its editor opens');
  await o.cx.close();

  /* the send is tomorrow: the invitation's 25-hour notice, and the client presses again knowing it */
  wd = world({ soon: true }); calls = [];
  o = await open('/dashboard.html?t=' + TOK, { width: vw, height: vh }, scheme, wd);
  await o.page.waitForSelector('#ewHost [data-ew]', { timeout: 10000 }).catch(() => {});
  await o.page.click('#ewHost [data-ew-edit="reminder"]'); await o.page.waitForSelector('.ew-dlg'); await o.page.fill('#ewTa', TEXT);
  await o.page.click('#ewGo'); await o.page.waitForFunction(() => document.querySelector('#ewGo').textContent === 'הגשה לאישור וואטסאפ');
  await o.page.click('#ewGo'); await o.page.waitForTimeout(300);
  ok((await o.page.$eval('#ewGo', b => b.textContent)) === 'הבנתי, להגיש' && /יכול לקחת עד 24 שעות/.test(await o.page.$eval('#ewMsg', e => e.textContent)) && !wd.m.has(W.KEY(TOK, 'reminder')), 'a send within 25 hours: the client is told first, nothing is submitted yet');
  await o.page.click('#ewGo'); await o.page.waitForSelector('.ew-dlg', { state: 'detached' });
  ok(wd.m.has(W.KEY(TOK, 'reminder')) && [...wd.m.keys()].filter(k => k.startsWith('ctack:' + TOK)).length === 1, 'after "הבנתי" it is submitted and the acknowledgement is kept');
  await o.cx.close();

  /* the route does not answer: quiet, with WhatsApp */
  wd = world(); calls = [];
  o = await open('/dashboard.html?t=' + TOK, { width: vw, height: vh }, scheme, wd, { down: true });
  await o.page.waitForTimeout(1500);
  ok((await o.page.$$('#ewHost [data-ew]')).length === 0 && !BAD.test(await o.page.$eval('#ewWrap', e => e.textContent)), 'the route is down: the block stays empty, no error word');
  await o.cx.close();

  console.log('\nניהול לקוח ' + tag);
  wd = world(); calls = []; const desk = vw > 1023;
  o = await open('/next/clients.html', { width: vw, height: vh }, scheme, wd);
  await o.page.waitForSelector('#list .cr[data-t]'); await o.page.waitForTimeout(400);
  if (desk) await o.page.click('#list .cr[data-t="' + TOK + '"] [data-go=manage]'); else { await o.page.click('#list .cr[data-t="' + TOK + '"] .c-n'); await o.page.waitForSelector('[data-cr=manage], #pop .pop'); if (!(await o.page.$('#pop .pop'))) await o.page.click('[data-cr=manage]'); }
  await o.page.waitForSelector('#pop .pop'); await o.page.click('#pop [data-mgcat="sends"]');   /* 22/12 four tabs: the wording block is in "שליחות והודעות" */
  await o.page.waitForSelector('#pop [data-ewhost] [data-ew]', { timeout: 10000 }).catch(() => {});
  rows = await rowsOf(o.page);
  ok(rows.map(r => r.k).join(',') === 'invite,reminder,thanks', 'the team sees the invitation too', JSON.stringify(rows.map(r => r.k)));
  ok(!!calls.find(c => c.name === 'event-wording').body.admin_key, 'the team\'s call carries the admin key');
  ok(/base hazmana_ishur_v2/.test(await o.page.$eval('#pop [data-ew="reminder"] .ew-meta', e => e.textContent)), 'the team sees which house template the wording replaces');
  await editorFlow(o.page, '#pop [data-ewhost]', 'staff-' + tag, wd, true);
  await shot(o.page, 'staff-' + tag + '-pending');
  /* the invitation goes through its own route */
  await o.page.click('#pop [data-ewhost] [data-ew-edit="invite"]'); await o.page.waitForSelector('.ew-dlg');
  await o.page.fill('#ewTa', TEXT); let c1 = calls.length;
  await o.page.click('#ewGo'); await o.page.waitForFunction(() => document.querySelector('#ewGo').textContent === 'הגשה לאישור וואטסאפ');
  ok(calls.slice(c1).filter(c => c.name === 'custom-template').length === 0, 'the invitation: the first press only shows the final message');
  await o.page.click('#ewGo'); await o.page.waitForSelector('.ew-dlg', { state: 'detached' });
  const ct = calls.slice(c1).filter(c => c.name === 'custom-template' && c.body.action === 'set');
  ok(ct.length === 1 && ct[0].body.text === TEXT && ct[0].body.token === TOK, 'the invitation is submitted through /api/custom-template');
  ok(o.errs.length === 0, 'no page error', o.errs.join(' | '));
  await o.cx.close();
}
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} checks passed`);
process.exit(fail ? 1 : 0);
