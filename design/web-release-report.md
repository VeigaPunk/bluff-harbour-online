# Web lane report: Android download page and app links (APK 1.0.0 release)

Branch `tower/apk-release/web`, cut from `main` at db9ab26.

## What changed
- `app/index.html`, `app/app.css`, `app/app.js`, `app/links.js` (new): the site's Android page, served at `<site>/app/`. A plain document page in the game's look (oak panels, brass buttons, serif wordmark and headings, the bundled JetBrains Mono NL via `../assets-src/fonts/`). It says what the app is, has the download button to `https://github.com/VeigaPunk/bluff-harbour-online/releases/latest/download/bluff-harbour.apk`, the sideload steps, Android 8.0 or later, the signing certificate SHA-256 (`5944d562…97adeff`, shown as two lines of 32 digits, copies as the exact 64-character string) with the `apksigner verify --print-certs` command, that app and website players share tables, and links back to the game (`../`) and to the releases list. A CSP meta allows only same-origin scripts, styles and fonts; no external scripts, fonts or trackers.
- With `?room=CODE` the page leads with "Open this invite in the app": the code is checked with the game's own `parseRoomCode` (`src/room.js`), so anything the game would refuse (wrong length, look-alike characters, markup) leaves the plain download page. The open button is:
  - Chrome-family Android browsers (Chrome, Samsung Internet, other Chromium-based ones): `intent://join?room=CODE#Intent;scheme=bluffharbour;package=io.github.veigapunk.bluffharbour;S.browser_fallback_url=<this page>?room=CODE#no-app;end`. Without the app installed Chrome loads the fallback, and `#no-app` shows a note to install first.
  - Every other browser: `bluffharbour://join?room=CODE`; if the page is still visible and focused 1.6 s after the tap, the same note appears.
  - Then the download button (secondary style) and "Keep playing in the browser" to `../?room=CODE`.
- `index.html`, `client.js`, `style.css`: title screen gets a quiet "Android app" link (bottom left) to relative `app/`; the join screen reached through an invite link, on an Android browser (UA contains `Android`), gets "Open in the Android app ›" to `app/?room=CODE`. Both are hidden when `window.BluffHarbourHost` exists (inside the app) and wherever the lobby entry is hidden (`lobbySupported()` false: opaque origin / Studio sandbox). The typed-code join screen never shows it. On touch screens the links themselves are at least 56 stage px tall (about 40 CSS px at phone scale).
- `tools/sync-game.mjs`: `app` joins the reserved set, so the Studio payload carries no `app/` file. `tools/publish.sh` is unchanged: `app/` is part of main's tree and is published with it.
- `README.md`: the Android section says where to download the app (the site's `app/` page, the public repository's releases), that invite links can be opened in the app from the join screen, keeps the build instructions and names `tools/release-apk.sh` (written by the Android lane, `--dry-run` supported).
- `design/tests/room.mjs`: a section for `app/links.js` (room-code acceptance and rejection including markup, the intent URL's code, scheme, package and fallback, the plain deep link for other browsers, the download URL).

## Checks run (all in the worktree)
- `node design/tests/room.mjs` → `145 passed, 0 failed` (126 before this lane).
- `node design/tests/harness.mjs` → `failures: 0`, `PASS — all invariants held across the full sweep.`
- `node tools/sync-game.mjs` → `25 files, 1145659 bytes`; payload listing has 0 paths under `app/`.
- `grep -rnE "https?://|bluffharbour:" index.html client.js style.css music.css src logic.js` → one match, pre-existing and unchanged: `index.html:5`, the favicon's `data:image/svg+xml` carrying `xmlns='http://www.w3.org/2000/svg'`. No match in any added line.
- Playwright (`/usr/bin/chromium`, Playwright from fnm's global npm) against `python3 -m http.server 8765` of the worktree, script `/tmp/bh-web-verify/verify.mjs` → `ALL PASS`, 59 checks:
  - desktop 960×540 title shows the Android app link; clicking it lands on `/app/`;
  - `app/` at 960×540, 1280×800, 915×412, 844×390, 412×915, 320×640: download `href` is exactly the contract URL, invite section hidden, no horizontal overflow, every link and button at least 40×40 CSS px on the touch sizes, bundled mono face loaded, certificate selection copies as the exact hash;
  - `app/?room=k7mp2q` (Android Chrome UA, touch): invite shown with `K7MP2Q`, open button is the intent URL above carrying the code, "keep playing" goes to `/?room=K7MP2Q`, download follows the open button; desktop UA gets `bluffharbour://join?room=K7MP2Q`; `#no-app` shows the install note;
  - `app/?room=` with `%3Cscript%3E…`, raw `<script>…`, `K7MP0Q`, `ABCDEFG` and an `<img onerror>` payload: page stays the plain download page, no extra script or image elements;
  - Android UA + touch at 960×540, 915×412, 844×390: `/?room=K7MP2Q` join screen shows the link with `href="app/?room=K7MP2Q"` (touch box 170×43 and 161×40 CSS px); title shows the app link (90×43, 85×40 CSS px); overflow/overlap audit of title and join (every visible element inside the stage, nothing clipped, the link overlapping no other control, text, panel, the music dock or the sound button) clean at all three sizes;
  - desktop invite join screen and the typed-code join screen: no open-in-app link;
  - `window.BluffHarbourHost` stubbed by an init script before load: neither link on the title nor on the invite join screen;
  - sandboxed iframe (`sandbox="allow-scripts"`, opaque origin): app link hidden together with the lobby entry;
  - solo smoke by clicks: reached round 4 (4 moves by the player, bots in between); `runSelfTests()` 7/7 pass;
  - no page errors and no console errors on any page.
- Screenshots: `/tmp/bh-web-verify/title-960x540.png`, `/tmp/bh-web-verify/title-android-844x390.png`, `/tmp/bh-web-verify/join-android-915x412.png`, `/tmp/bh-web-verify/app-960x540.png`, `/tmp/bh-web-verify/app-412x915.png`, `/tmp/bh-web-verify/app-invite-960x540.png`, `/tmp/bh-web-verify/app-invite-412x915.png`, `/tmp/bh-web-verify/cert-960.png`, `/tmp/bh-web-verify/cert-360.png`.

## Not checked
- The intent URL and `bluffharbour://` link on a real Android browser or the emulator (the emulator belongs to the Android lane): whether Chrome opens the installed app, and whether it loads the `#no-app` fallback when the app is missing. Chrome's documented behaviour is the basis; it is not observed here.
- The download from GitHub itself (no release exists yet) and the install flow on a phone.
- Firefox for Android's handling of `bluffharbour://` when the app is missing (expected: nothing happens, then the 1.6 s note).

## For other owners
- Android lane: the manifest's https filter uses `pathPrefix` = the site path, which also covers `/bluff-harbour-online/app/`. A player who turned on "Open supported links" for the app and taps the title's "Android app" link in a browser would be sent into the app instead of the download page. Harmless (they already have the app); narrowing it would need a `pathPattern` per path, so it is left as is.
- `design/verification.md` and `design/room-play.md` (outside this lane) could note the `app/` page, the title link and the join-screen link once merged.

## Installs
None.

## Lane incident
Three of this lane's edits (README, `design/tests/room.mjs`, `tools/sync-game.mjs`) were first written by mistake to the main checkout at `/home/vgpnk/Projects/bluff-harbour`. Its `git status` then listed exactly those three files as modified, and their diff was exactly this lane's edits. They were moved into this worktree as a patch and the three files in the main checkout were restored with `git checkout --`; its `git status` is clean afterwards.
