/* ============================================================================
   07/12/2026 Richard: from the leads screen —
   1. a new lead by hand ("+"): one monday item, status חדש, source ידני. Nothing is sent, nobody is called.
   2. "ניהול סטטוסים": add a status, rename, change colour, reorder. One update_status_column
      mutation on the leads board's status column. Every existing label keeps its id, so no item
      changes status; a label is never removed here (deleting is refused).
   POST /api/leads-monday {admin_key, create_lead:{name, phone, event?, note?}}
                          {admin_key, labels:'get'} | {admin_key, labels:'save', list:[{id?, label, color}], revision}
   ============================================================================ */
import { BOARD, MCOL, ownOn, loadBoard, writeChange } from './leads-sync.js';

/* monday StatusColumnColors → hex (monday's own palette) */
export const STATUS_COLORS = {
  working_orange: '#fdab3d', done_green: '#00c875', stuck_red: '#df2f4a', dark_blue: '#007eb5', purple: '#9d50dd',
  explosive: '#c4c4c4', grass_green: '#037f4c', bright_blue: '#579bfc', saladish: '#cab641', egg_yolk: '#ffcb00',
  blackish: '#333333', dark_red: '#bb3354', sofia_pink: '#ff007f', lipstick: '#ff5ac4', dark_purple: '#784bd1',
  bright_green: '#9cd326', chili_blue: '#66ccff', american_gray: '#808080', brown: '#7f5347', dark_orange: '#ff642e',
  sunset: '#ff7575', bubble: '#faa1f1', peach: '#ffadad', berry: '#e2445c', winter: '#9aadbd', river: '#68a1bd',
  navy: '#225091', aquamarine: '#4eccc6', indigo: '#5559df', dark_indigo: '#401694', pecan: '#563e3e', lavender: '#bda8f9',
  royal: '#216edf', steel: '#a9bee8', orchid: '#e484bd', lilac: '#a25ddc', tan: '#d5c567', sky: '#a1e3f6', coffee: '#cd9282', teal: '#175a63',
};
const HEX2ENUM = Object.fromEntries(Object.entries(STATUS_COLORS).map(([k, v]) => [v, k]));
const jparse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

export function localPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('972')) d = '0' + d.slice(3);
  return /^05\d{8}$/.test(d) ? d : '';
}
export function leadCreateVars(b) {
  b = b || {};
  const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) return { ok: false, why: 'no-name' };
  const phone = localPhone(b.phone);
  if (!phone) return { ok: false, why: 'bad-phone' };
  const v = { [MCOL.status]: { label: 'חדש' }, [MCOL.phone]: { phone, countryShortName: 'IL' }, [MCOL.source]: 'ידני' };
  const ev = String(b.event || '').trim().slice(0, 60); if (ev) v[MCOL.event] = ev;
  const note = String(b.note || '').trim().slice(0, 500); if (note) v[MCOL.notes] = { text: note };
  return { ok: true, vars: { b: String(BOARD), n: name, v: JSON.stringify(v) } };
}
export const CREATE_Q = 'mutation($b:ID!,$n:String!,$v:JSON!){ create_item(board_id:$b,item_name:$n,column_values:$v,create_labels_if_missing:false){ id } }';
export const READ_Q = `query($b:[ID!]){ boards(ids:$b){ columns(ids:["${MCOL.status}"]){ id revision settings_str } } }`;
/* 07/12 Richard: the owner column (מי מטפל) is a status column too; its colours are edited the same way, names untouched */
export const readQ = col => `query($b:[ID!]){ boards(ids:$b){ columns(ids:["${col}"]){ id revision settings_str } } }`;
/* owner column: colour and ORDER of the existing labels may change (07/12 Richard: drag like the statuses);
   no rename, no add, no delete — every existing id exactly once, with its own name */
export function planOwnerColors(cur, list) {
  if (!Array.isArray(list) || list.length !== cur.length) return { ok: false, why: 'owner-colors-only' };
  const have = new Map(cur.map(l => [l.id, l])), seen = new Set(), out = [];
  for (const [i, x] of list.entries()) {
    const id = Number((x || {}).id), l = have.get(id);
    if (!l || seen.has(id) || String((x || {}).label || '').trim() !== l.label) return { ok: false, why: 'owner-colors-only', label: l ? l.label : String((x || {}).label || '') };
    seen.add(id);
    const color = String(x.color || '');
    if (!STATUS_COLORS[color]) return { ok: false, why: 'bad-color', label: l.label };
    out.push({ id: l.id, label: l.label, color, index: i, ...(l.done ? { is_done: true } : {}) });
  }
  return { ok: true, labels: out };
}
export const SAVE_Q = 'mutation($b:ID!,$c:String!,$r:String!,$s:UpdateStatusColumnSettingsInput!){ update_status_column(board_id:$b,id:$c,revision:$r,settings:$s){ id } }';

