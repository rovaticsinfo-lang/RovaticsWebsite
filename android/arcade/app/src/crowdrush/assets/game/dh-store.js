/* Devil Hunters: the store. In the Android app, purchases go through Google Play Billing; the app gives the page an object called RovaticsBilling
   (contract below, also in docs/DEVIL_HUNTERS_FAIR_ADS.md). On the website there is no store (AdSense only), so the store button stays hidden.
     remove_ads   one-time: no more full-screen ads between levels. Ads the player chooses to watch (free revive, double coins) stay available.
     coins_500 / coins_1500 / coins_4000   coin packs (can be bought again and again).
   Rules this file keeps:
     - A purchase is paid out exactly once: every purchase has an id from Google, and ids already paid are remembered, so a restore or a repeated
       callback never pays twice, and a purchase that Google reports again after a crash or reinstall is paid if it was not paid yet.
     - The payout is written to the save BEFORE the app is told to consume / acknowledge the purchase, so a crash in between pays again (never loses it).
     - "Restore purchases" asks Google for what the account owns and re-applies remove_ads on a new phone.
   RovaticsBilling contract (all calls are fire-and-forget; answers come back through window.__dhBillingResult):
     available() -> bool                    prices() -> JSON string {"remove_ads":"₹129.00", ...} (may be "{}" until Google has answered)
     purchase(sku, token)                   restore(token)
     consume(purchaseId)  (coin packs)      acknowledge(purchaseId)  (remove_ads)
   Answer: window.__dhBillingResult(token, status, sku, purchaseId) with status 'purchased' | 'owned' | 'cancelled' | 'failed' | 'done'
   ('owned' repeats for every purchase found by restore(); 'done' ends a restore). */
const KEY = 'rovatics.dh.store.v1';
const DEBUG = new URLSearchParams(location.search).has('debug');
const FAKE = DEBUG && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('billfake');   // free fake purchases exist only on this computer
export const PRODUCTS = {
  remove_ads: { title: '🚫 REMOVE ADS', note: 'No more full-screen ads between levels. Ads you choose to watch (free revive, double coins) stay.', once: true },
  coins_500: { title: '🪙 500 COINS', note: 'A small pack of coins.', coins: 500 },
  coins_1500: { title: '🪙 1,500 COINS', note: 'A medium pack of coins.', coins: 1500 },
  coins_4000: { title: '🪙 4,000 COINS', note: 'A large pack of coins. Best value.', coins: 4000 }
};
let hooks = { addCoins() {}, toast() {}, onChange() {} };
let state = read();
let fakeOwned = [];                       // what the stand-in "Google account" owns (debug only)
const waiting = new Map();                // token -> resolve

function read() { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); return { adfree: !!(s && s.adfree), done: Array.isArray(s && s.done) ? s.done.filter(x => typeof x === 'string').slice(-60) : [] }; } catch (e) { return { adfree: false, done: [] }; } }
function write() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode */ } }
const bridge = () => { const b = window.RovaticsBilling; return b && typeof b.purchase === 'function' ? b : null; };
const provider = () => (FAKE ? 'fake' : bridge() ? 'app' : null);
export const available = () => !!provider() && (provider() === 'fake' || !bridge().available || !!bridge().available());
export const adFree = () => state.adfree;
export function priceOf(sku) {
  if (FAKE) return { remove_ads: '₹129', coins_500: '₹29', coins_1500: '₹69', coins_4000: '₹149' }[sku] || '';
  try { const p = JSON.parse(bridge().prices()); return typeof p[sku] === 'string' ? p[sku] : ''; } catch (e) { return ''; }
}
export function init(h) {
  hooks = { ...hooks, ...h };
  if (provider()) setTimeout(() => restore(true), 2500);            // quietly pick up anything Google says this account owns and the game has not paid yet
}

