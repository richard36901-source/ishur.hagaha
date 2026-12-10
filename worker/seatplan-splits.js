/* ============================================================================
   ishur.io · seatplan-splits.js · one invited party seated at more than one table
   (Richard 10/12/2026: "מוזמן אמר שהם 5, אז הוא יכול להזיז 3 לשולחן מסויים ו2
   לשולחן מסויים")
   ----------------------------------------------------------------------------
   The guest's cell in the sheet (column AE) stays the text every message and
   screen already reads: one table name for a guest who is not split, and the
   names with ", " between them for one who is ("3, 7"). How many sit at each
   table is kept beside the map, in seatplan:<token>.splits:
     { <guest_id>: { main: <table of the first part>, parts: [{ t: <table>, n: <seats> }] } }
   The cell is the truth: a split whose tables no longer match the cell is
   dropped by the page when it loads.
   ========================================================================== */
export const MAX_PARTS = 6;
export const CELL_MAX = 60;
const nm = v => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 12);

/* the text of the cell: each table once, in order, the first part first */
export function splitCell(main, parts) {
  const out = [];
  for (const t of [main].concat((parts || []).map(p => p && p.t))) { const n = nm(t); if (n && !out.includes(n)) out.push(n); }
  return out.join(', ').slice(0, CELL_MAX);
}

/* what a client sent → what is kept */
export function cleanSplits(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  const out = {};
  for (const [gid, v] of Object.entries(o).slice(0, 2000)) {
    if (!/^G-[0-9a-f]{8}-L?\d+$/.test(gid) || !v || typeof v !== 'object') continue;
    const parts = (Array.isArray(v.parts) ? v.parts : []).slice(0, MAX_PARTS)
      .map(p => ({ t: nm(p && p.t), n: Math.floor(Number(p && p.n)) }))
      .filter(p => p.n >= 1 && p.n <= 60);
    if (parts.length) out[gid] = { main: nm(v.main), parts };
  }
  return out;
}

/* a save from a page that is older than the split carries no `splits` at all: the ones kept stay.
   An empty object is a real "nobody is split". */
export function splitsToKeep(sent, existing) {
  return sent && typeof sent === 'object' && !Array.isArray(sent) ? cleanSplits(sent) : cleanSplits(existing);
}
