/* ============================================================================
   07/12/2026 Shalev: "שליחת הצעת מחיר" on a lead. Five ready texts (basic / pro / premium / hostesses / all) live in KV
   cfg:quote_texts, editable from the popup ("שמירה כברירת מחדל", switch quote_texts). Only the hostesses text is seeded;
   the other four start empty (no invented prices). The SEND goes through the existing lead send
   (/api/crm/leads/m<itemId>/send: Noa 4499, lead hours 10:00–20:00 and no Shabbat, 24h window, preview then confirm),
   with an optional image ({image: data URL}) uploaded to Meta here.
   POST /api/lead-quote {admin_key, texts:'get'} | {admin_key, texts:'save', key, text}
   ============================================================================ */
import { sendMedia, clientPhoneId, clientToken } from './whatsapp.js';
import { GRAPH } from './inbox-send.js';

export const QUOTE_KEYS = ['basic', 'pro', 'premium', 'hostesses', 'all'];
export const QUOTE_HE = { basic: 'בסיס', pro: 'פרימיום', premium: 'הכל כלול', hostesses: 'דיילות', all: 'הכל' };
export const SEND_KIND_HE = { ...Object.fromEntries(Object.entries(QUOTE_HE).map(([k, v]) => [k, 'הצעת מחיר נשלחה בוואטסאפ: ' + v])), agreement: 'הסכם נשלח בוואטסאפ' };
export const QUOTE_SEED = { hostesses: `היי מה נשמע, שלו מאישורי הגעה😄
מצרפת לך את ההצעת מחיר עבור אישורי הגעה + סידורי הושבה+ 2 דיילות ביום האירוע

החבילה כוללת:
✅שליחת הזמנה
✅2 תזכורות למי שלא ענה
✅דף מעקב 24/7
✅תזכורת יום לפני האירוע עם קישור לוויז לאורחים
✅3 סבבי שיחות לאורחים שלא ענו
✅הודעת דחייה/ ביטול
✅הודעת תודה יום אחרי האירוע
✅ניהול תקציב האירוע
✅קישור מתנות ביט/ פייבוקס
✅שליחת מספרי שולחנות לאורחים
✅סידורי הושבה
✅ 2 דיילות ביום האירוע

סה״כ: 1990 ש״ח` };

export async function quoteTexts(env) {
  let saved = {}; try { saved = JSON.parse((env.RATE && await env.RATE.get('cfg:quote_texts')) || '{}') || {}; } catch {}
  return Object.fromEntries(QUOTE_KEYS.map(k => [k, typeof saved[k] === 'string' ? saved[k] : (QUOTE_SEED[k] || '')]));
}
/* 07/12 the agreement popup: one text in cfg:agreement_text, empty until saved (no wording is invented) */
export async function handleQuoteTexts(env, b) {
  const clip = v => String(v == null ? '' : v).replace(/\r\n/g, '\n').slice(0, 4000);
  if (b.texts === 'get') return { status: 200, ok: true, texts: await quoteTexts(env), labels: QUOTE_HE, agreement: (env.RATE && await env.RATE.get('cfg:agreement_text')) || '', terms_url: 'https://ishur.io/terms.html' };
  if (b.texts === 'save') {
    const key = String(b.key || '');
    if (key === 'agreement') { await env.RATE.put('cfg:agreement_text', clip(b.text)); return { status: 200, ok: true }; }
    if (!QUOTE_KEYS.includes(key)) return { status: 400, ok: false, why: 'bad-key' };
    const cur = await quoteTexts(env); cur[key] = clip(b.text);
    await env.RATE.put('cfg:quote_texts', JSON.stringify(cur));
    return { status: 200, ok: true, texts: cur };
  }
  return { status: 400, ok: false, why: 'bad-request' };
}

/* data:(image/jpeg|png|webp | application/pdf);base64,… up to 4 MB → {bytes, mime} | {error} */
export function parseImage(s) {
  const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ''));
  if (!m) return { error: 'bad-image' };
  const bin = atob(m[2]); if (bin.length > 4 * 1024 * 1024) return { error: 'image-too-big' };
  const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, mime: m[1] };
}
/* upload to Meta (the client number) and send as an image */
export async function sendImageData(env, to, img, caption, ctx, f = fetch) {
  const token = clientToken(env), pid = clientPhoneId(env);
  if (!token || !pid) return { ok: false, error: 'not-configured' };
  const up = new FormData();
  up.append('messaging_product', 'whatsapp'); up.append('type', img.mime);
  const pdf = img.mime === 'application/pdf', name = String(img.name || '').replace(/[^\w.\u0590-\u05FF -]/g, '').slice(0, 80) || (pdf ? 'הסכם.pdf' : 'quote.' + img.mime.split('/')[1]);
  up.append('file', new Blob([img.bytes], { type: img.mime }), name);
  const r = await f(`${GRAPH}/${pid}/media`, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: up }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!j.id) return { ok: false, error: 'upload-failed' };
  return sendMedia(env, to, pdf ? 'document' : 'image', { id: String(j.id), caption, filename: pdf ? name : '' }, 'client', ctx);
}
