/* ============================================================================
   ishur.io · invoices, straight from the worker (Morning / Green Invoice API)
   ----------------------------------------------------------------------------
   Richard (06/09): every paying client gets a tax invoice-receipt with the
   package, the amount, the payment method, and the service terms written on
   it — orderly, part of the system, not a "we told you" afterthought.

   Why here and not in Make: the worker already holds every fact at the second
   the payment lands (name, phone, email, tax id, package, tier, sum, method,
   promo) and already sends the WhatsApp with the link. One place, one journal
   row, no operation spent in Make, no filter to forget.

   Secrets: MORNING_ID + MORNING_SECRET (Morning → הגדרות → API).
   Without them createInvoice() returns {ok:false, why:'not-configured'} and
   the payment path continues exactly as before.
   ========================================================================== */

const API = 'https://api.greeninvoice.co.il/api/v1';
const DOC_INVOICE_RECEIPT = 320;   // חשבונית מס קבלה
const DOC_CREDIT_INVOICE = 330;    // חשבונית זיכוי

/* Grow's free-text payment method → Morning payment type.

   The default is 3 (credit card), not 11 ("other"). Grow is a card
   processor: every payment that reaches us was a card unless it says
   otherwise, and Morning rejects type 11 outright (error 2439, "סוג אמצעי
   תשלום אחר לא תקין") because it wants extra fields we do not have. The
   first real invoice, 06/09, died on exactly that. */
