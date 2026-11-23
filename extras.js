// ============================================================
// EXTRAS — game additions on top of app.js
//
// Loaded after app.js; it uses app.js globals (roomState, localUid, db, FX, t…).
// app.js calls into here through two hooks:
//   afterGameRender(state, firstDraw) — end of every renderGame()
//   renderLobbyExtras(state, isHost)  — inside renderLobby()
// ============================================================

// ============================================================
// B2 — "Tu turno" moment
// B3 — danger alert when someone is one organ from winning
// ============================================================

addStrings({
  'turn.yours':     ['¡Tu turno!', 'Your turn!'],
  'turn.yoursSub':  ['Juega una carta o descarta', 'Play a card or discard'],
  'danger.other':   ['¡{name} está a 1 órgano!', '{name} is 1 organ away!'],
  'danger.otherSub':['Atácale antes de que gane', 'Stop them before they win'],
  'danger.me':      ['¡Te falta 1 órgano!', "You're 1 organ away!"],
  'danger.meSub':   ['Protege tu cuerpo', 'Protect your body'],
  'timer.label':    ['Tiempo por turno', 'Time per turn'],
  'timer.off':      ['Sin límite', 'No limit'],
  'timer.s':        ['{n} s', '{n} s'],
  'timer.desc':     ['Si se acaba el tiempo, se descarta 1 carta y pasa el turno.', 'When time runs out, 1 card is discarded and the turn passes.']
});

let _wasMyTurn = null;     // was it my turn on the previous draw?
let _progressSeen = {};    // pid -> organs towards the goal on the previous draw

function afterGameRender(state, firstDraw) {
  const mine = isMyTurn(state);
  const mode = winMode(state);

  // --- B2: my turn just started ---
  if (!firstDraw && mine && _wasMyTurn === false) {
    FX.enqueue(async () => {
      if (!isMyTurn(roomState)) return;     // the turn already moved on
      FX.play('turn');
      FX.buzz([30, 50, 30]);
      const hand = document.getElementById('player-hand');
      hand?.classList.add('hand-lift');
      setTimeout(() => hand?.classList.remove('hand-lift'), 900);
      await FX.banner(t('turn.yours'), t('turn.yoursSub'), 'turn', 900);
    });
  }
  _wasMyTurn = mine;

  // --- B3: someone reached 3 of 4 ---
  for (const p of state.players) {
    const done = Math.min(progressCount(state.bodies?.[p.id], mode), ORGANS_TO_WIN);
    const before = _progressSeen[p.id];
    if (!firstDraw && before !== undefined && before < ORGANS_TO_WIN - 1 && done === ORGANS_TO_WIN - 1) {
      const me = p.id === localUid;
      const name = p.name;
      FX.enqueue(async () => {
        FX.play('danger');
        if (!me) FX.buzz([40, 60, 40]);
        await FX.banner(me ? t('danger.me') : t('danger.other', { name }),
                        me ? t('danger.meSub') : t('danger.otherSub'), 'danger', 1300);
      });
    }
    _progressSeen[p.id] = done;
  }

  updateTurnTimer(state);
  updateMenuDot(state);
  if (LOCAL_GAME) { tutorialRender(state); return; }   // guided first game (tutorial.js)
  listenThrows();
}

// Reset the per-room memory when a new game starts or we join another room
function resetGameExtras() {
  _wasMyTurn = null;
  _progressSeen = {};
  _timerFiredFor = null;
}

// ============================================================
// B2 — optional turn timer (host picks it in the lobby)
// ============================================================

const TURN_TIMER_OPTIONS = [0, 30, 60];
let _serverOffset = 0;        // server clock minus my clock (from the Realtime Database)
let _timerTick = null;
let _timerFiredFor = null;    // the turn we already auto-played for

try {
  rtdb.ref('.info/serverTimeOffset').on('value', s => { _serverOffset = s.val() || 0; });
} catch (_) {}

const serverNow = () => Date.now() + _serverOffset;

// Milliseconds left in the current turn, or null when there is no timer
function turnTimeLeft(state) {
  const limit = state?.turnTimer || 0;
  const start = state?.turnStartedAt?.toMillis?.();
  if (!limit || !start || state.status !== 'playing') return null;
  return limit * 1000 - (serverNow() - start);
}

function updateTurnTimer(state) {
  let bar = document.getElementById('turn-timer');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'turn-timer';
    bar.className = 'turn-timer hidden';
    bar.innerHTML = '<span class="tt-fill"></span><b class="tt-secs"></b>';
    document.getElementById('game-status')?.after(bar);
  }
  const on = turnTimeLeft(state) !== null;
  bar.classList.toggle('hidden', !on);
  if (on && !_timerTick) _timerTick = setInterval(timerTick, 250);
  if (!on && _timerTick) { clearInterval(_timerTick); _timerTick = null; }
  if (on) timerTick();
}

function timerTick() {
  const state = roomState;
  const left = turnTimeLeft(state);
  const bar = document.getElementById('turn-timer');
  if (left === null || !bar) { clearInterval(_timerTick); _timerTick = null; return; }

  const total = state.turnTimer * 1000;
  const secs = Math.max(0, Math.ceil(left / 1000));
  bar.querySelector('.tt-fill').style.transform = `scaleX(${Math.max(0, Math.min(1, left / total))})`;
  bar.querySelector('.tt-secs').textContent = secs + ' s';
  bar.classList.toggle('low', left < 10000);
  const mine = isMyTurn(state);
  bar.classList.toggle('mine', mine);

  // tick in the last 5 seconds of my own turn
  const tickKey = `${state.currentPlayerIndex}|${secs}`;
  if (mine && secs <= 5 && secs > 0 && bar.dataset.tick !== tickKey) {
    bar.dataset.tick = tickKey;
    FX.play('tick');
  }

  // Time's up: the player's own device throws one card away. If that device is gone,
  // the host does it a few seconds later (bots never run out of time).
  const current = state.players[state.currentPlayerIndex];
  const turnKey = `${state.currentPlayerIndex}|${state.turnStartedAt?.toMillis?.()}`;
  if (!current || current.isAI || _timerFiredFor === turnKey) return;
  const byMe   = current.id === localUid && left <= 0 && !moveInFlight;
  const byHost = current.id !== localUid && state.hostId === localUid && left <= -6000;
  if (!byMe && !byHost) return;
  _timerFiredFor = turnKey;
  const hand = state.hands?.[current.id] || [];
  const move = hand.length
    ? { kind: 'discard', cids: [hand[Math.floor(Math.random() * hand.length)].id], timeout: true }
    : { kind: 'pass', timeout: true };
  if (byMe) { clearSelection(); submitMove(move); }
  else runMove(current.id, move).catch(() => {});
}

