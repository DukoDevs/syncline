// Dependency guard and package.json lint.
// Enforces ENGINEERING.md D1 (zero runtime dependencies) and the package layout every
// package must share. Usage: node scripts/check-packages.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, isOwnPackage, listPackages, packageName, report } from './lib/packages.mjs';

const failures = [];
const fail = (msg) => failures.push(msg);

// Dev tools allowed at the root. Adding one is a decision (D15): update this list in the same PR
// and say why in the PR description.
const ALLOWED_DEV_DEPENDENCIES = ['typescript'];
const EXACT_VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
if (root.dependencies && Object.keys(root.dependencies).length) fail('root: "dependencies" must be empty');
for (const [name, range] of Object.entries(root.devDependencies || {})) {
  if (!ALLOWED_DEV_DEPENDENCIES.includes(name)) fail(`root: dev dependency "${name}" is not on the allowlist in scripts/check-packages.mjs`);
  if (!EXACT_VERSION.test(range)) fail(`root: dev dependency "${name}" must be pinned to an exact version, got "${range}"`);
}

/** Extra entry points. Each also has a folder with a package.json, for tools that ignore "exports" (React Native before 0.79). */
const SUBPATHS = { core: ['sql', 'testing', 'store'] };

const entry = (file) => ({
  import: { types: `./dist/esm/${file}.d.ts`, default: `./dist/esm/${file}.js` },
  require: { types: `./dist/cjs/${file}.d.ts`, default: `./dist/cjs/${file}.js` },
});

for (const { dir, path, json: p } of listPackages()) {
  const at = `packages/${dir}`;
  const name = packageName(dir);

  // The core rule: no runtime dependencies of any kind.
  if (!p.dependencies || typeof p.dependencies !== 'object') fail(`${at}: must declare "dependencies": {}`);
  else if (Object.keys(p.dependencies).length) fail(`${at}: runtime dependencies are not allowed (found ${Object.keys(p.dependencies).join(', ')})`);
  for (const field of ['optionalDependencies', 'bundleDependencies', 'bundledDependencies', 'devDependencies']) {
    if (p[field] && Object.keys(p[field]).length) fail(`${at}: "${field}" is not allowed (dev tools live in the root package.json)`);
  }

  // Other Syncline packages are peers on the exact same version, so apps get one copy of each.
  for (const [peer, range] of Object.entries(p.peerDependencies || {})) {
    if (isOwnPackage(peer) && range !== p.version) fail(`${at}: peer "${peer}" must be "${p.version}", got "${range}"`);
  }
  for (const peer of Object.keys(p.peerDependenciesMeta || {})) {
    if (!(p.peerDependencies || {})[peer]) fail(`${at}: peerDependenciesMeta lists "${peer}", which is not a peer dependency`);
  }

  if (p.name !== name) fail(`${at}: name must be "${name}", got "${p.name}"`);
  if (p.license !== 'MIT') fail(`${at}: license must be "MIT"`);
  if (p.type !== 'module') fail(`${at}: "type" must be "module"`);
  if (p.sideEffects !== false) fail(`${at}: "sideEffects" must be false`);
  if (p.main !== './dist/cjs/index.js') fail(`${at}: "main" must be "./dist/cjs/index.js"`);
  if (p.types !== './dist/esm/index.d.ts') fail(`${at}: "types" must be "./dist/esm/index.d.ts"`);
  const subpaths = SUBPATHS[dir] || [];
  const expectedExports = { '.': entry('index'), ...Object.fromEntries(subpaths.map((s) => [`./${s}`, entry(s)])), './package.json': './package.json' };
  for (const s of subpaths) {
    const stub = JSON.parse(readFileSync(join(path, s, 'package.json'), 'utf8'));
    if (stub.main !== `../dist/cjs/${s}.js` || stub.module !== `../dist/esm/${s}.js` || stub.types !== `../dist/esm/${s}.d.ts`) fail(`${at}/${s}/package.json: must point at dist`);
    if (!p.files.includes(s)) fail(`${at}: "files" must include "${s}"`);
  }
  if (JSON.stringify(p.exports) !== JSON.stringify(expectedExports)) fail(`${at}: "exports" must match the shared layout in scripts/check-packages.mjs`);
  if (!Array.isArray(p.files) || !p.files.includes('dist')) fail(`${at}: "files" must include "dist"`);
  if (!p.repository || p.repository.directory !== at) fail(`${at}: repository.directory must be "${at}"`);
  if (!EXACT_VERSION.test(p.version || '')) fail(`${at}: version must be exact semver`);
}

report(`package rules (${listPackages().length} packages)`, failures);
