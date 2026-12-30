// node scripts/vendors-check.mjs [shots dir] — 29/12 הספקים שלנו: the public page (soon / on), the vendor join form, the
// back office (next/vendors.html) and the two entry points (the client's board, the thanks page).
// The pages are served from this checkout; every /api/vendor* request runs the REAL handlers of worker/vendors.js over an
// in-memory KV. Nothing leaves the machine: any other host is dropped, the sign-in code routes are stubbed (no WhatsApp).
// Fake names and fake phones only. Screenshots carry -TEST.
import path from 'node:path'; import fs from 'node:fs';
import { serve, status as boardStatus, PW, ROOT, TOKEN } from './board-guide-fixture.mjs';
import { handleVendors, handleVendorImg, handleVendorJoin, handleVendorsAdmin, MAX_PHOTOS } from '../worker/vendors.js';
import { rolesOf } from '../worker/roles.js';
import { okJson, deny, isAdmin } from '../worker/lib.js';
const { chromium } = await import(PW);
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
let fail = 0, n = 0; const ok = (c, name, x = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (x ? '  [' + String(x).slice(0, 260) + ']' : '')); };
const shot = async (page, name, full) => { if (shots) await page.screenshot({ path: path.join(shots, name + '-TEST.png'), fullPage: !!full }); };

/* ── the Worker side, in memory ── */
const OWNER = 'owner@example.com', CLIENT = '972500000101', CLIENT_LOCAL = '0500000101', KEY = 'test-key';
const VPH = ['972500000201', '972500000202', '972500000203', '972500000204', '972500000205', '972500000206', '972500000207', '972500000208'];
function kv() { const m = new Map(), meta = new Map(); let lists = 0;
  return { m, meta, get lists() { return lists; }, get: async (k, t) => { if (!m.has(k)) return null; const v = m.get(k); return t === 'json' || (t && t.type === 'json') ? JSON.parse(v) : v; },
    put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix = '' } = {}) => { lists++; return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }; },
    getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }) }; }
const env = { ADMIN_KEY: KEY, RATE: kv() };   /* VENDORS unset = "soon" */
await env.RATE.put('user:' + OWNER, JSON.stringify({ email: OWNER, role: 'owner', active: true }));
const slack = []; let NOW = Date.parse('2026-12-29T10:00:00Z');
const sniffImage = b => (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47 ? 'image/png' : null);
const d = { okJson, deny, isAdmin, rolesOf, sniffImage, MAX_IMAGE_BYTES: 4 * 1024 * 1024, slackPost: async (_e, t) => { slack.push(t); }, now: () => NOW,
  sessionPhone: async (_e, s) => (s === 'sess-client' ? CLIENT : ''), eventsOf: async () => [{ token: TOKEN, event_name: 'החתונה של דנה ויואב בדיקה', event_date: '14.03.2027' }] };
const API = 'https://go-staging.ishur.io';
const call = async (p, body, h = {}) => { const fn = p === '/api/vendors' ? handleVendors : p === '/api/vendor-join' ? handleVendorJoin : handleVendorsAdmin;
  const r = await fn(new Request(API + p, { method: 'POST', headers: { 'cf-connecting-ip': '9.9.9.9', ...h }, body: JSON.stringify(body) }), env, '*', d); return { status: r.status, text: await r.text() }; };
const adm = async body => JSON.parse((await call('/api/vendors-admin', { admin_key: KEY, ...body }, { 'x-ishur-user': OWNER })).text);
const pubBodies = [];   /* every public answer a browser got, as text: searched for phones at the end */

const { server, base } = await serve();
const browser = await chromium.launch({ channel: 'chrome' });
const errs = [], outside = [];
let claimPays = true, boardSt = await boardStatus();
async function ctx(w, h, o = {}) {
  const cx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'he-IL', colorScheme: o.dark ? 'dark' : 'light' });
  await cx.addInitScript(a => { try { localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'essential', until: Date.now() + 864e5 })); if (a.admin) localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_guide:' + a.tok, '1'); localStorage.setItem('ishur_guide:demo', '1'); localStorage.setItem('ishur_tour_dashboard', 'done'); if (a.session) localStorage.setItem('ishur_acct_session', a.session); } catch (e) {} }, { admin: !!o.admin, session: o.session || '', tok: TOKEN });
  await cx.route('**/*', async route => { const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) { { let from = ''; try { from = new URL(rq.frame().url()).pathname; } catch (e) {} outside.push(from + ' → ' + u.host + u.pathname); }; return route.abort(); }
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }; if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: H, body: '{}' });
    if (u.pathname.startsWith('/api/vendor-img/')) { const r = await handleVendorImg(env, u.pathname); return route.fulfill({ status: r.status, headers: { ...H, 'Content-Type': r.headers.get('Content-Type') || 'text/plain' }, body: Buffer.from(await r.arrayBuffer()) }); }
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/vendors' || u.pathname === '/api/vendor-join') { const r = await call(u.pathname, b || {}); pubBodies.push(r.text); return route.fulfill({ status: r.status, headers: H, contentType: 'application/json', body: r.text }); }
    if (u.pathname === '/api/vendors-admin') { const r = await call(u.pathname, b || {}, { 'x-ishur-user': OWNER }); if (process.env.DBG && b && b.action !== 'photo-get') console.log('    admin ' + b.action + ' → ' + r.text.slice(0, 90) + (b.action === 'list' ? ' books ' + JSON.parse(r.text).books.length : '')); return route.fulfill({ status: r.status, headers: H, contentType: 'application/json', body: r.text }); }
    let out = { ok: true }, st = 200;
    if (u.pathname === '/api/account/otp') { if (String(b && b.phone).replace(/\D/g, '') === CLIENT_LOCAL) out = { ok: true }; else { st = 404; out = { ok: false, error: 'no-events' }; } }   /* stub: no code is sent */
    else if (u.pathname === '/api/account/login') out = b && b.code === '123456' ? { ok: true, session: 'sess-client' } : { ok: false };
    else if (u.pathname === '/api/auth/me') out = { ok: true, user: { email: OWNER, name: 'בודק', role: 'owner', roles: ['admin'], pages: 'all' } };
    else if (u.pathname === '/api/status') out = boardSt;
    else if (u.pathname === '/api/claim') out = claimPays ? { ok: true, token: TOKEN, pin: '4827', pin_phone: CLIENT_LOCAL } : { ok: false };
    return route.fulfill({ status: st, contentType: 'application/json', headers: H, body: JSON.stringify(out) }); });
  const page = await cx.newPage(); page.on('pageerror', e => errs.push(e.message)); return page; }
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const radius = (page, sel) => page.evaluate(s => Math.max(0, ...[...document.querySelectorAll(s)].map(e => { const cs = getComputedStyle(e), r = parseFloat(cs.borderTopLeftRadius) || 0; return /%/.test(cs.borderTopLeftRadius) ? 0 : r; })), sel);
const text = page => page.evaluate(() => document.body.innerText);
const NOERR = /שגיאה|נכשל|תקלה|error|failed/i;