// ============================================================
// Y5 — reconnect grace: countdown on the seat of someone whose connection dropped
// ============================================================

addStrings({
  'rc.label': ['Reconectando…', 'Reconnecting…'],
  'rc.turn':  ['Reconectando… {s} s', 'Reconnecting… {s} s']
});

setInterval(() => {
  const state = roomState;
  if (!state || state.status !== 'playing' || LOCAL_GAME) return;
  document.querySelectorAll('.rc-badge').forEach(b => {
    const left = Math.max(0, Math.ceil((RECONNECT_TURN_GRACE - (Date.now() - +b.dataset.since)) / 1000));
    b.textContent = b.dataset.turn === '1' ? t('rc.turn', { s: left }) : t('rc.label');
  });
  checkReconnectGrace(state);
}, 1000);

async function handleSetTurnTimer(sec) {
  if (!roomState || roomState.status !== 'lobby' || roomState.hostId !== localUid) return;
  if (!TURN_TIMER_OPTIONS.includes(sec)) return;
  await db.collection(ROOMS).doc(currentRoomId).update({
    turnTimer: sec,
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  });
}

// ============================================================
// B5 — preview words on every place you can play the selected card
// ============================================================

addStrings({
  'pv.infect':      ['Infectar', 'Infect'],
  'pv.destroy':     ['Destruir', 'Destroy'],
  'pv.killVaccine': ['Quitar vacuna', 'Break vaccine'],
  'pv.cure':        ['Curar', 'Cure'],
  'pv.vaccinate':   ['Vacunar', 'Vaccinate'],
  'pv.immunize':    ['Inmunizar', 'Make immune'],
  'pv.steal':       ['Robar', 'Steal'],
  'pv.transplant':  ['Cambiar', 'Swap']
});

// ============================================================
// B4 — hold a card (or hover it on a computer) to see it big
// ============================================================

addStrings({
  'zoom.organ':      ['Colócalo en tu cuerpo. No puedes tener dos órganos del mismo color.', "Place it in your body. You can't have two organs of the same colour."],
  'zoom.organMulti': ['Cuenta como cualquier color para ganar.', 'Counts as any colour towards winning.'],
  'zoom.virus':      ['Juégalo sobre un órgano rival de su color. 1 virus infecta, 2 lo destruyen. Rompe una vacuna.', "Play it on a rival's organ of its colour. 1 virus infects, 2 destroy it. Breaks a vaccine."],
  'zoom.medicine':   ['Juégala sobre uno de tus órganos de su color: cura un virus, vacuna, y con 2 queda inmune.', 'Play it on one of your organs of its colour: cures a virus, vaccinates, and 2 make it immune.'],
  'zoom.multi':      ['Multicolor: sirve para cualquier color.', 'Multicolour: works on any colour.'],
  'zoom.transplant': ['Intercambia un órgano entre dos jugadores (no inmunes, sin repetir colores).', 'Swap one organ between any two players (not immune, no repeated colours).'],
  'zoom.thief':      ['Roba un órgano no inmune de otro jugador, de un color que no tengas.', "Steal a non-immune organ from another player, in a colour you don't have."],
  'zoom.contagion':  ['Pasa todos los virus que puedas de tus órganos a órganos libres de los demás.', "Move as many of your viruses as you can onto other players' free organs."],
  'zoom.glove':      ['Todos los demás tiran su mano y pierden su próximo turno.', 'Everyone else throws away their hand and loses their next turn.'],
  'zoom.error':      ['Cambia todo tu cuerpo por el de otro jugador.', "Swap your whole body with another player's."]
});

function zoomText(card) {
  if (card.type === 'treatment') return t('zoom.' + card.kind);
  if (card.type === 'organ') return card.color === 'multi' ? `${t('zoom.organ')} ${t('zoom.organMulti')}` : t('zoom.organ');
  return t('zoom.' + card.type) + (card.color === 'multi' ? ' ' + t('zoom.multi') : '');
}

let _zoomEl = null, _zoomTimer = null, _zoomSwallowClick = false;

function showZoom(cardEl) {
  const cid = cardEl.dataset.cid;
  const state = roomState;
  const card = (state?.hands?.[localUid] || []).find(c => c.id === cid)
            || (state?.discardPile || []).find(c => c.id === cid);
  if (!card) return;
  hideZoom();
  _zoomEl = document.createElement('div');
  _zoomEl.className = 'card-zoom';
  _zoomEl.innerHTML = `${cardHTML(card, 'zoomed')}<p>${esc(zoomText(card))}</p>`;
  document.body.appendChild(_zoomEl);
  // Sit above the card, kept inside the screen
  const r = cardEl.getBoundingClientRect();
  const zr = _zoomEl.getBoundingClientRect();
  const left = Math.max(8, Math.min(innerWidth - zr.width - 8, r.left + r.width / 2 - zr.width / 2));
  const top  = r.top - zr.height - 12 > 8 ? r.top - zr.height - 12 : Math.min(innerHeight - zr.height - 8, r.bottom + 12);
  _zoomEl.style.left = left + 'px';
  _zoomEl.style.top  = top + 'px';
  FX.play('select');
}
function hideZoom() {
  clearTimeout(_zoomTimer);
  _zoomEl?.remove();
  _zoomEl = null;
}

