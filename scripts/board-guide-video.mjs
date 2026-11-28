// PW_PATH=…/playwright/index.mjs node <repo>/scripts/board-guide-video.mjs <work-dir> [phone|wide|both]
// Records the board's intro video from the product itself: the real dashboard.html with an invented event
// (scripts/board-guide-fixture.mjs — never a real client), driven slowly in Chrome, with the chapter titles and the
// Hebrew captions drawn inside the recorded page. Frames come from Chrome's screencast with their timestamps and
// ffmpeg turns them into  assets/guide/board-intro-<phone|wide>.mp4 (H.264) + .webm (VP9) + .jpg (poster).
// No voice in this version; the narration text is in assets/guide/board-intro-voiceover.he.md.
// The phone cut uses guests without seat ids: with the table column the name column is 32px wide at 390px (a board
// bug on staging). Once the list is fixed, record with the real list and the "update answer" demo:
//   GUIDE_WITH_IDS=1 PW_PATH=… node scripts/board-guide-video.mjs <work-dir> phone   — then bump BUILD in assets/board-guide.js.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const work = process.argv[2]; if (!work) { console.error('usage: board-guide-video.mjs <work-dir> [phone|wide|both]'); process.exit(2); }
const which = process.argv[3] || 'both';
const CUTS = { phone: { w: 390, h: 844, dsf: 2, out: [720, 1558], noid: true }, wide: { w: 1280, h: 720, dsf: 1.5, out: [1280, 720], noid: false } };

