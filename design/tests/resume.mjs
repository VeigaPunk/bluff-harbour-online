// Bluff Harbour — leaving and resuming a solo table (dev only; the game never loads this file).
// 1. Rules (Node): a table put through JSON at every step, as the client saves it, plays on exactly like one that was
//    never saved: the state holds nothing JSON loses.
// 2. Interface (headless Chromium): the table menu holds a solo table, How to Play opens over it, leaving keeps the
//    table, the title resumes the very same one after a reload, a broken or foreign save is ignored, a finished table
//    is not offered again, and back() (the Android app's Back button) steps through every screen.
//
//   python3 -m http.server 4301 --bind 127.0.0.1 &        (from the game folder)
//   node design/tests/resume.mjs [--url U] [--rules]      (--rules: part 1 only, no browser)
// Needs the `playwright` package (global npm install is found) and a Chromium (CHROMIUM or /usr/bin/chromium).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import * as L from '../../logic.js';

const i = process.argv.indexOf('--url'), URL_ = i < 0 ? 'http://127.0.0.1:4301/' : process.argv[i + 1];
let failed = 0, passed = 0;
const check = (ok, what) => { if (ok) passed++; else { failed++; console.log('FAIL ' + what); } };
function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- 1. the rules through JSON ----------
function play(seed, bots, stakes, exactCall, saved) {
  const ctx = { tick: 0, now: 0, random: mulberry(seed) };
  let s = L.applyAction(L.setup(ctx, ['you']), 'you', { type: 'newTable', bots, onesWild: seed % 2 === 0, exactCall, stakes }, ctx);
  const seen = [];
  for (let n = 0; n < 20000 && s.phase !== 'over'; n++) {
    if (saved) s = JSON.parse(JSON.stringify(s));
    ctx.tick = (s.tick || 0) + 1; ctx.now = ctx.tick * 100;
    s = L.applyAction(s, null, { type: 'tick' }, ctx);
    for (const type of ['auto', 'continue']) if (L.validateAction(s, 'you', { type }, ctx)) s = L.applyAction(s, 'you', { type }, ctx);
    if (n % 25 === 0) seen.push(JSON.stringify(L.viewFor(s, 'you', ctx)));
  }
  return { over: s.phase === 'over', trace: seen.join('\n') + JSON.stringify(s) };
}
let games = 0;
for (let seed = 1; seed <= 30; seed++) {
  const bots = 1 + (seed % 5), stakes = ['greenhorn', 'harbour', 'veteran'][seed % 3], exact = seed % 4 === 0;
  const a = play(seed, bots, stakes, exact, false), b = play(seed, bots, stakes, exact, true);
  check(a.over && b.over, `seed ${seed}: the table ends`);
  check(a.trace === b.trace, `seed ${seed}: a saved table plays on like an unsaved one`);
  games++;
}
console.log(`${games} tables played twice, once through JSON at every tick`);

// ---------- 2. the interface ----------
if (!process.argv.includes('--rules')) await inBrowser();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

