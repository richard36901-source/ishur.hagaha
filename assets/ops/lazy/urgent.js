/* Urgent popup (Richard 02/12): a problem the plan marks popup:true (today: the Telnyx balance ran out, so Shir cannot
   dial) opens a red dialog on every screen of the dashboard, with a straight link to fix it and a "check again" button.
   Source: GET /api/ops/plan?period=today → status.problems[].popup / fix_url / fix_label_he (worker/ops-plan.js).
   "אחר כך" hides it for 15 minutes in this tab; it comes back while the problem is still there. */
import { esc, Button, toast } from '../ui.js';

const SNOOZE_MS = 15 * 60 * 1000, POLL_MS = 2 * 60 * 1000;
let open = null;

const snoozed = (code) => { try { return Date.now() < Number(sessionStorage.getItem('ops:urgent:' + code) || 0); } catch (e) { return false; } };
const snooze = (code) => { try { sessionStorage.setItem('ops:urgent:' + code, String(Date.now() + SNOOZE_MS)); } catch (e) { /* private mode */ } };

function close() { if (!open) return; open.d.remove(); open.s.remove(); open = null; }

function show(p, api) {
  if (open) { if (open.code === p.code) return; close(); }
  const layer = document.getElementById('layer'); if (!layer) return;
  const s = document.createElement('div'); s.className = 'scrim'; s.style.zIndex = 70;
  const d = document.createElement('div'); d.className = 'dialog'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'urg-t');
  d.style.borderTop = '4px solid var(--error)';
  d.innerHTML = `<h2 id="urg-t">${esc(p.title_he)}</h2>
<p>${esc(p.cause_he || '')}</p><p>${esc(p.fix_he || '')}</p>
<div class="acts">${Button('אחר כך', { act: 'urg-later' })}${Button('שילמתי, בדוק שוב', { act: 'urg-check' })}${p.fix_url ? `<a class="btn danger solid" href="${esc(p.fix_url)}" target="_blank" rel="noopener">${esc(p.fix_label_he || 'לתיקון')}</a>` : ''}</div>`;
  layer.append(s, d); open = { d, s, code: p.code };
  d.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'urg-later') { snooze(p.code); close(); }
    if (a.dataset.act === 'urg-check') {
      a.setAttribute('aria-busy', 'true');
      try {
        const r = await api.post('/billing-check', { telnyx_now: true }, { soft: true });
        const t = r && r.telnyx;
        if (t && !t.low) { close(); toast('היתרה חזרה: $' + Number(t.available).toFixed(2) + '. שיר ממשיכה לחייג.'); }
        else toast(t ? 'היתרה עדיין $' + Number(t.available).toFixed(2) : 'לא הצלחתי לקרוא את היתרה');
      } catch (err) { toast('הבדיקה נכשלה'); }
      a.removeAttribute('aria-busy');
    }
  });
}

export function pickUrgent(plan) {
  const ps = (plan && plan.status && plan.status.problems) || [];
  return ps.find((p) => p.popup && p.needs_you) || null;
}

export function mountUrgent({ api, poll }) {
  const tick = async () => {
    const d = await api.get('plan', { period: 'today' }, { qs: '?period=today&stale=ok' });
    const p = pickUrgent(d);
    if (!p) { close(); return; }
    if (!snoozed(p.code)) show(p, api);
  };
  tick().catch(() => {});
  poll(tick, POLL_MS);
}
