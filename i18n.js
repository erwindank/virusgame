// ============================================================
// I18N — Spanish / English text (idea Y6)
//
// t('key', { name: 'Ana' }) returns the text in the chosen language, with {name}
// replaced. Missing English keys fall back to Spanish, missing keys show the key.
// Loaded before every other script so all of them can use t().
// ============================================================

const I18N = {
  es: {},
  en: {}
};

// The chosen language: saved per device, Spanish by default
let LANG = (() => {
  try { return localStorage.getItem('virusLang') === 'en' ? 'en' : 'es'; } catch (_) { return 'es'; }
})();

try { document.documentElement.lang = LANG; } catch (_) {}

function t(key, params) {
  let s = I18N[LANG]?.[key] ?? I18N.es[key] ?? key;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] ?? m));
  return s;
}

// Switches language, saves it, and tells the page to redraw ('langchange' event)
function setLanguage(lang) {
  LANG = lang === 'en' ? 'en' : 'es';
  try { localStorage.setItem('virusLang', LANG); } catch (_) {}
  document.documentElement.lang = LANG;
  applyStaticI18n();
  document.dispatchEvent(new Event('langchange'));
}

// Fixed text in index.html: elements with data-i18n="key" (text) or
// data-i18n-ph="key" (placeholder) / data-i18n-title="key" (tooltip).
// The Spanish text written in the HTML is kept as the fallback.
function applyStaticI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    if (el.dataset.i18nEs === undefined) el.dataset.i18nEs = el.innerHTML;
    const k = el.dataset.i18n;
    el.innerHTML = (LANG === 'es' || !I18N.en[k]) ? (I18N.es[k] ?? el.dataset.i18nEs) : I18N.en[k];
  });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => {
    if (el.dataset.i18nPhEs === undefined) el.dataset.i18nPhEs = el.placeholder;
    el.placeholder = I18N[LANG][el.dataset.i18nPh] ?? el.dataset.i18nPhEs;
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    if (el.dataset.i18nTitleEs === undefined) el.dataset.i18nTitleEs = el.title;
    el.title = I18N[LANG][el.dataset.i18nTitle] ?? el.dataset.i18nTitleEs;
  });
  document.querySelectorAll('.lang-btn').forEach(b => b.classList.toggle('selected', b.dataset.lang === LANG));
}

// Adds a block of strings: addStrings({ key: ['español', 'English'] , ... })
function addStrings(map) {
  for (const [k, [es, en]] of Object.entries(map)) {
    I18N.es[k] = es;
    I18N.en[k] = en ?? es;
  }
}

