/* ============================================================================
   ishur.io · consent.js · proof that the client accepted the terms (28/11/2026, Richard)
   ----------------------------------------------------------------------------
   "אני רוצה שתתעד את שניהם! כולל כל המעקבים וכל מה שאנחנו צריכים כדי להוכיח שהם ראו את זה וסימנו,
    שאחרי זה לא יגידו לי 'לא ידעתי'."

   Three places (his decision, 28/11), each an unticked box the client ticks:
     purchase  before the payment page (the site's order popup, order.html), tied to the payment when it arrives
     setup     the last step of the event setup (upload.html), above the button that finishes it:
               "קראתי את תנאי השימוש ואני מסכים/ה להם". The server refuses a CLIENT's setup without it. The team may
               finish a client's setup without it; the event then waits for its client.
     board     entering the board (dashboard.html and the app; assets/consent-gate.js): only a client with no acceptance
               of the current terms version on this event (the team set it up, or the terms changed) gets the sheet
               "לפני שמתחילים" / "עדכנו את תנאי השימוש" with "אני מאשר/ת את תנאי השימוש בלוח הבקרה". Until then the
               SERVER refuses the board's data and changes to a client (428 consent-required). A client who ticked at
               setup is not asked; the first board entry is kept as a line ("acceptance on file").
               A changed terms version: cfg:consent_on_change = block (default) | notice (the sheet can be closed, comes
               back daily, the board keeps working). A sheet shown and not accepted is kept too.

   Every acceptance is one RECORD: who, when (server clock), from where, what exactly was on the screen (the sentence,
   its language, the terms version = SHA-256 of the terms text) and how (opened the terms, ticked, pressed — these
   three come from the browser and are marked so). Records of one event form a hash chain (each carries the hash of
   the one before), so a changed or removed record shows.

   Where it lives (nothing here expires; the terms promise 7 years):
     KV  consent:<subject>:<ts>-<kind>      the record                 subject = the event token, or p<phone> before
         consentidx:<subject>               the keys, in order                   a token exists (purchase)
         consentlast:<subject>              the chain head (hash)
         consentok:<token>                  {hash, id, at}: the terms version this event's client accepted last
         consentst:<token>                  {setup_by, details_hash, board_at}: who finished the setup; the first board entry
         consentp:<phone>                   the newest purchase tick of a phone, read when the payment arrives
         listfp:<token>                     {rows, hash, at, file}: fingerprint of the uploaded list
     R2  consent/<subject>/<ts>-<kind>.json the same record, written once
         terms/<hash>.html                  the terms text of that version, written the first time it is seen
     + one line in the audit stream.

   · the team and the admin screens are never asked and can not tick for a client; to us the event reads
     "ממתין לאישור הלקוח", and nothing the client sees is worded as something missing
   · a waiting acceptance does not hold the sends (his decision to make; see the report)
   · the store failing never keeps a client out: an unreadable state lets the board through, and a tick that can not be
     saved opens the board on a one-day pass and alerts the team

   §1 pure · §2 storage · §3 gate + state · §4 routes · §5 proof page
   ========================================================================== */

import { TERMS, TEXT } from './terms-version.js';

/* ── §1 pure ──────────────────────────────────────────────────────────────── */

export const TOKEN_RE = /^[0-9a-f-]{36}$/;
export const LANGS = Object.keys(TEXT);

export async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* JSON with the keys in order, so the same record always hashes the same */
export function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}

/* the text a reader of terms.html sees, from the title to the footer; and its "עודכן" line.
   scripts/build-terms-version.mjs runs this over terms.html and writes terms-version.js. */
export function termsMainText(html) {
  let s = String(html || '');
  const a = s.indexOf('<h1'), b = s.lastIndexOf('<footer');
  if (a >= 0) s = s.slice(a, b > a ? b : undefined);
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|ul|ol|table|header)>|<br\s*\/?>/gi, '\n').replace(/<\/t[dh]>/gi, ' · ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const text = s.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  const m = /עודכן:\s*([^\n]+)/.exec(text);
  return { text, updated: m ? m[1].trim() : '' };
}
export async function termsVersionOf(html) { const t = termsMainText(html); return { hash: await sha256Hex(t.text), updated: t.updated, text: t.text }; }

const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
/* the checkbox sentence in one language. kind: 'setup' (the end of the event setup) or 'board' (the board's sheet) */
const PART = { setup: 's', board: 'b' };
export const sentenceOf = (lang, kind) => (TEXT[lang] && TEXT[lang][PART[kind]] ? TEXT[lang][PART[kind]].join('') : '');
/* the language whose sentence is exactly what the browser says it showed, or '' */
export function matchSentence(seen, kind) {
  const n = norm(seen); if (!n) return '';
  for (const l of LANGS) if (norm(sentenceOf(l, kind)) === n) return l;
  return '';
}

/* the purchase boxes are Hebrew pages with their own wording; the exact text is kept as shown */
export const PURCHASE_SENTENCES = [
  'קראתי ואני מסכימ/ה לתקנון ולתנאי השימוש *',
  'קראתי ואני מאשר/ת את תנאי השימוש ומדיניות הפרטיות, כולל מדיניות הביטול.',
];

const digits = s => String(s == null ? '' : s).replace(/\D/g, '');
/* rows + a hash of the list, without keeping a name or a number */
export async function listFingerprint(guests) {
  const lines = (guests || []).map(g => norm(g.name) + '|' + digits(g.phone) + '|' + (Number(g.party) || 1));
  return { rows: lines.length, hash: await sha256Hex(lines.join('\n')) };
}
export async function detailsFingerprint(fields) {
  const f = {}; for (const k of Object.keys(fields || {}).sort()) if (k !== 'event_type' && k !== 'token' && fields[k] !== '' && fields[k] != null) f[k] = String(fields[k]).slice(0, 300);
  return { hash: await sha256Hex(canon(f)), fields: f };
}

