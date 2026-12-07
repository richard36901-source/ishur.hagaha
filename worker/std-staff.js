/* 07/12/2026 Richard: the Save the Date wording from "ניהול לקוח" (staff). POST /api/admin/std-text
   {admin_key, token, action:'get'}  → the event's own wording (if any), its template and Meta's review state, live
   {admin_key, token, action:'save', text} → a NEW template on the guests WABA (std.js stdCustomTemplateInput: the image
   header + the text + the house sender line + "הוספה ליומן"), then KV stdtmpl:<token> points at it. Until Meta approves,
   the send holds (index.js std_held) — the same path an event's own wording always takes. Nothing is sent to anyone. */
import { parseStdTmpl, stdCustomBody, stdCustomTemplateInput, stdApprovalHe, STD_SENDER_LINE, STD_IMG_TEMPLATE } from './std.js';
import { templatePayload, WABA } from './tmpl-create.js';

export const STD_TEXT_MAX = 900;   /* Meta's body limit is 1024, the house line is added after it */

/* the staff text, without a house line they may have pasted (it is always added once, at the end) */
export function cleanStdText(t) {
  let s = String(t || '').replace(/\r\n/g, '\n');
  s = s.replace(/\n*נשלח ע["״]י ishur\.io · הגיע בטעות\? השיבו ["״]טעות["״]\s*$/, '');
  return s.trim();
}
export function stdTextError(t) {
  const s = cleanStdText(t);
  if (!s) return 'empty';
  if (s.length > STD_TEXT_MAX) return 'too-long';
  if (/\{\{|\}\}/.test(s)) return 'no-variables';
  if (/\n{3,}/.test(s)) return 'too-many-blank-lines';
  return '';
}
/* next free template name for this event: ishur_std_<first 8 of the token>_<n> */
export function nextStdName(token, prev) {
  const base = 'ishur_std_' + String(token).replace(/[^0-9a-f]/g, '').slice(0, 8) + '_';
  const m = prev && String(prev).startsWith(base) ? Number(String(prev).slice(base.length)) : 0;
  return base + ((Number.isFinite(m) ? m : 0) + 1);
}

/* d = { isAdmin, kvGet, kvPut, status(name), imageUrl(token), pubId(token), headerHandle(url), createTemplate(payload), log(o), now() } */
export async function handleStdText(env, b, d) {
  if (!d.isAdmin(env, b.admin_key)) return { status: 403, error: 'bad-admin-key' };
  const tok = String(b.token || '').trim();
  if (!/^[0-9a-f-]{36}$/.test(tok)) return { status: 400, error: 'bad-token' };
  const cur = parseStdTmpl(await d.kvGet('stdtmpl:' + tok));
  const state = async (c) => { const name = c ? c.name : STD_IMG_TEMPLATE; const st = String((await d.status(name)) || '').toUpperCase();
    return { ok: true, custom: !!c, template: name, client_text: c ? c.client_text : '', body: c ? c.body : '', approval: st, approval_he: stdApprovalHe(st) || (st ? st : 'לא ידוע'), sender_line: STD_SENDER_LINE }; };
  if (b.action !== 'save') return { status: 200, body: await state(cur) };
  const err = stdTextError(b.text);
  if (err) return { status: 200, body: { ok: false, error: err } };
  const text = cleanStdText(b.text);
  if (cur && cur.client_text.trim() === text) return { status: 200, body: { ...(await state(cur)), unchanged: true } };
  const img = await d.imageUrl(tok);
  if (!img) return { status: 200, body: { ok: false, error: 'no-image' } };   /* the template's header needs the event's Save the Date image */
  const handle = await d.headerHandle(img);
  if (!handle) return { status: 200, body: { ok: false, error: 'header-upload-failed' } };
  const name = nextStdName(tok, cur && cur.name);
  const p = templatePayload(stdCustomTemplateInput({ name, clientText: text, headerHandle: handle, example: (await d.pubId(tok)) || 'sample' }));
  if (p.error) return { status: 200, body: { ok: false, error: p.error } };
  const r = await d.createTemplate(p.payload);
  await d.log({ area: 'תבניות', action: `Save the Date: נוסח חדש הוגש למטא (${name})`, ok: !!r.ok, review: !r.ok, token: tok.slice(0, 8), detail: JSON.stringify(r.meta || {}).slice(0, 300) });
  if (!r.ok) return { status: 200, body: { ok: false, error: 'meta-refused', meta: r.meta || null } };
  const rec = { name, body: stdCustomBody(text), client_text: text, at: d.now(), by: String(b.by || 'staff').slice(0, 60) };
  await d.kvPut('stdtmpl:' + tok, JSON.stringify(rec));
  return { status: 200, body: { ...(await state(rec)), approval: 'PENDING', approval_he: stdApprovalHe('PENDING'), submitted: true } };
}
export { WABA };
