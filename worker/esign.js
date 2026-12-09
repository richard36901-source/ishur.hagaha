/* 07/12 Richard: our own digital signature, instead of FillFaster. ishur first; no ishur-only import, so AutoScale
   can reuse it with its own deps and template.
   Flow: an admin creates an agreement (fields from the lead/client, package, add-ons, price, תנאים מיוחדים), edits it,
   copies the link and marks it sent (a person sends it; nothing is messaged from here). The signer opens
   /sign.html?d=<id>.<nonce>, types full name + ת"ז (check digit validated), draws or types a signature, ticks
   "קראתי ואני מסכים להסכם ולתקנון", signs. No code by SMS/WhatsApp (Richard 07/12, like FillFaster).
   Signing = this agreement + the terms version embedded in it (hash + full text as appendix א').
   Evidence (kept in KV, R2 JSON and the PDF's last page): IP, Cloudflare geo (country/city/region/ASN), user agent and
   the device/OS/browser read from it, screen size, timezone, exact server time, the link (which phone it was made for),
   every open, and GPS only if the signer allowed the browser prompt. SHA-256 of the document before and after signing.
   Storage: KV esign:<id> · R2 AUDIT_R2 esign/<id>/v<N>-draft-<ts>.json (+ v<N>-draft.pdf) at every save, and
   esign/<id>/v<N>-signed.{json,html,pdf} at signing. Nothing is deleted.
   A signed agreement is locked. An edit after sending makes a new version with a new link; the old link stops.
   d: { okJson, deny, isAdmin, authorize(request, env, body) → {ok,user}, terms: {hash, updated, text},
        template: default template text, pdf(env, html) → {ok, bytes}, slack(env, text, { oneoff: true }), now(), business: {name, operator}, base } */

export const STATUS_HE = { created: 'נוצר', sent: 'נשלח', opened: 'נפתח', signed: 'נחתם' };
const ID_RE = /^[0-9a-f]{20}$/, NONCE_RE = /^[0-9a-f]{24}$/;
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');
export async function sha256Hex(s) { const b = await crypto.subtle.digest('SHA-256', typeof s === 'string' ? new TextEncoder().encode(s) : s); return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join(''); }
export function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, n = 200) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, n);
export const normPhone = p => { const d = String(p || '').replace(/\D/g, ''); return /^0\d{9}$/.test(d) ? '972' + d.slice(1) : /^972\d{8,9}$/.test(d) ? d : ''; };
const localPhone = p => String(p || '').replace(/^972/, '0').replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
const kvJson = async (env, k) => { try { return JSON.parse((await env.RATE.get(k)) || 'null'); } catch { return null; } };
const num = (v, max = 1e7) => (v === '' || v == null || !Number.isFinite(+v) || +v < 0 || +v > max ? null : Math.round(+v * 100) / 100);

/* Israeli ID: 9 digits (shorter ones padded with zeros), Luhn-style check digit */
export function validIsraeliId(v) {
  const s = String(v || '').replace(/\D/g, '');
  if (!s || s.length > 9) return false;
  const p = s.padStart(9, '0'); if (/^0+$/.test(p)) return false;
  let sum = 0; for (let i = 0; i < 9; i++) { let x = Number(p[i]) * ((i % 2) + 1); if (x > 9) x -= 9; sum += x; }
  return sum % 10 === 0;
}
export const maskId = v => { const s = String(v || '').replace(/\D/g, ''); return s ? '•'.repeat(Math.max(0, s.length - 3)) + s.slice(-3) : ''; };

/* device / OS / browser from the user agent (good enough for evidence; the raw UA is kept beside it) */
export function parseUa(ua) {
  const u = String(ua || '');
  const os = /iPhone|iPad|iPod/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac OS X|Macintosh/.test(u) ? 'macOS' : /Linux/.test(u) ? 'Linux' : '';
  const osv = (u.match(/OS (\d+[_.]\d+)/) || u.match(/Android (\d+(\.\d+)?)/) || u.match(/Windows NT (\d+\.\d+)/) || [])[1] || '';
  const browser = /EdgA?\//.test(u) ? 'Edge' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /CriOS|Chrome\//.test(u) ? 'Chrome' : /FxiOS|Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : '';
  const device = /iPad|Tablet/.test(u) ? 'טאבלט' : /Mobi|iPhone|Android/.test(u) ? 'טלפון נייד' : u ? 'מחשב' : '';
  return { device, os: [os, osv.replace(/_/g, '.')].filter(Boolean).join(' '), browser };
}
export function whereOf(request) {
  const h = k => { try { return String(request.headers.get(k) || ''); } catch { return ''; } };
  const cf = (request && request.cf) || {};
  const ua = h('user-agent').slice(0, 300);
  return { ip: h('cf-connecting-ip'), country: h('cf-ipcountry') || str(cf.country, 4), city: str(cf.city, 60), region: str(cf.region, 60), asn: cf.asn ? String(cf.asn) + (cf.asOrganization ? ' · ' + str(cf.asOrganization, 60) : '') : '', ua, ...parseUa(ua) };
}
/* what the signer's browser reports about itself (all optional, all cut short) */
export function clientFacts(c = {}) {
  const out = { screen: /^\d{2,5}x\d{2,5}$/.test(String(c.screen || '')) ? c.screen : '', tz: /^[A-Za-z_]+(\/[A-Za-z_+-]+){0,2}$/.test(String(c.tz || '')) ? String(c.tz).slice(0, 40) : '', lang: /^[a-zA-Z-]{2,12}$/.test(String(c.lang || '')) ? c.lang : '' };
  const g = c.gps || null;
  if (g && Number.isFinite(+g.lat) && Number.isFinite(+g.lng) && Math.abs(+g.lat) <= 90 && Math.abs(+g.lng) <= 180) out.gps = { lat: Math.round(+g.lat * 1e5) / 1e5, lng: Math.round(+g.lng * 1e5) / 1e5, acc: num(g.acc, 1e6) };
  else out.gps_refused = !!(c && c.gps_refused);
  return out;
}

