// node scripts/client-file-ui-check.mjs [repo-root] [shots-dir]   (28/11: תיק לקוח; PW_PATH = playwright's index.mjs)
// next/client-file.html in a real browser. Every /api/client-file answer comes from the REAL Worker handler
// (worker/client-file.js handleClientFile) over a synthetic KV: nothing here imitates the server's answer.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = path.resolve(process.argv[2] || new URL('..', import.meta.url).pathname) + '/', shots = process.argv[3] || path.join(os.tmpdir(), 'client-file-shots'); fs.mkdirSync(shots, { recursive: true });
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const CF = await import(root + 'worker/client-file.js');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra !== '' ? '  [' + extra + ']' : '')); };

/* ── a synthetic client in a synthetic KV ── */
function kv() {
  const m = new Map(), md = new Map();
  return { m, md, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v, o = {}) => { m.set(k, String(v)); if (o.metadata) md.set(k, o.metadata); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '', cursor, limit = 1000 } = {}) => { const all = [...m.keys()].filter(k => k.startsWith(prefix)).sort(); const from = cursor ? Number(cursor) : 0; const done = from + limit >= all.length; return { keys: all.slice(from, from + limit).map(name => ({ name, metadata: md.get(name) })), list_complete: done, cursor: done ? undefined : String(from + limit) }; } };
}
const TOK = '0a1b2c3d-1111-4222-8333-444455556666', PHONE = '972501112233', NOW = Date.now(), DAY = 864e5;
const S = kv(); let seq = 0;
const set = (k, v) => S.m.set(k, typeof v === 'string' ? v : JSON.stringify(v));
function stream(ts, rec) {
  const day = CF.ilDay(ts), rand = 'r' + (seq++).toString(36).padStart(3, '0');
  const r = { id: `${day}-${ts}-${rand}`, at: new Date(ts).toISOString(), ts, kind: 'event', area: '', action: '', ok: true, token: '', phone: '', ip: '', country: '', ua: '', detail: '', data: null, hash: 'ab' + String(seq).padStart(6, '0') + 'f'.repeat(56), ...rec };
  S.m.set(`stream:${day}:${ts}:${rand}`, JSON.stringify(r)); S.md.set(`stream:${day}:${ts}:${rand}`, { k: r.kind, p: String(r.phone), t: String(r.token).slice(0, 8) });
}
const iso = ts => new Date(ts).toISOString();
const TR = 'Agent: שלום דנה, מדברת נועה מאישורי הגעה. רציתי לוודא שהרשימה מוכנה.\nUser: כן, העליתי אותה אתמול.\nAgent: מעולה, תודה רבה!';
const board = (path, body, who) => ({ kind: who === 'team' ? 'admin' : 'client', area: who === 'team' ? 'צוות בלוח לקוח' : 'לקוח', action: (who === 'team' ? '🛠 צוות: שלו · ' : '👤 הלקוח · ') + 'פעולה', token: TOK, ip: '5.29.14.7', country: 'IL', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) Safari',
  data: { path, body: { token: TOK, ...body }, chain_hash: 'c0ffee' + String(seq).padStart(4, '0') + 'a'.repeat(54), ...(who === 'team' ? { actor: 'צוות: שלו', actor_kind: 'admin-on-client', staff: 'shalev@example.com' } : { actor: 'הלקוח', actor_kind: 'client', via: 'pin', session: 'ab12cd34ef' }) } });
