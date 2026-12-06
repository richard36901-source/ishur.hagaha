/* ============================================================================
   ishur.io · inbox-scope.js · conversations for a person without the inbox page (06/12/2026)
   ----------------------------------------------------------------------------
   Richard: a call-centre rep who does not have the inbox page still sees, inside the lead card,
   the WhatsApp conversation of ANY lead, and only of leads: never a client's or a guest's.

   Every signed-in person reaches the whole admin API (auth.js: page permissions are advisory),
   so the page being hidden was never a lock. This file is the lock, on the server:

     scope 'full'   no signed-in person on the request (the shared key, a script, a cron), the owner,
                    the admin role, or a person who holds the page 'sends' and whose inbox tab is not
                    switched off on the users screen. Nothing changes for them.
     scope 'leads'  everybody else. One conversation at a time, only when the phone is on the leads
                    board (leads-sync.js boardLeads: the same mirror /api/crm/leads/board serves to
                    leads.html), only the 4499 line of it. No list, no search, no guests line.

   The person is read from `x-ishur-user`, which only authGate() may set. A session the gate did not swap (a key inside an
   upload form, a JSON body sent as text/plain, a header on an inner call) is still a person: it is read here from the key.
   A refusal is 403 {ok:false, error:'not-open'}; the page shows one quiet line (next/inbox.html).
   ========================================================================== */
import { normEmail, getUser, hiddenTabs, SEED_USERS, isSessionToken, readSession } from './auth.js';
import { rolesOf, pagesFor } from './roles.js';
import { boardLeads } from './leads-sync.js';

export const NOT_OPEN = 'not-open';
const CACHE_TTL = 600;   /* a phone found on the board is remembered for 10 minutes (the open card polls every 10 seconds) */

/* the signed-in person behind a request → her email, or '' (the shared key, a script, a cron). key = what the route was given. */
export async function personOf(request, env, key = '') {
  const h = request && request.headers ? request.headers : null;
  const email = normEmail((h && h.get('x-ishur-user')) || '');
  if (email) return email;
  const tok = [key, h && h.get('x-admin-key'), h && h.get('x-ishur-session'), h && String(h.get('Authorization') || '').replace(/^Bearer\s+/i, '')].map(v => String(v || '')).find(isSessionToken);
  if (!tok) return '';
  const u = await readSession(env, tok).catch(() => null);
  return u && u.email ? normEmail(u.email) : '';
}
/* → 'full' | 'leads' */
export async function inboxScope(request, env, key = '') {
  const email = await personOf(request, env, key);
  if (!email) return 'full';
  const user = (env && env.RATE ? await getUser(env, email).catch(() => null) : null) || SEED_USERS.find(u => u.email === email) || null;
  if (!user || user.active === false) return 'leads';
  if (user.role === 'owner') return 'full';
  const roles = await rolesOf(env, user).catch(() => []);
  if (roles.includes('admin')) return 'full';
  return pagesFor(roles, user).includes('sends') && !hiddenTabs(user).includes('inbox.html') ? 'full' : 'leads';
}

/* is this phone a lead on the board the leads page shows? `phone` = digits, 972… */
export async function isLeadPhone(env, phone) {
  const p = String(phone || '');
  if (!/^972\d{8,9}$/.test(p) || !env || !env.RATE) return false;
  if (await env.RATE.get('inboxlead:' + p).catch(() => null)) return true;
  let hit = false;
  try { hit = (await boardLeads(env)).items.some(l => l && l.phone === p); } catch { hit = false; }
  if (hit) await env.RATE.put('inboxlead:' + p, '1', { expirationTtl: CACHE_TTL }).catch(() => {});
  return hit;
}

/* One question for every conversation route. → '' (go on) or NOT_OPEN.
   phone '' = a request for the list. line = inbox-send.js resolveLine(): a reply never leaves on the guests line. */
export async function inboxRefusal(request, env, phone, { line = null, key = '' } = {}) {
  if ((await inboxScope(request, env, key)) === 'full') return '';
  if (!phone || !(await isLeadPhone(env, phone))) return NOT_OPEN;
  if (line && (line.channel === 'guests' || line.kind === 'guests')) return NOT_OPEN;
  return '';
}

/* what a 'leads' person gets of a thread: the 4499 line only */
export function leadsView(thread) {
  if (!thread || !Array.isArray(thread.messages)) return thread;
  return { ...thread, messages: thread.messages.filter(m => m && m.ch === 'client'), scope: 'leads' };   /* every writer of the log names the line; a row that does not is not shown */
}
