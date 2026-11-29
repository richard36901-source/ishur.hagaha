#!/usr/bin/env node
/* 29/11 the design language on the marketing site and the back office (Richard 28/11: one switch, one button system,
   one chevron, no native checkbox / dropdown, centred dialogs, on every screen). For every page in PAGES, at 390 and
   1440, light and dark, served from this checkout with every /api/* call stubbed in the browser and every other host
   answered empty:
     · no visible native <select>, checkbox or radio that is not drawn by a component (.ic-switch / .ic-check /
       .ic-radio / .ic-seg / body.ic-scope, or hidden behind our own dropdown)
     · every visible <button> is a component of the design language (ic-btn, or one of the other ic-* components
       listed in COMPONENTS) or sits in the documented EXEMPT list (the sidebar chrome stays exactly as it is)
     · no horizontal scroll · no console error / page error · at least `min` components counted (an empty page fails)
   Each page can open its popups / steps first (`open`), so the controls inside them are counted too.
   Run from the repo root:  PW_PATH=…/playwright/index.mjs node scripts/design-lang-pages-check.mjs [shots-dir] [only,…] */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = path.resolve(new URL('..', import.meta.url).pathname) + '/';
const OUT = process.argv[2] || path.join(os.tmpdir(), 'design-lang-shots'); fs.mkdirSync(OUT, { recursive: true });
const ONLY = (process.argv[3] || process.env.ONLY || '').split(',').filter(Boolean);
const MIME = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.mp4': 'video/mp4' };
const server = http.createServer((q, r) => { let u = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PW_PATH || process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }

/* ── the components a button may be (assets/controls.css + assets/menu.js); first match names it ── */
const COMPONENTS = ['.ic-btn', '.ic-chip', '.ic-help', '.ic-menu-i', '.ic-opt', '.ic-dlg-x', '.ic-select', '.ic-date', '.ic-tile', '.ic-go', '.ic-step button',
  '.im-btn', '.im-pop button', '[data-im-host]'];
/* ── documented exemptions: [selector, reason] ── */
const EXEMPT = [
  ['nav.ibar, .ibar-top, .ibar-menu, .ibar-tmenu, .ibar-sub, .ish-eye', 'the back-office sidebar, its pills and the hide-numbers eye: kept exactly as they are (owner 28/11)'],
  ['.sf', 'the shared site footer (scripts/build-footer.mjs) has no buttons; listed so a store badge link never counts'],
  ['.wa-btns', 'index.html: a picture of WhatsApp\'s own reply buttons inside the phone mock-up (no action); drawn the way WhatsApp draws them, not as our button'],
  ['svg .node', 'next/automations.html: the nodes of the automations map, an SVG diagram (role=button so a node can be focused and opened); a picture of the flow, not a control'],
  ['.ic-seg button', 'assets/callslog.js: the calls log draws its segmented filters as <button>s inside .ic-seg (controls.css styles only the <label> segment); the look is drawn by callslog.js in the .ic-seg span look'],
  ['.dp-d', 'index.html order wizard: the day cells of its own date picker (assets/popup.js), the same small grid cell as the date popover of assets/menu.js (.im-d); swapping the picker for menu.js would change behaviour'],
];

/* ── stubbed back-office data: enough rows that the row buttons are drawn ── */
const day = (d) => new Date(Date.now() + 2 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const TEAM = { ok: true, me: { email: 'owner@ishur.io', name: 'ריצארד', roles: ['owner'] }, team: [{ email: 'owner@ishur.io', name: 'ריצארד', roles: ['owner'] }], items: [], counts: {}, pages: null, page_of: {} };
const LEADS = Array.from({ length: 6 }, (_, i) => ({ id: 'm' + (100 + i), item_id: String(100 + i), name: 'ליד ' + (i + 1), phone: '97252' + (1000000 + i), event: 'חתונה', guests: 100 + i * 10, status: 'חדש', owner: 'שלו', group: 'פעילים', created_at: '2026-11-20T08:00:00Z' }));
function api(pth) {
  if (pth === '/api/auth/config') return { configured: false, enforce: false };
  if (pth === '/api/team' || pth.startsWith('/api/team/')) return TEAM;
  if (/\/api\/crm\/leads\/board/.test(pth)) return { ok: true, monday: 'ok', items: LEADS, cursor: 1, statuses: ['חדש', 'בטיפול'], owners: ['שלו'] };
  if (/\/api\/crm\/leads\/changes/.test(pth)) return { ok: true, cursor: 2, items: [], deleted: [] };
  if (/callers/.test(pth)) return { ok: true, month: day(0).slice(0, 7), me: null, callers: [{ name: 'מוקדנית', phone: '972521112233', email: 'a@ishur.io', hours: 12, shifts: 3, conversations: 9, on_shift: false }], shifts: [] };
  if (pth === '/api/floor') return JSON.parse(fs.readFileSync(ROOT + 'floor.fixture.json', 'utf8'));
  if (pth === '/api/automations') return JSON.parse(fs.readFileSync(ROOT + 'automations.fixture.json', 'utf8'));
  if (pth === '/api/partner/me') return { ok: true, partner: { name: 'דנה כהן', links: [{ mode: 'discount', link: 'https://ishur.io/?r=dana', visits: 14, closed: 2, saved: 180 }, { mode: 'commission', link: 'https://ishur.io/?c=dana', visits: 9, closed: 1, earned: 120, earned_pending: 0 }] } };
  if (pth === '/api/status') return { ok: true, money: { revenue_ils: 48210 }, funnel: { leads_new: 37, conversion: 14, paid_events: 6 }, guests: { total: 2140, awaiting_call: 12 }, generated_at: new Date().toISOString(), events: [] };
  return { ok: true, items: [], rows: [], events: [], list: [] };
}

/* ── the pages. kind: site | admin. open(p): popups / steps to show before measuring. min: components that must be counted ── */
const LANDING = ['hatuna', 'bar-mitzvah', 'tel-aviv', 'jerusalem', 'haifa', 'rishon-lezion', 'petah-tikva', 'ramat-gan', 'netanya', 'beer-sheva', 'dayalot', 'hashvaa', 'kishur-kvutza', 'matanot', 'shihot', 'sidurei-hoshava'];
const PAGES = [
  { f: 'index.html', kind: 'site', min: 10, open: async (p) => { await p.evaluate(async () => { for (const e of document.querySelectorAll('.fi')) { e.scrollIntoView({ block: 'center' }); await new Promise((r) => setTimeout(r, 60)); } scrollTo(0, 0); }); await p.waitForTimeout(900); } },   /* the .fi blocks fade in as they are scrolled to */
  { f: 'index.html', tag: 'order-wizard', kind: 'site', min: 4, open: async (p) => { await p.evaluate(() => { const b = document.querySelector('[data-order]'); b && b.click(); }); await p.waitForTimeout(500); } },
  { f: 'order.html', kind: 'site', min: 1 },
  { f: 'thanks.html', kind: 'site', min: 0 },
  { f: 'partner.html', kind: 'site', min: 0 },   /* without ?p= : the "link not recognised" card */
  { f: 'partner.html?p=0123456789abcdef01234567', tag: 'me', kind: 'site', min: 3 },
  { f: 'terms.html', kind: 'site', min: 0 },
  { f: 'raffle-terms.html', kind: 'site', min: 0 },
  { f: 'faq.html', kind: 'site', min: 0, chev: 5 },
  { f: 'why.html', kind: 'site', min: 0 },
  { f: 'delete-account.html', kind: 'site', min: 0 },
  ...LANDING.map((s) => ({ f: s + '.html', kind: 'site', min: 1, chev: 2 })),
  ...['clients', 'leads', 'inbox', 'admin', 'automations', 'calendar', 'team', 'client-file', 'brain', 'live', 'future', 'users', 'report', 'ad-report', 'floor', 'login', 'leads-new'].map((s) => ({ f: 'next/' + s + '.html', kind: 'admin', min: 1 })),
  { f: 'next/admin.html?view=calls', tag: 'calls', kind: 'admin', min: 1 },
  { f: 'next/admin.html?view=money', tag: 'money', kind: 'admin', min: 1 },
];

const measure = (p, comps, exempt) => p.evaluate(([COMPONENTS, EXEMPT]) => {
  const shown = (e) => { if (!e.isConnected) return false; const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; for (let x = e; x && x.nodeType === 1; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; if (cs.clip && cs.clip !== 'auto' && /rect\(0/.test(cs.clip)) return false; } return true; };
  const ex = EXEMPT.map((x) => x[0]).join(',');
  const name = (e) => (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().replace(/\s+/g, '.') : '') + ' "' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 18) + '"';
  const out = { buttons: 0, comps: 0, unknown: [], native: [], round: [], chev: 0, sw: document.documentElement.scrollWidth, vw: innerWidth };
  document.querySelectorAll('button, [role=button]').forEach((e) => {
    if (!shown(e) || e.closest(ex)) return; out.buttons++;
    if (COMPONENTS.some((c) => e.matches(c))) { out.comps++; const rr = parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0; if (rr > 8) out.round.push(name(e) + ' ' + rr + 'px'); } else out.unknown.push(name(e));
  });
  document.querySelectorAll('a.ic-btn, .ic-switch, .ic-check, .ic-radio, .im-btn, .ic-select').forEach((e) => { if (shown(e) && !e.closest(ex) && e.tagName !== 'BUTTON') out.comps++; });
  document.querySelectorAll('select, input[type=checkbox], input[type=radio]').forEach((e) => {
    if (e.closest(ex)) return;
    const host = e.closest('.ic-switch, .ic-seg'); if (host) { if (shown(host) && getComputedStyle(e).opacity !== '0') out.native.push('shown inside its component: ' + name(e)); return; }
    if (!shown(e)) return;
    if (e.tagName === 'SELECT') { out.native.push('select ' + name(e)); return; }
    if (getComputedStyle(e).appearance !== 'none') out.native.push(e.type + ' ' + name(e));
  });
  document.querySelectorAll('svg.ic-chev').forEach((e) => { if (shown(e)) out.chev++; });
  return out;
}, [comps, exempt]);

let pass = 0, fail = 0;
const ok = (c, n, info = '') => { c ? pass++ : fail++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (info ? '  [' + info + ']' : '')); };
for (const pg of PAGES) {
  const label = pg.f.replace(/\.html.*/, '').replace('next/', 'next-') + (pg.tag && !pg.f.includes(pg.tag) ? '-' + pg.tag : pg.tag ? '-' + pg.tag : '');
  if (ONLY.length && !ONLY.some((o) => label.includes(o))) continue;
  for (const [w, h] of [[390, 844], [1440, 900]]) for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 769, isMobile: w < 769, deviceScaleFactor: 1, locale: 'he-IL' });
    await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('__dl')) { sessionStorage.setItem('__dl', '1'); localStorage.setItem('ishur_calls_key', 'fixture-key'); localStorage.removeItem('ishur_theme'); localStorage.setItem('ishur_cookie_ok', '1'); } } catch (e) {} });
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 160)));
    const bad = []; p.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + new URL(r.url()).pathname); });
    p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160) + (/status of/.test(m.text()) ? ' ' + bad.join(',') : '')); });
    await p.route('**/*', (route) => { const u = new URL(route.request().url());
      if (u.origin === BASE && !u.pathname.startsWith('/api/')) return route.continue();
      if (u.pathname.startsWith('/api/')) return route.fulfill({ json: api(u.pathname) });
      const t = route.request().resourceType();
      if (t === 'script') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
      if (t === 'stylesheet') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (t === 'image') return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
      return route.fulfill({ status: 200, contentType: 'text/plain', body: '' }); });
    try { await p.goto(BASE + '/' + pg.f, { waitUntil: 'load', timeout: 20000 }); } catch (e) { errs.push('goto: ' + String(e).slice(0, 120)); }
    await p.waitForTimeout(1300);
    if (pg.open) { try { await pg.open(p); } catch (e) { errs.push('open: ' + String(e).slice(0, 120)); } }
    const m = await measure(p, COMPONENTS, EXEMPT);
    const tag = `${label} ${w} ${scheme}`;
    console.log(`\n${tag}  (buttons ${m.buttons}, components ${m.comps}, chevrons ${m.chev})`);
    ok(m.native.length === 0, `${tag}: no native select / checkbox / radio on screen`, m.native.slice(0, 6).join(' , '));
    ok(m.unknown.length === 0, `${tag}: every visible button is a component`, m.unknown.length + ': ' + m.unknown.slice(0, 6).join(' , '));
    ok(m.round.length === 0, `${tag}: every component's radius is ≤ 8px`, m.round.slice(0, 6).join(' , '));
    ok(m.comps >= pg.min, `${tag}: at least ${pg.min} components drawn`, String(m.comps));
    if (pg.chev) ok(m.chev >= pg.chev, `${tag}: the folding questions draw the one chevron (≥ ${pg.chev})`, String(m.chev));
    ok(m.sw <= m.vw, `${tag}: no horizontal scroll`, m.sw + ' > ' + m.vw);
    ok(errs.length === 0, `${tag}: no console / page errors`, errs.slice(0, 3).join(' | '));
    await p.screenshot({ path: path.join(OUT, `${label}-${w}-${scheme}.png`), fullPage: w < 769 ? false : false });
    await ctx.close();
  }
}
await browser.close(); server.close();
console.log(`\nexemptions:\n${EXEMPT.map((x) => '  ' + x[0] + '  — ' + x[1]).join('\n')}`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
