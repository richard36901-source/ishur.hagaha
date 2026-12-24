/* ============================================================================
   ishur.io · teamissues.js · the team's work items (25/11/2026)
   ----------------------------------------------------------------------------
   A panel on the left of every back-office page (assets/teampanel.js) where the
   team opens a bug/issue (באג/תקלה) or a client request (בקשת לקוח) for one
   person, talks about it in a thread, and moves it along:

       open → in_progress → done (the assignee: "go check it") → closed
       closed ONLY by the person who opened it; the opener can also send it back to open.

   Who is asking = the Google user the sign-in gate put in x-ishur-user (auth.js).
   Each person sees what they opened or what is assigned to them; admin/dev may ask
   for everything ("הכל") — that is visibility only, it gives no extra rights.

   KV  teamissue:<id>  = the item {id, type, title, text, event, opener, assignee, status,
                          created_at, updated_at, comments[], history[], from_note?}
       teamissueidx    = [{id, type, title, opener, assignee, status, ev, n, updated_at, created_at}]
                          one small document (KV list() lags its own writes; never count keys).
                          The item is written first, the index second; every write answers
                          with the item and the fresh counts so the screen never re-lists.
   Team notes (teamnotes.js, Shalev's WhatsApp requests to Richard from Noa's line) are shown
   as items too (source 'whatsapp', from Shalev to Richard). The first comment or status change
   on one turns it into a real item (id 'tn…'); when that item reaches done/closed the note is
   closed in teamnotes.js as well, so the ops brain stops raising it.

   Notifications: the other side gets a Slack line and an in-app notification (notify.js,
   rule 'info'). 16/12 (Richard): a NEW task also reaches the assignee's devices as an app push and,
   when cfg:task_wa is "1", as a WhatsApp from Noa's number (task-notify.js: hours, Shabbat, the
   night queue). cfg:task_slack "0" stops the Slack line of a new task. Comments and status changes
   stay Slack + in-app only.
   Urgency (16/12): item.urgency = urgent | today | soon | week | none (default none); the index row
   carries it as `urg` when it is not none; the opener or the assignee may change it (action 'urgency').

   Route  POST /api/team   (admin key / Google session, like every admin route)
     reads  {op:'me'|'list'|'get'|'events', all?, id?}
     writes {action:'create'|'comment'|'status'|'urgency'|'roles'|'attach'|'file-delete', ...}
   26/11 files (teamfiles.js): comment {files:[keys]} (text may then be empty), attach {id, files} (the opener,
   onto the opening message, right after create), file-delete {id, key} (the uploader or an admin; logged).
   ========================================================================== */
import { normEmail, getUser, hiddenTabs } from './auth.js';
import { rolesOf, isLead, pagesFor, teamList, planRoles, setRoles, PAGE_OF, ROLES, ROLE_HE, cleanRoles } from './roles.js';
import { listNotes, closeNote, noteRuns, runIsTask } from './teamnotes.js';
import { resolveFiles, filesOf, deleteError } from './teamfiles.js';
import { URGENCIES, URGENCY_HE, urgencyOf, byUrgency, announceTask, drainTaskQueue } from './task-notify.js';   /* 16/12 urgency + the new-task push / WhatsApp */
export { URGENCIES, URGENCY_HE, urgencyOf, byUrgency };
import { taskAssigned } from './staff-feed.js';   /* 06/12 the in-page alert: a task that was given to me */

export const TYPES = { issue: 'באג / תקלה', request: 'בקשת לקוח' };
export const STATUSES = ['open', 'in_progress', 'done', 'closed'];
export const STATUS_HE = { open: 'פתוח', in_progress: 'בטיפול', done: 'בוצע · לבדיקה', closed: 'סגור' };
export const TEAMNOTE_FROM = 'shalevdrix3@gmail.com';
export const TEAMNOTE_TO = 'richardtomskiy@gmail.com';
const IDX = 'teamissueidx';
const KEY = id => 'teamissue:' + id;
const ID_RE = /^(ti[a-z0-9]{8,20}|tn\d{13}[A-Za-z0-9]{1,16})$/;
const NOTE_RE = /^teamnote:\d{13}:[A-Za-z0-9]+$/;
const MAX_IDX = 400, MAX_COMMENTS = 200, CLOSED_TTL = 400 * 86400;
const clean = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').replace(/\r/g, '').trim().slice(0, n);
const pj = v => { try { return JSON.parse(v); } catch { return null; } };

