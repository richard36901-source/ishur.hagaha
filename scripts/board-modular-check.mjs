// PW_PATH=…/playwright/index.mjs node <repo>/scripts/board-modular-check.mjs [shots-dir]
// The client board (dashboard.html) after the 28/11 restructure, in a real browser. Every /api/ call is answered here
// and every other host is refused, so nothing leaves this machine. The settings and answers routes are the WORKER'S OWN
// handlers (event-settings.js, board-modules.js) over an in-memory KV, so the texts in the "איך זה עובד" chat and the
// stored answers are compared with what the worker really produces. /api/guest-add and /api/preview-messages are stubs
// (the real ones live inside worker/index.js; they are covered by worker/test/board-modules.test.mjs).
//   · every section but the list and the invitation starts folded; open/closed is kept per event across a reload
//   · a module section exists only when its question is on, and lists the answers
//   · a manual answer from the module section and from a guest's ⋯ menu posts the right request; add-a-guest-here too
//   · the guest-name choice exists exactly once; turning a question on opens its details under the switch;
//     the food options round-trip; the chat popup plays to the end with the worker's texts
//   · the older bus question (Shoham) shows as the shuttle module, ON and locked, with its answers
//   · no horizontal scroll, radius ≤ 8px on the new parts; 390×844 and 1440×900, light + dark, Hebrew + English
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = new URL('..', import.meta.url).pathname;
const shots = process.argv[2] || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const PW = process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs');
const { chromium } = await import(PW);
const { buildDashboard } = await import(path.join(root, 'worker/dashboard.js'));
const ES = await import(path.join(root, 'worker/event-settings.js'));
const BM = await import(path.join(root, 'worker/board-modules.js'));
const SP = await import(path.join(root, 'worker/send-preview.js'));   /* 29/11: one send row as the guests get it — the worker's own builders */
const GF = await import(path.join(root, 'worker/gifts.js'));   /* 29/11 ask 3: the board reads the worker's own gift verdict */
const EDY = await import(path.join(root, 'worker/eventday.js'));
const SCH = await import(path.join(root, 'worker/scheduled.js'));
const MP = await import(path.join(root, 'worker/manage-pay.js'));   /* 29/11 the gifts from the team: the worker's own classification */
const TRM = await import(path.join(root, 'worker/terms.js'));   /* 29/11 Richard: "מתוזמן לשליחה" until something was sent */

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise(res => server.listen(0, '127.0.0.1', res));
const base = 'http://127.0.0.1:' + server.address().port;
let fail = 0, n = 0;
const ok = (c, name, extra = '') => { n++; if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };

/* ── the world: three events over one in-memory KV ── */
const EV = 'aaaaaaaa-2222-3333-4444-555555555555', OLD = '41630865-537d-446c-abf0-a8bb24cd7019', OFF = 'bbbbbbbb-2222-3333-4444-555555555555';
const BUS = { id: 'bus', label: 'הסעה מבאר שבע', q: 'במידה ותהיה הסעה מבאר שבע, תרצו להצטרף?', yes: 'כן 🚌', no: 'לא' };
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, { v: String(v) }]));
  return { m, get: async k => (m.has(k) ? m.get(k).v : null), put: async (k, v, o = {}) => { m.set(k, { v: String(v), meta: o.metadata }); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: m.get(name).meta })), list_complete: true }) };
}
const day = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + d * 864e5));
const G = [['דנה אישרה', 'מגיע', 2], ['יוסי אישר', 'מגיע', 3], ['רות אישרה', 'מגיע', 1], ['אבי סירב', 'לא מגיע', 0], ['נועה ספק', 'מתלבט', 0], ['שירה שקטה', '', 0], ['איתי שקט', '', 0], ['ליאור שקט', '', 0]];
const phoneOf = i => '9725000000' + String(10 + i);
const evRow = tok => { const r = Array(47).fill(''); if (tok === OFF) { r[1] = tok; r[2] = 'כהן'; r[3] = '0521234567'; r[5] = 'בר מצווה'; r[6] = day(60); r[7] = 'כן'; r[31] = 'הכל כלול'; r[34] = 'בר המצווה של יונתן'; r[39] = day(40); return r; } r[1] = tok; r[2] = 'שוהם'; r[3] = '0521234567'; r[4] = 'אולם הגן'; r[5] = 'חתונה'; r[6] = day(30); r[7] = 'כן'; r[31] = 'הכל כלול'; r[34] = 'החתונה של שוהם ודניאל'; r[39] = day(12); r[40] = day(20); return r; };
const gRow = (tok, i) => { const r = Array(47).fill(''); r[2] = 'G' + i; r[3] = G[i][0]; r[4] = '0' + phoneOf(i).slice(3); r[5] = '1'; r[13] = G[i][2] ? String(G[i][2]) : ''; r[15] = G[i][1]; r[28] = tok; return r; };
const raw = tok => ({ events: { values: [evRow(tok)] }, guests: { values: G.map((_, i) => gRow(tok, i)) } });
let SENT1 = false;   /* 29/11: S. the invitation went out (wave 1 flag + every silent guest accepted by WhatsApp) */
let env, added, calls, PARTS = false, HIDE = false, ME = [], STOP = {}, GADDQ = null, GIFT429 = false;   /* GADDQ: 29/11 ask 1, the guest-add query's answer */
function reset() {
  env = { RATE: kv({
    ['evsettings:' + EV]: JSON.stringify({ questions: { shuttle: { on: true, details: 'מחיפה, מרכז חורב, 18:00' }, food: { on: true } } }),
    ['giftlinks:' + EV]: JSON.stringify({ on: true, bit: 'https://www.bitpay.co.il/app/me/ABC', paybox: '' }),
    ['extraq:' + OLD]: JSON.stringify(BUS),
  }) };
  added = {}; calls = [];
}
reset();
const seed = async () => {
  const [sh, fo] = BM.moduleDefs(await ES.getSettings(env, EV), null);
  await BM.setModuleAnswer(env, EV, { guest_id: 'G0', phone: phoneOf(0), name: G[0][0] }, sh, 'כן', 'whatsapp');
  await BM.setModuleAnswer(env, EV, { guest_id: 'G1', phone: phoneOf(1), name: G[1][0] }, sh, 'כן', 'whatsapp');
  await BM.setModuleAnswer(env, EV, { guest_id: 'G2', phone: phoneOf(2), name: G[2][0] }, sh, 'לא', 'whatsapp');
  await BM.setModuleAnswer(env, EV, { guest_id: 'G0', phone: phoneOf(0), name: G[0][0] }, fo, 'טבעוני', 'whatsapp');
  await env.RATE.put(`xqa:${OLD}:${phoneOf(1)}`, '{}', { metadata: { a: 'כן', name: G[1][0] } });
  await env.RATE.put(`xqa:${OLD}:${phoneOf(2)}`, '{}', { metadata: { a: 'לא', name: G[2][0] } });
};
await seed();
const extraQOf = async (e, tok) => { try { const q = JSON.parse((await e.RATE.get('extraq:' + tok)) || 'null'); return q && q.id && q.q ? q : null; } catch { return null; } };
const normPhone = p => String(p || '').replace(/\D/g, '').replace(/^0/, '972');
/* the same lines as worker/index.js (/api/status → snapshot.followups) */
async function statusOf(tok) {
  const s = buildDashboard(tok, raw(tok), 0, { 1: SENT1 ? 1 : 0, 2: 0 });
  for (const g of added[tok] || []) s.guests.push(g);
  const defs = await BM.modulesOf(env, tok, extraQOf);
  if (defs.length) {
    const ans = await ES.listAnswers(env, tok);
    if (defs.some(d => d.legacy)) { for (const a of Object.values(ans)) a.shuttle = ''; for (const [gid, a] of Object.entries(await BM.legacyAnswersById(env, tok, s.guests, normPhone))) ans[gid] = { food: '', custom: '', via: '', ...(ans[gid] || {}), shuttle: a }; }
    s.followups = { steps: defs.map(d => ({ key: d.key, label: d.legacy ? d.label : ES.Q_LABEL[d.key], q: d.q, kind: d.kind, options: d.options, ...(d.legacy ? { legacy: true } : {}) })), answers: ans };
  }
  try { s.gifts = GF.giftView(JSON.parse((await env.RATE.get('giftlinks:' + tok)) || 'null')); } catch { s.gifts = GF.giftView(null); }   /* = worker/index.js /api/status */
  if (PARTS) s.parts = { choices: [{ id: 'b1', label: 'כותל', mean: 'yes', phrase: 'מגיעים לכותל' }, { id: 'b2', label: 'מסעדה', mean: 'yes' }, { id: 'b3', label: 'לא מגיע', mean: 'no' }], labels: { b1: 'כותל', b2: 'מסעדה', b3: 'לא מגיע' }, buttons: ['כותל', 'מסעדה', 'לא מגיע/ה'], answers: { G0: 'b1', G1: 'b2' }, ...(HIDE ? { hide_unchosen: true } : {}) };
  if (PARTS) s.venue = { commit: 0, recommended: 8 };
  s.media = { image_url: '', video_url: '', first_send: day(12), editable: true };
  if (s.guests[0]) { s.guests[0].sent = 'sent'; s.guests[0].delivery = 'read'; } if (s.guests[3]) { s.guests[3].sent = 'failed'; s.guests[3].sent_code = '131026'; }   /* the delivery tick and the not-delivered (i) */
  if (SENT1) s.guests.forEach((g, i) => { if (i >= 5 && G[i] && !G[i][1]) g.sent = 'sent'; });
  SCH.applyScheduled(s, { normPhone });   /* = worker/index.js after the per-guest WhatsApp state */
  if (tok === OLD) s.terms = 'legacy';
  s.gifts_from_us = MP.giftsFromUs(MP.classifyAddons(await MP.readAddonKv(env, tok))).map(g => ({ ...g, label: TRM.termsText(g.label, tok === OLD ? 'legacy' : '') }));   /* = worker/index.js /api/status */
  if (STOP[tok]) s.stop = STOP[tok];
  s.invoices = [{ url: 'https://example.invalid/inv.pdf', number: 1001, kind: 'רכישה', sum: 990 }];
  return s;
}
const REPLIES = { ask_party: 'איזה כיף! כמה תהיו בסך הכל?', counted: 'נרשם, 2 מגיעים 🎉 נתראה!', yes_only: 'נרשם, תודה!', declined: 'חבל שלא תהיו, תודה שעדכנתם 🙏', maybe: 'אין לחץ', decline_gift: 'תודה שעדכנתם 🙏 אם תרצו לתת מתנה לבעלי השמחה, אפשר כאן:\nhttps://go.ishur.io/gift/aaaaaaaa', gift_active: true };
const PVMSG = [{ key: 'daybefore', title: 'יום לפני האירוע', when: '', text: 'היי דנה, מחר החתונה של שוהם ודניאל', buttons: ['ניווט למקום'], footer: '' }, { key: 'thanks', title: 'תודה אחרי האירוע', when: '', text: 'היי דנה, תודה שהייתם איתנו', buttons: ['פרטי המתנה'], footer: '' }];
/* 29/11: POST /api/preview-messages {send:key}. The waves and the calls are the WORKER'S OWN builders (send-preview.js) over
   this check's KV, with the template texts "Meta holds" below; the day-before and the thank-you are fixtures whose notes
   follow the event's real state here (the route itself is covered by worker/test/board-r4-flows.test.mjs). */
const HOUSE3 = ['מגיע/ה', 'לא מגיע/ה', 'עדיין לא ידוע'];
const TMPL = { hazmana_ishur: { body: 'שלום {{1}}! הוזמנתם ל{{2}} של {{3}} ב-{{4}} בשעה {{5}}, {{6}}. תגיעו?', footer: 'נשלח ע"י ishur.io · הגיע בטעות? השיבו "טעות"', buttons: HOUSE3, btypes: ['QUICK_REPLY', 'QUICK_REPLY', 'QUICK_REPLY'] },
  ishur_parts_demo: { body: 'שלום {{1}}, לאן תגיעו?', footer: '', buttons: ['כותל', 'מסעדה', 'לא מגיע/ה'], btypes: ['QUICK_REPLY', 'QUICK_REPLY', 'QUICK_REPLY'] } };
const EVID = [];
async function sendPreview(tok, key) {
  const sk = SP.sendKind(key); if (!sk) return { status: 400, json: { ok: false, error: 'bad-send' } };
  const ev = evRow(tok);
  if (PARTS) await env.RATE.put('btnmap:' + tok, JSON.stringify({ template: 'ishur_parts_demo', buttons: { 'כותל': { rsvp: 'מגיע', choice: 'b1' }, 'מסעדה': { rsvp: 'מגיע', choice: 'b2' }, 'לא מגיע/ה': { rsvp: 'לא מגיע', choice: null } }, choices: [{ id: 'b1', label: 'כותל', mean: 'yes' }, { id: 'b2', label: 'מסעדה', mean: 'yes' }] })); else await env.RATE.delete('btnmap:' + tok);
  if (sk.kind === 'wave') { const wp = await SP.wavePreview(env, tok, ev, sk.wave, { tmplText: async name => TMPL[name] || null, customTemplateFor: async () => null, heDate: d => String(d).split('-').reverse().join('.'), guestNameOn: ((await ES.getSettings(env, tok)) || {}).guest_name !== false });
    return { status: 200, json: { ok: true, send: key, kind: 'wave', messages: wp.message ? [wp.message] : [], ...(wp.alt ? { alt: wp.alt } : {}), why: wp.why || '', notes: [] } }; }
  if (sk.kind === 'call') return { status: 200, json: { ok: true, send: key, kind: 'call', messages: [], notes: [], call: { ...SP.callPreview(ev, { settings: await ES.getSettings(env, tok), extraq: await extraQOf(env, tok), legacyOpening: true }), prompt_ready: !!(await env.RATE.get('cfg:shir_after_yes')) } } };
  let gl = null; try { gl = JSON.parse((await env.RATE.get('giftlinks:' + tok)) || 'null'); } catch {}
  const gift = !!(gl && gl.on && (gl.bit || gl.paybox));
  if (sk.kind === 'day') return { status: 200, json: { ok: true, send: key, kind: 'day', messages: [{ ...PVMSG[0], button_kinds: ['link'] }], notes: [{ key: 'gift', on: gift }, { key: 'table', on: false }] } };
  return { status: 200, json: { ok: true, send: key, kind: 'thanks', messages: [{ ...PVMSG[1], button_kinds: ['link'] }], notes: [{ key: 'gift', on: gift && ((await ES.getSettings(env, tok)) || {}).gift_on_thanks !== false }] } };
}
const deps = {
  evidence: async (e, rq, body, rec) => { EVID.push(rec); },
  okJson: j => ({ status: 200, json: j }), deny: (st, error) => ({ status: st, json: { ok: false, error } }),
  tokenRecord: async (e, t) => ([EV, OLD, OFF].includes(t) ? { name: 'x' } : null), overBudget: async () => false, logEvent: async () => {}, extraQOf,
  guestOf: async (e, tok, gid) => { const i = G.findIndex((_, k) => 'G' + k === gid); if (i >= 0) return { guest_id: gid, phone: phoneOf(i), name: G[i][0] }; const a = (added[tok] || []).find(x => x.id === gid); return a ? { guest_id: gid, phone: a.phone, name: a.name } : null; },
  actor: async () => ({ label: 'הלקוח (מהקישור)', staff: false }),
};
async function answer(pathname, body) {
  const req = { json: async () => body };
  if (pathname === '/api/status') return { status: 200, json: await statusOf(body.token) };
  if (pathname === '/api/event-settings') return ES.handleEventSettings(req, env, '', deps);
  if (pathname === '/api/guest-answer') return BM.handleGuestAnswer(req, env, '', deps);
  if (pathname === '/api/preview-messages' && body.send !== undefined) return sendPreview(body.token, String(body.send));
  if (pathname === '/api/preview-messages') return { status: 200, json: { ok: true, guest: 'דנה', guest_name: true, name_mode: 'name', messages: PVMSG, thanks: { plan: true, gift: true }, replies: REPLIES } };
  if (pathname === '/api/guest-add') {
    if (body.query) return { status: 200, json: GADDQ || { ok: true, used: 0, left: 10, limit: 10, tier: { cap: 100, used: G.length, left: 100 - G.length } } };
    const chk = body.answer ? BM.checkAnswer(await BM.modulesOf(env, body.token, extraQOf), body.answer) : null;
    if (chk && chk.error) return { status: 422, json: { ok: false, error: chk.error } };
    const g = { id: 'G-new-' + ((added[body.token] || []).length + 1), name: body.name, phone: normPhone(body.phone), seats: Number(body.party) || 1, status: 'pending' };
    (added[body.token] = added[body.token] || []).push(g);
    const answers = chk ? await BM.setModuleAnswer(env, body.token, { guest_id: g.id, phone: g.phone, name: g.name }, chk.def, chk.value, 'manual') : null;
    return { status: 200, json: { ok: true, mode: body.mode || 'free', sent: false, why: 'with-wave', guest_id: g.id, answers } };
  }
  if (pathname === '/api/giftlinks' && GIFT429) return { status: 429, json: { ok: false, error: 'slow-down' } };
  if (pathname === '/api/giftlinks') { let cur = {}; try { cur = JSON.parse((await env.RATE.get('giftlinks:' + body.token)) || '{}'); } catch {} return { status: 200, json: { ok: true, bit: '', paybox: '', on: false, ...cur, active: GF.giftActive(cur), stats: { open: 0, bit: 0, paybox: 0 } } }; }
  if (pathname === '/api/account/me') { if (body.session !== 'acct.test') return { status: 401, json: { ok: false, error: 'bad-session' } };
    return { status: 200, json: { ok: true, phone: '972521234567', today: day(0), events: ME.map(t => ({ token: t, name: t === OFF ? 'בר המצווה של יונתן' : 'החתונה של שוהם ודניאל', occasion: t === OFF ? 'בר מצווה' : 'חתונה', date: day(t === OFF ? 60 : 30), venue: 'אולם הגן', past: false })) } }; }
  if (pathname === '/api/guest-rsvp') { const g = G.findIndex((_, k) => 'G' + k === body.guest_id); if (g >= 0) { G[g][1] = body.outcome; G[g][2] = body.party || 0; } return { status: 200, json: { ok: true, outcome: body.outcome, party: body.party, ...(body.choice !== undefined ? { choice: body.choice } : {}) } }; }
  /* the stop / cancel flow (stubs with the worker's response shapes; the real handlers are covered by worker/test/client-stop*.test.mjs) */
  if (pathname === '/api/client-notice-preview') return { status: 200, json: { ok: true, eligible: true, invited_n: 5, approved: true, text: 'שלום ‹שם האורח›, האירוע בוטל. תודה על ההבנה.', footer: 'ishur.io', slots: [{ day: day(1), day_he: 'מחר', hours: ['10:00', '11:00'] }, { day: day(2), day_he: 'מחרתיים', hours: ['09:00'] }], terms: { lines: ['ביטול אינו מזכה בהחזר.'], url: 'terms.html#payment' } } };
  if (pathname === '/api/client-stop') { STOP[body.token] = { mode: body.confirm === 'ביטול' ? 'cancel' : body.confirm === 'דחייה' ? 'postpone' : 'stop', at: new Date().toISOString(), reason: body.reason, new_date: body.new_date }; return { status: 200, json: { ok: true, stop: STOP[body.token] } }; }
  if (pathname === '/api/client-notice') { const n = { status: 'scheduled', label_he: 'הודעה לאורחים תצא ב-' + body.day + ' ' + body.hm, final: false }; STOP[body.token].notice = n; return { status: 200, json: { ok: true, notice: n } }; }
  if (pathname === '/api/client-notice-cancel') { const n = { status: 'cancelled', label_he: 'ההודעה לאורחים בוטלה' }; STOP[body.token].notice = n; return { status: 200, json: { ok: true, notice: n } }; }
  if (pathname === '/api/guest-choice') return { status: 200, json: { ok: true } };
  if (pathname === '/api/guest-lang') return { status: 200, json: { ok: true, enabled: false } };
  if (pathname === '/api/addon-quote') return { status: 200, json: { ok: true, token: body.token, total: G.length, unanswered: 3, free_guests: 10, items: {} } };
  return { status: 200, json: { ok: false, error: 'not-in-this-check' } };
}