export function ilStamp(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(d);
  const g = t => (parts.find(p => p.type === t) || {}).value || '';
  return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}:${g('second')}`;
}

const iso = v => { const s = String(v || '').slice(0, 30); return /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(s) && Number.isFinite(Date.parse(s)) ? s : ''; };
/* what the browser reports about the tick. It is the browser's word (its clock), kept beside the server's time. */
export function cleanClient(c) {
  let o = c; if (typeof c === 'string') { try { o = JSON.parse(c); } catch { o = null; } }
  if (!o || typeof o !== 'object') return null;
  return {
    ticked: o.ticked === true,
    sentence: norm(o.sentence).slice(0, 600),
    lang: String(o.lang || '').replace(/[^a-z-]/gi, '').slice(0, 8),
    page: String(o.page || '').slice(0, 300).replace(/([?&](?:t|token|session|key)=)[^&#]*/gi, '$1…'),
    via: ['inline', 'sheet'].includes(o.via) ? o.via : 'inline',
    app: String(o.app || '').slice(0, 60),
    screen: String(o.screen || '').replace(/[^0-9x@.]/g, '').slice(0, 20),
    how: { source: 'browser', terms_opened_at: iso(o.opened), terms_opens: Math.max(0, Math.min(99, Number(o.opens) || 0)), terms_end_at: iso(o.end), ticked_at: iso(o.tick), continue_at: iso(o.go) },
  };
}

/* the request: where it came from */
export function whereOf(request, env) {
  const h = k => { try { return String(request.headers.get(k) || ''); } catch { return ''; } };
  const cf = (request && request.cf) || {};
  return { ip: h('cf-connecting-ip'), country: h('cf-ipcountry') || String(cf.country || ''), city: String(cf.city || ''), ua: h('user-agent').slice(0, 300), referer: h('referer').slice(0, 300).replace(/([?&](?:t|token)=)[^&#]*/gi, '$1…'),
    worker_build: String((env && (env.BUILD_SHA || (env.CF_VERSION_METADATA && env.CF_VERSION_METADATA.id))) || '') };
}

/* one record, sealed: hash = sha256(prev | the record without its hash) */
export async function seal(fields, prev) {
  const rec = { ...fields, prev: String(prev || '') };
  delete rec.hash;
  rec.hash = await sha256Hex(rec.prev + '|' + canon(rec));
  return rec;
}
export async function verifyChain(records) {
  let prev = '', ok = true; const results = [];
  for (const r of records || []) {
    const { hash, ...rest } = r || {};
    const good = !!r && r.prev === prev && hash === await sha256Hex(String(r.prev || '') + '|' + canon(rest));
    results.push({ id: r && r.id, ok: good }); if (!good) ok = false;
    prev = r ? r.hash : prev;
  }
  return { ok, results };
}

/* ── §2 storage ───────────────────────────────────────────────────────────── */

const J = s => { try { return JSON.parse(s); } catch { return null; } };
const kvJson = async (env, k) => { try { return J(await env.RATE.get(k)); } catch { return null; } };
export const subjectOfPhone = phone => 'p' + digits(phone);
export const r2Key = (subject, id) => `consent/${subject}/${id}.json`;
export const termsArchiveKey = hash => `terms/${hash}.html`;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function termsArchiveHtml(t = TERMS) {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>תנאי השימוש · גרסה ${esc(t.hash.slice(0, 12))}</title>` +
    `<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.7;white-space:pre-wrap}</style></head>` +
    `<body><!-- ishur.io terms · sha256 of the text below (between the markers, as is): ${esc(t.hash)} · ${esc(t.updated)} -->\n<main id="terms-text">${esc(t.text)}</main></body></html>`;
}
/* keep the text of this terms version, once */
export async function archiveTerms(env, t = TERMS) {
  if (!env.AUDIT_R2 || !env.RATE) return false;
  if (await env.RATE.get('termsarch:' + t.hash).catch(() => null)) return false;
  const key = termsArchiveKey(t.hash);
  const had = await env.AUDIT_R2.head(key).catch(() => null);
  if (!had) await env.AUDIT_R2.put(key, termsArchiveHtml(t), { httpMetadata: { contentType: 'text/html; charset=utf-8' }, customMetadata: { hash: t.hash, updated: t.updated } });
  await env.RATE.put('termsarch:' + t.hash, new Date().toISOString());
  return !had;
}

export async function readChain(env, subject) {
  const keys = (await kvJson(env, 'consentidx:' + subject)) || [];
  const out = [];
  for (const k of keys) { const r = await kvJson(env, k); out.push(r || { id: k.split(':').pop(), missing: true, prev: '', hash: '' }); }
  return out;
}

