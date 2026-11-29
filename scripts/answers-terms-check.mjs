// PW_PATH=…/playwright/index.mjs node <repo>/scripts/answers-terms-check.mjs [shots-dir]
// The answers log (answers.html) names a status the way the event's board does (29/11): an event with its own answer
// buttons reads "מגיעים לכותל" …, a guest who never answered is "מתלבטים", and the event that kept its older wording
// (terms: legacy) keeps its words. /api/answers-log is answered here in the worker's shape; nothing leaves this machine.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const shots = process.argv[2] || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = await import(process.env.PW_PATH || process.env.PLAYWRIGHT_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };
const OWN = 'aaaaaaaa-1111-4111-8111-111111111111', OLD = 'bbbbbbbb-1111-4111-8111-111111111111', PLAIN = 'cccccccc-1111-4111-8111-111111111111';
const rows = [
  { id: 'G1', name: 'דנה', phone: '972500000001', invited: 2, rsvp: 'מגיע', party: 2, method: 'wa', method_he: 'וואטסאפ', part: 'kotel', part_he: 'כותל', at: '2026-11-28T10:00:00Z' },
  { id: 'G2', name: 'יוסי', phone: '972500000002', invited: 2, rsvp: 'מגיע', party: 3, method: 'wa', method_he: 'וואטסאפ', part: 'both', part_he: 'גם וגם', at: '2026-11-28T09:00:00Z' },
  { id: 'G3', name: 'רות', phone: '972500000003', invited: 1, rsvp: 'מגיע', party: 1, method: 'call', method_he: 'שיחת טלפון', part: '', part_he: '', at: '2026-11-28T08:00:00Z' },
  { id: 'G4', name: 'אבי', phone: '972500000004', invited: 1, rsvp: 'לא מגיע', party: 0, method: 'wa', method_he: 'וואטסאפ', part: '', part_he: '', at: '2026-11-28T07:00:00Z' },
  { id: 'G5', name: 'נועה', phone: '972500000005', invited: 1, rsvp: 'מתלבט', party: 0, method: 'wa', method_he: 'וואטסאפ', part: '', part_he: '', at: '2026-11-28T06:00:00Z' },
  { id: 'G6', name: 'שירה', phone: '972500000006', invited: 1, rsvp: '', party: 0, method: 'none', method_he: '', part: '', part_he: '', at: '' },
];
const PARTS = { labels: { kotel: 'כותל', restaurant: 'מסעדה', both: 'גם וגם' }, choices: [{ id: 'kotel', label: 'כותל', mean: 'yes', phrase: 'מגיעים לכותל' }, { id: 'restaurant', label: 'מסעדה', mean: 'yes', phrase: 'מגיעים למסעדה' }, { id: 'both', label: 'גם וגם', mean: 'yes', phrase: 'מגיעים גם וגם' }], answers: { G1: 'kotel', G2: 'both' }, hide_unchosen: false };
const counts = { all: 6, answered: 5, confirmed: 3, declined: 1, undecided: 1, none: 1, call: 1, wa: 4, manual: 0, seats: 6 };
const evs = [OWN, OLD, PLAIN].map((t, i) => ({ token: t, name: 'אירוע ' + (i + 1), client: '', date: '2099-01-01', confirmed: 3, guests: 6, past: false }));
const browser = await chromium.launch({ channel: 'chrome' });
async function pills(tok) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'k'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.abort();
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch {}
    if (u.pathname === '/api/answers-log') return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, json: b.token ? { ok: true, event: evs.find(e => e.token === b.token), counts, parts: b.token === OWN ? PARTS.labels : null, board: { parts: b.token === OWN ? PARTS : null, terms: b.token === OLD ? 'legacy' : '' }, rows } : { ok: true, events: evs } });
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, json: { ok: true } });
  });
  await p.goto(`${base}/answers.html?t=${tok}`);
  await p.waitForSelector('#list table [data-status]', { timeout: 8000 }).catch(() => {});
  const out = await p.evaluate(() => ({ pills: Array.from(document.querySelectorAll('#list [data-status]')).map(e => e.textContent), chips: Array.from(document.querySelectorAll('#chips .chip')).map(e => e.childNodes[0].textContent), sum: document.getElementById('sumline').textContent, tags: document.querySelectorAll('#list td .how svg').length }));
  if (shots) await p.screenshot({ path: path.join(shots, 'answers-' + (tok === OWN ? 'own-buttons' : tok === OLD ? 'legacy-terms' : 'plain') + '.png') });
  await ctx.close();
  return { ...out, errs };
}
console.log('answers log: the board\'s status words');
let a = await pills(OWN);
ok(JSON.stringify(a.pills) === JSON.stringify(['מגיעים לכותל · 2', 'מגיעים גם וגם · 3', 'מגיעים · בלי בחירה · 1', 'לא מגיעים', 'אולי', 'מתלבטים']), 'own buttons: the chosen button\'s phrase is the status; a yes without one says so; never-answered = מתלבטים', a.pills.join(' | '));
ok(a.errs.length === 0, 'no script errors', a.errs.join(' | '));
a = await pills(OLD);
ok(JSON.stringify(a.pills) === JSON.stringify(['מגיעים · 2', 'מגיעים · 3', 'מגיעים · 1', 'לא מגיעים', 'לא בטוחים', 'לא ענו']) && a.chips.includes('לא ענו') && a.chips.includes('לא בטוחים') && /לא ענו 1/.test(a.sum), 'the event that kept its older wording keeps it: לא בטוחים · לא ענו (rows, chips, summary)', a.pills.join(' | ') + ' // ' + a.chips.join(' ') + ' // ' + a.sum);
a = await pills(PLAIN);
ok(JSON.stringify(a.pills) === JSON.stringify(['מגיעים · 2', 'מגיעים · 3', 'מגיעים · 1', 'לא מגיעים', 'אולי', 'מתלבטים']) && a.chips.includes('מתלבטים') && a.chips.includes('אולי'), 'every other event: the current words', a.pills.join(' | '));
await browser.close(); server.close();
console.log(`\n${n - fail} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
