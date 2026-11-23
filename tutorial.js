// ============================================================
// G7 — Guided first game
//
// A short game on this device only (LOCAL_GAME in app.js): me against "Profe Pastilla".
// The deck is fixed so every lesson works:
//   1 place an organ · 2 infect · 3 cure · 4 another organ · 5 steal · 6 win
// Only the move the lesson asks for can be played (tutorialFilter), and the bot follows
// a script (tutorialBotMove). Nothing is saved and it doesn't count in your stats.
// ============================================================

addStrings({
  'tut.open':   ['🎓 ¿Primera vez? Aprende jugando (2 min)', '🎓 First time? Learn by playing (2 min)'],
  'tut.bot':    ['Profe Pastilla', 'Prof. Pill'],
  'tut.step':   ['Paso {n} de 6', 'Step {n} of 6'],
  'tut.skip':   ['Salir del tutorial', 'Leave tutorial'],
  'tut.s1':     ['Este es tu cuerpo. Para ganar necesitas <b>4 órganos sanos</b> de distinto color. Empieza: toca el <b>Corazón</b> para colocarlo.',
                 'This is your body. To win you need <b>4 healthy organs</b> of different colours. Start: tap the <b>Heart</b> to place it.'],
  'tut.s2':     ['¡Ahora ataca! Toca el <b>Virus verde</b> y después el <b>Estómago</b> del Profe. Un virus infecta un órgano de su mismo color.',
                 "Now attack! Tap the <b>green Virus</b>, then the Prof's <b>Stomach</b>. A virus infects an organ of its own colour."],
  'tut.s3':     ['¡El Profe infectó tu Corazón! Toca la <b>Medicina roja</b> y luego tu Corazón para curarlo. Con 2 virus se habría destruido.',
                 'The Prof infected your Heart! Tap the <b>red Medicine</b>, then your Heart to cure it. A second virus would have destroyed it.'],
  'tut.s4':     ['Bien curado. Coloca ahora el <b>Cerebro</b>.', 'Nicely cured. Now place the <b>Brain</b>.'],
  'tut.s5':     ['Te falta un Hueso… ¡y el Profe tiene uno! Toca el <b>Ladrón de órganos</b> y después su <b>Hueso</b>.',
                 'You need a Bone… and the Prof has one! Tap the <b>Organ thief</b>, then their <b>Bone</b>.'],
  'tut.s6':     ['Tienes 3 órganos sanos. Coloca el <b>Estómago</b> y ¡gana!', 'You have 3 healthy organs. Place the <b>Stomach</b> and win!'],
  'tut.wait':   ['Turno del Profe… mira lo que hace.', "The Prof's turn… watch what happens."],
  'tut.doneT':  ['¡Ganaste tu primera partida!', 'You won your first game!'],
  'tut.done':   ['Ya sabes lo básico. Un truco más: las medicinas también <b>vacunan</b> un órgano sano, y con 2 queda <b>inmune</b> 🔒 para siempre.',
                 'You know the basics. One more trick: medicines also <b>vaccinate</b> a healthy organ, and 2 make it <b>immune</b> 🔒 for good.'],
  'tut.again':  ['Jugar contra bots', 'Play against bots'],
  'tut.home':   ['Volver al inicio', 'Back to start']
});

const TUT_ME = 'tut-me', TUT_BOT = 'ai-profe';
let _tutStep = 0;      // how many of my lesson moves are done (0–6)
let _tutBotStep = 0;   // how many bot moves are done

// Card helpers: fixed ids so the script can name them
const tc = (id, type, color, kind) => kind ? { id, type, kind } : { id, type, color };

const TUT_MY_MOVES = [
  { kind: 'organ', cid: 'h1' },
  { kind: 'virus', cid: 'v1', pid: TUT_BOT, oid: 'b1' },
  { kind: 'medicine', cid: 'm1', pid: TUT_ME, oid: 'h1' },
  { kind: 'organ', cid: 'h2' },
  { kind: 'thief', cid: 'th1', pid: TUT_BOT, oid: 'b3' },
  { kind: 'organ', cid: 'o1' }
];
const TUT_BOT_MOVES = [
  { kind: 'organ', cid: 'b1' },                               // places a Stomach
  { kind: 'virus', cid: 'b2', pid: TUT_ME, oid: 'h1' },       // infects my Heart
  { kind: 'organ', cid: 'b3' },                               // places a Bone (for me to steal)
  { kind: 'discard', cids: ['b4'] },
  { kind: 'discard', cids: ['b6'] }
];