/* append one record to a subject's chain: KV (the index), R2 (the copy that is never rewritten), the audit stream */
export async function appendRecord(env, subject, fields, d = {}) {
  if (!env.RATE) throw new Error('kv-not-bound');
  const now = fields.ts ? new Date(fields.ts) : new Date();
  const ts = now.getTime();
  const id = `${ts}-${fields.kind}`;
  const prev = (await env.RATE.get('consentlast:' + subject).catch(() => null)) || '';
  const rec = await seal({ ...fields, id, subject, ts, at: now.toISOString(), at_il: ilStamp(now), tz: 'Asia/Jerusalem' }, prev);
  const key = `consent:${subject}:${id}`;
  await env.RATE.put(key, JSON.stringify(rec));
  const idx = (await kvJson(env, 'consentidx:' + subject)) || [];
  if (!idx.includes(key)) idx.push(key);
  await env.RATE.put('consentidx:' + subject, JSON.stringify(idx));
  await env.RATE.put('consentlast:' + subject, rec.hash);
  let r2 = false;
  if (env.AUDIT_R2) {
    try { await env.AUDIT_R2.put(r2Key(subject, id), JSON.stringify(rec, null, 1), { httpMetadata: { contentType: 'application/json' }, customMetadata: { hash: rec.hash, kind: String(rec.kind) } }); r2 = true; } catch {}
    try { await archiveTerms(env); } catch {}
  }
  if (!r2 && d.logEvent) await d.logEvent(env, { area: 'תקנון', action: 'רשומת אישור תקנון נשמרה בלי העותק ב-R2', ok: false, review: true, token: rec.token || '', phone: (rec.client && rec.client.phone) || '', detail: key }).catch(() => {});
  if (d.stream) {
    await d.stream(env, { kind: 'consent', area: 'תקנון', action: STREAM_WHAT[rec.kind + (rec.ticked === false ? ':none' : '')] || rec.kind, ok: true, review: false, token: rec.token || '', phone: (rec.client && rec.client.phone) || '',
      detail: `${rec.sentence ? rec.sentence.text : ''} · תקנון ${String(rec.terms && rec.terms.hash || '').slice(0, 12)} · ${rec.id}`.slice(0, 400),
      data: { consent_id: rec.id, subject, chain_hash: rec.hash, prev: rec.prev, terms: rec.terms && rec.terms.hash, actor: rec.actor && rec.actor.label, ip: rec.where && rec.where.ip } }).catch(() => {});
  }
  return rec;
}
const STREAM_WHAT = { seats_off: 'הלקוח אישר להפסיק לשאול "כמה תהיו?"', seats_on: 'הלקוח הפעיל מחדש את השאלה "כמה תהיו?"',  purchase_tick: 'הלקוח סימן אישור תקנון לפני התשלום', purchase: 'אישור התקנון מהרכישה נקשר לתשלום', 'purchase:none': 'תשלום התקבל בלי סימון תקנון מתועד', setup: 'הלקוח סימן אישור תקנון בסיום הגדרת האירוע', board_shown: 'חלון אישור התקנון הוצג ולא אושר', board: 'הלקוח סימן אישור תקנון בכניסה ללוח הבקרה', board_entry: 'כניסה ללוח הבקרה · אישור התקנון קיים' };

/* the list fingerprint, kept when a list is written (handleGuestFile) */
export async function noteList(env, token, guests, meta = {}) {
  if (!env.RATE || !TOKEN_RE.test(String(token || ''))) return null;
  const fp = { ...(await listFingerprint(guests)), at: new Date().toISOString(), file: String(meta.file || '').slice(0, 120), merged: !!meta.merged };
  await env.RATE.put('listfp:' + token, JSON.stringify(fp));
  return fp;
}

/* ── §3 the gates and the event's state ───────────────────────────────────── */

/* THE GOVERNING VERSION (Richard 28/11): a new terms version applies to new purchases only. An event keeps the version
   in force at its purchase (or at its client's first acceptance) until it ends:  consentgov:<token> = {hash, updated, at, from}.
   Every later tick on that event accepts that version; its text is kept in R2 and served at /terms/v/<hash>.

   cfg:consent_on_change = 'off' (default) | 'notice' | 'block' — what a NEWER terms version does to a client who already
   accepted: off = nothing, ever; notice = the board's sheet offers the new version, can be closed, comes back daily;
   block = the board waits for the new tick. Only 'off' is in use. A client who never accepted is always asked first. */
let modeMemo = { at: 0, v: 'off', kv: null };
export async function changeMode(env) {
  if (Date.now() - modeMemo.at < 60e3 && modeMemo.kv === env.RATE) return modeMemo.v;
  let v = 'off'; try { const c = await env.RATE.get('cfg:consent_on_change'); v = c === 'notice' || c === 'block' ? c : 'off'; } catch {}
  modeMemo = { at: Date.now(), v, kv: env.RATE };
  return v;
}
const CURRENT = () => ({ hash: TERMS.hash, updated: TERMS.updated });
const publicBase = env => (env && env.STAGING ? 'https://go-staging.ishur.io' : 'https://go.ishur.io');
export const termsUrl = (env, hash) => `${publicBase(env)}/terms/v/${hash}`;
/* the version this event's ticks accept: the governing one, or (none yet) the current one, which then becomes it */
export async function governing(env, token) {
  const g = await kvJson(env, 'consentgov:' + token);
  return g && /^[0-9a-f]{64}$/.test(String(g.hash || '')) ? g : null;
}
async function setGoverning(env, token, v, from) {
  if (await governing(env, token)) return;
  await env.RATE.put('consentgov:' + token, JSON.stringify({ hash: v.hash, updated: v.updated || '', at: new Date().toISOString(), from }));
}
/* consentok:<token> = {hash, id, at, kinds[]}: this event's client has accepted (which version, the last record, where) */
async function noteAccepted(env, token, r, kind, extra = {}) {
  const had = (await kvJson(env, 'consentok:' + token)) || {};
  const kinds = Array.isArray(had.kinds) ? had.kinds.filter(k => k !== kind) : [];
  await env.RATE.put('consentok:' + token, JSON.stringify({ hash: r.terms.hash, id: r.id, at: r.at, kinds: [...kinds, kind], ...extra }));
}

export async function stateOf(env, token) {
  const ok = await kvJson(env, 'consentok:' + token);
  const st = await kvJson(env, 'consentst:' + token);
  const gov = await governing(env, token);
  const mode = await changeMode(env);
  const own = !!(ok && ok.hash);
  const newer = own && ok.hash !== TERMS.hash;               /* accepted, and the terms changed since */
  const kinds = (ok && ok.kinds) || [];
  return {
    own, accepted: ok || null, st: st || null, gov, mode, newer,
    /* the version a tick made now accepts */
    accepts: newer && mode !== 'off' ? CURRENT() : gov ? { hash: gov.hash, updated: gov.updated } : CURRENT(),
    need_board: !own || (newer && mode !== 'off'),
    need_setup: !(kinds.includes('setup') || kinds.includes('board')) || (newer && mode === 'block'),
    reason: !own ? 'pending' : newer && mode !== 'off' ? 'changed' : '',
  };
}

/* Does the board still wait for this event's client to tick? Read on every board call, so: one KV get (two only for
   'block'), and when the store can not be read the answer is "no" — a client is never locked out by our own fault. */
export async function waiting(env, token) {
  if (!env || !env.RATE || env.CONSENT_GATE === 'off' || !TOKEN_RE.test(String(token || ''))) return false;
  let raw; try { raw = await env.RATE.get('consentok:' + token); } catch { return false; }
  const ok = J(raw);
  if (!ok || !ok.hash) return true;
  if (ok.hash === TERMS.hash) return false;
  return (await changeMode(env)) === 'block';
}

