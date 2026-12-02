# Bluff Harbour: user brief

Verbatim passages from the user's idea sketch. This is the source of intent; do not edit it.

### Core: a table game for a room of friends

**Bluff Harbour** (liar's dice for two to six real players). The traditional rules, unchanged: everyone rolls five dice under a cup and sees only their own. Players take turns raising a bid on how many of one face are on the whole table, until someone calls the bluff. All cups lift, the loser of the challenge gives up a die, and the last player holding dice wins. Optional house rules as toggles: ones are wild, and an exact call. The setting is a dockside tavern table; each player joins on their own phone or laptop and sees their own cup.

What the repo shows about six real players:

- **Hidden dice are supported by design.** The room system runs the rules on the server and sends each player their own view of the game through a `viewFor` function, so nobody's browser ever receives another player's dice (`shared/game-contract.ts`).
- **Six seats are within the engine's limit.** The starter template is set to four players, but that is a number in the game's own rules file. The engine accepts up to 32 (`game-projects.ts`).
- **Automated testing stops at four.** Both the rules simulation and the browser playtest refuse more than four players. A five or six seat table can be tested automatically at four and then needs a real session with friends to confirm.
- **It is off the tool's main path.** The game skill treats new games as single-player and tells the agent to explain that and ask before adapting. You will need to say plainly that you want a room-based game built on the co-op starter.
- **Everyone must be able to reach your machine.** Rooms run inside the local Studio server. Friends on the same network join by link. A hosted share link does not run rooms, so friends elsewhere would need a private network link to your computer, which is outside what the repo provides.
- **Bots can fill seats, but you build them.** I found no ready-made bot seats in the room system. Computer players would be written into the game's rules as extra seats that bid from simple probability, which suits this game well.
- **One shared screen does not work** because the dice are hidden. Passing one device around with a cover screen between turns is possible but slow with six people.

The same room setup would also carry The Sand Circle and Five Blooms for two players on two devices.

You mostly played multiplayer, so here is what is and is not possible. I read this from the game skill, `shared/game-contract.ts` and the co-op kit's notes, and did not run it.

- **New games are authored as single-player.** There is no matchmaking, ranking, accounts or online play through a published link.
- **Bots work well.** The simulation and playtest tools accept one to four players, so computer opponents can be balance-tested like any other rule.
- **Same-screen play is just a normal game to the tool.** Two players on one keyboard or hot-seat turns are fine, and were a browser-era staple. Gamepads would need your own testing, because the automated playtest only drives keyboard, mouse and touch.
- **Real rooms exist, but only locally.** There is a premade 3D co-op starter in `templates/game-kits/coop-3d/` for one to four players joined by a `?room=` link. It works for people who can reach your machine. Hosted share links do not run rooms.

## What carries the feel of that era (applies to every game)

The mechanics are easy to copy. The feel comes from details worth putting in the brief every time:

- A small fixed stage, such as 640 by 480 or 550 by 400, scaled up crisply instead of a fluid full-window layout.
- A fixed 60 Hz timestep, input handled on the same frame, and a restart that takes well under a second.
- A title screen with Play and Instructions, a short preloader bar, and a medal or rank screen at the end.
- Flat vector shapes with thick outlines, or low-resolution pixel art with nearest-neighbour scaling. Ask for the `pixel` or `minimal` style when creating the game.
- Synthesized bleeps, noise bursts and a short looping tune. This is what the Web Audio fallback does by default, so the zero-key path is the authentic one here.
- An upgrade shop between rounds and a local high-score table saved in the browser.
