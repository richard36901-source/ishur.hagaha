// node scripts/callslog-ui-check.mjs [repo-root] [shots-dir]   (28/11: the redesigned calls log; PW_PATH = playwright's index.mjs)
// next/admin.html?view=calls in a real browser; every /api/ answer is built with the REAL worker functions
// (rowFromAudit, callView, toCsv, aggregateDay, sumPeriods) over synthetic audit records.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = path.resolve(process.argv[2] || new URL('..', import.meta.url).pathname) + '/', shots = process.argv[3] || path.join(os.tmpdir(), 'callslog-shots'); fs.mkdirSync(shots, { recursive: true });
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const { rowFromAudit, toCsv, matches, dayList } = await import(root + 'worker/calls-log.js');
const { callView, aggregateDay, sumPeriods } = await import(root + 'worker/calls-totals.js');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  [' + extra + ']' : '')); };

/* ── synthetic audit records ── */
const ilDay = ts => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts));
const NOW = Date.now(), TODAY = ilDay(NOW);
const TOK = '0a1b2c3d-1111-4222-8333-444455556666';
const EN = 'The agent called the guest to confirm attendance. The guest confirmed three people will attend the wedding.';
const TR = 'Agent: שלום, מדברת שיר מאישורי הגעה. מגיעים לחתונה?\nUser: כן, נגיע שלושה.\nAgent: מעולה, רשמתי שלושה. תודה רבה!\nUser: תודה, ביי.';
let seq = 0;
const rec = (agoMin, o = {}) => { const id = ++seq; const ts = NOW - agoMin * 60e3; return { kind: 'call', ts, area: o.agent || 'שיר', phone: o.phone || '9725000' + String(10000 + id).slice(1), token: o.lead ? '' : TOK, cost: o.cost || 0, detail: o.tr || '',
  event: o.lead ? null : { event: 'החתונה של דנה ואבי', date: '2026-12-10' },
  data: { call_id: 'call_' + String(id).padStart(4, '0') + 'abcdef0123456789', guest_name: o.name ?? ('אורח ' + id), guest_id: o.lead ? '' : (o.gid || 'G-0a1b2c3d-' + id), event_name: o.lead ? '' : 'החתונה של דנה ואבי', outcome: o.outcome || '', answer: o.answer || '', party: o.party || 0, sentiment: 'Neutral', summary: o.summary || '', duration_s: o.dur || 0,
    recording: o.rec ? '/rec/call_' + String(id).padStart(4, '0') + 'abcdef0123456789' : '', recording_name: '', agent: o.agent || 'שיר', disconnection: o.disc || (o.dur ? 'user_hangup' : 'dial_no_answer') } }; };
