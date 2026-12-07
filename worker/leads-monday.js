/* ============================================================================
   Two small things beside the leads mirror (16/11/2026, Richard):
   1. the updates written on a lead in monday (the item's own thread), read live
      when a lead is opened — they are not copied anywhere
   2. registering monday's webhooks for the leads board from here, so a change
      in monday reaches us within seconds without Make. The URL carries
      MONDAY_WEBHOOK_SECRET; the ids monday returns are kept in KV so the same
      route can show them and remove them (the off switch).
   POST /api/leads-monday {admin_key, updates_of:<item id>} | {webhook:'status'|'register'|'remove'}
        | {webhook:'reach-status'|'reach-register'|'reach-remove'}   (28/11, the button column's own webhook)
   ============================================================================ */
import { BOARD } from './leads-sync.js';
import { reachWebhook } from './tried-reach.js';
import { handleLeadsExtra } from './leads-labels.js';
export const WEBHOOK_EVENTS = ['change_column_value', 'create_item', 'item_archived', 'item_deleted', 'change_name'];
const KEY = 'mlb:webhooks';
const pj = v => { try { return JSON.parse(v); } catch { return null; } };
export const hookUrl = env => 'https://go.ishur.io/webhooks/monday-leads?k=' + encodeURIComponent(String(env.MONDAY_WEBHOOK_SECRET || ''));
/* 06/12/26 (Richard): the updates bubble counts only what the team wrote. Noa's / Shir's automatic call logs are not ours. */
export function isTeamUpdate(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  if (/^(נועה|שיר) ·/.test(t)) return false;
  if (/go\.ishur\.io\/rec\//.test(t)) return false;
  return true;
}
export function teamUpdateCounts(items) {
  const out = {};
  for (const it of items || []) { const n = (it.updates || []).filter(u => isTeamUpdate(u.text_body)).length; if (n) out[String(it.id)] = n; }
  return out;
}
export function shapeUpdates(items) {
  const it = items && items[0]; if (!it) return [];
  return (it.updates || []).map(u => ({ id: String(u.id || ''), at: String(u.created_at || ''), who: String((u.creator && u.creator.name) || '').slice(0, 40), text: String(u.text_body || '').replace(/\s+\n/g, '\n').trim().slice(0, 1500) })).filter(u => u.text);
}
export async function handleLeadsMonday(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  /* 06/12 Richard: the refusal reasons written in the lead card (KV leadfacts:<itemId>.reason), counted */
  if (b.reasons) {
    const byItem = {}, counts = {}; let cursor;
    try {
      for (let n = 0; n < 10; n++) {
        const r = await env.RATE.list({ prefix: 'leadfacts:', cursor }); 
        const got = await Promise.all(r.keys.map(k => env.RATE.get(k.name).then(v => [k.name.slice(10), v]).catch(() => [k.name.slice(10), null])));
        for (const [id, v] of got) { let f = null; try { f = JSON.parse(v || 'null'); } catch {} if (f && f.reason) { byItem[id] = f.reason; counts[f.reason] = (counts[f.reason] || 0) + 1; } }
        if (r.list_complete) break; cursor = r.cursor;
      }
    } catch { return d.okJson({ ok: false, error: 'kv-read-failed' }, origin); }
    return d.okJson({ ok: true, counts, byItem }, origin);
  }
  if (!env.MONDAY_API_TOKEN) return d.okJson({ ok: false, error: 'no-monday-token' }, origin);
  const gql = d.gql;
  /* 07/12 leads-labels.js: a new lead by hand, and the status labels */
  if (b.create_lead || b.labels) { const r = await handleLeadsExtra(env, b, gql).catch(e => ({ status: 502, ok: false, why: 'monday-failed' })); if (r) { const { status, ...rest } = r; return status === 400 ? d.deny(400, rest.why || 'bad-request', origin) : d.okJson(rest, origin); } }
  if (b.updates_of_phone != null && d.findLead) { const f = await d.findLead(env, String(b.updates_of_phone).replace(/\D/g, '')).catch(() => null); if (!f || !f.found || !f.id) return d.okJson({ ok: true, updates: [], in_monday: false }, origin); b.updates_of = f.id; }
  if (b.update_counts) {
    const ck = 'mlb:updcount';
    if (!b.fresh) { const c = await env.RATE.get(ck).catch(() => null); if (c) return d.okJson({ ok: true, counts: JSON.parse(c), cached: true }, origin); }
    const items = []; let cursor = null;
    try {
      for (let page = 0; page < 15; page++) {
        const q = cursor ? 'query($c:String!){ next_items_page(limit:100,cursor:$c){ cursor items{ id updates(limit:100){ text_body } } } }'
                         : 'query($b:[ID!]){ boards(ids:$b){ items_page(limit:100){ cursor items{ id updates(limit:100){ text_body } } } } }';
        const r = await gql(env, q, cursor ? { c: cursor } : { b: [String(BOARD)] });
        const pg = r && (cursor ? r.next_items_page : r.boards && r.boards[0] && r.boards[0].items_page); if (!pg) break;
        items.push(...(pg.items || [])); cursor = pg.cursor; if (!cursor) break;
      }
    } catch (e) { return d.okJson({ ok: false, error: 'monday-read-failed' }, origin); }
    const counts = teamUpdateCounts(items);
    await env.RATE.put(ck, JSON.stringify(counts), { expirationTtl: 300 }).catch(() => {});
    return d.okJson({ ok: true, counts }, origin);
  }
  if (b.updates_of != null) {
    const id = String(b.updates_of).replace(/\D/g, ''); if (!id) return d.okJson({ ok: false, error: 'bad-id' }, origin);
    try { const r = await gql(env, 'query($i:[ID!]){ items(ids:$i){ id updates(limit:15){ id text_body created_at creator{ name } } } }', { i: [id] }); return d.okJson({ ok: true, updates: shapeUpdates(r && r.items) }, origin); }
    catch (e) { return d.okJson({ ok: false, error: 'monday-read-failed' }, origin); }
  }
  /* 28/11 the "ניסינו להשיג" button column → /webhooks/monday-tried-reach (tried-reach.js) */
  if (/^reach-/.test(String(b.webhook || ''))) { const r = await reachWebhook(env, gql, String(b.webhook)); if (r) return d.okJson(r, origin); }
  if (b.webhook) {
    const have = pj(await env.RATE.get(KEY).catch(() => null) || 'null') || [];
    if (b.webhook === 'status') return d.okJson({ ok: true, secret_set: !!env.MONDAY_WEBHOOK_SECRET, registered: have.map(h => h.event) }, origin);
    if (b.webhook === 'register') {
      if (!env.MONDAY_WEBHOOK_SECRET) return d.okJson({ ok: false, error: 'no-webhook-secret' }, origin);
      const out = [...have], failed = [];
      for (const ev of WEBHOOK_EVENTS) { if (out.some(h => h.event === ev)) continue;
        try { const r = await gql(env, 'mutation($b:ID!,$u:String!,$e:WebhookEventType!){ create_webhook(board_id:$b,url:$u,event:$e){ id } }', { b: BOARD, u: hookUrl(env), e: ev }); const id = r && r.create_webhook && r.create_webhook.id; if (id) out.push({ id: String(id), event: ev, at: new Date().toISOString() }); else failed.push(ev); }
        catch (e) { failed.push(ev + ': ' + String(e && e.message || e).slice(0, 80)); } }
      await env.RATE.put(KEY, JSON.stringify(out));
      return d.okJson({ ok: !failed.length, registered: out.map(h => h.event), failed }, origin);
    }
    if (b.webhook === 'remove') {
      const left = [];
      for (const h of have) { try { await gql(env, 'mutation($i:ID!){ delete_webhook(id:$i){ id } }', { i: h.id }); } catch (e) { left.push(h); } }
      if (left.length) await env.RATE.put(KEY, JSON.stringify(left)); else await env.RATE.delete(KEY);
      return d.okJson({ ok: !left.length, registered: left.map(h => h.event) }, origin);
    }
  }
  return d.deny(400, 'bad-request', origin);
}