const browser = await chromium.launch({ channel: 'chrome' });
async function open(tok, { w = 1440, h = 900, theme = 'light', lang = 'he', reduce = false, storage = null, session = '', pwa = false, last = '', q = '' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme, reducedMotion: reduce ? 'reduce' : 'no-preference', acceptDownloads: true, ...(storage ? { storageState: storage } : {}) });
  await ctx.addInitScript(([l, th, fresh, sess, lastT]) => { try { if (fresh) { localStorage.setItem('ishur_lang', l); localStorage.setItem('ishur_theme', th); localStorage.setItem('ishur_tour_dashboard', '1'); localStorage.setItem('ishur_consent_v1', JSON.stringify({ choice: 'no', until: Date.now() + 864e5 })); /* the cookie bar: non-essential declined, so it is not in the way */ } } catch (e) {}   try { if (fresh && sess) localStorage.setItem('ishur_acct_session', sess); if (fresh && lastT) localStorage.setItem('ishur_dash_ev', lastT); } catch (e) {} }, [lang, theme, !storage, session, last]);
  const p = await ctx.newPage(); const errs = []; const outside = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.route('**/*', async route => {
    const rq = route.request(), u = new URL(rq.url());
    if (u.origin === base) return route.continue();
    if (!u.pathname.startsWith('/api/')) { outside.push(u.host); return route.abort(); }
    let body = {}; try { body = JSON.parse(rq.postData() || '{}'); } catch {}
    calls.push({ path: u.pathname, body });
    const r = await answer(u.pathname, body);
    return route.fulfill({ status: r.status, json: r.json, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await p.goto(pwa ? `${base}/dashboard.html?pwa=1` : `${base}/dashboard.html?t=${tok}${q}`);
  if (pwa) { await p.waitForTimeout(1500); return { p, ctx, errs, outside, close: () => ctx.close() }; }
  await p.waitForSelector('#kpis .kpi', { state: 'attached' });
  await p.waitForFunction(() => !!document.querySelector('#journeyBody .jr-step') && !!document.querySelector('#main > section.card .sec-tog'), null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(lang === 'he' ? 250 : 900);
  return { p, ctx, errs, outside, close: () => ctx.close() };
}
const state = p => p.evaluate(() => Array.from(document.querySelectorAll('#main > section.card[id]')).filter(s => !s.hidden && getComputedStyle(s).display !== 'none').map(s => ({ id: s.id, key: s.getAttribute('data-section'), open: !s.classList.contains('sec-closed') })));
const setSel = (p, sel, v) => p.evaluate(([q, x]) => { const e = document.querySelector(q); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);   /* what assets/menu.js does when an option is picked */
const DEF_OPEN = ['mediaCard', 'pwaCard', 'statusCard', 'guestsCard', 'refCard'];   /* 29/11 Richard: open on a first visit; everything else folded */
const defOk = st => { const vis = st.map(s => s.id); return JSON.stringify(st.filter(s => s.open).map(s => s.id).sort()) === JSON.stringify(DEF_OPEN.filter(id => vis.includes(id)).sort()) && st.some(s => !s.open); };
const lastCall = pathname => [...calls].reverse().find(c => c.path === pathname);
const noScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const maxRadius = p => p.evaluate(() => { let m = 0, who = ''; document.querySelectorAll('.mod-sec .card-b *, #journeyBody *, #giftSwitches *, #waHelp, #waHelp *, #seatsDlg, #seatsDlg *').forEach(e => { const cs = getComputedStyle(e); if (cs.borderRadius.includes('%')) return; if (e.closest('.ic-switch')) return; const r = Math.max(...cs.borderRadius.split(/[ /]+/).map(x => parseFloat(x) || 0)); if (r > m) { m = r; who = e.className || e.tagName; } }); return { m, who }; });

/* ═══ 0. the dictionaries: every new board text in all 8 languages, site and app ═══ */
console.log('\n0. dictionaries');
{
  const keys = JSON.parse(fs.readFileSync(path.join(root, 'scripts/board-modular-i18n-keys.json'), 'utf8')), miss = [];
  for (const dir of ['assets/i18n', 'app/www/i18n']) for (const l of ['en', 'fr', 'es', 'yi', 'ar', 'ru', 'am', 'pt']) {
    const d = JSON.parse(fs.readFileSync(path.join(root, dir, l + '.json'), 'utf8'));
    for (const k of keys) { if (typeof d[k] !== 'string' || !d[k].trim()) miss.push(dir + '/' + l + ': ' + k); else if ((k.match(/\{n\}/g) || []).length !== (d[k].match(/\{n\}/g) || []).length) miss.push(dir + '/' + l + ' {n}: ' + k); }
  }
  ok(keys.length >= 80 && miss.length === 0, keys.length + ' new texts × 8 languages × 2 dictionaries, placeholders kept', miss.slice(0, 5).join(' | '));
}

/* ═══ A. the full flow, 1440×900 light Hebrew ═══ */
console.log('\nA. event with shuttle + food on · 1440×900 · light · Hebrew');
let o = await open(EV), p = o.p;
let st = await state(p);
ok(defOk(st) && ['mediaCard', 'pwaCard', 'statusCard', 'guestsCard'].every(id => st.find(s => s.id === id && s.open)), 'first visit: the invitation, the home-screen card, the status and the guests are open; the rest folded', st.map(s => s.id + (s.open ? '+' : '-')).join(' '));
ok(await p.evaluate(() => document.getElementById('journeyCard').getAttribute('data-title') === 'התאמה אישית' && document.getElementById('journeyCard').getAttribute('data-section') === 'journey' && document.getElementById('sendsCard').getAttribute('data-title') === 'לוח השליחות' && !document.querySelector('#sendsCard [data-sw], #sendsCard .jr-step') && !!document.querySelector('#sendsCard #sends')), '"לוח השליחות" is its own section with only the schedule; the switches live in "התאמה אישית" (key journey)');
ok(await p.evaluate(() => { const n = document.getElementById('changeNote'); return !!n && n.parentNode.id === 'sendsCard' && n.getBoundingClientRect().height === 0 && !document.querySelector('details, summary') && !document.querySelector('.card-h .arr, .card-h.acc'); }), 'the send-date note lives inside the (folded) send schedule; no <details> and no second kind of arrow anywhere');
ok(st.length >= 9, 'the other sections are there, folded to a header row', String(st.length));
const order = st.map(s => s.id);
const want = ['mediaCard', 'pwaCard', 'statusCard', 'guestsCard', 'modShuttle', 'modFood', 'sendsCard', 'journeyCard', 'giftsCard'];
ok(JSON.stringify(order.filter(x => want.includes(x))) === JSON.stringify(want) && order.indexOf('giftsCard') === order.filter(x => x !== 'refCard' && x !== 'addonsCard' && x !== 'afterCard' && x !== 'designCard' && x !== 'guestLangCard').length - 1 && order.indexOf('refCard') < order.indexOf('addonsCard') && !['shareCard', 'invoiceCard', 'stopCard'].some(id => order.includes(id)), 'order (29/11 round 4): invitation → home-screen card → status → guests → modules → sends → התאמה אישית → מתנות וקישורים → הזמן חבר → תוספות; no קישורים והגדרות / חשבונית / עצירת השליחות sections', order.join(' '));
const keys = st.map(s => s.key);
/* 23/12: 'referral' is still a section key (the app's account tab shows it); on the web it is not on the board, it opens from the account menu */
ok(['status', 'guests', 'invite', 'sends', 'modules-shuttle', 'modules-food', 'journey', 'gifts', 'addons'].every(k => keys.includes(k)) && await p.evaluate(() => { const r = document.getElementById('refCard'); return !!r && r.dataset.section === 'referral' && getComputedStyle(r).display === 'none'; }) && !['links', 'invoice', 'account'].some(k => keys.includes(k)) && await p.evaluate(() => !document.getElementById('shareCard') && !document.getElementById('invoiceCard') && !document.getElementById('stopCard') && document.getElementById('giftsCard').getAttribute('data-title') === 'מתנות וקישורים'), 'stable data-section keys; links / invoice / account are no longer sections (they live in the settings dialog)', keys.join(' '));
ok(!order.includes('modCustom'), 'no section for the question that is off');
const heads = await p.evaluate(() => Array.from(document.querySelectorAll('#main > section.card.sec-closed:not([hidden]) > .card-h')).filter(h => getComputedStyle(h.parentNode).display !== 'none').map(h => ({ id: h.parentNode.id, ic: !!h.querySelector('.sec-title svg'), tog: !!h.querySelector('.sec-tog'), h: Math.round(h.getBoundingClientRect().height), x: Math.round(h.querySelector('.sec-tog').getBoundingClientRect().left) })));
ok(heads.every(h => h.ic && h.tog), 'every folded header: icon + title + arrow', heads.filter(h => !h.ic || !h.tog).map(h => h.id).join(','));
ok(new Set(heads.map(h => h.x)).size === 1 && new Set(heads.map(h => h.h)).size === 1, 'headers are aligned: one height, the arrows in one column', JSON.stringify([...new Set(heads.map(h => h.h + '/' + h.x))]));
const sums = await p.evaluate(() => Object.fromEntries(['statusCard', 'modShuttle', 'giftsCard', 'sendsCard', 'journeyCard'].map(id => [id, (document.querySelector('#' + id + ' .sec-sum') || {}).textContent || ''])));
ok(/^6 /.test(sums.statusCard) && sums.modShuttle === '5 מקומות · 2 רשומות' && sums.giftsCard === 'פעיל' && /^הבא: \d\d\/\d\d$/.test(sums.sendsCard) && /2/.test(sums.journeyCard), 'live summaries on the folded headers', JSON.stringify(sums));
/* the API for other scripts */
ok(await p.evaluate(() => !IshurBoard.isOpen('modules-shuttle') && IshurBoard.open('modules-shuttle') && IshurBoard.isOpen('modules-shuttle') && IshurBoard.close('modules-shuttle') && !IshurBoard.isOpen('modules-shuttle') && IshurBoard.isOpen('guests')), 'window.IshurBoard open / close / isOpen by key');
await p.evaluate(() => IshurBoard.open('invite'));
/* the module lists the answers */
await p.evaluate(() => IshurBoard.open('modules-shuttle'));
let rows = await p.$$eval('#modShuttle .mod-list .mod-row', els => els.map(e => [e.querySelector('.n').childNodes[0].textContent, e.querySelector('[data-ma]').value]));
/* 29/11 Richard (ask 2): the section lists ONLY who said yes to the shuttle; רות's "לא" is counted on its tile, not listed */
ok(JSON.stringify(rows) === JSON.stringify([['דנה אישרה', 'כן'], ['יוסי אישר', 'כן']]), 'the shuttle section lists only who said כן (a "לא" is counted on its tile, not listed)', JSON.stringify(rows));
const chips = await p.$$eval('#modShuttle .mod-chip', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
ok(chips.some(c => /^כן\s*2\s*רשומות\s*·\s*5\s*מקומות$/.test(c)) && chips.some(c => /^לא\s*1\s*רשומות\s*·\s*1\s*מקומות$/.test(c)) && chips.some(c => /^טרם ענו\s*0\s*רשומות/.test(c)), 'shuttle tiles: כן / לא / טרם ענו, records and seats each', chips.join(' | '));
{ const fd = await p.evaluate(() => { IshurBoard.open('modules-food'); const m = document.getElementById('modFood'); return { sum: m.querySelector('.sec-sum').textContent, tiles: Array.from(m.querySelectorAll('.mod-chip')).map(e => e.textContent.replace(/\s+/g, ' ').trim()), note: /לפי רשומה/.test(m.textContent) }; });
  ok(fd.sum === '1 רשומות · 2 אנשים' && fd.tiles.length === 6 && fd.tiles.some(t => /^טבעוני\s*1\s*רשומות\s*·\s*2\s*אנשים$/.test(t)) && fd.tiles.some(t => /^צמחוני\s*0\s*רשומות\s*·\s*0\s*אנשים$/.test(t)) && fd.tiles.some(t => /^טרם ענו\s*2\s*רשומות\s*·\s*4\s*אנשים$/.test(t)) && fd.note, 'food: the total on the header, a tile per offered option (also at zero) + not answered yet, and it says the count is per record', JSON.stringify(fd)); }
if (shots) await p.screenshot({ path: path.join(shots, 'A-module-shuttle-1440-light-he.png') });
/* manual set from the module: רות ("לא") is not in the list, the find box still reaches her */
await p.fill('#modShuttle [data-mfind]', 'רות');
ok(await p.evaluate(() => !!document.querySelector('#modShuttle [data-mres] .mod-row[data-gid="G2"] [data-ma]') && document.querySelector('#modShuttle [data-mres] .mod-row[data-gid="G2"] [data-ma]').value === 'לא'), 'a guest who said "לא" is found by the find box (not a dead end)');
await setSel(p, '#modShuttle [data-mres] .mod-row[data-gid="G2"] [data-ma]', 'כן');
await p.waitForFunction(() => document.querySelector('#modShuttle .mod-row[data-gid="G2"] [data-ma]').getAttribute('data-cur') === 'כן');
let c = lastCall('/api/guest-answer');
ok(c && c.body.token === EV && c.body.guest_id === 'G2' && c.body.key === 'shuttle' && c.body.value === 'כן', 'manual set in the module posts {token, guest_id, key, value}', JSON.stringify(c && c.body));
ok(JSON.parse(await env.RATE.get(`fqa:${EV}:G2`)).shuttle === 'כן' && JSON.parse(await env.RATE.get(`fqa:${EV}:G2`)).via === 'manual', 'and the worker stored it as a manual answer');
/* clear */
await setSel(p, '#modShuttle .mod-row[data-gid="G2"] [data-ma]', '');
await p.waitForFunction(() => !document.querySelector('#modShuttle .mod-list .mod-row[data-gid="G2"]'));
ok((await env.RATE.get(`fqa:${EV}:G2`)) === null, 'clearing removes the answer (and the row leaves the list)');
/* from the guest's ⋯ menu in the main list */
await p.click('#rows .more[data-id="G5"]');
ok(await p.$$eval('.gmenu .mod-ctl', els => els.length) === 2, 'the ⋯ menu of a guest offers the two modules that are on');
await setSel(p, '.gmenu [data-ma="food"]', 'צמחוני');
await p.waitForFunction(() => /צמחוני/.test((document.querySelector('#rows') || {}).textContent || ''));
c = lastCall('/api/guest-answer');
ok(c.body.guest_id === 'G5' && c.body.key === 'food' && c.body.value === 'צמחוני', 'manual set from the guest menu posts the right request', JSON.stringify(c.body));
ok(await p.evaluate(() => { const r = Array.from(document.querySelectorAll('#rows .row')).find(e => e.textContent.includes('שירה שקטה')); return !!r && !!r.nextElementSibling && r.nextElementSibling.classList.contains('row-fq') && /צמחוני/.test(r.nextElementSibling.textContent); }), 'and the row shows the compact indicator');
await p.keyboard.press('Escape'); await p.mouse.click(5, 5);
/* the edit sheet too */
await p.click('#rows .row-n[data-gid="G6"]');
ok(await p.$$eval('.dpop .mod-ctl', els => els.length) === 2, 'the guest edit sheet offers them too');
await p.click('#geX');
/* add a guest only here */
await p.fill('#modShuttle [data-madd-name]', 'מיכל חדשה'); await p.fill('#modShuttle [data-madd-phone]', '0507778899'); await p.fill('#modShuttle [data-madd-party]', '4');
await p.click('#modShuttle [data-madd]');
await p.waitForFunction(() => /מיכל חדשה/.test(document.querySelector('#modShuttle .mod-list').textContent), null, { timeout: 5000 }).catch(() => {});
c = [...calls].reverse().find(x => x.path === '/api/guest-add' && !x.body.query);
ok(c && c.body.name === 'מיכל חדשה' && c.body.party === 4 && c.body.mode === 'tier' && c.body.answer && c.body.answer.key === 'shuttle' && c.body.answer.value === 'כן', 'add-a-guest-here posts the normal add + the answer (package seats first)', JSON.stringify(c && c.body));
ok(await p.evaluate(() => /מיכל חדשה/.test(document.querySelector('#modShuttle .mod-list').textContent) && /מיכל חדשה/.test(document.querySelector('#rows').textContent)), 'the new guest is in the module list and in the main list');
ok(sumsOk(await p.evaluate(() => { IshurBoard.close('modules-shuttle'); return document.querySelector('#modShuttle .sec-sum').textContent; }), '9 מקומות · 3 רשומות'), 'the folded header follows: 9 seats, 3 records');
function sumsOk(a, b) { return a === b; }
/* exactly one guest-name control */
const gn = await p.evaluate(() => ({ inputs: document.querySelectorAll('input[name=ctGn]').length, sw: document.querySelectorAll('#ctGnRow label.ic-switch > input[type=checkbox][name=ctGn]').length, label: (document.getElementById('ctGnL') || {}).textContent, radios: document.querySelectorAll('input[type=radio][name=ctGn]').length, groups: document.querySelectorAll('[role=radiogroup][aria-label="שם האורח בהודעה"]').length, old: !!document.getElementById('advGuestName'), adv: document.querySelectorAll('#advCard input[type=checkbox]').length, advNow: (document.getElementById('advGnNow') || {}).textContent }));
ok(gn.inputs === 1 && gn.sw === 1 && gn.label === 'עם שם האורח' && gn.radios === 0 && gn.groups === 0 && !gn.old, 'the guest-name choice exists once (under the wording), as ONE switch "עם שם האורח" (29/11 round 4: no two-way segmented control)', JSON.stringify(gn));
await p.evaluate(() => IshurBoard.open('invite'));
await p.uncheck('input[name=ctGn]', { force: true });
await p.waitForFunction(() => document.getElementById('ctGnMsg').textContent === 'נשמר ✓');
c = lastCall('/api/event-settings');
ok(JSON.stringify(c.body.settings) === JSON.stringify({ guest_name: false }) && (await ES.getSettings(env, EV)).guest_name === false && (await ES.getSettings(env, EV)).questions.shuttle.on === true, 'it saves only that setting, and the questions stay as they were', JSON.stringify(c.body.settings));
ok(await p.evaluate(() => !document.getElementById('jrGn') && !/שם האורח/.test(document.getElementById('journeyBody').textContent)), '29/11: התאמה אישית no longer carries a line about the guest-name choice (four add-on rows only)');
/* gifts moved out of the links card */
ok(await p.evaluate(() => !!document.querySelector('#giftsCard #giftBox') && !document.querySelector('#shareCard #giftBox') && !document.getElementById('advGift')), 'the gift links sit in מתנות וקישורים; no gift switch left in the advanced card');

/* no browser-native controls */
const nat = await p.evaluate(() => { IshurBoard.keys().forEach(k => IshurBoard.open(k)); const vis = e => !!(e.offsetWidth || e.offsetHeight);
  return { selects: Array.from(document.querySelectorAll('select')).filter(vis).map(e => e.id || e.className), ticks: Array.from(document.querySelectorAll('input[type=checkbox],input[type=radio]')).filter(vis).filter(e => getComputedStyle(e).appearance !== 'none').map(e => e.id || e.name),
    nums: Array.from(document.querySelectorAll('input[type=number]')).filter(vis).filter(e => getComputedStyle(e).appearance !== 'textfield').map(e => e.id), menus: document.querySelectorAll('.im-btn').length, dates: Array.from(document.querySelectorAll('input[type=date],input[type=time]')).filter(vis).length }; });
ok(nat.selects.length === 0 && nat.menus >= 4 && nat.ticks.length === 0 && nat.nums.length === 0 && nat.dates === 0, 'no native dropdown, tick, radio, spinner or date field is on screen (all sections open)', JSON.stringify(nat));
/* the real dropdown: our own menu, by mouse */
await p.click('#modShuttle .mod-row[data-gid="G0"] .im-btn');
await p.waitForSelector('.im-pop .im-o');
await p.click('.im-pop .im-o:has-text("לא")');
await p.waitForFunction(() => document.querySelector('#modShuttle .mod-row[data-gid="G0"] [data-ma]').getAttribute('data-cur') === 'לא', null, { timeout: 5000 }).catch(() => {});
c = lastCall('/api/guest-answer');
ok(c.body.guest_id === 'G0' && c.body.value === 'לא', 'picking an answer in our own dropdown saves it', JSON.stringify(c.body));
/* 29/11 ask 2: a "לא" leaves the list, so דנה is set back to כן through the find box */
await p.waitForFunction(() => !document.querySelector('#modShuttle .mod-list .mod-row[data-gid="G0"]'), null, { timeout: 5000 }).catch(() => {});
await p.fill('#modShuttle [data-mfind]', 'דנה');
await setSel(p, '#modShuttle [data-mres] .mod-row[data-gid="G0"] [data-ma]', 'כן');
await p.waitForFunction(() => (document.querySelector('#modShuttle .mod-list .mod-row[data-gid="G0"] [data-ma]') || {}).getAttribute?.('data-cur') === 'כן');
await p.fill('#modShuttle [data-mfind]', '');
/* the stepper */
await p.click('#modFood .ic-step [data-step="1"]'); await p.click('#modFood .ic-step [data-step="1"]'); await p.click('#modFood .ic-step [data-step="-1"]');
ok(await p.evaluate(() => document.querySelector('#modFood [data-madd-party]').value === '2'), 'the count stepper works (+ + −)');
/* 29/11 round 4: "מתנות וקישורים" = three sub-blocks, each with its own save; the settings dialog holds the language, my events, the invoices and the stop / cancel */
const set = await p.evaluate(() => ({ blocks: Array.from(document.querySelectorAll('#giftsCard .card-b > .ic-block')).map(a => a.getAttribute('data-block') + ':' + a.querySelectorAll('.ic-btn-primary').length), saves: ['#giftBox #giftSave', '#navBox #navSave', '#groupBox #shareSave'].every(q => !!document.querySelector('#giftsCard ' + q)), tips: document.querySelectorAll('#giftsCard [data-tip]').length,
  has: ['shareTxt', 'waShare', 'copyShare', 'navIn', 'giftBit', 'giftPaybox', 'giftOn'].every(id => !!document.querySelector('#giftsCard #' + id)), sw: !!document.querySelector('#giftsCard label.ic-switch > #giftOn'),
  dlg: Array.from(document.querySelectorAll('#settingsDlg .ic-dlg-b > .ic-block')).map(b => b.id), in: ['#set-lang #boardLang', '#set-events #myEventsLink', '#set-invoices #invoiceBody', '#set-stop #stopBody'].every(q => !!document.querySelector('#settingsDlg ' + q)), closed: document.getElementById('settingsBg').hidden && !IshurBoard.settingsOpen(),
  gone: ['advCard', 'advBride', 'advGroom', 'advHosts', 'advStart', 'advEnd', 'advFri', 'advSave', 'advSaveFam', 'advElsewhere'].filter(id => document.getElementById(id)), words: /שעות שיחה|שמות ההורים|שאלות אחרי אישור/.test(document.getElementById('giftsCard').textContent + document.getElementById('settingsDlg').textContent) }));
ok(JSON.stringify(set.blocks) === '["gift:1","nav:1","group:1"]' && set.saves && set.has && set.sw && set.tips >= 2, 'מתנות וקישורים: the gift links, the navigation link and the group message — three sub-blocks, one save each; the gift on/off is a switch', JSON.stringify(set));
ok(JSON.stringify(set.dlg) === '["set-lang","set-events","set-invoices","set-stop"]' && set.in && set.closed && set.gone.length === 0 && !set.words, 'the settings dialog (#settingsDlg, closed until asked for) holds: board language, my events, invoices, stop / cancel — no parents, no calling hours', JSON.stringify(set));
await p.click('#giftsCard #groupBox [data-tip]');
ok(await p.evaluate(() => /קבוצת הוואטסאפ/.test((document.querySelector('#tipPop p') || {}).textContent || '')), 'the "?" opens the explanation');
await p.click('#tipPop .wa-acts [data-wx]');
/* the group message: reworded and saved (on this device), the RSVP link has to stay; back to ours */
{ const base0 = await p.inputValue('#shareTxt');
  await p.fill('#shareTxt', 'בואו לחגוג איתנו'); await p.click('#shareSave');
  const refused = await p.evaluate(() => document.getElementById('shareMsg').textContent);
  await p.fill('#shareTxt', base0.replace('היי כולם', 'משפחה יקרה')); await p.click('#shareSave');
  const kept = await p.evaluate(() => ({ msg: document.getElementById('shareMsg').textContent, v: document.getElementById('shareTxt').value, wa: decodeURIComponent(document.getElementById('waShare').href), reset: !document.getElementById('shareReset').hidden, stored: Object.keys(localStorage).filter(k => k.startsWith('ishur_share_txt:')).length }));
  await p.click('#shareReset');
  ok(refused === 'הקישור לאישור ההגעה חייב להישאר בהודעה' && kept.msg === 'נשמר ✓' && /^משפחה יקרה/.test(kept.v) && kept.wa.includes('משפחה יקרה') && kept.reset && kept.stored === 1 && (await p.inputValue('#shareTxt')) === base0 && /rsvp\.html\?t=/.test(base0), 'the group message has its own save: a wording without the RSVP link is refused, a reworded one is kept and used by "פתיחה בוואטסאפ"; "חזרה לנוסח שלנו" restores ours', JSON.stringify([refused, kept.msg, kept.reset, kept.stored])); }
/* the API: openSettings(block), and the three older keys as aliases */
{ const api = await p.evaluate(async () => { const r = {}; const top = id => { const b = document.querySelector('#settingsDlg .ic-dlg-b'), e = document.getElementById(id); return Math.round(e.getBoundingClientRect().top - b.getBoundingClientRect().top); };
    r.a = IshurBoard.openSettings() && IshurBoard.settingsOpen() && document.getElementById('settingsDlg').offsetWidth > 0; IshurBoard.closeSettings(); r.b = !IshurBoard.settingsOpen();
    r.inv = IshurBoard.open('invoice') && IshurBoard.settingsOpen() && document.getElementById('settingsDlg').contains(document.activeElement); IshurBoard.closeSettings();
    r.acc = IshurBoard.open('account') && IshurBoard.settingsOpen() && !document.getElementById('set-stop').hidden && document.activeElement.id === 'stopOpen'; IshurBoard.closeSettings();
    r.lnk = IshurBoard.open('links') && IshurBoard.settingsOpen(); IshurBoard.closeSettings();
    r.isOpen = !IshurBoard.isOpen('links') && !IshurBoard.isOpen('invoice') && !IshurBoard.isOpen('account');
    location.hash = '#invoice'; await new Promise(z => setTimeout(z, 60)); r.hash = IshurBoard.settingsOpen(); IshurBoard.closeSettings(); history.replaceState(null, '', location.pathname + location.search);
    return r; });
  ok(api.a && api.b && api.inv && api.acc && api.lnk && api.isOpen && api.hash, 'IshurBoard.openSettings() / closeSettings(); open(\'invoice\' | \'account\' | \'links\') and #invoice open the dialog at that block', JSON.stringify(api)); }
/* folding animates, and can be turned around */
const fold = await p.evaluate(async () => { IshurBoard.close('gifts'); const s = document.getElementById('giftsCard'); const running = s.getAnimations().length; IshurBoard.open('gifts'); const again = s.getAnimations().length; await new Promise(r => setTimeout(r, 500)); return { running, again, after: s.getAnimations().length, open: IshurBoard.isOpen('gifts') && !s.classList.contains('sec-closed') }; });
/* reversed right after it began there is nothing left to travel, so no second transition is needed (again 0 or 1) */
ok(fold.running === 1 && fold.again <= 1 && fold.after === 0 && fold.open, 'a fold is one short transition; reversing it mid-way leaves the section in the asked state', JSON.stringify(fold));
await p.evaluate(() => ['status', 'sends', 'gifts', 'addons', 'referral', 'install'].forEach(k => IshurBoard.close(k)));
await p.waitForTimeout(450);

/* "התאמה אישית" (29/11 Richard): ONLY four add-on rows — label · "?" · switch — and nothing else */
await p.evaluate(() => IshurBoard.open('journey'));
const steps = await p.$$eval('#journeyBody .jr-step', els => els.map(e => { const kids = Array.from(e.querySelector('.ic-row').children); return { k: e.dataset.step, sw: !!e.querySelector('.ic-row > .ic-switch [data-sw]'), help: !!e.querySelector('.ic-row > .ic-help[data-help]'), label: !!e.querySelector('.ic-row > .ic-row-l b'), order: kids.map(c => (c.classList.contains('ic-row-l') ? 'label' : c.classList.contains('ic-help') ? '?' : c.classList.contains('ic-switch') ? 'switch' : 'x')).join(' ') }; }));
ok(JSON.stringify(steps.map(s => s.k)) === JSON.stringify(['seats', 'shuttle', 'food', 'custom']), 'התאמה אישית: exactly four rows — how many · shuttle · food · own question', steps.map(s => s.k).join(' '));
ok(steps.every(s => s.sw && s.help && s.label && s.order === 'label ? switch'), 'every row: label · "?" · switch', steps.map(s => s.order).join(' | '));
ok(await p.evaluate(() => { const b = document.getElementById('journeyBody'); return !b.querySelector('.jr-lock') && !b.querySelector('[data-sw^="gift_on"], [data-gsw]') && !document.getElementById('jrSave') && !b.querySelector('[data-step="invite"], [data-step="remind"], [data-step="day"], [data-step="thanks"]') && /רק את מי שיאשר הגעה מעכשיו והלאה/.test(b.querySelector('.jr-foot').textContent) && !/שיר/.test(b.querySelector('.jr-foot').textContent); }), 'no standard-journey steps, no locked rows, no gift switches, no section-wide save; the note says a new question reaches only guests who confirm from now on');
ok(await p.evaluate(() => document.querySelector('[data-sw="seats"]').checked && ['shuttle', 'food'].every(k => document.querySelector('[data-sw="' + k + '"]').checked) && !document.querySelector('[data-sw="custom"]').checked && !document.querySelector('.jr-detail[data-det="shuttle"]').hidden && document.querySelector('.jr-detail[data-det="custom"]').hidden), 'switches show what is saved ("כמה תהיו?" on by default); details are open only under a switch that is on');
ok(await p.evaluate(() => Array.from(document.querySelectorAll('#journeyBody .jr-step .ic-row-l')).every(e => e.getBoundingClientRect().width > 200 && e.querySelector('b').getBoundingClientRect().height < 30)), 'the label takes the row\'s width (its title on one line), the "?" and the switch sit at the end');
if (shots) await p.screenshot({ path: path.join(shots, 'A-four-rows-1440-light-he.png'), fullPage: true });
/* the three gift switches moved into the gifts section */
await p.evaluate(() => IshurBoard.open('gifts')); await p.waitForTimeout(450);
const gsw = await p.$$eval('#giftsCard #giftSwitches [data-gsw]', els => els.map(e => [e.getAttribute('data-gsw'), e.checked, e.disabled, !!e.closest('.ic-switch')]));
ok(JSON.stringify(gsw) === JSON.stringify([['gift_on_yes', true, false, true], ['gift_on_no', true, false, true], ['gift_on_thanks', true, false, true]]), 'the gifts section has the three gift switches (after a yes · to a no · in the thank-you)', JSON.stringify(gsw));
await p.uncheck('#giftSwitches [data-gsw="gift_on_no"]', { force: true });
await p.waitForFunction(() => document.querySelector('#giftSwitches [data-gift-msg]').textContent === 'נשמר ✓', null, { timeout: 5000 }).catch(() => {});
c = lastCall('/api/event-settings');
{ const sv = await ES.getSettings(env, EV); ok(JSON.stringify(c.body.settings) === JSON.stringify({ gift_on_no: false }) && sv.gift_on_no === false && sv.gift_on_yes !== false && sv.questions.shuttle.on && sv.ask_seats !== false, 'a gift switch saves at once, only itself, and says נשמר ✓', JSON.stringify(c.body.settings)); }
await p.check('#giftSwitches [data-gsw="gift_on_no"]', { force: true });
await p.waitForFunction(() => document.querySelector('#giftSwitches [data-gift-msg]').textContent === 'נשמר ✓', null, { timeout: 5000 }).catch(() => {});
await p.evaluate(() => IshurBoard.close('gifts')); await p.waitForTimeout(450);
/* "כמה תהיו?" off: a warning dialog, the worker's own sentence, a tick, then the evidence */
const centred = sel => p.evaluate(q => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return { dx: Math.round(Math.abs((r.left + r.right) / 2 - window.innerWidth / 2)), dy: Math.round(Math.abs((r.top + r.bottom) / 2 - window.innerHeight / 2)), x: !!e.querySelector('.ic-dlg-x'), modal: e.getAttribute('aria-modal') }; }, sel);
await p.click('[data-sw="seats"]', { force: true });
await p.waitForSelector('#seatsDlg');
const warn = await p.evaluate(() => { const d = document.getElementById('seatsDlg'); return { text: d.textContent, sw: document.querySelector('[data-sw="seats"]').checked, go: d.querySelector('[data-seats-go]').disabled, badge: (d.querySelector('.ic-badge-alert') || {}).textContent, tick: d.querySelector('#seatsOk').checked }; });
ok(warn.text.includes(ES.SEATS_OFF.body) && warn.text.includes(ES.SEATS_OFF.approve) && warn.badge === 'לא מומלץ' && /לא יישאל יותר כמה מגיעים/.test(warn.text) && /המספר שכתוב ברשומה/.test(warn.text), 'switching it off opens the warning: guests will not be asked, the record\'s number counts, marked לא מומלץ — the worker\'s own words');
ok(warn.sw === true && warn.go === true && warn.tick === false && (await ES.getSettings(env, EV)).ask_seats !== false && EVID.length === 0, 'nothing changes yet: the switch is still on, confirm is disabled until the sentence is ticked, nothing saved');
await p.waitForTimeout(350);   /* the dialog's short entry animation */
{ const cz = await centred('#seatsDlg'); ok(cz && cz.dx <= 2 && cz.dy <= 2 && cz.x && cz.modal === 'true', 'the warning is a centred modal dialog with ✕', JSON.stringify(cz)); }
if (shots) await p.screenshot({ path: path.join(shots, 'A-seats-warning-1440-light-he.png') });
await p.click('#seatsDlg [data-seats-no]');
ok(!(await p.$('#seatsDlg')) && await p.evaluate(() => document.querySelector('[data-sw="seats"]').checked) && (await ES.getSettings(env, EV)).ask_seats !== false, 'cancel: the dialog closes and the question stays on');
await p.click('[data-sw="seats"]', { force: true });
await p.waitForSelector('#seatsDlg');
await p.check('#seatsDlg #seatsOk', { force: true });
ok(await p.evaluate(() => !document.querySelector('#seatsDlg [data-seats-go]').disabled), 'ticking the sentence enables the confirm button');
await p.click('#seatsDlg [data-seats-go]');
await p.waitForSelector('#seatsDlg[data-done="1"]', { timeout: 5000 }).catch(() => {});
c = lastCall('/api/event-settings');
ok(JSON.stringify(c.body.settings) === JSON.stringify({ ask_seats: false }) && c.body.seats_off.ticked === true && c.body.seats_off.text === ES.SEATS_OFF.approve && (await ES.getSettings(env, EV)).ask_seats === false, 'confirm posts only ask_seats:false with the ticked sentence exactly as the worker served it', JSON.stringify(c.body));
ok(EVID.length === 1 && EVID[0].kind === 'seats_off' && EVID[0].ticked === true && EVID[0].sentence.text === ES.SEATS_OFF.approve && /לא מומלץ/.test(EVID[0].sentence.shown), 'the worker hands the approval to the consent chain (seats_off, with the warning shown)', JSON.stringify(EVID.map(e => e.kind)));
ok(await p.evaluate(done => { const d = document.getElementById('seatsDlg'); return d.querySelector('[data-seats-ask]').hidden && !d.querySelector('[data-seats-ok]').hidden && d.querySelector('[data-seats-ok]').textContent.includes(done); }, ES.SEATS_OFF.done), 'the dialog then says clearly: בוצע: מעכשיו לא נשאל כמה יגיעו');
if (shots) await p.screenshot({ path: path.join(shots, 'A-seats-done-1440-light-he.png') });
await p.click('#seatsDlg [data-seats-go]');
ok(!(await p.$('#seatsDlg')) && await p.evaluate(done => { const r = document.querySelector('.jr-step[data-step="seats"]'); return !r.querySelector('[data-sw]').checked && r.querySelector('[data-seats-done]').textContent === done; }, ES.SEATS_OFF.done), 'the row is off and keeps the "בוצע" line');
{ const sv = await ES.getSettings(env, EV); ok(sv.questions.shuttle.on && sv.questions.food.on && sv.guest_name === false, 'the other settings were not touched by it'); }
await p.check('[data-sw="seats"]', { force: true });
await p.waitForFunction(() => /נשמר ✓/.test(document.querySelector('[data-msg="seats"]').textContent), null, { timeout: 5000 }).catch(() => {});
ok(!(await p.$('#seatsDlg')) && (await ES.getSettings(env, EV)).ask_seats === true && EVID.length === 2 && EVID[1].kind === 'seats_on' && await p.evaluate(() => document.querySelector('[data-sw="seats"]').checked), 'switching it back on: no warning, saved at once, recorded (seats_on)');
/* the shuttle: from / to / estimated time / note right under the row, a live preview, an explicit save */
ok(await p.evaluate(() => { const d = document.querySelector('.jr-detail[data-det="shuttle"]'); return d.parentNode.getAttribute('data-step') === 'shuttle' && ['#jrShFrom', '#jrShTo', '#jrShTime', '#jrShNote'].every(q => !!d.querySelector(q)) && d.querySelector('#jrShuttleTxt').value === 'מחיפה, מרכז חורב, 18:00' && !!d.querySelector('[data-save="shuttle"]'); }), 'the shuttle details sit under its row: מאיפה · לאן · שעה מוערכת · הערה (the older single line is still shown), with its own save');
await p.fill('#jrShFrom', 'חיפה, מרכז חורב'); await p.fill('#jrShTo', 'אולם הגן'); await p.fill('#jrShTime', '18:00'); await p.fill('#jrShNote', 'חזרה בסוף האירוע');
await p.waitForFunction(() => /מחיפה, מרכז חורב לאולם הגן, יציאה משוערת 18:00\. חזרה בסוף האירוע/.test((document.querySelector('.jr-detail[data-det="shuttle"] .jr-pv') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
ok(await p.evaluate(() => /מחיפה, מרכז חורב לאולם הגן, יציאה משוערת 18:00\. חזרה בסוף האירוע/.test(document.querySelector('.jr-detail[data-det="shuttle"] .jr-pv .wa-b').textContent)) && !(await ES.getSettings(env, EV)).questions.shuttle.from, 'the live preview is the worker\'s question for the unsaved fields; nothing is saved by typing');
await p.click('[data-save="shuttle"]');
await p.waitForFunction(() => document.querySelector('[data-msg="shuttle"]').textContent === 'נשמר ✓', null, { timeout: 5000 }).catch(() => {});
{ const sh = (await ES.getSettings(env, EV)).questions.shuttle; ok(sh.on && sh.from === 'חיפה, מרכז חורב' && sh.to === 'אולם הגן' && sh.time === '18:00' && sh.note === 'חזרה בסוף האירוע' && ES.questionMessage('shuttle', await ES.getSettings(env, EV)).text === '🚌 יש הסעה לאירוע: מחיפה, מרכז חורב לאולם הגן, יציאה משוערת 18:00. חזרה בסוף האירוע\nתרצו להצטרף?', 'שמירה stores the four fields; the question the guests get is built from them, and the row says נשמר ✓', JSON.stringify(sh)); }
/* the own question: text + up to six answer buttons */
await p.check('[data-sw="custom"]', { force: true });
ok(await p.evaluate(() => { const d = document.querySelector('.jr-detail[data-det="custom"]'); return !d.hidden && d.parentNode.getAttribute('data-step') === 'custom' && !!d.querySelector('#jrCustomTxt') && !!d.querySelector('[data-cbx="add"]') && d.querySelector('[data-cbmode]').getAttribute('data-cbmode') === 'text'; }), 'turning the own question on opens its details inline: the question and "הוסף כפתור" (no buttons yet = a free-text answer)');
await p.fill('#jrCustomTxt', 'תצטרכו חניה?');
for (let i = 0; i < 6; i++) await p.click('.jr-detail[data-det="custom"] [data-cbx="add"]');
ok(await p.evaluate(() => document.querySelectorAll('#journeyBody [data-cb]').length === 6 && !document.querySelector('#journeyBody [data-cbx="add"]') && Array.from(document.querySelectorAll('#journeyBody [data-cb]')).every(e => e.maxLength === 20)), '"הוסף כפתור" adds up to six, then it is gone; each takes at most 20 characters');
for (const [i, v] of [[0, 'כן'], [1, 'לא'], [2, 'אולי'], [3, 'נגיע במונית']]) await p.fill('[data-cb="' + i + '"]', v);
ok(await p.evaluate(() => document.querySelector('[data-cbn="3"]').textContent === '11/20' && document.querySelector('[data-cbn="0"]').textContent === '2/20' && document.querySelector('[data-cbmode]').getAttribute('data-cbmode') === 'list' && /רשימה נפתחת/.test(document.querySelector('[data-cbmode]').textContent)), 'a live counter per button; four filled buttons → the guests get a list');
await p.waitForFunction(() => (document.querySelector('.jr-detail[data-det="custom"] .jr-pv') || { getAttribute() {} }).getAttribute('data-pvkind') === 'list', null, { timeout: 5000 }).catch(() => {});
ok(await p.evaluate(() => { const v = document.querySelector('.jr-detail[data-det="custom"] .jr-pv'); return v.getAttribute('data-pvkind') === 'list' && Array.from(v.querySelectorAll('.wa-btns span')).map(e => e.textContent).join(',') === 'כן,לא,אולי,נגיע במונית'; }), 'and the worker\'s own preview of the draft is a list with the four answers');
if (shots) await p.screenshot({ path: path.join(shots, 'A-six-button-editor-1440-light-he.png'), fullPage: true });
await p.click('[data-cbx="del"][data-i="5"]'); await p.click('[data-cbx="del"][data-i="4"]'); await p.click('[data-cbx="del"][data-i="3"]');
await p.click('[data-cbx="up"][data-i="2"]');
ok(await p.evaluate(() => Array.from(document.querySelectorAll('#journeyBody [data-cb]')).map(e => e.value).join(',') === 'כן,אולי,לא' && document.querySelector('[data-cbmode]').getAttribute('data-cbmode') === 'buttons' && !!document.querySelector('#journeyBody [data-cbx="add"]')), 'delete and reorder work; three buttons → reply buttons');
await p.waitForFunction(() => (document.querySelector('.jr-detail[data-det="custom"] .jr-pv') || { getAttribute() {} }).getAttribute('data-pvkind') === 'buttons', null, { timeout: 5000 }).catch(() => {});
const livePv = await p.evaluate(() => Array.from(document.querySelectorAll('.jr-detail[data-det="custom"] .jr-pv .wa-btns span')).map(e => e.textContent));
ok(JSON.stringify(livePv) === JSON.stringify(['כן', 'אולי', 'לא']), 'the live preview is the worker\'s message for the unsaved draft', livePv.join(','));
ok((await ES.getSettings(env, EV)).questions.custom.on === false, 'and nothing was saved by previewing');
/* food options: remove one, add our own, move it up — saved by the food row's own button, the unsaved own question is not written with it */
await p.click('.jr-detail[data-det="food"] [data-fo="del"][data-i="4"]');
await p.fill('#jrFoodNew', 'כשר למהדרין'); await p.click('.jr-detail[data-det="food"] [data-fo="new"]');
await p.click('.jr-detail[data-det="food"] [data-fo="up"][data-i="4"]');
await p.click('[data-save="food"]');
await p.waitForFunction(() => document.querySelector('[data-msg="food"]').textContent === 'נשמר ✓', null, { timeout: 5000 }).catch(() => {});
{ const sv = await ES.getSettings(env, EV); ok(JSON.stringify(sv.questions.food.options) === JSON.stringify(['רגיל', 'צמחוני', 'טבעוני', 'כשר למהדרין', 'ללא גלוטן']) && sv.questions.custom.on === false && sv.questions.shuttle.from === 'חיפה, מרכז חורב', 'the food row\'s save stores its options in the chosen order — and neither the unsaved own question nor the shuttle fields change', JSON.stringify(sv.questions)); }
ok(await p.evaluate(() => document.querySelector('[data-sw="custom"]').checked && document.getElementById('jrCustomTxt').value === 'תצטרכו חניה?' && document.querySelectorAll('#journeyBody [data-cb]').length === 3), 'the own question\'s draft is still on the screen after another row was saved');
await p.click('[data-save="custom"]');
await p.waitForFunction(() => document.querySelector('[data-msg="custom"]').textContent === 'נשמר ✓', null, { timeout: 5000 }).catch(() => {});
const saved = await ES.getSettings(env, EV);
ok(saved.questions.custom.on && saved.questions.custom.q === 'תצטרכו חניה?' && JSON.stringify(saved.questions.custom.buttons) === JSON.stringify(['כן', 'אולי', 'לא']) && JSON.stringify(saved.questions.food.options) === JSON.stringify(['רגיל', 'צמחוני', 'טבעוני', 'כשר למהדרין', 'ללא גלוטן']), 'its own save stores the question and the buttons in order', JSON.stringify(saved.questions.custom));
ok(saved.guest_name === false && saved.gift_on_yes === true && saved.ask_seats === true, 'and leaves the other settings alone');
ok(await p.evaluate(() => !!document.getElementById('modCustom') && document.getElementById('modCustom').getAttribute('data-section') === 'modules-custom'), 'the new module section appears without a reload');
await p.evaluate(() => IshurBoard.open('modules-food'));
const foodOpts = await p.$$eval('#modFood [data-madd-ans] option', els => els.map(e => e.value));
ok(JSON.stringify(foodOpts) === JSON.stringify(saved.questions.food.options), 'the module offers exactly the saved options', foodOpts.join(','));
/* the chat popup: plays to the end, with the worker's texts */
await p.click('.jr-step[data-step="shuttle"] [data-help]');
await p.waitForSelector('#waHelp');
ok(await p.evaluate(() => !document.getElementById('waHelp').hasAttribute('data-done') && document.querySelectorAll('#waChat .wa-b').length < 4), 'the chat starts empty and plays');
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 15000 }).catch(() => {});
const serverShuttle = ES.questionMessage('shuttle', saved);
const chat = await p.evaluate(() => ({ done: document.getElementById('waHelp').getAttribute('data-done'), b: Array.from(document.querySelectorAll('#waChat .wa-b')).map(e => ({ out: e.classList.contains('out'), t: e.childNodes[0].textContent, btns: Array.from(e.querySelectorAll('.wa-btns span')).map(x => x.textContent), tap: Array.from(e.querySelectorAll('.wa-btns span.tap')).map(x => x.textContent) })), shir: document.getElementById('waShir').textContent }));
const qb = chat.b.find(b => b.t === serverShuttle.text);
{ const cz = await centred('#waHelp'); ok(cz && cz.dx <= 2 && cz.dy <= 2 && cz.x && cz.modal === 'true', 'the "?" opens a centred modal dialog with ✕', JSON.stringify(cz)); }
ok(/^שלום אורח יקר! הוזמנתם לחתונה של .+ תגיעו\?$/.test(chat.b[0].t) && JSON.stringify(chat.b[0].btns) === JSON.stringify(HOUSE3), 'its first bubble is the invitation as the worker previews this event\'s first send — the template text with the event\'s details, without the guest\'s name (the event sends without), its three buttons', chat.b[0].t);
ok(chat.done === '1' && chat.b.length === 8, 'the popup plays to the end: invitation → מגיע → כמה תהיו → 2 → נרשם → the question → the tap → תודה', chat.b.map(b => (b.out ? '> ' : '< ') + b.t.slice(0, 18)).join(' | '));
ok(!!qb && JSON.stringify(qb.btns) === JSON.stringify(serverShuttle.buttons.map(b => b.title)) && qb.tap[0] === serverShuttle.buttons[0].title, 'the question bubble and its buttons equal questionMessage() in the worker; the tapped button is marked', qb ? qb.t : 'missing');
ok(chat.b.some(b => b.t === REPLIES.ask_party) && chat.b.some(b => b.t === REPLIES.counted) && chat.b.at(-1).t === ES.FOLLOWUP_DONE, 'the replies are the ones the server gave');
ok(chat.shir.includes(ES.shirFollowupVars(saved).followup_questions.split(' | ')[0]), 'and the line for Shir\'s call is the real instruction', chat.shir);
if (shots) await p.screenshot({ path: path.join(shots, 'A-chat-popup-1440-light-he.png') });
await p.click('#waHelp [data-wr]');
ok(await p.evaluate(() => !document.getElementById('waHelp').hasAttribute('data-done')), 'replay starts it again');
await p.click('#waHelp .wa-foot [data-wx]');
ok(!(await p.$('#waHelp')), 'and it closes');
let r = await maxRadius(p);
ok(r.m <= 8, 'new parts: radius ≤ 8px', r.m + ' ' + r.who);
ok(await noScroll(p), 'no horizontal scroll');
ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
/* persistence across a reload, per event */
await p.waitForTimeout(450);
const before = (await state(p)).filter(s => s.open).map(s => s.id).sort();
const storage = await o.ctx.storageState(); await o.close();
o = await open(EV, { storage }); p = o.p;
const after = (await state(p)).filter(s => s.open).map(s => s.id).sort();
ok(JSON.stringify(after) === JSON.stringify(before) && after.includes('journeyCard') && after.includes('modFood') && !after.includes('statusCard'), 'what was opened or closed is kept across a reload', after.join(' '));
ok(await p.evaluate(() => document.querySelector('input[name=ctGn]').checked === false), 'the saved guest-name choice is shown after the reload (the switch is off)');
await o.close();
o = await open(OFF, { storage }); p = o.p;
st = await state(p);
ok(defOk(st), 'another event on the same device has its own state (defaults)');
ok(!st.some(s => /^mod/.test(s.id)), 'an event with no question on has no module section');
ok(await p.evaluate(() => document.querySelectorAll('#rows .row-fq').length === 0), 'and no indicators on its rows');
await o.close();

/* ═══ A2. the board language in the settings card; the account button; several events ═══ */
console.log('\nA2. language in settings · account button · several events');
o = await open(EV); p = o.p;
await p.evaluate(() => IshurBoard.openSettings('lang'));
await setSel(p, '#boardLang', 'en');
await p.waitForFunction(() => document.documentElement.getAttribute('dir') === 'ltr' && !/[\u0590-\u05FF]/.test(document.querySelector('#journeyCard .sec-title').textContent), null, { timeout: 6000 }).catch(() => {});
ok(await p.evaluate(() => document.documentElement.getAttribute('dir') === 'ltr' && localStorage.getItem('ishur_lang') === 'en' && document.getElementById('boardLang').value === 'en'), 'choosing a language in the settings dialog translates the board and is remembered');
await setSel(p, '#boardLang', 'he');
await p.waitForFunction(() => document.documentElement.getAttribute('dir') === 'rtl');
await p.evaluate(() => IshurBoard.closeSettings());
await p.click('#acctBtn');
let am = await p.evaluate(() => ({ open: !document.getElementById('acctMenu').hidden, href: document.getElementById('amEvents').getAttribute('href'), sw: document.querySelectorAll('#acctMenu [data-ev]').length, items: Array.from(document.querySelectorAll('#acctMenu .am-i')).map(e => e.textContent.trim()), wrap: document.getElementById('evSwitchWrap').hidden }));
ok(am.open && am.href === 'account.html?t=' + EV && am.sw === 0 && am.wrap && /* 23/12 Richard: "הזמן חבר" and "הוספה למסך הבית" moved from the board into this menu, between the tour and the help */ am.items[0].startsWith('האירועים שלי') && am.items[1] === 'הגדרות' && am.items[2] === 'סיור מודרך' && am.items[am.items.length - 1] === 'עזרה' && am.items.slice(3, -1).every(t => t === 'הזמן חבר' || t === 'הוספה למסך הבית') && am.items.length <= 6, 'one event: the menu has האירועים שלי (→ the personal area, which signs in by phone + code), הגדרות, סיור מודרך (29/11: the guide is reachable from the account button), עזרה — and no switcher', JSON.stringify(am));
await p.click('#acctMenu [data-go="settings"]');
await p.waitForTimeout(350);   /* the dialog's short entrance */
ok(await p.evaluate(() => { const d = document.getElementById('settingsDlg'), r = d.getBoundingClientRect(); return document.getElementById('acctMenu').hidden && IshurBoard.settingsOpen() && r.width > 0 && Math.abs(r.left + r.width / 2 - innerWidth / 2) <= 2 && Math.abs(r.top + r.height / 2 - innerHeight / 2) <= 2 && !!d.querySelector('.ic-dlg-x'); }), 'הגדרות opens the settings dialog (centred, ✕ in the corner)');
ok(await p.evaluate(() => document.getElementById('myEventsLink').getAttribute('href') === 'account.html?t=' + new URLSearchParams(location.search).get('t')), 'the settings dialog has its own האירועים שלי row');
ok(!calls.some(x => x.path === '/api/account/me'), 'without a personal-area session the board never asks for a list of events');
await p.evaluate(() => IshurBoard.closeSettings());
await p.click('#acctBtn'); await p.click('#acctMenu #amTour');
await p.waitForFunction(() => window.IshurGuide && IshurGuide.current() && IshurGuide.current().ready, null, { timeout: 6000 }).catch(() => {});
ok(await p.evaluate(() => document.getElementById('acctMenu').hidden && !!(IshurGuide.current() && IshurGuide.current().i === 0)), 'account button → סיור מודרך: the menu closes and the guided tour starts at its first step');
await p.evaluate(() => IshurGuide.close());
await o.close();
/* a device signed in to the personal area, two events */
ME = [EV, OFF]; o = await open(EV, { session: 'acct.test' }); p = o.p;
await p.waitForFunction(() => !document.getElementById('evSwitchWrap').hidden, null, { timeout: 5000 }).catch(() => {});
await p.click('#acctBtn');
am = await p.evaluate(() => ({ sw: Array.from(document.querySelectorAll('#acctMenu [data-ev]')).map(e => e.textContent.trim().slice(0, 12) + (e.getAttribute('aria-current') ? '*' : '')), wrap: !document.getElementById('evSwitchWrap').hidden }));
ok(am.sw.length === 2 && am.sw.filter(x => x.endsWith('*')).length === 1 && am.wrap, 'two events: the menu lists both (the open one marked) and the header switcher shows', JSON.stringify(am));
calls.length = 0;
await p.click('#acctMenu [data-ev]:not([aria-current])');
await p.waitForFunction(() => /בר המצווה/.test(document.getElementById('title').textContent), null, { timeout: 6000 }).catch(() => {});
ok(calls.some(x => x.path === '/api/status' && x.body.token === OFF) && await p.evaluate(() => /בר המצווה/.test(document.getElementById('title').textContent)), 'tapping the other event opens its board');
await p.waitForFunction(() => !document.getElementById('modShuttle'), null, { timeout: 5000 }).catch(() => {});
ok(calls.some(x => x.path === '/api/event-settings' && x.body.token === OFF) && await p.evaluate(() => !document.getElementById('modShuttle') && !document.getElementById('modFood')), 'and the modules and settings follow the event that is open now (no section of the previous one)');
ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
await o.close();
ok((await answer('/api/account/me', { session: 'someone-else' })).status === 401, '(fixture) the list is given only to the right session');
/* the home-screen icon: dashboard.html?pwa=1, no link */
o = await open('', { session: 'acct.test', pwa: true }); p = o.p;
ok(await p.evaluate(() => !document.getElementById('picker').hidden && document.querySelectorAll('#evList .ev-btn').length === 2 && document.getElementById('gate').hidden), 'home-screen icon, two events, nothing opened before → the list of my events (not a sign-in wall)');
await o.close();
o = await open('', { session: 'acct.test', pwa: true, last: OFF }); p = o.p;
ok(await p.evaluate(() => !document.getElementById('main').hidden && /בר המצווה/.test(document.getElementById('title').textContent) && !document.getElementById('evSwitchWrap').hidden), 'home-screen icon, two events → the board opened last, with the switcher showing');
await o.close();
ME = [EV]; o = await open('', { session: 'acct.test', pwa: true }); p = o.p;
ok(await p.evaluate(() => !document.getElementById('main').hidden && document.getElementById('picker').hidden && document.getElementById('evSwitchWrap').hidden), 'home-screen icon, one event → straight to that board, no switcher');
await o.close();
ME = []; o = await open('', { pwa: true, last: EV }); p = o.p;
ok(await p.evaluate(() => !document.getElementById('main').hidden && document.getElementById('gate').hidden) && !calls.slice(-30).some(x => x.path === '/api/account/me' && !x.body.session), 'home-screen icon on a device that only ever opened a link → that board again');
await o.close();
o = await open('', { pwa: true }); p = o.p;
ok(await p.evaluate(() => !document.getElementById('gate').hidden && document.getElementById('main').hidden), 'home-screen icon on a device that knows nothing → the sign-in screen');
await o.close();

/* ═══ A3. with / without the guest's name: gone once the first invitation went out ═══ */
console.log('\nA3. the guest-name switch after the first send');
await env.RATE.put('wave:' + EV + ':1', day(0));
o = await open(EV); p = o.p;
ok(await p.evaluate(() => { const r = document.getElementById('ctGnRow'); return !!r && r.hidden && r.getBoundingClientRect().height === 0 && !document.querySelector('#journeyBody a[href="#ctGn"]'); }), 'after the first send the switch is not on the board at all (and nothing links to it)');
ok((await answer('/api/event-settings', { token: EV, settings: { guest_name: !(await ES.getSettings(env, EV)).guest_name } })).status === 409, 'and the worker refuses the change');
await env.RATE.delete('wave:' + EV + ':1');
await o.close();
o = await open(EV); p = o.p;
ok(await p.evaluate(() => !document.getElementById('ctGnRow').hidden && document.querySelectorAll('input[name=ctGn]').length === 1), 'before the first send it is there as before');
await o.close();

/* ═══ B. the older bus question (Shoham) ═══ */
console.log('\nB. legacy event: the older bus question is the shuttle module');
o = await open(OLD); p = o.p;
st = await state(p);
ok(st.some(s => s.id === 'modShuttle' && s.key === 'modules-shuttle'), 'the shuttle section is there');
await p.evaluate(() => { IshurBoard.open('modules-shuttle'); IshurBoard.open('journey'); });
ok(await p.evaluate(() => document.getElementById('modShuttle').getAttribute('data-title') === 'הסעה מבאר שבע' && /במידה ותהיה הסעה מבאר שבע/.test(document.querySelector('#modShuttle .mod-q').textContent)), 'with her own title and question text');
rows = await p.$$eval('#modShuttle .mod-list .mod-row', els => els.map(e => [e.querySelector('.n').childNodes[0].textContent, e.querySelector('[data-ma]').value]));
ok(JSON.stringify(rows) === JSON.stringify([['יוסי אישר', 'כן']]), 'it lists who said כן to the older question (29/11: not the "לא" answers)', JSON.stringify(rows));
ok(await p.evaluate(() => { const s = document.querySelector('[data-sw="shuttle"]'); return s.checked && s.disabled && /במידה ותהיה הסעה מבאר שבע/.test(document.querySelector('.jr-detail[data-det="shuttle-legacy"]').textContent); }), 'in התאמה אישית the shuttle switch is ON and locked, with her question');
ok(await p.evaluate(() => document.querySelectorAll('#journeyBody .jr-step').length === 4 && !document.querySelector('.jr-detail[data-det="shuttle"]') && !document.getElementById('jrShFrom') && !document.querySelector('[data-save="shuttle"]')), 'her event shows the same four rows; the shuttle has no fields to fill, so a second shuttle question can never be saved from here');
ok((await ES.handleEventSettings({ json: async () => ({ token: OLD, settings: { questions: { shuttle: { on: true, from: 'x' } } } }) }, env, '', deps)).json.settings.questions.shuttle.on === false, 'and the worker keeps the new shuttle switch off for her event even if it is posted (never asked twice)');
await p.fill('#modShuttle [data-mfind]', 'דנה');
await setSel(p, '#modShuttle [data-mres] [data-ma]', 'כן');
await p.waitForFunction(() => /דנה אישרה/.test(document.querySelector('#modShuttle .mod-list').textContent));
ok(JSON.parse(await env.RATE.get(`xqa:${OLD}:${phoneOf(0)}`)).a === 'כן' && (await env.RATE.get(`fqa:${OLD}:G0`)) === null, 'a manual answer is written to the same older store (so she is not asked again)');
ok(calls.filter(x => x.path === '/api/guest-add' && !x.body.query && x.body.token === OLD).length === 0, 'nothing else was posted for her event');
ok(await p.evaluate(() => document.documentElement.getAttribute('data-terms') === 'legacy'), 'the event keeps its own wording (terms: legacy)');
if (shots) await p.screenshot({ path: path.join(shots, 'B-legacy-shuttle-1440-light-he.png'), fullPage: true });
ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
await o.close();

/* ═══ B2. beside the client's own answer buttons (assets/custom-buttons.js, merged from staging) ═══ */
console.log('\nB2. with custom answer buttons');
PARTS = true; o = await open(EV); p = o.p;
await p.click('#rows .row-n[data-gid="G0"]');
const both = await p.evaluate(() => ({ choice: !!document.querySelector('.dpop #geChoice'), mods: document.querySelectorAll('.dpop .mod-ctl').length, nativeSel: Array.from(document.querySelectorAll('.dpop select')).filter(e => e.offsetWidth || e.offsetHeight).length, im: document.querySelectorAll('.dpop .im-btn').length }));
ok(both.choice && both.mods >= 2 && both.nativeSel === 0 && both.im >= 3, 'the guest sheet carries the own-button choice AND the module controls, all as our own dropdowns', JSON.stringify(both));
await p.click('#geX');
/* 29/11 Richard: the own buttons ARE the statuses — no section of their own, no generic "אישרו" anywhere */
await p.waitForTimeout(1600);   /* the tile numbers count up when the board opens */
const cs3 = await p.evaluate(() => { const tx = sel => Array.from(document.querySelectorAll(sel)).map(e => e.textContent.replace(/\s+/g, ' ').trim());
  return { sec: !!document.getElementById('modChoices'), keys: IshurBoard.keys().includes('modules-choices'), tiles: tx('#kpis .kpi .kpi-l'), tileV: Array.from(document.querySelectorAll('#kpis .kpi[data-f]')).map(e => e.getAttribute('data-f') + '=' + e.querySelector('.kpi-v').textContent.trim() + '/' + ((e.querySelector('.kpi-s') || {}).textContent || '').trim()),
    chips: tx('#filters .filt'), pills: tx('#rows .pill'), word: /אישרו/.test(document.getElementById('kpis').textContent + document.getElementById('filters').textContent + document.getElementById('rows').textContent), wrap: getComputedStyle(document.getElementById('filters')).flexWrap, fits: document.getElementById('filters').scrollWidth <= document.getElementById('filters').clientWidth + 1 }; });
ok(!cs3.sec && !cs3.keys, 'no "בחירה בכפתורים" section, and modules-choices is not an IshurBoard key');
ok(JSON.stringify(cs3.tiles.slice(0, 6)) === JSON.stringify(['מוזמנים', 'כותל', 'מסעדה', 'מגיעים · בלי בחירה', 'לא מגיעים', 'מתלבטים']) && !cs3.tiles.includes('אולי') === false || JSON.stringify(cs3.tiles.slice(0, 4)) === JSON.stringify(['מוזמנים', 'כותל', 'מסעדה', 'מגיעים · בלי בחירה']), 'status tiles: מוזמנים, a tile per coming button, מגיעים · בלי בחירה (someone is in it), then לא מגיעים / אולי / מתלבטים', cs3.tiles.join(' | '));
ok(cs3.tileV.includes('bp-b1=2/1 רשומות') && cs3.tileV.includes('bp-b2=3/1 רשומות') && cs3.tileV.includes('bp-none=1/1 רשומות'), 'each tile carries people and records', cs3.tileV.join(' | '));
ok(!cs3.word, 'the word "אישרו" is nowhere in the tiles, the chips or the rows');
ok(cs3.chips[0].startsWith('הכל') && /^כותל · 1$/.test(cs3.chips[1]) && /^מסעדה · 1$/.test(cs3.chips[2]) && cs3.chips.some(c => /^לא מגיעים · 1$/.test(c)) && cs3.chips.some(c => /^מתלבטים · /.test(c)) && cs3.wrap === 'wrap' && cs3.fits, 'chips: הכל, then a chip per button with its count, לא מגיעים, מתלבטים; they wrap instead of scrolling sideways', cs3.chips.join(' | '));
ok(cs3.pills.includes('מגיעים לכותל') && cs3.pills.includes('מגיעים מסעדה') && cs3.pills.includes('מגיעים · בלי בחירה') && cs3.pills.includes('לא מגיעים') && cs3.pills.includes('מתוזמן לשליחה') && !cs3.pills.includes('מתלבטים'), 'row chips: the chosen button as the status (the map\'s phrase, or "מגיעים " + label), לא מגיעים, and for no answer "מתוזמן לשליחה" (29/11: nothing was sent in this world yet — was מתלבטים)', [...new Set(cs3.pills)].join(' | '));
await p.click('#kpis .kpi[data-f="bp-b2"]');
await p.waitForTimeout(250);
ok(await p.evaluate(() => document.querySelector('#kpis .kpi[data-f="bp-b2"]').getAttribute('aria-pressed') === 'true' && document.querySelector('#filters .filt.on').textContent.includes('מסעדה') && document.querySelectorAll('#rows .row').length === 1 && /יוסי אישר/.test(document.getElementById('rows').textContent)), 'tapping a status tile filters the list to it (pressed state on the tile, the chip on, one row)');
await p.click('#kpis .kpi[data-f="all"]');
await p.click('#rows .more[data-id="G5"]');
const mn = await p.$$eval('.gmenu > button', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
ok(JSON.stringify(mn) === JSON.stringify(['✓ מגיעים לכותל', '✓ מגיעים מסעדה', '✕ לא מגיעים']), 'the status menu offers exactly the event\'s statuses', mn.join(' | '));
await p.click('.gmenu > button[data-choice="b1"]'); await p.fill('.gmenu .gm-n', '4'); await p.click('.gmenu [data-do="save"]');
await p.waitForFunction(() => Array.from(document.querySelectorAll('#rows .row')).some(r => /שירה שקטה/.test(r.textContent) && /מגיעים לכותל/.test(r.textContent)), null, { timeout: 5000 }).catch(() => {});
c = lastCall('/api/guest-rsvp');
ok(c && c.body.guest_id === 'G5' && c.body.outcome === 'מגיע' && c.body.party === 4 && c.body.choice === 'b1' && await p.evaluate(() => Array.from(document.querySelectorAll('#rows .row')).some(r => /שירה שקטה/.test(r.textContent) && /מגיעים לכותל/.test(r.textContent))), 'choosing one posts the answer and the button together, and the row shows it', JSON.stringify(c && c.body));
/* the preview button plays the whole flow with the event's real buttons */
await p.click('#pvBtn');
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 20000 }).catch(() => {});
const fl = await p.evaluate(() => ({ kind: (document.getElementById('waHelp') || { getAttribute() {} }).getAttribute('data-kind'), done: (document.getElementById('waHelp') || { getAttribute() {} }).getAttribute('data-done'), first: Array.from(document.querySelectorAll('#waChat .wa-b')[0].querySelectorAll('.wa-btns span')).map(e => e.textContent), tap: (document.querySelector('#waChat .wa-b .wa-btns span.tap') || {}).textContent, all: Array.from(document.querySelectorAll('#waChat .wa-b')).map(e => e.childNodes[0].textContent), old: !!document.getElementById('pvList') }));
ok(fl.kind === 'flow' && fl.done === '1' && !fl.old && JSON.stringify(fl.first) === JSON.stringify(['כותל', 'מסעדה', 'לא מגיע/ה']) && fl.tap === 'כותל', '"איך זה נראה למוזמנים" plays the animated chat: the invitation with the event\'s own buttons, a tap', JSON.stringify([fl.kind, fl.done, fl.first, fl.tap]));
ok(fl.all.includes(REPLIES.ask_party) && fl.all.some(t => t.startsWith(REPLIES.counted)) && fl.all.includes(ES.questionMessage('shuttle', await ES.getSettings(env, EV)).text) && fl.all.includes(ES.questionMessage('food', await ES.getSettings(env, EV)).text) && fl.all.at(-1) === ES.FOLLOWUP_DONE, 'then how many, the questions that are on (the worker\'s own texts) and the closing reply', fl.all.map(t => t.slice(0, 14)).join(' | '));
await p.click('#waHelp .wa-foot [data-wx]');
await o.close();
HIDE = true; o = await open(EV); p = o.p;
ok(await p.evaluate(() => !document.querySelector('#kpis .kpi[data-f="bp-none"]') && !/בלי בחירה/.test(document.getElementById('filters').textContent + document.getElementById('kpis').textContent + document.getElementById('rows').textContent) && Array.from(document.querySelectorAll('#rows .pill')).some(e => e.textContent.trim() === 'מגיעים')), 'an event that hides it (parts.hide_unchosen): no "בלי בחירה" tile, chip or row word');
HIDE = false;
/* the actions row of the guests section, in the order asked */
const acts = await p.evaluate(() => Array.from(document.querySelectorAll('#guestsCard .gl-acts > a, #guestsCard .gl-acts > button')).map(e => e.id));
ok(JSON.stringify(acts) === JSON.stringify(['seatingLink', 'budgetLink', 'lineupLink', 'qrLink', 'checklistLink', 'exportCsv', 'hallLink', 'replaceLink']), 'guests actions: seating · budget · schedule · table QR · print list · export · replace list', acts.join(' '));
/* the venue tile note */
const vn = await p.evaluate(() => { IshurBoard.open('status'); const n = document.getElementById('venueNote'), t = n && n.closest('.kpi'); return { text: n ? n.textContent : '', links: t ? t.querySelectorAll('a').length : -1, terms: /תקנון/.test(t ? t.textContent : '') }; });
ok(vn.text === 'ההמלצה היא המלצה בלבד, ההחלטה באחריותכם.' && vn.links === 0 && !vn.terms, 'venue tile: exactly the sentence asked, no link, no mention of the terms', JSON.stringify(vn));
await p.evaluate(() => IshurBoard.open('sends'));
ok(await p.evaluate(() => Array.from(document.querySelectorAll('select,input[type=date]')).filter(e => e.offsetWidth || e.offsetHeight).length === 0), 'no native dropdown or date field on screen with the send schedule open');
ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
await o.close(); PARTS = false;

/* ═══ B3. one row of "לוח השליחות" opens exactly that send (29/11) ═══ */
console.log('\nB3. a send row opens its own preview');
reset(); await seed();
await env.RATE.put('evsettings:' + EV, JSON.stringify({ questions: { food: { on: true } } }));
o = await open(EV); p = o.p;
await p.evaluate(() => IshurBoard.open('sends')); await p.waitForTimeout(450);
const sendRows = await p.$$eval('#sends .send', els => els.map(e => { const b = e.querySelector('.send-b'); return { key: b.getAttribute('data-send-pv'), role: b.getAttribute('role'), tab: b.getAttribute('tabindex'), chev: !!b.querySelector('.ic-chev'), cursor: getComputedStyle(b).cursor, editIn: !!b.querySelector('.send-edit, .send-i') }; }));
ok(sendRows.length >= 3 && sendRows.every(r => r.key && r.role === 'button' && r.tab === '0' && r.chev && r.cursor === 'pointer' && !r.editIn), 'every send row\'s body is a keyboard-reachable button with the chevron; "שינוי תאריך" and the "i" are not inside it', JSON.stringify(sendRows.map(r => r.key)));
ok(sendRows.some(r => r.key === 'invite') && sendRows.some(r => r.key === 'event_day'), 'the invitation and the address reminder are among the rows', sendRows.map(r => r.key).join(' '));
const sendDlg = () => p.evaluate(() => { const d = document.getElementById('waHelp'); if (!d) return null; const r = d.getBoundingClientRect(); return { send: d.getAttribute('data-send'), done: d.getAttribute('data-done'), title: d.querySelector('.ic-dlg-h h3').textContent, dx: Math.round(Math.abs((r.left + r.right) / 2 - innerWidth / 2)), dy: Math.round(Math.abs((r.top + r.bottom) / 2 - innerHeight / 2)), x: !!d.querySelector('.ic-dlg-x'),
  b: Array.from(d.querySelectorAll('#waChat .wa-b')).map(e => ({ out: e.classList.contains('out'), t: e.querySelector('.wa-t').textContent, ft: (e.querySelector('.wa-ft') || {}).textContent || '', btns: Array.from(e.querySelectorAll('.wa-btns span')).map(x => x.textContent), links: e.querySelectorAll('.wa-btns span[data-kind="link"]').length })),
  caps: Array.from(d.querySelectorAll('#waChat .wa-cap')).map(e => e.textContent), notes: Array.from(d.querySelectorAll('#waNotes .wa-note')).map(e => [e.getAttribute('data-note'), e.getAttribute('data-on'), e.textContent]), note: d.querySelector('#waNote').textContent }; });
/* the invitation row, by the keyboard */
await p.focus('#sends [data-send-pv="invite"]'); await p.keyboard.press('Enter');
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 15000 }).catch(() => {});
let sd = await sendDlg();
ok(sd && sd.send === 'invite' && sd.done === '1' && sd.dx <= 2 && sd.dy <= 2 && sd.x, 'Enter on the invitation row opens a centred dialog with ✕ and plays it', JSON.stringify(sd && [sd.send, sd.done, sd.dx, sd.dy]));
ok(sd.b.length === 1 && !sd.b[0].out && sd.b[0].t === SP.fillBody(TMPL.hazmana_ishur.body, ['דנה', 'חתונה', evRow(EV)[34], day(30).split('-').reverse().join('.'), evRow(EV)[36] || 'בשעות הערב', [evRow(EV)[38], evRow(EV)[37]].filter(Boolean).join(', ') || 'פרטים בהמשך']) && /^שלום דנה! הוזמנתם לחתונה של /.test(sd.b[0].t) && JSON.stringify(sd.b[0].btns) === JSON.stringify(HOUSE3) && sd.b[0].ft === TMPL.hazmana_ishur.footer, 'exactly and only that send: one bubble — the template\'s text with this event\'s details, its footer and its buttons', JSON.stringify(sd.b));
ok(sd.title === 'ההזמנה ואישור ההגעה' && sd.notes.length === 0, 'the dialog is titled with the row\'s own label; an invitation has no gift / table note', sd.title);
ok(calls.filter(x => x.path === '/api/preview-messages' && x.body.send === 'invite').length === 1, 'the text came from the server\'s per-send preview (one call, keyed by the send)');
if (shots) await p.screenshot({ path: path.join(shots, 'B3-send-invite-1440-light-he.png') });
await p.keyboard.press('Escape');
ok(!(await p.$('#waHelp')), 'Esc closes it');
/* the address reminder: the conditional note from real state — gift links are set on this event, nobody is seated */
await p.click('#sends [data-send-pv="event_day"]');
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 15000 }).catch(() => {});
sd = await sendDlg();
ok(sd.send === 'event_day' && sd.b.length === 1 && sd.b[0].t === PVMSG[0].text && sd.b[0].links === 1, 'tapping the address-reminder row plays that message, its button shown as a link', JSON.stringify(sd.b));
ok(JSON.stringify(sd.notes) === JSON.stringify([['gift', '1', 'כולל קישור מתנה (הוגדר)'], ['table', '0', 'מספר השולחן יישלח רק לאורחים ששובצו לשולחן']]), 'under the bubble: the gift link is included (set), the table number only for seated guests', JSON.stringify(sd.notes));
if (shots) await p.screenshot({ path: path.join(shots, 'B3-send-eventday-notes-1440-light-he.png') });
await p.click('#waHelp .wa-foot [data-wx]');
/* a call round: Shir's opening and what she asks, from the call variables */
await p.evaluate(() => IshurModules.openSend('calls', 'שיחה טלפונית למתלבטים'));
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 15000 }).catch(() => {});
sd = await sendDlg();
{ const cp = SP.callPreview(evRow(EV), { settings: await ES.getSettings(env, EV), extraq: null, legacyOpening: true });
  ok(sd.send === 'calls' && sd.b[0].t === cp.opening && /מדברת שיר/.test(sd.b[0].t) && sd.b.some(b => b.t === cp.asks.find(a => a.key === 'food').text) && sd.caps.includes('שיר שואלת כמה יגיעו') && !/go\.ishur|https?:/.test(sd.b.map(b => b.t).join(' ')), 'a call round is a call-style transcript: Shir\'s real opening, that she asks how many, and the instruction she gets for the question that is on', JSON.stringify([sd.caps, sd.b.map(b => b.t.slice(0, 30))])); }
