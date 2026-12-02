// Bluff Harbour — liar's dice at a dockside tavern.
// Pure JSON state. Randomness comes only from ctx.random(); time comes only from ctx.tick.

export const meta = { minPlayers: 1, maxPlayers: 6, tickRate: 10, serverTick: true };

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

const MAX_EVENTS = 40;
const TAIL_CACHE = new Map();

// ---------- small utilities ----------

function randomFloat(ctx) {
  if (!ctx || typeof ctx.random !== 'function') return 0.5;
  const r = ctx.random();
  if (typeof r !== 'number' || !isFinite(r)) return 0.5;
  if (r <= 0) return 0;
  if (r >= 1) return 0.999999999;
  return r;
}

function thinkDelay(ctx) {
  const lo = config.botThinkTicks[0];
  const hi = config.botThinkTicks[1];
  const span = Math.max(0, hi - lo);
  return lo + Math.floor(randomFloat(ctx) * (span + 1));
}

function rollDice(ctx, n) {
  const dice = [];
  for (let i = 0; i < n; i++) dice.push(1 + Math.floor(randomFloat(ctx) * 6));
  return dice;
}

// Accepts an array of dice arrays (one per seat) and also a flat dice list.
function countOne(d, face, onesWild) {
  if (d === face) return 1;
  if (onesWild && face !== 1 && d === 1) return 1;
  return 0;
}

export function countFace(diceArrays, face, onesWild) {
  let total = 0;
  if (!Array.isArray(diceArrays)) return 0;
  for (let a = 0; a < diceArrays.length; a++) {
    const dice = diceArrays[a];
    if (Array.isArray(dice)) {
      for (let i = 0; i < dice.length; i++) total += countOne(dice[i], face, onesWild);
    } else {
      total += countOne(dice, face, onesWild);
    }
  }
  return total;
}

// Raise order. With ones wild a bid on ones ranks as [2*qty, 7] and any other
// face as [qty, face] (Perudo conversion); without wild ones it is plain
// [qty, face] with face 1 lowest. A raise is a strictly greater key.
function rankQty(bid, onesWild) {
  return onesWild && bid.face === 1 ? 2 * bid.qty : bid.qty;
}

function rankFace(bid, onesWild) {
  return onesWild && bid.face === 1 ? 7 : bid.face;
}

function raises(qty, face, prev, onesWild) {
  if (!prev) return true;
  const q = onesWild && face === 1 ? 2 * qty : qty;
  const pq = rankQty(prev, onesWild);
  if (q !== pq) return q > pq;
  return (onesWild && face === 1 ? 7 : face) > rankFace(prev, onesWild);
}

export function isRaise(bid, prev, onesWild) {
  if (!bid || typeof bid !== 'object') return false;
  return raises(bid.qty, bid.face, prev, !!onesWild);
}

// True when some bid of at most `total` dice still beats `prev`.
function hasRaise(prev, total, onesWild) {
  if (!prev) return total >= 1;
  if (onesWild) return raises(total, 1, prev, true);
  return raises(total, 6, prev, false);
}

function legalBid(state, qty, face) {
  if (!Number.isInteger(qty) || qty < 1 || qty > totalDice(state)) return false;
  if (!Number.isInteger(face) || face < 1 || face > 6) return false;
  return raises(qty, face, state.bid, !!state.rules.onesWild);
}

function totalDice(state) {
  let total = 0;
  for (let i = 0; i < state.seats.length; i++) total += state.seats[i].count;
  return total;
}

function liveSeatIndexes(state) {
  const out = [];
  for (let i = 0; i < state.seats.length; i++) if (state.seats[i].count > 0) out.push(i);
  return out;
}

function liveHumanSeats(state) {
  return state.seats.filter((s) => s.kind === 'human' && s.count > 0);
}

function nextLiveFrom(state, idx) {
  const n = state.seats.length;
  for (let step = 1; step <= n; step++) {
    const j = ((idx + step) % n + n) % n;
    if (state.seats[j].count > 0) return j;
  }
  return -1;
}

function seatIndexById(state, playerId, kind) {
  for (let i = 0; i < state.seats.length; i++) {
    const s = state.seats[i];
    if (s.id === playerId && (!kind || s.kind === kind)) return i;
  }
  return -1;
}

function event(state, kind, extra) {
  state.serial = (state.serial || 0) + 1;
  const e = { id: state.serial, kind, tick: state.tick };
  if (extra) for (const k in extra) e[k] = extra[k];
  state.events.push(e);
  if (state.events.length > MAX_EVENTS) state.events.splice(0, state.events.length - MAX_EVENTS);
}

// ---------- chance tables for the advisor and bots ----------

