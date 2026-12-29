/* ============================================================================
   ishur.io · manage-pay.js · add-ons, gifts and payment links of ONE event (Richard 29/11/2026)
   ----------------------------------------------------------------------------
   "בניהול לקוח: אם כבר ניתנה תוספת (רשומות, סבב שיחות בחינם) שיופיע שם. וגם מחולל קישור תשלום
    מהיר: כותבים כותרת וסכום, לוחצים 'שלח ללקוח' וזה נשלח למספר שלו. וקישורים ישירים לדברים
    הקבועים שיש ללקוח בלוח תחת שדרוגים."   + "בלוח של הלקוח: מה קיבלו מאיתנו במתנה."

   Routes (admin key / Google session, like every admin route):
     /api/admin/event-addons   {admin_key, token}
        → {ok, client:{name, phone_masked}, package, items[], used, fixed[], history[], gate, template}
     /api/admin/paylink        {admin_key, token, spec}            mint only ("צור קישור")
        spec: {mode:'custom', title, sum, link_event} | {mode:'fixed', key, override?} | {mode:'hostess'}
        → {ok, link:{id, url, sum, title, desc, override, list_price}}
     /api/admin/paylink-send   {admin_key, token, idem, id? | spec?}   one WhatsApp to the client
        → {ok, link, via:'text'|'template'} | {ok:false, error, he}

   The board reads giftsFromUs() through /api/status (gifts_from_us): ONLY what the team gave for free,
   as {kind, n, scope, at, label} — never a ref, a sum or who granted it.

   Rules held here, whatever the screen does:
   · no client message 21:00–09:00 (Israel) and never Fri 14:00 → Sun 06:00 — refused, no override;
   · free text only inside 24h of the client's last message on the clients line (4499); outside it,
     only an APPROVED client template named in KV paylinktmpl (params: first name, item + sum, link).
     None is approved today (ishur_tashlum says "התשלום התקבל" — wrong for a link), so a closed window refuses;
   · the gate runs BEFORE anything is minted, so a refused send never leaves a link behind;
   · one send per click: idem key (plidem:<idem>, 1 day); phone and link come from server records only;
   · every link and every send is recorded (paylinks:<token>, 400 days) and logged with the actor.
   ========================================================================== */
import { normPhone } from './lib.js';
import { windowState, quietState, whoOf } from './inbox-send.js';