/* test fixtures: the KV store of an event whose client already accepted the current terms (every 'token:<t>' key in it) */
export function withAccepted(store = {}) {
  const out = { ...store };
  for (const k of Object.keys(store)) if (k.startsWith('token:') && !('consentok:' + k.slice(6) in out)) out['consentok:' + k.slice(6)] = JSON.stringify({ hash: TERMS.hash, id: 'fixture', at: '2026-11-28T00:00:00.000Z', kinds: ['setup'] });
  return out;
}

function actorFields(a, label) {
  if (a && a.kind === 'staff') return { kind: 'staff', label, staff: a.email || a.name || '', via: a.via || '' };
  return { kind: 'client', label, via: a ? a.via : 'link', session: a ? a.session || '' : '' };
}

async function tickRecord(env, request, token, rec, actor, c, d, kind, s, more = {}) {
  const lang = matchSentence(c.sentence, kind);
  const v = s.accepts;
  await setGoverning(env, token, v, kind);
  return appendRecord(env, token, {
    kind, token, ticked: true,
    client: { name: String((rec && rec.name) || ''), phone: digits(rec && rec.phone) },
    actor: actorFields(actor, d.actorLabel ? d.actorLabel(actor) : ''),
    where: { ...whereOf(request, env), page: c.page, lang: lang || c.lang, app: c.app, screen: c.screen, via: c.via },
    terms: { hash: v.hash, updated: v.updated, archive: termsArchiveKey(v.hash), governing: true, current: v.hash === TERMS.hash },
    sentence: { text: sentenceOf(lang, kind), lang, shown: c.sentence },
    how: c.how,
    list: await kvJson(env, 'listfp:' + token),
    ...more,
  }, d);
}

/* Before the event setup is saved (the wizard's last step). → { pass:false, reason } or { pass:true, commit(outFields) };
   commit runs after the save worked. A client needs the tick (or an acceptance of this terms version already on file);
   the team saves without one and the event waits for its client. */
export async function setupGate(env, request, token, rec, fields, d) {
  if (env.CONSENT_GATE === 'off') return { pass: true, commit: async () => null };
  const actor = await d.actorOf(env, request, fields || {}).catch(() => null);
  let s; try { s = await stateOf(env, token); } catch { return { pass: true, commit: async () => null }; }
  const mark = more => env.RATE.put('consentst:' + token, JSON.stringify({ ...(s.st || {}), ...more, at: new Date().toISOString() })).catch(() => {});
  if (actor && actor.kind === 'staff') {
    /* a tick sent by the team is ignored: only the client accepts */
    return { pass: true, staff: true, commit: async out => { const det = await detailsFingerprint(out); await mark({ setup_by: 'staff', details_hash: det.hash });
      if (!s.own && d.logEvent) await d.logEvent(env, { area: 'תקנון', action: 'הצוות שמר הגדרות אירוע · ממתין לאישור הלקוח לתקנון', ok: true, token, phone: digits(rec && rec.phone), detail: d.actorLabel ? d.actorLabel(actor) : '' }).catch(() => {});
      return null; } };
  }
  if (!s.need_setup) return { pass: true, commit: async out => { await mark({ setup_by: 'client', details_hash: (await detailsFingerprint(out)).hash }); return null; } };
  const c = cleanClient(fields && fields.consent);
  if (!c || !c.ticked || !matchSentence(c.sentence, 'setup')) return { pass: false, reason: s.reason || 'pending', accepts: s.accepts };
  return { pass: true, commit: async out => {
    const det = await detailsFingerprint(out);
    try {
      const r = await tickRecord(env, request, token, rec, actor, c, d, 'setup', s, { details: det });
      await noteAccepted(env, token, r, 'setup');
      await mark({ setup_by: 'client', details_hash: det.hash });
      return r;
    } catch (e) {
      /* the settings are saved and the proof is not: nothing is lost for the client — the board's sheet asks for the tick */
      await mark({ setup_by: 'client', details_hash: det.hash });
      if (d.alert) await d.alert(env, 'תקנון', 'שמירת אישור תקנון נכשלה בסיום הגדרת האירוע', `אירוע ${token.slice(0, 8)} · ${String(e && e.message).slice(0, 160)}`, { key: 'consent_write_fail' }).catch(() => {});
      return null;
    }
  } };
}

export function refusal(reason, d, origin) {
  return new Response(JSON.stringify({ ok: false, error: 'consent-required', reason: reason || 'pending' }), { status: 428, headers: { 'Content-Type': 'application/json', ...(d.cors ? d.cors(origin) : {}) } });
}

/* the payment arrived and the event exists: tie the tick from before the payment to this event and this payment */
export async function linkPurchase(env, { token, phone, name, ref, sum, desc }, d = {}) {
  if (!env.RATE || !TOKEN_RE.test(String(token || ''))) return null;
  const idx = (await kvJson(env, 'consentidx:' + token)) || [];
  if (idx.some(k => /-purchase$/.test(k))) return null;   /* one per event (a repeated IPN) */
  const p = digits(phone);
  const ptr = p ? await kvJson(env, 'consentp:' + p) : null;
  const pre = ptr && ptr.key && Date.now() - Number(ptr.ts || 0) < 45 * 86400e3 ? await kvJson(env, ptr.key) : null;
  const payment = { ref: String(ref || '').slice(0, 80), sum: Number(sum) || 0, description: String(desc || '').slice(0, 160) };
  const base = { kind: 'purchase', token, client: { name: String(name || (pre && pre.client && pre.client.name) || ''), phone: p }, payment };
  if (pre && pre.terms && pre.terms.hash) await setGoverning(env, token, pre.terms, 'purchase');
  if (!pre) return appendRecord(env, token, { ...base, ticked: false, note: 'לא נמצא סימון תקנון מתועד לפני התשלום הזה (למשל קישור תשלום שנשלח ישירות מהצוות)', actor: { kind: 'system', label: 'מערכת (אישור תשלום)' }, terms: null, sentence: null, how: null, where: null, order: null }, d);
  const linked = await appendRecord(env, token, { ...base, ticked: true, ticked_record: { subject: pre.subject, id: pre.id, hash: pre.hash, at: pre.at, at_il: pre.at_il, r2: r2Key(pre.subject, pre.id) },
    actor: pre.actor, where: pre.where, terms: { ...pre.terms, governing: true }, sentence: pre.sentence, how: pre.how, order: pre.order || null }, d);
  await noteAccepted(env, token, linked, 'purchase');
  /* one tick, one payment: a later payment from the same phone (another event, a pay link from the team) is not covered by it */
  await env.RATE.delete('consentp:' + p).catch(() => {});
  return linked;
}

