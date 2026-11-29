#!/usr/bin/env node
/* 28/11 the inbox composer (next/inbox.html): a message the server did not accept must never look sent.
   Serves a checkout on 127.0.0.1, stubs every /api/* call in the browser (nothing leaves the machine, no real message),
   and walks the send paths at 1440x900 and 390x844, light and dark:
     normal send · quiet-hours confirm → sent · quiet-hours cancel → nothing sent and the thread says so (+ retry) ·
     server refusal / broken answer / no network → "לא נשלח" with the reason · the confirm sits above the admin bars.
   Run:  PLAYWRIGHT_PATH=…/playwright/index.mjs node scripts/inbox-send-check.mjs <shots-dir> [checkout-root]
   Exit code 1 when any line says FAIL. */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
const OUT = process.argv[2] || '.'; const ROOT = path.resolve(process.argv[3] || process.cwd());
fs.mkdirSync(OUT, { recursive: true });
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || process.env.PW_PATH || 'playwright');
/* 29/11 design language: the template list is our dropdown (assets/menu.js; the native <select> stays, hidden, with its value).
   Open the trigger, choose the fixture template the way a user does, and see the trigger show it. */
const pickTpl = async (p) => { const txt = await p.$eval('#tmplSel', (s) => [...s.options].find((o) => o.value === 'fixture_tpl').textContent.trim());
  await p.click('#tmplSelBtn'); await p.waitForSelector('.im-pop .im-o');
  await p.evaluate((t) => [...document.querySelectorAll('.im-pop .im-o')].find((o) => o.textContent.trim() === t).click(), txt);
  const st = await p.evaluate(() => ({ v: document.getElementById('tmplSel').value, l: document.querySelector('#tmplSelBtn .im-l').textContent, hid: getComputedStyle(document.getElementById('tmplSel')).display === 'none' }));
  ok('template dropdown: the trigger shows the chosen template and the hidden select holds it', st.v === 'fixture_tpl' && st.l === txt && st.hid, JSON.stringify(st)); };
let b; try { b = await chromium.launch(); } catch (e) { b = await chromium.launch({ channel: 'chrome' }); }
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };

const PHONE = '972500000001';   /* a fixture number; no request leaves the browser */
const QUIET = { quiet: true, rule: 'guests', until: '09:00' };
const NOT_SENT = 'לא נשלח';

/* mode: what the stubbed server does with /api/inbox/send
   ok · quiet (needs-confirm, then ok with confirm_quiet) · refuse (200 {ok:false}) · broken (500, not JSON) · offline (connection dropped) */