// Long-press on touch screens, a short hover with a mouse
(function setupZoom() {
  const isCard = e => e.target.closest?.('#player-hand .vcard[data-cid], #discard-top .vcard[data-cid]');
  let startX = 0, startY = 0;
  document.addEventListener('pointerdown', e => {
    const el = isCard(e);
    if (!el || e.pointerType === 'mouse') return;
    startX = e.clientX; startY = e.clientY;
    clearTimeout(_zoomTimer);
    _zoomTimer = setTimeout(() => { showZoom(el); _zoomSwallowClick = true; FX.buzz(15); }, 450);
  });
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' && (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10)) clearTimeout(_zoomTimer);
  });
  ['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, e => {
    if (e.pointerType !== 'mouse') { clearTimeout(_zoomTimer); if (_zoomEl) setTimeout(hideZoom, 80); }
  }));
  // A long-press must not also select the card. A normal click hides the zoom and
  // keeps it away for that card until the mouse leaves it (you're busy aiming).
  let clickedEl = null;
  document.addEventListener('click', e => {
    const el = isCard(e);
    if (_zoomSwallowClick && el) { e.stopPropagation(); e.preventDefault(); }
    else if (el) { hideZoom(); clickedEl = el.dataset.cid; }
    _zoomSwallowClick = false;
  }, true);
  // Phones show a menu on long-press; not on our cards
  document.addEventListener('contextmenu', e => { if (isCard(e)) e.preventDefault(); });
  // Mouse: hover for a moment
  document.addEventListener('mouseover', e => {
    const el = isCard(e);
    if (!el || el.dataset.cid === clickedEl) return;
    clearTimeout(_zoomTimer);
    _zoomTimer = setTimeout(() => {
      // the board redraws often, so look the card up again by its id
      const now = document.querySelector(`#player-hand .vcard[data-cid="${CSS.escape(el.dataset.cid)}"], #discard-top .vcard[data-cid="${CSS.escape(el.dataset.cid)}"]`);
      if (now?.matches(':hover') && el.dataset.cid !== clickedEl) showZoom(now);
    }, 650);
  });
  document.addEventListener('mouseout', e => {
    const el = isCard(e);
    if (el && !e.relatedTarget?.closest?.(`.vcard[data-cid="${CSS.escape(el.dataset.cid)}"]`)) { hideZoom(); clickedEl = null; }
  });
})();

// ============================================================
// B6 — settings menu in the game's top bar
// ============================================================

addStrings({
  'menu.game':       ['Partida', 'Game'],
  'menu.end':        ['Votar para terminar la partida', 'Vote to end the game'],
  'menu.sound':      ['Sonido', 'Sound'],
  'menu.music':      ['Música de fondo', 'Background music'],
  'menu.sfx':        ['Efectos de sonido', 'Sound effects'],
  'menu.volume':     ['Volumen', 'Volume'],
  'menu.notif':      ['Avisos cuando es tu turno', 'Alerts when it is your turn'],
  'menu.shared':     ['Música compartida', 'Shared music'],
  'menu.screen':     ['Pantalla', 'Display'],
  'menu.vibrate':    ['Vibración', 'Vibration'],
  'menu.calm':       ['Modo calma (menos movimiento)', 'Calm mode (less motion)'],
  'menu.colorblind': ['Marcas para daltónicos', 'Colour-blind marks'],
  'menu.lang':       ['Idioma', 'Language'],
  'menu.title':      ['Ajustes', 'Settings']
});

function toggleGameMenu(e) {
  e?.stopPropagation();
  const menu = document.getElementById('game-menu');
  const open = menu.classList.contains('hidden');
  menu.classList.toggle('hidden', !open);
  document.getElementById('menu-btn')?.setAttribute('aria-expanded', String(open));
  if (open) syncMenu();
}
function closeGameMenu() {
  document.getElementById('game-menu')?.classList.add('hidden');
  document.getElementById('menu-btn')?.setAttribute('aria-expanded', 'false');
}

// Clicking anywhere on a row presses its button; clicking outside closes the menu
document.addEventListener('click', e => {
  const menu = document.getElementById('game-menu');
  if (!menu || menu.classList.contains('hidden')) return;
  const row = e.target.closest('.menu-row');
  if (row && menu.contains(row)) {
    if (!e.target.closest('button, input')) { row.querySelector('button')?.click(); return; }
    // Buttons that open a window close the menu behind them
    if (e.target.closest('#spotify-btn, #lastfm-btn, #end-game-btn')) closeGameMenu();
    return;
  }
  if (!menu.contains(e.target) && !e.target.closest('#menu-btn')) closeGameMenu();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeGameMenu(); hideZoom(); } });

function toggleFxPref(key) {
  FX.setPref(key, !FX.prefs[key]);
  if (key === 'sfx' && FX.prefs.sfx) FX.play('pop');
  if (key === 'vibrate' && FX.prefs.vibrate) FX.buzz(40);
  syncMenu();
}
function setFxVolume(v) {
  FX.setPref('vol', Math.max(0, Math.min(1, v / 100)));
  clearTimeout(setFxVolume._t);
  setFxVolume._t = setTimeout(() => FX.play('pop'), 120);   // a sample at the new volume
}

// Puts the switches in the menu in line with the saved preferences
function syncMenu() {
  for (const key of ['sfx', 'vibrate', 'calm', 'colorblind']) {
    document.getElementById(`${key}-toggle-btn`)?.setAttribute('aria-pressed', String(!!FX.prefs[key]));
  }
  const vol = document.getElementById('sfx-volume');
  if (vol) { vol.value = Math.round(FX.prefs.vol * 100); vol.disabled = !FX.prefs.sfx; }
  // Phones without vibration (iPhone) don't need the switch
  if (!navigator.vibrate) document.getElementById('vibrate-toggle-btn')?.closest('.menu-row')?.classList.add('hidden');
  document.querySelectorAll('.lang-btn').forEach(b => b.classList.toggle('selected', b.dataset.lang === LANG));
}

// Dot on ⚙️ when someone wants to end the game (the button now lives in the menu)
function updateMenuDot(state) {
  const votes = state.endVotes || [];
  document.getElementById('menu-dot')?.classList.toggle('hidden', !(votes.length && !votes.includes(localUid)));
}

// Redraw whatever is on screen in the new language
document.addEventListener('langchange', () => {
  syncMenu();
  const s = roomState;
  if (!s) return;
  if (s.status === 'lobby') renderLobby(s);
  else if (s.status === 'playing') renderGame(s);
  else if (s.status === 'ended') renderWinner(s);
});

applyStaticI18n();
syncMenu();

// ============================================================
// R6 — winner celebration
// G4 — match awards + running score in the room
// G5 — my stats and badges (saved on this device)
// ============================================================

