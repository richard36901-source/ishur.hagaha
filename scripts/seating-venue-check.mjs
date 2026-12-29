// PW_PATH=…/playwright/index.mjs node scripts/seating-venue-check.mjs
// 29/12/26 seating + halls + the door, in a real browser at 390x844 and 1440x900. Fake names and phones only.
//   · seating.html: search by phone digits, jump to the table, one step back, free seats in words, a whole table moved,
//     a file from the hall (tables, then who sits where) with its preview
//   · the board's "קישור לאולם" → hall.html: totals, by table, A-Z, search, no phones, off = the page stops opening
//   · door.html: search, one tap, the count stepper, undo, a tap made with no connection is sent when it returns,
//     a second phone sees it, "not on the list"
// /api/hall-*, /api/door run the REAL handlers of worker/venue.js over a KV kept in memory; the rest is answered here.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const PW = process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const { buildDashboard } = await import(path.join(root, 'worker/dashboard.js'));
const V = await import(path.join(root, 'worker/venue.js'));
const { parseGuestFile } = await import(path.join(root, 'worker/parse.js'));
const SHOTS = process.env.SHOTS || path.join(os.homedir(), 'WA AUTOSCALE/.sdlc/seating-venue/shots'); fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0; const ok = (c, name, extra = '') => { if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 300) + ']' : '')); };
const T = 'aaaaaaaa-2222-3333-4444-555555555555', SID = 'ab'.repeat(12), SID2 = 'cd'.repeat(12), HP = '972500000777', HP2 = '972500000778';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const FIRST = ['דנה', 'אבי', 'טל', 'רון', 'נועה', 'גיל', 'מיכל', 'יואב', 'שירה', 'איתי'], LAST = ['בדיקה', 'לדוגמה', 'ניסיון', 'מבחן'];

