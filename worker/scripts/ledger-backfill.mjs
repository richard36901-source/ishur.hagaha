#!/usr/bin/env node
/* ============================================================================
   ledger-backfill.mjs — the "תנועות" tab for a range of past days (worker/ledger.js)
   ----------------------------------------------------------------------------
   DRY-RUN BY DEFAULT. A dry run only reads:
     POST /api/cost-log, POST /api/campaign-stats, POST /api/vendor-expense (action list)
   — the two answers the money page itself reads, plus the call vendors' receipts —
   builds the rows locally with the worker's own builder, and prints the row count and
   the four totals next to the money page's totals computed from the very same answers
   (assets/pnl-journal.js). Nothing is written anywhere.

   --live asks the DEPLOYED worker to write: POST /api/ledger {action:'backfill'}.
   It is refused unless KV cfg:ledger_tab is on, and a second run adds nothing
   (the tab's own id column is the index).

   usage: OPS_ADMIN_KEY=… node worker/scripts/ledger-backfill.mjs [--from 2026-08-30] [--to YYYY-MM-DD]
            [--base https://go.ishur.io] [--rows] [--server] [--live]
   --server (after a deploy) prints the rows as the worker itself builds them (POST /api/ledger preview, read-only).
   exit 0 = printed and reconciled · 1 = the tab's totals do not reconcile with the page · 3 = auth / network
   ========================================================================== */
import { readFileSync } from 'node:fs';
import https from 'node:https';
import { runInNewContext } from 'node:vm';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLedgerRows, ledgerTotals } from '../ledger.js';
import { isCallVendor } from '../vendorexp.js';
import { monthsBetween, USD_ILS } from '../ops-money.js';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const has = (n) => process.argv.includes('--' + n);
const BASE = String(arg('base', process.env.OPS_BASE || 'https://go.ishur.io')).replace(/\/$/, '');
const KEY = process.env.OPS_ADMIN_KEY || '';
if (!KEY) { console.error('set OPS_ADMIN_KEY'); process.exit(3); }
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const from = arg('from', '2026-08-30'), to = arg('to', today);
/* node:https, not fetch(): Node's fetch adds a Sec-Fetch-Mode header, and the worker's admin gate reads any Sec-Fetch header as "a browser" (auth.js), which must sign in with Google. This is a script. */
const post = (p, body) => new Promise((res, rej) => {
  const data = JSON.stringify({ admin_key: KEY, ...body }), u = new URL(BASE + p);
  const rq = https.request({ hostname: u.hostname, port: u.port || 443, path: u.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }, timeout: 120000 }, (r) => {
    let t = ''; r.setEncoding('utf8'); r.on('data', (c) => { t += c; }); r.on('end', () => { if (r.statusCode !== 200) return rej(new Error(`${p} → ${r.statusCode}`)); try { res(JSON.parse(t)); } catch { rej(new Error(`${p} → not JSON`)); } });
  });
  rq.on('timeout', () => rq.destroy(new Error(`${p} → timeout`))); rq.on('error', rej); rq.end(data);
});
const n2 = (x) => Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (x) => Math.round(x * 100) / 100;
const line = (label, t) => console.log(`  ${label.padEnd(44)} income ${n2(t.income).padStart(10)} · expenses ${n2(t.expenses).padStart(10)} · VAT ${n2(t.vat).padStart(9)} · net after VAT ${n2(t.profit_after_vat).padStart(9)}` + (t.rows != null ? ` · ${t.rows} rows` : ''));

