// Points the starter at a published version of the packages. Run it after a release is on npm:
// the starter installs from npm, so it cannot use a version before it is published.
// Usage: node scripts/bump-starter.mjs <version>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isOwnPackage, ROOT } from './lib/packages.mjs';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(version ?? '')) {
  console.error('Usage: node scripts/bump-starter.mjs <version>, for example 0.2.0');
  process.exit(1);
}
for (const dir of ['starter/app', 'starter/server']) {
  const file = join(ROOT, dir, 'package.json');
  const json = JSON.parse(readFileSync(file, 'utf8'));
  for (const name of Object.keys(json.dependencies ?? {})) if (isOwnPackage(name)) json.dependencies[name] = version;
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
}
console.log(`The starter now uses ${version}. Run \`npm run test:examples -- starter\`, then commit "chore(starter): use ${version}".`);
