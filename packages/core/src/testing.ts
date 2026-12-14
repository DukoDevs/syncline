// @dukodevs/syncline/testing: the checks every storage adapter must pass. No test framework needed, so
// they also run in a browser or on a phone:
//
//   for (const check of storageChecks) test(check.name, () => check.run((name) => myStorage(name)));

import { createSyncEngine } from './engine.js';
import type { OpRow, RecordRow, StorageAdapter, StorageTx } from './storage.js';
import type { Transport } from './transport.js';
import type { Fields } from './types.js';
import { jsonEqual } from './validate.js';

/** Make an adapter. Two with the same name use the same data; a name not seen before has none. */
export type MakeStorage = (name: string) => StorageAdapter;

export interface StorageCheck {
  name: string;
  /** Rejects if the adapter breaks the rule. */
  run(make: MakeStorage): Promise<void>;
}

function same(actual: unknown, expected: unknown, what: string) {
  const show = (v: unknown) => (JSON.stringify(v) ?? 'undefined').slice(0, 300);
  if (!jsonEqual(actual, expected)) throw new Error(`${what}: expected ${show(expected)}, got ${show(actual)}`);
}

async function fails(promise: Promise<unknown>, message: string) {
  const error = await promise.then(() => null, (err: unknown) => err as Error);
  if (!error) throw new Error(`expected an error with "${message}"`);
  if (!String(error.message).includes(message)) throw error;
}

const op = (seq: number, extra: Partial<OpRow> = {}): OpRow => ({ opId: `op-${seq}`, clientId: 'c', seq, collection: 't', recordId: 'r1', kind: 'patch', fields: { n: seq }, baseVersion: null, hlc: `00000000000000${seq}:00000:c`, sent: false, ...extra });
const row = (id: string, fields: Fields = { of: id }): RecordRow => ({ id, fields, version: null });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

let runs = 0;
const checks: StorageCheck[] = [];
/** Each check gets storage with no data. `again()` closes it and opens the same data anew. */
function check(name: string, fn: (s: StorageAdapter, again: () => Promise<StorageAdapter>) => Promise<void>) {
  checks.push({
    name,
    async run(make) {
      const db = `check-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${++runs}`;
      let s = make(db);
      await s.open();
      try {
        await fn(s, async () => {
          await s.close();
          s = make(db);
          await s.open();
          return s;
        });
      } finally {
        await s.close();
      }
    },
  });
}
const get = (s: StorageAdapter, id: string) => s.transaction((tx) => tx.getRecord('t', id));

check('committed writes are there later, also after closing', async (first, again) => {
  const conflict = { id: 'op-1', collection: 't', recordId: 'r1', op: op(1), server: { version: '2', deleted: false, fields: { a: 1 } }, at: 5 };
  await first.transaction(async (tx) => {
    await tx.putRecord('t', { id: 'a', fields: { x: 1 }, version: '3' });
    await tx.putShadow('t', { id: 'a', fields: null, version: null });
    await tx.putOp(op(1));
    await tx.putConflict(conflict);
    await tx.setMeta('k', 'v');
  });
  const verify = (s: StorageAdapter) =>
    s.transaction(async (tx) => {
      same(await tx.getRecord('t', 'a'), { id: 'a', fields: { x: 1 }, version: '3' }, 'record');
      same(await tx.getShadow('t', 'a'), { id: 'a', fields: null, version: null }, 'shadow');
      same(await tx.listShadowIds('t'), ['a'], 'shadow ids');
      same(await tx.listOps(), [op(1)], 'ops');
      same(await tx.listConflicts(), [conflict], 'conflicts');
      same(await tx.getMeta('k'), 'v', 'meta');
      same(await tx.getMeta('missing'), null, 'missing meta');
      same(await tx.getRecord('t', 'missing'), null, 'missing record');
      same(await tx.getShadow('t', 'missing'), null, 'missing shadow');
    });
  await verify(first);
  await verify(await again());
});