addStrings({
  'win.series':      ['Marcador de la sala', 'Room score'],
  'win.awards':      ['Premios de la partida', 'Match awards'],
  'win.newBadge':    ['¡Nueva insignia!', 'New badge!'],
  'aw.zero':         ['Paciente cero', 'Patient zero'],
  'aw.zeroWhy':      ['{n} virus jugados', '{n} viruses played'],
  'aw.surgeon':      ['Cirujano implacable', 'Ruthless surgeon'],
  'aw.surgeonWhy':   ['{n} órganos destruidos', '{n} organs destroyed'],
  'aw.thief':        ['Ladrón del año', 'Thief of the year'],
  'aw.thiefWhy':     ['{n} órganos robados', '{n} organs stolen'],
  'aw.doctor':       ['Médico de guardia', 'Doctor on call'],
  'aw.doctorWhy':    ['{n} medicinas', '{n} medicines'],
  'aw.punch':        ['Saco de boxeo', 'Punching bag'],
  'aw.punchWhy':     ['atacado {n} veces', 'attacked {n} times'],
  'aw.chaos':        ['Mago del caos', 'Chaos wizard'],
  'aw.chaosWhy':     ['{n} tratamientos', '{n} treatments'],

  'stats.open':      ['Tus estadísticas e insignias', 'Your stats and badges'],
  'stats.title':     ['Tus estadísticas', 'Your stats'],
  'stats.games':     ['Partidas', 'Games'],
  'stats.wins':      ['Victorias', 'Wins'],
  'stats.rate':      ['% victorias', 'Win rate'],
  'stats.streak':    ['Mejor racha', 'Best streak'],
  'stats.viruses':   ['Virus jugados', 'Viruses played'],
  'stats.destroyed': ['Órganos destruidos', 'Organs destroyed'],
  'stats.cured':     ['Curas', 'Cures'],
  'stats.stolen':    ['Robos', 'Steals'],
  'stats.badges':    ['Insignias', 'Badges'],
  'stats.local':     ['Se guardan en este dispositivo.', 'Saved on this device.'],
  'stats.close':     ['Cerrar', 'Close'],
  'stats.none':      ['Juega una partida para empezar.', 'Play a game to get started.'],

  'b.first':       ['Primera victoria', 'First win'],
  'b.firstWhy':    ['Gana una partida', 'Win a game'],
  'b.clean':       ['Paciente sano', 'Clean bill of health'],
  'b.cleanWhy':    ['Gana sin que nadie te ataque', 'Win without being attacked'],
  'b.surgeon':     ['Cirujano', 'Surgeon'],
  'b.surgeonWhy':  ['Destruye 3 órganos en una partida', 'Destroy 3 organs in one game'],
  'b.thief':       ['Manos rápidas', 'Quick hands'],
  'b.thiefWhy':    ['Roba 2 órganos en una partida', 'Steal 2 organs in one game'],
  'b.doctor':      ['Médico de guardia', 'Doctor on call'],
  'b.doctorWhy':   ['Juega 5 medicinas en una partida', 'Play 5 medicines in one game'],
  'b.streak':      ['Racha de 3', 'Hat trick'],
  'b.streakWhy':   ['Gana 3 partidas seguidas', 'Win 3 games in a row'],
  'b.untouch':     ['Intocable', 'Untouchable'],
  'b.untouchWhy':  ['Gana en modo Inmune', 'Win in Immune mode'],
  'b.fortress':    ['Fortaleza', 'Fortress'],
  'b.fortressWhy': ['Termina con 4 órganos inmunes', 'Finish with 4 immune organs'],
  'b.veteran':     ['Veterano', 'Veteran'],
  'b.veteranWhy':  ['Juega 10 partidas', 'Play 10 games'],
  'b.legend':      ['Leyenda', 'Legend'],
  'b.legendWhy':   ['Gana 10 partidas', 'Win 10 games']
});

// ---------- G4: awards ----------
const AWARDS = [
  { id: 'zero',    icon: '🦠', stat: 'viruses' },
  { id: 'surgeon', icon: '🔪', stat: 'destroyed' },
  { id: 'thief',   icon: '🦹', stat: 'stolen' },
  { id: 'doctor',  icon: '🩺', stat: 'meds' },
  { id: 'chaos',   icon: '🌀', stat: 'tricks' },
  { id: 'punch',   icon: '🥊', stat: 'hits' }
];

// Each award goes to whoever has the most of its count (at least 2, ties: nobody)
function matchAwards(state) {
  const stats = state.stats || {};
  const out = [];
  for (const a of AWARDS) {
    let best = null, bestN = 1, tie = false;
    for (const p of state.players) {
      const n = stats[p.id]?.[a.stat] || 0;
      if (n > bestN) { best = p; bestN = n; tie = false; }
      else if (n === bestN && best) tie = true;
    }
    if (best && !tie) out.push({ ...a, name: best.name, n: bestN });
  }
  return out;
}

// ---------- G5: my stats ----------
const MY_STATS_KEY = 'virusMyStats';
const BADGES = [
  { id: 'first',    icon: '🏆', test: c => c.won },
  { id: 'clean',    icon: '🧼', test: c => c.won && !c.ms.hits },
  { id: 'surgeon',  icon: '🔪', test: c => (c.ms.destroyed || 0) >= 3 },
  { id: 'thief',    icon: '🦹', test: c => (c.ms.stolen || 0) >= 2 },
  { id: 'doctor',   icon: '🩺', test: c => (c.ms.meds || 0) >= 5 },
  { id: 'streak',   icon: '🔥', test: c => c.s.streak >= 3 },
  { id: 'untouch',  icon: '🔒', test: c => c.won && c.mode === 'immune' },
  { id: 'fortress', icon: '🏰', test: c => c.body.filter(isImmune).length >= 4 },
  { id: 'veteran',  icon: '🎖️', test: c => c.s.games >= 10 },
  { id: 'legend',   icon: '👑', test: c => c.s.wins >= 10 }
];

function loadMyStats() {
  const base = { games: 0, wins: 0, streak: 0, best: 0, viruses: 0, destroyed: 0, cured: 0, stolen: 0, modes: {}, badges: {}, recorded: [] };
  try { return Object.assign(base, JSON.parse(localStorage.getItem(MY_STATS_KEY) || '{}')); } catch (_) { return base; }
}
function saveMyStats(s) {
  try { localStorage.setItem(MY_STATS_KEY, JSON.stringify(s)); } catch (_) {}
}

