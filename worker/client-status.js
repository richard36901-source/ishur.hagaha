/* ============================================================================
   ishur.io · client-status.js · the switch for status updates to the client
   ----------------------------------------------------------------------------
   21/12/2026 Richard: "לא צריך לעדכן לקוח בסטטוס שליחות בוואטסאפ, מי שרוצה
   נתונים יכנס לדשבורד". A WhatsApp message to the CLIENT (the event's host)
   whose purpose is send / RSVP numbers does not go out unless this switch is
   "on". The numbers stay on the client's board; nothing there changes.

   The switch: cfg `client_status_wa` (cfg.js), default OFF.
     KV  cfg:client_status_wa = {"value":"on"}   → the messages go out again
     no key, "off", or a KV read that fails        → they do not
   It is changed from the ops center (עריכה on the "דוח שבוע-לפני" node) or by
   writing the KV key; no deploy is needed.

   What it gates (index.js runDailyEngine, automations.js planner):
     · report7  — the week-before report, ishur_doch / ishur_doch_kod
                  (confirmed / diners / declined / pending).
     · syum     — only the OLD wrap-up template ishur_syum, which carries the
                  same four numbers. ishur_syum_v3 (the feedback request, no
                  numbers) is not a status update and is not gated.
     · the inbox template picker (22/12, Richard: "בטל") — /api/inbox/templates
                  marks these templates supported:false + off, so next/inbox.html
                  does not offer them and the MCP send tool refuses them.
   What it does NOT gate: the board-link button in the admin, a direct call to
   /api/inbox/send, payment / upload / setup reminders, the upgrade offers
   (Richard 22/12: stay on), login codes, the feedback request.
   ========================================================================== */

export const CLIENT_STATUS_SETTING = 'client_status_wa';
export const CLIENT_STATUS_KEY = 'cfg:' + CLIENT_STATUS_SETTING;
/* the templates that carry the numbers. Exact names: ishur_syum_v3 is not one of them. */
export const CLIENT_STATUS_TEMPLATES = ['ishur_doch', 'ishur_doch_kod', 'ishur_syum'];
/* also true for the footer / portfolio twin (<name>_f, <name>_n) */
export const isClientStatusTemplate = name => CLIENT_STATUS_TEMPLATES.includes(String(name || '').replace(/_(f|n)$/, ''));

/* true only when the stored value is "on". The engine does not always pass through cfg.js withCfg (a manual
   /api/daily-run, a test), so the stored value is read here directly. A failed read = off. */
export async function clientStatusOn(env) {
  const v = env && env.__cfg && env.__cfg[CLIENT_STATUS_SETTING];
  if (v !== undefined) return v === 'on';
  try {
    const raw = env && env.RATE ? await env.RATE.get(CLIENT_STATUS_KEY) : null;
    const r = raw ? JSON.parse(raw) : null;
    if (r && r.value !== undefined) return r.value === 'on';
  } catch { return false; }
  return String((env && env.CLIENT_STATUS_WA) || '').toLowerCase() === 'on';
}
