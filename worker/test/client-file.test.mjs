// node --test worker/test/client-file.test.mjs — תיק לקוח: one client's timeline, proof export, archive (client-file.js, 28/11)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';
import {
  buildTimeline, handleClientFile, handleClientFileMedia, mergeTimeline, fromStream, fromLog, boardActor, actorBadge, maskText, maskPhone,
  buildExport, exportEntry, applyFilters, archiveDay, archiveTick, archiveKey, dayObjectKey, mediaKey, mediaLink, pickKeys, decodeCursor,
  encodeCursor, ilDay, addDays, dayIso, ARCH_MARK, _clearMemo, sha256Hex, canon, recordedChange,
} from '../client-file.js';

/* a KV that pages, keeps list() metadata, counts every operation and can be told to fail on a key */
function kv(init = {}) {
  const m = new Map(), md = new Map();
  const s = { m, md, ops: 0, gets: 0, lists: 0, puts: 0, failOn: null,
    async get(k) { s.ops++; s.gets++; if (s.failOn && s.failOn(k)) throw new Error('kv-down'); return m.has(k) ? m.get(k) : null; },
    async put(k, v, o = {}) { s.ops++; s.puts++; m.set(k, String(v)); if (o.metadata) md.set(k, o.metadata); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '', cursor, limit = 1000 } = {}) {
      s.ops++; s.lists++;
      const all = [...m.keys()].filter(k => k.startsWith(prefix)).sort();
      const from = cursor ? Number(cursor) : 0, page = all.slice(from, from + limit);
      const done = from + limit >= all.length;
      return { keys: page.map(name => ({ name, metadata: md.get(name) })), list_complete: done, cursor: done ? undefined : String(from + limit) };
    } };
  for (const [k, v] of Object.entries(init)) m.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  return s;
}
function r2() {
  const m = new Map();
  const o = k => (m.has(k) ? { key: k, httpMetadata: m.get(k).h, customMetadata: m.get(k).c, text: async () => (typeof m.get(k).v === 'string' ? m.get(k).v : ''), arrayBuffer: async () => (typeof m.get(k).v === 'string' ? new TextEncoder().encode(m.get(k).v).buffer : m.get(k).v) } : null);
  return { m, ops: 0, puts: [], async put(k, v, x = {}) { this.ops++; this.puts.push(k); m.set(k, { v, h: x.httpMetadata, c: x.customMetadata }); }, async get(k) { this.ops++; return o(k); }, async head(k) { this.ops++; return o(k); }, async delete(k) { m.delete(k); } };
}

const TOK = 'aaaaaaaa-1111-4222-8333-444444444444';
const TOK2 = 'aaaaaaaa-9999-4222-8333-555555555555';   /* another event with the same first 8 characters */
const PHONE = '972501111111', GUEST = '972529999999';
const NOW = Date.parse('2026-11-28T10:00:00Z');
const at = (day, hhmm) => Date.parse(`${dayIso(day)}T${hhmm}:00Z`);
let seq = 0;
/* one audit record, stored the way audit.record() stores it (key + list metadata) */
function putStream(s, ts, rec, { meta = true } = {}) {
  const day = ilDay(ts), rand = 'r' + (seq++).toString(36).padStart(3, '0');
  const r = { id: `${day}-${ts}-${rand}`, at: new Date(ts).toISOString(), ts, kind: 'event', area: '', action: '', ok: true, token: '', phone: '', ip: '', country: '', ua: '', detail: '', data: null, hash: 'h' + seq, ...rec };
  const k = `stream:${day}:${ts}:${rand}`;
  s.m.set(k, JSON.stringify(r));
  if (meta) s.md.set(k, { k: r.kind, p: String(r.phone).slice(0, 20), t: String(r.token).slice(0, 8) });
  return r;
}
const boardRec = (path, body, actor) => ({ kind: actor === 'team' ? 'admin' : 'client', area: actor === 'team' ? 'צוות בלוח לקוח' : 'לקוח', action: (actor === 'team' ? '🛠 צוות: dana · ' : '👤 הלקוח · ') + 'שינוי', token: TOK, ip: '5.5.5.5', country: 'IL', ua: 'Safari iPhone',
  data: { path, body, chain_hash: 'c' + (seq + 1), ...(actor === 'team' ? { actor: 'צוות: dana', actor_kind: 'admin-on-client', staff: 'dana@ishur.io' } : actor === 'client' ? { actor: 'הלקוח (כניסה בקוד, מכשיר ab12cd)', actor_kind: 'client', via: 'pin', session: 'ab12cd34ef' } : {}) } });