function startTutorial() {
  // Leave the start page in a clean state
  closeRules?.();
  _tutStep = 0;
  _tutBotStep = 0;
  LOCAL_GAME = true;
  localUid = localUid || TUT_ME;
  const meId = TUT_ME;
  const raw = document.getElementById('player-name').value.trim() || t('land.defaultName');
  const myName = selectedEmoji ? `${selectedEmoji} ${raw}` : raw;

  // Draws come off the end of the pile: d1 is drawn first
  const draws = [
    tc('v1', 'virus', 'green'),          // me, after move 1
    tc('b4', 'virus', 'yellow'),         // bot
    tc('th1', 'treatment', null, 'thief'), // me
    tc('b5', 'medicine', 'blue'),        // bot
    tc('o1', 'organ', 'green'),          // me
    tc('b6', 'virus', 'blue'),           // bot
    tc('m2', 'medicine', 'multi'),       // me
    tc('b7', 'medicine', 'yellow'),      // bot
    tc('m3', 'medicine', 'blue'),        // me
    tc('b8', 'virus', 'red'),            // bot
    tc('m4', 'medicine', 'green')        // me, after the winning move
  ];
  const fillers = [tc('f1', 'medicine', 'red'), tc('f2', 'virus', 'green'), tc('f3', 'organ', 'blue')];

  // The tutorial uses my real uid when signed in, so isMyTurn() etc. just work
  const me = localUid;
  const fix = m => JSON.parse(JSON.stringify(m).split(TUT_ME).join(me));
  TUT_MY_MOVES.splice(0, TUT_MY_MOVES.length, ...TUT_MY_MOVES.map(fix));
  TUT_BOT_MOVES.splice(0, TUT_BOT_MOVES.length, ...TUT_BOT_MOVES.map(fix));

  currentRoomId = 'TUTORIAL';
  localName = myName;
  roomState = {
    game: GAME_TAG,
    status: 'playing',
    hostId: me,
    winMode: 'healthy',
    players: [
      { id: me, name: myName, cardCount: 3 },
      { id: TUT_BOT, name: `🩺 ${t('tut.bot')}`, cardCount: 3, isAI: true, persona: 'careful' }
    ],
    currentPlayerIndex: 0,
    hands: {
      [me]:      [tc('h1', 'organ', 'red'), tc('h2', 'organ', 'blue'), tc('m1', 'medicine', 'red')],
      [TUT_BOT]: [tc('b1', 'organ', 'green'), tc('b2', 'virus', 'red'), tc('b3', 'organ', 'yellow')]
    },
    bodies: { [me]: [], [TUT_BOT]: [] },
    drawPile: [...fillers, ...draws.reverse()],
    discardPile: [],
    lastAction: null,
    // Look 1: the log starts empty; the coach bubble is the only place that shows the lesson
    log: [],
    stats: {},
    endVotes: []
  };
  document.body.classList.add('tutorial');
  fxReady = false;
  onRoomUpdate(roomState);
}

// Only the lesson's move is allowed for me
function tutorialFilter(moves) {
  const want = TUT_MY_MOVES[_tutStep];
  if (!want) return moves;
  return moves.filter(m => moveKey(m) === moveKey(want));
}
function tutorialAllows(state, actorId, move) {
  if (!LOCAL_GAME) return true;
  if (actorId === localUid) {
    const want = TUT_MY_MOVES[_tutStep];
    return !want || moveKey(move) === moveKey(want);
  }
  return true;
}
function tutorialAfterMove(actorId) {
  if (actorId === localUid) _tutStep++;
  else _tutBotStep++;
}

// The bot's scripted move (falls back to the normal bot when the script runs out)
function tutorialBotMove(state, aiId) {
  const m = TUT_BOT_MOVES[_tutBotStep];
  if (!m) return null;
  return isMoveLegal(state, aiId, m) ? m : null;
}

// Coach bubble with the current lesson (called from afterGameRender)
function tutorialRender(state) {
  let coach = document.getElementById('coach');
  if (!coach) {
    coach = document.createElement('div');
    coach.id = 'coach';
    coach.className = 'coach';
    document.querySelector('.hand-area')?.before(coach);
  }
  const mine = isMyTurn(state);
  const n = Math.min(_tutStep + 1, 6);
  coach.innerHTML = `
    <div class="coach-head"><span class="coach-step">${t('tut.step', { n })}</span>
      <button type="button" class="link-btn coach-skip" onclick="endTutorial()">${t('tut.skip')}</button></div>
    <div class="coach-text">${mine ? t('tut.s' + n) : t('tut.wait')}</div>`;
  coach.classList.toggle('waiting', !mine);

  // Point at the card to play
  const want = TUT_MY_MOVES[_tutStep];
  document.querySelectorAll('#player-hand .vcard').forEach(el => {
    el.classList.toggle('coach-pulse', mine && !selCid && el.dataset.cid === want?.cid);
  });
}

function tutorialOutro() {
  document.getElementById('coach')?.remove();
  let m = document.getElementById('tut-outro');
  if (!m) {
    m = document.createElement('div');
    m.id = 'tut-outro';
    m.className = 'spotify-modal';
    document.body.appendChild(m);
  }
  m.innerHTML = `<div class="spotify-modal-card tut-card">
    <div class="tut-trophy">🏆</div>
    <h3 class="spotify-modal-title">${t('tut.doneT')}</h3>
    <p class="spotify-modal-desc">${t('tut.done')}</p>
    <div class="spotify-modal-btns">
      <button class="btn btn-primary" onclick="endTutorial(); handleQuickBots();">🤖 ${t('tut.again')}</button>
      <button class="btn btn-ghost" onclick="endTutorial()">${t('tut.home')}</button>
    </div>
  </div>`;
  m.classList.remove('hidden');
  try { localStorage.setItem('virusTutorialDone', '1'); } catch (_) {}
  updateTutorialLink();
}

function endTutorial() {
  LOCAL_GAME = false;
  if (localUid === TUT_ME) localUid = auth.currentUser?.uid || null;
  if (typeof _celebrated !== 'undefined') _celebrated = null;
  _tutStep = 0;
  _tutBotStep = 0;
  roomState = null;
  currentRoomId = null;
  document.body.classList.remove('tutorial');
  document.getElementById('coach')?.remove();
  document.getElementById('tut-outro')?.remove();
  FX.layer().innerHTML = '';
  showScreen('landing');
}

// Start page link: bigger for people who have never played
function updateTutorialLink() {
  const el = document.getElementById('tutorial-link');
  if (!el) return;
  el.innerHTML = t('tut.open');
  let seen = false;
  try { seen = !!localStorage.getItem('virusTutorialDone') || loadMyStats().games > 0; } catch (_) {}
  el.classList.toggle('first-time', !seen);
}
document.addEventListener('langchange', updateTutorialLink);
updateTutorialLink();

// ============================================================
// Y2 — install as an app: register the service worker (sw.js)
// ============================================================
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