check('a transaction that throws keeps nothing', async (s, again) => {
  await s.transaction((tx) => tx.putRecord('t', row('keep')));
  const change = async (tx: StorageTx) => {
    await tx.putRecord('t', row('lost'));
    await tx.deleteRecord('t', 'keep');
    await tx.putOp(op(1));
    same(await tx.countOps(), 1, 'inside the transaction');
  };
  await fails(s.transaction(async (tx) => (await change(tx), Promise.reject(new Error('boom')))), 'boom');
  await fails(s.transaction(async (tx) => (await change(tx), await tx.clear(), Promise.reject(new Error('boom')))), 'boom');
  const verify = (at: StorageAdapter) =>
    at.transaction(async (tx) => {
      same(ids(await tx.listRecords('t')), ['keep'], 'records');
      same(await tx.countOps(), 0, 'ops');
    });
  await verify(s);
  await verify(await again());
});

check('reads inside a transaction see its own writes', async (s) => {
  await s.transaction(async (tx) => {
    await tx.putRecord('t', row('a', { v: 1 }));
    same(await tx.getRecord('t', 'a'), row('a', { v: 1 }), 'after put');
    await tx.putRecord('t', row('a', { v: 2 }));
    same(await tx.getRecord('t', 'a'), row('a', { v: 2 }), 'after the second put');
    await tx.deleteRecord('t', 'a');
    same(await tx.getRecord('t', 'a'), null, 'after delete');
    same(await tx.listRecords('t'), [], 'list after delete');
  });
});

check('collections are separate', async (s) => {
  await s.transaction(async (tx) => {
    await tx.putRecord('a', row('x', { in: 'a' }));
    await tx.putRecord('ab', row('x', { in: 'ab' }));
    await tx.putShadow('a', { id: 'x', fields: null, version: null });
    await tx.putOp(op(1, { collection: 'a', recordId: 'x' }));
  });
  await s.transaction(async (tx) => {
    same(await tx.listRecords('a'), [row('x', { in: 'a' })], 'list');
    same(await tx.getRecord('ab', 'x'), row('x', { in: 'ab' }), 'get');
    same(await tx.listShadowIds('ab'), [], 'shadows');
    same(await tx.listRecordOps('ab', 'x'), [], 'ops');
  });
});

check('batched reads and pages, in plain string order', async (s) => {
  await s.transaction(async (tx) => {
    for (const id of ['b', 'B', 'a', 'é', 'c']) await tx.putRecord('t', row(id));
    await tx.putRecord('u', row('a'));
    await tx.putShadow('t', row('b'));
  });
  await s.transaction(async (tx) => {
    await tx.deleteRecord('t', 'c');
    await tx.putRecord('t', row('d'));
    same(ids(await tx.listRecords('t')), ['B', 'a', 'b', 'd', 'é'], 'all');
    same(ids(await tx.listRecords('t', { limit: 2 })), ['B', 'a'], 'first page');
    same(ids(await tx.listRecords('t', { after: 'a', limit: 2 })), ['b', 'd'], 'second page');
    same(ids(await tx.listRecords('t', { after: 'aa', limit: 1 })), ['b'], 'after an id that does not exist');
    same(await tx.listRecords('t', { after: 'é' }), [], 'past the end');
    same(ids(await tx.getRecords('t', ['d', 'c', 'nope', 'a'])).sort(), ['a', 'd'], 'getRecords');
    same(ids(await tx.getShadows('t', ['a', 'b'])), ['b'], 'getShadows');
    same(await tx.getRecords('t', []), [], 'no ids');
  });
});

