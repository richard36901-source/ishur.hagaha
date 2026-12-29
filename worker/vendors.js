/* ============================================================================
   ishur.io · vendors.js · הספקים שלנו (Richard 29/12/2026)
   ----------------------------------------------------------------------------
   Vendors for couples who already use ishur. The couple pays ishur a BOOKING DEPOSIT (our commission), the deposit is
   deducted from the vendor's listed price, and the balance is paid to the vendor directly. The couple never pays more
   than the listed price. Nothing here sends a message to a client or to a vendor, and nothing here takes a payment.

   Switch: env.VENDORS = "soon" (default, also when missing) | "join" | "on".
     soon  the public page shows only "בקרוב"; the list is empty, a request stores nothing, an image is 404,
           the vendor join form stores nothing. A client may leave an interest mark. The back office always works.
     join  the same as soon, and the vendor join form is open (to collect vendors before the page opens).
     on    everything is open.

   KV: vendor:<id>          {id, name, contact, category, areas[], phone, status new|active|paused, fee_pct, deposit_fixed,
                             packages[{id,title,price,includes,deposit}], portfolio[{key,w,h,alt}], about, notes, agreement,
                             price_range, link, consent_at, src, flag?, at, updated_at}
       vendoridx            [id, …]             every vendor (a limit is read from here, never from list())
       vendorph:<phone>     id                  one vendor per phone; the join form never overwrites a vendor
       vimg:<id>:<key>      image bytes         metadata {mime}; at most MAX_PHOTOS per vendor (vendor.portfolio.length)
       vlead:<id>:<ts>      {key, vendor, vendor_name, pkg, pkg_title, price, deposit, date, note, phone, name, t8, state, team_note, book, at}
       vleadidx             [key, …]
       vbook:<id>           {id, vendor, vendor_name, pkg, pkg_title, price, deposit, balance, client_name, client_phone, date,
                             lead, state requested|vendor-confirmed|deposit-paid|done|cancelled, note,
                             pay {status none|paid, method, ref, at, by, link_id, link_url}, refund {ref, at, by}|null, at, updated_at}
       vbookidx             [id, …]
       vinterest:<phone>    {phone, at}         a client who asked to be told when the page opens
       vinterestidx         [phone, …]
       vip:<ip>:<UTC hour>, vjoinip:<ip>:<UTC hour>, vleadn:<phone>:<day>   counters
   ========================================================================== */
import { normPhone, isIlMobile, kvPrefix } from './lib.js';

export const CATS = { magnets: 'צלמי מגנטים', photo: 'צלמי סטילס', video: 'צלמי וידאו', dresses: 'שמלות כלה', makeup: 'איפור ושיער', dj: 'די־ג׳יי', design: 'עיצוב ופרחים' };
export const AREAS = ['צפון', 'חיפה והקריות', 'שרון', 'מרכז', 'שפלה', 'ירושלים והסביבה', 'דרום', 'אילת'];
export const STATUSES = ['new', 'active', 'paused'];
export const STATUS_HE = { new: 'חדש, ממתין לאישור', active: 'פעיל', paused: 'מושהה' };
export const LEAD_STATES = ['new', 'handled', 'booked', 'closed'];
export const LEAD_HE = { new: 'חדשה', handled: 'בטיפול', booked: 'הפכה להזמנה', closed: 'נסגרה' };
export const BOOK_STATES = ['requested', 'vendor-confirmed', 'deposit-paid', 'done', 'cancelled'];
export const BOOK_HE = { requested: 'התבקשה', 'vendor-confirmed': 'הספק אישר', 'deposit-paid': 'מקדמה שולמה', done: 'בוצעה', cancelled: 'בוטלה' };
export const PER_GROUP = 3, MAX_PHOTOS = 8, MAX_PACKAGES = 6, MAX_VENDORS = 500, MAX_IDX = 2000;

const pj = s => { try { return JSON.parse(s); } catch { return null; } };
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const pick = (list, allowed) => [...new Set((Array.isArray(list) ? list : []).map(x => String(x)).filter(x => allowed.includes(x)))];
const ilDay = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ms));
const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const getJ = async (env, k) => pj(await env.RATE.get(k).catch(() => null) || 'null');
const putJ = (env, k, v) => env.RATE.put(k, JSON.stringify(v));

export function vendorsMode(env) { const v = String((env && env.VENDORS) || '').trim().toLowerCase(); return v === 'on' ? 'on' : v === 'join' ? 'join' : 'soon'; }

/* a date as the sheet writes it (12.03.2027, 12/3/27) or ISO → YYYY-MM-DD, or '' */
export function toIso(v) {
  const s = String(v || ''); let m = s.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return isDay(m[0]) ? m[0] : '';
  m = s.match(/(\d{1,2})[./](\d{1,2})[./](\d{2,4})/); if (!m) return '';
  const iso = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); return isDay(iso) ? iso : '';
}

