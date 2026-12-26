/* Devil Hunters: advertisements (Google). Two kinds, both only at calm moments and never during a run:
     - rewarded: the player CHOOSES to watch an ad and gets something (a free revive after a loss, double coins after a win). This is the main kind.
     - interstitial: a full-screen ad after a WIN only, every 4th win, at least 2.5 minutes after the last one, never right after a defeat,
       never for a player who bought "remove ads". The one ad after a defeat: the 2nd defeat in a row on the same level (and every 2nd after) plays one on the result screen.
   Age (dh-age.js): under 18 only ever sees basic (non-personalised) ads, under 13 also gets the child-directed treatment; only adults are asked.
   Where the ads come from:
     - website:      Google AdSense for Games (H5 Games Ads, adBreak) with the publisher id in dh-config.js. Needs the site to be approved in AdSense.
     - Android app:  Google AdMob, shown by the app itself. The app gives the page an object called RovaticsAds (see docs/DEVIL_HUNTERS_ADS.md).
   Nothing from Google is loaded until the player has answered the ad question once (personalised or not). With no ads configured, or
   when no ad is ready, the game behaves as if this file was not there. Debug builds (?debug) can use ?adfake=1 to try the whole flow. */
import * as Age from './dh-age.js';
const CFG = window.DH_ADS || {};
const KEY = 'rovatics.dh.ads.v1';
const $ = id => document.getElementById(id);
const DEBUG = new URLSearchParams(location.search).has('debug');
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const FAKE = DEBUG && LOCAL && new URLSearchParams(location.search).has('adfake');   // the stand-in ad exists only on this computer, never in a published page or app
const TEST = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || new URLSearchParams(location.search).has('adtest');   // Google's test ads, never real ones

let hooks = { layer() {}, mute() {}, toast() {} };
let st = load();                       // { c: 'p' | 'n' | null (the answer), wins (levels won), last (time of the last interstitial), lost (the last result was a defeat) }
let adFree = false;                    // set by the store when "remove ads" is owned: no interstitials any more (rewarded ads the player asks for stay)
/** The answer that counts: anybody under 18 gets basic ads and is never asked; adults answer once. */
const chosen = () => (Age.isMinor() ? 'n' : Age.band() ? st.c : null);   // nobody sees ads before the age question has been answered once
let webLoaded = false, webReady = false, askedThisSession = false;

function load() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return { c: s && (s.c === 'p' || s.c === 'n') ? s.c : null, wins: (s && s.wins | 0) || 0, last: (s && +s.last) || 0, lost: !!(s && s.lost), dl: (s && s.dl | 0) || 0, dn: (s && s.dn | 0) || 0 }; } catch (e) { return { c: null, wins: 0, last: 0, lost: false, dl: 0, dn: 0 }; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private mode */ } }

const bridge = () => { const b = window.RovaticsAds; return b && typeof b.show === 'function' ? b : null; };
const inWebView = /; wv\)/.test(navigator.userAgent);   // AdSense does not serve inside an app's web view: the app uses AdMob instead
const provider = () => (FAKE ? 'fake' : bridge() ? 'app' : (CFG.publisher && !inWebView ? 'web' : null));
/** Are ads possible here at all (before asking the player)? */
export const possible = () => !!CFG.enabled && !!provider();
export const answered = () => chosen() !== null;
export const setAdFree = on => { adFree = !!on; };

export function init(h) { hooks = { ...hooks, ...h }; wirePanel(); if (chosen()) start(); }

/* ---------- the question, asked once ---------- */
function wirePanel() {
  const on = (id, fn) => { const e = $(id); if (e) e.addEventListener('click', fn); };
  on('adsYes', () => answer('p')); on('adsNo', () => answer('n'));
}
function answer(c) {
  st.c = Age.isMinor() ? 'n' : c; save(); hooks.layer('adsConsent', false); start();
  if (typeof window.__dhAdsAnswered === 'function') window.__dhAdsAnswered(c);
}
/** Opens the ad question (first time, or from "AD CHOICES"). */
export function ask() {
  if (!possible()) return false;
  if (!Age.band()) { Age.ensure(() => ask()); return true; }                  // the age question comes first, once
  if (Age.isMinor()) { start(); return false; }                                  // under 18: basic ads, nothing to choose
  const cur = $('adsNow'); if (cur) cur.textContent = st.c === 'p' ? 'Now: personalised ads.' : st.c === 'n' ? 'Now: basic (non-personalised) ads.' : '';
  hooks.layer('adsConsent', true); return true;
}

