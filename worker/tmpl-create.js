/* 26/11: submit one WhatsApp template to Meta for approval, from the admin (Richard: "we tried to reach you" for leads).
   POST /api/tmpl-create {admin_key, line:'noa'|'guests', name, category:'UTILITY'|'MARKETING', language:'he', body, example:[..]}
   Only creates; never sends a message. Name: lowercase a-z 0-9 _ (Meta's rule). Body variables {{1}}..{{n}} need one example each. */
export const WABA = { noa: '1060242146337688', guests: '1378764257421712' };

export function templatePayload(b) {
  const name = String(b.name || '').trim();
  if (!/^[a-z0-9_]{3,60}$/.test(name)) return { error: 'bad-name' };
  const category = String(b.category || 'UTILITY').toUpperCase();
  if (!['UTILITY', 'MARKETING'].includes(category)) return { error: 'bad-category' };
  const body = String(b.body || '').trim();
  if (!body || body.length > 1024) return { error: 'bad-body' };
  const vars = (body.match(/\{\{(\d+)\}\}/g) || []).map(x => Number(x.slice(2, -2)));
  const n = vars.length ? Math.max(...vars) : 0;
  for (let i = 1; i <= n; i++) if (!vars.includes(i)) return { error: 'bad-variables' };
  const ex = Array.isArray(b.example) ? b.example.map(String) : [];
  if (ex.length !== n) return { error: 'bad-example' };
  const comp = { type: 'BODY', text: body };
  if (n) comp.example = { body_text: [ex] };
  const components = [comp];
  /* 28/11: optional quick-reply buttons (an event's own answers, btn-map.js): up to 10, each 1–25 characters, unique */
  if (b.buttons !== undefined) {
    const bt = Array.isArray(b.buttons) ? b.buttons.map(x => String((x && x.text) != null ? x.text : x).trim()) : null;
    if (!bt || !bt.length || bt.length > 10 || bt.some(t => !t || [...t].length > 25) || new Set(bt).size !== bt.length) return { error: 'bad-buttons' };
    components.push({ type: 'BUTTONS', buttons: bt.map(text => ({ type: 'QUICK_REPLY', text })) });
  }
  /* 06/12: optional IMAGE header (the caller turns a sample image into Meta's header handle) and one URL button
     with a dynamic suffix ({{1}} at the end of the URL), e.g. the Save the Date "הוספה ליומן" button */
  if (b.header_handle) components.unshift({ type: 'HEADER', format: 'IMAGE', example: { header_handle: [String(b.header_handle)] } });
  if (b.url_button !== undefined) {
    if (b.buttons !== undefined) return { error: 'bad-buttons' };
    const u = b.url_button || {}, text = String(u.text || '').trim(), link = String(u.url || '').trim();
    if (!text || [...text].length > 25 || !/^https:\/\/[^\s]+$/.test(link) || link.length > 2000) return { error: 'bad-url-button' };
    const dyn = /\{\{1\}\}$/.test(link);
    if (/\{\{/.test(link.replace(/\{\{1\}\}$/, ''))) return { error: 'bad-url-button' };
    const btn = { type: 'URL', text, url: link };
    if (dyn) { if (!u.example) return { error: 'bad-url-button' }; btn.example = [link.replace('{{1}}', String(u.example))]; }
    components.push({ type: 'BUTTONS', buttons: [btn] });
  }
  return { payload: { name, category, language: String(b.language || 'he'), ...(b.buttons !== undefined ? { allow_category_change: false } : {}), components } };
}

export async function handleTmplCreate(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const line = b.line === 'guests' ? 'guests' : 'noa';
  const tok = line === 'guests' ? env.WA_TOKEN_GUESTS : env.WA_TOKEN;
  if (!tok) return d.deny(503, 'not-configured', origin);
  /* 06/12: a sample image for an IMAGE header (Meta needs an uploaded example) */
  if (b.header_image_url && !b.header_handle) {
    const h = d.headerHandle ? await d.headerHandle(String(b.header_image_url), tok).catch(() => null) : null;
    if (!h || h.video) return d.okJson({ ok: false, error: 'header-upload-failed' }, origin);
    b.header_handle = h.handle;
  }
  const p = templatePayload(b);
  if (p.error) return d.okJson({ ok: false, error: p.error }, origin);
  const r = await fetch(`https://graph.facebook.com/v21.0/${WABA[line]}/message_templates`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(p.payload) }).catch(() => null);
  const j = r ? await r.json().catch(() => null) : null;
  await d.logEvent(env, { area: 'תבניות', action: `תבנית הוגשה למטא: ${p.payload.name} (${line})`, ok: !!(r && r.ok), review: !(r && r.ok), detail: JSON.stringify(j || {}).slice(0, 300) }).catch(() => {});
  return d.okJson({ ok: !!(r && r.ok), status: r ? r.status : 0, meta: j }, origin);
}
