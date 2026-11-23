// ============================================================
// VIRUS!
//
// Online version of the Virus! card game, built the same way as UNO Mentiroso:
// plain HTML/CSS/JS + Firebase (anonymous auth, Firestore for the game state,
// Realtime Database for presence, voice-chat signalling and now-playing).
//
// It reuses the unomentiroso Firebase project. That project's security rules only
// allow the 'rooms' collection, so Virus rooms live there too, tagged with
// game: 'virus' (GAME_TAG). Joining checks the tag, so a UNO code never opens here.
// ============================================================

const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyDD88huoZNmnG8HKPb0aYYFUl5L_-tjVzQ",
  authDomain:        "unomentiroso-b5742.firebaseapp.com",
  projectId:         "unomentiroso-b5742",
  storageBucket:     "unomentiroso-b5742.firebasestorage.app",
  messagingSenderId: "771588309649",
  appId:             "1:771588309649:web:f2e1f4450a2975f1d7f530"
};

// Firestore collection that holds the rooms (shared with UNO Mentiroso)
const ROOMS    = 'rooms';
const GAME_TAG = 'virus';

// True when a room document belongs to this game
function isVirusRoom(data) {
  return data?.game === GAME_TAG;
}

// ============================================================
// CONSTANTS
// ============================================================

const COLORS      = ['red', 'blue', 'green', 'yellow'];
const BODY_ORDER  = ['red', 'blue', 'green', 'yellow', 'multi']; // order organs are drawn in a body
const MAX_PLAYERS = 6;
const HAND_SIZE   = 3;
const ORGANS_TO_WIN = 4;

// Ways to win, picked by the host in the lobby (stored as winMode on the room).
// The words come from i18n.js (mode.<key>.name / unit / goal / desc) so they follow the
// chosen language; the getters below keep every old `WIN_MODES[m].name` call working.
function winModeDef(key, icon, extra = {}) {
  return {
    icon, ...extra,
    get name() { return t(`mode.${key}.name`); },
    get unit() { return t(`mode.${key}.unit`); },
    get goal() { return t(`mode.${key}.goal`); },
    get desc() { return t(`mode.${key}.desc`); }
  };
}
const WIN_MODES = {
  healthy:    winModeDef('healthy', '❤️'),
  vaccinated: winModeDef('vaccinated', '💉'),
  // Max 4 players: with 5–6 the organs end up locked on immune bodies and nobody can finish
  immune:     winModeDef('immune', '🔒', { maxPlayers: 4 })
};

// Most players a room can start (or be joined mid-game) with in its win mode
function maxPlayersFor(state) {
  return WIN_MODES[winMode(state)].maxPlayers || MAX_PLAYERS;
}

// Names in the chosen language (i18n.js): COLOR_NAME.red → t('color.red') etc.
const namesFrom = (prefix, keys) => Object.defineProperties({}, Object.fromEntries(
  keys.map(k => [k, { enumerable: true, get: () => t(`${prefix}.${k}`) }])
));
const COLOR_NAME = namesFrom('color', ['red', 'blue', 'green', 'yellow', 'multi']);
const ORGAN_NAME = namesFrom('organ', ['red', 'blue', 'green', 'yellow', 'multi']);
const TYPE_LABEL = namesFrom('type',  ['organ', 'virus', 'medicine', 'treatment']);
const COLOR_HEX  = { red:'#E53935', blue:'#1E88E5', green:'#43A047', yellow:'#F9B800' };

// Treatment cards: how many of each are in the deck and what they do
// (name / desc come from i18n.js: treat.<kind> and zoom.<kind>)
const treatDef = (kind, icon, count) => ({
  icon, count,
  get name() { return t(`treat.${kind}`); },
  get desc() { return t(`zoom.${kind}`); }
});
const TREATMENTS = {
  transplant: treatDef('transplant', '🔄', 3),
  thief:      treatDef('thief',      '🦹', 3),
  contagion:  treatDef('contagion',  '🤧', 2),
  glove:      treatDef('glove',      '🧤', 1),
  error:      treatDef('error',      '🔀', 1)
};

// Declared here (not in the Spotify section below) because handleSpotifyCallback()
// is called from init() before the Spotify section is reached, and const is not hoisted.
// NOTE: this redirect URI must also be added to the Spotify app's dashboard.
const SPOTIFY_CLIENT_ID    = '3b539ada3a4b43f48efdb4a790ced26c';
const SPOTIFY_REDIRECT_URI = 'https://erwindank.github.io/virusgame/';
const SPOTIFY_SCOPES       = 'user-read-currently-playing user-read-playback-state';

// ============================================================
// CARD ART — small inline SVGs (48×48 viewBox)
// ============================================================

const ORGAN_PATHS = {
  // Heart
  red:    '<path d="M24 41s-17-10.5-17-22a9 9 0 0 1 17-4.2A9 9 0 0 1 41 19c0 11.5-17 22-17 22z"/>',
  // Brain: two lobes
  blue:   '<path d="M19 7a7 7 0 0 0-7 6.2A7 7 0 0 0 7.5 25 7 7 0 0 0 12 37a6.5 6.5 0 0 0 10 3.5V9.6A5 5 0 0 0 19 7zm10 0a5 5 0 0 0-3 2.6v30.9A6.5 6.5 0 0 0 36 37a7 7 0 0 0 4.5-12A7 7 0 0 0 36 13.2 7 7 0 0 0 29 7z"/>',
  // Stomach: tube on top, bean-shaped bag
  green:  '<path d="M17 3h6v8c10 0 19 7 19 17 0 9-7 16-16 16-5 0-8-3-11-5H5v-6h9c-2-3-3-6-3-9 0-7 3-11 6-13z"/>',
  // Bone, drawn diagonally
  yellow: '<g transform="rotate(-45 24 24)"><rect x="11" y="20" width="26" height="8" rx="3"/><circle cx="11" cy="19" r="5.5"/><circle cx="11" cy="29" r="5.5"/><circle cx="37" cy="19" r="5.5"/><circle cx="37" cy="29" r="5.5"/></g>'
};

// Virus: round body with 8 knobbed spikes and a little face
const VIRUS_PATH = (() => {
  let s = '';
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + Math.PI / 8;
    const x1 = (24 + Math.cos(a) * 11).toFixed(1), y1 = (24 + Math.sin(a) * 11).toFixed(1);
    const x2 = (24 + Math.cos(a) * 19).toFixed(1), y2 = (24 + Math.sin(a) * 19).toFixed(1);
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke-width="3.2" stroke-linecap="round"/><circle cx="${x2}" cy="${y2}" r="3.4" stroke="none"/>`;
  }
  return s + '<circle cx="24" cy="24" r="12.5" stroke="none"/>'
           + '<circle cx="19.5" cy="22" r="2.6" fill="#fff" stroke="none"/><circle cx="28.5" cy="22" r="2.6" fill="#fff" stroke="none"/>'
           + '<circle cx="20" cy="22.6" r="1.2" fill="#111" stroke="none"/><circle cx="29" cy="22.6" r="1.2" fill="#111" stroke="none"/>'
           + '<path d="M19 30q5-4 10 0" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
})();

// Medicine: a capsule, one half filled
const MEDICINE_PATH = '<g transform="rotate(-45 24 24)"><rect x="6" y="16" width="36" height="16" rx="8" fill="none" stroke-width="3.4"/><path d="M24 16h10a8 8 0 0 1 0 16H24z" stroke="none"/><path d="M12 21.5h6" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".7"/></g>';

// ============================================================
// FIREBASE INIT
// ============================================================

firebase.initializeApp(FIREBASE_CONFIG);
const auth = firebase.auth();
const db   = firebase.firestore();
const rtdb = firebase.database();

let localUid  = null;
let localName = null;
let currentRoomId = null;
let selectedEmoji = '';
let _emojiPicker  = null;
let roomUnsub     = null;
let roomState     = null;

// Presence state
let presenceRef    = null;
let rtdbRoomRef    = null;
const disconnectTimers = {};

// Re-establish RTDB presence when the tab becomes visible again (mobile bg/fg)
function refreshPresence() {
  if (presenceRef && localUid) {
    presenceRef.set({ name: localName, t: firebase.database.ServerValue.TIMESTAMP });
    presenceRef.onDisconnect().remove();
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshPresence();
});
window.addEventListener('focus', refreshPresence);
// iOS/Android page lifecycle freeze/resume
window.addEventListener('resume', refreshPresence);

// AI state
let aiThinking = false;

// Chat state
let chatOpen = false;
let chatUnreadCount = 0;
const seenMessageIds = new Set();

// Notification state
let notifEnabled = localStorage.getItem('notifEnabled') === 'true';
let prevNotifState = null;
let notifAudioCtx = null;

function ensureNotifAudioCtx() {
  if (notifAudioCtx) return;
  try { notifAudioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) {}
}
document.addEventListener('click', ensureNotifAudioCtx, { once: true });

// Music state
const _savedMusicPref = localStorage.getItem('musicEnabled');
let musicEnabled = _savedMusicPref === null ? null : _savedMusicPref === 'true';
let musicMasterGain = null;
let musicPlaying = false;
let musicLoopTimer = null;

// ============================================================
// INIT — sign in anonymously, restore session
// ============================================================

async function init() {
  await handleSpotifyCallback();

  try {
    await auth.signInAnonymously();
    localUid = auth.currentUser.uid;
  } catch (e) {
    console.error('Auth failed:', e);
  }

  const savedRoom  = sessionStorage.getItem('roomId');
  const savedName  = sessionStorage.getItem('playerName');
  const savedEmoji = sessionStorage.getItem('playerEmoji');
  if (savedEmoji) {
    selectedEmoji = savedEmoji;
    const btn = document.getElementById('emoji-trigger-btn');
    if (btn) {
      btn.querySelector('.emoji-face').textContent = savedEmoji;
      btn.classList.add('has-emoji');
    }
  }
  if (savedRoom && savedName && localUid) {
    localName = savedName;
    await tryRejoin(savedRoom);
  }

  if (musicEnabled === true) {
    document.addEventListener('click', function startMusicOnInteraction() {
      ensureNotifAudioCtx();
      if (!musicPlaying) startMusic();
    }, { once: true });
  }
  // Look 4: the music question no longer covers the start page on load —
  // it shows as a small bar when the first game starts (maybeAskMusic, from showScreen)

  // Invite links (?sala=CODE) — extras.js
  if (typeof handleInviteParam === 'function') handleInviteParam();
}

init();
updateNotifButton();
updateMusicButton();

// ============================================================
// HELPERS
// ============================================================

function esc(s) {
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function stripLeadingEmoji(s) {
  return s.replace(/^\p{Emoji_Presentation}\s*/u, '').trim();
}

// Brighter versions of the card colours so they read well on the dark log
const LOG_COLOR_HEX = { red:'#ff6b6b', blue:'#64b5ff', green:'#6ee07a', yellow:'#ffd54a' };

function rainbowHTML(text) {
  const colors = [LOG_COLOR_HEX.red, LOG_COLOR_HEX.yellow, LOG_COLOR_HEX.green, LOG_COLOR_HEX.blue];
  return text.split('').map((ch, i) =>
    `<span style="color:${colors[i % 4]};font-weight:700">${ch}</span>`
  ).join('');
}

// Colours organ names in their own colour and the multicolour organ as a rainbow.
// Knows the names in both languages (old games' log lines are Spanish text).
function colorizeLog(msg) {
  let s = esc(msg);
  const multi = [...new Set([I18N.es['organ.multi'], I18N.en['organ.multi']])];
  s = s.replace(new RegExp(multi.join('|'), 'g'), m => rainbowHTML(m));
  const byName = {};
  for (const c of COLORS) for (const lang of ['es', 'en']) byName[I18N[lang]['organ.' + c]] = c;
  // whole words only (letters with accents count as letters)
  s = s.replace(new RegExp(`(?<!\\p{L})(${Object.keys(byName).join('|')})(?!\\p{L})`, 'gu'),
    name => `<span style="color:${LOG_COLOR_HEX[byName[name]]};font-weight:700">${name}</span>`);
  return s;
}

// ---- Log entries (Y6) ----
// New log lines are stored as { k: 'log.infect', p: { a: 'Ana', r: {c:'red', n:'Bob'} } }
// and turned into text in each player's own language when shown. Older games
// stored plain Spanish strings; those are shown as they are.
const L = (k, p = {}) => ({ k, p });

// An organ reference { c: colour, n: owner name, or null for the player's own organ}
function refText(r, withDe = false) {
  if (!r) return '?';
  const o = ORGAN_NAME[r.c] || '?';
  if (LANG === 'en') return r.n ? `${r.n}'s ${o}` : `their ${o}`;
  if (withDe) return r.n ? `del ${o} de ${r.n}` : `de su ${o}`;
  return r.n ? `el ${o} de ${r.n}` : `su ${o}`;
}

function logText(entry) {
  if (!entry) return '';
  if (typeof entry === 'string') return entry;
  const p = { ...(entry.p || {}) };
  if (p.r)  { p.rde = refText(p.r, true); p.r = refText(p.r); }
  if (p.r2) p.r2 = refText(p.r2);
  if (p.o)  p.o = ORGAN_NAME[p.o] || p.o;
  if (p.m)  { p.goal = WIN_MODES[p.m]?.goal; p.mname = WIN_MODES[p.m]?.name; p.micon = WIN_MODES[p.m]?.icon; }
  if (Array.isArray(p.v)) p.v = p.v.length ? p.v.join(', ') : t('log.nobody');
  return t(entry.k, p);
}

// Colour class of a log line: attacks red, healing green, swaps purple, wins gold
function logClass(entry) {
  const k = typeof entry === 'string' ? '' : entry?.k || '';
  const msg = typeof entry === 'string' ? entry : '';
  if (/^log\.(infect|destroy|killVaccine|contagion)$/.test(k) || /extirpó|infectó|destruyó la vacuna|Contagio/.test(msg)) return ' log-attack';
  if (/^log\.(cure|vaccinate|immunize)$/.test(k) || /curó|vacunó|inmunizó/.test(msg)) return ' log-heal';
  if (/^log\.(steal|transplant|error|glove)$/.test(k) || /robó|trasplante|Error médico|Guante/.test(msg)) return ' log-swap';
  if (/^log\.(win|voteEnd|lastPlayer)$/.test(k) || /gana/.test(msg)) return ' log-win';
  return '';
}

function genRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function addLog(log, msg) {
  if (!msg) return log || [];
  return [...(log || []), msg].slice(-20);
}

function isMyTurn(state) {
  if (!state?.players?.length) return false;
  return state.players[state.currentPlayerIndex]?.id === localUid;
}

function nextPlayerIndex(state) {
  const n = state.players.length;
  return (state.currentPlayerIndex + 1) % n;
}

function showScreen(id) {
  if (id !== 'game') {
    if (chatOpen) {
      chatOpen = false;
      document.getElementById('chat-panel')?.classList.add('hidden');
    }
    leaveVoice();
    stopSpotifyPolling();
    stopLastfmPolling();
    stopListeningSpotifyTracks();
  }
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-' + id).classList.add('active');
  const gameCodeText = document.getElementById('game-room-code-text');
  if (gameCodeText) gameCodeText.textContent = currentRoomId || '';
  if (id === 'game') {
    maybeAskMusic();
    listenSpotifyTracks();
    if (isSpotifyConnected()) startSpotifyPolling();
    if (isLastfmConnected()) startLastfmPolling();
    updateSpotifyButton();
    updateLastfmButton();
    const cbOk  = sessionStorage.getItem('spotify_callback_ok');
    const cbErr = sessionStorage.getItem('spotify_callback_error');
    if (cbOk) {
      sessionStorage.removeItem('spotify_callback_ok');
      setTimeout(openSpotifyModal, 400);
    } else if (cbErr) {
      sessionStorage.removeItem('spotify_callback_error');
      const msg = cbErr === 'access_denied'   ? t('sp.cancel')
                : cbErr === 'verifier_missing' ? t('sp.session')
                : cbErr === 'fetch_failed'     ? t('sp.fetch')
                :                               t('sp.other', { e: cbErr });
      setTimeout(() => showSpotifyError(msg), 400);
    }
  }
}

function showLandingError(msg) {
  const el = document.getElementById('landing-error');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3500);
}

// ============================================================
// EMOJI PICKER
// ============================================================

function toggleEmojiPicker(e) {
  e && e.stopPropagation();
  if (selectedEmoji) {
    clearEmoji();
    return;
  }
  const wrap = document.getElementById('emoji-picker-wrap');
  if (!wrap.classList.contains('hidden')) {
    wrap.classList.add('hidden');
    return;
  }
  if (!_emojiPicker) {
    EmojiMart.init({
      data: async () => {
        const r = await fetch('https://cdn.jsdelivr.net/npm/@emoji-mart/data');
        return r.json();
      }
    });
    _emojiPicker = new EmojiMart.Picker({
      theme: 'dark',
      locale: 'en',
      set: 'native',
      onEmojiSelect(emoji) {
        selectedEmoji = emoji.native;
        const btn = document.getElementById('emoji-trigger-btn');
        btn.querySelector('.emoji-face').textContent = emoji.native;
        btn.classList.add('has-emoji');
        sessionStorage.setItem('playerEmoji', selectedEmoji);
        document.getElementById('emoji-picker-wrap').classList.add('hidden');
      }
    });
    wrap.appendChild(_emojiPicker);
  }
  wrap.classList.remove('hidden');
}

function clearEmoji() {
  selectedEmoji = '';
  sessionStorage.removeItem('playerEmoji');
  const btn = document.getElementById('emoji-trigger-btn');
  btn.querySelector('.emoji-face').textContent = '🙂';
  btn.classList.remove('has-emoji');
}

document.addEventListener('click', (e) => {
  const wrap = document.getElementById('emoji-picker-wrap');
  if (!wrap || wrap.classList.contains('hidden')) return;
  const btn = document.getElementById('emoji-trigger-btn');
  if (!wrap.contains(e.target) && !btn.contains(e.target)) {
    wrap.classList.add('hidden');
  }
});

// ============================================================
// LANDING
// ============================================================

function showJoin() {
  document.getElementById('join-form').classList.toggle('hidden');
}

async function handleCreate() {
  const rawName = document.getElementById('player-name').value.trim();
  if (!rawName) { showLandingError(t('err.name')); return; }
  if (!localUid) { showLandingError(t('err.connecting')); return; }
  const name = selectedEmoji ? selectedEmoji + ' ' + rawName : rawName;
  localName = name;

  const roomId = genRoomCode();
  await db.collection(ROOMS).doc(roomId).set({
    game: GAME_TAG,
    status: 'lobby',
    hostId: localUid,
    players: [{ id: localUid, name, cardCount: 0 }],
    currentPlayerIndex: 0,
    winMode: 'healthy',
    hands: {},
    bodies: {},
    drawPile: [],
    discardPile: [],
    lastAction: null,
    log: [],
    winner: null,
    winnerName: null,
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  });

  currentRoomId = roomId;
  sessionStorage.setItem('roomId', roomId);
  sessionStorage.setItem('playerName', name);
  sessionStorage.setItem('playerEmoji', selectedEmoji);
  subscribeToRoom(roomId);
  showScreen('lobby');
}

function getUniqueName(desiredName, players) {
  if (!players.some(p => p.name === desiredName)) return desiredName;
  let n = 2;
  while (players.some(p => p.name === desiredName + n)) n++;
  return desiredName + n;
}

