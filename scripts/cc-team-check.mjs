import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { fileURLToPath } from 'node:url'; const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise(res => server.listen(0, '127.0.0.1', res)); const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0; const ok = (c, name, x = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (x ? '  [' + String(x).slice(0, 200) + ']' : '')); };
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const st = { inbound: false, configured: true, calls: [{ id: 'in_abc', from: '052•••••67', name: 'ליד בדיקה', kind: 'lead', state: 'bridged', agent: 'דנה בדיקה', since: Date.now() - 180000, bridged_at: Date.now() - 120000 }] }; const posts = [], errs = [];
const cx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL' });
await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'test-key'); } catch (e) {} });
const page = await cx.newPage(); page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.accept());
await cx.route('**/*', async route => { const rq = route.request(), u = new URL(rq.url()); if (u.origin === base) return route.continue(); if (!u.pathname.startsWith('/api/')) return route.abort();
  const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' }; if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: H, body: '{}' });
  let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
  let out = { ok: true };
  if (u.pathname === '/api/cc') { posts.push(b); if (b.action === 'inbound') { st.inbound = b.on; out = { ok: true, changed: true, inbound: b.on }; } else if (b.action === 'margin') { st.margin_min = b.minutes === '' ? null : Number(b.minutes); out = { ok: true, changed: true, margin_min: st.margin_min }; } else if (b.action === 'listen') out = { ok: true, he: 'הטלפון שלך מצלצל.' }; else out = { ok: true, ...st }; }
  if (u.pathname === '/api/callers') out = { ok: true, month: '2026-12', me: null, callers: [], shifts: [], owners: {} };
  if (u.pathname === '/api/auth/me') out = { ok: true, user: { email: 't@example.test', name: 'בודק', role: 'owner', roles: ['admin'], pages: 'all' } };
  return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(out) }); });
await page.goto(base + '/next/team.html'); await page.waitForTimeout(1500);
const rd = () => page.evaluate(() => ({ hidden: document.getElementById('ccInBox').hidden, state: document.getElementById('ccInState').textContent, btn: document.getElementById('ccInBtn').textContent, btnHidden: document.getElementById('ccInBtn').hidden, live: document.getElementById('ccLive').textContent, listen: document.querySelectorAll('[data-listen]').length }));
let s = await rd();
ok(!s.hidden && s.state === 'כבוי' && s.btn === 'הפעלה' && !s.btnHidden, 'the incoming-calls card shows כבוי with an הפעלה button', JSON.stringify(s));
ok(/ליד בדיקה · דנה בדיקה/.test(s.live) && /בשיחה/.test(s.live) && s.listen === 1, 'a live call is listed with an האזנה button', s.live);
await page.click('[data-listen]'); await page.waitForTimeout(300);
ok(posts.some(p => p.action === 'listen' && p.id === 'in_abc'), 'האזנה posts listen with the call id');
await page.click('#ccInBtn'); await page.waitForTimeout(600);
const okBtn = await page.$('.ux-dlg button.ok, dialog[open] button.ok'); if (okBtn) { await okBtn.click(); await page.waitForTimeout(500); }
s = await rd();
ok(posts.some(p => p.action === 'inbound' && p.on === true) && s.state === 'פעיל' && s.btn === 'כיבוי', 'הפעלה posts inbound on and the card reads פעיל', JSON.stringify([s.state, s.btn, posts.map(p => p.action)]));
await page.fill('#ccPay', '2'); await page.click('#ccPayBtn'); await page.waitForTimeout(600);
const pay = await page.evaluate(() => document.getElementById('ccPayT').textContent);
ok(posts.some(p => p.action === 'margin' && p.minutes === '2') && /2 דק׳ לפני/.test(pay), 'the pay margin is saved and shown', pay);
ok(!errs.length, 'no script errors', errs.join(' | '));
if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'team-inbound-TEST.png') });
await browser.close(); server.close(); console.log(`\n${n - fail} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