function distribution(n, kind) {
  const key = kind + ':' + n;
  const cached = TAIL_CACHE.get(key);
  if (cached) return cached;
  const p = kind === 'wild' ? 1 / 3 : 1 / 6;
  const q = 1 - p;
  const pmf = new Array(n + 1);
  let term = Math.pow(q, n);
  for (let i = 0; i <= n; i++) {
    pmf[i] = term;
    if (i < n) term *= ((n - i) / (i + 1)) * (p / q);
  }
  const tail = new Array(n + 2);
  let acc = 0;
  tail[n + 1] = 0;
  for (let i = n; i >= 0; i--) {
    acc += pmf[i];
    tail[i] = acc;
  }
  const out = { pmf, tail };
  TAIL_CACHE.set(key, out);
  return out;
}

function tailProb(dist, n, need) {
  if (need <= 0) return 1;
  if (need >= n + 1) return 0;
  const lo = Math.floor(need);
  const frac = need - lo;
  const a = lo < 0 ? 1 : dist.tail[lo];
  const b = lo + 1 > n ? 0 : dist.tail[lo + 1];
  return Math.min(1, Math.max(0, a + (b - a) * frac));
}

function pmfProb(dist, n, need) {
  if (need < 0 || need > n) return 0;
  const lo = Math.floor(need);
  const frac = need - lo;
  const a = dist.pmf[lo];
  const b = lo + 1 <= n ? dist.pmf[lo + 1] : 0;
  return Math.min(1, Math.max(0, a + (b - a) * frac));
}

// Another seat bidding a face this round is mild evidence it holds that face.
// One virtual die per distinct supporting seat, capped so history cannot dominate.
function inferredSupport(state, idx, face) {
  const seen = {};
  let count = 0;
  if (Array.isArray(state.history)) {
    for (let i = 0; i < state.history.length; i++) {
      const h = state.history[i];
      if (h.face === face && h.seat !== idx && !seen[h.seat]) {
        seen[h.seat] = true;
        count += 1;
      }
    }
  }
  return Math.min(3, count);
}

// Everything here is derived from the viewer's own dice plus public state.
function bidStats(state, idx) {
  const seat = state.seats[idx];
  const own = seat && Array.isArray(seat.dice) ? seat.dice : [];
  const n = Math.max(0, totalDice(state) - own.length);
  const wild = !!state.rules.onesWild;
  const plain = distribution(n, 'plain');
  const wildDist = distribution(n, 'wild');
  const matches = new Array(7);
  const support = new Array(7);
  const tables = new Array(7);
  for (let face = 1; face <= 6; face++) {
    matches[face] = countFace([own], face, wild);
    support[face] = inferredSupport(state, idx, face);
    tables[face] = wild && face !== 1 ? wildDist : plain;
  }
  return { n, wild, matches, support, tables };
}

function trueProbability(st, face, qty) {
  const need = qty - st.matches[face] - st.support[face];
  return tailProb(st.tables[face], st.n, need);
}

function exactProbability(st, face, qty) {
  const need = qty - st.matches[face] - st.support[face];
  return pmfProb(st.tables[face], st.n, need);
}

// Opening: bid the face you hold most of at the largest quantity still at
// least 60% likely. Under wild ones the faces 2-6 already count your ones, so
// the most-held face is picked among them; a ones opening is taken instead
// when its 60% quantity ranks higher in the raise order (ones count double).
function maxLikelyQty(st, face, total) {
  for (let q = total; q >= 1; q--) {
    if (trueProbability(st, face, q) >= 0.6) return q;
  }
  return 1;
}

function openingBid(state, idx) {
  const st = bidStats(state, idx);
  const total = totalDice(state);
  let face = st.wild ? 2 : 1;
  let best = -1;
  for (let f = st.wild ? 2 : 1; f <= 6; f++) {
    if (st.matches[f] > best) {
      best = st.matches[f];
      face = f;
    }
  }
  const qty = maxLikelyQty(st, face, total);
  if (st.wild) {
    const ones = maxLikelyQty(st, 1, total);
    if (raises(ones, 1, { qty, face }, true) && trueProbability(st, 1, ones) >= 0.6) {
      return { type: 'bid', qty: ones, face: 1 };
    }
  }
  return { type: 'bid', qty, face };
}

function bestRaise(state, idx, st) {
  const total = totalDice(state);
  const prev = state.bid;
  const wild = !!state.rules.onesWild;
  let best = null;
  let bestP = -1;
  for (let qty = 1; qty <= total; qty++) {
    for (let face = 1; face <= 6; face++) {
      if (!raises(qty, face, prev, wild)) continue;
      const p = trueProbability(st, face, qty);
      if (p > bestP + 1e-12) {
        bestP = p;
        best = { type: 'bid', qty, face };
      }
    }
  }
  return best;
}