async function open(w, h, scheme, mode, o = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 769, isMobile: w < 769, deviceScaleFactor: 1, locale: 'he-IL' });
  await ctx.addInitScript((sc) => { try { if (!sessionStorage.getItem('__init')) { sessionStorage.setItem('__init', '1'); localStorage.setItem('ishur_calls_key', 'fixture-key'); localStorage.setItem('ishur_theme', sc); } } catch (e) {} }, scheme);
  const p = await ctx.newPage(); const sends = []; const errs = []; const st = { mode, stateFails: !!o.stateFails, upload: o.upload || 'ok', extra: [], uploads: 0, winClosed: !!o.winClosed, states: 0 };
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('**/*', async (route) => { const u = new URL(route.request().url());
    if (u.origin === BASE) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
    if (u.pathname === '/api/inbox/state') { st.states++; if (st.stateFails) return route.fulfill({ status: 500, body: 'error' });
      if (st.winClosed) return route.fulfill({ json: { ok: true, phone: PHONE, line: { channel: 'guests', kind: 'guests', label: 'מספר האורחים (שיר)' }, window: { open: false, last_in_ts: Date.now() - 30 * 3600e3, closes_at: Date.now() - 6 * 3600e3 }, quiet: { quiet: false, rule: 'guests', until: '09:00' }, who: { name: 'בדיקה' }, limits: { text: 4096, caption: 1024, media: {} } } });
      return route.fulfill({ json: { ok: true, phone: PHONE, line: { channel: 'guests', kind: 'guests', label: 'מספר האורחים (שיר)' }, window: { open: true, last_in_ts: Date.now() - 600e3, closes_at: Date.now() + 20 * 3600e3 }, quiet: st.mode === 'quiet' ? QUIET : { quiet: false, rule: 'guests', until: '09:00' }, who: { name: 'בדיקה' }, limits: { text: 4096, caption: 1024, media: { image: { max: 5242880, mimes: ['image/png', 'image/jpeg'] } } } } }); }
    if (u.pathname === '/api/inbox/media') { st.uploads++; return route.fulfill({ json: st.upload === 'ok' ? { ok: true, media: { id: '1234567890', kind: 'image', mime: 'image/png', name: 'pic.png', phone_id: '1' } } : { ok: false, error: 'upload-failed' } }); }
    if (u.pathname === '/api/inbox/templates') return route.fulfill({ json: { ok: true, channel: 'guests', templates: [{ name: 'fixture_tpl', lang: 'he', category: 'UTILITY', body: 'שלום, זו תבנית בדיקה', params: 0, header: null, buttons: [], button_param: null, supported: true }] } });
    if (u.pathname === '/api/inbox/send') { sends.push(body);
      if (st.mode === 'offline') return route.abort('connectionrefused');
      if (st.mode === 'broken') return route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>error</h1>' });
      if (st.mode === 'refuse') return route.fulfill({ json: { ok: false, error: '131026: Message undeliverable' } });
      if (st.mode === 'quiet' && body.confirm_quiet !== true) return route.fulfill({ json: { ok: false, error: 'needs-confirm', quiet: QUIET } });
      /* like the real server: an accepted message is in the thread from then on */
      if (body.kind === 'text') st.extra.push({ dir: 'out', type: 'text', text: body.text, ts: Date.now(), id: 'wamid.' + sends.length, ok: true, status: 'sent', ch: 'guests', who: 'בדיקה' });
      return route.fulfill({ json: { ok: true, id: 'wamid.' + sends.length, status: 'sent', who: 'בדיקה', channel: 'guests' } }); }
    if (u.pathname === '/api/inbox') { if (body.phone) return route.fulfill({ json: { ok: true, messages: [{ dir: 'in', type: 'text', text: 'שלום, אפשר לשאול משהו?', ts: Date.now() - 600e3, id: 'in1', ch: 'guests' }].concat(st.extra) } });
      return route.fulfill({ json: { ok: true, conversations: [{ phone: PHONE, name: 'אורח בדיקה', last_ts: Date.now() - 600e3, last_text: 'שלום', last_dir: 'in', channel: 'guests', kind: 'guest' }], counts: {} } }); }
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true } }); });
  /* half the runs arrive by the #p= deep link (the chat bubble on a row), half by clicking the conversation */
  await p.goto(BASE + '/next/inbox.html' + (o.deep ? '#p=' + PHONE : '')); await p.waitForTimeout(1300);
  if (!o.deep) { await p.click('#convList button, #convList [role=button], #convList > *'); await p.waitForTimeout(700); }
  return { ctx, p, sends, errs, st };
}
/* what the person sees for the message with this text */
const look = (p, text) => p.evaluate(([text, NOT_SENT]) => {
  const all = [...document.querySelectorAll('#thread .msg.out')].filter((e) => e.textContent.includes(text));
  const el = all[all.length - 1];
  const toast = [...document.querySelectorAll('.ux-toast.on')].map((e) => e.textContent).join(' ');
  if (!el) return { bubbles: 0, toast, box: document.getElementById('txt').value, saysNotSent: false, looksSent: false, text: '' };
  const tick = el.querySelector('.tick');
  return { bubbles: all.length, text: el.innerText, saysNotSent: el.innerText.includes(NOT_SENT), looksSent: !!tick && !tick.classList.contains('failed') && !el.innerText.includes(NOT_SENT) && !el.innerText.includes('עוד לא נשלח'),
    retry: !!el.querySelector('button.retry, button.resend'), toast, box: document.getElementById('txt').value, bottom: el.getBoundingClientRect().bottom <= document.getElementById('thread').getBoundingClientRect().bottom + 1 };
}, [text, NOT_SENT]);
/* the quiet-hours confirm: shown, on top of everything, inside the screen */
const confirmBox = (p) => p.evaluate(() => {
  const q = document.getElementById('qpop'), y = document.getElementById('qYes'), n = document.getElementById('qNo'), bg = document.getElementById('popBg');
  const r = (e) => { const x = e.getBoundingClientRect(); return { x: x.x, y: x.y, w: x.width, h: x.height, r: x.right, b: x.bottom }; };
  const at = (e) => { const x = e.getBoundingClientRect(); const t = document.elementFromPoint(x.x + x.width / 2, x.y + x.height / 2); return t ? (t.id || t.className || t.tagName) : ''; };
  const z = (e) => Number(getComputedStyle(e).zIndex) || 0;
  const bars = [...document.querySelectorAll('nav.ibar, .ibar-top, .ibar-menu, .ibar-tmenu')];
  /* what a tap in the middle of each admin bar would hit while the confirm is up */
  const under = bars.filter((e) => e.getBoundingClientRect().width > 0).map((e) => (e.className || e.tagName) + '→' + at(e));
  return { on: q.classList.contains('on') && getComputedStyle(q).display !== 'none', q: r(q), yes: r(y), no: r(n), yesTop: at(y), noTop: at(n), zPop: z(q), zBg: z(bg), zBars: Math.max(0, ...bars.map(z)), bars: bars.length, under, vw: innerWidth, vh: innerHeight, txt: q.innerText };
});
const pressSend = async (p, text, how) => { await p.fill('#txt', text); if (how === 'enter') await p.press('#txt', 'Enter'); else await p.click('#send'); await p.waitForTimeout(600); };

