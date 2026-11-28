// node scripts/build-legacy-terms.mjs [--check]
// Writes assets/i18n/legacy/<lang>.json: for an event kept on the pre-26/11 wording (assets/terms.js, worker/terms.js)
// the page writes the OLD Hebrew texts, and i18n.js translates by the Hebrew text. This file gives those old texts
// their translations. Nothing is translated here:
//   1. the old translations come from git history: every key of assets/i18n/<lang>.json and every ROWS line of
//      assets/i18n.js that the terminology commits (e936a6a^ → 8504aad, 26/11) removed or changed;
//   2. a form the page builds from a piece and a number (assets/terms.js I18N_FORMS) and an old text that history does
//      not hold take the translation the SAME status has today (old "מתלבטים 3" = today's "אולי 3");
//   3. the bare status word "מתלבטים" means "no answer yet" in today's dictionaries; on a legacy board the same Hebrew
//      means "not sure". Every current key where it stands as a piece of its own ("מתלבטים", "מתלבטים · 12",
//      "2 מקומות · מתלבטים") is shadowed: with the translation of its "אולי" twin when there is one, else with the
//      Hebrew itself (stays Hebrew, never the wrong meaning). Whole phrases ("תזכורת למתלבטים") are current wording
//      only and are left alone.
// --check: build in memory and fail when the files on disk differ (run after a dictionary change).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
const root = new URL('..', import.meta.url).pathname;
const BEFORE = 'e936a6a^', AFTER = '8504aad';
const LANGS = ['en', 'fr', 'es', 'yi', 'ar', 'ru', 'pt', 'am'];
const IDX = { en: 1, fr: 2, es: 3, yi: 4, ar: 5, ru: 6 };   /* the ROWS columns of assets/i18n.js */
const git = (...a) => execFileSync('git', ['-C', root, ...a], { maxBuffer: 1 << 28 }).toString();
const NUM = /\d+(?:[.,:\/]\d+)*/g;
const norm = s => s.replace(NUM, '{n}');

function rowsOf(src) {
  const a = src.indexOf('var ROWS = ['), b = src.indexOf('\n  ];', a);
  if (a < 0 || b < 0) throw new Error('ROWS not found in i18n.js');
  return vm.runInNewContext('(' + src.slice(a + 'var ROWS = '.length, b + 4) + ')');
}
const rowsOld = rowsOf(git('show', `${BEFORE}:assets/i18n.js`)), rowsAft = rowsOf(git('show', `${AFTER}:assets/i18n.js`));
const rowsNow = rowsOf(fs.readFileSync(path.join(root, 'assets/i18n.js'), 'utf8'));
const aftRow = new Map(rowsAft.map(r => [r[0], r])), nowRow = new Map(rowsNow.map(r => [r[0], r]));

/* the page's own table */
const sandbox = { window: {}, document: { currentScript: null, documentElement: { setAttribute() {}, removeAttribute() {} } } };
vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/terms.js'), 'utf8'), sandbox);
const T = sandbox.window.IshurTerms;
const pagePairs = Object.entries(T._old).map(([k, v]) => [k.replace(/@\w+$/, '').replace(/\s+/g, ' ').trim(), v.replace(/\s+/g, ' ').trim()]);
const forms = T._forms.map(f => [...f]);

/* a value with its numbers as {n}, the way a ROWS line is written; null when the numbers do not line up */
function tplOf(he, v) {
  const nums = he.match(NUM) || []; let out = v, from = 0;
  for (const n of nums) { const at = out.indexOf(n, from); if (at < 0) return null; out = out.slice(0, at) + '{n}' + out.slice(at + n.length); from = at + 3; }
  return out;
}
/* today's translation of a current text (exact, or by its {n} form) */
function current(lang, json, key) {
  const i = IDX[lang];
  if (i && nowRow.has(key)) return nowRow.get(key)[i];
  if (typeof json[key] === 'string' && json[key]) return json[key];
  if (!key.includes('{n}')) return null;
  for (const k of Object.keys(json)) if (norm(k) === key && typeof json[k] === 'string') { const t = tplOf(k, json[k]); if (t) return t; }
  return null;
}

const report = [], out = {};
for (const lang of LANGS) {
  const before = JSON.parse(git('show', `${BEFORE}:assets/i18n/${lang}.json`)), after = JSON.parse(git('show', `${AFTER}:assets/i18n/${lang}.json`));
  const json = JSON.parse(fs.readFileSync(path.join(root, `assets/i18n/${lang}.json`), 'utf8'));
  const o = {}; const src = {};
  const put = (k, v, why) => { if (o[k] == null && typeof v === 'string' && v) { o[k] = v; src[k] = why; } };
  /* 1. history. ROWS first: on the board a ROWS line always won over the file. Code fragments that slipped into the old file are left out. */
  const i = IDX[lang];
  if (i) for (const r of rowsOld) { const a = aftRow.get(r[0]); if (!a || a[i] !== r[i]) put(r[0], r[i], 'history-rows'); }
  for (const k of Object.keys(before)) if (after[k] !== before[k] && !/' \+ |\|\| |function \(/.test(k)) put(k, before[k], 'history-file');
  /* 2. forms and page texts history does not hold → today's translation of the same status */
  for (const [nowForm, oldForm] of [...forms, ...pagePairs]) {
    if (o[oldForm] != null || o[norm(oldForm)] != null) continue;
    const t = current(lang, json, nowForm);
    if (t) put(oldForm, t, 'same-status'); else if (current(lang, json, oldForm) == null) report.push(`"${oldForm}"`);   /* no translation for it then or now: Hebrew, as its current twin is today */
  }
  /* 3. shadow today's bare "מתלבטים" */
  const bare = k => k.split(' · ').some(p => /^(\{n\}|\d+)?\s*מתלבטים\s*(\{n\}|\d+)?$/.test(p.trim()));
  const have = new Set(Object.keys(o).map(norm));
  const keysNow = new Set([...(i ? rowsNow.map(r => r[0]) : []), ...Object.keys(json)]);
  for (const k of keysNow) {
    if (!bare(k) || have.has(norm(k))) continue;
    const twin = current(lang, json, k.replace(/מתלבטים/g, 'אולי'));
    put(k, twin || k, twin ? 'shadow-twin' : 'shadow-hebrew'); have.add(norm(k));
  }
  out[lang] = o;
  const n = w => Object.values(src).filter(x => x === w).length;
  console.log(`${lang}: ${Object.keys(o).length} texts · history ${n('history-rows') + n('history-file')} · same status ${n('same-status')} · shadowed ${n('shadow-twin')} (+${n('shadow-hebrew')} kept Hebrew)`);
}
if (report.length) console.log('old texts with no translation in history or today (they stay Hebrew, like their current twins): ' + [...new Set(report)].join(' · '));

const dir = path.join(root, 'assets/i18n/legacy');
const body = lang => JSON.stringify(out[lang]) + '\n';
if (process.argv.includes('--check')) {
  const stale = LANGS.filter(l => { try { return fs.readFileSync(path.join(dir, l + '.json'), 'utf8') !== body(l); } catch { return true; } });
  if (stale.length) { console.error('legacy dictionaries are stale: ' + stale.join(', ') + ' — run node scripts/build-legacy-terms.mjs'); process.exit(1); }
  console.log('legacy dictionaries match');
} else {
  fs.mkdirSync(dir, { recursive: true });
  for (const l of LANGS) fs.writeFileSync(path.join(dir, l + '.json'), body(l));
  console.log('written: assets/i18n/legacy/{' + LANGS.join(',') + '}.json');
}
