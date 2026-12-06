#!/usr/bin/env node
// Bluff Harbour — device audit of the Android app: the behaviours around the game that android-lobby.mjs does not
// cover. Each item prints what it observed and PASS or FAIL; the exit code is 0 only when every item passed.
//
// Usage (from the checkout root, emulator or phone attached over adb, the app already installed or --apk given):
//   node design/tests/android-audit.mjs [--apk PATH] [--site URL] [--only a,b,...] [--out DIR] [--serial SERIAL]
//
//   --site   web build the desktop Chromium player uses (default the public site; a local static server of a
//            checkout works: `python3 -m http.server 8411` and --site http://localhost:8411/).
//   --only   run some items: solo, keyboard, copy, screen, back, rotate, persist, audio, deeplink, background,
//            bgtable, netloss, slownet.
//   --apk    install this APK first (`adb install -r`; app data is kept).
//
// Some items change device settings for their duration and restore them: the screen-off timeout (screen), the
// network (netloss: `svc wifi/data disable`), the emulator's network speed and latency (slownet: `adb emu`, emulator
// only) and the emulator's orientation (rotate: `adb emu rotate`, emulator only). `background` shares the invite to
// Google Messages when the device has it (as a person sending the link would), otherwise it presses Home.
// The release build has WebView debugging off: everything is read from uiautomator, dumpsys and screenshots.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';

const PKG = 'io.github.veigapunk.bluffharbour';
const PUBLIC_SITE = 'https://veigapunk.github.io/bluff-harbour-online/';
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  if (!process.argv[i].startsWith('--') || process.argv[i + 1] === undefined) {
    console.error('usage: node design/tests/android-audit.mjs [--apk PATH] [--site URL] [--only a,b] [--out DIR] [--serial SERIAL]');
    process.exit(2);
  }
  args[process.argv[i].slice(2)] = process.argv[i + 1];
}
const SITE = new URL(args.site || PUBLIC_SITE).href;
const OUT = args.out || join(tmpdir(), `bh-android-audit-${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(OUT, { recursive: true });
const only = args.only ? args.only.split(',') : null;

// ---------- adb ----------
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), 'Android/Sdk');
const ADB = existsSync(join(sdk, 'platform-tools/adb')) ? join(sdk, 'platform-tools/adb') : 'adb';
const serial = args.serial || process.env.ANDROID_SERIAL || '';
const adbArgs = a => [...(serial ? ['-s', serial] : []), ...a];
const adb = (...a) => execFileSync(ADB, adbArgs(a), { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 120000 });
const sh = c => adb('shell', c);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function dump() {
  let xml = '';
  for (let t = 0; t < 3 && !xml.includes('<hierarchy'); t++) { try { xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty'); } catch { xml = ''; } }
  const nodes = [];
  for (const m of xml.matchAll(/<node ([^>]*?)\/?>/g)) {
    const at = {};
    for (const [, k, v] of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) at[k] = v.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(at.bounds || '');
    nodes.push({ id: (at['resource-id'] || '').replace(/^.*:id\//, ''), text: at.text || '', enabled: at.enabled === 'true', pkg: at.package || '',
      x: b ? (+b[1] + +b[3]) >> 1 : 0, y: b ? (+b[2] + +b[4]) >> 1 : 0, top: b ? +b[2] : 0, bottom: b ? +b[4] : 0, w: b ? b[3] - b[1] : 0, h: b ? b[4] - b[2] : 0 });
  }
  return nodes;
}
const byId = (n, id) => n.find(x => x.id === id && x.w > 0 && x.h > 0);
const textOf = id => byId(dump(), id)?.text;
async function waitApp(what, pred, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const r = pred(dump()); if (r) return r; await sleep(600); }
  throw new Error(`app: timed out waiting for ${what}`);
}
async function tapId(id, ms = 20000) {
  const n = await waitApp(`#${id}`, x => { const e = byId(x, id); return e && e.enabled ? e : null; }, ms);
  sh(`input tap ${n.x} ${n.y}`);
  return n;
}
function shot(name) { writeFileSync(join(OUT, `${name}.png`), execFileSync(ADB, adbArgs(['exec-out', 'screencap', '-p']), { maxBuffer: 64 << 20 })); }
function startApp(data, cold = true) {
  if (cold) sh(`am force-stop ${PKG}`);
  sh(data ? `am start -W -a android.intent.action.VIEW -d '${data}' ${PKG}` : `am start -W -n ${PKG}/.MainActivity`);
}
const keyboardShown = () => /mInputShown=true/.test(sh('dumpsys input_method'));
async function closeKeyboard() { if (keyboardShown()) { sh('input keyevent KEYCODE_BACK'); await sleep(900); } }
async function typeInto(id, text) {
  await tapId(id); await sleep(700);
  sh(`input keyevent KEYCODE_MOVE_END ${'KEYCODE_DEL '.repeat(24)}`);
  sh(`input text ${text}`); await sleep(500);
}
async function hostLobby() {
  startApp(); await tapId('btn-lobby', 30000);
  return waitApp('room code', n => { const c = byId(n, 'lobby-code')?.text.trim(); return c && CODE_RE.test(c) ? c : null; });
}
const serviceUp = () => /RoomService[\s\S]*?isForeground=true/.test(sh(`dumpsys activity services ${PKG}`));
const procLine = () => sh(`dumpsys activity processes ${PKG}`).split('\n').map(s => s.trim()).filter(l => /^curProcState=|isFrozen=/.test(l)).join(' | ');
const isEmulator = () => sh('getprop ro.kernel.qemu').trim() === '1' || sh('getprop ro.boot.qemu').trim() === '1';

