// The made-up world and the local server behind scripts/staff-polish-check.mjs (05/12/2026).
// The staff page (crew.html) and the hostess screen (next/calendar.html) are served from this checkout; /api/crew,
// /api/crew-doc, /api/hostess-pay and /api/hostess-receipt are answered by the REAL routes over an in-memory KV, and
// /api/journal-hostess by a small stand-in that reads and writes the same keys the real one does (the real one lives
// inside worker/index.js and needs the events sheet). Nothing leaves the machine: no message, no call, no network.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { crewRoute, crewDocRoute, accessOf, ilEpoch } from '../worker/crew.js';
import { handleHostessPay, handleReceiptUpload, handleReceiptGet, syncShift } from '../worker/hostess-pay.js';
import { okJson, deny, isAdmin, kvPrefix } from '../worker/lib.js';

export const root = new URL('..', import.meta.url).pathname;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const J = JSON.stringify;
export const NOW = ilEpoch('2027-01-13', '11:00');   /* a Wednesday */
export const DANA = '972500000011', MAYA = '972500000012', NOGA = '972500000013', HILA = '972500000021', SHIR = '972500000022', TAMAR = '972500000023', SID = 'a'.repeat(24);
export const WHO = { owner: 'richardtomskiy@gmail.com', manager: 'shalevdrix3@gmail.com', rep: 'dana@example.test', nobody: 'nobody@example.test' };

export function kv(init = {}) { const m = new Map(Object.entries(init)), meta = new Map(); return { m,
  get: async (k, o) => (m.has(k) ? (o && (o.type === 'arrayBuffer' || o === 'arrayBuffer') && typeof m.get(k) === 'string' ? new TextEncoder().encode(m.get(k)).buffer : m.get(k)) : null),
  put: async (k, v, o) => { m.set(k, v); if (o && o.metadata) meta.set(k, o.metadata); else meta.delete(k); }, delete: async k => { m.delete(k); meta.delete(k); },
  getWithMetadata: async k => (m.has(k) ? { value: m.get(k), metadata: meta.get(k) || null } : { value: null, metadata: null }),
  list: async ({ prefix }) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name, metadata: meta.get(name) })), list_complete: true }) }; }

/* the month of events the hostess screen shows (the real route builds this from the events sheet) */
export const EVENTS = [
  { tok8: 'aaaaaaaa', date: '2027-01-05', name: 'חתונת כהן', city: 'אשדוד', time: '19:00', need: 1, occasion: 'חתונה', buyer: 'רון כהן', phone: '972500000101' },
  { tok8: '99999999', date: '2027-01-09', name: 'בת מצווה אברהם', city: 'רחובות', time: '18:30', need: 1 },
  { tok8: 'bbbbbbbb', date: '2027-01-13', name: 'בר מצווה לוי', city: 'חולון', time: '18:00', need: 1, venue: 'אולמי הדקל' },
  { tok8: 'dddddddd', date: '2027-01-14', name: 'חתונת פרץ', city: 'נתניה', time: '19:00', need: 2, occasion: 'חתונה', buyer: 'גל פרץ', phone: '972500000102' },
  { tok8: 'eeeeeeee', date: '2027-01-16', name: 'אירוע eeeeeeee', city: 'תל אביב', time: '', need: 1, state: 'bought' },
  { tok8: 'cccccccc', date: '2027-01-21', name: 'חתונת מזרחי', city: 'חיפה', time: '19:30', need: 1 },
  { tok8: 'ffffffff', date: '2027-01-24', name: 'ברית משפחת דיין', city: 'ירושלים', time: '11:00', need: 0 },
];

