/* 23/12/2026: a press on "ביקורת בגוגל" / "וידאו" in feedback.html must reach the server, and the team can mark by hand */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const page = readFileSync(new URL('../../feedback.html', import.meta.url), 'utf8');
const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
test('the page reports a press with fetch + keepalive, never with a JSON sendBeacon', () => {
  const fn = page.slice(page.indexOf('function beacon(o)'), page.indexOf('function beacon(o)') + 700);
  assert.match(fn, /fetch\(CFG\.endpoint\('feedback'\), \{ method: 'POST', keepalive: true/);
  assert.doesNotMatch(page, /sendBeacon\([^)]*type: 'application\/json'/);
});
test('the list carries the client\'s own "done" and the hand marks', () => {
  for (const k of ['google_at', 'video_at', 'google_mark', 'video_mark']) assert.ok(src.includes(`${k}: v.${k} || ''`), k);
});
test('the hand mark is admin-only, needs an existing feedback record and only google / video', () => {
  const i = src.indexOf("url.pathname === '/api/feedback-list'"), fn = src.slice(i, i + 2200);
  assert.ok(fn.indexOf('isAdmin(env, b.admin_key)') < fn.indexOf('b.mark'), 'the key is checked before the mark');
  assert.match(fn, /kind !== 'google' && kind !== 'video'\)\) return deny\(400, 'bad-mark'/);
  assert.match(fn, /if \(!fr\) return deny\(404, 'no-feedback'/);
});
