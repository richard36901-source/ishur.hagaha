/* 28/11 Esti Ziv's bar mitzvah: submit the 4-button invitation to Meta and store the event's button map.
   Run ONLY after feat/esti-4btn is deployed (the route needs the buttons support and /api/btnmap).
   ISHUR_ADMIN_KEY=… node scripts/esti-4btn-submit.mjs            → prints what it would send (nothing leaves)
   ISHUR_ADMIN_KEY=… node scripts/esti-4btn-submit.mjs --go       → POST /api/tmpl-create (guests line) + /api/btnmap set
   The key is read from the environment only and never printed. Sends no message to anyone. */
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
import { readFileSync } from 'node:fs';
const REC = JSON.parse(readFileSync(new URL('./esti-4btn-template.json', import.meta.url), 'utf8'));
const BASE = process.env.ISHUR_BASE || 'https://go.ishur.io', KEY = process.env.ISHUR_ADMIN_KEY || '', GO = process.argv.includes('--go');
console.log(JSON.stringify({ tmpl_create: REC.submit, btnmap: { token: REC.token, map: REC.map } }, null, 2));
if (!GO) { console.log('\n(dry: add --go to submit)'); process.exit(0); }
if (!KEY) { console.error('set ISHUR_ADMIN_KEY'); process.exit(2); }
const post = (p, b) => postJson(BASE + p, { admin_key: KEY, ...b });
const t = await post('/api/tmpl-create', REC.submit);
console.log('tmpl-create →', t.status, JSON.stringify(t.body));
if (!t.body || !t.body.ok) process.exit(1);
const m = await post('/api/btnmap', { token: REC.token, action: 'set', map: REC.map });
console.log('btnmap set →', m.status, JSON.stringify(m.body && { ok: m.body.ok, error: m.body.error }));
process.exit(m.body && m.body.ok ? 0 : 1);