/* a tick before the payment page: there is no event yet, so the record sits under the phone */
export async function purchaseTick(env, request, { phone, name, email, consent, order, enforced }, d = {}) {
  const p = digits(phone); if (p.length < 9) return null;
  const c = cleanClient(consent) || cleanClient({ ticked: true });
  const known = PURCHASE_SENTENCES.map(norm).includes(norm(c.sentence));
  const rec = await appendRecord(env, subjectOfPhone(p), {
    kind: 'purchase_tick', token: '', ticked: true,
    client: { name: String(name || '').slice(0, 80), phone: p, email: String(email || '').slice(0, 120) },
    actor: { kind: 'client', label: 'הלקוח (עמוד ההזמנה)', via: 'site', session: '' },
    where: { ...whereOf(request, env), page: c.page, lang: c.lang || 'he', app: c.app, screen: c.screen, via: c.via },
    terms: { hash: TERMS.hash, updated: TERMS.updated, archive: termsArchiveKey(TERMS.hash) },
    sentence: { text: c.sentence, lang: 'he', shown: c.sentence, known },
    how: c.how, server_enforced: !!enforced,
    order: order || null,
  }, d);
  await env.RATE.put('consentp:' + p, JSON.stringify({ key: `consent:${rec.subject}:${rec.id}`, ts: rec.ts }));
  return rec;
}

/* ── §4 routes ────────────────────────────────────────────────────────────── */

/* POST /api/consent  (public, stamped like the site forms)
     {action:'state', token, entry?:'board'}       → {ok, need_setup, need_board, reason, mode, staff, terms}
     {action:'shown', token, outcome, shown_at, closed_at} → the sheet was shown and not accepted
     {action:'accept', token, consent}             → the client's tick on the board's sheet → {ok, id}
     {action:'purchase', phone, name, consent, order} → the tick before the payment page → {ok, id}
   d: { okJson, deny, cors, checkStamp, overBudget, tokenRecord, actorOf, actorLabel, logEvent, stream, alert, normPhone } */
