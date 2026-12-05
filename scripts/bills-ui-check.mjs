#!/usr/bin/env node
/* 05/12 the bills page (next/bills.html) in a real browser. Served from this checkout, /api/ops/bills answered here with
   made-up numbers and made-up workers (no real person, no client), every other host answered empty. The made-up answer is
   deliberately dirty: the vendors' own English reasons sit in the errors and the red flags, as the worker really sends them.
   At 390 and 1440, light and dark:
     · the four tiles, the six category bars (widths follow the numbers), the six-month chart with six columns
     · the two staff tables with the made-up workers; the one with no rate shows her hours and "חסר תעריף", never a ₪
     · the vendor detail is six closed folds; opened, each has its content
     · no English / technical error text anywhere, no sideways scroll (folds open), controls at least 44px on the phone
     · a viewer with no right to staff pay (staff_hidden) gets no staff tile, no staff bars, no staff section
     · no console / page error
   Run from the repo root:  PW_PATH=…/playwright/index.mjs node scripts/bills-ui-check.mjs [shots-dir] */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = path.resolve(new URL('..', import.meta.url).pathname) + '/';
const OUT = process.argv[2] || path.join(os.tmpdir(), 'bills-ui-shots'); fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.webmanifest': 'application/json' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PW_PATH || process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }

/* ── made-up data, in the shape worker/bills.js buildBills returns ── */
const DIRTY = ['no CF_API_TOKEN/CF_ACCOUNT_ID — set both for Workers usage', '(#100) Tried accessing nonexisting field (adspaymentcycle)', 'token expired', 'TELNYX_ILS_PER_MIN', 'Invalid OAuth access token'];
const mixRows = [
  { key: 'whatsapp', he: 'וואטסאפ', ils: 412.6, estimated: false }, { key: 'calls', he: 'שיחות', ils: 655.2, estimated: true }, { key: 'ads', he: 'מודעות מטא', ils: 2890, estimated: false },
  { key: 'tools', he: 'כלים קבועים (Make, Cloudflare, monday ועוד)', ils: 731.4, estimated: true }, { key: 'staff_rep', he: 'צוות · מוקדניות', ils: 1540, estimated: true, staff: true }, { key: 'staff_hostess', he: 'צוות · דיילות', ils: 1250, estimated: false, staff: true }];