async function handleJoin() {
  const rawName = document.getElementById('player-name').value.trim();
  const code = document.getElementById('room-code-input').value.trim().toUpperCase();
  if (!rawName) { showLandingError(t('err.name')); return; }
  if (code.length !== 6) { showLandingError(t('err.code')); return; }
  if (!localUid) { showLandingError(t('err.connecting')); return; }
  const name = selectedEmoji ? selectedEmoji + ' ' + rawName : rawName;

  const snap = await db.collection(ROOMS).doc(code).get();
  if (!snap.exists || !isVirusRoom(snap.data())) { showLandingError(t('err.notFound')); return; }
  const data = snap.data();
  if (data.status === 'ended') { showLandingError(t('err.ended')); return; }

  if (data.status === 'lobby') {
    if (data.players.length >= MAX_PLAYERS) { showLandingError(t('err.full', { n: MAX_PLAYERS })); return; }

    if (!data.players.find(p => p.id === localUid)) {
      const uniqueName = getUniqueName(name, data.players);
      localName = uniqueName;
      await db.collection(ROOMS).doc(code).update({
        players: firebase.firestore.FieldValue.arrayUnion({ id: localUid, name: uniqueName, cardCount: 0 })
      });
    } else {
      localName = data.players.find(p => p.id === localUid).name;
    }

    currentRoomId = code;
    sessionStorage.setItem('roomId', code);
    sessionStorage.setItem('playerName', localName);
    sessionStorage.setItem('playerEmoji', selectedEmoji);
    subscribeToRoom(code);
    showScreen('lobby');

  } else if (data.status === 'playing') {
    // Try exact match, then match ignoring emoji prefix (for cross-device reconnect)
    const existingPlayer = data.players.find(p =>
      p.name === name || p.name === rawName || stripLeadingEmoji(p.name) === rawName
    );

    if (existingPlayer) {
      // Reconnect: take over that player's slot, clear disconnected flag
      const oldUid = existingPlayer.id;
      const wasDisconnected = !!existingPlayer.disconnected;

      if (oldUid !== localUid || wasDisconnected) {
        const newPlayers = data.players.map(p =>
          p.id === oldUid ? { ...p, id: localUid, disconnected: false } : p
        );
        const updates = {
          players: newPlayers,
          lastActivity: firebase.firestore.FieldValue.serverTimestamp()
        };
        if (oldUid !== localUid) {
          // Move the hand and the body over to the new uid
          updates[`hands.${localUid}`]  = data.hands?.[oldUid] || [];
          updates[`hands.${oldUid}`]    = firebase.firestore.FieldValue.delete();
          updates[`bodies.${localUid}`] = data.bodies?.[oldUid] || [];
          updates[`bodies.${oldUid}`]   = firebase.firestore.FieldValue.delete();
        }
        if (wasDisconnected) {
          updates.log = addLog(data.log, L('log.reconnected', { a: existingPlayer.name }));
        }
        await db.collection(ROOMS).doc(code).update(updates);
      }
      localName = existingPlayer.name;
    } else {
      // New player joining mid-game: deal 3 cards and an empty body
      if (data.players.length >= maxPlayersFor(data)) { showLandingError(t('err.full', { n: maxPlayersFor(data) })); return; }
      const uniqueName = getUniqueName(name, data.players);
      const g = { drawPile: [...(data.drawPile || [])], discardPile: [...(data.discardPile || [])] };
      const hand = refillHand(g, [], HAND_SIZE);
      localName = uniqueName;
      await db.collection(ROOMS).doc(code).update({
        players: firebase.firestore.FieldValue.arrayUnion({ id: localUid, name: uniqueName, cardCount: hand.length }),
        [`hands.${localUid}`]: hand,
        [`bodies.${localUid}`]: [],
        drawPile: g.drawPile,
        discardPile: g.discardPile,
        log: addLog(data.log, L('log.joined', { a: uniqueName })),
        lastActivity: firebase.firestore.FieldValue.serverTimestamp()
      });
    }

    currentRoomId = code;
    sessionStorage.setItem('roomId', code);
    sessionStorage.setItem('playerName', localName);
    sessionStorage.setItem('playerEmoji', selectedEmoji);
    subscribeToRoom(code);
    showScreen('game');
  }
}

async function tryRejoin(roomId) {
  try {
    const snap = await db.collection(ROOMS).doc(roomId).get();
    if (!snap.exists || !isVirusRoom(snap.data())) { sessionStorage.clear(); return; }
    const data = snap.data();
    const player = data.players.find(p => p.id === localUid);
    if (!player) { sessionStorage.clear(); return; }

    if (player.disconnected) {
      const newPlayers = data.players.map(p =>
        p.id === localUid ? { ...p, disconnected: false } : p
      );
      await db.collection(ROOMS).doc(roomId).update({
        players: newPlayers,
        log: addLog(data.log, L('log.reconnected', { a: player.name })),
        lastActivity: firebase.firestore.FieldValue.serverTimestamp()
      });
    }

    currentRoomId = roomId;
    subscribeToRoom(roomId);
    if (data.status === 'lobby') showScreen('lobby');
    else if (data.status === 'playing') showScreen('game');
    else if (data.status === 'ended') showScreen('winner');
  } catch (_) { sessionStorage.clear(); }
}

function copyCode() {
  navigator.clipboard.writeText(currentRoomId).catch(() => {});
  const btn = document.querySelector('.btn-copy');
  btn.textContent = t('ui.copied');
  setTimeout(() => { btn.textContent = t('ui.copy'); }, 1500);
}

function copyGameCode(el) {
  navigator.clipboard.writeText(currentRoomId).catch(() => {});
  const textEl = el.querySelector('#game-room-code-text');
  const original = textEl.textContent;
  textEl.textContent = t('ui.copied');
  el.querySelector('svg').style.display = 'none';
  setTimeout(() => {
    textEl.textContent = original;
    el.querySelector('svg').style.display = '';
  }, 1500);
}

// ============================================================
// PRESENCE — disconnect detection via RTDB + beforeunload
// ============================================================

function setupPresence(roomId) {
  teardownPresence();

  presenceRef  = rtdb.ref(`presence/${roomId}/${localUid}`);
  rtdbRoomRef  = rtdb.ref(`presence/${roomId}`);

  presenceRef.set({ name: localName, t: firebase.database.ServerValue.TIMESTAMP });
  presenceRef.onDisconnect().remove();

  rtdbRoomRef.on('value', snap => {
    if (!roomState || !currentRoomId) return;
    const present = snap.val() || {};

    for (const player of roomState.players) {
      if (player.id === localUid) continue;
      if (player.isAI) continue;

      if (!present[player.id]) {
        // Y5: remember since when they're gone, so their seat can say "Reconectando…"
        if (!presenceMissingSince[player.id]) presenceMissingSince[player.id] = Date.now();
        if (!disconnectTimers[player.id]) {
          const pid  = player.id;
          const pname = player.name;
          disconnectTimers[pid] = setTimeout(async () => {
            delete disconnectTimers[pid];
            if (roomState?.players.find(p => p.id === pid)) {
              await markPlayerDisconnected(pid, pname);
            }
          }, 180000);
        }
      } else {
        delete presenceMissingSince[player.id];
        if (disconnectTimers[player.id]) {
          clearTimeout(disconnectTimers[player.id]);
          delete disconnectTimers[player.id];
        }
      }
    }
    if (roomState?.status === 'playing') renderGame(roomState);
  });
}

// Y5 — reconnect grace time. pid -> when their presence disappeared (my clock).
// Their seat shows "Reconectando…"; on their own turn they get RECONNECT_TURN_GRACE
// before the turn is skipped (otherwise the 3-minute timer above marks them gone).
const presenceMissingSince = {};
const RECONNECT_TURN_GRACE = 30000;

function checkReconnectGrace(state) {
  const cur = state.players[state.currentPlayerIndex];
  if (!cur || cur.isAI || cur.disconnected || cur.id === localUid) return;
  const since = presenceMissingSince[cur.id];
  if (since && Date.now() - since > RECONNECT_TURN_GRACE) markPlayerDisconnected(cur.id, cur.name);
}

function teardownPresence() {
  if (presenceRef) {
    presenceRef.onDisconnect().cancel();
    presenceRef.remove();
    presenceRef = null;
  }
  if (rtdbRoomRef) {
    rtdbRoomRef.off();
    rtdbRoomRef = null;
  }
  Object.keys(disconnectTimers).forEach(uid => {
    clearTimeout(disconnectTimers[uid]);
    delete disconnectTimers[uid];
  });
  Object.keys(presenceMissingSince).forEach(uid => delete presenceMissingSince[uid]);
  if (voiceActivityRef) { voiceActivityRef.off(); voiceActivityRef = null; }
  voiceActivityLoaded = false;
}

function setupVoiceActivityListener(roomId) {
  if (voiceActivityRef) { voiceActivityRef.off(); voiceActivityRef = null; }
  voiceActivityLoaded = false;
  const ref = rtdb.ref(`voice/${roomId}/active`);
  voiceActivityRef = ref;
  ref.on('child_added', snap => {
    if (!voiceActivityLoaded) return;
    const uid = snap.key;
    if (uid === localUid) return;
    const player = roomState?.players?.find(p => p.id === uid);
    const name = player?.name || t('ui.someone');
    notify('🎤 ' + t('vc.title'), t('vc.opened', { name }));
    showVoiceJoinToast('🎤 ' + t('vc.opened', { name }));
  });
  ref.on('child_removed', snap => {
    const uid = snap.key;
    if (uid === localUid) return;
    const player = roomState?.players?.find(p => p.id === uid);
    const name = player?.name || t('ui.someone');
    showVoiceJoinToast('📵 ' + t('vc.left', { name }));
  });
  ref.on('child_changed', snap => {
    const uid = snap.key;
    if (uid === localUid) return;
    const player = roomState?.players?.find(p => p.id === uid);
    const name = player?.name || t('ui.someone');
    if (snap.val()?.muted) {
      showVoiceJoinToast('🔇 ' + t('vc.muted', { name }));
    } else {
      showVoiceJoinToast('🎤 ' + t('vc.unmuted', { name }));
    }
  });
  ref.once('value', () => { voiceActivityLoaded = true; });
}

async function markPlayerDisconnected(uid, name) {
  if (!currentRoomId) return;
  try {
    await db.runTransaction(async tx => {
      const ref  = db.collection(ROOMS).doc(currentRoomId);
      const snap = await tx.get(ref);
      if (!snap.exists) return;

      const state  = snap.data();
      const player = state.players.find(p => p.id === uid);
      if (!player || player.disconnected) return; // not found or already marked

      const newPlayers = state.players.map(p =>
        p.id === uid ? { ...p, disconnected: true } : p
      );
      tx.update(ref, {
        players: newPlayers,
        log: addLog(state.log, L('log.disconnected', { a: name })),
        lastActivity: firebase.firestore.FieldValue.serverTimestamp()
      });
    });
  } catch (e) {
    console.error('markPlayerDisconnected failed:', e);
  }
}

function removeDisconnectedFromLobby(state) {
  const newPlayers = state.players.filter(p => !p.disconnected);
  if (newPlayers.length === 0) {
    db.collection(ROOMS).doc(currentRoomId).delete().catch(() => {});
    return;
  }
  const removedIds = state.players.filter(p => p.disconnected).map(p => p.id);
  const update = {
    players: newPlayers,
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  };
  if (removedIds.includes(state.hostId)) update.hostId = (newPlayers.find(p => !p.isAI) || newPlayers[0]).id;
  db.collection(ROOMS).doc(currentRoomId).update(update).catch(() => {});
}

function skipDisconnectedTurn(state) {
  const current = state.players[state.currentPlayerIndex];
  db.collection(ROOMS).doc(currentRoomId).update({
    currentPlayerIndex: nextPlayerIndex(state),
    turnStartedAt: firebase.firestore.FieldValue.serverTimestamp(),
    log: addLog(state.log, L('log.skipped', { a: current.name })),
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  }).catch(() => {});
}

// ============================================================
// ROOM SUBSCRIPTION
// ============================================================

function subscribeToRoom(roomId) {
  if (roomUnsub) roomUnsub();
  prevNotifState = null;
  fxReady = false;
  roomUnsub = db.collection(ROOMS).doc(roomId).onSnapshot(snap => {
    if (!snap.exists) return;
    // 'estimate': a just-written server time (turnStartedAt) is readable right away
    roomState = snap.data({ serverTimestamps: 'estimate' });
    onRoomUpdate(roomState);
  });
  setupPresence(roomId);
  setupVoiceActivityListener(roomId);
}

function onRoomUpdate(state) {
  checkNotifications(state);
  if (state.status === 'lobby') {
    const hasDisconnected = state.players.some(p => p.disconnected);
    if (hasDisconnected) removeDisconnectedFromLobby(state);
    showScreen('lobby');
    renderLobby(state);
  } else if (state.status === 'playing') {
    // Check if all players agreed to end — any client that detects it triggers the update;
    // Firestore's atomic write means duplicate triggers just overwrite with the same result.
    const votes = state.endVotes || [];
    // Bots never vote, so only connected humans count
    const connectedPlayers = state.players.filter(p => !p.disconnected && !p.isAI);
    if (connectedPlayers.length > 0 && connectedPlayers.every(p => votes.includes(p.id))) {
      const result = determineWinner(state);
      db.collection(ROOMS).doc(currentRoomId).update({
        status: 'ended',
        winner: result.winner,
        winnerName: result.winnerName,
        winCondition: result.winCondition,
        winnerReason: 'vote',
        series: addSeriesWin(state.series, result.winnerName),
        log: addLog(state.log, L('log.voteEnd', { a: result.winnerName }))
      }).catch(() => {});
      return;
    }
    // Auto-skip disconnected players' turns (any client can trigger; same result from all)
    const currentPlayer = state.players[state.currentPlayerIndex];
    const activePlayers = state.players.filter(p => !p.disconnected);
    if (currentPlayer?.disconnected && activePlayers.length > 0) {
      skipDisconnectedTurn(state);
    }
    showScreen('game');
    renderGame(state);
    maybeRunAI(state);
  } else if (state.status === 'ended') {
    // R6: when the game ends while I'm watching, let the winning card land on the
    // board first, then show the winner screen
    const onGame = document.getElementById('screen-game').classList.contains('active');
    if (onGame && state.lastAction && state.lastAction.id !== lastFlashId) {
      renderGame(state);
      winnerHoldUntil = Date.now() + 2400;
    }
    if (Date.now() < winnerHoldUntil) {
      clearTimeout(winnerHoldTimer);
      winnerHoldTimer = setTimeout(() => {
        if (roomState?.status === 'ended') { showScreen('winner'); renderWinner(roomState); }
      }, winnerHoldUntil - Date.now());
      return;
    }
    showScreen('winner');
    renderWinner(state);
  }
}
let winnerHoldUntil = 0, winnerHoldTimer = null;

// ============================================================
// LOBBY RENDER
// ============================================================

function renderLobby(state) {
  document.getElementById('lobby-code').textContent = currentRoomId;

  const prevNames  = state.prevPlayerNames || [];
  const readyVotes = state.readyVotes || [];
  const isRematch  = prevNames.length > 0;

  const isHost = state.hostId === localUid;
  document.getElementById('player-list').innerHTML = state.players.map(p => {
    const isReady   = readyVotes.includes(p.id);
    const wasHere   = isRematch && prevNames.includes(p.name);
    const removeBtn = (isHost && p.isAI)
      ? `<button class="btn-remove-bot" onclick="handleRemoveBot('${p.id}')" title="${t('lob.removeBot')}">×</button>`
      : '';
    return `<div class="player-item ${p.id === localUid ? 'me' : ''} ${p.disconnected ? 'player-disconnected' : ''} ${p.isAI ? 'ai-player' : ''}">
      ${p.id === state.hostId ? '👑 ' : ''}${esc(p.name)}
      ${wasHere ? `<span class="prev-badge">${t('lob.back')}</span>` : ''}
      ${isReady  ? `<span class="ready-badge">${t('lob.readyBadge')}</span>` : ''}
      ${p.disconnected ? ` <span class="dc-badge">${t('lob.dc')}</span>` : ''}
      ${removeBtn}
    </div>`;
  }).join('');

  // Ready-up button (only shown in rematch lobbies)
  let readyArea = document.getElementById('lobby-ready-area');
  if (!readyArea) {
    readyArea = document.createElement('div');
    readyArea.id = 'lobby-ready-area';
    document.querySelector('.lobby-actions').prepend(readyArea);
  }
  if (isRematch) {
    const alreadyReady = readyVotes.includes(localUid);
    readyArea.innerHTML = alreadyReady
      ? `<p class="muted ready-confirmed">${t('lob.ready')}</p>`
      : `<button class="btn btn-primary" onclick="handleReadyVote()">${t('lob.again')}</button>`;
  } else {
    readyArea.innerHTML = '';
  }

  // Win mode: the host picks it, everyone else sees which one is set
  let modeArea = document.getElementById('lobby-mode-area');
  if (!modeArea) {
    modeArea = document.createElement('div');
    modeArea.id = 'lobby-mode-area';
    modeArea.className = 'lobby-mode-area';
    document.querySelector('.lobby-card').insertBefore(modeArea, document.querySelector('.lobby-actions'));
  }
  const mode = winMode(state);
  modeArea.innerHTML = `
    <div class="mode-label">${t('lob.how')}</div>
    <div class="mode-picker">
      ${Object.entries(WIN_MODES).map(([key, m]) => isHost
        ? `<button type="button" class="mode-btn ${key === mode ? 'selected' : ''}" onclick="handleSetWinMode('${key}')">
             <span class="mode-icon">${m.icon}</span><span class="mode-name">${m.name}</span></button>`
        : `<div class="mode-btn ${key === mode ? 'selected' : 'dim'}">
             <span class="mode-icon">${m.icon}</span><span class="mode-name">${m.name}</span></div>`
      ).join('')}
    </div>
    <p class="mode-desc">${esc(WIN_MODES[mode].desc)}</p>`;

  // Turn timer, invite link, bot levels… (extras.js)
  if (typeof renderLobbyExtras === 'function') renderLobbyExtras(state, isHost);

  const tooMany  = state.players.length > maxPlayersFor(state);
  const canStart = state.players.length >= 2 && !tooMany;
  const startBtn = document.getElementById('start-btn');
  const waitMsg  = document.getElementById('waiting-msg');

  startBtn.classList.toggle('hidden', !isHost);
  waitMsg.classList.toggle('hidden', isHost);

  if (isHost) {
    startBtn.disabled = !canStart;
    startBtn.textContent = tooMany ? t('lob.tooMany', { m: WIN_MODES[winMode(state)].name, n: maxPlayersFor(state) })
                         : canStart ? t('lob.start') : t('lob.waitingPlayers');
  }

  // Add Bot button (host only)
  let botArea = document.getElementById('lobby-bot-area');
  if (!botArea) {
    botArea = document.createElement('div');
    botArea.id = 'lobby-bot-area';
    document.querySelector('.lobby-actions').appendChild(botArea);
  }
  if (isHost && state.players.length < MAX_PLAYERS) {
    botArea.innerHTML = `<button class="btn btn-bot" onclick="handleAddBot()">${t('lob.addBot')}</button>`;
  } else {
    botArea.innerHTML = '';
  }
}

