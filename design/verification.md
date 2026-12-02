# Bluff Harbour — verification

Only checks that actually ran are recorded here. Date: 2026-12-02, after the stronger computer players and the lobby. Studio workspace game `4358f694-dec5-4c7f-b25b-fb8d4433220f`; public site https://veigapunk.github.io/bluff-harbour-online/. Sections marked with an earlier state were not re-run.

## Rules harness (Node, local)
`node design/tests/harness.mjs` → exit 0, `PASS — all invariants held across the full sweep.`
- 5322 complete games, 0 aborted; seats 2:1054 · 3:1058 · 4:1082 · 5:1066 · 6:1062; rule mixes plain/call 1335 · wild/call 1347 · plain/exact 1325 · wild/exact 1315; human policies auto 1367 · random 1375 · always-call 1366 · idle 1358, including multi-human tables.
- 45895 challenges (call 37504, exact 553 [264 correct, 289 wrong], timeout 7838).
- Wild ones: 18046 bids on ones placed under wild ones, 6828 of them called; legality cross-checked against the harness's own oracle on 58188 human turns / 8205320 candidate bids; the 29-case `isRaise` edge table and 10 scripted fixed-dice checks.
- Bots: 32701 bot decisions checked (26152 bids, 6463 calls, 86 exact) — each legal, and each unchanged when the other seats' dice are re-rolled; 47022 checks that `state.reads` has its shape, holds no dice, is empty at the start of a table and changes only at call/exact reveals; 5 `setup` option cases (bot count, rule flags, names trimmed to 16 and stored unescaped).
- Asserted with 0 failures: every accepted bid is a raise in the rank-key order; one die per call, exact outcome rules, one die per timeout; eliminated seats never act and never hold the turn; total dice never increases; every game ends with exactly one seat holding dice and `isGameOver` agrees; hidden information by differential test on 29567 bidding states / 60854 `viewFor` calls; events never carry dice; bot-id views (254059) are spectator views; 2590 last-human knockouts keep their reveal through `over`.
- Slowest single runtime call 3.36 ms (limit 50 ms). `grep -nE "Math\.random|Date\.now|import |require\(" logic.js` prints nothing.

## Bot strength (Node rig by the bots lane, seed 1, 2000 games per cell; not re-run by the lead)
Win % of the policy on the human seat at 2 / 3 / 4 / 5 / 6 seats; fair share 50 / 33.3 / 25 / 20 / 16.7.

| Policy on the human seat | Ones wild | Plain | Exact call on |
| --- | --- | --- | --- |
| Previous advisor, frozen, vs the old bots | 72.6 / 51.5 / 44.3 / 41.1 / 30.1 | 62.1 / 46.0 / 38.9 / 36.1 / 29.6 | 61.2 / 40.0 / 33.8 / 29.9 / 21.9 |
| Previous advisor, frozen, vs the new bots | 24.7 / 7.9 / 4.3 / 1.6 / 0.6 | 33.6 / 7.8 / 3.0 / 4.9 / 1.1 | 15.2 / 5.3 / 1.9 / 0.8 / 0.3 |
| Live advisor vs the new bots | 46.1 / 33.3 / 24.0 / 21.6 / 16.4 | 44.0 / 27.8 / 21.9 / 18.5 / 15.9 | 46.6 / 33.3 / 24.4 / 22.6 / 17.0 |

- Exploit policies against the new bots, ones wild: always call 2.9 / 0.1 / 0 / 0 / 0; smallest raise and never call 0.9 / 0 / 0 / 0.1 / 0; call above the plain expected count 30.4 / 11.0 / 6.5 / 3.6 / 2.0; bid ones when legal 1.4 / 0.1 / 0 / 0.1 / 0; mirror the previous face 1.8 / 0.1 / 0 / 0 / 0.
- Temperaments, all five rotated through every seat against the frozen advisor (6000 games): call rate cautious .331 · steady .288 · sly .266 · bold .239 · reckless .212; unsupported bluffs as a share of raises .158 · .248 · .362 · .314 · .371; bids on ones .205 · .243 · .462 · .268 · .276; win share .412 · .383 · .341 · .272 · .182.
- Weak spot: against a player who follows the advisor, the loose temperaments lose often (rotation study: bold .113, reckless .056 win share).

## Lobby protocol (Node)
`node design/tests/room.mjs` → 84 passed, 0 failed, exit 0. Host and guests over in-memory channels on the real `logic.js`: a full 3-human + 1-bot game reaches `over`; no raw message a guest receives during bidding contains another seat's dice; out-of-turn actions, illegal bids, actions for another seat, forbidden action types, oversized and malformed messages are refused and leave the state unchanged; a spoofed id is ignored; disconnect marks the seat and play continues; reconnect with the saved secret restores the seat and a wrong secret does not; a join during play is a spectator and is seated on the next deal; a 7th human is refused; names are trimmed and stay plain text; host settings reach `setup`; ticks catch up after a simulated stall; guests never see each other's secrets.

