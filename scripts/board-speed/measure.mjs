#!/usr/bin/env node
/* board-speed: measure the client board (dashboard.html) in a real Chromium, served locally the way GitHub Pages serves
   it (gzip, max-age=600), with the board's data call answered by an invented fixture after a fixed server delay.
     PW_PATH=…/playwright/index.mjs node scripts/board-speed/measure.mjs [--json out.json] [--api-ms 3000] [--guests 195] [--only name] [--runs 3]
   Third-party hosts (analytics) do not resolve, so runs repeat; Google Fonts is let through. The data call is answered
   inside the page (a Playwright route would switch the browser's HTTP cache off and spoil the repeat-visit numbers).
   Prints one row per scenario: TTFB, FCP, LCP, data asked/answered, guest rows drawn, TBT, CLS, bytes, requests. */
import http from 'node:http';
import zlib from 'node:zlib';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { statusFixture, TOKEN } from './fixture.mjs';

const ROOT0 = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const API_MS = Number(arg('api-ms', 3000)), GUESTS = Number(arg('guests', 195)), ONLY = arg('only', ''), OUT = arg('json', ''), RUNS = Number(arg('runs', 1));
const ROOT = arg('root', ROOT0);   /* --root <dir>: measure another checkout (e.g. staging) with this same harness */
const { chromium } = await import(process.env.PW_PATH || 'playwright');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); const f = join(ROOT, p === '/' ? 'index.html' : p);
  if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end('nf'); return; }
  const buf = readFileSync(f), type = MIME[extname(f)] || 'application/octet-stream', st = statSync(f);
  const etag = '"' + st.size + '-' + Math.floor(st.mtimeMs) + '"';
  const h = { 'Content-Type': type, 'Cache-Control': 'max-age=600', ETag: etag, 'Last-Modified': st.mtime.toUTCString() };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); res.end(); return; }
  if (/text|javascript|json|svg/.test(type) && /gzip/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, { ...h, 'Content-Encoding': 'gzip' }); res.end(zlib.gzipSync(buf)); return; }
  res.writeHead(200, h); res.end(buf);
});
await new Promise(r => server.listen(0, r));
const BASE = 'http://localhost:' + server.address().port;

