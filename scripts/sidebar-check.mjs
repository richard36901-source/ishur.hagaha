#!/usr/bin/env node
/* 28/11 the back-office sidebar (next/assets/adminbar.js): the five sections in a rail on the right (collapsible),
   the section's parts as pills on top of the content, a bottom tab bar on a phone, the "hide numbers" eye in the top corner.
   Serves this checkout on 127.0.0.1, stubs every /api/* call in the browser, blocks every other host.
   Run from the repo root:  PLAYWRIGHT_PATH=…/playwright/index.mjs node scripts/sidebar-check.mjs <shots-dir> */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
const ROOT = process.cwd(); const OUT = process.argv[2] || '.';
fs.mkdirSync(OUT, { recursive: true });
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || 'playwright');
let b; try { b = await chromium.launch(); } catch (e) { b = await chromium.launch({ channel: 'chrome' }); }
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };

const STATUS = { ok: true, money: { revenue_ils: 48210 }, funnel: { leads_new: 37, conversion: 14, paid_events: 6 }, guests: { total: 2140, awaiting_call: 12 }, generated_at: new Date().toISOString(), events: [] };
const LEADS = Array.from({ length: 12 }, (_, i) => ({ id: 'm' + (100 + i), item_id: String(100 + i), name: 'ליד ' + (i + 1), phone: '97252' + (1000000 + i), event: 'חתונה', guests: 100 + i * 10, status: 'חדש', owner: 'שלו', group: 'פעילים', created_at: '2026-11-20T08:00:00Z' }));
/* limited user: may open the leads page only */
const TEAM = { ok: true, me: { email: 'agent@ishur.io', name: 'סוכנת', roles: ['sales'] }, team: [], items: [], counts: {}, pages: ['leads'], page_of: { 'leads.html': 'leads', 'admin.html': 'data', 'calendar.html': 'host', 'clients.html': 'clients', 'team.html': 'team' } };

async function open(file, w, h, scheme, opts = {}) {
  const ctx = opts.ctx || await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, hasTouch: w < 769, isMobile: w < 769, deviceScaleFactor: 1, locale: 'he-IL' });
  if (!opts.ctx) await ctx.addInitScript(([key, col]) => { try { if (!sessionStorage.getItem('__init')) { sessionStorage.setItem('__init', '1'); localStorage.setItem('ishur_calls_key', key); localStorage.removeItem('ishur_theme'); if (col) localStorage.setItem('ishur_sb_collapsed', '1'); else localStorage.removeItem('ishur_sb_collapsed'); } } catch (e) {} }, [opts.key || 'fixture-key', !!opts.collapsed]);
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === BASE) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const pth = u.pathname;
    if (pth === '/api/status') return route.fulfill({ json: STATUS });
    if (pth === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    if (pth === '/api/team') return route.fulfill({ json: TEAM });
    if (/\/api\/crm\/leads\/board/.test(pth)) return route.fulfill({ json: { ok: true, monday: 'ok', items: LEADS, cursor: 1, statuses: ['חדש'], owners: ['שלו'] } });
    if (/\/api\/crm\/leads\/changes/.test(pth)) return route.fulfill({ json: { ok: true, cursor: 2, items: [], deleted: [] } });
    return route.fulfill({ json: { ok: true } }); });
  await p.goto(BASE + '/next/' + file); await p.waitForTimeout(1500);
  return { ctx, p, errs };
}

