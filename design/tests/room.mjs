// Room protocol test: a host and several guests over in-memory channels, driven by the real logic.js.
// Run: node design/tests/room.mjs  (exit 0 = pass)
import * as L from '../../logic.js';
import { createHost, createGuest, channelPair, LIMITS, PROTOCOL, TICK_MS, MAX_HUMANS, sanitizeView } from '../../src/room.js';

let failures = 0, passes = 0;
function check(cond, label) {
  if (cond) passes++;
  else { failures++; console.log('FAIL ' + label); }
}
function section(name) { console.log('-- ' + name); }

function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// A world: one fake clock, one delivery queue, one host.
function world({ seed = 1, settings = { bots: 1, onesWild: true, exactCall: false }, hostName = 'Skipper' } = {}) {
  let T = 1000;
  const q = [];
  const deliver = fn => q.push(fn);
  const flush = () => { let n = 0; while (q.length && n++ < 1e6) q.shift()(); };
  const now = () => T;
  const host = createHost({ L, hostName, settings, now, random: mulberry(seed) });
  const guests = [];
  const w = {
    host, guests, now, flush,
    get T() { return T; },
    stall(ms) { T += ms; },
    // Advances the clock in host-pump steps; guests pulse too.
    advance(ms, step = TICK_MS, each) {
      for (let t = 0; t < ms; t += step) {
        T += step; host.pump(); for (const g of guests) if (!g.gone) g.guest.pulse(); flush();
        if (each && each() === false) break;
      }
    },
    // Lets the rate-limit bucket refill (150 ms, about two ticks) and brings the table up to date.
    settle() { T += 150; host.pump(); flush(); },
    join(name, resume) {
      const [hs, gs] = channelPair(deliver);
      const log = []; // every message the host sent this guest, with the hidden dice at send time
      const tapped = {
        send(text) { const s = host.state; log.push({ text, dice: s ? s.seats.map(x => x.dice.slice()) : null, phase: s ? s.phase : null }); hs.send(text); },
        close() { hs.close(); },
      };
      const port = host.attach(tapped);
      hs.onText = t => port.receive(t); hs.onClose = () => port.drop();
      const guest = createGuest({ channel: gs, name, resume, now });
      gs.onText = t => guest.receive(t); gs.onClose = () => guest.dropped();
      guest.start(); flush();
      const g = { guest, log, gs, raw: text => { gs.send(text); flush(); }, gone: false, close() { this.gone = true; gs.close(); flush(); } };
      guests.push(g);
      return g;
    },
  };
  return w;
}

const snap = s => JSON.stringify(s);
const seatOf = (host, id) => host.state.seats.findIndex(s => s.kind === 'human' && s.id === id);
const actMsg = (a, extra = {}) => JSON.stringify(Object.assign({ v: PROTOCOL, t: 'act', a }, extra));

// Every message sent while the table was in bidding: `dice` keys only at the recipient's seat, and no other
// seat's hidden dice sequence anywhere in the raw text.
function leakScan(g, label) {
  let scanned = 0, leaks = 0;
  for (const { text, dice, phase } of g.log) {
    if (phase !== 'bidding' || !dice) continue;
    scanned++;
    const m = JSON.parse(text);
    const you = m.t === 'view' ? m.view.you : -1;
    const walk = (x, path) => {
      if (Array.isArray(x)) x.forEach((y, i) => walk(y, path + '[' + i + ']'));
      else if (x && typeof x === 'object') for (const k of Object.keys(x)) {
        if (k === 'dice' && x[k] !== null && path !== '.view.seats[' + you + ']') { leaks++; if (leaks < 4) console.log(`  leak ${label}: ${path}.dice`); }
        walk(x[k], path + '.' + k);
      }
    };
    walk(m, '');
    dice.forEach((d, j) => {
      if (j === you || d.length < 3) return;
      if (text.includes(JSON.stringify(d))) { leaks++; if (leaks < 4) console.log(`  leak ${label}: seat ${j} dice ${JSON.stringify(d)} in ${m.t}`); }
    });
  }
  return { scanned, leaks };
}