// ---------- browser ----------
const require = createRequire(import.meta.url);
function loadPlaywright() {
  for (const r of [process.cwd(), join(dirname(process.execPath), '../lib/node_modules')]) {
    try { return require(require.resolve('playwright', { paths: [r] })); } catch { /* next */ }
  }
  throw new Error('the playwright package was not found (install it with npm -g)');
}
const { chromium } = loadPlaywright();
let browser = null;
async function page() {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined), args: ['--autoplay-policy=no-user-gesture-required'] });
  return browser.newPage({ viewport: { width: 960, height: 540 } });
}
const state = p => p.evaluate(() => window.__omGame && { ...window.__omGame.getState(), room: window.__omGame.getRoom() });
async function waitPage(p, what, pred, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(p).catch(() => null); if (s && pred(s)) return s; await sleep(250); }
  throw new Error(`browser: timed out waiting for ${what}`);
}
async function browserHost() {
  const p = await page();
  await p.goto(SITE); await p.click('#btn-lobby');
  const s = await waitPage(p, 'a room code', s => s.screen === 'lobby' && CODE_RE.test(s.room.code || ''));
  return { p, code: s.room.code };
}
async function browserJoin(code, name = 'Browser') {
  const p = await page();
  await p.goto(`${SITE}?room=${code}`);
  await p.waitForSelector('#join-name', { state: 'visible', timeout: 20000 });
  await p.fill('#join-name', name); await p.click('#join-go');
  return p;
}

// ---------- items ----------
const log = (...a) => console.log('     ', ...a);
const results = [];
const items = {};
const item = (name, fn) => { items[name] = fn; };
function check(ok, what) { if (!ok) throw new Error(what); }

item('solo', async () => {
  startApp(); await tapId('start', 30000);
  const bid = await waitApp('my turn', n => { const b = byId(n, 'btn-bid'); return b?.enabled ? b : null; }, 60000);
  shot('solo-turn'); sh(`input tap ${bid.x} ${bid.y}`); log('bid by touch');
  const call = await waitApp('Liar! on my next turn', n => { const b = byId(n, 'btn-call'); return b?.enabled ? b : null; }, 90000);
  sh(`input tap ${call.x} ${call.y}`); log('called Liar! by touch');
  await waitApp('the next round', n => byId(n, 'btn-continue') || byId(n, 'res-title') || /Round [2-9]/.test(byId(n, 'hud-round')?.text || ''), 30000);
  shot('solo-after-call');
  log('round resolved:', textOf('hud-round'));
});