set('token:' + TOK, { phone: PHONE, name: 'דנה ויואב כהן', ref: 'R778' });
set('evmeta:' + TOK, { event: 'החתונה של דנה ויואב', occasion: 'חתונה', date: '2026-12-20', client: 'דנה ויואב כהן', client_phone: PHONE, plan: 'פרימיום', tier: '300' });
set('paid:' + TOK, { sum: 1790, desc: 'חבילת פרימיום', planText: 'פרימיום', at: iso(NOW - 9 * DAY) });
set('invoice:' + TOK, { url: 'https://invoice.example/10045', number: '10045', at: iso(NOW - 9 * DAY + 60e3) });
set('uploaded:' + TOK, iso(NOW - 8 * DAY));
set('listfp:' + TOK, { rows: 212, hash: '9f2c4a7711aa33cc55ee', file: 'guests.xlsx' });
set('consentok:' + TOK, { hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', id: '1-setup', at: iso(NOW - 8 * DAY + 5 * 60e3) });
set('consentidx:' + TOK, ['consent:' + TOK + ':1-setup']);
set('crm:n:client:' + TOK, [{ id: 'n1', text: 'ביקשה שלא נתקשר בשישי', author: 'shalev@example.com', at: iso(NOW - 3 * DAY) }]);
set('staffrole:shalev@example.com', { roles: ['client_comms'] });   /* the signed-in team member of this check */
const T0 = NOW - 2 * 3600e3;   /* today */
set(`log:${PHONE}:${T0}`, { dir: 'in', type: 'image', ch: 'client', text: 'זו ההזמנה שלנו, אפשר לשלוח איתה?', media: { id: '880011223344', mime: 'image/png', name: 'invite.png' }, id: 'wamid.A' });
set(`log:${PHONE}:${T0 + 60e3}`, { dir: 'out', type: 'text', ch: 'client', text: 'קיבלנו, ההזמנה נראית מצוין. נעדכן כשהיא מאושרת.', who: 'שלו', id: 'wamid.B', status: 'read', ok: true });
set(`log:${PHONE}:${T0 + 120e3}`, { dir: 'in', type: 'audio', ch: 'client', text: '', media: { id: '880011223355', mime: 'audio/ogg', name: '' }, id: 'wamid.C' });
set(`log:${PHONE}:${T0 + 180e3}`, { dir: 'in', type: 'document', ch: 'client', text: '', media: { id: '880011223366', mime: 'application/pdf', name: 'רשימה-מעודכנת.pdf' }, id: 'wamid.D' });
stream(T0 + 300e3, board('/api/send-date', { send: 'invite', date: '2026-12-03' }, 'client'));
stream(T0 + 420e3, board('/api/guest-edit', { gid: 'g7', name: 'רון לוי', phone: '052-7654321', seats: 3 }, 'client'));
stream(T0 + 421e3, { kind: 'event', area: 'לוח לקוח', action: 'המארח ערך פרטי אורח', token: TOK, detail: 'רון לוי · 0527654321 · 2 → רון לוי · 0527654321 · 3 מקומות' });
stream(T0 + 600e3, board('/api/send-date', { send: 'invite', date: '2026-12-05' }, 'team'));
stream(T0 + 700e3, { kind: 'call', area: 'נועה', action: 'שיחה', phone: PHONE, token: TOK, detail: TR, data: { call_id: 'call_0001abcdef0123456789', agent: 'נועה', duration_s: 95, outcome: 'נענתה', recording: '/rec/call_0001abcdef0123456789', recording_name: 'dana-2026.wav', summary: 'הלקוחה אישרה שהרשימה הועלתה.' } });
stream(T0 + 800e3, { kind: 'client', area: 'לקוח', action: '👁 צפייה בלוח הבקרה · הלקוח', token: TOK, ip: '5.29.14.7', data: { path: '/api/status', actor_kind: 'client', via: 'link' } });
stream(NOW - 4 * DAY, board('/api/send-date', { send: 'invite', date: '2026-12-01' }, 'client'));
stream(NOW - 9 * DAY + 2000, { kind: 'pay', area: 'תשלום', action: '💳 Grow IPN · 1790 ₪ · דנה', phone: '0501112233', data: { ipn: { asmachta: 'R778' } } });
stream(NOW - 8 * DAY + 5 * 60e3, { kind: 'consent', area: 'תקנון', action: 'הלקוח סימן אישור תקנון בסיום הגדרת האירוע', token: TOK, ip: '5.29.14.7', detail: 'קראתי את תנאי השימוש ואני מסכים/ה להם', data: { consent_id: '1-setup', chain_hash: 'cc'.repeat(32), terms: 'e3b0c44298fc' } });
for (let i = 0; i < 40; i++) stream(NOW - 1 * DAY - i * 1000, { kind: 'wa_out', area: 'שיר', token: TOK, phone: '97254' + String(1000000 + i) });
/* older days, so the page has something to scroll into */
for (let d = 12; d < 30; d += 2) stream(NOW - d * DAY, { kind: 'event', area: 'אזור אישי', action: 'כניסה לאזור האישי', phone: PHONE });
/* a long tail, so that a small read budget does not reach the end in one request */
for (let d = 14; d < 34; d++) for (let i = 0; i < 12; i++) stream(NOW - d * DAY - i * 60e3, { kind: 'client', area: 'לקוח', action: '👁 צפייה בלוח הבקרה · הלקוח', token: TOK, ip: '5.29.14.7', data: { path: '/api/status', actor_kind: 'client', via: 'link' } });

/* a bucket for the kept copy of a downloaded document (and the piece kept when a download stops at its budget) */
const R2 = (() => { const m = new Map(); const o = k => (m.has(k) ? { key: k, customMetadata: m.get(k).c, text: async () => m.get(k).v, arrayBuffer: async () => new TextEncoder().encode(m.get(k).v).buffer } : null);
  return { m, gets: 0, put: async (k, v, x = {}) => { m.set(k, { v: String(v), c: x.customMetadata }); }, get: async k => { R2.gets++; return o(k); }, head: async k => o(k), delete: async k => { m.delete(k); }, list: async ({ prefix = '' } = {}) => ({ objects: [...m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key, customMetadata: m.get(key).c })), truncated: false }) }; })();
