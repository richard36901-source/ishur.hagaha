#!/usr/bin/env node
/* books-check.mjs · the pass condition of the "כספים" + "סיכום" tabs (22/12/2026). Read-only: it writes nothing anywhere.

   node scripts/books-check.mjs https://go-staging.ishur.io --key-file worker/.staging.secrets
   node scripts/books-check.mjs https://go.ishur.io --key-file ~/.ishur-keys/admin.txt --sheet
   node scripts/books-check.mjs <base> --key-file <file> --sheet-values <dump.json>

   (a) every month's income, VAT, each cost line and profit of the rows equal /api/ops/profit to 0.00
   (b) no document number and no unique id appears twice
   (c) every row has a document number OR is visibly marked; the ₪ total of the marked rows is printed
   (d) days, weeks, months, quarters and years of the rows add up to the all-time figures
   --sheet          also: the worker reads the summary tab's EVALUATED cells back from Google and they equal the profit
   --sheet-values   the same check on a dump of the summary tab's values ([[...], ...], unformatted), e.g. a staging replay

   The sums here are made by this script from the rows (not taken from the server's own totals).
   The admin key is read from the file and never printed. Exit code 0 = pass, 1 = fail. */
import { readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { homedir } from 'node:os';

const args = process.argv.slice(2), base = String(args[0] || '').replace(/\/+$/, '');
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
if (!/^https:\/\//.test(base) || !opt('--key-file')) { console.error('usage: books-check.mjs <https://base> --key-file <file> [--sheet] [--sheet-values dump.json]'); process.exit(2); }
const keyText = readFileSync(String(opt('--key-file')).replace(/^~/, homedir()), 'utf8');
const KEY = ((keyText.match(/^ADMIN_KEY\s*[=:]\s*"?([^"\n]+)"?/m) || [])[1] || keyText.split('\n').find((l) => l.trim() && !l.trim().startsWith('#')) || '').trim();
if (!KEY) { console.error('no key in the key file'); process.exit(2); }

const cents = (n) => Math.round((Number(n) || 0) * 100), ils = (c) => (c / 100).toFixed(2);
const CATS = { 'וואטסאפ': 'wa', 'שיחות': 'calls', 'פרסום': 'ads', 'דיילות': 'hostess', 'עלויות אירוע': 'event', 'קבועות וכלים': 'fixed', 'ידני': 'manual', 'עמלות סליקה': 'fees' }, KEYS = Object.values(CATS);
const IN = 'הכנסה', REFUND = 'החזר', OUT = 'הוצאה', YES = 'כן';
/* node's fetch adds sec-fetch-* headers, and production refuses the shared key from anything that looks like a browser: plain https */
const call = (path, method, body) => new Promise((res, rej) => { const u = new URL(base + path); const data = body ? JSON.stringify(body) : null;
  const rq = httpsRequest({ hostname: u.hostname, path: u.pathname + u.search, method, headers: Object.assign({ 'X-Admin-Key': KEY }, data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) }, (r) => { let t = ''; r.setEncoding('utf8'); r.on('data', (c) => { t += c; }); r.on('end', () => { try { res(JSON.parse(t)); } catch (e) { rej(new Error('bad json ' + r.statusCode)); } }); });
  rq.on('error', rej); if (data) rq.write(data); rq.end(); });
const post = (body) => call('/api/books', 'POST', body);
const profitNow = () => call('/api/ops/profit?fresh=1', 'GET');

/* what one period of the rows adds up to, in agorot */
function sums(rows, from, to) {
  const o = { revenue: 0, vat: 0, shared: 0, ...Object.fromEntries(KEYS.map((k) => [k, 0])) };
  for (const r of rows) {
    if (!(r.day >= from && r.day <= to)) continue;
    if (r.type === IN || r.type === REFUND) o.revenue += cents(r.counted);
    if (r.vat !== '' && r.vat != null) o.vat += cents(r.vat);
    if (r.type === OUT) { const k = CATS[r.cat]; if (k) o[k] -= cents(r.counted); else o.unknown = (o.unknown || 0) - cents(r.counted); }
    o.shared -= cents(r.shared);
  }
  o.costs = KEYS.reduce((t, k) => t + o[k], 0); o.net = o.revenue - o.vat; o.profit = o.net - o.costs;
  return o;
}
const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; };

async function once() {
  const [books, profit] = await Promise.all([post({ action: 'preview', fresh: true }), profitNow()]);
  if (!books || !Array.isArray(books.rows)) return { fatal: 'no rows from /api/books: ' + JSON.stringify(books).slice(0, 200) };
  if (!profit || !profit.ok || !Array.isArray(profit.months)) return { fatal: 'no answer from /api/ops/profit' };
  const rows = books.rows, fails = [], lines = [];
  /* (a) */
  const a = [];
  for (const m of profit.months) {
    const s = sums(rows, m.month + '-01', monthEnd(m.month));
    const want = { revenue: m.revenue, vat: m.vat, net: m.net, ...Object.fromEntries(KEYS.map((k) => [k, m.costs[k] || 0])), costs: m.costs.total, profit: m.profit, shared: m.shared_total };
    for (const [k, v] of Object.entries(want)) if (s[k] !== cents(v)) a.push(`${m.month} ${k}: rows ${ils(s[k])} · profit ${ils(cents(v))}`);
    if (s.unknown) a.push(`${m.month}: ₪${ils(s.unknown)} of expense rows in a category the profit does not have`);
    lines.push(`    ${m.month}  income ${ils(s.revenue).padStart(10)}  vat ${ils(s.vat).padStart(9)}  costs ${ils(s.costs).padStart(10)}  profit ${ils(s.profit).padStart(10)}   | profit API ${ils(cents(m.profit)).padStart(10)}`);
  }
  const all = sums(rows, '0000-00-00', '9999-99-99');
  for (const [k, v] of [['revenue', profit.total.revenue], ['vat', profit.total.vat], ['costs', profit.total.costs], ['profit', profit.total.profit], ['shared', profit.total.shared]]) if (all[k] !== cents(v)) a.push(`all time ${k}: rows ${ils(all[k])} · profit ${ils(cents(v))}`);
  const outside = rows.filter((r) => (Number(r.counted) || Number(r.shared)) && !profit.months.some((m) => String(r.day).slice(0, 7) === m.month));
  if (outside.length) a.push(`${outside.length} counted rows dated outside the months of the profit`);
  /* (b) */
  const dup = (key) => { const seen = new Set(), out = new Set(); for (const r of rows) { const v = String(r[key] || ''); if (!v) continue; if (seen.has(v)) out.add(v); seen.add(v); } return [...out]; };
  const dupDocs = dup('doc'), dupIds = dup('id'), noId = rows.filter((r) => !r.id).length;
  /* (c) */
  const unmarked = rows.filter((r) => !r.doc && (!r.verified || r.verified === YES));
  const marked = {}; let markedCounted = 0;
  for (const r of rows) if (r.verified !== YES) { const v = Math.abs(cents(r.counted) || cents(r.full)); marked[r.verified] = (marked[r.verified] || 0) + v; if (r.is_counted === YES) markedCounted += Math.abs(cents(r.counted)); }
  /* (d) */
  const d = [], w = books.where || {};
  for (const key of ['months', 'quarters', 'years', 'weeks', 'days']) {
    const t = {}; for (const p of w[key] || []) { const s = sums(rows, p.from, p.to); for (const k of Object.keys(s)) t[k] = (t[k] || 0) + s[k]; }
    for (const k of ['revenue', 'vat', 'costs', 'profit', 'shared', ...KEYS]) if ((t[k] || 0) !== all[k]) d.push(`sum of ${key} ${k}: ${ils(t[k] || 0)} · all time ${ils(all[k])}`);
    if (!(w[key] || []).length) d.push(`no ${key} on the summary tab`);
  }
  return { books, profit, rows, a, lines, dupDocs, dupIds, noId, unmarked, marked, markedCounted, d, all, fails };
}

let r = await once();
if (!r.fatal && r.a.length) { await new Promise((ok) => setTimeout(ok, 4000)); r = await once(); }   /* a payment that landed between the two reads: read both again once */
if (r.fatal) { console.log('FAIL ' + r.fatal); process.exit(1); }
const say = (ok, title, detail = []) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${title}`); for (const x of detail.slice(0, 40)) console.log('       ' + x); return ok; };
let ok = true;
console.log(`books-check · ${base} · ${new Date().toISOString()} · ${r.rows.length} rows · profit read fresh`);
ok = say(!r.a.length, `(a) every month's income, VAT, each cost line and profit equal /api/ops/profit to 0.00 (${r.profit.months.length} months, all time profit ${ils(r.all.profit)})`, r.a) && ok;
for (const l of r.lines) console.log(l);
ok = say(!r.dupDocs.length && !r.dupIds.length && !r.noId, `(b) no document number and no unique id twice (${r.rows.filter((x) => x.doc).length} rows with a document number, ${r.rows.length} ids)`, [...r.dupDocs.map((x) => 'document twice: ' + x), ...r.dupIds.map((x) => 'id twice: ' + x), ...(r.noId ? [r.noId + ' rows with no id'] : [])]) && ok;
ok = say(!r.unmarked.length, `(c) every row has a document number or is marked (${r.unmarked.length} unmarked)`, r.unmarked.map((x) => 'no document and not marked: ' + x.id)) && ok;
console.log(`       ₪ of the rows with no document, by mark (counted in the profit: ${ils(r.markedCounted)}):`);
for (const [k, v] of Object.entries(r.marked).sort((x, y) => y[1] - x[1])) console.log(`         ${ils(v).padStart(12)}  ${k}`);
console.log(`       fx difference (card against the Bank of Israel rate): ${ils(cents(r.books.checks && r.books.checks.fx_diff_ils))} on ${r.rows.filter((x) => x.card_ils !== '' && x.card_ils != null).length} rows with a card line`);
ok = say(!r.d.length, '(d) days, weeks, months, quarters and years add up to the all-time figures', r.d) && ok;
if (r.books.warnings && (r.books.warnings.hostess || []).length) console.log(`NOTE   hostess warning on the tab: ${r.books.warnings.hostess.length} events paid ₪${ils(r.books.warnings.hostess.reduce((t, h) => t + cents(h.paid_ils), 0))} for hostesses with no hostess cost recorded`);
if (r.books.payments_read_cut) ok = say(false, 'the payments read was cut: the build is not whole') && ok;

if (args.includes('--sheet')) {
  const v = await post({ action: 'verify' });
  ok = say(!!(v && v.ok), `sheet: the summary tab's evaluated cells equal the profit calculation${v && v.error ? ' · ' + v.error : ''}`, ((v && v.diffs) || []).map((x) => `${x.what}: sheet ${x.sheet} · profit ${x.profit}`)) && ok;
} else if (opt('--sheet-values')) {
  const { compareSheet } = await import(new URL('../worker/books.js', import.meta.url));
  const diffs = compareSheet(JSON.parse(readFileSync(opt('--sheet-values'), 'utf8')), r.books.where, r.books.profit);
  ok = say(!diffs.length, `sheet dump: the summary tab's evaluated cells equal the profit calculation (${r.books.where.months.length} months, 5 sums, ${r.books.where.checks.length} check rows)`, diffs.map((x) => `${x.what}: sheet ${x.sheet} · profit ${x.profit}`)) && ok;
} else console.log('SKIP   sheet: the evaluated cells were not read (run with --sheet where the worker can reach the sheet)');
console.log(ok ? 'BOOKS CHECK PASS' : 'BOOKS CHECK FAIL');
process.exit(ok ? 0 : 1);
