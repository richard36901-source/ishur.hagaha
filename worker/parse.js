/* ============================================================================
   ishur.io · guest file parsing
   ----------------------------------------------------------------------------
   The upload page promises: column A = guest name, column B = phone,
   column C (optional) = how many invited. This module turns a raw uploaded
   CSV / XLSX / XLS into that shape, or throws when the bytes are not really
   a spreadsheet. All the "is this a real file" logic lives here, in code that
   can be unit-tested with node — Make only ever sees clean rows.
   ========================================================================== */

import * as XLSX from 'xlsx';

/* Same normalization the payment route uses: everything becomes 9725XXXXXXXX */
export function normPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('972')) return d;
  if (d.startsWith('0')) return '972' + d.slice(1);
  /* Excel and Numbers store phones as numbers and eat the leading zero:
     545764327 is really 0545764327. Nine digits starting with 5 = mobile. */
  if (/^5\d{8}$/.test(d)) return '972' + d;
  return d;
}
/* Richard 21/10: a foreign number written with its country code (+43…, +1…)
   is a WhatsApp number too. Israeli landlines stay out; Shir never dials abroad. */
export function isWaPhone(d) {
  d = String(d || '');
  if (/^9725\d{8}$/.test(d)) return true;
  if (d.startsWith('972')) return false;
  return /^[1-9]\d{8,14}$/.test(d);
}

/* ── cp1255 fallback ── old Hebrew Excel saves CSV in windows-1255, which the
   Workers runtime's TextDecoder does not know. Single-byte map, done by hand. */
const CP1255_HIGH = {
  0xA0: ' ', 0xA2: '¢', 0xA3: '£', 0xA4: '₪', 0xA5: '¥',
  0xB4: '´', 0xB7: '·', 0xBF: '¿',
};
function decodeCp1255(bytes) {
  let out = '';
  for (const b of bytes) {
    if (b < 0x80) out += String.fromCharCode(b);
    else if (b >= 0xE0 && b <= 0xFA) out += String.fromCharCode(0x05D0 + b - 0xE0); // א-ת
    else out += CP1255_HIGH[b] || ' ';
  }
  return out;
}

function decodeText(buf) {
  const bytes = new Uint8Array(buf);
  try {
    let text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1); // BOM
    return text;
  } catch {
    return decodeCp1255(bytes);
  }
}

/* ── CSV ── state machine so quoted cells with commas or newlines survive.
   Delimiter is whichever of , ; tab appears most outside quotes up front. */
export function parseCsv(text) {
  const head = text.slice(0, 2000);
  let best = ',', bestCount = -1;
  for (const d of [',', ';', '\t']) {
    const c = head.split(d).length;
    if (c > bestCount) { bestCount = c; best = d; }
  }
  const rows = [];
  let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQ = false;
      } else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === best) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(c => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  return rows;
}

/* Raw upload → array-of-arrays. Throws on anything that is not a spreadsheet. */
export function parseGuestFile(fileName, buf) {
  const name = String(fileName || '').toLowerCase();
  if (name.endsWith('.csv')) {
    return parseCsv(decodeText(buf));
  }
  /* xlsx is a ZIP (PK..), xls is a CFB container (D0 CF 11 E0). SheetJS is
     forgiving with garbage, so the magic bytes are checked here first —
     a renamed PDF or .exe stops at this line. */
  const m = new Uint8Array(buf.slice(0, 4));
  const isZip = m[0] === 0x50 && m[1] === 0x4B && m[2] === 0x03 && m[3] === 0x04;
  const isCfb = m[0] === 0xD0 && m[1] === 0xCF && m[2] === 0x11 && m[3] === 0xE0;
  if (!isZip && !isCfb) throw new Error('not-a-spreadsheet');
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array' });
  if (!wb.SheetNames[0]) throw new Error('empty-workbook');
  /* 23/11 (לירן ביטון: 14 tabs, one per side of the family, 370 rows, and only the first tab's 147 were read): every tab
     is read, one after the other, in the same three columns. A tab's own header row is dropped unless it is the first
     one, so row numbers in the report still start from the top of the first tab. Hidden tabs are left out. */
  const hidden = new Set(((wb.Workbook && wb.Workbook.Sheets) || []).filter(x => x && x.Hidden).map(x => x.name));
  const out = [];
  for (const name of wb.SheetNames) {
    if (hidden.has(name) || !wb.Sheets[name]) continue;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
    if (!out.length) { out.push(...rows); continue; }
    const r0 = rows[0] || [];
    /* a header has words in the phone column; a guest row with a bad number has digits and must reach the report */
    const headerLike = rows.length > 0 && !/\d/.test(String(r0[1] ?? '')) && (String(r0[0] ?? '').trim() !== '' || String(r0[1] ?? '').trim() !== '');
    out.push(...(headerLike ? rows.slice(1) : rows));
  }
  return out;
}

