#!/usr/bin/env node
// Bluff Harbour — end-to-end lobby check of the Android app against a browser player.
//
// Usage (from the checkout root, with an emulator or phone attached over adb):
//   node design/tests/android-lobby.mjs --apk PATH [--site URL] [--out DIR] [--serial SERIAL]
//
//   --apk     the APK to check; it is installed with `adb install -r` and its data is cleared first.
//   --site    the web build the desktop Chromium player uses. Default: the public site
//             https://veigapunk.github.io/bluff-harbour-online/ . A local static server of a checkout works too,
//             for example `python3 -m http.server 8411` in the checkout root and --site http://localhost:8411/ .
//   --out     directory for the screenshots (default: a new bh-android-lobby-<time>/ in $TMPDIR or /tmp); printed at the start.
//   --serial  adb device serial when more than one is attached (default: $ANDROID_SERIAL or the only device).
//
// Needs: adb (on PATH or under $ANDROID_HOME/platform-tools, default ~/Android/Sdk), Node with the `playwright`
// package (resolved from this checkout or from the global node_modules of the running node), Chromium
// (/usr/bin/chromium, or $CHROMIUM, or Playwright's own). Lobbies use the real public PeerJS signalling server, so
// both the host and the device need internet access.
//
// The release APK has WebView debugging off, so the app is driven the way a person would: adb taps and typing,
// reading the screen from `uiautomator dump` (the WebView exposes each element's DOM id as its resource-id) and
// `dumpsys`. Steps:
//   a. the app creates a lobby; its room code and invite link are read from the screen; Chromium joins through
//      the invite; the app's lobby lists the guest; the app starts the table; the app bids by touch and the
//      browser bids, each accepted by the host's table.
//   b. Chromium hosts; the app joins by bluffharbour://join?room=CODE from a cold start and is listed in the
//      host's lobby; the app leaves, then joins again by typing the code in the Join lobby field; Chromium starts
//      the table and the app bids by touch and the browser bids, each accepted by the browser's table.
//   c. the app's Share button opens Android's share sheet whose text contains the invite link.
// Each step prints PASS or FAIL; the exit code is 0 only when every step passed.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';

const PKG = 'io.github.veigapunk.bluffharbour';
const ACTIVITY = `${PKG}/.MainActivity`;
const PUBLIC_SITE = 'https://veigapunk.github.io/bluff-harbour-online/';
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
const APP_NAME = 'Droid';
const WEB_NAME = 'Browser';

