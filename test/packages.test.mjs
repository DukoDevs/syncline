// Smoke test for every package's published entry points. It loads each package by name, through
// its "exports" map, as both ES module and CommonJS, the way an app would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { listPackages } from '../scripts/lib/packages.mjs';

const require = createRequire(import.meta.url);
// It needs React Native: see packages/storage-sqlite/test.
const packages = listPackages().filter((p) => p.dir !== 'storage-sqlite');

for (const { json, path } of packages) {
  test(`${json.name}: ESM and CommonJS builds load and match`, async () => {
    const esm = await import(json.name);
    const cjs = require(json.name);
    assert.deepEqual(Object.keys(cjs).sort(), Object.keys(esm).sort(), 'both builds export the same names');
    assert.equal(esm.VERSION, json.version, 'VERSION matches package.json');
    assert.equal(cjs.VERSION, json.version, 'VERSION matches package.json');
  });

  for (const sub of Object.keys(json.exports).filter((e) => e !== '.' && e !== './package.json')) {
    const name = `${json.name}/${sub.slice(2)}`;
    test(`${name}: ESM and CommonJS builds load and match, also without "exports"`, async () => {
      const esm = await import(name);
      const cjs = require(name);
      assert.ok(Object.keys(esm).length);
      assert.deepEqual(Object.keys(cjs).sort(), Object.keys(esm).sort());
      const stub = require(join(path, sub, 'package.json'));
      for (const field of ['main', 'module', 'types']) assert.ok(existsSync(join(path, sub, stub[field])), `${field} exists`);
    });
  }
}
