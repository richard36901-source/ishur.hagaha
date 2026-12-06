/* ============================================================================
   ishur.io · terms.js · the words one event reads (28/11/2026, Richard)
   ----------------------------------------------------------------------------
   On 26/11 the client wording changed for everyone: a guest who has not answered
   reads "מתלבטים" (was "לא ענו"), a guest who answered "not sure" reads "אולי"
   (was "מתלבטים" / "לא בטוחים"). Richard 28/11: "אצל שוהם שיישאר כמו שהיה...
   אבל שאר הלקוחות שיתעדכן הטרמינולוגיה" — one event keeps the wording it had.

   The switch is one KV key per event:  terms:<token> = "legacy"
   set only by the team (POST /api/event-terms, admin key). No key = the current
   words, which is every other event.

   This file is the worker's ONE mapping layer. Nothing else in the worker tests
   the flag: the builders keep producing the current words and the client-facing
   exits pass their output through here.

     /api/status            applyTerms(snapshot, mode)   send labels, package lines, + terms:'legacy' for the page
     /api/addon-quote       termsQuote(quote, mode)      item labels (also the payment description built from them)
     /api/subevent-summary  termsSubevent(sub, mode)     status_he per guest
     /api/account/me        the events carry terms:'legacy' (the page owns its own words)
     app push               pushWords(mode)              the two Hebrew lines that name the statuses

   The old strings are the exact ones from before commit 1838b92 (26/11), not a
   word swap: "אולי" was "מתלבטים" in one place and "לא בטוחים" in another, and
   "מתלבטים" is a current word and an old word with different meanings. So the
   map is keyed by the whole current string (or by status code), each string is
   mapped once, at its exit.

   Team screens (journal, Slack, ops, clients, answers) keep the current words.
   §1 pure (test/terms-legacy.test.mjs) · §2 KV · §3 route
   ========================================================================== */

/* ── §1 pure ──────────────────────────────────────────────────────────────── */

export const LEGACY = 'legacy';
export const isLegacy = mode => mode === LEGACY;

/* current string → the string the client read before 26/11 */
export const LEGACY_TEXT = {
  /* dashboard.js: send-schedule labels */
  'תזכורת למתלבטים': 'תזכורת למי שלא ענה',
  'תזכורת שנייה למתלבטים': 'תזכורת שנייה למי שלא ענה',   /* 06/12: the second reminder in every package */
  'שיחה טלפונית למתלבטים': 'שיחה טלפונית למי שלא ענה',
  'סבב שיחות נוסף (למתלבטים ולמי שענה אולי)': 'סבב שיחות נוסף (למי שלא ענה ולמתלבטים)',
  /* index.js addonQuote: add-on labels (the payment description is built from them; parseAddonDesc reads both) */
  'שליחה נוספת למתלבטים': 'שליחה נוספת ללא ענו',
  'סבב שיחות AI למתלבטים': 'סבב שיחות AI ללא ענו',
  /* package.js: "החבילה שלי" lines */
  '2 הודעות אישורי הגעה (הזמנה + תזכורת למתלבטים)': '2 הודעות אישורי הגעה (הזמנה + תזכורת למי שלא ענה)',
  '3 הודעות אישורי הגעה (הזמנה + 2 תזכורות למתלבטים)': '3 הודעות אישורי הגעה (הזמנה + 2 תזכורות למי שלא ענה)',
  'סבב שיחות מסוכן AI למתלבטים ולמי שענה אולי': 'סבב שיחות מסוכן AI למי שלא ענה ולמתלבטים',
};

/* sub-event statuses by code (subevent.js STATUS_HE holds the current words) */
export const LEGACY_SUB_STATUS = { undecided: 'מתלבטים', none: 'לא ענו' };

/* one string. A calls label may carry " · סבב N" after the mapped part. */
export function termsText(s, mode) {
  if (!isLegacy(mode) || typeof s !== 'string') return s;
  if (LEGACY_TEXT[s]) return LEGACY_TEXT[s];
  const m = /^(.*?)( · סבב \d+)$/.exec(s);
  return m && LEGACY_TEXT[m[1]] ? LEGACY_TEXT[m[1]] + m[2] : s;
}

