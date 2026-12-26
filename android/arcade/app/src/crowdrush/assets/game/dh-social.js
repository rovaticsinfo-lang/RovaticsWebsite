/* Devil Hunters: achievements, leaderboard, friends and challenges.
   Achievements work offline from the totals kept in the player's save. The rest talks to the Devil Hunters online service
   (server/ in this repository) and only starts doing so once the player has made a profile, or opens the leaderboard.
   Everything that comes from the server (names above all) is put on the page as plain text, never as HTML. */
import { fmt } from './cr-util.js';
import { ACHIEVEMENTS, ACH_BY_ID, applyRun, cleanStats, unlockedIds } from './dh-achievements.js';
import * as Age from './dh-age.js';

const API = String(window.DH_API || '').replace(/\/$/, '');
const KEY = 'rovatics.dh.online.v1';
const GAME_URL = 'https://www.rovatics.com/games/crowd-rush.html';
const MAX_ONLINE_LEVEL = 300;
const $ = id => document.getElementById(id);

let ctx = null;                       // set by init(): what the game lets us use
let prof = null;                      // { token, pid, name, friendCode } once a profile exists on this device
let run = null;                       // the run in progress: { level, idPromise, counted }
let me = null;                        // last answer of GET /me
let incoming = [];                    // open challenges from friends
let board = { scope: 'all', friends: false };
let invites = 0;                      // league invitations and requests to join waiting for an answer
let reqCount = 0, reqTold = -1;       // friend requests waiting for my answer, and how many I have already been told about
let notice = '';                      // one line shown at the top of the friends panel
let inviteCode = null;                // a friend code that came in with a share link (?friend=K7M-2QX), waiting to be added

/* ---------- tiny DOM helper: text only ---------- */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const clear = el => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
const btn = (text, onclick, cls = 'btn ghost', extra = {}) => h('button', { class: cls, onclick, type: 'button', ...extra }, text);

/* ---------- the online service ---------- */
function loadProfile() { try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); return p && typeof p.token === 'string' && p.token.length >= 30 ? p : null; } catch (e) { return null; } }
function saveProfile(p) { prof = p; try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); } catch (e) { /* private mode */ } }

async function api(method, path, body, auth = true) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && prof) headers.Authorization = 'Bearer ' + prof.token;
    const r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal, credentials: 'omit', cache: 'no-store' });
    let data = null, bodyOk = true;
    if (r.status !== 204) { try { data = await r.json(); } catch (e) { bodyOk = false; /* no body, or it was cut short by the time limit */ } }
    if (r.status === 401 && auth && prof) { saveProfile(null); me = null; incoming = []; refreshBadges(); }   // the server no longer knows this profile
    if (r.ok && !bodyOk) return { ok: false, status: 0, data: null, error: 'No connection to the Devil Chase server' };   // an answer we could not read is not a success
    return { ok: r.ok, status: r.status, data, error: r.ok ? '' : (data && data.error) || 'Something went wrong' };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: 'No connection to the Devil Chase server' };
  } finally { clearTimeout(timer); }
}

/* ---------- achievements (offline, from the totals in the save) ---------- */
function stats() { return ctx.save.stats; }
/* Gives the coin reward for every achievement not yet rewarded. Returns the new ones. */
function grant(extraIds = []) {
  const s = ctx.save, ids = new Set([...unlockedIds(s.stats, true), ...extraIds]), fresh = [];
  for (const id of ids) {
    const a = ACH_BY_ID[id];
    if (!a || s.ach[id]) continue;
    s.ach[id] = 1; fresh.push(a); ctx.addCoins(a.reward);
  }
  if (fresh.length) ctx.persist();
  return fresh;
}
function toastAll(list) {
  list.forEach((a, i) => setTimeout(() => ctx.toast(a.icon + ' ' + a.name + '  +' + a.reward + ' 🪙'), 900 + i * 1500));
}

/* ---------- a run: start, finish ---------- */
export function runStarted(level) {
  if (!ctx) return;
  run = { level, counted: { coins: 0, wrecks: 0 }, idPromise: null };
  showMode(level);
  if (!prof || level > MAX_ONLINE_LEVEL) return;
  run.idPromise = api('POST', '/api/dh/runs/start', { level }).then(r => (r.ok ? r.data.runId : null));
}

/* Called when a run ends (win or loss). Updates the offline totals, rewards new achievements, and sends a win to the leaderboard. */
export async function runFinished(r) {
  if (!ctx) return;
  const box = $('socialRes'); clear(box);
  if (!run || run.level !== r.level) run = { level: r.level, counted: { coins: 0, wrecks: 0 }, idPromise: null };
  const cur = run, wrecks = Math.floor((r.parts.wreck || 0) / 25);
  /* a lifeline keeps the same run going, so only what is new since the last report is added to the totals */
  const delta = { coins: Math.max(0, r.coinsRun - cur.counted.coins), wrecks: Math.max(0, wrecks - cur.counted.wrecks) };
  cur.counted = { coins: Math.max(cur.counted.coins, r.coinsRun), wrecks: Math.max(cur.counted.wrecks, wrecks) };
  applyRun(ctx.save.stats, { level: r.level, win: r.win, score: r.score, crowd: r.crowd, stars: r.stars, lifelines: r.lifelines, coins: delta.coins, wrecks: delta.wrecks, seconds: r.seconds });
  const fresh = grant();
  ctx.persist();
  pushProgress(false);
  toastAll(fresh);
  if (fresh.length) box.append(h('div', { class: 'srLine' }, fresh.map(a => h('span', { class: 'achChip' }, a.icon + ' ' + a.name + ' +' + a.reward + '🪙'))));
  refreshBadges();
  if (!r.win) return;
  if (r.level > MAX_ONLINE_LEVEL) { box.append(h('div', { class: 'srLine dim' }, 'Online scores count up to level ' + MAX_ONLINE_LEVEL + '.')); return; }
  if (!prof) {
    box.append(h('div', { class: 'srLine dim' }, 'Want to be on the leaderboard? ', btn('CREATE PROFILE', () => openFriends(), 'chipbtn')));
    return;
  }
  const status = h('div', { class: 'srLine dim' }, 'Sending your score…'); box.prepend(status);
  const id = cur.idPromise ? await cur.idPromise : null;
  if (!id) { status.textContent = 'Score not sent: the run could not be registered online.'; return; }
  const res = await api('POST', '/api/dh/runs/finish', { runId: id, win: true, score: r.score, crowd: r.crowd, stars: r.stars, lifelines: r.lifelines, coinsRun: r.coinsRun, parts: r.parts, guns: r.guns || 0, bombs: r.bombs || 0 });
  if (!res.ok) { status.textContent = res.status === 0 ? 'Score not sent (no connection).' : res.status === 422 ? 'This score could not be verified, so it is not on the leaderboard.' : 'Score not sent: ' + res.error; return; }
  const d = res.data;
  clear(status); status.className = 'srLine';
  status.append(h('b', { text: d.rank ? '🏆 Rank #' + fmt(d.rank) : '🏆 Hunter score' }), ' · ' + fmt(d.hunterScore) + ' points' + (d.newBest ? ' · NEW BEST on this level!' : ''));
  for (const c of d.challenges) box.append(h('div', { class: 'srLine' + (c.beaten ? ' good' : '') }, c.beaten ? '⚔ You beat ' + c.from + '’s challenge!' : '⚔ ' + c.from + '’s challenge: you need more than ' + fmt(c.target)));
  const more = grant(d.newAchievements); toastAll(more);
  if (more.length) box.append(h('div', { class: 'srLine' }, more.map(a => h('span', { class: 'achChip' }, a.icon + ' ' + a.name + ' +' + a.reward + '🪙'))));
  if (d.leagues && d.leagues.length) leagueResult(box, d);
  else box.append(h('div', { class: 'srLine dim', text: modeFor(r.level).kind === 'challenge' ? '⚔ Counted on the world leaderboard and your friend’s challenge.' : '🌍 Normal run: counted on the world leaderboard.' }));
  box.append(btn('⚔ CHALLENGE A FRIEND', () => openFriends(r.level), 'chipbtn wide'));
  syncMe();
}

/* ---------- progress backup: level, coins and upgrades live on the device, so a copy goes to the profile and comes back with the backup code ---------- */
let lastPush = 0, pushed = '';
async function pushProgress(force) {
  if (!prof || !ctx.getProgress) return;
  const p = ctx.getProgress(), body = JSON.stringify(p);
  if (!force && (body === pushed || Date.now() - lastPush < 45000)) return;
  lastPush = Date.now();
  const r = await api('PUT', '/api/dh/me/progress', p);
  if (r.ok) pushed = body;
}
/* After restoring a profile: take the saved progress when this device is further behind (a fresh install, or fewer levels). Returns a message, or ''. */
async function adoptProgress() {
  if (!prof || !ctx.getProgress || !ctx.applyProgress) return '';
  const r = await api('GET', '/api/dh/me/progress');
  if (!r.ok || !r.data.progress) return '';
  const srv = r.data.progress, loc = ctx.getProgress();
  const fresh = loc.level <= 1 && loc.upStart === 0 && loc.upGold === 0 && loc.totalScore === 0;
  if (!fresh && srv.level <= loc.level) return '';
  ctx.applyProgress(srv);
  return 'Progress restored: level ' + srv.level + ', ' + fmt(srv.coins) + ' coins';
}

