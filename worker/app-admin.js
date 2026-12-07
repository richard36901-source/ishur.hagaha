import { readMin, setMin } from './app-config.js';   /* 07/12 */
/* 07/12 Richard: "איפה אני מנהל את כל מה שקורה באפליקציה" — the admin side of the client app.
   POST /api/app-admin {admin_key, action, ...}; admin role only (d.authorize). Every change is written to the journal.
   Accounts are phones that touched the app: a push device (apppush:), a linked Apple/Google identity (identof:), a passkey (passkey:),
   a PIN (acctpin:) or a session (acctsess:). KV written here:
     acctblock:<phone>   blocked (account.js verifySession refuses every session; /api/app/* answers 403 'blocked')
     acctunlink:<phone>  [tokens] the account no longer opens these events (account.js)
   Usage and errors come from app-events.js; push counts from app-push.js pushStat (pushst:<phone>:<day>).
   IP blocks (ipguard.js) are listed and lifted here too.
   d: { okJson, deny, authorize, readSnapshot(env), eventsForPhone(raw, phone), audit(env, rec), unlinkAll(env, phone), linkedTo(env, phone),
        evReport(env, opts), evRecent(env, opts), evPurge(env, phone), uidFor(env, phone), listBlocked(env), unblockIp(env, ip), blockIp(env, ip, opts) } */

const PH = /^972\d{8,9}$/;
const kvJson = async (env, k) => { try { return JSON.parse((await env.RATE.get(k)) || 'null'); } catch { return null; } };
async function keys(env, prefix, max = 5000) {
  const out = []; let cursor;
  for (let i = 0; i < 50 && out.length < max; i++) {
    const r = await env.RATE.list({ prefix, cursor, limit: 1000 });
    for (const k of r.keys || []) out.push(k.name);
    if (r.list_complete || !r.cursor) break; cursor = r.cursor;
  }
  return out;
}
const dayKey = (n, now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(now - n * 86400e3)).replace(/-/g, '');

/* every app account with what the list shows; sessions are read once (one record per sign-in) */
export async function accounts(env, d) {
  const by = {};
  const acc = p => (PH.test(p) ? (by[p] = by[p] || { phone: p, methods: [], last_login: '', devices: [], blocked: false }) : null);
  for (const k of await keys(env, 'apppush:')) acc(k.slice(8));
  for (const k of await keys(env, 'identof:')) acc(k.slice(8));
  for (const k of await keys(env, 'acctpin:')) { const a = acc(k.slice(8)); if (a) a.methods.push('pin'); }
  for (const k of await keys(env, 'passkey:')) acc(k.slice(8));   /* 07/12 passkeys (passkey.js) */
  const sess = await keys(env, 'acctsess:', 3000);
  for (let i = 0; i < sess.length; i += 50) {
    const vals = await Promise.all(sess.slice(i, i + 50).map(k => kvJson(env, k)));
    for (const v of vals) { const a = v && acc(String(v.phone || '')); if (a && String(v.at || '') > a.last_login) a.last_login = String(v.at); }
  }
  const raw = await d.readSnapshot(env).catch(() => null);
  const list = Object.values(by);
  await Promise.all(list.map(async a => {
    const [push, ids, blk, cut, pks] = await Promise.all([kvJson(env, 'apppush:' + a.phone), d.linkedTo(env, a.phone).catch(() => []), env.RATE.get('acctblock:' + a.phone), kvJson(env, 'acctunlink:' + a.phone), kvJson(env, 'passkey:' + a.phone)]);
    a.passkeys = (Array.isArray(pks) ? pks : []).map(p => ({ id: String(p.credId || '').slice(-8), device: p.deviceLabel || '', created: p.created || '', last: p.last || '' }));
    if (a.passkeys.length) a.methods.push('passkey');
    a.devices = ((push && push.devices) || []).map(x => ({ platform: x.platform, sandbox: !!x.sandbox, ver: x.ver || '', lang: x.lang || '', at: x.at || '', id: String(x.device || '').slice(-6) }));
    for (const x of ids || []) a.methods.push(x.provider);
    if (!a.methods.length && a.last_login) a.methods.push('code');
    a.emails = (ids || []).map(x => x.email).filter(Boolean);
    a.blocked = !!blk;
    a.unlinked = Array.isArray(cut) ? cut : [];
    a.events = raw ? (d.eventsForPhone(raw, a.phone) || []).map(e => ({ token: e.token, name: e.event_name, date: e.event_date, unlinked: a.unlinked.includes(e.token) })) : [];
    a.name = a.events[0] ? a.events[0].name : '';
    const p = a.devices[0]; a.platform = p ? p.platform : ''; a.ver = p ? p.ver : '';
  }));
  return list.sort((x, y) => String(y.last_login).localeCompare(String(x.last_login)));
}
export function matches(a, q) {
  const s = String(q || '').trim().toLowerCase(); if (!s) return true;
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 4 && (a.phone.includes(digits.replace(/^0/, '')) )) return true;
  return [a.name, ...(a.emails || []), ...a.events.map(e => e.name + ' ' + e.token)].some(x => String(x || '').toLowerCase().includes(s));
}
export async function pushCounts(env, phone, days = 7) {
  let s = 0, f = 0;
  for (let i = 0; i < days; i++) { const r = await kvJson(env, 'pushst:' + phone + ':' + dayKey(i)); if (r) { s += r.s || 0; f += r.f || 0; } }
  return { sent: s, failed: f };
}