// Plays every human seat with the advisor (`auto`) and presses continue on reveals, until `stop()` or game over.
function playOut(w, { stop = () => false, skip = new Set(), maxMs = 4000000 } = {}) {
  const { host } = w;
  w.advance(maxMs, TICK_MS, () => {
    const s = host.state;
    if (!s || s.phase === 'over' || stop()) return false;
    if (s.phase === 'bidding') {
      const seat = s.seats[s.turn];
      if (seat.kind === 'human' && seat.connected && !skip.has(seat.id)) {
        if (seat.id === host.id) host.act({ type: 'auto' });
        else { const g = w.guests.find(x => !x.gone && x.guest.id === seat.id); if (g) { g.guest.act({ type: 'auto' }); w.flush(); } }
      }
    } else if (s.phase === 'reveal') {
      for (const x of s.seats) {
        if (x.kind !== 'human' || !x.connected || skip.has(x.id)) continue;
        if (x.id === host.id) host.act({ type: 'continue' });
        else { const g = w.guests.find(y => !y.gone && y.guest.id === x.id); if (g) g.guest.act({ type: 'continue' }); }
      }
      w.flush();
    }
    return true;
  });
}

// ---------------------------------------------------------------- 1. full game, 3 humans + 1 bot, no leaks
section('full game: 3 humans + 1 bot');
{
  const w = world({ seed: 11, settings: { bots: 1, onesWild: true, exactCall: false } });
  const a = w.join('Anne'), b = w.join('Bram');
  check(a.guest.status === 'lobby' && b.guest.status === 'lobby', 'guests reach the lobby');
  check(a.guest.lobby.players.length === 3 && a.guest.lobby.players.filter(p => p.you).length === 1, 'lobby lists 3 players with one "you"');
  check(w.host.deal(), 'host deals');
  w.flush();
  const s0 = w.host.state;
  check(s0.seats.length === 4 && s0.seats.filter(s => s.kind === 'human').length === 3, 'table is 3 humans + 1 bot');
  check(a.guest.status === 'table' && a.guest.view && a.guest.view.you === seatOf(w.host, a.guest.id), 'guest A sees its own seat');
  playOut(w);
  check(w.host.state.phase === 'over', 'game reaches over (phase ' + w.host.state.phase + ', tick ' + w.host.state.tick + ')');
  w.advance(300); // final views
  check(a.guest.view.phase === 'over' && b.guest.view.phase === 'over', 'guests see the game over');
  const la = leakScan(a, 'A'), lb = leakScan(b, 'B');
  check(la.scanned > 50 && lb.scanned > 50, `raw messages scanned during bidding (A ${la.scanned}, B ${lb.scanned})`);
  check(la.leaks === 0 && lb.leaks === 0, `no hidden dice in raw guest messages (A ${la.leaks}, B ${lb.leaks})`);
  const sawReveal = a.log.some(x => { const m = JSON.parse(x.text); return m.t === 'view' && m.view.phase === 'reveal' && m.view.reveal.kind !== 'timeout' && m.view.seats.every(s => Array.isArray(s.dice)); });
  check(sawReveal, 'reveals do show every seat\'s dice');
  const secretsCrossed = a.log.some(x => x.text.includes(b.guest.secret)) || b.log.some(x => x.text.includes(a.guest.secret));
  check(!secretsCrossed, 'a guest never receives another guest\'s reconnect secret');
}