/* ---------- the website provider (AdSense for Games) ---------- */
function start() {
  if (!possible() || provider() !== 'web' || webLoaded) { if (provider() === 'app' && bridge() && bridge().setConsent) { try { if (bridge().setAudience) bridge().setAudience(Age.band() || 'adult'); bridge().setConsent(chosen() === 'p'); } catch (e) { /* ignore */ } } return; }
  webLoaded = true;
  const q = window.adsbygoogle = window.adsbygoogle || [];
  q.requestNonPersonalizedAds = chosen() === 'p' ? 0 : 1;
  window.adBreak = o => q.push(o); window.adConfig = o => q.push(o);
  const s = document.createElement('script');
  s.async = true; s.crossOrigin = 'anonymous';
  s.setAttribute('data-ad-client', CFG.publisher);
  if (TEST) s.setAttribute('data-adbreak-test', 'on');
  if (CFG.childDirected || Age.band() === 'u13') s.setAttribute('data-tag-for-child-directed-treatment', '1');
  else if (Age.band() === 'teen') s.setAttribute('data-tag-for-under-age-of-consent', '1');
  s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(CFG.publisher);
  s.onerror = () => { webLoaded = false; };
  document.head.appendChild(s);
  window.adConfig({ preloadAdBreaks: 'on', sound: 'on', onReady: () => { webReady = true; } });
}

/* ---------- a stand-in ad for trying the flow on this computer (?debug=1&adfake=1, optional &adms=3000): a box with a countdown ---------- */
function fakeAd(kind) {
  const ms = +(new URLSearchParams(location.search).get('adms') || 3000);
  return new Promise(res => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.92);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font:800 20px system-ui,sans-serif;text-align:center;padding:20px';
    const t = document.createElement('div'); t.textContent = '📺 TEST AD (' + kind + ')'; t.style.fontSize = '28px';
    const m = document.createElement('div'); m.style.cssText = 'font-size:15px;font-weight:700;opacity:.8;max-width:320px'; m.textContent = 'A real Google ad plays here. This stand-in only exists in debug builds.';
    const c = document.createElement('div'); c.style.cssText = 'font-size:44px;color:#ffd23a';
    box.append(t, m, c); document.body.appendChild(box);
    const t0 = Date.now(), iv = setInterval(() => { const left = Math.max(0, ms - (Date.now() - t0)); c.textContent = Math.ceil(left / 1000) || '✓'; if (left <= 0) { clearInterval(iv); setTimeout(() => { box.remove(); res(window.__adsFakeResult || (kind === 'rewarded' ? 'rewarded' : 'closed')); }, 250); } }, 100);   // tests can force 'failed' or 'closed' with window.__adsFakeResult
  });
}

/* ---------- showing ads ---------- */
const withSound = fn => { hooks.mute(true); const back = () => hooks.mute(false); return fn().then(r => { back(); return r; }, e => { back(); throw e; }); };
let tokenN = 0; const waiting = new Map();
window.__dhAdResult = (token, status) => { const r = waiting.get(token); if (r) { waiting.delete(token); r(status); } };   // the Android app calls this when an ad ends
function viaApp(kind) {
  return new Promise(res => {
    const token = 't' + (++tokenN); waiting.set(token, res);
    try { bridge().show(kind, token, chosen() !== 'p'); } catch (e) { waiting.delete(token); res('failed'); }
    setTimeout(() => { if (waiting.has(token)) { waiting.delete(token); res('failed'); } }, 120000);
  });
}

/** Interstitial at a calm moment. Always calls done() exactly once, whatever happens. */
function interstitial(done) {
  let over = false; const fin = () => { if (!over) { over = true; done(); } };
  const p = provider();
  if (p === 'fake') { window.__adsFake = (window.__adsFake || 0) + 1; withSound(() => fakeAd('interstitial')).then(fin); return; }
  if (p === 'app') { withSound(() => viaApp('interstitial')).then(fin, fin); return; }
  if (p === 'web' && webReady) {
    withSound(() => new Promise(res => { window.adBreak({ type: 'next', name: 'between-levels', adBreakDone: info => { if (DEBUG) console.log('adBreakDone next', JSON.stringify(info && info.breakStatus)); res(); }, beforeAd: () => {}, afterAd: () => {} }); setTimeout(res, 60000); })).then(fin, fin);
    return;
  }
  fin();
}

