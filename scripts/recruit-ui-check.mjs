// node scripts/recruit-ui-check.mjs [shots dir] — 27/12 the public hostess form (jobs.html) and the workers area (next/recruits.html), mocked API, fake names.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/jobs') u = '/jobs.html'; const p = path.join(root, u); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise(res => server.listen(0, '127.0.0.1', res)); const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0; const ok = (c, name, x = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (x ? '  [' + String(x).slice(0, 220) + ']' : '')); };
const shots = process.argv[2]; const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const row = { phone: '972501112233', name: 'דנה בדיקה', city: 'חולון', areas: ['מרכז'], days: ['ה'], exp: 'מלצרות', car: true, note: '', status: 'new', team_note: '', at: '2026-12-27T10:00:00Z', src: 'fb', flag: '', staff: false, form: true, off: ['2027-01-05'], events: 2, coming: 1, shifts: [{ tok8: 'bbbbbbbb', date: '2026-12-20', name: 'חתונת בדיקה ב' }], ratings: [], stars: null };
const posts = [], errs = [];
async function ctx(w, h) { const cx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'he-IL' }); await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'test-key'); } catch (e) {} });
  await cx.route('**/*', async route => { const rq = route.request(), u = new URL(rq.url()); if (u.origin === base) return route.continue(); if (!u.pathname.startsWith('/api/')) return route.abort();
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' }; if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: H, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {} let out = { ok: true };
    if (u.pathname === '/api/hostess-apply') { posts.push(['apply', b]); out = { ok: true }; }
    if (u.pathname === '/api/hostess-cands') { posts.push(['cands', b]); if (b.action === 'set' && b.status) row.status = b.status; if (b.action === 'touch') { row.calls = (row.calls || 0) + 1; row.last_call = '2026-12-29T09:00:00Z'; if (row.status === 'new') row.status = 'called'; } if (b.action === 'rate') { row.ratings = [{ id: 'r1', at: '2026-12-27T12:00:00Z', tok8: b.tok8, event: b.event, date: b.date, stars: b.stars, note: b.note }]; row.stars = b.stars; } if (b.action === 'set' && b.status === 'active') row.staff = true;
      out = b.action === 'list' ? { ok: true, rows: [row], counts: Object.fromEntries(['new', 'called', 'talked', 'fit', 'active', 'irrelevant', 'fired'].map(k => [k, row.status === k ? 1 : 0])), statuses: { new: 'השאירה פרטים', called: 'חויג, לא ענתה', talked: 'דיברנו', fit: 'מתאימה', active: 'גויסה', irrelevant: 'לא רלוונטית', fired: 'פוטרה' }, areas: ['צפון', 'חיפה והקריות', 'שרון', 'מרכז', 'שפלה', 'ירושלים והסביבה', 'דרום', 'אילת'], days: ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'מוצ״ש'] } : { ok: true, changed: true, row }; }
    if (u.pathname === '/api/staff') { posts.push(['staff', b]); row.staff = true; out = { ok: true }; }
    if (u.pathname === '/api/auth/me') out = { ok: true, user: { email: 't@example.test', name: 'בודק', role: 'owner', roles: ['admin'], pages: 'all' } };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(out) }); });
  const page = await cx.newPage(); page.on('pageerror', e => errs.push(e.message)); return page; }