/* opts.empty: owner and manager only, nobody else yet (the empty states) */
export async function world(opts = {}) {
  const st = kv({
    ['user:' + WHO.owner]: J({ email: WHO.owner, name: 'ריצארד', role: 'owner', pages: 'all', active: true }), ['user:' + WHO.manager]: J({ email: WHO.manager, name: 'שלו', role: 'staff', pages: 'all', active: true }),
    ['user:' + WHO.rep]: J({ email: WHO.rep, name: 'דנה', role: 'staff', pages: ['sales'], active: true }), ['user:' + WHO.nobody]: J({ email: WHO.nobody, name: 'אורח', role: 'staff', pages: [], active: true }),
  });
  if (opts.empty) return st;
  const put = (k, v) => st.put(k, J(v));
  await put('caller:' + DANA, { name: 'דנה לדוגמה', email: WHO.rep, active: true }); await put('caller:' + MAYA, { name: 'מאיה לדוגמה', email: 'maya@example.test', active: true }); await put('caller:' + NOGA, { name: 'נגה לדוגמה', email: 'noga@example.test', active: true });
  await put('staff:' + HILA, { name: 'הילה לדוגמה', g: 'f', sid: SID }); await st.put('staffsid:' + SID, HILA); await put('staff:' + SHIR, { name: 'שיר לדוגמה', g: 'f', sid: 'b'.repeat(24) }); await put('staff:' + TAMAR, { name: 'תמר לדוגמה', g: 'f', sid: 'c'.repeat(24) });
  await put('crewpay:' + DANA, { mode: 'hour', rate: 50 }); await put('crewpay:' + NOGA, { mode: 'hour', rate: 55 });   /* מאיה: no rate yet */
  await put('hostpay:' + HILA, { mode: 'event', rate: 1450 }); await put('hostpay:' + SHIR, { mode: 'hour', rate: 60 });   /* תמר: no rate yet */
  await put('crewavail:r' + DANA, { weekly: { 0: [{ from: '10:00', to: '15:00' }] }, ex: { '2027-01-19': 'off' } }); await put('hostunavail:' + HILA, ['2027-01-18']); await put('hostunavail:' + TAMAR, ['2027-01-14']);
  await put('crewshift:2027-01', [
    { id: '1'.repeat(12), pid: 'r' + DANA, date: '2027-01-13', from: '09:00', to: '13:00', note: 'לידים חמים' }, { id: '5'.repeat(12), pid: 'r' + MAYA, date: '2027-01-13', from: '14:00', to: '18:00' },
    { id: '2'.repeat(12), pid: 'r' + DANA, date: '2027-01-14', from: '10:00', to: '14:00' }, { id: '3'.repeat(12), pid: 'r' + MAYA, date: '2027-01-14', from: '12:00', to: '16:00' },
    { id: '6'.repeat(12), pid: 'r' + NOGA, date: '2027-01-17', from: '10:00', to: '14:00' }, { id: '4'.repeat(12), pid: 'r' + DANA, date: '2027-01-19', from: '10:00', to: '12:00' }]);
  await put('crewaudit:2027-01', [{ at: '2027-01-12T09:00:00.000Z', by: WHO.manager, pid: 'r' + DANA, date: '2027-01-11', was: { in: '10:00', out: '22:00' }, now: { in: '10:00', out: '15:30' }, reason: 'שכחה לצאת מהמשמרת' }]);
  const log = async (ph, date, a, b, by) => { const tin = ilEpoch(date, a); await st.put(`callshiftlog:2027-01:${ph}:${tin}`, '1', { metadata: { in: tin, out: ilEpoch(date, b), by } }); };
  await log(DANA, '2027-01-11', '10:00', '15:30', 'fix:' + WHO.manager); await log(DANA, '2027-01-12', '10:00', '14:00', WHO.rep); await log(MAYA, '2027-01-10', '12:00', '16:15', 'maya@example.test'); await log(NOGA, '2027-01-07', '09:00', '15:00', 'noga@example.test');
  await put('callshift:' + DANA, { in: ilEpoch('2027-01-13', '09:04'), by: WHO.rep });   /* דנה is on shift right now */
  const asg = async (ph, tok8, extra = {}) => { const e = EVENTS.find(x => x.tok8 === tok8); await put('hostassign:' + tok8, [...new Set([...(JSON.parse(st.m.get('hostassign:' + tok8) || '[]')), ph])]);
    await syncShift({ RATE: st }, { tok8, phone: ph, on: true, date: e.date, name: e.name, city: e.city }); if (Object.keys(extra).length) await put(`hostshift:${tok8}:${ph}`, { ...JSON.parse(st.m.get(`hostshift:${tok8}:${ph}`)), ...extra }); };
  await asg(HILA, 'aaaaaaaa', { in: '18:00', out: '23:30', paid: { at: '2027-01-07T10:00:00.000Z', by: 'ניהול' } });   /* a paid one */
  await asg(SHIR, '99999999', { in: '17:30', out: '23:00' });                                                      /* worked, not paid yet */
  await asg(HILA, 'bbbbbbbb'); await asg(SHIR, 'cccccccc');
  await st.put(`stafflog:2027-01-05:${ilEpoch('2027-01-05', '18:00')}:${HILA}`, '1', { metadata: { k: 'arrive', t: '18:00' } });
  return st;
}