/* ---------- syncing with the server ---------- */
async function syncMe() {
  if (!prof) return;
  const [m, c, lg] = await Promise.all([api('GET', '/api/dh/me'), api('GET', '/api/dh/challenges'), api('GET', '/api/dh/leagues')]);
  if (lg.ok) takeLeagues(lg.data);
  if (m.ok) {
    me = m.data;
    if (prof && (me.name !== prof.name || (me.friendCode && me.friendCode !== prof.friendCode))) saveProfile({ ...prof, name: me.name, friendCode: me.friendCode || prof.friendCode });
    toastAll(grant(me.achievements.map(a => a.id)));
    reqCount = me.friendRequests | 0;
    friendNews(me);
  }
  if (c.ok) incoming = c.data.incoming.filter(x => x.status === 'open');
  refreshBadges();
}
/* told about it once per visit: somebody asked to be my friend, somebody accepted my request */
function friendNews(m) {
  let delay = 1800;
  const n = m.friendRequests | 0;
  if (n > 0 && n > reqTold) { setTimeout(() => ctx.toast('👋 ' + (n === 1 ? 'A hunter wants' : n + ' hunters want') + ' to be your friend. Open Friends.'), delay); delay += 2000; }
  reqTold = n;
  const acc = m.friendAccepted || [];
  acc.forEach((name, i) => setTimeout(() => ctx.toast('🎉 ' + name + ' accepted your friend request!'), delay + i * 1800));
  if (acc.length) api('POST', '/api/dh/friends/requests/seen');
}
export function refreshBadges() {
  const dot = $('friendDot'); if (dot) dot.style.display = incoming.length || invites || reqCount ? 'block' : 'none';   // the stylesheet hides it, so 'block' (not an empty value) is what shows it
  const n = Object.keys(ctx.save.ach).length, a = $('awardCount'); if (a) a.textContent = n + '/' + ACHIEVEMENTS.length;
  refreshHome(ctx.getLevel());
}
/* "a friend challenges you on this level" under the level name on the home screen */
export function refreshHome(level) {
  showMode(level);
  const el = $('chalH'); if (!el) return;
  const c = incoming.find(x => x.level === level);
  el.classList.toggle('hide', !c);
  if (c) el.textContent = '⚔ ' + c.with.name + ' challenges you: beat ' + fmt(c.target);
}

/* ---------- panels ---------- */
function open(id) { ctx.click(); ctx.layer(id, true); }
function close(id) { ctx.click(); ctx.layer(id, false); }
export function anyOpen() { return ['board', 'awards', 'friends', 'leagues', 'profile'].find(id => !$(id).classList.contains('hide')) || null; }
export function closeTop() { const id = anyOpen(); if (id) { ctx.layer(id, false); return true; } return false; }

/* ---- achievements ---- */
function openAwards() {
  const list = clear($('awList')), st = stats(), have = Object.keys(ctx.save.ach).length;
  $('awSummary').textContent = have + ' of ' + ACHIEVEMENTS.length + ' unlocked';
  const done = a => !!ctx.save.ach[a.id], sorted = [...ACHIEVEMENTS].sort((a, b) => done(b) - done(a));
  for (const a of sorted) {
    const cur = Math.min(a.goal, a.get(st)), pct = Math.round(cur / a.goal * 100);
    list.append(h('div', { class: 'ach' + (done(a) ? ' got' : '') },
      h('div', { class: 'achIc', text: done(a) ? a.icon : '🔒' }),
      h('div', { class: 'achTx' }, h('b', { text: a.name }), h('small', { text: a.desc + (a.online ? ' (online)' : '') }),
        h('div', { class: 'achBar' }, h('i', { style: 'width:' + pct + '%' }))),
      h('div', { class: 'achRw', text: done(a) ? '✔' : '+' + a.reward + '🪙' })));
  }
  open('awards');
}

/* ---- leaderboard ---- */
async function openBoard() {
  $('bdLv').textContent = ctx.getLevel();
  open('board'); await loadBoard();
}
async function loadBoard() {
  const list = clear($('bdList')), mine = clear($('bdMe'));
  for (const b of document.querySelectorAll('#bdTabs button')) b.classList.toggle('on', b.dataset.s === board.scope);
  for (const b of document.querySelectorAll('#bdWho button')) b.classList.toggle('on', (b.dataset.f === '1') === board.friends);
  if (board.friends && !prof) { list.append(h('div', { class: 'bdEmpty' }, 'Make a profile and add friends to see how you compare.', h('br'), btn('CREATE PROFILE', () => openFriends(), 'chipbtn'))); return; }
  list.append(h('div', { class: 'bdEmpty', text: 'Loading…' }));
  const q = '?scope=' + board.scope + (board.scope === 'level' ? '&level=' + ctx.getLevel() : '') + (board.friends ? '&friends=1' : '') + '&limit=50';
  const r = await api('GET', '/api/dh/leaderboard' + q);
  clear(list);
  if (!r.ok) { list.append(h('div', { class: 'bdEmpty', text: r.status === 0 ? 'The leaderboard is not reachable right now. The game still works offline.' : r.error })); return; }
  const d = r.data;
  if (!d.entries.length) list.append(h('div', { class: 'bdEmpty', text: board.friends ? 'No scores from you or your friends yet. Win a level!' : 'No scores yet. Be the first!' }));
  for (const e of d.entries) {
    const row = h('div', { class: 'bdRow' + (e.me ? ' me' : '') + (e.rank <= 3 ? ' top' + e.rank : '') },
      h('span', { class: 'bdRank', text: e.rank <= 3 ? ['🥇', '🥈', '🥉'][e.rank - 1] : '#' + e.rank }),
      h('span', { class: 'bdName', text: e.name + (e.me ? ' (you)' : '') }),
      h('span', { class: 'bdSc', text: fmt(e.score) }),
      h('small', { class: 'bdLv', text: board.scope === 'all' ? 'LV ' + e.level : '' }));
    if (!e.me && prof) row.addEventListener('click', () => reportMenu(row, e));
    list.append(row);
  }
  if (d.me) mine.append('Your place: ', h('b', { text: '#' + fmt(d.me.rank) }), ' · ' + fmt(d.me.score) + ' points');
  else if (prof) mine.textContent = 'Win a level while signed in to get on the board.';
}
/* tap a name: report it (names are chosen by players, so a way to report one is required) */
function reportMenu(row, e) {
  const old = row.nextSibling; if (old && old.classList && old.classList.contains('bdAct')) { old.remove(); return; }
  const send = async reason => {
    const r = await api('POST', '/api/dh/reports', { pid: e.pid, reason });
    act.textContent = r.ok ? 'Thank you. We will look at it.' : r.error;
  };
  const block = async () => {
    const r = await api('POST', '/api/dh/blocks', { pid: e.pid });
    if (r.ok) { act.textContent = e.name + ' is blocked. You will not see each other any more. (Undo it in Friends → Profile.)'; row.remove(); } else act.textContent = r.error;
  };
  const act = h('div', { class: 'bdAct' }, '⚑ Report: ', btn('NAME', () => send('name'), 'chipbtn'), btn('CHEATING', () => send('cheating'), 'chipbtn'), btn('OTHER', () => send('other'), 'chipbtn'), ' ', btn('🚫 BLOCK', block, 'chipbtn'));
  row.after(act);
}

/* ---- friends, challenges, profile ---- */
/* a round badge with the first letter of a name, in a colour that comes from the name, so the same hunter always looks the same */
const hue = s => { let x = 7; for (const ch of String(s)) x = (x * 31 + ch.charCodeAt(0)) % 360; return x; };
const avatar = (name, big) => h('span', { class: 'fav' + (big ? ' big' : ''), style: 'background:hsl(' + hue(name) + ',55%,42%)', 'aria-hidden': 'true', text: String(name).slice(0, 1).toUpperCase() });
const stat = p => 'LV ' + (p.maxLevel || 0) + ' · ' + fmt(p.hunterScore || 0) + ' pts';
const pause = ms => new Promise(r => setTimeout(r, ms));
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* try the old way */ }
  try { const t = h('textarea', { style: 'position:fixed;opacity:0' }); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; } catch (e) { return false; }
}
function shareCode() {
  const link = GAME_URL + '?friend=' + encodeURIComponent(prof.friendCode);
  const text = 'Join me in Devil Chase! Tap the link and add me (my friend code is ' + prof.friendCode + '): ' + link;
  return (async () => {
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    notice = (await copyText(text)) ? 'Invitation copied. Paste it to your friend.' : 'Tell your friend this code: ' + prof.friendCode;
    renderFriends();
  })();
}
let challengeLevel = null;
let frTok = 0;                        // the newest drawing of the friends panel wins when several overlap
let addMode = 'name';                 // name | code
let freshPid = null, freshWait = null;   // a friend just made / a request just sent: drawn with a little flourish
export async function openFriends(level) {
  challengeLevel = level || null;
  open('friends'); await renderFriends(true);
}

/* While the Friends panel is open (and when the app comes back to the front) look for news every 10 s: a friend accepted, a request or a challenge came in.
   Nothing is redrawn while the player is typing or has picked somebody, so a refresh never eats what they are doing. */
let friendList = [];
const friendsOpen = () => { const e = $('friends'); return !!e && !e.classList.contains('hide'); };
async function frRefresh() {
  if (!prof || !friendsOpen() || document.hidden) return;
  const busy = document.activeElement && document.activeElement.closest && document.activeElement.closest('#frBody') && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
  const before = JSON.stringify([me && me.friendRequests, me && me.friendAccepted, incoming.length, friendList.length]);
  await syncMe();
  const f = await api('GET', '/api/dh/friends');
  if (f.ok && Array.isArray(f.data.friends)) friendList = f.data.friends;
  const after = JSON.stringify([me && me.friendRequests, me && me.friendAccepted, incoming.length, friendList.length]);
  if (after !== before && friendsOpen() && !busy) renderFriends();
}
setInterval(frRefresh, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && prof) { syncMe(); if (friendsOpen()) frRefresh(); } });


