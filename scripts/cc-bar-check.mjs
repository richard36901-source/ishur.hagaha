// node scripts/cc-bar-check.mjs [shots-dir]
// 24/12 the call-centre bar in the leads row (next/leads.html #ccBar, worker/cc.js) in a real browser; every /api/ call is answered here.
// Checks: hidden for a person who is not an agent; for an agent it shows the switch, the forward-to number (masked, read only) and the two
// clocks; a click posts {action:'avail', on:true} and the switch turns green; a second click turns it off; a refused change keeps the state;
// 44px touch target, radius <= 8px, no horizontal overflow on a phone, no script errors.
// Pass condition: the last line reads "N passed, 0 failed". Fake names only; the screenshots carry a TEST label.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 300) + ']' : '')); };
const now = new Date().toISOString();
const LEADS = [{ id: 'm1', item_id: '1', name: 'בדיקה אלף', phone: '972500000001', phone_text: '', event: 'חתונה', guests: 300, visits: 2, stage: '', package: '', price: null, source: 'fb / paid', ad: '', status: 'חדש', owner: '', created_at: now, first_at: now, updated_at: now, notes: 0 }];
const ME = on => ({ name: 'דנה בדיקה', phone: '052•••••11', on, since: on ? Date.now() - 600e3 : 0, in_hours: true,
  today: { connected_ms: 2 * 3600e3 + 10 * 60e3, talk_s: 34 * 60, calls: 5, paid_s: null }, month: { connected_ms: 31 * 3600e3 + 20 * 60e3, talk_s: 6 * 3600 + 120, calls: 61, paid_s: null }, margin_min: null });
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme, st) {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme });
  await cx.addInitScript(sc => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage(); const errs = []; const posts = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errs.push('console: ' + m.text()); });
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: H, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    const ans = p => {
      const name = p.replace(/^\/api\//, '').split('?')[0];
      if (name === 'crm/leads/board') return { ok: true, monday: 'ok', items: LEADS, cursor: Date.now(), synced_at: now, statuses: ['חדש'], owners: [], colors: { status: { 'חדש': '#579BFC' }, owner: {} } };
      if (name === 'crm/leads/changes') return { ok: true, monday: 'ok', cursor: Date.now(), synced_at: now, items: [], deleted: [] };
      if (name === 'leads-monday') return { ok: true, updates: [], labels: [{ id: 0, name: 'חדש', color: '#579BFC' }], rev: 'r1', palette: {} };
      if (name === 'leads') return { ok: true, leads: [] };
      return { ok: true };
    };
    if (u.pathname === '/api/cc') {
      posts.push(b);
      if (!st.agent) return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(b.action === 'me' ? { ok: true, me: null } : { ok: false, error: 'not-an-agent', he: 'אין לך מספר רשום במוקד.' }) });
      if (b.action === 'avail') { if (st.refuse) return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ ok: false, he: 'השינוי לא נשמר.' }) }); st.on = b.on === true; return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ ok: true, changed: true, me: ME(st.on) }) }); }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ ok: true, me: ME(st.on) }) });
    }
    if (u.pathname === '/api/auth/me') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ ok: true, user: { email: 'tester@example.test', name: 'בודקת', role: 'staff', roles: ['sales'], acts: [], pages: 'all' } }) });
    if (u.pathname === '/api/admin/home') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(ans(c.p)) })) }) });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(ans(u.pathname + u.search)) });
  });
  await page.goto(base + '/next/leads.html');
  await page.waitForSelector('#rows .lead[data-p]', { state: 'attached' }); await page.waitForTimeout(1300);
  return { cx, page, errs, posts };
}
const label = async (page, t) => page.evaluate(t => { const d = document.createElement('div'); d.textContent = t; d.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;background:#A8402F;color:#fff;font:700 12px sans-serif;padding:3px 8px'; document.body.appendChild(d); }, t);
const read = page => page.evaluate(() => { const b = document.getElementById('ccBar'), t = document.getElementById('ccTog'), cs = getComputedStyle(t), r = t.getBoundingClientRect();
  return { hidden: b.hidden, pressed: t.getAttribute('aria-pressed'), text: document.getElementById('ccTogT').textContent, num: document.getElementById('ccNum').textContent, time: document.getElementById('ccTime').textContent,
    h: Math.round(r.height), radius: parseFloat(cs.borderTopLeftRadius), bg: cs.backgroundColor, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, inputs: b.querySelectorAll('input,select,textarea').length }; });

{ const o = await open({ width: 1440, height: 900 }, 'light', { agent: false, on: false });
  const s = await read(o.page);
  ok(s.hidden === true, 'a person who is not an agent sees no bar', JSON.stringify(s));
  ok(o.posts.length >= 1 && o.posts[0].action === 'me', 'the page asks /api/cc who I am');
  ok(!o.errs.length, 'no script errors (not an agent)', o.errs.join(' | ')); await o.cx.close(); }

for (const [vw, scheme] of [[{ width: 1440, height: 900 }, 'light'], [{ width: 390, height: 844 }, 'light'], [{ width: 1440, height: 900 }, 'dark']]) {
  const tag = vw.width + '-' + scheme, st = { agent: true, on: false };
  const o = await open(vw, scheme, st);
  let s = await read(o.page);
  ok(s.hidden === false && s.pressed === 'false' && s.text === 'לא זמינה', tag + ': an agent sees the switch, off', JSON.stringify(s));
  ok(s.num === 'שיחות אל 052•••••11' && s.inputs === 0, tag + ': the forward-to number is shown masked and cannot be edited', s.num);
  ok(/היום 2:10 מחוברת/.test(s.time) && /0:34 בשיחה \(5\)/.test(s.time) && /החודש 31:20/.test(s.time) && /6:02 \(61\)/.test(s.time) && !/לתשלום/.test(s.time), tag + ': connected time and talk time, today and this month; no paid figure while no margin is set', s.time);
  ok(s.h >= 44 && s.radius <= 8, tag + ': 44px touch target, radius <= 8px', s.h + ' / ' + s.radius);
  ok(s.overflow <= 0, tag + ': no horizontal overflow', String(s.overflow));
  await o.page.click('#ccTog'); await o.page.waitForTimeout(400); s = await read(o.page);
  const p = o.posts.filter(x => x.action === 'avail');
  ok(p.length === 1 && p[0].on === true && p[0].admin_key === 'test-key', tag + ': a click posts avail on', JSON.stringify(p));
  ok(s.pressed === 'true' && s.text === 'זמינה', tag + ': the switch reads זמינה', JSON.stringify([s.pressed, s.text, s.bg]));
  if (shots) { await label(o.page, 'TEST · נתוני בדיקה'); await o.page.screenshot({ path: path.join(shots, 'cc-bar-' + tag + '-TEST.png') }); }
  st.refuse = true; await o.page.click('#ccTog'); await o.page.waitForTimeout(400); s = await read(o.page);
  ok(s.pressed === 'true', tag + ': a refused change leaves the switch as it was', s.pressed);
  st.refuse = false; await o.page.click('#ccTog'); await o.page.waitForTimeout(400); s = await read(o.page);
  ok(s.pressed === 'false' && s.text === 'לא זמינה', tag + ': a second click turns it off', JSON.stringify([s.pressed, s.text]));
  ok(!o.errs.length, tag + ': no script errors', o.errs.join(' | ')); await o.cx.close();
}
await browser.close(); server.close();
console.log(`\n${n - fail} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