function world() {
  const s = kv({
    ['token:' + TOK]: { phone: PHONE, name: 'דנה ויואב', ref: 'R1' },
    ['evmeta:' + TOK]: { event: 'החתונה של דנה ויואב', occasion: 'חתונה', date: '2026-12-20', client: 'דנה ויואב', client_phone: PHONE, plan: 'פרימיום' },
    ['paid:' + TOK]: { sum: 1790, desc: 'חבילה', planText: 'פרימיום', at: new Date(at('20261120', '09:00')).toISOString() },
    ['invoice:' + TOK]: { url: 'https://inv.example/1', number: '10045', at: new Date(at('20261120', '09:01')).toISOString() },
    ['uploaded:' + TOK]: new Date(at('20261121', '08:00')).toISOString(),
    ['crm:n:client:' + TOK]: [{ id: 'n1', text: 'ביקשה לדחות שליחה', author: 'shalev@ishur.io', at: new Date(at('20261124', '12:00')).toISOString() }],
  });
  /* chat on Noa's line + one row of the same phone on the guests line (not the client's own chat) */
  s.m.set(`log:${PHONE}:${at('20261126', '10:00')}`, JSON.stringify({ dir: 'in', type: 'image', ch: 'client', text: 'הנה התמונה', media: { id: '777000111', mime: 'image/jpeg', name: 'invite.jpg' }, id: 'wamid.IN1' }));
  s.m.set(`log:${PHONE}:${at('20261126', '10:01')}`, JSON.stringify({ dir: 'out', type: 'text', ch: 'client', text: 'קיבלנו, תודה', who: 'שלו', id: 'wamid.OUT1', status: 'sent', ok: true }));
  s.m.set(`log:${PHONE}:${at('20261126', '10:05')}`, JSON.stringify({ dir: 'out', type: 'template', ch: 'guests', text: 'הזמנה לאירוע אחר', id: 'wamid.G1' }));
  putStream(s, at('20261126', '10:00') + 300, { kind: 'wa_in', area: 'נועה', action: '📥 ' + PHONE, phone: PHONE, detail: 'הנה התמונה', data: { wamid: 'wamid.IN1' } });
  putStream(s, at('20261126', '10:01') + 200, { kind: 'wa_out', area: 'נועה', action: '📤', phone: PHONE, detail: 'קיבלנו, תודה', data: { wamid: 'wamid.OUT1' } });
  putStream(s, at('20261126', '10:02'), { kind: 'wa_status', area: 'נועה', action: '👁 נקרא · ' + PHONE, phone: PHONE, data: { wamid: 'wamid.OUT1' } });
  /* the same action type by three different actors */
  putStream(s, at('20261126', '11:00'), boardRec('/api/send-date', { token: TOK, send: 'invite', date: '2026-12-01' }, 'client'));
  putStream(s, at('20261127', '09:00'), boardRec('/api/send-date', { token: TOK, send: 'invite', date: '2026-12-03' }, 'team'));
  putStream(s, at('20261118', '09:00'), boardRec('/api/send-date', { token: TOK, send: 'invite', date: '2026-11-29' }, 'old'));   /* before the actor was recorded */
  /* guest edit + its journal line with old → new, a guest's phone inside the text */
  putStream(s, at('20261126', '12:00'), boardRec('/api/guest-edit', { token: TOK, gid: 'g7', name: 'רון', phone: '052-9999999', seats: 3 }, 'client'));
  putStream(s, at('20261126', '12:00') + 900, { kind: 'event', area: 'לוח לקוח', action: 'המארח ערך פרטי אורח', token: TOK, detail: 'רון · 0529999999 · 2 → רון · 0529999999 · 3 מקומות' });
  putStream(s, at('20261126', '13:00'), { kind: 'client', area: 'לקוח', action: '👁 צפייה בלוח הבקרה · הלקוח', token: TOK, ip: '5.5.5.5', data: { path: '/api/status', actor_kind: 'client', via: 'link' } });
  putStream(s, at('20261126', '14:00'), { kind: 'event', area: 'אזור אישי', action: 'כניסה לאזור האישי', phone: PHONE });
  putStream(s, at('20261120', '09:00') + 5000, { kind: 'pay', area: 'תשלום', action: '💳 Grow IPN · 1790 ₪ · דנה', phone: '0501111111', data: { ipn: { asmachta: 'R1' } } });
  putStream(s, at('20261125', '16:00'), { kind: 'call', area: 'שיר', action: 'שיחה', phone: PHONE, token: TOK, detail: 'תמלול', data: { call_id: 'call_abcdefghij12', agent: 'נועה', duration_s: 95, outcome: 'answered', recording: '/rec/call_abcdefghij12', summary: 'הלקוחה ביקשה לחזור מחר' } });
  /* the service to the guests: counted, never fetched */
  for (let i = 0; i < 30; i++) putStream(s, at('20261126', '15:00') + i * 1000, { kind: 'wa_out', area: 'שיר', token: TOK, phone: '97254000' + String(1000 + i), detail: 'הזמנה' });
  for (let i = 0; i < 5; i++) putStream(s, at('20261126', '16:00') + i * 1000, { kind: 'call', area: 'שיר', token: TOK, phone: '97253000' + String(1000 + i) });
  /* somebody else's event with the same 8 first characters, and noise */
  putStream(s, at('20261126', '11:30'), { ...boardRec('/api/send-date', { token: TOK2, send: 'invite', date: '2027-01-01' }, 'client'), token: TOK2 });
  putStream(s, at('20261126', '11:40'), { kind: 'wa_in', area: 'שיר', phone: GUEST, detail: 'מגיעים' });
  putStream(s, at('20261126', '11:41'), { kind: 'cron', area: 'וורקר', action: '⚙️ pacer' });
  s.m.set(`act:2026-11-27:${at('20261127', '09:30')}:abcd`, '1'); s.md.set(`act:2026-11-27:${at('20261127', '09:30')}:abcd`, { u: 'shalev@ishur.io', a: 'שינתה מועד שליחה ללקוח', p: '/api/send-date', m: 1, t: 'aaaaaaaa' });
  return s;
}
const envOf = (s, bucket) => ({ ADMIN_KEY: 'k', RATE: s, ...(bucket ? { AUDIT_R2: bucket } : {}) });
const deps = (extra = {}) => ({ now: () => NOW, recordingLink: async (e, id) => 'https://go.ishur.io/rec/' + id + '?e=1&s=x', mediaBase: 'https://go.ishur.io', ...extra });
async function all(env, input = {}, d = deps()) {
  const out = []; let cursor = null, n = 0, last;
  do { last = await buildTimeline(env, { token: TOK, ...input, cursor }, d); assert.equal(last.ok, true); out.push(...last.entries); cursor = last.cursor; } while (cursor && ++n < 60);
  return { entries: out, last, pages: n + 1 };
}

