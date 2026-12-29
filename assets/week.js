/* ishur.io · week.js · the control center's week (Richard 09/11)
   "יומן של השבוע בעמודות לכל יום, ובפנים קובייה לכל אירוע: מה נשלח, מתוך כמה,
   מה נדחה ולמה. לחיצה = עוד מידע + הנוסח." Priority order inside each day.
   Data: GET /api/ops/plan?period=week (ops-plan.js), on click POST /api/send-board
   {token: tok8} for people + templates, POST /api/template-text for the wording.
   Usage: IshurWeek.mount(el, { key, base })  ·  base = worker origin */
(function () {
  'use strict';
  var CSS = '' +
    '.wk{--wk-ok:#2E7D5B;--wk-bad:#A8402F;--wk-wait:#8A5A00;--wk-mute:var(--ink3,#7A847C);--wk-rail:#F0EFE9}' +
    'html[data-theme=dark] .wk{--wk-ok:#7BC9A4;--wk-bad:#F08A8A;--wk-wait:#E3AA4C;--wk-rail:#232A25}' +
    '.wk-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.5rem;align-items:start}' +
    '.wk-day{background:var(--wk-rail);border-radius:8px;padding:.5rem;min-height:120px;max-height:74vh;overflow-y:auto;overscroll-behavior:contain}' +
    '.wk-day.today{background:transparent;box-shadow:inset 0 0 0 2px var(--gold,#A8853C)}' +
    '.wk-day.past{opacity:.62}' +
    '.wk-old{margin-top:.6rem;border-top:1px solid var(--line,#e5e0d6);padding-top:.4rem;opacity:.7}.wk-old>summary{cursor:pointer;font-size:.8rem;font-weight:600;padding:.35rem 0;color:var(--mute,#6b665c)}' +
    '.wk-done{font-size:.76rem;font-weight:600;color:var(--wk-ok);background:rgba(46,125,91,.12);border:1px solid rgba(46,125,91,.35);border-radius:8px;padding:.3rem .5rem;margin:0 0 .4rem;text-align:center}' +
    '.wk-dh{display:flex;justify-content:space-between;align-items:baseline;gap:.3rem;padding:.1rem .2rem .45rem}' +
    '.wk-dh b{font-size:.9rem}.wk-dh span{font-size:.7rem;color:var(--wk-mute);font-variant-numeric:tabular-nums}' +
    '.wk-cap{font-size:.68rem;color:var(--wk-mute);padding:0 .2rem .4rem;font-variant-numeric:tabular-nums}.wk-cap.over{color:var(--wk-bad);font-weight:600}' +
    '.wk-ev{background:var(--card,#fff);border:1px solid var(--line,#E3E1D8);border-radius:8px;padding:.45rem .55rem;margin-bottom:.4rem}' +
    '.wk-evn{font-weight:600;font-size:.82rem;line-height:1.25;display:flex;gap:.3rem;align-items:baseline;flex-wrap:wrap}' +
    '.wk-s.plan{color:#3F6FD8}.wk-s.run{color:var(--ink,#1B2420);font-weight:700}html[data-theme=dark] .wk-s.plan{color:#8FB0FF}html[data-theme=dark] .wk-s.run{color:#fff}.wk-s .wk-s.bad{font-weight:600}.wk-mr.plan{color:#3F6FD8}.wk-mr.bad{color:#C0392B;font-weight:700}.wk-mr.run{color:var(--ink,#1B2420);font-weight:700}.wk-mr.ok{color:#1F7A52}html[data-theme=dark] .wk-mr.plan{color:#8FB0FF}html[data-theme=dark] .wk-mr.bad{color:#F08A8A}html[data-theme=dark] .wk-mr.run{color:#fff}html[data-theme=dark] .wk-mr.ok{color:#7BC9A4}.wk-mleg{display:flex;gap:1rem;flex-wrap:wrap;font-size:.74rem;color:var(--ink3,#7A8279);margin:.5rem 0 0}.wk-mleg .wk-mr{display:inline;width:auto}' +
    'html[data-theme=dark] .wk-evn em{color:#1A1509}.wk-evn em{font-style:normal;font-size:.64rem;font-weight:600;background:var(--gold,#A8853C);color:#fff;border-radius:99px;padding:.02rem .4rem}' +
    '.wk-it{display:block;width:100%;min-height:0;text-align:right;font:inherit;background:none;border:0;border-top:1px solid var(--line,#E3E1D8);padding:.32rem 0 .2rem;margin-top:.3rem;cursor:pointer;color:inherit}' +
    '.wk-it:hover .wk-t,.wk-it:focus-visible .wk-t{text-decoration:underline}.wk-it:focus-visible{outline:2px solid var(--gold,#A8853C);outline-offset:2px;border-radius:4px}' +
    '.wk-t{font-size:.74rem;color:var(--ink2,#4A554E)}' +
    '.wk-n{font-size:.86rem;font-variant-numeric:tabular-nums}.wk-n b{font-size:.95rem}' +
    '.wk-s{display:block;font-size:.7rem;margin-top:.1rem}.wk-s.ok{color:var(--wk-ok)}.wk-s.bad{color:var(--wk-bad)}.wk-s.wait{color:var(--wk-wait)}.wk-s.mute{color:var(--wk-mute)}' +
    '.wk-evb{display:inline;width:auto;min-height:0;font:inherit;font-weight:600;font-size:.82rem;background:none;border:0;padding:0;color:inherit;cursor:pointer;text-align:right;text-decoration:underline;text-decoration-color:var(--line,#E3E1D8);text-underline-offset:3px}.wk-evb:hover{text-decoration-color:var(--gold,#A8853C)}' +
    '.wk-live{font-size:.68rem;color:var(--wk-ok);margin-top:.2rem;font-variant-numeric:tabular-nums}' +
    '.wk-it.pend{animation:wkblink 1.6s ease-in-out infinite}@keyframes wkblink{0%,100%{opacity:1}50%{opacity:.38}}' +
    '.wk-nav{display:flex;align-items:center;gap:.7rem;margin:0 0 .7rem;flex-wrap:wrap}' +
    '.wk-seg{display:inline-flex;flex-wrap:wrap;gap:.3rem}' +
    '.wk-pager{display:inline-flex;align-items:center;gap:.45rem}.wk-ttl{display:inline-flex;flex-direction:column;align-items:center;min-width:7.5rem;line-height:1.2}.wk-ttl b{font-size:.95rem}.wk-ttl small{font-size:.74rem;color:var(--wk-mute);font-variant-numeric:tabular-nums}' +
    '.wk-list{display:grid;gap:.25rem}.wk-lh{display:flex;gap:.5rem;align-items:baseline;margin:.6rem 0 .1rem;font-size:.84rem}.wk-lh span{color:var(--wk-mute);font-size:.76rem}.wk-lh.today b{color:var(--gold,#A8853C)}' +
    '.wk-lr{display:grid;grid-template-columns:1.4rem minmax(0,1.3fr) minmax(0,1.2fr) 6.5rem minmax(0,1fr);gap:.5rem;align-items:center;width:100%;text-align:right;font:inherit;font-size:.84rem;background:var(--card,#fff);border:1px solid var(--line,#E3E1D8);border-radius:8px;padding:.45rem .6rem;color:inherit;cursor:pointer}.wk-lr:hover{border-color:var(--gold,#A8853C)}.wk-ln{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wk-lt{color:var(--wk-mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wk-lq{font-variant-numeric:tabular-nums}.wk-lr .wk-s{margin:0}' +
    '@media (max-width:700px){.wk-lr{grid-template-columns:1.4rem 1fr auto}.wk-lt,.wk-lr .wk-s{grid-column:2/-1}}' +
    '.wk-mgrid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.3rem}.wk-mdow{font-size:.72rem;color:var(--wk-mute);text-align:center;padding:.2rem 0}' +
    '.wk-mc{font:inherit;min-height:104px;display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;gap:.1rem;text-align:right;background:var(--card,#fff);border:1px solid var(--line,#E3E1D8);border-radius:8px;padding:.35rem .4rem;color:inherit;cursor:pointer;font-size:.72rem;overflow:hidden}.wk-mc b{font-size:.84rem}.wk-mc.today{border-color:var(--gold,#A8853C);border-width:2px}.wk-mc.past{opacity:.6}.wk-mc.blank{border:0;background:none;cursor:default}.wk-mc:hover{border-color:var(--gold,#A8853C)}.wk-mc span{font-variant-numeric:tabular-nums;white-space:nowrap}.wk-me{color:var(--wk-mute);max-width:100%;overflow:hidden;text-overflow:ellipsis}.wk-mr{display:flex;gap:.25rem;width:100%;min-width:0}.wk-mr i{font-style:normal;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis}.wk-mr.ok{color:var(--wk-ok)}.wk-mevt{font-weight:600;max-width:100%;overflow:hidden;text-overflow:ellipsis}' +
    '.wk-ev.done{background:rgba(46,125,91,.09);border-color:rgba(46,125,91,.35)}html[data-theme=dark] .wk-ev.done{background:rgba(123,201,164,.12)}' +
    '.wk-why{display:block;font-size:.66rem;color:var(--wk-mute);margin:.05rem 0 .1rem}' +
    '.wk-evs{font-size:.68rem;color:var(--wk-mute);margin-top:.1rem}' +
    '.wk-ev[draggable=true],.wk-it[draggable=true]{cursor:grab}.wk-drag{opacity:.45}.wk-day.drop{box-shadow:inset 0 0 0 2px var(--wk-ok)}.wk-ev.drop{box-shadow:0 -3px 0 var(--wk-ok)}' +
    '.wk-toast{position:fixed;bottom:1rem;left:50%;transform:translateX(-50%);background:var(--ink,#1B2420);color:var(--card,#fff);padding:.55rem 1rem;border-radius:8px;font-size:.84rem;z-index:96}' +
    '.wk-empty{font-size:.74rem;color:var(--wk-mute);padding:.3rem .2rem}' +
    '.wk-note{font-size:.74rem;color:var(--wk-mute);margin:.5rem 0 0}' +
    '@media (max-width:900px){.wk-grid{grid-template-columns:1fr}.wk-day.past{display:none}.wk-day{min-height:0;max-height:none}}' +
    '.wk-bg{z-index:95}.wk-sh{max-width:620px}' +
    '.wk-bd{font-size:.86rem}' +
    '.wk-kv{display:grid;grid-template-columns:auto 1fr;gap:.25rem .8rem;margin:0 0 .8rem}.wk-kv dt{color:var(--wk-mute)}.wk-kv dd{margin:0;font-variant-numeric:tabular-nums}' +
    '.wk-h{font-size:.8rem;font-weight:600;margin:.9rem 0 .35rem}' +
    '.wk-wa{max-width:340px;margin:.3rem 0 .7rem}.wk-bub{white-space:pre-wrap;background:#E7F6E0;color:#1B2420;border-radius:8px 8px 8px 2px;padding:.55rem .7rem;font-size:.86rem;line-height:1.5;overflow:hidden}' +
    '.wk-bub small{display:block;color:#5B6B60;margin-top:.4rem;font-size:.74rem}.wk-med{display:block;width:calc(100% + 1.4rem);max-width:none;margin:-.55rem -.7rem .5rem;max-height:340px;object-fit:cover;background:#D5E5CF}' +
    '.wk-nomed{display:grid;place-items:center;height:110px;font-size:.76rem;color:#5B6B60}' +
    '.wk-wbt{display:flex;flex-direction:column;gap:3px;margin-top:3px}.wk-wbt span{background:#F4FAF1;color:#0B6E99;text-align:center;font-size:.84rem;font-weight:600;border-radius:8px;padding:.45rem .5rem}' +
    '.wk-flow{list-style:none;margin:.2rem 0 0;padding:0;border-inline-start:2px solid rgba(0,0,0,.1)}.wk-flow li{padding:0 .8rem .2rem 0;position:relative}' +
    '.wk-flow li::before{content:"";position:absolute;inset-inline-start:-6px;top:.35rem;width:10px;height:10px;border-radius:50%;background:#0F4C35}' +
    '.wk-when{font-size:.8rem;font-weight:700;margin:.2rem 0}' +
    '.wk-msg{white-space:pre-wrap;background:#E7F6E0;color:#1B2420;border-radius:10px 10px 10px 2px;padding:.6rem .75rem;font-size:.84rem;line-height:1.5}' +
    '.wk-msg small{display:block;color:#5B6B60;margin-top:.4rem}.wk-btns{display:flex;gap:.3rem;flex-wrap:wrap;margin-top:.4rem}.wk-btns span{font-size:.74rem;border:1px solid #9CC7A4;border-radius:8px;padding:.15rem .5rem;color:#1D5E3A}' +
    '.wk-tn{font-size:.72rem;color:var(--wk-mute);margin:.2rem 0 .15rem;direction:ltr;text-align:right}' +
    '.wk-pl{list-style:none;margin:0;padding:0;font-size:.8rem}.wk-pl li{display:flex;justify-content:space-between;gap:.6rem;padding:.3rem 0;border-bottom:1px solid var(--line,#E3E1D8)}.wk-pl li span:last-child{color:var(--wk-mute);white-space:nowrap}' +
    '.wk-tabs{display:flex;gap:.3rem;flex-wrap:wrap;margin:.3rem 0 .4rem}' +
    '.wk-a{display:inline-flex;align-items:center;gap:.25rem;margin-top:.8rem;color:var(--gold,#A8853C)}' +
    /* 29/12 the "+" (an added send) and the rows of a resend */
    '.wk-add{margin-inline-start:auto}.wk-dh{align-items:center}.wk-dh>b{flex:1}.wk-dadd{flex:none;width:44px;height:44px;margin:-.5rem -.35rem -.5rem 0;display:inline-flex;align-items:center;justify-content:center;border:0;background:none;color:var(--wk-mute);cursor:pointer;border-radius:8px}.wk-dadd:hover,.wk-dadd:focus-visible{color:var(--gold,#A8853C);background:rgba(168,133,60,.1);outline:none}.wk-lh{align-items:center}.wk-lh .wk-dadd{margin:-.4rem 0}' +
    '.wk-cnt{display:block;font-size:.68rem;color:var(--wk-mute);font-variant-numeric:tabular-nums}' +
    '.wk-meta{display:inline-block;font-size:.66rem;font-weight:600;border-radius:6px;padding:.05rem .4rem;margin-top:.15rem}.wk-meta.wait{background:rgba(138,90,0,.12);color:var(--wk-wait)}.wk-meta.ok{background:rgba(46,125,91,.12);color:var(--wk-ok)}.wk-meta.bad{background:rgba(168,64,47,.12);color:var(--wk-bad)}' +
    '.wk-bs{display:grid;gap:.55rem}.wk-bsq{font-size:1rem;font-weight:600;margin:.1rem 0 0}.wk-bsstep{font-size:.74rem;color:var(--wk-mute);margin:0}.wk-bscrumb{font-size:.8rem;color:var(--wk-mute);margin:0}' +
    '.wk-bsl{display:grid;gap:.4rem;max-height:44vh;overflow:auto;padding:2px}.wk-bsdays{display:flex;flex-wrap:wrap;gap:.35rem}.wk-bsdays .ic-chip{min-height:44px;padding:.2rem .7rem;cursor:pointer;font:inherit;font-size:.82rem}' +
    '.wk-bssum{border:1px solid var(--line,#E3E1D8);border-inline-start:3px solid var(--gold,#A8853C);border-radius:8px;padding:.6rem .75rem;font-weight:600;font-size:.9rem;line-height:1.45;background:var(--wk-rail)}.wk-bssum small{display:block;font-weight:400;font-size:.76rem;color:var(--wk-mute);margin-top:.25rem}' +
    '.wk-bserr{color:var(--wk-bad);font-size:.82rem;margin:0}.wk-bsf{position:sticky;bottom:-1rem;display:flex;gap:.5rem;justify-content:flex-end;flex-wrap:wrap;background:var(--card,#fff);padding:.7rem 0 1rem;margin-top:.2rem;border-top:1px solid var(--line,#E3E1D8)}' +
    '.wk-bsg{display:flex;align-items:center;gap:.55rem;min-height:44px;padding:0 .3rem;border-bottom:1px solid var(--line,#E3E1D8);cursor:pointer;font-size:.86rem}.wk-bsg input{width:18px;height:18px;flex:none;margin:0}.wk-bsg small{color:var(--wk-mute);margin-inline-start:auto;direction:ltr}.wk-bsg em{font-style:normal;font-size:.7rem;color:var(--wk-bad)}' +
    '.wk-bsok{display:flex;gap:.6rem;align-items:flex-start}.wk-bsok svg{flex:none;color:var(--wk-ok);margin-top:.15rem}';
  /* 29/11: view + bucket tabs = .ic-chip, the pager = .ic-btn secondary sm (the one chevron), rows = .ic-go, a month day =
     .ic-tile, the detail sheet = .ic-dlg-bg / .ic-dlg / .ic-dlg-x (assets/controls.css). A page that does not load
     controls.css (the retired admin.html) keeps the old look below. */
  /* asked when the board mounts / draws, not at load: admin.html loads this script before its stylesheets */
  function hasIc() { return !!document.querySelector('link[href*="controls.css"]'); }
  var LEGACY = '' +
    '.ic-chev-go{transform:rotate(90deg)}.ic-chev-back{transform:rotate(-90deg)}html[dir=ltr] .ic-chev-go{transform:rotate(-90deg)}html[dir=ltr] .ic-chev-back{transform:rotate(90deg)}' +
    '.wk-seg{display:inline-flex;border:1px solid var(--line,#E3E1D8);border-radius:8px;overflow:hidden;background:var(--card,#fff)}.wk-seg button{font:inherit;font-size:.8rem;padding:.35rem .8rem;border:0;background:none;color:var(--wk-mute);cursor:pointer}.wk-seg button+button{border-inline-start:1px solid var(--line,#E3E1D8)}.wk-seg button[aria-selected=true]{background:rgba(168,133,60,.12);color:inherit;font-weight:600}' +
    '.wk-arr{font:inherit;width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;padding:0;border-radius:8px;border:1px solid var(--line,#E3E1D8);background:var(--card,#fff);color:inherit;cursor:pointer;font-size:1.1rem;line-height:1}.wk-arr.txt{width:auto;padding:0 .7rem;font-size:.8rem}.wk-arr:hover{border-color:var(--gold,#A8853C)}' +
    '.wk-bg{position:fixed;inset:0;background:rgba(15,46,34,.45);display:flex;align-items:center;justify-content:center;padding:1rem;z-index:95}' +
    '.wk-sh{background:var(--card,#fff);color:var(--ink,#1B2420);border-radius:8px;width:100%;max-width:620px;max-height:86vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.3)}' +
    '.wk-sh header{display:flex;justify-content:space-between;align-items:center;gap:.6rem;padding:.8rem 1rem;border-bottom:1px solid var(--line,#E3E1D8)}' +
    '.wk-sh header b{font-size:1rem}.wk-sh header button{border:0;background:var(--wk-rail,#F0EFE9);color:inherit;width:34px;height:34px;border-radius:50%;cursor:pointer;font-size:1rem}' +
    '.wk-bd{overflow:auto;padding:.8rem 1rem 1rem;font-size:.86rem}' +
    '.wk-tabs button{font:inherit;font-size:.74rem;padding:.2rem .6rem;border-radius:8px;border:1px solid var(--line,#E3E1D8);background:transparent;color:inherit;cursor:pointer}.wk-tabs button[aria-pressed=true]{background:var(--ink,#1B2420);color:var(--card,#fff)}';

  /* priority inside a day: the event that happens today first, then the waves, then calls, then Noa */
  var PRI = { table: 0, eventday: 0, daybefore: 1, subevent: 2, w1: 3, w2: 4, w3: 5, w4: 4, thanks: 6, gift: 6, subevent_reminder: 7, call: 8, lead_sends: 9 };
  var SHORT = { w1: 'הזמנה · גל 1', w2: 'תזכורת · גל 2', w3: 'שליחה נוספת · גל 3', w4: 'תזכורת שנייה · גל 4', daybefore: 'הודעת יום-לפני', table: 'הודעת השולחן', eventday: 'הודעת יום האירוע', thanks: 'הודעת תודה', gift: 'הודעת מתנה', subevent: 'אירוע-בן', subevent_reminder: 'תזכורת אירוע-בן', call: 'שיחות שיר', lead_sends: 'הודעות ללידים' };
  var EXPECT = { w1: 'hazmana_ishur', w2: 'hazmana_ishur', w3: 'hazmana_ishur', w4: 'hazmana_ishur', table: 'ishur_shulchan', daybefore: 'ishur_yom_lifnei', thanks: 'ishur_toda_orach' };
  var BUCKET_HE = { read: 'נקרא', delivered: 'נמסר', no_status: 'נשלח', failed: 'נכשל', pending: 'ממתין', answered: 'ענו', skipped: 'דילוג', dropped: 'דולג', unknown: 'לא ידוע' };

  var opt = {}, root = null, plan = null, boards = {}, texts = {}, medias = {}, flow = null;
  var bs = { ok: false, off: false, jobs: [] };   /* 29/12 the sends added with "+" (POST /api/board-send); ok = this person may add */
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function stamp(b) { return window.IshurGuard ? IshurGuard.stamp(b) : b; }
  function post(path, body) {
    return fetch(opt.base + '/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(stamp(Object.assign({ admin_key: opt.key }, body || {}))) })
      .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  /* 18/11 (Richard): "עדכן עכשיו" and every page load ask the server to recompute (fresh=1), not only to serve its saved copy */
  var wantFresh = false;
  function getOne(period, fresh) {
    return fetch(opt.base + '/api/ops/plan?period=' + period + (fresh ? '&fresh=1' : ''), { headers: { 'x-admin-key': opt.key } })
      .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  /* 09/11 (Richard): from today forward — seven days, even across the week/month edge */
  /* 12/11 (Richard: "יותר מהיר, אינטראקטיבי"): the days are fetched once and kept; paging a week or a month
     is drawn from memory at once, and the network only refreshes in the background. */
  var store = null;
  var DOW = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  function fetchDays() {
    /* a fresh recompute saves all periods at once, so the month is read after it instead of recomputing twice */
    var both = wantFresh ? getOne('week', true).then(function (w) { return getOne('month').then(function (m) { return [w, m]; }); }) : Promise.all([getOne('week'), getOne('month')]);
    return both.then(function (r) {
      var w = r[0], m = r[1]; if (!(w && w.ok) && !(m && m.ok)) return null;
      var base = (w && w.ok) ? w : m, by = {};
      [m, w].forEach(function (p) { if (p && p.ok) (p.days || []).forEach(function (d) { by[d.day] = d; }); });
      store = { by: by, today: base.today, at: base.at, t: Date.now() };
      return store;
    });
  }
  function dayOf(iso, dowIdx) {
    var d = store.by[iso]; if (d) return JSON.parse(JSON.stringify(d));   /* a copy: applyPending moves items around */
    return { day: iso, dow_he: DOW[dowIdx], past: iso < store.today, today: iso === store.today, future: iso > store.today, items: [], capacity: null, nodata: true };
  }
  /* fixed Sunday..Saturday columns; weekOff pages the week (arrows / trackpad) */
  function buildWeek() {
    if (!store) return null;
    var t = new Date(store.today + 'T12:00:00Z'); var sun = new Date(t.getTime() - t.getUTCDay() * 864e5 + weekOff * 7 * 864e5);
    var days = [];
    for (var i = 0; i < 7; i++) days.push(dayOf(new Date(sun.getTime() + i * 864e5).toISOString().slice(0, 10), i));
    return { ok: true, at: store.at, today: store.today, days: days, range: [days[0].day, days[6].day] };
  }
  function getPlan() { return fetchDays().then(buildWeek); }
  var info = {}, live = null, weekOff = 0, monthOff = 0, view = 'week';
  try { var sv = localStorage.getItem('wk_view'); if (sv === 'list' || sv === 'month') view = sv; } catch (e) {}
  /* 09/11 (Richard): a dragged wave jumps to the new day at once and blinks dimmed until the planner confirms it; then it settles */
  var pend = {}; try { pend = JSON.parse(localStorage.getItem('wk_pend') || '{}'); } catch (e) {}
  function pendSave() { try { localStorage.setItem('wk_pend', JSON.stringify(pend)); } catch (e) {} }
  function applyPending() {
    if (!plan) return;
    var byDay = {}; (plan.days || []).forEach(function (d) { byDay[d.day] = d; });
    Object.keys(pend).forEach(function (k) {
      var pm = pend[k], p = k.split('|'), tok = p[0], type = p[1];
      if (Date.now() - pm.at > 36e5) { delete pend[k]; return; }   /* an hour old: give up */
      var confirmed = false, src = null;
      (plan.days || []).forEach(function (d) {
        d.items = (d.items || []).filter(function (it) {
          if (!(it.kind === 'send' && it.type === type && it.event && it.event.tok8 === tok && it.status !== 'done')) return true;
          if (d.day === pm.date) { confirmed = true; return true; }
          src = it; return false;   /* lift it off the old day */
        });
      });
      if (confirmed) { delete pend[k]; return; }
      var tgt = byDay[pm.date]; if (!tgt) return;
      var ghost = src ? Object.assign({}, src) : { kind: 'send', type: type, event: { tok8: tok, name: (info[tok] || {}).name || tok }, planned_n: pm.n || 0, done_n: 0, failed_n: 0, of: pm.of || null };
      ghost.id = 'pend:' + k; ghost.day = pm.date; ghost.status = 'waiting'; ghost.reason_he = 'הועבר · ממתין לאישור המתכנן'; ghost._pend = true;
      tgt.items.push(ghost);
    });
    pendSave();
  }
  /* 09/11 (Richard: "שיהיה לייב ויתעדכן פעם בדקה"): /api/ops/realtime — today's sends per event per number, calls per event */
  function getLive() {
    return fetch(opt.base + '/api/ops/realtime', { headers: { 'x-admin-key': opt.key } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.ok) return;
      var sent = {};
      ((d.wa && d.wa.numbers) || []).forEach(function (n) { if (n.role !== 'guests') return; Object.keys(n.by_event || {}).forEach(function (t) { var e = n.by_event[t]; sent[t] = (sent[t] || 0) + (e.total || 0) - (e.reply || 0); }); });
      live = { at: d.at, sent: sent, calls: (d.calls && d.calls.by_event) || {}, cap: d.cap || null };
    }).catch(function () {});
  }
  function loadInfo() {
    var want = {};
    (plan.days || []).forEach(function (d) { (d.items || []).forEach(function (it) { var t = it.event && it.event.tok8; if (t && !info[t]) want[t] = 1; }); });
    var list = Object.keys(want); if (!list.length) return Promise.resolve();
    return post('board-event', { tok8s: list }).then(function (r) { if (r && r.events) Object.keys(r.events).forEach(function (k) { info[k] = r.events[k]; }); });
  }
  function hm(ts) { var d = new Date(ts); return isNaN(d) || !ts ? '' : d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); }
  function dm(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? Number(p[2]) + '/' + Number(p[1]) : iso; }
  function num(n) { return Number(n || 0).toLocaleString('he-IL'); }

  /* one line's status, in plain words */
  function statusOf(it, day) {
    var r = String(it.reason_he || '');
    if (it.kind === 'call') {
      if (it.status === 'done') return { c: 'ok', t: (it.answered || 0) + ' ענו' };
      /* 28/11 Richard: a day that is over is not "in progress" — it stopped there and the rest moves on */
      if (it.status === 'in_progress' && day.past) return { c: 'mute', t: 'נעצר · ' + (it.answered || 0) + ' ענו · השאר ממשיך ביום הבא' };
      if (it.status === 'in_progress') return { c: 'run', t: 'בתהליך · ' + (it.answered || 0) + ' ענו' };
      if (/hold|מוחזק/.test(r)) return { c: 'wait', t: 'מוחזק' };
      return { c: it.status === 'missed' ? 'bad' : 'plan', t: it.status === 'missed' ? (r || 'לא קרה') : 'ממתין' + (it.time_hm ? ' · ' + it.time_hm : '') };
    }
    if (it._pend) return { c: 'wait', t: '↪ הועבר לכאן · מתעדכן…' };
    /* 29/12: a send added with "+": its own states */
    if (it.type === 'board' && it.manual) {
      var mj = it.manual;
      if (mj.state === 'rejected') return { c: 'bad', t: 'בוטל: מטא לא אישרה את הנוסח' };
      if (mj.state === 'missed') return { c: 'bad', t: r || 'לא יצא' };
      if (mj.state === 'done') return { c: 'ok', t: mj.reopen ? 'בוצע · חזרו לתור של הגל' : 'בוצע', f: it.failed_n ? it.failed_n + ' נכשלו' : '' };
      if (mj.state === 'sending') return { c: 'run', t: 'בתהליך' };
      if (mj.state === 'waiting') return { c: 'wait', t: 'יוצא אחרי אישור מטא' };
      return { c: /עצור|כבויה/.test(r) ? 'wait' : 'plan', t: /עצור|כבויה|מכסה|חלון/.test(r) ? r : 'מתוזמן' };
    }
    if (it._note) return { c: 'mute', t: it._note };
    /* 22/12 Richard: a day on which the messages went out is green; what is left (a few retries / new guests) is said next to it */
    if (it.status === 'done') return { c: 'ok', t: '✓ יצא' + (/\(השלמות\)/.test(r) ? ' · השלמות' : '') + (it.carry_n ? ' · ' + num(it.carry_n) + (/מוחזקים/.test(r) ? ' מוחזקים' : ' ממשיכים ביום השליחה הבא') : ''), f: it.failed_n ? it.failed_n + ' נכשלו' : '' };
    if (/hold|מוחזק/.test(r)) return { c: 'wait', t: '⏸ מוחזק' };
    if (/131042|חיוב מטא/.test(r)) return { c: 'bad', t: '✗ חיוב מטא חסום' };
    if (/מכסה|cap/.test(r)) return { c: it.status === 'in_progress' ? 'run' : 'plan', t: it.status === 'in_progress' ? (day.past ? 'יצא חלקית · השאר ממשיך כשיתפנה מקום' : '⏳ ממשיך כשיתפנה מקום (מכסה)') : '↪ ממתין למכסה' };
    if (/נדחה/.test(r)) return { c: 'plan', t: '↪ ' + r };
    if (it.status === 'in_progress' && day.past) return { c: 'mute', t: 'יצא חלקית · השאר ממשיך ביום הבא' };
    if (it.status === 'in_progress') return { c: 'run', t: '⏳ בתהליך' };
    if (it.status === 'missed') return { c: 'bad', t: '✗ ' + (r || 'לא יצא') };
    return { c: 'plan', t: (day.future ? 'מתוכנן' : 'ממתין') + (it.time_hm ? ' · ' + it.time_hm : '') };
  }

  function dayItems(day) {
    var items = (day.items || []).filter(function (it) {
      if (it.kind === 'cron' || it.kind === 'event' || it.kind === 'hostess') return false;
      if (it.kind === 'send' && it.type === 'reply') return false;
      /* 09/11 (Richard): an event that already happened gets nothing but the thank-you — the rest is cancelled, not shown */
      var e = it.event && info[it.event.tok8];
      if (day.day >= plan.today && e && e.date && e.date < plan.today && it.type !== 'thanks') return false;
      return true;
    });
    /* Shir's round, projected: the morning after the last wave (board-event batch) — unless the planner already has it */
    (Object.keys(info)).forEach(function (t) {
      var c = info[t].calls; if (!c || c.day !== day.day || !c.n) return;
      if (info[t].date && info[t].date < plan.today) return;
      if (items.some(function (it) { return it.kind === 'call' && it.event && it.event.tok8 === t; })) return;
      items.push({ id: 'proj:' + t + ':' + day.day, kind: 'call', event: { tok8: t, name: info[t].name }, planned_n: c.n, done_n: 0, answered: 0, status: 'waiting', reason_he: 'סבב שיחות של שיר למתלבטים (בערך ' + c.n + ')', _proj: true });
    });
    var happening = {};
    (day.items || []).forEach(function (it) { if (it.kind === 'event' && it.event && it.event.tok8) happening[it.event.tok8] = 1; });
    /* one message per guest on the event day: a dropped day-before is noise once the day's message is there */
    var dayMsg = {};
    items.forEach(function (it) { if ((it.type === 'table' || it.type === 'eventday') && it.event) dayMsg[it.event.tok8] = 1; });
    items = items.filter(function (it) { return !(it.type === 'daybefore' && it.status === 'missed' && dayMsg[it.event.tok8]); });
    /* the engine never sends a guest a second event-day message (index.js stage 4, edMarkKey) — say so instead of "ממתין" */
    var dayDone = {};
    items.forEach(function (it) { if (it.type === 'eventday' && it.done_n > 0) dayDone[it.event.tok8] = 1; });
    items.forEach(function (it) { if (it.type === 'table' && !it.done_n && dayDone[it.event.tok8]) it._note = 'לא יוצא: הודעת יום האירוע כבר נשלחה (הודעה אחת לאורח)'; });
    var groups = {}, order = [];
    items.forEach(function (it) {
      var k = it.kind === 'lead_sends' ? 'leads' : (it.event && it.event.tok8) || it.id;
      if (!groups[k]) { groups[k] = { key: k, name: (it.event && it.event.name) || '', tok8: it.event && it.event.tok8, today: !!happening[k], items: [] }; order.push(k); }
      groups[k].items.push(it);
    });
    var pri = function (it) { var p = PRI[it.kind === 'send' ? it.type : it.kind]; return p == null ? 5 : p; };
    order.forEach(function (k) { groups[k].items.sort(function (a, b) { return pri(a) - pri(b); }); });
    return order.map(function (k) { return groups[k]; }).sort(function (a, b) {
      if (a.today !== b.today) return a.today ? -1 : 1;
      return pri(a.items[0]) - pri(b.items[0]);
    });
  }

  /* 12/11 Richard: the same week as a list, and a whole month as a calendar */
  var MON = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  function monthOf() {
    var t = new Date(((store && store.today) || new Date().toISOString().slice(0, 10)) + 'T12:00:00Z');
    var d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + monthOff, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), label: MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear() };
  }
  function nOf(it) { return it.kind === 'call' ? (it.planned_n || it.done_n || 0) : Math.max(it.planned_n || 0, it.done_n || 0); }
  function listHtml() {
    var h = '<div class="wk-list">', any = false;
    var oldN = 0, old = '';
    (plan.days || []).forEach(function (day, di) {
      var gs = dayItems(day); if (!gs.length) return; any = true;
      var isOld = weekOff === 0 && day.past, h0 = h; if (isOld) { oldN++; h = ''; }
      h += '<div class="wk-lh' + (day.today ? ' today' : '') + '"><b>' + esc(day.dow_he) + (day.today ? ' · היום' : '') + '</b><span>' + esc(dm(day.day)) + '</span>' + dayAdd(day) + '</div>';
      gs.forEach(function (g) {
        g.items.forEach(function (it) {
          var st = statusOf(it, day), kindKey = it.kind === 'send' ? it.type : it.kind;
          h += '<button type="button" class="wk-lr wk-it ic-go" data-d="' + di + '" data-id="' + esc(it.id) + '"><span class="wk-li">' + (it.kind === 'call' ? '📞' : it.kind === 'send' || it.kind === 'lead_sends' ? '💬' : '•') + '</span>' +
            '<span class="wk-ln">' + esc(g.name || (it.event && it.event.name) || '') + '</span><span class="wk-lt">' + esc(rowLabel(it)) + '</span>' +
            '<span class="wk-lq">' + (it.done_n ? num(it.done_n) + ' / ' : '') + num(nOf(it)) + '</span><span class="wk-s ' + st.c + '">' + esc(st.t) + (st.f ? ' · <span class="wk-s bad">' + esc(st.f) + '</span>' : '') + '</span></button>';
        });
      });
      if (isOld) { old += h; h = h0; }
    });
    /* this week: days that passed are folded away, the list opens on today */
    if (oldN) h += '<details class="wk-old"><summary>ימים שעברו השבוע (' + oldN + ')</summary>' + old + '</details>';
    return h + (any ? '' : '<div class="wk-empty">אין שליחות או שיחות בשבוע הזה</div>') + '</div>';
  }
  function shown(it) { return (it.kind === 'send' && it.type !== 'reply') || it.kind === 'call' || it.kind === 'lead_sends'; }
  function monthRows(d) {
    var by = {}, out = [];
    /* the same lines the day shows, so Shir's projected call rounds are on the month too */
    var its = (d && d.items) || []; if (d && d.day && plan) { its = []; dayItems(d).forEach(function (g) { its = its.concat(g.items); }); }
    its.forEach(function (it) {
      if (!shown(it) || !nOf(it)) return;
      var call = it.kind === 'call', k = (it.kind === 'lead_sends' ? 'leads' : (it.event && it.event.tok8) || it.id) + (call ? ':c' : '');
      if (!by[k]) { by[k] = { name: it.kind === 'lead_sends' ? 'לידים' : (it.event && it.event.name) || '', n: 0, call: call, done: true }; out.push(by[k]); }
      by[k].n += nOf(it); if (it.status !== 'done') by[k].done = false;
      /* 16/11 Richard: planned blue, failed red, going out now white, sent green */
      var stt = it.status === 'done' ? 'ok' : it.status === 'missed' ? 'bad' : it.status === 'in_progress' ? 'run' : 'plan';
      var rank = { bad: 3, run: 2, plan: 1, ok: 0 }; if (by[k].st == null || rank[stt] > rank[by[k].st]) by[k].st = stt;
    });
    return out;
  }
  /* a month cell opens the day right here — the same lines the week shows, each one opening its own sheet */
  function openDay(iso) {
    var d = store && store.by[iso]; var its = ((d && d.items) || []).filter(shown), evs = ((d && d.items) || []).filter(function (it) { return it.kind === 'event'; });
    var day = d || { day: iso, future: store && iso > store.today };
    var h = evs.map(function (it) { return '<p class="wk-tn">● ' + esc(it.label_he || (it.event && it.event.name) || '') + (it.reason_he ? ' · ' + esc(it.reason_he) : '') + '</p>'; }).join('');
    h += its.length ? '<div class="wk-list">' + its.map(function (it) {
      var st = statusOf(it, day), kindKey = it.kind === 'send' ? it.type : it.kind;
      return '<button type="button" class="wk-lr ic-go" data-id="' + esc(it.id) + '"><span class="wk-li">' + (it.kind === 'call' ? '📞' : '💬') + '</span><span class="wk-ln">' + esc(it.kind === 'lead_sends' ? 'לידים · נועה' : (it.event && it.event.name) || '') + '</span><span class="wk-lt">' + esc(rowLabel(it)) + '</span>' +
        '<span class="wk-lq">' + (it.done_n ? num(it.done_n) + ' / ' : '') + num(nOf(it)) + '</span><span class="wk-s ' + st.c + '">' + esc(st.t) + (st.f ? ' · <span class="wk-s bad">' + esc(st.f) + '</span>' : '') + '</span></button>';
    }).join('') + '</div>' : '<p class="wk-note">אין שליחות או שיחות ביום הזה.</p>';
    var cap = d && d.capacity; if (cap && cap.capacity) h += '<p class="wk-note">' + num(cap.planned) + ' הודעות מתוך תקרה ' + num(cap.capacity) + '</p>';
    var bd = sheet(((d && d.dow_he) ? d.dow_he + ' · ' : '') + dm(iso), h);
    bd.addEventListener('click', function (e) { var b = e.target.closest('.wk-lr'); if (b) openIt(day, b.dataset.id); });
  }
  function monthHtml(mo) {
    var first = new Date(Date.UTC(mo.y, mo.m, 1)), n = new Date(Date.UTC(mo.y, mo.m + 1, 0)).getUTCDate();
    var h = '<div class="wk-mgrid">' + DOW.map(function (d) { return '<div class="wk-mdow">' + d + '</div>'; }).join('');
    for (var b = 0; b < first.getUTCDay(); b++) h += '<div class="wk-mc blank"></div>';
    for (var i = 1; i <= n; i++) {
      var iso = new Date(Date.UTC(mo.y, mo.m, i)).toISOString().slice(0, 10), d = store && store.by[iso], evs = [], rows = monthRows(d);
      ((d && d.items) || []).forEach(function (it) { if (it.kind === 'event' && it.event && it.event.name) evs.push(it.event.name); });
      /* 12/11 Richard: "כאן אני רוצה יותר נתונים" — who gets what on the day, not only a total */
      h += '<button type="button" class="wk-mc ic-tile' + (store && iso === store.today ? ' today' : '') + (store && iso < store.today ? ' past' : '') + '" data-goday="' + iso + '"><b>' + i + '</b>' +
        evs.slice(0, 2).map(function (e) { return '<span class="wk-mevt">● ' + esc(e) + '</span>'; }).join('') +
        rows.slice(0, 4).map(function (r) { return '<span class="wk-mr ' + (r.st || 'plan') + '" title="' + ({ ok: 'נשלח', bad: 'נכשל', run: 'בשליחה', plan: 'מתוכנן' })[r.st || 'plan'] + '">' + (r.call ? '📞' : '💬') + '<i>' + esc(r.name) + '</i>' + num(r.n) + '</span>'; }).join('') +
        (rows.length > 4 ? '<span class="wk-me">+' + (rows.length - 4) + ' נוספים</span>' : '') + '</button>';
    }
    return h + '</div><div class="wk-mleg"><span class="wk-mr plan">● מתוכנן</span><span class="wk-mr run">● בשליחה</span><span class="wk-mr ok">● נשלח</span><span class="wk-mr bad">● נכשל</span><span>💬 הודעות · 📞 שיחות</span></div>';
  }
  /* 12/11 Richard: "תסמן בירוק שאדע שהיום זהו" — today is done when nothing on it is still waiting or running */
  function dayDone(day) {
    var its = (day.items || []).filter(function (it) { return it.kind === 'send' || it.kind === 'call'; });
    return its.length > 0 && its.every(function (it) { return it.status === 'done' || it.status === 'missed'; });
  }
  /* 29/12: what a row is called. A wave that goes out again to the guests it failed for says so, with how many */
  function rowLabel(it) {
    if (it.kind === 'send' && it.resend) return 'שליחה חוזרת למי שנכשל\u00A0·\u00A0' + num(it.resend_n);   /* the number never wraps alone */
    var k = it.kind === 'send' ? it.type : it.kind;
    return SHORT[k] || it.label_he || '';
  }
  function cntHtml(it, st) {
    if (it.kind !== 'send' || !(it.done_n > 0)) return '';
    var a = []; if (it.delivered_n != null) a.push('נמסרו ' + num(it.delivered_n)); if (it.failed_n && !(st && st.f)) a.push('נכשלו ' + num(it.failed_n));
    return a.length ? '<span class="wk-cnt">' + a.join(' · ') + '</span>' : '';
  }
  function metaHtml(it) {
    var mj = it.type === 'board' && it.manual; if (!mj || !mj.meta_he) return '';
    return '<span class="wk-meta ' + (mj.meta === 'APPROVED' ? 'ok' : mj.meta === 'REJECTED' ? 'bad' : 'wait') + '">מטא: ' + esc(mj.meta_he) + '</span>';
  }
  /* the plan is computed every few minutes; the list of added sends is read by key and is always current. So a send that
     was just added shows at once, a cancelled one leaves at once, and a row's state is the newest of the two. */
  function getJobs() {
    return post('board-send', { action: 'list' }).then(function (r) { if (r && r.ok) { bs.ok = true; bs.off = !!r.off; bs.jobs = r.jobs || []; } });
  }
  function mergeJobs() {
    if (!plan || !bs.ok) return;
    var byId = {}; bs.jobs.forEach(function (j) { byId[j.id] = j; });
    var seen = {};
    (plan.days || []).forEach(function (d) {
      d.items = (d.items || []).filter(function (it) {
        if (it._ghost) return false;
        var m = /^bs:([a-z0-9]+):/.exec(it.id || ''); if (!m) return true;
        if (!byId[m[1]]) return false;
        it.manual = byId[m[1]]; seen[m[1]] = 1; return true;
      });
    });
    bs.jobs.forEach(function (j) {
      if (seen[j.id]) return;
      var d = (plan.days || []).filter(function (x) { return x.day === j.day; })[0]; if (!d) return;
      d.items.push({ _ghost: true, id: 'bs:' + j.id + ':' + j.day, kind: 'send', type: 'board', event: { tok8: j.tok8, name: j.name }, label_he: j.kind_he + ' · ' + j.who_he,
        planned_n: j.total || j.est || 0, done_n: j.sent_n || 0, failed_n: j.failed_n || 0, status: j.state === 'done' ? 'done' : j.state === 'sending' ? 'in_progress' : j.state === 'rejected' || j.state === 'missed' ? 'missed' : 'waiting', reason_he: j.wait_he || j.why_he || '', manual: j });
    });
  }
  function dayAdd(day) { return bs.ok && !bs.off && !day.past && day.dow_he !== 'שבת' ? '<button type="button" class="wk-dadd" data-add="' + esc(day.day) + '" aria-label="' + esc('הוספת שליחה ליום ' + day.dow_he + ' ' + dm(day.day)) + '" title="הוספת שליחה ליום הזה">' + PLUS + '</button>' : ''; }
  var PLUS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  function render() {
    if (!root) return;
    if (!plan) { root.innerHTML = '<div class="wk-empty">לא הצלחתי לטעון את השבוע. רענון בעוד רגע.</div>'; return; }
    var lbl = weekOff === 0 ? 'השבוע' : weekOff === -1 ? 'שבוע שעבר' : weekOff === 1 ? 'שבוע הבא' : (weekOff < 0 ? 'לפני ' + (-weekOff) + ' שבועות' : 'בעוד ' + weekOff + ' שבועות');
    var CH_R = '<svg class="ic-chev ic-chev-back" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5 12 15l5.5-5.5"/></svg>';   /* earlier: the one chevron, back */
    var CH_L = '<svg class="ic-chev ic-chev-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5 12 15l5.5-5.5"/></svg>';   /* later: forward */
    var mo = monthOf(), isM = view === 'month';
    var title = isM ? mo.label : lbl, rangeTxt = isM ? '' : dm(plan.range[0]) + ' – ' + dm(plan.range[1]);
    var off = isM ? monthOff : weekOff;
    /* RTL: earlier is on the right and its arrow points right; later is on the left and points left */
    var html = '<div class="wk-nav"><div class="wk-seg" role="tablist">' + [['week', 'שבוע'], ['list', 'רשימה'], ['month', 'חודש']].map(function (v) { return '<button type="button" class="ic-chip' + (view === v[0] ? ' is-on' : '') + '" role="tab" data-view="' + v[0] + '" aria-selected="' + (view === v[0]) + '">' + v[1] + '</button>'; }).join('') + '</div>' +
      '<div class="wk-pager"><button type="button" class="wk-arr ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-w="-1" aria-label="' + (isM ? 'חודש קודם' : 'שבוע קודם') + '">' + CH_R + '</button><span class="wk-ttl"><b>' + esc(title) + '</b>' + (rangeTxt ? '<small>' + esc(rangeTxt) + '</small>' : '') + '</span><button type="button" class="wk-arr ic-btn ic-btn-secondary ic-btn-sm ic-btn-icon" data-w="1" aria-label="' + (isM ? 'חודש הבא' : 'שבוע הבא') + '">' + CH_L + '</button></div>' +
      (off ? '<button type="button" class="wk-arr txt ic-btn ic-btn-secondary ic-btn-sm" data-w="0">היום</button>' : '') +
      (bs.ok ? '<button type="button" class="wk-add ic-btn ic-btn-primary" data-add=""' + (bs.off ? ' disabled title="הוספת שליחות כבויה במסך האוטומציות"' : '') + '>' + PLUS + 'הוספת שליחה</button>' : '') + '</div>';
    var noteHtml = '<p class="wk-note">' + (live ? '● חי ' + esc(hm(live.at)) + ' · ' : '') + 'תכנון עודכן ' + esc(hm(plan.at)) + '</p>';
    if (view === 'list') { root.innerHTML = html + listHtml() + noteHtml; return; }
    if (isM) { root.innerHTML = html + monthHtml(mo) + noteHtml; return; }
    html += '<div class="wk-grid">';
    (plan.days || []).forEach(function (day, di) {
      var cls = 'wk-day' + (day.today ? ' today' : '') + (day.past ? ' past' : '');
      html += '<section data-day="' + esc(day.day) + '" class="' + cls + '" aria-label="' + esc(day.dow_he + ' ' + dm(day.day)) + '"><div class="wk-dh"><b>' + esc(day.dow_he) + (day.today ? ' · היום' : '') + '</b><span>' + esc(dm(day.day)) + '</span>' + dayAdd(day) + '</div>';   /* 12/11 Richard: no 'today is done' line — green cards already say it */
      var cap = day.capacity;
      if (day.today && live && live.cap && live.cap.limit) html += '<div class="wk-cap">● עכשיו: ' + num(live.cap.used) + ' מתוך ' + num(live.cap.limit) + ' יצאו ב-24 שעות · נשארו ' + num(live.cap.remaining) + '</div>';
      else if (cap && cap.capacity) html += '<div class="wk-cap' + (cap.overflow > 0 ? ' over' : '') + '">' + num(cap.planned) + ' הודעות מתוך תקרה ' + num(cap.capacity) + (cap.overflow > 0 ? ' · ' + num(cap.overflow) + ' עוברות למחר' : '') + '</div>';
      var gs = dayItems(day);
      if (!gs.length) html += '<div class="wk-empty">' + (day.nodata && !day.future ? 'אין נתונים ליום הזה' : 'אין שליחות') + '</div>';
      gs.forEach(function (g) {
        var e = info[g.tok8] || {};
        var title = g.key === 'leads' ? 'לידים · נועה' : (e.occasion ? e.occasion + ' · ' : '') + (e.name || g.name);
        var sub = g.key === 'leads' ? '' : [e.client && e.client !== e.name ? e.client : '', e.date ? 'אירוע ' + dm(e.date) : ''].filter(Boolean).join(' · ');
        /* 09/11 (Richard): everything on the card finished → a soft green card, "זהו, תקין" */
        var allDone = g.items.length && g.items.every(function (it) { return it.status === 'done' || it._note; });
        html += '<div class="wk-ev' + (allDone ? ' done' : '') + '"' + (g.tok8 ? ' draggable="true" data-tok="' + esc(g.tok8) + '" data-d="' + di + '"' : '') + '><div class="wk-evn">' +
          (g.tok8 ? '<button type="button" class="wk-evb ic-go" data-tok="' + esc(g.tok8) + '">' + esc(title) + '</button>' : esc(title)) + (g.today ? '<em>האירוע היום</em>' : '') + '</div>' +
          (sub ? '<div class="wk-evs">' + esc(sub) + '</div>' : '') +
          (day.today && live && g.tok8 && (live.sent[g.tok8] || live.calls[g.tok8]) ? '<div class="wk-live">● עכשיו: ' + [live.sent[g.tok8] ? num(live.sent[g.tok8]) + ' הודעות יצאו היום' : '', live.calls[g.tok8] ? num(live.calls[g.tok8].dialed || 0) + ' חויגו · ' + num(live.calls[g.tok8].queued || 0) + ' בתור לשיחה' : ''].filter(Boolean).join(' · ') + '</div>' : '');
        g.items.forEach(function (it) {
          var st = statusOf(it, day), kindKey = it.kind === 'send' ? it.type : it.kind;
          /* 09/11 (Richard): one small line — why is this on THIS day */
          var why = '', r = String(it.reason_he || ''), m = /נדחה מ-(\d{1,2}\/\d{1,2})/.exec(r), ev = info[g.tok8] || {};
          if (it._pend) why = 'הועבר ידנית לכאן';
          else if (m) why = 'נדחה מ-' + m[1] + ' בגלל המכסה';
          else if (it.resend) why = 'ההודעה מ-' + dm(it.due) + ' לא הגיעה אליהם';
          else if (it.type === 'board') why = 'נוספה ידנית' + (it.manual && it.manual.by ? ' · ' + String(it.manual.by).split(' (')[0] : '');
          else if (/^w[123]$/.test(it.type)) { var wd = (ev.waves || {})[it.type.slice(1)]; why = !wd || wd === day.day ? 'מתוכנן בגיליון' : wd > day.day ? 'הועבר ל-' + dm(wd) + ' · מתעדכן' : 'המשך מ-' + dm(wd); }
          else if (it.type === 'daybefore') why = 'יום לפני האירוע';
          else if (it.type === 'table' || it.type === 'eventday') why = 'יום האירוע';
          else if (it.type === 'thanks') why = 'אחרי האירוע · עדיפות אחרונה';
          else if (it.kind === 'call') why = it._proj ? 'למחרת הגל האחרון' : 'סבב שיחות';
          var n = it._proj ? 'בערך <b>' + num(it.planned_n) + '</b> שיחות' : it.kind === 'call' ? '<b>' + num(it.done_n) + '</b> חויגו' + (it.planned_n > it.done_n ? ' מתוך ' + num(it.planned_n) : '')
            : it.total_sent != null && it.of && /^w[123]$/.test(it.type)
              /* 09/11 (Richard): "0 מתוך 505" looked like nothing went out — show the whole wave, today's part beside it */
              /* Richard 09/11 (second note): the big number is TODAY — sent of what should go out today; the whole wave in small print */
              ? '<b>' + num(it.done_n) + '</b> נשלחו מתוך ' + num(Math.max(it.planned_n || 0, it.done_n || 0))   /* the whole wave only in the click-through sheet */
              : '<b>' + num(it.done_n) + '</b> נשלחו מתוך ' + num(Math.max(it.planned_n || 0, it.done_n || 0) || it.of || 0);
          var movable = it.kind === 'send' && /^w[123]$/.test(it.type) && it.status !== 'done' && !it.resend;
          html += '<button type="button" class="wk-it ic-go' + (it._pend ? ' pend' : '') + '"' + (movable ? ' draggable="true" data-move="' + esc(it.event.tok8 + '|' + it.type) + '"' : '') + ' data-d="' + di + '" data-id="' + esc(it.id) + '"><span class="wk-t">' + (it.kind === 'call' ? '📞 ' : it.kind === 'send' ? '💬 ' : '') + esc(rowLabel(it)) + '</span>' + (why ? '<span class="wk-why">' + esc(why) + '</span>' : '') + '<div class="wk-n">' + n + '</div>' + cntHtml(it, st) + metaHtml(it) + '<span class="wk-s ' + st.c + '">' + esc(st.t) + (st.f ? ' · <span class="wk-s bad">' + esc(st.f) + '</span>' : '') + '</span></button>';
        });
        html += '</div>';
      });
      html += '</section>';
    });
    html += '</div><p class="wk-note">' + (live ? '● חי ' + esc(hm(live.at)) + ' · ' : '') + 'תכנון עודכן ' + esc(hm(plan.at)) + ' · לחיצה על שם אירוע = כל הנתונים · על שורה = נוסח ומי קיבל · גרירת גל ליום אחר = שינוי תאריך · גרירת אירוע מעל אחר = סדר עדיפות</p>';
    root.innerHTML = html;
  }

  function sheet(title, body) {
    var bg = document.createElement('div'); bg.className = 'wk-bg ic-dlg-bg';
    bg.innerHTML = '<div class="wk-sh ic-dlg ic-dlg-wide" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><header class="ic-dlg-h"><b class="ic-dlg-t">' + esc(title) + '</b><button type="button" class="ic-dlg-x" aria-label="סגירה">✕</button></header><div class="wk-bd ic-dlg-b">' + body + '</div></div>';
    var close = function () { bg.remove(); document.removeEventListener('keydown', onKey); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    bg.querySelector('header button').addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bg);
    bg.querySelector('header button').focus();
    return bg.querySelector('.wk-bd');
  }

  /* 16/11 (Richard): the message as the guest sees it — the event's picture or video on top, the wording, the buttons —
     and under it what the system answers at each step after the guest replies (the same texts the handler sends). */
  function bubble(o) {
    return '<div class="wk-wa"><div class="wk-bub">' + (o.media || '') + (o.header ? '<b>' + esc(o.header) + '</b>\n' : '') + esc(o.body || '') + (o.footer ? '<small>' + esc(o.footer) + '</small>' : '') + '</div>' +
      (o.buttons && o.buttons.length ? '<div class="wk-wbt">' + o.buttons.map(function (b) { return '<span>' + esc(b) + '</span>'; }).join('') + '</div>' : '') + '</div>';
  }
  function mediaHtml(t, media) {
    var f = String((t && t.header_format) || '');
    if (f !== 'IMAGE' && f !== 'VIDEO') return '';
    var safe = function (u) { return /^https:\/\/[a-z0-9.-]+\//i.test(String(u || '')) ? String(u) : ''; };
    var v = media && safe(media.video), im = media && safe(media.image);
    if (f === 'VIDEO' && v) return '<video class="wk-med" src="' + esc(v) + '" controls preload="metadata" playsinline></video>';
    if (im) return '<img class="wk-med" src="' + esc(im) + '" alt="ההזמנה שנשלחת" loading="lazy">';
    if (v) return '<video class="wk-med" src="' + esc(v) + '" controls preload="metadata" playsinline></video>';
    return '<div class="wk-med wk-nomed">' + (f === 'VIDEO' ? 'סרטון' : 'תמונה') + ' · לא נמצא קובץ לאירוע</div>';
  }
  function msgHtml(t, expected, media) {
    if (!t || t.missing) return '<p class="wk-tn">' + esc((t && t.name) || '') + ' · הנוסח לא נמצא במטא</p>';
    var hdr = /^\[/.test(String(t.header || '')) ? '' : t.header;
    return '<p class="wk-tn">' + esc(t.name) + (expected ? ' · צפוי' : '') + ' · ' + esc(t.category || '') + ' · ' + esc(t.status || '') + '</p>' +
      bubble({ media: mediaHtml(t, media), header: hdr, body: t.body, footer: t.footer, buttons: t.buttons });
  }
  function flowHtml(flow) {
    if (!flow || !flow.length) return '';
    return '<div class="wk-h">מה קורה אחרי שהאורח עונה</div><ol class="wk-flow">' + flow.map(function (s) {
      return '<li><div class="wk-when">' + esc(s.when) + '</div>' + (s.msgs || []).map(function (m) { return bubble({ body: m.text, buttons: m.buttons }); }).join('') + (s.note ? '<p class="wk-note">' + esc(s.note) + '</p>' : '') + '</li>';
    }).join('') + '</ol>';
  }

  function open(di, id) { return openIt(plan.days[di], id); }
  function openIt(day, id) {
    if (!day) return; var it = (day.items || []).filter(function (x) { return x.id === id; })[0]; if (!it) return;
    var kindKey = it.kind === 'send' ? it.type : it.kind;
    var st = statusOf(it, day);
    if (it.type === 'board' && it.manual) { openJob(it, day, st); return; }
    var title = rowLabel(it) + (it.event && it.event.name && it.kind !== 'lead_sends' ? ' · ' + it.event.name : '');
    var kv = '<dl class="wk-kv"><dt>יום</dt><dd>' + esc(day.dow_he + ' ' + dm(day.day)) + (it.time_hm ? ' · ' + esc(it.time_hm) : '') + '</dd>' +
      (it.total_sent != null && it.of ? '<dt>בסך הכל</dt><dd>' + num(it.total_sent) + ' מתוך ' + num(it.of) + (it.left != null ? ' · נשארו ' + num(it.left) : '') + '</dd>' : '') + '<dt>' + (it.kind === 'call' ? 'חויגו' : 'נשלחו היום') + '</dt><dd>' + num(it.done_n) + (it.planned_n ? ' מתוך ' + num(it.planned_n) : '') + (it.of && it.of !== it.planned_n ? ' (קהל ' + num(it.of) + ')' : '') + '</dd>' +
      (it.kind === 'send' && it.delivered_n != null && it.done_n ? '<dt>נמסרו</dt><dd>' + num(it.delivered_n) + '</dd>' : '') +
      (it.failed_n ? '<dt>נכשלו</dt><dd>' + num(it.failed_n) + '</dd>' : '') +
      (it.resend ? '<dt>שליחה חוזרת</dt><dd>' + num(it.resend_n) + ' אורחים שההודעה מ-' + esc(dm(it.due)) + ' לא הגיעה אליהם</dd>' : '') +
      (it.kind === 'call' ? '<dt>ענו</dt><dd>' + num(it.answered || 0) + '</dd>' : '') +
      '<dt>מצב</dt><dd>' + esc(st.t + (st.f ? ' · ' + st.f : '')) + '</dd>' + (it.reason_he ? '<dt>למה</dt><dd>' + esc(it.reason_he) + '</dd>' : '') + '</dl>';
    var bd = sheet(title, kv + '<div class="wk-more"><p class="wk-note">טוען נוסח ונמענים…</p></div>');
    var more = bd.querySelector('.wk-more');
    if (it.kind === 'call') { more.innerHTML = '<a class="wk-a" href="admin.html?view=calls">למוקד השיחות, עם הקלטות ותמלולים <svg class="ic-chev ic-chev-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5 12 15l5.5-5.5"/></svg></a>'; return; }
    if (it.kind === 'lead_sends') { more.innerHTML = '<a class="wk-a" href="inbox.html">לאינבוקס של נועה <svg class="ic-chev ic-chev-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5 12 15l5.5-5.5"/></svg></a>'; return; }
    var tok = it.event && it.event.tok8; if (!tok) { more.innerHTML = ''; return; }
    var bp = boards[tok] ? Promise.resolve(boards[tok]) : post('send-board', { token: tok }).then(function (b) { if (b) boards[tok] = b; return b; });
    bp.then(function (b) {
      var ev = b && (b.events || [])[0]; var row = ev && (ev.types || []).filter(function (t) { return t.key === it.type; })[0];
      var names = row && row.templates ? Object.keys(row.templates).sort(function (x, y) { return row.templates[y] - row.templates[x]; }) : [];
      var expected = false;
      if (!names.length && EXPECT[it.type]) { names = [EXPECT[it.type]]; expected = true; }
      var need = names.filter(function (n) { return !texts[n]; });
      var askMedia = !(tok in medias);
      var tp = need.length || askMedia ? post('template-text', { names: need, tok8: tok }).then(function (r) { if (r && r.templates) Object.keys(r.templates).forEach(function (k) { texts[k] = r.templates[k]; }); if (r) { medias[tok] = r.media || null; if (r.flow) flow = r.flow; } }) : Promise.resolve();
      return tp.then(function () {
        var h = '';
        if (names.length) {
          h += '<div class="wk-h">הנוסח' + (names.length > 1 ? ' · ' + names.length + ' גרסאות לפי האורח' : '') + '</div>';
          names.slice(0, 3).forEach(function (n) { h += (row && row.templates[n] ? '<p class="wk-tn">' + num(row.templates[n]) + ' הודעות</p>' : '') + msgHtml(texts[n], expected, medias[tok]); });
          /* the reply flow belongs to messages that ask for an answer: the ones with buttons */
          if (names.some(function (n) { return texts[n] && texts[n].buttons && texts[n].buttons.length > 1; })) h += flowHtml(flow);
        } else h += '<p class="wk-note">אין נוסח רשום להודעה הזאת.</p>';
        var ppl = row && row.people;
        if (ppl) {
          var tabs = Object.keys(BUCKET_HE).filter(function (k) { return ppl[k] && ppl[k].length; });
          if (tabs.length) {
            h += '<div class="wk-h">מי קיבל</div><div class="wk-tabs">' + tabs.map(function (k, i) { return '<button type="button" class="ic-chip" data-b="' + k + '" aria-pressed="' + (i === 0) + '">' + esc(BUCKET_HE[k]) + ' ' + ppl[k].length + '</button>'; }).join('') + '</div><ul class="wk-pl"></ul>';
          }
          more.innerHTML = h;
          var ul = more.querySelector('.wk-pl');
          var show = function (k) {
            if (!ul) return;
            ul.innerHTML = ppl[k].slice(0, 300).map(function (p) { return '<li><span>' + esc(p.name || p.phone) + '</span><span>' + esc(p.reason_he || p.why || hm(p.at)) + '</span></li>'; }).join('');
            more.querySelectorAll('.wk-tabs button').forEach(function (bt) { bt.setAttribute('aria-pressed', String(bt.dataset.b === k)); });
          };
          if (tabs.length) show(tabs[0]);
          more.querySelectorAll('.wk-tabs button').forEach(function (bt) { bt.addEventListener('click', function () { show(bt.dataset.b); }); });
        } else more.innerHTML = h;
        more.insertAdjacentHTML('beforeend', '<a class="wk-a" href="clients.html">ללקוחות · התקדמות השליחות בניהול האירוע <svg class="ic-chev ic-chev-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5 12 15l5.5-5.5"/></svg></a>');
      });
    }).catch(function () { more.innerHTML = '<p class="wk-note">לא הצלחתי לטעון את הפרטים.</p>'; });
  }

  var PLAN_HE = { basic: 'בסיס', pro: 'פרמיום', premium: 'הכל כלול' };
  function openEvent(tok) {
    var e = info[tok] || {};
    var bd = sheet((e.occasion ? e.occasion + ' · ' : '') + (e.name || tok), '<p class="wk-note">טוען…</p>');
    post('board-event', { tok8: tok }).then(function (d) {
      if (!d || !d.ok) { bd.innerHTML = '<p class="wk-note">לא הצלחתי לטעון.</p>'; return; }
      var st = d.stats || {}, w = d.waves || {};
      bd.innerHTML = '<dl class="wk-kv">' +
        '<dt>לקוח</dt><dd>' + esc(d.client) + (d.client_phone ? ' · <span dir="ltr">' + esc(String(d.client_phone).replace(/^972/, '0')) + '</span>' : '') + '</dd>' +
        '<dt>מתי</dt><dd>' + esc(dm(d.date)) + (d.time ? ' · ' + esc(d.time) : '') + '</dd>' +
        '<dt>איפה</dt><dd>' + esc([d.venue, d.city].filter(Boolean).join(', ')) + '</dd>' +
        '<dt>חבילה</dt><dd>' + esc(PLAN_HE[d.plan] || d.plan || '') + (d.paid ? '' : ' · לא שולם') + (d.cancelled ? ' · בוטל' : '') + '</dd>' +
        '<dt>מצב</dt><dd>' + (d.hold ? '⏸ מוחזק' + (d.holdtill ? ' עד ' + esc(dm(d.holdtill)) : '') : 'פעיל') + (d.order >= 0 ? ' · מקום ' + (d.order + 1) + ' בתור' : '') + (d.prio_share ? ' · עד ' + d.prio_share + ' ביום' : '') + '</dd>' +
        '<dt>מוזמנים</dt><dd>' + num(st.guests) + '</dd>' +
        '<dt>מגיעים</dt><dd>' + num(st.coming) + ' (' + num(st.diners) + ' סועדים)</dd>' +
        '<dt>לא מגיעים</dt><dd>' + num(st.not) + '</dd><dt>אולי</dt><dd>' + num(st.maybe) + '</dd><dt>מתלבטים</dt><dd>' + num(st.none) + '</dd>' +
        (st.scheduled ? '<dt>מתוזמן לשליחה</dt><dd>' + num(st.scheduled) + '</dd>' : '') +   /* 29/11: nothing sent yet (worker/scheduled.js) */
        (st.tables ? '<dt>עם שולחן</dt><dd>' + num(st.tables) + '</dd>' : '') +
        '<dt>גלים</dt><dd>' + ['1', '2', '3'].filter(function (k) { return w[k]; }).map(function (k) { return 'גל ' + k + ': ' + dm(w[k]); }).join(' · ') + '</dd></dl>' +
        (d.custom && d.custom.text ? '<div class="wk-h">נוסח ההזמנה האישי · ' + esc(d.custom.status || '') + '</div><div class="wk-msg">' + esc(d.custom.text) + '</div>' : '') +
        '<a class="wk-a" href="' + esc(d.links.dashboard) + '" target="_blank" rel="noopener">לדשבורד המלא של האירוע <svg class="ic-chev ic-chev-go" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 9.5 12 15l5.5-5.5"/></svg></a>';
    });
  }
  function toast(t) { var el = document.createElement('div'); el.className = 'wk-toast'; el.textContent = t; document.body.appendChild(el); setTimeout(function () { el.remove(); }, 3500); }
  var drag = null;
  function wireDnd() {
    root.addEventListener('dragstart', function (e) {
      var it = e.target.closest && e.target.closest('[data-move]'), ev = !it && e.target.closest && e.target.closest('.wk-ev[data-tok]');
      if (it) drag = { kind: 'move', key: it.dataset.move, el: it }; else if (ev) drag = { kind: 'order', tok: ev.dataset.tok, day: ev.dataset.d, el: ev }; else return;
      drag.el.classList.add('wk-drag'); try { e.dataTransfer.setData('text/plain', 'x'); e.dataTransfer.effectAllowed = 'move'; } catch (x) {}
      e.stopPropagation();
    });
    root.addEventListener('dragend', function () { if (drag) drag.el.classList.remove('wk-drag'); drag = null; root.querySelectorAll('.drop').forEach(function (x) { x.classList.remove('drop'); }); });
    root.addEventListener('dragover', function (e) {
      if (!drag) return; var tgt = drag.kind === 'move' ? e.target.closest('.wk-day') : e.target.closest('.wk-ev[data-tok]');
      if (!tgt || (drag.kind === 'order' && tgt.dataset.d !== drag.day)) return;
      e.preventDefault(); root.querySelectorAll('.drop').forEach(function (x) { if (x !== tgt) x.classList.remove('drop'); }); tgt.classList.add('drop');
    });
    root.addEventListener('drop', function (e) {
      if (!drag) return; e.preventDefault(); var d = drag;
      if (d.kind === 'move') {
        var day = e.target.closest('.wk-day'); if (!day) return; var date = day.dataset.day, p = d.key.split('|'), en = info[p[0]] || {};
        var key = p[0] + '|' + p[1], id = d.el.dataset.id, srcIt = null;
        (plan.days || []).forEach(function (dd) { (dd.items || []).forEach(function (it) { if (it.id === id) srcIt = it; }); });
        if (srcIt && srcIt.day === date) return;
        pend[key] = { date: date, at: Date.now(), n: srcIt ? srcIt.planned_n : 0, of: srcIt ? srcIt.of : null }; pendSave();
        applyPending(); render();
        post('board-move', { tok8: p[0], type: p[1], date: date }).then(function (r) {
          var ERR = { 'after-event': 'אחרי תאריך האירוע', 'date-in-past': 'תאריך שעבר', shabbat: 'שבת', 'out-of-order': 'הסדר בין הגלים נשבר (גל 1 לפני גל 2)', 'already-sent': 'הגל כבר יצא', 'extra-not-paid': 'שליחה נוספת לא שולמה' };
          if (r && r.ok) { toast((SHORT[p[1]] || p[1]) + ' של ' + (en.name || p[0]) + ' הועבר ל-' + dm(date)); }
          else { delete pend[key]; pendSave(); toast('לא הועבר: ' + (r && ERR[r.error] || (r && r.error) || 'שגיאה')); load(); }
        });
      } else {
        var tgt = e.target.closest('.wk-ev[data-tok]'); if (!tgt || tgt.dataset.tok === d.tok) return;
        var col = tgt.closest('.wk-day'); var toks = Array.prototype.map.call(col.querySelectorAll('.wk-ev[data-tok]'), function (x) { return x.dataset.tok; }).filter(function (t) { return t !== d.tok; });
        toks.splice(toks.indexOf(tgt.dataset.tok), 0, d.tok);
        post('board-order', { order: toks }).then(function (r) {
          if (r && r.ok) { tgt.parentNode.insertBefore(d.el, tgt); toast('סדר העדיפות נשמר: ' + toks.map(function (t) { return (info[t] || {}).name || t; }).join(' > ')); }
          else toast('הסדר לא נשמר');
        });
      }
    });
  }
  /* ── 29/12 the "+": an added send, in three short steps (event → message and day → who), a summary line before saving ── */
  function openJob(it, day, st) {
    var j = it.manual;
    var kv = '<dl class="wk-kv"><dt>אירוע</dt><dd>' + esc(j.name) + '</dd><dt>הודעה</dt><dd>' + esc(j.kind_he) + '</dd><dt>למי</dt><dd>' + esc(j.who_he) + '</dd>' +
      '<dt>יום</dt><dd>' + esc(day.dow_he + ' ' + dm(day.day)) + '</dd><dt>מתוכנן</dt><dd>' + num(it.planned_n) + '</dd><dt>נשלחו</dt><dd>' + num(it.done_n) + '</dd>' +
      (it.delivered_n != null ? '<dt>נמסרו</dt><dd>' + num(it.delivered_n) + '</dd>' : '') + '<dt>נכשלו</dt><dd>' + num(it.failed_n) + '</dd>' +
      '<dt>מצב</dt><dd>' + esc(st.t) + '</dd>' + (j.meta_he ? '<dt>אישור מטא</dt><dd>' + esc(j.meta_he) + '</dd>' : '') +
      (j.why_he || it.reason_he ? '<dt>למה</dt><dd>' + esc(j.why_he || it.reason_he) + '</dd>' : '') +
      (j.by ? '<dt>נוספה על ידי</dt><dd>' + esc(String(j.by).split(' (')[0]) + (j.at ? ' · ' + esc(dm(String(j.at).slice(0, 10))) + ' ' + esc(hm(j.at)) : '') + '</dd>' : '') + '</dl>';
    var body = kv + (j.text ? '<div class="wk-h">הנוסח</div>' + bubble({ body: j.text }) : '') +
      (j.can_cancel ? '<p class="wk-bserr" data-err hidden></p><div class="wk-bsf"><button type="button" class="ic-btn ic-btn-danger" data-cancel>ביטול השליחה</button></div>' : '');
    var bd = sheet(j.kind_short + ' · ' + j.name, body), btn = bd.querySelector('[data-cancel]');
    if (!btn) return;
    var armed = false;
    btn.addEventListener('click', function () {
      if (!armed) { armed = true; btn.textContent = 'לבטל את השליחה? לחיצה נוספת מבטלת'; return; }
      btn.disabled = true; btn.textContent = 'מבטל…';
      post('board-send', { action: 'cancel', id: j.id }).then(function (r) {
        if (r && r.ok) { bs.jobs = bs.jobs.filter(function (x) { return x.id !== j.id; }); mergeJobs(); render(); bd.parentNode.querySelector('header button').click(); return; }
        var e = bd.querySelector('[data-err]'); e.hidden = false; e.textContent = (r && r.he) || 'הביטול לא נשמר. נסו שוב'; btn.disabled = false; btn.textContent = 'ביטול השליחה'; armed = false;
      });
    });
  }
  function openAdd(presetDay) {
    var S = { step: 1, preset: presetDay || '', day: '', events: null, ev: null, info: null, kind: '', text: '', rule: '', ids: {}, q: '', pv: null, err: '', busy: false, moved: false };
    var bd = sheet('הוספת שליחה', '<div class="wk-bs"><p class="wk-note">טוען…</p></div>'), box = bd.querySelector('.wk-bs');
    var closeIt = function () { var x = bd.parentNode.querySelector('header button'); if (x) x.click(); };
    var DOWS = ["א'", "ב'", "ג'", "ד'", "ה'", "ו'", 'שבת'];
    var dayName = function (iso) { var d = new Date(iso + 'T12:00:00Z'); return 'יום ' + DOWS[d.getUTCDay()] + ' ' + dm(iso); };
    var msgOf = function (k) { return ((S.info && S.info.messages) || []).filter(function (m) { return m.key === k; })[0] || null; };
    var idList = function () { return Object.keys(S.ids).filter(function (k) { return S.ids[k]; }); };
    var step2ok = function () { return !!(S.kind && S.day && (S.kind !== 'custom' || S.text.trim().length >= 20)); };
    var pickDay = function () {
      var m = msgOf(S.kind), days = (m && m.days) || []; S.moved = false;
      if (days.indexOf(S.day) >= 0) return;
      if (S.preset && days.indexOf(S.preset) >= 0) { S.day = S.preset; return; }
      S.day = days[0] || ''; S.moved = !!(S.preset && S.day);
    };
    var head = function (n, q, crumb) { return '<p class="wk-bsstep">שלב ' + n + ' מתוך 3</p>' + (crumb ? '<p class="wk-bscrumb">' + esc(crumb) + '</p>' : '') + '<h3 class="wk-bsq">' + esc(q) + '</h3>'; };
    var guestsHtml = function () {
      var q = S.q.trim(), one = S.rule === 'one';
      var list = ((S.info && S.info.guests) || []).filter(function (g) { return !q || String(g.name).indexOf(q) >= 0 || String(g.tail).indexOf(q) >= 0; });
      if (!list.length) return '<p class="wk-note">לא נמצא אורח</p>';
      return list.slice(0, 300).map(function (g) {
        return '<label class="wk-bsg"><input type="' + (one ? 'radio' : 'checkbox') + '" name="wk-bsg" data-g="' + esc(g.id) + '"' + (S.ids[g.id] ? ' checked' : '') + '><span>' + esc(g.name) + '</span>' + (g.failed ? '<em>נכשלה</em>' : '') + '<small>' + esc(g.tail) + '</small></label>';
      }).join('') + (list.length > 300 ? '<p class="wk-note">מוצגים 300 הראשונים. חפשו בשם כדי לצמצם</p>' : '');
    };
    var sumHtml = function () {
      if (S.err) return '<p class="wk-bserr">' + esc(S.err) + '</p>';
      if (S.pv) return '<div class="wk-bssum" data-sum>' + esc(S.pv.summary) + '<small>' + esc(S.pv.note || '') + '</small></div>';
      return '<div class="wk-bssum" data-sum><small>' + (S.rule ? (S.rule === 'pick' || S.rule === 'one') && !idList().length ? 'בחרו אורח מהרשימה' : 'בודק…' : 'בחרו למי לשלוח') + '</small></div>';
    };
    var drawSum = function () {
      var el = box.querySelector('[data-sumbox]'); if (el) el.innerHTML = sumHtml();
      var sv = box.querySelector('[data-save]'); if (sv) { sv.disabled = !S.pv || S.busy; sv.textContent = S.busy ? 'שומר…' : 'שמירה'; }
    };
    var seq = 0;
    var preview = function () {
      S.pv = null; S.err = ''; var my = ++seq;
      if (!S.rule || ((S.rule === 'pick' || S.rule === 'one') && !idList().length)) { drawSum(); return; }
      drawSum();
      post('board-send', { action: 'preview', tok8: S.ev.tok8, kind: S.kind, rule: S.rule, day: S.day, text: S.text, ids: idList() }).then(function (r) {
        if (my !== seq) return;
        if (r && r.ok) S.pv = r; else S.err = (r && r.he) || 'לא הצלחתי לבדוק. נסו שוב בעוד רגע';
        drawSum();
      });
    };
    var draw = function () {
      var h = '';
      if (S.step === 1) {
        h = head(1, 'לאיזה אירוע?', S.preset ? 'שליחה ל' + dayName(S.preset) : '');
        if (!S.events) h += '<p class="wk-note">טוען אירועים…</p>';
        else if (!S.events.length) h += '<p class="wk-note">אין אירוע פתוח שאפשר לשלוח לו.</p>';
        else {
          var q = S.q.trim();
          if (S.events.length > 8) h += '<input class="ic-input" type="search" data-q placeholder="חיפוש אירוע" value="' + esc(S.q) + '" aria-label="חיפוש אירוע">';
          h += '<div class="wk-bsl" data-list>' + S.events.filter(function (e) { return !q || String(e.name).indexOf(q) >= 0; }).map(function (e) {
            return '<button type="button" class="ic-opt" data-ev="' + esc(e.tok8) + '"><b>' + esc(e.name) + '</b><span>' + esc([e.occasion, 'אירוע ' + dm(e.date)].filter(Boolean).join(' · ')) + '</span></button>';
          }).join('') + '</div>';
        }
        if (S.err) h += '<p class="wk-bserr">' + esc(S.err) + '</p>';
      } else if (S.step === 2) {
        h = head(2, 'איזו הודעה?', S.ev.name);
        h += '<div class="wk-bsl">' + ((S.info && S.info.messages) || []).map(function (m) {
          return '<button type="button" class="ic-opt" data-kind="' + esc(m.key) + '" aria-pressed="' + (S.kind === m.key) + '"' + (m.days && m.days.length ? '' : ' disabled') + '><b>' + esc(m.he) + '</b><span>' + esc(m.days && m.days.length ? m.note : 'אין יום פתוח להודעה הזו לפני האירוע') + '</span></button>';
        }).join('') + '</div>';
        if (S.kind === 'custom') h += '<label class="ic-field"><span class="ic-label">הנוסח</span><textarea class="ic-textarea" data-text maxlength="900" rows="5" placeholder="מה לכתוב לאורחים">' + esc(S.text) + '</textarea><p class="ic-hint" data-cnt></p></label>';
        if (S.kind) {
          var m2 = msgOf(S.kind);
          h += '<h3 class="wk-bsq">באיזה יום?</h3><div class="wk-bsdays">' + ((m2 && m2.days) || []).slice(0, 14).map(function (d) {
            return '<button type="button" class="ic-chip' + (S.day === d ? ' is-on' : '') + '" data-day="' + d + '" aria-pressed="' + (S.day === d) + '">' + esc(dayName(d).replace('יום ', '')) + '</button>';
          }).join('') + '</div>' + (S.moved ? '<p class="ic-hint">' + (S.kind === 'custom' ? 'נוסח חדש צריך אישור של מטא, ולכן אפשר לתזמן אותו רק ממחר. נבחר היום הקרוב.' : 'היום שנבחר לא פתוח להודעה הזו. נבחר היום הקרוב.') + '</p>' : '');
        }
        h += '<div class="wk-bsf"><button type="button" class="ic-btn ic-btn-secondary" data-back>חזרה</button><button type="button" class="ic-btn ic-btn-primary" data-next' + (step2ok() ? '' : ' disabled') + '>המשך</button></div>';
      } else if (S.step === 3) {
        var c = (S.info && S.info.counts) || {}, m3 = msgOf(S.kind);
        h = head(3, 'למי לשלוח?', [S.ev.name, m3 && m3.short, dayName(S.day)].filter(Boolean).join(' · '));
        var o = function (k, t, sub, dis) { return '<button type="button" class="ic-opt" data-rule="' + k + '" aria-pressed="' + (S.rule === k) + '"' + (dis ? ' disabled' : '') + '><b>' + esc(t) + '</b><span>' + esc(sub) + '</span></button>'; };
        h += '<div class="wk-bsl">' + o('all', 'כל האורחים', num(c.all) + ' אורחים' + (c.declined ? ' · בלי ' + num(c.declined) + ' שענו שלא מגיעים' : ''), !c.all) +
          o('failed', 'רק מי שההודעה אליו נכשלה', c.failed ? num(c.failed) + ' אורחים' + (c.dead ? ' · ' + num(c.dead) + ' מספרים שנפסלו סופית לא מקבלים' : '') : 'אין כרגע אורחים שההודעה אליהם נכשלה', !c.failed) +
          o('pick', 'אורחים שאבחר', 'סימון מהרשימה') + o('one', 'אורח אחד', 'בחירה מהרשימה') + '</div>';
        if (S.rule === 'pick' || S.rule === 'one') h += '<input class="ic-input" type="search" data-q placeholder="חיפוש לפי שם" value="' + esc(S.q) + '" aria-label="חיפוש אורח"><div class="wk-bsl" data-list>' + guestsHtml() + '</div>';
        h += '<div data-sumbox>' + sumHtml() + '</div>';
        h += '<div class="wk-bsf"><button type="button" class="ic-btn ic-btn-secondary" data-back>חזרה</button><button type="button" class="ic-btn ic-btn-primary" data-save disabled>שמירה</button></div>';
      } else {
        h = '<div class="wk-bsok"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg><div><h3 class="wk-bsq">השליחה נשמרה</h3><p class="wk-note">' +
          (S.done.kind === 'custom' ? 'הנוסח נשלח לאישור מטא. על הלוח היא מסומנת "ממתין לאישור" ויוצאת רק אחרי שהנוסח אושר.' : 'היא על הלוח, ביום שלה, ויוצאת בחלון השליחה.') + ' אפשר לבטל אותה מהלוח עד שהיא מתחילה לצאת.</p></div></div>' +
          '<div class="wk-bssum">' + esc(S.doneSum) + '</div><div class="wk-bsf"><button type="button" class="ic-btn ic-btn-primary" data-close>סגירה</button></div>';
      }
      box.innerHTML = h;
      var cnt = box.querySelector('[data-cnt]'); if (cnt) cnt.textContent = S.text.trim().length + ' מתוך 900 תווים · לפחות 20 · בלי קישורים חיצוניים';
      if (S.step === 3) drawSum();
    };
    box.addEventListener('click', function (e) {
      var t;
      if ((t = e.target.closest('[data-ev]'))) {
        S.ev = S.events.filter(function (x) { return x.tok8 === t.dataset.ev; })[0]; S.err = ''; S.q = ''; box.innerHTML = '<p class="wk-note">טוען את האירוע…</p>';
        post('board-send', { action: 'event', tok8: S.ev.tok8 }).then(function (r) {
          if (!r || !r.ok) { S.err = (r && r.he) || 'לא הצלחתי לטעון את האירוע. נסו שוב'; S.step = 1; draw(); return; }
          S.info = r; S.kind = ''; S.rule = ''; S.ids = {}; S.pv = null; S.step = 2; draw();
        });
        return;
      }
      if ((t = e.target.closest('[data-kind]'))) { S.kind = t.dataset.kind; pickDay(); draw(); if (S.kind === 'custom') { var ta = box.querySelector('[data-text]'); if (ta) ta.focus(); } return; }
      if ((t = e.target.closest('[data-day]'))) { S.day = t.dataset.day; S.moved = false; draw(); return; }
      if (e.target.closest('[data-back]')) { S.err = ''; S.q = ''; S.step -= 1; draw(); return; }
      if (e.target.closest('[data-next]')) { if (!step2ok()) return; S.step = 3; S.q = ''; draw(); preview(); return; }
      if ((t = e.target.closest('[data-rule]'))) { if (S.rule !== t.dataset.rule) S.ids = {}; S.rule = t.dataset.rule; S.q = ''; draw(); preview(); return; }
      if (e.target.closest('[data-close]')) { closeIt(); return; }
      if (e.target.closest('[data-save]')) {
        if (!S.pv || S.busy) return; S.busy = true; drawSum();
        post('board-send', { action: 'create', tok8: S.ev.tok8, kind: S.kind, rule: S.rule, day: S.day, text: S.text, ids: idList() }).then(function (r) {
          S.busy = false;
          if (!r || !r.ok || !r.job) { S.pv = null; S.err = (r && r.he) || 'השליחה לא נשמרה. נסו שוב בעוד רגע'; drawSum(); return; }
          bs.jobs.push(r.job); mergeJobs(); render();
          S.done = r.job; S.doneSum = r.summary || ''; S.step = 4; draw();
        });
      }
    });
    box.addEventListener('input', function (e) {
      var t = e.target;
      if (t.matches('[data-text]')) { S.text = t.value; var c = box.querySelector('[data-cnt]'); if (c) c.textContent = S.text.trim().length + ' מתוך 900 תווים · לפחות 20 · בלי קישורים חיצוניים'; var n = box.querySelector('[data-next]'); if (n) n.disabled = !step2ok(); return; }
      if (t.matches('[data-q]')) {
        S.q = t.value; var l = box.querySelector('[data-list]'); if (!l) return;
        if (S.step === 1) { var q = S.q.trim(); l.innerHTML = S.events.filter(function (x) { return !q || String(x.name).indexOf(q) >= 0; }).map(function (x) { return '<button type="button" class="ic-opt" data-ev="' + esc(x.tok8) + '"><b>' + esc(x.name) + '</b><span>' + esc([x.occasion, 'אירוע ' + dm(x.date)].filter(Boolean).join(' · ')) + '</span></button>'; }).join('') || '<p class="wk-note">לא נמצא אירוע</p>'; }
        else l.innerHTML = guestsHtml();
        return;
      }
    });
    box.addEventListener('change', function (e) {
      var t = e.target; if (!t.matches('[data-g]')) return;
      if (S.rule === 'one') S.ids = {};
      S.ids[t.dataset.g] = t.checked; preview();
    });
    post('board-send', { action: 'events' }).then(function (r) {
      if (!r || !r.ok) { S.events = []; S.err = (r && r.he) || 'לא הצלחתי לטעון את האירועים. נסו שוב בעוד רגע'; } else S.events = r.events || [];
      draw();
    });
  }
  /* 18/11 (Richard): when the board was last refreshed, when the next refresh is due, and a button to refresh now */
  var fr = { last: 0, next: 0, busy: false, ok: true };
  function frBar() {
    var el = document.getElementById('wk-fresh');
    if (!el && root && root.parentNode) {
      el = document.createElement('div'); el.id = 'wk-fresh';
      el.style.cssText = 'display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;font-size:.8rem;opacity:.85;margin:.2rem 0 .5rem';
      el.innerHTML = '<span data-fr-t></span><button type="button" class="ic-btn ic-btn-secondary ic-btn-sm" data-fr-now' + (hasIc() ? '' : ' style="font:inherit;font-size:.78rem;padding:.2rem .6rem;border:1px solid currentColor;border-radius:6px;background:transparent;color:inherit;cursor:pointer"') + '>עדכן עכשיו</button>';
      root.parentNode.insertBefore(el, root);
      el.querySelector('[data-fr-now]').addEventListener('click', function () { refreshNow(); });
    }
    return el;
  }
  function frTick() {
    var el = frBar(); if (!el) return;
    var t = el.querySelector('[data-fr-t]'), b = el.querySelector('[data-fr-now]'), now = Date.now();
    var clock = function (ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2); };
    var ago = fr.last ? Math.max(0, Math.round((now - fr.last) / 1000)) : null, left = fr.next ? Math.max(0, Math.round((fr.next - now) / 1000)) : null;
    var planAt = store && store.at ? ' · תכנון חושב ' + esc(hm(store.at)) : '';
    b.disabled = fr.busy; b.textContent = fr.busy ? 'מעדכן…' : 'עדכן עכשיו';
    t.innerHTML = (fr.last ? 'עדכון אחרון ' + clock(fr.last) + ' (לפני ' + (ago < 60 ? ago + ' שנ׳' : Math.floor(ago / 60) + ' דק׳') + ')' : 'טוען…') + planAt +
      (fr.busy ? '' : left === null ? '' : document.hidden ? '' : ' · העדכון הבא בעוד ' + left + ' שנ׳') + (fr.ok ? '' : ' · <b>העדכון האחרון לא הצליח, מוצג המצב הקודם</b>');
  }
  function load() {
    fr.busy = true; frTick();
    return Promise.all([getPlan().then(function (p) { fr.ok = !!(p && p.ok); if (p && p.ok) { plan = p; fr.last = Date.now(); } return plan ? loadInfo() : null; }), getLive(), getJobs()])
      .then(function () { applyPending(); mergeJobs(); render(); }, render)
      .then(function () { fr.busy = false; fr.next = Date.now() + 60000; frTick(); });
  }
  function refreshNow() { if (fr.busy) return Promise.resolve(); wantFresh = true; return load().then(function () { wantFresh = false; }, function () { wantFresh = false; }); }
  /* paging: draw from memory now; go to the network only when what we hold is older than a minute */
  function page() {
    if (!store) return load();
    plan = buildWeek(); applyPending(); mergeJobs(); render();
    loadInfo().then(render, function () {});
    if (Date.now() - store.t > 60000) load();
  }
  var timer = null;

  window.IshurWeek = {
    mount: function (el, o) {
      opt = o || {}; root = el; if (!root) return;
      if (!document.getElementById('wk-css')) { var s = document.createElement('style'); s.id = 'wk-css'; s.textContent = CSS + (hasIc() ? '' : LEGACY); document.head.appendChild(s); }
      root.classList.add('wk');
      if (!root.dataset.wired) {
        root.dataset.wired = '1';
        root.addEventListener('click', function (e) { var n = e.target.closest('.wk-evb'); if (n) { openEvent(n.dataset.tok); return; } var b = e.target.closest('.wk-it'); if (b) open(Number(b.dataset.d), b.dataset.id); });
        wireDnd();
        root.addEventListener('click', function (e) {
          var v = e.target.closest('.wk-seg [data-view]'); if (v) {   /* scoped: the admin page has its own data-view ancestors */ view = v.dataset.view; try { localStorage.setItem('wk_view', view); } catch (x) {} page(); return; }
          var ad = e.target.closest('[data-add]'); if (ad) { if (!ad.disabled) openAdd(ad.dataset.add); return; }
          var c = e.target.closest('[data-goday]');
          if (c) { openDay(c.dataset.goday); return; }
          var a = e.target.closest('.wk-arr'); if (!a) return; var w = Number(a.dataset.w);
          if (view === 'month') monthOff = w === 0 ? 0 : monthOff + w; else weekOff = w === 0 ? 0 : weekOff + w;
          page();
        });
        /* trackpad: a horizontal swipe pages the week (RTL: swipe toward the left = earlier) */
        var wheelAcc = 0, wheelAt = 0;
        root.addEventListener('wheel', function (e) {
          if (Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5) return;
          var now = Date.now(); if (now - wheelAt > 400) wheelAcc = 0; wheelAt = now; wheelAcc += e.deltaX;
          if (Math.abs(wheelAcc) > 140) { if (view === 'month') monthOff += wheelAcc > 0 ? -1 : 1; else weekOff += wheelAcc > 0 ? -1 : 1; wheelAcc = 0; e.preventDefault(); page(); }
        }, { passive: false });
        root.innerHTML = '<div class="wk-empty">טוען את השבוע…</div>';
      }
      boards = {};
      if (!timer) {
        timer = setInterval(function () { if (document.hidden || document.querySelector('.wk-bg') || fr.busy) return; if (Date.now() >= fr.next) load(); }, 1000);
        setInterval(frTick, 1000);
        /* coming back to the tab refreshes at once instead of waiting for the next minute */
        document.addEventListener('visibilitychange', function () { if (!document.hidden && !fr.busy && Date.now() >= fr.next) load(); });
      }
      /* every page load: the saved copy at once, then a real recompute in the background */
      return load().then(function () { return refreshNow(); });
    }
  };
})();
