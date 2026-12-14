// The JavaScript half of the adapter, with a native module made of node:sqlite. The native half
// is tested in a real app: npm run test:native.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../../../scripts/lib/packages.mjs';
import { openSqlite } from '../../../test/support/http-server.mjs';
import { storageContract } from '../../../test/support/storage-contract.mjs';

// An app folder where 'react-native' is a stand-in.
const app = mkdtempSync(join(tmpdir(), 'syncline-rn-'));
process.on('exit', () => rmSync(app, { recursive: true, force: true }));
const modules = join(app, 'node_modules');
const here = join(ROOT, 'packages', 'storage-sqlite');
const installed = join(modules, '@dukodevs', 'syncline-storage-sqlite');
mkdirSync(join(modules, 'react-native'), { recursive: true });
mkdirSync(installed, { recursive: true });
symlinkSync(join(ROOT, 'packages', 'core'), join(modules, '@dukodevs', 'syncline'), 'junction');
cpSync(join(here, 'dist'), join(installed, 'dist'), { recursive: true });
cpSync(join(here, 'package.json'), join(installed, 'package.json'));
writeFileSync(join(modules, 'react-native', 'package.json'), '{ "main": "index.js" }');
writeFileSync(join(modules, 'react-native', 'index.js'), 'exports.TurboModuleRegistry = { get: (name) => (globalThis.nativeModules || {})[name] || null };');
const require = createRequire(join(app, 'app.js'));
const version = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version;
const load = (n = 0) => import(`${pathToFileURL(join(installed, 'dist', 'esm', 'index.js')).href}?${n}`);

test('without the native module it loads, and open() says what to do', async () => {
  const cjs = require('@dukodevs/syncline-storage-sqlite');
  assert.equal(cjs.VERSION, version);
  await assert.rejects(cjs.sqliteStorage().open(), /Rebuild the app/);
  await assert.rejects(cjs.deleteSqliteStorage(), /Rebuild the app/);
});

const Database = await openSqlite();
if (!Database) test('sqliteStorage', { skip: 'needs node:sqlite (Node 22.13 or later)' }, () => {});
else {
  const open = new Map();
  globalThis.nativeModules = {
    SynclineSqlite: {
      async open(name) {
        if (!open.has(name)) open.set(name, new Database(join(app, `${name}.db`)));
      },
      async run(name, sql, params) {
        const db = open.get(name);
        let rows = [];
        sql.forEach((s, i) => {
          rows = db.prepare(s).all(...params[i]);
        });
        return rows.map((r) => Object.values(r).map((v) => (v === null ? '' : String(v))));
      },
      async close(name) {
        open.get(name)?.close();
        open.delete(name);
      },
      async remove(name) {
        if (open.has(name)) throw new Error(`database "${name}" is open`);
        rmSync(join(app, `${name}.db`), { force: true });
      },
      randomBytes: (n) => Array.from({ length: n }, (_, i) => (i + 250).toString(16).slice(-2).padStart(2, '0')).join(''),
    },
  };
  const { VERSION, deleteSqliteStorage, sqliteStorage } = await load();
  storageContract('sqliteStorage', (name) => sqliteStorage({ name }));

  test('sqliteStorage: one engine per database', async () => {
    const [a, b] = [sqliteStorage({ name: 'one' }), sqliteStorage({ name: 'one' })];
    await a.open();
    await assert.rejects(b.open(), /already open/);
    await a.transaction((tx) => tx.setMeta('k', 'v')); // a is not affected
    await a.close();
    await b.open();
    assert.equal(await b.transaction((tx) => tx.getMeta('k')), 'v');
    await b.close();
  });

  test('sqliteStorage: autolinking in React Native 0.76 finds the Android package', () => {
    const java = readFileSync(new URL('../android/src/main/java/dev/syncline/sqlite/SynclineSqlitePackage.java', import.meta.url), 'utf8');
    // The expression from @react-native-community/cli-platform-android.
    const match = java.match(/class\s+(\w+[^(\s]*)[\s\w():]*(\s+implements\s+|:)[\s\w():,]*[^{]*ReactPackage/);
    assert.equal(match?.[1], 'SynclineSqlitePackage');
  });

  test('sqliteStorage: exports, names, random bytes and deletion', async () => {
    assert.equal(VERSION, version);
    for (const name of ['', '../x', 'a/b', '.hidden', 'a b', 'x'.repeat(101)]) assert.throws(() => sqliteStorage({ name }), /invalid database name/);
    assert.deepEqual([...sqliteStorage().random(8)], [250, 251, 252, 253, 254, 255, 0, 1]);
    const s = sqliteStorage({ name: 'user-1.db' });
    await s.open();
    await assert.rejects(deleteSqliteStorage('user-1.db'), /is open/);
    await s.close();
    await deleteSqliteStorage('user-1.db');
  });
}
