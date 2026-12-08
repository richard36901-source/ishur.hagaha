/* 07/12/2026 Richard: a picture (photo or logo) for every staff user, in place of the letter.
   window.IshurFaces
     .load(force)            → Promise of {me, manager, users:[{email, name, img}]}; one call per tab (sessionStorage, 10 min)
     .find(name, email)      → the user record (by email, else by display name) or null
     .face(name, email, cls) → HTML: <img> when the user has a picture, else the first letter in a <span>
     .resize(file)           → Promise of a ~128px square data URL (WebP, else JPEG), made here in a canvas
     .set(email, dataUrl) / .clear(email) / .rename(email, name) → Promise of the server's answer; reloads the list
     .edit(email, name, file?) → opens the crop editor (drag + zoom into a circle); Promise of the save answer, null if cancelled
     .onChange(fn)           → fn() after every reload
   The pictures come only from POST /api/auth/avatar with the session (never an open URL). No session = letters only. */
(function () {
  if (window.IshurFaces) return;
  /* 08/12 Richard: pictures are round like an Instagram profile, everywhere */
  try { var st = document.createElement('style'); st.textContent = '.ifc-img{border-radius:50%!important;object-fit:cover}'; (document.head || document.documentElement).appendChild(st); } catch (e) {}
  var API = ((window.ISHUR_CONFIG && window.ISHUR_CONFIG.endpoint) ? window.ISHUR_CONFIG.endpoint('status').replace(/\/api\/status$/, '') : (location.hostname === 'localhost' ? '' : 'https://go.ishur.io')) + '/api/auth/avatar';
  var CK = 'ishur_faces', TTL = 10 * 60 * 1000, P = null, data = null, subs = [];
  function sess() {
    var s = ''; try { s = localStorage.getItem('ishur_session') || ''; if (!/^us\./.test(s)) s = localStorage.getItem('ishur_calls_key') || ''; } catch (e) {}
    return /^us\./.test(s) ? s : '';
  }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function post(body) {
    var s = sess(); if (!s) return Promise.resolve({ ok: false, error: 'no-session' });
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ session: s }, body || {})) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'http-' + r.status }; }); });
  }
  function emit() { subs.slice().forEach(function (f) { try { f(data); } catch (e) {} }); }
  function load(force) {
    var s = sess(); if (!s) return Promise.resolve(null);
    if (P && !force) return P;
    if (!force) { try { var c = JSON.parse(sessionStorage.getItem(CK) || 'null'); if (c && c.k === s.slice(-12) && Date.now() - c.t < TTL) { data = c.d; P = Promise.resolve(data); return P; } } catch (e) {} }
    P = post({ action: 'all' }).then(function (j) {
      if (!j || !j.ok) return data;
      data = { me: j.me, manager: !!j.manager, users: j.users || [] };
      try { sessionStorage.setItem(CK, JSON.stringify({ k: s.slice(-12), t: Date.now(), d: data })); } catch (e) {}
      emit(); return data;
    }).catch(function () { return data; });
    return P;
  }
  function find(name, email) {
    if (!data) return null;
    var e = String(email || '').toLowerCase(), n = String(name || '').trim();
    var u = e ? data.users.filter(function (x) { return x.email === e; })[0] : null;
    if (u || !n) return u || null;
    var hit = data.users.filter(function (x) { return String(x.name || '').trim() === n; })[0];
    if (hit) return hit;
    /* 08/12 Richard: monday writes "Richard Tomskiy", the system knows richardtomskiy@gmail.com → match by the email's name part */
    var flat = n.toLowerCase().replace(/[^a-z0-9]/g, ''), first = (n.toLowerCase().match(/^[a-z]+/) || [''])[0];
    return data.users.filter(function (x) { var l = String(x.email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, ''); return flat && (l === flat || (first.length >= 4 && l.indexOf(first) === 0)); })[0] || null;
  }
  function face(name, email, cls) {
    var u = find(name, email), nm = String(name || (u && u.name) || '').trim();
    if (u && u.img) return '<img class="' + esc(cls || '') + ' ifc-img" src="' + esc(u.img) + '" alt="" aria-hidden="true" decoding="async">';
    return '<span class="' + esc(cls || '') + '" aria-hidden="true">' + esc(nm.charAt(0) || '·') + '</span>';
  }
  /* 08/12 Richard: an upload was refused, and keep full quality. Accept any picture the browser can read
     (also files with an empty type, judged by the name), honour the phone's rotation, and keep 512px. */
  var IMG_EXT = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp)$/i;
  function decode(file) {
    if (window.createImageBitmap) return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return viaImg(file); });
    return viaImg(file);
  }
  function viaImg(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); res(img); };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error(/hei[cf]/i.test((file.type || '') + file.name) ? 'heic' : 'bad-image')); };
      img.src = url;
    });
  }
  function resize(file) {
    if (!file || !(/^image\//.test(file.type || '') || (!file.type && IMG_EXT.test(file.name || '')))) return Promise.reject(new Error('bad-type'));
    return decode(file).then(function (img) {
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      var side = Math.min(w, h), S = Math.min(512, side), sx = (w - side) / 2, sy = (h - side) / 2;
      var c = document.createElement('canvas'); c.width = S; c.height = S;
      var g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); g.drawImage(img, sx, sy, side, side, 0, 0, S, S);
      if (img.close) try { img.close(); } catch (e) {}
      var webp = c.toDataURL('image/webp', 0.5).indexOf('data:image/webp') === 0, type = webp ? 'image/webp' : 'image/jpeg';
      var LIM = 500 * 1024 * 4 / 3, out = '';
      for (var q = 0.95; q >= 0.6; q -= 0.07) { out = c.toDataURL(type, q); if (out.length < LIM) break; }
      return out;
    });
  }

  /* 08/12 Richard: click the picture → see it big, drag it and zoom it into the circle (like an Instagram profile), then save. */
  function encode(c) {
    var webp = c.toDataURL('image/webp', 0.5).indexOf('data:image/webp') === 0, type = webp ? 'image/webp' : 'image/jpeg';
    var LIM = 500 * 1024 * 4 / 3, out = '';
    for (var q = 0.95; q >= 0.6; q -= 0.07) { out = c.toDataURL(type, q); if (out.length < LIM) break; }
    return out;
  }
  function srcImg(url) { return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { rej(new Error('bad-image')); }; i.src = url; }); }
  function editor(email, name, file) {
    var cur = find(name, email), V = 280;
    var css = '#ifcEd{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:1rem}' +
      '#ifcEd .bx{background:var(--card,#fff);color:var(--ink,#111);border-radius:8px;padding:1rem;width:min(340px,100%);display:flex;flex-direction:column;gap:.7rem;align-items:center}' +
      '#ifcEd .vw{background:#fff;width:' + V + 'px;height:' + V + 'px;max-width:100%;position:relative;overflow:hidden;border-radius:50%;background:#ddd;touch-action:none;cursor:grab}' +
      '#ifcEd .vw img{position:absolute;left:0;top:0;transform-origin:0 0;user-select:none;-webkit-user-drag:none;max-width:none}' +
      '#ifcEd input[type=range]{width:100%;min-height:44px}#ifcEd .r{display:flex;gap:.5rem;flex-wrap:wrap;justify-content:center;width:100%}#ifcEd .r>*{min-height:44px;cursor:pointer}#ifcEd .h{font-size:.8rem;opacity:.7}';
    var el = document.createElement('div'); el.id = 'ifcEd'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'עריכת תמונה');
    el.innerHTML = '<style>' + css + '</style><div class="bx"><b>' + esc(name || email) + '</b><div class="vw"><img alt=""></div><div class="h">גררו להזזה, הסליידר לזום (שמאלה עד הסוף = כל התמונה בעיגול)</div>' +
      '<input type="range" min="1" max="4" step="0.01" value="1" aria-label="זום"><div class="r">' +
      '<button type="button" class="ic-btn ic-btn-sm ic-btn-primary btn p" data-a="save">שמירה</button>' +
      '<label class="ic-btn ic-btn-sm ic-btn-secondary btn">החלפת תמונה<input type="file" accept="image/*" hidden></label>' +
      '<button type="button" class="ic-btn ic-btn-sm ic-btn-ghost btn" data-a="x">ביטול</button></div></div>';
    document.body.appendChild(el);
    var vw = el.querySelector('.vw'), im = vw.querySelector('img'), rng = el.querySelector('input[type=range]');
    var src = null, base = 1, z = 1, x = 0, y = 0, W = 0, H = 0;
    function vs() { return vw.clientWidth || V; }
    function clamp() { var s = base * z, S = vs(); x = W * s <= S ? (S - W * s) / 2 : Math.min(0, Math.max(S - W * s, x)); y = H * s <= S ? (S - H * s) / 2 : Math.min(0, Math.max(S - H * s, y)); }
    function draw() { clamp(); im.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + (base * z) + ')'; }
    function use(img) {
      src = img; W = img.naturalWidth || img.width; H = img.naturalHeight || img.height; var S = vs();
      base = S / Math.min(W, H); z = 1; rng.min = (Math.min(W, H) / Math.max(W, H)).toFixed(3); rng.value = 1; x = (S - W * base) / 2; y = (S - H * base) / 2;
      var c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(img, 0, 0);
      im.src = c.toDataURL('image/png'); im.width = W; im.height = H; draw();
    }
    function fromFile(f) { if (!f || !(/^image\//.test(f.type || '') || (!f.type && IMG_EXT.test(f.name || '')))) return Promise.reject(new Error('bad-type')); return decode(f).then(use); }
    var done, P = new Promise(function (r) { done = r; });
    function close(v) { el.remove(); done(v); }
    rng.addEventListener('input', function () { var S = vs(), c = S / 2, os = base * z; z = +rng.value; var ns = base * z; x = c - (c - x) * ns / os; y = c - (c - y) * ns / os; draw(); });
    var drag = null;
    vw.addEventListener('pointerdown', function (e) { vw.setPointerCapture(e.pointerId); drag = { px: e.clientX, py: e.clientY, x: x, y: y }; vw.style.cursor = 'grabbing'; });
    vw.addEventListener('pointermove', function (e) { if (!drag) return; x = drag.x + e.clientX - drag.px; y = drag.y + e.clientY - drag.py; draw(); });
    vw.addEventListener('pointerup', function () { drag = null; vw.style.cursor = 'grab'; });
    vw.addEventListener('wheel', function (e) { e.preventDefault(); rng.value = Math.min(4, Math.max(+rng.min, z * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); rng.dispatchEvent(new Event('input')); }, { passive: false });
    el.addEventListener('click', function (e) {
      if (e.target === el || (e.target.getAttribute && e.target.getAttribute('data-a') === 'x')) return close(null);
      if (!(e.target.getAttribute && e.target.getAttribute('data-a') === 'save') || !src) return;
      var s = base * z, S = vs(), O = Math.max(1, Math.min(512, Math.round(S / s))), k = O / S;
      var c = document.createElement('canvas'); c.width = O; c.height = O; var g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, O, O);
      g.drawImage(src, x * k, y * k, W * s * k, H * s * k);
      e.target.disabled = true; set(email, encode(c)).then(function (j) { close(j); }, function () { close({ ok: false, error: 'net' }); });
    });
    el.querySelector('input[type=file]').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; fromFile(f).catch(function (er) { close({ ok: false, error: er.message }); }); });
    (file ? fromFile(file) : (cur && cur.img ? srcImg(cur.img).then(use) : Promise.resolve())).catch(function (er) { close({ ok: false, error: er.message }); });
    return P;
  }
  function set(email, img) { return change({ action: 'set', email: email, image: img }); }
  function change(body) { return post(body).then(function (j) { if (j && j.ok) { try { sessionStorage.removeItem(CK); } catch (e) {} return load(true).then(function () { return j; }); } return j; }); }
  window.IshurFaces = {
    load: load, find: find, face: face, resize: resize,
    set: set, edit: editor,
    clear: function (email) { return change({ action: 'clear', email: email }); },
    rename: function (email, name) { return change({ action: 'name', email: email, name: name }); },
    onChange: function (f) { subs.push(f); },
    get data() { return data; }
  };
  if (sess()) load();
})();
