// node scripts/crew-ui-check.mjs — the staff page (crew.html) in a real browser, for every role and screen.
// A local server serves the site's own files; POST /api/crew is answered by the REAL route (worker/crew.js) over an
// in-memory KV with made-up people, so the page and the route are checked together. Nothing leaves the machine
// (config.js gets its endpoint() pointed at this server, and Chrome is told to resolve no other host).
//   part 1: headless Chrome --dump-dom per role × screen: no console errors, the key elements exist
//   part 2 (when Playwright is installed): taps on a phone-sized screen — clock in/out, a day off, a planned shift,
//           a clash, a correction, the pay switch — and screenshots into $SHOTS (optional)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { execFile } from 'node:child_process';
import { crewRoute, crewDocRoute, ilEpoch } from '../worker/crew.js';

const root = new URL('..', import.meta.url).pathname;
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const J = JSON.stringify, NOW = ilEpoch('2027-01-13', '11:00');
const DANA = '972500000011', MAYA = '972500000012', HILA = '972500000021', SHIR = '972500000022', SID = 'a'.repeat(24);
const WHO = { owner: 'richardtomskiy@gmail.com', manager: 'shalevdrix3@gmail.com', rep: 'dana@example.test', nobody: 'nobody@example.test' };

function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); return { m,
  get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
  getWithMetadata: async k => (m.has(k) ? { value: m.get(k), metadata: meta.get(k) || null } : { value: null, metadata: null }),
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }
async function world() {
  const st = kv({
    ['user:' + WHO.owner]: J({ email: WHO.owner, name: 'ריצארד', role: 'owner', pages: 'all', active: true }), ['user:' + WHO.manager]: J({ email: WHO.manager, name: 'שלו', role: 'staff', pages: 'all', active: true }),
    ['user:' + WHO.rep]: J({ email: WHO.rep, name: 'דנה', role: 'staff', pages: ['sales'], active: true }), ['user:' + WHO.nobody]: J({ email: WHO.nobody, name: 'אורח', role: 'staff', pages: [], active: true }),
    ['caller:' + DANA]: J({ name: 'דנה לדוגמה', email: WHO.rep, active: true }), ['caller:' + MAYA]: J({ name: 'מאיה לדוגמה', email: 'maya@example.test', active: true }),
    ['staff:' + HILA]: J({ name: 'הילה לדוגמה', g: 'f', sid: SID }), ['staffsid:' + SID]: HILA, ['staff:' + SHIR]: J({ name: 'שיר לדוגמה', g: 'f', sid: 'b'.repeat(24) }),
    ['crewpay:' + DANA]: J({ mode: 'hour', rate: 50 }), ['hostpay:' + HILA]: J({ mode: 'event', rate: 450 }),
    ['crewavail:r' + DANA]: J({ weekly: { 0: [{ from: '10:00', to: '15:00' }] }, ex: { '2027-01-19': 'off' } }), ['hostunavail:' + HILA]: J(['2027-01-18']),
    'crewshift:2027-01': J([{ id: '1'.repeat(12), pid: 'r' + DANA, date: '2027-01-13', from: '16:00', to: '18:00', note: 'לידים חמים' }, { id: '2'.repeat(12), pid: 'r' + DANA, date: '2027-01-14', from: '10:00', to: '14:00' }, { id: '3'.repeat(12), pid: 'r' + MAYA, date: '2027-01-14', from: '12:00', to: '16:00' }, { id: '4'.repeat(12), pid: 'r' + DANA, date: '2027-01-19', from: '10:00', to: '12:00' }]),
    'crewaudit:2027-01': J([{ at: '2027-01-12T09:00:00.000Z', by: WHO.manager, pid: 'r' + DANA, date: '2027-01-11', was: { in: '10:00', out: '22:00' }, now: { in: '10:00', out: '15:30' }, reason: 'שכחה לצאת מהמשמרת' }]),
  });
  const tin = ilEpoch('2027-01-11', '10:00'); await st.put(`callshiftlog:2027-01:${DANA}:${tin}`, '1', { metadata: { in: tin, out: ilEpoch('2027-01-11', '15:30'), by: 'fix:' + WHO.manager } });
  const t2 = ilEpoch('2027-01-12', '10:00'); await st.put(`callshiftlog:2027-01:${DANA}:${t2}`, '1', { metadata: { in: t2, out: ilEpoch('2027-01-12', '14:00'), by: WHO.rep } });
  const asg = b => crewRoute(new Request('http://x/api/crew', { method: 'POST', body: J({ admin_key: 'k', action: 'host-assign', ...b }) }), { RATE: st, ADMIN_KEY: 'k' }, '', { now: NOW });
  await asg({ pid: 'h' + HILA, tok8: 'aaaaaaaa', date: '2027-01-10', name: 'חתונת כהן', city: 'אשדוד' }); await asg({ pid: 'h' + HILA, tok8: 'bbbbbbbb', date: '2027-01-13', name: 'בר מצווה לוי', city: 'חולון' }); await asg({ pid: 'h' + SHIR, tok8: 'cccccccc', date: '2027-01-21', name: 'חתונת מזרחי', city: 'חיפה' });
  await st.put('hostshift:aaaaaaaa:' + HILA, J({ ...JSON.parse(st.m.get('hostshift:aaaaaaaa:' + HILA)), in: '18:00', out: '23:30' }));
  return st;
}
const EVENTS = [{ tok8: 'dddddddd', date: '2027-01-14', name: 'חתונת פרץ', city: 'נתניה', time: '19:00', need: 2, assigned: [] }, { tok8: 'cccccccc', date: '2027-01-21', name: 'חתונת מזרחי', city: 'חיפה', time: '19:30', need: 1, assigned: [SHIR] }];
/* runs before every other script of the page: who is "signed in", and every error the page throws or logs */
const INJECT = `<script>(function(){var q=new URLSearchParams(location.search),as=q.get('as');try{localStorage.clear();if(as)localStorage.setItem('ishur_calls_key','us.'+as);if(q.get('theme'))localStorage.setItem('ishur_theme',q.get('theme'));}catch(e){}
window.__errs=[];function put(m){window.__errs.push(String(m));document.documentElement.setAttribute('data-errs',window.__errs.join(' | '));}
window.addEventListener('error',function(e){put('error: '+(e.message||(e.target&&(e.target.src||e.target.href))||'?'));},true);window.addEventListener('unhandledrejection',function(e){put('rejection: '+(e.reason&&e.reason.message||e.reason));});
var ce=console.error;console.error=function(){put('console.error: '+[].slice.call(arguments).join(' '));ce.apply(console,arguments);};})();</script>`;

