// node --test worker/test/periodic-report-pdf.test.mjs — 06/12/2026 (Richard): the periodic report's mail is tidy (title, date
// range, sections, numbers in their own column, right-to-left, brand colours) and carries the same report as a PDF file.
// Nothing is sent from here: the mail, Slack and the browser are stubs.
import test from 'node:test'; import assert from 'node:assert/strict';
import { monthIncome, reportText, reportHtml, reportParts, reportPdfHtml, reportPdf, isPdf, periodicReport } from '../periodic-report.js';
const INC = { '2026-11-02': { revenue: 1180, vat: 180, fees: 20.5, payments: 2 }, '2026-11-15': { revenue: 590, vat: 90, fees: 10, payments: 1, fee_estimated: true }, '2026-11-16': { revenue: 236, vat: 36, fees: 4.5, payments: 1 } };
const TEXT = reportText(monthIncome(INC, '2026-11', '2026-11-16'), '2026-11', '2026-11-16', { truncated: 'יומן התשלומים של 02/11 נקרא חלקית, ייתכן שחסר שם תשלום' });
const PDF = new Uint8Array(1200); PDF.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);   /* "%PDF-1.4" + filler */
const kv = () => { const m = new Map(); return { m, get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); } }; };
const TUE = Date.parse('2026-12-01T10:00:00+02:00');

test('the parts of the mail: title, date range, two sections, the number apart from its words, the note, the action', () => {
  const p = reportParts(TEXT);
  assert.equal(p.title, 'הדוח התקופתי · נובמבר 2026'); assert.equal(p.range, '01/11/2026 – 16/11/2026');
  assert.deepEqual(p.sections.map(s => [s.name, s.rows.length]), [['הכנסות', 2], ['מע״מ ועמלות', 2]]);
  assert.deepEqual(p.sections[0].rows[0], { label: 'הכנסות החודש', amount: '₪2,006', note: '4 תשלומים' });
  assert.deepEqual(p.sections[1].rows[0], { label: 'אחרי מע״מ', amount: '₪1,700', note: 'מע״מ לתשלום ₪306' });
  assert.deepEqual(p.sections[1].rows[1], { label: 'עמלות סליקה', amount: '₪35', note: 'חלקן הערכה' });
  assert.equal(p.warn.length, 1); assert.deepEqual(p.todo, ['הוצאות ורווח בדוח המלא']); assert.equal(p.link, 'https://ishur.io/next/report.html');
});

