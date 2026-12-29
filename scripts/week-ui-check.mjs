// node scripts/week-ui-check.mjs [shots dir] — 29/12 the weekly availability page (week.html), mocked API, fake numbers.
// 29/12 evening: rewritten for the two-step page (phone → her name and role(s) → her part); the earlier assertions are kept,
// except the one that told an unknown number "not on the list" (the rule is now: the same thanks screen for everybody).
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/week') u = '/week.html'; const p = path.join(root, u); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise(res => server.listen(0, '127.0.0.1', res)); const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0; const ok = (c, name, x = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (x ? '  [' + String(x).slice(0, 220) + ']' : '')); };
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const posts = []; let who = { name: 'דנה', roles: ['hostess'] };
const SLOTS = [{ id: 'm', he: 'בוקר', from: '09:00', to: '13:00' }, { id: 'n', he: 'צהריים', from: '13:00', to: '17:00' }, { id: 'e', he: 'ערב', from: '17:00', to: '21:00' }];
const dow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const answerOf = b => { if (!b.lookup) return { ok: true }; if (!who) return { ok: true }; const out = { ok: true, me: who }; if (who.roles.includes('rep')) out.rep = { slots: SLOTS, days: b.days.map(date => ({ date, open: dow(date) === 6 ? [] : dow(date) === 5 ? ['m'] : ['m', 'n', 'e'] })) }; return out; };
const mk = async (vp = { width: 390, height: 844 }) => { const ctx = await browser.newContext({ viewport: vp, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); const page = await ctx.newPage(); page.on('pageerror', e => errs.push(String(e)));
  await ctx.route('**/api/hostess-week', async route => { const rq = route.request(); const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' }; if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: H, body: '{}' }); const b = JSON.parse(rq.postData()); posts.push(b); route.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify(answerOf(b)) }); });
  return { ctx, page }; };
const errs = []; const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '-TEST.png'), fullPage: true }); };
const tall = page => page.evaluate(() => [...document.querySelectorAll('.d,.s,.go,#phone,.lnk')].filter(e => e.offsetParent).every(e => e.getBoundingClientRect().height >= 44));
const narrow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/* a hostess */
let { ctx, page } = await mk();
await page.clock.install({ time: new Date('2026-12-30T10:00:00+02:00') });   /* a Wednesday: the page shows the coming week */
await page.goto(base + '/week'); await page.waitForSelector('#who:not([hidden])');
ok(/3\.1 עד 9\.1/.test(await page.textContent('#span')), 'the dates of the week are said', await page.textContent('#span'));
ok(await page.isHidden('#f'), 'first only the phone is asked');
await page.click('#next'); ok(/נייד ישראלי/.test(await page.textContent('#ePhone')) && !posts.length, 'no phone: a plain line, nothing is sent');
await shot(page, 'week-phone-390');
await page.fill('#phone', '050-0000001'); await page.click('#next'); await page.waitForSelector('#f:not([hidden])');
ok(posts.length === 1 && posts[0].lookup === true && posts[0].days.length === 7, 'the phone is looked up once, with the days of the week', JSON.stringify(posts[0]));
ok(/היי דנה/.test(await page.textContent('#hi')) && /דיילת/.test(await page.textContent('#roles')) && !/מוקדנית/.test(await page.textContent('#roles')), 'she sees her first name and her role', await page.textContent('#hi'));
const days = await page.$$eval('.d', a => a.map(b => b.getAttribute('data-d')));
ok(days.length === 7 && days[0] === '2027-01-03' && days[6] === '2027-01-09', 'on a Wednesday the page shows the coming week, Sunday to Saturday night', days.join(','));
ok(await page.isHidden('#repPart') && await page.isVisible('#hostPart'), 'a hostess sees days only, no call-centre shifts');
ok(await tall(page), 'every control is at least 44px high'); ok(await narrow(page), 'no sideways scroll at 390');
await page.click('.d[data-d="2027-01-04"]'); await page.click('.d[data-d="2027-01-07"]'); await shot(page, 'week-390');
await page.click('#send'); await page.waitForSelector('#done:not([hidden])');
let b = posts[1]; ok(b.phone === '050-0000001' && b.week === '2027-01-03' && b.days.length === 7 && b.can.join() === '2027-01-04,2027-01-07' && b.rep === undefined, 'the answer carries the week, all its days and the two she marked', JSON.stringify(b));
ok(/הזמינות נרשמה/.test(await page.textContent('#done')), 'thanks screen'); await shot(page, 'week-done-390');
const p2 = await ctx.newPage(); await p2.clock.install({ time: new Date('2026-12-28T10:00:00+02:00') }); await p2.goto(base + '/week'); await p2.waitForSelector('#f:not([hidden]) .d');
const d2 = await p2.$$eval('.d', a => a.map(x => x.getAttribute('data-d'))); ok(d2[0] === '2026-12-28' && d2[d2.length - 1] === '2027-01-02' && d2.length === 6, 'on a Monday the current week is shown from today', d2.join(','));
ok(await p2.inputValue('#phone') === '050-0000001' && /היי דנה/.test(await p2.textContent('#hi')), 'the phone is remembered on the device: she lands on her week');
await p2.click('#notMe'); ok(await p2.isVisible('#who') && await p2.inputValue('#phone') === '', '"not my number" goes back to the phone'); await ctx.close();

