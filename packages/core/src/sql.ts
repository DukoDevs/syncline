// @dukodevs/syncline/sql: a storage adapter for any SQLite library (ENGINEERING.md §9.3).
//
// It needs three methods from the library (SqlDriver). @dukodevs/syncline-storage-sqlite uses it with the
// system's own SQLite, and the docs show it with op-sqlite and expo-sqlite.
//
// The SQL runs on SQLite 3.9, which Android 7 has: no UPSERT, RETURNING, window functions or JSON1.

import { syncError } from './errors.js';
import type { ConflictRow, OpRow, RecordRow, ShadowRow, StorageAdapter, StorageTx } from './storage.js';
import type { RandomBytes } from './random.js';
import type { Fields } from './types.js';

export interface SqlStatement {
  sql: string;
  /** Values for the `?` marks. Always strings, so nothing depends on how a library converts types. */
  params: string[];
}

export interface SqlDriver {
  /**
   * Open the database, with one connection. Turn on `PRAGMA journal_mode = WAL` and
   * `PRAGMA synchronous = FULL`: a commit must survive a power cut (see StorageAdapter).
   */
  open(): Promise<void>;
  /**
   * Run the statements in order and resolve with the rows of the last one, each a list of its
   * columns. Stop and reject at the first that fails. Transactions come as the plain statements
   * `BEGIN IMMEDIATE`, `COMMIT` and `ROLLBACK`.
   */
  run(statements: SqlStatement[]): Promise<unknown[][]>;
  close(): Promise<void>;
  readonly random?: RandomBytes;
}

/** Schema changes, oldest first. Add to the end; never edit one that was released. */
const MIGRATIONS = [
  [
    'CREATE TABLE syncline_records (collection TEXT NOT NULL, id TEXT NOT NULL, version TEXT NOT NULL, fields TEXT NOT NULL, PRIMARY KEY (collection, id))',
    'CREATE TABLE syncline_shadows (collection TEXT NOT NULL, id TEXT NOT NULL, version TEXT NOT NULL, fields TEXT NOT NULL, PRIMARY KEY (collection, id))',
    'CREATE TABLE syncline_ops (op_id TEXT PRIMARY KEY NOT NULL, collection TEXT NOT NULL, record_id TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL)',
    'CREATE INDEX syncline_ops_seq ON syncline_ops (seq)',
    'CREATE INDEX syncline_ops_record ON syncline_ops (collection, record_id, seq)',
    'CREATE TABLE syncline_conflicts (id TEXT PRIMARY KEY NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL)',
    'CREATE TABLE syncline_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
  ],
];
const TABLES = ['records', 'shadows', 'ops', 'conflicts', 'meta'];
/** SQLite before 3.32 allows 999 values in a statement. */
const MAX_IDS = 500;
const PAGE = 1000;

/**
 * Ids are any strings, but SQLite compares text as UTF-8, which is not the order of JavaScript
 * strings, and may cut it at a NUL. So write everything outside printable ASCII as hex, in a way
 * that keeps the order. Ordinary ids stay as they are.
 */
export function encodeId(id: string): string {
  return id.replace(/[^\x02-\x7e]/g, (c) => {
    const code = c.charCodeAt(0);
    return code < 2 ? `\x01${code}` : `\x7f${`000${code.toString(16)}`.slice(-4)}`;
  });
}

export function decodeId(text: string): string {
  return text.replace(/\x01([01])|\x7f([0-9a-f]{4})/g, (_, low: string, hex: string) => String.fromCharCode(low ? Number(low) : parseInt(hex, 16)));
}

function toError(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  if (/disk is full|SQLITE_FULL/i.test(message)) return syncError('STORAGE_FULL', `syncline: ${message}`);
  return err instanceof Error ? err : new Error(message);
}

