#!/usr/bin/env node
/* 05/12 the overview screen (next/admin.html) in a real browser: the events table by profitability and the growth chart
   by hour / day / week / month. Served from this checkout, every /api/* call answered here with made-up events (no real
   client), every other host answered empty. At 390 and 1440, light and dark:
     · the fold opens, every row has its % and a band tint, the strip and the two "why" cards are drawn
     · a tap on a column name really reorders the rows (number, date, Hebrew text), again reverses, a third time restores
     · "מסך מלא" covers the viewport, the header row stays put while the table scrolls, Esc and the button both close it
     · each chart granularity draws its buckets (24 / 30 / 12 / 12), the hour view says what it leaves out, the choice
       survives a reload
     · no console / page error, no sideways page scroll, the new controls are at least 44px tall on the phone
   Run from the repo root:  PW_PATH=…/playwright/index.mjs node scripts/overview-profit-check.mjs [shots-dir] */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = path.resolve(new URL('..', import.meta.url).pathname) + '/';
const OUT = process.argv[2] || path.join(os.tmpdir(), 'overview-profit-shots'); fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PW_PATH || process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }

/* ── made-up data ── */
const il = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(t));
const day = (d) => il(Date.now() + d * 864e5);
const tok = (i) => String(i).repeat(8) + '-0000-4000-8000-000000000000';
const EV = [   /* name, date offset, plan, tier, ₪, cost ₪, guests */
  ['חתונת אלון ונועה', -40, 'premium', '300', 449, 31.4, 280], ['בר מצווה יואב', -25, 'basic', '100', 99, 4.1, 96], ['חתונת דנה ועומר', -12, 'premium', '300', 449, 236.5, 412],
  ['ברית לוי', -6, 'basic', '50', 50, 61, 48], ['חתונת שירה ותום', 9, 'pro', '500', 589, 12, 470], ['בת מצווה מאיה', 20, 'pro', '200', 279, 60, 190],
  ['אירוע שבוטל', -3, 'basic', '100', 99, 3, 80], ['חתונת זיו וגל', -18, 'premium', '700', 919, 700, 655], ['אירוע ישן בלי עלות', -200, 'basic', '200', 199, 0, 150],
].map(([name, d, plan, tier, sum, cost, guests], i) => ({ token: tok(i + 1), client: name, name, occasion: '', date: day(d), paid: true, sum, paid_at: day(d - 30), paid_ts: new Date(Date.now() + (d - 30) * 864e5).toISOString(), phone: '',
  plan, tier, invoice: i % 3 ? 'כן' : '', file_uploaded: i % 2 === 0, guests, confirmed: Math.round(guests * 0.6), declined: 5, undecided: 3, pending: Math.round(guests * 0.2), scheduled: 0, seats: Math.round(guests * 0.9), need_call: i * 2, cancelled: name === 'אירוע שבוטל', _cost: cost }));
const income = {}; const series = [];
for (let d = -60; d <= 0; d++) { const k = day(d), n = (Math.abs(d) * 7) % 5 === 0 ? 2 : (Math.abs(d) % 3 === 0 ? 1 : 0); if (!n) continue;
  const deals = Array.from({ length: n }, (_, j) => ({ name: 'לקוח לדוגמה', sum: 199 + 100 * j, fee: 4, method: 'card', tok8: '', at: d < -45 ? undefined : Date.parse(k + 'T00:00:00Z') + ((Math.abs(d) * 5 + j * 7) % 24) * 3600e3 + 600e3 }));
  income[k] = { revenue: deals.reduce((t, x) => t + x.sum, 0), vat: 30, fees: 4 * n, payments: n, deals }; series.push({ date: k, revenue_ils: income[k].revenue, payments: n, wa_msgs: 40, wa_cost_usd_cents: 20, shir_cost_usd_cents: 50 }); }
const tdays = Array.from({ length: 90 }, (_, i) => { const d = i - 89, r = { date: day(d), views: 40 + (i % 9), visitors: 20 + (i % 7), fresh: 12, returning: 8, popup: 6, lead: 1 + (i % 4), pay: 1, purchase: i % 5 === 0 ? 1 : 0, pages: { '/': 30 }, src: { direct: 10, meta: 10 } };
  if (d >= -2) { r.lead_h = new Array(24).fill(0); r.lead_h[9] = 1; r.lead_h[21] = r.lead - 1; } return r; });
