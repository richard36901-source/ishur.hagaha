try { sessionStorage.setItem('ishur_in', '1'); } catch (e) {}   /* 09/12 the person is inside: admin.html no longer sends them to their home page */
/* ==========================================================================
   legacy API (go.ishur.io/api/v1/admin) key: ish_live_adm_7Q2xK9pVr4TzW8mNc3Lb
   The management rail (next/ copy): since 28/11 a sidebar on the right with the five sections, and a strip on
   top of the content with the section's parts + the ☰ corner, so Richard moves between everything in one
   click — including the master sheet and Make. Injected from one file so
   adding a page later is a single script tag.
   ========================================================================== */
(function () {
  var SHEET_URL = 'https://docs.google.com/spreadsheets/d/1VAHaP32Jt2MDmyca_TDqOddpomnUxDd47ePSAyOFG-Q/edit#gid=1641117145';
  var MAKE_URL = 'https://eu1.make.com/577708/scenarios?folder=379970';
  /* the business rulebook lives in Linear — the single source of truth for
     rules, prices and procedures. Auth-protected, so safe to link publicly. */
  var RULES_URL = 'https://linear.app/autoscalehq/document/512a25e395bc';

  /* one icon set, one stroke weight — drawn, not emoji */
  var ic = {
    /* 16/11: each section its own icon, so the phone tab bar reads at a glance */
    sales: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
    people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.300 3.600-5 6.500-5s5.500 1.700 6.500 5"/><path d="M16 4.800a3.500 3.500 0 0 1 0 6.400"/><path d="M18.500 15.300c1.600.800 2.600 2.300 3 4.700"/></svg>',
    host: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.500" y="5" width="17" height="15.500" rx="2.500"/><path d="M3.500 10h17M8 3v4M16 3v4"/><path d="M9 15l2 2 4-4"/></svg>',
    board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M3 9h18M9 21V9"/></svg>',
    inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5z"/></svg>',
    calls: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .8 2.9a2 2 0 0 1-.5 2.1L8.1 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.4 1.9.7 2.9.8a2 2 0 0 1 1.6 2z"/></svg>',
    sheet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M3 9h18M3 15h18M12 3v18"/></svg>',
    make: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5z"/></svg>',
    site: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/></svg>',
    out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 5h5v5M19 5l-8 8M19 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-11A1.5 1.5 0 0 1 6.5 6H11"/></svg>',
    flow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3" width="7" height="5.5" rx="1.6"/><rect x="14.5" y="3" width="7" height="5.5" rx="1.6"/><rect x="8.5" y="15.5" width="7" height="5.5" rx="1.6"/><path d="M6 8.5v2.6a1.8 1.8 0 0 0 1.8 1.8h8.4A1.8 1.8 0 0 0 18 11.1V8.5M12 12.9v2.6"/></svg>',
    rules: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M9 7h7M9 11h7"/></svg>',
    brain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4a3.5 3.5 0 0 0-3.5 3.5c-2 .4-3.5 2-3.5 4a4 4 0 0 0 2.6 3.8A3.6 3.6 0 0 0 11 20h1"/><path d="M12 4a3.5 3.5 0 0 1 3.5 3.5c2 .4 3.5 2 3.5 4a4 4 0 0 1-2.6 3.8A3.6 3.6 0 0 1 13 20h-1"/><path d="M12 4v16"/></svg>',
    ads: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    ops: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="5" rx="2.5"/><circle cx="8" cy="7.5" r="1.4" fill="currentColor" stroke="none"/><rect x="3" y="14" width="18" height="5" rx="2.5"/><circle cx="16" cy="16.5" r="1.4" fill="currentColor" stroke="none"/></svg>',
  };

  /* 29/12 Richard: "הבר למטה אולי כמו באינסטגרם". The lit slot of the phone bar shows the full form of its icon (the outline
     stays for the others and for the computer's rail). Keyed by the icon itself, so the list of sections is not touched.
     The rising line and the three dots have nothing to fill: they get a heavier line / bigger dots. */
  var SF = '<svg class="sf" viewBox="0 0 24 24" aria-hidden="true" ';
  var icOn = [
    [ic.ads, SF + 'fill="currentColor"><rect x="2.2" y="9.500" width="3.6" height="9.500" rx="1"/><rect x="8.200" y="3.500" width="3.600" height="15.500" rx="1"/><rect x="14.200" y="12.500" width="3.600" height="6.500" rx="1"/><rect x="1.500" y="19.100" width="21" height="1.900" rx=".95"/></svg>'],
    [ic.sales, SF + 'fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>'],
    [ic.people, SF + 'fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c1-3.300 3.600-5 6.500-5s5.500 1.700 6.500 5z"/><path fill="none" d="M16 4.800a3.500 3.500 0 0 1 0 6.400"/><path fill="none" d="M18.500 15.300c1.600.800 2.600 2.300 3 4.700"/></svg>'],
    [ic.calls, ic.calls.replace('<svg ', '<svg class="sf" aria-hidden="true" ').replace('fill="none"', 'fill="currentColor"')],
    [ic.host, SF + 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3.500" y="5" width="17" height="15.500" rx="2.500"/><path d="M3.500 10h17M8 3v4M16 3v4"/><path d="M9 15l2 2 4-4"/></svg>'],
  ];
  function solid(icon) { for (var i = 0; i < icOn.length; i++) if (icOn[i][0] === icon) return icOn[i][1]; return ''; }
  var moreOn = SF + 'fill="currentColor"><circle cx="5" cy="12" r="2.1"/><circle cx="12" cy="12" r="2.1"/><circle cx="19" cy="12" r="2.1"/></svg>';
  /* 29/12 the phone bar has FIVE slots: four sections and "עוד". The tasks button, a sixth slot since 05/12, opens from the
     first row of "עוד" and its count shows as a dot on "עוד". true = the tasks button is a slot of the bar again (six slots). */
  var TASKS_IN_BAR = false;
  if (TASKS_IN_BAR) document.documentElement.classList.add('ibar-t6');
  var tasksIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.2 1.2L7 4.900M3.500 12l1.200 1.200L7 10.900M3.500 18l1.200 1.200L7 16.900"/></svg>';

  /* 16/11 (Richard: "שכל דבר יהיה במקום שלו"): five sections, each with its own chooser row under the bar.
     נתונים = every number (the old "היום" + כספים) · לידים = leads, pay links, script · לקוחות (+ משוב) ·
     שליחות ושיחות = the week board, inbox, call log, live floor · יומן = the one calendar.
     שליטה, המוח and the system pages moved behind the ☰ in the corner, with the sheet, Make and the outside tools. */
  var INTERNAL = [
    { href: 'admin.html', label: 'נתונים', icon: ic.ads, sub: [
      { href: 'admin.html', label: 'סקירה' },
      { href: 'today.html', label: 'מה חסר היום' },   /* 05/12 the red lines of today in one place (assets/missing.js) */
      { href: 'admin.html?view=money', label: 'כספים · רווח והפסד' },
      { href: 'admin.html?view=camp', label: 'קמפיינים' },
      { href: 'ad-report.html', label: 'דוח מודעות מלא' },
      { href: 'leads-stats.html', label: 'ניתוח לידים' },   /* 05/12 when leads come in and close, calls and time per lead */
      { href: 'report.html', label: 'דוח תקופתי' },   /* 16/11: activity + profit and loss + what needs attention, saves as a branded PDF */
      { href: 'bills.html', label: 'חשבונות לתשלום' } ] },   /* 30/11 usage not paid yet + due dates (worker/bills.js) */
    { href: 'leads.html', label: 'מכירות', icon: ic.sales, sub: [
      { href: 'leads.html', label: 'לידים' },
      { href: 'leads.html#paylink', label: 'קישורים' },
      { href: 'clients.html#referrals', label: 'הפניות ושגרירים' },
      { href: 'team.html', label: 'מוקד' },
      { href: 'vendors.html', label: 'ספקים' } ] },   /* 29/12 הספקים שלנו: vendors, requests, bookings, deposits (worker/vendors.js); owner and admin only */   /* 16/11: agents, shifts and who owns which WhatsApp conversation (dialling still off) */   /* 16/11 Richard: referrals belong to sales (the screen itself stays a tab of the clients page) */
    { href: 'clients.html', label: 'לקוחות', icon: ic.people, sub: [
      { href: 'clients.html', label: 'לקוחות' },
      { href: 'clients.html#designs', label: 'עיצובים' },
      { href: 'admin.html?view=feedback', label: 'משוב' } ] },
    { href: 'admin.html?view=week', label: 'שליחות ושיחות', short: 'שליחות', icon: ic.calls, sub: [
      { href: 'admin.html?view=week', label: 'השבוע' },
      { href: 'inbox.html', label: 'אינבוקס' },
      { href: 'admin.html?view=calls', label: 'יומן שיחות' },
      { href: 'humancc.html', label: 'מוקד אנושי' } ] },   /* 29/12 the human call centre, day to day (assets/humancc.js, worker/cc-board.js) */   /* 28/11 Richard: 'מוקד חי' removed from the menu (the page file stays) */
    /* 05/12 evening, Richard: staff and shifts left ניהול and became a section of its own, with the hostess screen inside it. On the phone it stays behind "עוד" (the bar has no room) */
    { href: 'crew.html', label: 'צוות', icon: ic.host, np: true, sub: [   /* 22/12 the back-office copy /next/crew.html: inside the installed app's area (scope /next/), so no address strip; /crew.html stays for the staff's own links */
      /* 29/12 Richard: the staff area in the order the work goes: recruit, the team, the schedule, attendance, pay, the hostess calendar.
         The four middle ones are inner screens of the staff page (crew.html#...); every old address still opens. */
      { href: 'crew.html', label: 'השבוע' },   /* 29/12 evening: the staff page shows no tab row of its own in the back office, so its opening screen lives here; it is also the entry that is lit on a screen with no entry of its own */
      { href: 'recruits.html', label: 'גיוס' },
      { href: 'crew.html#team', label: 'הצוות' },
      { href: 'crew.html#calendar', label: 'סידור עבודה' },
      { href: 'crew.html#attend', label: 'נוכחות' },
      { href: 'crew.html#hours', label: 'שכר' },
      { href: 'calendar.html', label: 'דיילות' } ] },   /* 27/12 the form of ishur.io/jobs and the workers area (worker/recruit.js) */
    /* 16/11 Richard: ONE journal with layers (sends, costs and profit, hostesses) and filters, instead of a calendar per subject */
    /* 16/11 evening, Richard: this screen is only hostesses now (events with and without a hostess, assignment, availability); sends live under שליחות ושיחות */
  ];
  /* behind the ☰: control + the system pages (same tab), then the outside tools */
  var CONTROL = [
    { href: 'admin.html?view=ctl', label: 'שליטה' },
    { href: 'brain.html', label: 'המוח' },
    { href: 'automations.html', label: 'אוטומציות' },
    { href: 'live.html', label: 'לוג חי' },
    { href: 'future.html', label: 'מה מתוכנן · שיחות חיות' },   /* 25/11 future log + live calls */
    { href: 'users.html', label: 'משתמשים והרשאות' },
    { href: 'app-admin.html', label: 'אפליקציה' },
    { href: 'agreements.html', label: 'הסכמים' },
    { href: 'crew.html', label: 'צוות ומשמרות' },   /* 04/12 the staff page: my week, availability, hours; planning and the team for the leads (worker/crew.js) */
    { href: 'login.html', label: 'החשבון שלי · התנתקות' },
  ];
  /* 05/12 Richard: the management pages sit in the rail, pinned to its bottom, only for him and Shalev (role admin);
     the ☰ keeps the rest. On the phone there is no room in the bar, so there they stay behind "עוד". */
  var MGMT = [
    { href: 'admin.html?view=ctl', label: 'שליטה', icon: ic.ops },
    { href: 'brain.html', label: 'המוח', icon: ic.brain },
    { href: 'automations.html', label: 'אוטומציות', icon: ic.flow },
    { href: 'users.html', label: 'משתמשים והרשאות', short: 'משתמשים', icon: ic.rules },
    { href: 'app-admin.html', label: 'אפליקציה', icon: ic.ops },   /* 07/12 app accounts, devices, errors, usage, IP blocks (worker/app-admin.js) */
    { href: 'agreements.html', label: 'הסכמים', icon: ic.rules },   /* 07/12 our own e-sign: documents, evidence, PDF (worker/esign.js) */
    { href: 'leads.html#script', label: 'תסריטי שיחה', icon: ic.rules },   /* 22/12 Richard: out of the sales row (every lead card has the script); here only to edit it */
  ];
  /* 05/12 evening, Richard: five links in the rail were too many. ONE "ניהול" entry at the rail's bottom; the five pages are its chooser row on top, like every other section */
  var ADMIN = { href: 'admin.html?view=ctl', label: 'ניהול', icon: ic.ops, sub: MGMT.map(function (m) { return { href: m.href, label: m.label }; }) };
  /* the staff page lives at the site root, the other pages under /next/ */
  var PRE = /\/next\//.test(location.pathname) ? '' : '/next/';
  function rel(h) { return /^(https?:|\/|#)/.test(h) ? h : PRE + h; }
  var REST = [
    { href: 'live.html', label: 'לוג חי' },
    { href: 'future.html', label: 'מה מתוכנן · שיחות חיות' },
    { href: 'login.html', label: 'החשבון שלי · התנתקות' },
  ];
  /* a person's session: the tasks panel answers who she is and sets the flag; the plain key (no person) is the owner's */
  try { var k0 = localStorage.getItem('ishur_calls_key') || ''; if (localStorage.getItem('ishur_adm') === '1' || (k0 && !/^us\./.test(k0))) document.documentElement.classList.add('ibar-adm'); } catch (e) {}
  function keyOf(href) { var m = /[?&]view=([a-z]+)/.exec(href); return href.split('?')[0].split('#')[0].split('/').pop() + '?' + (m ? m[1] : ''); }
  var HERE = keyOf((location.pathname.split('/').pop() || 'admin.html') + location.search);
  /* a section's chooser can also point INSIDE a page (clients.html#staff, leads.html#script): the full key keeps the #part */
  function hashOf(href) { var i = String(href).indexOf('#'); return i < 0 ? '' : String(href).slice(i + 1); }
  function fullKey(href) { return keyOf(href) + '#' + hashOf(href); }
  function hereFull() { return HERE + '#' + (location.hash || '').slice(1); }
  /* a part of a page can belong to another section (referrals live on the clients page, under sales): the section that lists this exact part wins */
  /* 22/12 a part listed only in ניהול (leads.html#script) belongs to ניהול, for who has that entry (html.ibar-adm); for everyone else the page keeps its own section */
  function owner() { var k = hereFull(), o = null; INTERNAL.forEach(function (i) { (i.sub || []).forEach(function (x) { if (fullKey(x.href) === k) o = i; }); });
    if (!o && hashOf(k) && document.documentElement.classList.contains('ibar-adm') && ADMIN.sub.some(function (x) { return fullKey(x.href) === k; })) o = ADMIN;
    return o; }
  function isOn(item) { var o = owner(); if (o && (INTERNAL.indexOf(item) >= 0 || item === ADMIN)) return o === item; if (keyOf(item.href) === HERE) return true; return (item.sub || []).some(function (x) { return keyOf(x.href) === HERE && !(item === ADMIN && hashOf(x.href)); }); }   /* 22/12 ניהול lists one PART of the leads page: the page itself (and its other parts) stays with מכירות */
  var bars = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  var sun = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>';
  var moon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';
  /* Richard 13/10: the rail must fit one line; the rest lives under כלים */
  var EXTERNAL = [
    { href: SHEET_URL, label: 'האקסל', icon: ic.sheet },
    { href: MAKE_URL, label: 'Make', icon: ic.make },
  ];

  /* Richard 12/10: every outside tool that keeps the product running, one
     click away — grouped behind "כלים" so the rail stays one line */
  var M = 'https://rthq-ops.monday.com/boards/';
  var TOOLS = [
    { group: 'לידים ותפעול' },
    { href: M + '18432553641', label: 'לידים · מאנדיי' },
    { href: M + '18434975667', label: 'עיצובי הזמנות · מאנדיי' },
    { href: 'https://linear.app/autoscalehq/project/ishurio', label: 'משימות · Linear' },
    { group: 'וואטסאפ ומטא' },
    { href: 'https://business.facebook.com/latest/whatsapp_manager/overview?business_id=2361932944259784&asset_id=1060242146337688', label: 'נועה 4499 · WhatsApp Manager' },
    { href: 'https://business.facebook.com/latest/whatsapp_manager/overview?business_id=1888051741895896', label: 'שיר 6673 · WhatsApp Manager' },
    { href: 'https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=1944903292858482', label: 'מנהל המודעות' },
    { href: 'https://business.facebook.com/latest/billing_hub/accounts?business_id=2361932944259784', label: 'חיובי מטא' },
    { group: 'שיחות וקול' },
    { href: 'https://dashboard.retellai.com/', label: 'Retell · סוכני הקול' },
    { href: 'https://portal.telnyx.com/#/app/numbers/my-numbers', label: 'Telnyx · מספרים ויתרה' },
    { href: 'https://elevenlabs.io/app/home', label: 'ElevenLabs · קולות' },
    { group: 'כסף' },
    { href: 'https://grow.business/', label: 'Grow · תשלומים' },
    { href: 'https://app.greeninvoice.co.il/', label: 'מורנינג · חשבוניות' },
    { group: 'שלנו' },
    { href: RULES_URL, label: 'החוקים · Linear' },
    { group: 'תשתית' },
    { href: 'https://dash.cloudflare.com/', label: 'Cloudflare · הוורקר' },
    { href: 'https://github.com/', label: 'GitHub · האתר' },
    { href: 'https://search.google.com/search-console', label: 'Google Search Console' },
  ];

  /* 28/11 Richard: "את זה תעביר לסייד בר בצד ימין" — the five sections live in a rail on the right (collapsible to icons,
     remembered per browser); the section's parts stay as a row of pills at the top of the content, with the corner icons
     (hide numbers, dark/light, ☰) at its far end. The rail keeps the pine brand colour in both themes, gold marks where you are. */
  var W = 224, WC = 64;
  var css = '' +
    ':root{--ibar-w:' + W + 'px}html.ibar-c{--ibar-w:' + WC + 'px}' +
    '.ibar{position:fixed;top:0;right:0;bottom:0;width:var(--ibar-w);z-index:60;padding-top:env(safe-area-inset-top);box-sizing:border-box;background:radial-gradient(120% 80% at 100% 0,#17402F,#0F2E22 55%,#0A2119);border-left:1px solid rgba(199,174,122,.28);display:flex;flex-direction:column;font-family:Heebo,system-ui,sans-serif;direction:rtl;transition:width .18s ease}' +
    '@media (prefers-reduced-motion:reduce){.ibar{transition:none}}' +
    '.ibar-in{flex:1;display:flex;flex-direction:column;gap:2px;padding:.6rem .55rem;overflow-y:auto;overflow-x:hidden;scrollbar-width:none}' +
    '.ibar-in::-webkit-scrollbar{display:none}' +
    '.ibar a{position:relative;display:flex;align-items:center;gap:.7rem;min-height:44px;padding:0 .75rem;font-size:.9rem;color:rgba(248,244,234,.8);text-decoration:none;white-space:nowrap;border-radius:8px;transition:color .15s,background .15s}' +
    '.ibar a svg{width:20px;height:20px;flex-shrink:0}' +
    '.ibar a:hover{color:#F8F4EA;background:rgba(248,244,234,.07)}' +
    '.ibar a:focus-visible,.ibar-col:focus-visible{outline:2px solid #C7AE7A;outline-offset:-2px}' +
    '.ibar-in > a.on{color:#E2C98A;background:rgba(199,174,122,.14);font-weight:600}' +
    '.ibar-in > a.on::before{content:"";position:absolute;right:-.55rem;top:10px;bottom:10px;width:3px;border-radius:3px 0 0 3px;background:#C7AE7A}' +
    '.ibar a.ibar-brand{font-family:"Frank Ruhl Libre",serif;font-weight:700;font-size:1.15rem;color:#F8F4EA;letter-spacing:.01em;margin-bottom:.5rem;min-height:48px}' +
    '.ibar-brand em{font-style:normal;color:#C7AE7A}.ibar-brand .bs{display:none}' +
    '.ibar a .ls{display:none}' +
    '.ibar-more{display:none}' +
    '.ibar-hd{display:flex;align-items:center;justify-content:space-between;gap:.25rem;padding:.6rem .55rem 0}.ibar-hd a.ibar-brand{margin:0;flex:1 1 auto;min-width:0}' +
    '.ibar-col{display:grid;place-items:center;flex:0 0 auto;width:40px;height:40px;padding:0;background:none;border:0;border-radius:8px;color:rgba(248,244,234,.6);cursor:pointer}' +
    '.ibar-mg{display:none;flex-direction:column;gap:1px;padding:.45rem .55rem calc(.55rem + env(safe-area-inset-bottom));border-top:1px solid rgba(199,174,122,.22)}html.ibar-adm .ibar-mg{display:flex}' +
    '.ibar-mg a{min-height:38px;font-size:.84rem;color:rgba(248,244,234,.68)}.ibar-mg a svg{width:18px;height:18px}.ibar-mg a.on{color:#E2C98A;background:rgba(199,174,122,.14);font-weight:600}' +
    'html.ibar-c .ibar-hd{flex-direction:column;padding-inline:0}html.ibar-c .ibar-mg a{justify-content:center;padding:0}' +
    '.ibar-col:hover{color:#F8F4EA;background:rgba(248,244,234,.07)}.ibar-col svg{width:20px;height:20px;flex-shrink:0;transition:transform .18s}' +
    'html.ibar-c .ibar .lf,html.ibar-c .ibar-brand .bl{display:none}html.ibar-c .ibar-brand .bs{display:inline}' +
    /* 05/12 Richard: collapsed, the arrow stands where the logo was; the logo shows only when the rail is open */
    'html.ibar-c .ibar-hd .ibar-brand{display:none}html.ibar-c .ibar-hd{justify-content:center;align-items:center}' +
    'html.ibar-c .ibar-in > a{justify-content:center;padding:0}html.ibar-c .ibar-col svg{transform:scaleX(-1)}' +
    'html.ibar-c .ibar-in > a .ibar-dot{top:4px;inset-inline-end:4px}' +
    '.ibar-dot{position:absolute;top:50%;margin-top:-8.5px;inset-inline-end:.6rem;min-width:17px;height:17px;padding:0 4px;border-radius:99px;background:#D8402F;color:#fff;font:700 10.5px/17px system-ui,sans-serif;font-style:normal;text-align:center;box-shadow:0 0 0 2px #0A2119}' +
    '.ibar-sub .ibar-dot{top:-5px;margin-top:0;inset-inline-end:-5px}' +
    /* the top strip: the section parts (pills) + the corner icons */
    '.ibar-top{position:sticky;top:0;z-index:59;display:flex;align-items:center;gap:.5rem;min-height:calc(52px + env(safe-area-inset-top));padding:env(safe-area-inset-top) .9rem 0;box-sizing:border-box;background:rgba(10,33,25,.9);-webkit-backdrop-filter:blur(20px) saturate(180%);backdrop-filter:blur(20px) saturate(180%);border-bottom:1px solid rgba(199,174,122,.25);flex-shrink:0;direction:rtl;font-family:Heebo,system-ui,sans-serif}' +
    '@media (prefers-reduced-transparency:reduce){.ibar-top{background:#0A2119;-webkit-backdrop-filter:none;backdrop-filter:none}}' +
    '.ibar-sub{flex:1 1 auto;min-width:0;display:flex;gap:.4rem;padding:.5rem 0;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}.ibar-sub::-webkit-scrollbar{display:none}' +
    '.ibar-sub a{flex:0 0 auto;position:relative;display:inline-flex;align-items:center;min-height:36px;padding:0 .95rem;font-size:.82rem;font-weight:600;border:1px solid rgba(199,174,122,.35);border-radius:8px;color:rgba(248,244,234,.85);background:rgba(248,244,234,.04);text-decoration:none;white-space:nowrap}' +
    '.ibar-sub a:hover{background:rgba(248,244,234,.1)}.ibar-sub a:focus-visible{outline:2px solid #C7AE7A;outline-offset:1px}' +
    '.ibar-sub a.on{background:#C7AE7A;border-color:#C7AE7A;color:#0A2119}' +
    '.ibar-corner{margin-inline-start:auto;display:flex;align-items:center;gap:.15rem;flex-shrink:0}' +
    /* 07/12 Richard: from the left edge: account, moon, tasks, bell (RTL: order runs right to left) */
    '.ibar-corner>.isl-bell{order:1}.ibar-corner>.tp-dock{order:2}.ibar-corner>.ibar-theme{order:3}.ibar-corner>.ibar-acct{order:4}.ibar-corner>.ibar-tools{order:0}' +
    '.ibar-face{width:30px;height:30px;border-radius:8px;object-fit:cover;display:block}.ibar-acct.has-face{padding:0}' +
    '.ibar-ico{display:grid;place-items:center;width:44px;height:44px;background:none;border:1px solid transparent;border-radius:8px;color:rgba(248,244,234,.85);cursor:pointer;padding:0}' +
    '.ibar-ico:hover,.ibar-ico[aria-expanded=true]{background:rgba(248,244,234,.1);color:#F8F4EA}.ibar-ico:focus-visible{outline:2px solid #C7AE7A}.ibar-ico svg{width:19px;height:19px}' +
    '.ibar-ico[aria-pressed=false]{color:#E2C98A}' +
    '.ibar-tools{display:none}html.ibar-adm body.ibar-mgmt .ibar-tools{display:grid}a.ibar-ico{text-decoration:none}html:not(.ibar-adm) .ibar-menu .adm{display:none}' +
    '@media screen and (min-width:769px){body{padding-right:var(--ibar-w)!important;transition:padding-right .18s ease}}' +
    '@media (prefers-reduced-motion:reduce){body{transition:none!important}}' +
    /* 16/11: one chooser per section — the page's own tab strip and fold are replaced by the row on top */
    'body[data-page="clients.html"] .tabs{display:none}' +
    'body[data-page="leads.html"][data-sub="main"] #pbfold{display:none}' +
    'body[data-page="leads.html"][data-sub="script"] #main>:not(#pbfold),body[data-page="leads.html"][data-sub="paylink"] #main>:not(#pbfold){display:none}' +
    'body[data-page="leads.html"]:not([data-sub="main"]) #pbfold>summary{display:none!important}' +
    'body[data-page="leads.html"][data-sub="script"] #sales .plg-card,body[data-page="leads.html"][data-sub="script"] #sales h2:has(+ .plg-card){display:none}' +
    'body[data-page="leads.html"][data-sub="paylink"] #sales>:not(.plg-card):not(h2:has(+ .plg-card)){display:none}' +
    /* 16/11 Richard: the big green banner repeats the bar on every page; it stays for print (the PDF report carries the brand) */
    '@media screen{header.head{display:none!important}}' +
    '@media print{.ibar,.ibar-top,.ibar-menu,.ibar-tmenu,.ibar-amenu{display:none!important}body{padding-right:0!important}}' +
    '.ibar-tmenu{display:none;position:fixed;z-index:61;background:#0F2E22;border:1px solid rgba(199,174,122,.4);border-radius:8px;padding:.35rem;box-shadow:0 8px 30px rgba(0,0,0,.35);min-width:15rem;max-height:75vh;overflow:auto;direction:rtl;font-family:Heebo,system-ui,sans-serif}' +
    '.ibar-tmenu.on{display:block}' +
    '.ibar-tmenu .g,.ibar-menu .g{font-size:.66rem;letter-spacing:.06em;color:#C7AE7A;padding:.55rem .8rem .2rem}' +
    '.ibar-tmenu a,.ibar-menu .tl{display:block;padding:.5rem .8rem;font-size:.82rem;color:rgba(248,244,234,.85);text-decoration:none;border-radius:6px}' +
    '.ibar-tmenu a:hover{background:rgba(199,174,122,.12);color:#F8F4EA}' +
    /* 05/12 night, Richard: alerts and install-as-app live INSIDE the account icon. Its menu: the account link + the two rows (every row 44px) */
    /* 15/12 Richard: this menu, the tasks panel (assets/teampanel.js .tp) and the notifications list (assets/staff-island.js .isl-pan) are ONE family:
       the same card under the top bar (12px from the edge, 380px wide, radius 8px, 1px line, one shadow), the same 48px head, the same 44px rows (14px text),
       the same colours (the tasks panel's own, light and dark). A change to one of the three goes into all three. 16/12: the small popups (next/assets/ic-admin.css .ic-pop, e.g. the phone choice of leads.html) are the same family too. On the phone the rows sit in "עוד" and keep its look. */
    '.ibar-amenu{--tp-bg:#FBFAF7;--tp-card:#fff;--tp-ink:#1B2620;--tp-ink3:#7F8C86;--tp-line:#E1E4DE;--tp-pine:#0F4C35;--tp-gold:#A8853C;--tp-chip:#F0EFE9;display:none;position:fixed;z-index:61;top:calc(60px + env(safe-area-inset-top,0px));left:12px;width:min(380px,calc(100vw - 24px));max-height:70vh;overflow:auto;box-sizing:border-box;padding:0 0 .3rem;background:var(--tp-bg);color:var(--tp-ink);border:1px solid var(--tp-line);border-radius:8px;box-shadow:0 12px 32px rgba(0,0,0,.25);direction:rtl;font-family:Heebo,system-ui,sans-serif;font-size:13px;line-height:1.45}' +
    'html[data-theme=dark] .ibar-amenu{--tp-bg:#131714;--tp-card:#1A201C;--tp-ink:#E8EBE7;--tp-ink3:#8D968C;--tp-line:#2A322C;--tp-pine:#7BC9A4;--tp-gold:#C7AE7A;--tp-chip:#232A25}' +
    '.ibar-amenu.on{display:block}.ibar-aslot{display:contents}' +
    '.ibar-ahd{display:flex;align-items:center;box-sizing:border-box;height:48px;margin:0 0 .45rem;padding:0 12px;border-bottom:1px solid var(--tp-line)}.ibar-ahd span{font:700 15px/1.3 Heebo,system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.ibar-amenu .ibar-arow{width:calc(100% - 1.2rem);min-height:44px;margin:0 .6rem .3rem;padding:0 10px;gap:10px;font-size:14px;font-weight:600;color:var(--tp-ink);background:var(--tp-card);border:1px solid var(--tp-line);border-radius:8px}' +
    '.ibar-amenu .ibar-arow svg{box-sizing:content-box;width:18px;height:18px;padding:7px;margin-inline-start:-1px;border-radius:8px;background:var(--tp-chip);color:var(--tp-pine)}' +
    '.ibar-amenu .ibar-arow:hover,.ibar-amenu .ibar-arow:active{background:var(--tp-card);color:var(--tp-ink);border-color:var(--tp-ink3)}.ibar-amenu .ibar-arow:focus-visible{outline:2px solid var(--tp-gold);outline-offset:-2px}' +
    '.ibar-arow,.ibar-menu a.ibar-arow{display:flex;align-items:center;gap:.6rem;width:100%;min-height:44px;margin:0;padding:0 .8rem;box-sizing:border-box;font:inherit;font-size:.86rem;font-weight:400;line-height:1.3;color:rgba(248,244,234,.85);background:none;border:0;border-radius:6px;text-decoration:none;text-align:start;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '.ibar-arow svg{width:19px;height:19px;flex-shrink:0}' +
    '.ibar-arow:hover,.ibar-arow:active{background:rgba(199,174,122,.12);color:#F8F4EA}.ibar-arow:focus-visible{outline:2px solid #C7AE7A;outline-offset:-2px}' +
    '.ibar-menu{display:none;position:fixed;z-index:61;left:0;right:0;bottom:calc(56px + env(safe-area-inset-bottom));background:#0F2E22;border:1px solid rgba(199,174,122,.4);border-radius:8px 8px 0 0;padding:.3rem;box-shadow:0 8px 30px rgba(0,0,0,.35);max-height:70vh;overflow:auto;direction:rtl;font-family:Heebo,system-ui,sans-serif}' +
    '.ibar-menu.on{display:block}' +
    '.ibar-menu .mrow{display:flex;align-items:center;gap:.6rem;min-height:48px;font-size:.92rem}.ibar-menu .mrow svg{width:20px;height:20px;flex:none;opacity:.85}' +
    '.ibar-menu .mdr{border-top:1px solid rgba(199,174,122,.18);margin-top:.2rem}.ibar-menu .mdr summary{list-style:none;display:flex;align-items:center;justify-content:space-between;min-height:48px;padding:0 .8rem;font-size:.92rem;color:rgba(248,244,234,.85);cursor:pointer}.ibar-menu .mdr summary::-webkit-details-marker{display:none}.ibar-menu .mdr summary::after{content:"";width:.5rem;height:.5rem;border-inline-end:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);opacity:.7}.ibar-menu .mdr[open] summary::after{transform:rotate(-135deg)}.ibar-menu .mdr .mrow{padding-inline-start:1.4rem;min-height:44px;font-size:.86rem}html:not(.ibar-adm) .ibar-menu .mdr.adm{display:none}' +
    '.ibar-menu a{display:flex;align-items:center;gap:.5rem;min-height:44px;padding:0 .8rem;font-size:.86rem;color:rgba(248,244,234,.85);text-decoration:none;border-radius:6px}' +
    '.ibar-menu a:active,.ibar-menu a:hover{background:rgba(199,174,122,.12);color:#F8F4EA}' +
    /* 29/12 the phone's own pieces exist on the computer too, switched off: the full icon of a lit slot, the sheet's backdrop and handle, the dot of "עוד" */
    '.ibar svg.sf,.ibar-shade,.ibar-grab,.af-dot,.ibar-menu .af-n{display:none}' +
    /* phone (≤768): a bottom tab bar as in a phone app. 29/12 Richard: "כמו באינסטגרם… שירגיש אפליקציה, נוח, נייטיב":
       five fixed slots (four sections + "עוד"), 56px high above the home bar, the icon first and a small label under it, the lit
       slot = the full icon + a heavier label (nothing changes size, so nothing jumps), a see-through surface with a hairline on
       top (solid where see-through is off). The row of parts on top is one segmented row that scrolls sideways. "עוד" is a
       bottom sheet. The rail's collapse does not apply. The early half of this lives in next/assets/appfeel.js. */
    '@media (max-width:768px){' +
      '.ibar{top:auto;left:0;width:auto;height:auto;padding-top:0;flex-direction:row;border-left:0;box-shadow:0 -.5px 0 rgba(199,174,122,.45);padding-bottom:env(safe-area-inset-bottom);background:rgba(10,33,25,.92);-webkit-backdrop-filter:blur(20px) saturate(180%);backdrop-filter:blur(20px) saturate(180%);transition:none;view-transition-name:ibar}' +
      '.ibar,.ibar-top,.ibar-menu{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}' +
      '.ibar-in{flex-direction:row;gap:0;height:56px;padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left);overflow:visible}' +
      '.ibar-hd,.ibar-mg,.ibar-corner>:not(.ish-eye){display:none!important}' +
      '.ibar-more{display:flex;background:none;border:none;font:inherit;cursor:pointer}' +
      '.ibar-in > a.np,html:not(.ibar-t6) .ibar-in > .tp-dock{display:none!important}' +
      '.ibar-in > a,.ibar-in > .ibar-more,html.ibar-c .ibar-in > a{position:relative;flex:1 1 0;min-width:0;height:56px;min-height:56px;justify-content:center;flex-direction:column;gap:3px;align-items:center;font-size:.66rem;font-weight:500;line-height:1.15;color:rgba(248,244,234,.64);padding:0 .1rem;margin:0;border:0;border-radius:0;background:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation;transition:transform .12s ease,opacity .12s ease}' +
      '.ibar-in > a span,.ibar-in > .ibar-more span{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.ibar-in > a svg,.ibar-in > .ibar-more svg{width:24px;height:24px}' +
      '.ibar-in > a.on,.ibar-in > .ibar-more.on{color:#E2C98A;background:none;font-weight:700}.ibar-in > a.on::before{display:none}' +
      '.ibar-in > .on svg.sf{display:block}.ibar-in > .on svg.sf ~ svg{display:none}' +
      /* the finger gets an answer on the way down, not after the page starts to load */
      '.ibar-in > .af-press{transform:scale(.92);opacity:.66}' +
      '.ibar-in > a:hover{background:none}' +
      '.ibar .lf,html.ibar-c .ibar .lf{display:none}.ibar-in > a .ls,html.ibar-c .ibar-in > a .ls{display:inline}' +
      '.ibar-in > a .ibar-dot,html.ibar-c .ibar-in > a .ibar-dot,.ibar-in > .ibar-more .af-dot{position:absolute;top:4px;margin-top:0;inset-inline-end:calc(50% - 28px)}' +
      '.ibar-in > .ibar-more .af-dot{display:block;min-width:17px;height:17px;padding:0 4px;box-sizing:border-box;border-radius:99px;background:#D8402F;color:#fff;font:700 10.5px/17px system-ui,sans-serif;font-style:normal;text-align:center;box-shadow:0 0 0 2px #0A2119}' +
      'html.ibar-kb .ibar{display:none}html.ibar-kb body{padding-bottom:0!important}' +
      /* the row of parts: one segmented row, the lit part always inside the screen (showOn below) */
      '.ibar-top{position:fixed;top:0;left:0;right:0;min-height:0;padding:calc(.15rem + env(safe-area-inset-top)) calc(.6rem + env(safe-area-inset-right)) .15rem calc(.6rem + env(safe-area-inset-left));background:#0A2119;-webkit-backdrop-filter:none;backdrop-filter:none;border-bottom:1px solid rgba(199,174,122,.22);view-transition-name:ibar-top}' +
      'body:not(.has-sub) .ibar-top{display:none}' +
      '.ibar-sub{gap:2px;margin:.15rem 0;padding:3px;border-radius:8px;background:rgba(248,244,234,.08);overscroll-behavior-x:contain}' +
      '.ibar-sub a{flex:1 0 auto;justify-content:center;min-height:36px;padding:0 .85rem;font-size:.82rem;font-weight:500;border:0;border-radius:6px;color:rgba(248,244,234,.8);background:none;touch-action:manipulation}' +
      '.ibar-sub a::after{content:"";position:absolute;top:-6px;bottom:-6px;left:0;right:0}' +   /* 36px to the eye, 48px to the finger */
      '.ibar-sub a:hover{background:none}.ibar-sub a.on,.ibar-sub a.on:hover{background:#C7AE7A;color:#0A2119;font-weight:700}' +
      '.ibar-sub .ibar-dot{top:2px;inset-inline-end:2px;box-shadow:none}' +
      '.ibar-corner{margin-inline-start:.25rem}' +
      'body{padding-bottom:calc(56px + env(safe-area-inset-bottom))!important}' +
      'body.has-sub{padding-top:calc(54px + env(safe-area-inset-top))!important}' +
      '.ux-toast,.wk-toast,[aria-live=polite][style*="position:fixed"]{bottom:calc(70px + env(safe-area-inset-bottom))!important}' +
      /* "עוד": a sheet from the bottom, over the bar. A handle on top; it follows the finger down and the speed of the release decides. */
      '.ibar-shade{display:block;position:fixed;top:0;right:0;bottom:0;left:0;z-index:61;background:rgba(0,0,0,.48);opacity:0;visibility:hidden;transition:opacity .24s ease,visibility 0s linear .24s;touch-action:none;-webkit-tap-highlight-color:transparent}' +
      '.ibar-shade.on{opacity:1;visibility:visible;transition:opacity .24s ease}' +
      '.ibar-menu{display:block;visibility:hidden;bottom:0;z-index:62;max-height:82vh;padding:0 .3rem calc(.6rem + env(safe-area-inset-bottom));border-width:1px 0 0;border-radius:8px 8px 0 0;box-shadow:0 -8px 30px rgba(0,0,0,.35);transform:translateY(100%);transition:transform .3s cubic-bezier(.32,.72,0,1),visibility 0s linear .3s;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;outline:0}' +
      '.ibar-menu.on{visibility:visible;transform:translateY(0);transition:transform .3s cubic-bezier(.32,.72,0,1)}' +
      '.ibar-menu.drag,.ibar-shade.drag{transition:none}' +
      '.ibar-grab{display:flex;position:sticky;top:0;z-index:1;align-items:center;justify-content:center;height:30px;margin:0 -.3rem;background:#0F2E22;border-radius:8px 8px 0 0;touch-action:none;cursor:grab}' +
      '.ibar-grab::before{content:"";width:36px;height:4px;border-radius:2px;background:rgba(248,244,234,.36)}' +
      '.ibar-grab::after{content:"";position:absolute;left:0;right:0;top:0;height:44px}' +   /* the finger's target is 44px, the handle looks 30px */
      '.ibar-menu .af-n{display:block;margin-inline-start:auto;min-width:20px;height:20px;padding:0 6px;box-sizing:border-box;border-radius:99px;background:#D8402F;color:#fff;font:700 11.5px/20px system-ui,sans-serif;font-style:normal;text-align:center}.ibar-menu .af-n:empty{display:none}' +
    '}' +
    '@media (max-width:768px) and (prefers-reduced-transparency:reduce){.ibar{background:#0A2119;-webkit-backdrop-filter:none;backdrop-filter:none}}' +
    '@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){@media (max-width:768px){.ibar{background:#0A2119}}}' +
    '@media (max-width:768px) and (prefers-reduced-motion:reduce){.ibar-menu,.ibar-menu.on,.ibar-shade,.ibar-shade.on{transition:none}.ibar-in > a,.ibar-in > .ibar-more{transition:none}.ibar-in > .af-press{transform:none}}';

  function link(item, current) {
    var a = document.createElement('a');
    a.href = rel(item.href);
    var external = /^https?:/.test(item.href);
    if (external) { a.target = '_blank'; a.rel = 'noopener'; a.className = 'ext'; }
    a.innerHTML = solid(item.icon) + item.icon + '<span class="lf">' + item.label + '</span><span class="ls">' + (item.short || item.label) + '</span>' +
      (external ? ic.out.replace('<svg ', '<svg class="arrow" ') : '');
    if (!external && isOn(item)) {
      a.className = 'on';
      a.setAttribute('aria-current', 'page');
    }
    if (item.np) a.classList.add('np');
    return a;
  }

  /* Richard, 09/09: one login, every page, every browser on the phone.
     Pages keep the session in localStorage, which Safari and the in-app
     browsers of Slack/WhatsApp do not share — so a link opened from Slack
     asked for the code again. The session is mirrored into a cookie, which
     those in-app browsers DO share with Safari; a page that wakes up with a
     cookie and no localStorage copies it over and reloads once. */
  function syncKey() {
    var ls = null;
    try { ls = localStorage.getItem('ishur_calls_key'); } catch (e) {}
    var m = document.cookie.match(/(?:^|; )ishur_sess=([^;]+)/);
    var ck = m ? decodeURIComponent(m[1]) : '';
    if (ls && ls !== ck) {
      document.cookie = 'ishur_sess=' + encodeURIComponent(ls) + '; Max-Age=31536000; Path=/; SameSite=Lax; Secure';
    } else if (!ls && ck && !sessionStorage.getItem('ishur_keysync')) {
      try { localStorage.setItem('ishur_calls_key', ck); sessionStorage.setItem('ishur_keysync', '1'); location.reload(); } catch (e) {}
    }
  }

  var chev = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 6l6 6-6 6"/><path d="M4 5v14"/></svg>';
  var CK = 'ishur_sb_collapsed';
  function collapsed() { try { return localStorage.getItem(CK) === '1'; } catch (e) { return false; } }
  /* before the first paint, so the content does not jump */
  if (!/[?&]embed=1/.test(location.search) && collapsed()) document.documentElement.classList.add('ibar-c');

  function mount() {
    /* 09/11: inside center.html every page is a tab — the shell has the bar, the frame must not repeat it */
    if (/[?&]embed=1/.test(location.search)) return;
    syncKey();
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    var current = (location.pathname.split('/').pop() || 'admin.html');
    var nav = document.createElement('nav');
    nav.className = 'ibar';
    nav.setAttribute('aria-label', 'ניווט ניהול');
    var inner = document.createElement('div');
    inner.className = 'ibar-in';

    var brand = document.createElement('a');
    brand.href = 'https://ishur.io/'; brand.target = '_blank'; brand.rel = 'noopener'; brand.title = 'לאתר ishur.io';   /* 28/11 Richard: the logo opens the main site */
    brand.className = 'ibar-brand';
    brand.innerHTML = '<span class="bl" dir="ltr">ishur<em>.io</em></span><span class="bs" dir="ltr">i<em>.</em></span>';
    brand.setAttribute('aria-label', 'ishur.io');
    var hd = document.createElement('div'); hd.className = 'ibar-hd'; hd.appendChild(brand); nav.appendChild(hd);

    INTERNAL.forEach(function (i) { var a = link(i, current); a.title = i.label; inner.appendChild(a); });

    /* the top strip: section parts on the right, the corner icons on the left */
    var top = document.createElement('div'); top.className = 'ibar-top';
    var corner = document.createElement('div'); corner.className = 'ibar-corner';
    /* 07/12 Richard: the bell blinked between pages. Draw a same-look bell with the bar; staff-island.js swaps in the live one. */
    var bph = document.createElement('span'); bph.className = 'ibar-ico isl-bell isl-bell-ph'; bph.setAttribute('aria-hidden', 'true');
    bph.innerHTML = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';
    corner.appendChild(bph);
    var theme = document.createElement('button');
    theme.type = 'button'; theme.className = 'ibar-ico ibar-theme';
    /* 08/12 Richard: three modes — מערכת (follows the device, live) → בהיר → כהה; absent key = system */
    var autoIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none"/></svg>';
    var tmq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
    var tMode = function () { var t = ''; try { t = localStorage.getItem('ishur_theme') || ''; } catch (e) {} return t === 'light' || t === 'dark' ? t : 'system'; };
    var tApply = function () { var m = tMode(), d = m === 'dark' || (m === 'system' && !!(tmq && tmq.matches)); if (d) document.documentElement.setAttribute('data-theme', 'dark'); else if (m === 'light') document.documentElement.setAttribute('data-theme', 'light'); else document.documentElement.removeAttribute('data-theme'); };
    var THE = { system: 'מערכת (לפי המכשיר)', light: 'בהיר', dark: 'כהה' };
    var paintTheme = function () { var m = tMode(); theme.innerHTML = m === 'system' ? autoIco : m === 'dark' ? moon : sun; theme.setAttribute('aria-label', 'מצב תצוגה: ' + THE[m]); theme.title = 'מצב תצוגה: ' + THE[m]; };
    var flipTheme = function () {
      var m = tMode(), n = m === 'system' ? 'light' : m === 'light' ? 'dark' : 'system';
      try { if (n === 'system') localStorage.removeItem('ishur_theme'); else localStorage.setItem('ishur_theme', n); } catch (e) {}
      tApply(); paintTheme();
      try { document.dispatchEvent(new CustomEvent('ishur:theme')); } catch (e) {}
    };
    if (tmq && tmq.addEventListener) tmq.addEventListener('change', function () { if (tMode() === 'system') { tApply(); paintTheme(); } });
    theme.addEventListener('click', flipTheme); tApply(); paintTheme();
    var tools = document.createElement('button');
    tools.type = 'button';
    tools.className = 'ibar-ico';
    tools.setAttribute('aria-haspopup', 'true');
    tools.setAttribute('aria-expanded', 'false');
    tools.setAttribute('aria-label', 'שליטה וכלים');
    tools.title = 'שליטה וכלים';
    tools.innerHTML = bars;
    tools.classList.add('ibar-tools');
    /* 05/12 evening, Richard: the ☰ (system pages and the outside tools) shows only inside ניהול, only for him and Shalev; everyone keeps a plain way to the account and sign-out */
    /* 05/12 night, Richard ("שני אלה צריכים להיות בתוך האייקון של החשבון"): the account icon opens a small menu: the account
       and sign-out link, alerts (assets/staff-alerts.js) and install as an app (assets/staff-install.js). The two scripts put
       their rows into the slot; on the phone, where the corner is hidden, the same slot sits in "עוד" under the account link. */
    var person = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.8-3.6 3.8-5.6 7.5-5.6s6.700 2 7.500 5.600"/></svg>';
    var acct = document.createElement('button'); acct.type = 'button'; acct.className = 'ibar-ico ibar-acct'; acct.title = 'החשבון שלי'; acct.setAttribute('aria-label', 'החשבון שלי');
    acct.setAttribute('aria-haspopup', 'true'); acct.setAttribute('aria-expanded', 'false'); acct.innerHTML = person;
    var amenu = document.createElement('div'); amenu.className = 'ibar-amenu'; amenu.id = 'ibarAcctMenu'; amenu.setAttribute('role', 'group'); amenu.setAttribute('aria-label', 'החשבון שלי'); acct.setAttribute('aria-controls', 'ibarAcctMenu');
    var alink = document.createElement('a'); alink.className = 'ibar-arow'; alink.href = rel('login.html'); alink.innerHTML = person + '<span>החשבון שלי · התנתקות</span>';
    /* 15/12: the same head as the other two popups; it says who is signed in (plain text, nothing to press) */
    var ahd = document.createElement('div'); ahd.className = 'ibar-ahd'; var ahn = document.createElement('span'); ahn.textContent = 'החשבון שלי'; ahd.appendChild(ahn); amenu.appendChild(ahd);
    var whoAmI = function () { var m = null; try { m = JSON.parse(sessionStorage.getItem('ishur_me') || 'null'); } catch (e) {} ahn.textContent = (m && m.name) || 'החשבון שלי'; };
    amenu.appendChild(alink);
    var aslot = document.createElement('div'); aslot.className = 'ibar-aslot'; aslot.setAttribute('data-acct-slot', ''); amenu.appendChild(aslot);
    var arows = function () { return [].filter.call(amenu.querySelectorAll('a,button'), function (x) { return x.offsetParent !== null; }); };
    var closeAcct = function (back) { if (!amenu.classList.contains('on')) return; amenu.classList.remove('on'); acct.setAttribute('aria-expanded', 'false'); if (back) acct.focus(); };
    acct.addEventListener('click', function (e) {
      e.stopPropagation();
      if (amenu.classList.contains('on')) return closeAcct(false);
      tmenu.classList.remove('on'); tools.setAttribute('aria-expanded', 'false');
      whoAmI(); amenu.classList.add('on'); acct.setAttribute('aria-expanded', 'true');   /* its place is in the css: the same corner as the tasks panel and the notifications list */
      try { document.dispatchEvent(new CustomEvent('ishur:pop', { detail: 'acct' })); } catch (e2) {}
      var f = arows()[0]; if (f) f.focus();
    });
    document.addEventListener('click', function () { closeAcct(false); });
    /* 15/12: closes as the other two do: a press anywhere outside; and one popup of the top bar at a time */
    document.addEventListener('pointerdown', function (e) { if (amenu.classList.contains('on') && !amenu.contains(e.target) && !acct.contains(e.target)) closeAcct(false); }, true);
    document.addEventListener('ishur:pop', function (e) { if (e.detail !== 'acct') closeAcct(false); if (e.detail !== 'tools') { tmenu.classList.remove('on'); tools.setAttribute('aria-expanded', 'false'); } });
    document.addEventListener('keydown', function (e) {
      if (!amenu.classList.contains('on')) return;
      if (e.key === 'Escape') { e.preventDefault(); return closeAcct(true); }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      var rows = arows(), i = rows.indexOf(document.activeElement); if (!rows.length) return;
      e.preventDefault(); rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].focus();
    });
    corner.appendChild(theme); corner.appendChild(acct); corner.appendChild(tools);
    /* 07/12 Richard: the user's own picture on the account button (assets/avatars.js; the person icon stays when there is none) */
    var paintFace = function () { var F = window.IshurFaces, d = F && F.data, u = d && F.find('', d.me); var on = !!(u && u.img); acct.classList.toggle('has-face', on); acct.innerHTML = on ? '<img class="ibar-face" src="' + u.img.replace(/"/g, '') + '" alt="" aria-hidden="true">' : person; };
    var hookFaces = function () { if (!window.IshurFaces) return false; window.IshurFaces.onChange(paintFace); window.IshurFaces.load().then(paintFace); return true; };
    if (!hookFaces()) { var fj = document.getElementById('ifcJs'); if (!fj) { fj = document.createElement('script'); fj.id = 'ifcJs'; fj.src = '/next/assets/avatars.js?v=1'; document.head.appendChild(fj); } fj.addEventListener('load', hookFaces); }
    /* 05/12 night, Richard: a button for every worker to put the system on the home screen (assets/staff-install.js) */
    if (!document.getElementById('siJs')) { var sij = document.createElement('script'); sij.id = 'siJs'; sij.src = '/assets/staff-install.js?v=2'; document.head.appendChild(sij); }
    /* the bell: alerts to this worker's own computer and phone when a customer answers her conversation (assets/staff-alerts.js) */
    if (!document.getElementById('saJs')) { var saj = document.createElement('script'); saj.id = 'saJs'; saj.src = '/assets/staff-alerts.js?v=3'; document.head.appendChild(saj); }
    /* 06/12 the in-page alert: a pill at the top centre for a task given to me, a new lead, a sale (assets/staff-island.js); its mute row sits after the alerts row */
    if (!document.getElementById('isJs')) { var isj = document.createElement('script'); isj.id = 'isJs'; isj.src = '/assets/staff-island.js?v=4'; document.head.appendChild(isj); }
    top.appendChild(corner);
    var tmenu = document.createElement('div');
    tmenu.className = 'ibar-tmenu';
    var fill = function (box, all) {
      var g0 = document.createElement('div'); g0.className = 'g'; g0.textContent = all ? 'שליטה ומערכת' : 'מערכת'; box.appendChild(g0);
      (all ? CONTROL : REST).forEach(function (t) { var a = document.createElement('a'); a.href = rel(t.href); a.className = 'tl' + (t.href === 'login.html' ? '' : ' adm'); a.textContent = t.label; if (keyOf(t.href) === HERE) a.style.color = '#C7AE7A'; box.appendChild(a); });
      var g1 = document.createElement('div'); g1.className = 'g adm'; g1.textContent = 'גיליון ואוטומציה'; box.appendChild(g1);
      EXTERNAL.forEach(function (t) { var a = document.createElement('a'); a.href = t.href; a.target = '_blank'; a.rel = 'noopener'; a.className = 'tl adm'; a.textContent = t.label; box.appendChild(a); });
      TOOLS.forEach(function (t) {
        if (t.group) { var g = document.createElement('div'); g.className = 'g adm'; g.textContent = t.group; box.appendChild(g); return; }
        var a = document.createElement('a'); a.href = t.href; a.target = '_blank'; a.rel = 'noopener'; a.className = 'tl adm'; a.textContent = t.label; box.appendChild(a);
      });
    };
    fill(tmenu, false);
    tools.addEventListener('click', function (e) {
      e.stopPropagation(); closeAcct(false);
      var on = tmenu.classList.toggle('on');
      if (on) { try { document.dispatchEvent(new CustomEvent('ishur:pop', { detail: 'tools' })); } catch (e2) {} tmenu.classList.add('on'); var r = tools.getBoundingClientRect(); tmenu.style.top = (r.bottom + 4) + 'px'; tmenu.style.left = Math.max(8, Math.min(r.left, innerWidth - tmenu.offsetWidth - 8)) + 'px'; }
      tools.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
    document.addEventListener('click', function () { tmenu.classList.remove('on'); tools.setAttribute('aria-expanded', 'false'); });

    /* phone-only "עוד": the corner tools live behind it */
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'ibar-more';
    more.setAttribute('aria-haspopup', 'dialog'); more.setAttribute('aria-expanded', 'false'); more.setAttribute('aria-controls', 'ibarMore');
    more.innerHTML = moreOn + ic.more + '<span>עוד</span>';
    inner.appendChild(more);

    var menu = document.createElement('div');
    menu.className = 'ibar-menu';
    /* 29/12 the phone: "עוד" is a sheet from the bottom (a dialog: focus stays inside, Escape closes), with a handle to pull it down and a backdrop behind it */
    menu.id = 'ibarMore'; menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-modal', 'true'); menu.setAttribute('aria-label', 'עוד'); menu.tabIndex = -1;
    var shade = document.createElement('div'); shade.className = 'ibar-shade'; shade.setAttribute('aria-hidden', 'true');
    var grab = document.createElement('div'); grab.className = 'ibar-grab'; grab.setAttribute('aria-hidden', 'true'); menu.appendChild(grab);
    var trow = null;   /* the tasks row (the bar has five slots): shown once the tasks panel is there for this person, with its count */
    /* 29/12 Richard: "בטלפון הכפתור של עוד מאוד מבולגן ומפוצץ… תעיף מה שלא צריך תחת דברים אחרים". It was ~30 flat rows.
       Now: the two sections that have no place in the bar (צוות, ניהול — each opens with its own row of parts on top), the account,
       the theme, and two closed drawers: system pages and the outside tools. Nothing was removed from the product. */
    (function () {
      var row = function (href, label, icon, adm, ext) { var a = document.createElement('a'); a.href = ext ? href : rel(href); if (ext) { a.target = '_blank'; a.rel = 'noopener'; } a.className = 'tl mrow' + (adm ? ' adm' : ''); a.innerHTML = (icon || '') + '<span></span>'; a.lastChild.textContent = label; if (!ext && keyOf(href) === HERE) a.style.color = '#C7AE7A'; return a; };
      var drawer = function (title, adm) { var d = document.createElement('details'); d.className = 'mdr' + (adm ? ' adm' : ''); var su = document.createElement('summary'); su.textContent = title; d.appendChild(su); d.addEventListener('click', function (e) { e.stopPropagation(); }); menu.appendChild(d); return d; };
      if (!TASKS_IN_BAR) { trow = row('tasks.html', 'משימות', tasksIco, false); trow.classList.add('af-tasks'); trow.style.display = 'none'; var tn = document.createElement('i'); tn.className = 'af-n'; trow.appendChild(tn); menu.appendChild(trow); }
      menu.appendChild(row('crew.html', 'צוות, דיילות וגיוס', ic.host, true));
      menu.appendChild(row('admin.html?view=ctl', 'ניהול ושליטה', ic.ops, true));
      menu.appendChild(row('login.html', 'החשבון שלי · התנתקות', ic.people, false));
      var mt = document.createElement('a'); mt.href = '#'; mt.className = 'tl mrow'; mt.innerHTML = moon + '<span>תצוגה כהה / בהירה</span>'; mt.addEventListener('click', function (e) { e.preventDefault(); flipTheme(); }); menu.appendChild(mt);
      var sys = drawer('מערכת', true);
      [{ href: 'live.html', label: 'לוג חי' }, { href: 'future.html', label: 'מה מתוכנן · שיחות חיות' }].forEach(function (t) { sys.appendChild(row(t.href, t.label, '', true)); });
      var out = drawer('כלים חיצוניים', true);
      EXTERNAL.forEach(function (t) { out.appendChild(row(t.href, t.label, '', true, true)); });
      TOOLS.forEach(function (t) { if (t.group) { var g = document.createElement('div'); g.className = 'g'; g.textContent = t.group; out.appendChild(g); return; } out.appendChild(row(t.href, t.label, '', true, true)); });
    })();

    /* "עוד" is lit while its sheet is open, and on every page that has no slot of its own in the bar (צוות, ניהול, tasks, the system pages) */
    var paintMore = function () { more.classList.toggle('on', menu.classList.contains('on') || !inner.querySelector(':scope > a.on:not(.np)')); };
    var openSheet = function () {
      if (menu.classList.contains('on')) return;
      closeAcct(false); menu.classList.remove('drag'); shade.classList.remove('drag'); menu.style.transform = ''; shade.style.opacity = '';
      menu.classList.add('on'); shade.classList.add('on'); more.setAttribute('aria-expanded', 'true'); paintMore();
      try { menu.focus({ preventScroll: true }); } catch (e) { try { menu.focus(); } catch (e2) {} }
    };
    var closeSheet = function (back) {
      if (!menu.classList.contains('on')) return;
      menu.classList.remove('on', 'drag'); shade.classList.remove('on', 'drag'); menu.style.transform = ''; shade.style.opacity = '';
      more.setAttribute('aria-expanded', 'false'); paintMore();
      if (back) { try { more.focus({ preventScroll: true }); } catch (e) {} }
    };
    more.addEventListener('click', function (e) { e.stopPropagation(); if (menu.classList.contains('on')) closeSheet(false); else openSheet(); });
    /* a press on the sheet's own surface (between rows, on the handle) is not a press outside it */
    menu.addEventListener('click', function (e) { if (!(e.target.closest && e.target.closest('a,button,summary'))) e.stopPropagation(); });
    document.addEventListener('keydown', function (e) {
      if (!menu.classList.contains('on')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeSheet(true); return; }
      if (e.key !== 'Tab') return;
      var f = [].filter.call(menu.querySelectorAll('a[href],button,summary'), function (x) { var dt = x.closest('details:not([open])'); return x.offsetParent !== null && (!dt || (x.tagName === 'SUMMARY' && x.parentNode === dt)); });
      if (!f.length) { e.preventDefault(); return; }
      var ae = document.activeElement, inside = menu.contains(ae) && ae !== menu;
      if (e.shiftKey && (!inside || ae === f[0])) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (!inside || ae === f[f.length - 1])) { e.preventDefault(); f[0].focus(); }
    });
    /* the handle: the sheet follows the finger down; on release a quick flick closes it, so does more than a third of the way; anything less springs back */
    (function () {
      var on = false, y0 = 0, dy = 0, v = 0, lastY = 0, lastT = 0, h = 1;
      grab.addEventListener('pointerdown', function (e) {
        if (!menu.classList.contains('on') || (e.pointerType === 'mouse' && e.button !== 0)) return;
        on = true; y0 = lastY = e.clientY; lastT = e.timeStamp; dy = 0; v = 0; h = menu.offsetHeight || 1;
        try { grab.setPointerCapture(e.pointerId); } catch (x) {}
        menu.classList.add('drag'); shade.classList.add('drag'); e.preventDefault();
      });
      grab.addEventListener('pointermove', function (e) {
        if (!on) return;
        var dt = e.timeStamp - lastT; if (dt > 0) { v = .7 * ((e.clientY - lastY) / dt) + .3 * v; lastY = e.clientY; lastT = e.timeStamp; }
        dy = Math.max(0, e.clientY - y0);
        menu.style.transform = 'translateY(' + dy + 'px)'; shade.style.opacity = String(Math.max(0, 1 - dy / h));
      });
      var end = function (e) {
        if (!on) return; on = false;
        try { grab.releasePointerCapture(e.pointerId); } catch (x) {}
        if (e.timeStamp - lastT > 90) v = 0;   /* the finger stood still before it lifted */
        var shut = e.type !== 'pointercancel' && (v > .5 || (dy > h * .35 && v > -.2));
        menu.classList.remove('drag'); shade.classList.remove('drag'); menu.style.transform = ''; shade.style.opacity = '';
        if (shut) closeSheet(false);
      };
      grab.addEventListener('pointerup', end); grab.addEventListener('pointercancel', end);
    })();
    /* the alerts and install rows follow the account entry: the account menu on the computer, "עוד" on the phone */
    var mq = window.matchMedia ? matchMedia('(max-width:768px)') : null;
    var seat = function () {
      if (mq && mq.matches) { closeAcct(false); var la = menu.querySelector('a.tl[href$="login.html"]'); if (la) la.parentNode.insertBefore(aslot, la.nextSibling); else menu.appendChild(aslot); }
      else amenu.appendChild(aslot);
    };
    seat(); if (mq) { if (mq.addEventListener) mq.addEventListener('change', seat); else if (mq.addListener) mq.addListener(seat); }
    document.addEventListener('click', function () { closeSheet(false); });
    /* the dark area above the sheet closes it by its own listener too: Safari on the iPhone does not pass a press on a plain
       element up to the document */
    shade.addEventListener('click', function () { closeSheet(false); });
    var isPhone = function () { return !!(mq && mq.matches); };
    /* the tasks button of the bar (assets/teampanel.js puts it before "עוד") is the first row of the sheet on the phone; its count is copied to the row and to a dot on "עוד" */
    var syncTasks = function () {
      if (!trow) return;
      var dk = inner.querySelector('.tp-dock'), dot = dk && dk.querySelector('.tp-dot'), n = dot ? dot.textContent : '', want = dk ? '' : 'none';
      if (trow.style.display !== want) trow.style.display = want;
      var tn = trow.querySelector('.af-n'); if (tn.textContent !== n) tn.textContent = n;
      var md = more.querySelector('.af-dot');
      if (n) { if (!md) { md = document.createElement('i'); md.className = 'af-dot'; md.setAttribute('aria-label', 'משימות ממתינות'); more.appendChild(md); } if (md.textContent !== n) md.textContent = n; }
      else if (md) md.remove();
    };
    try { new MutationObserver(syncTasks).observe(inner, { childList: true, subtree: true, characterData: true }); } catch (e) {}
    /* a slot answers the finger on the way down (a class, because :active waits on iOS) */
    var pressed = null, unpress = function () { if (pressed) { pressed.classList.remove('af-press'); pressed = null; } };
    inner.addEventListener('pointerdown', function (e) { var sl = e.target.closest && e.target.closest('.ibar-in > a, .ibar-in > .ibar-more'); if (!sl || !isPhone()) return; unpress(); pressed = sl; sl.classList.add('af-press'); });
    ['pointerup', 'pointercancel'].forEach(function (ev) { document.addEventListener(ev, unpress, true); }); window.addEventListener('pageshow', unpress);
    /* a tap on the slot of the page that is already open goes to its top (the window and whatever scrolls under the middle of the screen) */
    var toTop = function () {
      var how = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      var up = function (x) { try { x.scrollTo({ top: 0, behavior: how }); } catch (e) { if (x === window) window.scrollTo(0, 0); else x.scrollTop = 0; } };
      up(window);
      var el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
      while (el && el !== document.body && el !== document.documentElement) { if (el.scrollTop > 0) up(el); el = el.parentElement; }
    };
    inner.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('.ibar-in > a'); if (!a || !isPhone() || !a.classList.contains('on') || e.metaKey || e.ctrlKey || e.shiftKey) return;
      var u; try { u = new URL(a.href, location.href); } catch (x) { return; }
      if (u.pathname !== location.pathname || u.search !== location.search || u.hash !== location.hash) return;   /* a part of the section is open: the slot opens the section's first page, as before */
      e.preventDefault(); toTop();
    });
    /* the bar steps aside while the keyboard is open (the visible area is much shorter than the screen and a field has the focus) */
    if (window.visualViewport) (function () {
      var vv = window.visualViewport, fullH = window.innerHeight, fullW = window.innerWidth;
      var kb = function () {
        if (window.innerWidth !== fullW) { fullW = window.innerWidth; fullH = window.innerHeight; }
        var ae = document.activeElement, typing = !!ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable) && !/^(checkbox|radio|button|submit|range|file|color)$/.test(ae.type || '');
        if (!typing) fullH = Math.max(fullH, window.innerHeight);
        document.documentElement.classList.toggle('ibar-kb', isPhone() && typing && fullH - vv.height > 120);
      };
      vv.addEventListener('resize', kb); document.addEventListener('focusin', kb); document.addEventListener('focusout', function () { setTimeout(kb, 60); });
    })();

    nav.appendChild(inner);
    /* collapse the rail to icons only (desktop), remembered in this browser */
    var col = document.createElement('button');
    col.type = 'button'; col.className = 'ibar-col';
    var paintCol = function () { var c = document.documentElement.classList.contains('ibar-c'); col.innerHTML = chev; col.setAttribute('aria-label', c ? 'הרחבת התפריט' : 'כיווץ התפריט'); col.title = c ? 'הרחבת התפריט' : 'כיווץ התפריט'; col.setAttribute('aria-expanded', c ? 'false' : 'true'); };
    col.addEventListener('click', function () { var c = document.documentElement.classList.toggle('ibar-c'); try { if (c) localStorage.setItem(CK, '1'); else localStorage.removeItem(CK); } catch (e) {} paintCol(); });
    paintCol(); hd.appendChild(col);
    var mg = document.createElement('div'); mg.className = 'ibar-mg'; mg.setAttribute('aria-label', 'ניהול');
    (function () { var a = link(ADMIN, current); a.title = 'ניהול: ' + MGMT.map(function (m) { return m.label; }).join(' · '); mg.appendChild(a); })();
    nav.appendChild(mg);

    var secNow = function () { return INTERNAL.filter(function (i) { return i.sub && isOn(i); })[0] || (isOn(ADMIN) ? ADMIN : undefined); };
    var sec = secNow();
    var DOTS = {};   /* part of a page -> how many things wait there (a red dot on its button and on its section) */
    var paintDots = function () {
      [].forEach.call(document.querySelectorAll('.ibar-dot'), function (d) { d.remove(); });
      var dot = function (a, n) { var d = document.createElement('i'); d.className = 'ibar-dot'; d.textContent = n > 9 ? '9+' : String(n); d.setAttribute('aria-label', n + ' ממתינים'); a.appendChild(d); };
      var tops = inner.querySelectorAll(':scope > a:not(.ibar-brand)');
      INTERNAL.forEach(function (i, ix) { var sum = 0; (i.sub || []).forEach(function (x) { sum += DOTS[fullKey(x.href)] || 0; }); if (sum && tops[ix]) dot(tops[ix], sum); });
      [].forEach.call(document.querySelectorAll('.ibar-sub a'), function (a) { var n = DOTS[a.dataset.k] || 0; if (n) dot(a, n); });
    };
    var buildRow = function () {
      var old = top.querySelector('.ibar-sub'); if (old) old.remove();
      document.body.classList.toggle('has-sub', !!sec); document.body.classList.toggle('ibar-mgmt', sec === ADMIN);
      try { var sm = JSON.parse(localStorage.getItem('ishur_af_sub') || '{}') || {}, sv = sec ? 1 : 0; if (sm[HERE] !== sv) { sm[HERE] = sv; localStorage.setItem('ishur_af_sub', JSON.stringify(sm)); } } catch (e) {}   /* next/assets/appfeel.js keeps the row's place before the first paint */
      if (!sec) return;
      var row = document.createElement('div'); row.className = 'ibar-sub';
      row.setAttribute('aria-label', sec.label);
      sec.sub.forEach(function (x) { var a = document.createElement('a'); a.href = rel(x.href); a.textContent = x.label; a.dataset.k = fullKey(x.href); row.appendChild(a); });
      top.insertBefore(row, corner);
    };
    buildRow();
    /* the phone: the lit part of the row is brought to the middle of the row (the row scrolls sideways), without moving the page */
    var showOn = function () {
      var row = top.querySelector('.ibar-sub'), a = row && row.querySelector('a.on'); if (!a || !row.clientWidth || row.scrollWidth <= row.clientWidth) return;
      var rr = row.getBoundingClientRect(), ar = a.getBoundingClientRect(), dx = (ar.left + ar.width / 2) - (rr.left + rr.width / 2);
      if (Math.abs(dx) > 1) row.scrollLeft += dx;
    };
    /* which part of the page is showing: body[data-sub] drives the page CSS below, and the chooser follows the #part */
    var page = (location.pathname.split('/').pop() || 'admin.html');
    if (page === 'leads-new.html') page = 'leads.html';   /* same in-page parts (list / script / pay links) */
    document.body.dataset.page = page;
    var syncSub = function () {
      var h = (location.hash || '').slice(1);
      document.body.dataset.sub = h || 'main';
      var k = hereFull();
      var now = secNow();
      if (now !== sec) { sec = now; buildRow(); var tops = inner.querySelectorAll(':scope > a:not(.ibar-brand)'); INTERNAL.forEach(function (i, ix) { if (!tops[ix]) return; var on = i === sec; tops[ix].classList.toggle('on', on); if (on) tops[ix].setAttribute('aria-current', 'page'); else tops[ix].removeAttribute('aria-current'); }); var ma = mg.querySelector('a'); if (ma) { ma.classList.toggle('on', sec === ADMIN); if (sec === ADMIN) ma.setAttribute('aria-current', 'page'); else ma.removeAttribute('aria-current'); } }
      var k2 = HERE + '#' + h.split(':')[0];   /* 29/12 an inner screen with an argument (crew.html#calendar:host, #avail:<person>) lights its screen's entry */
      if (k2 !== k && !document.querySelector('.ibar-sub a[data-k="' + k.replace(/["\\]/g, '') + '"]')) k = k2;
      var subs = [].slice.call(document.querySelectorAll('.ibar-sub a')), exact = subs.some(function (a) { return a.dataset.k === k; });   /* a page with its own inner tabs (the staff page): its entry stays lit on every inner tab */
      subs.forEach(function (a) { var on = exact ? a.dataset.k === k : a.dataset.k === HERE + '#'; a.className = on ? 'on' : ''; if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
      paintDots(); paintMore(); showOn();
      if (page === 'clients.html') { var tb = document.querySelector('.tab[data-tab="' + (h || 'clients') + '"]'); if (tb && tb.getAttribute('aria-selected') !== 'true') tb.click(); if (location.hash.slice(1) !== h) { try { history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch (e) {} } }
      if (page === 'leads.html') { var f = document.getElementById('pbfold'); if (f && (h === 'script' || h === 'paylink')) f.open = true; }
    };
    window.addEventListener('hashchange', syncSub);
    /* 22/12 a signed-in admin is known a moment after the bar is built (the tasks panel sets html.ibar-adm): a part that belongs to ניהול is then moved there */
    try { var wasAdm = document.documentElement.classList.contains('ibar-adm'); new MutationObserver(function () { var a = document.documentElement.classList.contains('ibar-adm'); if (a !== wasAdm) { wasAdm = a; syncSub(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
    /* the notch and the home bar: without viewport-fit=cover the safe-area insets are always 0 */
    try { var vp = document.querySelector('meta[name=viewport]'); if (vp && !/viewport-fit/.test(vp.content)) vp.content += ', viewport-fit=cover'; } catch (e) {}
    /* in the page before the first sync, so the current pill is found and marked */
    document.body.insertBefore(top, document.body.firstChild);
    document.body.insertBefore(nav, document.body.firstChild);
    document.documentElement.classList.remove('af-ph', 'af-sub');   /* the bar is here: the place kept for it by next/assets/appfeel.js is its own now */
    syncSub();
    /* what waits for us: designs a client asked for and nobody sent yet (asked at most once every two minutes) */
    (function () {
      var show = function (n) { DOTS[fullKey('clients.html#designs')] = Number(n) || 0; paintDots(); };
      try { var c = JSON.parse(sessionStorage.getItem('ishur_dots') || 'null'); if (c && Date.now() - c.t < 120000) { show(c.dz); return; } } catch (e) {}
      var cfg = window.ISHUR_CONFIG, k = ''; try { k = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
      if (!cfg || !cfg.endpoint || !k) return;
      fetch(cfg.endpoint('design-list'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_key: k }) }).then(function (r) { return r.json(); }).then(function (d) {
        if (!d || !d.ok) return; try { sessionStorage.setItem('ishur_dots', JSON.stringify({ t: Date.now(), dz: d.waiting || 0 })); } catch (e) {} show(d.waiting || 0);
      }).catch(function () {});
    })();
    document.body.appendChild(shade); document.body.appendChild(menu);
    document.body.appendChild(tmenu);
    document.body.appendChild(amenu);
    try { document.dispatchEvent(new CustomEvent('ishur:bar')); } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();

/* 16/11 sign-in guard (auth.js on the Worker): once sign-in is required, a page opened without a Google session goes to the
   login page and comes back after it; a session that expires mid-work does the same on its next request. */
(function () {
  try {
    var here = location.pathname.split('/').pop();
    if (here === 'login.html' || /[?&]embed=1/.test(location.search)) return;
    var API = (window.ISHUR_CONFIG && window.ISHUR_CONFIG.endpoint) ? window.ISHUR_CONFIG.endpoint('status').replace(/\/api\/status$/, '') : 'https://go.ishur.io';
    var gone = false, toLogin = function () { if (gone) return; gone = true; location.replace('/next/login.html?back=' + encodeURIComponent(location.pathname + location.search + location.hash)); };
    var of = window.fetch;
    if (of) window.fetch = function () { return of.apply(this, arguments).then(function (r) { if (r && r.status === 401) { try { r.clone().json().then(function (j) { if (j && j.error === 'login-required') toLogin(); }).catch(function () {}); } catch (e) {} } return r; }); };
    (of || fetch)(API + '/api/auth/config').then(function (r) { return r.json(); }).then(function (c) {
      var k = ''; try { k = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
      /* 16/11: nobody types a key any more. With no key at all the old "מפתח גישה" box is replaced by the sign-in page (on the real site only). */
      if (c && c.configured && !k && /(^|\.)ishur\.io$/.test(location.hostname)) { toLogin(); return; }
      if (!c || !c.enforce) return;
      if (!/^us\./.test(k)) toLogin();
    }).catch(function () {});
  } catch (e) {}
})();

/* 16/11 the full per-user log (Richard: "מי לחץ מה, כל דבר"): every screen a signed-in user opens and every button or link
   they press goes to the action log under their Google account. Sent in small batches; nothing is sent without a Google session. */
(function () {
  try {
    var k = ''; try { k = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
    if (!/^us\./.test(k) || location.pathname.split('/').pop() === 'login.html') return;
    var API = (window.ISHUR_CONFIG && window.ISHUR_CONFIG.endpoint) ? window.ISHUR_CONFIG.endpoint('status').replace(/\/api\/status$/, '') : 'https://go.ishur.io';
    var q = [], where = function () { return (location.pathname.split('/').pop() || 'admin.html') + location.search.replace(/([?&])(key|k|t|token)=[^&]*/gi, '$1$2=…') + location.hash; };
    var clean = function (s) { return String(s || '').replace(/\s+/g, ' ').replace(/\+?\d[\d\- ]{7,}\d/g, '…').trim().slice(0, 60); };
    var add = function (a) { if (q.length < 60) q.push({ a: a, p: where().slice(0, 110) }); };
    var flush = function (last) { if (!q.length) return; var items = q.splice(0, 30); try { fetch(API + '/api/auth/track', { method: 'POST', keepalive: !!last, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: k, items: items }) }).catch(function () {}); } catch (e) {} };
    add('פתח מסך'); window.addEventListener('hashchange', function () { add('עבר לחלק'); });
    document.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('button,a,summary,[role=button],[role=tab],input[type=checkbox],input[type=radio],label.btn') : null; if (!el) return;
      var t = clean(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.name || el.id);
      add('לחץ: ' + (t || el.tagName.toLowerCase()));
    }, true);
    document.addEventListener('change', function (e) { var el = e.target; if (el && el.tagName === 'SELECT') add('בחר: ' + clean(el.getAttribute('aria-label') || el.name || el.id) + ' = ' + clean(el.options[el.selectedIndex] && el.options[el.selectedIndex].text)); }, true);
    setInterval(function () { flush(false); }, 8000); setTimeout(function () { flush(false); }, 1500);
    window.addEventListener('pagehide', function () { flush(true); });
  } catch (e) {}
})();

/* 16/11 Richard: every user is greeted by their own name. The signed-in user's name is read once per tab and kept in
   sessionStorage (ishur_me); a page that shows a greeting (#hello with data-greet) is filled in when it arrives. */
(function () {
  try {
    var k = ''; try { k = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
    if (!/^us\./.test(k)) return;
    var put = function (m) { var h = document.getElementById('hello'); if (h && h.dataset.greet && m && m.name) h.textContent = h.dataset.greet + ', ' + m.name; };
    var c = null; try { c = JSON.parse(sessionStorage.getItem('ishur_me') || 'null'); } catch (e) {}
    if (c && c.k === k.slice(-12)) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { put(c); }); else put(c); return; }
    var API = (window.ISHUR_CONFIG && window.ISHUR_CONFIG.endpoint) ? window.ISHUR_CONFIG.endpoint('status').replace(/\/api\/status$/, '') : 'https://go.ishur.io';
    fetch(API + '/api/auth/me', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: k }) }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.ok || !j.user) return; var m = { name: String(j.user.name || '').slice(0, 40), email: j.user.email, k: k.slice(-12) };
      try { sessionStorage.setItem('ishur_me', JSON.stringify(m)); if (j.user.home) localStorage.setItem('ishur_home', j.user.home); if (j.user.home_m) localStorage.setItem('ishur_home_m', j.user.home_m); } catch (e) {} put(m); setTimeout(function () { put(m); }, 1500);
    }).catch(function () {});
  } catch (e) {}
})();

/* 25/11 the team panel (משימות צוות, on the left) and the role-based menu: one file for both bars */
(function () {
  try {
    if (/[?&]embed=1/.test(location.search) || document.querySelector('script[data-teampanel]')) return;
    if (!window.IshurRec && !document.querySelector('script[src*="rec-player.js"]')) { var rp = document.createElement('script'); rp.src = '/assets/rec-player.js?v=3'; rp.defer = true; document.head.appendChild(rp); }   /* 26/11: our player replaces every <audio controls> */
    var s = document.createElement('script'); s.src = '/assets/teampanel.js?v=16'; s.defer = true; s.setAttribute('data-teampanel', '1');
    (document.head || document.documentElement).appendChild(s);
  } catch (e) {}
})();

/* 28/11 Richard: "הסתרת נתונים" — on the data pages (סקירה, כספים, קמפיינים, דוחות) numbers start hidden on every entry,
   so the page can be opened in public. One quiet eye icon in the top corner (next to dark/light) reveals them for this tab only
   (sessionStorage); a new tab starts hidden again. Only NUMBERS are hidden (Richard: not the charts): every element inside
   #main whose own text has a digit, ₪ or % gets .ish-num, re-marked when the page re-renders (MutationObserver, before paint). */
(function () {
  try {
    var page = location.pathname.split('/').pop() || 'admin.html';
    var view = (location.search.match(/[?&]view=([a-z]+)/) || [])[1] || '';
    var isData = (page === 'admin.html' && (!view || view === 'money' || view === 'camp')) || page === 'ad-report.html' || page === 'report.html';
    if (!isData || /[?&]embed=1/.test(location.search)) return;
    var SK = 'ish_priv_show';
    var shown = false; try { shown = sessionStorage.getItem(SK) === '1'; } catch (e) {}
    var root = document.documentElement;
    var st = document.createElement('style');
    st.textContent =
      '@media screen{html.ish-priv #main .ish-num,html.ish-priv #main input:is([type=number],[type=text],:not([type])):not(:focus){filter:blur(6px)!important;user-select:none}}' +
      '#main .ish-num{transition:filter .15s}' +
      '.ish-eye.fl{position:fixed;top:calc(8px + env(safe-area-inset-top));left:8px;z-index:9000;background:var(--card,#fff);color:var(--ink,#111)}';
    document.head.appendChild(st);
    var NUM = /[\d₪%]/;
    function mark(scope) {
      var main = document.getElementById('main'); if (!main) return;
      var w = document.createTreeWalker(scope && main.contains(scope) ? scope : main, NodeFilter.SHOW_TEXT, null), n;
      while ((n = w.nextNode())) {
        var p = n.parentElement;
        if (!p || !NUM.test(n.nodeValue) || p.classList.contains('ish-num')) continue;
        if (p.closest('svg,canvas,script,style,button,select,option,input,textarea')) continue;   /* charts and controls stay sharp */
        /* a number next to a chart inside one element: blur just the number, not the chart beside it */
        if (p.querySelector('svg,canvas')) { var sp = document.createElement('span'); sp.className = 'ish-num'; p.insertBefore(sp, n); sp.appendChild(n); continue; }
        p.classList.add('ish-num');
      }
    }
    var mo = new MutationObserver(function (list) { for (var i = 0; i < list.length; i++) { var t = list[i].target; mark(t.nodeType === 1 ? t : t.parentElement); } });
    var ICON = {
      eye: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
      off: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 5.7A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16.5 16.5 0 0 1-2.6 3.4M6.6 6.6C3.9 8.3 2.5 12 2.5 12S6 18.5 12 18.5c1.9 0 3.5-.6 4.9-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>'
    };
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'ibar-ico ish-eye'; btn.id = 'ishPrivBtn';
    function apply() {
      root.classList.toggle('ish-priv', !shown);
      btn.innerHTML = shown ? ICON.eye : ICON.off;
      var t = shown ? 'הסתרת המספרים' : 'הצגת המספרים';
      btn.setAttribute('aria-label', t); btn.title = t; btn.setAttribute('aria-pressed', String(shown));
    }
    btn.addEventListener('click', function () { shown = !shown; try { shown ? sessionStorage.setItem(SK, '1') : sessionStorage.removeItem(SK); } catch (e) {} apply(); });
    root.classList.toggle('ish-priv', !shown);   /* before paint: no flash of numbers */
    function place() {
      var c = document.querySelector('.ibar-corner');
      if (c) { btn.classList.remove('fl'); c.insertBefore(btn, c.firstChild); }
      else if (!btn.parentNode) { btn.classList.add('fl'); document.body.appendChild(btn); }
    }
    function start() {
      place(); apply(); mark();
      var main = document.getElementById('main');
      mo.observe(main || document.body, { childList: true, characterData: true, subtree: true });
      if (!main) { var w = new MutationObserver(function () { var m = document.getElementById('main'); if (m) { w.disconnect(); mo.disconnect(); mo.observe(m, { childList: true, characterData: true, subtree: true }); mark(); } }); w.observe(document.body, { childList: true, subtree: true }); }
    }
    document.addEventListener('ishur:bar', place);
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  } catch (e) {}
})();