const geo = (p) => p.evaluate(() => {
  const r = (el) => { if (!el) return null; const x = el.getBoundingClientRect(); return { x: x.x, y: x.y, w: x.width, h: x.height, r: x.right, b: x.bottom }; };
  const nav = document.querySelector('nav.ibar'), top = document.querySelector('.ibar-top'), sub = document.querySelector('.ibar-sub');
  const secs = [...document.querySelectorAll('.ibar-in > a:not(.ibar-brand)')];
  /* the first visible content block after the strip */
  const content = [...document.body.children].find((el) => !el.matches('nav.ibar,.ibar-top,.ibar-menu,.ibar-tmenu,script,style,.ish-eye,.tp,.tp-tab,.tp-gate,[hidden]') && el.getBoundingClientRect().height > 20 && getComputedStyle(el).position !== 'fixed');
  return { vw: innerWidth, sw: document.documentElement.scrollWidth, nav: r(nav), top: r(top), sub: r(sub), content: r(content), contentTag: content && (content.tagName + '#' + content.id + '.' + content.className),
    secs: secs.map((a) => ({ t: a.querySelector('.lf').textContent, on: a.classList.contains('on') && a.getAttribute('aria-current') === 'page', h: a.getBoundingClientRect().height, w: a.getBoundingClientRect().width })),
    pills: [...document.querySelectorAll('.ibar-sub a')].map((a) => a.textContent), pillOn: (document.querySelector('.ibar-sub a.on') || {}).textContent || '',
    collapsed: document.documentElement.classList.contains('ibar-c'), labelShown: secs[0] ? getComputedStyle(secs[0].querySelector('.lf')).display !== 'none' : null,
    eye: r(document.getElementById('ishPrivBtn')), eyeInCorner: !!document.querySelector('.ibar-corner #ishPrivBtn'), maxRadius: Math.max(0, ...[...document.querySelectorAll('nav.ibar *, .ibar-top, .ibar-top *')].map((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0).filter((v) => v < 50)) };
});

const SECS = ['נתונים', 'מכירות', 'לקוחות', 'שליחות ושיחות', 'דיילות'];
const CASES = [{ f: 'admin.html', act: 'נתונים', pills: ['סקירה', 'כספים · רווח והפסד', 'קמפיינים', 'דוח מודעות מלא', 'דוח תקופתי'], pill: 'סקירה' },
  { f: 'leads.html', act: 'מכירות', pills: ['לידים', 'קישורים', 'הפניות ושגרירים', 'מוקד'], pill: 'לידים' }];

for (const c of CASES) for (const scheme of ['light', 'dark']) {
  const tag = c.f.replace('.html', '');
  /* desktop expanded */
  for (const collapsed of [false, true]) {
    const { ctx, p, errs } = await open(c.f, 1440, 900, scheme, { collapsed });
    const g = await geo(p); const L = `${tag} 1440 ${collapsed ? 'collapsed' : 'expanded'} ${scheme}`;
    await p.screenshot({ path: path.join(OUT, `${tag}-1440-${collapsed ? 'collapsed' : 'expanded'}-${scheme}.png`) });
    ok(`${L}: 5 sections in the sidebar`, g.secs.map((s) => s.t).join('|') === SECS.join('|'), g.secs.map((s) => s.t).join('|'));
    ok(`${L}: only "${c.act}" is marked active`, g.secs.filter((s) => s.on).map((s) => s.t).join() === c.act);
    ok(`${L}: sidebar on the right, full height`, g.nav && Math.abs(g.nav.r - g.vw) < 1 && g.nav.y === 0 && g.nav.h >= 899, JSON.stringify(g.nav));
    ok(`${L}: sidebar width ${collapsed ? '64' : '224'}, labels ${collapsed ? 'hidden' : 'shown'}`, g.nav.w === (collapsed ? 64 : 224) && g.labelShown === !collapsed && g.collapsed === collapsed, g.nav.w + ' ' + g.labelShown);
    ok(`${L}: section targets ≥ 44px`, g.secs.every((s) => s.h >= 44 && s.w >= 44), JSON.stringify(g.secs.map((s) => [s.w, s.h])));
    ok(`${L}: pill row = this section's parts, current one on`, g.pills.join('|') === c.pills.join('|') && g.pillOn === c.pill, g.pills.join('|') + ' / ' + g.pillOn);
    ok(`${L}: pill row at the top of the content`, g.top && g.top.y === 0 && g.sub.y >= 0 && g.sub.b <= 60 && g.top.r <= g.nav.x + 1, JSON.stringify(g.top));
    ok(`${L}: content starts below the pills and left of the sidebar`, g.content && g.content.y >= g.top.b - 1 && g.content.r <= g.nav.x + 1 && g.top.r <= g.nav.x + 1, g.contentTag + ' ' + JSON.stringify(g.content));
    ok(`${L}: no horizontal scroll`, g.sw <= g.vw, 'scrollWidth=' + g.sw);
    ok(`${L}: no corner radius above 8px in the bar`, g.maxRadius <= 8, String(g.maxRadius));
    if (c.f === 'admin.html') {
      ok(`${L}: eye button in the top corner`, g.eyeInCorner && g.eye.y < g.top.b && g.eye.x < g.top.x + g.top.w / 2, JSON.stringify(g.eye));
      ok(`${L}: eye button frameless, icon only (no text)`, await p.$eval('#ishPrivBtn', (e) => e.textContent.trim() === '' && !!e.querySelector('svg') && getComputedStyle(e).borderTopColor === 'rgba(0, 0, 0, 0)' && !!e.getAttribute('aria-label')));
      const blur = await p.evaluate(() => ({ kpi: getComputedStyle(document.getElementById('k-rev')).filter, kpiText: document.getElementById('k-rev').textContent,
        charts: [...document.querySelectorAll('#main canvas, #main svg')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => getComputedStyle(e).filter + '|' + getComputedStyle(e.parentElement).filter),
        label: getComputedStyle(document.querySelector('#main h2, #main h3') || document.body).filter }));
      ok(`${L}: numbers hidden on entry`, /blur/.test(blur.kpi), blur.kpiText + ' ' + blur.kpi);
      ok(`${L}: charts and headings not blurred`, blur.charts.every((x) => !/blur/.test(x)) && !/blur/.test(blur.label), blur.charts.length + ' charts ' + JSON.stringify(blur.charts.slice(0, 3)));
      if (!collapsed) {
        await p.click('#ishPrivBtn'); await p.waitForTimeout(250);
        const after = await p.$eval('#k-rev', (e) => getComputedStyle(e).filter);
        ok(`${L}: eye reveals the numbers`, !/blur/.test(after), after);
        await p.screenshot({ path: path.join(OUT, `${tag}-1440-expanded-${scheme}-revealed.png`) });
        await p.reload(); await p.waitForTimeout(1200);
        ok(`${L}: revealed stays for this tab`, !/blur/.test(await p.$eval('#k-rev', (e) => getComputedStyle(e).filter)));
        const p2 = await ctx.newPage(); await p2.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.origin === BASE) return r.continue(); if (u.pathname === '/api/status') return r.fulfill({ json: STATUS }); return u.pathname.startsWith('/api/') ? r.fulfill({ json: { ok: true } }) : r.abort(); });
        await p2.goto(BASE + '/next/admin.html'); await p2.waitForTimeout(1200);
        ok(`${L}: a new tab starts hidden again`, /blur/.test(await p2.$eval('#k-rev', (e) => getComputedStyle(e).filter)));
        await p2.close();
      }
    }
    if (!collapsed) {
      /* collapse from the button, survives a reload */
      if (c.f === 'admin.html') { await p.evaluate(() => sessionStorage.removeItem('ish_priv_show')); }
      await p.click('.ibar-col'); await p.waitForTimeout(300);
      const g2 = await geo(p);
      ok(`${L}: the collapse button narrows the rail and the content follows`, g2.nav.w === 64 && g2.top.r <= g2.nav.x + 1 && g2.top.w > g.top.w, g2.nav.w + ' top ' + g2.top.w);
      await p.reload(); await p.waitForTimeout(1200);
      ok(`${L}: collapsed state survives a reload`, (await geo(p)).nav.w === 64);
      await p.click('.ibar-col'); await p.waitForTimeout(250);
      ok(`${L}: expands back`, (await geo(p)).nav.w === 224);
      /* ☰ corner menu still opens */
      await p.click('.ibar-corner button[aria-label="שליטה וכלים"]'); await p.waitForTimeout(150);
      const tm = await p.$eval('.ibar-tmenu', (e) => { const r = e.getBoundingClientRect(); return { on: e.classList.contains('on'), x: r.x, r: r.right, n: e.querySelectorAll('a').length }; });
      ok(`${L}: ☰ opens the system pages + tools, on screen`, tm.on && tm.n > 20 && tm.x >= 0 && tm.r <= 1440, JSON.stringify(tm));
    }
    ok(`${L}: no script errors`, errs.length === 0, errs.join(' | ').slice(0, 300));
    await ctx.close();
  }
  /* phone */
  {
    const { ctx, p, errs } = await open(c.f, 390, 844, scheme);
    const g = await geo(p); const L = `${tag} 390 ${scheme}`;
    await p.screenshot({ path: path.join(OUT, `${tag}-390-${scheme}.png`) });
    ok(`${L}: bottom tab bar with the 5 sections`, g.secs.length === 5 && g.nav.b >= 843 && g.nav.y > 700 && g.nav.w === 390, JSON.stringify(g.nav));
    ok(`${L}: only "${c.act}" active`, g.secs.filter((s) => s.on).map((s) => s.t).join() === c.act);
    ok(`${L}: tabs ≥ 44px`, g.secs.every((s) => s.h >= 44 && s.w >= 44), JSON.stringify(g.secs.map((s) => [Math.round(s.w), s.h])));
    ok(`${L}: pills on top`, g.sub && g.top.y === 0 && g.top.b <= 60 && g.pills.join('|') === c.pills.join('|'), JSON.stringify(g.top));
    ok(`${L}: no horizontal scroll`, g.sw <= 390, 'scrollWidth=' + g.sw);
    const pad = await p.evaluate(() => [parseFloat(getComputedStyle(document.body).paddingTop), parseFloat(getComputedStyle(document.body).paddingBottom), parseFloat(getComputedStyle(document.body).paddingRight)]);
    ok(`${L}: content clear of both bars, no sidebar offset`, pad[0] >= 54 && pad[1] >= 58 && pad[2] < 40, JSON.stringify(pad));
    if (c.f === 'admin.html') ok(`${L}: eye visible in the top strip`, g.eyeInCorner && g.eye && g.eye.w >= 44 && g.eye.y < g.top.b && g.eye.x >= 0, JSON.stringify(g.eye));
    ok(`${L}: no script errors`, errs.length === 0, errs.join(' | ').slice(0, 300));
    await ctx.close();
  }
}

