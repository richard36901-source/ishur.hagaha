/* ============================================================================
   07/12/2026 Richard: a "חשבונית" column on the clients table (next/clients.html), for the OWNER ONLY.
   POST /api/admin/invoices        {admin_key, tokens:[…]}  → {ok, map:{<token>:{url, number}}}  (owner only; others 403, no data)
   POST /api/admin/invoice-produce {admin_key, token}       → issues the purchase invoice in Morning (invoice.js createInvoice)
        for an event that has none: the sum, name and phone are read from the event row (never from the browser);
        sum 0 → refused. Nothing is sent to the client (no WhatsApp, Morning mails only when it has an address on file: none is passed).
   deps: { access(request, env, key) → {owner}|null, snapshot(env) → raw, createInvoice(env, p), logEvent(env, row), now?() }
   ============================================================================ */
const TOKEN_RE = /^[0-9a-f-]{36}$/;
const jp = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

/* 07/12 v3 Richard: the manager role (owner, or roles.js 'admin' = "ניהול" on the users screen), crew.js accessOf().lead */
export async function managerOf(request, env, b, d) {
  const acc = await d.access(request, env, (b && b.admin_key) || request.headers.get('x-admin-key') || '').catch(() => null);
  return !!(acc && acc.lead);
}
export const ownerOf = managerOf;

export async function invoiceMap(env, tokens) {
  const list = (Array.isArray(tokens) ? tokens : []).map(t => String(t || '').trim()).filter(t => TOKEN_RE.test(t)).slice(0, 600);
  const map = {};
  await Promise.all(list.map(async t => {
    const i = jp(await env.RATE.get('invoice:' + t).catch(() => null));
    if (i && (i.url || i.number)) map[t] = { url: String(i.url || ''), number: String(i.number || i.num || '') };
  }));
  return map;
}

export async function produceInvoice(env, token, d) {
  if (!TOKEN_RE.test(String(token || ''))) return { ok: false, why: 'bad-token' };
  if (await env.RATE.get('invoice:' + token).catch(() => null)) return { ok: false, why: 'exists' };
  const lock = 'invlock:' + token;
  if (await env.RATE.get(lock).catch(() => null)) return { ok: false, why: 'busy' };
  await env.RATE.put(lock, '1', { expirationTtl: 120 });
  try {
    const raw = await d.snapshot(env).catch(() => null);
    const ev = ((raw && raw.events && raw.events.values) || []).find(r => String((r || [])[1] || '').trim() === token);
    if (!ev) return { ok: false, why: 'not-found' };
    const sum = Number(String(ev[8] || '').replace(/[^\d.]/g, '')) || 0;
    if (!sum) return { ok: false, why: 'no-sum' };
    const paid = jp(await env.RATE.get('paid:' + token).catch(() => null)) || {};
    const man = jp(await env.RATE.get('manual:' + token).catch(() => null));
    const METHOD = { bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן', transfer: 'העברה' };
    const payMethod = man && METHOD[man.method] ? METHOD[man.method] : String(paid.payMethod || 'אשראי');
    const inv = await d.createInvoice(env, { name: String(ev[2] || '').trim(), phone: String(ev[3] || '').replace(/\D/g, ''), sum, ref: (man && man.ref) || 'ADMIN-' + token.slice(0, 8),
      payMethod, plan: String(ev[31] || '').trim(), tier: Number(ev[32]) || 0 }).catch(e => ({ ok: false, why: String(e && e.message) }));
    if (!inv.ok) {
      if (d.logEvent) await d.logEvent(env, { area: 'חשבוניות', action: 'הפקת חשבונית מטבלת הלקוחות נכשלה', ok: false, review: true, token, detail: `${inv.why} ${inv.detail || ''}`.trim() }).catch(() => {});
      return { ok: false, why: inv.why || 'failed' };
    }
    const at = new Date(d.now ? d.now() : Date.now()).toISOString();
    await env.RATE.put('invoice:' + token, JSON.stringify({ url: inv.url, number: inv.number, id: inv.id, at, kind: 'רכישה', sum }), { expirationTtl: 400 * 86400 });
    if (d.closeTask) await d.closeTask(env, token).catch(() => {});
    if (d.logEvent) await d.logEvent(env, { area: 'חשבוניות', action: `חשבונית ${inv.number} הופקה מטבלת הלקוחות`, ok: true, token, detail: `₪${sum} · ${payMethod} · ${inv.url}` }).catch(() => {});
    return { ok: true, url: inv.url, number: inv.number };
  } finally { await env.RATE.delete(lock).catch(() => {}); }
}

export async function invoiceColumnRoute(request, env, origin, path, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!env.RATE) return d.deny(503, 'no-kv', origin);
  if (!(await managerOf(request, env, b, d))) return d.deny(403, 'manager-only', origin);
  if (path === '/api/admin/invoices') return d.okJson({ ok: true, owner: true, manager: true, map: await invoiceMap(env, b.tokens) }, origin);
  const r = await produceInvoice(env, String(b.token || '').trim(), d);
  return d.okJson(r, origin);
}