/* runs before every other script of a page: who is "signed in", the theme, and every error the page throws or logs */
const INJECT = `<script>(function(){var q=new URLSearchParams(location.search),as=q.get('as');try{localStorage.clear();if(as)localStorage.setItem('ishur_calls_key','us.'+as);if(q.get('theme'))localStorage.setItem('ishur_theme',q.get('theme'));}catch(e){}
window.__errs=[];function put(m){window.__errs.push(String(m));document.documentElement.setAttribute('data-errs',window.__errs.join(' | '));}
window.addEventListener('error',function(e){put('error: '+(e.message||(e.target&&(e.target.src||e.target.href))||'?'));},true);window.addEventListener('unhandledrejection',function(e){put('rejection: '+(e.reason&&e.reason.message||e.reason));});
var ce=console.error;console.error=function(){put('console.error: '+[].slice.call(arguments).join(' '));ce.apply(console,arguments);};})();</script>`;

/* → {base, calls, close(), set store(v)}. `state.store` can be swapped between checks. */
export async function serve(state) {
  const calls = [];
  const env = () => ({ RATE: state.store, ADMIN_KEY: 'k' });
  /* what authGate does on the real worker: a session becomes the admin key + x-ishur-user */
  const who = k => { const m = /^us\.(\w+)$/.exec(String(k || '')); return m && WHO[m[1]] ? WHO[m[1]] : ''; };
  const server = http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'), p = u.pathname;
    const send = (code, type, body) => { r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); r.end(body); };
    const pass = async res => { r.writeHead(res.status, { 'Content-Type': res.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' }); r.end(Buffer.from(await res.arrayBuffer())); };
    if (p === '/api/hostess-receipt' && q.method === 'GET') return pass(await handleReceiptGet(env(), u));
    if (p.startsWith('/api/')) {
      const chunks = []; for await (const c of q) chunks.push(c); const buf = Buffer.concat(chunks), raw = buf.toString('utf8'); let b = {}; try { b = JSON.parse(raw); } catch {}
      const ct = String(q.headers['content-type'] || ''), multi = ct.includes('multipart/form-data');
      if (p === '/api/crew-doc') {
        const h = { 'Content-Type': ct }, mail = who(multi ? q.headers['x-admin-key'] : b.admin_key);
        if (mail) { h['x-ishur-user'] = mail; if (multi) h['x-admin-key'] = 'k'; else b.admin_key = 'k'; } else if (multi) h['x-admin-key'] = String(q.headers['x-admin-key'] || '');
        return pass(await crewDocRoute(new Request('http://x/api/crew-doc', { method: 'POST', headers: h, body: multi ? buf : J(b) }), env(), ''));
      }
      if (p === '/api/hostess-receipt') return pass(await handleReceiptUpload(new Request('http://x' + p, { method: 'POST', headers: { 'Content-Type': ct }, body: buf }), env(), '', { okJson, deny, adminKeyOk: async (e, k) => !!who(k) }));
      const headers = { 'Content-Type': 'application/json' }, mail = who(b.admin_key);
      if (mail) { headers['x-ishur-user'] = mail; b.admin_key = 'k'; }
      const req = () => new Request('http://x' + p, { method: 'POST', headers, body: J(b) });
      calls.push({ path: p, ...b });
      if (p === '/api/crew' && state.crewDown && /calendar\.html/.test(String(q.headers.referer || ''))) { state.crewDownHits = (state.crewDownHits || 0) + 1; return send(state.crewDown, 'application/json', J({ ok: false, error: 'no-access' })); }
      if (p === '/api/crew') return pass(await crewRoute(req(), env(), '', { now: NOW }));
      if (p === '/api/hostess-pay') { if (state.payDown) return send(500, 'application/json', J({ ok: false })); return pass(await handleHostessPay(req(), env(), '', { okJson, deny, isAdmin, kvPrefix, access: accessOf })); }
      if (p === '/api/journal-hostess') {
        if (!isAdmin(env(), b.admin_key)) return send(403, 'application/json', J({ ok: false, error: 'bad-admin-key' }));
        const acc = await accessOf(req(), env(), b.admin_key); if (!acc || !acc.lead) return send(403, 'application/json', J({ ok: false, error: 'not-allowed' }));
        const st = state.store, jget = k => JSON.parse(st.m.get(k) || 'null');
        if (b.set_off) { if (b.set_off.on) await st.put('hostessoff:' + b.set_off.date, '{}'); else await st.delete('hostessoff:' + b.set_off.date); }
        if (b.assign) { const k = 'hostassign:' + b.assign.tok8, cur = new Set(jget(k) || []); if (b.assign.on) cur.add(b.assign.phone); else cur.delete(b.assign.phone); if (cur.size) await st.put(k, J([...cur])); else await st.delete(k);
          await syncShift(env(), { tok8: b.assign.tok8, phone: b.assign.phone, on: cur.has(b.assign.phone), date: b.assign.date, name: b.assign.name, city: b.assign.city }); }
        if (b.set_avail) { const k = 'hostunavail:' + b.set_avail.phone, cur = new Set(jget(k) || []); if (b.set_avail.on) cur.delete(b.set_avail.date); else cur.add(b.set_avail.date); if (cur.size) await st.put(k, J([...cur].sort())); else await st.delete(k); }
        const staff = [...st.m.keys()].filter(k => /^staff:9725/.test(k)).map(k => ({ phone: k.slice(6), name: jget(k).name, g: jget(k).g || 'f', unavail: jget('hostunavail:' + k.slice(6)) || [] })).sort((x, y) => x.name.localeCompare(y.name, 'he'));
        const events = staff.length || !state.noEvents ? EVENTS.map(e => ({ ...e, assigned: jget('hostassign:' + e.tok8) || [], board: '' })) : [];
        return send(200, 'application/json', J({ ok: true, days: {}, off: Object.fromEntries([...st.m.keys()].filter(k => k.startsWith('hostessoff:')).map(k => [k.slice(11), true])), events: state.noEvents ? [] : events, staff }));
      }
      if (p === '/api/staff') {
        const st = state.store, jget = k => JSON.parse(st.m.get(k) || 'null');
        if (b.act === 'remove' && /^9725\d{8}$/.test(String(b.phone || ''))) await st.delete('staff:' + b.phone);
        const staff = [...st.m.keys()].filter(k => /^staff:9725/.test(k)).map(k => ({ phone: k.slice(6), name: jget(k).name, checkin: 'https://ishur.io/staff.html?s=' + jget(k).sid, wa: 'https://wa.me/' + k.slice(6) }));
        const log = staff.length ? [{ day: '2027-01-05', name: 'הילה לדוגמה', kind_he: 'הגעה', received: '18:00', text: '', event: 'חתונת כהן' }, { day: '2027-01-05', name: 'הילה לדוגמה', kind_he: 'עזיבה', received: '23:30', text: '', event: 'חתונת כהן' }] : [];
        return send(200, 'application/json', J({ ok: true, staff, log }));
      }
      if (p === '/api/auth/config') return send(200, 'application/json', J({ configured: false, enforce: false }));
      return send(200, 'application/json', J({ ok: true }));
    }
    if (p === '/config.js') return send(200, MIME['.js'], fs.readFileSync(path.join(root, 'config.js'), 'utf8') + `\n;window.ISHUR_CONFIG.endpoint=function(k){return '/api/'+({journalHostess:'journal-hostess',hostessPay:'hostess-pay',hostessReceipt:'hostess-receipt'}[k]||k);};`);
    const f = path.join(root, decodeURIComponent(p));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(404, 'text/plain', 'not found');
    if (p === '/crew.html' || p === '/next/calendar.html') return send(200, MIME['.html'], fs.readFileSync(f, 'utf8').replace('<head>', '<head>' + INJECT));
    send(200, MIME[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f));
  });
  await new Promise(res => server.listen(0, '127.0.0.1', res));
  return { base: 'http://127.0.0.1:' + server.address().port, calls, close: () => server.close() };
}
