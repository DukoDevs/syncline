// The storage adapter. One engine transaction is one IndexedDB transaction, which the browser
// keeps atomic, and keeps apart from those of other tabs.

import { syncError, type ConflictRow, type OpRow, type PageOptions, type RecordRow, type ShadowRow, type StorageAdapter, type StorageTx } from '@dukodevs/syncline';
import { tabPeers } from './peers.js';
import { platform, type IdbDatabase, type IdbRequest, type IdbTransaction } from './platform.js';

export interface IndexedDBStorageOptions {
  /** Database name. Use one per signed-in user to keep their data apart. Default `syncline`. */
  name?: string;
}

const VERSION = 1;
const STORES = ['records', 'shadows', 'ops', 'conflicts', 'meta'] as const;

function upgrade(db: IdbDatabase, from: number) {
  if (from < 1) {
    db.createObjectStore('records'); // key: [collection, id]
    db.createObjectStore('shadows'); // key: [collection, id]
    const ops = db.createObjectStore('ops', { keyPath: 'opId' });
    ops.createIndex('seq', 'seq');
    ops.createIndex('record', ['collection', 'recordId', 'seq']);
    db.createObjectStore('conflicts', { keyPath: 'id' });
    db.createObjectStore('meta'); // key: the meta key
  }
}

function toError(err: Error | null): Error {
  if (err && err.name === 'QuotaExceededError') return syncError('STORAGE_FULL', 'syncline: the browser has no room left for this site');
  return err ?? new Error('syncline: IndexedDB aborted the transaction');
}

function wait<T>(request: IdbRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(toError(request.error));
  });
}

/** Every key [...prefix, x], or only those after `after`. Arrays sort after strings and numbers. */
function under(prefix: string[], after?: string): unknown {
  const range = platform.IDBKeyRange as NonNullable<typeof platform.IDBKeyRange>;
  return range.bound(after === undefined ? prefix : [...prefix, after], [...prefix, []], after !== undefined);
}

function methods(t: IdbTransaction): StorageTx {
  const store = (name: (typeof STORES)[number]) => t.objectStore(name);
  const row = async <T>(name: 'records' | 'shadows' | 'meta', key: unknown) => ((await wait(store(name).get(key))) as T | undefined) ?? null;
  const rows = async <T>(name: 'records' | 'shadows', c: string, ids: string[]) => (await Promise.all(ids.map((id) => row<T>(name, [c, id])))).filter((r) => r !== null) as T[];
  // Writes do not wait for the browser's answer. If one fails, the whole transaction does.
  return {
    getRecord: (c, id) => row<RecordRow>('records', [c, id]),
    getRecords: (c, ids) => rows<RecordRow>('records', c, ids),
    listRecords: (c, { after, limit }: PageOptions = {}) => wait(store('records').getAll(under([c], after), limit)) as Promise<RecordRow[]>,
    putRecord: async (c, r) => void store('records').put(r, [c, r.id]),
    deleteRecord: async (c, id) => void store('records').delete([c, id]),

    getShadow: (c, id) => row<ShadowRow>('shadows', [c, id]),
    getShadows: (c, ids) => rows<ShadowRow>('shadows', c, ids),
    listShadowIds: async (c) => ((await wait(store('shadows').getAllKeys(under([c])))) as [string, string][]).map(([, id]) => id),
    putShadow: async (c, r) => void store('shadows').put(r, [c, r.id]),
    deleteShadow: async (c, id) => void store('shadows').delete([c, id]),

    listOps: (limit) => wait(store('ops').index('seq').getAll(null, limit)) as Promise<OpRow[]>,
    listRecordOps: (c, id) => wait(store('ops').index('record').getAll(under([c, id]))) as Promise<OpRow[]>,
    putOp: async (op) => void store('ops').put(op),
    deleteOp: async (opId) => void store('ops').delete(opId),
    countOps: () => wait(store('ops').count()),

    listConflicts: async () => ((await wait(store('conflicts').getAll())) as ConflictRow[]).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)),
    putConflict: async (r) => void store('conflicts').put(r),
    deleteConflict: async (id) => void store('conflicts').delete(id),

    getMeta: (key) => row<string>('meta', key),
    setMeta: async (key, value) => void store('meta').put(value, key),

    clear: async () => STORES.forEach((name) => store(name).clear()),
  };
}

export function indexedDBStorage({ name = 'syncline' }: IndexedDBStorageOptions = {}): StorageAdapter {
  let opened = false;
  let connection: Promise<IdbDatabase> | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  function connect(): Promise<IdbDatabase> {
    if (connection) return connection;
    const opening = new Promise<IdbDatabase>((resolve, reject) => {
      const { indexedDB } = platform;
      if (!indexedDB) throw new Error('syncline: this browser has no IndexedDB. Use memoryStorage() instead; data will not survive a reload');
      const request = indexedDB.open(name, VERSION);
      request.onupgradeneeded = (event) => upgrade(request.result, event.oldVersion);
      request.onerror = () => {
        const newer = request.error?.name === 'VersionError';
        reject(newer ? new Error('syncline: another tab runs a newer version of the app. Reload this one') : toError(request.error));
      };
      request.onsuccess = () => {
        const db = request.result;
        const drop = () => {
          if (connection === opening) connection = null;
        };
        // Safari can close connections in the background; the next transaction opens a new one.
        db.onclose = drop;
        // Another tab wants to upgrade or delete the database: do not stand in its way.
        db.onversionchange = () => {
          drop();
          db.close();
        };
        resolve(db);
      };
    });
    connection = opening;
    opening.catch(() => {
      if (connection === opening) connection = null;
    });
    return opening;
  }

  async function begin(): Promise<IdbTransaction> {
    // `strict`: on disk when it completes. Browsers that do not know the option ignore it.
    const start = async () => (await connect()).transaction(STORES, 'readwrite', { durability: 'strict' });
    try {
      return await start();
    } catch (err) {
      if ((err as Error).name !== 'InvalidStateError') throw err;
      connection = null; // closed without telling us
      return start();
    }
  }

  async function run<T>(fn: (tx: StorageTx) => Promise<T>): Promise<T> {
    const t = await begin();
    const finished = new Promise<void>((resolve, reject) => {
      t.oncomplete = () => resolve();
      t.onabort = () => reject(toError(t.error));
    });
    finished.catch(() => undefined);
    let result: T;
    try {
      result = await fn(methods(t));
    } catch (err) {
      try {
        t.abort();
      } catch {
        // A failed request already aborted it: that is the error to report.
      }
      const cause = await finished.then(() => null, (e: Error) => e);
      throw t.error ? cause : err;
    }
    await finished;
    return result;
  }

  return {
    async open() {
      await connect();
      opened = true;
    },

    transaction(fn) {
      if (!opened) return Promise.reject(new Error('indexedDBStorage: call open() first'));
      const result = queue.then(() => run(fn));
      queue = result.catch(() => undefined);
      return result;
    },

    async close() {
      if (!opened) return;
      opened = false;
      await queue;
      const db = await connection;
      connection = null;
      db?.close();
    },

    peers: tabPeers(name),
  };
}
