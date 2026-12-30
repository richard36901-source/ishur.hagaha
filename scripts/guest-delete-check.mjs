// node scripts/guest-delete-check.mjs   (PW_PATH=…/playwright/index.mjs to point at another Playwright)
// 30/12/2026 guest-delete: the client board (dashboard.html) in a real browser, at 390x844 and 1440x900, light and dark.
// Every /api/ call is answered here. POST /api/guest-delete is answered by the REAL route (worker/guest-delete.js) over
// an in-memory sheet and KV, so the page and the route are checked together. Nothing leaves the machine.
//   · the "מחוקים" chip is not there while nothing is deleted
//   · ⋯ → "מחיקה" is the last line of the menu, in red text → confirm sheet → the row leaves → undo toast → the row is back
//   · delete again → the row is under "מחוקים" with who and when → "שחזור" puts it back
//   · a guest the team deleted says so; one who answered afterwards carries "ענה אחרי המחיקה"
//   · touch targets ≥ 44px, no sideways scroll, no page errors; with the switch off there is no "מחיקה"
// Screenshots (fake names only) go to $SHOTS, each file ends with -TEST.png.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const PW = process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const SHOTS = process.env.SHOTS || path.join(os.homedir(), 'WA AUTOSCALE/.sdlc/guest-delete/shots');
fs.mkdirSync(SHOTS, { recursive: true });
const { chromium } = await import(PW);
const { buildDashboard } = await import(path.join(root, 'worker/dashboard.js'));
const { handleGuestDelete, lateAnswer, deletedCount } = await import(path.join(root, 'worker/guest-delete.js'));
const J = JSON.stringify;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0; const ok = (c, name, extra = '') => { if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };

