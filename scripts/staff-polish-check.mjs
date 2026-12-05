// node scripts/staff-polish-check.mjs — the 05/12/2026 polish of the staff page (crew.html) and the hostess screen
// (next/calendar.html), in a real browser on a 390×844 phone. Made-up people over the real routes
// (scripts/staff-polish-fixture.mjs); nothing leaves the machine. It adds to scripts/crew-ui-check.mjs and
// scripts/calendar-mobile-check.mjs, it does not replace them.
// Pass conditions (written before the build):
//   A  staff page, every role × tab: no sideways scroll at 390px · every button / link-button / field ≥ 44px tall ·
//      no corner rounder than 8px (circles aside) · every ₪ amount reads ₪1,234 · no loading placeholder left · no errors
//   B  owner "השבוע": tiles for on shift now (1), assigned today (3), events with no hostess (2), month hours with ₪;
//      the manager's week carries no ₪ (pay switch off) · the tiles sit above the day list
//   C  rep "השבוע": one clock button ≥ 54px, her next shift, her month's hours and ₪ · hostess: hours and ₪, and no
//      past event name on it
//   D  planning: today's card is the first day card of this week; the days that passed open with one tap
//   E  with nobody on the team yet, each lead screen says what to do next (an .empty line), no errors
//   F  hostess screen, manager without the pay switch: the screen opens (no key gate), no ₪ and no rate field on it
//   G  hostess screen, owner: the summary tiles (2 waiting, ₪1,780 to pay) and the waiting list sit above the month grid
//   H  hostess screen at 390px: same measures as A, with a pay card open
//   I  "mark the month paid", un-marking a paid shift and removing a hostess each need a second tap; the first changes nothing
//   J  the pay route not answering: the screen stays, one calm line and a retry button
//   K  the staff route (who am I) answering 401, 403 or 500 to the hostess screen: the screen opens with no key gate and pay shows
//      exactly what the pay route itself allows (owner: the ₪1,780 tile and rate fields; manager with the switch off: no ₪)
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { world, serve, NOW, SID, DANA, HILA, SHIR, TAMAR } from './staff-polish-fixture.mjs';
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const state = { store: await world() }, srv = await serve(state), base = srv.base;
let browser; try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'chrome' }); }
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra && !c ? '  [' + String(extra).slice(0, 500) + ']' : '')); };
async function open(url, wait) {
  const cx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'he-IL', hasTouch: true, isMobile: true });
  await cx.route('**/*', route => (new URL(route.request().url()).origin === base ? route.continue() : route.abort()));
  const page = await cx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await page.clock.setFixedTime(new Date(NOW)); await page.goto(base + url); if (wait) await page.waitForSelector(wait); await page.waitForTimeout(700);
  return { cx, page, errs };
}
/* what a thumb and an eye would trip on, measured inside `root` */
const measure = (page, root) => page.evaluate(sel => {
  const out = { small: [], round: [], money: [], wide: document.documentElement.scrollWidth, sk: document.querySelectorAll('.sk').length };
  const r = document.querySelector(sel); if (!r) return out;
  const vis = e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && !e.closest('[hidden]') && !(e.closest('details:not([open])') && !e.closest('summary')); };
  const label = e => (e.tagName + '.' + String(e.className).split(' ').join('.') + ' "' + (e.textContent || e.value || '').trim().slice(0, 18) + '"');
  for (const e of r.querySelectorAll('button, a.ic-btn, label.ic-btn, a.tile, a.chip, a.flagrow, a.link, input:not([type=file]):not([type=radio]):not([type=checkbox]), select, summary, .ic-seg label, label.ic-switch')) {
    if (!vis(e)) continue; const b = e.getBoundingClientRect(); if (b.height < 43.5) out.small.push(label(e) + ' ' + Math.round(b.height));
  }
  for (const e of r.querySelectorAll('*')) { if (!vis(e)) continue; const s = getComputedStyle(e), b = e.getBoundingClientRect();
    for (const k of ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']) { const v = parseFloat(s[k]) || 0, pct = /%/.test(s[k]);
      const circle = (Math.abs(b.width - b.height) < 1.5 && b.width <= 48) || !!e.closest('.ic-switch');   /* round dots and day numbers; the shared on/off switch (assets/controls.css) is a pill by design */ if ((v > 8 || pct) && !circle) { out.round.push(label(e) + ' ' + s[k]); break; } } }
  const text = r.innerText; for (const m of text.match(/₪ ?[\d.,]+|[\d.,]+ ?₪(?!\d)/g) || []) if (!/^₪\d{1,3}(,\d{3})*(\.\d{1,2})?$/.test(m.replace(/[.,]$/, ''))) out.money.push(m);
  return out;
}, root);
const clean = m => !m.small.length && !m.round.length && !m.money.length && m.wide <= 390 && !m.sk;
const why = m => JSON.stringify({ small: m.small.slice(0, 6), round: m.round.slice(0, 4), money: m.money.slice(0, 4), wide: m.wide, sk: m.sk });

