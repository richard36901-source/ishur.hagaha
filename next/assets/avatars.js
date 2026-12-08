/* 07/12/2026 Richard: a picture (photo or logo) for every staff user, in place of the letter.
   window.IshurFaces
     .load(force)            → Promise of {me, manager, users:[{email, name, img}]}; one call per tab (sessionStorage, 10 min)
     .find(name, email)      → the user record (by email, else by display name) or null
     .face(name, email, cls) → HTML: <img> when the user has a picture, else the first letter in a <span>
     .resize(file)           → Promise of a ~128px square data URL (WebP, else JPEG), made here in a canvas
     .set(email, dataUrl) / .clear(email) / .rename(email, name) → Promise of the server's answer; reloads the list
     .onChange(fn)           → fn() after every reload
   The pictures come only from POST /api/auth/avatar with the session (never an open URL). No session = letters only. */
(function () {
  if (window.IshurFaces) return;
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
    return u || (n ? data.users.filter(function (x) { return String(x.name || '').trim() === n; })[0] || null : null);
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
  function change(body) { return post(body).then(function (j) { if (j && j.ok) { try { sessionStorage.removeItem(CK); } catch (e) {} return load(true).then(function () { return j; }); } return j; }); }
  window.IshurFaces = {
    load: load, find: find, face: face, resize: resize,
    set: function (email, img) { return change({ action: 'set', email: email, image: img }); },
    clear: function (email) { return change({ action: 'clear', email: email }); },
    rename: function (email, name) { return change({ action: 'name', email: email, name: name }); },
    onChange: function (f) { subs.push(f); },
    get data() { return data; }
  };
  if (sess()) load();
})();