/* PURE. The money rule: the deposit is our commission and is part of the listed price, never on top of it.
   The deposit of a package, else the vendor's fixed deposit, else the vendor's percent of the price. Always 0 ≤ deposit ≤ price. */
export function depositOf(vendor, pkg) {
  const price = int(pkg && pkg.price, 0, 1e6); if (!(price > 0)) return { price: 0, deposit: 0, balance: 0 };
  const own = pkg && pkg.deposit != null && pkg.deposit !== '' ? Number(pkg.deposit) : NaN;
  const fixed = Number(vendor && vendor.deposit_fixed), pct = Number(vendor && vendor.fee_pct);
  const raw = Number.isFinite(own) ? own : fixed > 0 ? fixed : pct > 0 ? price * pct / 100 : 0;
  const deposit = int(raw, 0, price);
  return { price, deposit, balance: price - deposit };
}

/* PURE. At most `n` of the list for this day: the same answer all day (the Israel date), the next vendor first on the next day.
   With more than `n` vendors the window moves too, so nobody is always hidden. No exclusivity: the order is by id only. */
export function pickDaily(list, day, n = PER_GROUP) {
  const all = [...(list || [])].sort((a, b) => String(a.id).localeCompare(String(b.id))); if (!all.length) return [];
  const k = (((Math.floor(Date.parse(day + 'T00:00:00Z') / 86400e3) || 0) % all.length) + all.length) % all.length;
  return all.slice(k).concat(all.slice(0, k)).slice(0, n);
}

/* PURE. Text a vendor or the owner typed, as the public sees it: no phone number, no link, no handle to write to */
export function scrub(s, n) {
  return clean(String(s == null ? '' : s)
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ').replace(/\b(?:wa\.me|tel:|api\.whatsapp\.com)\S*/gi, ' ')
    .replace(/(?:\+|00)?\s?(?:972)?[\s-]?0?5\d(?:[\s.-]?\d){7}/g, ' ').replace(/\b0\d{1,2}[\s.-]?\d{3}[\s.-]?\d{4}\b/g, ' ').replace(/\d(?:[\s.-]?\d){8,}/g, ' '), n);
}

/* PURE. What the public page may know about a vendor. Built field by field: the record is never spread. */
export function pubVendor(v, base) {
  return { id: v.id, name: scrub(v.name, 60), category: v.category, areas: pick(v.areas, AREAS), about: scrub(v.about, 300),
    packages: (v.packages || []).filter(p => int(p.price, 0, 1e6) > 0).slice(0, MAX_PACKAGES).map(p => ({ id: String(p.id), title: scrub(p.title, 60), includes: scrub(p.includes, 300), ...depositOf(v, p) })),
    photos: (v.portfolio || []).slice(0, MAX_PHOTOS).map(x => ({ url: `${base}/api/vendor-img/${v.id}/${x.key}`, w: int(x.w, 0, 9999), h: int(x.h, 0, 9999), alt: scrub(x.alt, 80) })) };
}

