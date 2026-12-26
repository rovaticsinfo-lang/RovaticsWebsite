/* Devil Hunters: achievements. Pure data and functions, no browser or server code, so the game (for the offline list) and the
   leaderboard server (for the verified list) use exactly the same rules. Do not add anything here that needs `window` or `process`. */
import { levelSeconds, tierOf } from './cr-level.js';

export const TIER_NAMES = ['Beast', 'Devil', 'Arch Devil', 'Devil King'];

/* Totals that are kept for one player and updated after every run (see applyRun). */
export const emptyStats = () => ({
  runs: 0, wins: 0, maxLevel: 0, stars3: 0, coins: 0, wrecks: 0, bestCrowd: 0, bestRun: 0, flawless: 0, fast: 0,
  tiers: [0, 0, 0, 0],            // how many times each devil tier was beaten
  friends: 0, chSent: 0, chWon: 0, bestRank: 0   // set by the server only (friends, challenges, best leaderboard place)
});

/* Brings a stored stats object up to date with the current shape, so old saves and new fields never clash. */
export function cleanStats(s) {
  const e = emptyStats(), o = s && typeof s === 'object' ? s : {};
  for (const k of Object.keys(e)) {
    if (k === 'tiers') { for (let i = 0; i < 4; i++) e.tiers[i] = Math.max(0, Math.min(1e7, Number(o.tiers && o.tiers[i]) | 0)); }
    else e[k] = Math.max(0, Math.min(1e9, Number(o[k]) | 0));
  }
  return e;
}

/* run = { level, win, score, crowd, lifelines, stars, coins, wrecks, seconds }  (seconds = real time the run took, 0 when unknown) */
export function applyRun(st, run) {
  st.runs++;
  st.coins += Math.max(0, run.coins | 0);
  st.wrecks += Math.max(0, run.wrecks | 0);
  st.bestRun = Math.max(st.bestRun, run.win ? run.score | 0 : 0);
  if (!run.win) return st;
  st.wins++;
  st.maxLevel = Math.max(st.maxLevel, run.level | 0);
  st.tiers[tierOf(run.level)]++;
  if ((run.stars | 0) >= 3) st.stars3++;
  if (!(run.lifelines > 0)) st.flawless++;
  st.bestCrowd = Math.max(st.bestCrowd, run.crowd | 0);
  /* "fast": finished in 70 % of the time a level normally takes at the default speed */
  if (run.seconds > 0 && run.seconds <= levelSeconds(run.level) * 0.7) st.fast++;
  return st;
}

