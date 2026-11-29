/* ishur.io · assets/subpage.js · behaviour of the board's own pages (seating, budget, the event schedule, the print
   list). Look: assets/subpage.css + assets/controls.css. Load in <head>, after assets/theme3.js and before the page's
   own script.
     · the saved (or the device's) light / dark choice is applied before first paint, and the header's theme button
       (#themeTog) is bound to the same three-state choice as the board (assets/theme3.js)
     · inside the app (?app=1) the page knows it (html.in-app); the header's back link is the board with the same token
     · IshurSub.confirm(text, {title, ok, cancel, danger}) → Promise<bool>, on the one centred dialog (assets/dialog.js)
     · IshurSub.toast(text)                                 the one toast
     · IshurSub.tr(he)                                      the text in the chosen language (for text drawn into an SVG
                                                            or a canvas, which the page translator can not reach) */
(function () {
  if (window.IshurSub) return;
  var R = document.documentElement;
  if (window.IshurTheme) IshurTheme.apply(false);
  else { try { var t = localStorage.getItem('ishur_theme'); if (t === 'dark' || (!t && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches)) R.setAttribute('data-theme', 'dark'); } catch (e) {} }
  var inApp = false; try { inApp = /[?&]app=1(&|$)/.test(location.search) || sessionStorage.getItem('ishur_in_app') === '1'; } catch (e) {}
  if (inApp) R.classList.add('in-app');
  var token = ''; try { token = new URLSearchParams(location.search).get('t') || ''; } catch (e) {}
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function tr(he) { try { var x = window.IshurI18n && IshurI18n.get() !== 'he' ? IshurI18n.tr(he) : null; return x || he; } catch (e) { return he; } }
  function toast(m, ms) { if (window.IshurDialog) IshurDialog.toast(m, ms); else if (window.IshurUX) IshurUX.toast(m, ms); }
  function confirm(text, o) {
    o = o || {};
    if (!window.IshurDialog) return window.askConfirm ? window.askConfirm(text, o) : Promise.resolve(window.confirm(text));
    return new Promise(function (res) {
      var done = false, d;
      function end(v) { if (done) return; done = true; res(v); if (d) d.close(); }
      var foot = document.createElement('div'); foot.className = 'ic-acts'; foot.style.width = '100%';
      var no = document.createElement('button'); no.type = 'button'; no.className = 'ic-btn ic-btn-secondary'; no.textContent = o.cancel || 'ביטול';
      var yes = document.createElement('button'); yes.type = 'button'; yes.className = 'ic-btn ' + (o.danger ? 'ic-btn-danger' : 'ic-btn-primary'); yes.textContent = o.ok || 'אישור'; yes.setAttribute('data-ok', '');
      foot.appendChild(no); foot.appendChild(yes);
      var body = document.createElement('div');
      if (o.name) { var b = document.createElement('p'); b.style.cssText = 'margin:0 0 .35rem;font-weight:600'; b.setAttribute('data-noi18n', ''); b.textContent = o.name; body.appendChild(b); }
      var p = document.createElement('p'); p.style.cssText = 'margin:0;font-size:.92rem;line-height:1.6;color:var(--ink2)'; p.textContent = text; body.appendChild(p);
      d = IshurDialog.open({ id: 'spConfirm', title: o.title || 'רגע לפני', node: body, foot: foot, onClose: function () { end(false); } });
      no.addEventListener('click', function () { end(false); }); yes.addEventListener('click', function () { end(true); });
      try { (o.danger ? no : yes).focus({ preventScroll: true }); } catch (e) {}
    });
  }
  function ready() {
    var tb = document.getElementById('themeTog'); if (tb && window.IshurTheme) IshurTheme.bind(tb, false);
    var back = document.getElementById('back'); if (back && back.getAttribute('href') === '#' && token) back.href = 'dashboard.html?t=' + encodeURIComponent(token);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  window.IshurSub = { confirm: confirm, toast: toast, tr: tr, esc: esc, inApp: inApp, token: token };
})();