function paymentType(method) {
  const m = String(method || '').toLowerCase();
  if (/bit|ביט|paybox|פייבוקס/.test(m)) return 10;
  if (/העברה|transfer|bank/.test(m)) return 4;
  if (/paypal/.test(m)) return 5;
  if (/מזומן|cash/.test(m)) return 1;
  if (/צ'ק|צק|check|cheque/.test(m)) return 2;
  return 3;
}

/* The terms, as they appear on the document. A digest of terms.html, in the
   order a client would ask about them. Section numbers match the site. */
/* 12/11 Richard: an invoice that includes hostesses carries their terms (terms.html §2א, the binding text) */
export const HOSTESS_TERMS = [
  'דיילות באירוע (תמצית סעיף 2א בתקנון):',
  'א. התפקיד: קבלת פני האורחים בכניסה, סימון הגעה בלוח הבקרה והכוונה לשולחנות. לא כלול כל תפקיד אחר (מלצרות, מתנות, ספקים, ילדים, הפקה).',
  'ב. ביום האירוע לא ניתן להוסיף משימות, שעות או דיילות מעבר למה שהוזמן ושולם מראש.',
  'ג. שעות: הגעה 40 דקות לפני שעת קבלת הפנים שנמסרה, עד החופה.',
  'ד. נסיעות: כלולות באזור המרכז (מבאר שבע עד הרצליה, כולל בית שמש). מחוץ לו תוספת נסיעות, משולמת מראש.',
  'ה. הצוות (דיילת או דייל) נקבע על ידי ishur.io לפי זמינות, ללא התחייבות לאיש צוות מסוים.',
].join('\n');
/* 12/11 Richard: an invoice that includes the invitation design carries its terms (terms.html §2ב) */
export const DESIGN_TERMS = [
  'עיצוב הזמנה (תמצית סעיף 2ב בתקנון):',
  'א. כלול: עיצוב אחד של הזמנה דיגיטלית לוואטסאפ, לפי הבקשה שנשלחה בלוח הבקרה, ושני סבבי תיקונים.',
  'ב. כל סבב תיקונים מעבר לשניים: ₪49 לסבב, לרכישה מלוח הבקרה.',
  'ג. הגרסה נשלחת לאישור בלוח הבקרה. אישור הלקוח סוגר את העבודה, והעיצוב המאושר הופך לתמונת ההזמנה של האירוע.',
  'ד. ההזמנה נמסרת כקובץ דיגיטלי בלבד, ללא הדפסה. נכונות הפרטים שבהזמנה (שמות, תאריך, שעה, מקום) באחריות הלקוח.',
].join('\n');
export const hasDesign = p => !!(p && (p.design || /עיצוב\s*הזמנה/.test(String(p.description || '') + ' ' + String(p.plan || ''))));
export const hasHostess = p => !!(p && (p.hostess || /דייל/.test(String(p.description || '') + ' ' + String(p.plan || ''))));
export function invoiceTerms({ tier, plan } = {}) {
  const cap = tier ? `עד ${tier} הזמנות (מספר טלפון אחד = הזמנה אחת)` : 'לפי החבילה שנרכשה';
  return [
    'תנאי השירות (תמצית; הנוסח המלא והמחייב: ishur.io/terms.html)',
    `1. השירות: איסוף אישורי הגעה בוואטסאפ${plan ? ` · חבילת ${plan}` : ''} · ${cap}. הרחבה או שליחה נוספת בתשלום נפרד.`,
    '2. תשלום וביטול: השירות דיגיטלי ואספקתו מתחילה מיד עם התשלום (פתיחת האירוע ושליחת קישור אישי). לא יינתן החזר לאחר מכן, מכל סיבה, כולל ביטול, דחייה או אי-שימוש. אושר בתיבת ההסכמה ברכישה לפי סעיף 14ג(ד) לחוק הגנת הצרכן.',
    '3. הרשימה: הלקוח אחראי לדיוק השמות, המספרים והכמויות, ולכך שהמספרים נאספו כדין. מספר שגוי או כפול אינו מזכה בהחזר.',
    '4. מועדי שליחה: ההודעות יוצאות בחלון הבוקר, לא בשבת, בשישי עד 15:00. הודעה שיצאה אינה ניתנת לביטול.',
    '5. מגבלות והגבלת אחריות: השירות פועל על גבי תשתיות צד שלישי (WhatsApp/Meta, טלפוניה) שאינן בשליטת ishur.io; אין התחייבות למסירת כל הודעה או למועדה. אי-מסירה חלקית או שיבוש אינם מקנים החזר; ishur.io תפעל לתיקון ולשליחה חוזרת ככל שהפלטפורמה מאפשרת. האחריות מוגבלת לסכום ששולם, ללא נזק עקיף (תקנון סעיף 5).',
    '6. פרטיות: פרטי האירוע והרשימה משמשים לאירוע הזה בלבד ונמחקים עד 90 יום אחריו.',
  ].join('\n');
}

/* 20/10/2026: Morning moved authentication to OAuth2 client-credentials on
   a new host. The old /account/token on api.greeninvoice.co.il now 404s;
   documents/clients still live under API. The API key id/secret from
   app.greeninvoice.co.il/settings/developers/api are the client_id/secret.
   Token is good for 1 hour; we fetch one per invoice, no caching needed. */
const AUTH = 'https://api.morning.co/idp/v1/oauth/token';
export async function token(env) {
  const r = await fetch(AUTH, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: env.MORNING_ID, client_secret: env.MORNING_SECRET }),
  }).catch(() => null);
  if (!r) return null;
  const j = await r.json().catch(() => ({}));
  const t = j.accessToken || j.access_token || j.token;
  return r.ok && t ? t : null;
}