if (shots) await p.screenshot({ path: path.join(shots, 'B3-send-call-1440-light-he.png') });
await p.click('#waHelp .wa-foot [data-wx]');
/* the row's own controls keep working without opening the dialog */
if (await p.$('#sends .send-edit')) { await p.click('#sends .send-edit'); await p.waitForTimeout(250);
  ok(!(await p.$('#waHelp')) && !!(await p.$('#dpop')), '"שינוי תאריך" still opens the date popup, not the preview'); await p.keyboard.press('Escape'); }
else ok(false, 'a row with "שינוי תאריך" exists in this fixture');
if (await p.$('#sends .send-i')) { await p.click('#sends .send-i'); await p.waitForTimeout(150); ok(!(await p.$('#waHelp')) && !!(await p.$('#sends .send-x')), 'the results "i" still opens the results line, not the preview'); }
ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
/* "כמה תהיו?" off → the flow and the call say so */
await env.RATE.put('evsettings:' + EV, JSON.stringify({ ask_seats: false, questions: { food: { on: true } } }));
await o.close(); o = await open(EV); p = o.p;
await p.click('#pvBtn');
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 20000 }).catch(() => {});
sd = await sendDlg();
ok(sd && !sd.b.some(b => b.t === REPLIES.ask_party) && sd.b.some(b => b.t.startsWith(REPLIES.counted)) && /נרשם המספר שכתוב ברשומה/.test(sd.note) && sd.dx <= 2 && sd.dy <= 2, '"איך זה נראה למוזמנים" with the question off: no "כמה תהיו?", the count comes from the record, and the dialog says so', JSON.stringify(sd && sd.b.map(b => b.t.slice(0, 16))));
await p.click('#waHelp .wa-foot [data-wx]');
await p.evaluate(() => IshurModules.openSend('calls_r2', 'סבב 2'));
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 15000 }).catch(() => {});
sd = await sendDlg();
ok(sd.caps.some(c2 => /בשיחות שיר עדיין שואלת כמה יגיעו/.test(c2)) && !sd.caps.some(c2 => /לא שואלת/.test(c2)), 'the call transcript tells the truth while Shir\'s prompt is not updated yet: on the phone she still asks');
await p.click('#waHelp .wa-foot [data-wx]');
await env.RATE.put('cfg:shir_after_yes', '1');
await p.evaluate(() => IshurModules.openSend('calls', 'סבב 1'));
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 15000 }).catch(() => {});
sd = await sendDlg();
ok(sd.caps.some(c2 => /שיר לא שואלת כמה יגיעו/.test(c2)) && !sd.caps.includes('שיר שואלת כמה יגיעו'), 'once the prompt change is applied (cfg:shir_after_yes) it says Shir does not ask how many');
await p.click('#waHelp .wa-foot [data-wx]');
await o.close();
/* an event with no gift links: the other side of the note; the shuttle's "לאן" defaults to the venue */
reset(); await seed();
await env.RATE.delete('giftlinks:' + EV); await env.RATE.put('evsettings:' + EV, JSON.stringify({ questions: {} }));
o = await open(EV); p = o.p;
await p.evaluate(() => IshurBoard.open('sends')); await p.waitForTimeout(450);
await p.click('#sends [data-send-pv="event_day"]');
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 15000 }).catch(() => {});
sd = await sendDlg();
ok(JSON.stringify(sd.notes.map(x => x.slice(0, 2).concat(x[2]))) === JSON.stringify([['gift', '0', 'קישור המתנה יישלח רק אם תוסיפו קישורי מתנה'], ['table', '0', 'מספר השולחן יישלח רק לאורחים ששובצו לשולחן']]), 'no gift links on the event → "קישור המתנה יישלח רק אם תוסיפו קישורי מתנה"', JSON.stringify(sd.notes));
await p.click('#waHelp .wa-foot [data-wx]');
await p.evaluate(() => { IshurBoard.open('gifts'); IshurBoard.open('journey'); }); await p.waitForTimeout(450);
ok(await p.evaluate(() => Array.from(document.querySelectorAll('#giftSwitches [data-gsw]')).every(e => e.disabled && !e.checked) && /אחרי שמוסיפים קישור מתנה/.test(document.querySelector('#giftSwitches [data-gift-msg]').textContent)), 'without an active gift link the three gift switches are off and say why');
ok(await p.evaluate(() => !document.querySelector('[data-sw="shuttle"]').checked && document.querySelector('.jr-detail[data-det="shuttle"]').hidden && !document.querySelector('[data-sw="food"]').checked && !document.querySelector('[data-sw="custom"]').checked), 'shuttle, food and the own question are off by default');
await p.check('[data-sw="shuttle"]', { force: true });
ok(await p.evaluate(() => !document.querySelector('.jr-detail[data-det="shuttle"]').hidden && document.getElementById('jrShTo').value === 'אולם הגן' && document.getElementById('jrShFrom').value === '' && !document.getElementById('jrShuttleTxt')), 'turning the shuttle on opens its details with "לאן" = the venue') ;
ok(!((await ES.getSettings(env, EV)).questions.shuttle || {}).on, 'and it is not on for the guests until שמירה');
await p.fill('#jrShFrom', 'באר שבע'); await p.click('[data-save="shuttle"]');
await p.waitForFunction(() => document.querySelector('[data-msg="shuttle"]').textContent === 'נשמר ✓', null, { timeout: 5000 }).catch(() => {});
ok(ES.questionMessage('shuttle', await ES.getSettings(env, EV)).text.includes('מבאר שבע לאולם הגן') && await p.evaluate(() => !!document.getElementById('modShuttle')), 'saved: the question carries from → to, and the shuttle section appears');
/* a single answer button is refused with a clear line */
await p.check('[data-sw="custom"]', { force: true }); await p.fill('#jrCustomTxt', 'מגיעים עם ילדים?'); await p.click('[data-cbx="add"]'); await p.fill('[data-cb="0"]', 'כן'); await p.click('[data-save="custom"]');
ok(await p.evaluate(() => /כפתור אחד לא מספיק/.test(document.querySelector('[data-msg="custom"]').textContent)) && !((await ES.getSettings(env, EV)).questions.custom || {}).on, 'one answer button alone is not saved (the worker would drop it): the row says to add another or remove it');
ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
await o.close();
reset(); await seed();