export const LIST_TTL = 400 * 86400;
const TOKEN_RE = /^[0-9a-f-]{36}$/;
const jparse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const isJsonish = s => typeof s === 'string' && /^\s*[{[]/.test(s);

/* ── §1 what the event got beyond its package (pure) ─────────────────────────
   rec = the raw KV values: { paid, gaddbonus, gadd, addon, callsaddon, callround, extrasend,
   msg:{postpone, cancel}, selfreg, hostess, hostesstravel, design, invoices:[{ref, kind, sum, at, number, url}] }.
   Each item: {kind, label, n, scope, at, status:'free'|'paid'|'included', sum, ref, src}.
   Free = the team granted it (ref 'admin', or a shape only the admin grant writes) and no invoice carries that ref. */
export const SCOPE_HE = { all: 'לכולם', unanswered: 'למתלבטים', noanswer: 'למי שלא ענה', undecided: 'למי שענה אולי' };
export function classifyAddons(rec = {}) {
  const inv = (rec.invoices || []).filter(Boolean);
  const invBy = {}; for (const i of inv) if (i.ref) invBy[String(i.ref)] = i;
  const out = [];
  const sumOf = (ref, own) => { const s = Number(own) || 0; if (s) return s; const i = invBy[String(ref || '')]; return i && Number(i.sum) ? Number(i.sum) : null; };
  /* an admin record over a purchase of the same kind is NOT a gift: /api/grant-addon overwrites extrasend: / callsaddon:
     with ref 'admin' when the team only schedules what the client paid for. The invoice of that kind says so. */
  const INV_KIND = { extrasend: /שליחה נוספת/, calls: /סבב שיחות/, guests: /^תוספת$/, hostess: /דייל/ };
  const paidKind = kind => !!INV_KIND[kind] && inv.some(i => INV_KIND[kind].test(String(i.kind || '')));
  const status = (ref, includedHint, kind) => {
    if (String(ref || '') === 'admin') return paidKind(kind) ? 'paid' : 'free';
    if (includedHint) return 'included';
    return 'paid';
  };
  const push = (o) => out.push({ n: 0, scope: '', at: '', sum: null, ref: '', ...o });
  const recs = n => n === 1 ? 'רשומה נוספת אחת' : `${n} רשומות נוספות`;

  /* records: the admin grant writes BOTH addon:<t> (ref admin, n added) and gaddbonus:<t> (total granted) */
  const bonus = Math.max(0, parseInt(rec.gaddbonus, 10) || 0);
  if (bonus) push({ kind: 'guests', n: bonus, label: recs(bonus), status: 'free', src: 'gaddbonus' });
  const ad = jparse(rec.addon);
  if (ad && Number(ad.n) > 0) {
    const upInv = ad.ref && invBy[ad.ref] && /^שדרוג/.test(String(invBy[ad.ref].kind || ''));
    if (String(ad.ref || '') === 'admin') {
      if (!bonus) push({ kind: 'guests', n: Number(ad.n), label: recs(Number(ad.n)), at: ad.at || '', status: 'free', src: 'addon' });   /* grants from before gaddbonus (20/11) */
    } else if (!upInv) {
      const n = Math.max(0, Number(ad.n) - bonus);   /* addon.n is cumulative: granted records are inside it */
      if (n) push({ kind: 'guests', n, label: recs(n), at: ad.at || '', status: 'paid', sum: sumOf(ad.ref), ref: ad.ref || '', src: 'addon' });
    }
  }
  /* calls: a plain ISO string = the old admin grant (free); JSON with ref 'admin' = free; sum '' with a payment ref = bought with the package */
  if (rec.callsaddon) {
    if (!isJsonish(rec.callsaddon)) push({ kind: 'calls', label: 'סבב שיחות נוסף', at: String(rec.callsaddon).slice(0, 25), status: paidKind('calls') ? 'paid' : 'free', src: 'callsaddon' });
    else {
      const c = jparse(rec.callsaddon) || {};
      const st = status(c.ref, c.sum === '' && c.ref !== 'admin', 'calls');
      push({ kind: 'calls', label: 'סבב שיחות נוסף', scope: c.scope || '', at: c.at || '', status: st, sum: st === 'paid' ? sumOf(c.ref, c.sum) : null, ref: c.ref || '', src: 'callsaddon',
        note: c.client_decides ? 'הלקוח בוחר מועד' : c.start ? 'מתוזמן ל-' + c.start : '' });
    }
  }
  /* a round the team armed by hand (/api/call-round): no payment writes it. It is a gift unless a bought round is what it runs. */
  const cr = jparse(rec.callround);
  if (cr && cr.at) {
    const bought = out.some(x => x.kind === 'calls' && x.status !== 'free');
    /* no ref: it is also how the team arms a round the plan already includes — listed for the team, never a gift on the board */
    push({ kind: 'callround', n: (cr.guest_ids || []).length, label: 'סבב שיחות שנקבע ידנית', at: cr.set_at || cr.at, status: bought ? 'included' : 'team', src: 'callround',
      note: `ביום ${cr.at}${cr.done ? ' · בוצע' : ''}${bought ? ' · מבצע את הסבב שנרכש' : ''}` });
  }
  /* extra send: a plain ISO string = bought with the package (grantPurchaseAddons) */
  if (rec.extrasend) {
    if (!isJsonish(rec.extrasend)) push({ kind: 'extrasend', scope: 'all', label: 'שליחה נוספת', at: String(rec.extrasend).slice(0, 25), status: 'included', src: 'extrasend' });
    else {
      const x = jparse(rec.extrasend) || {};
      const sc = x.scope === 'unanswered' || x.scope === 'noanswer' || x.scope === 'undecided' ? x.scope : 'all';
      const st = status(x.ref, false, 'extrasend');
      push({ kind: 'extrasend', scope: sc, label: 'שליחה נוספת ' + (SCOPE_HE[sc] || SCOPE_HE.all), at: x.at || '', status: st, sum: st === 'paid' ? sumOf(x.ref) : null, ref: x.ref || '', src: 'extrasend' });
    }
  }
  for (const k of ['postpone', 'cancel']) {
    const m = jparse((rec.msg || {})[k]);
    if (m) push({ kind: k, label: k === 'postpone' ? 'הודעת דחייה/עדכון' : 'הודעת ביטול', at: m.at || '', status: status(m.ref), sum: sumOf(m.ref, m.sum), ref: m.ref || '', src: 'msgaddon' });
  }
  const sd = jparse(rec.std);   /* 06/12 Save the Date */
  if (sd && sd.on) push({ kind: 'std', label: 'Save the Date', at: sd.at || '', status: status(sd.ref), sum: sumOf(sd.ref), ref: sd.ref || '', src: 'std' });
  const sr = jparse(rec.selfreg);
  if (sr) push({ kind: 'selfreg', label: 'הודעות לנרשמים מהקישור', at: sr.at || '', status: status(sr.ref), sum: sumOf(sr.ref), ref: sr.ref || '', src: 'selfregpaid' });
  const h = jparse(rec.hostess);
  if (h && Number(h.n) > 0) {
    const paidHostInv = paidKind('hostess');
    const pkgHost = Math.max(0, Number((jparse(rec.paid) || {}).hostess) || 0);   /* hostess.n accumulates: the package's own are inside it */
    const hn = n => n === 1 ? 'דיילת אחת' : `${n} דיילות`;
    if (String(h.ref || '') === 'admin') {
      const free = paidHostInv ? 0 : Math.max(0, Number(h.n) - pkgHost);
      if (free) push({ kind: 'hostess', n: free, label: hn(free), at: h.at || '', status: 'free', src: 'hostess' });
      if (Number(h.n) - free > 0) push({ kind: 'hostess', n: Number(h.n) - free, label: hn(Number(h.n) - free), at: h.at || '', status: paidHostInv ? 'paid' : 'included', src: 'hostess', note: paidHostInv ? 'חלק מהדיילות שולמו' : '' });
    } else {
      const st = invBy[h.ref] ? 'paid' : h.quote != null || pkgHost ? 'included' : 'paid';
      push({ kind: 'hostess', n: Number(h.n), label: hn(Number(h.n)), at: h.at || '', status: st, sum: st === 'paid' ? sumOf(h.ref) : null, ref: h.ref || '', src: 'hostess' });
    }
  }
  const al = jparse(rec.alcohol);   /* 29/12 ניהול אלכוהול באירוע: bought from the board (its own payment) or inside the package payment */
  if (al) push({ kind: 'alcohol', label: 'ניהול אלכוהול באירוע', at: al.at || '', status: al.src === 'package' ? 'included' : 'paid', sum: al.src === 'package' ? null : Number(al.sum) || null, ref: al.ref || '', src: 'alcohol', note: al.src === 'package' && Number(al.sum) ? '₪' + Number(al.sum) + ' מתוך תשלום החבילה' : '' });
  const ht = jparse(rec.hostesstravel);
  if (ht && Number(ht.paid) > 0) push({ kind: 'hostess_travel', n: Number(ht.paid), label: 'נסיעות דיילת', at: ht.at || '', status: 'paid', sum: Number(ht.lastSum) || null, src: 'hostesstravel' });
  const d = jparse(rec.design);
  if (d && d.status === 'paid') push({ kind: 'design', label: 'עיצוב הזמנה', at: d.at || '', status: d.with === 'grant' || d.ref === 'admin' ? 'free' : d.with === 'package' ? 'included' : 'paid', sum: Number(d.sum) || null, ref: d.ref || '', src: 'design' });
  for (const i of inv) if (/^שדרוג/.test(String(i.kind || ''))) push({ kind: 'upgrade', label: String(i.kind), at: i.at || '', status: 'paid', sum: Number(i.sum) || null, ref: i.ref || '', src: 'invoice' });
  return out.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}

/* the board's "קיבלתם מאיתנו במתנה": free items only, nothing internal */
export function giftsFromUs(items) {
  return (items || []).filter(x => x && x.status === 'free' && x.kind !== 'callround').map(x => ({ kind: x.kind, n: Number(x.n) || 0, scope: x.scope || '', at: String(x.at || '').slice(0, 10), label: x.label }))
    /* one line per thing: a granted round and the round armed for it are the same gift */
    .filter((x, i, a) => !(x.kind === 'calls' && a.findIndex(y => y.kind === 'calls') !== i));
}

/* ── §2 KV → rec ──────────────────────────────────────────────────────────── */
export async function readAddonKv(env, token) {
  if (!env.RATE || !TOKEN_RE.test(String(token || ''))) return {};
  const g = k => env.RATE.get(k).catch(() => null);
  const keys = ['paid', 'gaddbonus', 'gadd', 'addon', 'callsaddon', 'callround', 'extrasend', 'selfregpaid', 'hostess', 'hostesstravel', 'design', 'std'];
  const vals = await Promise.all(keys.map(k => g(k + ':' + token)));
  const [mp, mc] = await Promise.all([g('msgaddon:' + token + ':postpone'), g('msgaddon:' + token + ':cancel')]);
  const rec = Object.fromEntries(keys.map((k, i) => [k === 'selfregpaid' ? 'selfreg' : k, vals[i]]));
  rec.msg = { postpone: mp, cancel: mc };
  rec.alcohol = await g('alcohol:' + String(token).slice(0, 8));   /* 29/12 ניהול אלכוהול (alcohol.js): the purchase record is kept by the event's 8-character id */
  rec.invoices = [];
  try {
    const l = await env.RATE.list({ prefix: 'invoice:' + token, limit: 50 });   /* the same listing the board already makes (status-warm.js) */
    for (const k of (l && l.keys) || []) {
      if (!k.name.startsWith('invoice:' + token + ':')) continue;
      const v = jparse(await g(k.name)); if (!v) continue;
      rec.invoices.push({ ref: k.name.slice(('invoice:' + token + ':').length), kind: v.kind || '', sum: v.sum || null, at: v.at || '', number: v.number || '', url: v.url || '', addon: !!v.addon });
    }
  } catch {}
  return rec;
}

/* ── §3 descriptions ──────────────────────────────────────────────────────── */
/* the add-on description /api/addon-pay writes; parseAddonDesc (index.js) reads it back at payment */
export function addonDesc(label, n, tok8) { return `תוספת: ${label} · ${n} מוזמנים · ${tok8}`; }
export function upgradeDesc(label, tok8) { return `תוספת: ${label} · ${tok8}`; }
/* a free title: never an add-on pattern on purpose — the IPN finds it by its cField1 marker (ishur-pl:<id>) */
export function customDesc(title, tok8) { return `תשלום נוסף: ${String(title).trim()}${tok8 ? ' · ' + tok8 : ''}`; }
export const CUSTOM_MARK = 'ishur-pl:';
/* 06/12 (Ella Kedoshi, ₪35): Grow "Payment Links" send back neither cField1 nor the "· tok8" suffix, so
   ishur-pl:<id> never arrives and the payment became a NEW empty event. Each minted custom link is also
   indexed by the client's phone (plby:<972…>); the IPN finds it by phone + sum + title when the mark is missing. */
export const customIndexKey = phone => 'plby:' + normPhone(phone || '');
const baseDesc = s => String(s || '').replace(/ · [0-9a-f]{8}$/, '').replace(/\s+/g, ' ').trim();
export function pickCustom(list, flat) {
  const desc = baseDesc(flat && (flat.paymentDesc || flat.description || flat.productName));
  const sum = Math.round(Number(String((flat && (flat.paymentSum || flat.sum || flat.amount)) || '').replace(/[^\d.]/g, '')) * 100) / 100;
  if (!desc || !(sum > 0)) return '';
  const hit = (list || []).filter(x => x && !x.paid && Number(x.sum) === sum && baseDesc(x.desc) === desc)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  return hit ? String(hit.id) : '';
}
export async function customRefByIndex(env, flat) {
  if (!env || !env.RATE) return '';
  const ph = normPhone((flat && (flat.payerPhone || flat.phone || flat.customerPhone || flat.cell)) || '');
  if (!ph) return '';
  let list = []; try { list = JSON.parse(await env.RATE.get(customIndexKey(ph)) || '[]') || []; } catch {}
  /* a link already paid (plrec.paid) is never matched twice */
  for (let i = 0; i < 5; i++) {
    const id = pickCustom(list, flat); if (!id) return '';
    let pr = null; try { pr = JSON.parse(await env.RATE.get('plrec:' + id) || 'null'); } catch {}
    if (pr && pr.token && !pr.paid) return id;
    list = list.map(x => String(x && x.id) === id ? { ...x, paid: true } : x);
  }
  return '';
}
export async function indexCustom(env, phone, entry) {
  if (!env || !env.RATE || !normPhone(phone || '')) return;
  const k = customIndexKey(phone); let list = [];
  try { list = JSON.parse(await env.RATE.get(k) || '[]') || []; } catch {}
  list.push(entry); if (list.length > 30) list = list.slice(-30);
  await env.RATE.put(k, JSON.stringify(list), { expirationTtl: LIST_TTL });
}
export function customRefOf(flat) {
  const all = ['cField1', 'cfield1', 'customField1', 'cField2'].map(k => String((flat || {})[k] || '')).join(' ');
  const m = all.match(/ishur-pl:([0-9a-f]{12})\b/);
  return m ? m[1] : '';
}
export function cleanTitle(t) { return String(t || '').replace(/[<>"`‎‏]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60); }
export function linkText(title, sum, url) { return `${title}: ₪${sum}\n${url}`; }

/* ── §4 the send gate (pure; now injected) ─────────────────────────────────── */
export function ilParts(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)).map(x => [x.type, x.value]));
  return { wd: p.weekday, h: Number(p.hour) % 24 };
}
export function shabbatNow(now) { const { wd, h } = ilParts(now); return (wd === 'Fri' && h >= 14) || wd === 'Sat' || (wd === 'Sun' && h < 6); }
/* conv = conv:<phone> (inbox index). Only the clients line counts: a message to Shir's number does not open 4499's window. */
export function clientWindow(conv, now) {
  const c = conv || {};
  if (c.last_in_line === 'guests') return { open: false, last_in_ts: c.last_in_ts || null, line: 'guests' };
  return windowState(c.last_in_ts, now);
}
export const GATE_HE = {
  shabbat: 'לא שולחים ללקוחות משישי 14:00 עד ראשון 06:00. העתיקו את הקישור ושלחו אחרי.',
  night: 'לא שולחים ללקוחות בין 21:00 ל-09:00. העתיקו את הקישור או שלחו מחר אחרי 09:00.',
  'window-closed': 'החלון של 24 שעות סגור — העתיקו את הקישור ושלחו ידנית',
  'no-phone': 'אין ללקוח מספר וואטסאפ תקין.',
  paused: 'השליחות מושהות כרגע.',
  optout: 'הלקוח ביקש לא לקבל הודעות.',
};
export function sendGate({ now, conv, template }) {
  if (shabbatNow(now)) return { ok: false, error: 'shabbat', he: GATE_HE.shabbat };
  if (quietState('client', now).quiet) return { ok: false, error: 'night', he: GATE_HE.night };
  const win = clientWindow(conv, now);
  if (win.open) return { ok: true, via: 'text', window: win };
  if (template && template.name && template.approved) return { ok: true, via: 'template', window: win, template: template.name };
  return { ok: false, error: 'window-closed', he: GATE_HE['window-closed'], window: win };
}

/* ── §5 the routes ────────────────────────────────────────────────────────── */
/* d: { okJson, deny, adminKeyOk, getUser, readSession, logEvent, tokenRecord, addonQuote, upgradeOptions,
        mintAddon(env, tok, {key, override}), mintCustom(env, tok, {id, title, sum, desc, name, phone}), mintHostess(env, tok),
        sendText, sendTemplate, paused(env), blocked(env, phone), clientTemplateApproved(env, name), now?() , eventOf(env, tok) } */
const id12 = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), x => x.toString(16).padStart(2, '0')).join('');
const mask = p => String(p || '').replace(/^972/, '0').replace(/(\d{3})\d+(\d{2})$/, '$1-•••-••$2');
async function listOf(env, tok) { const l = jparse(await env.RATE.get('paylinks:' + tok).catch(() => null)); return Array.isArray(l) ? l : []; }
async function saveList(env, tok, l) { await env.RATE.put('paylinks:' + tok, JSON.stringify(l.slice(-60)), { expirationTtl: LIST_TTL }); }
async function templateInfo(env, d) {
  const name = String((env.RATE && await env.RATE.get('paylinktmpl').catch(() => null)) || '').trim();
  if (!/^[a-z0-9_]{1,512}$/.test(name)) return { name: '', approved: false };
  return { name, approved: !!(await d.clientTemplateApproved(env, name).catch(() => false)) };
}
async function clientOf(env, tok, d) {
  const tr = (await d.tokenRecord(env, tok)) || {};
  const ev = d.eventOf ? (await d.eventOf(env, tok).catch(() => null)) || {} : {};
  const phone = normPhone(tr.phone || ev.phone || '');
  const name = String(tr.name || ev.client || '').trim();
  return { phone, name, first: (name.split(' ')[0] || '').trim(), found: !!(tr.phone || ev.phone) };
}
async function fixedRows(env, tok, d) {
  const out = [];
  const q = await d.addonQuote(env, tok).catch(() => null);
  const MAP = [['extrasend_all', 'extrasend', 'all'], ['extrasend_unanswered', 'extrasend', 'unanswered'], ['calls', 'calls', ''], ['postpone', 'postpone', ''], ['cancel', 'cancel', ''], ['selfreg', 'selfreg', ''], ['std', 'std', '']];
  for (const [key, kind, scope] of MAP) {
    const it = q && q.items && q.items[key]; if (!it) continue;
    out.push({ key, kind, scope, label: it.label, n: it.n || 0, price: Number(it.price) || 0, desc: addonDesc(it.label, it.n, tok.slice(0, 8)), can: Number(it.price) > 0 });
  }
  for (const u of (await d.upgradeOptions(env, tok).catch(() => [])) || []) {
    out.push({ key: `upgrade:${u.tier}:${u.plan}`, kind: 'upgrade', tier: u.tier, plan: u.plan, label: u.label, n: u.tier, price: u.price, desc: upgradeDesc(u.label, tok.slice(0, 8)), can: u.price > 0 });
  }
  return out;
}
export async function handleManagePay(request, env, origin, path, d) {
  const now = d.now ? d.now() : Date.now();
  let b = {};
  try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!b || typeof b !== 'object') return d.deny(400, 'bad-json', origin);
  if (!(await d.adminKeyOk(env, b.admin_key || request.headers.get('x-admin-key')))) return d.deny(403, 'bad-admin-key', origin);
  const tok = String(b.token || '').trim();
  if (!TOKEN_RE.test(tok) || !env.RATE) return d.deny(400, 'bad-token', origin);

  if (path === '/api/admin/event-addons') {
    const rec = await readAddonKv(env, tok);
    const items = classifyAddons(rec);
    const paid = jparse(rec.paid) || null;
    const cl = await clientOf(env, tok, d);
    const conv = cl.phone ? jparse(await env.RATE.get('conv:' + cl.phone).catch(() => null)) : null;
    const tmpl = await templateInfo(env, d);
    const gate = cl.phone ? sendGate({ now, conv, template: tmpl }) : { ok: false, error: 'no-phone', he: GATE_HE['no-phone'] };
    const bonus = Math.max(0, parseInt(rec.gaddbonus, 10) || 0);
    const hostessHas = items.some(x => x.kind === 'hostess');
    return d.okJson({ ok: true, token: tok,
      client: { name: cl.name, phone_masked: mask(cl.phone), has_phone: !!cl.phone },
      package: paid ? { tier: Number(paid.tier) || null, plan: String(paid.plan || paid.planText || ''), sum: paid.sum || '', at: paid.at || '' } : null,
      items: items.map(({ ref, ...x }) => ({ ...x, ref: ref === 'admin' ? 'צוות' : ref ? String(ref).slice(0, 14) : '' })),
      used: { gadd: parseInt(rec.gadd, 10) || 0, limit: 10 + bonus },
      fixed: [...await fixedRows(env, tok, d), ...(hostessHas ? [] : [{ key: 'hostess', kind: 'hostess', label: 'דיילת לאירוע', n: 0, price: null, can: true, hostess: true }])],
      history: (await listOf(env, tok)).slice().reverse(),
      gate: { ok: gate.ok, via: gate.via || '', error: gate.error || '', he: gate.he || '', window_open: !!(gate.window && gate.window.open) },
      template: tmpl }, origin);
  }

  const who = await whoOf(env, request, b, d);
  /* mint one link from a spec; null spec when an existing id is sent */
  const mint = async (spec) => {
    const cl = await clientOf(env, tok, d);
    const mode = String((spec && spec.mode) || '');
    const id = id12();
    let r, entry;
    if (mode === 'custom') {
      const title = cleanTitle(spec.title), sum = Math.round(Number(spec.sum) * 100) / 100;
      if (title.length < 2) return { error: 'bad-title', he: 'כותרת קצרה מדי' };
      if (!(sum > 0) || sum > 20000) return { error: 'bad-sum', he: 'סכום לא תקין' };
      const desc = customDesc(title, spec.link_event === false ? '' : tok.slice(0, 8));
      await env.RATE.put('plrec:' + id, JSON.stringify({ token: tok, title, sum, desc, at: new Date(now).toISOString(), link_event: spec.link_event !== false }), { expirationTtl: LIST_TTL });
      r = await d.mintCustom(env, tok, { id, title, sum, desc, name: cl.name, phone: cl.phone });
      if (r && r.ok) await indexCustom(env, cl.phone, { id, sum, desc, at: new Date(now).toISOString() }).catch(() => {});
      entry = { kind: 'custom', title, sum, desc, link_event: spec.link_event !== false };
    } else if (mode === 'fixed') {
      const key = String(spec.key || '');
      const row = (await fixedRows(env, tok, d)).find(x => x.key === key);
      if (!row || !row.can) return { error: 'bad-item', he: 'הפריט לא זמין לאירוע הזה' };
      const ov = spec.override == null || spec.override === '' ? null : Math.round(Number(spec.override));
      if (ov != null && !(ov > 0 && ov <= row.price)) return { error: 'bad-override', he: 'מחיר מיוחד חייב להיות בין 1 למחיר הרגיל' };
      r = await d.mintAddon(env, tok, { kind: row.kind, scope: row.scope || 'all', tier: row.tier, plan: row.plan, override: ov });
      entry = { kind: row.kind, key, title: row.label, sum: ov != null ? ov : row.price, list_price: row.price, override: ov != null, desc: (r && r.desc) || row.desc };
    } else if (mode === 'hostess') {
      r = await d.mintHostess(env, tok);
      entry = { kind: 'hostess', key: 'hostess', title: (r && r.desc ? String(r.desc).replace(/^תוספת:\s*/, '').replace(/ · [0-9a-f]{8}$/, '') : 'דיילת לאירוע'), sum: r && r.total, desc: (r && r.desc) || '' };
      if (r && r.ok && r.available === false) return { error: 'hostess-busy', he: 'אין דיילת פנויה בתאריך של האירוע' };
    } else return { error: 'bad-spec', he: 'בקשה לא תקינה' };
    if (!r || !r.ok || !/^https:\/\//.test(String(r.url || ''))) return { error: 'mint-failed', he: 'לא נוצר קישור תשלום (Make / Grow לא החזיר קישור)', detail: String((r && (r.why || r.error)) || '').slice(0, 160) };
    const link = { id, at: new Date(now).toISOString(), by: who.name, ...entry, url: String(r.url), sent: [] };
    const l = await listOf(env, tok); l.push(link); await saveList(env, tok, l);
    await d.logEvent(env, { area: 'תשלום', action: `קישור תשלום נוצר מניהול לקוח: ${link.title} · ₪${link.sum}${link.override ? ` (מחיר מיוחד, רגיל ₪${link.list_price})` : ''}`, ok: true, token: tok, detail: `${who.name} · ${link.desc}` }).catch(() => {});
    return { link };
  };

  if (path === '/api/admin/paylink') {
    const m = await mint(b.spec || {});
    if (m.error) return d.okJson({ ok: false, error: m.error, he: m.he, detail: m.detail }, origin);
    return d.okJson({ ok: true, link: m.link }, origin);
  }

  if (path === '/api/admin/paylink-send') {
    const idem = String(b.idem || '');
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(idem)) return d.deny(400, 'bad-idem', origin);
    const ik = 'plidem:' + idem;
    const seen = await env.RATE.get(ik).catch(() => null);
    if (seen) { const s = jparse(seen); return d.okJson(s && s.done ? { ...s.res, duplicate: true } : { ok: false, error: 'in-progress', he: 'השליחה הזו כבר בטיפול' }, origin); }
    await env.RATE.put(ik, JSON.stringify({ done: false }), { expirationTtl: 86400 });
    const finish = async (res) => { await env.RATE.put(ik, JSON.stringify({ done: true, res }), { expirationTtl: 86400 }).catch(() => {}); return d.okJson(res, origin); };

    const cl = await clientOf(env, tok, d);
    if (!cl.phone) return finish({ ok: false, error: 'no-phone', he: GATE_HE['no-phone'] });
    /* the gate first: a refused send never mints */
    const conv = jparse(await env.RATE.get('conv:' + cl.phone).catch(() => null));
    const tmpl = await templateInfo(env, d);
    const gate = sendGate({ now, conv, template: tmpl });
    if (!gate.ok) {
      await d.logEvent(env, { area: 'תשלום', action: 'שליחת קישור תשלום ללקוח נחסמה', ok: false, token: tok, phone: cl.phone, detail: `${who.name} · ${gate.error}` }).catch(() => {});
      return finish({ ok: false, error: gate.error, he: gate.he });
    }
    if (await d.paused(env).catch(() => false)) return finish({ ok: false, error: 'paused', he: GATE_HE.paused });
    if (await d.blocked(env, cl.phone).catch(() => false)) return finish({ ok: false, error: 'optout', he: GATE_HE.optout });

    let link;
    if (b.id) { link = (await listOf(env, tok)).find(x => x.id === String(b.id)); if (!link) return finish({ ok: false, error: 'no-link', he: 'הקישור לא נמצא' }); }
    else { const m = await mint(b.spec || {}); if (m.error) return finish({ ok: false, error: m.error, he: m.he, detail: m.detail }); link = m.link; }

    const ctx = { who: who.name, token: tok };
    let res;
    if (gate.via === 'text') res = await d.sendText(env, cl.phone, linkText(link.title, link.sum, link.url), 'client', ctx);
    else res = await d.sendTemplate(env, cl.phone, gate.template, [cl.first || 'שלום', `${link.title} · ₪${link.sum}`, link.url], '', 'he', 'client', ctx);
    res = res || { ok: false, error: 'send-failed' };
    let error = res.ok ? '' : /131047/.test(String(res.error || '')) ? 'window-closed' : 'send-failed';
    const l = await listOf(env, tok); const at = l.find(x => x.id === link.id);
    const sent = { at: new Date(now).toISOString(), via: gate.via, ok: !!res.ok, by: who.name, ...(error ? { error } : {}) };
    if (at) { at.sent = (at.sent || []).concat(sent); await saveList(env, tok, l); }
    await d.logEvent(env, { area: 'תשלום', action: res.ok ? `קישור תשלום נשלח ללקוח: ${link.title} · ₪${link.sum}` : 'קישור תשלום ללקוח לא נשלח', ok: !!res.ok, review: !res.ok, token: tok, phone: cl.phone,
      detail: `${who.name}${who.email ? ' (' + who.email + ')' : ''} · ${gate.via === 'text' ? 'טקסט בחלון' : 'תבנית ' + gate.template} · ${link.url}${res.ok ? '' : ' · ' + String(res.error || '').slice(0, 120)}` }).catch(() => {});
    if (!res.ok) return finish({ ok: false, error, he: error === 'window-closed' ? GATE_HE['window-closed'] : 'השליחה נכשלה. אפשר להעתיק את הקישור ולשלוח ידנית.', link: { ...link, sent: at ? at.sent : [sent] } });
    return finish({ ok: true, via: gate.via, link: { ...link, sent: at ? at.sent : [sent] } });
  }
  return d.deny(404, 'unknown-route', origin);
}
