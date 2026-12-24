import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
test('wa-send text with channel guests leaves from the guests number', () => {
  const i = src.indexOf('async function handleWaSend');
  const body = src.slice(i, i + 4000);
  assert.match(body, /if \(String\(body\.channel \|\| ''\) === 'guests'\) res = \(await sendText\(env, to, body\.text \|\| '', 'guests', \{ who: 'הצוות' \}\)\) \|\| \{ ok: false, error: 'guest-send-empty' \};/);
});