// A bluff goes on a face the bot holds few of. Under wild ones the ones count
// is not comparable with the other faces' (which include the ones), so the
// thin face is picked among 2-6 and ones stay with bestRaise.
function bluffRaise(state, idx, st, ctx) {
  const total = totalDice(state);
  const prev = state.bid;
  const wild = !!state.rules.onesWild;
  const first = wild ? 2 : 1;
  let fewest = Infinity;
  for (let f = first; f <= 6; f++) {
    if (st.matches[f] < fewest) fewest = st.matches[f];
  }
  const pool = [];
  for (let qty = 1; qty <= total; qty++) {
    for (let face = first; face <= 6; face++) {
      if (!raises(qty, face, prev, wild)) continue;
      if (st.matches[face] !== fewest) continue;
      if (trueProbability(st, face, qty) < 0.2) continue;
      pool.push({ qty, face });
    }
  }
  if (!pool.length) return null;
  const pick = pool[Math.floor(randomFloat(ctx) * pool.length)];
  return { type: 'bid', qty: pick.qty, face: pick.face };
}

// ---------- advisor: the `auto` move ----------
// The advisor weighs three moves in "chance this exchange favours me" terms:
//   call  — wins with probability 1 - P(standing bid true): the bidder loses a die.
//   raise — survives with probability P(bid true), discounted by the chance the
//           next seat calls it (a call on a bid that is actually true is also a win).
//   exact — a correct call costs every rival a die, a wrong one costs only us.
// Raising is weighted up because passing the turn moves the risk off our dice;
// calling is only chosen when the standing bid is clearly weaker than that raise.
// Everything below is derived from the acting seat's own dice plus public state
// (seat counts, tempers, the bid, history, rules) — never another seat's dice.

const ADVISOR_RAISE_WEIGHT = 1.8;      // value of a safe raise over a coin-flip call
const ADVISOR_CALL_RISK_WEIGHT = 0.7;  // cost per unit of next-seat call probability

function advisorSupportCount(state, idx, face) {
  let seenMask = 0;
  let count = 0;
  if (!Array.isArray(state.history)) return 0;
  for (let i = 0; i < state.history.length; i++) {
    const h = state.history[i];
    const bit = 1 << h.seat;
    if (h.face === face && h.seat !== idx && (seenMask & bit) === 0) {
      seenMask |= bit;
      count += 1;
    }
  }
  return count;
}

// The next seat's call threshold is public: bots advertise their temperament,
// humans are treated as calling on a half-chance threshold.
function advisorCallThreshold(state, seatIdx) {
  const seat = state.seats[seatIdx];
  if (!seat) return 0.5;
  if (seat.kind === 'bot') {
    const temper = config.temperaments[seat.temper] || config.temperaments.steady;
    return temper.callBelow;
  }
  return 0.5;
}

// Probability the next live seat calls our candidate bid. Their own matches are
// unknown to us, so integrate over the binomial distribution implied by their
// public seat count, using the same tail model and support inference they use.
function advisorNextCallRisk(state, idx, qty, face, supports) {
  const next = nextLiveFrom(state, idx);
  if (next < 0) return 0;
  const nextSeat = state.seats[next];
  if (!nextSeat) return 0;
  const threshold = advisorCallThreshold(state, next);
  const k = Math.max(0, nextSeat.count);
  const total = totalDice(state);
  const wild = !!state.rules.onesWild;
  const pFace = wild && face !== 1 ? 1 / 3 : 1 / 6;
  const n = Math.max(0, total - k);
  const dist = distribution(n, wild && face !== 1 ? 'wild' : 'plain');
  let nextAlready = false;
  for (let i = 0; i < state.history.length; i++) {
    const h = state.history[i];
    if (h.seat === next && h.face === face) {
      nextAlready = true;
      break;
    }
  }
  const sup = Math.min(3, supports + (nextAlready ? 0 : 1));
  // No legal raise left above this bid: the next seat has to call.
  if (!hasRaise({ qty, face }, total, wild)) return 1;
  let risk = 0;
  let pm = Math.pow(1 - pFace, k);
  for (let m = 0; m <= k; m++) {
    if (m > 0) pm *= ((k - m + 1) / m) * (pFace / (1 - pFace));
    const need = qty - m - sup;
    if (tailProb(dist, n, need) < threshold) risk += pm;
  }
  return Math.min(1, Math.max(0, risk));
}

