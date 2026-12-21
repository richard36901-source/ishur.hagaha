/* ============================================================================
   ishur.io · event-reminder.js · an event's own reminder wording (Richard 21/12)
   ----------------------------------------------------------------------------
   A client asked that the RSVP reminders to their guests end with their own
   sign-off (two short lines, for example a greeting and the hosts' names).
   A template variable cannot hold a line break and a body cannot end with a
   variable, so the sign-off cannot ride in a parameter: the event gets its
   own copy of the house reminder with the sign-off written into the body.

   KV remindtmpl:<token> = { n, name, base, signoff, body, footer, buttons,
     category, status: PENDING|APPROVED|REJECTED|FAILED|REPLACED, id, reason,
     at, checked }
   name  = hazmana_ishur_ev_<first 8 of the token>_<n>. The prefix keeps it in
           the invitation family everywhere a name is read (guest-name.js:
           {{1}} is the guest's name; template-stats.js; send-board.js).
   base  = the house template it was copied from. The copy has the SAME
           variables, footer and answer buttons, so the engine swaps only the
           name and every reply is handled exactly as before.

   Rules (the reminder wave is never held for this):
     · used only on the reminder waves (2 and 4), only when Meta APPROVED it,
       only while the event would otherwise send its `base` (a changed house
       template or a chosen style wins, and so does the yes/no twin);
     · pending, rejected or dropped → the house reminder goes out as always;
     · Meta refuses it at send time (132xxx: paused, disabled, mismatch) → the
       same guest gets the house reminder at once and the rest of the run
       uses the house reminder (index.js sendWave).
   The invitation (wave 1) has its own record, customtmpl:<token>; this file
   never touches it.

   §1 pure (test/event-reminder.test.mjs) · §2 KV + Meta · §3 route
   ========================================================================== */

/* ── §1 pure ──────────────────────────────────────────────────────────────── */

export const KEY = token => 'remindtmpl:' + token;
export const WABA = '1378764257421712';
export const isRemindWave = w => Number(w) === 2 || Number(w) === 4;
export const tmplNameFor = (token, n) => `hazmana_ishur_ev_${String(token).slice(0, 8).replace(/-/g, '')}_${n}`;
export const EV_REMIND_RE = /^hazmana_ishur_ev_[0-9a-f]{8}_\d+$/;
/* Meta's template-level refusals (132000 parameter mismatch, 132001 does not exist, 132015 paused, 132016 disabled …) */
export const isTemplateError = e => /\b1320\d\d\b/.test(String(e || ''));

/* the sign-off as it goes into the body: 1–2 lines, no variables, 2–120 characters */
export function cleanSignoff(s) {
  const lines = String(s || '').replace(/\r/g, '').split('\n').map(l => l.replace(/\s{2,}/g, ' ').trim()).filter(Boolean);
  const signoff = lines.join('\n');
  if (signoff.length < 2) return { error: 'too-short' };
  if (lines.length > 2) return { error: 'too-many-lines' };
  if (signoff.length > 120) return { error: 'too-long' };
  if (/\{\{|\}\}/.test(signoff)) return { error: 'no-placeholders' };
  return { signoff };
}

const SAMPLE = ['דנה', 'חתונה', 'נועה ועידו', '01.01.2027', '19:30', 'אולם האירועים, תל אביב'];
const countVars = s => new Set(String(s || '').match(/\{\{\d+\}\}/g) || []).size;

/* The Meta payload of the copy, from the house template as Meta returned it ({ name, category, language, components }).
   → { payload, body, footer, buttons } or { error }. Same category, footer and buttons; the body gains the sign-off. */
export function buildPayload(base, name, signoff) {
  const comps = (base && base.components) || [];
  if (comps.some(c => c.type === 'HEADER')) return { error: 'base-has-header' };
  const body = comps.find(c => c.type === 'BODY');
  if (!body || !body.text) return { error: 'base-no-body' };
  const btn = comps.find(c => c.type === 'BUTTONS');
  const buttons = ((btn && btn.buttons) || []);
  if (!buttons.length || buttons.some(b => String(b.type || '').toUpperCase() !== 'QUICK_REPLY')) return { error: 'base-buttons' };
  const footer = comps.find(c => c.type === 'FOOTER');
  const text = String(body.text).trimEnd() + '\n\n' + signoff;
  if (text.length > 1024) return { error: 'too-long' };
  const n = countVars(body.text);
  const example = body.example && Array.isArray(body.example.body_text) && (body.example.body_text[0] || []).length === n ? body.example : { body_text: [SAMPLE.slice(0, n)] };
  const out = [{ type: 'BODY', text, ...(n ? { example } : {}) }];
  if (footer && footer.text) out.push({ type: 'FOOTER', text: String(footer.text) });
  out.push({ type: 'BUTTONS', buttons: buttons.map(b => ({ type: 'QUICK_REPLY', text: String(b.text) })) });
  return { payload: { name, language: String(base.language || 'he'), category: String(base.category || 'MARKETING').toUpperCase(), components: out },
    body: text, footer: footer && footer.text ? String(footer.text) : '', buttons: buttons.map(b => String(b.text)) };
}

