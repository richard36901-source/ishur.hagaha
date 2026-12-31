// Test kit for the D1 code (not bundled into the Worker: nothing in the Worker imports it).
// The fake D1 runs the REAL migration files, in order, on node:sqlite, behind the D1 surface the Worker uses.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS = fs.readdirSync(path.join(HERE, 'migrations')).filter(f => f.endsWith('.sql')).sort();
export const migrationSql = f => fs.readFileSync(path.join(HERE, 'migrations', f), 'utf8');

/* upTo: how many migration files to apply (default all). mode: '' | 'throw' | 'reject' | 'hang' */
export function fakeD1({ upTo = MIGRATIONS.length, mode = '' } = {}) {
  const db = new DatabaseSync(':memory:');
  for (const f of MIGRATIONS.slice(0, upTo)) db.exec(migrationSql(f));
  const n = { reads: 0, writes: 0, statements: 0, batches: 0, calls: 0 };
  const self = { db, n, mode };
  const isWrite = sql => /^\s*(INSERT|UPDATE|DELETE)/i.test(sql);
  const gate = async () => {
    n.calls++;
    if (self.mode === 'reject') throw new Error('D1_ERROR: rejected');
    if (self.mode === 'hang') await new Promise(() => {});
  };
  const stmt = (sql, args = []) => ({
    sql, args,
    bind: (...a) => stmt(sql, a),
    run: async () => { await gate(); n.statements++; const r = db.prepare(sql).run(...args); if (isWrite(sql)) n.writes += Number(r.changes); return { success: true, meta: { changes: Number(r.changes) } }; },
    all: async () => { await gate(); n.statements++; const rows = db.prepare(sql).all(...args); n.reads += rows.length; return { success: true, results: rows }; },
    first: async col => { await gate(); n.statements++; const r = db.prepare(sql).get(...args); n.reads++; return r ? (col ? r[col] : r) : null; },
  });
  self.prepare = sql => { if (self.mode === 'throw') { n.calls++; throw new Error('D1_ERROR: prepare'); } return stmt(sql); };
  self.batch = async list => {
    await gate(); n.batches++;
    db.exec('BEGIN');
    try { const out = []; for (const s of list) { n.statements++; const r = db.prepare(s.sql).run(...s.args); n.writes += Number(r.changes); out.push({ success: true, meta: { changes: Number(r.changes) } }); } db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  self.rows = (sql, ...a) => db.prepare(sql).all(...a);
  self.row = (sql, ...a) => db.prepare(sql).get(...a);
  return self;
}

/* a counting KV with TTL bookkeeping (exp = unix seconds) and per-key read counts */
export function fakeKv(init = {}) {
  const m = new Map(Object.entries(init)); const n = { get: 0, put: 0, del: 0, list: 0 }; const gets = {};
  return { m, n, gets, fail: null,
    get: async k => { n.get++; gets[k] = (gets[k] || 0) + 1; return m.has(k) ? m.get(k) : null; },
    put: async function (k, v) { n.put++; if (this.fail && this.fail(k)) throw new Error('KV put failed'); m.set(k, typeof v === 'string' ? v : String(v)); },
    delete: async function (k) { n.del++; if (this.fail && this.fail(k)) throw new Error('KV delete failed'); m.delete(k); },
    list: async ({ prefix = '' } = {}) => { n.list++; return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }; } };
}