/* ── pure: the flow ─────────────────────────────────────────────────────── */
/* who may move `item` to `to`. → '' when allowed, else the reason */
export function moveError(item, who, to, roles) {
  if (!item) return 'no-item';
  if (!STATUSES.includes(to)) return 'bad-status';
  const from = item.status, me = normEmail(who);
  if (from === to) return 'same-status';
  const assignee = me && me === item.assignee, opener = me && me === item.opener;
  /* an admin may close anything, anytime (Richard 28/11) — logged in history as admin_close */
  if (to === 'closed') return opener || (from !== 'closed' && cleanRoles(roles).includes('admin')) ? '' : 'opener-only';
  if (to === 'open') {
    if (opener && (from === 'done' || from === 'closed' || from === 'in_progress')) return '';
    if (assignee && from === 'in_progress') return '';   /* the assignee can put back what they picked up */
    return opener || assignee ? 'bad-move' : 'not-yours';
  }
  if (to === 'in_progress') return assignee && from === 'open' ? '' : assignee ? 'bad-move' : 'assignee-only';
  if (to === 'done') return assignee && (from === 'open' || from === 'in_progress') ? '' : assignee ? 'bad-move' : 'assignee-only';
  return 'bad-move';
}
export function canView(item, who, roles, all = false) {
  const me = normEmail(who);
  if (!item || !me) return false;
  if (item.opener === me || item.assignee === me) return true;
  return !!all && isLead(roles);
}
export const canComment = (item, who, roles) => canView(item, who, roles, true);
/* the badge: what waits for me (assigned and not finished) + what waits for my check (I opened, it is done) */
export function countsFor(rows, who) {
  const me = normEmail(who); const c = { opened: 0, assigned: 0, to_me: 0, review: 0, badge: 0 };
  for (const r of rows || []) {
    if (r.opener === me && r.status !== 'closed') c.opened++;
    if (r.assignee === me && r.status !== 'closed') c.assigned++;
    if (r.assignee === me && (r.status === 'open' || r.status === 'in_progress')) c.to_me++;
    if (r.opener === me && r.status === 'done' && r.assignee !== me) c.review++;
  }
  c.badge = c.to_me + c.review;
  return c;
}
export const summaryOf = it => ({ id: it.id, type: it.type, title: it.title, opener: it.opener, assignee: it.assignee, status: it.status,
  ev: it.event ? it.event.name || '' : '', n: (it.comments || []).length, created_at: it.created_at, updated_at: it.updated_at,
  source: it.source || '', from_note: it.from_note || '', ...(it.archived ? { arch: 1 } : {}), ...(urgencyOf(it.urgency) !== 'none' ? { urg: it.urgency } : {}) });
/* the list order (the panel sorts the same way): urgency, then open → in progress → done → closed, then the newest change */
const ST_RANK = { open: 0, in_progress: 1, done: 2, closed: 3 };
export const listOrder = (a, b) => byUrgency(a, b) || ((ST_RANK[a.status] || 0) - (ST_RANK[b.status] || 0)) || String(b.updated_at).localeCompare(String(a.updated_at));
/* the opener or the assignee may change the urgency of a task that is not closed. → '' when allowed, else the reason */
export function urgencyError(item, who, to) {
  if (!item) return 'no-item';
  if (!URGENCIES.includes(to)) return 'bad-urgency';
  const me = normEmail(who);
  if (!me || (me !== item.opener && me !== item.assignee)) return 'not-yours';
  if (item.status === 'closed') return 'closed';
  return urgencyOf(item.urgency) === to ? 'same-urgency' : '';
}
export function newId(now = Date.now()) { return 'ti' + now.toString(36) + [...crypto.getRandomValues(new Uint8Array(4))].map(b => (b % 36).toString(36)).join(''); }
export const noteIssueId = key => 'tn' + String(key).split(':')[1] + String(key).split(':')[2];
/* a team note as an item (read-only until someone acts on it) */
export function noteAsItem(n) {
  const text = clean(n.text, 1200);
  /* 06/12: a run of messages → one item; its title is the first message that is not a fragment (or a merge title) */
  const lines = text.split('\n').filter(Boolean);
  const head = n.title || lines.find(l => l.trim().split(/\s+/).length >= 3) || lines[0] || 'בקשה מהוואטסאפ';
  return { id: noteIssueId(n.key), type: 'request', title: head.slice(0, 80), text, event: null, ...(n.keys && n.keys.length > 1 ? { from_notes: n.keys } : {}),
    opener: TEAMNOTE_FROM, assignee: TEAMNOTE_TO, status: n.status === 'done' ? 'closed' : 'open', created_at: n.at || new Date(n.ts).toISOString(),
    updated_at: n.done_at || n.at || new Date(n.ts).toISOString(), comments: n.result ? [{ by: TEAMNOTE_TO, at: n.done_at || n.at, text: n.result }] : [],
    history: [], source: 'whatsapp', from_note: n.key, readonly: true };
}