/* a phone agent: three shifts per day */
who = { name: 'מאיה', roles: ['rep'] }; posts.length = 0; ({ ctx, page } = await mk());
await page.clock.install({ time: new Date('2026-12-30T10:00:00+02:00') }); await page.goto(base + '/week'); await page.fill('#phone', '050-0000002'); await page.click('#next'); await page.waitForSelector('#f:not([hidden]) .s');
ok(await page.isHidden('#hostPart') && /מוקדנית/.test(await page.textContent('#roles')), 'an agent sees shifts only');
const rows = await page.$$eval('.rd', a => a.map(r => r.querySelectorAll('.s').length)); ok(rows.join() === '3,3,3,3,3,1', 'Sunday to Thursday three shifts, Friday the morning only, no Saturday', rows.join());
ok(/בוקר/.test(await page.textContent('.rd .s')) && /09:00–13:00/.test(await page.textContent('.rd .s')), 'a shift says its name and hours', await page.textContent('.rd .s'));
ok(await tall(page) && await narrow(page), 'agent: 44px controls, no sideways scroll');
await page.click('.s[data-d="2027-01-03"][data-s="m"]'); await page.click('.s[data-d="2027-01-03"][data-s="e"]'); await page.click('.s[data-d="2027-01-05"][data-s="n"]'); await shot(page, 'week-agent-390');
await page.click('#send'); await page.waitForSelector('#done:not([hidden])'); b = posts[1];
ok(b.days === undefined && b.rep['2027-01-03'].join() === 'm,e' && b.rep['2027-01-05'].join() === 'n' && b.rep['2027-01-04'].length === 0 && Object.keys(b.rep).length === 6, 'the answer carries the shifts she tapped, and an empty list for the other days', JSON.stringify(b.rep)); await ctx.close();

/* both roles, desktop */
who = { name: 'נועה', roles: ['hostess', 'rep'] }; posts.length = 0; ({ ctx, page } = await mk({ width: 1440, height: 900 }));
await page.clock.install({ time: new Date('2026-12-30T10:00:00+02:00') }); await page.goto(base + '/week'); await page.fill('#phone', '050-0000003'); await page.click('#next'); await page.waitForSelector('#f:not([hidden]) .s');
ok(await page.isVisible('#hostPart') && await page.isVisible('#repPart') && /דיילת/.test(await page.textContent('#roles')) && /מוקדנית/.test(await page.textContent('#roles')), 'one who is both sees both parts');
await page.click('.d[data-d="2027-01-07"]'); await page.click('.s[data-d="2027-01-04"][data-s="e"]'); await shot(page, 'week-both-1440');
await page.click('#send'); await page.waitForSelector('#done:not([hidden])'); b = posts[1]; ok(b.can.join() === '2027-01-07' && b.rep['2027-01-04'].join() === 'e', 'both parts go in one answer'); await ctx.close();

/* a number that is on no list */
who = null; posts.length = 0; ({ ctx, page } = await mk());
await page.clock.install({ time: new Date('2026-12-30T10:00:00+02:00') }); await page.goto(base + '/week'); await page.fill('#phone', '050-0000009'); await page.click('#next'); await page.waitForSelector('#done:not([hidden])');
const txt = await page.textContent('main'); ok(posts.length === 1 && /הזמינות נרשמה/.test(await page.textContent('#done')) && !/לא מופיע|לא מזוהה|שגיאה/.test(await page.evaluate(() => document.querySelector('main').innerText)), 'a number that is on no list: the same thanks screen, no hint, nothing more is sent'); await shot(page, 'week-unknown-390'); await ctx.close();
ok(!errs.length, 'no script errors', errs.join(' | '));
await browser.close(); server.close(); console.log(`${n - fail} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