console.log('A · the staff page on a phone, every role and tab');
const CREW = [['hostess', '?s=' + SID, ['week', 'avail', 'hours']], ['rep', '?as=rep', ['week', 'avail', 'hours']], ['manager', '?as=manager', ['week', 'calendar', 'team', 'hours']], ['owner', '?as=owner', ['week', 'calendar', 'team', 'hours', 'settings', 'avail:r' + DANA]]];
for (const [role, q, tabs] of CREW) for (const tab of tabs) {
  const t = await open(`/crew.html${q}#${tab}`, '#view h1');
  if (tab === 'hours' && role !== 'rep' && role !== 'hostess') { await t.page.click('details[data-person] summary'); await t.page.click('[data-act=fix-open]'); }
  if (tab === 'calendar') { await t.page.click('[data-act=shift-open]'); }
  const m = await measure(t.page, '#app'); ok(clean(m) && !t.errs.length, `${role} · ${tab}`, why(m) + t.errs.join('|')); await t.cx.close();
}

console.log('B · owner and manager: what needs her, first');
{ const t = await open('/crew.html?as=owner#week', '#sum'); await t.page.waitForFunction(() => !/…/.test(document.getElementById('sum').textContent));
  const tiles = await t.page.$$eval('#sum .tile', els => els.map(e => [e.querySelector('.k').textContent, e.querySelector('.v').textContent, e.querySelector('.s') ? e.querySelector('.s').textContent : '', e.getAttribute('href') || '']));
  const by = Object.fromEntries(tiles.map(x => [x[0], x]));
  ok(tiles.length === 4 && by['במשמרת עכשיו'][1] === '1' && /דנה לדוגמה/.test(by['במשמרת עכשיו'][2]), 'owner: on shift now = 1, and who', J(tiles));
  ok(by['משובצות היום'] && by['משובצות היום'][1] === '3' && by['משובצות היום'][3] === '#calendar', 'owner: assigned today = 3, opens the planning screen', J(tiles));
  ok(by['אירועים בלי דיילת'] && by['אירועים בלי דיילת'][1] === '2' && /חתונת פרץ/.test(by['אירועים בלי דיילת'][2]) && by['אירועים בלי דיילת'][3] === '/next/calendar.html', 'owner: 2 events with no hostess, the nearest named, opens the hostess screen', J(tiles));
  ok(by['שעות החודש'] && /₪\d/.test(by['שעות החודש'][2]) && by['שעות החודש'][3] === '#hours', 'owner: the month in hours and ₪, opens the hours screen', J(tiles));
  const pos = await t.page.evaluate(() => [document.getElementById('sum').getBoundingClientRect().bottom, document.querySelector('.day').getBoundingClientRect().top, document.querySelectorAll('.day').length, document.querySelectorAll('.chip.miss').length, !!document.querySelector('.flagrow[href="#team"]')]);
  ok(pos[0] <= pos[1] && pos[2] < 14 && pos[3] === 2 && pos[4], 'owner: tiles above the days; only days with something on them; the two open events flagged; missing rates one tap away', J(pos)); await t.cx.close();
  const m = await open('/crew.html?as=manager#week', '#sum'); await m.page.waitForFunction(() => !/…/.test(document.getElementById('sum').textContent));
  const txt = await m.page.textContent('#view'); ok(!/₪/.test(txt) && /שעות החודש/.test(txt) && !(await m.page.$('.flagrow')), 'manager (pay switch off): the same summary with no ₪ on it'); await m.cx.close(); }

