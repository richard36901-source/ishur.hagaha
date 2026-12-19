/* ============================================================================
   ishur.io · leads-own.js · the leads without monday (19/12/2026)
   ----------------------------------------------------------------------------
   Richard 19/12: "שלא נהיה תלויים במונדי בכלל, ממחר לא משתמשים בזה יותר …
   הכל עובד כמו שעבד עד עכשיו פשוט בלי מונדי".

   The leads screen already read a KV copy of the monday board (leads-sync.js:
   mlb:snap + mlb:i:<itemId>). With LEADS_OWN="on" that copy IS the board:
     · every write that went to monday is written to the copy instead
       (same lead shape, same m<digits> ids, so the screen does not change);
     · the per-item keys never expire, and fold() rewrites the snapshot from
       them every ten minutes (the job monday's reconcile used to do);
     · the item's Updates thread lives in KV mlu:<itemId> in monday's own
       shape {id, text_body, created_at, creator:{name}}, newest first;
     · monday's one data automation is kept: status "לחייג שבוע הבא" sets
       "מתי לחייג" to seven days from now.
   importFromMonday() is the one-time copy taken while monday still answers.
   ========================================================================== */
import { loadBoard, writeChange, storedLead, leadId, ownOn, LEADS_K, nextFromMonday, nextToMonday } from './leads-sync.js';
import { digitsIl } from './monday.js';
import { logStatus, markSince } from './lead-status-log.js';

export { ownOn };
const U = 'mlu:';
const jparse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const kvJson = async (env, k) => jparse(await env.RATE.get(k).catch(() => null));
const iso = t => new Date(t).toISOString();
export const NEXT_WEEK_STATUS = 'לחייג שבוע הבא';

/* new ids: 15 digits, never one of monday's (11 digits), still m<digits> for the screen */
export function newItemId(now = Date.now(), rnd = Math.random) { return String(now) + String(Math.floor(rnd() * 90) + 10); }

/* the phone of a lead, however it was typed (column, text, or digits in the name) */
export function phoneMatches(lead, phone) {
  const p = digitsIl(phone);
  if (!/^972\d{8,9}$/.test(p) || !lead) return false;
  return lead.phone === p || digitsIl(lead.phone_text) === p || digitsIl(String(lead.name || '').replace(/[^\d+]/g, '')) === p;
}
export async function findByPhone(env, phone, now = Date.now()) {
  /* the direct key first (KV list lags its own writes: a partial, then the full form seconds later, must not make two leads) */
  const p = digitsIl(phone);
  if (/^972\d{8,9}$/.test(p)) { const id = await env.RATE.get('mlp:' + p).catch(() => null); if (id) { const l = await storedLead(env, id); if (l) return l; } }
  const { items } = await loadBoard(env, now);
  const all = [...items.values()];
  return all.find(l => l.phone === digitsIl(phone)) || all.find(l => phoneMatches(l, phone)) || null;
}

/* the monday stage label of the last thing they did (monday.js values()) */
const STAGE = { lead_partial: 'התחיל טופס', lead: 'שלח טופס', checkout: 'הגיע לתשלום', initiate_checkout: 'הגיע לתשלום', purchase: 'שילם', whatsapp_in: 'כתב בוואטסאפ' };
const day = v => (v ? String(v).slice(0, 10) : '');

/* intake rec (index.js noteLead) → the lead, exactly the columns monday.js values() filled. Pure. */
export function leadFromRec(had, phone, rec, { id, now }) {
  const local = phone.replace(/^972/, '0');
  const n = parseInt(String(rec.guests || '').replace(/\D/g, ''), 10) || null;
  const t = (rec.types || []).slice(-1)[0]; const stage = STAGE[t] || t || '';
  const note = String(rec.notes || '').trim();
  if (!had) {
    return {
      id: leadId(id), item_id: String(id), name: rec.name || local, phone, phone_text: local,
      event: rec.occasion || '', guests: n, package: rec.plan || '', price: rec.price ? Number(rec.price) || null : null,
      source: (rec.source || 'ישיר') + (rec.page ? ' · ' + rec.page : ''), ad: '',
      status: (rec.types || []).includes('purchase') ? 'סגר' : 'חדש', owner: 'שלו', dial: false,
      notes: note, next: '', touch_text: rec.consent ? 'אישר' : 'לא',
      visits: Number(rec.seen) || 1, stage, email: rec.email || '', first_at: day(rec.at) || day(iso(now)),
      group: 'לידים', created_at: iso(now), m_at: iso(now),
    };
  }
  const out = { ...had, m_at: iso(now) };
  if (rec.email) out.email = rec.email;
  if (n) out.guests = n;
  if (rec.occasion) out.event = rec.occasion;
  if (rec.plan) out.package = rec.plan;
  if (rec.price) out.price = Number(rec.price) || out.price;
  if (stage) out.stage = stage;
  if (Number(rec.seen) > 1) out.visits = Number(rec.seen);
  if (rec.consent) out.touch_text = 'אישר';
  if (!had.phone) { out.phone = phone; out.phone_text = local; }
  if (note && !String(had.notes || '').includes(note)) out.notes = (had.notes ? had.notes + '\n' : '') + note;
  return out;
}