// ---- Game words (app.js) ----
addStrings({
  'mode.healthy.name':    ['Clásico', 'Classic'],
  'mode.healthy.unit':    ['sanos', 'healthy'],
  'mode.healthy.goal':    ['4 órganos sanos', '4 healthy organs'],
  'mode.healthy.desc':    ['Gana el primero con 4 órganos sanos (sin virus).', 'First to 4 healthy organs (no viruses) wins.'],
  'mode.vaccinated.name': ['Vacunado', 'Vaccinated'],
  'mode.vaccinated.unit': ['vacunados', 'vaccinated'],
  'mode.vaccinated.goal': ['4 órganos vacunados', '4 vaccinated organs'],
  'mode.vaccinated.desc': ['Gana el primero con 4 órganos que tengan al menos 1 medicina (vacunados o inmunes). Partidas más largas.', 'First to 4 organs with at least 1 medicine (vaccinated or immune) wins. Longer games.'],
  'mode.immune.name':     ['Inmune', 'Immune'],
  'mode.immune.unit':     ['inmunes', 'immune'],
  'mode.immune.goal':     ['4 órganos inmunes', '4 immune organs'],
  'mode.immune.desc':     ['Gana el primero con 4 órganos inmunes. Partidas largas, de 2 a 4 jugadores.', 'First to 4 immune organs wins. Long games, 2 to 4 players.'],

  'color.red': ['Rojo', 'Red'], 'color.blue': ['Azul', 'Blue'], 'color.green': ['Verde', 'Green'],
  'color.yellow': ['Amarillo', 'Yellow'], 'color.multi': ['Multicolor', 'Multicolour'],
  'type.organ': ['Órgano', 'Organ'], 'type.virus': ['Virus', 'Virus'],
  'type.medicine': ['Medicina', 'Medicine'], 'type.treatment': ['Tratamiento', 'Treatment'],
  'treat.transplant': ['Trasplante', 'Transplant'], 'treat.thief': ['Ladrón de órganos', 'Organ thief'],
  'treat.contagion': ['Contagio', 'Contagion'], 'treat.glove': ['Guante de látex', 'Latex glove'],
  'treat.error': ['Error médico', 'Medical error'],
  'card.virus':      ['Virus {c}', '{c} virus'],
  'card.virusMulti': ['Virus multicolor', 'Multicolour virus'],
  'card.med':        ['Medicina {c}', '{c} medicine'],
  'card.medMulti':   ['Medicina multicolor', 'Multicolour medicine'],
  'card.wild':       ['Comodín', 'Wild'],
  'st.immune': ['inmune', 'immune'], 'st.vaccinated': ['vacunado', 'vaccinated'], 'st.infected': ['infectado', 'infected'],

  'ui.copy': ['Copiar', 'Copy'], 'ui.copied': ['¡Copiado!', 'Copied!'], 'ui.cancel': ['Cancelar', 'Cancel'],
  'ui.close': ['Cerrar', 'Close'], 'ui.ok': ['Aceptar', 'OK'], 'ui.retry': ['Reintentar', 'Try again'],
  'ui.disconnect': ['Desconectar', 'Disconnect'], 'ui.someone': ['Alguien', 'Someone'],
  'chat.me': ['(yo)', '(me)'],

  'err.name':       ['Escribe tu nombre primero', 'Type your name first'],
  'err.connecting': ['Aún conectando… intenta de nuevo', 'Still connecting… try again'],
  'err.code':       ['Introduce el código de sala de 6 caracteres', 'Enter the 6-character room code'],
  'err.notFound':   ['Sala no encontrada', 'Room not found'],
  'err.ended':      ['La partida ya terminó', 'That game has already ended'],
  'err.started':    ['La partida ya comenzó', 'That game has already started'],
  'err.full':       ['Sala llena (máximo {n})', 'Room full (max {n})'],

  'lob.removeBot':       ['Eliminar bot', 'Remove bot'],
  'lob.back':            ['vuelve', 'back'],
  'lob.readyBadge':      ['✓ listo', '✓ ready'],
  'lob.dc':              ['desconectado', 'disconnected'],
  'lob.ready':           ['✓ Estás listo para jugar', "✓ You're ready to play"],
  'lob.again':           ['¡Quiero jugar de nuevo!', 'I want to play again!'],
  'lob.how':             ['Cómo se gana', 'How to win'],
  'lob.tooMany':         ['Modo {m}: máximo {n} jugadores', '{m} mode: {n} players max'],
  'lob.start':           ['Iniciar partida', 'Start game'],
  'lob.waitingPlayers':  ['Esperando jugadores…', 'Waiting for players…'],
  'lob.addBot':          ['+ Agregar Bot 🤖', '+ Add bot 🤖'],

  'vc.title':   ['Chat de voz', 'Voice chat'],
  'vc.opened':  ['{name} abrió el micrófono', '{name} turned their mic on'],
  'vc.left':    ['{name} dejó el chat de voz', '{name} left voice chat'],
  'vc.muted':   ['{name} silenció el micrófono', '{name} muted their mic'],
  'vc.unmuted': ['{name} activó el micrófono', '{name} unmuted their mic'],
  'vc.noMic':   ['No se pudo acceder al micrófono', 'Could not use the microphone'],
  'vc.join':    ['Unirse al chat de voz', 'Join voice chat'],
  'vc.mute':    ['Silenciar micrófono', 'Mute microphone'],
  'vc.leave':   ['Salir del chat de voz', 'Leave voice chat'],

  'nt.on':           ['🔔 Notificaciones activadas', '🔔 Notifications on'],
  'nt.onBody':       ['Recibirás avisos del juego.', "You'll get game alerts."],
  'nt.disable':      ['Desactivar notificaciones', 'Turn off notifications'],
  'nt.enable':       ['Activar notificaciones', 'Turn on notifications'],
  'nt.started':      ['¡La partida comenzó!', 'The game has started!'],
  'nt.first':        ['{name} va primero.', '{name} goes first.'],
  'nt.won':          ['🏆 ¡Ganaste!', '🏆 You won!'],
  'nt.over':         ['🦠 Partida terminada', '🦠 Game over'],
  'nt.congrats':     ['¡Felicidades!', 'Congratulations!'],
  'nt.whoWon':       ['Ganó {name}', '{name} won'],
  'nt.attacked':     ['🦠 ¡Te atacaron!', "🦠 You've been attacked!"],
  'nt.yourTurn':     ['¡Es tu turno!', "It's your turn!"],
  'nt.yourTurnBody': ['Juega una carta o descarta.', 'Play a card or discard.'],
  'mu.mute': ['Silenciar música', 'Mute music'], 'mu.play': ['Activar música', 'Play music'],

  'sp.cancel':       ['Cancelaste la conexión con Spotify.', 'You cancelled the Spotify connection.'],
  'sp.session':      ['Error de sesión Spotify. Intenta de nuevo.', 'Spotify session error. Try again.'],
  'sp.fetch':        ['No se pudo contactar Spotify. Revisa tu conexión.', "Couldn't reach Spotify. Check your connection."],
  'sp.other':        ['Error de Spotify: {e}', 'Spotify error: {e}'],
  'sp.nothing':      ['Sin reproducción activa ahora mismo.', 'Nothing playing right now.'],
  'sp.connected':    ['Conectado a Spotify', 'Connected to Spotify'],
  'sp.on':           ['Spotify conectado', 'Spotify connected'],
  'sp.connectTitle': ['Conectar Spotify', 'Connect Spotify'],
  'sp.desc':         ['Comparte lo que estás escuchando con los demás jugadores. Aparecerá en la barra superior.', "Share what you're listening to with the other players. It shows in the top bar."],
  'sp.connectBtn':   ['Conectar cuenta', 'Connect account'],
  'sp.errTitle':     ['Error de Spotify', 'Spotify error'],
  'lf.notFound':     ['Usuario no encontrado en Last.fm.', 'User not found on Last.fm.'],
  'lf.netError':     ['Error de conexión. Intenta de nuevo.', 'Connection error. Try again.'],
  'lf.now':          ['Escuchando ahora', 'Listening now'],
  'lf.last':         ['Última escuchada', 'Last played'],
  'lf.none':         ['Sin historial de Last.fm.', 'No Last.fm history.'],
  'lf.as':           ['Conectado como {name}', 'Connected as {name}'],
  'lf.connectTitle': ['Conectar Last.fm', 'Connect Last.fm'],
  'lf.desc':         ['Introduce tu usuario de Last.fm para compartir lo que escuchas (funciona con Spotify, Apple Music, Tidal y más).', 'Enter your Last.fm username to share what you listen to (works with Spotify, Apple Music, Tidal and more).'],
  'lf.placeholder':  ['Tu usuario de Last.fm', 'Your Last.fm username'],
  'lf.connect':      ['Conectar', 'Connect'],

  'g.oppNoCards':    ['sin cartas', 'no cards'],
  'g.deck':          ['Mazo · {n}', 'Deck · {n}'],
  'g.empty':         ['Vacío', 'Empty'],
  'g.turnOf':        ['Turno de {name}', "{name}'s turn"],
  'g.noCards':       ['🧤 Te quedaste sin cartas: pierdes este turno.', '🧤 You have no cards: you lose this turn.'],
  'g.discardPick':   ['🗑️ Elige de 1 a 3 cartas para descartar.', '🗑️ Pick 1 to 3 cards to discard.'],
  'g.yourTurn':      ['✨ ¡Tu turno! Juega una carta o descarta.', '✨ Your turn! Play a card or discard.'],
  'g.yourTurnShort': ['✨ ¡Tu turno!', '✨ Your turn!'],
  'pick.virus':      ['🦠 Elige un órgano rival para infectar.', "🦠 Pick a rival's organ to infect."],
  'pick.medicine':   ['💊 Elige uno de tus órganos.', '💊 Pick one of your organs.'],
  'pick.thief':      ['🦹 Elige el órgano que quieres robar.', '🦹 Pick the organ you want to steal.'],
  'pick.transplant1':['🔄 Elige el primer órgano del trasplante.', '🔄 Pick the first organ to swap.'],
  'pick.transplant2':['🔄 Ahora elige el segundo órgano.', '🔄 Now pick the second organ.'],
  'pick.error':      ['🔀 Elige con quién cambiar tu cuerpo.', '🔀 Pick who to swap bodies with.'],
  'g.draw3':         ['Robar 3 cartas', 'Draw 3 cards'],
  'g.discardN':      ['Descartar {n}', 'Discard {n}'],
  'g.discardBtn':    ['🗑️ Descartar cartas', '🗑️ Discard cards'],
  'g.health':        ['{i} {n}/{t} órganos {u}', '{i} {n}/{t} {u} organs'],
  'g.noMove':        ['sin jugada', 'no move'],
  'g.noCardsHand':   ['Sin cartas', 'No cards'],
  'g.handPick':      ['Tu mano — toca una carta', 'Your hand — tap a card'],
  'g.hand':          ['Tu mano ({n})', 'Your hand ({n})'],
  'g.yourTurnLow':   ['tu turno', 'your turn'],
  'g.prev':          ['anterior', 'previous'],
  'g.next':          ['siguiente', 'next'],
  'g.cantPlay':      ['{card}: no hay dónde jugarla ahora. Puedes descartarla.', "{card}: there's nowhere to play it now. You can discard it."],
  'g.useQ':          ['¿Usar {name}?', 'Use {name}?'],
  'g.use':           ['Usar', 'Use'],
  'g.swapBody':      ['Cambiarás todo tu cuerpo con el de {name}.', "You'll swap your whole body with {name}'s."],
  'g.swap':          ['Cambiar', 'Swap'],
  'g.invalid':       ['Esa jugada ya no es válida.', 'That move is no longer valid.'],
  'g.failed':        ['No se pudo jugar. Intenta de nuevo.', "Couldn't play that. Try again."],
  'g.leaveQ':        ['¿Seguro que quieres salir?', 'Are you sure you want to leave?'],
  'g.leaveBody':     ['Si sales ahora no podrás ver la puntuación final ni serás incluido en el marcador. Si quieres terminar la partida y ver los resultados, vota para finalizar.', "If you leave now you won't see the final score or be counted in it. To end the game and see the results, vote to end instead."],
  'g.leave':         ['Salir', 'Leave'],
  'g.stay':          ['Quedarme', 'Stay'],
  'g.voteEnd':       ['Votar Terminar', 'Vote to end'],
  'g.votes':         ['{n}/{t} quieren terminar', '{n}/{t} want to end'],
  'g.withdraw':      ['Retirar voto', 'Withdraw vote'],
  'g.end':           ['Terminar', 'End game'],

  'w.vote':       ['🤝 ¡Partida terminada!', '🤝 Game over!'],
  'w.voteName':   ['{name} ganó con más órganos {u}', '{name} won with the most {u} organs'],
  'w.last':       ['🏆 ¡Último en pie!', '🏆 Last one standing!'],
  'w.healthy':    ['🎉 ¡Cuerpo sano!', '🎉 Healthy body!'],
  'w.vaccinated': ['💉 ¡Cuerpo vacunado!', '💉 Vaccinated body!'],
  'w.immune':     ['🔒 ¡Cuerpo inmune!', '🔒 Immune body!'],
  'w.wins':       ['{name} gana', '{name} wins'],

  // Log lines. {r} = "su Corazón" / "el Corazón de Ana" ({rde} = "de su… / del…")
  'log.nobody':        ['nadie', 'nobody'],
  'log.mode':          ['{micon} Modo {mname}: gana el primero con {goal}.', '{micon} {mname} mode: first to {goal} wins.'],
  'log.started':       ['¡Partida iniciada! {a} va primero.', 'Game started! {a} goes first.'],
  'log.reconnected':   ['{a} se reconectó.', '{a} reconnected.'],
  'log.joined':        ['{a} se unió a la partida.', '{a} joined the game.'],
  'log.disconnected':  ['{a} se desconectó.', '{a} disconnected.'],
  'log.skipped':       ['Se saltó el turno de {a} (desconectado).', "{a}'s turn was skipped (disconnected)."],
  'log.voteEnd':       ['Partida terminada por acuerdo. ¡{a} gana!', 'Game ended by agreement. {a} wins!'],
  'log.organ':         ['🫀 {a} colocó un {o}.', '🫀 {a} placed a {o}.'],
  'log.killVaccine':   ['🦠 {a} destruyó la vacuna {rde}.', "🦠 {a} broke the vaccine on {r}."],
  'log.destroy':       ['💀 {a} extirpó {r}.', '💀 {a} destroyed {r}.'],
  'log.infect':        ['🦠 {a} infectó {r}.', '🦠 {a} infected {r}.'],
  'log.cure':          ['💊 {a} curó {r}.', '💊 {a} cured {r}.'],
  'log.vaccinate':     ['💉 {a} vacunó {r}.', '💉 {a} vaccinated {r}.'],
  'log.immunize':      ['🛡️ {a} inmunizó {r}.', '🛡️ {a} made {r} immune.'],
  'log.steal':         ['🦹 {a} robó {r}.', '🦹 {a} stole {r}.'],
  'log.transplant':    ['🔄 {a} hizo un trasplante: {r} ⇄ {r2}.', '🔄 {a} did a transplant: {r} ⇄ {r2}.'],
  'log.contagion':     ['🤧 {a} usó Contagio: pasó {n} virus a {v}.', '🤧 {a} used Contagion: passed {n} virus(es) to {v}.'],
  'log.glove':         ['🧤 {a} usó Guante de látex: todos los demás tiran su mano y pierden su próximo turno.', '🧤 {a} used Latex glove: everyone else throws away their hand and loses their next turn.'],
  'log.error':         ['🔀 {a} usó Error médico: cambió su cuerpo con el de {b}.', "🔀 {a} used Medical error: swapped bodies with {b}."],
  'log.timeoutDiscard':['⏰ {a} se quedó sin tiempo y descartó 1 carta.', '⏰ {a} ran out of time and discarded 1 card.'],
  'log.timeoutPass':   ['⏰ {a} se quedó sin tiempo.', '⏰ {a} ran out of time.'],
  'log.discard1':      ['🗑️ {a} descartó 1 carta.', '🗑️ {a} discarded 1 card.'],
  'log.discardN':      ['🗑️ {a} descartó {n} cartas.', '🗑️ {a} discarded {n} cards.'],
  'log.pass':          ['🧤 {a} no tenía cartas y pierde el turno.', '🧤 {a} had no cards and loses the turn.'],
  'log.win':           ['🏆 ¡{a} consiguió {goal} y gana la partida!', '🏆 {a} got {goal} and wins the game!'],
  'log.left':          ['{a} salió de la partida.', '{a} left the game.'],
  'log.lastPlayer':    ['¡{a} gana por ser el último jugador!', '{a} wins as the last player left!'],
  'log.withdraw':      ['{a} retiró su voto para terminar.', '{a} withdrew their vote to end.'],
  'log.propose':       ['{a} propone terminar ({n}/{t}).', '{a} wants to end the game ({n}/{t}).']
});

