// wakelock.js — keeps the phone/tablet screen on while the game is open.
// Why: when the screen turns off, the browser pauses the page and the
// online connection drops, so players get disconnected mid-game.
// Uses the Screen Wake Lock API (Chrome/Edge/Android, Safari 16.4+).
// The browser lets go of the lock by itself whenever the tab is hidden,
// so we ask for it again each time the game comes back on screen.
(function () {
  'use strict';
  // Older browsers without the API: nothing to do, the game works as before.
  if (!('wakeLock' in navigator)) return;

  var lock = null;      // the active WakeLockSentinel, or null
  var asking = false;   // stops two requests running at once

  function keepAwake() {
    // Only ask while the page is visible (hidden pages are always refused)
    // and when we don't already hold a lock.
    if (lock || asking || document.visibilityState !== 'visible') return;
    asking = true;
    navigator.wakeLock.request('screen').then(function (s) {
      lock = s;
      // The browser can drop the lock (tab hidden, battery saver…);
      // forget it so the next visible/tap event asks again.
      s.addEventListener('release', function () { lock = null; });
    }).catch(function () {
      // Refused (no user tap yet, battery saver, etc.) — we retry on the next tap.
    }).then(function () { asking = false; });
  }

  // Ask again whenever the game comes back to the front.
  document.addEventListener('visibilitychange', keepAwake);
  // Some browsers (Safari) only grant it after a tap, so retry on taps/keys.
  ['pointerdown', 'touchend', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, keepAwake, { passive: true });
  });
  // And try right away on load.
  keepAwake();
})();
