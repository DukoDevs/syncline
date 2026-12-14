// Renders docs/social-card.png (1200 x 630): the preview image shown when the documentation or the
// repository is shared on LinkedIn, X, Slack and the like. Headless Chrome, no dependencies.
// Usage: node scripts/social-card.mjs
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openChrome } from './lib/chrome.mjs';
import { ROOT } from './lib/packages.mjs';

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    background: radial-gradient(circle at 85% 15%, #2b6be6 0, transparent 45%), linear-gradient(135deg, #0b1220 0%, #111b33 60%, #13254d 100%); color: #e8eefc; padding: 72px 80px; }
  .kicker { font-size: 26px; letter-spacing: .18em; text-transform: uppercase; color: #8fb3ff; font-weight: 600; }
  h1 { font-size: 118px; letter-spacing: -.03em; margin: 18px 0 14px; font-weight: 800; color: #fff; }
  p { font-size: 40px; line-height: 1.3; color: #c9d6f2; max-width: 980px; }
  .tags { position: absolute; left: 80px; bottom: 64px; display: flex; gap: 14px; }
  .tag { font-size: 25px; padding: 10px 20px; border-radius: 999px; background: rgba(143,179,255,.14); border: 1px solid rgba(143,179,255,.35); color: #dbe6ff; }
  .npm { position: absolute; right: 80px; top: 76px; font: 600 24px ui-monospace, Menlo, monospace; color: #8fb3ff; }
</style></head><body>
  <div class="kicker">Open source · MIT</div>
  <div class="npm">@dukodevs/syncline</div>
  <h1>Syncline</h1>
  <p>Offline-first data sync for React Native and the web. Works with any backend.</p>
  <div class="tags"><span class="tag">Redux Toolkit</span><span class="tag">iOS · Android · Web</span><span class="tag">SQLite · IndexedDB</span><span class="tag">Zero dependencies</span></div>
</body></html>`;

const dir = mkdtempSync(join(tmpdir(), 'syncline-card-'));
const file = join(dir, 'card.html');
writeFileSync(file, html);
const page = await openChrome(pathToFileURL(file).href, { port: 9335, width: 1200, height: 630 });
try {
  await new Promise((r) => setTimeout(r, 800));
  writeFileSync(join(ROOT, 'docs', 'social-card.png'), await page.screenshot());
  console.log('wrote docs/social-card.png');
} finally {
  await page.close();
  rmSync(dir, { recursive: true, force: true });
}
