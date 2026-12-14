// Prepares a release. It changes files only: commit, tag and push are separate steps (docs/RELEASING.md).
// - sets one version in every package, in the peer ranges on our own packages and in each VERSION export;
// - makes the packages to publish public ("private" removed), except those listed in UNRELEASED;
// - adds a draft section to CHANGELOG.md from the Conventional Commit subjects since the last tag.
// Usage: node scripts/release.mjs <version>   (for example 0.1.0 or 0.2.0-next.1)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isOwnPackage, listPackages, ROOT } from './lib/packages.mjs';

/** Packages that are not ready: they stay private. */
const UNRELEASED = ['react'];

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version ?? '')) {
  console.error('Usage: node scripts/release.mjs <version>, for example 0.1.0');
  process.exit(1);
}
const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
if (git('status', '--porcelain')) {
  console.error('The working tree has changes. Commit or stash them first.');
  process.exit(1);
}

for (const { dir, path, json } of listPackages()) {
  json.version = version;
  for (const field of ['peerDependencies', 'devDependencies']) {
    for (const name of Object.keys(json[field] ?? {})) if (isOwnPackage(name)) json[field][name] = version;
  }
  if (UNRELEASED.includes(dir)) json.private = true;
  else delete json.private;
  writeFileSync(join(path, 'package.json'), `${JSON.stringify(json, null, 2)}\n`);
  const index = join(path, 'src', 'index.ts');
  const source = readFileSync(index, 'utf8');
  const updated = source.replace(/export const VERSION = '[^']*';/, `export const VERSION = '${version}';`);
  if (updated === source && !source.includes(`VERSION = '${version}'`)) throw new Error(`${index}: no VERSION export`);
  writeFileSync(index, updated);
}

const last = git('describe', '--tags', '--abbrev=0', '--match', 'v*');
const subjects = git('log', '--format=%s', last ? `${last}..HEAD` : 'HEAD').split('\n').filter(Boolean);
const groups = { Features: /^feat/, Fixes: /^fix/, Other: /./ };
let section = `## ${version} (${new Date().toISOString().slice(0, 10)})\n`;
const used = new Set();
for (const [title, test] of Object.entries(groups)) {
  const lines = subjects.filter((s) => !used.has(s) && test.test(s));
  lines.forEach((s) => used.add(s));
  if (lines.length) section += `\n### ${title}\n\n${lines.map((s) => `- ${s}`).join('\n')}\n`;
}
const changelog = join(ROOT, 'CHANGELOG.md');
const before = existsSync(changelog) ? readFileSync(changelog, 'utf8').replace(/^# Changelog\n+/, '') : '';
writeFileSync(changelog, `# Changelog\n\n${section}\n${before}`);

console.log(`Version ${version} set. Next:
  1. Edit the draft in CHANGELOG.md: what changed for users, and how to migrate.
  2. npm run build && npm run api:update && npm run verify
  3. Commit "chore: release ${version}" in a pull request, and merge it.
  4. On main: git tag v${version} && git push origin v${version}. The release workflow publishes.`);
