/* 22/12/26 — the week board check: replay a captured LIVE plan through composePlan and assert the send rows.

   usage: node scripts/week-plan-replay.mjs <plan.json> <board.json> [<old worker dir>] [--out <file>]
     plan.json   the answer of POST /api/ops/plan {period:'week'} (read-only call)
     board.json  the all-events send board read at the same time (the board the plan was built from)
     old dir     optional: a second copy of worker/ (for example `git archive origin/staging worker`) for the "before" column
     --out file  optional: write the new plan (send rows only, event names replaced by test names) for a stubbed render

   The inputs of the composer are rebuilt from the capture: the journal counts per day (done_n / failed_n of the live
   rows), the planner's rows of today and later, and the board as it was. Prints event ids and counts only (no names).

   Pass (exit 0) when, with the code of THIS checkout:
     · no send row has planned_n < done_n, and no send row has done_n > of;
     · every past-day row with sends is "done", unless it is short by ≥ 10 guests and ≥ 5% of the audience;
     · every row of today has planned_n == done_n + remaining_n;
     · the other way: a row that is "done" on the last send day of its wave is not far short (≥ 10 and ≥ 5% of the
       audience never sent, by the journal). The types the capacity planner carries are the one exception — there the
       planner decides (finished wave, add-on audience) — and every such row is PRINTED, never passed silently.
   Run it twice: with the board the plan was built from, and with whole boards (one event per call). */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { writeFileSync } from 'node:fs';
const argv = process.argv.slice(2), oi = argv.indexOf('--out'), outPath = oi >= 0 ? argv.splice(oi, 2)[1] : '';
const [planPath, boardPath, oldDir] = argv;
if (!planPath || !boardPath) { console.error('usage: node scripts/week-plan-replay.mjs <plan.json> <board.json> [<old worker dir>]'); process.exit(2); }
const here = dirname(fileURLToPath(import.meta.url));
const load = dir => import(pathToFileURL(resolve(dir, 'ops-plan.js')).href);
const live = JSON.parse(readFileSync(planPath, 'utf8')), board = JSON.parse(readFileSync(boardPath, 'utf8'));
(board.events || []).forEach((e, i) => { e.name = 'אירוע בדיקה ' + (i + 1); });   /* no real names leave this script */
const liveRows = live.days.flatMap(d => d.items.filter(i => i.kind === 'send').map(i => ({ ...i, day: d.day })));
const tok = i => (i.event && i.event.tok8) || '';
const today = live.today;

/* the composer's inputs, from the capture */
const fromBoardOnly = i => /מחוץ לחלון הלוג|מחוץ לאופק/.test(i.reason_he || '');
const sends = liveRows.filter(i => (i.done_n || i.failed_n) && !fromBoardOnly(i) && i.day <= today && i.type !== 'subevent')
  .map(i => ({ day: i.day, tok8: tok(i), type: i.type, sent: i.done_n || 0, failed: i.done_n ? i.failed_n || 0 : 0 }));
const capDays = live.days.filter(d => d.capacity).map(d => {
  const rows = liveRows.filter(i => i.day === d.day && i.type !== 'w4' && i.type !== 'subevent' && !fromBoardOnly(i));
  const rolled = [], by_event = [];
  for (const i of rows) {
    const left = d.day === today ? (d.capacity.planned > 0 ? Math.max(0, (i.planned_n || 0) - (i.done_n || 0)) : 0) : i.planned_n || 0;
    if (/דולג|לא עובר ליום האירוע/.test(i.reason_he || '')) by_event.push({ tok8: tok(i), type: i.type, name: '', count: i.planned_n || 0, dropped: true });
    else if (/מוחזק/.test(i.reason_he || '') && i.status === 'waiting') by_event.push({ tok8: tok(i), type: i.type, name: '', count: i.planned_n || 0, held: true });
    else if (left > 0 && (i.status === 'waiting' || i.status === 'in_progress')) rolled.push({ tok8: tok(i), type: i.type, n: left, event: '' });
  }
  return { day: d.day, ...d.capacity, rolled, by_event };
});
const inp = { period: live.period, today, now: Date.parse(live.at), range: { from: live.from, to: live.to }, events: [], sends, capacity: { days: capDays }, board, send_window: { open: true }, call_window: { open: true }, crons: [] };

