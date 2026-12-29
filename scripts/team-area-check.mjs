// node scripts/team-area-check.mjs [shots dir] — 29/12 the staff area end to end, in a real browser, nothing leaves the machine.
// A local server serves this checkout; the API is answered by the REAL routes (worker/recruit.js, worker/crew.js) over an
// in-memory KV with made-up people (fake names, fake phones). Covers: the jobs form for both roles, the recruiting area,
// the weekly link by phone, the week board, attendance, payroll, and the top bar's "צוות" row.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
import { crewRoute, crewDocRoute, ilEpoch, saveRepWeek, repWeekGrid, saveRepDefaults, formShifts } from '../worker/crew.js';
import { handleApply, handleCands, handleWeek } from '../worker/recruit.js';
import { rolesOf } from '../worker/roles.js';
import { okJson, deny, isAdmin } from '../worker/lib.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const SHOTS = process.argv[2] || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const J = JSON.stringify, NOW = ilEpoch('2027-01-13', '11:00');   /* a Wednesday */
const DANA = '972500000011', MAYA = '972500000012', NOA = '972500000013', HILA = '972500000021', SHIR = '972500000022', NEW_REP = '972500000031';
const WHO = { owner: 'richardtomskiy@gmail.com', manager: 'manager@example.test', rep: 'dana@example.test' };
function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); return { m,
  get: async (k, t) => { if (!m.has(k)) return null; const v = m.get(k); return t === 'json' ? JSON.parse(v) : v; }, put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
  getWithMetadata: async k => (m.has(k) ? { value: m.get(k), metadata: meta.get(k) || null } : { value: null, metadata: null }),
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
const store = kv({
  ['user:' + WHO.owner]: J({ email: WHO.owner, name: 'בעלים בדיקה', role: 'owner', pages: 'all', active: true }), ['user:' + WHO.manager]: J({ email: WHO.manager, name: 'מנהלת בדיקה', role: 'staff', pages: 'all', active: true }),
  ['user:' + WHO.rep]: J({ email: WHO.rep, name: 'דנה', role: 'staff', pages: ['sales'], active: true }),
  ['caller:' + DANA]: J({ name: 'דנה בדיקה', email: WHO.rep, active: true }), ['caller:' + MAYA]: J({ name: 'מאיה בדיקה', email: 'maya@example.test', active: true }), ['caller:' + NOA]: J({ name: 'נועה בדיקה', email: '', active: true }),
  ['staff:' + HILA]: J({ name: 'הילה בדיקה', role: 'hostess', g: 'f', sid: 'a'.repeat(24) }), ['staff:' + SHIR]: J({ name: 'שיר בדיקה', role: 'hostess', g: 'f', sid: 'b'.repeat(24) }), ['staff:' + NOA]: J({ name: 'נועה בדיקה', role: 'hostess', g: 'f', sid: 'c'.repeat(24) }),
  ['crewpay:' + DANA]: J({ mode: 'hour', rate: 50 }), ['crewpay:' + MAYA]: J({ mode: 'hour', rate: 50 }), ['hostpay:' + HILA]: J({ mode: 'event', rate: 450 }),
  ['crewavail:r' + DANA]: J({ weekly: {}, ex: { '2027-01-14': [{ from: '09:00', to: '17:00' }] } }), ['repweek:' + DANA]: J({ week: '2027-01-10', at: '2027-01-08T10:00:00.000Z', can: { '2027-01-14': ['m', 'n'] } }),
  ['crewavail:r' + MAYA]: J({ weekly: {}, ex: { '2027-01-14': 'off' } }),
  ['hostweek:' + HILA]: J({ week: '2027-01-10', at: '2027-01-08T10:00:00.000Z', can: ['2027-01-14'], off: [] }), ['hostunavail:' + SHIR]: J(['2027-01-14']),
  'crewshift:2027-01': J([{ id: '1'.repeat(12), pid: 'r' + DANA, date: '2027-01-13', from: '17:00', to: '21:00' }, { id: '2'.repeat(12), pid: 'r' + MAYA, date: '2027-01-12', from: '09:00', to: '13:00' }]),
  'hostessbook:dddddddd-0000': J({ date: '2027-01-14', n: 2, client: 'חתונת בדיקה' }),
  ['cctalk:' + DANA + ':2027-01-12']: J({ s: 6900, n: 23 }), ['cctalk:' + MAYA + ':2027-01-12']: J({ s: 600, n: 4 }),
});
const env = { RATE: store, ADMIN_KEY: 'k' };
const logShift = (day, hm, phone, mins) => { const tin = ilEpoch(day, hm); return store.put(`callshiftlog:2027-01:${phone}:${tin}`, '1', { metadata: { in: tin, out: tin + mins * 60000, by: 'x' } }); };
await logShift('2027-01-12', '10:00', DANA, 220); await logShift('2027-01-12', '09:00', MAYA, 180);
let actN = 0; const act = (day, hm, u, a, m) => store.put(`act:${day}:${ilEpoch(day, hm)}:${String(++actN).padStart(8, '0')}`, '1', { metadata: { u, a, p: '/api/leads-update', ...(m ? { m: 1 } : {}) } });
await act('2027-01-12', '10:05', WHO.rep, 'סימנה ליד "לא רלוונטי": ליד בדיקה', true); await act('2027-01-12', '10:20', WHO.rep, '/api/leads', false); await act('2027-01-12', '11:00', WHO.rep, 'עדכנה תשובת אורח: מגיעים 2', true);
const asCrew = b => crewRoute(new Request('http://x/api/crew', { method: 'POST', body: J({ admin_key: 'k', ...b }) }), env, '', { now: NOW });
await asCrew({ action: 'host-assign', pid: 'h' + HILA, tok8: 'aaaaaaaa', date: '2027-01-10', name: 'בר מצווה בדיקה', city: 'חולון', on: true });
await asCrew({ action: 'host-assign', pid: 'h' + SHIR, tok8: 'aaaaaaaa', date: '2027-01-10', name: 'בר מצווה בדיקה', city: 'חולון', on: true });
await store.put(`stafflog:2027-01-10:${ilEpoch('2027-01-10', '17:52')}:${HILA}`, '1', { metadata: { n: 'הילה בדיקה', k: 'arrive', t: '17:52', at: '17:52', x: 'דיווח עם צילום חי', tok: 'aaaaaaaa', ev: 'בר מצווה בדיקה', img: 1, lat: 32.01, lon: 34.77, acc: 14 } });
await store.put(`stafflog:2027-01-10:${ilEpoch('2027-01-10', '23:40')}:${HILA}`, '1', { metadata: { n: 'הילה בדיקה', k: 'leave', t: '23:30', at: '23:40', x: 'יצאתי ב 23:30', tok: 'aaaaaaaa', ev: 'בר מצווה בדיקה' } });
const EVENTS = [{ tok8: 'dddddddd', date: '2027-01-14', name: 'חתונת בדיקה', city: 'נתניה', time: '19:00', need: 2, assigned: [] }];

const sent = [];   /* anything a route tried to send */
const dC = { okJson, deny, isAdmin, rolesOf, now: () => NOW, repDefaults: saveRepDefaults }, dA = { okJson, deny, slackPost: async (_e, t) => { sent.push(t); }, now: () => NOW, repShifts: formShifts }, dW = { okJson, deny, now: () => NOW, repWeek: saveRepWeek, repGrid: repWeekGrid };
const INJECT = `<script>(function(){var q=new URLSearchParams(location.search),as=q.get('as');try{if(as){localStorage.setItem('ishur_calls_key','us.'+as);}}catch(e){}})();</script>`;
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'); let p = decodeURIComponent(u.pathname);
  const send = (code, type, body) => { r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); r.end(body); };
  if (q.method === 'POST' && p.startsWith('/api/')) {
    const chunks = []; for await (const c of q) chunks.push(c); const raw = Buffer.concat(chunks).toString('utf8'); let b = {}; try { b = JSON.parse(raw); } catch {}
    const headers = { 'Content-Type': 'application/json', 'cf-connecting-ip': '10.0.0.' + (1 + (Number(q.socket.remotePort) % 200)) }, m = /^us\.(\w+)$/.exec(String(b.admin_key || ''));
    if (m && WHO[m[1]]) { headers['x-ishur-user'] = WHO[m[1]]; b.admin_key = 'k'; }   /* what authGate does on the real worker */
    const rq = () => new Request('http://x' + p, { method: 'POST', headers, body: J(b) });
    let res = null;
    if (p === '/api/crew') res = await crewRoute(rq(), env, '', { now: NOW });
    else if (p === '/api/crew-doc') res = await crewDocRoute(rq(), env, '');
    else if (p === '/api/hostess-cands') res = await handleCands(rq(), env, '', dC);
    else if (p === '/api/hostess-apply') res = await handleApply(rq(), env, '', dA);
    else if (p === '/api/hostess-week') res = await handleWeek(rq(), env, '', dW);
    else if (p === '/api/journal-hostess') return send(200, 'application/json', J({ ok: true, events: EVENTS.map(e => ({ ...e, assigned: JSON.parse(store.m.get('hostassign:' + e.tok8) || '[]') })) }));
    else return send(200, 'application/json', J({ ok: false }));
    return send(res.status, 'application/json', await res.text());
  }
  if (p === '/api/auth/config') return send(200, 'application/json', J({ configured: false, enforce: false }));
  if (p === '/config.js') return send(200, MIME['.js'], fs.readFileSync(path.join(root, 'config.js'), 'utf8') + `\n;window.ISHUR_CONFIG.endpoint=function(k){return '/api/'+(k==='journalHostess'?'journal-hostess':k);};`);
  if (p === '/jobs') p = '/jobs.html'; if (p === '/week') p = '/week.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, 'text/plain', 'not found');
  if (/\.html$/.test(p)) return send(200, MIME['.html'], fs.readFileSync(f, 'utf8').replace('<head>', '<head>' + INJECT));
  send(200, MIME[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f));
});
await new Promise(res => server.listen(0, '127.0.0.1', res)); const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0; const ok = (c, name, x = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (x ? '  [' + String(x).slice(0, 260) + ']' : '')); };
const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const errs = [];
async function open(url, { w = 390, h = 844, dark = false } = {}) {
  const cx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', colorScheme: dark ? 'dark' : 'light' });
  await cx.route('**/*', route => (new URL(route.request().url()).origin === base ? route.continue() : route.abort()));
  const page = await cx.newPage(); page.on('pageerror', e => errs.push(url + ': ' + e)); page.setDefaultTimeout(12000);
  await page.clock.install({ time: new Date(NOW) }); await page.goto(base + url);
  return { cx, page, shot: async name => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}-${w}x${h}${dark ? '-dark' : ''}-TEST.png`), fullPage: true }); } };
}
const narrow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const part = async (name, fn) => { console.log(name); try { await fn(); } catch (e) { ok(false, name + ': ran to the end', String(e && e.stack || e).replace(/\s+/g, ' ').slice(0, 250)); } };
const txt = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);

await part('1 · recruiting for both roles', async () => {
  let t = await open('/jobs'); await t.page.waitForSelector('#job');
  ok((await t.page.locator('#job input[name=job]').count()) === 3 && /דיילת באירועים/.test(await txt(t.page, '#job')) && /מוקדנית טלפונית/.test(await txt(t.page, '#job')) && /שניהם/.test(await txt(t.page, '#job')), 'the form: one first choice, three answers', await txt(t.page, '#job'));
  ok(/1 מתוך 4/.test(await txt(t.page, '#n')), 'the form is still four screens');
  ok(await narrow(t.page) && await t.page.evaluate(() => [...document.querySelectorAll('#job label')].every(l => l.getBoundingClientRect().height >= 44)), 'the choice: 44px targets, no sideways scroll at 390');
  await t.shot('1-jobs-choice');
  await t.page.click('#job input[value=rep]', { force: true }); await t.page.fill('#name', 'רוני בדיקה'); await t.page.click('[data-step=name] .go');
  await t.page.fill('#phone', '050-0000031'); await t.page.click('[data-step=phone] .go'); await t.page.waitForSelector('[data-step=areas].on');
  await t.page.click('[data-step=areas] .go'); await t.page.waitForSelector('[data-step=off].on'); await t.page.click('#wk button[data-w="0"][data-s=m]'); await t.page.click('#send'); await t.page.waitForSelector('[data-step=done].on');
  const rec = JSON.parse(store.m.get('hcand:' + NEW_REP) || '{}'); ok(rec.status === 'new' && J(rec.roles) === '["rep"]', 'an agent applies without areas or a car; her role is stored', J(rec.roles));
  ok(!store.m.get('caller:' + NEW_REP) && !store.m.get('staff:' + NEW_REP), 'an applicant is on no list yet'); await t.cx.close();
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    t = await open('/next/recruits.html?as=owner', { w, h }); await t.page.waitForSelector(w === 390 ? '.r' : '#seg');
    ok(/גיוס/.test(await t.page.title()) && (await txt(t.page, 'h1')).trim() === 'גיוס', `recruiting ${w}: the screen is named "גיוס"`);
    ok(await narrow(t.page), `recruiting ${w}: no sideways scroll`);
    if (w === 390) {
      ok(/רוני בדיקה/.test(await txt(t.page, '#list')) && /מוקדנית/.test(await txt(t.page, '.r .jb')), 'the applicant shows with her role chip');
      await t.page.selectOption('#job', 'hostess'); ok(!/רוני בדיקה/.test(await txt(t.page, '#list')), 'the role filter hides an agent under "דיילות"');
      await t.page.selectOption('#job', 'rep'); ok(/רוני בדיקה/.test(await txt(t.page, '#list')), 'and shows her under "מוקדניות"'); await t.shot('1-recruits-applicants');
      const before = sent.length, card = `.r[data-phone="${NEW_REP}"]`; let dialogs = 0; t.page.on('dialog', d => { dialogs++; d.dismiss(); });
      ok(/סימון כגויסה/.test(await txt(t.page, card + ' [data-hire]')) && await t.page.evaluate(s => document.querySelector(s).getBoundingClientRect().height >= 44, card + ' [data-hire]'), 'every candidate card has one clear button "סימון כגויסה"');
      await t.page.click(card + ' [data-hire]'); await t.page.waitForSelector(card + ' .hire.done');
      let c = JSON.parse(store.m.get('caller:' + NEW_REP) || 'null');
      ok(/עברה לצוות/.test(await txt(t.page, card + ' .hire.done')) && /ביטול/.test(await txt(t.page, card + ' [data-unhire]')) && !dialogs, 'one tap: a short line "עברה לצוות" with "ביטול", no browser dialog'); await t.shot('1-recruits-hired');
      ok(JSON.parse(store.m.get('hcand:' + NEW_REP)).status === 'active' && c && c.name === 'רוני בדיקה' && c.active === true && c.email === '' && !store.m.get('staff:' + NEW_REP), 'the button enrolls an agent as a caller: name, active, no email, not a hostess', J(c));
      await t.page.click(card + ' [data-unhire]'); await t.page.waitForSelector(card + ' [data-hire]'); ok(JSON.parse(store.m.get('hcand:' + NEW_REP)).status === 'new' && !store.m.get('caller:' + NEW_REP) && !/ברשימת המוקד/.test(await txt(t.page, card)), '"ביטול" puts her back in the stage she was in and takes her off the agent list');
      await t.page.click(card + ' [data-hire]'); await t.page.waitForSelector(card + ' .hire.done'); await t.page.click(card + ' [data-more]'); ok(await t.page.locator(card + ' [data-unhire]').count() === 1, 'opening her details inside the six seconds keeps the card and its "ביטול"'); await t.page.click(card + ' [data-unhire]'); await t.page.waitForSelector(card + ' [data-hire]'); await t.page.click(card + ' [data-more]');
      await t.page.click(card + ' [data-hire]'); await t.page.waitForSelector(card + ' .hire.done'); await t.page.clock.runFor(6500); await t.page.waitForFunction(s => !document.querySelector(s), card);
      ok(/הצוות שלנו · 6/.test(await txt(t.page, '#seg')), 'after a few seconds she leaves the applicants and is counted in the team', await txt(t.page, '#seg'));
      await t.page.click('[data-seg=team]'); await t.page.waitForSelector(card + ' [data-back]'); ok(/החזרה למועמדות/.test(await txt(t.page, card + ' [data-back]')) && !(await t.page.locator(`.r[data-phone="${DANA}"] [data-back]`).count()), 'one already recruited has a quiet "החזרה למועמדות"; one who never filled the form has none'); await t.shot('1-recruits-team');
      await t.page.click(card + ' [data-back]'); await t.page.waitForFunction(s => !document.querySelector(s), card); ok(JSON.parse(store.m.get('hcand:' + NEW_REP)).status === 'fit' && !!store.m.get('caller:' + NEW_REP), '"החזרה למועמדות" moves her back to the candidates; she stays on the agent list (the owner removes her there)');
      await t.page.click('[data-seg=cands]'); await t.page.click('[data-tab=""]'); await t.page.waitForSelector(card + ' [data-hire]'); await t.page.click(card + ' [data-hire]'); await t.page.waitForSelector(card + ' .hire.done');
      /* both roles: the same button enrolls her to both lists */
      const b4 = sent.length;
      await handleApply(new Request('http://x/api/hostess-apply', { method: 'POST', headers: { 'cf-connecting-ip': '10.9.9.9' }, body: J({ roles: ['hostess', 'rep'], name: 'טל בדיקה', phone: '050-0000032', areas: ['מרכז'], car: true }) }), env, '', dA);
      const applied = sent.length - b4;   /* her application tells the team; that is not the enrolling */
      const t2 = await open('/next/recruits.html?as=owner', { w, h }); await t2.page.waitForSelector('.r[data-phone="972500000032"] [data-hire]'); t.page = t2.page; await t.page.click('.r[data-phone="972500000032"] [data-hire]'); await t.page.waitForSelector('.r[data-phone="972500000032"] .hire.done');
      ok(!!store.m.get('caller:972500000032') && JSON.parse(store.m.get('staff:972500000032') || '{}').role === 'hostess', 'applied for both: the button enrolls her as a hostess and as an agent');
      ok(sent.length === before + applied, 'enrolling sends nothing', J(sent.slice(before)).slice(0, 200));
    }
    await t.shot('1-recruits'); await t.cx.close();
  }
});

await part('2 · the weekly link by phone', async () => {
  let t = await open('/week'); await t.page.waitForSelector('#who:not([hidden])'); await t.page.fill('#phone', '050-0000011'); await t.page.click('#next'); await t.page.waitForSelector('#f:not([hidden]) .s');
  ok(/היי דנה/.test(await txt(t.page, '#hi')) && /מוקדנית/.test(await txt(t.page, '#roles')) && await t.page.isHidden('#hostPart'), 'an agent: her first name, her role, shifts only');
  const rows = await t.page.$$eval('.rd', a => a.map(r => r.querySelectorAll('.s').length)); ok(rows.join() === '3,3,3,3,3,1', 'three shifts a day, Friday the morning only, no Saturday (the real route decides)', rows.join());
  await t.page.click('.s[data-d="2027-01-18"][data-s="m"]'); await t.page.click('.s[data-d="2027-01-18"][data-s="n"]'); await t.shot('2-week-agent'); await t.page.click('#send'); await t.page.waitForSelector('#done:not([hidden])');
  const av = JSON.parse(store.m.get('crewavail:r' + DANA)); ok(J(av.ex['2027-01-18']) === J([{ from: '09:00', to: '17:00' }]) && av.ex['2027-01-19'] === 'off' && J(av.ex['2027-01-14']) === J([{ from: '09:00', to: '17:00' }]), 'her answer is stored where the planner reads it; this week is untouched', J(av.ex));
  ok(JSON.parse(store.m.get('repweek:' + DANA)).can['2027-01-18'].join() === 'm,n', 'and the team sees what she answered'); await t.cx.close();
  t = await open('/week', { w: 1440, h: 900 }); await t.page.fill('#phone', '050-0000013'); await t.page.click('#next'); await t.page.waitForSelector('#f:not([hidden]) .s');
  ok(await t.page.isVisible('#hostPart') && await t.page.isVisible('#repPart') && /היי נועה/.test(await txt(t.page, '#hi')), 'both roles: both parts'); await t.shot('2-week-both'); await t.cx.close();
  t = await open('/week'); await t.page.fill('#phone', '050-0000099'); await t.page.click('#next'); await t.page.waitForSelector('#done:not([hidden])');
  ok(/הזמינות נרשמה/.test(await txt(t.page, '#done')) && !/לא מופיע|לא מזוהה|שגיאה/.test(await txt(t.page, 'main')), 'an unknown number: the same thanks screen, no hint'); await t.shot('2-week-unknown'); await t.cx.close();
});

await part('3 · the week board', async () => {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const t = await open('/next/crew.html?as=manager#calendar', { w, h }), box = w >= 800 ? '.bd.wide' : '.bd.narrow';
    await t.page.waitForSelector(box + ' .bc'); await t.page.waitForFunction(() => /חתונת בדיקה/.test(document.querySelector('#view').innerText));
    ok(await t.page.isVisible(box) && await t.page.isHidden(w >= 800 ? '.bd.narrow' : '.bd.wide') && (await t.page.locator(box + ' .bc').count()) === 28, `board ${w}: 7 days × (3 shifts + events)`);
    ok(await narrow(t.page), `board ${w}: no sideways scroll`);
    const cell = (d, r) => `${box} .bc[data-date="${d}"][data-row="${r}"]`;
    if (w >= 800) { const heads = await t.page.$$eval('.bd.wide thead th b', a => a.map(x => x.textContent)); ok(heads.join('') === 'א׳ב׳ג׳ד׳ה׳ו׳ש׳' && (await t.page.$$eval('.bd.wide tbody th b', a => a.map(x => x.textContent))).join('|') === 'בוקר|צהריים|ערב|אירועים', 'board: columns Sunday to Saturday, rows morning / noon / evening / events', heads.join(''));
      const x = await t.page.$$eval('.bd.wide thead th', a => a.slice(1).map(e => e.getBoundingClientRect().x)); ok(x[0] > x[6], 'board: right to left, Sunday on the right'); }
    ok(/דנה/.test(await txt(t.page, cell('2027-01-13', 'e') + ' .bn')), 'board: an assigned agent is in her cell');
    if (w >= 800) ok(/דנה/.test(await txt(t.page, cell('2027-01-14', 'm') + ' .ba')) && !/מאיה/.test(await txt(t.page, cell('2027-01-14', 'm'))), 'board: lighter, who said she can; who said she cannot is not offered');
    ok(/סגור/.test(await txt(t.page, cell('2027-01-16', 'm'))) && /סגור/.test(await txt(t.page, cell('2027-01-15', 'e'))) && await t.page.isDisabled(cell('2027-01-16', 'm')), 'board: Saturday and Friday afternoon are closed');
    if (w < 800) ok(/דנה/.test(await txt(t.page, cell('2027-01-14', 'm') + ' .bn')) && /הילה/.test(await txt(t.page, cell('2027-01-14', 'ev') + ' .bn')), 'board 390: what was assigned on the wide board shows on the phone board');
    else ok(/חתונת בדיקה/.test(await txt(t.page, cell('2027-01-14', 'ev'))) && /חסרות 2|חסרה/.test(await txt(t.page, cell('2027-01-14', 'ev'))) && /הילה/.test(await txt(t.page, cell('2027-01-14', 'ev') + ' .ba')), 'board: the event row shows the event, what is missing, and who said she can', await txt(t.page, cell('2027-01-14', 'ev')));
    await t.shot('3-board');
    if (w >= 800) {
      await t.page.click(cell('2027-01-14', 'm')); await t.page.waitForSelector('#cellCard');
      const card = await txt(t.page, '#cellCard'); ok(/סימנה שיכולה/.test(card) && /סימנה שהיא לא זמינה/.test(card) && await t.page.isDisabled('#cellCard .prow.no button'), 'cell: pick from who is available; who is not is shown disabled with the reason');
      await t.shot('3-board-pick');
      await t.page.click(`#cellCard [data-act=cell-rep-on][data-pid="r${DANA}"]`); await t.page.waitForFunction(c => /דנה/.test((document.querySelector(c + ' .bn') || {}).textContent || ''), cell('2027-01-14', 'm'));
      ok(JSON.parse(store.m.get('crewshift:2027-01')).some(s => s.pid === 'r' + DANA && s.date === '2027-01-14' && s.from === '09:00' && s.to === '13:00'), 'cell: the agent is saved through the existing shift writer (crewshift:)');
      await t.page.click(cell('2027-01-14', 'ev')); await t.page.waitForSelector('#cellCard [data-act=cell-host-on]');
      ok(await t.page.isDisabled('#cellCard .prow.no button') && /סימנה שהיא לא זמינה/.test(await txt(t.page, '#cellCard')), 'event cell: an unavailable hostess is disabled with the reason');
      await t.page.click(`#cellCard [data-act=cell-host-on][data-pid="h${HILA}"]`); await t.page.waitForFunction(c => /הילה/.test((document.querySelector(c + ' .bn') || {}).textContent || ''), cell('2027-01-14', 'ev'));
      ok(JSON.parse(store.m.get('hostassign:dddddddd') || '[]').includes(HILA) && !!store.m.get('hostshift:dddddddd:' + HILA), 'event cell: the hostess is saved through hostassign: and her pay shift exists');
      await t.shot('3-board-assigned');
      await t.page.evaluate(() => scrollTo(0, 0)); /* the open pick panel scrolled the page; the sticky bar would cover the switch */ await t.page.click('label:has(input[name=calMode][value=month])'); await t.page.waitForSelector('.grid .cell'); await t.page.waitForSelector('.mev .mrow');
      ok((await t.page.locator('.grid .cell').count()) === 42 && /חתונת בדיקה/.test(await txt(t.page, '.mev')) && /הילה/.test(await txt(t.page, '.mev')), 'month: the grid is kept, and the hostess events are listed with names', await txt(t.page, '.mev')); await t.shot('3-month');
      await t.page.click('label:has(input[name=calMode][value=week])'); await t.page.waitForSelector('[data-day] [data-act=shift-open]'); ok(/#calendar:list/.test(t.page.url()), 'the list by day is one tap away (#calendar:list)');
    }
    await t.cx.close();
  }
  const t = await open('/crew.html?as=rep#calendar'); await t.page.waitForSelector('#view h1'); ok(!(await t.page.locator('.bd').count()) && /היי דנה/.test(await txt(t.page, '#view')), 'an agent cannot open the board'); await t.cx.close();
});