// Adds a finished game to my stats once. Returns the badges it unlocked.
function recordMyGame(state, gameKey) {
  if (!state.players?.some(p => p.id === localUid)) return [];
  const s = loadMyStats();
  if (s.recorded.includes(gameKey)) return [];
  s.recorded = [...s.recorded, gameKey].slice(-30);
  const won  = state.winner === localUid;
  const mode = winMode(state);
  const ms   = state.stats?.[localUid] || {};
  s.games++;
  if (won) { s.wins++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0;
  const m = s.modes[mode] || (s.modes[mode] = { g: 0, w: 0 });
  m.g++; if (won) m.w++;
  for (const k of ['viruses', 'destroyed', 'cured', 'stolen']) s[k] += ms[k] || 0;
  const ctx = { s, won, mode, ms, body: state.bodies?.[localUid] || [] };
  const fresh = BADGES.filter(b => !s.badges[b.id] && b.test(ctx));
  for (const b of fresh) s.badges[b.id] = new Date().toISOString().slice(0, 10);
  saveMyStats(s);
  return fresh;
}

// ---------- confetti ----------
function confetti(ms = 3500, count = 170) {
  if (!FX.motion()) return;
  const cv = document.createElement('canvas');
  cv.className = 'fx-confetti';
  cv.width = innerWidth * devicePixelRatio;
  cv.height = innerHeight * devicePixelRatio;
  FX.layer().appendChild(cv);
  const g = cv.getContext('2d');
  g.scale(devicePixelRatio, devicePixelRatio);
  const cols = [COLOR_HEX.red, COLOR_HEX.yellow, COLOR_HEX.green, COLOR_HEX.blue, '#ffffff'];
  const bits = Array.from({ length: count }, () => ({
    x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * .6,
    vx: (Math.random() - .5) * 2.4, vy: 2 + Math.random() * 3.2,
    r: Math.random() * Math.PI, vr: (Math.random() - .5) * .3,
    w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, c: cols[Math.floor(Math.random() * cols.length)]
  }));
  const t0 = performance.now();
  (function frame(now) {
    const age = now - t0;
    g.clearRect(0, 0, innerWidth, innerHeight);
    g.globalAlpha = Math.max(0, Math.min(1, (ms - age) / 600));
    for (const b of bits) {
      b.x += b.vx; b.y += b.vy; b.r += b.vr; b.vy += .03;
      g.save(); g.translate(b.x, b.y); g.rotate(b.r);
      g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.r * 2)));
      g.restore();
    }
    if (age < ms) requestAnimationFrame(frame); else cv.remove();
  })(t0);
}

let _celebrated = null;

// Look 10: words for the bigger victory moment
addStrings({
  'look.victory': ['¡VICTORIA!', 'VICTORY!'],
  'look.winLine': ['{p} cartas jugadas · {h} ataques recibidos', '{p} cards played · {h} attacks taken']
});

// Look 10: the winner's organs, all wearing sunglasses, for the dancing row
function victoryBodyHTML(state, pid) {
  return (state.bodies?.[pid] || []).map(slot =>
    `<div class="organ-slot c-${slot.organ.color} st-free">${iconSVG('organ', slot.organ.color, '', 'cool')}</div>`
  ).join('');
}

function afterWinnerRender(state) {
  // Guided first game: celebrate, then the tutorial's own finish window
  if (LOCAL_GAME) {
    if (_celebrated !== 'tutorial') {
      _celebrated = 'tutorial';
      FX.play('win');
      confetti(4200, 200);
      tutorialOutro();
    }
    return;
  }
  const card = document.querySelector('.winner-card');
  const standings = document.getElementById('winner-standings');
  if (!card || !standings) return;

  // The winner's body, big, beating (only when they won with their body)
  let hero = document.getElementById('winner-hero');
  if (!hero) {
    hero = document.createElement('div');
    hero.id = 'winner-hero';
    hero.className = 'winner-hero';
    standings.before(hero);
  }
  const showBody = state.winner && (state.bodies?.[state.winner] || []).length;
  // Look 10: when I win, a bouncing multicolour "¡VICTORIA!" above the title; the winner's
  // organs dance with sunglasses on; one line says how the game went for the winner
  const iWon = state.winner === localUid;
  let word = document.getElementById('winner-word');
  if (!word) {
    word = document.createElement('div');
    word.id = 'winner-word';
    word.className = 'winner-word';
    word.setAttribute('aria-hidden', 'true');
    document.getElementById('winner-title')?.before(word);
  }
  word.innerHTML = iWon ? [...t('look.victory')].map((ch, i) => `<b style="--i:${i}">${esc(ch)}</b>`).join('') : '';
  const ws = state.stats?.[state.winner];
  const line = ws && state.winnerReason !== 'vote'
    ? `<div class="winner-line">${esc(t('look.winLine', { p: ws.plays || 0, h: ws.hits || 0 }))}</div>` : '';
  hero.innerHTML = showBody ? `<div class="body-row big victory">${victoryBodyHTML(state, state.winner)}</div>${line}` : '';

  // Awards + room score
  let extra = document.getElementById('winner-extra');
  if (!extra) {
    extra = document.createElement('div');
    extra.id = 'winner-extra';
    extra.className = 'winner-extra';
    standings.after(extra);
  }
  const awards = matchAwards(state);
  const series = Object.entries(state.series || {}).sort((a, b) => b[1] - a[1]);
  const totalGames = series.reduce((n, [, w]) => n + w, 0);
  extra.innerHTML =
    (awards.length ? `<div class="win-sec"><div class="mode-label">${t('win.awards')}</div><div class="award-list">${
      awards.map(a => `<div class="award"><span class="award-icon">${a.icon}</span><span class="award-text"><b>${t('aw.' + a.id)}</b><span class="award-who">${esc(a.name)}</span><span class="award-why">${t('aw.' + a.id + 'Why', { n: a.n })}</span></span></div>`).join('')
    }</div></div>` : '') +
    (totalGames >= 2 ? `<div class="win-sec"><div class="mode-label">${t('win.series')}</div><div class="series">${
      series.map(([name, w]) => `<span class="series-item ${name === state.winnerName ? 'lead' : ''}">${esc(name)} <b>${w}</b></span>`).join('')
    }</div></div>` : '');

  // Once per finished game: sound, confetti, stats, new badges
  const gameKey = `${currentRoomId}|${state.lastAction?.id || ''}|${state.winner}|${state.winnerReason}`;
  if (_celebrated === gameKey) return;
  _celebrated = gameKey;
  const won = state.winner === localUid;
  FX.play(won ? 'win' : 'lose');
  if (won) FX.buzz([60, 40, 60, 40, 160]);
  confetti(won ? 4200 : 2600, won ? 200 : 90);
  const fresh = recordMyGame(state, gameKey);
  fresh.forEach((b, i) => setTimeout(() => badgeToast(b), 1200 + i * 1600));
  updateStatsLink();
}

