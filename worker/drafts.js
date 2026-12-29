/* ============================================================================
   ishur.io · drafts.js · "אין לי עדיין רשימה" (29/12/2026, Richard)
   ----------------------------------------------------------------------------
   A visitor with no guest list opens a DRAFT event on start.html, types the
   guests with us, and only a payment turns it into an event.

   A draft has NO token:<uuid> record and no row in the events sheet, so no
   send path knows it. Its future event token is reserved in the draft and
   locked (draftlock:<token>); whatsapp.js post() refuses the guests channel
   for a locked token (the belt).

   KV   draft:<id>        the record (phone, reserved token, state, setup, counts, quote)
        draftrows:<id>    the typed list (gldraft.js cleanDraft shape)
        draftimg:<id>     the invitation image (optional)
        draftby:<phone>   the one open draft of that phone
        draftlock:<token> the belt, deleted when the payment lands
        draftopen         { <id>: phone }  open drafts, read by key (leads screen + retention; never list())
        draftpend         [ids] paid drafts whose list is not yet verified in the sheet
        draftsetup:<token> what was typed in the draft's details step (prefills upload.html)
   States: draft → checkout → paid → (verified: every draft key is deleted)

   Nothing here calls an AI model or a paid API. The one message is the login
   code (account.js sendLoginCode), sent because the visitor pressed the button.
   No reminders are sent to abandoned drafts (Richard 29/12): there is no code for it.
   ========================================================================== */
import { cleanDraft } from './gldraft.js';
import { guestsFromRows, parseGuestFile, normPhone as parsePhone } from './parse.js';
import { priceQuote, tierFor, recommendPlan, PLAN_HE, OCCASION_HE, coerceHostesses, pickBundle, HOSTESS_PRICE, DESIGN_PRICE, purchaseCovered, alcoholPrice, SMALL_PRICES_FROM, SMALL_PRICES_GRACE_END } from './paylink.js';
import { sendLoginCode } from './account.js';
import { alcoholOn, offerable as alcoholOfferable } from './alcohol.js';   /* 29/12 ניהול אלכוהול באירוע */
import { ownOn, findByPhone, newItemId, leadFromRec } from './leads-own.js';
import { writeChange } from './leads-sync.js';
import { slackPost } from './slack.js';

