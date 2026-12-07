/* 06/12/26 Richard: "שליחת הקלטות" in the lead card. A few fixed recordings of Shir's RSVP calls, chosen by Richard,
   go to the lead on WhatsApp (the client number, 4499) as audio. The list lives in KV cfg:sample_calls
   ([{ key: 'samples/<name>.mp3', label }]); the files are mp3 in AUDIT_R2. Empty list = the button says so and sends nothing.
   Free-form messages: only inside the 24-hour window the lead opened; outside it nothing is sent. */
import { normPhone } from './lib.js';
import { sendMedia, clientPhoneId, clientToken } from './whatsapp.js';
import { windowState, GRAPH } from './inbox-send.js';
import { logEvent } from './evlog.js';
import { isStaging, isAllowedPhone } from './staging-guard.js';

export async function sampleList(env) {
  try { const l = JSON.parse((await env.RATE.get('cfg:sample_calls')) || '[]'); return Array.isArray(l) ? l.filter(x => x && /^samples\/[\w.-]+\.mp3$/.test(String(x.key || ''))) : []; } catch { return []; }
}

export async function handleLeadSamples(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  const list = await sampleList(env);
  /* 07/12: the picker plays a recording before it is ticked: the mp3 itself, only for a key on the list */
  if (b.play) {
    const s0 = list.find(x => x.key === String(b.play));
    if (!s0) return d.deny(404, 'unknown-sample', origin);
    const o = env.AUDIT_R2 ? await env.AUDIT_R2.get(s0.key).catch(() => null) : null;
    if (!o) return d.deny(404, 'missing-file', origin);
    return new Response(await o.arrayBuffer(), { status: 200, headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=600', ...(d.cors ? d.cors(origin) : {}) } });
  }
  if (!b.send) return d.okJson({ ok: true, samples: list.map(x => ({ key: x.key, label: String(x.label || '') })) }, origin);
  const phone = normPhone(String(b.phone || ''));
  if (!phone) return d.okJson({ ok: false, error: 'bad-phone' }, origin);
  if (!list.length) return d.okJson({ ok: false, error: 'no-samples' }, origin);
  /* 07/12 Richard: only the recordings ticked in the picker; each must be on the list */
  const keys = Array.isArray(b.keys) ? [...new Set(b.keys.map(String))] : [];
  if (!keys.length) return d.deny(400, 'no-selection', origin);
  const byKey = new Map(list.map(x => [x.key, x]));
  const bad = keys.filter(k => !byKey.has(k));
  if (bad.length) return d.deny(400, 'unknown-sample', origin);
  const pick = keys.map(k => byKey.get(k));
  if (isStaging(env) && !isAllowedPhone(env, phone)) return d.okJson({ ok: false, error: 'staging-blocked' }, origin);
  let conv = null; try { conv = JSON.parse((await env.RATE.get('conv:' + phone)) || 'null'); } catch {}
  const win = windowState(conv && conv.last_in_ts, Date.now());
  if (!win.open) return d.okJson({ ok: false, error: 'window-closed' }, origin);
  const token = clientToken(env), pid = clientPhoneId(env);
  if (!token || !pid || !env.AUDIT_R2) return d.okJson({ ok: false, error: 'not-configured' }, origin);
  const f = d.fetch || fetch, sent = [];
  for (const s of pick) {
    const o = await env.AUDIT_R2.get(s.key).catch(() => null);
    if (!o) { sent.push({ key: s.key, ok: false, error: 'missing-file' }); continue; }
    const up = new FormData();
    up.append('messaging_product', 'whatsapp'); up.append('type', 'audio/mpeg');
    up.append('file', new Blob([await o.arrayBuffer()], { type: 'audio/mpeg' }), s.key.split('/').pop());
    const r = await f(`${GRAPH}/${pid}/media`, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: up }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!j.id) { sent.push({ key: s.key, ok: false, error: 'upload-failed' }); continue; }
    const res = await sendMedia(env, phone, 'audio', { id: String(j.id) }, 'client', { who: String(b.who || 'כרטיס ליד') }).catch(() => null);
    sent.push({ key: s.key, ok: !!(res && res.ok), error: res && !res.ok ? String(res.error || '').slice(0, 120) : '' });
  }
  const n = sent.filter(x => x.ok).length;
  await logEvent(env, { area: 'לידים', ok: n === pick.length, phone, action: `הקלטות לדוגמה נשלחו · ${n}/${pick.length}`, detail: sent.filter(x => !x.ok).map(x => x.key + ' ' + x.error).join(' | ') }).catch(() => {});
  return d.okJson({ ok: n > 0, sent: n, total: pick.length, results: sent }, origin);
}
