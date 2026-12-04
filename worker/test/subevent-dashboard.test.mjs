// node --test worker/test/subevent-dashboard.test.mjs — 04/11 the sub-event board uses the normal board's markup
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../dashboard.html', import.meta.url), 'utf8');
const block = html.slice(html.indexOf('SUBEV-HTML-START'), html.indexOf('/* SUBEV-HTML-END */')).replace(/^[^\n]*\n/, '');
const { subeventHtml, subevReminderLine } = new Function(block + '\nreturn { subeventHtml, subevReminderLine };')();
const sv = { name: 'שבת חתן · זגורי', parent: 'p-1', sent: 4, reminder: { at: '2026-11-05T10:00', started_at: '', completed_at: '', sent: 0 },
  counts: { with_stay: { guests: 1, people: 4 }, no_stay: { guests: 1, people: 2 }, no: { guests: 1 }, undecided: { guests: 0 }, no_reply: { guests: 1 }, total: 4 },
  guests: [
    { name: 'דנה', phone: '050-****-001', status: 'with_stay', status_he: 'מגיעים עם לינה', n: 4, at: '2026-11-04T11:00:00Z' },
    { name: 'אבי <b>', phone: '050-****-002', status: 'no', status_he: 'לא מגיעים', n: 0, at: '2026-11-04T12:00:00Z' },
    { name: 'משה', phone: '050-****-003', status: 'no_stay', status_he: 'מגיעים בלי לינה', n: 2, at: '' },
    { name: 'גיל', phone: '050-****-004', status: 'none', status_he: 'לא ענו', n: 0, at: '' }] };
const st = (o = {}) => ({ filter: 'all', sort: 'status', query: '', ...o });

test('same components as the normal board: kpis, filt chips, gsearch, rows-h, row + brand pills; no bare <table>', () => {
  const h = subeventHtml(sv, st());
  for (const cls of ['class="kpis"', 'class="kpi hi"', 'class="filters"', 'class="ic-chip filt is-on on"', 'class="gsearch"', 'class="rows-h"', 'class="row"', 'class="ic-chip ic-chip-yes pill yes"', 'class="ic-chip ic-chip-no pill no"', 'class="ic-chip ic-chip-wait pill wait"',   /* 29/11 round 4: chips are the shared .ic-chip */ 'class="row-p"', 'class="row-s"'])
    assert.ok(h.includes(cls), cls);
  assert.ok(!/<table/.test(h));
  for (const l of ['מגיעים עם לינה', 'מגיעים בלי לינה', 'לא מגיעים', 'אולי', 'מתלבטים']) assert.ok(h.includes('<div class="kpi-l">' + l + '</div>'), l);
  assert.ok(h.includes('<div class="kpi-v">4</div>'));   /* people with lodging */
  assert.ok(h.includes('050-****-001') && !/05\d{8}/.test(h), 'masked phones only');
  assert.ok(h.includes('אבי &lt;b&gt;'), 'escaped');
  assert.ok(h.includes('תזכורת: מתוכננת 05/11 מ-10:00'));
  assert.ok(/· ענו <bdi dir="ltr">04\/11 13:00<\/bdi>/.test(h), 'reply time shown (IL)');
});
test('filter, search, sort', () => {
  const only = subeventHtml(sv, st({ filter: 'no' })); assert.equal((only.match(/class="row"/g) || []).length, 1);
  const q = subeventHtml(sv, st({ query: 'משה' })); assert.equal((q.match(/class="row"/g) || []).length, 1);
  const qd = subeventHtml(sv, st({ query: '004' })); assert.ok(qd.includes('גיל') && (qd.match(/class="row"/g) || []).length === 1);
  const byN = subeventHtml(sv, st({ sort: 'n' })); assert.ok(byN.indexOf('דנה') < byN.indexOf('משה') && byN.indexOf('משה') < byN.indexOf('אבי'));
  const bySt = subeventHtml(sv, st()); assert.ok(bySt.indexOf('גיל') < bySt.indexOf('אבי'), 'no-reply before declined');
});
test('reminder line: planned / in progress / sent', () => {
  assert.equal(subevReminderLine({ at: '2026-11-05T10:00' }), 'תזכורת: מתוכננת 05/11 מ-10:00');
  assert.equal(subevReminderLine({ at: '2026-11-05T10:00', started_at: 'x', sent: 7 }), 'תזכורת: נשלחה 7 (בתהליך)');
  assert.equal(subevReminderLine({ at: '2026-11-05T10:00', started_at: 'x', completed_at: 'y', sent: 30 }), 'תזכורת: נשלחה 30');
  assert.equal(subevReminderLine({}), '');
});

