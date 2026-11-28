#!/usr/bin/env node
/* board-speed: the regression check. Runs the measuring harness (measure.mjs, median of 3) and fails when the board got
   slower, jumpier or heavier than the budgets below.
     PW_PATH=…/playwright/index.mjs node scripts/board-speed/budget.mjs        exit 0 = inside every budget
   The budgets are for THIS harness (local server, 3,000 ms data call, Slow 4G + 4x CPU where named), set about 40% above
   what was measured on 29/11/2026 so a busy machine does not fail them and a real regression does. Times in ms. */
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url)), out = mkdtempSync(join(tmpdir(), 'board-budget-'));
const BUDGETS = [
  { only: 'phone cold', guests: 195, max: { fcp: 600, cls: 0.1, tbt: 200, data_asked: 900, kb_total: 540, requests: 50 }, note: 'first open on a phone, fast network' },
  { only: 'phone slow4g cold', guests: 195, max: { fcp: 3600, cls: 0.1, tbt: 600, data_asked: 3300 }, rel: { guest_rows: ['data_answered', 500] }, note: 'first open, Slow 4G: the list follows the data by under half a second' },
  { only: 'phone slow4g repeat', guests: 195, max: { fcp: 700, cls: 0.1, tbt: 600, guest_rows: 1400 }, note: 'repeat open (device copy on, as on staging): first rows without waiting for the server' },
  { only: 'installed launch', guests: 195, max: { fcp: 800, cls: 0.1, guest_rows: 1600 }, note: 'home-screen launch, worker active' },
  { only: 'phone slow4g cold', guests: 1200, max: { tbt: 500, dom_nodes: 4500, search_ms: 80, cls: 0.1 }, note: '1,200 guests: the list is drawn a screenful at a time' },
];
let bad = 0;
for (const b of BUDGETS) {
  const f = join(out, 'r.json');
  const r = spawnSync(process.execPath, [join(HERE, 'measure.mjs'), '--runs', process.env.BUDGET_RUNS || '3', '--only', b.only, '--guests', String(b.guests), '--json', f], { encoding: 'utf8', env: process.env });
  if (r.status !== 0) { console.log(`FAIL  ${b.only} (${b.guests}): the harness did not run\n${(r.stderr || '').split('\n').slice(0, 4).join('\n')}`); bad++; continue; }
  const row = JSON.parse(readFileSync(f, 'utf8')).find(x => x.scenario.includes(b.only));
  const lines = [];
  for (const [k, lim] of Object.entries(b.max || {})) { const v = row[k]; const ok = v <= lim; if (!ok) bad++; lines.push(`${ok ? 'ok  ' : 'FAIL'}  ${k} ${v} (budget ${lim})`); }
  for (const [k, [base, add]] of Object.entries(b.rel || {})) { const v = row[k], lim = row[base] + add; const ok = v <= lim; if (!ok) bad++; lines.push(`${ok ? 'ok  ' : 'FAIL'}  ${k} ${v} (budget ${base} + ${add} = ${lim})`); }
  console.log(`${row.scenario} · ${b.guests} guests · ${b.note}\n  ` + lines.join('\n  '));
}
console.log(bad ? `\n${bad} over budget` : '\ninside every budget');
process.exit(bad ? 1 : 0);
