/* ishur.io · the calls log (Richard 02/11 F.4 + F.5; redesigned 28/11)
   28/11 Richard: "align it properly… קל יותר להאזין להקלטות, לראות תוצאה ולראות תמלול, כולל לראות על כל שורה כמה
   היא עלתה לנו בשקלים… למעלה סך דקות שיחה - היום - השבוע - החודש - בכל הזמנים… בקלות יותר להוריד את ההקלטות".
     · four tiles: call minutes, calls and ₪ for today / 7 days / this month / since the log began — counted by the
       Worker over ALL calls (POST /api/calls-totals, worker/calls-totals.js), not over what this page has loaded
     · one row per person (guest / lead / inbound call), aligned columns: name + phone · event · result · length ·
       ₪ · attempts · when · ▶. On a phone: name + event, the result, ▶.
     · a row opens in place (one at a time): our player (assets/rec-player.js), "הורדת הקלטה" with a file name of
       <event>-<name>-<date>, "העתק קישור" (a signed link that expires, POST /api/call-link), the transcript as
       bubbles, and Retell's own English summary under "סיכום (מקור)" — never in the list
   Data: POST /api/calls-log (worker/calls-log.js) — 100 calls per page with a cursor, filters applied on the server,
   header counts one day per request. Without that route: calls-log.fixture.json (scrubbed), filtered here.
   IshurCallsLog.mount(el, { api(path, body) → Promise<json|null>, raw(path, body) → Promise<Response>, adminKey, base,
                             preset, lean, alive, emptyText })
     · preset {q, event, from, to, kind, agent}: the filters the log opens with (event = an event name or the first 8 of its token)
     · lean: true — the same rows, player, download and link inside another screen (the client's "ניהול לקוח"): no totals,
       no filter bar, no queue, no per-day count; every page of the range is read on its own until the range ends */
