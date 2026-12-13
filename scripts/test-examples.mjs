// Installs the examples from packed packages, as a user would, and checks them:
// - web-todo: type-check, build, then drive it in headless Chrome against the example server
//   (online write, offline write, back online, reload);
// - expo-todo: type-check and bundle the JavaScript for iOS and Android (no native build).
// Usage: npm run build && node scripts/test-examples.mjs [web] [expo]
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './lib/packages.mjs';

const args = process.argv.slice(2);
const which = args.length ? args : ['web', 'expo'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const SERVER_PORT = 8787;
const WEB_PORT = 5199;
const DEBUG_PORT = 9333;

function run(command, argv, cwd) {
  console.log(`$ ${command} ${argv.join(' ')}`);
  const r = spawnSync(command, argv, { cwd, stdio: 'inherit', env: { ...process.env, CI: '1' } });
  if (r.status !== 0) throw new Error(`${command} ${argv.join(' ')} failed`);
}

/** Start a long-running process and wait until `url` answers. */
async function serve(command, argv, cwd, url, env = {}) {
  const child = spawn(command, argv, { cwd, stdio: 'ignore', detached: true, env: { ...process.env, ...env } });
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(url, { method: 'POST' });
      return () => process.kill(-child.pid, 'SIGKILL');
    } catch {
      await sleep(200);
    }
  }
  process.kill(-child.pid, 'SIGKILL');
  throw new Error(`${url} did not answer`);
}

/** A page in headless Chrome, driven over the DevTools protocol with Node's own WebSocket. */
async function openChrome(url) {
  if (!CHROME) throw new Error('Chrome not found; set CHROME to its path');
  const profile = mkdtempSync(join(tmpdir(), 'syncline-examples-'));
  const chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${DEBUG_PORT}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore', detached: true });
  let ws = null;
  for (let i = 0; i < 100 && !ws; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()).find((t) => t.type === 'page');
      if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch {
      await sleep(200);
    }
  }
  if (!ws) throw new Error('could not connect to Chrome');
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error.message));
    else w.resolve(m.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => (waiting.set(++id, { resolve, reject }), ws.send(JSON.stringify({ id, method, params }))));
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.navigate', { url });
  return {
    evaluate,
    reload: () => send('Page.reload'),
    async close() {
      ws.close();
      process.kill(-chrome.pid, 'SIGKILL');
      await sleep(300);
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

async function pullFromServer() {
  const res = await fetch(`http://localhost:${SERVER_PORT}/sync/pull`, {
    method: 'POST',
    headers: { authorization: 'Bearer demo', 'content-type': 'application/json' },
    body: JSON.stringify({ protocol: 1, schemaVersion: 1, clientId: '00000000-0000-7000-8000-000000000001', cursor: null, limit: 1000 }),
  });
  return JSON.stringify(await res.json());
}

async function testWeb() {
  const dir = join(ROOT, 'examples', 'web-todo');
  run('npm', ['install', '--no-audit', '--no-fund'], dir);
  run('npm', ['run', 'build'], dir);
  const stops = [];
  let page = null;
  try {
    rmSync(join(ROOT, 'examples', 'server', 'sync.db'), { force: true });
    stops.push(await serve('node', ['examples/server/server.mjs'], ROOT, `http://localhost:${SERVER_PORT}/sync/pull`, { PORT: String(SERVER_PORT) }));
    stops.push(await serve('npx', ['vite', 'preview', '--port', String(WEB_PORT), '--strictPort'], dir, `http://localhost:${WEB_PORT}/`));
    page = await openChrome(`http://localhost:${WEB_PORT}/`);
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
    console.log('✓ web: loads and syncs');
    await add(`online ${stamp}`);
    await until((t) => t.includes(`online ${stamp}`), 'the new todo');
    if (!(await onServer(`online ${stamp}`))) throw new Error('a todo added online never reached the server');
    await until((t) => t.includes('all synced'), 'the status to say synced');
    console.log('✓ web: a todo added online reaches the server');
    await toggleOffline();
    await add(`offline ${stamp}`);
    await until((t) => t.includes(`offline ${stamp}`) && t.includes('Offline, 1 to sync'), 'the offline todo to wait');
    await sleep(1500);
    if (await onServer(`offline ${stamp}`, 1)) throw new Error('a todo reached the server while offline');
    console.log('✓ web: offline, a todo shows at once and waits');
    await toggleOffline();
    if (!(await onServer(`offline ${stamp}`))) throw new Error('the offline todo never reached the server');
    await until((t) => t.includes('all synced'), 'the status to say synced');
    console.log('✓ web: back online, it syncs');
    await page.reload();
    await until((t) => t.includes(`online ${stamp}`) && t.includes(`offline ${stamp}`), 'the todos after a reload');
    console.log('✓ web: still there after a reload');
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

run('node', ['scripts/pack.mjs'], ROOT);
let failed = false;
for (const name of which) {
  try {
    if (name === 'web') await testWeb();
    else if (name === 'expo') testExpo();
    else throw new Error(`unknown example ${name}`);
  } catch (err) {
    failed = true;
    console.log(`✗ ${name}: ${err.message}`);
  }
}
console.log(failed ? '✗ examples' : '✓ examples');
process.exit(failed ? 1 : 0);
