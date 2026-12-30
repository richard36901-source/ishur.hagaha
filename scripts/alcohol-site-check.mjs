// 30/12/2026 · ניהול אלכוהול on the marketing site: the card button, the second question in the order popup, the total, and the
// request that mints the payment link. Local server, no network: /api/alcohol and /api/hostess-check are answered by the REAL
// Worker code in this process (fake KV, the Grow link hook stubbed), so the sums on screen are checked against the real price.
// Usage: node scripts/alcohol-site-check.mjs [shots-dir]      Fake names and phones only; screenshots are named -TEST.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import os from 'node:os'; import { mock } from 'node:test';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const worker = (await import(path.join(root, 'worker/index.js'))).default;
const { withAccepted } = await import(path.join(root, 'worker/consent.js'));
const realFetch = globalThis.fetch; let hooks = [];
globalThis.fetch = async (u, init = {}) => {
  u = String(u && u.url || u);
  if (u === 'https://hook.test/grow-link') { const b = JSON.parse(init.body); hooks.push(b); return new Response(JSON.stringify({ url: 'https://pay.grow.link/TEST-' + hooks.length })); }
  if (/^https:\/\/hook\.test\//.test(u)) return new Response('{}');
  if (/^http:\/\/127\.0\.0\.1/.test(u)) return realFetch(u, init);
  return new Response('{}');   /* nothing leaves this machine */
};
function kv() { const m = new Map(Object.entries(withAccepted({}))); return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }), getWithMetadata: async () => ({ value: null }) }; }
const envOf = sw => ({ ADMIN_KEY: 'k', GROW_KEY: 'gk', GROW_LINK_HOOK: 'https://hook.test/grow-link', HOOK_STATUS: 'https://hook.test/status', SLACK_HOOK: 'https://hook.test/slack', SLACK_ALERT_HOOK: 'https://hook.test/slack', ALCOHOL_ADDON: sw, RATE: kv() });
const wctx = { waitUntil: () => {}, passThroughOnException: () => {} };
let PIN = 0;   /* a pinned clock for the Worker (and, in the page, p.clock.setFixedTime): only Date is pinned, and only while the Worker answers */
const viaWorker = async (env, pn, body) => { if (PIN) mock.timers.enable({ apis: ['Date'], now: PIN }); try { return await viaWorker0(env, pn, body); } finally { if (PIN) mock.timers.reset(); } };
const viaWorker0 = async (env, pn, body) => { const r = await worker.fetch(new Request('https://go.ishur.io' + pn, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' }, body: JSON.stringify(body) }), env, wctx); return r.json(); };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + String(extra).slice(0, 320) + ']' : '')); };
const ERR_WORDS = /שגיאה|תקלה|נכשל|undefined|NaN|\bnull\b/i;
const b = await chromium.launch({ channel: 'chrome' });

async function open(w, h, scheme, sw) {
  const env = envOf(sw); hooks = [];
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700, deviceScaleFactor: 2, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript(s => { try { localStorage.setItem('ishur_theme', s); localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'essential', until: Date.now() + 800 * 864e5 })); } catch (e) {} }, scheme);   /* the cookie bar was answered (privacy choice: essential only), also under a pinned later clock */
  const p = await ctx.newPage(); p.errs = []; p.seen = []; p.paid = '';
  if (PIN) await p.clock.setFixedTime(new Date(PIN));
  p.on('pageerror', e => p.errs.push(String(e)));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  await p.route(/^https:\/\/pay\.grow\.link\//, r => { p.paid = r.request().url(); return r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>TEST</title><p id="paidpage">TEST payment page</p>' }); });
  await p.route(/\/api\//, async route => {
    const u = new URL(route.request().url()); let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch {}
    p.seen.push({ path: u.pathname, b: body });
    if (u.pathname === '/api/alcohol' || u.pathname === '/api/hostess-check') return route.fulfill({ json: await viaWorker(env, u.pathname, body) });
    return route.fulfill({ json: { ok: true } });
  });
  await p.goto(base + '/index.html', { waitUntil: 'load' });
  await p.waitForFunction(() => window.IshurPopup && document.getElementById('addon-alcohol'));
  await p.waitForFunction(() => performance.getEntriesByType('resource').some(e => /\/api\/alcohol/.test(e.name)), null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(500);
  /* the site fades its sections in: show them before a picture is taken */
  await p.addStyleTag({ content: '.fi{opacity:1!important;transform:none!important;transition:none!important}' });
  return { p, ctx };
}
const shot = async (p, name) => { if (shots) await p.screenshot({ path: path.join(shots, name + '-TEST.png') }); };
const card = p => p.evaluate(() => { const g = document.getElementById('addon-alcohol-go'), w = document.getElementById('addon-alcohol-wa'); const vis = e => !!e && !e.hidden && e.offsetParent !== null; return { go: vis(g), goText: g ? g.textContent.trim() : '', goH: g ? Math.round(g.getBoundingClientRect().height) : 0, wa: vis(w), waText: w ? w.textContent.trim() : '', waHref: w ? w.getAttribute('href') : '', n: document.querySelectorAll('#addon-alcohol .btn').length }; });
const totalOf = p => p.evaluate(() => { const v = document.querySelector('#pop-total .pt-v'); if (!v) return -1; const c = v.cloneNode(true); c.querySelectorAll('s').forEach(x => x.remove()); return Number(c.textContent.replace(/[^\d]/g, '')); });
const alc = p => p.evaluate(() => { const r = document.getElementById('f-alcohol-row'), vis = e => !!e && !e.hidden && e.offsetParent !== null; return { row: vis(r), yes: document.getElementById('f-alcohol-yes').getAttribute('aria-checked') === 'true', no: document.getElementById('f-alcohol-no').getAttribute('aria-checked') === 'true', info: vis(document.getElementById('f-alcohol-info')), title: r.querySelector('.addon-q-t').textContent.trim(), what: document.getElementById('f-alcohol-what').textContent.trim() }; });
/* steps 1 and 2 of the order, typed like a client: fake name and phone */
async function toStep3(p, guests) {
  await p.fill('#f-name', 'דנה בדיקה'); await p.fill('#f-phone', '0500000101'); await p.click('#pop-next');
  await p.waitForFunction(() => IshurPopup.state.step === 2);
  await p.evaluate(g => { const set = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); if (window.IshurSelect && el.dataset.enhanced) IshurSelect.refresh(el); };
    const oc = document.getElementById('f-occasion'); set('f-occasion', [...oc.options].map(o => o.value).filter(Boolean)[0]); if (document.getElementById('f-guests').value !== g) set('f-guests', g); }, guests);
  await p.waitForSelector('#f-plans [role="radio"]'); await p.locator('#f-plans [role="radio"]').last().click();
  await p.click('#pop-next2'); await p.waitForFunction(() => IshurPopup.state.step === 3); await p.waitForTimeout(350);
}
async function dateCity(p, city) {
  await p.evaluate(() => window.__setHDate('2027-03-01')); await p.fill('#f-hcity', city); await p.locator('#f-hcity').blur();
}
const linkReady = (p, want) => p.waitForFunction(w => { const s = IshurPopup.state; return !!s.hostessPay && !!s.alcohol === w && !s.hostessPending; }, want, { timeout: 10000 });