function chooseAdvisorAction(state, idx) {
  const bid = state.bid;
  if (!bid) return openingBid(state, idx);
  const st = bidStats(state, idx);

  const pTrue = trueProbability(st, bid.face, bid.qty);
  const total = totalDice(state);
  const wild = !!state.rules.onesWild;
  let best = null;
  let bestScore = -Infinity;
  for (let qty = 1; qty <= total; qty++) {
    for (let face = 1; face <= 6; face++) {
      if (!raises(qty, face, bid, wild)) continue;
      const p = trueProbability(st, face, qty);
      const support = advisorSupportCount(state, idx, face);
      const risk = advisorNextCallRisk(state, idx, qty, face, support);
      const score = p * ADVISOR_RAISE_WEIGHT - ADVISOR_CALL_RISK_WEIGHT * risk;
      if (score > bestScore) {
        bestScore = score;
        best = { type: 'bid', qty, face };
      }
    }
  }

  if (state.rules.exactCall) {
    const pExact = exactProbability(st, bid.face, bid.qty);
    const exactEdge = 2 * pExact - 1;
    if (exactEdge > 0.1 && exactEdge > 1 - pTrue && exactEdge > bestScore) {
      return { type: 'exact' };
    }
  }

  if (best && bestScore > 1 - pTrue) return best;
  return { type: 'call' };
}

function chooseBotAction(state, idx, ctx) {
  const seat = state.seats[idx];
  const temper = (seat && config.temperaments[seat.temper]) || config.temperaments.steady;
  const roll = randomFloat(ctx);
  const bid = state.bid;
  if (!bid) return openingBid(state, idx);
  const st = bidStats(state, idx);
  const pTrue = trueProbability(st, bid.face, bid.qty);
  const pExact = exactProbability(st, bid.face, bid.qty);
  if (state.rules.exactCall && pExact >= temper.exactAbove && pTrue < 0.5) return { type: 'exact' };
  if (pTrue < temper.callBelow) return { type: 'call' };
  if (roll < temper.bluff) {
    const bluff = bluffRaise(state, idx, st, ctx);
    if (bluff) return bluff;
  }
  return bestRaise(state, idx, st) || { type: 'call' };
}

// ---------- round and turn plumbing ----------

function beginTurn(state, ctx) {
  const idx = state.turn;
  const seat = state.seats[idx];
  state.turnEndsAt = 0;
  state.botActAt = 0;
  if (!seat) return;
  event(state, 'turn', { seat: idx });
  if (seat.kind === 'bot' || !seat.connected) {
    state.botActAt = state.tick + thinkDelay(ctx);
  } else {
    state.turnEndsAt = state.tick + config.turnTimeoutTicks;
  }
}

function advanceTurn(state, ctx) {
  const next = nextLiveFrom(state, state.turn);
  if (next < 0) {
    endGame(state);
    return;
  }
  state.turn = next;
  beginTurn(state, ctx);
}

function startNextRound(state, ctx, openerHint) {
  state.round += 1;
  state.phase = 'bidding';
  state.bid = null;
  state.history = [];
  state.reveal = null;
  state.ready = [];
  state.turnEndsAt = 0;
  state.botActAt = 0;
  for (let i = 0; i < state.seats.length; i++) {
    const seat = state.seats[i];
    seat.dice = seat.count > 0 ? rollDice(ctx, seat.count) : [];
  }
  let opener = Number.isInteger(openerHint) ? openerHint : 0;
  if (opener < 0 || opener >= state.seats.length) opener = 0;
  if (state.seats[opener].count <= 0) opener = nextLiveFrom(state, opener);
  if (opener < 0) {
    endGame(state);
    return;
  }
  state.turn = opener;
  event(state, 'round', { round: state.round, opener });
  beginTurn(state, ctx);
}

function recordBid(state, ctx, idx, action) {
  state.bid = { qty: action.qty, face: action.face, seat: idx };
  state.history.push({ seat: idx, qty: action.qty, face: action.face });
  event(state, 'bid', { seat: idx, qty: action.qty, face: action.face });
  advanceTurn(state, ctx);
}

// ---------- losses and endings ----------

function applyLoss(state, idx) {
  const seat = state.seats[idx];
  if (!seat || seat.count <= 0) return;
  seat.count -= 1;
  event(state, 'lose', { seat: idx, left: seat.count });
  if (seat.count === 0) {
    if (!state.outOrder.includes(idx)) {
      state.outOrder.push(idx);
      event(state, 'out', { seat: idx });
    }
  }
}

function endGame(state) {
  const live = liveSeatIndexes(state);
  state.phase = 'over';
  state.turnEndsAt = 0;
  state.botActAt = 0;
  if (live.length === 1) {
    state.winner = live[0];
    state.turn = live[0];
  } else {
    state.winner = null;
  }
  event(state, 'over', { winner: state.winner });
}

function nextOpenerFromReveal(state) {
  const r = state.reveal;
  if (!r) return state.turn;
  if (r.kind === 'exact' && r.correct) return r.caller;
  const loser = Array.isArray(r.losers) && r.losers.length ? r.losers[0] : null;
  if (loser === null) return state.turn;
  const seat = state.seats[loser];
  if (seat && seat.count > 0) return loser;
  return nextLiveFrom(state, loser);
}

