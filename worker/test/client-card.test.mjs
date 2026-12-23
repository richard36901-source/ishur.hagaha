/* 22/12 the client card (next/clients.html) and its list: the computing half of assets/client-card.js, and the page's wiring.
   The browser half is scripts/client-card-check.mjs. All names here are made up. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const SRC = read('assets/client-card.js');
const NOW = Date.parse('2026-12-22T10:00:00Z');   /* 22/12/26 noon in Israel */
function card() { const w = { Intl, Date, Promise }; w.window = w; vm.runInNewContext(SRC, w); return w.IshurClientCard; }
const tok = (i) => (String(i).padStart(2, '0') + 'ab').repeat(4) + 'c0ffee00c0ffee00c0ffee00';
const t8 = (i) => tok(i).slice(0, 8);
const H = (i) => '9725000001' + String(i).padStart(2, '0');
const JOURNAL = { ok: true, staff: [1, 2, 3].map(i => ({ phone: H(i), name: 'דיילת בדיקה ' + i })), events: [
  { tok8: t8(1), date: '2027-01-03', need: 2, assigned: [H(1)], name: 'אירוע בדיקה 1', city: 'עיר בדיקה' },
  { tok8: t8(2), date: '2026-12-27', need: 1, assigned: [] },
  { tok8: t8(4), date: '2027-01-21', need: 1, assigned: [H(3)] },
  { tok8: t8(5), date: '2026-12-22', need: 1, assigned: [] },
  { tok8: t8(6), date: '2026-12-20', need: 1, assigned: [] },
  { tok8: t8(1), date: '2027-02-01', need: 9, assigned: [] }] };   /* a second row of the same event is ignored */
const E = (i, date, more) => Object.assign({ token: tok(i), date, client: 'לקוח בדיקה ' + i }, more || {});
const plain = (v) => JSON.parse(JSON.stringify(v));

test('before the staff module answered, nothing is known and nothing is shown', () => {
  const C = card();
  assert.equal(C.state(), 'none');
  assert.equal(C.info(E(1, '2027-01-03'), NOW), null);
  assert.equal(C.needs(E(1, '2027-01-03'), {}, NOW), null);
  assert.equal(C.hostBlock(E(1, '2027-01-03'), NOW), '');
  assert.equal(C._take({ ok: false }), false);
  assert.equal(C._take({ ok: true }), false, 'an answer without events is not an answer');
  assert.equal(C.state(), 'none');
});

test('what the staff module knows about an event: ordered, assigned, missing, days to go', () => {
  const C = card(); assert.equal(C._take(JOURNAL), true); assert.equal(C.state(), 'ok');
  const a = C.info(E(1, '2027-01-03'), NOW);
  assert.deepEqual(plain([a.tok8, a.date, a.need, a.missing, a.days, a.assigned]), [t8(1), '2027-01-03', 2, 1, 12, [{ phone: H(1), name: 'דיילת בדיקה 1' }]]);
  assert.equal(C.info(E(3, '2027-01-16'), NOW).need, 0, 'an event the staff module does not list ordered no hostess');
  assert.equal(C.stripHost(C.info(E(1, '2027-01-03'), NOW)), 'חסרה 1');
  assert.equal(C.stripHost(C.info(E(4, '2027-01-21'), NOW)), 'שויכו 1 מתוך 1');
  assert.equal(C.stripHost(C.info(E(3, '2027-01-16'), NOW)), 'לא הוזמנו');
});