// ============================================================
// START GAME — host deals cards
// ============================================================

async function handleStart() {
  if (!roomState || roomState.players.length < 2) return;
  if (roomState.players.length > maxPlayersFor(roomState)) return;

  const g = { drawPile: shuffle(createDeck()), discardPile: [] };
  const players = roomState.players;
  const hands  = {};
  const bodies = {};

  // Everyone gets 3 cards and an empty body
  for (const p of players) {
    hands[p.id]  = refillHand(g, [], HAND_SIZE);
    bodies[p.id] = [];
  }

  // A random player goes first
  const first = Math.floor(Math.random() * players.length);
  const playersWithCounts = players.map(p => ({ ...p, cardCount: HAND_SIZE }));

  await db.collection(ROOMS).doc(currentRoomId).update({
    status: 'playing',
    players: playersWithCounts,
    currentPlayerIndex: first,
    turnStartedAt: firebase.firestore.FieldValue.serverTimestamp(),
    hands,
    bodies,
    drawPile: g.drawPile,
    discardPile: [],
    lastAction: null,
    log: [
      L('log.mode', { m: winMode(roomState) }),
      L('log.started', { a: players[first].name })
    ],
    winner: null,
    winnerName: null,
    winnerReason: null,
    endVotes: [],
    stats: {},
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  });
}

// Host only: choose how the next game is won
async function handleSetWinMode(mode) {
  if (!roomState || roomState.status !== 'lobby' || roomState.hostId !== localUid) return;
  if (!WIN_MODES[mode] || winMode(roomState) === mode) return;
  await db.collection(ROOMS).doc(currentRoomId).update({
    winMode: mode,
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  });
}

async function handleAddBot() {
  if (!roomState || roomState.status !== 'lobby') return;
  if (roomState.hostId !== localUid) return;
  if (roomState.players.length >= MAX_PLAYERS) return;
  await db.collection(ROOMS).doc(currentRoomId).update({
    players: firebase.firestore.FieldValue.arrayUnion(makeBot(roomState.players)),
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  });
}

// A new bot with the next free personality (G2); its name shows who it is
function makeBot(players) {
  const persona = pickBotPersona(players);
  const P = BOT_PERSONAS[persona];
  const name = getUniqueName(`${P.icon} ${P.name}`, players);
  return { id: 'ai-' + Math.random().toString(36).slice(2, 9), name, cardCount: 0, isAI: true, persona };
}

async function handleRemoveBot(botId) {
  if (!roomState || roomState.hostId !== localUid) return;
  const newPlayers = roomState.players.filter(p => p.id !== botId);
  await db.collection(ROOMS).doc(currentRoomId).update({
    players: newPlayers,
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  });
}

// ============================================================
// CHAT
// ============================================================

function toggleChat() {
  chatOpen = !chatOpen;
  const panel = document.getElementById('chat-panel');
  panel.classList.toggle('hidden', !chatOpen);
  if (chatOpen) {
    chatUnreadCount = 0;
    updateChatBadge();
    if (roomState) renderChatPanel(roomState);
    const el = document.getElementById('chat-messages');
    if (el) el.scrollTop = el.scrollHeight;
    setTimeout(() => document.getElementById('chat-input')?.focus(), 50);
  }
}

function updateChatBadge() {
  const badge = document.getElementById('chat-unread');
  if (!badge) return;
  if (chatUnreadCount > 0) {
    badge.textContent = chatUnreadCount > 9 ? '9+' : String(chatUnreadCount);
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

async function sendChatMessage(text) {
  if (!text || !text.trim() || !currentRoomId) return;
  const trimmed = text.trim();
  await db.runTransaction(async tx => {
    const ref  = db.collection(ROOMS).doc(currentRoomId);
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const msgs = snap.data().messages || [];
    const msg  = {
      id:   Date.now().toString(36) + Math.random().toString(36).slice(2),
      pid:  localUid,
      name: localName,
      text: trimmed,
      ts:   Date.now()
    };
    tx.update(ref, { messages: [...msgs, msg].slice(-50) });
  });
}

function sendEmote(emoji) {
  sendChatMessage(emoji).catch(() => {});
}

async function handleChatSend() {
  const input = document.getElementById('chat-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  await sendChatMessage(text);
}

function handleChatKeydown(e) {
  if (e.key === 'Enter') handleChatSend();
}

function renderChatPanel(state) {
  const msgs = state.messages || [];

  // Count new messages from others and mark all as seen
  let newCount = 0;
  for (const msg of msgs) {
    if (!seenMessageIds.has(msg.id) && msg.pid !== localUid) newCount++;
    seenMessageIds.add(msg.id);
  }
  if (!chatOpen && newCount > 0) {
    chatUnreadCount += newCount;
    updateChatBadge();
    playChatSound();
  }

  if (!chatOpen) return;

  chatUnreadCount = 0;
  updateChatBadge();

  const playersEl = document.getElementById('chat-players');
  if (playersEl) {
    const players = state.players || [];
    playersEl.innerHTML = players.map(p => {
      const isMe = p.id === localUid;
      const dc = p.disconnected;
      return `<span class="chat-player-chip ${dc ? 'dc' : ''}">${esc(p.name)}${isMe ? ' ' + t('chat.me') : ''}</span>`;
    }).join('');
  }

  const el = document.getElementById('chat-messages');
  if (!el) return;
  const wasAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 50;
  el.innerHTML = msgs.map(msg => {
    const mine = msg.pid === localUid;
    const time = msg.ts ? new Date(msg.ts).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}) : '';
    return `<div class="chat-msg ${mine ? 'mine' : ''}">
      ${!mine ? `<span class="chat-msg-name">${esc(msg.name)}</span>` : ''}
      <div class="chat-msg-bubble">${esc(msg.text)}</div>
      ${time ? `<span class="chat-msg-time">${time}</span>` : ''}
    </div>`;
  }).join('');
  if (wasAtBottom || msgs.length <= 3) el.scrollTop = el.scrollHeight;
}

function renderSpeechBubbles(state) {
  if (chatOpen) return;
  const msgs = state.messages || [];
  const container = document.getElementById('speech-bubbles');
  if (!container) return;
  const now = Date.now();
  for (const msg of msgs) {
    const bubbleKey = 'b_' + msg.id;
    if (seenMessageIds.has(bubbleKey)) continue;
    seenMessageIds.add(bubbleKey);
    if (msg.pid === localUid) continue;
    if (now - msg.ts > 6000) continue;
    const bubble = document.createElement('div');
    bubble.className = 'speech-bubble';
    bubble.innerHTML = `<strong>${esc(msg.name)}:</strong> ${esc(msg.text)}`;
    container.appendChild(bubble);
    setTimeout(() => bubble.remove(), 4000);
  }
}

// ============================================================
// NOTIFICATIONS
// ============================================================

function toggleNotifications() {
  if (!('Notification' in window)) return;
  if (!notifEnabled) {
    Notification.requestPermission().then(perm => {
      notifEnabled = perm === 'granted';
      localStorage.setItem('notifEnabled', notifEnabled ? 'true' : 'false');
      updateNotifButton();
      if (notifEnabled) {
        try {
          notifAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
          notifAudioCtx.resume();
        } catch (_) {}
        try { new Notification(t('nt.on'), { body: t('nt.onBody'), tag: 'notif-test' }); } catch (_) {}
        showVoiceToast(t('nt.on'));
      }
    });
  } else {
    notifEnabled = false;
    localStorage.setItem('notifEnabled', 'false');
    updateNotifButton();
  }
}

function updateNotifButton() {
  const btn = document.getElementById('notif-toggle-btn');
  if (!btn) return;
  const active = notifEnabled && Notification.permission === 'granted';
  btn.classList.toggle('notif-active', active);
  btn.title = active ? t('nt.disable') : t('nt.enable');
  btn.textContent = active ? '🔔' : '🔕';
}

function playChatSound() {
  ensureNotifAudioCtx();
  if (!notifAudioCtx) return;
  try {
    notifAudioCtx.resume().then(() => {
      const ctx = notifAudioCtx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'triangle';
      osc.frequency.value = 520;
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.2, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  } catch (_) {}
}

function playNotifSound() {
  ensureNotifAudioCtx();
  if (!notifAudioCtx) return;
  try {
    notifAudioCtx.resume().then(() => {
      const ctx = notifAudioCtx;
      const notes = [880, 1108];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.value = freq;
        const t = ctx.currentTime + i * 0.12;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.3, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        osc.start(t);
        osc.stop(t + 0.25);
      });
    });
  } catch (_) {}
}

// ============================================================
// BACKGROUND MUSIC
// ============================================================

// 4-bar loop in D major at 104 BPM
// Each entry: [beat_offset, duration_beats, freq_Hz, volume, osc_type]
const MUSIC_BPM = 104;
const MUSIC_BEAT = 60 / MUSIC_BPM;
const MUSIC_TOTAL_BEATS = 16;
const MUSIC_SCORE = [
  // Melody (triangle wave)
  [0,    1.0, 293.7, 0.18, 'triangle'], // D4
  [1,    0.5, 329.6, 0.14, 'triangle'], // E4
  [1.5,  0.5, 392.0, 0.16, 'triangle'], // G4
  [2,    1.5, 440.0, 0.20, 'triangle'], // A4
  [3.5,  0.5, 493.9, 0.16, 'triangle'], // B4
  [4,    1.0, 440.0, 0.18, 'triangle'], // A4
  [5,    0.5, 392.0, 0.14, 'triangle'], // G4
  [5.5,  0.5, 369.9, 0.13, 'triangle'], // F#4
  [6,    1.0, 329.6, 0.16, 'triangle'], // E4
  [7,    1.0, 293.7, 0.18, 'triangle'], // D4
  [8,    1.0, 392.0, 0.18, 'triangle'], // G4
  [9,    0.5, 440.0, 0.14, 'triangle'], // A4
  [9.5,  0.5, 493.9, 0.14, 'triangle'], // B4
  [10,   1.0, 587.3, 0.20, 'triangle'], // D5
  [11,   1.0, 554.4, 0.18, 'triangle'], // C#5
  [12,   0.5, 493.9, 0.14, 'triangle'], // B4
  [12.5, 0.5, 440.0, 0.14, 'triangle'], // A4
  [13,   1.0, 392.0, 0.16, 'triangle'], // G4
  [14,   1.0, 369.9, 0.15, 'triangle'], // F#4
  [15,   1.0, 293.7, 0.22, 'triangle'], // D4
  // Bass (sine wave)
  [0,    2,   146.8, 0.14, 'sine'],     // D3
  [2,    2,   110.0, 0.12, 'sine'],     // A2
  [4,    2,   110.0, 0.13, 'sine'],     // A2
  [6,    1,   164.8, 0.11, 'sine'],     // E3
  [7,    1,   146.8, 0.11, 'sine'],     // D3
  [8,    1,   196.0, 0.12, 'sine'],     // G3
  [9,    1,   196.0, 0.11, 'sine'],     // G3
  [10,   2,   146.8, 0.12, 'sine'],     // D3
  [12,   2,   110.0, 0.13, 'sine'],     // A2
  [14,   2,   146.8, 0.12, 'sine'],     // D3
];

function scheduleMusicNote(ctx, startTime, durationBeats, freq, vol, oscType) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(musicMasterGain);
  osc.type = oscType;
  osc.frequency.value = freq;
  const dur = durationBeats * MUSIC_BEAT;
  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(vol, startTime + 0.02);
  gain.gain.setValueAtTime(vol, startTime + dur - 0.06);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur + 0.04);
  osc.start(startTime);
  osc.stop(startTime + dur + 0.06);
}

function scheduleMusicLoop(loopStartTime) {
  const ctx = notifAudioCtx;
  if (!ctx || !musicPlaying) return;
  MUSIC_SCORE.forEach(([beat, dur, freq, vol, type]) => {
    scheduleMusicNote(ctx, loopStartTime + beat * MUSIC_BEAT, dur, freq, vol, type);
  });
  const loopDuration = MUSIC_TOTAL_BEATS * MUSIC_BEAT;
  musicLoopTimer = setTimeout(() => {
    if (musicPlaying) scheduleMusicLoop(loopStartTime + loopDuration);
  }, (loopDuration - 0.5) * 1000);
}

function startMusic() {
  if (musicPlaying || !notifAudioCtx) return;
  musicPlaying = true;
  notifAudioCtx.resume().then(() => {
    musicMasterGain = notifAudioCtx.createGain();
    musicMasterGain.gain.setValueAtTime(0, notifAudioCtx.currentTime);
    musicMasterGain.gain.linearRampToValueAtTime(0.5, notifAudioCtx.currentTime + 2.0);
    musicMasterGain.connect(notifAudioCtx.destination);
    scheduleMusicLoop(notifAudioCtx.currentTime + 0.15);
    updateMusicButton();
  });
}

function stopMusic() {
  musicPlaying = false;
  clearTimeout(musicLoopTimer);
  if (musicMasterGain && notifAudioCtx) {
    const oldGain = musicMasterGain;
    musicMasterGain = null;
    oldGain.gain.cancelScheduledValues(notifAudioCtx.currentTime);
    oldGain.gain.setTargetAtTime(0, notifAudioCtx.currentTime, 0.2);
    setTimeout(() => { try { oldGain.disconnect(); } catch (_) {} }, 1200);
  }
  updateMusicButton();
}

function toggleMusic() {
  if (musicPlaying) {
    musicEnabled = false;
    localStorage.setItem('musicEnabled', 'false');
    stopMusic();
  } else {
    musicEnabled = true;
    localStorage.setItem('musicEnabled', 'true');
    ensureNotifAudioCtx();
    startMusic();
  }
}

function enableMusic() {
  musicEnabled = true;
  localStorage.setItem('musicEnabled', 'true');
  document.getElementById('music-prompt')?.classList.add('hidden');
  ensureNotifAudioCtx();
  startMusic();
  updateMusicButton();
}

function disableMusic() {
  musicEnabled = false;
  localStorage.setItem('musicEnabled', 'false');
  document.getElementById('music-prompt')?.classList.add('hidden');
  updateMusicButton();
}

function showMusicPrompt() {
  document.getElementById('music-prompt')?.classList.remove('hidden');
}

// Look 4: ask once, as a small bar at the bottom, the first time a game screen opens
// (only while the player hasn't chosen yet). The bar doesn't block the table.
let _musicAsked = false;
function maybeAskMusic() {
  if (_musicAsked || musicEnabled !== null) return;
  _musicAsked = true;
  setTimeout(() => { if (musicEnabled === null) showMusicPrompt(); }, 1200);
}

function updateMusicButton() {
  const btn = document.getElementById('music-toggle-btn');
  if (!btn) return;
  btn.textContent = musicPlaying ? '🎵' : '🔇';
  btn.title = musicPlaying ? t('mu.mute') : t('mu.play');
  btn.classList.toggle('music-active', musicPlaying);
  // Look 4: the round music button on the start page mirrors the same state
  const land = document.getElementById('landing-music-btn');
  if (land) {
    land.classList.toggle('music-active', musicPlaying);
    land.title = btn.title;
    land.setAttribute('aria-pressed', musicPlaying ? 'true' : 'false');
  }
}

// ============================================================
// SPOTIFY INTEGRATION
// ============================================================

const SPOTIFY_SVG_SMALL    = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>`;
const SPOTIFY_SVG_LARGE    = `<svg class="spotify-modal-logo" viewBox="0 0 24 24" width="36" height="36" fill="#1DB954"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>`;

let spotifyPollTimer      = null;
let spotifyTracksRef      = null;
let spotifyTracksData     = {};

// ----- PKCE helpers -----

function generateCodeVerifier() {
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
}

async function generateCodeChallenge(verifier) {
  const data   = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
}

// ----- Auth -----

async function initiateSpotifyAuth() {
  const verifier   = generateCodeVerifier();
  const challenge  = await generateCodeChallenge(verifier);
  localStorage.setItem('spotify_code_verifier', verifier);
  const params = new URLSearchParams({
    client_id:             SPOTIFY_CLIENT_ID,
    response_type:         'code',
    redirect_uri:          SPOTIFY_REDIRECT_URI,
    scope:                 SPOTIFY_SCOPES,
    code_challenge_method: 'S256',
    code_challenge:        challenge,
  });
  window.location.href = `https://accounts.spotify.com/authorize?${params}`;
}

async function handleSpotifyCallback() {
  const params = new URLSearchParams(window.location.search);
  const error  = params.get('error');
  const code   = params.get('code');
  if (!code && !error) return;
  window.history.replaceState({}, '', window.location.pathname);
  if (error) {
    localStorage.removeItem('spotify_code_verifier');
    sessionStorage.setItem('spotify_callback_error', error);
    return;
  }
  const verifier = localStorage.getItem('spotify_code_verifier');
  if (!verifier) {
    sessionStorage.setItem('spotify_callback_error', 'verifier_missing');
    return;
  }
  try {
    const res  = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id:     SPOTIFY_CLIENT_ID,
        grant_type:    'authorization_code',
        code,
        redirect_uri:  SPOTIFY_REDIRECT_URI,
        code_verifier: verifier,
      }),
    });
    const data = await res.json();
    if (data.access_token) {
      localStorage.setItem('spotify_access_token',  data.access_token);
      localStorage.setItem('spotify_refresh_token', data.refresh_token);
      localStorage.setItem('spotify_expires_at',    Date.now() + data.expires_in * 1000);
      sessionStorage.setItem('spotify_callback_ok', '1');
    } else {
      console.error('Spotify token error:', data);
      sessionStorage.setItem('spotify_callback_error', data.error || 'unknown');
    }
  } catch (e) {
    console.error('Spotify fetch error:', e);
    sessionStorage.setItem('spotify_callback_error', 'fetch_failed');
  }
  localStorage.removeItem('spotify_code_verifier');
}

async function refreshSpotifyToken() {
  const rt = localStorage.getItem('spotify_refresh_token');
  if (!rt) return false;
  try {
    const res  = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type:    'refresh_token',
        refresh_token: rt,
        client_id:     SPOTIFY_CLIENT_ID,
      }),
    });
    const data = await res.json();
    if (data.access_token) {
      localStorage.setItem('spotify_access_token', data.access_token);
      localStorage.setItem('spotify_expires_at',   Date.now() + data.expires_in * 1000);
      if (data.refresh_token) localStorage.setItem('spotify_refresh_token', data.refresh_token);
      return true;
    }
  } catch (_) {}
  return false;
}

async function getSpotifyToken() {
  const exp = parseInt(localStorage.getItem('spotify_expires_at') || '0');
  if (Date.now() > exp - 60000) {
    const ok = await refreshSpotifyToken();
    if (!ok) return null;
  }
  return localStorage.getItem('spotify_access_token');
}

function isSpotifyConnected() {
  return !!localStorage.getItem('spotify_access_token');
}

function disconnectSpotify() {
  stopSpotifyPolling();
  clearSpotifyTrackFromRoom();
  localStorage.removeItem('spotify_access_token');
  localStorage.removeItem('spotify_refresh_token');
  localStorage.removeItem('spotify_expires_at');
  updateSpotifyButton();
  closeSpotifyModal();
}

// ----- Now Playing -----

