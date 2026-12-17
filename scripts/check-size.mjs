// Size budget: gzip size of each package's dist/esm JavaScript must stay under its budget.
// Run `npm run build` first. Usage: node scripts/check-size.mjs
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ROOT, listPackages, walk, report } from './lib/packages.mjs';

const budgets = JSON.parse(readFileSync(join(ROOT, 'scripts', 'size-budgets.json'), 'utf8'));
const failures = [];

/** Entry points apps import on their own, or only in tests. They do not count towards the main one. */
const SEPARATE = { '@dukodevs/syncline': { 'sql.js': '@dukodevs/syncline/sql', 'store.js': '@dukodevs/syncline/store', 'mirror.js': '@dukodevs/syncline/store', 'testing.js': null } };

for (const { dir, path, json } of listPackages()) {
  if (!(json.name in budgets)) {
    failures.push(`${json.name}: no entry in scripts/size-budgets.json`);
    continue;
  }
  if (budgets[json.name] === null) continue;
  const files = walk(join(path, 'dist', 'esm'), (p) => p.endsWith('.js'));
  if (!files.length) {
    failures.push(`${json.name}: no build output in packages/${dir}/dist/esm (run npm run build)`);
    continue;
  }
  const separate = SEPARATE[json.name] || {};
  const groups = new Map([[json.name, []]]);
  for (const f of files) {
    const own = basename(f) in separate ? separate[basename(f)] : json.name;
    if (own) groups.set(own, [...(groups.get(own) || []), f]);
  }
  for (const [name, group] of groups) {
    const bytes = gzipSync(Buffer.concat(group.map((f) => readFileSync(f))), { level: 9 }).length;
    const line = `${name}: ${bytes} B gzip (budget ${budgets[name]} B)`;
    if (!(bytes <= budgets[name])) failures.push(line);
    else console.log(`  ${line}`);
  }
}

report('size budgets', failures);
