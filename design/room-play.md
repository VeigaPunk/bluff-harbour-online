# Room play for real people

**Answer: built as a lobby that needs no server.** The lobby creator's browser is the host and runs the rules; guests join by link and exchange messages with the host over WebRTC. It works on any static host and is published at https://veigapunk.github.io/bluff-harbour-online/. It does not work inside the OpenGame Studio play page, and it does not use the Studio's room feature.

## Why not the Studio's rooms

The Studio has no sanctioned way to turn an owned single-player game into a room game (create and `update_meta` force `multiplayer: false`, and the write tools refuse multiplayer games), and its room sockets accept loopback connections only, so friends on other devices could not join even then. The Studio play page is also a sandboxed frame whose content policy blocks outside connections. The lobby entry is therefore hidden there and solo play is unchanged.

## Design

- **Host-authoritative.** The host owns the full `logic.js` state, derives the 10 Hz `tick` from elapsed time (a worker timer plus catch-up, so a background tab keeps the table's pace), applies every action and sends each guest only `viewFor(state, thatGuestsId)`. A guest runs no rules; it renders the views it receives and sends actions.
- **Transport.** WebRTC data channels through PeerJS 1.5.5 (vendored in `vendor/peerjs/`, loaded only when a lobby is created or joined) and its public signalling server. The host's peer id is `bluff-harbour-v1-<room code>`. A room code is six characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`.
- **Joining.** The invite link is the page URL plus `?room=<code>`; opening it goes straight to the join screen. `Join lobby` on the title screen takes a typed or pasted code or a whole invite link (`parseRoomCode` in `src/room.js`). The room code alone identifies the table, so people on the website and people in the Android app can sit at the same table.
- **Android app.** The app (`android/`) shows the bundled game at `https://appassets.androidplatform.net/` and injects `window.BluffHarbourHost` (`share(text)`, `version()`, `publicUrl()`). Inside it, invite links are built on the public site, whose address the app supplies through `publicUrl()`: the app's own page address cannot be opened by anyone else, and the web source names no external host (the Studio validator refuses any). `Share` hands the link to the Android share sheet. The app opens `bluffharbour://join?room=<code>` links and public-site links carrying `?room=`; Android 12 and later send unverified web links to the browser unless the player enables "Open supported links" for the app. For that case the join screen in an Android browser links to the site's `app/?room=<code>` page, which opens the app on that room (an `intent:` link in Chromium browsers, the plain scheme elsewhere) and offers the download; the code field covers everything else. `app/` is site-only: it is the one place that names the release download and the app's link scheme, and it is neither bundled into the APK nor synced to the Studio. While the page is in a lobby or at a table the app runs a foreground service (`RoomService`, driven by polling `window.__omGame.getRoom()`), because Android 15 and later cut a background app's network within seconds and a host who switched apps to send the invite would otherwise lose the table.
- **Leaving.** The table menu is the way out of a live table. It never pauses a room. The host is asked twice, because closing ends the table for everyone; a guest who leaves is played by the house and takes the seat back with the same room code. In the Android app, Back asks the page first (`window.__omGame.back()`): it steps back through screens and opens the menu at a table; on the title, in a lobby and on a room's result it sends the app to the background.
- **Seats.** Up to six people; the host chooses how many computer players fill the rest. People connected at the moment of dealing get seats. Joining during play gives the spectator view until the next deal.
- **Disconnects.** A guest who drops is marked away and played by the advisor (`membership connected:false`); the same browser gets its seat back with the reconnect secret the host issued. When the host leaves, the table closes for everyone. A guest whose own device went offline (`navigator.onLine` false at the close) is told so and keeps its saved seat. There is no host migration.

## Protocol (`src/room.js`, every message carries `v: 1`)

| Direction | Messages |
| --- | --- |
| Guest → host | `hello {name, resume?}`, `name {name}`, `act {a}`, `ping`, `bye` |
| Host → guest | `welcome {id, secret, deal}`, `lobby {mode, deal, settings, max, players[]}`, `view {deal, view}`, `nack {reason}`, `refuse {reason}`, `closed`, `ping` |

Trust boundary: the host treats guest input as hostile. Messages over 2048 characters are dropped; a token bucket (20, refilling 10 per second) limits rate and a flooding connection is closed; `hello` must come first; only `bid`, `call`, `exact`, `auto` and `continue` are accepted as actions, rebuilt field by field and passed through `validateAction` under the id the host bound to that connection, so a guest cannot name or spoof a player id. Guests rebuild every view field by field as well. Names are free text of at most 16 characters and reach the page only as text nodes.

## Limits

- The host must stay online, and the host's browser holds every seat's dice: the lobby creator is trusted like a dealer.
- Lobbies depend on the public PeerJS signalling server and on PeerJS's default STUN/TURN servers. The game has no relay of its own, so some networks cannot connect; those players get a clear message.
- A silent disconnect is noticed after up to 10 seconds.
- Room tables do not count toward the personal record.