const SLOW4G = { offline: false, latency: 562.5, downloadThroughput: 1.6 * 1024 * 1024 / 8 * 0.9, uploadThroughput: 750 * 1024 / 8 * 0.9 };
const PROFILES = {
  desktop: { viewport: { width: 1440, height: 900 }, cpu: 1, net: null },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, cpu: 1, net: null },
  'phone-slow4g-4xcpu': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, cpu: 4, net: SLOW4G },
};
const COPY_OFF = arg('copy', 'on') === 'off';   /* --copy off: the device copy switched off, as config.js has it in production */
const INIT = ([API_MS, BODY, COPY_OFF]) => {
  if (COPY_OFF) { try { let c; Object.defineProperty(window, 'ISHUR_CONFIG', { configurable: true, get() { return c; }, set(v) { if (v) v.boardDeviceCopy = false; c = v; } }); } catch (e) {} }
  try { localStorage.setItem('ishur_tour_dashboard', '1'); } catch (e) {}   /* the first-visit tour is its own moving overlay: measured boards are a returning client's */
  const M = (window.__m = { lcp: 0, cls: 0, fcp: 0, long: [], apiAsk: 0, apiGot: 0, rows: 0, main: 0, shifts: [] });
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) M.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { M.cls += e.value; M.shifts.push([Math.round(e.startTime), +e.value.toFixed(4), (e.sources || []).slice(0, 3).map(x => { const n = x.node; return n && n.nodeType === 1 ? (n.id || n.className || n.tagName).toString().slice(0, 24) + ' ' + Math.round(x.previousRect.y) + '→' + Math.round(x.currentRect.y) : '?'; }).join(' | ')]); } }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') M.fcp = e.startTime; }).observe({ type: 'paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) M.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
  const f0 = window.fetch;
  window.fetch = function (u, o) { const s = String((u && u.url) || u); const st = /\/api\/status(\?|$)/.test(s);
    if (st && !M.apiAsk) M.apiAsk = performance.now();
    const api = /\/api\//.test(s) && !/^http:\/\/localhost/.test(s);
    const p = api ? new Promise(r => setTimeout(() => r(new Response(st ? BODY : (/\/api\/consent/.test(s) ? '{"ok":true}' : '{"ok":false}'), { status: 200, headers: { 'Content-Type': 'application/json' } })), st ? API_MS : 150)) : f0.apply(this, arguments); if (st) p.then(() => { if (!M.apiGot) M.apiGot = performance.now(); }, () => {}); return p; };
  const tick = () => { const r = document.getElementById('rows'), m = document.getElementById('main');
    if (m && !m.hidden && !M.main) M.main = performance.now();
    if (r && r.querySelector('.row') && !M.rows) { M.rows = performance.now(); return; } requestAnimationFrame(tick); };   /* a real guest row, not a skeleton block */
  requestAnimationFrame(tick);
};
const SCENARIOS = [
  { name: 'desktop cold', profile: 'desktop', q: '' },
  { name: 'desktop repeat', profile: 'desktop', q: '', repeat: true },
  { name: 'phone cold', profile: 'phone', q: '' },
  { name: 'phone slow4g cold', profile: 'phone-slow4g-4xcpu', q: '' },
  { name: 'phone slow4g repeat', profile: 'phone-slow4g-4xcpu', q: '', repeat: true },
  { name: 'phone slow4g PWA (sw active)', profile: 'phone-slow4g-4xcpu', q: '&pwa=1', sw: true },
  { name: 'phone slow4g installed launch (?pwa=1, no token)', profile: 'phone-slow4g-4xcpu', q: '&pwa=1', sw: true, launch: '/dashboard.html?pwa=1' },
  { name: 'phone slow4g app mode', profile: 'phone-slow4g-4xcpu', q: '&app=1&nav=1&view=home' },
  { name: 'phone slow4g app repeat', profile: 'phone-slow4g-4xcpu', q: '&app=1&nav=1&view=home', repeat: true },
].filter(s => !ONLY || s.name.includes(ONLY));

