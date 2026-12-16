/* ============================================================================
   ishur.io · refunds.js · money given back to a client (16/12/2026, Richard)
   ----------------------------------------------------------------------------
   "תוודא גם שמי שזיכינו מופיע לנו ומציג בכרטיס לקוח וגם שזה ירד מחישובי ההכנסה והרווח"

   A refund is its own record, beside paid:<token> and invoice:<token>:
     refund:<token>:<credit invoice no.>   one record per refund, no TTL (an expired refund would put the money back)
     refunds                               every record in one list: the ONE read of the money screens and the client card
                                           (a list() lags its own writes, so nothing here counts keys)
   Record: { id, token, tok8, amount_ils, at, day, reason, credit_invoice_number, credit_invoice_url, credit_invoice_id,
             original_invoice_number, by, name, recorded_at }

   POST /api/refund  { admin_key, token, amount, reason, credit_invoice, original_invoice?, credit_invoice_url?, at?,
                       dry?, allow_over?, issue? }            managers only (crew.js accessOf().lead)
     dry:true    → what would be written, nothing is written
     the same (token, credit_invoice) twice → the first record is returned (existing:true); a different amount is refused
     issue:true  → the credit invoice is created in Morning first (invoice.js createCreditInvoice). OFF unless asked.
   POST /api/refund  { admin_key, action:'list', token? }     → the records

   The money rule: a refund lowers the income of the day it was given (the date of the credit invoice), by its amount,
   and the VAT inside that amount. The clearing fee Grow already took stays a cost. What was not given back stays income.
   A credit for a future purchase (credit:<phone>, account.js) is NOT a refund: no money left, income is untouched.
   ========================================================================== */

export const REFUND_PREFIX = 'refund:';
export const REFUND_INDEX = 'refunds';
const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const jp = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const ilDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts));
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const num = (v) => Number(String(v == null ? '' : v).replace(/[^\d.]/g, '')) || 0;

/* ══ §1 pure ═══════════════════════════════════════════════════════════════ */

export const refundKey = (token, creditInvoice) => REFUND_PREFIX + token + ':' + creditInvoice;

