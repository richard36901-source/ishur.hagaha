/* 28/11 Esti Ziv's bar mitzvah: send the 4-button invitation (ishur_parts_07bb5cc1) to EVERY guest of the event with a
   valid phone, also those who already answered (owner: "כאילו שלא שלחנו בכלל"). Dry run by default.
     ISHUR_ADMIN_KEY=… node scripts/esti-4btn-send.mjs              → counts only (reads the board, sends nothing)
     ISHUR_ADMIN_KEY=… node scripts/esti-4btn-send.mjs --send       → one POST /api/btnmap {action:'send'} per guest, paced
   Once per guest is enforced on the server (bsent:<token>:<guest_id>), with opt-out / wrong-number skips and the
   template's approval checked there. House hours (Israel): never Fri 14:00 → Sun 06:00, only 09:00–20:00 —
   a --send is refused outside them, checked at start AND before every send (the dry run only reads), here and on the server. The key comes from the environment only. */
/* node:https, not fetch: Node's fetch adds Sec-Fetch-Mode, and auth.js treats an admin key from a 'browser' as needing a sign-in */
import https from 'node:https';
function postJson(url, obj) {
  return new Promise((resolve) => {
    const data = Buffer.from(JSON.stringify(obj));
    const u = new URL(url);
    const rq = https.request({ hostname: u.hostname, path: u.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } }, res => {
      let s = ''; res.on('data', c => s += c); res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, body: j }); });
    });
    rq.on('error', () => resolve({ status: 0, body: null })); rq.end(data);
  });
}
import { sendHoursOpen } from '../worker/btn-map.js';
const TOKEN = '07bb5cc1-a669-44f8-9161-b934885bc774';
const BASE = process.env.ISHUR_BASE || 'https://go.ishur.io', KEY = process.env.ISHUR_ADMIN_KEY || '';
const SEND = process.argv.includes('--send'), PACE_MS = Math.max(3000, Number(process.env.PACE_MS) || 6000);
if (!KEY) { console.error('set ISHUR_ADMIN_KEY (environment only)'); process.exit(2); }
if (SEND && !sendHoursOpen()) { console.error('refused: outside the house hours (Fri 14:00–Sun 06:00 closed, 09:00–20:00 only, Israel time)'); process.exit(3); }
const post = async (p, b) => { const r = await postJson(BASE + p, { admin_key: KEY, ...b }); return r.body || { ok: false, error: 'http-' + r.status }; };
const board = await post('/api/status', { token: TOKEN });
if (!board || board.ok === false || !Array.isArray(board.guests)) { console.error('could not read the board:', board && board.error); process.exit(1); }
const norm = p => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('972') ? d : d.startsWith('0') ? '972' + d.slice(1) : d; };
const seen = new Set(); let invalid = 0, dup = 0; const list = [];
for (const g of board.guests) {
  const ph = norm(g.phone);
  if (!g.id || !/^\d{11,15}$/.test(ph)) { invalid++; continue; }
  if (seen.has(ph)) { dup++; continue; }
  seen.add(ph); list.push(g.id);
}
const byStatus = board.guests.reduce((o, g) => (o[g.status] = (o[g.status] || 0) + 1, o), {});
console.log(`event ${TOKEN.slice(0, 8)} · guests ${board.guests.length} · to send ${list.length} · invalid phone ${invalid} · duplicate phone ${dup} · by status ${JSON.stringify(byStatus)}`);
if (!SEND) {
  const st = await post('/api/btnmap', { token: TOKEN, action: 'get' }).catch(() => null);
  console.log(`server: map ${st && st.map ? 'set (' + st.map.template + ')' : 'NOT set / route not deployed'} · already sent ${st && st.ok ? st.sent : '?'}`);
  console.log(`dry run: nothing sent. A --send right now would be ${sendHoursOpen() ? 'allowed' : 'REFUSED (house hours)'}.`);
  process.exit(0);
}
const st = await post('/api/btnmap', { token: TOKEN, action: 'get' });
if (!st || !st.ok || !st.map) { console.error('refused: the event has no button map on the server (run esti-4btn-submit.mjs --go first)'); process.exit(1); }
const tally = {};
for (const gid of list) {
  if (!sendHoursOpen()) { console.error('stopped: the house hours closed'); break; }
  const r = await post('/api/btnmap', { token: TOKEN, action: 'send', guest_id: gid, dry: false });
  const k = r.sent ? 'sent' : r.error || 'failed'; tally[k] = (tally[k] || 0) + 1;
  if (r.stop) { console.error('stopped by the server:', r.error); break; }
  if (r.sent) await new Promise(res => setTimeout(res, PACE_MS));
}
console.log('result', JSON.stringify(tally));