/* ── KV ─────────────────────────────────────────────────────────────────── */
export async function readIndex(env) { const v = pj(await env.RATE.get(IDX).catch(() => null)); return Array.isArray(v) ? v : []; }
async function writeIndex(env, rows) {
  let out = rows.slice().sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  if (out.length > MAX_IDX) { const keep = out.filter(r => r.status !== 'closed'); out = [...keep, ...out.filter(r => r.status === 'closed')].slice(0, MAX_IDX); }
  await env.RATE.put(IDX, JSON.stringify(out));
  return out;
}
export async function getItem(env, id) { return ID_RE.test(String(id || '')) ? pj(await env.RATE.get(KEY(id)).catch(() => null)) : null; }
async function saveItem(env, it) {
  await env.RATE.put(KEY(it.id), JSON.stringify(it), it.status === 'closed' ? { expirationTtl: CLOSED_TTL } : undefined);
  const rows = (await readIndex(env)).filter(r => r.id !== it.id);
  rows.push(summaryOf(it));
  return writeIndex(env, rows);
}
/* an item by id, or a WhatsApp note's item made up on the spot (not saved) — what an upload is checked against */
export async function loadItem(env, id, now = Date.now()) {
  const it = await getItem(env, id);
  if (it || !/^tn/.test(String(id || ''))) return it;
  return adopt(env, String(id), now);
}
/* the notes from the last 30 days that have not become items yet */
/* 23/12 (Richard): WhatsApp notes are NOT pulled into the task list any more ("רק מה שנפתח בתוך המערכת").
   cfg:team_wa_notes "1" brings them back. A note that already became a real item (id tn…) stays an item. */
async function noteItems(env, rows, now) {
  if (!env || !env.RATE || (await env.RATE.get('cfg:team_wa_notes').catch(() => null)) !== '1') return [];
  const have = new Set(rows.map(r => r.id));
  const notes = await listNotes(env, { days: 30, now }).catch(() => []);
  return noteRuns(notes).filter(runIsTask).map(noteAsItem).filter(it => !have.has(it.id));
}
/* a note's item, made real (first comment / status change). The note itself is not changed here. */
async function adopt(env, id, now) {
  const notes = await listNotes(env, { days: 30, now }).catch(() => []);
  const n = noteRuns(notes).find(x => noteIssueId(x.key) === id);
  if (!n) return null;
  const it = noteAsItem(n); delete it.readonly;
  it.history = [{ at: new Date(now).toISOString(), by: TEAMNOTE_FROM, from: '', to: it.status, note: 'נפתח בוואטסאפ' }];
  return it;
}

