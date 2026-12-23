// node scripts/clients-row-check.mjs [shots-dir]
// 05/12 Richard, next/clients.html in a real browser, every /api/ call stubbed here (nothing is sent, no live route):
//   · no separate dial button in a client row; the phone number itself is the dial control
//     (the recorded dial when IshurRepCall.can(), a plain tel: link otherwise)
//   · a click anywhere on the row opens "ניהול לקוח"; a click on a button / link in the row does not
//   · feedback shows only for a client who left one: the scores and the note (whole note in the window)
//   · "העתק הודעת בקשת משוב" copies the message with https://ishur.io/feedback.html?t=<token>; there is no send button
//   · at most three direct actions in a row, the rest under the three dots
//   · no console errors, no sideways scroll, radius ≤ 8px, 44px targets on a phone — 390 + 1440, light + dark
// PW_PATH=/path/to/playwright/index.mjs overrides where Playwright is read from.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const shots = process.argv[2] || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = [process.env.PW_PATH, path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs')].find(p => p && fs.existsSync(p));
if (!PW) { console.error('Playwright not found (set PW_PATH)'); process.exit(2); }
const { chromium } = await import(PW);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  [' + extra + ']' : '')); };

/* ── fixtures ── */
const day = (d) => new Date(Date.now() + 2 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const T = (i) => (String(i).padStart(2, '0') + 'ab').repeat(4) + 'c0ffee00c0ffee00c0ffee00';
const LONG = 'היה מעולה, שירות מהיר ואדיב. <img src=x onerror=alert(1)> נשמח להמליץ לכל החברים שלנו שמתחתנים בשנה הקרובה, תודה רבה על הכל!';
const EVENTS = [
  { token: T(1), client: 'דנה ואבי', name: 'החתונה של דנה ואבי', occasion: 'חתונה', date: day(12), sum: 379, paid_at: '2026-11-20', phone: '0521234567', plan: 'פרו', tier: '300', file_uploaded: true, guests: 448, confirmed: 289, declined: 40 },
  { token: T(2), client: 'משפחת כהן', name: 'בר המצווה של יונתן', occasion: 'בר מצווה', date: day(20), sum: 249, paid_at: '2026-11-21', phone: '972541112233', plan: 'בסיס', tier: '150', file_uploaded: true, guests: 140, confirmed: 30, declined: 5 },
  { token: T(3), client: 'רותם לוי', name: 'ברית', occasion: 'ברית', date: day(25), sum: 199, paid_at: '2026-11-22', phone: '0509998877', plan: 'בסיס', tier: '100', file_uploaded: false, guests: 0 },
];
const FLAGS = { [T(1)]: { active: true, sent: true }, [T(2)]: { active: true }, [T(3)]: { active: true } };
/* T1 left a score and a note; T2 only opened the form (not feedback); T3 nothing */
const FEEDBACK = [{ token: T(1), who: 1, nps: 9, exp: 10, note: LONG, at: '2026-11-25T10:00:00Z' }, { token: T(2), who: 1, at: '2026-11-26T10:00:00Z' }];
const calls = [];
let repOn = false;
function answer(p, b) {
  const name = p.split('?')[0].replace(/^\/api\//, '');
  calls.push({ name, b });
  if (name === 'status') return b && b.view === 'biz' ? { events: EVENTS, subevents: [], funnel: {} } : { invoices: [], guests: [{ status: 'confirmed', party: 2 }, { status: 'pending' }], sends: [] };
  if (name === 'rep-call') return b && b.action === 'status' ? { ok: true, can_dial: repOn } : { ok: false };
  if (name === 'client-flags') return { flags: FLAGS };
  if (name === 'feedback-list') return { feedback: FEEDBACK };
  if (name === 'referrals') return { ok: true, refs: [], records: [], claims: [], ledgers: {}, pending_line: '' };
  if (name === 'partner/list') return { ok: true, partners: [] };
  if (name === 'design-list') return { ok: true, designs: [] };
  if (name === 'client-contact') return { ok: true, email: '' };
  if (name === 'invite-style') return { ok: true, styles: [{ key: 'classic', he: 'קלאסי', ready: true }], style: 'classic', sent: false };
  if (name === 'send-board') return { ok: true, events: [] };
  if (name === 'callers') return { ok: true, owners: { '972521234567': { name: 'שלו' } }, callers: [] };   /* 05/12 who handles the client: one row carries the tag */
  if (name === 'auth/me') return { ok: false };
  if (name === 'consent-proof') return { __status: 404, ok: false };
  return { ok: true };
}
/* routes that would send something to a person: none of them may be called by this check */
const SENDS = /^(client-link|preview-invite|voice-tools|oneoff|inbox-send|grant-addon)$/;

let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme) {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme, hasTouch: viewport.width < 600 });
  await cx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errs.push('console: ' + m.text()); });
  page.on('dialog', d => { errs.push('native dialog: ' + d.message().slice(0, 60)); d.dismiss().catch(() => {}); });   /* prompt() = the clipboard fallback: a failure here */
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key' };
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: '{}' });
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/admin/home') return route.fulfill({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(answer(c.p, c.b)) })) }) });
    const o = answer(u.pathname + u.search, b), st = (o && o.__status) || 200; if (o) delete o.__status;
    return route.fulfill({ status: st, contentType: 'application/json', headers: H, body: JSON.stringify(o) });
  });
  await page.goto(base + '/next/clients.html');
  await page.waitForSelector('#list .cr[data-t]');
  await page.waitForFunction((t) => !!document.querySelector('#list .cr[data-t="' + t + '"] .cr-fb'), T(1));   /* the feedback read has painted */
  await page.waitForTimeout(400);
  return { cx, page, errs };
}
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const vis = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').length, sel);
const row = (i) => '#list .cr[data-t="' + T(i) + '"]';
const closePop = async (page) => { if (await page.$('#pop')) { await page.click('#pop .mg-x'); await page.waitForFunction(() => !document.getElementById('pop')); } };
/* replace the recorded dial with a recorder, after the page's own script has loaded */
const stubRep = (page, can) => page.evaluate((can) => { window.__dial = []; window.IshurRepCall.can = () => can; window.IshurRepCall.dial = (t) => { window.__dial.push(t); return Promise.resolve(null); }; }, can);