let store = await world(); const calls = [];
const server = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname;
  const send = (code, type, body) => { r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); r.end(body); };
  if (q.method === 'POST' && p.startsWith('/api/')) {
    const chunks = []; for await (const c of q) chunks.push(c); const buf = Buffer.concat(chunks), raw = buf.toString('utf8'); let b = {}; try { b = JSON.parse(raw); } catch {}
    if (p === '/api/crew-doc') {   /* the agreement file: the real route; the gate's work (session → key + who) is done here as for /api/crew */
      const ct = String(q.headers['content-type'] || ''), multi = ct.includes('multipart/form-data'), h = { 'Content-Type': ct };
      const mk = /^us\.(\w+)$/.exec(String(multi ? q.headers['x-admin-key'] || '' : b.admin_key || ''));
      if (mk && WHO[mk[1]]) { h['x-ishur-user'] = WHO[mk[1]]; if (multi) h['x-admin-key'] = 'k'; else b.admin_key = 'k'; } else if (multi) h['x-admin-key'] = String(q.headers['x-admin-key'] || '');
      const res = await crewDocRoute(new Request('http://x/api/crew-doc', { method: 'POST', headers: h, body: multi ? buf : J(b) }), { RATE: store, ADMIN_KEY: 'k' }, '');
      r.writeHead(res.status, { 'Content-Type': res.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' }); return r.end(Buffer.from(await res.arrayBuffer()));
    }
    if (p === '/api/journal-hostess') return send(200, 'application/json', J({ ok: true, events: EVENTS }));
    /* the back-office rail (owner and manager see it on this page since 05/12) asks who is signed in; none of it is under test here */
    if (p === '/api/team' || p === '/api/auth/me' || p === '/api/auth/track' || p === '/api/design-list' || p === '/api/staff-push') return send(200, 'application/json', J({ ok: false }));
    if (p !== '/api/crew') return send(404, 'application/json', J({ ok: false, error: 'unknown-route' }));
    /* what authGate does on the real worker: a session becomes the admin key + x-ishur-user */
    const headers = { 'Content-Type': 'application/json' }, m = /^us\.(\w+)$/.exec(String(b.admin_key || ''));
    if (m && WHO[m[1]]) { headers['x-ishur-user'] = WHO[m[1]]; b.admin_key = 'k'; }
    calls.push(b);
    const res = await crewRoute(new Request('http://x/api/crew', { method: 'POST', headers, body: J(b) }), { RATE: store, ADMIN_KEY: 'k' }, '', { now: NOW });
    return send(res.status, 'application/json', await res.text());
  }
  if (p === '/config.js') return send(200, MIME['.js'], fs.readFileSync(path.join(root, 'config.js'), 'utf8') + `\n;window.ISHUR_CONFIG.endpoint=function(k){return '/api/'+(k==='journalHostess'?'journal-hostess':k);};`);
  const f = path.join(root, decodeURIComponent(p));
  /* the rail's sign-in probe (GET): not under test here */
  if (q.url.split('?')[0] === '/api/auth/config') return send(200, 'application/json', J({ configured: false, enforce: false }));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, 'text/plain', 'not found');
  if (p === '/crew.html') return send(200, MIME['.html'], fs.readFileSync(f, 'utf8').replace('<head>', '<head>' + INJECT));
  send(200, MIME[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f));
});
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 300) + ']' : '')); };