console.log('C · rep and hostess: my day, my month');
{ state.store = await world(); await state.store.delete('callshift:' + DANA);
  const t = await open('/crew.html?as=rep#week', '[data-act=clock]'); await t.page.waitForFunction(() => !/…/.test(document.getElementById('view').textContent));
  const h = await t.page.$eval('[data-act=clock]', e => e.getBoundingClientRect().height), txt = await t.page.textContent('#view');
  ok(h >= 54 && (await t.page.locator('[data-act=clock]').count()) === 1 && /המשמרת הבאה: היום/.test(txt), 'rep: one big clock button and her next shift', h + ' ' + txt.slice(0, 120));
  ok(/שעות החודש\s*9 שעות 30 דקות/.test(txt) && /הרווחת החודש\s*₪475/.test(txt) && (await t.page.locator('.day').count()) === 3, 'rep: her month in hours and ₪; only the days she works are listed', txt.slice(0, 300));
  await t.page.click('[data-act=clock]'); await t.page.waitForSelector('[data-act=clock][data-on="0"]'); await t.page.click('[data-act=clock]'); await t.page.waitForSelector('[data-act=clock][data-on="1"]'); await t.page.waitForFunction(() => !/…/.test(document.getElementById('view').textContent));
  ok(/שעות החודש/.test(await t.page.textContent('#view')) && !t.errs.length, 'rep: the summary is still there after clocking in and out', t.errs.join('|')); await t.cx.close();
  state.store = await world();
  const s = await open('/crew.html?s=' + SID + '#week', '.cw-main'); await s.page.waitForFunction(() => !/…/.test(document.getElementById('view').textContent)); const st = await s.page.textContent('#view');
  ok(/שעות החודש/.test(st) && /הרווחת החודש\s*₪1,450/.test(st) && !/חתונת כהן/.test(st), 'hostess: her month in hours and ₪ (with a thousands comma); no past event named', st.slice(0, 300)); await s.cx.close(); }

console.log('D · planning starts at today');
{ const t = await open('/crew.html?as=owner#calendar', '[data-day]');
  const first = await t.page.$eval('[data-day]', e => e.dataset.day), cnt = await t.page.locator('[data-day]').count();
  ok(first === '2027-01-13' && cnt === 4 && (await t.page.locator('[data-act=cal-past]').count()) === 1, "today's card is first; three passed days are folded", first + ' ' + cnt);
  await t.page.click('[data-act=cal-past]'); ok((await t.page.locator('[data-day]').count()) === 7 && !t.errs.length, 'one tap shows the whole week'); await t.cx.close(); }

console.log('E · nobody on the team yet');
{ state.store = await world({ empty: true }); state.noEvents = true;
  for (const tab of ['week', 'calendar', 'team', 'hours']) { const t = await open('/crew.html?as=owner#' + tab, '#view h1'); const e = await t.page.locator('#view .empty').allTextContents();
    ok(e.length >= 1 && e.join(' ').length > 25 && !t.errs.length, 'owner · ' + tab + ': an empty line that says what to do', J(e) + t.errs.join('|')); await t.cx.close(); }
  const t = await open('/next/calendar.html?as=owner', '#hNeed .empty'); const e = await t.page.locator('#main .empty:visible').allTextContents();
  ok(e.length >= 3 && e.every(x => x.length > 15) && !(await t.page.locator('#gate').isVisible()) && !t.errs.length, 'hostess screen: every empty list says what to do', J(e) + t.errs.join('|')); await t.cx.close();
  state.store = await world(); state.noEvents = false; }

