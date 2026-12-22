# Bluff Harbour

Liar's dice at a dockside tavern table. Play alone against computer players, or open a lobby and send the link to friends.

**[Play in the browser](https://veigapunk.github.io/bluff-harbour-online/)** · **[Download the Android app (APK)](https://github.com/VeigaPunk/bluff-harbour-online/releases/latest/download/bluff-harbour.apk)** · [Latest release](https://github.com/VeigaPunk/bluff-harbour-online/releases/latest)

![A reveal at the table: the cups are up, the matching dice glow, and the line under the verdict says what the cups held and who loses a die](docs/reveal.webp)

## Playing alone

Choose **Play** and you sit down with three computer players (change the table under **Table setup**). The first time, a short card shows the three rules that matter and lets you pick the **table stakes**: Greenhorn (loose players, a good table to learn on), Harbour (the house table) or Veteran (sharp, tight players). Stuck on your turn? **Ask the Old Salt** for the move a careful player would make. After each reveal a line under the verdict says what the cups held and who loses a die, and when the table is over the result screen looks back at your decisions next to the Old Salt's.

Tap the round panel in the top left corner (or press Esc, or Back in the Android app) for the table menu: the rules, or leave the table. A table you play alone waits for you: it is saved as you play, and the title screen offers **Resume** until it is finished, even after the app or the page was closed.

## Playing with friends

1. Open the game and choose **Create lobby**.
2. Copy or share the invite link, or read out the six-character room code. Anyone who opens the link, or chooses **Join lobby** and types the code, picks a name and lands in your lobby (up to six people).
3. Choose how many computer players fill the empty seats and which rules apply, then **Start table**.

![The lobby: the room code to read out, the invite link to copy, your name, the computer players and the rules](docs/lobby.webp)

The lobby creator's device runs the table. If the creator closes the game, the table ends. A guest who drops out is played by the house until they reopen the link, which gives them their seat back. Someone who joins while a table is in play watches until the next deal. People on the website, in the Android app and in the iOS app sit at the same tables.

Players connect to each other directly (WebRTC). A few networks block that; those players see a message saying the host could not be reached.

## Rules in short

Everyone rolls five dice under a cup and sees only their own. On your turn, raise the bid on how many dice of one face lie on the whole table, or call the last bid a lie. All cups lift; whoever was wrong loses a die. The last player holding dice wins.

- **Ones are wild** (on by default): ones count toward every other face. You can also bid on ones themselves; they then count only as ones. Moving onto ones needs half the standing count, rounded up. Leaving ones needs double the count plus one.
- **Exact call** (optional): say "Spot on" when the bid is exactly right and everyone else loses a die. Miss and you lose one.

## Android app

**[Download bluff-harbour.apk](https://github.com/VeigaPunk/bluff-harbour-online/releases/latest/download/bluff-harbour.apk)**: one tap on the phone downloads the app from the [latest release](https://github.com/VeigaPunk/bluff-harbour-online/releases/latest); open the file to install it. Nothing has to be built and no computer is needed. It needs Android 8.0 or later. The app is not in the Play Store, so Android asks you to allow installs from your browser the first time; the [download page](https://veigapunk.github.io/bluff-harbour-online/app/) walks through it and lists the signing certificate's fingerprint for anyone who wants to check the file.

The app is the same game full-screen in landscape. Invite links created in the app point at the website, so anyone can open them. If you have the app and open an invite link in your phone's browser, the join screen offers **Open in the Android app**.

## iPhone and iPad

The same game is also an iOS app, from its own repository: **[VeigaPunk/bluff-harbour-ios](https://github.com/VeigaPunk/bluff-harbour-ios)**. It is not on the App Store; you install the IPA from its latest release with a sideloading tool such as AltStore, SideStore or Sideloadly, and its README walks through it. It needs iOS 16.0 or later and sits at the same tables as the website and the Android app.

## Running it yourself

There is no build step and no server code. Serve the folder with any static file server and open it:

```sh
python3 -m http.server 8080
# http://localhost:8080/
```

Checks:

```sh
node design/tests/harness.mjs   # rules, bots, hidden information
node design/tests/room.mjs      # lobby protocol: host and guests over in-memory channels
node design/tests/stakes.mjs    # table stakes: default table unchanged, invariants and strength order at each stakes
node design/tests/resume.mjs      # leaving and resuming a solo table, the table menu, Back; same needs as the next one
node design/tests/first-session.mjs   # a first visit played through the real interface in headless Chromium
                                      # (serve the folder on port 4301 first; needs the playwright package)
```

Building the Android app yourself is only for people changing it. `android/` is the small native wrapper. `tools/build-apk.sh` builds the signed release APK; it needs JDK 17 or newer, the Android SDK (platform 36 and build-tools) and a signing key described at the top of that script. Only files tracked by git are packed into the APK. `tools/release-apk.sh` publishes the built APK as the latest release of the public repository (`--dry-run` shows what it would do).

## How the lobby works

- `logic.js` holds the rules, the computer players and `viewFor`, which decides what one seat may see.
- `src/room.js` is the room protocol. The host applies every action and sends each guest only that guest's own view, so nobody receives another player's hidden dice. Guests' messages are size-limited, rate-limited and validated; a guest can only act for the seat the host gave it.
- `src/net.js` carries the messages over WebRTC data channels using [PeerJS](https://peerjs.com/) and its public signalling server.

The host's browser does hold the whole table, so the lobby creator is trusted the way a dealer is.

## Third-party

- `vendor/peerjs/`: PeerJS 1.5.5, MIT licence (see `vendor/peerjs/LICENSE`).
- Music: two pieces from the author's own soundtrack, `assets-src/music/*.ogg`, play at the table. Other pieces named in `src/tracks.js` are not distributed with this repository; the game never asks for them outside the author's own workspace.