// ---------------------------------------------------------------- 2. refusals leave the state unchanged
section('refusals');
{
  const w = world({ seed: 5, settings: { bots: 1, onesWild: true, exactCall: false } });
  const a = w.join('Anne'), b = w.join('Bram');
  w.host.deal(); w.flush();
  // Reach a bidding turn that belongs to the host, with a standing bid.
  w.advance(200000, TICK_MS, () => {
    const s = w.host.state;
    if (s.phase === 'bidding' && s.turn === seatOf(w.host, w.host.id) && s.bid) return false;
    if (s.phase === 'bidding') {
      const seat = s.seats[s.turn];
      if (seat.id === w.host.id) w.host.act({ type: 'auto' });
      else { const g = w.guests.find(x => x.guest.id === seat.id); if (g) { g.guest.act({ type: 'auto' }); w.flush(); } }
    } else if (s.phase === 'reveal') { w.host.act({ type: 'continue' }); a.guest.act({ type: 'continue' }); b.guest.act({ type: 'continue' }); w.flush(); }
    return true;
  });
  const s = w.host.state;
  check(s.phase === 'bidding' && s.turn === seatOf(w.host, w.host.id) && !!s.bid, 'reached the host\'s turn with a standing bid');
  const tries = [
    ['out-of-turn bid', actMsg({ type: 'bid', qty: s.bid.qty + 1, face: s.bid.face })],
    ['out-of-turn call', actMsg({ type: 'call' })],
    ['action for another seat', actMsg({ type: 'call', player: w.host.id, playerId: w.host.id }, { player: w.host.id, playerId: w.host.id, id: w.host.id })],
    ['forbidden tick', actMsg({ type: 'tick' })],
    ['forbidden membership', actMsg({ type: 'membership', player: w.host.id, connected: false })],
    ['forbidden newTable', actMsg({ type: 'newTable', bots: 1 })],
    ['unknown action', actMsg({ type: 'setState' })],
    ['unknown message type', JSON.stringify({ v: PROTOCOL, t: 'state', state: {} })],
    ['oversized', actMsg({ type: 'call', pad: 'x'.repeat(LIMITS.guestBytes) })],
    ['malformed json', '{"v":1,"t":"act",'],
    ['array', '[1,2,3]'],
    ['null', 'null'],
    ['number', '42'],
    ['no type', JSON.stringify({ v: PROTOCOL })],
    ['action not an object', JSON.stringify({ v: PROTOCOL, t: 'act', a: 'call' })],
  ];
  for (const [label, text] of tries) {
    w.settle();
    const before = snap(w.host.state);
    a.raw(text);
    check(snap(w.host.state) === before, 'refused and unchanged: ' + label);
  }
  check(a.guest.status !== 'refused', 'junk does not get the guest thrown out by itself');
  // Illegal bids on a guest's own turn.
  w.host.act({ type: 'auto' }); w.flush();
  let guard = 0;
  w.advance(200000, TICK_MS, () => {
    const st = w.host.state;
    if (st.phase === 'bidding' && st.turn === seatOf(w.host, a.guest.id) && st.bid) return false;
    if (st.phase === 'bidding') {
      const seat = st.seats[st.turn];
      if (seat.id === w.host.id) w.host.act({ type: 'auto' });
      else if (seat.id === b.guest.id) { b.guest.act({ type: 'auto' }); w.flush(); }
    } else if (st.phase === 'reveal') { w.host.act({ type: 'continue' }); a.guest.act({ type: 'continue' }); b.guest.act({ type: 'continue' }); w.flush(); }
    return ++guard < 100000;
  });
  const st = w.host.state, mine = seatOf(w.host, a.guest.id);
  check(st.phase === 'bidding' && st.turn === mine && !!st.bid, 'reached guest A\'s turn with a standing bid');
  for (const [label, a2] of [
    ['same bid', { type: 'bid', qty: st.bid.qty, face: st.bid.face }],
    ['lower quantity', { type: 'bid', qty: Math.max(1, st.bid.qty - 1), face: st.bid.face }],
    ['quantity 0', { type: 'bid', qty: 0, face: 3 }],
    ['face 7', { type: 'bid', qty: st.bid.qty + 1, face: 7 }],
    ['fractional', { type: 'bid', qty: st.bid.qty + 0.5, face: 3 }],
    ['string qty', { type: 'bid', qty: String(st.bid.qty + 1), face: 3 }],
    ['above table', { type: 'bid', qty: st.seats.reduce((n, x) => n + x.count, 0) + 1, face: 6 }],
    ['exact with exact call off', { type: 'exact' }],
    ['continue in bidding', { type: 'continue' }],
  ]) {
    w.settle();
    const before = snap(w.host.state);
    a.raw(actMsg(a2));
    check(snap(w.host.state) === before, 'refused and unchanged: illegal ' + label);
  }
  // A spoofed id on your own turn is ignored: the bid is recorded for the bound seat.
  const legal = { type: 'bid', qty: st.bid.qty + 1, face: st.bid.face, player: w.host.id, playerId: w.host.id, seat: 0 };
  w.settle();
  a.raw(actMsg(legal, { player: w.host.id, playerId: w.host.id, from: w.host.id }));
  check(w.host.state.bid && w.host.state.bid.seat === mine && w.host.state.bid.qty === legal.qty, 'spoofed id ignored: bid lands on the sender\'s own seat');
  check(w.host.stats.refused >= 15, 'host counted refusals (' + w.host.stats.refused + ')');
  // Version mismatch is refused politely.
  let late = null;
  const port = w.host.attach({ send: t => { late = JSON.parse(t); }, close() {} });
  port.receive(JSON.stringify({ v: 99, t: 'hello', name: 'Future' }));
  check(late && late.t === 'refuse' && late.reason === 'version', 'protocol version mismatch refused');
  // Flood: the rate limit ignores the excess.
  const before = w.host.stats.dropped;
  for (let i = 0; i < 100; i++) a.gs.send(JSON.stringify({ v: PROTOCOL, t: 'ping' }));
  w.flush();
  check(w.host.stats.dropped - before >= 70, 'rate limit drops a burst of 100 messages (' + (w.host.stats.dropped - before) + ' dropped)');
}