/* ── notifications (Slack + in-app; a new task also goes through task-notify.js) ──────────────────────── */
const letters = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => String.fromCharCode(97 + (b % 26))).join('');
export function noticeText(kind, it, actorName, targetName, extra = '') {
  const what = { create: (it.type === 'request' ? 'בקשת לקוח חדשה' : 'באג חדש'), comment: 'תגובה חדשה', status: 'סטטוס: ' + (STATUS_HE[it.status] || it.status) }[kind] || 'עדכון';
  const lines = [`*צוות · ${what}* · ${clean(it.title, 80)}`, '', `מאת ${actorName} אל ${targetName}${it.event && it.event.name ? ' · ' + clean(it.event.name, 60) : ''}`];
  if (extra) lines.push('', '> ' + clean(extra, 300).replace(/\n/g, '\n> '));
  lines.push('', 'לפתוח: https://ishur.io/next/admin.html#team=' + it.id);
  return lines.join('\n');
}
async function notify(env, d, kind, it, actor, extra) {
  const target = actor === it.opener ? it.assignee : it.opener;
  if (!target || target === actor) return { sent: false };
  const [an, tn] = await Promise.all([nameOf(env, actor), nameOf(env, target)]);
  const text = noticeText(kind, it, an, tn, extra);
  const out = { sent: true, to: target, slack: false, app: false };
  /* 16/12: cfg:task_slack "0" stops the Slack line of a NEW task only (default on) */
  const slackOn = kind !== 'create' || (await env.RATE.get('cfg:task_slack').catch(() => null)) !== '0';
  if (slackOn && d && typeof d.slackSend === 'function') { try { await d.slackSend(env, text, { oneoff: true, important: true, key: 'teamissue:' + it.id + ':' + letters(6) }); out.slack = true; } catch {} }
  try {
    const nf = d && d.notifyEvent ? d.notifyEvent : (await import('./notify.js')).notifyEvent;
    const n = await nf(env, null, 'info', { title_he: `${text.split('\n')[0].replace(/[*]/g, '').split(' · ').slice(0, 2).join(' · ')} · מאת ${an} אל ${tn}`, body_he: clean(it.title, 120), entity: 'teamissue:' + it.id, deep_link: '#/overview' });
    out.app = !!n;
  } catch {}
  return out;
}
/* the task as one text for Claude: what, for whom, the whole thread, and every file as a link the team can open */
export async function claudeBrief(env, it) {
  const fileLine = f => f && f.key && !f.deleted ? `  - ${clean(f.name, 120)} (${f.kind || 'file'}): https://go.ishur.io/api/team-file?k=${encodeURIComponent(f.key)}` : '';
  const L = [`# משימת צוות ${it.id}: ${clean(it.title, 200)}`, `סוג: ${TYPES[it.type] || it.type} · סטטוס: ${STATUS_HE[it.status] || it.status}`,
    `פתח/ה: ${await nameOf(env, it.opener)} · אחראי/ת: ${await nameOf(env, it.assignee)} · נפתח: ${it.created_at || ''}`];
  if (it.event && it.event.name) L.push(`לקוח/אירוע: ${clean(it.event.name, 120)}${it.event.date ? ' · ' + it.event.date : ''}${it.event.t8 ? ' · token ' + it.event.t8 + '…' : ''}`);
  if (it.text) L.push('', 'תיאור:', clean(it.text, 4000));
  for (const f of it.files || []) { const x = fileLine(f); if (x) L.push(x); }
  for (const c of it.comments || []) {
    L.push('', `— ${await nameOf(env, c.by)} · ${c.at}:`, c.text ? clean(c.text, 2000) : '');
    for (const f of c.files || []) { const x = fileLine(f); if (x) L.push(x); }
  }
  L.push('', `פתיחה בלוח: https://ishur.io/next/admin.html#team=${it.id}`);
  return L.filter(x => x !== undefined).join('\n');
}
async function nameOf(env, email) {
  const u = await getUser(env, email).catch(() => null);
  if (u && u.name) return clean(u.name, 40);
  return { [TEAMNOTE_FROM]: 'שלו', [TEAMNOTE_TO]: 'ריצארד' }[email] || String(email || '').split('@')[0];
}

