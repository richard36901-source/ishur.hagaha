#!/usr/bin/env node
/* 06/12/2026 accessibility check of the public pages (Israeli Standard 5568 = WCAG 2.0 level AA; regulation 35 of the
   service accessibility regulations). Serves this checkout, answers every /api/* call with a fixture in the browser
   and every other host with an empty reply (nothing is sent anywhere), then checks each page in PAGES.

   Two tiers:
     GATE   (exit 1 when any fails) things that were fixed on 06/12/2026 and must not come back:
            lang + dir, title, an h1, a main landmark, images with alt, form fields / buttons / links with an
            accessible name, broken aria references, bad roles, positive
            tabindex, click-only elements that the keyboard cannot reach, a skip link where 3 or more Tab stops come before the main content, error places announced to a screen reader,
            a visible focus mark on every control reached with Tab, dialogs (name, Escape, focus stays inside),
            no endless animation under prefers-reduced-motion, no looping autoplay video without controls,
            the accessibility statement page and the footer link to it.
     REPORT (never fails the run) things that change the look and wait for the owner's decision:
            colour contrast under 4.5:1 (3:1 large text) in light and dark, tap targets under 24px, heading levels
            that skip, pinch zoom blocked in the viewport meta, horizontal scroll at 320px.

   Run from the repo root:
     PW_PATH=~/.ship-studio/playwright-env/node_modules/playwright/index.mjs node scripts/a11y-check.mjs [only,…] [--json out.json] [-v]
   This check does NOT replace a test with a real screen reader (VoiceOver / NVDA / TalkBack). */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = path.resolve(new URL('..', import.meta.url).pathname) + '/';
const ARGS = process.argv.slice(2);
const VERBOSE = ARGS.includes('-v');
const JSON_OUT = ARGS.includes('--json') ? ARGS[ARGS.indexOf('--json') + 1] : '';
const ONLY = (ARGS.find((a, i) => !a.startsWith('-') && ARGS[i - 1] !== '--json') || process.env.ONLY || '').split(',').filter(Boolean);

const MIME = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PW_PATH || process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }

/* ── fixtures for the guest pages, so the page that is checked is the page a guest sees ── */
const EVENT = { ok: true, hosts: 'דנה ויואב', occasion: 'חתונה', date: '2027-03-10', time: '19:30', venue: 'אולם הדוגמה', address: 'הרצל 1', city: 'תל אביב', nav_link: 'https://waze.com/ul?q=x' };
const API = {
  'rsvp-info': EVENT,
  'rsvp-self': { ok: true },
  status: { ok: false },
  'table-lookup': { ok: true, event: { name: 'דנה ויואב', occasion: 'חתונה', date: '2027-03-10' }, results: [] },
  feedback: { ok: true },
  'raffle-config': { ok: true, on: false },
};

/* ── the pages. kind: site = marketing and legal · guest = what an invited guest opens · client = the client area
      (checked in the state a visitor without a session sees; the signed-in board is NOT covered here) ── */
const CITIES = ['tel-aviv', 'jerusalem', 'haifa', 'rishon-lezion', 'petah-tikva', 'netanya', 'beer-sheva', 'ramat-gan'];
const LANDING = ['hatuna', 'bar-mitzvah', 'bat-mitzvah', 'brit', 'yom-huledet', 'hina', 'halaka', 'hafrashat-hala', 'erua-iski', 'dayalot', 'sidurei-hoshava', 'shihot', 'kishur-kvutza', 'matanot', ...CITIES];
const FOOTER_PAGES = ['index', 'faq', 'hashvaa', ...LANDING];
const PAGES = [
  { f: 'index.html', kind: 'site', dialogs: true },
  { f: 'index.html', kind: 'site', label: 'index.html +order popup', prep: 'order' },
  ...['faq', 'hashvaa', ...LANDING].map((n) => ({ f: n + '.html', kind: 'site' })),
  ...['why', 'terms', 'negishut', 'raffle-terms', 'delete-account', 'toda', 'thanks', 'order'].map((n) => ({ f: n + '.html', kind: 'site' })),
  { f: 'rsvp.html', q: '?t=demo', kind: 'guest', label: 'rsvp.html (envelope closed)' },
  { f: 'rsvp.html', q: '?t=demo', kind: 'guest', label: 'rsvp.html +opened', prep: 'envelope', flow: 'rsvp' },
  { f: 'cal.html', q: '?t=demo', kind: 'guest' },
  { f: 'table.html', q: '?t=11111111-2222-3333-4444-555555555555', kind: 'guest' },
  { f: 'feedback.html', q: '?t=demo', kind: 'guest' },
  ...['account', 'partner', 'dashboard', 'upload', 'seating', 'share', 'budget', 'schedule', 'checklist', 'design'].map((n) => ({ f: n + '.html', kind: 'client' })),
].filter((p) => !ONLY.length || ONLY.includes(p.f) || ONLY.includes(p.f.replace('.html', '')));

