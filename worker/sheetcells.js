/* ============================================================================
   ishur.io · sheetcells.js · the daily "how full is the workbook" check (31/12/2026)
   ----------------------------------------------------------------------------
   The outage of 30–31/12: the main Google workbook reached Google's limit of
   20,000,000 cells ("Up to 20 million cells", support.google.com/drive/answer/37603,
   read 31/12/2026). At the limit Google refuses every append, so guest files,
   logs and answers stop saving. Nothing warned before it happened.

   Google counts the GRID of every tab: rows × columns, empty cells included.
   One cheap read gives exactly that for all tabs:
     GET spreadsheets/<id>?fields=sheets.properties(title,gridProperties(rowCount,columnCount))
   It needs no cell data and works with the read-only token the snapshot read
   already holds (gsheets.js accessToken). On 31/12/2026 the workbook stood at
   2,979,980 cells in 17 tabs (14.9%).

   checkSheetCells(env, deps) — once a day (the 04:00 UTC heartbeat cron):
     · over 85% of the limit → alert(), key `sheet_cells`, P0. The Slack gate
       posts when the condition opens and again on each band up (90, 95, 98),
       never every day.
     · back under 85% → the alert is closed (slackResolve), once.
     · the read fails (Google down, token refused) → a quiet technical alert
       (`sheet_cells_check`, the tech lane), never the P0.
     · no GOOGLE_SA → nothing (staging).
   KV: `sheetcells:last` {day, at, total, pct, tabs:[top 5], alerted} — one get
   and one put a day. The day inside it is the once-a-day guard.
   ========================================================================== */
import { parseSa, accessToken, PROD_SHEET_ID } from './gsheets.js';

export const CELL_LIMIT = 20000000;
export const ALERT_AT = 0.85;
export const BANDS = [85, 90, 95, 98];
export const LAST_KEY = 'sheetcells:last';
export const ALERT_KEY = 'sheet_cells';
export const CHECK_FAIL_KEY = 'sheet_cells_check';

const ilDay = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(now));
const fmt = n => Number(n).toLocaleString('en-US');

/* Google's answer → {total, tabs:[{title, rows, cols, cells}] biggest first}. null when it is not a list of tabs with grids. */
export function gridTotals(body) {
  const sheets = body && Array.isArray(body.sheets) ? body.sheets : null;
  if (!sheets || !sheets.length) return null;
  const tabs = [];
  for (const s of sheets) {
    const p = s && s.properties; const g = p && p.gridProperties;
    if (!g) continue;   /* a chart-only tab has no grid and holds no cells */
    const rows = Number(g.rowCount), cols = Number(g.columnCount);
    if (!Number.isFinite(rows) || !Number.isFinite(cols) || rows < 0 || cols < 0) return null;
    tabs.push({ title: String(p.title || ''), rows, cols, cells: rows * cols });
  }
  if (!tabs.length) return null;
  tabs.sort((a, b) => b.cells - a.cells);
  return { total: tabs.reduce((n, t) => n + t.cells, 0), tabs };
}

/* the read. null = not configured or Google did not answer. */
export async function readGrid(env, fetcher = fetch) {
  const sa = parseSa(env);
  if (!sa) return null;
  const token = await accessToken(env, sa, fetcher);
  if (!token) return null;
  const id = String(env.SHEET_ID || PROD_SHEET_ID);
  const fields = encodeURIComponent('sheets.properties(title,gridProperties(rowCount,columnCount))');
  const r = await fetcher(`https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=${fields}`, { headers: { Authorization: 'Bearer ' + token } }).catch(() => null);
  if (!r || !r.ok) return null;
  return gridTotals(await r.json().catch(() => null));
}

/* deps: fetcher, alert(env, where, what, detail, opts), resolve(env, key, note), now (ms), force (ignore the once-a-day guard).
   Never throws. */
