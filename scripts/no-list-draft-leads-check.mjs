// node scripts/no-list-draft-leads-check.mjs [shots-dir]
// 29/12 the leads screen (next/leads.html): a lead whose phone has an open draft (start.html) shows the status
// "טיוטה · לא שולם" in its own colour, with the number of records typed and the last edit; the other leads keep their
// statuses. The harness is the one of scripts/leads-toolbar-check.mjs; every /api/ call is answered here.
// Pass condition: the last line reads "N passed, 0 failed". Fake names only; the screenshots carry a TEST label.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 300) + ']' : '')); };

const STATUSES = ['חדש', 'נשלח פרטים', 'לא ענה', 'שיחה חוזרת', 'סגר', 'לא רלוונטי'];
const COLORS = { status: { 'חדש': '#579BFC', 'נשלח פרטים': '#FDAB3D', 'לא ענה': '#E2445C', 'שיחה חוזרת': '#9D50DD', 'סגר': '#00C875', 'לא רלוונטי': '#C4C4C4' }, owner: { 'עובדת א': '#FF158A', 'עובד ב': '#0086C0' } };
const now = new Date().toISOString();
const mk = (id, name, phone, o = {}) => ({ id, item_id: id.slice(1), name, phone, phone_text: '', event: 'חתונה', guests: 300, visits: 2, stage: 'שלח טופס', package: '', price: null, source: 'fb / paid', ad: '', status: 'שיחה חוזרת', owner: 'עובדת א', dial: false, notes: '', next: '', touch_text: '', group: 'לידים', created_at: '2026-12-01T08:00:00Z', first_at: '2026-12-01', m_at: '2026-12-01T08:00:00Z', touch_at: '2026-12-01T08:00:00Z', email: '', client_token: '', ...o });
/* 4 fake leads: each filter has an answer that is not "all" */
const LEADS = [
  mk('m1', 'בדיקה אלף', '972500000001', { status: 'חדש', owner: 'עובדת א', source: 'fb / paid' }),
  mk('m2', 'דנה בדיקה', '972500000002', { status: 'טיוטה · לא שולם', owner: '', source: '', guests: 37, draft: { n: 37, typed: 38, at: new Date(Date.now() - 2 * 3600e3).toISOString(), state: 'draft' } }),
  mk('m3', 'בדיקה גימל', '972500000003', { status: 'לא ענה', owner: 'עובדת א', source: 'google / cpc' }),
  mk('m4', 'בדיקה דלת', '972500000004', { status: 'סגר', owner: '', source: 'fb / paid' }),
];
function answer(p) {
  const name = p.replace(/^\/api\//, '').split('?')[0];
  if (name === 'crm/leads/board') return { ok: true, monday: 'ok', items: LEADS, cursor: Date.now(), synced_at: now, statuses: STATUSES, owners: ['עובדת א', 'עובד ב'], colors: COLORS };
  if (name === 'crm/leads/changes') return { ok: true, monday: 'ok', cursor: Date.now(), synced_at: now, items: [], deleted: [] };
  if (name === 'leads-monday') return { ok: true, updates: [], labels: STATUSES.map((s, i) => ({ id: i, name: s, color: COLORS.status[s] })), rev: 'r1', palette: COLORS.status };
  if (name === 'leads') return { ok: true, leads: [] };
  if (name === 'team' && teamAns) return teamAns;
  return { ok: true };
}
let teamAns = null;   /* what /api/team says about the signed-in person (the tasks panel reads it and marks an admin) */
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme, ls = {}, meDelay = 0, at = '/next/leads.html') {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme });
  await cx.addInitScript(([sc, ls]) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); for (const k in ls) localStorage.setItem(k, ls[k]); } catch (e) {} }, [scheme, ls]);
  const page = await cx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errs.push('console: ' + m.text()); });   /* a failed load is counted below, by its address: only requests this check itself blocks (outside the machine) are let go */
  page.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url().slice(base.length)); });
  page.on('requestfailed', r => { if (r.url().startsWith(base)) errs.push('failed ' + r.url().slice(base.length)); });
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: H, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/auth/me') { if (meDelay) await new Promise(r => setTimeout(r, meDelay)); return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ ok: true, user: { email: 'tester@example.test', name: 'בודקת', role: 'staff', roles: ['sales'], acts: ['status_labels'], pages: 'all' } }) }); }
    if (u.pathname === '/api/admin/home') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(answer(c.p)) })) }) });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify(answer(u.pathname + u.search)) });
  });
  await page.goto(base + at);
  if (/leads\.html/.test(at)) await page.waitForSelector('#rows .lead[data-p]', { state: 'attached' }); await page.waitForTimeout(700);
  return { cx, page, errs };
}
const shot = async (page, name) => {
  if (!shots) return;
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'testLabel'; d.textContent = 'TEST · נתוני בדיקה, שמות בדויים'; d.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;background:#B00020;color:#fff;font:700 12px/1 system-ui;padding:6px 10px;border-radius:0 0 8px 0;pointer-events:none'; document.body.appendChild(d); });
  await page.screenshot({ path: path.join(shots, 'TEST-' + name + '.png') });
  await page.evaluate(() => document.getElementById('testLabel').remove());
};
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const { cx, page, errs } = await open({ width: w, height: h }, 'light');
  const row = await page.evaluate(() => { const r = document.querySelector('#rows .lead[data-p="m2"]'); if (!r) return null; const s = r.querySelector('select[data-f="status"], [data-f="status"]'); return { text: r.innerText.replace(/\s+/g, ' '), st: s ? (s.value || s.textContent) : '', bg: [...r.querySelectorAll('.stc, .mp')].map(e => getComputedStyle(e).backgroundColor).join(' ') }; });
  ok(!!row, w + ': the draft lead is on the leads screen');
  ok(row && /הוקלדו 37 רשומות/.test(row.text), w + ': the row shows the number of records typed', row && row.text.slice(0, 200));
  ok(row && /נערך/.test(row.text), w + ': the row shows the last edit', row && row.text.slice(0, 200));
  ok(row && /טיוטה · לא שולם/.test(row.st + ' ' + row.text), w + ': the status reads "טיוטה · לא שולם"', row && row.st);
  ok(row && /rgb\(226, 68, 92\)/.test(row.bg), w + ': the status has its own colour', row && row.bg);
  const other = await page.evaluate(() => ['m1', 'm3', 'm4'].map(id => { const r = document.querySelector('#rows .lead[data-p="' + id + '"]'); const s = r && r.querySelector('[data-f="status"]'); return s ? (s.value || s.textContent).trim() : ''; }).join('|'));
  ok(other === 'חדש|לא ענה|סגר', w + ': the other leads keep their statuses', other);
  ok(!errs.length, w + ': no script errors', errs.join(' | '));
  await shot(page, 'leads-draft-' + w);
  await cx.close();
}
await browser.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