/* the /api/status answer. Returns the same object (changed in place) so the route stays one line. */
export function applyTerms(snapshot, mode) {
  if (!snapshot || !isLegacy(mode)) return snapshot;
  snapshot.terms = LEGACY;
  if (Array.isArray(snapshot.sends)) for (const s of snapshot.sends) if (s && s.label) s.label = termsText(s.label, mode);
  if (snapshot.package && Array.isArray(snapshot.package.included)) snapshot.package.included = snapshot.package.included.map(f => termsText(f, mode));
  return snapshot;
}

/* the /api/addon-quote answer: { items: { key: { label, n, price } } } */
export function termsQuote(quote, mode) {
  if (!quote || !isLegacy(mode) || !quote.items) return quote;
  for (const it of Object.values(quote.items)) if (it && it.label) it.label = termsText(it.label, mode);
  quote.terms = LEGACY;
  return quote;
}

/* the /api/subevent-summary answer: guests carry { status, status_he } */
export function termsSubevent(sub, mode) {
  if (!sub || !isLegacy(mode)) return sub;
  if (Array.isArray(sub.guests)) for (const g of sub.guests) if (g && LEGACY_SUB_STATUS[g.status]) g.status_he = LEGACY_SUB_STATUS[g.status];
  sub.terms = LEGACY;
  return sub;
}

/* app-push.js, Hebrew only (the other languages' lines did not change on 26/11) */
const PUSH_NOW = { unsure: first => `${first} ענה/תה אולי`, pending: n => `${n} עדיין מתלבטים` };
const PUSH_OLD = { unsure: first => `${first} עדיין לא בטוח/ה`, pending: n => `${n} עוד לא ענו` };
export function pushWords(mode) { return isLegacy(mode) ? PUSH_OLD : PUSH_NOW; }

/* ── §2 KV ────────────────────────────────────────────────────────────────── */

const TOKEN_RE = /^[0-9a-f-]{36}$/;
export const termsKey = token => 'terms:' + token;

/* '' (current words) or 'legacy'. A missing binding or a failed read is the default, never an error on a client page. */
export async function termsOf(env, token) {
  if (!env || !env.RATE || !TOKEN_RE.test(String(token || ''))) return '';
  try { return (await env.RATE.get(termsKey(token))) === LEGACY ? LEGACY : ''; } catch { return ''; }
}

export async function setTerms(env, token, mode) {
  if (isLegacy(mode)) await env.RATE.put(termsKey(token), LEGACY);
  else await env.RATE.delete(termsKey(token));
  return isLegacy(mode) ? LEGACY : '';
}

/* ── §3 route ─────────────────────────────────────────────────────────────── */

/* POST /api/event-terms {admin_key, token, terms?: 'legacy' | 'new'} → {ok, token, terms}. Without `terms` it only reads.
   d: { okJson, deny, isAdmin, tokenRecord, logEvent } */
export async function handleEventTerms(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const token = String(b.token || '').trim();
  if (!TOKEN_RE.test(token) || !(await d.tokenRecord(env, token))) return d.deny(404, 'unknown-token', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  if (b.terms == null) return d.okJson({ ok: true, token, terms: (await termsOf(env, token)) || 'new' }, origin);
  if (b.terms !== LEGACY && b.terms !== 'new') return d.deny(400, 'bad-terms', origin);
  const now = await setTerms(env, token, b.terms);
  if (d.logEvent) await d.logEvent(env, { area: 'לקוחות', action: now ? 'ניסוח ישן הופעל לאירוע (לא ענו / מתלבטים)' : 'האירוע חזר לניסוח הנוכחי (מתלבטים / אולי)', ok: true, review: false, token: token.slice(0, 8) }).catch(() => {});
  return d.okJson({ ok: true, token, terms: now || 'new' }, origin);
}
