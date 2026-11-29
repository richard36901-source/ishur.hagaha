// PW_PATH=…/playwright/index.mjs node <repo>/scripts/legacy-terms-board-check.mjs [shots-dir]
// The client board (dashboard.html) and the personal area (account.html) in a real browser, in both wordings and in
// two languages (+ a third for the tiles). Every /api/ call is answered here; the answers are built by the worker's own
// code (buildDashboard + terms.js), so the page is checked against the real /api/status shape, not the demo data.
//   legacy event (terms:'legacy'): no answer = "לא ענו", not sure = "לא בטוחים" on tiles / filters / row chips / CSV,
//     "מתלבטים" in the answer menu, the toast and the per-round answers line; send labels "…למי שלא ענה"
//   any other event: no answer = "מתלבטים", not sure = "אולי" everywhere; send labels "…למתלבטים"
// Each label is checked against ITS number (unsure 2, no answer 4): the failure to catch is the right word on the wrong tile.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const shots = process.argv[2] || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const { buildDashboard } = await import(path.join(root, 'worker/dashboard.js'));
const { applyScheduled } = await import(path.join(root, 'worker/scheduled.js'));   /* 29/11: as /api/status does after the per-guest state */
const { applyTerms, termsQuote, termsSubevent } = await import(path.join(root, 'worker/terms.js'));
const { summarizeShabbat } = await import(path.join(root, 'worker/subevent.js'));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };

/* ── fixtures: the sheet rows the worker reads ── */
const OLD = '41630865-537d-446c-abf0-a8bb24cd7019', NEW = 'aaaaaaaa-2222-3333-4444-555555555555', SUB = '0000aaaa-0000-0000-0000-000000000001';
const day = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + d * 864e5));
const evRow = tok => { const r = Array(47).fill(''); r[1] = tok; r[2] = 'שוהם'; r[3] = '0521234567'; r[4] = 'אולם הגן'; r[5] = 'חתונה'; r[6] = day(30); r[7] = 'כן'; r[31] = 'הכל כלול'; r[34] = 'החתונה של שוהם ודניאל'; r[39] = day(-6); r[40] = day(-2); return r; };
const G = [['דנה אישרה', 'מגיע', 2], ['יוסי אישר', 'מגיע', 3], ['רות אישרה', 'מגיע', 1], ['אבי סירב', 'לא מגיע', 0], ['נועה ספק', 'מתלבט', 0], ['עומר ספק', 'מתלבט', 0], ['שירה שקטה', '', 0], ['איתי שקט', '', 0], ['ליאור שקט', '', 0], ['תמר שקטה', '', 0]];
const gRow = (tok, i) => { const r = Array(47).fill(''); r[2] = 'G' + i; r[3] = G[i][0]; r[4] = '05000000' + String(10 + i); r[5] = '1'; r[13] = G[i][2] ? String(G[i][2]) : ''; r[15] = G[i][1]; r[28] = tok; return r; };
const raw = tok => ({ events: { values: [evRow(tok)] }, guests: { values: G.map((_, i) => gRow(tok, i)) } });
const UNSURE = 2, SILENT = 4;
function statusOf(tok, mode) {
  const s = buildDashboard(tok, raw(tok), 0, { 1: 10, 2: 6, callsAddon: true, callsAddonAt: day(9) });
  /* 29/11: the invitation went out six days ago and reached everyone (what /api/status lays on from wsent:), so the silent
     guests are מתלבטים / לא ענו, not "מתוזמן לשליחה" (worker/scheduled.js) */
  for (const g of s.guests) { g.sent = 'sent'; g.delivery = g.delivery || 'delivered'; }
  applyScheduled(s, {});
  /* the reminder went out: its answers line names the unsure guests */
  for (const x of s.sends) if (x.key === 'reminder') { x.status = 'sent'; x.stats = { confirmed: 3, declined: 1, undecided: UNSURE }; }
  return applyTerms(s, mode);
}
const quoteOf = (tok, mode) => termsQuote({ ok: true, token: tok, total: 10, unanswered: SILENT, free_guests: 10, items: {
  extrasend_all: { label: 'שליחה נוספת לכולם', n: 10, price: 30 }, extrasend_unanswered: { label: 'שליחה נוספת למתלבטים', n: SILENT, price: 22 },
  calls: { label: 'סבב שיחות AI למתלבטים', n: SILENT, price: 40 }, postpone: { label: 'הודעת דחייה/עדכון', n: 10, price: 30 }, cancel: { label: 'הודעת ביטול', n: 10, price: 30 }, selfreg: { label: 'הפעלת הודעות לנרשמים מהקישור', n: 0, price: 0 } } }, mode);
