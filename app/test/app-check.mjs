#!/usr/bin/env node
/* client-app · loop 1 check (spec P1, P2, P3, P7, P8).
   Serves app/www on http://localhost:4180 (an origin the staging Worker allows), signs in as the demo client on
   go-staging.ishur.io and compares what the screens show with what /api/status answers.

   Needs: worker/.staging.secrets (ADMIN_KEY, to read the demo client's code; STAGING_SECRETS=/path overrides),
          Chrome, playwright (PLAYWRIGHT_PATH=/path/to/playwright/index.mjs when not installed here).
   Exit 0 = every check passed. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WWW = path.join(HERE, '..', 'www');
const SHOTS = path.join(HERE, 'shots');
const BASE = 'https://go-staging.ishur.io';
/* DEMO=2 runs the second demo client, whose guests have mixed answers */
const [PHONE, TOKEN] = process.env.DEMO === '2' ? ['0500000102', 'bbbbbbbb-0000-4000-8000-000000000002'] : ['0500000101', 'aaaaaaaa-0000-4000-8000-000000000001'];
const BAD_WORDS = /שגיאה|error|נכשל|failed|exception/i;

const { chromium } = await import(process.env.PLAYWRIGHT_PATH || 'playwright').catch(() => { console.error('playwright not found: set PLAYWRIGHT_PATH to its index.mjs'); process.exit(2); });
const secretsFile = process.env.STAGING_SECRETS || path.join(HERE, '..', '..', 'worker', '.staging.secrets');
const adminKey = () => { const m = fs.readFileSync(secretsFile, 'utf8').match(/^ADMIN_KEY=(.+)$/m); if (!m) throw new Error('no ADMIN_KEY in ' + secretsFile); return m[1].trim(); };

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log((ok ? 'ok    ' : 'FAIL  ') + name + (detail ? ' · ' + detail : '')); };
const api = async (p, body) => { const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

/* static checks on the source (P7, P8) */
const files = fs.readdirSync(WWW, { recursive: true }).map(f => path.join(WWW, f)).filter(f => /\.(html|css|js)$/.test(f));
const src = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
check('P7 no prices or buy wording in the app', !/₪|מחיר|לרכישה|קנו|שדרג/.test(src));
/* 26/11 Richard briefly lifted the 8px rule ("full Apple"), then chose "Ours, Apple feel": the rule is back */
check('P8 no radius above 8px, no font CDN', !/border-radius:\s*(9|[1-9][0-9])px|fonts\.googleapis/.test(src));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.normalize(path.join(WWW, decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'))));
  if (!p.startsWith(WWW) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(p));
});
await new Promise(r => server.listen(4180, '127.0.0.1', r));

let code = 1;
try {
  const health = await fetch(BASE + '/api/health').then(r => r.json()).catch(() => ({}));
  check('this is the staging worker', health.staging === true, health.worker || '?');
  if (health.staging !== true) throw new Error('not staging: stopping');
  /* staging only: clear this machine's sign-in counters (6 tries an hour per phone), as scripts/staging-check.mjs does */
  const cleared = await api('/api/staging-seed', { admin_key: adminKey(), del_prefixes: ['rl:acctpin', 'acctpinlock:'] });
  check('staging sign-in counters cleared for the run', cleared.status === 200 && cleared.body.ok !== false, 'status ' + cleared.status);
  const PIN = (await api('/api/client-pin', { admin_key: adminKey(), token: TOKEN })).body.pin || '';
  check('the demo client has a sign-in code', /^\d{4}$/.test(PIN));
  const WRONG = PIN === '0001' ? '0002' : '0001';

  /* the truth to compare with: the same data the app reads */
  const sess = (await api('/api/account/pin-login', { phone: PHONE, pin: PIN })).body.session || '';
  const truth = (await api('/api/status', { token: TOKEN, board_session: sess, app: 1 })).body;
  const G = truth.guests || [];
  const afterInvite = (truth.sends || []).some(x => x.key === 'invite' && (x.status === 'sent' || x.status === 'passed'));
  const notReached = g => g.status === 'pending' && (g.sent === 'failed' || g.sent === 'retrying' || ((!g.sent || g.sent === 'none') && afterInvite && !g.self));
  const want = { all: G.length, confirmed: G.filter(g => g.status === 'confirmed').length, undecided: G.filter(g => g.status === 'undecided').length, pending: G.filter(g => g.status === 'pending' || g.status === 'awaiting_call').length, declined: G.filter(g => g.status === 'declined').length, failed: G.filter(notReached).length };
  check('status answered with guests', truth.ok === true && G.length > 5, G.length + ' guests');

  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, locale: 'he-IL' });
  const p = await ctx.newPage();
  const jsErrors = []; p.on('pageerror', e => jsErrors.push(String(e.message)));
  const trackers = []; p.on('request', r => { if (/facebook\.(net|com)|tiktok|googletagmanager|google-analytics|doubleclick|posthog|ishur\.io\/ph\/|ishur\.io\/px(\?|$)/i.test(r.url())) trackers.push(new URL(r.url()).host); });
  await p.goto('http://localhost:4180/', { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#signin:not([hidden])', { timeout: 15000 });
  await p.screenshot({ path: path.join(SHOTS, '1-signin-light.png') });

  /* P1: a wrong code stays on the sign-in screen, quietly */
  await p.fill('#phone', PHONE); await p.fill('#code', WRONG); await p.click('#go');
  await p.waitForSelector('#signinNote:not(:empty)', { timeout: 30000 }).catch(() => {});
  const afterWrong = await p.evaluate(() => ({ signin: !document.getElementById('signin').hidden, text: document.body.innerText }));
  check('P1 wrong code stays on sign-in', afterWrong.signin);
  check('P1 no error wording after a wrong code', !BAD_WORDS.test(afterWrong.text), (afterWrong.text.match(BAD_WORDS) || [''])[0]);

  /* P1: the right code lands on the summary with the event's name */
  await p.fill('#code', PIN); await p.click('#go');
  const inOk = await p.waitForSelector('#tabs:not([hidden])', { timeout: 60000 }).then(() => true, () => false);
  await p.waitForFunction(() => /\d/.test((document.getElementById('kpiAll') || {}).textContent || ''), null, { timeout: 60000 }).catch(() => {});
  const evName = await p.textContent('#evName').catch(() => '');
  const wantName = [truth.event.name1, truth.event.name2].filter(Boolean)[0];
  check('P1 right code opens the summary with the event name', inOk && evName.includes(wantName), evName.trim() + (inOk ? '' : ' · sign-in note: ' + (await p.textContent('#signinNote').catch(() => '')) + ' · ' + jsErrors.join(' | ')));
  const head = await p.evaluate(() => { const b = document.querySelector('#app .brand'), r = b.getBoundingClientRect(); return { text: b.textContent.trim(), off: Math.abs((r.left + r.right) / 2 - innerWidth / 2) }; });
  check('header reads "אישורי הגעה לאירועים - ishur.io" and sits in the middle', head.text === 'אישורי הגעה לאירועים - ishur.io' && head.off <= 2, head.text + ' · ' + head.off.toFixed(1) + 'px off centre');
  /* home is the regular board itself */
  const homeIsBoard = await p.frameLocator('#boardFrame').locator('#kpis .kpi').nth(5).waitFor({ timeout: 60000 }).then(() => true, () => false);
  check('home after sign-in is the regular board, tab "ראשי" lit', homeIsBoard && await p.evaluate(() => !document.getElementById('v-board').hidden && document.querySelector('#tabs .on span').textContent === 'ראשי'));
  /* the board's first-visit tour is skipped for the screenshots, the way a client taps "דלגו על הכל" */
  await p.waitForTimeout(1500);
  await p.frameLocator('#boardFrame').getByText('דלגו על הכל').click({ timeout: 5000 }).catch(() => {});
  { const f0 = p.frames().find(f => /dashboard/.test(f.url())); if (f0) await f0.evaluate(() => window.scrollTo(0, 0)); }
  await p.waitForTimeout(600); await p.screenshot({ path: path.join(SHOTS, '2-home-light.png') });

  /* Round 6 (Richard 20/11): ראשי, מוזמנים and שליחות are three views of the regular board. What each one shows: */
  const fr0 = p.frameLocator('#boardFrame');
  const ALL = ['#kpis', '#giftsCard', '#seatingLink', '#budgetLink', '#lineupLink', '#rows', '#checklistLink', '#replaceLink', '#gaddCard', '#sendsCard', '#mediaCard', '#refCard', '#addonsCard'];
  const visible = async () => { const f = p.frames().find(x => /dashboard/.test(x.url())); return f ? f.evaluate(ss => ss.filter(q => { const el = document.querySelector(q); return !!el && el.getClientRects().length > 0; }), ALL) : ['no frame']; };
  const same = (a, b) => a.length === b.length && b.every(x => a.includes(x));
  let shown = await visible();
  check('R6 ראשי: status, seating, budget and the event schedule; no guest list, no sends, no group link, nothing that sells', same(shown, ['#kpis', '#seatingLink', '#budgetLink', '#lineupLink']), shown.join(' '));
  await p.click('[data-tab=guests]');
  await fr0.locator('#rows .pill').nth(5).waitFor({ timeout: 30000 }).catch(() => {});
  shown = await visible();
  check('R6 מוזמנים: the list, print, replace list and add guests; nothing else', same(shown, ['#rows', '#checklistLink', '#replaceLink', '#gaddCard']), shown.join(' '));
  await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, '3-guests-light.png') });
  await p.click('[data-tab=sends]');
  await fr0.locator('#sendsCard').waitFor({ timeout: 30000 }).catch(() => {});
  shown = await visible();
  check('R6 שליחות: the send schedule, the invitation and מתנות וקישורים (the group link lives there since 29/11); no status, no guest list', same(shown, ['#sendsCard', '#mediaCard', '#giftsCard']), shown.join(' '));
  await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, '4-sends-light.png') });
  await p.click('[data-tab=account]');
  const pkgWant = truth.package || {};
  const pkg = await p.evaluate(() => ({ name: document.getElementById('pkgName').textContent, lines: document.querySelectorAll('#pkgList li').length, text: document.getElementById('v-account').innerText }));
  check('R6 חשבון: my package shows its name and every included line, with no price', pkg.name.includes(pkgWant.name) && pkg.lines === (pkgWant.included || []).length && pkg.lines >= 6 && !/₪|מחיר|שדרג/.test(pkg.text), `${pkg.name} · ${pkg.lines} lines, data ${(pkgWant.included || []).length}`);
  const myEvents = ((await api('/api/account/me', { session: sess })).body.events || []).filter(e => e.token);
  await p.click('#eventsOpen');
  const evp = await p.evaluate(() => ({ rows: document.querySelectorAll('#evList .evrow').length, pastLast: (() => { const r = Array.from(document.querySelectorAll('#evList .evrow')); const firstPast = r.findIndex(x => x.classList.contains('past')); return firstPast < 0 || r.slice(firstPast).every(x => x.classList.contains('past')); })(), open: !document.getElementById('events').hidden }));
  check('R6 all my events: a row per event, past events last', evp.open && evp.rows === myEvents.length && evp.rows >= 1 && evp.pastLast, `${evp.rows} rows, data ${myEvents.length}`);
  await p.screenshot({ path: path.join(SHOTS, '14-events-light.png') });
  await p.$eval('#eventsClose', b => b.click()); /* 26/11: off-screen, VoiceOver-only close (Richard: no close button up top) */
  await p.screenshot({ path: path.join(SHOTS, '5-account-light.png') });

  /* P13: the regular board, in app mode, inside the app */
  await p.click('[data-tab=board]');
  const fr = p.frameLocator('#boardFrame');
  const boardUp = await fr.locator('#kpis .kpi').nth(5).waitFor({ timeout: 60000 }).then(() => true, () => false);
  check('P13 the board opens inside the app with its status tiles', boardUp);
  const frame = p.frames().find(f => /dashboard/.test(f.url()));
  const inBoard = frame ? await frame.evaluate(() => {
    const vis = sel => Array.from(document.querySelectorAll(sel)).filter(el => el.offsetParent !== null || el.getClientRects().length).length;
    return { mode: document.documentElement.classList.contains('in-app'), shown: ['.top .brand', '.theme-tog', '#pwaCard', '#addonsCard', '#refCard', '#invoiceCard', '[data-addon]', '[data-scope]', '.toc'].filter(s => vis(s) > 0), shekel: /₪/.test(document.body.innerText), hash: location.hash };
  }) : { mode: false, shown: ['no frame'], shekel: true, hash: '' };
  check('P13 app mode is on and nothing that sells is visible', inBoard.mode && inBoard.shown.length === 0 && !inBoard.shekel, inBoard.shown.join(' ') + (inBoard.shekel ? ' ₪ on screen' : ''));
  const bar = frame ? await frame.evaluate(() => !!document.getElementById('ishur-consent')) : true;
  check('P13 no tracking requests and no cookie bar inside the app', trackers.length === 0 && !bar, [...new Set(trackers)].join(' ') + (bar ? ' cookie bar shown' : ''));
  check('P13 the session is not left in the address', !/acct\./.test(inBoard.hash));

  /* the venue-commitment tile (Richard 20/11): type a number, it is saved and shown with the recommendation line; then cleared */
  if (frame) {
    const tile = fr.locator('#venueTile');
    await tile.scrollIntoViewIfNeeded().catch(() => {});
    await tile.click(); await fr.locator('#venueIn').fill('77'); await fr.locator('#venueSave').click();
    await fr.locator('#venueTile .kpi-v', { hasText: '77' }).waitFor({ timeout: 15000 }).catch(() => {});
    const shown = await frame.evaluate(() => ({ v: document.querySelector('#venueTile .kpi-v').textContent.trim(), l: document.querySelector('#venueTile .kpi-l').textContent.trim(), s: document.querySelector('#venueTile .kpi-s').textContent.trim() }));
    /* KV is eventually consistent: a read right after the write may still see the old value, so poll up to 30s */
    const pollVenue = async want => { let v = {}; for (let i = 0; i < 10; i++) { v = (await api('/api/status', { token: TOKEN, board_session: sess })).body.venue || {}; if (v.commit === want) break; await p.waitForTimeout(3000); } return v; };
    const saved = await pollVenue(77);
    const wantSub = saved.recommended == null ? /המלצה תופיע/ : saved.ok ? /מתאים להמלצה/ : /מההמלצה/;
    check('venue tile: the typed number is saved and shown with the recommendation line', shown.v === '77' && shown.l === 'התחייבות לאולם' && saved.commit === 77 && wantSub.test(shown.s), JSON.stringify({ shown, saved }));
    await tile.click(); await fr.locator('#venueIn').fill(''); await fr.locator('#venueSave').click();
    await fr.locator('#venueAdd').waitFor({ timeout: 15000 }).catch(() => {});
    const cleared = await pollVenue(null);
    check('venue tile: an empty number clears it', cleared.commit === null && await fr.locator('#venueAdd').count() === 1, JSON.stringify(cleared));
  }
  await p.waitForTimeout(600); await p.screenshot({ path: path.join(SHOTS, '8-board-light.png') });

  /* what is saved on the device: no phone numbers, no board link to a page that sells */
  const saved = await p.evaluate(() => Object.keys(localStorage).filter(k => /^ishurapp_data:/.test(k)).map(k => localStorage.getItem(k)).join(''));
  check('saved copy on the device holds no phone numbers', saved.length > 100 && !/\d{9,}/.test(saved) && !/phone|gift|invoice/.test(saved));
  check('no link from the app to the web board', !/dashboard\.html/.test(src));

  /* P14: guest upload / event setup opens inside the app, in app mode, with nothing that sells */
  if (frame) {
    await frame.goto(frame.url().replace(/\/dashboard[^?]*/, '/upload.html').replace(/&app=1.*/, '') + '&step=2', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await p.waitForTimeout(4000);
    const up = p.frames().find(f => /upload/.test(f.url()));
    const st = up ? await up.evaluate(() => {
      const vis = sel => Array.from(document.querySelectorAll(sel)).filter(el => el.getClientRects().length).length;
      return { mode: document.documentElement.classList.contains('in-app'), shown: ['.lux-head .brand', '#dsgnWrap', '#hostessSec', '#upgradeBtn', '#addons', '.addon-buy', '[data-addon]', '#ishur-consent'].filter(s => vis(s) > 0), shekel: /₪/.test(document.body.innerText), len: document.body.innerText.length };
    }) : { mode: false, shown: ['no upload frame'], shekel: true, len: 0 };
    check('P14 guest upload opens inside the app in app mode, nothing that sells', st.mode && st.shown.length === 0 && !st.shekel && st.len > 200, st.shown.join(' ') + (st.shekel ? ' ₪ on screen' : '') + ' · ' + st.len + ' chars');
    check('P14 still no tracking requests', trackers.length === 0, [...new Set(trackers)].join(' '));
    await p.screenshot({ path: path.join(SHOTS, '13-setup-upload.png') });
    await p.evaluate(() => { const f = document.getElementById('boardFrame'); f.src = f.src; });   /* back to the board */
    await p.frameLocator('#boardFrame').locator('#kpis .kpi').nth(5).waitFor({ timeout: 60000 }).catch(() => {});
  }
  const frame2 = p.frames().find(f => /dashboard/.test(f.url()));

  /* screenshots of the home board further down: the invitation, the guests, the send schedule */
  await p.click('[data-tab=board]');
  if (frame2) {
    for (const [sel, name] of [['#mediaCard', '9-home-invitation'], ['#rows', '10-home-guests'], ['#sendsCard', '11-home-sends'], ['#giftsCard', '12-home-gifts-links']]) {
      await frame2.evaluate(s2 => { const el = document.querySelector(s2); if (el) el.scrollIntoView({ block: 'start' }); }, sel);
      await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, name + '.png') });
    }
  }

  /* P16 (R20, R21): what this run did reached the usage log on staging, under this client */
  await p.evaluate(() => window.IshurTrack && window.IshurTrack.flush()); await p.waitForTimeout(5000);
  const usage = (await api('/api/app/analytics', { admin_key: adminKey(), days: 1, phone: PHONE })).body;
  const mine = usage.client || {}, mev = mine.events || {}, mtabs = mine.tabs || {};
  check('P16 usage log has this client\'s sign-in, guest and send tabs, and the board page', mev.signin_ok >= 1 && mtabs.guests >= 1 && mtabs.sends >= 1 && mev.board_view >= 1 && (usage.board_pages || {}).dashboard >= 1, JSON.stringify({ events: mev, tabs: mtabs, pages: usage.board_pages }).slice(0, 320));
  check('P16 a tap inside the board is counted by the control\'s name', Object.keys(usage.board_controls || {}).length >= 1, JSON.stringify(usage.board_controls || {}).slice(0, 200));
  check('P16 nothing in the usage report looks like a phone or a Hebrew name', !/\d{9,}|[\u0590-\u05FF]/.test(JSON.stringify(usage)));

  /* P3: no network, reload: the last state is still there with "עודכן" */
  await ctx.route('https://go-staging.ishur.io/**', r => r.abort());
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#tabs:not([hidden])', { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(2500);
  const off = await p.evaluate(() => ({ all: (document.getElementById('kpiAll') || {}).textContent, stamp: (document.getElementById('stamp') || {}).textContent, text: document.body.innerText }));
  check('P3 offline: the app\'s own summary takes the place of the board', await p.evaluate(() => !document.getElementById('v-summary').hidden && document.getElementById('v-board').hidden));
  check('P3 offline: counts still on screen', Number(off.all) === want.all, `screen ${off.all}, data ${want.all}`);
  check('P3 offline: says when it was updated, no error wording', /עודכן/.test(off.stamp || '') && !BAD_WORDS.test(off.text), (off.stamp || '').trim());
  /* P2: with no network the app's own guest list takes over; its six tabs show the counts computed from the same JSON */
  await p.click('[data-tab=guests]');
  await p.waitForSelector('#guestRows .row', { timeout: 20000 }).catch(() => {});
  for (const k of Object.keys(want)) {
    await p.click(`#filters [data-f=${k}]`);
    const got = await p.evaluate(k2 => ({ badge: Number(document.querySelector(`#filters [data-f=${k2}] .n`).textContent), rows: document.querySelectorAll('#guestRows .row').length }), k);
    check(`P2 tab ${k}`, got.badge === want[k] && got.rows === want[k], `screen ${got.badge}/${got.rows} rows, data ${want[k]}`);
  }
  await p.click('#filters [data-f=all]');
  await p.screenshot({ path: path.join(SHOTS, '3b-guests-offline.png') });
  const needle = G[3].name, wantRows = G.filter(g => g.name.includes(needle)).length;
  await p.fill('#search', needle);
  const found = await p.evaluate(() => document.querySelectorAll('#guestRows .row').length);
  check('P2 search leaves only the matching rows', found === wantRows && found >= 1, `${found} rows, data ${wantRows}`);
  await p.fill('#search', '');

  await p.click('[data-tab=sends]');
  const sendRows = await p.evaluate(() => document.querySelectorAll('#sendRows .row').length);
  check('send schedule lists every send', sendRows === (truth.sends || []).length, `${sendRows} of ${(truth.sends || []).length}`);
  await p.screenshot({ path: path.join(SHOTS, '4b-sends-offline.png') });

  await p.click('[data-tab=board]');
  await ctx.unroute('https://go-staging.ishur.io/**');

  /* dark, by device setting (P8 screenshots) */
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, '6-summary-dark.png') });
  await p.click('[data-tab=guests]'); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, '7-guests-dark.png') });
  const bg = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('P8 dark follows the device setting', /rgb\((\d+), (\d+), (\d+)\)/.test(bg) && bg.match(/\d+/g).slice(0, 3).every(n => Number(n) < 60), bg);

  /* sign out returns to the sign-in screen and forgets the session */
  /* P15: help centre: every topic plays through, big text, ends with WhatsApp, quiet under reduced motion */
  await p.click('[data-tab=account]'); await p.click('#helpOpen');
  const topics = await p.locator('#helpTopics button').count();
  check('P15 help lists its topics', topics >= 4, topics + ' topics');
  let helpOk = true, helpWhy = '';
  for (let i = 0; i < topics; i++) {
    await p.locator('#helpTopics button').nth(i).click();
    const steps = Number(await p.getAttribute('#helpPlayer', 'data-steps'));
    for (let k = 0; k < steps; k++) {
      const st = await p.evaluate(() => ({ size: parseFloat(getComputedStyle(document.getElementById('helpText')).fontSize), text: document.getElementById('helpText').textContent.trim(), scene: document.querySelectorAll('#helpScene *').length }));
      if (st.size < 20 || st.text.length < 8 || st.scene < 1) { helpOk = false; helpWhy = `topic ${i} step ${k}: ${st.size}px "${st.text.slice(0, 20)}" scene ${st.scene}`; }
      if (k === 0 && i === 0) await p.screenshot({ path: path.join(SHOTS, '14-help-step.png') });
      if (k < steps - 1) await p.click('#helpNext');
    }
    const end = await p.evaluate(() => ({ wa: !document.getElementById('helpWa').hidden, replay: !document.getElementById('helpReplay').hidden }));
    if (!end.wa || !end.replay || !(steps >= 2)) { helpOk = false; helpWhy = `topic ${i}: end of topic wa=${end.wa} replay=${end.replay} steps=${steps}`; }
    await p.click('#helpBack');
  }
  check('P15 every help topic plays to its end: text 20px+, a picture per step, WhatsApp and replay at the end', helpOk, helpWhy);
  await p.locator('#helpTopics button').first().click();
  await p.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  const still = await p.evaluate(() => Array.from(document.querySelectorAll('#helpScene *')).every(el => getComputedStyle(el).animationName === 'none'));
  check('P15 no movement in help when the device asks for reduced motion', still);
  await p.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  await p.$eval('#helpClose', b => b.click()); /* 26/11: off-screen, VoiceOver-only close (Richard: no close button up top) */

  /* Review after the event (Richard 20/11). No demo client has a past event, so the account answer is given one:
     the real answer from staging plus an invented past event that has not been reviewed yet. */
  const PAST = 'cccccccc-0000-4000-8000-00000000000c';
  await ctx.route('**/api/account/me', async route => {
    let r; try { r = await route.fetch(); } catch { return; }   /* the page reloaded while this was in flight */
    const j = await r.json().catch(() => ({}));
    j.events = (j.events || []).concat([{ token: PAST, name: 'אירוע שעבר', occasion: 'חתונה', date: '2025-06-01', venue: 'אולם לדוגמה', past: true, next: 'score' }]);
    await route.fulfill({ response: r, json: j }).catch(() => {});
  });
  await p.reload({ waitUntil: 'domcontentloaded' });
  const asked1 = await p.locator('#reviewAsk:not([hidden])').waitFor({ timeout: 30000 }).then(() => true, () => false);
  const later1 = await p.locator('#reviewLater').isVisible().catch(() => false);
  check('review: the app asks about the past event on opening, with "לא עכשיו"', asked1 && later1);
  await p.click('#reviewLater');
  await p.reload({ waitUntil: 'domcontentloaded' });
  const asked2 = await p.locator('#reviewAsk:not([hidden])').waitFor({ timeout: 30000 }).then(() => true, () => false);
  const later2 = await p.locator('#reviewLater').isVisible().catch(() => true);
  check('review: the second time there is no "לא עכשיו", only "לדרג עכשיו"', asked2 && !later2);
  await p.click('#reviewGo');
  const revUrl = await p.locator('#page:not([hidden]) #pageFrame').getAttribute('src').catch(() => '');
  check('review: "לדרג עכשיו" opens the review form for that event inside the app', /\/feedback\.html\?t=cccccccc-0000-4000-8000-00000000000c&app=1/.test(revUrl || ''), revUrl);
  await p.screenshot({ path: path.join(SHOTS, '15-review.png') });
  await p.$eval('#pageClose', b => b.click()); /* 26/11: off-screen, VoiceOver-only close (Richard: no close button up top) */
  await p.click('[data-tab=account]'); await p.click('#eventsOpen');
  const rowsR = await p.evaluate(() => Array.from(document.querySelectorAll('#evList .evrow')).map(r => ({ past: r.classList.contains('past'), rev: !!r.querySelector('[data-review]') })));
  check('all my events: the past event is greyed, last, with a review button', rowsR.length >= 2 && rowsR[rowsR.length - 1].past && rowsR[rowsR.length - 1].rev && rowsR.slice(0, -1).every(r => !r.past), JSON.stringify(rowsR));
  await p.screenshot({ path: path.join(SHOTS, '16-events-past.png') });
  await p.$eval('#eventsClose', b => b.click()); /* 26/11: off-screen, VoiceOver-only close (Richard: no close button up top) */
  await ctx.unroute('**/api/account/me');

  /* P6: the delete-account request starts inside the app and the server takes it */
  await p.click('[data-tab=account]'); await p.click('#delete'); await p.click('#sheetYes');
  await p.waitForFunction(() => /התקבלה/.test(document.getElementById('sheetNote').textContent), null, { timeout: 30000 }).catch(() => {});
  check('P6 delete-account request is accepted from inside the app', /התקבלה/.test(await p.textContent('#sheetNote')));
  await p.click('#sheetNo');
  await p.click('[data-tab=account]'); await p.click('#signout');
  const out = await p.evaluate(() => ({ signin: !document.getElementById('signin').hidden, left: Object.keys(localStorage).filter(k => /^ishurapp_/.test(k)) }));
  check('sign out forgets the session and the cached guests', out.signin && out.left.length === 0, out.left.join(','));
  check('no script failures on the page', jsErrors.length === 0, jsErrors.slice(0, 2).join(' | '));
  await browser.close();
  code = results.every(Boolean) ? 0 : 1;
} catch (e) { console.error('stopped: ' + (e && e.message)); code = 1; }
server.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(code);