async function inBrowser() {
  const require = createRequire(import.meta.url);
  const roots = [process.cwd()];
  try { roots.push(execSync('npm root -g', { encoding: 'utf8' }).trim()); } catch { /* no npm */ }
  let pw = null;
  for (const r of roots) { try { pw = require(require.resolve('playwright', { paths: [r] })); break; } catch { /* next */ } }
  if (!pw) throw new Error('the playwright package was not found (install it with npm -g)');
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' });
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const load = async () => { await page.goto(URL_); await page.waitForFunction(() => window.__omGame && !document.getElementById('start').disabled); };
  const S = () => page.evaluate(() => { const s = window.__omGame.getState(); return { screen: s.screen, v: s.view }; });
  const shown = sel => page.evaluate(q => document.querySelector(q).offsetParent !== null, sel);
  const back = () => page.evaluate(() => window.__omGame.back());
  const text = sel => page.textContent(sel);
  const KEY = 'arcade.bluff-harbour.table';

  await load();
  check(!await shown('#resume') && await text('#start') === 'Play', 'a first visit offers only Play');
  check(await back() === false, 'Back on the title is not taken');
  for (const [open, screen] of [['#btn-how', 'howto'], ['#btn-setup', 'setup']]) {
    await page.click(open); check((await S()).screen === screen, `${screen} opens`);
    check(await back() === true && (await S()).screen === 'title', `Back leaves ${screen} for the title`);
  }
  await page.click('#start');
  check(await shown('#intro') && await back() === true && !await shown('#intro'), 'Back closes the first-table card');
  // Play until a bid of mine is on record, then open the menu on my own turn.
  const until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 50 });
  await until(() => { const v = window.__omGame.getState().view; if (v.phase === 'reveal') document.getElementById('btn-continue').click(); return v.phase === 'bidding' && v.turn === v.you && v.round >= 2 || (v.turn === v.you && v.phase === 'bidding' && window.__omGame.sendAction({ type: 'auto' }), false); });
  await page.click('#btn-menu');
  check(await shown('#tablemenu'), 'the round panel opens the table menu');
  const held = await S(); await page.waitForTimeout(1200);
  check((await S()).v.tick === held.v.tick, 'a solo table waits under the menu');
  await page.keyboard.press('l'); await page.keyboard.press('Enter'); await page.waitForTimeout(50);
  check((await S()).v.phase === 'bidding', 'keys do not reach the table under the menu');
  check(!await shown('#tablemenu'), 'Enter on Back to the table closes the menu');
  await back(); await page.click('#tm-how');
  check(await shown('#howto') && (await S()).screen === 'table', 'How to Play opens over the table');
  check(await back() && await shown('#tablemenu'), 'Back returns from it to the menu');
  check(await back() && !await shown('#tablemenu'), 'Back closes the menu');
  await until(t => window.__omGame.getState().view.tick > t, held.v.tick);
  await page.click('.mp-open');
  check(await back() && !await shown('.mp-panel') && !await shown('#tablemenu'), 'Back closes the playlist first');

  const mine = v => JSON.stringify([v.round, v.bid, v.history, v.turn, v.seats, v.rules]);
  await until(() => { const v = window.__omGame.getState().view; return v.phase === 'bidding' && v.turn === v.you; });
  await back(); const left = (await S()).v, count = await page.evaluate(k => JSON.parse(localStorage.getItem(k)).decisions.length, KEY);
  await page.click('#tm-leave');
  check((await S()).screen === 'title' && await text('#resume') === `Resume round ${left.round}` && await text('#start') === 'New table', 'leaving keeps the table on the title');
  await load();
  check(await shown('#resume'), 'and so does a reload');
  await page.click('#resume');
  const again = (await S()).v;
  check(mine(again) === mine(left), 'the resumed table is the one that was left');
  const saved = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
  check(saved.decisions.length === count, `your moves are not counted twice (${saved.decisions.length}, was ${count})`);
  check(!JSON.stringify(again.seats.filter((_, n) => n !== again.you).map(s => s.dice)).match(/\d/), 'the resumed view still hides the other cups');

  for (const [what, bad] of [['garbage', '{"v":1,"state":{"tick":1},"tally":{},"decisions":[]}'], ['another version', JSON.stringify({ ...saved, v: 99 })], ['broken JSON', '{']]) {
    await page.evaluate(([k, b]) => localStorage.setItem(k, b), [KEY, bad]); await load();
    check(!await shown('#resume') && await text('#start') === 'Play', `a save that is ${what} is ignored`);
  }
  await page.evaluate(([k, b]) => localStorage.setItem(k, b), [KEY, JSON.stringify(saved)]); await load(); await page.click('#resume');
  await until(() => { const s = window.__omGame.getState(), v = s.view; if (s.screen === 'result') return true; if (v.phase === 'reveal') document.getElementById('btn-continue').click(); else if (v.turn === v.you) window.__omGame.sendAction({ type: 'auto' }); return false; }, null, 480000);
  check(/bids/.test(await text('#res-detail')), 'a resumed table plays to its result');
  check(await back() && (await S()).screen === 'title' && !await shown('#resume'), 'a finished table is not offered again');
  const tests = await page.evaluate(() => window.__omGame.runSelfTests());
  check(Object.values(tests).every(t => t.pass), 'runSelfTests ' + JSON.stringify(tests));
  check(errors.length === 0, 'page errors: ' + errors.join('; '));
  await browser.close();
}
