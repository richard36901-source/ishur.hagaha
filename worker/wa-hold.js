/* ============================================================================
   ishur.io · wa-hold.js · a team message that meets a closed 24h window (15/12/2026)
   ----------------------------------------------------------------------------
   Richard: "when Noa is blocked, send a template that asks to receive the message,
   and the moment they press it opens" (as Donna does).
   A free text to a TEAM member (the owner or staff:<phone>) whose window on Noa's
   line is closed is kept, and the approved template `noa_hodaa_mechaka` (one
   quick-reply button) goes out instead. Any message or button press from that
   person opens the window; the kept texts are then sent, in order.
   Never for a client, a lead or a guest: their rules (hours, "שלח") stay as they are.
   KV: wahold:<phone> [{text, at}] 3 days · waholdask:<phone> the template went out (6h)
   ========================================================================== */
import { normPhone } from './lib.js';
import { windowState } from './inbox-send.js';

export const HOLD_TEMPLATE = 'noa_hodaa_mechaka';
const KEY = p => 'wahold:' + p, ASK = p => 'waholdask:' + p;
const MAX = 40, TTL = 3 * 86400, ASK_TTL = 6 * 3600;

export async function isTeamPhone(env, phone, ownerPhone = '') {
  const p = normPhone(phone); if (!p || !env.RATE) return false;
  if (ownerPhone && p === normPhone(ownerPhone)) return true;
  return !!(await env.RATE.get('staff:' + p).catch(() => null));
}
const readList = async (env, p) => { try { const a = JSON.parse((await env.RATE.get(KEY(p))) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

/* null = not our case (send as usual) · {ok, held:true, …} = kept */
export async function holdIfClosed(env, to, text, d = {}) {
  const p = normPhone(to), body = String(text || '');
  /* d.team: the caller already knows this is a team member (task-notify.js: the phone on a back-office user record) */
  if (!p || !body || !env.RATE || !(d.team === true || await isTeamPhone(env, p, d.ownerPhone))) return null;
  const now = d.now || Date.now();
  let c = null; try { c = JSON.parse((await env.RATE.get('conv:' + p)) || 'null'); } catch {}
  /* the window that counts is Noa's line: a last message to the guests' number does not open it */
  if (c && c.last_in_line !== 'guests' && windowState(c.last_in_ts, now).open) return null;
  const list = await readList(env, p);
  list.push({ text: body.slice(0, 4000), at: new Date(now).toISOString() });
  await env.RATE.put(KEY(p), JSON.stringify(list.slice(-MAX)), { expirationTtl: TTL });
  let asked = false, why = '';
  if (await env.RATE.get(ASK(p)).catch(() => null)) { asked = true; why = 'already-asked'; }
  else if (d.shabbat) why = 'shabbat';   /* a template starts a conversation: not on Shabbat; the text waits for their next message */
  else {
    const r = d.sendTemplate ? await d.sendTemplate(env, p, HOLD_TEMPLATE, [], '', 'he', 'client').catch(() => null) : null;
    asked = !!(r && r.ok); why = asked ? '' : String((r && r.error) || 'template-failed').slice(0, 160);
    if (asked) await env.RATE.put(ASK(p), new Date(now).toISOString(), { expirationTtl: ASK_TTL }).catch(() => {});
  }
  return { ok: true, held: true, queued: Math.min(list.length, MAX), asked, why };
}

/* an inbound message on Noa's line from this phone: send what was kept. Returns how many went out. */
export async function drainHeld(env, from, d = {}) {
  const p = normPhone(from); if (!p || !env.RATE || !d.sendText) return 0;
  const raw = await env.RATE.get(KEY(p)).catch(() => null); if (!raw) return 0;
  let list = []; try { list = JSON.parse(raw) || []; } catch {}
  await env.RATE.delete(KEY(p)).catch(() => {}); await env.RATE.delete(ASK(p)).catch(() => {});
  let n = 0; const left = [];
  for (const m of list) {
    const r = await d.sendText(env, p, String(m.text || '')).catch(() => null);
    if (r && r.ok) n++; else left.push(m);
  }
  if (left.length) await env.RATE.put(KEY(p), JSON.stringify(left), { expirationTtl: TTL }).catch(() => {});
  return n;
}