// English only: for fixed text in index.html, whose Spanish is written in the page
function addEnglish(map) { Object.assign(I18N.en, map); }

addEnglish({
  'land.tagline':  'Look after your body. Infect everyone else.',
  'land.howTitle': 'How to play',
  'land.how1':     'The first to have <strong>4 healthy organs</strong> of different colours wins: heart, brain, stomach and bone. In the room you can pick other modes: <strong>Vaccinated</strong> or <strong>Immune</strong>.',
  'land.how2':     'On your turn <strong>play 1 card</strong> or <strong>discard 1 to 3</strong>. Then draw back up to 3.',
  'land.how3':     '<strong>Viruses</strong> infect organs of their colour (2 viruses destroy it). <strong>Medicines</strong> cure, vaccinate, and 2 make it immune.',
  'land.allRules': 'See all the rules →',
  'land.emoji':    'Pick an emoji',
  'land.name':     'Your name',
  'land.create':   'Create room',
  'land.joinCode': 'Join with a code',
  'land.codePh':   'Room code (e.g. XK7M2P)',
  'land.join':     'Join',
  'lob.title':     'Waiting room',
  'lob.code':      'Code:',
  'lob.waitHost':  'Waiting for the host…',
  'lob.leave':     'Leave room',
  'lob.share':     'Share the code with friends so they can join',
  'g.copyCode':    'Copy code',
  'g.rules':       'Rules',
  'g.chat':        'Chat',
  'g.discardPile': 'Discard',
  'g.body':        'Your body',
  'w.again':       'Play again',
  'w.other':       'Join another room',
  'chat.ph':       'Message…',
  'mp.title':      'Background music?',
  'mp.desc':       'Adds some atmosphere to the game',
  'mp.yes':        'Yes, with music',
  'mp.no':         'No music',
  'rules.title':   '📖 Virus! rules',
  'rules.goalT':   'Goal',
  'rules.goal':    'Be the first to have <strong>4 healthy organs</strong> of different colours in front of you: ❤️ heart (red), 🧠 brain (blue), stomach (green) and bone (yellow). The <strong>multicolour</strong> organ counts as any of them. You can\'t have two organs of the same colour.',
  'rules.modesT':  'Game modes',
  'rules.modesIntro': 'The host picks the mode in the waiting room:',
  'rules.m1':      '❤️ <strong>Classic</strong>: 4 healthy organs (no viruses).',
  'rules.m2':      '💉 <strong>Vaccinated</strong>: 4 organs with at least 1 medicine on them (vaccinated or immune).',
  'rules.m3':      '🔒 <strong>Immune</strong>: 4 immune organs. 2 to 4 players only.',
  'rules.modesNote': 'In Vaccinated and Immune modes, when an organ becomes immune its 2 medicines go back to the deck (the organ stays immune). That way medicines never run out.',
  'rules.turnT':   'Your turn',
  'rules.turn':    'You always have 3 cards. <strong>Play 1 card</strong> or <strong>discard 1 to 3</strong>, then draw back up to 3.',
  'rules.virusT':  'Viruses',
  'rules.virus':   'Played on other players\' organs of the same colour. <strong>1 virus</strong> infects the organ. <strong>2 viruses</strong> destroy it and everything goes to the discard pile. A virus on a vaccinated organ destroys the vaccine.',
  'rules.medT':    'Medicines',
  'rules.med':     'Played on your own organs of the same colour. On an infected organ they <strong>cure</strong> it. On a healthy one they <strong>vaccinate</strong> it. With <strong>2 medicines</strong> it becomes <strong>immune</strong> 🔒 and nothing can affect it (except Medical error, which swaps the whole body).',
  'rules.multi':   'Multicolour cards work for any colour.',
  'rules.treatT':  'Treatments',
  'rules.t1':      '🔄 <strong>Transplant</strong>: swap one organ between any two players. Neither can be immune or end up with repeated colours.',
  'rules.t2':      '🦹 <strong>Organ thief</strong>: steal a non-immune organ from another player, in a colour you don\'t have.',
  'rules.t3':      '🤧 <strong>Contagion</strong>: move as many viruses as you can from your organs onto free organs (no viruses or medicines) of the others.',
  'rules.t4':      '🧤 <strong>Latex glove</strong>: everyone else throws away their hand and loses their next turn.',
  'rules.t5':      '🔀 <strong>Medical error</strong>: swap your whole body with another player\'s.',
  'rules.hereT':   'How to play here',
  'rules.here':    'Tap a card in your hand, then tap where to play it: valid targets glow. Cards with no possible move are dimmed; you can throw them away with <strong>🗑️ Discard cards</strong>. Hold a card to see it bigger.',
  'rules.ok':      'Got it'
});