/* kind: 'level' | 'boss' | 'skill' | 'collect' | 'social'. `online` ones can only be unlocked by the server (friends, challenges, rank). */
export const ACHIEVEMENTS = [
  { id: 'first_win', icon: '🏁', name: 'First Blood', desc: 'Win your first level', reward: 20, goal: 1, get: s => s.wins },
  { id: 'lvl_5', icon: '🥉', name: 'Rookie Hunter', desc: 'Complete level 5', reward: 40, goal: 5, get: s => s.maxLevel },
  { id: 'lvl_10', icon: '🥈', name: 'Seasoned Hunter', desc: 'Complete level 10', reward: 80, goal: 10, get: s => s.maxLevel },
  { id: 'lvl_20', icon: '🥇', name: 'Veteran', desc: 'Complete level 20', reward: 150, goal: 20, get: s => s.maxLevel },
  { id: 'lvl_35', icon: '💎', name: 'Elite Hunter', desc: 'Complete level 35', reward: 250, goal: 35, get: s => s.maxLevel },
  { id: 'lvl_50', icon: '🏅', name: 'Half-Century', desc: 'Complete level 50', reward: 400, goal: 50, get: s => s.maxLevel },
  { id: 'lvl_100', icon: '👑', name: 'Centurion', desc: 'Complete level 100', reward: 1000, goal: 100, get: s => s.maxLevel },
  { id: 'beast', icon: '🐗', name: 'Beast Slayer', desc: 'Defeat a Beast', reward: 20, goal: 1, get: s => s.tiers[0] },
  { id: 'devil', icon: '😈', name: 'Devil Hunter', desc: 'Defeat a Devil', reward: 50, goal: 1, get: s => s.tiers[1] },
  { id: 'arch', icon: '👹', name: 'Arch Devil Down', desc: 'Defeat an Arch Devil', reward: 100, goal: 1, get: s => s.tiers[2] },
  { id: 'king', icon: '🔱', name: 'Devil King Slayer', desc: 'Defeat the Devil King', reward: 200, goal: 1, get: s => s.tiers[3] },
  { id: 'stars_1', icon: '⭐', name: 'Perfect Run', desc: 'Win a level with 3 stars', reward: 30, goal: 1, get: s => s.stars3 },
  { id: 'stars_10', icon: '🌟', name: 'Star Collector', desc: 'Win 10 levels with 3 stars', reward: 150, goal: 10, get: s => s.stars3 },
  { id: 'flawless_10', icon: '🛡', name: 'No Lifelines', desc: 'Win 10 levels without a lifeline', reward: 100, goal: 10, get: s => s.flawless },
  { id: 'fast_5', icon: '⚡', name: 'Speed Demon', desc: 'Win 5 levels in 70 % of the usual time', reward: 120, goal: 5, get: s => s.fast },
  { id: 'crowd_100', icon: '👥', name: 'Big Crowd', desc: 'Finish a level with 100 people', reward: 40, goal: 100, get: s => s.bestCrowd },
  { id: 'crowd_500', icon: '🏟', name: 'Stadium', desc: 'Finish a level with 500 people', reward: 120, goal: 500, get: s => s.bestCrowd },
  { id: 'crowd_1000', icon: '🌆', name: 'A Whole City', desc: 'Finish a level with 1,000 people', reward: 250, goal: 1000, get: s => s.bestCrowd },
  { id: 'coins_500', icon: '🪙', name: 'Coin Collector', desc: 'Collect 500 coins in total', reward: 30, goal: 500, get: s => s.coins },
  { id: 'coins_5000', icon: '💰', name: 'Treasure Hunter', desc: 'Collect 5,000 coins in total', reward: 150, goal: 5000, get: s => s.coins },
  { id: 'wreck_25', icon: '💥', name: 'Demolition', desc: 'Blow up 25 obstacles', reward: 40, goal: 25, get: s => s.wrecks },
  { id: 'wreck_250', icon: '🧨', name: 'Wrecking Crew', desc: 'Blow up 250 obstacles', reward: 150, goal: 250, get: s => s.wrecks },
  { id: 'run_3k', icon: '🔥', name: 'On Fire', desc: 'Score 3,000 in one run', reward: 40, goal: 3000, get: s => s.bestRun },
  { id: 'run_10k', icon: '🚀', name: 'Score Hunter', desc: 'Score 10,000 in one run', reward: 120, goal: 10000, get: s => s.bestRun },
  { id: 'run_30k', icon: '☄', name: 'Legendary Run', desc: 'Score 30,000 in one run', reward: 300, goal: 30000, get: s => s.bestRun },
  { id: 'friend_1', icon: '🤝', name: 'Team Up', desc: 'Add your first friend', reward: 30, goal: 1, online: true, get: s => s.friends },
  { id: 'friend_5', icon: '🎉', name: 'Squad', desc: 'Have 5 friends', reward: 100, goal: 5, online: true, get: s => s.friends },
  { id: 'challenge_sent', icon: '⚔', name: 'Throw Down', desc: 'Challenge a friend', reward: 30, goal: 1, online: true, get: s => s.chSent },
  { id: 'challenge_1', icon: '🏆', name: 'Challenge Accepted', desc: 'Win a friend challenge', reward: 80, goal: 1, online: true, get: s => s.chWon },
  { id: 'challenge_5', icon: '🥊', name: 'Rival Crusher', desc: 'Win 5 friend challenges', reward: 200, goal: 5, online: true, get: s => s.chWon },
  { id: 'top_10', icon: '📈', name: 'Top 10', desc: 'Reach the top 10 (once 20 hunters are ranked)', reward: 150, goal: 1, online: true, get: s => (s.bestRank > 0 && s.bestRank <= 10 ? 1 : 0) },
  { id: 'top_1', icon: '🥇', name: 'Number One', desc: 'Reach #1 (once 20 hunters are ranked)', reward: 500, goal: 1, online: true, get: s => (s.bestRank === 1 ? 1 : 0) }
];
export const ACH_BY_ID = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a]));

/* The ids unlocked by these stats. With onlyOffline, the ones that need the server are left out. */
export function unlockedIds(st, onlyOffline = false) {
  return ACHIEVEMENTS.filter(a => !(onlyOffline && a.online) && a.get(st) >= a.goal).map(a => a.id);
}
