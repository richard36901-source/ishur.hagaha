/* 09/12/2026 Richard: "הנחיות מיוחדות" for every client, in the manage sheet (next/clients.html).
   The team writes an instruction; Claude reads the open ones (action "pending"), does the work and writes back
   exactly what was done ("done" / "note"), signed "קלוד". Every new or changed instruction also goes to Slack.
   KV: special:<token> = {items:[{id,text,by,owner,at,status:'draft'|'open'|'done',edited_at,log:[{at,by,how,done}]}]}
       special:open    = [{token,id,at}]  the open ones, one read for the poller (no list(): it lags its own writes)
   POST /api/special {admin_key, action, ...}
     list    {token}                → {ok, items}
     add     {token, text}          → {ok, item}   (a draft: nothing is sent and nobody is woken)
     edit    {token, id, text}      → {ok, item}   (opens it again)
     done    {token, id, how, by?}  → {ok, item}
     note    {token, id, how, by?}  → {ok, item}   (stays open: e.g. waits for the owner's approval)
     run     {token, id}            → {ok, item}   (the 'הפעל' button: draft → open, once; 409 already-running)
     pending {}                     → {ok, items:[{token, client, id, text, by, owner, at, edited_at, log}]} */
const TEXT_MAX = 2000, HOW_MAX = 3000, ITEMS_MAX = 100;
const tokOk = t => /^[0-9a-f-]{36}$/.test(String(t || ''));
const str = (v, n) => String(v == null ? '' : v).replace(/\s+$/g, '').slice(0, n);
async function kj(env, k, dflt) { try { const v = await env.RATE.get(k); return v ? JSON.parse(v) : dflt; } catch { return dflt; } }
async function setOpen(env, token, id, open, at) {
  const cur = (await kj(env, 'special:open', [])).filter(x => x && !(x.token === token && x.id === id));
  if (open) cur.push({ token, id, at });
  await env.RATE.put('special:open', JSON.stringify(cur.slice(-500)));
}
export async function handleSpecial(request, env, origin, d) {
  let b = {};
  try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  const who = await d.authorize(request, env, b);
  if (!who.ok) return d.deny(who.status || 403, who.error || 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'no-kv', origin);
  const act = String(b.action || 'list'), now = d.now ? d.now() : Date.now(), iso = new Date(now).toISOString();
  /* no signed-in person behind the admin key = the automation (Claude) */
  const by = who.user || str(b.by, 60) || 'קלוד';
  if (act === 'pending') {
    const open = await kj(env, 'special:open', []), out = [];
    for (const o of open) {
      const rec = await kj(env, 'special:' + o.token, null);
      const it = rec && (rec.items || []).find(x => x.id === o.id && x.status === 'open');
      if (it) out.push({ token: o.token, client: rec.client || '', ...it });
    }
    return d.okJson({ ok: true, items: out }, origin);
  }
  const token = String(b.token || '').trim();
  if (!tokOk(token)) return d.deny(400, 'bad-token', origin);
  const rec = await kj(env, 'special:' + token, { items: [] });
  if (!Array.isArray(rec.items)) rec.items = [];
  if (act === 'list') return d.okJson({ ok: true, items: rec.items }, origin);
  if (b.client) rec.client = str(b.client, 80);
  let it = null;
  if (act === 'add') {
    const text = str(b.text, TEXT_MAX).trim();
    if (!text) return d.deny(400, 'text-required', origin);
    if (rec.items.length >= ITEMS_MAX) return d.deny(409, 'too-many', origin);
    it = { id: now.toString(36) + Math.random().toString(36).slice(2, 6), text, by, owner: !!(who.user && d.isOwner && await d.isOwner(env, who.user)), at: iso, status: 'draft', log: [] };
    rec.items.push(it);
  } else {
    it = rec.items.find(x => x.id === String(b.id || ''));
    if (!it) return d.deny(404, 'not-found', origin);
    if (!Array.isArray(it.log)) it.log = [];
    if (act === 'edit') {
      const text = str(b.text, TEXT_MAX).trim();
      if (!text) return d.deny(400, 'text-required', origin);
      it.log.push({ at: iso, by, how: 'ההנחיה עודכנה. הנוסח הקודם: ' + it.text, done: false });
      it.text = text; it.edited_at = iso; it.edited_by = by; it.status = 'draft'; delete it.run_at;
      it.owner = !!(who.user && d.isOwner && await d.isOwner(env, who.user));
    } else if (act === 'done' || act === 'note') {
      const how = str(b.how, HOW_MAX).trim();
      if (!how) return d.deny(400, 'how-required', origin);
      it.log.push({ at: iso, by, how, done: act === 'done' });
      if (act === 'done') { it.status = 'done'; it.done_at = iso; it.done_by = by; }
    } else if (act === 'run') {
      /* 09/12 Richard: nothing leaves on save. "הפעל" starts it once: one Slack message, one entry for the poller. */
      if (it.status === 'open') return d.deny(409, 'already-running', origin);
      it.status = 'open'; it.run_at = iso; it.run_by = by; delete it.done_at; delete it.done_by;
      it.log.push({ at: iso, by, how: 'הופעלה', done: false });
    }
    else return d.deny(400, 'bad-action', origin);
    it.log = it.log.slice(-30);
  }
  await env.RATE.put('special:' + token, JSON.stringify(rec));
  await setOpen(env, token, it.id, it.status === 'open', iso);
  if (act === 'run') {
    if (d.slack) await d.slack(env, '📌 הנחיה מיוחדת הופעלה' + (rec.client ? ' · ' + rec.client : '') + '\n' + it.text + '\nכתב/ה: ' + by, { oneoff: true }).catch(() => {});
  } else if (act === 'done' && d.slack) await d.slack(env, '✅ הנחיה מיוחדת בוצעה' + (rec.client ? ' · ' + rec.client : '') + ' (' + by + ')\n' + it.text + '\nאיך: ' + it.log[it.log.length - 1].how, { oneoff: true }).catch(() => {});
  if (d.log) await d.log(env, { area: 'הנחיות מיוחדות', action: { add: 'הנחיה חדשה', edit: 'הנחיה עודכנה', done: 'הנחיה בוצעה', note: 'הערת ביצוע', run: 'הנחיה הופעלה' }[act], ok: true, token, detail: (by + ' · ' + it.text).slice(0, 300) }).catch(() => {});
  return d.okJson({ ok: true, item: it }, origin);
}
