# Android app 1.0.0: release audit

Branch `tower/apk-release/android`. Everything below ran on the emulator `medium_phone` (Android 16, 2400×1080,
Google APIs with Messages and Chrome) against the release-signed APK from `tools/build-apk.sh`, with the browser
side served from this worktree by `python3 -m http.server 8411` (the public site is not yet updated). Lobbies used
the real public PeerJS signalling server.

## Build

- `tools/build-apk.sh` → `android/app/build/outputs/apk/release/bluff-harbour-1.0.0.apk`, 1526702 bytes, SHA-256
  `089d59698d16a7435f11efa8decf93b53cbf50bdc4f949c274ada6b904bee802`, certificate SHA-256
  `5944d562776111266e7c676c3fd4eda1229994aac4218bb14a2c5fc1397adeff` (the 0.1.0 key). Rebuilding from the
  committed tree gave the same SHA-256.
- `aapt2 dump badging`: `versionCode='2' versionName='1.0.0'`, minSdk 26, targetSdk 36.
- `assets/` = exactly the 26 git-tracked runtime files (`git ls-files index.html client.js logic.js style.css
  music.css src vendor assets-src` compared with the APK listing: identical).
- Permissions: `INTERNET`, `ACCESS_NETWORK_STATE`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`. None
  asks the player anything.
- The APK must be rebuilt from the merged `main` before release: it bundles `index.html` and the other web files,
  and `tools/release-apk.sh` refuses unless the public site holds exactly those files.

## Checks

- `node design/tests/android-lobby.mjs --apk …/bluff-harbour-1.0.0.apk --site http://127.0.0.1:8411/` → 10 passed,
  0 failed, exit 0 (screenshots in `/tmp/bh-final-lobby`): (a) app creates a lobby, invite read back as
  `https://veigapunk.github.io/bluff-harbour-online/?room=CODE`, Chromium joins through it, the app lists the guest,
  the app starts a two-seat table, the browser bid 1×3 and the app bid 2×3 by touch (seen by the browser 305 ms
  later); (c) Share opens Android's share sheet showing "Join my Bluff Harbour table: <invite> (room CODE)";
  (b) Chromium hosts, the app joins by `bluffharbour://join?room=CODE` from a cold start and is listed, leaves, and
  joins again by typing the code in lower case; no page errors in the browser.
- `node design/tests/android-audit.mjs --site http://127.0.0.1:8411/` → 13 passed, 0 failed, exit 0 (screenshots in
  `/tmp/bh-final-audit`). Per item below.
- `node design/tests/room.mjs` → 126 passed, 0 failed. `node design/tests/harness.mjs` → PASS.
- `tools/release-apk.sh --dry-run` → printed the plan (tag `v1.0.0`, title "Bluff Harbour 1.0.0", target `main`,
  asset `bluff-harbour.apk`, latest, not a pre-release) and the notes, and refused as it should: the public `main`
  is still the older site (13 paths differ, no `app/index.html`). Exit 1, "Dry run: nothing created."
  `gh release list -R VeigaPunk/bluff-harbour-online` afterwards: empty; no tags on the public repo.

## Audit, item by item

