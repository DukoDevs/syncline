// Check @dukodevs/syncline-zustand against real Zustand versions, each installed in its own folder
// under compat/zustand/, so the repo itself needs no Zustand. Run `npm run build` first.
// Usage: node scripts/compat-zustand.mjs [z4|z5] [--no-install]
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

for (const variant of only.length ? only : ['z4', 'z5']) {
  const dir = join(ROOT, 'compat', 'zustand', variant);
  console.log(`\n== ${variant}`);
  rmSync(join(dir, 'build'), { recursive: true, force: true });
  const ok =
    (args.includes('--no-install') || run(dir, 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'])) &&
    run(dir, process.execPath, [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', '.']) &&
    run(dir, process.execPath, ['--test', join('build', 'compat', 'zustand', 'test', 'zustand.test.js')]);
  if (!ok) failed.push(variant);
}
console.log(failed.length ? `✗ Zustand compatibility: ${failed.join(', ')}` : '✓ Zustand compatibility');
if (failed.length) process.exitCode = 1;