for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + 'x' + vh + '-' + scheme, desk = vw >= 1024;
  console.log('\nלקוחות ' + tag);
  const from = calls.length;
  const { page, cx, errs } = await open({ width: vw, height: vh }, scheme);
  ok(await page.$eval('html', h => h.getAttribute('data-theme') === 'dark') === (scheme === 'dark') && await page.$eval('html', h => h.dir === 'rtl' && h.lang === 'he'), 'Hebrew, RTL, theme ' + scheme);
  ok(await page.$$eval('#list .cr[data-t]', rs => rs.length) === 3, 'three client rows');

  /* 1 · no separate dial button; the number is the dial control */
  const r1 = await page.evaluate((RS) => { const r = document.querySelector(RS), a = r.querySelector('a[data-dial]'), q = a.getBoundingClientRect(), cs = getComputedStyle(a);
    return { repBtn: r.querySelectorAll('.repcall-btn,[data-repcall]').length, tels: [...r.querySelectorAll('a[href^="tel:"]')].length, telIcon: [...r.querySelectorAll('a[href^="tel:"]')].filter(x => x.querySelector('svg')).length,
      text: a.textContent.trim(), href: a.getAttribute('href'), title: a.title, aria: a.getAttribute('aria-label'), shown: a.getClientRects().length > 0 && cs.visibility !== 'hidden', w: Math.round(q.width), h: Math.round(q.height) }; }, row(1));
  ok(r1.repBtn === 0 && r1.telIcon === 0 && r1.tels === 1, 'row: no recorded-dial button and no call icon; one dial control', JSON.stringify([r1.repBtn, r1.telIcon, r1.tels]));
  ok(r1.shown && r1.text === '052-1234567' && r1.href === 'tel:+972521234567', 'row: the number is on screen and is the dial control', r1.text + ' ' + r1.href);
  ok(r1.title === 'חיוג' && /^חיוג/.test(r1.aria || ''), 'the number has a tooltip and an aria-label "חיוג"', r1.title + ' / ' + r1.aria);
  if (!desk) ok(r1.h >= 44, 'phone: the number is a 44px target', r1.w + 'x' + r1.h);
  /* the short row: the quiet line is whole, the rows keep their height, the owner tag is on screen inside its row */
  const lay = await page.evaluate((RS) => { const r = document.querySelector(RS), ms = r.querySelector('.c-n .ms'), own = r.querySelector('.cr-own'), R = r.getBoundingClientRect(), o = own && own.getBoundingClientRect(), box = (e) => e.getBoundingClientRect(), hit = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
    const msR = box(ms), pill = box(r.querySelector('.c-st .cr-b')), num = box(r.querySelector('a[data-dial]'));
    return { msShown: ms.getClientRects().length > 0, msCut: ms.scrollWidth > ms.clientWidth + 1, msHits: ms.getClientRects().length > 0 && (hit(msR, pill) || hit(msR, num)), hs: [...document.querySelectorAll('#list .cr[data-t]')].map(x => Math.round(x.getBoundingClientRect().height)), own: own ? { text: own.textContent, shown: own.getClientRects().length > 0, inRow: o.top >= R.top - 1 && o.bottom <= R.bottom + 1 && o.left >= R.left && o.right <= R.right } : null }; }, row(1));
  ok(lay.own && lay.own.text === 'שלו' && lay.own.shown && lay.own.inRow, 'who handles the client: the tag is on screen, inside its row', JSON.stringify(lay.own));
  if (!desk) ok(lay.msShown && !lay.msCut && !lay.msHits && Math.max(...lay.hs) <= 72 && Math.min(...lay.hs) >= 56, 'phone: the quiet line (occasion · date · confirmations) is whole and touches nothing; rows 56–72px', JSON.stringify([lay.msCut, lay.msHits, lay.hs]));

  /* can() false → the plain tel: link acts (the page does not cancel it), nothing else opens */
  await stubRep(page, false);
  const plain = await page.evaluate((RS) => { const a = document.querySelector(RS + ' a[data-dial]'); let dp = null; const h = (e) => { dp = e.defaultPrevented; e.preventDefault(); }; document.addEventListener('click', h, { once: true }); a.click(); return { dp, dial: window.__dial.length }; }, row(1));
  ok(plain.dp === false && plain.dial === 0, 'may not dial from the system: the number stays a plain tel: link', JSON.stringify(plain));
  ok(!(await page.$('#pop')) && await vis(page, '#crMenu') === 0, 'a click on the number does not open the client window');

  /* can() true → the recorded dial, with this client as the target */
  await stubRep(page, true);
  await page.click(row(1) + ' a[data-dial]'); await page.waitForTimeout(150);
  const dl = await page.evaluate(() => window.__dial);
  ok(dl.length === 1 && dl[0].phone === '0521234567' && dl[0].type === 'client' && dl[0].token === T(1) && dl[0].id === T(1) && dl[0].name === 'דנה ואבי' && dl[0].event === 'החתונה של דנה ואבי', 'may dial: a click on the number starts the recorded dial for this client', JSON.stringify(dl).slice(0, 140));
  ok(!(await page.$('#pop')) && await vis(page, '#crMenu') === 0, 'the dial click does not open the client window either');

  /* 5 · at most three direct actions in a row, the rest under the three dots */
  const acts = await page.evaluate((RS) => [...document.querySelector(RS).querySelectorAll('a,button')].filter(e => e.getClientRects().length && !e.matches('[data-dial]')).map(e => ({ k: e.dataset.go || (e.dataset.chat !== undefined ? 'chat' : e.className), text: e.textContent.trim(), title: e.title, aria: e.getAttribute('aria-label'), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) })), row(1));
  const direct = acts.filter(a => a.k !== 'more');
  ok(direct.length <= 3 && acts.every(a => a.text === '' && a.title && a.aria), 'row: at most three direct actions, each an icon with a tooltip and an aria-label', acts.map(a => a.k + ' ' + a.w + 'x' + a.h).join(', '));
  if (desk) {
    /* 07/12 Richard: no three dots in the row; the client file opens from the header of ניהול לקוח */
    ok(!acts.some(a => a.k === 'more') && !acts.some(a => a.k === 'file') && acts.filter(a => a.k === 'dash' || a.k === 'manage').length === 2, 'row: only the board and ניהול לקוח; no three dots', acts.map(a => a.k).join());
    await page.click(row(1) + ' [data-go=manage]'); await page.waitForSelector('#pop #mgFile');
    const mf = await page.evaluate(() => { const a = document.getElementById('mgFile'), r = a.getBoundingClientRect(); return { href: a.getAttribute('href'), tgt: a.target, text: a.textContent.trim(), vis: r.width > 0 && r.height >= 36 }; });
    ok(mf.href === 'client-file.html?t=' + T(1) && mf.tgt === '_blank' && mf.text.indexOf('תיק לקוח') === 0 && mf.vis, 'ניהול לקוח: the client file link at the top opens this client\'s file', JSON.stringify(mf));
    if (shots) await page.screenshot({ path: path.join(shots, 'clients-manage-file-' + tag + '.png') });
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(!(await page.$('#pop')), 'Escape closes ניהול לקוח');
  } else ok(acts.every(a => a.w >= 44 && a.h >= 44), 'phone: every row action is a 44px target', acts.map(a => a.w + 'x' + a.h).join());

  /* 2 · a click on a button / link in the row does not open the client window */
  await page.evaluate((RS) => { const a = document.querySelector(RS + ' a[data-chat]'); a.addEventListener('click', e => e.preventDefault(), { once: true }); a.click(); }, row(1));
  ok(!(await page.$('#pop')), 'a click on the chat icon does not open the client window');
  if (desk) {
    await page.evaluate((RS) => { const a = document.querySelector(RS + ' a[data-go=dash]'); a.addEventListener('click', e => e.preventDefault(), { once: true }); a.click(); }, row(1));
    ok(!(await page.$('#pop')), 'a click on the board icon does not open the client window');
  }
  /* an element with data-act / data-ops inside a row is an action too (none ships in a row today; the rule is checked with a probe) */
  await page.evaluate((RS) => { const s = document.createElement('span'); s.id = 'probe'; s.setAttribute('data-ops', 'x'); s.textContent = '·'; document.querySelector(RS + ' .c-n').appendChild(s); }, row(3));
  await page.evaluate(() => document.getElementById('probe').click());
  ok(!(await page.$('#pop')), 'a click on something that carries data-ops does not open the client window');
  await page.evaluate(() => document.getElementById('probe').remove());

  /* 2 · a click anywhere else on the row opens the window, for that client, without a chooser on the way */
  for (const cell of desk ? ['.c-n', '.c-st', '.c-dt', '.c-pd'] : ['.c-n', '.c-st']) {
    await page.click(row(2) + ' ' + cell, cell === '.c-n' ? { position: { x: 8, y: 8 } } : {});
    await page.waitForSelector('#pop .pop', { timeout: 4000 }).catch(() => {});
    const o = await page.evaluate(() => { const p = document.querySelector('#pop .pop'); return { t: p && p.dataset.t, menu: !document.getElementById('crMenu').hidden }; });
    ok(o.t === T(2) && !o.menu, 'a click on the row (' + cell + ') opens "ניהול לקוח" of that client, no chooser', JSON.stringify(o).slice(0, 60));
    await closePop(page);
  }
  await page.focus(row(2)); await page.keyboard.press('Enter'); await page.waitForSelector('#pop .pop');
  ok(await page.$eval('#pop .pop', p => p.dataset.t) === T(2), 'Enter on the row: the same');

  /* 4 · no feedback → nothing, in the row and in the window (T2 only opened the form, T3 has no record) */
  const none2 = await page.evaluate((RS) => ({ row: document.querySelectorAll(RS + ' .cr-fb').length, win: !!document.getElementById('popFb'), txt: /ימליץ \d|חוויה \d|פתח\/ה את הטופס/.test(document.querySelector(RS).textContent + document.querySelector('#pop .pop').textContent) }), row(2));
  ok(none2.row === 0 && !none2.win && !none2.txt, 'a client who only opened the form: no feedback line, no feedback block', JSON.stringify(none2));
  await closePop(page);
  await page.click(row(3) + ' .c-st'); await page.waitForSelector('#pop .pop');
  ok(await page.$$eval(row(3) + ' .cr-fb', x => x.length) === 0 && !(await page.$('#popFb')), 'a client with no feedback: nothing in the row, nothing in the window');
  await closePop(page);

  /* 4 · feedback → the scores and the note */
  const fr = await page.evaluate((RS) => { const f = document.querySelector(RS + ' .cr-fb'), s = f.querySelector('span'); return { shown: f.getClientRects().length > 0, text: f.textContent, title: s.title, img: f.querySelectorAll('img').length }; }, row(1));
  if (desk) ok(fr.shown && fr.text.includes('ימליץ 9 · חוויה 10') && fr.text.includes('היה מעולה') && fr.text.includes('…') && !fr.text.includes('תודה רבה על הכל') && fr.title.includes('תודה רבה על הכל!') && fr.img === 0, 'row: "ימליץ 9 · חוויה 10" and the note, shortened, the whole note in the tooltip, escaped', fr.text.replace(/\s+/g, ' ').slice(0, 110));
  else ok(fr.img === 0, 'phone: the short row leaves the feedback to the window (checked there)', 'shown in row: ' + fr.shown);
  await page.click(row(1) + ' .c-st'); await page.waitForSelector('#pop .pop'); await page.waitForTimeout(400);
  const fw = await page.evaluate(() => { const b = document.getElementById('popFb'); if (!b) return null; const q = b.getBoundingClientRect(); return { shown: b.getClientRects().length > 0, text: b.innerText, img: b.querySelectorAll('img').length, fits: q.left >= 0 && q.right <= innerWidth + 1, pops: document.querySelectorAll('#popFb').length }; });
  ok(fw && fw.shown && fw.text.includes('משוב מהלקוח') && fw.text.includes('ימליץ 9 · חוויה 10') && fw.text.includes(LONG) && fw.img === 0 && fw.fits && fw.pops === 1, 'window: the scores and the whole note, as text', fw ? fw.text.replace(/\s+/g, ' ').slice(0, 90) : 'no #popFb');
  if (shots) await page.screenshot({ path: path.join(shots, 'clients-feedback-' + tag + '.png') });
  /* the window's own number dials too */
  const hd = await page.evaluate(() => { window.__dial = []; const a = document.querySelector('#pop .mg-sub a[data-dial]'); if (!a) return null; a.click(); return { href: a.getAttribute('href'), n: window.__dial.length, t: window.__dial[0] && window.__dial[0].token, rep: document.querySelectorAll('#pop .mg-h .repcall-btn').length }; });
  ok(hd && hd.href === 'tel:+972521234567' && hd.n === 1 && hd.t === T(1) && hd.rep === 0, 'window: the number in the header dials the same way', JSON.stringify(hd));

  /* 3 · the feedback request: a copy, with this event's link; no send button, nothing sent */
  await page.click('#pop [data-mgcat="overview"]'); await page.waitForTimeout(150);   /* 22/12 four tabs: the feedback copy is in "סקירה" → קישורים, behind "עוד" */
  if (!(await page.$eval('#pop details[data-more="ov-links"]', d => d.open))) { await page.click('#pop details[data-more="ov-links"] > summary'); await page.waitForTimeout(150); }
  const fbBtn = await page.evaluate(() => { const b = document.querySelector('#pop [data-act="fblinks"]'), g = b.closest('.mg-g'), q = b.getBoundingClientRect(); return { n: document.querySelectorAll('#pop [data-act="fblinks"]').length, label: b.textContent.trim(), group: g.querySelector('.mg-gt').textContent.trim(), others: [...g.querySelectorAll('button,a')].length, send: [...document.querySelectorAll('#pop button, #pop a')].filter(x => /בקש משוב/.test(x.textContent)).length, shown: b.getClientRects().length > 0, h: Math.round(q.height), tip: b.dataset.tip || b.title }; });
  ok(fbBtn.n === 1 && fbBtn.shown && fbBtn.label === 'העתק הודעת בקשת משוב' && fbBtn.group === 'משוב' && fbBtn.others === 1, 'window: group "משוב" with one button, "העתק הודעת בקשת משוב"', JSON.stringify(fbBtn).slice(0, 120));
  ok(fbBtn.send === 0 && /לא נשלח כלום/.test(fbBtn.tip), 'no "בקש משוב מהלקוח" send button (no route sends this text); the tooltip says nothing is sent');
  if (!desk) ok(fbBtn.h >= 44, 'phone: the copy button is a 44px target', fbBtn.h);
  await page.evaluate(() => navigator.clipboard.writeText('—'));
  await page.click('#pop [data-act="fblinks"]'); await page.waitForTimeout(250);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ok(clip.includes('https://ishur.io/feedback.html?t=' + T(1)) && clip.includes('החתונה של דנה ואבי') && clip.split('feedback.html?t=').length === 2, 'the copy puts the request with https://ishur.io/feedback.html?t=<token> in the clipboard', clip.replace(/\s+/g, ' ').slice(0, 70) + '…');
  ok(await noHScroll(page), 'no sideways scroll with the window open');
  const rad = await page.evaluate(() => { let m = 0; document.querySelectorAll('#list *').forEach(el => { if (!el.getClientRects().length) return; const v = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, circle = el.offsetWidth === el.offsetHeight && v >= el.offsetWidth / 2 && el.offsetWidth <= 12; if (v > m && !circle && !/999|99px|50%/.test(getComputedStyle(el).borderTopLeftRadius)) m = v; }); return m; });
  ok(rad <= 8, 'radius ≤ 8px in the list and the window', rad + 'px');
  await closePop(page);
  ok(await noHScroll(page), 'no sideways scroll on the list');
  if (shots) await page.screenshot({ path: path.join(shots, 'clients-' + tag + '.png') });

  const sent = calls.slice(from).filter(c => SENDS.test(c.name));
  ok(sent.length === 0, 'nothing was sent: no call to a sending route', sent.map(c => c.name).join());
  ok(errs.length === 0, 'no console errors, no page errors, no native dialog', errs.join(' | ').slice(0, 300));
  await cx.close();
}