const env = { ADMIN_KEY: 'test-key', RATE: S, AUDIT_R2: R2 };
const knob = { budget: 0 };
const accessLog = []; const seen = [];
const deps = { okJson: o => new Response(JSON.stringify(o), { status: 200 }), deny: (st, error) => new Response(JSON.stringify({ ok: false, error }), { status: st }), cors: () => ({}), isAdmin: (e, k) => k === 'test-key', stream: async (e, rec) => { accessLog.push(rec); },
  recordingLink: async (e, id) => 'https://go.ishur.io/rec/' + id + '?e=1&s=x' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const wav = (() => { const sr = 8000, nS = sr, b = Buffer.alloc(44 + nS * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + nS * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(nS * 2, 40); return b; })();
const mediaAsked = [], recAsked = [];

let browser; try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
async function open(viewport, scheme, url, user = 'shalev@example.com') {
  const cx = await browser.newContext({ viewport, locale: 'he-IL', colorScheme: scheme, acceptDownloads: true });
  await cx.addInitScript((sc) => { try { localStorage.setItem('ishur_calls_key', 'test-key'); localStorage.setItem('ishur_theme', sc); } catch (e) {} }, scheme);
  const page = await cx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await cx.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (u.protocol === 'blob:' || u.protocol === 'data:') return route.continue();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (u.pathname.startsWith('/rec/')) { if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors }); recAsked.push(u.pathname.slice(5)); return route.fulfill({ status: 200, contentType: 'audio/wav', headers: cors, body: wav }); }
    if (u.pathname === '/api/client-file/media') { mediaAsked.push(u.search); const sig = /[?&]s=[0-9a-f]{32}/.test(u.search) && /[?&]e=\d+/.test(u.search); const id = u.searchParams.get('id'); return route.fulfill({ status: sig ? 200 : 403, contentType: id === '880011223355' ? 'audio/wav' : id === '880011223366' ? 'application/pdf' : 'image/png', headers: cors, body: id === '880011223355' ? wav : png }); }
    if (!u.pathname.startsWith('/api/')) return route.abort();
    const json = (o, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(o) });
    if (rq.method() === 'OPTIONS') return json({});
    if (u.pathname === '/api/client-file') {
      let b = null; try { b = JSON.parse(rq.postData() || 'null'); } catch (e) {}
      seen.push(b);
      if (knob.budget && b && b.op === 'download') b = { ...b, budget: knob.budget };   /* a small budget, to see the page's "המשך" */
      /* the REAL handler; the gate's work (session → key + user header) is done here */
      let r; try { r = await CF.handleClientFile(new Request('https://go.ishur.io/api/client-file', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(user ? { 'x-ishur-user': user } : {}) }, body: JSON.stringify(b) }), env, '', deps); }
      catch (e) { console.log('  ! handler threw: ' + (e && e.stack || e)); return json({ ok: false, error: 'handler-threw' }, 500); }
      return route.fulfill({ status: r.status, contentType: 'application/json', headers: cors, body: await r.text() });
    }
    if (u.pathname === '/api/admin/home') return json({ results: [] });
    return json({ ok: false });
  });
  await page.goto(base + (url || '/next/client-file.html?t=' + TOK));
  return { cx, page, errs };
}
/* choose in a <select> the way a person does: through our own menu (assets/menu.js stands a button in for the control) */
async function pick(page, sel, text) {
  const btn = await page.evaluateHandle(q => { const el = document.querySelector(q); return [el.previousElementSibling, el.nextElementSibling, el.parentNode].find(x => x && x.classList && (x.classList.contains('im-btn') || x.hasAttribute('data-im-host'))) || null; }, sel);
  if (!btn.asElement()) return page.locator(sel).selectOption({ label: text });
  await btn.asElement().click(); await page.locator('.im-pop .im-o', { hasText: text }).first().click();
}
const noHScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.body.scrollWidth <= window.innerWidth + 1);