test('sources are merged into one list, newest first, and each message appears once', async () => {
  const s = world();
  const { entries } = await all(envOf(s));
  for (let i = 1; i < entries.length; i++) assert.ok(entries[i - 1].ts >= entries[i].ts, 'newest first');
  assert.equal(new Set(entries.map(e => e.id)).size, entries.length, 'no entry twice');
  const msgs = entries.filter(e => e.kind === 'message');
  assert.equal(msgs.length, 2, 'the two chat rows on Noa\'s line; the audit copies and the guests-line row are not extra messages');
  const out = msgs.find(m => m.message.dir === 'out'), inn = msgs.find(m => m.message.dir === 'in');
  assert.equal(out.source, 'chat'); assert.ok(out.refs.audit, 'the audit row is a reference on the chat message');
  assert.equal(out.message.status, 'read', 'the delivery report is folded into its message');
  assert.equal(out.actor.type, 'team'); assert.equal(inn.actor.type, 'client');
  assert.equal(inn.media.length, 1); assert.match(inn.media[0].url, /^https:\/\/go\.ishur\.io\/api\/client-file\/media\?id=777000111&e=\d+&s=[0-9a-f]{32}$/);
  const kinds = new Set(entries.map(e => e.kind));
  for (const k of ['message', 'action', 'view', 'login', 'payment', 'invoice', 'upload', 'note', 'call', 'service', 'team']) assert.ok(kinds.has(k), 'kind ' + k);
  const call = entries.find(e => e.kind === 'call');
  assert.equal(call.call.id, 'call_abcdefghij12'); assert.ok(call.call.recording_url);
  const svc = entries.find(e => e.kind === 'service' && e.refs.day === '20261126');
  assert.deepEqual(svc.counts, { wa_out: 30, call: 5 });
  assert.equal(entries.filter(e => e.kind === 'payment').length, 1, 'the payment known from the IPN row and from paid: is one entry');
});

