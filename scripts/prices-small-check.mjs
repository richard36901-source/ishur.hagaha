#!/usr/bin/env node
/* 29/12/2026 small-package prices: the site price selector, the upgrade dialog's source table and the admin manual-create
   dialog, each with the browser clock set BEFORE and AFTER the moment (02/01/2027 20:00 Israel time). Serves this
   checkout on 127.0.0.1:4197, answers every /api/* call with a stub (no Worker, no sends), saves -TEST screenshots.
   Run from the repo root:  PLAYWRIGHT_PATH=…/playwright/index.mjs node scripts/prices-small-check.mjs <out-dir> */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
const ROOT = process.cwd(); const OUT = process.argv[2] || '.'; fs.mkdirSync(OUT, { recursive: true });
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u === '/') u = '/index.html'; if (!path.extname(u)) u += '.html'; const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(4197, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:4197';
const FROM = Date.parse('2027-01-02T20:00:00+02:00');
const OLD = { 50: { basic: 50, pro: 95, premium: 140 }, 100: { basic: 99, pro: 149, premium: 199 }, 200: { basic: 199, pro: 279, premium: 339 } };
const NEW = { 50: { basic: 89, pro: 129, premium: 169 }, 100: { basic: 129, pro: 179, premium: 229 }, 200: { basic: 199, pro: 279, premium: 339 } };

const { chromium } = await import(process.env.PLAYWRIGHT_PATH || 'playwright');
const b = await chromium.launch({ channel: 'chrome' });
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };

async function open(url, w, h, now, scheme = 'light') {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700, deviceScaleFactor: 1 });
  const p = await ctx.newPage(); const errs = [];
  await p.clock.install({ time: new Date(now) });
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await p.route(/\/api\//, (route) => route.fulfill({ json: { ok: false } }));
  await p.goto(BASE + url, { waitUntil: 'domcontentloaded' });
  await p.clock.runFor(1500);
  return { p, ctx, errs };
}
/* the number each plan card shows for a records choice */
async function cards(p, guests) {
  await p.selectOption('#pr-guests', String(guests));
  await p.clock.runFor(600);
  return p.evaluate(() => { const out = {}; document.querySelectorAll('[data-plan]').forEach((c) => { const k = c.getAttribute('data-plan'); const el = c.querySelector('.plan-opt-price'); if (k && el && !(k in out)) out[k] = parseInt(el.textContent.replace(/[^\d]/g, ''), 10); }); return out; });
}
const same = (a, w) => ['basic', 'pro', 'premium'].every((k) => a[k] === w[k]);

for (const [tag, now, want] of [['before', FROM - 60e3, OLD], ['after', FROM + 60e3, NEW]]) {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const { p, ctx, errs } = await open('/index.html', w, h, now);
    for (const g of [50, 100, 200]) { const got = await cards(p, g); ok(`site ${tag} ${w}px · ${g} records = ${JSON.stringify(want[g])}`, same(got, want[g]), JSON.stringify(got)); }
    const cfg = await p.evaluate(() => { const C = window.ISHUR_CONFIG; return { t50: C.PRICE_TABLE[50], from: C.fromPrice('basic'), sp: C.serverPriced('50', 'basic'), sp200: C.serverPriced('200', 'basic'), link50: !!C.growLink('50', 'basic'), link200: !!C.growLink('200', 'basic'), ref100: C.refGrowLink('100', 'pro', 'abc123'), ny: C.bundleLive(C.BUNDLES.newyear1790), wi: C.bundleLive(C.BUNDLES.winter1790) }; });
    ok(`site ${tag} ${w}px · "from" price ${want[50].basic}`, cfg.from === want[50].basic, String(cfg.from));
    if (tag === 'before') ok('before: the 50/100 fixed Grow pages are still used', cfg.sp === false && cfg.link50 === true && !!cfg.ref100);
    else ok('after: 50/100 are priced by the Worker (no fixed page), 200 keeps its fixed page', cfg.sp === true && cfg.link50 === false && cfg.ref100 === null && cfg.sp200 === false && cfg.link200 === true, JSON.stringify(cfg));
    ok(`site ${tag}: מבצע תחילת שנה live on 02/01 evening, winter over`, cfg.ny === true && cfg.wi === false);
    /* the screenshot: the price block in view, the scroll-in fades finished, the cookie bar out of the way (fixture only) */
    const shot = async (g) => {
      await cards(p, g);
      await p.evaluate(() => { document.querySelectorAll('.fi').forEach((e) => { e.classList.add('in', 'show', 'visible'); e.style.opacity = '1'; e.style.transform = 'none'; }); document.querySelectorAll('[id*=cookie],[class*=cookie],[id*=consent],[class*=consent]').forEach((e) => { e.style.display = 'none'; }); const sec = document.getElementById('pr-guests').closest('section'); sec.querySelectorAll('*').forEach((e) => { if (getComputedStyle(e).opacity !== '1') { e.style.transition = 'none'; e.style.animation = 'none'; e.style.opacity = '1'; e.style.transform = 'none'; } }); const s = document.getElementById('pr-guests'); if (s) s.scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); });
      await p.clock.runFor(800);
      await p.locator('section:has(#pr-guests)').first().screenshot({ path: path.join(OUT, `site-${tag}-${g}-${w}x${h}-TEST.png`), animations: 'disabled' });
    };
    await shot(50); await shot(100);
    ok(`site ${tag} ${w}px · no page errors`, errs.length === 0, errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
}
/* the order popup, submitted: before the moment the fixed Grow page is opened; after it the Worker prices the order
   (POST /api/quote-from-site with records + plan, design off, the terms tick) and no fixed page is touched */