/* mondayUpsertLead in own mode: { ok, id, created, matched } with id = the item id digits */
export async function upsertByPhone(env, phone, rec, now = Date.now()) {
  const had = await findByPhone(env, phone, now);
  const id = had ? had.item_id : newItemId(now);
  const lead = leadFromRec(had, phone, rec, { id, now });
  await writeChange(env, id, { lead }, now);
  return { ok: true, id, created: !had, matched: had ? 'own' : undefined, own: true };
}

/* mondayMarkWon in own mode */
export async function markWon(env, phone, note, now = Date.now()) {
  const had = await findByPhone(env, phone, now);
  if (!had) return { ok: false, why: 'not-found' };
  const lead = { ...had, status: 'סגר', stage: 'שילם', m_at: iso(now) };
  if (note && !String(had.notes || '').includes(note)) lead.notes = (had.notes ? had.notes + '\n' : '') + note;
  await writeChange(env, had.item_id, { lead }, now);
  await statusMoved(env, had.item_id, had.status, 'סגר', 'payment', now);
  return { ok: true, id: had.item_id, own: true };
}

/* what monday's webhook echo used to do on every status change: the status log (lead-stats, Meta CRM stage events) and the "changed since" mark */
async function statusMoved(env, itemId, from, to, via, now = Date.now()) {
  if ((from || '') === (to || '')) return;
  await markSince(env, now).catch(() => {});
  await logStatus(env, String(itemId), from || '', to || '', { now, via }).catch(() => {});
}
/* a field patch on one lead (lead-shape keys), with the ported automation */
export function patchLead(lead, patch, now = Date.now()) {
  const out = { ...lead, ...patch, m_at: iso(now) };
  if (patch.status === NEXT_WEEK_STATUS && patch.next === undefined && lead.status !== NEXT_WEEK_STATUS) out.next = nextWeek(now);
  return out;
}
export function nextWeek(now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now + 7 * 864e5)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export async function patchById(env, itemId, patch, now = Date.now()) {
  const had = await storedLead(env, String(itemId));
  if (!had) return { ok: false, why: 'not-found' };
  const lead = patchLead(had, patch, now);
  await writeChange(env, String(itemId), { lead }, now);
  await statusMoved(env, itemId, had.status, lead.status, 'own', now);
  return { ok: true, id: String(itemId), lead };
}

/* ── the Updates thread (monday's shape, newest first) ── */
export async function listUpdates(env, itemId, limit = 100) {
  return ((await kvJson(env, U + itemId)) || []).slice(0, limit);
}
export async function addUpdate(env, itemId, text, author = 'צוות', now = Date.now()) {
  const list = (await kvJson(env, U + itemId)) || [];
  const id = 'u' + newItemId(now);
  list.unshift({ id, text_body: String(text || '').slice(0, 4000), body: String(text || '').slice(0, 4000), created_at: iso(now), creator: { name: author } });
  await env.RATE.put(U + itemId, JSON.stringify(list.slice(0, 500)));
  await env.RATE.put('mlux:' + id, String(itemId)).catch(() => {});
  await env.RATE.delete('mlb:updcount').catch(() => {});   /* the note count shows on every screen at once */
  return id;
}
export async function deleteUpdate(env, itemId, updId) {
  const list = (await kvJson(env, U + itemId)) || [];
  const next = list.filter(u => String(u.id) !== String(updId));
  await env.RATE.put(U + itemId, JSON.stringify(next));
  return next.length !== list.length;
}
/* the updates of every lead, counted (leads-monday.js update_counts) */
export async function allUpdates(env, ids) {
  const out = [];
  await Promise.all(ids.map(async id => out.push({ id: String(id), updates: await listUpdates(env, id) })));
  return out;
}
/* mondayLeadNotes in own mode: { found, notes, updates:[{at, text}] } */
export async function leadNotes(env, phone) {
  const l = await findByPhone(env, phone);
  if (!l) return { found: false, notes: '', updates: [] };
  const ups = await listUpdates(env, l.item_id, 10);
  return { found: true, id: l.item_id, notes: l.notes || '', updates: ups.map(u => ({ at: u.created_at, text: u.text_body })) };
}

