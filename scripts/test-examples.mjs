// Installs the examples from packed packages, as a user would, and checks them:
// - web-todo, and the same app on Zustand, Jotai and TanStack Query: type-check, build, then drive each in
//   headless Chrome against the example server (online write, offline write, back online, reload);
// - expo-todo: type-check and bundle the JavaScript for iOS and Android (no native build);
// - starter: installs the published packages from npm, as its users do. Type-check, bundle, and
//   run its self-test (the checks the app runs on a phone) in Node against the starter server.
// Usage: npm run build && node scripts/test-examples.mjs [web] [web-zustand] [web-jotai] [web-tanstack-query] [expo] [starter]
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openChrome } from './lib/chrome.mjs';
import { run, serve } from './lib/processes.mjs';
import { ROOT } from './lib/packages.mjs';

const args = process.argv.slice(2);
const which = args.length ? args : ['web', 'web-zustand', 'web-jotai', 'web-tanstack-query', 'expo', 'starter'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SERVER_PORT = 8787;
const WEB_PORT = 5199;

async function pullFromServer() {
  const res = await fetch(`http://localhost:${SERVER_PORT}/sync/pull`, {
    method: 'POST',
    headers: { authorization: 'Bearer demo', 'content-type': 'application/json' },
    body: JSON.stringify({ protocol: 1, schemaVersion: 1, clientId: '00000000-0000-7000-8000-000000000001', cursor: null, limit: 1000 }),
  });
  return JSON.stringify(await res.json());
}

async function testWeb(example = 'web-todo', label = 'web') {
  const dir = join(ROOT, 'examples', example);
  run('npm', ['install', '--no-audit', '--no-fund'], dir);
  run('npm', ['run', 'build'], dir);
  const stops = [];
  let page = null;
  try {
    rmSync(join(ROOT, 'examples', 'server', 'sync.db'), { force: true });
    stops.push(await serve('node', ['examples/server/server.mjs'], ROOT, `http://localhost:${SERVER_PORT}/sync/pull`, { PORT: String(SERVER_PORT) }));
    stops.push(await serve('npx', ['vite', 'preview', '--port', String(WEB_PORT), '--strictPort'], dir, `http://localhost:${WEB_PORT}/`));
    page = await openChrome(`http://localhost:${WEB_PORT}/`, { port: 9333 });
    const text = () => page.evaluate('document.body.innerText');
    const until = async (test, what, ms = 15000) => {
      const end = Date.now() + ms;
      let t = '';
      while (Date.now() < end) {
        t = await text().catch(() => '');
        if (test(t)) return t;
        await sleep(200);
      }
      throw new Error(`waited for ${what}; the page shows ${JSON.stringify(t)}`);
    };
    const onServer = async (title, ms = 15000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if ((await pullFromServer()).includes(title)) return true;
        await sleep(250);
      }
      return false;
    };
    const add = (title) =>
      page.evaluate(`(() => {
        const input = document.querySelector('input[placeholder]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(title)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.form.requestSubmit();
      })()`);
    const toggleOffline = () => page.evaluate(`document.querySelector('label input').click()`);
    const stamp = Date.now();

    await until((t) => t.includes('Online, all synced'), 'the app to load and sync');
    console.log(`✓ ${label}: loads and syncs`);
    await add(`online ${stamp}`);
    await until((t) => t.includes(`online ${stamp}`), 'the new todo');
    if (!(await onServer(`online ${stamp}`))) throw new Error('a todo added online never reached the server');
    await until((t) => t.includes('all synced'), 'the status to say synced');
    console.log(`✓ ${label}: a todo added online reaches the server`);
    await toggleOffline();
    await add(`offline ${stamp}`);
    await until((t) => t.includes(`offline ${stamp}`) && t.includes('Offline, 1 to sync'), 'the offline todo to wait');
    await sleep(1500);
    if (await onServer(`offline ${stamp}`, 1)) throw new Error('a todo reached the server while offline');
    console.log(`✓ ${label}: offline, a todo shows at once and waits`);
    await toggleOffline();
    if (!(await onServer(`offline ${stamp}`))) throw new Error('the offline todo never reached the server');
    await until((t) => t.includes('all synced'), 'the status to say synced');
    console.log(`✓ ${label}: back online, it syncs`);
    await page.reload();
    await until((t) => t.includes(`online ${stamp}`) && t.includes(`offline ${stamp}`), 'the todos after a reload');
    console.log(`✓ ${label}: still there after a reload`);
  } finally {
    await page?.close();
    for (const stop of stops.reverse()) stop();
  }
}

function testExpo() {
  const dir = join(ROOT, 'examples', 'expo-todo');
  const out = mkdtempSync(join(tmpdir(), 'syncline-expo-export-'));
  try {
    run('npm', ['install', '--no-audit', '--no-fund'], dir);
    run('npm', ['run', 'typecheck'], dir);
    run('npx', ['expo', 'export', '--platform', 'ios', '--platform', 'android', '--output-dir', out], dir);
    console.log('✓ expo: type-checks and bundles for iOS and Android');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

async function testStarter() {
  const app = join(ROOT, 'starter', 'app');
  const server = join(ROOT, 'starter', 'server');
  const out = mkdtempSync(join(tmpdir(), 'syncline-starter-'));
  const port = 8788;
  run('npm', ['install', '--no-audit', '--no-fund'], server);
  run('npm', ['install', '--no-audit', '--no-fund'], app);
  run('npm', ['run', 'typecheck'], app);
  run('npx', ['expo', 'export', '--platform', 'ios', '--platform', 'android', '--output-dir', join(out, 'export')], app);
  console.log('✓ starter: type-checks and bundles for iOS and Android');
  const stop = await serve('node', ['--no-warnings', 'server.mjs'], server, `http://localhost:${port}/sync/pull`, { PORT: String(port), DB: join(out, 'sync.db') });
  try {
    run('node', ['--experimental-strip-types', '--no-warnings', 'scripts/selftest.ts', `http://localhost:${port}`], app);
    console.log('✓ starter: the self-test passes against the starter server');
  } finally {
    stop();
    rmSync(out, { recursive: true, force: true });
  }
}

if (which.some((name) => name !== 'starter')) run('node', ['scripts/pack.mjs'], ROOT);
let failed = false;
for (const name of which) {
  try {
    if (name === 'web') await testWeb();
    else if (name === 'web-zustand') await testWeb('web-todo-zustand', 'web-zustand');
    else if (name === 'web-jotai') await testWeb('web-todo-jotai', 'web-jotai');
    else if (name === 'web-tanstack-query') await testWeb('web-todo-tanstack-query', 'web-tanstack-query');
    else if (name === 'expo') testExpo();
    else if (name === 'starter') await testStarter();
    else throw new Error(`unknown example ${name}`);
  } catch (err) {
    failed = true;
    console.log(`✗ ${name}: ${err.message}`);
  }
}
console.log(failed ? '✗ examples' : '✓ examples');
process.exit(failed ? 1 : 0);