function world() {
  const ev = Array(47).fill(''); ev[1] = T; ev[2] = 'בדיקה'; ev[3] = '0500000001'; ev[4] = 'אולם לדוגמה'; ev[5] = 'חתונה'; ev[6] = today; ev[7] = 'כן'; ev[31] = 'הכל כלול'; ev[34] = 'דנה ואבי בדיקה'; ev[36] = '19:30'; ev[39] = '2026-11-20';
  const rows = [];
  for (let i = 0; i < 40; i++) {
    const r = Array(47).fill(''); r[2] = 'G-aaaaaaaa-' + (i + 1); r[3] = FIRST[i % 10] + ' ' + LAST[Math.floor(i / 10)]; r[4] = '9725000001' + String(i).padStart(2, '0'); r[5] = String(1 + (i % 4));
    r[15] = i % 9 === 8 ? 'לא מגיע' : i % 7 === 6 ? '' : 'מגיע'; r[13] = r[15] === 'מגיע' ? r[5] : ''; r[28] = T; r[30] = i < 24 && r[15] === 'מגיע' ? String(1 + (i % 4)) : '';
    rows.push(r);
  }
  const m = new Map(), meta = new Map();
  const kv = { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o) => { m.set(k, String(v)); if (o && o.metadata) meta.set(k, o.metadata); }, delete: async k => { m.delete(k); meta.delete(k); },
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) };
  m.set('seatplan:' + T, JSON.stringify({ tables: [1, 2, 3, 4].map((n, i) => ({ name: String(n), shape: 'round', x: 60 + i * 170, y: 90, w: 120, h: 120, cap: n === 1 ? 10 : 20 })), groups: {}, items: [], splits: {} }));
  m.set('staffsid:' + SID, HP); m.set('staff:' + HP, JSON.stringify({ name: 'הילה בדיקה' })); m.set('staffsid:' + SID2, HP2); m.set('staff:' + HP2, JSON.stringify({ name: 'מור בדיקה' }));
  m.set('hostessbook:' + T, JSON.stringify({ date: today, name: 'דנה ואבי בדיקה' })); m.set('hostassign:' + T.slice(0, 8), JSON.stringify([HP, HP2]));
  const w = { ev, rows, kv, env: { RATE: kv }, calls: [], doorDown: false, outside: [] };
  w.snap = () => ({ events: { values: [ev] }, guests: { values: rows } });
  w.deps = { okJson: o => new Response(JSON.stringify(o), { status: 200 }), deny: (s, e) => new Response(JSON.stringify({ ok: false, error: e }), { status: s }), overBudget: async () => false,
    tokenRecord: async (e, t) => (t === T ? { phone: '972500000001' } : null), readSnapshot: async () => w.snap(), parseGuestFile, ilDate: () => today, logEvent: async () => {},
    kvPrefixPar: async (env, prefix) => { const o = {}; for (const [k, v] of m) if (k.startsWith(prefix)) o[k.slice(prefix.length)] = v; return o; },
    guestKnown: async (e, tok, gid) => rows.some(r => r[2] === gid) };
  return w;
}
const REAL = { '/api/hall-import': 'handleHallImport', '/api/hall-link': 'handleHallLink', '/api/hall-view': 'handleHallView', '/api/door': 'handleDoor' };
async function wire(ctx, w) {
  await ctx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) { w.outside.push(u.href); return route.abort(); }
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H });
    if (REAL[u.pathname]) {
      if (u.pathname === '/api/door' && w.doorDown) return route.abort('internetdisconnected');
      const res = await V[REAL[u.pathname]](new Request('https://go.test' + u.pathname, { method: 'POST', headers: { 'content-type': rq.headers()['content-type'] || 'application/json', 'CF-Connecting-IP': '1.1.1.1' }, body: rq.postDataBuffer() }), w.env, '', w.deps);
      const body = await res.text(); w.calls.push({ path: u.pathname, status: res.status, body });
      return route.fulfill({ status: res.status, body, headers: { ...H, 'Content-Type': 'application/json' } });
    }
    let b = {}; try { b = JSON.parse(rq.postData() || '{}'); } catch {}
    w.calls.push({ path: u.pathname, body: b });
    let j = { ok: true };
    if (u.pathname === '/api/status') { j = buildDashboard(T, w.snap(), 0, { 1: 1 }); j.guests.forEach(g => { g.arrived = Number(w.kv.m.get('arrived:' + T + ':' + g.id)) || 0; }); j.checkin = { enabled: false, hostess: true, event_day: false, arrived_total: 0, arrived_people: 0 }; }
    else if (u.pathname === '/api/seatplan') j = b.tables ? { ok: true } : { ok: true, ...JSON.parse(w.kv.m.get('seatplan:' + T)) };
    else if (u.pathname === '/api/seating') { (b.assignments || []).forEach(a => { const r = w.rows.find(x => x[2] === a.id); if (r) r[30] = a.table; }); j = { ok: true, updated: (b.assignments || []).length }; }
    else if (u.pathname === '/api/checkin') j = { ok: true, arrived: {} };
    return route.fulfill({ status: 200, json: j, headers: H });
  });
}
const br = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
const shot = (p, name, vp) => p.screenshot({ path: path.join(SHOTS, `${name}-${vp.width}x${vp.height}-TEST.png`) });
const errs = [];
const page = async (ctx) => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); return p; };

