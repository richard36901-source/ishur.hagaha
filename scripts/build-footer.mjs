// The site footer, one grid component for every public page (28/11/2026: "align it all properly").
// Run from the repo root:  node scripts/build-footer.mjs      (safe to run again: it replaces what it wrote)
// Each page keeps exactly the links it had; only the layout is shared. Check with scripts/footer-check.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
const ROOT = new URL('..', import.meta.url).pathname;

const WA_SVG = (() => { // the WhatsApp glyph already used on index.html, taken from the page itself
  const m = readFileSync(ROOT + 'index.html', 'utf8').match(/<svg width="1[46]" height="1[46]" viewBox="0 0 24 24" fill="currentColor"><path d="M17\.472[^"]+"\/><\/svg>/);
  if (!m) throw new Error('WhatsApp svg not found in index.html');
  return m[0].replace(/width="\d+" height="\d+"/, 'width="14" height="14" aria-hidden="true"');
})();

const CSS = `<style id="sf-css">
/* site footer grid — written by scripts/build-footer.mjs, edit there */
footer.sf{--sf-bg:var(--pine-deep,#0A2119);--sf-fg:rgba(248,244,234,.74);--sf-hi:#C7AE7A;--sf-t:#C7AE7A;--sf-line:rgba(199,174,122,.2);--sf-dim:rgba(248,244,234,.55);
  display:block;background:var(--sf-bg);color:var(--sf-fg);padding:2.6rem 1.5rem 0;margin:0;text-align:start;direction:rtl;
  font-size:.875rem;line-height:1.5;letter-spacing:0;text-transform:none;opacity:1;border-top:1px solid var(--sf-line)}
footer.sf--plain{--sf-bg:transparent;--sf-fg:var(--ink2,#4A554E);--sf-hi:var(--green,#0F4C35);--sf-t:var(--green,#0F4C35);--sf-line:var(--line,#E3E1D8);--sf-dim:var(--ink2,#4A554E);
  margin-top:2.4rem;padding:1.8rem 0 0}
footer.sf *{box-sizing:border-box}
.sf-in{max-width:1080px;margin:0 auto;display:grid;grid-template-columns:minmax(210px,1.5fr) repeat(var(--sf-n,4),minmax(0,1fr));gap:2rem 2rem;align-items:start}
.sf-brand{display:flex;flex-direction:column;align-items:flex-start;gap:1rem}
.sf-logo{display:flex;align-items:center;gap:.55rem;font-family:'Frank Ruhl Libre',serif;font-size:1.15rem;font-weight:600;line-height:1;color:var(--sf-t)}
.sf-logo img{width:30px;height:30px;object-fit:contain;display:block}
.sf-logo b{font-weight:inherit;color:var(--gold,#A8853C)}
footer.sf--plain .sf-logo b{color:var(--gold,#A8853C)}
.sf-apps{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}
.sf-apps-t{flex-basis:100%;font-size:.8rem;color:var(--sf-dim)}
footer.sf .sf-apps a{display:block;min-height:0;padding:0;line-height:0}
.sf-apps img{height:40px;width:auto;display:block}
.sf-soon{height:40px;display:inline-flex;align-items:center;padding:0 .8rem;border:1px solid rgba(199,174,122,.4);border-radius:6px;font-size:.8rem;color:var(--sf-fg);white-space:nowrap}
.sf-t{font-size:.8rem;font-weight:700;color:var(--sf-t);margin:0 0 .5rem;line-height:1.5}
.sf-col ul{list-style:none;margin:0;padding:0}
.sf-col li{margin:0;padding:0}
.sf-col li::before{content:none}
footer.sf a{color:var(--sf-fg);text-decoration:none;margin:0;opacity:1;font-size:.875rem;transition:color .2s}
footer.sf .sf-col a{display:inline-flex;align-items:center;gap:.4rem;min-height:32px}
footer.sf .sf-col a svg{width:14px;height:14px;flex:none;color:var(--sf-t)}
footer.sf a:hover{color:var(--sf-hi)}
footer.sf a:focus-visible{outline:2px solid var(--sf-hi);outline-offset:2px;border-radius:4px}
.sf-bar{max-width:1080px;margin:2.2rem auto 0;padding:1.1rem 0 1.3rem;border-top:1px solid var(--sf-line);font-size:.75rem;color:var(--sf-dim);text-align:start}
@media(max-width:860px){
  .sf-in{grid-template-columns:repeat(2,minmax(0,1fr));gap:1.8rem 1.2rem}
  .sf-brand{grid-column:1/-1}
}
@media(max-width:600px){
  footer.sf{padding:2rem 1.25rem 0}
  footer.sf--plain{padding:1.6rem 0 0}
  .sf-in{gap:1.4rem 1rem}
  .sf-t{margin-bottom:.1rem}
  footer.sf .sf-col a{display:flex;min-height:44px}
  footer.sf .sf-apps a{display:flex;align-items:center;min-height:44px}
  .sf-soon{height:44px}
  .sf-bar{margin-top:1.4rem}
}
</style>`;