const T = 'aaaaaaaa-2222-4333-8444-555555555555';
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + n * 864e5));
const NAMES = ['דנה בדיקה', 'יואב בדיקה', 'מיכל בדיקה', 'רון בדיקה', 'נועם בדיקה'];
const gid = n => 'G-aaaaaaaa-' + n;
function kv() { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; }
/* one world per browser run: the "sheet", the KV and the real route around them */
function world({ on = true } = {}) {
  const ev = Array(50).fill(''); ev[1] = T; ev[2] = 'לקוח בדיקה'; ev[3] = '0500000999'; ev[5] = 'חתונה'; ev[6] = day(20); ev[7] = 'כן'; ev[31] = 'הכל כלול'; ev[32] = '50'; ev[34] = 'דנה ויואב בדיקה'; ev[39] = day(-3);
  const rows = NAMES.map((name, i) => { const r = Array(31).fill(''); r[2] = gid(i + 1); r[3] = name; r[4] = '97250000' + (1001 + i); r[5] = '2'; r[28] = T; return r; });
  rows[0][8] = day(-3); rows[0][15] = 'מגיע'; rows[0][13] = '2';   /* דנה got the invitation and confirmed: her place in the package is used */
  rows[2][8] = day(-3); rows[2][15] = 'לא מגיע';
  const raw = { events: { values: [ev] }, guests: { values: rows } };
  const env = { RATE: kv(), GUEST_DELETE: on ? 'on' : 'off' }, logs = [], calls = [];
  const col = L => [...L].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const deps = staff => ({
    okJson: o => new Response(J(o), { status: 200 }), deny: (status, error) => new Response(J({ ok: false, error }), { status }),
    tokenRecord: async (e, t) => (t === T ? { phone: '972500000999' } : null), overBudget: async () => false, logEvent: async (e, x) => { logs.push(x); },
    normPhone: p => String(p || '').replace(/\D/g, '').replace(/^0/, '972'), readSnapshot: async () => raw,
    sheetWrite: async (e, data) => { for (const d of data) { const m = /^אורחים!([A-Z]+)(\d+)$/.exec(d.range); rows[Number(m[2]) - 2][col(m[1])] = d.values[0][0]; } return 'ok'; },
    room: async () => ({ cap: 50, free: 10 }),
    changeOrigin: () => ({ by: staff ? 'shalev@example.test' : '', page: '/dashboard.html', ip: '127.0.0.1', country: 'IL', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1' }),
  });
  const route = async (body, staff = false) => { const res = await handleGuestDelete(new Request('http://x/api/guest-delete', { method: 'POST', body: J({ token: T, ...body }) }), env, '', deps(staff)); return { status: res.status, j: await res.json() }; };
  const status = () => { const s = buildDashboard(T, raw, 0, { 1: 1 }); const n = deletedCount(rows, T); if (n || on) s.guest_delete = { on, n }; return s; };
  return { raw, rows, env, logs, calls, route, status, deps };
}

const br = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
async function open(w, { width, height, scheme }) {
  const ctx = await br.newContext({ viewport: { width, height }, colorScheme: scheme, locale: 'he-IL' });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e) + ' @ ' + String(e.stack || '').split('\n').slice(1, 4).map(x => x.trim().replace(/http:\/\/127[^ )]*\//, '')).join(' < ')));
  await ctx.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch {}
    w.calls.push({ path: u.pathname, body: b });
    let j = { ok: false }, st = 200;   /* an endpoint this check does not model answers "nothing", as the board expects of a quiet failure */
    if (u.pathname === '/api/status') j = w.status();
    else if (u.pathname === '/api/guest-delete') { const r = await w.route(b); j = r.j; st = r.status; }
    else if (u.pathname === '/api/guest-add') j = { ok: true, used: 0, left: 10, limit: 10, tier: { cap: 50, used: 5, left: 45 } };
    return route.fulfill({ status: st, json: j, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await p.goto(base + '/dashboard.html?t=' + T); await p.waitForSelector('#rows .row', { timeout: 15000 });
  await p.addStyleTag({ content: '.ig-root{display:none!important;pointer-events:none!important}' });   /* the first-visit guide is not under test */
  return { ctx, p, errs };
}
const noSide = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const box = async loc => (await loc.boundingBox()) || { width: 0, height: 0 };
const chip = p => p.locator('#filters [data-f="deleted"]');
const row = (p, name) => p.locator('#rows .row', { hasText: name });
const shot = async (p, tag, name) => { await p.screenshot({ path: path.join(SHOTS, `${tag}-${name}-TEST.png`) }); };
/* the list sits low on the page: bring the row to the middle so the menu and the screenshots show it */
const toRow = async (p, name) => { await row(p, name).first().evaluate(el => el.scrollIntoView({ block: 'center' })); };

for (const v of [{ width: 390, height: 844, scheme: 'light' }, { width: 390, height: 844, scheme: 'dark' }, { width: 1440, height: 900, scheme: 'light' }, { width: 1440, height: 900, scheme: 'dark' }]) {
  const tag = `${v.width}x${v.height}-${v.scheme}`; console.log('\n' + tag);
  const w = world(); const { ctx, p, errs } = await open(w, v);
  ok((await p.evaluate(() => document.documentElement.getAttribute('data-theme'))) === (v.scheme === 'dark' ? 'dark' : null) || v.scheme === 'light', 'the board is in the ' + v.scheme + ' theme');
  ok(await chip(p).count() === 0, 'no "מחוקים" chip while nothing is deleted');
  ok(await p.locator('#filters [data-f="failed"]').count() === 1, 'the "נכשלו" chip is there (the neighbour)');
  ok(await noSide(p), 'no sideways scroll on load');

  /* ⋯ → the menu */
  await toRow(p, 'דנה בדיקה');
  const more = row(p, 'דנה בדיקה').locator('.more-c');
  const hit = await more.evaluate(el => { const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; return [[-21, 0], [21, 0], [0, -21], [0, 21]].every(([dx, dy]) => { const t = document.elementFromPoint(cx + dx, cy + dy); return !!t && t.closest('.more-c') === el; }); });
  const mb = await box(more);
  ok(hit && mb.width >= 44 && mb.height >= 44, 'the ⋯ of a row is a 44px target and answers a touch across all of it', Math.round(mb.width) + 'x' + Math.round(mb.height) + (hit ? '' : ' · covered: ' + await more.evaluate(el => { const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; return [[-21, 0], [21, 0], [0, -21], [0, 21]].map(([dx, dy]) => { const t = document.elementFromPoint(cx + dx, cy + dy); return t ? t.tagName + '.' + String(t.className).slice(0, 30) : 'none'; }).join(' , '); })));
  await more.click();
  const items = p.locator('.gmenu:not([hidden]) button');
  const last = items.last();
  ok((await last.textContent()).trim() === 'מחיקה', '"מחיקה" is the last line of the row menu', (await items.allTextContents()).map(s => s.trim()).join(' | '));
  const rgb = await last.evaluate(el => getComputedStyle(el).color.match(/\d+/g).map(Number));
  ok(rgb[0] > rgb[1] + 50 && rgb[0] > rgb[2] + 50, 'its text is red', 'rgb ' + rgb.join(','));
  ok((await last.evaluate(el => getComputedStyle(el).backgroundColor)).replace(/\s/g, '') === 'rgba(0,0,0,0)', 'and it is text only, no red fill in the menu');
  ok((await box(last)).height >= 44, 'the menu line is ≥ 44px high', Math.round((await box(last)).height) + 'px');
  await shot(p, tag, '1-menu');

  /* the confirm sheet */
  await last.click();
  const dlg = p.locator('#gdelDlg');
  await dlg.waitFor({ timeout: 5000 });
  ok((await dlg.locator('h3').textContent()).trim() === 'למחוק את דנה בדיקה מהרשימה?', 'the question names the guest', (await dlg.locator('h3').textContent()).trim());
  ok(/לא יישלחו אליו עוד הודעות\. אפשר לשחזר מ"מחוקים"\./.test(await dlg.textContent()), 'the line under it: no more messages, can be restored from "מחוקים"');
  await p.waitForFunction(() => { const u = document.querySelector('#gdelDlg .gdel-used'); return u && !u.hidden; }, null, { timeout: 5000 }).catch(() => {});
  ok(await dlg.locator('.gdel-used').isVisible(), '"הרשומה כבר נוצלה בחבילה" shows for a guest who already got a message');
  const yes = dlg.locator('[data-y]'), no = dlg.locator('[data-n]');
  ok((await yes.textContent()).trim() === 'מחיקה' && (await no.textContent()).trim() === 'ביטול', 'the buttons are "מחיקה" and "ביטול"');
  const bg = await yes.evaluate(el => getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number));
  ok(bg[0] > bg[1] + 50, 'the final confirm button is the red one', 'rgb ' + bg.slice(0, 3).join(','));
  ok((await box(yes)).height >= 44 && (await box(no)).height >= 44, 'both buttons are ≥ 44px high', Math.round((await box(yes)).height) + ' / ' + Math.round((await box(no)).height));
  ok(!/שגיאה|נכשל|תקלה|error/i.test(await dlg.textContent()), 'no error wording in the sheet');
  ok(await noSide(p), 'no sideways scroll with the sheet open');
  await p.waitForTimeout(450);   /* the sheet's opening animation */
  await shot(p, tag, '2-confirm');
  /* "ביטול" changes nothing */
  await no.click();
  ok(await row(p, 'דנה בדיקה').count() === 1 && w.rows[0][28] === T, '"ביטול" closes the sheet and nothing is deleted');

  /* delete → undo */
  await toRow(p, 'דנה בדיקה'); await more.click(); await p.locator('.gmenu:not([hidden]) .gm-del').click(); await dlg.waitFor();
  await dlg.locator('[data-y]').click();
  await p.waitForSelector('.gdel-toast', { timeout: 5000 }).catch(() => console.log('    no toast · errors: ' + errs.join(' | ') + ' · calls: ' + J(w.calls.filter(c => c.path === '/api/guest-delete').map(c => c.body.action + (c.body.dry ? '(dry)' : '')))));
  ok(await row(p, 'דנה בדיקה').count() === 0, 'after the confirm the row leaves the list');
  ok(w.rows.length === 5 && w.rows[0][28] === 'removed-del:aaaaaaaa:used' && w.rows[0][3] === 'דנה בדיקה', 'in the sheet the row is still there, marked (never erased)', w.rows[0][28]);
  const toast = p.locator('.gdel-toast');
  ok(/דנה בדיקה נמחק מהרשימה/.test(await toast.textContent()), 'the toast says who was deleted');
  const ub = toast.locator('button');
  ok((await box(ub)).height >= 44 && (await box(ub)).width >= 44, 'the undo button is ≥ 44px', Math.round((await box(ub)).width) + 'x' + Math.round((await box(ub)).height));
  const tb = await box(toast);
  ok(tb.x >= 0 && tb.x + tb.width <= v.width, 'the toast fits the screen');
  ok(/מחוקים · 1/.test(await chip(p).textContent().catch(() => '')), 'the "מחוקים · 1" chip appears', await chip(p).textContent().catch(() => 'none'));
  const order = await p.locator('#filters [data-f]').evaluateAll(els => els.map(e => e.dataset.f));
  ok(order.indexOf('deleted') === order.indexOf('failed') + 1, 'right after "נכשלו"', order.join(','));
  await p.waitForTimeout(350);
  await shot(p, tag, '3-undo-toast');
  await ub.click();
  await p.waitForFunction(() => [...document.querySelectorAll('#rows .row')].some(r => /דנה בדיקה/.test(r.textContent)), null, { timeout: 5000 }).catch(() => {});
  ok(await row(p, 'דנה בדיקה').count() === 1, 'undo: the row is back in the list');
  ok(w.rows[0][28] === T && w.rows[0][15] === 'מגיע' && w.rows[0][13] === '2', 'and in the sheet it is the same guest as before (answer and count kept)');
  ok(await chip(p).count() === 0, 'the chip is gone again at 0');
  ok((await p.locator('#rows .row .row-n').first().textContent()).includes('דנה בדיקה'), 'in her old place, first in the list');

  /* delete a guest who was never written to → he waits under "מחוקים" */
  await toRow(p, 'יואב בדיקה'); await row(p, 'יואב בדיקה').locator('.more-c').click(); await p.locator('.gmenu:not([hidden]) .gm-del').click(); await dlg.waitFor();
  await p.waitForTimeout(400);
  ok(!(await dlg.locator('.gdel-used').isVisible()), 'no line about the package for a guest who never got a message');
  await dlg.locator('[data-y]').click();
  await p.waitForSelector('.gdel-toast', { timeout: 5000 });
  const t0 = Date.now();
  await p.waitForSelector('.gdel-toast', { state: 'detached', timeout: 9000 }).catch(() => {});
  const secs = (Date.now() - t0) / 1000;
  ok(await p.locator('.gdel-toast').count() === 0 && secs > 4.5 && secs < 7.5, 'the undo toast stays about 6 seconds, then leaves', secs.toFixed(1) + ' s');
  /* the team deletes another one, and he answers afterwards (both through the real route) */
  const sd = await w.route({ action: 'delete', guest_id: gid(3) }, true);
  await lateAnswer(w.env, { writeReply: async () => ({ ok: true }), logEvent: async () => {} }, { guest_id: gid(3), token: T, name: 'מיכל בדיקה' }, { kind: 'rsvp', outcome: 'מגיע', party: 2 }, 'מגיע/ה');
  await p.reload(); await p.waitForSelector('#rows .row', { timeout: 15000 });
  await p.addStyleTag({ content: '.ig-root{display:none!important;pointer-events:none!important}' });
  /* the board paints its device copy first; the server's answer follows within seconds */
  await p.waitForFunction(() => { const c = document.querySelector('#filters [data-f="deleted"]'); return c && /· 2/.test(c.textContent); }, null, { timeout: 10000 }).catch(() => {});
  ok(sd.j.by === 'staff' && /מחוקים · 2/.test(await chip(p).textContent()), 'after a reload the chip counts both deleted guests', await chip(p).textContent());
  ok(await row(p, 'יואב בדיקה').count() === 0 && await row(p, 'מיכל בדיקה').count() === 0, 'neither is in the list');
  await p.waitForFunction(() => /3 רשומות/.test(document.getElementById('listSum').textContent), null, { timeout: 5000 }).catch(() => {});   /* the list is painted a moment after the chips */
  ok(/3 רשומות/.test(await p.locator('#listSum').textContent()), 'and the list counts 3 records, not 5', (await p.locator('#listSum').textContent()).trim());
  await chip(p).evaluate(el => el.scrollIntoView({ block: 'center' }));
  await chip(p).click();
  await p.waitForSelector('#rows .gdel-row', { timeout: 5000 });
  const dr = name => p.locator('#rows .gdel-row', { hasText: name });
  ok(await p.locator('#rows .gdel-row').count() === 2, 'the "מחוקים" view lists the two');
  const mine = (await dr('יואב בדיקה').locator('.gd-w').textContent()).trim();
  ok(/^נמחק על ידכם ב-\d\d\/\d\d \d\d:\d\d$/.test(mine), 'a guest the client deleted: who and when in plain words', mine);
  const team = (await dr('מיכל בדיקה').locator('.gd-w').textContent()).trim();
  ok(/^נמחק על ידי הצוות ב-\d\d\/\d\d \d\d:\d\d$/.test(team), 'a guest the team deleted says "הצוות" (no name)', team);
  ok(await dr('מיכל בדיקה').locator('.gd-late').count() === 1 && await dr('יואב בדיקה').locator('.gd-late').count() === 0, '"ענה אחרי המחיקה" only on the one who answered');
  const rb = dr('יואב בדיקה').locator('[data-gdr]');
  ok((await rb.textContent()).trim() === 'שחזור' && (await box(rb)).height >= 44, 'each row has "שחזור", ≥ 44px', Math.round((await box(rb)).height) + 'px');
  const text = await p.locator('#rows').textContent();
  ok(!/shalev|example\.test|127\.0\.0\.1|Safari/.test(text), 'no staff name, address or device in the client view');
  ok(await noSide(p), 'no sideways scroll in the "מחוקים" view');
  await shot(p, tag, '4-deleted-view');
  /* restore */
  await rb.click();
  await p.waitForFunction(() => document.querySelectorAll('#rows .gdel-row').length === 1, null, { timeout: 5000 }).catch(() => {});
  ok(await p.locator('#rows .gdel-row').count() === 1 && await dr('יואב בדיקה').count() === 0, 'after "שחזור" the row leaves the deleted view');
  ok(w.rows[1][28] === T, 'in the sheet he is a guest of the event again');
  ok(/מחוקים · 1/.test(await chip(p).textContent()), 'the chip goes down to 1');
  await p.locator('#filters [data-f="all"]').click();
  ok(await row(p, 'יואב בדיקה').count() === 1, 'and he is back in the list');
  ok(w.logs.filter(l => /שחזר מוזמן/.test(l.action)).length === 2 && w.logs.filter(l => /מחק מוזמן/.test(l.action)).length === 3, 'every delete and restore left a journal line (3 deletes, 2 restores)', w.logs.map(l => l.action).join(' | '));
  ok(w.logs.every(l => /IP 127\.0\.0\.1/.test(l.detail)), 'each line carries who, where and the address');
  ok(await noSide(p), 'no sideways scroll at the end');
  ok(!errs.length, 'no page errors', errs.join(' | ').slice(0, 300));
  await ctx.close();
}

/* the switch off: the board offers no delete */
{
  console.log('\nswitch off (390x844)');
  const w = world({ on: false }); const { ctx, p, errs } = await open(w, { width: 390, height: 844, scheme: 'light' });
  await toRow(p, 'דנה בדיקה'); await row(p, 'דנה בדיקה').locator('.more-c').click();
  const labels = (await p.locator('.gmenu:not([hidden]) button').allTextContents()).map(s => s.trim());
  ok(labels.length >= 3 && !labels.includes('מחיקה'), 'the row menu has no "מחיקה"', labels.join(' | '));
  ok(await chip(p).count() === 0, 'and no "מחוקים" chip');
  ok(!errs.length, 'no page errors', errs.join(' | ').slice(0, 300));
  await ctx.close();
}
await br.close(); server.close();
console.log(fail ? `\n${fail} FAILED` : '\nall passed'); process.exit(fail ? 1 : 0);