await part('4 · attendance', async () => {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const t = await open('/next/crew.html?as=manager#attend', { w, h }); await t.page.waitForSelector('.att');
    const dana = `details.att[data-person="r${DANA}"]`, maya = `details.att[data-person="r${MAYA}"]`;
    await t.page.click(dana + ' > summary'); await t.page.click(maya + ' > summary');
    const line = (await txt(t.page, dana + ' .att-line')).replace(/\s+/g, ' ');
    ok(/הייתה זמינה 3:40 שעות · בשיחות 1:55 · 23 שיחות · 3 פעולות/.test(line), `attendance ${w}: the agent's day in one plain line`, line);
    ok((await t.page.locator(dana + ' .att-bar i').count()) === 1 && !(await t.page.locator(dana + ' .att-low').count()), 'a simple bar; no red note when she talked enough');
    ok(/רוב המשמרת בלי שיחות/.test(await txt(t.page, maya)), 'the red note when talk is under a quarter of a shift longer than an hour');
    await t.page.click(dana + ' .att-log > summary'); const log = await txt(t.page, dana + ' .att-log');
    ok(/סימנה ליד/.test(log) && /עדכנה תשובת אורח/.test(log) && !/\/api\/|\{|"/.test(log.replace(/"לא רלוונטי"/, '')), 'the actions are worded; no route name, no JSON', log.replace(/\s+/g, ' '));
    const hila = `.att[data-person="h${HILA}"]`, hl = (await txt(t.page, hila)).replace(/\s+/g, ' ');
    ok(/הגיעה 17:52/.test(hl) && /אישרה מיקום כן/.test(hl) && /עזבה 23:30/.test(hl) && (await t.page.locator(hila + ' a[href*="/api/staff-photo?"]').count()) === 1, 'a hostess: arrival, location yes, leave time, the photo link', hl);
    ok(!/32\.01/.test(await t.page.evaluate(s => [...document.querySelectorAll(s + ' .att-dl')].map(e => e.innerText).join(' '), hila)) && !(await t.page.locator(hila + ' details.att-log[open]').count()), 'coordinates only inside the closed "פרטים טכניים" drawer');
    ok(/לא דיווחה הגעה/.test(await txt(t.page, `.att[data-person="h${SHIR}"]`)), 'a hostess who reported nothing is said so');
    ok(await narrow(t.page), `attendance ${w}: no sideways scroll`); await t.shot('4-attendance'); await t.cx.close();
  }
  const t = await open('/crew.html?as=rep#attend'); await t.page.waitForSelector('#view h1'); ok(!(await t.page.locator('.att').count()), 'an agent cannot open attendance'); await t.cx.close();
});

await part('5 · payroll', async () => {
  let t = await open('/next/crew.html?as=manager#hours'); await t.page.waitForSelector('details[data-person]');
  ok(!/₪/.test(await txt(t.page, '#view')) && !(await t.page.locator('.paybox [data-act=paid-open]').count()), 'the manager (pay switch off): no amount, no "paid" button'); await t.cx.close();
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    t = await open('/next/crew.html?as=owner#hours', { w, h }); const d = `details[data-person="r${DANA}"]`; await t.page.waitForSelector(d);
    await t.page.click(d + ' > summary');
    if (w === 390) {
      ok(/מוקדנית/.test(await txt(t.page, d + ' .p-chips')) && /דיילת/.test(await txt(t.page, `details[data-person="r${NOA}"] .p-chips`)), 'role chips: one who is both shows both');
      const p3 = (await txt(t.page, d + ' .pay3')).replace(/\s+/g, ' '); ok(/מגיע לה ₪184/.test(p3) && /שולם ₪0/.test(p3) && /פתוח ₪184/.test(p3), 'owed / paid / open for the month', p3);
      await t.page.click(d + ' [data-act=paid-open]'); await t.page.selectOption(d + ' .pmth', 'bit'); await t.page.fill(d + ' .pref', 'אסמכתה 4471'); await t.shot('5-payroll-form');
      await t.page.click(d + ' [data-act=paid-save]'); await t.page.waitForSelector(d + ' .paid-line');
      const rec = JSON.parse(store.m.get('crewpaid:r' + DANA + ':2027-01') || '{}'); ok(rec.method === 'bit' && rec.ref === 'אסמכתה 4471' && rec.date === '2027-01-13' && rec.amount === 183.5, 'marked paid: date, method, reference and the amount are stored', J(rec));
      const after = (await txt(t.page, d)).replace(/\s+/g, ' '); ok(/ביט/.test(after) && /אסמכתה 4471/.test(after) && /פתוח ₪0/.test(after) && /שולם/.test(await txt(t.page, d + ' .paychip')), 'the row shows it paid, how, and nothing open', after.slice(0, 200));
    }
    ok(await narrow(t.page), `payroll ${w}: no sideways scroll`); await t.shot('5-payroll'); await t.cx.close();
  }
});