/* ── the route ──────────────────────────────────────────────────────────── */
export async function handleTeam(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!b || typeof b !== 'object' || !d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  if (!env.RATE) return d.deny(503, 'kv-not-bound', origin);
  const who = normEmail(request.headers.get('x-ishur-user') || '');
  /* reads come as {op}, writes as {action} — the sign-in gate logs a POST with `action` and the admin home batch only takes reads,
     so a write named in `op` (or a read named in `action`) is refused rather than slipping past the action log */
  const READS = ['me', 'list', 'get', 'events'], WRITES = ['create', 'comment', 'status', 'status-many', 'urgency', 'roles', 'attach', 'file-delete', 'to-claude', 'archive'];
  const op = b.action !== undefined ? String(b.action) : String(b.op || 'me');
  if (b.action !== undefined ? !WRITES.includes(op) : !READS.includes(op)) return d.deny(400, 'bad-op', origin);
  const now = d.now ? d.now() : Date.now();
  /* the shared key or an old phone-code session carries no person: the menu hides nothing, the panel stays off */
  if (!who) return op === 'me' ? d.okJson({ ok: true, me: null }, origin) : d.deny(401, 'sign-in-required', origin);
  const roles = await rolesOf(env, who);
  const lead = isLead(roles);
  const all = !!b.all && lead;
  const visible = rows => rows.filter(r => canView(r, who, roles, all));
  const reply = (extra = {}, rows = null) => d.okJson({ ok: true, ...extra, ...(rows ? { counts: countsFor(rows, who) } : {}) }, origin);

  if (op === 'me' || op === 'list') {
    const rows = await readIndex(env);
    const merged = [...rows, ...(await noteItems(env, rows, now)).map(summaryOf).map(s => ({ ...s, readonly: true }))];
    const items = visible(merged).filter(r => r.status !== 'closed' || r.arch || now - Date.parse(r.updated_at || 0) < 30 * 86400e3);
    if (op === 'list') return reply({ items, all }, merged);
    const user = await getUser(env, who).catch(() => null);
    return reply({ me: { email: who, name: await nameOf(env, who), roles, lead }, pages: pagesFor(roles, user), page_of: PAGE_OF, hide: hiddenTabs(user),
      roles_all: ROLES.map(r => ({ id: r, he: ROLE_HE[r] })), team: await teamList(env), types: TYPES, status_he: STATUS_HE, urgency_he: URGENCY_HE, items, all }, merged);
  }
  if (op === 'events') {
    const evs = d.listEvents ? await d.listEvents(env).catch(() => []) : [];
    const leads = d.listLeads ? await d.listLeads(env).catch(() => []) : [];
    return reply({ events: evs.slice(0, 400), leads });
  }
  if (op === 'get') {
    let it = await getItem(env, b.id);
    if (!it && /^tn/.test(String(b.id || ''))) { const n = await adopt(env, String(b.id), now); if (n) it = { ...n, readonly: true }; }
    if (!it || !canView(it, who, roles, true)) return d.deny(404, 'no-item', origin);
    return reply({ item: it });
  }
  if (op === 'create') {
    const type = TYPES[b.type] ? b.type : '';
    const title = clean(b.title, 120), text = clean(b.text, 2000), assignee = normEmail(b.assignee);
    if (!type || title.length < 2 || !assignee) return d.okJson({ ok: false, error: 'bad-input' }, origin);
    const team = await teamList(env);
    if (!team.some(t => t.email === assignee)) return d.okJson({ ok: false, error: 'unknown-assignee' }, origin);
    const urgency = b.urgency == null || b.urgency === '' ? 'none' : String(b.urgency);
    if (!URGENCIES.includes(urgency)) return d.okJson({ ok: false, error: 'bad-urgency' }, origin);
    const ev = b.event && typeof b.event === 'object' ? { t8: clean(b.event.t8, 8).replace(/[^A-Za-z0-9]/g, ''), name: clean(b.event.name, 80), date: clean(b.event.date, 20) } : null;
    const at = new Date(now).toISOString();
    const it = { id: newId(now), type, title, text, event: ev && (ev.t8 || ev.name) ? ev : null, opener: who, assignee, status: 'open', urgency,
      created_at: at, updated_at: at, comments: [], history: [{ at, by: who, from: '', to: 'open' }] };
    const rows = await saveItem(env, it);
    const sent = await notify(env, d, 'create', it, who, text);
    await taskAssigned(env, it, { now }).catch(() => {});
    const told = await announceTask(env, it, d, now);   /* 16/12 app push (+ WhatsApp when cfg:task_wa is "1") */
    return reply({ item: it, notified: { ...sent, task: told } }, rows);
  }
  /* 16/12 Richard: the urgency of a task can be changed later, by whoever opened it or whoever it is given to. No notification. */
  if (op === 'urgency') {
    const id = String(b.id || ''), to = String(b.urgency || '');
    let it = await getItem(env, id);
    if (!it && /^tn/.test(id)) it = await adopt(env, id, now);
    if (!it || !canView(it, who, roles, true)) return d.deny(404, 'no-item', origin);
    const err = urgencyError(it, who, to);
    if (err) return d.okJson({ ok: false, error: err, item: it }, origin);
    const at = new Date(now).toISOString(), was = urgencyOf(it.urgency);
    it.history = [...(it.history || []), { at, by: who, from: it.status, to: it.status, urg: to, note: `דחיפות: ${URGENCY_HE[was]} ← ${URGENCY_HE[to]}` }].slice(-100);
    it.urgency = to; it.updated_at = at;
    const rows = await saveItem(env, it);
    return reply({ item: it }, rows);
  }
  /* 26/11 Richard: "work on it in Claude" — the whole task (client, thread, files) is queued for the Claude chat,
     which reads claudeq:<ts>:<id> on every message he writes there (ops-scripts/claude-queue.mjs via a prompt hook). */
  if (op === 'to-claude') {
    const id = String(b.id || '');
    let it = await getItem(env, id);
    if (!it && /^tn/.test(id)) it = await adopt(env, id, now);
    if (!it || !canView(it, who, roles, true)) return d.deny(404, 'no-item', origin);
    const at = new Date(now).toISOString();
    const brief = await claudeBrief(env, it);
    await env.RATE.put(`claudeq:${now}:${it.id}`, JSON.stringify({ id: it.id, by: who, at, brief }), { expirationTtl: 30 * 86400 });
    it.history = [...(it.history || []), { at, by: who, from: it.status, to: it.status, file: 'claude', note: 'נשלח לעבודה ב-Claude' }].slice(-100);
    it.updated_at = at;
    const rows = await saveItem(env, it);
    return reply({ item: it, brief }, rows);
  }
  if (op === 'attach' || op === 'file-delete') {
    const id = String(b.id || '');
    let it = await getItem(env, id);
    if (!it && /^tn/.test(id) && op === 'attach') it = await adopt(env, id, now);
    if (!it || !canView(it, who, roles, true)) return d.deny(404, 'no-item', origin);
    const at = new Date(now).toISOString();
    if (op === 'attach') {
      if (normEmail(it.opener) !== who) return d.deny(403, 'opener-only', origin);
      const r = await resolveFiles(env, it, who, b.files);
      if (r.error) return d.okJson({ ok: false, error: r.error }, origin);
      if (!r.files.length) return d.okJson({ ok: false, error: 'empty' }, origin);
      it.files = [...(it.files || []), ...r.files];
    } else {
      const hit = filesOf(it).find(x => x.f.key && x.f.key === String(b.key || ''));
      const err = deleteError(hit && hit.f, who, roles);
      if (err) return d.okJson({ ok: false, error: err }, origin);
      const f = hit.f;
      if (env.AUDIT_R2) await env.AUDIT_R2.delete(f.key).catch(() => {});
      hit.list[hit.i] = { key: '', name: f.name, kind: f.kind, size: 0, by: f.by, at: f.at, deleted: true, del_by: who, del_at: at };
      it.history = [...(it.history || []), { at, by: who, from: it.status, to: it.status, file: 'deleted', note: 'קובץ נמחק: ' + clean(f.name, 100) }].slice(-100);
      if (d.logEvent) await d.logEvent(env, { area: 'צוות', action: 'קובץ נמחק ממשימה', ok: true, detail: `${it.id} · ${clean(f.name, 100)} · הועלה ע"י ${f.by} · נמחק ע"י ${who}` }).catch(() => {});
    }
    it.updated_at = at;
    const rows = await saveItem(env, it);
    return reply({ item: it }, rows);
  }
  if (op === 'comment' || op === 'status') {
    const id = String(b.id || '');
    let it = await getItem(env, id);
    if (!it && /^tn/.test(id)) it = await adopt(env, id, now);
    if (!it || !canView(it, who, roles, true)) return d.deny(404, 'no-item', origin);
    const at = new Date(now).toISOString();
    let extra = '';
    if (op === 'comment') {
      const text = clean(b.text, 2000);
      if (!canComment(it, who, roles)) return d.deny(403, 'not-yours', origin);
      const r = await resolveFiles(env, it, who, b.files);
      if (r.error) return d.okJson({ ok: false, error: r.error }, origin);
      if (!text && !r.files.length) return d.okJson({ ok: false, error: 'empty' }, origin);
      it.comments = [...(it.comments || []), { by: who, at, text, ...(r.files.length ? { files: r.files } : {}) }].slice(-MAX_COMMENTS);
      extra = [text, r.files.length ? `${r.files.length === 1 ? 'קובץ מצורף: ' + clean(r.files[0].name, 80) : r.files.length + ' קבצים מצורפים'}` : ''].filter(Boolean).join('\n');
    } else {
      const to = String(b.to || ''); const err = moveError(it, who, to, roles);
      if (err) return d.okJson({ ok: false, error: err, item: it }, origin);
      const rf = await resolveFiles(env, it, who, b.files);
      if (rf.error) return d.okJson({ ok: false, error: rf.error }, origin);
      const forced = to === 'closed' && normEmail(it.opener) !== who;
      it.history = [...(it.history || []), { at, by: who, from: it.status, to, ...(forced ? { admin_close: true } : {}) }].slice(-100);
      it.status = to;
      const t = clean(b.text, 2000);
      if (t || rf.files.length) { it.comments = [...(it.comments || []), { by: who, at, text: t, ...(rf.files.length ? { files: rf.files } : {}) }].slice(-MAX_COMMENTS); extra = t || `${rf.files.length} קבצים מצורפים`; }
      if (it.from_note && (to === 'done' || to === 'closed')) for (const k of (it.from_notes || [it.from_note])) if (NOTE_RE.test(k)) await closeNote(env, k, 'בוצע בפאנל הצוות').catch(() => false);
    }
    it.updated_at = at;
    const rows = await saveItem(env, it);
    const sent = await notify(env, d, op, it, who, extra);
    return reply({ item: it, notified: sent }, rows);
  }
  /* 06/12 Richard ("סגירה במקביל של כמה משימות"): one call moves many items; the undo sends back each item's old status */
  if (op === 'status-many') {
    const moves = (Array.isArray(b.moves) ? b.moves : []).slice(0, 100).map(m => ({ id: String((m && m.id) || ''), to: String((m && m.to) || ''), undo: !!(m && m.undo) }));
    if (!moves.length) return d.okJson({ ok: false, error: 'empty' }, origin);
    const at = new Date(now).toISOString(), done = [], failed = [];
    for (const m of moves) {
      let it = await getItem(env, m.id);
      if (!it && /^tn/.test(m.id)) it = await adopt(env, m.id, now);
      if (!it || !canView(it, who, roles, true)) { failed.push({ id: m.id, error: 'no-item' }); continue; }
      /* the undo of this person's own batch move (10 minutes) goes back whatever the usual move rules say */
      const lastH = (it.history || [])[(it.history || []).length - 1];
      const undoOk = m.undo && lastH && lastH.batch && lastH.by === who && lastH.from === m.to && lastH.to === it.status && now - Date.parse(lastH.at) < 600e3;
      const err = undoOk ? '' : moveError(it, who, m.to, roles);
      if (err) { failed.push({ id: m.id, error: err }); continue; }
      const from = it.status;
      it.history = [...(it.history || []), { at, by: who, from, to: m.to, ...(undoOk ? { undo: true } : { batch: true }), ...(m.to === 'closed' && normEmail(it.opener) !== who ? { admin_close: true } : {}) }].slice(-100);
      it.status = m.to; it.updated_at = at;
      if (it.from_note && (m.to === 'done' || m.to === 'closed')) for (const k of (it.from_notes || [it.from_note])) if (NOTE_RE.test(k)) await closeNote(env, k, 'נסגר בסגירה מרובה').catch(() => false);
      await saveItem(env, it);
      done.push({ id: it.id, from, to: m.to });
      /* 15/12 Richard: the other side hears about a task closed in a batch too (not about its undo) */
      if (!undoOk) await notify(env, d, 'status', it, who, '').catch(() => {});
    }
    if (d.logEvent) await d.logEvent(env, { area: 'צוות', action: `סגירה מרובה: ${done.length} משימות`, ok: !failed.length, detail: done.map(x => x.id + ':' + x.from + '→' + x.to).join(' ').slice(0, 400) }).catch(() => {});
    const rows = await readIndex(env);
    return reply({ done, failed }, [...rows, ...(await noteItems(env, rows, now)).map(summaryOf)]);
  }
  /* 15/12 (Richard): a closed task goes to the archive, by hand (many at once) or every Sunday morning (archiveClosed) */
  if (op === 'archive') {
    const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 200).map(x => String(x || '')), on = b.on !== false, done = [], failed = [];
    if (!ids.length) return d.okJson({ ok: false, error: 'empty' }, origin);
    for (const id of ids) {
      const it = await getItem(env, id);
      if (!it || !canView(it, who, roles, true)) { failed.push({ id, error: 'no-item' }); continue; }
      if (it.status !== 'closed') { failed.push({ id, error: 'not-closed' }); continue; }
      if (!!it.archived !== on) { it.archived = on; it.history = [...(it.history || []), { at: new Date(now).toISOString(), by: who, from: 'closed', to: 'closed', note: on ? 'הועבר לארכיון' : 'הוחזר מהארכיון' }].slice(-100); await saveItem(env, it); }
      done.push(id);
    }
    return reply({ done, failed }, await readIndex(env));
  }
  if (op === 'roles') {
    const plan = planRoles(who, roles, b.email, b.roles);
    if (!plan.ok) return d.okJson({ ok: false, error: plan.error }, origin);
    await setRoles(env, who, plan.email, plan.roles);
    return reply({ email: plan.email, roles: cleanRoles(plan.roles), team: (await teamList(env)).map(t => (t.email === plan.email ? { ...t, roles: plan.roles } : t)) });
  }
  return d.deny(400, 'bad-op', origin);
}