export function sqlStorage(driver: SqlDriver): StorageAdapter {
  let opened = false;
  let queue: Promise<unknown> = Promise.resolve();

  function execute(statements: SqlStatement[]): Promise<string[][]> {
    return driver.run(statements).then(
      (rows) => rows.map((row) => row.map(String)),
      (err) => {
        throw toError(err);
      },
    );
  }

  /** Writes wait in `pending` and go to the library together with the next read or the commit. */
  async function transact<T>(fn: (read: (sql: string, ...params: string[]) => Promise<string[][]>, write: (sql: string, ...params: string[]) => Promise<void>) => Promise<T>): Promise<T> {
    let pending: SqlStatement[] = [{ sql: 'BEGIN IMMEDIATE', params: [] }];
    let begun = false;
    let done = false;
    const send = (last?: SqlStatement) => {
      if (done) throw new Error('sqlStorage: transaction already finished');
      const statements = last ? pending.concat(last) : pending;
      pending = [];
      begun = true;
      return execute(statements);
    };
    try {
      const result = await fn(
        (sql, ...params) => send({ sql, params }),
        async (sql, ...params) => {
          if (done) throw new Error('sqlStorage: transaction already finished');
          pending.push({ sql, params });
          if (pending.length >= PAGE) await send();
        },
      );
      if (begun || pending.length > 1) await send({ sql: 'COMMIT', params: [] });
      done = true;
      return result;
    } catch (err) {
      done = true;
      // This fails if SQLite already rolled back, for example because the disk is full.
      if (begun) await driver.run([{ sql: 'ROLLBACK', params: [] }]).catch(() => undefined);
      throw err;
    }
  }

  async function migrate() {
    await execute([{ sql: 'CREATE TABLE IF NOT EXISTS syncline_schema (version INTEGER NOT NULL)', params: [] }]);
    await transact(async (read, write) => {
      const version = Number((await read('SELECT MAX(version) FROM syncline_schema WHERE version > 0'))[0]?.[0]) || 0;
      if (version > MIGRATIONS.length) throw new Error(`syncline: the database was written by a newer version of the app (schema ${version}, this one knows ${MIGRATIONS.length})`);
      for (let v = version; v < MIGRATIONS.length; v++) {
        for (const sql of MIGRATIONS[v] as string[]) await write(sql);
        await write('INSERT INTO syncline_schema (version) VALUES (?)', String(v + 1));
      }
    });
  }

  const toRecord = ([id, version, fields]: string[]): RecordRow => ({ id: decodeId(id as string), version: version || null, fields: JSON.parse(fields as string) as Fields });
  const toShadow = ([id, version, fields]: string[]): ShadowRow => ({ id: decodeId(id as string), version: version || null, fields: fields ? (JSON.parse(fields) as Fields) : null });
  const toBody = <T>(rows: string[][]) => rows.map(([body]) => JSON.parse(body as string) as T);

  return {
    async open() {
      if (opened) return;
      await driver.open();
      try {
        await migrate();
      } catch (err) {
        await driver.close().catch(() => undefined);
        throw err;
      }
      opened = true;
    },

    transaction<T>(fn: (tx: StorageTx) => Promise<T>): Promise<T> {
      if (!opened) return Promise.reject(new Error('sqlStorage: call open() first'));
      const result = queue.then(() =>
        transact((read, write) => {
          async function byIds(table: string, collection: string, ids: string[]) {
            const rows: string[][] = [];
            for (let i = 0; i < ids.length; i += MAX_IDS) {
              const part = ids.slice(i, i + MAX_IDS).map(encodeId);
              rows.push(...(await read(`SELECT id, version, fields FROM syncline_${table} WHERE collection = ? AND id IN (${part.map(() => '?').join()})`, collection, ...part)));
            }
            return rows;
          }
          const put = (table: string, collection: string, row: ShadowRow) =>
            write(`INSERT OR REPLACE INTO syncline_${table} (collection, id, version, fields) VALUES (?, ?, ?, ?)`, collection, encodeId(row.id), row.version ?? '', row.fields ? JSON.stringify(row.fields) : '');
          const remove = (table: string, collection: string, id: string) => write(`DELETE FROM syncline_${table} WHERE collection = ? AND id = ?`, collection, encodeId(id));

          return fn({
            getRecord: async (c, id) => (await byIds('records', c, [id])).map(toRecord)[0] ?? null,
            getRecords: async (c, ids) => (await byIds('records', c, ids)).map(toRecord),
            async listRecords(c, { after, limit = Infinity } = {}) {
              const out: RecordRow[] = [];
              let from = after === undefined ? '' : encodeId(after);
              while (out.length < limit) {
                const size = Math.min(PAGE, limit - out.length);
                const rows = await read('SELECT id, version, fields FROM syncline_records WHERE collection = ? AND id > ? ORDER BY id LIMIT CAST(? AS INTEGER)', c, from, String(size));
                for (const row of rows) out.push(toRecord(row));
                if (rows.length < size) break;
                from = (rows[rows.length - 1] as string[])[0] as string;
              }
              return out;
            },
            putRecord: (c, row) => put('records', c, row),
            deleteRecord: (c, id) => remove('records', c, id),

            getShadow: async (c, id) => (await byIds('shadows', c, [id])).map(toShadow)[0] ?? null,
            getShadows: async (c, ids) => (await byIds('shadows', c, ids)).map(toShadow),
            listShadowIds: async (c) => (await read('SELECT id FROM syncline_shadows WHERE collection = ?', c)).map(([id]) => decodeId(id as string)),
            putShadow: (c, row) => put('shadows', c, row),
            deleteShadow: (c, id) => remove('shadows', c, id),

            listOps: async (limit = -1) => toBody<OpRow>(await read('SELECT body FROM syncline_ops ORDER BY seq LIMIT CAST(? AS INTEGER)', String(limit))),
            listRecordOps: async (c, id) => toBody<OpRow>(await read('SELECT body FROM syncline_ops WHERE collection = ? AND record_id = ? ORDER BY seq', c, encodeId(id))),
            putOp: (op) => write('INSERT OR REPLACE INTO syncline_ops (op_id, collection, record_id, seq, body) VALUES (?, ?, ?, CAST(? AS INTEGER), ?)', encodeId(op.opId), op.collection, encodeId(op.recordId), String(op.seq), JSON.stringify(op)),
            deleteOp: (opId) => write('DELETE FROM syncline_ops WHERE op_id = ?', encodeId(opId)),
            countOps: async () => Number((await read('SELECT COUNT(*) FROM syncline_ops'))[0]?.[0]),

            listConflicts: async () => toBody<ConflictRow>(await read('SELECT body FROM syncline_conflicts ORDER BY at, id')),
            putConflict: (row) => write('INSERT OR REPLACE INTO syncline_conflicts (id, at, body) VALUES (?, CAST(? AS INTEGER), ?)', encodeId(row.id), String(row.at), JSON.stringify(row)),
            deleteConflict: (id) => write('DELETE FROM syncline_conflicts WHERE id = ?', encodeId(id)),

            getMeta: async (key) => (await read('SELECT value FROM syncline_meta WHERE key = ?', key))[0]?.[0] ?? null,
            setMeta: (key, value) => write('INSERT OR REPLACE INTO syncline_meta (key, value) VALUES (?, ?)', key, value),

            async clear() {
              for (const table of TABLES) await write(`DELETE FROM syncline_${table}`);
            },
          });
        }),
      );
      queue = result.catch(() => undefined);
      return result;
    },

    async close() {
      if (!opened) return;
      opened = false;
      await queue;
      await driver.close();
    },

    ...(driver.random ? { random: driver.random } : {}),
  };
}