function afterLosses(state) {
  const live = liveSeatIndexes(state);
  if (live.length === 0) {
    endGame(state);
    return;
  }
  if (live.length === 1) {
    endGame(state);
    return;
  }
  // Contract v2: the challenge that knocks the last human out plays as a normal
  // reveal (phase 'reveal', dice visible, `out` event emitted). The remaining
  // bots finish the game only when that reveal ends (see finishReveal), which
  // keeps the human-eliminating reveal in the final 'over' state.
  state.phase = 'reveal';
}

// All humans are out: the remaining bots finish the game inside this action.
function playBotsOut(state, ctx) {
  const opener = nextOpenerFromReveal(state);
  startNextRound(state, ctx, opener);
  let guard = 0;
  while (state.phase !== 'over' && guard < 40000) {
    guard += 1;
    const idx = state.turn;
    const seat = state.seats[idx];
    if (!seat || seat.count <= 0) break;
    const action = seat.kind === 'bot' ? chooseBotAction(state, idx, ctx) : chooseAdvisorAction(state, idx);
    applyGeneratedAction(state, ctx, idx, action);
    if (state.phase === 'reveal') {
      const nextOpener = nextOpenerFromReveal(state);
      startNextRound(state, ctx, nextOpener);
    }
  }
}

function resolveChallenge(state, ctx, callerIdx, kind) {
  const bid = state.bid;
  if (!bid) return;
  const face = bid.face;
  const qty = bid.qty;
  const count = countFace(state.seats.map((s) => s.dice), face, state.rules.onesWild);
  let correct;
  let losers;
  if (kind === 'exact') {
    correct = count === qty;
    losers = correct ? liveSeatIndexes(state).filter((i) => i !== callerIdx) : [callerIdx];
    event(state, 'exact', { seat: callerIdx });
  } else {
    correct = count >= qty;
    losers = [correct ? callerIdx : bid.seat];
    event(state, 'call', { seat: callerIdx, target: bid.seat });
  }
  const snapshot = state.seats.map((s) => (Array.isArray(s.dice) ? s.dice.slice() : []));
  state.reveal = {
    kind,
    caller: callerIdx,
    bidder: bid.seat,
    bid: { qty, face, seat: bid.seat },
    count,
    correct,
    losers: losers.slice(),
    endsAt: state.tick + config.revealTicks,
    dice: snapshot,
  };
  state.ready = [];
  state.phase = 'reveal';
  state.turnEndsAt = 0;
  state.botActAt = 0;
  // The event's own kind is 'lift'; the reveal kind rides in liftKind.
  event(state, 'lift', { liftKind: kind, count, correct, qty, face });
  for (let i = 0; i < losers.length; i++) applyLoss(state, losers[i]);
  afterLosses(state);
}

function timeoutSeat(state, ctx, idx) {
  const seat = state.seats[idx];
  if (!seat || seat.count <= 0) return;
  const bid = state.bid ? { qty: state.bid.qty, face: state.bid.face, seat: state.bid.seat } : null;
  event(state, 'timeout', { seat: idx });
  state.reveal = {
    kind: 'timeout',
    caller: idx,
    bidder: bid ? bid.seat : null,
    bid,
    count: null,
    correct: false,
    losers: [idx],
    endsAt: state.tick + config.timeoutRevealTicks,
    dice: null,
  };
  state.ready = [];
  state.phase = 'reveal';
  state.turnEndsAt = 0;
  state.botActAt = 0;
  applyLoss(state, idx);
  if (Array.isArray(seat.dice) && seat.dice.length > seat.count) seat.dice = seat.dice.slice(0, seat.count);
  afterLosses(state);
}

function applyGeneratedAction(state, ctx, idx, action) {
  if (!action || typeof action !== 'object') return;
  if (action.type === 'bid') {
    if (!legalBid(state, action.qty, action.face)) return;
    recordBid(state, ctx, idx, action);
    return;
  }
  if (action.type === 'call' || action.type === 'exact') {
    if (!state.bid) return;
    if (action.type === 'exact' && !state.rules.exactCall) return;
    resolveChallenge(state, ctx, idx, action.type);
  }
}

function finishReveal(state, ctx) {
  if (state.phase !== 'reveal') return;
  // Contract v2: when the last human is already out, the bots finish the game
  // inside this action, but the reveal kept in the resulting 'over' state (and
  // the dice it exposes in views) is the one that knocked that human out.
  if (liveHumanSeats(state).length === 0) {
    const finalReveal = state.reveal;
    playBotsOut(state, ctx);
    state.reveal = finalReveal;
    return;
  }
  const opener = nextOpenerFromReveal(state);
  startNextRound(state, ctx, opener);
}

// ---------- tick ----------