const body = JSON.stringify(statusFixture(GUESTS));
const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE fonts.googleapis.com, EXCLUDE fonts.gstatic.com'] });
const results = [];
const all = {};
for (let run = 0; run < RUNS; run++) for (const sc of SCENARIOS) {
  const P = PROFILES[sc.profile];
  const ctx = await browser.newContext({ viewport: P.viewport, deviceScaleFactor: P.deviceScaleFactor || 1, isMobile: !!P.isMobile, hasTouch: !!P.hasTouch, locale: 'he-IL', serviceWorkers: sc.sw ? 'allow' : 'block' });
  await ctx.addInitScript(INIT, [API_MS, body, COPY_OFF]);
  const url = BASE + '/dashboard.html?t=' + TOKEN + sc.q;
  if (sc.repeat || sc.sw) {   /* the first visit, unthrottled, in its own tab: fills the HTTP cache and localStorage (and installs the worker) */
    const p0 = await ctx.newPage();
    await p0.goto(url, { waitUntil: 'load' }); await p0.waitForFunction(() => window.__m && window.__m.apiGot && window.__m.rows, null, { timeout: 60000 });
    if (sc.sw) { await p0.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration('dashboard.html'); return !!(r && r.active); }, null, { timeout: 20000 }); await p0.waitForTimeout(1500); }
    await p0.waitForTimeout(500); await p0.close();
  }
  /* the measured visit is always a NEW tab: sessionStorage is empty, like opening the link or the home-screen app again */
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  const net = { n: 0, bytes: {}, total: 0 }; const types = new Map();
  cdp.on('Network.responseReceived', e => types.set(e.requestId, e.type));
  cdp.on('Network.loadingFinished', e => { const t = types.get(e.requestId) || 'Other'; net.n++; net.bytes[t] = (net.bytes[t] || 0) + e.encodedDataLength; net.total += e.encodedDataLength; });
  if (P.net) await cdp.send('Network.emulateNetworkConditions', P.net);
  if (P.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: P.cpu });
  await page.goto(sc.launch ? BASE + sc.launch : url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__m && window.__m.rows && window.__m.apiGot, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  const m = await page.evaluate(() => { const M = window.__m, n = performance.getEntriesByType('navigation')[0];
    const end = M.rows + 1000; const tbt = M.long.filter(l => l[0] >= M.fcp && l[0] < end).reduce((t, l) => t + Math.max(0, l[1] - 50), 0);
    const res = performance.getEntriesByType('resource');
    return { ttfb: n.responseStart, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, fcp: M.fcp, lcp: M.lcp, cls: M.cls, shifts: M.shifts, tbt, apiAsk: M.apiAsk, apiGot: M.apiGot, main: M.main, rows: M.rows,
      controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller), blocking: res.filter(r => r.renderBlockingStatus === 'blocking').map(r => r.name.replace(location.origin + '/', '').slice(0, 60)),
      domNodes: document.getElementsByTagName('*').length, rowsN: document.getElementById('rows').children.length }; });
  /* typing in the guest search: time from the input event to the next painted frame */
  const search = await page.evaluate(() => new Promise(res => { const i = document.getElementById('gsearch'); if (!i) return res(-1); const t = performance.now(); i.value = 'כה'; i.dispatchEvent(new Event('input', { bubbles: true })); requestAnimationFrame(() => setTimeout(() => res(performance.now() - t), 0)); }));
  const r1 = x => Math.round(x);
  const row = { scenario: sc.name, guests: GUESTS, api_ms: API_MS, ttfb: r1(m.ttfb), fcp: r1(m.fcp), lcp: r1(m.lcp), dcl: r1(m.dcl), data_asked: r1(m.apiAsk), data_answered: r1(m.apiGot), board_shown: r1(m.main), guest_rows: r1(m.rows), tbt: r1(m.tbt), cls: +m.cls.toFixed(3), search_ms: r1(search),
    requests: net.n, kb_total: +(net.total / 1024).toFixed(1), kb: Object.fromEntries(Object.entries(net.bytes).map(([k, v]) => [k, +(v / 1024).toFixed(1)])), blocking: m.blocking, dom_nodes: m.domNodes, rows_n: m.rowsN, sw: m.controlled, shifts: m.shifts.slice(0, 8) };
  (all[sc.name] = all[sc.name] || []).push(row);
  if (RUNS === 1) console.log(`${sc.name.padEnd(30)} ttfb ${row.ttfb} fcp ${row.fcp} lcp ${row.lcp} | data asked ${row.data_asked} answered ${row.data_answered} rows ${row.guest_rows} | tbt ${row.tbt} cls ${row.cls} search ${row.search_ms} | ${row.requests} req ${row.kb_total}KB sw=${row.sw}`);
  await ctx.close();
}
await browser.close(); server.close();
/* the median of every number over the runs (the machine's own noise is large under 4x CPU throttling) */
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
for (const [name, rows] of Object.entries(all)) {
  const row = { ...rows[0] }; for (const k of Object.keys(row)) if (typeof row[k] === 'number') row[k] = med(rows.map(r => r[k]));
  row.runs = rows.length; results.push(row);
  if (RUNS > 1) console.log(`${name.padEnd(30)} ttfb ${row.ttfb} fcp ${row.fcp} lcp ${row.lcp} | data asked ${row.data_asked} answered ${row.data_answered} rows ${row.guest_rows} | tbt ${row.tbt} cls ${row.cls} search ${row.search_ms} | ${row.requests} req ${row.kb_total}KB sw=${row.sw} (median of ${rows.length})`);
}
if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 1));