// ---------- arguments ----------
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) usage(`unexpected argument ${a}`);
  const v = process.argv[++i];
  if (v === undefined) usage(`${a} needs a value`);
  args[a.slice(2)] = v;
}
function usage(msg) {
  console.error(`android-lobby: ${msg}\nusage: node design/tests/android-lobby.mjs --apk PATH [--site URL] [--out DIR] [--serial SERIAL]`);
  process.exit(2);
}
if (!args.apk) usage('--apk is required');
if (!existsSync(args.apk)) usage(`no APK at ${args.apk}`);
const site = new URL(args.site || PUBLIC_SITE).href;
const out = args.out || join(tmpdir(), `bh-android-lobby-${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(out, { recursive: true });

// ---------- adb ----------
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), 'Android/Sdk');
const ADB = existsSync(join(sdk, 'platform-tools/adb')) ? join(sdk, 'platform-tools/adb') : 'adb';
const serial = args.serial || process.env.ANDROID_SERIAL || '';
// Every adb call is bounded: a wedged `uiautomator dump` must fail the step, not hang the check.
const adb = (...a) => execFileSync(ADB, [...(serial ? ['-s', serial] : []), ...a], { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 120000 });
const sh = cmd => adb('shell', cmd);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The app's on-screen elements from uiautomator: [{ id, text, enabled, cls, x, y }] (x, y = centre). */
function dump() {
  let xml = '';
  for (let tries = 0; tries < 3 && !xml.includes('<hierarchy'); tries++) {
    try { xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty'); } catch { xml = ''; }
  }
  const nodes = [];
  for (const m of xml.matchAll(/<node ([^>]*?)\/?>/g)) {
    const at = {};
    for (const [, k, v] of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) at[k] = v.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(at.bounds || '');
    nodes.push({
      id: (at['resource-id'] || '').replace(/^.*:id\//, ''), text: at.text || '', desc: at['content-desc'] || '',
      enabled: at.enabled === 'true', cls: at.class || '', pkg: at.package || '',
      x: b ? (+b[1] + +b[3]) >> 1 : 0, y: b ? (+b[2] + +b[4]) >> 1 : 0, w: b ? b[3] - b[1] : 0, h: b ? b[4] - b[2] : 0,
    });
  }
  return nodes;
}
const byId = (nodes, id) => nodes.find(n => n.id === id && n.w > 0 && n.h > 0);
async function waitApp(what, pred, ms = 30000) {
  const end = Date.now() + ms;
  let nodes = [];
  while (Date.now() < end) {
    nodes = dump();
    const r = pred(nodes);
    if (r) return r;
    await sleep(700);
  }
  throw new Error(`app: timed out waiting for ${what}`);
}
async function tapId(id, ms = 20000) {
  const n = await waitApp(`#${id}`, nodes => { const e = byId(nodes, id); return e && e.enabled ? e : null; }, ms);
  sh(`input tap ${n.x} ${n.y}`);
  return n;
}
/** Replaces the text of an input field by touch and the soft keyboard. */
async function typeInto(id, text) {
  await tapId(id);
  await sleep(600);
  sh(`input keyevent KEYCODE_MOVE_END ${'KEYCODE_DEL '.repeat(24)}`);
  sh(`input text ${text}`);
  await sleep(400);
}
function appShot(name) {
  writeFileSync(join(out, `${name}.png`), execFileSync(ADB, [...(serial ? ['-s', serial] : []), 'exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 }));
}
function startApp(data) {
  sh(`am force-stop ${PKG}`);
  sh(data ? `am start -W -a android.intent.action.VIEW -d '${data}' ${PKG}` : `am start -W -n ${ACTIVITY}`);
}
/** Closes the soft keyboard if it is open (Back closes only the keyboard then; the app never sees it). */
async function dismissKeyboard() {
  const shown = () => /mInputShown=true/.test(sh('dumpsys input_method'));
  if (!shown()) return;
  sh('input keyevent KEYCODE_BACK');
  for (let i = 0; i < 10 && shown(); i++) await sleep(300);
  await sleep(400);
}

// ---------- browser ----------
const require = createRequire(import.meta.url);
function loadPlaywright() {
  const roots = [process.cwd(), join(dirname(process.execPath), '../lib/node_modules')];
  for (const r of roots) { try { return require(require.resolve('playwright', { paths: [r] })); } catch { /* next */ } }
  throw new Error('the playwright package was not found (install it with npm -g)');
}
const { chromium } = loadPlaywright();
const exe = process.env.CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);

// ---------- steps ----------
const results = [];
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push([name, true]);
    console.log(`PASS  ${name}  (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (e) {
    results.push([name, false]);
    console.log(`FAIL  ${name}: ${e.message}`);
    try { appShot(`FAIL-${results.length}-app`); } catch { /* no device */ }
  }
}

console.log(`APK: ${args.apk}\nsite: ${site}\nscreenshots: ${out}`);
const browser = await chromium.launch({ executablePath: exe, args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
async function newPage() {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', e => errors.push(String(e)));
  return page;
}
const pageState = page => page.evaluate(() => window.__omGame && { ...window.__omGame.getState(), room: window.__omGame.getRoom() });
async function waitPage(page, what, pred, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = await pageState(page).catch(() => null);
    if (s && pred(s)) return s;
    await sleep(300);
  }
  throw new Error(`browser: timed out waiting for ${what}`);
}

let invite = '', code = '';
let guestPage = null;

try {
  await step('install the APK and start it', async () => {
    adb('install', '-r', args.apk);
    sh(`pm clear ${PKG}`);
    const ver = /versionName=(\S+)/.exec(sh(`dumpsys package ${PKG}`))?.[1];
    console.log(`      installed ${PKG} ${ver}`);
    startApp();
    await tapId('btn-lobby', 30000);
  });

  // a. the app hosts, Chromium joins through the invite.
  await step('a1 app creates a lobby and shows its code and invite link', async () => {
    const r = await waitApp('room code', nodes => {
      const c = byId(nodes, 'lobby-code')?.text.trim(), l = byId(nodes, 'invite-link')?.text.trim();
      return c && CODE_RE.test(c) && l ? { c, l } : null;
    });
    code = r.c; invite = r.l;
    console.log(`      room ${code}, invite ${invite}`);
    if (invite !== `${PUBLIC_SITE}?room=${code}`) throw new Error(`invite link ${invite} is not ${PUBLIC_SITE}?room=${code}`);
    await typeInto('lobby-name', APP_NAME);
    sh('input keyevent KEYCODE_ENTER');
    appShot('a1-app-name-keyboard');
    await dismissKeyboard();
    appShot('a1-app-lobby');
  });

  await step('a2 Chromium joins through the invite and the app lists it', async () => {
    if (!code) throw new Error('no room code from a1');
    guestPage = await newPage();
    const url = new URL(site); url.searchParams.set('room', new URL(invite).searchParams.get('room'));
    await guestPage.goto(url.href);
    await guestPage.waitForSelector('#join-name', { state: 'visible', timeout: 20000 });
    await guestPage.fill('#join-name', WEB_NAME);
    await guestPage.click('#join-go');
    await waitPage(guestPage, 'the lobby', s => s.screen === 'lobby' && s.room.kind === 'guest');
    await waitApp(`${WEB_NAME} in the app's lobby`, nodes => nodes.some(n => n.text.includes(WEB_NAME)), 30000);
    const names = (await guestPage.locator('#lobby-players').innerText()).replace(/\s+/g, ' ');
    if (!names.includes(APP_NAME)) throw new Error(`browser lobby does not list ${APP_NAME}: ${names}`);
    appShot('a2-app-lobby-with-guest');
    await guestPage.screenshot({ path: join(out, 'a2-browser-lobby.png') });
  });

  await step('a3 the app starts the table and both sides see it', async () => {
    if (!guestPage) throw new Error('no guest from a2');
    // Two people, no computer players, so the turns alternate between the app and the browser. (With only the
    // host in the lobby the game keeps one computer player, hence this waits until the guest is in.)
    for (let i = 0; i < 8; i++) {
      const nodes = dump(), down = byId(nodes, 'bots-down');
      if (/^0 computer/.test(byId(nodes, 'bots-val')?.text || '') || !down?.enabled) break;
      sh(`input tap ${down.x} ${down.y}`);
      await sleep(500);
    }
    appShot('a3-app-lobby-ready');
    await tapId('lobby-start');
    await waitApp('the table', nodes => byId(nodes, 'hud-round'), 30000);
    const s = await waitPage(guestPage, 'the table', s => s.screen === 'table' && s.view && s.view.seats.length === 2, 30000);
    const names = s.view.seats.map(x => x.name).join(', ');
    if (!names.includes(APP_NAME) || !names.includes(WEB_NAME)) throw new Error(`seats: ${names}`);
    if (s.view.seats.some((x, i) => i !== s.view.you && x.dice)) throw new Error('the guest sees another seat\'s dice');
    appShot('a3-app-table');
  });

  await step('a4 one bid each way, accepted by the app\'s table', async () => {
    let s = await pageState(guestPage);
    const me = s.view.you, app = s.view.seats.findIndex(x => x.name === APP_NAME);
    let appBid = false, webBid = false;
    const end = Date.now() + 120000;
    while (!(appBid && webBid) && Date.now() < end) {
      s = await pageState(guestPage);
      const v = s.view;
      if (s.screen !== 'table' || !v) throw new Error(`browser left the table (${s.screen})`);
      if (v.phase === 'bidding' && v.turn === app && !appBid) {
        const before = v.history.length;
        const bid = await waitApp('the app\'s Bid button', nodes => { const b = byId(nodes, 'btn-bid'); return b && b.enabled ? b : null; }, 20000);
        appShot('a4-app-turn');
        sh(`input tap ${bid.x} ${bid.y}`);
        const t = Date.now();
        s = await waitPage(guestPage, 'the app\'s bid', x => x.view && x.view.history.length > before && x.view.history[x.view.history.length - 1].seat === app, 10000);
        const h = s.view.history[s.view.history.length - 1];
        console.log(`      app bid ${h.qty}×${h.face} (seen by the browser after ${Date.now() - t} ms)`);
        appBid = true;
      } else if (v.phase === 'bidding' && v.turn === me && !webBid) {
        const before = v.history.length;
        await guestPage.waitForSelector('#btn-bid:not([disabled])', { state: 'visible', timeout: 10000 });
        await guestPage.click('#btn-bid');
        s = await waitPage(guestPage, 'the host to accept the browser\'s bid', x => x.view && x.view.history.length > before && x.view.history[x.view.history.length - 1].seat === me, 10000);
        const h = s.view.history[s.view.history.length - 1];
        await waitApp('the browser\'s bid on the app\'s table', nodes => nodes.some(n => n.text.includes(`${h.qty}`)), 10000);
        console.log(`      browser bid ${h.qty}×${h.face}`);
        webBid = true;
      } else await sleep(500);
    }
    if (!(appBid && webBid)) throw new Error(`moves: app ${appBid}, browser ${webBid}`);
    appShot('a4-app-after-bids');
    await guestPage.screenshot({ path: join(out, 'a4-browser-after-bids.png') });
  });

  // c. Share, from a fresh lobby in a restarted app (independent of how a ended).
  await step('c Share opens the Android share sheet with the invite link', async () => {
    if (guestPage) { await guestPage.close(); guestPage = null; }
    startApp();
    await tapId('btn-lobby', 30000);
    const r = await waitApp('room code', nodes => {
      const c = byId(nodes, 'lobby-code')?.text.trim(), l = byId(nodes, 'invite-link')?.text.trim();
      return c && CODE_RE.test(c) && l ? l : null;
    });
    await tapId('invite-share');
    const sheet = await waitApp('the share sheet with the invite link', nodes =>
      nodes.some(n => n.pkg !== PKG && (n.text.includes(r) || n.desc.includes(r))) ? true : null, 15000);
    const top = sh('dumpsys activity activities');
    if (!/ChooserActivity|ResolverActivity|intentresolver/i.test(top)) throw new Error('no chooser activity in dumpsys');
    if (!sheet) throw new Error('share text not found');
    appShot('c-share-sheet');
    sh('input keyevent KEYCODE_BACK');
    await sleep(800);
  });

  // b. Chromium hosts, the app joins.
  let hostPage = null, hostCode = '';
  await step('b1 Chromium creates a lobby', async () => {
    hostPage = await newPage();
    await hostPage.goto(site);
    await hostPage.waitForSelector('#btn-lobby', { state: 'visible', timeout: 20000 });
    await hostPage.click('#btn-lobby');
    const s = await waitPage(hostPage, 'a room code', s => s.screen === 'lobby' && s.room.kind === 'host' && CODE_RE.test(s.room.code || ''));
    hostCode = s.room.code;
    console.log(`      room ${hostCode}`);
  });
  const hostLists = (ms = 30000) => waitPage(hostPage, `${APP_NAME} in the browser's lobby`,
    s => s.room.lobby.players.some(p => p.name === APP_NAME && p.connected), ms);

  await step('b2 the app joins through bluffharbour://join?room=CODE from a cold start', async () => {
    if (!hostCode) throw new Error('no room from b1');
    startApp(`bluffharbour://join?room=${hostCode}`);
    await waitApp('the join screen', nodes => byId(nodes, 'join-code')?.text.trim() === hostCode, 30000);
    await typeInto('join-name', APP_NAME);
    appShot('b2-app-name-keyboard');
    await dismissKeyboard();
    appShot('b2-app-join');
    await tapId('join-go');
    await waitApp('the app in the lobby', nodes => byId(nodes, 'lobby-leave'), 30000);
    await hostLists();
    appShot('b2-app-lobby');
    await hostPage.screenshot({ path: join(out, 'b2-browser-lobby.png') });
  });

  await step('b3 the app joins by typing the room code', async () => {
    if (!hostCode) throw new Error('no room from b1');
    await tapId('lobby-leave');
    await waitPage(hostPage, `${APP_NAME} gone from the lobby`, s => !s.room.lobby.players.some(p => p.name === APP_NAME && p.connected), 20000);
    await tapId('btn-join', 20000);
    await waitApp('the code field', nodes => byId(nodes, 'join-input'), 10000);
    await typeInto('join-input', hostCode.toLowerCase());
    appShot('b3-app-code-keyboard');
    await dismissKeyboard();
    appShot('b3-app-typed-code');
    await tapId('join-go');
    await waitApp('the app in the lobby', nodes => byId(nodes, 'lobby-leave'), 30000);
    await hostLists();
    appShot('b3-app-lobby');
    await hostPage.screenshot({ path: join(out, 'b3-browser-lobby.png') });
  });

  await step('b4 Chromium starts the table; one bid each way, accepted by the browser\'s table', async () => {
    if (!hostCode) throw new Error('no room from b1');
    // Two people, no computer players, as in a3.
    for (let i = 0; i < 8; i++) {
      const val = await hostPage.locator('#bots-val').innerText();
      if (/^0 computer/.test(val) || await hostPage.locator('#bots-down').isDisabled()) break;
      await hostPage.click('#bots-down');
      await sleep(300);
    }
    await hostPage.click('#lobby-start');
    let s = await waitPage(hostPage, 'the table', x => x.screen === 'table' && x.view && x.view.seats.length === 2, 30000);
    await waitApp('the table', nodes => byId(nodes, 'hud-round'), 30000);
    const me = s.view.you, app = s.view.seats.findIndex(x => x.name === APP_NAME);
    if (app < 0) throw new Error(`seats: ${s.view.seats.map(x => x.name).join(', ')}`);
    appShot('b4-app-table');
    let appBid = false, webBid = false;
    const end = Date.now() + 120000;
    while (!(appBid && webBid) && Date.now() < end) {
      s = await pageState(hostPage);
      const v = s.view;
      if (s.screen !== 'table' || !v) throw new Error(`browser left the table (${s.screen})`);
      if (v.phase === 'bidding' && v.turn === app && !appBid) {
        const before = v.history.length;
        const bid = await waitApp('the app\'s Bid button', nodes => { const b = byId(nodes, 'btn-bid'); return b && b.enabled ? b : null; }, 20000);
        sh(`input tap ${bid.x} ${bid.y}`);
        s = await waitPage(hostPage, 'the app\'s bid on the browser\'s table', x => x.view && x.view.history.length > before && x.view.history[x.view.history.length - 1].seat === app, 10000);
        const h = s.view.history[s.view.history.length - 1];
        console.log(`      app bid ${h.qty}×${h.face}`);
        appBid = true;
      } else if (v.phase === 'bidding' && v.turn === me && !webBid) {
        const before = v.history.length;
        await hostPage.waitForSelector('#btn-bid:not([disabled])', { state: 'visible', timeout: 10000 });
        await hostPage.click('#btn-bid');
        s = await waitPage(hostPage, 'the browser\'s bid', x => x.view && x.view.history.length > before && x.view.history[x.view.history.length - 1].seat === me, 10000);
        const h = s.view.history[s.view.history.length - 1];
        await waitApp('the browser\'s bid on the app\'s screen', nodes => nodes.some(n => n.text.includes(`${h.qty}`)), 10000);
        console.log(`      browser bid ${h.qty}×${h.face}`);
        webBid = true;
      } else await sleep(500);
    }
    if (!(appBid && webBid)) throw new Error(`moves: app ${appBid}, browser ${webBid}`);
    appShot('b4-app-after-bids');
    await hostPage.screenshot({ path: join(out, 'b4-browser-after-bids.png') });
  });

  await step('no page errors in the browser', async () => {
    if (errors.length) throw new Error(errors.join(' | '));
  });
} finally {
  await browser.close();
  try { sh(`am force-stop ${PKG}`); } catch { /* device gone */ }
}

const failed = results.filter(r => !r[1]).length;
console.log(`\n${results.length - failed} passed, ${failed} failed; screenshots in ${out}`);
process.exit(failed ? 1 : 0);