async function fetchNowPlaying() {
  const token = await getSpotifyToken();
  if (!token) return;
  try {
    const res = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 204 || res.status === 404) { updateSpotifyTrackInRoom(null); return; }
    if (!res.ok) return;
    const data = await res.json();
    if (!data.is_playing || !data.item) { updateSpotifyTrackInRoom(null); return; }
    updateSpotifyTrackInRoom({
      title:    data.item.name,
      artist:   data.item.artists.map(a => a.name).join(', '),
      albumArt: data.item.album.images.at(-1)?.url || null,
      source:   'spotify',
    });
  } catch (_) {}
}

function startSpotifyPolling() {
  stopSpotifyPolling();
  fetchNowPlaying();
  spotifyPollTimer = setInterval(fetchNowPlaying, 30000);
}

function stopSpotifyPolling() {
  clearInterval(spotifyPollTimer);
  spotifyPollTimer = null;
}

// ----- RTDB track sharing -----

function updateSpotifyTrackInRoom(track) {
  if (!currentRoomId || !localUid) return;
  const ref = rtdb.ref(`rooms/${currentRoomId}/spotifyTracks/${localUid}`);
  if (track) {
    ref.set(track);
    ref.onDisconnect().remove();
  } else {
    ref.remove();
  }
}

function clearSpotifyTrackFromRoom() {
  if (!currentRoomId || !localUid) return;
  rtdb.ref(`rooms/${currentRoomId}/spotifyTracks/${localUid}`).remove();
}

// ----- Carousel -----

function listenSpotifyTracks() {
  stopListeningSpotifyTracks();
  if (!currentRoomId) return;
  spotifyTracksRef = rtdb.ref(`rooms/${currentRoomId}/spotifyTracks`);
  spotifyTracksRef.on('value', snap => {
    spotifyTracksData = snap.val() || {};
    renderNowPlayingCarousel();
  });
}

function stopListeningSpotifyTracks() {
  if (spotifyTracksRef) { spotifyTracksRef.off('value'); spotifyTracksRef = null; }
  spotifyTracksData = {};
  renderNowPlayingCarousel();
}

function renderNowPlayingCarousel() {
  const container = document.getElementById('now-playing-carousel');
  if (!container) return;
  const entries = Object.entries(spotifyTracksData);
  if (!entries.length) { container.classList.add('hidden'); return; }
  container.classList.remove('hidden');
  container.innerHTML = entries.map(([uid, track]) => {
    const player    = roomState?.players?.find(p => p.id === uid);
    const name      = player ? esc(player.name) : '';
    const artHTML   = track.albumArt
      ? `<img class="now-playing-art" src="${esc(track.albumArt)}" alt="" loading="lazy">`
      : `<div class="now-playing-art-placeholder">♪</div>`;
    const sourceLogo = track.source === 'lastfm'
      ? `<svg class="now-playing-service-logo" viewBox="0 0 24 24" width="11" height="11" fill="#d51007"><path d="M10.584 17.21l-.88-2.392s-1.43 1.594-3.573 1.594c-1.897 0-3.244-1.649-3.244-4.288 0-3.382 1.704-4.591 3.381-4.591 2.42 0 3.189 1.567 3.849 3.574l.88 2.749c.88 2.666 2.529 4.81 7.285 4.81 3.409 0 5.718-1.044 5.718-3.793 0-2.227-1.265-3.381-3.63-3.931l-1.758-.385c-1.21-.275-1.567-.77-1.567-1.595 0-.934.742-1.484 1.952-1.484 1.32 0 2.034.495 2.144 1.677l2.749-.33c-.22-2.474-1.924-3.492-4.729-3.492-2.474 0-4.893.935-4.893 3.932 0 1.87.907 3.051 3.189 3.601l1.87.44c1.402.33 1.869.907 1.869 1.704 0 1.017-.99 1.43-2.86 1.43-2.776 0-3.93-1.457-4.59-3.464l-.907-2.75c-1.155-3.573-2.997-4.893-6.653-4.893C2.144 5.333 0 7.89 0 12.233c0 4.18 2.144 6.434 5.993 6.434 3.106 0 4.591-1.457 4.591-1.457z"/></svg>`
      : `<svg class="now-playing-service-logo" viewBox="0 0 24 24" width="10" height="10" fill="#1DB954"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>`;
    return `<div class="now-playing-item">
      ${artHTML}
      <div class="now-playing-text">
        <span class="now-playing-player">${name}</span>
        <span class="now-playing-title">${esc(track.title)}</span>
        <span class="now-playing-artist">${esc(track.artist)}</span>
      </div>
      ${sourceLogo}
    </div>`;
  }).join('');
}

// ----- Modal -----

function openSpotifyModal() {
  const card = document.getElementById('spotify-modal-card');
  if (!card) return;
  if (isSpotifyConnected()) {
    const raw   = spotifyTracksData[localUid];
    const track = raw?.source === 'lastfm' ? null : raw;
    const trackHTML = track
      ? `<div class="spotify-modal-track">
          ${track.albumArt ? `<img class="spotify-modal-art" src="${esc(track.albumArt)}" alt="">` : ''}
          <div style="min-width:0">
            <div class="spotify-modal-track-title">${esc(track.title)}</div>
            <div class="spotify-modal-track-artist">${esc(track.artist)}</div>
          </div>
        </div>`
      : `<p class="spotify-modal-desc">${t('sp.nothing')}</p>`;
    card.innerHTML = `
      ${SPOTIFY_SVG_LARGE}
      <div class="spotify-modal-connected">● ${t('sp.connected')}</div>
      ${trackHTML}
      <div class="spotify-modal-btns">
        <button class="btn btn-ghost btn-sm" onclick="disconnectSpotify()">${t('ui.disconnect')}</button>
        <button class="btn btn-primary btn-sm" onclick="closeSpotifyModal()">${t('ui.close')}</button>
      </div>`;
  } else {
    card.innerHTML = `
      ${SPOTIFY_SVG_LARGE}
      <h3 class="spotify-modal-title">${t('sp.connectTitle')}</h3>
      <p class="spotify-modal-desc">${t('sp.desc')}</p>
      <div class="spotify-modal-btns">
        <button class="btn spotify-connect-btn btn-sm" onclick="initiateSpotifyAuth()">${t('sp.connectBtn')}</button>
        <button class="btn btn-ghost btn-sm" onclick="closeSpotifyModal()">${t('ui.cancel')}</button>
      </div>`;
  }
  document.getElementById('spotify-modal').classList.remove('hidden');
}

function closeSpotifyModal() {
  document.getElementById('spotify-modal')?.classList.add('hidden');
}

function spotifyModalBackdropClick(e) {
  if (e.target === document.getElementById('spotify-modal')) closeSpotifyModal();
}

function updateSpotifyButton() {
  const btn = document.getElementById('spotify-btn');
  if (!btn) return;
  btn.classList.toggle('spotify-active', isSpotifyConnected());
  btn.title = isSpotifyConnected() ? t('sp.on') : t('sp.connectTitle');
}

function showSpotifyError(msg) {
  const card = document.getElementById('spotify-modal-card');
  if (!card) return;
  card.innerHTML = `
    ${SPOTIFY_SVG_LARGE}
    <h3 class="spotify-modal-title">${t('sp.errTitle')}</h3>
    <p class="spotify-modal-desc" style="color:var(--color-danger,#e55)">${esc(msg)}</p>
    <div class="spotify-modal-btns">
      <button class="btn spotify-connect-btn btn-sm" onclick="initiateSpotifyAuth()">${t('ui.retry')}</button>
      <button class="btn btn-ghost btn-sm" onclick="closeSpotifyModal()">${t('ui.close')}</button>
    </div>`;
  document.getElementById('spotify-modal').classList.remove('hidden');
}

// ============================================================
// LAST.FM INTEGRATION
// Polls user.getrecenttracks every 30s. Always shows the most recent track;
// uses @attr.nowplaying to distinguish "now playing" from "last played".
// Works with any service the user has connected to Last.fm (Spotify,
// Apple Music, Tidal, etc.) via scrobbling.
// ============================================================

const LASTFM_API_KEY  = '80b47bbd69a91cddc6d615d8078a86d2';
const LASTFM_API_BASE = 'https://ws.audioscrobbler.com/2.0/';
const LASTFM_SVG_SMALL = `<svg viewBox="0 0 24 24" width="12" height="12" fill="#d51007"><path d="M10.584 17.21l-.88-2.392s-1.43 1.594-3.573 1.594c-1.897 0-3.244-1.649-3.244-4.288 0-3.382 1.704-4.591 3.381-4.591 2.42 0 3.189 1.567 3.849 3.574l.88 2.749c.88 2.666 2.529 4.81 7.285 4.81 3.409 0 5.718-1.044 5.718-3.793 0-2.227-1.265-3.381-3.63-3.931l-1.758-.385c-1.21-.275-1.567-.77-1.567-1.595 0-.934.742-1.484 1.952-1.484 1.32 0 2.034.495 2.144 1.677l2.749-.33c-.22-2.474-1.924-3.492-4.729-3.492-2.474 0-4.893.935-4.893 3.932 0 1.87.907 3.051 3.189 3.601l1.87.44c1.402.33 1.869.907 1.869 1.704 0 1.017-.99 1.43-2.86 1.43-2.776 0-3.93-1.457-4.59-3.464l-.907-2.75c-1.155-3.573-2.997-4.893-6.653-4.893C2.144 5.333 0 7.89 0 12.233c0 4.18 2.144 6.434 5.993 6.434 3.106 0 4.591-1.457 4.591-1.457z"/></svg>`;
const LASTFM_SVG_LARGE = `<svg class="lastfm-modal-logo" viewBox="0 0 24 24" width="40" height="40" fill="#d51007"><path d="M10.584 17.21l-.88-2.392s-1.43 1.594-3.573 1.594c-1.897 0-3.244-1.649-3.244-4.288 0-3.382 1.704-4.591 3.381-4.591 2.42 0 3.189 1.567 3.849 3.574l.88 2.749c.88 2.666 2.529 4.81 7.285 4.81 3.409 0 5.718-1.044 5.718-3.793 0-2.227-1.265-3.381-3.63-3.931l-1.758-.385c-1.21-.275-1.567-.77-1.567-1.595 0-.934.742-1.484 1.952-1.484 1.32 0 2.034.495 2.144 1.677l2.749-.33c-.22-2.474-1.924-3.492-4.729-3.492-2.474 0-4.893.935-4.893 3.932 0 1.87.907 3.051 3.189 3.601l1.87.44c1.402.33 1.869.907 1.869 1.704 0 1.017-.99 1.43-2.86 1.43-2.776 0-3.93-1.457-4.59-3.464l-.907-2.75c-1.155-3.573-2.997-4.893-6.653-4.893C2.144 5.333 0 7.89 0 12.233c0 4.18 2.144 6.434 5.993 6.434 3.106 0 4.591-1.457 4.591-1.457z"/></svg>`;

let lastfmPollTimer = null;

function isLastfmConnected() {
  return !!localStorage.getItem('lastfm_username');
}

function disconnectLastfm() {
  stopLastfmPolling();
  clearSpotifyTrackFromRoom();
  localStorage.removeItem('lastfm_username');
  updateLastfmButton();
  closeLastfmModal();
}

async function connectLastfm() {
  const input    = document.getElementById('lastfm-username-input');
  const errEl    = document.getElementById('lastfm-input-error');
  const username = input?.value.trim();
  if (!username) return;
  if (errEl) errEl.textContent = '';
  try {
    const res  = await fetch(`${LASTFM_API_BASE}?method=user.getinfo&user=${encodeURIComponent(username)}&api_key=${LASTFM_API_KEY}&format=json`);
    const data = await res.json();
    if (data.error) {
      if (errEl) errEl.textContent = t('lf.notFound');
      return;
    }
    localStorage.setItem('lastfm_username', data.user.name);
    startLastfmPolling();
    updateLastfmButton();
    openLastfmModal();
  } catch (e) {
    if (errEl) errEl.textContent = t('lf.netError');
  }
}

async function fetchLastfmNowPlaying() {
  const username = localStorage.getItem('lastfm_username');
  if (!username) return;
  try {
    const res  = await fetch(`${LASTFM_API_BASE}?method=user.getrecenttracks&user=${encodeURIComponent(username)}&api_key=${LASTFM_API_KEY}&format=json&limit=1`);
    const data = await res.json();
    if (data.error) {
      if (data.error === 6) {
        localStorage.removeItem('lastfm_username');
        updateLastfmButton();
      }
      clearSpotifyTrackFromRoom();
      return;
    }
    const tracks = data.recenttracks?.track;
    const track  = Array.isArray(tracks) ? tracks[0] : tracks;
    if (track) {
      const img       = track.image?.find(i => i.size === 'medium')?.['#text'] || '';
      const isPlaying = track?.['@attr']?.nowplaying === 'true';
      updateSpotifyTrackInRoom({
        title:     track.name,
        artist:    track.artist['#text'],
        albumArt:  img.startsWith('http') ? img : null,
        source:    'lastfm',
        isPlaying,
      });
    } else {
      clearSpotifyTrackFromRoom();
    }
  } catch (e) {
    console.error('Last.fm fetch error:', e);
  }
}

function startLastfmPolling() {
  stopLastfmPolling();
  fetchLastfmNowPlaying();
  lastfmPollTimer = setInterval(fetchLastfmNowPlaying, 30000);
}

function stopLastfmPolling() {
  clearInterval(lastfmPollTimer);
  lastfmPollTimer = null;
}

function openLastfmModal() {
  const card = document.getElementById('lastfm-modal-card');
  if (!card) return;
  const username = localStorage.getItem('lastfm_username');
  if (username) {
    const raw   = spotifyTracksData[localUid];
    const track = raw?.source === 'lastfm' ? raw : null;
    const trackLabel = track?.isPlaying ? t('lf.now') : t('lf.last');
    const trackHTML = track
      ? `<div class="lastfm-modal-track">
          ${track.albumArt ? `<img class="lastfm-modal-art" src="${esc(track.albumArt)}" alt="">` : ''}
          <div style="min-width:0">
            <div class="lastfm-modal-track-label">${trackLabel}</div>
            <div class="lastfm-modal-track-title">${esc(track.title)}</div>
            <div class="lastfm-modal-track-artist">${esc(track.artist)}</div>
          </div>
        </div>`
      : `<p class="lastfm-modal-desc">${t('lf.none')}</p>`;
    card.innerHTML = `
      ${LASTFM_SVG_LARGE}
      <div class="lastfm-modal-connected">● ${t('lf.as', { name: esc(username) })}</div>
      ${trackHTML}
      <div class="lastfm-modal-btns">
        <button class="btn btn-ghost btn-sm" onclick="disconnectLastfm()">${t('ui.disconnect')}</button>
        <button class="btn btn-primary btn-sm" onclick="closeLastfmModal()">${t('ui.close')}</button>
      </div>`;
  } else {
    card.innerHTML = `
      ${LASTFM_SVG_LARGE}
      <h3 class="lastfm-modal-title">${t('lf.connectTitle')}</h3>
      <p class="lastfm-modal-desc">${t('lf.desc')}</p>
      <input id="lastfm-username-input" class="lastfm-username-input" type="text" placeholder="${t('lf.placeholder')}" autocomplete="off" onkeydown="if(event.key==='Enter')connectLastfm()">
      <span id="lastfm-input-error" class="lastfm-input-error"></span>
      <div class="lastfm-modal-btns">
        <button class="btn lastfm-connect-btn btn-sm" onclick="connectLastfm()">${t('lf.connect')}</button>
        <button class="btn btn-ghost btn-sm" onclick="closeLastfmModal()">${t('ui.cancel')}</button>
      </div>`;
    setTimeout(() => document.getElementById('lastfm-username-input')?.focus(), 50);
  }
  document.getElementById('lastfm-modal').classList.remove('hidden');
}

function closeLastfmModal() {
  document.getElementById('lastfm-modal')?.classList.add('hidden');
}

function lastfmModalBackdropClick(e) {
  if (e.target === document.getElementById('lastfm-modal')) closeLastfmModal();
}

function updateLastfmButton() {
  const btn = document.getElementById('lastfm-btn');
  if (!btn) return;
  btn.classList.toggle('lastfm-active', isLastfmConnected());
  btn.title = isLastfmConnected()
    ? `Last.fm: ${localStorage.getItem('lastfm_username')}`
    : t('lf.connectTitle');
}

function notify(title, body) {
  if (!notifEnabled || Notification.permission !== 'granted') return;
  if (!document.hidden && document.hasFocus()) return;
  playNotifSound();
  try { new Notification(title, { body, tag: 'virusgame' }); } catch (_) {}
}

// ============================================================
// DECK — 68 cards: 21 organs, 17 viruses, 20 medicines, 10 treatments
// ============================================================