try {
/* photos for the fixtures: real JPEGs, drawn in the browser */
const blank = await ctx(400, 300); await blank.goto(base + '/vendor-join.html');
const jpg = (hue, label) => blank.evaluate(([hu, t]) => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d'); x.fillStyle = 'hsl(' + hu + ' 35% 42%)'; x.fillRect(0, 0, 900, 600); x.fillStyle = 'hsl(' + hu + ' 40% 78%)'; for (let i = 0; i < 6; i++) x.fillRect(60 + i * 135, 180 + (i % 2) * 90, 105, 150); x.fillStyle = '#fff'; x.font = '600 40px sans-serif'; x.fillText(t, 60, 90); return c.toDataURL('image/jpeg', 0.8); }, [hue, label]);
async function seed(i, over = {}, pk = 1) {
  const r = await adm({ action: 'save', vendor: { name: 'סטודיו בדיקה ' + (i + 1), contact: 'דנה בדיקה', category: 'magnets', areas: ['מרכז'], phone: VPH[i], fee_pct: 10, about: 'מגנטים מודפסים במקום, שני צלמים.', notes: 'הערה פנימית', ...over, status: undefined } });
  if (!r.ok) throw new Error('seed ' + JSON.stringify(r)); const id = r.row.id;
  await adm({ action: 'pkg', id, pkg: { title: 'חבילת בסיס', price: 2000 + i * 100, includes: '300 מגנטים, צלם אחד' } });
  if (pk > 1) await adm({ action: 'pkg', id, pkg: { title: 'חבילה מלאה', price: 3200, deposit: 400, includes: '600 מגנטים, שני צלמים, אלבום' } });
  for (let k = 0; k < 2; k++) await adm({ action: 'photo', id, data: await jpg((i * 47 + k * 20) % 360, 'TEST ' + (i + 1)), w: 900, h: 600, alt: 'צילום לדוגמה' });
  if (over.status !== 'new') await adm({ action: 'save', vendor: { id, status: over.status || 'active' } });
  return id;
}
const ids = []; for (let i = 0; i < 5; i++) ids.push(await seed(i, {}, i === 0 ? 2 : 1));
const photoId = await seed(5, { name: 'צלם בדיקה', category: 'photo', areas: ['צפון', 'מרכז'] });
const pausedId = await seed(6, { name: 'ספק מושהה בדיקה', status: 'paused' });
await blank.context().close();

/* ═══ 1. the switch is missing = "soon" ═══ */
console.log('\nsoon (the switch is not set):');
let page = await ctx(390, 844); await page.goto(base + '/vendors.html'); await page.waitForTimeout(600);
let t = await text(page);
ok(/הספקים שלנו/.test(t) && /בקרוב/.test(t) && await page.isVisible('#soon') && !(await page.isVisible('#on')), 'soon: the page says "הספקים שלנו" and "בקרוב", the vendors part is closed');
ok(await page.evaluate(() => document.querySelectorAll('.v').length === 0 && document.querySelectorAll('#soon .lead').length === 2 && document.querySelectorAll('#soon button:not([hidden])').length === 1), 'soon: two short lines and ONE button, no vendor card');
ok(!/סטודיו בדיקה|צלם בדיקה/.test(t) && pubBodies.every(x => !/סטודיו|vendors"|groups/.test(x)), 'soon: no vendor name reaches the browser, in the page or in an answer');
const li = JSON.parse((await call('/api/vendors', { action: 'list' })).text), le = JSON.parse((await call('/api/vendors', { action: 'lead', session: 'sess-client', vendor: ids[0], date: '2027-03-14' })).text);
ok(li.mode === 'soon' && !li.groups && le.mode === 'soon' && !le.sent && ![...env.RATE.m.keys()].some(k => k.startsWith('vlead:')), 'soon: the list and the request routes answer only "soon"; no request is stored');
const key0 = JSON.parse(env.RATE.m.get('vendor:' + ids[0])).portfolio[0].key;
ok((await handleVendorImg(env, `/api/vendor-img/${ids[0]}/${key0}`)).status === 404, 'soon: a vendor photo address answers 404');
ok(await fits(page) && await page.evaluate(() => document.querySelector('#tellBtn').getBoundingClientRect().height >= 44 && document.querySelector('.mark').getBoundingClientRect().height >= 44) && await radius(page, '#soon *') <= 8, 'soon: fits 390px, targets ≥ 44px, no corner above 8px');
await shot(page, 'vendors-soon-390');
/* the one optional field: no session → the existing phone + code sign-in */
await page.click('#tellBtn'); await page.waitForSelector('#lgP');
ok(await page.isVisible('#lgP') && !(await page.isVisible('#tellDone')) && !env.RATE.m.has('vinterest:' + CLIENT), 'soon: with no session the button asks for the phone; nothing is stored yet');
await page.fill('#lgP', '050-999-9999'); await page.click('#lgGo'); await page.waitForTimeout(300);
ok(/ללקוחות ishur/.test(await page.textContent('#tellSay')) && !NOERR.test(await text(page)), 'soon: a phone that is not a client gets a calm line, no error wording', await page.textContent('#tellSay'));
await page.fill('#lgP', '050-000-0101'); await page.click('#lgGo'); await page.waitForSelector('#lgCode', { state: 'visible' });
await shot(page, 'vendors-soon-signin-390');
await page.fill('#lgCode', '123456'); await page.click('#lgOk'); await page.waitForSelector('#tellDone', { state: 'visible' });
ok(env.RATE.m.has('vinterest:' + CLIENT) && JSON.parse(env.RATE.m.get('vinterestidx')).includes(CLIENT) && slack.length === 0, 'soon: after the code the interest mark is stored (key + index); no message goes anywhere');
await shot(page, 'vendors-soon-done-390');
await page.reload(); await page.waitForSelector('#tellDone', { state: 'visible' });
ok(!(await page.isVisible('#tellBtn')), 'soon: on a return visit the client sees "רשמנו", not the button again');
await page.context().close();
page = await ctx(390, 844, { session: 'sess-client', dark: true }); await page.goto(base + '/vendors.html'); await page.waitForSelector('#tellDone', { state: 'visible' });
ok(await page.evaluate(() => { const c = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number); return c[0] + c[1] + c[2] < 150; }), 'soon: a device in dark mode gets the dark look');
await shot(page, 'vendors-soon-dark-390'); await page.context().close();
page = await ctx(1440, 900); await page.goto(base + '/vendors.html'); await page.waitForTimeout(500); ok(await fits(page), 'soon: desktop 1440 fits'); await shot(page, 'vendors-soon-1440'); await page.context().close();
/* the join form is closed too */
page = await ctx(390, 844); await page.goto(base + '/vendor-join.html'); await page.waitForFunction(() => document.querySelector('.step.on').getAttribute('data-step') === 'closed');
const before = env.RATE.m.size;
const jr = JSON.parse((await call('/api/vendor-join', { name: 'דני בדיקה', business: 'עסק בדיקה', category: 'dj', areas: ['דרום'], phone: '050-000-0299', consent: true })).text);
ok(/בקרוב/.test(await text(page)) && jr.open === false && env.RATE.m.size === before, 'soon: the join form shows one calm "בקרוב" screen and the route stores nothing');
await shot(page, 'vendor-join-closed-390'); await page.context().close();

/* ═══ 2. "join": the form is open, the vendors page is still "soon" ═══ */
console.log('\njoin form (VENDORS = "join"):');
env.VENDORS = 'join';
page = await ctx(390, 844); await page.goto(base + '/vendors.html'); await page.waitForTimeout(500);
ok(await page.isVisible('#soon') && !(await page.isVisible('#on')), 'join: the public vendors page is still "soon"'); await page.context().close();
page = await ctx(390, 844); await page.goto(base + '/vendor-join.html'); await page.waitForTimeout(600);
const onStep = () => page.evaluate(() => document.querySelector('.step.on').getAttribute('data-step'));
const next = async () => { await page.click('.step.on .go'); await page.waitForTimeout(520); };
ok(await onStep() === 'who' && /1 מתוך 4/.test(await page.textContent('#n')) && await page.evaluate(() => [...document.querySelectorAll('.step')].filter(s => getComputedStyle(s).visibility === 'visible').length === 1), 'join: opens on one screen, 1 of 4');
await shot(page, 'vendor-join-1-390');
await next(); ok(await onStep() === 'who' && /קוראים/.test(await page.textContent('#eWho')), 'join: an empty name stays and says what is needed');
await page.fill('#name', 'דני בדיקה'); await page.fill('#business', 'מגנטים בדיקה חדשה'); await next();
ok(await onStep() === 'what', 'join: screen 2 asks the category and the areas'); await next();
ok(await onStep() === 'what' && /תחום/.test(await page.textContent('#eWhat')), 'join: no category stays on the screen');
await page.click('#cats label:nth-child(1)'); await page.click('#areas label:nth-child(4)'); await page.click('#areas label:nth-child(3)');
ok(await page.evaluate(() => [...document.querySelectorAll('.step.on .chips label, .step.on .go, #back')].every(e => e.getBoundingClientRect().height >= 44) && document.documentElement.scrollWidth <= innerWidth) && await page.evaluate(() => { const s = document.querySelector('.step.on'); return s.scrollHeight <= s.clientHeight + 1; }), 'join: chips ≥ 44px, the screen fits 390x844 with no scrolling');
await page.waitForTimeout(300); await shot(page, 'vendor-join-2-390'); await next();
await page.fill('#phone', '03-555'); await next(); ok(await onStep() === 'reach' && /נייד/.test(await page.textContent('#eReach')), 'join: a bad phone stays on the screen');
await page.fill('#phone', '050-000-0208'); await page.fill('#price', '1,800 עד 3,000 ₪'); await page.fill('#link', 'instagram.com/test.magnets'); await shot(page, 'vendor-join-3-390'); await next();
ok(await onStep() === 'agree' && /4 מתוך 4/.test(await page.textContent('#n')) && /אני מאשר\/ת לקבל פניות דרך ishur בעמלה/.test(await text(page)), 'join: the last screen carries the consent line, word for word');
await page.click('#send'); await page.waitForTimeout(300); ok(await onStep() === 'agree' && /מסמנים/.test(await page.textContent('#eAgree')), 'join: no consent, no send');
await page.check('#consent'); await shot(page, 'vendor-join-4-390'); await page.click('#send'); await page.waitForFunction(() => document.querySelector('.step.on').getAttribute('data-step') === 'done');
const joinedId = env.RATE.m.get('vendorph:' + VPH[7]), joined = joinedId ? JSON.parse(env.RATE.m.get('vendor:' + joinedId)) : {};
ok(joined.status === 'new' && joined.src === 'join' && joined.category === 'magnets' && joined.areas.length === 2 && joined.phone === VPH[7] && !!joined.consent_at && JSON.parse(env.RATE.m.get('vendoridx')).includes(joinedId), 'join: the vendor lands as status "new" with the consent time, in the index', JSON.stringify({ s: joined.status, n: joined.name, c: joined.contact }));
ok(slack.length === 1 && !slack[0].includes('0208') && !NOERR.test(await text(page)), 'join: the team gets one line with no phone in it; the person sees no error wording');
await shot(page, 'vendor-join-done-390');
const again = JSON.parse((await call('/api/vendor-join', { name: 'אחר בדיקה', business: 'דריסה', category: 'dj', areas: ['דרום'], phone: '0500000208', consent: true })).text);
ok(again.ok && JSON.parse(env.RATE.m.get('vendor:' + joinedId)).name === joined.name, 'join: the same phone again does not overwrite the vendor');
let last = null; for (let i = 0; i < 70; i++) last = JSON.parse((await call('/api/vendor-join', { name: 'הצפה בדיקה', business: 'הצפה ' + i, category: 'dj', areas: ['דרום'], phone: '05000003' + String(10 + i), consent: true }, { 'cf-connecting-ip': '7.7.7.7' })).text);
const flood = JSON.parse(env.RATE.m.get('vendoridx')).map(id => JSON.parse(env.RATE.m.get('vendor:' + id))).filter(v => /^הצפה/.test(v.name || '') || /^הצפה/.test(v.business || ''));
ok(last.ok && flood.length < 70 && flood.length <= 60 && flood.filter(v => v.flag === 'flood').length > 0, 'join: rate limit: one address in one hour is flagged after a few forms and dropped after 60', flood.length + ' stored of 70');
for (const v of flood) await env.RATE.delete('vendor:' + v.id); await env.RATE.put('vendoridx', JSON.stringify(JSON.parse(env.RATE.m.get('vendoridx')).filter(id => !flood.some(v => v.id === id))));
await page.context().close();
page = await ctx(1440, 900); await page.goto(base + '/vendor-join.html'); await page.waitForTimeout(500); await shot(page, 'vendor-join-1-1440'); await page.context().close();

/* ═══ 3. "on" ═══ */
console.log('\non (VENDORS = "on"):');
env.VENDORS = 'on'; pubBodies.length = 0;
page = await ctx(390, 844); await page.goto(base + '/vendors.html'); await page.waitForSelector('.v');
const cards = () => page.$$eval('.v', a => a.map(x => x.getAttribute('data-id')));
const day1 = await cards();
ok(day1.length === 3 && day1.every(id => ids.includes(id)) && /צלמי מגנטים/.test(await page.textContent('.grp h2')), 'on: the first category (magnet photographers) shows 3 of its 5 vendors');
ok(!(await text(page)).includes('ספק מושהה') && !(await text(page)).includes('מגנטים בדיקה חדשה'), 'on: a paused vendor and a "new" vendor are not shown');
const card = await page.evaluate(() => { const v = document.querySelector('.v'); return { name: v.querySelector('h3').textContent, area: v.querySelector('.where').textContent, imgs: [...v.querySelectorAll('.gal img')].map(i => ({ lazy: i.loading, src: i.getAttribute('src') })), pk: [...v.querySelectorAll('.pk li')].map(l => l.innerText.replace(/\s+/g, ' ')), btn: v.querySelector('[data-ask]').textContent, h: v.querySelector('[data-ask]').getBoundingClientRect().height }; });
ok(/סטודיו בדיקה/.test(card.name) && card.area === 'מרכז' && card.imgs.length === 2 && card.imgs.every(i => i.lazy === 'lazy' && /\/api\/vendor-img\/v[0-9a-f]{10}\/[0-9a-f]{12}$/.test(i.src)) && card.btn === 'בדיקת תאריך' && card.h >= 44, 'on: a card has the name, the area, a lazy gallery and the "בדיקת תאריך" button (≥ 44px)', JSON.stringify(card.pk));
ok(card.pk.length >= 1 && card.pk.every(x => /₪\d/.test(x) && /מקדמת הזמנה ל־ishur/.test(x)), 'on: every package shows its fixed price and the deposit split');
await page.waitForFunction(() => { const i = document.querySelector('.v .gal img'); return i && i.complete && i.naturalWidth > 0; });
ok(true, 'on: the first photo really loads from the photo route');
const split = await page.evaluate(() => [...document.querySelectorAll('.pk li')].map(l => l.innerText).map(x => (x.match(/₪([\d,]+)/g) || []).map(s => Number(s.replace(/[₪,]/g, '')))).filter(a => a.length === 3));
ok(split.length >= 3 && split.every(a => a[1] + a[2] === a[0] && a[1] > 0), 'on: deposit + balance = the listed price on every package (the client never pays more)', JSON.stringify(split.slice(0, 3)));
ok(await fits(page) && await radius(page, '#on *, dialog, dialog *') <= 8 && await page.evaluate(() => [...document.querySelectorAll('.chip, .v .btn, select.area')].every(e => e.getBoundingClientRect().height >= 44)), 'on: fits 390px, targets ≥ 44px, no corner above 8px');
await shot(page, 'vendors-on-390'); await shot(page, 'vendors-on-390-full', true);
/* another category, the area filter */
await page.click('[data-cat=photo]'); await page.waitForTimeout(150);
ok((await cards()).join() === photoId, 'on: the category chips switch the list');
await page.click('[data-cat=magnets]'); await page.selectOption('#area', 'צפון'); await page.waitForTimeout(300);
ok((await cards()).length === 0 && /כל הארץ/.test(await page.textContent('#groups')) && !NOERR.test(await text(page)), 'on: an area with no vendor in the category says so calmly');
await page.selectOption('#area', ''); await page.waitForTimeout(300);
/* rotation */
const same = (await (async () => { await page.reload(); await page.waitForSelector('.v'); return cards(); })()).join() === day1.join();
const seen = new Set(day1), orders = [day1.join()];
for (let i = 1; i <= 6; i++) { NOW += 86400000; await page.reload(); await page.waitForSelector('.v'); const c = await cards(); c.forEach(x => seen.add(x)); orders.push(c.join()); }
ok(same, 'rotation: the same day gives the same three in the same order');
ok(new Set(orders).size >= 4 && seen.size === 5, 'rotation: the order changes with the day, and within a week every one of the 5 vendors is shown', new Set(orders).size + ' different line-ups in 7 days, ' + seen.size + ' vendors seen');
/* the request: not signed in */
await page.click('.v [data-ask]'); await page.waitForSelector('dialog[open]');
ok(await page.inputValue('#dDate') === '' && await page.$$eval('#dPkg option', o => o.length) >= 1, 'request: the sheet opens with the package list; no date for a visitor who is not signed in');
await page.fill('#dDate', '2027-05-20'); await page.click('#dSend'); await page.waitForSelector('#dLogin #lgP');
ok(![...env.RATE.m.keys()].some(k => k.startsWith('vlead:')), 'request: with no session nothing is stored; the sheet asks to sign in');
await shot(page, 'vendors-request-signin-390');
await page.fill('#lgP', CLIENT_LOCAL); await page.click('#lgGo'); await page.waitForSelector('#lgCode', { state: 'visible' }); await page.fill('#lgCode', '123456'); await page.click('#lgOk');
await page.waitForSelector('#dDone', { state: 'visible' });
let leads = [...env.RATE.m.keys()].filter(k => k.startsWith('vlead:')).map(k => JSON.parse(env.RATE.m.get(k)));
ok(leads.length === 1 && leads[0].phone === CLIENT && leads[0].date === '2027-05-20' && leads[0].state === 'new' && /דנה ויואב/.test(leads[0].name) && JSON.parse(env.RATE.m.get('vleadidx')).length === 1, 'request: after the sign-in ONE request is stored for the team (vendor, package, date, who asked)');
ok(/הבקשה אצלנו/.test(await text(page)) && /לא משלמים/.test(await text(page)), 'request: the sheet ends on what was done and what happens next');
await shot(page, 'vendors-request-done-390'); await page.click('#dOk'); await page.context().close();
/* signed in from the start: the date comes from the client's event */
page = await ctx(1440, 900, { session: 'sess-client' }); await page.goto(base + '/vendors.html'); await page.waitForSelector('.v');
ok(await fits(page) && await page.evaluate(() => { const r = [...document.querySelectorAll('.v')].map(v => v.getBoundingClientRect()); return r.length === 3 && Math.abs(r[0].top - r[1].top) < 2 && Math.abs(r[1].top - r[2].top) < 2; }), 'on: desktop 1440 shows the three cards in one row');
await page.waitForFunction(() => [...document.querySelectorAll('.v .gal img:first-child')].every(i => i.complete && i.naturalWidth > 0)); await shot(page, 'vendors-on-1440');
NOW += 5; await page.click('.v:nth-child(2) [data-ask]'); await page.waitForSelector('dialog[open]');
ok(await page.inputValue('#dDate') === '2027-03-14', 'request: for a signed-in client the event date is already filled (14.03.2027)');
await page.fill('#dNote', 'אפשר גם בשעות הצהריים?'); await shot(page, 'vendors-request-1440'); await page.click('#dSend'); await page.waitForSelector('#dDone', { state: 'visible' });
leads = [...env.RATE.m.keys()].filter(k => k.startsWith('vlead:')).map(k => JSON.parse(env.RATE.m.get(k)));
ok(leads.length === 2 && leads.some(l => l.date === '2027-03-14' && /צהריים/.test(l.note)), 'request: the second request is stored with its note');
/* no vendor phone, anywhere a client can see */
const dom = await page.evaluate(() => document.documentElement.outerHTML), allPub = pubBodies.join('\n');
const phoneForms = VPH.flatMap(p => [p, '0' + p.slice(3), p.slice(3), '0' + p.slice(3, 5) + '-' + p.slice(5, 8) + '-' + p.slice(8)]);
ok(pubBodies.length > 10 && phoneForms.every(f => !allPub.includes(f)) && !/"phone"|"contact"|"notes"|"agreement"|"fee_pct"|"link"/.test(allPub), 'no phone: none of ' + pubBodies.length + ' public answers carries a vendor phone, contact, notes, link or fee');
ok(phoneForms.every(f => !dom.includes(f)) && !/wa\.me|tel:|whatsapp:\/\//i.test(dom) && !allPub.includes(CLIENT), 'no phone: the page has no tel: link, no wa.me link and no vendor phone; the client phone is not echoed back either');
ok(slack.filter(x => /פנייה חדשה/.test(x)).length === 2 && slack.every(x => !phoneForms.some(f => x.includes(f)) && !x.includes(CLIENT)), 'request: the team gets one line for each request, with no phone in it');
await page.context().close();

/* ═══ 4. the back office ═══ */
console.log('\nback office (next/vendors.html):');
env.VENDORS = 'soon';   /* it works with the public side closed */
const denied = await call('/api/vendors-admin', { admin_key: 'wrong', action: 'list' }), noUser = JSON.parse((await call('/api/vendors-admin', { admin_key: KEY, action: 'list' }, { 'x-ishur-user': 'staff@example.com' })).text);
ok(denied.status === 403 && noUser.ok === false, 'office: a wrong key gets 403 and a signed-in user who is not owner or admin gets nothing');
page = await ctx(390, 844, { admin: true }); await page.goto(base + '/next/vendors.html'); await page.waitForSelector('.vn-c[data-id]');
ok(/סגור/.test(await page.textContent('#modeLine')) && /1 לקוחות ביקשו עדכון/.test(await page.textContent('#modeLine')), 'office: the top line says the public page is closed and how many clients asked to be told', await page.textContent('#modeLine'));
ok((await page.$$eval('#tabs .vn-tab', a => a.map(x => x.textContent.split(' ·')[0]))).join() === 'ספקים,פניות,הזמנות,כסף', 'office: four tabs: ספקים, פניות, הזמנות, כסף');
ok(await page.$$eval('.vn-c[data-id]', a => a.length) === 8 && /חדש, ממתין לאישור/.test(await page.textContent(`.vn-c[data-id="${joinedId}"]`)), 'office: the list shows all 8 vendors; the one from the form waits as "new"');
ok(await fits(page) && await page.evaluate(() => [...document.querySelectorAll('.vn-tab, .vn-chip, .vn-acts > *, .vn-bar .ic-btn')].every(e => e.getBoundingClientRect().height >= 44)) && await radius(page, '.vn-wrap *') <= 8, 'office: at 390 nothing scrolls sideways, actions ≥ 44px, no corner above 8px');
await shot(page, 'office-vendors-390');
ok(await page.evaluate(() => !!document.querySelector('#ishBar, .ish-bar, nav, [class*=ish]')), 'office: the back-office bar still draws on the phone');
await page.context().close();
page = await ctx(1440, 900, { admin: true }); await page.goto(base + '/next/vendors.html'); await page.waitForSelector('.vn-c[data-id]'); await page.waitForTimeout(600);
const menu = await page.evaluate(() => [...document.querySelectorAll('a[href]')].filter(a => /(^|\/)vendors\.html$/.test(a.getAttribute('href'))).map(a => a.textContent.trim()));
ok(menu.includes('ספקים') && menu.filter(x => x === 'ספקים').length === 1, 'office: the menu has ONE "ספקים" entry, in the sales group', JSON.stringify(menu));
const edge = await page.evaluate(() => { const w = document.querySelector('.vn-wrap').getBoundingClientRect(), rail = [...document.querySelectorAll('body *')].filter(e => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return c.position === 'fixed' && r.height > 600 && r.width > 150 && r.width < 400 && r.right >= innerWidth - 1; })[0]; return { wrapRight: Math.round(w.right), railLeft: rail ? Math.round(rail.getBoundingClientRect().left) : null }; });
ok(edge.railLeft !== null && edge.wrapRight <= edge.railLeft && await fits(page), 'office: at 1440 the content ends before the side rail starts', JSON.stringify(edge));
/* add a vendor */
await page.click('[data-act=add]'); const nv = '.vn-c[data-id=""]';
await page.fill(nv + ' [data-v=name]', 'שמלות בדיקה'); await page.fill(nv + ' [data-v=contact]', 'רוני בדיקה'); await page.fill(nv + ' [data-v=phone]', '050-000-0209'); await page.click(nv + ' [data-act=save]'); await page.waitForTimeout(300);
ok(await page.isVisible(nv), 'office: a vendor with no category is not added (the screen says what is missing)');
await page.selectOption(nv + ' [data-v=category]', 'dresses'); await page.check(nv + ' [data-area][value="מרכז"]'); await page.fill(nv + ' [data-v=fee_pct]', '12'); await page.click(nv + ' [data-act=save]');
await page.waitForFunction(() => [...document.querySelectorAll('.vn-c h3')].some(h => h.textContent === 'שמלות בדיקה') && !document.querySelector('.vn-c[data-id=""]'));
const newId = env.RATE.m.get('vendorph:972500000209'), C = `.vn-c[data-id="${newId}"]`;
ok(!!newId && JSON.parse(env.RATE.m.get('vendor:' + newId)).status === 'new' && await page.isVisible(C + ' .vn-more'), 'office: the new vendor is saved as "new" and opens for packages and photos');
/* an active vendor needs a package: the Worker refuses, the screen stays */
await page.selectOption(C + ' [data-act=status]', 'active'); await page.waitForTimeout(300);
ok(JSON.parse(env.RATE.m.get('vendor:' + newId)).status === 'new', 'office: a vendor with no package cannot be made active');
await page.fill(C + ' .vn-pk[data-pkg=""] [data-p=title]', 'שמלה בהשכרה'); await page.fill(C + ' .vn-pk[data-pkg=""] [data-p=price]', '4500'); await page.fill(C + ' .vn-pk[data-pkg=""] [data-p=includes]', 'מדידה, התאמות, ניקוי'); await page.click(C + ' .vn-pk[data-pkg=""] [data-act=pkg-save]');
await page.waitForSelector(C + ' .vn-pk:not([data-pkg=""]) .vn-money');
ok(/₪4,500 בסך הכול: ₪540 מקדמה אלינו.*₪3,960 לספק/.test(await page.textContent(C + ' .vn-money')), 'office: the package line shows the money rule: 4,500 = 540 deposit to us (12%) + 3,960 to the vendor', await page.textContent(C + ' .vn-money'));
/* photo upload through the real file field */
await page.setInputFiles(C + ' [data-up]', path.join(ROOT, 'assets/logo-gold.png'));
await page.waitForSelector(C + ' .vn-ph figure img');
const nvRec = JSON.parse(env.RATE.m.get('vendor:' + newId)), stored = env.RATE.m.get(`vimg:${newId}:${nvRec.portfolio[0].key}`);
ok(nvRec.portfolio.length === 1 && stored && sniffImage(new Uint8Array(stored)) === 'image/jpeg' && /1 מתוך 8/.test(await page.textContent(C)), 'office: a picked file is made into a JPEG on the device, stored in KV and shown (1 of 8)');
await page.selectOption(C + ' [data-act=status]', 'active'); await page.waitForFunction(id => /פעיל/.test(document.querySelector(`.vn-c[data-id="${id}"] .vn-st`).textContent), newId);
ok(JSON.parse(env.RATE.m.get('vendor:' + newId)).status === 'active', 'office: with a package the status changes to active');
await page.fill(C + ' [data-v=about]', 'סטודיו קטן לשמלות כלה.'); await page.click(C + ' [data-act=save]'); await page.waitForTimeout(300);
ok(JSON.parse(env.RATE.m.get('vendor:' + newId)).about === 'סטודיו קטן לשמלות כלה.' && JSON.parse(env.RATE.m.get('vendor:' + newId)).portfolio.length === 1, 'office: an edit saves and keeps the packages and photos');
await shot(page, 'office-vendor-open-1440', true);
/* upload caps, on the route itself */
const big = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF]), Buffer.alloc(d.MAX_IMAGE_BYTES)]).toString('base64');
const tooBig = await adm({ action: 'photo', id: newId, data: big }), notImg = await adm({ action: 'photo', id: newId, data: Buffer.from('<html><script>alert(1)</script>').toString('base64') });
const tiny = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF]), Buffer.alloc(200)]).toString('base64'); let capRes = []; const L0 = env.RATE.lists;
for (let i = 0; i < MAX_PHOTOS + 1; i++) capRes.push((await adm({ action: 'photo', id: newId, data: tiny })).ok);
const after = JSON.parse(env.RATE.m.get('vendor:' + newId));
ok(tooBig.ok === false && notImg.ok === false && !!tooBig.he && !!notImg.he, 'cap: a file over the size limit and a file that is not an image are refused, with a Hebrew line', tooBig.he + ' | ' + notImg.he);
ok(after.portfolio.length === MAX_PHOTOS && capRes.filter(Boolean).length === MAX_PHOTOS - 1 && capRes[MAX_PHOTOS - 1] === false && capRes[MAX_PHOTOS] === false && [...env.RATE.m.keys()].filter(k => k.startsWith(`vimg:${newId}:`)).length === MAX_PHOTOS && env.RATE.lists === L0, `cap: the vendor stops at ${MAX_PHOTOS} photos; photo ${MAX_PHOTOS + 1} is refused and not stored; no key listing is used to count`);
for (const x of after.portfolio.slice(1)) await adm({ action: 'photo-del', id: newId, key: x.key });
ok(JSON.parse(env.RATE.m.get('vendor:' + newId)).portfolio.length === 1 && [...env.RATE.m.keys()].filter(k => k.startsWith(`vimg:${newId}:`)).length === 1, 'office: deleting a photo removes it from the list and from KV');
/* requests */
await page.click('[data-tab=leads]'); await page.waitForSelector('.vn-c[data-key]');
const lt = await page.textContent('#view');
ok(await page.$$eval('.vn-c[data-key]', a => a.length) === 2 && /דנה ויואב/.test(lt) && /050-000-0101/.test(lt) && /20\.05\.27/.test(lt) && /צהריים/.test(lt) && /חדשה/.test(lt), 'office · פניות: who asked (with the phone, for the team), vendor, package, date, state, the note');
await shot(page, 'office-leads-1440');
const L = '.vn-c[data-key]:first-child'; await page.fill(L + ' [data-act=lead-note]', 'דיברנו, מחכים לספק'); await page.selectOption(L + ' [data-act=lead-state]', 'handled'); await page.waitForTimeout(400);
const lk = await page.getAttribute(L, 'data-key');
ok(JSON.parse(env.RATE.m.get('vlead:' + lk)).state === 'handled' && JSON.parse(env.RATE.m.get('vlead:' + lk)).team_note === 'דיברנו, מחכים לספק', 'office · פניות: the state and the team note are saved');
await page.click(L + ' [data-act=book-from-lead]'); await page.waitForSelector('.vn-c[data-book]', { timeout: 6000 })
const bid = await page.getAttribute('.vn-c[data-book]', 'data-book'); let bk = JSON.parse(env.RATE.m.get('vbook:' + bid));
ok(bk.state === 'requested' && bk.deposit + bk.balance === bk.price && bk.deposit > 0 && bk.pay.status === 'none' && bk.pay.link_id === null && JSON.parse(env.RATE.m.get('vlead:' + lk)).book === bid, 'office · הזמנות: a booking opens from the request with the price frozen (deposit + balance = price) and a place for a pay link', JSON.stringify({ p: bk.price, d: bk.deposit, b: bk.balance }));
ok(await page.$$eval('.vn-c[data-book] [data-act=book-state] option', o => o.map(x => x.value)).then(v => !v.includes('deposit-paid')), 'office · הזמנות: "מקדמה שולמה" cannot be picked from the list without a reference');
await page.selectOption('.vn-c[data-book] [data-act=book-state]', 'vendor-confirmed'); await page.waitForTimeout(300);
await page.click('.vn-c[data-book] [data-act=paid]'); await page.waitForTimeout(250);
ok(JSON.parse(env.RATE.m.get('vbook:' + bid)).pay.status === 'none', 'office · הזמנות: "מקדמה שולמה" with no reference does nothing');
await page.fill('.vn-c[data-book] [data-ref]', 'TEST-REF-1001'); await shot(page, 'office-books-1440'); await page.click('.vn-c[data-book] [data-act=paid]');
await page.waitForFunction(() => /מקדמה שולמה/.test(document.querySelector('.vn-c[data-book] .vn-st').textContent));
bk = JSON.parse(env.RATE.m.get('vbook:' + bid));
ok(bk.state === 'deposit-paid' && bk.pay.status === 'paid' && bk.pay.method === 'manual' && bk.pay.ref === 'TEST-REF-1001' && bk.pay.by === OWNER, 'office · הזמנות: the owner marks the deposit paid by hand, with the reference and who marked it');
await page.click('[data-tab=money]'); await page.waitForSelector('.vn-note');
const mt = await page.textContent('#view');
ok(/אין העברות לספקים במודל הזה/.test(mt) && mt.includes('₪' + bk.deposit.toLocaleString('he-IL')) && /דצמבר 2026|ינואר 2027/.test(mt) && mt.includes(bk.vendor_name), 'office · כסף: the deposit shows per vendor and month as our commission, with "אין העברות לספקים במודל הזה"');
await shot(page, 'office-money-1440');
ok(!NOERR.test(await text(page)), 'office: no error wording on the screens');
await page.context().close();
page = await ctx(390, 844, { admin: true }); await page.goto(base + '/next/vendors.html#books'); await page.waitForSelector('.vn-c[data-book]');
ok(await fits(page), 'office · הזמנות: fits the phone'); await shot(page, 'office-books-390', true);
await page.click('[data-tab=money]'); await page.waitForSelector('.vn-note'); ok(await fits(page), 'office · כסף: fits the phone'); await shot(page, 'office-money-390');
await page.click('[data-tab=leads]'); await page.waitForSelector('.vn-c[data-key]'); await shot(page, 'office-leads-390', true); await page.context().close();