async function open(ctx, p, opts = {}) {
  const page = await ctx.newPage();
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    const api = u.pathname.match(/\/api\/([\w-]+)/);
    if (api) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(API[api[1]] || { ok: false }) });
    if (u.origin === BASE) return route.continue();
    return route.fulfill({ status: 200, contentType: /\.js(\?|$)/.test(u.pathname) ? 'text/javascript' : 'text/plain', body: '' });
  });
  await page.goto(BASE + '/' + p.f + (p.q || ''), { waitUntil: 'load' });
  /* A11Y_SELFTEST=1 breaks the page on purpose (no focus mark, an endless animation): the run must then FAIL, which proves the detectors see something */
  if (process.env.A11Y_SELFTEST) await page.addStyleTag({ content: '*:focus,*:focus-visible{outline:none!important}@keyframes a11yselftest{to{opacity:.5}}h1{animation:a11yselftest 1s infinite!important}' });
  await page.waitForTimeout(opts.wait || 700);
  if (p.prep === 'order') { await page.evaluate(() => { const b = [...document.querySelectorAll('[data-order]')].find((b) => b.getBoundingClientRect().width > 0); b.focus(); b.click(); }); await page.waitForTimeout(700); }
  if (p.prep === 'envelope') { await page.locator('#env').click({ position: { x: 20, y: 20 } }); await page.waitForTimeout(2400); }
  return page;
}

/* ── in-page helpers, injected once per page ── */
const HELPERS = () => {
  const vis = (el) => { if (!el.isConnected) return false; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return false; if (n.hasAttribute('hidden') || n.getAttribute('aria-hidden') === 'true' || n.inert) return false; } return true; };
  const rendered = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden') return false; } return true; };
  const txt = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const byIds = (ids) => txt(String(ids || '').split(/\s+/).map((i) => { const e = document.getElementById(i); return e ? e.textContent : ''; }).join(' '));
  const name = (el) => {
    if (el.getAttribute('aria-labelledby')) { const t = byIds(el.getAttribute('aria-labelledby')); if (t) return t; }
    if (txt(el.getAttribute('aria-label'))) return txt(el.getAttribute('aria-label'));
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l && txt(l.textContent)) return txt(l.textContent); }
      const w = el.closest('label'); if (w && txt(w.textContent)) return txt(w.textContent);
      if (tag === 'input' && /^(submit|button|reset)$/.test(el.type) && txt(el.value)) return txt(el.value);
      if (tag === 'input' && el.type === 'image' && txt(el.alt)) return txt(el.alt);
      if (txt(el.title)) return txt(el.title);
      return '';
    }
    let t = '';
    const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) t += ' ' + c.nodeValue; else if (c.nodeType === 1) { if (c.getAttribute('aria-hidden') === 'true') continue; if (c.getAttribute('aria-label')) { t += ' ' + c.getAttribute('aria-label'); continue; } if (c.tagName === 'IMG') { t += ' ' + (c.alt || ''); continue; } if (c.tagName.toLowerCase() === 'svg') { const ti = c.querySelector('title'); if (ti) t += ' ' + ti.textContent; continue; } walk(c); } } };
    walk(el);
    return txt(t) || txt(el.title);
  };
  const sel = (el) => { let s = el.tagName.toLowerCase(); if (el.id) return s + '#' + el.id; const c = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.'); if (c) s += '.' + c; const p = el.parentElement; if (p && p !== document.body) { const ps = p.id ? '#' + p.id : (p.getAttribute('class') || '').trim().split(/\s+/)[0]; if (ps) s = (p.id ? ps : '.' + ps) + ' > ' + s; } return s; };
  const FOCUSABLE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex],[contenteditable=true],audio[controls],video[controls]';
  const canFocus = (el) => el.matches(FOCUSABLE) && !el.disabled && el.tabIndex >= 0;
  window.__a11y = { vis, rendered, txt, name, sel, FOCUSABLE, canFocus };
};

