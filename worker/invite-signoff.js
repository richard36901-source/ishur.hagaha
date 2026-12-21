/* ============================================================================
   ishur.io · invite-signoff.js · the parents' sign-off on a ברית / בריתה invitation
   (Shalev 21/12/2026)
   ----------------------------------------------------------------------------
   A ברית or בריתה is set up with one family name (the hosts read "משפחת לוי")
   and, optionally, the parents' names. When the parents are filled the
   invitation ends, after the address, with
       נשמח לראותכם,
       <the parents' names>
   A template variable cannot hold a line break, so the sign-off cannot ride in
   a parameter of the house invitation. The event gets its own invitation
   wording through the door that already exists for that: customtmpl:<token>
   (customTemplateSubmit in index.js, a static text with the event's artwork
   and the same answer buttons). Nothing new is sent and no new send path is
   added: wave 1 already uses an APPROVED customtmpl record and the house
   invitation until then.

   The record this file writes carries three more fields:
     auto    true: written by the setup step, not by a client's own wording.
             Only such a record is ever replaced or dropped from here.
     parents the names in the sign-off
     sig     the event's values that are written into the text (type, hosts,
             date, time, place). The text is static, so when one of them
             changes later the record is stale: usable() then answers null
             and the house invitation, which reads the live values, goes out.

   What a static text costs: the guest's own name is not in it (the house
   invitation opens "שלום <שם>!"; this one opens "שלום!").

   §1 pure (test/invite-signoff.test.mjs) · §2 the setup step
   ========================================================================== */

/* ── §1 pure ──────────────────────────────────────────────────────────────── */

export const FAMILY_OCCASIONS = new Set(['brit', 'brita']);
export const SIGNOFF_LEAD = 'נשמח לראותכם,';
export const CTA = 'אנא אשרו הגעה באחת התשובות למטה:';
export const MAX_AUTO = 6;   /* submissions per event; a seventh change keeps the last wording */