test('who did it: the client, the team on the client\'s board, and a row from before the actor was recorded', async () => {
  const s = world();
  const { entries } = await all(envOf(s));
  const sd = entries.filter(e => e.title_he === 'שינוי מועד שליחה').sort((a, b) => a.ts - b.ts);
  assert.equal(sd.length, 3, 'three changes of the send date (the other event with the same 8 characters is not here)');
  const [old, client, team] = sd;
  assert.equal(client.actor.type, 'client'); assert.equal(client.actor.via, 'pin'); assert.equal(client.actor.session, 'ab12cd34ef'); assert.equal(client.actor.ip, '5.5.5.5'); assert.equal(client.evidence_strength, 'chain');
  assert.equal(actorBadge(client.actor), 'הלקוח');
  assert.equal(team.actor.type, 'team'); assert.equal(team.actor.id, 'dana@ishur.io'); assert.equal(actorBadge(team.actor), 'צוות: dana');
  assert.equal(old.actor.verified, false); assert.equal(old.evidence_strength, 'weak', 'no proof it was the client: marked');
  /* before → after: derived from the previous change of the same thing, and said so */
  assert.equal(client.change.source, 'derived'); assert.match(client.change.before, /2026-11-29/); assert.match(client.change.after, /2026-12-01/);
  assert.match(team.change.before, /2026-12-01/); assert.match(team.change.after, /2026-12-03/);
  /* a journal line with old → new joins its action */
  const ge = entries.find(e => e.title_he === 'עריכת פרטי אורח');
  assert.equal(ge.change.source, 'recorded'); assert.match(ge.change.before, /· 2$/); assert.ok(ge.refs.journal);
  assert.equal(entries.filter(e => e.title_he === 'המארח ערך פרטי אורח').length, 0, 'the journal line is not a second entry');
  /* filters */
  assert.ok(applyFilters(entries, { only_client: true }).every(e => e.actor.type === 'client'));
  assert.ok(applyFilters(entries, { disputes: true }).every(e => e.dispute));
  assert.ok(applyFilters(entries, { disputes: true }).some(e => e.title_he === 'שינוי מועד שליחה'));
  assert.deepEqual(applyFilters(entries, { q: 'קיבלנו' }).map(e => e.kind), ['message']);
  assert.ok(applyFilters(entries, { kinds: ['call'] }).every(e => e.kind === 'call'));
  assert.equal(boardActor({ kind: 'admin', area: 'צוות בלוח לקוח', data: { staff: 'x@y.z' } }).type, 'team');
});

test('a small budget gives a partial answer and a cursor; following it gives everything once, and no request goes over its budget', async () => {
  const s = world();
  const full = await all(envOf(s), { budget: 4000 });
  let cursor = null, pages = 0; const got = [];
  do {
    const before = s.ops;
    const r = await buildTimeline(envOf(s), { token: TOK, budget: 150, days: 3, cursor }, deps());
    assert.ok(s.ops - before <= 150, `request used ${s.ops - before} KV operations of 150`);
    assert.ok(r.ops <= 150);
    if (r.cursor) { assert.equal(r.partial, true); assert.ok(decodeCursor(r.cursor)); }
    got.push(...r.entries); cursor = r.cursor; pages++;
  } while (cursor && pages < 80);
  assert.ok(pages > 3, 'several pages');
  assert.equal(new Set(got.map(e => e.id)).size, got.length, 'no entry on two pages');
  assert.deepEqual(got.map(e => e.id).sort(), full.entries.map(e => e.id).sort());
  assert.equal(decodeCursor('zzz'), null); assert.deepEqual(decodeCursor(encodeCursor({ b: '20261101' })), { b: '20261101' });
});

test('a day that does not fit the budget is named, never silently short, and never blocks the rest', async () => {
  const s = world();
  for (let i = 0; i < 400; i++) putStream(s, at('20261128', '06:00') + i * 100, { kind: 'event', area: 'לוח', action: 'שורה ' + i, token: TOK });
  const r = await buildTimeline(envOf(s), { token: TOK, budget: 200, days: 2 }, deps());
  assert.equal(r.ok, true); assert.deepEqual(r.incomplete_days, ['20261128']); assert.ok(r.partial); assert.ok(r.ops <= 200);
  const next = await buildTimeline(envOf(s), { token: TOK, budget: 4000, cursor: r.cursor }, deps());
  assert.ok(next.entries.length > 0, 'the older days still come');
});

