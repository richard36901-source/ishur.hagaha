/* 24/11/2026 Shalev: the team can freeze an event's sends or cancel its send dates from the client card. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const at = src.indexOf("if (flag === 'clearsends') {"), block = src.slice(at, at + 2600);

test('cancelling the send dates clears only rounds that have not gone out, and sends nothing', () => {
  assert.ok(at > 0);
  assert.match(src, /const EVENT_FLAGS = \[[^\]]*'clearsends'/);
  assert.ok(block.includes("[[1, 'AN', 39], [2, 'AO', 40], [3, 'AP', 41]]"));
  assert.ok(block.includes('if (await env.RATE.get(`wave:${token}:${n}`)) { kept.push'));
  assert.ok(block.includes("values: [['']]"));
  assert.ok(!/sendText|sendClient|sendTemplate|ishur_bitul|אירועים!AB/.test(block), 'it is not the cancel flag: no message, the event is not marked cancelled');
});

test('the client is not nudged to "finish the settings" after the team removed the dates on purpose', () => {
  assert.ok(block.includes("env.RATE.put('sendsoff:' + token"));
  const s055 = src.indexOf('stage 0.55'), nudge = src.indexOf("'ishur_tzikoret_kovetz'", s055), guard = src.indexOf("env.RATE.get('sendsoff:' + token)", s055);
  assert.ok(guard > s055 && guard < nudge);
});

test('both client screens offer freeze and cancel-dates; freeze does not mark the client inactive', () => {
  for (const f of ['../../clients.html', '../../next/clients.html']) {
    const h = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(h.includes('data-act="freeze"') && h.includes('data-act="clear-sends"'), f);
    const a = h.indexOf("act === 'freeze'"), e = h.indexOf("act === 'clear-sends'");
    assert.ok(a > 0 && e > a);
    assert.ok(!h.slice(a, e).includes('client-active'), f);
    assert.ok(h.slice(e, e + 1200).includes("flag: 'clearsends', on: true"), f);
  }
});

test('24/11 the board offers the extra send only to guests who have not answered, priced by their number', () => {
  const h = fs.readFileSync(new URL('../../dashboard.html', import.meta.url), 'utf8');
  const a = h.indexOf('function askScope()'), body = h.slice(a, a + 2600);
  assert.ok(a > 0);
  assert.ok(!body.includes('data-scope="all"'), 'no "to everybody" choice');
  assert.ok(body.includes('data-scope="unanswered"') && body.includes("un.n + ' מוזמנים · ₪' + un.price"));
  assert.ok(body.includes('if (!un || !un.n)'));
  assert.ok(h.includes("priceOf(k, (k === 'extra_send' || k === 'extrasend') ? 'unanswered' : 'all')"));
});

test('25/11 the host can mark a guest undecided by hand, like coming / not coming', () => {
  const h = fs.readFileSync(new URL('../../dashboard.html', import.meta.url), 'utf8');
  assert.ok(h.includes('data-do="maybe"') && h.includes("save('מתלבט', 0, b)") && h.includes("outcome === 'מתלבט' ? 'undecided'"));
  assert.ok(src.includes("b.outcome === 'מתלבט' ? 'מתלבט' : 'מגיע'"));
});

test('25/11 a confirmed guest still has the manual-change button on the board', () => {
  const h = fs.readFileSync(new URL('../../dashboard.html', import.meta.url), 'utf8');
  /* 29/11 round 4: the row is a grid — the table box is the cell .row-t, the ⋯ button the cell .row-m right after it (the button is the shared .ic-btn) */
  const a = h.indexOf("var tbl = '<span class=\"row-t\">' + (g.status === 'confirmed' && g.id"), b = h.slice(a, a + 1100);
  assert.ok(a > 0 && /class="[^"]*\bmore more-c"/.test(b) && b.includes('<span class="row-m">') && b.includes("(g.id && !over ?") && b.includes("g.status === 'confirmed' ? 'שינוי סטטוס'"), 'the button sits next to the table box, also for a confirmed guest, not after the event');
});
