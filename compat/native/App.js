// The app scripts/test-native.mjs builds and runs on a simulator or device. It asks the script
// what to do and posts the results back.
import { useEffect, useState } from 'react';
import { Platform, ScrollView, Text } from 'react-native';
import { createSyncEngine } from '@dukodevs/syncline';
import { storageChecks } from '@dukodevs/syncline/testing';
import { deleteSqliteStorage, sqliteStorage } from '@dukodevs/syncline-storage-sqlite';
import NativeSqlite from '@dukodevs/syncline-storage-sqlite/src/NativeSynclineSqlite';
import { recipes } from './recipes'; // written by the script

const HOST = 'http://localhost:8099';
const post = (path, body) => fetch(HOST + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const make = (name) => sqliteStorage({ name });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const rejects = async (promise, pattern) => {
  const error = await promise.then(() => null, (e) => e);
  assert(error && pattern.test(error.message), `expected ${pattern}, got ${error}`);
};
const notes = {};

const tests = storageChecks.map((c) => ({ name: `sqliteStorage: ${c.name}`, run: () => c.run(make) }));
for (const [name, storage] of Object.entries(recipes)) tests.push(...storageChecks.map((c) => ({ name: `${name}: ${c.name}`, run: () => c.run(storage) })));

tests.push({
  name: 'settings: WAL, and commits that survive a power cut',
  async run() {
    await NativeSqlite.open('settings');
    const value = async (sql) => (await NativeSqlite.run('settings', [sql], [[]]))[0][0];
    notes.sqlite = await value('SELECT sqlite_version()');
    const [major, minor] = notes.sqlite.split('.').map(Number);
    if (major > 3 || minor >= 16) {
      notes.journal = await value('SELECT journal_mode FROM pragma_journal_mode');
      notes.synchronous = await value('SELECT synchronous FROM pragma_synchronous');
      assert(notes.journal === 'wal', `journal mode is ${notes.journal}`);
      assert(Number(notes.synchronous) >= 2, `synchronous is ${notes.synchronous}`);
    }
    await NativeSqlite.close('settings');
  },
});
tests.push({
  name: 'errors come back as errors, and the connection still works',
  async run() {
    await rejects(NativeSqlite.run('never-opened', ['SELECT 1'], [[]]), /not open/);
    await NativeSqlite.open('errors');
    await rejects(NativeSqlite.run('errors', ['SELECT nonsense FROM nowhere'], [[]]), /no such table/);
    await NativeSqlite.run('errors', ['CREATE TABLE IF NOT EXISTS t (id TEXT PRIMARY KEY)', 'DELETE FROM t', 'INSERT INTO t VALUES (?)'], [[], [], ['a']]);
    await rejects(NativeSqlite.run('errors', ['BEGIN IMMEDIATE', 'INSERT INTO t VALUES (?)', 'INSERT INTO t VALUES (?)'], [[], ['b'], ['a']]), /UNIQUE|constraint/i);
    await NativeSqlite.run('errors', ['ROLLBACK'], [[]]);
    const rows = await NativeSqlite.run('errors', ['SELECT id FROM t'], [[]]);
    assert(JSON.stringify(rows) === '[["a"]]', `rows: ${JSON.stringify(rows)}`);
    await NativeSqlite.close('errors');
  },
});
tests.push({
  name: 'deleteSqliteStorage removes the data, but not while it is in use',
  async run() {
    const s = make('gone');
    await s.open();
    await s.transaction((tx) => tx.setMeta('a', '1'));
    await rejects(deleteSqliteStorage('gone'), /is open/);
    await s.close();
    await deleteSqliteStorage('gone');
    await deleteSqliteStorage('gone'); // nothing left: fine
    await s.open();
    assert((await s.transaction((tx) => tx.getMeta('a'))) === null, 'the data is still there');
    await s.close();
  },
});
tests.push({
  name: 'random bytes come from the system',
  async run() {
    const { random } = make('random');
    const all = new Set();
    for (let i = 0; i < 1000; i++) {
      const bytes = random(16);
      assert(bytes instanceof Uint8Array && bytes.length === 16, 'wrong shape');
      all.add(Array.from(bytes).join());
    }
    assert(all.size === 1000, 'repeated bytes');
    const seen = new Set(Array.from(random(20000)));
    assert(seen.size === 256, `only ${seen.size} different bytes in 20,000`);
  },
});
tests.push({
  name: 'speed',
  async run() {
    const engine = createSyncEngine({ storage: make(`speed-${Date.now()}`), transport: {}, collections: { todos: {} }, schemaVersion: 1 });
    await engine.open();
    const time = async (label, n, fn) => {
      const began = Date.now();
      await fn();
      notes[label] = `${((Date.now() - began) / n).toFixed(2)} ms`;
    };
    await time('one write', 200, async () => {
      for (let n = 0; n < 200; n++) await engine.put('todos', { title: `todo ${n}`, done: false });
    });
    await time('a write in a batch', 5000, () => engine.batch(Array.from({ length: 5000 }, (_, n) => ({ kind: 'put', collection: 'todos', record: { title: `todo ${n}`, done: false } }))));
    await time('a read in getAll', 5200, () => engine.getAll('todos'));
    await engine.close();
  },
});

// --- Crash test: the script kills the app while this writes, then starts it again to check -------
const ROWS = 20;
async function writeForever() {
  const s = make('crash');
  await s.open();
  let generation = Number(await s.transaction((tx) => tx.getMeta('generation')));
  await post('/ack', { generation });
  for (;;) {
    generation++;
    await s.transaction(async (tx) => {
      await tx.setMeta('generation', String(generation));
      for (let i = 0; i < ROWS; i++) {
        await tx.putRecord('t', { id: `r${i}`, version: null, fields: { generation, filler: 'x'.repeat(2000) } });
        if (i === ROWS / 2) await tx.getRecord('t', 'r0'); // sends the first half to SQLite
      }
    });
    await post('/ack', { generation });
  }
}
async function checkCrash() {
  const s = make('crash');
  await s.open();
  await post('/crash-state', await s.transaction(async (tx) => ({ generation: Number(await tx.getMeta('generation')), rows: (await tx.listRecords('t')).map((r) => r.fields.generation) })));
}

async function runAll(show) {
  const results = [];
  for (const { name, run } of tests) {
    const began = Date.now();
    const error = await Promise.race([run().then(() => null, (e) => `${e?.message ?? e}`), sleep(60_000).then(() => 'timed out')]);
    results.push({ name, error, ms: Date.now() - began });
    show(results.map((r) => `${r.error ? '✗' : '✓'} ${r.name}`).join('\n'));
  }
  const { major, minor, patch } = Platform.constants.reactNativeVersion;
  await post('/results', { results, notes, agent: `React Native ${major}.${minor}.${patch}, ${Platform.OS} ${Platform.Version}, ${globalThis.HermesInternal ? 'Hermes' : 'another engine'}` });
}

export default function App() {
  const [text, setText] = useState('Starting…');
  useEffect(() => {
    (async () => {
      const { mode } = await (await fetch(`${HOST}/mode`)).json();
      setText(mode);
      await { run: () => runAll(setText), crash: writeForever, check: checkCrash }[mode]();
    })().catch((e) => setText(String(e)));
  }, []);
  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 72 }}>
      <Text>{text}</Text>
    </ScrollView>
  );
}
