// 07/12/2026 production fix: the second reminder (rem2) waited for wave:<token>:1, a flag written only when wave 1 had
// no failed guest. Now it needs only that wave 1 went out (date on/before today + at least one recorded send).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wave1WentOut } from '../index.js';

const T = '36bd2cda-1111-2222-3333-444444444444';
function kv(init = {}) { const m = new Map(Object.entries(init)); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, String(v)); },
  list: async ({ prefix = '', limit = 1000 } = {}) => ({ keys: [...m.keys()].filter(k => k.startsWith(prefix)).slice(0, limit).map(name => ({ name })), list_complete: true }) }; }
const ev = d => { const r = []; r[1] = T; r[39] = d; return r; };

test('wave 1 with failures (no wave:<t>:1 flag) but sends recorded → rem2 may go on its day', async () => {
  const env = { RATE: kv({ [`wsent:${T}:1:972521111111`]: '1', [`wsent:${T}:1:972521111112`]: '1' }) };
  assert.equal(await wave1WentOut(env, T, ev('2026-11-24'), '2026-12-07'), true);
});
test('no sends at all → still blocked', async () => {
  assert.equal(await wave1WentOut({ RATE: kv() }, T, ev('2026-11-24'), '2026-12-07'), false);
});
test('invitation date in the future → blocked even with a stray send record; the old flag still counts', async () => {
  const env = { RATE: kv({ [`wsent:${T}:1:972521111111`]: '1' }) };
  assert.equal(await wave1WentOut(env, T, ev('2026-12-20'), '2026-12-07'), false);
  assert.equal(await wave1WentOut(env, T, ev(''), '2026-12-07'), false);
  assert.equal(await wave1WentOut({ RATE: kv({ [`wave:${T}:1`]: '2026-11-24' }) }, T, ev(''), '2026-12-07'), true);
});
test('the wave loop uses it for rem2 and the event-day messages', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /wave\.key === 4 && env\.RATE && !\(await wave1WentOut\(env, token, ev, today\)\)/);
  assert.doesNotMatch(src, /wave\.key === 4 && env\.RATE && !\(await env\.RATE\.get\(`wave:\$\{token\}:1`\)\)/);
});