/* the fields an admin may set; everything else is the system's */
export function cleanInput(b = {}) {
  const f = b.fields || {};
  const fields = { name: str(f.name, 80), phone: normPhone(f.phone), email: str(f.email, 120), event: str(f.event, 60), date: /^\d{4}-\d{2}-\d{2}$/.test(String(f.date || '')) ? f.date : '',
    guests: num(f.guests, 100000), venue: str(f.venue, 120) };
  const p = b.pkg || {};
  const pkg = { plan: ['basic', 'pro', 'premium', ''].includes(p.plan) ? p.plan : '', name: str(p.name, 40), records: num(p.records, 100000),
    items: (Array.isArray(p.items) ? p.items : []).slice(0, 20).map(x => str(x, 160)).filter(Boolean) };
  const addons = (Array.isArray(b.addons) ? b.addons : []).slice(0, 12).map(a => ({ name: str(a && a.name, 80), price: num(a && a.price) })).filter(a => a.name);
  return { fields, pkg, addons, hostesses: Math.min(20, Math.max(0, Math.round(+b.hostesses || 0))), travel_fee: str(b.travel_fee, 120), payment_terms: str(b.payment_terms, 200),
    vat_note: str(b.vat_note, 60) || 'כולל מע"מ', price: num(b.price), special: str(b.special, 4000), template: str(b.template, 30000),
    ...(b.kind === 'influencer' ? { kind: 'influencer', inf: cleanInf(b.inf || {}) } : {}) };
}
/* 09/12 Richard: a second kind of document, the agreement with a content creator ("משפיענים"). Same link, signature and
   evidence; its own template, no client terms appendix. A record without `kind` is a service agreement, as before. */
export const BENEFITS = { discount15: '15% הנחה על חבילת אישורי ההגעה', hostess2for1: '2 דיילות במחיר של דיילת אחת' };
export const INF_DELIVERABLES = ['3 סטוריז בתקופת אישורי ההגעה', 'סרטון אחד לפחות (Reel ו-TikTok), באורך 30 שניות לפחות, על השירות', 'סרטון המלצה קצר (עד דקה) שנשלח ל-ishur לשימוש בפרסום'];
export function cleanInf(i = {}) {
  const int = (v, def, max) => { const n = Math.round(+v); return Number.isFinite(n) && n > 0 && n <= max ? n : def; };
  const dl = (Array.isArray(i.deliverables) ? i.deliverables : []).slice(0, 12).map(x => str(x, 200)).filter(Boolean);
  const bt = str(i.benefit_text, 240);   /* 09/12 Richard: the benefit written out in his own words ("חבילת הכל כלול עד 700 מוזמנים + 2 דיילות, מחיר 1,790 ₪") */
  return { handles: str(i.handles, 120), benefit: i.benefit === 'custom' && bt ? 'custom' : ['discount15', 'hostess2for1', 'choice'].includes(i.benefit) ? i.benefit : 'choice', ...(i.benefit === 'custom' && bt ? { benefit_text: bt } : {}), deliverables: dl.length ? dl : INF_DELIVERABLES.slice(),
    publish_days: int(i.publish_days, 14, 365), keep_months: int(i.keep_months, 12, 120), code: str(i.code, 30), code_pct: int(i.code_pct, 10, 100),
    code_until: /^\d{4}-\d{2}-\d{2}$/.test(String(i.code_until || '')) ? i.code_until : '2027-06-30',   /* Richard's standard 09/12 (he wrote 31.6, a day that does not exist) */ tag: str(i.tag, 40) || '@ishur.io' };
}
export const isInf = rec => !!rec && rec.kind === 'influencer';
export function missing(x) { const m = []; if (!x.fields.name) m.push('name'); if (!x.fields.phone) m.push('phone'); return m; }