function createDeck() {
  const deck = [];
  let n = 0;
  const add = (type, color, kind) => deck.push(kind
    ? { id: 'c' + (n++), type, kind }
    : { id: 'c' + (n++), type, color });
  for (const color of COLORS) {
    for (let i = 0; i < 5; i++) add('organ', color);
    for (let i = 0; i < 4; i++) add('virus', color);
    for (let i = 0; i < 4; i++) add('medicine', color);
  }
  add('organ', 'multi');
  add('virus', 'multi');
  for (let i = 0; i < 4; i++) add('medicine', 'multi');
  for (const [kind, t] of Object.entries(TREATMENTS)) {
    for (let i = 0; i < t.count; i++) add('treatment', null, kind);
  }
  return deck;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Draws cards into `hand` until it holds `upTo` cards.
// When the draw pile runs out, the discard pile is shuffled back in.
// `g` is a mutable { drawPile, discardPile } object.
function refillHand(g, hand, upTo) {
  while (hand.length < upTo) {
    if (!g.drawPile.length) {
      if (!g.discardPile.length) break;
      g.drawPile = shuffle(g.discardPile);
      g.discardPile = [];
    }
    hand.push(g.drawPile.pop());
  }
  return hand;
}

// ============================================================
// RULE HELPERS
// ============================================================

// A virus/medicine fits an organ when the colours match; multicolour fits anything.
function colorMatches(cardColor, organColor) {
  return cardColor === 'multi' || organColor === 'multi' || cardColor === organColor;
}

function hasColor(body, color) {
  return (body || []).some(s => s.organ.color === color);
}

// Immune = 2 medicines on the organ, or the "immune" mark it gets in the
// Vacunado/Inmune modes (where the two medicines go back to the discard pile)
function isImmune(slot)   { return !!slot.immune || slot.medicines.length >= 2; }
function isInfected(slot) { return slot.viruses.length > 0; }

function slotState(slot) {
  if (isImmune(slot)) return 'immune';
  if (slot.medicines.length === 1) return 'vaccinated';
  if (isInfected(slot)) return 'infected';
  return 'free';
}

function healthyCount(body) {
  return (body || []).filter(s => !isInfected(s)).length;
}

// The room's win mode, defaulting to the classic rules
function winMode(state) {
  return WIN_MODES[state?.winMode] ? state.winMode : 'healthy';
}

// How many organs already count towards the goal of this mode:
// healthy = no virus, vaccinated = at least 1 medicine, immune = 2 medicines
function progressCount(body, mode = 'healthy') {
  return (body || []).filter(s =>
    mode === 'immune'     ? isImmune(s) :
    mode === 'vaccinated' ? (isImmune(s) || s.medicines.length >= 1) :
                            !isInfected(s)
  ).length;
}

// Win: four organs of different colours that meet the mode's goal (the rules never
// allow repeated colours, so any four — the multicolour one included — will do).
function hasWon(body, mode = 'healthy') {
  return progressCount(body, mode) >= ORGANS_TO_WIN;
}

function playerName(state, pid) {
  return state.players.find(p => p.id === pid)?.name || '?';
}

function cardName(card) {
  if (!card) return '?';
  if (card.type === 'organ')    return ORGAN_NAME[card.color];
  if (card.type === 'virus')    return card.color === 'multi' ? t('card.virusMulti') : t('card.virus', { c: COLOR_NAME[card.color] });
  if (card.type === 'medicine') return card.color === 'multi' ? t('card.medMulti') : t('card.med', { c: COLOR_NAME[card.color] });
  return TREATMENTS[card.kind]?.name || '?';
}

// Short label printed at the bottom of a card
function cardShortName(card) {
  if (card.type === 'organ')     return card.color === 'multi' ? t('card.wild') : ORGAN_NAME[card.color];
  if (card.type === 'treatment') return TREATMENTS[card.kind]?.name || '?';
  return COLOR_NAME[card.color];
}

// "su Corazón" when it is the actor's own organ, "el Corazón de Ana" otherwise
function organRef(state, actorId, pid, organ) {
  return { c: organ.color, n: pid === actorId ? null : playerName(state, pid) };
}

// Every legal place a contagion can send the actor's viruses: each infected organ
// passes its virus to a different free (no virus, no medicine) organ of another
// player with a matching colour. Uses bipartite matching to move as many as possible.
function contagionPlan(bodies, uid, playerIds) {
  const sources = (bodies[uid] || []).filter(s => s.viruses.length === 1);
  const targets = [];
  for (const pid of playerIds) {
    if (pid === uid) continue;
    for (const s of bodies[pid] || []) {
      if (!s.viruses.length && !s.medicines.length && !isImmune(s)) targets.push({ pid, slot: s });
    }
  }
  const matchT = new Array(targets.length).fill(-1);
  const fits = (si, ti) => colorMatches(sources[si].viruses[0].color, targets[ti].slot.organ.color);
  function tryAssign(si, seen) {
    for (let ti = 0; ti < targets.length; ti++) {
      if (seen[ti] || !fits(si, ti)) continue;
      seen[ti] = true;
      if (matchT[ti] === -1 || tryAssign(matchT[ti], seen)) { matchT[ti] = si; return true; }
    }
    return false;
  }
  sources.forEach((_, si) => tryAssign(si, []));
  return matchT
    .map((si, ti) => si === -1 ? null : { fromOid: sources[si].organ.id, toPid: targets[ti].pid, toOid: targets[ti].slot.organ.id })
    .filter(Boolean);
}

// After a transplant both players must still have no repeated colours
function canSwapOrgans(bodyA, slotA, bodyB, slotB) {
  const cA = slotA.organ.color, cB = slotB.organ.color;
  if (cA === cB) return true;
  return !hasColor(bodyA, cB) && !hasColor(bodyB, cA);
}

// ============================================================
// LEGAL MOVES
//
// A move is a plain object:
//   { kind:'organ',      cid }
//   { kind:'virus',      cid, pid, oid }       pid/oid = target player / organ card id
//   { kind:'medicine',   cid, pid, oid }
//   { kind:'thief',      cid, pid, oid }
//   { kind:'transplant', cid, a:{pid,oid}, b:{pid,oid} }
//   { kind:'contagion',  cid }
//   { kind:'glove',      cid }
//   { kind:'error',      cid, pid }
//   { kind:'discard',    cids:[...] }
//   { kind:'pass' }                            only when the hand is empty (after a latex glove)
// ============================================================

function legalMoves(state, uid) {
  const hand   = state.hands?.[uid] || [];
  const bodies = state.bodies || {};
  const mine   = bodies[uid] || [];
  const allIds = state.players.map(p => p.id);
  const others = allIds.filter(id => id !== uid);
  const moves  = [];

  if (!hand.length) return [{ kind: 'pass' }];

  for (const card of hand) {
    const cid = card.id;
    if (card.type === 'organ') {
      if (!hasColor(mine, card.color)) moves.push({ kind: 'organ', cid });

    } else if (card.type === 'virus') {
      for (const pid of others) {
        for (const s of bodies[pid] || []) {
          if (!isImmune(s) && colorMatches(card.color, s.organ.color)) {
            moves.push({ kind: 'virus', cid, pid, oid: s.organ.id });
          }
        }
      }

    } else if (card.type === 'medicine') {
      for (const s of mine) {
        if (!isImmune(s) && colorMatches(card.color, s.organ.color)) {
          moves.push({ kind: 'medicine', cid, pid: uid, oid: s.organ.id });
        }
      }

    } else if (card.kind === 'thief') {
      for (const pid of others) {
        for (const s of bodies[pid] || []) {
          if (!isImmune(s) && !hasColor(mine, s.organ.color)) {
            moves.push({ kind: 'thief', cid, pid, oid: s.organ.id });
          }
        }
      }

    } else if (card.kind === 'transplant') {
      for (let i = 0; i < allIds.length; i++) {
        for (let j = i + 1; j < allIds.length; j++) {
          const pa = allIds[i], pb = allIds[j];
          const ba = bodies[pa] || [], bb = bodies[pb] || [];
          for (const sa of ba) {
            if (isImmune(sa)) continue;
            for (const sb of bb) {
              if (isImmune(sb)) continue;
              if (canSwapOrgans(ba, sa, bb, sb)) {
                moves.push({ kind: 'transplant', cid, a: { pid: pa, oid: sa.organ.id }, b: { pid: pb, oid: sb.organ.id } });
              }
            }
          }
        }
      }

    } else if (card.kind === 'contagion') {
      if (contagionPlan(bodies, uid, allIds).length) moves.push({ kind: 'contagion', cid });

    } else if (card.kind === 'glove') {
      if (others.length) moves.push({ kind: 'glove', cid });

    } else if (card.kind === 'error') {
      for (const pid of others) moves.push({ kind: 'error', cid, pid });
    }
  }
  // Guided first game: only the move the lesson asks for (tutorial.js)
  if (LOCAL_GAME && uid === localUid && typeof tutorialFilter === 'function') return tutorialFilter(moves);
  return moves;
}

// Stable text key for comparing moves (transplant pairs are order-independent)
function moveKey(m) {
  if (m.kind === 'transplant') {
    const ends = [`${m.a.pid}:${m.a.oid}`, `${m.b.pid}:${m.b.oid}`].sort();
    return `transplant|${m.cid}|${ends.join('|')}`;
  }
  if (m.kind === 'discard') return `discard|${[...m.cids].sort().join(',')}`;
  return [m.kind, m.cid || '', m.pid || '', m.oid || ''].join('|');
}

function isMoveLegal(state, uid, move) {
  const hand = state.hands?.[uid] || [];
  if (move.kind === 'discard') {
    const cids = move.cids || [];
    return cids.length >= 1 && cids.length <= HAND_SIZE &&
      new Set(cids).size === cids.length &&
      cids.every(cid => hand.some(c => c.id === cid));
  }
  const key = moveKey(move);
  return legalMoves(state, uid).some(m => moveKey(m) === key);
}

// ============================================================
// APPLYING A MOVE
// ============================================================

const clone = obj => JSON.parse(JSON.stringify(obj));

// Applies the card effect of `move` to the mutable game `g`
// ({ hands, bodies, drawPile, discardPile }). Returns the log line and the organs
// it touched (used to flash them on screen). Shared by real moves and bot look-ahead.
function applyEffect(state, g, uid, move) {
  const name = playerName(state, uid);
  const hand = g.hands[uid] || (g.hands[uid] = []);
  const allIds = state.players.map(p => p.id);
  const touched = [];
  let msg = '';
  // What fx.js needs to animate this move on every screen (stored on lastAction.fx):
  //   effect — what happened, target — the organ/player hit, moves — organs or viruses
  //   that travelled from one slot ('pid|oid') to another
  const fx = { effect: move.kind };

  const takeFromHand = cid => {
    const i = hand.findIndex(c => c.id === cid);
    return i >= 0 ? hand.splice(i, 1)[0] : null;
  };
  const bodyOf   = pid => g.bodies[pid] || (g.bodies[pid] = []);
  const findSlot = (pid, oid) => bodyOf(pid).find(s => s.organ.id === oid);
  const removeSlot = (pid, oid) => {
    const b = bodyOf(pid);
    const i = b.findIndex(s => s.organ.id === oid);
    return i >= 0 ? b.splice(i, 1)[0] : null;
  };
  const discard = (...cards) => g.discardPile.push(...cards.filter(Boolean));

  switch (move.kind) {
    case 'organ': {
      const card = takeFromHand(move.cid);
      bodyOf(uid).push({ organ: card, viruses: [], medicines: [] });
      touched.push(`${uid}|${card.id}`);
      fx.target = { pid: uid, color: card.color };
      msg = L('log.organ', { a: name, o: card.color });
      break;
    }
    case 'virus': {
      const card = takeFromHand(move.cid);
      const slot = findSlot(move.pid, move.oid);
      const ref  = organRef(state, uid, move.pid, slot.organ);
      fx.target = { pid: move.pid, color: slot.organ.color };
      fx.virus  = card.color;
      if (slot.medicines.length === 1) {
        discard(slot.medicines.pop(), card);
        fx.effect = 'killVaccine';
        msg = L('log.killVaccine', { a: name, r: ref });
      } else if (slot.viruses.length >= 1) {
        removeSlot(move.pid, move.oid);
        discard(slot.organ, ...slot.viruses, card);
        fx.effect = 'destroy';
        msg = L('log.destroy', { a: name, r: ref });
      } else {
        slot.viruses.push(card);
        fx.effect = 'infect';
        msg = L('log.infect', { a: name, r: ref });
      }
      touched.push(`${move.pid}|${move.oid}`);
      break;
    }
    case 'medicine': {
      const card = takeFromHand(move.cid);
      const slot = findSlot(uid, move.oid);
      const ref  = organRef(state, uid, uid, slot.organ);
      fx.target = { pid: uid, color: slot.organ.color };
      if (slot.viruses.length) {
        discard(slot.viruses.pop(), card);
        fx.effect = 'cure';
        msg = L('log.cure', { a: name, r: ref });
      } else if (!slot.medicines.length) {
        slot.medicines.push(card);
        fx.effect = 'vaccinate';
        msg = L('log.vaccinate', { a: name, r: ref });
      } else {
        slot.medicines.push(card);
        fx.effect = 'immunize';
        // In the Vacunado/Inmune modes the medicines would otherwise pile up on immune
        // organs until none are left to play and the game can't end, so the organ keeps
        // an "immune" mark and both medicines go back into circulation.
        if (winMode(state) !== 'healthy') {
          discard(...slot.medicines.splice(0));
          slot.immune = true;
        }
        msg = L('log.immunize', { a: name, r: ref });
      }
      touched.push(`${uid}|${move.oid}`);
      break;
    }
    case 'thief': {
      discard(takeFromHand(move.cid));
      const slot = removeSlot(move.pid, move.oid);
      const ref  = organRef(state, uid, move.pid, slot.organ);
      bodyOf(uid).push(slot);
      touched.push(`${uid}|${move.oid}`);
      fx.effect = 'steal';
      fx.target = { pid: move.pid, color: slot.organ.color };
      fx.moves  = [{ from: `${move.pid}|${move.oid}`, to: `${uid}|${move.oid}`, color: slot.organ.color }];
      msg = L('log.steal', { a: name, r: ref });
      break;
    }
    case 'transplant': {
      discard(takeFromHand(move.cid));
      const refA = organRef(state, uid, move.a.pid, findSlot(move.a.pid, move.a.oid).organ);
      const refB = organRef(state, uid, move.b.pid, findSlot(move.b.pid, move.b.oid).organ);
      const sa = removeSlot(move.a.pid, move.a.oid);
      const sb = removeSlot(move.b.pid, move.b.oid);
      bodyOf(move.a.pid).push(sb);
      bodyOf(move.b.pid).push(sa);
      touched.push(`${move.a.pid}|${move.b.oid}`, `${move.b.pid}|${move.a.oid}`);
      fx.effect = 'transplant';
      fx.a = { pid: move.a.pid, color: sa.organ.color };
      fx.b = { pid: move.b.pid, color: sb.organ.color };
      fx.moves = [
        { from: `${move.a.pid}|${move.a.oid}`, to: `${move.b.pid}|${move.a.oid}`, color: sa.organ.color },
        { from: `${move.b.pid}|${move.b.oid}`, to: `${move.a.pid}|${move.b.oid}`, color: sb.organ.color }
      ];
      msg = L('log.transplant', { a: name, r: refA, r2: refB });
      break;
    }
    case 'contagion': {
      discard(takeFromHand(move.cid));
      const plan = contagionPlan(g.bodies, uid, allIds);
      const victims = [];
      fx.effect = 'contagion';
      fx.moves = [];
      for (const step of plan) {
        const from = findSlot(uid, step.fromOid);
        const to   = findSlot(step.toPid, step.toOid);
        const virus = from.viruses.pop();
        to.viruses.push(virus);
        fx.moves.push({ from: `${uid}|${step.fromOid}`, to: `${step.toPid}|${step.toOid}`, color: virus.color });
        touched.push(`${uid}|${step.fromOid}`, `${step.toPid}|${step.toOid}`);
        const vn = playerName(state, step.toPid);
        if (!victims.includes(vn)) victims.push(vn);
      }
      msg = L('log.contagion', { a: name, n: plan.length, v: victims });
      break;
    }
    case 'glove': {
      discard(takeFromHand(move.cid));
      for (const pid of allIds) {
        if (pid === uid) continue;
        discard(...(g.hands[pid] || []));
        g.hands[pid] = [];
      }
      msg = L('log.glove', { a: name });
      break;
    }
    case 'error': {
      discard(takeFromHand(move.cid));
      const mine = bodyOf(uid), theirs = bodyOf(move.pid);
      g.bodies[uid] = theirs;
      g.bodies[move.pid] = mine;
      fx.target = { pid: move.pid };
      for (const s of g.bodies[uid])      touched.push(`${uid}|${s.organ.id}`);
      for (const s of g.bodies[move.pid]) touched.push(`${move.pid}|${s.organ.id}`);
      msg = L('log.error', { a: name, b: playerName(state, move.pid) });
      break;
    }
    case 'discard': {
      for (const cid of move.cids) discard(takeFromHand(cid));
      fx.count = move.cids.length;
      fx.cids  = [...move.cids];
      // Turn timer ran out (extras.js): the game threw one card away for them
      if (move.timeout) { msg = L('log.timeoutDiscard', { a: name }); break; }
      msg =L(move.cids.length > 1 ? 'log.discardN' : 'log.discard1', { a: name, n: move.cids.length });
      break;
    }
    case 'pass': {
      if (move.timeout) { msg = L('log.timeoutPass', { a: name }); break; }
      msg = L('log.pass', { a: name });
      break;
    }
  }
  return { msg, touched, fx };
}

// Builds the full Firestore update for `uid` playing `move`:
// apply the effect, refill the hand to 3, check for a winner, pass the turn.
function buildMoveUpdate(state, uid, move) {
  const g = {
    hands:       clone(state.hands || {}),
    bodies:      clone(state.bodies || {}),
    drawPile:    [...(state.drawPile || [])],
    discardPile: [...(state.discardPile || [])]
  };
  const playedCard = move.cid ? (state.hands?.[uid] || []).find(c => c.id === move.cid) : null;
  const { msg, touched, fx } = applyEffect(state, g, uid, move);

  refillHand(g, g.hands[uid], HAND_SIZE);

  const players = state.players.map(p => ({ ...p, cardCount: (g.hands[p.id] || []).length }));
  let log = addLog(state.log, msg);

  const update = {
    hands:       g.hands,
    bodies:      g.bodies,
    drawPile:    g.drawPile,
    discardPile: g.discardPile,
    players,
    lastAction: {
      id:      Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      by:      uid,
      kind:    move.kind,
      card:    playedCard || null,
      touched,
      fx,
      text:    msg
    },
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  };

  // Winner check — the player who moved gets priority, then everyone in turn order
  // (a transplant or medical error can complete someone else's body).
  const n = players.length;
  const start = state.players.findIndex(p => p.id === uid);
  let winner = null;
  for (let k = 0; k < n; k++) {
    const p = players[(start + k) % n];
    if (hasWon(g.bodies[p.id], winMode(state))) { winner = p; break; }
  }

  // Match counts for the awards on the winner screen (G4)
  update.stats = bumpMatchStats(state.stats, uid, fx);

  if (winner) {
    log = addLog(log, L('log.win', { a: winner.name, m: winMode(state) }));
    Object.assign(update, {
      status: 'ended',
      winner: winner.id,
      winnerName: winner.name,
      winnerReason: 'body',
      series: addSeriesWin(state.series, winner.name)
    });
  } else {
    update.currentPlayerIndex = (state.currentPlayerIndex + 1) % n;
    update.turnStartedAt = firebase.firestore.FieldValue.serverTimestamp(); // for the turn timer (B2)
  }
  update.log = log;
  return update;
}

// ---- Match counts (G4) ----
// Stored on the room as stats[pid] = { plays, viruses, destroyed, cured, meds, stolen,
// tricks, hits }. Reset when a new game starts.
function bumpMatchStats(stats, uid, fx) {
  const s = clone(stats || {});
  const me = s[uid] || (s[uid] = {});
  const add = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
  const e = fx?.effect;
  add(me, 'plays');
  if (e === 'infect' || e === 'destroy' || e === 'killVaccine') add(me, 'viruses');
  if (e === 'destroy') add(me, 'destroyed');
  if (e === 'cure') add(me, 'cured');
  if (e === 'cure' || e === 'vaccinate' || e === 'immunize') add(me, 'meds');
  if (e === 'steal') add(me, 'stolen');
  if (['transplant', 'contagion', 'glove', 'error'].includes(e)) add(me, 'tricks');
  // whoever got hurt
  const victims = new Set();
  if (['infect', 'destroy', 'killVaccine', 'steal'].includes(e) && fx.target?.pid && fx.target.pid !== uid) victims.add(fx.target.pid);
  if (e === 'contagion') for (const m of fx.moves || []) victims.add(m.to.split('|')[0]);
  for (const v of victims) add(s[v] || (s[v] = {}), 'hits');
  return s;
}

// Running score across rematches in the same room, keyed by player name (G4)
function addSeriesWin(series, name) {
  const s = { ...(series || {}) };
  if (name) s[name] = (s[name] || 0) + 1;
  return s;
}

// Runs a move for `actorId` (the local player or, on the host, a bot) inside a
// transaction so it is checked against the freshest state before it is written.
async function runMove(actorId, move) {
  if (LOCAL_GAME) return runLocalMove(actorId, move);
  const ref = db.collection(ROOMS).doc(currentRoomId);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const state = snap.data();
    if (state.status !== 'playing') return false;
    if (state.players[state.currentPlayerIndex]?.id !== actorId) return false;
    if (!isMoveLegal(state, actorId, move)) return false;
    tx.update(ref, buildMoveUpdate(state, actorId, move));
    return true;
  });
}

// ---- Local games (the guided first game, tutorial.js) ----
// The game state lives only in memory: moves are applied here and the screen is
// redrawn, nothing is written to Firestore.
let LOCAL_GAME = false;

