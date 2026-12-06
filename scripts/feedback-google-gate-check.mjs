/* 06/12 (Richard): the few words are required for every score; the Google review step shows only when
   both scores are 6 or more (route 'high'). Stubbed routes, no real writes. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const { chromium } = await import(process.env.PW_PATH || 'playwright');
const root = path.resolve(new URL('..', import.meta.url).pathname);
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': mime[path.extname(p)] || 'application/octet-stream' }); r.end(b);
  });
});
await new Promise(d => srv.listen(0, d));
const base = 'http://127.0.0.1:' + srv.address().port;
let b;
try { b = await chromium.launch(); } catch { b = await chromium.launch({ channel: 'chrome' }); }
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? 'ok   ' : 'FAIL ') + m); };

async function run(nps, exp, wantGoogle) {
  const pg = await b.newPage({ viewport: { width: 390, height: 844 } });
  const notes = [];
  await pg.route(u => !u.href.startsWith(base), rt => {
    const body = rt.request().postData() || '';
    if (/"nps"/.test(body)) return rt.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, route: Math.min(nps, exp) >= 6 ? 'high' : 'low', review: 'https://example.invalid/review', clip: '', name: 'דמו' }) });
    if (/"note"/.test(body)) notes.push(body);
    return rt.fulfill({ contentType: 'application/json', body: '{"ok":true}' });
  });
  await pg.goto(base + '/feedback.html?t=00000000-0000-4000-8000-000000000000');
  await pg.waitForSelector('#s1:not([hidden])');
  await pg.click(`#nps button:text-is("${nps}")`);
  await pg.click(`#exp button:text-is("${exp}")`);
  await pg.click('#go');
  await pg.waitForSelector('#s-text:not([hidden])');
  ok((await pg.$('#skipNote')) === null, `scores ${nps}/${exp}: no skip button`);
  ok((await pg.$eval('#toGoogle', e => !e.hidden)) === wantGoogle, `scores ${nps}/${exp}: the Google button on the text screen is ${wantGoogle ? 'shown' : 'hidden'}`);
  await pg.click('#sendNote');
  await pg.waitForTimeout(250);
  ok(await pg.$eval('#s-text', e => !e.hidden), `scores ${nps}/${exp}: empty text does not continue`);
  ok(notes.length === 0, `scores ${nps}/${exp}: nothing is sent for an empty text`);
  await pg.fill('#note', 'היה בסדר גמור');
  await pg.click('#sendNote');
  await pg.waitForTimeout(500);
  ok(notes.length === 1, `scores ${nps}/${exp}: the text is sent once`);
  ok((await pg.$eval('#s-google', e => !e.hidden)) === wantGoogle, `scores ${nps}/${exp}: Google step ${wantGoogle ? 'shown' : 'not shown'}`);
  if (!wantGoogle) ok(await pg.$eval('#s-done', e => !e.hidden), `scores ${nps}/${exp}: ends on the thank-you screen`);
  await pg.close();
}
await run(7, 4, false);
await run(4, 6, false);
await run(5, 5, false);
await run(6, 6, true);
await run(10, 9, true);
{ /* high score: the second button goes straight to the Google step, no text sent */
  const pg = await b.newPage({ viewport: { width: 390, height: 844 } }); let n = 0;
  await pg.route(u => !u.href.startsWith(base), rt => { const body = rt.request().postData() || ''; if (/"nps"/.test(body)) return rt.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, route: 'high', review: 'https://example.invalid/review', clip: '' }) }); if (/"note"/.test(body)) n++; return rt.fulfill({ contentType: 'application/json', body: '{"ok":true}' }); });
  await pg.goto(base + '/feedback.html?t=00000000-0000-4000-8000-000000000000');
  await pg.click('#nps button:text-is("9")'); await pg.click('#exp button:text-is("8")'); await pg.click('#go');
  await pg.waitForSelector('#s-text:not([hidden])'); await pg.click('#toGoogle'); await pg.waitForTimeout(300);
  ok(await pg.$eval('#s-google', e => !e.hidden), 'high score: the Google button opens the Google step');
  ok(n === 0, 'high score: no empty text is sent');
  const h = await pg.$eval('#toGoogle', e => 0).catch(() => 0); void h;
  await pg.close();
}
await b.close();
srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