/* ── static checks on the loaded page ── */
const STATIC = () => {
  const { vis, rendered, txt, name, sel, canFocus } = window.__a11y;
  const gate = [], report = [];
  const G = (id, msg, els) => gate.push({ id, msg, n: els ? els.length : 1, els: (els || []).slice(0, 8).map(sel) });
  const R = (id, msg, els) => report.push({ id, msg, n: els ? els.length : 1, els: (els || []).slice(0, 8).map(sel) });
  const h = document.documentElement;
  if (!h.lang) G('lang', 'html has no lang');
  if (!h.dir && getComputedStyle(h).direction !== 'rtl') G('dir', 'html has no dir');
  if (!txt(document.title)) G('title', 'empty <title>');
  const vp = document.querySelector('meta[name=viewport]');
  if (vp && /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*(1(\.0+)?|0\.\d+)(\s*[,;]|\s*$)/i.test(vp.content)) R('zoom', 'viewport meta blocks pinch zoom (Android): ' + vp.content);
  const h1 = [...document.querySelectorAll('h1,[role=heading][aria-level="1"]')];
  if (!h1.length) G('h1', 'no h1 on the page');
  else if (!h1.filter(rendered).length) R('h1-hidden', 'the state that is shown has no h1 (the h1 is in a hidden step)');
  if (h1.filter(vis).length > 1) R('h1-many', 'more than one visible h1', h1.filter(vis));
  if (!document.querySelector('main,[role=main]')) G('main', 'no main landmark');
  const heads = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter(vis);
  let prev = 0; const skips = [];
  for (const e of heads) { const l = +(e.getAttribute('aria-level') || e.tagName[1]) || 2; if (prev && l > prev + 1) skips.push(e); prev = l; }
  if (skips.length) R('heading-order', 'heading level skips', skips);
  const noAlt = [...document.querySelectorAll('img:not([alt])')].filter((e) => e.getAttribute('role') !== 'presentation' && e.getAttribute('aria-hidden') !== 'true');
  if (noAlt.length) G('img-alt', 'images without alt', noAlt);
  const fields = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]),select,textarea')].filter(rendered).filter((e) => !e.closest('[aria-hidden=true]'));
  const noName = fields.filter((e) => !name(e) && !txt(e.placeholder));
  if (noName.length) G('field-name', 'form fields without a label or accessible name', noName);
  const phOnly = fields.filter((e) => !name(e) && txt(e.placeholder));
  if (phOnly.length) G('field-placeholder', 'form fields named only by a placeholder (need aria-label or label)', phOnly);
  const ctl = [...document.querySelectorAll('button,a[href],[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],summary,input[type=submit],input[type=button]')].filter(rendered).filter((e) => !e.closest('[aria-hidden=true]'));
  const noCtlName = ctl.filter((e) => !name(e));
  if (noCtlName.length) G('control-name', 'buttons / links without an accessible name', noCtlName);
  const ROLES = 'alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo definition dialog directory document feed figure form grid gridcell group heading img link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status switch tab table tablist tabpanel term textbox timer toolbar tooltip tree treegrid treeitem'.split(' ');
  const badRole = [...document.querySelectorAll('[role]')].filter((e) => !e.getAttribute('role').trim().split(/\s+/).every((r) => ROLES.includes(r)));
  if (badRole.length) G('aria-role', 'unknown role value', badRole);
  const badRef = [...document.querySelectorAll('[aria-labelledby],[aria-describedby],[aria-controls],label[for]')].filter((e) => ['aria-labelledby', 'aria-describedby', 'aria-controls', 'for'].some((a) => e.hasAttribute(a) && e.getAttribute(a).trim() && !e.getAttribute(a).trim().split(/\s+/).every((i) => document.getElementById(i))));
  if (badRef.length) G('aria-ref', 'aria-labelledby / describedby / controls / label for points at an id that is not on the page', badRef);
  const posTab = [...document.querySelectorAll('[tabindex]')].filter((e) => +e.getAttribute('tabindex') > 0);
  if (posTab.length) G('tabindex', 'positive tabindex changes the focus order', posTab);
  const hidFocus = [...document.querySelectorAll('[aria-hidden=true]')].flatMap((w) => [...w.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')]).filter((e) => vis2(e) && canFocus(e));
  function vis2(el) { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden') return false; } return true; }
  if (hidFocus.length) G('aria-hidden-focus', 'focusable control inside aria-hidden', hidFocus);
  const clickOnly = [...document.querySelectorAll('[onclick],[role=button],[role=link],[role=tab],[role=switch],[role=checkbox]')].filter(vis).filter((e) => !canFocus(e) && !e.querySelector('a[href],button,input,select,textarea') && !e.closest('a[href],button,label') && !/^(body|html|form|dialog)$/i.test(e.tagName) && !(e.getAttribute('onclick') || '').match(/^\s*(event\.stopPropagation\(\)|if\s*\(event\.target\s*===?\s*this\))/));
  if (clickOnly.length) G('keyboard-reach', 'clickable element that the keyboard cannot reach (no tabindex)', clickOnly);
  const dlg = [...document.querySelectorAll('[role=dialog],[role=alertdialog],dialog')].filter((e) => !name(e) && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby'));
  if (dlg.length) G('dialog-name', 'dialog without a name (aria-label / aria-labelledby)', dlg);
  const vids = [...document.querySelectorAll('video[autoplay]')].filter((v) => !v.controls && v.loop && !v.closest('[aria-hidden=true]') && vis(v));
  if (vids.length) G('autoplay', 'looping autoplay video with no way to pause it', vids);
  const errs = [...document.querySelectorAll('p.err,p.ferr,div.err,span.err,.error-msg')].filter((e) => !e.closest('[aria-live],[role=alert],[role=status]'));
  if (errs.length) G('error-live', 'error message place that a screen reader is not told about (needs role=alert or aria-live)', errs);
  const small = [...document.querySelectorAll('a[href],button,[role=button],input[type=checkbox],input[type=radio]')].filter(vis).filter((e) => { const r = e.getBoundingClientRect(); if (r.width >= 24 && r.height >= 24) return false; if (e.tagName === 'A' && getComputedStyle(e).display === 'inline') return false; return true; });
  if (small.length) R('target-size', 'tap targets under 24x24 px', small);
  return { gate, report };
};

/* ── colour contrast of every visible text, against the nearest painted background ── */
const SETTLE = async () => { const H = document.documentElement.scrollHeight; for (let y = 0; y < H; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } window.scrollTo(0, 0); await new Promise((r) => setTimeout(r, 300)); for (const a of document.getAnimations()) { try { a.finish(); } catch (e) {} } await new Promise((r) => setTimeout(r, 100)); };
const CONTRAST = () => {
  const { vis, sel, txt } = window.__a11y;
  const parse = (c) => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p[3] == null || isNaN(p[3]) ? 1 : p[3] }; };
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const bgOf = (el) => { /* returns list of candidate opaque backgrounds (several for a gradient), or null when a picture is behind */
    const layers = []; let img = false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage && s.backgroundImage !== 'none') {
        if (/url\(/.test(s.backgroundImage)) { img = true; break; }
        const stops = (s.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(parse).filter(Boolean);
        if (stops.length) { layers.push({ stops }); if (stops.every((c) => c.a === 1)) break; }
      }
      const c = parse(s.backgroundColor);
      if (c && c.a > 0) { layers.push({ stops: [c] }); if (c.a === 1) break; }
    }
    if (img) return null;
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    let bases = [{ r: 255, g: 255, b: 255, a: 1 }];
    if (/dark/.test(scheme) && !/light/.test(scheme)) bases = [{ r: 18, g: 18, b: 18, a: 1 }];
    for (const L of layers.reverse()) { const out = []; for (const b of bases) for (const st of L.stops) out.push(over(st, b)); bases = out.slice(0, 16); }
    return bases;
  };
  const rows = new Map();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!txt(n.nodeValue)) continue;
    const el = n.parentElement; if (!el || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(el.tagName) || !vis(el)) continue;
    if (el.closest('[disabled],[aria-disabled=true]')) continue;
    const s = getComputedStyle(el); let fg = parse(s.color); if (!fg) continue;
    let op = 1; for (let p = el; p && p.nodeType === 1; p = p.parentElement) op *= parseFloat(getComputedStyle(p).opacity);
    if (op < 0.05) continue;
    const bgs = bgOf(el); if (!bgs) continue;
    const px = parseFloat(s.fontSize), bold = +s.fontWeight >= 700;
    const large = px >= 24 || (bold && px >= 18.66);
    let worst = 99, wb = null, wf = null;
    for (const b of bgs) { const f = over({ ...fg, a: fg.a * op }, b); const r = ratio(f, b); if (r < worst) { worst = r; wb = b; wf = f; } }
    const need = large ? 3 : 4.5;
    if (worst + 0.005 >= need) continue;
    const key = hex(wf) + ' on ' + hex(wb) + (large ? ' large' : '');
    const row = rows.get(key) || { fg: hex(wf), bg: hex(wb), ratio: +worst.toFixed(2), need, px: Math.round(px * 10) / 10, weight: s.fontWeight, n: 0, els: [], text: txt(n.nodeValue).slice(0, 40) };
    row.n++; if (row.els.length < 4) { const q = sel(el); if (!row.els.includes(q)) row.els.push(q); } rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.ratio - b.ratio);
};

