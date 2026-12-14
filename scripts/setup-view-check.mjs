// PW_PATH=…/playwright/index.mjs node scripts/setup-view-check.mjs
// 14/12 upload.html?t=…&view=1: step 2 opens filled with what the client set, read only.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0; const ok = (c, name, extra = '') => { if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };
const T = 'aaaaaaaa-2222-3333-4444-555555555555';
const SETUP = { occasion_label: 'בר מצווה', title: 'אורי יעקב כחלון', date: '2027-03-11', time: '10:00', venue: 'אולמי חצר נצר', addr: 'הדקל 4', city: 'נצר סירני', style: '', description: 'עלייה לתורה', mode: 'manual', sd1: '2027-02-20', sd2: '2027-03-01', sd3: '', sd4: '', image_url: '', plan: 'פרמיום', tier: '200' };
const br = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' })); const ctx = await br.newContext({ viewport: { width: 420, height: 900 } }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(String(e))); const posts = [];
await ctx.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.origin === base) return route.continue();
  if (!u.pathname.startsWith('/api/')) return route.abort();
  { let pb = {}; try { pb = JSON.parse(route.request().postData() || '{}'); } catch {} posts.push(u.pathname + (pb.action ? ':' + pb.action : '')); }
  let j = { ok: true };
  if (u.pathname === '/api/status') j = { ok: true, event: { plan: 'פרמיום', guests_tier: '200' }, totals: { invitations: 12 } };
  else if (u.pathname === '/api/setup-view') j = { ok: true, setup: SETUP };
  else if (u.pathname === '/api/event-settings') j = { ok: true, settings: { parents: { bride: '', groom: '', hosts: 'שמרית ויוסי כחלון' }, names: { last1: '', last2: '' } } };
  return route.fulfill({ status: 200, json: j, headers: { 'Access-Control-Allow-Origin': '*' } });
});
await p.goto(base + '/upload.html?t=' + T + '&view=1'); await p.waitForSelector('#viewNote', { timeout: 15000 }); await p.waitForTimeout(2200);
const v = await p.evaluate(() => { const g = id => { const e = document.getElementById(id); return e ? e.value : null; }; return { on: document.getElementById('setupView').classList.contains('on'), occ: document.getElementById('occFixedTxt').textContent, name1: g('f-name1'), title: g('f-title'), date: g('f-edate'), time: g('f-time'), venue: g('f-venue'), addr: g('f-addr'), city: g('f-city'), extra: g('f-extra'), hosts: g('f-phosts'), sd1: g('f-sd1'), sd2: g('f-sd2'), saveHidden: document.getElementById('saveBtn').hidden, enabled: [...document.querySelectorAll('#setupView input,#setupView select,#setupView textarea,#setupView button')].filter(e => !e.disabled).length, name2Shown: document.getElementById('name2Row').style.display !== 'none', note: document.getElementById('viewNote').textContent }; });
ok(v.on, 'step 2 is the open view');
ok(v.occ === 'בר מצווה' && !v.name2Shown, 'the occasion is the saved one (bar mitzvah, one name), not a wedding', v.occ);
ok(v.name1 === 'אורי יעקב כחלון', 'the name is filled', v.name1);
ok(v.date === '2027-03-11' && v.time === '10:00', 'date and time are filled', v.date + ' ' + v.time);
ok(v.venue === 'אולמי חצר נצר' && v.addr === 'הדקל 4' && v.city === 'נצר סירני', 'venue, address and city are filled');
ok(v.extra === 'עלייה לתורה', 'the description is filled', String(v.extra));
ok(v.hosts === 'שמרית ויוסי כחלון', 'the parents field shows what was saved', String(v.hosts));
ok(/2027-02-20/.test(v.note) && /2027-03-01/.test(v.note), 'the send dates are shown', v.note.slice(0, 120));
const lbl = await p.evaluate(() => { const w = document.getElementById('f-sd1').closest('.frow') || document.body; return { sd1: document.getElementById('f-sd1').value, text: w.textContent.replace(/\s+/g, ' ').slice(0, 160), tl: (document.getElementById('timeline') || document.querySelector('.tl,.timeline') || { textContent: '' }).textContent.replace(/\s+/g, ' ').slice(0, 200) }; });
ok(lbl.sd1 === '2027-02-20' && /20 בפברואר/.test(lbl.text), 'the first send date on the page is the saved one', JSON.stringify(lbl));
ok(v.saveHidden && v.enabled === 0, 'nothing can be changed or saved', 'enabled ' + v.enabled);
// the page's usual reads: the consent state and the kept guest draft (action get). Any other call would be a write.
ok(!posts.some(x => !['/api/status', '/api/setup-view', '/api/event-settings', '/api/consent:state', '/api/guest-draft:get'].includes(x)), 'the page only reads', [...new Set(posts)].join(' '));
ok(!errs.length, 'no page errors', errs.join(' | ').slice(0, 300));
await p.screenshot({ path: process.env.SHOT || '/tmp/setup-view.png', fullPage: true });
await br.close(); server.close();
console.log(fail ? 'FAIL ' + fail : 'PASS'); process.exit(fail ? 1 : 0);