/* revoke every session of a phone (delete) */
async function revokeAll(env, phone) {
  let n = 0;
  for (const k of await keys(env, 'acctsess:', 3000)) { const v = await kvJson(env, k); if (v && v.phone === phone) { await env.RATE.put('acctrev:' + k.slice(9), '1', { expirationTtl: 400 * 86400 }); n++; } }
  return n;
}

export async function handleAppAdmin(request, env, origin, d) {
  if (request.method !== 'POST') return d.deny(405, 'post-only', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const who = await d.authorize(request, env, b);
  if (!who || !who.ok) return d.deny((who && who.status) || 403, (who && who.error) || 'bad-admin-key', origin);
  const act = String(b.action || ''), by = who.user || 'admin';
  const log = (action, extra = {}) => d.audit(env, { area: 'אפליקציה', action, ok: true, ...extra, detail: ((extra.detail || '') + ' · ע"י ' + by).slice(0, 300) }).catch(() => {});

  if (act === 'accounts') {
    const all = await accounts(env, d);
    return d.okJson({ ok: true, total: all.length, items: all.filter(a => matches(a, b.q)).slice(0, 500) }, origin);
  }
  if (act === 'devices') {
    const all = await accounts(env, d);
    const items = [];
    for (const a of all) if (a.devices.length) items.push({ phone: a.phone, name: a.name, devices: a.devices, push: await pushCounts(env, a.phone) });
    return d.okJson({ ok: true, items }, origin);
  }
  if (act === 'errors') {
    const days = b.days === 7 ? 7 : 1;
    const evs = await d.evRecent(env, { days, errors: true, limit: 2000 });
    const all = await accounts(env, d), uidPhone = {};
    for (const a of all) uidPhone[await d.uidFor(env, a.phone)] = a;
    const groups = {};
    for (const e of evs) {
      const msg = (e.n === 'api_fail' ? 'api: ' : '') + String((e.p && (e.p.msg || e.p.id)) || 'unknown');
      const g = groups[msg] || (groups[msg] = { msg, kind: e.n, count: 0, last: 0, accounts: {}, versions: {} });
      if (e.t >= g.last && e.n === 'js_error' && e.p) g.sample = { stack: e.p.stack || '', at: e.p.at || '', screen: e.p.screen || '', ver: e.p.ver || '' };   /* 07/12 the newest report's details */
      g.count++; g.last = Math.max(g.last, e.t); g.versions[(e.plat || '') + ' ' + (e.ver || '')] = 1;
      const a = uidPhone[e.uid]; g.accounts[a ? a.phone : e.uid] = a ? (a.name || a.phone) : 'לא מזוהה';
    }
    const items = Object.values(groups).map(g => ({ ...g, accounts: Object.entries(g.accounts).map(([id, label]) => ({ id, label })), versions: Object.keys(g.versions) })).sort((x, y) => y.count - x.count);
    return d.okJson({ ok: true, days, total: evs.length, items }, origin);
  }
  if (act === 'usage') return d.okJson(await d.evReport(env, { days: Math.min(90, Number(b.days) || 14) }), origin);
  /* 07/12 minimum app version per platform (app-config.js) */
  if (act === 'min-version-get') return d.okJson({ ok: true, ios: await readMin(env, 'ios'), android: await readMin(env, 'android') }, origin);
  if (act === 'min-version-set') {
    const r = await setMin(env, String(b.platform || ''), String(b.min_version || ''), b.message, (who && who.user) || '');
    if (!r.ok) return d.deny(400, r.error, origin);
    await log('גרסה מינימלית עודכנה: ' + b.platform + ' ' + r.rec.min_version, { detail: r.rec.message });
    return d.okJson({ ok: true, rec: r.rec }, origin);
  }
  if (act === 'blocks') return d.okJson({ ok: true, items: await d.listBlocked(env) }, origin);
  if (act === 'ip-unblock') {
    const ip = String(b.ip || '').trim(); if (!/^[0-9a-fA-F.:]{3,45}$/.test(ip)) return d.deny(400, 'bad-ip', origin);
    await d.unblockIp(env, ip); await log('חסימת IP הוסרה', { detail: ip });
    return d.okJson({ ok: true }, origin);
  }
  if (act === 'ip-block') {
    const ip = String(b.ip || '').trim(); if (!/^[0-9a-fA-F.:]{3,45}$/.test(ip)) return d.deny(400, 'bad-ip', origin);
    await d.blockIp(env, ip, { why: 'manual', days: Math.min(365, Math.max(1, Number(b.days) || 7)) }); await log('IP נחסם ידנית', { detail: ip });
    return d.okJson({ ok: true }, origin);
  }

  const phone = String(b.phone || '').replace(/\D/g, '').replace(/^0(?=\d{9}$)/, '972');
  if (!PH.test(phone)) return d.deny(400, 'bad-phone', origin);
  if (act === 'detail') {
    const all = await accounts(env, d), a = all.find(x => x.phone === phone) || null;
    const uid = await d.uidFor(env, phone);
    const timeline = await d.evRecent(env, { days: Math.min(31, Number(b.days) || 14), uid, limit: 300 });
    return d.okJson({ ok: true, account: a, push: await pushCounts(env, phone), timeline }, origin);
  }
  if (act === 'block') { await env.RATE.put('acctblock:' + phone, JSON.stringify({ at: new Date().toISOString(), by })); await log('חשבון אפליקציה נחסם', { phone, detail: phone }); return d.okJson({ ok: true }, origin); }
  if (act === 'unblock') { await env.RATE.delete('acctblock:' + phone); await log('חסימת חשבון אפליקציה הוסרה', { phone, detail: phone }); return d.okJson({ ok: true }, origin); }
  if (act === 'unlink' || act === 'relink') {
    const token = String(b.token || ''); if (!/^[0-9a-f-]{36}$/.test(token)) return d.deny(400, 'bad-token', origin);
    let cut = (await kvJson(env, 'acctunlink:' + phone)) || []; if (!Array.isArray(cut)) cut = [];
    cut = act === 'unlink' ? [...new Set([...cut, token])] : cut.filter(t => t !== token);
    if (cut.length) await env.RATE.put('acctunlink:' + phone, JSON.stringify(cut)); else await env.RATE.delete('acctunlink:' + phone);
    await log(act === 'unlink' ? 'חשבון אפליקציה נותק מאירוע' : 'חשבון אפליקציה חובר מחדש לאירוע', { phone, token, detail: phone + ' · ' + token.slice(0, 8) });
    return d.okJson({ ok: true, unlinked: cut }, origin);
  }
  if (act === 'delete') {
    if (b.confirm !== phone) return d.deny(400, 'confirm-required', origin);
    const ids = await d.unlinkAll(env, phone).catch(() => 0);
    await Promise.all(['apppush:', 'acctpin:', 'acctpinlock:', 'acctunlink:'].map(p => env.RATE.delete(p + phone).catch(() => {})));
    const revoked = await revokeAll(env, phone);
    await d.evPurge(env, phone).catch(() => {});
    await log('חשבון אפליקציה נמחק (זהויות, מכשירים, קוד, כניסות, נתוני שימוש). האירועים עצמם לא נמחקו.', { phone, review: true, detail: `${phone} · ${ids} זהויות · ${revoked} כניסות בוטלו` });
    return d.okJson({ ok: true, identities: ids, sessions_revoked: revoked }, origin);
  }
  return d.deny(404, 'unknown-action', origin);
}