/* the public form, phone width: one question on each screen */
let page = await ctx(390, 844); await page.goto(base + '/jobs'); await page.waitForSelector('#areas label', { state: 'attached' }); await page.waitForTimeout(500);
const onStep = () => page.evaluate(() => document.querySelector('.step.on').getAttribute('data-step'));
const seen = () => page.evaluate(() => [...document.querySelectorAll('.step')].filter(s => getComputedStyle(s).visibility === 'visible').length);
const next = async () => { await page.click('.step.on .go'); await page.waitForTimeout(550); };
ok(await onStep() === 'name' && await seen() === 1 && /1 מתוך 4/.test(await page.textContent('#n')), 'form: opens on one question (name), 1 of 4');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1), 'form: one screen at 390x844, no scroll in any direction');
await next(); ok(await onStep() === 'name' && /קוראים/.test(await page.textContent('#eName')) && !posts.length, 'form: an empty name stays on the question and says what is needed');
if (shots) await page.screenshot({ path: path.join(shots, 'jobs-1-name-390-TEST.png') });
await page.fill('#name', 'דנה בדיקה'); await page.press('#name', 'Enter'); await page.waitForTimeout(550);
ok(await onStep() === 'phone' && await seen() === 1 && await page.isVisible('#back'), 'form: Enter moves to the phone question; back appears');
await page.fill('#phone', '03-555'); await next(); ok(await onStep() === 'phone' && /נייד/.test(await page.textContent('#ePhone')), 'form: a bad phone stays on the question');
await page.click('#back'); await page.waitForTimeout(550); ok(await onStep() === 'name' && await page.inputValue('#name') === 'דנה בדיקה', 'form: back returns to the name, which is kept');
await next(); await page.fill('#phone', '050-111-2233'); await next();
ok(await onStep() === 'areas', 'form: a good phone moves to the areas question'); await next(); ok(await onStep() === 'areas' && /אזור/.test(await page.textContent('#eAreas')), 'form: no area chosen stays on the question');
ok(await page.evaluate(() => { const r = [...document.querySelectorAll('#areas label')].map(l => l.getBoundingClientRect()); return r.length === 8 && [...document.querySelectorAll('#areas label small')].every(s => s.textContent.length > 5) && document.querySelectorAll('#areas label small').length === 8 && r.every(x => Math.abs(x.left - r[0].left) < 1 && Math.abs(x.width - r[0].width) < 1) && r.every((x, i) => !i || x.top > r[i - 1].top) && document.documentElement.scrollHeight <= innerHeight + 1; }) && (await page.textContent('#areas label:nth-child(1) span')).startsWith('צפון') && (await page.textContent('#areas label:nth-child(7) span')).startsWith('דרום') && (await page.textContent('#areas label:nth-child(8) span')).startsWith('אילת'), 'form: eight areas in one aligned list, north to south, Eilat last, each with its small description, on one screen');
await page.click('#areas label:nth-child(4)'); await next();
ok(await onStep() === 'areas' && /כן או לא/.test(await page.textContent('#eCar')), 'form: an area without the "car or a way to get there" answer stays on the question');
ok(await page.evaluate(() => [...document.querySelectorAll('#car label')].length === 2 && [...document.querySelectorAll('#car label')].every(l => l.getBoundingClientRect().height >= 44) && document.documentElement.scrollWidth <= innerWidth), 'form: yes / no, 44px high, the page still fits the phone');
await page.click('#car label:nth-child(1)'); ok(await page.textContent('#eCar') === '', 'form: choosing clears the note');
if (shots) await page.screenshot({ path: path.join(shots, 'jobs-3-areas-390-TEST.png') });
ok(await page.evaluate(() => { const s = document.querySelector('.step.on'); return s.getAttribute('data-step') === 'areas' && s.scrollHeight <= s.clientHeight + 1; }), 'form: areas + the car question fit one phone screen (390x844) with no scrolling', await page.evaluate(() => { const s = document.querySelector('.step.on'); return s.scrollHeight + ' / ' + s.clientHeight; }));
ok(await page.evaluate(() => [...document.querySelectorAll('.step.on input:not(#website):not([type=checkbox]),.step.on .go,.step.on .chips label,#back')].every(e => e.getBoundingClientRect().height >= 44)), 'form: every control is at least 44px high');
await next(); ok(await onStep() === 'off' && /4 מתוך 4/.test(await page.textContent('#n')), 'form: the last question is 4 of 4 (the dates she cannot)');
const cal = await page.evaluate(() => { const bs = [...document.querySelectorAll('#cal button')]; return { n: bs.length, weekend: bs.filter(b => [5, 6].includes(new Date(b.dataset.d + 'T12:00:00').getDay())).length, small: bs.filter(b => b.getBoundingClientRect().height < 44).length, heads: document.querySelectorAll('#cal b').length, fits: document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth,
  aligned: bs.every(b => { const col = Math.round((document.querySelector('#cal').getBoundingClientRect().right - b.getBoundingClientRect().right) / (b.getBoundingClientRect().width + 6)); return col === new Date(b.dataset.d + 'T12:00:00').getDay(); }) }; });