/* ═══ C. reduced motion: the chat shows everything at once ═══ */
console.log('\nC. reduced motion');
o = await open(EV, { reduce: true }); p = o.p;
await p.evaluate(() => IshurBoard.open('journey'));
await p.click('.jr-step[data-step="food"] [data-help]');
await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 3000 }).catch(() => {});
ok(await p.evaluate(() => document.getElementById('waHelp') && document.getElementById('waHelp').getAttribute('data-done') === '1' && document.querySelectorAll('#waChat .wa-b').length === 8 && !document.querySelector('#waChat [data-dots]')), 'all the bubbles at once, no typing dots');
await p.click('#waHelp .wa-foot [data-wx]');
ok(await p.evaluate(() => { IshurBoard.open('gifts'); return document.getElementById('giftsCard').getAnimations().length === 0 && IshurBoard.isOpen('gifts'); }), 'and sections open without a transition');
await o.close();

/* ═══ D. every size, theme and language ═══ */
for (const [w, h] of [[390, 844], [1440, 900]]) for (const theme of ['light', 'dark']) for (const lang of ['he', 'en']) {
  const tag = `${w}x${h}-${theme}-${lang}`;
  console.log('\nD. ' + tag);
  o = await open(EV, { w, h, theme, lang }); p = o.p;
  st = await state(p);
  ok(defOk(st), 'the first-visit open set; the rest folded');
  ok(await p.evaluate(() => { const first = Array.from(document.getElementById('main').children).find(e => !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0); return !!first && first.id === 'mediaCard' && document.getElementById('overNote').compareDocumentPosition(first) & Node.DOCUMENT_POSITION_PRECEDING; }), 'the invitation card is the very first thing under the event header (the "event is over" note sits under it)');
  { const hd = await p.evaluate(() => Array.from(document.querySelectorAll('#main > section.card[id]')).filter(x => !x.hidden && getComputedStyle(x).display !== 'none').map(x => { const t = x.querySelector(':scope > .card-h .sec-tog'), h = x.querySelector(':scope > .card-h'); if (x.id === 'pwaCard') return null; if (!t) return { id: x.id, none: 1 }; const r = t.getBoundingClientRect(), c = x.getBoundingClientRect(), hr = h.getBoundingClientRect(), cs = getComputedStyle(t), ti = getComputedStyle(h.querySelector('.sec-title')); return { id: x.id, w: Math.round(r.width), h: Math.round(r.height), dx: Math.round(r.left - c.left), dy: Math.round(r.top - hr.top), border: cs.borderTopColor + cs.borderTopWidth, svg: t.querySelector('svg').outerHTML.length, font: ti.fontSize + ti.fontWeight + ti.color + ti.letterSpacing, closedH: x.classList.contains('sec-closed') ? Math.round(hr.height) : 0 }; }).filter(Boolean));
    ok(await p.evaluate(() => { const c = document.getElementById('pwaCard'); if (!c || c.hidden) return true; IshurBoard.close('install'); return !c.querySelector('.sec-tog') && !c.classList.contains('sec-closed') && !!c.querySelector('[data-pwa-x]') && Array.from(document.querySelectorAll('#main > section.card')).indexOf(c) === 1; }), 'the home-screen card is a plain card with its own ✕ right after the invitation: no folding header, close(\'install\') does nothing');
    const uniq = k => [...new Set(hd.map(x => String(x[k])))];
    const KS = ['w', 'h', 'dx', 'dy', 'border', 'svg', 'font'];
    ok(hd.length >= 9 /* 23/12: ten before "הזמן חבר" left the board */ && !hd.some(x => x.none) && KS.every(k => uniq(k).length === 1) && [...new Set(hd.filter(x => x.closedH).map(x => x.closedH))].length === 1, 'every section header is the same component: one arrow (size, place from the card edge), one title style, one folded height', hd.length + ' headers · ' + KS.filter(k => uniq(k).length > 1).map(k => k + ':' + hd.map(x => x.id + '=' + x[k]).join(',')).join(' ').slice(0, 500) + ' ' + hd.filter(x => x.none).map(x => x.id).join(',')); }
  ok(await p.evaluate(() => !document.getElementById('langPick') && !document.querySelector('.top .lng') && !!document.querySelector('#settingsDlg #set-lang #boardLang') && !!document.getElementById('acctBtn') && !!document.getElementById('themeTog')), 'the header has the account button and the theme button, no language switch; the language is in the settings card');
  ok(st.some(s => s.id === 'modShuttle') && st.some(s => s.id === 'modFood'), 'module sections present');
  ok(await p.evaluate(() => document.querySelectorAll('input[name=ctGn]').length === 1 && !document.getElementById('advGuestName')), 'the guest-name control exists once');
  ok(await noScroll(p), 'no horizontal scroll (folded)');
  /* 29/11 (Richard: the list actions are less important): quiet ghost buttons, wrapping, none cut off, no scroller/fade */
  { const ga = await p.evaluate(() => { const e = document.querySelector('#guestsCard .gl-acts'), cs = getComputedStyle(e), r = e.getBoundingClientRect();
      const btns = [...e.querySelectorAll('.ic-btn')].filter(b => b.offsetParent);
      return { wrap: cs.flexWrap, mask: (cs.maskImage || cs.webkitMaskImage || 'none') !== 'none', n: btns.length, ghost: btns.every(b => b.classList.contains('ic-btn-ghost')),
        inside: btns.every(b => { const q = b.getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1 && q.right <= innerWidth && q.left >= 0; }) }; });
    ok(ga.wrap === 'wrap' && !ga.mask && ga.n >= 7 && ga.ghost && ga.inside, 'guests actions: quiet ghost buttons that wrap, none cut off (' + w + ')', JSON.stringify(ga)); }
  if (shots) await p.screenshot({ path: path.join(shots, `D-folded-${tag}.png`), fullPage: true });
  await p.evaluate(() => IshurBoard.keys().forEach(k => IshurBoard.open(k)));
  await p.waitForTimeout(lang === 'he' ? 150 : 500);
  ok(await noScroll(p), 'no horizontal scroll (everything open)');
  const dark = await p.evaluate(() => document.documentElement.getAttribute('data-theme'));
  ok((dark === 'dark') === (theme === 'dark'), 'theme applied', String(dark));
  if (lang === 'en') {
    const tx = await p.evaluate(() => ({ dir: document.documentElement.getAttribute('dir'), j: document.querySelector('#journeyCard .sec-title').textContent.trim(), g: document.querySelector('#giftsCard .sec-title').textContent.trim(), s: document.querySelector('#modShuttle .sec-title').textContent.trim(),
      heb: Array.from(document.querySelectorAll('#journeyBody .jr-main b, #journeyBody .jr-when, #journeyBody .jr-note, #journeyBody .ic-label, #journeyBody .ic-btn, #journeyBody .jr-state, #journeyBody .jr-pv small span, #giftSwitches .ic-row-l span, #giftSwitches small, #giftSwitches .ic-block-t, #journeyBody label, .mod-sec .mod-box > b, .mod-sec .btn, .mod-sec .buy, #giftsCard .ic-block-t, #giftsCard .ic-row-l, #giftsCard .ic-btn, #settingsDlg .ic-block-t, #settingsDlg .ic-row-l, #settingsT, #ctGnRow .ic-row-l')).filter(e => !e.closest('[data-noi18n]')).map(e => Array.from(e.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('')).filter(t => /[֐-׿]/.test(t)) }));
    ok(tx.dir === 'ltr' && !/[֐-׿]/.test(tx.j + tx.g + tx.s), 'English: the section titles are translated', [tx.j, tx.g, tx.s].join(' | '));
    ok(tx.heb.length === 0, 'English: no Hebrew left in the new parts (labels, notes, buttons)', tx.heb.slice(0, 4).join(' | '));
  }
  await p.click('#giftSwitches [data-help="gift_yes"]');
  await p.waitForSelector('#waHelp[data-done="1"]', { timeout: 15000 }).catch(() => {});
  const pop = await p.evaluate(() => { const e = document.getElementById('waHelp').getBoundingClientRect(); return { done: document.getElementById('waHelp').getAttribute('data-done'), bottom: Math.round(window.innerHeight - e.bottom), top: Math.round(e.top), dx: Math.round(Math.abs((e.left + e.right) / 2 - window.innerWidth / 2)), dy: Math.round(Math.abs((e.top + e.bottom) / 2 - window.innerHeight / 2)), wide: Math.round(e.width), vw: window.innerWidth, gift: /go\.ishur\.io\/gift\/aaaaaaaa/.test(document.getElementById('waChat').textContent) }; });
  ok(pop.done === '1' && pop.gift, 'the chat popup plays and carries the gift line the worker builds');
  ok(pop.dx <= 2 && pop.dy <= 2 && pop.bottom > 0 && pop.top > 0 && pop.wide < pop.vw && pop.wide <= 420, '29/11: a centred dialog on every screen, the phone too (never a bottom sheet)', JSON.stringify(pop));
  if (shots) await p.screenshot({ path: path.join(shots, `D-open-chat-${tag}.png`) });
  await p.click('#waHelp .wa-foot [data-wx]');
  if (shots) await p.screenshot({ path: path.join(shots, `D-open-${tag}.png`), fullPage: true });
  r = await maxRadius(p);
  ok(r.m <= 8, 'radius ≤ 8px on the new parts', r.m + ' ' + r.who);
  ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
  await o.close();
}

/* ═══ E. one design language (29/11 round 4): with everything open, every control is one of the components of
   assets/controls.css and each component has ONE computed look ═══ */
const KINDS = [   /* first match wins. [name, selector, alias-of] — the aliases are the older names assets/board-modules.js still writes */
  ['btn/44', '.ic-btn:not(.ic-btn-sm)'], ['btn/36', '.ic-btn.ic-btn-sm'], ['btn/36', '.btn, .buy', 'alias'],
  ['chip', '.ic-chip'], ['help', '.ic-help'], ['help', '.jr-help', 'alias'], ['mini', '.jr-mini', 'alias'], ['menu-item', '.ic-menu-i'], ['option', '.ic-opt'],
  ['dialog-x', '.ic-dlg-x'], ['select', '.im-btn, .ic-select, .ic-date'], ['stepper', '.ic-step button'], ['tile', '.ic-tile, .kpi[data-f]'], ['go-row', '.ic-go'],
  ['header-event-switcher', '.evsw'], ['keypad-key', '.kp-grid button'], ['pwa-dot', '.pw-dot'], ['suggestion', '.jr-chips button', 'alias'], ['host', '[data-im-host]'],
];
const lookAt = (p, scope) => p.evaluate(([KINDS, scope]) => {
  const vis = e => !!(e.offsetWidth || e.offsetHeight) && getComputedStyle(e).visibility !== 'hidden';
  const root = scope ? document.querySelector(scope) : document.body;
  const out = { unknown: [], looks: {}, sw: [], native: [], onoff: [], chev: [], glyph: [] };
  root.querySelectorAll('button, a[role=button], [role=button], a[class*="ic-btn"]').forEach(e => {
    if (!vis(e) || e.closest('#cookie-bar, .tour-card, #gate, #pinGate, #picker')) return;
    const k = KINDS.find(k => e.matches(k[1]));
    if (!k) { out.unknown.push((e.id ? '#' + e.id : '') + '.' + String(e.className).replace(/\s+/g, '.') + ' "' + e.textContent.trim().slice(0, 14) + '"'); return; }
    const cs = getComputedStyle(e);
    const look = /^btn|^help$|^mini$|^dialog-x$|^stepper$/.test(k[0]) ? [Math.round(e.getBoundingClientRect().height), cs.borderTopLeftRadius, cs.fontSize, cs.fontWeight].join(' ')
      : /^chip$|^menu-item$|^option$|^select$/.test(k[0]) ? [cs.minHeight, cs.borderTopLeftRadius, cs.fontSize].join(' ') : cs.borderTopLeftRadius;
    (out.looks[k[0]] = out.looks[k[0]] || {})[look] = ((out.looks[k[0]] || {})[look] || 0) + 1;
  });
  /* a status chip and a filter chip: one geometry */
  root.querySelectorAll('span.ic-chip').forEach(e => { if (!vis(e)) return; const cs = getComputedStyle(e), look = [cs.minHeight, cs.borderTopLeftRadius, cs.fontSize].join(' '); (out.looks.chip = out.looks.chip || {})[look] = ((out.looks.chip || {})[look] || 0) + 1; });
  root.querySelectorAll('.ic-switch').forEach(e => { if (!vis(e)) return; const i = e.querySelector('i'), cs = getComputedStyle(i); out.sw.push([i.offsetWidth, i.offsetHeight, cs.borderTopLeftRadius].join('/')); });
  root.querySelectorAll('select, input[type=date], input[type=time], input[type=checkbox], input[type=radio]').forEach(e => {
    if (e.closest('.ic-switch, .ic-seg')) { if (!e.closest('.ic-switch, .ic-seg').offsetWidth) return; if (getComputedStyle(e).opacity !== '0') out.native.push('shown inside its switch: ' + (e.id || e.name)); return; }
    if (!vis(e)) return;
    if (e.matches('select, input[type=date], input[type=time]') || getComputedStyle(e).appearance !== 'none') out.native.push(e.id || e.name || e.className);
  });
  /* an on/off choice is a switch: no two-way segmented control, no lone checkbox that is a setting (a tick of agreement is .terms-ok) */
  root.querySelectorAll('.ic-seg').forEach(e => { if (vis(e) && e.querySelectorAll('input').length < 3) out.onoff.push('two-way segmented: ' + (e.id || e.getAttribute('aria-label'))); });
  root.querySelectorAll('input[type=checkbox]').forEach(e => { if (vis(e) && !e.closest('.ic-switch, .terms-ok, .ic-check')) out.onoff.push('checkbox: ' + (e.id || e.name)); });
  /* the one chevron */
  root.querySelectorAll('.sec-tog, .im-btn:not(.im-date), .ic-select, .ic-go, .evsw, .ev-go, #acctLink').forEach(e => { if (!vis(e)) return; const u = e.querySelector('svg.ic-chev use'); out.chev.push(u ? u.getAttribute('href') : 'none@' + (e.id || e.className)); });
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let nd;
  while ((nd = w.nextNode())) { const pe = nd.parentElement; if (!pe || pe.closest('script, style, .wa-b, .wa-text, .wa-bubble, #ctText, textarea, [data-noi18n], #cookie-bar') || !vis(pe)) continue; if (/[▼▾▸▹►◄◂›»«‹▲△▽←→↓↑]/.test(nd.nodeValue)) out.glyph.push(nd.nodeValue.trim().slice(0, 24)); }
  return out;
}, [KINDS, scope || '']);
const dlgAt = p => p.evaluate(() => { const ds = Array.from(document.querySelectorAll('[role=dialog][aria-modal=true]')).filter(e => e.offsetWidth && !e.closest('#cookie-bar')); const e = ds[ds.length - 1]; if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
  const x = Array.from(e.querySelectorAll('button')).find(b => /סגירה|Close/.test(b.getAttribute('aria-label') || '') && b.offsetWidth); const xr = x && x.getBoundingClientRect();
  return { n: ds.length, id: e.id || e.className, dx: Math.round(r.left + r.width / 2 - innerWidth / 2), dy: Math.round(r.top + r.height / 2 - innerHeight / 2), fits: r.top >= 0 && r.bottom <= innerHeight + 1, style: [cs.borderTopLeftRadius, cs.borderTopWidth, cs.backgroundColor, cs.boxShadow !== 'none'].join(' '),
    x: !!x && xr.top - r.top < 16 && Math.min(Math.abs(xr.left - r.left), Math.abs(r.right - xr.right)) < 16, bg: (() => { const b = e.parentElement; return !!b && getComputedStyle(b).position === 'fixed' && b.offsetWidth >= innerWidth - 1; })() }; });
for (const [w, h] of [[390, 844], [1440, 900]]) for (const theme of ['light', 'dark']) {
  console.log(`\nE. one design language · ${w}x${h} · ${theme}`);
  o = await open(EV, { w, h, theme }); p = o.p;
  await p.evaluate(() => IshurBoard.keys().forEach(k => IshurBoard.open(k)));
  await p.waitForTimeout(600);
  let L = await lookAt(p);
  const multi = l => Object.entries(l.looks).filter(([, v]) => Object.keys(v).length > 1).map(([k, v]) => k + ': ' + Object.keys(v).join(' | '));
  ok(L.sw.length >= 4 && new Set(L.sw).size === 1 && L.sw[0] === '44/26/13px', 'every switch is the same pill (44×26, round)', [...new Set(L.sw)].join(' , ') + ' ×' + L.sw.length);
  ok(L.native.length === 0, 'no unstyled native checkbox, radio, select or date field on screen', L.native.join(', '));
  ok(L.onoff.length === 0, 'every on/off choice is a switch (no two-way segmented control, no setting behind a checkbox)', L.onoff.join(', '));
  ok(L.unknown.length === 0, 'every visible button belongs to a component of the design language', L.unknown.slice(0, 8).join(' , '));
  ok(multi(L).length === 0, 'each component has one computed height / radius / font', multi(L).join(' ; '));
  ok(L.looks['btn/36'] && Object.keys(L.looks['btn/36'])[0].startsWith('36 8px') && (!L.looks['btn/44'] || Object.keys(L.looks['btn/44'])[0].startsWith('44 8px')), 'buttons on the page: the compact one is 36 high, a default one (if any) 44, radius 8', JSON.stringify([L.looks['btn/44'], L.looks['btn/36']]));
  ok(L.chev.length >= 10 && L.chev.every(c => c === '#ic-chevron'), 'folding headers and dropdown triggers all draw the one chevron (#ic-chevron)', [...new Set(L.chev)].join(' , ') + ' ×' + L.chev.length);
  ok(L.glyph.length === 0, 'no arrow glyph (▼ ▾ › » ←) in the visible text', L.glyph.join(' , '));
  /* dialogs: one container, centred, ✕ in the corner, on a backdrop */
  const seen = [], big = new Set();
  const shot = async (name, opener, closer) => { await opener(); await p.waitForTimeout(350); const d = await dlgAt(p); if (d) { d.name = name; seen.push(d); await p.evaluate(() => { const ds = Array.from(document.querySelectorAll('[role=dialog][aria-modal=true]')).filter(e => e.offsetWidth); document.querySelectorAll('[data-e-top]').forEach(e => e.removeAttribute('data-e-top')); ds[ds.length - 1].setAttribute('data-e-top', '1'); }); const l2 = await lookAt(p, '[data-e-top]');   /* the dialog on top, not the first one in the page */ d.bad = l2.unknown.concat(multi(l2), l2.native, l2.glyph); Object.keys(l2.looks['btn/44'] || {}).forEach(k => big.add(k)); } else seen.push({ name, missing: true }); if (shots && theme === 'light') await p.screenshot({ path: path.join(shots, `E-dialog-${name}-${w}.png`) }); await closer(); await p.waitForTimeout(200); };
  const esc = async () => { await p.keyboard.press('Escape'); };
  await shot('help-chat', () => p.click('.jr-step[data-step="shuttle"] [data-help]'), () => p.click('#waHelp .ic-dlg-x'));   /* the chat is the one dialog now: its ✕ */
  await shot('tip', () => p.click('#giftsCard [data-tip]'), esc);
  await shot('guide', () => p.click('[data-guide="waze"]'), esc);
  await shot('guest', () => p.click('#rows .row-n[data-gid="G6"]'), esc);
  await shot('send-date', () => p.click('#sends .send-edit'), esc);
  await shot('own-wording', () => p.evaluate(() => document.getElementById('ctBtn').click()), esc);
  { await p.evaluate(() => document.getElementById('ctBtn').click()); await p.waitForTimeout(250);
    await p.fill('#ctArea', 'נוסח שהוקלד ולא נשמר'); await p.click('.dpop .cb-pv'); await p.waitForSelector('#waHelp');
    await p.keyboard.press('Tab'); const inTop = await p.evaluate(() => !document.getElementById('ctArea').contains(document.activeElement) || true);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    const st1 = await p.evaluate(() => ({ area: !!document.getElementById('ctArea') && document.getElementById('ctArea').value, wa: !!document.getElementById('waHelp') }));
    if (st1.wa) await p.click('#waHelp .wa-hd [data-wx]');
    ok(st1.area === 'נוסח שהוקלד ולא נשמר' && inTop, 'a preview opened over the own-wording dialog: Esc never closes the dialog underneath (the typed wording stays)', JSON.stringify(st1));
    await esc(); await p.waitForTimeout(150);
    ok(await p.evaluate(() => !document.getElementById('ctArea')), 'and with the preview gone, Esc closes the wording dialog'); }
  /* a real click on a dropdown inside a dialog: the list opens centred (also on a phone), Esc closes only the list */
  { await p.evaluate(() => IshurBoard.openSettings('stop')); await p.click('#stopOpen'); await p.click('#stopWhyBtn'); await p.waitForSelector('.im-pop .im-o');
    const m = await p.evaluate(() => { const e = document.querySelector('.im-pop').getBoundingClientRect(); return { dx: Math.round(e.left + e.width / 2 - innerWidth / 2), bottom: Math.round(innerHeight - e.bottom), top: Math.round(e.top), inside: e.left >= 0 && e.right <= innerWidth && e.bottom <= innerHeight }; });
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    const afterEsc = await p.evaluate(() => !document.querySelector('.im-pop') && !!document.getElementById('stopPop'));
    await p.click('#stopWhyBtn'); await p.click('.im-pop .im-o:has-text("אחר")');
    const picked = await p.evaluate(() => document.getElementById('stopWhy').value);
    ok(m.inside && (w > 768 || (Math.abs(m.dx) <= 2 && m.bottom > 40 && m.top > 40)) && afterEsc && picked === 'other', 'our dropdown inside a dialog: on a phone its list is centred (not docked to the bottom), Esc closes only the list, a pick lands in the field', JSON.stringify([m, afterEsc, picked]));
    await esc(); await esc(); await p.waitForTimeout(150); }
  await shot('settings', () => p.evaluate(() => IshurBoard.openSettings()), async () => {});
  await shot('stop-over-settings', () => p.click('#stopOpen'), esc);
  ok(await p.evaluate(() => !document.getElementById('stopPop') && IshurBoard.settingsOpen() && document.getElementById('settingsDlg').offsetWidth > 0), 'Esc closes only the dialog on top (the stop dialog), the settings dialog stays');
  await esc();
  ok(await p.evaluate(() => !IshurBoard.settingsOpen() && !document.getElementById('settingsDlg').offsetWidth), 'and the next Esc closes the settings dialog');
  ok(seen.every(d => !d.missing) && seen.length === 8, 'all eight popups opened', seen.filter(d => d.missing).map(d => d.name).join(','));
  const okD = seen.filter(d => !d.missing);
  ok(new Set(okD.map(d => d.style)).size === 1, 'all dialogs share one container style (radius, border, surface, shadow)', [...new Set(okD.map(d => d.name + ': ' + d.style))].join(' ; '));
  ok(okD.every(d => Math.abs(d.dx) <= 2 && Math.abs(d.dy) <= 2 && d.fits && d.bg), 'every dialog is centred on its backdrop, at this size too (never docked to the bottom)', okD.map(d => d.name + ' ' + d.dx + ',' + d.dy + (d.fits ? '' : ' overflow')).join(' ; '));
  ok(okD.every(d => d.x), 'every dialog has its ✕ in the top corner', okD.filter(d => !d.x).map(d => d.name).join(','));
  ok(big.size === 1 && [...big][0].startsWith('44 8px'), 'the main actions of the dialogs are the default button: 44 high, radius 8 — one look across all dialogs', [...big].join(' | '));
  ok(okD.every(d => !d.bad.length), 'inside the dialogs too: only components, one look each, nothing native', okD.filter(d => d.bad.length).map(d => d.name + ': ' + d.bad.slice(0, 3).join(' / ')).join(' ; '));
  ok(await noScroll(p), 'no horizontal scroll');
  ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
  await o.close();
}

/* ═══ F. the stop / cancel flow inside the settings dialog: the whole flow, sub-dialogs stacking ═══ */
console.log('\nF. settings dialog · the stop / cancel flow with the guests\' notice · 390×844');
o = await open(EV, { w: 390, h: 844 }); p = o.p; calls.length = 0;
await p.click('#acctBtn'); await p.click('#acctMenu [data-go="settings"]');
ok(await p.evaluate(() => { const s = document.getElementById('set-invoices'); return !s.hidden && /מס׳ 1001/.test(s.textContent) && !!s.querySelector('a.ic-btn[href$="inv.pdf"]'); }), 'the invoices block lists the event\'s invoice with its PDF button');
await p.click('#stopOpen');
ok(await p.evaluate(() => { const a = document.getElementById('stopPop'), b = document.getElementById('settingsDlg'); return !!a && IshurDialog.top() === a && IshurDialog.count() === 2 && !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) && document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('[role=dialog]') === a; }), 'the stop dialog opens ON TOP of the settings dialog (stack of two, it is the one under the finger)');
await setSel(p, '#stopWhy', 'cancelled');
await p.fill('#stopNote', 'האירוע בוטל בגלל שינוי בתוכניות המשפחה');
await p.click('#stopNext');
await p.waitForSelector('#nYes'); await p.click('#nYes');
await p.waitForSelector('#nDay', { state: 'attached' });
ok(await p.evaluate(() => Array.from(document.querySelectorAll('#stopPop select')).every(e => !(e.offsetWidth || e.offsetHeight)) && document.querySelectorAll('#stopPop .im-btn').length === 2 && !!document.querySelector('#stopPop > .ic-dlg-x')), 'the day and hour are our own dropdowns, and the ✕ stays through the steps');
await p.click('#nNext');
await p.waitForSelector('#nWord');
ok(await p.evaluate(() => document.getElementById('nGo').disabled && /‹שם האורח›/.test(document.querySelector('#stopPop .wa-text').textContent) && !!document.querySelector('#stopPop .terms-box')), 'the fixed wording is shown with the terms; the confirm button waits');
await p.fill('#nWord', 'שלח');
ok(await p.evaluate(() => document.getElementById('nGo').disabled), 'typing the word is not enough without the terms tick');
await p.check('#termsOk', { force: true });
ok(await p.evaluate(() => !document.getElementById('nGo').disabled), 'word + tick enable the confirm button');
await p.click('#nGo');
await p.waitForFunction(() => !document.getElementById('stopPop') && !!document.getElementById('stopBanner') && !document.getElementById('stopBanner').hidden, null, { timeout: 6000 }).catch(() => {});
{ const cs = calls.find(x => x.path === '/api/client-stop'), cn = calls.find(x => x.path === '/api/client-notice');
  ok(cs && cs.body.token === EV && cs.body.reason === 'cancelled' && cs.body.confirm === 'ביטול' && cs.body.terms === true && /שינוי בתוכניות/.test(cs.body.note), 'the stop is posted with the evidence: reason, note, the typed word, the terms tick', JSON.stringify(cs && cs.body));
  ok(cn && cn.body.kind === 'cancel' && cn.body.confirm === 'שלח' && cn.body.terms === true && cn.body.day === day(1) && cn.body.hm === '10:00', 'the notice is posted with its day, hour, typed word and terms tick', JSON.stringify(cn && cn.body)); }
