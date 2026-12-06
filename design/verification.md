# Bluff Harbour — verification

Only checks that actually ran are recorded here. Date: 2026-12-02, after the stronger computer players and the lobby. Studio workspace game `4358f694-dec5-4c7f-b25b-fb8d4433220f`; public site https://veigapunk.github.io/bluff-harbour-online/. Sections marked with an earlier state were not re-run.

## Concept polish pass (2026-12-06; local checks only)
What changed: a first-table card on the first Play (three rule lines and the table stakes; your own turn clock waits while it is open, the bots play on), tips at your dice, the slate and the picker until your first move; table stakes Greenhorn / Harbour / Veteran (opt-in, Harbour unchanged; solo tables); a why line under each reveal's verdict (bid, what the cups held with wild ones apart, who loses, and the Old Salt's move when you were the caller or the bidder); a decisions review on the result screen; a held beat (70 ms call, 100 ms exact) before the cups lift, a whole-table trauma shake that the seat plates follow, an exposure flare or dip when the count settles; hurrying a reveal with a tap, Space or the Next button; sounds scheduled from the renderer's own reveal timeline (lifts counted per seat that rolled); a guest's own move shown at once on its plate while the picker waits for the host; a screen-reader line on your turn; larger rule text; reduced motion stops every shake and flash; a short room reverb on the effects and seat voices panned by table position.

Baseline before any edit: `node design/tests/harness.mjs` → PASS (max call 3.32 ms); `node design/tests/room.mjs` → 145 passed, 0 failed.

