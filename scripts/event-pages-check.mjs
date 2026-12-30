// The nine event pages (30/12/2026). node scripts/event-pages-check.mjs
// Serves the checkout locally, blocks every outside request, and for each new event page at 390 and 1440, light
// and dark: loads without a console error, one H1, the two order buttons lead where bar-mitzvah.html's lead (only
// the campaign name differs), no sideways scroll beyond bar-mitzvah.html's own, no price on the page, JSON-LD
// parses (Service + FAQPage that matches the visible questions), title and description within length.
// Footer: every page with the events column lists the nine pages in the home grid's order, and each link answers 200.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { PAGES } from './build-event-pages.mjs';
const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const SHOTS = process.env.SHOTS || path.join(os.homedir(), 'WA AUTOSCALE/.sdlc/event-pages/shots');
fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.xml': 'text/xml', '.txt': 'text/plain; charset=utf-8' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(r); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PW_PATH || process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const browser = await chromium.launch({ channel: 'chrome' });

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const NEW = PAGES.map(p => p.slug);
const NINE = ['hatuna', 'bar-mitzvah', 'bat-mitzvah', 'brit', 'yom-huledet', 'hina', 'halaka', 'hafrashat-hala', 'erua-iski'];
const GRID = ['חתונה', 'בר מצווה', 'בת מצווה', 'ברית/ה', 'יום הולדת', 'חינה', 'חלאקה', 'הפרשת חלה', 'אירוע עסקי'];

async function open(ctx, slug) {
  const page = await ctx.newPage(); const errs = [];
  await page.route('**/*', r => r.request().url().startsWith(BASE) ? r.continue() : r.abort());   // nothing leaves the machine
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  page.on('pageerror', e => errs.push(String(e)));
  const res = await page.goto(BASE + '/' + slug + '.html', { waitUntil: 'load' });
  await page.waitForTimeout(250);
  const d = await page.evaluate(() => ({
    h1: document.querySelectorAll('h1').length,
    over: document.documentElement.scrollWidth - window.innerWidth,
    cta: [...document.querySelectorAll('a.cta')].map(a => a.getAttribute('href')),
    ctaBox: [...document.querySelectorAll('a.cta')].map(a => Math.round(a.getBoundingClientRect().height)),
    text: document.body.innerText,
    title: document.title,
    desc: document.querySelector('meta[name=description]').content,
    canon: document.querySelector('link[rel=canonical]').href,
    ogurl: document.querySelector('meta[property="og:url"]').content,
    ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map(s => s.textContent),
    qs: [...document.querySelectorAll('.faq summary')].map(s => s.textContent.trim()),
    h2: document.querySelectorAll('h2').length,
    events: [...document.querySelectorAll('nav.sf-col[aria-label="אירועים"] a')].map(a => [a.getAttribute('href'), a.textContent.trim()]),
    priceLink: (document.querySelector('.price a') || {}).href,
  }));
  return { page, errs, d, status: res.status() };
}

