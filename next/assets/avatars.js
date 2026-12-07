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
  function resize(file) {
    return new Promise(function (res, rej) {
      if (!file || !/^image\/(jpeg|png|webp|heic|heif|gif)$/.test(file.type || '')) { rej(new Error('bad-type')); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var S = 128, c = document.createElement('canvas'); c.width = S; c.height = S;
        var side = Math.min(img.naturalWidth, img.naturalHeight), sx = (img.naturalWidth - side) / 2, sy = (img.naturalHeight - side) / 2;
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); g.drawImage(img, sx, sy, side, side, 0, 0, S, S);
        URL.revokeObjectURL(url);
        var out = c.toDataURL('image/webp', 0.86); if (out.indexOf('data:image/webp') !== 0) out = c.toDataURL('image/jpeg', 0.86);
        res(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('bad-image')); };
      img.src = url;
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