for (const [tag, now, want] of [['before', FROM - 60e3, OLD], ['after', FROM + 60e3, NEW]]) {
  for (const [g, plan] of [[50, 'basic'], [100, 'premium'], [200, 'pro']]) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
    await p.clock.install({ time: new Date(now) });
    const grow = [], posts = [];
    p.on('request', (r) => { if (/pay\.grow\.link/.test(r.url())) grow.push(r.url()); });
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
    await p.route(/\/api\//, (route) => { const u = route.request().url();
      if (/quote-from-site/.test(u)) { const body = JSON.parse(route.request().postData() || '{}'); posts.push(body); return route.fulfill({ json: { ok: true, url: BASE + '/thanks.html?stub=1', sum: 0 } }); }
      return route.fulfill({ json: { ok: true } }); });
    await p.goto(BASE + `/index.html?plan=${plan}&guests=${g}&hostess=0&design=0&occasion=wedding&date=2027-03-15&name=%D7%93%D7%A0%D7%94%20%D7%91%D7%93%D7%99%D7%A7%D7%94&phone=0500001234`, { waitUntil: 'domcontentloaded' });
    await p.clock.runFor(1500);
    await p.waitForSelector('#order-modal.open', { timeout: 5000 }).catch(() => {});
    await p.$eval('#pop-next', (el) => el.click()); await p.clock.runFor(600);
    await p.$eval('#pop-next2', (el) => el.click()).catch(() => {}); await p.clock.runFor(400);
    await p.$eval('#f-design-no', (el) => el.click()).catch(() => {}); await p.clock.runFor(200);
    const tot = await p.$eval('#pop-total', (el) => el.textContent.replace(/\s+/g, ' '));
    ok(`popup ${tag} · ${g} ${plan} · total ₪${want[g][plan]}`, new RegExp('₪\\s*' + want[g][plan] + '(?!\\d)').test(tot), tot.trim().slice(0, 60));
    if (g === 50) await p.locator('#order-modal').screenshot({ path: path.join(OUT, `popup-${tag}-50-basic-1280x900-TEST.png`), animations: 'disabled' }).catch(() => {});
    await p.$eval('#f-terms', (el) => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await p.$eval('#pop-submit', (el) => el.click()); await p.clock.runFor(1500); await p.waitForTimeout(500);
    const small = g !== 200;
    if (tag === 'after' && small) {
      const q = posts[0] || {};
      ok(`popup after · ${g} ${plan} · the Worker prices it: one POST quote-from-site {records ${g}, plan ${plan}, design false, consent true}`, posts.length === 1 && q.records === g && q.plan === plan && q.design === false && q.hostesses === 0 && q.consent === true, JSON.stringify(q).slice(0, 150));
      ok(`popup after · ${g} ${plan} · no fixed Grow page is opened, the browser follows the server link`, grow.length === 0 && /thanks\.html\?stub=1/.test(p.url()), p.url() + ' grow=' + grow.length);
    } else {
      ok(`popup ${tag} · ${g} ${plan} · the fixed Grow page is opened, no quote request`, grow.length >= 1 && posts.length === 0, 'grow=' + grow.length + ' posts=' + posts.length);
    }
    await ctx.close();
  }
}
/* after the moment, the Worker gives no link (limit reached / link hook down): the client goes to WhatsApp, never to an old-sum page */
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  await p.clock.install({ time: new Date(FROM + 60e3) });
  const grow = [], wa = [];
  p.on('request', (r) => { if (/pay\.grow\.link/.test(r.url())) grow.push(r.url()); if (/wa\.me|api\.whatsapp\.com/.test(r.url())) wa.push(r.url()); });
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await p.route(/\/api\//, (route) => route.fulfill({ json: /quote-from-site/.test(route.request().url()) ? { ok: false } : { ok: true } }));
  await p.goto(BASE + '/index.html?plan=basic&guests=50&hostess=0&design=0&occasion=wedding&date=2027-03-15&name=%D7%93%D7%A0%D7%94%20%D7%91%D7%93%D7%99%D7%A7%D7%94&phone=0500001234', { waitUntil: 'domcontentloaded' });
  await p.clock.runFor(1500); await p.waitForSelector('#order-modal.open', { timeout: 5000 }).catch(() => {});
  await p.$eval('#pop-next', (el) => el.click()); await p.clock.runFor(600);
  await p.$eval('#pop-next2', (el) => el.click()).catch(() => {}); await p.clock.runFor(400);
  await p.$eval('#f-design-no', (el) => el.click()).catch(() => {});
  await p.$eval('#f-terms', (el) => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.$eval('#pop-submit', (el) => el.click()); await p.clock.runFor(1500); await p.waitForTimeout(500);
  ok('popup after · no server link → WhatsApp hand-off, no old-sum page, text without "עיצוב"', grow.length === 0 && wa.length >= 1 && !/%D7%A2%D7%99%D7%A6%D7%95%D7%91/.test(wa[0]), 'wa=' + wa.length + ' grow=' + grow.length);
  await ctx.close();
}
/* a page that was opened before the moment and is still open after it */
{
  const { p, ctx } = await open('/index.html', 1440, 900, FROM - 60e3);
  ok('open page, before: 50 = old', same(await cards(p, 50), OLD[50]));
  await p.clock.setFixedTime(new Date(FROM + 5000)); await cards(p, 100);
  ok('the same open page, after the moment: 50 = new', same(await cards(p, 50), NEW[50]));
  await ctx.close();
}
/* the client board's upgrade dialog (dashboard.html#upgrade) after the moment, a client who bought 50 בסיס at the old ₪50:
   the local difference (129 − 89 = 40) is never shown; the Worker's price (79) is; with no answer a neutral line */
for (const [mode, w, h] of [['server', 1440, 900], ['server', 390, 844], ['down', 390, 844]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 700, isMobile: w < 700 });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_tour_dashboard', '1'); localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'no', until: Date.now() + 864e5 })); } catch (e) {} });
  const p = await ctx.newPage(); const asks = []; const seen = [];
  await p.clock.install({ time: new Date(FROM + 86400e3) });
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await p.route(/\/api\//, async (route) => { const u = new URL(route.request().url()); let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
    if (u.pathname === '/api/status') return route.fulfill({ json: { ok: true, event: { name: 'דנה בדיקה', occasion: 'חתונה', date: '2027-03-15', event_date: '2027-03-15', plan: 'בסיס', guests_tier: '50', paid: true, venue: 'אולם בדיקה' }, guests: [], stats: {}, counts: {}, waves: [], sends: [] } });
    if (u.pathname === '/api/addon-pay' && body.quote) { asks.push(body); if (mode === 'down') return route.fulfill({ status: 500, json: { ok: false } }); await new Promise((r) => setTimeout(r, 400)); return route.fulfill({ json: { ok: true, quote: true, price: 79, cur: 50, desc: 'שדרוג ל-100' } }); }
    return route.fulfill({ json: { ok: false } }); });
  await p.goto(BASE + '/dashboard.html?t=11111111-2222-4333-8444-555555555555#upgrade', { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 20 && !(await p.$('#upT')); i++) { await p.clock.runFor(500); await p.waitForTimeout(100); }
  if (!(await p.$('#upT'))) { ok(`upgrade dialog (${mode} ${w}px) opened in the fixture`, false, 'the stub board did not open the dialog'); await ctx.close(); continue; }
  const read = async () => (await p.$eval('#upPrice', (el) => el.textContent)) + '|' + (await p.$eval('#upGo', (el) => el.disabled));
  await p.$eval('#upT', (el) => { el.value = '100'; el.dispatchEvent(new Event('change', { bubbles: true })); }); seen.push(await read());
  for (let i = 0; i < 12; i++) { await p.waitForTimeout(120); await p.clock.runFor(100); seen.push(await read()); }
  const last = seen[seen.length - 1];
  ok(`upgrade dialog (${mode} ${w}px) never shows the local ₪40`, !seen.some((x) => /₪\s*40(?!\d)/.test(x)), [...new Set(seen)].join(' → '));
  ok(`upgrade dialog (${mode} ${w}px) asked the Worker for a quote {kind upgrade, tier 100, plan basic}`, asks.some((a) => a.kind === 'upgrade' && a.tier === 100 && a.plan === 'basic' && a.quote === true && a.token), JSON.stringify(asks[0] || {}).slice(0, 120));
  if (mode === 'server') ok(`upgrade dialog (server ${w}px) shows the Worker's ₪79, button on`, /₪79\|false$/.test(last), last);
  else ok('upgrade dialog (no answer) shows a neutral line with no number and no error word, button on', /יוצג בעמוד התשלום\|false$/.test(last) && !/₪|שגיאה|תקלה/.test(last), last);
  await p.locator('.dpop').last().screenshot({ path: path.join(OUT, `upgrade-dialog-${mode}-${w}x${h}-TEST.png`) }).catch(() => {});
  await ctx.close();
}
/* deal dates in the browser copy */
for (const [d, ny, wi] of [['2026-12-31T23:00:00+02:00', false, true], ['2027-01-01T12:00:00+02:00', false, false], ['2027-01-02T00:00:30+02:00', true, false], ['2027-01-31T23:59:00+02:00', true, false], ['2027-02-01T00:00:30+02:00', false, false]]) {
  const { p, ctx } = await open('/faq.html', 390, 844, Date.parse(d));
  await p.addScriptTag({ url: BASE + '/config.js' });
  const r = await p.evaluate(() => { const C = window.ISHUR_CONFIG; const pick = C.bundlePick('100', 1); return { ny: C.bundleLive(C.BUNDLES.newyear1790), wi: C.bundleLive(C.BUNDLES.winter1790), pick: pick ? C.bundleKeyOf(pick) : '', note: pick ? pick.note : '' }; });
  ok(`deal on ${d.slice(0, 16)}: new-year ${ny}, winter ${wi}`, r.ny === ny && r.wi === wi && r.pick === (ny ? 'newyear1790' : wi ? 'winter1790' : '') && (!ny || r.note === 'מבצע תחילת שנה'), JSON.stringify(r));
  await ctx.close();
}
/* the admin manual-create dialog: the prefill of "סכום ששולם" follows the list in force */
for (const [tag, now, want] of [['before', FROM - 60e3, OLD], ['after', FROM + 60e3, NEW]]) {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const { p, ctx, errs } = await open('/next/clients.html', w, h, now);
    const has = await p.evaluate(() => !!(window.IshurManual && window.IshurManual.client));
    if (!has) { ok(`manual-create ${tag} ${w}px · the dialog code is loaded`, false); await ctx.close(); continue; }
    await p.evaluate(() => window.IshurManual.client(function () {}, {}));
    await p.clock.runFor(400);
    const read = async (rec, plan) => p.evaluate(([rec, plan]) => {
      const dlg = [...document.querySelectorAll('dialog,.ic-dlg-bg,.mc-dlg,[role=dialog]')].pop() || document.body;
      const r = dlg.querySelector('select[aria-label="רשומות"]'), pl = dlg.querySelector('select[aria-label="חבילה"]');
      r.value = rec; r.dispatchEvent(new Event('change', { bubbles: true })); pl.value = plan; pl.dispatchEvent(new Event('change', { bubbles: true }));
      const bit = [...dlg.querySelectorAll('[role=radio]')].find((x) => x.getAttribute('data-v') === 'bit'); if (bit && bit.getAttribute('aria-checked') !== 'true') bit.click();
      const nums = [...dlg.querySelectorAll('input')].map((i) => i.value).filter((v) => /^\d+(\.\d+)?$/.test(v));
      return nums;
    }, [String(rec), plan]);
    for (const [rec, plan] of [[50, 'basic'], [100, 'premium'], [200, 'pro']]) { const nums = await read(rec, plan); ok(`manual-create ${tag} ${w}px · ${rec} ${plan} prefill ${want[rec][plan]}`, nums.includes(String(want[rec][plan])), JSON.stringify(nums)); }
    await read(50, 'basic');
    /* the screenshot: the stub sign-in card of the page is hidden (fixture only) and the "סכום ששולם" field is scrolled into view */
    await p.evaluate(() => { document.querySelectorAll('body > *').forEach((e) => { if (/כניסת ניהול/.test(e.textContent || '') && !/לקוח חדש/.test(e.textContent || '')) e.style.display = 'none'; });
      const i = [...document.querySelectorAll('input')].find((x) => /^\d+(\.\d+)?$/.test(x.value)); if (i) i.scrollIntoView({ block: 'center' }); });
    await p.clock.runFor(300);
    await p.screenshot({ path: path.join(OUT, `manual-create-${tag}-${w}x${h}-TEST.png`) });
    await ctx.close();
  }
}
await b.close(); server.close();
const bad = res.filter((x) => !x).length;
console.log(`\n${res.length - bad}/${res.length} checks passed`);
process.exit(bad ? 1 : 0);
