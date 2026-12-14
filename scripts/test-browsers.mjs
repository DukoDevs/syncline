// Run the IndexedDB adapter in real browsers (compat/browser/README.md). Run `npm run build` first.
// Usage: node scripts/test-browsers.mjs [chrome] [firefox] [ios[=<simulator udid>]] [--kills 5]
//   CHROME and FIREFOX may hold the path of the browser to use.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { createHttpHandler, createSyncServer } from '@dukodevs/syncline-server';
import { bearerUser } from '../test/support/http-server.mjs';
import { ROOT } from './lib/packages.mjs';

const args = process.argv.slice(2);
const kills = args.includes('--kills') ? Number(args[args.indexOf('--kills') + 1]) : 5;
const wanted = args.filter((a) => /^(chrome|firefox|ios(=.+)?)$/.test(a));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PATHS = {
  chrome: [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'],
  firefox: [process.env.FIREFOX, '/Applications/Firefox.app/Contents/MacOS/firefox', '/usr/bin/firefox'],
};

/** Starts a browser with its own empty profile. stop() kills it without warning. */
function desktop(kind) {
  const binary = PATHS[kind].find((p) => p && existsSync(p));
  if (!binary) throw new Error(`${kind} not found; set ${kind.toUpperCase()} to its path`);
  const profile = mkdtempSync(join(tmpdir(), `syncline-${kind}-`));
  if (kind === 'firefox') writeFileSync(join(profile, 'user.js'), 'user_pref("browser.shell.checkDefaultBrowser", false);\nuser_pref("toolkit.startup.max_resumed_crashes", -1);\nuser_pref("browser.sessionstore.resume_from_crash", false);\nuser_pref("datareporting.policy.dataSubmissionEnabled", false);\n');
  let child = null;
  return {
    start(url) {
      const flags = kind === 'chrome' ? ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', url] : ['--headless', '--no-remote', '--profile', profile, url];
      // Its own process group, so that killing it takes the helper processes along.
      child = spawn(binary, flags, { stdio: 'ignore', detached: true });
    },
    async stop() {
      if (!child) return;
      const gone = new Promise((r) => child.once('exit', r));
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // already gone
      }
      await gone;
      // Helper processes may outlive the main one: wait, so that two browsers never share a profile.
      for (let i = 0; i < 100; i++) {
        try {
          process.kill(-child.pid, 0);
        } catch {
          break;
        }
        await sleep(50);
      }
      child = null;
      if (kind === 'firefox') for (const f of ['lock', '.parentlock']) rmSync(join(profile, f), { force: true });
    },
    cleanup: () => rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  };
}

/** Safari in an iOS simulator. Boots one if needed and leaves it as it was. */
function ios(udid) {
  const simctl = (...a) => spawnSync('xcrun', ['simctl', ...a], { encoding: 'utf8' });
  const devices = Object.values(JSON.parse(simctl('list', 'devices', 'available', '--json').stdout).devices).flat();
  const device = devices.find((d) => (udid ? d.udid === udid : d.state === 'Booted' && d.name.startsWith('iPhone'))) ?? devices.filter((d) => d.name.startsWith('iPhone')).pop();
  if (!device) throw new Error('no iOS simulator found');
  const booted = device.state === 'Booted';
  if (!booted) simctl('boot', device.udid);
  simctl('bootstatus', device.udid);
  return {
    start: (url) => simctl('openurl', device.udid, url),
    async stop() {
      simctl('terminate', device.udid, 'com.apple.mobilesafari');
    },
    cleanup() {
      if (!booted) simctl('shutdown', device.udid);
    },
  };
}

const TYPES = { '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.map': 'application/json' };
const PACKAGES = { '@dukodevs/syncline/testing': 'core/dist/esm/testing.js', '@dukodevs/syncline': 'core/dist/esm/index.js', '@dukodevs/syncline-storage-indexeddb': 'storage-indexeddb/dist/esm/index.js' };