/* 04/12 Zagori: the sub-event board loaded its data and stayed blank, because the loading outline (html.sk-wait, 29/11)
   was lifted only by the normal board's render. */
test('the sub-event board lifts the loading outline when it draws', () => {
  const fn = html.slice(html.indexOf('function renderSubevent(sv)'), html.indexOf('function trySubevent(tok)'));
  assert.ok(fn.length > 0 && fn.length < 3000, 'renderSubevent found');
  assert.ok(/IshurSkeleton\.done\(/.test(fn), 'IshurSkeleton.done is called in renderSubevent');
  assert.ok(fn.indexOf('IshurSkeleton.done(') < fn.indexOf('draw();'), 'before the first draw');
});

/* 04/12 Richard: a sub-event link must open like every other board, not after a full load */
test('a sub-event link opens straight to its own board: known on the device, last screen kept without the full list', () => {
  const helpers = html.slice(html.indexOf('function subKey(tok)'), html.indexOf('function trySubevent(tok)'));
  const store = new Map(), localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const { subMark, subKnown, subKeep, subKey } = new Function('localStorage', helpers + '\nreturn { subMark, subKnown, subKeep, subKey };')(localStorage);
  const tok = 'ab699ac0-7a64-4a9a-abd3-0d541ad5041a';
  assert.equal(subKnown(tok), null, 'unknown link: the normal path');
  subMark(tok); assert.deepEqual(subKnown(tok), {}, 'marked by the parent board, nothing to paint yet');
  const big = { ...sv, token: tok, guests: Array.from({ length: 195 }, (_, i) => ({ name: 'א' + i, phone: '050-****-' + String(i).padStart(3, '0'), status: 'none', n: 0, at: '' })) };
  subKeep(tok, big);
  const kept = subKnown(tok);
  assert.equal(kept.name, sv.name); assert.deepEqual(kept.counts, sv.counts); assert.equal(kept.guests.length, 15, 'only the first screen stays on the device');
  assert.ok(!/05\d{8}/.test(store.get(subKey(tok))), 'no full phone on the device');
  assert.equal(big.guests.length, 195, 'the live copy is not cut');
  subMark(tok); assert.equal(subKnown(tok).guests.length, 15, 'marking again never wipes the kept screen');
  const entry = html.slice(html.indexOf('var subFirst = token ? subKnown(token) : null;'), html.indexOf('/* 28/11 board-speed: the sections fold'));
  assert.ok(entry.length > 0 && !/IshurSkeleton\.wait|loadData\(\{ token: token \}, false\);\s*\}\s*else if \(token\) \{\s*$/.test(entry.split('trySubevent')[0]), 'no normal-board outline and no normal-board request first');
  assert.ok(/renderSubLinks[\s\S]{0,700}subMark\(x\.token\)/.test(html), 'the parent board marks its sub-events');
});

/* 04/12 Richard: "מה זה מתוזמן" on a board whose message went out a month ago → "תסמן אותם כמתלבטים" */
test('after the send is complete, a guest it never reached is מתלבטים, not מתוזמן לשליחה', async () => {
  const { summarizeShabbat } = await import('../subevent.js');
  const rows = [{ phone: '972501111111', name: 'א' }, { phone: '972502222222', name: 'ב' }];
  const tried = new Set(['972501111111']);
  const open = summarizeShabbat(rows, {}, tried), done = summarizeShabbat(rows, {}, tried, true);
  assert.equal(open.guests[1].status_he, 'מתוזמן לשליחה'); assert.equal(open.counts.scheduled.guests, 1); assert.equal(open.counts.no_reply.guests, 1);
  assert.equal(done.guests[1].status, 'none'); assert.equal(done.guests[1].status_he, 'מתלבטים');
  assert.equal(done.counts.scheduled.guests, 0); assert.equal(done.counts.no_reply.guests, 2); assert.equal(done.counts.total, 2);
  const h = subeventHtml({ ...sv, counts: { ...sv.counts, scheduled: { guests: 0 } } }, st());
  assert.ok(!h.includes('מתוזמן לשליחה') && !h.includes('לא נשלח'), 'no such card or chip when nobody is scheduled');
});

/* 04/12 Richard: "תעיף את זה" — no sent-count line on the client's sub-event board */
test('the board never prints how many the message or the reminder went out to', () => {
  const done = subeventHtml({ ...sv, sent: 176, reminder: { at: '2026-11-05T10:00', started_at: 'x', completed_at: 'y', sent: 139 } }, st());
  assert.ok(!/יצאה ל-|תזכורת: נשלחה|176|139/.test(done));
  const planned = subeventHtml({ ...sv, sent: 176 }, st());
  assert.ok(planned.includes('תזכורת: מתוכננת 05/11 מ-10:00') && !/יצאה ל-|176/.test(planned));
});