function runLocalMove(actorId, move) {
  const state = roomState;
  if (!state || state.status !== 'playing') return false;
  if (state.players[state.currentPlayerIndex]?.id !== actorId) return false;
  if (!isMoveLegal(state, actorId, move)) return false;
  if (typeof tutorialAllows === 'function' && !tutorialAllows(state, actorId, move)) return false;
  const update = buildMoveUpdate(state, actorId, move);
  delete update.lastActivity;
  delete update.turnStartedAt;
  roomState = { ...state, ...update };
  if (typeof tutorialAfterMove === 'function') tutorialAfterMove(actorId, move);
  setTimeout(() => { if (LOCAL_GAME && roomState) onRoomUpdate(roomState); }, 0);
  return true;
}

// ============================================================
// STANDINGS / WINNER BY VOTE
// ============================================================

function computeStandings(state) {
  return (state.players || [])
    .map(p => {
      const body = state.bodies?.[p.id] || [];
      return {
        id: p.id,
        name: p.name,
        progress: progressCount(body, winMode(state)),
        healthy: healthyCount(body),
        organs: body.length,
        infected: body.filter(isInfected).length
      };
    })
    .sort((a, b) => b.progress - a.progress || b.healthy - a.healthy || b.organs - a.organs || a.infected - b.infected);
}

function determineWinner(state) {
  const s = computeStandings(state)[0];
  if (!s) return { winner: null, winnerName: null, winCondition: 'healthy' };
  return { winner: s.id, winnerName: s.name, winCondition: 'healthy' };
}

// ============================================================
// NOTIFICATIONS (game-specific triggers)
// ============================================================

function checkNotifications(state) {
  const prev = prevNotifState;
  prevNotifState = {
    status: state.status,
    currentPlayerIndex: state.currentPlayerIndex,
    lastActionId: state.lastAction?.id || null
  };
  if (!prev) return;

  if (prev.status === 'lobby' && state.status === 'playing') {
    const first = state.players[state.currentPlayerIndex];
    notify(t('nt.started'), t('nt.first', { name: first?.name || '?' }));
    return;
  }
  if (prev.status !== 'ended' && state.status === 'ended') {
    const won = state.winner === localUid;
    notify(won ? t('nt.won') : t('nt.over'),
           won ? t('nt.congrats') : t('nt.whoWon', { name: state.winnerName || '?' }));
    return;
  }
  if (state.status !== 'playing') return;

  // Someone else's card hit one of my organs
  const la = state.lastAction;
  if (la && la.id !== prev.lastActionId && la.by !== localUid &&
      (la.touched || []).some(k => k.startsWith(localUid + '|'))) {
    notify(t('nt.attacked'), logText(la.text));
    return;
  }
  if (prev.currentPlayerIndex !== state.currentPlayerIndex &&
      state.players[state.currentPlayerIndex]?.id === localUid) {
    notify(t('nt.yourTurn'), t('nt.yourTurnBody'));
  }
}

// ============================================================
// RENDER HELPERS — cards and bodies
// ============================================================

// ---- Organ faces (idea R2) ----
// Each organ wears a face that shows how it is doing:
//   happy (healthy / vaccinated), sick (infected), cool (immune, sunglasses),
//   scared (you are holding a virus that can hit it).
// Faces are drawn around (0,0) and placed on each organ's widest part.
const FACE_SPOT = { red: [24, 21, 1], blue: [24, 23, .95], green: [27, 30, .95], yellow: [24, 24, .78], multi: [24, 24, 1] };
const FACE_INK  = '#1b1030';
const FACES = {
  happy:  `<circle cx="-5" cy="-2" r="2.2"/><circle cx="5" cy="-2" r="2.2"/>
           <path d="M-4 3q4 4 8 0" fill="none" stroke="${FACE_INK}" stroke-width="1.9" stroke-linecap="round"/>`,
  sick:   `<path d="M-7.5-4l4.5 2M7.5-4l-4.5 2" stroke="${FACE_INK}" stroke-width="1.7" stroke-linecap="round"/>
           <circle cx="-5" cy="0" r="1.6"/><circle cx="5" cy="0" r="1.6"/>
           <path d="M-4.5 6q2.2-2.4 4.5 0t4.5 0" fill="none" stroke="${FACE_INK}" stroke-width="1.7" stroke-linecap="round"/>
           <path d="M9.5-9c1.3 2 2 3.1 2 4a2 2 0 0 1-4 0c0-.9.7-2 2-4z" fill="#7fd3ff"/>`,
  cool:   `<rect x="-9" y="-5" width="7.6" height="5" rx="2.2"/><rect x="1.4" y="-5" width="7.6" height="5" rx="2.2"/>
           <path d="M-1.4-3.4h2.8" stroke="${FACE_INK}" stroke-width="1.6"/>
           <path d="M-6.5-4l2-1" stroke="#fff" stroke-width="1" stroke-linecap="round" opacity=".7"/>
           <path d="M-3 4q3.5 2.5 6.5-.5" fill="none" stroke="${FACE_INK}" stroke-width="1.8" stroke-linecap="round"/>`,
  scared: `<circle cx="-5" cy="-2" r="3" fill="#fff"/><circle cx="5" cy="-2" r="3" fill="#fff"/>
           <circle cx="-5" cy="-1.6" r="1.3"/><circle cx="5" cy="-1.6" r="1.3"/>
           <ellipse cx="0" cy="5" rx="2.4" ry="3"/>`
};
function faceSVG(face, color) {
  if (!face || !FACES[face]) return '';
  const [x, y, s] = FACE_SPOT[color] || FACE_SPOT.multi;
  return `<g class="organ-face face-${face}" transform="translate(${x} ${y}) scale(${s})" fill="${FACE_INK}">${FACES[face]}</g>`;
}

function iconSVG(type, color, cls = '', face = null) {
  const fill = color === 'multi' ? 'url(#vg-rainbow)' : COLOR_HEX[color];
  let inner;
  if (type === 'organ') {
    inner = color === 'multi'
      // multicolour organ: the four organs in a 2×2 grid
      ? COLORS.map((c, i) =>
          `<g transform="translate(${(i % 2) * 24} ${Math.floor(i / 2) * 24}) scale(.5)" fill="${COLOR_HEX[c]}">${ORGAN_PATHS[c]}</g>`
        ).join('') + (face ? `<circle cx="24" cy="24" r="10" fill="#fbfbf7" stroke="${FACE_INK}" stroke-width="1"/>` : '')
      : `<g fill="${fill}">${ORGAN_PATHS[color]}</g>`;
    inner += faceSVG(face, color);
  } else if (type === 'virus') {
    inner = `<g fill="${fill}" stroke="${fill}">${VIRUS_PATH}</g>`;
  } else {
    inner = `<g fill="${fill}" stroke="${fill}">${MEDICINE_PATH}</g>`;
  }
  return `<svg class="vicon ${cls}" viewBox="0 0 48 48" aria-hidden="true">${inner}</svg>`;
}

function cardHTML(card, extraCls = '', attrs = '') {
  if (!card) return '';
  const t = card.type;
  const art = t === 'treatment'
    ? `<span class="vc-emoji">${TREATMENTS[card.kind]?.icon || '?'}</span>`
    : iconSVG(t, card.color, '', t === 'organ' ? 'happy' : null);
  const colorCls = t === 'treatment' ? 'c-none' : `c-${card.color}`;
  // Y3: viruses and medicines only differ by colour, so with the colour-blind switch on
  // they also show the shape of the organ they match (hidden otherwise, via CSS)
  const cbMark = (t === 'virus' || t === 'medicine') && card.color !== 'multi'
    ? `<span class="cb-mark">${iconSVG('organ', card.color)}</span>` : '';
  return `<div class="vcard vc-${t} ${colorCls} ${extraCls}" ${attrs} title="${esc(cardName(card))}">
    ${cbMark}
    <span class="vc-type">${TYPE_LABEL[t]}</span>
    <span class="vc-art">${art}</span>
    <span class="vc-name">${esc(cardShortName(card))}</span>
  </div>`;
}

// Draws one player's body: a slot per colour (empty ones are faint placeholders),
// plus the multicolour organ when they have it.
//   opts.targets — Set of 'pid|oid' keys that can be clicked right now
//   opts.picked  — 'pid|oid' already chosen (first organ of a transplant)
function bodyHTML(state, pid, opts = {}) {
  const body = state.bodies?.[pid] || [];
  // Holding a virus? Then every organ it can hit looks scared.
  const held = selCid && (state.hands?.[localUid] || []).find(c => c.id === selCid);
  const virusHeld = held?.type === 'virus';
  return BODY_ORDER.map(color => {
    const slot = body.find(s => s.organ.color === color);
    if (!slot) {
      // Look 8: empty spots are sockets with the organ's name on a small tag (shown only on your own body, via CSS)
      return color === 'multi' ? '' : `<div class="organ-slot empty c-${color}" title="${esc(ORGAN_NAME[color])}">${iconSVG('organ', color)}<span class="slot-name">${esc(ORGAN_NAME[color])}</span></div>`;
    }
    const key = `${pid}|${slot.organ.id}`;
    const st = slotState(slot);
    const isTarget = opts.targets?.has(key);
    const isPicked = opts.picked === key;
    const flash = flashKeys.has(key) && Date.now() < flashUntil;
    const tokens = slot.viruses.map(v => iconSVG('virus', v.color, 'tok')).join('')
                 + slot.medicines.map(m => iconSVG('medicine', m.color, 'tok')).join('');
    const label = `${ORGAN_NAME[color]}${st === 'free' ? '' : ` (${t('st.' + st)})`}`;
    const face = (isTarget && virusHeld) ? 'scared'
               : st === 'immune' ? 'cool'
               : st === 'infected' ? 'sick'
               : 'happy';
    return `<div class="organ-slot c-${color} st-${st}${isTarget ? ' targetable' : ''}${isPicked ? ' picked' : ''}${flash ? ' flash' : ''}${face === 'scared' ? ' scared' : ''}"
      data-key="${esc(key)}" title="${esc(label)}"${isTarget ? ` onclick="event.stopPropagation();handleSlotClick('${esc(pid)}','${esc(slot.organ.id)}')"` : ''}>
      ${iconSVG('organ', color, '', face)}
      ${tokens ? `<span class="slot-tokens">${tokens}</span>` : ''}
      ${isTarget && opts.preview?.get(key) ? `<span class="slot-preview pv-${opts.preview.get(key)}">${esc(t('pv.' + opts.preview.get(key)))}</span>` : ''}
      ${st === 'immune' ? '<span class="slot-badge">🔒</span>' : ''}
    </div>`;
  }).join('');
}

// ============================================================
// LOCAL SELECTION STATE (never stored in Firestore)
// ============================================================

let selCid      = null;   // id of the hand card the player picked
let selFirst    = null;   // transplant: first organ picked, as 'pid|oid'
let discardMode = false;  // choosing cards to throw away
let discardSel  = [];     // card ids chosen for discarding
let moveInFlight = false;
let flashKeys   = new Set(); // organs touched by the latest action
let flashUntil  = 0;
let lastFlashId = null;
let fxReady     = false;     // false until the first game draw after (re)joining a room

function clearSelection() {
  selCid = null;
  selFirst = null;
  discardMode = false;
  discardSel = [];
}

// Drops a stale selection (turn passed, card no longer in hand…)
function syncSelection(state) {
  const myHand = state.hands?.[localUid] || [];
  if (!isMyTurn(state)) { clearSelection(); return; }
  if (selCid && !myHand.some(c => c.id === selCid)) { selCid = null; selFirst = null; }
  discardSel = discardSel.filter(cid => myHand.some(c => c.id === cid));
}

// Moves for the selected card, or [] when nothing is selected
function selectedMoves(state) {
  if (!selCid || !isMyTurn(state)) return [];
  return legalMoves(state, localUid).filter(m => m.cid === selCid);
}

// Which organs / players can be clicked for the current selection
function currentTargets(state) {
  const slots = new Set(), players = new Set();
  const preview = new Map();   // B5: 'pid|oid' -> what playing there would do (fx effect name)
  const moves = selectedMoves(state);
  for (const m of moves) {
    if (m.kind === 'virus' || m.kind === 'medicine' || m.kind === 'thief') {
      slots.add(`${m.pid}|${m.oid}`);
      // Try the move on a copy of the bodies to see the result
      const g = { hands: clone(state.hands || {}), bodies: clone(state.bodies || {}), drawPile: [], discardPile: [] };
      preview.set(`${m.pid}|${m.oid}`, applyEffect(state, g, localUid, m).fx.effect);
    } else if (m.kind === 'transplant') {
      const a = `${m.a.pid}|${m.a.oid}`, b = `${m.b.pid}|${m.b.oid}`;
      if (!selFirst) { slots.add(a); slots.add(b); }
      else if (selFirst === a) slots.add(b);
      else if (selFirst === b) slots.add(a);
    } else if (m.kind === 'error') {
      players.add(m.pid);
    }
  }
  for (const k of slots) if (!preview.has(k)) preview.set(k, 'transplant');
  return { slots, players, preview };
}

// ============================================================
// GAME RENDER
// ============================================================

function renderGame(state) {
  syncSelection(state);
  const firstDraw = !fxReady;   // first draw after (re)joining: show, don't celebrate

  // Flash the organs the latest action touched (once per action)
  const la = state.lastAction;
  let fxBefore = null;
  if (la && la.id !== lastFlashId) {
    lastFlashId = la.id;
    flashKeys = new Set(la.touched || []);
    flashUntil = Date.now() + 1800;
    // Measure the board before it redraws so fx.js knows where moved/destroyed
    // organs were. Skipped on the first draw after joining (no replay of old moves).
    if (fxReady) fxBefore = FX.snapshot();
  }

  const targets = currentTargets(state);
  renderOpponents(state, targets);
  renderPiles(state);
  renderStatus(state);
  renderTurnActions(state);
  renderMyBody(state, targets);
  renderHand(state);
  renderLog(state);
  renderEndVoteStatus(state);
  renderChatPanel(state);
  renderSpeechBubbles(state);

  // Play the flying card / spotlight / impact for the new action (fx.js)
  if (fxBefore) FX.onAction(state, la, fxBefore);
  fxReady = true;

  // Turn banner, danger alert, turn timer… (extras.js)
  if (typeof afterGameRender === 'function') afterGameRender(state, firstDraw);

  // Look 9: deal the starting hand from the deck
  maybeDealHand(state);
}

