// The SQL storage adapter, on Node's built-in SQLite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSyncEngine } from '@dukodevs/syncline';
import { decodeId, encodeId, sqlStorage } from '@dukodevs/syncline/sql';
import { createSyncServer } from '@dukodevs/syncline-server';
import { openSqlite } from '../../../test/support/http-server.mjs';
import { manualTimers, seededRandom, serverTransport } from '../../../test/support/harness.mjs';
import { storageContract } from '../../../test/support/storage-contract.mjs';

const Database = await openSqlite();
const skip = Database ? false : 'needs node:sqlite (Node 22.13 or later)';

const dir = mkdtempSync(join(tmpdir(), 'syncline-sql-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

/** `before(sql)` runs before each statement, to look or to fail. */
function nodeDriver(name, before = () => {}) {
  let db;
  return {
    async open() {
      db = new Database(join(dir, `${name}.db`));
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL');
    },
    async run(statements) {
      let rows = [];
      for (const { sql, params } of statements) {
        before(sql, params);
        rows = db.prepare(sql).all(...params);
      }
      return rows.map((r) => Object.values(r));
    },
    async close() {
      db.close();
    },
  };
}

test('encodeId keeps the order of strings and can be undone', () => {
  const rnd = seededRandom(7);
  const pool = [0, 1, 2, 0x30, 0x31, 0x41, 0x7e, 0x7f, 0x80, 0xe9, 0xd83d, 0xdc00, 0xe000, 0xffff];
  const strings = Array.from({ length: 2000 }, () => Array.from(rnd(1 + (rnd(1)[0] % 5)), (b) => String.fromCharCode(pool[b % pool.length])).join(''));
  for (const s of strings) assert.equal(decodeId(encodeId(s)), s);
  const sorted = [...new Set(strings)].sort();
  const encoded = sorted.map(encodeId);
  assert.deepEqual([...encoded].sort(), encoded);
  for (const e of encoded) assert.match(e, /^[\x01-\x7f]*$/);
  assert.equal(encodeId('0197a1b2-aaaa-7bbb-8ccc-1234567890ab'), '0197a1b2-aaaa-7bbb-8ccc-1234567890ab');
});

if (!Database) test('sqlStorage', { skip }, () => {});
else {
  storageContract('sqlStorage', (name) => sqlStorage(nodeDriver(name)));

  test('sqlStorage: only SQL that SQLite 3.9 understands', async () => {
    const seen = new Set();
    const s = sqlStorage(nodeDriver('dialect', (sql) => seen.add(sql)));
    await s.open();
    const { storageChecks } = await import('@dukodevs/syncline/testing');
    for (const check of storageChecks) await check.run((name) => sqlStorage(nodeDriver(`dialect-${name}`, (sql) => seen.add(sql))));
    await s.close();
    assert.ok(seen.size > 20);
    for (const sql of seen) assert.doesNotMatch(sql, /ON CONFLICT|RETURNING|\bOVER\b|json_|RENAME COLUMN|\bSTRICT\b|\bFILTER\b|NULLS (FIRST|LAST)|\bIIF\b/i);
  });

  test('sqlStorage: a write is few calls to the library', async () => {
    let calls = 0;
    const driver = nodeDriver('calls');
    const s = sqlStorage({ ...driver, run: (statements) => (calls++, driver.run(statements)) });
    const engine = createSyncEngine({ storage: s, transport: {}, collections: { t: {} }, schemaVersion: 1 });
    await engine.open();
    calls = 0;
    await engine.batch(Array.from({ length: 100 }, (_, n) => ({ kind: 'put', collection: 't', record: { n } })));
    assert.ok(calls <= 610, `${calls} calls`);
    calls = 0;
    await engine.put('t', { n: 1 });
    assert.ok(calls <= 9, `${calls} calls`);
    await engine.close();
  });

  test('sqlStorage: a failed migration leaves nothing, and the next open completes it', async () => {
    let fail = true;
    const driver = nodeDriver('migrate', (sql) => {
      if (fail && /syncline_conflicts/.test(sql)) throw new Error('killed');
    });
    const s = sqlStorage(driver);
    await assert.rejects(s.open(), /killed/);
    fail = false;
    await s.open();
    await s.transaction((tx) => tx.setMeta('a', 'b'));
    await s.close();
  });

  test('sqlStorage: a database from a newer app is refused, not damaged', async () => {
    const s = sqlStorage(nodeDriver('newer'));
    await s.open();
    await s.close();
    const db = new Database(join(dir, 'newer.db'));
    db.exec('INSERT INTO syncline_schema (version) VALUES (99)');
    db.close();
    await assert.rejects(s.open(), /newer version of the app/);
  });

  test('sqlStorage: a full disk is STORAGE_FULL, and the next write works', async () => {
    let full = false;
    const s = sqlStorage(nodeDriver('full', (sql) => {
      if (full && sql.startsWith('INSERT')) throw new Error('database or disk is full');
    }));
    await s.open();
    full = true;
    await assert.rejects(s.transaction((tx) => tx.setMeta('a', '1')), (e) => e.code === 'STORAGE_FULL');
    full = false;
    await s.transaction((tx) => tx.setMeta('a', '2'));
    assert.equal(await s.transaction((tx) => tx.getMeta('a')), '2');
    await s.close();
  });

  // Fail at a random statement, sometimes losing the connection, and check that the client still
  // ends equal to the server, with every write it was told was stored.
  test('sqlStorage: crashes at any statement lose nothing that was acknowledged', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const random = seededRandom(seed);
      const rnd = (n) => random(1)[0] % n;
      let countdown = Infinity;
      const driver = () => nodeDriver(`crash-${seed}`, () => {
        if (countdown-- <= 0) throw new Error('crash');
      });
      const server = createSyncServer({ collections: { t: {} } });
      const acked = new Map();
      let engine;
      let storage;
      const boot = async () => {
        storage = sqlStorage(driver());
        engine = createSyncEngine({ storage, transport: serverTransport(server), collections: { t: {} }, schemaVersion: 1, random, timers: manualTimers, pushBatchSize: 3 });
        await engine.open();
      };
      await boot();
      for (let i = 0; i < 60; i++) {
        countdown = rnd(4) === 0 ? rnd(25) : Infinity;
        const id = `r${rnd(5)}`;
        try {
          if (rnd(3) === 0) await engine.sync();
          else {
            acked.delete(id); // unknown until the write is acknowledged
            if (rnd(5) === 0) await engine.remove('t', id), acked.set(id, null);
            else await engine.put('t', { id, i }), acked.set(id, i);
          }
        } catch (err) {
          assert.match(err.message, /crash/);
        }
        if (countdown < 0) {
          countdown = Infinity;
          await storage.close(); // the open transaction is gone with the connection
          await boot();
        }
      }
      countdown = Infinity;
      for (let i = 0; i < 3; i++) assert.equal((await engine.sync()).ok, true, `seed ${seed}`);
      const mine = new Map((await engine.getAll('t')).map((r) => [r.id, r.i]));
      const theirs = new Map((await server.records()).filter((r) => !r.deleted).map((r) => [r.id, r.fields.i]));
      assert.deepEqual([...mine].sort(), [...theirs].sort(), `seed ${seed}`);
      for (const [id, i] of acked) assert.equal(mine.get(id) ?? null, i, `seed ${seed}: ${id}`);
      await engine.close();
    }
  });
}
