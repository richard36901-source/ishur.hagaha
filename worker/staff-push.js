/* ============================================================================
   ishur.io · staff-push.js · alerts to a worker's own computer and phone (05/12/2026)
   ----------------------------------------------------------------------------
   Richard: "אם מישהו ענה לו אני רוצה שהוא יקבל התראה במערכת שלנו וגם במחשב עצמו ובטלפון".
   A conversation has one owner (callers.js, KV convown:<customer> → the rep's phone). When the customer writes,
   the owner's browsers get a Web Push. The push carries NO payload: no name, no phone, no text ever leaves us.
   The service worker (next/staff-sw.js) shows one fixed line and opens the inbox on a tap.

     KV staffpush:<email>            { subs: [{ endpoint, at, ua }] }   at most 6 devices
     KV staffpushd:<email>:<cust>    a 2-minute mark: one alert per conversation per 2 minutes
     POST /api/staff-push {admin_key, action:'state'|'sub'|'unsub'|'test', endpoint?}
       the person is the signed-in address (x-ishur-user); nobody can subscribe for somebody else.

   16/12: a second kind, "a new task was given to you" (pushTask below, called by task-notify.js). Still no payload:
   the service worker asks POST /api/staff-push-kind what the push is about and gets a kind and a task id.

   Rules: nothing between 21:00 and 09:00 Israel time; nothing without the keys
   (VAPID_PUBLIC in wrangler.toml, VAPID_PRIVATE_JWK a Worker secret); switch cfg:staff_push "0" turns it off.
   A device the push service answers 404 / 410 for is forgotten.
   ========================================================================== */