test('which rows need a hostess, and the label on the row', () => {
  const C = card(); C._take(JOURNAL);
  assert.deepEqual(plain(C.needs(E(1, '2027-01-03'), {}, NOW)), { missing: 1, days: 12, urgent: false, label: 'חסרה דיילת' });
  assert.deepEqual(plain(C.needs(E(2, '2026-12-27'), {}, NOW)), { missing: 1, days: 5, urgent: true, label: 'חסרה דיילת · עוד 5 ימים' });
  assert.equal(C.needs(E(5, '2026-12-22'), {}, NOW).label, 'חסרה דיילת · היום');
  assert.equal(C.needs(E(4, '2027-01-21'), {}, NOW), null, 'all assigned');
  assert.equal(C.needs(E(3, '2027-01-16'), {}, NOW), null, 'none ordered');
  assert.equal(C.needs(E(6, '2026-12-20'), {}, NOW), null, 'a past event is never chased');
  assert.equal(C.needs(E(2, '2026-12-27', { cancelled: true }), {}, NOW), null);
  assert.equal(C.needs(E(2, '2026-12-27'), { hold: true }, NOW), null);
  assert.equal(C.label(1, 7), 'חסרה דיילת · עוד 7 ימים'); assert.equal(C.label(1, 1), 'חסרה דיילת · מחר');
  assert.equal(C.label(2, null), 'חסרות 2 דיילות'); assert.equal(C.label(3, 2), 'חסרות 3 דיילות · עוד 2 ימים');
  const j8 = plain(JOURNAL); j8.events.push({ tok8: t8(8), date: '2026-12-29', need: 1, assigned: [] }, { tok8: t8(9), date: '2026-12-30', need: 1, assigned: [] }); C._take(j8);
  assert.equal(C.needs(E(8, '2026-12-29'), {}, NOW).urgent, true, 'exactly 7 days is urgent');
  assert.equal(C.needs(E(9, '2026-12-30'), {}, NOW).urgent, false, '8 days is not');
});

test('default order: rows that need a hostess first, the nearest first; the rest keep their order', () => {
  const C = card(); C._take(JOURNAL);
  const rows = [E(3, '2027-01-16'), E(1, '2027-01-03'), E(4, '2027-01-21'), E(5, '2026-12-22'), E(2, '2026-12-27')];
  const out = plain(C.sortFirst(rows, (e) => C.needs(e, {}, NOW))).map(e => e.token.slice(0, 2));
  assert.deepEqual(out, ['05', '02', '01', '03', '04']);
});

test('a column sort: both directions, rows with no value last, equal rows keep their order', () => {
  const C = card();
  const R = [
    { token: 'a', client: 'גלית', date: '2027-01-10', paid_at: '2026-12-03', sum: '300', plan: 'פרו', tier: '300', guests: 10, confirmed: 4 },
    { token: 'b', client: 'אבי', date: '', paid_at: '', sum: '', plan: '', guests: 0 },
    { token: 'c', client: 'בני', date: '2026-12-25', paid_at: '2026-12-05T10:00:00Z', sum: '1,200', plan: 'בסיס', tier: '150', guests: 10, confirmed: 9 },
    { token: 'd', client: 'דנה', date: '2027-03-01', paid_at: '2026-12-01', sum: 300, plan: 'פרו', tier: '150', guests: 10, confirmed: 0 }];
  const o = (k, dir, st) => C.sortRows(R, k, dir, st).map(e => e.token).join('');
  assert.equal(o('date', 'asc'), 'cadb', 'nearest first, no date last');
  assert.equal(o('date', 'desc'), 'dacb', 'farthest first, no date still last');
  assert.equal(o('closed', 'asc'), 'dacb'); assert.equal(o('closed', 'desc'), 'cadb');
  assert.equal(o('paid', 'asc'), 'adcb', 'equal sums keep their order'); assert.equal(o('paid', 'desc'), 'cadb');
  assert.equal(o('name', 'asc'), 'bcad'); assert.equal(o('name', 'desc'), 'dacb');
  assert.equal(o('rsvp', 'asc'), 'dacb', 'a client with no list is last'); assert.equal(o('rsvp', 'desc'), 'cadb');
  assert.equal(o('pack', 'asc'), 'cdab', 'the package name, then its size');
  assert.equal(o('state', 'asc', (e) => ({ a: 'ב', b: 'א', c: 'ג', d: 'א' })[e.token]), 'bdac');
  assert.equal(o('nope', 'asc'), 'abcd', 'an unknown column changes nothing');
  assert.equal(R.map(e => e.token).join(''), 'abcd', 'the list given is not changed');
});