/* only the purchase tick is stamped like the site forms (it has no token); for the others the event token is the key, as on /api/status */
export async function handleConsent(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const ip = request.headers.get('CF-Connecting-IP') || 'x';
  const action = String(b.action || 'state');

  if (action === 'purchase') {
    const stampError = await d.checkStamp(b, env.APP_KEY);
    if (stampError) return d.deny(403, stampError, origin);
    if (await d.overBudget(env, 'rl:consentp:' + ip, 20, 3600)) return d.deny(429, 'slow-down', origin);
    const phone = d.normPhone(b.phone || '');
    const c = cleanClient(b.consent);
    if (!phone || !c || !c.ticked) return d.deny(400, 'no-consent', origin);
    const o = b.order && typeof b.order === 'object' ? b.order : {};
    const order = { plan: String(o.plan || '').slice(0, 30), guests: String(o.guests || '').slice(0, 12), occasion: String(o.occasion || '').slice(0, 30), hostess: Number(o.hostess) || 0, design: !!o.design, ref: String(o.ref || '').slice(0, 200), src: String(o.src || '').slice(0, 30) };
    const rec = await purchaseTick(env, request, { phone, name: b.name, email: b.email, consent: c, order }, d);
    return d.okJson({ ok: !!rec, id: rec ? rec.id : '' }, origin);
  }

  const token = String(b.token || '').trim();
  const rec = TOKEN_RE.test(token) ? await d.tokenRecord(env, token) : null;
  if (!rec) return d.deny(404, 'unknown-token', origin);
  const actor = await d.actorOf(env, request, b).catch(() => null);
  const staff = !!(actor && actor.kind === 'staff');
  const s = await stateOf(env, token);
  const off = env.CONSENT_GATE === 'off', mode = s.mode;
  const v = s.accepts, same = v.hash === TERMS.hash;
  const pub = { need_setup: s.need_setup && !staff && !off, need_board: s.need_board && !staff && !off, reason: s.reason, mode, staff,
    /* the version this event's client accepts (the event's governing version); url only when it is not the page the site serves today */
    terms: { hash: v.hash, updated: v.updated, current: same, url: same ? '' : termsUrl(env, v.hash) } };
  if (action === 'state') {
    /* an entry to the board by a client whose acceptance is on file: one line in the trail, the first time (no question) */
    if (b.entry === 'board' && s.own && !pub.need_board && !staff && !(s.st && s.st.board_at)) {
      try {
        const r = await appendRecord(env, token, { kind: 'board_entry', token, ticked: null, note: 'כניסה ללוח הבקרה · אישור התקנון קיים', on_file: { id: s.accepted.id, at: s.accepted.at },
          client: { name: String(rec.name || ''), phone: digits(rec.phone) }, actor: actorFields(actor, d.actorLabel ? d.actorLabel(actor) : ''),
          where: { ...whereOf(request, env), page: String(b.page || '').slice(0, 300).replace(/([?&](?:t|token)=)[^&#]*/gi, '$1…'), lang: String(b.lang || '').replace(/[^a-z-]/gi, '').slice(0, 8) },
          terms: { hash: s.accepted.hash, updated: (s.gov && s.gov.hash === s.accepted.hash && s.gov.updated) || '', archive: termsArchiveKey(s.accepted.hash), governing: true }, sentence: null, how: null }, d);
        await env.RATE.put('consentst:' + token, JSON.stringify({ ...(s.st || {}), board_at: r.at }));
      } catch {}
    }
    return d.okJson({ ok: true, ...pub }, origin);
  }

  /* the sheet was on the screen and was not accepted (closed in notice mode, or the page was left): kept, at most one an hour */
  if (action === 'shown') {
    if (staff || !pub.need_board || off) return d.okJson({ ok: true }, origin);
    if (await env.RATE.get('consentshown:' + token).catch(() => '1')) return d.okJson({ ok: true, kept: false }, origin);
    try {
      await env.RATE.put('consentshown:' + token, '1', { expirationTtl: 3600 });
      const c = cleanClient({ ...(b.consent && typeof b.consent === 'object' ? b.consent : {}), ticked: false }) || {};
      await appendRecord(env, token, { kind: 'board_shown', token, ticked: null, accepted: false, note: 'חלון אישור התקנון הוצג ולא אושר', reason: s.reason, mode,
        outcome: ['closed', 'left'].includes(b.outcome) ? b.outcome : 'closed', shown_at: iso(b.shown_at), closed_at: iso(b.closed_at), times_source: 'browser',
        client: { name: String(rec.name || ''), phone: digits(rec.phone) }, actor: actorFields(actor, d.actorLabel ? d.actorLabel(actor) : ''),
        where: { ...whereOf(request, env), page: c.page || '', lang: c.lang || '', app: c.app || '', screen: c.screen || '' },
        terms: { hash: v.hash, updated: v.updated, archive: termsArchiveKey(v.hash) }, sentence: c.sentence ? { text: c.sentence, lang: matchSentence(c.sentence, 'board'), shown: c.sentence } : null, how: c.how || null,
        on_file: s.accepted ? { id: s.accepted.id, at: s.accepted.at, hash: s.accepted.hash } : null }, d);
    } catch {}
    return d.okJson({ ok: true, kept: true }, origin);
  }

  if (action === 'accept') {
    if (await d.overBudget(env, 'rl:consenta:' + ip, 30, 3600)) return d.deny(429, 'slow-down', origin);
    /* the team can not accept for the client, whatever the page sent */
    if (staff) return d.deny(403, 'staff-cannot-accept', origin);
    if (!s.need_board) return d.okJson({ ok: true, already: true, need_board: false }, origin);
    const c = cleanClient(b.consent);
    if (!c || !c.ticked || !matchSentence(c.sentence, 'board')) return refusal(s.reason, d, origin);
    try {
      const r = await tickRecord(env, request, token, rec, actor, { ...c, via: 'sheet' }, d, 'board', s, { reason: s.reason, previous: s.newer ? { id: s.accepted.id, at: s.accepted.at, hash: s.accepted.hash } : null });
      await noteAccepted(env, token, r, 'board');
      await env.RATE.put('consentst:' + token, JSON.stringify({ ...(s.st || {}), board_at: r.at })).catch(() => {});
      return d.okJson({ ok: true, id: r.id, need_board: false }, origin);
    } catch (e) {
      /* the record did not save. The client is not kept out for it: from the second failed try the board opens on a
         short pass (one small write), the tick is asked again when the pass ends, and the team hears about it. */
      const tries = Math.max(1, Math.min(9, Number(b.attempt) || 1));
      const why = String(e && e.message).slice(0, 160);
      if (d.alert && tries >= 2) await d.alert(env, 'תקנון', 'שמירת אישור תקנון נכשלת', `אירוע ${token.slice(0, 8)} · ניסיון ${tries} · ${why}`, { key: 'consent_write_fail' }).catch(() => {});
      if (tries >= 2) {
        try { await env.RATE.put('consentok:' + token, JSON.stringify({ hash: v.hash, id: '', at: new Date().toISOString(), pass: true, kinds: [] }), { expirationTtl: 86400 }); return d.okJson({ ok: true, pass: true, need_board: false }, origin); } catch {}
      }
      return new Response(JSON.stringify({ ok: false, error: 'not-saved', retry: true }), { status: 503, headers: { 'Content-Type': 'application/json', ...(d.cors ? d.cors(origin) : {}) } });
    }
  }
  return d.deny(400, 'bad-action', origin);
}

/* what the team sees for one event */
export async function proofOf(env, token) {
  const records = await readChain(env, token);
  const chain = await verifyChain(records);
  const out = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i]; const row = { ...r, verified: chain.results[i].ok };
    /* a purchase points at the tick made before the payment, which sits in the phone's own chain: check that one too */
    if (r.kind === 'purchase' && r.ticked_record) {
      const pc = await readChain(env, r.ticked_record.subject), pv = await verifyChain(pc);
      const at = pc.findIndex(x => x.id === r.ticked_record.id);
      row.tick_verified = at >= 0 && pv.results[at].ok && pc[at].hash === r.ticked_record.hash;
    }
    if (env.AUDIT_R2 && !r.missing) { try { const o = await env.AUDIT_R2.get(r2Key(r.subject, r.id)); const j = o ? J(await o.text()) : null; row.r2 = !!j; row.r2_match = !!j && j.hash === r.hash; } catch { row.r2 = false; } }
    out.push(row);
  }
  const s = await stateOf(env, token);
  const has = k => out.some(r => r.kind === k && r.ticked === true && r.verified);
  return {
    token, chain_ok: chain.ok && out.every(r => r.tick_verified !== false),
    purchase: has('purchase'), setup: has('setup'), board: has('board'),
    status: s.own && s.accepted.pass ? 'pass' : s.own ? 'ok' : 'pending',
    label: s.own && s.accepted.pass ? 'ממתין לאישור הלקוח (כניסה זמנית אחרי תקלת שמירה)' : s.own ? 'יש אישור תקנון' : 'ממתין לאישור הלקוח',
    governing: s.gov ? { ...s.gov, archive: termsArchiveKey(s.gov.hash), url: termsUrl(env, s.gov.hash), current: s.gov.hash === TERMS.hash } : null,
    state: { accepted: s.accepted, setup_by: (s.st && s.st.setup_by) || '', board_at: (s.st && s.st.board_at) || '' }, terms_now: { hash: TERMS.hash, updated: TERMS.updated }, records: out,
  };
}

/* POST /api/consent-proof {admin_key, token, format?: 'html', terms_hash?} — admin only.
     → {ok, client, ...proofOf}  ·  format:'html' → {ok, html, filename} (the proof page, one file)  ·  terms_hash → {ok, html} (the kept terms text)
   d: { okJson, deny, isAdmin, tokenRecord, logEvent } */
export async function handleConsentProof(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  if (b.terms_hash) {
    const h = String(b.terms_hash).replace(/[^0-9a-f]/g, '').slice(0, 64);
    let html = ''; try { const o = env.AUDIT_R2 ? await env.AUDIT_R2.get(termsArchiveKey(h)) : null; if (o) html = await o.text(); } catch {}
    if (!html && h === TERMS.hash) html = termsArchiveHtml();
    return html ? d.okJson({ ok: true, hash: h, html }, origin) : d.deny(404, 'unknown-terms-version', origin);
  }
  const token = String(b.token || '').trim();
  const rec = TOKEN_RE.test(token) ? await d.tokenRecord(env, token) : null;
  if (!rec) return d.deny(404, 'unknown-token', origin);
  const proof = await proofOf(env, token);
  const client = { name: String(rec.name || ''), phone: digits(rec.phone) };
  if (b.format === 'html') {
    if (d.logEvent) await d.logEvent(env, { area: 'תקנון', action: 'הורדת אסמכתא לאישורי תקנון', ok: true, token }).catch(() => {});
    return d.okJson({ ok: true, filename: `ishur-consent-${token.slice(0, 8)}.html`, html: proofHtml(proof, client) }, origin);
  }
  return d.okJson({ ok: true, client, ...proof }, origin);
}

/* GET /terms/v/<hash> — the kept text of one terms version (the page a client's "תנאי השימוש" link opens when their event
   is governed by a version older than the one on the site). Public: it is the terms. */
export async function serveTermsVersion(env, hash) {
  const h = String(hash || '').replace(/[^0-9a-f]/g, '');
  let html = '';
  if (h.length === 64) { try { const o = env.AUDIT_R2 ? await env.AUDIT_R2.get(termsArchiveKey(h)) : null; if (o) html = await o.text(); } catch {} if (!html && h === TERMS.hash) html = termsArchiveHtml(); }
  if (!html) return new Response('not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const note = `<p style="white-space:normal;margin:0 0 1.2rem;padding:.6rem .8rem;border:1px solid #D9D6CB;border-radius:8px;background:#FAF8F1;font-size:.9rem">הגרסה שחלה על האירוע שלכם${h === TERMS.hash ? '' : ' · <a href="https://ishur.io/terms.html">לגרסה העדכנית באתר</a>'}</p>`;
  return new Response(html.replace('<main id="terms-text">', note + '<main id="terms-text">'), { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': 'noindex' } });
}

/* ── §5 the proof page (one file, nothing loaded from outside) ────────────── */

const KIND_HE = { purchase: 'אישור תקנון ברכישה', setup: 'אישור תקנון בסיום הגדרת האירוע', board_shown: 'חלון האישור הוצג ולא אושר', board: 'אישור תקנון בכניסה ללוח הבקרה', board_entry: 'כניסה ללוח הבקרה', purchase_tick: 'סימון לפני התשלום',
  /* 29/11: the client's approval to stop asking guests "כמה תהיו?" (event-settings.js), and turning it back on */
  seats_off: 'אישור הלקוח: להפסיק לשאול את האורחים "כמה תהיו?"', seats_on: 'השאלה "כמה תהיו?" הופעלה מחדש' };
export function proofHtml(proof, client) {
  const row = (k, v) => v === '' || v == null ? '' : `<tr><th>${esc(k)}</th><td>${v}</td></tr>`;
  const t = v => esc(v == null ? '' : v);
  const mono = v => `<code>${t(v)}</code>`;
  const recs = proof.records.map(r => {
    if (r.missing) return `<section class="bad"><h2>רשומה חסרה · ${t(r.id)}</h2><p>הרשומה רשומה באינדקס אבל לא נמצאה. שרשרת החתימות שבורה.</p></section>`;
    const how = r.how || {};
    return `<section><h2>${t(KIND_HE[r.kind] || r.kind)} <span class="${r.verified ? 'ok' : 'no'}">${r.verified ? 'חתימה תקינה ✓' : 'חתימה לא תואמת ✗'}</span></h2><table>` +
      row('סומן', r.kind === 'seats_on' ? 'לא נדרש סימון · ' + t(r.actor && r.actor.label) : r.ticked == null ? t(r.note) + (r.on_file ? ' (' + t(r.on_file.id) + ')' : '') + ' · ' + t(r.actor && r.actor.label) : r.ticked === false ? '<b class="no">לא נמצא סימון מתועד</b>' + (r.note ? ' · ' + t(r.note) : '') : 'כן, על ידי ' + t(r.actor && r.actor.label)) +
      row('מועד (שעון השרת, ישראל)', t(r.kind === 'purchase' && r.ticked_record ? r.ticked_record.at_il + ' (הסימון) · ' + r.at_il + ' (התשלום)' : r.at_il)) +
      row('מועד (UTC)', mono(r.kind === 'purchase' && r.ticked_record ? r.ticked_record.at : r.at)) +
      row(r.kind === 'seats_on' ? 'מה נרשם' : 'המשפט שסומן', r.sentence ? '״' + t(r.sentence.text || r.sentence.shown) + '״' : '') +
      row('האזהרה שהוצגה לפני הסימון', r.kind === 'seats_off' && r.sentence && r.sentence.shown ? t(r.sentence.shown).replace(/\n/g, '<br>') : '') +
      row('שפת התצוגה', r.sentence ? t(r.sentence.lang) : '') +
      row('גרסת התקנון', r.terms ? `עודכן ${t(r.terms.updated)} · SHA-256 ${mono(r.terms.hash)}<br>עותק שמור: ${mono(r.terms.archive)}` : '') +
      row('כתובת IP', r.where ? mono(r.where.ip) + (r.where.country ? ' · ' + t(r.where.country) : '') + (r.where.city ? ' · ' + t(r.where.city) : '') : '') +
      row('דפדפן ומכשיר', r.where ? t(r.where.ua) + (r.where.app ? ' · ' + t(r.where.app) : '') + (r.where.screen ? ' · ' + t(r.where.screen) : '') : '') +
      row('עמוד', r.where ? mono(r.where.page) : '') +
      row('כניסה', r.actor ? t(r.actor.via) + (r.actor.session ? ' · מכשיר ' + t(r.actor.session) : '') : '') +
      row('פתיחת עמוד התקנון (לפי הדפדפן)', how.terms_opened_at ? mono(how.terms_opened_at) + (how.terms_opens > 1 ? ` · ${how.terms_opens} פעמים` : '') : r.how ? 'לא נפתח מהקישור' : '') +
      row('גלילה עד סוף התקנון (לפי הדפדפן)', how.terms_end_at ? mono(how.terms_end_at) : '') +
      row('סימון התיבה (לפי הדפדפן)', how.ticked_at ? mono(how.ticked_at) : '') +
      row('לחיצה על המשך (לפי הדפדפן)', how.continue_at ? mono(how.continue_at) : '') +
      row('רשימת המוזמנים', r.list ? `${t(r.list.rows)} רשומות · SHA-256 ${mono(r.list.hash)}${r.list.file ? ' · ' + t(r.list.file) : ''}` : r.kind === 'board' || r.kind === 'setup' ? 'עדיין לא הועלתה רשימה' : '') +
      row('פרטי האירוע שאושרו', r.details ? `SHA-256 ${mono(r.details.hash)}` + (r.details.fields ? '<br>' + Object.entries(r.details.fields).map(([k, v]) => t(k) + ': ' + t(v)).join(' · ') : '') : '') +
      row('הוצג / נסגר (לפי הדפדפן)', r.kind === 'board_shown' ? mono(r.shown_at) + ' / ' + mono(r.closed_at) + ' · ' + t(r.outcome) + ' · ' + t(r.mode) : '') +
      row('הזמנה', r.order ? t([r.order.plan, r.order.guests && r.order.guests + ' רשומות', r.order.occasion, r.order.ref].filter(Boolean).join(' · ')) : '') +
      row('אסמכתת תשלום', r.payment ? `${mono(r.payment.ref)} · ₪${t(r.payment.sum)} · ${t(r.payment.description)}` : '') +
      row('הסימון המקורי', r.ticked_record ? `${mono(r.ticked_record.r2)} · ${r.tick_verified ? '<span class="ok">תואם ✓</span>' : '<span class="no">לא תואם ✗</span>'}` : '') +
      row('מזהה רשומה', mono(r.id) + (r.r2 === false ? ' · <span class="no">אין עותק ב-R2</span>' : r.r2_match === false ? ' · <span class="no">העותק ב-R2 שונה</span>' : r.r2 ? ' · עותק ב-R2 תואם ✓' : '')) +
      row('חתימה', mono(r.hash)) + row('חתימת הרשומה הקודמת', mono(r.prev || '(ראשונה)')) + '</table></section>';
  }).join('');
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>אסמכתא · אישורי תקנון · ${t(client.name)}</title>` +
    `<style>body{font-family:system-ui,-apple-system,'Segoe UI',Arial,sans-serif;max-width:820px;margin:1.5rem auto;padding:0 1rem;color:#1B2620;line-height:1.55}h1{font-size:1.35rem;margin:0 0 .2rem}h2{font-size:1rem;margin:0 0 .5rem}` +
    `section{border:1px solid #D9D6CB;border-radius:8px;padding:.9rem 1rem;margin:1rem 0;break-inside:avoid}section.bad{border-color:#A8402F}table{border-collapse:collapse;width:100%;font-size:.86rem}th{text-align:start;vertical-align:top;font-weight:600;color:#4A554C;padding:.3rem .5rem .3rem 0;width:34%}` +
    `td{padding:.3rem 0;word-break:break-word}code{font-family:ui-monospace,Menlo,monospace;font-size:.8rem;direction:ltr;unicode-bidi:embed}.ok{color:#0F4C35;font-weight:600}.no{color:#A8402F;font-weight:600}.sum{font-size:.92rem}.foot{font-size:.76rem;color:#6B746C}</style></head><body>` +
    `<h1>אסמכתא: אישורי תקנון</h1><p class="sum">${t(client.name)} · ${t(client.phone)} · אירוע <code>${t(proof.token)}</code></p>` +
    `<p class="sum">מצב: <b>${t(proof.label)}</b> · שרשרת החתימות: <span class="${proof.chain_ok ? 'ok' : 'no'}">${proof.chain_ok ? 'תקינה ✓' : 'שבורה ✗'}</span> · ${proof.records.length} רשומות · הופק ${t(ilStamp())}</p>` +
    (proof.governing ? `<p class="sum">גרסת התקנון שחלה על האירוע: עודכן ${t(proof.governing.updated)} · SHA-256 <code>${t(proof.governing.hash)}</code>${proof.governing.current ? ' (הגרסה הנוכחית)' : ''}<br>הנוסח השמור: <a href="${t(proof.governing.url)}">${t(proof.governing.url)}</a> · <code>${t(proof.governing.archive)}</code></p>` : '<p class="sum">עדיין לא נקבעה גרסת תקנון לאירוע (אין אישור של הלקוח).</p>') +
    (recs || '<section><p>אין רשומות אישור לאירוע הזה.</p></section>') +
    `<p class="foot">כל רשומה חתומה: SHA-256 של חתימת הרשומה הקודמת ושל תוכן הרשומה. שינוי או מחיקה של רשומה שוברים את השרשרת. המועדים המסומנים "לפי הדפדפן" דווחו על ידי המכשיר של הלקוח; מועד הרשומה עצמו הוא שעון השרת. גרסת התקנון הנוכחית: ${t(proof.terms_now.updated)} · <code>${t(proof.terms_now.hash)}</code>. ishur.io</p></body></html>`;
}
