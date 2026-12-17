// Check @dukodevs/syncline-tanstack-query against real TanStack Query 5, with React 18 and 19, each installed in its own folder
// under compat/tanstack-query/, so the repo itself needs no TanStack Query. Run `npm run build` first.
// Usage: node scripts/compat-tanstack-query.mjs [r18|r19] [--no-install]
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './lib/packages.mjs';

const args = process.argv.slice(2);
const only = args.filter((a) => !a.startsWith('--'));
const failed = [];

function run(cwd, command, argv) {
  return spawnSync(command, argv, { cwd, stdio: 'inherit', shell: process.platform === 'win32' && command === 'npm' }).status === 0;
}

for (const variant of only.length ? only : ['r18', 'r19']) {
  const dir = join(ROOT, 'compat', 'tanstack-query', variant);
  console.log(`\n== ${variant}`);
  rmSync(join(dir, 'build'), { recursive: true, force: true });
  const ok =
    (args.includes('--no-install') || run(dir, 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'])) &&
    run(dir, process.execPath, [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', '.']) &&
    run(dir, process.execPath, ['--test', join('build', 'compat', 'tanstack-query', 'test', 'query.test.js')]);
  if (!ok) failed.push(variant);
}
console.log(failed.length ? `✗ TanStack Query compatibility: ${failed.join(', ')}` : '✓ TanStack Query compatibility');
if (failed.length) process.exitCode = 1;