/** Serves the page, the packages and a sync server, and hands posted results to `waitFor`. */
async function serve() {
  let sync;
  const posted = new Map();
  const state = { acked: 0, run: '' };
  const reset = () => (sync = createSyncServer({ collections: { todos: {} } }));
  reset();
  const http = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path.startsWith('/sync/')) {
      req.url = req.url.slice('/sync'.length);
      return createHttpHandler(sync, { authenticate: bearerUser })(req, res);
    }
    if (req.method === 'POST') {
      let text = '';
      for await (const chunk of req) text += chunk;
      const body = JSON.parse(text);
      res.setHeader('content-type', 'application/json');
      if ((body.run ?? '') !== state.run) return res.end('{}'); // an old tab that the browser reopened
      if (path === '/reset') reset();
      if (path === '/ack') state.acked = body.generation;
      if (path === '/records') {
        const records = (await sync.records()).filter((r) => !r.deleted).map((r) => ({ ...r.fields, id: r.id }));
        return res.end(JSON.stringify(records.sort((a, b) => (a.id < b.id ? -1 : 1))));
      }
      res.end('{}');
      posted.get(path)?.(body);
      return;
    }
    if (path === '/' || path === '/sender.html') {
      res.setHeader('content-type', TYPES['.html']);
      return res.end(`<!doctype html><meta charset="utf-8"><title>Syncline</title><body><script type="module" src="${path === '/' ? '/page.js' : '/sender.js'}"></script></body>`);
    }
    const file = path.startsWith('/packages/') ? join(ROOT, normalize(path)) : join(ROOT, 'compat', 'browser', normalize(path));
    if (!TYPES[extname(file)] || !existsSync(file)) return res.writeHead(404).end();
    res.setHeader('content-type', TYPES[extname(file)]);
    // Workers have no import maps, so point package names at the built files here.
    res.end(readFileSync(file, 'utf8').replace(/(from\s+|import\s+)'(@dukodevs\/syncline[a-z/-]*)'/g, (_, word, name) => `${word}'/packages/${PACKAGES[name]}'`));
  });
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  return {
    url: `http://localhost:${http.address().port}`,
    state,
    waitFor: (path, ms) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`the browser sent nothing to ${path} in ${ms / 1000} s`)), ms);
        posted.set(path, (body) => (clearTimeout(timer), posted.delete(path), resolve(body)));
      }),
    close: () => (http.closeAllConnections?.(), http.close()),
  };
}

async function testBrowser(browser) {
  const site = await serve();
  let failures = 0;
  const line = (name, error, note = '') => {
    if (error) failures++;
    console.log(`${error ? '✗' : '✓'} ${name}${note ? ` (${note})` : ''}${error ? `\n    ${error}` : ''}`);
  };
  try {
    const results = site.waitFor('/results', 300_000);
    browser.start(`${site.url}/`);
    const { results: all, agent } = await results;
    console.log(`  ${agent}`);
    for (const r of all) line(r.name, r.error, `${r.ms} ms`);
    await browser.stop();

    let previous = null;
    for (let i = 1; i <= kills; i++) {
      const started = site.waitFor('/ack', 60_000);
      site.state.run = `crash-${i}`;
      browser.start(`${site.url}/?mode=crash&run=${site.state.run}`);
      const { generation: first } = await started;
      // Chrome sometimes deletes a site's whole IndexedDB folder when it is killed (about one round in
      // twenty on macOS). Our code cannot do that, and the engine handles it as a new device, so it is
      // reported but does not fail. Losing only some acknowledged commits does.
      const discarded = previous !== null && previous > 0 && first === 0;
      if (discarded) console.log(`⚠ round ${i}: the browser discarded the whole database (the last check found ${previous})`);
      const lost = previous !== null && first !== previous && !discarded ? `the last check found ${previous}, the next start found ${first}` : null;
      await site.waitFor('/ack', 60_000); // at least one write, however slow the machine is
      await sleep(Math.random() * 1200);
      await browser.stop();
      await sleep(300);
      const { acked } = site.state;
      const found = site.waitFor('/crash-state', 60_000);
      site.state.run = `check-${i}`;
      browser.start(`${site.url}/?mode=check&run=${site.state.run}`);
      const { generation, rows } = await found;
      await browser.stop();
      previous = generation;
      const whole = rows.length === 20 && rows.every((g) => g === generation);
      const kept = generation >= acked && generation <= acked + 1;
      line(`killed while writing, ${i} of ${kills}`, !whole ? `a transaction was cut in half: meta ${generation}, rows ${rows}` : !kept ? `${acked} was acknowledged, found ${generation}` : acked === first ? 'nothing was written before the kill' : lost, `${acked - first} transactions, then all rows at ${generation}`);
    }
  } catch (err) {
    line('run', String(err.message));
  } finally {
    await browser.stop();
    browser.cleanup();
    site.close();
  }
  return failures;
}

let failures = 0;
for (const name of wanted.length ? wanted : ['chrome']) {
  console.log(`\n== ${name}`);
  const [kind, udid] = name.split('=');
  failures += await testBrowser(kind === 'ios' ? ios(udid) : desktop(kind));
}
console.log(failures ? `✗ browsers: ${failures} failed` : '✓ browsers');
process.exit(failures ? 1 : 0);
