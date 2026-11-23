// ============================================================
// FX — sounds, vibration and on-screen effects
//
//   R1  cards fly from the hand / the player's seat to their target
//   B1  "what just happened": other players' cards stop in the middle with a caption
//   R3  big effects: bursts, rings, shields, the glove sweep, the body swap spin
//   R4  short synth sound effects (separate switch from the music)
//   R5  phone vibration when your organs get hit
//   Y4  calm mode: no flying or particles, only fades (follows "reduce motion")
//
// Loaded before app.js. It only calls app.js functions (cardHTML, iconSVG, playerName…)
// when an effect runs, so the load order does not matter for them.
// Everything here is local: nothing is written to Firestore.
// ============================================================

const FX = (() => {

  // ---------- Preferences (saved per device) ----------
  const PREF_KEY = 'virusFxPrefs';
  const reduceMotion = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const prefs = Object.assign(
    { sfx: true, vol: 0.7, vibrate: true, calm: reduceMotion, colorblind: false },
    readPrefs()
  );

  function readPrefs() {
    try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); } catch (_) { return {}; }
  }
  function setPref(key, value) {
    prefs[key] = value;
    try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (_) {}
    applyBodyClasses();
  }
  // Calm mode and colour-blind marks are plain classes on <body>, styled in style.css
  function applyBodyClasses() {
    document.body?.classList.toggle('calm', !!prefs.calm);
    document.body?.classList.toggle('colorblind', !!prefs.colorblind);
  }
  applyBodyClasses();

  // ---------- Sound (Web Audio synth, no files to download) ----------
  let ctx = null, master = null, noiseBuf = null;

  function audio() {
    if (!prefs.sfx) return null;
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        master = ctx.createGain();
        master.connect(ctx.destination);
      }
      master.gain.value = Math.max(0, Math.min(1, prefs.vol)) * 0.9;
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (_) { return null; }
  }

  // One oscillator note sliding from f1 to f2
  function tone(type, f1, f2, dur, vol, delay = 0) {
    const c = audio(); if (!c) return;
    const t0 = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f1, t0);
    if (f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }

  // A burst of filtered noise (whooshes, squelches, snaps)
  function noise(dur, vol, freq, delay = 0, q = 1, type = 'bandpass') {
    const c = audio(); if (!c) return;
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t0 = c.currentTime + delay;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = noiseBuf;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t0); s.stop(t0 + dur + 0.02);
  }

  const SOUNDS = {
    play:        () => noise(.12, .22, 2400, 0, .8),
    organ:       () => { tone('sine', 260, 520, .14, .35); tone('sine', 520, 700, .1, .2, .06); },
    infect:      () => { tone('sawtooth', 240, 80, .28, .2); noise(.22, .35, 500, 0, 2); },
    destroy:     () => { noise(.6, .6, 300, 0, .7, 'lowpass'); tone('sawtooth', 170, 35, .55, .28); tone('square', 90, 40, .4, .14, .05); },
    killVaccine: () => { tone('square', 1500, 700, .12, .1); noise(.18, .3, 5000, 0, 1.5, 'highpass'); },
    cure:        () => { tone('sine', 420, 900, .16, .3); tone('sine', 620, 1200, .16, .25, .09); tone('sine', 820, 1500, .14, .18, .18); },
    vaccinate:   () => { tone('triangle', 600, 820, .16, .3); tone('sine', 1200, 1200, .12, .12, .08); },
    immunize:    () => { tone('square', 1400, 1400, .04, .14); [660, 880, 1320].forEach((f, i) => tone('triangle', f, f, .35, .18, .05 + i * .07)); },
    steal:       () => { tone('sawtooth', 300, 1300, .22, .14); noise(.2, .2, 3000, 0, 1); },
    transplant:  () => { tone('sine', 400, 800, .2, .2); tone('sine', 800, 400, .2, .2, .18); },
    contagion:   () => { noise(.08, .3, 1800, 0, 1); noise(.35, .45, 900, .12, .7); tone('sawtooth', 300, 120, .3, .1, .12); },
    glove:       () => { noise(.05, .7, 3500, 0, .6); tone('square', 220, 110, .12, .18, .02); },
    error:       () => { for (let i = 0; i < 4; i++) tone('sine', 300 + i * 120, 500 + i * 120, .12, .15, i * .08); },
    discard:     () => noise(.15, .25, 1600, 0, .6),
    pass:        () => tone('triangle', 300, 220, .2, .15),
    turn:        () => { tone('sine', 660, 660, .18, .22); tone('sine', 990, 990, .3, .2, .14); },
    danger:      () => { tone('sine', 70, 55, .18, .6); tone('sine', 70, 55, .18, .5, .24); },
    win:         () => [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, i === 3 ? .6 : .18, .22, i * .13)),
    lose:        () => [392, 330, 262].forEach((f, i) => tone('triangle', f, f, .3, .18, i * .2)),
    pop:         () => tone('sine', 500, 900, .08, .22),
    tick:        () => tone('square', 1200, 1200, .03, .06),
    select:      () => tone('triangle', 700, 900, .06, .12),
    deal:        () => noise(.09, .16, 2800, 0, .9)     // Look 9: one card dealt from the deck
  };

  function play(name) {
    if (!prefs.sfx) return;
    try { SOUNDS[name]?.(); } catch (_) {}
  }

  // ---------- Vibration (Android; iPhone ignores it) ----------
  function buzz(pattern) {
    if (!prefs.vibrate || !navigator.vibrate) return;
    try { navigator.vibrate(pattern); } catch (_) {}
  }

  // ---------- On-screen layer + small helpers ----------
  function layer() {
    let l = document.getElementById('fx-layer');
    if (!l) {
      l = document.createElement('div');
      l.id = 'fx-layer';
      l.setAttribute('aria-hidden', 'true');
      document.body.appendChild(l);
    }
    return l;
  }
  const sleep  = ms => new Promise(r => setTimeout(r, ms));
  const mid    = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const motion = () => !prefs.calm;

  function colorsFor(color) {
    if (color && COLOR_HEX[color]) return [COLOR_HEX[color], '#ffffff'];
    return [COLOR_HEX.red, COLOR_HEX.yellow, COLOR_HEX.green, COLOR_HEX.blue];
  }

  // Particles flying out of a rectangle. shape: dot | shard | spark
  function burst(rect, colors, n = 14, dist = 70, shape = 'dot', lift = 0) {
    if (!rect || !motion()) return;
    const c = mid(rect);
    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      s.className = `fx-p fx-${shape}`;
      s.style.left = c.x + 'px';
      s.style.top  = c.y + 'px';
      s.style.background = colors[i % colors.length];
      s.style.color = colors[i % colors.length];
      layer().appendChild(s);
      const a = Math.random() * Math.PI * 2;
      const d = dist * (.5 + Math.random() * .7);
      const dx = Math.cos(a) * d, dy = Math.sin(a) * d + (shape === 'shard' ? 30 : 0) - lift;
      s.animate([
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.3) rotate(${Math.random() * 540}deg)`, opacity: 0 }
      ], { duration: 600 + Math.random() * 350, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => s.remove();
    }
  }

  // An expanding ring around a rectangle
  function ring(rect, color, grow = 2.2, width = 3) {
    if (!rect || !motion()) return;
    const c = mid(rect), size = Math.max(rect.width, rect.height);
    const el = document.createElement('div');
    el.className = 'fx-ring';
    Object.assign(el.style, {
      left: c.x - size / 2 + 'px', top: c.y - size / 2 + 'px',
      width: size + 'px', height: size + 'px', borderColor: color, borderWidth: width + 'px'
    });
    layer().appendChild(el);
    el.animate([
      { transform: 'scale(.6)', opacity: 1 },
      { transform: `scale(${grow})`, opacity: 0 }
    ], { duration: 700, easing: 'ease-out' }).onfinish = () => el.remove();
  }

  // A big emoji / icon that pops above a rectangle and fades
  function popIcon(rect, html, size = 2.2) {
    if (!rect) return;
    const c = mid(rect);
    const el = document.createElement('div');
    el.className = 'fx-icon';
    el.innerHTML = html;
    el.style.left = c.x + 'px';
    el.style.top  = c.y + 'px';
    el.style.fontSize = size + 'rem';
    layer().appendChild(el);
    const frames = motion()
      ? [{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 },
         { transform: 'translate(-50%,-90%) scale(1.15)', opacity: 1, offset: .3 },
         { transform: 'translate(-50%,-120%) scale(1)', opacity: 0 }]
      : [{ transform: 'translate(-50%,-50%)', opacity: 0 }, { transform: 'translate(-50%,-50%)', opacity: 1, offset: .3 }, { transform: 'translate(-50%,-50%)', opacity: 0 }];
    el.animate(frames, { duration: 1100, easing: 'ease-out' }).onfinish = () => el.remove();
  }

  function shake(el) {
    if (!el || !motion()) return;
    el.animate([
      { transform: 'translateX(0)' }, { transform: 'translateX(-7px) rotate(-4deg)' },
      { transform: 'translateX(6px) rotate(3deg)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }
    ], { duration: 420 });
  }

  // ---------- Flying cards ----------
  const CARD_W = 76, CARD_H = 108;
  const place = (p, s, rot = 0) => `translate(${p.x - CARD_W / 2}px, ${p.y - CARD_H / 2}px) scale(${s}) rotate(${rot}deg)`;
  const fitScale = r => Math.max(.3, Math.min(1, r.height / CARD_H));

  // Moves `html` (a card) from one rectangle to another. With `stop`, it first flies to
  // the middle of the screen, grows and waits there with a caption (the spotlight).
  async function flyCard(html, from, to, stop) {
    if (!from || !to) return;
    const el = document.createElement('div');
    el.className = 'fx-fly';
    el.innerHTML = html;
    layer().appendChild(el);
    const a = mid(from), b = mid(to);
    try {
      if (stop) {
        const c = { x: innerWidth / 2, y: innerHeight * .42 };
        await el.animate([
          { transform: place(a, fitScale(from), -8), opacity: .4 },
          { transform: place(c, 1.7, 0), opacity: 1 }
        ], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' }).finished;
        const cap = showCaption(stop.title, stop.line, c.y + CARD_H * .85 + 8);
        await sleep(stop.hold);
        cap?.remove();
        await el.animate([
          { transform: place(c, 1.7, 0) },
          { transform: place(b, fitScale(to) * .8, 6), opacity: .9 }
        ], { duration: 340, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' }).finished;
      } else {
        // a little arc on the way
        const top = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 50 };
        await el.animate([
          { transform: place(a, fitScale(from), 0) },
          { transform: place(top, 1.05, -6), offset: .5 },
          { transform: place(b, fitScale(to) * .8, 4), opacity: .9 }
        ], { duration: 430, easing: 'ease-in-out', fill: 'forwards' }).finished;
      }
    } catch (_) {}
    el.remove();
  }

  // Calm mode version of the spotlight: the card fades in and out in the middle
  async function staticSpot(html, title, line, hold) {
    const el = document.createElement('div');
    el.className = 'fx-fly fx-static';
    el.innerHTML = html;
    const c = { x: innerWidth / 2, y: innerHeight * .42 };
    el.style.transform = place(c, 1.5, 0);
    layer().appendChild(el);
    const cap = showCaption(title, line, c.y + CARD_H * .8 + 8);
    try { await el.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .85 }, { opacity: 0 }], { duration: hold + 300 }).finished; } catch (_) {}
    el.remove(); cap?.remove();
  }

  function showCaption(title, line, y) {
    const cap = document.createElement('div');
    cap.className = 'fx-caption';
    cap.innerHTML = `<b>${esc(title)}</b>${line ? `<span>${esc(line)}</span>` : ''}`;
    cap.style.top = y + 'px';
    layer().appendChild(cap);
    return cap;
  }

  // Small organ / virus icon flying between two organ slots (steal, transplant, contagion)
  async function flyIcon(type, color, from, to, delay = 0) {
    if (!from || !to || !motion()) return;
    await sleep(delay);
    const el = document.createElement('div');
    el.className = 'fx-token';
    el.innerHTML = iconSVG(type, color);
    layer().appendChild(el);
    const a = mid(from), b = mid(to);
    const top = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 70 };
    try {
      await el.animate([
        { transform: `translate(${a.x - 22}px, ${a.y - 22}px) scale(1)` },
        { transform: `translate(${top.x - 22}px, ${top.y - 22}px) scale(1.5)`, offset: .5 },
        { transform: `translate(${b.x - 22}px, ${b.y - 22}px) scale(1)` }
      ], { duration: 650, easing: 'ease-in-out', fill: 'forwards' }).finished;
    } catch (_) {}
    el.remove();
  }

  // ---------- Where things are on screen ----------
  // Rectangles of every organ slot right now (taken before the board redraws, so
  // destroyed or moved organs still have a "from" position)
  function snapshot() {
    const slots = {};
    document.querySelectorAll('#screen-game .organ-slot[data-key]').forEach(el => {
      slots[el.dataset.key] = el.getBoundingClientRect();
    });
    return { slots };
  }

  const slotEl  = key => document.querySelector(`#screen-game .organ-slot[data-key="${CSS.escape(key)}"]`);
  const slotRect = key => slotEl(key)?.getBoundingClientRect() || null;
  function seatRect(pid) {
    if (pid === localUid) return document.getElementById('player-hand')?.getBoundingClientRect() || null;
    return document.querySelector(`.opponent[data-uid="${CSS.escape(pid)}"]`)?.getBoundingClientRect() || null;
  }
  function bodyRect(pid) {
    if (pid === localUid) return document.getElementById('my-body')?.getBoundingClientRect() || null;
    return seatRect(pid);
  }
  const pileRect = () => document.querySelector('.discard-pile')?.getBoundingClientRect() || null;

  // My own hand cards, measured just before I play (app.js calls noteHand)
  let handRects = {};
  function noteHand() {
    handRects = {};
    document.querySelectorAll('#player-hand .vcard[data-cid]').forEach(el => {
      handRects[el.dataset.cid] = el.getBoundingClientRect();
    });
  }

  // ---------- Captions for the spotlight ----------
  const organName = color => t('organ.' + (color || 'multi'));
  function targetLine(state, actor, pid, color) {
    const a = playerName(state, actor);
    if (!pid) return t('cap.plain', { a });
    if (pid === actor)    return t('cap.self',    { a, o: organName(color) });
    if (pid === localUid) return t('cap.toYou',   { a, o: organName(color) });
    return t('cap.toOther', { a, o: organName(color), b: playerName(state, pid) });
  }
  function caption(state, la, fx) {
    const e = fx.effect || la.kind;
    const a = playerName(state, la.by);
    const who = pid => pid === localUid ? t('cap.you') : playerName(state, pid);
    let line;
    if (e === 'transplant' && fx.a && fx.b) {
      line = t('cap.swap', { a, x: `${organName(fx.a.color)} (${who(fx.a.pid)})`, y: `${organName(fx.b.color)} (${who(fx.b.pid)})` });
    } else if (e === 'glove') {
      line = t('cap.all', { a });
    } else if (e === 'error') {
      line = t('cap.bodies', { a, b: who(fx.target?.pid) });
    } else if (e === 'contagion') {
      const names = [...new Set((fx.moves || []).map(m => who(m.to.split('|')[0])))];
      line = names.length ? `${a} → ${names.join(', ')}` : t('cap.plain', { a });
    } else {
      line = targetLine(state, la.by, fx.target?.pid, fx.target?.color);
    }
    return { title: t('fx.' + e, { n: fx.count || 1 }), line };
  }

  // ---------- The effect when a card lands ----------
  function impact(state, la, fx, prev) {
    const e = fx.effect || la.kind;
    const key = (la.touched || [])[0];
    const color = fx.target?.color;
    const now  = key ? slotRect(key) : null;
    const before = key ? prev.slots[key] : null;
    switch (e) {
      case 'organ':       play('organ'); ring(now, COLOR_HEX[color] || '#fff', 1.8); break;
      case 'infect':      play('infect'); shake(slotEl(key)); burst(now, ['#7a1e1a', ...colorsFor(fx.virus || color)], 12, 55); break;
      case 'destroy':     play('destroy'); burst(before || now, [...colorsFor(color), '#2a0f0f'], 26, 95, 'shard'); popIcon(before || now, '💀'); break;
      case 'killVaccine': play('killVaccine'); shake(slotEl(key)); burst(now, ['#9fe3ff', '#ffffff'], 16, 60, 'shard'); break;
      case 'cure':        play('cure'); burst(now, ['#7dffb0', '#ffffff', '#c8ffd9'], 14, 50, 'spark', 40); popIcon(now, '✨', 1.6); break;
      case 'vaccinate':   play('vaccinate'); ring(now, '#78dcff', 1.9); break;
      case 'immunize':    play('immunize'); ring(now, '#ffd54a', 2.4, 4); ring(now, '#ffffff', 1.6, 2); popIcon(now, '🔒', 1.8); break;
      case 'steal':
        play('steal');
        for (const m of fx.moves || []) flyIcon('organ', m.color, prev.slots[m.from], slotRect(m.to));
        break;
      case 'transplant':
        play('transplant');
        for (const m of fx.moves || []) flyIcon('organ', m.color, prev.slots[m.from], slotRect(m.to));
        break;
      case 'contagion':
        play('contagion');
        (fx.moves || []).forEach((m, i) => {
          const to = slotRect(m.to);
          flyIcon('virus', m.color, prev.slots[m.from], to, i * 120).then(() => burst(to, colorsFor(m.color), 8, 40));
        });
        break;
      case 'glove':       play('glove'); gloveSweep(la.by); break;
      case 'error':       play('error'); spinBodies([la.by, fx.target?.pid]); break;
      case 'discard':     play('discard'); break;
      case 'pass':        play('pass'); break;
    }
  }

  // Latex glove: a big glove sweeps across, everyone else's cards flash
  function gloveSweep(by) {
    if (!motion()) { popIcon({ left: innerWidth / 2 - 1, top: innerHeight / 2 - 1, width: 2, height: 2 }, '🧤', 4); return; }
    const el = document.createElement('div');
    el.className = 'fx-icon fx-glove';
    el.textContent = '🧤';
    layer().appendChild(el);
    el.animate([
      { transform: `translate(-20vw, 45vh) rotate(-30deg) scale(1)`, opacity: 0 },
      { transform: `translate(30vw, 38vh) rotate(0deg) scale(1.4)`, opacity: 1, offset: .4 },
      { transform: `translate(110vw, 30vh) rotate(30deg) scale(1)`, opacity: 0 }
    ], { duration: 900, easing: 'ease-in-out' }).onfinish = () => el.remove();
    document.querySelectorAll('.opponent').forEach(o => { if (o.dataset.uid !== by) shake(o); });
    if (by !== localUid) shake(document.getElementById('player-hand'));
  }

  // Medical error: the two bodies spin as they swap
  function spinBodies(pids) {
    if (!motion()) return;
    for (const pid of pids) {
      const el = pid === localUid ? document.getElementById('my-body') : document.querySelector(`.opponent[data-uid="${CSS.escape(pid || '')}"]`);
      el?.animate([{ transform: 'rotateY(0)' }, { transform: 'rotateY(360deg)' }], { duration: 750, easing: 'ease-in-out' });
    }
  }

  // Vibrate when someone else's card hurts me
  function vibrateFor(la, fx) {
    if (la.by === localUid) return;
    const e = fx.effect || la.kind;
    const hitsMe = (la.touched || []).some(k => k.startsWith(localUid + '|'))
                || fx.target?.pid === localUid;
    if (e === 'glove') { buzz([40, 30, 40]); return; }
    if (!hitsMe) return;
    if (e === 'destroy') buzz([80, 40, 180]);
    else if (e === 'infect' || e === 'killVaccine' || e === 'steal') buzz(70);
    else if (e === 'error' || e === 'transplant' || e === 'contagion') buzz([60, 40, 60]);
  }

  // ---------- Queue: one action at a time, faster when several pile up ----------
  let queue = Promise.resolve();
  let pending = 0;

  // Called by renderGame() after it drew a new lastAction. `prev` = snapshot() from
  // before the redraw.
  function onAction(state, la, prev) {
    if (!la || document.hidden) return;
    pending++;
    queue = queue.then(() => run(state, la, prev)).catch(e => console.warn('[fx]', e)).finally(() => { pending--; });
  }

  async function run(state, la, prev) {
    const fx   = la.fx || {};
    const e    = fx.effect || la.kind;
    const mine = la.by === localUid;
    const rush = pending > 1;          // more actions waiting: skip the long pause
    vibrateFor(la, fx);

    // Where the card goes
    const key = (la.touched || [])[0];
    let to = null;
    if (e === 'destroy')                                    to = prev.slots[key] || slotRect(key);
    else if (e === 'steal')                                 to = prev.slots[fx.moves?.[0]?.from] || slotRect(key);
    else if (e === 'error')                                 to = bodyRect(fx.target?.pid);
    else if (['transplant', 'contagion', 'glove'].includes(e)) to = { left: innerWidth / 2 - 30, top: innerHeight * .42 - 40, width: 60, height: 80 };
    else if (key)                                           to = slotRect(key) || prev.slots[key];
    if (e === 'discard' || e === 'pass')                    to = pileRect();

    // Card face(s) to fly. Discards: my real cards, or backs for other players
    const from = mine ? (handRects[la.card?.id] || seatRect(localUid)) : seatRect(la.by);
    const back = '<div class="vcard-back"><span>VIRUS!</span></div>';
    const pileCard = cid => (state.discardPile || []).find(c => c.id === cid);
    const faces = la.card ? [cardHTML(la.card)]
                : e === 'discard' && mine ? (fx.cids || []).map(cid => pileCard(cid) ? cardHTML(pileCard(cid)) : back)
                : e === 'discard' ? Array(Math.min(fx.count || 1, 3)).fill(back)
                : [];

    const cap = caption(state, la, fx);
    const spotlight = !mine && !rush && e !== 'discard' && e !== 'pass';

    if (!motion()) {
      // Calm mode: no flying, the spotlight just fades in and out
      if (spotlight && faces[0]) await staticSpot(faces[0], cap.title, cap.line, 1100);
      impact(state, la, fx, prev);
      return;
    }

    if (faces.length) {
      play('play');
      if (e === 'discard') {
        const rects = mine ? (fx.cids || []).map(cid => handRects[cid]) : [];
        await Promise.all(faces.map((f, i) => sleep(i * 90).then(() => flyCard(f, rects[i] || from, to))));
      } else {
        await flyCard(faces[0], from, to, spotlight ? { title: cap.title, line: cap.line, hold: 950 } : null);
      }
    } else if (spotlight) {
      // nothing to fly (e.g. a skipped turn): still say what happened
      const c = showCaption(cap.title, cap.line, innerHeight * .42);
      await sleep(1100);
      c.remove();
    }
    impact(state, la, fx, prev);
    await sleep(rush ? 120 : 260);
  }

  // Runs `fn` after the effects already waiting (so a banner never covers a card in flight)
  function enqueue(fn) {
    pending++;
    queue = queue.then(fn).catch(e => console.warn('[fx]', e)).finally(() => { pending--; });
  }

  // A wide banner that slides across the middle of the screen (B2 "Tu turno", B3 danger).
  // kind: turn | danger | win
  async function banner(title, sub, kind = 'turn', hold = 1100) {
    const el = document.createElement('div');
    el.className = `fx-banner fx-banner-${kind}`;
    el.innerHTML = `<b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    layer().appendChild(el);
    const frames = motion()
      ? [{ transform: 'translate(-120vw,-50%) skewX(-12deg)' },
         { transform: 'translate(-50%,-50%) skewX(-6deg)', offset: .18 },
         { transform: 'translate(-50%,-50%) skewX(-6deg)', offset: .82 },
         { transform: 'translate(120vw,-50%) skewX(-12deg)' }]
      : [{ transform: 'translate(-50%,-50%)', opacity: 0 }, { transform: 'translate(-50%,-50%)', opacity: 1, offset: .15 },
         { transform: 'translate(-50%,-50%)', opacity: 1, offset: .85 }, { transform: 'translate(-50%,-50%)', opacity: 0 }];
    try { await el.animate(frames, { duration: hold + 500, easing: 'cubic-bezier(.3,.8,.3,1)' }).finished; } catch (_) {}
    el.remove();
  }

  return { prefs, setPref, play, buzz, burst, ring, popIcon, shake, snapshot, noteHand, onAction, enqueue, banner, layer, sleep, motion, colorsFor };
})();