/* in-between widths: no sideways scroll */
for (const w of [700, 768, 769, 1024]) {
  const { ctx, p } = await open('leads.html', w, 900, 'light'); const g = await geo(p);
  ok(`leads ${w}: no horizontal scroll, ${w <= 768 ? 'tab bar' : 'sidebar'}`, g.sw <= w && (w <= 768 ? g.nav.y > 700 : g.nav.h >= 899), 'sw=' + g.sw + ' ' + JSON.stringify(g.nav));
  await ctx.close();
}

/* role filter: a limited Google user (us. session) — links to pages they may not open are hidden in the rail, the pills, the tab bar */
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const { ctx, p, errs } = await open('leads.html', w, h, 'light', { key: 'us.test-session' });
  await p.waitForTimeout(800);
  const vis = await p.evaluate(() => { const v = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).display !== 'none' : null; };
    return { cal: v('nav.ibar a[href="calendar.html"]'), admin: v('nav.ibar a[href="admin.html?view=week"]'), leads: v('nav.ibar a[href="leads.html"]'), pillTeam: v('.ibar-sub a[href="team.html"]'), pillLeads: v('.ibar-sub a[href="leads.html"]'), tm: v('.ibar-tmenu a[href="admin.html?view=ctl"]') === null ? null : document.querySelector('.ibar-tmenu a[href="admin.html?view=ctl"]') && getComputedStyle(document.querySelector('.ibar-tmenu a[href="admin.html?view=ctl"]')).display }; });
  ok(`roles ${w}: sidebar/tab link to a page not allowed is hidden`, vis.cal === false, JSON.stringify(vis));
  ok(`roles ${w}: a pill to a page not allowed is hidden, allowed ones stay`, vis.pillTeam === false && vis.pillLeads === true && vis.leads === true, JSON.stringify(vis));
  /* 22/12 Richard: "תסריטי שיחה" left the sales row for the ניהול chooser; a limited user has no link to it */
  ok(`roles ${w}: a limited user has no "תסריטי שיחה" link in the bar`, await p.evaluate(() => [...document.querySelectorAll('nav.ibar a, .ibar-sub a, .ibar-menu a')].filter((a) => a.getClientRects().length && /תסריטי שיחה/.test(a.textContent)).length) === 0);
  if (w === 1440) await p.screenshot({ path: path.join(OUT, 'leads-1440-limited-user.png') });
  ok(`roles ${w}: no script errors`, errs.length === 0, errs.join(' | ').slice(0, 300));
  await ctx.close();
}

