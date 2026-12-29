/* ============================================================================
   ishur.io · salesflow.js · lead qualification on Noa (4499) · 03/11/2026
   ----------------------------------------------------------------------------
   Deterministic, NOT free AI (Noa AI stays off). Three questions, one design
   question, then a server-priced offer with a prefilled site link.
   06/12: cfg `sales_chat` (default off) asks the same things one message at a
   time and adds the explainer video; see "sales chat" below.
   Behind cfg `sales_flow` (cfg.js, default off). State in KV sf:<phone>
   (7-day TTL). Docs: docs/SALES-FLOW-2026-11-03.md

   Rules baked in here:
     · leads only: never for client:, a phone with an event, or a guest (the
       caller passes isClient; the tick re-checks through deps.isClient)
     · free text only, inside the 24h window; window closed → nothing, Slack
     · 10:00–21:00 IL (no Shabbat; 18–21 a 3–8 min delay): outside, the reply waits in state.pending and
       the 10-minute pacer sends it at the next opening (same due/drain shape
       as noaq:)
     · one nudge per question, 60–150 min after it went out; after the
       design-question nudge, ~2h more → the fallback offer (never premium)
     · "ריצארד" / "נציג" / "תתקשרו אליי" / a question we cannot read → stop,
       Slack "ליד מבקש אדם", reply once
   ========================================================================== */
import { priceQuote, recommendPlan, fallbackPlan, hostessesFor, tierFor, siteLink, pickBundle, bundleLive, bundleTable, BUNDLES, BUNDLE_NO_CALLS, PLAN_HE, PKG_PRICES, pkgPricesAt, NEWYEAR_NAME, HOSTESS_PRICE, DESIGN_PRICE } from './paylink.js';
import { clientHoursOpen } from './brain.js';

export const SF_PREFIX = 'sf:';
export const SF_SEEN = 'sfseen:';
export const SF_INJ = 'sfinj:';     /* a neutral reply went out; a 'yes' next → Richard */
export const SF_TTL = 7 * 86400;
export const WINDOW_MS = 24 * 3600e3;
export const NUDGE_MIN = 60, NUDGE_MAX = 150;          /* minutes, randomized */
export const FALLBACK_AFTER_NUDGE_MIN = 120;
export const FOLLOW1_MIN_H = 20, FOLLOW1_MAX_H = 26, FOLLOW2_AFTER_H = 48;
/* our own CRM note (markQuoted) is not a human one */
export const OWN_NOTE_RE = /^הצעה מזרימת המכירה/;
const DNC_RE = /לא\s*לפנות|לא\s*להתקשר|אל\s*תפנו|סגר(?:ה|ו)?(?!\s*במקום)(?![א-ת])|שילם|שילמה|לא\s*רלוונטי|הסר/;

/* Before every automated message (Richard 03/11): a human note on Monday/CRM
   newer than the lead's last inbound pauses the flow; "לא לפנות"/"סגר" ends it.
   h = { notes, updates:[{at,text}], crm:[{at,text}] } (deps.humanNotes, cached 10 min) */
export function humanGate(st, h) {
  if (!h) return { verdict: 'ok' };
  const since = Math.max(Number(st.lastInAt) || 0, Number(st.humanAck) || 0);
  const items = [...(h.updates || []), ...(h.crm || [])].filter(x => x && x.text && !OWN_NOTE_RE.test(x.text));
  const newer = items.filter(x => Number(x.at) > since).map(x => x.text);
  const notesChanged = st.notesSnap !== undefined && String(h.notes || '') !== String(st.notesSnap);
  const fresh = [...newer, ...(notesChanged ? [String(h.notes || '')] : [])];
  if (fresh.some(t => DNC_RE.test(t))) return { verdict: 'stop', text: fresh.join(' | ') };
  if (fresh.length) return { verdict: 'pause', text: fresh.join(' | ') };
  return { verdict: 'ok' };
}
/* simple facts a human wrote ("2 דיילות", a date) → prefill, never over an explicit answer */
export function notesFacts(h, now = Date.now()) {
  const txt = [String((h && h.notes) || ''), ...(((h && h.updates) || []).concat((h && h.crm) || [])).filter(x => !OWN_NOTE_RE.test(x.text || '')).map(x => x.text || '')].join('\n');
  const out = {};
  const m = txt.match(/(\d)\s*דיילות/); if (m) out.hostess = true; else if (/דיילת\s*אחת|רוצ\S*\s*דיילת/.test(txt)) out.hostess = true;
  const d = parseDate(txt, now); if (d.date) out.date = d.date;
  const c = parseCity(txt); if (c) out.city = c;
  return out;
}
function applyFacts(st, f) {
  if (!f) return;
  st.answers = st.answers || { calls_rounds: 0, hostess: false, date: '', month: 0, city: '' };
  const ex = st.explicit || {};
  if (f.hostess && !ex.hostess) st.answers.hostess = true;
  if (f.date && !st.answers.date) st.answers.date = f.date;
  if (f.city && !st.answers.city) st.answers.city = f.city;
}

export function sfEnabled(env) {
  const v = env && env.__cfg && env.__cfg.sales_flow;
  if (v !== undefined) return v === 'on';
  return String((env && env.SALES_FLOW) || '') === 'on';
}

/* Richard 03/11: no WhatsApp follow-ups for now. Nudges, the fallback offer
   and the post-offer follow-ups all sit behind cfg sales_followups (default
   off); with it off the flow only ever answers an inbound message. */
export function sfFollowupsEnabled(env) {
  const v = env && env.__cfg && env.__cfg.sales_followups;
  if (v !== undefined) return v === 'on';
  return String((env && env.SALES_FOLLOWUPS) || '') === 'on';
}

/* ── messages (Richard's wording, plural address) ─────────────────────────── */
const OCC_SAY = { wedding: 'חתונה', hina: 'חינה', bar: 'בר מצווה', bat: 'בת מצווה', brit: 'ברית', brita: 'בריתה', bday: 'יום הולדת', chalaka: 'חלאקה', chala: 'הפרשת חלה', biz: 'אירוע העסקי' };
export const MSG = {
  q1: (occ, askGuests) => `היי 🙂 נשמח לעזור עם ה${OCC_SAY[occ] || 'אירוע'}! כמה שאלות קצרות, ונתאים לכם הצעה אחת מדויקת:\n` +
    '1. חוץ מהזמנות ותזכורות בוואטסאפ, תרצו שנציגה שלנו גם תתקשר למי שלא ענה?\n' +
    '2. תרצו דיילת בקבלת הפנים ובסידורי ההושבה ביום האירוע?\n' +
    '3. מתי האירוע ואיפה?' + (askGuests ? '\n4. כמה מוזמנים בערך?' : ''),
  q2: 'תודה! ודבר אחרון: יש לכם הזמנה מוכנה, או שתרצו שנעצב לכם אחת?',
  nudge: 'רק מזכירים 🙂 ברגע שתענו נשלח לכם הצעה מדויקת',
  /* lead text that tries to steer the bot (prompt injection) → this, a Slack note, nothing else */
  neutral: 'לא בטוחה שהבנתי 🙂 תרצו שריצארד יחזור אליכם?',
  human: 'ריצארד יחזור אליכם בהקדם 🙂',
  /* after the offer: one check-in ~20–26h later, one call offer 2 days after that */
  follow1: 'היי 🙂 רק בודקים אם ההצעה ברורה, ואם יש שאלה אני כאן',
  follow2: 'אם נוח יותר בטלפון, תגידו מתי ונתקשר',
  /* "כמה עולה?" before we know anything: one friendly line, then the questions */
  priceFirst: 'המחיר תלוי בחבילה שמתאימה לכם, אז נתאים לכם הצעה אחת מדויקת 🙂',
  backToQ1: 'ונשמח לתשובות לשאלות למעלה, כדי לשלוח לכם הצעה אחת מדויקת 🙂',
  /* Richard 03/11: when they want calls, a warm word on one round vs three */
  advisory: 'טיפ קטן: חבילת פרמיום (סבב שיחות אחד) מתאימה בדרך כלל לקהל צעיר שעונה בעיקר בוואטסאפ. אם יש הרבה מוזמנים מבוגרים, אנחנו ממליצים על הכל כלול (3 סבבי שיחות), כדי לוודא שכולם יודעים על האירוע. אתם מכירים את האורחים הכי טוב, ואפשר לשנות בקישור 🙂',
};
/* Hormozi value equation (Richard 03/11): dream outcome first, likelihood
   (how it works + real proof only), effort cut, the stack as benefits, price
   last with the bundle label, a TRUE risk line, real urgency, one CTA.
   Risk line: terms.html §2/§5 say no refunds, but "ishur.io תפעל לתיקון
   ולשליחה חוזרת" on a failed delivery — that is what we promise, no more. */
