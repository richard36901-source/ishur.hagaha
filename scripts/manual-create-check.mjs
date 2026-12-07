#!/usr/bin/env node
/* 07/12, Richard: "+" new client (clients screen), "+" new lead, the status pill in the row, "ניהול סטטוסים" (drag and keys),
   and the recordings picker (leads screen). Serves this checkout, stubs every /api/* call, records what the page posts.
   Run from the repo root:  PW_PATH=…/playwright/index.mjs node scripts/manual-create-check.mjs */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os';
const ROOT = process.cwd();
const T = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = process.env.CHECK_BASE || ('http://127.0.0.1:' + server.address().port);   /* CHECK_BASE=https://staging.ishur.io runs the same check on staging (APIs stay stubbed) */
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const b = await chromium.launch({ channel: 'chrome' });
const res = []; const ok = (n, c, i = '') => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (i ? ' · ' + i : '')); };
const L = (id, name, status) => ({ id, name, phone: '9725211111' + id.slice(-2), event: 'חתונה', guests: 200, visits: 1, stage: 'LeadStart', package: '', price: null, source: 'ישיר', ad: '', status, owner: '', next: '', notes: '', dial: false, group: 'לידים', created_at: '2026-12-06T08:00:00Z', first_at: '2026-12-06', touch_at: '2026-12-06T08:00:00Z', touch_text: '' });
const BOARD = { ok: true, monday: 'ok', cursor: 1, synced_at: '2026-12-06T08:00:00Z', items: [L('m71', 'דנה לוי', 'חדש'), L('m72', 'יוסי כהן', 'לא ענה')] };
const LABELS = { ok: true, revision: 'R1', palette: { explosive: '#c4c4c4', stuck_red: '#df2f4a', done_green: '#00c875', bright_blue: '#579bfc' },
  labels: [{ id: 5, label: 'חדש', color: 'explosive' }, { id: 2, label: 'לא ענה', color: 'stuck_red' }, { id: 1, label: 'סגר', color: 'done_green' }] };

/* menu.js draws its own dropdown over a native <select>: set the value and fire change, as the menu does */
const setSel = (dlg, sel, v) => dlg.locator(sel).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
async function open(pg, samples) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ishur_calls_key', 'fixture-shared-key'); } catch (e) {} });
  const p = await ctx.newPage(); const errs = [], posts = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.route('**/*', (route) => { const u = new URL(route.request().url());
    if (u.origin === new URL(BASE).origin && !u.pathname.startsWith('/api/')) return route.continue();
    if (!u.pathname.startsWith('/api/')) return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    let j = {}; try { j = JSON.parse(route.request().postData() || '{}'); } catch (e) {} posts.push({ path: u.pathname, j });
    if (u.pathname === '/api/crm/leads/board') return route.fulfill({ json: BOARD });
    if (u.pathname === '/api/leads-monday' && j.labels === 'get') return route.fulfill({ json: LABELS });
    if (u.pathname === '/api/leads-monday' && j.labels === 'save') return route.fulfill({ json: { ok: true } });
    if (u.pathname === '/api/leads-monday' && j.create_lead) return route.fulfill({ json: { ok: true, id: '999' } });
    if (u.pathname === '/api/admin/invoices') return route.fulfill({ json: { ok: true, owner: true, manager: true, map: {} } });   /* 07/12 v3: the manager role */
    if (u.pathname === '/api/admin/manual-client') return route.fulfill({ json: { ok: true, token: 't', paid: true, total: 250, invoice: true, invoice_made: true, board: 'https://ishur.io/dashboard.html?t=t' } });
    if (u.pathname === '/api/lead-samples' && j.play) return route.fulfill({ status: 200, contentType: 'audio/mpeg', body: '' });
    if (u.pathname === '/api/lead-samples' && j.send) return route.fulfill({ json: { ok: true, sent: (j.keys || []).length } });
    if (u.pathname === '/api/lead-samples') return route.fulfill({ json: { ok: true, samples } });
    if (u.pathname === '/api/lead-quote' && j.texts === 'get') return route.fulfill({ json: { ok: true, texts: { basic: '', pro: '', premium: '', hostesses: 'היי מה נשמע\nסה״כ: 1990 ש״ח', all: '' }, agreement: '' } });
    if (u.pathname === '/api/lead-quote') return route.fulfill({ json: { ok: true } });
    if (/^\/api\/crm\/leads\/m\d+\/send$/.test(u.pathname)) return route.fulfill({ json: j.confirm ? { ok: true, sent: true } : { ok: true, confirm_required: true, to: '052*****171' } });
    if (/\/quick$/.test(u.pathname)) return route.fulfill({ json: j.undo ? { ok: true, undone: true, na: 2, limit: 10 } : j.outcome ? { ok: true, uid: 'u1', na: 3, limit: 10, moved: false } : { ok: true, na: 2, limit: 10 } });
    if (u.pathname === '/api/auth/config') return route.fulfill({ json: { configured: false, enforce: false } });
    return route.fulfill({ json: { ok: true, items: [], clients: [], events: [], rows: [] } }); });
  await p.goto(BASE + '/next/' + pg); await p.waitForTimeout(900);
  return { p, ctx, errs, posts };
}