/** Called when a level has been WON. Every CFG.adEveryLevels-th win (4 by default) is a chance for an interstitial, if the last one was at least
 *  CFG.minGapSec ago (150 s), the player has not bought "remove ads", and the win does not follow a defeat (that first win is left in peace).
 *  Returns a function that starts the ad and gives a Promise that resolves when it is over (or at once when it could not be shown), or null when no ad is due now. */
export function winAd() {
  st.wins++;
  const afterLoss = st.lost; st.lost = false; st.dl = 0; st.dn = 0; save();
  const every = CFG.adEveryLevels ?? 4, gap = (CFG.minGapSec ?? 150) * 1000;
  const due = possible() && !adFree && chosen() && !afterLoss && st.wins % every === 0 && Date.now() - st.last >= gap;
  if (!due) return null;
  st.last = Date.now(); save();
  return () => new Promise(res => interstitial(res));
}
/** Called when a run is LOST. A defeat never starts an ad by itself; this only remembers it, so the next win is not followed by one. */
export function noteLoss(level) { st.lost = true; const l = level | 0; st.dn = l && st.dl === l ? st.dn + 1 : 1; st.dl = l; save(); }
/** Called right after noteLoss. The 2nd defeat in a row on the same level (and every 2nd after that) plays an ad on the result screen, so a player who is
 *  stuck gets one short ad instead of being nagged on every try. Never for a "remove ads" owner, a child, or before the ad question was answered, and
 *  never closer than CFG.defeatGapSec (60 s) to the last interstitial. Returns a starter function like winAd(), or null. */
export function defeatAd(level) {
  const gap = (CFG.defeatGapSec ?? 60) * 1000;
  const due = possible() && !adFree && chosen() && st.dl === (level | 0) && st.dn >= 2 && st.dn % 2 === 0 && Date.now() - st.last >= gap;
  if (!due) return null;
  st.last = Date.now(); save();
  return () => new Promise(res => interstitial(res));
}
/** How many more wins until the next ad chance (for a hint on the result screen), or -1 when there are no interstitials. */
export function winsToAd() { if (!possible() || !chosen() || adFree) return -1; const every = CFG.adEveryLevels ?? 4; return every - (st.wins % every); }

/** An ad the player chooses to watch. Returns a handle: handle.ready (bool), handle.show() -> Promise<'rewarded' | 'closed' | 'failed'>.
 *  onReady() is called when an ad is available (it may never be). */
export function reward(name, onReady) {
  const h = { ready: false, dead: false, show: () => Promise.resolve('failed') };
  if (!possible() || !chosen()) return h;
  const p = provider();
  const ready = () => { if (!h.dead && !h.ready) { h.ready = true; onReady(); } };
  if (p === 'fake') { h.show = () => withSound(() => fakeAd('rewarded')); setTimeout(ready, 50); return h; }
  if (p === 'app') {
    const b = bridge();
    h.show = () => withSound(() => viaApp('rewarded'));
    const check = () => { try { return b.isReady && b.isReady('rewarded'); } catch (e) { return false; } };
    if (b.load) { try { b.load('rewarded', chosen() !== 'p'); } catch (e) { /* ignore */ } }
    [0, 1200, 3500].forEach(t => setTimeout(() => { if (!h.ready && !h.dead && check()) ready(); }, t));
    return h;
  }
  if (p === 'web') {
    let showFn = null, viewed = false, done = null;
    const finished = new Promise(r => { done = r; });
    h.show = () => {
      if (!showFn) return Promise.resolve('failed');
      return withSound(() => { showFn(); return finished; });
    };
    const go = () => window.adBreak({
      type: 'reward', name,
      beforeReward: show => { showFn = show; ready(); },
      adViewed: () => { viewed = true; }, adDismissed: () => {},
      adBreakDone: info => { if (DEBUG) console.log('adBreakDone reward', JSON.stringify(info && info.breakStatus)); h.dead = !viewed && !showFn; done(viewed ? 'rewarded' : (showFn ? 'closed' : 'failed')); }
    });
    if (webReady) go(); else setTimeout(() => { if (!h.dead) go(); }, 1500);
    return h;
  }
  return h;
}
export const cancel = h => { if (h) h.dead = true; };
/** For tests and the first-result question: should the question be asked now? */
export function shouldAsk() { return possible() && !chosen() && !askedThisSession && ((askedThisSession = true)); }
