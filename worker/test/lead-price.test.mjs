// 07/12/2026 "מחיר העסקה" in the lead card: the catalog value (assets/paylink-gen.js leadCatalog, the same price() as the
// quote and the payment link) and the log lines (worker/leads-sync.js priceLogLine / nameLogLine / phoneLogLine / ilMobile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { priceLogLine, nameLogLine, phoneLogLine, ilMobile, validateEdit, fieldsToColumns } from '../leads-sync.js';

const ctx = { console, Date, Math, Intl }; ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
const rd = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
vm.runInContext(rd('config.js'), ctx);
vm.runInContext(rd('assets/paylink-gen.js'), ctx);
const G = ctx.IshurPayLinkGen, CFG = ctx.ISHUR_CONFIG;

test('catalog: PRICE_TABLE[tier][plan] by the recommended package and the records', () => {
  assert.equal(G.leadCatalog({ records: 200, pkg: 'פרמיום' }, CFG), CFG.PRICE_TABLE[200].pro);
  assert.equal(G.leadCatalog({ guests: 150, pkg: 'בסיס' }, CFG), CFG.PRICE_TABLE[200].basic, 'guests → the tier that holds them');
  assert.equal(G.leadCatalog({ records: 100, pkg: 'הכל כלול' }, CFG), CFG.PRICE_TABLE[100].premium);
  assert.equal(G.leadCatalog({ records: 200 }, CFG), null, 'no package → no catalog price');
  assert.equal(G.leadCatalog({ pkg: 'פרמיום' }, CFG), null, 'no size → no catalog price');
});
test('catalog: "הכל כלול + N דיילות" = the quote price with travel (same function as the payment link)', () => {
  const s = G.fresh(); s.records = 200; s.plan = 'premium'; s.hostesses = 2; s.travel = true;
  const want = G.price(s, CFG).total;
  assert.ok(want > CFG.PRICE_TABLE[200].premium);
  assert.equal(G.leadCatalog({ records: 200, pkg: 'הכל כלול + 2 דיילות' }, CFG), want);
});
test('price log: none when equal to the catalog; one line on an override; the restore line', () => {
  assert.equal(priceLogLine(279, 279, false, 'שלו'), '');
  assert.equal(priceLogLine(250, 279, false, 'שלו'), 'שונה למחיר מיוחד של ₪250 ע״י שלו');
  assert.equal(priceLogLine(null, 279, false, 'שלו'), '');
  assert.equal(priceLogLine(279, 279, true, 'ריצארד'), 'הוחזר למחיר המחירון ₪279 ע״י ריצארד');
});
test('name / phone: Israeli mobile only, the log lines, the monday columns', () => {
  assert.equal(ilMobile('052-555-1234'), '972525551234'); assert.equal(ilMobile('+972 52 555 1234'), '972525551234');
  assert.equal(ilMobile('03-5551234'), ''); assert.equal(ilMobile('0525551'), '');
  assert.equal(validateEdit({ phone: '03-5551234' }).error, 'bad-phone');
  assert.equal(validateEdit({ name: 'א' }).error, 'bad-name');
  assert.deepEqual(validateEdit({ phone: '0525551234', name: ' דנה  לוי ' }).fields, { phone: '972525551234', name: 'דנה לוי' });
  assert.equal(nameLogLine('דנה', 'דנה לוי', 'שלו'), 'שם שונה מ-דנה ל-דנה לוי ע״י שלו');
  assert.equal(phoneLogLine('972521111111', '972525551234', 'שלו'), 'טלפון שונה מ-052-111-1111 ל-052-555-1234 ע״י שלו');
  const c = fieldsToColumns({ name: 'דנה לוי', phone: '972525551234' });
  assert.equal(c.name, 'דנה לוי'); assert.deepEqual(c.phone_mm7g3mjv, { phone: '972525551234', countryShortName: 'IL' });
});

/* the edit itself: the line goes to monday Updates (create_update) through the notes path, once; none when equal */
import { editLead, reconcileLeads, MCOL, BOARD } from '../leads-sync.js';
function kvs() { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); }, delete: async k => { m.delete(k); },
  list: async ({ prefix = '' } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) }; }