/* ---------- paying out (idempotent) ---------- */
function payout(sku, id) {
  const p = PRODUCTS[sku]; if (!p || !id) return false;
  const first = !state.done.includes(id);
  if (first) {
    if (p.once) state.adfree = true; else hooks.addCoins(p.coins);
    state.done.push(id); state.done = state.done.slice(-60);
    write(); hooks.onChange();                                       // saved BEFORE the app is told to consume it
  }
  try { const b = provider() === 'app' ? bridge() : null; if (b) (p.once ? b.acknowledge : b.consume).call(b, id); } catch (e) { /* the app retries on its own */ }
  if (provider() === 'fake') fakeOwned = fakeOwned.filter(x => x.id !== id || p.once);
  return first;
}
window.__dhBillingResult = (token, status, sku, id) => {
  if (status === 'purchased' || status === 'owned') {
    const first = payout(String(sku), String(id || ''));
    if (first && status === 'owned') hooks.toast('Purchase restored: ' + (PRODUCTS[sku] ? PRODUCTS[sku].title : sku));
  }
  const r = waiting.get(token);
  if (r && status !== 'owned') { waiting.delete(token); r({ status, sku, id }); }
};
let n = 0;
const call = fn => new Promise(res => {
  const token = 'b' + (++n); waiting.set(token, res);
  try { fn(token); } catch (e) { waiting.delete(token); res({ status: 'failed' }); return; }
  setTimeout(() => { if (waiting.has(token)) { waiting.delete(token); res({ status: 'failed' }); } }, 180000);
});

/** Starts a purchase. Resolves { status: 'purchased' | 'cancelled' | 'failed' | 'already' }. */
export async function buy(sku) {
  const p = PRODUCTS[sku]; if (!p || !provider()) return { status: 'failed' };
  if (p.once && state.adfree) return { status: 'already' };
  if (provider() === 'fake') {
    return new Promise(res => setTimeout(() => {
      if (window.__dhBillingFakeFail) { res({ status: window.__dhBillingFakeFail }); return; }
      const id = 'fake-' + sku + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      fakeOwned.push({ sku, id }); window.__dhBillingResult('x', 'purchased', sku, id); res({ status: 'purchased' });
    }, 700));
  }
  return call(token => bridge().purchase(sku, token));
}
/** Asks Google what this account owns and pays out what is not paid yet. quiet = no message when nothing was found. */
export async function restore(quiet) {
  if (!provider()) return 0;
  const before = state.done.length;
  if (provider() === 'fake') { for (const o of fakeOwned) window.__dhBillingResult('x', 'owned', o.sku, o.id); }
  else await call(token => bridge().restore(token));
  const got = state.done.length - before;
  if (!quiet) hooks.toast(got ? 'Purchases restored' : 'Nothing new to restore');
  return got;
}

/* ---------- the store panel (text only, built here) ---------- */
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export function render(box, onClose, note) {
  while (box.firstChild) box.removeChild(box.firstChild);
  const msg = el('div', 'srLine dim', note || 'Payments are handled by Google Play. You never need an account with us.');
  box.append(msg);   // the message sits at the top, where it is always in view (the list may need scrolling)
  for (const [sku, p] of Object.entries(PRODUCTS)) {
    const row = el('div', 'storeRow');
    const info = el('div', 'storeInfo'); info.append(el('b', '', p.title), el('small', 'dim', p.note));
    const owned = p.once && state.adfree;
    const b = el('button', 'btn ' + (owned ? 'ghost' : 'go') + ' small', owned ? 'OWNED ✓' : (priceOf(sku) || 'BUY'));
    b.type = 'button'; b.id = 'buy_' + sku; b.disabled = owned;
    b.addEventListener('click', async () => {
      b.disabled = true; msg.textContent = 'Opening Google Play…';
      const r = await buy(sku);
      const text = r.status === 'purchased' ? 'Thank you! ' + (p.once ? 'Ads are removed.' : p.coins + ' coins added.') : r.status === 'cancelled' ? 'Purchase cancelled. You were not charged.' : r.status === 'already' ? 'You already own this.' : 'The purchase did not go through. If you were charged, tap RESTORE PURCHASES.';
      render(box, onClose, text); try { hooks.toast(text); } catch (e) { /* no toast */ }
    });
    row.append(info, b); box.append(row);
  }
  const rb = el('button', 'btn ghost small', 'RESTORE PURCHASES'); rb.type = 'button'; rb.id = 'storeRestore';
  rb.addEventListener('click', async () => { rb.disabled = true; const got = await restore(true); render(box, onClose, got ? 'Purchases restored.' : 'Nothing new to restore.'); });
  box.append(rb);
}