test('a source that fails is named and the rest is answered', async () => {
  const s = world(); s.failOn = k => k.startsWith('paid:') || k.startsWith('crm:');
  const r = await buildTimeline(envOf(s), { token: TOK, budget: 4000, days: 45 }, deps());
  assert.equal(r.ok, true);
  assert.equal(r.sources.payment.ok, false); assert.equal(r.sources.crm.ok, false); assert.equal(r.sources.invoices.ok, true);
  assert.equal(r.stamps.paid, null);
  assert.ok(r.entries.some(e => e.kind === 'message')); assert.ok(r.entries.some(e => e.kind === 'invoice'));
});

test('the header: identity and stamps; the terms stamp appears only when the consent store has it', async () => {
  const s = world();
  let r = await buildTimeline(envOf(s), { token: TOK }, deps());
  assert.equal(r.identity.name, 'דנה ויואב'); assert.deepEqual(r.identity.phones, [PHONE]); assert.equal(r.identity.event.date, '2026-12-20');
  assert.equal(r.stamps.paid.sum, 1790); assert.ok(r.stamps.list.at); assert.equal(r.stamps.terms, null); assert.equal(r.consent.available, false);
  s.m.set('consentok:' + TOK, JSON.stringify({ hash: 'f'.repeat(64), id: '1-setup', at: '2026-11-21T08:00:00.000Z' })); s.m.set('consentidx:' + TOK, JSON.stringify(['consent:' + TOK + ':1-setup']));
  s.m.set('listfp:' + TOK, JSON.stringify({ rows: 212, hash: 'abc123def4567890aa', file: 'list.xlsx' }));
  r = await buildTimeline(envOf(s), { token: TOK, budget: 4000, days: 45 }, deps());
  assert.equal(r.stamps.terms.version, 'ffffffffffff'); assert.equal(r.consent.available, true); assert.match(r.consent.proof.page, /consent\.html\?t=/);
  assert.equal(r.stamps.list.rows, 212); assert.equal(r.entries.find(e => e.kind === 'upload').evidence_strength, 'hashed');
  /* by phone: the same client */
  s.m.set('claimlink:' + PHONE, TOK);
  const p = await buildTimeline(envOf(s), { phone: '050-1111111' }, deps());
  assert.equal(p.identity.token, TOK);
  assert.equal((await buildTimeline(envOf(kv()), { phone: '' }, deps())).ok, false);
});

test('the proof document: only the chosen entries, other people\'s phones masked everywhere, a document id and the SHA-256 of the content', async () => {
  const s = world();
  const { entries, last } = await all(envOf(s));
  const chosen = entries.filter(e => e.title_he === 'עריכת פרטי אורח' || (e.kind === 'message' && e.message.dir === 'in') || e.title_he === 'שינוי מועד שליחה');
  const doc = await buildExport(last.identity, chosen, { now: NOW });
  assert.match(doc.doc_id, /^CF-20261128-[0-9A-F]{10}$/); assert.match(doc.sha256, /^[0-9a-f]{64}$/);
  assert.equal(doc.sha256, await sha256Hex(canon(doc.content)), 'the hash is the hash of the content');
  assert.ok(doc.html.includes(doc.sha256)); assert.ok(doc.html.includes(doc.doc_id)); assert.ok(doc.html.includes('dir="rtl"'));
  for (const e of chosen) assert.ok(doc.html.includes(e.id), 'entry ' + e.id + ' is in the document');
  const other = entries.find(e => e.kind === 'call'); assert.ok(!doc.html.includes(other.id), 'an entry that was not chosen is not there');
  assert.ok(!/052-?9999999|972529999999/.test(doc.html), 'the guest\'s phone is nowhere in the document');
  assert.ok(!JSON.stringify(doc.content).includes('9999999'), 'nor in the hashed content');
  assert.ok(doc.html.includes(maskPhone('0529999999')));
  assert.ok(doc.html.includes('0501111111'), 'the client\'s own phone stays');
  assert.ok(doc.html.includes('5.5.5.5'), 'the client\'s IP on the client\'s action');
  assert.ok(!doc.html.includes('dana@ishur.io'), 'a team member\'s e-mail is not in a document for the client');
  assert.ok(doc.html.includes('UTC') && doc.html.includes('שעון ישראל'));
  assert.ok(!/<script|https?:\/\//.test(doc.html), 'self-contained: no script, nothing loaded from outside');
  assert.equal((await buildExport(last.identity, chosen, { now: NOW })).sha256, doc.sha256, 'the same entries give the same hash');
  assert.notEqual((await buildExport(last.identity, chosen.slice(1), { now: NOW })).sha256, doc.sha256);
  assert.equal(maskText('התקשר ל-052-9999999 או 0501111111', new Set([PHONE])), 'התקשר ל-' + maskPhone('0529999999') + ' או 0501111111');
  const team = entries.find(e => e.actor.type === 'team' && e.actor.ip !== undefined && e.title_he === 'שינוי מועד שליחה');
  assert.equal(exportEntry(team, new Set([PHONE])).actor.ip, '', 'a team member\'s IP is not exported');
});

/* ── the route ── */
const reqOf = (body, user) => new Request('https://go.ishur.io/api/client-file', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(user ? { 'x-ishur-user': user } : {}) }, body: JSON.stringify(body) });
function routeDeps(log) {
  return { ...deps(), okJson: o => new Response(JSON.stringify(o), { status: 200 }), deny: (st, error) => new Response(JSON.stringify({ ok: false, error }), { status: st }), cors: () => ({}), isAdmin: (e, k) => k === 'k', stream: async (e, rec) => { log.push(rec); } };
}

