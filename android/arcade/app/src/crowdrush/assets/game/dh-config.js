/* Where the Devil Hunters online service (leaderboard, friends, challenges) lives. The game works fully without it.
   Test on this computer: the local server on port 8120. Everywhere else: the production address (set it when the service goes live). */
/* Advertisements (Google). publisher is the AdSense / AdMob publisher id: the website shows AdSense for Games ads with it, the Android app shows AdMob ads of
   its own (set in the app). Nothing is loaded until the player answers the ad question. Set enabled to false to remove ads altogether. */
window.DH_ADS = { enabled: true, publisher: 'ca-pub-4810525174453665', adEveryLevels: 4, minGapSec: 150, reviveBase: 15, reviveAds: 3, childDirected: false };
/* The online service. Production is the first address; ?api=uat (for testing on a phone before a release) uses the UAT server; localhost uses the local server on 8120.
   Whatever is chosen here must also be in connect-src of crowd-rush.html and in the server's CORS_ORIGINS / the installer's DH_HOST. tools/preflight.mjs checks all of it. */
window.DH_API_PROD = 'https://devilchase-rovatics.duckdns.org';
window.DH_API_UAT = 'https://crowdrush.130-210-55-16.sslip.io';
window.DH_API = (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? 'http://127.0.0.1:8120'
  : /[?&]api=uat\b/.test(location.search) ? window.DH_API_UAT : window.DH_API_PROD;