| Item | What ran | Observed | Result |
| --- | --- | --- | --- |
| Solo table by touch | `audit: solo`: Play, Bid, then Liar! on the next turn, all by `adb input tap` | bid placed, call resolved, round 2 started | works |
| Create lobby | `lobby: a1` | six-character code and invite shown | works |
| Invite link, Copy | `audit: copy`: Copy, then paste (KEYCODE_PASTE) into the Join field | button reads "Copied!"; the pasted text is the invite link | works (the WebView's async clipboard write succeeds) |
| Invite link, Share | `lobby: c` | Android share sheet with the invite text; Messages, Chrome, Drive, Quick Share offered | works |
| Join by typed code | `lobby: b3` (code typed in lower case) | app listed in the browser host's lobby | works |
| `bluffharbour://join` cold and warm | `lobby: b2`, `audit: deeplink` | cold and warm (from the title) open the join screen with the code; while hosting, a "Join table ABCDEF?" dialog with Stay/Join, Stay keeps the lobby | works |
| Text entry with the soft keyboard | `audit: keyboard`, screenshots in both checks | **gap found and fixed**: the keyboard covered the name field (the window is edge to edge, so `adjustResize` did nothing). Now the page shrinks above the keyboard: name field at y 152–244, keyboard top at 394 | fixed |
| Music and sound effects | `audit: audio` (dumpsys audio); a debug build inspected over CDP | after the first touch the app has a playing AAudio stream (as on the website, the game starts its sound on the first touch; the WebView allows playback without a gesture). Debug build: `chill-ol-fan.ogg` pauses with `document.hidden=true` on Home and plays again on return | works |
| Settings persist across restarts | `audit: persist`; an earlier ad hoc run of the same steps also opened a lobby after the restart | sound off → app killed (`am force-stop`) → restarted: still off; in the ad hoc run the lobby name ("Droid") and computer-player count came back too | works |
| Back button | `audit: back` | Back sends the app to the background; on return the same lobby is open (no reload) | works |
| Rotation between the two landscapes | `audit: rotate` (`adb emu rotate` twice) | rotation 1 → 3 → 1, same lobby code, no reload | works |
| Network loss message | `audit: netloss` (app as guest in a browser-hosted lobby, `svc wifi/data disable`) | after 13 s the app shows "The host left — The table is closed. Thanks for playing!" | message appears, but the wording blames the host; needs a web change (below) |
| Screen dimming while hosting | `audit: screen` (screen timeout 15 s, hosting for 30 s) | `FLAG_KEEP_SCREEN_ON` already set; `dumpsys power`: Awake | works (no change needed) |
| Clipboard Copy in the WebView | see Copy | | works |
| Autoplay / gesture policy | see Music | | works |
| WebRTC on mobile-data-like conditions | `audit: slownet`: emulator at EDGE bandwidth with GPRS latency | app joined a browser-hosted lobby by deep link and was listed 14 s after the link, the table started on the app | works; see "Not checked" |
| Hosting while briefly in another app | `audit: background`, `audit: bgtable` | **gap found and fixed** (below): now a guest joins a host that has been in Messages for 30 s, and a backgrounded host keeps running its table (new rounds at 64 s and 96 s after Home) | fixed |

### Gap fixed: a host in another app lost its table

Before the fix (the 1.0.0 build before the service was added): the app hosted a lobby, the player shared the invite to Messages
(or pressed Home), and 30 s later a browser opening the invite got "No table is open under this code". Cause, from
`dumpsys netpolicy`: about 5 s after the app leaves the screen Android 16 blocks its network
(`blocked=APP_BACKGROUND`) and destroys its TCP sockets (`InetDiagMessage: Destroyed live tcp sockets`), which kills
the PeerJS signalling socket and the guests' links; the cached-app freezer follows. Timers were not the problem: the
page's room clock runs in a Worker and kept time.

Fix (`android/**` only, no bridge change): `RoomService`, a `specialUse` foreground service. `MainActivity` asks the
page every 2 s through `window.__omGame.getRoom()` (the hook the deep-link dialog already uses) and keeps the service
running while the page is in a lobby or at a table, host or guest; it stops when the room ends, when the app is
closed, or when the task is swiped away (`stopWithTask`). While in a room the WebView renderer also stays important
when not visible. With it the process stays at procState 4 (foreground service), unfrozen, with network: the
`background` and `bgtable` items above pass. No notification permission is requested; on Android 13+ the service
runs with its notification hidden unless the player allows notifications.

### Smaller native fix: connectivity in the page

Without `ACCESS_NETWORK_STATE` the WebView reports `navigator.onLine === true` even with the network off (checked on
a debug build over CDP). With it, `navigator.onLine` turns false when Wi-Fi and data are off and true again after.
This is what the web change below relies on.

## Gaps left

1. **Web change needed (not made: outside this lane).** When a guest's own network drops, the game says "The host
   left — The table is closed" and clears the saved seat, so the player blames the host and cannot simply rejoin.
   In `client.js`, `roomEnded(r)`: compute `const offline = navigator.onLine === false;` first; skip
   `store.set('room', null)` when `offline`; and before the final `else` add
   `else if (offline) showNotice('Connection lost', 'This device went offline, so it left the table. When you are back online, open the invite link again to take your seat back.');`.
   The same wording problem exists in desktop browsers.
2. On Android 13+ the "Hosting table CODE" notification is only visible if the player has allowed notifications
   for the app; the service works either way.
3. The https invite link still opens in the browser on Android 12+ unless the player enables "Open supported links"
   (unchanged and expected; the release notes explain the code field).

## Not checked

- A real phone: touch feel, audio heard through a speaker (the emulator ran with `-no-audio`; only the audio streams
  were observed), memory pressure, Android 8–14 (the keyboard handling has a separate Android 8–10 path that ran on
  no device), OEM battery managers that kill foreground services.
- Real mobile networks and symmetric NAT: the emulator shaped bandwidth and latency only. PeerJS 1.5.5's default
  configuration includes its public TURN servers, which is what such networks would need; not exercised.
- A full game to the final tally in the app (the record line); the record lives in the same storage as the sound
  setting, which persisted.

# Android app 1.1.0: release checks (2026-12-06)

The 1.1.0 app bundles the first-table card, table stakes, the why line and the decisions review; the native wrapper
is unchanged apart from `versionName` 1.1.0 / `versionCode` 3. Same emulator (`medium_phone`, Android 16); lobbies
used the real public PeerJS signalling server.

## Build

- `tools/build-apk.sh` twice from `main` → the same SHA-256 both times:
  `99d61fc86152aab9b55e88a536a8080520607198ae9be227cabe5c3147ff05d7`, 1537026 bytes, certificate SHA-256
  `5944d562776111266e7c676c3fd4eda1229994aac4218bb14a2c5fc1397adeff` (the same key as 1.0.0).
- `apksigner verify --min-sdk-version 26` → verifies (v2 and v3 schemes). `aapt2 dump badging`:
  `versionCode='3' versionName='1.1.0'`, minSdk 26, targetSdk 36; permissions unchanged from 1.0.0.
- `assets/` = exactly the 26 git-tracked runtime files, each with the same git blob id as `main`.

## Mixed versions at one table

Before the site was published, the 1.0.0 APK (SHA-256 `15303f8e…a51d`, the `v1.0.0` release asset) against the
1.1.0 web build served locally: `node design/tests/android-lobby.mjs --apk bluff-harbour-1.0.0.apk --site <local>`
→ 11 passed, 0 failed. 1.0.0 app hosting, 1.1.0 browser as guest: the table started with both seats, the browser
bid 2×6 and the app bid 1×6, each accepted (a1–a4). 1.1.0 browser hosting, 1.0.0 app as guest: joined by deep link
and by typed code, the browser started the table, the app bid 1×6 by touch and the browser 2×6, each accepted by the
browser's table (b1–b4, step b4 added in this release). No page errors.

## Upgrade over 1.0.0

With 1.0.0 installed and its lobby name saved, `adb install -r` of 1.1.0 → Success; `dumpsys package`: versionName
1.1.0, `firstInstallTime` unchanged; Create lobby in 1.1.0 shows the name saved by 1.0.0 ("Droid"). App data kept.

## 1.1.0 on the device

- Install-and-launch smoke → PASS (launcher activity up, process alive after 12 s and after a tap, no fatal
  exception, ANR or WebView console error in logcat); the tap opened the first-table card.
- `node design/tests/android-lobby.mjs --apk bluff-harbour-1.1.0.apk` against the published site → 11 passed, 0 failed.
- `node design/tests/android-audit.mjs --apk bluff-harbour-1.1.0.apk` against the published site → 12 passed, 1 failed:
  `netloss` timed out in the desktop browser waiting for a room code from the signalling server, before any network
  change on the device. `--only netloss` again → PASS: 12 s after Wi-Fi and data were cut the app showed
  "Connection lost: This device went offline, so it left the table. …". Every other item as in 1.0.0.
- `tools/release-apk.sh --dry-run` → plan for `v1.1.0`, no refusal; then the real run published `v1.1.0` with the
  single asset `bluff-harbour.apk`. The latest-download URL serves a file with the SHA-256 above.

# Android app 1.1.1: release checks (2026-12-06)

1.1.1 bundles the web fixes of `b380f29` and `c963a39`: outside the OpenGame workspace the game asks only for files
it ships (no failed requests or console errors on load), the music list shows the two pieces that play, the
first-turn tip names Bid or Raise as the button reads, the decisions review says "there were none" and "there was
1", a portrait-touch hint on the website, and a menu screen opened during the 450 ms preloader stays the game's
screen. The wrapper is unchanged apart from `versionName` 1.1.1 / `versionCode` 4. Same emulator
(`medium_phone`, Android 16); lobbies used the real public PeerJS signalling server.

## Build

- `tools/build-apk.sh` twice from `main` (`c963a39`) → the same SHA-256 both times:
  `51f32467b7aea093cdab6230319fdc481c07d51e2fd7e3324f1d86885f2ff69f`, 1538090 bytes, certificate SHA-256
  `5944d562776111266e7c676c3fd4eda1229994aac4218bb14a2c5fc1397adeff` (the same key).
- `apksigner verify --min-sdk-version 26` → verifies. `aapt2 dump badging` differs from 1.1.0 only in
  `versionCode='4' versionName='1.1.1'` (minSdk 26, targetSdk 36, the same permissions).
- `assets/` = exactly the 26 git-tracked runtime files, each with the same git blob id as `main`.

## Mixed versions at one table

After the site was published: `node design/tests/android-lobby.mjs --apk bluff-harbour-1.1.0.apk` (the `v1.1.0`
release asset, SHA-256 `99d61fc8…05d7`) against the 1.1.1 site → 11 passed, 0 failed: the 1.1.0 app hosted and the
1.1.1 browser joined, both bid and were accepted; the 1.1.1 browser hosted, the 1.1.0 app joined by deep link and by
typed code and both bid at the browser's table.

Before `c963a39`, step b1 (the browser creates a lobby right after loading) failed three runs in a row: Create lobby,
used within the preloader's first 450 ms, opened the lobby while the page went on reporting the title screen, so
the check never saw the lobby screen. The 1.1.0 audit's one `netloss` time-out ("waiting for a room code") looks
like the same race; it was not rerun here.

## Upgrade over 1.1.0

With 1.1.0 installed (lobby name "Droid" saved, its first table already played), `adb install -r` of 1.1.1 →
Success; `dumpsys package`: versionName 1.1.1, versionCode 4, `firstInstallTime` unchanged; Create lobby shows
"Droid"; Play deals without the first-table card. App data kept.

## 1.1.1 on the device

- Install-and-launch smoke → PASS (no fatal exception, ANR or WebView console error in logcat); the music dock
  shows "Chill Ol' Fan" playing where 1.1.0 named a piece it could not play.
- `node design/tests/android-audit.mjs --apk bluff-harbour-1.1.1.apk --only solo,keyboard,back,rotate,persist,audio,deeplink,background`
  against the published site → 8 passed, 0 failed.
- `node design/tests/android-lobby.mjs --apk bluff-harbour-1.1.1.apk` against the published site → 11 passed, 0 failed.
- `tools/release-apk.sh --dry-run` → plan for `v1.1.1`, no refusal; the real run published `v1.1.1` with the single
  asset `bluff-harbour.apk`; the latest-download URL serves a file with the SHA-256 above.

# Android app 1.1.2: release checks (2026-12-06)

1.1.2 bundles `b47955b`: the table repaints its interface on every 10 Hz logic tick, and until now each repaint
rewrote the HUD lines, the Bid/Raise label, Next round, the picker's hint and disabled/hidden flags and (since
1.1.1) the first-turn tip, even when nothing had changed. Each is now written only when its value changes; the
music dock's times only when the shown second changes. The page looks the same. The wrapper is unchanged apart from
`versionName` 1.1.2 / `versionCode` 5. Same emulator (`medium_phone`, Android 16); lobbies used the real public
PeerJS signalling server.