if (outPath) { const plan = (await load(resolve(here, '../worker'))).composePlan(inp); writeFileSync(outPath, JSON.stringify({ ok: true, ...plan, sources: { errors: [] }, served: 'test' })); }
const run = async dir => (await load(dir)).composePlan(inp).days.flatMap(d => d.items.filter(i => i.kind === 'send' && i.type !== 'subevent').map(i => ({ ...i, day: d.day })));
const key = i => `${i.day} ${i.type.padEnd(9)} ${tok(i)}`;
const cell = i => i ? `${i.status === 'in_progress' ? 'partial' : i.status} ${i.done_n}/${i.planned_n} of ${i.of ?? '-'}` : '—';
const now = await run(resolve(here, '../worker'));
const old = oldDir ? await run(resolve(oldDir)) : null;
const byKey = rows => Object.fromEntries(rows.map(i => [key(i), i]));
const L = byKey(liveRows.filter(i => i.type !== 'subevent')), O = old ? byKey(old) : {}, N = byKey(now);

/* 1. is the rebuilt input faithful? the deployed code on it must give the live rows (past days and today) */
if (old) {
  let same = 0, diff = 0;
  for (const k of Object.keys(L).sort()) { const a = L[k], b = O[k]; if (a.day > today) continue; if (b && a.status === b.status && a.done_n === b.done_n && a.planned_n === b.planned_n && (a.of ?? null) === (b.of ?? null)) same++; else { diff++; console.log('  fixture differs from live:', k, '| live', cell(a), '| replay', cell(b)); } }
  console.log(`fixture check (deployed code on the rebuilt input vs the live rows, days ≤ today): ${same} equal, ${diff} different`);
}

/* 2. before / after */
console.log('\nday        type      event    | LIVE (before)                 | NEW (after)                   | note');
for (const k of [...new Set([...Object.keys(L), ...Object.keys(N)])].sort()) {
  const a = L[k], b = N[k]; if ((a || b).day > today && cell(a) === cell(b)) continue;
  const note = b ? [b.carry_n ? `carry ${b.carry_n}` : '', /השלמות/.test(b.reason_he || '') ? 'top-up' : '', b.failed_n ? `failed ${b.failed_n}` : ''].filter(Boolean).join(', ') : '';
  console.log(`${k} | ${cell(a).padEnd(29)} | ${cell(b).padEnd(29)} | ${note}`);
}

/* 3. the asserts, on the new rows */
const bad = [];
for (const i of now) {
  const k = key(i);
  if ((i.planned_n || 0) < (i.done_n || 0)) bad.push(`${k}: planned_n ${i.planned_n} < done_n ${i.done_n}`);
  if (i.of != null && i.done_n > i.of) bad.push(`${k}: done_n ${i.done_n} > of ${i.of}`);
  if (i.day < today && i.done_n > 0 && i.status !== 'done') {
    const short = (i.planned_n || 0) - i.done_n;
    if (!(i.status === 'in_progress' && short >= Math.max(10, Math.ceil((i.of || 0) * 0.05)))) bad.push(`${k}: past day with sends is "${i.status}" but short by only ${short} of ${i.of}`);
  }
  if (i.day === today && i.planned_n !== i.done_n + (i.remaining_n || 0)) bad.push(`${k}: today planned_n ${i.planned_n} != done_n ${i.done_n} + remaining ${i.remaining_n}`);
}
const PLANNER = new Set(['w1', 'w2', 'w3', 'daybefore', 'table', 'eventday', 'thanks']);
const grp = i => now.filter(x => x.type === i.type && tok(x) === tok(i) && x.day <= today);
const byPlanner = [];
for (const i of now) {
  if (i.day > today || !(i.done_n > 0) || i.status !== 'done' || i.of == null || /השלמות/.test(i.reason_he || '')) continue;   /* a top-up: its wave went out before this week */
  const g = grp(i); if (g.some(x => x.day > i.day && x.done_n > 0)) continue;   /* not the last send day */
  const short = i.of - g.reduce((a, x) => a + x.done_n, 0);
  if (short < Math.max(10, Math.ceil(i.of * 0.05))) continue;
  const ahead = now.filter(x => x.type === i.type && tok(x) === tok(i) && x.day > today && x.planned_n > 0).length;
  if (PLANNER.has(i.type) && !ahead) byPlanner.push(`${key(i)}: done ${i.done_n}, audience ${i.of}, ${short} without a message — the planner has nothing more for it`);
  else bad.push(`${key(i)}: "done" but ${short} of ${i.of} never sent`);
}
if (byPlanner.length) { console.log('\ndone on the planner\'s word (the board counts more guests than got a message):'); for (const b of byPlanner) console.log('  ' + b); }
const past = now.filter(i => i.day < today && i.done_n > 0);
console.log(`\nasserted: ${now.length} send rows (${past.length} past-day rows with sends: ${past.filter(i => i.status === 'done').length} done, ${past.filter(i => i.status !== 'done').length} partial; ${now.filter(i => i.day === today).length} rows today)`);
if (bad.length) { console.log('FAIL'); for (const b of bad) console.log('  ' + b); process.exit(1); }
console.log('PASS');
