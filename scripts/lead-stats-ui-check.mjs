// node scripts/lead-stats-ui-check.mjs — the lead analytics page (next/leads-stats.html) in a real browser.
// A local server serves the site's own files; POST /api/lead-stats is answered by the REAL route (worker/lead-stats.js)
// over an in-memory KV with made-up leads, calls and timelines, so the page and the route are checked together.
// Nothing leaves the machine. Screenshots go to $SHOTS (optional). Needs Playwright (PW_PATH) and Chrome.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { handleLeadStats } from '../worker/lead-stats.js';
import { reconcileLeads, BOARD, MCOL } from '../worker/leads-sync.js';
import { logStatus, markSince } from '../worker/lead-status-log.js';
import { accessOf } from '../worker/crew.js';
import { makeStore } from '../worker/store.js';

const root = new URL('..', import.meta.url).pathname;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/json' };
const J = JSON.stringify, T = s => Date.parse(s), H = 3600e3, D = 24 * H, NOW = T('2026-12-05T10:00:00Z');
const WHO = { owner: 'richardtomskiy@gmail.com', manager: 'shalevdrix3@gmail.com', rep: 'dana@example.test' };
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); return { m,
  get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
  getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: meta.get(k) || null }),
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
const NAMES = ['דנה לדוגמה', 'יוסי לדוגמה', 'מיכל לדוגמה', 'אבי לדוגמה', 'נועם לדוגמה', 'שירה לדוגמה', 'רון לדוגמה', 'טל לדוגמה'], SRC = ['fb / paid', 'fb / paid', 'ig / paid', 'google / cpc', '', 'referral:rsvp', 'tiktok'];
const audit = {};
async function world(n = 120) {
  const st = kv({ ['user:' + WHO.owner]: J({ email: WHO.owner, name: 'ריצארד', role: 'owner', pages: 'all', active: true }), ['user:' + WHO.manager]: J({ email: WHO.manager, name: 'שלו', role: 'staff', pages: 'all', active: true }),
    ['user:' + WHO.rep]: J({ email: WHO.rep, name: 'דנה', role: 'staff', pages: ['sales'], active: true }), 'caller:972500000011': J({ name: 'דנה', email: WHO.rep, active: true }) });
  const env = { RATE: st, ADMIN_KEY: 'k', MONDAY_API_TOKEN: 't' }, items = [], after = [];
  for (let i = 0; i < n; i++) {
    const day = Math.floor(rnd() * 44), hour = pick([9, 10, 10, 11, 12, 13, 17, 19, 20, 20, 21, 21, 21, 22, 23, 2]);
    const at = T('2026-10-22T00:00:00Z') + day * D + (hour - 2) * H + Math.floor(rnd() * 50) * 60e3, r = rnd();
    const status = r < .22 ? 'סגר' : r < .42 ? 'לא רלוונטי' : r < .5 ? 'סגר במקום אחר' : pick(['חדש', 'לא ענה', 'שיחה חוזרת', 'נשלח פרטים']);
    const phone = '97250' + String(1000000 + i * 37), old = i % 15 === 0;
    items.push({ id: String(5000 + i), name: pick(NAMES) + ' ' + (i + 1), status, phone, source: pick(SRC), created_at: new Date(at).toISOString(), first: old ? new Date(at - 20 * D).toISOString().slice(0, 10) : '' });
    after.push({ id: String(5000 + i), phone, at, status, i });
  }
  const gql = async (e, q, v) => (/columns\(ids/.test(q) ? { boards: [{ columns: [] }] } : { boards: [{ items_page: { cursor: null, items: items.map(it => ({ id: it.id, name: it.name, state: 'active', created_at: it.created_at, updated_at: it.created_at, group: { id: 'g', title: 'פעילים' }, board: { id: BOARD },
    column_values: [{ id: MCOL.status, text: it.status, label: it.status, value: '{}' }, { id: MCOL.phone, text: it.phone, value: '{}' }, { id: MCOL.source, text: it.source, value: '""' }, { id: MCOL.first, text: it.first, value: '{}' }] })) } }] });
  await markSince(env, T('2026-11-20T08:00:00Z')); await reconcileLeads(env, { gql, now: NOW - 5 * 60e3 });
  const store = makeStore(env);
  for (const l of after) {
    const act = (kind, dir, t, meta) => store.appendActivity({ entity_type: 'lead', entity_id: 'L' + l.phone, kind, dir, text: 'x', at: new Date(t).toISOString(), meta });
    if (l.i % 4 !== 3) { await act('wa_out', 'out', l.at + (1 + Math.floor(rnd() * 30)) * 60e3); if (rnd() < .6) await act('wa_in', 'in', l.at + 2 * H); if (rnd() < .3) await act('wa_out', 'out', l.at + 3 * H); }
    const tries = Math.floor(rnd() * 4);
    for (let c = 0; c < tries; c++) { const t = l.at + (c + 1) * 5 * H + Math.floor(rnd() * H), k = new Date(t + 2 * H).toISOString().slice(0, 10).replace(/-/g, ''); if (t > NOW) continue; (audit[k] = audit[k] || []).push({ id: 'c' + t, kind: 'call', area: 'נועה', phone: l.phone, ts: t, data: { agent: 'נועה', call_id: 'c' + t, duration_s: rnd() < .5 ? 60 : 0, outcome: '', ...(c % 2 ? { kind: 'rep' } : {}) } }); }
    if (rnd() < .35) await act('reach', 'out', l.at + 7 * H, { state: 'sent' });
    const end = l.at + Math.floor((0.2 + rnd() * 9) * D);
    if (end > NOW) continue;
    if (l.status === 'סגר' && l.i % 3 !== 0) await store.upsert('leads', { id: 'L' + l.phone, phone: l.phone, status: 'closed', closed_at: new Date(end).toISOString() });
    else if (l.status !== 'סגר' && /רלוונטי|אחר/.test(l.status) && l.i % 2) await logStatus(env, l.id, 'לא ענה', l.status, { now: end, via: 'webhook' });
  }
  return { st, env };
}
const deps = { now: NOW, isAdmin: (env, k) => !!k && k === env.ADMIN_KEY, access: accessOf, store: env => makeStore(env), okJson: o => new Response(J(o), { status: 200 }), deny: (code, error) => new Response(J({ ok: false, error }), { status: code }),
  auditQueryEx: async (env, q) => ({ items: audit[q.from] || [], truncated: false, failed: 0 }) };
const INJECT = `<script>(function(){var q=new URLSearchParams(location.search),as=q.get('as');try{localStorage.clear();if(as)localStorage.setItem('ishur_calls_key','us.'+as);if(q.get('theme'))localStorage.setItem('ishur_theme',q.get('theme'));}catch(e){}})();</script>`;

let W = await world(); const bodies = [];
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname;
  const send = (code, type, body) => { r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); r.end(body); };
  if (q.method === 'POST' && p.startsWith('/api/')) {
    const chunks = []; for await (const c of q) chunks.push(c); let b = {}; try { b = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
    if (p !== '/api/lead-stats') return send(200, 'application/json', '{}');   /* the admin frame's own calls (who am I, the menu): not what is checked here */
    /* what authGate does on the real worker: a session becomes the admin key + x-ishur-user */
    const headers = { 'Content-Type': 'application/json' }, m = /^us\.(\w+)$/.exec(String(b.admin_key || ''));
    if (m && WHO[m[1]]) { headers['x-ishur-user'] = WHO[m[1]]; b.admin_key = 'k'; }
    bodies.push({ url: q.url, b });
    const res = await handleLeadStats(new Request('http://x/api/lead-stats', { method: 'POST', headers, body: J(b) }), W.env, '', deps);
    return send(res.status, 'application/json', await res.text());
  }
  if (p.startsWith('/api/')) return send(200, 'application/json', '{}');
  if (p === '/config.js') return send(200, MIME['.js'], fs.readFileSync(path.join(root, 'config.js'), 'utf8') + `\n;window.ISHUR_CONFIG.endpoint=function(k){return '/api/'+k;};`);
  const f = path.join(root, decodeURIComponent(p));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, 'text/plain', 'not found');
  if (p === '/next/leads-stats.html') return send(200, MIME['.html'], fs.readFileSync(f, 'utf8').replace('<head>', '<head>' + INJECT));
  send(200, MIME[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f));
});
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 400) + ']' : '')); };