/* 1. clients: "+" → popup, name+phone required, posts every add-on, shows the board link */
{ const { p, ctx, errs, posts } = await open('clients.html', []);
  const plus = p.locator('.mc-plus').first(); ok('clients: + visible', await plus.isVisible());
  await plus.click(); const dlg = p.locator('.ic-dlg').last(); ok('clients: popup opens', await dlg.isVisible());
  await dlg.getByRole('button', { name: 'פתיחת לקוח' }).click(); ok('clients: name required', /חסר שם/.test(await dlg.innerText()));
  ok('clients: nothing posted yet', !posts.some((x) => x.path === '/api/admin/manual-client'));
  const inputs = dlg.locator('input[type=text], input[type=tel]'); await inputs.nth(0).fill('רוני'); await inputs.nth(1).fill('0525551234');
  /* 07/12 v2: payment method required, package sum, invoice, add-ons with value + free/paid, total required */
  await dlg.getByRole('button', { name: 'פתיחת לקוח' }).click(); ok('clients: method required', /בחרו אמצעי תשלום/.test(await dlg.innerText()));
  ok('clients: no old "paid" checkbox, no "(בחינם)"', (await dlg.locator('input[name=paid]').count()) === 0 && !/תוספות \(בחינם\)/.test(await dlg.innerText()));
  const mBtns = await dlg.locator('.mc-seg[aria-label="אמצעי תשלום"] button').allInnerTexts();
  ok('clients: five methods', mBtns.join('|') === 'ביט|פייבוקס|מזומן|העברה|ללא תשלום', mBtns.join('|'));
  ok('clients: "סבב שיחות נוסף" listed', (await dlg.locator('[data-addon-row="calls"]').innerText()).includes('סבב שיחות נוסף'));
  await dlg.getByRole('radio', { name: 'ללא תשלום' }).click();
  ok('clients: no package-sum field at all (v3)', (await dlg.locator('input[name=pkg_sum]').count()) === 0 && !/סכום החבילה ששולם/.test(await dlg.innerText()));
  ok('clients: no payment → invoice hidden, total 0',  !(await dlg.locator('input[name=invoice]').isVisible()) && (await dlg.locator('input[name=total]').inputValue()) === '0');
  await dlg.getByRole('radio', { name: 'פייבוקס' }).click();
  ok('clients: total prefilled from the catalog (200 · פרמיום → 279)', await (async () => { await setSel(dlg, 'select[aria-label="רשומות"]', '200'); return (await dlg.locator('input[name=total]').inputValue()) === '279'; })(), await dlg.locator('input[name=total]').inputValue());
  await setSel(dlg, 'select[aria-label="רשומות"]', '100');
  await dlg.locator('input[name=design]').check(); await dlg.locator('input[name=calls]').check();
  ok('clients: design row shows ₪79', (await dlg.locator('[data-addon-row="design"] .mc-pr').innerText()).includes('79'));
  await dlg.locator('.mc-seg[data-addon="design"]').getByRole('radio', { name: 'בתשלום' }).click();
  ok('clients: total prefilled = package + paid add-ons', (await dlg.locator('input[name=total]').inputValue()) === '228', await dlg.locator('input[name=total]').inputValue());
  await setSel(dlg, 'select[name=hostesses]', '2');
  ok('clients: travel is a flat ₪250 even with 2 hostesses (v3)', (await dlg.locator('[data-addon-row="travel"] .mc-pr').innerText()).includes('250'));
  await dlg.locator('input[name=travel]').check(); await dlg.locator('.mc-seg[data-addon="travel"]').getByRole('radio', { name: 'בתשלום' }).click();
  ok('clients: paid travel adds 250 to the total', (await dlg.locator('input[name=total]').inputValue()) === '478', await dlg.locator('input[name=total]').inputValue());
  await dlg.locator('input[name=travel]').uncheck(); await setSel(dlg, 'select[name=hostesses]', '0');
  await dlg.locator('input[name=total]').fill('');
  await dlg.getByRole('button', { name: 'פתיחת לקוח' }).click(); ok('clients: empty total blocks the save', /מלאו את הסכום ששולם/.test(await dlg.innerText()) && !posts.some((x) => x.path === '/api/admin/manual-client'));
  await dlg.locator('input[name=total]').fill('250'); await dlg.locator('input[name=invoice]').check();
  const tgt = await dlg.locator('.mc-seg button').evaluateAll((a) => a.filter((x) => x.offsetParent).map((x) => Math.round(x.getBoundingClientRect().height)));
  ok('clients: segmented targets ≥44px', tgt.every((h) => h >= 44), JSON.stringify(tgt));
  await dlg.getByRole('button', { name: 'פתיחת לקוח' }).click(); await p.waitForTimeout(300);
  const sent = posts.find((x) => x.path === '/api/admin/manual-client');
  ok('clients: posted method/sums/invoice/add-ons', sent && sent.j.name === 'רוני' && sent.j.method === 'paybox' && sent.j.pkg_sum === undefined && sent.j.total === '250' && sent.j.invoice === true &&
    sent.j.addons.design === true && sent.j.addons.calls === true && sent.j.addon_paid.design === true && sent.j.addon_paid.calls === false, JSON.stringify(sent && sent.j));
  ok('clients: board link shown', /dashboard\.html\?t=t/.test(await dlg.innerText()));
  ok('clients: no page errors', !errs.length, errs.join(' | ')); await ctx.close(); }

