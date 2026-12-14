// Records docs/demo.gif: the web example on two devices (two separate headless Chromes, so two
// separate IndexedDB databases) syncing through the example server, with one going offline.
// No dependencies: screenshots over the DevTools protocol, encoded by scripts/lib/gif.mjs.
// Usage: node scripts/demo-gif.mjs [out.gif]   (needs Chrome and Node 22.13+; uses ports 8787 and 5199)
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openChrome } from './lib/chrome.mjs';
import { decodePng, encodeGif } from './lib/gif.mjs';
import { ROOT } from './lib/packages.mjs';
import { run, serve } from './lib/processes.mjs';

const OUT = process.argv[2] ?? join(ROOT, 'docs', 'demo.gif');
const W = 420; // each device
const H = 300;
const GAP = 12;
const TOP = 30; // device names
const BOTTOM = 44; // caption
const FULL_W = W * 2 + GAP;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const captionHtml = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; background: #f2f2f5; font: 15px system-ui, sans-serif; color: #222; }
  #names { display: flex; height: ${TOP}px; align-items: center; font-weight: 600; color: #555; }
  #names div { width: ${W}px; text-align: center; } #names div + div { margin-left: ${GAP}px; }
  #gap { height: ${H}px; }
  #caption { height: ${BOTTOM}px; display: flex; align-items: center; justify-content: center; }
</style><div id="names"><div>Device A</div><div>Device B</div></div><div id="gap"></div><div id="caption"></div>`;

const dir = join(ROOT, 'examples', 'web-todo');
run('node', ['scripts/pack.mjs'], ROOT);
run('npm', ['install', '--no-audit', '--no-fund'], dir);
run('npm', ['run', 'build'], dir);
rmSync(join(ROOT, 'examples', 'server', 'sync.db'), { force: true });
const stops = [];
const pages = [];
try {
  stops.push(await serve('node', ['examples/server/server.mjs'], ROOT, 'http://localhost:8787/sync/pull'));
  stops.push(await serve('npx', ['vite', 'preview', '--port', '5199', '--strictPort'], dir, 'http://localhost:5199/'));
  const a = await openChrome('http://localhost:5199/', { port: 9334, width: W, height: H });
  pages.push(a);
  const b = await openChrome('http://localhost:5199/', { port: 9335, width: W, height: H });
  pages.push(b);
  const frame = await openChrome(`data:text/html;base64,${Buffer.from(captionHtml).toString('base64')}`, { port: 9336, width: FULL_W, height: TOP + H + BOTTOM });
  pages.push(frame);

  const text = (page) => page.evaluate('document.body.innerText');
  const until = async (page, test, what) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      if (test(await text(page).catch(() => ''))) return;
      await sleep(100);
    }
    throw new Error(`waited for ${what}`);
  };
  const frames = [];
  /** Capture both devices and the caption as one frame, shown for `ms`. */
  const shot = async (ms) => {
    const [pa, pb, pf] = await Promise.all([a.screenshot(), b.screenshot(), frame.screenshot()]).then((s) => s.map(decodePng));
    const rgb = Buffer.from(pf.rgb);
    for (const [img, left] of [
      [pa, 0],
      [pb, W + GAP],
    ])
      for (let y = 0; y < H; y++) rgb.set(img.rgb.subarray(y * W * 3, (y + 1) * W * 3), ((TOP + y) * FULL_W + left) * 3);
    frames.push({ width: FULL_W, height: TOP + H + BOTTOM, rgb, delayMs: ms });
  };
  const caption = (s) => frame.evaluate(`document.getElementById('caption').textContent = ${JSON.stringify(s)}`);
  const type = async (page, title) => {
    for (let i = 1; i <= title.length; i++) {
      await page.evaluate(`(() => {
        const input = document.querySelector('input[placeholder]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(title.slice(0, i))});
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      if (i % 2 === 0 || i === title.length) await shot(90);
    }
    await page.evaluate(`document.querySelector('input[placeholder]').form.requestSubmit()`);
  };
  const click = (page, selector) => page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const syncNow = (page) => page.evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Sync now').click()`);
  const tick = (page, title) =>
    page.evaluate(`[...document.querySelectorAll('li')].find((li) => li.textContent.includes(${JSON.stringify(title)})).querySelector('input').click()`);
  const struck = (page, title) =>
    page.evaluate(`getComputedStyle([...document.querySelectorAll('li span')].find((s) => s.textContent === ${JSON.stringify(title)})).textDecorationLine === 'line-through'`);

  await until(a, (t) => t.includes('all synced'), 'A to load');
  await until(b, (t) => t.includes('all synced'), 'B to load');

  await caption('Two devices, one account');
  await shot(1800);

  await caption('Add a todo on A: saved on the device at once, then synced');
  await type(a, 'Buy milk');
  await shot(500);
  await until(a, (t) => t.includes('Buy milk') && t.includes('all synced'), 'A to sync');
  await shot(1200);

  await caption('B syncs (after its own changes, every minute, or on demand)');
  await syncNow(b);
  await until(b, (t) => t.includes('Buy milk'), 'B to get the todo');
  await shot(1800);

  await caption('A goes offline');
  await click(a, 'label input');
  await shot(1200);
  await caption('Offline, A keeps working: changes wait in its outbox');
  await type(a, 'Call the plumber');
  await shot(500);
  await type(a, 'Pay rent');
  await until(a, (t) => t.includes('Offline, 2 to sync'), 'A to have two waiting');
  await shot(1800);

  await caption('B syncs: nothing new yet');
  await syncNow(b);
  await sleep(500);
  await shot(1600);

  await caption('A is back online and sends its outbox');
  await click(a, 'label input');
  await until(a, (t) => t.includes('Online, all synced'), 'A to sync');
  await shot(1500);

  await caption('B syncs and gets both');
  await syncNow(b);
  await until(b, (t) => t.includes('Call the plumber') && t.includes('Pay rent'), 'B to get both');
  await shot(1800);

  await caption('Tick one on B, and A sees it');
  await tick(b, 'Buy milk');
  await shot(500);
  await until(b, (t) => t.includes('all synced'), 'B to sync');
  await syncNow(a);
  const end = Date.now() + 20000;
  while (!(await struck(a, 'Buy milk')) && Date.now() < end) await sleep(100);
  if (!(await struck(a, 'Buy milk'))) throw new Error('A never saw the tick');
  await shot(3000);

  const gif = encodeGif(frames);
  writeFileSync(OUT, gif);
  console.log(`✓ ${OUT}: ${frames.length} frames, ${(gif.length / 1024).toFixed(0)} KB, ${(frames.reduce((n, f) => n + f.delayMs, 0) / 1000).toFixed(1)} s`);
} finally {
  for (const page of pages) await page.close();
  for (const stop of stops.reverse()) stop();
}
