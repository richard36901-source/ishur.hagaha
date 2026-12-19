/* ============================================================================
   07/12/2026 Richard: quick outcomes on a lead — "ממתינה" and "לא ענה". One click = one lead update in monday
   (create_update, the author and the time), nothing else: the status does not change and nothing is sent to the lead.
   "לא ענה" is counted per lead (KV quick:<itemId>); the 10th one moves the status to "לא ענה" once
   (one editLead: the status + the line "עבר אוטומטית ללא ענה אחרי 10 ניסיונות"). Undo (within the screen's 5 s)
   deletes that update and takes it off the count.
   POST /api/crm/leads/m<itemId>/quick {outcome} | {undo: uid}
   ============================================================================ */
import { itemIdOf, editLead, ownOn } from './leads-sync.js';
import { rememberAuthor } from './lead-author.js';

export const QUICK = ['ממתינה', 'לא ענה'];
export const NA_LIMIT = 10;
const key = id => 'quick:' + itemIdOf(id);
async function readQ(env, id) { try { return JSON.parse((await env.RATE.get(key(id))) || 'null') || { na: 0, log: [] }; } catch { return { na: 0, log: [] }; } }

export async function quickOutcome(env, id, b, { gql, store = null, who = 'admin', email = '', now = Date.now() }) {
  if (ownOn(env)) gql = (await import('./leads-own.js')).ownGql;   /* 19/12: the update goes to our own copy */
  const itemId = itemIdOf(id);
  if (!itemId || !env.RATE) return { status: 400, body: { ok: false, error: 'bad-id' } };
  const q = await readQ(env, id);
  if (b.undo) {
    const i = q.log.findIndex(x => x.uid === String(b.undo));
    if (i < 0) return { status: 404, body: { ok: false, error: 'not-found' } };
    const x = q.log[i];
    if (x.upd) { try { await gql(env, 'mutation($u:ID!){ delete_update(id:$u){ id } }', { u: x.upd }); } catch { return { status: 502, body: { ok: false, error: 'monday-failed' } }; } }
    q.log.splice(i, 1); if (x.outcome === 'לא ענה') q.na = Math.max(0, q.na - 1);
    await env.RATE.put(key(id), JSON.stringify(q));
    return { status: 200, body: { ok: true, undone: true, na: q.na, limit: NA_LIMIT } };
  }
  const outcome = String(b.outcome || '');
  if (!QUICK.includes(outcome)) return { status: 400, body: { ok: false, error: 'bad-outcome' } };
  const by = who && who !== 'admin' ? who : 'צוות';
  let upd = '';
  try { const r = await gql(env, 'mutation($i:ID!,$b:String!){ create_update(item_id:$i, body:$b){ id } }', { i: itemId, b: `${by} · ${outcome}` }); upd = String((r && r.create_update && r.create_update.id) || ''); }
  catch { return { status: 502, body: { ok: false, error: 'monday-failed' } }; }
  await rememberAuthor(env, upd, { name: by, email });   /* 07/12 the feed shows the real author, not the token's owner */
  try { await env.RATE.delete('mlb:updcount'); } catch {}   /* 07/12: the new note shows on every screen at once */
  const uid = String(now) + Math.random().toString(36).slice(2, 6);
  if (outcome === 'לא ענה') q.na += 1;
  q.log = [{ uid, at: new Date(now).toISOString(), outcome, upd, who: by }, ...q.log].slice(0, 60);
  let moved = false;
  if (outcome === 'לא ענה' && q.na >= NA_LIMIT && !q.auto) {
    const r = await editLead(env, id, { fields: { status: 'לא ענה', note: `עבר אוטומטית ללא ענה אחרי ${NA_LIMIT} ניסיונות` } }, { gql, store, who: 'מערכת', now }).catch(() => null);
    if (r && r.status === 200) { q.auto = new Date(now).toISOString(); moved = true; }
  }
  await env.RATE.put(key(id), JSON.stringify(q));
  return { status: 200, body: { ok: true, uid, outcome, na: q.na, limit: NA_LIMIT, moved } };
}
export async function quickCount(env, id) { const q = await readQ(env, id); return { na: q.na, limit: NA_LIMIT }; }