export function parseRec(raw) {
  try { const r = typeof raw === 'string' ? JSON.parse(raw || 'null') : raw; return r && typeof r === 'object' && r.name ? r : null; } catch { return null; }
}

/* The name to send instead of `chosen`, or ''. chosen = the template the engine picked for this guest before this step. */
export function pickEventReminder(rec, { wave, chosen, yesno = false } = {}) {
  if (!rec || rec.status !== 'APPROVED' || !EV_REMIND_RE.test(String(rec.name || ''))) return '';
  if (!isRemindWave(wave) || yesno) return '';
  return rec.base && rec.base === chosen ? rec.name : '';
}

/* ── §2 KV + Meta ─────────────────────────────────────────────────────────── */

export async function eventReminderRaw(env, token) {
  if (!env || !env.RATE) return null;
  return parseRec(await env.RATE.get(KEY(token)).catch(() => null));
}
/* the approved one only: what the engine and the preview ask for */
export async function eventReminderFor(env, token) {
  const r = await eventReminderRaw(env, token);
  return r && r.status === 'APPROVED' ? r : null;
}
const save = (env, token, rec) => env.RATE.put(KEY(token), JSON.stringify(rec), { expirationTtl: 400 * 86400 });
const graph = (env, path, init = {}) => (init.fetchFn || fetch)('https://graph.facebook.com/v21.0/' + path, { ...init, fetchFn: undefined, headers: { Authorization: 'Bearer ' + env.WA_TOKEN_GUESTS, ...(init.headers || {}) } })
  .then(r => r.json()).catch(() => ({}));

/* baseName = the template this event's reminder goes out with today. d: { logEvent?, notify?, fetchFn?, dry? } */
export async function submitEventReminder(env, token, signoffIn, baseName, d = {}) {
  if (!env.RATE || !env.WA_TOKEN_GUESTS) return { ok: false, why: 'wa-not-configured' };
  const c = cleanSignoff(signoffIn);
  if (c.error) return { ok: false, why: c.error };
  const prev = await eventReminderRaw(env, token);
  /* the same sign-off on the same base is already at Meta: never a second copy */
  if (!d.dry && prev && prev.signoff === c.signoff && prev.base === baseName && (prev.status === 'PENDING' || prev.status === 'APPROVED')) return { ok: true, rec: prev, same: true };
  const j0 = await graph(env, `${WABA}/message_templates?name=${encodeURIComponent(baseName)}&fields=name,status,category,language,components`, { fetchFn: d.fetchFn });
  const base = (j0.data || []).find(x => x.name === baseName);
  if (!base) return { ok: false, why: 'base-not-found' };
  const n = (prev && prev.n ? prev.n : 0) + 1, name = tmplNameFor(token, n);
  const b = buildPayload(base, name, c.signoff);
  if (b.error) return { ok: false, why: b.error };
  if (d.dry) return { ok: true, dry: true, payload: b.payload };
  const j = await graph(env, `${WABA}/message_templates`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b.payload), fetchFn: d.fetchFn });
  const rec = { n, name, base: baseName, signoff: c.signoff, body: b.body, footer: b.footer, buttons: b.buttons, category: String(j.category || b.payload.category),
    status: j.id ? String(j.status || 'PENDING').toUpperCase() : 'FAILED', id: j.id || '',
    reason: j.id ? '' : String((j.error && (j.error.error_user_msg || j.error.message)) || 'submit-failed').slice(0, 200), at: new Date().toISOString(), checked: '' };
  await save(env, token, rec);
  if (d.logEvent) await d.logEvent(env, { area: 'מטא', action: rec.status === 'FAILED' ? 'נוסח תזכורת לאירוע לא התקבל בהגשה' : 'נוסח תזכורת לאירוע הוגש לאישור', ok: rec.status !== 'FAILED', review: rec.status === 'FAILED', token, ref: name, detail: rec.reason || 'על בסיס ' + baseName }).catch(() => {});
  return { ok: rec.status !== 'FAILED', rec };
}

