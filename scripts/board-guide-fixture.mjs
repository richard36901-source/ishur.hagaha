// Shared by scripts/board-guide-check.mjs and scripts/board-guide-video.mjs.
// Serves the repo and answers every /api/ call of the client board with an invented event (נועה ויונתן), built by the
// worker's own buildDashboard so the page gets the real /api/status shape. Nothing here is a real client or guest.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
export const ROOT = process.env.GUIDE_ROOT || new URL('..', import.meta.url).pathname;
export const PW = process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
export const TOKEN = 'aaaaaaaa-1111-4222-8333-444444444444';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.webm': 'video/webm' };

export async function serve() {
  const server = http.createServer((q, r) => {
    const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
    if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; }
    const st = fs.statSync(p), head = { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store', 'accept-ranges': 'bytes' };
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
    if (m) { const a = +m[1], b = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1; r.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1 }); fs.createReadStream(p, { start: a, end: b }).pipe(r); }
    else { r.writeHead(200, { ...head, 'content-length': st.size }); fs.createReadStream(p).pipe(r); }
  });
  await new Promise(res => server.listen(0, '127.0.0.1', res));
  return { server, base: 'http://127.0.0.1:' + server.address().port };
}

const day = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + d * 864e5));
const NAMES = ['משפחת כהן', 'דנה לוי', 'משפחת פרץ', 'רות אברהם', 'משפחת ביטון', 'יעל שרון', 'משפחת אזולאי', 'עומר ניסים', 'משפחת מלכה', 'שירה גבאי', 'משפחת אוחיון', 'איתן ברק',
  'משפחת חדד', 'ליאור עמר', 'משפחת סבן', 'טל רוזן', 'אורי בר', 'גיא דדון', 'מיכל סגל', 'יוסי מזרחי', 'משפחת אלון', 'נטע פרידמן', 'משפחת קדוש', 'אבי שמש', 'הילה נחום', 'דוד טל'];
const STATUS = i => i < 14 ? ['מגיע', 1 + (i * 3) % 5] : i < 17 ? ['לא מגיע', 0] : i < 19 ? ['מתלבט', 0] : ['', 0];
const evRow = tok => { const r = Array(47).fill(''); r[1] = tok; r[2] = 'נועה'; r[3] = '0500000001'; r[4] = 'אולם הגן הקסום'; r[5] = 'חתונה'; r[6] = day(21); r[7] = 'כן'; r[31] = 'הכל כלול'; r[34] = 'החתונה של נועה ויונתן'; r[39] = day(-9); r[40] = day(7); return r; };
const gRow = (tok, i) => { const r = Array(47).fill(''), s = STATUS(i); r[2] = process.env.GUIDE_NOID ? '' : 'G' + i; r[3] = NAMES[i]; r[4] = '05000000' + String(10 + i); r[5] = '1'; r[13] = s[1] ? String(s[1]) : ''; r[15] = s[0]; r[28] = tok; return r; };

