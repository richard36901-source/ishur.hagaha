// node --test worker/test/terms-legacy.test.mjs — the per-event old wording (terms.js), 28/11 Richard:
// "אצל שוהם שיישאר כמו שהיה... אבל שאר הלקוחות שיתעדכן הטרמינולוגיה".
// An event with terms:<token> = legacy gets the words it read before 26/11 from every client-facing exit of the
// worker; an event without the key gets the current words, untouched. Through the real Worker fetch() where a route exists.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import { withAccepted } from '../consent.js';   /* 28/11: these events' clients have accepted the terms on the board (consent.js gates /api/status) */
import { LEGACY_TEXT, termsText, applyTerms, termsQuote, termsSubevent, pushWords, termsOf, setTerms, termsKey } from '../terms.js';
import { buildDashboard } from '../dashboard.js';
import { rowStateHe } from '../send-plan.js';
import { buildPush } from '../app-push.js';
import { handleSubeventSummary, STATUS_HE } from '../subevent.js';
import { PLAN_FEATURES, packageFor } from '../package.js';

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async k => m.has(k) ? m.get(k) : null, put: async (k, v) => { m.set(k, typeof v === 'string' ? v : String(v)); }, delete: async k => { m.delete(k); },
    list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name })), list_complete: true }), getWithMetadata: async k => ({ value: m.has(k) ? m.get(k) : null, metadata: null }) };
}
const OLD = '41630865-537d-446c-abf0-a8bb24cd7019';   /* the event kept on the old wording */
const NEW = 'aaaaaaaa-2222-3333-4444-555555555555';   /* any other event */
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() + n * 864e5));
/* events: token [1] · client [2] · phone [3] · date [6] · paid [7] · plan [31] · name [34] · invite day [39] · reminder day [40] */
const evRow = (tok, plan) => { const r = Array(47).fill(''); r[1] = tok; r[2] = 'שוהם'; r[3] = '0521234567'; r[4] = 'אולם'; r[5] = 'חתונה'; r[6] = day(30); r[7] = 'כן'; r[31] = plan; r[34] = 'החתונה'; r[39] = day(5); r[40] = day(12); return r; };
/* guests: id [2] · name [3] · phone [4] · rsvp [15] · event [28] */
const gRow = (tok, i, rsvp) => { const r = Array(47).fill(''); r[2] = 'G' + tok.slice(0, 2) + i; r[3] = 'אורח ' + i; r[4] = '05000000' + String(10 + i); r[15] = rsvp; r[28] = tok; return r; };
const guestsOf = tok => [gRow(tok, 1, 'מגיע'), gRow(tok, 2, 'מתלבט'), gRow(tok, 3, ''), gRow(tok, 4, ''), gRow(tok, 5, '')];
const SNAP = { events: { values: [evRow(OLD, 'הכל כלול'), evRow(NEW, 'הכל כלול')] }, guests: { values: [...guestsOf(OLD), ...guestsOf(NEW)] }, leads: { values: [] } };
let realFetch;
before(() => { realFetch = globalThis.fetch; globalThis.fetch = async url => new Response(String(url) === 'https://hook.test/status' ? JSON.stringify(SNAP) : '{}'); });
after(() => { globalThis.fetch = realFetch; });
const tokenRec = JSON.stringify({ phone: '972521234567', name: 'שוהם', clientId: 'c1' });
const env = (init = {}) => ({ ADMIN_KEY: 'k', APP_KEY: 'app', HOOK_STATUS: 'https://hook.test/status', RAFFLE: JSON.stringify({ on: false }),
  RATE: kv(withAccepted({ ['token:' + OLD]: tokenRec, ['token:' + NEW]: tokenRec, [termsKey(OLD)]: 'legacy', ...init })) });
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
const post = (e, path, body) => worker.fetch(new Request('https://go.ishur.io' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' }, body: JSON.stringify(body) }), e, ctx).then(r => r.json().then(j => ({ status: r.status, ...j })));
const stamped = async (e, body) => { const nonce = 'n' + Math.random(), ts = String(Date.now()); const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${e.APP_KEY}|${nonce}|${ts}`)); return { ...body, app: 'x', nonce, stamp_ts: ts, sig: [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('') }; };
const labels = j => Object.fromEntries((j.sends || []).map(s => [s.key, s.label]));
const NEW_WORDS = /אולי|מתלבטים/, OLD_NOANS = /לא ענ[וה]/;

/* ── the map itself ── */
test('termsText: only the legacy mode changes a string; a calls label keeps its round number; unknown strings pass through', () => {
  for (const [now, old] of Object.entries(LEGACY_TEXT)) {
    assert.equal(termsText(now, 'legacy'), old);
    assert.equal(termsText(now, ''), now); assert.equal(termsText(now, undefined), now); assert.equal(termsText(now, 'new'), now);
    assert.doesNotMatch(old, /אולי/, 'no old string says אולי');
    assert.equal(termsText(old, 'legacy'), old, 'an old string mapped again stays as it is (nothing is mapped twice into something else)');
  }
  assert.equal(termsText('שיחה טלפונית למתלבטים · סבב 2', 'legacy'), 'שיחה טלפונית למי שלא ענה · סבב 2');
  assert.equal(termsText('שיחה טלפונית למתלבטים · סבב 2', ''), 'שיחה טלפונית למתלבטים · סבב 2');
  assert.equal(termsText('ההזמנה ואישור ההגעה', 'legacy'), 'ההזמנה ואישור ההגעה');
  assert.equal(termsText(null, 'legacy'), null);
});
test('every current label the builders emit with a status word has an old twin (a new label added later fails here)', () => {
  const snap = buildDashboard(NEW, SNAP, 0, { callsAddon: true, callsAddonPick: true });
  const withWord = snap.sends.map(s => s.label).filter(l => NEW_WORDS.test(l));
  assert.ok(withWord.length >= 4, 'the fixture shows the reminder and the call rounds: ' + withWord.join(' | '));
  for (const l of withWord) assert.notEqual(termsText(l, 'legacy'), l, 'no old wording for: ' + l);
  for (const f of Object.values(PLAN_FEATURES).flat().filter(f => NEW_WORDS.test(f))) assert.notEqual(termsText(f, 'legacy'), f, 'no old wording for: ' + f);
});

/* ── /api/status: send labels, state lines, the flag for the page ── */
test('/api/status: the flagged event reads the old send labels and carries terms:legacy; another event reads the current ones and no flag', async () => {
  const e = env();
  const old = await post(e, '/api/status', await stamped(e, { token: OLD })), now = await post(e, '/api/status', await stamped(e, { token: NEW }));
  assert.equal(old.status, 200); assert.equal(now.status, 200);
  assert.equal(old.terms, 'legacy'); assert.equal(now.terms, undefined);
  const lo = labels(old), ln = labels(now);
  assert.equal(lo.reminder, 'תזכורת למי שלא ענה'); assert.equal(ln.reminder, 'תזכורת למתלבטים');
  assert.equal(lo.calls, 'שיחה טלפונית למי שלא ענה · סבב 1'); assert.equal(ln.calls, 'שיחה טלפונית למתלבטים · סבב 1');
  assert.equal(lo.calls_r2, 'שיחה טלפונית למי שלא ענה · סבב 2'); assert.equal(ln.calls_r2, 'שיחה טלפונית למתלבטים · סבב 2');
  assert.equal(lo.calls_r3, 'שיחה טלפונית למי שלא ענה · סבב 3');
  assert.equal(lo.invite, ln.invite, 'a label without a status word is the same in both');
  for (const s of old.sends) assert.doesNotMatch(s.label, /אולי|למתלבטים$|למתלבטים ·/, 'old event, current word in: ' + s.label);
  for (const s of now.sends) assert.doesNotMatch(s.label, OLD_NOANS, 'current event, old word in: ' + s.label);
  /* the same rounds, days, states and numbers: only words differ */
  const strip = j => j.sends.map(s => ({ ...s, label: '' }));
  assert.deepEqual(strip(old), strip(now));
  assert.deepEqual(old.totals, now.totals);
});
test('state lines: the round state lines carry no status word, so they are identical in both modes (checked, not mapped)', async () => {
  const e = env();
  const old = await post(e, '/api/status', await stamped(e, { token: OLD })), now = await post(e, '/api/status', await stamped(e, { token: NEW }));
  assert.deepEqual(old.sends.map(s => s.state_he), now.sends.map(s => s.state_he));
  assert.ok(old.sends.every(s => typeof s.state_he === 'string' && s.state_he), 'every round has a state line');
  const every = [{ key: 'reminder', status: 'scheduled', date: '2026-12-01' }, { key: 'reminder', status: 'sent', date: '2026-12-01', delivered_n: 5 }, { key: 'reminder', status: 'running', date: '2026-12-01', sent_n: 3 },
    { key: 'calls', status: 'running', date: '2026-12-01', queued: 4 }, { key: 'calls', status: 'sent', date: '2026-12-01', stats: { dialed: 9, answered: 4 } }, { key: 'calls2', pick: true }, { key: 'extra', status: 'passed', date: '2026-11-01' }];
  for (const r of every) { const line = rowStateHe(r, { today: '2026-11-28' }); assert.doesNotMatch(line, /אולי|מתלבט|לא ענו|לא בטוח/, line); assert.equal(termsText(line, 'legacy'), line); }
  assert.equal(rowStateHe({ key: 'reminder', status: 'scheduled', date: '2026-12-01' }, { stopped: true }), 'נעצר לבקשתכם');
});
test('the extra calls round label (team-added) follows the flag', () => {
  const sent = { callsAddon: true, callsAddonPick: true };
  const now = buildDashboard(NEW, SNAP, 0, sent), old = applyTerms(buildDashboard(OLD, SNAP, 0, sent), 'legacy');
  assert.equal(labels(now).calls2, 'סבב שיחות נוסף (למתלבטים ולמי שענה אולי)');
  assert.equal(labels(old).calls2, 'סבב שיחות נוסף (למי שלא ענה ולמתלבטים)');
  assert.equal(applyTerms(buildDashboard(NEW, SNAP, 0, sent), '').terms, undefined);
  assert.equal(applyTerms(null, 'legacy'), null);
});

/* ── add-on quote (the payment description is built from the same label) ── */
test('/api/addon-quote: old labels for the flagged event, current ones otherwise; numbers and prices equal', async () => {
  const e = env();
  const old = await post(e, '/api/addon-quote', { token: OLD }), now = await post(e, '/api/addon-quote', { token: NEW });
  assert.equal(old.items.extrasend_unanswered.label, 'שליחה נוספת ללא ענו'); assert.equal(now.items.extrasend_unanswered.label, 'שליחה נוספת למתלבטים');
  assert.equal(old.items.calls.label, 'סבב שיחות AI ללא ענו'); assert.equal(now.items.calls.label, 'סבב שיחות AI למתלבטים');
  assert.equal(old.items.extrasend_all.label, now.items.extrasend_all.label);
  assert.equal(old.terms, 'legacy'); assert.equal(now.terms, undefined);
  const nums = q => Object.fromEntries(Object.entries(q.items).map(([k, v]) => [k, [v.n, v.price]]));
  assert.deepEqual(nums(old), nums(now)); assert.equal(old.unanswered, 3);
  assert.equal(termsQuote({ ok: true }, 'legacy').ok, true, 'a quote without items passes through');
  /* the payment description is built from these labels: a payment made under the old ones must still open the add-on */
  const { _parseAddonDesc } = await import('../index.js');
  assert.equal(_parseAddonDesc(`תוספת: ${old.items.calls.label} · 3 מוזמנים · ${OLD.slice(0, 8)}`).kind, 'calls');
  const xs = _parseAddonDesc(`תוספת: ${old.items.extrasend_unanswered.label} · 3 מוזמנים · ${OLD.slice(0, 8)}`);
  assert.equal(xs.kind, 'extrasend'); assert.equal(xs.scope, 'unanswered');
});

/* ── sub-event summary ── */
test('sub-event summary: status words follow the PARENT event flag (old: מתלבטים = unsure, לא ענו = no answer)', async () => {
  const SUB_O = '0000aaaa-0000-0000-0000-000000000001', SUB_N = '0000bbbb-0000-0000-0000-000000000002';
  const e = env({ ['subevent:' + SUB_O]: JSON.stringify({ parent: OLD, kind: 'shabbat', name: 'שבת חתן' }), ['subevent:' + SUB_N]: JSON.stringify({ parent: NEW, kind: 'shabbat', name: 'שבת חתן' }) });
  const normPhone = p => '972' + String(p).replace(/\D/g, '').replace(/^0/, '');
  for (const s of [SUB_O, SUB_N]) await e.RATE.put(`shrsvp:${s}:${normPhone('0500000012')}`, JSON.stringify({ status: 'undecided', at: '2026-11-27T10:00:00Z' }));
  /* 29/11 scheduled.js: the sub-event's message reached guest 3 (no answer = מתלבטים / לא ענו); guests 4 and 5 got nothing yet (מתוזמן לשליחה) */
  for (const s of [SUB_O, SUB_N]) await e.RATE.put(`shsent:${s}:${normPhone('0500000013')}`, JSON.stringify({ at: '2026-11-27T09:00:00Z' }));
  const d = { deny: (s, why) => ({ status: s, why }), okJson: j => j, snapshotCached: async () => SNAP, eventRowOf: (raw, t) => raw.events.values.find(r => r[1] === t), normPhone,
    kvPrefix: async (env2, prefix) => Object.fromEntries([...env2.RATE.m.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v])) };
  const get = s => handleSubeventSummary(new Request('https://go.ishur.io/api/subevent-summary?token=' + s), e, '', d);
  const old = (await get(SUB_O)).subevent, now = (await get(SUB_N)).subevent;
  const by = sv => Object.fromEntries(sv.guests.map(g => [g.status, g.status_he]));
  assert.deepEqual(by(old), { undecided: 'מתלבטים', none: 'לא ענו', scheduled: 'מתוזמן לשליחה' });
  assert.deepEqual(by(now), { undecided: STATUS_HE.undecided, none: STATUS_HE.none, scheduled: STATUS_HE.scheduled }); assert.deepEqual(by(now), { undecided: 'אולי', none: 'מתלבטים', scheduled: 'מתוזמן לשליחה' });
  assert.equal(old.terms, 'legacy'); assert.equal(now.terms, undefined);
  assert.deepEqual(old.counts, now.counts);
  assert.equal(termsSubevent({ guests: [{ status: 'with_stay', status_he: 'מגיעים עם לינה' }] }, 'legacy').guests[0].status_he, 'מגיעים עם לינה');
});

/* ── what the client receives from us: app notifications ── */
test('report texts (app notifications): the answer line and the daily summary use the event words; other languages are the same in both', async () => {
  assert.equal(buildPush('answer', { guest: 'דנה כהן', status: 'undecided', terms: 'legacy' }).body, 'דנה כהן עדיין לא בטוח/ה');
  assert.equal(buildPush('answer', { guest: 'דנה כהן', status: 'undecided' }).body, 'דנה כהן ענה/תה אולי');
  assert.equal(buildPush('daily', { answered: 2, confirmed: 40, pending: 17, terms: 'legacy' }).body, '2 תשובות חדשות · 40 מגיעים · 17 עוד לא ענו');
  assert.equal(buildPush('daily', { answered: 2, confirmed: 40, pending: 17 }).body, '2 תשובות חדשות · 40 מגיעים · 17 עדיין מתלבטים');
  assert.equal(buildPush('answer', { guest: 'דנה', status: 'confirmed', seats: 2, terms: 'legacy' }).body, buildPush('answer', { guest: 'דנה', status: 'confirmed', seats: 2 }).body);
  for (const lang of ['en', 'ru', 'ar', 'fr']) for (const kind of ['answer', 'daily']) {
    const x = { guest: 'Dana', status: 'undecided', answered: 1, confirmed: 3, pending: 4 };
    assert.deepEqual(buildPush(kind, { ...x, terms: 'legacy' }, lang), buildPush(kind, x, lang));
  }
  assert.equal(pushWords('legacy').pending(3), '3 עוד לא ענו'); assert.equal(pushWords('').pending(3), '3 עדיין מתלבטים'); assert.equal(pushWords(undefined).unsure('א'), 'א ענה/תה אולי');
});
test('report texts through the real hooks: a guest answering "not sure" and the 09:00 summary reach the device in the event words', async () => {
  const P = await import('../app-push.js');
  const DEV = 'a'.repeat(64), at = h => new Date(Date.UTC(2026, 10, 24, h - 2, 0));   /* Israel is UTC+2 on 24/11/2026 */
  const run = async tok => {
    const out = []; const send = async (_e, _dev, payload) => { out.push(payload.body); return { status: 200 }; };
    const e = env({ 'cfg:app_push': '1' });
    await P.register(e, '972521234567', { device: DEV, platform: 'ios' });
    const d = { tokenRecord: async () => ({ phone: '972521234567' }), readSnapshot: async () => ({}), eventsForPhone: () => [{ token: tok, event_name: 'החתונה', event_date: '2026-12-19' }], buildDashboard: () => ({ totals: { confirmed_seats: 41, pending: 12 } }) };
    assert.equal((await P.answerHook(e, d, { token: tok, name: 'רון לוי' }, 'מתלבט', 0, { now: at(12), send })).sent, 1);
    assert.equal((await P.morningRun(e, d, { now: at(9), send })).sent, 1);
    return out;
  };
  assert.deepEqual(await run(OLD), ['רון לוי עדיין לא בטוח/ה', '41 מגיעים · 12 עוד לא ענו']);
  assert.deepEqual(await run(NEW), ['רון לוי ענה/תה אולי', '41 מגיעים · 12 עדיין מתלבטים']);
});
test('"החבילה שלי" lines (the app asks for them with the status): old wording only for the flagged event', async () => {
  const e = env();
  const pk = await packageFor(e, NEW, { plan: 'pro' });
  assert.ok(pk.included.includes('3 הודעות אישורי הגעה (הזמנה + 2 תזכורות למתלבטים)'));   /* 06/12 Richard: 2 reminders in every package */
  const old = applyTerms({ ok: true, sends: [], package: await packageFor(e, OLD, { plan: 'pro' }) }, 'legacy').package.included;
  assert.ok(old.includes('3 הודעות אישורי הגעה (הזמנה + 2 תזכורות למי שלא ענה)')); assert.ok(old.includes('סבב שיחות מסוכן AI למי שלא ענה ולמתלבטים'));
  assert.ok(!old.some(f => /אולי/.test(f)));
});

/* ── the personal area ── */
test('/api/account/me: each event says which words it reads (the flagged one terms:legacy, the other nothing)', async () => {
  const e = env();
  const { mintSession } = await import('../account.js');
  const me = await post(e, '/api/account/me', { session: await mintSession(e, '972521234567') });
  assert.equal(me.status, 200); assert.equal(me.events.length, 2);
  const by = Object.fromEntries(me.events.map(x => [x.token, x]));
  assert.equal(by[OLD].terms, 'legacy'); assert.equal('terms' in by[NEW], false);
  /* 29/11 Richard (scheduled.js): the invitation day is ahead and nothing was sent, so the three without an answer read "מתוזמן לשליחה"; pending keeps the unsure one */
  assert.deepEqual(by[OLD].stats, { total: 5, yes: 1, no: 0, pending: 1, scheduled: 3 }); assert.deepEqual(by[OLD].stats, by[NEW].stats);
});

/* ── the switch ── */
test('the switch: KV terms:<token>; only "legacy" turns it on; a failed read or a bad token is the current wording', async () => {
  const e = env();
  assert.equal(await termsOf(e, OLD), 'legacy'); assert.equal(await termsOf(e, NEW), '');
  await e.RATE.put(termsKey(NEW), 'something'); assert.equal(await termsOf(e, NEW), '');
  assert.equal(await termsOf(e, 'not-a-token'), ''); assert.equal(await termsOf({}, OLD), ''); assert.equal(await termsOf(null, OLD), '');
  assert.equal(await termsOf({ RATE: { get: async () => { throw new Error('kv down'); } } }, OLD), '');
  assert.equal(await setTerms(e, NEW, 'legacy'), 'legacy'); assert.equal(e.RATE.m.get('terms:' + NEW), 'legacy');
  assert.equal(await setTerms(e, NEW, 'new'), ''); assert.equal(e.RATE.m.has('terms:' + NEW), false);
});
test('POST /api/event-terms: team only; reads, sets and clears; the client board cannot set it', async () => {
  const e = env();
  assert.equal((await post(e, '/api/event-terms', { token: NEW, terms: 'legacy' })).status, 403);
  assert.equal((await post(e, '/api/event-terms', { admin_key: 'nope', token: NEW, terms: 'legacy' })).status, 403);
  assert.equal(e.RATE.m.has('terms:' + NEW), false);
  assert.equal((await post(e, '/api/event-terms', { admin_key: 'k', token: 'cccccccc-2222-3333-4444-555555555555', terms: 'legacy' })).status, 404);
  assert.equal((await post(e, '/api/event-terms', { admin_key: 'k', token: NEW, terms: 'old' })).status, 400);
  assert.equal((await post(e, '/api/event-terms', { admin_key: 'k', token: NEW })).terms, 'new');
  assert.equal((await post(e, '/api/event-terms', { admin_key: 'k', token: OLD })).terms, 'legacy');
  const on = await post(e, '/api/event-terms', { admin_key: 'k', token: NEW, terms: 'legacy' });
  assert.equal(on.status, 200); assert.equal(on.terms, 'legacy'); assert.equal(e.RATE.m.get('terms:' + NEW), 'legacy');
  assert.equal((await post(e, '/api/status', await stamped(e, { token: NEW }))).terms, 'legacy');
  const off = await post(e, '/api/event-terms', { admin_key: 'k', token: NEW, terms: 'new' });
  assert.equal(off.terms, 'new'); assert.equal(e.RATE.m.has('terms:' + NEW), false);
  assert.equal((await post(e, '/api/status', await stamped(e, { token: NEW }))).terms, undefined);
});