test('only admin or client_comms may open a file, and every access is written down with who', async () => {
  const s = world(); const log = [];
  s.m.set('staffrole:host@ishur.io', JSON.stringify({ roles: ['staff'] }));
  s.m.set('staffrole:sales@ishur.io', JSON.stringify({ roles: ['sales'] }));
  s.m.set('staffrole:cc@ishur.io', JSON.stringify({ roles: ['client_comms'] }));
  s.m.set('staffrole:boss@ishur.io', JSON.stringify({ roles: ['admin'] }));
  const env = envOf(s, r2());
  assert.equal((await handleClientFile(reqOf({ admin_key: 'no', token: TOK }), env, '', routeDeps(log))).status, 403);
  for (const u of ['host@ishur.io', 'sales@ishur.io']) {
    const r = await handleClientFile(reqOf({ admin_key: 'k', token: TOK }, u), env, '', routeDeps(log));
    assert.equal(r.status, 403); assert.equal((await r.json()).error, 'role-required');
  }
  assert.equal(log.length, 2); assert.ok(log.every(x => x.review && x.data.op === 'denied'), 'a refused attempt is logged too');
  log.length = 0;
  const ok = await handleClientFile(reqOf({ admin_key: 'k', token: TOK }, 'cc@ishur.io'), env, '', routeDeps(log));
  const j = await ok.json();
  assert.equal(ok.status, 200); assert.equal(j.ok, true); assert.equal(j.viewer.user, 'cc@ishur.io');
  assert.equal(log.length, 1); assert.equal(log[0].kind, 'admin'); assert.equal(log[0].area, 'תיק לקוח'); assert.equal(log[0].token, TOK); assert.equal(log[0].data.user, 'cc@ishur.io'); assert.match(log[0].action, /cc@ishur\.io/);
  /* the next page of the same reading is not a new access line */
  if (j.cursor) { await handleClientFile(reqOf({ admin_key: 'k', token: TOK, cursor: j.cursor }, 'cc@ishur.io'), env, '', routeDeps(log)); assert.equal(log.length, 1); }
  assert.equal((await handleClientFile(reqOf({ admin_key: 'k' }, 'boss@ishur.io'), env, '', routeDeps(log))).status, 400);
  assert.equal((await handleClientFile(new Request('https://go.ishur.io/api/client-file?t=' + TOK, { headers: { 'x-admin-key': 'k' } }), env, '', routeDeps(log))).status, 405, 'no token in a URL');
  /* archive: admin only */
  assert.equal((await handleClientFile(reqOf({ admin_key: 'k', op: 'archive' }, 'cc@ishur.io'), env, '', routeDeps(log))).status, 403);
});

test('export through the route: made from the store, the manifest is kept, the access is logged', async () => {
  const s = world(); const log = []; const bucket = r2(); const env = envOf(s, bucket);
  const { entries } = await all(env);
  const ids = entries.filter(e => e.title_he === 'שינוי מועד שליחה' || e.kind === 'invoice').map(e => e.id);
  const r = await handleClientFile(reqOf({ admin_key: 'k', token: TOK, op: 'export', ids: [...ids, 's1700000000000_nope'] }), env, '', routeDeps(log));
  const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.count, ids.length); assert.deepEqual(j.missing, ['s1700000000000_nope']); assert.ok(j.html.includes(j.sha256));
  for (const id of ids) assert.ok(j.html.includes(id));
  const key = [...bucket.m.keys()].find(k => k.includes('/exports/')); assert.ok(key && key.endsWith(j.doc_id + '.json'));
  assert.equal(log.at(-1).data.op, 'export'); assert.equal(log.at(-1).data.sha256, j.sha256);
  /* "all changes" in a date range */
  const c = await (await handleClientFile(reqOf({ admin_key: 'k', token: TOK, op: 'export', preset: 'changes', from: '20261125', to: '20261127' }), env, '', routeDeps(log))).json();
  assert.ok(c.count >= 3); assert.ok(!c.html.includes('2026-11-29 ·'), 'nothing from outside the range');
  assert.equal((await handleClientFile(reqOf({ admin_key: 'k', token: TOK, op: 'export' }), env, '', routeDeps(log))).status, 400);
});