/* your own code: short, big, and one tap to copy */
function codeCard(box) {
  const code = h('button', { class: 'codeBig', type: 'button', 'aria-label': 'Your friend code ' + prof.friendCode + '. Tap to copy.' }, prof.friendCode);
  const hint = h('small', { class: 'codeHint', text: 'tap the code to copy it' });
  code.addEventListener('click', async () => {
    const ok = await copyText(prof.friendCode); ctx.click();
    hint.textContent = ok ? 'Copied ✓' : 'Select the code and copy it';
    code.classList.remove('flash'); void code.offsetWidth; code.classList.add('flash');
  });
  box.append(h('div', { class: 'frCode' }, h('small', { text: 'YOUR FRIEND CODE' }), code, hint,
    h('div', { class: 'row2' }, btn('📤 SHARE', shareCode, 'chipbtn'), btn('🏁 LEAGUES' + (invites ? ' (' + invites + ')' : ''), () => { ctx.layer('friends', false); openLeagues(); }, 'chipbtn'), btn('👤 PROFILE', openProfile, 'chipbtn'))));
}

/* two ways to add somebody: look the name up and ask them, or type the code they gave you */
function addArea(box) {
  const seg = h('div', { class: 'seg', role: 'tablist' }), body = h('div', { class: 'addBody' });
  const draw = () => {
    clear(seg); clear(body);
    for (const [k, t] of [['name', '🔎 FIND BY NAME'], ['code', '🔑 USE A CODE']])
      seg.append(btn(t, () => { if (addMode !== k) { ctx.click(); addMode = k; draw(); } }, 'chipbtn' + (addMode === k ? ' on' : ''), { role: 'tab', 'aria-selected': addMode === k ? 'true' : 'false' }));
    body.append(addMode === 'name' ? nameFinder() : codeEntry());
  };
  draw();
  box.append(h('div', { class: 'frAddBox' }, seg, body));
}

/* type the first letters: matching hunters appear, pick one, then ask. They get the request and can accept or decline. */
function nameFinder() {
  const HINT = 'Type 2 or more letters of a hunter’s name.';
  const input = h('input', { type: 'text', placeholder: 'Type a hunter’s name…', maxlength: '14', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Find a hunter by name' });
  const hint = h('div', { class: 'srLine dim', text: HINT });
  const list = h('div', { class: 'sgList', role: 'listbox' });
  const card = h('div', { class: 'selCard hide' });
  let seq = 0, timer = 0, results = [], cur = -1, picked = null;
  const query = () => input.value.trim();

  const drawList = () => {
    clear(list);
    const q = query();
    results.forEach((r, i) => list.append(h('button', { type: 'button', class: 'sgRow' + (i === cur ? ' on' : ''), role: 'option', 'aria-selected': i === cur ? 'true' : 'false', style: 'animation-delay:' + i * 40 + 'ms', onclick: () => pick(r) },
      avatar(r.name), h('span', { class: 'sgName' }, h('b', {}, h('mark', { text: r.name.slice(0, q.length) }), r.name.slice(q.length)), h('small', { text: stat(r) })),
      { friend: h('span', { class: 'tag' }, 'FRIENDS ✓'), sent: h('span', { class: 'tag' }, 'ASKED ✓'), received: h('span', { class: 'tag hot' }, 'ASKED YOU'), none: h('span', { class: 'tag go' }, 'SELECT') }[r.state])));
    /* with the keyboard open there is little room: bring the matches into view */
    if (results.length) requestAnimationFrame(() => { try { list.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* old web view */ } });
  };
  const run = async q => {
    const mine = ++seq;
    const r = await api('GET', '/api/dh/players/search?q=' + encodeURIComponent(q));
    if (mine !== seq) return;   // the player kept typing: this answer is old
    cur = -1;
    if (!r.ok) { results = []; clear(list); hint.textContent = r.status === 0 ? 'Cannot reach the server right now.' : r.error; return; }
    results = r.data.players;
    hint.textContent = results.length ? 'Tap a name to select it.' : 'Nobody’s name starts with “' + q + '”. Check the spelling, or use their friend code.';
    drawList();
  };
  input.addEventListener('input', () => {
    picked = null; card.classList.add('hide'); clearTimeout(timer); ++seq;
    const q = query();
    if (!/^[A-Za-z0-9_-]{2,14}$/.test(q)) { results = []; clear(list); hint.textContent = q.length < 2 ? HINT : 'Names only use letters, numbers, _ and -.'; return; }
    hint.textContent = 'Searching…';
    timer = setTimeout(() => run(q), 240);
  });

  const go = async actBtn => {
    const r = picked; if (!r) return;
    actBtn.disabled = true; actBtn.textContent = r.state === 'received' ? 'Accepting…' : 'Sending…';
    const res = r.state === 'received' ? await api('POST', '/api/dh/friends/requests/' + r.pid + '/accept') : await api('POST', '/api/dh/friends/requests', { pid: r.pid });
    if (!res.ok) { actBtn.disabled = false; actBtn.textContent = 'TRY AGAIN'; hint.textContent = res.error; return; }
    ctx.click();
    if (r.state === 'received' || res.data.state === 'friend') { notice = '🎉 You and ' + r.name + ' are friends now!'; freshPid = r.pid; toastAll(grant(res.data.newAchievements || [])); }
    else { notice = '✓ Request sent to ' + r.name + '. You will be told when they accept.'; freshWait = r.pid; }
    actBtn.textContent = '✓ DONE'; actBtn.classList.add('sentOk');
    await pause(450);
    await syncMe(); renderFriends(true);
  };
  const clearPick = () => { picked = null; card.classList.add('hide'); input.value = ''; hint.textContent = HINT; input.focus(); };
  const pick = r => {
    requestAnimationFrame(() => requestAnimationFrame(() => { try { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* old web view */ } }));   // the chosen hunter's card and the ask button stay in view above the keyboard
    ctx.click(); picked = r; input.value = r.name; clear(list); results = []; hint.textContent = '';
    clear(card).classList.remove('hide'); card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop');
    const act = r.state === 'friend' ? btn('YOU ARE FRIENDS ✓', () => {}, 'btn alt', { disabled: true })
      : r.state === 'sent' ? btn('REQUEST SENT ✓', () => {}, 'btn alt', { disabled: true })
        : btn(r.state === 'received' ? '✓ ACCEPT THEIR REQUEST' : '＋ ASK TO BE FRIENDS', () => go(act), 'btn go');
    card.append(h('div', { class: 'selTop' }, avatar(r.name, true), h('span', { class: 'sgName' }, h('b', { text: r.name }), h('small', { text: stat(r) })), btn('✕', clearPick, 'chipbtn', { 'aria-label': 'Choose someone else' })), act,
      h('small', { class: 'dim', text: r.state === 'none' ? r.name + ' sees your request and can accept or decline it.' : r.state === 'received' ? r.name + ' already asked you.' : r.state === 'sent' ? 'Waiting for ' + r.name + ' to answer.' : '' }));
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!results.length) return; e.preventDefault(); cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length; drawList(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (picked) { const b = card.querySelector('.btn.go'); if (b) b.click(); } else if (cur >= 0) pick(results[cur]); else if (results.length === 1) pick(results[0]); }
    else if (e.key === 'Escape' && input.value) { e.stopPropagation(); input.value = ''; input.dispatchEvent(new Event('input')); }
  });
  return h('div', { class: 'finder' }, input, hint, list, card);
}

