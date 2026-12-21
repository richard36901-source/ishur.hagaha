// PW_PATH=…/playwright/index.mjs node scripts/brit-setup-check.mjs [base] [token]
// 21/12 (Shalev): on the LIVE setup form, ברית and בריתה are two types; each shows one "שם משפחה" field and the parents'
// names field, and no second-parent field; the saved hosts read "משפחת <שם>". SAVE=1 presses the real save button
// (staging only: the demo event, invented names); without it the save request is caught and answered locally.
import path from 'node:path'; import os from 'node:os';
const { chromium } = await import(process.env.PW_PATH || path.join(os.homedir(), '.ship-studio/playwright-env/node_modules/playwright/index.mjs'));
const base = process.argv[2] || 'https://staging.ishur.io', T = process.argv[3] || 'cccccccc-0000-4000-8000-000000000003';
const REAL = process.env.SAVE === '1' && /staging/.test(base);
let fail = 0; const ok = (c, name, extra = '') => { if (!c) fail++; console.log((c ? '  ✓ ' : '  ✗ ') + name + (extra ? '  [' + extra + ']' : '')); };
const br = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' })); const ctx = await br.newContext({ viewport: { width: 420, height: 900 } }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(String(e)));
let saved = null, savedRes = null;
await ctx.route('**/api/**', async route => {
  const rq = route.request(); const body = rq.postData() || '';
  if (rq.method() === 'POST' && /name="event_type"\r\n\r\nevent_setup/.test(body)) {
    const f = {}; for (const m of body.matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)) f[m[1]] = m[2];
    saved = f;
    if (!REAL) return route.fulfill({ status: 200, json: { ok: true, image: false, video: false }, headers: { 'Access-Control-Allow-Origin': '*' } });
    const res = await route.fetch(); savedRes = { status: res.status(), text: (await res.text()).slice(0, 200) }; return route.fulfill({ response: res });
  }
  return route.continue();
});
await p.goto(base + '/upload.html?t=' + T + '&e=brit', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
const state = () => p.evaluate(() => { const $ = id => document.getElementById(id); const vis = e => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.offsetParent !== null;
  return { opts: [...$('f-occasion').options].map(o => o.textContent), occ: $('f-occasion').value, pickerShown: vis($('occRow')), lbl1: $('name1Lbl').textContent.replace('*', '').trim(), name2: vis($('name2Row')), phosts: vis($('f-phosts')), pbride: vis($('f-pbride')),
    plbl: $('parentsLbl').textContent, hint: (document.querySelector('#parentsRow .fhint') || {}).textContent || '', setupOn: vis($('f-name1')), preview: ($('preview') || {}).innerText || '' }; });
let s = await state();
ok(s.opts.includes('ברית') && s.opts.includes('בריתה') && !s.opts.some(o => /ברית\s*\/\s*בריתה/.test(o)), 'two separate types, no joint one', s.opts.join(' · '));
if (!s.setupOn) { console.log('  … the setup step is not the open step for this event; opening it for the check'); await p.evaluate(() => { document.querySelectorAll('.view, section').forEach(() => {}); if (window.show) window.show('setupView'); const v = document.getElementById('setupView'); if (v) { v.classList.add('on'); v.hidden = false; } }); await p.waitForTimeout(300); s = await state(); }
ok(s.pickerShown && s.occ === 'brit', 'a link that says brit opens the picker on ברית (the client can change to בריתה)', s.occ);
for (const key of ['brit', 'brita']) {
  await p.selectOption('#f-occasion', key); await p.waitForTimeout(200); s = await state();
  ok(s.lbl1 === 'שם משפחה', key + ': one field, "שם משפחה"', s.lbl1);
  ok(!s.name2, key + ': no second-parent field');
  ok(s.phosts && !s.pbride && /חתימה/.test(s.plbl) && /נשמח לראותכם/.test(s.hint), key + ': the parents\' names field says it signs the invitation', s.plbl);
}
await p.selectOption('#f-occasion', 'wedding'); await p.waitForTimeout(200); s = await state();
ok(s.name2 && s.pbride && !s.phosts && /לא מופיע בהודעות/.test(s.hint), 'a wedding is as before (two names, two sets of parents, the old hint)', s.lbl1);
await p.selectOption('#f-occasion', 'brita'); await p.waitForTimeout(200);
await p.fill('#f-name1', 'ישראלי'); await p.fill('#f-phosts', 'דן ורות ישראלי'); await p.waitForTimeout(200); s = await state();
ok(/הוזמנתם לבריתה של משפחת ישראלי\./.test(s.preview) && /נשמח לראותכם,\s*\n?דן ורות ישראלי/.test(s.preview), 'the preview shows the hosts and the sign-off', s.preview.replace(/\n+/g, ' / ').slice(0, 160));
if (process.env.FILL === '1' || REAL) {
  const set = (id, v) => p.evaluate(([i, val]) => { const e = document.getElementById(i); e.value = val; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); if (e._idate && e._idate.syncLabel) e._idate.syncLabel(); }, [id, v]);
  await set('f-edate', '2027-02-10'); await set('f-time', '15:00'); await p.fill('#f-venue', 'אולם הדוגמה'); await p.fill('#f-addr', 'הרחוב 1'); await p.fill('#f-city', 'חיפה');
  /* the terms box (consent.js adds it above the save button) */
  await p.evaluate(() => { const all = [...document.querySelectorAll('input[type=checkbox]')].filter(c => c.id !== 'glChk' && c.offsetParent !== null); const c = all[all.length - 1]; if (c && !c.checked) c.click(); });
  await p.waitForTimeout(400); await p.click('#saveBtn').catch(e => errs.push('save: ' + e.message.slice(0, 80))); await p.waitForTimeout(REAL ? 9000 : 2500);
  const shown = await p.evaluate(() => [...document.querySelectorAll('.ferr')].map(e => e.textContent.trim()).filter(Boolean).join(' | '));
  ok(!!saved, 'the form was saved', shown || '');
  if (saved) {
    ok(saved.event_title === 'משפחת ישראלי', 'the saved hosts read "משפחת ישראלי"', saved.event_title);
    ok(saved.occasion === 'brita' && saved.occasion_label === 'בריתה', 'the type is saved as בריתה', saved.occasion + ' ' + saved.occasion_label);
    ok((saved.name2 || '') === '' && saved.parents_hosts === 'דן ורות ישראלי', 'no second name; the parents go in their own field', JSON.stringify([saved.name2, saved.parents_hosts]));
  }
  if (REAL) ok(savedRes && savedRes.status === 200 && /"ok":true/.test(savedRes.text), 'the staging worker accepted the save', JSON.stringify(savedRes));
}
ok(!errs.length, 'no page errors', errs.join(' | ').slice(0, 300));
await p.screenshot({ path: process.env.SHOT || path.join(os.tmpdir(), 'brit-setup.png'), fullPage: true });
await br.close(); console.log(fail ? 'FAIL ' + fail : 'PASS'); process.exit(fail ? 1 : 0);