/* ── part 1: --dump-dom ── */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crew-ui-'));
/* async on purpose: this process is also the server Chrome is loading from */
function dump(url) {
  return new Promise((res, rej) => execFile(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + fs.mkdtempSync(path.join(tmp, 'p-')), '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--window-size=390,844', '--virtual-time-budget=9000', '--dump-dom', url],
    { encoding: 'utf8', maxBuffer: 20e6, timeout: 60000 }, (e, out) => (e ? rej(e) : res(out))));
}
const errsOf = dom => (/<html[^>]*data-errs="([^"]*)"/.exec(dom) || [])[1] || '';
const tabsOf = dom => [...dom.matchAll(/data-tab="(\w+)"/g)].map(m => m[1]).join(',');
const PAGES = [
  ['hostess', '?s=' + SID, 'week', ['היי הילה', 'האירוע היום: בר מצווה לוי', 'דיווח הגעה ועזיבה', 'staff.html?s=' + SID, 'האירועים שלי'], 'week,avail,hours'],
  ['hostess', '?s=' + SID, 'avail', ['הזמינות שלי', 'שבוע רגיל', 'name="w6"', 'id="exDate"', 'לא זמינות', '18/01'], 'week,avail,hours'],
  ['hostess', '?s=' + SID, 'hours', ['שעות ושכר', 'ינואר 2027', 'הרווחת החודש', '₪450', 'בדרך ל', '₪900', 'חתונת כהן', '5:30'], 'week,avail,hours'],
  ['rep', '?as=rep', 'week', ['היי דנה', 'data-act="clock"', 'כניסה למשמרת', 'המשמרות שלי', '16:00–18:00', 'לידים חמים', '10:00–14:00'], 'week,avail,hours'],
  ['rep', '?as=rep', 'avail', ['הזמינות שלי', 'value="10:00"', 'value="15:00"', '19/01', 'data-act="ex-add"'], 'week,avail,hours'],
  ['rep', '?as=rep', 'hours', ['שעות החודש', '9 <small>שעות</small> 30 <small>דקות</small>', '₪475', '₪50 לשעה', 'בדרך ל', '₪875', 'תיקוני שעות', 'שכחה לצאת מהמשמרת'], 'week,avail,hours'],
  ['manager', '?as=manager', 'week', ['השבוע', 'במשמרת עכשיו', 'דנה לדוגמה', 'מאיה לדוגמה', 'הילה לדוגמה', 'בר מצווה לוי', 'href="#calendar"'], 'week,calendar,attend,team,hours'],
  /* 29/12: #calendar is now the week board; the list by day these lines check moved to #calendar:list, same assertions */
  ['manager', '?as=manager', 'calendar', ['סידור עבודה', 'data-act="cell"', 'data-row="m"', 'data-row="ev"', 'name="calMode"', 'בוקר', 'צהריים', 'ערב', 'אירועים', '09:00–13:00'], 'week,calendar,attend,team,hours'],
  ['manager', '?as=manager', 'calendar:list', ['שיבוץ משמרות', 'data-act="shift-open"', 'data-act="shift-del"', 'שבת: אין משמרות מוקד', 'name="calMode"', 'name="calKind"'], 'week,calendar,attend,team,hours'],
  ['manager', '?as=manager', 'calendar:host', ['שיבוץ משמרות', 'חתונת פרץ', 'data-act="host-on"', 'name="calKind"'], 'week,calendar,attend,team,hours'],
  ['manager', '?as=manager', 'team', ['הצוות', 'דנה לדוגמה', 'מוקדנית', 'דיילת', 'href="#avail:r' + DANA + '"', '050-000-0011'], 'week,calendar,attend,team,hours'],
  ['manager', '?as=manager', 'hours', ['שעות הצוות', 'דנה לדוגמה', '9 <small>שעות</small> 30 <small>דקות</small>', 'data-act="fix-open"', 'סכומי השכר גלויים לבעלים בלבד', 'תיקוני שעות'], 'week,calendar,attend,team,hours'],
  ['owner', '?as=owner', 'week', ['השבוע', 'במשמרת עכשיו'], 'week,calendar,attend,team,hours,settings'],
  ['owner', '?as=owner', 'calendar:list', ['שיבוץ משמרות', 'data-act="shift-open"'], 'week,calendar,attend,team,hours,settings'],
  ['owner', '?as=owner', 'team', ['הצוות', 'data-act="rate-save"', 'value="50"', 'value="450"'], 'week,calendar,attend,team,hours,settings'],
  ['owner', '?as=owner', 'hours', ['שעות הצוות', '₪475', 'בדרך ל־₪875', '₪900'], 'week,calendar,attend,team,hours,settings'],
  ['owner', '?as=owner', 'settings', ['הגדרות צוות', 'id="cfgPay"', 'id="cfgHours"', 'מי רואה מה'], 'week,calendar,attend,team,hours,settings'],
  ['owner', '?as=owner', 'avail:r' + DANA, ['הזמינות של', 'שבוע רגיל', 'value="10:00"'], 'week,calendar,attend,team,hours,settings'],
];
console.log('part 1 · headless Chrome --dump-dom');
for (const [role, q, hash, must, tabs] of PAGES) {
  const dom = await dump(`${base}/crew.html${q}#${hash}`), errs = errsOf(dom), missing = must.filter(x => !dom.includes(x));
  ok(!errs && !missing.length && tabsOf(dom) === tabs && !/class="sk"/.test(dom) && !/undefined|NaN|\[object/.test(dom.replace(/<script[\s\S]*?<\/script>/g, '')), `${role} · ${hash}`, errs || (missing.length ? 'missing: ' + missing.join(' ; ') : tabsOf(dom) !== tabs ? 'tabs: ' + tabsOf(dom) : /class="sk"/.test(dom) ? 'still loading' : (/(.{30})(undefined|NaN|\[object)(.{20})/.exec(dom.replace(/<script[\s\S]*?<\/script>/g, '')) || [''])[0]));
}
/* what must NOT be on a screen */
const noMoney = dom => !/₪/.test(dom.replace(/<script[\s\S]*?<\/script>/g, '').replace(/תעריף \(₪\)/g, ''));
ok(noMoney(await dump(`${base}/crew.html?as=manager#hours`)) && noMoney(await dump(`${base}/crew.html?as=manager#team`)), 'manager: no ₪ amount on the hours and team screens (setting off)');
let dom = await dump(`${base}/crew.html?as=rep#calendar`); ok(/היי דנה/.test(dom) && !/שיבוץ משמרות/.test(dom) && !errsOf(dom), 'rep opening #calendar lands on her own week');
dom = await dump(`${base}/crew.html?s=${SID}#week`); ok(!/חתונת כהן/.test(dom) && !/חתונת מזרחי/.test(dom), "hostess week: last week's event and another hostess's event are not on it");
dom = await dump(`${base}/crew.html?as=rep#hours`); ok(!/מאיה/.test(dom) && !/הילה/.test(dom), "rep: nobody else's name on her hours screen");
dom = await dump(`${base}/crew.html?s=${SID}#team`); ok(/היי הילה/.test(dom) && !/דנה/.test(dom) && !/data-act="rate-save"/.test(dom), 'hostess opening #team lands on her own week');
dom = await dump(`${base}/crew.html?s=${'c'.repeat(24)}`); ok(/הקישור לא מזוהה/.test(dom) && /id="app" hidden/.test(dom) && !errsOf(dom), 'an unknown link: one calm line, no app');
dom = await dump(`${base}/crew.html`); ok(/נדרשת כניסה/.test(dom) && /\/next\/login\.html/.test(dom) && !errsOf(dom), 'nobody signed in: the sign-in line');
dom = await dump(`${base}/crew.html?as=nobody`); ok(/נדרשת כניסה/.test(dom) && /id="app" hidden/.test(dom), 'signed in but not staff: the gate, nothing else');
dom = await dump(`${base}/crew.html?as=owner&theme=dark#hours`); ok(/data-theme="dark"/.test(dom) && !errsOf(dom), 'dark theme renders');
ok(calls.every(b => !('pid' in b) || b.action !== 'read' || b.view === 'avail'), 'the page never names a person on its own reads');

/* ── part 2: taps (Playwright) ── */
let chromium = null; try { ({ chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'))); } catch {}
if (!chromium) console.log('part 2 skipped: Playwright is not installed');
else {
  console.log('part 2 · taps on a 390×844 screen');
  let browser; try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'chrome' }); }
  const shots = process.env.SHOTS || '';
  async function open(q, hash, { dark = false } = {}) {
    const cx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'he-IL', colorScheme: dark ? 'dark' : 'light', hasTouch: true });
    await cx.route('**/*', route => (new URL(route.request().url()).origin === base ? route.continue() : route.abort()));
    const page = await cx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(`${base}/crew.html${q}#${hash}`); await page.waitForSelector('#view h1, #gate:not([hidden])');
    return { cx, page, errs, shot: async name => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); } };
  }
  store = await world();
  /* rep: clock in, clock out */
  let t = await open('?as=rep', 'week'); await t.shot('rep-week');
  await t.page.click('[data-act=clock]'); await t.page.waitForSelector('[data-act=clock][data-on="0"]');
  ok(store.m.has('callshift:' + DANA) && /במשמרת מ-/.test(await t.page.textContent('#clockState')), 'rep: one tap opens the shift, the screen says since when');
  await t.page.click('[data-act=clock]'); await t.page.waitForSelector('[data-act=clock][data-on="1"]');
  ok(!store.m.has('callshift:' + DANA) && [...store.m.keys()].filter(k => k.startsWith('callshiftlog:2027-01:' + DANA)).length === 3, 'rep: the second tap closes it and the shift is in the log');
  ok(!(await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) && !t.errs.length, 'rep week: no sideways scroll, no errors', t.errs.join(' | ')); await t.cx.close();
  /* hostess: a day off on her weekly pattern + one date */
  t = await open('?s=' + SID, 'avail'); await t.shot('hostess-avail');
  await t.page.click('.av[data-dow="2"] input[value=off]'); await t.page.waitForFunction(() => document.getElementById('toast').classList.contains('show'));
  ok(JSON.parse(store.m.get('crewavail:h' + HILA)).weekly[2] === 'off', 'hostess: "לא" on Tuesday is saved to her weekly pattern');
  await t.page.fill('#exDate', '2027-02-04'); await t.page.click('[data-act=ex-add]'); await t.page.waitForFunction(() => /04\/02/.test(document.getElementById('view').textContent));
  ok(JSON.parse(store.m.get('hostunavail:' + HILA)).includes('2027-02-04'), 'hostess: a date off lands in the key the hostess screen reads');
  ok(!(await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) && !t.errs.length, 'hostess availability: no sideways scroll, no errors', t.errs.join(' | '));
  await t.page.goto(`${base}/crew.html?s=${SID}#hours`); await t.page.waitForSelector('.tiles'); await t.shot('hostess-hours');
  await t.page.goto(`${base}/crew.html?s=${SID}#week`); await t.page.waitForSelector('.cw-main'); await t.shot('hostess-week'); await t.cx.close();
  /* manager: plan a shift, hit a clash, confirm a "not available", remove, correct hours */
  t = await open('?as=manager', 'calendar:list'); await t.page.waitForSelector('[data-day] [data-act=shift-open]'); ok(!/חתונת פרץ/.test(await t.page.textContent('#view')), 'manager: the rep planning shows no hostess events'); await t.page.check('input[name=calKind][value=host]', { force: true }); await t.page.waitForFunction(() => /חתונת פרץ/.test(document.getElementById('view').textContent)); ok(!(await t.page.$('[data-act=shift-open]')), 'manager: the hostess planning shows the events and no rep shifts'); await t.page.check('input[name=calKind][value=rep]', { force: true }); await t.page.waitForSelector('[data-day] [data-act=shift-open]'); await t.shot('manager-calendar');
  const day = d => `[data-day="${d}"]`;
  await t.page.click(day('2027-01-14') + ' [data-act=shift-open]'); await t.page.fill(day('2027-01-14') + ' .sf', '13:00'); await t.page.fill(day('2027-01-14') + ' .st', '15:00'); await t.page.click('[data-act=shift-save]');
  await t.page.waitForFunction(() => /לא נשמר/.test((document.querySelector('.slot .note') || {}).textContent || ''));
  ok(JSON.parse(store.m.get('crewshift:2027-01')).length === 4, 'manager: a shift over her existing one is refused, with the reason on the form');
  await t.page.fill(day('2027-01-14') + ' .sf', '14:00'); await t.page.fill(day('2027-01-14') + ' .st', '16:00'); await t.page.click('[data-act=shift-save]');
  await t.page.waitForFunction(() => /14:00–16:00/.test(document.querySelector('[data-day="2027-01-14"]').textContent));
  ok(JSON.parse(store.m.get('crewshift:2027-01')).length === 5, 'manager: a free slot is saved and shows on the day');
  await t.page.goto(`${base}/crew.html?as=manager#calendar:list`); await t.page.waitForSelector(day('2027-01-14')); await t.page.click('[data-act=cal-nav][data-n="1"]'); await t.page.waitForSelector(day('2027-01-19'));
  ok(/סומן "לא זמינה"/.test(await t.page.textContent(day('2027-01-19'))), 'manager: a shift on a day she marked off carries its warning');
  await t.page.click(day('2027-01-19') + ' [data-act=shift-open]'); await t.page.fill(day('2027-01-19') + ' .sf', '13:00'); await t.page.fill(day('2027-01-19') + ' .st', '15:00'); await t.page.click('[data-act=shift-save]');
  await t.page.waitForSelector('.slot [data-yes]'); ok(JSON.parse(store.m.get('crewshift:2027-01')).length === 5, 'manager: "not available" asks before saving'); await t.shot('manager-confirm');
  await t.page.click('.slot [data-yes]'); await t.page.waitForFunction(() => /13:00–15:00/.test(document.querySelector('[data-day="2027-01-19"]').textContent));
  ok(JSON.parse(store.m.get('crewshift:2027-01')).length === 6, 'manager: "anyway" saves it');
  const x = t.page.locator(day('2027-01-19') + ' [data-act=shift-del]').first(); await x.click(); ok((await x.textContent()) === 'להסיר?' && JSON.parse(store.m.get('crewshift:2027-01')).length === 6, 'manager: removing asks first, on the button itself');
  await x.click(); await t.page.waitForFunction(() => document.querySelectorAll('[data-day="2027-01-19"] [data-act=shift-del]').length === 1); ok(JSON.parse(store.m.get('crewshift:2027-01')).length === 5, 'manager: the second tap removes');
  await t.page.click('[data-act=cal-today]'); await t.page.check('input[name=calKind][value=host]', { force: true }); await t.page.waitForSelector('[data-act=host-on][data-tok8=dddddddd]');
  await t.page.selectOption('[data-act=host-on][data-tok8=dddddddd]', 'h' + SHIR);
  await t.page.waitForSelector(day('2027-01-14') + ' [data-act=host-off]'); ok(/שיר לדוגמה/.test(await t.page.textContent(day('2027-01-14') + ' .chip.h')) && JSON.parse(store.m.get('hostassign:dddddddd') || '[]').includes(SHIR), 'manager: a hostess is put on an event from the day card');
  await t.page.click('input[name=calMode][value=month]'); await t.page.waitForSelector('.grid .cell'); ok((await t.page.locator('.grid .cell').count()) === 42, 'manager: the month grid shows six weeks'); await t.shot('manager-month');
  await t.page.goto(`${base}/crew.html?as=manager#hours`); await t.page.waitForSelector('details[data-person]'); await t.page.click(`details[data-person="r${DANA}"] summary`); await t.page.click(`details[data-person="r${DANA}"] [data-act=fix-open][data-i="1"]`);
  await t.page.fill('.fixbox .fo', '13:00'); await t.page.click('[data-act=fix-save]'); await t.page.waitForFunction(() => document.getElementById('toast').classList.contains('show'));
  ok(JSON.parse(store.m.get('crewaudit:2027-01')).length === 1, 'manager: a correction without a reason is not saved');
  await t.page.fill('.fixbox .fr', 'יצאה מוקדם'); await t.page.click('[data-act=fix-save]'); await t.page.waitForFunction(() => /יצאה מוקדם/.test(document.getElementById('view').textContent)); await t.shot('manager-hours');
  ok(JSON.parse(store.m.get('crewaudit:2027-01')).length === 2 && !/₪/.test((await t.page.textContent('#view')).replace(/תעריף \(₪\)/g, '')), 'manager: with a reason it is saved and listed; still no amounts');
  ok(!(await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) && !t.errs.length, 'manager screens: no sideways scroll, no errors', t.errs.join(' | ')); await t.cx.close();
  /* owner: a rate, the pay switch, dark */
  t = await open('?as=owner', 'team', { dark: true }); ok(!(await t.page.isVisible(`[data-person="r${MAYA}"] .pr`)), 'owner: the rate form is closed until it is tapped'); await t.page.click(`[data-person="r${MAYA}"] .rated summary`); await t.page.fill(`[data-person="r${MAYA}"] .pr`, '48'); await t.page.selectOption(`[data-person="r${MAYA}"] .pm`, 'hour'); await t.page.click(`[data-person="r${MAYA}"] [data-act=rate-save]`);
  await t.page.waitForFunction(() => document.getElementById('toast').classList.contains('show')); ok(store.m.get('crewpay:' + MAYA) === J({ mode: 'hour', rate: 48 }), 'owner: a rate is saved'); await t.shot('owner-team-dark');
  /* owner: the agreement of one worker — upload, open (the same bytes come back), delete */
  { const card = `[data-person="r${MAYA}"]`, bytes = Buffer.from('%PDF-1.4 agreement check');
    await t.page.setInputFiles(card + ' .docf', { name: 'הסכם מאיה.pdf', mimeType: 'application/pdf', buffer: bytes });
    await t.page.waitForSelector(card + ' [data-act=doc-open]'); ok(Buffer.from(store.m.get('crewdoc:r' + MAYA)).equals(bytes) && /הסכם מאיה\.pdf/.test(await t.page.textContent(card)), 'owner: an agreement is uploaded and named on the card');
    await t.page.click(card + ' [data-act=doc-open]'); await t.page.waitForSelector(card + ' a.doc-link');
    const back = await t.page.evaluate(async sel => { const a = document.querySelector(sel); return Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer())); }, card + ' a.doc-link');
    ok(Buffer.from(back).equals(bytes), 'owner: opening it gives the same file');
    await t.page.click(card + ' [data-act=doc-del]'); ok(store.m.has('crewdoc:r' + MAYA), 'owner: deleting asks first'); await t.page.click(card + ' [data-act=doc-del]');
    await t.page.waitForFunction(sel => !document.querySelector(sel + ' [data-act=doc-open]') && !document.querySelector(sel + ' a.doc-link'), card); ok(!store.m.has('crewdoc:r' + MAYA), 'owner: the second tap deletes');
    ok(!(await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) && !t.errs.length, 'owner team: no sideways scroll, no errors', t.errs.join(' | ')); }
  await t.page.goto(`${base}/crew.html?as=owner#settings`); await t.page.waitForSelector('#cfgPay', { state: 'attached' }); await t.page.click('label.ic-switch'); await t.page.waitForFunction(() => /<td>רואה<\/td>/.test(document.getElementById('view').innerHTML));
  ok(JSON.parse(store.m.get('crewcfg')).manager_sees_pay === true && !t.errs.length, 'owner: the pay switch is saved', t.errs.join(' | ')); await t.shot('owner-settings-dark'); await t.cx.close();
  t = await open('?as=manager', 'hours'); ok(/₪/.test(await t.page.textContent('#view')), 'manager: amounts appear once the owner allowed it'); await t.cx.close();
