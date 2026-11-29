/* ============================================================================
   ishur.io · assets/client-file.js · the client's file page (תיק לקוח, 28/11/2026)
   ----------------------------------------------------------------------------
   IshurClientFile.mount(el, { base, adminKey, token, phone, day })
   Talks to POST <base>/api/client-file (worker/client-file.js). The page holds nothing of its own: every window of the
   timeline, every attachment link and every proof document comes from the Worker, which checks the role and writes
   the access to the audit log.
   ========================================================================== */
(function () {
  if (window.IshurClientFile) return;
  var KIND_IC = { message: 'chat', call: 'phone', action: 'pen', view: 'link', login: 'user', payment: 'wallet', invoice: 'file', consent: 'check', upload: 'clipboard', note: 'pin', task: 'clipboard', lead: 'star', service: 'share', app: 'install', team: 'gear', guest: 'user', system: 'clock' };
  var VIA = { pin: 'כניסה בקוד אישי', link: 'מהקישור האישי', app: 'אפליקציה', board: 'בלוח הלקוח' };
  var STR = { chain: 'רשומה בשרשרת חתימות', hashed: 'רשומה עם טביעת SHA-256 מזמן הכתיבה', recorded: 'רשומה ביומן', derived: 'הערך הקודם חושב', weak: 'בלי זיהוי מבצע מאומת' };
  var STATUS = { read: 'נקרא', delivered: 'נמסר', sent: 'נשלח', failed: 'נכשל' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ic(n, cls) { return window.IshurIcons ? IshurIcons.svg(n, cls || 'ic') : ''; }
  function il(ts, opt) { return new Intl.DateTimeFormat('he-IL', Object.assign({ timeZone: 'Asia/Jerusalem' }, opt)).format(new Date(ts)); }
  function dayKey(ts) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts)); }
  function mmss(s) { s = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function localPhone(p) { p = String(p || ''); return p.indexOf('972') === 0 ? '0' + p.slice(3) : p; }

  function mount(root, opt) {
    var S = { entries: [], ids: {}, cursor: null, done: false, loading: false, sel: {}, f: { q: '', kind: '', actor: '', only_client: false, disputes: false }, identity: null, hit: '', before: '', gen: 0, auto: 0 };
    var hash = /[#&]e=([A-Za-z0-9_]+)/.exec(location.hash || '');
    if (hash) { S.hit = hash[1]; var m = /^[a-z](\d{12,14})_/.exec(S.hit); if (m) S.before = dayKey(Number(m[1])).replace(/-/g, ''); }
    if (!S.before && /^\d{4}-\d{2}-\d{2}$/.test(opt.day || '')) S.before = opt.day.replace(/-/g, '');

    function api(body) {
      var payload = Object.assign({ admin_key: opt.adminKey, token: opt.token || undefined, phone: opt.token ? undefined : opt.phone || undefined }, body || {});
      return fetch(opt.base + '/api/client-file', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
        .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'bad-answer' }; }).then(function (j) { j.__status = r.status; return j; }); })
        .catch(function () { return { ok: false, error: 'network' }; });
    }

    if (!opt.token && !opt.phone) {
      root.innerHTML = '<div class="idc"><div class="nm">איזה לקוח לפתוח?</div><div class="mt">מספר הטלפון של הלקוח, או הקישור ללוח הבקרה שלו.</div>' +
        '<form class="open-form" id="cf-open"><input type="text" id="cf-who" inputmode="text" autocomplete="off" aria-label="טלפון או קישור ללוח" placeholder="050-0000000 או קישור ללוח"><button class="btn pri ic-btn ic-btn-primary" type="submit">פתיחת התיק</button></form></div>';
      root.querySelector('#cf-open').addEventListener('submit', function (e) {
        e.preventDefault();
        var v = root.querySelector('#cf-who').value.trim(), t = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(v);
        if (t) location.search = '?t=' + t[0].toLowerCase(); else if (v.replace(/\D/g, '').length >= 9) location.search = '?p=' + v.replace(/\D/g, '');
      });
      return;
    }

    /* 29/11 Richard: nothing heavy loads by itself. The page opens on the head (a handful of reads); the timeline is
       either downloaded whole as one document, or shown here after a deliberate click. */
    root.innerHTML = '<div id="cf-id"><div class="sk" style="height:150px"></div></div><div id="cf-msg"></div>' +
      '<div id="cf-start" hidden><div class="pick">' +
        '<section class="pk"><h2>' + ic('download') + 'ציר הזמן המלא, כמסמך</h2><p>כל מה שתועד על הלקוח, מההתחלה ועד עכשיו, בקובץ אחד להורדה. אפשר לצמצם לפני ההפקה.</p>' +
          '<div class="opts"><label>מתאריך<input type="date" id="cf-d-from"></label><label>עד תאריך<input type="date" id="cf-d-to"></label>' +
          '<label>מה לכלול<select id="cf-d-topic"><option value="">הכול</option></select></label></div>' +
          '<label class="chk ic-check"><input type="checkbox" id="cf-d-oc"> רק פעולות הלקוח</label>' +
          '<div><button class="btn pri ic-btn ic-btn-primary" id="cf-dl-go">' + ic('download') + 'הורדת ציר הזמן המלא</button></div><div id="cf-dl-st" aria-live="polite"></div></section>' +
        '<section class="pk"><h2>' + ic('clock') + 'הצגה כאן, על המסך</h2><p id="cf-show-p">ציר הזמן נטען לדף, עם סינון, חיפוש ובחירת רשומות למסמך תיעוד.</p>' +
          '<div><button class="btn ic-btn ic-btn-secondary" id="cf-show">הצגה כאן</button></div><p class="hint">טעינה מלאה, עשויה לקחת כמה שניות.</p></section>' +
      '</div></div>' +
      '<div id="cf-live" hidden>' +
      '<div class="fb" id="cf-fb"><div class="row">' +
        '<input type="search" id="cf-q" placeholder="חיפוש בתיק: מילה, שם, מספר" aria-label="חיפוש בתיק">' +
        '<select id="cf-kind" aria-label="סוג רשומה"><option value="">כל הסוגים</option></select>' +
        '<select id="cf-actor" aria-label="מי ביצע"><option value="">כולם</option><option value="client">הלקוח</option><option value="team">צוות</option><option value="system">מערכת</option></select>' +
        '<input type="date" id="cf-date" aria-label="מעבר לתאריך">' +
      '</div><div class="row" style="margin-top:.4rem">' +
        '<button class="btn ic-chip" id="cf-oc" aria-pressed="false">' + ic('user') + 'רק פעולות הלקוח</button>' +
        '<button class="btn ic-chip" id="cf-dp" aria-pressed="false">' + ic('alert') + 'רלוונטי למחלוקת</button>' +
        '<span class="xp" style="margin-inline-start:auto"><button class="btn pri ic-btn ic-btn-primary ic-btn-sm" id="cf-xb" aria-haspopup="true" aria-expanded="false">' + ic('download') + 'מסמך תיעוד</button>' +
          '<div class="xpm ic-menu" id="cf-xm" role="menu">' +
            '<button class="ic-menu-i" role="menuitem" id="cf-x-sel" disabled>הרשומות שסומנו (0)</button>' +
            '<div class="rng"><input type="date" id="cf-x-from" aria-label="מתאריך" data-im="off"><span>עד</span><input type="date" id="cf-x-to" aria-label="עד תאריך" data-im="off"></div>' +
            '<button class="ic-menu-i" role="menuitem" id="cf-x-chg">כל השינויים בטווח התאריכים</button>' +
            '<button class="ic-menu-i" role="menuitem" id="cf-x-all">כל הרשומות בטווח התאריכים</button>' +
          '</div></span>' +
      '</div><div class="cnt" id="cf-cnt" aria-live="polite"></div></div>' +
      '<div id="cf-tl" aria-busy="false"></div><div id="cf-more"></div></div><div id="cf-ret"></div>';
    var $ = function (id) { return root.querySelector('#' + id); };
    if (window.IshurRec) {
      IshurRec.bind(root);
      /* a voice note from the chat: fetched through its signed link, played by our player */
      IshurRec.addLoader('cf', function (id) { var u = S.media[id]; return u ? fetch(u).then(function (r) { if (!r.ok) throw new Error('gone'); return r.blob(); }) : Promise.reject(new Error('no-link')); });
    }
    S.media = {};
    function fbh() { try { document.documentElement.style.setProperty('--fbh', $('cf-fb').offsetHeight + 'px'); } catch (e) {} }
    window.addEventListener('resize', fbh);

    /* ── identity ── */
    function stamp(ok, label, small) { return '<div class="st ' + (ok ? 'ok' : 'no') + '"><b>' + ic(ok ? 'check' : 'hourglass') + esc(label) + '</b><small>' + esc(small) + '</small></div>'; }
    function renderIdentity(r) {
      var id = r.identity, st = r.stamps || {}, ev = id.event || {};
      var d = function (iso) { var t = Date.parse(iso || ''); return t ? il(t, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
      var others = (id.events || []).filter(function (e) { return e.token !== id.token; });
      $('cf-id').innerHTML = '<div class="idc"><div class="nm">' + esc(id.name || 'לקוח') + '</div><div class="mt">' +
        (id.phones || []).map(function (p) { return '<span>' + ic('phone') + '<span class="mono">' + esc(localPhone(p)) + '</span></span>'; }).join('') +
        (ev.name ? '<span>' + ic('heart') + esc(ev.name) + (ev.occasion ? ' · ' + esc(ev.occasion) : '') + '</span>' : '') +
        (ev.plan ? '<span>' + ic('ticket') + esc(ev.plan) + (ev.tier ? ' · ' + esc(ev.tier) : '') + '</span>' : '') +
        (ev.cancelled ? '<span style="color:var(--warn)">' + ic('alert') + 'האירוע בוטל</span>' : '') + '</div>' +
        '<div class="stamps">' +
          stamp(!!st.terms, st.terms ? 'תקנון אושר' : 'אישור תקנון', st.terms ? d(st.terms.at) + ' · גרסה ' + st.terms.version : (r.consent && r.consent.available ? 'ממתין לאישור הלקוח' : 'אין רישום')) +
          stamp(!!st.paid, st.paid ? 'שולם' : 'תשלום', st.paid ? d(st.paid.at) + (st.paid.sum ? ' · ' + st.paid.sum + ' ₪' : '') : 'אין רישום') +
          stamp(!!st.list, st.list ? 'רשימה הועלתה' : 'רשימת מוזמנים', st.list ? d(st.list.at) + (st.list.rows ? ' · ' + st.list.rows + ' שורות' : '') : 'אין רישום') +
          stamp(!!st.event_date, 'תאריך האירוע', st.event_date || 'לא ידוע') +
        '</div>' +
        (r.consent && r.consent.available ? '<div class="evs"><a href="' + esc(r.consent.proof.page) + '">' + ic('file') + 'הוכחת אישור התקנון</a></div>' : '') +
        (others.length ? '<div class="evs">אירועים נוספים של הלקוח: ' + others.map(function (e) { return '<a href="?t=' + esc(e.token) + '">' + esc(e.name || e.date || 'אירוע') + '</a>'; }).join('') + '</div>' : '') + '</div>';
      var sel = $('cf-kind');
      if (sel.options.length < 2 && r.kinds) { Object.keys(r.kinds).forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = r.kinds[k]; sel.appendChild(o); }); if (window.IshurMenu && IshurMenu.refresh) try { IshurMenu.refresh(); } catch (e) {} }
      if (r.retention && !$('cf-ret').innerHTML) $('cf-ret').innerHTML = '<details class="ret"><summary>מה נשמר ולכמה זמן</summary><ul>' + r.retention.map(function (x) { return '<li><b>' + esc(x.source) + '</b>: ' + esc(x.kept) + (x.note ? '. ' + esc(x.note) : '') + '</li>'; }).join('') + '</ul></details>';
      fbh();
    }

    /* ── one entry ── */
    function badge(a) {
      if (a.type === 'client') return '<span class="bdg ' + (a.verified === false ? 'unv' : 'client') + '">הלקוח' + (a.verified === false ? ' · לא מאומת' : '') + '</span>';
      if (a.type === 'team') return '<span class="bdg team">צוות: ' + esc(a.name || 'צוות') + '</span>';
      if (a.type === 'guest') return '<span class="bdg guest">אורח</span>';
      return '<span class="bdg system">מערכת' + (a.name && a.name !== 'מערכת' ? ' · ' + esc(a.name) : '') + '</span>';
    }
    function mediaHtml(m) {
      if (!m.url) return '<div class="gone">' + ic('alert') + 'הקובץ כבר לא זמין</div>';
      var mime = String(m.mime || ''), k = String(m.kind || '');
      if (/^image\//.test(mime) || k === 'image' || k === 'sticker') return '<a href="' + esc(m.url) + '" target="_blank" rel="noopener"><img loading="lazy" alt="' + esc(m.name || 'תמונה שנשלחה') + '" src="' + esc(m.url) + '" data-mid="' + esc(m.id) + '"></a>';
      if (/^video\//.test(mime) || k === 'video') return '<video controls preload="metadata" src="' + esc(m.url) + '" data-mid="' + esc(m.id) + '"></video>';
      if ((/^audio\//.test(mime) || k === 'audio') && window.IshurRec && m.id) { S.media[m.id] = m.url; return IshurRec.html({ id: m.id, name: m.name || 'voice-' + m.id + '.ogg', via: 'cf' }); }
      return '<a class="file" href="' + esc(m.url) + '" download="' + esc(m.name || '') + '" target="_blank" rel="noopener">' + ic('file') + esc(m.name || 'קובץ מצורף') + '</a>';
    }
    function transcript(text) {
      var t = window.IshurCallsLog && IshurCallsLog.turns ? IshurCallsLog.turns(text) : (text ? [{ role: '', text: text }] : []);
      return t.map(function (x) { return '<div class="turn ' + esc(x.role || 'user') + '">' + (x.role ? '<small>' + (x.role === 'agent' ? 'הסוכנת' : 'הלקוח') + '</small>' : '') + esc(x.text) + '</div>'; }).join('') || '<div class="dt">אין תמלול.</div>';
    }
    function entryHtml(e) {
      var a = e.actor || {}, h = '';
      h += '<div class="ck ic-check"><input type="checkbox" aria-label="סימון הרשומה למסמך תיעוד"' + (S.sel[e.id] ? ' checked' : '') + '></div>';
      h += '<div class="tm">' + il(e.ts, { hour: '2-digit', minute: '2-digit' }) + '</div>';
      h += '<div class="ic-w">' + ic(KIND_IC[e.kind] || 'clock') + '</div><div class="bd"><div class="hd"><span class="tt">' + esc(e.title_he) + '</span>' + badge(a) + '<span class="knd">' + esc((S.kinds || {})[e.kind] || e.kind) + '</span></div>';
      if (e.change) h += '<div class="chg"><div class="bf"><span>לפני</span>' + (esc(e.change.before) || '—') + '</div><div class="af"><span>אחרי</span>' + (esc(e.change.after) || '—') + '</div>' + (e.change.source === 'derived' ? '<p>הערך "לפני" חושב מהשינוי הקודם מאותו סוג.</p>' : '') + '</div>';
      if (e.message) {
        var ms = e.message;
        h += '<div class="bub ' + (ms.dir === 'in' ? 'in' : 'out') + '">' + (e.media || []).map(mediaHtml).join('') + esc(ms.text || '') +
          '<div class="ms"><span>' + (ms.dir === 'in' ? 'מהלקוח' : 'אל הלקוח') + '</span>' + (ms.status ? '<span>' + esc(STATUS[ms.status] || ms.status) + '</span>' : '') + (ms.template ? '<span>תבנית ' + esc(ms.template) + '</span>' : '') + '</div></div>';
      } else if (e.detail && !e.change) h += '<div class="dt">' + esc(e.detail) + '</div>';
      (e.outcomes || []).forEach(function (o) { h += '<div class="dt oc"><span>נרשם ביומן: </span>' + esc(o.title) + (o.detail && !e.change ? ' · ' + esc(o.detail) : '') + '</div>'; });
      if (e.request) h += '<div class="rq">הרשומה היא הבקשה כפי שהתקבלה בשרת מלוח הבקרה.</div>';
      if (e.call) {
        h += '<div class="dt">' + esc(mmss(e.call.duration_s)) + ' דקות' + (e.call.outcome ? ' · ' + esc(e.call.outcome) : '') + '</div>';
        if (e.call.has_recording && window.IshurRec) h += IshurRec.html({ id: e.call.id, name: e.call.recording_name || e.call.id + '.wav', duration_s: e.call.duration_s });
      }
      h += '<button class="more ic-btn ic-btn-ghost ic-btn-sm" aria-expanded="false">' + (window.IshurIcons ? IshurIcons.chev() : '') + (e.call ? 'תמלול ופרטי הרשומה' : 'פרטי הרשומה') + '</button><div class="xt">' +
        (e.call ? transcript(e.call.transcript) : '') + '<dl>' +
        '<dt>מועד</dt><dd>' + esc(il(e.ts, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })) + ' (ישראל) · <span class="mono">' + esc(e.at) + '</span></dd>' +
        (a.via ? '<dt>כניסה</dt><dd>' + esc(VIA[a.via] || a.via) + (a.session ? ' · מזהה מכשיר <span class="mono">' + esc(a.session) + '</span>' : '') + '</dd>' : '') +
        (a.id && a.type === 'team' ? '<dt>חשבון</dt><dd class="mono">' + esc(a.id) + '</dd>' : '') +
        (a.ip ? '<dt>IP</dt><dd class="mono">' + esc(a.ip) + (a.country ? ' · ' + esc(a.country) : '') + '</dd>' : '') +
        (a.ua ? '<dt>מכשיר</dt><dd class="mono">' + esc(a.ua) + '</dd>' : '') +
        (e.change && e.detail ? '<dt>פירוט</dt><dd>' + esc(e.detail) + '</dd>' : '') +
        '<dt>חוזק הראיה</dt><dd>' + esc(STR[e.evidence_strength] || e.evidence_strength) + '</dd>' +
        Object.keys(e.refs || {}).filter(function (k) { return e.refs[k] && k !== 'url'; }).map(function (k) { return '<dt>' + esc(k) + '</dt><dd class="mono">' + esc(e.refs[k]) + '</dd>'; }).join('') +
        (e.refs && e.refs.url ? '<dt>חשבונית</dt><dd><a href="' + esc(e.refs.url) + '" target="_blank" rel="noopener">פתיחת החשבונית</a></dd>' : '') +
        (e.refs && e.refs.consent && S.consent && S.consent.available ? '<dt>הוכחה</dt><dd><a href="' + esc(S.consent.proof.page) + '">הוכחת אישור התקנון</a></dd>' : '') +
        '<dt>קישור</dt><dd><a href="#e=' + esc(e.id) + '">קישור ישיר לרשומה</a></dd></dl></div></div>';
      return '<article class="e' + (S.sel[e.id] ? ' sel' : '') + (S.hit === e.id ? ' hit' : '') + '" id="e-' + esc(e.id) + '" data-id="' + esc(e.id) + '" data-kind="' + esc(e.kind) + '" data-actor="' + esc(a.type) + '">' + h + '</article>';
    }
    /* the list only grows: a new window is added under what is already there, so an open transcript, a ticked box and a
       playing recording stay as they are. `full` rebuilds (a new filter, a cleared selection). */
    function render(full) {
      var tl = $('cf-tl'), html = '';
      if (full) { tl.innerHTML = ''; S.shown = 0; S.lastDay = ''; }
      for (var i = S.shown || 0; i < S.entries.length; i++) {
        var e = S.entries[i], dk = dayKey(e.ts);
        if (dk !== S.lastDay) { S.lastDay = dk; html += '<div class="day" data-day="' + dk + '">' + esc(il(e.ts, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + '</div>'; }
        html += entryHtml(e);
      }
      S.shown = S.entries.length;
      if (html) tl.insertAdjacentHTML('beforeend', html);
      tl.setAttribute('aria-busy', S.loading ? 'true' : 'false');
      var n = Object.keys(S.sel).length;
      $('cf-x-sel').textContent = 'הרשומות שסומנו (' + n + ')'; $('cf-x-sel').disabled = !n;
      $('cf-cnt').innerHTML = '<span>' + S.entries.length + ' רשומות מוצגות' + (S.range ? ' · מ-' + esc(S.range.from.replace(/(\d{4})(\d\d)(\d\d)/, '$3/$2/$1')) : '') + '</span>' + (n ? '<span>' + n + ' מסומנות · <button class="more ic-btn ic-btn-ghost ic-btn-sm" id="cf-clr" style="margin:0">ניקוי הסימון</button></span>' : '');
      var more = $('cf-more');
      if (S.loading) more.innerHTML = '<div class="sk"></div><div class="sk"></div><div class="sk"></div>';
      else if (S.done) more.innerHTML = '<div class="end">' + (S.entries.length ? 'זו תחילת התיעוד של הלקוח.' : 'לא נמצאו רשומות' + (S.f.q || S.f.kind || S.f.actor || S.f.only_client || S.f.disputes ? ' שמתאימות לסינון.' : '.')) + '</div>';
      else more.innerHTML = '<div class="end"><button class="btn ic-btn ic-btn-secondary" id="cf-next">טעינת ימים קודמים</button></div><div id="cf-sent" style="height:1px"></div>';
      if (!S.loading && !S.done && window.IntersectionObserver) { var s = $('cf-sent'); if (s) io.observe(s); }
      if (S.hit && !S.hitDone) { var el = document.getElementById('e-' + S.hit); if (el) { S.hitDone = true; el.scrollIntoView({ block: 'center' }); } }
    }
    var io = window.IntersectionObserver ? new IntersectionObserver(function (xs) { xs.forEach(function (x) { if (x.isIntersecting) load(); }); }, { rootMargin: '600px' }) : null;

    /* ── loading a window ── */
    function load(reset) {
      if (S.loading && !reset) return;
      if (reset) { S.gen++; S.entries = []; S.ids = {}; S.cursor = null; S.done = false; S.auto = 0; S.hitDone = false; $('cf-msg').innerHTML = ''; }
      if (S.done) return;
      var gen = S.gen; S.loading = true; render(!!reset);
      var body = { q: S.f.q || undefined, kinds: S.f.kind ? [S.f.kind] : undefined, actor: S.f.actor || undefined, only_client: S.f.only_client || undefined, disputes: S.f.disputes || undefined };
      if (S.cursor) body.cursor = S.cursor; else if (S.before) body.before = S.before;
      api(body).then(function (r) {
        if (gen !== S.gen) return;
        S.loading = false;
        if (!r.ok) {
          S.done = true;
          var why = r.__status === 401 ? 'צריך להתחבר מחדש.' : r.error === 'role-required' ? 'אין לך הרשאה לפתוח תיק לקוח. ההרשאה ניתנת לתפקידים ניהול ותקשורת לקוחות.' : r.error === 'no-client' ? 'לא נמצא לקוח לפי הפרטים האלה.' : 'התיק לא נטען. אפשר לנסות שוב.';
          $('cf-msg').innerHTML = '<div class="note warn" role="alert">' + esc(why) + (r.error === 'role-required' || r.error === 'no-client' ? '' : ' <button class="btn ic-btn ic-btn-secondary ic-btn-sm" id="cf-retry">ניסיון נוסף</button>') + '</div>';
          if (!S.identity) $('cf-id').innerHTML = '';
          render(); return;
        }
        S.kinds = r.kinds; S.consent = r.consent; S.range = S.range && r.range.from > S.range.from ? S.range : r.range;
        if (!S.identity) { S.identity = r.identity; renderIdentity(r); }
        (r.entries || []).forEach(function (e) { if (!S.ids[e.id]) { S.ids[e.id] = 1; S.entries.push(e); } });
        S.cursor = r.cursor; S.done = !r.cursor;
        if (r.incomplete_days && r.incomplete_days.length) $('cf-msg').innerHTML = '<div class="note">' + ic('hourglass') + 'חלק מהרשומות של ' + r.incomplete_days.map(function (d) { return d.replace(/(\d{4})(\d\d)(\d\d)/, '$3/$2'); }).join(', ') + ' עדיין לא נטענו במלואן. <button class="btn ic-btn ic-btn-secondary ic-btn-sm" id="cf-retry">טעינה מחדש</button></div>';
        render();
        /* a window with nothing that matches: keep going back on its own, a few windows at a time */
        if (!S.done && (r.entries || []).length < 8 && S.auto < 12) { S.auto++; load(); } else S.auto = 0;
      });
    }

    /* ── export ── */
    function doExport(body, label) {
      $('cf-xm').classList.remove('open'); $('cf-xb').setAttribute('aria-expanded', 'false');
      $('cf-msg').innerHTML = '<div class="note" role="status">' + ic('hourglass') + 'מפיקים את המסמך…</div>';
      api(Object.assign({ op: 'export' }, body)).then(function (r) {
        if (!r.ok) { $('cf-msg').innerHTML = '<div class="note warn" role="alert">המסמך לא הופק' + (r.error === 'bad-range' ? ': צריך לבחור טווח תאריכים.' : '. אפשר לנסות שוב.') + '</div>'; return; }
        var blob = new Blob([r.html], { type: 'text/html;charset=utf-8' }), url = URL.createObjectURL(blob);
        S.lastDoc = r;
        $('cf-msg').innerHTML = '<div class="done" id="cf-doc" data-doc="' + esc(r.doc_id) + '" data-sha="' + esc(r.sha256) + '" data-count="' + r.count + '"><b>' + ic('check') + 'מסמך תיעוד מוכן: ' + r.count + ' רשומות (' + esc(label) + ')</b>' +
          '<div>מסמך מס׳ <span class="mono" style="display:inline">' + esc(r.doc_id) + '</span></div><span class="mono">SHA-256: ' + esc(r.sha256) + '</span>' +
          (r.partial ? '<div style="color:var(--warn)">חלק מהטווח לא נקרא עד הסוף. כדאי להפיק שוב.</div>' : '') + (r.missing && r.missing.length ? '<div style="color:var(--warn)">' + r.missing.length + ' רשומות שסומנו לא נמצאו.</div>' : '') +
          '<div style="margin-top:.4rem;display:flex;gap:.4rem;flex-wrap:wrap"><a class="btn pri ic-btn ic-btn-primary ic-btn-sm" id="cf-dl" href="' + url + '" download="' + esc(r.filename) + '">' + ic('download') + 'הורדת המסמך</a><a class="btn ic-btn ic-btn-secondary ic-btn-sm" href="' + url + '" target="_blank" rel="noopener">' + ic('printer') + 'פתיחה להדפסה / PDF</a></div>' +
          '<div style="color:var(--ink3);font-size:.76rem;margin-top:.3rem">המסמך לא נשלח ללקוח. שליחה נעשית ידנית, אחרי אישור.</div></div>';
        $('cf-msg').scrollIntoView({ block: 'nearest' });
      });
    }
    function rangeOf() { var f = $('cf-x-from').value.replace(/-/g, ''), t = $('cf-x-to').value.replace(/-/g, ''); return { from: f, to: t || f }; }

    /* ── events ── */
    var qt = null;
    $('cf-q').addEventListener('input', function () { clearTimeout(qt); var v = this.value.trim(); qt = setTimeout(function () { S.f.q = v; S.before = ''; load(true); }, 350); });
    $('cf-kind').addEventListener('change', function () { S.f.kind = this.value; load(true); });
    $('cf-actor').addEventListener('change', function () { S.f.actor = this.value; load(true); });
    $('cf-date').addEventListener('change', function () { S.before = this.value ? this.value.replace(/-/g, '') : ''; S.hit = ''; load(true); });
    function toggle(id, key) { $(id).addEventListener('click', function () { S.f[key] = !S.f[key]; this.classList.toggle('on', S.f[key]); this.setAttribute('aria-pressed', S.f[key] ? 'true' : 'false'); load(true); }); }
    toggle('cf-oc', 'only_client'); toggle('cf-dp', 'disputes');
    $('cf-xb').addEventListener('click', function (e) { e.stopPropagation(); var o = $('cf-xm').classList.toggle('open'); this.setAttribute('aria-expanded', o ? 'true' : 'false'); });
    document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('.xp')) { $('cf-xm').classList.remove('open'); $('cf-xb').setAttribute('aria-expanded', 'false'); } });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { $('cf-xm').classList.remove('open'); $('cf-xb').setAttribute('aria-expanded', 'false'); } });
    $('cf-x-sel').addEventListener('click', function () { doExport({ ids: Object.keys(S.sel) }, 'הרשומות שסומנו'); });
    $('cf-x-chg').addEventListener('click', function () { doExport(Object.assign({ preset: 'changes' }, rangeOf()), 'כל השינויים בטווח'); });
    $('cf-x-all').addEventListener('click', function () { doExport(Object.assign({ preset: 'all' }, rangeOf()), 'כל הרשומות בטווח'); });
    root.addEventListener('change', function (e) {
      var art = e.target.closest && e.target.closest('.e'); if (!art || e.target.type !== 'checkbox') return;
      var id = art.getAttribute('data-id'); if (e.target.checked) S.sel[id] = 1; else delete S.sel[id];
      art.classList.toggle('sel', e.target.checked);
      var n = Object.keys(S.sel).length; $('cf-x-sel').textContent = 'הרשומות שסומנו (' + n + ')'; $('cf-x-sel').disabled = !n;
      $('cf-cnt').innerHTML = '<span>' + S.entries.length + ' רשומות מוצגות</span>' + (n ? '<span>' + n + ' מסומנות · <button class="more ic-btn ic-btn-ghost ic-btn-sm" id="cf-clr" style="margin:0">ניקוי הסימון</button></span>' : '');
    });
    root.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('button,a') : null; if (!t) return;
      if (t.classList.contains('more') && t.hasAttribute('aria-expanded')) { var x = t.nextElementSibling, o = x.classList.toggle('open'); t.setAttribute('aria-expanded', o ? 'true' : 'false'); return; }
      if (t.id === 'cf-next') load();
      if (t.id === 'cf-retry') load(true);
      if (t.id === 'cf-clr') { S.sel = {}; render(true); }
    });
    /* a signed link that ran out while the page stayed open: ask for a fresh one, once */
    root.addEventListener('error', function (e) {
      var el = e.target, mid = el && el.getAttribute && el.getAttribute('data-mid'); if (!mid || el.__retried) return; el.__retried = true;
      api({ op: 'media', media_id: mid }).then(function (r) { if (r.ok && r.url) el.src = r.url; else el.replaceWith(Object.assign(document.createElement('div'), { className: 'gone', textContent: 'הקובץ כבר לא זמין' })); });
    }, true);
    window.addEventListener('hashchange', function () { var m = /[#&]e=([A-Za-z0-9_]+)/.exec(location.hash || ''); if (!m) return; S.hit = m[1]; S.hitDone = false; var el = document.getElementById('e-' + S.hit); if (el) { render(true); } else { var ts = /^[a-z](\d{12,14})_/.exec(S.hit); if (ts) { S.before = dayKey(Number(ts[1])).replace(/-/g, ''); load(true); } } });

    /* ── the opening: the head only ── */
    function showLive() {
      if (S.live) return; S.live = true;
      $('cf-live').hidden = false; $('cf-show').disabled = true; $('cf-show').textContent = 'מוצג למטה'; fbh(); load(true);
    }
    $('cf-show').addEventListener('click', showLive);
    function dlBody() { return { from: $('cf-d-from').value.replace(/-/g, '') || undefined, to: $('cf-d-to').value.replace(/-/g, '') || undefined, topic: $('cf-d-topic').value || undefined, only_client: $('cf-d-oc').checked || undefined }; }
    function download(cursor) {
      var st = $('cf-dl-st'), go = $('cf-dl-go'); go.disabled = true;
      st.innerHTML = '<div class="prog" role="status"><div class="bar"><i></i></div><span>' + (cursor ? 'ממשיכים מהמקום שבו עצרנו…' : 'קוראים את התיעוד ומכינים את המסמך…') + '</span></div>';
      var body = Object.assign({ op: 'download' }, S.dl || dlBody()); if (cursor) body.cursor = cursor; else S.dl = dlBody(), body = Object.assign({ op: 'download' }, S.dl);
      api(body).then(function (r) {
        go.disabled = false;
        if (!r.ok) { st.innerHTML = '<div class="note warn" role="alert">' + (r.error === 'bad-range' ? 'טווח התאריכים הפוך: "מתאריך" מאוחר מ"עד תאריך".' : r.error === 'role-required' ? 'אין לך הרשאה להוריד את ציר הזמן.' : 'המסמך לא הופק. אפשר לנסות שוב.') + '</div>'; return; }
        if (r.partial) {
          var reached = String((r.progress || {}).reached || '').replace(/(\d{4})(\d\d)(\d\d)/, '$3/$2/$1');
          st.innerHTML = '<div class="note" id="cf-dl-part">' + ic('hourglass') + 'הקריאה נעצרה בתקרת הקריאות לבקשה אחת. עד עכשיו נקראו ' + ((r.progress || {}).entries || 0) + ' רשומות, אחורה עד ' + esc(reached) + '. המסמך עוד לא מלא.' +
            ((r.progress || {}).resumable ? ' <button class="btn pri ic-btn ic-btn-primary ic-btn-sm" id="cf-dl-more">המשך</button>' : ' אפשר לצמצם את טווח התאריכים ולנסות שוב.') + '</div>';
          var m = $('cf-dl-more'); if (m) m.addEventListener('click', function () { download(r.cursor); });
          return;
        }
        var blob = new Blob([r.html], { type: 'text/html;charset=utf-8' }), url = URL.createObjectURL(blob);
        st.innerHTML = '<div class="done" id="cf-dl-doc" data-doc="' + esc(r.doc_id) + '" data-sha="' + esc(r.sha256) + '" data-count="' + r.count + '" data-cached="' + (r.cached ? '1' : '0') + '"><b>' + ic('check') + 'המסמך מוכן: ' + r.count + ' רשומות</b>' +
          '<div>מסמך מס׳ <span class="mono" style="display:inline">' + esc(r.doc_id) + '</span>' + (r.cached ? ' · מהעותק שהופק לפני כמה דקות' : '') + '</div>' +
          (r.incomplete_days && r.incomplete_days.length ? '<div style="color:var(--warn)">' + r.incomplete_days.length + ' ימים ישנים עוד לא נקראו במלואם (הם ייכנסו אחרי שהארכיון היומי יגיע אליהם). זה כתוב גם בראש המסמך.</div>' : '') +
          '<div style="margin-top:.4rem;display:flex;gap:.4rem;flex-wrap:wrap"><a class="btn pri ic-btn ic-btn-primary ic-btn-sm" id="cf-dl-file" href="' + url + '" download="' + esc(r.filename) + '">' + ic('download') + 'שמירת הקובץ</a><a class="btn ic-btn ic-btn-secondary ic-btn-sm" href="' + url + '" target="_blank" rel="noopener">' + ic('printer') + 'פתיחה להדפסה / PDF</a></div>' +
          '<div style="color:var(--ink3);font-size:.76rem;margin-top:.3rem">מסמך פנימי, כולל רשומות עבודה של הצוות. לא נשלח ללקוח.</div></div>';
        try { $('cf-dl-file').click(); } catch (e) {}
      });
    }
    $('cf-dl-go').addEventListener('click', function () { S.dl = null; download(''); });
    api({ op: 'head' }).then(function (r) {
      if (!r.ok) {
        var why = r.__status === 401 ? 'צריך להתחבר מחדש.' : r.error === 'role-required' ? 'אין לך הרשאה לפתוח תיק לקוח. ההרשאה ניתנת לתפקידים ניהול ותקשורת לקוחות.' : r.error === 'no-client' ? 'לא נמצא לקוח לפי הפרטים האלה.' : 'התיק לא נטען. אפשר לרענן את הדף.';
        $('cf-id').innerHTML = ''; $('cf-msg').innerHTML = '<div class="note warn" role="alert">' + esc(why) + '</div>'; return;
      }
      S.identity = r.identity; S.kinds = r.kinds; S.consent = r.consent; renderIdentity(r);
      var ts = $('cf-d-topic'); Object.keys(r.topics || {}).forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = 'כל השינויים ב: ' + r.topics[k]; ts.appendChild(o); });
      if (S.hit) { $('cf-show-p').textContent = 'הקישור מוביל לרשומה מסוימת בציר הזמן. היא תוצג ותסומן אחרי הטעינה.'; $('cf-show').textContent = 'הצג את הרשומה'; $('cf-show').classList.add('pri'); }
      $('cf-start').hidden = false;
      if (window.IshurMenu && IshurMenu.scan) try { IshurMenu.scan(root); } catch (e) {}
    });
    return { state: S, reload: function () { if (S.live) load(true); }, show: showLive };
  }
  window.IshurClientFile = { mount: mount };
})();