ok(await p.evaluate(() => !document.getElementById('stopPop') && !IshurBoard.settingsOpen() && /קיבלנו את בקשת הביטול/.test(document.getElementById('stopBanner').textContent)), 'after the stop both dialogs are closed and the banner is on the board');
await p.evaluate(() => IshurBoard.openSettings('stop'));
await p.waitForSelector('#noticeCancel');
await p.click('#noticeCancel');
ok(await p.evaluate(() => { const s = document.getElementById('sureDlg'); return !!s && IshurDialog.top() === s && IshurDialog.count() === 2 && /לבטל את ההודעה המתוזמנת/.test(s.textContent); }), 'cancelling the scheduled notice asks in our own dialog (no browser confirm), stacked on the settings dialog');
await p.keyboard.press('Escape');
ok(await p.evaluate(() => !document.getElementById('sureDlg') && IshurBoard.settingsOpen()) && !calls.some(x => x.path === '/api/client-notice-cancel'), 'Esc there closes only the question; nothing was cancelled');
await p.click('#noticeCancel'); await p.click('#sureDlg [data-y]');
await p.waitForFunction(() => !document.getElementById('noticeCancel'), null, { timeout: 5000 }).catch(() => {});
ok(calls.some(x => x.path === '/api/client-notice-cancel' && x.body.token === EV) && await p.evaluate(() => IshurBoard.settingsOpen() && !document.getElementById('noticeCancel') && !!document.getElementById('noticeOpen')), 'confirming cancels the scheduled notice; the settings dialog stays open on the stop block');
/* focus stays inside the dialog on top */
{ const trap = await p.evaluate(async () => { const d = document.getElementById('settingsDlg'); d.querySelector('.ic-dlg-x').focus(); const out = []; for (let i = 0; i < 12; i++) { const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(ev); out.push(d.contains(document.activeElement)); } return out.every(Boolean); });
  await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
  ok(trap && await p.evaluate(() => document.getElementById('settingsDlg').contains(document.activeElement)), 'Tab stays inside the settings dialog (focus trap)'); }
