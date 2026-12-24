// scripts/publish.mjs against a fake npm: who publishes, in what order, and with which credentials.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listPackages, ROOT } from '../scripts/lib/packages.mjs';

const skip = process.platform === 'win32' ? 'the fake npm is a script with a shebang' : false;
const version = listPackages().find((p) => p.dir === 'core').json.version;
const publicNames = listPackages()
  .filter((p) => p.json.private !== true)
  .map((p) => p.json.name);

/** Run the script with npm replaced by a fake that knows `registry` ({ name: [versions] }). */
function publish(registry, { token, args = [], failOn } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'syncline-publish-'));
  const log = join(dir, 'calls.jsonl');
  const fake = join(dir, 'npm');
  writeFileSync(
    fake,
    `#!/usr/bin/env node
const fs = require('fs');
const registry = ${JSON.stringify(registry)};
const [cmd, spec] = process.argv.slice(2);
const name = cmd === 'publish' ? require(process.cwd() + '/package.json').name : spec.replace(/(.)@.*$/, '$1');
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ cmd, spec, name, token: process.env.NODE_AUTH_TOKEN, secret: process.env.FIRST_PUBLISH_TOKEN, args: process.argv.slice(3) }) + '\\n');
if (cmd === 'view') {
  const versions = registry[name];
  if (!versions) { console.error('npm error code E404'); process.exit(1); }
  const v = spec.slice(name.length + 1);
  if (v && !versions.includes(v)) { console.error('npm error code E404'); process.exit(1); }
  console.log(JSON.stringify(v || versions[versions.length - 1]));
  process.exit(0);
}
if (cmd === 'publish') process.exit(name === ${JSON.stringify(failOn ?? '')} ? 1 : 0);
process.exit(2);
`,
  );
  chmodSync(fake, 0o755);
  const env = { ...process.env, SYNCLINE_NPM: fake, NODE_AUTH_TOKEN: 'setup-node-placeholder' };
  delete env.FIRST_PUBLISH_TOKEN;
  if (token) env.FIRST_PUBLISH_TOKEN = token;
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts/publish.mjs'), ...args], { env, encoding: 'utf8' });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { status: r.status, out: r.stdout + r.stderr, published: calls.filter((c) => c.cmd === 'publish') };
}

const all = (versions) => Object.fromEntries(publicNames.map((n) => [n, versions]));

test('publishes every public package, core first, with OIDC only', { skip }, () => {
  const r = publish(all(['0.0.1']));
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.published.map((c) => c.name), ['@dukodevs/syncline', ...publicNames.filter((n) => n !== '@dukodevs/syncline')]);
  for (const c of r.published) {
    assert.equal(c.token, 'setup-node-placeholder', `${c.name}: no token of ours`);
    assert.equal(c.secret, undefined, `${c.name}: the secret is not passed on`);
    assert.deepEqual(c.args, ['--provenance', '--access', 'public', '--tag', version.includes('-') ? 'next' : 'latest']);
  }
  assert.ok(!r.published.some((c) => c.name === '@dukodevs/syncline-react'), 'private packages stay unpublished');
});

test('a package not on npm yet gets the token, and only that package', { skip }, () => {
  const registry = all(['0.0.1']);
  delete registry['@dukodevs/syncline-jotai'];
  const r = publish(registry, { token: 'granular-test-token' });
  assert.equal(r.status, 0, r.out);
  const byName = Object.fromEntries(r.published.map((c) => [c.name, c.token]));
  assert.equal(byName['@dukodevs/syncline-jotai'], 'granular-test-token');
  for (const [name, t] of Object.entries(byName)) if (name !== '@dukodevs/syncline-jotai') assert.equal(t, 'setup-node-placeholder', name);
});

test('without the token, a new package stops the release before anything is published', { skip }, () => {
  const registry = all(['0.0.1']);
  delete registry['@dukodevs/syncline-zustand'];
  const r = publish(registry);
  assert.equal(r.status, 1);
  assert.match(r.out, /Not on npm yet: @dukodevs\/syncline-zustand/);
  assert.match(r.out, /Nothing was published/);
  assert.deepEqual(r.published, []);
});

test('a rerun skips the versions already published', { skip }, () => {
  const registry = all(['0.0.1']);
  registry['@dukodevs/syncline'] = ['0.0.1', version];
  registry['@dukodevs/syncline-redux'] = ['0.0.1', version];
  const r = publish(registry);
  assert.equal(r.status, 0, r.out);
  assert.ok(!r.published.some((c) => c.name === '@dukodevs/syncline' || c.name === '@dukodevs/syncline-redux'));
  assert.equal(r.published.length, publicNames.length - 2);
});

test('a failed publish stops there and says how to go on', { skip }, () => {
  const r = publish(all(['0.0.1']), { failOn: '@dukodevs/syncline-redux' });
  assert.equal(r.status, 1);
  assert.match(r.out, /syncline-redux@.*npm publish failed.*rerun/);
  assert.equal(r.published.at(-1).name, '@dukodevs/syncline-redux');
});

test('--dry-run prints the plan and publishes nothing', { skip }, () => {
  const registry = all(['0.0.1']);
  delete registry['@dukodevs/syncline-tanstack-query'];
  const r = publish(registry, { args: ['--dry-run'], token: 'granular-test-token' });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /syncline-tanstack-query@.*first version, with NPM_TOKEN/);
  assert.match(r.out, /@dukodevs\/syncline@.*trusted publishing/);
  assert.deepEqual(r.published, []);
});