const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let browser; try { browser = await chromium.launch({ channel: 'chrome' }); } catch { browser = await chromium.launch(); }
const shots = process.env.SHOTS || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
async function open(q, { w = 390, h = 844, dark = false } = {}) {
  const cx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 500 ? 2 : 1, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', colorScheme: dark ? 'dark' : 'light', hasTouch: w < 500 });
  await cx.route('**/*', route => (new URL(route.request().url()).origin === base ? route.continue() : route.abort()));
  const page = await cx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text()) && !(/403 \(Forbidden\)/.test(m.text()) && /as=rep/.test(q))) errs.push(m.text()); });   /* the rep's 403 is the answer being checked; Chrome prints every 4xx */
  page.on('response', r => { if (r.status() >= 400 && !(r.status() === 403 && /lead-stats/.test(r.url()))) errs.push(r.status() + ' ' + r.url()); });
  await page.goto(`${base}/next/leads-stats.html${q}`);
  return { cx, page, errs, shot: async name => { if (!shots) return;
    /* three pictures: the top of the screen as the device shows it, the whole page (cut at 5,000px: Chrome repeats a taller capture), and the table */
    await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: path.join(shots, name + '.png') });
    const hh = await page.evaluate(() => document.documentElement.scrollHeight); await page.screenshot({ path: path.join(shots, name + '-page.png'), fullPage: true, clip: { x: 0, y: 0, width: w, height: Math.min(hh, 5000) } });
    if (await page.evaluate(() => { const e = document.getElementById('q'); if (!e || !e.offsetParent) return false; e.scrollIntoView({ block: 'start' }); return true; })) await page.screenshot({ path: path.join(shots, name + '-table.png') });
    await page.evaluate(() => scrollTo(0, 0)); } };
}
const settled = page => page.waitForFunction(() => !document.getElementById('body').hidden && document.getElementById('busy').hidden && document.querySelectorAll('#rows tr').length > 0, null, { timeout: 30000 });
const noSide = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const wide = page => page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => { if (e.closest('.scroll')) return false; const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).slice(0, 6).map(e => e.tagName + '#' + e.id + '.' + e.className + ':' + Math.round(e.getBoundingClientRect().left) + '..' + Math.round(e.getBoundingClientRect().right)).join(' '));
/* do something that asks the server, and wait for the answer to THAT question to be on the screen */
async function asked(page, want, fn) {
  const hit = page.waitForResponse(r => { if (!/\/api\/lead-stats/.test(r.url())) return false; let b = {}; try { b = JSON.parse(r.request().postData()); } catch {} return Object.entries(want).every(([k, v]) => String(b[k] || '') === v); });
  await fn(); await hit; await page.waitForTimeout(150);
}
const leadsN = page => page.evaluate(() => Number(document.querySelector('#kpis .kpi .v').textContent.replace(/\D/g, '')));