// Look 9: at the start of a game your hand flies in from the deck one card at a time,
// flipping face-up as it lands. Runs once per game (room + starting hand), only before
// the first move, and never in calm mode.
let _dealtKey = null;
function maybeDealHand(state) {
  if (state.lastAction || (state.discardPile || []).length) return;   // game already under way
  const hand = state.hands?.[localUid] || [];
  if (!hand.length) return;
  const key = `${currentRoomId}|${hand.map(c => c.id).join(',')}`;
  if (_dealtKey === key) return;
  _dealtKey = key;
  if (!FX.motion()) return;
  const deck = document.querySelector('.draw-pile .vcard-back')?.getBoundingClientRect();
  if (!deck) return;
  document.querySelectorAll('#player-hand .hand-slot').forEach((slot, i) => {
    const r = slot.getBoundingClientRect();
    const dx = deck.left + deck.width / 2 - (r.left + r.width / 2);
    const dy = deck.top + deck.height / 2 - (r.top + r.height / 2);
    const delay = 250 + i * 170;
    slot.animate([
      { transform: `translate(${dx}px, ${dy}px) rotate(-24deg) scale(.7)`, opacity: 0 },
      { opacity: 1, offset: .12 },
      // halfway it turns edge-on (scaleX near 0), then opens face-up = a flip
      { transform: `translate(${dx * .25}px, ${dy * .25 - 30}px) rotate(6deg) scaleX(.06)`, offset: .62 },
      { transform: 'none' }
    ], { duration: 640, delay, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' });
    setTimeout(() => FX.play('deal'), delay);
  });
}

function renderOpponents(state, targets) {
  const row = document.getElementById('opponents-row');
  // Opponents listed in turn order, starting after me
  const n = state.players.length;
  const myIdx = state.players.findIndex(p => p.id === localUid);
  const others = [];
  for (let k = 1; k <= n; k++) {
    const p = state.players[((myIdx < 0 ? -1 : myIdx) + k + n) % n];
    if (p && p.id !== localUid && !others.includes(p)) others.push(p);
  }

  row.innerHTML = others.map(p => {
    const isCurrent = state.players[state.currentPlayerIndex]?.id === p.id;
    const isTarget = targets.players.has(p.id);
    const hasVoice = !!peerConns[p.id];
    const backs = Array(Math.min(p.cardCount || 0, HAND_SIZE)).fill('<span class="mini-back"></span>').join('');
    const done = Math.min(progressCount(state.bodies?.[p.id], winMode(state)), ORGANS_TO_WIN);
    const nearWin = done === ORGANS_TO_WIN - 1;   // B3: one organ away — pulses red
    return `<div class="opponent ${isCurrent ? 'active-player' : ''} ${nearWin ? 'near-win' : ''} ${p.disconnected ? 'player-disconnected' : ''}
                ${speakingStates[p.id] ? 'voice-speaking' : ''} ${isTarget ? 'targetable-player' : ''}"
                data-uid="${esc(p.id)}"${isTarget ? ` onclick="handlePlayerClick('${esc(p.id)}')"` : ''}>
      <div class="opp-head">
        <span class="opponent-name">${esc(p.name)}</span>
        ${hasVoice ? '<span class="voice-mic-icon">🎤</span>' : ''}
        ${p.disconnected ? `<span class="dc-badge">${t('lob.dc')}</span>` : ''}
        ${!p.disconnected && !p.isAI && presenceMissingSince[p.id]
          ? `<span class="rc-badge" data-since="${presenceMissingSince[p.id]}" data-turn="${isCurrent ? 1 : 0}">${esc(t('rc.label'))}</span>` : ''}
      </div>
      <div class="body-row mini">${bodyHTML(state, p.id, { targets: targets.slots, picked: selFirst, preview: targets.preview })}</div>
      <div class="opp-foot">
        <span class="opp-backs">${backs || `<span class="opp-nocards">${t('g.oppNoCards')}</span>`}</span>
        <span class="opp-health" title="${esc(WIN_MODES[winMode(state)].goal)}">${done}/${ORGANS_TO_WIN} ${WIN_MODES[winMode(state)].icon}</span>
      </div>
    </div>`;
  }).join('');
}

function renderPiles(state) {
  document.getElementById('draw-count').textContent = t('g.deck', { n: (state.drawPile || []).length });
  const top = (state.discardPile || []).at(-1);
  document.getElementById('discard-top').innerHTML = top
    ? cardHTML(top, 'pile-card', `data-cid="${esc(top.id)}"`)
    : `<div class="vcard-empty">${t('g.empty')}</div>`;
}

function renderStatus(state) {
  const el = document.getElementById('game-status');
  const current = state.players[state.currentPlayerIndex];
  const myTurn = isMyTurn(state);
  el.classList.toggle('my-turn', myTurn);
  el.classList.toggle('other-turn', !myTurn);

  if (!myTurn) {
    el.textContent = t('g.turnOf', { name: current?.name || '?' });
    return;
  }
  const myHand = state.hands?.[localUid] || [];
  if (!myHand.length) { el.textContent = t('g.noCards'); return; }
  if (discardMode)    { el.textContent = t('g.discardPick'); return; }

  const card = myHand.find(c => c.id === selCid);
  // Look 1: in the tutorial the coach bubble explains the move, so the status is just a short tag
  if (!card) { el.textContent = LOCAL_GAME ? t('g.yourTurnShort') : t('g.yourTurn'); return; }
  const kind = card.type === 'treatment' ? card.kind : card.type;
  el.textContent = {
    virus:      t('pick.virus'),
    medicine:   t('pick.medicine'),
    thief:      t('pick.thief'),
    transplant: selFirst ? t('pick.transplant2') : t('pick.transplant1'),
    error:      t('pick.error')
  }[kind] || t('g.yourTurnShort');
}

function renderTurnActions(state) {
  const el = document.getElementById('turn-actions');
  if (!isMyTurn(state)) { el.innerHTML = ''; return; }
  const myHand = state.hands?.[localUid] || [];
  if (!myHand.length) {
    el.innerHTML = `<button class="btn btn-primary btn-sm" onclick="handlePassTurn()">${t('g.draw3')}</button>`;
  } else if (discardMode) {
    el.innerHTML = `
      <button class="btn btn-danger btn-sm" onclick="confirmDiscard()" ${discardSel.length ? '' : 'disabled'}>${t('g.discardN', { n: discardSel.length || '' })}</button>
      <button class="btn btn-ghost btn-sm" onclick="cancelSelection()">${t('ui.cancel')}</button>`;
  } else if (selCid) {
    el.innerHTML = `<button class="btn btn-ghost btn-sm" onclick="cancelSelection()">${t('ui.cancel')}</button>`;
  } else {
    el.innerHTML = `<button class="btn btn-secondary btn-sm" onclick="startDiscard()">${t('g.discardBtn')}</button>`;
  }
}

function renderMyBody(state, targets) {
  const body = state.bodies?.[localUid] || [];
  document.getElementById('my-body').innerHTML = bodyHTML(state, localUid, { targets: targets.slots, picked: selFirst, preview: targets.preview });
  const myHealth = document.getElementById('my-health');
  myHealth.classList.toggle('near-win', Math.min(progressCount(body, winMode(state)), ORGANS_TO_WIN) === ORGANS_TO_WIN - 1);
  myHealth.textContent =
    t('g.health', { i: WIN_MODES[winMode(state)].icon, n: Math.min(progressCount(body, winMode(state)), ORGANS_TO_WIN), t: ORGANS_TO_WIN, u: WIN_MODES[winMode(state)].unit });
}

function renderHand(state) {
  const handEl = document.getElementById('player-hand');
  const myHand = state.hands?.[localUid] || [];
  const myTurn = isMyTurn(state);
  const moves  = myTurn ? legalMoves(state, localUid) : [];

  handEl.innerHTML = myHand.map(card => {
    const playable = moves.some(m => m.cid === card.id);
    const cls = [
      myTurn ? 'clickable' : '',
      myTurn && !discardMode && !playable ? 'no-move' : '',
      selCid === card.id ? 'selected' : '',
      discardSel.includes(card.id) ? 'discard-pick' : ''
    ].join(' ');
    const hint = myTurn && !discardMode && !playable ? `<span class="vc-hint">${t('g.noMove')}</span>` : '';
    const attrs = `data-cid="${esc(card.id)}"` + (myTurn ? ` onclick="handleCardClick('${esc(card.id)}')"` : '');
    return `<div class="hand-slot">${cardHTML(card, cls, attrs)}${hint}</div>`;
  }).join('') || `<p class="muted hand-empty">${t('g.noCardsHand')}</p>`;

  document.getElementById('hand-label').textContent =
    myTurn ? t('g.handPick') : t('g.hand', { n: myHand.length });
  handEl.closest('.hand-area').classList.toggle('my-turn', myTurn);

  // Turn order bar: previous / current / next
  const toiEl = document.getElementById('turn-order-info');
  const n = state.players.length;
  if (n >= 2) {
    const cur = state.currentPlayerIndex;
    const prevName = esc(state.players[(cur - 1 + n) % n]?.name || '—');
    const nextName = esc(state.players[(cur + 1) % n]?.name || '—');
    // Look 2: previous / next player as two rounded chips with a clear tag in the middle
    // (the words "previous" / "next" moved into the tooltip so names never run together)
    const center = myTurn
      ? `<span class="toi-mid toi-mine">${t('g.yourTurnLow')}</span>`
      : `<span class="toi-mid toi-current">${esc(state.players[cur]?.name || '—')}</span>`;
    toiEl.innerHTML =
      `<span class="toi-chip toi-prev" title="${esc(t('g.prev'))}"><span class="toi-arrow">‹</span><span class="toi-name">${prevName}</span></span>` +
      center +
      `<span class="toi-chip toi-next" title="${esc(t('g.next'))}"><span class="toi-name">${nextName}</span><span class="toi-arrow">›</span></span>`;
    toiEl.classList.remove('hidden');
  } else {
    toiEl.classList.add('hidden');
  }
}

function renderLog(state) {
  const el = document.getElementById('game-log');
  el.innerHTML = [...(state.log || [])].reverse()
    .map(msg => {
      return `<div class="log-entry${logClass(msg)}">${colorizeLog(logText(msg))}</div>`;
    })
    .join('');
  el.scrollTop = 0;
}

// ============================================================
// PLAYER INPUT
// ============================================================

async function handleCardClick(cid) {
  const state = roomState;
  if (!state || !isMyTurn(state) || moveInFlight) return;

  if (discardMode) {
    discardSel = discardSel.includes(cid) ? discardSel.filter(x => x !== cid) : [...discardSel, cid];
    renderGame(state);
    return;
  }
  if (selCid === cid) { cancelSelection(); return; }

  const card  = (state.hands?.[localUid] || []).find(c => c.id === cid);
  const moves = legalMoves(state, localUid).filter(m => m.cid === cid);
  if (!card) return;
  if (!moves.length) {
    showVoiceToast(t('g.cantPlay', { card: cardName(card) }));
    return;
  }

  const kind = card.type === 'treatment' ? card.kind : card.type;
  if (kind === 'organ') { submitMove(moves[0]); return; }

  if (kind === 'glove' || kind === 'contagion') {
    selCid = cid;
    renderGame(state);
    const tr = TREATMENTS[kind];
    const ok = await showDrawConfirm('white', tr.icon, t('g.useQ', { name: tr.name }), tr.desc, t('g.use'), t('ui.cancel'));
    if (ok) submitMove(moves[0]);
    else cancelSelection();
    return;
  }

  // Cards that need a target: highlight them and wait for a click
  selCid = cid;
  selFirst = null;
  renderGame(state);
}

async function handleSlotClick(pid, oid) {
  const state = roomState;
  if (!state || !selCid || moveInFlight) return;
  const key = `${pid}|${oid}`;
  const moves = selectedMoves(state);

  const direct = moves.find(m => m.pid === pid && m.oid === oid &&
    (m.kind === 'virus' || m.kind === 'medicine' || m.kind === 'thief'));
  if (direct) { submitMove(direct); return; }

  // Transplant: first click picks one organ, second click picks the other
  if (moves.some(m => m.kind === 'transplant')) {
    if (!selFirst || selFirst === key) {
      selFirst = selFirst === key ? null : key;
      renderGame(state);
      return;
    }
    const m = moves.find(m => {
      const a = `${m.a.pid}|${m.a.oid}`, b = `${m.b.pid}|${m.b.oid}`;
      return (a === selFirst && b === key) || (b === selFirst && a === key);
    });
    if (m) submitMove(m);
  }
}

async function handlePlayerClick(pid) {
  const state = roomState;
  if (!state || !selCid || moveInFlight) return;
  const m = selectedMoves(state).find(m => m.kind === 'error' && m.pid === pid);
  if (!m) return;
  const ok = await showDrawConfirm('red', '🔀', t('g.useQ', { name: TREATMENTS.error.name }),
    t('g.swapBody', { name: playerName(state, pid) }), t('g.swap'), t('ui.cancel'));
  if (ok) submitMove(m);
}

function startDiscard() {
  clearSelection();
  discardMode = true;
  if (roomState) renderGame(roomState);
}

function cancelSelection() {
  clearSelection();
  if (roomState) renderGame(roomState);
}

function confirmDiscard() {
  if (!discardSel.length) return;
  submitMove({ kind: 'discard', cids: [...discardSel] });
}

function handlePassTurn() {
  submitMove({ kind: 'pass' });
}

async function submitMove(move) {
  if (moveInFlight) return;
  moveInFlight = true;
  FX.noteHand();   // where my cards are, so the played one flies from its real spot
  clearSelection();
  try {
    const ok = await runMove(localUid, move);
    if (!ok) showVoiceToast(t('g.invalid'));
  } catch (e) {
    console.error('submitMove failed:', e);
    showVoiceToast(t('g.failed'));
  } finally {
    moveInFlight = false;
    if (roomState?.status === 'playing') renderGame(roomState);
  }
}

// ============================================================
// RULES MODAL
// ============================================================

function openRules() {
  document.getElementById('rules-modal').classList.remove('hidden');
}
function closeRules() {
  document.getElementById('rules-modal').classList.add('hidden');
}
function rulesBackdropClick(e) {
  if (e.target === document.getElementById('rules-modal')) closeRules();
}

// ============================================================
// CONFIRM DIALOG (resolves true / false / 'third')
// ============================================================

function showDrawConfirm(accent, icon, title, message, okLabel, cancelLabel, thirdLabel) {
  return new Promise(resolve => {
    const card   = document.getElementById('draw-confirm-card');
    card.className = `draw-confirm-card accent-${accent}`;
    document.getElementById('draw-confirm-icon').textContent  = icon;
    document.getElementById('draw-confirm-title').textContent = title;
    document.getElementById('draw-confirm-msg').textContent   = message;
    const modal    = document.getElementById('draw-confirm-modal');
    const okBtn    = document.getElementById('draw-confirm-ok');
    const canBtn   = document.getElementById('draw-confirm-cancel');
    const thirdBtn = document.getElementById('draw-confirm-third');
    okBtn.textContent  = okLabel     || t('ui.ok');
    canBtn.textContent = cancelLabel || t('ui.cancel');
    if (thirdLabel) {
      thirdBtn.textContent = thirdLabel;
      thirdBtn.classList.remove('hidden');
    } else {
      thirdBtn.classList.add('hidden');
    }
    modal.classList.remove('hidden');
    function done(result) {
      modal.classList.add('hidden');
      okBtn.removeEventListener('click', onOk);
      canBtn.removeEventListener('click', onCancel);
      thirdBtn.removeEventListener('click', onThird);
      resolve(result);
    }
    function onOk()     { done(true);    }
    function onCancel() { done(false);   }
    function onThird()  { done('third'); }
    okBtn.addEventListener('click', onOk);
    canBtn.addEventListener('click', onCancel);
    thirdBtn.addEventListener('click', onThird);
  });
}

// ============================================================
// BACK TO LOBBY
// ============================================================

async function backToLobby() {
  if (!roomState) return;
  await db.collection(ROOMS).doc(currentRoomId).update({
    status: 'lobby',
    winner: null,
    winnerName: null,
    winnerReason: null,
    endVotes: [],
    hands: {},
    bodies: {},
    drawPile: [],
    discardPile: [],
    lastAction: null,
    log: [],
    prevPlayerNames: roomState.players.map(p => p.name),
    readyVotes: [],
    players: roomState.players.map(p => ({ ...p, cardCount: 0 }))
  });
}

async function handleReadyVote() {
  if (!currentRoomId || !localUid) return;
  await db.collection(ROOMS).doc(currentRoomId).update({
    readyVotes: firebase.firestore.FieldValue.arrayUnion(localUid)
  });
}

// ============================================================
// LEAVE GAME
// ============================================================

async function handleLeaveLobby() {
  if (!roomState || !currentRoomId) { showScreen('landing'); return; }

  const state = roomState;
  const roomId = currentRoomId;
  const newPlayers = state.players.filter(p => p.id !== localUid);
  const newReadyVotes = (state.readyVotes || []).filter(id => id !== localUid);

  clearSpotifyTrackFromRoom();
  teardownPresence();
  if (roomUnsub) { roomUnsub(); roomUnsub = null; }
  sessionStorage.clear();
  currentRoomId = null;
  roomState = null;
  showScreen('landing');

  if (newPlayers.length === 0) {
    await db.collection(ROOMS).doc(roomId).delete().catch(() => {});
    return;
  }

  const update = {
    players: newPlayers,
    readyVotes: newReadyVotes,
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  };
  if (state.hostId === localUid) update.hostId = (newPlayers.find(p => !p.isAI) || newPlayers[0]).id;

  await db.collection(ROOMS).doc(roomId).update(update).catch(() => {});
}

async function handleLeaveGame() {
  if (LOCAL_GAME) { endTutorial(); return; }
  if (!roomState || !currentRoomId) { showScreen('landing'); return; }
  const ok = await showDrawConfirm(
    'red', '🚪',
    t('g.leaveQ'),
    t('g.leaveBody'),
    t('g.leave'), t('g.stay'), t('g.voteEnd')
  );
  if (ok === 'third') { handleEndGameVote(); return; }
  if (!ok) return;

  const state = roomState;
  const roomId = currentRoomId;
  const myIdx = state.players.findIndex(p => p.id === localUid);
  const newPlayers = state.players.filter(p => p.id !== localUid);
  const newHands = { ...state.hands };
  delete newHands[localUid];
  // My hand and my organs (with their viruses/medicines) go to the discard pile
  const newBodies = { ...(state.bodies || {}) };
  const myBody = newBodies[localUid] || [];
  delete newBodies[localUid];
  const newDiscard = [
    ...(state.discardPile || []),
    ...(state.hands?.[localUid] || []),
    ...myBody.flatMap(s => [s.organ, ...s.viruses, ...s.medicines])
  ];
  const newEndVotes = (state.endVotes || []).filter(id => id !== localUid);
  const leaveLog = addLog(state.log, L('log.left', { a: localName }));

  clearSpotifyTrackFromRoom();
  teardownPresence();
  if (roomUnsub) { roomUnsub(); roomUnsub = null; }
  sessionStorage.clear();
  currentRoomId = null;
  roomState = null;
  showScreen('landing');

  if (newPlayers.length === 0) return;

  if (newPlayers.length === 1) {
    const winner = newPlayers[0];
    await db.collection(ROOMS).doc(roomId).update({
      players: newPlayers,
      hands: newHands,
      bodies: newBodies,
      discardPile: newDiscard,
      status: 'ended',
      winner: winner.id,
      winnerName: winner.name,
      winnerReason: 'lastPlayer',
      series: addSeriesWin(state.series, winner.name),
      endVotes: newEndVotes,
      log: addLog(leaveLog, L('log.lastPlayer', { a: winner.name }))
    });
    return;
  }

  // Adjust currentPlayerIndex: remove my slot and keep the "next to play" player correct.
  let newIdx = state.currentPlayerIndex;
  if (myIdx < newIdx) {
    newIdx = newIdx - 1;
  } else if (myIdx === newIdx) {
    newIdx = newIdx % newPlayers.length;
  }

  const update = {
    players: newPlayers,
    hands: newHands,
    bodies: newBodies,
    discardPile: newDiscard,
    currentPlayerIndex: newIdx,
    ...(myIdx === state.currentPlayerIndex ? { turnStartedAt: firebase.firestore.FieldValue.serverTimestamp() } : {}),
    endVotes: newEndVotes,
    log: leaveLog,
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  };

  if (state.hostId === localUid) update.hostId = (newPlayers.find(p => !p.isAI) || newPlayers[0]).id;

  await db.collection(ROOMS).doc(roomId).update(update);
}

// ============================================================
// END GAME VOTE
// ============================================================

async function handleEndGameVote() {
  const state = roomState;
  if (!state || state.status !== 'playing') return;

  const votes = state.endVotes || [];
  const hasVoted = votes.includes(localUid);

  if (hasVoted) {
    const log = addLog(state.log, L('log.withdraw', { a: localName }));
    await db.collection(ROOMS).doc(currentRoomId).update({
      endVotes: firebase.firestore.FieldValue.arrayRemove(localUid),
      log,
      lastActivity: firebase.firestore.FieldValue.serverTimestamp()
    });
  } else {
    const log = addLog(state.log,
      L('log.propose', { a: localName, n: votes.length + 1, t: state.players.filter(p => !p.disconnected && !p.isAI).length }));
    await db.collection(ROOMS).doc(currentRoomId).update({
      endVotes: firebase.firestore.FieldValue.arrayUnion(localUid),
      log,
      lastActivity: firebase.firestore.FieldValue.serverTimestamp()
    });
  }
}

function renderEndVoteStatus(state) {
  const votes = state.endVotes || [];
  const statusEl = document.getElementById('end-vote-status');
  const btn = document.getElementById('end-game-btn');
  const hasVoted = votes.includes(localUid);

  statusEl.textContent = votes.length > 0
    ? t('g.votes', { n: votes.length, t: state.players.filter(p => !p.disconnected && !p.isAI).length })
    : '';

  if (btn) {
    btn.textContent = hasVoted ? t('g.withdraw') : t('g.end');
    btn.classList.toggle('btn-voted', hasVoted);
  }
}

// ============================================================
// WINNER SCREEN
// ============================================================

function renderWinner(state) {
  const reason = state.winnerReason;
  const titleEl = document.getElementById('winner-title');
  const nameEl  = document.getElementById('winner-name');
  const standingsEl = document.getElementById('winner-standings');

  document.getElementById('join-another-form')?.classList.add('hidden');
  document.getElementById('winner-error')?.classList.add('hidden');

  if (reason === 'vote') {
    titleEl.textContent = t('w.vote');
    nameEl.textContent  = t('w.voteName', { name: state.winnerName || '?', u: WIN_MODES[winMode(state)].unit });
  } else if (reason === 'lastPlayer') {
    titleEl.textContent = t('w.last');
    nameEl.textContent  = state.winnerName || '?';
  } else {
    titleEl.textContent = t('w.' + winMode(state));
    nameEl.textContent  = t('w.wins', { name: state.winnerName || '?' });
  }

  // Final bodies of everyone, winner first
  if (state.bodies && state.players?.length) {
    const standings = computeStandings(state);
    standings.sort((a, b) => (b.id === state.winner) - (a.id === state.winner));
    standingsEl.innerHTML = standings.map((s, i) =>
      `<div class="standing-row ${s.id === state.winner ? 'winner-row' : ''}">
        <span class="standing-rank">#${i + 1}</span>
        <span class="standing-name">${esc(s.name)}</span>
        <span class="standing-stats">${Math.min(s.progress, ORGANS_TO_WIN)}/${ORGANS_TO_WIN} ${WIN_MODES[winMode(state)].unit}</span>
        <div class="body-row mini standing-body">${bodyHTML(state, s.id)}</div>
      </div>`
    ).join('');
    standingsEl.classList.remove('hidden');
  } else {
    standingsEl.classList.add('hidden');
  }

  // Confetti, awards, series score, my stats + badges (extras.js)
  if (typeof afterWinnerRender === 'function') afterWinnerRender(state);
}

function showJoinAnother() {
  document.getElementById('join-another-form').classList.toggle('hidden');
}

async function handleJoinAnother() {
  const code = document.getElementById('winner-room-code').value.trim().toUpperCase();
  if (code.length !== 6) { showWinnerError(t('err.code')); return; }
  if (!localUid) { showWinnerError(t('err.connecting')); return; }

  const snap = await db.collection(ROOMS).doc(code).get();
  if (!snap.exists || !isVirusRoom(snap.data())) { showWinnerError(t('err.notFound')); return; }
  const data = snap.data();
  if (data.status !== 'lobby') { showWinnerError(t('err.started')); return; }
  if (data.players.length >= 10) { showWinnerError(t('err.full', { n: 10 })); return; }

  if (roomUnsub) { roomUnsub(); roomUnsub = null; }

  if (!data.players.find(p => p.id === localUid)) {
    await db.collection(ROOMS).doc(code).update({
      players: firebase.firestore.FieldValue.arrayUnion({ id: localUid, name: localName, cardCount: 0 })
    });
  }

  currentRoomId = code;
  sessionStorage.setItem('roomId', code);
  sessionStorage.setItem('playerName', localName);
  sessionStorage.setItem('playerEmoji', selectedEmoji);
  subscribeToRoom(code);
  showScreen('lobby');
}

function showWinnerError(msg) {
  const el = document.getElementById('winner-error');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3500);
}

function returnToMain() {
  clearSpotifyTrackFromRoom();
  teardownPresence();
  if (roomUnsub) { roomUnsub(); roomUnsub = null; }
  currentRoomId = null;
  roomState = null;
  sessionStorage.clear();
  showScreen('landing');
}

window.addEventListener('beforeunload', () => {
  if (presenceRef) {
    presenceRef.onDisconnect().cancel();
    presenceRef.remove();
  }
  if (voiceActiveRef) {
    voiceActiveRef.onDisconnect().cancel();
    voiceActiveRef.remove();
  }
});

// ============================================================
// AI PLAYER ENGINE
// ============================================================

function scheduleAiAction(fn) {
  if (aiThinking) return;
  aiThinking = true;
  const delay = 700 + Math.random() * 900;
  setTimeout(async () => {
    try { await fn(); }
    catch (e) { console.error('[AI]', e); }
    finally {
      aiThinking = false;
      // Re-run dispatch in case the action bailed (no Firestore write = no snapshot = no re-trigger)
      if (roomState?.status === 'playing') maybeRunAI(roomState);
    }
  }, delay);
}

// Only the host runs bots, so every bot move is written exactly once
function maybeRunAI(state) {
  if (state.hostId !== localUid) return;
  if (aiThinking) return;
  if (state.status !== 'playing') return;
  const current = state.players[state.currentPlayerIndex];
  if (current?.isAI) scheduleAiAction(() => aiTakeTurn(current.id));
}

async function aiTakeTurn(aiId) {
  const state = roomState;
  if (!state || state.status !== 'playing') return;
  if (state.players[state.currentPlayerIndex]?.id !== aiId) return;
  await runMove(aiId, aiChooseMove(state, aiId));
}

// ---- Decision helpers ----

// How good a body is for the room's win mode: organs that already meet the goal
// count most, organs on the way less, infected ones a little (they can be cured).
// Meeting the goal on all four = won.
function aiBodyValue(body, mode = 'healthy') {
  // value of an uninfected organ with 0 / 1 / 2 medicines, per mode
  const worth = {
    healthy:    [10, 12.5, 15],
    vaccinated: [10, 20,   22],
    immune:     [10, 18,   30]
  }[mode];
  let v = 0;
  for (const s of body || []) {
    if (isInfected(s)) { v += 4; continue; }
    v += worth[isImmune(s) ? 2 : Math.min(s.medicines.length, 1)];
  }
  const done = progressCount(body, mode);
  if (done >= ORGANS_TO_WIN) v += 1000;
  else if (done === ORGANS_TO_WIN - 1) v += 6;
  return v;
}

// ---- Bot personalities and levels (idea G2) ----
// Each bot gets a personality when it is added (its name shows it). The host picks
// the level for all bots in the lobby (room.botLevel).
//   self / rival / all — how much the bot cares about its own body, the leading
//                        rival's body and everyone else's
//   likes              — extra points for certain kinds of move
const BOT_PERSONAS = {
  balanced: { name: 'Robotina',     icon: '🤖', self: 1,   rival: .75, all: .1,  likes: {} },
  careful:  { name: 'Dr. Prudente', icon: '🩺', self: 1.3, rival: .6,  all: .05, likes: { medicine: 1.5 } },
  plague:   { name: 'La Plaga',     icon: '🦠', self: .9,  rival: 1,   all: .25, likes: { virus: 1.5, contagion: 2 } },
  thief:    { name: 'Manolo Manos', icon: '🦹', self: 1,   rival: .8,  all: .1,  likes: { thief: 2.5, transplant: 1.5 } },
  chaos:    { name: 'Doña Caos',    icon: '🌀', self: 1,   rival: .7,  all: .15, likes: { glove: 3, error: 2, contagion: 2, transplant: 1 } }
};
const BOT_ORDER = ['plague', 'careful', 'thief', 'chaos', 'balanced'];
const BOT_LEVELS = {
  easy:   { noise: 7,   randomChance: .3, rivalExtra: 0,   blockLeader: 0 },
  normal: { noise: 1.5, randomChance: 0,  rivalExtra: 0,   blockLeader: 0 },
  hard:   { noise: .3,  randomChance: 0,  rivalExtra: .25, blockLeader: 8 }
};

// Next personality not used yet in this room
function pickBotPersona(players) {
  const used = new Set(players.filter(p => p.isAI).map(p => p.persona));
  return BOT_ORDER.find(k => !used.has(k)) || BOT_ORDER[players.length % BOT_ORDER.length];
}

// Score of a position for the bot: its own body minus the strongest rival's
// (plus a little for hurting the others too)
function aiEvaluate(state, bodies, aiId, persona = BOT_PERSONAS.balanced, level = BOT_LEVELS.normal) {
  const mode = winMode(state);
  const mine = aiBodyValue(bodies[aiId], mode);
  let rival = 0, total = 0, nearWins = 0;
  for (const p of state.players) {
    if (p.id === aiId) continue;
    const v = aiBodyValue(bodies[p.id], mode);
    rival = Math.max(rival, v);
    total += v;
    if (progressCount(bodies[p.id], mode) >= ORGANS_TO_WIN - 1) nearWins++;
  }
  return persona.self * mine - (persona.rival + level.rivalExtra) * rival - persona.all * total
       - level.blockLeader * nearWins;   // hard bots go after whoever is about to win
}

function aiChooseMove(state, aiId) {
  const moves = legalMoves(state, aiId);
  if (moves.length === 1 && moves[0].kind === 'pass') return moves[0];

  // Guided first game: the bot follows the lesson script (tutorial.js)
  if (LOCAL_GAME && typeof tutorialBotMove === 'function') {
    const scripted = tutorialBotMove(state, aiId);
    if (scripted) return scripted;
  }

  const bot     = state.players.find(p => p.id === aiId) || {};
  const persona = BOT_PERSONAS[bot.persona] || BOT_PERSONAS.balanced;
  const level   = BOT_LEVELS[state.botLevel] || BOT_LEVELS.normal;

  // Easy bots sometimes just play anything
  if (level.randomChance && Math.random() < level.randomChance) {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  const baseline = aiEvaluate(state, state.bodies || {}, aiId, persona, level);
  let best = null, bestScore = -Infinity;
  for (const m of moves) {
    const g = {
      hands: clone(state.hands || {}),
      bodies: clone(state.bodies || {}),
      drawPile: [],
      discardPile: []
    };
    applyEffect(state, g, aiId, m);
    let score = aiEvaluate(state, g.bodies, aiId, persona, level) + Math.random() * level.noise;
    if (m.kind === 'glove') score += 3; // costs everyone else a turn
    score += persona.likes[m.kind] || 0;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  if (best && bestScore > baseline + 0.5) return best;
  return { kind: 'discard', cids: aiPickDiscards(state, aiId, moves) };
}

// Throw away cards that can't be played; if all are playable but useless, one at random
function aiPickDiscards(state, aiId, moves) {
  const hand = state.hands?.[aiId] || [];
  const dead = hand.filter(c => !moves.some(m => m.cid === c.id)).map(c => c.id);
  if (dead.length) return dead;
  return [hand[Math.floor(Math.random() * hand.length)].id];
}

// ============================================================
// VOICE CHAT (WebRTC mesh, Firebase RTDB signaling)
// ============================================================

const STUN_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

// voiceState cycles: 'off' → 'on' (unmuted) → 'muted' → 'off'
let voiceState = 'off';
let localStream = null;
const peerConns = {};
const voiceIceRefs = {};
let voiceActiveRef = null;
let voiceActiveRtdb = null;
let voiceSignalRtdb = null;
let voiceActivityRef = null;
let voiceActivityLoaded = false;
let audioCtx = null;
const voiceAnalysers = {};
const speakingStates = {};

async function toggleVoice() {
  if (voiceState === 'off') {
    await joinVoice();
  } else if (voiceState === 'on') {
    muteVoice();
  } else {
    unmuteVoice();
  }
}

// Modify SDP to prefer Opus with FEC, DTX, and higher bitrate for better voice quality
function preferOpus(sdp) {
  const lines = sdp.split('\r\n');
  let opusPt = null;
  for (const line of lines) {
    const m = line.match(/^a=rtpmap:(\d+) opus\/48000\/2/i);
    if (m) { opusPt = m[1]; break; }
  }
  if (!opusPt) return sdp;

  const fmtpLine = `a=fmtp:${opusPt} minptime=10;useinbandfec=1;usedtx=1;maxaveragebitrate=64000`;
  let hasFmtp = false;
  const result = lines.map(line => {
    if (line.startsWith('m=audio ')) {
      const parts = line.split(' ');
      const others = parts.slice(3).filter(p => p !== opusPt);
      return [...parts.slice(0, 3), opusPt, ...others].join(' ');
    }
    if (line.startsWith(`a=fmtp:${opusPt} `)) {
      hasFmtp = true;
      return fmtpLine;
    }
    return line;
  });
  if (!hasFmtp) {
    const idx = result.findIndex(l => l.startsWith(`a=rtpmap:${opusPt} `));
    if (idx >= 0) result.splice(idx + 1, 0, fmtpLine);
  }
  return result.join('\r\n');
}

async function joinVoice() {
  if (!currentRoomId) return;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: { ideal: 48000 },
      },
      video: false,
    });
  } catch (e) {
    showVoiceToast(t('vc.noMic'));
    return;
  }

  voiceState = 'on';
  updateVoiceButton();
  startSpeakingMonitor(localUid, localStream);

  voiceActiveRef = rtdb.ref(`voice/${currentRoomId}/active/${localUid}`);
  voiceActiveRef.set({ muted: false });
  voiceActiveRef.onDisconnect().remove();

  voiceActiveRtdb = rtdb.ref(`voice/${currentRoomId}/active`);
  voiceActiveRtdb.on('child_added', snap => {
    const uid = snap.key;
    if (uid === localUid || peerConns[uid]) return;
    if (localUid > uid) initiateVoiceCall(uid);
    // else: the other peer (with higher uid) will initiate to us
  });
  voiceActiveRtdb.on('child_removed', snap => closePeerConn(snap.key));

  voiceSignalRtdb = rtdb.ref(`voice/${currentRoomId}/signals/${localUid}`);
  voiceSignalRtdb.on('child_added', snap => {
    const fromUid = snap.key;
    const data = snap.val();
    snap.ref.remove();
    if (!data) return;
    if (data.type === 'offer') handleVoiceOffer(fromUid, data.sdp);
    else if (data.type === 'answer') handleVoiceAnswer(fromUid, data.sdp);
  });
}