/* Meta's answer for one record; saves and reports only when the status moved. → the record */
export async function refreshEventReminder(env, token, rec, d = {}) {
  if (!rec || !rec.id) return rec;
  const j = await graph(env, `${rec.id}?fields=name,status,rejected_reason,category`, { fetchFn: d.fetchFn });
  const st = String(j.status || '').toUpperCase();
  const was = rec.status;
  rec.checked = new Date().toISOString();
  if (st) { rec.status = st; rec.reason = st === 'REJECTED' ? String(j.rejected_reason || '') : ''; if (j.category) rec.category = String(j.category); }
  await save(env, token, rec);
  if (st && st !== was) {
    if (d.logEvent) await d.logEvent(env, { area: 'מטא', action: st === 'APPROVED' ? 'נוסח תזכורת לאירוע אושר' : `נוסח תזכורת לאירוע: ${st}`, ok: st === 'APPROVED', review: st !== 'APPROVED', token, ref: rec.name, detail: rec.reason || '' }).catch(() => {});
    if (d.notify) await d.notify(`${st === 'APPROVED' ? '✅' : '⛔'} *נוסח תזכורת לאירוע ${st === 'APPROVED' ? 'אושר' : st}* · אירוע ${String(token).slice(0, 8)} · ${rec.name}${rec.reason ? ' · ' + rec.reason : ''}${st === 'APPROVED' ? '' : '\nהתזכורת ממשיכה לצאת בנוסח הרגיל.'}`).catch(() => {});
  }
  return rec;
}

/* the cron: every PENDING record is asked about. d: { kvPrefix(env, prefix) → {<token>: raw}, logEvent?, notify?, fetchFn? } */
export async function checkEventReminders(env, d = {}) {
  if (!env.RATE || !env.WA_TOKEN_GUESTS || !d.kvPrefix) return { checked: 0 };
  const all = await d.kvPrefix(env, KEY(''));
  let checked = 0;
  for (const [token, raw] of Object.entries(all || {})) {
    const rec = parseRec(raw);
    if (!rec || rec.status !== 'PENDING' || !rec.id) continue;
    await refreshEventReminder(env, token, rec, d); checked++;
  }
  return { checked };
}

/* ── §3 route ─────────────────────────────────────────────────────────────
   POST /api/event-reminder  (admin only)
     {admin_key, token}                               → { ok, rec, base }
     {admin_key, token, action:'set', signoff, dry?}  → submits the copy to Meta (dry: the payload only, nothing is submitted)
     {admin_key, token, action:'check'}               → reads Meta's status now
     {admin_key, token, action:'drop'}                → the event goes back to the house reminder (the template stays at Meta)
   deps: { okJson, deny, isAdmin, logEvent, notify, baseFor(env, token) } */
export async function handleEventReminder(request, env, origin, deps) {
  const { okJson, deny, isAdmin } = deps;
  let b = {}; try { b = await request.json(); } catch { return deny(400, 'bad-json', origin); }
  if (!isAdmin(env, b.admin_key)) return deny(403, 'bad-admin-key', origin);
  const token = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(token)) return deny(400, 'bad-token', origin);
  let rec = await eventReminderRaw(env, token);
  const base = await deps.baseFor(env, token);
  if (b.action === 'set') {
    const out = await submitEventReminder(env, token, b.signoff, base, { logEvent: deps.logEvent, dry: b.dry === true });
    return okJson({ ok: out.ok, rec: out.rec || null, why: out.why || '', same: !!out.same, base, ...(out.dry ? { dry: true, payload: out.payload } : {}) }, origin);
  }
  if (b.action === 'check') {
    if (!rec || !rec.id) return okJson({ ok: false, why: 'no-record', base }, origin);
    rec = await refreshEventReminder(env, token, rec, { logEvent: deps.logEvent, notify: deps.notify });
    return okJson({ ok: true, rec, base, in_use: !!pickEventReminder(rec, { wave: 2, chosen: base }) }, origin);
  }
  if (b.action === 'drop') {
    if (!rec) return okJson({ ok: true, rec: null, base }, origin);
    rec.was = rec.status; rec.status = 'REPLACED'; rec.checked = new Date().toISOString();
    await save(env, token, rec);
    if (deps.logEvent) await deps.logEvent(env, { area: 'מטא', action: 'נוסח תזכורת לאירוע בוטל, חוזרים לנוסח הרגיל', ok: true, token, ref: rec.name }).catch(() => {});
    return okJson({ ok: true, rec, base }, origin);
  }
  return okJson({ ok: true, rec, base, in_use: !!pickEventReminder(rec, { wave: 2, chosen: base }) }, origin);
}
