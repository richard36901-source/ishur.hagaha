/* 28/11 Richard: "בסגנון הזה … במקום האימוג'י שיהיה בכל מקום ככה". One small set of thin line icons for every client
   screen (the board, the personal area, seating, budget, the QR / print pages, the setup page), drawn like the theme
   button's sun in assets/theme3.js: 24×24 grid, 1.6 stroke, round caps and joins, currentColor, no fill.
   Use:
     · markup:  <svg class="ic" aria-hidden="true"><use href="#ic-bus"/></svg>  (the sprite is added to <body> by this file)
     · script:  IshurIcons.svg('bus')  → the same markup as a string;  IshurIcons.svg('trophy', 'ic ic-lg') for a big one
   Icons are decorative (aria-hidden): the text beside them, or the control's aria-label, carries the meaning.
   The guests' WhatsApp messages and the invitation wording are not touched — emoji there stay. */
(function () {
  if (window.IshurIcons) return;
  var P = {
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    install: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M12 7.5v6.5M9.5 11.5 12 14l2.5-2.5M11 18.5h2"/>',
    qr: '<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.2"/><path d="M14 14h2.8v2.8M20.5 14v.01M14 20.5h.01M17.6 20.5h2.9v-2.9"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.3 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.3-3.5-8.5s1.1-6 3.5-8.5z"/>',
    palette: '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.1 0 1.8-.7 1.8-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7h2a4 4 0 0 0 4-4c0-4-3.8-7.3-8.5-7.3z"/><path d="M7.6 11.6h.01M9.8 7.7h.01M14.2 7.7h.01M16.6 11h.01" stroke-width="2.4"/>',
    bus: '<rect x="4.5" y="3.5" width="15" height="14" rx="2.5"/><path d="M4.5 11h15M8 7h8M8 17.5V20M16 17.5V20M8 14.3h.01M16 14.3h.01"/>',
    chair: '<path d="M7.5 12V5a1.5 1.5 0 0 1 1.5-1.5h6A1.5 1.5 0 0 1 16.5 5v7"/><path d="M5.5 12h13v3h-13zM7 15v5.5M17 15v5.5"/>',
    printer: '<path d="M7 8.5V3.5h10v5"/><rect x="3.5" y="8.5" width="17" height="8" rx="2"/><path d="M7 14h10v6.5H7zM17 11.5h.01"/>',
    wallet: '<path d="M18.5 7V5.5A1.5 1.5 0 0 0 17 4H6a2.5 2.5 0 0 0 0 5h13a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H6A2.5 2.5 0 0 1 3.5 17V6.5"/><path d="M16.5 14.2h.01" stroke-width="2.4"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4.5h-4.5"/>',
    download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15"/>',
    share: '<path d="M12 3.5v11M8 7.5l4-4 4 4M8.5 10.5h-2A1.5 1.5 0 0 0 5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7a1.5 1.5 0 0 0-1.5-1.5h-2"/>',
    heart: '<path d="M12 19.8s-7.5-4.5-7.5-10A4.3 4.3 0 0 1 12 7.1a4.3 4.3 0 0 1 7.5 2.7c0 5.5-7.5 10-7.5 10z"/>',
    video: '<rect x="3" y="6.5" width="12.5" height="11" rx="2.5"/><path d="M15.5 10.5l5-3v9l-5-3"/>',
    gift: '<rect x="3.5" y="8" width="17" height="4" rx="1"/><path d="M5 12v8.5h14V12M12 8v12.5M12 8H8.3a2.2 2.2 0 1 1 0-4.5C10.8 3.5 12 8 12 8zM12 8h3.7a2.2 2.2 0 1 0 0-4.5C13.2 3.5 12 8 12 8z"/>',
    trophy: '<path d="M7.5 3.5h9V9a4.5 4.5 0 0 1-9 0zM7.5 5.5h-3V7a3 3 0 0 0 3 3M16.5 5.5h3V7a3 3 0 0 1-3 3M12 13.5V17M9 20.5l.8-3.5h4.4l.8 3.5z"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    gear: '<path d="M18.35 10.2l2.45-.08v3.76l-2.45-.08-.59 1.42 1.79 1.68-2.65 2.65-1.68-1.79-1.42.59.08 2.45h-3.76l.08-2.45-1.42-.59-1.68 1.79-2.65-2.65 1.79-1.68-.59-1.42-2.45.08v-3.76l2.45.08.59-1.42-1.79-1.68 2.65-2.65 1.68 1.79 1.42-.59-.08-2.45h3.76l-.08 2.45 1.42.59 1.68-1.79 2.65 2.65-1.79 1.68z"/><circle cx="12" cy="12" r="2.8"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="M20.5 15.5l-4.5-4.5-8.5 8.5"/>',
    hourglass: '<path d="M7 3.5h10M7 20.5h10M8 3.5c0 4 2.5 5.5 4 8.5 1.5-3 4-4.5 4-8.5M8 20.5c0-4 2.5-5.5 4-8.5 1.5 3 4 4.5 4 8.5"/>',
    alert: '<path d="M10.3 4.6 3.1 17.2A2 2 0 0 0 4.8 20h14.4a2 2 0 0 0 1.7-2.8L13.7 4.6a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5M12 17h.01"/>',
    utensils: '<path d="M4.5 3.5V8a2.5 2.5 0 0 0 5 0V3.5M7 3.5v17M17.5 20.5v-17c-2 1-3.5 3.4-3.5 6.5v4h3.5"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7M12 16.9h.01"/>',
    clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 3h6v3H9zM8.5 11h7M8.5 15h5"/>',
    star: '<path d="M12 3.8l2.5 5.2 5.6.7-4.1 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.7z"/>',
    user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c.8-3.8 3.8-6 7.5-6s6.7 2.2 7.5 6"/>',
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    file: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5M9 13h6M9 16.5h4"/>',
    chat: '<path d="M12 4c4.7 0 8.5 3.2 8.5 7.2s-3.8 7.2-8.5 7.2c-1.1 0-2.2-.2-3.2-.5L4 19.5l1.3-3.7c-1.1-1.3-1.8-2.9-1.8-4.6C3.5 7.2 7.3 4 12 4z"/>',
    check: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.3l2.5 2.5 4.9-5.1"/>',
    pen: '<path d="M4 20l1-4L16 5a2.1 2.1 0 0 1 3 3L8 19zM14 7l3 3"/>',
    car: '<path d="M5.5 12l1.6-4.3A2 2 0 0 1 9 6.5h6a2 2 0 0 1 1.9 1.2l1.6 4.3"/><path d="M4 12h16v4.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM7 17.5v2M17 17.5v2M7.5 14.7h.01M16.5 14.7h.01"/>',
    ticket: '<path d="M3.5 8A1.5 1.5 0 0 1 5 6.5h14A1.5 1.5 0 0 1 20.5 8v2a2 2 0 0 0 0 4v2a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16v-2a2 2 0 0 0 0-4z"/><path d="M14.5 6.5v2M14.5 11v2M14.5 15.5v2"/>',
    pin: '<path d="M12 20.5s-6-5.4-6-10.5a6 6 0 0 1 12 0c0 5.1-6 10.5-6 10.5z"/><circle cx="12" cy="10" r="2.2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    up: '<path d="M6.5 14.5 12 9l5.5 5.5"/>',
    down: '<path d="M6.5 9.5 12 15l5.5-5.5"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
    sparkle: '<path d="M11 3.5l1.6 4.9 4.9 1.6-4.9 1.6L11 16.5l-1.6-4.9L4.5 10l4.9-1.6z"/><path d="M18 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
    /* 28/11 the calls log: play a recording, open a row, copy a link, a call's length */
    play: '<path d="M8 5.2v13.6a.6.6 0 0 0 .9.5l10.6-6.8a.6.6 0 0 0 0-1L8.9 4.7a.6.6 0 0 0-.9.5z"/>',
    chevron: '<path d="M6.5 9.5 12 15l5.5-5.5"/>',
    link: '<path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  };
  var ATTR = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
  /* inline (no sprite needed): safe in strings that are rendered before the sprite exists, or copied elsewhere */
  function svg(name, cls) {
    var p = P[name]; if (!p) return '';
    return '<svg class="' + (cls || 'ic') + '" viewBox="0 0 24 24" ' + ATTR + '>' + p + '</svg>';
  }
  var CSS = '.ic{width:1.25em;height:1.25em;flex:none;display:inline-block;vertical-align:-.25em;margin-inline-end:.4em;overflow:visible}' +
    '.ic-only{margin-inline-end:0}.ic-lg{width:2.4rem;height:2.4rem;margin:0;stroke-width:1.3;vertical-align:middle}';
  function addCss() {
    if (document.getElementById('ic-css')) return;
    var st = document.createElement('style'); st.id = 'ic-css'; st.textContent = CSS;
    var h = document.head || document.documentElement; h.insertBefore(st, h.firstChild);
  }
  function addSprite() {
    if (!document.body || document.getElementById('ic-sprite')) return;
    var s = '<svg id="ic-sprite" xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true" focusable="false">';
    for (var k in P) s += '<symbol id="ic-' + k + '" viewBox="0 0 24 24" ' + ATTR + '>' + P[k] + '</symbol>';
    var d = document.createElement('div'); d.innerHTML = s + '</svg>';
    document.body.insertBefore(d.firstChild, document.body.firstChild);
  }
  addCss();
  if (document.body) addSprite(); else document.addEventListener('DOMContentLoaded', addSprite);
  /* 29/11 the ONE chevron of the design language (assets/controls.css .ic-chev): chev() down, chev('up' | 'go' | 'back') */
  function chev(mod) { return '<svg class="ic-chev' + (mod ? ' ic-chev-' + mod : '') + '" aria-hidden="true" focusable="false"><use href="#ic-chevron"/></svg>'; }
  window.IshurIcons = { svg: svg, chev: chev, names: Object.keys(P) };
})();