const a = (href, text, extra = '') => `<li><a href="${href}"${extra}>${text}</a></li>`;
const col = (title, items) => `    <nav class="sf-col" aria-label="${title}">
      <div class="sf-t">${title}</div>
      <ul>
        ${items.join('\n        ')}
      </ul>
    </nav>`;
const logo = `<div class="sf-logo"><img src="assets/logo-gold.png" alt="לוגו" width="30" height="30" loading="lazy"><span>אישורי <b>הגעה</b></span></div>`;
const frame = (cls, n, brand, cols, bar) => `<!-- FOOTER:START (scripts/build-footer.mjs) -->
<footer class="${cls}">
  <div class="sf-in" style="--sf-n:${n}">
    <div class="sf-brand">
      ${brand.join('\n      ')}
    </div>
${cols.join('\n')}
  </div>
  <div class="sf-bar">${bar}</div>
</footer>
<!-- FOOTER:END -->`;

// 30/12/2026 (Richard): the events column lists all nine event types, in the order of the home page grid (.event-grid)
const EVENTS = [['hatuna', 'חתונה'], ['bar-mitzvah', 'בר מצווה'], ['bat-mitzvah', 'בת מצווה'], ['brit', 'ברית/ה'], ['yom-huledet', 'יום הולדת'], ['hina', 'חינה'], ['halaka', 'חלאקה'], ['hafrashat-hala', 'הפרשת חלה'], ['erua-iski', 'אירוע עסקי']];
// ── index.html: the full footer ──
const CITIES = [['tel-aviv', 'תל אביב'], ['jerusalem', 'ירושלים'], ['haifa', 'חיפה'], ['rishon-lezion', 'ראשון לציון'], ['petah-tikva', 'פתח תקווה'], ['netanya', 'נתניה'], ['beer-sheva', 'באר שבע'], ['ramat-gan', 'רמת גן']];
const HOME = frame('sf', 4, [
  logo,
  `<div class="sf-apps"><span class="sf-apps-t">האפליקציה שלנו</span><a href="https://apps.apple.com/il/app/id6837931770" target="_blank" rel="noopener" aria-label="הורדה מהאפסטור"><img src="https://toolbox.marketingtools.apple.com/api/v2/badges/download-on-the-app-store/black/he-il" alt="Download on the App Store" height="40"></a><span class="sf-soon">אנדרואיד · בקרוב</span></div>`,
], [
  col('שירותים', [a('dayalot.html', 'דיילות לאירוע'), a('sidurei-hoshava.html', 'סידורי הושבה'), a('shihot.html', 'שיחות למוזמנים'), a('kishur-kvutza.html', 'קישור לקבוצה'), a('matanot.html', 'מתנות באשראי'), a('hashvaa.html', 'השוואת מחירים')]),
  col('אירועים', EVENTS.map(([s, t]) => a(s + '.html', t))),
  col('ערים', CITIES.map(([s, t]) => a(s + '.html', t))),
  col('מידע', [a('faq.html', 'שאלות נפוצות'), a('terms.html', 'תנאי שימוש'), a('terms.html#privacy', 'פרטיות'), a('negishut.html', 'הצהרת נגישות'), `<li><a href="#" data-wa target="_blank" rel="noopener">${WA_SVG}וואטסאפ</a></li>`]),
], '© 2026 אישורי הגעה · ishur.io · כל הזכויות שמורות');

