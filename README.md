# Bluff Harbour

Liar's dice at a dockside tavern table. Play alone against computer players, or open a lobby and send the link to friends.

**Play:** https://veigapunk.github.io/bluff-harbour-online/

## Playing with friends

1. Open the game and choose **Create lobby**.
2. Copy the invite link and send it. Anyone who opens it picks a name and lands in your lobby (up to six people).
3. Choose how many computer players fill the empty seats and which rules apply, then **Start table**.

The lobby creator's browser runs the table. If the creator closes the page, the table ends. A guest who drops out is played by the house until they reopen the link, which gives them their seat back. Someone who joins while a table is in play watches until the next deal.

Players connect to each other directly (WebRTC). A few networks block that; those players see a message saying the host could not be reached.

## Rules in short

Everyone rolls five dice under a cup and sees only their own. On your turn, raise the bid on how many dice of one face lie on the whole table, or call the last bid a lie. All cups lift; whoever was wrong loses a die. The last player holding dice wins.

- **Ones are wild** (on by default): ones count toward every other face. You can also bid on ones themselves; they then count only as ones. Moving onto ones needs half the standing count, rounded up. Leaving ones needs double the count plus one.
- **Exact call** (optional): say "Spot on" when the bid is exactly right and everyone else loses a die. Miss and you lose one.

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
```

## How the lobby works

- `logic.js` holds the rules, the computer players and `viewFor`, which decides what one seat may see.
- `src/room.js` is the room protocol. The host applies every action and sends each guest only that guest's own view, so nobody receives another player's hidden dice. Guests' messages are size-limited, rate-limited and validated; a guest can only act for the seat the host gave it.
- `src/net.js` carries the messages over WebRTC data channels using [PeerJS](https://peerjs.com/) and its public signalling server.

The host's browser does hold the whole table, so the lobby creator is trusted the way a dealer is.

## Third-party

- `vendor/peerjs/`: PeerJS 1.5.5, MIT licence (see `vendor/peerjs/LICENSE`).
- Music: two pieces from the author's own soundtrack are included. Other tracks named in `src/tracks.js` are not distributed with this repository and are skipped when missing.
