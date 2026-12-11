// platform.js — the ONLY place that will ever talk to Cherry Fun.
//
// TODO(cherry): integrate @cherrydotfun/miniapp-sdk here.
//   - The player is auto-logged-in by Cherry via the launch token.
//     getPlayer() should return their real name / wallet from the SDK.
//   - purchase(itemId) should open the Cherry payment flow (Solana)
//     and resolve only after the payment confirms.
//   - NEVER add a connect-wallet or sign-in button anywhere in the
//     game: Cherry logs the player in automatically and their
//     automated test fails games that ask.
//
// Preview behaviour: a placeholder pilot name, and every purchase is
// granted free (logged to the console) so Ox can playtest the loop.
(function () {
  'use strict';

  var ITEMS = {
    revive: { label: 'Revive (fresh kite)', priceUsd: 0.25 },
    skin_batik: { label: 'Batik skin', priceUsd: 0.5 },
    skin_garuda: { label: 'Garuda skin', priceUsd: 0.5 },
    skin_neon: { label: 'Neon Night skin', priceUsd: 0.5 },
    hard_mode: { label: 'Angin Badai mode', priceUsd: 0.5 }
  };

  window.Platform = {
    items: ITEMS,

    // TODO(cherry): return the SDK player identity.
    getPlayer: function () {
      return { name: 'Guest Pilot', wallet: null, preview: true };
    },

    // TODO(cherry): run the real Cherry payment for itemId and
    // resolve true only when it confirms. Preview: free grant.
    purchase: function (itemId) {
      var item = ITEMS[itemId];
      console.log('[platform] purchase (preview, free):', itemId,
        item ? item.label : 'unknown item');
      return Promise.resolve(true);
    }
  };
})();