/* the request → a record, or the reason it is refused */
export function normRefund(b, now = Date.now()) {
  b = b && typeof b === 'object' ? b : {};
  const token = String(b.token || '').trim().toLowerCase();
  if (!TOKEN_RE.test(token)) return { ok: false, why: 'bad-token' };
  const raw = b.amount;
  const amount = typeof raw === 'number' ? raw : /^\s*\d+(\.\d{1,2})?\s*$/.test(String(raw == null ? '' : raw)) ? Number(raw) : NaN;
  if (!isFinite(amount) || amount <= 0 || amount > 100000) return { ok: false, why: 'bad-amount' };
  const reason = clean(b.reason, 300);
  if (!reason) return { ok: false, why: 'no-reason' };
  const ci = String(b.credit_invoice == null ? '' : b.credit_invoice).trim();
  if (ci && !/^[0-9A-Za-z-]{1,20}$/.test(ci)) return { ok: false, why: 'bad-credit-invoice' };
  if (!ci && b.issue !== true) return { ok: false, why: 'no-credit-invoice' };
  const oi = String(b.original_invoice == null ? '' : b.original_invoice).trim();
  if (oi && !/^[0-9A-Za-z-]{1,20}$/.test(oi)) return { ok: false, why: 'bad-original-invoice' };
  const url = String(b.credit_invoice_url || '').trim();
  if (url && !/^https:\/\/[^\s"'<>]{4,400}$/.test(url)) return { ok: false, why: 'bad-url' };
  let ts = now;
  if (b.at != null && b.at !== '') {
    const s = String(b.at).trim();
    ts = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T10:00:00Z') : Date.parse(s);   /* a bare date = that day in Israel (noon) */
    if (!isFinite(ts)) return { ok: false, why: 'bad-date' };
    if (ilDay(ts) > ilDay(now)) return { ok: false, why: 'date-in-future' };
    if (ilDay(ts) < '2026-01-01') return { ok: false, why: 'bad-date' };
  }
  return { ok: true, rec: { id: token.slice(0, 8) + ':' + ci, token, tok8: token.slice(0, 8), amount_ils: r2(amount), at: new Date(ts).toISOString(), day: ilDay(ts), reason,
    credit_invoice_number: ci, credit_invoice_url: url, credit_invoice_id: '', original_invoice_number: oi, by: '', name: '', recorded_at: new Date(now).toISOString() } };
}

const valid = (r) => !!(r && r.token && Number(r.amount_ils) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(r.day || '')));
export const refundsOf = (list, token) => (list || []).filter((r) => valid(r) && (r.token === token || r.tok8 === String(token || '').slice(0, 8))).sort((a, b) => String(a.at).localeCompare(String(b.at)));
/* ₪ given back per event (first 8 characters of the token) */
export function refundByTok8(list) { const m = {}; for (const r of list || []) if (valid(r)) m[r.tok8] = r2((m[r.tok8] || 0) + Number(r.amount_ils)); return m; }
/* ₪ given back between two days, both included */
export const refundSum = (list, from = '0000-00-00', to = '9999-99-99') => r2((list || []).filter((r) => valid(r) && r.day >= from && r.day <= to).reduce((s, r) => s + Number(r.amount_ils), 0));
/* rows shaped like the sales rows of notify.js ({day, sum}): the sum is what to take off */
export const refundRows = (list) => (list || []).filter(valid).map((r) => ({ day: r.day, sum: Number(r.amount_ils), tok8: r.tok8 }));
/* the line of the client card and of the client's file */
export function refundLine(r) {
  const [y, m, d] = String(r.day || '').split('-');
  return ['זיכוי ₪' + r2(r.amount_ils), r.credit_invoice_number ? 'חשבונית זיכוי ' + r.credit_invoice_number : '', d ? `${d}/${m}/${y}` : ''].filter(Boolean).join(' · ');
}
/* what the team sees on a card: no internal fields beyond these */
export const refundView = (r) => ({ amount_ils: r2(r.amount_ils), day: r.day, at: r.at, reason: r.reason || '', credit_invoice_number: String(r.credit_invoice_number || ''), credit_invoice_url: String(r.credit_invoice_url || ''),
  original_invoice_number: String(r.original_invoice_number || ''), by: r.by || '', line: refundLine(r) });

/* ══ §2 storage ════════════════════════════════════════════════════════════ */

/* every refund, from the one list. Never throws: a money screen without the list shows gross, and says nothing false about a client */
export async function readRefunds(env) {
  if (!env || !env.RATE) return [];
  const l = jp(await env.RATE.get(REFUND_INDEX).catch(() => null));
  return Array.isArray(l) ? l.filter(valid) : [];
}
async function indexPut(env, rec) {
  const l = jp(await env.RATE.get(REFUND_INDEX).catch(() => null)), list = Array.isArray(l) ? l : [];
  const i = list.findIndex((x) => x && x.token === rec.token && String(x.credit_invoice_number) === String(rec.credit_invoice_number));
  if (i >= 0) { if (JSON.stringify(list[i]) === JSON.stringify(rec)) return false; list[i] = rec; } else list.push(rec);
  list.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  await env.RATE.put(REFUND_INDEX, JSON.stringify(list));
  return true;
}

/* → { ok, status?, why?, refund?, dry?, existing?, written? }
   d: { by, nameOf(env, token), createCreditInvoice(env, p), logEvent(env, row), now } */
export async function recordRefund(env, b, d = {}) {
  if (!env || !env.RATE) return { ok: false, status: 503, why: 'kv-not-bound' };
  const now = d.now ? d.now() : Date.now();
  const n = normRefund(b, now); if (!n.ok) return { ok: false, status: 400, why: n.why };
  const rec = n.rec, dry = b.dry === true, issue = b.issue === true && !rec.credit_invoice_number;
  rec.by = clean(d.by || b.by || '', 80);
  const paid = jp(await env.RATE.get('paid:' + rec.token).catch(() => null));
  const mainInv = jp(await env.RATE.get('invoice:' + rec.token).catch(() => null));
  if (!rec.original_invoice_number && mainInv && mainInv.number) rec.original_invoice_number = String(mainInv.number);
  const all = await readRefunds(env), before = refundsOf(all, rec.token);
  /* the same refund sent twice: the first record stands */
  if (rec.credit_invoice_number) {
    const ex = jp(await env.RATE.get(refundKey(rec.token, rec.credit_invoice_number)).catch(() => null)) || before.find((x) => String(x.credit_invoice_number) === rec.credit_invoice_number) || null;
    if (ex) {
      if (r2(ex.amount_ils) !== rec.amount_ils) return { ok: false, status: 409, why: 'exists-different', refund: ex };
      if (!dry) await indexPut(env, ex).catch(() => {});   /* the list is rebuilt from the record if it lost it */
      return { ok: true, existing: true, written: false, dry, refund: ex };
    }
  }
  const paidSum = num(paid && paid.sum), already = r2(before.reduce((s, x) => s + Number(x.amount_ils), 0));
  if (paidSum > 0 && r2(already + rec.amount_ils) > paidSum && b.allow_over !== true) return { ok: false, status: 400, why: 'amount-over-paid', paid_ils: paidSum, refunded_before_ils: already };
  if (d.nameOf) rec.name = clean(await Promise.resolve(d.nameOf(env, rec.token)).catch(() => ''), 80);
  if (!rec.name && paid && paid.name) rec.name = clean(paid.name, 80);
  const preview = { paid_ils: paidSum || null, refunded_before_ils: already, net_paid_ils: paidSum ? r2(paidSum - already - rec.amount_ils) : null };
  if (dry) return { ok: true, dry: true, written: false, would_issue: issue, refund: rec, ...preview };
  if (issue) {
    if (!d.createCreditInvoice) return { ok: false, status: 501, why: 'issue-not-available' };
    if (before.length && b.again !== true) return { ok: false, status: 409, why: 'already-refunded', refunds: before };
    const docId = String(b.original_doc_id || (mainInv && mainInv.id) || '');
    if (!/^[0-9a-f-]{36}$/.test(docId)) return { ok: false, status: 400, why: 'no-original-document' };
    const lock = 'refundlock:' + rec.token;
    if (await env.RATE.get(lock).catch(() => null)) return { ok: false, status: 409, why: 'busy' };
    await env.RATE.put(lock, '1', { expirationTtl: 120 });
    try {
      const inv = await d.createCreditInvoice(env, { sum: rec.amount_ils, name: rec.name, phone: b.phone || (paid && paid.phone) || '', originalDocId: docId, originalNumber: rec.original_invoice_number, reason: rec.reason }).catch((e) => ({ ok: false, why: String(e && e.message) }));
      if (!inv || !inv.ok) {
        if (d.logEvent) await d.logEvent(env, { area: 'תשלום', action: 'הפקת חשבונית זיכוי נכשלה', ok: false, review: true, token: rec.token, detail: `₪${rec.amount_ils} · ${(inv && inv.why) || ''} ${(inv && inv.detail) || ''}`.trim().slice(0, 300) }).catch(() => {});
        return { ok: false, status: 502, why: 'issue-failed', detail: (inv && inv.why) || '' };
      }
      rec.credit_invoice_number = String(inv.number || ''); rec.credit_invoice_url = String(inv.url || ''); rec.credit_invoice_id = String(inv.id || '');
      if (!/^[0-9A-Za-z-]{1,20}$/.test(rec.credit_invoice_number)) rec.credit_invoice_number = 'doc-' + rec.credit_invoice_id.slice(0, 8);
      rec.id = rec.tok8 + ':' + rec.credit_invoice_number;
    } finally { await env.RATE.delete(lock).catch(() => {}); }
  }
  await env.RATE.put(refundKey(rec.token, rec.credit_invoice_number), JSON.stringify(rec));
  await indexPut(env, rec);
  await env.RATE.delete('incdays').catch(() => {});   /* the daily income is read again on the next look (as a new payment does) */
  if (d.logEvent) await d.logEvent(env, { area: 'תשלום', action: `${refundLine(rec)} · נרשם`, ok: true, review: true, token: rec.token,
    detail: [rec.name, rec.reason, rec.original_invoice_number ? 'מול חשבונית ' + rec.original_invoice_number : '', rec.by ? 'רשם/ה: ' + rec.by : '', issue ? 'החשבונית הופקה מהמערכת' : ''].filter(Boolean).join(' · ').slice(0, 400) }).catch(() => {});
  return { ok: true, written: true, issued: issue, refund: rec, ...preview };
}

/* ══ §3 the route ══════════════════════════════════════════════════════════
   d: { access(request, env, key) → {lead, me}|null, okJson, deny, logEvent, nameOf, createCreditInvoice } */
export async function handleRefund(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const acc = await d.access(request, env, (b && b.admin_key) || request.headers.get('x-admin-key') || '').catch(() => null);
  if (!acc || !acc.lead) return d.deny(403, 'bad-admin-key', origin);
  if (b.action === 'list') {
    const all = await readRefunds(env), tok = String(b.token || '').trim().toLowerCase();
    const list = tok ? refundsOf(all, tok) : all;
    return d.okJson({ ok: true, refunds: list, total_ils: r2(list.reduce((s, r) => s + Number(r.amount_ils), 0)) }, origin);
  }
  const me = acc.me || {};
  const out = await recordRefund(env, b, { ...d, by: String(me.email || me.name || (me.role === 'owner' ? 'owner' : '') || '') });
  if (!out.ok) return d.deny(out.status || 400, out.why, origin);
  return d.okJson(out, origin);
}
