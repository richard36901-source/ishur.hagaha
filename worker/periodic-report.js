/* ============================================================================
   The short report every three days (16/11/2026, Richard: "כל שלושה ימים…
   לסלאק ולמייל של החודש"). Sent by the Worker itself, so it does not depend on
   anybody's session. It carries only the numbers that come from the verified
   income (the same `income` the money screen reads): what came in this month,
   the VAT inside it, Grow's fees and the number of payments. Costs and profit
   stay on the full report page, which is linked, until that calculation is
   shared between the screen and the Worker — two different profit numbers
   would be worse than none.
   §1 pure (unit-tested in test/periodic-report.test.mjs) · §2 I/O
   ============================================================================ */
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const nis = n => '₪' + r2(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
import { HEEBO_HEBREW, HEEBO_LATIN } from './report-font.js';
const HE_MON = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const REPORT_URL = 'https://ishur.io/next/report.html';
export const ilDay = (ts = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts));
/* 05/12/2026 (Richard): Tuesday and Friday, in place of every third day */
export function isReportDay(dayIso) { const t = Date.parse(String(dayIso) + 'T12:00:00Z'); if (!Number.isFinite(t)) return false; const dow = new Date(t).getUTCDay(); return dow === 2 || dow === 5; }
export function monthIncome(income, month, upToDay) {
  const out = { revenue: 0, vat: 0, fees: 0, payments: 0, days_with_income: 0, last3: 0, fee_estimated: false };
  const from3 = new Date(Date.parse(upToDay + 'T12:00:00Z') - 2 * 86400e3).toISOString().slice(0, 10);
  for (const [day, d] of Object.entries(income || {})) {
    if (!day.startsWith(month) || day > upToDay) continue;
    out.revenue = r2(out.revenue + (Number(d.revenue) || 0)); out.vat = r2(out.vat + (Number(d.vat) || 0)); out.fees = r2(out.fees + (Number(d.fees) || 0)); out.payments += Number(d.payments) || 0;
    if (Number(d.revenue) > 0) out.days_with_income++; if (d.fee_estimated) out.fee_estimated = true;
    if (day >= from3) out.last3 = r2(out.last3 + (Number(d.revenue) || 0));
    if (Number(d.refunds) > 0) out.refunds = r2((out.refunds || 0) + Number(d.refunds));   /* 16/12: revenue above is already net of these */
  }
  out.after_vat = r2(out.revenue - out.vat); return out;
}
/* 22/12: the month of the ONE profit calculation (worker/profit.js), as the report shows it */
export function reportProfit(report, month) { return (report && Array.isArray(report.months) && report.months.find((x) => x.month === month)) || null; }
export function profitLines(pm) {
  if (!pm) return [];
  const c = pm.costs, tools = Math.round((c.fixed + c.manual) * 100) / 100;
  return [`• הוצאות ishur: ${nis(Math.round((c.total - c.fees) * 100) / 100)} (וואטסאפ ${nis(c.wa)} · שיחות ${nis(c.calls)} · דיילות ${nis(c.hostess)} · פרסום ${nis(c.ads)} · כלים ${nis(tools)})`,
    `• רווח ishur החודש: ${nis(pm.profit)}`,
    ...(pm.shared_total > 0 ? [`• כלים משותפים, לא יורדים מהרווח: ${nis(pm.shared_total)}`] : []),
    ...(pm.unverified.length ? [`• בלי חשבון אמיתי מאחורי המספר: ${pm.unverified.join(', ')}`] : []),
    ...(pm.gap_ils > 1 ? [`• פער מול Morning: ${nis(pm.gap_ils)} (${pm.gaps.length} שורות)`] : [])];
}
export function reportText(m, month, day, { truncated = false, profit = null } = {}) {
  if (profit) m = { ...m, revenue: profit.revenue, payments: profit.payments, refunds: profit.refunds, vat: profit.vat, after_vat: profit.net, fees: profit.fees, fee_estimated: profit.fees_estimated > 0 };
  const title = `📊 *הדוח התקופתי · ${HE_MON[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}* (עד ${day.slice(8, 10)}/${day.slice(5, 7)})`;
  return [title, '', `• הכנסות החודש: ${nis(m.revenue)} · ${m.payments} תשלומים`, ...(m.refunds > 0 ? [`• אחרי זיכויים ללקוחות: ${nis(m.refunds)} (כבר ירדו מההכנסות)`] : []), `• בשלושת הימים האחרונים: ${nis(m.last3)}`, `• אחרי מע״מ: ${nis(m.after_vat)} (מע״מ לתשלום ${nis(m.vat)})`,
    `• עמלות סליקה: ${nis(m.fees)}${m.fee_estimated ? ' (חלקן הערכה)' : ''}`, ...profitLines(profit), truncated ? '• שים לב: ' + (typeof truncated === 'string' ? truncated : 'יומן התשלומים נקרא חלקית, ייתכן שחסר תשלום') : '', '', profit ? 'הפירוט המלא במסך הכספים' : 'מה לעשות: הוצאות ורווח בדוח המלא', REPORT_URL].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n');
}
/* ── the mail (06/12 Richard: "still not tidy enough"): a brand band, the title, the date range, sections with a heading,
   one table row per number with the numbers in their own aligned column, the note in a box, one button to the full report.
   Right-to-left, one column, readable on a phone; inline styles only (mail clients drop <style>). The same page is the PDF. */