/* ═══ 5. the two entry points ═══ */
console.log('\nentry points (the board, the thanks page):');
const rowState = p => p.evaluate(() => { const r = document.getElementById('vendorsRow'), s = document.getElementById('vendorsSoon'); return { there: !!r, shown: !!r && !r.hidden && r.offsetParent !== null, href: r && r.getAttribute('href'), text: r && r.innerText.replace(/\s+/g, ' ').trim(), soon: !!s && !s.hidden, h: r ? r.getBoundingClientRect().height : 0, inCard: !!r && r.parentElement.id === 'addonsCard' }; });
env.VENDORS = 'soon';
page = await ctx(390, 844, { session: 'sess-client' }); await page.goto(base + '/dashboard.html?t=' + TOKEN); await page.waitForFunction(() => { const r = document.getElementById('vendorsRow'); return r && !r.hidden; }, null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(500);
ok(!(await rowState(page)).shown, 'board: the row sits inside the closed "שדרוגים ותוספות" section, so the board\'s first view does not change');
const openAddons = async p => { await p.evaluate(() => document.getElementById('addonsCard').scrollIntoView({ block: 'center' })); if (await p.evaluate(() => document.getElementById('addonsCard').classList.contains('sec-closed'))) await p.click('#addonsHead'); await p.waitForTimeout(400); };
await openAddons(page); let rs = await rowState(page);
ok(rs.shown && rs.inCard && rs.href === 'vendors.html' && /^הספקים שלנו ?בקרוב$/.test(rs.text) && rs.soon && rs.h >= 44, 'board: a paying client\'s board has ONE quiet row "הספקים שלנו" with the "בקרוב" tag, inside the add-ons card', JSON.stringify(rs));
await page.evaluate(() => document.getElementById('vendorsRow').scrollIntoView({ block: 'center' })); await page.waitForTimeout(300); await shot(page, 'board-row-soon-390');
ok(await fits(page), 'board: the row does not widen the board at 390'); await page.context().close();
env.VENDORS = 'on';
page = await ctx(1440, 900, { session: 'sess-client' }); await page.goto(base + '/dashboard.html?t=' + TOKEN); await page.waitForFunction(() => { const s = document.getElementById('vendorsSoon'); return s && s.hidden; }, null, { timeout: 15000 }).catch(() => {});
await openAddons(page); rs = await rowState(page); ok(rs.shown && !rs.soon && rs.text === 'הספקים שלנו', 'board: with the switch on, the "בקרוב" tag is gone', JSON.stringify(rs));
await page.evaluate(() => document.getElementById('vendorsRow').scrollIntoView({ block: 'center' })); await page.waitForTimeout(300); await shot(page, 'board-row-on-1440'); await page.context().close();
page = await ctx(390, 844); await page.goto(base + '/dashboard.html?demo=1'); await page.waitForSelector('#statusCard', { state: 'attached' }); await page.waitForTimeout(2500);
await openAddons(page).catch(() => {}); rs = await rowState(page); ok(rs.there && !rs.shown, 'board: the demo board (not a paying client) does not show the row'); await page.context().close();
boardSt = await boardStatus({ staff: true });
page = await ctx(390, 844); await page.goto(base + '/dashboard.html?t=' + TOKEN); await page.waitForSelector('#statusCard', { state: 'attached' }); await page.waitForTimeout(2500);
await openAddons(page).catch(() => {}); rs = await rowState(page); ok(rs.there && !rs.shown, 'board: a team member looking at a board does not get the row'); await page.context().close();
/* thanks page */
env.VENDORS = 'soon'; claimPays = true;
page = await ctx(390, 844); await page.goto(base + '/thanks.html'); await page.waitForSelector('#claimBox .claim.ok', { timeout: 15000 }); await page.waitForTimeout(400);
const line = () => page.evaluate(() => { const l = document.getElementById('vendorsLine'); return { shown: !l.hidden && l.offsetParent !== null, text: l.innerText.replace(/\s+/g, ' ').trim(), href: l.querySelector('a').getAttribute('href'), after: l.previousElementSibling && l.previousElementSibling.className, size: getComputedStyle(l).fontSize === getComputedStyle(l.previousElementSibling).fontSize }; });
let ln = await line();
ok(ln.shown && ln.text === 'ללקוחות שלנו: הספקים שלנו · בקרוב' && ln.href === 'vendors.html' && ln.after === 'fine' && ln.size, 'thanks: after a confirmed payment ONE line shows under the existing content, in the same style', JSON.stringify(ln));
await page.evaluate(() => document.getElementById('vendorsLine').scrollIntoView({ block: 'end' })); await shot(page, 'thanks-line-390'); await page.context().close();
claimPays = false;
page = await ctx(390, 844); await page.goto(base + '/thanks.html'); await page.waitForSelector('#claimBox'); await page.waitForTimeout(3500);
ln = await line(); ok(!ln.shown, 'thanks: a visitor with no confirmed payment does not see the line'); await page.context().close();
/* nowhere else */
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const others = ['index.html', 'sitemap.xml', 'account.html', 'upload.html', 'jobs.html', 'assets/footer.js', 'assets/site.js'].filter(f => fs.existsSync(path.join(ROOT, f)));
ok(others.every(f => !/vendors\.html|vendor-join/.test(read(f))) && (read('dashboard.html').match(/href="vendors\.html"/g) || []).length === 1 && (read('thanks.html').match(/href="vendors\.html"/g) || []).length === 1, 'entry points: only the board and the thanks page link to vendors.html; nothing links to the join form', others.join(' '));
ok(/name="robots" content="noindex"/.test(read('vendors.html')) && /name="robots" content="noindex"/.test(read('vendor-join.html')), 'both public pages are noindex');

ok(errs.length === 0, 'no page errors in any screen', errs.slice(0, 3).join(' | '));
const mine = outside.filter(h => /^\/(vendors|vendor-join|next\/vendors)(\.html)? /.test(h) && !/ → fonts\.(googleapis|gstatic)\.com\//.test(h));
ok(mine.length === 0, 'the three new pages ask no outside host for anything but the API (every outside request of any page is dropped by this check)', mine.join(' '));
console.log('    dropped requests of the existing pages (their own analytics): ' + [...new Set(outside.filter(h => !mine.includes(h)).map(h => h.replace(/\?.*$/, '')))].slice(0, 8).join(' , '));
} catch (e) { fail++; console.log('  ✗ the check stopped: ' + (e && e.stack || e)); }
await browser.close(); server.close();
console.log(`\n${n - fail} of ${n} passed` + (fail ? `, ${fail} FAILED` : ''));
process.exit(fail ? 1 : 0);