function badgeToast(b) {
  const el = document.createElement('div');
  el.className = 'badge-toast';
  el.innerHTML = `<span class="bt-icon">${b.icon}</span><span><small>${t('win.newBadge')}</small><b>${t('b.' + b.id)}</b><span>${t('b.' + b.id + 'Why')}</span></span>`;
  document.body.appendChild(el);
  FX.play('immunize');
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
}

// ---------- the stats window (from the start page) ----------
function openMyStats() {
  const s = loadMyStats();
  const rate = s.games ? Math.round(100 * s.wins / s.games) + '%' : '—';
  const tile = (k, v) => `<div class="st-tile"><b>${v}</b><span>${t('stats.' + k)}</span></div>`;
  let modal = document.getElementById('stats-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'stats-modal';
    modal.className = 'spotify-modal';
    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });
    document.body.appendChild(modal);
  }
  modal.innerHTML = `<div class="spotify-modal-card stats-card">
    <h3 class="spotify-modal-title">🏅 ${t('stats.title')}</h3>
    ${s.games ? '' : `<p class="spotify-modal-desc">${t('stats.none')}</p>`}
    <div class="st-grid">
      ${tile('games', s.games)}${tile('wins', s.wins)}${tile('rate', rate)}${tile('streak', s.best)}
      ${tile('viruses', s.viruses)}${tile('destroyed', s.destroyed)}${tile('cured', s.cured)}${tile('stolen', s.stolen)}
    </div>
    <div class="mode-label" style="align-self:flex-start">${t('stats.badges')} · ${Object.keys(s.badges).length}/${BADGES.length}</div>
    <div class="badge-grid">${BADGES.map(b => `
      <div class="badge ${s.badges[b.id] ? 'got' : 'locked'}" title="${esc(t('b.' + b.id + 'Why'))}">
        <span class="badge-icon">${b.icon}</span><b>${t('b.' + b.id)}</b><span>${t('b.' + b.id + 'Why')}</span>
      </div>`).join('')}
    </div>
    <p class="spotify-modal-desc">${t('stats.local')}</p>
    <div class="spotify-modal-btns"><button class="btn btn-primary btn-sm" onclick="document.getElementById('stats-modal').classList.add('hidden')">${t('stats.close')}</button></div>
  </div>`;
  modal.classList.remove('hidden');
}

// The start page link shows my win count
function updateStatsLink() {
  const el = document.getElementById('stats-link-count');
  if (!el) return;
  const s = loadMyStats();
  el.textContent = s.games ? ` · ${s.wins}/${s.games}` : '';
}
document.addEventListener('langchange', updateStatsLink);
updateStatsLink();

// ============================================================
// LOBBY EXTRAS
// ============================================================

function lobbyExtrasArea() {
  let el = document.getElementById('lobby-extras-area');
  if (!el) {
    el = document.createElement('div');
    el.id = 'lobby-extras-area';
    el.className = 'lobby-extras-area';
    document.querySelector('.lobby-card').insertBefore(el, document.querySelector('.lobby-actions'));
  }
  return el;
}

// ============================================================
// G6 — throw reactions at players
// Tap another player's seat (when you are not choosing a target) and throw something.
// Throws go through the Realtime Database (rooms/<code>/reactions), are seen by
// everyone in the room and deleted after a few seconds. Nothing is saved.
// ============================================================

addStrings({
  'throw.title': ['Lanzar a {name}', 'Throw at {name}']
});

const THROWABLES = ['💊', '🦠', '🍅', '💐', '🤡', '👏'];
let _throwPicker = null, _lastThrow = 0, _reactRef = null, _reactRoom = null;

function openThrowPicker(seatEl) {
  closeThrowPicker();
  const pid = seatEl.dataset.uid;
  const p = roomState?.players.find(x => x.id === pid);
  if (!p) return;
  _throwPicker = document.createElement('div');
  _throwPicker.className = 'throw-picker';
  _throwPicker.innerHTML = `<div class="tp-title">${esc(t('throw.title', { name: p.name }))}</div>
    <div class="tp-row">${THROWABLES.map(e => `<button type="button" class="tp-btn" data-emoji="${e}">${e}</button>`).join('')}</div>`;
  document.body.appendChild(_throwPicker);
  const r = seatEl.getBoundingClientRect(), pr = _throwPicker.getBoundingClientRect();
  _throwPicker.style.left = Math.max(8, Math.min(innerWidth - pr.width - 8, r.left + r.width / 2 - pr.width / 2)) + 'px';
  _throwPicker.style.top  = (r.bottom + 8) + 'px';
  _throwPicker.addEventListener('click', e => {
    const b = e.target.closest('.tp-btn');
    if (!b) return;
    sendThrow(pid, b.dataset.emoji);
    closeThrowPicker();
  });
}
function closeThrowPicker() { _throwPicker?.remove(); _throwPicker = null; }

document.addEventListener('click', e => {
  if (_throwPicker && !_throwPicker.contains(e.target)) { closeThrowPicker(); if (!e.target.closest('.opponent')) return; }
  const seat = e.target.closest('#opponents-row .opponent');
  if (!seat || seat.classList.contains('targetable-player') || e.target.closest('.organ-slot.targetable')) return;
  if (roomState?.status !== 'playing' || LOCAL_GAME) return;
  openThrowPicker(seat);
});

function sendThrow(to, emoji) {
  if (!currentRoomId || Date.now() - _lastThrow < 1200) return;
  _lastThrow = Date.now();
  const ref = rtdb.ref(`rooms/${currentRoomId}/reactions`).push();
  ref.set({ from: localUid, to, emoji, t: firebase.database.ServerValue.TIMESTAMP })
    .then(() => setTimeout(() => ref.remove().catch(() => {}), 8000))
    .catch(err => console.warn('[throw]', err));
}

// Listen for throws in the current room (re-attached when the room changes)
function listenThrows() {
  if (_reactRoom === currentRoomId) return;
  _reactRef?.off();
  _reactRef = null;
  _reactRoom = currentRoomId;
  if (!currentRoomId) return;
  _reactRef = rtdb.ref(`rooms/${currentRoomId}/reactions`).limitToLast(5);
  _reactRef.on('child_added', snap => {
    const r = snap.val();
    if (!r || serverNow() - (r.t || 0) > 6000) return;   // old ones from before I joined
    showThrow(r.from, r.to, r.emoji);
  });
}