for (const [vw, vh] of [[1440, 900], [390, 844]]) for (const scheme of ['light', 'dark']) {
  const tag = vw + 'x' + vh + '-' + scheme;
  console.log('\nתיק לקוח ' + tag);
  accessLog.length = 0; seen.length = 0;
  const { cx, page, errs } = await open({ width: vw, height: vh }, scheme);
  /* ── the opening: the head only, nothing heavy ── */
  await page.waitForSelector('#cf-start:not([hidden])', { timeout: 15000 });
  await page.waitForTimeout(700);
  ok(seen.length === 1 && seen[0].op === 'head', 'opening the page asks for the head only', seen.map(b => b.op || 'timeline').join(','));
  ok(!seen.some(b => !b.op || b.op === 'timeline' || b.op === 'download'), 'page open triggers no timeline request');
  ok(await page.locator('#cf-tl .e').count() === 0 && await page.locator('#cf-live').isHidden(), 'no timeline on the screen');
  ok(await page.locator('#cf-id').innerText().then(t => t.includes('דנה ויואב כהן')) && await page.locator('#cf-id .st.ok').count() === 4, 'the head is there: identity and the four stamps');
  ok(await page.locator('#cf-dl-go').innerText().then(t => t.includes('הורדת ציר הזמן המלא')) && await page.locator('#cf-show').innerText() === 'הצגה כאן' && await page.locator('#cf-start').innerText().then(t => t.includes('טעינה מלאה, עשויה לקחת כמה שניות')), 'the two explicit actions, with the note');
  ok(accessLog.length === 1 && accessLog[0].data.op === 'head' && accessLog[0].data.user === 'shalev@example.com', 'the opening is in the access log');
  ok(await noHScroll(page), 'no horizontal scroll on the opening');
  await page.screenshot({ path: path.join(shots, 'client-file-' + tag + '-open.png') });
  /* ── the download ── */
  {
    R2.m.clear();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#cf-dl-go').click()]);
    const f = path.join(shots, 'timeline-' + tag + '.html'); await dl.saveAs(f); const doc = fs.readFileSync(f, 'utf8');
    const meta = await page.locator('#cf-dl-doc').evaluate(el => ({ doc: el.dataset.doc, sha: el.dataset.sha, count: Number(el.dataset.count), cached: el.dataset.cached }));
    const whole = await CF.buildTimeline(env, { token: TOK, budget: 4000, days: 45 }, {});
    ok(/^ishur-timeline-CF-\d{8}-[0-9A-F]{10}\.html$/.test(dl.suggestedFilename()) && meta.cached === '0', 'the full timeline downloads as one document', dl.suggestedFilename());
    ok(meta.count === whole.entries.length && whole.entries.every(e => doc.includes(e.id)), 'it holds every entry of the whole history', meta.count + '/' + whole.entries.length);
    ok(doc.includes(meta.sha) && doc.includes('ציר הזמן המלא של הלקוח') && doc.includes('id="internal-note"') && !/052-?7654321/.test(doc) && !doc.includes('shalev@example.com'), 'branded, hashed, marked internal, phones masked, no e-mail');
    ok(await page.locator('#cf-tl .e').count() === 0 && !seen.some(b => !b.op || b.op === 'timeline'), 'downloading does not load the timeline onto the screen');
    const g0 = R2.gets; const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('#cf-dl-go').click()]);
    await dl2.path();
    ok(await page.locator('#cf-dl-doc').getAttribute('data-cached') === '1' && await page.locator('#cf-dl-doc').getAttribute('data-sha') === meta.sha && R2.gets - g0 === 1, 'a second download comes from the kept copy (one R2 read)', R2.gets - g0);
    /* narrowed: only the client's actions, one subject */
    await page.locator('#cf-d-oc').check(); await pick(page, '#cf-d-topic', 'כל השינויים ב: מועדי השליחה');
    const [dl3] = await Promise.all([page.waitForEvent('download'), page.locator('#cf-dl-go').click()]);
    const f3 = path.join(shots, 'timeline-narrow-' + tag + '.html'); await dl3.saveAs(f3); const d3 = fs.readFileSync(f3, 'utf8');
    ok(await page.locator('#cf-dl-doc').getAttribute('data-count') === '2' && d3.includes('כל השינויים ב: מועדי השליחה') && d3.includes('רק פעולות הלקוח') && !d3.includes('צוות: shalev'), '"רק פעולות הלקוח" + "כל השינויים ב: מועדי השליחה" → the client\'s two changes', await page.locator('#cf-dl-doc').getAttribute('data-count'));
    await page.locator('#cf-d-oc').uncheck(); await pick(page, '#cf-d-topic', 'הכול');
    /* the hard budget: a clear partial message and "המשך" */
    R2.m.clear(); knob.budget = 200;
    await page.locator('#cf-dl-go').click();
    await page.waitForSelector('#cf-dl-part', { timeout: 15000 });
    ok(await page.locator('#cf-dl-part').innerText().then(t => t.includes('הקריאה נעצרה') && t.includes('המסמך עוד לא מלא')) && await page.locator('#cf-dl-more').innerText() === 'המשך', 'over the budget: a clear partial message with "המשך"');
    if (vw < 700) await page.screenshot({ path: path.join(shots, 'client-file-' + tag + '-partial.png') });
    let rounds = 0, got = null;
    while (rounds++ < 30 && !got) { const w = page.waitForEvent('download', { timeout: 4000 }).catch(() => null); await page.locator('#cf-dl-more').click(); got = await w; if (!got) await page.waitForSelector('#cf-dl-more', { timeout: 8000 }); }
    ok(!!got && await page.locator('#cf-dl-doc').getAttribute('data-count') === String(meta.count) && await page.locator('#cf-dl-doc').getAttribute('data-sha') === meta.sha, '"המשך" goes on until the same whole document is ready', 'rounds ' + rounds);
    knob.budget = 0;
    ok(await noHScroll(page), 'no horizontal scroll with the download result');
  }
  /* ── "הצגה כאן": the deliberate click ── */
  accessLog.length = 0; seen.length = 0;
  await page.locator('#cf-show').click();
  await page.waitForSelector('#cf-tl .e', { timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('#cf-more .sk'), null, { timeout: 15000 });
  ok(await page.evaluate(sc => (document.documentElement.getAttribute('data-theme') === 'dark') === (sc === 'dark'), scheme), 'theme follows ' + scheme);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok(scheme === 'dark' ? bg === 'rgb(19, 23, 20)' : bg === 'rgb(251, 250, 247)', 'page background is the ' + scheme + ' one', bg);
  /* header */
  const idText = await page.locator('#cf-id').innerText();
  ok(idText.includes('דנה ויואב כהן') && idText.includes('0501112233') && idText.includes('החתונה של דנה ויואב'), 'identity: name, phone, event');
  ok(await page.locator('#cf-id .st.ok').count() === 4, 'four stamps are on (terms, paid, list, event date)', await page.locator('#cf-id .st.ok').count());
  ok(idText.includes('תקנון אושר') && idText.includes('גרסה e3b0c44298fc') && idText.includes('1790') && idText.includes('212 שורות') && idText.includes('2026-12-20'), 'stamps carry date / version / sum / rows');
  ok(await page.locator('#cf-id a[href*="consent.html?t="]').count() === 1, 'the consent proof link');
  /* mixed kinds */
  const kinds = await page.evaluate(() => [...new Set([...document.querySelectorAll('#cf-tl .e')].map(e => e.dataset.kind))]);
  ok(['message', 'call', 'action', 'view', 'payment', 'invoice', 'consent', 'upload', 'note', 'service'].every(k => kinds.includes(k)), 'the timeline holds mixed kinds', kinds.join(','));
  ok(await page.locator('#cf-tl .day').count() >= 4, 'grouped by day', await page.locator('#cf-tl .day').count());
  const order = await page.evaluate(() => [...document.querySelectorAll('#cf-tl .e')].map(e => Number(/^[a-z](\d+)_/.exec(e.dataset.id)[1])));
  ok(order.every((t, i) => !i || order[i - 1] >= t), 'newest first');
  /* media bubble */
  const img = page.locator('#cf-tl .bub.in img').first();
  await img.scrollIntoViewIfNeeded(); await page.waitForFunction(() => { const i = document.querySelector('#cf-tl .bub.in img'); return i && i.complete; }, null, { timeout: 8000 }).catch(() => {});   /* images load lazily: on a phone the bubble starts below the fold */
  ok(await img.count() === 1 && await img.evaluate(el => el.complete && el.naturalWidth > 0), 'an image the client sent is shown inside the bubble');
  ok(mediaAsked.some(q => /id=880011223344/.test(q) && /s=[0-9a-f]{32}/.test(q)), 'the image came through a signed link');
  ok(await page.locator('#cf-tl .bub.in .recp[data-rec="880011223355"]').count() === 1, 'a voice note is played by our player');
  ok(await page.locator('#cf-tl .bub.in a.file').innerText().then(t => t.includes('רשימה-מעודכנת.pdf')), 'a file is downloadable by its name');
  ok(await page.locator('#cf-tl .bub.out').first().innerText().then(t => t.includes('קיבלנו') && t.includes('נקרא')), 'our reply bubble with its delivery state');
  /* action: before → after + who */
  const acts = page.locator('#cf-tl .e[data-kind=action]', { hasText: 'שינוי מועד שליחה' });
  ok(await acts.count() === 3, 'three send-date changes', await acts.count());
  const team = acts.nth(0), client = acts.nth(1);
  ok(await team.locator('.bdg.team').innerText() === 'צוות: shalev', 'badge: the team member', await team.locator('.bdg').innerText());
  ok(await client.locator('.bdg.client').innerText() === 'הלקוח', 'badge: the client');
  ok(await client.locator('.chg .bf').innerText().then(t => t.includes('2026-12-01')) && await client.locator('.chg .af').innerText().then(t => t.includes('2026-12-03')), 'before → after on the client\'s change');
  const ge = page.locator('#cf-tl .e[data-kind=action]', { hasText: 'עריכת פרטי אורח' }).first();
  ok(await ge.locator('.oc').innerText().then(t => t.includes('נרשם ביומן') && t.includes('המארח ערך פרטי אורח')) && await ge.locator('.rq').count() === 1, 'the journal line sits inside its action, and the action says it is the request as received');
  ok(await page.locator('#cf-tl .e', { hasText: 'המארח ערך פרטי אורח' }).count() === 1, 'the journal line is not a second entry');
  ok(await team.locator('.chg .bf').innerText().then(t => t.includes('2026-12-03')) && await team.locator('.chg .af').innerText().then(t => t.includes('2026-12-05')), 'before → after on the team\'s change');
  await client.locator('button.more').click();
  const xt = await client.locator('.xt').innerText();
  ok(xt.includes('5.29.14.7') && xt.includes('ab12cd34ef') && xt.includes('כניסה בקוד אישי') && xt.includes('iPhone'), 'details: IP, device, session, how they signed in');
  /* call expand */
  const call = page.locator('#cf-tl .e[data-kind=call]').first();
  ok(await call.locator('.recp[data-rec="call_0001abcdef0123456789"]').count() === 1, 'the call row has the recording player');
  await call.locator('button.more').click();
  ok(await call.locator('.xt .turn').count() === 3 && await call.locator('.xt .turn.agent').count() === 2, 'the call expands to the transcript, turn by turn', await call.locator('.xt .turn').count());
  await call.locator('.recp .rp-play').click();
  await page.waitForFunction(() => document.querySelector('.e[data-kind=call] .recp').getAttribute('data-state') !== 'loading', null, { timeout: 8000 }).catch(() => {});
  ok(recAsked.includes('call_0001abcdef0123456789'), 'play fetches the recording');
  if (await page.locator('#cf-next').count()) {
    const before = await page.locator('#cf-tl .e').count();
    await page.locator('#cf-next').scrollIntoViewIfNeeded(); await page.locator('#cf-next').click().catch(() => {});
    await page.waitForFunction(n => document.querySelectorAll('#cf-tl .e').length > n || !document.querySelector('#cf-next'), before, { timeout: 15000 }).catch(() => {});
  }
  await page.waitForFunction(() => !document.querySelector('#cf-more .sk'), null, { timeout: 20000 }).catch(() => {});
  ok(await page.locator('#cf-tl .e').count() > 17 && await call.locator('.xt.open .turn').count() === 3, 'older days are added below; the open transcript stays open', await page.locator('#cf-tl .e').count());
  ok(seen.filter(b => b && b.cursor).length > 0 && accessLog.filter(x => x.data.cont).length === seen.filter(b => b && b.cursor).length, 'every further window is in the access log too');
  await page.evaluate(() => window.scrollTo(0, 0));
  ok(await noHScroll(page), 'no horizontal scroll');
  await page.screenshot({ path: path.join(shots, 'client-file-' + tag + '.png'), fullPage: false });
  /* access log */
  ok(accessLog.filter(x => !x.data.cont).length === 1 && accessLog[0].data.op === 'timeline' && accessLog[0].data.user === 'shalev@example.com' && accessLog[0].token === TOK && accessLog[0].area === 'תיק לקוח', 'showing the timeline wrote one access line with the user', accessLog.length);

  /* filters */
  await page.locator('#cf-oc').click();
  await page.waitForFunction(() => document.querySelector('#cf-tl').getAttribute('aria-busy') === 'false' && !document.querySelector('#cf-more .sk'), null, { timeout: 15000 });
  const actors = await page.evaluate(() => [...new Set([...document.querySelectorAll('#cf-tl .e')].map(e => e.dataset.actor))]);
  ok(actors.length === 1 && actors[0] === 'client', '"רק פעולות הלקוח" leaves only the client', actors.join(','));
  ok(seen.some(b => b && b.only_client === true), 'the filter is applied by the server');
  await page.locator('#cf-oc').click();
  await page.locator('#cf-dp').click();
  await page.waitForFunction(() => document.querySelector('#cf-dp').classList.contains('on') && document.querySelector('#cf-tl').getAttribute('aria-busy') === 'false' && !document.querySelector('#cf-more .sk') && document.querySelectorAll('#cf-tl .e').length > 0, null, { timeout: 15000 });
  const dk = await page.evaluate(() => [...new Set([...document.querySelectorAll('#cf-tl .e')].map(e => e.dataset.kind))]);
  ok(!dk.includes('view') && !dk.includes('message') && dk.includes('action') && dk.includes('payment'), '"רלוונטי למחלוקת": changes, payment, consent; no views or chat', dk.join(','));
  await page.locator('#cf-dp').click();
  /* search */
  await page.locator('#cf-q').fill('ההזמנה נראית מצוין');
  await page.waitForFunction(() => document.querySelectorAll('#cf-tl .e').length === 1 && !document.querySelector('#cf-more .sk'), null, { timeout: 15000 }).catch(() => {});
  ok(await page.locator('#cf-tl .e').count() === 1 && await page.locator('#cf-tl .e').first().getAttribute('data-kind') === 'message', 'search finds the one message', await page.locator('#cf-tl .e').count());
  await page.locator('#cf-q').fill('אין-דבר-כזה-בתיק');
  await page.waitForFunction(() => /לא נמצאו רשומות/.test(document.querySelector('#cf-more').textContent), null, { timeout: 20000 }).catch(() => {});
  ok(await page.locator('#cf-more').innerText().then(t => t.includes('לא נמצאו רשומות')), 'an empty search says so');
  await page.locator('#cf-q').fill('');
  await page.waitForFunction(() => document.querySelectorAll('#cf-tl .e').length > 8 && !document.querySelector('#cf-more .sk'), null, { timeout: 15000 });
  ok(await noHScroll(page), 'no horizontal scroll after filtering');

  /* export: two chosen entries → a document with them and the hash */
  const a1 = page.locator('#cf-tl .e[data-kind=action]', { hasText: 'שינוי מועד שליחה' }).nth(1), a2 = page.locator('#cf-tl .e[data-kind=action]', { hasText: 'עריכת פרטי אורח' }).first();
  const id1 = await a1.getAttribute('data-id'), id2 = await a2.getAttribute('data-id');
  await a1.locator('.ck input').check(); await a2.locator('.ck input').check();
  await page.locator('#cf-xb').click();
  ok(await page.locator('#cf-x-sel').innerText() === 'הרשומות שסומנו (2)', 'the export menu counts the selection');
  if (vw < 700) await page.screenshot({ path: path.join(shots, 'client-file-' + tag + '-export-menu.png') });
  await page.locator('#cf-x-sel').click();
  await page.waitForSelector('#cf-doc', { timeout: 15000 });
  const meta = await page.locator('#cf-doc').evaluate(el => ({ doc: el.dataset.doc, sha: el.dataset.sha, count: el.dataset.count }));
  ok(/^CF-\d{8}-[0-9A-F]{10}$/.test(meta.doc) && /^[0-9a-f]{64}$/.test(meta.sha) && meta.count === '2', 'the document has an id, a SHA-256 and 2 entries', meta.doc);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#cf-dl').click()]);
  const file = path.join(shots, 'export-' + tag + '.html'); await dl.saveAs(file);
  const doc = fs.readFileSync(file, 'utf8');
  ok(dl.suggestedFilename() === 'ishur-tiud-' + meta.doc + '.html', 'downloaded under the document id', dl.suggestedFilename());
  ok(doc.includes(id1) && doc.includes(id2), 'the document contains the selected entries');
  ok(doc.includes(meta.sha) && doc.includes(meta.doc), 'the document carries its id and hash');
  ok(doc.includes('dir="rtl"') && doc.includes('תיעוד פעולות') && doc.includes('דנה ויואב כהן'), 'Hebrew RTL document with the client header');
  ok(!/052-?7654321|972527654321/.test(doc) && doc.includes('052•••••21'), 'the guest\'s phone is masked in the document');
  ok(doc.includes('5.29.14.7') && doc.includes('UTC'), 'timestamp (Israel + UTC) and the client\'s IP');
  ok(!doc.includes('shalev@example.com'), 'no team e-mail in the document');
  ok(accessLog.some(x => x.data.op === 'export' && x.data.sha256 === meta.sha), 'the export is in the access log');
  /* the document itself renders, with no horizontal scroll */
  const dp = await cx.newPage(); await dp.setContent(doc);   /* the downloaded file itself, as it was saved */
  ok(await dp.locator('section.e').count() === 2 && await dp.locator('#doc-hash').innerText() === meta.sha, 'the document opens: two entries and the hash at its foot');
  ok(await dp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'the document has no horizontal scroll');
  await dp.screenshot({ path: path.join(shots, 'export-' + tag + '.png') }); await dp.close();
  ok(await noHScroll(page), 'no horizontal scroll with the export result');
  ok(errs.length === 0, 'no page errors', errs.join(' | '));
  await cx.close();
}