console.log('the page, four ways');
for (const [name, o] of [['390-light', { w: 390 }], ['390-dark', { w: 390, dark: true }], ['1440-light', { w: 1440, h: 900 }], ['1440-dark', { w: 1440, h: 900, dark: true }]]) {
  W = await world(); for (const k of Object.keys(audit)) delete audit[k]; seed = 7; W = await world();
  const t = await open('?as=owner', o); await settled(t.page); await t.shot('lead-stats-' + name);
  const info = await t.page.evaluate(() => ({ kpis: document.querySelectorAll('#kpis .kpi').length, heat: document.querySelectorAll('table.heat').length, cells: document.querySelectorAll('#aHeat td').length, sum: [...document.querySelectorAll('#aHeat td')].reduce((s, td) => s + (Number(td.textContent) || 0), 0),
    dow: [...document.querySelectorAll('#aDow .brow b')].reduce((s, b) => s + Number(b.textContent), 0), rows: document.querySelectorAll('#rows tr').length, theme: document.documentElement.getAttribute('data-theme') || 'light', bg: getComputedStyle(document.body).backgroundColor,
    bad: /undefined|NaN|\[object/.test(document.getElementById('main').innerText), gap: document.getElementById('gap').textContent, radius: Math.max(...[...document.querySelectorAll('#main *')].map(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0)),
    small: [...document.querySelectorAll('#main button, #main input, #main select, #main a.back, #main .ic-seg label')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 40 && e.type !== 'radio').map(e => e.tagName + ':' + Math.round(e.getBoundingClientRect().height)) }));
  const total = await leadsN(t.page);
  ok(info.kpis === 9 && info.heat === 2 && info.cells === 168 && total === 120 && info.dow === 120 && info.sum > 0 && info.sum <= 120 && info.rows === 120 && !info.bad, name + ': cards, both heat grids (7×24), the weekday bars add up to the leads, a table row per lead', J(info));
  ok((o.dark ? info.theme === 'dark' && info.bg !== 'rgb(251, 250, 247)' : info.theme === 'light') && info.radius <= 8, name + ': theme follows the device, no corner over 8px', info.theme + ' ' + info.bg + ' r' + info.radius);
  ok(await noSide(t.page), name + ': no sideways page scroll', await wide(t.page));
  { const g = await t.page.evaluate(() => { const b = document.querySelector('.ibar'), m = document.getElementById('main').getBoundingClientRect(), r = b && getComputedStyle(b).display !== 'none' ? b.getBoundingClientRect() : null; return { rail: r ? [Math.round(r.left), Math.round(r.right)] : null, main: [Math.round(m.left), Math.round(m.right)], pad: getComputedStyle(document.body).paddingRight, media: matchMedia('screen and (min-width:769px)').matches }; });
    if (o.w >= 769) ok(g.rail && g.main[1] <= g.rail[0], name + ': the side rail does not cover the page', J(g)); }
  ok(!info.small.length, name + ': controls are at least 40px tall (44 with their frame)', info.small.join(','));
  ok(/אין תיעוד/.test(info.gap) && /20\.11\.26/.test(info.gap) && /22\.10\.26/.test(info.gap), name + ': the gap line says what is missing and since when', info.gap);
  ok(!t.errs.length, name + ': no console or network errors', t.errs.join(' | '));
  if (name === '390-light') {
    ok(await t.page.evaluate(() => { const s = document.querySelector('#tbl').parentElement; return s.scrollWidth > s.clientWidth && getComputedStyle(s).overflowX === 'auto'; }), '390: the table scrolls inside its own box');
    /* sorting: click = one way, click again = reversed */
    const col = async k => t.page.evaluate(k => { const i = [...document.querySelectorAll('#hd button')].findIndex(b => b.dataset.k === k); return [...document.querySelectorAll('#rows tr')].filter(tr => tr.children.length > 1).map(tr => tr.children[i].innerText.trim()); }, k);
    await t.page.click('#hd button[data-k=calls]'); const d1 = (await col('calls')).map(Number); await t.page.click('#hd button[data-k=calls]'); const d2 = (await col('calls')).map(Number);
    ok(d1.every((v, i) => !i || d1[i - 1] >= v) && d2.every((v, i) => !i || d2[i - 1] <= v) && d1[0] > d1[d1.length - 1], 'sorting by calls: most first, a second click reverses', d1.slice(0, 5) + ' / ' + d2.slice(0, 5));
    ok(await t.page.evaluate(() => document.querySelector('#hd th[aria-sort=ascending] button[data-k=calls]') !== null), 'the sorted header says its direction');
    for (const k of ['name', 'phone', 'at', 'sk', 'status', 'answered', 'reach', 'wa_in', 'wa_out', 'first_ms', 'dur_ms']) { await t.page.click(`#hd button[data-k=${k}]`); await t.page.click(`#hd button[data-k=${k}]`); }
    ok((await t.page.locator('#rows tr').count()) === 120 && !t.errs.length, 'every column sorts both ways without an error', t.errs.join(' | '));
    await t.page.click('#hd button[data-k=dur_ms]'); const last = await t.page.evaluate(() => document.querySelector('#rows tr:last-child').lastElementChild.innerText);
    ok(/פתוח|לא ידוע/.test(last), 'a lead with no value sorts to the bottom', last);
    /* search */
    await t.page.fill('#q', 'מיכל'); const names = await col('name'); ok(names.length > 0 && names.length < 120 && names.every(x => /מיכל/.test(x)), 'search by name narrows the table', names.length);
    await t.page.fill('#q', '050-100'); const ph = await col('phone'); ok(ph.length > 0 && ph.every(x => x.replace(/\D/g, '').includes('050100')), 'search by a phone typed with a dash', ph.join(','));
    await t.page.fill('#q', 'אין כזה בכלל'); ok(/אין ליד שמתאים לחיפוש/.test(await t.page.textContent('#rows')), 'search with no match: one calm line'); await t.page.fill('#q', '');
    /* the server filters */
    await t.page.fill('#from', '2026-11-01'); await t.page.dispatchEvent('#from', 'change'); await asked(t.page, { from: '2026-11-01', to: '2026-11-15' }, async () => { await t.page.fill('#to', '2026-11-15'); await t.page.dispatchEvent('#to', 'change'); });
    const inRange = await leadsN(t.page);
    const dates = (await col('at')).map(x => x.slice(0, 5)); ok(inRange > 0 && inRange < 120 && dates.length === inRange && dates.every(x => /^(0[1-9]|1[0-5])\.11$/.test(x)), 'a date range: only leads that came in between the two days', inRange + ' ' + dates.slice(0, 4));
    await asked(t.page, { outcome: 'won', to: '2026-11-15' }, () => t.page.check('#outc input[value=won]'));
    const st = await col('status'); ok(st.length > 0 && st.every(x => x === 'סגר'), '"סגרו": only closed leads, and "סגר במקום אחר" is not one of them', [...new Set(st)].join(','));
    await asked(t.page, { outcome: 'notwon' }, () => t.page.check('#outc input[value=notwon]'));
    ok((await leadsN(t.page)) + st.length === inRange, '"לא סגרו" + "סגרו" = everyone in the range');
    await asked(t.page, { outcome: '', to: '2026-11-15' }, () => t.page.check('#outc input[value=""]'));
    await asked(t.page, { source: 'מטא' }, () => t.page.selectOption('#src', 'מטא'));
    const sk = (await col('sk')).map(x => x.split('\n')[0]); ok(sk.length > 0 && sk.every(x => x === 'מטא') && (await t.page.inputValue('#src')) === 'מטא', 'a source: only that source, and the choice stays selected', [...new Set(sk)].join(','));
    await t.page.fill('#from', '2027-03-01'); await t.page.dispatchEvent('#from', 'change'); await asked(t.page, { from: '2027-03-01', to: '2027-03-02' }, async () => { await t.page.fill('#to', '2027-03-02'); await t.page.dispatchEvent('#to', 'change'); });
    await t.page.waitForSelector('#none:not([hidden])'); ok(/אין לידים שמתאימים לסינון/.test(await t.page.textContent('#none')) && !/NaN|undefined/.test(await t.page.innerText('#main')), 'an empty range: an empty state, dashes in the cards'); await t.shot('lead-stats-390-empty');
    ok(await noSide(t.page) && !t.errs.length && t.page.url() === `${base}/next/leads-stats.html?as=owner`, 'after all of it: no sideways scroll, no errors, nothing typed went into the address', t.errs.join(' | ') + ' ' + t.page.url());
  }
  await t.cx.close();
}
console.log('the first visit, who may see it, an empty board');
{ for (const k of Object.keys(audit)) delete audit[k]; seed = 7; W = await world();
  const t = await open('?as=manager'); await t.page.waitForFunction(() => !document.getElementById('busy').hidden || !document.getElementById('body').hidden); const sawBusy = await t.page.evaluate(() => /קוראים את ההיסטוריה/.test(document.getElementById('busy').textContent));
  await settled(t.page); ok(sawBusy && (await leadsN(t.page)) === 120 && !t.errs.length, 'manager, first visit: a progress line while the history is read, then the full screen', t.errs.join(' | '));
  ok(bodies.every(x => !/\?/.test(x.url)) && [...W.st.m.keys()].filter(k => k.startsWith('lstat:calls:')).length >= 2, 'every request is a POST with nothing in the address; the call days are kept for next time'); await t.cx.close(); }
{ const t = await open('?as=rep'); await t.page.waitForSelector('#gate:not([hidden])'); const txt = await t.page.innerText('body');
  ok(/לבעלים ולמנהלת בלבד/.test(txt) && !/לדוגמה|050-/.test(txt) && await t.page.evaluate(() => document.getElementById('main').hidden) && !t.errs.length, 'a rep: one calm line, no lead data on the page', t.errs.join(' | ')); await t.shot('lead-stats-390-rep'); await t.cx.close(); }
{ const t = await open(''); await t.page.waitForSelector('#gate:not([hidden])'); ok(/נדרשת כניסה/.test(await t.page.innerText('#gate')) && !t.errs.length, 'nobody signed in: the sign-in line'); await t.cx.close(); }
{ W = { env: { RATE: kv({ ['user:' + WHO.owner]: J({ email: WHO.owner, name: 'ריצארד', role: 'owner', pages: 'all', active: true }) }), ADMIN_KEY: 'k' } };
  const t = await open('?as=owner'); await t.page.waitForSelector('#none:not([hidden])'); ok(/הלוח עוד לא נקרא/.test(await t.page.textContent('#none')) && !t.errs.length, 'a board never read: says so, no error', t.errs.join(' | ')); await t.shot('lead-stats-390-noboard'); await t.cx.close(); }
{ const html = fs.readFileSync(path.join(root, 'next/leads.html'), 'utf8'); ok(/href="\/next\/leads-stats\.html"/.test(html), 'the leads page links to it'); }
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} passed`); process.exit(fail ? 1 : 0);