item('keyboard', async () => {
  await hostLobby();
  await typeInto('lobby-name', 'Droid');
  check(keyboardShown(), 'the soft keyboard did not open');
  const field = byId(dump(), 'lobby-name');
  const imeTop = +(/InsetsSource id=\S+ type=ime frame=\[\d+,(\d+)\]/.exec(sh('dumpsys window'))?.[1] || 0);
  shot('keyboard-lobby-name');
  log(`name field y ${field?.top}-${field?.bottom}, keyboard top ${imeTop}`);
  check(field && imeTop > 0 && field.bottom <= imeTop, 'the focused name field is under the keyboard');
  await closeKeyboard();
});

item('copy', async () => {
  await hostLobby();
  const link = await waitApp('invite link', n => byId(n, 'invite-link')?.text);
  await tapId('invite-copy'); await sleep(300);
  log('Copy reads', JSON.stringify(textOf('invite-copy')));
  await tapId('lobby-leave'); await tapId('btn-join'); await tapId('join-input'); await sleep(600);
  sh('input keyevent KEYCODE_PASTE'); await sleep(900);
  const got = textOf('join-input');
  shot('copy-pasted'); await closeKeyboard();
  log('pasted into the code field:', got);
  check(got === link, `clipboard holds ${got}, not the invite ${link}`);
});

item('screen', async () => {
  const before = sh('settings get system screen_off_timeout').trim();
  sh('settings put system screen_off_timeout 15000');
  try {
    await hostLobby();
    await sleep(30000);
    const awake = /mWakefulness=Awake/.test(sh('dumpsys power'));
    log('hosting a lobby, 30 s with a 15 s screen timeout:', awake ? 'screen on' : 'screen off');
    check(awake, 'the screen went off while hosting');
  } finally { sh(`settings put system screen_off_timeout ${before}`); }
});

item('back', async () => {
  const code = await hostLobby();
  sh('input keyevent KEYCODE_BACK'); await sleep(1500);
  const top = sh('dumpsys activity activities').match(/topResumedActivity=.*$/m)?.[0] || '';
  check(!top.includes(PKG), 'Back left the app in front');
  startApp(null, false); await sleep(1500);
  const again = textOf('lobby-code');
  log('Back sent the app to the background; on return the lobby code is', again);
  check(again === code, 'the lobby did not survive Back');
});

item('rotate', async () => {
  if (!isEmulator()) { log('skipped: needs the emulator to rotate'); return; }
  const code = await hostLobby();
  const rot = () => /mCurrentRotation=ROTATION_(\d+)|mRotation=(\d)/.exec(sh('dumpsys window displays'))?.slice(1).find(Boolean);
  const r0 = rot();
  adb('emu', 'rotate'); await sleep(1500); adb('emu', 'rotate'); await sleep(2500);
  const r1 = rot(); shot('rotate-flipped');
  const again = textOf('lobby-code');
  adb('emu', 'rotate'); await sleep(1500); adb('emu', 'rotate'); await sleep(2500);
  log(`rotation ${r0} -> ${r1} -> ${rot()}; lobby code after the flip ${again}`);
  check(r0 !== r1, 'the app did not follow the flip to the other landscape');
  check(again === code, 'the page reloaded on rotation');
});

item('persist', async () => {
  startApp(); await waitApp('title', n => byId(n, 'mute'));
  const m0 = textOf('mute');
  await tapId('mute'); await sleep(700);
  const m1 = textOf('mute');
  sh(`am force-stop ${PKG}`); startApp(null, false); await waitApp('title', n => byId(n, 'mute'));
  const m2 = textOf('mute');
  log(`sound ${m0} -> ${m1}; after the app was killed and restarted: ${m2}`);
  await tapId('mute'); await sleep(500); // restore
  check(m1 !== m0 && m2 === m1, 'the sound setting did not survive a restart');
});