// ---- Effects / spotlight captions (fx.js) ----
addStrings({
  'organ.red':    ['Corazón', 'Heart'],
  'organ.blue':   ['Cerebro', 'Brain'],
  'organ.green':  ['Estómago', 'Stomach'],
  'organ.yellow': ['Hueso', 'Bone'],
  'organ.multi':  ['Órgano multicolor', 'Multicolour organ'],

  'fx.organ':       ['Nuevo órgano', 'New organ'],
  'fx.infect':      ['¡Infección!', 'Infection!'],
  'fx.destroy':     ['¡Órgano destruido!', 'Organ destroyed!'],
  'fx.killVaccine': ['¡Vacuna rota!', 'Vaccine broken!'],
  'fx.cure':        ['¡Curado!', 'Cured!'],
  'fx.vaccinate':   ['Vacunado', 'Vaccinated'],
  'fx.immunize':    ['¡Inmune!', 'Immune!'],
  'fx.steal':       ['Ladrón de órganos', 'Organ thief'],
  'fx.transplant':  ['Trasplante', 'Transplant'],
  'fx.contagion':   ['¡Contagio!', 'Contagion!'],
  'fx.glove':       ['Guante de látex', 'Latex glove'],
  'fx.error':       ['Error médico', 'Medical error'],
  'fx.discard':     ['Descarta {n}', 'Discards {n}'],
  'fx.pass':        ['Pierde el turno', 'Skips a turn'],

  'cap.toYou':   ['{a} → tu {o}', '{a} → your {o}'],
  'cap.self':    ['{a} · {o}', '{a} · {o}'],
  'cap.toOther': ['{a} → {o} de {b}', "{a} → {b}'s {o}"],
  'cap.swap':    ['{a}: {x} ⇄ {y}', '{a}: {x} ⇄ {y}'],
  'cap.you':     ['tú', 'you'],
  'cap.all':     ['{a} → todos', '{a} → everyone'],
  'cap.bodies':  ['{a} ⇄ {b}', '{a} ⇄ {b}'],
  'cap.plain':   ['{a}', '{a}']
});