async function initiateVoiceCall(targetUid) {
  const pc = createPeerConn(targetUid);
  try {
    const offer = await pc.createOffer({ voiceActivityDetection: true });
    const offerSdp = preferOpus(offer.sdp);
    await pc.setLocalDescription({ type: offer.type, sdp: offerSdp });
    rtdb.ref(`voice/${currentRoomId}/signals/${targetUid}/${localUid}`)
      .set({ type: 'offer', sdp: offerSdp, ts: firebase.database.ServerValue.TIMESTAMP });
  } catch (e) {
    console.error('voice initiateCall:', e);
    closePeerConn(targetUid);
  }
}

async function handleVoiceOffer(fromUid, sdp) {
  const pc = createPeerConn(fromUid);
  try {
    await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp }));
    pc._flushCandidates();
    const answer = await pc.createAnswer({ voiceActivityDetection: true });
    const answerSdp = preferOpus(answer.sdp);
    await pc.setLocalDescription({ type: answer.type, sdp: answerSdp });
    rtdb.ref(`voice/${currentRoomId}/signals/${fromUid}/${localUid}`)
      .set({ type: 'answer', sdp: answerSdp, ts: firebase.database.ServerValue.TIMESTAMP });
  } catch (e) {
    console.error('voice handleOffer:', e);
    closePeerConn(fromUid);
  }
}

async function handleVoiceAnswer(fromUid, sdp) {
  const pc = peerConns[fromUid];
  if (!pc) return;
  try {
    await pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp }));
    pc._flushCandidates();
  } catch (e) {
    console.error('voice handleAnswer:', e);
  }
}

function createPeerConn(remoteUid) {
  if (peerConns[remoteUid]) peerConns[remoteUid].close();

  const pc = new RTCPeerConnection(STUN_CONFIG);
  peerConns[remoteUid] = pc;

  // Queue ICE candidates received before setRemoteDescription completes
  const pending = [];
  pc._flushCandidates = () => {
    pending.splice(0).forEach(c =>
      pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {})
    );
  };

  if (localStream) {
    localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  }

  pc.ontrack = e => {
    const stream = e.streams[0] || new MediaStream([e.track]);
    let audio = document.getElementById('voice-audio-' + remoteUid);
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = 'voice-audio-' + remoteUid;
      audio.autoplay = true;
      audio.playsInline = true;
      document.body.appendChild(audio);
    }
    audio.srcObject = stream;
    // Tune jitter buffer: 60ms balances latency vs. choppiness from network jitter
    pc.getReceivers().forEach(recv => {
      if (recv.track.kind === 'audio' && recv.jitterBufferTarget !== undefined) {
        recv.jitterBufferTarget = 60;
      }
    });
    startSpeakingMonitor(remoteUid, stream);
  };

  pc.onicecandidate = e => {
    if (e.candidate && currentRoomId) {
      rtdb.ref(`voice/${currentRoomId}/ice/${remoteUid}/${localUid}`)
        .push(e.candidate.toJSON());
    }
  };

  const iceRef = rtdb.ref(`voice/${currentRoomId}/ice/${localUid}/${remoteUid}`);
  iceRef.on('child_added', snap => {
    const candidate = snap.val();
    snap.ref.remove();
    if (pc.remoteDescription) {
      pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    } else {
      pending.push(candidate);
    }
  });
  voiceIceRefs[remoteUid] = iceRef;

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') closePeerConn(remoteUid);
  };

  return pc;
}

function closePeerConn(uid) {
  if (voiceIceRefs[uid]) { voiceIceRefs[uid].off(); delete voiceIceRefs[uid]; }
  if (peerConns[uid]) { peerConns[uid].close(); delete peerConns[uid]; }
  const a = document.getElementById('voice-audio-' + uid);
  if (a) a.remove();
  stopSpeakingMonitor(uid);
  updateVoiceSpeaking(uid, false);
}

function muteVoice() {
  voiceState = 'muted';
  if (localStream) localStream.getAudioTracks().forEach(t => { t.enabled = false; });
  if (voiceActiveRef) voiceActiveRef.set({ muted: true });
  updateVoiceButton();
}

function unmuteVoice() {
  voiceState = 'on';
  if (localStream) localStream.getAudioTracks().forEach(t => { t.enabled = true; });
  if (voiceActiveRef) voiceActiveRef.set({ muted: false });
  updateVoiceButton();
}

function leaveVoice() {
  if (voiceState === 'off') return;
  const roomId = currentRoomId;
  voiceState = 'off';

  if (voiceActiveRef) {
    voiceActiveRef.onDisconnect().cancel();
    voiceActiveRef.remove();
    voiceActiveRef = null;
  }
  if (voiceActiveRtdb) { voiceActiveRtdb.off(); voiceActiveRtdb = null; }
  if (voiceSignalRtdb) { voiceSignalRtdb.off(); voiceSignalRtdb = null; }

  Object.keys(peerConns).forEach(closePeerConn);

  if (localStream) {
    localStream.getTracks().forEach(t => t.stop());
    localStream = null;
  }
  stopSpeakingMonitor(localUid);
  Object.keys(speakingStates).forEach(uid => {
    delete speakingStates[uid];
    updateVoiceSpeaking(uid, false);
  });

  if (roomId) {
    rtdb.ref(`voice/${roomId}/signals/${localUid}`).remove().catch(() => {});
    rtdb.ref(`voice/${roomId}/ice/${localUid}`).remove().catch(() => {});
  }
  updateVoiceButton();
}

function startSpeakingMonitor(uid, stream) {
  stopSpeakingMonitor(uid);
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.4;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const timer = setInterval(() => {
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((a, b) => a + b, 0) / data.length;
      const speaking = avg > 8;
      if (speaking !== speakingStates[uid]) {
        speakingStates[uid] = speaking;
        updateVoiceSpeaking(uid, speaking);
      }
    }, 100);
    voiceAnalysers[uid] = { source, analyser, timer };
  } catch (_) {}
}

function stopSpeakingMonitor(uid) {
  const e = voiceAnalysers[uid];
  if (!e) return;
  clearInterval(e.timer);
  try { e.source.disconnect(); } catch (_) {}
  delete voiceAnalysers[uid];
}

function updateVoiceSpeaking(uid, speaking) {
  if (uid === localUid) {
    document.getElementById('voice-toggle-btn')
      ?.classList.toggle('voice-self-speaking', speaking && voiceState === 'on');
  } else {
    document.querySelector(`.opponent[data-uid="${uid}"]`)
      ?.classList.toggle('voice-speaking', speaking);
  }
}

const MIC_ICON     = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v4"/></svg>';
const MIC_OFF_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v4"/><path d="M3 3l18 18"/></svg>';

function updateVoiceButton() {
  const btn = document.getElementById('voice-toggle-btn');
  if (!btn) return;
  btn.classList.remove('voice-active', 'voice-muted', 'voice-self-speaking');
  // Look 11: drawn microphone icons (crossed out when muted) instead of 🎤 / 🔇
  if (voiceState === 'off') {
    btn.innerHTML = MIC_ICON;
    btn.title = t('vc.join');
  } else if (voiceState === 'on') {
    btn.innerHTML = MIC_ICON;
    btn.title = t('vc.mute');
    btn.classList.add('voice-active');
  } else {
    btn.innerHTML = MIC_OFF_ICON;
    btn.title = t('vc.leave');
    btn.classList.add('voice-muted');
  }
}

function showVoiceToast(msg) {
  const el = document.getElementById('voice-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden', 'voice-join');
  setTimeout(() => el.classList.add('hidden'), 3000);
}

function showVoiceJoinToast(msg) {
  const el = document.getElementById('voice-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  el.classList.add('voice-join');
  setTimeout(() => { el.classList.add('hidden'); el.classList.remove('voice-join'); }, 3500);
}