(function () {
  'use strict';
  var CSS = '' +
    '.clx{--x-ok:var(--good,var(--ok,#2E7D5B));--x-bad:var(--warn,#A8402F);--x-gold:#7A5A12;--x-mute:var(--ink3,#7A847C);--x-rail:var(--rail,#F0EFE9);--x-bg:var(--bg,#FAF8F1);--x-card:var(--card,#fff);--x-line:var(--line,#E3E1D8);--x-ink:var(--ink,#1B2420);--x-ink2:var(--ink2,#4A554E);font-size:.86rem;color:var(--x-ink)}' +
    'html[data-theme=dark] .clx{--x-ok:#7BC9A4;--x-bad:#F08A8A;--x-gold:#E3AA4C;--x-rail:#232A25}' +
    '.clx *{box-sizing:border-box}' +
    '.clx.clx-lean .x-tot,.clx.clx-lean .x-src,.clx.clx-lean .x-kpis,.clx.clx-lean .x-bar{display:none}' +
    '.clx .ic{margin-inline-end:0}' +
    /* the four totals */
    '.clx .x-tot{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.6rem;margin:0 0 .6rem}' +
    '.clx .x-t{background:var(--x-card);border:1px solid var(--x-line);border-radius:8px;padding:.7rem .85rem;min-width:0}' +
    '.clx .x-t h3{margin:0;font:inherit;font-size:.74rem;font-weight:600;color:var(--x-mute);display:flex;justify-content:space-between;gap:.4rem}.clx .x-t h3 small{font-weight:400;font-size:.68rem;white-space:nowrap}' +
    '.clx .x-t b{display:block;font-size:1.5rem;line-height:1.25;font-variant-numeric:tabular-nums;margin:.15rem 0 .1rem;white-space:nowrap}.clx .x-t b i{font-style:normal;font-size:.8rem;font-weight:500;color:var(--x-mute);margin-inline-start:.25rem}' +
    '.clx .x-t p{margin:0;font-size:.76rem;color:var(--x-ink2);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.clx .x-src{margin:0 0 .6rem;font-size:.7rem;color:var(--x-mute)}' +
    /* the small facts (queue, range, dialling window) */
    '.clx .x-kpis{display:flex;flex-wrap:wrap;gap:.35rem;margin:0 0 .7rem}' +
    '.clx .x-kpi{display:inline-flex;align-items:baseline;gap:.35rem;background:var(--x-rail);border-radius:6px;padding:.22rem .55rem;font-size:.74rem;color:var(--x-ink2)}' +
    '.clx .x-kpi b{font-variant-numeric:tabular-nums;color:var(--x-ink)}.clx .x-kpi.bad b{color:var(--x-bad)}.clx .x-kpi.ok b{color:var(--x-ok)}' +
    /* the filters: pinned under the page bar */
    '.clx .x-bar{position:sticky;top:var(--clx-top,0px);z-index:5;background:var(--x-bg);padding:.5rem 0 .55rem;margin:0 0 .5rem;border-bottom:1px solid var(--x-line)}' +
    '.clx .x-head{display:flex;align-items:center;gap:.5rem;flex-wrap:wrap}.clx .x-head h2{margin:0;padding:0;border:0;font:inherit;font-size:1rem;font-weight:700;color:var(--x-ink)}.clx .x-head small{color:var(--x-mute);font-size:.74rem}' +
    '.clx .x-head .sp{flex:1 1 0}' +
    '.clx .x-f{display:flex;gap:.45rem;flex-wrap:wrap;align-items:center;margin-top:.5rem}' +
    '.clx .x-seg{display:inline-flex}' +
    /* the segmented filters (.ic-seg): controls.css draws the frame; it has no rule for a <button> segment, so the segment is drawn here in the .ic-seg span look */
    '.clx .x-seg button{font:inherit;font-size:.78rem;min-height:44px;padding:0 .7rem;border:none;border-radius:6px;background:transparent;color:var(--x-ink2);cursor:pointer}' +
    '.clx .x-seg button[aria-pressed=true]{background:var(--x-card);color:var(--green2,var(--x-ink));font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.12)}' +
    /* 29/11: the status filter is the design language's dropdown (assets/menu.js draws .im-btn); in the calls log it takes the default 44px trigger height (controls.css: default 44 / compact 36) like every control on this bar */
    'body .clx .im-btn{min-height:var(--ic-h,44px);font-size:.8rem}' +
    '.clx select,.clx input[type=date],.clx input[type=search]{font:inherit;font-size:.8rem;min-height:44px;padding:0 .6rem;border:1px solid var(--x-line);border-radius:8px;background:var(--x-card);color:var(--x-ink);min-width:0}' +
    '.clx input[type=search]{flex:1 1 11rem;max-width:22rem}.clx label.x-chk{font-size:.8rem}' +
    '.clx .x-row:focus-visible,.clx .x-seg button:focus-visible{outline:2px solid var(--gold-soft,#C7AE7A);outline-offset:1px}' +
    '.clx .x-ftg{display:none}' +
    '.clx .x-note{font-size:.74rem;color:var(--x-mute);background:var(--x-rail);border-radius:8px;padding:.45rem .7rem;margin:0 0 .6rem}' +
    /* the list: one grid, every row the same columns */
    '.clx .x-list{border:1px solid var(--x-line);border-radius:8px;background:var(--x-card)}' +
    '.clx .x-hd,.clx .x-row{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1.15fr) 8.6rem 4rem 4.6rem 5.4rem 6.4rem 5.9rem;column-gap:.7rem;align-items:center;padding:0 .8rem}' +
    '.clx .x-hd{font-size:.7rem;font-weight:600;color:var(--x-mute);min-height:34px;border-bottom:1px solid var(--x-line)}' +
    '.clx .x-row{min-height:56px;border-bottom:1px solid var(--x-line);cursor:pointer;background:transparent}' +
    '.clx .x-row:hover{background:var(--x-rail)}.clx .x-row[aria-expanded=true]{background:var(--x-rail)}' +
    '.clx #xB > :last-child{border-bottom:0}' +
    '.clx .x-row > div,.clx .x-hd > div{min-width:0}' +
    '.clx .c-who b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.clx .c-who small,.clx .c-ev small{display:block;color:var(--x-mute);font-size:.72rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.clx .c-who .ph{direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}' +
    '.clx .c-ev > span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.clx .c-num{font-variant-numeric:tabular-nums;white-space:nowrap;text-align:start}' +
    '.clx .c-num.none{color:var(--x-mute)}' +
    '.clx .c-when small{display:block;color:var(--x-mute);font-size:.7rem}' +
    '.clx .c-act{display:flex;justify-content:flex-end;gap:.15rem}' +
    '.clx .x-ico{flex:none}' +
    '.clx .x-ico .ic{width:20px;height:20px}.clx .x-ico.chev .ic{transition:transform .15s}.clx .x-row[aria-expanded=true] .x-ico.chev .ic{transform:rotate(180deg)}' +
    '@media (prefers-reduced-motion:reduce){.clx .x-ico.chev .ic{transition:none}}' +
    '.clx .pill{display:inline-block;max-width:100%;font-size:.74rem;font-weight:600;line-height:1.2;padding:.26rem .55rem;border-radius:6px;background:var(--x-rail);color:var(--x-ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:middle}' +
    '.clx .pill.ok{background:rgba(46,125,91,.14);color:var(--x-ok)}.clx .pill.bad{background:rgba(168,64,47,.13);color:var(--x-bad)}.clx .pill.gold{background:rgba(168,133,60,.18);color:var(--x-gold)}' +
    '.clx .pill.rev{background:transparent;box-shadow:inset 0 0 0 1px var(--x-bad);color:var(--x-bad)}' +
    '.clx .flag{display:inline-block;font-size:.66rem;font-weight:600;color:var(--x-bad);margin-inline-start:.3rem;vertical-align:middle}' +
    /* the open row */
    '.clx .x-exp{border-bottom:1px solid var(--x-line);padding:.8rem .8rem 1rem;background:var(--x-bg);cursor:default}' +
    '.clx .x-meta{display:flex;flex-wrap:wrap;gap:.3rem 1.1rem;margin:0 0 .7rem;font-size:.8rem}' +
    '.clx .x-meta > span{white-space:nowrap}.clx .x-meta > span > i{font-style:normal;color:var(--x-mute);margin-inline-end:.3rem}.clx .x-meta a{color:inherit}' +
    '.clx .x-calls{display:flex;flex-wrap:wrap;gap:.35rem;margin:0 0 .7rem}' +
    '.clx .x-calls button{font-variant-numeric:tabular-nums}' +
    '.clx .x-exp .recp{padding:.6rem .7rem;gap:.7rem;margin:0 0 .6rem;font-size:.86rem;border-radius:8px}' +
    '.clx .x-exp .recp button,.clx .x-exp .recp a{height:44px;min-width:44px}.clx .x-exp .recp .rp-play{width:48px}.clx .x-exp .recp .rp-play svg{width:18px;height:18px}' +
    '.clx .x-exp .recp input[type=range]{height:6px;min-height:0;padding:0;border:0}.clx .x-exp .recp .rp-dl{display:none}' +
    '.clx .x-acts{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:0 0 .9rem}.clx .x-acts small{color:var(--x-mute);font-size:.74rem}' +
    '.clx .x-sec{margin:.9rem 0 .35rem;font-size:.74rem;font-weight:600;color:var(--x-mute)}' +
    '.clx .x-res{margin:0 0 .2rem;font-size:.86rem}' +
    '.clx .x-chat{display:flex;flex-direction:column;gap:.4rem;max-height:26rem;overflow-y:auto;padding:.1rem}' +
    '.clx .bub{max-width:min(82%,38rem);padding:.45rem .7rem;border-radius:8px;font-size:.86rem;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid var(--x-line);background:var(--x-card)}' +
    '.clx .bub small{display:block;font-size:.66rem;color:var(--x-mute);font-weight:600}' +
    '.clx .bub.agent{align-self:flex-start;background:rgba(46,125,91,.1);border-color:transparent}.clx .bub.user{align-self:flex-end}' +
    '.clx .x-orig{margin:.2rem 0 0;font-size:.8rem;color:var(--x-ink2);line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext;text-align:start}' +
    '.clx .x-more{display:flex;gap:.6rem;align-items:center;justify-content:center;padding:.7rem 0;color:var(--x-mute);font-size:.76rem}' +
    '.clx .x-empty{color:var(--x-mute);text-align:center;padding:1.2rem 0}' +
    '.xsk{display:block;height:.85rem;border-radius:4px;background:linear-gradient(90deg,rgba(127,127,127,.12) 25%,rgba(127,127,127,.24) 37%,rgba(127,127,127,.12) 63%);background-size:400% 100%;animation:xsk 1.3s ease infinite}@keyframes xsk{0%{background-position:100% 50%}100%{background-position:0 50%}}@media (prefers-reduced-motion:reduce){.xsk{animation:none}}' +
    /* narrower desktops (the sidebar takes its share): the attempts column goes into the open row */
    '@media (max-width:1180px){.clx .x-hd,.clx .x-row{grid-template-columns:minmax(0,1.3fr) minmax(0,1.2fr) 6.4rem 3rem 3.9rem 5.8rem 5.6rem;column-gap:.6rem}.clx .c-try{display:none}}' +
    /* phones: a compact list — name + event, the result, ▶; a tap opens the row */
    '@media (max-width:768px){.clx .x-tot{grid-template-columns:repeat(2,minmax(0,1fr));gap:.45rem}.clx .x-t{padding:.55rem .65rem}.clx .x-t b{font-size:1.25rem}' +
    '.clx .x-hd{display:none}.clx .x-row{grid-template-columns:minmax(0,1fr) auto 44px;column-gap:.5rem;padding:0 .2rem 0 .6rem;min-height:60px}' +
    '.clx .c-ev,.clx .c-dur,.clx .c-cost,.clx .c-try,.clx .c-when,.clx .x-ico.chev{display:none}.clx .c-who small.ev{display:block}' +
    '.clx .x-ftg{display:inline-flex}.clx .x-f{display:none}.clx.f-open .x-f{display:flex}.clx input[type=search]{max-width:none;flex:1 1 100%;order:9}' +
    '.clx .x-exp{padding:.7rem .6rem .9rem}.clx .bub{max-width:90%}.clx .x-acts .x-btn{flex:1 1 9rem}}' +
    '@media (min-width:769px){.clx .c-who small.ev{display:none}}';

  /* 29/11: the buttons, the segmented filters, the review tick and the call picker are the design language (assets/controls.css:
     .ic-btn, .ic-seg, .ic-check, .ic-chip). A page that does not load controls.css yet keeps the old look below. */
  var LEGACY = '' +
    '.clx .x-seg{display:inline-flex;background:var(--x-rail);border-radius:8px;padding:3px;gap:2px}' +
    '.clx label.x-chk{font-size:.8rem;display:inline-flex;gap:.35rem;align-items:center;cursor:pointer;min-height:44px}' +
    '.clx .x-btn{font:inherit;font-size:.8rem;font-weight:600;min-height:44px;padding:0 .9rem;border-radius:8px;border:1px solid var(--x-line);background:var(--x-card);color:var(--x-ink);cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:.4rem;text-decoration:none}' +
    '.clx .x-btn:disabled{opacity:.5;cursor:wait}.clx .x-btn.pri{background:var(--x-ok);border-color:transparent;color:var(--x-card)}' +
    '.clx .x-btn:focus-visible,.clx .x-ico:focus-visible{outline:2px solid var(--gold-soft,#C7AE7A);outline-offset:1px}' +
    '.clx .x-ico{font:inherit;width:44px;height:44px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--x-ink2);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;flex:none}' +
    '.clx .x-ico:hover{background:var(--x-card);border-color:var(--x-line);color:var(--x-ink)}' +
    '.clx .x-ico.play{color:var(--x-ok)}.clx .x-ico[disabled]{opacity:.3;cursor:default}' +
    '.clx .x-calls button{font:inherit;font-size:.76rem;min-height:44px;padding:0 .7rem;border:1px solid var(--x-line);border-radius:8px;background:var(--x-card);color:var(--x-ink2);cursor:pointer;font-variant-numeric:tabular-nums}' +
    '.clx .x-calls button[aria-pressed=true]{border-color:var(--x-ok);color:var(--x-ink);font-weight:600}' +
    '';

  var STATE_HE = { waiting: 'בתור', capped: 'מיצה', past: 'אירוע עבר', done: 'בוצע', noanswer: 'לא ענה', failed: 'נכשל', review: 'לבדיקה' };
  var KIND_HE = { guest: 'אורח', lead: 'ליד', inbound: 'נכנסת', rep: 'נציג/ה' };   /* 28/11 rep: a human rep's recorded call (worker/rep-calls.js) */
  /* the same words the Worker sends (worker/ops-calls.js OUTCOMES + calls-totals.js callView) */
  var RES_HE = { coming: 'מגיע', not_coming: 'לא מגיע', maybe: 'אולי', callback: 'לחזור אליו', voicemail: 'תא קולי', no_answer: 'לא ענה', answered: 'נענתה בלי תשובה', failed: 'נכשלה', do_not_call: 'ביקש לא להתקשר', review: 'לבדיקה' };
  var RES_CLS = { coming: 'ok', not_coming: 'bad', maybe: 'gold', callback: 'gold', failed: 'bad', do_not_call: 'bad', review: 'rev', waiting: 'gold' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ph(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('972') === 0) { var l = '0' + d.slice(3); return l.length === 10 ? l.slice(0, 3) + '-' + l.slice(3, 6) + '-' + l.slice(6) : l; } return d; }
  /* "28/11 20:47" — one order in every browser (the locale's own "28.11, 20:47" flips inside a right-to-left line) */
  function when(ts) {
    if (!ts) return '—';
    var o = {}; new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Jerusalem' }).formatToParts(new Date(ts)).forEach(function (x) { o[x.type] = x.value; });
    return o.day + '/' + o.month + ' ' + o.hour + ':' + o.minute;
  }
  function mmss(s) { s = Math.max(0, Math.round(Number(s) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function ils(n) { return '₪' + (Math.round(Number(n) * 100) / 100).toFixed(2); }
  function dm(day) { return String(day || '').slice(8, 10) + '/' + String(day || '').slice(5, 7); }
  function ilDay(ts) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(ts)); }
  function shift(day, n) { return new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  function dayList(from, to) { var out = []; for (var d = to; d >= from && out.length < 400; d = shift(d, -1)) out.push(d); return out; }
  function unsure(s) { return String(s || '').replace(/(^|- )מתלבט(?= -|$)/, '$1אולי'); }   /* 26/11: an unsure answer reads 'אולי' */
  function ic(name) { return window.IshurIcons ? window.IshurIcons.svg(name) : ''; }
  function loadScript(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }

  /* one call → what the list shows. The Worker sends result / result_he / cost_ils (calls-totals.js callView); the
     scrubbed fixture does not, so the same rule is applied here. A call with no stored cost has no ₪: "—", never a guess. */
  function viewOf(c) {
    var key = c.result, he = c.result_he;
    if (!key) {
      var o = String(c.outcome || ''), a = String(c.answer || ''), disc = String(c.disconnection || ''), dur = Number(c.duration_s) || 0;
      key = o === 'מגיע' ? 'coming' : o === 'לא מגיע' ? 'not_coming' : (o === 'מתלבט' || /מתלבט/.test(a)) ? 'maybe' : /לא להתקשר/.test(a) ? 'do_not_call' : /לחייג שוב|לחזור|תחזרי/.test(a) ? 'callback' :
        (disc === 'voicemail_reached' || /תא קולי/.test(a)) ? 'voicemail' : c.state === 'failed' ? 'failed' : (/^dial_(no_answer|busy)$/.test(disc) || /לא ענה/.test(a) || !dur) ? 'no_answer' : 'answered';
      if (key === 'answered' && c.review) key = 'review';
      he = RES_HE[key] + (key === 'coming' && c.party > 0 ? ' ' + c.party : '');
    }
    var cost = c.cost_ils !== undefined ? c.cost_ils : (c.src !== 'sheet' && Number(c.cost) > 0 ? Number(c.cost) : null);
    return { key: key, he: he || RES_HE[key] || '', cost: cost == null ? null : Number(cost), dur: Number(c.duration_s) > 0 ? mmss(c.duration_s) : '' };
  }
  function pill(key, he) { return '<span class="pill ' + (RES_CLS[key] || '') + '">' + esc(he) + '</span>'; }

  /* Retell's transcript text ("Agent: …" / "User: …" lines) → turns; anything else stays one block */
  function turns(text) {
    var out = [], lines = String(text || '').split('\n'), hit = 0;
    lines.forEach(function (l) {
      var m = /^\s*(Agent|User)\s*:\s*(.*)$/i.exec(l);
      if (m) { hit++; if (m[2].trim()) out.push({ role: /agent/i.test(m[1]) ? 'agent' : 'user', text: m[2].trim() }); }
      else if (l.trim() && out.length) out[out.length - 1].text += '\n' + l.trim();
      else if (l.trim()) out.push({ role: '', text: l.trim() });
    });
    return hit ? out : (String(text || '').trim() ? [{ role: '', text: String(text).trim() }] : []);
  }
  /* <event or client>-<name>-<date>.<ext> */
  function fileName(p, c, ext) {
    var clean = function (s) { return String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); };
    var ev = clean(c.event || p.event) || (c.kind === 'lead' ? 'ליד' : 'ishur');
    var who = clean(c.name || p.name) || ph(c.phone || p.phone) || 'שיחה';
    var e = ext || (/\.(mp3|wav|ogg)$/i.exec(String(c.recording_name || '')) || [])[1] || 'wav';
    return ev + '-' + who + '-' + (c.day || ilDay(c.ts)) + '.' + String(e).toLowerCase();
  }

  /* the same filter the server applies (worker/calls-log.js · matches) — used on the fixture only */
  function matches(r, f) {
    if (f.agent && r.agent !== f.agent) return false;
    if (f.kind && r.kind !== f.kind) return false;
    if (f.state === 'review' ? !r.review : (f.state && r.state !== f.state)) return false;
    if (f.review && !r.review) return false;
    if (f.q) { var n = f.q.toLowerCase(); if ((r.name + ' ' + r.phone + ' ' + r.event + ' ' + r.answer).toLowerCase().indexOf(n) < 0) return false; }
    if (f.from && r.day < f.from) return false;
    if (f.to && r.day > f.to) return false;
    return true;
  }

  /* 25/11 the guest card (assets/guest-card.js): a guest's name opens everything about them; the card's scripts load on first use */
  function gcName(p) {
    var src = p.queue && p.queue.guest_id ? p.queue : (p.last || {}), label = esc(p.name || (p.kind === 'inbound' ? 'מתקשר/ת' : 'ללא שם'));
    if (p.kind !== 'guest' || !src.guest_id || !/^[0-9a-f-]{36}$/.test(String(src.token || ''))) return '<b>' + label + '</b>';
    return '<b data-guest-card data-token="' + esc(src.token) + '" data-guest="' + esc(src.guest_id) + '" style="cursor:pointer;text-decoration:underline;text-underline-offset:3px" title="כרטיס אורח">' + label + '</b>';
  }
  if (!window.__gcLoader) {
    window.__gcLoader = true;
    document.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-guest-card]'); if (!t || window.IshurGuestCard) return;
      e.preventDefault(); e.stopPropagation();
      var load = function (src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); };
      load('/assets/rec-player.js?v=1').then(function () { return load('/assets/guest-card.js?v=2'); }).then(function () {
        window.IshurGuestCard.open({ token: t.getAttribute('data-token'), guest_id: t.getAttribute('data-guest'), name: t.textContent.trim() });
      }).catch(function () {});
    }, true);
  }

  /* calls + queue → one row per person */
  function people(calls, queue, f) {
    var byKey = {}, list = [];
    function keyOf(x) { return x.kind === 'inbound' ? 'in:' + x.id : x.kind === 'rep' ? 'rep:' + x.agent + '|' + x.phone : (x.guest_id || x.phone) + '|' + (x.kind === 'lead' ? 'lead' : String(x.token || '').slice(0, 8)); }
    (queue || []).forEach(function (q) {
      if (f.agent && q.agent !== f.agent) return; if (f.kind && q.kind !== f.kind) return;
      var k = keyOf(q); if (byKey[k]) return;
      var p = { key: k, agent: q.agent, kind: q.kind, name: q.name, phone: q.phone, event: q.event, event_date: q.event_date, queue: q, calls: [] };
      byKey[k] = p; list.push(p);
    });
    calls.forEach(function (c) {
      var k = keyOf(c), p = byKey[k];
      if (!p) { p = { key: k, agent: c.agent, kind: c.kind, name: c.name, phone: c.phone, event: c.event, event_date: c.event_date, queue: null, calls: [] }; byKey[k] = p; list.push(p); }
      p.calls.push(c);
      if (!p.name && c.name) p.name = c.name;
    });
    list.forEach(function (p) {
      p.calls.sort(function (a, b) { return b.ts - a.ts; });
      var last = p.calls[0];
      p.last = last || null;
      p.state = p.queue && p.queue.state !== 'waiting' ? p.queue.state : last ? (last.review ? 'review' : last.state) : 'waiting';
      if (p.queue && p.queue.state === 'waiting' && (!last || !last.review)) p.state = 'waiting';
      p.sort = last ? last.ts : (p.queue && p.queue.next_at) || 0;
    });
    var st = f.pstate;
    if (st) list = list.filter(function (p) { return p.state === st; });
    if (f.review) list = list.filter(function (p) { return p.last && p.last.review; });
    /* no call in the chosen range and not waiting: not part of this view */
    list = list.filter(function (p) { return p.calls.length || (p.queue && p.queue.state === 'waiting') || st === p.state; });
    list.sort(function (a, b) { return (b.calls.length ? b.sort : 0) - (a.calls.length ? a.sort : 0) || String(a.event_date || '').localeCompare(String(b.event_date || '')); });
    return list;
  }

  function rowHtml(p, i, openKey) {
    var q = p.queue, c = p.last, v = c ? viewOf(c) : null;
    var tries = q && q.max_tries != null ? (q.tries || 0) + '/' + q.max_tries : (p.calls.length === 1 ? 'שיחה אחת' : p.calls.length ? p.calls.length + ' שיחות' : '—');
    var res = c ? pill(v.key, v.he) + (c.review && v.key !== 'review' ? '<span class="flag">לבדיקה</span>' : '') : pill(p.state, STATE_HE[p.state] || p.state);
    var evTxt = p.event || (p.kind === 'lead' ? 'ליד' : '—');
    var evDate = p.event_date ? dm(p.event_date) : '';
    var whenTxt = c ? when(c.ts) : (q ? (q.next_he || (q.next_at ? when(q.next_at) : '—')) : '—');
    var sub = (p.phone ? '<span class="ph">' + esc(ph(p.phone)) + '</span>' : (p.kind === 'inbound' ? 'מספר לא נשמר' : '')) + ' · ' + esc(p.agent) + ' · ' + esc(KIND_HE[p.kind] || '');
    return '<div class="x-row" role="row" tabindex="0" data-i="' + i + '" aria-expanded="' + (p.key === openKey) + '">' +
      '<div class="c-who" role="cell">' + gcName(p) + '<small>' + sub.replace(/^ · /, '') + '</small><small class="ev">' + esc(evTxt) + (c ? ' · ' + esc(when(c.ts)) : '') + '</small></div>' +
      '<div class="c-ev" role="cell"><span title="' + esc(evTxt) + '">' + esc(evTxt) + '</span>' + (evDate ? '<small>' + esc(evDate) + '</small>' : '') + '</div>' +
      '<div class="c-res" role="cell">' + res + '</div>' +
      '<div class="c-dur c-num' + (v && v.dur ? '' : ' none') + '" role="cell">' + (v && v.dur ? v.dur : '—') + '</div>' +
      '<div class="c-cost c-num' + (v && v.cost != null ? '' : ' none') + '" role="cell">' + (v && v.cost != null ? ils(v.cost) : '—') + '</div>' +
      '<div class="c-try c-num" role="cell">' + esc(tries) + '</div>' +
      '<div class="c-when c-num" role="cell">' + esc(whenTxt) + (c && q && p.state === 'waiting' ? '<small>בתור</small>' : '') + '</div>' +
      '<div class="c-act" role="cell">' +
      (c && c.recording ? '<button type="button" class="x-ico play ic-btn ic-btn-ghost ic-btn-icon" data-act="play" aria-label="ניגון ההקלטה" title="ניגון ההקלטה">' + ic('play') + '</button>' : '<button type="button" class="x-ico play ic-btn ic-btn-ghost ic-btn-icon" disabled aria-label="אין הקלטה" title="אין הקלטה">' + ic('play') + '</button>') +
      '<button type="button" class="x-ico chev ic-btn ic-btn-ghost ic-btn-icon" data-act="open" aria-label="פרטי השיחה" title="פרטי השיחה">' + ic('chevron') + '</button></div></div>';
  }

  function chatHtml(c, text) {
    var t = turns(text);
    if (!t.length) return '<p class="x-empty" style="padding:.4rem 0;text-align:start">אין תמלול ביומן.</p>';
    return '<div class="x-chat">' + t.map(function (x) {
      return '<div class="bub ' + (x.role || 'user') + '">' + (x.role ? '<small>' + esc(x.role === 'agent' ? (c.agent || 'שיר') : (c.name || (c.kind === 'lead' ? 'ליד' : 'אורח/ת'))) + '</small>' : '') + esc(x.text) + '</div>';
    }).join('') + '</div>';
  }
  /* the open row: everything about ONE call of this person (the newest unless another is picked) */
  function expHtml(p, k) {
    var q = p.queue, c = p.calls[k] || null;
    var tries = q && q.max_tries != null ? (q.tries || 0) + '/' + q.max_tries : (p.calls.length ? p.calls.length + (p.calls.length === 1 ? ' שיחה בטווח' : ' שיחות בטווח') : '—');
    var next = q ? (q.next_he || (q.next_at ? when(q.next_at) : '—')) : '';
    var meta = function (l, vHtml) { return '<span><i>' + l + '</i>' + vHtml + '</span>'; };
    var h = '<div class="x-exp" data-key="' + esc(p.key) + '">';
    if (!c) {
      return h + '<div class="x-meta">' + meta('מצב', pill(p.state, STATE_HE[p.state] || p.state)) + meta('ניסיונות', esc(tries)) + (next ? meta('ניסיון הבא', esc(next)) : '') +
        (p.phone ? meta('טלפון', '<a class="ph" dir="ltr" href="tel:+' + esc(String(p.phone).replace(/\D/g, '')) + '">' + esc(ph(p.phone)) + '</a>') : '') + '</div>' +
        '<p class="x-res">' + esc(unsure((q && q.last_answer) || 'עוד לא הייתה שיחה בטווח התאריכים.')) + '</p></div>';
    }
    var v = viewOf(c);
    h += '<div class="x-meta">' + meta('תוצאה', pill(v.key, v.he) + (c.review && v.key !== 'review' ? '<span class="flag">לבדיקה</span>' : '')) +
      meta('משך', v.dur || '—') + meta('עלות', v.cost != null ? ils(v.cost) : '—') + meta('מתי', esc(when(c.ts))) + meta('ניסיונות', esc(tries)) +
      (next ? meta('ניסיון הבא', esc(next)) : '') + meta('סוכנת', esc(c.agent || p.agent) + ' · ' + esc(KIND_HE[c.kind] || '')) +
      (p.phone ? meta('טלפון', '<a class="ph" dir="ltr" href="tel:+' + esc(String(p.phone).replace(/\D/g, '')) + '">' + esc(ph(p.phone)) + '</a>') : '') +
      (p.event ? meta('אירוע', esc(p.event) + (p.event_date ? ' · ' + esc(dm(p.event_date)) : '')) : '') + '</div>';
    if (p.calls.length > 1) {
      h += '<div class="x-calls" role="group" aria-label="השיחות בטווח">' + p.calls.map(function (x, j) { var w = viewOf(x); return '<button type="button" class="ic-chip" data-call="' + j + '" aria-pressed="' + (j === k) + '">' + esc(when(x.ts)) + ' · ' + esc(w.he) + (w.dur ? ' · ' + w.dur : '') + (w.cost != null ? ' · ' + ils(w.cost) : '') + '</button>'; }).join('') + '</div>';
    }
    if (c.recording && /^\/rec\/[A-Za-z0-9_.-]{6,80}$/.test(c.recording)) {
      var name = fileName(p, c);
      h += '<div class="x-player" data-id="' + esc(c.id) + '">' + (window.IshurRec ? window.IshurRec.html({ id: c.id, name: name, duration_s: c.duration_s, via: 'clx' }) : '<span class="xsk" style="height:44px"></span>') + '</div>' +
        '<div class="x-acts"><a class="x-btn pri ic-btn ic-btn-primary" data-act="dl" href="#" download="' + esc(name) + '">' + ic('download') + 'הורדת הקלטה</a>' +
        '<button type="button" class="x-btn ic-btn ic-btn-secondary" data-act="link">' + ic('link') + 'העתק קישור</button><small data-msg aria-live="polite"></small></div>';
    } else h += '<p class="x-res" style="color:var(--x-mute)">אין הקלטה לשיחה הזו.</p>';
    var heb = unsure(c.answer || '');
    if (heb && heb !== v.he) h += '<div class="x-sec">מה נרשם</div><p class="x-res">' + esc(heb) + '</p>';
    /* a call with no transcript keeps Retell's summary in that field (index.js): it belongs under "סיכום (מקור)" only */
    var tr = String(c.transcript || ''), sameAsSum = c.summary && !/^\s*(Agent|User)\s*:/im.test(tr) && tr.slice(0, 200) === String(c.summary).slice(0, 200);
    h += '<div class="x-sec">תמלול</div><div data-chat>' + chatHtml(c, sameAsSum ? '' : tr) + '</div>';
    if (c.summary) h += '<div class="x-sec">סיכום (מקור)</div><p class="x-orig" dir="auto">' + esc(c.summary) + '</p>';
    return h + '</div>';
  }

  function mount(el, opt) {
    opt = opt || {};
    if (!document.getElementById('clx-css')) { var s = document.createElement('style'); s.id = 'clx-css'; s.textContent = CSS + (document.querySelector('link[href*="controls.css"]') ? '' : LEGACY); document.head.appendChild(s); }
    if (!document.documentElement.getAttribute('data-theme')) { var t = null; try { t = localStorage.getItem('ishur_theme'); } catch (e) {} if (!t && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) t = 'dark'; if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark'); }
    el.classList.add('clx');
    var today = ilDay(Date.now());
    var f = { agent: '', kind: '', state: '', pstate: '', review: false, q: '', event: '', from: shift(today, -6), to: today };
    if (opt.preset) for (var pk in opt.preset) if (opt.preset[pk] != null && pk in f) f[pk] = opt.preset[pk];
    if (opt.lean) el.classList.add('clx-lean');
    var S = { calls: [], queue: null, cursor: null, fixture: null, window: null, gen: 0, counts: null, list: [], open: '', openCall: 0, totals: undefined, blobs: {} };
    var HD = ['שם וטלפון', 'אירוע / ליד', 'תוצאה', 'משך', 'עלות', 'ניסיונות', 'שיחה אחרונה', ''];
    var HDC = ['c-who', 'c-ev', 'c-res', 'c-dur', 'c-cost', 'c-try', 'c-when', 'c-act'];
    el.innerHTML =
      '<div class="x-tot" id="xT" aria-label="סך דקות שיחה"></div>' +
      '<p class="x-src" id="xTs"></p>' +
      '<div class="x-kpis" id="xK"></div>' +
      '<div class="x-bar" id="xBar">' +
      '<div class="x-head"><h2 id="xH">— שיחות · — לבדיקה</h2><small id="xHs"></small><span class="sp"></span>' +
      '<button type="button" class="x-btn x-ftg ic-btn ic-btn-secondary" data-act="filters" aria-expanded="false" aria-controls="xF">' + ic('filter') + 'סינון</button>' +
      '<button type="button" class="x-btn ic-btn ic-btn-secondary" data-act="csv">' + ic('download') + 'ייצוא CSV</button></div>' +
      '<div class="x-f" id="xF">' +
      '<span class="x-seg ic-seg" data-f="agent" role="group" aria-label="סוכנת"><button type="button" data-v="" aria-pressed="true">הכל</button><button type="button" data-v="שיר" aria-pressed="false">שיר</button><button type="button" data-v="נועה" aria-pressed="false">נועה</button></span>' +
      '<span class="x-seg ic-seg" data-f="kind" role="group" aria-label="סוג"><button type="button" data-v="" aria-pressed="true">הכל</button><button type="button" data-v="guest" aria-pressed="false">אורחים</button><button type="button" data-v="lead" aria-pressed="false">לידים</button><button type="button" data-v="inbound" aria-pressed="false">נכנסות</button><button type="button" data-v="rep" aria-pressed="false">נציגות</button></span>' +
      '<select aria-label="מצב" data-f="state"><option value="">כל המצבים</option><option value="waiting">בתור</option><option value="done">בוצע</option><option value="noanswer">לא ענה</option><option value="failed">נכשל</option><option value="review">לבדיקה</option><option value="capped">מיצה</option><option value="past">אירוע עבר</option></select>' +
      '<input type="date" aria-label="מתאריך" data-f="from" data-im="off" value="' + f.from + '"><input type="date" aria-label="עד תאריך" data-f="to" data-im="off" value="' + f.to + '" max="' + today + '">' +
      '<label class="x-chk ic-check"><input type="checkbox" data-f="review"> <span>רק לבדיקה</span></label>' +
      '<input type="search" data-f="q" placeholder="שם, טלפון, אירוע" aria-label="חיפוש"></div></div>' +
      '<p class="x-note" id="xN" hidden></p>' +
      '<div class="x-list" role="table" aria-label="יומן שיחות"><div class="x-hd" role="row">' + HD.map(function (h, i) { return '<div class="' + HDC[i] + '" role="columnheader">' + h + '</div>'; }).join('') + '</div><div id="xB" role="rowgroup"></div></div>' +
      '<div class="x-more" id="xM"></div>';
    var $ = function (id) { return el.querySelector('#' + id); };
    /* opened on one event (preset.event): say so, and let the filter be dropped */
    if (f.event && !opt.lean) {
      el.querySelector('.x-head .sp').insertAdjacentHTML('beforebegin', '<button type="button" class="x-btn ic-btn ic-btn-secondary" data-noevent title="מוצגות רק השיחות של אירוע אחד. לחיצה מציגה את כל השיחות.">אירוע ' + esc(f.event) + ' בלבד ✕</button>');
      el.querySelector('[data-noevent]').addEventListener('click', function (e) { e.stopPropagation(); f.event = ''; e.currentTarget.remove(); reload(); });
    }

    /* the filters stay under the page's own top bar (next/assets/adminbar.js), whatever its height */
    function setTop() {
      var t = document.querySelector('.ibar-top'), h = 0;
      if (t) { var cs = getComputedStyle(t); if (cs.display !== 'none' && (cs.position === 'sticky' || cs.position === 'fixed')) h = Math.round(t.getBoundingClientRect().height); }
      el.style.setProperty('--clx-top', h + 'px');
    }
    setTop(); window.addEventListener('resize', setTop); setTimeout(setTop, 400); setTimeout(setTop, 2000);

    /* recordings: our kept copy (audit.js keepCall) as a blob, the key in a header — never in a link or a request URL */
    function recBlob(id) {
      if (!S.blobs[id]) {
        var h = { 'X-Admin-Key': opt.adminKey || '' }; try { var ss = localStorage.getItem('ishur_session'); if (ss) h['x-ishur-session'] = ss; } catch (e) {}
        S.blobs[id] = fetch((opt.base || 'https://go.ishur.io') + '/rec/' + encodeURIComponent(id), { headers: h }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); });
        S.blobs[id].catch(function () { delete S.blobs[id]; });
      }
      return S.blobs[id];
    }
    function withPlayer() {
      if (window.IshurRec) return Promise.resolve();
      if (!S.recLoad) S.recLoad = loadScript('/assets/rec-player.js?v=3').catch(function () {});
      return S.recLoad;
    }
    function armPlayer() { if (window.IshurRec && !S.recArmed) { S.recArmed = true; window.IshurRec.addLoader('clx', recBlob); window.IshurRec.bind(el); } }
    withPlayer().then(armPlayer);
    /* the icon set may arrive after the first paint: the rows are drawn again only if a page of calls is already there (never over the loading rows) */
    if (!window.IshurIcons) loadScript('/assets/icons.js?v=2').then(function () { paintIcons(); if (S.loaded) paint(); }).catch(function () {});
    function paintIcons() { var a = el.querySelector('[data-act=filters]'), b = el.querySelector('[data-act=csv]'); if (a && !a.querySelector('svg')) a.insertAdjacentHTML('afterbegin', ic('filter')); if (b && !b.querySelector('svg')) b.insertAdjacentHTML('afterbegin', ic('download')); }

    /* ── the totals: all calls, from the Worker ── */
    var T_NAMES = [['today', 'היום'], ['week', 'השבוע'], ['month', 'החודש'], ['all', 'כל הזמנים']];
    function paintTotals() {
      var d = S.totals, P = d && d.periods;
      $('xT').innerHTML = T_NAMES.map(function (n) {
        var p = P && P[n[0]];
        var range = !p ? '' : n[0] === 'today' ? dm(p.from) : n[0] === 'all' ? 'מאז ' + dm(p.from) : dm(p.from) + '–' + dm(p.to);
        var min = !p ? '—' : (p.minutes >= 100 ? Math.round(p.minutes).toLocaleString('he-IL') : (Math.round(p.minutes * 10) / 10).toLocaleString('he-IL'));
        var sub = d === undefined ? '<span class="xsk" style="width:70%"></span>' : !p ? 'הנתון לא זמין כרגע' :
          esc(p.calls.toLocaleString('he-IL')) + ' שיחות · ' + ils(p.cost_ils) + (p.complete ? '' : ' · עוד סופר…');
        return '<div class="x-t" data-period="' + n[0] + '"><h3>' + n[1] + '<small>' + esc(range) + '</small></h3><b>' + esc(min) + '<i>דק׳</i></b><p>' + sub + '</p></div>';
      }).join('');
      $('xTs').textContent = P ? 'דקות ושיחות: כל השיחות ביומן (לא רק מה שנטען או סונן כאן), מאז ' + dm(d.since) + '. "השבוע" = 7 הימים האחרונים. עלות: השימוש ב-Retell לפי יום, ' + (d.fx && d.fx.fallback ? 'בשער חלופי ' + d.usd_ils + ' ₪ לדולר (שער בנק ישראל לא נקרא).' : 'בשער היציג של בנק ישראל לכל יום (היום ' + d.usd_ils + ' ₪ לדולר).') : '';
    }
    function loadTotals(tryN) {
      Promise.resolve(opt.api('calls-totals', {})).catch(function () { return null; }).then(function (d) {
        S.totals = d && d.ok && d.periods ? d : null; paintTotals();
        if (S.totals && S.totals.partial && (tryN || 0) < 12) setTimeout(function () { loadTotals((tryN || 0) + 1); }, 1500);
      });
    }

    function serverFilter() {
      var callState = /^(done|noanswer|failed|review)$/.test(f.state) ? f.state : '';
      return { agent: f.agent, kind: f.kind, state: callState, review: f.review, q: f.q, event: f.event || undefined, from: f.from, to: f.to };
    }
    function fixture() {
      if (S.fixture) return Promise.resolve(S.fixture);
      return fetch((opt.fixtureUrl || 'calls-log.fixture.json') + '?v=1', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { S.fixture = d; return d; });
    }
    function fetchPage(cursor) {
      var body = Object.assign({ cursor: cursor || undefined, queue: !cursor && !opt.lean }, serverFilter());
      return Promise.resolve(opt.api('calls-log', body)).catch(function () { return null; }).then(function (d) {
        if (d && d.ok && d.rows) return d;
        return fixture().then(function (fx) {
          if (!fx) return null;
          var sf = serverFilter();
          var rows = (fx.rows || []).filter(function (r) { return matches(r, sf); }).sort(function (a, b) { return b.ts - a.ts; });
          var start = cursor ? Number(cursor) : 0;
          return { ok: true, __fixture: true, fixture: fx.fixture, rows: rows.slice(start, start + 100), cursor: start + 100 < rows.length ? String(start + 100) : null, queue: cursor ? undefined : fx.queue, window: fx.window, all: rows };
        });
      });
    }
    function counts(gen) {
      /* N שיחות · M לבדיקה: one request per day (each request reads one day of the log) */
      var ds = dayList(f.from, f.to), tot = { calls: 0, review: 0, cost: 0, done: 0 }, i = 0, sf = serverFilter();
      if (S.lastPage && S.lastPage.__fixture) {
        S.lastPage.all.forEach(function (r) { tot.calls++; if (r.review) tot.review++; tot.cost += r.cost || 0; });
        return Promise.resolve(tot);
      }
      function next() {
        if (i >= ds.length || gen !== S.gen) return Promise.resolve();
        var d = ds[i++];
        return Promise.resolve(opt.api('calls-log', Object.assign({ count_day: d }, sf))).catch(function () { return null; }).then(function (r) { if (r && r.ok) { tot.calls += r.calls; tot.review += r.review; tot.cost += r.cost || 0; tot.done++; paintHead(tot, ds.length); } return next(); });
      }
      /* 26/11 track-speed: six days at a time (was three): a week is counted in two rounds instead of three */
      return Promise.all([next(), next(), next(), next(), next(), next()]).then(function () { return tot; });
    }
    function paintHead(tot, n) {
      $('xH').textContent = tot.calls + ' שיחות · ' + tot.review + ' לבדיקה';
      $('xHs').textContent = dm(f.from) + '–' + dm(f.to) + (n && tot.done < n ? ' · סופר ' + tot.done + '/' + n + ' ימים…' : '');
      S.counts = tot; paintKpis();
    }
    function paintKpis() {
      var q = S.queue || [], c = S.counts || {}, calls = S.calls;
      var waiting = q.filter(function (x) { return x.state === 'waiting'; }).length;
      var ans = calls.filter(function (x) { return x.state === 'done'; }).length, na = calls.filter(function (x) { return x.state === 'noanswer'; }).length;
      var w = S.window || {};
      var tiles = [['בתור', waiting, ''], ['שיחות בטווח', c.calls == null ? '…' : c.calls, ''], ['לבדיקה', c.review == null ? '…' : c.review, c.review ? 'bad' : ''],
        ['ענו (נטען)', ans, 'ok'], ['לא ענו / תא קולי (נטען)', na, ''], ['עלות בטווח', c.cost == null ? '…' : ils(c.cost), ''], ['חלון חיוג', w.open ? 'פתוח' : 'סגור', w.open ? 'ok' : 'bad']];
      $('xK').innerHTML = tiles.map(function (t) { return '<span class="x-kpi ' + t[2] + '">' + esc(t[0]) + ' <b>' + esc(t[1]) + '</b></span>'; }).join('');
    }
    function findOpen() { for (var i = 0; i < S.list.length; i++) if (S.list[i].key === S.open) return i; return -1; }
    function paint() {
      S.list = people(S.calls, S.queue, { agent: f.agent, kind: f.kind, pstate: f.state, review: f.review });
      /* the open row's panel is kept as it is (a recording may be playing) and put back under its row */
      var keep = el.querySelector('.x-exp'), oi = findOpen();
      if (keep && keep.parentNode) keep.parentNode.removeChild(keep);
      $('xB').innerHTML = S.list.length ? S.list.map(function (p, i) { return rowHtml(p, i, S.open); }).join('') : '<div class="x-empty">' + (S.walking ? 'קורא את יומן השיחות…' : esc(opt.emptyText || 'אין שיחות לפי הסינון.')) + '</div>';
      if (oi < 0) { S.open = ''; if (keep && window.IshurRec) window.IshurRec.pauseAll(keep); }
      else if (keep && keep.getAttribute('data-key') === S.open) { var row = $('xB').querySelector('.x-row[data-i="' + oi + '"]'); row.parentNode.insertBefore(keep, row.nextSibling); }
      $('xM').innerHTML = S.cursor ? '<span>' + S.calls.length + ' שיחות נטענו</span><button type="button" class="x-btn ic-btn ic-btn-secondary" data-act="more">טען עוד 100</button>' : (S.calls.length ? '<span>כל ' + S.calls.length + ' השיחות בטווח נטענו</span>' : '');
      paintKpis();
    }
    /* open one row (and close whichever was open); k = which of the person's calls */
    function openRow(i, k, play) {
      var p = S.list[i]; if (!p) return;
      var old = el.querySelector('.x-exp'); if (old) { if (window.IshurRec) window.IshurRec.pauseAll(old); old.parentNode.removeChild(old); }
      Array.prototype.forEach.call(el.querySelectorAll('.x-row[aria-expanded=true]'), function (r) { r.setAttribute('aria-expanded', 'false'); });
      S.open = p.key; S.openCall = k || 0;
      var row = $('xB').querySelector('.x-row[data-i="' + i + '"]'); row.setAttribute('aria-expanded', 'true');
      row.insertAdjacentHTML('afterend', expHtml(p, S.openCall));
      var box = row.nextSibling, c = p.calls[S.openCall];
      if (!c) return;
      withPlayer().then(function () {
        armPlayer();
        var slot = box.querySelector('.x-player');
        if (slot && window.IshurRec && !slot.querySelector('.recp')) slot.innerHTML = window.IshurRec.html({ id: c.id, name: fileName(p, c), duration_s: c.duration_s, via: 'clx' });
        if (play && slot) { var b = slot.querySelector('.rp-play'); if (b) b.click(); }
      });
      /* the log keeps the first 2000 characters of a transcript; a longer one is read whole */
      if (c.id && /^call_/.test(c.id) && (c.transcript || '').length >= 1990) Promise.resolve(opt.api('call-get', { id: c.id })).then(function (r) { var slot = box.querySelector('[data-chat]'); if (r && r.transcript && slot && box.parentNode) slot.innerHTML = chatHtml(c, r.transcript); }).catch(function () {});
    }
    function closeRow() {
      var old = el.querySelector('.x-exp'); if (old) { if (window.IshurRec) window.IshurRec.pauseAll(old); old.parentNode.removeChild(old); }
      Array.prototype.forEach.call(el.querySelectorAll('.x-row[aria-expanded=true]'), function (r) { r.setAttribute('aria-expanded', 'false'); });
      S.open = '';
    }
    function reload() {
      var gen = ++S.gen; S.calls = []; S.cursor = null; S.queue = null; S.counts = null; S.loaded = false; closeRow();
      /* 16/11: rows shimmer while the log loads */
      $('xB').innerHTML = Array(7).join('<div class="x-row" aria-hidden="true"><div class="c-who"><span class="xsk"></span></div><div class="c-ev"><span class="xsk"></span></div><div class="c-res"><span class="xsk"></span></div></div>'); $('xM').innerHTML = '';
      paintHead({ calls: '…', review: '…' }, 0);
      return load(null, gen).then(function () {
        if (gen !== S.gen || opt.lean) return;
        /* opened on one event from the first day of the log: no request per day; the header counts what was loaded */
        if (f.event) { paintHead({ calls: S.calls.length + (S.cursor ? '+' : ''), review: S.calls.filter(function (r) { return r.review; }).length, done: 0 }, 0); return; }
        return counts(gen).then(function (tot) { if (gen === S.gen) paintHead(tot, 0); });
      });
    }
    function load(cursor, gen, hops) {
      hops = hops || 0;
      return fetchPage(cursor).then(function (d) {
        if (gen !== S.gen) return;
        if (!d) { $('xB').innerHTML = '<div class="x-empty">לא נטען. נסו לרענן.</div>'; return; }
        S.lastPage = d; S.loaded = true;
        if (d.queue) S.queue = d.queue;
        if (d.window) S.window = d.window;
        S.calls = S.calls.concat(d.rows || []); S.cursor = d.cursor || null;
        $('xN').hidden = !d.__fixture;
        if (d.__fixture) $('xN').innerHTML = '<b>נתוני דוגמה</b> · /api/calls-log עוד לא פרוס; מוצג קובץ מנותק-זהות שנבנה מנתונים אמיתיים (' + esc((d.fixture && d.fixture.built_at || '').slice(0, 16).replace('T', ' ')) + '). שמות, טלפונים ותמלולים הוחלפו.';
        /* a server page can come back empty with a cursor (filters emptied the days it read) — keep walking, bounded */
        if (!(d.rows || []).length && d.cursor && hops < 12) return load(d.cursor, gen, hops + 1);
        /* lean: a few calls spread over weeks. The server reads a few days per request, so walk the whole range (bounded) */
        S.walking = !!(opt.lean && d.cursor && hops < 45 && (!opt.alive || opt.alive()));   /* alive(): the screen that holds this log is still open */
        paint();
        if (S.walking) return load(d.cursor, gen, hops + 1);
      });
    }
    function csv() {
      var btn = el.querySelector('[data-act=csv]'), label = btn.innerHTML; btn.disabled = true; btn.textContent = 'מייצא…';
      var done = function (text) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
        a.download = 'ishur-calls-' + f.from + '_' + f.to + '.csv'; document.body.appendChild(a); a.click(); a.remove();
        btn.disabled = false; btn.innerHTML = label;
      };
      if (S.lastPage && S.lastPage.__fixture) {
        var cols = [['day', 'תאריך'], ['agent', 'סוכנת'], ['kind', 'סוג'], ['name', 'שם'], ['phone', 'טלפון'], ['event', 'אירוע'], ['state', 'מצב'], ['review', 'לבדיקה'], ['outcome', 'תוצאה'], ['answer', 'תשובה'], ['duration_s', 'משך (שנ\')'], ['cost', 'עלות ₪'], ['id', 'מזהה שיחה'], ['mmss', 'משך (דק׳:שנ׳)'], ['result_he', 'תוצאה בעברית']];
        var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"'; };
        return done('﻿' + cols.map(function (c) { return q(c[1]); }).join(',') + '\r\n' + S.lastPage.all.map(function (r) { var v = viewOf(r); return cols.map(function (c) { var k = c[0]; return q(k === 'mmss' ? mmss(r.duration_s) : k === 'result_he' ? v.he : k === 'cost' ? (v.cost == null ? '' : v.cost) : r[k]); }).join(','); }).join('\r\n'));
      }
      var parts = [], guard = 0;
      (function step(cursor) {
        Promise.resolve(opt.raw('calls-log', Object.assign({ format: 'csv', cursor: cursor || undefined }, serverFilter()))).then(function (r) {
          if (!r || !r.ok) throw new Error('csv');
          var nc = r.headers.get('X-Next-Cursor') || '';
          return r.text().then(function (t) { parts.push(t); if (nc && ++guard < 60) step(nc); else done(parts.join('\r\n')); });
        }).catch(function () { btn.disabled = false; btn.textContent = 'ייצוא נכשל'; });
      })(null);
    }
    function copyText(t) {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).catch(function () { return legacyCopy(t); });
      return legacyCopy(t);
    }
    function legacyCopy(t) { return new Promise(function (ok, no) { var a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); var done = false; try { done = document.execCommand('copy'); } catch (e) {} a.remove(); done ? ok() : no(new Error('copy')); }); }
    function openCall() { var i = findOpen(); return i < 0 ? null : { p: S.list[i], c: S.list[i].calls[S.openCall], i: i }; }

    el.addEventListener('click', function (e) {
      var sb = e.target.closest('.x-seg button');
      if (sb) { var seg = sb.parentNode; f[seg.dataset.f] = sb.dataset.v; seg.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === sb)); }); reload(); return; }
      var act = e.target.closest('[data-act]'), a = act && act.dataset.act;
      if (a === 'more') { act.disabled = true; load(S.cursor, S.gen); return; }
      if (a === 'csv') { csv(); return; }
      if (a === 'filters') { var on = !el.classList.contains('f-open'); el.classList.toggle('f-open', on); act.setAttribute('aria-expanded', String(on)); return; }
      if (a === 'dl') {
        /* the first press fetches our copy and then saves it under the readable name; the key never rides in a link */
        if (act.getAttribute('href') !== '#') return;
        e.preventDefault();
        var oc = openCall(); if (!oc || !oc.c || act.dataset.busy) return;
        act.dataset.busy = '1'; var msg = act.parentNode.querySelector('[data-msg]'); msg.textContent = 'מוריד…';
        recBlob(oc.c.id).then(function (b) {
          var ext = /mp3|mpeg/.test(b.type) ? 'mp3' : /ogg/.test(b.type) ? 'ogg' : /wav/.test(b.type) ? 'wav' : '';
          if (ext) act.setAttribute('download', fileName(oc.p, oc.c, ext));
          act.setAttribute('href', URL.createObjectURL(b)); delete act.dataset.busy; msg.textContent = 'נשמר: ' + act.getAttribute('download'); act.click();
        }).catch(function () { delete act.dataset.busy; msg.textContent = 'ההקלטה לא זמינה'; });
        return;
      }
      if (a === 'link') {
        var oc2 = openCall(); if (!oc2 || !oc2.c) return;
        var m2 = act.parentNode.querySelector('[data-msg]'); act.disabled = true; m2.textContent = 'יוצר קישור…';
        Promise.resolve(opt.api('call-link', { id: oc2.c.id })).catch(function () { return null; }).then(function (r) {
          act.disabled = false;
          if (!r || !r.ok || !/^https:\/\//.test(r.url || '')) { m2.textContent = 'לא ניתן ליצור קישור כרגע'; return; }
          act.dataset.url = r.url;
          return copyText(r.url).then(function () { m2.textContent = 'הקישור הועתק · נפתח בלי התחברות, בתוקף ' + (r.days || 7) + ' ימים'; }, function () { m2.textContent = r.url; });
        });
        return;
      }
      var pick = e.target.closest('[data-call]');
      if (pick) { var cur = findOpen(); if (cur > -1) openRow(cur, Number(pick.dataset.call), false); return; }
      if (e.target.closest('.x-exp')) return;
      var row = e.target.closest('.x-row[data-i]');
      if (!row) return;
      var i = Number(row.dataset.i);
      if (a === 'play') { openRow(i, 0, true); return; }
      /* anywhere on the row opens it — not its links, its buttons or the guest's name (that opens the guest card) */
      if (!a && e.target.closest('a,button,input,select,label,[data-guest-card]')) return;
      if (S.list[i] && S.list[i].key === S.open) closeRow(); else openRow(i, 0, false);
    });
    el.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('x-row')) { e.preventDefault(); var i = Number(e.target.dataset.i); if (S.list[i] && S.list[i].key === S.open) closeRow(); else openRow(i, 0, false); }
    });
    var tq = null;
    el.addEventListener('change', function (e) {
      var k = e.target.dataset && e.target.dataset.f; if (!k) return;
      f[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (k === 'from' && !f.from) f.from = shift(today, -6);
      if (k === 'to' && !f.to) f.to = today;
      if (f.from > f.to) { var x = f.from; f.from = f.to; f.to = x; }
      /* queue-only states (בתור/מיצה/אירוע עבר) filter the loaded people, no refetch */
      if (k === 'state' && !/^(done|noanswer|failed|review)$/.test(f.state) && !S.serverState) { closeRow(); paint(); return; }
      S.serverState = k === 'state' ? /^(done|noanswer|failed|review)$/.test(f.state) : S.serverState;
      reload();
    });
    el.addEventListener('input', function (e) { if (e.target.dataset && e.target.dataset.f === 'q') { clearTimeout(tq); tq = setTimeout(function () { f.q = e.target.value.trim(); reload(); }, 350); } });
    if (!opt.lean) { paintTotals(); loadTotals(0); }
    reload();
    return { reload: reload };
  }
  window.IshurCallsLog = { mount: mount, people: people, matches: matches, viewOf: viewOf, turns: turns, fileName: fileName };
})();