// ---------------------------------------------------------------- 3. disconnect, reconnect, wrong secret
section('disconnect and reconnect');
{
  const w = world({ seed: 21, settings: { bots: 1, onesWild: true, exactCall: false } });
  const a = w.join('Anne'), b = w.join('Bram');
  w.host.deal(); w.flush();
  const id = b.guest.id, secret = b.guest.secret, seat = seatOf(w.host, id);
  b.close();
  check(w.host.state.seats[seat].connected === false, 'dropped guest\'s seat is marked disconnected');
  check(a.guest.view.seats[seat].connected === false, 'other guests see the seat disconnected');
  check(w.host.lobby().players.some(p => p.name === 'Bram' && !p.connected), 'lobby list shows the seat away');
  // The game goes on: the advisor plays the empty seat. Watch for a bid from that seat.
  const round0 = w.host.state.round;
  let botPlayedSeat = false;
  playOut(w, { stop: () => { const h = w.host.state.history; botPlayedSeat ||= h.some(x => x.seat === seat); return botPlayedSeat || w.host.state.round > round0 + 3; } });
  check(botPlayedSeat || w.host.state.seats[seat].count === 0 || w.host.state.phase === 'over', 'the disconnected seat plays on by itself');
  check(w.host.state.round >= round0, 'game continues');
  // Wrong secret: a new person, not the seat.
  const wrong = w.join('Bram', 'f'.repeat(36));
  check(wrong.guest.id !== id, 'wrong secret gets a new id');
  w.advance(200);
  check(wrong.guest.view && wrong.guest.view.you === -1, 'wrong secret joins as a spectator');
  check(w.host.state.seats[seat].connected === false, 'wrong secret does not reconnect the seat');
  // Right secret: the same seat comes back.
  const back = w.join('Bram', secret);
  w.advance(200);
  check(back.guest.id === id, 'saved secret restores the same id');
  check(w.host.state.seats[seat].connected === true, 'seat connected again');
  check(back.guest.view && back.guest.view.you === seat, 'restored guest sees its own seat');
  // A second tab with the same secret takes over; the first is told it was replaced.
  const again = w.join('Bram', secret);
  check(back.guest.status === 'refused' && back.guest.reason === 'replaced', 'older connection replaced');
  check(again.guest.id === id && w.host.state.seats[seat].connected === true, 'newest connection holds the seat');
}

// ---------------------------------------------------------------- 4. spectators, the 7th human, next deal
section('spectators, capacity, next deal');
{
  const w = world({ seed: 31, settings: { bots: 2, onesWild: true, exactCall: false } });
  const a = w.join('Anne');
  w.host.deal(); w.flush();
  const late = w.join('Late');
  w.advance(200);
  check(late.guest.status === 'table' && late.guest.view.you === -1, 'join during play is a spectator');
  check(late.guest.view.seats.every(s => s.dice === null) || late.guest.view.phase !== 'bidding', 'spectator sees no dice during bidding');
  const before = snap(w.host.state);
  late.guest.act({ type: 'auto' }); w.flush();
  check(snap(w.host.state) === before, 'spectator actions are refused');
  playOut(w);
  check(w.host.state.phase === 'over', 'first table over');
  check(w.host.deal(), 'host deals again');
  w.advance(200);
  check(late.guest.view.you >= 0 && w.host.state.seats[late.guest.view.you].id === late.guest.id, 'spectator is seated on the next deal');
  check(w.host.state.seats.length === 5, 'next deal: 3 humans + 2 bots');
  // Fill to six humans, then a seventh is refused. (The table is in play; the extra ones spectate.)
  const more = [w.join('C'), w.join('D'), w.join('E')];
  check(more.every(g => g.guest.status === 'table'), 'up to six humans get in');
  const seventh = w.join('Seventh');
  check(seventh.guest.status === 'refused' && seventh.guest.reason === 'full', '7th human refused: full');
  check(w.host.lobby().players.length === MAX_HUMANS, 'lobby holds six');
  void a;
}