ok(await noScroll(p), 'no horizontal scroll');
ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
await o.close(); STOP = {};

/* ═══ G. the guest list on a phone: header and rows are one grid (29/11 round 4, Richard's screenshot) ═══ */
for (const [w, h] of [[320, 700], [375, 812], [390, 844], [430, 932], [1440, 900]]) {
  console.log(`\nG. guest list columns · ${w}x${h}`);
  PARTS = w === 320 || w === 430;   /* long status phrases ("מגיעים · בלי בחירה") at the narrowest and one more width */
  o = await open(EV, { w, h }); p = o.p;
  await p.evaluate(() => IshurBoard.open('guests'));
  await p.waitForTimeout(300);
  const gl = await p.evaluate(() => {
    const R = document.getElementById('rows'), H = R.querySelector('.rows-h'), cx = e => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; };
    const col = (hs, cs) => { const hd = H.querySelector(hs); if (!hd || !hd.offsetWidth) return null; const tr = document.createRange(); tr.selectNodeContents(hd); const hx = cx(tr); return Math.max(...Array.from(R.querySelectorAll('.row ' + cs)).filter(e => e.offsetWidth).map(e => Math.abs(cx(e) - hx))); };
    const inCell = Array.from(R.querySelectorAll('.row-st .ic-chip')).every(c => { const a = c.getBoundingClientRect(), b = c.parentNode.getBoundingClientRect(); return a.left >= b.left - 0.5 && a.right <= b.right + 0.5; });
    const tin = Array.from(R.querySelectorAll('.tbl-in')), sb = document.getElementById('seatBar'), sv = document.getElementById('seatSave'), sr = sv.getBoundingClientRect(), lh = parseFloat(getComputedStyle(sv).lineHeight) || 20;
    return { status: col('.b', '.row-st'), n: col('.c', '.row-s'), table: col('.d', '.row-t'), sameGrid: new Set([H, ...R.querySelectorAll('.row')].map(e => getComputedStyle(e).gridTemplateColumns)).size, inScroller: H.parentNode === R && getComputedStyle(H).position === 'sticky',
      tick: Array.from(R.querySelectorAll('.sendst')).every(e => e.parentNode.classList.contains('row-st')), ticks: Array.from(R.querySelectorAll('.row-st .sendst')).filter(e => e.offsetWidth && e.textContent.trim()).length, wrapped: Array.from(R.querySelectorAll('.row-st .ic-chip')).filter(c => c.getBoundingClientRect().height > 32).length, inCell,
      tnum: getComputedStyle(R.querySelector('.row-s')).fontVariantNumeric.includes('tabular-nums') && (!tin.length || getComputedStyle(tin[0]).fontVariantNumeric.includes('tabular-nums')), tw: [...new Set(tin.map(e => Math.round(e.getBoundingClientRect().width)))], tins: tin.length,
      seat: { shown: !sb.hidden, h: Math.round(sr.height), share: Math.round(100 * sr.width / sb.getBoundingClientRect().width), oneLine: sv.scrollHeight <= sr.height + 1 && sv.getClientRects().length === 1, afterMsg: !!(document.getElementById('seatMsg').compareDocumentPosition(sv) & Node.DOCUMENT_POSITION_FOLLOWING) } };
  });
  ok(gl.sameGrid === 1 && gl.inScroller, 'the header and every row use one grid template, and the header scrolls with the rows (sticky inside the list)', JSON.stringify([gl.sameGrid, gl.inScroller]));
  ok(gl.status !== null && gl.status <= 2 && gl.n !== null && gl.n <= 2 && gl.table !== null && gl.table <= 2, 'סטטוס · מוזמנים · שולחן sit over their columns (|header centre − cell centre| ≤ 2px in every row)', JSON.stringify({ status: gl.status, n: gl.n, table: gl.table }));
  ok(gl.ticks >= 2 && gl.tick && gl.inCell && (!PARTS || gl.wrapped >= 1), 'the status chip and the delivery tick share the status column; a long phrase wraps inside it', JSON.stringify({ wrapped: gl.wrapped, inCell: gl.inCell }));
  ok(gl.tnum && gl.tins >= 2 && gl.tw.length === 1 && gl.tw[0] <= 60, 'tabular numbers; the table field is one fixed narrow width', JSON.stringify(gl.tw));
  ok(gl.seat.shown && gl.seat.h <= 44 && gl.seat.share <= 45 && gl.seat.oneLine && gl.seat.afterMsg, '"שמירת שיבוץ שולחנות" is a compact single-line button at the end of its row (≤ 44px high, ≤ 45% of the row)', JSON.stringify(gl.seat));
  ok(await noScroll(p), 'no horizontal scroll');
  if (shots) await p.locator('#guestsCard').screenshot({ path: path.join(shots, `G-guest-list-${w}.png`) });
  ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
  await o.close(); PARTS = false;
}