/* the column as the screen shows it: in monday's order, with a colour per label */
export function currentLabels(settingsStr) {
  const s = jparse(settingsStr) || {}, names = s.labels || {}, cols = s.labels_colors || {}, pos = s.labels_positions_v2 || {};
  const done = new Set((s.done_colors || []).map(Number));
  return Object.keys(names).filter(k => String(names[k] || '').trim()).sort((x, y) => (pos[x] ?? 999) - (pos[y] ?? 999) || Number(x) - Number(y))
    .map(k => { const hex = String((cols[k] && cols[k].color) || '').toLowerCase(); return { id: Number(k), label: String(names[k]).trim(), hex, color: HEX2ENUM[hex] || '', done: done.has(Number(k)) }; });
}
/* the save: every label already in the column must still be there (same id); new ones have no id */
export function planLabels(cur, list) {
  if (!Array.isArray(list) || !list.length || list.length > 40) return { ok: false, why: 'bad-list' };
  const have = new Map(cur.map(l => [l.id, l])), seenIds = new Set(), seenNames = new Set(), out = [];
  for (const [i, x] of list.entries()) {
    const label = String((x && x.label) || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!label) return { ok: false, why: 'empty-label' };
    if (seenNames.has(label)) return { ok: false, why: 'duplicate-label', label };
    seenNames.add(label);
    const color = String((x && x.color) || '');
    if (!STATUS_COLORS[color]) return { ok: false, why: 'bad-color', label };
    const row = { label, color, index: i };
    if (x.id != null && x.id !== '') {
      const id = Number(x.id); if (!have.has(id) || seenIds.has(id)) return { ok: false, why: 'unknown-id', label };
      seenIds.add(id); row.id = id; if (have.get(id).done) row.is_done = true;
    }
    out.push(row);
  }
  const missing = cur.filter(l => !seenIds.has(l.id));
  if (missing.length) return { ok: false, why: 'cannot-delete', labels: missing.map(l => l.label) };
  /* 10/12 Richard ("לא נשמר (monday-failed)" on a new status): monday refuses two labels with one colour (INVALID_INPUT) */
  const byColor = {};
  for (const l of out) { if (byColor[l.color]) return { ok: false, why: 'duplicate-color', labels: [byColor[l.color], l.label] }; byColor[l.color] = l.label; }
  return { ok: true, labels: out };
}

export async function handleLeadsExtra(env, b, gql) {
  if (ownOn(env)) return leadsExtraOwn(env, b);
  if (b.create_lead) {
    const c = leadCreateVars(b.create_lead);
    if (!c.ok) return { status: 400, ok: false, why: c.why };
    const r = await gql(env, CREATE_Q, c.vars);
    const id = r && r.create_item && r.create_item.id;
    return id ? { status: 200, ok: true, id: String(id) } : { status: 502, ok: false, why: 'monday-create-failed' };
  }
  if (b.labels === 'get' || b.labels === 'save') {
    const owner = b.column === 'owner', colId = owner ? MCOL.owner : MCOL.status, key = owner ? 'owner' : 'status';
    const r = await gql(env, owner ? readQ(MCOL.owner) : READ_Q, { b: [String(BOARD)] });
    const col = r && r.boards && r.boards[0] && r.boards[0].columns && r.boards[0].columns[0];
    if (!col) return { status: 502, ok: false, why: 'monday-read-failed' };
    const cur = currentLabels(col.settings_str);
    if (b.labels === 'get') return { status: 200, ok: true, revision: col.revision, labels: cur, palette: STATUS_COLORS };
    if (cur.some(l => !l.color)) return { status: 409, ok: false, why: 'unknown-color-in-board', labels: cur.filter(l => !l.color).map(l => l.label) };
    if (b.revision && String(b.revision) !== String(col.revision)) return { status: 409, ok: false, why: 'changed-in-monday', revision: col.revision, labels: cur };
    const p = owner ? planOwnerColors(cur, b.list) : planLabels(cur, b.list);
    if (!p.ok) return { status: 200, ...p };
    await gql(env, SAVE_Q, { b: String(BOARD), c: colId, r: String(col.revision), s: { labels: p.labels } });
    /* the screen's copy of the labels follows at once (the next reconcile re-reads monday anyway) */
    try {
      const snap = jparse(await env.RATE.get('mlb:snap'));
      if (snap && snap.labels) {
        snap.labels[key] = p.labels.map(l => l.label);   /* 07/12: the owner order too (the dropdown follows it for everyone) */
        snap.labels.colors = { ...(snap.labels.colors || {}), [key]: Object.fromEntries(p.labels.map(l => [l.label, STATUS_COLORS[l.color]])) };
        await env.RATE.put('mlb:snap', JSON.stringify(snap));
      }
    } catch {}
    return { status: 200, ok: true, labels: p.labels };
  }
  return null;
}