test('who is free on the date: not on this event, not off that day, not on another event that day', () => {
  const C = card(); C._take(JOURNAL);
  const i = C.info(E(1, '2027-01-03'), NOW);
  const team = { ok: true, people: [1, 2, 3, 4, 5].map(n => ({ pid: 'h' + H(n), role: 'hostess', name: 'דיילת בדיקה ' + n })).concat([{ pid: 'c972500000999', role: 'caller', name: 'נציג בדיקה' }]),
    shifts: [{ kind: 'hostess', pid: 'h' + H(4), date: '2027-01-03', tok8: 'ffff0000' }, { kind: 'hostess', pid: 'h' + H(5), date: '2027-01-04', tok8: 'ffff0001' }, { kind: 'hostess', pid: 'h' + H(2), date: '2027-01-03', tok8: t8(1) }],
    avail: { ['h' + H(3)]: { '2027-01-03': { state: 'off' } }, ['h' + H(5)]: { '2027-01-03': { state: 'ranges', ranges: [['18:00', '23:00']] } } } };
  assert.deepEqual(plain(C.freeOf(team, i)).map(p => p.phone), [H(2), H(5)], '1 is on the event, 3 is off, 4 is on another event; 5 marked hours (not a day off); a caller is not a hostess');
  assert.equal(C.freeOf(null, i), null); assert.equal(C.freeOf({ ok: false }, i), null, 'a failed read is not "nobody is free"');
});

test('the next send and the open items of the strip', () => {
  const C = card(); C._take(JOURNAL);
  const sends = [{ label: 'הזמנה', date: '2026-12-10', status: 'sent' }, { label: 'תודה', date: '2027-01-04', status: 'scheduled' }, { label: 'תזכורת', date: '2026-12-24', status: 'scheduled' }, { label: 'ישן', date: '2026-12-01', status: 'scheduled' }];
  assert.deepEqual(plain(C.nextSend(sends, NOW)), { label: 'תזכורת', date: '2026-12-24', state: 'scheduled', state_he: 'מתוזמן' });
  assert.equal(C.nextSend(sends.concat([{ label: 'סבב שיחות', date: '2026-12-22', status: 'running' }]), NOW).state_he, 'בתהליך', 'a send in progress comes first');
  assert.equal(C.nextSend([{ label: 'הזמנה', date: '2026-12-10', status: 'sent' }], NOW), null);
  assert.deepEqual(plain(C.SEND_HE), { sent: 'בוצע', running: 'בתהליך', scheduled: 'מתוזמן', passed: 'עבר' }, 'the round status terms');
  const e = E(2, '2026-12-27', { file_uploaded: true });
  const keys = (fl, x) => plain(C.attention(e, fl, Object.assign({ now: NOW }, x))).map(a => a.key);
  assert.deepEqual(keys({ active: true }, {}), [], 'nothing open: the cell is hidden');
  assert.deepEqual(keys({ active: true, hold: true }, { payWait: true, host: C.needs(e, {}, NOW), invitePending: true }), ['hold', 'unpaid', 'host', 'wording'], 'most urgent first');
  assert.deepEqual(keys({ active: true }, { host: { urgent: false, label: 'חסרה דיילת' }, stdPending: true }), ['std-wording', 'host'], 'a missing hostess more than 7 days out waits behind a wording at Meta');
  assert.deepEqual(plain(C.attention(Object.assign({}, e, { cancelled: true }), { hold: true }, { now: NOW })), [], 'a cancelled event has no open items');
  assert.equal(C.attention(E(2, '2026-12-27', { file_uploaded: false }), { active: true }, { now: NOW })[0].text, 'אין רשימת מוזמנים');
});