console.log('F · the hostess screen for the manager (pay switch off)');
{ const t = await open('/next/calendar.html?as=manager', '#grid .cell[data-d]');
  const main = await t.page.locator('#main').isVisible(), gate = await t.page.locator('#gate').isVisible(), txt = await t.page.innerText('#main');
  ok(main && !gate, 'the screen opens: no key gate', 'main ' + main + ' gate ' + gate);
  ok(!/₪/.test(txt) && (await t.page.locator('#main [data-rate], #main [data-f=rate]').count()) === 0 && /סכומי השכר גלויים לבעלים בלבד/.test(txt), 'no ₪ and no rate field; one line says pay is the owner\'s', txt.match(/.{20}₪.{10}/));
  ok((await t.page.locator('#hNeed [data-open]').count()) === 2 && !t.errs.length, 'she still sees and can assign the two waiting events', t.errs.join('|')); await t.cx.close(); }

console.log('G · the hostess screen for the owner: needs-attention first');
{ const t = await open('/next/calendar.html?as=owner', '#hSum .tile'); await t.page.waitForSelector('details.pay');
  const tiles = await t.page.$$eval('#hSum .tile', els => els.map(e => [e.querySelector('.k').textContent, e.querySelector('.v').textContent]));
  ok(tiles.length === 3 && tiles[0][1] === '2' && tiles[1][1] === '1' && tiles[2][1] === '₪1,780', 'tiles: 2 waiting · 1 event today · ₪1,780 to pay', J(tiles));
  const y = await t.page.evaluate(() => ['hSum', 'hNeed', 'grid', 'hPay'].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top + scrollY)));
  ok(y[0] < y[1] && y[1] < y[2] && y[2] < y[3] && y[2] < 844, 'order: tiles, waiting list, month, pay; the month still starts on the first screen', J(y));
  const order = await t.page.$$eval('details.pay', ds => ds.map(d => [d.dataset.ph, d.open, d.querySelector('.tot').textContent]));
  ok(order.length === 2 && order.every(o => !o[1]) && /לתשלום ₪1,450/.test(order[0][2]) && /₪2,900/.test(order[0][2]), 'pay: one line per hostess (total and what is due), folded on a phone', J(order));
  console.log('H · the hostess screen on a phone, measured');
  await t.page.click('details.pay summary'); const m = await measure(t.page, '#main'); ok(clean(m) && !t.errs.length, 'owner, a pay card open', why(m) + t.errs.join('|'));
  await t.page.locator('#hNeed [data-open]').first().click(); await t.page.waitForSelector('#dlg[open]'); const d = await measure(t.page, '#dlg'); ok(clean(d), 'the day dialog', why(d)); await t.page.click('#dX');

  console.log('I · a second tap for what cannot be taken back lightly');
  const paidOf = id => !!JSON.parse(state.store.m.get('hostshift:' + id)).paid;
  const all = t.page.locator(`details.pay[data-ph="${SHIR}"] [data-payall]`); await t.page.click(`details.pay[data-ph="${SHIR}"] summary`); await all.click();
  ok(/לסמן ₪330 כשולם\?/.test(await all.textContent()) && !paidOf('99999999:' + SHIR), 'mark the month paid: the first tap only asks, with the amount', await all.textContent());
  await all.click(); await t.page.waitForFunction(() => document.getElementById('toast').classList.contains('show')); ok(paidOf('99999999:' + SHIR) && /נשמר/.test(await t.page.textContent('#toast')), 'the second tap marks it, and says so');
  const un = t.page.locator(`.ps[data-id="aaaaaaaa:${HILA}"] [data-paid]`); await un.click(); ok(/לבטל את הסימון\?/.test(await un.textContent()) && paidOf('aaaaaaaa:' + HILA), 'un-marking a paid shift: the first tap only asks');
  await un.click(); await t.page.waitForFunction(id => /סימון שולם/.test(document.querySelector(`.ps[data-id="${id}"] [data-paid]`).textContent), 'aaaaaaaa:' + HILA); ok(!paidOf('aaaaaaaa:' + HILA), 'the second tap un-marks');
  const one = t.page.locator(`.ps[data-id="bbbbbbbb:${HILA}"] [data-paid]`); await one.click(); await t.page.waitForFunction(id => /שולם ✓/.test(document.querySelector(`.ps[data-id="${id}"] [data-paid]`).textContent), 'bbbbbbbb:' + HILA); ok(paidOf('bbbbbbbb:' + HILA), 'marking one shift paid stays one tap');
  const rm = t.page.locator(`#hStaff [data-rm="${TAMAR}"]`); await rm.click(); ok(/להסיר מהרשימה\?/.test(await rm.textContent()) && state.store.m.has('staff:' + TAMAR), 'removing a hostess: the first tap only asks');
  await rm.click(); await t.page.waitForFunction(p => !document.querySelector(`#hStaff [data-rm="${p}"]`), TAMAR); ok(!state.store.m.has('staff:' + TAMAR), 'the second tap removes her');
  const rate = t.page.locator(`#hStaff input[data-rate="${SHIR}"]`); await rate.fill('65'); await rate.dispatchEvent('change'); await t.page.waitForFunction(() => /נשמר/.test(document.getElementById('toast').textContent) && document.getElementById('toast').classList.contains('show'));
  ok(JSON.parse(state.store.m.get('hostpay:' + SHIR)).rate === 65 && !t.errs.length, 'a rate saved from her card answers "נשמר"', t.errs.join('|')); await t.cx.close(); state.store = await world(); }

