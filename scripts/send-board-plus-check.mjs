// node scripts/send-board-plus-check.mjs [shots-dir] — the send board's resend rows and its "+" in a real browser.
// A local server serves the site's own assets/week.js + controls.css inside a small test page. /api/ops/plan is answered by
// the REAL composePlan and /api/board-send by the REAL route (worker/board-send.js), both over an in-memory KV with made-up
// people. Meta and the senders are fakes that only record the call. Chrome may reach no host but this server, and every
// request the page makes is checked. Nothing here can send a message.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { composePlan } from '../worker/ops-plan.js';
import { handleBoardSend, listPublic } from '../worker/board-send.js';
import { undeliveredByEvent, readReopens } from '../worker/undelivered.js';

const root = new URL('..', import.meta.url).pathname;
const SHOTS = process.argv[2] || '';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const J = JSON.stringify;
const ilDay = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ms));
const add = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const TODAY = ilDay(Date.now()), NOW = Date.parse(TODAY + 'T09:00:00Z');
const TOK = 'aaaaaaaa-1111-4222-8333-444444444444', TOK2 = 'bbbbbbbb-1111-4222-8333-444444444444';
const P = n => '97250000' + String(1000 + n);
const NAMES = ['דנה בדיקה', 'יואב בדיקה', 'רות בדיקה', 'גיל בדיקה', 'נועם בדיקה', 'מיכל בדיקה', 'עדי בדיקה', 'אורי בדיקה', 'שני בדיקה', 'תמר בדיקה', 'איתי בדיקה', 'הדס בדיקה'];

function kv(init = {}) { const m = new Map(Object.entries(init)); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }) }; }
const evRow = (token, name, date) => { const r = Array(40).fill(''); r[1] = token; r[2] = name; r[5] = 'חתונה'; r[6] = date; r[34] = name; return r; };
const gRow = (token, id, name, phone, rsvp = '') => { const r = Array(30).fill(''); r[2] = id; r[3] = name; r[4] = phone; r[15] = rsvp; r[28] = token; return r; };
const RAW = { events: { values: [evRow(TOK, 'נעמה ונעם בדיקה', add(TODAY, 12)), evRow(TOK2, 'דנה ויואב בדיקה', add(TODAY, 20))] },
  guests: { values: [...NAMES.map((n, i) => gRow(TOK, 'g' + i, n, P(i), i === 2 ? 'לא מגיע' : i % 3 === 0 ? 'מגיע' : '')), gRow(TOK2, 'x1', 'אחר בדיקה', P(90))] } };