check('any string works as an id and as a value', async (s, again) => {
  // NUL, control characters, quotes, an emoji, half of one, and code points that UTF-8 sorts differently.
  const odd = ['\u0000', '\u0000a', '\u0001', '\u00010', '\t', ' ', "'", '"', '%', 'a\u0000b', 'a', '\u007f', '\u0080', 'ÿ', '漢', '😀', '\ud83d', '\udc00', '', '￿', 'constructor', '__proto__'].sort();
  await s.transaction(async (tx) => {
    for (const id of odd) {
      await tx.putRecord('t', row(id, { value: id }));
      await tx.putShadow('t', row(id));
      await tx.putOp(op(odd.indexOf(id) + 1, { recordId: id }));
    }
  });
  await (await again()).transaction(async (tx) => {
    same(await tx.listRecords('t'), odd.map((id) => row(id, { value: id })), 'order and content');
    same((await tx.listShadowIds('t')).sort(), odd, 'shadow ids');
    same(ids(await tx.getRecords('t', odd)).sort(), odd, 'getRecords');
    for (const id of odd) {
      same((await tx.getRecord('t', id))?.fields, { value: id }, 'getRecord');
      same(ids((await tx.listRecordOps('t', id)).map((o) => ({ id: o.recordId }))), [id], 'listRecordOps');
      const next = odd[odd.indexOf(id) + 1];
      same(ids(await tx.listRecords('t', { after: id, limit: 1 })), next === undefined ? [] : [next], 'page after it');
    }
  });
});

check('every kind of JSON value comes back unchanged', async (s) => {
  const fields: Fields = { zero: 0, negative: -1.5, big: 9007199254740991, small: 5e-324, yes: true, no: false, nothing: null, empty: '', list: [1, [2, { deep: [] }]], object: { a: {} }, 'odd key " \n': 1, text: 'line\r\n  "quotes" \\ 漢😀' };
  await s.transaction((tx) => tx.putRecord('t', row('a', fields)));
  same((await get(s, 'a'))?.fields, fields, 'fields');
});

check('records of the largest size, more than fits in 2 MB together', async (s) => {
  const text = 'x漢😀'.repeat(28_000); // 8 bytes each; fields may be 256 KB
  const all = Array.from({ length: 12 }, (_, i) => `big-${i + 10}`);
  await s.transaction(async (tx) => {
    for (const id of all) await tx.putRecord('t', row(id, { text: id + text }));
  });
  for (const rows of await s.transaction(async (tx) => [await tx.listRecords('t'), await tx.getRecords('t', all)])) {
    same(ids(rows).sort(), all, 'ids');
    if (rows.some((r) => r.fields.text !== r.id + text)) throw new Error('a large value came back changed');
  }
});

check('thousands of rows in one transaction', async (s) => {
  const all = Array.from({ length: 2500 }, (_, i) => `id-${String(i).padStart(5, '0')}`);
  await s.transaction(async (tx) => {
    for (const id of all) await tx.putRecord('t', row(id));
  });
  await s.transaction(async (tx) => {
    same(ids(await tx.getRecords('t', all)).sort(), all, 'getRecords');
    same(ids(await tx.listRecords('t')), all, 'listRecords');
    same(ids(await tx.listRecords('t', { after: all[999] as string, limit: 1200 })), all.slice(1000, 2200), 'a long page');
  });
});

check('ops come back in seq order and putOp replaces by opId', async (s) => {
  await s.transaction(async (tx) => {
    for (const n of [50, 2, 9, 1]) await tx.putOp(op(n, { recordId: n === 2 ? 'r2' : 'r1' }));
    await tx.putOp(op(2, { fields: { n: 'replaced' }, recordId: 'r2', sent: true }));
  });
  await s.transaction(async (tx) => {
    const seqs = (ops: OpRow[]) => ops.map((o) => o.seq);
    same(seqs(await tx.listOps()), [1, 2, 9, 50], 'all, as numbers');
    same(seqs(await tx.listOps(2)), [1, 2], 'limited');
    same(seqs(await tx.listRecordOps('t', 'r1')), [1, 9, 50], 'of one record');
    same(await tx.listRecordOps('t', 'r2'), [op(2, { fields: { n: 'replaced' }, recordId: 'r2', sent: true })], 'replaced');
    await tx.deleteOp('op-9');
    same(await tx.countOps(), 3, 'count');
  });
});

