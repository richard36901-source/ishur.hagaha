// PW_PATH=…/playwright/index.mjs node <repo>/scripts/board-guide-check.mjs [shots-dir] [--quick]
// The client board's first-run video + guided tour (assets/board-guide.js) in a real browser.
//   A  the sample board (?demo=1&sample=1) at 390x844 and 1440x900, light and dark, Hebrew and English (+ Arabic, Portuguese):
//      first visit → video modal (nothing of the video fetched yet) → skip → the tour starts; on every step
//        · the cut-out = the step's element + 6px (clipped to the screen), within 2px
//        · the card is fully inside the screen and does not cover the cut-out
//        · the page scrolled only if the element (with room for the card) was not already on screen
//        · window.scrollY does not move for 300ms after the step is ready, and the page's height never changes
//        · English: no Hebrew letter left in the card
//      back works, the arrow keys work, Tab stays inside the card, Esc closes and focus returns
//      second visit → nothing opens; the "?" button replays the tour and the video
//   B  a full board (token + stubbed worker, invented event): every step has an element; folded sections are
//      opened for their step and folded back; a hidden element is skipped; a redraw and a late card are followed
//   C  never by itself: the team, the site's preview embed, inside the app, a device that saw the old tour
//   D  the video: file missing → straight to the tour; plays (duration 45–75s, has a picture), paused on close
// Exit 0 only when every check passed.
import fs from 'node:fs';
import path from 'node:path';
import { serve, route, URLS, PW, ROOT } from './board-guide-fixture.mjs';
const args = process.argv.slice(2), quick = args.includes('--quick');
const shots = args.find(a => !a.startsWith('--')) || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = await import(PW);
const { server, base } = await serve();
const browser = await chromium.launch({ channel: 'chrome' });
let fail = 0, n = 0; const failed = [];
const ok = (c, name, extra = '') => { n++; if (!c) { fail++; failed.push(name + (extra ? ' [' + extra + ']' : '')); } if (!c || !quick) console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); return c; };
const VP = { phone: { width: 390, height: 844 }, desk: { width: 1440, height: 900 } };
const HEB = /[֐-׿]/;