After the last edit:
- `node --check` on `client.js`, `logic.js`, `src/render.js`, `src/audio.js`, `design/tests/first-session.mjs`, `design/tests/stakes.mjs` → all ok. `grep -nE "Math\.random|Date\.now|import |require\(" logic.js` → nothing.
- `node design/tests/harness.mjs` → `PASS — all invariants held across the full sweep.`, output identical to the baseline apart from the timing line (max call 3.76 ms, limit 50 ms).
- `node design/tests/room.mjs` → 145 passed, 0 failed.
- `node design/tests/stakes.mjs` (new) → 322 passed, 0 failed: stakes values accepted and refused (`bogus`, `__proto__`, `toString`, `constructor`, numbers, empty); the default table and `stakes: 'harbour'` keep `state.rules` to `onesWild`/`exactCall` only; 300 Greenhorn/Veteran games over 2–6 seats and three human policies keep rising bids, never-increasing dice, no turn on an out seat, one survivor; slowest call under 50 ms. Advisor win share at 4 seats on 1000 fixed seeds each: Greenhorn 53.0 %, Harbour 24.8 %, Veteran 16.8 %.
- Default-table equivalence (scratch script against `git show HEAD:logic.js`): 800 games (2–6 seats, both rule sets, four human policies, without stakes and with `'harbour'`), 670604 states compared after every tick and action → 0 differing games.
- Stakes measured with a scratch rig, 1000 seeded games per cell, ones wild, advisor / a simple "call above the expected count" player on the human seat: 2 seats 67.7 / 46.4 / 43.8 % and 63.2 / 64.4 / 63.7 %; 4 seats 53.0 / 24.8 / 16.8 % and 36.4 / 15.3 / 13.8 %; 6 seats 51.0 / 16.1 / 9.3 % and 31.5 / 5.5 / 4.0 % (Greenhorn / Harbour / Veteran). Heads-up, the simple player wins about 64 % at every stakes.
- `node design/tests/first-session.mjs` (new; headless /usr/bin/chromium, local static server) at 960×540, at 390×844 with touch, at 960×540 with reduced motion (two seats) and at 960×540 with six seats and exact call: each PASS — Play opened the first-table card, Greenhorn on the card re-dealt the table (`rules.stakes` greenhorn; the six-seat run kept Harbour), the tips showed and cleared on the first move, a reveal hurried by the Next button showed its verdict 300–460 ms after the press, a Liar! call put an offset on the seat plates for 16 frames from about 90 ms (none with reduced motion), the session reached the result screen with the review, `runSelfTests()` all seven pass, 0 page errors, and the only failed requests were `/motion-api/` assets and the undistributed `assets-src/music/` tracks. At six seats the why line sits between the side seats' counted dice. Also run before the last audio and wording changes at 844×390 touch with three seats (PASS); an earlier six-seat exact run showed a correct spot on as "Spot on needs exactly 1 one … Everyone else loses a die."
- Keyboard and entry paths (scratch script): Enter on the title deals and focuses "Deal me in"; Enter closes the card and stores `arcade.bluff-harbour.intro` = 1; a second visit gets no card; `__omGame.sendAction` from the title starts a table without the card; Escape closes it.
- Overflow audit of How to Play, setup and the first-table card at 960×540 and 844×390 touch: nothing outside the stage, no screen scrolls.
- Screenshots and reveal frames were kept outside the repository.
- Not run this pass: Studio validate / simulate / playtest / cover, the APK build, any lobby (the guest's pending move, stakes in a lobby), a real phone. Not seen in a capture: the warm flare on a correct spot on and the dark dip when you lose a die (code paths ran without errors). Sound (reverb, panning, timing) was not listened to.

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

## Reading font (JetBrains Mono NL, after the lobby build; not yet on the public site)
- Local static server, six-seat table with exact call: no page errors, no console errors other than the asset-library 404s; the picker (y 339–530) overlaps no seat plate; `runSelfTests()` all seven pass.
- Studio after sync: validate passed; 15 s playtest, all 11 assertions passed, consoleErrors [], no failed font request (the installed font is used and the bundled file is never fetched there).
- By the font lane: Chromium reports the installed `JetBrainsMonoNL NFM` for the HUD line, buttons, the picker hint and plate tags, with no woff2 request; with the local sources removed the three bundled woff2 files load (200) and render; an overflow audit of every screen at 960×540 reports nothing clipped, nothing outside the stage and no picker/plate overlap, including the longest hint and advice labels; 390×844 has no horizontal overflow.
- The sound glyphs (♫, ♪) are not in the face and come from a system fallback font.

## Android app 0.1.0 and the phone-ready web build (not yet on the public site)
- Node: `node design/tests/room.mjs` → 126 passed, 0 failed (code parsing for bare codes, links and share messages; invite base from the app's `publicUrl()` with hostile and malformed values falling back to the page URL); `node design/tests/harness.mjs` → PASS.
- Build: `tools/build-apk.sh` → `bluff-harbour-0.1.0.apk`, 1524090 bytes, sha256 `a8143804f2142bfa912cbfb553cf5368d036054a84041ae494c5503b8db165cf`, signing certificate SHA-256 `5944d562776111266e7c676c3fd4eda1229994aac4218bb14a2c5fc1397adeff`. Its `assets/` hold only tracked runtime files: no music MP3, nothing from `design/`, `tools/` or `android/`.
- Emulator (`medium_phone`, Android 16, 2400×1080), final release APK: installs and starts in landscape; the title screen renders; `bluffharbour://join?room=CODE` opens the join screen with the app already running (lane smoke script → PASS).
- Lobby, app hosting, desktop Chromium as guest (public PeerJS signalling): the app's invite link is `https://veigapunk.github.io/bluff-harbour-online/?room=CODE` and the Share button is present; the guest joined by typing the code in lower case on a local copy of the web build; the app's lobby listed the guest; the table started with both names; the guest saw only its own dice, sent two moves that the host accepted, and saw a reveal; no page errors on the guest.
- By the Android lane on the same emulator: solo round by touch and all seven self-tests; music pauses in the background and resumes; rotation between the two landscape directions, backgrounding and the Back button do not reload the page; the share sheet opens with the text; both deep-link forms from a cold start and while running, malformed codes refused; browser hosting with the app joining through a deep link, one bid each way; `publicUrl()`, `version()` and the page origin as specified; WebView debugging off in the release build.
- By the web lane: touch emulation at 915×412 and 844×390 with every control at least 40×40 CSS px except the read-only invite field, the playlist rows and a face button under the open music panel; the name and code fields stay visible when a keyboard halves the viewport; overflow audit clean at 960×540 on every screen and no plate overlap at 2–6 seats; seat names, HUD, callouts, big buttons and the dock title render in the mono face, the wordmark, headings and tagline in the serif.
- Desktop after the merge: local six-seat smoke with no page errors, picker (y 339–530) clear of the plates, all seven self-tests. Studio after sync: validate `passed: true` (it had failed while the web source named the public site and the app's link scheme; the address now comes from the app), 15 s playtest with all 11 assertions passed, Studio smoke with no errors.
- Not checked: a real phone (touch feel, audio output, mobile-network connections, memory pressure, Android 8–12), and Android's handling of the https invite link without the player enabling "Open supported links".

## Android app 1.0.0, public APK release (2026-12-03)
Public release: https://github.com/VeigaPunk/bluff-harbour-online/releases/tag/v1.0.0, asset `bluff-harbour.apk`; download page https://veigapunk.github.io/bluff-harbour-online/app/. The site was published from the same tree the APK was built from. Per-item detail from the lanes: `design/android-release-report.md`, `design/web-release-report.md`.
- Node, merged `main`: `node design/tests/room.mjs` → 145 passed, 0 failed; `node design/tests/harness.mjs` → PASS. `node tools/sync-game.mjs` payload holds no `app/`, `android/` or `tools/` file.
- Build: `tools/build-apk.sh` → `bluff-harbour-1.0.0.apk`, versionCode 2, 1527238 bytes, sha256 `15303f8e16dffcb2d4b48413f90cedc50bd34036aa236a7f892fe8a8dd10a51d`, signing certificate SHA-256 `5944d562776111266e7c676c3fd4eda1229994aac4218bb14a2c5fc1397adeff` (the 0.1.0 key).
- Release: `tools/release-apk.sh --dry-run` printed the plan with no refusal; the real run created `v1.0.0` (not a draft, not a pre-release, latest). The file fetched without credentials from `…/releases/latest/download/bluff-harbour.apk` has the same sha256, certificate and version as the build.
- Lobby on the downloaded public APK against the public site (`node design/tests/android-lobby.mjs --apk <download>`, emulator `medium_phone`, Android 16, real PeerJS signalling) → 10 passed, 0 failed: the app created a lobby and showed its code and the invite link `https://veigapunk.github.io/bluff-harbour-online/?room=CODE`; desktop Chromium joined through that link and the app's lobby listed it; the app started the table and one bid went each way; Share opened Android's share sheet with "Join my Bluff Harbour table: <link> (room CODE)"; with Chromium hosting, the app joined through `bluffharbour://join?room=CODE` from a cold start and again by typing the code; no page errors in the browser. The same check had passed 10 of 10 on the merged build against a local copy of the site before publishing.
- Invite opened in the phone's browser (throwaway script, emulator Chrome, public site, desktop Chromium hosting): the join screen showed "Open in the Android app"; it led to `app/?room=CODE`; "Open in the app" brought the installed app to the front on the join screen for that room; the app joined and the host listed it. Five runs: three passed end to end; in one the app joined (seen on its lobby screen) but the script looked for the wrong player name; in one the `app/` page had not rendered 30 s after the tap, and three direct loads of that page afterwards each rendered within about 3 s.
- Device audit on the public APK against the public site (`node design/tests/android-audit.mjs`) → 12 of 13 on the full run: solo by touch, keyboard-safe name field, Copy, screen kept on, Back, rotation, settings after a restart, audio streams, deep links warm and cold, a lobby kept open while the host is in another app, a table kept running in the background, slow network. `netloss` failed in that run because the desktop browser host got no room code from signalling; re-run alone it passed, and the app showed "Connection lost: This device went offline, so it left the table…".
- Not checked: a real phone; Android 8–15; two phones in the app at one table (one emulator only: the app was always paired with a desktop browser); audio as heard; mobile networks and restrictive NATs; the download-and-install steps in a phone browser (the APK was installed over adb); the "app not installed" fallback of the `app/` page on a device; Studio validate, simulate and playtest after this change (not re-run).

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
4. The bots play about as well as the advisor at the default Harbour stakes. Table stakes (Greenhorn, Veteran) change that for solo tables only; a lobby table always plays Harbour, and heads-up a simple "call above the expected count" player still beats the single bot about 64 % of the time at every stakes.
5. The turn clock (30 s) is not configurable from the setup screen.
6. The open music panel covers the right-hand seat plates until it is closed (Escape or a click outside).
7. A looped short piece restarts with a brief gap (plain HTML audio element).
8. The four RuneScape tracks are third-party recordings: they are kept out of git and out of the public repository, so the public site plays only the two included pieces and logs 404s for the others.
9. Lobby: the host must stay online (no host migration), the host's browser holds every seat's dice, and there is no relay server of our own.
10. The first-table card holds your turn clock while it is open; with the card open and nobody touching it, a solo table waits at your first turn. Any move, Enter, Space, Escape or "Deal me in" closes it (an automated playtest that only watches will see the table stop there).
11. On a six-seat table the why line can cover a lifted cup on your side; the counted dice stay visible.