test('the hostess block of the card', () => {
  const C = card(); C._take(JOURNAL);
  const none = C.hostBlock(E(3, '2027-01-16'), NOW);
  assert.match(none, /לא הוזמנו דיילות/); assert.match(none, /data-cc="host-add">הוספה</); assert.doesNotMatch(none, /host-pick/);
  const part = C.hostBlock(E(1, '2027-01-03'), NOW);
  assert.match(part, /data-host="count">1 מתוך 2</); assert.match(part, /דיילת בדיקה 1/); assert.match(part, /data-cc="host-rm" data-phone="972500000101"/); assert.match(part, />שיוך דיילת</);
  const full = C.hostBlock(E(4, '2027-01-21'), NOW);
  assert.match(full, /1 מתוך 1/); assert.doesNotMatch(full, /host-pick/, 'nothing to assign when all are assigned');
  const j = plain(JOURNAL); j.staff[0].name = '<img src=x onerror=1>'; C._take(j);
  assert.doesNotMatch(C.hostBlock(E(1, '2027-01-03'), NOW), /<img/, 'a name is escaped');
});

test('the write goes to the staff module only, never forces, and its answer wins over a lagging read', async () => {
  const C = card(); C._take(JOURNAL);
  assert.equal((SRC.match(/api\('crew', \{ action: 'host-assign'/g) || []).length, 1, 'one place writes an assignment');
  assert.doesNotMatch(SRC, /force\s*:/, '`force` is never sent');
  assert.deepEqual([...new Set([...SRC.matchAll(/\bapi\('([^']+)'/g)].map(m => m[1]))].sort(), ['crew', 'journalHostess'], 'the file calls the staff module only: no other write door, no send route');
  assert.deepEqual([...SRC.matchAll(/api\('journalHostess', (\{[^}]*\})/g)].map(m => m[1]), ['{ live: 1 }'], 'the journal route is read only from here (its own `assign` write is not used)');
  assert.doesNotMatch(SRC, /\bfetch\(|XMLHttpRequest|sendBeacon/, 'no request goes around the page caller');
  /* the answer of a write is kept for two minutes over what a read says (KV list() lags its own writes) */
  const sent = [];
  const api = (name, body) => { sent.push([name, body]); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, assigned: [H(2)] }) }); };
  /* pick()/remove() need a page; the write itself is reached through remove() with a confirm that says yes */
  const e = E(2, '2026-12-27');
  const ok = await C.remove(e, H(9), { api, toast() {}, done() {}, confirm: () => Promise.resolve(true) });
  assert.equal(ok, true);
  assert.deepEqual(plain(sent[0]), ['crew', { action: 'host-assign', pid: 'h' + H(9), tok8: t8(2), date: '2026-12-27', name: 'לקוח בדיקה 2', city: '', on: false }]);
  C._take(JOURNAL);   /* a read that still says "nobody" */
  assert.deepEqual(plain(C.info(e).assigned.map(a => a.phone)), [H(2)], 'the write answer wins');
  const no = await C.remove(e, H(2), { api, toast() {}, done() {}, confirm: () => Promise.resolve(false) });
  assert.equal(no, false); assert.equal(sent.length, 1, 'declined: nothing is written');
});

test('the frame of the lead card and the client card is written once, in assets/card-frame.css', () => {
  const css = read('assets/card-frame.css'), cl = read('next/clients.html'), ld = read('next/leads.html');
  assert.match(css, /\.lu,\.pop\.mg\{width:var\(--cf-w\);max-width:var\(--cf-max\);height:var\(--cf-h\);max-height:none;border-radius:var\(--cf-r\)\}/);
  assert.match(css, /\.lu-bg,\.pop-bg\{padding:var\(--cf-pad\)\}/);
  assert.match(css, /\.lu-hrow,\.pop\.mg>\.mg-h\{min-height:var\(--cf-head\)\}/);
  assert.match(css, /--cf-w:92vw;--cf-max:1600px;--cf-h:90vh;[^}]*--cf-pad:24px;--cf-r:8px;--cf-head:65px/, 'the lead card kept its numbers');
  for (const [name, html] of [['clients', cl], ['leads', ld]]) assert.match(html, /<link rel="stylesheet" href="\/assets\/card-frame\.css\?v=[0-9a-f]{8}">/, name);
  /* the two pages keep the look of their card and none of its frame: no width, height or radius on .pop.mg / .lu, here or in the phone block */
  const rules = (html, sel) => [...html.slice(html.indexOf('<style>'), html.lastIndexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].split(',').some(x => x.trim() === sel)).map(m => m[2]);
  for (const [name, html, sel] of [['clients', cl, '.pop.mg'], ['leads', ld, '.lu']]) {
    const rs = rules(html, sel); assert.ok(rs.some(r => /box-shadow:/.test(r)), name + ': the main ' + sel + ' rule is found');
    assert.deepEqual(rules('<style>.a,' + sel + '{color:red;max-width:9px}</style>', sel).map(r => /(^|;)\s*(width|max-width|height|max-height|border-radius)\s*:/.test(r)), [true], 'the rule finder sees a size when there is one');
    for (const r of rs) assert.doesNotMatch(r, /(^|;)\s*(width|max-width|height|max-height|border-radius)\s*:/, name + ': ' + sel + '{' + r + '}');
  }
  assert.doesNotMatch(cl, /\.pop-bg\{[^}]*padding/); assert.doesNotMatch(ld, /\.lu-bg\{[^}]*padding/);
});

test('the page: four tabs, the hooks the handlers and the wording editor rely on, the staff module as the one source', () => {
  const cl = read('next/clients.html');
  assert.match(cl, /var MG_CATS = \[\['overview', 'סקירה'\], \['sends', 'שליחות והודעות'\], \['pay', 'תשלומים ותוספות'\], \['client', 'לקוח ומסמכים'\]\];/);
  assert.match(cl, /var popCat = 'overview';/);
  assert.match(cl, /<div class="card pop mg" data-t="' \+ esc\(t\) \+ '" role="dialog" aria-modal="true" aria-labelledby="mgTitle">/, 'the handlers find the event by .card[data-t]');
  /* the wording editor of every message (assets/event-wording.js, the other branch): its host is in the "שליחות והודעות" tab and is mounted once */
  const sendsTab = cl.slice(cl.indexOf("      P('sends',"), cl.indexOf("      P('pay',"));
  assert.match(sendsTab, /G\('נוסח אישי להודעות', '<div data-ewhost /, 'the host of the wording editor is in the sends tab');
  assert.equal(cl.split('data-ewhost').length - 1, 2, 'one host, one mount');
  assert.match(cl, /var ewh = bg\.querySelector\('\[data-ewhost\]'\); if \(ewh && window\.IshurWording\) IshurWording\.mount\(ewh, \{ token: t, adminKey: adminKey, staff: true,/);
  assert.match(cl, /<script src="\/assets\/event-wording\.js\?v=[0-9a-f]{8}"><\/script>/);
  assert.match(cl, /<script src="\/assets\/client-card\.js\?v=[0-9a-f]{8}"><\/script>/);
  assert.doesNotMatch(cl, /journal-hostess|journalHostess|host-assign/, 'the page reads and writes hostesses only through assets/client-card.js');
  assert.match(cl, /<details class="mg-more fold mg-dzone" data-more="dz" id="mgDz"/, 'the danger zone is a closed fold');
  const dz = cl.slice(cl.indexOf('id="mgDz"'), cl.indexOf("'</details>') +", cl.indexOf('id="mgDz"')));
  for (const k of ['data-act="clear-sends"', 'data-act="reset"', 'data-act="active"', 'data-act="hold"', 'data-ops="cancel"', 'stopBtns']) assert.ok(dz.includes(k), k + ' is in the danger zone');
  /* 23/12 Richard: the default order is the closing order (newest on top), always; no row is moved up and no sort is remembered */
  assert.doesNotMatch(cl, /IshurClientCard\.sortFirst\(/, 'rows that need a hostess are not moved up');
  assert.doesNotMatch(cl, /localStorage\.(getItem|setItem)\('ishur_clients_sort'/, 'a chosen sort is not remembered between visits');
  assert.match(cl, /events = \(d\.events \|\| \[\]\)\.slice\(\)\.sort\(function \(a, b\) \{ return when\(b\) - when\(a\); \}\);/, 'the list arrives newest closing first');
  assert.match(cl, /<input type="hidden" id="fActive" value="all">/); assert.doesNotMatch(cl, /<select id="fActive"/, 'one filter control');
});
