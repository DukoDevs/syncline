// Run the native SQLite adapter in a real React Native app (compat/native/README.md). Run
// `npm run build` first. Needs Xcode and CocoaPods, or the Android SDK with a running emulator.
// Usage: node scripts/test-native.mjs ios|android [--rn 0.89.0] [--device <udid or serial>] [--dir <folder>] [--kills 5] [--op-sqlite]
// --op-sqlite also checks the recipe for that library.
// The app is generated outside the repo and kept for the next run. Delete the folder to start over.
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './lib/packages.mjs';

const PORT = 8099; // also in compat/native/App.js
const CLI = '@react-native-community/cli@21.1.2';
const args = process.argv.slice(2);
const platform = args[0];
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const rn = opt('rn', '0.89.0');
const OP_SQLITE = '@op-engineering/op-sqlite@19.0.7';
const withOpSqlite = args.includes('--op-sqlite');
const kills = Number(opt('kills', '5'));
const app = opt('dir', join(tmpdir(), `syncline-native-${rn}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!['ios', 'android'].includes(platform)) {
  console.error('Usage: node scripts/test-native.mjs ios|android [--rn <version>] [--device <id>] [--dir <folder>] [--kills <n>]');
  process.exit(1);
}

function run(command, argv, { cwd = app, quiet = false, env = {} } = {}) {
  console.log(`$ ${command} ${argv.join(' ')}`);
  const r = spawnSync(command, argv, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, ...env } });
  if (r.status !== 0) {
    if (quiet) return null;
    const output = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ?? ''}`;
    const errors = output.split('\n').filter((l) => /error[: ]|FAILED|What went wrong/i.test(l));
    console.error(`${errors.slice(0, 30).join('\n')}\n…\n${output.slice(-3000)}`);
    process.exit(1);
  }
  return r.stdout;
}

function createApp() {
  if (!existsSync(join(app, 'package.json'))) {
    run('npx', ['--yes', CLI, 'init', 'SynclineTest', '--version', rn, '--directory', app, '--pm', 'npm', '--skip-git-init', '--install-pods', 'false'], { cwd: ROOT });
    // Release builds of the template may not use plain http, which this test does.
    const manifest = join(app, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/\s+android:usesCleartextTraffic="[^"]*"/, '').replace('<application', '<application android:usesCleartextTraffic="true"'));
  }
  // React Native 0.76 looks for every file in a retired snapshot repository first, which takes hours.
  const gradle = join(app, 'android', 'build.gradle');
  const skip = "allprojects { repositories.configureEach { r -> if (r instanceof MavenArtifactRepository && r.url.toString().contains('oss.sonatype.org')) r.content { includeGroup('none') } } }\n";
  if (!readFileSync(gradle, 'utf8').includes(skip)) appendFileSync(gradle, `\n${skip}`);
  // Install what npm would publish, not links into the repo.
  const packs = join(app, 'packs');
  rmSync(packs, { recursive: true, force: true });
  mkdirSync(packs);
  for (const dir of ['core', 'storage-sqlite']) run('npm', ['pack', '--pack-destination', packs], { cwd: join(ROOT, 'packages', dir) });
  for (const name of ['syncline', 'syncline-storage-sqlite']) rmSync(join(app, 'node_modules', '@dukodevs', name), { recursive: true, force: true });
  run('npm', ['install', '--no-audit', '--no-fund', '--force', ...readdirSync(packs).map((f) => `./packs/${f}`), ...(withOpSqlite ? [OP_SQLITE] : [])]);
  for (const f of ['App.tsx', 'App.js']) rmSync(join(app, f), { force: true });
  copyFileSync(join(ROOT, 'compat', 'native', 'App.js'), join(app, 'App.js'));
  if (withOpSqlite) copyFileSync(join(ROOT, 'compat', 'native', 'recipes', 'op-sqlite.ts'), join(app, 'op-sqlite.ts'));
  writeFileSync(join(app, 'recipes.js'), withOpSqlite ? "import { opSqliteStorage } from './op-sqlite';\nexport const recipes = { 'op-sqlite recipe': opSqliteStorage };\n" : 'export const recipes = {};\n');
}