/* what is signed: the content, the terms version, the version number. Its hash is "the document before signing". */
export const contentOf = rec => ({ id: rec.id, ver: rec.ver, fields: rec.fields, pkg: rec.pkg, addons: rec.addons, hostesses: rec.hostesses, travel_fee: rec.travel_fee, payment_terms: rec.payment_terms,
  vat_note: rec.vat_note, price: rec.price, special: rec.special, template: rec.template, terms: { hash: rec.terms.hash, updated: rec.terms.updated }, business: rec.business, kind: rec.kind, inf: rec.inf });

const ilTime = iso => { try { return new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }); } catch { return String(iso || ''); } };
const heDate = d => (d ? d.split('-').reverse().join('.') : '');

/* {{field}} values; an empty optional value reads "—" */
export function mergeValues(rec, signed, fill = null) {
  const w = signed || fill || null;   /* fill = what the signer typed, shown in the document before she signs */
  const dash = v => (v === null || v === undefined || v === '' ? '—' : String(v));
  const list = a => (a.length ? a.map(x => '- ' + x).join('\n') : '- —');
  const inf = rec.inf || {}, pick = w && w.choice ? w.choice : inf.benefit;
  const infV = isInf(rec) ? { creator_name: dash(w ? w.name : rec.fields.name), creator_id: w && w.id_no ? w.id_no : '________', creator_phone: dash(localPhone(rec.fields.phone)),
    handles: dash((w && w.handles) || inf.handles), event_type: dash(rec.fields.event || (w && w.event)), event_date: dash(heDate(rec.fields.date || (w && w.date) || '')), event_venue: dash(rec.fields.venue || (w && w.venue)), business: dash((rec.business && (rec.business.operator || rec.business.name)) || 'ishur.io'),
    benefit: inf.benefit === 'custom' ? inf.benefit_text : BENEFITS[pick] || `לבחירת היוצר/ת בעת החתימה: ${BENEFITS.discount15}, או ${BENEFITS.hostess2for1}`, deliverables: list(inf.deliverables || []),
    publish_days: dash(inf.publish_days), keep_months: dash(inf.keep_months), code: inf.code || 'יסופק בהמשך', code_pct: dash(inf.code_pct), code_until: dash(heDate(inf.code_until)), tag: dash(inf.tag) } : {};
  return {
    date_signed: signed ? ilTime(signed.at).split(',')[0] : '—', client_name: dash(signed ? signed.name : rec.fields.name), client_id: signed ? signed.id_no : '________',
    client_phone: dash(localPhone(rec.fields.phone)), event_type: dash(rec.fields.event), event_date: dash(heDate(rec.fields.date)), event_venue: dash(rec.fields.venue),
    records: dash(rec.pkg.records || rec.fields.guests), package_name: dash(rec.pkg.name), package_items: list(rec.pkg.items || []),
    addons: list((rec.addons || []).map(a => a.name + (a.price != null ? ' · ₪' + Number(a.price).toLocaleString('he-IL') : ''))),
    hostesses: dash(rec.hostesses || ''), travel_fee: dash(rec.travel_fee), price: rec.price == null ? '—' : Number(rec.price).toLocaleString('he-IL'), vat_note: rec.vat_note || '',
    payment_terms: dash(rec.payment_terms), special_terms: isInf(rec) ? rec.special || 'אין' : dash(rec.special), terms_version: dash(rec.terms.updated), signature: signed ? '[[SIGNATURE]]' : '________', signed_at: signed ? ilTime(signed.at) : '________',
    ...infV,
  };
}
/* the template with values in, and the conditional sections removed: 3 (hostesses) only with hostesses; 8 (special) only when written */
export function fillTemplate(tpl, rec, signed, fill = null) {
  const v = mergeValues(rec, signed, fill);
  let t = String(tpl || '');
  const drop = (re) => { t = t.replace(re, ''); };
  if (!isInf(rec) && !(rec.hostesses > 0)) drop(/^## \d+\. דיילות[^\n]*\n[\s\S]*?(?=^## |^---)/m);
  if (!rec.special && !isInf(rec)) drop(/^## \d+\. תנאים מיוחדים[^\n]*\n[\s\S]*?(?=^## |^---)/m);
  /* renumber the remaining sections 1..n so a dropped one leaves no gap */
  let n = 0; t = t.replace(/^## \d+\. /gm, () => `## ${++n}. `);
  t = t.replace(/ \(חל רק אם נרכשו דיילות\)/, '');
  return t.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in v ? v[k] : m));
}
/* the small markdown the template uses → HTML (escaped first) */
export function mdHtml(md, sigHtml = '') {
  const inl = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[\[SIGNATURE\]\]/g, sigHtml);
  const out = []; let ul = false;
  for (const line of String(md).split('\n')) {
    const l = line.trimEnd();
    if (/^- /.test(l)) { if (!ul) { out.push('<ul>'); ul = true; } out.push('<li>' + inl(l.slice(2)) + '</li>'); continue; }
    if (ul) { out.push('</ul>'); ul = false; }
    if (/^# /.test(l)) out.push('<h1>' + inl(l.slice(2)) + '</h1>');
    else if (/^## /.test(l)) out.push('<h2>' + inl(l.slice(3)) + '</h2>');
    else if (/^---+$/.test(l)) out.push('<hr>');
    else if (l) out.push('<p>' + inl(l) + '</p>');
  }
  if (ul) out.push('</ul>');
  return out.join('\n');
}

/* the document, one self-contained HTML (also the PDF source) */
export function docHtml(rec, { terms = null, signed = null, template = '', fill = null } = {}) {
  const row = (k, v) => (v || v === 0 ? `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>` : '');
  const sig = signed ? (signed.kind === 'draw' && /^data:image\/png;base64,[A-Za-z0-9+/=]{20,}$/.test(signed.data) ? `<img class="sig" alt="חתימה" src="${signed.data}">` : `<span class="sigt">${esc(signed.data)}</span>`) : '________';
  const body = mdHtml(fillTemplate(rec.template || template, rec, signed, fill), sig);
  const opens = (rec.opened || []).map(o => `${ilTime(o.at)} · ${o.ip || '—'} · ${[o.city, o.country].filter(Boolean).join(', ')} · ${[o.device, o.os, o.browser].filter(Boolean).join(' / ')}`);
  const ev = signed ? `<section class="pg"><h2>עמוד תיעוד חתימה</h2><table>
    ${row('מזהה מסמך', rec.id + ' · גרסה ' + rec.ver)}${row('הקישור נוצר עבור הטלפון', localPhone(rec.fields.phone))}${row('נחתם (שעון השרת)', ilTime(signed.at) + ' · ' + signed.at)}
    ${row('שם מלא שהוקלד', signed.name)}${row('ת"ז', signed.id_no)}${row('אופן החתימה', signed.kind === 'draw' ? 'ציור ביד' : 'הקלדת שם')}${row('השליחה אושרה על ידי', rec.approved ? rec.approved.by + ' · ' + ilTime(rec.approved.at) : '')}${row('אישור', 'סומן: ' + (signed.agreed || 'קראתי ואני מסכים להסכם ולתקנון'))}${row('ההטבה שנבחרה בחתימה', signed.choice ? BENEFITS[signed.choice] : '')}${row('עמודים ברשתות (מילוי החותם)', signed.handles)}${row('פרטי האירוע (מילוי החותם)', [signed.event, heDate(signed.date || ''), signed.venue].filter(Boolean).join(' · '))}
    ${row('כתובת IP', signed.ip)}${row('מיקום לפי הרשת', [signed.city, signed.region, signed.country].filter(Boolean).join(', '))}${row('ספק רשת (ASN)', signed.asn)}
    ${row('מכשיר', [signed.device, signed.os, signed.browser].filter(Boolean).join(' · '))}${row('User agent', signed.ua)}${row('גודל מסך', signed.screen)}${row('אזור זמן בדפדפן', signed.tz)}
    ${row('מיקום GPS', signed.gps ? `${signed.gps.lat}, ${signed.gps.lng} (±${signed.gps.acc == null ? '?' : signed.gps.acc} מ')` : signed.gps_refused ? 'החותם לא אישר שיתוף מיקום' : 'לא נמסר')}
    ${row('SHA-256 של המסמך לפני החתימה', signed.doc_hash)}${isInf(rec) ? '' : row('גרסת התקנון', (rec.terms.updated || '') + ' · SHA-256 ' + rec.terms.hash)}
    ${row('פתיחות הקישור', opens.join(' | '))}</table>
    <p class="note">ה-SHA-256 של המסמך החתום נשמר ברשומת התיעוד ובקובץ JSON שנשמר יחד עם ה-PDF.</p></section>` : '';
  const appx = terms && terms.text && !isInf(rec) ? `<section class="pg"><h2>נספח א': תנאי שימוש ומדיניות פרטיות (עודכן ${esc(terms.updated)})</h2><p class="note">SHA-256: ${esc(terms.hash)}</p><div class="terms">${esc(terms.text).replace(/\n/g, '<br>')}</div></section>` : '';
  return `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>הסכם ${esc(rec.id.slice(0, 8))}</title><style>
body{font-family:Heebo,Arial,sans-serif;color:#111;margin:0;padding:24px;line-height:1.6;font-size:14px}h1{font-size:21px;margin:0 0 6px}h2{font-size:16px;margin:18px 0 6px}ul{margin:4px 0;padding-inline-start:20px}
table{border-collapse:collapse;width:100%}th,td{text-align:right;padding:5px 8px;border-bottom:1px solid #e3e0d6;vertical-align:top;font-size:12px}th{width:32%;color:#555;font-weight:600}
.note{color:#666;font-size:12px}.sig{max-height:80px;vertical-align:middle}.sigt{font-family:cursive;font-size:22px}.terms{font-size:10.5px;color:#333}.pg{page-break-before:always}.meta{color:#777;font-size:11px}
.brand{display:flex;align-items:baseline;justify-content:space-between;gap:12px;background:#0F2E22;color:#F8F4EA;padding:14px 18px;border-radius:8px;margin:0 0 14px;border-bottom:3px solid #C7AE7A;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.brand b{font-family:"Frank Ruhl Libre",Georgia,serif;font-size:24px;letter-spacing:.01em}.brand i{font-style:normal;color:#C7AE7A}.brand span{font-size:12px;color:#E2C98A}
.brand~h1{color:#0F2E22}.brand~h2{color:#0F2E22;border-bottom:1px solid #C7AE7A;padding-bottom:3px}</style></head><body>
${isInf(rec) ? '<div class="brand"><b>ishur<i>.io</i></b><span>אישורי הגעה · שיתופי פעולה</span></div>' : ''}<p class="meta">מסמך ${esc(rec.id)} · גרסה ${esc(rec.ver)}</p>${body}${ev}${appx}</body></html>`;
}

async function r2Put(env, key, body, type) {
  if (!env.AUDIT_R2) return false;
  try { await env.AUDIT_R2.put(key, body, { httpMetadata: { contentType: type } }); return true; } catch { return false; }
}
async function archiveDraft(env, rec, d) {
  const base = `esign/${rec.id}/v${rec.ver}-draft`;
  const json = await r2Put(env, base + '-' + Date.parse(rec.updated_at || rec.created_at) + '.json', JSON.stringify(rec), 'application/json');
  let pdf = false;
  if (d.pdf) { const p = await d.pdf(env, docHtml(rec, { terms: d.terms, template: d.template })).catch(() => null); if (p && p.ok) pdf = await r2Put(env, base + '.pdf', p.bytes, 'application/pdf'); }
  return { json, pdf };
}
const pdfCors = o => (o ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Expose-Headers': 'Content-Disposition', Vary: 'Origin' } : {});
const publicLink = (rec, base) => `${base}/sign.html?d=${rec.id}.${rec.nonce}`;
const summary = rec => ({ id: rec.id, ver: rec.ver, status: rec.status, status_he: STATUS_HE[rec.status] || rec.status, name: rec.fields.name, phone: rec.fields.phone,
  kind: rec.kind || '', event: rec.fields.event, date: rec.fields.date, price: rec.price, pkg: { name: rec.pkg.name, records: rec.pkg.records }, created_at: rec.created_at, sent_at: rec.sent_at || '',
  needs_approval: needsOk(rec), approved_by: (rec.approved && rec.approved.ver === rec.ver && rec.approved.by) || '', opened: (rec.opened || []).length, signed_at: rec.signed ? rec.signed.at : '', id_masked: rec.signed ? maskId(rec.signed.id_no) : '', by: rec.by || '' });

async function listAll(env) {
  const out = []; let cursor;
  for (let i = 0; i < 20; i++) {
    const r = await env.RATE.list({ prefix: 'esign:', cursor, limit: 1000 });
    for (const k of r.keys || []) { if (!ID_RE.test(k.name.slice(6))) continue; const v = await kvJson(env, k.name); if (v) out.push(v); }
    if (r.list_complete || !r.cursor) break; cursor = r.cursor;
  }
  return out.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}
const tplKey = kind => (kind === 'influencer' ? 'cfg:esign_template_influencer' : 'cfg:esign_template');
const tplDefault = (d, kind) => (kind === 'influencer' ? (d.templates && d.templates.influencer) || '' : d.template || '');
export async function currentTemplate(env, d, kind = '') { const t = env.RATE ? await env.RATE.get(tplKey(kind)).catch(() => null) : null; return t || tplDefault(d, kind); }
/* 09/12 Richard: "כל הסכם שהשם שלי כתוב עליו אני צריך לאשר שליחה שלו ידנית". An influencer agreement carries his name, so
   its link does not exist for anyone until an owner, signed in as himself, approves that exact version. The shared admin key
   alone (scripts, Claude) cannot approve. An edit makes a new version and asks for the approval again. */
/* what the signer of an influencer agreement fills herself: the benefit (when it is her choice) and every detail the admin left empty */
export const askOf = rec => (isInf(rec) && !rec.signed ? { choice: rec.inf.benefit === 'choice' ? BENEFITS : null, handles: !rec.inf.handles, event: !rec.fields.event, date: !rec.fields.date, venue: !rec.fields.venue } : null);
export function signerFill(rec, b = {}) {
  const extra = {}, a = askOf(rec); if (!a) return { extra };
  if (a.choice) { if (!Object.keys(BENEFITS).includes(b.choice)) return { error: 'choice-required' }; extra.choice = b.choice; }
  if (a.handles) { const h = str(b.handles, 120); if (h.length < 2) return { error: 'handles-required' }; extra.handles = h; }
  if (a.event) { const v = str(b.event, 60); if (v.length < 2) return { error: 'event-required' }; extra.event = v; }
  if (a.date) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ''))) return { error: 'date-required' }; extra.date = b.date; }
  if (a.venue) { const v = str(b.venue, 120); if (v.length < 2) return { error: 'venue-required' }; extra.venue = v; }
  return { extra };
}
export const needsOk = rec => isInf(rec) && !(rec.approved && rec.approved.ver === rec.ver);
const linkFor = (rec, base) => (needsOk(rec) ? '' : publicLink(rec, base));
const AGREE = rec => (isInf(rec) ? 'קראתי ואני מסכים/ה להסכם' : 'קראתי ואני מסכים להסכם ולתקנון');
const KIND_HE = rec => (isInf(rec) ? 'הסכם משפיענים' : 'הסכם שירות');

