/* 23/12/2026: an event's own invitation wording carries the client's video when one was uploaded (vidok:<token>) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const fn = src.slice(src.indexOf('async function customTemplateSubmit('), src.indexOf('async function customTemplateSubmit(') + 2600);
test('the own wording looks at the uploaded video before it builds the header', () => {
  const vid = fn.indexOf("env.RATE.get('vidok:' + token)"), hdr = fn.indexOf('metaHeaderHandle(env, invite');
  assert.ok(vid > 0, 'reads vidok');
  assert.ok(hdr > vid, 'the header is built after the video is chosen');
  assert.match(fn, /invite = 'https:\/\/go\.ishur\.io\/vid\/' \+ token/);
});
test('a video header is recorded as VIDEO, which the send uses to attach the video', () => {
  assert.match(fn, /header = h\.video \? 'VIDEO' : 'IMAGE'/);
  assert.match(src, /custom\.header === 'VIDEO' \? videoUrl : invite/);
});
