# Bluff Harbour — verification

Only checks that actually ran are recorded here. Workspace game `4358f694-dec5-4c7f-b25b-fb8d4433220f`. Date: 2026-12-02 (after the wild-ones rule, the visual polish and the music player). Sections marked 2026-12-01 were not re-run.

## Rules harness (Node, local)
`node design/tests/harness.mjs` → exit 0, `PASS — all invariants held across the full sweep.`
- 5322 complete games, 0 aborted; seats 2:1054 · 3:1058 · 4:1082 · 5:1066 · 6:1062; rule mixes plain/call 1335 · wild/call 1347 · plain/exact 1325 · wild/exact 1315; human policies auto 1367 · random 1375 · always-call 1366 · idle 1358, including multi-human tables.
- 45100 challenges (call 36643, exact 619 [265 correct, 354 wrong], timeout 7838).
- Wild ones: 22515 bids on ones placed under wild ones, 6683 of them called; legality cross-checked against the harness's own oracle on 67769 human turns / 9030272 candidate bids; a 29-case `isRaise` edge table and 10 scripted fixed-dice checks (a ones bid counts only ones, faces 2–6 count ones, `setup()` and a flagless `newTable` default to ones wild).
- Asserted with 0 failures: every accepted bid is a raise in the rank-key order; one die per call, exact outcome rules, one die per timeout; eliminated seats never act and never hold the turn; total dice never increases; every game ends with exactly one seat holding dice and `isGameOver` agrees; hidden information by differential test on 29244 bidding states / 60208 `viewFor` calls; events never carry dice; bot-id views (250107) are spectator views; 2509 last-human knockouts keep their reveal through `over`.
- Slowest single runtime call 3.15 ms (limit 50 ms). `grep -nE "Math\.random|Date\.now|import |require\(" logic.js` prints nothing.

## Rules review (read-only critic lane, 2026-12-01)
No P0/P1. Five P2 findings; P2-1, 2, 4 and 5 fixed by contract v2; P2-3 resolved in the contract text. The wild-ones change was reviewed by the lead from the diff, not by a separate critic lane.

## Advisor strength (Node sweep by the rules lane, not re-run by the lead)
Ones wild, exact call off, 600 games per seat count, advisor (`auto`) vs the default roster: 76.5 / 51.5 / 43.2 / 41.3 / 31.7 % at 2 / 3 / 4 / 5 / 6 seats (fair share 50 / 33 / 25 / 20 / 17). Share of bids placed on ones: bots 33.7 / 33.1 / 32.9 / 30.7 / 29.7 %, advisor 33.2 / 32.8 / 33.9 / 31.9 / 31.5 %. The plain game (toggle off) gave the same results as the previous `logic.js` over 200 games per seat count.

## OpenGame gates (after the final sync)
- `openmotion_game_validate` → `passed: true`, no diagnostics, no warnings.
- `openmotion_game_simulate` (1 player = you + 3 bots, ones wild):
  - reference (`auto` + `continue` every tick) → `over: true, winners: ["player-1"]` at tick 841, round 19.
  - idle → `over: true, winners: []` at tick 1612 (turn clock takes a die per 30 s; < 2500).
  - The weak route (always `call`) was not re-run: the tool accepted only `reference` and `idle` for `scripts` in this session.
- `openmotion_game_playtest` (1 client, 30 s, `a` advice + `Enter` bid keys and `auto` / `continue` actions, `movementThreshold: 0`) → all 11 assertions passed: playerCount, phase, scriptedMovement, mobile 390×844 no overflow, and self-tests hiddenDice, bidsOnlyRise, oneDiePerChallenge, eliminatedNeverAct, endsWithOneSeat, pickerOnlyLegal (19 tables, 1979 selectable bids, 211 on wild ones, 0 illegal, 0 button mismatches), liveTable (304 views, 0 leaks, 0 falling bids, 0 dice increases). consoleErrors []. failedRequests: one `net::ERR_ABORTED` on the title theme's media URL — the tool starts the table at once, the title theme is paused mid-load and Chromium drops the transfer; the same URL served 206 in the Studio smoke below. fpsEstimate 60.
- `openmotion_game_capture_cover` (2026-12-01) → `assets/cover.png`; not re-captured, so the cover shows the table before the visual polish.
- Five- and six-seat tables are covered by the Node harness and the Studio smoke below (the tools refuse more than 4 players).