console.log('J · the pay route not answering');
{ state.payDown = true; const t = await open('/next/calendar.html?as=owner', '#grid .cell[data-d]'); await t.page.waitForSelector('[data-payretry]');
  ok((await t.page.locator('#main').isVisible()) && !(await t.page.locator('#gate').isVisible()) && /השכר לא נטען כרגע/.test(await t.page.innerText('#hPay')) && (await t.page.locator('#hSum .tile').count()) === 2, 'the screen stays; one calm line, a retry button, no ₪ tile');
  state.payDown = false; await t.page.click('[data-payretry]'); await t.page.waitForSelector('details.pay'); ok((await t.page.locator('#hSum .tile').count()) === 3, 'retry brings the pay back'); await t.cx.close(); }

console.log('K · the staff route not answering the hostess screen');
for (const code of [401, 403, 500]) { state.crewDown = code; state.crewDownHits = 0; const t = await open('/next/calendar.html?as=owner', '#grid .cell[data-d]'); await t.page.waitForSelector('details.pay');
  ok(state.crewDownHits > 0 && (await t.page.locator('#main').isVisible()) && !(await t.page.locator('#gate').isVisible()) && /₪1,780/.test(await t.page.innerText('#hSum')) && (await t.page.locator('#hStaff input[data-rate]').count()) === 3, `owner, staff route ${code}: the screen opens and pay is what the pay route answers`); await t.cx.close(); }
{ state.crewDown = 500; state.crewDownHits = 0; const t = await open('/next/calendar.html?as=manager', '#grid .cell[data-d]');
  ok(state.crewDownHits > 0 && (await t.page.locator('#main').isVisible()) && !(await t.page.locator('#gate').isVisible()) && !/₪/.test(await t.page.innerText('#main')) && (await t.page.locator('#hStaff input[data-rate]').count()) === 0, 'manager (pay switch off), staff route 500: the screen opens, still no ₪ and no rate field'); await t.cx.close(); state.crewDown = 0; }

function J(v) { return JSON.stringify(v); }
await browser.close(); srv.close();
console.log(`\n${n - fail}/${n} passed`); process.exit(fail ? 1 : 0);
