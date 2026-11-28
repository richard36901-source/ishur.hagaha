#!/usr/bin/env node
/* board-speed: the real size of every board section at 390 and 1440, for assets/skeleton.css (a skeleton only removes
   layout shift when it is exactly as tall as what replaces it).
     PW_PATH=…/playwright/index.mjs node scripts/board-speed/sizes.mjs <checkout dir> <screenshot prefix>  > sizes.json
   Run it again whenever a section's layout changes and copy the heights into the table at the top of skeleton.css. */
import http from 'node:http'; import { readFileSync, existsSync, statSync } from 'node:fs'; import { join, extname } from 'node:path';
import { statusFixture, TOKEN } from './fixture.mjs';
const ROOT = process.argv[2]; const { chromium } = await import(process.env.PW_PATH);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => { const f = join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); if (!existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f)); });
await new Promise(r => server.listen(0, r)); const BASE = 'http://localhost:' + server.address().port;
const b = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE fonts.googleapis.com, EXCLUDE fonts.gstatic.com'] });
const out = {};
for (const [name, vp] of [['390', { width: 390, height: 844 }], ['1440', { width: 1440, height: 900 }]]) {
  const c = await b.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: name === '390', hasTouch: name === '390', locale: 'he-IL' });
  await c.addInitScript(([B]) => { try { localStorage.setItem('ishur_tour_dashboard', '1'); localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'essential', until: Date.now() + 864e5 })); } catch (e) {} const f0 = fetch; window.fetch = function (u) { const s = String(u && u.url || u); if (/\/api\//.test(s) && !/localhost/.test(s)) return Promise.resolve(new Response(/api\/status(\?|$)/.test(s) ? B : (/\/api\/consent/.test(s) ? '{"ok":true}' : '{"ok":false}'), { status: 200 })); return f0.apply(this, arguments); }; }, [JSON.stringify(statusFixture(195))]);
  const p = await c.newPage(); await p.goto(BASE + '/dashboard.html?t=' + TOKEN, { waitUntil: 'load' }); await p.waitForSelector('#rows > *'); await p.waitForTimeout(2500);
  out[name] = await p.evaluate(() => { const r = e => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; }; const q = s => document.querySelector(s);
    const vis = e => e && !e.hidden && e.getClientRects().length > 0;
    const main = q('#main'), hdr = q('header.top');
    const secs = [...document.querySelectorAll('#main > *')].filter(vis).map(e => ({ id: e.id || e.className, tag: e.tagName.toLowerCase(), sec: e.getAttribute('data-section') || e.getAttribute('data-sec') || '', wh: r(e), top: Math.round(e.getBoundingClientRect().top + scrollY), closed: e.classList.contains('closed') || e.getAttribute('data-open') === 'false' }));
    const kp = [...document.querySelectorAll('#kpis > *')]; const rows = [...document.querySelectorAll('#rows > *')];
    const cs = getComputedStyle(q('#statusCard')); const ks = q('#kpis') ? getComputedStyle(q('#kpis')) : {};
    return { header: r(hdr), mainW: r(main)[0], wrapPad: getComputedStyle(main).paddingInline, card: { pad: cs.padding, radius: cs.borderRadius, mb: cs.marginBottom, border: cs.border }, cardH: q('#statusCard .card-h') ? r(q('#statusCard .card-h')) : null,
      kpis: { n: kp.length, grid: ks.gridTemplateColumns, gap: ks.gap, tile: kp[0] ? r(kp[0]) : null, box: q('#kpis') ? r(q('#kpis')) : null }, prog: vis(q('#prog')) ? r(q('#prog')) : null,
      guests: { filters: q('#filters') ? r(q('#filters')) : null, search: q('.gsearch-w') ? r(q('.gsearch-w')) : null, sum: q('#listSum') ? r(q('#listSum')) : null, rowsH: q('.rows-h') ? r(q('.rows-h')) : null, rowN: rows.length, row: rows[0] ? r(rows[0]) : null, row2: rows[1] ? r(rows[1]) : null, rowsBox: r(q('#rows')), rowsOverflow: getComputedStyle(q('#rows')).overflowY + ' ' + getComputedStyle(q('#rows')).maxHeight },
      sends: { n: document.querySelectorAll('#sendsCard .send, #sendsCard [data-key]').length }, title: r(q('#title')), sections: secs }; });
  await p.screenshot({ path: process.argv[3] + '-' + name + '.png', fullPage: false }); await c.close();
}
await b.close(); server.close(); console.log(JSON.stringify(out));