/* 2. leads: + lead, status pill, status manager, samples picker (empty and with items) */
{ const { p, ctx, errs, posts } = await open('leads.html', [{ key: 'samples/1.mp3', label: 'אחת' }, { key: 'samples/2.mp3', label: 'שתיים' }]);
  const plusLead = p.locator('button.mc-plus[aria-label="ליד חדש"]'); ok('leads: + visible', await plusLead.isVisible());
  await plusLead.click(); let dlg = p.locator('.ic-dlg').last();
  await dlg.getByRole('button', { name: 'שמירה' }).click(); ok('leads: name required', /חסר שם/.test(await dlg.innerText()));
  const inp = dlg.locator('input'); await inp.nth(0).fill('דנה'); await inp.nth(1).fill('0525551234');
  await dlg.getByRole('button', { name: 'שמירה' }).click(); await p.waitForTimeout(300);
  const cl = posts.find((x) => x.path === '/api/leads-monday' && x.j.create_lead); ok('leads: create_lead posted', cl && cl.j.create_lead.name === 'דנה' && cl.j.create_lead.phone === '0525551234');
  /* the status pill: clicking it opens the status menu, not the lead card */
  const pill = p.locator('.lead .stc').first(); await pill.click(); await p.waitForTimeout(250);
  const sheetOpen = await p.evaluate(() => { const s = document.querySelector('#ls, .lsh, #lsIn'); return !!(s && s.offsetParent !== null && !s.hidden && getComputedStyle(s).visibility !== 'hidden'); });
  ok('leads: status pill does not open the card', !sheetOpen);
  await p.keyboard.press('Escape'); await p.waitForTimeout(150);
  /* status manager */
  /* 07/12 the gear left the bar ("ניהול סטטוסים" is in the ⋯ menu, which clicks this same hidden button) */
  await p.locator('button.mc-plus[aria-label="ניהול סטטוסים"]').evaluate(b => b.click()); await p.waitForTimeout(300);
  dlg = p.locator('.ic-dlg').last(); const names = async () => dlg.locator('ol input').evaluateAll((a) => a.map((x) => x.value));
  ok('status: labels listed', JSON.stringify(await names()) === JSON.stringify(['חדש', 'לא ענה', 'סגר']), JSON.stringify(await names()));
  await dlg.locator('.sm-h').nth(2).focus(); await p.keyboard.press('ArrowUp');
  ok('status: keyboard up moves', JSON.stringify(await names()) === JSON.stringify(['חדש', 'סגר', 'לא ענה']), JSON.stringify(await names()));
  const h0 = await dlg.locator('.sm-h').nth(0).boundingBox(), r2 = await dlg.locator('ol li').nth(2).boundingBox();
  await p.mouse.move(h0.x + h0.width / 2, h0.y + h0.height / 2); await p.mouse.down(); await p.mouse.move(h0.x + h0.width / 2, r2.y + r2.height - 2, { steps: 8 }); await p.mouse.up();
  ok('status: drag moves', (await names())[2] === 'חדש', JSON.stringify(await names()));
  await dlg.getByRole('button', { name: 'שמירה' }).click(); await p.waitForTimeout(300);
  const sv = posts.find((x) => x.j.labels === 'save');
  ok('status: save keeps every id, new order', sv && JSON.stringify(sv.j.list.map((l) => l.id)) === JSON.stringify([1, 2, 5]) && sv.j.revision === 'R1', JSON.stringify(sv && sv.j.list));
  /* samples picker: open a lead card, press שליחת הקלטות */
  await p.locator('.lead').first().locator('.n').first().click().catch(() => {}); await p.waitForTimeout(400);
  await p.locator('#luA [data-more]').click().catch(() => {}); await p.waitForTimeout(150);
  const sb = p.locator('#luMore [data-samples]').first();
  if (await sb.count()) {
    await sb.click(); await p.waitForTimeout(400); dlg = p.locator('#luTool');
    const boxes = dlg.locator('input[type=checkbox]'); ok('samples: two listed, none ticked', (await boxes.count()) === 2 && !(await boxes.nth(0).isChecked()) && !(await boxes.nth(1).isChecked()));
    await boxes.nth(1).check(); p.once('dialog', (d) => d.accept());
    await dlg.locator('button.ok').click(); await p.waitForTimeout(300);
    const conf = p.locator('.ux-dlg button').filter({ hasText: /^שליחה$/ }); if (await conf.count()) { await conf.last().click(); await p.waitForTimeout(300); }
    const s = posts.find((x) => x.path === '/api/lead-samples' && x.j.send);
    ok('samples: sends only the ticked key', s && JSON.stringify(s.j.keys) === JSON.stringify(['samples/2.mp3']), JSON.stringify(s && s.j));
  } else ok('samples: button found in the lead card', false);
  ok('leads: no page errors', !errs.length, errs.join(' | ')); await ctx.close(); }