// ── the 15 landing pages (events, cities, services): their own link set ──
const LANDING = frame('sf', 3, [logo], [
  col('שירותים', [a('dayalot.html', 'דיילות'), a('sidurei-hoshava.html', 'סידורי הושבה'), a('shihot.html', 'שיחות למוזמנים'), a('kishur-kvutza.html', 'קישור לקבוצה'), a('matanot.html', 'מתנות באשראי'), a('hashvaa.html', 'השוואת מחירים')]),
  col('אירועים', EVENTS.map(([s, t]) => a(s + '.html', t))),
  col('מידע', [a('https://ishur.io/', 'דף הבית'), a('faq.html', 'שאלות נפוצות'), a('terms.html', 'תנאי שימוש'), a('negishut.html', 'הצהרת נגישות')]),
], '© 2026 אישורי הגעה · ishur.io');
const LANDING_PAGES = [...EVENTS.map(e => e[0]), 'dayalot', 'sidurei-hoshava', 'shihot', 'kishur-kvutza', 'matanot', ...CITIES.map(c => c[0])];

// ── faq.html, hashvaa.html: the small footer inside the page column, on the page's light surface ──
const FAQ = frame('sf sf--plain', 2, [logo], [
  col('שירותים', [a('dayalot.html', 'דיילות'), a('sidurei-hoshava.html', 'סידורי הושבה'), a('shihot.html', 'שיחות למוזמנים'), a('kishur-kvutza.html', 'קישור לקבוצה'), a('hashvaa.html', 'השוואת שירותים ומחירים')]),
  col('מידע', [a('terms.html', 'תקנון ופרטיות'), a('negishut.html', 'הצהרת נגישות')]),
], 'ishur.io · אישורי הגעה בוואטסאפ');
const HASHVAA = frame('sf sf--plain', 2, [logo], [
  col('שירותים', [a('dayalot.html', 'דיילות'), a('sidurei-hoshava.html', 'סידורי הושבה'), a('shihot.html', 'שיחות למוזמנים')]),
  col('מידע', [a('faq.html', 'שאלות נפוצות'), a('terms.html', 'תקנון ופרטיות'), a('negishut.html', 'הצהרת נגישות')]),
], 'ishur.io · אישורי הגעה בוואטסאפ');

const PAGES = { 'index.html': HOME, 'faq.html': FAQ, 'hashvaa.html': HASHVAA };
for (const p of LANDING_PAGES) PAGES[p + '.html'] = LANDING;

const OLD = [/<!-- FOOTER:START[\s\S]*?<!-- FOOTER:END -->/, /<footer>[\s\S]*?<\/footer>/, /<p class="foot">[\s\S]*?<\/p>/];
let n = 0;
for (const [file, html] of Object.entries(PAGES)) {
  let src = readFileSync(ROOT + file, 'utf8');
  const re = OLD.find(r => r.test(src));
  if (!re) throw new Error(file + ': no footer found');
  src = src.replace(re, () => html);
  /* 30/12: a page that already carries the footer style keeps it where it is (running again changes nothing) */
  const SF = /<style id="sf-css">[\s\S]*?<\/style>/;
  if (SF.test(src)) src = src.replace(SF, () => CSS);
  else {
    if (!src.includes('</head>')) throw new Error(file + ': no </head>');
    src = src.replace('</head>', () => CSS + '\n</head>');
  }
  writeFileSync(ROOT + file, src);
  n++;
}
console.log('footer written to', n, 'pages');