## The repaint, measured

A headless Chromium check with a MutationObserver on the tips, the HUD, the picker and Next round, a first visitor's
first turn waiting with the tip shown (about 40 ticks), then 2 s of a reveal with Next round up:

- before (`8f363cb`): 840 records in 4 s, 40 on the tip (one per tick), and the same on every watched element;
- after (`b47955b`, local and on the published site): the tip written once when it appears, then 0 records on any
  watched element while the turn waits and 0 on Next round during the reveal. The only writes left are the turn
  clock's bar (`#clock-fill` transform, a value that changes every frame).

`harness.mjs`, `room.mjs` (145/0) and `stakes.mjs` (322/0) give the same output as before the change;
`first-session.mjs` passes at 960x540, 390x844 touch and 844x390 touch with 0 page errors and 0 failed requests,
and in the OpenGame workspace path.

## Build

- `tools/build-apk.sh` twice from `main` (`2504154`) → the same SHA-256 both times:
  `346403728808175a35fdd17cdd9415d233c051ceb3822524fe34b0a38fab6a6d`, 1538502 bytes, certificate SHA-256
  `5944d562776111266e7c676c3fd4eda1229994aac4218bb14a2c5fc1397adeff` (the same key).
- `apksigner verify --min-sdk-version 26` → verifies. `aapt2 dump badging` differs from 1.1.1 only in
  `versionCode='5' versionName='1.1.2'`.
- `assets/` = exactly the 26 git-tracked runtime files, each with the same git blob id as `main`.

## Device

- Install-and-launch smoke → PASS (no fatal exception, ANR or WebView console error in logcat).
- Upgrade over 1.1.1 (lobby name "Droid" saved in 1.1.1, its first table already played): `adb install -r` →
  Success; versionName 1.1.2, versionCode 5, `firstInstallTime` unchanged; Create lobby shows "Droid"; Play deals
  without the first-table card. App data kept.
- `node design/tests/android-lobby.mjs` against the published 1.1.2 site, with the `v1.1.1` release APK → 11 passed,
  0 failed; with the 1.1.2 APK → 11 passed, 0 failed.
- `tools/release-apk.sh --dry-run` → plan for `v1.1.2`, no refusal; the real run published `v1.1.2` with the single
  asset `bluff-harbour.apk`; the latest-download URL serves a file with the SHA-256 above and the same certificate.
