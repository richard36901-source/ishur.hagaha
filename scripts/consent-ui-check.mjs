// PW_PATH=…/playwright/index.mjs node <repo>/scripts/consent-ui-check.mjs [shots-dir]      (28/11/2026, terms consent)
// The terms tick in a real browser, with the Worker stubbed (nothing real is called, nothing is written):
//   W  the setup wizard's last step (upload.html): unticked box, the button waits and says why, the link opens the terms,
//      tick → the save posts the consent with what happened; the team sees a note and no box
//   B  the board (dashboard.html): the "לפני שמתחילים" sheet, page behind blurred and inert, the board's own calls wait,
//      tick → accept is posted with the events, IshurConsent.ready / 'ishur:consent-ok'; a client with an acceptance and
//      the team are not asked; a save that fails stays calm and never locks; the notice mode can be closed
//   O  the purchase: the site popup posts the tick to the Worker before the payment page; the order page sends it with the order
//   A  the app's shell (app/www): the Worker's 428 opens the same sheet; after the tick the event loads again
//   P  the team's proof page (next/consent.html) renders a real proof and downloads it
// at 390x844 and 1440x900, in Hebrew and English. Exit 0 = every check passed.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PW = process.env.PW_PATH || join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(pathToFileURL(PW));
const C = await import(pathToFileURL(join(ROOT, 'worker/consent.js')));
const { TEXT, TERMS } = await import(pathToFileURL(join(ROOT, 'worker/terms-version.js')));

let fails = 0, passes = 0;
const ok = (c, name, extra = '') => { if (c) { passes++; console.log('  ✓ ' + name); } else { fails++; console.log('  ✗ ' + name + (extra ? ' · ' + extra : '')); } };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.webmanifest': 'application/json' };
const srv = createServer((req, res) => {
  const p = join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!p.startsWith(ROOT) || !existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
}).listen(0);
const HOST = `http://localhost:${srv.address().port}`;
const TOK = 'aaaaaaaa-1111-4222-8333-444444444444';
const STAFF = 'us.' + 'a'.repeat(64);
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

/* a real proof for the proof page: records made by the worker's own code, in memory */
async function realProof() {
  const m = new Map(), kv = { get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); } };
  const r2m = new Map(), env = { RATE: kv, AUDIT_R2: { put: async (k, v) => { r2m.set(k, String(v)); }, get: async k => r2m.has(k) ? { text: async () => r2m.get(k) } : null, head: async k => r2m.has(k) ? {} : null } };
  const req = new Request('https://go.ishur.io/x', { headers: { 'cf-connecting-ip': '9.9.9.9', 'cf-ipcountry': 'IL', 'user-agent': 'Mozilla/5.0 (iPhone)' } });
  await C.purchaseTick(env, req, { phone: '972521234567', name: 'דנה כהן', consent: { ticked: true, sentence: 'קראתי ואני מסכימ/ה לתקנון ולתנאי השימוש *', tick: new Date().toISOString(), go: new Date().toISOString() }, order: { plan: 'pro', guests: '300' } });
  await C.linkPurchase(env, { token: TOK, phone: '972521234567', name: 'דנה כהן', ref: 'ASM-778899', sum: 379, desc: '300 רשומות פרמיום' });
  const proof = await C.proofOf(env, TOK), client = { name: 'דנה כהן', phone: '972521234567' };
  return { json: { ok: true, client, ...proof }, html: C.proofHtml(proof, client) };
}
const PROOF = await realProof();