## Studio play URL smoke (Playwright on /usr/bin/chromium against `http://localhost:4173/api/games/<id>/play/index.html`)
- No page errors, no console errors, no failed or 4xx responses.
- Music: nothing plays before a gesture; after the first click on the title screen `Scape Main` plays from its asset-library URL (206 `audio/mpeg`); sitting down switches to the table playlist (`Harmony`, 206 `audio/mpeg`); `N` skipped to another table track (`Chill Ol' Fan`, 206 `audio/ogg`); `M` muted it while it kept advancing. The four recorded SFX/shanty assets still load (200).
- Table setup: six seats, ones wild on by default, exact call on → 30-dice table with `rules.onesWild: true`.
- Picker: over a standing `9 × twos`, key `1` picked ones at quantity 5 with the hint "Ones bid at half: 5 beats 9 twos"; Enter placed `5 × ones` and it was accepted. With the hint line and "Spot on" both showing at six seats the picker (y 336–530) overlaps no seat plate.
- Reveal on a non-ones bid with ones on the table: wild ones ringed sea-glass, natural matches brass, slate reads "bid 11 · 3 wild".
- `runSelfTests()` → all seven pass.

## Lane checks (run by the lanes in their own worktrees, reported in their handoffs)
- Rules lane: migration of pre-v2 stored settings to ones wild; leaving ones requires 2q+1 through the picker (6 sixes refused, 7 accepted after 3 ones); plain order identical to the old rule on 32,400 bid pairs.
- Music lane: intro loop, scene switches keeping each scene's position, first-gesture start, reload persistence, pause/resume, broken hosted URL falling back to the repo file, broken track skipped, all-broken → `available: false`.
- Visuals lane: frame time measured before and after (faster after), 390×844 no horizontal overflow, before/after screenshots.

## Local knockout path (2026-12-01, not re-run)
Always-call play until you hold no dice → the reveal that knocked you out shows with "Final tally ›"; Space → result screen 4th of 4, no errors.

## Feel channels wired (not judged)
Cup lift stagger, per-die tally glow with rising pentatonic plinks, sea-glass identity for wild ones on your dice, the tally and the slate, die flight into the window with splash, plate shake, callouts, turn glow and clock with last-5-seconds ticks, lantern light pool and dust motes, recorded dice rattle / cup lift / splash, title theme and five-track table playlist with dock and panel, synthesized shanty as the fallback when no playlist track can play.

## Not verified
- How the game feels, sounds and plays for a person; no audio was listened to, only playback state and transfers were observed.
- Real touch devices and real GPUs (headless SwiftShader only).
- Any room or multi-device play (no sanctioned path; see `room-play.md`).
- Export or hosted publish with the music bundled.

## Known gaps (P2)
1. On a phone held upright the 960×540 stage letterboxes small; landscape is the intended orientation.
2. The bot play-out after you are knocked out happens instantly, so you do not watch the final rounds between bots.
3. Exact-call misses where more dice were found than bid colour the slate count brass, not red.
4. Bots use no read on your bidding history; under wild ones the advisor beats them by a wide margin (see above).
5. The turn clock (30 s) is not configurable from the setup screen.
6. The open music panel covers the right-hand seat plates until it is closed (Escape or a click outside).
7. A looped short piece restarts with a brief gap (plain HTML audio element).
8. The four RuneScape tracks are third-party recordings: they are kept out of git (`assets-src/music/*.mp3` is ignored) and must not go into a published or exported build.