for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  const phone = vp.width < 700, tag = vp.width + ': ';
  console.log('── ' + vp.width + 'x' + vp.height);
  const w = world();
  const ctx = await br.newContext({ viewport: vp, colorScheme: phone ? 'dark' : 'light' }); await wire(ctx, w);
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_seat_guide', '1'); localStorage.setItem('ishur_tour_dashboard', '1'); localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'no', until: Date.now() + 864e5 })); localStorage.setItem('ishur_consent_ok:aaaaaaaa-2222-3333-4444-555555555555', '1'); } catch (e) {} });

  /* ── seating ── */
  let p = await page(ctx);
  await p.goto(base + '/seating.html?t=' + T); await p.waitForSelector('#list .g[data-id]', { state: 'attached', timeout: 15000 });
  const toGuests = async () => { if (phone) await p.evaluate(() => { const r = document.querySelector('#viewSeg input[value="guests"]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }); };
  const saved = () => p.waitForFunction(() => /נשמר/.test(document.getElementById('save').textContent), null, { timeout: 15000 }).catch(() => {});
  await toGuests();
  await p.fill('#q', '0105'); await p.waitForTimeout(250);
  ok(await p.locator('#list .g[data-id]').count() === 1 && (await p.locator('#list .g[data-id]').getAttribute('data-id')) === 'G-aaaaaaaa-6', tag + 'the last 4 phone digits find the one guest', await p.locator('#list').innerText());
  await p.fill('#q', 'טל ניס'); await p.waitForTimeout(250);
  ok(await p.locator('#list .g[data-id]').count() === 1, tag + 'a part of the name finds the guest');
  await p.fill('#q', 'דנה בדיקה'); await p.waitForTimeout(250);
  await p.locator('#list .g[data-id="G-aaaaaaaa-1"] button.at').click(); await p.waitForTimeout(350);
  ok(await p.evaluate(() => !!document.querySelector('.tbl.flash, .tl-card.flash')), tag + 'a tap on the table badge shows the table');
  await shot(p, 'seating-jump', vp);
  await p.fill('#q', '').catch(() => {}); await p.waitForTimeout(200);
  /* free seats in words */
  if (phone) await p.evaluate(() => { const r = document.querySelector('#viewSeg input[value="list"]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); });
  else await p.locator('#viewBtn').click();
  await p.waitForSelector('#tlist .tl-card');
  const freeTxt = await p.locator('#tlist .tl-free').allInnerTexts();
  ok(freeTxt.length === 4 && freeTxt.every(t => /נשאר|מלא|יותר ממספר/.test(t)), tag + 'every table says its free seats in words', freeTxt.join(' | '));
  await shot(p, 'seating-tables', vp);
  /* move a whole table, then one step back */
  const before = await p.evaluate(() => [...document.querySelectorAll('#tlist .tl-card')].map(c => c.querySelector('.tl-h').innerText.replace(/\s+/g, ' ')));
  const at = n => w.rows.filter(r => r[30] === n).length, n1 = at('1'), n2 = at('2');
  await p.locator('#tlist .tl-card [data-open]').first().click(); await p.waitForSelector('#tdMoveAll');
  await p.locator('#tdMoveAll').click(); await p.waitForSelector('.sd-chips [data-tn="2"]');
  await p.locator('.sd-chips [data-tn="2"]').click(); await p.waitForTimeout(1800); await saved();
  ok(n1 > 1 && at('1') === 0 && at('2') === n1 + n2, tag + 'a whole table moves to another table in one action and is saved', `before ${n1}+${n2}, now at 1: ${at('1')}, at 2: ${at('2')}`);
  ok(await p.locator('#undo').isVisible(), tag + 'the undo button shows after a change');
  ok((await p.locator('#save').innerText()).includes('נשמר'), tag + 'the save state says נשמר', await p.locator('#save').innerText());
  await p.locator('#undo').click(); await p.waitForTimeout(1800); await saved();
  ok(at('1') === n1 && at('2') === n2, tag + 'one step back returns the table and saves it', `at 1: ${at('1')}, at 2: ${at('2')}`);
  ok(JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('#tlist .tl-card')].map(c => c.querySelector('.tl-h').innerText.replace(/\s+/g, ' ')))) === JSON.stringify(before), tag + 'the tables list reads as before the move');
  /* a file from the hall: tables */
  const openHall = async () => { if (phone) { await p.locator('#moreM').click(); await p.locator('[data-do="hallBtn"]').click(); } else await p.locator('#hallBtn').click(); await p.waitForSelector('#hiFile'); };
  await openHall();
  await shot(p, 'seating-hall-import', vp);
  await p.setInputFiles('#hiFile', { name: 'hall-tables-TEST.csv', mimeType: 'text/csv', buffer: Buffer.from('\ufeffמקומות,מספר שולחן\n12,1\n20,2\n14,5\n14,6\n16,אבירים\n') });
  await p.waitForSelector('#hiSum');
  ok((await p.locator('#hiSum').innerText()) === '3 שולחנות חדשים, 1 יעודכנו', tag + 'the table file preview: 3 new, 1 updated', await p.locator('#hiSum').innerText());
  await shot(p, 'seating-hall-tables-preview', vp);
  await p.locator('#hiGo').click(); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.querySelectorAll('#tlist .tl-card').length || document.querySelectorAll('.tbl').length) === 7, tag + 'the tables are in the arrangement (7)');
  /* a file from the hall: who sits where */
  await openHall();
  await p.setInputFiles('#hiFile', { name: 'hall-seating-TEST.csv', mimeType: 'text/csv', buffer: Buffer.from('\ufeffשולחן,טלפון,שם מלא\n5,050-0000125,שם אחר\n6,,יואב ניסיון\n5,,לא קיים בדיקה\n9,0500000199,אורח זר\n1,0500000100,דנה בדיקה\n') });
  await p.waitForSelector('#hiSum');
  ok((await p.locator('#hiSum').innerText()) === '2 יעודכנו, 2 לא נמצאו', tag + 'the seating file preview: "2 יעודכנו, 2 לא נמצאו"', await p.locator('#hiSum').innerText());
  ok(!/0500000199|972500000199/.test(await p.locator('#hallDlg').innerText().catch(() => p.locator('body').innerText())), tag + 'the preview shows no full phone');
  await shot(p, 'seating-hall-assign-preview', vp);
  ok(w.rows[25][30] === '' && w.rows[27][30] === '', tag + 'nothing is written before the approval');
  await p.locator('#hiGo').click(); await p.waitForTimeout(1800); await saved();
  ok(w.rows[25][30] === '5' && w.rows[27][30] === '6', tag + 'after approval the two guests sit at the hall\'s tables, saved', w.rows[25][30] + ' / ' + w.rows[27][30]);
  await p.locator('#undo').click(); await p.waitForTimeout(1800); await saved();
  ok(w.rows[25][30] === '' && w.rows[27][30] === '', tag + 'the import is undone in one step', JSON.stringify([w.rows[25][30], w.rows[27][30], await p.locator('#save').innerText()]));
  /* keyboard + targets */
  await toGuests(); if (!phone) await p.locator('#viewBtn').click();
  const kb = await p.evaluate(() => { const r = document.querySelector('#list .g[data-id]'); return { tab: r.tabIndex, h: Math.min(...[...document.querySelectorAll('#list .g button.at')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect().height)) }; });
  ok(kb.tab === 0 && (!phone || kb.h >= 44), tag + 'guest rows take the keyboard; on a phone the table badge is 44px high', JSON.stringify(kb));
  await p.locator('#list .g[data-id]').first().focus(); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  ok(await p.locator('#stn').count() === 1 || await p.evaluate(() => !!document.querySelector('.g.sel, .g.pick, #seatDlg')), tag + 'Enter on a guest row opens the seating action');
  await p.keyboard.press('Escape'); await shot(p, 'seating-guests', vp); await p.close();

  /* ── the hall link ── */
  p = await page(ctx);
  await p.goto(base + '/dashboard.html?t=' + T); await p.waitForSelector('#hallLink', { state: 'attached', timeout: 20000 }); await p.waitForTimeout(1200);
  await p.evaluate(() => { const b = document.getElementById('hallLink'); b.scrollIntoView({ block: 'center' }); b.click(); });
  await p.waitForSelector('#hlOn'); await shot(p, 'board-hall-link-off', vp);
  await p.locator('#hlOn').click(); await p.waitForSelector('#hlUrl');
  const link = await p.inputValue('#hlUrl');
  ok(/\/hall\.html\?h=[0-9a-f]{32}$/.test(link) && !link.includes('aaaaaaaa'), tag + 'the board makes a link with a random id, not the board token', link.replace(/h=.*/, 'h=…'));
  ok(!(await p.isChecked('#hlPh')), tag + 'phones are off by default');
  await shot(p, 'board-hall-link-on', vp);
  const hp = await page(ctx); w.outside.length = 0; const hallOut = []; hp.on('request', q => { const u = new URL(q.url()); if (u.origin !== base && !u.pathname.startsWith('/api/hall-view')) hallOut.push(u.href); });
  await hp.goto(link); await hp.waitForSelector('.tb', { timeout: 10000 });
  const htxt = await hp.locator('body').innerText();
  ok(/דנה ואבי בדיקה/.test(htxt) && /מקומות שאושרו/.test(htxt) && await hp.locator('.tb').count() >= 4, tag + 'the hall page shows the event, the totals and the tables');
  ok(!/\d{7,}/.test(htxt) && !/05\d-?\d{7}/.test(htxt), tag + 'no phone number on the hall page');
  ok(!(await hp.content()).includes(T) && !w.calls.filter(c => c.path === '/api/hall-view').some(c => c.body.includes('aaaaaaaa')), tag + 'no board token and no guest id reach the hall page');
  const meta = await hp.evaluate(() => ({ robots: document.querySelector('meta[name=robots]').content, ref: document.querySelector('meta[name=referrer]').content }));
  ok(/noindex/.test(meta.robots) && meta.ref === 'no-referrer' && !hallOut.length, tag + 'noindex, no-referrer, the hall page asks nothing from outside but its own list', JSON.stringify(meta) + ' ' + hallOut.join(','));
  await shot(hp, 'hall-tables', vp);
  await hp.fill('#q', 'נועה'); await hp.waitForTimeout(200);
  ok((await hp.locator('.tb li').count()) >= 1 && (await hp.locator('.tb li').allInnerTexts()).every(t => t.includes('נועה')), tag + 'the hall search finds a guest');
  await hp.fill('#q', ''); await hp.locator('[data-v="az"]').click(); await hp.waitForSelector('.az');
  const az = (await hp.locator('.az li:not(.lt) > span:first-child').allInnerTexts()).map(s => s.trim());
  ok(az.length > 10 && JSON.stringify(az) === JSON.stringify([...az].sort((a, b) => a.localeCompare(b, 'he'))), tag + 'the A-Z list is in order with the table beside each name', az.length);
  await shot(hp, 'hall-az', vp);
  ok(await hp.evaluate(() => [...document.querySelectorAll('.btn,.seg button,.bar input')].every(e => e.getBoundingClientRect().height >= 44)), tag + 'hall page controls are 44px or more');
  /* phones on, then the link off */
  await p.locator('#hlPh').check({ force: true }); await p.waitForTimeout(400);
  await hp.reload(); await hp.waitForSelector('.tb');
  ok(/050-0000100/.test(await hp.locator('body').innerText()), tag + 'with the event\'s switch on the hall sees phones');
  await p.locator('#hlOff').click(); await p.waitForSelector('#hlOn');
  await hp.reload(); await hp.waitForSelector('#off:not([hidden])');
  ok(!(await hp.locator('#app').isVisible()) && !/שגיאה|error/i.test(await hp.locator('body').innerText()), tag + 'switched off: the page stops opening, in plain words', (await hp.locator('#off').innerText()));
  await shot(hp, 'hall-off', vp); await hp.close(); await p.close();

  /* ── the door ── */
  const d1 = await page(ctx);
  await d1.goto(base + '/door.html?s=' + SID); await d1.waitForSelector('#out .g', { timeout: 10000 }).catch(async () => { console.log('    door did not open: ' + (await d1.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 200) + ' · ' + JSON.stringify(w.calls.filter(c => c.path === '/api/door').slice(-1)).slice(0, 300) + ' · ' + errs.join('|')); });
  ok(!(await d1.content()).includes(T) && !w.calls.filter(c => c.path === '/api/door').some(c => c.body.includes(T) || /9725\d{8}/.test(c.body)), tag + 'the door gets no board token and no full phone');
  await shot(d1, 'door-list', vp);
  await d1.fill('#q', 'ד'); await d1.waitForTimeout(150);
  ok(await d1.locator('#out .g').count() === 0, tag + 'one letter does not search yet');
  await d1.fill('#q', 'דנ'); await d1.waitForTimeout(200);
  ok(await d1.locator('#out .g').count() === 4, tag + 'two letters find the guests', await d1.locator('#out .g').count());
  await d1.fill('#q', '0101'); await d1.waitForTimeout(200);
  const one = d1.locator('#out .g');
  ok(await one.count() === 1 && /אבי בדיקה/.test(await one.innerText()) && /שולחן\s*2/.test(await one.innerText()) && /2 אנשים/.test(await one.innerText()), tag + 'the last 4 digits find the guest with table and party size', (await one.allInnerTexts()).join(' / ').replace(/\s+/g, ' '));
  const sz = await d1.evaluate(() => { const b = document.querySelector('#out .go').getBoundingClientRect(), q = document.getElementById('q').getBoundingClientRect(); return { go: [b.width, b.height], q: q.height }; });
  ok(sz.go[0] >= 44 && sz.go[1] >= 44 && sz.q >= 56, tag + 'large touch targets', JSON.stringify(sz));
  await shot(d1, 'door-search', vp);
  await one.locator('[data-go]').click(); await d1.waitForTimeout(900);
  ok(w.kv.m.get('arrived:' + T + ':G-aaaaaaaa-2') === '2', tag + 'one tap marks the whole party, on the board\'s own key', w.kv.m.get('arrived:' + T + ':G-aaaaaaaa-2'));
  await one.locator('[data-step="-1"]').click(); await d1.waitForTimeout(900);
  ok(w.kv.m.get('arrived:' + T + ':G-aaaaaaaa-2') === '1' && /1\s*מתוך 2/.test(await one.innerText()), tag + 'the stepper sets 1 of 2');
  await shot(d1, 'door-marked', vp);
  await d1.locator('#undoB').click(); await d1.waitForTimeout(900);
  ok(w.kv.m.get('arrived:' + T + ':G-aaaaaaaa-2') === '2', tag + 'undo returns the count before the last tap');
  /* a second phone */
  const ctx2 = await br.newContext({ viewport: vp, colorScheme: 'dark' }); await wire(ctx2, w);
  const d2 = await page(ctx2); await d2.goto(base + '/door.html?s=' + SID2); await d2.waitForSelector('#out .g');
  await d2.fill('#q', 'טל בדיקה'); await d2.waitForTimeout(200);
  const t0 = Date.now(); await d2.locator('#out .g [data-go]').click();
  await d1.fill('#q', 'טל בדיקה');
  await d1.waitForFunction(() => { const r = document.querySelector('#out .g'); return r && r.classList.contains('in'); }, null, { timeout: 9000 }).catch(() => {});
  const lag = Date.now() - t0;
  ok(await d1.locator('#out .g.in').count() === 1 && lag < 7000, tag + 'a mark on a second phone shows on the first within a few seconds', lag + ' ms');
  /* no connection */
  w.doorDown = true;
  await d1.fill('#q', 'רון בדיקה'); await d1.waitForTimeout(200);
  await d1.locator('#out .g [data-go]').click(); await d1.waitForTimeout(700);
  ok(!w.kv.m.has('arrived:' + T + ':G-aaaaaaaa-4') && await d1.locator('#out .g.in').count() === 1 && await d1.locator('#net').isVisible(), tag + 'no connection: the tap shows as marked and waits', await d1.locator('#net').innerText().catch(() => ''));
  await shot(d1, 'door-offline', vp);
  await d1.reload(); await d1.waitForSelector('#out .g'); await d1.fill('#q', 'רון בדיקה'); await d1.waitForTimeout(200);
  ok(await d1.locator('#out .g.in').count() === 1, tag + 'still marked after the page reloads with no connection');
  w.doorDown = false;
  await d1.waitForFunction(() => document.getElementById('net').hidden, null, { timeout: 12000 }).catch(() => {});
  ok(w.kv.m.get('arrived:' + T + ':G-aaaaaaaa-4') === '4', tag + 'the tap is sent when the connection returns', String(w.kv.m.get('arrived:' + T + ':G-aaaaaaaa-4')));
  /* not on the list */
  await d1.fill('#q', 'סבתא לדוגמה'); await d1.waitForTimeout(200);
  await d1.locator('#addB').click(); await d1.waitForSelector('#aName');
  ok(await d1.inputValue('#aName') === 'סבתא לדוגמה', tag + '"not on the list" opens with the searched name');
  await d1.locator('#aPlus').click(); await d1.fill('#aTable', '3'); await d1.locator('#aSave').click(); await d1.waitForTimeout(1200);
  const xk = [...w.kv.m.keys()].filter(k => k.startsWith('doorx:' + T + ':'));
  ok(xk.length === 1 && w.rows.length === 40 && /סבתא לדוגמה/.test(await d1.locator('#out').innerText()), tag + 'the entry is on its own list (one key), not a guest row', xk.length + ' key, ' + w.rows.length + ' guest rows');
  await shot(d1, 'door-not-on-list', vp);
  await d2.locator('[data-v="extra"]').click().catch(() => {}); await d2.fill('#q', ''); await d2.locator('[data-v="extra"]').click();
  await d2.waitForFunction(() => /סבתא לדוגמה/.test(document.getElementById('out').innerText), null, { timeout: 9000 }).catch(() => {});
  ok(/סבתא לדוגמה/.test(await d2.locator('#out').innerText()), tag + 'the second phone sees the entry');
  await d1.fill('#q', ''); await d1.locator('[data-v="tables"]').click(); await d1.waitForSelector('#out .tb');
  ok((await d1.locator('#out .tb').allInnerTexts()).some(t => /שולחן 2/.test(t) && /הגיעו 2 מתוך/.test(t.replace(/\s+/g, ' '))), tag + 'the counters per table', (await d1.locator('#out .tb').allInnerTexts()).join(' | ').replace(/\s+/g, ' '));
  ok(/^\d+$/.test((await d1.locator('#cA').innerText()).trim()) && Number(await d1.locator('#cA').innerText()) === 2 + 3 + 4 + 2, tag + 'the live counter: 2 + 3 + 4 marked and 2 not on the list', (await d1.locator('#cA').innerText()) + ' / ' + (await d1.locator('#cE').innerText()));
  await shot(d1, 'door-tables', vp);
  /* the hostess page links to the door, and the old check-in page is as it was */
  const ctx3 = await br.newContext({ viewport: vp }); const sp = await page(ctx3);
  await ctx3.route('**/*', async route => { const u = new URL(route.request().url()); if (u.origin === base) return route.continue(); if (u.pathname === '/api/staff-checkin') return route.fulfill({ status: 200, json: { ok: true, name: 'הילה בדיקה', event: 'דנה ואבי בדיקה', today: [] }, headers: { 'Access-Control-Allow-Origin': '*' } }); return route.abort(); });
  await sp.goto(base + '/staff.html?s=' + SID); await sp.waitForSelector('#doorA:not([hidden])');
  ok((await sp.getAttribute('#doorA', 'href')) === 'door.html?s=' + SID && await sp.locator('#pick [data-k]').count() === 3, tag + 'the hostess page: the door link, and arrive / chuppah / leave as before');
  await shot(sp, 'staff-door-link', vp);
  await ctx3.close(); await ctx2.close(); await ctx.close();
}
ok(!errs.length, 'no page errors', errs.slice(0, 3).join(' | '));
await br.close(); server.close();
console.log(fail ? `\nFAIL (${fail})` : '\nPASS');
process.exit(fail ? 1 : 0);