test('the mail page: right-to-left, brand colours, a heading per section, every number in the aligned column, not one long line', () => {
  const h = reportHtml(TEXT);
  assert.match(h, /^<div dir="rtl" lang="he"/); assert.ok(h.includes('#0F2E22') && h.includes('#A8853C'), 'pine and gold');
  assert.deepEqual([...h.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map(m => m[1]), ['הכנסות', 'מע״מ ועמלות', 'מה לעשות']);
  assert.match(h, /התקופה: <span dir="ltr"[^>]*>01\/11\/2026 – 16\/11\/2026<\/span>/);
  const nums = [...h.matchAll(/<td dir="ltr" align="left"[^>]*>([^<]+)<\/td>/g)].map(m => m[1]);
  assert.deepEqual(nums, ['₪2,006', '₪826', '₪1,700', '₪35'], 'the numbers column holds numbers only');
  for (const m of h.matchAll(/<td dir="ltr" align="left" style="([^"]+)"/g)) assert.ok(/text-align:left/.test(m[1]) && /tabular-nums/.test(m[1]) && /white-space:nowrap/.test(m[1]));
  assert.ok(h.includes('<b>שים לב:</b> יומן התשלומים של 02/11 נקרא חלקית'));
  assert.ok(!/<style|<script|class=/.test(h), 'inline styles only: mail clients drop the rest');
  assert.ok(!/border-radius:(9|[1-9]\d)px/.test(h), 'corners of 8px at most');
  assert.ok(/max-width:560px/.test(h) && !/width:\s*\d{3,}px/.test(h.replace(/max-width:560px/g, '')), 'one column that narrows on a phone');
  assert.ok(!reportHtml(TEXT).includes('PDF')); assert.ok(reportHtml(TEXT, { attached: true }).includes('מצורף למייל גם כקובץ PDF'));
  assert.ok(!reportHtml('*כותרת*\n• שורה: <b>x</b>').includes('<b>x</b>'), 'escaped');
});

test('the PDF page: the same report with its own Hebrew font, A4', () => {
  const d = reportPdfHtml(TEXT);
  assert.match(d, /^<!doctype html><html lang="he" dir="rtl">/); assert.equal((d.match(/@font-face\{font-family:'Heebo'/g) || []).length, 2, 'Hebrew + Latin (digits)');
  assert.ok(d.includes('U+0590-05FF') && d.includes('U+20AA') && d.includes('U+0000-00FF')); assert.match(d, /url\(data:font\/woff2;base64,d09GMg/, 'a real woff2 inside the page: nothing is fetched');
  assert.ok(d.includes('@page{size:A4')); assert.ok(d.includes('₪2,006') && d.includes('הדוח התקופתי · נובמבר 2026'));
});

test('reportPdf: asks the browser binding, takes only a real PDF, never throws', async () => {
  assert.deepEqual(await reportPdf({}, '<p>'), { ok: false, error: 'browser-binding-missing' });
  const asked = [];
  const env = r => ({ BROWSER: { quickAction: async (a, o) => { asked.push([a, o]); if (r instanceof Error) throw r; return r; } } });
  const good = await reportPdf(env(new Response(PDF, { headers: { 'content-type': 'application/pdf' } })), '<p>שלום</p>');
  assert.equal(good.ok, true); assert.ok(isPdf(good.bytes)); assert.ok(good.bytes instanceof ArrayBuffer);
  assert.equal(asked[0][0], 'pdf'); assert.equal(asked[0][1].html, '<p>שלום</p>'); assert.equal(asked[0][1].pdfOptions.format, 'a4'); assert.equal(asked[0][1].pdfOptions.printBackground, true);
  assert.equal((await reportPdf(env(new Response('{"success":false}', { status: 400 })), 'x')).error, 'browser-400');
  assert.equal((await reportPdf(env(new Response('<html>')), 'x')).error, 'not-a-pdf');
  assert.equal((await reportPdf(env(new Error('boom')), 'x')).error, 'browser-failed');
  assert.equal((await reportPdf(env(PDF), 'x')).ok, true, 'raw bytes are taken too');
});

test('report day with a PDF: one mail, the file attached as application/pdf, Slack as before', async () => {
  const env = { RATE: kv() }, slack = [], mails = [], pages = [];
  const out = await periodicReport(env, { now: TUE, income: async () => ({ income: INC }), post: async (t, o) => slack.push([t, o]), mail: async m => { mails.push(m); return { ok: true }; }, to: 'owner@example.com', pdf: async h => { pages.push(h); return { ok: true, bytes: PDF.buffer }; } });
  assert.deepEqual(out, { sent: true, slack: true, email: true, email_error: undefined, pdf: true });
  assert.equal(mails.length, 1); assert.equal(slack.length, 1); assert.equal(pages.length, 1); assert.match(pages[0], /^<!doctype html>/);
  const a = mails[0].attachments; assert.equal(a.length, 1);
  assert.deepEqual([a[0].filename, a[0].type, a[0].disposition], ['ishur-report-2026-12-01.pdf', 'application/pdf', 'attachment']); assert.ok(a[0].content instanceof ArrayBuffer && isPdf(a[0].content));
  assert.ok(mails[0].html.includes('מצורף למייל גם כקובץ PDF')); assert.ok(mails[0].text && mails[0].subject);
});

test('a PDF that could not be made never holds the report back: the mail leaves without a file and Slack gets one line', async () => {
  for (const pdf of [async () => ({ ok: false, error: 'browser-429' }), async () => { throw new Error('x'); }, async () => ({ ok: true, bytes: new Uint8Array(2000).buffer })]) {
    const env = { RATE: kv() }, slack = [], mails = [];
    const out = await periodicReport(env, { now: TUE, income: async () => ({ income: INC }), post: async (t, o) => slack.push([t, o]), mail: async m => { mails.push(m); return { ok: true }; }, to: 'owner@example.com', pdf });
    assert.equal(out.email, true); assert.equal(out.pdf, false); assert.ok(out.pdf_error);
    assert.equal(mails.length, 1); assert.equal(mails[0].attachments, undefined); assert.ok(!mails[0].html.includes('PDF'));
    assert.equal(slack.length, 2); assert.match(slack[1][0], /בלי קובץ ה-PDF/);
  }
});

test('a sender that refuses the file: the same mail is sent once more without it', async () => {
  const env = { RATE: kv() }, mails = [];
  const out = await periodicReport(env, { now: TUE, income: async () => ({ income: INC }), mail: async m => { mails.push(m); return m.attachments ? { ok: false, error: 'email-failed' } : { ok: true }; }, to: 'owner@example.com', pdf: async () => ({ ok: true, bytes: PDF.buffer }) });
  assert.equal(mails.length, 2); assert.ok(mails[0].attachments); assert.equal(mails[1].attachments, undefined);
  assert.equal(out.email, true); assert.equal(out.pdf, false); assert.match(out.pdf_error, /^mail-refused-file/);
});

test('a browser that never answers: after the wait the mail leaves without the file', async () => {
  const env = { RATE: kv() }, mails = []; const t0 = Date.now();
  const out = await periodicReport(env, { now: TUE, income: async () => ({ income: INC }), mail: async m => { mails.push(m); return { ok: true }; }, to: 'owner@example.com', pdf: () => new Promise(() => {}), pdfWaitMs: 40 });
  assert.ok(Date.now() - t0 < 2000); assert.equal(mails.length, 1); assert.equal(mails[0].attachments, undefined);
  assert.equal(out.email, true); assert.equal(out.pdf, false); assert.equal(out.pdf_error, 'pdf-timeout');
});
