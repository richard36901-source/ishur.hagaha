/* 18/12 incident: guests got the same message twice.
   Five paths start the send engine (the 10-minute pacer, the morning cron,
   /api/daily-run, /api/wave-retry, /api/pacer). Two of them ran at the same
   second, both read "wave not sent yet" from KV, and both sent: David
   Mizrahi's invitation 17/12 (52 guests twice), 47 guests across events
   18/12 morning. KV is not a lock (it lags its own writes), so the claim
   flags could not stop it.

   This is one real lock: a Durable Object. A Durable Object runs one request
   at a time and its storage is strongly consistent, so "is it free? then take
   it" cannot interleave. Only one engine run holds it; any other run that
   starts while it is held returns at once with { skipped: 'engine-busy' } and
   sends nothing. The lease ends by itself after LEASE_MS, so a run that dies
   half-way cannot block sending forever. */

export const LEASE_MS = 14 * 60 * 1000;   // a cron invocation may run 15 minutes

/* The lock's decision, kept pure so the tests can drive it without a runtime. */
export function decide(held, req, now) {
  const free = !held || !(Number(held.until) > now);
  if (req.op === 'acquire') {
    if (!free) return { ok: false, holder: held.owner, until: held.until, write: null };
    const next = { owner: String(req.owner || ''), until: now + Math.max(1000, Math.min(Number(req.ttl) || LEASE_MS, LEASE_MS)) };
    return { ok: true, write: next };
  }
  if (req.op === 'release') {
    if (!free && held.owner === req.owner) return { ok: true, write: 'delete' };
    return { ok: true, released: false, write: null };
  }
  if (req.op === 'peek') return { ok: true, held: free ? null : held, write: null };
  return { ok: false, error: 'bad-op', write: null };
}

export class EngineLock {
  constructor(state) { this.state = state; }
  async fetch(request) {
    let req = {}; try { req = await request.json(); } catch { /* bad body → bad-op */ }
    const held = await this.state.storage.get('lease');
    const r = decide(held, req, Date.now());
    if (r.write === 'delete') await this.state.storage.delete('lease');
    else if (r.write) await this.state.storage.put('lease', r.write);
    delete r.write;
    return new Response(JSON.stringify(r), { headers: { 'content-type': 'application/json' } });
  }
}

async function lockCall(env, body) {
  const ns = env.ENGINE_LOCK;
  const stub = ns.get(ns.idFromName('engine'));
  const res = await stub.fetch('https://lock/engine', { method: 'POST', body: JSON.stringify(body) });
  return res.json();
}

/* Run fn() only while holding the lock.
   Lock busy            → { ok: true, skipped: 'engine-busy', holder } and fn never runs.
   Lock unreachable     → fail closed: nothing is sent this tick, one alert;
                          the next tick tries again. A missed tick costs ten
                          minutes; a double send cannot be taken back.
   No binding (tests, a Worker without the class) → fn runs as before. */
export async function withEngineLock(env, owner, fn, { alert } = {}) {
  if (!env || !env.ENGINE_LOCK) return fn();
  const me = String(owner || 'engine') + ':' + Date.now() + ':' + Math.random().toString(36).slice(2, 8);
  let got;
  try { got = await lockCall(env, { op: 'acquire', owner: me, ttl: LEASE_MS }); }
  catch (e) {
    if (alert) await alert(env, 'מנוע שליחה', 'מנעול המנוע לא זמין — הסבב דולג', String((e && e.message) || e), { key: 'engine_lock_down', sev: 'P1' }).catch(() => {});
    return { ok: false, skipped: 'lock-unreachable', error: String((e && e.message) || e) };
  }
  if (!got || !got.ok) return { ok: true, skipped: 'engine-busy', holder: got && got.holder };
  try { return await fn(); }
  finally { await lockCall(env, { op: 'release', owner: me }).catch(() => {}); }
}

/* 19/12: single use of an MCP confirm id. KV get-then-delete is not atomic, so a
   retry that lands at the same moment could run the action twice. Each confirm id
   gets its own lock object (same class, its own name); the first acquire wins and
   is never released, so the lease outlives the id's 10 minutes.
   true = this caller is the one; false = already claimed; throws if unreachable. */
export async function claimOnce(env, name, ttlMs) {
  const ns = env.ENGINE_LOCK;
  const stub = ns.get(ns.idFromName('once:' + String(name)));
  const res = await stub.fetch('https://lock/once', { method: 'POST', body: JSON.stringify({ op: 'acquire', owner: 'once', ttl: ttlMs }) });
  const j = await res.json();
  return !!(j && j.ok);
}
