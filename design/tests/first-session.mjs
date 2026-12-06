// Bluff Harbour — headless first session (dev only; the game never loads this file).
// Plays a first-time visitor through the real interface in Chromium: title, Play, the first-table card (and its
// table stakes), the tips, every turn by the Old Salt's advice through the picker buttons, one Liar! call with a
// frame capture of the reveal, one skipped reveal, until the result screen. Reports console errors, failed
// requests, what the why line and the review said, and runSelfTests().
//
//   python3 -m http.server 4301 --bind 127.0.0.1 &        (from the game folder)
//   node design/tests/first-session.mjs [--url U] [--size 960x540] [--touch] [--bots N] [--stakes K]
//                                       [--exact] [--reduced] [--out DIR]
// Needs the `playwright` package (global npm install is found) and a Chromium (CHROMIUM or /usr/bin/chromium).
// Exit 0 when the session reached the result screen with no page errors and every self-test passed.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const URL_ = arg('url', 'http://127.0.0.1:4301/');
const [W, H] = String(arg('size', '960x540')).split('x').map(Number);
const touch = !!arg('touch', false), reduced = !!arg('reduced', false);
const bots = arg('bots', null), stakes = arg('stakes', null), exact = !!arg('exact', false);
const OUT = path.resolve(String(arg('out', 'first-session-out')));
mkdirSync(OUT, { recursive: true });

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const roots = [process.cwd()];
  try { roots.push(execSync('npm root -g', { encoding: 'utf8' }).trim()); } catch { /* no npm */ }
  for (const r of roots) { try { return require(require.resolve('playwright', { paths: [r] })); } catch { /* next */ } }
  throw new Error('the playwright package was not found (install it with npm -g)');
}
const { chromium } = loadPlaywright();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: touch, isMobile: touch, reducedMotion: reduced ? 'reduce' : 'no-preference' });
const page = await context.newPage();
const report = { size: `${W}x${H}`, touch, reduced, errors: [], failed: [], cancelled: [], steps: [], why: [], skip: null, call: null, review: [], selfTests: null };
const step = s => { report.steps.push(s); console.log('  ' + s); };
page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
page.on('pageerror', e => report.errors.push('pageerror: ' + e.message));
// Every 4xx/5xx and every request that did not complete is a failure, except one kind: over a slow link Chromium's
// media loader cancels a range request of an <audio> file it has superseded (net::ERR_ABORTED). Those are listed
// apart, and count as failures when the same file never answered 2xx.
const served = new Set(), aborted = [];
page.on('response', r => { if (r.status() >= 400) report.failed.push(`${r.status()} ${new URL(r.url()).pathname}`); else served.add(r.url()); });
page.on('requestfailed', r => {
  const why = r.failure()?.errorText || '';
  if (r.resourceType() === 'media' && why === 'net::ERR_ABORTED') aborted.push(r.url());
  else report.failed.push(`failed ${new URL(r.url()).pathname} ${why}`);
});

if (bots !== null || stakes !== null || exact) {
  await page.addInitScript(([b, s, x]) => {
    const k = 'arcade.bluff-harbour.settings';
    const cur = JSON.parse(localStorage.getItem(k) || '{}');
    if (b !== null) cur.bots = Number(b);
    if (s !== null) cur.stakes = s;
    if (x) cur.exactCall = true;
    cur.v = 2; if (cur.onesWild === undefined) cur.onesWild = true;
    localStorage.setItem(k, JSON.stringify(cur));
  }, [bots, stakes, exact]);
}
const shot = name => page.screenshot({ path: path.join(OUT, name + '.png') });
const S = () => page.evaluate(() => { const s = window.__omGame.getState(); return { screen: s.screen, view: s.view }; });
const visible = sel => page.evaluate(q => { const e = document.querySelector(q); return !!e && !e.hidden && e.offsetParent !== null; }, sel);

await page.goto(URL_);
await page.waitForFunction(() => window.__omGame && !document.getElementById('start').disabled);
await shot('01-title'); step('title ready');
await page.click('#start');
await page.waitForTimeout(450);
const introShown = await visible('#intro');
step(`Play pressed: first-table card ${introShown ? 'shown' : 'not shown'}`);
await shot('02-first-table-card');
if (introShown) {
  if (stakes === null) {
    await page.click('#intro-stakes button[data-k="greenhorn"]');
    await page.waitForTimeout(250);
    const st = (await S()).view.rules.stakes;
    step(`chose Greenhorn on the card: table rules.stakes = ${st}`);
    report.stakesFromCard = st;
  }
  await page.click('#intro-go');
  await page.waitForTimeout(350);
  step(`card closed; tips visible: dice ${await visible('#tip-dice')}, slate ${await visible('#tip-slate')}, pick ${await visible('#tip-pick')}`);
  await shot('03-tips');
}