/* ══ 19/12 leads-own.js: the same two actions with no monday ═══════════════
   A new lead is a new item in our own copy (status חדש, source ידני, owner unset, like the monday create).
   The labels live in KV mlb:labeldef:<status|owner> = {revision, cur:[{id,label,hex,color,done}]} (copied from
   monday's column settings on the switch day). A renamed label renames it on every lead that carries it,
   which is what monday did by keeping the label id. */
export const LABELDEF = key => 'mlb:labeldef:' + key;
export function renamesOf(cur, planned) {
  const old = new Map(cur.map(l => [l.id, l.label]));
  return planned.filter(l => l.id != null && old.has(l.id) && old.get(l.id) !== l.label).map(l => [old.get(l.id), l.label]);
}
async function leadsExtraOwn(env, b, now = Date.now()) {
  const own = await import('./leads-own.js');
  if (b.create_lead) {
    const c = leadCreateVars(b.create_lead);
    if (!c.ok) return { status: 400, ok: false, why: c.why };
    const x = b.create_lead, local = localPhone(x.phone), phone = '972' + local.slice(1), id = own.newItemId(now);
    const lead = { id: 'm' + id, item_id: id, name: String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 60), phone, phone_text: local,
      event: String(x.event || '').trim().slice(0, 60), guests: null, package: '', price: null, source: 'ידני', ad: '', status: 'חדש', owner: '', dial: false,
      notes: String(x.note || '').trim().slice(0, 500), next: '', touch_text: '', visits: null, stage: '', email: '', first_at: '', group: 'לידים',
      created_at: new Date(now).toISOString(), m_at: new Date(now).toISOString() };
    await writeChange(env, id, { lead }, now);
    return { status: 200, ok: true, id };
  }
  if (b.labels === 'get' || b.labels === 'save') {
    const owner = b.column === 'owner', key = owner ? 'owner' : 'status';
    const def = jparse(await env.RATE.get(LABELDEF(key))) || null;
    if (!def || !Array.isArray(def.cur)) return { status: 503, ok: false, why: 'labels-not-copied' };
    const cur = def.cur, revision = String(def.revision || 1);
    if (b.labels === 'get') return { status: 200, ok: true, revision, labels: cur, palette: STATUS_COLORS };
    if (b.revision && String(b.revision) !== revision) return { status: 409, ok: false, why: 'changed-in-monday', revision, labels: cur };
    const p = owner ? planOwnerColors(cur, b.list) : planLabels(cur, b.list);
    if (!p.ok) return { status: 200, ...p };
    let next = Math.max(0, ...cur.map(l => Number(l.id) || 0)) + 1;
    const saved = p.labels.map(l => ({ id: l.id != null ? Number(l.id) : next++, label: l.label, color: l.color, hex: STATUS_COLORS[l.color] || '', done: !!l.is_done }));
    await env.RATE.put(LABELDEF(key), JSON.stringify({ revision: String(Number(revision) + 1), cur: saved }));
    const ren = renamesOf(cur, saved);
    if (ren.length) {
      const map = new Map(ren), { items } = await loadBoard(env, now);
      for (const [id, l] of items) if (map.has(l[key])) await writeChange(env, id, { lead: { ...l, [key]: map.get(l[key]), m_at: new Date(now).toISOString() } }, now);
    }
    await own.setLabels(env, key, saved.map(l => l.label), Object.fromEntries(saved.map(l => [l.label, l.hex])));
    return { status: 200, ok: true, labels: saved };
  }
  return null;
}