test('attachments: a signed link that expires; the copy in R2 is served first and Meta bytes are kept on the way', async () => {
  const s = kv(); const bucket = r2(); const env = envOf(s, bucket);
  const d = { deny: (st, error) => new Response(error, { status: st }), cors: () => ({}), now: () => NOW, mediaFetch: async () => ({ buf: new Uint8Array([1, 2, 3]).buffer, mime: 'image/jpeg' }) };
  const l = await mediaLink(env, '777000111', 'https://go.ishur.io', NOW);
  assert.ok(Date.parse(l.expires) - NOW <= 30 * 60e3);
  const ok = await handleClientFileMedia(new Request(l.url), env, '', d);
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('Content-Type'), 'image/jpeg');
  assert.ok(bucket.m.has(mediaKey('777000111')), 'kept');
  assert.equal((await handleClientFileMedia(new Request(l.url), env, '', { ...d, mediaFetch: async () => null })).status, 200, 'served from our copy when Meta no longer has it');
  assert.equal((await handleClientFileMedia(new Request(l.url.replace(/s=[0-9a-f]{4}/, 's=0000')), env, '', d)).status, 403);
  assert.equal((await handleClientFileMedia(new Request(l.url), env, '', { ...d, now: () => NOW + 31 * 60e3 })).status, 403, 'expired');
  assert.equal((await handleClientFileMedia(new Request(l.url.replace('777000111', '777000112')), env, '', d)).status, 403, 'a link is for one file');
});

test('the archive: a finished day goes to R2 once, per client; the file reads it from there and shows the same entries', async () => {
  const s = world(); const bucket = r2(); const env = envOf(s, bucket);
  _clearMemo();
  const live = await all(env, { budget: 4000 });
  const fetched = [];
  const d = { now: () => NOW, clientPhones: [PHONE], mediaFetch: async (e, id) => { fetched.push(id); return { buf: new Uint8Array([9]).buffer, mime: 'image/jpeg' }; } };
  const a = await archiveDay(env, '20261126', d);
  assert.equal(a.ok, true); assert.ok(a.records > 0); assert.equal(a.media, 1); assert.deepEqual(fetched, ['777000111']);
  assert.ok(bucket.m.has(archiveKey(TOK, '20261126'))); assert.ok(bucket.m.has(archiveKey(TOK2, '20261126')), 'each client has its own object');
  assert.ok(bucket.m.has(archiveKey('p' + PHONE, '20261126'))); assert.equal(archiveKey(TOK, '20261126'), `clientfile/${TOK}/2026-11/26.json`);
  assert.ok(!bucket.m.has(archiveKey('p' + GUEST, '20261126')), 'a guest\'s line is not copied');
  const obj = JSON.parse(bucket.m.get(archiveKey(TOK, '20261126')).v);
  assert.ok(obj.records.every(r => r.token === TOK)); assert.ok(!obj.records.some(r => r.kind === 'wa_out' && r.phone !== PHONE), 'guest sends are counted, not copied');
  assert.equal(obj.sha256, await sha256Hex(canon(obj.records)));
  assert.deepEqual(JSON.parse(bucket.m.get(dayObjectKey('20261126')).v).counts.aaaaaaaa, { wa_out: 30, call: 5 });
  assert.ok(s.m.has(ARCH_MARK + '20261126'));
  /* written once */
  const before = bucket.puts.length; await archiveDay(env, '20261126', d); assert.equal(bucket.puts.length, before, 'nothing is rewritten');
  /* the KV records of that day expire: the file still shows the day, from R2 */
  for (const k of [...s.m.keys()]) if (k.startsWith('stream:20261126:')) { s.m.delete(k); s.md.delete(k); }
  _clearMemo();
  const sealed = await all(env, { budget: 4000 });
  assert.ok(sealed.last.sealed_days >= 0);
  assert.deepEqual(sealed.entries.filter(e => ilDay(e.ts) === '20261126').map(e => e.id).sort(), live.entries.filter(e => ilDay(e.ts) === '20261126').map(e => e.id).sort());
  /* the tick: oldest unarchived finished days first, never today or yesterday */
  const t = await archiveTick(env, { now: () => NOW, start: '20261120' }, { maxDays: 3 });
  assert.deepEqual(t.days.map(x => x.day), ['20261120', '20261121', '20261122']); assert.ok(t.days.every(x => x.ok));
  assert.ok(!s.m.has(ARCH_MARK + '20261127') && !s.m.has(ARCH_MARK + '20261128'));
  assert.equal((await archiveTick({ RATE: s }, {})).ok, false, 'no bucket: nothing is marked');
});