const SIZES = [[1440, 900], [390, 844]];
let n = 0;
for (const [w, h] of SIZES) for (const scheme of ['light', 'dark']) {
  const L = `${w}x${h} ${scheme}`; const phone = w < 769; const deep = scheme === 'dark'; const how = scheme === 'dark' ? 'enter' : 'click';
  const shot = (p, name) => p.screenshot({ path: path.join(OUT, `send-${w}-${scheme}-${name}.png`) });

  /* 1 · normal send */
  { const { ctx, p, sends, errs } = await open(w, h, scheme, 'ok', { deep }); const t = 'בדיקה רגילה ' + (++n);
    ok(`${L}: page runs in ${scheme}`, (await p.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark')) === (scheme === 'dark'));
    /* the composer is on screen and nothing sits on it (on a phone the admin tab bar is hidden while a thread is open) */
    const comp = await p.evaluate(() => { const out = {}; for (const id of ['txt', 'send', 'tmplBtn', 'attBtn']) { const e = document.getElementById(id), r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2), hit2 = document.elementFromPoint(r.x + r.width / 2, r.bottom - 3);
      out[id] = { in: r.width > 0 && r.x >= 0 && r.y >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5, free: (hit === e || e.contains(hit)) && (hit2 === e || e.contains(hit2)), y: Math.round(r.y), b: Math.round(r.bottom) }; }
      const nav = document.querySelector('nav.ibar'), nr = nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect() : null;
      return { out, fs: getComputedStyle(document.getElementById('txt')).fontSize, nav: nr ? { y: Math.round(nr.y), x: Math.round(nr.x), w: Math.round(nr.width) } : null, composerBottom: Math.round(document.getElementById('composer').getBoundingClientRect().bottom), vh: innerHeight, sw: document.documentElement.scrollWidth, vw: innerWidth }; });
    ok(`${L} composer: text box, send, template and attach are on screen and not covered`, Object.values(comp.out).every((x) => x.in && x.free), JSON.stringify(comp.out));
    if (phone) { ok(`${L} composer: clear of the phone tab bar (bar hidden while a thread is open, or the composer ends above it)`, !comp.nav || comp.composerBottom <= comp.nav.y + 1, JSON.stringify(comp.nav) + ' composer bottom ' + comp.composerBottom);
      ok(`${L} composer: text box is 16px on a phone (no iOS zoom)`, comp.fs === '16px', comp.fs); }
    else ok(`${L} composer: the sidebar is still there on desktop and the composer is left of it`, !!comp.nav && comp.nav.w >= 60 && comp.out.txt.in, JSON.stringify(comp.nav));
    ok(`${L} composer: no sideways scroll`, comp.sw <= comp.vw, comp.sw + '/' + comp.vw);
    await pressSend(p, t, how); const v = await look(p, t);
    ok(`${L} normal: one POST to /api/inbox/send, for this phone, with the text`, sends.length === 1 && sends[0].phone === PHONE && sends[0].text === t && sends[0].kind === 'text', JSON.stringify(sends.map((s) => [s.phone, s.kind, s.confirm_quiet])));
    ok(`${L} normal: one bubble, marked sent, no "${NOT_SENT}"`, v.bubbles === 1 && v.looksSent && !v.saysNotSent, JSON.stringify(v.text));
    ok(`${L} normal: the box is empty after the send`, v.box === '');
    ok(`${L} normal: no script errors`, errs.length === 0, errs.join(' | ').slice(0, 200));
    await shot(p, 'normal'); await ctx.close(); }

  /* 2 · quiet hours → confirm → sent */
  { const { ctx, p, sends } = await open(w, h, scheme, 'quiet', { deep }); const t = 'תשובה בשעות שקט ' + (++n);
    await pressSend(p, t, how); const c = await confirmBox(p); const v0 = await look(p, t);
    ok(`${L} quiet: first POST has no confirm_quiet`, sends.length === 1 && sends[0].confirm_quiet !== true, String(sends.length));
    ok(`${L} quiet: the confirm is shown`, c.on, c.txt.slice(0, 60));
    ok(`${L} quiet: "שלח בכל זאת" and "ביטול" are what a tap hits`, c.yesTop === 'qYes' && c.noTop === 'qNo', c.yesTop + ' / ' + c.noTop);
    ok(`${L} quiet: confirm and its backdrop are stacked above the admin sidebar / top strip / tab bar`, c.bars >= 2 && c.zPop > c.zBars && c.zBg > c.zBars && c.zPop > c.zBg, `pop ${c.zPop} · backdrop ${c.zBg} · bars ${c.zBars}`);
    ok(`${L} quiet: a tap on any admin bar lands on the backdrop, not the bar`, c.under.length >= (phone ? 1 : 2) /* on a phone the tab bar is hidden while a thread is open: the top strip is the one bar left */ && c.under.every((x) => /→(popBg|qpop|qYes|qNo)/.test(x)), c.under.join(' , '));
    ok(`${L} quiet: confirm fully inside the screen`, c.q.x >= 0 && c.q.y >= 0 && c.q.r <= c.vw && c.q.b <= c.vh, JSON.stringify(c.q));
    if (phone) ok(`${L} quiet: both buttons at least 44px high on a phone`, c.yes.h >= 44 && c.no.h >= 44, c.yes.h + ' / ' + c.no.h);
    ok(`${L} quiet: while the confirm waits the message does not look sent`, !v0.looksSent, JSON.stringify(v0.text));
    await shot(p, 'quiet-confirm');
    await p.click('#qYes'); await p.waitForTimeout(600); const v = await look(p, t);
    ok(`${L} quiet: "שלח בכל זאת" sends again with confirm_quiet:true`, sends.length === 2 && sends[1].confirm_quiet === true && sends[1].text === t, JSON.stringify(sends.map((s) => s.confirm_quiet)));
    ok(`${L} quiet: after the confirm one bubble, marked sent`, v.bubbles === 1 && v.looksSent && !v.saysNotSent, JSON.stringify(v.text));
    await shot(p, 'quiet-sent'); await ctx.close(); }

  /* 3 · quiet hours → cancel: nothing sent, the thread says so, and it can be sent from there */
  { const { ctx, p, sends } = await open(w, h, scheme, 'quiet', { deep }); const t = 'תשובה שבוטלה ' + (++n);
    const sb = await p.$eval('#send', (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await pressSend(p, t, how);
    /* a second tap where "שליחה" is (now under the backdrop) must not end the question without a word */
    await p.mouse.click(sb[0], sb[1]); await p.waitForTimeout(300);
    const stray = await confirmBox(p), vs = await look(p, t);
    ok(`${L} cancel: a stray tap beside the confirm does not drop the message silently`, stray.on || vs.saysNotSent, 'confirm open=' + stray.on + ' · ' + JSON.stringify(vs.text));
    if (stray.on) await p.click('#qNo', { timeout: 3000 }).catch(() => ok(`${L} cancel: "ביטול" can be pressed`, false)); await p.waitForTimeout(500);
    const v = await look(p, t);
    ok(`${L} cancel: no confirmed POST went out`, sends.every((s) => s.confirm_quiet !== true) && sends.length === 1, JSON.stringify(sends.map((s) => s.confirm_quiet)));
    ok(`${L} cancel: the thread shows the message as "${NOT_SENT}" with the reason (שעות שקט)`, v.bubbles === 1 && v.saysNotSent && /שעות שקט/.test(v.text), JSON.stringify(v.text || v.toast));
    ok(`${L} cancel: it does not look sent`, !v.looksSent);
    ok(`${L} cancel: the text is not lost (in the bubble or still in the box)`, v.bubbles === 1 || v.box === t, 'box=' + JSON.stringify(v.box));
    ok(`${L} cancel: a retry button on the message`, !!v.retry);
    await shot(p, 'quiet-cancelled');
    if (v.retry) { await p.click('#thread .msg.out button.retry'); await p.waitForTimeout(500); const c2 = await confirmBox(p);
      ok(`${L} cancel → retry: the server is asked again and the confirm returns`, sends.length === 2 && sends[1].confirm_quiet !== true && c2.on, String(sends.length));
      if (c2.on) await p.click('#qYes'); await p.waitForTimeout(600); const v2 = await look(p, t);
      ok(`${L} cancel → retry → confirm: sent, and still one bubble`, sends.length === 3 && sends[2].confirm_quiet === true && v2.bubbles === 1 && v2.looksSent && !v2.saysNotSent, sends.length + ' · ' + JSON.stringify(v2.text)); }
    else { ok(`${L} cancel → retry: the server is asked again and the confirm returns`, false, 'no retry button'); ok(`${L} cancel → retry → confirm: sent, and still one bubble`, false, 'no retry button'); }
    await ctx.close(); }

  /* 3b · quiet hours → Escape */
  if (!phone) { const { ctx, p, sends } = await open(w, h, scheme, 'quiet', { deep }); const t = 'תשובה עם אסקייפ ' + (++n);
    await pressSend(p, t, how); await p.keyboard.press('Escape'); await p.waitForTimeout(500); const v = await look(p, t);
    ok(`${L} escape: nothing confirmed, and the thread says "${NOT_SENT}"`, sends.length === 1 && v.saysNotSent && !v.looksSent, JSON.stringify(v.text || v.toast));
    await ctx.close(); }

  /* 4 · the server refuses / answers garbage / is unreachable */
  for (const mode of ['refuse', 'broken', 'offline']) { const { ctx, p, sends, st } = await open(w, h, scheme, mode, { deep }); const t = `הודעה שנכשלת ${mode} ` + (++n);
    await pressSend(p, t, how); const v = await look(p, t);
    ok(`${L} ${mode}: the POST was attempted`, sends.length === 1);
    ok(`${L} ${mode}: shown as "${NOT_SENT}" in the thread, with a reason`, v.bubbles === 1 && v.saysNotSent && v.text.split(NOT_SENT)[1].trim().length > 4, JSON.stringify(v.text || v.toast));
    ok(`${L} ${mode}: it does not look sent`, !v.looksSent);
    ok(`${L} ${mode}: a retry button on the message`, !!v.retry);
    if (mode === 'refuse') await shot(p, 'refused');
    /* still there after the next refresh of the thread */
    await p.evaluate(() => document.getElementById('refresh').click()); await p.waitForTimeout(500);   /* the page's own refresh (the button sits in the header the admin bar replaces) */ const v1 = await look(p, t);
    ok(`${L} ${mode}: still "${NOT_SENT}" after the thread refreshes`, v1.bubbles === 1 && v1.saysNotSent && !v1.looksSent, JSON.stringify(v1.text));
    if (v1.retry) { st.mode = 'ok'; await p.click('#thread .msg.out button.retry'); await p.waitForTimeout(600); const v2 = await look(p, t);
      ok(`${L} ${mode} → retry once the server is back: sent, one bubble`, sends.length === 2 && v2.bubbles === 1 && v2.looksSent && !v2.saysNotSent, sends.length + ' · ' + JSON.stringify(v2.text)); }
    else ok(`${L} ${mode} → retry once the server is back: sent, one bubble`, false, 'no retry button');
    await ctx.close(); }

  /* 4b · the answer was lost (no network) but the message did go out: when the server's list shows it, the "לא נשלח" copy goes — no second send */
  { const { ctx, p, sends, st } = await open(w, h, scheme, 'offline', { deep }); const t = 'הודעה שיצאה בכל זאת ' + (++n);
    await pressSend(p, t, how); const v = await look(p, t);
    st.extra = [{ dir: 'out', type: 'text', text: t, ts: Date.now(), id: 'wamid.late', ok: true, status: 'sent', ch: 'guests', who: 'בדיקה' }];
    /* the page re-reads the thread every 10 s (and ux.js answers the first re-read from its copy), so this settles within two reads */
    await p.waitForFunction(() => !document.querySelector('#thread .msg.notsent'), null, { timeout: 25000 }).catch(() => {}); const v1 = await look(p, t);
    ok(`${L} lost answer: first "${NOT_SENT}", then one bubble marked sent once the server lists it, no retry left`, v.saysNotSent && v1.bubbles === 1 && v1.looksSent && !v1.saysNotSent && !(await p.$('#thread button.retry')) && sends.length === 1, JSON.stringify(v1.text));
    await ctx.close(); }

  /* 4b2 · the same words sent before do NOT count as proof: "X" sent, then "X" again with no network stays "לא נשלח" through two re-reads */
  { const { ctx, p, sends, st } = await open(w, h, scheme, 'ok', { deep }); const t = 'אותה הודעה פעמיים ' + (++n);
    await pressSend(p, t, how); st.mode = 'offline'; await pressSend(p, t, how);
    await p.evaluate(() => document.getElementById('refresh').click()); await p.waitForTimeout(21500);
    const two = await p.evaluate((t) => { const all = [...document.querySelectorAll('#thread .msg.out')].filter((e) => e.textContent.includes(t)); return { n: all.length, notSent: all.filter((e) => e.innerText.includes('לא נשלח')).length, sent: all.filter((e) => e.querySelector('.tick') && !e.innerText.includes('לא נשלח')).length }; }, t);
    ok(`${L} same text twice: the first stays sent, the second stays "${NOT_SENT}" (an older identical message is not taken as proof)`, sends.length === 2 && two.n === 2 && two.sent === 1 && two.notSent === 1, JSON.stringify(two));
    await ctx.close(); }

  /* 4b3 · the conversation state is read live each time it is opened (window closed → opens again after they write) */
  { const { ctx, p, st } = await open(w, h, scheme, 'ok', { deep, winClosed: true });
    const closed = await p.$eval('#txt', (e) => e.disabled);
    if (phone) { await p.click('#backBtn'); await p.waitForTimeout(300); }
    st.winClosed = false; const before = st.states;
    await p.click('#convList button, #convList [role=button], #convList > *'); await p.waitForTimeout(900);
    ok(`${L} state: closed window blocks typing; reopening the conversation asks the server again and unblocks it`, closed && st.states > before && !(await p.$eval('#txt', (e) => e.disabled)) && !(await p.$eval('#send', (e) => e.disabled)), 'closed=' + closed + ' reads ' + before + '→' + st.states);
    await ctx.close(); }

  /* 4c · a file: uploaded then sent · upload refused → "לא נשלח", nothing sent, the file stays attached */
  for (const up of ['ok', 'refused']) { const { ctx, p, sends, st } = await open(w, h, scheme, 'ok', { deep, upload: up }); const t = `כיתוב לקובץ ${up} ` + (++n);
    await p.setInputFiles('#attIn', { name: 'pic.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
    await p.waitForTimeout(300); await pressSend(p, t, how); await p.waitForTimeout(300); const v = await look(p, up === 'ok' ? t : 'pic.png');
    if (up === 'ok') ok(`${L} file: uploaded once, sent once as media with the caption, bubble marked sent, attachment cleared`, st.uploads === 1 && sends.length === 1 && sends[0].kind === 'media' && sends[0].media.id === '1234567890' && sends[0].caption === t && v.bubbles === 1 && v.looksSent && !v.saysNotSent && await p.$eval('#att', (e) => e.hidden), sends.length + ' · ' + JSON.stringify(v.text));
    else ok(`${L} file refused at upload: nothing sent, "${NOT_SENT}" with a reason, the file stays attached`, st.uploads === 1 && sends.length === 0 && v.bubbles === 1 && v.saysNotSent && !v.looksSent && !(await p.$eval('#att', (e) => e.hidden)), JSON.stringify(v.text || v.toast));
    await ctx.close(); }

  /* 4d · a template in quiet hours, cancelled at the confirm: nothing confirmed, and the template window says it was not sent */
  { const { ctx, p, sends } = await open(w, h, scheme, 'quiet', { deep });
    await p.click('#tmplBtn'); await p.waitForTimeout(500); await pickTpl(p); await p.click('#popSend'); await p.waitForTimeout(500);
    const c = await confirmBox(p);
    ok(`${L} template: the quiet-hours confirm is on top of the template window`, c.on && c.yesTop === 'qYes' && c.noTop === 'qNo', c.yesTop + ' / ' + c.noTop);
    await p.click('#qNo', { timeout: 3000 }).catch(() => {}); await p.waitForTimeout(400);
    const msg = await p.evaluate(() => ({ open: document.getElementById('pop').classList.contains('on'), bg: document.getElementById('popBg').classList.contains('on'), msg: document.getElementById('tmplMsg').textContent, bubbles: document.querySelectorAll('#thread .msg.out').length }));
    ok(`${L} template cancelled: no confirmed POST, the window stays open and says "${NOT_SENT}", no bubble`, sends.length === 1 && sends[0].kind === 'template' && sends.every((s) => s.confirm_quiet !== true) && msg.open && msg.bg && msg.msg.includes(NOT_SENT) && msg.bubbles === 0, JSON.stringify(msg));
    await p.click('#popSend'); await p.waitForTimeout(500); await p.click('#qYes', { timeout: 3000 }).catch(() => {}); await p.waitForTimeout(600);
    const done = await p.evaluate(() => ({ open: document.getElementById('pop').classList.contains('on'), sent: [...document.querySelectorAll('#thread .msg.out')].filter((e) => e.querySelector('.tick') && !e.innerText.includes('לא נשלח')).length }));
    ok(`${L} template confirmed: sent with confirm_quiet:true, window closed, one bubble marked sent`, sends.length === 3 && sends[2].confirm_quiet === true && !done.open && done.sent === 1, sends.length + ' ' + JSON.stringify(done));
    await ctx.close(); }

  /* 5 · Enter while the conversation state never loaded (the button is off): nothing may be sent, and the page says so */
  { const { ctx, p, sends } = await open(w, h, scheme, 'ok', { deep, stateFails: true }); const t = 'הודעה בלי מצב ' + (++n);
    await p.fill('#txt', t); await p.press('#txt', 'Enter'); await p.waitForTimeout(500); const v = await look(p, t);
    ok(`${L} state not loaded: Enter sends nothing`, sends.length === 0);
    ok(`${L} state not loaded: the page says the message was not sent`, /לא נשלח/.test(v.toast + ' ' + v.text), JSON.stringify(v.toast));
    ok(`${L} state not loaded: the text stays in the box`, v.box === t);
    await ctx.close(); }
}
await b.close(); server.close();
const bad = res.filter((x) => !x).length;
console.log(`\n${res.length - bad}/${res.length} passed` + (bad ? ` · ${bad} FAILED` : ''));
process.exit(bad ? 1 : 0);