function seatOf(pid) {
  if (pid === localUid) return document.getElementById('my-body')?.getBoundingClientRect();
  return document.querySelector(`.opponent[data-uid="${CSS.escape(pid)}"]`)?.getBoundingClientRect();
}

function showThrow(from, to, emoji) {
  if (document.hidden || !THROWABLES.includes(emoji)) return;
  const a = seatOf(from) || { left: innerWidth / 2, top: innerHeight, width: 0, height: 0 };
  const b = seatOf(to);
  if (!b) return;
  const el = document.createElement('div');
  el.className = 'fx-icon fx-throw';
  el.textContent = emoji;
  FX.layer().appendChild(el);
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2, bx = b.left + b.width / 2, by = b.top + b.height / 2;
  const land = () => {
    el.remove();
    const splat = emoji === '🍅' ? ['#e53935', '#ff6b6b', '#8b0000'] : emoji === '💐' ? ['#ff8fc7', '#ffd54a', '#7dffb0'] : ['#ffffff', '#ffd54a'];
    FX.burst(b, splat, 12, 50);
    FX.popIcon(b, emoji, 1.8);
    FX.play('pop');
    if (to === localUid) FX.buzz(30);
    FX.shake(to === localUid ? document.getElementById('my-body') : document.querySelector(`.opponent[data-uid="${CSS.escape(to)}"]`));
  };
  if (!FX.motion()) { land(); return; }
  const mx = (ax + bx) / 2, my = Math.min(ay, by) - 90;
  el.animate([
    { transform: `translate(${ax}px, ${ay}px) translate(-50%,-50%) rotate(0) scale(.8)` },
    { transform: `translate(${mx}px, ${my}px) translate(-50%,-50%) rotate(360deg) scale(1.3)`, offset: .5 },
    { transform: `translate(${bx}px, ${by}px) translate(-50%,-50%) rotate(720deg) scale(1)` }
  ], { duration: 650, easing: 'ease-in-out' }).onfinish = land;
}

// ============================================================
// G1 — "Jugar contra bots": one tap from the start page into a game with 3 bots
// G2 — bot level picked by the host
// ============================================================

addStrings({
  'land.bots':        ['Jugar contra bots', 'Play against bots'],
  'land.players':     ['De 2 a 6 jugadores · No se necesita cuenta', '2 to 6 players · No account needed'],
  'land.defaultName': ['Jugador', 'Player'],
  'bots.level':       ['Nivel de los bots', 'Bot level'],
  'bots.easy':        ['Fácil', 'Easy'],
  'bots.normal':      ['Normal', 'Normal'],
  'bots.hard':        ['Difícil', 'Hard'],
  'bots.easyDesc':    ['Se equivocan a menudo. Ideal para aprender.', 'They make mistakes often. Good for learning.'],
  'bots.normalDesc':  ['Juegan bien, con algo de suerte.', 'They play well, with a bit of luck.'],
  'bots.hardDesc':    ['Atacan a quien va ganando y no regalan nada.', 'They attack the leader and give nothing away.']
});

const waitFor = (test, ms = 8000) => new Promise(res => {
  const t0 = Date.now();
  (function check() {
    if (test()) return res(true);
    if (Date.now() - t0 > ms) return res(false);
    setTimeout(check, 120);
  })();
});

let _quickBusy = false;
async function handleQuickBots() {
  if (_quickBusy) return;
  const input = document.getElementById('player-name');
  if (!input.value.trim()) input.value = t('land.defaultName');
  _quickBusy = true;
  try {
    await handleCreate();                         // creates the room and opens the lobby
    if (!currentRoomId) return;
    await waitFor(() => roomState?.players?.length >= 1);
    // three bots with different personalities, in one write
    const players = [...roomState.players];
    const bots = [];
    for (let i = 0; i < 3; i++) { const b = makeBot([...players, ...bots]); bots.push(b); }
    await db.collection(ROOMS).doc(currentRoomId).update({
      players: firebase.firestore.FieldValue.arrayUnion(...bots),
      lastActivity: firebase.firestore.FieldValue.serverTimestamp()
    });
    await waitFor(() => roomState?.players?.length >= 4);
    await handleStart();
  } catch (e) {
    console.error('quick bots failed', e);
    showLandingError(t('err.generic'));
  } finally {
    _quickBusy = false;
  }
}

async function handleSetBotLevel(level) {
  if (!roomState || roomState.status !== 'lobby' || roomState.hostId !== localUid) return;
  if (!BOT_LEVELS[level]) return;
  await db.collection(ROOMS).doc(currentRoomId).update({
    botLevel: level,
    lastActivity: firebase.firestore.FieldValue.serverTimestamp()
  });
}

// ============================================================
// G3 — invite link, QR code, WhatsApp
// ============================================================

addStrings({
  'err.generic':   ['Algo salió mal. Intenta de nuevo.', 'Something went wrong. Try again.'],
  'inv.title':     ['Invita a tus amigos', 'Invite your friends'],
  'inv.copy':      ['Copiar enlace', 'Copy link'],
  'inv.copied':    ['¡Copiado!', 'Copied!'],
  'inv.whatsapp':  ['WhatsApp', 'WhatsApp'],
  'inv.share':     ['Compartir', 'Share'],
  'inv.qr':        ['Código QR', 'QR code'],
  'inv.qrHelp':    ['Escanéalo con la cámara del móvil para entrar.', 'Scan it with a phone camera to join.'],
  'inv.msg':       ['¡Juega VIRUS! conmigo! Entra aquí: {url}', 'Play VIRUS! with me! Join here: {url}'],
  'inv.joining':   ['Entrando en la sala {code}…', 'Joining room {code}…'],
  'inv.needName':  ['Escribe tu nombre y pulsa Unirse para entrar en la sala {code}.', 'Type your name and press Join to enter room {code}.']
});

const inviteURL = () => `${location.origin}${location.pathname}?sala=${currentRoomId}`;