item('audio', async () => {
  const uid = /uid:(\d+)/.exec(sh(`cmd package list packages -U ${PKG}`))[1];
  const players = () => sh('dumpsys audio').split('\n').filter(l => l.includes(`u/pid:${uid}/`) && /AudioPlaybackConfiguration/.test(l)).map(l => /state:(\w+)/.exec(l)[1]);
  startApp(); await waitApp('title', n => byId(n, 'start')); await sleep(4000);
  const title = players();
  await tapId('btn-how'); await sleep(1200);
  const tapped = players();
  log(`app audio streams: title screen before any touch ${JSON.stringify(title)}, after a tap ${JSON.stringify(tapped)}`);
  // Like the website, the game starts its music and effects on the first touch; the WebView must then let it play.
  check(tapped.includes('started'), 'no audio stream playing after a touch');
});

item('deeplink', async () => {
  startApp(); await waitApp('title', n => byId(n, 'start'));
  startApp('bluffharbour://join?room=ABCDEF', false);
  const warm = await waitApp('join screen', n => byId(n, 'join-code')?.text, 15000).catch(() => null);
  startApp('bluffharbour://join?room=ABCDEF', true);
  const cold = await waitApp('join screen', n => byId(n, 'join-code')?.text, 20000).catch(() => null);
  const code = await hostLobby();
  startApp('bluffharbour://join?room=ABCDEF', false); await sleep(1500);
  const n = dump(); shot('deeplink-while-hosting');
  const dialog = n.filter(x => x.pkg === PKG && /ABCDEF|STAY|JOIN/i.test(x.text)).map(x => x.text);
  const stay = n.find(x => x.id === 'button2'); if (stay) sh(`input tap ${stay.x} ${stay.y}`); await sleep(1000);
  const kept = textOf('lobby-code');
  log(`warm from the title: ${warm}; cold: ${cold}; while hosting: dialog ${JSON.stringify(dialog)}, after Stay lobby ${kept}`);
  check(warm === 'ABCDEF' && cold === 'ABCDEF', 'a deep link did not open the join screen');
  check(dialog.length >= 2 && kept === code, 'a deep link while hosting did not ask, or Stay lost the lobby');
});

item('background', async () => {
  const code = await hostLobby();
  await sleep(2500);
  const svc = serviceUp();
  await tapId('invite-share'); await sleep(2500);
  const target = dump().find(x => x.text === 'Messages' && x.pkg !== PKG);
  if (target) { sh(`input tap ${target.x} ${target.y}`); log('shared the invite to Messages'); } else { sh('input keyevent KEYCODE_HOME'); log('no Messages: pressed Home'); }
  await sleep(30000);
  const proc = procLine(); shot('background-30s');
  const p = await browserJoin(code);
  const s = await waitPage(p, 'lobby or notice', s => s.screen === 'lobby' || s.screen === 'notice', 40000).catch(e => ({ screen: e.message }));
  const note = s.screen === 'notice' ? await p.locator('#notice-title').innerText() : '';
  await p.close(); startApp(null, false);
  log(`room service while hosting: ${svc}; host after 30 s in another app: ${proc}; guest reached: ${s.screen} ${note}`);
  check(svc, 'no foreground service while hosting');
  check(s.screen === 'lobby', 'a guest could not join while the host was in another app');
});