/* deep link, role denial, the open form */
{
  console.log('\nקישור ישיר, הרשאה, טופס פתיחה');
  const entryId = await (async () => { const r = await CF.buildTimeline(env, { token: TOK, budget: 4000, days: 45 }, {}); return r.entries.find(e => e.kind === 'payment').id; })();
  seen.length = 0;
  const a = await open({ width: 1440, height: 900 }, 'light', '/next/client-file.html?t=' + TOK + '#e=' + entryId);
  await a.page.waitForSelector('#cf-start:not([hidden])', { timeout: 15000 }); await a.page.waitForTimeout(600);
  ok(seen.every(b => b.op === 'head') && await a.page.locator('#cf-tl .e').count() === 0 && await a.page.locator('#cf-show').innerText() === 'הצג את הרשומה', 'a deep link does not load by itself: it offers "הצג את הרשומה"');
  await a.page.locator('#cf-show').click();
  await a.page.waitForSelector('#e-' + entryId + '.hit', { timeout: 15000 }).catch(() => {});
  ok(await a.page.locator('#e-' + entryId + '.hit').count() === 1, 'a deep link opens at its entry and marks it');
  ok(await a.page.locator('#e-' + entryId).evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }), 'the entry is in view');
  await a.cx.close();
  const b = await open({ width: 390, height: 844 }, 'light', null, 'host@example.com');
  S.m.set('staffrole:host@example.com', JSON.stringify({ roles: ['staff'] }));
  await b.page.reload();
  await b.page.waitForSelector('#cf-msg .note.warn', { timeout: 15000 });
  ok(await b.page.locator('#cf-msg').innerText().then(t => t.includes('אין לך הרשאה')) && await b.page.locator('#cf-tl .e').count() === 0 && await b.page.locator('#cf-start').isHidden() && await b.page.locator('#cf-id').innerText() === '', 'a team member without the role sees no file, no head and no actions');
  await b.cx.close();
  const c = await open({ width: 390, height: 844 }, 'dark', '/next/client-file.html');
  await c.page.waitForSelector('#cf-open');
  ok(await c.page.locator('#cf-who').count() === 1 && await noHScroll(c.page), 'with no client in the link the page asks which one');
  await c.cx.close();
}
await browser.close(); server.close();
console.log(`\n${n - fail}/${n} checks passed` + (fail ? ` · ${fail} FAILED` : ''));
process.exit(fail ? 1 : 0);
