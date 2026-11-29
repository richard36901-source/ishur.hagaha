/* ============================================================================
   ishur.io · tracking
   ----------------------------------------------------------------------------
   Loads the ad platforms, captures attribution, and mints the event ids that
   let Make send the same conversion server-side without Meta counting it twice.

   How the loop closes:
     1. the browser fires a pixel event with an event_id
     2. the same event_id and event_name ride along in the Make webhook payload
     3. Make posts that event to the Conversions API with the same event_id
     4. Meta sees one conversion, not two, and still gets it when the browser
        pixel is blocked

   Attribution survives the Grow redirect because click ids are persisted, so a
   purchase that lands back on thanks.html is still tied to the ad that caused it.

   Requires config.js. Load before lead.js.
   ========================================================================== */

window.IshurTrack = (function () {

  var CFG = window.ISHUR_CONFIG || {};
  var STORE = 'ishur_attr';
  var TTL_DAYS = 30;

  /* ══ storage ══════════════════════════════════════════════════════════════ */

  function read() {
    try {
      var raw = localStorage.getItem(STORE);
      if (!raw) return {};
      var o = JSON.parse(raw);
      if (o._exp && Date.now() > o._exp) { localStorage.removeItem(STORE); return {}; }
      return o;
    } catch (e) { return {}; }
  }

  function write(o) {
    try {
      o._exp = Date.now() + TTL_DAYS * 864e5;
      localStorage.setItem(STORE, JSON.stringify(o));
    } catch (e) {}
  }

  function cookie(name) {
    var m = document.cookie.match('(^|;)\\s*' + name + '\\s*=\\s*([^;]+)');
    return m ? decodeURIComponent(m.pop()) : '';
  }

  /* ══ attribution ══════════════════════════════════════════════════════════
     First touch wins for utm/source, last click id wins for the ad platforms,
     because that is what each side actually reports on.
     ─────────────────────────────────────────────────────────────────────── */

  var CLICK_IDS = ['fbclid', 'gclid', 'gbraid', 'wbraid', 'ttclid', 'msclkid', 'li_fat_id'];
  var UTMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

  function capture() {
    var q = new URLSearchParams(location.search);
    var a = read();

    /* first touch: only set if we have never seen one */
    UTMS.forEach(function (k) {
      var v = q.get(k);
      if (v && !a[k]) a[k] = v;
    });
    if (!a.landing_page) a.landing_page = location.href.split('#')[0];
    if (!a.referrer && document.referrer && document.referrer.indexOf(location.host) === -1) {
      a.referrer = document.referrer;
    }
    if (!a.first_seen) a.first_seen = new Date().toISOString();

    /* last click wins */
    var newFbclid = false;
    CLICK_IDS.forEach(function (k) {
      var v = q.get(k);
      if (!v) return;
      if (k === 'fbclid' && v !== a.fbclid) newFbclid = true;
      a[k] = v;
    });

    /* Meta builds _fbc from fbclid itself, but only on a page where its pixel
       ran. Build it here so the value exists even if the pixel is blocked.
       Stamped once per click id: stable across page views so matching stays
       consistent, rebuilt when a different ad click arrives. */
    if (a.fbclid && !cookie('_fbc') && (newFbclid || !a._fbc_synth)) {
      a._fbc_synth = 'fb.1.' + Date.now() + '.' + a.fbclid;
    }

    write(a);
    return a;
  }

  /* everything Make needs to send a Conversions API event */
  function attribution() {
    var a = read();
    var out = {};
    UTMS.concat(CLICK_IDS).forEach(function (k) { if (a[k]) out[k] = a[k]; });
    out.fbp = cookie('_fbp') || '';
    out.fbc = cookie('_fbc') || a._fbc_synth || '';
    out.ga_client_id = (cookie('_ga') || '').split('.').slice(-2).join('.');
    out.landing_page = a.landing_page || '';
    out.referrer = a.referrer || '';
    out.first_seen = a.first_seen || '';
    out.user_agent = navigator.userAgent;
    return out;
  }

  /* ══ event ids ════════════════════════════════════════════════════════════
     One id per conversion, reused by the browser pixel and the server event.
     Kept in sessionStorage so a reload of thanks.html does not mint a second
     Purchase.
     ─────────────────────────────────────────────────────────────────────── */

  function eventId(key) {
    var k = 'ishur_eid_' + key;
    try {
      var v = sessionStorage.getItem(k);
      if (v) return v;
    } catch (e) {}
    var id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
           : 'e-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
    try { sessionStorage.setItem(k, id); } catch (e) {}
    return id;
  }

  function newEventId(key) {
    try { sessionStorage.removeItem('ishur_eid_' + key); } catch (e) {}
    return eventId(key);
  }

  /* ══ platform loading ═════════════════════════════════════════════════════ */

  function loadGTM() {
    if (!CFG.isSet(CFG.GTM_ID)) return;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
    var f = document.getElementsByTagName('script')[0];
    var j = document.createElement('script');
    j.async = true;
    j.src = 'https://www.googletagmanager.com/gtm.js?id=' + CFG.GTM_ID;
    f.parentNode.insertBefore(j, f);
  }

  function loadMeta() {
    if (!CFG.isSet(CFG.FB_PIXEL_ID)) return;
    /* eslint-disable */
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    /* eslint-enable */
    fbq('init', CFG.FB_PIXEL_ID);
    /* 29/09 (ads review): PageView only after 3s on the page or the first
       real interaction. Bounce-bots that leave in under a second never
       fire it, so Meta stops learning from them. */
    var fired = false;
    function pv() { if (fired) return; fired = true; try { fbq('track', 'PageView', {}, { eventID: eventId('pageview_' + location.pathname) }); } catch (e) {} }
    setTimeout(pv, 3000);
    ['scroll', 'touchstart', 'keydown', 'pointerdown'].forEach(function (ev) { window.addEventListener(ev, pv, { once: true, passive: true }); });
  }

  function loadTikTok() {
    if (!CFG.isSet(CFG.TIKTOK_PIXEL_ID)) return;
    /* eslint-disable */
    !function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=['page','track','identify','instances','debug','on','off','once','ready','alias','group','enableCookie','disableCookie'];ttq.setAndDefer=function(e,n){e[n]=function(){e.push([n].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(e){for(var n=ttq._i[e]||[],i=0;i<ttq.methods.length;i++)ttq.setAndDefer(n,ttq.methods[i]);return n};ttq.load=function(e,n){var i='https://analytics.tiktok.com/i18n/pixel/events.js';ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=i;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};var o=d.createElement('script');o.type='text/javascript';o.async=!0;o.src=i+'?sdkid='+e+'&lib='+t;var a=d.getElementsByTagName('script')[0];a.parentNode.insertBefore(o,a)};ttq.load(w.ISHUR_CONFIG.TIKTOK_PIXEL_ID);ttq.page()}(window,document,'ttq');
    /* eslint-enable */
  }

  function loadGA4() {
    /* only when running without GTM, otherwise GTM owns GA4 */
    if (!CFG.isSet(CFG.GA4_ID) || CFG.isSet(CFG.GTM_ID)) return;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + CFG.GA4_ID;
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('config', CFG.GA4_ID);
  }

  function loadPostHog() {
    if (!CFG.isSet(CFG.POSTHOG_KEY)) return;
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){
    function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]);
    t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}
    (p=t.createElement("script")).type="text/javascript",p.async=!0,p.src=s.api_host+"/static/array.js",
    (r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;
    for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){
    var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},
    u.people.toString=function(){return u.toString(1)+".people (stub)"},
    o="capture identify alias people.set people.set_once set_config register register_once unregister opt_out_capturing has_opted_out_capturing opt_in_capturing reset isFeatureEnabled onFeatureFlags getFeatureFlag getFeatureFlagPayload reloadFeatureFlags group updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures getActiveMatchingSurveys getSurveys onSessionId".split(" "),
    n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);

    posthog.init(CFG.POSTHOG_KEY, {
      api_host: CFG.POSTHOG_HOST || 'https://eu.i.posthog.com',
      person_profiles: 'identified_only',   /* anonymous visitors cost nothing */
      capture_pageview: true,
      capture_pageleave: true,              /* needed for real bounce + scroll depth */
      autocapture: true,                    /* clicks without hand-instrumenting each one */
      session_recording: { maskAllInputs: true },  /* never record what people type */
      persistence: 'localStorage+cookie',
      loaded: function (ph) {
        /* attribution already resolved by capture(); attach it so a funnel can
           be split by the ad that produced the visitor */
        try {
          var a = attribution();
          if (a && (a.utm_source || a.fbclid || a.ttclid)) {
            ph.register({
              utm_source: a.utm_source || '', utm_medium: a.utm_medium || '',
              utm_campaign: a.utm_campaign || '', has_click_id: !!(a.fbclid || a.ttclid)
            });
          }
        } catch (e) {}
      }
    });
  }

  /* ══ firing ═══════════════════════════════════════════════════════════════ */

  /* Meta standard events, with the event id that Make will reuse server-side */
  function meta(name, params, eid) {
    if (typeof fbq === 'undefined') return;
    var STD = /^(Lead|InitiateCheckout|Purchase|ViewContent|CompleteRegistration|Contact|AddToCart|Schedule|SubmitApplication|PageView)$/;
    try { fbq(STD.test(name) ? 'track' : 'trackCustom', name, params || {}, eid ? { eventID: eid } : undefined); } catch (e) {}
  }

  function tiktok(name, params) {
    if (typeof ttq === 'undefined') return;
    try { ttq.track(name, params || {}); } catch (e) {}
  }

  function posthogFire(name, params) {
    if (typeof posthog === 'undefined' || !posthog.capture) return;
    try { posthog.capture(name, params || {}); } catch (e) {}
  }

  function ga(name, params) {
    if (typeof gtag === 'function') { try { gtag('event', name, params || {}); } catch (e) {} }
  }

  /* one call fans out to every platform that is configured */
  function conversion(spec) {
    var eid = spec.eventId || eventId(spec.key);
    var value = spec.value || 0;
    var contents = {
      value: value,
      currency: 'ILS',
      content_name: spec.contentName || '',
      content_category: spec.contentCategory || '',
      content_type: 'product'
    };
    meta(spec.meta, contents, eid);
    tiktok(spec.tiktok || spec.meta, { value: value, currency: 'ILS', content_name: spec.contentName || '' });
    posthogFire(spec.ga || spec.key, { value: value, currency: 'ILS',
      content_name: spec.contentName || '', content_category: spec.contentCategory || '' });
    ga(spec.ga || spec.key, { value: value, currency: 'ILS', items: spec.contentName ? [{ item_name: spec.contentName }] : undefined });
    return eid;
  }

  /* ══ init ═════════════════════════════════════════════════════════════════ */

  capture();
  /* ══ consent (Richard 22/10) ═══════════════════════════════════════════
     Advertising pixels (Meta, TikTok, GTM/GA4) load only after the visitor
     taps "אישור" in the bar. PostHog is first-party measurement through our
     own proxy with inputs masked, disclosed in the privacy policy, and loads
     regardless. The choice is remembered for 12 months. */
  var CONSENT_KEY = 'ishur_consent_v1';
  function consent() { try { var v = JSON.parse(localStorage.getItem(CONSENT_KEY) || 'null'); return v && v.until > Date.now() ? v.choice : ''; } catch (e) { return ''; } }
  function setConsent(choice) { try { localStorage.setItem(CONSENT_KEY, JSON.stringify({ choice: choice, at: new Date().toISOString(), until: Date.now() + 365 * 86400e3 })); } catch (e) {} }
  function loadMarketing() { loadGTM(); loadMeta(); loadTikTok(); loadGA4(); }
  function consentBar() {
    if (document.getElementById('ishur-consent')) return;
    var bar = document.createElement('div'); bar.id = 'ishur-consent'; bar.setAttribute('role', 'dialog'); bar.setAttribute('aria-label', 'עוגיות');
    bar.style.cssText = 'position:fixed;inset-inline:12px;bottom:12px;z-index:9998;max-width:560px;margin-inline:auto;background:#1B2620;color:#F4F1EA;border-radius:8px;padding:.8rem 1rem;font:14px/1.45 Heebo,system-ui,sans-serif;direction:rtl;box-shadow:0 10px 30px rgba(0,0,0,.25);display:flex;gap:.6rem;align-items:center;flex-wrap:wrap';
    bar.innerHTML = '<span style="flex:1;min-width:220px">האתר משתמש בעוגיות למדידה ולפרסום (Meta, Google, TikTok). <a href="terms.html#cookies" style="color:#C7AE7A">מה זה אומר</a></span>' +
      '<button type="button" id="ishur-consent-ok" class="ic-btn ic-btn-sm ic-btn-primary" style="background:#C7AE7A;border-color:#C7AE7A;color:#1B2620">אישור</button>' +
      '<button type="button" id="ishur-consent-no" class="ic-btn ic-btn-sm ic-btn-inverse" style="background:transparent;color:#F4F1EA">רק הכרחי</button>';
    /* the buttons' look is assets/controls.css (ic-btn); a page that does not load it gets the same geometry from here (:where keeps this below the component) */
    if (!document.getElementById('ishur-consent-css')) { var cs = document.createElement('style'); cs.id = 'ishur-consent-css'; cs.textContent = ':where(#ishur-consent) button{min-height:36px;padding:0 .75rem;border:1.5px solid rgba(255,255,255,.35);border-radius:8px;font:inherit;font-size:.82rem;font-weight:600;cursor:pointer}'; document.head.appendChild(cs); }
    document.body.appendChild(bar);
    bar.querySelector('#ishur-consent-ok').addEventListener('click', function () { setConsent('all'); bar.remove(); loadMarketing(); });
    bar.querySelector('#ishur-consent-no').addEventListener('click', function () { setConsent('essential'); bar.remove(); });
  }
  /* 20/11 client app: a page shown inside the ishur app (…&app=1, remembered for the tab) loads no advertising
     pixels, no PostHog and shows no cookie bar. The app stores do not allow tracking without their own consent
     flow, and the app declares that it does not track. */
  var IN_APP = (function () { try { return /[?&]app=1(&|$)/.test(location.search) || sessionStorage.getItem('ishur_in_app') === '1'; } catch (e) { return false; } })();
  var ch = consent();
  if (!IN_APP) {
    if (ch === 'all') loadMarketing();
    else if (!ch) { if (document.body) consentBar(); else document.addEventListener('DOMContentLoaded', consentBar); }
    loadPostHog();
  }

  /* ══ pending order ════════════════════════════════════════════════════════
     Stored before the redirect to Grow so the page the buyer comes back to
     knows what was bought and can fire a Purchase with a real value.
     ─────────────────────────────────────────────────────────────────────── */

  var PENDING = 'ishur_pending';

  function setPending(o) {
    try {
      o.at = Date.now();
      localStorage.setItem(PENDING, JSON.stringify(o));
    } catch (e) {}
  }

  function getPending() {
    try {
      var o = JSON.parse(localStorage.getItem(PENDING) || 'null');
      /* a checkout older than 6 hours is not the one that just completed */
      if (!o || Date.now() - (o.at || 0) > 6 * 3600e3) return null;
      return o;
    } catch (e) { return null; }
  }

  function clearPending() {
    try { localStorage.removeItem(PENDING); } catch (e) {}
  }


  /* ══ our own counter ══════════════════════════════════════════════════════
     One pixel-sized GET to the Worker per page view. It exists because GA4 and
     PostHog are both blocked for a meaningful slice of visitors, and because
     "how many are on the site right now" has to live somewhere we can read
     from the Worker and write to the sheet.

     It sends three things and nothing else: a random visitor id kept in this
     browser, the path, and the utm source. No name, no phone, no email. The
     id is ours alone and is never joined to a customer record.
     ─────────────────────────────────────────────────────────────────────── */

  var VID_KEY = 'ishur_vid';
  var BEACON = 'https://go.ishur.io/px';

  function visitorId() {
    try {
      var v = localStorage.getItem(VID_KEY);
      if (v && /^[A-Za-z0-9_-]{8,64}$/.test(v)) return v;
      v = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
      localStorage.setItem(VID_KEY, v);
      return v;
    } catch (e) { return ''; }
  }

  function beacon(kind) {
    if (IN_APP) return;   /* 20/11 client app: no page counter inside the app, so the store answer stays "no analytics" */
    var v = visitorId();
    if (!v) return;
    var a = attribution() || {};
    var q = '?v=' + encodeURIComponent(v) +
            '&p=' + encodeURIComponent(location.pathname || '/') +
            '&s=' + encodeURIComponent(a.utm_source || '') +
            (kind ? '&k=' + kind : '');
    try {
      /* keepalive so a beacon fired on the way to Grow still leaves */
      fetch(BEACON + q, { method: 'GET', keepalive: true, mode: 'cors', credentials: 'omit' })
        .catch(function () {});
    } catch (e) {}
  }

  beacon('');

  /* Anything that takes the visitor to checkout is the middle step of the
     funnel. Captured on the link itself, so a new button never needs wiring. */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    if (/meshulam|grow|pay|tashlum/i.test(a.getAttribute('href') || '')) beacon('pay');
  }, true);

  return {
    attribution: attribution,
    setPending: setPending,
    getPending: getPending,
    clearPending: clearPending,
    eventId: eventId,
    newEventId: newEventId,
    conversion: conversion,
    meta: meta,
    tiktok: tiktok,
    ga: ga,
    posthog: posthogFire,
    capture: capture,
    beacon: beacon
  };
})();