function inviteHTML(state) {
  return `<div class="lobby-row invite">
    <div class="mode-label">${t('inv.title')}</div>
    <div class="invite-btns">
      <button type="button" class="seg-btn" id="inv-copy" onclick="copyInviteLink(this)">🔗 ${t('inv.copy')}</button>
      <a class="seg-btn inv-wa" href="https://wa.me/?text=${encodeURIComponent(t('inv.msg', { url: inviteURL() }))}" target="_blank" rel="noopener">💬 ${t('inv.whatsapp')}</a>
      ${navigator.share ? `<button type="button" class="seg-btn" onclick="shareInvite()">📤 ${t('inv.share')}</button>` : ''}
      <button type="button" class="seg-btn" onclick="toggleInviteQR()" aria-expanded="${_qrOpen}">▦ ${t('inv.qr')}</button>
    </div>
    <div id="invite-qr" class="invite-qr ${_qrOpen ? '' : 'hidden'}"><div id="invite-qr-code"></div><p class="mode-desc">${t('inv.qrHelp')}</p></div>
  </div>`;
}

let _qrOpen = false;
function afterInviteRender() {
  if (_qrOpen) drawInviteQR();
}

function copyInviteLink(btn) {
  const done = () => { btn.textContent = '✓ ' + t('inv.copied'); setTimeout(() => { btn.textContent = '🔗 ' + t('inv.copy'); }, 1500); };
  navigator.clipboard?.writeText(inviteURL()).then(done, done) ?? done();
}
function shareInvite() {
  navigator.share?.({ title: 'VIRUS!', text: t('inv.msg', { url: '' }).trim(), url: inviteURL() }).catch(() => {});
}
function toggleInviteQR() {
  _qrOpen = !_qrOpen;
  if (roomState) renderLobby(roomState);
}

// The QR library is only downloaded the first time someone opens the QR code
let _qrLib = null;
function drawInviteQR() {
  const box = document.getElementById('invite-qr-code');
  if (!box) return;
  _qrLib = _qrLib || new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
  _qrLib.then(() => {
    if (box.dataset.url === inviteURL()) return;
    box.innerHTML = '';
    box.dataset.url = inviteURL();
    new QRCode(box, { text: inviteURL(), width: 172, height: 172, colorDark: '#0b1226', colorLight: '#ffffff' });
  }).catch(() => { _qrLib = null; box.textContent = t('err.generic'); });
}

// Opening a link with ?sala=CODE: fill in the code and join (straight away when we
// already know the player's name from last time)
async function handleInviteParam() {
  const code = new URLSearchParams(location.search).get('sala');
  if (!code) return;
  history.replaceState(null, '', location.pathname);   // don't re-join on refresh
  if (currentRoomId) return;                           // already back in a room
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  document.getElementById('room-code-input').value = clean;
  document.getElementById('join-form').classList.remove('hidden');
  const name = document.getElementById('player-name');
  if (name.value.trim()) {
    showLandingError(t('inv.joining', { code: clean }));
    await waitFor(() => !!localUid, 6000);
    handleJoin();
  } else {
    showLandingError(t('inv.needName', { code: clean }));
    name.focus();
  }
}

// Remember the name typed last time (per device)
(function rememberName() {
  const input = document.getElementById('player-name');
  try { if (!input.value) input.value = localStorage.getItem('virusName') || ''; } catch (_) {}
  input.addEventListener('change', () => { try { localStorage.setItem('virusName', input.value.trim()); } catch (_) {} });
})();

function renderLobbyExtras(state, isHost) {
  resetGameExtras();
  const seg = (items, cur, onPick) => items.map(([val, label]) => isHost
    ? `<button type="button" class="seg-btn ${val === cur ? 'selected' : ''}" onclick="${onPick}(${JSON.stringify(val).replace(/"/g, '&quot;')})">${label}</button>`
    : `<span class="seg-btn ${val === cur ? 'selected' : 'dim'}">${label}</span>`).join('');

  const timer = state.turnTimer || 0;
  const level = state.botLevel || 'normal';
  const hasBots = state.players.some(p => p.isAI);

  lobbyExtrasArea().innerHTML = `
    ${typeof inviteHTML === 'function' ? inviteHTML(state) : ''}
    <div class="lobby-row">
      <div class="mode-label">${t('timer.label')}</div>
      <div class="seg">${seg(TURN_TIMER_OPTIONS.map(s => [s, s ? t('timer.s', { n: s }) : t('timer.off')]), timer, 'handleSetTurnTimer')}</div>
      ${timer ? `<p class="mode-desc">${t('timer.desc')}</p>` : ''}
    </div>
    ${hasBots ? `<div class="lobby-row">
      <div class="mode-label">${t('bots.level')}</div>
      <div class="seg">${seg(['easy', 'normal', 'hard'].map(l => [l, t('bots.' + l)]), level, 'handleSetBotLevel')}</div>
      <p class="mode-desc">${t('bots.' + level + 'Desc')}</p>
    </div>` : ''}`;
  if (typeof afterInviteRender === 'function') afterInviteRender(state);
}

// ============================================================
// Look 12 — a few viruses and pills drift behind the start card
// (positions are fixed so the page looks the same each time; CSS animates them)
// ============================================================
(function fillLandingFloat() {
  const box = document.getElementById('landing-float');
  if (!box || box.childElementCount) return;
  const items = [
    ['virus', 'red', 6, 12, 54], ['medicine', 'blue', 84, 16, 40], ['virus', 'green', 88, 64, 50],
    ['medicine', 'yellow', 9, 72, 38], ['organ', 'red', 16, 42, 30], ['virus', 'blue', 74, 86, 34],
    ['medicine', 'green', 30, 90, 30], ['virus', 'yellow', 62, 6, 32]
  ];
  box.innerHTML = items.map(([type, color, x, y, size], i) =>
    `<span class="lf-item" style="left:${x}%;top:${y}%;width:${size}px;height:${size}px;--d:${(i * -1.7).toFixed(1)}s;--r:${i % 2 ? 18 : -18}deg">${iconSVG(type, color)}</span>`
  ).join('');
})();

// ============================================================
// Start screen look (2026-11-23) — four organ cards fanned out behind the VIRUS! name
// (the real card faces from cardHTML, so they always match the game)
// ============================================================
(function fillTitleFan() {
  const box = document.getElementById('title-fan');
  if (!box || box.childElementCount || typeof cardHTML !== 'function') return;
  box.innerHTML = ['red', 'blue', 'green', 'yellow']
    .map((color, i) => cardHTML({ id: 'fan' + i, type: 'organ', color }))
    .join('')
    .replace(/ title="[^"]*"/g, '');   // no hover tooltips on the logo
})();