## Public site, lobby end to end (Playwright on /usr/bin/chromium, three separate browser contexts, real PeerJS signalling)
Against https://veigapunk.github.io/bluff-harbour-online/ on the final build → 32 passed, 0 failed.
- The host created a lobby; the invite link kept the sub-path (`…/bluff-harbour-online/?room=CODE`); two guests joined with names; guests saw the settings read-only.
- Table of 3 people + 1 computer player: every human bid through the real UI, a raise and a call happened, and the reveal showed every cup to all three.
- Raw data-channel messages per guest during bidding: 35, with 0 containing another seat's dice.
- A 3 s main-thread stall on the host: tick 370 → 403.
- Closing one guest's page marked the seat "Away · auto-play" for host and guest and the seat played on by itself; reopening the link returned the same seat.
- A guest named `<img src=x onerror=alert(1)>` (kept as its first 16 characters) rendered as literal text in the lobby list, seat plates, callouts and result screen on host and guests; no element was injected and no dialog fired.
- The host closing its page ended the table for a guest with "The host left / The table is closed."
- Limits of this check: all three browsers ran on one machine and one network, so connections across different home networks and through restrictive NATs were not exercised.
- The only failed requests were the 404s for music files that are not distributed with the public repository (see Known gaps 8).

## Public site, solo smoke
No page errors. Table setup with six seats and exact call dealt a ones-wild table; over a standing `11 × sixes`, key `1` offered ones at 6 and the bid was accepted; `runSelfTests()` all seven pass. Music: the two included pieces play (`Chill Ol' Fan` on the title screen and at the table, `N` skipped to `Stare Away to Heaven`); the four tracks that are not distributed log 404s and are skipped.

## OpenGame Studio (after the final sync)
- `openmotion_game_validate` → `passed: true`, no diagnostics, no warnings.
- `openmotion_game_simulate` (you + 3 bots): idle → `over: true, winners: []` at tick 1612. **Reference (`auto` + `continue`) → `over: true, winners: []` at tick 531, round 18: the advisor lost on the tool's fixed seed.** The Studio's skilled-route gate expects a win here. With bots that play as well as the advisor, the advisor wins about a quarter of four-seat tables, so this gate no longer holds; it was not forced.
- `openmotion_game_playtest` (1 client, 30 s) → all 11 assertions passed, including the seven self-tests (pickerOnlyLegal: 1994 selectable bids, 213 on wild ones, 0 illegal). consoleErrors []. One `net::ERR_ABORTED` on the title theme's media URL, as before: the tool starts a table at once and the paused transfer is dropped.
- Studio play URL smoke: no page or console errors, no failed responses; the title theme and the table playlist play from the asset library; the page's origin is opaque and the `Create lobby` button is hidden; six-seat setup, ones pick and bid, `N` skip and all seven self-tests as on the public site.
- Cover image not re-captured (still the pre-polish table).

## Lane checks (run by the lanes in their own worktrees, reported in their handoffs)
- Lobby lane: failure paths (signalling blocked for host and for guest, unknown room, peers unable to connect) each end on a clear message, the unreachable case after about 16 s; solo play inside a sandboxed iframe with the lobby entry hidden; PeerJS is not loaded for solo play.
- Bots lane: each new harness check was shown to catch a planted fault (a bot peeking at other dice, dice stored in `reads`, an illegal bot bid); a six-seat table where five bots play out instantly peaked at 5.57 ms per call.
- Earlier lanes (rules, music, visuals): as recorded in the previous version of this file; not re-run.

## Not verified
- How the game feels, sounds and plays for a person, including whether the new bots are enjoyable for a human of ordinary skill.
- Lobby play between different networks, on phones, or behind restrictive NATs.
- Real touch devices and real GPUs (headless SwiftShader only).
- Export or hosted publish from the Studio.

## Known gaps (P2)
1. On a phone held upright the 960×540 stage letterboxes small; landscape is the intended orientation.
2. The bot play-out after you are knocked out happens instantly, so you do not watch the final rounds between bots.
3. Exact-call misses where more dice were found than bid colour the slate count brass, not red.
4. The bots are now about as strong as the advisor: following the Old Salt gives roughly fair share, and there is no difficulty setting.
5. The turn clock (30 s) is not configurable from the setup screen.
6. The open music panel covers the right-hand seat plates until it is closed (Escape or a click outside).
7. A looped short piece restarts with a brief gap (plain HTML audio element).
8. The four RuneScape tracks are third-party recordings: they are kept out of git and out of the public repository, so the public site plays only the two included pieces and logs 404s for the others.
9. Lobby: the host must stay online (no host migration), the host's browser holds every seat's dice, and there is no relay server of our own.