/* the widths between: the number is on screen and nothing scrolls sideways */
console.log('\nרוחבים');
for (const vw of [1024, 1100, 1240, 1329, 1330, 768, 601, 360]) {
  const { page, cx, errs } = await open({ width: vw, height: 800 }, 'light');
  const w = await page.evaluate((RS) => { const a = document.querySelector(RS + ' a[data-dial]'), q = a.getBoundingClientRect(), c = document.querySelector(RS + ' a[data-chat]').getBoundingClientRect(), r = document.querySelector(RS).getBoundingClientRect(), n = document.querySelector(RS + ' .c-n b').getBoundingClientRect(); return { shown: a.getClientRects().length > 0, inRow: q.left >= r.left - 1 && q.right <= r.right + 1 && c.left >= r.left - 1, apart: q.right <= c.left + 1 || c.right <= q.left + 1, name: Math.round(n.width), own: (() => { const o = document.querySelector(RS + ' .cr-own'); if (!o || !o.getClientRects().length) return false; const b = o.getBoundingClientRect(); return b.top >= r.top - 1 && b.bottom <= r.bottom + 1 && b.left >= r.left && b.right <= r.right; })(), ms: (() => { const m = document.querySelector(RS + ' .c-n .ms'); return !m.getClientRects().length || m.scrollWidth <= m.clientWidth + 1; })() }; }, row(1));
  ok(w.shown && w.inRow && w.apart && w.own && w.ms && w.name >= 48 && await noHScroll(page) && errs.length === 0, vw + 'px: the number is in the row beside the chat icon, the owner tag inside the row, the quiet line whole, no sideways scroll', JSON.stringify(w) + (errs.length ? ' ' + errs[0] : ''));
  await cx.close();
}

await browser.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