/* 24/11/2026: the next guest number of an event. A guest who was removed keeps the row and its id, so "live rows + 1"
   hands out an id that is already on the sheet (a 357-row list whose ids reach 358 would get a second 358, and every
   write by guest id would land on the wrong person). The next number is one past the highest ever given to the event. */
export function nextGuestSeq(rows, tok8, letter = '') {
  const re = new RegExp('^G-' + String(tok8 || '').replace(/[^0-9a-f]/gi, '') + '-' + letter + '(\\d+)$');
  let max = 0, n = 0;
  for (const g of rows || []) { const m = re.exec(String((g && g[2]) || '').trim()); if (m) { n++; max = Math.max(max, Number(m[1]) || 0); } }
  return Math.max(max, n) + 1;
}

/* 16/12 (Kahlon, six guests on one id): the rows of one event that hold an id an earlier row already holds, each with a fresh id → [{row, from, to}] (row is 1-based) */
export function reidPlan(ids, toks, token) {
  const tok8 = token.slice(0, 8), mine = [];
  toks.forEach((r, i) => { if (String((r || [])[0] || '').trim() === token) { const id = String((ids[i] || [])[0] || '').trim(); if (id) mine.push([i, id]); } });
  const like = mine.map(([, id]) => [, , id]);
  let nextN = nextGuestSeq(like, tok8), nextL = nextGuestSeq(like, tok8, 'L');
  const seen = new Set(), plan = [];
  for (const [i, id] of mine) {
    if (!seen.has(id)) { seen.add(id); continue; }
    const to = 'G-' + tok8 + '-' + (/-L\d+$/.test(id) ? 'L' + nextL++ : String(nextN++));
    seen.add(to); plan.push({ row: i + 1, from: id, to });
  }
  return plan;
}

/* 16/12: the guest ids that more than one row of the same event holds → { token: [id, …] }. Rows are sheet rows (id in C, token in AC). */
export function dupGuestIds(rows) {
  const seen = new Map(), out = {};
  for (const g of rows || []) {
    const id = String((g && g[2]) || '').trim(), tok = String((g && g[28]) || '').trim();
    if (!id || !tok) continue;
    const k = tok + '|' + id, n = (seen.get(k) || 0) + 1; seen.set(k, n);
    if (n === 2) (out[tok] = out[tok] || []).push(id);
  }
  return out;
}

/* Rows → guests, applying the column contract.
   Row 1 is treated as a header when its phone column is not a phone.
   Kept out: bad phones, landlines, duplicates — each with a reason, so the
   response can tell the client what was left behind. */
export function guestsFromRows(rows) {
  const guests = [], skipped = [], warnings = [], seen = new Set();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const name = String(r[0] ?? '').trim();
    const rawPhone = String(r[1] ?? '').trim();
    if (!name && !rawPhone) continue;
    const phone = normPhone(rawPhone);
    const mobile = isWaPhone(phone);
    if (i === 0 && !mobile) continue; // header row is welcome, silently skipped
    /* a bad row never kills the file — it lands in the report to the client */
    if (!mobile) { skipped.push({ row: i + 1, name, phone: rawPhone, why: 'מספר הטלפון לא תקין' }); continue; }
    if (seen.has(phone)) { skipped.push({ row: i + 1, name, phone: rawPhone, why: 'מספר כפול — מופיע כבר בשורה קודמת' }); continue; }
    seen.add(phone);
    if (!name) warnings.push({ row: i + 1, phone: rawPhone, why: 'חסר שם — נקלט בתור "אורח ' + (guests.length + 1) + '"' });
    const party = String(r[2] ?? '').trim();
    if (!/^\d{1,3}$/.test(party)) warnings.push({ row: i + 1, name: name || 'אורח', why: 'חסרה כמות מוזמנים — נרשם 1' });
    guests.push({
      name: name || 'אורח ' + (guests.length + 1),
      phone,
      party: /^\d{1,3}$/.test(party) ? party : '1',
    });
  }
  return { guests, skipped, warnings };
}
