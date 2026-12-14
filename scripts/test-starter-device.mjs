// Runs the starter app's self-test on a simulator or emulator, with no tapping: starts the starter
// server and Metro with EXPO_PUBLIC_SELFTEST=1, launches the installed app, and waits for the
// result the app reports to the server.
//
// Build and install the app first (starter/app):
//   npx expo run:android --no-bundler      or      npx expo run:ios --no-bundler
// Then, from the repository root:
//   node scripts/test-starter-device.mjs android [--device emulator-5554]
//   node scripts/test-starter-device.mjs ios [--device <simulator udid>]
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './lib/packages.mjs';

const [platform] = process.argv.slice(2);
const deviceArg = process.argv.indexOf('--device');
const device = deviceArg > 0 ? process.argv[deviceArg + 1] : null;
if (platform !== 'android' && platform !== 'ios') {
  console.error('Usage: node scripts/test-starter-device.mjs android|ios [--device <id>]');
  process.exit(1);
}
const APP_ID = 'dev.syncline.starter';
const SERVER = 'http://localhost:8787';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = process.env.ANDROID_HOME ? join(process.env.ANDROID_HOME, 'platform-tools', 'adb') : 'adb';

function sh(command, argv) {
  const r = spawnSync(command, argv, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${command} ${argv.join(' ')}: ${r.stderr || r.stdout}`);
  return r.stdout;
}

/** Start a process in its own group; returns a stop function. Output goes to the log on failure. */
function start(command, argv, cwd, env, log) {
  const child = spawn(command, argv, { cwd, detached: true, env: { ...process.env, ...env } });
  child.stdout.on('data', (d) => log.push(String(d)));
  child.stderr.on('data', (d) => log.push(String(d)));
  return () => {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {}
  };
}

async function waitFor(what, test, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const value = await test();
      if (value) return value;
    } catch {}
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${what}`);
}

const dir = mkdtempSync(join(tmpdir(), 'syncline-starter-device-'));
const serverLog = [];
const metroLog = [];
const stops = [];
let ok = false;
try {
  stops.push(start('node', ['--no-warnings', 'server.mjs'], join(ROOT, 'starter', 'server'), { PORT: '8787', DB: join(dir, 'sync.db') }, serverLog));
  await waitFor('the starter server', async () => (await fetch(`${SERVER}/dev/report`, { headers: { authorization: 'Bearer selftest' } })).status === 404, 30_000);
  stops.push(start('npx', ['expo', 'start', '--port', '8081', '--clear'], join(ROOT, 'starter', 'app'), { CI: '1', EXPO_PUBLIC_SELFTEST: '1' }, metroLog));
  await waitFor('Metro', async () => (await (await fetch('http://localhost:8081/status')).text()).includes('running'), 120_000);
  console.log('✓ server and Metro are up');

  if (platform === 'android') {
    const target = device ? ['-s', device] : [];
    sh(adb, [...target, 'reverse', 'tcp:8081', 'tcp:8081']);
    sh(adb, [...target, 'shell', 'am', 'force-stop', APP_ID]);
    sh(adb, [...target, 'shell', 'am', 'start', '-n', `${APP_ID}/.MainActivity`]);
  } else {
    const target = device ?? 'booted';
    spawnSync('xcrun', ['simctl', 'terminate', target, APP_ID]);
    sh('xcrun', ['simctl', 'launch', target, APP_ID]);
  }
  console.log(`✓ launched ${APP_ID} on ${platform}; waiting for its self-test (the first bundle takes a while)`);

  const report = await waitFor(
    'the self-test report',
    async () => {
      const res = await fetch(`${SERVER}/dev/report`, { headers: { authorization: 'Bearer selftest' } });
      return res.ok ? res.json() : null;
    },
    300_000,
  );
  for (const s of report.steps) console.log(`${s.ok ? '✓' : '✗'} ${s.name} (${s.ms} ms)${s.detail ? `: ${s.detail}` : ''}`);
  ok = report.ok;
  console.log(ok ? `✓ self-test passed on ${report.platform}` : `✗ self-test failed on ${report.platform}`);
} catch (err) {
  console.log(`✗ ${err.message}`);
  console.log('--- server output\n' + serverLog.join('').slice(-3000));
  console.log('--- Metro output\n' + metroLog.join('').slice(-3000));
} finally {
  for (const stop of stops.reverse()) stop();
  rmSync(dir, { recursive: true, force: true });
}
process.exit(ok ? 0 : 1);
