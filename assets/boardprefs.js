/* 25/11/2026 track-board · what the client board remembers per device:
     · which sections are folded: since 28/11 per event (ishur_board_secs:<token>); the older device-wide list
       (ishur_board_closed) is still readable but the board no longer uses it
     · that the "צריך לבחור מתי לשלוח" popup was shown (once per event + set of rounds) and that the client chose
       "להגדיר" (the date control then pulses until the date is set)
   localStorage may be missing or throw (private mode, blocked storage, in-app browsers): every read and write is in
   try/catch and an in-memory copy keeps the page consistent for this visit. */
(function () {
  var mem = {};
  function get(k) { try { var v = window.localStorage.getItem(k); if (v != null) return v; } catch (e) {} return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; }
  function set(k, v) { mem[k] = v; try { window.localStorage.setItem(k, v); } catch (e) {} }
  var SEC_KEY = 'ishur_board_closed';
  function closedList() { try { var a = JSON.parse(get(SEC_KEY) || '[]'); return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : []; } catch (e) { return []; } }
  function setClosed(id, on) { var a = closedList().filter(function (x) { return x !== id; }); if (on) a.push(id); set(SEC_KEY, JSON.stringify(a)); return a; }
  function isClosed(id) { return closedList().indexOf(id) >= 0; }
  function pickKey(token, keys) { return 'ishur_pick:' + (token || 'demo') + ':' + (keys || []).join(','); }
  /* true once: the first time for this event + set of rounds on this device (or this visit, without storage) */
  function pickShouldShow(token, keys) { if (!keys || !keys.length) return false; var k = pickKey(token, keys); if (get(k)) return false; set(k, '1'); return true; }
  function pickPulse(token, keys) { return !!get(pickKey(token, keys) + ':pulse'); }
  function setPickPulse(token, keys) { set(pickKey(token, keys) + ':pulse', '1'); }
  /* 28/11: open / closed per event and per device (v3, 29/11: the defaults changed, so what was remembered under the
     older key ishur_board_secs:<token> is left behind). ishur_board_secs3:<token> = { "<section id>": 1 | 0 }; a section that
     was never touched takes the default the page gives (folded, except the list and the invitation). */
  function secMap(token) { try { var o = JSON.parse(get('ishur_board_secs3:' + (token || 'demo')) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
  function secOpen(token, id, def) { var m = secMap(token); return Object.prototype.hasOwnProperty.call(m, id) ? !!m[id] : !!def; }
  function setSecOpen(token, id, open) { var m = secMap(token); m[id] = open ? 1 : 0; set('ishur_board_secs3:' + (token || 'demo'), JSON.stringify(m)); return m; }
  window.IshurBoardPrefs = { secOpen: secOpen, setSecOpen: setSecOpen, get: get, set: set, closedList: closedList, setClosed: setClosed, isClosed: isClosed, pickShouldShow: pickShouldShow, pickPulse: pickPulse, setPickPulse: setPickPulse };
})();