await part('8 · the form: availability by the role', async () => {
  const fill = async (job, name, phone) => { const t = await open('/jobs'); await t.page.waitForSelector('#job'); await t.page.click(`#job input[value=${job}]`, { force: true }); await t.page.fill('#name', name); await t.page.click('[data-step=name] .go');
    await t.page.fill('#phone', phone); await t.page.click('[data-step=phone] .go'); await t.page.waitForSelector('[data-step=areas].on');
    if (job !== 'rep') { await t.page.click('#areas input[value="מרכז"]', { force: true }); await t.page.click('#car input[value=yes]', { force: true }); }
    await t.page.click('[data-step=areas] .go'); await t.page.waitForSelector('[data-step=off].on'); await t.page.waitForTimeout(500);
    ok(await t.page.evaluate(() => document.querySelector('#note').getBoundingClientRect().height >= 44), `${job}: the note field keeps its height`); return t; };
  const vis = (t, s) => t.page.evaluate(q => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0; }, s);
  const big = (t, s) => t.page.evaluate(q => [...document.querySelectorAll(q)].filter(e => e.getClientRects().length).every(e => e.getBoundingClientRect().height >= 44), s);
  /* a hostess: as before */
  let t = await fill('hostess', 'גלי בדיקה', '050-0000051');
  ok(await vis(t, '#cal') && !(await vis(t, '#wk')) && !(await vis(t, '#hostT')) && /4 מתוך 4/.test(await txt(t.page, '#n')) && /לוחצים על תאריך שאת לא יכולה/.test(await txt(t.page, '#offSub')), 'hostess: the date cubes as before, no shifts grid, screen 4 of 4');
  await t.page.click('#cal button[data-d="2027-01-14"]'); ok(!(await vis(t, '#pick3')) && await t.page.getAttribute('#cal button[data-d="2027-01-14"]', 'aria-pressed') === 'true', 'hostess: one tap marks the date, no extra question'); await t.page.waitForTimeout(500); await t.shot('8-jobs-hostess');
  await t.page.click('#send'); await t.page.waitForSelector('[data-step=done].on'); let rec = JSON.parse(store.m.get('hcand:972500000051'));
  ok(J(rec.off) === '["2027-01-14"]' && rec.rep_days === undefined && rec.off_parts === undefined, 'hostess: her dates are stored, nothing else', J([rec.off, rec.rep_days])); await t.cx.close();
  /* an agent: shifts per weekday */
  t = await fill('rep', 'ליה בדיקה', '050-0000052');
  ok(await vis(t, '#wk') && !(await vis(t, '#cal')) && /מתי אפשר לעבוד בטלפון/.test(await txt(t.page, '#offH')) && /4 מתוך 4/.test(await txt(t.page, '#n')), 'agent: shifts per weekday, no event dates, screen 4 of 4');
  const head = (await txt(t.page, '#wk')).replace(/\s+/g, ' '); ok(/בוקר\s*9–13/.test(head) && /צהריים\s*13–17/.test(head) && /ערב\s*17–21/.test(head) && /כל היום/.test(head), 'agent: the three shifts with their hours, and "כל היום"', head.slice(0, 80));
  ok((await t.page.locator('#wk .dn').allTextContents()).join('') === 'א׳ב׳ג׳ד׳ה׳ו׳' && (await t.page.locator('#wk button[data-w="5"]').count()) === 1 && (await t.page.locator('#wk button[data-s]').count()) === 16, 'agent: Sunday to Thursday, Friday the morning only, no Saturday');
  await t.page.click('#send'); ok(/בוחרים לפחות משמרת אחת/.test(await txt(t.page, '#eWk')) && await vis(t, '[data-step=off].on'), 'agent: nothing marked = a plain line, the form waits');
  await t.page.click('#wk button[data-w="0"][data-s=m]'); await t.page.click('#wk button[data-all][data-w="1"]');
  ok((await t.page.locator('#wk button[data-w="1"][aria-pressed=true]').count()) === 4 && /א׳: בוקר · ב׳: כל היום/.test(await txt(t.page, '#wkSum')) && (await txt(t.page, '#eWk')).trim() === '', 'agent: one tap per cell, "הכול" marks the day, the line under the grid says it', await txt(t.page, '#wkSum'));
  ok(await big(t, '#wk button') && await narrow(t.page), 'agent: 44px targets, no sideways scroll'); await t.page.waitForTimeout(500); await t.shot('8-jobs-rep');
  await t.page.click('#send'); await t.page.waitForSelector('[data-step=done].on'); rec = JSON.parse(store.m.get('hcand:972500000052'));
  ok(J(rec.rep_days) === '{"0":["m"],"1":["m","n","e"]}' && J(rec.off) === '[]', 'agent: her shifts per weekday are stored', J(rec.rep_days)); await t.cx.close();
  /* both: two blocks, and the part of a date */
  t = await fill('both', 'שני בדיקה', '050-0000053');
  ok(await vis(t, '#wk') && await vis(t, '#cal') && /זמינות לשיחות \(בוקר\/יום\)/.test(await txt(t.page, '#repT')) && /זמינות לאירועים \(ערב\)/.test(await txt(t.page, '#hostT')) && /4 מתוך 4/.test(await txt(t.page, '#n')), 'both: two named blocks on the same screen, screen 4 of 4');
  await t.page.click('#wk button[data-w="2"][data-s=m]'); await t.page.click('#wk button[data-w="2"][data-s=n]'); await t.page.click('#wk button[data-all][data-w="3"]');
  await t.page.click('#cal button[data-d="2027-01-19"]'); ok(await vis(t, '#pick3') && await t.page.evaluate(() => { const r = document.querySelector('#pick3').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }) && (await t.page.locator('#pick3 button').allTextContents()).join('|') === 'לא זמינה בבוקר|לא זמינה בערב|לא זמינה בכלל|זמינה' && await big(t, '#pick3 button'), 'both: a tap on a date asks, in sight: morning, evening or at all', (await t.page.locator('#pick3 button').allTextContents()).join('|'));
  await t.page.waitForTimeout(500); await t.shot('8-jobs-both-choice');
  await t.page.click('#pick3 button[data-p=m]'); await t.page.click('#cal button[data-d="2027-01-20"]'); await t.page.click('#pick3 button[data-p=e]'); await t.page.click('#cal button[data-d="2027-01-21"]'); await t.page.click('#pick3 button[data-p=all]');
  const sm = await txt(t.page, '#offSum'); ok(/ג׳ 19\/01: לא זמינה בבוקר · ד׳ 20\/01: לא זמינה בערב · ה׳ 21\/01: לא זמינה בכלל/.test(sm) && !(await vis(t, '#pick3')), 'both: the line under the grid says each date in words', sm);
  await t.page.click('#cal button[data-d="2027-01-21"]'); await t.page.click('#pick3 button.ok'); await t.page.click('#cal button[data-d="2027-01-21"]'); await t.page.click('#pick3 button[data-p=all]');
  ok(await narrow(t.page) && await big(t, '#cal button'), 'both: 44px targets, no sideways scroll'); await t.page.waitForTimeout(500); await t.shot('8-jobs-both');
  { const dk = await open('/jobs', { dark: true }); await dk.page.click('#job input[value=both]', { force: true }); await dk.page.fill('#name', 'שני בדיקה'); await dk.page.click('[data-step=name] .go'); await dk.page.fill('#phone', '050-0000054'); await dk.page.click('[data-step=phone] .go'); await dk.page.waitForSelector('[data-step=areas].on');
    await dk.page.click('#areas input[value="מרכז"]', { force: true }); await dk.page.click('#car input[value=yes]', { force: true }); await dk.page.click('[data-step=areas] .go'); await dk.page.waitForSelector('[data-step=off].on'); await dk.page.click('#wk button[data-all][data-w="0"]'); await dk.page.click('#cal button[data-d="2027-01-14"]'); await dk.page.waitForTimeout(600); await dk.shot('8-jobs-both'); await dk.cx.close(); }
  await t.page.click('#send'); await t.page.waitForSelector('[data-step=done].on'); rec = JSON.parse(store.m.get('hcand:972500000053'));
  ok(J(rec.off_parts) === '{"2027-01-19":"m","2027-01-20":"e","2027-01-21":"all"}' && J(rec.off) === '["2027-01-20","2027-01-21"]' && J(rec.rep_days) === '{"2":["m","n"],"3":["m","n","e"]}', 'both: each part is stored; "not in the morning" is not an evening she cannot', J([rec.off_parts, rec.off, rec.rep_days])); await t.cx.close();
  /* the recruits screen says it in words, and recruiting copies the agent part */
  t = await open('/next/recruits.html?as=owner'); const card = '.r[data-phone="972500000053"]'; await t.page.waitForSelector(card); await t.page.click(card + ' [data-more]');
  const a1 = (await txt(t.page, card + ' [data-avail=rep]')).replace(/\s+/g, ' '), a2 = (await txt(t.page, card + ' [data-avail=parts]')).replace(/\s+/g, ' ');
  ok(/זמינות לשיחות/.test(a1) && /ג׳ בוקר, צהריים · ד׳ כל היום/.test(a1) && /לא זמינה: א׳, ב׳, ה׳/.test(a1) && /19\.01: לא זמינה בבוקר · 20\.01: לא זמינה בערב · 21\.01: לא זמינה בכלל/.test(a2), 'the recruits screen: her availability in words, per role', a1 + ' | ' + a2); await t.shot('8-recruits-details');
  await t.page.click(card + ' [data-hire]'); await t.page.waitForSelector(card + ' .hire.done'); const av = JSON.parse(store.m.get('crewavail:r972500000053') || '{}');
  ok(J(av.weekly) === '{"0":"off","1":"off","2":[{"from":"09:00","to":"17:00"}],"3":[{"from":"09:00","to":"21:00"}],"4":"off","5":"off","6":"off"}' && av.ex['2027-01-21'] === 'off' && J(av.ex['2027-01-19']) === '[{"from":"13:00","to":"17:00"}]', 'recruited: the agent part is her weekly pattern in the planner', J(av)); await t.cx.close();
});