/* ── keyboard: Tab through the page; every control that takes focus must show it ── */
const PROPS = ['outlineStyle', 'outlineWidth', 'outlineColor', 'outlineOffset', 'boxShadow', 'borderTopColor', 'borderBottomColor', 'borderInlineStartColor', 'borderInlineEndColor', 'borderBottomWidth', 'backgroundColor', 'backgroundImage', 'textDecorationLine', 'color', 'opacity', 'transform', 'filter'];
const SNAP = (PROPS) => { const m = new Map(); const snap = (e) => { const s = getComputedStyle(e); const noOutline = s.outlineStyle === 'none' || parseFloat(s.outlineWidth) === 0; return PROPS.map((p) => (noOutline && /^outline/.test(p) ? '' : s[p])).join('|'); }; /* an outline that is not painted (style none) is no focus mark, whatever its offset or colour */ for (const e of document.querySelectorAll(window.__a11y.FOCUSABLE)) { m.set(e, [snap(e), e.parentElement ? snap(e.parentElement) : '', e.parentElement && e.parentElement.parentElement ? snap(e.parentElement.parentElement) : '']); } window.__a11y.pre = m; window.__a11y.snap = snap; };
const FOCUSED = () => {
  const A = window.__a11y; let e = document.activeElement;
  if (!e || e === document.body || e === document.documentElement) return { end: true };
  while (e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
  const pre = A.pre.get(e); const r = e.getBoundingClientRect();
  const out = { inMain: !!e.closest('main,[role=main]'), sel: A.sel(e), known: !!pre, inView: r.width > 0 && r.height > 0, tag: e.tagName.toLowerCase(), href: e.getAttribute('href') || '', text: A.txt(e.textContent).slice(0, 30) };
  if (pre) {
    const now = [A.snap(e), e.parentElement ? A.snap(e.parentElement) : '', e.parentElement && e.parentElement.parentElement ? A.snap(e.parentElement.parentElement) : ''];
    out.shown = now[0] !== pre[0] || now[1] !== pre[1] || now[2] !== pre[2];
    /* a sibling drawn in place of a hidden native input (switch, check) counts when it changes */
    if (!out.shown && e.nextElementSibling) out.shown = !!e.matches(':focus-visible') && getComputedStyle(e.nextElementSibling).outlineStyle !== 'none';
  }
  if (!e.__seen) { e.__seen = 1; out.first = true; }
  return out;
};
async function keyboard(page, max = 140) {
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
  await page.evaluate(SNAP, PROPS);
  const seen = [], bad = [], hiddenFocus = [];
  let firstLink = null, before = 0, entered = false;
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(FOCUSED);
    if (f.end) { if (i > 0) break; continue; }
    if (!f.first) break;
    if (i === 0 || (!firstLink && seen.length === 0)) firstLink = f;
    seen.push(f.sel);
    if (f.inMain) entered = true; else if (!entered) before++;
    if (f.known && !f.shown) bad.push(f.sel);
    if (!f.inView) hiddenFocus.push(f.sel);
  }
  return { reached: seen.length, beforeMain: entered ? before : 0, bad: [...new Set(bad)], hiddenFocus: [...new Set(hiddenFocus)], first: firstLink };
}

