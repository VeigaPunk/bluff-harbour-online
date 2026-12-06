// Bluff Harbour — table stakes check (Node, no dependencies; dev only).
// Table stakes are opt-in: the default table must carry no stakes and play exactly as before; Greenhorn and Veteran
// tables must keep every rule invariant; the measured strength order must hold on fixed seeds.
//   node design/tests/stakes.mjs
import * as L from '../../logic.js';

let failed = 0, passed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log('FAIL ' + what); } };
function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const table = (seed, seats, stakes, extra = {}) => {
  const ctx = { tick: 0, now: 0, random: mulberry(seed) };
  let s = L.setup(ctx, ['you']);
  const a = { type: 'newTable', bots: seats - 1, onesWild: true, exactCall: false, ...extra };
  if (stakes !== undefined) a.stakes = stakes;
  s = L.applyAction(s, 'you', a, ctx);
  return { ctx, s };
};

// ---- the action and the state shape
{
  const ctx = { tick: 0, now: 0, random: mulberry(1) };
  const s = L.setup(ctx, ['you']);
  for (const k of ['greenhorn', 'harbour', 'veteran']) check(L.validateAction(s, 'you', { type: 'newTable', bots: 3, stakes: k }, ctx), `stakes ${k} accepted`);
  for (const k of ['bogus', '__proto__', 'toString', 'constructor', 3, null, '']) check(!L.validateAction(s, 'you', { type: 'newTable', bots: 3, stakes: k }, ctx), `stakes ${JSON.stringify(k)} refused`);
  check(JSON.stringify(Object.keys(s.rules)) === '["onesWild","exactCall"]', 'setup without stakes: rules hold only onesWild and exactCall');
  for (const k of [undefined, 'harbour']) {
    const { s: t } = table(5, 4, k);
    check(JSON.stringify(Object.keys(t.rules)) === '["onesWild","exactCall"]', `newTable stakes=${k}: no stakes key in state`);
    check(L.viewFor(t, 'you', {}).rules.stakes === 'harbour', `newTable stakes=${k}: view says harbour`);
  }
  for (const k of ['greenhorn', 'veteran']) {
    const { s: t } = table(5, 4, k);
    check(t.rules.stakes === k && L.viewFor(t, 'you', {}).rules.stakes === k, `newTable stakes=${k}: state and view carry it`);
  }
  check(L.setup({ tick: 0, now: 0, random: mulberry(2) }, ['a'], { stakes: 'veteran' }).rules.stakes === 'veteran', 'setup option stakes');
  check(!('stakes' in L.setup({ tick: 0, now: 0, random: mulberry(2) }, ['a'], { stakes: 'nope' }).rules), 'setup ignores an unknown stakes option');
}

// ---- invariants at every stakes, 2-6 seats, advisor / idle / always-call humans
let slowest = 0, games = 0;
for (const stakes of ['greenhorn', 'veteran']) {
  for (let gi = 0; gi < 150; gi++) {
    const seats = 2 + (gi % 5), pol = gi % 3;
    const { ctx, s: s0 } = table(500 + gi, seats, stakes, { onesWild: gi % 2 === 0, exactCall: gi % 4 === 1 });
    let s = s0, guard = 0, ok = true, why = '';
    const total = st => st.seats.reduce((a, x) => a + x.count, 0);
    while (!L.isGameOver(s, ctx).over && guard++ < 30000) {
      const before = { total: total(s), hist: s.history.length, round: s.round };
      ctx.tick = s.tick + 1; ctx.now = ctx.tick * 100;
      const t0 = performance.now();
      s = L.applyAction(s, null, { type: 'tick' }, ctx);
      const v = L.viewFor(s, 'you', ctx);
      if (v.phase === 'bidding' && v.turn === v.you && pol !== 1) s = L.applyAction(s, 'you', pol === 2 && v.bid ? { type: 'call' } : { type: 'auto' }, ctx);
      else if (v.phase === 'reveal' && pol !== 1) s = L.applyAction(s, 'you', { type: 'continue' }, ctx);
      slowest = Math.max(slowest, performance.now() - t0);
      if (total(s) > before.total) { ok = false; why ||= 'dice increased'; }
      if (s.round === before.round && s.history.length > before.hist) {
        for (let i = Math.max(1, before.hist); i < s.history.length; i++) if (!L.isRaise(s.history[i], s.history[i - 1], s.rules.onesWild)) { ok = false; why ||= 'bid fell'; }
      }
      if (s.phase === 'bidding' && s.seats[s.turn]?.count === 0) { ok = false; why ||= 'turn on an out seat'; }
    }
    const live = s.seats.filter(x => x.count > 0).length;
    if (!L.isGameOver(s, ctx).over) { ok = false; why ||= 'did not end'; }
    if (s.phase === 'over' && s.winner != null && live !== 1) { ok = false; why ||= `${live} seats hold dice at the end`; }
    check(ok, `${stakes} game ${gi} (${seats} seats): ${why}`);
    games++;
  }
}
check(slowest < 50, `slowest runtime call ${slowest.toFixed(2)} ms under 50 ms`);

// ---- strength order on fixed seeds: the advisor on the human seat, 4 seats, ones wild
const share = {};
for (const stakes of ['greenhorn', 'harbour', 'veteran']) {
  let wins = 0;
  for (let gi = 0; gi < 1000; gi++) {
    const { ctx, s: s0 } = table(1000 + gi, 4, stakes);
    let s = s0, guard = 0;
    while (!L.isGameOver(s, ctx).over && guard++ < 30000) {
      ctx.tick = s.tick + 1; ctx.now = ctx.tick * 100;
      s = L.applyAction(s, null, { type: 'tick' }, ctx);
      const v = L.viewFor(s, 'you', ctx);
      if (v.phase === 'bidding' && v.turn === v.you) s = L.applyAction(s, 'you', { type: 'auto' }, ctx);
      else if (v.phase === 'reveal') s = L.applyAction(s, 'you', { type: 'continue' }, ctx);
    }
    if (L.isGameOver(s, ctx).winners.includes('you')) wins++;
  }
  share[stakes] = wins / 10;
}
console.log(`advisor wins at 4 seats (1000 seeded tables each): greenhorn ${share.greenhorn}% · harbour ${share.harbour}% · veteran ${share.veteran}%`);
check(share.greenhorn > share.harbour + 15, 'greenhorn is clearly easier than harbour');
check(share.veteran < share.harbour - 4, 'veteran is harder than harbour');
console.log(`${games} stakes games checked; ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