async function open(url, o = {}) {
  const vp = VP[o.vp || 'phone'];
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: o.vp !== 'desk', colorScheme: o.theme || 'light', reducedMotion: o.reduced ? 'reduce' : 'no-preference', serviceWorkers: o.sw ? 'allow' : 'block' });   /* the board's service worker would answer requests past the stubs below; D lets it run */
  await ctx.addInitScript(([l, th, ls]) => { try { if (!sessionStorage.getItem('__g')) { sessionStorage.setItem('__g', '1'); if (l) localStorage.setItem('ishur_lang', l); if (th) localStorage.setItem('ishur_theme', th); localStorage.setItem('ishur_cookie', 'ok'); for (const k in ls) localStorage.setItem(k, ls[k]); } } catch (e) {} }, [o.lang || 'he', o.theme || 'light', o.ls || {}]);
  if (o.consentHold) await ctx.addInitScript(() => { window.IshurConsent = { state: 'asking', ready: new Promise(r => { window.__consentOk = r; }) }; });
  /* 29/11: the intro video is off in production until the owner approves it; this check exercises the flow with it ON (o.videoOff runs the default) */
  if (!o.videoOff) await ctx.addInitScript(() => { window.__ishurIntroVideo = true; });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await route(p, base, o);
  await p.goto(base + url);
  return { p, ctx, errs, vp, close: () => ctx.close() };
}
const cur = p => p.evaluate(() => {
  const c = window.IshurGuide && IshurGuide.current(); if (!c) return null;
  const r = c.el.getBoundingClientRect(), k = document.querySelector('.ig-card').getBoundingClientRect(), g = document.querySelector('.ig-ring').getBoundingClientRect();
  const d = document.querySelector('.ig-dim path').getAttribute('d'), m = /Z\s*M([\d.-]+) ([\d.-]+)h([\d.-]+)a([\d.-]+) [\d.-]+ 0 0 1 [\d.-]+ [\d.-]+v([\d.-]+)/.exec(d);
  const hole = m ? { x: +m[1] - +m[4], y: +m[2], w: +m[3] + 2 * +m[4], h: +m[5] + 2 * +m[4] } : null;
  return { id: c.id, i: c.i, n: c.n, folds: c.folds, ready: c.ready, scrolled: c.scrolled, pad: c.pad, el: { x: r.left, y: r.top, w: r.width, h: r.height }, card: { x: k.left, y: k.top, w: k.width, h: k.height }, ring: { x: g.left, y: g.top, w: g.width, h: g.height }, hole,
    text: document.querySelector('.ig-card').innerText, y: window.scrollY, sh: document.documentElement.scrollHeight, vw: document.documentElement.clientWidth, vh: window.innerHeight, on: document.querySelector('.ig-root').classList.contains('ig-on'),
    focusIn: document.querySelector('.ig-card').contains(document.activeElement), dir: getComputedStyle(document.querySelector('.ig-card')).direction, op: getComputedStyle(document.querySelector('.ig-card')).opacity };
});
const ready = async (p, prevKey, t = 6000) => {
  await p.waitForFunction(k => { const c = window.IshurGuide && IshurGuide.current(); return !c || (c.ready && (c.id + ':' + c.i) !== k); }, prevKey || '', { timeout: t }).catch(() => {});
  return cur(p);
};
/* 300ms of frames after "ready": the scroll position must not move */
const still = p => p.evaluate(() => new Promise(res => { const y0 = window.scrollY, t0 = performance.now(); let d = 0; (function f() { d = Math.max(d, Math.abs(window.scrollY - y0)); if (performance.now() - t0 > 320) res(d); else requestAnimationFrame(f); })(); }));
const near = (a, b, t = 2) => Math.abs(a - b) <= t;
function checkStep(tag, c, y0, sh0, o = {}) {
  const exp = { x: Math.max(0, c.el.x - c.pad), y: Math.max(0, c.el.y - c.pad), x2: Math.min(c.vw, c.el.x + c.el.w + c.pad), y2: Math.min(c.vh, c.el.y + c.el.h + c.pad) };
  const h = c.hole || { x: -99, y: -99, w: 0, h: 0 };
  ok(c.hole && near(h.x, exp.x) && near(h.y, exp.y) && near(h.x + h.w, exp.x2) && near(h.y + h.h, exp.y2), `${tag} cut-out = element + ${c.pad}px`, c.hole ? `hole ${[h.x, h.y, h.w, h.h].map(Math.round)} want ${[exp.x, exp.y, exp.x2 - exp.x, exp.y2 - exp.y].map(Math.round)}` : 'no hole in the path');
  ok(near(c.ring.x, h.x, 1) && near(c.ring.y, h.y, 1) && near(c.ring.w, h.w, 1) && near(c.ring.h, h.h, 1), `${tag} ring sits on the cut-out`);
  ok(c.el.y >= -0.5 && c.el.y + c.el.h <= c.vh + 0.5 && c.el.x >= -0.5 && c.el.x + c.el.w <= c.vw + 0.5, `${tag} element fully on screen`, `y ${Math.round(c.el.y)}..${Math.round(c.el.y + c.el.h)} of ${c.vh}`);
  ok(c.card.x >= 0 && c.card.y >= 0 && c.card.x + c.card.w <= c.vw + 0.5 && c.card.y + c.card.h <= c.vh + 0.5 && c.card.w > 100, `${tag} card inside the screen`, `card ${[c.card.x, c.card.y, c.card.w, c.card.h].map(Math.round)} in ${c.vw}x${c.vh}`);
  const overlap = !(c.card.x >= h.x + h.w || c.card.x + c.card.w <= h.x || c.card.y >= h.y + h.h || c.card.y + c.card.h <= h.y);
  ok(!overlap, `${tag} card does not cover the cut-out`);
  ok(c.on && c.op === '1', `${tag} card shown`);
  if (y0 != null && !o.layout) {
    /* where the element was before this step moved the page */
    const top0 = c.el.y + (c.y - y0), bot0 = top0 + c.el.h, was = top0 - c.pad >= 0 && bot0 + c.pad <= c.vh;
    const room = was && (c.vh - 8 - (bot0 + c.pad) - 12 >= c.card.h || (top0 - c.pad) - 8 - 12 >= c.card.h || Math.max(c.el.x - c.pad - 20, c.vw - (c.el.x + c.el.w + c.pad) - 20) >= c.card.w);
    const moved = Math.abs(c.y - y0) > 0.5;
    ok(!moved || !room, `${tag} scrolled only because it had to`, `moved ${Math.round(c.y - y0)}px, was on screen ${was}, had room ${room}`);
    if (moved && was) console.log(`      note ${tag}: the element was on screen but there was no room for the card beside it → scrolled`);
  }
  if (sh0 != null && !o.layout) ok(c.sh === sh0, `${tag} page height unchanged`, `${sh0} → ${c.sh}`);
  if (o.lang && o.lang !== 'he') ok(!HEB.test(c.text) && c.dir === (o.lang === 'ar' ? 'rtl' : 'ltr'), `${tag} card is in ${o.lang}`, c.text.replace(/\s+/g, ' ').slice(0, 90));
  ok(c.focusIn, `${tag} focus is inside the card`);
}
async function walk(p, tag, o = {}) {
  const sh0 = o.sh0;   /* the page's height before the tour was started */
  let c = await ready(p, ''), y0 = o.y0, ids = [], k = 0, prevFolds = 0;
  if (!ok(!!c && c.ready, `${tag} the tour is running`)) return ids;
  for (;;) {
    const d = await still(p); c = await cur(p);
    ok(d <= 0.5, `${tag} ${c.id} no scroll movement for 300ms`, d + 'px');
    /* a section opened for this step (or folded back after the last one) changes the page's height by design: the two checks that
       reason from the old layout are skipped for that step */
    const moved = c.folds > 0 || prevFolds > 0; prevFolds = c.folds;
    checkStep(`${tag} ${c.id}`, c, y0, o.layout || moved ? null : sh0, moved ? { ...o, layout: true } : o);
    ids.push(c.id);
    if (o.shots && shots) await p.screenshot({ path: path.join(shots, `${o.shots}-${String(c.i + 1).padStart(2, '0')}-${c.id}.png`) });
    if (o.each) await o.each(c);
    if (c.i >= c.n - 1 || k++ > 40) break;
    y0 = c.y; const key = c.id + ':' + c.i;
    if (k % 3 === 0) await p.keyboard.press(c.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'); else await p.click('.ig-card [data-g="next"]');
    c = await ready(p, key);
    if (!ok(!!c && c.ready && (c.id + ':' + c.i) !== key, `${tag} next step after ${key}`)) break;
  }
  return ids;
}
const gone = p => p.evaluate(() => !document.querySelector('.ig-root') && !document.querySelector('.ig-m'));

/* ── A · the sample board, every size / theme / language ── */
const MATRIX = [];
for (const vp of ['phone', 'desk']) for (const theme of ['light', 'dark']) for (const lang of ['he', 'en']) MATRIX.push({ vp, theme, lang });
MATRIX.push({ vp: 'phone', theme: 'light', lang: 'ar' }, { vp: 'desk', theme: 'light', lang: 'pt' });   /* a right-to-left language, and one that lives only in a dictionary file */
for (const m of quick ? MATRIX.filter((x, i) => i === 0 || i === 7) : MATRIX) {
  const tag = `A ${m.vp} ${m.theme} ${m.lang}`; console.log('\n' + tag);
  const s = await open(URLS.demo, m), p = s.p;
  const modal = await p.waitForSelector('.ig-m.ig-on .ig-mbox', { timeout: 6000 }).catch(() => null);
  if (!ok(!!modal, `${tag} first visit opens the video window`)) { await s.close(); continue; }
  await p.waitForTimeout(400);
  const mi = await p.evaluate(() => { const b = document.querySelector('.ig-mbox').getBoundingClientRect(), im = document.querySelector('.ig-poster'); return { b: [b.left, b.top, b.right, b.bottom], vw: innerWidth, vh: innerHeight, video: !!document.querySelector('.ig-m video'), poster: !!(im && im.naturalWidth), text: document.querySelector('.ig-mbox').innerText, focus: document.querySelector('.ig-mbox').contains(document.activeElement), theme: document.documentElement.getAttribute('data-theme') || 'light', bg: getComputedStyle(document.querySelector('.ig-mbox')).backgroundColor, sh: document.documentElement.scrollHeight }; });
  ok(mi.b[0] >= 0 && mi.b[1] >= 0 && mi.b[2] <= mi.vw && mi.b[3] <= mi.vh, `${tag} video window inside the screen`, mi.b.map(Math.round).join(','));
  ok(!mi.video && !p.__guideReq.some(u => /\.(mp4|webm)$/.test(u)), `${tag} the video file is not fetched before play`);
  ok(mi.poster && mi.focus, `${tag} poster shown, focus in the window`);
  ok(mi.theme === m.theme, `${tag} theme is ${m.theme}`, mi.theme + ' ' + mi.bg);
  if (m.lang !== 'he') ok(!HEB.test(mi.text), `${tag} video window is in ${m.lang}`, mi.text.replace(/\s+/g, ' ').slice(0, 80));
  if (shots) await p.screenshot({ path: path.join(shots, `video-modal-${m.vp}-${m.theme}-${m.lang}.png`) });
  const y0 = await p.evaluate(() => window.scrollY), sh0 = await p.evaluate(() => document.documentElement.scrollHeight);
  await p.click('.ig-mbox [data-m="skip"]');
  const ids = await walk(p, tag, { y0, sh0, lang: m.lang, shots: m.lang === 'he' || m.theme === 'dark' ? `tour-${m.vp}-${m.theme}-${m.lang}` : '' });
  ok(ids.length >= 8, `${tag} steps walked`, ids.join(' '));
  /* back, Tab trap, Esc */
  let c = await cur(p); const lastKey = c.id + ':' + c.i;
  await p.click('.ig-card [data-g="prev"]'); c = await ready(p, lastKey);
  ok(c && c.i === ids.length - 2, `${tag} back goes one step back`, c && c.id);
  if (c) { await still(p); checkStep(`${tag} back→${c.id}`, await cur(p), null, null, m); }
  for (let i = 0; i < 9; i++) await p.keyboard.press(i % 4 === 3 ? 'Shift+Tab' : 'Tab');
  ok(await p.evaluate(() => document.querySelector('.ig-card').contains(document.activeElement)), `${tag} Tab stays inside the card`);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(150);
  ok(await gone(p), `${tag} Esc closes the tour`);
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'igHelp'), `${tag} focus returns to the "?" button`);
  /* second visit */
  await p.reload(); await p.waitForSelector('#igHelp'); await p.waitForTimeout(2200);
  ok(await gone(p), `${tag} second visit: nothing opens`);
  /* replay from the "?" button */
  await p.click('#igHelp'); await p.click('#igMenu [data-guide-open="tour"]');
  c = await ready(p, '');
  ok(!!c && c.ready && c.i === 0, `${tag} "?" → the tour starts again`);
  if (c) { await still(p); checkStep(`${tag} replay ${c.id}`, await cur(p), null, null, m); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(120);
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'igHelp'), `${tag} replay: Esc returns focus to "?"`);
  await p.click('#igHelp'); await p.click('#igMenu [data-guide-open="video"]');
  ok(!!await p.waitForSelector('.ig-m.ig-on .ig-mbox', { timeout: 4000 }).catch(() => null), `${tag} "?" → the video window`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(120);
  ok(await gone(p), `${tag} Esc closes the video window`);
  ok(!s.errs.length, `${tag} no script errors`, s.errs.join(' | '));
  await s.close();
}