const INVITE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="#0F4C35"/><rect x="28" y="28" width="544" height="744" fill="none" stroke="#C7AE7A" stroke-width="2"/><rect x="40" y="40" width="520" height="720" fill="#FBF8F1"/>
<text x="300" y="230" text-anchor="middle" font-family="Georgia,serif" font-size="30" fill="#8A6D2F">Save the Date</text><text x="300" y="360" text-anchor="middle" font-family="Georgia,serif" font-size="74" fill="#0F4C35" direction="rtl">נועה ויונתן</text>
<path d="M220 420h160" stroke="#C7AE7A" stroke-width="2"/><text x="300" y="500" text-anchor="middle" font-family="Georgia,serif" font-size="34" fill="#374151" direction="rtl">מתחתנים</text><text x="300" y="590" text-anchor="middle" font-family="Georgia,serif" font-size="28" fill="#6b7280" direction="rtl">אולם הגן הקסום · רמת גן</text></svg>`;

/* the /api/status answer. o.staff → the worker recognised a team member; o.over → the event is behind us */
export async function status(o = {}) {
  const { buildDashboard } = await import(path.join(ROOT, 'worker/dashboard.js'));
  const raw = { events: { values: [evRow(TOKEN)] }, guests: { values: NAMES.map((_, i) => gRow(TOKEN, i)) } };
  if (o.over) raw.events.values[0][6] = day(-3);
  const s = buildDashboard(TOKEN, raw, 0, { 1: NAMES.length, 2: 0 });
  s.media = { image_url: '/__guide/invite.svg', editable: true, first_send: day(-9) };
  s.extra = { label: 'הסעה מתל אביב', q: 'צריכים הסעה מתל אביב?', yes: [{ name: 'משפחת כהן', seats: 4 }, { name: 'דנה לוי', seats: 2 }, { name: 'יעל שרון', seats: 2 }], yes_seats: 8, no: 9 };
  /* the questions that are on, with a few answers: the board draws a section per question (assets/board-modules.js) */
  s.followups = { steps: [{ key: 'shuttle', label: 'הסעה', q: 'צריכים הסעה מתל אביב?', options: ['כן', 'לא'] }, { key: 'food', label: 'מנה', q: 'איזו מנה תרצו?', options: ['רגיל', 'צמחוני', 'טבעוני', 'ללא גלוטן'] }],
    answers: { G0: { shuttle: 'כן', food: 'רגיל' }, G1: { shuttle: 'כן', food: 'צמחוני' }, G2: { shuttle: 'לא', food: 'רגיל' }, G3: { food: 'טבעוני' }, G5: { shuttle: 'כן', food: 'רגיל' } } };
  if (o.staff) s.viewer = { staff: true, name: 'צוות לדוגמה' };
  return s;
}
const SETTINGS = { ok: true, settings: { parents: {}, names: {}, questions: { shuttle: { on: true, details: 'יציאה מרכבת מרכז ב-18:00' }, food: { on: true }, custom: { on: false, q: '' } }, call_window: null, gift_on_yes: true, guest_name: true },
  legal: { start: '10:00', end: '20:30', fri_start: '09:30', fri_end: '13:00' }, food_options: ['רגיל', 'צמחוני', 'טבעוני', 'ללא גלוטן'], intro: '' };

/* route(page, base, o): every request that is not the local site is answered here or dropped */
export async function route(page, base, o = {}) {
  const st = await status(o);
  const seen = []; page.__guideReq = seen;
  await page.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.origin === base) {
      if (u.pathname === '/__guide/invite.svg') return r.fulfill({ contentType: 'image/svg+xml', body: INVITE_SVG });
      seen.push(u.pathname);
      if (o.block && o.block.test(u.pathname)) return r.abort();
      return r.continue();
    }
    if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname) && o.fonts) return r.continue();
    if (!u.pathname.startsWith('/api/')) return r.abort();
    let j = { ok: true };
    if (u.pathname === '/api/status') j = st;
    else if (u.pathname === '/api/event-settings') j = SETTINGS;
    else if (u.pathname === '/api/account/me') j = { ok: true, phone: '972500000001', today: day(0), pin: '4827', events: [{ token: TOKEN, name: 'החתונה של נועה ויונתן', occasion: 'חתונה', date: day(21), venue: 'אולם הגן הקסום', city: '', past: false, next: 'none', review: {}, dashboard_url: 'dashboard.html?t=' + TOKEN, stats: { total: NAMES.length, yes: 14, no: 3, pending: 9 } }], credit: { balance_ils: 0, entries: [] }, contact: {} };
    else if (u.pathname === '/api/giftlinks') j = { ok: true, bit: '', paybox: '', on: false, stats: {} };
    else if (u.pathname === '/api/addon-quote') j = { ok: true, token: TOKEN, total: NAMES.length, unanswered: 7, free_guests: 10, items: { extrasend_unanswered: { label: 'שליחה נוספת למתלבטים', n: 7, price: 22 }, calls: { label: 'סבב שיחות למתלבטים', n: 7, price: 40 } } };
    return r.fulfill({ json: j, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
}
export const URLS = { demo: '/dashboard.html?demo=1&sample=1', board: '/dashboard.html?t=' + TOKEN, account: '/account.html' };