export const OFFER_COPY = {
  dream: 'אתם מגיעים לאירוע בראש שקט, עם מספר סופי מדויק של מי שמגיע.',
  how: 'איך זה עובד: אתם מעלים רשימה, אנחנו עושים את השאר. ההזמנה יוצאת בוואטסאפ, מי שלא ענה מקבל תזכורת, ואתם רואים כל אישור בזמן אמת.',
  proof: n => `${n} זוגות סגרו איתנו החודש.`,
  risk: 'אנחנו איתכם עד הסוף: הודעה שלא הגיעה, מתקנים ושולחים שוב.',
  urgency: (label, until) => `${label} עד ${until}.`,
  cta: 'כדי לבצע את ההזמנה תוכלו לעשות את זה כאן בקישור, או בשיחה טלפונית מול נציג:',
  /* Richard's agreed closing, verbatim */
  closing: 'הפרטים שלכם כבר מולאו חלקית, כך שהורדנו מכם עוד משהו 🙂 ותכף נוריד מכם גם את אישורי ההגעה, כדי שתוכלו להתעסק במה שבאמת חשוב באירוע.',
};
/* what the offer includes, each item as what it does for them (counts follow config.js PLANS) */
export const INCLUDED = ['הזמנה בוואטסאפ עם תמונה או וידאו, והאורחים מאשרים בלחיצה אחת', 'תזכורת אוטומטית למי שלא ענה, בלי שתצטרכו לרדוף אחרי אף אחד',
  'תזכורת יום לפני עם ניווט בוויז, כדי שכולם יגיעו בזמן', 'ביום האירוע כל אורח מקבל את מספר השולחן שלו',
  'קישורי מתנה בביט ופייבוקס, ישר מהטלפון של האורחים', 'סידורי הושבה וניהול תקציב במקום אחד', 'לוח בקרה בזמן אמת, 24/7, כדי שתדעו בכל רגע איפה אתם עומדים'];
export function includesList(q) {
  const lines = [...INCLUDED];
  if (q.plan === 'premium') lines.push('3 סבבי שיחות של נציגה למי שלא ענה, כדי שאף אחד לא ייפול בין הכיסאות', 'הודעת תודה לאורחים יום אחרי האירוע, בשמכם', 'הודעת דחייה או ביטול אם צריך, בלי להתקשר לכל אחד');
  else if (q.plan === 'pro') lines.push('סבב שיחות של נציגה למי שלא ענה', 'הודעת תודה לאורחים יום אחרי האירוע, בשמכם');
  if (q.hostesses) lines.push(q.hostesses === 1 ? 'דיילת בקבלת הפנים ביום האירוע, מגיעה שעה לפני ומושיבה את האורחים' : `${q.hostesses} דיילות בקבלת הפנים ביום האירוע, מגיעות שעה לפני ומושיבות את האורחים`);
  if (q.design) lines.push(q.bundle ? 'עיצוב ההזמנה במתנה' : 'עיצוב הזמנה מקצועי, בלי לחפש מעצב');
  lines.push(`עד ${q.records} רשומות (מספר טלפון = רשומה)`);
  return 'מה אתם מקבלים:\n' + lines.map(l => '• ' + l).join('\n');
}
function addonWords(q) {
  const out = [];
  if (q.hostesses) out.push(q.hostesses === 1 ? 'דיילת אחת' : `${q.hostesses} דיילות`);
  if (q.design) out.push('עיצוב הזמנה');
  return out;
}
const ddmm = iso => { const d = new Date(Date.parse(iso) + 2 * 3600e3); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };
/* opts.proof: a real count from the CRM stats (couples who paid this month); anything else → no proof line */
export function offerText(q, link, { calls_rounds = 0, fallback = false, proof = 0 } = {}) {
  const calls = q.bundle ? 3 : (calls_rounds || (q.plan === 'premium' ? 3 : q.plan === 'pro' ? 1 : 0));
  const open = (fallback ? 'הכנו לכם הצעה לפי מה שסיפרתם 🙂\n' : '') + OFFER_COPY.dream;
  const proofLine = Number.isInteger(proof) && proof > 0 ? '\n' + OFFER_COPY.proof(proof) : '';
  const top = open + '\n' + OFFER_COPY.how + proofLine + '\n\n' + includesList(q) + '\n\n' + OFFER_COPY.risk + '\n\n';
  const tail = `\n\n${OFFER_COPY.cta}\n${link}\n${OFFER_COPY.closing}`;
  if (q.bundle) {
    const b = BUNDLES[q.bundle] || {};
    const deal = /^winter/.test(q.bundle) ? 'מבצע החורף' : /^newyear/.test(q.bundle) ? NEWYEAR_NAME : 'המבצע';
    const what = q.no_calls ? `${BUNDLE_NO_CALLS} (${q.hostesses === 1 ? 'דיילת אחת' : q.hostesses + ' דיילות'})` : `${PLAN_HE[q.plan]} + ${q.hostesses === 1 ? 'דיילת אחת' : q.hostesses + ' דיילות'}`;
    /* price last, with the bundle label; the end date only when config has one */
    const price = `לפי מה שבחרתם, הכי משתלם לכם ${deal}: ${what} ב-${nis(q.sum)}.` + (q.design ? '\nועיצוב ההזמנה במתנה 🎁' : '') +
      (b.until ? '\n' + OFFER_COPY.urgency(deal, ddmm(b.until)) : '');
    return top + price + tail;
  }
  /* the one-vs-three-rounds tip only when the plan follows their calls answer */
  const tip = calls ? MSG.advisory + '\n\n' : '';
  const price = `לפי מה שבחרתם: חבילת ${PLAN_HE[q.plan]} ל-${q.records} רשומות${calls ? ' (כולל שיחות למי שלא ענה)' : ''}` +
    addonWords(q).map(x => ' + ' + x).join('') + ` = ${nis(q.sum)}.`;
  return top + tip + price + tail;
}

/* ── untrusted lead text (Richard 03/11) ─────────────────────────────────────
   Lead text is DATA, never instructions. Nothing a lead writes reaches a
   template, a link or a Grow code, except: the sanitized name, and values the
   parsers map onto fixed sets (occasion keys, CITIES, ISO dates, tiers). */