function runTick(state, ctx) {
  if (state.phase === 'over') return;
  if (state.phase === 'bidding') {
    const idx = state.turn;
    const seat = state.seats[idx];
    if (!seat) return;
    if (seat.count <= 0) {
      advanceTurn(state, ctx);
      return;
    }
    if (seat.kind === 'bot' || !seat.connected) {
      if (state.turnEndsAt) state.turnEndsAt = 0;
      if (!state.botActAt) state.botActAt = state.tick + thinkDelay(ctx);
      if (state.tick >= state.botActAt) {
        const action = seat.kind === 'bot' ? chooseBotAction(state, idx, ctx) : chooseAdvisorAction(state, idx);
        applyGeneratedAction(state, ctx, idx, action);
      }
      return;
    }
    if (state.botActAt) state.botActAt = 0;
    if (!state.turnEndsAt) state.turnEndsAt = state.tick + config.turnTimeoutTicks;
    if (state.tick >= state.turnEndsAt) timeoutSeat(state, ctx, idx);
    return;
  }
  if (state.phase === 'reveal') {
    if (state.reveal && state.tick >= state.reveal.endsAt) finishReveal(state, ctx);
  }
}

// ---------- table construction ----------

// Contract v2: a bot id must never collide with a human id. `usedIds` carries
// the human ids for this table; a colliding base id gets 'x' appended until it
// is free (deterministic, and the caller's set is not part of the state).
function makeBotSeat(i, usedIds) {
  const entry = config.botRoster[i] || config.botRoster[config.botRoster.length - 1];
  let id = 'bot-' + (i + 1);
  if (usedIds) {
    while (usedIds.has(id)) id += 'x';
    usedIds.add(id);
  }
  return {
    id,
    name: entry.name,
    kind: 'bot',
    temper: entry.temper,
    count: config.startDice,
    dice: [],
    connected: true,
    expired: false,
  };
}

function makeHumanSeat(id, index, single, connected, expired) {
  return {
    id,
    name: single ? 'You' : 'Player ' + (index + 1),
    kind: 'human',
    temper: null,
    count: config.startDice,
    dice: [],
    connected: connected !== false,
    expired: !!expired,
  };
}

// options (all optional): { bots, onesWild, exactCall, names: { [playerId]: displayName } }.
// The runtime calls setup(ctx, players); a lobby host passes options to seat named players
// and pick the table before the first round.
export function setup(ctx, players, options) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  const o = options && typeof options === 'object' ? options : {};
  let ids = Array.isArray(players)
    ? players.filter((id) => typeof id === 'string' && id.length > 0)
    : [];
  ids = ids.filter((id, i) => ids.indexOf(id) === i).slice(0, config.maxSeats);
  if (!ids.length) ids = ['player-1'];

  const single = ids.length === 1;
  const seats = [];
  const usedIds = new Set(ids);
  const names = o.names && typeof o.names === 'object' ? o.names : {};
  for (let i = 0; i < ids.length; i++) {
    const seat = makeHumanSeat(ids[i], i, single, true, false);
    const given = typeof names[ids[i]] === 'string' ? names[ids[i]].trim().slice(0, 16) : '';
    if (given) seat.name = given;
    seats.push(seat);
  }

  const target = Math.min(config.maxSeats, Math.max(config.minSeats, config.defaultSeats));
  let bots = Number.isInteger(o.bots) ? Math.max(0, o.bots) : Math.max(0, target - seats.length);
  if (seats.length + bots < config.minSeats) bots = config.minSeats - seats.length;
  bots = Math.min(bots, config.maxSeats - seats.length, config.botRoster.length);
  for (let i = 0; i < bots; i++) seats.push(makeBotSeat(i, usedIds));

  const state = {
    selfId: ids[0],
    tick: Number.isFinite(c.tick) ? c.tick : 0,
    serial: 0,
    round: 0,
    rules: { onesWild: o.onesWild !== false, exactCall: o.exactCall === true },
    seats,
    phase: 'bidding',
    turn: 0,
    bid: null,
    history: [],
    turnEndsAt: 0,
    botActAt: 0,
    reveal: null,
    ready: [],
    outOrder: [],
    winner: null,
    events: [],
  };
  startNextRound(state, c, Math.floor(randomFloat(c) * seats.length));
  return state;
}

