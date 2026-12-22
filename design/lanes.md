# Bluff Harbour — lanes and frozen contract

All paths are relative to the repository root. One writer per file while lanes run; the lead reviews, merges and commits.

## Milestones

| # | Milestone | Done when | Lanes |
| --- | --- | --- | --- |
| M1 | Rules and hidden views provable in Node | `node design/tests/harness.mjs` passes ≥5000 games over 2–6 seats; simulate-emulation reports the three routes | L1 rules, L2 harness (parallel, file-disjoint) |
| M2 | Solo table playable in the browser | client + render + audio integrated, headless Chromium loads, `runSelfTests()` green | L3 render, L4 audio (start with M1), lead: interface |
| M3 | Gates green | sync, validate, 3 simulate routes, playtest, cover | lead runs gates; defects go back to the owning lane |
| M4 | Room-play finding | `design/room-play.md` written with evidence | L5 read-only room investigation (second opinion on the lead's reading), lead writes the file |
| M5 | Polish | review findings fixed, gates re-run, `verification.md` | L6 adversarial rules review, L7 bot temperament sweep (report only), follow-ups to owners, lead polish |

## File map (one writer each)

| File | Writer |
| --- | --- |
| `logic.js` | L1 rules (only writer for the whole build) |
| `design/tests/harness.mjs` | L2 harness |
| `src/render.js` | L3 render |
| `src/audio.js` | L4 audio |
| `index.html`, `style.css`, `client.js`, `src/ui.js`, `src/layout.js` | lead |
| `src/room.js`, `src/net.js`, `vendor/peerjs/`, `design/tests/room.mjs` | lobby lane (protocol and limits in `design/room-play.md`) |
| `src/music.js`, `src/tracks.js`, `music.css` | music lane |
| `design/*.md`, `design/assets.csv` | lead (lanes write only their named report files) |

## Runtime limits for `logic.js`
- Named exports required: `meta`, `setup`, `validateAction`, `applyAction`, `isGameOver`, `viewFor`. Extra named exports allowed: `config`, `referenceRoute`, `summarize`, `isRaise`, `countFace`. No default export, no `import`/`require`, no re-exports.
- No `Math.random`, no `Date.now` anywhere in the file (the runtime rejects the tokens even in comments-free code paths; also avoid them in comments). Randomness only from `ctx.random()`; time only from `ctx.tick`.
- Each call must finish in under 50 ms. Pure JSON state (no functions, Maps, Sets, undefined-only fields that matter).
- `applyAction` and `validateAction` must not mutate their input when the action is invalid; `applyAction` may mutate and return the same state object (the runtime reassigns `state`).
- `meta = { minPlayers: 1, maxPlayers: 6, tickRate: 10, serverTick: true }`.

## Config (top of `logic.js`, exported as `config`)
```js
export const config = {
  startDice: 5, minSeats: 2, maxSeats: 6,
  defaultSeats: 4,            // setup() fills the table with bots up to this many seats when fewer humans join
  turnTimeoutTicks: 300,      // 30 s human turn clock; timeout forfeits one die
  botThinkTicks: [8, 18],     // bots (and disconnected humans, via the advisor) act after this many ticks
  revealTicks: 45,            // cups stay up this long unless every connected live human sends `continue`
  timeoutRevealTicks: 20,     // pause after a timeout forfeit
  temperaments: {             // callBelow: call when P(standing bid true) < callBelow; bluff: chance of an unsupported raise
    cautious: { callBelow: 0.48, bluff: 0.05, exactAbove: 0.40 },
    steady:   { callBelow: 0.40, bluff: 0.12, exactAbove: 0.36 },
    sly:      { callBelow: 0.36, bluff: 0.25, exactAbove: 0.34 },
    bold:     { callBelow: 0.28, bluff: 0.32, exactAbove: 0.30 },
    reckless: { callBelow: 0.20, bluff: 0.45, exactAbove: 0.28 },
  },
  botRoster: [                // seat names, in fill order; bot ids are 'bot-1'...'bot-5'
    { name: 'Old Mags', temper: 'cautious' },
    { name: 'Captain Ferrow', temper: 'bold' },
    { name: 'Wren Calloway', temper: 'sly' },
    { name: 'Tobias Reef', temper: 'steady' },
    { name: 'Gull Harker', temper: 'reckless' },
  ],
};
```

## Rules (authoritative)
- Raise: `isRaise(bid, prev, onesWild)` true when `prev` is null, or the bid's rank key is lexicographically greater than `prev`'s. Plain order (`onesWild` false): key `[qty, face]`. Ones wild: key `[qty, face]` for faces 2–6 and `[2·qty, 7]` for face 1 — so moving onto ones needs `qty ≥ ceil(prev.qty / 2)`, leaving ones needs `qty ≥ 2·prev.qty + 1`, ones over ones needs more. Legal bid also needs integer `1 ≤ qty ≤ totalDice` and integer `1 ≤ face ≤ 6`; face 1 is biddable under either rule and may open a round.
- `countFace(diceArrays, face, onesWild)`: number of dice equal to `face`, plus ones when `onesWild && face !== 1`. A bid on face 1 counts only ones.
- Call: standing bid true (`count ≥ qty`) → caller loses one die; false → bidder loses one die. Exactly one die leaves the table.
- Exact (only when `rules.exactCall`): `count === qty` → every other seat holding dice loses one die (caller keeps all); otherwise caller loses one die.
- Timeout: a human seat (connected) whose turn reaches `turnEndsAt` loses one die; no cups lift (kind `timeout`, dice stay hidden); next round.
- Next round opener: the single loser if still holding dice, else the next live seat clockwise from the loser; after a correct exact call, the caller. Round 1 opener drawn with `ctx.random()`.
- Turn passes clockwise = increasing seat index, skipping seats with `count === 0`.
- A seat with `count === 0` is out: never on turn, never acts, appears in `outOrder` once.
- Game over (`phase 'over'`) when one seat holds dice. If every human seat is out first while 2+ bots still hold dice, the reveal that knocked the last human out plays normally (phase `reveal`, its dice shown); when that reveal ends (timer, or `continue` from any human seat) the remaining bots play the game out instantly inside that `applyAction` (same rules, `ctx.random()` dice) so the game still ends with exactly one seat holding dice; their extra elimination order is appended to `outOrder`. In phase `over` reached this way, `reveal` and the seats' revealed dice stay those of the human-eliminating reveal (contract v2, after review P2-5).
- Disconnected human seats (membership `connected:false`) play their turns with the advisor after `botThinkTicks`; they are never clocked out.
- New round: every live seat rolls `count` dice via `ctx.random()`; `bid = null`, `history = []`.

## Internal state shape
```js
{
  selfId,                       // players[0] from setup
  tick, serial, round,
  rules: { onesWild: true, exactCall: false },
  seats: [{ id, name, kind: 'human'|'bot', temper: null|'cautious'|..., count, dice: number[], connected: true, expired: false }],
  phase: 'bidding' | 'reveal' | 'over',
  turn,                         // seat index on turn (bidding)
  bid: null | { qty, face, seat },
  history: [{ seat, qty, face }],   // this round's bids, oldest first
  turnEndsAt, botActAt,         // ticks
  reveal: null | { kind: 'call'|'exact'|'timeout', caller, bidder, bid, count, correct, losers: [seat], endsAt, dice: number[][] | null },
  ready: [],                    // human ids who sent continue during this reveal
  outOrder: [],                 // seat indexes in elimination order
  winner: null | seat index,
  events: [],                   // last 40, see below
  reads: [{ bids, lean, faced: number[5], called: number[5] }], // one per seat: counts and sums learned at call/exact reveals, never dice; empty at every new table
}
```
`setup(ctx, players, options)`: human seats for each id in `players` (names 'You' for a single human, else 'Player 1'...), then bots from `botRoster` until `defaultSeats` (never above 6, never below 2 seats total), then starts round 1 in `bidding`. `options` is optional and is what a lobby host passes: `{ bots, onesWild, exactCall, names: { [playerId]: displayName } }` — `bots` replaces the fill-to-`defaultSeats` count (still clamped to 2..6 seats), the two rule flags default to ones wild on and exact call off, and a name is trimmed to 16 characters. The Studio runtime calls it with two arguments.

## Actions (validated; `playerId` must be the acting human's id)
| Action | When valid |
| --- | --- |
| `{ type: 'bid', qty, face }` | phase `bidding`, your seat on turn, legal raise |
| `{ type: 'call' }` | phase `bidding`, your turn, `bid !== null` |
| `{ type: 'exact' }` | as `call`, and `rules.exactCall` |
| `{ type: 'auto' }` | phase `bidding`, your turn — applies the advisor move (see below) |
| `{ type: 'continue' }` | phase `reveal`, you hold a seat; the next round starts at once when every connected human seat still holding dice after the reveal's losses is ready (humans knocked out by this reveal are not waited for); if no human holds dice, any human seat's `continue` ends the reveal |
| `{ type: 'newTable', bots, onesWild, exactCall }` | any phase when the table has exactly one human seat; otherwise only in phase `over`. `bots` integer with humans+bots in 2..6. Rebuilds seats (same human ids, bots from the roster) and starts round 1. |
| `{ type: 'tick' }` (playerId `null`) | always; advances `tick`, runs bots, timeouts, reveal expiry |
| `{ type: 'membership', player, connected, expired }` (playerId `null`) | always; updates the matching human seat |
Anything else returns `false`.

## Advisor (the `auto` move and the bots' probability core)
- Inputs: the acting seat's own dice, seat counts, the standing bid, `history`, rules. **Never another seat's dice.** The view-leak test proves this indirectly: the advice in a view must not change when other seats' dice change.
- Hand model (v3, shared by the advisor and the bots): for every other seat, how likely each possible hand is given the faces that seat bid this round; how closely a seat's bids follow its dice is learned from earlier call/exact reveals and kept in `state.reads`. `reads` changes only at those reveals and is rebuilt empty by `setup` and `newTable`.
- Scoring: every legal move is scored — call, exact and every legal raise, ones included. A raise is scored by the chance the next seat calls it, from that seat's call habits (its public temperament first, then what reveals showed); heads-up, one step of lookahead, because the next raise comes straight back. A move's score is the chance it costs this seat a die minus a credit for a die it costs a rival. A seat with no legal raise calls.
- Advisor: plays the best-scoring move; deterministic.
- Bots: shift the same scores by temperament (`callBias`, `risk`, `lie`, `ones`, `push`, `noise` in `config.temperaments`; `callBelow`, `bluff`, `exactAbove` remain as each bot's public reputation) and pick among the good moves with `ctx.random()`, so no bot is a fixed pattern.
- Measured by the bots lane (ones wild, 2000 games per cell, seed 1): the previous advisor frozen as a policy wins 24.7 / 7.9 / 4.3 / 1.6 / 0.6 % against the new bots at 2–6 seats (72.6 / 51.5 / 44.3 / 41.1 / 30.1 % against the old ones); the live advisor wins 46.1 / 33.3 / 24.0 / 21.6 / 16.4 % (fair share 50 / 33.3 / 25 / 20 / 16.7).

## `viewFor(state, playerId)` output (the client's only input)
```js
{
  selfId: playerId, you,           // your seat index, -1 for a spectator
  phase, round, tick,
  result,                          // null while you can still win; 'win' if you are the winner; 'loss' once over and you are not (or, solo, once you are out)
  rules: { onesWild, exactCall, startDice, turnTimeoutTicks, revealTicks, tickRate },
  seats: [{ id, name, kind, temper, count, out, connected, dice }], // dice: your own array always; others null until a call/exact reveal (phase 'reveal' with kind !== 'timeout', or 'over' right after a reveal), then that round's dice
  turn, bid, history, turnEndsAt,
  reveal,                          // as state.reveal without `dice` (dice are exposed through seats[].dice)
  totalDice, outOrder, winner,
  place,                           // your finishing place (1 = winner) once known, else null
  advice,                          // null unless it is your turn in bidding: { type: 'bid', qty, face } | { type: 'call' } | { type: 'exact' }
  players: { [humanId]: { connected, x: 0, z: 0 } },  // human seats only (playtest playerCount)
  events,                          // copy of state.events (never containing dice values)
}
```

## Events (`state.events`, `{ id, kind, tick, ...}`; ids strictly increasing; never contain dice values)
`round {round, opener}` · `turn {seat}` · `bid {seat, qty, face}` · `call {seat, target}` · `exact {seat}` · `lift {liftKind: 'call'|'exact', count, correct, qty, face}` (the event's own `kind` is `'lift'`) · `lose {seat, left}` · `out {seat}` · `timeout {seat}` · `over {winner}` · `table {seats}` (after `newTable`).

Seat lookup (contract v2): `viewFor`, `validateAction` and actions match `playerId` against **human** seats only; a bot id gets the spectator view. `setup` gives bots ids that cannot collide with any human id.

## Optional exports
- `referenceRoute(playerIndex)` → `[{ fromTick: 1, toTick: 10000, action: { type: 'auto' } }, { fromTick: 1, toTick: 10000, action: { type: 'continue' } }]`.
- `summarize(state)` → small JSON: `{ phase, round, counts, bid, turn, winner, outOrder, result }` (under 2 KiB).

## Render contract (`src/render.js`, L3)
```js
import { STAGE, TABLE, SLATE, seatPositions } from './layout.js';
export function createRenderer(g /* CanvasRenderingContext2D, already transformed to 960x540 logical units */) {
  return {
    onEvent(e, view) {},   // called once per new logic event, in id order, with the view after it
    draw(view, nowMs, hud) {}, // hud: { ghost: null | { qty, face } } — draw a faint chalk preview of the picked bid on the slate
    revealBusy() {},       // true while the cup-lift / tally / die-flight sequence is still playing
  };
}
```
Draws: backdrop, table, props, per-seat cup and dice, the slate, the turn glow, reveal sequence, particles. Never draws names, buttons or text panels other than the slate (those are DOM, owned by the lead). Time-based animation only (`nowMs`), safe when frames are skipped. Your own dice (seat `view.you`) render face-up in a row below your cup (around y 478). `view.you === -1` → seatPositions(n, 0).

## Audio contract (`src/audio.js`, L4)
```js
export function createAudio() {
  return { unlock(), setMuted(bool), isMuted(), sfx(name), music(on), setIntensity(0..1), sleep() };
}
```
`sfx` names: `click, pick, bid, call, exact, rattle, lift, tally, tallyMiss, dieLost, splash, out, turn, tick, timeout, win, lose`. Unknown names are ignored. Everything synthesized in Web Audio; no files. Must not throw before `unlock()` or when AudioContext is missing.

## Music contract (`src/music.js`, `src/tracks.js`, `music.css`)
```js
export function createMusicPlayer({ mount, store, onState }) {
  return { unlock(), setMuted(bool), closePanel(), toggle(), play(), pause(), next(), prev(), isPlaying(), setScene('intro' | 'table') };
}
```
`src/tracks.js` exports `intro` (the title theme) and `tracks` (the table playlist), each `{ id, title, file, seconds, url }`; `url` is the asset-library URL as a complete string literal and is tried first, `file` in `assets-src/music/` is the local fallback. `onState({ playing, available, scene, track, title })`: `available` is false only when no table track can play; the client then plays the synthesized shanty. The player builds its own DOM inside `#music` and is styled only by `music.css` (prefix `mp-`).

## Checks per lane
- L1: `node design/tests/harness.mjs` if present, else its own throwaway Node smoke in `/tmp`; plus `grep -nE "Math\.random|Date\.now|import |require\(" logic.js` returns nothing.
- L2: `node design/tests/harness.mjs` (exit code 0 = pass).
- L3: `node --check src/render.js` and a headless render smoke (lead runs in-browser).
- L4: `node --check src/audio.js`.
