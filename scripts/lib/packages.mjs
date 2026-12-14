// Shared helpers for repo scripts. Node built-ins only, Node 18+.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The npm scope every package is published under. */
export const SCOPE = '@dukodevs';

/** The published name of the package in packages/<dir>: core is the main package, the rest are prefixed. */
export function packageName(dir) {
  return dir === 'core' ? `${SCOPE}/syncline` : `${SCOPE}/syncline-${dir}`;
}

/** Whether `name` is one of ours (a peer that must match the version exactly). */
export const isOwnPackage = (name) => name === `${SCOPE}/syncline` || name.startsWith(`${SCOPE}/syncline-`);

/** Every workspace package, sorted by folder name. */
export function listPackages() {
  const base = join(ROOT, 'packages');
  return readdirSync(base)
    .filter((d) => existsSync(join(base, d, 'package.json')))
    .sort()
    .map((dir) => {
      const path = join(base, dir);
      return { dir, path, json: JSON.parse(readFileSync(join(path, 'package.json'), 'utf8')) };
    });
}

/** Recursively list files under `dir` that match `test`. Avoids `readdirSync({ recursive })`, which needs Node 20. */
export function walk(dir, test, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, test, out);
    else if (test(p)) out.push(p);
  }
  return out;
}

/** Print failures and exit non-zero, or print the success line. */
export function report(label, failures) {
  if (failures.length) {
    console.error(`✗ ${label}`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(`✓ ${label}`);
}