const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome', headless: true }));
const errors = [];
/* one page with the Worker stubbed. st = the mutable state of the stub. */
async function open(path, vp, st, init = {}) {
  const context = await browser.newContext({ viewport: vp, acceptDownloads: true });
  await context.addInitScript(v => { try { for (const k of Object.keys(v)) localStorage.setItem(k, v[k]); } catch (e) {} }, init);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(path.split('?')[0] + ': ' + String(e.message)));
  st.calls = []; st.accepted = !!st.accepted;
  await context.route(u => !String(u).startsWith(HOST + '/'), async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (!u.pathname.startsWith('/api/')) { if (rq.isNavigationRequest()) { st.nav = st.nav || []; st.nav.push({ url: rq.url(), at: Date.now() }); return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>payment page (stub)</title>' }); } return route.fulfill({ status: 204, body: '' }); }
    let body = null; try { body = rq.postDataJSON(); } catch (e) { body = null; }
    st.calls.push({ path: u.pathname, q: u.search, body, raw: rq.postData() || '', staff: rq.headers()['x-ishur-staff'] || '', at: Date.now() });
    const json = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(o) });
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }, body: '' });
    if (u.pathname === '/api/consent') {
      const a = body && body.action;
      if (a === 'state') return json({ ok: true, need_setup: !st.accepted && !st.staff, need_board: !st.accepted && !st.staff, reason: st.reason || 'pending', mode: st.mode || 'off', staff: !!st.staff, terms: st.terms || { hash: TERMS.hash, updated: TERMS.updated, current: true, url: '' } });
      if (a === 'accept') { if (st.failAccept > 0) { st.failAccept--; return json({ ok: false, error: 'not-saved', retry: true }, 503); } st.accepted = true; return json({ ok: true, id: '1-board', need_board: false }); }
      return json({ ok: true });
    }
    if (u.pathname === '/api/status') {
      if (!(body && body.view === 'upload') && !st.accepted && !st.staff && st.enforce) return json({ ok: false, error: 'consent-required' }, 428);
      return json({ ok: true, token: TOK, event: { name: 'החתונה של דנה ויוסי', plan: 'הכל כלול', guests_tier: 300, event_date: day(40) }, totals: { invitations: 5, confirmed: 0 }, guests: [], sends: [] });
    }
    if (u.pathname === '/api/event') return json({ ok: true });
    if (u.pathname === '/api/account/me') return json({ ok: true, phone: '972521234567', name: 'דנה כהן', events: [{ token: TOK, name: 'החתונה של דנה ויוסי', title: 'החתונה של דנה ויוסי', event_date: day(40), date: day(40) }] });
    if (u.pathname === '/api/consent-proof') return json(body && body.format === 'html' ? { ok: true, filename: 'ishur-consent-aaaaaaaa.html', html: PROOF.html } : PROOF.json);
    if (u.pathname === '/api/quote-from-site') return json({ ok: true, url: HOST + '/thanks.html?stub=1', sum: 458 });
    return json({ ok: true });
  });
  await page.goto(HOST + path, { waitUntil: 'domcontentloaded' });
  return { page, context };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png') }).catch(() => {}); };