/* the parents' names as they go into the body: one line, 2–60 characters, no markup and no variables */
export function cleanParents(s) {
  const v = String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/[<>*_~`]/g, '').replace(/\s+/g, ' ').trim();
  if (v.length < 2 || v.length > 60 || /\{\{|\}\}/.test(v)) return '';
  return v;
}

/* "משפחת לוי" from what was typed in the family-name field ("לוי", "משפחת לוי", " משפחת  לוי ") */
export function familyHosts(name) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().replace(/^משפח[תה]\s+/, '').trim();
  return n ? 'משפחת ' + n : '';
}

const norm = v => String(v ?? '').replace(/\s+/g, ' ').trim();
/* the values the text was written with, in one comparable string */
export const sigOf = v => [v.occasion, v.hosts, v.date, v.time, v.venue].map(norm).join('|');

/* The event's values as the send engine will read them from the sheet row, from the setup form's fields
   (the same cells as sheetsdirect.js setupCells: place = "<venue> <address>", then the city). d: { heDate } */
export function valuesFromSetup(out, d = {}) {
  const s = k => norm(out && out[k]);
  const iso = s('event_date').slice(0, 10);
  return {
    occasion: s('occasion_label') || s('occasion') || 'אירוע',
    hosts: s('event_title') || s('name1') || 'בעלי השמחה',
    date: d.heDate ? d.heDate(iso) : iso,
    time: s('reception_time') || 'בשעות הערב',
    venue: [norm(s('venue_name') + ' ' + s('venue_addr')), s('venue_city')].filter(Boolean).join(', ') || 'פרטים בהמשך',
  };
}
/* the same five values from the sheet row (index.js sendWave reads exactly these) */
export function valuesFromRow(ev, d = {}) {
  const c = i => norm((ev || [])[i]);
  return { occasion: c(5) || 'אירוע', hosts: c(34) || 'בעלי השמחה', date: d.heDate ? d.heDate(c(6)) : c(6), time: c(36) || 'בשעות הערב',
    venue: [c(38), c(37)].filter(Boolean).join(', ') || 'פרטים בהמשך' };
}

/* The invitation text with the sign-off, from the body of the template this event would send anyway
   ({{1}} guest, {{2}} type, {{3}} hosts, {{4}} date, {{5}} time, {{6}} place). → text, or '' when the body
   does not have the shape this can be done to safely (then nothing is submitted and the house invitation stays). */
export function composeInvite(body, v, parents) {
  const p = cleanParents(parents);
  const src = String(body || '').replace(/\r/g, '');
  if (!p || !src || !/\{\{6\}\}/.test(src)) return '';
  /* only the six values the invitation is known to carry; anything else is a template this was not written for */
  if ((src.match(/\{\{[^}]*\}\}/g) || []).some(m => !/^\{\{[1-6]\}\}$/.test(m))) return '';
  const lines = src.split('\n');
  const at = lines.findIndex(l => l.includes('{{6}}'));
  /* the place must be the end of its own line, so "after the address" is a place between two lines */
  if (at < 0 || !/\{\{6\}\}\s*$/.test(lines[at])) return '';
  let tail = lines.slice(at + 1);
  while (tail.length && !tail[0].trim()) tail.shift();
  /* the house closing line starts "נשמח לדעת אם תגיעו…": right under "נשמח לראותכם" it reads twice, so it becomes the
     plain request (the wording Richard and Shalev approved by hand on 21/12, ishur_c_5b999f48_1) */
  if (tail.length && /^נשמח\s/.test(tail[0].trim())) tail = [CTA, ...tail.slice(1)];
  const head = lines.slice(0, at + 1);
  const joined = [...head, '', SIGNOFF_LEAD, p, ...(tail.length ? ['', ...tail] : [])].join('\n');
  const vals = { 2: v.occasion, 3: v.hosts, 4: v.date, 5: v.time, 6: v.venue };
  const text = joined
    .replace(/[ \u00a0]*\{\{1\}\}/g, '')                       /* a static text has no guest name: "שלום {{1}}!" → "שלום!" */
    .replace(/\{\{([2-6])\}\}/g, (m, i) => norm(vals[i]))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (/\{\{|\}\}/.test(text) || text.length < 20 || text.length > 1024) return '';
  return text;
}

/* What the setup step does with the event's record. prev = customtmpl:<token> as stored (or null).
   → { act: 'submit' | 'drop' | 'none', why } */
export function decide({ occasionKey, parents, text, prev, waveSent, customText }) {
  const mine = !!(prev && prev.auto);
  const live = !!(prev && (prev.status === 'PENDING' || prev.status === 'APPROVED'));
  if (waveSent) return { act: 'none', why: 'already-sent' };
  if (customText) return { act: 'none', why: 'client-wording' };              /* the client writes their own text in this same save */
  if (prev && !mine && live) return { act: 'none', why: 'client-wording' };   /* never over a wording somebody wrote and submitted */
  const wanted = FAMILY_OCCASIONS.has(String(occasionKey || '')) && !!cleanParents(parents);
  if (!wanted) return mine && live ? { act: 'drop', why: 'no-signoff' } : { act: 'none', why: 'not-asked' };
  if (!text) return { act: 'none', why: 'no-text' };
  if (mine && live && prev.text === text) return { act: 'none', why: 'same' };
  if (mine && (prev.n || 0) >= MAX_AUTO) return { act: 'none', why: 'too-many' };
  return { act: 'submit', why: '' };
}

/* The record wave 1 may use. A record this file wrote is good only while the event still has the values written
   into its text; anybody else's record is returned as it is. vals = valuesFromRow(ev). */
export function usable(rec, vals) {
  if (!rec) return null;
  if (!rec.auto) return rec;
  return rec.sig && vals && rec.sig === sigOf(vals) ? rec : null;
}

/* ── §2 the setup step ───────────────────────────────────────────────────────
   Called once the setup was written. Never throws and never fails the save.
   deps: { bodyOf(name) → the template's BODY text, baseFor() → the invitation template this event sends today,
           submit(env, token, text, ev, buttons, extra) → { ok, rec } (index.js customTemplateSubmit),
           heDate, isStaging, ev (the sheet row, may be null on a first save), logEvent? } */
export async function setupSignoff(env, token, out, parentsIn, customText, deps) {
  try {
    if (!env || !env.RATE) return { act: 'none', why: 'no-kv' };
    let prev = null; try { prev = JSON.parse((await env.RATE.get('customtmpl:' + token)) || 'null'); } catch {}
    const waveSent = !!(await env.RATE.get('wave:' + token + ':1').catch(() => null));
    const parents = cleanParents(parentsIn);
    const occasionKey = String((out && out.occasion) || '');
    const vals = valuesFromSetup(out, { heDate: deps.heDate });
    let text = '', base = '';
    if (FAMILY_OCCASIONS.has(occasionKey) && parents && !waveSent && !customText) {
      base = await deps.baseFor();
      text = composeInvite(await deps.bodyOf(base), vals, parents);
    }
    const d = decide({ occasionKey, parents, text, prev, waveSent, customText });
    if (d.act === 'drop') {
      prev.was = prev.status; prev.status = 'REPLACED'; prev.checked = new Date().toISOString();
      await env.RATE.put('customtmpl:' + token, JSON.stringify(prev), { expirationTtl: 400 * 86400 });
      if (deps.logEvent) await deps.logEvent(env, { area: 'מטא', action: 'חתימת ההורים הוסרה מההזמנה, חוזרים לנוסח הרגיל', ok: true, token, ref: prev.name }).catch(() => {});
      return d;
    }
    if (d.act !== 'submit') {
      if (d.why === 'no-text' && deps.logEvent) await deps.logEvent(env, { area: 'מטא', action: 'חתימת ההורים לא נוספה להזמנה: מבנה התבנית לא מתאים', ok: false, review: true, token, ref: base }).catch(() => {});
      return d;
    }
    const extra = { auto: true, parents, sig: sigOf(vals), base };
    /* staging never writes a template into the real WhatsApp account: the record is kept as if it were waiting */
    if (deps.isStaging) {
      const n = (prev && prev.n ? prev.n : 0) + 1;
      const rec = { n, name: `ishur_c_${token.slice(0, 8).replace(/-/g, '')}_${n}`, text, status: 'PENDING', id: '', header: 'NONE', reason: '', at: new Date().toISOString(), checked: '', staging: true, ...extra };
      await env.RATE.put('customtmpl:' + token, JSON.stringify(rec), { expirationTtl: 400 * 86400 });
      return { act: 'submit', why: 'staging-no-meta', rec };
    }
    const r = await deps.submit(env, token, text, deps.ev || null, undefined, extra);
    return { act: 'submit', why: r.ok ? '' : 'submit-failed', rec: r.rec || null };
  } catch (e) {
    return { act: 'none', why: 'error:' + String((e && e.message) || e).slice(0, 80) };
  }
}