try {
  console.log(`ledger-backfill · ${BASE} · ${from} → ${to} · ${has('live') ? 'LIVE' : 'dry-run (read-only)'} · ${new Date().toISOString()}`);
  if (has('live')) {
    const out = await post('/api/ledger', { action: 'backfill', from, to, confirm: 'ledger' });
    if (out.totals_closed_days) line('rows of the range (closed days)', out.totals_closed_days);
    console.log(JSON.stringify({ ok: out.ok, error: out.error, hint: out.hint, written: out.written, excluded: out.excluded }, null, 1));
    process.exit(out.ok ? 0 : 1);
  }
  if (has('server')) {   /* after a deploy: the rows as the WORKER builds them (its own read of Meta and of the receipts). Still writes nothing. */
    const out = await post('/api/ledger', { action: 'preview', from, to });
    if (!out.ok) throw new Error('/api/ledger preview: ' + out.error);
    line('server preview = what the tab would hold', out.totals); line('  of them written now (closed days only)', out.totals_closed_days);
    console.log(`excluded (demo): ${(out.excluded || []).map((x) => `${x.day} ${x.name} ₪${x.sum}`).join(' · ') || 'none'} · rows without a stable reference: ${out.weak_ids}`);
    if (has('rows')) for (const r of out.rows) console.log([r.day, r.time, r.type, r.cat, r.desc, r.amount, r.vat, r.src, r.id, r.note].join(' | '));
    console.log('Compare these four numbers with the dry run (no --server) of the same range: they must be equal before --live.');
    process.exit(out.weak_ids ? 1 : 0);
  }
  const days = Math.min(180, Math.ceil((Date.parse(today) - Date.parse(from)) / 864e5) + 1);
  const [cost, camp] = await Promise.all([post('/api/cost-log', {}), post('/api/campaign-stats', { days })]);
  if (!cost.ok || cost.income_truncated) throw new Error('cost-log is partial (income_truncated) — run again in a minute');
  if (!camp.ok) throw new Error('campaign-stats did not answer whole');
  const adByDay = {}; for (const x of camp.rows || []) adByDay[x.date] = (adByDay[x.date] || 0) + (Number(x.spend) || 0);
  const topups = [];
  for (const m of monthsBetween(from, today)) { const v = await post('/api/vendor-expense', { action: 'list', month: m }); for (const r of v.rows || []) if (isCallVendor(r.vendor)) topups.push({ ref: r.ref, day: r.day, vendor: r.vendor, ils: r.ils, label: `${r.vendor === 'retell' ? 'Retell' : 'Telnyx'} · טעינת יתרה` }); }

  /* the money page, from the same two answers */
  const g = {}; runInNewContext(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../assets/pnl-journal.js'), 'utf8'), { window: g, self: g, globalThis: g });
  const J = g.IshurJournal || Object.values(g)[0];
  const pt = J.totals(J.buildLines(cost, adByDay, USD_ILS, today), from, to);
  const page = { income: pt.rev, expenses: pt.total, vat: pt.vat, profit_after_vat: pt.net };

  const opt = { from, to, today, topups };
  const withDemo = ledgerTotals(buildLedgerRows(cost, adByDay, { ...opt, includeDemo: true }).rows);
  const built = buildLedgerRows(cost, adByDay, opt), led = ledgerTotals(built.rows);
  const closed = built.rows.filter((r) => !r.open), ledClosed = ledgerTotals(closed);
  const open = built.rows.filter((r) => r.open);

  console.log(`\ncost-log generated ${cost.generated_at} · ${Object.keys(cost.income).length} income days · ${(camp.rows || []).length} ad rows · ${topups.length} call top-ups`);
  line('money page (same answers, same range)', page);
  line('ledger rows, demo INCLUDED (to reconcile)', withDemo);
  line('ledger rows = what the tab would hold', led);
  line('  of them written now (closed days only)', ledClosed);
  console.log(`\nexcluded (demo): ${built.excluded.map((x) => `${x.day} ${x.name} ₪${x.sum} (VAT ${x.vat}, fee ${x.fee})`).join(' · ') || 'none'}`);
  console.log(`open today, written tomorrow morning: ${open.map((r) => `${r.id} ${r.amount}`).join(' · ') || 'none'}`);
  const by = {}; for (const r of built.rows) by[r.cat] = r2((by[r.cat] || 0) + r.amount);
  console.log('by category: ' + Object.entries(by).map(([k, v]) => `${k} ${n2(v)}`).join(' · '));
  const weak = built.rows.filter((r) => r.weak).length;
  if (weak) console.log(`note: ${weak} payment/fee rows have no stable reference in this answer (the deployed worker predates the ledger build). Fine for a dry run; the live backfill runs inside the worker and refuses such rows.`);
  if (has('rows')) for (const r of built.rows) console.log([r.day, r.time, r.type, r.cat, r.desc, r.amount, r.vat, r.src, r.id, r.note].join(' | '));

  const d = { income: r2(withDemo.income - page.income), expenses: r2(withDemo.expenses - page.expenses), vat: r2(withDemo.vat - page.vat), net: r2(withDemo.profit_after_vat - page.profit_after_vat) };
  const demo = { income: r2(withDemo.income - led.income), vat: r2(withDemo.vat - led.vat), expenses: r2(withDemo.expenses - led.expenses) };
  console.log(`\ndrift vs the page (demo included): income ${d.income} · expenses ${d.expenses} · VAT ${d.vat} · net ${d.net}   (the page rounds a whole day, the tab rounds each row)`);
  console.log(`demo taken out: income −${demo.income} · VAT −${demo.vat} · expenses −${demo.expenses}`);
  const sumEx = r2(built.excluded.reduce((t, x) => t + x.sum, 0)), vatEx = r2(built.excluded.reduce((t, x) => t + x.vat, 0));
  const ok = d.income === 0 && d.vat === 0 && Math.abs(d.expenses) <= 0.05 && Math.abs(d.net) <= 0.05 && demo.income === sumEx && demo.vat === vatEx;
  console.log(ok ? 'RECONCILED: income and VAT exact, expenses and net within 5 agorot.' : 'NOT RECONCILED');
  process.exit(ok ? 0 : 1);
} catch (e) { console.error('failed: ' + (e && e.message)); process.exit(3); }