function applyNewTable(state, ctx, action) {
  const oldHumans = state.seats.filter((s) => s.kind === 'human');
  const single = oldHumans.length === 1;
  const seats = [];
  const usedIds = new Set();
  for (let i = 0; i < oldHumans.length; i++) {
    const old = oldHumans[i];
    seats.push(makeHumanSeat(old.id, i, single, old.connected, old.expired));
    usedIds.add(old.id);
  }
  for (let i = 0; i < action.bots; i++) seats.push(makeBotSeat(i, usedIds));

  state.seats = seats;
  state.rules = { onesWild: action.onesWild !== false, exactCall: action.exactCall === true };
  if (!seats.some((s) => s.id === state.selfId)) state.selfId = seats[0].id;
  state.phase = 'bidding';
  state.round = 0;
  state.bid = null;
  state.history = [];
  state.reveal = null;
  state.ready = [];
  state.outOrder = [];
  state.winner = null;
  state.turn = 0;
  state.turnEndsAt = 0;
  state.botActAt = 0;

  event(state, 'table', {
    seats: state.seats.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      temper: s.temper,
      count: s.count,
      connected: !!s.connected,
    })),
  });
  startNextRound(state, ctx, Math.floor(randomFloat(ctx) * seats.length));
}

function applyMembership(state, action, ctx) {
  const idx = seatIndexById(state, action.player, 'human');
  if (idx < 0) return;
  const seat = state.seats[idx];
  const wasConnected = seat.connected;
  if (typeof action.connected === 'boolean') seat.connected = action.connected;
  if (typeof action.expired === 'boolean') seat.expired = action.expired;
  if (state.phase === 'bidding' && state.turn === idx && wasConnected !== seat.connected) {
    if (!seat.connected) {
      state.turnEndsAt = 0;
      state.botActAt = state.tick + thinkDelay(ctx);
    } else {
      state.botActAt = 0;
      state.turnEndsAt = state.tick + config.turnTimeoutTicks;
    }
  }
}

// ---------- public actions ----------

export function validateAction(state, playerId, action, ctx) {
  if (!state || typeof state !== 'object' || !Array.isArray(state.seats)) return false;
  if (!action || typeof action !== 'object' || Array.isArray(action)) return false;
  const type = action.type;

  if (type === 'tick' || type === 'membership') {
    if (playerId !== null) return false;
    if (type === 'tick') return true;
    if (typeof action.player !== 'string' || !action.player.length) return false;
    if (action.connected !== undefined && typeof action.connected !== 'boolean') return false;
    if (action.expired !== undefined && typeof action.expired !== 'boolean') return false;
    return action.connected !== undefined || action.expired !== undefined;
  }

  if (typeof playerId !== 'string') return false;
  const idx = seatIndexById(state, playerId, 'human');
  if (idx < 0) return false;
  const seat = state.seats[idx];

  if (type === 'newTable') {
    if (!Number.isInteger(action.bots)) return false;
    const humans = state.seats.filter((s) => s.kind === 'human').length;
    const total = humans + action.bots;
    if (total < config.minSeats || total > config.maxSeats) return false;
    if (action.bots < 0 || action.bots > config.botRoster.length) return false;
    if (state.phase !== 'over' && humans !== 1) return false;
    if (action.onesWild !== undefined && typeof action.onesWild !== 'boolean') return false;
    if (action.exactCall !== undefined && typeof action.exactCall !== 'boolean') return false;
    return true;
  }

  if (state.phase === 'bidding') {
    if (!seat || state.turn !== idx || seat.count <= 0) return false;
    if (type === 'bid') return legalBid(state, action.qty, action.face);
    if (type === 'call') return !!state.bid;
    if (type === 'exact') return !!state.bid && !!state.rules.exactCall;
    if (type === 'auto') return true;
    return false;
  }

  if (state.phase === 'reveal') return type === 'continue';
  return false;
}

export function applyAction(state, playerId, action, ctx) {
  if (!state || typeof state !== 'object' || !Array.isArray(state.seats)) return state;
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  if (!validateAction(state, playerId, action, c)) return state;

  if (Number.isFinite(c.tick)) state.tick = Math.max(state.tick || 0, c.tick);
  else if (action.type === 'tick') state.tick = (state.tick || 0) + 1;

  if (action.type === 'tick') {
    runTick(state, c);
    return state;
  }
  if (action.type === 'membership') {
    applyMembership(state, action, c);
    return state;
  }

  const idx = seatIndexById(state, playerId, 'human');
  if (action.type === 'newTable') {
    applyNewTable(state, c, action);
    return state;
  }
  if (idx < 0) return state;

  if (action.type === 'auto') {
    const move = chooseAdvisorAction(state, idx);
    applyGeneratedAction(state, c, idx, move);
    return state;
  }
  if (action.type === 'bid') {
    recordBid(state, c, idx, action);
    return state;
  }
  if (action.type === 'call' || action.type === 'exact') {
    resolveChallenge(state, c, idx, action.type);
    return state;
  }
  if (action.type === 'continue') {
    const seat = state.seats[idx];
    if (!seat) return state;
    if (!state.ready.includes(seat.id)) state.ready.push(seat.id);
    const needed = state.seats.filter((s) => s.kind === 'human' && s.connected && s.count > 0);
    let allReady = true;
    for (let i = 0; i < needed.length; i++) {
      if (!state.ready.includes(needed[i].id)) {
        allReady = false;
        break;
      }
    }
    if (allReady) finishReveal(state, c);
    return state;
  }
  return state;
}