test('a day whose read was cut is not marked as archived', async () => {
  const s = world(); const bucket = r2();
  const a = await archiveDay(envOf(s, bucket), '20261126', { now: () => NOW, clientPhones: [PHONE], archiveBudget: 5 });   /* the day's 11 client records do not fit */
  assert.equal(a.ok, false); assert.ok(!s.m.has(ARCH_MARK + '20261126'));
});

test('pure pieces', () => {
  const k = (name, m) => ({ name, metadata: m });
  const p = pickKeys([k('a', { k: 'wa_out', p: '9725', t: 'aaaaaaaa' }), k('b', { k: 'client', p: '', t: 'aaaaaaaa' }), k('c', { k: 'wa_in', p: PHONE, t: '' }), k('d', { k: 'client', p: '', t: 'bbbbbbbb' }), k('e'), k('f', { k: 'cron', p: '', t: 'aaaaaaaa' }), k('g', { k: 'call', p: PHONE, t: 'aaaaaaaa' })], 'aaaaaaaa', new Set([PHONE]));
  assert.deepEqual(p.pick, ['b', 'c', 'e', 'g']); assert.deepEqual(p.counts, { wa_out: 1 }); assert.equal(p.blind, 1);
  assert.equal(addDays('20261101', -1), '20261031'); assert.equal(ilDay(Date.parse('2026-11-27T22:30:00Z')), '20261128');
  assert.deepEqual(recordedChange('א → ב'), { before: 'א', after: 'ב', source: 'recorded' }); assert.equal(recordedChange('בלי'), null);
  assert.equal(fromLog(PHONE, 1, { dir: 'in', ch: 'guests', text: 'x' }), null);
  assert.equal(fromStream({ ts: 1, kind: 'wa_in', phone: GUEST, detail: 'x' }, { token: TOK, phones: new Set([PHONE]) }), null);
  assert.equal(mergeTimeline([]).length, 0);
});

test('the route is wired into the worker and refuses a wrong key', async () => {
  const env = { ADMIN_KEY: 'k', RATE: kv() }; const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
  const r = await worker.fetch(new Request('https://go.ishur.io/api/client-file', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://ishur.io' }, body: JSON.stringify({ admin_key: 'nope', token: TOK }) }), env, ctx);
  assert.equal(r.status, 403);
  const m = await worker.fetch(new Request('https://go.ishur.io/api/client-file/media?id=123456&e=1&s=x', { headers: { Origin: 'https://ishur.io' } }), env, ctx);
  assert.equal(m.status, 403);
});

test('a day from before the records carried list metadata is not read record by record: it is named and left to the archive pass', async () => {
  const s = world();
  for (let i = 0; i < 400; i++) putStream(s, at('20261030', '06:00') + i * 100, { kind: 'event', area: 'לוח', action: 'ישן ' + i, token: i === 7 ? TOK : '' }, { meta: false });
  const before = s.gets;
  const r = await buildTimeline(envOf(s), { token: TOK, before: '20261030', days: 1, budget: 4000 }, deps());
  assert.deepEqual(r.incomplete_days, ['20261030']); assert.ok(s.gets - before < 60, 'not 400 reads');
  /* the archive pass reads the whole day once; after it the file shows the record */
  const bucket = r2(); _clearMemo();
  assert.equal((await archiveDay(envOf(s, bucket), '20261030', { now: () => NOW, clientPhones: [PHONE] })).ok, true);
  const a = await buildTimeline(envOf(s, bucket), { token: TOK, before: '20261030', days: 1, budget: 4000 }, deps());
  assert.deepEqual(a.incomplete_days, []); assert.ok(a.entries.some(e => e.title_he === 'ישן 7')); assert.equal(a.sealed_days, 1);
});