const CSS = `
#ishur-consent,.staff-badge,#pwaCard,#igHelp + .ig-menu[hidden]{display:none!important}
html{scrollbar-width:none}::-webkit-scrollbar{display:none}
body{padding-bottom:200px!important}
#vg-cap{position:fixed;left:0;right:0;bottom:0;z-index:99999;box-sizing:border-box;background:linear-gradient(180deg,#0F4C35,#0A3826);color:#F8F4EA;border-top:2px solid #C7AE7A;padding:12px 18px 16px;direction:rtl;text-align:right;font-family:Heebo,system-ui,sans-serif;min-height:104px;display:flex;flex-direction:column;justify-content:center;gap:4px;transition:opacity .3s}
#vg-cap .ch{font-size:12.5px;font-weight:600;color:#C7AE7A;letter-spacing:.02em}
#vg-cap .tx{font-size:19px;line-height:1.35;font-weight:500;transition:opacity .25s}
#vg-cap .bar{position:absolute;top:-2px;right:0;height:2px;background:#F8F4EA;width:0}
#vg-card{position:fixed;inset:0;z-index:100000;background:radial-gradient(120% 80% at 50% 30%,#14603F 0%,#0F4C35 45%,#0A3826 100%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#F8F4EA;text-align:center;direction:rtl;font-family:Heebo,system-ui,sans-serif;opacity:0;pointer-events:none;transition:opacity .4s;padding:0 28px}
#vg-card.on{opacity:1}
#vg-card img{width:150px;height:auto;margin-bottom:6px}
#vg-card .n{font-size:13px;font-weight:600;color:#C7AE7A;letter-spacing:.08em}
#vg-card h1{font-family:"Frank Ruhl Libre",Georgia,serif;font-size:34px;line-height:1.2;font-weight:700;margin:0;color:#F8F4EA}
#vg-card p{font-size:18px;line-height:1.45;margin:0;color:rgba(248,244,234,.82);max-width:30ch}
#vg-card .ln{width:64px;height:2px;background:#C7AE7A}
#vg-ring{position:fixed;z-index:99990;top:0;left:0;width:0;height:0;border-radius:8px;box-shadow:0 0 0 3px #C7AE7A,0 0 0 9999px rgba(8,26,19,.42);opacity:0;pointer-events:none;transition:transform .5s cubic-bezier(.2,.8,.2,1),width .5s cubic-bezier(.2,.8,.2,1),height .5s cubic-bezier(.2,.8,.2,1),opacity .3s}
#vg-cur{position:fixed;z-index:100001;top:0;left:0;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;background:rgba(199,174,122,.5);border:2px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.35);opacity:0;pointer-events:none;transition:transform .8s cubic-bezier(.3,.7,.2,1),opacity .3s}
#vg-cur.tap{animation:vgTap .45s ease-out}
@keyframes vgTap{0%{box-shadow:0 0 0 0 rgba(199,174,122,.9),0 2px 10px rgba(0,0,0,.35)}100%{box-shadow:0 0 0 22px rgba(199,174,122,0),0 2px 10px rgba(0,0,0,.35)}}
@media (min-width:900px){#vg-cap{min-height:84px;padding:10px 40px 12px;text-align:center;align-items:center}#vg-cap .tx{font-size:22px}#vg-card h1{font-size:46px}#vg-card p{font-size:22px;max-width:44ch}body{padding-bottom:260px!important}}
`;
/* the chapters: what is said on screen. The same lines are the base of the narration script. */
export const SCRIPT = [
  { ch: 'מה רואים בלוח', lines: ['כל המספרים במקום אחד: כמה אישרו, כמה לא מגיעים ומי עוד לא ענה.', 'הכל מתעדכן לבד, בכל רגע.'] },
  { ch: 'המוזמנים שלכם', lines: ['לוחצים על קבוצה ורואים רק אותה.', 'מחפשים מוזמן לפי שם, טלפון או שולחן.', 'מישהו ענה לכם בטלפון? מעדכנים את התשובה שלו בעצמכם.'] },
  { ch: 'ההזמנה', lines: ['זו ההזמנה שהמוזמנים מקבלים. אפשר להחליף תמונה או סרטון.', 'בוחרים נוסח, ומחליטים אם לפנות לכל מוזמן בשמו.'] },
  { ch: 'מתי ההודעות יוצאות', lines: ['כל חלק בלוח הוא שורה. לוחצים עליה, והיא נפתחת.', 'לוח השליחות: כל סבב והתאריך שלו. מתוזמן, בתהליך או בוצע.', 'רוצים יום אחר? לוחצים על "שינוי תאריך" ובוחרים.'] },
  { ch: 'עושים לבד', lines: ['שכחתם מישהו? מוסיפים מוזמן והוא מקבל הזמנה.', 'קישור למתנות, ושאלות לאורחים על הסעה ומנה.', 'והאירוע נדחה? עוצרים את כל השליחות בלחיצה.'] },
  { ch: 'עזרה', lines: ['סימן השאלה למעלה פותח סיור מודרך על כל הלוח.', 'ולכל שאלה אנחנו בוואטסאפ.'] },
];

