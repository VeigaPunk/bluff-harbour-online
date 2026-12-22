# Bluff Harbour — plan

**Routing:** Track `Full` (strategy-combo, multi-file) · 3C `discrete-ui` · Core loop `strategy-combo` (bid/bluff/call) with `progression-rng` dice · Runtime `hybrid`: deterministic `logic.js` (rules, bots, hidden views) + `simulate`, browser client verified with `runSelfTests()` + `playtest` · Lookup triggers: none (traditional public-domain rules).

## Genre authenticity
1. *First-glance identity:* a top-down tavern table seen from your own chair, a ring of leather cups, your five ivory dice peeking out under your cup, a chalk slate in the middle showing the standing bid ("four × ⚄").
2. *Native core fun:* reading probability against people. You know your own dice and nothing else; every bid is a claim about the whole table, and every raise squeezes the next seat between a riskier claim and calling the bluff.
3. *Native outcome model:* elimination. Lose a challenge, lose a die; the last seat holding dice wins. A solo session against bots ends in win (you are last) or loss (you are out).

## Pitch [locked]
Liar's dice for two to six seats at a dockside tavern table: everyone rolls five dice under a cup and sees only their own; turns raise a bid on how many of one face lie on the whole table until someone calls the bluff; all cups lift; the loser of the challenge gives up a die; the last seat holding dice wins. Ones are wild and can also be bid on their own. House rules as toggles: **ones are wild** (on by default), **exact call**.

## Rules as built
- A raise is a higher quantity of any face, or the same quantity of a higher face. Quantity is capped at the dice on the table. [assumption: standard ordering]
- **Ones wild** (toggle, default on): ones count toward every other face, and ones can still be bid as their own face, counting only ones. Because a ones bid is twice as hard, the order converts: moving onto ones needs at least half the standing count (rounded up); leaving ones needs double the count plus one. [decision: the Perudo conversion, so a ones bid is neither a free raise nor a dead end] With the toggle off, ones are an ordinary lowest face.
- **Exact call** (toggle, default off): on your turn, instead of raising or calling, claim the standing bid is exactly right. Correct → every other seat still holding dice loses one die. Wrong → you lose one die. [decision: chosen over "caller regains a die" so total dice never increases, which the acceptance invariants require]
- The loser of a challenge opens the next round; if they are out, the next live seat clockwise opens. After a correct exact call the caller opens. Round one opener is drawn with `ctx.random()`.
- **Turn clock** [decision]: a human seat that lets its turn run 30 s (`config.turnTimeoutTicks` 300 at 10 Hz) forfeits one die and the round is re-rolled with that seat opening. This is the rules-defined idle ending: an idle player is clocked out in under 2500 ticks.
- A solo table ends when you are the last seat (win) or when you hold no dice (loss). In a room, play continues while any human holds dice.

## Signature twist
**The Old Salt's advice.** Your own seat can ask for advice (`auto`): it plays the move a careful player would make from *your* dice and the bid history only (never hidden dice). The advisor is the reference policy in `simulate`; the bots use the same probability core with five distinct temperaments (cautious, steady, sly, bold, reckless), so each opponent bluffs and calls differently and can be read over a session.

## Peak moment
The challenge: the call lands, the cups lift one after another round the ring, matching dice glow and are tallied aloud on the slate, then a single die is flicked off the losing seat into the harbour. A correct exact call is the top tier: every other cup loses a die at once with a lantern flare.

## Experience target
The player feels the squeeze because the game constantly hands them a bid that is *just* plausible: raising risks being called, calling risks being wrong.

## Hard invariants (Hard Fails) — checked by the Node harness and, where possible, `runSelfTests()`
1. **Hidden dice:** before a reveal, no seat's view contains another seat's dice values (not in seats, history, events or anywhere else in the view).
2. **Bids only rise:** every accepted bid is a strict raise over the standing bid within a round.
3. **One die per challenge (standard rules):** a call removes exactly one die from exactly one seat; total dice never increases.
4. **Eliminated seats never act:** no bid/call/exact is accepted from a seat with zero dice, and the turn never lands on one.
5. **Clean ending:** every game ends with exactly one seat holding dice (solo: or the human out → loss), and `isGameOver` agrees.

## Config levers (top of `logic.js` `config`)
- `startDice` (5) — session length.
- `turnTimeoutTicks` (300) — the turn clock / idle ending.
- `botThinkTicks` ([8, 18]) — table pace.
- `revealTicks` (45) — how long the cups stay up.
- `temperaments` — per-bot call threshold and bluff rate.

## Scope
Must have: solo table vs 1–5 bots, both house rules, title, How to Play, setup (bots, toggles), result screen with rank, best record in `localStorage` (`arcade.bluff-harbour.`), the unfinished solo table saved there at every event and offered as Resume on the title, a table menu (the round panel, Esc, or Back in the app) with the rules and a way out, mute, synthesized SFX, and a music player: a title theme on the title screen and a five-track playlist at the table (dock beside the mute button, expandable panel, keys P and N), with the synthesized shanty as the fallback.
Lobby for real people: create a lobby, share the link, up to six people at one table with computer players filling the rest; the creator's browser hosts the table over WebRTC (see `design/room-play.md`). Published as a static site; hidden inside the Studio play page, where outside connections are blocked.
Not this time: public matchmaking, accounts, chat, host migration, a relay server of our own, pass-and-play cover screen.

## Difficulty plan
Difficulty is the number and temperament of bots; three bots (four seats) is the default table. The result screen ranks your finishing place. **Table stakes** [decision, opt-in]: Greenhorn, Harbour (the default, unchanged) or Veteran bend how loosely the same bots pick among their scored moves (`config.stakes` in `logic.js`); they are chosen on the setup screen and on the first-table card, and apply to solo tables (a lobby table always plays Harbour).

## Brief changes
- The brief describes a room game for real people. The Studio offers no sanctioned room path for this game, so the workspace game stays the solo table and room play ships as a serverless lobby on the static site.
- Skill default of portrait/phone-first is overridden by the era shell: fixed 960×540 landscape stage.
- Skill provider discovery skipped: user scope authorises procedural media plus ElevenLabs only.

## Follow-up opportunities
- Host migration and a relay server, so a table survives the host leaving and reaches players on restrictive networks.
- Perudo-style "palifico" round as a further toggle.
- A tavern ladder of named opponents with unlockable seats.