/* the snapshot rewritten from the per-item keys (monday's reconcile, without monday) */
export async function fold(env, now = Date.now()) {
  if (!env.RATE || !ownOn(env)) return { ok: false, why: 'off' };
  /* every per-lead key, paginated (not only the recent ones): a key a list missed once is read on the next run */
  const snap = jparse(await env.RATE.get(LEADS_K.snap).catch(() => null)) || { items: {}, labels: {} };
  const items = new Map(Object.entries(snap.items || {}));
  let cursor;
  for (let n = 0; n < 50; n++) {
    const r = await env.RATE.list({ prefix: LEADS_K.item, cursor });
    for (const k of r.keys) {
      const v = jparse(await env.RATE.get(k.name).catch(() => null)); const id = k.name.slice(LEADS_K.item.length);
      if (!v) continue;
      if (v.deleted) items.delete(id); else if (v.lead) items.set(id, v.lead);
    }
    if (r.list_complete) break; cursor = r.cursor;
  }
  const next = Object.fromEntries(items);
  await env.RATE.put(LEADS_K.snap, JSON.stringify({ started: now, at: now, items: next, labels: snap.labels || {}, own: true }));
  const meta = (await kvJson(env, LEADS_K.meta)) || {};
  await env.RATE.put(LEADS_K.meta, JSON.stringify({ ...meta, started: now, at: now, count: items.size }));
  return { ok: true, count: items.size };
}

/* labels: the status / owner lists and colours, editable without monday (leads-labels.js) */
export async function setLabels(env, kind, names, colors) {
  const snap = (await kvJson(env, LEADS_K.snap)) || { items: {}, labels: {} };
  snap.labels = snap.labels || {};
  if (names) snap.labels[kind] = names;
  if (colors) snap.labels.colors = { ...(snap.labels.colors || {}), [kind]: colors };
  await env.RATE.put(LEADS_K.snap, JSON.stringify(snap));
  return snap.labels;
}

/* ── the one-time copy from monday, while it still answers ──
   1. a full board read into the snapshot (leads-sync reconcileLeads, forced)
   2. every item's Updates thread (and the replies) into mlu:<itemId>
   3. every per-item key rewritten without an expiry
   Returns counts to compare with monday's own items_count. */
export async function importFromMonday(env, { gql, reconcile, now = Date.now() }) {
  const rec = await reconcile(env, { gql, now, force: true });
  if (!rec || !rec.ok) return { ok: false, step: 'board', why: rec && rec.why };
  const { items } = await loadBoard(env, now);
  const ids = [...items.keys()].filter(id => /^\d{6,12}$/.test(id));
  let threads = 0, updates = 0;
  for (let k = 0; k < ids.length; k += 25) {
    const r = await gql(env, 'query($i:[ID!]){ items(ids:$i){ id updates(limit:100){ id text_body body created_at creator{ name } replies{ id text_body created_at creator{ name } } } } }', { i: ids.slice(k, k + 25) });
    for (const it of (r && r.items) || []) {
      const ups = (it.updates || []).map(u => ({ id: String(u.id), text_body: u.text_body || '', body: u.body || '', created_at: u.created_at, creator: { name: (u.creator && u.creator.name) || '' },
        replies: (u.replies || []).map(x => ({ id: String(x.id), text_body: x.text_body || '', created_at: x.created_at, creator: { name: (x.creator && x.creator.name) || '' } })) }));
      if (ups.length) { await env.RATE.put(U + it.id, JSON.stringify(ups)); threads++; updates += ups.length; }
    }
  }
  for (const [id, lead] of items) await writeChange({ ...env, LEADS_OWN: 'on' }, id, { lead }, now);
  const { currentLabels } = await import('./leads-labels.js');
  const { MCOL } = await import('./leads-sync.js');
  const labeldefs = {};
  for (const [key, col] of [['status', MCOL.status], ['owner', MCOL.owner]]) {
    const r = await gql(env, `query($b:[ID!]){ boards(ids:$b){ columns(ids:["${col}"]){ id revision settings_str } } }`, { b: ['18432553641'] });
    const c = r && r.boards && r.boards[0] && r.boards[0].columns && r.boards[0].columns[0];
    if (c) { const cur = currentLabels(c.settings_str); await env.RATE.put('mlb:labeldef:' + key, JSON.stringify({ revision: '1', cur })); labeldefs[key] = cur.length; }
  }
  const f = await fold({ ...env, LEADS_OWN: 'on' }, now);   /* marks the snapshot own: from here a monday read may not overwrite it unless forced */
  return { ok: true, items: items.size, monday_items: rec.items, threads, updates, labeldefs, folded: f.count };
}