export async function checkSheetCells(env, deps = {}) {
  try {
    if (!env || !env.RATE) return { ok: false, skipped: 'no-kv' };
    if (!parseSa(env)) return { ok: false, skipped: 'no-sa' };
    const now = deps.now || Date.now(); const day = ilDay(now);
    let last = null; try { last = JSON.parse((await env.RATE.get(LAST_KEY)) || 'null'); } catch {}
    if (!deps.force && last && last.day === day) return { ok: true, skipped: 'done-today', total: last.total, pct: last.pct };
    const grid = await readGrid(env, deps.fetcher || fetch);
    if (!grid) {
      await env.RATE.put(LAST_KEY, JSON.stringify({ ...(last || {}), day, at: now, error: 'read-failed' }), { expirationTtl: 30 * 86400 }).catch(() => {});
      if (deps.alert) await deps.alert(env, 'הגיליון הראשי', 'בדיקת מספר התאים היומית לא הצליחה לקרוא את הגיליון', '', { key: CHECK_FAIL_KEY, sev: 'P2' }).catch(() => {});
      return { ok: false, error: 'read-failed' };
    }
    const pct = Math.round((grid.total / CELL_LIMIT) * 1000) / 10;
    const over = grid.total > CELL_LIMIT * ALERT_AT;
    const top = grid.tabs.slice(0, 5).map(t => ({ title: t.title, cells: t.cells, rows: t.rows, cols: t.cols }));
    const wasAlerted = !!(last && last.alerted);
    await env.RATE.put(LAST_KEY, JSON.stringify({ day, at: now, total: grid.total, pct, tabs: top, alerted: over }), { expirationTtl: 30 * 86400 }).catch(() => {});
    if (over && deps.alert) {
      const detail = top.slice(0, 3).map(t => `${t.title.trim()}: ${fmt(t.cells)} תאים (${fmt(t.rows)} שורות × ${t.cols} עמודות)`).join('\n');
      await deps.alert(env, 'הגיליון הראשי מתמלא',
        `${pct}% מהמקום בגיליון תפוס: ${fmt(grid.total)} מתוך ${fmt(CELL_LIMIT)} תאים. כשהוא מלא, רשימות אורחים ותשובות מפסיקות להישמר.`,
        'הלשוניות הגדולות:\n' + detail,
        { key: ALERT_KEY, sev: 'P0', level: pct, bands: BANDS, every: true /* no 24h title mute: the state gate alone decides (open, then each band up), so a band crossed 23h59 after the last post is not lost */, action: 'למחוק שורות ריקות או ישנות מהלשונית הגדולה ביותר (לוג ההודעות). אם לא ברור מה למחוק: לכתוב לקלוד "הגיליון מתמלא"', now: deps.now ? new Date(deps.now) : undefined }).catch(() => {});
    } else if (!over && wasAlerted && deps.resolve) {
      await deps.resolve(env, ALERT_KEY, `הגיליון הראשי ירד ל-${pct}% (${fmt(grid.total)} תאים)`).catch(() => {});
    }
    return { ok: true, total: grid.total, pct, over, tabs: top };
  } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 200) }; }
}

/* POST /api/sheet-cells {admin_key, run?:true}
   without run → {ok, last:{day, at, total, pct, tabs, alerted}|null}   (one KV read)
   run:true    → the check now, ignoring the once-a-day guard → {ok, total, pct, over, tabs}. It alerts exactly as the cron would. */
export async function handleSheetCells(request, env, origin, d) {
  let b = {}; try { b = await request.json(); } catch { return d.deny(400, 'bad-json', origin); }
  if (!d.isAdmin(env, b.admin_key)) return d.deny(403, 'bad-admin-key', origin);
  if (b.run === true) return d.okJson(await checkSheetCells(env, { alert: d.alert, resolve: d.resolve, force: true }), origin);
  let last = null; try { last = JSON.parse((await env.RATE.get(LAST_KEY)) || 'null'); } catch {}
  return d.okJson({ ok: true, limit: CELL_LIMIT, alert_at: ALERT_AT, last }, origin);
}
