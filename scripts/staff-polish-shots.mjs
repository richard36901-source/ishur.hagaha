// node scripts/staff-polish-shots.mjs <out-dir> [suffix]
// Screenshots of every role and tab of the staff page and of the hostess screen: 390×844 and 1440×900, light and dark.
// Made-up people over the real routes (scripts/staff-polish-fixture.mjs). Nothing leaves the machine.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { world, serve, NOW, SID, DANA } from './staff-polish-fixture.mjs';
const OUT = process.argv[2] || '.', SUF = process.argv[3] ? '-' + process.argv[3] : ''; fs.mkdirSync(OUT, { recursive: true });
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const state = { store: await world() }, srv = await serve(state);
let browser; try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'chrome' }); }
const CREW = [['hostess', '?s=' + SID, ['week', 'avail', 'hours']], ['rep', '?as=rep', ['week', 'avail', 'hours']], ['manager', '?as=manager', ['week', 'calendar', 'team', 'hours']], ['owner', '?as=owner', ['week', 'calendar', 'team', 'hours', 'settings', 'avail:r' + DANA]]];
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
for (const [w, h] of [[390, 844], [1440, 900]]) for (const scheme of ['light', 'dark']) {
  const cx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1, locale: 'he-IL', colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700 });
  await cx.route('**/*', route => (new URL(route.request().url()).origin === srv.base ? route.continue() : route.abort()));
  const page = await cx.newPage(); await page.clock.setFixedTime(new Date(NOW));
  const tag = `${w}-${scheme}${SUF}`;
  for (const [role, q, tabs] of CREW) for (const tab of tabs) {
    const name = `crew-${role}-${tab.replace(/:.*/, '-other')}-${tag}`; if (only && !only.test(name)) continue;
    await page.goto('about:blank'); await page.goto(`${srv.base}/crew.html${q}#${tab}`); await page.waitForSelector('#view h1'); await page.waitForTimeout(tab === 'calendar' || tab === 'week' ? 500 : 150);
    await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true }); if (tab === 'week') await page.screenshot({ path: path.join(OUT, name + '-fold.png') });
  }
  for (const as of ['owner', 'manager']) {   /* a fresh context per identity: the admin scripts keep a session per tab */
    const name = `hostess-screen-${as}-${tag}`; if (only && !only.test(name)) continue;
    const c2 = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1, locale: 'he-IL', colorScheme: scheme, hasTouch: w < 700, isMobile: w < 700 });
    await c2.route('**/*', route => (new URL(route.request().url()).origin === srv.base ? route.continue() : route.abort()));
    const p2 = await c2.newPage(); await p2.clock.setFixedTime(new Date(NOW));
    await p2.goto(`${srv.base}/next/calendar.html?as=${as}`); await p2.waitForTimeout(1300);
    await p2.screenshot({ path: path.join(OUT, name + '.png'), fullPage: true }); await p2.screenshot({ path: path.join(OUT, name + '-fold.png') }); await c2.close();
  }
  await cx.close();
}
await browser.close(); srv.close(); console.log('shots in ' + OUT);
