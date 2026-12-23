/* ==========================================================================
   Team panel (25/11/2026) — loaded by both admin bars (assets/adminbar.js,
   next/assets/adminbar.js), so it is on every back-office page.

   1. Roles: hides the menu links the signed-in person's roles may not open, and
      covers a page they may not open with a calm "no access" card. Nothing is
      hidden when there is no Google session or the call fails (no lock-out).
   2. משימות צוות: a panel fixed on the LEFT, collapsible to a slim tab with a
      badge. Bugs / client requests, a thread, open → in progress → done → closed
      (closed only by whoever opened it). Everything goes through POST /api/team.
   3. Files (26/11): 📎 / drag-and-drop / paste on a new item and on every comment;
      shown in place (thumbnails + lightbox, our audio player, video, PDF, CSV/Excel
      as a table, text) with a download button. /api/team-upload, /api/team-file.
   ========================================================================== */
(function () {
  try {
    if (window.__ishurTeam) return; window.__ishurTeam = 1;
    var here = location.pathname.split('/').pop() || 'admin.html';
    if (here === 'login.html' || /[?&]embed=1/.test(location.search)) return;
    var k = ''; try { k = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
    if (!/^us\./.test(k)) return;   /* the panel needs a person: a Google session */
    var API = (window.ISHUR_CONFIG && window.ISHUR_CONFIG.endpoint) ? window.ISHUR_CONFIG.endpoint('status').replace(/\/api\/status$/, '') : 'https://go.ishur.io';
    var S = { me: null, team: [], items: [], counts: {}, tab: 'assigned', all: false, open: false, view: 'list', item: null, events: null, busy: false, types: {}, sh: {}, uh: {} };
    try { S.open = sessionStorage.getItem('ishur_tp_open') === '1'; S.tab = sessionStorage.getItem('ishur_tp_tab') || 'assigned'; } catch (e) {}

    /* 26/11 track-speed: the panel's first answer (op 'me': who I am, the team, my items, the role map) is kept per tab
       for the next page. Under a minute old it is used as is; older, it paints at once and is asked again behind.
       Any panel action (create, move, comment…) drops the copy, so the next page asks again. */
    var CK = 'ishur_tp_me', CK_FRESH = 60000, CK_MAX = 10 * 60000;
    function cacheGet() { try { var c = JSON.parse(sessionStorage.getItem(CK) || 'null'); if (c && c.k === k.slice(-12) && c.j && Date.now() - c.at < CK_MAX) return c; } catch (e) {} return null; }
    function cachePut(j) { try { sessionStorage.setItem(CK, JSON.stringify({ k: k.slice(-12), at: Date.now(), j: j })); } catch (e) {} }
    function cacheDrop() { try { sessionStorage.removeItem(CK); } catch (e) {} }
    var writes = 0;   /* 13/12: a list asked before one of my own writes must not put the old state back */
    function api(body) {
      if (body.op !== 'me' && body.op !== 'list') cacheDrop();
      if (body.action !== undefined) { writes++; lastSig = ''; }
      body.session = k;
      return fetch(API + '/api/team', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); }).catch(function () { return { ok: false }; });
    }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    /* 07/12 Richard: the user's picture beside the name (next/assets/avatars.js); nothing when there is none */
    function faceOf(email) { var F = window.IshurFaces, u = F && F.find('', email); if (!u || !u.img) return null; var i = document.createElement('img'); i.className = 'tp-av'; i.src = u.img; i.alt = ''; i.setAttribute('aria-hidden', 'true'); return i; }
    function nameOf(email) { for (var i = 0; i < S.team.length; i++) if (S.team[i].email === email) return S.team[i].name; return String(email || '').split('@')[0]; }
    /* 16/12 Richard: a task has an urgency. The same five the Worker takes (task-notify.js), in list order. */
    var URG = ['urgent', 'today', 'soon', 'week', 'none'], URG_HE = { urgent: 'דחוף', today: 'היום', soon: 'בזמן הקרוב', week: 'השבוע', none: 'ללא דחיפות' };
    function urgOf(v) { return URG.indexOf(v) > -1 ? v : 'none'; }
    function urgSelect(val, label) {
      var s = el('select', 'tp-urg'); s.setAttribute('aria-label', label || 'דחיפות');
      URG.forEach(function (u) { var o = el('option', '', (S.uh && S.uh[u]) || URG_HE[u]); o.value = u; s.appendChild(o); });
      s.value = urgOf(val); return s;
    }
    function urgChip(v) { v = urgOf(v); if (v === 'none') return null; var c = el('span', 'tp-chip tp-u u-' + v, (S.uh && S.uh[v]) || URG_HE[v]); c.title = 'דחיפות: ' + c.textContent; return c; }
    /* 16/12 Richard ("דחיפות בכיתוב במקום אייקון?"): on a row the urgency is an icon, not a word. One shape per level, so the colour is not the only cue:
       a bolt = דחוף, a sun = היום, a clock = בזמן הקרוב, a calendar = השבוע. The dash is for "ללא דחיפות" beside a control only; a row shows nothing. */
    var IC_U0 = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    var IC_URG = {
      urgent: IC_U0 + '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
      today: IC_U0 + '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
      soon: IC_U0 + '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
      week: IC_U0 + '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
      none: IC_U0 + '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>'
    };
    /* the icon of a row: it carries the label for a reader and for a long press */
    function urgIcon(v) { v = urgOf(v); if (v === 'none') return null; var c = el('span', 'tp-u tp-ui u-' + v); c.innerHTML = IC_URG[v]; c.title = 'דחיפות: ' + ((S.uh && S.uh[v]) || URG_HE[v]); c.setAttribute('role', 'img'); c.setAttribute('aria-label', c.title); return c; }
    /* the same icon in front of a control or a label that already says the word */
    function urgMark(v) { v = urgOf(v); var c = el('span', 'tp-ui u-' + v); c.innerHTML = IC_URG[v]; c.setAttribute('aria-hidden', 'true'); return c; }
    /* 16/12 Richard ("לא אני או שלו אלא אייקון"): a person on a row is a picture; with no picture, a tile with the first letter. The name is in the title and the label. */
    function rowFace(email) {
      var n = nameOf(email), f = faceOf(email);
      if (f) { f.alt = n; f.removeAttribute('aria-hidden'); }
      else { f = el('span', 'tp-av tp-avi', String(n).trim().charAt(0) || '·'); f.setAttribute('role', 'img'); }
      f.title = n; f.setAttribute('aria-label', n); return f;
    }
    function when(iso) { var d = new Date(iso); if (isNaN(d)) return ''; return d.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); }
    /* the same rules the Worker enforces (teamissues.js moveError), only to show the right buttons */
    function moves(it) {
      var me = S.me && S.me.email, out = [], op = it.opener === me, as = it.assignee === me, s = it.status;
      if (as && s === 'open') out.push(['in_progress', 'לקחתי לטיפול']);
      if (as && (s === 'open' || s === 'in_progress')) out.push(['done', 'בוצע · לבדיקה']);
      if (as && !op && s === 'in_progress') out.push(['open', 'החזרה לפתוח']);
      if (op && (s === 'done' || s === 'closed' || s === 'in_progress')) out.push(['open', s === 'closed' ? 'פתיחה מחדש' : 'החזרה לטיפול']);
      if (op && s !== 'closed') out.push(['closed', 'סגירה']);
      else if (!op && s !== 'closed' && S.me && (S.me.roles || []).indexOf('admin') > -1) out.push(['closed', 'סגירה (מנהל)']);
      return out;
    }

    /* ── 1. roles: menu + page gate ─────────────────────────────────────── */
    function keyOfHref(h) {
      h = String(h || '').replace(/^https?:\/\/[^/]+/, '').replace(/^.*\//, '');
      var base = h.split(/[?#]/)[0], view = (h.match(/[?&]view=([a-z]+)/) || [])[1];
      return { full: h, base: base, view: view ? base + '?view=' + view : '' };
    }
    function pageIdOf(map, h) {
      var x = keyOfHref(h);
      if (map[x.full] !== undefined) return map[x.full];
      if (x.view && map[x.view] !== undefined) return map[x.view];
      return map[x.base] !== undefined ? map[x.base] : null;
    }
    var roleNodes = [], rolesSig = null;
    function applyRoles(j) {
      var map = j.page_of || {}, allowed = j.pages || [], css = [];
      /* 05/12 the tabs the owner switched off for this person (users screen): only the row under the top bar, never the side rail */
      var hid = (j.hide || []).map(function (h) { var q = String(h).replace(/["\\]/g, ''); return '.ibar-sub a[href="' + q + '"],.ibar-sub a[href$="/' + q + '"]'; });
      if (hid.length) { var hs = el('style'); hs.textContent = hid.join(',') + '{display:none!important}'; document.head.appendChild(hs); roleNodes.push(hs); }
      if (!allowed.length) return;   /* nothing known → hide nothing */
      Object.keys(map).forEach(function (h) {
        if (allowed.indexOf(map[h]) > -1) return;
        var q = h.replace(/"/g, '');
        ['.ibar', '.ibar-menu', '.ibar-tmenu', '.ibar-sub'].forEach(function (p) { css.push(p + ' a[href="' + q + '"]', p + ' a[href$="/' + q + '"]'); });
      });
      if (css.length) { var st = el('style'); st.textContent = css.join(',') + '{display:none!important}'; document.head.appendChild(st); roleNodes.push(st); }
      var pid = pageIdOf(map, here + location.search);
      if (pid && allowed.indexOf(pid) < 0) {
        var first = Object.keys(map).filter(function (h) { return allowed.indexOf(map[h]) > -1 && h.indexOf('#') < 0; })[0];
        var g = el('div', 'tp-gate'); var c = el('div', 'tp-gate-card');
        c.appendChild(el('h2', '', 'אין לך גישה לעמוד הזה'));
        c.appendChild(el('p', '', 'העמוד שייך לתפקיד אחר בצוות. אם צריך גישה, אפשר לבקש מריצארד.'));
        if (first) { var a = el('a', 'tp-btn tp-pri', 'למסך שלי'); a.href = first; c.appendChild(a); }
        g.appendChild(c); document.body.appendChild(g); roleNodes.push(g);
      }
    }

    /* ── 2. the panel ───────────────────────────────────────────────────── */
    var css = '' +
      '.tp,.tp-tab,.tp-gate{--tp-bg:#FBFAF7;--tp-card:#fff;--tp-ink:#1B2620;--tp-ink2:#4E5C55;--tp-ink3:#7F8C86;--tp-line:#E1E4DE;--tp-pine:#0F4C35;--tp-gold:#A8853C;--tp-warn:#A8402F;--tp-good:#2E7D5B;--tp-chip:#F0EFE9;font-family:Heebo,system-ui,sans-serif;direction:rtl}' +
      'html[data-theme=dark] .tp,html[data-theme=dark] .tp-tab,html[data-theme=dark] .tp-gate{--tp-bg:#131714;--tp-card:#1A201C;--tp-ink:#E8EBE7;--tp-ink2:#C2C9C1;--tp-ink3:#8D968C;--tp-line:#2A322C;--tp-pine:#7BC9A4;--tp-gold:#C7AE7A;--tp-warn:#E58C7C;--tp-good:#6FC39B;--tp-chip:#232A25}' +
      '.tp-tab{position:fixed;left:0;top:42%;z-index:58;display:flex;flex-direction:column;align-items:center;gap:.35rem;padding:.7rem .38rem;background:var(--tp-pine);color:#fff;border:none;border-radius:0 8px 8px 0;cursor:pointer;font:600 .78rem Heebo,system-ui,sans-serif;writing-mode:vertical-rl;box-shadow:0 2px 10px rgba(0,0,0,.18)}' +
      'html[data-theme=dark] .tp-tab{color:#0F1A14}' +
      '.tp-tab:focus-visible{outline:2px solid var(--tp-gold);outline-offset:2px}' +
      '.tp-badge{writing-mode:horizontal-tb;min-width:1.2rem;height:1.2rem;padding:0 .3rem;border-radius:8px;background:var(--tp-warn);color:#fff;font-size:.7rem;line-height:1.2rem;text-align:center}' +
      /* 15/12 Richard: the tasks panel, the notifications list (assets/staff-island.js .isl-pan) and the account menu (next/assets/adminbar.js .ibar-amenu) are ONE family:
         the same card under the top bar (12px from the edge, 380px wide, radius 8px, 1px line, one shadow), the same 48px head, the same 44px rows (14px / 12px text), the same colours.
         A change to one of the three goes into all three. */
      '.tp{position:fixed;left:12px;top:calc(var(--tp-t,12px) + env(safe-area-inset-top,0px));bottom:var(--tp-b,12px);width:min(380px,calc(100vw - 24px));box-sizing:border-box;z-index:70;background:var(--tp-bg);color:var(--tp-ink);border:1px solid var(--tp-line);border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,.25);overflow:hidden;display:flex;flex-direction:column;font-size:14px;line-height:1.45}' +
      '.tp[hidden],.tp-tab[hidden],.tp-tabs[hidden],.tp-sw[hidden],.tp-tab.tp-off{display:none}' +
      '.tp-dock{position:relative}.tp-dot{position:absolute;top:3px;inset-inline-end:3px;min-width:16px;height:16px;padding:0 4px;border-radius:99px;background:#D8402F;color:#fff;font:700 10px/16px system-ui,sans-serif;font-style:normal;text-align:center}' +
      '@media (max-width:768px){.ibar-more.tp-dock .tp-dot{top:4px;inset-inline-end:calc(50% - 22px)}}' +
      '.tp-hd{display:flex;align-items:center;gap:8px;flex:none;box-sizing:border-box;height:48px;padding:0 12px;border-bottom:1px solid var(--tp-line)}' +
      '.tp-hd h2{flex:1;margin:0;font:700 1.02rem "Frank Ruhl Libre",serif;color:var(--tp-pine)}' +
      '.tp-btn{font:inherit;font-size:.82rem;font-weight:600;min-height:34px;padding:0 .75rem;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);color:var(--tp-ink);cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:.3rem}' +
      '.tp-btn:hover{border-color:var(--tp-ink3)}.tp-btn:disabled{opacity:.55;cursor:default}' +
      '.tp-pri{background:var(--tp-pine);border-color:var(--tp-pine);color:#fff}html[data-theme=dark] .tp-pri{color:#0F1A14}' +
      '.tp-x{width:34px;justify-content:center;padding:0}' +
      '.tp-tabs{flex:1;min-width:0;display:flex;gap:.3rem}' +
      '.tp-tabs button{flex:1;font:inherit;font-size:.82rem;min-height:32px;border:1px solid var(--tp-line);border-radius:8px;background:none;color:var(--tp-ink2);cursor:pointer}' +
      '.tp-tabs button[aria-selected=true]{background:var(--tp-chip);color:var(--tp-ink);font-weight:700;border-color:var(--tp-ink3)}' +
      '.tp-body{flex:1;overflow:auto;padding:.6rem .8rem 1.2rem}' +
      '.tp-row{display:block;width:100%;text-align:right;font:inherit;color:inherit;background:var(--tp-card);border:1px solid var(--tp-line);border-radius:8px;padding:.55rem .65rem;margin:0 0 .45rem;cursor:pointer}' +
      '.tp-row:hover{border-color:var(--tp-ink3)}.tp-row.closed{opacity:.6}' +
      '.tp-row b{display:block;font-size:.9rem;font-weight:600;margin:.15rem 0}' +
      '.tp-m{font-size:.74rem;color:var(--tp-ink3)}.tp-av{width:18px;height:18px;border-radius:4px;object-fit:cover;vertical-align:-4px;margin-inline-end:.3rem}' +
      '.tp-chip{display:inline-block;font-size:.7rem;padding:.05rem .4rem;border-radius:6px;background:var(--tp-chip);color:var(--tp-ink2);margin-inline-end:.25rem}' +
      '.tp-chip.s-open{color:var(--tp-warn)}.tp-chip.s-in_progress{color:var(--tp-gold)}.tp-chip.s-done{color:var(--tp-good)}' +
      '.tp-empty{color:var(--tp-ink3);font-size:.85rem;text-align:center;padding:2rem .5rem}' +
      /* 07/12 Richard "easier to use": quick add on top, open/done switch with counts, one-tap complete, a real empty state */
      '.tp-add{display:flex;gap:.35rem;align-items:stretch;margin:0 0 .6rem}' +
      '.tp-add input{flex:1;min-width:0;min-height:44px;box-sizing:border-box;font:inherit;font-size:.9rem;padding:0 .7rem;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);color:var(--tp-ink)}' +
      '.tp-add input:focus{outline:none;border-color:var(--tp-pine);box-shadow:0 0 0 2px color-mix(in srgb,var(--tp-pine) 25%,transparent)}' +
      '.tp-add select{flex:none;max-width:7.2rem;min-height:44px;font:inherit;font-size:.8rem;padding:0 .4rem;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);color:var(--tp-ink2)}' +
      '.tp-add .tp-addgo{flex:none;width:44px;min-height:44px;justify-content:center;padding:0;font-size:1.25rem}' +
      '.tp-addmsg{font-size:.75rem;color:var(--tp-ink3);margin:-.35rem 0 .5rem;min-height:1em}.tp-addmsg.bad{color:var(--tp-warn)}' +
      '.tp-st{display:flex;border:1px solid var(--tp-line);border-radius:8px;overflow:hidden;margin:0 0 .6rem}' +
      '.tp-st button{flex:1;min-height:32px;font:inherit;font-size:.76rem;font-weight:600;border:0;background:none;color:var(--tp-ink3);cursor:pointer}' +
      '.tp-st button+button{border-inline-start:1px solid var(--tp-line)}' +
      '.tp-st button[aria-pressed=true]{background:var(--tp-card);color:var(--tp-pine);box-shadow:inset 0 -2px 0 var(--tp-pine)}' +
      '.tp-line{display:flex;align-items:stretch;gap:.35rem;margin:0 0 .45rem}.tp-line .tp-row{margin:0;flex:1;min-width:0}' +
      '.tp-done1{flex:none;width:44px;min-height:44px;display:grid;place-items:center;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);color:var(--tp-ink3);cursor:pointer;padding:0}' +
      '.tp-done1:hover,.tp-done1:focus-visible{border-color:var(--tp-pine);color:var(--tp-pine);outline:none}.tp-done1[disabled]{opacity:.5;cursor:default}' +
      '.tp-done1 svg{width:20px;height:20px}' +
      '.tp-empty2{text-align:center;padding:24px 12px;color:var(--tp-ink3);font-size:13px}.tp-empty2 b{display:block;color:var(--tp-ink);font-size:.95rem;margin:.4rem 0 .2rem}.tp-empty2 svg{width:36px;height:36px;color:var(--tp-pine)}' +
      '.tp-d h3{margin:.2rem 0 .4rem;font-size:1.02rem}.tp-text{white-space:pre-wrap;background:var(--tp-card);border:1px solid var(--tp-line);border-radius:8px;padding:.6rem;margin:.5rem 0;font-size:.88rem}' +
      '.tp-c{border-inline-start:2px solid var(--tp-line);padding:.15rem .6rem;margin:.5rem 0}.tp-c p{margin:.1rem 0 0;white-space:pre-wrap;font-size:.86rem}' +
      '.tp-acts{display:flex;flex-wrap:wrap;gap:.35rem;margin:.6rem 0}' +
      '.tp-f label{display:block;font-size:.78rem;color:var(--tp-ink2);margin:.6rem 0 .2rem}' +
      '.tp-f input,.tp-f select,.tp-f textarea,.tp-d textarea{width:100%;box-sizing:border-box;font:inherit;font-size:.88rem;padding:.45rem .55rem;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);color:var(--tp-ink)}' +
      '.tp-f textarea,.tp-d textarea{min-height:76px;resize:vertical}' +
      '.tp-seg{display:flex;gap:.3rem}.tp-seg button{flex:1}.tp-seg button[aria-pressed=true]{background:var(--tp-chip);border-color:var(--tp-ink3);font-weight:700}' +
      '.tp-msg{font-size:.8rem;color:var(--tp-warn);min-height:1.1em;margin:.3rem 0}' +
      '.tp-sw{display:flex;align-items:center;gap:.25rem;font-size:.78rem;color:var(--tp-ink2);cursor:pointer}' +
      '.tp-gate{position:fixed;inset:0;z-index:57;background:var(--tp-bg);display:flex;align-items:center;justify-content:center;padding:16px}' +
      '.tp-gate-card{max-width:360px;text-align:center;color:var(--tp-ink)}.tp-gate-card h2{font:700 1.2rem "Frank Ruhl Libre",serif;color:var(--tp-pine);margin:0 0 .5rem}.tp-gate-card p{color:var(--tp-ink2);font-size:.9rem;margin:0 0 1rem}' +
      /* 15/12 Richard: smaller and lighter. Rows are one or two lines with icons; controls a finger presses stay 44px. */
      '.tp{font-size:13px}.tp-hd h2{font-size:.95rem}.tp-tabs button{min-height:28px;font-size:.76rem}.tp-body{padding:.45rem .6rem 1rem}' +
      '.tp-row{display:flex;flex-direction:column;justify-content:center;gap:.1rem;box-sizing:border-box;min-height:44px;padding:6px 10px;margin:0 0 .3rem}.tp-line{margin:0 0 .3rem}' +
      '.tp-row b{font-size:14px;margin:0;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
      '.tp-row .tp-m{font-size:12px;display:flex;align-items:center;gap:.45rem;white-space:nowrap;overflow:hidden}.tp-row .tp-av{width:18px;height:18px;margin:0;vertical-align:0}' +
      '.tp-row.sel{border-color:var(--tp-pine);box-shadow:inset -3px 0 0 var(--tp-pine)}' +
      '.tp-sd{display:inline-block;width:7px;height:7px;border-radius:50%;margin-inline-end:.35rem;vertical-align:middle;background:var(--tp-warn)}.tp-sd.s-in_progress{background:var(--tp-gold)}.tp-sd.s-done{background:var(--tp-good)}.tp-sd.s-closed{background:var(--tp-ink3)}' +
      '.tp-i{display:inline-flex;align-items:center;gap:.18rem;min-width:0}.tp-i svg{flex:none;width:11px;height:11px}.tp-i.tp-cl{color:var(--tp-pine);font-weight:600;overflow:hidden;text-overflow:ellipsis}' +
      '.tp-add{flex-wrap:wrap;margin:0 0 .35rem;position:relative}.tp-add .tp-evw{flex:1 1 0;min-width:0;display:block}.tp-evbtn{display:flex;align-items:center;justify-content:space-between;gap:.4rem;width:100%;min-height:44px;padding:0 .7rem;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);color:var(--tp-ink3);font:inherit;cursor:pointer;text-align:right}.tp-evbtn.has{color:var(--tp-ink)}.tp-evl{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tp-evi{flex:none}.tp-evbtn svg{width:14px;height:14px}.tp-evpop{position:absolute;top:calc(100% + 4px);inset-inline:0;z-index:6;background:var(--tp-card);border:1px solid var(--tp-line);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.16);padding:.35rem}.tp-evpop[hidden]{display:none}.tp-evtabs{display:flex;gap:.25rem;margin-bottom:.3rem}.tp-evtabs button{flex:1;min-height:44px;border:0;border-radius:6px;background:none;color:var(--tp-ink2);font:inherit;font-size:.82rem;cursor:pointer}.tp-evtabs button[aria-pressed=true]{background:var(--tp-chip);color:var(--tp-ink);font-weight:700}.tp-add .tp-evpop input{width:100%;min-height:44px;flex:none}.tp-evlist{height:240px;overflow:auto;margin-top:.3rem}.tp-evo{display:flex;justify-content:space-between;align-items:center;gap:.5rem;width:100%;min-height:44px;padding:0 .5rem;border:0;border-radius:6px;background:none;color:var(--tp-ink);font:inherit;font-size:.86rem;text-align:right;cursor:pointer}.tp-evo:hover,.tp-evo:focus-visible{background:var(--tp-chip);outline:none}.tp-evnone{padding:.5rem}.tp-brk{flex-basis:100%;height:0}.tp-add:not(.tp-open) .tp-brk,.tp-add:not(.tp-open) .tp-evw,.tp-add:not(.tp-open) select{display:none!important}' +
      /* 16/12 Richard: urgency icons, people as pictures, and the client field on a phone. The list of clients opens under the whole add line (the form), not under its own button. */
      '.tp-ui{display:inline-flex;flex:none;align-items:center;justify-content:center;width:14px;height:14px;color:var(--tp-ink2)}.tp-ui svg{width:14px;height:14px}.tp-ui.u-urgent,.tp-u.tp-ui.u-urgent{color:var(--tp-warn);box-shadow:none}.tp-ui.u-today{color:var(--tp-gold)}.tp-ui.u-none{color:var(--tp-ink3)}' +
      /* 17/12: on a narrow row only the client's name gives way; the icon, the people, the time and the count of replies stay whole */
      '.tp-row .tp-m>*{flex:none}.tp-row .tp-m>.tp-cl{flex:0 1 auto;white-space:nowrap}.tp-row .tp-cl svg{flex:none}' +
      '.tp-avi{display:inline-flex;align-items:center;justify-content:center;flex:none;box-sizing:border-box;background:var(--tp-chip);color:var(--tp-ink2);font-size:11px;font-weight:700;line-height:1;box-shadow:inset 0 0 0 1px var(--tp-line)}img.tp-av{flex:none}.tp-ppl{flex:none;gap:.25rem}.tp-arw{color:var(--tp-ink3);font-size:11px}' +
      '.tp-ww{display:flex;flex:none;position:relative;min-width:0}.tp-wf{display:none}' +
      '.tp-uw{display:flex;flex:none;align-items:center;box-sizing:border-box;min-height:44px;padding-inline-start:.5rem;border-radius:8px;background:var(--tp-card);box-shadow:inset 0 0 0 1px var(--tp-line)}.tp-uw:focus-within{box-shadow:inset 0 0 0 1px var(--tp-pine)}' +
      '.tp-add .im-btn{flex:none;box-sizing:border-box;min-height:44px;max-width:7.2rem;font-size:.8rem;padding:0 .4rem;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);color:var(--tp-ink2)}.tp-add .tp-uw select,.tp-add .tp-uw .im-btn{border:0;background:none}.tp-add .tp-uw select:focus{outline:none}' +
      '.tp-add:not(.tp-open) .tp-ww,.tp-add:not(.tp-open) .tp-uw{display:none!important}.tp-d .tp-durg .im-btn{min-height:44px}' +
      '@media (max-width:768px){.tp-evopt{display:none}.tp-add .tp-evw{min-width:6rem}' +
      '.tp-ww{box-sizing:border-box;min-width:58px;min-height:44px;border-radius:8px;background:var(--tp-card);box-shadow:inset 0 0 0 1px var(--tp-line)}.tp-ww:focus-within{box-shadow:inset 0 0 0 1px var(--tp-pine)}' +
      '.tp-wf{display:flex;align-items:center;justify-content:center;gap:.3rem;width:100%;padding:0 .5rem;color:var(--tp-ink3)}.tp-wf .tp-av{width:22px;height:22px;margin:0;vertical-align:0;font-size:12px}.tp-wf svg{width:14px;height:14px}' +
      '.tp-add .tp-ww select,.tp-add .tp-ww .im-btn{position:absolute;inset:0;width:100%;height:100%;max-width:none;opacity:0;cursor:pointer}}' +
      '.tp-add select.tp-urg{max-width:6.6rem}.tp-u{flex:none;margin:0;font-weight:600}.tp-u.u-urgent{color:var(--tp-warn);font-weight:700;box-shadow:inset 0 0 0 1px var(--tp-warn)}.tp-u.u-today{color:var(--tp-gold);font-weight:700}' +
      '.tp-durg{display:flex;align-items:center;gap:.4rem;margin:.45rem 0 0;font-size:.78rem;color:var(--tp-ink2)}.tp-d .tp-durg select{width:auto;min-height:44px;box-sizing:border-box;padding:0 .5rem;font:inherit;font-size:.84rem;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);color:var(--tp-ink)}.tp-d .tp-durg select:focus-visible{outline:none;border-color:var(--tp-pine)}' +
      '.tp-mic{flex:none;width:44px;min-height:44px;justify-content:center;padding:0}.tp-mic svg{width:18px;height:18px}.tp-mic.on{background:var(--tp-warn);border-color:var(--tp-warn);color:#fff}' +
      '.tp-bar2{display:flex;gap:.35rem;margin:auto -.6rem -1rem;padding:.35rem .6rem .5rem;position:sticky;bottom:-1rem;z-index:2;background:var(--tp-bg);border-top:1px solid var(--tp-line)}.tp-bar2 .tp-st{flex:1;margin:0}.tp-bar2 .tp-selbtn{width:40px;min-height:32px}' +
      '.tp-hd h2{display:none}.tp-hd.tp-hd0{display:none}@media (max-width:768px){.tp-hd.tp-hd0{display:flex}}' +
      '.tp-body:not(.tp-split),.tp-colL{display:flex;flex-direction:column}.tp-body:not(.tp-split)>*,.tp-colL>*{flex:none}' +
      '.tp-selbtn{flex:none;width:44px;min-height:44px;justify-content:center;padding:0;color:var(--tp-ink3)}.tp-selbtn svg{width:18px;height:18px}' +
      '.tp-tabs button{display:inline-flex;align-items:center;justify-content:center;gap:.3rem;min-height:34px}.tp-tabs button svg{width:17px;height:17px}.tp-tabs button[aria-selected=true]{color:var(--tp-pine);border-color:var(--tp-pine)}' +
      '.tp-hd .tp-x{display:none}@media (max-width:768px){.tp-hd .tp-x{display:inline-flex;flex:none;width:44px;min-height:44px;margin-inline-start:auto;margin-inline-end:-8px;border-color:transparent;background:none;font-size:1.2rem}}' +
      '.tp-dbar{display:flex;align-items:center;gap:.35rem;margin:0 0 .6rem}.tp-dst{flex:1;font-size:.74rem;color:var(--tp-ink3)}' +
      '.tp-ib{flex:none;width:36px;min-height:36px;justify-content:center;padding:0;border-radius:8px}.tp-ib svg{width:17px;height:17px}.tp-ib.tp-wait{opacity:.55}' +
      '.tp-btn{transition:transform .1s ease-out}.tp-btn:active{transform:scale(.96)}@media (prefers-reduced-motion:reduce){.tp-btn{transition:none}.tp-btn:active{transform:none}}' +
      '.tp-mw{position:relative}.tp-menu{position:absolute;top:calc(100% + 4px);inset-inline-end:0;z-index:5;min-width:190px;background:var(--tp-card);border:1px solid var(--tp-line);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.16);padding:.25rem}.tp-menu[hidden]{display:none}' +
      '.tp-mi{display:flex;align-items:center;gap:.5rem;width:100%;min-height:36px;padding:0 .55rem;border:0;border-radius:6px;background:none;color:var(--tp-ink);font:inherit;font-size:.84rem;text-align:right;cursor:pointer}.tp-mi:hover,.tp-mi:focus-visible{background:var(--tp-chip);outline:none}.tp-mi svg{flex:none;width:15px;height:15px;color:var(--tp-ink2)}' +
      '.tp-d h3{margin:.1rem 0 .35rem;font-size:1.25rem;line-height:1.25;font-weight:700;letter-spacing:-.01em}.tp-dm{display:flex;flex-wrap:wrap;align-items:center;gap:.25rem;font-size:.76rem}.tp-dm .tp-av{margin:0}.tp-d>.tp-cl{margin-top:.25rem;font-size:.78rem}.tp-d>.tp-cl svg{width:12px;height:12px}' +
      '.tp-d textarea{min-height:60px;margin-top:.7rem}.tp-crow{display:flex;align-items:center;gap:.35rem;justify-content:space-between;margin-top:.35rem}' +
      /* a chosen task opens beside the list: the panel doubles, the list stays on the left */
      '.tp.tp-wide{width:min(760px,calc(100vw - 24px))}.tp-split{display:flex;padding:0;overflow:hidden}.tp-col{flex:1 1 0;min-width:0;overflow:auto;padding:.45rem .6rem 1rem}.tp-colD{border-inline-end:1px solid var(--tp-line)}' +
      /* 26/11 files */
      '.tp-tx{white-space:pre-wrap;overflow-wrap:anywhere}.tp-tx a{color:var(--tp-pine)}.tp-cp{font-size:.86rem;margin:.1rem 0 0}' +
      '.tp-sm{min-height:30px;font-size:.76rem;padding:0 .55rem}' +
      '.tp-att{margin:.35rem 0 0;border:1px dashed transparent;border-radius:8px;padding:.1rem}.tp-att.tp-drop{border-color:var(--tp-pine);background:var(--tp-chip)}' +
      '.tp-attrow{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap}' +
      '.tp-chips{display:flex;flex-direction:column;gap:.3rem;margin-top:.35rem}' +
      '.tp-up,.tp-file{background:var(--tp-card);border:1px solid var(--tp-line);border-radius:8px;padding:.4rem .5rem;font-size:.8rem}' +
      '.tp-up{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap}.tp-up.err{border-color:var(--tp-warn)}.tp-up.err .tp-m{color:var(--tp-warn)}' +
      '.tp-fh{display:flex;align-items:center;gap:.4rem;flex-wrap:wrap}' +
      '.tp-ext{flex:none;font:700 .62rem/1 Heebo,system-ui,sans-serif;letter-spacing:.02em;color:var(--tp-ink2);background:var(--tp-chip);border-radius:6px;padding:.35rem .3rem;min-width:2.6rem;text-align:center;direction:ltr}' +
      '.tp-fn{flex:1;min-width:0;display:flex;flex-direction:column}.tp-fn b{font-weight:600;font-size:.8rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.tp-bar{flex-basis:100%;height:3px;background:var(--tp-chip);border-radius:2px;overflow:hidden}.tp-bar i{display:block;height:100%;background:var(--tp-pine);width:0;transition:width .2s}' +
      '.tp-files{display:flex;flex-direction:column;gap:.35rem;margin:.4rem 0 .1rem;white-space:normal}' +
      '.tp-thumbs{display:flex;flex-wrap:wrap;gap:.35rem}' +
      '.tp-thumb{padding:0;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-chip);width:96px;height:96px;overflow:hidden;cursor:zoom-in;margin:.3rem .3rem 0 0}' +
      '.tp-thumb img{width:100%;height:100%;object-fit:cover;display:block}.tp-thumb:focus-visible{outline:2px solid var(--tp-gold);outline-offset:2px}' +
      '.tp-pv:empty{display:none}.tp-pv{margin-top:.4rem}' +
      '.tp-tbl{overflow:auto;max-height:260px;border:1px solid var(--tp-line);border-radius:6px}.tp-tbl table{border-collapse:collapse;font-size:.72rem;min-width:100%}' +
      '.tp-tbl th,.tp-tbl td{border-bottom:1px solid var(--tp-line);border-inline-start:1px solid var(--tp-line);padding:.2rem .4rem;white-space:nowrap;max-width:220px;overflow:hidden;text-overflow:ellipsis;text-align:start}' +
      '.tp-tbl th{position:sticky;top:0;background:var(--tp-chip);font-weight:600}' +
      '.tp-pre{margin:0;font:inherit;max-height:220px;overflow:auto;white-space:pre-wrap;font-size:.74rem;background:var(--tp-chip);border-radius:6px;padding:.45rem}' +
      '.tp-pdf{width:100%;height:420px;border:1px solid var(--tp-line);border-radius:6px;background:#fff;display:block;margin-bottom:.25rem}' +
      '.tp-vid{width:100%;max-height:260px;border-radius:6px;background:#000;display:block}.tp-aud{width:100%;margin-top:.3rem}' +
      '.tp{--card:var(--tp-card);--line:var(--tp-line);--ink:var(--tp-ink);--ink3:var(--tp-ink3);--ok:var(--tp-pine)}' +   /* rec-player follows the panel's colours */
      '.tp-lb [hidden],.tp-d [hidden],.tp-f [hidden]{display:none!important}' +
      '.tp-del{color:var(--tp-warn)}.tp-gone{font-style:italic}' +
      '.tp-lb{position:fixed;inset:0;z-index:90;background:rgba(10,14,12,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.6rem;padding:16px;direction:rtl;font-family:Heebo,system-ui,sans-serif}' +
      '.tp-lb img{max-width:100%;max-height:calc(100vh - 110px);object-fit:contain;border-radius:6px;background:#fff}' +
      '.tp-lb-bar{display:flex;align-items:center;gap:.35rem;flex-wrap:wrap;justify-content:center;max-width:100%}.tp-lb-cap{color:#E8EBE7;font-size:.8rem;max-width:60vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.tp-lb .tp-btn{background:#1A201C;color:#E8EBE7;border-color:#3A443D}' +
      '@media (max-width:640px){.tp-pdf{height:60vh}.tp-lb-cap{flex-basis:100%;max-width:100%;text-align:center}}' +
      '@media (max-width:640px){.tp-tab{top:auto;bottom:calc(72px + env(safe-area-inset-bottom));writing-mode:horizontal-tb;flex-direction:row;border-radius:0 8px 8px 0;padding:.5rem .6rem}}' +
      /* 06/12 multi-select close */
      '.tp-selrow{display:flex;align-items:stretch;gap:.4rem;margin:0 0 .45rem}.tp-selrow .tp-row{margin:0;flex:1;min-width:0}' +
      '.tp-ck{flex:none;width:44px;min-height:44px;display:flex;align-items:center;justify-content:center;border:1px solid var(--tp-line);border-radius:8px;background:var(--tp-card);cursor:pointer}.tp-ck input{width:20px;height:20px;margin:0;accent-color:var(--tp-pine)}' +
      '.tp-selrow.on .tp-ck,.tp-selrow.on .tp-row{border-color:var(--tp-pine)}' +
      '.tp-selbar{position:sticky;top:-.6rem;z-index:2;display:flex;align-items:center;gap:.4rem;flex-wrap:wrap;margin:-.6rem -.8rem .6rem;padding:.5rem .8rem;background:var(--tp-bg);border-bottom:1px solid var(--tp-line)}' +
      '.tp-selbar .tp-btn,.tp-selbtn{min-height:44px}.tp-selbar b{flex:1;font-size:.85rem}.tp-selbar .tp-sw{min-height:44px}.tp-selbar .tp-sw input{width:18px;height:18px}' +
      '.tp-undo{position:fixed;bottom:calc(16px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);z-index:95;display:flex;align-items:center;gap:.6rem;background:#1B2420;color:#fff;padding:.4rem .5rem .4rem .9rem;border-radius:8px;font:600 .85rem Heebo,system-ui,sans-serif;direction:rtl;box-shadow:0 8px 24px rgba(0,0,0,.2)}' +
      '.tp.tp-page{position:static;inset:auto;width:100%;max-width:760px;margin:0 auto;height:auto;min-height:calc(100dvh - 140px);border-radius:0;box-shadow:none;border:0;z-index:auto}.tp.tp-page .tp-x{display:none!important}' +
      '.tp-undo .tp-btn{min-height:44px;background:transparent;color:#F2C46B;border-color:#3A443D}';

    var tab, panel, body, tabsBox, allSw, docks = [];
    /* 20/12 Richard: "בטלפון שיהיה עמוד בפני עצמו, לא פופאפ". /next/tasks.html shows the panel as the page itself;
       on a phone the tasks button goes there. The computer keeps the side panel. */
    var PAGE = /\/tasks(\.html)?$/.test(location.pathname) && !!document.getElementById('tp-page');
    var phone = function () { return window.innerWidth <= 768; };
    function mount() {
      var st = el('style'); st.textContent = css; document.head.appendChild(st);
      tab = el('button', 'tp-tab'); tab.type = 'button'; tab.setAttribute('aria-label', 'משימות צוות'); tab.hidden = true;
      tab.appendChild(el('span', '', 'משימות'));
      tab.addEventListener('click', function () { setOpen(true); });
      /* 05/12 Richard: on the computer the tasks button sits next to the moon; on the phone it is a slot of the bottom bar.
         The floating tab on the left stays only where there is no bar. */
      var corner = document.querySelector('.ibar-corner'), more = document.querySelector('.ibar-in .ibar-more');
      if (corner && more) {
        var TI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.2 1.2L7 4.9M3.5 12l1.2 1.2L7 10.9M3.5 18l1.2 1.2L7 16.9"/></svg>';
        var ci = el('button', 'ibar-ico tp-dock'); ci.type = 'button'; ci.innerHTML = TI; ci.title = 'משימות צוות'; ci.setAttribute('aria-label', 'משימות צוות');
        var bi = el('button', 'ibar-more tp-dock'); bi.type = 'button'; bi.innerHTML = TI + '<span>משימות</span>'; bi.setAttribute('aria-label', 'משימות צוות');
        [ci, bi].forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); if (PAGE) return; if (phone()) { location.href = '/next/tasks.html'; return; } setOpen(panel.hidden); }); docks.push(b); });
        corner.insertBefore(ci, corner.querySelector('.ibar-ico:not(.ish-eye)')); more.parentNode.insertBefore(bi, more);
        tab.classList.add('tp-off');
      }
      panel = el('aside', 'tp'); panel.hidden = true; panel.setAttribute('aria-label', 'משימות צוות');
      var hd = el('div', 'tp-hd'); hd.appendChild(el('h2', '', 'משימות צוות'));
      allSw = { hidden: true };   /* 15/12: "הכל" is a third tab for a lead, not a switch */
      var x = el('button', 'tp-btn tp-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'סגירת הפאנל'); x.addEventListener('click', function () { setOpen(false); });
      tabsBox = el('div', 'tp-tabs'); tabsBox.setAttribute('role', 'tablist'); hd.appendChild(tabsBox); hd.appendChild(x);   /* 15/12: the tabs are the head of the card */
      panel.appendChild(hd);
      body = el('div', 'tp-body'); panel.appendChild(body);
      document.body.appendChild(tab);
      if (PAGE) { panel.classList.add('tp-page'); x.hidden = true; document.getElementById('tp-page').appendChild(panel); } else document.body.appendChild(panel);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.open && !document.querySelector('.tp-lb')) setOpen(false); });
      /* 07/12 Richard: a click anywhere outside the panel closes it */
      /* 15/12 Richard (picked "אני / שלו", then pressed inside the panel and it closed): a press that lands inside the panel's box is inside,
         even when a redraw already took the pressed element out of the page */
      var inPanelBox = function (e) { var r = panel.getBoundingClientRect(); return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
      document.addEventListener('pointerdown', function (e) { if (!S.open || panel.contains(e.target) || inPanelBox(e) || docks.some(function (b) { return b.contains(e.target); }) || document.querySelector('.tp-lb') || (e.target.closest && e.target.closest('.im-pop,.ic-dlg,[role=dialog]'))) return; setOpen(false); }, true);
      /* 15/12: one popup of the top bar at a time (the notifications list and the account menu say when they open) */
      document.addEventListener('ishur:pop', function (e) { if (e.detail !== 'tasks' && S.open) setOpen(false); });
      try { window.addEventListener('resize', function () { if (S.open) seat(); }); } catch (e) {}   /* as the focus listener below: a host without window events still gets the panel */
      ensureRec();
    }
    /* the card sits 8px under the top bar (60px, as the other two popups) and, on the phone, 8px above the bottom bar; 12px where there is no bar */
    function seat() {
      if (PAGE) return;
      var t = 12, b = 12, top = document.querySelector('.ibar-top'), nav = document.querySelector('nav.ibar');
      var rail = nav && nav.getClientRects().length ? nav.getBoundingClientRect() : null;
      if (top && top.getClientRects().length && window.innerWidth > 768) t = 60;
      else if (rail && rail.width > rail.height && rail.top < window.innerHeight / 2) t = Math.round(rail.bottom) + 8;   /* the older bar: one row on top */
      if (window.innerWidth > 768) { /* the computer: nothing at the bottom */ }
      else if (nav && nav.getClientRects().length) { var r = nav.getBoundingClientRect(); if (r.top > window.innerHeight / 2) b = Math.round(window.innerHeight - r.top) + 8; }
      panel.style.setProperty('--tp-t', t + 'px'); panel.style.setProperty('--tp-b', b + 'px');
    }
    function setOpen(on) {
      if (PAGE) on = true;
      S.open = on; try { sessionStorage.setItem('ishur_tp_open', on ? '1' : '0'); } catch (e) {}
      panel.hidden = !on; tab.hidden = on;
      if (on) { seat(); try { document.dispatchEvent(new CustomEvent('ishur:pop', { detail: 'tasks' })); } catch (e) {} }
      if (on) { S.view = S.view === 'detail' && S.item ? 'detail' : 'list'; render(); refresh(); }
    }
    function badge() {
      var old = tab.querySelector('.tp-badge'); if (old) old.remove();
      var n = (S.counts && S.counts.badge) || 0;
      docks.forEach(function (d) { var o = d.querySelector('.tp-dot'); if (o) o.remove(); if (n) { var x = el('i', 'tp-dot', n > 9 ? '9+' : String(n)); x.setAttribute('aria-label', n + ' ממתינות לך'); d.appendChild(x); } });
      if (n) { var b = el('span', 'tp-badge', n > 9 ? '9+' : String(n)); b.setAttribute('aria-label', n + ' ממתינות לך'); tab.appendChild(b); }
    }
    function renderTabs() {
      tabsBox.textContent = '';
      /* 15/12 Richard: three icon tabs, the name shows on hover. "של כולם" only for a lead (the server refuses it to anyone else). */
      var TI_ME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>';
      var TI_OUT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg>';
      var TI_ALL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17.5 14c2.6 0 4.5 1.5 4.5 4"/></svg>';
      var c = S.counts || {}, defs = [['assigned', 'משימות שלי', TI_ME, c.assigned], ['opened', 'משימות שאני פתחתי', TI_OUT, c.opened]];
      if (S.me && S.me.lead) defs.push(['all', 'משימות של כולם', TI_ALL, 0]);
      defs.forEach(function (d) {
        var b = el('button'); b.type = 'button'; b.innerHTML = d[2]; if (d[3]) b.appendChild(el('span', '', String(d[3]))); b.title = d[1]; b.setAttribute('aria-label', d[1] + (d[3] ? ' · ' + d[3] : '')); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.tab === d[0] ? 'true' : 'false');
        b.addEventListener('click', function () { var was = !!S.all; S.tab = d[0]; S.all = d[0] === 'all'; if (!isSplit()) S.view = 'list'; try { sessionStorage.setItem('ishur_tp_tab', d[0]); } catch (e) {} render(); if (was !== S.all) refresh(); });
        tabsBox.appendChild(b);
      });
      tabsBox.hidden = S.view !== 'list' && !isSplit(); if (tabsBox.parentNode && tabsBox.parentNode.classList) tabsBox.parentNode.classList.toggle('tp-hd0', tabsBox.hidden);
    }
    /* 28/11 Richard: closed tasks are hidden by default; "הצג הכל" brings them back */
    function mineFor() { var me = S.me.email; return S.items.filter(function (r) { return S.tab === 'all' ? true : S.tab === 'opened' ? r.opener === me : r.assignee === me; }); }
    function rowsFor() {
      var rank = { open: 0, in_progress: 1, done: 2, closed: 3 };
      return mineFor().filter(function (r) { return S.done === 'arch' ? r.status === 'closed' && r.arch : S.done ? r.status === 'closed' && !r.arch : r.status !== 'closed'; })
        .sort(function (a, b) { return (URG.indexOf(urgOf(a.urg)) - URG.indexOf(urgOf(b.urg))) || (rank[a.status] - rank[b.status]) || String(b.updated_at).localeCompare(String(a.updated_at)); });
    }
    function render() {
      if (!panel) return;
      var split = isSplit(), keep = [].map.call(body.querySelectorAll('.tp-col'), function (c) { return c.scrollTop; });
      renderTabs(); badge(); body.textContent = ''; panel.classList.toggle('tp-wide', split); body.classList.toggle('tp-split', split);
      if (S.view === 'new') return renderNew();
      if (split) {
        var root = body, D = el('div', 'tp-col tp-colD'), L = el('div', 'tp-col tp-colL');
        root.appendChild(D); root.appendChild(L);   /* rtl: the first is on the right */
        body = L; try { renderList(); } finally { body = root; }
        body = D; try { if (S.item) renderDetail(); else D.appendChild(el('div', 'tp-empty', 'טוען…')); } finally { body = root; }
        if (keep.length === 2) { D.scrollTop = S.item && S.item.id === S.shownId ? keep[0] : 0; L.scrollTop = keep[1]; }
        S.shownId = S.item ? S.item.id : '';
        return;
      }
      if (S.view === 'detail') { if (S.item) return renderDetail(); body.appendChild(el('div', 'tp-empty', 'טוען…')); return; }
      renderList();
    }
    function isSplit() { return S.view === 'detail' && window.innerWidth >= 900; }
    function renderList() {
      var rows = rowsFor();
      addBox();
      if (!rows.length) { S.sel = null; emptyState(); stSwitch(); return; }
      var open = S.done ? rows : rows.filter(function (r) { return r.status !== 'closed'; });
      if (S.sel) {   /* 06/12 Richard: "סגירה במקביל של כמה משימות" */
        Object.keys(S.sel).forEach(function (id) { if (!open.some(function (r) { return r.id === id; })) delete S.sel[id]; });
        var n = Object.keys(S.sel).length, bar = el('div', 'tp-selbar');
        var all = el('label', 'tp-sw'), ac = el('input'); ac.type = 'checkbox'; ac.className = 'tp-selall'; ac.checked = n > 0 && n === open.length;
        ac.addEventListener('change', function () { S.sel = {}; if (ac.checked) open.forEach(function (r) { S.sel[r.id] = 1; }); render(); });
        all.appendChild(ac); all.appendChild(el('span', '', 'הכל')); bar.appendChild(all);
        bar.appendChild(el('b', 'tp-seln', n + ' נבחרו'));
        var cl = el('button', 'tp-btn tp-pri tp-selclose', S.done === 'arch' ? 'החזרה' : S.done ? 'לארכיון' : 'סגירה'); cl.type = 'button'; cl.disabled = !n; cl.addEventListener('click', function () { if (S.done) archMany(Object.keys(S.sel), S.done !== 'arch', cl); else closeMany(Object.keys(S.sel), cl); }); bar.appendChild(cl);
        var cn = el('button', 'tp-btn tp-selcancel', 'ביטול'); cn.type = 'button'; cn.addEventListener('click', function () { S.sel = null; render(); }); bar.appendChild(cn);
        body.appendChild(bar);
      }
      rows.forEach(function (r) {
        var b = el('button', 'tp-row' + (r.status === 'closed' ? ' closed' : '') + (S.view === 'detail' && (S.openId === r.id) ? ' sel' : '')); b.type = 'button';
        var tl = el('b'), sd = el('i', 'tp-sd s-' + r.status); sd.title = S.sh[r.status] || r.status; sd.setAttribute('role', 'img'); sd.setAttribute('aria-label', S.sh[r.status] || r.status);
        tl.appendChild(sd); tl.appendChild(document.createTextNode(r.title)); b.appendChild(tl);
        var rm = el('div', 'tp-m'); var uc = urgIcon(r.urg); if (uc) rm.appendChild(uc);
        if (r.ev) { var cl = el('span', 'tp-i tp-cl'); cl.innerHTML = IC_USER; cl.appendChild(document.createTextNode(r.ev)); cl.title = 'לקוח: ' + r.ev; rm.appendChild(cl); }
        var ppl = el('span', 'tp-i tp-ppl');
        (r.opener === r.assignee ? [r.assignee] : [r.opener, r.assignee]).forEach(function (em, i) { if (i) { var ar = el('span', 'tp-arw', '←'); ar.setAttribute('aria-hidden', 'true'); ppl.appendChild(ar); } ppl.appendChild(rowFace(em)); });
        rm.appendChild(ppl); rm.appendChild(el('span', '', when(r.updated_at)));
        if (r.n) { var cm = el('span', 'tp-i'); cm.innerHTML = IC_MSG; cm.appendChild(document.createTextNode(String(r.n))); cm.title = r.n + ' תגובות'; rm.appendChild(cm); }
        if (r.type !== 'request') rm.appendChild(el('span', 'tp-chip', S.types[r.type] || r.type));
        if (r.source === 'whatsapp') rm.appendChild(el('span', 'tp-chip', 'וואטסאפ'));
        b.appendChild(rm);
        var pressT = null;
        b.addEventListener('click', function () { if (b._lp) { b._lp = false; return; } if (S.sel && (S.done || r.status !== 'closed')) { toggle(r.id); return; } openItem(r.id); });
        if (r.status !== 'closed') {   /* long-press starts the selection */
          b.addEventListener('pointerdown', function () { clearTimeout(pressT); pressT = setTimeout(function () { b._lp = true; if (!S.sel) S.sel = {}; S.sel[r.id] = 1; render(); }, 550); });
          ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { b.addEventListener(ev, function () { clearTimeout(pressT); }); });
        }
        if (S.sel && (S.done || r.status !== 'closed')) {
          var wrap = el('div', 'tp-selrow' + (S.sel[r.id] ? ' on' : '')), ck = el('label', 'tp-ck'), ci = el('input');
          ci.type = 'checkbox'; ci.checked = !!S.sel[r.id]; ci.setAttribute('aria-label', 'בחירת ' + r.title);
          ci.addEventListener('change', function () { toggle(r.id); });
          ck.appendChild(ci); wrap.appendChild(ck); wrap.appendChild(b); body.appendChild(wrap);
        } else {
          var one = oneTap(r);
          if (one) { var line = el('div', 'tp-line'); line.appendChild(b); line.appendChild(one); body.appendChild(line); } else body.appendChild(b);
        }
      });
      stSwitch();
    }
    /* 07/12 Richard "easier to use": type a task, Enter, done. Same create call as the full form (type "request", no event). */
    var IC_OK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    var IC_USER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>';
    var IC_MSG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>';
    var IC_MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
    var IC_STOP = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
    var IC_SEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5l1.8 1.8L8 5M3 13.5l1.8 1.8L8 12M12 7h9M12 14h9M12 20h9M4 20h2"/></svg>';
    /* the client a quick task (typed or recorded) belongs to: a name from the events list, or free text */
    function pickedEv() {
      var e = S.addEv; return e && typeof e === 'object' && e.name ? { t8: e.t8 || '', name: String(e.name).slice(0, 80), date: e.date || '' } : null;
    }
    function addSay(t, bad) { S.addMsg = t; S.addBad = !!bad; var m = panel.querySelector('.tp-addmsg'); if (m) { m.textContent = t; m.className = 'tp-addmsg' + (bad ? ' bad' : ''); } }
    /* 15/12 Richard: say the task instead of typing it. The recording is kept as the task's file; nothing is transcribed. */
    function recToggle() {
      if (S.rec) { try { S.rec.stop(); } catch (e) {} return; }
      if (S.busy) return;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return addSay('הדפדפן הזה לא מקליט. אפשר לכתוב את המשימה.', true);
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var mr, chunks = [], t0 = Date.now(), tick;
        try { mr = new MediaRecorder(stream); } catch (e) { stream.getTracks().forEach(function (t) { t.stop(); }); return addSay('ההקלטה לא התחילה, נסו שוב.', true); }
        S.rec = mr;
        var paint = function () { var b = panel.querySelector('.tp-mic'); if (b) { b.classList.toggle('on', !!S.rec); b.innerHTML = S.rec ? IC_STOP : IC_MIC; b.setAttribute('aria-label', S.rec ? 'סיום ההקלטה ושמירה' : 'הקלטת משימה'); } };
        var secs = function () { return Math.round((Date.now() - t0) / 1000); }, mmss = function (n) { return Math.floor(n / 60) + ':' + ('0' + (n % 60)).slice(-2); };
        paint(); addSay('מקליט… 0:00 · לחיצה נוספת שומרת');
        tick = setInterval(function () { if (secs() >= 300) { try { mr.stop(); } catch (e) {} return; } addSay('מקליט… ' + mmss(secs()) + ' · לחיצה נוספת שומרת'); }, 1000);
        mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        mr.onstop = function () {
          clearInterval(tick); stream.getTracks().forEach(function (t) { t.stop(); }); S.rec = null; paint();
          var type = mr.mimeType || (chunks[0] && chunks[0].type) || 'audio/webm', blob = new Blob(chunks, { type: type }), n = secs();
          if (blob.size < 1500 || n < 1) return addSay('לא נקלט קול. בדקו שהמיקרופון מחובר ומאושר, ונסו שוב.', true);
          recSave(blob, type, mmss(n));
        };
        mr.start(1000);
      }).catch(function () { addSay('אין גישה למיקרופון. צריך לאשר אותו בדפדפן.', true); });
    }
    function recSave(blob, type, len) {
      var sel = panel.querySelector('.tp-add select'), to = (sel && sel.value) || S.me.email, d = new Date(), pad = function (n) { return ('0' + n).slice(-2); };
      var title = String(S.addText || '').trim(); if (title.length < 2) title = 'הקלטה קולית · ' + len;
      var name = 'הקלטה ' + pad(d.getDate()) + '-' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + '-' + pad(d.getMinutes()) + '.' + (/mp4|aac|m4a/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm');
      S.busy = true; addSay('שומר את ההקלטה…');
      api({ action: 'create', type: 'request', title: title.slice(0, 120), text: '', assignee: to, event: pickedEv(), urgency: urgOf(S.addUrg) }).then(function (j) {
        if (!j || !j.ok || !j.item) { S.busy = false; return addSay('המשימה לא נשמרה, נסו שוב.', true); }
        take(j);
        return fetch(API + '/api/team-upload?id=' + encodeURIComponent(j.item.id) + '&name=' + encodeURIComponent(name) + '&hint=audio', { method: 'POST', headers: { 'x-ishur-session': k, 'Content-Type': 'application/octet-stream' }, body: blob })
          .then(function (r) { return r.json(); }).catch(function () { return null; }).then(function (u) {
            if (!u || !u.ok || !u.file) { S.busy = false; S.addText = ''; S.addMsg = 'המשימה נפתחה, אבל ההקלטה לא עלתה.'; S.addBad = true; S.done = false; return render(); }
            return api({ action: 'attach', id: j.item.id, files: [u.file.key] }).then(function (a) {
              S.busy = false; if (a && a.ok) take(a);
              S.addText = ''; S.addEv = ''; S.addUrg = ''; S.done = false; S.addBad = !(a && a.ok); S.addMsg = a && a.ok ? 'ההקלטה נשמרה כמשימה' + (to === S.me.email ? '' : ' ל' + nameOf(to)) : 'ההקלטה עלתה אבל לא צורפה למשימה.';
              render();
            });
          });
      });
    }
    function addBox() {
      var f = el('form', 'tp-add'); f.setAttribute('role', 'search'); f.setAttribute('aria-label', 'הוספת משימה מהירה');
      var inp = el('input'); inp.type = 'text'; inp.maxLength = 120; inp.placeholder = 'משימה חדשה… Enter להוספה'; inp.setAttribute('aria-label', 'משימה חדשה'); inp.value = S.addText || '';
      inp.addEventListener('input', function () { S.addText = inp.value; });
      var who = el('select'); who.setAttribute('aria-label', 'למי');
      S.team.forEach(function (t) { var o = el('option', '', t.email === S.me.email ? 'אני' : t.name); o.value = t.email; who.appendChild(o); });
      var last = ''; try { last = sessionStorage.getItem('ishur_tp_who') || ''; } catch (e) {}
      who.value = S.team.some(function (t) { return t.email === last; }) ? last : (S.me.email !== 'richardtomskiy@gmail.com' && S.team.some(function (t) { return t.email === 'richardtomskiy@gmail.com'; }) ? 'richardtomskiy@gmail.com' : S.me.email);
      who.addEventListener('change', function () { try { sessionStorage.setItem('ishur_tp_who', who.value); } catch (e) {} });
      var urg = urgSelect(S.addUrg, 'דחיפות'); urg.addEventListener('change', function () { S.addUrg = urg.value; });
      var go = el('button', 'tp-btn tp-pri tp-addgo', '+'); go.type = 'submit'; go.setAttribute('aria-label', 'הוספה');
      var mic = el('button', 'tp-btn tp-mic' + (S.rec ? ' on' : '')); mic.type = 'button'; mic.innerHTML = S.rec ? IC_STOP : IC_MIC; mic.title = 'הקלטה במקום כתיבה'; mic.setAttribute('aria-label', S.rec ? 'סיום ההקלטה ושמירה' : 'הקלטת משימה');
      mic.addEventListener('click', recToggle);
      /* 15/12 Richard: the client is picked from a list, newest first; a second tab lists the leads */
      var IC_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
      var evIn = el('button', 'tp-ev tp-evbtn'); evIn.type = 'button'; evIn.setAttribute('aria-label', 'שיוך ללקוח'); evIn.setAttribute('aria-haspopup', 'listbox'); evIn.setAttribute('aria-expanded', 'false');
      var evIc = el('span', 'tp-i tp-evi'); evIc.innerHTML = IC_USER; evIn.appendChild(evIc); var evLbl = el('span', 'tp-evl'); evIn.appendChild(evLbl); var evCar = el('span', 'tp-i'); evCar.innerHTML = IC_DOWN; evIn.appendChild(evCar);
      var evPaint = function () { var e = pickedEv(); evLbl.textContent = e ? e.name : 'לקוח'; if (!e) evLbl.appendChild(el('span', 'tp-evopt', ' (לא חובה)')); evIn.classList.toggle('has', !!e); };
      evPaint();
      var evBox = el('div', 'tp-evpop'); evBox.hidden = true;
      var evTabs = el('div', 'tp-evtabs'), evQ = el('input'), evList = el('div', 'tp-evlist'); evQ.type = 'search'; evQ.placeholder = 'חיפוש…'; evQ.setAttribute('aria-label', 'חיפוש לקוח או ליד'); evList.setAttribute('role', 'listbox');
      var evDraw = function () {
        evTabs.textContent = '';
        [['events', 'לקוחות'], ['leads', 'לידים']].forEach(function (d) { var tb = el('button', '', d[1]); tb.type = 'button'; tb.setAttribute('aria-pressed', (S.evTab || 'events') === d[0] ? 'true' : 'false'); tb.addEventListener('click', function () { S.evTab = d[0]; evDraw(); }); evTabs.appendChild(tb); });
        evList.textContent = '';
        var src = (S.evTab === 'leads' ? S.leads : S.events), q = evQ.value.trim();
        if (!src) { evList.appendChild(el('div', 'tp-m tp-evnone', 'טוען…')); return; }
        var rows = src.filter(function (e) { return !q || String(e.name).indexOf(q) > -1; }).slice(0, 60);
        if (pickedEv()) { var none = el('button', 'tp-evo', 'בלי לקוח'); none.type = 'button'; none.addEventListener('click', function () { S.addEv = ''; evPaint(); evShut(); }); evList.appendChild(none); }
        if (!rows.length) evList.appendChild(el('div', 'tp-m tp-evnone', 'לא נמצא'));
        rows.forEach(function (e) {
          var o = el('button', 'tp-evo'); o.type = 'button'; o.setAttribute('role', 'option'); o.appendChild(el('span', '', e.name)); if (e.date) o.appendChild(el('span', 'tp-m', e.date));
          o.addEventListener('click', function () { S.addEv = { t8: e.t8 || '', name: e.name, date: e.date || '' }; evPaint(); evShut(); inp.focus(); });
          evList.appendChild(o);
        });
      };
      var evShut = function () { evBox.hidden = true; evIn.setAttribute('aria-expanded', 'false'); };
      evQ.addEventListener('input', evDraw);
      evQ.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.preventDefault(); if (e.key === 'Escape') { e.stopPropagation(); evShut(); evIn.focus(); } });
      evBox.appendChild(evTabs); evBox.appendChild(evQ); evBox.appendChild(evList);
      evIn.addEventListener('click', function () {
        if (!evBox.hidden) { evShut(); return; }
        evBox.hidden = false; evIn.setAttribute('aria-expanded', 'true'); evDraw();
        if (!S.events && !S.evAsk) { S.evAsk = true; api({ op: 'events' }).then(function (j) { S.events = (j && j.events) || []; S.leads = (j && j.leads) || []; if (!evBox.hidden) evDraw(); }).catch(function () { S.evAsk = false; S.events = []; S.leads = []; if (!evBox.hidden) evDraw(); }); }
      });
      var evWrap = el('span', 'tp-evw'); evWrap.appendChild(evIn); evWrap.appendChild(evBox);
      panel.addEventListener('pointerdown', function shut(e) { if (!f.isConnected) { panel.removeEventListener('pointerdown', shut); return; } if (!evWrap.contains(e.target)) evShut(); });
      /* 15/12 Richard: the client and the assignee show only once the task box is in use */
      /* 15/12 Richard ("שיהיה דינמי"): the client + assignee line shows only while the task box has text; an emptied box hides it again */
      var addSync = function () { S.addOpen = !!String(inp.value || '').trim(); f.classList.toggle('tp-open', S.addOpen); };
      addSync(); inp.addEventListener('input', addSync);
      /* 16/12 Richard: on a phone the assignee is a picture (the names stay inside the list), so the client field keeps its room; the urgency has its icon in front.
         The two wrappers are also what hides with the line: a page with assets/menu.js draws its own button beside each select, and that button escaped the old rule. */
      var whoW = el('span', 'tp-ww'), whoF = el('span', 'tp-wf'); whoF.setAttribute('aria-hidden', 'true');
      var whoPaint = function () { whoF.textContent = ''; whoF.appendChild(rowFace(who.value)); var c = el('span', 'tp-i'); c.innerHTML = IC_DOWN; whoF.appendChild(c); whoW.title = 'למי: ' + (who.value === S.me.email ? 'אני' : nameOf(who.value)); };
      whoPaint(); who.addEventListener('change', whoPaint); whoW.appendChild(whoF); whoW.appendChild(who);
      var urgW = el('span', 'tp-uw'), urgI = urgMark(urg.value); urgW.appendChild(urgI); urgW.appendChild(urg);
      urg.addEventListener('change', function () { urgI.className = 'tp-ui u-' + urgOf(urg.value); urgI.innerHTML = IC_URG[urgOf(urg.value)]; });
      f.appendChild(inp); f.appendChild(mic); f.appendChild(go); f.appendChild(el('span', 'tp-brk')); f.appendChild(evWrap); f.appendChild(whoW); f.appendChild(urgW);
      var msg = el('div', 'tp-addmsg' + (S.addBad ? ' bad' : ''), S.addMsg || ''); msg.setAttribute('role', 'status');
      f.addEventListener('submit', function (e) {
        e.preventDefault(); var t = inp.value.trim();
        if (t.length < 2) { msg.className = 'tp-addmsg bad'; msg.textContent = 'כתבו לפחות שתי אותיות.'; inp.focus(); return; }
        if (S.busy) return; S.busy = true; go.disabled = true; inp.disabled = true; msg.className = 'tp-addmsg'; msg.textContent = 'מוסיף…';
        var to = who.value;
        api({ action: 'create', type: 'request', title: t, text: '', assignee: to, event: pickedEv(), urgency: urg.value }).then(function (j) {
          S.busy = false;
          if (!j || !j.ok) { S.addBad = true; S.addMsg = 'לא נשמר, נסו שוב.'; S.addFocus = true; render(); return; }
          take(j); S.addText = ''; S.addEv = ''; S.addUrg = ''; S.addBad = false; S.addMsg = 'נוספה' + (to === S.me.email ? '' : ' ל' + nameOf(to)); S.addFocus = true; S.addOpen = false; S.done = false;
          if (to !== S.me.email && S.tab === 'assigned') S.addMsg += ' · מופיעה ב"פתחתי"';
          render(); setTimeout(function () { if (S.addMsg && !S.addBad) { S.addMsg = ''; var m2 = panel.querySelector('.tp-addmsg'); if (m2) m2.textContent = ''; } }, 4000);
        });
      });
      body.appendChild(f); body.appendChild(msg);
      if (S.addFocus) { S.addFocus = false; inp.focus(); }
    }
    function stSwitch() {
      var all = mineFor(), openN = all.filter(function (r) { return r.status !== 'closed'; }).length, doneN = all.length - openN;
      var w = el('div', 'tp-st'); w.setAttribute('role', 'group'); w.setAttribute('aria-label', 'הצגה');
      var archN = all.filter(function (r) { return r.status === 'closed' && r.arch; }).length; doneN -= archN;
      [[false, 'פתוחות · ' + openN], [true, 'בוצעו · ' + doneN], ['arch', 'ארכיון · ' + archN]].forEach(function (d) {
        var b = el('button', '', d[1]); b.type = 'button'; b.setAttribute('aria-pressed', (S.done || false) === d[0] ? 'true' : 'false');
        b.addEventListener('click', function () { S.done = d[0]; S.sel = null; render(); }); w.appendChild(b);
      });
      var bar = el('div', 'tp-bar2'); bar.appendChild(w);
      var pickN = S.done === 'arch' ? archN : S.done ? doneN : openN;
      if (!S.sel && pickN > (S.done ? 0 : 1)) {
        var sb = el('button', 'tp-btn tp-selbtn'); sb.type = 'button'; sb.innerHTML = IC_SEL; sb.title = 'בחירת כמה משימות'; sb.setAttribute('aria-label', 'בחירה');
        sb.addEventListener('click', function () { S.sel = {}; render(); }); bar.appendChild(sb);
      }
      body.appendChild(bar);
    }
    function emptyState() {
      var e = el('div', 'tp-empty2');
      e.innerHTML = IC_OK;
      e.appendChild(el('b', '', S.done === 'arch' ? 'הארכיון ריק' : S.done ? 'אין משימות שבוצעו' : S.tab === 'opened' ? 'אין משימות פתוחות שפתחת' : 'אין משימות פתוחות אלייך'));
      e.appendChild(el('span', '', S.done === 'arch' ? 'כל יום ראשון בבוקר המשימות שבוצעו עוברות לכאן.' : S.done ? 'משימה שנסגרת עוברת לכאן.' : 'כתבו משימה בשורה למעלה ולחצו Enter.'));
      body.appendChild(e);
    }
    /* one tap: the assignee marks it done (to the opener's check); the opener closes a done task. Only moves the server allows (moves()). */
    function oneTap(r) {
      if (r.status === 'closed') return null;
      var mv = moves(r), to = mv.some(function (m) { return m[0] === 'done'; }) ? 'done' : r.status === 'done' && mv.some(function (m) { return m[0] === 'closed'; }) ? 'closed' : '';
      if (!to) return null;
      var lab = to === 'done' ? 'סימון כבוצע: ' + r.title : 'סגירה: ' + r.title;
      var b = el('button', 'tp-done1'); b.type = 'button'; b.innerHTML = IC_OK; b.title = to === 'done' ? 'בוצע (עובר לבדיקה של מי שפתח/ה)' : 'סגירה'; b.setAttribute('aria-label', lab);
      /* 23/12 Richard: ticks on several tasks one after the other all count. Each tick joins a queue and is
         sent in turn (one write at a time: the server keeps one index document); no tick is dropped. */
      if (S.tapping && S.tapping[r.id]) { b.disabled = true; b.classList.add('tp-wait'); }
      b.addEventListener('click', function () {
        if (!S.tapping) S.tapping = {};
        if (S.tapping[r.id]) return;
        S.tapping[r.id] = 1; b.disabled = true; b.classList.add('tp-wait');
        tapQ.push({ id: r.id, to: to, from: r.status }); tapDrain();
      });
      return b;
    }
    var tapQ = [], tapRun = false, tapT = { done: 0, closed: 0, fail: 0, err: '', back: [] };
    function tapDrain() {
      if (tapRun) return;
      var x = tapQ.shift();
      if (!x) {
        var t = tapT, n = t.done + t.closed; tapT = { done: 0, closed: 0, fail: 0, err: '', back: [] };
        if (!n && !t.fail) return;
        var text = n > 1 ? n + ' משימות סומנו' : t.closed ? 'נסגרה' : t.done ? 'סומן כבוצע' : '';
        if (t.fail) text = (text ? text + ' · ' : '') + (t.err === 'opener-only' ? 'רק מי שפתח/ה סוגר/ת.' : t.fail > 1 ? t.fail + ' לא עודכנו, נסו שוב' : 'לא עודכן, נסו שוב');
        render(); undoToast(text, t.back.length ? t.back : null); refresh();
        return;
      }
      tapRun = true;
      api({ action: 'status', id: x.id, to: x.to, text: '', files: [] }).then(function (j) {
        tapRun = false; if (S.tapping) delete S.tapping[x.id];
        if (!j || !j.ok) { tapT.fail++; tapT.err = (j && j.error) || tapT.err; }
        else { take(j); if (x.to === 'closed') { tapT.closed++; tapT.back.push({ id: x.id, to: x.from, undo: true }); } else tapT.done++; }
        if (tapQ.length) render();
        tapDrain();
      });
    }
    function toggle(id) { if (!S.sel) S.sel = {}; if (S.sel[id]) delete S.sel[id]; else S.sel[id] = 1; render(); }
    var undoEl = null, undoT = null;
    function undoToast(text, back) {
      if (undoEl) undoEl.remove(); clearTimeout(undoT);
      undoEl = el('div', 'tp-undo'); undoEl.setAttribute('role', 'status'); undoEl.appendChild(el('span', '', text));
      if (back && back.length) {
        var u = el('button', 'tp-btn tp-undobtn', 'ביטול'); u.type = 'button';
        u.addEventListener('click', function () {
          u.disabled = true;
          api({ action: 'status-many', moves: back }).then(function (r) { cacheDrop(); undoToast(r && r.ok ? 'הוחזר' : 'לא הוחזר, נסו שוב'); refresh(); });
        });
        undoEl.appendChild(u);
      }
      document.body.appendChild(undoEl);
      var el0 = undoEl; undoT = setTimeout(function () { el0.remove(); if (undoEl === el0) undoEl = null; }, 8000);
    }
    function closeMany(ids, btn) {
      if (!ids.length) return;
      btn.disabled = true; btn.textContent = 'סוגר…';
      api({ action: 'status-many', moves: ids.map(function (id) { return { id: id, to: 'closed' }; }) }).then(function (r) {
        cacheDrop();
        if (!r || !r.ok) { btn.disabled = false; btn.textContent = 'לא נסגר, נסו שוב'; return; }
        var done = r.done || [];
        S.items.forEach(function (it) { done.forEach(function (d) { if (d.id === it.id) it.status = 'closed'; }); });
        S.sel = null; render();
        var fail = (r.failed || []).length;
        undoToast(done.length + ' נסגרו' + (fail ? ' · ' + fail + ' בלי הרשאה' : ''), done.map(function (d) { return { id: d.id, to: d.from, undo: true }; }));
        refresh();
      });
    }
    function archMany(ids, on, btn) {
      if (!ids.length) return;
      btn.disabled = true;
      api({ action: 'archive', ids: ids, on: !!on }).then(function (r) {
        cacheDrop();
        if (!r || !r.ok) { btn.disabled = false; btn.textContent = 'לא עודכן, נסו שוב'; return; }
        var done = r.done || [];
        S.items.forEach(function (it) { if (done.indexOf(it.id) > -1) it.arch = on ? 1 : 0; });
        S.sel = null; render();
        undoToast(done.length + (on ? ' עברו לארכיון' : ' חזרו מהארכיון'));
        refresh();
      });
    }
    function openItem(id) {
      S.view = 'detail'; S.openId = id; if (!isSplit() || !S.item) S.item = null; render();
      Promise.all([api({ op: 'get', id: id }), recWait()]).then(function (a) {
        var j = a[0];
        if (!j || !j.ok) { S.view = 'list'; render(); return; }
        if (S.openId !== id) return;   /* another task was chosen meanwhile */
        S.item = j.item; render();
      });
    }
    function renderDetail() {
      var it = S.item, d = el('div', 'tp-d');
      /* 15/12 Richard: one bar of icons on top (the main move, then "⋯" for the rest), the title is the biggest thing on the screen */
      var IC_BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
      var IC_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      var IC_MORE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>';
      var IC_TAKE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>';
      var IC_UNDO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14l-5-5 5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>';
      var IC_AI = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"/></svg>';
      var MV_IC = { in_progress: IC_TAKE, done: IC_OK, closed: IC_X, open: IC_UNDO };
      var bar = el('div', 'tp-dbar');
      var back = el('button', 'tp-btn tp-ib'); back.type = 'button'; back.innerHTML = isSplit() ? IC_X : IC_BACK; back.title = isSplit() ? 'סגירת המשימה' : 'חזרה לרשימה'; back.setAttribute('aria-label', back.title);
      back.addEventListener('click', function () { S.view = 'list'; S.item = null; S.openId = ''; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} render(); });
      var sd = el('span', 'tp-dst'); var dot = el('i', 'tp-sd s-' + it.status); sd.appendChild(dot); sd.appendChild(document.createTextNode(S.sh[it.status] || it.status));
      bar.appendChild(back); bar.appendChild(sd);
      var mv = moves(it), main = mv.filter(function (m) { return m[0] === 'done'; })[0] || (it.status === 'done' ? mv.filter(function (m) { return m[0] === 'closed'; })[0] : null) || mv[0] || null;
      var doMove = function (m, b) { if (cmp.busy()) { msg.textContent = 'רגע, הקבצים עוד עולים.'; return; } send({ action: 'status', id: it.id, to: m[0], text: ta.value.trim(), files: cmp.keys() }, b); };
      if (main) { var mb = el('button', 'tp-btn tp-pri tp-ib'); mb.type = 'button'; mb.innerHTML = MV_IC[main[0]] || IC_OK; mb.title = main[1]; mb.setAttribute('aria-label', main[1]); mb.addEventListener('click', function () { doMove(main, mb); }); bar.appendChild(mb); }
      var more = el('button', 'tp-btn tp-ib'); more.type = 'button'; more.innerHTML = IC_MORE; more.title = 'עוד פעולות'; more.setAttribute('aria-label', 'עוד פעולות'); more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
      var menu = el('div', 'tp-menu'); menu.hidden = true; menu.setAttribute('role', 'menu');
      var mi = function (icon, label, fn) { var b = el('button', 'tp-mi'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.innerHTML = icon; b.appendChild(el('span', '', label)); b.addEventListener('click', function () { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); fn(b); }); menu.appendChild(b); return b; };
      mv.forEach(function (m) { if (m !== main) mi(MV_IC[m[0]] || IC_OK, m[1], function (b) { doMove(m, b); }); });
      /* 26/11 Richard: send the whole task to the Claude chat (and copy it, to paste anywhere) */
      mi(IC_AI, 'לעבוד על זה ב-Claude', function () {
        msg.textContent = 'שולח ל-Claude…';
        api({ action: 'to-claude', id: it.id }).then(function (r) {
          if (r && r.brief) { try { navigator.clipboard.writeText(r.brief); } catch (e) {} msg.textContent = 'נשלח ל-Claude (והועתק)'; }
          else msg.textContent = 'לא נשלח ל-Claude, נסו שוב';
        }).catch(function () { msg.textContent = 'לא נשלח ל-Claude, נסו שוב'; });
      });
      more.addEventListener('click', function (e) { e.stopPropagation(); menu.hidden = !menu.hidden; more.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true'); });
      d.addEventListener('click', function (e) { if (!menu.hidden && !menu.contains(e.target)) { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); } });
      var mw = el('span', 'tp-mw'); mw.appendChild(more); mw.appendChild(menu); bar.appendChild(mw);
      d.appendChild(bar);
      d.appendChild(el('h3', '', it.title));
      var who = el('div', 'tp-m tp-dm');
      [it.opener, it.assignee].forEach(function (em, i) { if (i) who.appendChild(document.createTextNode(' ← ')); var f = faceOf(em); if (f) who.appendChild(f); who.appendChild(document.createTextNode(nameOf(em))); });
      who.appendChild(document.createTextNode(' · ' + when(it.created_at)));
      if (it.type !== 'request') who.appendChild(el('span', 'tp-chip', S.types[it.type] || it.type));
      if (it.source === 'whatsapp') who.appendChild(el('span', 'tp-chip', 'מהוואטסאפ'));
      d.appendChild(who);
      /* 16/12: the urgency. Whoever opened the task or holds it changes it here; anyone else sees the label. */
      var meE = S.me && S.me.email, mayUrg = !it.readonly && it.status !== 'closed' && (it.opener === meE || it.assignee === meE);
      if (mayUrg) {
        var ur = el('label', 'tp-durg'); ur.appendChild(el('span', '', 'דחיפות'));
        var us = urgSelect(it.urgency, 'שינוי דחיפות'); ur.appendChild(urgMark(it.urgency)); ur.appendChild(us);
        us.addEventListener('change', function () {
          if (S.busy) { us.value = urgOf(it.urgency); return; } S.busy = true; us.disabled = true;
          api({ action: 'urgency', id: it.id, urgency: us.value }).then(function (j) {
            S.busy = false; us.disabled = false;
            if (!j || !j.ok) { us.value = urgOf(it.urgency); msg.textContent = 'הדחיפות לא נשמרה, נסו שוב.'; return; }
            take(j); S.item = j.item; render();
          });
        });
        d.appendChild(ur);
      } else { var uc2 = urgChip(it.urgency); if (uc2) { var uw = el('div', 'tp-durg'); uw.appendChild(el('span', '', 'דחיפות')); uw.appendChild(urgMark(it.urgency)); uw.appendChild(uc2); d.appendChild(uw); } }
      if (it.event && it.event.name) { var evl = el('div', 'tp-m tp-i tp-cl'); evl.innerHTML = IC_USER; evl.appendChild(document.createTextNode(it.event.name + (it.event.date ? ' · ' + it.event.date : ''))); d.appendChild(evl); }
      if (it.text || (it.files || []).length) { var op = richText('tp-text', it.text); if ((it.files || []).length) op.appendChild(filesBox(it.files)); d.appendChild(op); }
      (it.comments || []).forEach(function (c) {
        var w = el('div', 'tp-c'), hm = el('div', 'tp-m', nameOf(c.by) + ' · ' + when(c.at)), fa = faceOf(c.by); if (fa) hm.insertBefore(fa, hm.firstChild); w.appendChild(hm);
        if (c.text) w.appendChild(richText('tp-cp', c.text));
        if (c.files && c.files.length) w.appendChild(filesBox(c.files));
        d.appendChild(w);
      });
      (it.history || []).slice(1).forEach(function (h) { d.appendChild(el('div', 'tp-m', '· ' + nameOf(h.by) + (h.file ? ' · ' + (h.note || 'קובץ נמחק') : h.urg ? ' · ' + (h.note || 'דחיפות') : ' העביר/ה ל' + (S.sh[h.to] || h.to)) + ' · ' + when(h.at))); });
      var ta = el('textarea'); ta.placeholder = 'תגובה…'; ta.setAttribute('aria-label', 'תגובה'); ta.style.marginTop = '.7rem'; d.appendChild(ta);
      var cmp = composer(it.id, ta, true); d.appendChild(cmp.el);
      var msg = el('div', 'tp-msg'); d.appendChild(msg);
      if (S.flash) { msg.textContent = S.flash; S.flash = ''; }
      var IC_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12l18-8-6 16-3-7z"/><path d="M12 13l4-4"/></svg>';
      var IC_CLIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7-7l8.5-8.5a3.4 3.4 0 0 1 4.8 4.8l-8.4 8.4a1.8 1.8 0 0 1-2.5-2.5l7.6-7.6"/></svg>';
      var sb = el('button', 'tp-btn tp-pri tp-ib'); sb.type = 'button'; sb.innerHTML = IC_SEND; sb.title = 'שליחת תגובה'; sb.setAttribute('aria-label', 'שליחת תגובה');
      var arow = cmp.el.querySelector('.tp-attrow'), pk = arow && arow.querySelector('.tp-btn'), hint = arow && arow.querySelector('span.tp-m');
      if (pk) { pk.className = 'tp-btn tp-ib'; pk.innerHTML = IC_CLIP; pk.title = 'צירוף קובץ (אפשר גם לגרור או להדביק צילום מסך)'; pk.setAttribute('aria-label', 'צירוף קובץ'); }
      if (hint) hint.remove();
      cmp.onchange(function () { sb.title = cmp.busy() ? 'מעלה קבצים…' : 'שליחת תגובה'; sb.classList.toggle('tp-wait', cmp.busy()); });
      sb.addEventListener('click', function () {
        if (cmp.busy()) { msg.textContent = 'רגע, הקבצים עוד עולים.'; return; }
        var keys = cmp.keys();
        if (!ta.value.trim() && !keys.length) { ta.focus(); return; }
        send({ action: 'comment', id: it.id, text: ta.value.trim(), files: keys }, sb);
      });
      if (arow) { arow.classList.add('tp-crow'); arow.appendChild(sb); } else d.appendChild(sb);
      body.appendChild(d);
      function send(req, btn) {
        if (S.busy) return; S.busy = true; btn.disabled = true; msg.textContent = '';
        api(req).then(function (j) {
          S.busy = false; btn.disabled = false;
          if (!j || !j.ok) { msg.textContent = j && j.error === 'opener-only' ? 'רק מי שפתח/ה את המשימה סוגר/ת אותה.' : (j && ERRS[j.error]) || 'לא נשמר, נסו שוב.'; return; }
          take(j); S.item = j.item; render();
        });
      }
    }
    function renderNew() {
      var f = el('div', 'tp-f'), pick = { type: 'issue', event: null };
      f.appendChild(el('label', '', 'סוג'));
      var seg = el('div', 'tp-seg');
      [['issue', 'באג / תקלה'], ['request', 'בקשת לקוח']].forEach(function (t) {
        var b = el('button', 'tp-btn', t[1]); b.type = 'button'; b.setAttribute('aria-pressed', t[0] === pick.type ? 'true' : 'false');
        b.addEventListener('click', function () { pick.type = t[0]; [].forEach.call(seg.children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); });
        seg.appendChild(b);
      });
      f.appendChild(seg);
      f.appendChild(el('label', '', 'לקוח / אירוע (לא חובה)'));
      var evIn = el('input'); evIn.setAttribute('list', 'tp-evs'); evIn.placeholder = 'הקלדת שם…'; evIn.setAttribute('aria-label', 'לקוח או אירוע');
      var dl = el('datalist'); dl.id = 'tp-evs'; f.appendChild(evIn); f.appendChild(dl);
      var fillEv = function () { dl.textContent = ''; (S.events || []).forEach(function (e) { var o = el('option'); o.value = e.name + (e.date ? ' · ' + e.date : ''); dl.appendChild(o); }); };
      if (S.events) fillEv(); else api({ op: 'events' }).then(function (j) { S.events = (j && j.events) || []; fillEv(); });
      f.appendChild(el('label', '', 'כותרת'));
      var ti = el('input'); ti.maxLength = 120; ti.setAttribute('aria-label', 'כותרת'); f.appendChild(ti);
      f.appendChild(el('label', '', 'פירוט'));
      var tx = el('textarea'); tx.setAttribute('aria-label', 'פירוט'); f.appendChild(tx);
      var cmpN = composer('', tx, false); f.appendChild(cmpN.el);
      f.appendChild(el('label', '', 'למי'));
      var as = el('select'); as.setAttribute('aria-label', 'אחראי/ת');
      S.team.forEach(function (t) { var o = el('option', '', t.name + (t.email === S.me.email ? ' (אני)' : '')); o.value = t.email; as.appendChild(o); });
      var others = S.team.filter(function (t) { return t.email !== S.me.email; }), other = others.filter(function (t) { return (t.roles || []).indexOf('dev') > -1; })[0] || others[0]; if (other) as.value = other.email;   /* a bug goes to the developer by default */
      f.appendChild(as);
      f.appendChild(el('label', '', 'דחיפות'));
      var ug = urgSelect('none', 'דחיפות'); f.appendChild(ug);
      var msg = el('div', 'tp-msg'); f.appendChild(msg);
      var acts = el('div', 'tp-acts');
      var ok = el('button', 'tp-btn tp-pri', 'פתיחת משימה'); ok.type = 'button';
      var cancel = el('button', 'tp-btn', 'ביטול'); cancel.type = 'button'; cancel.addEventListener('click', function () { S.view = 'list'; render(); });
      ok.addEventListener('click', function () {
        if (ti.value.trim().length < 2) { msg.textContent = 'חסרה כותרת.'; ti.focus(); return; }
        var v = evIn.value.trim(), ev = null;
        (S.events || []).forEach(function (e) { if (!ev && v && (e.name + (e.date ? ' · ' + e.date : '')) === v) ev = e; });
        if (!ev && v) ev = { t8: '', name: v.slice(0, 80), date: '' };
        if (S.busy) return; S.busy = true; ok.disabled = true;
        api({ action: 'create', type: pick.type, title: ti.value.trim(), text: tx.value.trim(), assignee: as.value, event: ev, urgency: ug.value }).then(function (j) {
          if (!j || !j.ok) { S.busy = false; ok.disabled = false; msg.textContent = 'לא נשמר, נסו שוב.'; return; }
          take(j); S.tab = 'opened'; S.item = j.item;
          var finish = function () { S.busy = false; ok.disabled = false; S.view = 'detail'; render(); };
          if (!cmpN.count()) return finish();
          /* the item exists now: upload against it, then ONE write attaches what arrived */
          S.busy = true; ok.disabled = true; msg.textContent = 'המשימה נפתחה, מעלה קבצים…';
          cmpN.uploadTo(j.item.id).then(function () {
            var keys = cmpN.keys(), bad = cmpN.failed();
            if (bad) S.flash = bad === 1 ? 'קובץ אחד לא עלה — אפשר לצרף אותו שוב בתגובה.' : bad + ' קבצים לא עלו — אפשר לצרף אותם שוב בתגובה.';
            if (!keys.length) return finish();
            return api({ action: 'attach', id: j.item.id, files: keys }).then(function (a) {
              if (a && a.ok) { take(a); S.item = a.item; } else S.flash = 'הקבצים עלו אבל לא צורפו — נסו לצרף אותם בתגובה.';
              finish();
            });
          });
        });
      });
      acts.appendChild(ok); acts.appendChild(cancel); f.appendChild(acts);
      body.appendChild(f); ti.focus();
    }
    /* ── 3. files (26/11): attach (📎 / drag / paste), upload, show in place ──
       Upload: POST /api/team-upload?id&name (raw bytes, the session in a header) → a key; the key is
       attached by ONE /api/team write (comment {files} or attach). Read: GET /api/team-file?k= with the
       session in a header → a blob: URL, so no key or session ever sits in a link. */
    var FT = { jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', gif: 'image', heic: 'image', heif: 'image',
      mp3: 'audio', m4a: 'audio', wav: 'audio', ogg: 'audio', oga: 'audio', opus: 'audio', webm: 'video', mp4: 'video', m4v: 'video', mov: 'video',
      pdf: 'pdf', csv: 'csv', xlsx: 'excel', xls: 'excel', docx: 'doc', doc: 'doc', txt: 'text', zip: 'zip' };
    var MAXB = 25 * 1024 * 1024;
    var SHEETJS = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';   /* the same file guestlist.js uses */
    var ERRS = { 'too-big': 'הקובץ גדול מדי — עד 25MB לקובץ.', 'bad-type': 'סוג קובץ שלא נתמך.', 'empty': 'הקובץ ריק.', 'not-yours': 'אין הרשאה.', 'too-many': 'עד 10 קבצים בהודעה.', 'bad-file': 'אחד הקבצים לא נמצא, צרפו אותו שוב.', 'no-file': 'הקובץ כבר נמחק.' };
    var blobs = {};   /* key → Promise<{url, blob}> */
    var recIds = {}, recN = 0;
    function extOf(n) { var m = /\.([A-Za-z0-9]{1,5})$/.exec(String(n || '')); return m ? m[1].toLowerCase() : ''; }
    function kindOf(n, t) { var e = extOf(n); if (e === 'webm' && /^audio/.test(t || '')) return 'audio'; return FT[e] || ''; }
    function size(b) { b = Number(b) || 0; return b >= 1048576 ? (b / 1048576).toFixed(1) + 'MB' : b >= 1024 ? Math.round(b / 1024) + 'KB' : b + 'B'; }
    function fileBlob(key) {
      if (!blobs[key]) blobs[key] = fetch(API + '/api/team-file?k=' + encodeURIComponent(key), { headers: { 'x-ishur-session': k } })
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
        .then(function (b) { return { url: URL.createObjectURL(b), blob: b }; })
        .catch(function (e) { delete blobs[key]; throw e; });
      return blobs[key];
    }
    function download(f, btn) {
      if (btn) btn.disabled = true;
      fileBlob(f.key).then(function (x) { var a = el('a'); a.href = x.url; a.download = f.name || 'file'; document.body.appendChild(a); a.click(); a.remove(); })
        .catch(function () { if (btn) btn.textContent = 'לא זמין'; })
        .then(function () { if (btn) btn.disabled = false; });
    }
    /* our audio player (assets/rec-player.js): loaded once; a thread waits for it at most 1.5s, else the browser's own player */
    function ensureRec() {
      if (ensureRec.p) return ensureRec.p;
      ensureRec.p = new Promise(function (ok) {
        if (window.IshurRec) return ok();
        var src = (document.querySelector('script[data-teampanel]') || {}).src || '/assets/teampanel.js';
        var s = el('script'); s.src = src.replace(/teampanel\.js.*$/, 'rec-player.js?v=2'); s.async = true; s.onload = s.onerror = function () { ok(); }; document.head.appendChild(s);
      });
      return ensureRec.p;
    }
    function recWait() { return Promise.race([ensureRec(), new Promise(function (ok) { setTimeout(ok, 1500); })]); }
    function recReady() { return window.IshurRec && window.IshurRec.addLoader; }
    function loadSheetJs() {
      if (window.XLSX) return Promise.resolve(window.XLSX);
      if (loadSheetJs.p) return loadSheetJs.p;
      loadSheetJs.p = new Promise(function (ok, no) { var s = el('script'); s.src = SHEETJS; s.async = true; s.onload = function () { window.XLSX ? ok(window.XLSX) : no(); }; s.onerror = function () { loadSheetJs.p = null; no(); }; document.head.appendChild(s); });
      return loadSheetJs.p;
    }
    /* CSV: UTF-8, else Windows-1255 (Hebrew Excel); the delimiter is guessed from the first line */
    function parseCsv(buf, max) {
      var t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { try { t = new TextDecoder('windows-1255').decode(buf); } catch (e2) { t = new TextDecoder().decode(buf); } }
      t = t.replace(/^﻿/, '');
      var first = t.split('\n')[0], d = [',', ';', '\t'].sort(function (a, b) { return first.split(b).length - first.split(a).length; })[0];
      var rows = [], row = [], cell = '', q = false, i = 0;
      for (; i < t.length && rows.length < max; i++) {
        var c = t[i];
        if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
        else if (c === '"') q = true;
        else if (c === d) { row.push(cell); cell = ''; }
        else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
        else cell += c;
      }
      if ((cell || row.length) && rows.length < max) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
      return rows;
    }
    function table(rows, note) {
      var w = el('div', 'tp-tbl'), tb = el('table'), cols = 0;
      rows.forEach(function (r) { cols = Math.max(cols, r.length); });
      cols = Math.min(cols, 30);
      rows.forEach(function (r, ri) {
        var tr = el('tr');
        for (var ci = 0; ci < cols; ci++) tr.appendChild(el(ri ? 'td' : 'th', '', r[ci] == null ? '' : String(r[ci]).slice(0, 200)));
        tb.appendChild(tr);
      });
      w.appendChild(tb);
      var out = el('div'); out.appendChild(w); if (note) out.appendChild(el('div', 'tp-m', note)); return out;
    }
    function preview(f, box) {
      box.textContent = ''; box.appendChild(el('div', 'tp-m', 'טוען תצוגה…'));
      var fail = function () { box.textContent = ''; box.appendChild(el('div', 'tp-m', 'אין תצוגה לקובץ הזה — אפשר להוריד אותו.')); };
      fileBlob(f.key).then(function (x) {
        if (f.kind === 'csv' || f.kind === 'text') return x.blob.arrayBuffer().then(function (buf) {
          box.textContent = '';
          if (f.kind === 'text') { var t = new TextDecoder().decode(buf.slice(0, 4000)); box.appendChild(el('pre', 'tp-pre', t + (buf.byteLength > 4000 ? '\n…' : ''))); return; }
          var rows = parseCsv(buf, 51); box.appendChild(table(rows, rows.length > 50 ? 'מוצגות 50 השורות הראשונות' : ''));
        });
        if (f.kind === 'excel') return Promise.all([x.blob.arrayBuffer(), loadSheetJs()]).then(function (a) {
          var wb = a[1].read(new Uint8Array(a[0]), { type: 'array', sheetRows: 51 });
          var name = wb.SheetNames[0], rows = a[1].utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
          box.textContent = '';
          box.appendChild(table(rows.slice(0, 51), [wb.SheetNames.length > 1 ? 'גיליון "' + name + '" (1 מתוך ' + wb.SheetNames.length + ')' : '', rows.length > 50 ? 'מוצגות 50 השורות הראשונות' : ''].filter(Boolean).join(' · ')));
        });
        if (f.kind === 'pdf') {
          box.textContent = '';
          var fr = el('iframe', 'tp-pdf'); fr.src = x.url; fr.title = f.name; box.appendChild(fr);
          var a = el('a', 'tp-m', 'פתיחה בחלון חדש'); a.href = x.url; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a);
          return;
        }
        if (f.kind === 'video') {
          box.textContent = '';
          var v = el('video', 'tp-vid'); v.controls = true; v.playsInline = true; v.preload = 'metadata'; v.src = x.url;
          v.addEventListener('error', fail); box.appendChild(v); return;
        }
      }).catch(fail);
    }
    var LBL = { image: 'IMG', audio: 'AUDIO', video: 'VIDEO', pdf: 'PDF', csv: 'CSV', excel: 'XLS', doc: 'DOC', text: 'TXT', zip: 'ZIP' };
    function canDelete(f) { return S.me && (f.by === S.me.email || (S.me.roles || []).indexOf('admin') > -1); }
    function fileCard(f, onDel) {
      var c = el('div', 'tp-file'), top = el('div', 'tp-fh');
      top.appendChild(el('span', 'tp-ext', (extOf(f.name) || LBL[f.kind] || 'FILE').toUpperCase().slice(0, 4)));
      var nm = el('span', 'tp-fn'); nm.appendChild(el('b', '', f.name)); nm.appendChild(el('span', 'tp-m', size(f.size) + (f.by && S.me && f.by !== S.me.email ? ' · ' + nameOf(f.by) : ''))); top.appendChild(nm);
      var box = el('div', 'tp-pv');
      var big = f.size > 3 * 1048576;
      if (f.kind === 'pdf' || f.kind === 'video' || ((f.kind === 'csv' || f.kind === 'excel' || f.kind === 'text') && big)) {
        var pb = el('button', 'tp-btn tp-sm', f.kind === 'video' ? 'הצגה' : 'תצוגה'); pb.type = 'button';
        pb.addEventListener('click', function () { if (box.childNodes.length) { box.textContent = ''; pb.textContent = f.kind === 'video' ? 'הצגה' : 'תצוגה'; return; } pb.textContent = 'הסתרה'; preview(f, box); });
        top.appendChild(pb);
      }
      var db = el('button', 'tp-btn tp-sm', 'הורדה'); db.type = 'button'; db.setAttribute('aria-label', 'הורדת ' + f.name); db.addEventListener('click', function () { download(f, db); }); top.appendChild(db);
      if (onDel) top.appendChild(onDel);
      c.appendChild(top);
      if (f.kind === 'audio') {
        var ab = el('div');
        if (regRec()) { var id = 'tfile' + (++recN); recIds[id] = f.key; ab.innerHTML = window.IshurRec.html({ id: id, name: f.name, via: 'team' }); }
        else {   /* a page that loaded an older rec-player: the browser's player, fetched on the first press */
          var pb2 = el('button', 'tp-btn tp-sm', 'ניגון'); pb2.type = 'button';
          pb2.addEventListener('click', function () { pb2.disabled = true; fileBlob(f.key).then(function (x) { var au = el('audio', 'tp-aud'); au.controls = true; au.src = x.url; pb2.replaceWith(au); au.play().catch(function () {}); }).catch(function () { pb2.textContent = 'לא זמין'; }); });
          ab.appendChild(pb2);
        }
        c.appendChild(ab);
      }
      if ((f.kind === 'csv' || f.kind === 'excel' || f.kind === 'text') && !big) preview(f, box);
      c.appendChild(box);
      return c;
    }
    function delBtn(f) {
      if (!canDelete(f) || !S.item) return null;
      var b = el('button', 'tp-btn tp-sm tp-del', 'מחיקה'); b.type = 'button'; b.setAttribute('aria-label', 'מחיקת ' + f.name);
      var armed = 0;
      b.addEventListener('click', function () {
        if (!armed) { armed = setTimeout(function () { armed = 0; b.textContent = 'מחיקה'; }, 4000); b.textContent = 'בטוח? למחוק'; return; }
        clearTimeout(armed); b.disabled = true;
        api({ action: 'file-delete', id: S.item.id, key: f.key }).then(function (j) {
          if (!j || !j.ok) { b.disabled = false; b.textContent = ERRS[j && j.error] || 'לא נמחק'; return; }
          take(j); S.item = j.item; render();
        });
      });
      return b;
    }
    /* the attachments of one message: images as a strip of thumbnails (→ lightbox), the rest as cards */
    function filesBox(files) {
      var w = el('div', 'tp-files'), imgs = [], strip = el('div', 'tp-thumbs');
      (files || []).forEach(function (f) {
        if (f.deleted) { w.appendChild(el('div', 'tp-m tp-gone', 'הקובץ "' + f.name + '" נמחק' + (f.del_by ? ' ע"י ' + nameOf(f.del_by) : ''))); return; }
        if (f.kind === 'image') {
          var i = imgs.length; imgs.push({ f: f });
          var t = el('button', 'tp-thumb'); t.type = 'button'; t.setAttribute('aria-label', 'הגדלת ' + f.name);
          var im = el('img'); im.alt = f.name; t.appendChild(im);
          fileBlob(f.key).then(function (x) { im.src = x.url; imgs[i].url = x.url; }).catch(function () { t.replaceWith(fileCard(f, delBtn(f))); });
          im.addEventListener('error', function () { imgs[i].bad = true; if (t.parentNode) t.replaceWith(fileCard(f, delBtn(f))); });   /* HEIC where the browser cannot draw it */
          t.addEventListener('click', function () { lightbox(imgs.filter(function (x) { return !x.bad; }), imgs[i]); });
          strip.appendChild(t);
          return;
        }
        w.appendChild(fileCard(f, delBtn(f)));
      });
      if (strip.childNodes.length) w.insertBefore(strip, w.firstChild);
      return w;
    }
    function lightbox(list, cur) {
      var idx = Math.max(0, list.indexOf(cur));
      var o = el('div', 'tp-lb'); o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true'); o.setAttribute('aria-label', 'תמונה');
      var img = el('img'), bar = el('div', 'tp-lb-bar'), cap = el('span', 'tp-lb-cap');
      var x = el('button', 'tp-btn', 'סגירה'), dl = el('button', 'tp-btn', 'הורדה'), pv = el('button', 'tp-btn', '→'), nx = el('button', 'tp-btn', '←');
      [x, dl, pv, nx].forEach(function (b) { b.type = 'button'; });
      pv.setAttribute('aria-label', 'הקודמת'); nx.setAttribute('aria-label', 'הבאה');
      function show() { var c = list[idx]; img.src = c.url || ''; img.alt = c.f ? c.f.name : ''; cap.textContent = (c.f ? c.f.name : c.url) + (list.length > 1 ? ' · ' + (idx + 1) + '/' + list.length : ''); pv.hidden = nx.hidden = list.length < 2; dl.hidden = !c.f; }
      function close() { document.removeEventListener('keydown', key, true); o.remove(); }
      function key(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'ArrowLeft' && list.length > 1) { idx = (idx + 1) % list.length; show(); } else if (e.key === 'ArrowRight' && list.length > 1) { idx = (idx - 1 + list.length) % list.length; show(); } }
      x.addEventListener('click', close); dl.addEventListener('click', function () { if (list[idx].f) download(list[idx].f, dl); });
      pv.addEventListener('click', function () { idx = (idx - 1 + list.length) % list.length; show(); }); nx.addEventListener('click', function () { idx = (idx + 1) % list.length; show(); });
      o.addEventListener('click', function (e) { if (e.target === o) close(); });
      bar.appendChild(cap); bar.appendChild(pv); bar.appendChild(nx); bar.appendChild(dl); bar.appendChild(x);
      o.appendChild(img); o.appendChild(bar); document.body.appendChild(o);
      document.addEventListener('keydown', key, true); show(); x.focus();
    }
    /* text with its links made clickable; a link to an image or a sound file is previewed under the text */
    var URL_RE = /https?:\/\/[^\s<>"']+/g;
    function richText(cls, text) {
      var box = el('div', cls), p = el('div', 'tp-tx'), last = 0, m, pre = [];
      text = String(text || ''); URL_RE.lastIndex = 0;
      while ((m = URL_RE.exec(text))) {
        var u = m[0].replace(/[).,;:!?־]+$/, '');
        if (m.index > last) p.appendChild(document.createTextNode(text.slice(last, m.index)));
        var a = el('a', '', u); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.appendChild(a);
        last = m.index + u.length; URL_RE.lastIndex = last;
        if (/^https:/.test(u)) pre.push(u);
      }
      if (last < text.length) p.appendChild(document.createTextNode(text.slice(last)));
      box.appendChild(p);
      var pics = [];
      pre.slice(0, 4).forEach(function (u) {
        var path = u.split(/[?#]/)[0];
        if (/\.(png|jpe?g|gif|webp)$/i.test(path)) {
          var c = { url: u }; pics.push(c);
          var t = el('button', 'tp-thumb'); t.type = 'button'; t.setAttribute('aria-label', 'הגדלת התמונה');
          var im = el('img'); im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; im.src = u; im.addEventListener('error', function () { t.remove(); });
          t.appendChild(im); t.addEventListener('click', function () { lightbox(pics, c); }); box.appendChild(t);
        } else if (/\.(mp3|m4a|wav|ogg|oga|opus)$/i.test(path)) {
          var au = el('audio', 'tp-aud'); au.controls = true; au.preload = 'none'; au.src = u; box.appendChild(au);
        }
      });
      return box;
    }
    /* the attach row: 📎, drag-and-drop, paste. immediate=true uploads as soon as a file is added (the item exists). */
    function composer(itemId, ta, immediate) {
      var st = { id: itemId, list: [] }, root = el('div', 'tp-att');
      var row = el('div', 'tp-attrow');
      var pick = el('button', 'tp-btn tp-sm', '📎 צירוף קובץ'); pick.type = 'button';
      var inp = el('input'); inp.type = 'file'; inp.multiple = true; inp.hidden = true;
      inp.accept = Object.keys(FT).map(function (e) { return '.' + e; }).join(',') + ',image/*,audio/*,video/*';
      pick.addEventListener('click', function () { inp.click(); });
      inp.addEventListener('change', function () { add([].slice.call(inp.files || [])); inp.value = ''; });
      row.appendChild(pick); row.appendChild(el('span', 'tp-m', 'אפשר גם לגרור לכאן או להדביק צילום מסך')); row.appendChild(inp);
      var chips = el('div', 'tp-chips');
      root.appendChild(row); root.appendChild(chips);
      [root, ta].forEach(function (z) {
        z.addEventListener('dragover', function (e) { if (e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], 'Files') > -1) { e.preventDefault(); root.classList.add('tp-drop'); } });
        z.addEventListener('dragleave', function () { root.classList.remove('tp-drop'); });
        z.addEventListener('drop', function (e) { if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return; e.preventDefault(); root.classList.remove('tp-drop'); add([].slice.call(e.dataTransfer.files)); });
      });
      ta.addEventListener('paste', function (e) {
        var fs = [].slice.call((e.clipboardData && e.clipboardData.files) || []);
        /* cells copied from Excel carry a picture of themselves too: text wins, only a bare image becomes a file */
        if (!fs.length || (e.clipboardData.getData && e.clipboardData.getData('text/plain'))) return;
        e.preventDefault();
        var d = new Date(), pad = function (n) { return ('0' + n).slice(-2); };
        add(fs.map(function (f, i) {
          if (!/^image\//.test(f.type) || (f.name && f.name !== 'image.png')) return f;
          var nm = 'צילום מסך ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + '-' + pad(d.getMinutes()) + (i ? '-' + i : '') + '.' + (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
          try { return new File([f], nm, { type: f.type }); } catch (x) { f.__name = nm; return f; }
        }));
      });
      function add(fs) {
        fs.forEach(function (f) {
          var name = f.__name || f.name || 'file', x = { file: f, name: name, kind: kindOf(name, f.type), state: 'wait', pct: 0, key: '', err: '' };
          if (st.list.filter(function (y) { return y.state !== 'err'; }).length >= 10) { x.state = 'err'; x.err = ERRS['too-many']; }
          else if (!x.kind) { x.state = 'err'; x.err = 'סוג קובץ שלא נתמך (' + (extOf(name) || 'ללא סיומת') + ').'; }
          else if (f.size > MAXB) { x.state = 'err'; x.err = 'גדול מדי (' + size(f.size) + ') — עד 25MB לקובץ.'; }
          else if (!f.size) { x.state = 'err'; x.err = ERRS.empty; }
          st.list.push(x);
        });
        paint(); if (immediate) pump();
      }
      function paint() {
        chips.textContent = '';
        st.list.forEach(function (x) {
          var c = el('div', 'tp-up' + (x.state === 'err' ? ' err' : ''));
          c.appendChild(el('span', 'tp-ext', (extOf(x.name) || '?').toUpperCase().slice(0, 4)));
          var n = el('span', 'tp-fn'); n.appendChild(el('b', '', x.name));
          n.appendChild(el('span', 'tp-m', x.state === 'err' ? x.err : x.state === 'up' ? 'מעלה… ' + x.pct + '%' : x.state === 'done' ? 'עלה · ' + size(x.file.size) : size(x.file.size)));
          c.appendChild(n);
          if (x.state === 'up') { var bar = el('span', 'tp-bar'); var fill = el('i'); fill.style.width = x.pct + '%'; bar.appendChild(fill); c.appendChild(bar); }
          var rm = el('button', 'tp-btn tp-x tp-sm', '×'); rm.type = 'button'; rm.setAttribute('aria-label', 'הסרת ' + x.name);
          rm.addEventListener('click', function () { if (x.xhr) x.xhr.abort(); st.list.splice(st.list.indexOf(x), 1); paint(); if (st.onchange) st.onchange(); });
          c.appendChild(rm); chips.appendChild(c);
        });
        if (st.onchange) st.onchange();
      }
      function up(x) {
        return new Promise(function (done) {
          x.state = 'up'; x.pct = 0; paint();
          var r = new XMLHttpRequest(); x.xhr = r;
          r.open('POST', API + '/api/team-upload?id=' + encodeURIComponent(st.id) + '&name=' + encodeURIComponent(x.name) + (x.file.type ? '&hint=' + encodeURIComponent(x.file.type.split('/')[0]) : ''));
          r.setRequestHeader('x-ishur-session', k); r.setRequestHeader('Content-Type', 'application/octet-stream');
          r.upload.onprogress = function (e) { if (e.lengthComputable) { x.pct = Math.round(e.loaded / e.total * 100); var m = chips.children[st.list.indexOf(x)]; var i = m && m.querySelector('.tp-bar i'); if (i) i.style.width = x.pct + '%'; var t = m && m.querySelector('.tp-fn .tp-m'); if (t) t.textContent = 'מעלה… ' + x.pct + '%'; } };
          r.onload = function () { var j = null; try { j = JSON.parse(r.responseText); } catch (e) {} if (j && j.ok && j.file) { x.state = 'done'; x.key = j.file.key; } else { x.state = 'err'; x.err = (j && (j.he || ERRS[j.error])) || 'לא עלה, נסו שוב.'; } x.xhr = null; paint(); done(); };
          r.onerror = r.onabort = function () { if (x.state === 'up') { x.state = 'err'; x.err = 'לא עלה, נסו שוב.'; } x.xhr = null; paint(); done(); };
          r.send(x.file);
        });
      }
      var running = 0;
      function pump() {
        return new Promise(function (all) {
          (function next() {
            var w = st.list.filter(function (x) { return x.state === 'wait'; });
            if (!w.length && !running) return all();
            while (running < 2 && w.length) { var x = w.shift(); running++; up(x).then(function () { running--; next(); }); }
          })();
        });
      }
      return {
        el: root,
        busy: function () { return st.list.some(function (x) { return x.state === 'up' || (immediate && x.state === 'wait'); }); },
        keys: function () { return st.list.filter(function (x) { return x.state === 'done'; }).map(function (x) { return x.key; }); },
        failed: function () { return st.list.filter(function (x) { return x.state === 'err'; }).length; },
        count: function () { return st.list.filter(function (x) { return x.state !== 'err'; }).length; },
        uploadTo: function (id) { st.id = id; return pump(); },
        onchange: function (fn) { st.onchange = fn; }
      };
    }
    function regRec() {
      if (!regRec.done && recReady()) { window.IshurRec.addLoader('team', function (id) { return fileBlob(recIds[id]).then(function (x) { return x.blob; }); }); window.IshurRec.bind(document); regRec.done = true; }
      return regRec.done;
    }
    /* a write answers with the item and the counts: merge it in, no re-list */
    function take(j) {
      if (j.counts) S.counts = j.counts;
      if (j.item) {
        var s = { id: j.item.id, type: j.item.type, title: j.item.title, opener: j.item.opener, assignee: j.item.assignee, status: j.item.status, arch: j.item.archived ? 1 : 0, ev: j.item.event ? j.item.event.name : '', n: (j.item.comments || []).length, updated_at: j.item.updated_at, source: j.item.source || '', urg: urgOf(j.item.urgency) };
        S.items = S.items.filter(function (r) { return r.id !== s.id; }).concat([s]);
      }
    }
    /* 13/12 Richard: "שלו סגרה משימות וזה לא נסגר אצלי מיידית". The list was asked once in 3 minutes, and a page opened within a minute
       of the last one waited the full 3 minutes. Now: every 12 s while the panel is open (45 s for the badge alone), and at once when
       the tab is looked at again. The screen is redrawn only when something changed, so typing, focus and scroll are not disturbed. */
    var lastSig = '', lastAsk = 0, askN = 0, shownN = 0, POLL_OPEN = 12000, POLL_BADGE = 45000;
    function refresh() {
      var w = writes, n = ++askN; lastAsk = Date.now();
      return api({ op: 'list', all: S.all }).then(function (j) {
        if (!j || !j.ok) return;
        if (w !== writes || n < shownN) return;   /* older than my own write, or than an answer already shown */
        var sig = JSON.stringify([j.items || [], j.counts || {}]);
        if (sig === lastSig) return;
        shownN = n; lastSig = sig;
        S.items = j.items || []; S.counts = j.counts || {};
        if ((S.view !== 'list' && !isSplit()) || !panel || panel.hidden) return badge();
        var a = document.activeElement, typing = a && body.contains(a) && a.tagName === 'INPUT' && a.type === 'text', top = body.scrollTop;
        if (isSplit() && a && body.contains(a) && /TEXTAREA|INPUT|SELECT/.test(a.tagName) && a.closest('.tp-colD')) return badge();   /* never redraw under a comment being written */
        if (typing) { S.addText = a.value; S.addFocus = true; }
        render(); body.scrollTop = top;
      });
    }
    function seen() { if (document.visibilityState === 'visible' && Date.now() - lastAsk > 2000) refresh(); }

    var started = false;
    function start(j) {
      S.me = j.me; S.team = j.team || []; S.items = j.items || []; S.counts = j.counts || {}; S.types = j.types || {}; S.sh = j.status_he || {}; S.uh = j.urgency_he || {};
      try { var adm = (j.me && j.me.roles || []).indexOf('admin') > -1; document.documentElement.classList.toggle('ibar-adm', adm); if (adm) localStorage.setItem('ishur_adm', '1'); else localStorage.removeItem('ishur_adm'); } catch (e) {}
      var sig = JSON.stringify([j.pages || [], j.page_of || {}, j.hide || []]);
      if (sig !== rolesSig) { roleNodes.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); }); roleNodes = []; rolesSig = sig; try { applyRoles(j); } catch (e) {} }
      if (started) {  if (S.view === 'list') render(); else badge(); return; }
      started = true;
      mount();
      
      if (S.tab === 'all') S.tab = 'assigned';
      tab.hidden = false; badge();
      var m = location.hash.match(/team=([A-Za-z0-9]+)/);
      if (m) { setOpen(true); openItem(m[1]); } else if (S.open || PAGE) setOpen(true);
      /* 16/12: a tap on the "משימה חדשה" alert takes an open page to #team=<id> (next/staff-sw.js) */
      try { window.addEventListener('hashchange', function () { var h = location.hash.match(/team=([A-Za-z0-9]+)/); if (h && h[1] !== S.openId) { setOpen(true); openItem(h[1]); } }); } catch (e) {}
      if (!lastAsk) lastAsk = Date.now();   /* a page drawn from the saved copy asks at its first poll, not while it loads */
      setInterval(function () { if (document.visibilityState === 'visible' && Date.now() - lastAsk >= (S.open ? POLL_OPEN : POLL_BADGE)) refresh(); }, 3000);
      try { document.addEventListener('visibilitychange', seen); window.addEventListener('focus', seen); } catch (e) {}
    }
    function boot() {
      var c = cacheGet();
      if (c) start(c.j);
      if (c && Date.now() - c.at < CK_FRESH) return;
      api({ op: 'me' }).then(function (j) {
        if (!j || !j.ok || !j.me) return;   /* no person → nothing hidden, no panel */
        cachePut(j); start(j);
      });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  } catch (e) {}
})();