/* five guests of the first event whose message failed, one dead number, and the count the daily retry left for today */
const seed = { ['reopen:' + TODAY]: J({ by: { aaaaaaaa: { w1: 25 } } }), [`wdead:${TOK}:1:${P(11)}`]: '131026' };
for (const i of [0, 1, 4, 5, 7]) seed[`wferr:${TOK}:1:${P(i)}`] = '131049';
const env = { RATE: kv(seed) };
const metaCalls = [], sends = [];
const deps = {
  deny: (status, error) => new Response(J({ ok: false, error }), { status }), okJson: o => new Response(J(o), { status: 200 }),
  access: async (rq, e, key) => (key === 'lead' ? { me: { name: 'בודק בדיקה', email: 'tester@example.test' }, lead: true } : key === 'rep' ? { me: { name: 'נציג בדיקה' }, lead: false } : null),
  now: () => ({ day: TODAY, hm: '11:00', ms: NOW }), snapshot: async () => RAW, normPhone: p => String(p || '').replace(/\D/g, ''), noContact: () => false,
  undelivered: (e, raw, token) => undeliveredByEvent(e, raw, token ? { only: token } : {}), isTestEventRow: () => false,
  meta: async (e, p, body) => { metaCalls.push([p, body]); return { id: 'T' + metaCalls.length, status: 'PENDING' }; }, waba: 'TEST-WABA',
  sendTemplate: async (...a) => { sends.push(a); return { ok: false, error: 'check-never-sends' }; }, resendInvitation: async (...a) => { sends.push(a); return { ok: false }; }, sendConfirmed: async (...a) => { sends.push(a); return { ok: false }; },
  logEvent: async () => {}, slackSend: async () => {},
};
async function planFor(period) {
  const days = period === 'month' ? 31 : 7, from = period === 'month' ? TODAY.slice(0, 8) + '01' : add(TODAY, -new Date(TODAY + 'T12:00:00Z').getUTCDay());
  const cap = Array.from({ length: days + 7 }, (_, i) => add(from, i)).filter(d => d >= TODAY).map(day => ({ day, open: new Date(day + 'T12:00:00Z').getUTCDay() !== 6, capacity: 230, planned: 0, overflow: 0, out: 0, rolled: [], by_event: [] }));
  return composePlan({ period, today: TODAY, now: NOW, send_window: { open: true }, call_window: { open: true }, paused: false, sends_why: 'will-send', next_tick_at: new Date(NOW + 6e5).toISOString(),
    events: [{ token: TOK, name: 'נעמה ונעם בדיקה', date: add(TODAY, 12), occasion: 'חתונה', waves: { 1: add(TODAY, -2) } }, { token: TOK2, name: 'דנה ויואב בדיקה', date: add(TODAY, 20), occasion: 'חתונה', waves: {} }],
    sends: [{ day: add(TODAY, -2), tok8: 'aaaaaaaa', type: 'w1', sent: 175, failed: 25, delivered: 170 }, { day: TODAY, tok8: 'aaaaaaaa', type: 'w1', sent: 10, failed: 1, delivered: 8 }],
    capacity: { days: cap }, board: { events: [{ short: 'aaaaaaaa', name: 'נעמה ונעם בדיקה', date: add(TODAY, 12), types: [{ key: 'w1', due: add(TODAY, -2), audience: 200, sent: 185, failed: 15, pending: { total: 15, reopened: 15, queue: 15 } }] }] },
    subs: [], subrecs: {}, call_rounds: null, rt: null, lead_sends: { by_day: {} }, crons: [], assignments: [],
    board_sends: await listPublic(env), reopens: await readReopens(env, [add(TODAY, -1), TODAY]) });
}
/* the admin page's own colour tokens (light and night), read from next/admin.html so the test page is drawn like the real one */
const ADMIN = fs.readFileSync(path.join(root, 'next/admin.html'), 'utf8');
const TOKENS = ((/:root\{[^}]*\}/.exec(ADMIN) || [''])[0]) + ((/html\[data-theme=dark\]\{[^}]*\}/.exec(ADMIN) || [''])[0]);
const PAGE = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>לוח שליחות · TEST</title>
<script>(function(){var q=new URLSearchParams(location.search);try{localStorage.clear();}catch(e){}if(q.get('theme')==='dark')document.documentElement.setAttribute('data-theme','dark');window.__errs=[];window.addEventListener('error',function(e){window.__errs.push('error: '+(e.message||'?'));},true);window.addEventListener('unhandledrejection',function(e){window.__errs.push('rejection: '+(e.reason&&e.reason.message||e.reason));});})();</script>
<link rel="stylesheet" href="/assets/fonts.css"><link rel="stylesheet" href="/assets/controls.css"><link rel="stylesheet" href="/next/assets/ic-admin.css">
<style>${TOKENS}body{margin:0;padding:1rem;font-family:Heebo,Rubik,system-ui,sans-serif;background:var(--bg,#FAFAF7);color:var(--ink,#1B2420)}.tst{font-size:.75rem;font-weight:700;background:#FFE08A;color:#3A2A00;border-radius:6px;padding:.2rem .6rem;display:inline-block;margin:0 0 .6rem}h1{font-size:1.1rem;margin:.2rem 0 .8rem}</style></head>
<body><span class="tst">TEST · נתוני בדיקה, שמות בדויים</span><h1>לוח שליחות</h1><div id="week"></div>
<script src="/assets/week.js"></script><script>IshurWeek.mount(document.getElementById('week'),{key:new URLSearchParams(location.search).get('as')||'lead',base:location.origin});</script></body></html>`;

const server = http.createServer(async (q, s) => {
  const send = (code, type, body) => { s.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); s.end(body); };
  const u = new URL(q.url, 'http://x'), p = u.pathname;
  try {
    if (p === '/__board.html') return send(200, MIME['.html'], PAGE);
    if (p.startsWith('/api/')) {
      let raw = ''; for await (const c of q) raw += c;
      let b = {}; try { b = raw ? JSON.parse(raw) : {}; } catch {}
      if (p === '/api/ops/plan') return send(200, MIME['.json'], J(await planFor(u.searchParams.get('period') || 'week')));
      if (p === '/api/ops/realtime') return send(200, MIME['.json'], J({ ok: false }));
      if (p === '/api/board-event') return send(200, MIME['.json'], J({ ok: true, events: { aaaaaaaa: { name: 'נעמה ונעם בדיקה', occasion: 'חתונה', date: add(TODAY, 12), waves: { 1: add(TODAY, -2) } }, bbbbbbbb: { name: 'דנה ויואב בדיקה', occasion: 'חתונה', date: add(TODAY, 20), waves: {} } } }));
      if (p === '/api/board-send') { const r = await handleBoardSend(new Request('http://x/api/board-send', { method: 'POST', body: J(b) }), env, '', deps); return send(r.status, MIME['.json'], await r.text()); }
      return send(404, MIME['.json'], J({ ok: false, error: 'unknown-route' }));
    }
    const f = path.join(root, decodeURIComponent(p));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, 'text/plain', 'no');
    return send(200, MIME[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f));
  } catch (e) { return send(500, 'text/plain', String(e && e.stack)); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const ORIGIN = 'http://127.0.0.1:' + server.address().port;

let pass = 0, fail = 0; const fails = [];
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; fails.push(name); console.log('  FAIL ' + name + (extra ? '  → ' + extra : '')); } };
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
const outside = [];
async function open(w, h, qs = '') {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'he-IL' });
  const page = await ctx.newPage();
  page.on('request', r => { if (!r.url().startsWith(ORIGIN) && !r.url().startsWith('data:')) outside.push(r.url()); });
  await page.goto(ORIGIN + '/__board.html' + qs);
  await page.waitForSelector('.wk-day.today', { timeout: 15000 });
  await page.waitForFunction(() => !/מעדכן/.test((document.querySelector('[data-fr-now]') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  return page;
}
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '-TEST.png') }); };
const errs = page => page.evaluate(() => window.__errs);

try {
  /* ── A. desktop: the resend row on today, then the whole "+" flow ── */
  const d = await open(1440, 900);
  const todayCol = d.locator(`section[data-day="${TODAY}"]`);
  const rowTxt = (await todayCol.locator('.wk-it').allInnerTexts()).join(' | ');
  ok('A1 today shows "שליחה חוזרת למי שנכשל · 25"', /שליחה חוזרת למי שנכשל\s·\s25/.test(rowTxt), rowTxt);
  ok('A2 the row has planned 25, sent 10, delivered 8, failed 1', /10\s*נשלחו מתוך 25/.test(rowTxt) && /נמסרו 8/.test(rowTxt) && /נכשלו 1/.test(rowTxt), rowTxt);
  ok('A3 the wave\'s own day still shows the wave, not a resend', !/שליחה חוזרת/.test((await d.locator(`section[data-day="${add(TODAY, -2)}"]`).allInnerTexts()).join(' ')));
  ok('A4 the "+" button is there', await d.locator('.wk-add').isVisible());
  await shot(d, 'board-1440x900-light');
  const dayBtns = await d.locator('.wk-dadd').evaluateAll(els => els.map(e => ({ day: e.dataset.add, w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height, label: e.getAttribute('aria-label') })));
  ok('A5 every day "+" is at least 44x44 and named', dayBtns.length > 0 && dayBtns.every(b => b.w >= 44 && b.h >= 44 && /הוספת שליחה ליום/.test(b.label)), J(dayBtns));
  ok('A6 no "+" on a day that passed', dayBtns.every(b => b.day >= TODAY));
  const target = (dayBtns.find(b => b.day > TODAY) || {}).day || '';
  if (target) await d.locator(`.wk-dadd[data-add="${target}"]`).click(); else await d.locator('.wk-add').click();
  await d.waitForSelector('.wk-bs [data-ev]');
  ok('B1 step 1 asks for the event and lists both', (await d.locator('.wk-bs [data-ev]').count()) === 2 && /שלב 1 מתוך 3/.test(await d.locator('.wk-bs').innerText()));
  await d.locator('.wk-bs [data-ev="aaaaaaaa"]').click();
  await d.waitForSelector('.wk-bs [data-kind]');
  ok('B2 step 2 offers the event\'s messages and a new text', (await d.locator('.wk-bs [data-kind]').count()) === 3);
  await d.locator('.wk-bs [data-kind="custom"]').click();
  const days = await d.locator('.wk-bs [data-day]').evaluateAll(els => els.map(e => e.dataset.day));
  ok('B3 a new text cannot be put on today: the first day offered is after today', days.length > 0 && days.every(x => x > TODAY), J(days.slice(0, 3)));
  ok('B4 "המשך" is closed until there is a text', await d.locator('.wk-bs [data-next]').isDisabled());
  await d.locator('.wk-bs [data-text]').fill('שלום, רצינו לעדכן שהאירוע מתחיל בשעה שמונה בערב. מחכים לכם!');
  ok('B5 with a text it opens', !(await d.locator('.wk-bs [data-next]').isDisabled()));
  await shot(d, 'add-step2-1440x900-light');
  const chosen = await d.locator('.wk-bs [data-day][aria-pressed="true"]').getAttribute('data-day');
  await d.locator('.wk-bs [data-next]').click();
  await d.waitForSelector('.wk-bs [data-rule]');
  ok('B6 step 3 has the four choices', (await d.locator('.wk-bs [data-rule]').count()) === 4);
  ok('B7 "save" is closed before a choice', await d.locator('.wk-bs [data-save]').isDisabled());
  await d.locator('.wk-bs [data-rule="failed"]').click();
  await d.waitForFunction(() => /אורחים שנכשלו/.test((document.querySelector('.wk-bs [data-sum]') || {}).textContent || ''));
  const sum = await d.locator('.wk-bs [data-sum]').innerText();
  ok('B8 the summary line: event · message · 5 failed guests · day', /נעמה ונעם בדיקה · הודעה חדשה · 5 אורחים שנכשלו · יום/.test(sum), sum);
  ok('B9 the dead number is said, not sent to', /1 מספרים שנפסלו סופית/.test(sum), sum);
  await shot(d, 'add-step3-1440x900-light');
  await d.locator('.wk-bs [data-save]').click();
  await d.waitForFunction(() => /השליחה נשמרה/.test((document.querySelector('.wk-bs') || {}).textContent || ''));
  ok('B10 the end screen says what was saved and that Meta has to approve', /ממתין לאישור/.test(await d.locator('.wk-bs').innerText()));
  ok('B11 the text went to the (fake) Meta once, as UTILITY, named for the event', metaCalls.length === 1 && metaCalls[0][1].category === 'UTILITY' && metaCalls[0][1].name === 'ishur_b_aaaaaaaa_1', J(metaCalls.map(c => c[1].name)));
  await d.locator('.wk-bs [data-close]').click();
  const jobRow = d.locator(`section[data-day="${chosen}"] .wk-it[data-id^="bs:"]`);
  ok('C1 the board shows the added send on its day at once', (await jobRow.count()) === 1, chosen);
  const jt = (await jobRow.innerText().catch(() => ''));
  ok('C2 with Meta\'s state "ממתין לאישור" and who it is for', /מטא: ממתין לאישור/.test(jt) && /5 אורחים שנכשלו/.test(jt), jt);
  await shot(d, 'board-after-add-1440x900-light');
  /* the server's own rule, whatever the screen sends */
  const direct = await d.evaluate(async today => (await fetch('/api/board-send', { method: 'POST', body: JSON.stringify({ admin_key: 'lead', action: 'create', tok8: 'aaaaaaaa', kind: 'custom', rule: 'all', day: today, text: 'שלום, רצינו לעדכן שהאירוע מתחיל בשעה שמונה בערב.' }) })).json(), TODAY);
  ok('C3 the server refuses a new text for today', direct.ok === false && direct.error === 'custom-from-tomorrow' && metaCalls.length === 1, J(direct));
  /* a reload: the row now comes from the plan itself */
  await d.reload(); await d.waitForSelector('.wk-day');
  await d.waitForSelector(`section[data-day="${chosen}"] .wk-it[data-id^="bs:"]`);
  ok('C4 after a reload the row is still there, once', (await d.locator('.wk-it[data-id^="bs:"]').count()) === 1);
  await d.locator('.wk-it[data-id^="bs:"]').click();
  await d.waitForSelector('[data-cancel]');
  const sheetTxt = await d.locator('.wk-sh').innerText();
  ok('C5 the row opens with the text, the state and a cancel button', /הנוסח/.test(sheetTxt) && /אישור מטא/.test(sheetTxt) && /ביטול השליחה/.test(sheetTxt));
  await shot(d, 'job-sheet-1440x900-light');
  await d.locator('[data-cancel]').click();
  ok('C6 cancel asks once more', /לחיצה נוספת/.test(await d.locator('[data-cancel]').innerText()));
  await d.locator('[data-cancel]').click();
  await d.waitForFunction(() => !document.querySelector('.wk-it[data-id^="bs:"]'));
  ok('C7 after cancel the row is gone', (await d.locator('.wk-it[data-id^="bs:"]').count()) === 0);
  const radius = await d.evaluate(() => { const b = document.querySelector('.wk-add'); return parseFloat(getComputedStyle(b).borderRadius); });
  ok('C8 the "+" button: 44px high, radius 8px or less', (await d.locator('.wk-add').boundingBox()).height >= 44 && radius <= 8, String(radius));
  ok('C9 no page error on desktop', (await errs(d)).length === 0, J(await errs(d)));
  await d.context().close();

  /* ── D. phone: the same flow with a chosen guest, light and dark ── */
  const m = await open(390, 844);
  ok('D1 phone: today\'s resend row is visible', /שליחה חוזרת למי שנכשל\s·\s25/.test(await m.locator(`section[data-day="${TODAY}"]`).innerText()));
  ok('D2 phone: no sideways scroll', await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await shot(m, 'board-390x844-light');
  await m.locator('.wk-add').click();
  await m.waitForSelector('.wk-bs [data-ev]');
  await shot(m, 'add-step1-390x844-light');
  await m.locator('.wk-bs [data-ev="aaaaaaaa"]').click();
  await m.waitForSelector('.wk-bs [data-kind]');
  await m.locator('.wk-bs [data-kind="invite"]').click();
  const mdays = await m.locator('.wk-bs [data-day]').evaluateAll(els => els.map(e => e.dataset.day));
  const sat = mdays.filter(x => new Date(x + 'T12:00:00Z').getUTCDay() === 6);
  ok('D3 no Saturday among the days', mdays.length > 0 && sat.length === 0, J(sat));
  const small = await m.locator('.wk-bs .ic-opt, .wk-bs [data-day], .wk-bs .ic-btn').evaluateAll(els => els.filter(e => e.getBoundingClientRect().height < 44).map(e => e.textContent.slice(0, 20)));
  ok('D4 phone: every control in the dialog is at least 44px high', small.length === 0, J(small));
  await m.locator('.wk-bs [data-next]').click();
  await m.waitForSelector('.wk-bs [data-rule]');
  await m.locator('.wk-bs [data-rule="one"]').click();
  await m.waitForSelector('.wk-bs [data-g]');
  const gtxt = await m.locator('.wk-bs [data-list]').innerText();
  ok('D5 the guest list has no full phone and not the guest who said no', !/9725\d{8}/.test(gtxt) && !/רות בדיקה/.test(gtxt));
  await m.locator('.wk-bs [data-q]').fill('יואב');
  await m.locator('.wk-bs [data-g]').first().check();
  await m.waitForFunction(() => /יואב בדיקה/.test((document.querySelector('.wk-bs [data-sum]') || {}).textContent || ''));
  ok('D6 one guest: the summary names him', /נעמה ונעם בדיקה · הזמנה · יואב בדיקה · יום/.test(await m.locator('.wk-bs [data-sum]').innerText()), await m.locator('.wk-bs [data-sum]').innerText());
  await shot(m, 'add-step3-390x844-light');
  ok('D7 no page error on the phone', (await errs(m)).length === 0, J(await errs(m)));
  await m.context().close();

  const dk = await open(390, 844, '?theme=dark');
  await dk.locator('.wk-add').click(); await dk.waitForSelector('.wk-bs [data-ev]');
  await dk.locator('.wk-bs [data-ev="aaaaaaaa"]').click(); await dk.waitForSelector('.wk-bs [data-kind]');
  await dk.locator('.wk-bs [data-kind="custom"]').click();
  await shot(dk, 'add-step2-390x844-dark');
  await dk.context().close();
  const dd = await open(1440, 900, '?theme=dark'); await shot(dd, 'board-1440x900-dark'); await dd.context().close();

  /* ── E. a team member who is not owner / manager ── */
  const r = await open(1440, 900, '?as=rep');
  ok('E1 a team member without the right sees the board', /שליחה חוזרת למי שנכשל/.test(await r.locator('#week').innerText()));
  ok('E2 and no "+" at all', (await r.locator('[data-add]').count()) === 0);
  await r.context().close();

  ok('F1 nothing was handed to a sender', sends.length === 0, String(sends.length));
  ok('F2 the browser asked no host but this server', outside.length === 0, J(outside.slice(0, 3)));
} catch (e) { fail++; fails.push('crash: ' + (e && e.message)); console.log('  CRASH ' + (e && e.stack)); }
await browser.close(); server.close();
console.log(`\nsend-board-plus-check: ${pass} passed, ${fail} failed` + (fails.length ? '\n  ' + fails.join('\n  ') : ''));
process.exit(fail ? 1 : 0);