const RECS = [
  rec(5, { name: 'מיכל לוי', outcome: 'מגיע', answer: 'ענה', party: 3, dur: 65, cost: 0.74, rec: true, tr: TR, summary: EN }),
  rec(9, { name: 'אלכסנדרה-מרגריטה בן-דוד וילנסקי רוזנבלום המאוחדת', outcome: 'לא מגיע', answer: 'ענה', dur: 21, cost: 0.21, rec: true, tr: TR, summary: EN }),
  rec(14, { name: 'יוסי כהן', answer: 'לא ענה' }),
  rec(20, { name: 'רות אברהם', disc: 'voicemail_reached', dur: 12, cost: 0.12, rec: true, summary: 'The call reached voicemail.' }),
  rec(26, { name: 'דוד מזרחי', outcome: '__keep__', answer: 'שיחה ללא תוצאה ברורה', dur: 22, cost: 0.22, rec: true, tr: 'no speaker marks here', summary: EN }),
  rec(31, { name: 'נועם פרץ', outcome: 'מתלבט', answer: 'ענה', dur: 40, cost: 0.4, rec: true, tr: TR, summary: EN }),
  rec(40, { name: 'שרה גולן', gid: 'G-0a1b2c3d-900', phone: '972500099900', outcome: 'מגיע', answer: 'ענה', party: 2, dur: 50, cost: 0.5, rec: true, tr: TR, summary: EN }),
  rec(60 * 26, { name: 'שרה גולן', gid: 'G-0a1b2c3d-900', phone: '972500099900', answer: 'לא ענה' }),
  rec(60 * 50, { name: 'שרה גולן', gid: 'G-0a1b2c3d-900', phone: '972500099900', disc: 'voicemail_reached', dur: 9, cost: 0.1, rec: true }),
  rec(45, { name: 'ליד בדיקה', lead: true, agent: 'נועה', answer: 'לחייג שוב', dur: 33, cost: 0.35, rec: true, tr: TR, summary: EN }),
];
for (let i = 0; i < 30; i++) RECS.push(rec(60 + i * 37, i % 3 === 0 ? { outcome: 'מגיע', answer: 'ענה', dur: 30 + i, cost: 0.3, rec: true, tr: TR, summary: EN } : { answer: 'לא ענה' }));
for (let d = 8; d < 30; d += 3) RECS.push(rec(d * 1440, { outcome: 'מגיע', answer: 'ענה', dur: 120, cost: 1.2, rec: true }));
RECS.push({ kind: 'call', ts: NOW - 3 * 60e3, area: 'בקרה', phone: '', token: TOK, detail: 'QA note', data: { call_id: 'call_0001abcdef0123456789', agent: 'שיר' } });
const byDay = {}; for (const r of RECS) (byDay[ilDay(r.ts)] = byDay[ilDay(r.ts)] || []).push(r);
const rowsOfDay = d => (byDay[d] || []).filter(r => r.area !== 'בקרה').map(rowFromAudit).map(r => ({ ...r, ...callView(r) })).sort((a, b) => b.ts - a.ts);
/* the totals answer, from the real aggregation */
const START = '2026-10-22', aggs = {}, usd = {};
for (const d of dayList(START, TODAY)) { aggs[d] = aggregateDay(byDay[d] || [], d); usd[d] = Math.round(aggs[d].cost / 3.7 * 100 * 100) / 100 + (d === TODAY ? 20 : 0); }
const TOTALS = { ok: true, today: TODAY, since: START, usd_ils: 3.7, periods: sumPeriods(aggs, usd, TODAY, START), partial: false, pending: 0 };
const QUEUE = [{ kind: 'guest', agent: 'שיר', name: 'ממתין בתור', phone: '972500077700', guest_id: 'G-0a1b2c3d-777', token: TOK, event: 'החתונה של דנה ואבי', event_date: '2026-12-10', tries: 1, max_tries: 3, state: 'waiting', last_answer: 'לא ענה', next_at: NOW + 3600e3, next_he: '' }];
const seen = []; const knob = { partialLeft: 0, delayLog: 0 };
function api(name, b) {
  seen.push({ name, b });
  if (name === 'calls-totals') { if (knob.partialLeft > 0) { knob.partialLeft--; const p = JSON.parse(JSON.stringify(TOTALS)); p.partial = true; p.pending = 9; p.periods.all.complete = false; p.periods.all.calls = 1; return p; } return TOTALS; }
  if (name === 'call-link') return { ok: true, url: 'https://go.ishur.io/rec/' + b.id + '?e=1900000000000&s=' + 'a'.repeat(32), days: 7 };
  if (name === 'call-get') return { ok: true, transcript: TR };
  if (name === 'calls-log') {
    const to = b.to || TODAY, from = b.from || TODAY;
    if (b.count_day) { const rows = rowsOfDay(b.count_day).filter(r => matches(r, b)); return { ok: true, day: b.count_day, calls: rows.length, review: rows.filter(r => r.review).length, cost: rows.reduce((s, r) => s + r.cost, 0) }; }
    const rows = dayList(from, to).flatMap(rowsOfDay).filter(r => matches(r, { agent: b.agent, kind: b.kind, state: b.state, review: b.review, q: b.q }));
    if (b.format === 'csv') return { __csv: toCsv(rows, true) };
    return { ok: true, from, to, rows, cursor: null, queue: b.queue ? QUEUE : undefined, window: { open: true } };
  }
  if (name === 'auth/me') return { ok: false };
  return { ok: true };
}
/* a 1-second silent WAV */
const wav = (() => { const sr = 8000, nS = sr, b = Buffer.alloc(44 + nS * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + nS * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(nS * 2, 40); return b; })();
const recAsked = [];

let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme, url) {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': 'X-Next-Cursor' };
    if (u.pathname.startsWith('/rec/')) { if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors }); recAsked.push({ id: u.pathname.slice(5), key: rq.headers()['x-admin-key'], q: u.search }); return route.fulfill({ status: 200, contentType: 'audio/wav', headers: cors, body: wav }); }
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(o) });
    if (rq.method() === 'OPTIONS') return json({});
    let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
    if (u.pathname === '/api/admin/home') return json({ results: ((b && b.calls) || []).map(c => ({ s: 200, t: JSON.stringify(api(String(c.p).replace(/^\/api\//, ''), c.b || {})) })) });
    const out = api(u.pathname.replace(/^\/api\//, ''), b || {});
    if (knob.delayLog && u.pathname === '/api/calls-log') await new Promise(r => setTimeout(r, knob.delayLog));
    if (out && out.__csv) return route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', headers: { ...cors, 'X-Next-Cursor': '' }, body: out.__csv });
    return json(out);
  });
  await page.goto(base + (url || '/next/admin.html?view=calls'));
  return { cx, page, errs };
}
const P = TOTALS.periods;
const heNum = m => (m >= 100 ? Math.round(m) : Math.round(m * 10) / 10).toLocaleString('he-IL');

for (const [vw, vh] of [[1440, 900], [1024, 768], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + 'x' + vh + '-' + scheme, phone = vw < 769;
  console.log('\nיומן שיחות ' + tag);
  const { cx, page, errs } = await open({ width: vw, height: vh }, scheme);
  await page.waitForSelector('#callsUnified .x-row[data-i]', { timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('#callsUnified .x-t p .xsk').length === 0 && !/…|סופר/.test(document.querySelector('#xH').textContent + document.querySelector('#xHs').textContent));
  await page.waitForTimeout(2300);   /* the page's own bar (adminbar.js) settles; the list re-measures its pinned offset */
  ok(await page.$eval('html', h => h.getAttribute('data-theme') === 'dark') === (scheme === 'dark'), 'theme is ' + scheme);
  ok(!(await page.$('#xN:not([hidden])')), 'live route answered (no sample-data note)');

  /* 1 · tiles */
  const tiles = await page.$$eval('#xT .x-t', ts => ts.map(t => ({ k: t.dataset.period, h: t.querySelector('h3').firstChild.textContent, b: t.querySelector('b').firstChild.textContent, p: t.querySelector('p').textContent })));
  ok(tiles.map(t => t.h).join('|') === 'היום|השבוע|החודש|כל הזמנים', 'tiles: the four periods', tiles.map(t => t.h).join('|'));
  ok(tiles.every(t => t.b === heNum(P[t.k].minutes)), 'tiles: minutes = the Worker totals (all calls, incl. days the page did not load)', tiles.map(t => t.b).join(' / ') + ' vs ' + ['today', 'week', 'month', 'all'].map(k => heNum(P[k].minutes)).join(' / '));
  ok(tiles.every(t => t.p.includes(P[t.k].calls.toLocaleString('he-IL') + ' שיחות') && t.p.includes('₪' + P[t.k].cost_ils.toFixed(2))), 'tiles: number of calls and cost in ₪', tiles.map(t => t.p).join(' / '));
  ok(P.all.calls > P.week.calls && P.week.calls >= P.today.calls && P.today.calls > 0, 'fixture sanity: all > week ≥ today > 0', [P.today.calls, P.week.calls, P.month.calls, P.all.calls].join('/'));
  ok(!tiles.some(t => /\b0\b/.test(t.b) && P[t.k].minutes > 0), 'no tile shows 0 for a period that has minutes');
  if (!phone) { const tb = await page.$$eval('#xT .x-t', ts => ts.map(t => Math.round(t.getBoundingClientRect().top))); ok(new Set(tb).size === 1, 'tiles on one line'); }

  /* 2 · rows */
  const noH = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  ok(await noH(), 'no horizontal scroll');
  const rowN = await page.$$eval('#xB .x-row[data-i]', r => r.length);
  ok(rowN >= 30, 'rows render', rowN);
  const listTxt = await page.$eval('#xB', b => b.textContent);
  ok(!/The agent|voicemail|guest/i.test(listTxt), 'no English Retell text in the list');
  const align = await page.evaluate(() => {
    const out = { bad: [], over: [] }; const list = document.querySelector('#callsUnified .x-list').getBoundingClientRect();
    const hd = [...document.querySelectorAll('#callsUnified .x-hd > div')].filter(c => getComputedStyle(c).display !== 'none');
    const hx = {}; hd.forEach(c => { hx[c.className.split(' ')[0]] = Math.round(c.getBoundingClientRect().right); });
    document.querySelectorAll('#xB .x-row[data-i]').forEach((r, i) => {
      const rr = r.getBoundingClientRect();
      if (rr.left < list.left - 1 || rr.right > list.right + 1) out.over.push('row ' + i);
      [...r.children].forEach(c => { if (getComputedStyle(c).display === 'none') return; const cr = c.getBoundingClientRect(), k = c.className.split(' ')[0];
        if (hd.length && hx[k] !== undefined && Math.abs(Math.round(cr.right) - hx[k]) > 1) out.bad.push(i + ':' + k);
        if (cr.left < rr.left - 1 || cr.right > rr.right + 1) out.over.push(i + ':' + k);
        c.querySelectorAll('*').forEach(x => { if (getComputedStyle(x).display === 'none') return; const xr = x.getBoundingClientRect(); if (xr.width && (xr.left < cr.left - 1 || xr.right > cr.right + 1)) out.over.push(i + ':' + k + '>' + x.tagName); }); });
    });
    return out;
  });
  if (!phone) ok(align.bad.length === 0, 'every row cell starts where its column header does', align.bad.slice(0, 5).join(','));
  ok(align.over.length === 0, 'no cell or cell content leaves its box (long name included)', align.over.slice(0, 5).join(','));
  const first = await page.$eval('#xB .x-row[data-i="0"]', r => ({ who: r.querySelector('.c-who b').textContent, res: r.querySelector('.c-res .pill').textContent, dur: r.querySelector('.c-dur').textContent, cost: r.querySelector('.c-cost').textContent, costShown: getComputedStyle(r.querySelector('.c-cost')).display !== 'none', play: !!r.querySelector('button[data-act=play]') }));
  ok(first.who === 'מיכל לוי' && first.res === 'מגיע 3', 'row 1: name and the result pill in Hebrew', first.who + ' · ' + first.res);
  ok(first.dur === '1:05' && first.cost === '₪0.74', 'row 1: duration mm:ss and cost in ₪', first.dur + ' · ' + first.cost);
  ok(first.play, 'row 1: ▶ button');
  const pills = await page.$$eval('#xB .x-row[data-i] .c-res .pill', ps => [...new Set(ps.map(p => p.textContent))]);
  ok(['מגיע 3', 'לא מגיע', 'לא ענה', 'תא קולי', 'לבדיקה', 'אולי', 'לחזור אליו', 'בתור'].every(x => pills.includes(x)), 'pills: מגיע N / לא מגיע / אולי / לא ענה / תא קולי / לבדיקה / לחזור אליו / בתור', pills.join(' · '));
  const noCost = await page.$$eval('#xB .x-row[data-i]', rs => { const r = rs.find(x => x.querySelector('.c-who b').textContent === 'יוסי כהן'); return r.querySelector('.c-cost').textContent + '|' + r.querySelector('.c-dur').textContent; });
  ok(noCost === '—|—', 'a call with no stored cost shows "—", not ₪0', noCost);
  if (phone) ok(!first.costShown && await page.$eval('#xB .x-row[data-i="0"] .c-who small.ev', e => getComputedStyle(e).display !== 'none' && e.textContent.includes('החתונה של דנה ואבי')), 'phone row: name + event line, pill, ▶ (numbers move into the open row)');
  const small = await page.evaluate(() => [...document.querySelectorAll('#callsUnified button, #callsUnified a.x-btn, #callsUnified select, #callsUnified input:not([type=checkbox]):not([type=range])')].filter(e => e.offsetParent && !e.closest('[aria-hidden=true]')).filter(e => e.getBoundingClientRect().height < 43.5).map(e => (e.className || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height)));
  ok(small.length === 0, 'touch targets ≥ 44px', small.slice(0, 4).join(','));
  await page.screenshot({ path: path.join(shots, tag + '-list.png') });

  /* 3 · filters: all there, pinned */
  if (phone) { ok(await page.$eval('#xF', e => getComputedStyle(e).display === 'none'), 'phone: filters folded behind "סינון"'); await page.click('[data-act=filters]'); }
  /* 29/11 design language: a <select> filter is drawn by assets/menu.js (the native one stays in the page, hidden, and keeps data-f); it counts when its trigger shows */
  const filt = await page.$$eval('#callsUnified [data-f]', fs => fs.filter(e => e.offsetParent || (e.__im && e.__im.offsetParent)).map(e => e.dataset.f).sort().join(','));
  ok(filt === 'agent,from,kind,q,review,state,to', 'filters kept: agent, type, status, dates, search, "רק לבדיקה"', filt);
  ok(!!(await page.$('#callsUnified [data-act=csv]')), 'CSV export kept');
  if (phone) { await page.screenshot({ path: path.join(shots, tag + '-filters.png') }); await page.click('[data-act=filters]'); }
  await page.evaluate(() => window.scrollTo(0, 700)); await page.waitForTimeout(250);
  const pin = await page.evaluate(() => { const b = document.querySelector('#xBar').getBoundingClientRect(); const t = document.querySelector('.ibar-top'); const tb = t && getComputedStyle(t).display !== 'none' ? t.getBoundingClientRect().bottom : 0; return { top: Math.round(b.top), under: Math.round(Math.max(0, tb)), y: Math.round(scrollY) }; });
  ok(pin.y >= 600 && Math.abs(pin.top - pin.under) <= 2, 'the filter bar stays pinned after scrolling (right under the page bar)', JSON.stringify(pin));
  await page.screenshot({ path: path.join(shots, tag + '-scrolled.png') });
  await page.evaluate(() => window.scrollTo(0, 0));

  /* 4 · the guest's name opens the guest card, not the row */
  await page.click('#xB .x-row[data-i="0"] .c-who b'); await page.waitForTimeout(400);
  ok(!(await page.$('#callsUnified .x-exp')), 'a click on the guest name does not open the row (it opens the guest card)');
  await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelectorAll('.gc-bg,.gcx,[data-gc-root]').forEach(e => e.remove()));
  const overlay = await page.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return e && !e.closest('#main, .wrap, .ibar, .ibar-top') ? (e.className || e.tagName) : ''; });
  if (overlay) await page.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); let x = e; while (x.parentElement && x.parentElement !== document.body) x = x.parentElement; x.remove(); });

  /* 5 · open a row */
  await page.click('#xB .x-row[data-i="0"] .c-res');
  await page.waitForSelector('#callsUnified .x-exp .recp[data-rec]');
  ok((await page.$$('#callsUnified .x-exp')).length === 1 && await page.$eval('#xB .x-row[data-i="0"]', r => r.getAttribute('aria-expanded') === 'true'), 'a click on the row opens it in place');
  const meta = await page.$eval('#callsUnified .x-exp .x-meta', m => m.textContent);
  ok(/תוצאהמגיע 3/.test(meta) && /משך1:05/.test(meta) && /עלות₪0\.74/.test(meta), 'open row: result, duration, cost in ₪', meta.slice(0, 80));
  const recp = await page.$eval('#callsUnified .x-exp .recp', r => ({ h: Math.round(r.getBoundingClientRect().height), play: Math.round(r.querySelector('.rp-play').getBoundingClientRect().height), via: r.dataset.via, name: r.dataset.name }));
  ok(recp.play >= 44 && recp.via === 'clx', 'our player (rec-player.js) is there, large', JSON.stringify(recp));
  const wantName = 'החתונה של דנה ואבי-מיכל לוי-' + TODAY + '.wav';
  const dl = await page.$eval('#callsUnified .x-exp a[data-act=dl]', a => ({ txt: a.textContent, name: a.getAttribute('download') }));
  ok(dl.txt.includes('הורדת הקלטה') && dl.name === wantName, 'download link: <event>-<guest>-<date>.wav', dl.name);
  const bub = await page.$$eval('#callsUnified .x-exp .bub', bs => bs.map(b => b.className.replace('bub ', '') + ':' + b.querySelector('small').textContent));
  ok(bub.length === 4 && bub[0] === 'agent:שיר' && bub[1] === 'user:מיכל לוי', 'transcript as chat bubbles (agent / guest)', bub.join(' | '));
  const sides = await page.$$eval('#callsUnified .x-exp .bub', bs => bs.slice(0, 2).map(b => Math.round(b.getBoundingClientRect().right)));
  ok(sides[0] > sides[1], 'RTL: the agent on the right, the guest on the left', sides.join(' vs '));
  const orig = await page.$eval('#callsUnified .x-exp', x => { const s = [...x.querySelectorAll('.x-sec')].find(e => e.textContent === 'סיכום (מקור)'); return s ? s.nextElementSibling.textContent : ''; });
  ok(orig.startsWith('The agent called'), 'the raw English summary only under "סיכום (מקור)"');
  ok(await noH(), 'open row: no horizontal scroll');
  await page.screenshot({ path: path.join(shots, tag + '-open.png') });
  /* play */
  const before = recAsked.length;
  await page.click('#callsUnified .x-exp .rp-play');
  await page.waitForFunction(() => document.querySelector('#callsUnified .x-exp .recp').dataset.state === 'ready');
  const asked = recAsked[recAsked.length - 1];
  ok(recAsked.length === before + 1 && asked.key === 'test-key' && asked.q === '', 'play: the recording comes from the Worker /rec/<id>, key in a header, nothing in the URL', asked.id + asked.q);
  /* download */
  const [d1] = await Promise.all([page.waitForEvent('download'), page.click('#callsUnified .x-exp a[data-act=dl]')]);
  ok(d1.suggestedFilename() === wantName, 'download saves as ' + wantName, d1.suggestedFilename());
  ok(recAsked.length === before + 1, 'download reuses the copy the player fetched (one request)');
  ok(fs.statSync(await d1.path()).size === wav.length, 'the downloaded file is the recording', fs.statSync(await d1.path()).size);
  /* copy link */
  await page.click('#callsUnified .x-exp [data-act=link]');
  await page.waitForFunction(() => /הועתק/.test(document.querySelector('#callsUnified .x-exp [data-msg]').textContent));
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  ok(/^https:\/\/go\.ishur\.io\/rec\/call_0001abcdef0123456789\?e=\d+&s=[a-f0-9]{32}$/.test(clip), '"העתק קישור": a signed expiring Worker link on the clipboard', clip.slice(0, 60));
  ok(seen.some(s => s.name === 'call-link' && s.b.id === 'call_0001abcdef0123456789'), 'the link was asked from /api/call-link for this call');
  /* one open at a time */
  await page.click('#xB .x-row[data-i="1"] .c-res');
  await page.waitForFunction(() => document.querySelector('#xB .x-row[data-i="1"]').getAttribute('aria-expanded') === 'true');
  ok((await page.$$('#callsUnified .x-exp')).length === 1 && await page.$eval('#xB .x-row[data-i="0"]', r => r.getAttribute('aria-expanded') === 'false'), 'one open row at a time');
  ok(await noH(), 'open row with the long name: no horizontal scroll');
  /* ▶ on the row opens and plays */
  await page.click('#xB .x-row[data-i="3"] button[data-act=play]');
  await page.waitForFunction(() => { const r = document.querySelector('#callsUnified .x-exp .recp'); return r && r.dataset.state === 'ready'; });
  ok(await page.$eval('#xB .x-row[data-i="3"]', r => r.getAttribute('aria-expanded') === 'true'), '▶ on a row opens it and loads the recording');
  /* no speaker marks → one block; several calls of one person */
  const blockRow = await page.$$eval('#xB .x-row[data-i]', rs => rs.findIndex(x => x.querySelector('.c-who b').textContent === 'דוד מזרחי'));
  await page.click('#xB .x-row[data-i="' + blockRow + '"] .c-res'); await page.waitForTimeout(150);
  ok((await page.$$eval('#callsUnified .x-exp .bub', b => b.map(x => x.textContent))).join() === 'no speaker marks here', 'a transcript without speaker lines stays one block');
  const multi = await page.$$eval('#xB .x-row[data-i]', rs => rs.findIndex(x => x.querySelector('.c-who b').textContent === 'שרה גולן'));
  await page.click('#xB .x-row[data-i="' + multi + '"] .c-res'); await page.waitForSelector('#callsUnified .x-exp .x-calls');
  const callsN = await page.$$eval('#callsUnified .x-exp .x-calls button', b => b.length);
  await page.click('#callsUnified .x-exp .x-calls button[data-call="2"]'); await page.waitForTimeout(150);
  const m2 = await page.$eval('#callsUnified .x-exp .x-meta', m => m.textContent);
  ok(callsN === 3 && /תא קולי/.test(m2) && /0:09/.test(m2), 'several calls of one person stay grouped; each can be opened', callsN + ' · ' + m2.slice(0, 40));
  /* a queued guest with no call */
  const qi = await page.$$eval('#xB .x-row[data-i]', rs => rs.findIndex(x => x.querySelector('.c-who b').textContent === 'ממתין בתור'));
  ok(qi > -1 && await page.$eval('#xB .x-row[data-i="' + qi + '"] .c-try', c => c.textContent === '1/3'), 'the queue rows and attempts (1/3) are kept');
  /* "רק לבדיקה" */
  if (phone) await page.click('[data-act=filters]');
  await page.check('#callsUnified input[data-f=review]');
  await page.waitForFunction(() => { const r = document.querySelectorAll('#xB .x-row[data-i]'); return r.length > 0 && r.length < 5; });
  ok((await page.$$eval('#xB .x-row[data-i] .c-who b', b => b.map(x => x.textContent))).includes('דוד מזרחי'), '"רק לבדיקה" still filters');
  await page.uncheck('#callsUnified input[data-f=review]'); await page.waitForFunction(() => document.querySelectorAll('#xB .x-row[data-i]').length > 30);
  /* the status filter: our dropdown (assets/menu.js), picked the way a user does — open the trigger, choose "בתור" */
  { const st = await page.evaluate(() => { const e = document.querySelector('#callsUnified select[data-f=state]'), t = e && e.__im; if (t) t.setAttribute('data-test-state', '1'); return { native: !!e && getComputedStyle(e).display !== 'none', trigger: !!t && !!t.offsetParent, h: t ? Math.round(t.getBoundingClientRect().height) : 0 }; });
    ok(!st.native && st.trigger && st.h >= 44, 'the status filter is our dropdown: the native select is hidden, the trigger shows, 44px high', JSON.stringify(st));
    await page.click('[data-test-state]'); await page.click('.im-pop .im-o:has-text("בתור")');
    await page.waitForFunction(() => { const r = [...document.querySelectorAll('#xB .x-row[data-i]')]; return r.length > 0 && r.every(x => x.querySelector('.c-res .pill').textContent === 'בתור'); }, null, { timeout: 5000 }).catch(() => {});
    const picked = await page.evaluate(() => ({ label: document.querySelector('[data-test-state] .im-l').textContent, value: document.querySelector('#callsUnified select[data-f=state]').value, pills: [...new Set([...document.querySelectorAll('#xB .x-row[data-i] .c-res .pill')].map(p => p.textContent))].join('|') }));
    ok(picked.label === 'בתור' && picked.value === 'waiting' && picked.pills === 'בתור', 'picking "בתור" in the dropdown: the trigger shows it, the filter is applied (only queued rows)', JSON.stringify(picked));
    await page.click('[data-test-state]'); await page.click('.im-pop .im-o:has-text("כל המצבים")'); await page.waitForFunction(() => document.querySelectorAll('#xB .x-row[data-i]').length > 30); }
  if (phone) await page.click('[data-act=filters]');
  /* 6 · CSV */
  const [d2] = await Promise.all([page.waitForEvent('download'), page.click('#callsUnified [data-act=csv]')]);
  const csv = fs.readFileSync(await d2.path(), 'utf8'), head = csv.split('\r\n')[0];
  ok(/"עלות ₪"/.test(head) && /"משך \(שנ'\)"/.test(head) && /"משך \(דק׳:שנ׳\)","תוצאה בעברית","מגיעים"$/.test(head), 'CSV has the cost and duration columns (new ones appended at the end)', head.slice(-60));
  const l1 = csv.split('\r\n').find(l => l.includes('מיכל לוי')) || '';
  ok(l1.includes('"0.74"') && l1.endsWith('"1:05","מגיע 3","3"'), 'CSV row: ₪0.74 · 1:05 · מגיע 3', l1.slice(-40));
  /* 7 · house rules */
  const rad = await page.evaluate(() => { let m = 0, who = ''; document.querySelectorAll('#callsUnified, #callsUnified *').forEach(el => { const cs = getComputedStyle(el); if (cs.display === 'none') return; const v = parseFloat(cs.borderTopLeftRadius) || 0; const circle = el.offsetWidth && v >= el.offsetWidth / 2 - 1 && el.offsetWidth === el.offsetHeight && el.offsetWidth <= 24; if (!circle && v > m) { m = v; who = el.className || el.tagName; } }); return { m, who }; });
  ok(rad.m <= 8, 'radius ≤ 8px', rad.m + ' ' + rad.who);
  const icons = await page.$$eval('#callsUnified svg.ic', s => s.length);
  ok(icons > 30 && !/[▶⬇✕]/.test(await page.$eval('#xB', b => b.textContent)), 'line icons (assets/icons.js), no glyph buttons in the list', icons);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(250);
  const foot = await page.evaluate(() => { const m = document.querySelector('#xM').getBoundingClientRect(); const bar = document.querySelector('.ibar'); const br = bar ? bar.getBoundingClientRect() : null; const bottomBar = br && br.top > innerHeight / 2 ? br.top : innerHeight; const side = br && br.top <= 0 ? br.left : innerWidth; const l = document.querySelector('#callsUnified .x-list').getBoundingClientRect(); return { end: Math.round(m.bottom), bar: Math.round(bottomBar), listRight: Math.round(l.right), side: Math.round(side) }; });
  ok(phone ? foot.end <= foot.bar + 1 : foot.listRight <= foot.side + 1, phone ? 'the end of the list is above the phone bottom tab bar' : 'the list sits beside the right sidebar, not under it', JSON.stringify(foot));
  await page.screenshot({ path: path.join(shots, tag + '-end.png') });
  ok(errs.length === 0, 'no page errors', errs.slice(0, 2).join(' | '));
  await cx.close();
}

/* a slow log and totals that are still being counted */
{
  console.log('\nslow load + partial totals');
  knob.delayLog = 1800; knob.partialLeft = 1;
  const { cx, page, errs } = await open({ width: 1440, height: 900 }, 'light');
  await page.waitForSelector('#callsUnified #xB .xsk'); await page.waitForTimeout(900);
  const mid = await page.evaluate(() => ({ empty: !!document.querySelector('#xB .x-empty'), sk: document.querySelectorAll('#xB .xsk').length, icons: !!window.IshurIcons, all: document.querySelector('#xT .x-t[data-period=all] p').textContent }));
  ok(!mid.empty && mid.sk > 0 && mid.icons, 'while the log loads: the loading rows, never the empty message (the icon set has already arrived)', JSON.stringify(mid));
  ok(/עוד סופר/.test(mid.all), 'totals still being counted: the tile says so', mid.all);
  await page.waitForSelector('#callsUnified .x-row[data-i]');
  await page.waitForFunction(() => !/עוד סופר/.test(document.querySelector('#xT .x-t[data-period=all] p').textContent), null, { timeout: 8000 });
  ok((await page.$eval('#xT .x-t[data-period=all] p', p => p.textContent)).includes(P.all.calls.toLocaleString('he-IL') + ' שיחות'), 'the page asks again and shows the finished total', seen.filter(x => x.name === 'calls-totals').length + ' requests');
  ok(errs.length === 0, 'no page errors', errs.slice(0, 2).join(' | '));
  knob.delayLog = 0; await cx.close();
}
/* calls.html mounts the same script */
{
  console.log('\ncalls.html');
  const { cx, page, errs } = await open({ width: 1440, height: 900 }, 'light', '/calls.html');
  const mounted = await page.waitForSelector('.clx .x-row[data-i]', { timeout: 15000 }).then(() => true, () => false);
  ok(mounted && (await page.$$('.clx .x-t')).length === 4, 'calls.html: the new list and the four tiles render');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'calls.html: no horizontal scroll');
  ok(errs.length === 0, 'no page errors', errs.slice(0, 2).join(' | '));
  await page.screenshot({ path: path.join(shots, 'calls-html-1440.png') });
  await cx.close();
}
/* the route missing (old Worker): tiles show —, never 0; the list falls back to the scrubbed fixture and still renders */
{
  console.log('\nבלי הראוטים (וורקר ישן)');
  const cx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL' });
  await cx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'test-key'); } catch (e) {} });
  const page = await cx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => { const u = new URL(route.request().url()); if (u.origin === base) return route.continue(); if (!u.pathname.startsWith('/api/')) return route.abort();
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (/calls-totals|calls-log|call-link/.test(u.pathname)) return route.fulfill({ status: 404, headers: h, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify({ ok: true, results: [] }) }); });
  /* next/admin.html has no sample file beside it (as before this change): the list says so, the tiles show — */
  await page.goto(base + '/next/admin.html?view=calls');
  await page.waitForSelector('#callsUnified #xB .x-empty', { timeout: 15000 }); await page.waitForTimeout(500);
  const tn = await page.$$eval('#xT .x-t', ts => ts.map(x => x.querySelector('b').firstChild.textContent + '|' + x.querySelector('p').textContent));
  ok(tn.length === 4 && tn.every(x => x.startsWith('—|') && !/0/.test(x)) && /לא נטען/.test(await page.$eval('#xB', b => b.textContent)), 'next/admin.html, routes absent: tiles "—", the list says it did not load', tn[0]);
  /* the root admin.html has the scrubbed sample file beside it */
  await page.goto(base + '/admin.html?view=calls&embed=1');
  await page.waitForSelector('#callsUnified .x-row[data-i]', { timeout: 15000 }); await page.waitForTimeout(800);
  const t = await page.$$eval('#xT .x-t', ts => ts.map(x => x.querySelector('b').firstChild.textContent + '|' + x.querySelector('p').textContent));
  ok(t.length === 4 && t.every(x => x.startsWith('—|') && !/0/.test(x)), 'totals route absent: the tiles show "—", never 0', t[0]);
  /* the sample file holds calls of 21/10 to 01/11: pick that range (the default is the last 7 days) */
  await page.fill('#callsUnified input[data-f=from]', '2026-10-21'); await page.dispatchEvent('#callsUnified input[data-f=from]', 'change');
  await page.waitForFunction(() => document.querySelectorAll('#xB .x-row[data-i] .c-cost:not(.none)').length > 0, null, { timeout: 15000 });
  ok(!!(await page.$('#xN:not([hidden])')) && (await page.$$('#xB .x-row[data-i]')).length > 20, 'calls-log absent: the sample file renders in the new list');
  const fx = await page.$$eval('#xB .x-row[data-i]', rs => rs.slice(0, 12).map(r => r.querySelector('.c-res .pill').textContent + ' ' + r.querySelector('.c-cost').textContent));
  ok(fx.some(x => /₪0\.\d\d/.test(x)) && fx.some(x => /—/.test(x)), 'fixture rows: pill and ₪ from the same rule', fx.slice(0, 4).join(' · '));
  ok(errs.length === 0, 'no page errors', errs.slice(0, 2).join(' | '));
  await page.screenshot({ path: path.join(shots, 'no-routes-1440.png') });
  await cx.close();
}
await browser.close(); server.close();
console.log('\n' + (n - fail) + '/' + n + ' checks passed');
process.exit(fail ? 1 : 0);
