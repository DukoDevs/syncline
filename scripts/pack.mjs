// Packs every published package into .packs/, as npm would publish it. The examples install these
// files, so they run against exactly what users would get. Run `npm run build` first.
// Usage: node scripts/pack.mjs
import { spawnSync } from 'node:child_process';
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { listPackages, ROOT } from './lib/packages.mjs';

const out = join(ROOT, '.packs');
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const { dir, path } of listPackages()) {
  const r = spawnSync('npm', ['pack', '--json', '--pack-destination', out], { cwd: path, encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(r.stderr);
    process.exit(1);
  }
  const [{ filename }] = JSON.parse(r.stdout);
  // Without the version, so that the examples' package.json does not change with each release.
  renameSync(join(out, filename), join(out, `syncline-${dir}.tgz`));
  console.log(`  .packs/syncline-${dir}.tgz`);
}