const text = (page, sel) => page.$eval(sel, el => el.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');

try {
  for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) for (const lang of ['he', 'en']) {
    const tag = `${vp.width}x${vp.height} ${lang}`, X = TEXT[lang], q = lang === 'he' ? '' : '&lang=' + lang;
    const fname = `${vp.width}-${lang}`;

    /* ── W: the setup wizard ── */
    console.log(`W wizard · ${tag}`);
    { const st = {}; const { page, context } = await open(`/upload.html?t=${TOK}&step=2${q}`, vp, st);
      await page.waitForSelector('#consentChk', { timeout: 8000 }).catch(() => {});
      ok(await page.$eval('#setupView', el => el.classList.contains('on')).catch(() => false), 'the last step of the setup is on screen');
      ok(await page.$eval('#consentChk', el => el.type === 'checkbox' && !el.checked).catch(() => false), 'the box is there and unticked');
      ok(await text(page, '#consentBox label') === X.s.join(''), 'the sentence in ' + lang, await text(page, '#consentBox label'));
      ok(await page.$eval('#saveBtn', el => el.disabled), 'the finishing button waits');
      ok(await text(page, '#consentHint') === X.need && await page.$eval('#consentHint', el => !el.hidden), 'and says why', await text(page, '#consentHint'));
      ok(await page.evaluate(() => { const b = document.getElementById('consentBox').getBoundingClientRect(), s = document.getElementById('saveBtn').getBoundingClientRect(); return b.bottom <= s.top + 1 && b.width > 200; }), 'the box sits right above the button');
      ok(await page.$eval('#consentBox label', el => parseFloat(getComputedStyle(el).borderTopLeftRadius) <= 8 && el.getBoundingClientRect().height >= 44), 'radius ≤ 8px, a touch target');
      ok(await page.$eval('#consentBox', el => el.getAttribute('dir')) === (lang === 'he' ? 'rtl' : 'ltr'), 'direction follows the language');
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scroll');
      const href = await page.$eval('#consentTerms', el => el.getAttribute('href'));
      ok(/terms\.html\?c=[a-z0-9]{6,}$/.test(href) && await page.$eval('#consentTerms', el => el.target === '_blank'), 'the words "תנאי השימוש" link to the terms in a new tab', href);
      const [tp] = await Promise.all([context.waitForEvent('page'), page.click('#consentTerms')]);
      await tp.waitForLoadState('domcontentloaded');
      ok(/\/terms\.html\?c=/.test(tp.url()) && /28\.11\.2026/.test(await tp.textContent('.updated')), 'the link opens the terms page', tp.url());
      await tp.waitForLoadState('load'); await tp.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));   /* the reader reaches the end of the terms */
      await tp.waitForFunction(() => Object.keys(localStorage).some(k => k.indexOf('ishur_terms_read:') === 0 && JSON.parse(localStorage.getItem(k)).end), null, { timeout: 4000 }).catch(() => {}); await tp.close();
      await page.check('#consentChk');
      ok(await page.$eval('#saveBtn', el => !el.disabled) && await page.$eval('#consentHint', el => el.hidden), 'ticked → the button is free');
      await shot(page, 'wizard-' + fname);
      /* a valid setup, then finish */
      await page.evaluate(d => {
        const set = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
        const occ = document.getElementById('f-occasion'); occ.value = occ.options[1] ? occ.options[1].value : occ.value; occ.dispatchEvent(new Event('change', { bubbles: true }));
        set('f-name1', 'דנה'); set('f-name2', 'יוסי'); set('f-venue', 'האולם'); set('f-addr', 'הרצל 1'); set('f-city', 'חיפה'); set('f-edate', d.ed);
        const t = document.getElementById('f-time'); if (![...t.options].some(o => o.value === '19:30')) t.appendChild(new Option('19:30', '19:30')); set('f-time', '19:30'); set('f-sd1', d.s1);
        ['f-title', 'f-extra'].forEach(id => { const el = document.getElementById(id); if (el && el.offsetParent) set(id, 'אירוע'); });
      }, { ed: day(60), s1: day(20) });
      await page.waitForFunction(() => !window.IshurGuard || IshurGuard.ready(), null, { timeout: 15000 });   /* the site's own guard refuses a form sent seconds after the page opened */
      await page.click('#saveBtn'); await page.waitForTimeout(900);
      if (!st.calls.some(c => c.path === '/api/event')) console.log('    debug:', await page.evaluate(() => JSON.stringify({ views: [...document.querySelectorAll('.view.on')].map(v => v.id), err: (document.getElementById('errText') || {}).textContent, ferr: [...document.querySelectorAll('.ferr')].map(e => e.textContent).filter(Boolean), custom: (document.getElementById('customErr') || {}).textContent, dis: document.getElementById('saveBtn').disabled, ed: document.getElementById('f-edate').value, sd1: document.getElementById('f-sd1').value })));
      const ev = st.calls.find(c => c.path === '/api/event');
      const m = ev && /name="consent"\r\n\r\n([^\r]+)/.exec(ev.raw); let cj = null; try { cj = JSON.parse(m[1]); } catch (e) {}
      ok(!!cj && cj.ticked === true && cj.sentence === X.s.join('') && cj.lang === lang, 'finishing posts the consent with the sentence shown', ev ? (m ? m[1].slice(0, 120) : 'no consent field · ' + (await page.$$eval('#setupView .bad', a => a.map(x => x.id || x.className).join(','))) ) : 'no save call · bad: ' + (await page.$$eval('#setupView .bad', a => a.map(x => x.id || x.className).join(','))));
      ok(!!cj && /^\d{4}-/.test(cj.opened) && cj.opens === 1 && /^\d{4}-/.test(cj.end) && /^\d{4}-/.test(cj.tick) && /^\d{4}-/.test(cj.go) && cj.tick <= cj.go, 'with the events: terms opened, its end reached, ticked, pressed', JSON.stringify(cj || {}).slice(0, 200));
      await context.close(); }
    /* the team in the wizard */
    { const st = { staff: true }; const { page, context } = await open(`/upload.html?t=${TOK}&step=2${q}`, vp, st, { ishur_calls_key: STAFF });
      await page.waitForSelector('#consentBox .icg-note', { timeout: 8000 }).catch(() => {});
      ok(await text(page, '#consentBox .icg-note') === X.staff && !(await page.$('#consentChk')), 'the team: a note, no box to tick', await text(page, '#consentBox'));
      ok(await page.$eval('#saveBtn', el => !el.disabled), 'the team can finish the setup');
      ok(st.calls.filter(c => c.path === '/api/consent').every(c => c.staff === STAFF), 'the team session travels with the call');
      await context.close(); }

    /* ── B: the board ── */
    console.log(`B board · ${tag}`);
    { const st = { enforce: true }; const { page, context } = await open(`/dashboard.html?t=${TOK}${q}`, vp, st);
      await page.waitForSelector('.icg', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(450);   /* the sheet's entrance has ended */
      ok(await text(page, '#icg-t') === X.title && await text(page, '.icg p') === X.text, 'the sheet: title and one line in ' + lang, await text(page, '.icg'));
      ok(await text(page, '.icg label') === X.b.join('') && await text(page, '#icg-go') === X.go, 'the box sentence and the button');
      ok(await page.$eval('#icg-box', el => !el.checked) && await page.$eval('#icg-go', el => el.disabled), 'unticked, the button waits');
      ok(await page.evaluate(() => document.documentElement.classList.contains('icg-on') && [...document.body.children].filter(e => !e.classList.contains('icg-bg') && e.tagName !== 'SCRIPT' && e.tagName !== 'STYLE').every(e => e.hasAttribute('inert') && /blur/.test(getComputedStyle(e).filter))), 'the board behind is blurred and inert');
      ok(!st.calls.some(c => c.path === '/api/status'), 'the board asked for no data before the tick');
      ok(await page.evaluate(() => window.IshurConsent && IshurConsent.state === 'asking' && typeof IshurConsent.ready.then === 'function'), 'IshurConsent.ready is there, not yet resolved');
      ok(await page.$eval('.icg', el => parseFloat(getComputedStyle(el).borderTopLeftRadius) <= 8 && !/rgb\(2\d\d, [0-9]{1,2}, [0-9]{1,2}\)/.test(getComputedStyle(el).color)), 'radius ≤ 8px, no red');
      ok(await page.$eval('.icg', el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }), 'the sheet fits the screen');
      await page.evaluate(() => { window.__ok = 0; document.addEventListener('ishur:consent-ok', e => { window.__ok = e.detail.accepted ? 2 : 1; }); });
      await shot(page, 'board-' + fname);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      ok(await page.$eval('.icg', el => { const c = getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number); return c[0] + c[1] + c[2] < 200; }), 'dark theme: a dark sheet');
      await shot(page, 'board-dark-' + fname);
      await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
      const [tp] = await Promise.all([context.waitForEvent('page'), page.click('#icg-terms')]);
      await tp.waitForLoadState('domcontentloaded'); ok(/\/terms\.html\?c=/.test(tp.url()), 'the link opens the terms'); await tp.close();
      await page.check('#icg-box'); ok(await page.$eval('#icg-go', el => !el.disabled), 'ticked → the button is free');
      await page.click('#icg-go'); await page.waitForTimeout(900);
      const a = st.calls.find(c => c.path === '/api/consent' && c.body && c.body.action === 'accept');
      ok(!!a && a.body.token === TOK && a.body.consent.ticked === true && a.body.consent.sentence === X.b.join('') && a.body.consent.lang === lang && a.body.consent.via === 'sheet', 'accept is posted with the sentence shown', JSON.stringify(a ? a.body : {}).slice(0, 200));
      ok(!!a && /^\d{4}-/.test(a.body.consent.opened) && a.body.consent.opens === 1 && /^\d{4}-/.test(a.body.consent.tick) && /^\d{4}-/.test(a.body.consent.go) && /^\d+x\d+@/.test(a.body.consent.screen), 'with the events and the screen');
      ok(!(await page.$('.icg')) && await page.evaluate(() => !document.documentElement.classList.contains('icg-on') && ![...document.body.children].some(e => e.hasAttribute('data-icg-inert'))), 'the sheet is gone and the board is usable');
      ok(await page.evaluate(() => window.__ok === 2 && IshurConsent.state === 'ok') && await page.evaluate(() => IshurConsent.ready.then(r => r.accepted)), "'ishur:consent-ok' fired and IshurConsent.ready resolved");
      const s1 = st.calls.find(c => c.path === '/api/status');
      ok(!!s1 && s1.at > a.at && /cg=1/.test(s1.q), 'only then the board asked for its data');
      await context.close(); }
    /* a client whose acceptance is on file, and the team: no sheet */
    { const st = { accepted: true, enforce: true }; const { page, context } = await open(`/dashboard.html?t=${TOK}${q}`, vp, st);
      await page.waitForTimeout(1200);
      ok(!(await page.$('.icg')) && await page.evaluate(() => IshurConsent.ready.then(r => r.accepted === false)), 'a client who already accepted is not asked');
      ok(st.calls.some(c => c.path === '/api/consent' && c.body.action === 'state' && c.body.entry === 'board') && st.calls.some(c => c.path === '/api/status'), 'the entry is reported, the board loads');
      await context.close(); }
    { const st = { staff: true, enforce: true }; const { page, context } = await open(`/dashboard.html?t=${TOK}${q}`, vp, st, { ishur_calls_key: STAFF });
      await page.waitForTimeout(1200);
      ok(!(await page.$('.icg')), 'the team is never asked');
      ok(st.calls.filter(c => c.path === '/api/status').length > 0 && st.calls.filter(c => c.path === '/api/status').every(c => c.staff === STAFF), 'and its calls carry the team session');
      await context.close(); }
  }

  /* once is enough for these */
  const vp = { width: 390, height: 844 };
  console.log('B board · the save fails, the notice mode, the server answer');
  { const st = { enforce: true, failAccept: 3 }; const { page, context } = await open(`/dashboard.html?t=${TOK}`, vp, st);
    await page.waitForSelector('.icg'); await page.check('#icg-box');
    await page.click('#icg-go'); await page.waitForTimeout(500);
    ok(await text(page, '.icg-m') === TEXT.he.fail && await page.$eval('#icg-go', el => !el.disabled), 'a save that failed: one calm line, the button is free again', await text(page, '.icg-m'));
    ok(!/שגיאה|נכשל|חסר/.test(await text(page, '.icg')), 'no failure wording');
    await page.click('#icg-go'); await page.waitForTimeout(400); await page.click('#icg-go'); await page.waitForTimeout(500);
    ok(await text(page, '.icg-m a') === TEXT.he.help && /wa\.me|whatsapp/.test(await page.$eval('.icg-m a', el => el.href)), 'after three tries: the way to us on WhatsApp');
    ok(st.calls.filter(c => c.body && c.body.action === 'accept').map(c => c.body.attempt).join() === '1,2,3', 'each try is numbered for the server');
    await page.click('#icg-go'); await page.waitForTimeout(700);
    ok(!(await page.$('.icg')), 'the next try goes through and the client is in');
    await context.close(); }
  { const st = { enforce: false, reason: 'changed', mode: 'notice' }; const { page, context } = await open(`/dashboard.html?t=${TOK}`, vp, st);
    await page.waitForSelector('.icg');
    ok(await text(page, '#icg-t') === 'עדכנו את תנאי השימוש' && await text(page, '.icg p') === 'כדי להמשיך להשתמש בלוח הבקרה צריך לאשר את הגרסה המעודכנת.', 'a changed version: its own title and line');
    await page.click('#icg-later'); await page.waitForTimeout(600);
    const sh = st.calls.find(c => c.body && c.body.action === 'shown');
    ok(!(await page.$('.icg')) && !!sh && sh.body.outcome === 'closed' && /^\d{4}-/.test(sh.body.shown_at) && /^\d{4}-/.test(sh.body.closed_at), 'notice mode: it can be closed, and "shown, not accepted" is reported with its times');
    ok(st.calls.some(c => c.path === '/api/status'), 'and the board works');
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200);
    ok(!(await page.$('.icg')), 'not again the same day');
    await context.close(); }
  { /* this device believes it accepted, the server says otherwise (a newer rule, another device): the 428 opens the sheet */
    const st = { enforce: true }; const { page, context } = await open(`/seating.html?t=${TOK}`, vp, st, { ['ishur_consent_ok:' + TOK.slice(0, 8)]: '1' });
    await page.waitForSelector('.icg', { timeout: 8000 }).catch(() => {});
    ok(!!(await page.$('.icg')), 'another board page (seating): the sheet opens there too');
    await context.close(); }
  { const OLD = 'c'.repeat(64), st = { terms: { hash: OLD, updated: '01.10.2026', current: false, url: 'https://go.ishur.io/terms/v/' + OLD } }; const { page, context } = await open(`/dashboard.html?t=${TOK}`, vp, st);
    await page.waitForSelector('.icg');
    ok(await page.$eval('#icg-terms', el => el.href) === st.terms.url, "an event under an older terms version: the link opens the event's own version");
    await context.close(); }

  console.log('A the app (app/www), signed in, with the Worker answering 428 until the tick');
  { const st = { enforce: true }; const { page, context } = await open('/app/www/index.html', vp, st, { ishurapp_session: JSON.stringify('acct.972521234567.' + 'a'.repeat(32) + '.' + 'b'.repeat(32)), ishurapp_events: JSON.stringify([{ token: TOK, name: 'החתונה של דנה ויוסי', event_date: day(40) }]), ishurapp_current: JSON.stringify(TOK) });
    await page.waitForSelector('.icg', { timeout: 10000 }).catch(() => {});
    const s428 = st.calls.find(c => c.path === '/api/status');
    ok(!!s428 && /cg=1/.test(s428.q) && s428.body.app === 1, 'the app asks for the board data and says it can show the sheet (cg=1)', JSON.stringify(st.calls.map(c => c.path)));
    ok(await text(page, '#icg-t') === TEXT.he.title && await page.evaluate(() => document.documentElement.classList.contains('icg-on')), 'the same sheet opens over the app, the screens behind are blurred');
    await page.check('#icg-box').catch(() => {}); await page.click('#icg-go').catch(() => {}); await page.waitForTimeout(1200);
    const acc = st.calls.find(c => c.body && c.body.action === 'accept');
    ok(!!acc && acc.body.token === TOK && /^acct\./.test(acc.body.board_session || '') && /^app/.test(acc.body.consent.app), "accept carries the event, the client's signed-in session and that it is the app", JSON.stringify(acc ? { t: acc.body.token, s: !!acc.body.board_session, app: acc.body.consent.app } : {}));
    const again = st.calls.filter(c => c.path === '/api/status');
    ok(!(await page.$('.icg')) && again.length >= 2 && again[again.length - 1].at > (acc ? acc.at : 0), 'after the tick the app loads the event again, without a restart');
    await shot(page, 'app-390');
    await context.close(); }

  console.log('O purchase');
  { const st = {}; const { page, context } = await open('/?plan=pro&guests=300&hostess=0&design=1&calls=1&occasion=wedding&date=2027-03-15&name=%D7%93%D7%A0%D7%94%20%D7%9B%D7%94%D7%9F&phone=0501234567&src=noa', { width: 1280, height: 900 }, st);
    await page.waitForSelector('#order-modal.open', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(400);
    await page.$eval('#pop-next', el => el.click()); await page.waitForTimeout(500);
    await page.$eval('#pop-next2', el => el.click()).catch(() => {}); await page.waitForTimeout(300);
    ok(await page.$eval('#f-terms', el => !el.checked), 'the site popup: the terms box is unticked');
    await page.$eval('#pop-submit', el => el.click()); await page.waitForTimeout(400);
    ok(!st.calls.some(c => /quote-from-site|\/api\/consent/.test(c.path)) && /לאשר את התקנון/.test(await text(page, '#e-terms')), 'without the tick nothing goes to payment');
    await page.$eval('#f-terms', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await Promise.all([page.waitForURL(/thanks\.html\?stub=1/, { timeout: 6000 }).catch(() => {}), page.$eval('#pop-submit', el => el.click())]);
    const qf = st.calls.find(c => c.path === '/api/quote-from-site');
    ok(!!qf && qf.body.consent === true && qf.body.consent_gate === 1 && /תקנון/.test(qf.body.consent_info.sentence) && /^\d{4}-/.test(qf.body.consent_info.tick), 'a server-made link (design): the tick travels with the request the server enforces', JSON.stringify(qf ? qf.body.consent_info : {}).slice(0, 160));
    await context.close(); }
  { const st = {}; const { page, context } = await open('/?plan=pro&guests=300&hostess=0&design=0&occasion=wedding&name=%D7%93%D7%A0%D7%94%20%D7%9B%D7%94%D7%9F&phone=0501234567', { width: 390, height: 844 }, st);
    await page.waitForSelector('#order-modal.open', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(400);
    await page.$eval('#pop-next', el => el.click()); await page.waitForTimeout(500);
    await page.$eval('#pop-next2', el => el.click()).catch(() => {}); await page.waitForTimeout(300);
    await page.$eval('#f-design-no', el => el.click()).catch(() => {});
    await page.$eval('#f-terms', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.$eval('#pop-submit', el => el.click()); await page.waitForTimeout(1500);
    const pc = st.calls.find(c => c.path === '/api/consent' && c.body && c.body.action === 'purchase');
    ok(!!pc && pc.body.phone === '0501234567' && pc.body.consent.ticked === true && /תקנון/.test(pc.body.consent.sentence) && pc.body.order.plan === 'pro' && !!pc.body.sig, 'a fixed payment page: the tick is posted to the Worker (stamped) before leaving', JSON.stringify(pc ? pc.body : {}).slice(0, 200));
    await page.waitForTimeout(1500);
    const nav = (st.nav || [])[0];
    ok(!!nav && !nav.url.startsWith(HOST) && !!pc && nav.at >= pc.at, 'and then the buyer lands on the payment page', nav ? nav.url.slice(0, 80) : 'no navigation · ' + page.url());
    await context.close(); }

  console.log('P proof page');
  for (const pv of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const st = {}; const { page, context } = await open(`/next/consent.html?t=${TOK}`, pv, st, { ishur_calls_key: 'k' });
    await page.waitForFunction(() => document.getElementById('proof').srcdoc.length > 100, null, { timeout: 8000 }).catch(() => {});
    ok(/דנה כהן/.test(await text(page, '#who')) && await text(page, '#state') === 'יש אישור תקנון' && /שרשרת החתימות תקינה ✓/.test(await text(page, '#chain')), `the proof page renders (${pv.width})`, await text(page, '#who') + ' | ' + await text(page, '#state'));
    ok(await page.$$eval('#tiles .t', a => a.length === 3 && a[0].classList.contains('ok') && a[1].classList.contains('wait')), 'three places: purchase ticked, setup and board waiting');
    ok((await text(page, '#gov')).includes(TERMS.hash), 'the governing terms version and its hash');
    const fr = page.frames().find(f => f !== page.mainFrame());
    const inner = fr ? await fr.content() : '';
    ok(/ASM-778899/.test(inner) && /9\.9\.9\.9/.test(inner) && /חתימה תקינה ✓/.test(inner) && inner.includes(TERMS.hash), 'the proof itself: payment reference, IP, terms hash, chain check ✓');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scroll');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('#dl')]);
    ok(!!dl && dl.suggestedFilename() === 'ishur-consent-aaaaaaaa.html', '"הורדת אסמכתא" saves one HTML file', dl ? dl.suggestedFilename() : 'no download');
    await shot(page, 'proof-' + pv.width);
    await context.close();
  }
  { const st = {}; const { page, context } = await open(`/next/consent.html?t=${TOK}`, vp, st);
    await page.waitForURL(/\/next\/login\.html\?back=/, { timeout: 5000 }).catch(() => {});
    ok(/\/next\/login\.html\?back=%2Fnext%2Fconsent\.html/.test(page.url()), 'the proof page without a team sign-in goes to the sign-in page', page.url());
    await context.close(); }
  const real = errors.filter(e => !/dashboard\.html|seating\.html|login\.html|app\/www/.test(e));   /* the board pages get a stub's bare data; their own rendering is not this check's subject */
  ok(!real.length, 'no page errors on the wizard, the site and the proof page', real.slice(0, 3).join(' | '));
} finally { await browser.close(); srv.close(); }
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