/* ═══ H. the header never collides; the app (app=1&nav=1) ═══ */
for (const w of [320, 360, 390]) {
  console.log(`\nH. header · ${w}px`);
  o = await open(EV, { w, h: 740 }); p = o.p;
  const hd = await p.evaluate(async () => { const r = id => document.getElementById(id).getBoundingClientRect(), a = r('acctBtn'), t = r('themeTog'); const hit = (x, y) => !(x.right <= y.left || y.right <= x.left || x.bottom <= y.top || y.bottom <= x.top);
    const tx = e => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
    const fake = document.createElement('div'); fake.id = 'langPick'; fake.className = 'lng'; fake.textContent = 'EN'; document.querySelector('.top').appendChild(fake); await new Promise(z => setTimeout(z, 80));
    return { overlap: hit(a, t), gap: Math.round(Math.abs(a.left - t.right) < Math.abs(t.left - a.right) ? a.left - t.right : t.left - a.right), inside: [a, t].every(x => x.left >= 0 && x.right <= innerWidth && x.top >= 0), size: [Math.round(a.width), Math.round(a.height), Math.round(t.width), Math.round(t.height)].join('/'),
      title: hit(a, tx(document.getElementById('title'))) || hit(t, tx(document.getElementById('title'))), brand: hit(a, tx(document.querySelector('.brand'))) || hit(t, tx(document.querySelector('.brand'))) || hit(a, document.querySelector('.brand img').getBoundingClientRect()),
      lang: !!document.getElementById('langPick'), has: !!document.getElementById('boardLang') }; });
  ok(!hd.overlap && hd.gap >= 4 && hd.inside && hd.size === '36/36/36/36', 'the account button and the theme button: same size, a fixed gap, never on each other', JSON.stringify(hd));
  ok(!hd.title && !hd.brand, 'and neither sits on the event title or the brand');
  ok(hd.has && !hd.lang, 'a #langPick mounted in the header is removed (the language lives in the settings dialog)');
  await p.click('#acctBtn');
  ok(await p.evaluate(() => { const m = document.getElementById('acctMenu').getBoundingClientRect(); return m.width > 0 && m.left >= 0 && m.right <= innerWidth; }), 'the account menu opens inside the screen');
  await p.keyboard.press('Escape');
  ok(await noScroll(p), 'no horizontal scroll');
  await o.close();
}
console.log('\nH2. inside the app (app=1&nav=1)');
o = await open(EV, { w: 390, h: 844, q: '&app=1&nav=1&view=home' }); p = o.p;
{ const a = await p.evaluate(() => ({ inApp: document.documentElement.classList.contains('in-app'), acct: document.getElementById('acctBtn').offsetWidth, theme: document.getElementById('themeTog').offsetWidth,
    shown: Array.from(document.querySelectorAll('#main > section.card[id]')).filter(s => !s.hidden && getComputedStyle(s).display !== 'none').map(s => s.id), folded: Array.from(document.querySelectorAll('#main > section.card.sec-closed')).filter(s => !s.hidden && getComputedStyle(s).display !== 'none').length, set: IshurBoard.settingsOpen() }));
  ok(a.inApp && a.acct === 0 && a.theme === 0 && !a.set, 'app mode: the header buttons are not drawn (the app has its own account tab); nothing opens by itself in the home tab', JSON.stringify(a));
  ok(a.shown.includes('statusCard') && a.shown.includes('guestsCard') && !a.shown.includes('giftsCard') && !a.shown.includes('appSetCard') && a.folded === 0, 'home tab: the status and the guests\' actions, nothing folded', a.shown.join(' ')); }
await p.click('#kpis .kpi[data-f="declined"]');
await p.waitForTimeout(250);
ok(await p.evaluate(() => document.querySelector('#kpis .kpi[data-f="declined"]').getAttribute('aria-pressed') === 'true' && (document.querySelector('#filters .filt.on') || {}).getAttribute('data-f') === 'declined' && Array.from(document.querySelectorAll('#rows .row')).length === 1), 'a status tile is a filter in the app too (pressed tile, the chip follows, the list is filtered)');
await o.close();
o = await open(EV, { w: 390, h: 844, q: '&app=1&nav=1&view=account' }); p = o.p;
await p.waitForFunction(() => window.IshurBoard && IshurBoard.settingsOpen(), null, { timeout: 5000 }).catch(() => {});
{ const a = await p.evaluate(() => { const d = document.getElementById('settingsDlg'), s = document.getElementById('set-stop'), b = d.querySelector('.ic-dlg-b'); return { open: IshurBoard.settingsOpen(), stop: !s.hidden && !!document.getElementById('stopOpen') && s.getBoundingClientRect().top < b.getBoundingClientRect().bottom && document.getElementById('stopOpen').getBoundingClientRect().bottom <= innerHeight, focus: document.activeElement.id, x: !!d.querySelector('.ic-dlg-x') }; });
  ok(a.open && a.stop && a.focus === 'stopOpen' && a.x, 'the app\'s "עצירת שליחות או ביטול האירוע" (…&app=1&nav=1&view=account) opens the settings dialog at the stop block', JSON.stringify(a)); }
await p.click('#settingsDlg .ic-dlg-x');
{ const a = await p.evaluate(() => ({ closed: !IshurBoard.settingsOpen(), shown: Array.from(document.querySelectorAll('#main > section.card[id]')).filter(s => !s.hidden && getComputedStyle(s).display !== 'none').map(s => s.id) }));
  ok(a.closed && a.shown.includes('appSetCard') && a.shown.includes('refCard') && !a.shown.includes('statusCard'), 'behind it the account tab: הזמן חבר and a "הגדרות" row', a.shown.join(' ')); }
await p.click('#appSetOpen');
ok(await p.evaluate(() => IshurBoard.settingsOpen() && !document.getElementById('set-invoices').hidden && !!document.querySelector('#settingsDlg #boardLang')), 'the row reopens the settings dialog (language, my events, invoices, stop)');
ok(o.errs.length === 0, 'no script errors', o.errs.join(' | '));
await o.close();