const PINE = '#0F2E22', GOLD = '#A8853C', INK = '#1B2620', MUTED = '#5F6B64', LINE = '#E7E4DA', PAPER = '#F4F2EA';
const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/* "₪1,700 (מע״מ לתשלום ₪306)" → the number for the aligned column + the words that explain it */
function splitValue(v) {
  const m = /^(-?₪[\d,.]+)\s*(.*)$/.exec(String(v).trim());
  if (!m) return { amount: '', note: String(v).trim() };
  return { amount: m[1], note: m[2].replace(/^·\s*/, '').replace(/^\((.*)\)$/, '$1').trim() };
}
const sectionOf = label => (/מע״מ|מע"מ|עמלות/.test(label) ? 'מע״מ ועמלות' : 'הכנסות');
export function reportParts(text) {
  const lines = String(text).split('\n').map(l => l.trim()).filter(Boolean);
  const head = (lines.shift() || '').replace(/[*📊]/g, '').trim();
  const hm = /^(.*?(\d{4}))\s*\(עד (\d{2})\/(\d{2})\)$/.exec(head);
  const out = { title: hm ? hm[1].trim() : head, range: hm ? `01/${hm[4]}/${hm[2]} – ${hm[3]}/${hm[4]}/${hm[2]}` : '', sections: [], warn: [], todo: [], notes: [], link: '', lead: '' };
  for (const l of lines) {
    if (/^https:\/\/ishur\.io\//.test(l)) { out.link = l; continue; }
    const m = /^•\s*([^:]+):\s*(.+)$/.exec(l);
    if (m && /^שים לב/.test(m[1])) { out.warn.push(m[2]); continue; }
    if (m) { const name = sectionOf(m[1]); let sec = out.sections.find(x => x.name === name); if (!sec) out.sections.push(sec = { name, rows: [] }); sec.rows.push({ label: m[1].trim(), ...splitValue(m[2]) }); if (!out.lead) out.lead = l.replace(/^•\s*/, ''); continue; }
    const t = /^מה לעשות:\s*(.+)$/.exec(l);
    if (t) out.todo.push(t[1]); else out.notes.push(l.replace(/^•\s*/, ''));
  }
  return out;
}
export function reportHtml(text, { pdf = false, attached = false } = {}) {
  const p = reportParts(text), font = 'font-family:Heebo,Arial,Helvetica,sans-serif';
  const h3 = t => '<h3 style="margin:26px 0 2px;padding:0 10px 0 0;border-right:3px solid ' + GOLD + ';font-size:15px;line-height:1.4;font-weight:700;color:' + PINE + '">' + esc(t) + '</h3>';
  const cell = 'padding:12px 0;border-bottom:1px solid ' + LINE + ';vertical-align:top';
  const row = r => '<tr><td style="' + cell + ';font-size:16px;color:' + INK + '">' + esc(r.label) + (r.amount && r.note ? '<div style="font-size:13px;line-height:1.5;color:' + MUTED + '">' + esc(r.note) + '</div>' : '') + '</td>' +
    '<td dir="ltr" align="left" style="' + cell + ';padding-right:16px;text-align:left;white-space:nowrap;font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;color:' + PINE + '">' + esc(r.amount || r.note) + '</td></tr>';
  const sections = p.sections.map(s => h3(s.name) + '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;border-collapse:collapse">' + s.rows.map(row).join('') + '</table>').join('');
  const warn = p.warn.map(w => '<p style="margin:20px 0 0;padding:12px 14px;background:#FBF6EA;border:1px solid #EADFC4;border-radius:8px;font-size:14px;line-height:1.6;color:' + INK + '"><b>שים לב:</b> ' + esc(w) + '</p>').join('');
  const notes = p.notes.map(n => '<p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:' + MUTED + '">' + esc(n) + '</p>').join('');
  const todo = p.todo.length || p.link ? h3('מה לעשות') + p.todo.map(t => '<p style="margin:8px 0 0;font-size:16px;line-height:1.6;color:' + INK + '">' + esc(t) + '</p>').join('') +
    (p.link ? '<p style="margin:14px 0 0"><a href="' + esc(p.link) + '" style="display:inline-block;background:' + PINE + ';color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-size:16px;font-weight:700">לדוח המלא</a></p>' : '') : '';
  return '<div dir="rtl" lang="he" style="margin:0;padding:' + (pdf ? '0' : '24px 12px') + ';background:' + (pdf ? '#ffffff' : PAPER) + ';' + font + ';font-size:16px;line-height:1.6;color:' + INK + ';text-align:right">' +
    (p.lead && !pdf ? '<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:' + PAPER + '">' + esc(p.lead) + '</div>' : '') +   /* the line a phone shows under the subject */
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid ' + LINE + ';border-radius:8px;overflow:hidden">' +
    '<div style="background:' + PINE + ';padding:16px 24px;font-size:14px;line-height:1.4;color:#D5DED8"><b style="font-size:18px;color:' + GOLD + '" dir="ltr">ishur.io</b> &nbsp;·&nbsp; דוח תקופתי</div>' +
    '<div style="padding:24px 24px 28px">' +
    '<h2 style="margin:0;font-size:22px;line-height:1.3;font-weight:700;color:' + PINE + '">' + esc(p.title) + '</h2>' +
    (p.range ? '<p style="margin:4px 0 0;font-size:14px;color:' + MUTED + '">התקופה: <span dir="ltr" style="white-space:nowrap">' + esc(p.range) + '</span></p>' : '') +
    sections + warn + notes + todo + '</div>' +
    '<div style="padding:14px 24px;border-top:1px solid ' + LINE + ';background:#FAF9F5;font-size:12px;line-height:1.5;color:' + MUTED + '">נשלח אוטומטית בימי שלישי ושישי' + (attached && !pdf ? ' · הדוח מצורף למייל גם כקובץ PDF' : '') + '</div>' +
    '</div></div>';
}
/* the same report as a page for the PDF: A4, and its own Hebrew font (Cloudflare's browser has none; report-font.js is
   built from assets/fonts/heebo-{hebrew,latin}-v28.woff2 with fs.readFileSync(f).toString('base64')) */
export function reportPdfHtml(text) {
  const face = (b64, range) => "@font-face{font-family:'Heebo';font-style:normal;font-weight:300 700;src:url(data:font/woff2;base64," + b64 + ") format('woff2');unicode-range:" + range + '}';
  return '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>' + esc(reportParts(text).title) + '</title><style>' +
    face(HEEBO_HEBREW, 'U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F') + face(HEEBO_LATIN, 'U+0000-00FF,U+2013-2014,U+2018-201D,U+2022,U+2026') +
    '@page{size:A4;margin:16mm 14mm}html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body>' + reportHtml(text, { pdf: true }) + '</body></html>';
}
export const isPdf = b => { try { const u = b instanceof Uint8Array ? b : new Uint8Array(b); return u.length > 800 && u[0] === 0x25 && u[1] === 0x50 && u[2] === 0x44 && u[3] === 0x46; } catch { return false; } };   /* "%PDF" */
/* the PDF itself: Cloudflare Browser Rendering through the Worker's own binding (wrangler.toml [browser] BROWSER), no key.
   → {ok:true, bytes:ArrayBuffer} or {ok:false, error}. Never throws: the mail goes out without the file. */
export async function reportPdf(env, html) {
  if (!env || !env.BROWSER || typeof env.BROWSER.quickAction !== 'function') return { ok: false, error: 'browser-binding-missing' };
  try {
    const r = await env.BROWSER.quickAction('pdf', { html, pdfOptions: { format: 'a4', printBackground: true, preferCSSPageSize: true } });
    if (r instanceof Response && !r.ok) return { ok: false, error: 'browser-' + r.status, detail: String(await r.text().catch(() => '')).slice(0, 200) };
    const bytes = r instanceof ArrayBuffer ? r : r instanceof Uint8Array ? r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength) : await (r instanceof Response ? r : new Response(r)).arrayBuffer();
    return isPdf(bytes) ? { ok: true, bytes } : { ok: false, error: 'not-a-pdf' };
  } catch (e) { return { ok: false, error: 'browser-failed', detail: String((e && e.message) || e).slice(0, 160) }; }
}

/* the payment log is read newest first; a cut read matters to this month only if it stopped before reaching the 1st */
export function monthCut(inc, month) {
  if (!inc) return false;
  const gaps = (inc.gaps || []).filter(d => String(d).startsWith(month)).sort();
  if (gaps.length) return 'יומן התשלומים של ' + gaps.map(d => d.slice(8, 10) + '/' + d.slice(5, 7)).join(', ') + ' נקרא חלקית, ייתכן שחסר שם תשלום';
  if (!inc.truncated) return false; const t = Number(inc.oldest) || Date.parse(inc.oldest || '');
  return !Number.isFinite(t) || !t || ilDay(t) > month + '-01' ? 'יומן התשלומים עוד לא נקרא עד תחילת החודש, ייתכן שחסר תשלום' : false;
}

/* ── §2 I/O ─────────────────────────────────────────────────────────────── */
/* 06/12: `pdf` (html → {ok, bytes}) adds the report to the same mail as a PDF file. A PDF that could not be made, or a mail
   the sender refuses with the file, never holds the report back: the mail goes out without it and Slack gets one line. */
export async function periodicReport(env, { now = Date.now(), income, profit, post, mail, to, pdf, pdfWaitMs = 20000, force = false } = {}) {
  const day = ilDay(now), hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hour12: false }).format(new Date(now))) % 24;
  if (!force && (!isReportDay(day) || hour < 9 || hour >= 21)) return { sent: false, why: 'not-due' };
  if (!env.RATE || typeof income !== 'function') return { sent: false, why: 'not-configured' };
  const mk = 'rep3:' + day; if (!force && await env.RATE.get(mk).catch(() => '1')) return { sent: false, why: 'already-sent' };
  const inc = await income(); if (!inc || !inc.income) return { sent: false, why: 'no-income-data' };
  await env.RATE.put(mk, new Date(now).toISOString(), { expirationTtl: 10 * 86400 });
  const pr = typeof profit === 'function' ? await profit().catch(() => null) : null;
  const month = day.slice(0, 7), text = reportText(monthIncome(inc.income, month, day), month, day, { truncated: monthCut(inc, month), profit: reportProfit(pr, month) });
  const out = { sent: true, slack: false, email: false };
  if (post) { try { await post(text, { key: 'report3', important: true, oneoff: true, urgent: true }); out.slack = true; } catch { out.slack = false; } }
  if (mail && to) {
    const msg = { to, from: { email: 'info@ishur.io', name: 'ishur.io' }, subject: text.split('\n')[0].replace(/[*📊]/g, '').trim(), text: text.replace(/\*/g, ''), html: reportHtml(text) };
    let file = null;
    if (typeof pdf === 'function') {
      let p = null, tm = null;   /* a browser that does not answer in 20 seconds is the same as no PDF: the mail does not wait for it */
      try { p = await Promise.race([pdf(reportPdfHtml(text)), new Promise(res => { tm = setTimeout(() => res({ ok: false, error: 'pdf-timeout' }), pdfWaitMs); })]); } catch { p = null; } finally { clearTimeout(tm); }
      if (p && p.ok && isPdf(p.bytes)) file = { filename: 'ishur-report-' + day + '.pdf', content: p.bytes, type: 'application/pdf', disposition: 'attachment' };
      else out.pdf_error = (p && p.error) || 'pdf-failed';
    }
    try {
      let r = await mail(file ? { ...msg, html: reportHtml(text, { attached: true }), attachments: [file] } : msg);
      if (file && !(r && r.ok)) { out.pdf_error = 'mail-refused-file:' + ((r && r.error) || ''); file = null; r = await mail(msg); }
      out.email = !!(r && r.ok); out.email_error = r && !r.ok ? r.error : undefined;
    } catch (e) { out.email = false; }
    if (typeof pdf === 'function') { out.pdf = !!(file && out.email);
      if (!out.pdf && out.email && post) { try { await post('הדוח התקופתי יצא במייל בלי קובץ ה-PDF (' + String(out.pdf_error || '').slice(0, 80) + ').', { key: 'report3-pdf', oneoff: true }); } catch {} } }
  }
  return out;
}