/* 3. samples picker, empty list */
{ const { p, ctx, errs } = await open('leads.html', []);
  await p.locator('.lead').first().locator('.n').first().click().catch(() => {}); await p.waitForTimeout(400);
  await p.locator('#luA [data-more]').click().catch(() => {}); await p.waitForTimeout(150);
  const sb = p.locator('#luMore [data-samples]').first();
  if (await sb.count()) { await sb.click(); await p.waitForTimeout(400); ok('samples: empty list message', /עוד לא נבחרו הקלטות/.test(await p.locator('#luTool').innerText())); }
  else ok('samples(empty): button found', false);
  ok('leads(empty): no page errors', !errs.length, errs.join(' | ')); await ctx.close(); }

/* 4. the card: action row, side panel, quote + agreement popups; screenshots desktop and 390px */
const SHOTS = process.argv[2] || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
for (const w of [1280, 390]) {
  const { p, ctx, errs, posts } = await open('leads.html', []);
  if (w === 390) await p.setViewportSize({ width: 390, height: 844 });
  await p.locator('.lead').first().locator('.n').first().click().catch(() => {}); await p.waitForTimeout(500);
  if (w === 390) { await p.locator('.ls-upd:visible, [data-upd]:visible').first().click(); await p.waitForTimeout(500); }
  const acts = p.locator('#luA');
  const ib = await acts.locator('.lu-ib').evaluateAll((a) => a.map((x) => ({ l: x.getAttribute('aria-label'), t: x.getAttribute('data-tip'), h: Math.round(x.getBoundingClientRect().height), w: Math.round(x.getBoundingClientRect().width), r: parseFloat(getComputedStyle(x).borderTopLeftRadius), svg: x.innerHTML.replace(/\s+/g, '') })));
  ok(`card ${w}: icon buttons 44px, radius ≤8, label + data-tip each (07/12: title → data-tip)`, ib.length >= 6 && ib.every((x) => x.h >= 44 && x.w >= 44 && x.r <= 8 && x.l && x.t === x.l), JSON.stringify(ib.map((x) => [x.l, x.t, x.h, x.w, x.r])));
  ok(`card ${w}: no two icons alike`, new Set(ib.map((x) => x.svg)).size === ib.length);
  ok(`card ${w}: visible: update, call, WhatsApp, quote, payment, more`, /^עדכון חדש[^|]*\|חיוג\|וואטסאפ[^|]*\|הצעת מחיר[^|]*\|קישור תשלום[^|]*\|עוד פעולות$/.test(ib.map((x) => x.l).join('|')), ib.map((x) => x.l).join('|'));
  await acts.locator('[data-more]').click(); await p.waitForTimeout(200);
  const mi = await p.locator('#luMore [role=menuitem]').evaluateAll((a) => a.map((x) => ({ t: x.querySelector('b').textContent, h: Math.round(x.getBoundingClientRect().height) })));
  ok(`menu ${w}: recordings, reach, agreement, client file (no inbox, 07/12); 44px rows`, mi.map((x) => x.t).join('|') === 'הקלטות|ניסינו להשיג|הסכם|תיק לקוח' && mi.every((x) => x.h >= 44), JSON.stringify(mi));
  ok(`menu ${w}: focus on the first item`, await p.evaluate(() => document.activeElement && document.activeElement.closest('#luMore') !== null));
  await p.keyboard.press('ArrowDown'); ok(`menu ${w}: arrow down moves`, (await p.evaluate(() => document.activeElement.querySelector('b') && document.activeElement.querySelector('b').textContent)) === 'ניסינו להשיג');
  ok(`menu ${w}: bottom sheet on a phone`, (await p.locator('#luMore').getAttribute('class') || '').includes('sheet') === (w < 600));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/menu-${w}.png` });
  await p.keyboard.press('Escape'); ok(`menu ${w}: Esc closes`, (await p.locator('#luMore').count()) === 0);
  await acts.locator('[data-more]').click(); await p.locator('#luH .t').click(); await p.waitForTimeout(100); ok(`menu ${w}: outside click closes`, (await p.locator('#luMore').count()) === 0);
  /* 07/12 the name/phone now open an inline edit on click (Richard's header edit): close it without saving */
  if (await p.locator('#luH .lu-hin').count()) { await p.keyboard.press('Escape'); await p.waitForTimeout(100); } 
  ok(`card ${w}: name, phone and status pill on one top line`, /\d/.test(await p.locator('#luH .lu-ph').innerText()) && (await p.locator('#luH select[data-f="status"]').count()) === 1 && (await p.locator('#luH small').count()) === 0);
  ok(`card ${w}: owner select in the action row, not in the strip`, (await acts.locator('select[data-f="owner"]').count()) === 1 && (await p.locator('#luS select[data-f="owner"]').count()) === 0);
  ok(`card ${w}: quick outcomes above the form, no outcome chips`, (await p.locator('#luF .lu-quick [data-quick]').count()) === 2 && (await p.locator('#luF [data-oc]').count()) === 0);
  const noScroll = await acts.evaluate((e) => e.scrollWidth <= e.clientWidth + 1); ok(`card ${w}: row wraps, no side scroll`, noScroll);
  ok(`card ${w}: side has no "ניסינו להשיג"`, !(await p.locator('#luS').innerText()).includes('ניסינו להשיג'));
  ok(`card ${w}: next call edited only in the update form`, (await p.locator('#luF [data-c="next"]').count()) === 1 && (await p.locator('#luS [data-f="next"]').count()) === 0);
  /* 07/12 Richard: the price + lead facts moved from the sticky bottom strip to the name row (.lu-hrow) */
  ok(`card ${w}: price + facts on the name row, feed in the side`, (await p.locator('.lu-hrow #luS').count()) === 1 && (await p.locator('.lu-side #luFeed').count()) === 1);
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/card-${w}.png` });
  if (w === 1280) { const bx = await p.locator('#luIn').boundingBox(); ok('card 1280: dialog about 92vw x 90vh', Math.abs(bx.width - 1280 * 0.92) < 4 && Math.abs(bx.height - 900 * 0.9) < 4, JSON.stringify(bx)); }
  /* typing in the update form survives a change in the data strip */
  await p.locator('#luF textarea[data-c="note"]').fill('בדיקה שלא נמחק');
  const ob = acts.locator('.lu-ow .stc[data-im-host]').first();   /* 07/12 the owner is a coloured pill (menu.js host), not a boxed button */ let how = 'menu';
  if (await ob.count()) { await ob.click(); await p.waitForTimeout(250); const opt = p.locator('.im-pop:visible [role=option], .im-pop:visible button, .im-pop:visible li').nth(1); if (await opt.count()) await opt.click(); else how = 'no-option'; }
  else { how = 'select'; await p.evaluate(() => { const s = document.querySelector('#luA select[data-f="owner"]'); if (s && s.options.length > 1) { s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true })); } }); }
  console.log('     owner changed via', how);
  await p.waitForTimeout(600);
  ok(`card ${w}: owner change keeps the typed update`, (await p.locator('#lup').isVisible()) && (await p.locator('#luF textarea[data-c="note"]').inputValue()) === 'בדיקה שלא נמחק' && await p.locator('#luF').isVisible());
  await p.locator('#luF textarea[data-c="note"]').fill('');
  if (SHOTS) { await acts.screenshot({ path: `${SHOTS}/actions-${w}.png` }); await p.locator('#luS').screenshot({ path: `${SHOTS}/side-${w}.png` }); }
  /* quote popup */
  await acts.locator('[data-quote]').click(); await p.waitForTimeout(300); let dlg = p.locator('#luTool');
  ok(`quote ${w}: opens in place of the form, button pressed`, (await dlg.isVisible()) && !(await p.locator('#luF').isVisible()) && (await acts.locator('[data-quote]').getAttribute('aria-pressed')) === 'true' && (await p.locator('.ic-dlg').count()) === 0);
  ok(`quote ${w}: send disabled before a choice`, await dlg.locator('button.ok').isDisabled());
  await dlg.getByRole('radio', { name: 'בסיס' }).click();
  ok(`quote ${w}: empty option keeps send disabled`, (await dlg.locator('button.ok').isDisabled()) && (await dlg.locator('textarea').getAttribute('placeholder')).includes('עוד אין מלל'));
  await dlg.getByRole('radio', { name: 'דיילות' }).click();
  ok(`quote ${w}: hostesses text filled`, (await dlg.locator('textarea').inputValue()).includes('1990'));
  ok(`quote ${w}: nothing sent before שלח`, !posts.some((x) => /\/send$/.test(x.path)));
  if (SHOTS) await dlg.screenshot({ path: `${SHOTS}/quote-${w}.png` });
  await dlg.locator('button.ok').click(); await p.waitForTimeout(300);
  ok(`quote ${w}: confirm names the lead`, /דנה לוי/.test(await p.locator('.ux-dlg').last().innerText()));
  await p.locator('.ux-dlg button').filter({ hasText: /^שליחה$/ }).click(); await p.waitForTimeout(300);
  const ss = posts.filter((x) => /\/send$/.test(x.path));
  ok(`quote ${w}: preview then confirm, kind hostesses, lead hours`, ss.length === 2 && !ss[0].j.confirm && ss[1].j.confirm === true && ss[1].j.quote_kind === 'hostesses' && ss[1].j.lead_hours === true);
  /* agreement popup: empty → send disabled, placeholder */
  ok(`quote ${w}: after the send the form is back`, await p.locator('#luF').isVisible());
  await acts.locator('[data-offer]').click(); await p.waitForTimeout(300);
  ok(`offer ${w}: payment panel in place`, (await p.locator('#luO').isVisible()) && !(await p.locator('#luF').isVisible()));
  await acts.locator('[data-offer]').click(); await p.waitForTimeout(200);
  ok(`offer ${w}: same button again → base view`, (await p.locator('#luF').isVisible()) && !(await p.locator('#luO').isVisible()));
  await acts.locator('[data-quote]').click(); await p.waitForTimeout(200); await acts.locator('[data-tool=""]').click(); await p.waitForTimeout(200);
  ok(`card ${w}: "עדכון" button returns to the form`, (await p.locator('#luF').isVisible()) && !(await p.locator('#luTool').isVisible()));
  await acts.locator('[data-more]').click(); const ag = await p.locator('#luMore [role=menuitem]').filter({ hasText: 'הסכם' }).getAttribute('href');
  ok(`agreement ${w}: menu opens the e-sign page with the lead`, /^agreements\.html\?new=1&name=%D7%93%D7%A0%D7%94%20%D7%9C%D7%95%D7%99&phone=0521111171&event=/.test(ag || '') && (await p.locator('#luMore a[role=menuitem]').filter({ hasText: 'הסכם' }).getAttribute('target')) === '_blank', ag);
  await p.keyboard.press('Escape');
  /* quick outcomes: one click = one post, undo */
  await acts.locator('[data-tool=""]').click(); await p.waitForTimeout(150);
  const p0 = posts.length; await p.locator('#luF [data-quick="לא ענה"]').click(); await p.waitForTimeout(300);
  const qp = posts.slice(p0).filter((x) => /\/quick$/.test(x.path) && x.j.outcome);
  ok(`quick ${w}: one click → one post, no send`, qp.length === 1 && qp[0].j.outcome === 'לא ענה' && !posts.slice(p0).some((x) => /\/send$|lead-samples|tried-reach/.test(x.path)));
  ok(`quick ${w}: count shown, undo bar`, /3\/10/.test(await p.locator('#luF [data-quick="לא ענה"]').innerText()) && await p.locator('#luUndo').isVisible());
  await p.locator('#luUndo [data-qundo]').click(); await p.waitForTimeout(300);
  ok(`quick ${w}: undo posts the uid`, posts.some((x) => /\/quick$/.test(x.path) && x.j.undo === 'u1'));
  /* previous / next */
  const nm0 = await p.locator('#luN').innerText();
  ok(`nav ${w}: previous disabled at the start`, await p.locator('#luH [data-nav="-1"]').isDisabled());
  await p.locator('#luH [data-nav="1"]').click(); await p.waitForTimeout(300);
  const nm1 = await p.locator('#luN').innerText(); ok(`nav ${w}: next lead`, nm1 !== nm0 && (await p.locator('#luH [data-nav="1"]').isDisabled()), nm0 + ' → ' + nm1);
  await p.locator('#luH .t').click(); if (await p.locator('#luH .lu-hin').count()) { await p.keyboard.press('Escape'); await p.waitForTimeout(100); } await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300);
  ok(`nav ${w}: → goes back (RTL)`, (await p.locator('#luN').innerText()) === nm0);
  ok(`card ${w}: no page errors`, !errs.length, errs.join(' | ')); await ctx.close(); }

await b.close(); server.close();
const bad = res.filter((x) => !x).length; console.log(`\n${res.length - bad}/${res.length} passed`); process.exit(bad ? 1 : 0);