const control = {};
for (const [w, h] of [[390, 844], [1440, 900]]) for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, locale: 'he-IL' });
  const c = await open(ctx, 'bar-mitzvah'); control[w] = c.d; await c.page.close();
  const norm = (hrefs, slug) => hrefs.map(x => x.replace('utm_campaign=' + slug, 'utm_campaign=X'));
  for (const slug of NEW) {
    const tag = `${slug} ${w} ${scheme}: `;
    const { page, errs, d, status } = await open(ctx, slug);
    ok(status === 200, tag + 'status ' + status);
    ok(!errs.length, tag + 'console ' + errs.join(' | '));
    ok(d.h1 === 1, tag + 'h1 count ' + d.h1);
    ok(d.over <= Math.max(0, c.d.over), tag + 'sideways scroll ' + d.over + ' (bar-mitzvah ' + c.d.over + ')');
    ok(d.cta.length === 2 && JSON.stringify(norm(d.cta, slug)) === JSON.stringify(norm(c.d.cta, 'bar-mitzvah')) && d.cta.every(x => x.includes('utm_campaign=' + slug)), tag + 'order buttons ' + JSON.stringify(d.cta));
    ok(d.ctaBox.every(x => x >= 44), tag + 'button height ' + d.ctaBox);
    ok(!/₪|שגיאה|[—–]/.test(d.text) && !/עד \d{3,}/.test(d.text), tag + 'price / error word / dash / upper bound in the text');
    ok(!/\p{Emoji_Presentation}/u.test(d.text), tag + 'emoji');
    ok(d.title.length <= 60 && d.desc.length <= 155 && !/₪/.test(d.title + d.desc), tag + 'title ' + d.title.length + ' desc ' + d.desc.length);
    ok(d.canon === 'https://ishur.io/' + slug + '.html' && d.ogurl === d.canon, tag + 'canonical ' + d.canon);
    ok(d.priceLink === 'https://ishur.io/#pricing', tag + 'price link ' + d.priceLink);
    ok(d.h2 >= 4 && d.qs.length >= 4, tag + 'sections ' + d.h2 + ' questions ' + d.qs.length);
    let ld = null; try { ld = d.ld.map(x => JSON.parse(x)).flat(); } catch (e) { }
    const faq = ld && ld.find(x => x['@type'] === 'FAQPage'), svc = ld && ld.find(x => x['@type'] === 'Service');
    ok(!!faq && !!svc, tag + 'JSON-LD parses, Service + FAQPage');
    ok(faq && JSON.stringify(faq.mainEntity.map(q => q.name)) === JSON.stringify(d.qs), tag + 'FAQPage questions = visible questions');
    ok(svc && svc.url === d.canon && !('price' in (svc.offers || {})) && svc.offers.url === 'https://ishur.io/#pricing', tag + 'Service url / no price');
    ok(JSON.stringify(d.events) === JSON.stringify(NINE.map((s, i) => [s + '.html', GRID[i]])), tag + 'footer events ' + JSON.stringify(d.events));
    await page.screenshot({ path: path.join(SHOTS, `${slug}-${w}x${h}-${scheme}.png`), fullPage: true });
    await page.close();
  }
  await ctx.close();
}

// the footer on every page that carries the events column, and the home grid itself
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL' });
  const page = await ctx.newPage();
  await page.route('**/*', r => r.request().url().startsWith(BASE) ? r.continue() : r.abort());
  const withCol = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && /<nav class="sf-col" aria-label="אירועים">/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  ok(withCol.length === 23 && withCol.includes('index.html'), 'pages with the events column: ' + withCol.length);
  for (const f of withCol) {
    await page.goto(BASE + '/' + f, { waitUntil: 'domcontentloaded' });
    const ev = await page.evaluate(() => [...document.querySelectorAll('nav.sf-col[aria-label="אירועים"] a')].map(a => [a.getAttribute('href'), a.textContent.trim()]));
    ok(JSON.stringify(ev) === JSON.stringify(NINE.map((s, i) => [s + '.html', GRID[i]])), f + ': footer events ' + JSON.stringify(ev));
    if (f === 'index.html') {
      const grid = await page.evaluate(() => [...document.querySelectorAll('.event-grid .ev-card')].map(c => [c.querySelector('.ev-lbl').textContent.trim(), c.tagName, !!c.querySelector('a')]));
      ok(JSON.stringify(grid.map(g => g[0])) === JSON.stringify(GRID), 'home grid labels = footer labels ' + JSON.stringify(grid.map(g => g[0])));
      ok(grid.every(g => g[1] === 'DIV' && !g[2]), 'home grid cards are left as they were (no links)');
    }
  }
  for (const s of NINE) { const r = await page.request.get(BASE + '/' + s + '.html'); ok(r.status() === 200, 'footer link ' + s + '.html answers ' + r.status()); }
  const sm = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8'), ll = fs.readFileSync(path.join(ROOT, 'llms.txt'), 'utf8');
  for (const s of NEW) ok(sm.includes('<loc>https://ishur.io/' + s + '.html</loc>') && ll.includes('https://ishur.io/' + s + '.html'), s + ' in sitemap.xml and llms.txt');
  await ctx.close();
}

await browser.close(); server.close();
console.log(`event-pages-check: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