/* a code connects at once: its owner chose to give it to you */
function codeEntry() {
  const OKCODE = /^[2-9A-HJKMNP-Z]{6}$/;
  const input = h('input', { type: 'text', class: 'codeIn', placeholder: 'K7M-2QX', maxlength: '12', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Friend code' });
  const msg = h('div', { class: 'srLine dim', text: 'A code connects you right away. Its owner chose to share it with you.' });
  const goBtn = btn('CONNECT', () => submit(), 'chipbtn go', { disabled: true });
  if (inviteCode) { input.value = inviteCode.slice(0, 3) + '-' + inviteCode.slice(3); goBtn.disabled = false; msg.textContent = 'This code came with the link your friend sent. Tap CONNECT to add them.'; }
  const clean = () => { let v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v.length === 8 && v.startsWith('DH')) v = v.slice(2); return v.slice(0, 6); };
  input.addEventListener('input', () => {
    const v = clean(); input.value = v.length > 3 ? v.slice(0, 3) + '-' + v.slice(3) : v;
    goBtn.disabled = !OKCODE.test(v);
    msg.textContent = v.length === 6 && !OKCODE.test(v) ? 'Codes never contain 0, 1, O, I or L. Check it again.' : 'A code connects you right away. Its owner chose to share it with you.';
  });
  const submit = async () => {
    const v = clean(); if (!OKCODE.test(v)) return;
    goBtn.disabled = true; msg.textContent = 'Connecting…';
    const r = await api('POST', '/api/dh/friends', { code: v });
    if (!r.ok) { msg.textContent = r.error; goBtn.disabled = false; return; }
    ctx.click(); inviteCode = null; notice = '🎉 You and ' + r.data.friend.name + ' are friends now!'; freshPid = r.data.friend.pid; toastAll(grant(r.data.newAchievements));
    await syncMe(); renderFriends(true);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  return h('div', { class: 'finder' }, h('div', { class: 'frAdd' }, input, goBtn), msg);
}

/* somebody asked to be my friend */
function requestRow(q) {
  const row = h('div', { class: 'frRow reqRow' });
  const yes = btn('✓ ACCEPT', async () => {
    yes.disabled = no.disabled = true; yes.textContent = '…';
    const r = await api('POST', '/api/dh/friends/requests/' + q.pid + '/accept');
    if (!r.ok) { notice = r.error; renderFriends(); return; }
    ctx.click(); row.classList.add('okRow'); yes.textContent = '✓';
    notice = '🎉 You and ' + q.name + ' are friends now!'; freshPid = q.pid; toastAll(grant(r.data.newAchievements || []));
    await pause(500); await syncMe(); renderFriends(true);
  }, 'chipbtn go');
  const no = btn('✕', async () => {
    yes.disabled = no.disabled = true; row.classList.add('bye');
    await Promise.all([api('POST', '/api/dh/friends/requests/' + q.pid + '/decline'), pause(260)]);
    await syncMe(); renderFriends();
  }, 'chipbtn', { 'aria-label': 'Decline the request from ' + q.name });
  row.append(avatar(q.name), h('span', { class: 'frName' }, h('b', { text: q.name }), h('small', { text: 'wants to be your friend · ' + stat(q) })), yes, no);
  return row;
}

async function renderFriends(fresh) {
  const tok = ++frTok, box = clear($('frBody'));
  if (!prof) { renderSignup(box); return; }
  if (me && me.legalOk === false) {
    box.append(h('div', { class: 'srLine' }, 'Our Terms and Privacy Policy changed. Please read the new ', h('a', { href: 'devilhunters-legal.html#privacy', target: '_blank', rel: 'noopener' }, 'version'), ' and agree to keep using the online features. ',
      btn('I AGREE', async () => { const r = await api('POST', '/api/dh/me/agree', { agree: true }); if (r.ok) { await syncMe(); renderFriends(); } else notice = r.error; }, 'chipbtn go')));
  }
  codeCard(box);
  if (notice) box.append(h('div', { class: 'srLine good pop', text: notice }));
  const reqBox = h('div');
  box.append(reqBox);
  addArea(box);
  /* the level a challenge is about: the one just won, else the highest level won online, else the one chosen on the home screen */
  const top = Math.max(1, Math.min(MAX_ONLINE_LEVEL, ctx.save.level | 0));
  const lvl = Math.min(top, challengeLevel || (me && me.maxLevel > 0 ? me.maxLevel : ctx.getLevel()));
  const [fr, ch, rq] = await Promise.all([api('GET', '/api/dh/friends'), api('GET', '/api/dh/challenges'), api('GET', '/api/dh/friends/requests')]);
  if (tok !== frTok) return;          // the panel was drawn again meanwhile
  if (!prof) { renderFriends(); return; }
  if (ch.ok) incoming = ch.data.incoming.filter(x => x.status === 'open');
  if (rq.ok) reqCount = rq.data.incoming.length;
  refreshBadges();
  const flourish = [];                // rows to bring into view
  if (rq.ok && rq.data.incoming.length) {
    reqBox.append(h('h3', {}, '👋 FRIEND REQUESTS ', h('span', { class: 'pill', text: rq.data.incoming.length })));
    for (const q of rq.data.incoming) reqBox.append(requestRow(q));
  }
  if (rq.ok && rq.data.outgoing.length) {
    reqBox.append(h('h3', { text: '⏳ WAITING FOR AN ANSWER' }));
    for (const q of rq.data.outgoing) {
      const row = h('div', { class: 'frRow waitRow' + (q.pid === freshWait ? ' fresh' : '') }, avatar(q.name), h('span', { class: 'frName' }, h('b', { text: q.name }), h('small', { text: 'asked ' + ago(q.at) + ' · you will be told when they answer' })),
        btn('CANCEL', async () => { row.classList.add('bye'); await Promise.all([api('DELETE', '/api/dh/friends/requests/' + q.pid), pause(260)]); renderFriends(); }, 'chipbtn'));
      if (q.pid === freshWait) flourish.push(row);
      reqBox.append(row);
    }
  }
  if (ch.ok && (ch.data.incoming.length || ch.data.outgoing.length)) {
    box.append(h('h3', { text: '⚔ CHALLENGES' }));
    for (const c of ch.data.incoming) {
      if (c.status !== 'open' && c.status !== 'beaten') continue;
      const row = h('div', { class: 'chRow' }, h('span', { class: 'chTx' }, h('b', { text: c.with.name }), ` challenges you · LEVEL ${c.level} · ${c.status === 'beaten' ? 'you won!' : 'beat ' + fmt(c.target)}`));
      if (c.status === 'open') row.append(btn('PLAY', () => playChallenge(c), 'chipbtn go'), btn('✕', async () => { await api('POST', '/api/dh/challenges/' + c.id + '/decline'); await syncMe(); renderFriends(); }, 'chipbtn'));
      box.append(row);
    }
    for (const c of ch.data.outgoing) {
      const label = { open: 'waiting (' + c.attempts + ' tries)', beaten: c.with.name + ' beat it with ' + fmt(c.bestAttempt) + '!', expired: 'expired', declined: 'declined', cancelled: 'cancelled' }[c.status] || c.status;
      const row = h('div', { class: 'chRow out' }, h('span', { class: 'chTx' }, 'You → ', h('b', { text: c.with.name }), ` · LEVEL ${c.level} · ${fmt(c.target)} · ${label}`));
      if (c.status === 'open') row.append(btn('✕', async () => { await api('DELETE', '/api/dh/challenges/' + c.id); renderFriends(); }, 'chipbtn'));
      box.append(row);
    }
  }
  const friends = fr.ok ? fr.data.friends : [];
  box.append(h('h3', { text: '👥 FRIENDS' + (friends.length ? ' (' + friends.length + ')' : '') }));
  if (friends.length || (rq.ok && (rq.data.incoming.length || rq.data.outgoing.length)))
    box.append(btn('🏁 START A LEAGUE WITH FRIENDS', () => startLeagueWith(), 'chipbtn wide'));
  box.append(h('div', { class: 'lvStep' }, btn('◀', () => { challengeLevel = Math.max(1, lvl - 1); renderFriends(); }, 'chipbtn', { 'aria-label': 'Lower level', disabled: lvl <= 1 }), h('b', { text: 'Challenge on LEVEL ' + lvl }),
    btn('▶', () => { challengeLevel = Math.min(top, lvl + 1); renderFriends(); }, 'chipbtn', { 'aria-label': 'Higher level', disabled: lvl >= top })),
    h('small', { class: 'dim', text: 'Your best score on that level is what your friend has to beat.' }));
  if (!fr.ok) box.append(h('div', { class: 'bdEmpty', text: fr.error }));
  else if (!friends.length) box.append(h('div', { class: 'bdEmpty', text: 'No friends yet. Find a hunter by name above, or share your code.' }));
  else for (const f of friends) {
    const msg = h('small', { class: 'dim' });
    const rm = btn('✕', () => {
      if (!rm.dataset.arm) { rm.dataset.arm = '1'; rm.textContent = 'REMOVE?'; rm.classList.add('warn'); setTimeout(() => { rm.dataset.arm = ''; rm.textContent = '✕'; rm.classList.remove('warn'); }, 3000); return; }
      api('DELETE', '/api/dh/friends/' + f.pid).then(() => renderFriends());
    }, 'chipbtn', { 'aria-label': 'Remove ' + f.name });
    const row = h('div', { class: 'frRow' + (f.pid === freshPid ? ' fresh' : '') }, avatar(f.name), h('span', { class: 'frName' }, h('b', { text: f.name }), h('small', { text: stat(f) })),
      btn('⚔ LV ' + lvl, async () => {
        const r = await api('POST', '/api/dh/challenges', { pid: f.pid, level: lvl });
        msg.textContent = r.ok ? 'Sent! ' + f.name + ' must beat ' + fmt(r.data.target) + '.' : r.error;
        try { msg.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
        if (r.ok) { toastAll(grant(r.data.newAchievements)); syncMe(); }
      }, 'chipbtn'),
      btn('🏁', () => startLeagueWith(f.pid), 'chipbtn', { title: 'Start a league with ' + f.name, 'aria-label': 'Start a league with ' + f.name }), rm);
    if (f.pid === freshPid) flourish.push(row);
    box.append(row, msg);
  }
  if (fresh) notice = '';
  freshPid = freshWait = null;
  if (flourish.length) requestAnimationFrame(() => flourish[0].scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
}
function playChallenge(c) {
  if (c.level > ctx.save.level) { notice = 'Reach level ' + c.level + ' first, then you can take this challenge.'; renderFriends(); return; }
  ctx.layer('friends', false); ctx.playLevel(c.level);
}

/* ---- leagues: yours, your friends', everybody's, and the game's own ---- */
let lgView = null;       // the league shown in detail (its id), or null for the lists
let lgTab = 'mine';      // mine | friends | world | system
let lgPane = 'table';    // inside a league: table | results | activity
let lgForm = false;      // the "start a league" form is open
let lgNote = '';
let myLeagues = [];      // my leagues as the server last told me (for the run badge and the notifications)
let lgSummary = { invites: 0, requests: 0 };
const SEEN = 'rovatics.dh.lg.v1';
const HOW = 'League points for each win: what you collected + 10 for every runner still alive + 30 for every gun and 20 for every bomb you still hold, with up to +12% for a faster run. Only wins on the league\u2019s levels, while it is open and after you joined, count. Your best result on each level is the one that counts.';
const KIND_TXT = { friends: '👥 Friends league', open: '🌍 Public · anyone can join', approval: '🌍 Public · the creator approves', system: '⭐ Game league' };
const END_TXT = { time: 'Time is up', 'everyone-finished': 'Everyone finished every level', agreed: 'Everyone agreed to end it', left: 'Everyone else left' };
const kindOf = l => (l.kind === 'system' ? 'system' : l.mode);
const ago = t => { const s = Math.max(0, (Date.now() - new Date(t)) / 1000); return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const timeLeft = t => {
  const m = (new Date(t) - Date.now()) / 60000;
  if (m <= 0) return 'time is up';
  return m >= 1440 ? Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h left' : m >= 60 ? Math.floor(m / 60) + 'h ' + Math.floor(m % 60) + 'm left' : Math.ceil(m) + ' min left';
};
const lvText = lv => (lv && lv.length ? 'Level' + (lv.length > 1 ? 's ' : ' ') + lv.join(', ') : 'Any level');

/* what kind of run is this? shown on the home screen and while playing, so the player always knows what the run counts for */
export function modeFor(level) {
  if (!prof) return { kind: 'solo', text: '👤 SOLO RUN · just for you' };
  const now = Date.now();
  const lgs = myLeagues.filter(l => l.status === 'open' && l.state === 'active' && new Date(l.endsAt) > now && (!l.levels.length || l.levels.includes(level)));
  const parts = [];
  if (lgs.length) parts.push('🏁 LEAGUE: ' + lgs.slice(0, 2).map(l => l.name).join(', ') + (lgs.length > 2 ? ' +' + (lgs.length - 2) : ''));
  const c = incoming.find(x => x.level === level);
  if (c) parts.push('⚔ CHALLENGE vs ' + c.with.name);
  if (!parts.length) return { kind: 'normal', text: '🌍 NORMAL RUN · world leaderboard' };
  return { kind: lgs.length ? 'league' : 'challenge', text: parts.join('  ·  ') };
}
function showMode(level) {
  const m = modeFor(level);
  for (const id of ['modeH', 'modeChip']) { const el = $(id); if (el) { el.textContent = m.text; el.dataset.kind = m.kind; } }
}

/* told about it once: a request that was approved, a league that ended (with its winner) */
function noticeLeagues(list) {
  let seen = null; try { seen = JSON.parse(localStorage.getItem(SEEN) || 'null'); } catch (e) { /* ignore */ }
  const next = {};
  for (const l of list) next[l.id] = l.status === 'closed' ? 'closed' : l.state;
  if (seen && typeof seen === 'object') {
    let delay = 2500;
    for (const l of list) {
      const was = seen[l.id];
      if (was === 'requested' && l.state === 'active') { setTimeout(() => ctx.toast('✅ You are in ' + l.name + '!'), delay); delay += 1800; }
      if (was && was !== 'closed' && l.status === 'closed' && l.state === 'active') {
        const you = l.winner && prof && l.winner === prof.name;
        setTimeout(() => ctx.toast(l.winner ? (you ? '🏆 You won ' + l.name + '! Congratulations!' : '🏆 ' + l.name + ' is over. Congratulations ' + l.winner + '!') : l.name + ' has ended'), delay); delay += 2200;
      }
    }
  }
  try { localStorage.setItem(SEEN, JSON.stringify(next)); } catch (e) { /* private mode */ }
}
function takeLeagues(data) {
  myLeagues = data.leagues; lgSummary = data.summary; invites = lgSummary.invites + lgSummary.requests;
  noticeLeagues(myLeagues); refreshBadges();
}

let lgPre = new Set();   // friends ticked in advance in the "start a league" form
function startLeagueWith(pid) {
  lgPre = new Set(pid ? [pid] : []); lgForm = true; lgTab = 'mine';
  ctx.layer('friends', false); openLeagues();
}
export async function openLeagues(id, pane = 'table') { lgView = id || null; lgNote = ''; lgPane = pane; open('leagues'); await renderLeagues(); }
async function renderLeagues() {
  const box = clear($('lgBody'));
  if (!prof) { box.append(h('div', { class: 'bdEmpty' }, 'Make a profile to play in leagues with friends and with everybody.', h('br'), btn('CREATE PROFILE', () => { ctx.layer('leagues', false); openFriends(); }, 'chipbtn'))); return; }
  if (lgView) return renderLeagueDetail(box);
  const tabs = h('div', { class: 'lgTabs' });
  for (const [k, t] of [['mine', 'MINE'], ['friends', 'FRIENDS’'], ['world', 'WORLD'], ['system', 'GAME']]) {
    let label = t; if (k === 'mine' && lgSummary.invites + lgSummary.requests) label += ' (' + (lgSummary.invites + lgSummary.requests) + ')';
    tabs.append(btn(label, () => { lgTab = k; lgForm = false; renderLeagues(); }, 'chipbtn' + (lgTab === k ? ' on' : '')));
  }
  box.append(tabs);
  if (lgNote) box.append(h('div', { class: 'srLine good', text: lgNote }));
  const hold = h('div', { class: 'bdEmpty', text: 'Loading…' }); box.append(hold);
  if (lgTab === 'mine') {
    const r = await api('GET', '/api/dh/leagues');
    hold.remove();
    if (!r.ok) { box.append(h('div', { class: 'bdEmpty', text: r.status === 0 ? 'Leagues are not reachable right now.' : r.error })); return; }
    takeLeagues(r.data);
    return renderMine(box, r.data);
  }
  const r = await api('GET', '/api/dh/leagues/browse?tab=' + lgTab);
  hold.remove();
  if (!r.ok) { box.append(h('div', { class: 'bdEmpty', text: r.status === 0 ? 'Leagues are not reachable right now.' : r.error })); return; }
  const blurb = { friends: 'Leagues made by your friends, only your friends can see them.', world: 'Public leagues made by players. Join one, or ask the creator to let you in.', system: 'Leagues run by the game itself. Everyone can join.' }[lgTab];
  box.append(h('div', { class: 'srLine dim', text: blurb }));
  if (!r.data.leagues.length) box.append(h('div', { class: 'bdEmpty', text: lgTab === 'friends' ? 'None of your friends has an open league right now.' : 'No open leagues here right now. Start your own!' }));
  for (const l of r.data.leagues) box.append(browseRow(l));
}
function browseRow(l) {
  const who = l.kind === 'system' ? 'by the game' : 'by ' + (l.owner || 'a player');
  const act = l.myState === 'requested' ? btn('ASKED ✓', () => {}, 'chipbtn', { disabled: true }) : btn(l.mode === 'approval' && l.myState !== 'invited' ? 'ASK' : 'JOIN', async e => {
    e.stopPropagation();
    const a = await api('POST', '/api/dh/leagues/' + l.id + '/join');
    lgNote = a.ok ? (a.data.myState === 'requested' ? 'Request sent. ' + (l.owner || 'The creator') + ' will see it.' : 'You joined ' + l.name + '. ' + lvText(l.levels) + ' count, win them to score.') : a.error;
    if (a.ok && a.data.myState === 'active') { lgTab = 'mine'; lgView = l.id; }
    renderLeagues();
  }, 'chipbtn go');
  return h('div', { class: 'lgRow', onclick: () => { lgView = l.id; lgPane = 'table'; renderLeagues(); } },
    h('span', { class: 'lgTx' }, h('b', { text: l.name }), h('br'), (KIND_TXT[kindOf(l)] || '') + ' · ' + who, h('br'), lvText(l.levels) + ' · ' + l.members + '/' + l.max + ' players · ' + timeLeft(l.endsAt)), act);
}
function renderMine(box, data) {
  const list = data.leagues;
  for (const l of list.filter(x => x.state === 'invited' && x.status === 'open')) {
    box.append(h('div', { class: 'lgRow invite' }, h('span', { class: 'lgTx' }, h('b', { text: l.name }), h('br'), (l.invitedBy || 'A friend') + ' invited you · ' + lvText(l.levels) + ' · ' + timeLeft(l.endsAt)),
      btn('JOIN', async () => { const a = await api('POST', '/api/dh/leagues/' + l.id + '/join'); lgNote = a.ok ? 'You joined ' + l.name + '. ' + lvText(l.levels) + ' count.' : a.error; renderLeagues(); }, 'chipbtn go'),
      btn('✕', async () => { await api('POST', '/api/dh/leagues/' + l.id + '/decline'); renderLeagues(); }, 'chipbtn', { 'aria-label': 'Decline' })));
  }
  for (const l of list.filter(x => x.state === 'requested' && x.status === 'open')) {
    box.append(h('div', { class: 'lgRow' }, h('span', { class: 'lgTx' }, h('b', { text: l.name }), h('br'), 'Waiting for the creator to let you in'),
      btn('CANCEL', async () => { await api('POST', '/api/dh/leagues/' + l.id + '/decline'); renderLeagues(); }, 'chipbtn')));
  }
  const mine = list.filter(x => x.state === 'active');
  const live = mine.filter(x => x.status === 'open'), over = mine.filter(x => x.status !== 'open');
  if (live.length) box.append(h('h3', { text: 'PLAYING NOW' }));
  for (const l of live) box.append(mineRow(l));
  if (over.length) box.append(h('h3', { text: 'FINISHED' }));
  for (const l of over) box.append(mineRow(l));
  if (!mine.length) box.append(h('div', { class: 'bdEmpty', text: 'You are not in a league yet. Join one from FRIENDS’, WORLD or GAME, or start your own.' }));
  /* start a league */
  if (!lgForm) { box.append(btn('＋ START A LEAGUE', () => { lgForm = true; renderLeagues(); }, 'btn go')); box.append(h('div', { class: 'lgHow', text: HOW })); return; }
  renderForm(box, data.limits);
}
function mineRow(l) {
  const open = l.status === 'open';
  const sub = open ? '#' + l.rank + ' of ' + l.members + ' · ' + fmt(l.points) + ' pts · ' + timeLeft(l.endsAt) + (l.requests ? ' · ' + l.requests + ' request' + (l.requests > 1 ? 's' : '') : '')
    : (l.winner ? '🏆 ' + l.winner + ' won · ' : 'Ended · ') + 'you ' + fmt(l.points) + ' pts';
  return h('div', { class: 'lgRow' + (open ? '' : ' done'), onclick: () => { lgView = l.id; lgPane = 'table'; renderLeagues(); } },
    h('span', { class: 'lgTx' }, h('b', { text: l.name }), h('br'), (KIND_TXT[kindOf(l)] || '') + ' · ' + lvText(l.levels), h('br'), sub), h('span', { text: '›' }));
}
/* "5, 6, 10" or "1-5" -> [5, 6, 10] / [1, 2, 3, 4, 5] */
function parseLevels(text) {
  const out = new Set();
  for (const part of String(text).split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(part);
    if (!m) return null;
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || b > 300 || b < a || b - a > 9) return null;
    for (let i = a; i <= b; i++) out.add(i);
  }
  return out.size && out.size <= 10 ? [...out].sort((x, y) => x - y) : null;
}
async function renderForm(box, limits) {
  box.append(h('h3', { text: 'START A LEAGUE' }));
  const name = h('input', { type: 'text', maxlength: '20', placeholder: 'League name (3 to 20 letters)', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'League name' });
  let mode = 'friends';
  const modes = h('div', { class: 'lgModes' });
  const drawModes = () => { clear(modes); for (const [k, t, s] of [['friends', '👥 FRIENDS ONLY', 'Only your friends can see and join'], ['open', '🌍 PUBLIC', 'Anyone can see and join'], ['approval', '🌍 PUBLIC · I APPROVE', 'Anyone can ask, you decide']]) modes.append(h('button', { type: 'button', class: 'lgMode' + (mode === k ? ' on' : ''), onclick: () => { mode = k; drawModes(); } }, h('b', { text: t }), h('small', { text: s }))); };
  drawModes();
  const days = h('select', { 'aria-label': 'How many days' });
  for (const d of [1, 3, 5, 7, 10]) days.append(h('option', { value: d, selected: d === (limits.defaultDays || 3) }, d + (d === 1 ? ' day' : ' days')));
  const top = Math.max(1, Math.min(300, ctx.save.level | 0));
  const levels = h('input', { type: 'text', maxlength: '40', value: '1-5', placeholder: 'e.g. 5, 6, 10 or 1-5', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Levels that count' });
  const presets = h('div', { class: 'lgPick' });
  for (const [t, v] of [['1–5', '1-5'], ['1–10', '1-10'], ['MY NEXT 5', top + '-' + (top + 4)], ['ONE LEVEL', String(top)]]) presets.append(btn(t, () => { levels.value = v; }, 'chipbtn'));
  const pick = h('div', { class: 'lgPick' }), msg = h('div', { class: 'srLine dim' });
  box.append(name, h('div', { class: 'lgLab', text: 'Who can join' }), modes, h('div', { class: 'lgLab', text: 'How long (up to ' + limits.maxDays + ' days)' }), days,
    h('div', { class: 'lgLab', text: 'Which levels count (up to ' + limits.maxLevels + ')' }), levels, presets, h('div', { class: 'lgLab', text: 'Invite friends now (they get a notification)' }), pick, msg,
    btn('CREATE LEAGUE', async () => {
      const lv = parseLevels(levels.value);
      if (!lv) { msg.textContent = 'Type up to ' + limits.maxLevels + ' levels between 1 and 300, like 5, 6, 10 or 1-5.'; return; }
      const pids = [...pick.querySelectorAll('input:checked')].map(i => i.value);
      const c = await api('POST', '/api/dh/leagues', { name: name.value.trim(), mode, days: +days.value, levels: lv, friends: pids });
      if (!c.ok) { msg.textContent = c.error; return; }
      lgForm = false; lgPre = new Set(); lgView = c.data.id; lgPane = 'table';
      lgNote = 'League created.' + (pids.length ? ' Your friends were invited.' : '') + (mode === 'friends' ? ' Your friends can also find it under FRIENDS’.' : ' Everyone can find it under WORLD.');
      renderLeagues();
    }, 'btn go'), btn('CANCEL', () => { lgForm = false; lgPre = new Set(); renderLeagues(); }, 'btn ghost'));
  /* everybody I can invite: my friends, and people I have a friend request open with (they can join the league while they decide) */
  const [fr, rq] = await Promise.all([api('GET', '/api/dh/friends'), api('GET', '/api/dh/friends/requests')]);
  const friends = fr.ok ? fr.data.friends : [], seen = new Set(friends.map(f => f.pid));
  const waiting = rq.ok ? [...rq.data.incoming, ...rq.data.outgoing].filter(q => !seen.has(q.pid) && seen.add(q.pid)) : [];
  const chip = (p, note) => h('label', {}, h('input', { type: 'checkbox', value: p.pid, checked: lgPre.has(p.pid) }), avatar(p.name), p.name, note ? h('small', { text: note }) : null);
  for (const f of friends) pick.append(chip(f));
  for (const q of waiting) pick.append(chip(q, 'request open'));
  if (!friends.length && !waiting.length) {
    pick.append(h('small', { class: 'dim', text: 'Nobody to invite yet. Add friends first, or make a public league and let people find it.' }));
    pick.append(btn('🔎 FIND FRIENDS', () => { ctx.layer('leagues', false); openFriends(); }, 'chipbtn'));
  } else if (!friends.length) pick.append(h('small', { class: 'dim', text: 'These people have not answered your friend request yet.' }));
}

async function renderLeagueDetail(box) {
  box.append(h('div', { class: 'bdEmpty', text: 'Loading…' }));
  const r = await api('GET', '/api/dh/leagues/' + lgView);
  clear(box);
  if (!r.ok) { lgView = null; lgNote = r.status === 404 ? 'That league is gone.' : r.error; return renderLeagues(); }
  const d = r.data, openL = d.status === 'open', me = d.members.find(m => m.me), mine = d.myState === 'active';
  box.append(h('div', { class: 'row2' }, btn('‹ ALL LEAGUES', () => { lgView = null; renderLeagues(); }, 'chipbtn')), h('h3', { text: '🏁 ' + d.name + (openL ? '' : ' · FINISHED') }));
  box.append(h('div', { class: 'srLine dim', text: (KIND_TXT[kindOf(d)] || '') + (d.owner ? ' · by ' + d.owner : '') + ' · ' + lvText(d.levels) + ' · ' + (openL ? timeLeft(d.endsAt) : (END_TXT[d.endReason] || 'Ended')) }));
  if (lgNote) box.append(h('div', { class: 'srLine good', text: lgNote }));
  if (!openL && d.winners.length) box.append(h('div', { class: 'srLine good congrats' }, '🏆 Congratulations ' + d.winners.join(' & ') + (d.winners.length > 1 ? '! They share the win.' : '! Winner of ' + d.name + '.')));
  else if (!openL) box.append(h('div', { class: 'srLine dim', text: 'Nobody scored in this league.' }));
  /* join, ask, answer an invitation */
  if (openL && !mine) {
    if (d.myState === 'requested') box.append(h('div', { class: 'srLine dim', text: 'You asked to join. Waiting for ' + (d.owner || 'the creator') + '.' }), btn('TAKE BACK MY REQUEST', async () => { await api('POST', '/api/dh/leagues/' + d.id + '/decline'); renderLeagues(); }, 'btn ghost'));
    else box.append(btn(d.myState === 'invited' ? 'ACCEPT THE INVITATION' : d.mode === 'approval' && d.kind !== 'system' ? 'ASK TO JOIN' : 'JOIN THIS LEAGUE', async () => {
      const a = await api('POST', '/api/dh/leagues/' + d.id + '/join'); lgNote = a.ok ? (a.data.myState === 'requested' ? 'Request sent. The creator will see it.' : 'You joined. Win the league levels to score!') : a.error; renderLeagues();
    }, 'btn go'));
  }
  /* play the league's levels */
  if (openL && mine && d.levels.length) {
    box.append(h('div', { class: 'lgLab', text: 'PLAY A LEAGUE LEVEL' }));
    const row = h('div', { class: 'lgPick' });
    for (const n of d.levels) {
      const done = me && me.byLevel[n] != null, locked = n > ctx.save.level;
      row.append(btn(locked ? '🔒 ' + n : (done ? '✓ ' : '▶ ') + n, () => { ctx.layer('leagues', false); ctx.playLevel(n); }, 'chipbtn' + (done ? '' : ' go'), { disabled: locked, title: locked ? 'Reach level ' + n + ' first' : 'Play level ' + n }));
    }
    box.append(row);
    if (d.levels.some(n => n > ctx.save.level)) box.append(h('div', { class: 'srLine dim', text: '🔒 levels unlock as you win. Win level ' + ctx.save.level + ' to go on.' }));
  }
  /* views */
  const views = h('div', { class: 'lgTabs' });
  for (const [k, t] of [['table', 'STANDINGS'], ['results', 'RESULTS'], ['activity', 'ACTIVITY']]) views.append(btn(t, () => { lgPane = k; renderLeagues(); }, 'chipbtn' + (lgPane === k ? ' on' : '')));
  box.append(views);
  if (lgPane === 'results') paneResults(box, d); else if (lgPane === 'activity') paneActivity(box, d); else paneTable(box, d, openL);
  /* owner: requests and invitations */
  if (openL && d.isOwner && d.requests.length) {
    box.append(h('h3', { text: 'REQUESTS TO JOIN' }));
    for (const q of d.requests) box.append(h('div', { class: 'frRow' }, h('span', { class: 'frName' }, h('b', { text: q.name }), ' wants to join'),
      btn('✓ LET IN', async () => { const a = await api('POST', '/api/dh/leagues/' + d.id + '/requests/' + q.pid, { approve: true }); lgNote = a.ok ? q.name + ' is in!' : a.error; renderLeagues(); }, 'chipbtn go'),
      btn('✕', async () => { await api('POST', '/api/dh/leagues/' + d.id + '/requests/' + q.pid, { approve: false }); renderLeagues(); }, 'chipbtn', { 'aria-label': 'Refuse' })));
  }
  if (d.invited.length) box.append(h('div', { class: 'srLine dim', text: 'Invited, not joined yet: ' + d.invited.map(m => m.name).join(', ') }));
  if (!openL) {
    if (mine || d.myState) box.append(btn('REMOVE FROM MY LIST', async () => { await api('POST', '/api/dh/leagues/' + d.id + '/leave'); lgView = null; renderLeagues(); }, 'btn ghost'));
    return;
  }
  if (d.isOwner) await inviteList(box, d);
  if (mine && d.kind !== 'system') {   // ending a league early: every member has to agree
    box.append(h('h3', { text: 'END IT EARLY' }),
      h('div', { class: 'srLine dim', text: d.endAgreed + ' of ' + d.endOf + ' members agreed to end it. It also ends by itself when the time is up or everyone has finished every level.' }),
      d.myEndOk ? btn('TAKE MY REQUEST BACK', async () => { const e = await api('POST', '/api/dh/leagues/' + d.id + '/end', { agree: false }); lgNote = e.ok ? '' : e.error; renderLeagues(); }, 'btn ghost')
        : btn('I AGREE TO END THE LEAGUE', async () => { const e = await api('POST', '/api/dh/leagues/' + d.id + '/end', { agree: true }); lgNote = e.ok ? (e.data.status === 'closed' ? 'The league has ended. Congratulations to the winner!' : 'Asked. Waiting for the others.') : e.error; renderLeagues(); }, 'btn alt'));
  }
  if (mine) {
    let armed = false;
    box.append(btn('LEAVE THE LEAGUE', async e => { if (!armed) { armed = true; e.target.textContent = 'TAP AGAIN TO LEAVE'; return; } await api('POST', '/api/dh/leagues/' + d.id + '/leave'); lgView = null; lgNote = 'You left ' + d.name + '.'; renderLeagues(); }, 'btn ghost danger'));
  }
  box.append(h('div', { class: 'lgHow', text: HOW }));
}
function paneTable(box, d, openL) {
  const total = d.levels.length;
  if (!d.members.length) box.append(h('div', { class: 'bdEmpty', text: 'Nobody has joined yet.' }));
  for (const m of d.members) {
    const done = Object.keys(m.byLevel).filter(k => !total || d.levels.includes(+k)).length;
    box.append(h('div', { class: 'bdRow' + (m.me ? ' me' : '') + (m.rank <= 3 ? ' top' + m.rank : '') },
      h('span', { class: 'bdRank', text: m.rank <= 3 ? ['🥇', '🥈', '🥉'][m.rank - 1] : '#' + m.rank }),
      h('span', { class: 'bdName', text: m.name + (m.me ? ' (you)' : '') + (openL && m.endOk ? ' ✓' : '') }),
      h('span', { class: 'bdSc', text: fmt(m.points) }), h('small', { class: 'bdLv', text: done + (total ? '/' + total : '') + ' LV' })));
  }
  if (d.memberCount > d.members.length) box.append(h('div', { class: 'srLine dim', text: 'Showing the top ' + d.members.length + ' of ' + d.memberCount + ' players.' }));
}
/* who scored what on which level */
function paneResults(box, d) {
  const lv = d.levels.length ? d.levels : [...new Set(d.members.flatMap(m => Object.keys(m.byLevel).map(Number)))].sort((a, b) => a - b);
  if (!lv.length) { box.append(h('div', { class: 'bdEmpty', text: 'No results yet. They appear here as players finish levels.' })); return; }
  const t = h('table', { class: 'lgGrid' }), head = h('tr', {}, h('th', { text: 'Player' }));
  for (const n of lv) head.append(h('th', { text: 'LV ' + n }));
  head.append(h('th', { text: 'Total' })); t.append(head);
  for (const m of d.members) {
    const tr = h('tr', { class: m.me ? 'me' : '' }, h('td', { class: 'nm', text: m.name + (m.me ? ' (you)' : '') }));
    for (const n of lv) tr.append(h('td', { class: m.byLevel[n] != null ? '' : 'none', text: m.byLevel[n] != null ? fmt(m.byLevel[n]) : '–' }));
    tr.append(h('td', { class: 'tot', text: fmt(m.points) })); t.append(tr);
  }
  box.append(h('div', { class: 'lgScroll' }, t), h('div', { class: 'srLine dim', text: 'League points of each player’s best win on each level. – means not played yet.' }));
}
/* every counted win, newest first, with how its points add up */
function paneActivity(box, d) {
  if (!d.events.length) { box.append(h('div', { class: 'bdEmpty', text: 'No wins counted yet.' })); return; }
  for (const e of d.events) {
    const x = e.detail || {};
    box.append(h('div', { class: 'lgEvt' + (e.me ? ' me' : '') },
      h('div', {}, h('b', { text: e.name + (e.me ? ' (you)' : '' ) }), ' · level ' + e.level + ' · ', h('b', { text: fmt(e.points) + ' pts' }), e.best ? ' ⭐ best' : ' · not a new best'),
      h('small', { class: 'dim', text: 'collected ' + fmt(x.collected || 0) + ' + runners ' + fmt(x.runners || 0) + ' (' + (x.crowd || 0) + ' alive) + weapons ' + fmt(x.weapons || 0) + (x.speedPct ? ' · speed +' + x.speedPct + '%' : '') + ' · ' + ago(e.at) })));
  }
}
async function inviteList(box, d) {
  const [fr, rq] = await Promise.all([api('GET', '/api/dh/friends'), api('GET', '/api/dh/friends/requests')]);
  const inLeague = new Set([...d.members.map(m => m.pid), ...d.invited.map(m => m.pid)]);
  const have = new Set(fr.ok ? fr.data.friends.map(f => f.pid) : []);
  const free = [...(fr.ok ? fr.data.friends : []), ...(rq.ok ? [...rq.data.incoming, ...rq.data.outgoing].filter(q => !have.has(q.pid) && have.add(q.pid)) : [])].filter(f => !inLeague.has(f.pid));
  if (!free.length || d.memberCount >= d.maxMembers) return;
  box.append(h('h3', { text: 'INVITE A FRIEND' }));
  const msg = h('div', { class: 'srLine dim' });
  for (const f of free) box.append(h('div', { class: 'frRow' }, avatar(f.name), h('span', { class: 'frName' }, h('b', { text: f.name }), fr.ok && fr.data.friends.some(x => x.pid === f.pid) ? null : h('small', { text: 'friend request open' })),
    btn('INVITE', async () => { const i = await api('POST', '/api/dh/leagues/' + d.id + '/invite', { pid: f.pid }); if (i.ok) { lgNote = f.name + ' was invited and will be notified.'; renderLeagues(); } else msg.textContent = i.error; }, 'chipbtn go')));
  box.append(msg);
}
/* after a win: what the run earned in each league */
function leagueResult(box, d) {
  const lg = d.leagueScore;
  if (lg) box.append(h('div', { class: 'srLine dim', text: '🏁 League points for this win: collected ' + fmt(lg.collected) + ' + runners ' + fmt(lg.runners) + ' + weapons ' + fmt(lg.weapons) + (lg.speedPct ? ' · speed +' + lg.speedPct + '%' : '') + ' = ' + fmt(lg.total) }));
  for (const l of d.leagues) {
    box.append(h('div', { class: 'srLine' }, h('b', { text: '🏁 ' + l.name }), (l.newBest ? ' · +' + fmt(l.gained) + ' pts' : ' · no better than your best on level ' + l.level) + ' · #' + l.rank + ' of ' + l.of + ' (' + fmt(l.points) + ')'));
    if (l.done) box.append(h('div', { class: 'srLine good congrats' }, '🎉 Everyone has finished every level! ' + (l.winner ? '🏆 Congratulations ' + l.winner + '!' : '')));
    box.append(h('div', { class: 'row2' }, btn('RESULTS', () => openLeagues(l.id, 'results'), 'chipbtn'), btn('STANDINGS', () => openLeagues(l.id), 'chipbtn')));
  }
}

/* ---- profile: create, rename, back up, delete ---- */
function randomName() { const a = ['Swift', 'Brave', 'Iron', 'Night', 'Storm', 'Fire', 'Lucky', 'Bold'], b = ['Hunter', 'Runner', 'Falcon', 'Wolf', 'Tiger', 'Ranger', 'Comet', 'Blade']; return a[Math.random() * a.length | 0] + b[Math.random() * b.length | 0] + (10 + Math.random() * 90 | 0); }
function renderSignup(box) {
  /* the age question comes first, once (dh-age.js). Under 13: no online profile. 13 to 17: a profile without public leagues. */
  if (!Age.band()) { box.append(h('p', { class: 'dim', text: 'One quick question first…' })); Age.ensure(() => { if (!prof) renderFriends(true); }); return; }
  if (Age.band() === 'u13') {
    box.append(h('h3', { text: 'ONLINE PLAY IS FOR AGES 13 AND UP' }), h('p', { class: 'dim', text: 'Leaderboards, friends and leagues need a profile, which is for players 13 and older. Everything else in the game works for you, offline, as usual.' }));
    return;
  }
  const name = h('input', { type: 'text', maxlength: '14', value: randomName(), autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Hunter name' });
  const agree = h('input', { type: 'checkbox', id: 'agreeBox' });
  const msg = h('div', { class: 'srLine dim' });
  box.append(...[h('h3', { text: 'CREATE YOUR HUNTER PROFILE' }),
    h('p', { class: 'dim', text: 'Compete on the leaderboard, add friends and send challenges. No e-mail or password: just a nickname. Do not use your real name.' }),
    inviteCode ? h('div', { class: 'srLine good', text: 'You were invited with the code ' + inviteCode.slice(0, 3) + '-' + inviteCode.slice(3) + '. Make a profile, then add your friend.' }) : null,
    Age.band() === 'teen' ? h('p', { class: 'dim', text: 'Because you are under 18, public leagues are switched off for you. You can still play friends and your own friends-only leagues.' }) : null,
    h('label', { class: 'frLabel' }, 'Hunter name (3 to 14 letters or numbers)'), name,
    h('label', { class: 'agree' }, agree, h('span', {}, 'I am 13 or older and I agree to the ', h('a', { href: 'devilhunters-legal.html#privacy', target: '_blank', rel: 'noopener' }, 'Privacy Policy & Terms'), '.')),
    msg,
    btn('CREATE PROFILE', async () => {
      if (!agree.checked) { msg.textContent = 'Please tick the box to continue.'; return; }
      msg.textContent = 'Creating…';
      const r = await api('POST', '/api/dh/players', { name: name.value.trim(), agree: true, age: Age.band() }, false);
      if (!r.ok) { msg.textContent = r.error; return; }
      saveProfile({ token: r.data.token, pid: r.data.pid, name: r.data.name, friendCode: r.data.friendCode });
      notice = 'Welcome, ' + r.data.name + '!'; if (inviteCode) { addMode = 'code'; notice += ' Now add your friend below.'; }
      pushProgress(true); await syncMe(); renderFriends(true);
    }, 'btn go')].filter(Boolean));   // append(null) would write the word "null" into the page
}
function openProfile() { renderProfile(); open('profile'); }
function renderProfile() {
  const box = clear($('pfBody'));
  if (!prof) { box.append(h('p', { class: 'dim', text: 'No profile on this device.' })); return; }
  const name = h('input', { type: 'text', maxlength: '14', value: prof.name, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Hunter name' });
  const msg = h('div', { class: 'srLine dim' });
  box.append(h('label', { class: 'frLabel', text: 'Hunter name' }), name,
    btn('SAVE NAME', async () => {
      const r = await api('PATCH', '/api/dh/me', { name: name.value.trim() });
      if (r.ok) { saveProfile({ ...prof, name: r.data.name }); msg.textContent = 'Name saved.'; } else msg.textContent = r.error;
    }, 'btn alt'), msg,
    h('label', { class: 'frLabel', text: 'Friend code' }), h('div', { class: 'pfVal', text: prof.friendCode }));
  /* the backup code is the secret that signs this device in: shown only when asked for */
  const secret = h('div', { class: 'pfVal hide' });
  box.append(h('label', { class: 'frLabel', text: 'Backup code (to use your profile on another device)' }), secret,
    btn('SHOW BACKUP CODE', e => { secret.textContent = prof.token; secret.classList.toggle('hide'); e.target.textContent = secret.classList.contains('hide') ? 'SHOW BACKUP CODE' : 'HIDE'; }, 'btn ghost'),
    h('small', { class: 'dim', text: 'Keep it private: anyone with it can play as you. It also brings back your level, coins and upgrades if you reinstall the game.' }));
  const restore = h('input', { type: 'text', placeholder: 'Paste a backup code', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Backup code' });
  const rmsg = h('div', { class: 'srLine dim' });
  box.append(h('label', { class: 'frLabel', text: 'Use a profile from another device' }), restore,
    btn('RESTORE', async () => {
      const t = restore.value.trim(); if (!/^[A-Za-z0-9_-]{30,64}$/.test(t)) { rmsg.textContent = 'That is not a backup code.'; return; }
      const old = prof; saveProfile({ token: t, pid: '', name: '', friendCode: '' });
      const r = await api('GET', '/api/dh/me');
      if (!r.ok) { saveProfile(old); rmsg.textContent = r.status === 401 ? 'No profile belongs to that code.' : r.error; return; }
      saveProfile({ token: t, pid: r.data.pid, name: r.data.name, friendCode: r.data.friendCode }); await syncMe();
      const back = await adoptProgress();
      renderProfile(); if (back) ctx.toast(back);
    }, 'btn ghost'), rmsg);
  /* blocked players: hidden from each other everywhere; unblock here */
  const blockBox = h('div', { class: 'srLine dim', text: 'Loading…' });
  box.append(h('h3', { text: 'BLOCKED PLAYERS' }), blockBox);
  api('GET', '/api/dh/blocks').then(r => {
    clear(blockBox);
    if (!r.ok) { blockBox.textContent = r.error; return; }
    if (!r.data.blocked.length) { blockBox.textContent = 'You have not blocked anybody. Tap a name on the leaderboard to report or block it.'; return; }
    for (const b of r.data.blocked) {
      const row = h('div', { class: 'frRow' }, avatar(b.name), h('span', { class: 'frName' }, h('b', { text: b.name })));
      row.append(btn('UNBLOCK', async () => { const u = await api('DELETE', '/api/dh/blocks/' + encodeURIComponent(b.pid)); if (u.ok) row.remove(); }, 'chipbtn'));
      blockBox.append(row);
    }
  });
  /* deleting needs two taps; everything about the player is removed from the server */
  const del = h('div', { class: 'srLine dim' });
  let armed = false;
  box.append(h('h3', { text: 'YOUR DATA' }), h('small', { class: 'dim', text: 'Deleting removes your profile, scores, friends and challenges from our server for good. The game on this device keeps working.' }),
    btn('DELETE MY ONLINE DATA', async e => {
      if (!armed) { armed = true; e.target.textContent = 'TAP AGAIN TO DELETE FOR GOOD'; return; }
      const r = await api('DELETE', '/api/dh/me');
      if (r.ok || r.status === 401) { saveProfile(null); me = null; incoming = []; notice = ''; refreshBadges(); ctx.layer('profile', false); renderFriends(); } else del.textContent = r.error;
    }, 'btn ghost danger'), del,
    h('div', { class: 'links' }, h('a', { href: 'devilhunters-legal.html#privacy', target: '_blank', rel: 'noopener', text: 'Privacy Policy & Terms' })));
}

/* ---------- start ---------- */
export function init(context) {
  ctx = context;
  const s = ctx.save;
  if (!s.stats) { s.stats = cleanStats({}); s.stats.maxLevel = Math.max(0, (s.level | 0) - 1); }
  s.stats = cleanStats(s.stats);
  if (!s.ach || typeof s.ach !== 'object') s.ach = {};
  prof = loadProfile();
  /* a share link: crowd-rush.html?friend=K7M-2QX */
  try {
    const q = new URLSearchParams(location.search).get('friend');
    const c = q ? q.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
    if (/^[2-9A-HJKMNP-Z]{6}$/.test(c)) { inviteCode = c; history.replaceState(null, '', location.pathname + location.search.replace(/[?&]friend=[^&]*/i, '').replace(/^&/, '?') + location.hash); }
  } catch (e) { /* ignore */ }
  /* a player who already reached some levels has earned the matching awards: reward them quietly, once */
  toastAll(grant());
  const wire = (id, fn) => { const e = $(id); if (e) e.addEventListener('click', fn); };
  wire('boardBtn', openBoard); wire('awardsBtn', openAwards); wire('friendsBtn', () => openFriends());
  wire('lgClose', () => close('leagues')); wire('bdClose', () => close('board')); wire('awClose', () => close('awards')); wire('frClose', () => close('friends')); wire('pfClose', () => close('profile'));
  for (const b of document.querySelectorAll('#bdTabs button')) b.addEventListener('click', () => { ctx.click(); board.scope = b.dataset.s; $('bdLv').textContent = ctx.getLevel(); loadBoard(); });
  for (const b of document.querySelectorAll('#bdWho button')) b.addEventListener('click', () => { ctx.click(); board.friends = b.dataset.f === '1'; loadBoard(); });
  refreshBadges();
  if (prof) syncMe();
}

/** After the home screen shows: a share link opens the Friends panel on "use a code" with the code filled in (or the sign-up first). */
export function showInvite() {
  if (!inviteCode || !ctx) return;
  if (prof) addMode = 'code';
  openFriends();
}