await part('7 · one row in the back office; a hostess month marked paid', async () => {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const t = await open('/next/crew.html?as=owner', { w, h }); await t.page.waitForSelector('.ibar-sub a.on'); await t.page.waitForSelector('#view h1');
    const vis = s => t.page.evaluate(q => { const e = document.querySelector(q); return !!e && e.getClientRects().length > 0; }, s);
    ok(!(await vis('#tabs')) && (await t.page.locator('.ibar-sub').count()) === 1, `crew ${w}: one row only, the page's own tabs are not shown`);
    const on = await t.page.evaluate(() => { const a = document.querySelector('.ibar-sub a.on'), r = a.getBoundingClientRect(); const top = document.querySelector('.ibar-top').getBoundingClientRect(); return { t: a.textContent.trim(), in: r.x >= top.x && r.right <= top.right }; });
    await t.page.waitForTimeout(700);   /* the rail slides in */
    ok(on.t === 'השבוע' && on.in, `crew ${w}: with no hash the row lights "השבוע", inside the screen`, J(on));
    ok(/\/next\/assets\/adminbar\.js\?v=[0-9a-f]{8}$/.test(await t.page.evaluate(() => document.getElementById('cwBar').getAttribute('src'))), `crew ${w}: the bar is loaded with its version stamp`);
    ok(await vis('.cw-gear') && await t.page.evaluate(() => { const r = document.querySelector('.cw-gear').getBoundingClientRect(); return r.width >= 44 && r.height >= 44; }), `crew ${w}: a small gear in the page header`); await t.shot('7-crew-week');
    await t.page.click('.cw-gear'); await t.page.waitForSelector('#cfgShifts'); ok(/#settings/.test(t.page.url()) && await narrow(t.page), `crew ${w}: the gear opens the settings`); await t.shot('7-crew-settings');
    await t.page.click('.ibar-sub a[href$="crew.html"]'); await t.page.waitForFunction(() => !document.querySelector('#cfgShifts') && /השבוע/.test((document.querySelector('#view h1') || {}).textContent || '')); await t.page.waitForSelector('.ibar-sub a.on'); ok(/היי|השבוע/.test(await txt(t.page, '#view')) && await narrow(t.page), `crew ${w}: "השבוע" in the row comes back to the opening screen`, t.page.url() + ' ' + (await txt(t.page, '#view')).slice(0, 80) + ' ' + await narrow(t.page));
    await t.cx.close();
    const m = await open('/next/crew.html?as=manager#team', { w, h }); await m.page.waitForSelector('.ibar-sub a.on'); ok(!(await m.page.evaluate(() => { const e = document.querySelector('.cw-gear'); return !!e && e.getClientRects().length > 0; })), `crew ${w}: a manager has no gear (no settings screen)`); await m.cx.close();
    const r = await open('/crew.html?as=rep', { w, h }); await r.page.waitForSelector('#tabs a'); ok(await r.page.evaluate(() => document.querySelector('#tabs').getClientRects().length > 0 && !document.querySelector('.ibar-sub') && !(document.querySelector('.cw-gear') || { getClientRects: () => [] }).getClientRects().length), `crew ${w}: an agent keeps her own tabs, no bar, no gear`); await r.cx.close();
    /* the hostess month */
    const p = await open('/next/crew.html?as=owner#hours', { w, h }), d = `details[data-person="h${HILA}"]`; await p.page.waitForSelector(d); await p.page.click(d + ' > summary');
    if (w === 390) {
      const p3 = (await txt(p.page, d + ' .pay3')).replace(/\s+/g, ' '), owed = JSON.parse(store.m.get('hostpay:' + HILA)).rate; ok(/מגיע לה ₪450/.test(p3) && /פתוח ₪450/.test(p3) && owed === 450, 'a hostess: owed / paid / open for the month', p3);
      await p.page.click(d + ' [data-act=paid-open]'); await p.page.selectOption(d + ' .pmth', 'cash'); await p.page.fill(d + ' .pref', 'קבלה 12'); await p.shot('7-hostess-paid-form');
      await p.page.click(d + ' [data-act=paid-save]'); await p.page.waitForSelector(d + ' .paid-line');
      const rec = JSON.parse(store.m.get('crewpaid:h' + HILA + ':2027-01') || '{}'); ok(rec.method === 'cash' && rec.ref === 'קבלה 12' && rec.amount === 450, 'a hostess month marked paid: date, method, reference, the server amount', J(rec));
      const after = (await txt(p.page, d)).replace(/\s+/g, ' '); ok(/מזומן/.test(after) && /קבלה 12/.test(after) && /פתוח ₪0/.test(after), 'her row shows it paid and nothing open', after.slice(0, 220));
    } else ok(/שולם ₪450/.test((await txt(p.page, d + ' .pay3')).replace(/\s+/g, ' ')) && await narrow(p.page), 'the mark is read back on the next visit');
    await p.shot('7-hostess-paid'); await p.cx.close();
  }
});