function iosTarget() {
  const simctl = (...a) => run('xcrun', ['simctl', ...a], { cwd: ROOT, quiet: true });
  const devices = Object.values(JSON.parse(simctl('list', 'devices', 'available', '--json')).devices).flat();
  const wanted = opt('device', null);
  const device = devices.find((d) => (wanted ? d.udid === wanted : d.state === 'Booted' && d.name.startsWith('iPhone'))) ?? devices.filter((d) => d.name.startsWith('iPhone')).pop();
  const id = 'org.reactjs.native.example.SynclineTest';
  return {
    install() {
      run('pod', ['install'], { cwd: join(app, 'ios'), env: { LANG: 'en_US.UTF-8' } });
      run('xcodebuild', ['-workspace', 'SynclineTest.xcworkspace', '-scheme', 'SynclineTest', '-configuration', 'Release', '-sdk', 'iphonesimulator', '-destination', `id=${device.udid}`, '-derivedDataPath', 'build', '-quiet'], { cwd: join(app, 'ios') });
      if (device.state !== 'Booted') simctl('boot', device.udid);
      simctl('bootstatus', device.udid);
      simctl('uninstall', device.udid, id);
      simctl('install', device.udid, join(app, 'ios', 'build', 'Build', 'Products', 'Release-iphonesimulator', 'SynclineTest.app'));
    },
    start: () => simctl('launch', device.udid, id),
    kill: () => simctl('terminate', device.udid, id), // SIGKILL
    cleanup: () => device.state !== 'Booted' && simctl('shutdown', device.udid),
  };
}

function androidTarget() {
  const sdk = process.env.ANDROID_HOME ?? join(homedir(), 'Library', 'Android', 'sdk');
  const serial = opt('device', null);
  const adb = (...a) => run(join(sdk, 'platform-tools', 'adb'), [...(serial ? ['-s', serial] : []), ...a], { cwd: ROOT, quiet: true });
  const id = 'com.synclinetest';
  return {
    install() {
      const abi = adb('shell', 'getprop', 'ro.product.cpu.abi')?.trim();
      if (!abi) throw new Error('no Android device or emulator is connected');
      run('./gradlew', ['assembleRelease', '--console=plain', `-PreactNativeArchitectures=${abi}`], { cwd: join(app, 'android'), env: { ANDROID_HOME: sdk } });
      adb('uninstall', id);
      if (adb('install', '-r', join(app, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')) === null) throw new Error('install failed');
      adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);
    },
    start: () => adb('shell', 'am', 'start', '-n', `${id}/.MainActivity`),
    kill: () => adb('shell', 'am', 'force-stop', id), // SIGKILL
    cleanup: () => adb('reverse', '--remove', `tcp:${PORT}`),
  };
}

/** Answers the app's question what to do, and hands posted results to `waitFor`. */
async function serve() {
  const posted = new Map();
  const state = { mode: 'run', acked: 0 };
  const http = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET') return res.end(JSON.stringify({ mode: state.mode }));
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    if (req.url === '/ack') state.acked = body.generation;
    res.end('{}');
    posted.get(req.url)?.(body);
  });
  await new Promise((resolve, reject) => http.once('error', reject).listen(PORT, '127.0.0.1', resolve));
  return {
    state,
    waitFor: (path, ms) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`the app sent nothing to ${path} in ${ms / 1000} s`)), ms);
        posted.set(path, (body) => (clearTimeout(timer), posted.delete(path), resolve(body)));
      }),
    close: () => (http.closeAllConnections?.(), http.close()),
  };
}

createApp();
const target = platform === 'ios' ? iosTarget() : androidTarget();
target.install();
const site = await serve();
let failures = 0;
const line = (name, error, note = '') => {
  if (error) failures++;
  console.log(`${error ? '✗' : '✓'} ${name}${note ? ` (${note})` : ''}${error ? `\n    ${error}` : ''}`);
};
try {
  const results = site.waitFor('/results', 300_000);
  target.start();
  const { results: all, notes, agent } = await results;
  console.log(`\n  ${agent}`);
  for (const r of all) line(r.name, r.error, `${r.ms} ms`);
  console.log(`  ${JSON.stringify(notes)}`);
  target.kill();

  let previous = null;
  for (let i = 1; i <= kills; i++) {
    site.state.mode = 'crash';
    const started = site.waitFor('/ack', 60_000);
    target.start();
    const { generation: first } = await started;
    const lost = previous !== null && first !== previous ? `the last check found ${previous}, the next start found ${first}` : null;
    await site.waitFor('/ack', 60_000); // at least one write, however slow the device is
    await sleep(Math.random() * 1500);
    target.kill();
    await sleep(500);
    const { acked } = site.state;
    site.state.mode = 'check';
    const found = site.waitFor('/crash-state', 60_000);
    target.start();
    const { generation, rows } = await found;
    target.kill();
    previous = generation;
    const whole = rows.length === 20 && rows.every((g) => g === generation);
    const kept = generation >= acked && generation <= acked + 1;
    line(`killed while writing, ${i} of ${kills}`, !whole ? `a transaction was cut in half: meta ${generation}, rows ${rows}` : !kept ? `${acked} was acknowledged, found ${generation}` : acked === first ? 'nothing was written before the kill' : lost, `${acked - first} transactions, then all rows at ${generation}`);
  }
} catch (err) {
  line('run', String(err.message));
} finally {
  target.cleanup();
  site.close();
}
console.log(failures ? `✗ ${platform}: ${failures} failed` : `✓ ${platform}`);
process.exit(failures ? 1 : 0);