function api(pth) {
  if (pth === '/api/auth/config') return { configured: false, enforce: false };
  if (pth === '/api/status') return { ok: true, money: { revenue_ils: 2933 }, funnel: { leads_new: 37, conversion: 14, paid_events: 7 }, guests: { total: 2231, awaiting_call: 12 }, generated_at: new Date().toISOString(), events: EV.map(({ _cost, ...e }) => e) };
  if (pth === '/api/cost-log') return { ok: true, days: series.map((s) => ({ date: s.date, wa_out: 40, wa_tmpl: 30, wa_fail: 0, wa_cost_usd_cents: 20, shir_cost_usd_cents: 50 })), events: EV.map((e) => ({ token8: e.token.slice(0, 8), client: e.name, name: e.name, date: e.date, plan: e.plan, sum_ils: e.sum, cost_usd_cents: 0, cost_ils: e._cost, invoice: e.invoice, cancelled: e.cancelled })), income, fixed: {}, vat_rate: 0.18, fee_cfg: null, extras: [], generated_at: new Date().toISOString() };
  if (pth === '/api/ops-stats') return { ok: true, series, utm: [['meta', 20, 3]], leads_total: 37, wa_cap: null, adspend: {}, fixedcost: {}, cac: {}, cac_targets: { green: 150, amber: 240, contribution: 225 }, generated_at: new Date().toISOString() };
  if (pth === '/api/traffic') return { ok: true, live_now: 2, today: tdays[89], days: tdays, window: { views: 1, visitors: 1, fresh: 1, returning: 0, popup: 1, lead: 1, pay: 1, purchase: 1 }, all_time: { views: 9000, visitors: 4000, since: tdays[0].date }, funnel: { visitors: 1800, popup: 500, lead: 200, pay: 80, purchase: 18, visit_to_pay: 4.4, pay_to_purchase: 22.5, visit_to_purchase: 1 }, top_pages: [['/', 900]], sources: [['meta', 700]] };
  if (pth === '/api/campaign-stats') return { ok: true, rows: tdays.slice(-40).map((d, i) => ({ date: d.date, campaign_id: '1', spend: 30 + (i % 6) * 5 })), totals: [], campaigns: [] };
  return { ok: true, items: [], rows: [], events: [], list: [], days: [] };
}