check('stored values are copies', async (s) => {
  const list = [1];
  await s.transaction((tx) => tx.putRecord('t', row('a', { list })));
  list.push(2);
  const read = await get(s, 'a');
  same(read?.fields, { list: [1] }, 'after changing the original');
  (read?.fields.list as number[]).push(3);
  same((await get(s, 'a'))?.fields, { list: [1] }, 'after changing what was read');
});

check('clear() deletes everything', async (s) => {
  await s.transaction(async (tx) => {
    await tx.putRecord('t', row('a'));
    await tx.putShadow('t', row('a'));
    await tx.putOp(op(1));
    await tx.putConflict({ id: 'op-1', collection: 't', recordId: 'r1', op: op(1), server: { version: null, deleted: true }, at: 5 });
    await tx.setMeta('before', 'x');
  });
  await s.transaction(async (tx) => {
    await tx.clear();
    await tx.setMeta('after', 'clear');
  });
  await s.transaction(async (tx) => {
    same([await tx.listRecords('t'), await tx.listShadowIds('t'), await tx.listOps(), await tx.listConflicts()], [[], [], [], []], 'rows');
    same([await tx.getMeta('before'), await tx.getMeta('after')], [null, 'clear'], 'meta');
  });
});

check('transactions do not overlap', async (s) => {
  await s.transaction((tx) => tx.setMeta('n', '0'));
  const add = () =>
    s.transaction(async (tx) => {
      const n = Number(await tx.getMeta('n'));
      for (let i = 0; i < 5; i++) await tx.getRecord('t', 'a');
      await tx.setMeta('n', String(n + 1));
    });
  await Promise.all(Array.from({ length: 20 }, add));
  same(await s.transaction((tx) => tx.getMeta('n')), '20', 'no update is lost');
});

check('close() waits for a running transaction', async (s, again) => {
  const running = s.transaction(async (tx) => {
    for (let i = 0; i < 20; i++) await tx.putRecord('t', row(`r${i}`));
    await tx.setMeta('done', 'yes');
  });
  const next = await again();
  await running;
  same(await next.transaction((tx) => tx.getMeta('done')), 'yes', 'meta');
});

check('an engine works offline, restarts and then syncs', async (first, again) => {
  const sent: string[] = [];
  const stored = [{ collection: 'todos', id: 'remote', version: '9', deleted: false, fields: { n: 1 } as Fields }];
  let online = false;
  const transport: Transport = {
    async push({ ops }) {
      if (!online) throw new Error('offline');
      for (const o of ops) {
        sent.push(`${o.kind} ${JSON.stringify(o.fields)}`);
        stored.push({ collection: o.collection, id: o.recordId, version: '1', deleted: false, fields: o.fields ?? {} });
      }
      return { results: ops.map((o) => ({ opId: o.opId, status: 'applied', version: '1', deleted: false, fields: o.fields ?? {} })), serverHlc: '000000000000001:00000:server' };
    },
    async pull() {
      return { changes: stored, cursor: '9', hasMore: false, serverHlc: '000000000000001:00000:server' };
    },
  };
  const start = async (storage: StorageAdapter) => {
    const engine = createSyncEngine({ storage, transport, collections: { todos: {} }, schemaVersion: 1 });
    await engine.open();
    return engine;
  };
  let engine = await start(first);
  const { id } = await engine.put('todos', { title: 'milk' });
  if ((await engine.sync()).ok) throw new Error('sync should fail offline');
  const { clientId } = engine;
  await engine.close();

  online = true;
  engine = await start(await again());
  same([engine.clientId, engine.status().pending], [clientId, 1], 'client and outbox after the restart');
  same((await engine.sync()).ok, true, 'sync');
  same(sent, ['put {"title":"milk"}'], 'sent once');
  same(await engine.getAll('todos'), [{ id, title: 'milk' }, { id: 'remote', n: 1 }].sort((a, b) => (a.id < b.id ? -1 : 1)), 'records');
  await engine.close();
});

export const storageChecks: readonly StorageCheck[] = checks;