/* ── index.html dialogs: open each one, check name, Escape and that Tab stays inside ── */
async function dialogs(page) {
  const out = [];
  const openers = await page.evaluate(() => [...document.querySelectorAll('[role=dialog],[role=alertdialog],dialog')].map((d) => d.id).filter(Boolean));
  for (const id of openers) {
    const opened = await page.evaluate((id) => { const d = document.getElementById(id); const t = document.querySelector('[data-a11y-open="' + id + '"],[aria-controls="' + id + '"]') || (id === 'order-modal' ? [...document.querySelectorAll('[data-order]')].find((b) => b.getBoundingClientRect().width > 0) : null); if (t) { t.focus(); t.click(); return true; } return false; }, id);
    if (!opened) continue;
    await page.waitForTimeout(450);
    const st = await page.evaluate((id) => { const d = document.getElementById(id); const r = d.getBoundingClientRect(); const s = getComputedStyle(d); return { open: r.width > 0 && s.display !== 'none' && s.visibility !== 'hidden', inside: d.contains(document.activeElement), modal: d.getAttribute('aria-modal') }; }, id);
    if (!st.open) continue;
    const row = { id, problems: [] };
    if (!st.inside) row.problems.push('focus does not move into the dialog when it opens');
    if (st.modal !== 'true') row.problems.push('no aria-modal="true"');
    let escaped = 0;
    for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); if (!(await page.evaluate((id) => document.getElementById(id).contains(document.activeElement), id))) escaped++; }
    if (escaped) row.problems.push('Tab leaves the dialog (' + escaped + ' of 40 presses)');
    await page.keyboard.press('Escape'); await page.waitForTimeout(450);
    const closed = await page.evaluate((id) => { const d = document.getElementById(id); const r = d.getBoundingClientRect(); const s = getComputedStyle(d); return !(r.width > 0 && s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.01); }, id);
    if (!closed) row.problems.push('Escape does not close it');
    out.push(row);
  }
  return out;
}


