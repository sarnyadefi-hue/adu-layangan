// platform.js — the ONLY place that talks to Cherry Fun.
//
// Inside Cherry: the player is auto-signed-in via the launch token
// and purchases are real SOL payments through the Cherry SDK
// (js/cherry.js, bundled from src/cherry-entry.js, lazy-loaded only
// when Cherry host signals are present).
//
// Outside Cherry (GitHub Pages preview, local testing): the game
// runs exactly as before. The pilot is a guest, purchases are
// granted free, and the UI says so (price tags read FREE, the pilot
// line reads "preview"). The SDK bundle is never even downloaded.
//
// NEVER add a connect-wallet or sign-in button anywhere: Cherry
// signs the player in automatically and their automated test fails
// games that ask.
(function () {
  'use strict';

  var CONFIG = {
    // Fill in from the listing wizard once it issues the app ID
    // (also put it in .well-known/cherry-app.json). Inside Cherry
    // the SDK also reports the app ID from the launch token, which
    // is what the payment reference key uses.
    appId: null,
    // Project wallet that receives item payments (Solana mainnet).
    // Public address only; the key lives outside this repo.
    paymentWallet: 'CGsfbZBV7RRRRNyhkawhJNCY47Gd3X8V811JSgr3sEgg'
  };

  var ITEMS = {
    revive: { label: 'Revive (fresh kite)', priceUsd: 0.25, consumable: true },
    skin_batik: { label: 'Batik skin', priceUsd: 0.5 },
    skin_garuda: { label: 'Garuda skin', priceUsd: 0.5 },
    skin_neon: { label: 'Neon Night skin', priceUsd: 0.5 },
    hard_mode: { label: 'Storm Mode', priceUsd: 0.5 }
  };

  var mode = 'preview'; // 'preview' until Cherry init proves otherwise
  var player = { name: 'Guest Pilot', wallet: null, preview: true };
  var listeners = [];
  var purchaseInFlight = false;

  function ownedSet() {
    try {
      return JSON.parse(localStorage.getItem('adu-layangan.owned') || '[]');
    } catch (e) { return []; }
  }
  function markOwned(itemId) {
    // Persist ownership only for real (Cherry) purchases, so free
    // preview grants never leak into the paid build.
    if (mode !== 'cherry') return;
    var owned = ownedSet();
    if (owned.indexOf(itemId) < 0) {
      owned.push(itemId);
      try { localStorage.setItem('adu-layangan.owned', JSON.stringify(owned)); } catch (e) {}
    }
  }

  function toast(message) {
    var el = document.getElementById('platformToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'platformToast';
      el.style.cssText = 'position:absolute;left:50%;bottom:96px;transform:translateX(-50%);' +
        'z-index:20;background:rgba(8,15,34,.88);border:1.5px solid rgba(255,210,63,.85);' +
        'color:#fff;font:700 14px system-ui,sans-serif;padding:9px 18px;border-radius:999px;' +
        'pointer-events:none;opacity:0;transition:opacity .25s;white-space:nowrap;max-width:92%';
      (document.getElementById('stage') || document.body).appendChild(el);
    }
    el.textContent = message;
    el.style.opacity = '1';
    clearTimeout(el._timer);
    el._timer = setTimeout(function () { el.style.opacity = '0'; }, 2600);
  }

  function notify() {
    listeners.forEach(function (cb) {
      try { cb(player, mode); } catch (e) {}
    });
  }

  // Same signals the SDK's isInsideCherry() checks.
  function cherrySignalsPresent() {
    try {
      if (window.__cherry) return true;
      if (new URLSearchParams(window.location.search).get('cherry_embed') === '1') return true;
      if (window.ReactNativeWebView) return true;
      if (window.parent !== window) return true;
    } catch (e) {}
    return false;
  }

  function loadCherryBundle() {
    return new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'js/cherry.js?v=3';
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  if (cherrySignalsPresent()) {
    loadCherryBundle()
      .then(function () { return window.__cherryBridge.init(); })
      .then(function (identity) {
        mode = 'cherry';
        player = {
          name: identity.name,
          wallet: identity.wallet,
          preview: false
        };
        if (identity.appId) CONFIG.appId = identity.appId;
        notify();
      })
      .catch(function (err) {
        // Framed by something that is not Cherry, or the host never
        // answered: stay in preview mode, game keeps working.
        console.log('[platform] Cherry init failed, preview mode:', err && err.message);
      });
  }

  window.Platform = {
    items: ITEMS,

    get mode() { return mode; },

    getPlayer: function () { return player; },

    // Called with (player, mode) once Cherry identity resolves.
    onPlayer: function (cb) { listeners.push(cb); },

    isOwned: function (itemId) {
      return mode === 'cherry' && ownedSet().indexOf(itemId) >= 0;
    },

    // Short price tag for buttons: FREE in preview, $x.xx in Cherry.
    priceTag: function (itemId) {
      var item = ITEMS[itemId];
      if (!item) return '';
      if (this.isOwned(itemId)) return 'OWNED';
      if (mode !== 'cherry') return 'FREE';
      return '$' + item.priceUsd.toFixed(2);
    },

    // Resolves true only when the item is granted: free in preview,
    // after a confirmed SOL payment inside Cherry.
    purchase: function (itemId) {
      var item = ITEMS[itemId];
      if (!item) return Promise.resolve(false);
      if (this.isOwned(itemId)) return Promise.resolve(true);
      if (mode !== 'cherry') {
        console.log('[platform] purchase (preview, free):', itemId, item.label);
        return Promise.resolve(true);
      }
      if (purchaseInFlight) return Promise.resolve(false);
      purchaseInFlight = true;
      toast('Paying for ' + item.label + '...');
      return window.__cherryBridge.purchase(item, CONFIG)
        .then(function (result) {
          purchaseInFlight = false;
          if (result.ok) {
            if (!item.consumable) markOwned(itemId);
            toast(item.label + ' unlocked!');
            notify();
            return true;
          }
          toast(result.message || 'Payment failed');
          return false;
        })
        .catch(function () {
          purchaseInFlight = false;
          toast('Payment failed, try again');
          return false;
        });
    }
  };
})();
