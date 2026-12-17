// Check @dukodevs/syncline-jotai against real Jotai versions, each installed in its own folder
// under compat/jotai/, so the repo itself needs no Jotai. Run `npm run build` first.
// Usage: node scripts/compat-jotai.mjs [j2|j3] [--no-install]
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

for (const variant of only.length ? only : ['j2', 'j3']) {
  const dir = join(ROOT, 'compat', 'jotai', variant);
  console.log(`\n== ${variant}`);
  rmSync(join(dir, 'build'), { recursive: true, force: true });
  const ok =
    (args.includes('--no-install') || run(dir, 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'])) &&
    run(dir, process.execPath, [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', '.']) &&
    run(dir, process.execPath, ['--test', join('build', 'compat', 'jotai', 'test', 'jotai.test.js')]);
  if (!ok) failed.push(variant);
}
console.log(failed.length ? `✗ Jotai compatibility: ${failed.join(', ')}` : '✓ Jotai compatibility');
if (failed.length) process.exitCode = 1;