function mon(items) {
  const updates = [], cols = [];
  const g = it => ({ id: it.id, name: it.name, state: 'active', created_at: '2026-11-10T08:00:00Z', updated_at: it.updated_at || '2026-11-16T08:00:00Z', group: { id: 'g', title: 'פעילים' }, board: { id: BOARD },
    column_values: [{ id: MCOL.status, text: 'חדש', label: 'חדש', value: '{}' }, { id: MCOL.phone, text: it.phone, value: '{}' }, { id: MCOL.price, text: it.price == null ? '' : String(it.price), value: '""' }] });
  const gql = async (env, q, v) => {
    if (/create_update/.test(q)) { updates.push(v.b); return { create_update: { id: 'u' + updates.length } }; }
    if (/^mutation/.test(q)) { const c = JSON.parse(v.v); cols.push(c); const it = items.find(x => x.id === v.i); if (c.name) it.name = c.name; if (c[MCOL.price] !== undefined) it.price = c[MCOL.price]; it.updated_at = new Date(Date.parse(it.updated_at || '2026-11-16T08:00:00Z') + 60e3).toISOString(); return { change_multiple_column_values: { id: it.id, updated_at: it.updated_at } }; }
    if (/columns\(ids/.test(q)) return { boards: [{ columns: [] }] };
    if (/items_page/.test(q)) return { boards: [{ items_page: { cursor: null, items: items.map(g) } }] };
    return { items: items.filter(x => v.i.includes(x.id)).map(g) };
  };
  return { gql, updates, cols };
}
test('editLead: equal to the catalog → no log; an override → one log; the restore → one log; a name change → its log line', async () => {
  const env = { RATE: kvs(), MONDAY_API_TOKEN: 't', MONDAY_WEBHOOK_SECRET: 's', ADMIN_KEY: 'k' }, items = [{ id: '101', name: 'דנה', phone: '050-123-4567', price: null }], m = mon(items);
  let now = Date.parse('2026-12-07T08:00:00Z');
  await reconcileLeads(env, { gql: m.gql, now });
  const ed = (body) => editLead(env, 'm101', body, { gql: m.gql, now: (now += 60e3), who: 'שלו' });
  assert.equal((await ed({ fields: { price: 279 }, price_log: { catalog: 279 } })).status, 200);
  assert.equal(m.updates.length, 0, 'equal to the catalog: no log');
  assert.equal((await ed({ fields: { price: 250 }, price_log: { catalog: 279 } })).status, 200);
  assert.equal(m.updates.length, 1); assert.match(m.updates[0], /שונה למחיר מיוחד של ₪250 ע״י שלו/);
  assert.equal((await ed({ fields: { price: 279 }, price_log: { catalog: 279, restore: true } })).status, 200);
  assert.equal(m.updates.length, 2); assert.match(m.updates[1], /הוחזר למחיר המחירון ₪279 ע״י שלו/);
  const r = await ed({ fields: { name: 'דנה לוי' } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.lead.name, 'דנה לוי');
  assert.equal(m.updates.length, 3); assert.match(m.updates[2], /שם שונה מ-דנה ל-דנה לוי ע״י שלו/);
  assert.equal(m.cols.at(-1).name, 'דנה לוי');
  assert.equal((await ed({ fields: { phone: '03-1234567' } })).status, 400, 'a phone that is not an Israeli mobile is refused');
});
test('07/12 editLead: a note keeps its real author under the new monday update id (lead-author.js)', async () => {
  const env = { RATE: kvs(), MONDAY_API_TOKEN: 't', MONDAY_WEBHOOK_SECRET: 's', ADMIN_KEY: 'k' }, items = [{ id: '101', name: 'דנה', phone: '050-123-4567', price: null }], m = mon(items);
  const now = Date.parse('2026-12-07T08:00:00Z');
  await reconcileLeads(env, { gql: m.gql, now });
  assert.equal((await editLead(env, 'm101', { fields: { note: 'לא עונה' } }, { gql: m.gql, now: now + 60e3, who: 'שלו', email: 'shalevdrix3@gmail.com' })).status, 200);
  assert.deepEqual(m.updates, ['שלו · לא עונה']);
  assert.deepEqual(JSON.parse(env.RATE.m.get('updauthor:u1')), { name: 'שלו', email: 'shalevdrix3@gmail.com' });
});