// ---------------------------------------------------------------- 5. names and settings
section('names and settings');
{
  const evil = '  <img src=x onerror=alert(1)>  ';
  const want = evil.trim().slice(0, 16);
  const w = world({ seed: 41, settings: { bots: 2, onesWild: false, exactCall: true }, hostName: '   Captain & "Co"   ' });
  const a = w.join(evil);
  check(w.host.lobby().players.some(p => p.name === want), 'lobby keeps the trimmed name as plain text: ' + JSON.stringify(want));
  check(a.guest.lobby.players.some(p => p.you && p.name === want), 'guest sees its own name unescaped');
  w.host.deal(); w.flush(); w.advance(200);
  const s = w.host.state;
  check(s.seats.find(x => x.id === a.guest.id).name === want, 'seat name in the state is the plain text');
  check(a.guest.view.seats.some(x => x.name === want) && !JSON.stringify(a.guest.view).includes('&lt;'), 'seat name in the guest view is the plain text, not escaped');
  check(s.seats[0].name === 'Captain & "Co"', 'host name trimmed');
  check(s.rules.onesWild === false && s.rules.exactCall === true, 'rule flags honoured');
  check(s.seats.length === 4 && s.seats.filter(x => x.kind === 'bot').length === 2, 'computer players honoured');
  check(a.guest.lobby.settings.bots === 2 && a.guest.lobby.settings.exactCall === true, 'guest sees the host settings');
  // Guests cannot change settings: there is no message for it; a settings message is ignored.
  const before = snap(w.host.settings);
  a.raw(JSON.stringify({ v: PROTOCOL, t: 'settings', settings: { bots: 5 } }));
  check(snap(w.host.settings) === before, 'guest cannot change the settings');
  // Six humans and five wanted bots: the table is capped at six seats.
  const w6 = world({ seed: 42, settings: { bots: 5, onesWild: true, exactCall: false } });
  for (const n of ['B', 'C', 'D', 'E', 'F']) w6.join(n);
  w6.host.deal(); w6.flush();
  check(w6.host.state.seats.length === 6 && w6.host.state.seats.every(x => x.kind === 'human'), 'six humans: no bots fit');
  const w1 = world({ seed: 43, settings: { bots: 0, onesWild: true, exactCall: false } });
  w1.host.deal();
  check(w1.host.state.seats.length === 2, 'host alone with 0 bots still gets one opponent');
  // A hostile host view is cleaned before the client sees it.
  const v = sanitizeView({ phase: 'bidding', you: 0, seats: [{ id: 'a', name: '<b>x</b>', kind: 'human', count: 5, dice: [1, 2, '<x>', 9, 3] }, { id: 'b', name: 7, kind: 'evil', count: '5', dice: null }], bid: { qty: '3', face: 2 }, events: [{ id: 1, kind: 'bid', qty: '<img>', face: '__proto__', seat: 0 }], rules: {} });
  check(v && v.seats[0].name === '<b>x</b>' && v.seats[0].dice.join() === '1,2,3' && v.seats[1].kind === 'bot' && v.seats[1].name === '?' && v.bid === null && v.events[0].qty === undefined && v.events[0].face === undefined, 'guest sanitises hostile host views');
}

// ---------------------------------------------------------------- 6. ticks from elapsed time
section('ticks from elapsed time');
{
  const w = world({ seed: 51, settings: { bots: 3, onesWild: true, exactCall: false } });
  w.join('Anne');
  w.host.deal(); w.flush();
  w.advance(1000);
  check(w.host.state.tick === 10, 'one second = 10 ticks (' + w.host.state.tick + ')');
  w.stall(4000); // the host tab was throttled: no pump for 4 s
  w.host.pump(); w.flush();
  check(w.host.state.tick === 50, 'after a 4 s stall one pump catches up to tick 50 (' + w.host.state.tick + ')');
  w.stall(120000); // a 2-minute stall is caught up in bounded steps
  const t0 = w.host.state.tick;
  const n1 = w.host.pump();
  check(n1 === LIMITS.maxCatchUp, 'first pump after a long stall applies at most ' + LIMITS.maxCatchUp + ' ticks (' + n1 + ')');
  let pumps = 1;
  while (w.host.state.phase !== 'over' && w.host.state.tick < t0 + 1200 && pumps < 10) { w.host.pump(); pumps++; }
  check(w.host.state.phase === 'over' || w.host.state.tick === t0 + 1200, 'long stall fully caught up within ' + pumps + ' pumps (tick ' + w.host.state.tick + ', phase ' + w.host.state.phase + ')');
  // A guest that hears nothing for longer than the silence limit sees the host gone; a host drops a silent guest.
  const w2 = world({ seed: 52 });
  const g = w2.join('Anne');
  w2.host.deal(); w2.flush();
  w2.stall(LIMITS.silenceMs + 1);
  g.guest.pulse(); w2.flush();
  check(g.guest.status === 'closed' && g.guest.reason === 'host-left', 'silent host: guest shows the host left');
  w2.host.pump(); w2.flush();
  check(w2.host.state.seats[seatOf(w2.host, g.guest.id)].connected === false, 'silent guest: host marks the seat away');
  // The host closing ends the table for guests.
  const w3 = world({ seed: 53 });
  const g3 = w3.join('Anne');
  w3.host.close(); w3.flush();
  check(g3.guest.status === 'closed' && g3.guest.reason === 'host-left', 'host close: guest sees the table closed');
}

console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
