// Several engines on the same data, like browser tabs. The simulator covers random schedules; these
// are the narrow ones it rarely hits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncEngine, memoryStorage } from '@dukodevs/syncline';
import { createSyncServer } from '@dukodevs/syncline-server';
import { seededRandom, serverTransport } from './support/harness.mjs';

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

/** A server, and tabs that share one storage. `exclusive` defaults to a platform without locks. */
function browser({ exclusive = (fn) => fn() } = {}) {
  let now = 1_733_900_000_000;
  let seed = 1;
  const server = createSyncServer({ collections: { todos: {} }, now: () => ++now });
  const shared = memoryStorage();
  const tabs = [];
  async function tab() {
    const held = [];
    const t = {
      hold: false,
      requests: 0,
      timer: null,
      /** Run the pending timer, as if its time had come. */
      fire() {
        const { timer } = t;
        t.timer = null;
        timer?.();
      },
      /** Let the oldest held answer through. */
      async release() {
        held.shift()();
        await settle();
      },
    };
    const direct = serverTransport(server);
    const call = (method) => async (request) => {
      t.requests++;
      const answer = await direct[method](request);
      if (t.hold) await new Promise((r) => held.push(r));
      return answer;
    };
    const storage = {
      ...shared,
      close: async () => {},
      peers: {
        post: (m) => tabs.forEach((o) => o !== t && setImmediate(() => o.receive?.(JSON.parse(JSON.stringify(m))))),
        listen: (fn) => ((t.receive = fn), () => (t.receive = null)),
        exclusive,
      },
    };
    tabs.push(t);
    t.engine = createSyncEngine({ storage, transport: { push: call('push'), pull: call('pull') }, collections: { todos: {} }, schemaVersion: 1, wallClock: () => ++now, random: seededRandom(seed++), timers: { setTimeout: (fn) => (t.timer = fn), clearTimeout: () => (t.timer = null) } });
    t.shown = new Map();
    t.engine.on('changed', (e) => {
      for (const r of e.upserted) t.shown.set(r.id, r);
      for (const id of e.removed) t.shown.delete(id);
    });
    await t.engine.open();
    return t;
  }
  const write = (kind, id, fields) => server.write([{ kind, collection: 'todos', id, ...(fields ? { fields } : {}) }]);
  return { server, tab, write };
}

test('a write in one tab shows in the others, and either tab can send it', async () => {
  const { tab, server } = browser();
  const [a, b] = [await tab(), await tab()];
  assert.equal(a.engine.clientId, b.engine.clientId);
  const { id } = await a.engine.put('todos', { title: 'milk' });
  await settle();
  assert.deepEqual([...b.shown.values()], [{ id, title: 'milk' }]);
  assert.equal(b.engine.status().pending, 1);
  await b.engine.patch('todos', id, { done: true });
  assert.equal((await b.engine.sync()).pushed, 1);
  await settle();
  assert.deepEqual((await server.records())[0].fields, { title: 'milk', done: true });
  assert.deepEqual([...a.shown.values()], [{ id, title: 'milk', done: true }]);
  assert.equal(a.engine.status().pending, 0);
  assert.ok(a.engine.status().lastSyncedAt);
});

test('a pull answer that another tab overtook is dropped', async () => {
  const { tab, write } = browser();
  const [a, b] = [await tab(), await tab()];
  await a.engine.sync();
  await write('put', 'x', { n: 1 });
  a.hold = true;
  const slow = a.engine.sync(); // a's answer has x, and is on its way
  await settle();
  await write('delete', 'x');
  await b.engine.sync(); // b has already seen x deleted
  await write('put', 'y', { n: 2 });
  b.hold = true;
  const next = b.engine.sync(); // b's next request starts after the delete
  await settle();
  a.hold = false;
  await a.release();
  b.hold = false;
  await b.release();
  await Promise.all([slow, next]);
  await a.engine.sync();
  assert.deepEqual((await a.engine.getAll('todos')).map((r) => r.id), ['y'], 'x does not come back');
});

test('two tabs that push the same change handle its answer once', async () => {
  const { tab, write } = browser();
  const [a, b] = [await tab(), await tab()];
  await a.engine.put('todos', { id: 'x', n: 1 });
  a.hold = true;
  const slow = a.engine.sync(); // sent, and a waits for the answer
  await settle();
  await b.engine.sync();
  await write('patch', 'x', { n: 2 });
  await b.engine.sync();
  assert.deepEqual(await b.engine.getAll('todos'), [{ id: 'x', n: 2 }]);
  a.hold = false;
  await a.release();
  await slow;
  assert.deepEqual(await b.engine.getAll('todos'), [{ id: 'x', n: 2 }], 'the late answer does not bring back n: 1');
});

test('after a wipe, a late answer for the old data is dropped', async () => {
  const { tab, write } = browser();
  const [a, b] = [await tab(), await tab()];
  await write('put', 'private', { n: 1 });
  a.hold = true;
  const slow = a.engine.sync(); // a first sync, so the cursor is null before and after the wipe
  await settle();
  const oldClient = b.engine.clientId;
  await b.engine.wipe();
  await settle();
  assert.notEqual(b.engine.clientId, oldClient);
  const pulls = a.requests;
  await a.release();
  assert.deepEqual(await b.engine.getAll('todos'), [], 'nothing from before the wipe');
  assert.equal(a.requests, pulls + 1, 'a asks again, as the new client');
  a.hold = false;
  await a.release();
  await slow;
  assert.equal(a.engine.clientId, b.engine.clientId);
});

test('conflicts appear and go in every tab', async () => {
  const { tab } = browser();
  const [a, b] = [await tab(), await tab()];
  const gone = [];
  b.engine.on('resolved', (ids) => gone.push(...ids));
  await a.engine.dismissConflict('op-1');
  await settle();
  assert.deepEqual(gone, ['op-1']);
});

test('with locks, background syncs of several tabs make one round of requests', async () => {
  let last = Promise.resolve();
  const { tab } = browser({ exclusive: (fn) => (last = last.then(fn)) });
  const tabs = [await tab(), await tab(), await tab()];
  for (const t of tabs) t.engine.start();
  for (const t of tabs) t.fire();
  await settle();
  assert.equal(tabs.reduce((n, t) => n + t.requests, 0), 1, 'one pull');
  for (const t of tabs) assert.ok(t.engine.status().lastSyncedAt, 'every tab knows it is synced');

  // A tab writes and closes before it syncs: another one sends the change.
  await tabs[0].engine.put('todos', { n: 1 });
  await tabs[0].engine.close();
  await settle();
  tabs[1].fire();
  await settle();
  assert.equal(tabs[1].engine.status().pending, 0);
  assert.equal(tabs[2].engine.status().pending, 0);
  // sync() always asks the server, also just after another tab did.
  const { requests } = tabs[2];
  await tabs[2].engine.sync();
  assert.equal(tabs[2].requests, requests + 1);
});

test('close() does not wait for a lock another tab holds', async () => {
  const { tab } = browser({ exclusive: () => new Promise(() => {}) });
  const a = await tab();
  void a.engine.sync();
  await a.engine.close();
});