async function record(name) {
  const cut = CUTS[name], dir = path.join(work, name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  if (cut.noid && !process.env.GUIDE_WITH_IDS) process.env.GUIDE_NOID = '1'; else delete process.env.GUIDE_NOID;
  const { serve, route, URLS, PW, TOKEN, ROOT } = await import('./board-guide-fixture.mjs');
  const { chromium } = await import(PW);
  const { server, base } = await serve();
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: cut.w, height: cut.h }, deviceScaleFactor: cut.dsf, hasTouch: name === 'phone', serviceWorkers: 'block', locale: 'he-IL', colorScheme: 'light' });
  await ctx.addInitScript(t => { try { localStorage.setItem('ishur_guide:' + t, '1'); localStorage.setItem('ishur_theme', 'light'); localStorage.setItem('ishur_lang', 'he'); } catch (e) {} }, TOKEN);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await route(p, base, { fonts: true });
  await p.goto(base + URLS.board);
  await p.waitForFunction(() => document.querySelector('#rows > *') && document.querySelector('#kpis *') && document.getElementById('igHelp'), null, { timeout: 15000 });
  await p.addStyleTag({ content: CSS });
  await p.evaluate(logo => {
    const d = document.createElement('div');
    d.innerHTML = '<div id="vg-ring"></div><div id="vg-cur"></div><div id="vg-cap"><i class="bar"></i><span class="ch"></span><span class="tx"></span></div><div id="vg-card"><img alt="" src="' + logo + '"><span class="n"></span><h1></h1><span class="ln"></span><p></p></div>';
    while (d.firstChild) document.body.appendChild(d.firstChild);
    window.scrollTo(0, 0);
  }, 'assets/logo-light.png');
  await p.evaluate(() => document.fonts && document.fonts.ready);
  await p.waitForTimeout(1200);

  const sleep = ms => p.waitForTimeout(ms);
  const capH = await p.evaluate(() => document.getElementById('vg-cap').offsetHeight);
  const card = async (n, h1, sub, ms) => { await p.evaluate(([n, h1, sub]) => { const c = document.getElementById('vg-card'); c.querySelector('.n').textContent = n; c.querySelector('h1').textContent = h1; c.querySelector('p').textContent = sub; c.querySelector('img').style.display = n ? 'none' : ''; c.classList.add('on'); document.getElementById('vg-ring').style.opacity = 0; document.getElementById('vg-cur').style.opacity = 0; }, [n, h1, sub]); await sleep(ms); };
  const uncard = async () => { await p.evaluate(() => document.getElementById('vg-card').classList.remove('on')); await sleep(450); };
  const cap = async (ch, tx) => { await p.evaluate(([ch, tx]) => { const c = document.getElementById('vg-cap'); c.querySelector('.ch').textContent = ch; const t = c.querySelector('.tx'); t.style.opacity = 0; setTimeout(() => { t.textContent = tx; t.style.opacity = 1; }, 180); }, [ch, tx]); await sleep(250); };
  /* bring an element to the upper part of the screen (above the caption bar) and put the ring on it */
  const focus = async (sel, o = {}) => {
    const ok = await p.evaluate(([sel, capH, at]) => { const el = document.querySelector(sel); if (!el || !el.getBoundingClientRect().height) return false; const r = el.getBoundingClientRect(), free = innerHeight - capH; const want = Math.max(16, (free - r.height) * at); window.scrollBy({ top: r.top - want, behavior: 'smooth' }); return true; }, [sel, capH, o.at == null ? 0.38 : o.at]);
    if (!ok) { console.log('   (not on this board: ' + sel + ')'); return false; }
    await sleep(o.scroll || 750);
    if (o.ring !== false) await p.evaluate(([sel, pad]) => { const r = document.querySelector(sel).getBoundingClientRect(), g = document.getElementById('vg-ring'); g.style.transform = `translate(${r.left - pad}px,${r.top - pad}px)`; g.style.width = r.width + pad * 2 + 'px'; g.style.height = r.height + pad * 2 + 'px'; g.style.opacity = 1; }, [sel, o.pad == null ? 6 : o.pad]);
    await sleep(o.hold || 500);
    return true;
  };
  const unring = () => p.evaluate(() => { document.getElementById('vg-ring').style.opacity = 0; });
  const point = async sel => { const b = await p.locator(sel).first().boundingBox(); if (!b) return null; await p.evaluate(([x, y]) => { const c = document.getElementById('vg-cur'); c.style.opacity = 1; c.style.transform = `translate(${x}px,${y}px)`; }, [b.x + b.width / 2, b.y + b.height / 2]); await sleep(800); return b; };
  const tap = async sel => { const b = await point(sel); if (!b) return false; await p.evaluate(() => { const c = document.getElementById('vg-cur'); c.classList.remove('tap'); void c.offsetWidth; c.classList.add('tap'); }); await sleep(180); await p.locator(sel).first().click({ force: true }).catch(() => {}); await sleep(650); return true; };
  /* the board folds its sections to one row each (window.IshurBoard). show = tap the row's arrow on camera; else open it quietly */
  const openSec = async (key, show) => {
    const st = await p.evaluate(k => window.IshurBoard && IshurBoard.keys().includes(k) ? IshurBoard.isOpen(k) : null, key);
    if (st !== false) return;
    const head = `#main > section.card[data-section="${key}"] > .card-h`;
    if (show) { await focus(head, { at: 0.25, hold: 900, pad: 2 }); await tap(head + ' .sec-tog'); await unring(); }
    await p.evaluate(k => { if (!IshurBoard.isOpen(k)) IshurBoard.open(k); }, key); await sleep(show ? 500 : 150);
  };
  const hideCur = () => p.evaluate(() => { document.getElementById('vg-cur').style.opacity = 0; });

  /* ── frames ── */
  const cdp = await ctx.newCDPSession(p); const frames = []; let k = 0;
  cdp.on('Page.screencastFrame', f => { const file = path.join(dir, 'f' + String(++k).padStart(5, '0') + '.jpg'); fs.writeFileSync(file, Buffer.from(f.data, 'base64')); frames.push({ file, t: f.metadata.timestamp }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  await card('', 'לוח הבקרה שלכם', 'דקה אחת, ותדעו לעשות כמעט הכל בעצמכם', 400);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93, everyNthFrame: 1, maxWidth: cut.w * cut.dsf, maxHeight: cut.h * cut.dsf });
  const t0 = Date.now(), marks = [];
  const mark = ch => marks.push({ ch, at: (Date.now() - t0) / 1000 });
  await sleep(2100);

  /* 1 · what you see */
  let S = SCRIPT[0]; mark(S.ch);
  await card('1 / 6', S.ch, '', 1050); await cap(S.ch, S.lines[0]); await uncard();
  await openSec('status');
  await focus('#kpis', { hold: 2600 });
  await cap(S.ch, S.lines[1]); await sleep(1700);

  /* 2 · your guests */
  S = SCRIPT[1]; mark(S.ch); await unring();
  await card('2 / 6', S.ch, '', 1050); await cap(S.ch, S.lines[0]); await uncard();
  await focus('#filters', { at: 0.12, hold: 500 });
  await tap('#filters [data-f="confirmed"]'); await unring(); await sleep(900);
  await tap('#filters [data-f="all"]'); await sleep(300);
  await cap(S.ch, S.lines[1]);
  await tap('#gsearch'); await hideCur(); await p.locator('#gsearch').pressSequentially('כהן', { delay: 200 }); await sleep(1100);
  await p.locator('#gsearch').fill(''); await p.locator('#gsearch').blur(); await sleep(500);
  if (await p.locator('#rows .more').count()) {
    await cap(S.ch, S.lines[2]);
    await tap(':nth-match(#rows .more, 2)'); await sleep(1300); await hideCur();
    await p.keyboard.press('Escape'); await p.mouse.click(4, 4); await sleep(400);
  } else { await cap(S.ch, 'ומורידים את הרשימה לאקסל או מדפיסים אותה.'); await focus('#guestsCard .gl-acts', { at: 0.1, hold: 1900 }); }

  /* 3 · the invitation */
  S = SCRIPT[2]; mark(S.ch); await unring();
  await card('3 / 6', S.ch, '', 1050); await cap(S.ch, S.lines[0]); await uncard();
  await openSec('invite');
  await focus('#mediaCard > .card-b', { hold: 2300 });
  await cap(S.ch, S.lines[1]);
  await focus('#ctBlock', { at: 0.2, hold: 2200 });

  /* 4 · when messages go out */
  S = SCRIPT[3]; mark(S.ch); await unring();
  await card('4 / 6', S.ch, '', 1050); await cap(S.ch, S.lines[0]); await uncard();
  await openSec('sends', true);
  await cap(S.ch, S.lines[1]);
  await focus('#sends', { at: 0.15, hold: 2700 });
  await cap(S.ch, S.lines[2]); await unring();
  await tap('#sends .send-edit'); await hideCur(); await sleep(1600);
  await p.locator('.dpop button:has-text("ביטול"), .dpop .btn').first().click().catch(() => p.keyboard.press('Escape')); await sleep(500);

  /* 5 · doing things yourself */
  S = SCRIPT[4]; mark(S.ch);
  await card('5 / 6', S.ch, '', 1050); await cap(S.ch, S.lines[0]); await uncard();
  await openSec('add-guests');
  if (await focus('#gaddCard .gadd', { hold: 500 })) { await tap('#gaName'); await hideCur(); await p.locator('#gaName').pressSequentially('דוד ורחל', { delay: 140 }); await sleep(900); await p.locator('#gaName').fill(''); await p.locator('#gaName').blur(); }
  await cap(S.ch, S.lines[1]);
  await openSec('gifts');
  await focus('#giftBox', { at: 0.15, hold: 1200 });
  await openSec('journey');
  await focus('#journeyCard', { at: 0.05, hold: 1700 });
  await cap(S.ch, S.lines[2]);
  await openSec('account');
  await focus('#stopCard', { hold: 2200 });

  /* 6 · help */
  S = SCRIPT[5]; mark(S.ch); await unring();
  await card('6 / 6', S.ch, '', 1050); await cap(S.ch, S.lines[0]);
  await p.evaluate(() => window.scrollTo(0, 0)); await uncard();
  await tap('#igHelp'); await hideCur(); await sleep(1700);
  await cap(S.ch, S.lines[1]); await sleep(1700);
  mark('סיום');
  await card('', 'עכשיו תורכם', 'לחצו על "להתחיל סיור מודרך" ונעבור יחד על הלוח', 2600);

  const total = (Date.now() - t0) / 1000;
  await cdp.send('Page.stopScreencast'); await sleep(200);
  await browser.close(); server.close();
  if (errs.length) console.log('   page errors: ' + errs.join(' | '));

  /* ── ffmpeg ── */
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.001, ((frames[i + 1] ? frames[i + 1].t : f.t + 0.6) - f.t)).toFixed(4)}`).join('\n') + `\nfile '${frames[frames.length - 1].file}'\n`;
  fs.writeFileSync(path.join(dir, 'frames.txt'), list);
  const out = path.join(ROOT, 'assets/guide'), stem = path.join(out, 'board-intro-' + name);
  fs.mkdirSync(out, { recursive: true });
  const vf = `fps=30,scale=${cut.out[0]}:${cut.out[1]}:flags=lanczos,format=yuv420p`;
  const ff = a => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'inherit', 'inherit'] });
  ff(['-f', 'concat', '-safe', '0', '-i', path.join(dir, 'frames.txt'), '-t', (total + 0.2).toFixed(1), '-vf', vf,   /* -t: frame timestamps can run past the real length */ '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', name === 'phone' ? '29' : '28', '-profile:v', 'high', '-movflags', '+faststart', '-metadata', 'title=ishur.io · הכירו את לוח הבקרה', stem + '.mp4']);
  ff(['-i', stem + '.mp4', '-an', '-c:v', 'libvpx-vp9', '-crf', '49', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '5', stem + '.webm']);
  ff(['-ss', '1.6', '-i', stem + '.mp4', '-frames:v', '1', '-q:v', '4', '-update', '1', stem + '.jpg']);
  fs.writeFileSync(path.join(work, name + '-chapters.json'), JSON.stringify({ total, frames: frames.length, marks }, null, 1));
  console.log(`${name}: ${frames.length} frames over ${total.toFixed(1)}s → ${stem}.mp4`);
  return { total, marks };
}
const res = {};
for (const n of which === 'both' ? ['phone', 'wide'] : [which]) res[n] = await record(n);
console.log(JSON.stringify(res));