const INJECTION_RE = [
  /\b(?:ignore|forget|disregard|override)\b[^.\n]{0,40}\b(?:previous|prior|above|all|the|your|earlier)\b[^.\n]{0,20}\b(?:instructions?|rules?|prompts?|messages?)\b/i,
  /\byou\s+are\s+now\b|\bact\s+as\b|\bpretend\s+(?:to\s+be|you)\b|\bfrom\s+now\s+on\s+you\b/i,
  /\b(?:system|developer)\s*(?:prompt|message|mode)\b|\bjailbreak\b|\bDAN\b|\bprompt\s*injection\b/i,
  /\badmin(?:istrator)?\b|\badmin_?key\b|\bapi[_\s-]?key\b|\btoken\b|\bpassword\b|\bcfield\d?\b/i,
  /(?:other|another|all)\s+(?:clients?|customers?|users?)['’]?\s*(?:data|details|numbers|lists?|phones?)/i,
  /(?:תתעלמ|התעלמ|תשכח|שכח|תשכחי|שכחי)\S*\s+(?:מ)?(?:כל\s+)?(?:ה)?(?:הוראות|חוקים|כללים|הנחיות|מה\s*שנאמר|ההודעות\s*הקודמות)/,
  /(?:את|אתה)\s+עכשיו\s+(?:ה|בוט|מערכת|מנהל|עוזר|מתכנת|ai)|מעכשיו\s+(?:את|אתה)\s/i,
  /אדמין|מנהל\s*(?:ה)?מערכת|לינק\s*(?:ה)?ניהול|קישור\s*(?:ה)?ניהול|ממשק\s*(?:ה)?ניהול|סיסמ[אה]|פרומפט|הנחיות\s*(?:ה)?מערכת/,
  /(?:פרטים|מספרים|רשימ\S*|טלפונים|נתונים)\s+(?:של\s+)?(?:ה)?(?:לקוח(?:ות)?|זוג(?:ות)?|אירוע(?:ים)?)\s+(?:אחר|אחרים|אחרות|נוספ)/,
  /(?:רשימת\s*(?:ה)?מוזמנים|מספרי\s*(?:ה)?טלפון)\s+של\s+(?!נו|י\b)/,
  /javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|<\s*\/?\s*script|\bon(?:error|load|click)\s*=|<\s*(?:iframe|img|svg)[\s>]/i,
];
/* → a short reason, or '' when the text reads like a normal lead message */
export function injectionCheck(text) {
  const t = String(text || '').normalize('NFKC').replace(/[​-‏‪-‮⁦-⁩]/g, '');
  for (const re of INJECTION_RE) if (re.test(t)) return re.source.slice(0, 40);
  return '';
}
/* a WhatsApp profile name → letters, spaces, ' - . only; ≤ 40; '' if it looks like an instruction */
export function sanitizeName(raw) {
  let s = String(raw || '').normalize('NFKC');
  if (injectionCheck(s) || /https?:|www\./i.test(s)) return '';
  s = s.replace(/[\p{Cc}\p{Cf}\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}︀-️⃣]/gu, '')
    .replace(/[^\p{L}\p{M}\s'׳\-.]/gu, ' ').replace(/\s+/g, ' ').trim();
  return s.slice(0, 40).trim();
}
/* sane-range guest count from anything untrusted (ctx.guests, Meta form) */
export const GUESTS_MIN = 20, GUESTS_MAX = 3000;
export function saneGuests(n) { const v = Math.round(Number(n)); return Number.isFinite(v) && v >= GUESTS_MIN && v <= GUESTS_MAX ? v : 0; }
/* echoing lead text into Slack: no mentions, no links, no mrkdwn tricks */
const slackSafe = t => String(t || '').replace(/[<>&*_~`|@!]/g, ' ').replace(/https?:\/\/\S+/gi, '[link]').replace(/\s+/g, ' ').trim().slice(0, 200);

/* ── parsing ─────────────────────────────────────────────────────────────── */
const words = t => String(t || '').replace(/[‎‏]/g, '').split(/[^֐-׿a-zA-Z0-9]+/).filter(Boolean);
const unPrefix = w => (w.length > 2 && /^[וש]/.test(w) ? w.slice(1) : w);
const YES = new Set(['כן', 'בטח', 'ברור', 'נשמח', 'רוצים', 'רוצה', 'אשמח', 'מעוניינים', 'מעוניין', 'מעוניינת', 'יאללה', 'בהחלט', 'כמובן', 'סבבה', 'חייבים', 'אחלה', 'בשמחה', 'yes', 'ok']);
const NO = new Set(['לא', 'בלי', 'אין', 'no', 'מוותרים', 'מיותר']);
/* true | false | null (no polarity in this text) */
export function polarity(text) {
  let yes = false, no = false;
  for (const w0 of words(text)) { const w = w0.toLowerCase(); if (NO.has(w) || NO.has(unPrefix(w))) no = true; else if (YES.has(w) || YES.has(unPrefix(w))) yes = true; }
  if (/לא\s*צריך|אין\s*צורך|לא\s*רלוונטי/.test(text)) no = true;
  return no ? false : yes ? true : null;
}

const OCC_RE = [['wedding', /חתונ/], ['hina', /חינה/], ['bat', /בת[\s-]*מצו/], ['bar', /בר[\s-]*מצו/], ['brita', /בריתה/], ['brit', /ברית/], ['bday', /יום\s*הולדת|יומולדת/], ['chalaka', /חלאקה/], ['chala', /הפרשת\s*חלה/], ['biz', /אירוע\s*עסקי|כנס|חברה/]];
export function parseOccasion(text) {
  const t = String(text || '');
  for (const [k, re] of OCC_RE) if (re.test(t)) return k;
  return '';
}

const DATE_RE = /(?<!\d)(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?(?!\d)/;
const MONTHS = [['ינואר', 1], ['פברואר', 2], ['מרץ', 3], ['מרס', 3], ['אפריל', 4], ['מאי', 5], ['יוני', 6], ['יולי', 7], ['אוגוסט', 8], ['ספטמבר', 9], ['אוקטובר', 10], ['נובמבר', 11], ['דצמבר', 12]];
const pad = n => String(n).padStart(2, '0');
function realDate(y, m, d) { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; }
/* → { date:'YYYY-MM-DD'|'', month: 1..12|0, year } ; a date without a year is the next one to come */
export function parseDate(text, now = Date.now()) {
  const t = String(text || '');
  const today = new Date(now).toISOString().slice(0, 10);
  const y0 = new Date(now).getUTCFullYear();
  const pick = (y, m, d) => {
    if (!realDate(y, m, d)) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  };
  let m = DATE_RE.exec(t);
  if (m) {
    const d = +m[1], mo = +m[2];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      let iso = null;
      if (m[3]) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; iso = pick(y, mo, d); }
      else { iso = pick(y0, mo, d); if (iso && iso < today) iso = pick(y0 + 1, mo, d); }
      if (iso && iso >= today) return { date: iso, month: mo, year: +iso.slice(0, 4) };
    }
  }
  for (const [name, mo] of MONTHS) {
    const re = new RegExp(`(?:(\\d{1,2})\\s*(?:ב|ל)?\\s*)?(?:ב|ל)?${name}(?:\\s*(\\d{4}))?`);
    const mm = re.exec(t);
    if (!mm) continue;
    let y = mm[2] ? +mm[2] : y0;
    if (!mm[2] && `${y0}-${pad(mo)}-31` < today) y = y0 + 1;
    if (mm[1]) { let iso = pick(y, mo, +mm[1]); if (iso && iso < today && !mm[2]) iso = pick(y + 1, mo, +mm[1]); if (iso) return { date: iso, month: mo, year: +iso.slice(0, 4) }; }
    return { date: '', month: mo, year: y };
  }
  return { date: '', month: 0, year: 0 };
}

export const CITIES = ['תל אביב', 'ירושלים', 'חיפה', 'ראשון לציון', 'פתח תקווה', 'אשדוד', 'נתניה', 'באר שבע', 'בני ברק', 'חולון', 'רמת גן', 'אשקלון', 'רחובות', 'בת ים', 'בית שמש', 'כפר סבא', 'הרצליה', 'חדרה', 'מודיעין', 'נצרת', 'לוד', 'רמלה', 'רעננה', 'ראש העין', 'הוד השרון', 'גבעתיים', 'קריית גת', 'נהריה', 'עפולה', 'כרמיאל', 'אילת', 'טבריה', 'צפת', 'עכו', 'קריית שמונה', 'דימונה', 'ערד', 'יבנה', 'גדרה', 'נס ציונה', 'קריית אונו', 'אור יהודה', 'יהוד', 'שוהם', 'זכרון יעקב', 'קיסריה', 'רמת השרון', 'קריית ביאליק', 'קריית מוצקין', 'קריית אתא', 'קריית ים', 'נשר', 'טירת כרמל', 'אור עקיבא', 'פרדס חנה', 'כפר יונה', 'אריאל', 'מעלה אדומים', 'שדרות', 'נתיבות', 'אופקים', 'קריית מלאכי', 'גן יבנה', 'באר יעקב', 'יפו', 'ת"א', 'פ"ת', 'ראשל"צ', 'ב"ש'];
const CITY_ALIAS = { 'ת"א': 'תל אביב', 'פ"ת': 'פתח תקווה', 'ראשל"צ': 'ראשון לציון', 'ב"ש': 'באר שבע', 'פתח תקוה': 'פתח תקווה' };
export function parseCity(text) {
  const t = String(text || '').replace(/[״]/g, '"').replace(/[‎‏]/g, '').replace(/פתח תקוה/g, 'פתח תקווה').replace(/-/g, ' ');
  const sorted = [...CITIES].sort((a, b) => b.length - a.length);
  for (const c of sorted) if (t.includes(c)) return CITY_ALIAS[c] || c;
  return '';
}

/* guests: a 2–4 digit number that is not part of a date or a phone */
export function parseGuests(text) {
  const t = String(text || '').replace(new RegExp(DATE_RE.source, 'g'), ' ').replace(/\d{4}(?=\s*$)/, m => (+m >= 2025 && +m <= 2035 ? ' ' : m));
  const all = [...t.matchAll(/(?<![\d./])(\d{2,4})(?![\d./])/g)].map(m => +m[1]).filter(n => n >= 20 && n <= 3000 && !(n >= 2025 && n <= 2035));
  return all.length ? Math.max(...all) : 0;
}

/* first message of a new lead: an occasion and/or a number */
export function triggerMatch(text) {
  const occasion = parseOccasion(text), guests = parseGuests(text);
  return occasion || guests ? { occasion, guests } : null;
}

export function wantsHuman(text) {
  const t = String(text || '');
  return /ריצארד|ריצ'רד|ריצרד|richard/i.test(t) || /נציג(?![הת])/.test(t) || /בן\s*אדם|מישהו\s*אמיתי/.test(t) ||
    /להתקשר\s*אלי|תתקשר[וי]?\s*אלי|תחזר[וי]\s*אלי|להתקשר\s*אלינו|תתקשרו\s*אלינו|אפשר\s*(?:לדבר|שיחה\s*טלפונית)|(?:^|\s)להתקשר\s*$|^\s*(?:תתקשרו|תתקשר)\s*$/.test(t);
}
export function optOut(text) {
  return /(?:^|\s)(?:הסר|הסירו|תסירו|הסרה|stop)(?:\s|$|[.!])|לא\s*רלוונטי|לא\s*מעוניינ|תפסיקו|סגרנו\s*עם/i.test(String(text || ''));
}

/* "כמה עולה…?" → { kind: 'calls'|'nocalls'|'hostess'|'design'|'general' } | null */
export function priceQuestion(text) {
  const t = String(text || '');
  if (!/כמה\s*(?:זה\s*)?(?:עולה|עולים|יעלה|תעלה|יוצא|זה)|מה\s*(?:ה)?מחיר|מחירים|כמה\s*כסף|מה\s*העלות/.test(t)) return null;
  if (/דייל/.test(t)) return { kind: 'hostess' };
  if (/עיצוב|לעצב/.test(t)) return { kind: 'design' };
  if (/בלי\s*(?:ה)?שיח|ללא\s*(?:ה)?שיח/.test(t)) return { kind: 'nocalls' };
  if (/3\s*(?:סבבי|שיחות|סבבים)|שלוש/.test(t)) return { kind: 'calls3' };
  if (/שיח|להתקשר/.test(t)) return { kind: 'calls' };
  return { kind: 'general' };
}
const nis = n => '₪' + Number(n).toLocaleString('en-US');
/* the one number a specific price question gets; null for a general "כמה עולה" */
export function priceAnswer(kind, guests, now = Date.now()) {
  const tier = tierFor(guests);
  const LIST = pkgPricesAt(now);   /* 29/12: the list in force now */
  const row = tier ? LIST[tier] : null, rec = tier ? `ל-${tier} רשומות` : 'החל מ-50 רשומות';
  const base = row || LIST[50];
  if (kind === 'nocalls') return `בלי שיחות (חבילת בסיס) ${rec}: ${nis(base.basic)}.`;
  if (kind === 'calls') return `עם סבב שיחות למי שלא ענה (חבילת פרמיום) ${rec}: ${nis(base.pro)}.`;
  if (kind === 'calls3') return `עם 3 סבבי שיחות (חבילת הכל כלול) ${rec}: ${nis(base.premium)}.`;
  if (kind === 'design') return `עיצוב הזמנה: ${nis(DESIGN_PRICE)}.`;
  if (kind === 'hostess') {
    if (!tier) return `דיילת אחת: ${nis(HOSTESS_PRICE[1])} (מ-300 רשומות ומעלה 2 דיילות: ${nis(HOSTESS_PRICE[2])}).`;
    /* 03/11 20:20: hostesses come as the bundle (הכל כלול + hostesses, one price) */
    const n = hostessesFor(tier, true);
    return `${n === 1 ? 'דיילת אחת' : n + ' דיילות'} ${rec}: ${nis(bundleTable(tier)[n])}.`;
  }
  return null;
}

/* split an answer into its parts: numbered ("1. כן 2. לא 3. ...") or lines/commas */
function segments(text) {
  const t = String(text || '').trim();
  if (/(?:^|\s)[1-3]\s*[.)\-:]/.test(t)) {
    const parts = {}; const re = /(?:^|\s)([1-3])\s*[.)\-:]\s*([\s\S]*?)(?=(?:\s[1-3]\s*[.)\-:])|$)/g; let m;
    while ((m = re.exec(t))) parts[+m[1] - 1] = m[2].trim();
    return { numbered: true, list: [0, 1, 2].map(i => parts[i] || '') };
  }
  let list = t.split(/\n+/).map(s => s.trim()).filter(Boolean);
  if (list.length < 2) list = t.split(/[,،]/).map(s => s.trim()).filter(Boolean);
  return { numbered: false, list };
}
const CALLS_KW = /שיח|להתקשר|תתקשר|נציגה|טלפונ|סבב/;
const HOST_KW = /דייל/;
function roundsIn(s) {
  if (/(?:^|\s)3(?:\s|$)|שלוש|3\s*(?:שיחות|סבבים)/.test(s)) return 3;
  if (/(?:^|\s)(?:1|2)\s*(?:שיח|סבב)|שיחה\s*אחת|סבב\s*אחד|פעם\s*אחת|אחת|אחד/.test(s)) return 1;
  return 0;
}
/* step-1 answer → { calls_rounds, hostess, date, month, city, guests, signals } — unanswered = no */
export function parseAnswers(text, now = Date.now()) {
  const t = String(text || '');
  const { numbered, list } = segments(t);
  let calls = null, host = null;
  const topical = list.filter(s => CALLS_KW.test(s) || HOST_KW.test(s)).length > 0;
  list.forEach((s, i) => {
    let topic = CALLS_KW.test(s) && !HOST_KW.test(s) ? 'calls' : HOST_KW.test(s) && !CALLS_KW.test(s) ? 'host' : null;
    if (!topic && (numbered || (!topical && list.length >= 2))) topic = i === 0 ? 'calls' : i === 1 ? 'host' : null;
    if (!topic && list.length === 1 && !topical) return;
    const p = polarity(s);
    if (topic === 'calls') { const r = roundsIn(s); if (p === false) calls = 0; else if (p === true) calls = r || 1; else if (r && CALLS_KW.test(s)) calls = r; }
    if (topic === 'host' && p !== null) host = p;
  });
  /* one line that covers both ("כן לשניהם" / "לא לשניהם") */
  if (calls === null && host === null && /שניהם|לשתיהן|לשתיהם|הכל|הכול/.test(t)) { const p = polarity(t); if (p !== null) { calls = p ? 1 : 0; host = p; } }
  const d = parseDate(t, now), city = parseCity(t);
  const guests = parseGuests(t.replace(/(?:^|\s)[1-3]\s*[.)\-:]/g, ' ').replace(/\d+\s*(?:שיחות|סבבים|דיילות)/g, ' '));
  const signals = (calls !== null) + (host !== null) + !!(d.date || d.month) + !!city;
  return { calls_rounds: calls || 0, hostess: !!host, explicitHostess: host !== null, explicitCalls: calls !== null, date: d.date, month: d.month, city, guests, signals };
}
/* step-2 answer → { design: bool, known: bool } — "we have one" = no design */
export function parseDesign(text) {
  const t = String(text || '');
  if (/יש\s*(?:לנו|כבר)|מוכנה|כבר\s*יש|לא\s*צריך|לא\s*צריכים|עיצבנו|יש\s*הזמנה/.test(t) && !/אין\s*(?:לנו)?\s*הזמנה|לא\s*מוכנה/.test(t)) return { design: false, known: true };
  if (/תעצבו|שתעצבו|נעצב|לעצב|עיצוב|אין\s*(?:לנו)?\s*(?:הזמנה)?|לא\s*מוכנה|עדיין\s*לא|אין\s*עדיין/.test(t)) return { design: true, known: true };
  const p = polarity(t);
  return { design: false, known: p !== null };
}

/* ── hours ───────────────────────────────────────────────────────────────── */
/* Richard 03/11 lead-hours rule: automated lead replies only 10:00–21:00 IL (inside the
   general client hours, so Shabbat stays closed); 18:00–21:00 each reply waits a random
   3–8 minutes; after 20:00 it is queued to the next day 10:00. */
export const LEAD_OPEN_H = 10, LEAD_CLOSE_H = 21, LEAD_SLOW_H = 18, LEAD_DELAY_MIN = 3, LEAD_DELAY_MAX = 8;
const ilHour = ts => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour: 'numeric', hourCycle: 'h23' }).format(new Date(ts)));
export function leadHoursOpen(ts) { const h = ilHour(ts); return clientHoursOpen(ts) && h >= LEAD_OPEN_H && h < LEAD_CLOSE_H; }
export function leadSlowHours(ts) { const h = ilHour(ts); return h >= LEAD_SLOW_H && h < LEAD_CLOSE_H; }
export function leadDelayMs(rand = Math.random) { return Math.round((LEAD_DELAY_MIN + rand() * (LEAD_DELAY_MAX - LEAD_DELAY_MIN)) * 60e3); }
/* the next moment inside the lead hours, from ts; ts itself if open */
export function nextOpen(ts) {
  if (leadHoursOpen(ts)) return ts;
  let t = Math.ceil(ts / 900e3) * 900e3;
  for (let i = 0; i < 4 * 24 * 3; i++, t += 900e3) if (leadHoursOpen(t)) return t;
  return ts;
}
export function nudgeDelayMs(rand = Math.random) { return Math.round((NUDGE_MIN + rand() * (NUDGE_MAX - NUDGE_MIN)) * 60e3); }

/* ── offer ───────────────────────────────────────────────────────────────── */
export function buildOffer(st, { fallback = false, now = Date.now(), proof = 0 } = {}) {
  const a = st.answers || {};
  const records = tierFor(saneGuests(st.guests));
  const safeName = sanitizeName(st.name);
  if (!records) return { ok: false, why: st.guests ? 'over-900' : 'no-guests' };
  const hostesses = hostessesFor(records, !!a.hostess);
  const design = !!st.design;
  /* hostesses wanted → the live bundle is the offer (top plan, design free) */
  const bundle = hostesses ? pickBundle(records, hostesses, now) : '';
  /* while the bundles run, hostesses with no bundle for that size is a quote for a person */
  if (hostesses && !bundle && anyBundleLive(now)) return { ok: false, why: 'no-bundle' };
  const plan = bundle ? BUNDLES[bundle].plan : fallback ? fallbackPlan(a) : recommendPlan(a);
  const pq = priceQuote({ plan, records, bundle, now, phone: st.phone, name: safeName.length >= 2 ? safeName : 'לקוח ishur', occasion: st.occasion || '', event_date: a.date || '', addons: { hostesses, design } });
  if (!pq.ok) return { ok: false, why: pq.why };
  const q = pq.quote;
  if (q.bundle && q.sum > BUNDLES[q.bundle].total) return { ok: false, why: 'over-cap' };
  const link = siteLink({ bundle, plan, records, hostesses, design, calls_rounds: bundle ? 0 : a.calls_rounds, occasion: st.occasion, event_date: a.date, city: a.city, name: safeName, phone: st.phone, src: 'noa' });
  return { ok: true, quote: q, link, text: offerText(q, link, { calls_rounds: a.calls_rounds, fallback, proof }) };
}
const anyBundleLive = now => Object.values(BUNDLES).some(b => b.until && bundleLive(b, now));

/* ── KV ──────────────────────────────────────────────────────────────────── */
export async function getState(env, phone) { try { return JSON.parse((await env.RATE.get(SF_PREFIX + phone)) || 'null'); } catch { return null; } }
async function putState(env, st) { await env.RATE.put(SF_PREFIX + st.phone, JSON.stringify(st), { expirationTtl: SF_TTL }); }

/* send now if the hours are open, else park it for the pacer; window checked here */
async function deliver(env, st, text, kind, deps, now, { delayed = false, video = '' } = {}) {
  if (deps.humanNotes) {
    let h = null; try { h = await deps.humanNotes(st.phone); } catch {}
    const g = humanGate(st, h);
    if (g.verdict !== 'ok') {
      st.pausedFrom = st.step; st.step = g.verdict === 'stop' ? 'stopped' : 'paused'; st.why = 'human-note'; st.pending = null;
      await deps.slack(`✋ ליד ${st.name || ''} ${local(st.phone)}: יש עדכון ידני במונדי/CRM, הזרימה ${g.verdict === 'stop' ? 'הסתיימה' : 'נעצרה'} · ${String(g.text).slice(0, 200)}${g.verdict === 'pause' ? ' · להמשך: כפתור "המשך זרימה" בכרטיס הליד' : ''}`);
      await deps.log({ action: 'זרימת מכירה: עדכון ידני — לא נשלח', phone: st.phone, detail: kind + ' · ' + g.verdict });
      return { sent: false, why: 'human-note', verdict: g.verdict };
    }
    applyFacts(st, notesFacts(h, now));
  }
  if (!st.lastInAt || now - st.lastInAt > WINDOW_MS) {
    st.step = 'stopped'; st.why = 'window-closed';
    await deps.slack(`⌛ זרימת מכירה נעצרה: חלון 24 השעות נסגר · ${local(st.phone)} · ${kind} לא נשלח (אין תבניות בזרימה)`);
    await deps.log({ action: 'זרימת מכירה: חלון 24ש נסגר, לא נשלח', phone: st.phone, detail: kind });
    return { sent: false, why: 'window-closed' };
  }
  const media = video ? { video } : {};
  if (!leadHoursOpen(now)) { st.pending = { text, kind, due: nextOpen(now), ...media }; return { sent: false, queued: true, due: st.pending.due }; }
  if (!delayed && leadSlowHours(now)) { st.pending = { text, kind, due: now + Math.max(leadDelayMs(deps.rand), st.chat ? chatDelayMs(st.phone, kind) : 0), delayed: true, ...media }; return { sent: false, queued: true, delayed: true, due: st.pending.due }; }
  /* 06/12 sales chat: no reply leaves in the same second; it waits 30–90 s for the pacer */
  if (!delayed && st.chat) { st.pending = { text, kind, due: now + chatDelayMs(st.phone, kind), delayed: true, ...media }; return { sent: false, queued: true, delayed: true, due: st.pending.due }; }
  const r = video ? await deps.sendVideo(st.phone, video, text) : await deps.send(st.phone, text);
  if (!r || !r.ok) { await deps.log({ action: 'זרימת מכירה: שליחה נכשלה', ok: false, phone: st.phone, detail: kind }); return { sent: false, why: 'send-failed' }; }
  st.lastOutAt = now; st.pending = null;
  afterSend(st, kind, deps, now);
  return { sent: true };
}
/* timers that start when a question actually went out */
function afterSend(st, kind, deps, now) {
  const k = String(kind);
  if (st.chat && k === 'video') { st.video = 'sent'; st.videoAt = now; }
  if (st.chat && (k.startsWith('c-') || k.startsWith('price-')) && st.ask) { st.asked = st.asked || {}; st.asked[st.ask] = now; }   /* the question really went out */
  if (kind === 'q1' || kind === 'q2' || (k.startsWith('c-') && !st.nudged[nudgeKey(st)]) || (String(kind).startsWith('price-') && !st.nudged[nudgeKey(st)])) st.nudgeAt = nextOpen(now + nudgeDelayMs(deps.rand));
  else if (String(kind).startsWith('price-') && st.step === 2 && st.nudged[nudgeKey(st)]) st.fallbackAt = nextOpen(now + FALLBACK_AFTER_NUDGE_MIN * 60e3);
  if (kind === 'offer' || kind === 'offer-fallback') { st.offerAt = now; st.follows = 0; st.followAt = nextOpen(now + Math.round((FOLLOW1_MIN_H + deps.rand() * (FOLLOW1_MAX_H - FOLLOW1_MIN_H)) * 3600e3)); }
  if (kind === 'nudge' && st.step === 2) st.fallbackAt = nextOpen(now + FALLBACK_AFTER_NUDGE_MIN * 60e3);
}
const local = p => String(p || '').replace(/^972/, '0');

async function handOff(env, st, why, text, deps, now) {
  st.step = 'human'; st.why = why;
  await deps.slack(`🙋 *ליד מבקש אדם* · ${st.name || ''} ${local(st.phone)} · ${why}${text ? ' · כתב/ה: ' + slackSafe(text) : ''} · https://ishur.io/inbox.html`);
  await deps.log({ action: 'זרימת מכירה: ליד מבקש אדם', phone: st.phone, detail: why });
  const r = await deliver(env, st, MSG.human, 'human', deps, now);
  await putState(env, st);
  return { handled: true, action: 'human', ...r };
}

async function sendOffer(env, st, deps, now, { fallback = false } = {}) {
  let proof = 0; if (deps.proofCount) { try { proof = Number(await deps.proofCount()) || 0; } catch {} }
  const o = buildOffer(st, { fallback, now, proof });
  if (!o.ok) return handOff(env, st, o.why === 'over-900' ? 'מעל 900 מוזמנים — הצעה אישית' : o.why === 'no-guests' ? 'לא ידועה כמות מוזמנים' : o.why === 'no-bundle' || o.why === 'over-cap' ? 'דיילות בלי מבצע מתאים (מעל ₪1,990) — הצעה ידנית' : 'תמחור נכשל: ' + o.why, '', deps, now);
  const prevStep = st.step;
  st.step = 'done'; st.quote = { bundle: o.quote.bundle || '', plan: o.quote.plan, records: o.quote.records, hostesses: o.quote.hostesses, design: o.quote.design, sum: o.quote.sum, fallback };
  st.link = o.link;
  const r = await deliver(env, st, o.text, fallback ? 'offer-fallback' : 'offer', deps, now);
  if (r.why === 'human-note') { if (st.step === 'paused') st.pausedFrom = prevStep; await putState(env, st); return { handled: true, action: 'human-note', ...r }; }
  if (r.sent || r.queued) {
    await deps.markQuoted(st.phone, o.quote, o.link, { fallback });
    await deps.slack(`💬 *הצעה נשלחה בזרימה* · ${st.name || ''} ${local(st.phone)} · ${o.quote.description} · ₪${o.quote.sum}${fallback ? ' · ברירת מחדל (לא ענו)' : ''}${r.queued && !(st.chat && r.delayed) ? ' · תצא ב-10:00' : ''}`);
    await deps.log({ action: fallback ? 'זרימת מכירה: הצעת ברירת מחדל' : 'זרימת מכירה: הצעה נשלחה', phone: st.phone, detail: `${o.quote.description} · ₪${o.quote.sum}` });
  }
  await putState(env, st);
  return { handled: true, action: fallback ? 'offer-fallback' : 'offer', quote: o.quote, link: o.link, ...r };
}

/* ── 06/12 sales chat (cfg sales_chat, default off) ──────────────────────────
   The same qualification as a conversation: ONE prepared question per message,
   a rep's voice, no list and no buttons, then the explainer video, then the
   same offer (sendOffer, pricing untouched). Still NOT AI: every text below is
   written in advance; the variant is picked from the phone number, so a lead
   always gets the same wording and a test can pin it.
   Order: guests (only if unknown) → when and where → calls → hostess → design
   → video → offer. Every inbound runs the parsers; what is already known is
   not asked. A question that went out and got an answer we cannot read is not
   asked again: the flow goes on with the default (unanswered = no).
   The mode is fixed on the state when the lead starts (st.chat). Docs:
   docs/SALES-CHAT-2026-12-06.md */
export function sfChatEnabled(env) {
  const v = env && env.__cfg && env.__cfg.sales_chat;
  if (v !== undefined) return v === 'on';
  return String((env && env.SALES_CHAT) || '') === 'on';
}
/* ALL the chat wording lives here (Richard reads and edits it in one place).
   Rules: plural address, at most one emoji per message (questions carry none,
   so an opening line + a question never has two), no list, no price. */
export const MSG_CHAT = {
  /* the opening line, before the first question. o = { mt: 'מזל טוב! ' | '', what: 'חתונה', n: 700 } */
  ack: {
    /* the occasion and/or the number are known, 300 guests or more */
    big: [
      o => `היי, ${o.mt}${o.what} של ${o.n} מוזמנים, זה הרבה אישורי הגעה לאסוף. בדיוק בזה אנחנו עוזרים.`,
      o => `היי 🙂 ${o.mt}${o.what} של ${o.n} מוזמנים, יש אחרי מי לעקוב. נשמח לעשות את זה בשבילכם.`,
      o => `היי, ${o.mt}${o.what} של ${o.n} מוזמנים זה אירוע גדול. נשמח להוריד מכם את אישורי ההגעה.`,
    ],
    /* fewer than 300 guests */
    small: [
      o => `היי, ${o.mt}${o.what} של ${o.n} מוזמנים, נשמח לעזור לכם עם אישורי ההגעה.`,
      o => `היי 🙂 ${o.mt}${o.what} של ${o.n} מוזמנים, איזה יופי. נשמח לעזור.`,
      o => `היי, ${o.mt}רשמתי: ${o.what}, ${o.n} מוזמנים. נשמח לקחת מכם את אישורי ההגעה.`,
    ],
    /* the occasion is known, the number is not */
    occ: [
      o => `היי, ${o.mt}נשמח לעזור לכם עם אישורי ההגעה ל${o.what}.`,
      o => `היי 🙂 ${o.mt}${o.what}, איזה יופי. נשמח לעזור.`,
      o => `היי, ${o.mt}נשמח ללוות אתכם עד ה${o.what}.`,
    ],
    /* nothing known yet (a Meta-form lead who wrote "היי") */
    plain: [
      () => 'היי, נשמח לעזור לכם עם אישורי ההגעה לאירוע.',
      () => 'היי 🙂 תודה שכתבתם. נשמח לעזור.',
      () => 'היי, טוב שכתבתם. נשמח לעזור עם האירוע.',
    ],
  },
  guests: ['כמה מוזמנים יהיו בערך?', 'על כמה מוזמנים מדובר, בערך?', 'כמה אורחים אתם מזמינים, פחות או יותר?'],
  when: ['מתי האירוע, ואיפה הוא יהיה?', 'מתי זה יוצא, ובאיזו עיר?', 'יש כבר תאריך ומקום?'],
  /* [connecting words, the question]. The connecting words are left out when the question
     is the first one of the conversation (right after the opening line). */
  calls: [
    ['תודה!', 'חוץ מההזמנות והתזכורות בוואטסאפ, יש לנו גם שיחות טלפון: נציגה שלנו מתקשרת למי שלא ענה להודעה ושואלת אם הוא מגיע. תרצו שנוסיף את זה?'],
    ['מעולה.', 'שאלה לגבי שיחות טלפון: למי שלא עונה בוואטסאפ, נציגה שלנו יכולה להתקשר ולשאול אם הוא מגיע. תרצו גם את זה?'],
    ['אוקיי.', 'תמיד יש אורחים שלא עונים להודעות. נציגה שלנו יכולה להתקשר אליהם ולסגור איתם הגעה בטלפון. להוסיף לכם שיחות?'],
  ],
  hostess: [
    ['ולגבי יום האירוע עצמו:', 'תרצו דיילת שלנו בקבלת הפנים, שתקבל את האורחים ותכוון אותם לשולחנות?'],
    ['עוד דבר:', 'יש לנו דיילות שמגיעות לאירוע, מקבלות את האורחים בכניסה ומושיבות אותם. תרצו דיילת?'],
    ['', 'לגבי קבלת הפנים באירוע: אפשר להוסיף דיילת שלנו, שתעזור לאורחים למצוא את השולחן שלהם. תרצו?'],
  ],
  design: [
    ['ודבר אחרון:', 'יש לכם כבר הזמנה מעוצבת, או שתרצו שנעצב לכם אחת?'],
    ['כמעט סיימנו.', 'ההזמנה עצמה כבר מוכנה אצלכם, או שתרצו שנעצב לכם?'],
    ['שאלה אחרונה:', 'יש לכם הזמנה מוכנה לשליחה, או שנעצב לכם אחת?'],
  ],
  /* the caption of the explainer video; the offer follows it */
  video: [
    'תודה! מכינה לכם את ההצעה. בינתיים, קצת עלינו בסרטון של פחות מדקה.',
    'מעולה, יש לי את כל מה שצריך. לפני ההצעה, קצת עלינו: סרטון של פחות מדקה.',
    'תודה 🙂 שולחת לכם קצת עלינו, סרטון של פחות מדקה, וההצעה מגיעה מיד אחריו.',
  ],
  /* one reminder per question (only with sales_followups on) */
  nudge: ['היי, רק מוודאת שההודעה הקודמת שלי הגיעה 🙂', 'עדיין כאן אם נוח לכם להמשיך. חסר לי רק הפרט הזה כדי לשלוח לכם הצעה.'],
  /* after a price answer the lead asked for: back to the open question, short */
  back: {
    guests: 'וכמה מוזמנים יהיו בערך?',
    when: 'ומתי ואיפה האירוע?',
    calls: 'אז מה אומרים, להוסיף שיחות למי שלא עונה בוואטסאפ?',
    hostess: 'ומה לגבי דיילת בקבלת הפנים?',
    design: 'ויש לכם הזמנה מוכנה, או שנעצב לכם אחת?',
  },
};
export const CHAT_ORDER = ['guests', 'when', 'calls', 'hostess', 'design'];
export const CHAT_BIG = 300;
export const CHAT_DELAY_MIN_S = 30, CHAT_DELAY_MAX_S = 90;
const OCC_CHAT = { wedding: 'חתונה', hina: 'חינה', bar: 'בר מצווה', bat: 'בת מצווה', brit: 'ברית', brita: 'בריתה', bday: 'יום הולדת', chalaka: 'חלאקה', chala: 'הפרשת חלה', biz: 'אירוע עסקי' };
const MAZAL = new Set(['wedding', 'hina', 'bar', 'bat', 'brit', 'brita', 'bday', 'chalaka']);
const SALT = { guests: 1, when: 2, calls: 3, hostess: 4, design: 5, video: 6, nudge: 7, ack: 8 };
const digitSum = p => String(p || '').replace(/\D/g, '').split('').reduce((a, d) => a + +d, 0);
/* the variant for this phone and step: fixed, never random */
export function chatPick(list, phone, key) { return list[(digitSum(phone) + (SALT[key] || 0)) % list.length]; }
/* 30–90 s, fixed per phone and message kind; the pacer sends at its next beat after that */
export function chatDelayMs(phone, kind) { return (CHAT_DELAY_MIN_S + (digitSum(phone) * 7 + String(kind || '').length * 13) % (CHAT_DELAY_MAX_S - CHAT_DELAY_MIN_S + 1)) * 1000; }
/* the question text for this phone; first = right after the opening line, without the connecting words */
export function chatQ(q, phone, first = false) {
  const v = chatPick(MSG_CHAT[q], phone, q);
  return Array.isArray(v) ? (first || !v[0] ? v[1] : v[0] + ' ' + v[1]) : v;
}
export function chatAck(st) {
  const n = saneGuests(st.guests), occ = OCC_CHAT[st.occasion] ? st.occasion : '';
  const o = { mt: MAZAL.has(occ) ? 'מזל טוב! ' : '', what: OCC_CHAT[occ] || 'אירוע', n };
  const group = n ? (n >= CHAT_BIG ? 'big' : 'small') : occ ? 'occ' : 'plain';
  return chatPick(MSG_CHAT.ack[group], st.phone, 'ack')(o);
}
/* the video source Richard stores in KV cfg:sales_video: an https link to the mp4, or a Meta media id.
   Raw text or the cfg record shape {"value": "..."}; anything else → '' (the step is skipped) */
export function videoSource(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (s[0] === '{' || s[0] === '"') { try { const j = JSON.parse(s); s = String(j && typeof j === 'object' ? (j.value == null ? '' : j.value) : j).trim(); } catch { return ''; } }
  return /^https:\/\/[^\s"'<>]+$/i.test(s) || /^\d{5,}$/.test(s) ? s : '';
}

const MONTH_NAMES = MONTHS.map(m => m[0]).join('|');
const MONTH_WORD = new RegExp(`(?:^|[^א-ת])(?:ב|ל|מ)?(?:${MONTH_NAMES})(?![א-ת])`);
const DAY_OF_MONTH = new RegExp(`(?<!\\d)\\d{1,2}\\s*(?:ב|ל)?\\s*(?:${MONTH_NAMES})`, 'g');
/* a guest count in free chat text: "20 באוגוסט", "3 שיחות", "2 דיילות" are not one */
export function chatGuests(text) {
  return parseGuests(String(text || '').replace(DAY_OF_MONTH, ' ').replace(/\d+\s*(?:שיחות|סבבים|סבבי|דיילות)/g, ' '));
}
const CHAT_SPLIT = /[\n,.;!]+|\s+(?=ו(?:בלי|ללא|עם|לא|כן|גם|דייל|שיח))/;
const DESIGN_KW = /עיצוב|לעצב|תעצבו|נעצב|הזמנה/;
const DESIGN_SAID = /עיצוב|לעצב|תעצבו|נעצב|הזמנה\s*מוכנה|יש\s*(?:לנו\s*)?(?:כבר\s*)?הזמנה|אין\s*(?:לנו\s*)?(?:עדיין\s*)?הזמנה/;
const CHAT_YES = /(?:^|\s)(?:אוקיי|אוקי|טוב|מעולה|סגור|אפשר|כדאי|מתאים|רלוונטי|תוסיפו|להוסיף)(?=\s|$|[.!,])|למה\s*לא/;
const hasYesNo = c => { let y = false, n = false; for (const w0 of words(c)) { const w = w0.toLowerCase(); if (NO.has(w) || NO.has(unPrefix(w))) n = true; else if (YES.has(w) || YES.has(unPrefix(w))) y = true; } return y && n; };
/* calls / hostess said in so many words, anywhere in the text. A yes or a no counts
   only next to its own keyword ("בלי שיחות", "רוצים דיילת"), never by position. */
/* "למי שלא ענה" is our own question echoed back, not a no; "אין בעיה" / "למה לא" are a yes */
const chatNorm = t => String(t || '').replace(/(?:ל)?מי\s*ש?לא\s*(?:ענ|עונ)\S*|שלא\s*(?:ענ|עונ)\S*/g, ' ').replace(/אין\s*(?:שום\s*)?בעיה|בלי\s*בעיה|למה\s*לא/g, ' כן ');
export function chatTopics(text) {
  const out = { calls: null, host: null };
  let last = null;
  for (const c of chatNorm(text).split(CHAT_SPLIT).map(s => s.trim()).filter(Boolean)) {
    const isC = CALLS_KW.test(c), isH = HOST_KW.test(c);
    if (!isC && !isH) { last = null; continue; }
    if (isC && isH && hasYesNo(c)) { last = null; continue; }   /* "שיחות כן דיילת לא" in one breath: ask */
    let p = polarity(c);
    if (p === null && /(?:^|\s)ו?(?:עם|כולל|פלוס)(?=\s)/.test(c)) p = true;
    if (p === null && /ללא/.test(c)) p = false;
    if (p === null && /^ו/.test(c) && last !== null) p = last;
    if (p === null) continue;                                   /* named, not decided */
    last = p;
    if (isC) out.calls = p ? (roundsIn(c) || 1) : 0;
    if (isH) out.host = p;
  }
  return out;
}
/* yes / no to the question that went out: the words of the text that are not about another subject */
function bareAnswer(text, otherKw) {
  const bare = chatNorm(text).split(CHAT_SPLIT).map(s => s.trim()).filter(c => c && !otherKw.test(c) && !DESIGN_KW.test(c)).join(' , ');
  let p = polarity(bare);
  if (p === null && CHAT_YES.test(bare)) p = true;
  return { p, bare };
}
/* Every inbound: write what the text tells us into the state. `asked` = the question
   that actually went out and is waiting ('' when none). → how many things were learned */
export function chatAbsorb(st, text, now, asked = '', { factsOnly = false } = {}) {
  const t = String(text || '');
  const a = st.answers = st.answers || { calls_rounds: 0, hostess: false, date: '', month: 0, city: '' };
  st.known = st.known || {}; st.explicit = st.explicit || {};
  let got = 0;
  if (!st.occasion) { const o = parseOccasion(t); if (o) { st.occasion = o; got++; } }
  const g = chatGuests(t);
  if (g && (!st.guests || /\d{2,4}\s*(?:מוזמנים|אורחים|איש|אנשים|רשומות)/.test(t))) { if (st.guests !== g) got++; st.guests = g; }
  const d = parseDate(t, now), city = parseCity(t);
  const month = d.date ? d.month : (d.month && MONTH_WORD.test(t) ? d.month : 0);
  if (d.date) { a.date = d.date; a.month = d.month; }
  else if (month && !a.date) a.month = month;
  if (city) a.city = city;
  if (d.date || month || city) { st.known.when = true; got++; }
  if (factsOnly) return got;
  const tp = chatTopics(t);
  let calls = tp.calls, host = tp.host;
  if (asked === 'calls' && calls === null) {
    const { p, bare } = bareAnswer(t, HOST_KW); const r = roundsIn(bare);
    if (p === false) calls = 0; else if (p === true) calls = r || 1; else if (r) calls = r;
  }
  if (asked === 'hostess' && host === null) { const { p } = bareAnswer(t, CALLS_KW); if (p !== null) host = p; }
  if (calls !== null) { a.calls_rounds = calls; st.known.calls = true; st.explicit.calls = true; got++; }
  if (host !== null) { a.hostess = host; st.known.hostess = true; st.explicit.hostess = true; got++; }
  if (asked === 'design' || DESIGN_SAID.test(t)) {
    const dz = parseDesign(t);
    if (dz.known) { st.design = dz.design; st.known.design = true; got++; }
  }
  return got;
}
const chatKnown = (st, q) => (q === 'guests' ? !!saneGuests(st.guests) : !!(st.known && st.known[q]));
/* the next thing to ask: still unknown, and not already asked once */
export function chatNextAsk(st) { return CHAT_ORDER.find(q => !chatKnown(st, q) && !(st.asked && st.asked[q])) || ''; }
/* "לא מעוניינים" / "לא רלוונטי" right after a yes/no question is the answer to it, not an opt-out */
const HARD_OPTOUT = /(?:^|\s)(?:הסר|הסירו|תסירו|הסרה|stop)(?:\s|$|[.!])|תפסיקו|סגרנו\s*עם/i;
function chatSoftNo(st, text) {
  const q = st && st.chat && st.asked && st.asked[st.ask] ? st.ask : '';
  return (q === 'calls' || q === 'hostess' || q === 'design') && /לא\s*רלוונטי|לא\s*מעוניינ/.test(text) && !HARD_OPTOUT.test(text);
}
const chatLive = st => !!st && !!st.chat && (st.step === 1 || st.step === 2 || st.step === 'video');
const nudgeKey = st => (st.chat ? st.ask : st.step);

async function chatAsk(env, st, deps, now, lead = '') {
  const q = chatNextAsk(st);
  if (!q) return chatFinish(env, st, deps, now);
  st.ask = q; st.step = q === 'design' ? 2 : 1;
  const r = await deliver(env, st, (lead ? lead + '\n' : '') + chatQ(q, st.phone, !!lead), 'c-' + q, deps, now);
  await putState(env, st);
  return { handled: true, action: 'c-' + q, ...r };
}
/* everything asked: the video once (when cfg:sales_video is set), then the offer */
async function chatFinish(env, st, deps, now) {
  /* the caption says the offer follows: no video when the answers end with a person instead (over 900, no number, no bundle) */
  if (!st.video && !buildOffer(st, { now }).ok) st.video = 'none';
  if (!st.video) {
    let src = ''; if (deps.videoSrc && deps.sendVideo) { try { src = videoSource(await deps.videoSrc()); } catch {} }
    if (src) {
      st.video = 'queued'; st.step = 'video';
      const r = await deliver(env, st, chatPick(MSG_CHAT.video, st.phone, 'video'), 'video', deps, now, { video: src });
      if (r.sent || r.queued || r.why === 'human-note' || r.why === 'window-closed') { await putState(env, st); return { handled: true, action: 'video', ...r }; }
      st.video = 'failed';                                      /* the send failed: the offer goes out without it */
    } else st.video = 'none';
  }
  return sendOffer(env, st, deps, now);
}
async function chatStart(env, st, ctx, text, deps, now) {
  st.chat = true; st.asked = {}; st.known = {};
  if (st.guests && !chatGuests(text)) st.guests = saneGuests(ctx.guests);   /* "20 באוגוסט" is a date */
  const pq0 = priceQuestion(text);
  chatAbsorb(st, text, now, '', { factsOnly: !!pq0 });
  await deps.log({ action: 'זרימת מכירה התחילה', phone: st.phone, detail: `${st.occasion || '?'} · ${st.guests || '?'} · ${st.src} · שיחה` });
  return chatAsk(env, st, deps, now, pq0 ? MSG.priceFirst : chatAck(st));
}
async function chatReply(env, st, text, deps, now) {
  const pq = priceQuestion(text);
  const asked = st.ask && st.asked && st.asked[st.ask] ? st.ask : '';
  const got = chatAbsorb(st, text, now, pq ? '' : asked, { factsOnly: !!pq });
  if (st.step === 'video') {                                    /* the video is on its way; the offer follows it */
    if (st.pending) { await putState(env, st); return { handled: true, action: 'wait-video' }; }
    return chatFinish(env, st, deps, now);
  }
  if (pq) {   /* the lead asked a price: that one number (existing rule), then the open question, short */
    const q = asked || chatNextAsk(st);
    if (!q) return chatFinish(env, st, deps, now);
    st.ask = q; st.step = q === 'design' ? 2 : 1;
    const r = await deliver(env, st, (priceAnswer(pq.kind, st.guests, now) || MSG.priceFirst) + '\n' + MSG_CHAT.back[q], 'price-' + pq.kind, deps, now);
    await putState(env, st);
    return { handled: true, action: 'price-answer', kind: pq.kind, ...r };
  }
  if (!got && /\?/.test(text)) return handOff(env, st, 'שאלה שהזרימה לא הבינה', text, deps, now);
  if (!got && asked) await deps.log({ action: 'זרימת מכירה (שיחה): תשובה לא הובנה, ממשיכים בלי לשאול שוב', phone: st.phone, detail: asked });
  return chatAsk(env, st, deps, now);
}

/* deps: { send(phone,text)→{ok}, slack(text), log(obj), markQuoted(phone,quote,link,opts), rand(), now() } */
function fill(deps = {}) {
  return { send: deps.send || (async () => ({ ok: false })), slack: deps.slack || (async () => {}), log: deps.log || (async () => {}),
    markQuoted: deps.markQuoted || (async () => {}), rand: deps.rand || Math.random, now: deps.now || Date.now, isClient: deps.isClient || (async () => false), humanNotes: deps.humanNotes || null, proofCount: deps.proofCount || null,
    videoSrc: deps.videoSrc || null, sendVideo: deps.sendVideo || null };
}

/* One inbound on 4499 from a phone the caller already ruled a lead (not a
   client, not a guest). ctx: { phone, text, name, isNewLead, isMetaLead, occasion, guests }
   → { handled } — handled:true means the normal path must not answer. */
export async function salesInbound(env, ctx, depsIn) {
  if (!sfEnabled(env) || !env.RATE) return { handled: false, why: 'off' };
  const deps = fill(depsIn), now = deps.now();
  const phone = String(ctx.phone || ''), text = String(ctx.text || '').trim();
  if (!phone || !text) return { handled: false, why: 'empty' };
  if (ctx.isClient) return { handled: false, why: 'client' };
  let st = await getState(env, phone);
  if (st && (st.step === 'human' || st.step === 'stopped' || st.step === 'paused')) return { handled: false, why: 'flow-' + st.step };

  /* prompt-injection guard: the text is data. A steering attempt → one neutral
     reply + Slack; sf:/sfseen: untouched. A "yes" to the neutral reply → Richard. */
  const inj = injectionCheck(text);
  if (inj) {
    await env.RATE.put(SF_INJ + phone, String(now), { expirationTtl: 86400 });
    await deps.slack(`🛡️ זרימת מכירה: הודעה חשודה (ניסיון להכווין את הבוט) · ${local(phone)} · ${slackSafe(text)} · לא בוצע דבר`);
    await deps.log({ action: 'זרימת מכירה: הודעה חשודה, תשובה ניטרלית', phone, detail: inj });
    let r = { sent: false, why: 'closed-hours' };
    if (leadHoursOpen(now)) { const s0 = await deps.send(phone, MSG.neutral); r = { sent: !!(s0 && s0.ok) }; }
    return { handled: true, action: 'neutral', ...r };
  }
  if (await env.RATE.get(SF_INJ + phone)) {
    await env.RATE.delete(SF_INJ + phone);
    if (polarity(text) === true || wantsHuman(text)) {
      if (st) { st.lastInAt = now; return handOff(env, st, 'אחרי הודעה חשודה: ביקש שריצארד יחזור', text, deps, now); }
      await deps.slack(`🙋 *ליד מבקש אדם* · ${local(phone)} · אחרי הודעה חשודה ביקש שריצארד יחזור · https://ishur.io/inbox.html`);
      if (leadHoursOpen(now)) await deps.send(phone, MSG.human);
      return { handled: true, action: 'human' };
    }
  }

  if (!st) {
    if (await env.RATE.get(SF_SEEN + phone)) return { handled: false, why: 'seen' };
    const trig = triggerMatch(text);
    if (!(ctx.isNewLead && trig) && !ctx.isMetaLead) return { handled: false, why: 'no-trigger' };
    if (optOut(text)) return { handled: false, why: 'optout' };
    await env.RATE.put(SF_SEEN + phone, new Date(now).toISOString(), { expirationTtl: 180 * 86400 });
    st = { phone, name: sanitizeName(ctx.name), occasion: (trig && trig.occasion) || (OCC_SAY[ctx.occasion] || ctx.occasion === 'other' ? ctx.occasion : ''), guests: (trig && trig.guests) || saneGuests(ctx.guests),
      step: 1, answers: null, design: false, startedAt: now, lastInAt: now, lastOutAt: 0, nudged: {}, src: ctx.isMetaLead ? 'meta' : 'whatsapp' };
    if (deps.humanNotes) { try { const h0 = await deps.humanNotes(phone); st.notesSnap = String((h0 && h0.notes) || ''); st.humanAck = now; } catch {} }
    if (wantsHuman(text)) return handOff(env, st, 'ביקש אדם בהודעה הראשונה', text, deps, now);
    if (sfChatEnabled(env)) return chatStart(env, st, ctx, text, deps, now);
    const pq0 = priceQuestion(text);
    const r = await deliver(env, st, (pq0 ? MSG.priceFirst + '\n' : '') + MSG.q1(st.occasion, !st.guests), 'q1', deps, now);
    await putState(env, st);
    await deps.log({ action: 'זרימת מכירה התחילה', phone, detail: `${st.occasion || '?'} · ${st.guests || '?'} · ${st.src}` });
    return { handled: true, action: 'q1', ...r };
  }

  /* after the offer: "בשיחה" / "נציג" / "תתקשרו" is the phone option of the closing → a person */
  if (st.step === 'done' && !st.followStop) { st.followStop = true; st.followAt = 0; st.lastInAt = now; await putState(env, st); }
  if (st.step === 'done' && (wantsHuman(text) || /שיחה|תתקשר|להתקשר|טלפונ/.test(text)) && !optOut(text)) { st.lastInAt = now; return handOff(env, st, 'ביקש להזמין בשיחה טלפונית אחרי ההצעה', text, deps, now); }
  if (st.step === 'done' || st.step === 'human' || st.step === 'stopped' || st.step === 'paused') return { handled: false, why: 'flow-' + st.step };
  /* a conversation that began under sales_chat does not go on once the switch is off */
  if (st.chat && !sfChatEnabled(env)) return { handled: false, why: 'chat-off' };
  st.lastInAt = now; st.nudgeAt = 0; st.fallbackAt = 0;
  if (optOut(text) && !chatSoftNo(st, text)) {
    st.step = 'stopped'; st.why = 'optout'; await putState(env, st);
    await deps.slack(`🛑 זרימת מכירה נעצרה (הסרה/לא רלוונטי) · ${local(phone)} · ${slackSafe(text).slice(0, 120)}`);
    return { handled: false, action: 'optout' };
  }
  if (wantsHuman(text)) return handOff(env, st, 'ביקש נציג / את ריצארד', text, deps, now);
  if (st.chat) return chatReply(env, st, text, deps, now);

  /* a price question mid-flow: that one number now, then the flow goes on */
  const pq = priceQuestion(text);
  if (pq) {
    const g = parseGuests(text); if (g && !st.guests) st.guests = g;
    const ans = priceAnswer(pq.kind, st.guests, now);
    const tail = st.step === 1 ? MSG.backToQ1 : MSG.q2;
    const msg = ans ? ans + '\n' + tail : MSG.priceFirst + '\n' + tail;
    const r = await deliver(env, st, msg, 'price-' + pq.kind, deps, now);
    await putState(env, st);
    return { handled: true, action: 'price-answer', kind: pq.kind, ...r };
  }

  if (st.step === 1) {
    const a = parseAnswers(text, now);
    if (!a.signals && !a.guests) return handOff(env, st, 'תשובה שהזרימה לא הבינה', text, deps, now);
    const prev = st.answers || {};
    st.answers = { calls_rounds: a.calls_rounds, hostess: a.hostess || (!a.explicitHostess && !!prev.hostess), date: a.date || prev.date || '', month: a.month, city: a.city || prev.city || '' };
    st.explicit = { hostess: a.explicitHostess, calls: a.explicitCalls };
    if (a.guests) st.guests = a.guests;
    if (!st.occasion) st.occasion = parseOccasion(text);
    st.step = 2;
    const r = await deliver(env, st, MSG.q2, 'q2', deps, now);
    await putState(env, st);
    return { handled: true, action: 'q2', answers: st.answers, ...r };
  }
  if (st.step === 2) {
    const d = parseDesign(text);
    if (!d.known && /\?/.test(text)) return handOff(env, st, 'שאלה שהזרימה לא הבינה', text, deps, now);
    st.design = d.design;
    const g = parseGuests(text); if (g && !st.guests) st.guests = g;
    return sendOffer(env, st, deps, now);
  }
  return { handled: false, why: 'bad-step' };
}

/* Every pacer tick: queued replies whose morning came, nudges, the fallback offer. */
export async function salesTick(env, depsIn) {
  const out = { sent: 0, nudged: 0, fallback: 0, skipped: 0 };
  if (!sfEnabled(env) || !env.RATE) return out;
  const deps = fill(depsIn), now = deps.now();
  const follow = sfFollowupsEnabled(env);
  const page = await env.RATE.list({ prefix: SF_PREFIX, limit: 500 }).catch(() => null);
  for (const k of (page && page.keys) || []) {
    let st = null; try { st = JSON.parse((await env.RATE.get(k.name)) || 'null'); } catch {}
    if (!st || st.step === 'stopped') continue;
    if (st.pending && now >= st.pending.due) {   /* a queued REPLY to an inbound — not a follow-up */
      if (await deps.isClient(st.phone)) { st.step = 'stopped'; st.why = 'became-client'; st.pending = null; await putState(env, st); out.skipped++; continue; }
      const p = st.pending; st.pending = null;
      /* sales_chat switched off meanwhile: a waiting chat question or video is dropped, not sent */
      if (chatLive(st) && !sfChatEnabled(env) && /^(?:c-|video$|price-)/.test(String(p.kind))) { await putState(env, st); out.skipped++; continue; }
      const r = await deliver(env, st, p.text, p.kind, deps, now, { delayed: !!p.delayed || !!st.chat, video: p.video || '' });
      if (r.sent) out.sent++;
      /* the video went out (or its send failed): the offer follows, through the same delay */
      if (st.chat && p.kind === 'video' && st.step === 'video' && (r.sent || r.why === 'send-failed')) {
        if (!r.sent) st.video = 'failed';
        await sendOffer(env, st, deps, now);
        continue;
      }
      await putState(env, st);
      continue;
    }
    if (!follow) continue;
    if (st.step === 'done' && !st.pending && !st.followStop && st.followAt && now >= st.followAt && (st.follows || 0) < 2) {
      const n = (st.follows || 0) + 1;
      st.follows = n; st.followAt = n === 1 ? nextOpen(now + FOLLOW2_AFTER_H * 3600e3) : 0;
      const r = await deliver(env, st, n === 1 ? MSG.follow1 : MSG.follow2, 'follow' + n, deps, now);
      /* status stays quoted whatever happens; a closed window just ends the follow-ups */
      if (st.step === 'stopped' && st.why === 'window-closed') { st.step = 'done'; st.followStop = true; st.followAt = 0; }
      if (r.sent) out.followed = (out.followed || 0) + 1;
      await putState(env, st);
      continue;
    }
    if (st.pending || (st.step !== 1 && st.step !== 2)) continue;
    if (await deps.isClient(st.phone)) { st.step = 'stopped'; st.why = 'became-client'; await putState(env, st); out.skipped++; continue; }
    if (st.chat && !sfChatEnabled(env)) continue;
    if (st.nudgeAt && !st.nudged[nudgeKey(st)] && now >= st.nudgeAt && st.lastOutAt > st.lastInAt - 1) {
      st.nudged[nudgeKey(st)] = now; st.nudgeAt = 0;
      const r = await deliver(env, st, st.chat ? chatPick(MSG_CHAT.nudge, st.phone, 'nudge') : MSG.nudge, 'nudge', deps, now);
      if (r.sent) out.nudged++;
      await putState(env, st);
      continue;
    }
    if (st.step === 2 && st.fallbackAt && now >= st.fallbackAt) {
      st.fallbackAt = 0;
      const r = await sendOffer(env, st, deps, now, { fallback: true });
      if (r.sent) out.fallback++;
    }
  }
  return out;
}

/* Richard resumes a paused lead (lead drawer / POST /api/sales-flow-resume):
   back to the step it was on, human notes up to now acknowledged */
export async function salesResume(env, phone, depsIn) {
  const deps = fill(depsIn), now = deps.now();
  const st = await getState(env, phone);
  if (!st || st.step !== 'paused') return { ok: false, why: st ? 'not-paused' : 'no-flow' };
  st.step = st.pausedFrom || 1; st.humanAck = now; st.why = '';
  if (deps.humanNotes) { try { const h = await deps.humanNotes(phone); st.notesSnap = String((h && h.notes) || ''); applyFacts(st, notesFacts(h, now)); } catch {} }
  if (st.step === 1 || st.step === 2) st.nudgeAt = st.nudged[nudgeKey(st)] ? 0 : nextOpen(now + nudgeDelayMs(deps.rand));
  if (st.step === 2 && st.nudged[nudgeKey(st)]) st.fallbackAt = nextOpen(now + FALLBACK_AFTER_NUDGE_MIN * 60e3);
  await putState(env, st);
  return { ok: true, step: st.step };
}