await part('6 · the top bar', async () => {
  const t = await open('/next/crew.html?as=owner#team', { w: 1440, h: 900 }); await t.page.waitForSelector('.ibar-sub a');
  const row = () => t.page.$$eval('.ibar-sub a', a => a.map(x => x.textContent.trim() + (x.classList.contains('on') ? '*' : '')).join('|'));
  ok((await row()) === 'השבוע|גיוס|הצוות*|סידור עבודה|נוכחות|שכר|דיילות', 'the צוות row: the week first, then six parts in order, the open one lit', await row());
  const hrefs = await t.page.$$eval('.ibar-sub a', a => a.map(x => x.getAttribute('href')).join(' ')); ok(/recruits\.html/.test(hrefs) && /crew\.html#team/.test(hrefs) && /crew\.html#calendar/.test(hrefs) && /crew\.html#attend/.test(hrefs) && /crew\.html#hours/.test(hrefs) && /calendar\.html/.test(hrefs), 'each part points at its screen', hrefs);
  for (const [hash, want] of [['calendar', 'סידור עבודה*'], ['calendar:host', 'סידור עבודה*'], ['attend', 'נוכחות*'], ['hours', 'שכר*'], ['avail:r' + DANA, 'השבוע*'], ['week', 'השבוע*'], ['settings', 'השבוע*']]) {
    await t.page.evaluate(x => { location.hash = '#' + x; }, hash); await t.page.waitForTimeout(350); const r = await row();
    ok(want ? r.includes(want) && r.split('*').length === 2 : !r.includes('*'), `#${hash.split(':r')[0]}: ${want ? 'lights ' + want.slice(0, -1) : 'old address still opens, no part lit'}`, r);
  }
  await t.page.click('.ibar-sub a[href*="#attend"]'); await t.page.waitForSelector('.att'); ok(/נוכחות\*/.test(await row()), 'a tap on a part opens its screen'); await t.shot('6-topbar');
  await t.page.goto(base + '/next/recruits.html?as=owner'); await t.page.waitForSelector('.ibar-sub a'); ok(/\|גיוס\*/.test(await row()), 'the recruiting page lights "גיוס"', await row()); await t.cx.close();
  const d = await open('/next/crew.html?as=owner#calendar', { w: 1440, h: 900, dark: true }); await d.page.waitForSelector('.bd.wide .bc'); await d.shot('3-board'); await d.cx.close();
});
ok(!errs.length, 'no script errors on any screen', errs.join(' | '));
ok(!sent.length || sent.every(x => /מוקדנית חדשה|מועמדת|דיילת חדשה/.test(x)), 'nothing was sent to a person (only the internal "new applicant" Slack line, stubbed)', sent.join(' | '));
await browser.close(); server.close(); console.log(`${n - fail} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
