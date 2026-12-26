/* Devil Hunters: a neutral age question, asked once, and only when something depends on it (the ad choice or an online profile).
   It never says which answer unlocks what. The answer stays on this device; the online service only learns the band when a profile is made.
     'u13'   under 13   -> child-directed ads (no personalisation), no online profile (the game works fully offline)
     'teen'  13 to 17   -> basic ads only, an online profile without public leagues
     'adult' 18 or over -> chooses personalised or basic ads, everything online */
const KEY = 'rovatics.dh.age.v1';
const $ = id => document.getElementById(id);
let hooks = { layer() {} }, pending = [];
const read = () => { try { const v = localStorage.getItem(KEY); return v === 'u13' || v === 'teen' || v === 'adult' ? v : null; } catch (e) { return null; } };
let cur = read();

export const band = () => cur;
export const isMinor = () => cur === 'u13' || cur === 'teen';
export function init(h) {
  hooks = { ...hooks, ...h };
  for (const [id, b] of [['ageU13', 'u13'], ['ageTeen', 'teen'], ['ageAdult', 'adult']]) { const e = $(id); if (e) e.addEventListener('click', () => answer(b)); }
}
function answer(b) {
  cur = b; try { localStorage.setItem(KEY, b); } catch (e) { /* private mode */ }
  hooks.layer('ageGate', false);
  const todo = pending; pending = [];
  for (const f of todo) { try { f(b); } catch (e) { console.warn(e); } }
}
/** Calls done(band) now when the band is known, otherwise asks first. */
export function ensure(done) {
  if (cur) { done(cur); return; }
  pending.push(done); hooks.layer('ageGate', true);
}