/* → {ok, url, number, id} | {ok:false, why, detail} */
export async function createInvoice(env, p) {
  if (!env.MORNING_ID || !env.MORNING_SECRET) return { ok: false, why: 'not-configured' };
  const sum = Number(String(p.sum || '').replace(/[^\d.]/g, '')) || 0;
  if (!sum) return { ok: false, why: 'no-sum' };
  const t = await token(env);
  if (!t) return { ok: false, why: 'auth-failed' };

  const today = new Date().toISOString().slice(0, 10);
  const phone = String(p.phone || '').replace(/^972/, '0');
  /* 12/11: an add-on invoice names the add-on (e.g. עיצוב הזמנה), not the package line */
  const line = p.description ? String(p.description).slice(0, 160) : [
    'אישורי הגעה בוואטסאפ',
    p.plan ? `חבילת ${p.plan}` : '',
    p.tier ? `עד ${p.tier} הזמנות` : '',
    p.occasion ? `אירוע: ${p.occasion}` : '',
  ].filter(Boolean).join(' · ');

  const doc = {
    type: DOC_INVOICE_RECEIPT,
    lang: 'he',
    currency: 'ILS',
    date: today,
    description: line,
    remarks: invoiceTerms({ tier: p.tier, plan: p.plan }) + (hasHostess(p) ? '\n\n' + HOSTESS_TERMS : '') + (hasDesign(p) ? '\n\n' + DESIGN_TERMS : ''),
    footer: `אסמכתת סליקה (Grow): ${p.ref || ''} · שירות לקוחות בוואטסאפ 055-950-4499 · ishur.io`,
    client: {
      name: String(p.name || 'לקוח ishur.io').slice(0, 100),
      phone,
      emails: p.email ? [String(p.email)] : [],
      ...(p.taxId ? { taxId: String(p.taxId) } : {}),
      country: 'IL',
      add: false,
    },
    income: [{
      description: line,
      quantity: 1,
      price: sum,
      currency: 'ILS',
      vatType: 1,            // the price already includes VAT (what the client paid)
    }],
    payment: [{
      type: paymentType(p.payMethod),
      /* Morning: type 10 (payment app) needs appType — 1 = Bit, 2 = PayBox (error 2438 otherwise) */
      ...(paymentType(p.payMethod) === 10 ? { appType: /paybox|פייבוקס/i.test(String(p.payMethod || '')) ? 2 : 1 } : {}),
      price: sum,
      currency: 'ILS',
      date: today,
    }],
  };
  const r = await fetch(API + '/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
    body: JSON.stringify(doc),
  }).catch(() => null);
  if (!r) return { ok: false, why: 'unreachable' };
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) return { ok: false, why: 'rejected', detail: JSON.stringify(j).slice(0, 300) };
  const url = (j.url && (j.url.he || j.url.origin)) || '';
  return { ok: true, id: String(j.id), number: String(j.number || ''), url };
}

/* 16/12 Richard: the credit invoice of a refund, linked to the document it corrects. The shape Morning accepted on
   16/12/2026 (credit invoice 18 against 1251): type 330, linkedDocumentIds with the ORIGINAL DOCUMENT'S ID (Morning's
   uuid, kept as `id` in invoice:<token>; not its number), one income line with the price including VAT, no payment block.
   Nothing here returns the money: that is done at the clearing company. fetchFn is for the tests.
   → {ok, url, number, id} | {ok:false, why, detail} */
export async function createCreditInvoice(env, p, fetchFn = fetch) {
  if (!env.MORNING_ID || !env.MORNING_SECRET) return { ok: false, why: 'not-configured' };
  const sum = Number(String(p.sum || '').replace(/[^\d.]/g, '')) || 0;
  if (!sum) return { ok: false, why: 'no-sum' };
  if (!/^[0-9a-f-]{36}$/.test(String(p.originalDocId || ''))) return { ok: false, why: 'no-original-document' };
  const a = await fetchFn(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: env.MORNING_ID, client_secret: env.MORNING_SECRET }) }).catch(() => null);
  const aj = a ? await a.json().catch(() => ({})) : {}, t = a && a.ok ? (aj.accessToken || aj.access_token || aj.token) : null;
  if (!t) return { ok: false, why: 'auth-failed' };
  const line = ('זיכוי' + (p.originalNumber ? ' בגין חשבונית ' + p.originalNumber : '') + (p.reason ? ' · ' + p.reason : '')).slice(0, 160);
  const doc = {
    type: DOC_CREDIT_INVOICE, lang: 'he', currency: 'ILS', date: new Date().toISOString().slice(0, 10), description: line,
    footer: 'שירות לקוחות בוואטסאפ 055-950-4499 · ishur.io',
    linkedDocumentIds: [String(p.originalDocId)],
    client: { name: String(p.name || 'לקוח ishur.io').slice(0, 100), phone: String(p.phone || '').replace(/^972/, '0'), emails: p.email ? [String(p.email)] : [], country: 'IL', add: false },
    income: [{ description: line, quantity: 1, price: sum, currency: 'ILS', vatType: 1 }],
  };
  const r = await fetchFn(API + '/documents', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(doc) }).catch(() => null);
  if (!r) return { ok: false, why: 'unreachable' };
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) return { ok: false, why: 'rejected', detail: JSON.stringify(j).slice(0, 300) };
  return { ok: true, id: String(j.id), number: String(j.number || ''), url: (j.url && (j.url.he || j.url.origin)) || '' };
}