item('bgtable', async () => {
  const code = await hostLobby();
  const p = await browserJoin(code);
  await waitPage(p, 'lobby', s => s.screen === 'lobby');
  await waitApp('guest listed', n => n.some(x => x.text.includes('Browser')));
  // No computer players: the app's idle seat opens every round and loses it on the host's 30 s turn clock.
  for (let i = 0; i < 8; i++) {
    const n = dump(), down = byId(n, 'bots-down');
    if (/^0 computer/.test(byId(n, 'bots-val')?.text || '') || !down?.enabled) break;
    sh(`input tap ${down.x} ${down.y}`); await sleep(500);
  }
  await tapId('lobby-start');
  await waitPage(p, 'table', s => s.screen === 'table' && s.view);
  sh('input keyevent KEYCODE_HOME');
  const home = Date.now();
  log('table started, host pressed Home');
  // Rounds that reach the guest after 40 s in the background (Android cuts a background app's network after about
  // 5 s and freezes it after about 10 s) show the host's timers and its link to the guest still running. The guest
  // gets no turn here (the timed-out seat opens the next round); a guest reaching a backgrounded host is the
  // `background` item.
  const rounds = [];
  let round = 0;
  while (Date.now() - home < 110000 && rounds.length < 2) {
    const v = (await state(p)).view;
    if (v && v.round !== round) { round = v.round; if (Date.now() - home > 40000) rounds.push(`round ${round} at ${Math.round((Date.now() - home) / 1000)} s`); }
    await sleep(250);
  }
  const proc = procLine();
  await p.screenshot({ path: join(OUT, 'bgtable-guest.png') });
  await p.close(); startApp(null, false); await sleep(1500); shot('bgtable-host-back');
  log(`host in the background: ${proc}; the guest saw ${rounds.join(', ') || 'no new round'}`);
  check(rounds.length >= 2, 'the backgrounded host stopped running the table');
});

item('netloss', async () => {
  const { p, code } = await browserHost();
  startApp(`bluffharbour://join?room=${code}`);
  await typeInto('join-name', 'Droid'); await closeKeyboard(); await tapId('join-go');
  await waitApp('lobby', n => byId(n, 'lobby-leave'), 30000);
  sh('svc wifi disable'); sh('svc data disable');
  const t = Date.now();
  try {
    const title = await waitApp('a message', n => byId(n, 'notice-title')?.text, 90000).catch(() => null);
    shot('netloss');
    log(`network cut while in a lobby: after ${Math.round((Date.now() - t) / 1000)} s the app shows "${title}: ${textOf('notice-text')}"`);
    check(title, 'no message after the network dropped');
  } finally { sh('svc wifi enable'); sh('svc data enable'); await p.close(); }
});

item('slownet', async () => {
  if (!isEmulator()) { log('skipped: needs the emulator to shape the network'); return; }
  adb('emu', 'network', 'delay', 'gprs'); adb('emu', 'network', 'speed', 'edge');
  try {
    const { p, code } = await browserHost();
    const t = Date.now();
    startApp(`bluffharbour://join?room=${code}`);
    await waitApp('join', n => byId(n, 'join-go'), 60000);
    if (!textOf('join-name')) { await typeInto('join-name', 'Droid'); await closeKeyboard(); }
    const name = textOf('join-name');
    await tapId('join-go');
    await waitPage(p, 'the app listed', s => s.room.lobby.players.some(x => x.name === name && x.connected), 90000);
    const joined = Math.round((Date.now() - t) / 1000);
    await p.click('#lobby-start');
    await waitApp('table', n => byId(n, 'hud-round'), 60000);
    shot('slownet-table');
    log(`EDGE bandwidth with GPRS latency: listed ${joined} s after the deep link, table started on the app`);
    await p.close();
  } finally { adb('emu', 'network', 'delay', 'none'); adb('emu', 'network', 'speed', 'full'); }
});

// ---------- run ----------
console.log(`site: ${SITE}\nscreenshots: ${OUT}`);
if (args.apk) adb('install', '-r', args.apk);
try {
  for (const [name, fn] of Object.entries(items)) {
    if (only && !only.includes(name)) continue;
    const t = Date.now();
    try { await fn(); results.push([name, true]); console.log(`PASS  ${name}  (${Math.round((Date.now() - t) / 1000)} s)`); }
    catch (e) { results.push([name, false]); console.log(`FAIL  ${name}: ${e.message}`); try { shot(`FAIL-${name}`); } catch { /* no device */ } }
  }
} finally {
  if (browser) await browser.close();
  try { sh(`am force-stop ${PKG}`); } catch { /* device gone */ }
}
const failed = results.filter(r => !r[1]).length;
console.log(`\n${results.length - failed} passed, ${failed} failed; screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