export const DRAFT_STATUS = 'טיוטה · לא שולם', DRAFT_STATUS_COLOR = '#e2445c';
export const MAX_ROWS = 910, FREE = 10, KEEP_DAYS = 90, SLACK_AT = 5;
const DAY = 86400, KV_TTL = (KEEP_DAYS + 10) * DAY, OTP_TTL = 600, OTP_TRIES = 5, SESSION_DAYS = 90;
const ID_RE = /^[0-9a-f]{32}$/, TOKEN_RE = /^[0-9a-f-]{36}$/;
const HEADER = ['שם', 'טלפון', 'כמות'];
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const jparse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const kvJson = async (env, k) => jparse(await env.RATE.get(k).catch(() => null));
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/* ── the session: its own prefix and signing label, so it opens nothing but the draft routes ── */
async function hmac32(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(secret || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
export async function mintDraftSession(env, phone, now = Date.now()) {
  const exp = Math.floor(now / 1000) + SESSION_DAYS * DAY, nonce = hex(16);
  return `drf.${phone}.${exp}.${nonce}.${await hmac32(env.ADMIN_KEY, `drf:${phone}:${exp}:${nonce}`)}`;
}
/* → phone, or '' */
export async function verifyDraftSession(env, s, safeEqual, now = Date.now()) {
  const m = String(s || '').match(/^drf\.(972\d{8,9})\.(\d{10})\.([0-9a-f]{32})\.([0-9a-f]{32})$/);
  if (!m || !env.ADMIN_KEY || Number(m[2]) * 1000 < now) return '';
  return safeEqual(m[4], await hmac32(env.ADMIN_KEY, `drf:${m[1]}:${m[2]}:${m[3]}`)) ? m[1] : '';
}

/* ── counting and pricing (pure) ── */
/* The same reading the guest-file upload does (parse.js), so the number priced at checkout is the number the import writes. */
export function readRows(rows) {
  const r = guestsFromRows([HEADER, ...(rows || []).map(x => [x.name, x.phone, String(x.count || 1)])]);
  return { guests: r.guests, n: r.guests.length, bad: r.skipped.length };
}
/* smallest package where package + 10 free records ≥ the typed count; null = nothing typed or above the table */
export function pickTier(n) {
  n = Number(n) || 0;
  if (n <= 0 || n > MAX_ROWS) return null;
  return tierFor(Math.max(1, n - FREE));
}
export function hostessChoices(tier, now = Date.now()) {
  return [1, 2, 3].filter(h => coerceHostesses(tier, h).n === h && (pickBundle(tier, h, now) || HOSTESS_PRICE[h]));
}
/* the packages that exist for this count and these answers, each priced by paylink.js priceQuote */
/* 29/12 alcohol (alcohol.js): priced only when the caller says the add-on is offered (switch on, event more than 3 days ahead) */
export function priceOptions(d, n, { calls = 0, hostesses = 0, design = false, alcohol = false } = {}, now = Date.now(), { alcoholOffer = false } = {}) {
  const tier = pickTier(n);
  if (!tier) return null;
  const allowed = hostessChoices(tier, now);
  const h = allowed.includes(Number(hostesses)) ? Number(hostesses) : 0;
  const ask = plan => priceQuote({ plan, records: tier, phone: d.phone, name: d.name || 'לקוח', occasion: (d.setup || {}).occasion || '', event_date: (d.setup || {}).event_date || '',
    addons: { hostesses: h, design: !!design && !d.img, ...(alcoholOffer && alcohol && h > 0 ? { alcohol: true } : {}) }, no_calls: plan === 'basic' && h > 0, now });
  const keyOf = q => q.plan + (q.no_calls ? ':n' : '');
  const options = [], seen = new Set();
  for (const plan of ['basic', 'pro', 'premium']) {
    const r = ask(plan); if (!r.ok) continue;
    const k = keyOf(r.quote); if (seen.has(k)) continue; seen.add(k);
    options.push({ key: k, plan, name: r.quote.bundle ? r.quote.bundle_name : PLAN_HE[r.quote.plan], sum: r.quote.sum, lines: r.quote.lines.map(l => ({ label: l.label, price: l.price })) });
  }
  if (!options.length) return null;
  const rec = ask(recommendPlan({ calls_rounds: calls }));
  const recommended = rec.ok && seen.has(keyOf(rec.quote)) ? keyOf(rec.quote) : options[0].key;
  return { n, tier, free_left: Math.max(0, Math.min(FREE, tier + FREE - n)), hostesses: h, hostess_choices: allowed, design_offer: !d.img, design: !!design && !d.img, design_price: DESIGN_PRICE, options, recommended,
    /* 29/12: the alcohol question exists only under a YES to hostesses; without hostesses it is not asked and not charged */
    ...(alcoholOffer && h > 0 ? { alcohol_offer: true, alcohol: !!alcohol, alcohol_price: alcoholPrice() } : {}) };
}

/* ── the store ── */
const K = { d: id => 'draft:' + id, rows: id => 'draftrows:' + id, img: id => 'draftimg:' + id, by: p => 'draftby:' + p, lock: t => 'draftlock:' + t, open: 'draftopen', pend: 'draftpend', setup: t => 'draftsetup:' + t };
export async function readDraft(env, id) { return ID_RE.test(String(id || '')) ? kvJson(env, K.d(id)) : null; }
async function saveDraft(env, d) { await env.RATE.put(K.d(d.id), JSON.stringify(d), { expirationTtl: d.state === 'paid' ? 400 * DAY : KV_TTL }); }
async function openIndex(env, fn) { const m = (await kvJson(env, K.open)) || {}; if (fn(m) !== false) await env.RATE.put(K.open, JSON.stringify(m)); return m; }
async function pendIndex(env, fn) { const l = (await kvJson(env, K.pend)) || []; const out = fn(l); await env.RATE.put(K.pend, JSON.stringify(out)); return out; }
export async function draftOfPhone(env, phone) {
  const id = await env.RATE.get(K.by(phone)).catch(() => null);
  const d = id ? await readDraft(env, id) : null;
  return d && d.phone === phone && (d.state === 'draft' || d.state === 'checkout') ? d : null;
}
async function rowsOf(env, id) { const v = await kvJson(env, K.rows(id)); return v && Array.isArray(v.rows) ? v.rows : []; }
const viewOf = (d, rows) => ({ state: d.state, name: d.name, setup: d.setup || {}, img: !!d.img, rows, typed: d.typed || 0, n: d.n || 0, bad: d.bad || 0, edit: d.edit, keep_days: KEEP_DAYS, max: MAX_ROWS });

/* every key of one draft, gone (the delete button, the retention job, and a verified import) */
export async function wipeDraft(env, d, { keepLock = false } = {}) {
  for (const k of [K.rows(d.id), K.img(d.id), K.d(d.id)]) await env.RATE.delete(k).catch(() => {});
  if ((await env.RATE.get(K.by(d.phone)).catch(() => null)) === d.id) await env.RATE.delete(K.by(d.phone)).catch(() => {});
  if (!keepLock && d.token) await env.RATE.delete(K.lock(d.token)).catch(() => {});
  await openIndex(env, m => { if (!(d.id in m)) return false; delete m[d.id]; }).catch(() => {});
}

/* ── the leads screen: its own status, never over a status the team set ── */
async function leadMark(env, d, deps, now) {
  if (!ownOn(env) || (deps.isTestPhone && deps.isTestPhone(env, d.phone))) return;
  const had = await findByPhone(env, d.phone, now);
  if (had && had.status && had.status !== 'חדש' && had.status !== DRAFT_STATUS) return;
  const id = had ? had.item_id : newItemId(now);
  const lead = { ...leadFromRec(had, d.phone, { name: d.name, occasion: OCCASION_HE[(d.setup || {}).occasion] || '', source: 'טיוטה בלי רשימה', types: ['טיוטה'], at: new Date(now).toISOString() }, { id, now }), status: DRAFT_STATUS };
  await writeChange(env, id, { lead }, now);
}
async function leadUnmark(env, phone, now) {
  if (!ownOn(env)) return;
  const had = await findByPhone(env, phone, now);
  if (had && had.status === DRAFT_STATUS) await writeChange(env, had.item_id, { lead: { ...had, status: 'חדש', stage: 'טיוטה נמחקה', m_at: new Date(now).toISOString() } }, now);
}
/* the leads board answer: each lead with an open draft carries its live count and last edit (the status label and its
   colour are known to next/leads.html; the stored labels of the status manager are not touched) */
export async function draftsOnBoard(env, body) {
  if (!draftsOn(env) || !body || !Array.isArray(body.items) || !env.RATE) return body;
  const open = (await kvJson(env, K.open)) || {}, by = {};
  for (const id of Object.keys(open).slice(0, 300)) { const d = await readDraft(env, id); if (d && (d.state === 'draft' || d.state === 'checkout')) by[d.phone] = { n: d.n || 0, typed: d.typed || 0, at: new Date(d.edit || d.at).toISOString(), state: d.state }; }
  return { ...body, items: body.items.map(l => (l && by[l.phone] ? { ...l, draft: by[l.phone], guests: by[l.phone].n } : l)) };
}

/* the switch of the whole flow. Off (or missing) = exactly as before the feature: no route, no key read at a payment,
   at a guest send or in the ten-minute job. */
export const draftsOn = env => String((env && env.DRAFT_FLOW) || '').toLowerCase() === 'on';

/* ── routes: POST /api/draft/<op> ── */
export async function handleDraft(request, env, origin, url, deps, now = Date.now()) {
  const op = url.pathname.replace(/^\/api\/draft\//, '');
  const no = (status, why) => deps.deny(status, why, origin), ok = o => deps.okJson({ ok: true, ...o }, origin);
  if (request.method !== 'POST') return no(404, 'unknown-route');
  if (!env.RATE || !env.ADMIN_KEY) return no(503, 'not-ready');
  /* the off switch of the whole flow: DRAFT_FLOW=off (wrangler.toml; missing = off). Off = no code is sent, no draft opens, no payment link; the page hands over to WhatsApp */
  if (!draftsOn(env)) return no(503, 'off');
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const multipart = /multipart\/form-data/i.test(request.headers.get('Content-Type') || '');
  let b = {}, form = null;
  try { if (multipart) { form = await request.formData(); b = { session: form.get('session') }; } else b = await request.json(); } catch { return no(400, 'bad-request'); }

  if (op === 'otp') {
    const phone = deps.normPhone(b.phone || '');
    if (!/^9725\d{8}$/.test(phone)) return no(400, 'bad-phone');
    if (clean(b.name, 60).length < 2) return no(400, 'bad-name');
    if (await deps.overBudget(env, 'rl:draftotp:' + phone, 3, 3600) || await deps.overBudget(env, 'rl:draftotpi:' + ip, 10, 3600)) return no(429, 'rate-limited');
    const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    await env.RATE.put('draftotp:' + phone, JSON.stringify({ code, tries: 0, at: now }), { expirationTtl: OTP_TTL });
    const sent = await sendLoginCode(env, phone, code, { d: deps });
    await deps.logEvent(env, { area: 'טיוטה', action: sent.ok ? `קוד כניסה לטיוטה נשלח (${sent.via})` : 'קוד כניסה לטיוטה לא נשלח', ok: sent.ok, review: !sent.ok, phone }).catch(() => {});
    return sent.ok ? ok({}) : no(502, 'send-failed');
  }
  if (op === 'login') {
    const phone = deps.normPhone(b.phone || ''), code = String(b.code || '').replace(/\D/g, '');
    if (!/^9725\d{8}$/.test(phone) || code.length !== 6) return no(403, 'bad-login');
    if (await deps.overBudget(env, 'rl:draftlogin:' + phone, 20, 3600) || await deps.overBudget(env, 'rl:draftlogini:' + ip, 30, 3600)) return no(429, 'rate-limited');
    const rec = await kvJson(env, 'draftotp:' + phone);
    if (!rec) return no(403, 'bad-login');
    /* each guess is counted before the code is compared */
    rec.tries = (rec.tries || 0) + 1;
    const left = Math.max(60, OTP_TTL - Math.floor((now - (rec.at || now)) / 1000));
    if (rec.tries > OTP_TRIES || !deps.safeEqual(code, String(rec.code))) {
      if (rec.tries >= OTP_TRIES) await env.RATE.delete('draftotp:' + phone).catch(() => {}); else await env.RATE.put('draftotp:' + phone, JSON.stringify(rec), { expirationTtl: left });
      return no(403, 'bad-login');
    }
    await env.RATE.delete('draftotp:' + phone).catch(() => {});
    const name = clean(b.name, 60);
    if (name.length >= 2) await env.RATE.put('draftname:' + phone, name, { expirationTtl: KV_TTL }).catch(() => {});
    const d = await draftOfPhone(env, phone);
    return ok({ session: await mintDraftSession(env, phone, now), draft: d ? viewOf(d, await rowsOf(env, d.id)) : null });
  }
  /* the public prefill of the setup step after the payment: the event token is the key, as on every upload-page route */
  if (op === 'prefill') {
    const t = String(b.token || '').trim();
    if (!TOKEN_RE.test(t) || !(await deps.tokenRecord(env, t))) return no(404, 'unknown-token');
    if (await deps.overBudget(env, 'rl:draftpre:' + t, 120, 3600)) return no(429, 'slow-down');
    const s = await kvJson(env, K.setup(t));
    return ok({ setup: s ? s.setup : null, image: !!(s && s.image) });
  }

  /* everything below: only the session whose phone owns the draft */
  const phone = await verifyDraftSession(env, b.session, deps.safeEqual, now);
  if (!phone) return no(403, 'no-session');
  let d = await draftOfPhone(env, phone);
  if (op === 'get') return ok({ draft: d ? viewOf(d, await rowsOf(env, d.id)) : null });

  const touch = async () => {
    d.edit = now;
    const day = new Date(now).toISOString().slice(0, 10);
    /* once a day the draft re-enters the open index (KV has no atomic update: a lost write heals itself here) */
    if (d.day !== day) { d.day = day; await openIndex(env, m => { m[d.id] = d.phone; }).catch(() => {}); }
    await saveDraft(env, d);
    await env.RATE.put(K.by(phone), d.id, { expirationTtl: KV_TTL }).catch(() => {});
  };

  if (op === 'setup') {
    const s = b.setup || {};
    const setup = { occasion: OCCASION_HE[String(s.occasion || '')] ? String(s.occasion) : '', name1: clean(s.name1, 40), name2: clean(s.name2, 40),
      event_date: /^\d{4}-\d{2}-\d{2}$/.test(String(s.event_date || '')) && !isNaN(Date.parse(s.event_date + 'T00:00:00Z')) ? String(s.event_date) : '', venue_name: clean(s.venue_name, 80) };
    if (!d) {
      /* one open draft per phone (read by key above); 3 new drafts per phone a day, 10 per address an hour */
      if (await deps.overBudget(env, 'rl:draftnew:' + phone, 3, DAY) || await deps.overBudget(env, 'rl:draftnewi:' + ip, 10, 3600)) return no(429, 'rate-limited');
      d = { id: hex(16), phone, name: (await env.RATE.get('draftname:' + phone).catch(() => null)) || '', token: crypto.randomUUID(), state: 'draft', setup, typed: 0, n: 0, bad: 0, img: false, quote: '', at: now, edit: now, day: '' };
      await env.RATE.put(K.lock(d.token), d.id, { expirationTtl: 400 * DAY });
      await touch();
      await deps.logEvent(env, { area: 'טיוטה', action: 'נפתחה טיוטת אירוע (בלי רשימה)', ok: true, phone }).catch(() => {});
      try { await leadMark(env, d, deps, now); } catch {}
    } else { d.setup = setup; await touch(); }
    return ok({ draft: viewOf(d, await rowsOf(env, d.id)) });
  }
  if (!d) return no(404, 'no-draft');

  const putRows = async rowsIn => {
    const c = cleanDraft({ at: now, rows: rowsIn }, now);
    if (!c) return no(400, 'bad-draft');
    if (c.rows.length > MAX_ROWS) return no(422, 'too-many');   /* above 910: the page hands over to WhatsApp */
    const r = readRows(c.rows);
    if (c.rows.length) await env.RATE.put(K.rows(d.id), JSON.stringify(c), { expirationTtl: KV_TTL }); else await env.RATE.delete(K.rows(d.id)).catch(() => {});
    d.typed = c.rows.length; d.n = r.n; d.bad = r.bad;
    const first5 = !d.slack5 && d.n >= SLACK_AT;
    if (first5) d.slack5 = true;
    await touch();
    /* one quiet line, the count only (no names, no numbers) */
    if (first5 && !(deps.isTestPhone && deps.isTestPhone(env, phone))) await deps.slackPost(env, `📝 *טיוטה בלי רשימה* · הוקלדו ${d.n} מוזמנים, עדיין לא שולם · מופיעה במסך הלידים בסטטוס "${DRAFT_STATUS}"`, { urgent: false, oneoff: true }).catch(() => {});   /* info class: no ping (slack.js); { quiet: true } would drop the line */
    return ok({ draft: viewOf(d, c.rows) });
  };

  if (op === 'rows') {
    if (await deps.overBudget(env, 'rl:draftsave:' + d.id, 900, 3600)) return no(429, 'slow-down');
    if (!b.draft || !Array.isArray(b.draft.rows)) return no(400, 'bad-draft');
    /* an empty list from the page changes nothing unless the visitor cleared it on purpose (gldraft.js, Revital 03/12) */
    if (!b.draft.rows.length && b.clear !== true && d.typed >= 3) return ok({ kept: true, draft: viewOf(d, await rowsOf(env, d.id)) });
    return putRows(b.draft.rows);
  }
  if (op === 'file' && form) {
    if (await deps.overBudget(env, 'rl:draftfile:' + d.id, 30, 3600)) return no(429, 'slow-down');
    const file = form.get('file');
    if (!file || typeof file !== 'object' || !file.arrayBuffer) return no(400, 'no-file');
    if (file.size > 8 * 1024 * 1024 || !/\.(csv|xlsx|xls)$/i.test(file.name || '')) return no(422, 'bad-file');
    let parsed; try { parsed = guestsFromRows(parseGuestFile(file.name, await file.arrayBuffer())); } catch { return no(422, 'bad-file'); }
    if (!parsed.guests.length) return no(422, 'no-valid-guests');
    const have = await rowsOf(env, d.id), seen = new Set(have.map(r => parsePhone(r.phone)).filter(Boolean));
    const add = parsed.guests.filter(g => !seen.has(g.phone) && seen.add(g.phone)).map(g => ({ name: g.name, phone: g.phone.replace(/^972/, '0'), count: Number(g.party) || 1 }));
    return putRows([...have, ...add]);
  }
  if (op === 'image' && form) {
    if (await deps.overBudget(env, 'rl:draftimg:' + d.id, 20, 3600)) return no(429, 'slow-down');
    const image = form.get('image');
    if (!image || typeof image !== 'object' || !image.arrayBuffer) return no(400, 'no-image');
    if (image.size > deps.MAX_IMAGE_BYTES) return no(413, 'image-too-large');
    const buf = await image.arrayBuffer(), mime = deps.sniffImage(new Uint8Array(buf.slice(0, 16)));
    if (!mime) return no(422, 'bad-image');
    await env.RATE.put(K.img(d.id), buf, { expirationTtl: KV_TTL, metadata: { mime } });
    d.img = true; await touch();
    return ok({ img: true });
  }
  if (op === 'image-clear') { await env.RATE.delete(K.img(d.id)).catch(() => {}); d.img = false; await touch(); return ok({ img: false }); }

  if (op === 'price' || op === 'checkout') {
    if (await deps.overBudget(env, 'rl:draftprice:' + d.id, 300, 3600)) return no(429, 'slow-down');
    /* the count is taken from the stored list, on the server, at this moment */
    const r = readRows(await rowsOf(env, d.id));
    if (!r.n) return deps.okJson({ ok: false, why: 'empty' }, origin);
    if (r.n > MAX_ROWS) return deps.okJson({ ok: false, why: 'too-many' }, origin);
    const evDate = String((d.setup || {}).event_date || '').slice(0, 10);
    const alcoholOffer = alcoholOn(env) && (!/^\d{4}-\d{2}-\d{2}$/.test(evDate) || alcoholOfferable({ date: evDate }, now));   /* 29/12: switch on, and the event (when its date is known) is more than 3 days ahead */
    const sel = { calls: [0, 1, 3].includes(Number(b.calls)) ? Number(b.calls) : 0, hostesses: Number(b.hostesses) || 0, design: !!b.design, alcohol: alcoholOffer && !!b.alcohol };
    const p = priceOptions(d, r.n, sel, now, { alcoholOffer });
    if (!p) return deps.okJson({ ok: false, why: 'too-many' }, origin);
    if (op === 'price') return ok({ price: p });
    if (b.consent !== true) return no(400, 'no-consent');
    if (await deps.overBudget(env, 'rl:draftpay:' + d.id, 12, 3600)) return no(429, 'slow-down');
    const opt = p.options.find(o => o.key === String(b.option || '')) || p.options.find(o => o.key === p.recommended);
    const body = { plan: opt.plan, records: p.tier, phone: d.phone, name: d.name || 'לקוח', email: String(b.email || '').slice(0, 80), occasion: (d.setup || {}).occasion || '', event_date: (d.setup || {}).event_date || '',
      no_calls: opt.plan === 'basic' && p.hostesses > 0, addons: { hostesses: p.hostesses, design: p.design, travel: false, extra_wave: false, calls: false, ...(p.alcohol ? { alcohol: true } : {}) } };
    const q = await deps.createQuoteLink(env, body, { src: 'draft', draft: d.id, token: d.token });
    if (!q.ok || !q.url) { await deps.logEvent(env, { area: 'טיוטה', action: 'קישור תשלום לטיוטה לא נוצר', ok: false, review: true, phone, detail: String(q.why || 'no-link') }).catch(() => {}); return deps.okJson({ ok: false, why: 'no-link' }, origin); }
    d.state = 'checkout'; d.quote = q.id; d.quote_n = r.n; await touch();
    if (deps.tick) { try { await deps.tick(request, { phone, name: d.name, email: body.email, consent: b.consent_info || { ticked: true }, order: { plan: opt.plan, guests: String(p.tier), occasion: body.occasion, hostess: p.hostesses, design: p.design, ref: 'q:' + q.id, src: 'draft', sum: q.q ? q.q.sum : null } }); } catch {} }
    return ok({ url: q.url, sum: q.q.sum });
  }
  if (op === 'delete') {
    await wipeDraft(env, d);
    try { await leadUnmark(env, phone, now); } catch {}
    await deps.logEvent(env, { area: 'טיוטה', action: 'הלקוח מחק את הטיוטה', ok: true, phone }).catch(() => {});
    return ok({ deleted: true });
  }
  return no(404, 'unknown-route');
}

/* ── the payment side ── */
/* Which draft does this new-package payment open? Called once, at the token choice of processGrowPayment.
   1. the quote this payment covers was minted from a draft (quote:<id> carries draft + token; purchaseOf already
      checked that the paid sum covers the quote);
   2. otherwise the payer's own open draft (a link not minted from the draft would open a second, empty event), only
      when the paid sum covers the package the payment names.
   One shot: a draft that is already paid, or whose reserved token already belongs to another payment, is never reused.
   → { id, token } | null. Reads by key only; changes nothing. */
export async function draftForPayment(env, { purchase, phone, ref, paid, quoteId, tokenRecord }, now = Date.now()) {
  if (!draftsOn(env) || !env.RATE) return null;
  const free = async d => {
    if (!d || !TOKEN_RE.test(String(d.token || ''))) return false;
    if (d.state === 'paid') return d.ref === ref;                      /* Grow retries the same payment after a failed write */
    if (d.state !== 'draft' && d.state !== 'checkout') return false;
    const rec = await tokenRecord(env, d.token);
    return !rec || rec.ref === ref;
  };
  if (purchase && purchase.source === 'quote' && purchase.draft && purchase.token) {
    const d = await readDraft(env, purchase.draft);
    return d && d.token === purchase.token && await free(d) ? { id: d.id, token: d.token } : null;
  }
  if (!purchase || !purchase.plan || !purchase.records || purchase.source === 'manual') return null;
  const id = await env.RATE.get(K.by(phone)).catch(() => null);
  const d = id ? await readDraft(env, id) : null;
  if (!d || d.phone !== phone || !(await free(d))) return null;
  /* a normal site link bought a package smaller than what she typed (300 typed, 100 bought): the draft is NOT adopted.
     The event opens as any purchase does, the typed list stays in her draft (start.html), one info line to the team. */
  if ((d.n || 0) > Number(purchase.records) + FREE) {
    try { await slackPost(env, `📝 *טיוטה בלי רשימה* · שולמה חבילה של ${purchase.records} רשומות, בטיוטה של אותו טלפון הוקלדו ${d.n} · הרשימה נשארה בטיוטה ולא נכנסה לאירוע`, { urgent: false, oneoff: true }); } catch {}
    return null;
  }
  /* the payment names the draft's own quote but its sum did not cover it (purchaseOf fell back to the words): not activated */
  if (quoteId && quoteId === d.quote) return null;
  /* a payment read by its words opens the draft only at the full list price of the package it names */
  if (purchase.source !== 'quote') {
    const listAt = at => priceQuote({ plan: purchase.plan, records: purchase.records, phone: '0500000000', name: 'xx', now: at, addons: { hostesses: Number(purchase.hostesses) || 0, design: !!purchase.design, travel: !!purchase.travel, ...(purchase.alcohol ? { alcohol: true } : {}) } });
    const list = listAt(now);
    let covered = list.ok && purchaseCovered({ sum: list.quote.sum }, paid, now).ok;
    /* 29/12 small-package prices: until SMALL_PRICES_GRACE_END the old list price still opens the draft (a fixed Grow page or a link sent before the change) */
    if (!covered && now >= Date.parse(SMALL_PRICES_FROM) && now <= Date.parse(SMALL_PRICES_GRACE_END)) { const old = listAt(Date.parse(SMALL_PRICES_FROM) - 1); covered = old.ok && purchaseCovered({ sum: old.quote.sum }, paid, now).ok; }
    if (!covered) return null;
  }
  return { id: d.id, token: d.token };
}
/* the payment was written: the draft is paid, its lock is lifted, and it waits for the import */
export async function draftPaid(env, id, { ref }, now = Date.now()) {
  const d = await readDraft(env, id);
  if (!d) return d;
  /* every step can be run again: a step that failed the first time is finished by the ten-minute job (draftsTick) */
  if (d.state !== 'paid') { d.state = 'paid'; d.ref = ref; d.paid_at = now; d.tries = 0; await saveDraft(env, d); }
  await env.RATE.put(K.setup(d.token), JSON.stringify({ setup: d.setup || {}, image: !!d.img }), { expirationTtl: 400 * DAY }).catch(() => {});
  await env.RATE.delete(K.lock(d.token)).catch(() => {});
  await env.RATE.delete(K.by(d.phone)).catch(() => {});
  await openIndex(env, m => { if (!(d.id in m)) return false; delete m[d.id]; }).catch(() => {});
  await pendIndex(env, l => (l.includes(d.id) ? l : [...l, d.id]));
  return d;
}
const csvCell = v => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function rowsCsv(rows) { return '\ufeff' + [HEADER, ...rows.map(r => [r.name, r.phone, r.count || 1])].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; }

const MAX_TRIES = 30;
/* One import attempt. The list goes through the SAME writer as a guest-file upload (deps.guestFile = index.js
   handleGuestFile behind its one-upload lock). The draft is deleted only after the rows are seen in the sheet. */
export async function importDraft(env, id, deps, now = Date.now()) {
  const d = await readDraft(env, id);
  if (!d || d.state !== 'paid') { await pendIndex(env, l => l.filter(x => x !== id)); return { ok: false, why: 'not-paid' }; }
  await env.RATE.delete(K.lock(d.token)).catch(() => {});   /* a paid event is never left locked */
  /* a held import (a list larger than the package, or 30 tries without success) is tried once a day, not every ten minutes */
  if (d.held && now - (d.last_try || 0) < DAY * 1000) return { ok: false, why: 'held' };
  const fail = async (why, loud) => {
    d.tries = (d.tries || 0) + 1; d.last_why = why; d.last_try = now;
    if (loud || d.tries >= MAX_TRIES) d.held = true;
    /* one red line: at once for a refusal that will not heal by itself, after an hour of waiting otherwise */
    if (!d.alerted && (loud || d.tries >= 6)) { d.alerted = true;
      await deps.alert(env, 'טיוטה ששולמה', `הרשימה שהוקלדה לפני התשלום עדיין לא נכנסה לאירוע ${d.token.slice(0, 8)} (${why}). הטיוטה שמורה, שום דבר לא נמחק.\n\n🔴 *נדרשת פעולה ממך:* לבדוק את האירוע במסך הלקוחות.`, `${d.n} רשומות`, { oneoff: true, important: true }).catch(() => {}); }
    await saveDraft(env, d);
    return { ok: false, why };
  };
  const rec = await deps.tokenRecord(env, d.token);
  if (!rec) return fail('אין עדיין רשומת אירוע');
  const snap = await deps.readSnapshot(env, 'write').catch(() => null);
  if (!snap) return fail('הגיליון לא נקרא');
  if (!((snap.events && snap.events.values) || []).some(r => String((r || [])[1] || '').trim() === d.token)) return fail('שורת האירוע עדיין לא נכתבה');
  const rows = await rowsOf(env, d.id), want = readRows(rows).n;
  const inSheet = ((snap.guests && snap.guests.values) || []).filter(g => String((g || [])[28] || '').trim() === d.token).length;
  const finish = async () => { await pendIndex(env, l => l.filter(x => x !== id)); await wipeDraft(env, d);
    await deps.logEvent(env, { area: 'טיוטה', action: 'הרשימה מהטיוטה נכנסה לאירוע ואומתה בגיליון', ok: true, phone: d.phone, token: d.token, detail: `${want} רשומות` }).catch(() => {});
    return { ok: true, guests: want }; };
  if (!want) return finish();
  if (await env.RATE.get('uploaded:' + d.token).catch(() => null)) return inSheet >= want ? finish() : fail(`נכתבו ${inSheet} מתוך ${want}`);
  if (d.img && !d.img_done) {
    const im = await env.RATE.getWithMetadata(K.img(d.id), { type: 'arrayBuffer' }).catch(() => null);
    if (im && im.value) { await env.RATE.put('img:' + d.token, im.value, { expirationTtl: 400 * DAY, metadata: im.metadata || { mime: 'image/jpeg' } }).catch(() => {}); d.img_done = true; }
  }
  const r = await deps.guestFile(env, d.token, rec, new File([rowsCsv(rows)], 'רשימה שהוקלדה לפני התשלום.csv', { type: 'text/csv' }));
  if (!r.ok) return fail(r.why === 'over-tier' ? `הרשימה (${want}) גדולה מהחבילה ששולמה` : 'הכתיבה לגיליון נכשלה: ' + (r.why || ''), r.why === 'over-tier');
  await saveDraft(env, d);
  return { ok: true, written: r.guests, verify: 'next-run' };
}
/* the ten-minute job: paid drafts first, then the retention of unpaid ones (3 months after the last edit) */
export async function draftsTick(env, deps, now = Date.now()) {
  if (!draftsOn(env) || !env.RATE) return { ok: false, off: !draftsOn(env) };
  const out = { imported: 0, waiting: 0, deleted: 0, repaired: 0 };
  for (const id of ((await kvJson(env, K.pend)) || []).slice(0, 10)) { const r = await importDraft(env, id, deps, now).catch(() => ({ ok: false })); if (r.ok) out.imported++; else out.waiting++; }
  /* the open drafts, 25 a run: the window moves with the clock, so every draft is looked at without a stored cursor */
  const ids = Object.keys((await kvJson(env, K.open)) || {}), WIN = 25, turns = Math.max(1, Math.ceil(ids.length / WIN));
  const from = (Math.floor(now / 600000) % turns) * WIN;
  for (const id of ids.slice(from, from + WIN)) {
    const d = await readDraft(env, id);
    if (!d) { await openIndex(env, m => { delete m[id]; }).catch(() => {}); await env.RATE.delete(K.rows(id)).catch(() => {}); await env.RATE.delete(K.img(id)).catch(() => {}); continue; }
    /* repair: the payment wrote the event (its token record exists) but the draft was not marked paid, or a step of
       draftPaid did not finish. Without this the 400-day lock would hold a paid event for ever. */
    const rec = d.state === 'paid' ? { ref: d.ref } : (TOKEN_RE.test(String(d.token || '')) ? await deps.tokenRecord(env, d.token).catch(() => null) : null);
    if (rec) {
      try { await draftPaid(env, d.id, { ref: rec.ref || d.ref || '' }, now); out.repaired++;
        await deps.logEvent(env, { area: 'טיוטה', action: 'טיוטה ששולמה הושלמה בתיקון (הנעילה הוסרה, הרשימה בתור לייבוא)', ok: true, review: true, phone: d.phone, token: d.token }).catch(() => {});
        await importDraft(env, d.id, deps, now); } catch {}
      continue;
    }
    if (now - (d.edit || d.at) < KEEP_DAYS * DAY * 1000) continue;
    await wipeDraft(env, d); out.deleted++;
    try { await leadUnmark(env, d.phone, now); } catch {}
    await deps.logEvent(env, { area: 'טיוטה', action: `טיוטה שלא שולמה נמחקה אחרי ${KEEP_DAYS} יום בלי עריכה`, ok: true, phone: d.phone }).catch(() => {});
  }
  return { ok: true, ...out };
}