const KEY = e => 'staffpush:' + e, MAX = 6, GAP_S = 120;
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uText = s => b64u(new TextEncoder().encode(s));
export const normEmail = v => { const e = String(v || '').trim().toLowerCase(); return /^[^@\s]{1,64}@[^@\s]{1,255}\.[a-z]{2,}$/.test(e) ? e : ''; };
export const ready = env => !!(env && env.VAPID_PUBLIC && env.VAPID_PRIVATE_JWK);
export function quiet(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(now));
  return h >= 21 || h < 9;
}
/* only the push services of the browsers; anything else is refused, so the Worker never calls an address a page made up */
export function okEndpoint(u) {
  let x; try { x = new URL(String(u || '')); } catch { return false; }
  if (x.protocol !== 'https:' || String(u).length > 700) return false;
  return /(^|\.)(googleapis\.com|push\.apple\.com|mozilla\.com|mozaws\.net|windows\.com|notify\.windows\.com)$/.test(x.hostname);
}
export async function read(env, email) { const r = pj(await env.RATE.get(KEY(email)).catch(() => null) || 'null') || {}; return { subs: Array.isArray(r.subs) ? r.subs : [] }; }
export async function subscribe(env, email, endpoint, ua = '', now = Date.now()) {
  if (!okEndpoint(endpoint)) return { ok: false, error: 'bad-endpoint' };
  const r = await read(env, email); const subs = r.subs.filter(s => s.endpoint !== endpoint);
  subs.push({ endpoint, at: new Date(now).toISOString(), ua: String(ua || '').slice(0, 80) });
  await env.RATE.put(KEY(email), JSON.stringify({ subs: subs.slice(-MAX) })); return { ok: true, devices: Math.min(subs.length, MAX) };
}
export async function unsubscribe(env, email, endpoint) {
  const r = await read(env, email); const subs = r.subs.filter(s => s.endpoint !== endpoint);
  if (subs.length) await env.RATE.put(KEY(email), JSON.stringify({ subs })); else await env.RATE.delete(KEY(email));
  return { ok: true, devices: subs.length };
}
/* VAPID (RFC 8292): an ES256 token for the push service's origin, 12 hours */
export async function vapidAuth(env, endpoint, now = Date.now()) {
  const jwk = typeof env.VAPID_PRIVATE_JWK === 'string' ? JSON.parse(env.VAPID_PRIVATE_JWK) : env.VAPID_PRIVATE_JWK;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64uText(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64uText(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://ishur.io' }));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head + '.' + claims));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}
async function sendOne(env, endpoint, { now = Date.now(), fetcher = fetch } = {}) {
  const res = await fetcher(endpoint, { method: 'POST', headers: { Authorization: await vapidAuth(env, endpoint, now), TTL: '3600', Urgency: 'high', 'Content-Length': '0' } });
  return res.status;
}
/* push every device of one person; returns { sent, gone } */
export async function pushTo(env, email, opts = {}) {
  const r = await read(env, email); let sent = 0; const gone = [];
  for (const s of r.subs) { let st = 0; try { st = await sendOne(env, s.endpoint, opts); } catch { st = 0; } if (st >= 200 && st < 300) sent++; else if (st === 404 || st === 410) gone.push(s.endpoint); }
  if (gone.length) { const subs = r.subs.filter(s => !gone.includes(s.endpoint)); if (subs.length) await env.RATE.put(KEY(email), JSON.stringify({ subs })); else await env.RATE.delete(KEY(email)); }
  return { sent, gone: gone.length, devices: r.subs.length };
}
/* 16/12 a second kind of alert: "a new task was given to you" (task-notify.js). The push itself stays empty. Before any
   push goes, a note is kept per device under a hash of its push address:
     staffpushk:<sha256(endpoint)> = [{kind:'task', id} | {kind:'inbox'}]   oldest first, at most 10, one hour (the push's own TTL)
   The service worker asks POST /api/staff-push-kind {endpoint} with its OWN address (only the browser and we know it) and
   gets back the oldest note: the kind and, for a task, the task id. Nothing else: no title, no name, no text.
   No note found → kind '' and the service worker shows a neutral line (it never claims "a customer answered" by guessing).
   Hours are the caller's (task-notify.js mayNow: an urgent task may go at night, nothing goes on Shabbat). */
const KIND = h => 'staffpushk:' + h, KIND_TTL = 3600, KIND_MAX = 10, TASK_ID = /^t[in][A-Za-z0-9]{8,40}$/;
export async function endpointHash(endpoint) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(endpoint || ''))); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
const readKinds = async (env, key) => { const a = pj(await env.RATE.get(key).catch(() => null)); return Array.isArray(a) ? a : []; };
/* one note for each device of this person, then the push */
async function pushKind(env, email, note, opts = {}) {
  const r0 = await read(env, email);
  for (const s of r0.subs) { try { const key = KIND(await endpointHash(s.endpoint)); await env.RATE.put(key, JSON.stringify([...(await readKinds(env, key)), note].slice(-KIND_MAX)), { expirationTtl: KIND_TTL }); } catch {} }
  return pushTo(env, email, opts);
}
export async function pushTask(env, email, taskId, { now = Date.now(), fetcher } = {}) {
  try {
    const to = normEmail(email), id = String(taskId || '');
    if (!ready(env) || !env.RATE) return { ok: false, why: 'not-ready' };
    if ((await env.RATE.get('cfg:staff_push').catch(() => null)) === '0') return { ok: false, why: 'off' };
    if (!to || !TASK_ID.test(id)) return { ok: false, why: 'bad-input' };
    if (!(await read(env, to)).subs.length) return { ok: false, why: 'no-device' };
    const r = await pushKind(env, to, { kind: 'task', id }, { now, fetcher });
    return { ok: r.sent > 0, ...r };
  } catch (e) { return { ok: false, why: 'error' }; }
}
/* the service worker's question. Public (a service worker holds no session); the address is the secret. Each note is read once. d: { okJson, deny } */
export async function handleStaffPushKind(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const ep = b && typeof b === 'object' ? String(b.endpoint || '') : '';
  if (!env.RATE || !okEndpoint(ep)) return d.okJson({ ok: true, kind: '' }, origin);
  const key = KIND(await endpointHash(ep)), list = await readKinds(env, key), m = list.shift();
  if (!m) return d.okJson({ ok: true, kind: '' }, origin);
  if (list.length) await env.RATE.put(key, JSON.stringify(list), { expirationTtl: KIND_TTL }).catch(() => {}); else await env.RATE.delete(key).catch(() => {});
  if (m.kind === 'task' && TASK_ID.test(String(m.id || ''))) return d.okJson({ ok: true, kind: 'task', id: m.id }, origin);
  return d.okJson({ ok: true, kind: m.kind === 'inbox' ? 'inbox' : '' }, origin);
}
/* the hook: a customer wrote. Alerts the conversation's owner, if there is one and she has a device. */
export async function notifyOwner(env, customer, { now = new Date(), fetcher } = {}) {
  try {
    if (!ready(env) || !env.RATE) return { ok: false, why: 'not-ready' };
    if ((await env.RATE.get('cfg:staff_push').catch(() => null)) === '0') return { ok: false, why: 'off' };
    if (quiet(now)) return { ok: false, why: 'quiet' };
    const cust = String(customer || '').replace(/\D/g, ''); if (!cust) return { ok: false, why: 'no-customer' };
    const own = pj(await env.RATE.get('convown:' + cust) || 'null'); if (!own || !own.owner) return { ok: false, why: 'no-owner' };
    const caller = pj(await env.RATE.get('caller:' + own.owner) || 'null'); const email = normEmail(caller && caller.email);
    if (!email || caller.active === false) return { ok: false, why: 'no-address' };
    const mark = `staffpushd:${email}:${cust}`; if (await env.RATE.get(mark)) return { ok: false, why: 'recent' };
    const r = await pushKind(env, email, { kind: 'inbox' }, { now: now.getTime(), fetcher }); if (!r.devices) return { ok: false, why: 'no-device' };
    await env.RATE.put(mark, '1', { expirationTtl: GAP_S });
    return { ok: true, ...r };
  } catch (e) { return { ok: false, why: 'error' }; }
}
/* d: { okJson, deny, isAdmin } */
export async function handleStaffPush(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const email = normEmail(request.headers.get('x-ishur-user') || '');
  const base = { ok: true, ready: ready(env), key: env.VAPID_PUBLIC || '', signed_in: !!email };
  if (!email) return d.okJson({ ...base, devices: 0 }, origin);
  const act = String(b.action || 'state');
  if (act === 'sub') { const r = await subscribe(env, email, b.endpoint, request.headers.get('user-agent') || ''); return d.okJson({ ...base, ...r }, origin); }
  if (act === 'unsub') { const r = await unsubscribe(env, email, String(b.endpoint || '')); return d.okJson({ ...base, ...r }, origin); }
  if (act === 'test') { if (!ready(env)) return d.okJson({ ...base, ok: false, error: 'not-ready' }, origin); const r = await pushKind(env, email, { kind: 'inbox' }); return d.okJson({ ...base, ...r }, origin); }
  const r = await read(env, email);
  return d.okJson({ ...base, devices: r.subs.length, mine: !!(b.endpoint && r.subs.some(s => s.endpoint === b.endpoint)) }, origin);
}