const lastDay = await page.evaluate(() => { const bs = [...document.querySelectorAll('#cal button')], l = new Date(bs[bs.length - 1].dataset.d + 'T12:00:00'), t = new Date(Date.now() + 30 * 86400000), eom = new Date(t.getFullYear(), t.getMonth() + 1, 0, 12); let e = eom; while (e.getDay() > 4) e = new Date(e.getTime() - 86400000); return { last: bs[bs.length - 1].dataset.d, sameAsMonthEnd: l.toDateString() === e.toDateString() }; });
ok(cal.n >= 20 && cal.n <= 45 && cal.weekend === 0 && cal.heads === 5 && lastDay.sameAsMonthEnd, 'form: the calendar runs from tomorrow to the last working day of the month, without Friday and Saturday', JSON.stringify(cal) + ' last ' + lastDay.last);
ok(cal.aligned, 'form: every date sits under its own weekday');
const mon = await page.evaluate(() => ({ heads: [...document.querySelectorAll('#cal em')].map(e => e.textContent), span: document.querySelector('#span').textContent, title: document.querySelector('.step.on h1').textContent, order: [...document.querySelectorAll('#cal em, #cal button')].map(e => e.tagName === 'EM' ? 'M' : e.dataset.d.slice(5, 7)).join(',') }));
ok(/חודש הקרוב/.test(mon.title) && mon.heads.length >= 1 && mon.heads.every(x => /^[א-ת]+ \d{4}$/.test(x)) && mon.span === mon.heads.map(x => x.split(' ')[0]).join(' – ') && !/M,(\d\d)(,\d\d)*,M,\1/.test(mon.order), 'form: the title says the coming month, and every month has its name above its own dates', JSON.stringify(mon).slice(0, 200)); ok(cal.small === 0 && cal.fits, 'form: every cube is at least 44px and the screen does not scroll');
await page.click('#cal button:nth-of-type(2)'); await page.click('#cal button:nth-of-type(5)'); await page.click('#cal button:nth-of-type(5)');
ok(await page.evaluate(() => document.querySelectorAll('#cal button[aria-pressed=true]').length === 1 && getComputedStyle(document.querySelector('#cal button[aria-pressed=true]')).backgroundColor !== getComputedStyle(document.querySelector('#cal button[aria-pressed=false]')).backgroundColor), 'form: a tap marks a date red, a second tap clears it');
const marked = await page.evaluate(() => document.querySelector('#cal button[aria-pressed=true]').dataset.d); await page.fill('#note', 'אפשר רק אחרי 18:00?');
if (shots) await page.screenshot({ path: path.join(shots, 'jobs-4-dates-390-TEST.png') });
await page.click('#send'); await page.waitForFunction(() => document.querySelector('.step.on').getAttribute('data-step') === 'done');
const sent = posts.find(p => p[0] === 'apply')[1];
ok(posts.filter(p => p[0] === 'apply').length === 1 && sent.name === 'דנה בדיקה' && sent.phone === '050-111-2233' && sent.areas[0] === 'מרכז' && sent.car === 'yes' && sent.off.length === 1 && sent.off[0] === marked && sent.note === 'אפשר רק אחרי 18:00?' && sent.website === '', 'form: the details are sent once and the thanks screen shows', JSON.stringify(sent).slice(0, 160));
ok(!/שגיאה|נכשל|error/i.test(await page.evaluate(() => document.body.innerText)), 'form: no error wording in the text a person sees');   /* innerText: textContent also returns the page's own script source */
await page.waitForTimeout(700); if (shots) await page.screenshot({ path: path.join(shots, 'jobs-done-390-TEST.png') });
/* a second visit on the same device: the name and phone are already filled */
await page.goto(base + '/jobs'); await page.waitForTimeout(500);
ok(await page.inputValue('#name') === 'דנה בדיקה' && await page.inputValue('#phone') === '050-111-2233' && await onStep() === 'name' && await page.evaluate(() => [...document.querySelectorAll('input[name=areas]:checked')].map(i => i.value).join() === 'מרכז'), 'form: on a return visit the name, phone and area are filled in advance, and she still confirms each');
ok(await page.evaluate(() => document.querySelector('#name').autocomplete === 'name' && document.querySelector('#phone').autocomplete === 'tel-national' && document.querySelector('#name').name === 'name'), 'form: the fields carry the names a browser needs to offer its saved details');
const fresh = await ctx(390, 844); await fresh.goto(base + '/jobs'); await fresh.waitForTimeout(400);
ok(await fresh.inputValue('#name') === '' && await fresh.inputValue('#phone') === '', 'form: a new device starts empty');
/* 29/12 night: the last screen follows the role chosen on the first */
for (const [job, phone] of [['rep', '050-000-0061'], ['both', '050-000-0062']]) {
  const f = await ctx(390, 844); await f.goto(base + '/jobs'); await f.waitForTimeout(400); await f.click(`#job input[value=${job}]`, { force: true }); await f.fill('#name', 'ליה בדיקה'); await f.click('.step.on .go'); await f.fill('#phone', phone); await f.click('.step.on .go'); await f.waitForTimeout(500);
  if (job === 'both') { await f.click('#areas input[value="מרכז"]', { force: true }); await f.click('#car input[value=yes]', { force: true }); } await f.click('.step.on .go'); await f.waitForTimeout(600);
  const seen = await f.evaluate(() => { const v = q => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0; }; return { step: document.querySelector('.step.on').getAttribute('data-step'), n: document.querySelector('#n').textContent, wk: v('#wk'), cal: v('#cal'), t1: v('#repT'), t2: v('#hostT'), small: [...document.querySelectorAll('#wk button')].filter(b => b.getBoundingClientRect().height < 44).length, wide: document.documentElement.scrollWidth > innerWidth + 1 }; });
  ok(seen.step === 'off' && /4 מתוך 4/.test(seen.n) && seen.wk && seen.cal === (job === 'both') && seen.t1 === (job === 'both') && seen.t2 === (job === 'both') && !seen.small && !seen.wide, `form, ${job}: screen 4 of 4 shows the shifts per weekday${job === 'both' ? ' and the event dates, as two named blocks' : ', no event dates'}`, JSON.stringify(seen));
  await f.click('#wk button[data-w="1"][data-s=n]');
  if (job === 'both') { await f.click('#cal button:nth-of-type(3)'); await f.click('#pick3 button[data-p=m]'); await f.click('#cal button:nth-of-type(4)'); await f.click('#pick3 button[data-p=all]'); }
  if (shots) { await f.waitForTimeout(400); await f.screenshot({ path: path.join(shots, `jobs-4-${job}-390-TEST.png`) }); }
  const before = posts.length; await f.click('#send'); await f.waitForFunction(() => document.querySelector('.step.on').getAttribute('data-step') === 'done');
  const b = posts.slice(before).filter(p => p[0] === 'apply' && p[1].name)[0][1], parts = Object.values(b.off_parts || {}).sort().join();
  ok(JSON.stringify(b.rep_days) === '{"1":["n"]}' && (job === 'rep' ? b.off.length === 0 && b.off_parts === undefined : parts === 'all,m' && b.off.length === 1), `form, ${job}: what she marked is sent${job === 'both' ? '; a date without the morning only is not an evening she cannot' : ''}`, JSON.stringify([b.rep_days, b.off, b.off_parts]));
  ok(!/שגיאה|נכשל|error/i.test(await f.evaluate(() => document.body.innerText)), `form, ${job}: no error wording`);
}
/* the workers area: phone first */
row.to_rate = [{ tok8: 'bbbbbbbb', date: '2026-12-20', name: 'חתונת בדיקה ב' }];
page = await ctx(390, 844); await page.goto(base + '/next/recruits.html'); await page.waitForSelector('.r');
const card = () => page.textContent('.r');
ok(/דנה בדיקה/.test(await card()) && /עבדה ב־2 אירועים/.test(await card()) && /1 בדרך/.test(await card()) && /השאירה פרטים · 1/.test(await page.textContent('#tabs')), 'area: the card shows who she is, events worked, events coming, and the status count');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.r .acts > *, .r .pick button, #tabs .tab')].every(e => e.getBoundingClientRect().height >= 44)), 'area: at 390 nothing scrolls sideways and every action is at least 44px high');
ok(await page.evaluate(() => { const a = [...document.querySelectorAll('.r .acts > *')]; return a.length === 4 && a[0].getAttribute('href') === 'tel:+972501112233' && a[1].getAttribute('href') === 'https://wa.me/972501112233' && a[2].hasAttribute('data-touch') && a[3].tagName === 'SELECT'; }), 'area: call, WhatsApp, the call mark and the status are on the card itself, no opening needed');   /* 29/12 the call mark was added */
if (shots) await page.screenshot({ path: path.join(shots, 'recruits-390-TEST.png'), fullPage: true });
ok(/איך היא הייתה ב/.test(await card()) && /חתונת בדיקה ב/.test(await page.textContent('.ask')), 'area: the card asks about the event she worked and was not rated for');
row.to_rate = [];
await page.click('.ask [data-quick="4"]'); await page.waitForTimeout(400);
ok(posts.some(p => p[0] === 'cands' && p[1].action === 'rate' && p[1].stars === 4 && p[1].tok8 === 'bbbbbbbb' && p[1].event === 'חתונת בדיקה ב' && p[1].date === '2026-12-20') && !(await page.isVisible('.ask')) && /4 ★/.test(await card()), 'area: one tap rates that event; the question goes away and the average shows');
row.staff = false;
/* 29/12: one tap after a call marks it and moves a new applicant to "called"; the recruited ones live in their own list */
await page.click('.r [data-touch]'); await page.waitForTimeout(400);
ok(posts.some(p => p[0] === 'cands' && p[1].action === 'touch') && /חויג, לא ענתה · 1/.test(await page.textContent('#tabs')) && /השאירה פרטים · 0/.test(await page.textContent('#tabs')), 'area: "חייגתי" records the call and she moves to חויג', await page.textContent('#tabs'));
await page.click('[data-tab=called]'); await page.waitForSelector('.r');
ok(/חויג/.test(await page.textContent('.r .sub')), 'area: the card says she was called', await page.textContent('.r .sub'));
await page.selectOption('.r [data-f=status]', 'active'); await page.waitForTimeout(400);
ok(posts.some(p => p[0] === 'cands' && p[1].action === 'set' && p[1].status === 'active') && /הצוות שלנו · 1/.test(await page.textContent('#seg')) && /מועמדות · 0/.test(await page.textContent('#seg')) && !/גויסה/.test(await page.textContent('#tabs')), 'area: a recruited hostess leaves the applicants and is counted under הצוות שלנו (29/12: the list holds agents too)', await page.textContent('#seg'));
await page.click('[data-seg=team]'); await page.waitForSelector('.r'); await page.click('.r [data-more]'); await page.waitForSelector('.r .more');
ok(/לא יכולה ב/.test(await card()) && /מלצרות/.test(await card()) && await page.isVisible('.r [data-f=team_note]') && (await page.locator('.r [data-f=areas]').count()) === 8, 'area: "all the details" opens her dates, experience, areas and the team note');
if (shots) await page.screenshot({ path: path.join(shots, 'recruits-open-390-TEST.png'), fullPage: true });
await page.click('.r [data-manual="5"]'); await page.waitForTimeout(300);
ok(!posts.some(p => p[0] === 'cands' && p[1].action === 'rate' && p[1].stars === 5), 'area: a typed rating without an event name is not sent');
await page.fill('.r [data-r=event]', 'אירוע בדיקה ג'); await page.click('.r [data-manual="5"]'); await page.waitForTimeout(400);
ok(posts.some(p => p[0] === 'cands' && p[1].action === 'rate' && p[1].stars === 5 && p[1].event === 'אירוע בדיקה ג'), 'area: a rating for an event typed by hand is saved');
ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'area: no sideways scroll with the details open');
const wide = await ctx(1280, 900); await wide.goto(base + '/next/recruits.html'); await wide.waitForSelector('#seg .tab'); await wide.click('[data-seg=team]'); await wide.waitForSelector('.r');   /* 29/12 she was recruited above, so she is in the team list */
ok(await wide.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'area: fits a wide screen too'); if (shots) await wide.screenshot({ path: path.join(shots, 'recruits-1280-TEST.png') });
ok(!errs.length, 'no script errors', errs.join(' | '));
await browser.close(); server.close(); console.log(`\n${n - fail} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