/* ── B · the full board ── */
for (const m of [{ vp: 'phone', theme: 'light', lang: 'he' }, { vp: 'desk', theme: 'dark', lang: 'en' }].slice(0, quick ? 1 : 2)) {
  const tag = `B ${m.vp} ${m.theme} ${m.lang}`; console.log('\n' + tag);
  const s = await open(URLS.board, m), p = s.p;
  ok(!!await p.waitForSelector('.ig-m.ig-on .ig-mbox', { timeout: 8000 }).catch(() => null), `${tag} first visit opens the video window`);
  await p.waitForTimeout(600);
  const y0 = await p.evaluate(() => window.scrollY), sh0 = await p.evaluate(() => document.documentElement.scrollHeight);
  await p.click('.ig-mbox [data-m="tour"]');
  const ids = await walk(p, tag, { y0, sh0, lang: m.lang, shots: `full-${m.vp}-${m.theme}-${m.lang}` });
  /* a step is expected when one of its selectors is in the page at all (a section this branch does not have is not) */
  const all = await p.evaluate(() => IshurGuide.STEPS.filter(x => x.sel.some(q => { try { const e = document.querySelector(q); return !!e && !e.closest('[hidden]'); } catch (e) { return false; } })).map(x => x.id));
  const absent = await p.evaluate(a => IshurGuide.STEPS.map(x => x.id).filter(x => !a.includes(x)), all);
  ok(all.every(x => ids.includes(x)) && ids.length >= 18, `${tag} every step whose element is on the board was shown`, `${ids.length} shown · missing: ${all.filter(x => !ids.includes(x)).join(' ') || 'none'} · not on this board: ${absent.join(' ') || 'none'}`);
  await p.click('.ig-card [data-g="next"]'); await p.waitForTimeout(150);
  ok(await gone(p), `${tag} "סיום" on the last step closes`);
  ok(!s.errs.length, `${tag} no script errors`, s.errs.join(' | '));
  await s.close();
}
{
  /* the board folds its sections (class sec-closed) and remembers the choice per event (assets/boardprefs.js).
     Here every section is folded first, through window.IshurBoard. At each step the folded set must be: the starting set minus the section the
     step's element lives in — and after the tour everything is as it was, the saved choice included. */
  const tag = 'B folded'; console.log('\n' + tag);
  const TOK = 'aaaaaaaa-1111-4222-8333-444444444444';
  const s = await open(URLS.board, { vp: 'phone', ls: { ['ishur_guide:' + TOK]: '1' } }), p = s.p;
  await p.waitForSelector('#igHelp'); await p.waitForFunction(() => window.IshurBoard && document.querySelector('#rows > *'), null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(800);
  /* fold everything through the board's own API (it also saves the choice, under whatever key the board uses) */
  await p.evaluate(() => IshurBoard.keys().forEach(k => IshurBoard.close(k)));
  await p.waitForTimeout(300);
  const memory = () => p.evaluate(() => JSON.stringify(Object.keys(localStorage).filter(k => /^ishur_board_(secs|closed)/.test(k)).sort().map(k => [k, localStorage.getItem(k)])));
  const saved = await memory();
  const closedNow = () => p.evaluate(() => [...document.querySelectorAll('#main > section.card.sec-closed')].filter(x => !x.hidden).map(x => x.id));
  const start = await closedNow();
  ok(['statusCard', 'guestsCard', 'sendsCard'].every(id => start.includes(id)), `${tag} the sections start folded`, start.join(','));
  await p.evaluate(() => { document.getElementById('filters').hidden = true; });
  await p.click('#igHelp'); await p.click('#igMenu [data-guide-open="tour"]');
  const ids = await walk(p, tag, { layout: true, each: async c => {
    const st = await closedNow(), mine = await p.evaluate(() => { const sec = IshurGuide.current().el.closest('#main > section.card'); return sec ? sec.id : ''; });
    const want = start.filter(id => id !== mine);
    ok(st.length === want.length && want.every(id => st.includes(id)), `${tag} ${c.id}: only its own section (${mine || 'none'}) is open`, 'folded now: ' + st.join(','));
    if (c.id === 'state') {
      /* a redraw replaces the node, and a card lands late above it: the cut-out must follow both */
      await p.evaluate(() => { const el = document.getElementById('sends'); el.innerHTML = el.innerHTML; const d = document.createElement('div'); d.id = 'lateCard'; d.style.height = '70px'; document.getElementById('main').insertBefore(d, document.getElementById('main').firstChild); });
      await p.waitForTimeout(250);
      const c2 = await cur(p);
      checkStep(`${tag} state after a redraw + a late card`, c2, null, null, {});
    }
  } });
  ok(!ids.includes('filters'), `${tag} a hidden element's step is skipped`, ids.join(' '));
  ok(['status', 'search', 'row', 'sends', 'state'].every(x => ids.includes(x)), `${tag} steps inside folded sections are shown`, ids.join(' '));
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  const end = await closedNow();
  ok(end.length === start.length && start.every(id => end.includes(id)), `${tag} after the tour the sections are folded again`, end.join(','));
  ok(saved.length > 10 && await memory() === saved, `${tag} the saved open/folded choice is untouched`, saved.slice(0, 80));
  ok(!s.errs.length, `${tag} no script errors`, s.errs.join(' | '));
  await s.close();
}
{
  const tag = 'B reduced-motion'; console.log('\n' + tag);
  const s = await open(URLS.board, { vp: 'phone', reduced: true }), p = s.p;
  ok(!!await p.waitForSelector('.ig-m.ig-on .ig-mbox', { timeout: 8000 }).catch(() => null), `${tag} video window`);
  await p.waitForTimeout(500); const y0 = await p.evaluate(() => window.scrollY), sh0 = await p.evaluate(() => document.documentElement.scrollHeight);
  await p.click('.ig-mbox [data-m="skip"]');
  const ids = await walk(p, tag, { y0, sh0 });
  ok(ids.length > 12, `${tag} walked`, ids.length + ' steps');
  await s.close();
}

/* ── C · never by itself ── */
console.log('\nC never by itself');
for (const [name, url, o, wantBtn] of [
  ['team (the worker names a staff viewer)', URLS.board, { staff: true }, true],
  ['team (back-office session in this browser)', URLS.demo, { ls: { ishur_calls_key: 'sess.x.y' } }, true],
  ['the site preview embed', '/dashboard.html?demo=1&preview=1', {}, false],
  ['inside the app', URLS.demo + '&app=1', {}, false],
  ['a device that saw the old tour', URLS.demo, { ls: { ishur_tour_dashboard: 'done' } }, true],
  ['an event that is over', URLS.board, { over: true }, true],
]) {
  const s = await open(url, { vp: 'phone', ...o }), p = s.p;
  await p.waitForFunction(() => { const m = document.getElementById('main'); return m && !m.hidden && document.querySelector('#kpis *'); }, null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(2500);
  ok(await gone(p), `C ${name}: no video, no tour`);
  const btn = await p.evaluate(() => !!document.getElementById('igHelp'));
  ok(btn === wantBtn, `C ${name}: "?" button ${wantBtn ? 'is there' : 'is not shown'}`);
  if (name.startsWith('team (the worker')) {
    ok(await p.evaluate(() => !!document.getElementById('staffBadge')), `C ${name}: the board is in team mode`);
    await p.click('#igHelp'); await p.click('#igMenu [data-guide-open="tour"]');
    const c = await ready(p, ''); ok(!!c && c.ready, `C ${name}: the team can still open the tour by hand`);
  }
  ok(!s.errs.length, `C ${name}: no script errors`, s.errs.join(' | '));
  await s.close();
}

{
  /* the terms window (assets/consent-gate.js) is still asking: nothing opens until it lets the visitor in */
  const s = await open(URLS.board, { vp: 'phone', consentHold: true }), p = s.p;
  await p.waitForFunction(() => { const m = document.getElementById('main'); return m && !m.hidden && document.querySelector('#kpis *'); }, null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(2500);
  ok(await gone(p), 'C terms window still open: no video, no tour');
  await p.evaluate(() => { window.IshurConsent.state = 'ok'; window.__consentOk({ accepted: true }); });
  ok(!!await p.waitForSelector('.ig-m.ig-on .ig-mbox', { timeout: 5000 }).catch(() => null), 'C terms accepted → the video window opens');
  await s.close();
}

/* ── D · the video ── */
console.log('\nD the video');
{
  const s = await open(URLS.demo, { vp: 'phone', block: /assets\/guide\/.*\.jpg$/ }), p = s.p;
  const c = await (async () => { await p.waitForFunction(() => window.IshurGuide && IshurGuide.current() && IshurGuide.current().ready, null, { timeout: 12000 }).catch(() => {}); return cur(p); })();
  ok(!!c && c.ready && !(await p.$('.ig-m')), 'D poster missing → straight to the tour');
  await s.close();
}
{
  const s = await open(URLS.demo, { vp: 'phone', block: /assets\/guide\/.*\.(mp4|webm)$/ }), p = s.p;
  ok(!!await p.waitForSelector('.ig-m.ig-on .ig-mbox', { timeout: 6000 }).catch(() => null), 'D (video file blocked) the window opens on the poster');
  await p.click('.ig-play');
  await p.waitForFunction(() => window.IshurGuide && IshurGuide.current() && IshurGuide.current().ready, null, { timeout: 12000 }).catch(() => {});
  const c = await cur(p);
  ok(!!c && c.ready && !(await p.$('.ig-m')), 'D video file missing → straight to the tour');
  await s.close();
}
for (const vp of ['phone', 'desk']) {
  const name = vp === 'phone' ? 'board-intro-phone' : 'board-intro-wide';
  for (const ext of ['mp4', 'webm', 'jpg']) { const f = path.join(ROOT, 'assets/guide', name + '.' + ext); ok(fs.existsSync(f) && fs.statSync(f).size > (ext === 'jpg' ? 5000 : 200000), `D ${name}.${ext} exists`, fs.existsSync(f) ? (fs.statSync(f).size / 1048576).toFixed(2) + ' MB' : 'missing'); }
  const s = await open(URLS.demo, { vp, sw: true, ls: { 'ishur_guide:demo': '1' } }), p = s.p;
  await p.waitForSelector('#igHelp'); await p.waitForTimeout(700);
  await p.click('#igHelp'); await p.click('#igMenu [data-guide-open="video"]');
  ok(!!await p.waitForSelector('.ig-m.ig-on .ig-mbox', { timeout: 6000 }).catch(() => null), `D ${vp}: "סרטון הכרות" opens the window`);
  await p.click('.ig-play');
  await p.waitForFunction(() => { const v = document.querySelector('.ig-m video'); return v && v.readyState >= 2 && v.currentTime > 0.3; }, null, { timeout: 15000 }).catch(() => {});
  const v = await p.evaluate(() => { const v = document.querySelector('.ig-m video'); if (!v) return null; const b = v.getBoundingClientRect(); return { d: v.duration, w: v.videoWidth, h: v.videoHeight, t: v.currentTime, paused: v.paused, src: v.currentSrc.split('/').pop(), box: [b.left, b.top, b.right, b.bottom], vw: innerWidth, vh: innerHeight }; });
  ok(!!v && v.t > 0.3 && !v.paused, `D ${vp}: the video plays`, v ? `${v.src} t=${v.t.toFixed(1)}` : 'no video element');
  ok(!!v && v.d >= 45 && v.d <= 75, `D ${vp}: duration 45–75s`, v ? v.d.toFixed(1) + 's' : '');
  ok(!!v && v.w > 300 && v.h > 300, `D ${vp}: has a picture`, v ? v.w + 'x' + v.h : '');
  ok(!!v && v.box[0] >= 0 && v.box[1] >= 0 && v.box[2] <= v.vw && v.box[3] <= v.vh, `D ${vp}: the player is inside the screen`);
  if (shots) await p.screenshot({ path: path.join(shots, `video-playing-${vp}.png`) });
  await p.evaluate(() => { window.__v = document.querySelector('.ig-m video'); });
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.querySelector('.ig-m') && !!window.__v && window.__v.paused), `D ${vp}: closing pauses the video`);
  ok(!s.errs.length, `D ${vp}: no script errors`, s.errs.join(' | '));
  await s.close();
}

/* ── E · the personal area (account.html) uses the same tour for its own short list: no video, once per device ── */
console.log('\nE the personal area');
for (const vp of quick ? ['phone'] : ['phone', 'desk']) {
  const tag = `E ${vp}`;
  const s = await open(URLS.account, { vp, ls: { ishur_acct_session: 'acct.972500000001.x.y' } }), p = s.p;
  await p.waitForFunction(() => window.IshurGuide && IshurGuide.current() && IshurGuide.current().ready, null, { timeout: 12000 }).catch(() => {});
  ok(!(await p.$('.ig-m')) && !(await p.$('.tour-card')) && !(await p.$('#igHelp')), `${tag} no video window, no old tour, no "?" button`);
  const y0 = await p.evaluate(() => window.scrollY);
  const ids = await walk(p, tag, { y0, layout: true });
  ok(ids.length >= 2, `${tag} steps walked`, ids.join(' '));
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  ok(await gone(p) && await p.evaluate(() => !!localStorage.getItem('ishur_tour_account')), `${tag} Esc closes and the visit is remembered`);
  await p.reload(); await p.waitForTimeout(2500);
  ok(await gone(p), `${tag} second visit: nothing opens`);
  ok(!s.errs.length, `${tag} no script errors`, s.errs.join(' | '));
  await s.close();
}

await browser.close(); server.close();
console.log(`\n${n - fail}/${n} passed`);
if (fail) { console.log('FAILED:\n  ' + failed.join('\n  ')); }
process.exit(fail ? 1 : 0);