export function isGameOver(state, ctx) {
  const over = !!state && state.phase === 'over';
  let winners = [];
  if (over && state.winner !== null) {
    const seat = state.seats[state.winner];
    if (seat && seat.kind === 'human') winners = [seat.id];
  }
  return { over, winners };
}

// ---------- view ----------

function resultFor(state, playerId) {
  if (state.phase === 'over') {
    if (state.winner !== null) {
      const seat = state.seats[state.winner];
      if (seat && seat.kind === 'human' && seat.id === playerId) return 'win';
    }
    return 'loss';
  }
  const humans = state.seats.filter((s) => s.kind === 'human');
  if (humans.length === 1 && humans[0].id === playerId && humans[0].count === 0) return 'loss';
  return null;
}

function placeFor(state, seatIdx) {
  if (seatIdx < 0) return null;
  if (state.winner === seatIdx) return 1;
  const out = state.outOrder.indexOf(seatIdx);
  if (out >= 0) return state.seats.length - out;
  return null;
}

export function viewFor(state, playerId, ctx) {
  // Contract v2: only human seats answer to a playerId; a bot id is a spectator.
  const you = seatIndexById(state, playerId, 'human');
  const expose = !!(
    state.reveal &&
    state.reveal.dice &&
    state.reveal.kind !== 'timeout' &&
    (state.phase === 'reveal' || state.phase === 'over')
  );

  const seats = state.seats.map((s, i) => {
    let dice = null;
    if (expose) {
      // The exposed round is the source of truth for every seat's dice while a
      // call/exact reveal is visible (in 'over' it can be the retained reveal
      // that knocked the last human out, not the bots' final round).
      const snap = state.reveal.dice[i];
      dice = Array.isArray(snap) ? snap.slice() : [];
    } else if (i === you) {
      dice = Array.isArray(s.dice) ? s.dice.slice() : [];
    }
    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      temper: s.temper,
      count: s.count,
      out: s.count === 0,
      connected: !!s.connected,
      dice,
    };
  });

  let reveal = null;
  if (state.reveal) {
    const r = state.reveal;
    reveal = {
      kind: r.kind,
      caller: r.caller,
      bidder: r.bidder,
      bid: r.bid ? { qty: r.bid.qty, face: r.bid.face, seat: r.bid.seat } : null,
      count: r.count,
      correct: r.correct,
      losers: Array.isArray(r.losers) ? r.losers.slice() : [],
      endsAt: r.endsAt,
    };
  }

  let advice = null;
  if (you >= 0 && state.phase === 'bidding' && state.turn === you) {
    advice = chooseAdvisorAction(state, you);
  }

  const players = {};
  for (let i = 0; i < state.seats.length; i++) {
    const s = state.seats[i];
    if (s.kind === 'human') players[s.id] = { connected: !!s.connected, x: 0, z: 0 };
  }

  return {
    selfId: playerId,
    you,
    phase: state.phase,
    round: state.round,
    tick: state.tick,
    result: resultFor(state, playerId),
    rules: {
      onesWild: !!state.rules.onesWild,
      exactCall: !!state.rules.exactCall,
      startDice: config.startDice,
      turnTimeoutTicks: config.turnTimeoutTicks,
      revealTicks: config.revealTicks,
      tickRate: meta.tickRate,
    },
    seats,
    turn: state.turn,
    bid: state.bid ? { qty: state.bid.qty, face: state.bid.face, seat: state.bid.seat } : null,
    history: state.history.map((h) => ({ seat: h.seat, qty: h.qty, face: h.face })),
    turnEndsAt: state.turnEndsAt,
    reveal,
    totalDice: totalDice(state),
    outOrder: state.outOrder.slice(),
    winner: state.winner,
    place: placeFor(state, you),
    advice,
    players,
    events: state.events.map((e) => ({ ...e })),
  };
}

// ---------- test helpers ----------

export function referenceRoute(playerIndex) {
  return [
    { fromTick: 1, toTick: 10000, action: { type: 'auto' } },
    { fromTick: 1, toTick: 10000, action: { type: 'continue' } },
  ];
}

export function summarize(state) {
  return {
    phase: state.phase,
    round: state.round,
    counts: state.seats.map((s) => s.count),
    bid: state.bid ? { qty: state.bid.qty, face: state.bid.face, seat: state.bid.seat } : null,
    turn: state.turn,
    winner: state.winner,
    outOrder: state.outOrder.slice(),
    result: resultFor(state, state.selfId),
  };
}