for (const [w, h, scheme] of [[390, 844, 'light'], [390, 844, 'dark'], [1440, 900, 'light'], [1440, 900, 'dark']]) {
  const tag = w + 'x' + h + '-' + scheme;
  console.log('\n' + tag + ' · switch on · the alcohol card');
  {
    const { p, ctx } = await open(w, h, scheme, 'on');
    const c = await card(p);
    ok(c.go && !c.wa && c.goText === 'הוסיפו דיילות וניהול אלכוהול', 'the card shows one button: "הוסיפו דיילות וניהול אלכוהול"', JSON.stringify(c));
    /* the site's look is not ours to change: the new button is the same .btn as its neighbour (37px on the live site today, under the 44px rule) */
    const hostH = await p.evaluate(() => Math.round(document.getElementById('addon-hostess-go').getBoundingClientRect().height));
    ok(c.goH === hostH, 'the button has the same height as the hostess card\'s button', c.goH + ' / ' + hostH);
    ok(p.seen.some(x => x.path === '/api/alcohol' && x.b.action === 'state' && !x.b.token), 'the page asked the Worker for the switch (no token, no personal data)');
    await p.locator('#addon-alcohol').scrollIntoViewIfNeeded(); await shot(p, 'site-card-on-' + tag);
    await p.evaluate(() => { const s = document.getElementById('pr-guests'); s.value = '100'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await p.click('#addon-alcohol-go');
    await p.waitForFunction(() => IshurPopup.state.step === 1 && IshurPopup.state.hostess === true);
    ok(await p.evaluate(() => IshurPopup.state.hostess === true && IshurPopup.state.alcohol === true), 'the button opens the order with hostesses = yes and alcohol = yes');
    await toStep3(p, '100');
    let a = await alc(p);
    ok(await p.evaluate(() => document.getElementById('f-hostess-yes').getAttribute('aria-checked') === 'true'), 'step 3: hostesses are chosen');
    ok(a.row && a.yes && !a.no, 'step 3: the alcohol question is shown and chosen', JSON.stringify(a));
    ok(a.title === 'להוסיף ניהול אלכוהול? · ₪590' && a.what === 'מה זה ניהול אלכוהול?' && !a.info, 'its words: "להוסיף ניהול אלכוהול? · ₪590", with "מה זה ניהול אלכוהול?" closed', a.title);
    ok(await p.evaluate(() => { const r = document.getElementById('f-alcohol-row'), av = document.getElementById('f-hostess-avail'), ex = document.getElementById('f-hostess-extra'); return ex.contains(r) && (av.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING) > 0 && r.getBoundingClientRect().top > document.getElementById('f-hcity').getBoundingClientRect().bottom; }), 'it sits under the hostess questions, after the availability line');
    await p.click('#f-alcohol-what');
    const info = await p.evaluate(() => { const i = document.getElementById('f-alcohol-info'); return { open: !i.hidden && i.offsetParent !== null, n: i.querySelectorAll('li').length, t: i.innerText, h: Math.round(document.getElementById('f-alcohol-what').getBoundingClientRect().height), hy: Math.round(document.getElementById('f-alcohol-yes').getBoundingClientRect().height) }; });
    ok(info.open && info.n === 4 && /סופרת/.test(info.t) && /בשלבים/.test(info.t) && /סגור/.test(info.t) && /סיכום/.test(info.t), 'the explanation opens in place: 4 short lines');
    ok(info.h >= 44 && info.hy >= 44, 'the question controls are 44px high or more', info.h + ' / ' + info.hy);
    await dateCity(p, 'תל אביב'); await linkReady(p, true);
    const sent = p.seen.filter(x => x.path === '/api/hostess-check').pop().b, hk = hooks[hooks.length - 1], tot = await totalOf(p);
    ok(sent.alcohol === true && sent.link === true, 'the request that mints the link carries alcohol: true', JSON.stringify(sent).slice(0, 200));
    const plain = await viaWorker(envOf('on'), '/api/hostess-check', { ...sent, alcohol: false, link: false });
    ok(tot === plain.total + 590 && tot === hk.sum, 'the total on screen = package + hostesses + 590 = the sum of the minted link', tot + ' = ' + plain.total + ' + 590 · link ' + hk.sum);
    ok(/;alc:1$/.test(hk.cField2) && /ניהול אלכוהול/.test(hk.description), 'the link carries the code alc:1', hk.cField2);
    ok(/ניהול אלכוהול/.test(await p.textContent('#pop-total')), 'the total line names the add-on');
    await p.locator('#f-alcohol-row').scrollIntoViewIfNeeded(); await shot(p, 'site-popup-both-' + tag);
    /* outside the centre: travel as today, the 590 still on top */
    await dateCity(p, 'קריית שמונה'); await p.waitForFunction(() => IshurPopup.state.hostessTravel > 0 && !!IshurPopup.state.hostessPay && !IshurPopup.state.hostessPending, null, { timeout: 10000 });
    const far = hooks[hooks.length - 1], totFar = await totalOf(p);
    ok(totFar === tot + await p.evaluate(() => IshurPopup.state.hostessTravel) && totFar === far.sum && /alc:1/.test(far.cField2), 'outside the centre: travel is added as today, 590 stays, link sum = screen', totFar + ' · link ' + far.sum);
    /* the client removes it */
    await dateCity(p, 'תל אביב'); await linkReady(p, true);
    await p.click('#f-alcohol-no'); await linkReady(p, false);
    const hk2 = hooks[hooks.length - 1], tot2 = await totalOf(p);
    ok(tot2 === tot - 590 && hk2.sum === tot2 && !/alc/.test(String(hk2.cField2)) && !/אלכוהול/.test(hk2.description), 'choosing "לא, בלי" takes exactly 590 off; the new link is the plain hostess order', tot2 + ' · link ' + hk2.sum);
    ok(!/אלכוהול/.test(await p.textContent('#pop-total')), 'the total line no longer names it');
    /* back to yes, then pay: the browser goes to the Worker-minted link for the sum on screen */
    await p.click('#f-alcohol-yes'); await linkReady(p, true);
    const hk3 = hooks[hooks.length - 1], tot3 = await totalOf(p), url3 = await p.evaluate(() => IshurPopup.state.hostessPay);
    ok(!ERR_WORDS.test(await p.evaluate(() => document.getElementById('f-hostess-row').innerText + document.getElementById('pop-total').innerText)), 'no error wording in the step');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
    ok(!p.errs.length, 'no page errors', p.errs.slice(0, 2).join(' | '));
    await p.evaluate(() => { const t = document.getElementById('f-terms'); if (t && !t.checked) t.click(); });
    await p.click('#pop-submit'); await p.waitForSelector('#paidpage', { timeout: 10000 }).catch(() => {});
    ok(p.paid === url3 && hk3.sum === tot3 && tot3 === tot && /alc:1/.test(hk3.cField2), 'pay goes to the Worker-minted link whose sum is the total shown (never a fixed page)', p.paid + ' · ' + hk3.sum);
    await ctx.close();
  }
  console.log(tag + ' · switch on · through the hostess card');
  {
    const { p, ctx } = await open(w, h, scheme, 'on');
    await p.evaluate(() => { const s = document.getElementById('pr-guests'); s.value = '300'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await p.click('#addon-hostess-go'); await p.waitForFunction(() => IshurPopup.state.step === 1);
    ok(await p.evaluate(() => IshurPopup.state.alcohol === false), 'the hostess card opens the order without alcohol');
    await toStep3(p, '300');
    let a = await alc(p); ok(a.row && !a.yes && a.no, 'hostesses = yes: the question is shown, not chosen', JSON.stringify(a));
    await p.click('#f-hostess-no'); a = await alc(p); ok(!a.row, 'hostesses = no: the question is gone');
    await p.click('#f-hostess-yes'); a = await alc(p); ok(a.row && !a.yes, 'hostesses = yes again: asked again, not chosen');
    await dateCity(p, 'תל אביב'); await linkReady(p, false);
    const t0 = await totalOf(p), h0 = hooks[hooks.length - 1];
    ok(h0.sum === t0 && !/alc/.test(String(h0.cField2)), 'without the add-on the link is today\'s hostess link', t0 + ' · ' + h0.sum);
    await p.click('#f-alcohol-yes'); await linkReady(p, true);
    const t1 = await totalOf(p), h1 = hooks[hooks.length - 1];
    ok(t1 === t0 + 590 && h1.sum === t1 && /;alc:1$/.test(h1.cField2) && h1.n === 2, 'adding it (2 hostesses): +590 on screen and in the link, code alc:1', t0 + ' → ' + t1 + ' · link ' + h1.sum + ' · n ' + h1.n);
    await p.locator('#f-alcohol-row').scrollIntoViewIfNeeded(); await shot(p, 'site-popup-hostess-card-' + tag);
    await p.click('#f-hostess-no'); await p.waitForTimeout(200);
    ok(await p.evaluate(() => IshurPopup.state.alcohol === false && IshurPopup.state.hostessPay === ''), 'hostesses = no drops the add-on and its link');
    ok(!/אלכוהול/.test(await p.textContent('#pop-total')), 'and the total does not carry it');
    ok(!p.errs.length, 'no page errors', p.errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
  console.log(tag + ' · switch off');
  {
    const { p, ctx } = await open(w, h, scheme, 'off');
    const c = await card(p);
    ok(!c.go && c.wa && c.waText === 'לפרטים בוואטסאפ' && /wa\.me|whatsapp/.test(c.waHref), 'the card keeps today\'s WhatsApp link, no order button', JSON.stringify(c));
    await p.locator('#addon-alcohol').scrollIntoViewIfNeeded(); await shot(p, 'site-card-off-' + tag);
    await p.evaluate(() => { const s = document.getElementById('pr-guests'); s.value = '100'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await p.click('#addon-hostess-go'); await p.waitForFunction(() => IshurPopup.state.step === 1); await toStep3(p, '100');
    ok(!(await alc(p)).row, 'the order popup does not ask about alcohol, with hostesses chosen');
    await dateCity(p, 'תל אביב'); await linkReady(p, false);
    const sent = p.seen.filter(x => x.path === '/api/hostess-check').pop().b, hk = hooks[hooks.length - 1];
    ok(sent.alcohol === false && hk.sum === await totalOf(p) && !/alc/.test(String(hk.cField2)), 'the hostess order is exactly today\'s order');
    /* even a forced yes in the page is not priced: the Worker drops it and the screen follows */
    await p.evaluate(() => { IshurPopup.state.alcohol = true; window.__hostessCheck(); }); await linkReady(p, false);
    const hk2 = hooks[hooks.length - 1]; ok(hk2.sum === hk.sum && !/alc/.test(String(hk2.cField2)) && !/אלכוהול/.test(await p.textContent('#pop-total')), 'a forced yes is dropped by the Worker; the sum stays');
    ok(!p.errs.length, 'no page errors', p.errs.slice(0, 2).join(' | '));
    await ctx.close();
  }
}
console.log('\nlist prices (clock pinned to 10/02/2027, after both bundles end)');
{
  PIN = Date.parse('2027-02-10T10:00:00+02:00');
  const { p, ctx } = await open(390, 844, 'light', 'on');
  await p.evaluate(() => { const s = document.getElementById('pr-guests'); s.value = '100'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.click('#addon-alcohol-go'); await p.waitForFunction(() => IshurPopup.state.step === 1); await toStep3(p, '100');
  await dateCity(p, 'תל אביב'); await linkReady(p, true);
  const sent = p.seen.filter(x => x.path === '/api/hostess-check').pop().b, hk = hooks[hooks.length - 1], tot = await totalOf(p);
  const plain = await viaWorker(envOf('on'), '/api/hostess-check', { ...sent, alcohol: false, link: false });
  ok(!plain.bundle, 'on that date the Worker prices by the list, no bundle', JSON.stringify(plain.bundle || null));
  ok(tot === plain.total + 590 && hk.sum === tot && /;alc:1$/.test(hk.cField2), 'list price: the total on screen = package + hostesses + 590 = the minted link', tot + ' = ' + plain.total + ' + 590 · link ' + hk.sum);
  await p.locator('#f-alcohol-row').scrollIntoViewIfNeeded(); await shot(p, 'site-popup-list-price-390x844-light');
  await p.click('#f-alcohol-no'); await linkReady(p, false);
  ok(await totalOf(p) === plain.total && hooks[hooks.length - 1].sum === plain.total, 'and without it: exactly the list total', String(await totalOf(p)));
  ok(!p.errs.length, 'no page errors', p.errs.slice(0, 2).join(' | '));
  await ctx.close(); PIN = 0;
}
console.log('\nthe Worker cannot mint a link');
{
  const { p, ctx } = await open(390, 844, 'light', 'on');
  let wa = ''; await p.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, r => { wa = decodeURIComponent(r.request().url()); return r.fulfill({ contentType: 'text/html', body: '<p id="wapage">TEST</p>' }); });
  await p.unroute(/\/api\//);
  await p.route(/\/api\//, async route => { const u = new URL(route.request().url()); let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch {}
    if (u.pathname === '/api/hostess-check') { const e = envOf('on'); delete e.GROW_LINK_HOOK; return route.fulfill({ json: await viaWorker(e, u.pathname, body) }); }
    if (u.pathname === '/api/alcohol') return route.fulfill({ json: { ok: true, on: true, price: 590 } });
    return route.fulfill({ json: { ok: true } }); });
  await p.evaluate(() => { const s = document.getElementById('pr-guests'); s.value = '100'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.click('#addon-alcohol-go'); await p.waitForFunction(() => IshurPopup.state.step === 1); await toStep3(p, '100');
  await dateCity(p, 'תל אביב');
  await p.waitForFunction(() => IshurPopup.state.hostessWa === true, null, { timeout: 30000 });
  ok(await p.evaluate(() => IshurPopup.state.hostessPay === '' && IshurPopup.state.alcohol === true), 'no link was minted: the page holds no payment address');
  await p.evaluate(() => { const t = document.getElementById('f-terms'); if (t && !t.checked) t.click(); });
  await p.click('#pop-submit'); await p.waitForSelector('#wapage', { timeout: 10000 }).catch(() => {});
  ok(/wa\.me|whatsapp/.test(wa) && /ניהול אלכוהול/.test(wa) && !p.paid, 'pay hands off to WhatsApp with the alcohol words, never to a payment page', wa.slice(0, 200));
  await ctx.close();
}
console.log('\nthe Worker does not answer');
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' }); const p = await ctx.newPage();
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort()); await p.route(/\/api\//, r => r.abort());
  await p.goto(base + '/index.html', { waitUntil: 'load' }); await p.waitForFunction(() => window.IshurPopup); await p.waitForTimeout(800);
  const c = await card(p); ok(!c.go && c.wa, 'no answer about the switch = the WhatsApp link, as today', JSON.stringify(c));
  await ctx.close();
}
await b.close(); server.close();
console.log('\n' + (n - fail) + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
