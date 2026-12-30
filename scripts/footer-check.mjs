// Footer links before = after. node scripts/footer-check.mjs [base-ref, default staging]
// For every page that differs from the base ref: the list of (href, link text) inside its footer must be the same
// list, nothing added, nothing dropped, nothing renamed. Exit 0 only when every page matches.
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const ROOT = new URL('..', import.meta.url).pathname;
const base = process.argv[2] || 'staging';
const foot = h => (h.match(/<footer[\s>][\s\S]*?<\/footer>/g) || []).concat(h.match(/<p class="foot">[\s\S]*?<\/p>/g) || []).join('\n');
const links = h => [...foot(h).matchAll(/<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
  .map(m => m[1] + ' | ' + m[2].replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()).sort();
// 06/12/26 (Richard, accessibility law): the accessibility statement link is the one approved addition.
const MAY_ADD = ['negishut.html | הצהרת נגישות',
  // 30/12/26 (Richard): the events column lists all nine event types of the home grid; bar-mitzvah.html is now "בר מצווה"
  'bar-mitzvah.html | בר מצווה', 'bat-mitzvah.html | בת מצווה', 'brit.html | ברית/ה', 'yom-huledet.html | יום הולדת', 'hina.html | חינה', 'halaka.html | חלאקה', 'hafrashat-hala.html | הפרשת חלה', 'erua-iski.html | אירוע עסקי'];
const MAY_GO = ['bar-mitzvah.html | בר/בת מצווה'];   // renamed, see above
let bad = 0, checked = 0;
for (const f of readdirSync(ROOT).filter(f => f.endsWith('.html'))) {
  const now = readFileSync(ROOT + f, 'utf8');
  let was; try { was = execFileSync('git', ['-C', ROOT, 'show', base + ':' + f], { encoding: 'utf8', maxBuffer: 1 << 28 }); } catch (e) { continue; }
  if (was === now) continue;
  checked++;
  const A = links(was), B = links(now);
  const gone = A.filter((x, i) => !MAY_GO.includes(x) && (B.indexOf(x) < 0 || A.filter(y => y === x).length > B.filter(y => y === x).length));
  const added = B.filter(x => A.filter(y => y === x).length < B.filter(y => y === x).length && !MAY_ADD.includes(x));
  const ok = !gone.length && !added.length && A.filter(x => !MAY_GO.includes(x)).length === B.filter(x => !(MAY_ADD.includes(x) && !A.includes(x))).length;
  console.log(ok ? 'ok  ' : 'FAIL', f, A.length, '→', B.length, ok ? '' : JSON.stringify({ gone, added }));
  if (!ok) bad++;
}
console.log(bad ? 'FAILED ' + bad : 'all ' + checked + ' changed pages keep their footer links');
process.exit(bad || !checked ? 1 : 0);