/* 05/12 night: the automatic week plan, the week as text for the group */
{
  store = await world(); const t = await open('?as=owner', 'calendar:list'); await t.page.waitForSelector('[data-act=plan-open]');
  const before = JSON.parse(store.m.get('crewshift:2027-01') || '[]').length;
  await t.page.click('[data-act=plan-open]'); await t.page.waitForSelector('#planCard .pw');
  ok((await t.page.locator('#planCard .pslot').count()) >= 2 && (await t.page.locator('#planCard .pw').count()) >= 1, 'auto plan: the form shows the daily shifts and a priority per rep');
  ok(JSON.parse(store.m.get('crewshift:2027-01') || '[]').length === before, 'auto plan: opening the form saves nothing');
  await t.page.click('[data-act=plan-preview]'); await t.page.waitForSelector('#planOut h4');
  const txt = await t.page.textContent('#planOut'); ok(/ההצעה/.test(txt) && /שעות בשבוע אחרי ההצעה/.test(txt), 'auto plan: the proposal and the hours per rep are shown');
  ok(JSON.parse(store.m.get('crewshift:2027-01') || '[]').length === before, 'auto plan: a proposal saves nothing');
  const sb = t.page.locator('[data-act=plan-save]');
  if (await sb.count()) { const want = Number(/\d+/.exec(await sb.textContent())[0]); await sb.click(); await t.page.waitForFunction(() => !document.getElementById('planCard'));
    const now = JSON.parse(store.m.get('crewshift:2027-01') || '[]'); ok(now.length === before + want, 'auto plan: saving writes exactly the proposed shifts (' + want + ')');
    const bad = now.filter(a => now.some(b => a !== b && a.pid === b.pid && a.date === b.date && a.from < b.to && b.from < a.to)); ok(!bad.length, 'auto plan: nobody is in two shifts at once');
  } else ok(false, 'auto plan: the fixture week has something to propose');
  await t.page.waitForSelector('[data-act=week-copy]'); await t.page.evaluate(() => { window.__copied = ''; navigator.clipboard.writeText = x => { window.__copied = x; return Promise.resolve(); }; });
  await t.page.click('[data-act=week-copy]'); await t.page.waitForFunction(() => window.__copied);
  const copied = await t.page.evaluate(() => window.__copied); ok(/לו״ז השבוע/.test(copied) && /מוקד \d\d:\d\d–\d\d:\d\d · /.test(copied) && !/9725\d{8}/.test(copied), 'week text: days, hours and names, and no phone number');
  ok(!t.errs.length, 'auto plan: no errors', t.errs.join(' | '));
  await t.cx.close();
}
/* 05/12 night: the calendar address of a worker and of the team */
{
  store = await world();
  let t = await open('?as=rep', 'week'); await t.page.waitForSelector('[data-act=cal-link][data-scope=me]'); await t.page.click('[data-act=cal-link][data-scope=me]'); await t.page.waitForSelector('#calCard a[href^="webcal:"]');
  const href = await t.page.getAttribute('#calCard a[href^="webcal:"]', 'href'); ok(/\/api\/crew-cal\/[0-9a-f]{32}\.ics$/.test(href), 'rep: her calendar address is shown');
  const toks = [...store.m.keys()].filter(k => k.startsWith('crewcal:')); ok(toks.length === 1 && /^r9725\d{8}$/.test(store.m.get(toks[0])), 'rep: the address belongs to her own shifts only');
  ok(!t.errs.length, 'rep calendar: no errors', t.errs.join(' | ')); await t.cx.close();
  t = await open('?as=manager', 'calendar:list'); await t.page.waitForSelector('[data-act=cal-link][data-scope=rep]'); await t.page.click('[data-act=cal-link][data-scope=rep]'); await t.page.waitForSelector('#calCard');
  ok([...store.m.values()].includes('all:rep'), 'manager: the reps team calendar gets its own address'); ok(!t.errs.length, 'manager calendar: no errors', t.errs.join(' | ')); await t.cx.close();
}
/* 05/12: the automatic plan for hostesses, by event */
{
  store = await world(); const t = await open('?as=owner', 'calendar:host'); await t.page.waitForSelector('[data-act=hplan-open]');
  const keys = () => [...store.m.keys()].filter(k => k.startsWith('hostassign:')).sort().map(k => k + '=' + store.m.get(k)).join(' ');
  const before = keys();
  await t.page.waitForFunction(() => document.querySelector('#view').textContent.includes('חתונת פרץ'));   /* the events list has arrived */
  await t.page.click('[data-act=hplan-open]'); await t.page.waitForSelector('#hplanCard .hpw');
  ok((await t.page.locator('#hplanCard .hpw').count()) === 2 && /חסרה בהם דיילת/.test(await t.page.textContent('#hplanCard')), 'hostess plan: the form shows a priority per hostess and how many events miss one');
  await t.page.click('[data-act=hplan-preview]'); await t.page.waitForSelector('#hplanOut h4');
  const txt = await t.page.textContent('#hplanOut'); ok(/חתונת פרץ/.test(txt) && /הילה/.test(txt) && /שיר/.test(txt) && /אירועים לדיילת אחרי ההצעה/.test(txt), 'hostess plan: the proposal names the event and both hostesses', txt.slice(0, 200));
  ok(keys() === before, 'hostess plan: a proposal saves nothing');
  const sb = t.page.locator('[data-act=hplan-save]'); const want = Number(/\d+/.exec(await sb.textContent())[0]);
  await sb.click(); await t.page.waitForFunction(() => !document.getElementById('hplanCard'));
  const got = JSON.parse(store.m.get('hostassign:dddddddd') || '[]'); ok(want === 2 && got.length === 2 && got.includes(HILA) && got.includes(SHIR), 'hostess plan: saving assigns exactly the proposed hostesses (2)', got);
  ok(!!store.m.get('hostshift:dddddddd:' + HILA) && !!store.m.get('hostshift:dddddddd:' + SHIR), 'hostess plan: each one gets her shift for pay and for her own week');
  ok(!t.errs.length, 'hostess plan: no errors', t.errs.join(' | ')); await t.shot('owner-hostess-plan');
  await t.cx.close();
}
  await browser.close();
}
server.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${n - fail}/${n} passed`); process.exit(fail ? 1 : 0);
