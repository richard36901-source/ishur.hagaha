/* 29/12 next/vendors.html · הספקים שלנו, the owner's screen (worker/vendors.js, POST /api/vendors-admin).
   Four tabs: ספקים (list, add, edit, packages, photos, status) · פניות · הזמנות · כסף.
   A vendor's photo is read with the admin key (photo-get) and shown as a blob, so it also shows while the public page is closed. */
(function () {
  var CFG = window.ISHUR_CONFIG, $ = function (id) { return document.getElementById(id); };
  var key = ''; try { key = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
  var URL_ = CFG.endpoint('callers').replace(/\/api\/callers$/, '/api/vendors-admin');
  var D = null, tab = (location.hash || '').replace('#', ''), filt = '', open = {}, adding = false, PH = {}, MAX_SIDE = 1600;
  if (['vendors', 'leads', 'books', 'money'].indexOf(tab) < 0) tab = 'vendors';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmtPhone(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('972') === 0) { var l = '0' + d.slice(3); return l.length === 10 ? l.slice(0, 3) + '-' + l.slice(3, 6) + '-' + l.slice(6) : l; } return d; }
  function dm(iso) { if (!iso) return ''; var m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/); if (m) return m[3] + '.' + m[2] + '.' + m[1].slice(2); return new Date(iso).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Asia/Jerusalem' }); }
  function ils(n) { return '₪' + Number(n || 0).toLocaleString('he-IL'); }
  function toast(t) { if (window.IshurUX && IshurUX.toast) IshurUX.toast(t); }
  /* `live` keeps assets/ux.js from answering the list with an older copy from this tab: the money and the states are always the live ones */
  function api(body) { body.admin_key = key; body.live = Date.now(); return fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { if (r.status === 403) { $('gate').hidden = false; $('main').hidden = true; return null; } return r.json(); }).catch(function () { return null; }); }
  function bad(j) { toast(j && j.he ? j.he : 'השינוי לא נשמר. לנסות שוב.'); }
  function put(list, row, k) { for (var i = 0; i < list.length; i++) if (list[i][k] === row[k]) { list[i] = row; return; } list.unshift(row); }
  function vOf(id) { return D.vendors.filter(function (v) { return v.id === id; })[0]; }
  function opts(map, sel) { return Object.keys(map).map(function (k) { return '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(map[k]) + '</option>'; }).join(''); }
  function moneyLine(m) { return m ? 'הלקוח משלם ' + ils(m.price) + ' בסך הכול: ' + ils(m.deposit) + ' מקדמה אלינו (העמלה שלנו), ו־' + ils(m.balance) + ' לספק.' : ''; }

  /* ── vendors ── */
  function fields(v) {
    return '<div class="vn-f two">'
      + '<div><label>שם העסק (מוצג ללקוחות)</label><input type="text" data-v="name" maxlength="60" value="' + esc(v.name) + '"></div>'
      + '<div><label>איש קשר</label><input type="text" data-v="contact" maxlength="60" value="' + esc(v.contact) + '"></div>'
      + '<div><label>נייד (לא מוצג ללקוחות, לעולם)</label><input type="tel" dir="ltr" data-v="phone" maxlength="16" value="' + esc(fmtPhone(v.phone)) + '"></div>'
      + '<div><label>קטגוריה</label><select class="vn-in" data-v="category"><option value="">בחירה</option>' + opts(D.cats, v.category) + '</select></div>'
      + '</div>'
      + '<div><span class="vn-lab">אזורים</span><div class="vn-row">' + D.areas.map(function (a) { return '<label class="vn-ck"><input type="checkbox" data-area value="' + esc(a) + '"' + ((v.areas || []).indexOf(a) >= 0 ? ' checked' : '') + '>' + esc(a) + '</label>'; }).join('') + '</div></div>'
      + '<div class="vn-f two">'
      + '<div><label>העמלה שלנו באחוזים מהמחיר</label><input type="number" inputmode="decimal" min="0" max="50" step="0.5" data-v="fee_pct" value="' + esc(v.fee_pct || 0) + '"></div>'
      + '<div><label>או מקדמה קבועה בשקלים (גוברת על האחוז)</label><input type="number" inputmode="numeric" min="0" step="10" data-v="deposit_fixed" value="' + esc(v.deposit_fixed || 0) + '"></div>'
      + '</div>'
      + '<div><label>כמה מילים על הספק (מוצג ללקוחות)</label><textarea data-v="about" maxlength="300">' + esc(v.about) + '</textarea></div>'
      + '<div><label>הערות שלנו (פנימי)</label><textarea data-v="notes" maxlength="1000">' + esc(v.notes) + '</textarea></div>'
      + '<div class="vn-f two"><div><label>מזהה מסמך ההסכם</label><input type="text" data-v="agreement" maxlength="120" value="' + esc(v.agreement) + '"></div>'
      + '<div><label>טווח מחירים שהספק כתב</label><input type="text" data-v="price_range" maxlength="60" value="' + esc(v.price_range) + '"></div></div>'
      + '<div><label>קישור לעבודות</label><input type="url" dir="ltr" data-v="link" maxlength="200" value="' + esc(v.link) + '">' + (/^https?:\/\//i.test(v.link || '') ? ' <a class="vn-m" target="_blank" rel="noopener noreferrer" href="' + esc(v.link) + '">פתיחה בלשונית חדשה</a>' : '') + '</div>';
  }
  function pkgRow(v, p) {
    var m = p && (v.money || []).filter(function (x) { return x.id === p.id; })[0];
    return '<div class="vn-pk" data-pkg="' + esc(p ? p.id : '') + '">'
      + '<div><label>שם החבילה</label><input type="text" data-p="title" maxlength="60" value="' + esc(p ? p.title : '') + '"></div>'
      + '<div><label>מחיר ללקוח ₪</label><input type="number" inputmode="numeric" min="0" data-p="price" value="' + esc(p ? p.price : '') + '"></div>'
      + '<div><label>מקדמה ₪ (ריק = לפי הספק)</label><input type="number" inputmode="numeric" min="0" data-p="deposit" value="' + esc(p && p.deposit != null ? p.deposit : '') + '"></div>'
      + '<div><label>מה כלול</label><input type="text" data-p="includes" maxlength="300" value="' + esc(p ? p.includes : '') + '"></div>'
      + '<div class="vn-row"><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm" data-act="pkg-save">' + (p ? 'שמירה' : 'הוספת חבילה') + '</button>' + (p ? '<button type="button" class="ic-btn ic-btn-ghost ic-btn-sm" data-act="pkg-del">מחיקה</button>' : '') + '</div>'
      + (m ? '<div class="vn-money">' + esc(moneyLine(m)) + '</div>' : '') + '</div>';
  }
  function photos(v) {
    var list = v.portfolio || [];
    return '<div><h4 class="vn-h4">תמונות · ' + list.length + ' מתוך ' + D.max_photos + '</h4><div class="vn-ph">' + list.map(function (x) { var u = PH[v.id + x.key]; return '<figure data-key="' + esc(x.key) + '">' + (u ? '<img src="' + u + '" alt="' + esc(x.alt) + '">' : '') + '<button type="button" class="ic-btn ic-btn-secondary ic-btn-sm" data-act="photo-del">מחיקה</button></figure>'; }).join('') + '</div>'
      + (list.length < D.max_photos ? '<label class="vn-up"><input type="file" accept="image/jpeg,image/png" data-up>העלאת תמונה</label> <span class="vn-m">JPG או PNG. התמונה מוקטנת לפני ההעלאה.</span>' : '<p class="vn-m">הגענו למספר התמונות המרבי. מוחקים אחת כדי להוסיף.</p>') + '</div>';
  }
  function vendorCard(v) {
    var isOpen = !!open[v.id], S = D.statuses, need = [];
    if (!(v.packages || []).length) need.push('חבילה עם מחיר'); if (!(v.areas || []).length) need.push('אזור'); if (!(v.portfolio || []).length) need.push('תמונות');
    var h = '<article class="vn-c" data-id="' + esc(v.id) + '"><div class="vn-hd"><div><h3>' + esc(v.name) + '</h3><div class="vn-sub">' + esc(D.cats[v.category] || 'בלי קטגוריה') + ' · ' + esc((v.areas || []).join(' · ') || 'לא נבחר אזור') + '</div></div><span class="vn-st ' + esc(v.status) + '">' + esc(S[v.status] || v.status) + '</span></div>';
    h += '<div class="vn-kpi"><span><b>' + (v.packages || []).length + '</b> חבילות</span><span><b>' + (v.portfolio || []).length + '</b> תמונות</span>' + (v.src === 'join' ? '<span>מילא את הטופס ' + esc(dm(v.at)) + '</span>' : '') + '</div>';
    if (v.flag) h += '<div class="vn-warn">לבדוק לפני שחוזרים אליו: ' + (v.flag === 'flood' ? 'הגיעו הרבה טפסים מאותה כתובת באותה שעה.' : 'הטופס מולא בצורה שנראית אוטומטית.') + ' <button type="button" class="ic-btn ic-btn-ghost ic-btn-sm" data-act="unflag">בדקתי, תקין</button></div>';
    if (v.status !== 'active' && need.length) h += '<div class="vn-m" style="margin-top:.35rem">חסר כדי להציג ללקוחות: ' + esc(need.join(', ')) + '.</div>';
    h += '<div class="vn-acts"><a href="tel:+' + esc(v.phone) + '">חיוג לספק</a><select data-act="status" aria-label="סטטוס">' + opts(S, v.status) + '</select><button type="button" data-act="more" aria-expanded="' + isOpen + '">' + (isOpen ? 'סגירת הפרטים' : 'כל הפרטים') + '</button></div>';
    if (!isOpen) return h + '</article>';
    h += '<div class="vn-more">' + fields(v) + '<div><button type="button" class="ic-btn ic-btn-primary" data-act="save" style="min-height:44px">שמירת הפרטים</button></div>'
      + '<div><h4 class="vn-h4">חבילות · ' + (v.packages || []).length + ' מתוך ' + D.max_packages + '</h4>' + (v.packages || []).map(function (p) { return pkgRow(v, p); }).join('') + ((v.packages || []).length < D.max_packages ? pkgRow(v, null) : '') + '</div>' + photos(v) + '</div>';
    return h + '</article>';
  }
  function vendorsView() {
    var S = D.statuses, n = function (s) { return D.vendors.filter(function (v) { return !s || v.status === s; }).length; };
    var h = '<div class="vn-bar"><button class="vn-chip" data-filt="" aria-pressed="' + (filt === '') + '">הכול · ' + n('') + '</button>' + Object.keys(S).map(function (k) { return '<button class="vn-chip" data-filt="' + k + '" aria-pressed="' + (filt === k) + '">' + esc(S[k].split(',')[0]) + ' · ' + n(k) + '</button>'; }).join('') + '<button type="button" class="ic-btn ic-btn-primary" data-act="add">ספק חדש</button></div>';
    if (adding) h += '<article class="vn-c" data-id=""><h3>ספק חדש</h3><div class="vn-more" style="border-top:0;margin-top:.3rem;padding-top:.3rem">' + fields({ areas: [] }) + '<div class="vn-row"><button type="button" class="ic-btn ic-btn-primary" data-act="save" style="min-height:44px">הוספה</button><button type="button" class="ic-btn ic-btn-ghost" data-act="add-cancel" style="min-height:44px">ביטול</button></div><p class="vn-m">אחרי ההוספה מוסיפים חבילות ותמונות, ורק אז מסמנים "פעיל".</p></div></article>';
    var rows = D.vendors.filter(function (v) { return !filt || v.status === filt; });
    return h + (rows.length ? rows.map(vendorCard).join('') : adding ? '' : '<p class="vn-empty">' + (D.vendors.length ? 'אין כאן ספק כרגע.' : 'עוד אין ספקים. מוסיפים ספק כאן, או שולחים לספק את הקישור לטופס שלמעלה.') + '</p>');
  }
  function readV(box) { var x = {}; [].forEach.call(box.querySelectorAll('[data-v]'), function (i) { x[i.getAttribute('data-v')] = i.value; }); x.areas = [].map.call(box.querySelectorAll('[data-area]:checked'), function (i) { return i.value; }); return x; }
  function loadPhotos(v) { (v.portfolio || []).forEach(function (x) { var k = v.id + x.key; if (PH[k] || PH[k] === '') return; PH[k] = ''; api({ action: 'photo-get', id: v.id, key: x.key }).then(function (j) { if (!(j && j.ok && j.data)) { delete PH[k]; return; } PH[k] = 'data:' + j.mime + ';base64,' + j.data; var f = document.querySelector('.vn-c[data-id="' + v.id + '"] figure[data-key="' + x.key + '"]'); if (f && !f.querySelector('img')) { var im = document.createElement('img'); im.src = PH[k]; im.alt = x.alt || ''; f.insertBefore(im, f.firstChild); } }); }); }
  /* the photo is made smaller on the device (longest side 1600px, JPEG), so an upload is a few hundred KB */
  function shrink(file) {
    return new Promise(function (res, rej) {
      var im = new Image(), u = URL.createObjectURL(file);
      im.onload = function () { var k = Math.min(1, MAX_SIDE / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k)), c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(im, 0, 0, w, h); URL.revokeObjectURL(u); res({ data: c.toDataURL('image/jpeg', 0.85), w: w, h: h }); };
      im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('image')); }; im.src = u;
    });
  }

  /* ── requests ── */
  function leadsView() {
    if (!D.leads.length) return '<p class="vn-empty">עוד אין פניות. כשלקוח לוחץ "בדיקת תאריך" בעמוד הספקים, הפנייה מופיעה כאן.</p>';
    return D.leads.map(function (l) {
      return '<article class="vn-c" data-key="' + esc(l.key) + '"><div class="vn-hd"><div><h3>' + esc(l.name || 'לקוח') + '</h3><div class="vn-sub">' + esc(l.vendor_name) + (l.pkg_title ? ' · ' + esc(l.pkg_title) + ' · ' + ils(l.price) : '') + '</div></div><span class="vn-st ' + esc(l.state) + '">' + esc(D.lead_states[l.state] || l.state) + '</span></div>'
        + '<div class="vn-kpi"><span>תאריך האירוע: <b>' + esc(dm(l.date) || 'לא נכתב') + '</b></span><span>נשלחה ' + esc(dm(l.at)) + '</span><span dir="ltr">' + esc(fmtPhone(l.phone)) + '</span></div>'
        + (l.note ? '<div class="vn-sub" style="margin-top:.4rem">הלקוח כתב: ' + esc(l.note) + '</div>' : '')
        + '<div class="vn-acts"><a href="tel:+' + esc(l.phone) + '">חיוג ללקוח</a><select data-act="lead-state" aria-label="מצב הפנייה">' + opts(D.lead_states, l.state) + '</select>' + (l.book ? '<button type="button" data-act="goto-book">להזמנה</button>' : '<button type="button" data-act="book-from-lead">פתיחת הזמנה</button>') + '</div>'
        + '<div style="margin-top:.6rem"><label class="vn-lab">הערות שלנו</label><textarea data-act="lead-note" maxlength="500">' + esc(l.team_note) + '</textarea></div></article>';
    }).join('');
  }

  /* ── bookings ── */
  function bookCard(k) {
    var paid = k.pay && k.pay.status === 'paid', h = '<article class="vn-c" data-book="' + esc(k.id) + '"><div class="vn-hd"><div><h3>' + esc(k.client_name || 'לקוח') + '</h3><div class="vn-sub">' + esc(k.vendor_name) + ' · ' + esc(k.pkg_title) + '</div></div><span class="vn-st ' + esc(k.state) + '">' + esc(D.book_states[k.state] || k.state) + '</span></div>';
    h += '<div class="vn-kpi"><span>אירוע: <b>' + esc(dm(k.date) || 'לא נכתב') + '</b></span><span>מחיר <b>' + ils(k.price) + '</b></span><span>מקדמה אלינו <b>' + ils(k.deposit) + '</b></span><span>יתרה לספק <b>' + ils(k.balance) + '</b></span><span dir="ltr">' + esc(fmtPhone(k.client_phone)) + '</span></div>';
    if (paid) h += '<div class="vn-sub" style="margin-top:.45rem">המקדמה שולמה ' + esc(dm(k.pay.at)) + ' · אסמכתא ' + esc(k.pay.ref) + (k.pay.method === 'manual' ? ' · סומן ידנית <button type="button" class="ic-btn ic-btn-ghost ic-btn-sm" data-act="unpay">ביטול הסימון</button>' : '') + '</div>';
    if (k.refund && k.refund.ref) h += '<div class="vn-sub">המקדמה הוחזרה ' + esc(dm(k.refund.at)) + ' · אסמכתא ' + esc(k.refund.ref) + '</div>';
    h += '<div class="vn-acts"><a href="tel:+' + esc(k.client_phone) + '">חיוג ללקוח</a><select data-act="book-state" aria-label="מצב ההזמנה">' + Object.keys(D.book_states).filter(function (s) { return s !== 'deposit-paid' || paid; }).map(function (s) { return '<option value="' + s + '"' + (s === k.state ? ' selected' : '') + '>' + esc(D.book_states[s]) + '</option>'; }).join('') + '</select></div>';
    if (!paid && k.state !== 'cancelled') h += '<div class="vn-row" style="margin-top:.6rem"><input type="text" data-ref maxlength="80" placeholder="אסמכתא לתשלום (מספר אישור או קבלה)" aria-label="אסמכתא לתשלום" style="flex:1 1 200px"><button type="button" class="ic-btn ic-btn-primary" data-act="paid" style="min-height:44px">מקדמה שולמה</button></div><p class="vn-m">בשלב הזה מסמנים ידנית. קישור תשלום ללקוח יתווסף בהמשך.</p>';
    if (paid && k.state === 'cancelled' && !(k.refund && k.refund.ref)) h += '<div class="vn-row" style="margin-top:.6rem"><input type="text" data-refund maxlength="80" placeholder="אסמכתא להחזר" aria-label="אסמכתא להחזר" style="flex:1 1 200px"><button type="button" class="ic-btn ic-btn-secondary" data-act="refund" style="min-height:44px">המקדמה הוחזרה</button></div><p class="vn-m">הסימון כאן לא מחזיר כסף. את ההחזר עצמו עושים במערכת התשלומים.</p>';
    return h + '</article>';
  }
  function booksView() {
    var act = D.vendors.filter(function (v) { return (v.packages || []).length; });
    var h = '<article class="vn-c" id="newBook"><h3>הזמנה חדשה ביד</h3><div class="vn-f two" style="margin-top:.5rem">'
      + '<div><label>ספק</label><select class="vn-in" id="nbV"><option value="">בחירה</option>' + act.map(function (v) { return '<option value="' + esc(v.id) + '">' + esc(v.name) + '</option>'; }).join('') + '</select></div>'
      + '<div><label>חבילה</label><select class="vn-in" id="nbP"><option value="">בוחרים קודם ספק</option></select></div>'
      + '<div><label>שם הלקוח</label><input type="text" id="nbN" maxlength="80"></div><div><label>נייד הלקוח</label><input type="tel" dir="ltr" id="nbT" maxlength="16"></div>'
      + '<div><label>תאריך האירוע</label><input type="date" id="nbD"></div></div><div style="margin-top:.6rem"><button type="button" class="ic-btn ic-btn-secondary" data-act="book-new" style="min-height:44px">פתיחת הזמנה</button></div></article>';
    return h + (D.books.length ? D.books.map(bookCard).join('') : '<p class="vn-empty">עוד אין הזמנות. הזמנה נפתחת מתוך פנייה, או ביד כאן למעלה.</p>');
  }

  /* ── money ── */
  function moneyView() {
    var m = D.money, MON = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
    var h = '<div class="vn-sum"><div><b>' + ils(m.deposits) + '</b><span>מקדמות שנגבו (העמלה שלנו)</span></div><div><b>' + ils(m.refunded) + '</b><span>הוחזר ללקוחות</span></div><div><b>' + ils(m.net) + '</b><span>נשאר אצלנו</span></div></div>';
    h += '<p class="vn-note">אין העברות לספקים במודל הזה. הלקוח משלם את היתרה לספק ישירות.</p>';
    if (!m.rows.length) return h + '<p class="vn-empty">עוד לא סומנה מקדמה ששולמה.</p>';
    return h + '<table class="vn-tbl"><thead><tr><th>חודש</th><th>ספק</th><th>הזמנות</th><th>מקדמות</th><th>הוחזר</th><th>נטו</th></tr></thead><tbody>' + m.rows.map(function (r) { var p = r.month.split('-'); return '<tr><td>' + MON[Number(p[1]) - 1] + ' ' + p[0] + '</td><td>' + esc(r.vendor_name) + '</td><td class="n">' + r.n + '</td><td class="n">' + ils(r.deposits) + '</td><td class="n">' + ils(r.refunded) + '</td><td class="n">' + ils(r.net) + '</td></tr>'; }).join('') + '</tbody></table>';
  }

  function paint() {
    if (!D) return;
    var MODE = { soon: 'עמוד הספקים ללקוחות סגור: מוצג רק "בקרוב". טופס ההצטרפות לספקים סגור.', join: 'עמוד הספקים ללקוחות סגור: מוצג רק "בקרוב". טופס ההצטרפות לספקים פתוח.', on: 'עמוד הספקים ללקוחות פתוח.' };
    $('modeLine').textContent = (MODE[D.mode] || '') + (D.interest ? ' ' + D.interest + ' לקוחות ביקשו עדכון כשזה נפתח.' : '');
    var nNew = D.leads.filter(function (l) { return l.state === 'new'; }).length, T = [['vendors', 'ספקים · ' + D.vendors.length], ['leads', 'פניות' + (nNew ? ' · ' + nNew + ' חדשות' : '')], ['books', 'הזמנות · ' + D.books.length], ['money', 'כסף']];
    $('tabs').innerHTML = T.map(function (t) { return '<button class="vn-tab" role="tab" data-tab="' + t[0] + '" aria-selected="' + (tab === t[0]) + '">' + esc(t[1]) + '</button>'; }).join('');
    $('view').innerHTML = tab === 'leads' ? leadsView() : tab === 'books' ? booksView() : tab === 'money' ? moneyView() : vendorsView();
    if (tab === 'vendors') D.vendors.forEach(function (v) { if (open[v.id]) loadPhotos(v); });
  }
  function load() { return api({ action: 'list' }).then(function (j) { if (j && j.ok === false && j.error === 'admin-only') { $('view').innerHTML = '<p class="vn-empty">' + esc(j.he) + '</p>'; $('tabs').hidden = true; return; } if (j && j.ok) { D = j; paint(); } }); }
  function saved(j, quiet) { if (!(j && j.ok)) { bad(j); return false; } if (j.row) put(D.vendors, j.row, 'id'); if (j.lead) put(D.leads, j.lead, 'key'); if (j.book) put(D.books, j.book, 'id'); if (!quiet) paint(); if (j.changed !== false) toast('נשמר.'); return true; }

  document.addEventListener('DOMContentLoaded', function () {
    if (location.hostname.indexOf('staging') === 0) $('joinUrl').textContent = 'https://staging.ishur.io/vendor-join';
    $('joinCopy').addEventListener('click', function () { var u = $('joinUrl').textContent; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { toast('הקישור הועתק.'); }, function () { toast(u); }); });
    $('main').hidden = false; load();
    $('tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (!b) return; tab = b.getAttribute('data-tab'); try { history.replaceState(null, '', '#' + tab); } catch (e2) {} if (tab === 'money' || tab === 'books') load(); else paint(); });
    var view = $('view');
    view.addEventListener('click', function (e) {
      var f = e.target.closest('[data-filt]'); if (f) { filt = f.getAttribute('data-filt'); paint(); return; }
      var b = e.target.closest('button[data-act]'); if (!b) return; var act = b.getAttribute('data-act');
      var card = b.closest('.vn-c'), id = card && card.getAttribute('data-id');
      if (act === 'add') { adding = true; paint(); var n = view.querySelector('.vn-c[data-id=""] [data-v=name]'); if (n) n.focus(); return; }
      if (act === 'add-cancel') { adding = false; paint(); return; }
      if (act === 'more') { open[id] = !open[id]; paint(); return; }
      if (act === 'save') { var x = readV(card); if (id) x.id = id; b.disabled = true; api({ action: 'save', vendor: x }).then(function (j) { b.disabled = false; if (!(j && j.ok)) return bad(j); if (!id) { adding = false; open[j.row.id] = true; } saved(j); }); return; }
      if (act === 'unflag') { api({ action: 'save', vendor: { id: id, flag: '' } }).then(saved); return; }
      if (act === 'pkg-save' || act === 'pkg-del') { var row = b.closest('.vn-pk'), pid = row.getAttribute('data-pkg'), g = function (k) { return row.querySelector('[data-p=' + k + ']').value; };
        api(act === 'pkg-del' ? { action: 'pkg-del', id: id, pkg_id: pid } : { action: 'pkg', id: id, pkg: { id: pid, title: g('title'), price: g('price'), deposit: g('deposit'), includes: g('includes') } }).then(saved); return; }
      if (act === 'photo-del') { var fg = b.closest('figure'); api({ action: 'photo-del', id: id, key: fg.getAttribute('data-key') }).then(saved); return; }
      var lk = card && card.getAttribute('data-key'), bk = card && card.getAttribute('data-book');
      if (act === 'book-from-lead') { b.disabled = true; api({ action: 'book-new', lead: lk }).then(function (j) { b.disabled = false; if (saved(j, true)) { tab = 'books'; load(); } }); return; }
      if (act === 'goto-book') { tab = 'books'; load(); return; }
      if (act === 'book-new') { api({ action: 'book-new', vendor: $('nbV').value, pkg: $('nbP').value, client_name: $('nbN').value, client_phone: $('nbT').value, date: $('nbD').value }).then(function (j) { if (saved(j, true)) load(); }); return; }
      if (act === 'paid') { var ref = card.querySelector('[data-ref]'); if (ref.value.trim().length < 2) { toast('כותבים אסמכתא לתשלום.'); ref.focus(); return; } api({ action: 'book-set', id: bk, state: 'deposit-paid', pay_ref: ref.value }).then(function (j) { if (saved(j, true)) load(); }); return; }
      if (act === 'unpay') { api({ action: 'book-set', id: bk, unpay: true }).then(function (j) { if (saved(j, true)) load(); }); return; }
      if (act === 'refund') { var rf = card.querySelector('[data-refund]'); if (rf.value.trim().length < 2) { toast('כותבים אסמכתא להחזר.'); rf.focus(); return; } api({ action: 'book-set', id: bk, refund_ref: rf.value }).then(function (j) { if (saved(j, true)) load(); }); return; }
    });
    view.addEventListener('change', function (e) {
      var el = e.target, card = el.closest('.vn-c'); if (!card) return; var act = el.getAttribute('data-act');
      if (el.id === 'nbV') { var v = vOf(el.value); $('nbP').innerHTML = v ? v.packages.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.title) + ' · ' + ils(p.price) + '</option>'; }).join('') : '<option value="">בוחרים קודם ספק</option>'; return; }
      if (act === 'status') { api({ action: 'save', vendor: { id: card.getAttribute('data-id'), status: el.value } }).then(function (j) { if (!saved(j)) paint(); }); return; }
      if (act === 'lead-state') { api({ action: 'lead-set', key: card.getAttribute('data-key'), state: el.value }).then(function (j) { if (!saved(j)) paint(); }); return; }
      if (act === 'lead-note') { api({ action: 'lead-set', key: card.getAttribute('data-key'), team_note: el.value }).then(function (j) { saved(j, true); }); return; }
      if (act === 'book-state') { api({ action: 'book-set', id: card.getAttribute('data-book'), state: el.value }).then(function (j) { if (!saved(j)) paint(); }); return; }
      if (el.hasAttribute('data-up') && el.files && el.files[0]) { var id = card.getAttribute('data-id'), lab = el.closest('.vn-up'); lab.lastChild.textContent = 'מעלים…';
        shrink(el.files[0]).then(function (im) { return api({ action: 'photo', id: id, data: im.data, w: im.w, h: im.h, alt: (vOf(id) || {}).name || '' }).then(function (j) { if (j && j.ok && j.key) PH[id + j.key] = im.data; saved(j); }); }, function () { toast('אפשר להעלות רק תמונת JPG או PNG.'); paint(); }); }
    });
  });
})();