/* ── 07/12/2026 Richard: a paid client saved by someone who is not a manager → one task "להפיק חשבונית" for Richard.
   invtask:<token> = the item id (exactly one per client; never counted by listing keys). The task closes itself when
   the invoice is made (every place that writes invoice:<token> calls closeInvoiceTask). ── */
export const INVOICE_TASK_TO = TEAMNOTE_TO;
const METHOD_HE = { bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן', transfer: 'העברה' };
export async function openInvoiceTask(env, { token, name, total, method, by }, now = Date.now(), deps = null) {
  if (!env || !env.RATE || !/^[0-9a-f-]{36}$/.test(String(token || ''))) return null;
  const had = await env.RATE.get('invtask:' + token).catch(() => null);
  if (had) return { id: had, existed: true };
  const at = new Date(now).toISOString(), m = METHOD_HE[method] || String(method || '');
  const it = { id: newId(now), type: 'request', title: clean(`להפיק חשבונית · ${name} · ₪${total} · ${m}`, 120),
    text: clean(`לקוח נפתח ידנית ושולם: ${name}\nסכום: ₪${total}\nאמצעי תשלום: ${m}\nבטבלת הלקוחות: https://ishur.io/next/clients.html?t=${token}`, 2000),
    event: { t8: String(token).slice(0, 8), name: clean(name, 80), date: '' }, opener: normEmail(by) || INVOICE_TASK_TO, assignee: INVOICE_TASK_TO, status: 'open',
    created_at: at, updated_at: at, comments: [], history: [{ at, by: normEmail(by) || 'system', from: '', to: 'open' }], source: 'invoice', invoice_token: token };
  await env.RATE.put('invtask:' + token, it.id, { expirationTtl: 400 * 86400 });
  await saveItem(env, it);
  await taskAssigned(env, it, { now }).catch(() => {});
  if (deps) await announceTask(env, it, deps, now);   /* 16/12: the same push / WhatsApp as a task opened by hand */
  return { id: it.id, existed: false, item: it };
}
/* 24/12 the call centre (cc-inbound.js): a task the system opens for one person (a voicemail, a missed call). `key` makes it
   idempotent (systask:<key>); an assignee who is not on the team falls back to the invoice-task person. */
export async function openSystemTask(env, { title, text, assignee, source = 'system', key = '' }, now = Date.now(), deps = null) {
  if (!env || !env.RATE) return null;
  const k = key ? 'systask:' + String(key).slice(0, 120) : '';
  const had = k ? await env.RATE.get(k).catch(() => null) : null;
  if (had) return { id: had, existed: true };
  const at = new Date(now).toISOString(), to = normEmail(assignee) || INVOICE_TASK_TO;
  const it = { id: newId(now), type: 'request', title: clean(title, 120), text: clean(text, 2000), event: { t8: '', name: '', date: '' }, opener: to, assignee: to, status: 'open',
    created_at: at, updated_at: at, comments: [], history: [{ at, by: 'system', from: '', to: 'open' }], source: clean(source, 30) };
  if (k) await env.RATE.put(k, it.id, { expirationTtl: 60 * 86400 });
  await saveItem(env, it);
  await taskAssigned(env, it, { now }).catch(() => {});
  if (deps) await announceTask(env, it, deps, now).catch(() => {});
  return { id: it.id, existed: false, item: it };
}
export async function closeInvoiceTask(env, token, now = Date.now()) {
  if (!env || !env.RATE) return false;
  const id = await env.RATE.get('invtask:' + token).catch(() => null);
  if (!id) return false;
  const it = await getItem(env, id);
  if (!it || it.status === 'closed') return false;
  const at = new Date(now).toISOString();
  it.history = [...(it.history || []), { at, by: 'system', from: it.status, to: 'closed', note: 'החשבונית הופקה · נסגר אוטומטית' }].slice(-100);
  it.status = 'closed'; it.updated_at = at;
  await saveItem(env, it);
  return true;
}


/* every Sunday morning: each closed task that is not in the archive yet moves there (the cron calls this once a week) */
export async function archiveClosed(env, now = Date.now()) {
  const rows = (await readIndex(env)).filter(r => r.status === 'closed' && !r.arch);
  let n = 0;
  for (const r of rows) {
    const it = await getItem(env, r.id);
    if (!it || it.status !== 'closed' || it.archived) continue;
    it.archived = true; it.history = [...(it.history || []), { at: new Date(now).toISOString(), by: 'system', from: 'closed', to: 'closed', note: 'הועבר לארכיון · ראשון בבוקר' }].slice(-100);
    await saveItem(env, it); n++;
  }
  return n;
}

/* 16/12 the cron tick (index.js, every 10 minutes): new-task notices that waited for the morning or for the end of Shabbat */
export const drainTaskNotices = (env, d = {}, now = Date.now()) => drainTaskQueue(env, { ...d, getItem }, now);