const sum = (rows) => Math.round(rows.reduce((t, r) => t + (r.ils || 0), 0) * 100) / 100;
const months = ['07/26', '08/26', '09/26', '10/26', '11/26', '12/26'].map((label, i) => ({ month: '2026-' + label.slice(0, 2), label, v: { calls: [0, 370, 555, 740, 925, 185][i], make: [120, 120, 340, 120, 505, 120][i], tools: [18.5, 18.5, 92, 18.5, 18.5, 111][i] }, ils: 0 })).map((m) => ({ ...m, ils: m.v.calls + m.v.make + m.v.tools }));
function bills(hidden) {
  const rows = hidden ? mixRows.filter((r) => !r.staff) : mixRows, exp = sum(rows);
  const j = { ok: true, at: new Date().toISOString(), today: '2026-12-05', month: '2026-12', usd_ils: 3.7, cached: false,
    whatsapp: { vendor: 'meta_wa', he: 'וואטסאפ (מטא)', method_he: 'כרטיס אשראי · מטא מחייבת על השימוש בדיעבד (חודשי)', period: '2026-12', due: '2027-01-01', source: 'Meta Graph · pricing_analytics לכל WABA', as_of: new Date().toISOString(), estimated: false, ils: 412.6, partial: true,
      accounts: [{ key: 'guests', he: 'שיר · אורחים', usd: 111.5, ils: 412.6, volume: 21000 }, { key: 'client', he: 'נועה · 4499 לקוחות ולידים', usd: null, ils: null, error: 'token expired' }], error: 'חלק מהחשבונות לא נקראו' },
    calls: { vendor: 'calls', he: 'שיחות', period: '2026-12', source: 'יומן השיחות', as_of: new Date().toISOString(), estimated: true, partial: false, missing_days: [],
      groups: [{ key: 'shir', he: 'שיר · שיחות לאורחים', calls: 310, minutes: 420, retell_ils: 540.2, telnyx_ils: null }, { key: 'noa', he: 'נועה · שיחות ללידים', calls: 44, minutes: 61, retell_ils: 115, telnyx_ils: null }],
      total: { retell_ils: 655.2, telnyx_ils: null, calls: 354 }, error: 'עלות Telnyx לשיחה: אין נתון (TELNYX_ILS_PER_MIN לא מוגדר)', note: 'שיר מול נועה לפי הסוכן שחייג.' },
    prepaid: [
      { vendor: 'telnyx', he: 'Telnyx (קווי הטלפון)', method_he: 'יתרה מראש, נטענת בכרטיס', balance: 3.2, currency: 'USD', balance_ils: 11.84, source: 'API של הספק', estimated: false, burn_per_day: 1.1, burn_source: 'טעינות 3 חודשים / 90', days_left: 2, due: '2026-12-07', last_payment: { day: '2026-11-20', amount: 50, currency: 'USD', ils: 185 }, error: '' },
      { vendor: 'retell', he: 'Retell (הקול של שיר ונועה)', method_he: 'יתרה מראש (קרדיטים), נטענת בכרטיס', balance: null, currency: 'USD', source: 'אין מקור', burn_per_day: 4.2, burn_source: 'shircost 14 יום', days_left: null, due: null, last_payment: null, error: 'אין נתון: ל-Retell אין API של יתרה, ולא הוזנה יתרה ידנית' },
      { vendor: 'anthropic', he: 'Anthropic (בקרת שיחות)', method_he: 'יתרה מראש (קרדיטים)', balance: 18, currency: 'USD', balance_ils: 66.6, source: 'הוזן ידנית (bal:manual)', estimated: true, burn_per_day: null, burn_source: 'לא נמדד', days_left: null, due: null, last_payment: null, error: '' }],
    ads: { vendor: 'meta_ads', he: 'מודעות מטא', account: 'act_000000000000000', method_he: 'כרטיס אשראי', source: 'Meta Graph · ad account', owed: 640, owed_ils: 640, month_spend: 2890, shalev_spend: 310, threshold: null, status_ok: true, amount_spent_total: 41000, last_payment: { day: '2026-12-01', ils: null }, due: '2027-01-01', due_he: 'בתחילת החודש הבא או כשמגיעים לסף (הסף לא נקרא)', error: '',
      errors: { threshold: '(#100) Tried accessing nonexisting field (adspaymentcycle)', month_spend: 'Invalid OAuth access token', last_payment: '' } },
    cloudflare: { vendor: 'cloudflare', he: 'Cloudflare (שימוש מעבר לחבילה)', method_he: 'כרטיס אשראי · חשבון חודשי', period: '2026-12', due: '2027-01-01', usd: null, ils: null, source: 'Cloudflare GraphQL', estimated: false, error: 'אין נתון: no CF_API_TOKEN/CF_ACCOUNT_ID — set both for Workers usage' },
    make: { he: 'Make (קרדיטים נוספים)', method_he: 'נגבה בכרטיס ברגע הקנייה', rows: [{ day: '2026-12-03', label: 'Make · קרדיטים נוספים', ils: 67.3 }], ils: 67.3, source: 'vexp (קבלות)', note: 'נגבה ברגע הקנייה, אין חוב פתוח' },
    expense_mix: { month: '2026-12', rows, ils: exp, missing: 0, partial: false, estimated: true },
    by_month: { months, series: [{ k: 'calls', he: 'שיחות (טעינות Retell ו-Telnyx)' }, { k: 'make', he: 'Make' }, { k: 'tools', he: 'כלים אחרים' }], has_data: true, source: 'קבלות הספקים שהגיעו לתיבה', excludes_he: 'בלי מטא (מודעות ווואטסאפ) ובלי שכר הצוות' },
    totals: { paid: { rows: [{ day: '2026-12-01', label: 'Make · מנוי', amount: 32.4, currency: 'USD', ils: 109.1, usage: false }, { day: '2026-12-03', label: 'Make · קרדיטים נוספים', amount: 20, currency: 'USD', ils: 67.3, usage: true }], ils: 176.4, usage_ils: 67.3, source: 'vexp (קבלות מהתיבה, Make)' },
      income: { gross: 14160, ex_vat: 12000, payments: 31 },
      month: { income_ex_vat: 12000, expenses: exp, profit: Math.round((12000 - exp) * 100) / 100, staff: hidden ? null : 2790, staff_planned: hidden ? null : 1180, partial: !hidden, missing: 0, estimated: true },
      upcoming: { until: '2027-01-04', ils: 1237.6, missing: 1, rows: [{ vendor: 'telnyx', he: 'Telnyx (קווי הטלפון)', ils: 185, due: '2026-12-07', estimated: true, why: 'היתרה צפויה להיגמר · סכום = הטעינה האחרונה' }, { vendor: 'meta_wa', he: 'וואטסאפ (מטא)', ils: 412.6, due: '2027-01-01', estimated: true, why: 'השימוש של החודש עד היום' }, { vendor: 'meta_ads', he: 'מודעות מטא', ils: 640, due: '2027-01-01', estimated: true, why: 'היתרה שמטא עוד לא גבתה' }, { vendor: 'cloudflare', he: 'Cloudflare (שימוש מעבר לחבילה)', ils: null, due: '2027-01-01', estimated: true, why: 'שימוש מעבר לחבילה' }] } },
    flags: [{ level: 'red', vendor: 'cloudflare', he: 'Cloudflare: אין נתון: no CF_API_TOKEN/CF_ACCOUNT_ID — set both for Workers usage' }, { level: 'red', vendor: 'telnyx', he: 'Telnyx (קווי הטלפון): היתרה תיגמר בעוד כ-2 ימים (הערכה)' }, { level: 'red', vendor: 'anthropic', he: 'Anthropic (בקרת שיחות): יתרה נמוכה (18 USD)' }, { level: 'red', vendor: 'income', he: 'הכנסות החודש: אין נתון (TypeError: Cannot read properties of undefined)' }],
    sources_error: '' };
  if (hidden) j.staff_hidden = true;
  else j.staff = { month: '2026-12', earned: 2790, planned: 1180, hours: 71.5, partial: true, estimated: true, source: 'שעון המשמרות ותעריפי השכר שהוזנו', error: '', roles: [
    { key: 'rep', he: 'מוקדניות', earned: 1540, planned: 480, hours: 43.5, shifts: 11, missing_rate: 1, estimated: false, people: [
      { name: 'מוקדנית לדוגמה א', hours: 22, shifts: 5, earned: 990, planned: 270, missing_rate: false, estimated: false }, { name: 'מוקדנית לדוגמה ב', hours: 12.5, shifts: 3, earned: 550, planned: 210, missing_rate: false, estimated: false },
      { name: 'מוקדנית בלי תעריף', hours: 9, shifts: 3, earned: null, planned: null, missing_rate: true, estimated: false }] },
    { key: 'hostess', he: 'דיילות', earned: 1250, planned: 700, hours: 28, shifts: 5, missing_rate: 0, estimated: true, people: [
      { name: 'דיילת לדוגמה א', hours: 17, shifts: 3, earned: 900, planned: 350, missing_rate: false, estimated: true }, { name: 'דיילת לדוגמה ב', hours: 11, shifts: 2, earned: 350, planned: 350, missing_rate: false, estimated: false }] }] };
  return j;
}

