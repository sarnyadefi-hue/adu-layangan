# ADU LAYANGAN

One-touch kite duels over a kampung skyline. Hold to reel in and sharpen
your string, release to climb and go slack. Cross a rival's string while
sharp to cut it; stay in the red too long and your own string snaps.

Vanilla JS + Canvas 2D, procedural art and audio, no assets.
Built as a Cherry Fun mini-app candidate: see `js/platform.js` for the
SDK integration point, `.well-known/cherry-app.json` for the domain
proof file, and `_headers` for the frame-ancestors policy the final
host must serve.

Richness pass (v2): living title scene with distant duels and a hero kite,
varied enemy shapes/patterns, paper-scrap cut celebrations with crowd
cheers and gamelan plucks, near-miss warnings, a golden bonus kite with
slow-mo, an ACE rival that telegraphs and dives at your string, and
in-run goals. UI text is English only; ADU LAYANGAN is the brand name.

Listing preparation (v3): real Cherry SDK integration.
`js/platform.js` lazy-loads `js/cherry.js` (bundled from
`src/cherry-entry.js` with @cherrydotfun/miniapp-sdk, `npm run
build:cherry`) only when Cherry host signals are present. Inside
Cherry the pilot name comes from the launch-token identity and
purchases (revive $0.25, skins and Storm Mode $0.50) are SOL
transfers to the project wallet, labelled with item and exact
amount, confirmed on-chain before granting. Outside Cherry the
preview is unchanged: guest pilot, FREE price tags, free grants,
SDK never downloaded. Listing art lives in `listing/` (icon
512x512, cover 1200x630, portrait cover 1080x1350), rendered by
`tools/render-listing-art.mjs`. Still TODO once the wizard issues
the app ID: set it in `.well-known/cherry-app.json` and
`CONFIG.appId` in `js/platform.js`, then prove payments in
Cherry's private test room.
