// Publishes every public package at its version. Run only by .github/workflows/release.yml (docs/RELEASING.md).
// - core first: the others name it as a peer. Then the rest, by folder.
// - A version already on npm is skipped, so a rerun goes on with the rest.
// - A package already on npm publishes through npm trusted publishing (OIDC), with no token.
// - A package not on npm yet has no trusted publisher, so its first version uses FIRST_PUBLISH_TOKEN
//   (the environment secret NPM_TOKEN). Without one the script stops before publishing anything.
// Usage: node scripts/publish.mjs [--dry-run]   (--dry-run prints the plan and publishes nothing)
import { spawnSync } from 'node:child_process';
import { listPackages } from './lib/packages.mjs';

const dryRun = process.argv.includes('--dry-run');
const npm = process.env.SYNCLINE_NPM ?? 'npm'; // tests point this at a fake npm
const run = (args, opts = {}) => spawnSync(npm, args, { encoding: 'utf8', ...opts });

/** Whether npm has `spec` (a name, or name@version). Fails on anything but a clear yes or 404. */
function onNpm(spec) {
  const r = run(['view', spec, 'version', '--json']);
  if (r.status === 0) return r.stdout.trim() !== '';
  if (/E404|404 Not Found/.test(`${r.stdout}${r.stderr}`)) return false;
  throw new Error(`npm view ${spec} failed:\n${r.stderr}`);
}

const packages = listPackages().filter((p) => p.json.private !== true);
packages.sort((a, b) => (a.dir === 'core' ? -1 : b.dir === 'core' ? 1 : 0));
const version = packages[0]?.json.version;
for (const p of packages) {
  if (p.json.version !== version) throw new Error(`${p.json.name} has ${p.json.version}, core has ${version}`);
}
const tag = version.includes('-') ? 'next' : 'latest';

const plan = packages.map((p) => {
  const { name } = p.json;
  if (onNpm(`${name}@${version}`)) return { ...p, how: 'skip' };
  return { ...p, how: onNpm(name) ? 'oidc' : 'first' };
});

const token = process.env.FIRST_PUBLISH_TOKEN ?? '';
const first = plan.filter((p) => p.how === 'first').map((p) => p.json.name);
for (const p of plan) {
  const what = { skip: 'already published, skip', oidc: 'trusted publishing', first: 'first version, with NPM_TOKEN' }[p.how];
  console.log(`${p.json.name}@${version}: ${what}`);
}
if (first.length && !token) {
  console.error(`\nNot on npm yet: ${first.join(', ')}. Their first version needs the environment secret NPM_TOKEN`);
  console.error('(docs/RELEASING.md, "A package published for the first time"). Nothing was published.');
  process.exit(1);
}
if (dryRun) process.exit(0);

for (const p of plan) {
  if (p.how === 'skip') continue;
  const env = { ...process.env };
  // Only a first version sees the token. The rest authenticate with OIDC alone.
  if (p.how === 'first') env.NODE_AUTH_TOKEN = token;
  delete env.FIRST_PUBLISH_TOKEN;
  const r = run(['publish', '--provenance', '--access', 'public', '--tag', tag], { cwd: p.path, env, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`${p.json.name}@${version}: npm publish failed. Fix it and rerun the workflow: published versions are skipped.`);
    process.exit(1);
  }
}