let pass = 0, fail = 0;
const ok = (c, n, info = '') => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (info ? '  [' + info + ']' : '')); };
const num = (s) => Number(String(s).replace(/[^\d.-]/g, ''));
const col = (p, i) => p.$$eval('#rows tr', (trs, i) => trs.map((tr) => tr.children[i].textContent.trim()), i);
const sorted = (a, dir) => a.every((v, i) => !i || (dir === 'asc' ? a[i - 1] <= v : a[i - 1] >= v));
const shots = [];
for (const [w, h] of [[390, 844], [1440, 900]]) for (const scheme of ['light', 'dark']) {
  const tag = `${w} ${scheme}`; console.log('\n' + tag);
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 769, isMobile: w < 769, deviceScaleFactor: 1, locale: 'he-IL' });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('__op')) { sessionStorage.setItem('__op', '1'); sessionStorage.setItem('ish_priv_show', '1');   /* the numbers are shown, so the screenshots can be read */ localStorage.clear(); localStorage.setItem('ishur_calls_key', 'fixture-key'); localStorage.setItem('ishur_cookie_ok', '1'); } } catch (e) {} });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === BASE && !u.pathname.startsWith('/api/')) return route.continue();
    if (u.pathname.startsWith('/api/')) return route.fulfill({ json: api(u.pathname) });
    const t = route.request().resourceType();
    if (t === 'script') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    if (t === 'stylesheet') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (t === 'image') return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '' }); });
  const shot = async (name, el) => { const f = path.join(OUT, `${name}-${w}-${scheme}.png`); if (el) await (await p.$(el)).screenshot({ path: f }); else await p.screenshot({ path: f }); shots.push(f); };
  await p.goto(BASE + '/next/admin.html', { waitUntil: 'load', timeout: 20000 }); await p.waitForTimeout(1500);

  /* ── the table ── */
  await p.evaluate(() => document.getElementById('fb-events').scrollIntoView({ block: 'start' })); await p.click('#fb-events'); await p.waitForTimeout(400);
  const names0 = await col(p, 0);
  ok(names0.length === 9, `${tag}: the nine paid events are listed`, String(names0.length));
  const pcts = await col(p, 6);
  ok(pcts.filter((t) => /%/.test(t)).length === 9 && pcts.filter((t) => t === '—').length === 0, `${tag}: a % and a band word on every row, the cancelled one too (no refund is known)`, pcts.join(' | '));
  const tint = await p.$$eval('#rows tr', (trs) => trs.map((tr) => [(tr.className.match(/pf-\w+/) || [''])[0], getComputedStyle(tr.querySelector('td.pf-pct b')).backgroundColor, getComputedStyle(tr.children[3]).backgroundColor]));
  ok(tint.filter((t) => t[0]).length === 9 && tint.every((t) => !/rgba\(0, 0, 0, 0\)|transparent/.test(t[1]) && /rgba\(0, 0, 0, 0\)|transparent/.test(t[2])), `${tag}: the band colours the number only, the rest of the row has no tint`, tint.map((t) => t[0] || '-').join(','));
  ok(new Set(tint.map((t) => t[0]).filter(Boolean)).size >= 4, `${tag}: the made-up rows fall in at least four different bands`);
  const legend = await p.$eval('#pfLegend', (e) => e.textContent);
  ok(/85% ומעלה/.test(legend) && /מתחת ל-0%/.test(legend), `${tag}: the legend states the thresholds`, legend.slice(0, 90));
  const strip = await p.$eval('#pfStrip', (e) => e.textContent);
  ok(/רווח ממוצע לאירוע/.test(strip) && /חציון/.test(strip) && /הכי רווחי/.test(strip) && /הכי פחות רווחי/.test(strip), `${tag}: the strip has the average, the median and both cards`);
  const why = await p.$$eval('.pf-card', (c) => c.map((x) => x.textContent));
  ok(why.length === 2 && /בר מצווה יואב/.test(why[0]) && /ברית לוי/.test(why[1]) && why.every((t) => /שולם ₪/.test(t)) && /ב-1 מהם לא נרשמה עלות/.test(strip), `${tag}: the cards name the best and the worst of the events that took place (not the old one with no cost), each with its numbers`, why.join(' ‖ ').slice(0, 260));
  await shot('table');

  const tapSort = async (k) => { await p.click(`#tbl th[data-k="${k}"] .pf-sort`); await p.waitForTimeout(120); };
  await tapSort('sum'); let v = (await col(p, 3)).map(num);
  ok(sorted(v, 'asc') && v[0] === 50 && v[8] === 919, `${tag}: ₪ ascending, as numbers`, v.join(','));
  ok(await p.$eval('#tbl th[data-k="sum"]', (th) => th.getAttribute('aria-sort') === 'ascending' && th.textContent.includes('▲')), `${tag}: the arrow marks the column and the direction`);
  await tapSort('sum'); v = (await col(p, 3)).map(num);
  ok(sorted(v, 'desc') && v[0] === 919, `${tag}: a second tap reverses`, v.join(','));
  ok(await p.$eval('#tbl th[data-k="sum"]', (th) => th.getAttribute('aria-sort') === 'descending' && th.textContent.includes('▼')), `${tag}: the arrow turns`);
  await tapSort('pct'); v = (await col(p, 6)); const pv = v.filter((t) => t !== '—').map(num);
  ok(sorted(pv, 'asc') && pv[0] < 0 && pv.length === 9, `${tag}: % ascending, the loss first`, v.join(' | '));
  ok(await p.$eval('#tbl th[data-k="sum"]', (th) => th.getAttribute('aria-sort') === 'none' && !/[▲▼]/.test(th.textContent)), `${tag}: the old column loses its arrow`);
  await tapSort('name'); v = await col(p, 0);
  ok(v.join('|') === [...names0].sort((a, b) => a.localeCompare(b, 'he')).join('|'), `${tag}: names in Hebrew order`, v.map((s) => s.slice(0, 8)).join(','));
  await tapSort('date'); v = (await col(p, 1)).map((s) => s.split('.').reverse().join(''));
  ok(sorted(v, 'asc'), `${tag}: dates as dates (dd.mm.yy on screen, sorted by the real date)`, v.join(','));
  await tapSort('date'); await tapSort('date'); v = await col(p, 0);
  ok(v.join('|') === names0.join('|'), `${tag}: a third tap returns the usual order`);

  /* ── 05/12: no freeze button and no feedback button in the table; filters by state and by period ── */
  ok(await p.$$eval('#tbl th', (t) => !t.some((x) => /הקפאה/.test(x.textContent))) && !(await p.$('#rows .fbcopy')) && !(await p.$('#rows [data-hold], #rows .holdbtn')), `${tag}: the table has no freeze column and no feedback button`);
  const pick = async (id, val) => { await p.evaluate(([i, v]) => { const e = document.getElementById(i); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, [id, val]); await p.waitForTimeout(150); };
  await pick('pfState', 'done'); v = await col(p, 0);
  ok(v.length === 6 && v.every((t) => /הסתיים/.test(t)), `${tag}: "הסתיימו" lists only the events that took place`, String(v.length));
  await pick('pfState', 'cancel'); v = await col(p, 0);
  ok(v.length === 1 && /אירוע שבוטל/.test(v[0]), `${tag}: "בוטלו" lists the cancelled event`, v.join('|'));
  await pick('pfState', 'open'); v = await col(p, 0);
  ok(v.length === 2, `${tag}: "עוד לא התקיימו" lists the two events ahead`, v.join('|'));
  await pick('pfState', 'hold'); const emptyTxt = await p.$eval('#rows', (e) => e.textContent);
  ok(/אין אירועים בסינון הזה/.test(emptyTxt), `${tag}: a filter with no rows says so`);
  await pick('pfState', 'all'); await pick('pfPeriod', 'year'); v = await col(p, 0);
  ok(v.length >= 1 && v.length <= 9, `${tag}: a period narrows the list`, String(v.length));
  await pick('pfPeriod', 'all'); v = await col(p, 0);
  ok(v.join('|') === names0.join('|'), `${tag}: "כל הזמנים" brings every event back`);

  /* ── the whole screen ── */
  await p.click('#pfFull'); await p.waitForTimeout(200);
  let box = await p.$eval('#pfBox', (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), innerWidth, innerHeight]; });
  ok(box[0] === 0 && box[1] === 0 && box[2] === box[4] && box[3] === box[5], `${tag}: "מסך מלא" covers the whole viewport`, box.join(','));
  const onTop = await p.evaluate(() => { const b = document.getElementById('pfBox'), e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!e && b.contains(e); });
  ok(onTop, `${tag}: nothing of the page lies over the expanded table`);
  await p.setViewportSize({ width: w, height: 420 });   /* short, so the rows have to scroll */
  const stick = await p.evaluate(() => { const wr = document.querySelector('#pfBox .tblwrap'), th = document.querySelector('#tbl thead th'); wr.scrollTop = 120; const a = wr.getBoundingClientRect().top, b = th.getBoundingClientRect().top; return [wr.scrollTop, Math.round(b - a)]; });
  ok(stick[0] > 0 && Math.abs(stick[1]) <= 1, `${tag}: the header row stays while the rows scroll`, stick.join(','));
  await p.setViewportSize({ width: w, height: h });
  await shot('full');
  await p.keyboard.press('Escape'); await p.waitForTimeout(100);
  ok(!(await p.$eval('#pfBox', (e) => e.classList.contains('pf-full'))) && !(await p.evaluate(() => document.documentElement.classList.contains('pf-lock'))), `${tag}: Esc returns to the page`);
  await p.click('#pfFull'); ok(await p.$eval('#pfFull', (e) => e.textContent === 'סגירה' && e.getAttribute('aria-pressed') === 'true'), `${tag}: the button becomes the close button`);
  await p.click('#pfFull'); ok(!(await p.$eval('#pfBox', (e) => e.classList.contains('pf-full'))), `${tag}: and it closes`);

  /* ── the chart ── */
  await p.evaluate(() => document.getElementById('growth').scrollIntoView({ block: 'start' }));
  const hits = () => p.$$eval('#gchart2 svg .pj-hit', (e) => e.length);
  ok(await hits() === 12 && await p.$eval('#gmode input[value=week]', (e) => e.checked) && await p.$eval('#ghr', (e) => e.hidden) && await p.$eval('#gnote', (e) => e.hidden), `${tag}: the default is the week chart: 12 weeks, no note, no range picker`);
  const weekHtml = await p.$eval('#gchart2', (e) => e.innerHTML);
  for (const [mode, n] of [['hour', 24], ['day', 30], ['month', 12]]) {
    await p.click(`#gmode label:has(input[value=${mode}])`); await p.waitForTimeout(150);
    const got = await hits(), leg = await p.$eval('#gchart2 .pj-leg', (e) => e.textContent), stored = await p.evaluate(() => localStorage.getItem('ishur_gchart'));
    ok(got === n && stored === mode, `${tag}: ${mode}: ${n} buckets drawn, the choice stored`, got + ' ' + stored);
    if (mode === 'hour') {
      const note = await p.$eval('#gnote', (e) => (e.hidden ? '' : e.textContent));
      ok(!/מודעות/.test(leg) && /לידים/.test(leg) && /הכנסות/.test(leg), `${tag}: hour: income bars and the lead line only`, leg);
      ok(/שעון ישראל/.test(note) && /הוצאת המודעות נמדדת ליום/.test(note) && /שעת הליד נרשמת מ-/.test(note), `${tag}: hour: the note says what is left out and since when leads have an hour`, note.slice(0, 200));
      ok(!(await p.$eval('#ghr', (e) => e.hidden)), `${tag}: hour: the range picker shows`);
      const tip30 = await p.$$eval('#gchart2 .pj-hit', (e) => e.map((x) => x.getAttribute('data-tip')).join('\n'));
      await p.click('#ghr label:has(input[value="7"])'); await p.waitForTimeout(150);
      const tip7 = await p.$$eval('#gchart2 .pj-hit', (e) => e.map((x) => x.getAttribute('data-tip')).join('\n'));
      ok(tip7 !== tip30 && await p.evaluate(() => localStorage.getItem('ishur_gchart_hr')) === '7', `${tag}: hour: 7 days gives other numbers than 30`);
      await p.click('#ghr label:has(input[value="90"])'); await p.waitForTimeout(150);
      ok(/תשלומים בלי שעה רשומה לא נכללו/.test(await p.$eval('#gnote', (e) => e.textContent)), `${tag}: hour: 90 days counts the payments that have no hour`);
      await shot('chart-hour', '#growth .chartbox');
    }
    if (mode === 'day') ok(/הוצאת מודעות/.test(leg) && /לידים/.test(leg) && await p.$eval('#ghr', (e) => e.hidden), `${tag}: day: all three bars and the lead line`, leg);
    if (mode === 'month') { ok(/מונה הלידים של האתר מכסה רק מ-/.test(await p.$eval('#gnote', (e) => e.textContent)) && !/קו/.test(leg), `${tag}: month: no lead line, and the note says why`); await shot('chart-month', '#growth .chartbox'); }
    if (mode === 'day') await shot('chart-day', '#growth .chartbox');
  }
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1500);
  ok(await p.$eval('#gmode input[value=month]', (e) => e.checked) && await hits() === 12 && !(await p.$eval('#gnote', (e) => e.hidden)), `${tag}: after a reload the chart is still by month`);
  await p.evaluate(() => document.getElementById('growth').scrollIntoView({ block: 'start' }));
  await p.click('#gmode label:has(input[value=week])'); await p.waitForTimeout(150);
  ok(await p.$eval('#gchart2', (e) => e.innerHTML) === weekHtml, `${tag}: back on week the chart is exactly the one it was`);
  await shot('chart-week', '#growth .chartbox');

  /* ── the page as a whole ── */
  const sw = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  ok(sw[0] <= sw[1], `${tag}: no sideways page scroll`, sw.join(' > '));
  if (w < 769) {
    await p.evaluate(() => document.getElementById('fb-events').scrollIntoView({ block: 'start' }));
    if (await p.$eval('#fold-events', (e) => e.hidden)) await p.click('#fb-events');   /* the page remembers an open fold across the reload */
    await p.waitForTimeout(300);
    const hs = await p.evaluate(() => [...document.querySelectorAll('#tbl .pf-sort, #pfFull, #gmode label, .pf-filt .im-btn')].map((e) => Math.round(e.getBoundingClientRect().height)));
    ok(hs.length === 22 && hs.every((x) => x >= 44), `${tag}: every new control is at least 44px tall`, hs.join(','));
  }
  ok(errs.length === 0, `${tag}: no console / page errors`, errs.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close(); server.close();
console.log('\nscreenshots:\n' + shots.map((s) => '  ' + path.resolve(s)).join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