/* ── rsvp.html, the way a guest uses it: open the envelope with the keyboard, fill, send; and the invitation clip ── */
async function rsvpFlow(p) {
  const bad = [];
  let ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' });
  let page = await open(ctx, { f: p.f, q: p.q }); const errs = []; page.on('pageerror', (e) => errs.push(String(e.message)));
  await page.keyboard.press('Tab');
  if (!(await page.evaluate(() => document.activeElement && document.activeElement.id === 'env'))) bad.push('the envelope is not the first Tab stop');
  await page.keyboard.press('Enter'); await page.waitForTimeout(2400);
  const st = await page.evaluate(() => { const e = document.getElementById('env'); return { role: e.getAttribute('role'), tab: e.getAttribute('tabindex'), focus: document.activeElement && document.activeElement.id }; });
  if (st.role) bad.push('after opening, the envelope still has role=' + st.role + ' (hides the form from a screen reader)');
  if (st.tab != null) bad.push('after opening, the envelope is still a Tab stop');
  if (st.focus !== 'hosts') bad.push('after opening, focus is on "' + st.focus + '", not on the names');
  const tabTo = async (id) => { for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); if (await page.evaluate((id) => document.activeElement && document.activeElement.id === id, id)) return true; } return false; };
  if (await tabTo('name')) await page.keyboard.type('בדיקה');
  if (await tabTo('phone')) await page.keyboard.type('0521234567');
  if ((await page.inputValue('#name')) !== 'בדיקה' || (await page.inputValue('#phone')) !== '0521234567') bad.push('name and phone cannot be filled with Tab + typing');
  await page.keyboard.press('Enter'); await page.waitForTimeout(600);
  if (!(await page.evaluate(() => !document.getElementById('thanks').hidden && document.getElementById('ask').hidden))) bad.push('Enter in the form does not reach the thanks step');
  if (errs.length) bad.push('page error: ' + errs[0]);
  await ctx.close();
  /* the clip: plays by itself, a click or Enter stops it; with reduced motion it waits, with controls */
  const VID = '/assets/guide/board-intro-phone.mp4';
  for (const reduce of [false, true]) {
    ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL', reducedMotion: reduce ? 'reduce' : 'no-preference' });
    API['rsvp-info'] = { ...EVENT, video_url: BASE + VID };
    page = await open(ctx, { f: p.f, q: p.q, prep: 'envelope' }, { wait: 900 });
    API['rsvp-info'] = EVENT;
    const v = await page.evaluate(() => { const v = document.querySelector('#media video'); return v ? { paused: v.paused, controls: v.controls, tab: v.tabIndex, label: v.getAttribute('aria-label'), hidden: document.getElementById('media').hidden } : null; });
    if (!v || v.hidden) { bad.push('clip not drawn (reduce=' + reduce + ')'); await ctx.close(); continue; }
    if (!v.label || v.tab !== 0) bad.push('clip has no name or is not a Tab stop');
    if (reduce) { if (!v.paused || !v.controls) bad.push('reduced motion: the clip should wait with controls (paused=' + v.paused + ', controls=' + v.controls + ')'); }
    else {
      if (v.paused) bad.push('clip does not play by itself (as before)');
      await page.evaluate(() => document.querySelector('#media video').focus()); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
      if (!(await page.evaluate(() => document.querySelector('#media video').paused))) bad.push('Enter on the clip does not stop it');
      await page.locator('#media video').click(); await page.waitForTimeout(300);
      if (await page.evaluate(() => document.querySelector('#media video').paused)) bad.push('a click on the stopped clip does not start it again');
    }
    await ctx.close();
  }
  return bad;
}