/* /api/esign — POST JSON {action, ...} */
export async function handleEsign(request, env, origin, d) {
  if (request.method !== 'POST') return d.deny(405, 'post-only', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const act = String(b.action || ''), now = d.now ? d.now() : new Date(), iso = now.toISOString();
  const base = String(d.base || 'https://ishur.io');

  /* ── the signer's side: needs the link, nothing else ── */
  if (act === 'view' || act === 'sign' || act === 'preview') {
    const [id, nonce] = String(b.d || '').split('.');
    if (!ID_RE.test(id || '') || !NONCE_RE.test(nonce || '')) return d.deny(400, 'bad-link', origin);
    const rec = await kvJson(env, 'esign:' + id);
    if (!rec || rec.nonce !== nonce) return d.deny(404, 'link-expired', origin);   /* a newer version replaced this link */
    if (needsOk(rec)) return d.deny(403, 'not-approved', origin);
    if (act === 'view') {
      if (!rec.signed) {
        rec.opened = (rec.opened || []).concat([{ at: iso, ...whereOf(request), ...clientFacts(b.client || {}) }]).slice(-200);
        if (rec.status === 'sent' || rec.status === 'created') rec.status = 'opened';
        await env.RATE.put('esign:' + id, JSON.stringify(rec));
        /* 09/12 Richard: an alert on every open (Slack). A reload inside 30 seconds from the same address is not a new open. */
        const o = rec.opened[rec.opened.length - 1], prev = rec.opened[rec.opened.length - 2];
        if (d.slack && !(prev && prev.ip === o.ip && Date.parse(o.at) - Date.parse(prev.at) < 30000)) {
          try { if (d.log) await d.log(env, { area: 'הסכמים', action: `${KIND_HE(rec)} נפתח · ${rec.fields.name} · פתיחה ${rec.opened.length}`, ok: true, phone: rec.fields.phone, detail: [o.device, o.os, o.browser, o.city, o.country].filter(Boolean).join(' · ') }); } catch {}
          try { await d.slack(env, `👀 *${KIND_HE(rec)} נפתח* · ${rec.fields.name} · פתיחה ${rec.opened.length} · ${[o.device, o.os, o.browser].filter(Boolean).join(' / ') || '—'} · ${[o.city, o.country].filter(Boolean).join(', ') || '—'} · מסמך ${id.slice(0, 8)}`, { oneoff: true }); } catch {}
        }
      }
      return d.okJson({ ok: true, kind: rec.kind || '', agree: AGREE(rec), ask: askOf(rec), status: rec.status, signed: !!rec.signed, html: docHtml(rec, { terms: d.terms, signed: rec.signed || null, template: d.template }), name: rec.fields.name }, origin);
    }
    if (rec.signed) return d.deny(409, 'already-signed', origin);
    const name = str(b.name, 80);
    if (name.replace(/\s/g, '').length < 4 || !/\s/.test(name)) return d.deny(400, 'full-name-required', origin);
    if (!validIsraeliId(b.id_no)) return d.deny(400, 'bad-id-number', origin);
    if (act === 'preview') {   /* the document with her details in, to read before she signs; nothing is saved */
      const pf = signerFill(rec, b); if (pf.error) return d.deny(400, pf.error, origin);
      return d.okJson({ ok: true, html: docHtml(rec, { terms: d.terms, template: d.template, fill: { name, id_no: String(b.id_no).replace(/\D/g, '').padStart(9, '0'), ...pf.extra } }) }, origin);
    }
    if (b.agree !== true) return d.deny(400, 'agree-required', origin);
    const kind = b.kind === 'draw' ? 'draw' : 'type';
    const data = String(b.signature || '');
    if (kind === 'draw' ? !/^data:image\/png;base64,[A-Za-z0-9+/=]{20,400000}$/.test(data) : str(data, 80).length < 2) return d.deny(400, 'bad-signature', origin);
    const sf = signerFill(rec, b); if (sf.error) return d.deny(400, sf.error, origin);
    const extra = sf.extra;
    const docHash = await sha256Hex(canon(contentOf(rec)));
    rec.signed = { at: iso, kind, data: kind === 'draw' ? data : str(data, 80), name, id_no: String(b.id_no).replace(/\D/g, '').padStart(9, '0'), link_phone: rec.fields.phone,
      ...whereOf(request), ...clientFacts(b.client || {}), doc_hash: docHash, agreed: AGREE(rec), ...extra };
    const html = docHtml(rec, { terms: d.terms, signed: rec.signed, template: d.template });
    rec.signed.signed_hash = await sha256Hex(html);
    rec.status = 'signed'; rec.updated_at = iso;
    const sb = `esign/${id}/v${rec.ver}-signed`;
    const ev = { id, ver: rec.ver, content: contentOf(rec), signed: rec.signed, opened: rec.opened || [], terms: { hash: rec.terms.hash, updated: rec.terms.updated } };
    rec.r2 = { json: (await r2Put(env, sb + '.json', JSON.stringify(ev), 'application/json')) ? sb + '.json' : '', html: (await r2Put(env, sb + '.html', html, 'text/html; charset=utf-8')) ? sb + '.html' : '' };
    if (d.pdf) { const p = await d.pdf(env, html).catch(() => null); if (p && p.ok && await r2Put(env, sb + '.pdf', p.bytes, 'application/pdf')) rec.r2.pdf = sb + '.pdf'; }
    await env.RATE.put('esign:' + id, JSON.stringify(rec));
    try { if (d.log) await d.log(env, { area: 'הסכמים', action: `${KIND_HE(rec)} נחתם · ${name}`, ok: true, phone: rec.fields.phone, detail: 'מסמך ' + id.slice(0, 8) + ' · גרסה ' + rec.ver }); } catch {}
    try { if (d.slack) await d.slack(env, `✍️ *${KIND_HE(rec)} נחתם* · ${name}${extra.choice ? ' · בחרה: ' + BENEFITS[extra.choice] : ''} · מסמך ${id.slice(0, 8)} · גרסה ${rec.ver}`, { oneoff: true }); } catch {}
    return d.okJson({ ok: true, signed: true, at: iso }, origin);
  }

  /* ── the admin's side ── */
  const who = d.authorize ? await d.authorize(request, env, b) : { ok: d.isAdmin(env, b.admin_key), user: '' };
  if (!who || !who.ok) return d.deny((who && who.status) || 403, (who && who.error) || 'bad-admin-key', origin);
  const by = who.user || 'admin';

  if (act === 'list') return d.okJson({ ok: true, items: (await listAll(env)).map(summary) }, origin);
  const tk = b.kind === 'influencer' ? 'influencer' : '';
  if (act === 'template-get') return d.okJson({ ok: true, template: await currentTemplate(env, d, tk), custom: !!(await env.RATE.get(tplKey(tk))), inf_defaults: cleanInf({}), benefits: BENEFITS, terms: { hash: d.terms.hash, updated: d.terms.updated } }, origin);
  if (act === 'template-save') {
    const t = str(b.template, 30000); if (t.length < 50) return d.deny(400, 'template-too-short', origin);
    const old = await currentTemplate(env, d, tk);
    await r2Put(env, `esign/templates/${tk ? tk + '-' : ''}${Date.parse(iso)}.md`, old, 'text/markdown; charset=utf-8');   /* the previous one is kept */
    await env.RATE.put(tplKey(tk), t);
    return d.okJson({ ok: true }, origin);
  }
  const id = String(b.id || '');
  if (act === 'create') {
    const x = cleanInput(b), m = missing(x);
    if (m.length) return d.deny(400, 'missing:' + m.join(','), origin);
    if (!x.template) x.template = await currentTemplate(env, d, x.kind || '');
    const rec = { id: hex(10), ver: 1, nonce: hex(12), status: 'created', ...x, terms: { hash: d.terms.hash, updated: d.terms.updated }, business: d.business || {}, created_at: iso, updated_at: iso, by, opened: [], versions: [] };
    await env.RATE.put('esign:' + rec.id, JSON.stringify(rec));
    const saved = await archiveDraft(env, rec, d);
    if (needsOk(rec) && d.slack) { try { await d.slack(env, `📝 *הסכם משפיענים מחכה לאישור שלך* · ${rec.fields.name} · נוצר על ידי ${by} · מסמך ${rec.id.slice(0, 8)} · אין קישור עד שתאשר בעמוד ההסכמים`, { oneoff: true }); } catch {} }
    return d.okJson({ ok: true, item: summary(rec), link: linkFor(rec, base), needs_approval: needsOk(rec), saved }, origin);
  }
  if (!ID_RE.test(id)) return d.deny(400, 'bad-id', origin);
  const rec = await kvJson(env, 'esign:' + id);
  if (!rec) return d.deny(404, 'not-found', origin);
  if (act === 'get') {
    const r = { ...rec }; delete r.nonce;
    return d.okJson({ ok: true, item: summary(rec), record: r, link: linkFor(rec, base), needs_approval: needsOk(rec), html: docHtml(rec, { terms: d.terms, signed: rec.signed || null, template: d.template }) }, origin);
  }
  if (act === 'pdf') {
    const key = (rec.r2 && rec.r2.pdf) || `esign/${id}/v${rec.ver}-draft.pdf`;
    const o = env.AUDIT_R2 ? await env.AUDIT_R2.get(key).catch(() => null) : null;
    if (o) return new Response(o.body, { status: 200, headers: { ...pdfCors(origin), 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="agreement-${id.slice(0, 8)}-v${rec.ver}.pdf"` } });
    if (d.pdf) {   /* not stored yet (no browser binding at save time): make it now and keep it */
      const p = await d.pdf(env, docHtml(rec, { terms: d.terms, signed: rec.signed || null, template: d.template })).catch(() => null);
      if (p && p.ok) { await r2Put(env, key, p.bytes, 'application/pdf'); return new Response(p.bytes, { status: 200, headers: { ...pdfCors(origin), 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="agreement-${id.slice(0, 8)}-v${rec.ver}.pdf"` } }); }
    }
    return d.deny(503, 'pdf-unavailable', origin);
  }
  if (rec.signed) return d.deny(409, 'signed-locked', origin);
  if (act === 'approve') {
    if (!isInf(rec)) return d.deny(400, 'no-approval-needed', origin);
    if (!who.user || !d.isOwner || !(await d.isOwner(env, who.user))) return d.deny(403, 'owner-only', origin);
    rec.approved = { ver: rec.ver, by: who.user, at: iso }; rec.updated_at = iso;
    await env.RATE.put('esign:' + id, JSON.stringify(rec));
    try { if (d.log) await d.log(env, { area: 'הסכמים', action: `שליחת הסכם משפיענים אושרה · ${rec.fields.name}`, ok: true, phone: rec.fields.phone, detail: 'אישר: ' + who.user + ' · גרסה ' + rec.ver }); } catch {}
    return d.okJson({ ok: true, item: summary(rec), link: linkFor(rec, base), needs_approval: false }, origin);
  }
  if (act === 'update') {
    const x = cleanInput({ ...b, kind: rec.kind }), m = missing(x);   /* the kind of a document never changes */
    if (m.length) return d.deny(400, 'missing:' + m.join(','), origin);
    if (!x.template) x.template = rec.template;
    const wasOut = rec.status !== 'created';
    if (wasOut) { rec.versions = (rec.versions || []).concat([{ ver: rec.ver, at: iso, status: rec.status, opened: rec.opened || [], sent_at: rec.sent_at || '' }]); rec.ver++; rec.nonce = hex(12); rec.status = 'created'; rec.opened = []; rec.sent_at = ''; }
    delete rec.approved;   /* any edit, also before sending: the owner approves the text he sees, so the approval is asked again */
    Object.assign(rec, x, { updated_at: iso, by, terms: { hash: d.terms.hash, updated: d.terms.updated } });
    await env.RATE.put('esign:' + id, JSON.stringify(rec));
    const saved = await archiveDraft(env, rec, d);
    return d.okJson({ ok: true, item: summary(rec), link: linkFor(rec, base), needs_approval: needsOk(rec), new_version: wasOut, saved }, origin);
  }
  if (act === 'mark-sent') {
    /* we never message the client from here: the page gives the link, a person sends it */
    if (needsOk(rec)) return d.deny(403, 'not-approved', origin);
    if (rec.status === 'created') rec.status = 'sent';
    rec.sent_at = iso; rec.updated_at = iso;
    await env.RATE.put('esign:' + id, JSON.stringify(rec));
    return d.okJson({ ok: true, item: summary(rec), link: linkFor(rec, base), needs_approval: needsOk(rec) }, origin);
  }
  return d.deny(404, 'unknown-action', origin);
}