/* ══ the monday GraphQL our modules send for the LEADS board, answered from our copy ══
   noa.js, tried-reach.js, dial.js, crm.js, lead-quick.js and leads-labels.js keep their code;
   monday.js gql() sends their calls here when LEADS_OWN is on. Only the shapes below are known.
   Anything else (another board, an unknown query) is refused at once with "monday-off", so a
   path that was missed fails loudly and never reaches monday. */
const LEADS_BOARD = '18432553641';
const C = { status: 'status', owner: 'color_mm7g6y7g', phone: 'phone_mm7g3mjv', guests: 'numeric_mm7g6kn3', event: 'text_mm7g5b2h',
  package: 'text_mm7gqfce', source: 'text_mm7gk14c', price: 'numeric_mm8asmzg', dial: 'boolean_mm945ymc', ad: 'dropdown_mm94r0td',
  notes: 'long_text_mm7gh65j', next: 'date_mm8970h', touch_text: 'text_mm8a3mbn', visits: 'numeric_mm7gax8x', stage: 'text_mm7gtpc5',
  email: 'email_mm7gj1rb', first_at: 'date_mm7gdy6v' };
const FIELD_OF = Object.fromEntries(Object.entries(C).map(([f, c]) => [c, f]));
async function labelDefs(env) {
  const out = {};
  for (const k of ['status', 'owner']) out[k] = ((jparse(await env.RATE.get('mlb:labeldef:' + k).catch(() => null)) || {}).cur) || [];
  return out;
}
const idxOf = (defs, label) => { const l = defs.find(x => x.label === label); return l ? l.id : null; };
const labelOf = (defs, idx) => { const l = defs.find(x => Number(x.id) === Number(idx)); return l ? l.label : null; };
export function leadToItem(l, defs = { status: [], owner: [] }) {
  const cv = (id, text, value, extra = {}) => ({ id, text: text == null ? '' : String(text), value: value == null ? null : JSON.stringify(value), ...extra });
  return { id: String(l.item_id), name: l.name || '', created_at: l.created_at || '', updated_at: l.m_at || '', group: { title: l.group || 'לידים' },
    column_values: [
      cv(C.status, l.status, null, { label: l.status || '', index: idxOf(defs.status, l.status) }),
      cv(C.owner, l.owner, null, { label: l.owner || '', index: idxOf(defs.owner, l.owner) }),
      cv(C.phone, l.phone_text || (l.phone ? l.phone.replace(/^972/, '0') : ''), { phone: l.phone_text || '' }),
      cv(C.guests, l.guests), cv(C.event, l.event), cv(C.package, l.package), cv(C.source, l.source), cv(C.price, l.price),
      cv(C.dial, l.dial ? 'v' : '', { checked: l.dial ? 'true' : 'false' }), cv(C.ad, l.ad), cv(C.notes, l.notes),
      cv(C.next, l.next || '', l.next ? nextToMonday(l.next) : null),
      cv(C.touch_text, l.touch_text), cv(C.visits, l.visits), cv(C.stage, l.stage), cv(C.email, l.email), cv(C.first_at, l.first_at),
    ] };
}
/* monday column values → a lead patch (the shapes our writers send) */
export function patchFromColumns(cols, defs, l) {
  const p = {};
  for (const [col, raw] of Object.entries(cols || {})) {
    const f = FIELD_OF[col] || (col === 'name' ? 'name' : null);
    if (!f) continue;
    const v = raw;
    if (f === 'status' || f === 'owner') { const lab = v && v.label != null ? String(v.label) : v && v.index != null ? labelOf(defs[f], v.index) : null; if (lab != null) p[f] = lab; continue; }
    if (f === 'dial') { p.dial = !!v && (v.checked === true || String(v.checked) === 'true'); continue; }
    if (f === 'next') { p.next = v && v.date ? nextFromMonday(v, '') : ''; continue; }
    if (f === 'first_at') { p.first_at = v && v.date ? String(v.date) : ''; continue; }
    if (f === 'notes') { p.notes = v && typeof v === 'object' ? String(v.text || '') : String(v || ''); continue; }
    if (col === C.phone) { const t = v && typeof v === 'object' ? String(v.phone || '') : String(v || ''); p.phone_text = t; const d = digitsIl(t); if (/^972\d{8,9}$/.test(d)) p.phone = d; continue; }
    if (f === 'guests' || f === 'price' || f === 'visits') { const n = Number(String(v).replace(/[^\d.]/g, '')); p[f] = v === '' || v == null || !isFinite(n) ? null : n; continue; }
    p[f] = v && typeof v === 'object' ? String(v.text || v.email || '') : String(v == null ? '' : v);
  }
  void l; return p;
}
const boardOk = v => v == null || String(v) === LEADS_BOARD || (Array.isArray(v) && v.map(String).every(x => x === LEADS_BOARD));
export async function ownGql(env, query, vars = {}) {
  const q = String(query || '').replace(/\s+/g, ' ');
  const refuse = why => {
    /* a missed path: kept for the check (GET /api/leads-own) so nothing fails silently behind a .catch */
    env.RATE.put('mlb:refused:' + Date.now() + ':' + Math.random().toString(36).slice(2, 6), JSON.stringify({ why, q: q.slice(0, 200), b: vars.b || '' }), { expirationTtl: 14 * 86400 }).catch(() => {});
    const e = new Error('monday-off' + (why ? ': ' + why : '')); e.code = 'monday-off'; throw e;
  };
  if (/create_update\s*\(/.test(q)) { const body = String(vars.b || ''); const id = await addUpdate(env, String(vars.i), body, body.split(' · ')[0].slice(0, 40) || 'צוות'); return { create_update: { id } }; }
  if (/delete_update\s*\(/.test(q)) { const itemId = await env.RATE.get('mlux:' + vars.u).catch(() => null); if (itemId) await deleteUpdate(env, itemId, vars.u); return { delete_update: { id: vars.u } }; }
  if (!boardOk(vars.b)) refuse('board');
  if (/change_multiple_column_values\s*\(/.test(q) || /change_simple_column_value\s*\(|change_column_value\s*\(/.test(q)) {
    const itemId = String(vars.i || vars.item || vars.id || '');
    let cols = vars.v != null ? vars.v : vars.cv;
    if (typeof cols === 'string') cols = jparse(cols) || {};
    if (vars.c && vars.val !== undefined) cols = { [vars.c]: jparse(vars.val) ?? vars.val };
    const had = await storedLead(env, itemId);
    if (!had) refuse('item-not-found');
    const lead = patchLead(had, patchFromColumns(cols, await labelDefs(env), had));
    const rev = Date.now();
    await writeChange(env, itemId, { lead }, rev);
    await statusMoved(env, itemId, had.status, lead.status, 'own', rev);
    return { change_multiple_column_values: { id: itemId, updated_at: lead.m_at } };
  }
  if (/items_page_by_column_values\s*\(/.test(q)) {
    const want = [].concat(vars.v || []).map(String);
    const hit = want.length ? await findByPhone(env, want[0]) : null;
    const defs = await labelDefs(env);
    return { items_page_by_column_values: { cursor: null, items: hit ? [leadToItem(hit, defs)] : [] } };
  }
  if (/^\s*query[^{]*\{ items\s*\(ids/.test(q) || /\{ items\s*\(ids:\s*\$i\)/.test(q)) {
    const ids = [].concat(vars.i || []).map(String), defs = await labelDefs(env), out = [];
    for (const id of ids) {
      const l = await storedLead(env, id); if (!l) continue;
      const it = leadToItem(l, defs);
      if (/updates\s*\(/.test(q)) it.updates = await listUpdates(env, id, 100);
      out.push(it);
    }
    return { items: out };
  }
  if (/boards\s*\(ids/.test(q) && /items_page/.test(q) && !/next_items_page/.test(q)) {
    const { items } = await loadBoard(env); const defs = await labelDefs(env);
    let list = [...items.values()];
    const m = /compare_value:\s*\[([\d,\s]+)\]/.exec(q);
    if (m && /column_id:\s*"status"/.test(q)) { const want = new Set(m[1].split(',').map(x => labelOf(defs.status, Number(x.trim())))); list = list.filter(l => want.has(l.status)); }
    const its = list.map(l => leadToItem(l, defs));
    if (/updates\s*\(/.test(q)) for (const it of its) it.updates = await listUpdates(env, it.id, 100);
    return { boards: [{ items_page: { cursor: null, items: its } }] };
  }
  if (/next_items_page/.test(q)) return { next_items_page: { cursor: null, items: [] } };
  return refuse('unknown-query');
}