/* ── run ── */
function print(r) {
  const g = r.gate.reduce((a, x) => a + x.n, 0), rp = r.report.reduce((a, x) => a + x.n, 0);
  console.log((g ? 'FAIL' : 'pass') + '  ' + r.page.padEnd(22) + ' ' + r.kind.padEnd(6) + ' gate ' + String(g).padStart(3) + '   report ' + String(rp).padStart(4) + '   tab stops ' + (r.reached == null ? '-' : r.reached) + (r.dialogs ? '   dialogs tested: ' + r.dialogs.join(',') : '') + (r.reached === 0 ? '   (no control on this state: little was tested)' : ''));
  for (const x of r.gate) console.log('      ✗ ' + x.id + ': ' + x.msg + (x.n > 1 ? ' ×' + x.n : '') + (x.els && x.els.length ? '  → ' + x.els.join(' , ') : ''));
  if (VERBOSE) for (const x of r.report) { console.log('      · ' + x.id + ': ' + x.msg + ' ×' + x.n + (x.els && x.els.length ? '  → ' + x.els.join(' , ') : '')); for (const c of x.rows || []) console.log('          ' + c.ratio + ':1 (needs ' + c.need + ')  ' + c.fg + ' on ' + c.bg + '  ' + c.px + 'px/' + c.weight + '  ×' + c.n + '  ' + c.els.join(' , ') + '  "' + c.text + '"'); }
}
const results = [];
for (const p of PAGES) {
  const res = { page: p.label || p.f, kind: p.kind, gate: [], report: [] };
  if (!fs.existsSync(ROOT + p.f)) { res.gate.push({ id: 'missing', msg: 'page file does not exist', n: 1, els: [] }); results.push(res); print(res); continue; }
  const src = fs.readFileSync(ROOT + p.f, 'utf8');
  try {
    /* desktop, light: structure + contrast + keyboard */
    let ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', locale: 'he-IL' });
    let page = await open(ctx, p); await page.evaluate(HELPERS);
    const st = await page.evaluate(STATIC); res.gate.push(...st.gate); res.report.push(...st.report);
    await page.evaluate(SETTLE);
    const cl = await page.evaluate(CONTRAST); if (cl.length) res.report.push({ id: 'contrast-light', msg: 'text contrast under AA (light)', n: cl.reduce((a, r) => a + r.n, 0), rows: cl });
    const kb = await keyboard(page);
    res.reached = kb.reached;
    if (kb.bad.length) res.gate.push({ id: 'focus-visible', msg: 'control takes keyboard focus with no visible change', n: kb.bad.length, els: kb.bad.slice(0, 12) });
    if (kb.beforeMain >= 3) {
      const ok = kb.first && kb.first.tag === 'a' && /^#.+/.test(kb.first.href) && await page.evaluate((h) => !!document.getElementById(h.slice(1)), kb.first.href);
      if (!ok) res.gate.push({ id: 'skip-link', msg: '3 or more Tab stops come before the main content and the first one is not a skip link', n: 1, els: kb.first ? [kb.first.sel] : [] });
    }
    if (p.flow === 'rsvp') for (const b of await rsvpFlow(p)) res.gate.push({ id: 'rsvp-flow', msg: b, n: 1, els: [] });
    if (p.dialogs) { const page2 = await open(ctx, p); await page2.evaluate(HELPERS); const dl = await dialogs(page2); res.dialogs = dl.map((d) => d.id); if (!dl.length) res.gate.push({ id: 'dialog', msg: 'no dialog could be opened for the test', n: 1, els: [] }); for (const d of dl) if (d.problems.length) res.gate.push({ id: 'dialog', msg: 'dialog #' + d.id + ': ' + d.problems.join('; '), n: d.problems.length, els: ['#' + d.id] }); await page2.close(); }
    await ctx.close();
    /* dark: contrast only */
    ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', locale: 'he-IL' });
    page = await open(ctx, p); await page.evaluate(HELPERS);
    await page.evaluate(SETTLE);
    const cd = await page.evaluate(CONTRAST); if (cd.length) res.report.push({ id: 'contrast-dark', msg: 'text contrast under AA (dark)', n: cd.reduce((a, r) => a + r.n, 0), rows: cd });
    await ctx.close();
    /* reduced motion: nothing may keep moving for ever */
    ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', locale: 'he-IL' });
    page = await open(ctx, p, { wait: 1200 }); await page.evaluate(HELPERS);
    const moving = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getComputedTiming().iterations === Infinity && a.effect.target && window.__a11y.vis(a.effect.target) && a.effect.getComputedTiming().duration > 50).map((a) => window.__a11y.sel(a.effect.target) + (a.animationName ? ' @' + a.animationName : '')));
    if (moving.length) res.gate.push({ id: 'reduced-motion', msg: 'endless animation still runs with prefers-reduced-motion', n: moving.length, els: [...new Set(moving)].slice(0, 8) });
    await ctx.close();
    /* 320px wide (the width of 400% zoom on a 1280 screen): no sideways scroll */
    ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: 'he-IL' });
    page = await open(ctx, p);
    const sx = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (sx > 2) res.report.push({ id: 'reflow-320', msg: 'horizontal scroll at 320px: ' + sx + 'px', n: 1, els: [] });
    await ctx.close();
  } catch (e) { res.gate.push({ id: 'crash', msg: 'check crashed: ' + String(e.message || e).split('\n')[0], n: 1, els: [] }); }
  /* source checks (markup that only appears with live data) */
  if (/<video[^>]*\sautoplay[^>]*\sloop|<video[^>]*\sloop[^>]*\sautoplay/.test(src) && !/<video[^>]*\scontrols/.test(src) && !/data-a11y-pause/.test(src)) res.gate.push({ id: 'autoplay-src', msg: 'page writes a looping autoplay <video> with no controls and no pause', n: 1, els: [] });
  if (p.kind === 'site' && FOOTER_PAGES.includes(p.f.replace('.html', '')) && !/<footer[\s\S]*href="negishut\.html"[\s\S]*<\/footer>/.test(src)) res.gate.push({ id: 'statement-link', msg: 'footer has no link to the accessibility statement (negishut.html)', n: 1, els: [] });
  if (p.f === 'negishut.html' && /\[להשלמה/.test(src)) res.report.push({ id: 'statement-placeholder', msg: 'negishut.html still has the [להשלמה] placeholder: fill it or remove the line before promote', n: 1, els: ['#a11y-owner'] });
  results.push(res); print(res);
}
await browser.close(); server.close();

const failed = results.filter((r) => r.gate.length).length;
if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(results, null, 1));
if (results.some((r) => r.report.some((x) => x.id === 'statement-placeholder'))) console.log('\nOPEN: negishut.html has a placeholder for the accessibility contact name.');
console.log('\n' + (results.length - failed) + ' of ' + results.length + ' pages pass the gate; ' + failed + ' fail. Report-only findings: ' + results.reduce((a, r) => a + r.report.reduce((b, x) => b + x.n, 0), 0) + (VERBOSE ? '' : ' (run with -v to list them)'));
process.exit(failed ? 1 : 0);