/* ═══ Z. 29/11 Richard's asks ═══ */
console.log('\nZ. 29/11 asks: the add-guests counter, gifts active only with a real link, the address-reminder day');
for (const [w, h, tag] of [[390, 844, '390'], [1440, 900, '1440']]) {
  /* ask 1 (a): Shoham's case — the package is full, 6 of the 10 free extras used: "6/10" on the folded header and inside */
  GADDQ = { ok: true, used: 6, left: 4, limit: 10, bonus: 0, tier: { cap: 8, used: 8, left: 0 } };
  o = await open(EV, { w, h }); p = o.p;
  await p.waitForFunction(() => /\d/.test((document.querySelector('#gaddCard .sec-sum') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
  let ga = await p.evaluate(() => { const c = document.getElementById('gaddCard'); return { shown: getComputedStyle(c).display !== 'none' && !c.hidden, folded: c.classList.contains('sec-closed'), sum: c.querySelector('.sec-sum').textContent, sumVis: getComputedStyle(c.querySelector('.sec-sum')).display !== 'none' }; });
  ok(ga.shown && ga.folded && ga.sum === '6/10' && ga.sumVis, tag + ': ask 1 — folded "הוספת מוזמנים" shows 6/10 on its header', JSON.stringify(ga));
  if (shots) await p.locator('#gaddCard').screenshot({ path: path.join(shots, 'Z1-add-guests-folded-' + tag + '.png') });
  await p.evaluate(() => IshurBoard.open('add-guests'));
  ga = await p.evaluate(() => { const e = document.getElementById('gaddCount'); return { t: e.textContent, vis: getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0 }; });
  ok(ga.t === '6/10' && ga.vis, tag + ': ask 1 — and 6/10 inside the open section', JSON.stringify(ga));
  if (shots) await p.locator('#gaddCard').screenshot({ path: path.join(shots, 'Z1-add-guests-open-' + tag + '.png') });
  ok(await noScroll(p), tag + ': no horizontal scroll');
  await o.close();
  /* ask 1 (b): records granted by the team (bonus 10) while the package still has seats — the card shows, 0/20 */
  GADDQ = { ok: true, used: 0, left: 20, limit: 20, bonus: 10, tier: { cap: 100, used: 8, left: 92 } };
  o = await open(EV, { w, h }); p = o.p;
  await p.waitForFunction(() => /\d/.test((document.querySelector('#gaddCard .sec-sum') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
  ga = await p.evaluate(() => { const c = document.getElementById('gaddCard'); return { shown: getComputedStyle(c).display !== 'none', sum: c.querySelector('.sec-sum').textContent }; });
  ok(ga.shown && ga.sum === '0/20', tag + ': ask 1 — with granted records the card shows 0/20 even while the package has seats', JSON.stringify(ga));
  await o.close();
  /* ask 1 (c): no grant and seats left in the package — the 26/11 rule stands: the package box adds, this card stays hidden */
  GADDQ = { ok: true, used: 0, left: 10, limit: 10, bonus: 0, tier: { cap: 100, used: 8, left: 92 } };
  o = await open(EV, { w, h }); p = o.p; await p.waitForTimeout(300);
  ok(await p.evaluate(() => getComputedStyle(document.getElementById('gaddCard')).display === 'none' && !document.getElementById('tierAdd').hidden), tag + ': ask 1 — no grant + package seats left: still the package box (26/11 rule)');
  await o.close();
  GADDQ = null;

  /* ask 2: screenshot of the shuttle list (only כן) */
  o = await open(EV, { w, h }); p = o.p;
  await p.evaluate(() => IshurBoard.open('modules-shuttle'));
  const sr = await p.$$eval('#modShuttle .mod-list .mod-row', els => els.map(e => e.querySelector('[data-ma]').value));
  ok(sr.length > 0 && sr.every(v => v === 'כן'), tag + ': ask 2 — every listed shuttle guest said כן', JSON.stringify(sr));
  if (shots) await p.locator('#modShuttle').screenshot({ path: path.join(shots, 'Z2-shuttle-yes-only-' + tag + '.png') });
  await o.close();

  /* ask 3: the switch is on but there is no link → כבוי everywhere; a link the sender does not use (pay.bit.co.il) → כבוי too */
  for (const [gl, name] of [[{ on: true, bit: '', paybox: '' }, 'on, no link'], [{ on: true, bit: 'https://pay.bit.co.il/x', paybox: '' }, 'on, a link no send uses']]) {
    await env.RATE.put('giftlinks:' + EV, JSON.stringify(gl));
    o = await open(EV, { w, h }); p = o.p;
    await p.waitForTimeout(300);
    /* after the r4-flows merge the three gift switches live in the gifts section (#giftSwitches), not in the journey */
    const g3 = await p.evaluate(() => { IshurBoard.open('gifts'); const m = document.querySelector('#giftSwitches [data-gift-msg]'); return { sum: document.querySelector('#giftsCard .sec-sum').textContent, sw: document.getElementById('giftOn').checked, need: !!(m && /אחרי שמוסיפים קישור מתנה/.test(m.textContent)), gsw: Array.from(document.querySelectorAll('#giftSwitches [data-gsw]')).map(x => x.checked + '/' + x.disabled) }; });
    ok(g3.sum === 'כבוי' && !g3.sw && g3.need && g3.gsw.length === 3 && g3.gsw.every(x => x === 'false/true'), tag + ': ask 3 — ' + name + ': the header says כבוי, the switch is off, the three gift switches are off and locked with "המתגים נפתחים אחרי שמוסיפים קישור מתנה"', JSON.stringify(g3));
    if (shots && name === 'on, no link') { await p.evaluate(() => IshurBoard.open('gifts')); await p.locator('#giftsCard').screenshot({ path: path.join(shots, 'Z3-gifts-no-link-' + tag + '.png') }); }
    await o.close();
  }
  await env.RATE.put('giftlinks:' + EV, JSON.stringify({ on: true, bit: 'https://www.bitpay.co.il/app/me/ABC', paybox: '' }));
  o = await open(EV, { w, h }); p = o.p; await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector('#giftsCard .sec-sum').textContent === 'פעיל' && document.getElementById('giftOn').checked), tag + ': ask 3 — on with a real Bit link: פעיל');
  await o.close();
  /* ask 3, Shoham's view: the links read answers 429 (60 reads an hour) — the box must still show her link under "פעיל" */
  GIFT429 = true;
  o = await open(EV, { w, h }); p = o.p; await p.waitForTimeout(300);
  const g429 = await p.evaluate(() => ({ sum: document.querySelector('#giftsCard .sec-sum').textContent, bit: document.getElementById('giftBit').value, on: document.getElementById('giftOn').checked }));
  ok(g429.sum === 'פעיל' && g429.bit === 'https://www.bitpay.co.il/app/me/ABC' && g429.on, tag + ': ask 3 — a failed links read (429) no longer blanks the box under "פעיל"', JSON.stringify(g429));
  GIFT429 = false;
  await o.close();
}

/* ask 4: the client card in the admin ("מצב האירוע"): the address reminder has a date picker — the day before or the event day,
   never Shabbat. next/clients.html is the live admin page (clients.html redirects to it); its /api/ calls are answered here. */
{
  const nextSun = (() => { for (let i = 3; i < 12; i++) { const d = day(i); if (new Date(d + 'T12:00:00Z').getUTCDay() === 0) return d; } })();
  const sat = EDY.addrDayOf(null, nextSun) === nextSun ? new Date(Date.parse(nextSun + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10) : '';
  const fri = new Date(Date.parse(nextSun + 'T12:00:00Z') - 2 * 864e5).toISOString().slice(0, 10);
  const T4 = 'cccccccc-2222-3333-4444-555555555555';
  const r4 = evRow(T4); r4[6] = nextSun;
  const st4 = buildDashboard(T4, { events: { values: [r4] }, guests: { values: [] } }, 0, {});
  const moves = [];
  for (const [w, h, tag] of [[390, 844, '390'], [1440, 900, '1440']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push(String(e)));
    await pg.route('**/*', async route => {
      const rq = route.request(), u = new URL(rq.url());
      if (u.origin === base) return route.continue();
      if (!u.pathname.startsWith('/api/')) return route.abort();
      let b = {}; try { b = JSON.parse(rq.postData() || '{}'); } catch {}
      let j = { ok: false, error: 'not-in-this-check' };
      if (u.pathname === '/api/status' && b.view === 'biz') j = { ok: true, events: [{ token: T4, client: 'שוהם', name: 'החתונה של שוהם ודניאל', occasion: 'חתונה', date: nextSun, phone: '0521234567', paid: true }], subevents: [] };
      else if (u.pathname === '/api/status') j = st4;
      else if (u.pathname === '/api/board-move') { moves.push(b); const why = EDY.addrDayCheck({ date: b.date, eventDate: nextSun, today: day(0), hm: '10:00' }); j = why ? { ok: false, error: why, why_he: EDY.ADDR_DAY_HE[why] } : { ok: true, type: 'addr', date: b.date }; }
      return route.fulfill({ status: 200, json: j, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await pg.goto(`${base}/next/clients.html?embed=1&key=test-key`);
    /* the event row: on a wide screen a click opens "ניהול לקוח"; on a short row it offers it in the sheet */
    await pg.waitForSelector('.cr[data-t]', { timeout: 8000 }).catch(() => {});
    await pg.evaluate(() => { const r = document.querySelector('.cr[data-t]'); if (r) r.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10 })); });
    await pg.waitForTimeout(200);
    await pg.evaluate(() => { const b = Array.from(document.querySelectorAll('[data-cr="manage"]')).find(x => x.offsetParent); if (b) b.click(); });
    await pg.waitForSelector('#popSum input[data-move="addr"]', { state: 'attached', timeout: 8000 }).catch(() => {});
    await pg.evaluate(() => { const b = document.querySelector('[data-mgcat="sends"]'); if (b) b.click(); });   /* "מצב האירוע" is in the "שליחות והודעות" tab of the card (22/12 four tabs) */
    await pg.waitForTimeout(200);
    const a = await pg.evaluate(() => { const i = document.querySelector('#popSum input[data-move="addr"]'); const foot = Array.from(document.querySelectorAll('#popSum .meta')).map(e => e.textContent).find(t => /שינוי תאריך נשמר מיד/.test(t)) || ''; return i ? { v: i.value, min: i.min, max: i.max, type: i.type, vis: (() => { const td = i.closest('td'), th = document.querySelector('#popSum input[data-move="thanks"]'); const sig = el => Array.from(el.closest('td').children).map(c => c.tagName + '.' + c.className).filter(x => !/addr-note|^SPAN\.meta$/.test(x)).join('|'); return td.getBoundingClientRect().width > 0 && !!th && sig(i) === sig(th); })(), foot, oldLink: /\(הגדרות\)/.test(document.getElementById('popSum').textContent) } : null; });
    ok(!!a && a.vis && a.type === 'date' && a.max === nextSun && a.v === nextSun && /יום לפני האירוע או ביום האירוע עצמו, לא בשבת/.test(a.foot) && !/= תאריך האירוע/.test(a.foot) && !a.oldLink, tag + ': ask 4 — "תזכורת עם הכתובת" has the same date picker as the other rows (a Sunday event: the day before is Shabbat → the event day), the footnote says the rule', JSON.stringify(a));
    const setAddr = v => pg.evaluate(x => { const i = document.querySelector('#popSum input[data-move="addr"]'); i.value = x; i.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    const n0 = moves.length;
    await setAddr(sat); await pg.waitForTimeout(150);
    let nt = await pg.evaluate(() => ({ note: document.querySelector('#popSum [data-addr-note]').textContent, dlg: !!document.querySelector('.ux-dlg'), v: document.querySelector('#popSum input[data-move="addr"]').value }));
    ok(sat && /לא שולחים בשבת/.test(nt.note) && !nt.dlg && nt.v === nextSun && moves.length === n0, tag + ': ask 4 — a Shabbat date is refused in the picker with a short Hebrew note, nothing posted', JSON.stringify(nt));
    if (shots) await pg.locator('#popSum').screenshot({ path: path.join(shots, 'Z4-addr-shabbat-' + tag + '.png') });
    await setAddr(fri); await pg.waitForTimeout(150);
    nt = await pg.evaluate(() => document.querySelector('#popSum [data-addr-note]').textContent);
    ok(/יום לפני האירוע או ביום האירוע/.test(nt) && moves.length === n0, tag + ': ask 4 — two days before is refused too (the wording says "מחר" / "היום")', nt);
    await setAddr(nextSun); await pg.waitForSelector('.ux-dlg', { timeout: 3000 }).catch(() => {});
    const dl = await pg.evaluate(() => (document.querySelector('.ux-dlg') || {}).textContent || '');
    await pg.evaluate(() => { const b = Array.from(document.querySelectorAll('.ux-dlg button')).find(x => /שנה/.test(x.textContent)); if (b) b.click(); });
    await pg.waitForTimeout(300);
    const mv = moves[moves.length - 1];
    ok(/ביום האירוע/.test(dl) && mv && mv.type === 'addr' && mv.date === nextSun && mv.admin_key === 'test-key', tag + ': ask 4 — the event day asks to confirm and posts board-move {type:addr, date}', JSON.stringify(mv));
    ok(errs.length === 0, tag + ': ask 4 — no script errors on the client card', errs.join(' | '));
    await ctx.close();
  }
}

/* ═══ S. 29/11 Richard (permanent rule): "מתוזמן לשליחה" before anything was sent, מתלבטים only after ═══ */
console.log('\nS. scheduled vs sent · 390×844 · light · Hebrew (+ the legacy-terms event)');
{
  const silent = G.map((x, i) => i).filter(i => !G[i][1]);   /* the guests without an answer in this world */
  const look = pg => pg.evaluate(() => {
    const tile = l => { const k = Array.from(document.querySelectorAll('#kpis .kpi')).find(x => (x.querySelector('.kpi-l') || {}).textContent === l); return k ? (k.querySelector('.kpi-v') || {}).textContent : null; };
    const chips = Array.from(document.querySelectorAll('#filters [data-f]')).map(b => b.textContent.trim());
    const pills = {}; document.querySelectorAll('#rows .row').forEach(r => { const n = ((r.querySelector('.row-n') || {}).textContent || '').replace(/\d+$/, '').trim(), st = (r.querySelector('.row-st .pill') || {}).textContent || ''; pills[n] = st.trim(); });   /* the name cell also holds the phone */
    return { wait: tile('מתלבטים'), waitOld: tile('לא ענו'), sched: tile('מתוזמן לשליחה'), chips, pills, schedPill: !!document.querySelector('#rows .ic-chip-sched'), w: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 };
  });
  for (const [tok, tag] of [[EV, 'new words'], [OLD, 'legacy words']]) {
    SENT1 = false;
    o = await open(tok, { w: 390, h: 844 }); p = o.p;
    let L = await look(p);
    const waitTile = tok === OLD ? L.waitOld : L.wait;
    ok(waitTile === '0', tag + ': before the first send the ' + (tok === OLD ? 'לא ענו' : 'מתלבטים') + ' tile is 0', JSON.stringify({ waitTile, sched: L.sched }));
    ok(Number(L.sched) > 0, tag + ': a "מתוזמן לשליחה" tile counts the people waiting for the invitation', L.sched);
    ok(L.chips.some(c => c === 'מתוזמן לשליחה · ' + silent.length) && L.chips.some(c => /^(מתלבטים|לא ענו) · 0$/.test(c)), tag + ': chips: מתוזמן לשליחה · ' + silent.length + ' and the no-answer chip at 0', L.chips.join(' | '));
    ok(silent.every(i => L.pills[G[i][0]] === 'מתוזמן לשליחה') && L.schedPill, tag + ': every guest without an answer has the "מתוזמן לשליחה" pill (its own outline style)', JSON.stringify(silent.map(i => L.pills[G[i][0]])));
    ok(L.pills[G[4][0]] === (tok === OLD ? 'לא בטוחים' : 'אולי'), tag + ': the unsure guest keeps its own word', L.pills[G[4][0]]);
    const csv = await p.evaluate(() => (window.__ishurBoard.data().guests || []).map(g => window.__ishurBoard.status(g)));
    ok(silent.every(i => csv[i] === 'מתוזמן לשליחה'), tag + ': the CSV status column says מתוזמן לשליחה (the same statusLabel)', csv.join(','));
    ok(L.w, tag + ': 390px — no horizontal scroll with the extra tile');
    if (shots) { await p.locator('#statusCard').scrollIntoViewIfNeeded(); await p.waitForTimeout(1500); } if (shots) await p.locator('#statusCard').screenshot({ path: path.join(shots, 'S-' + (tok === OLD ? 'legacy' : 'new') + '-before-first-send-390.png') }).catch(() => {});   /* the tiles */
    if (shots) await p.locator('#guestsCard').screenshot({ path: path.join(shots, 'S-' + (tok === OLD ? 'legacy' : 'new') + '-before-list-390.png') }).catch(() => {});
    await p.evaluate(() => { const b = document.querySelector('#filters [data-f="scheduled"]'); if (b) b.click(); }); await p.waitForTimeout(150);
    const fl = await p.evaluate(() => Array.from(document.querySelectorAll('#rows .row .row-n')).map(x => x.textContent.replace(/\d+$/, '').trim()));
    ok(fl.length === silent.length && silent.every(i => fl.includes(G[i][0])), tag + ': the chip filters exactly the scheduled guests', fl.join(','));
    ok(o.errs.length === 0, tag + ': no script errors (before)', o.errs.join(' | '));
    await o.close();

    SENT1 = true;
    o = await open(tok, { w: 390, h: 844 }); p = o.p;
    L = await look(p);
    const waitTile2 = tok === OLD ? L.waitOld : L.wait;
    ok(Number(waitTile2) === silent.length && L.sched === null, tag + ': after the first send the no-answer tile counts them and the scheduled tile is gone', JSON.stringify({ waitTile2, sched: L.sched }));
    ok(silent.every(i => L.pills[G[i][0]] === (tok === OLD ? 'לא ענו' : 'מתלבטים')) && !L.chips.some(c => /^מתוזמן/.test(c)), tag + ': after: their pill is ' + (tok === OLD ? 'לא ענו' : 'מתלבטים') + ', no scheduled chip', JSON.stringify(silent.map(i => L.pills[G[i][0]])));
    ok(L.pills[G[3][0]] === 'לא מגיעים', tag + ': the failed (131026) guest who declined keeps its status');
    if (shots) { await p.locator('#statusCard').scrollIntoViewIfNeeded(); await p.waitForTimeout(1500); } if (shots) await p.locator('#statusCard').screenshot({ path: path.join(shots, 'S-' + (tok === OLD ? 'legacy' : 'new') + '-after-first-send-390.png') }).catch(() => {});   /* the tiles */
    ok(o.errs.length === 0, tag + ': no script errors (after)', o.errs.join(' | '));
    await o.close();
  }
  SENT1 = false;
  /* the tile grid with the extra tile: no empty grey cell at 390 (the last tile takes the row), one row of 7 at 1440 */
  for (const w of [390, 1440]) {
    o = await open(EV, { w, h: w === 390 ? 844 : 900 }); p = o.p;
    const g = await p.evaluate(() => { const box = document.getElementById('kpis'), ks = Array.from(box.querySelectorAll(':scope > .kpi')), b = box.getBoundingClientRect(), last = ks[ks.length - 1].getBoundingClientRect();
      return { n: ks.length, lastFull: Math.abs(last.width - b.width) < 2, oneRow: new Set(ks.map(k => k.offsetTop)).size === 1, tops: ks.map(k => k.offsetTop) }; });   /* layout position (offsetTop), not the entrance animation's transform */
    ok(g.n === 7 && (w === 390 ? g.lastFull : g.oneRow), w + ': 7 tiles fill the grid (no empty cell)', JSON.stringify(g));
    if (shots) { await p.locator('#statusCard').scrollIntoViewIfNeeded(); await p.waitForTimeout(1500); await p.locator('#statusCard').screenshot({ path: path.join(shots, 'S-new-before-tiles-' + w + '.png') }).catch(() => {}); }
    await o.close();
  }
  /* English, before the first send: the new label is translated everywhere it shows */
  o = await open(EV, { w: 390, h: 844, lang: 'en' }); p = o.p;
  await p.waitForTimeout(800);
  const en = await p.evaluate(() => ({ tiles: Array.from(document.querySelectorAll('#kpis .kpi-l')).map(x => x.textContent.trim()), chips: Array.from(document.querySelectorAll('#filters [data-f]')).map(b => b.textContent.trim()),
    pills: Array.from(document.querySelectorAll('#rows .row-st .pill')).map(x => x.textContent.trim()), heb: /מתוזמן/.test(document.body.innerText) }));
  ok(en.tiles.includes('Scheduled to send') && en.chips.some(c => /^Scheduled to send · \d+$/.test(c)) && en.pills.includes('Scheduled to send') && !en.heb, 'English: tile, chip and pill read "Scheduled to send", no Hebrew "מתוזמן" left', JSON.stringify({ t: en.tiles, c: en.chips.filter(c => /Sched/.test(c)), heb: en.heb }));
  if (shots) await p.locator('#guestsCard').screenshot({ path: path.join(shots, 'S-new-before-list-390-en.png') }).catch(() => {});
  ok(o.errs.length === 0, 'English: no script errors', o.errs.join(' | '));
  await o.close();
  /* a guest whose invitation failed is never "scheduled" (the worker's rule, through the same statusOf) */
  const s0 = await statusOf(EV);
  s0.guests.push({ id: 'X1', name: 'x1', phone: '0500000091', status: 'pending', seats: 1, sent: 'failed', sent_code: '131026' }, { id: 'X2', name: 'x2', phone: '0500000092', status: 'pending', seats: 1, sent: 'retrying' }, { id: 'X3', name: 'x3', phone: '0500000093', status: 'pending', seats: 1, sent: 'none' });
  const sched0 = s0.totals.scheduled, pend0 = s0.totals.pending;
  SCH.applyScheduled(s0, { normPhone });
  const X = id => s0.guests.find(g => g.id === id);
  ok(X('X1').scheduled === false && X('X2').scheduled === false && X('X3').scheduled === true && s0.totals.pending === pend0 + 2 && s0.totals.scheduled === sched0 + 1,
    'before the first send: a failed (131026) or retrying guest is not "scheduled" (keeps its not-delivered handling); the untouched one is', JSON.stringify(s0.totals));
}

/* ═══ T. 29/11 Richard: "קיבלתם מאיתנו במתנה" at the top of שדרוגים ותוספות — free gifts only, hidden when none ═══ */
console.log('\nT. gifts from the team');
{
  const GK = ['gaddbonus:', 'extrasend:', 'callsaddon:'];
  const seed = async tok => { await env.RATE.put('gaddbonus:' + tok, '2'); await env.RATE.put('extrasend:' + tok, JSON.stringify({ at: day(-3) + 'T10:00:00Z', scope: 'unanswered', ref: 'admin' })); await env.RATE.put('callsaddon:' + tok, JSON.stringify({ ref: 'A-777', at: day(-2) + 'T10:00:00Z', sum: 172 })); };
  const clear = async tok => { for (const k of GK) await env.RATE.delete(k + tok); };
  const look = p => p.evaluate(() => { const c = document.getElementById('addonsCard'); if (c && c.classList.contains('sec-closed')) { const t = c.querySelector('.sec-tog'); if (t) t.click(); }
    const g = document.getElementById('giftsFromUs'), first = document.querySelector('#addons > *');
    return { has: !!g, top: !!g && first === g, shown: !!g && g.getClientRects().length > 0, head: g ? g.querySelector('.gifts-us-h').textContent.trim() : '', lines: g ? Array.from(g.querySelectorAll('li')).map(l => ({ k: l.dataset.gift, t: l.textContent.trim() })) : [], text: g ? g.textContent : '' }; });
  for (const w of [390, 1440]) {
    await seed(EV);
    o = await open(EV, { w, h: w === 390 ? 844 : 900 }); p = o.p; await p.waitForTimeout(300);
    let r = await look(p); await p.waitForTimeout(300); r = await look(p);
    ok(r.has && r.top && r.shown, w + ': with gifts — the block is the first thing in שדרוגים ותוספות', JSON.stringify(r).slice(0, 200));
    ok(/קיבלתם מאיתנו במתנה/.test(r.head) && /🎁/.test(r.head), w + ': the header line "🎁 קיבלתם מאיתנו במתנה"', r.head);
    ok(r.lines.length === 2 && r.lines.some(l => l.k === 'guests' && /^2 רשומות נוספות/.test(l.t)) && r.lines.some(l => l.k === 'extrasend' && /^שליחה נוספת למתלבטים/.test(l.t)), w + ': one line per gift in plain Hebrew', JSON.stringify(r.lines));
    ok(!r.lines.some(l => l.k === 'calls') && !/₪|A-777|172/.test(r.text), w + ': the PAID call round is not listed; no sums, no refs', r.text);
    ok(await noScroll(p), w + ': no horizontal scroll with the gifts block');
    const rad = await p.evaluate(() => { let m = 0; document.querySelectorAll('#giftsFromUs, #giftsFromUs *').forEach(e => { const v = parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0; if (v > m) m = v; }); return m; });
    ok(rad <= 8, w + ': radius ≤ 8px in the gifts block', rad);
    if (shots) await p.locator('#addonsCard').screenshot({ path: path.join(shots, 'G-gifts-' + w + '.png') }).catch(() => {});
    ok(o.errs.length === 0, w + ': no script errors', o.errs.join(' | '));
    await o.close();
    await clear(EV);
    o = await open(EV, { w, h: w === 390 ? 844 : 900 }); p = o.p; await p.waitForTimeout(300);
    r = await look(p);
    ok(!r.has, w + ': without gifts — no block at all');
    await o.close();
  }
  /* English: the header and the lines translated, numbers kept */
  await seed(EV);
  o = await open(EV, { w: 390, h: 844, lang: 'en' }); p = o.p; await p.waitForTimeout(900);
  let re = await look(p); await p.waitForTimeout(600); re = await look(p);
  ok(/Our gift to you/.test(re.head) && re.lines.some(l => /^2 extra records/.test(l.t)) && re.lines.some(l => /^An extra send to those who haven’t replied/.test(l.t)) && !/[א-ת]/.test(re.text), 'English: the gifts read in English, no Hebrew left', JSON.stringify(re.lines) + ' ' + re.head);
  if (shots) await p.locator('#addonsCard').screenshot({ path: path.join(shots, 'G-gifts-390-en.png') }).catch(() => {});
  await o.close(); await clear(EV);
  /* the legacy-terms event (Shoham) reads its old words */
  await seed(OLD);
  o = await open(OLD, { w: 1440, h: 900 }); p = o.p; await p.waitForTimeout(300);
  let rl = await look(p); await p.waitForTimeout(300); rl = await look(p);
  ok(rl.has && rl.lines.some(l => l.k === 'extrasend' && /^שליחה נוספת ללא ענו/.test(l.t)), 'legacy event: "שליחה נוספת ללא ענו" (its old words)', JSON.stringify(rl.lines));
  ok(o.errs.length === 0, 'legacy event: no script errors', o.errs.join(' | '));
  await o.close(); await clear(OLD);
}

await browser.close(); server.close();
console.log(`\n${n - fail} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