/* 22/12 Richard: for an admin "תסריטי שיחה" is in the ניהול chooser row */
{ const { ctx, p } = await open('admin.html?view=ctl', 1440, 900, 'light');
  const pills = await p.$$eval('.ibar-sub a', (as) => as.filter((a) => a.getClientRects().length).map((a) => a.textContent.trim()));
  ok('admin: the ניהול chooser lists "תסריטי שיחה"', pills.includes('תסריטי שיחה') && (await p.$eval('.ibar-sub', (e) => e.getAttribute('aria-label'))) === 'ניהול', pills.join('|')); await ctx.close(); }

/* embed=1: no bar at all */
{ const { ctx, p } = await open('admin.html?embed=1', 1440, 900, 'light');
  const e = await p.evaluate(() => ({ nav: !!document.querySelector('nav.ibar'), top: !!document.querySelector('.ibar-top'), pad: getComputedStyle(document.body).paddingRight }));
  ok('embed=1: no sidebar, no strip, no offset', !e.nav && !e.top && parseFloat(e.pad) === 0, JSON.stringify(e)); await ctx.close(); }

/* print: the bar and its offset are gone */
{ const { ctx, p } = await open('report.html', 1440, 900, 'light'); await p.emulateMedia({ media: 'print' }); await p.waitForTimeout(400);   /* past the .15s filter transition */
  const e = await p.evaluate(() => ({ nav: getComputedStyle(document.querySelector('nav.ibar')).display, top: getComputedStyle(document.querySelector('.ibar-top')).display, pad: getComputedStyle(document.body).paddingRight, blur: [...document.querySelectorAll('.ish-num')].some((x) => /blur/.test(getComputedStyle(x).filter)) }));
  ok('print: sidebar + strip hidden, no right offset, numbers not blurred on paper', e.nav === 'none' && e.top === 'none' && parseFloat(e.pad) === 0 && !e.blur, JSON.stringify(e)); await ctx.close(); }

await b.close(); server.close();
const pass = res.filter(Boolean).length; console.log(`\n${pass}/${res.length} passed`); process.exit(pass === res.length ? 0 : 1);
