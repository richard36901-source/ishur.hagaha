#!/usr/bin/env node
/* board-speed: the cache worker's update flow in a real Chromium (the unit checks are in check.mjs).
     PW_PATH=…/playwright/index.mjs node scripts/board-speed/sw-live.mjs
   1. a second open is answered from the device copy (no wait for the network page);
   2. after the page changes on the server, an untouched board loads once more and is the new page in the same visit;
   3. a board that was touched is left alone, and is the new page on the next open;
   4. offline, the board still opens. Exit 0 only when every check passed. */
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { statusFixture, TOKEN } from './fixture.mjs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { chromium } = await import(process.env.PW_PATH || 'playwright');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
let rev = 1, htmlDelay = 0, down = false;
const server = http.createServer(async (req, res) => {
  if (down) { req.socket.destroy(); return; }
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); const f = join(ROOT, p);
  if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end('nf'); return; }
  let buf = readFileSync(f);
  if (p === '/dashboard.html') { if (htmlDelay) await new Promise(r => setTimeout(r, htmlDelay)); buf = Buffer.from(String(buf).replace('<head>', '<head><meta name="bs-rev" content="' + rev + '">')); res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'max-age=600', ETag: '"rev' + rev + '"' }); res.end(buf); return; }
  res.writeHead(200, { 'Content-Type': MIME[extname(f)] || 'application/octet-stream', 'Cache-Control': 'max-age=600', ETag: '"' + statSync(f).size + '"' }); res.end(buf);
});
await new Promise(r => server.listen(0, r));
const BASE = 'http://localhost:' + server.address().port, URL1 = BASE + '/dashboard.html?t=' + TOKEN;
let pass = 0, fail = 0; const ok = (c, m, d = '') => { c ? pass++ : fail++; console.log((c ? 'ok    ' : 'FAIL  ') + m + (d ? ' · ' + d : '')); };
const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const body = JSON.stringify(statusFixture(40));
await ctx.addInitScript(([B]) => { const f0 = window.fetch; window.fetch = function (u) { const s = String((u && u.url) || u); if (/\/api\//.test(s) && !/^http:\/\/localhost/.test(s)) return localStorage.getItem('bs_api_down') ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response(/\/api\/status(\?|$)/.test(s) ? B : (/\/api\/consent/.test(s) ? '{"ok":true}' : '{"ok":false}'), { status: 200, headers: { 'Content-Type': 'application/json' } })); return f0.apply(this, arguments); };
  try { localStorage.setItem('ishur_tour_dashboard', '1'); } catch (e) {} }, [body]);
const revOf = p => p.evaluate(() => (document.querySelector('meta[name="bs-rev"]') || {}).content || '');
const open = async () => { const p = await ctx.newPage(); let loads = 0; p.on('load', () => loads++); const t = Date.now(); await p.goto(URL1, { waitUntil: 'domcontentloaded' }); return { p, ms: Date.now() - t, loads: () => loads }; };

let o = await open();
await o.p.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration('dashboard.html'); return !!(r && r.active); }, null, { timeout: 20000 });
await o.p.waitForTimeout(800); await o.p.close();

htmlDelay = 1500;   /* the network page is slow: the copy must not wait for it */
o = await open(); await o.p.waitForSelector('#rows > *', { timeout: 15000 });
ok(await o.p.evaluate(() => !!navigator.serviceWorker.controller), 'second open is controlled by the worker');
ok(o.ms < 1000, 'second open is answered from the device copy, not the 1.5 s network page', o.ms + ' ms to DOMContentLoaded');
ok(await revOf(o.p) === '1', 'it is the stored page');
await o.p.waitForTimeout(2500); ok(await revOf(o.p) === '1' && o.loads() <= 1, 'an unchanged page is not loaded again', 'loads ' + o.loads());
await o.p.close(); htmlDelay = 0;

rev = 2;   /* a fix is published */
o = await open(); await o.p.waitForFunction(() => (document.querySelector('meta[name="bs-rev"]') || {}).content === '2', null, { timeout: 15000 }).catch(() => {});
ok(await revOf(o.p) === '2', 'an untouched board loads once more and is the new page in the same visit', 'rev ' + await revOf(o.p));
await o.p.waitForSelector('#rows > *', { timeout: 15000 }); await o.p.waitForTimeout(2500);
ok(await revOf(o.p) === '2' && await o.p.evaluate(() => document.getElementById('rows').children.length > 0), 'and stays there, with its data (no reload loop)');
await o.p.close();

rev = 3; htmlDelay = 600;   /* another fix, while the client is already using the board */
o = await open(); await o.p.mouse.click(200, 300); await o.p.waitForTimeout(3000);
ok(await revOf(o.p) === '2', 'a board that was touched is left alone', 'rev ' + await revOf(o.p));
await o.p.close(); htmlDelay = 0;
o = await open(); ok(await revOf(o.p) === '3', 'and is the new page on the next open', 'rev ' + await revOf(o.p)); await o.p.waitForSelector('#rows > *', { timeout: 15000 }); await o.p.waitForTimeout(500);
await o.p.evaluate(() => localStorage.setItem('bs_api_down', '1')); await o.p.close();

down = true;   /* no network at all */
o = await open().catch(e => ({ err: e }));
ok(!o.err && await revOf(o.p) === '3', 'offline: the board opens from the device copy', o.err ? String(o.err.message).split('\n')[0] : '');
if (!o.err) { await o.p.waitForSelector('#rows > *', { timeout: 8000 }).catch(() => {}); if (process.env.BS_DEBUG) console.log(await o.p.evaluate(() => ({ keys: Object.keys(localStorage), cfg: window.ISHUR_CONFIG && window.ISHUR_CONFIG.boardDeviceCopy, consent: window.IshurConsent && window.IshurConsent.state, main: document.getElementById('main').hidden }))); ok(await o.p.evaluate(() => document.getElementById('rows').children.length > 0), 'offline: with the last guest list'); const chip = await o.p.waitForSelector('#ishurAsOf', { timeout: 6000 }).then(e => e.textContent()).catch(() => ''); ok(/מעודכן ל-\d\d:\d\d/.test(chip), 'offline: the board says how old what it shows is', chip); }
await browser.close(); server.close();
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