let called = false, skipped = false, firstMove = true, whySeen = 0, t0 = Date.now();
while (Date.now() - t0 < 8 * 60 * 1000) {
  const { screen, view } = await S();
  if (screen === 'result') break;
  if (screen !== 'table' || !view) { await page.waitForTimeout(150); continue; }
  if (await visible('#why')) {
    const t = await page.textContent('#why');
    if (!report.why.includes(t)) { report.why.push(t); if (whySeen++ < 2) await shot(`05-why-${whySeen}`); }
  }
  const mine = view.phase === 'bidding' && view.turn === view.you && view.you >= 0 && await page.evaluate(() => !document.getElementById('btn-bid').closest('#picker').classList.contains('waiting'));
  if (mine) {
    if (firstMove) { await shot('04-your-turn'); }
    if (!called && view.bid && view.round >= 2) {
      // Capture the call: frame offsets of the seat plates (shake) and canvas frames through the held beat.
      const cap = await page.evaluate(async () => {
        const seats = document.getElementById('seats'), cv = document.getElementById('game');
        const frames = [], offsets = [];
        const t0 = performance.now();
        document.getElementById('btn-call').click();
        await new Promise(res => {
          let n = 0;
          const tick = () => {
            const t = performance.now() - t0;
            offsets.push([Math.round(t), seats.style.transform || '']);
            if ([1, 3, 5, 8, 12, 18, 26, 40].includes(n)) frames.push([Math.round(t), cv.toDataURL('image/png')]);
            if (++n < 70) requestAnimationFrame(tick); else res();
          };
          requestAnimationFrame(tick);
        });
        return { frames, offsets };
      });
      cap.frames.forEach(([t, url], i) => writeFileSync(path.join(OUT, `06-call-frame-${String(i).padStart(2, '0')}-${t}ms.png`), Buffer.from(url.split(',')[1], 'base64')));
      const moved = cap.offsets.filter(o => o[1]);
      report.call = { frames: cap.frames.length, shakenFrames: moved.length, firstShakeMs: moved[0]?.[0] ?? null, lastShakeMs: moved.at(-1)?.[0] ?? null, sample: moved.slice(0, 4) };
      step(`called Liar! in round ${view.round}: ${moved.length} frames with the table offset (first at ${report.call.firstShakeMs} ms)`);
      called = true; firstMove = false;
      continue;
    }
    // Follow the Old Salt through the real buttons.
    await page.click('#btn-advice');
    const a = view.advice || { type: 'call' };
    const btn = a.type === 'bid' ? '#btn-bid' : a.type === 'exact' ? '#btn-exact' : '#btn-call';
    await page.click(btn);
    if (firstMove) { step(`first move by the picker (${a.type}); tips now: dice ${await visible('#tip-dice')}, pick ${await visible('#tip-pick')}`); firstMove = false; }
    await page.waitForTimeout(60);
    continue;
  }
  if (view.phase === 'reveal') {
    if (!skipped && await page.evaluate(() => !!document.getElementById('btn-continue') && !document.getElementById('btn-continue').hidden)) {
      const r = await page.evaluate(async () => {
        const t0 = performance.now();
        document.getElementById('btn-continue').click();          // first press during the count: hurry it
        const before = window.__omGame.getState().view.phase;
        await new Promise(res => { const f = () => (document.getElementById('why').hidden ? requestAnimationFrame(f) : res()); f(); });
        return { phase: before, verdictMs: Math.round(performance.now() - t0) };
      });
      report.skip = r; skipped = true;
      step(`skipped a reveal: the verdict showed ${r.verdictMs} ms after the press (phase still ${r.phase})`);
      await shot('07-after-skip');
      continue;
    }
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    continue;
  }
  await page.waitForTimeout(120);
}
const final = await S();
report.reachedResult = final.screen === 'result';
step(`session ended on screen "${final.screen}" (${final.view?.result ?? 'no result'}), round ${final.view?.round}`);
if (report.reachedResult) {
  await page.waitForTimeout(700);
  await shot('08-result');
  report.review = await page.$$eval('#res-review li', els => els.map(e => e.textContent));
  report.resultText = await page.evaluate(() => ['res-title', 'res-rank', 'res-detail'].map(id => document.getElementById(id).textContent));
}
report.selfTests = await page.evaluate(() => window.__omGame.runSelfTests());
const allPass = Object.values(report.selfTests).every(t => t.pass);
step(`runSelfTests: ${Object.entries(report.selfTests).map(([k, v]) => `${k} ${v.pass ? 'pass' : 'FAIL'}`).join(', ')}`);
for (const u of aborted) (served.has(u) ? report.cancelled : report.failed).push(`cancelled ${new URL(u).pathname}`);
report.failed = [...new Set(report.failed)];
step(`page errors ${report.errors.length}; failed requests ${report.failed.length}; media range requests cancelled by the browser ${report.cancelled.length}`);
writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
await browser.close();
const ok = report.reachedResult && report.errors.length === 0 && report.failed.length === 0 && allPass;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
