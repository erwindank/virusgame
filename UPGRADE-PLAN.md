# VIRUS! upgrade plan (2026-11-20)

All 27 ideas from the "VIRUS! Upgrade Plan" artifact
(https://claude.ai/artifact/WmTo12ypH9L4uumBdq7g39). Built in steps; tick each when done.

New code lives in separate files so app.js stays readable:
- `i18n.js`  — `t()` translations (ES / EN) and the language switch
- `fx.js`    — sounds, vibration, flying cards, spotlight, bursts, confetti, banners
- `extras.js` — settings menu, stats + badges, awards, invite/QR, reactions, tutorial

`lastAction` now also stores `effect` (infect / destroy / killVaccine / cure / vaccinate /
immunize / organ / steal / transplant / contagion / glove / error / discard / pass) so every
client can play the right animation without parsing the log text.

## Steps
1. [x] Effects engine: `effect` on lastAction, data-key on organ slots, sound effects (R4),
       vibration (R5), flying cards + spotlight (R1, B1), big effects (R3), calm mode (Y4)
2. [x] Organs with faces (R2)
3. [x] "Tu turno" banner + optional turn timer (B2), danger alert at 3 of 4 (B3)
4. [x] Hold to zoom (B4), preview before you play (B5)
5. [x] Settings menu in the top bar (B6) — music, Spotify, Last.fm, notifications, voice,
       effects, vibration, calm mode, colour-blind, language
6. [x] Winner confetti (R6), match awards + series score (G4), stats + badges (G5)
7. [x] "Jugar contra bots" (G1), bot levels + personalities (G2)
8. [x] Invite link, QR, WhatsApp (G3)
9. [x] Throw reactions (G6) — via Realtime Database rooms/<code>/reactions
10. [x] Guided first game (G7) — tutorial.js, runs locally (LOCAL_GAME)
11. [x] Thumb hand (Y1), install as app (Y2), colour-blind marks (Y3), reconnect grace (Y5),
        card frame + back (Y7), living table background (Y8)
12. [x] English option (Y6): every string through `t()`, log entries stored as keys

All 12 steps done 2026-11-20, tested in a browser (bot games, invite link with a second
player, guided game, English + Spanish). Not committed or pushed yet.

## Notes
- Log lines are now `{ k, p }` objects (see `L()`, `logText()` in app.js). Players still on
  the old cached app.js during a deploy will see "[object Object]" in the log until they
  reload. Old games' Spanish string lines still display fine in the new code.
- Fixed text in index.html uses `data-i18n` / `data-i18n-ph` / `data-i18n-title`; the
  Spanish in the HTML is the fallback, English lives in i18n.js (`addEnglish`).
- Bots no longer block "Terminar" (only humans vote now).
- Throws use Realtime Database `rooms/<code>/reactions` (same rules as spotifyTracks).
- App icons: icon.svg / icon-192.png / icon-512.png / apple-touch-icon.png, made from favicon.svg.
