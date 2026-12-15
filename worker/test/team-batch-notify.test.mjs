/* 15/12 Richard: a task closed with the multi-select tells the other side, like a single close does. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('the batch move notifies per task and stays silent on its undo', () => {
  const src = readFileSync(new URL('../teamissues.js', import.meta.url), 'utf8');
  const blk = src.slice(src.indexOf("if (op === 'status-many')"), src.indexOf("if (op === 'archive')"));
  assert.match(blk, /if \(!undoOk\) await notify\(env, d, 'status', it, who, ''\)/);
});