const subOf = mode => termsSubevent({ token: SUB, kind: 'shabbat', kind_he: 'שבת חתן', name: 'שבת חתן', parent: OLD, hosts: 'שוהם ודניאל', sent: 5, reminder: { at: '', started_at: '', completed_at: '', sent: 0 },
  ...summarizeShabbat([1, 2, 3, 4, 5].map(i => ({ phone: '97250000001' + i, name: 'אורח ' + i, id: 'S' + i })), { '972500000011': { status: 'with_stay', n: 2 }, '972500000012': { status: 'undecided' }, '972500000013': { status: 'undecided' } }) }, mode);
const meOf = mode => ({ ok: true, phone: '972521234567', today: day(0), pin: '4827', events: [{ token: mode ? OLD : NEW, name: 'החתונה של שוהם ודניאל', occasion: 'חתונה', date: day(30), venue: 'אולם הגן', city: '', past: false, next: 'none', review: {},
  dashboard_url: 'dashboard.html?t=' + (mode ? OLD : NEW), stats: { total: 10, yes: 3, no: 1, pending: 6 }, ...(mode ? { terms: mode } : {}) }], credit: { balance_ils: 0, entries: [] }, contact: {} });

const browser = await chromium.launch({ channel: 'chrome' });
async function open(url, { mode, lang = 'he', tour = false, sub = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(([l, t, toks]) => { try { localStorage.setItem('ishur_lang', l); if (!t) { localStorage.setItem('ishur_tour_dashboard', '1'); localStorage.setItem('ishur_tour_account', '1'); } localStorage.setItem('ishur_acct_session', 'acct.972521234567.x.y');
    /* 28/11 board-modular: every section but the list and the invitation starts folded now; this check reads the tiles, the
       send schedule and the add-ons, so it opens them the way a client would (the per-event memory the board keeps) */
    for (const tk of toks) localStorage.setItem('ishur_board_secs3:' + tk, JSON.stringify({ statusCard: 1, sendsCard: 1, addonsCard: 1, gaddCard: 1, shareCard: 1, journeyCard: 1, giftsCard: 1 })); } catch (e) {} }, [lang, tour, [OLD, NEW, SUB]]);
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const tok = mode ? OLD : NEW; let j = { ok: true };
    if (u.pathname === '/api/status') { if (sub) return route.fulfill({ status: 404, json: { ok: false, error: 'event-not-found' } }); j = statusOf(tok, mode); }
    else if (u.pathname === '/api/addon-quote') j = quoteOf(tok, mode);
    else if (u.pathname === '/api/subevent-summary') j = { ok: true, subevent: subOf(mode) };
    else if (u.pathname === '/api/account/me') j = meOf(mode);
    return route.fulfill({ json: j, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await p.goto(base + url);
  return { p, errs, close: () => ctx.close() };
}
const texts = (p, sel) => p.$$eval(sel, els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
/* the tile numbers count up when the board opens: wait until the two we read have landed */
const settle = (p, a, b) => p.waitForFunction(([x, y, s, u]) => { const m = {}; document.querySelectorAll('#kpis .kpi').forEach(e => { m[(e.querySelector('.kpi-l') || {}).textContent.trim()] = (e.querySelector('.kpi-v') || {}).textContent.trim(); }); return m[x] === s && m[y] === u; }, [a, b, String(SILENT), String(UNSURE)], { timeout: 8000 }).catch(() => {});
const tiles = p => p.$$eval('#kpis .kpi', els => Object.fromEntries(els.map(e => [(e.querySelector('.kpi-l') || {}).textContent.trim(), (e.querySelector('.kpi-v') || {}).textContent.trim()])));

const W = {
  legacy: { he: { silent: 'לא ענו', unsure: 'לא בטוחים', reminder: 'תזכורת למי שלא ענה', calls: 'שיחה טלפונית למי שלא ענה · סבב 1', calls2: 'סבב שיחות נוסף (למי שלא ענה ולמתלבטים)', menu: '? מתלבטים', round: '· מתלבטים ' + UNSURE },
            en: { silent: 'No answer', unsure: 'Not sure', reminder: 'Reminder to those who didn’t answer' }, ru: { silent: 'Не ответили', unsure: 'Не уверены' } },
  current: { he: { silent: 'מתלבטים', unsure: 'אולי', reminder: 'תזכורת למתלבטים', calls: 'שיחה טלפונית למתלבטים · סבב 1', calls2: 'סבב שיחות נוסף (למתלבטים ולמי שענה אולי)', menu: '? אולי', round: '· אולי ' + UNSURE },
             en: { silent: 'No answer', unsure: 'Not sure', reminder: 'Reminder to those who didn’t answer' }, ru: { silent: 'Не ответили', unsure: 'Не уверены' } },
};

for (const [name, mode] of [['legacy', 'legacy'], ['current', '']]) {
  /* ── the board, Hebrew ── */
  console.log(`\n${name} event · board · Hebrew`);
  let o = await open(`/dashboard.html?t=${mode ? OLD : NEW}`, { mode }), p = o.p, w = W[name].he;
  await p.waitForSelector('#kpis .kpi'); await settle(p, w.silent, w.unsure);
  ok((await p.evaluate(() => document.documentElement.getAttribute('data-terms') || '')) === mode, 'the page knows the event wording', mode || 'current');
  let t = await tiles(p);
  ok(t[w.silent] === String(SILENT) && t[w.unsure] === String(UNSURE), `tiles: "${w.silent}" = ${SILENT}, "${w.unsure}" = ${UNSURE}`, JSON.stringify(t));
  const other = W[name === 'legacy' ? 'current' : 'legacy'].he;
  ok(!(other.unsure in t) && (name === 'legacy' ? !('מתלבטים' in t) : !('לא ענו' in t)), 'tiles: none of the other wording');
  let f = await texts(p, '#filters .filt, .filters .filt');
  ok(f.includes(`${w.silent} · ${SILENT}`) && f.includes(`${w.unsure} · ${UNSURE}`), `filters: "${w.silent} · ${SILENT}", "${w.unsure} · ${UNSURE}"`, f.join(' | '));
  const chip = async who => p.$$eval('#rows .row', (els, x) => { const r = els.find(e => e.textContent.includes(x)); return r ? r.querySelector('.pill').textContent.trim() : ''; }, who);
  ok(await chip('נועה ספק') === w.unsure && await chip('שירה שקטה') === w.silent && await chip('דנה אישרה') === 'אישרו', `row chips: unsure guest "${w.unsure}", silent guest "${w.silent}"`, `${await chip('נועה ספק')} / ${await chip('שירה שקטה')}`);
  const sends = await texts(p, '#sends .send-t, .send-t');
  ok(sends.includes(w.reminder) && sends.includes(w.calls) && sends.includes(w.calls2), 'send schedule labels', sends.join(' | '));
  const stateLines = await texts(p, '.send-s, .send-st, .send-d');
  ok(!stateLines.some(x => /אולי|מתלבט|לא ענו/.test(x) && !x.includes(w.round.slice(2))), 'send state lines carry no status word of the other wording', stateLines.slice(0, 6).join(' | '));
  /* the answers line of the round that went out */
  const info = await p.$('[data-info="reminder"]');
  if (info) { await info.click(); await p.waitForTimeout(200); }
  const sendsTxt = (await p.$eval('#sendsCard', e => e.textContent)).replace(/\s+/g, ' ');
  ok(sendsTxt.includes(w.round), `answers per round: "… ${w.round}"`, (sendsTxt.match(/מגיעים \d+ · לא מגיעים \d+[^א-ת]*[א-ת]+ \d+/) || [''])[0]);
  /* the answer menu on a row + the toast */
  await p.$eval('#rows .more', b => b.click()); await p.waitForTimeout(200);
  const menu = await texts(p, 'button[data-do="maybe"]');
  ok(menu[0] === w.menu, `row menu: "${w.menu}"`, menu.join(' | '));
  /* CSV export */
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), p.$eval('#exportCsv', b => b.click())]);
  const csv = dl ? fs.readFileSync(await dl.path(), 'utf8') : '';
  const col = who => { const l = csv.split('\r\n').find(x => x.startsWith(who)); return l ? l.split(',')[2] : ''; };
  ok(col('נועה ספק') === w.unsure && col('שירה שקטה') === w.silent, `CSV export: status column "${w.unsure}" / "${w.silent}"`, `${col('נועה ספק')} / ${col('שירה שקטה')}`);
  /* the texts of the extra-send popup (the popup itself needs a payment quote flow) */
  const pop = await p.evaluate(() => [IshurTerms.t('הסבב הנוסף נשלח רק למתלבטים, והמחיר לפי הכמות שלהם.'), IshurTerms.t('למתלבטים · '), IshurTerms.t('סומן: אולי')]);
  ok(name === 'legacy' ? pop.join('|') === 'הסבב הנוסף נשלח רק למי שעוד לא ענה, והמחיר לפי הכמות שלהם.|למי שלא ענה · |סומן: מתלבטים' : pop.join('|') === 'הסבב הנוסף נשלח רק למתלבטים, והמחיר לפי הכמות שלהם.|למתלבטים · |סומן: אולי', 'extra-send popup texts and the "marked" toast', pop.join(' | '));
  /* nothing of the other wording anywhere on the board */
  const body = (await p.evaluate(() => document.getElementById('main').textContent)).replace(/\s+/g, ' ');
  if (name === 'legacy') ok(!/אולי/.test(body), 'legacy board: the word "אולי" appears nowhere', (body.match(/.{25}אולי.{15}/) || [''])[0]);
  else ok(!/לא ענו|לא בטוחים|למי שלא ענה/.test(body), 'current board: no "לא ענו" / "לא בטוחים" / "למי שלא ענה" anywhere', (body.match(/.{25}(לא ענו|לא בטוחים|למי שלא ענה).{15}/) || [''])[0]);
  ok(await p.evaluate(() => IshurTerms.t('מתוזמן לשליחה')) === 'מתוזמן לשליחה', 'the 29/11 "מתוזמן לשליחה" label is the same in both wordings (not in the old-words table)');
  ok(!o.errs.length, 'no script errors', o.errs.join(' | '));
  if (shots) await p.screenshot({ path: path.join(shots, `board-${name}-he.png`), fullPage: true });
  await o.close();

  /* the extra-send popup + add-on card (texts built with the quote) */
  o = await open(`/dashboard.html?t=${mode ? OLD : NEW}`, { mode }); p = o.p;
  await p.waitForSelector('#kpis .kpi'); await p.waitForTimeout(600);
  const addons = (await p.evaluate(() => (document.getElementById('addons') || document.body).textContent)).replace(/\s+/g, ' ');
  ok(addons.includes(name === 'legacy' ? `${SILENT} מוזמנים עדיין לא ענו` : `${SILENT} מוזמנים עדיין מתלבטים`), 'calls add-on card: how many it would reach', (addons.match(/.{0,12}מוזמנים עדיין.{0,12}/) || [''])[0]);
  await o.close();

  /* the first-visit tour */
  o = await open(`/dashboard.html?t=${mode ? OLD : NEW}`, { mode, tour: true }); p = o.p;
  /* 29/11: the old tour (.tour-x) was replaced by assets/board-guide.js — the video window comes first, "דילוג על הסרטון"
     starts the tour, and step 1's text (.ig-p) names the no-answer status in the event's wording */
  await p.waitForSelector('.ig-mbox [data-m="skip"]', { timeout: 10000 }).then(b => b.click()).catch(() => {});
  await p.waitForSelector('.ig-root.ig-on .ig-p', { timeout: 8000 }).catch(() => {});
  const tourTxt = (await texts(p, '.ig-p'))[0] || '';
  ok(tourTxt.includes(name === 'legacy' ? 'וכמה עדיין לא ענו.' : 'וכמה עדיין מתלבטים.'), 'tour, step 1', tourTxt.slice(0, 60));
  await o.close();

  /* ── the board, English and Russian ── */
  for (const lang of ['en', 'ru']) {
    console.log(`\n${name} event · board · ${lang}`);
    o = await open(`/dashboard.html?t=${mode ? OLD : NEW}`, { mode, lang }); p = o.p; w = W[name][lang];
    await p.waitForSelector('#kpis .kpi');
    await settle(p, w.silent, w.unsure);
    t = await tiles(p);
    ok(t[w.silent] === String(SILENT) && t[w.unsure] === String(UNSURE), `tiles: "${w.silent}" = ${SILENT}, "${w.unsure}" = ${UNSURE} (the unsure tile is not the no-answer word)`, JSON.stringify(t));
    ok(!Object.keys(t).some(k => /[֐-׿]/.test(k)), 'tiles: no Hebrew left');
    f = await texts(p, '#filters .filt, .filters .filt');
    ok(f.includes(`${w.silent} · ${SILENT}`) && f.includes(`${w.unsure} · ${UNSURE}`), 'filters translated, each with its own number', f.join(' | '));
    const pills = await p.$$eval('#rows .row', els => els.map(e => [e.querySelector('.row-n').textContent.trim().slice(0, 9), e.querySelector('.pill').textContent.trim()]));
    const pill = who => (pills.find(x => x[0].startsWith(who)) || [])[1];
    ok(pill('נועה ספק') === w.unsure && pill('שירה שקט') === w.silent, 'row chips translated: unsure / silent', `${pill('נועה ספק')} / ${pill('שירה שקט')}`);
    if (w.reminder) { const s2 = await texts(p, '.send-t'); ok(s2.includes(w.reminder) && s2.filter(x => x.startsWith('Phone call to those who didn’t answer')).length === 3 && !s2.some(x => /^(תזכורת|שיחה טלפונית) ל/.test(x)), 'send labels translated: the reminder and the three call rounds', s2.join(' | ')); }
    ok(!o.errs.length, 'no script errors', o.errs.join(' | '));
    if (shots && lang === 'en') await p.screenshot({ path: path.join(shots, `board-${name}-en.png`), fullPage: true });
    /* back to Hebrew on the same page: the event wording again */
    if (lang === 'en') { const h = W[name].he; await p.evaluate(() => IshurI18n.set('he')); await settle(p, h.silent, h.unsure); t = await tiles(p); ok(t[h.silent] === String(SILENT) && t[h.unsure] === String(UNSURE), 'switching back to Hebrew restores the event wording', JSON.stringify(t)); }
    await o.close();
  }

  /* ── the personal area ── */
  for (const lang of ['he', 'en']) {
    console.log(`\n${name} event · personal area · ${lang}`);
    o = await open('/account.html', { mode, lang }); p = o.p;
    await p.waitForSelector('.ev-nums'); await p.waitForTimeout(lang === 'he' ? 300 : 1500);
    const nums = (await texts(p, '.ev-nums'))[0] || '';
    const want = lang === 'he' ? (name === 'legacy' ? '6 עוד לא ענו' : '6 עדיין מתלבטים') : null;
    if (want) ok(nums.endsWith(want), `event card numbers end with "${want}"`, nums);
    else ok(!/[֐-׿]/.test(nums) && /6/.test(nums), 'event card numbers translated, no Hebrew left', nums);
    ok(!o.errs.length, 'no script errors', o.errs.join(' | '));
    if (shots && lang === 'he') await p.screenshot({ path: path.join(shots, `account-${name}-he.png`) });
    await o.close();
  }
}

/* ── the print list and the seating page (both open from the board with the event token) ── */
for (const [name, mode] of [['legacy', 'legacy'], ['current', '']]) {
  console.log(`\n${name} event · print list + seating · Hebrew`);
  const w = W[name].he, tok = mode ? OLD : NEW;
  let o = await open(`/checklist.html?t=${tok}`, { mode }), p = o.p;
  await p.waitForSelector('.tot', { timeout: 8000 }).catch(() => {});
  const tot = ((await texts(p, '.tot'))[0] || '');
  ok(tot.includes(`${w.silent} ${SILENT}`) && !tot.includes(name === 'legacy' ? 'מתלבטים' : 'לא ענו'), `print list totals: "${w.silent} ${SILENT}"`, tot);
  const lbl = (await texts(p, '#withMaybeL'))[0];
  ok(lbl === (name === 'legacy' ? 'גם מתלבטים' : 'גם אולי'), 'print list: the "also the unsure" switch', lbl);
  await p.evaluate(() => { const c = document.getElementById('onlyComing'); if (c.checked) c.click(); }); await p.waitForTimeout(200);   /* the whole list, so unsure and silent rows are on it */
  const tag = cls => p.$eval('tr.' + cls + ' td.name', e => getComputedStyle(e, '::after').content).catch(() => '');
  const tm = await tag('maybe'), tn = await tag('none');
  ok(tm.includes(name === 'legacy' ? 'מתלבט/ת' : 'אולי') && tn.includes(name === 'legacy' ? 'לא ענה' : 'מתלבט/ת'), 'print list: the tag after an unsure / a silent name', tm + ' / ' + tn);
  ok(!o.errs.length, 'no script errors', o.errs.join(' | '));
  if (shots) await p.screenshot({ path: path.join(shots, `checklist-${name}-he.png`) });
  await o.close();
  o = await open(`/seating.html?t=${tok}`, { mode }); p = o.p;
  await p.waitForFunction(() => document.querySelectorAll('.g[data-id]').length > 0, null, { timeout: 8000 }).catch(() => {});
  const fb = (await texts(p, '#flt [data-f="pending"]'))[0];
  ok(fb === w.silent, `seating: the filter reads "${w.silent}"`, fb);
  const side = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
  ok(name === 'legacy' ? !/מתלבטים/.test(side) : !/לא ענו/.test(side), 'seating: none of the other wording on the page', (side.match(/.{20}(מתלבטים|לא ענו).{10}/) || [''])[0]);
  ok(!o.errs.length, 'no script errors', o.errs.join(' | '));
  await o.close();
}

/* ── the sub-event board (its own link): old "מתלבטים" = unsure, and in English it must not read "No answer" ── */
for (const [name, mode] of [['legacy', 'legacy'], ['current', '']]) for (const lang of ['he', 'en']) {
  console.log(`\n${name} event · sub-event board · ${lang}`);
  const o = await open(`/dashboard.html?t=${SUB}`, { mode, lang, sub: true }), p = o.p;
  await p.waitForSelector('[data-sv-filters]', { timeout: 10000 }).catch(() => {}); await p.waitForTimeout(lang === 'he' ? 300 : 1500);
  const kp = await p.$$eval('.kpis .kpi', els => Object.fromEntries(els.map(e => [(e.querySelector('.kpi-l') || {}).textContent.trim(), (e.querySelector('.kpi-v') || {}).textContent.trim()])));
  const chips = await texts(p, '[data-sv-f]');
  const pills = await p.$$eval('.row .pill', els => els.map(e => e.textContent.trim()));
  const w = lang === 'he' ? (name === 'legacy' ? { unsure: 'מתלבטים', silent: 'לא ענו' } : { unsure: 'אולי', silent: 'מתלבטים' }) : (name === 'legacy' ? { unsure: 'Not sure', silent: 'No answer' } : { unsure: 'Not sure', silent: 'No answer' });
  ok(kp[w.unsure] === '2' && kp[w.silent] === '2', `sub-event tiles: "${w.unsure}" = 2, "${w.silent}" = 2`, JSON.stringify(kp));
  ok(chips.includes(`${w.unsure} · 2`) && chips.includes(`${w.silent} · 2`), 'sub-event filters', chips.join(' | '));
  ok(pills.filter(x => x === w.unsure).length === 2 && pills.filter(x => x === w.silent).length === 2, 'sub-event row chips (worker words)', pills.join(' | '));
  ok(!o.errs.length, 'no script errors', o.errs.join(' | '));
  await o.close();
}

await browser.close(); server.close();
console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