let pass = 0, fail = 0;
const ok = (c, n, info = '') => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (info ? '  [' + info + ']' : '')); };
const shots = [];
async function open(w, h, scheme, hidden) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 769, isMobile: w < 769, deviceScaleFactor: 1, locale: 'he-IL' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'fixture-key'); localStorage.setItem('ishur_cookie_ok', '1'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = []; let hits = 0;
  p.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 200)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === BASE && !u.pathname.startsWith('/api/')) return route.continue();
    if (u.pathname === '/api/ops/bills') { hits++; return route.fulfill({ json: bills(hidden) }); }
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    if (u.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true, items: [], rows: [] } });
    const t = route.request().resourceType();
    if (t === 'script') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    if (t === 'stylesheet') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (t === 'image') return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '' }); });
  await p.goto(BASE + '/next/bills.html', { waitUntil: 'load', timeout: 20000 }); await p.waitForSelector('#kpis .kpi', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(400);
  return { ctx, p, errs, hits: () => hits };
}
for (const [w, h] of [[390, 844], [1440, 900]]) for (const scheme of ['light', 'dark']) {
  const tag = `${w} ${scheme}`; console.log('\n' + tag);
  const { ctx, p, errs, hits } = await open(w, h, scheme, false);
  const shot = async (name, full = true) => { const f = path.join(OUT, `${name}-${w}-${scheme}.png`); await p.screenshot({ path: f, fullPage: full }); shots.push(f); };
  ok(hits() === 1, `${tag}: the page asked /api/ops/bills once`, String(hits()));
  ok(await p.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark') === (scheme === 'dark'), `${tag}: the theme follows the device`);
  const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(scheme === 'dark' ? bg === 'rgb(19, 23, 20)' : bg === 'rgb(251, 250, 247)', `${tag}: the page background is the brand's ${scheme} paper`, bg);

  /* (a) the month in short */
  const kp = await p.$$eval('#kpis .kpi', (k) => k.map((x) => x.textContent));
  ok(kp.length === 4 && /הכנסות החודש/.test(kp[0]) && /12,000/.test(kp[0]) && /הוצאות החודש/.test(kp[1]) && /7,479.2/.test(kp[1]) && /הערכה/.test(kp[1]) && /נשאר/.test(kp[2]) && /4,520.8/.test(kp[2]) && /עלות הצוות/.test(kp[3]) && /2,790/.test(kp[3]), `${tag}: four tiles: income, expenses (הערכה), what is left, staff`, kp.map((t) => t.slice(0, 40)).join(' | '));
  const order = await p.$$eval('#main h2', (hs) => hs.filter((x) => x.offsetParent !== null).map((x) => x.textContent));
  ok(order.join('|') === 'החודש בקצרה|לאן הולך הכסף החודש|תשלומים לספקים לפי חודש|לשלם ב-30 הימים הקרובים|צוות החודש · מוקדניות ודיילות|פירוט לפי ספק', `${tag}: the sections come in the agreed order`, order.join(' > '));

  /* (b) where the money goes */
  const mix = await p.$$eval('#mix .mix-row', (rs) => rs.map((r) => ({ k: r.dataset.k, t: r.textContent, w: r.querySelector('.mix-bar').getBoundingClientRect().width, tw: r.querySelector('.mix-track').getBoundingClientRect().width })));
  ok(mix.length === 6 && mix.map((m) => m.k).join() === 'whatsapp,calls,ads,tools,staff_rep,staff_hostess', `${tag}: six category bars`, mix.map((m) => m.k).join());
  const ads = mix.find((m) => m.k === 'ads'), wa = mix.find((m) => m.k === 'whatsapp');
  ok(mix.every((m) => m.w > 0 && m.w <= m.tw + 0.5) && Math.abs(ads.w - ads.tw) < 1.5 && Math.abs(wa.w / ads.w - 412.6 / 2890) < 0.02, `${tag}: the widest bar is the biggest number, the others are in proportion`, mix.map((m) => Math.round(m.w)).join(','));
  ok(/הערכה/.test(mix[1].t) && !/הערכה/.test(mix[2].t) && /הערכה/.test(mix[4].t) && /39%/.test(ads.t), `${tag}: estimates keep the "הערכה" tag, real numbers do not; each bar has its share`);
  ok(/7,479.2/.test(await p.$eval('#mix .mix-sum', (e) => e.textContent)), `${tag}: the bars' total is the sum of the six`);

  /* (c) by month */
  const hist = await p.evaluate(() => ({ hidden: document.getElementById('histbox').hidden, hits: document.querySelectorAll('#hist svg .pj-hit').length, bars: document.querySelectorAll('#hist svg rect[class^="pj-b"]').length, leg: (document.querySelector('#hist .pj-leg') || {}).textContent || '', note: (document.querySelector('#hist .meta:last-child') || {}).textContent || '', w: document.querySelector('#hist svg') ? document.querySelector('#hist svg').getBoundingClientRect().width : 0 }));
  ok(!hist.hidden && hist.hits === 6 && hist.bars === 17, `${tag}: the month chart draws six months, 17 bars (one made-up value is 0)`, `${hist.hits} months, ${hist.bars} bars`);
  ok(/שיחות/.test(hist.leg) && /Make/.test(hist.leg) && /כלים אחרים/.test(hist.leg) && /בלי מטא/.test(hist.note) && /בלי שכר הצוות/.test(hist.note) && hist.w > 300 && /11\/26: ₪1,449/.test(await p.$eval('#histsum', (e) => e.textContent)) && /הקמפיין של שלו \(₪310\)/.test(await p.$eval('#mix', (e) => e.textContent)), `${tag}: the chart names its three series and says what it leaves out`, hist.note.slice(0, 80));

  /* (d) the next 30 days */
  const up = await p.$$eval('#upcoming .tbl tr', (r) => r.length);
  ok(up === 5, `${tag}: four rows to pay in the next 30 days`, String(up - 1));

  /* (e) staff */
  const st = await p.$$eval('#staff .card', (cs) => cs.map((c) => ({ role: c.dataset.role, head: c.querySelector('.h').textContent, rows: [...c.querySelectorAll('.tbl tr')].slice(1).map((tr) => [...tr.children].map((td) => td.textContent.trim())), txt: c.textContent })));
  ok(st.length === 2 && st[0].role === 'rep' && st[1].role === 'hostess' && /מוקדניות/.test(st[0].head) && /1,540/.test(st[0].head) && /דיילות/.test(st[1].head) && /1,250/.test(st[1].head), `${tag}: two staff cards with their totals`, st.map((s) => s.head).join(' | '));
  ok(st[0].rows.length === 3 && st[1].rows.length === 2 && st[0].rows[0][0] === 'מוקדנית לדוגמה א' && /990/.test(st[0].rows[0][3]) && st[1].rows[0][0] === 'דיילת לדוגמה א' && /900/.test(st[1].rows[0][3]), `${tag}: the made-up workers are listed with hours and pay`, st[0].rows.map((r) => r[0]).concat(st[1].rows.map((r) => r[0])).join(', '));
  const nr = st[0].rows[2];
  ok(nr[0] === 'מוקדנית בלי תעריף' && nr[1] === '9' && nr[3] === 'חסר תעריף' && nr[4] === '' && !/₪/.test(nr.join(' ')) && /1 בלי תעריף/.test(st[0].txt), `${tag}: the worker with no rate shows her hours and "חסר תעריף", no ₪ is invented`, nr.join(' / '));

  /* (f) the vendor detail: closed, then opened */
  const folds = await p.$$eval('details.fold', (ds) => ds.map((x) => ({ open: x.open, sum: x.querySelector('summary').textContent, h: Math.round(x.querySelector('summary').getBoundingClientRect().height) })));
  ok(folds.length === 6 && folds.every((f) => !f.open), `${tag}: six vendor folds, all closed at first`, folds.map((f) => f.sum.slice(0, 24)).join(' | '));
  const hClosed = await p.evaluate(() => document.documentElement.scrollHeight);
  await shot('closed');
  for (const s of await p.$$('details.fold > summary')) await s.click();
  await p.waitForTimeout(150);
  const inner = await p.$$eval('details.fold', (ds) => ds.map((x) => x.open && x.querySelector('.in').getBoundingClientRect().height > 20));
  ok(inner.every(Boolean) && (await p.evaluate(() => document.documentElement.scrollHeight)) > hClosed + 300, `${tag}: a tap opens each fold and shows its content`);

  /* no English / technical error text, folds open */
  const text = await p.evaluate(() => document.getElementById('main').innerText);
  const leaked = ['CF_API_TOKEN', 'CF_ACCOUNT_ID', 'set both', 'Tried accessing', 'nonexisting', 'token expired', 'TELNYX_ILS_PER_MIN', 'OAuth', 'TypeError', 'undefined', 'null', 'NaN'].filter((s) => text.includes(s));
  ok(leaked.length === 0, `${tag}: none of the vendors' English reasons reaches the reader`, leaked.join(', '));
  const errTexts = await p.$$eval('#main .err, #flags .f', (e) => e.map((x) => x.textContent.trim()));
  const BRAND = /Cloudflare|Retell|Telnyx|Anthropic|Meta|Make|monday|WhatsApp|API|USD/g;
  const eng = errTexts.filter((t) => /[A-Za-z]{3,}/.test(t.replace(BRAND, '')));
  ok(errTexts.length >= 6 && eng.length === 0, `${tag}: every error and red line is plain Hebrew (${errTexts.length} lines)`, eng.join(' ‖ '));
  ok(errTexts.some((t) => /אין נתון מ-Cloudflare כרגע/.test(t)) && errTexts.some((t) => t === 'עלות Telnyx לשיחה: אין נתון') && errTexts.some((t) => /היתרה תיגמר בעוד כ-2 ימים/.test(t)) && errTexts.some((t) => /יתרה נמוכה \(18 USD\)/.test(t)), `${tag}: Cloudflare says "אין נתון מ-Cloudflare כרגע"; a Hebrew reason is kept as it is`, errTexts.slice(0, 3).join(' ‖ '));

  const sw = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  ok(sw[0] <= sw[1], `${tag}: no sideways page scroll with every fold open`, sw.join(' > '));
  const radii = await p.evaluate(() => Math.max(...[...document.querySelectorAll('#main *')].map((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0)));
  ok(radii <= 8, `${tag}: no corner is rounder than 8px`, String(radii));
  if (w < 769) {
    const hs = await p.evaluate(() => [...document.querySelectorAll('#refresh, details.fold > summary')].map((e) => Math.round(e.getBoundingClientRect().height)));
    ok(hs.length === 7 && hs.every((x) => x >= 44), `${tag}: the refresh button and the six fold headers are at least 44px tall`, hs.join(','));
  }
  await shot('open');
  await p.click('#refresh'); await p.waitForTimeout(300);
  ok(hits() === 2 && (await p.$$eval('#mix .mix-row', (r) => r.length)) === 6, `${tag}: "לקרוא שוב" reads again and paints once (no doubled rows)`, String(hits()));
  ok(errs.length === 0, `${tag}: no console / page errors`, errs.slice(0, 3).join(' | '));
  await ctx.close();

  /* a viewer who may not see staff pay */
  const v = await open(w, h, scheme, true);
  const hid = await v.p.evaluate(() => ({ kpis: document.querySelectorAll('#kpis .kpi').length, mix: [...document.querySelectorAll('#mix .mix-row')].map((r) => r.dataset.k).join(), box: document.getElementById('staffbox').hidden, text: document.getElementById('main').innerText }));
  ok(hid.kpis === 3 && hid.mix === 'whatsapp,calls,ads,tools' && hid.box && !/מוקדני|דיילו|צוות החודש|עלות הצוות|2,790/.test(hid.text.replace('בלי שכר הצוות', '')), `${tag}: with staff_hidden there is no staff tile, bar, table or number`, `${hid.kpis} tiles · ${hid.mix}`);
  ok(v.errs.length === 0, `${tag}: no errors in that view either`, v.errs.slice(0, 2).join(' | '));
  await v.ctx.close();
}
await browser.close(); server.close();
console.log('\nscreenshots:\n' + shots.map((s) => '  ' + path.resolve(s)).join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