function cleanPkg(b, old) {
  const title = clean(b && b.title, 60), price = int(b && b.price, 0, 1e6);
  if (title.length < 2) return { error: 'title' }; if (!(price > 0)) return { error: 'price' };
  const dep = b.deposit === '' || b.deposit == null ? null : int(b.deposit, 0, price);
  return { id: (old && old.id) || 'p' + hex(4), title, price, includes: clean(b.includes, 300), deposit: dep };
}
const cleanLink = s => { let u = clean(s, 200); if (!u) return ''; if (!/^https?:\/\//i.test(u) && /^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(u)) u = 'https://' + u; return /^https?:\/\/[^\s"'`<>\\]{4,196}$/i.test(u) ? u : ''; };

/* the join form → a clean record, or {error}. Pure. */
export function parseJoin(b = {}) {
  const contact = clean(b.name, 60), name = clean(b.business, 60), phone = normPhone(b.phone);
  if (contact.length < 2) return { error: 'name' };
  if (name.length < 2) return { error: 'business' };
  if (!CATS[String(b.category || '')]) return { error: 'category' };
  const areas = pick(b.areas, AREAS); if (!areas.length) return { error: 'areas' };
  if (!isIlMobile(phone)) return { error: 'phone' };
  if (b.consent !== true) return { error: 'consent' };
  return { name, contact, category: String(b.category), areas, phone, price_range: clean(b.price_range, 60), link: cleanLink(b.link) };
}

/* ── index keys: what the owner makes is seen at once (list() lags its own writes), and limits are read from here ── */
async function idxGet(env, k) { const a = await getJ(env, k); return Array.isArray(a) ? a.map(String) : []; }
async function idxAdd(env, k, v) { const a = await idxGet(env, k); if (a.includes(v)) return a; a.unshift(v); await putJ(env, k, a.slice(0, MAX_IDX)); return a; }
/* every record of a kind: the index, plus anything a prefix read still finds (an index write that was lost heals here) */
async function allOf(env, prefix, idxKey) {
  const idx = await idxGet(env, idxKey), found = await kvPrefix(env, prefix).catch(() => ({}));
  const out = {}; for (const [k, v] of Object.entries(found || {})) { const r = pj(v); if (r) out[k] = r; }
  await Promise.all(idx.filter(k => !out[k]).map(async k => { const r = await getJ(env, prefix + k); if (r) out[k] = r; }));
  /* a record the owner just changed: the read by key is the fresh one */
  await Promise.all(idx.slice(0, 60).map(async k => { const r = await getJ(env, prefix + k); if (r) out[k] = r; else delete out[k]; }));
  const miss = Object.keys(out).filter(k => !idx.includes(k));
  if (miss.length) await putJ(env, idxKey, [...idx, ...miss].slice(0, MAX_IDX)).catch(() => {});
  return out;
}
async function activeVendors(env) {
  const ids = await idxGet(env, 'vendoridx');
  return (await Promise.all(ids.slice(0, MAX_VENDORS).map(id => getJ(env, 'vendor:' + id)))).filter(v => v && v.status === 'active' && CATS[v.category]);
}
async function bump(env, key, ttl) { const n = Number(await env.RATE.get(key).catch(() => 0)) || 0; await env.RATE.put(key, String(n + 1), { expirationTtl: ttl }).catch(() => {}); return n; }
const ipOf = request => request.headers.get('cf-connecting-ip') || 'x';
const hourOf = now => new Date(now).toISOString().slice(0, 13);

/* PUBLIC: POST /api/vendors {action: state | interest | list | lead, session?}. Never an error wording: a refusal is {ok:true} with nothing done, or `need`. */
export async function handleVendors(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const mode = vendorsMode(env), pub = mode === 'on' ? 'on' : 'soon';
  if (!env.RATE) return d.okJson({ ok: true, mode: 'soon' }, origin);
  const now = d.now ? d.now() : Date.now(), today = ilDay(now), action = String(b.action || 'state');
  if (await bump(env, `vip:${ipOf(request)}:${hourOf(now)}`, 7200) >= 300) return d.okJson({ ok: true, mode: pub }, origin);
  const phone = b.session && d.sessionPhone ? String(await d.sessionPhone(env, String(b.session)).catch(() => '') || '') : '';
  const base = new URL(request.url).origin;

  if (action === 'state') {
    const out = { ok: true, mode: pub, signed: !!phone, interested: !!(phone && await env.RATE.get('vinterest:' + phone).catch(() => null)) };
    if (pub === 'on' && phone && d.eventsOf) {
      const evs = (await d.eventsOf(env, phone).catch(() => [])) || [];
      const next = evs.map(e => toIso(e.event_date)).filter(x => x && x >= today).sort()[0];
      if (next) out.event_date = next;
    }
    return d.okJson(out, origin);
  }
  if (action === 'interest') {
    if (!phone) return d.okJson({ ok: true, mode: pub, need: 'login' }, origin);
    if (!(await env.RATE.get('vinterest:' + phone).catch(() => null))) { await putJ(env, 'vinterest:' + phone, { phone, at: new Date(now).toISOString() }); await idxAdd(env, 'vinterestidx', phone); }
    return d.okJson({ ok: true, mode: pub, saved: true }, origin);
  }
  if (pub !== 'on') return d.okJson({ ok: true, mode: 'soon' }, origin);   /* behind the switch: nothing below exists */

  if (action === 'list') {
    const all = await activeVendors(env), area = AREAS.includes(String(b.area || '')) ? String(b.area) : '';
    const groups = Object.keys(CATS).map(cat => {
      const inCat = all.filter(v => v.category === cat), here = area ? inCat.filter(v => (v.areas || []).includes(area)) : inCat;
      return { cat, he: CATS[cat], total: inCat.length, vendors: pickDaily(here, today).map(v => pubVendor(v, base)) };
    }).filter(g => g.total);
    return d.okJson({ ok: true, mode: 'on', day: today, area, areas: AREAS.filter(a => all.some(v => (v.areas || []).includes(a))), groups }, origin);
  }
  if (action === 'lead') {
    if (!phone) return d.okJson({ ok: true, mode: 'on', need: 'login' }, origin);
    const v = /^v[0-9a-f]{10}$/.test(String(b.vendor || '')) ? await getJ(env, 'vendor:' + b.vendor) : null;
    if (!v || v.status !== 'active') return d.okJson({ ok: true, mode: 'on', sent: false }, origin);
    if (await bump(env, `vleadn:${phone}:${today}`, 2 * 86400) >= 10) return d.okJson({ ok: true, mode: 'on', sent: true }, origin);   /* a flood is dropped quietly */
    const p = (v.packages || []).find(x => String(x.id) === String(b.pkg || '')) || null, m = p ? depositOf(v, p) : { price: 0, deposit: 0 };
    let who = { name: '', t8: '' };
    if (d.eventsOf) { const evs = (await d.eventsOf(env, phone).catch(() => [])) || []; const e = evs.filter(x => toIso(x.event_date) >= today).sort((a, c) => toIso(a.event_date).localeCompare(toIso(c.event_date)))[0] || evs[0]; if (e) who = { name: clean(e.event_name, 80), t8: String(e.token || '').slice(0, 8) }; }
    const key = `${v.id}:${now}`, date = isDay(b.date) && b.date >= today ? String(b.date) : '';
    const rec = { key, vendor: v.id, vendor_name: v.name, pkg: p ? p.id : '', pkg_title: p ? p.title : '', price: m.price, deposit: m.deposit, date, note: clean(b.note, 300), phone, name: who.name, t8: who.t8, state: 'new', team_note: '', book: '', at: new Date(now).toISOString() };
    await putJ(env, 'vlead:' + key, rec); await idxAdd(env, 'vleadidx', key);
    if (d.slackPost) await d.slackPost(env, `*פנייה חדשה לספק:* ${v.name}${rec.pkg_title ? ' · ' + rec.pkg_title : ''}${date ? ' · ' + date.split('-').reverse().join('.') : ''}${who.name ? ' · ' + who.name : ''}\nלטיפול: https://ishur.io/next/vendors.html#leads`, { oneoff: true }).catch(() => {});
    return d.okJson({ ok: true, mode: 'on', sent: true }, origin);
  }
  return d.okJson({ ok: true, mode: 'on' }, origin);
}

/* PUBLIC: GET /api/vendor-img/<vendor id>/<key>. Only with the switch on, only an active vendor, only a photo on its list. */
export async function handleVendorImg(env, pathname) {
  const miss = () => new Response('not-found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const m = String(pathname || '').match(/^\/api\/vendor-img\/(v[0-9a-f]{10})\/([0-9a-f]{12})$/);
  if (!m || !env.RATE || vendorsMode(env) !== 'on') return miss();
  const v = await getJ(env, 'vendor:' + m[1]);
  if (!v || v.status !== 'active' || !(v.portfolio || []).some(x => x.key === m[2])) return miss();
  const got = await env.RATE.getWithMetadata(`vimg:${m[1]}:${m[2]}`, { type: 'arrayBuffer' }).catch(() => null);
  if (!got || !got.value) return miss();
  return new Response(got.value, { headers: { 'Content-Type': (got.metadata && got.metadata.mime) || 'image/jpeg', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
}

/* PUBLIC: POST /api/vendor-join {action: state} | {name, business, category, areas[], phone, price_range, link, consent:true}.
   Closed with the switch on "soon" (nothing is stored). Always answers ok to a well-formed body. A phone that is already a vendor is never overwritten. */
export async function handleVendorJoin(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const open = vendorsMode(env) !== 'soon' && !!env.RATE;
  if (b.action === 'state' || !open) return d.okJson({ ok: true, open, cats: CATS, areas: AREAS }, origin);
  const now = d.now ? d.now() : Date.now(), p = parseJoin(b);
  if (p.error) return d.okJson({ ok: false, field: p.error }, origin);
  const seen = await bump(env, `vjoinip:${ipOf(request)}:${hourOf(now)}`, 7200);
  if (seen >= 60) return d.okJson({ ok: true, open }, origin);
  const flag = clean(b.website, 50) ? 'hp' : seen >= 6 ? 'flood' : '';
  if (await env.RATE.get('vendorph:' + p.phone).catch(() => null)) return d.okJson({ ok: true, open }, origin);
  const idx = await idxGet(env, 'vendoridx'); if (idx.length >= MAX_VENDORS) return d.okJson({ ok: true, open }, origin);
  const at = new Date(now).toISOString(), id = 'v' + hex(5);
  const rec = { id, ...p, status: 'new', fee_pct: 0, deposit_fixed: 0, packages: [], portfolio: [], about: '', notes: '', agreement: '', consent_at: at, src: 'join', at, updated_at: at };
  if (flag) rec.flag = flag;
  await putJ(env, 'vendor:' + id, rec); await env.RATE.put('vendorph:' + p.phone, id); await idxAdd(env, 'vendoridx', id);
  if (!flag && d.slackPost) await d.slackPost(env, `*ספק חדש מילא את טופס ההצטרפות:* ${rec.name} · ${CATS[rec.category]} · ${rec.areas.join(', ')}\nלאישור: https://ishur.io/next/vendors.html`, { oneoff: true }).catch(() => {});
  return d.okJson({ ok: true, open }, origin);
}

/* PURE. Deposits collected = our commission, per vendor and month (the Israel month of the payment). Under this model nothing is owed to a vendor. */
export function moneyOf(books) {
  const by = {}; let deposits = 0, refunded = 0;
  for (const k of books || []) {
    if (!k || !k.pay || k.pay.status !== 'paid' || !k.pay.at) continue;
    const month = ilDay(Date.parse(k.pay.at)).slice(0, 7), key = k.vendor + '|' + month, dep = int(k.deposit, 0, 1e6), back = k.refund && k.refund.ref ? dep : 0;
    const r = by[key] || (by[key] = { vendor: k.vendor, vendor_name: k.vendor_name || '', month, n: 0, deposits: 0, refunded: 0, net: 0 });
    r.n++; r.deposits += dep; r.refunded += back; r.net = r.deposits - r.refunded; deposits += dep; refunded += back;
  }
  return { rows: Object.values(by).sort((a, b) => b.month.localeCompare(a.month) || a.vendor_name.localeCompare(b.vendor_name)), deposits, refunded, net: deposits - refunded, owed_to_vendors: 0 };
}

function fromB64(s) { const bin = atob(String(s || '').replace(/^data:[^,]*,/, '')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
function toB64(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }

/* OWNER / ADMIN: POST /api/vendors-admin {admin_key, action}
   list · save {vendor} · pkg {id, pkg} · pkg-del {id, pkg_id} · photo {id, data (base64), w, h, alt} · photo-del {id, key} · photo-get {id, key}
   lead-set {key, state?, team_note?} · book-new {lead | vendor, pkg, client_name, client_phone, date} · book-set {id, state?, pay_ref?, unpay?, refund_ref?, note?}
   A change answers {ok:true, changed:true, log (one line in words for the change log)}; a repeat that changes nothing answers changed:false. */
export async function handleVendorsAdmin(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key || request.headers.get('x-admin-key') || '')) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const who = String(request.headers.get('x-ishur-user') || '').trim().toLowerCase();
  if (who && d.rolesOf) { const roles = await d.rolesOf(env, who).catch(() => []); if (!roles.some(r => r === 'admin' || r === 'owner')) return d.okJson({ ok: false, error: 'admin-only', he: 'האזור הזה פתוח לבעלים ולמנהלת בלבד.' }, origin); }
  const now = d.now ? d.now() : Date.now(), at = new Date(now).toISOString(), action = String(b.action || 'list');
  const no = (error, he) => d.okJson({ ok: false, error, he }, origin);
  const done = (log, extra) => d.okJson({ ok: true, changed: true, log, ...extra }, origin);
  const vid = s => (/^v[0-9a-f]{10}$/.test(String(s || '')) ? String(s) : '');
  const row = v => ({ ...v, money: (v.packages || []).map(p => ({ id: p.id, ...depositOf(v, p) })) });

  if (action === 'list') {
    const [vs, ls, bs, interest] = await Promise.all([allOf(env, 'vendor:', 'vendoridx'), allOf(env, 'vlead:', 'vleadidx'), allOf(env, 'vbook:', 'vbookidx'), idxGet(env, 'vinterestidx')]);
    const books = Object.values(bs).sort((a, c) => String(c.at).localeCompare(String(a.at)));
    return d.okJson({ ok: true, mode: vendorsMode(env), cats: CATS, areas: AREAS, statuses: STATUS_HE, lead_states: LEAD_HE, book_states: BOOK_HE, max_photos: MAX_PHOTOS, max_packages: MAX_PACKAGES,
      vendors: Object.values(vs).map(row).sort((a, c) => String(c.at).localeCompare(String(a.at))),
      leads: Object.values(ls).sort((a, c) => String(c.at).localeCompare(String(a.at))), books, money: moneyOf(books), interest: interest.length }, origin);
  }

  if (action === 'save') {
    const x = b.vendor && typeof b.vendor === 'object' ? b.vendor : {}, id = vid(x.id), old = id ? await getJ(env, 'vendor:' + id) : null;
    if (id && !old) return no('not-found', 'הספק לא נמצא.');
    const v = old ? { ...old } : { id: 'v' + hex(5), name: '', contact: '', category: '', areas: [], phone: '', status: 'new', fee_pct: 0, deposit_fixed: 0, packages: [], portfolio: [], about: '', notes: '', agreement: '', price_range: '', link: '', src: 'admin', at };
    if (x.name != null) v.name = clean(x.name, 60);
    if (x.contact != null) v.contact = clean(x.contact, 60);
    if (x.category != null) v.category = CATS[String(x.category)] ? String(x.category) : v.category;
    if (x.areas != null) v.areas = pick(x.areas, AREAS);
    if (x.about != null) v.about = clean(x.about, 300);
    if (x.notes != null) v.notes = clean(x.notes, 1000);
    if (x.agreement != null) v.agreement = clean(x.agreement, 120);
    if (x.price_range != null) v.price_range = clean(x.price_range, 60);
    if (x.link != null) v.link = cleanLink(x.link);
    if (x.fee_pct != null) v.fee_pct = Math.min(50, Math.max(0, Math.round(Number(x.fee_pct) * 10) / 10 || 0));
    if (x.deposit_fixed != null) v.deposit_fixed = int(x.deposit_fixed, 0, 1e6);
    if (x.flag === '') delete v.flag;
    if (x.status != null) { if (!STATUSES.includes(x.status)) return no('bad-status', 'סטטוס לא מוכר.'); v.status = x.status; }
    if (v.name.length < 2) return no('name', 'צריך שם לעסק.');
    if (!CATS[v.category]) return no('category', 'בוחרים קטגוריה.');
    let ph = v.phone;
    if (x.phone != null) { ph = normPhone(x.phone); if (!isIlMobile(ph)) return no('phone', 'צריך מספר נייד ישראלי מלא.'); }
    if (!isIlMobile(ph)) return no('phone', 'צריך מספר נייד ישראלי מלא.');
    if (ph !== v.phone) { const other = await env.RATE.get('vendorph:' + ph).catch(() => null); if (other && other !== v.id) return no('phone-taken', 'המספר הזה כבר רשום אצל ספק אחר.'); }
    if (v.status === 'active') {
      if (!v.areas.length) return no('areas', 'ספק פעיל צריך לפחות אזור אחד.');
      if (!(v.packages || []).length) return no('packages', 'ספק פעיל צריך לפחות חבילה אחת עם מחיר.');
    }
    if (!old && (await idxGet(env, 'vendoridx')).length >= MAX_VENDORS) return no('full', 'הגענו למספר הספקים המרבי.');
    if (old && JSON.stringify({ ...v, phone: ph }) === JSON.stringify(old)) return d.okJson({ ok: true, changed: false, row: row(old) }, origin);
    if (old && old.phone && old.phone !== ph) await env.RATE.delete('vendorph:' + old.phone).catch(() => {});
    v.phone = ph; v.updated_at = at;
    await putJ(env, 'vendor:' + v.id, v); await env.RATE.put('vendorph:' + ph, v.id); if (!old) await idxAdd(env, 'vendoridx', v.id);
    return done(`${old ? (x.status != null && x.status !== old.status ? STATUS_HE[v.status] : 'עדכון פרטים') : 'ספק חדש'} · ${v.name}`, { row: row(v) });
  }

  if (['pkg', 'pkg-del', 'photo', 'photo-del', 'photo-get'].includes(action)) {
    const v = vid(b.id) ? await getJ(env, 'vendor:' + b.id) : null; if (!v) return no('not-found', 'הספק לא נמצא.');
    v.packages = v.packages || []; v.portfolio = v.portfolio || [];
    if (action === 'pkg') {
      const x = b.pkg && typeof b.pkg === 'object' ? b.pkg : {}, i = v.packages.findIndex(p => String(p.id) === String(x.id || ''));
      if (i < 0 && v.packages.length >= MAX_PACKAGES) return no('full', `עד ${MAX_PACKAGES} חבילות לספק.`);
      const p = cleanPkg(x, i >= 0 ? v.packages[i] : null);
      if (p.error) return no(p.error, p.error === 'price' ? 'צריך מחיר בשקלים.' : 'צריך שם לחבילה.');
      if (i >= 0 && JSON.stringify(p) === JSON.stringify(v.packages[i])) return d.okJson({ ok: true, changed: false, row: row(v) }, origin);
      if (i >= 0) v.packages[i] = p; else v.packages.push(p);
      v.updated_at = at; await putJ(env, 'vendor:' + v.id, v);
      return done(`חבילה ${i >= 0 ? 'עודכנה' : 'נוספה'} · ${v.name} · ${p.title} · ₪${p.price}`, { row: row(v) });
    }
    if (action === 'pkg-del') {
      const left = v.packages.filter(p => String(p.id) !== String(b.pkg_id || '')); if (left.length === v.packages.length) return d.okJson({ ok: true, changed: false, row: row(v) }, origin);
      if (v.status === 'active' && !left.length) return no('packages', 'ספק פעיל צריך לפחות חבילה אחת. קודם משהים אותו.');
      v.packages = left; v.updated_at = at; await putJ(env, 'vendor:' + v.id, v);
      return done(`חבילה נמחקה · ${v.name}`, { row: row(v) });
    }
    if (action === 'photo') {
      /* the limit is the vendor's own list, read by key */
      if (v.portfolio.length >= MAX_PHOTOS) return no('full', `עד ${MAX_PHOTOS} תמונות לספק. מוחקים אחת כדי להוסיף.`);
      const max = d.MAX_IMAGE_BYTES || 4 * 1024 * 1024, data = String(b.data || '');
      if (data.length > Math.ceil(max / 3) * 4 + 64) return no('image-too-large', 'התמונה גדולה מדי.');
      let bytes; try { bytes = fromB64(data); } catch { return no('unsupported-image', 'אפשר להעלות רק תמונת JPG או PNG.'); }
      if (!bytes.length) return no('unsupported-image', 'אפשר להעלות רק תמונת JPG או PNG.');
      if (bytes.length > max) return no('image-too-large', 'התמונה גדולה מדי.');
      const mime = d.sniffImage ? d.sniffImage(bytes.subarray(0, 16)) : null;
      if (!mime) return no('unsupported-image', 'אפשר להעלות רק תמונת JPG או PNG.');
      const key = hex(6);
      await env.RATE.put(`vimg:${v.id}:${key}`, bytes.buffer, { metadata: { mime } });
      v.portfolio.push({ key, w: int(b.w, 0, 9999), h: int(b.h, 0, 9999), alt: clean(b.alt, 80) }); v.updated_at = at; await putJ(env, 'vendor:' + v.id, v);
      return done(`תמונה נוספה · ${v.name} · ${v.portfolio.length} מתוך ${MAX_PHOTOS}`, { row: row(v), key });
    }
    if (action === 'photo-del') {
      if (!v.portfolio.some(x => x.key === b.key)) return d.okJson({ ok: true, changed: false, row: row(v) }, origin);
      v.portfolio = v.portfolio.filter(x => x.key !== b.key); v.updated_at = at; await putJ(env, 'vendor:' + v.id, v);
      await env.RATE.delete(`vimg:${v.id}:${String(b.key)}`).catch(() => {});
      return done(`תמונה נמחקה · ${v.name}`, { row: row(v) });
    }
    /* photo-get: the back office shows a vendor's photos also while the public page is closed, so it never uses the public address */
    if (!v.portfolio.some(x => x.key === b.key)) return no('not-found', 'התמונה לא נמצאה.');
    const got = await env.RATE.getWithMetadata(`vimg:${v.id}:${String(b.key)}`, { type: 'arrayBuffer' }).catch(() => null);
    if (!got || !got.value) return no('not-found', 'התמונה לא נמצאה.');
    return d.okJson({ ok: true, changed: false, mime: (got.metadata && got.metadata.mime) || 'image/jpeg', data: toB64(got.value) }, origin);
  }

  if (action === 'lead-set') {
    const key = /^v[0-9a-f]{10}:\d{10,16}$/.test(String(b.key || '')) ? String(b.key) : '', l = key ? await getJ(env, 'vlead:' + key) : null;
    if (!l) return no('not-found', 'הפנייה לא נמצאה.');
    const was = JSON.stringify(l);
    if (b.state != null) { if (!LEAD_STATES.includes(b.state)) return no('bad-state', 'מצב לא מוכר.'); l.state = b.state; }
    if (b.team_note != null) l.team_note = clean(b.team_note, 500);
    if (JSON.stringify(l) === was) return d.okJson({ ok: true, changed: false, lead: l }, origin);
    l.updated_at = at; await putJ(env, 'vlead:' + key, l);
    return done(`פנייה לספק ${l.vendor_name} · ${b.state != null ? LEAD_HE[l.state] : 'הערה'}`, { lead: l });
  }

  if (action === 'book-new') {
    let l = null, src = b;
    if (b.lead) { l = /^v[0-9a-f]{10}:\d{10,16}$/.test(String(b.lead)) ? await getJ(env, 'vlead:' + b.lead) : null; if (!l) return no('not-found', 'הפנייה לא נמצאה.');
      if (l.book) return d.okJson({ ok: true, changed: false, book: await getJ(env, 'vbook:' + l.book), lead: l }, origin);
      src = { vendor: l.vendor, pkg: b.pkg || l.pkg, client_name: l.name, client_phone: l.phone, date: b.date || l.date }; }
    const v = vid(src.vendor) ? await getJ(env, 'vendor:' + src.vendor) : null; if (!v) return no('not-found', 'הספק לא נמצא.');
    const p = (v.packages || []).find(x => String(x.id) === String(src.pkg || '')); if (!p) return no('pkg', 'בוחרים חבילה, כדי שהמחיר והמקדמה יהיו קבועים בהזמנה.');
    const phone = normPhone(src.client_phone || ''); if (!isIlMobile(phone)) return no('phone', 'צריך את הנייד של הלקוח.');
    const m = depositOf(v, p), id = 'b' + hex(5);
    /* the price, the deposit and the balance are frozen here: a later price change never moves an open booking */
    const k = { id, vendor: v.id, vendor_name: v.name, pkg: p.id, pkg_title: p.title, price: m.price, deposit: m.deposit, balance: m.balance, client_name: clean(src.client_name, 80), client_phone: phone,
      date: isDay(src.date) ? String(src.date) : '', lead: l ? l.key : '', state: 'requested', note: clean(b.note, 500),
      pay: { status: 'none', method: '', ref: '', at: '', by: '', link_id: null, link_url: null }, refund: null, at, updated_at: at };
    await putJ(env, 'vbook:' + id, k); await idxAdd(env, 'vbookidx', id);
    if (l) { l.state = 'booked'; l.book = id; l.updated_at = at; await putJ(env, 'vlead:' + l.key, l); }
    return done(`הזמנה חדשה · ${v.name} · ${p.title} · מקדמה ₪${m.deposit} מתוך ₪${m.price}`, { book: k, lead: l });
  }

  if (action === 'book-set') {
    const id = /^b[0-9a-f]{10}$/.test(String(b.id || '')) ? String(b.id) : '', k = id ? await getJ(env, 'vbook:' + id) : null;
    if (!k) return no('not-found', 'ההזמנה לא נמצאה.');
    const was = JSON.stringify(k); let log = '';
    if (b.note != null) k.note = clean(b.note, 500);
    if (b.unpay === true && k.pay && k.pay.status === 'paid') {
      /* a mark made by mistake; a payment that came through a pay link is not taken back by hand */
      if (k.pay.method !== 'manual') return no('not-manual', 'התשלום הזה לא סומן ידנית, ואי אפשר לבטל אותו מכאן.');
      k.pay = { status: 'none', method: '', ref: '', at: '', by: '', link_id: k.pay.link_id || null, link_url: k.pay.link_url || null }; if (k.state === 'deposit-paid') k.state = 'vendor-confirmed'; log = 'סימון התשלום בוטל';
    }
    if (b.state != null) {
      if (!BOOK_STATES.includes(b.state)) return no('bad-state', 'מצב לא מוכר.');
      if (b.state === 'deposit-paid' && !(k.pay && k.pay.status === 'paid')) {
        const ref = clean(b.pay_ref, 80); if (ref.length < 2) return no('ref', 'כותבים אסמכתא לתשלום (מספר אישור או קבלה).');
        k.pay = { ...(k.pay || {}), status: 'paid', method: 'manual', ref, at, by: who || 'owner' };
      }
      if ((b.state === 'requested' || b.state === 'vendor-confirmed') && k.pay && k.pay.status === 'paid') return no('paid', 'המקדמה כבר מסומנת כשולמה. אם זו טעות, מבטלים קודם את הסימון.');
      k.state = b.state; log = log || BOOK_HE[k.state] + (b.state === 'deposit-paid' ? ` · ₪${k.deposit} · אסמכתא ${k.pay.ref}` : '');
    }
    if (b.refund_ref != null) {
      const ref = clean(b.refund_ref, 80);
      if (!(k.pay && k.pay.status === 'paid')) return no('not-paid', 'אין מקדמה ששולמה בהזמנה הזאת.');
      if (k.state !== 'cancelled') return no('not-cancelled', 'מסמנים החזר רק בהזמנה שבוטלה.');
      if (ref.length < 2) return no('ref', 'כותבים אסמכתא להחזר.');
      k.refund = { ref, at, by: who || 'owner' }; log = `מקדמה הוחזרה · ₪${k.deposit} · אסמכתא ${ref}`;
    }
    if (JSON.stringify(k) === was) return d.okJson({ ok: true, changed: false, book: k }, origin);
    k.updated_at = at; await putJ(env, 'vbook:' + id, k);
    return done(`הזמנה אצל ${k.vendor_name} · ${log || 'הערה'}`, { book: k });
  }
  return d.deny(400, 'unknown-action', origin);
}

/* the change log (index.js CHANGE_ROUTES): the wrapper asks once before the answer exists (j = {}) and once with it */
export const ADMIN_READS = ['list', 'photo-get'];
export const adminChanged = (b, j) => !!b && !!b.action && !ADMIN_READS.includes(String(b.action)) && (!j || j.changed !== false);
