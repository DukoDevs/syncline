import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSyncEngine, memoryStorage } from '@dukodevs/syncline';
import { VERSION, createSyncQuery } from '@dukodevs/syncline-tanstack-query';
import { createSyncServer } from '@dukodevs/syncline-server';
import { manualTimers, seededRandom, serverTransport } from '../../../test/support/harness.mjs';
import { createQueryClient } from '../../../test/support/mini-query.mjs';

const tick = () => new Promise((r) => setImmediate(r));
const strip = (records) => records.map(({ id, ...rest }) => rest);

function world({ collections = { todos: {}, notes: {} }, server: serverOptions = {} } = {}) {
  let now = 1_733_900_000_000;
  let seed = 1;
  const server = createSyncServer({ collections: { todos: {}, notes: {} }, now: () => ++now, ...serverOptions });
  const engine = (extra = {}) => createSyncEngine({ storage: memoryStorage(), transport: serverTransport(server), collections, schemaVersion: 1, wallClock: () => ++now, random: seededRandom(seed++), timers: manualTimers, ...extra });
  return { server, engine };
}

function connect(engine, options) {
  const client = createQueryClient();
  const sync = createSyncQuery(engine, client, options);
  const cached = (q) => client.getQueryData(q.queryKey);
  return { sync, client, cached };
}

test('VERSION matches package.json', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, version);
});

test('setup mistakes have clear errors', async () => {
  const { engine } = world();
  assert.throws(() => createSyncQuery(engine()), /pass your QueryClient/);
  const { sync, client } = connect(engine());
  assert.throws(() => sync.list('nope'), /unknown collection "nope"/);
  assert.throws(() => sync.pages('todos', 0), /pageSize/);
  await assert.rejects(client.fetchQuery(sync.list('todos')), /call sync\.start\(\) before reading/);
  await assert.rejects(sync.actions.put('todos', {}), /call sync\.start\(\)/);
});

test('every query reads the device: never stale, never paused offline, no retries', () => {
  const { engine } = world();
  const { sync } = connect(engine());
  for (const q of [sync.list('todos'), sync.record('todos', 'x'), sync.pages('todos'), sync.status(), sync.conflicts()]) {
    assert.equal(q.networkMode, 'always');
    assert.equal(q.staleTime, Infinity);
    assert.equal(q.retry, false);
    assert.equal(q.queryKey[0], 'syncline');
  }
  for (const m of [sync.mutations.put('todos'), sync.mutations.patch('todos'), sync.mutations.remove('todos'), sync.mutations.batch()]) assert.equal(m.networkMode, 'always');
  assert.deepEqual(sync.list('todos').queryKey, ['syncline', 'records', 'todos']);
  assert.deepEqual(connect(engine(), { prefix: 'work' }).sync.list('todos').queryKey, ['work', 'records', 'todos']);
});

test('a cached list follows writes without reading again, in order; uncached queries are not created', async () => {
  const { engine } = world();
  const storage = memoryStorage();
  const first = engine({ storage });
  await first.open();
  await first.batch(Array.from({ length: 3 }, (_, n) => ({ kind: 'put', collection: 'todos', record: { n } })));

  const { sync, client, cached } = connect(engine({ storage }));
  await sync.start();
  const todos = await client.fetchQuery(sync.list('todos'));
  assert.deepEqual(todos.map((t) => t.n), [0, 1, 2]);
  const fetches = client.log.fetches;

  const added = await sync.actions.put('todos', { n: 3 });
  assert.deepEqual(cached(sync.list('todos')).map((t) => t.n), [0, 1, 2, 3]);
  await sync.actions.patch('todos', todos[0].id, { n: 10 });
  assert.equal(cached(sync.list('todos'))[0].n, 10);
  assert.equal(cached(sync.list('todos'))[1], todos[1], 'unchanged records keep their reference');
  await sync.actions.remove('todos', added.id);
  assert.equal(cached(sync.list('todos')).length, 3);
  assert.equal(client.log.fetches, fetches, 'not read again');

  await sync.actions.put('notes', { text: 'hi' });
  assert.equal(client.getQueryCache().findAll({ queryKey: ['syncline', 'records', 'notes'] }).length, 0, 'no query made for notes');
});

test('a cached record follows its own changes only', async () => {
  const { engine } = world();
  const { sync, client, cached } = connect(engine());
  await sync.start();
  const milk = await sync.actions.put('todos', { title: 'milk' });
  const before = await client.fetchQuery(sync.record('todos', milk.id));
  assert.deepEqual(before, milk);
  assert.equal(await client.fetchQuery(sync.record('todos', 'missing')), null);

  await sync.actions.put('todos', { title: 'eggs' });
  assert.equal(cached(sync.record('todos', milk.id)), before, 'untouched');
  await sync.actions.patch('todos', milk.id, { done: true });
  assert.deepEqual(cached(sync.record('todos', milk.id)), { ...milk, done: true });
  await sync.actions.remove('todos', milk.id);
  assert.equal(cached(sync.record('todos', milk.id)), null);
});

test('a query that is loading when a change arrives is read again, so the change is not lost', async () => {
  const { engine } = world();
  const { sync, client } = connect(engine());
  await sync.start();
  const query = { queryKey: sync.list('todos').queryKey, options: sync.list('todos'), state: { data: undefined, fetchStatus: 'fetching', error: null } };
  client.queries.set(JSON.stringify(query.queryKey), query);
  await sync.actions.put('todos', { title: 'milk' });
  assert.ok(client.log.invalidated.some((f) => f.exact && JSON.stringify(f.queryKey) === JSON.stringify(query.queryKey)));
  await tick();
  assert.deepEqual(strip(client.getQueryData(query.queryKey)), [{ title: 'milk' }]);
});

test('changes from another device reach the cache', async () => {
  const { engine } = world();
  const phone = connect(engine());
  const laptop = connect(engine());
  await phone.sync.start({ background: false });
  await laptop.sync.start({ background: false });
  await laptop.client.fetchQuery(laptop.sync.list('todos'));
  const status = await laptop.client.fetchQuery(laptop.sync.status());

  const milk = await phone.sync.actions.put('todos', { title: 'milk' });
  await phone.sync.engine.sync();
  await laptop.sync.engine.sync();
  assert.deepEqual(laptop.cached(laptop.sync.list('todos')), [milk]);
  assert.notEqual(laptop.cached(laptop.sync.status()), status, 'the status query follows too');
  assert.equal(laptop.cached(laptop.sync.status()).lastSyncedAt, laptop.sync.engine.status().lastSyncedAt);
});

test('pages: read in id order, and read again after a change', async () => {
  const { engine } = world({ collections: { todos: {}, notes: { mirror: false } } });
  const { sync, client } = connect(engine());
  await sync.start();
  await sync.actions.batch(Array.from({ length: 5 }, (_, n) => ({ kind: 'put', collection: 'notes', record: { n } })));
  const q = sync.pages('notes', 2);
  const first = await q.queryFn({ pageParam: q.initialPageParam });
  assert.deepEqual(first.map((r) => r.n), [0, 1]);
  const second = await q.queryFn({ pageParam: q.getNextPageParam(first) });
  assert.deepEqual(second.map((r) => r.n), [2, 3]);
  assert.equal(q.getNextPageParam([{ id: 'x' }]), null, 'a short page is the last');

  await client.fetchQuery(q);
  client.log.invalidated.length = 0;
  await sync.actions.put('notes', { n: 5 });
  assert.ok(client.log.invalidated.some((f) => JSON.stringify(f.queryKey) === JSON.stringify(['syncline', 'pages', 'notes'])));
});

test('sortComparer orders the list', async () => {
  const { engine } = world();
  const { sync, client, cached } = connect(engine(), { sortComparer: { todos: (a, b) => a.title.localeCompare(b.title) } });
  await sync.start();
  await sync.actions.put('todos', { title: 'b' });
  await client.fetchQuery(sync.list('todos'));
  await sync.actions.put('todos', { title: 'a' });
  assert.deepEqual(cached(sync.list('todos')).map((t) => t.title), ['a', 'b']);
});

test("mutations: mutationFn stores the change; it reaches the cache", async () => {
  const { engine } = world();
  const { sync, client, cached } = connect(engine());
  await sync.start();
  await client.fetchQuery(sync.list('todos'));
  const milk = await sync.mutations.put('todos').mutationFn({ title: 'milk' });
  await sync.mutations.patch('todos').mutationFn({ id: milk.id, fields: { done: true } });
  assert.deepEqual(cached(sync.list('todos')), [{ ...milk, done: true }]);
  const [eggs] = await sync.mutations.batch().mutationFn([{ kind: 'put', collection: 'todos', record: { title: 'eggs' } }]);
  assert.equal(await sync.mutations.remove('todos').mutationFn(eggs.id), true);
  assert.deepEqual(sync.mutations.put('todos').mutationKey, ['syncline', 'put', 'todos']);
});

test('onlineManager tells the engine whether the device is online', async () => {
  const { engine } = world();
  const listeners = new Set();
  let online = false;
  const onlineManager = { isOnline: () => online, subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) };
  const { sync } = connect(engine(), { onlineManager });
  await sync.start({ background: false });
  assert.equal(sync.engine.status().online, false);
  online = true;
  for (const l of listeners) l(true);
  assert.equal(sync.engine.status().online, true);
  sync.stop();
  assert.equal(listeners.size, 0, 'unsubscribed on stop');
});

test('conflicts are read again when one arrives or is dismissed; wipe clears the queries', async () => {
  const { engine } = world({ collections: { todos: {} }, server: { collections: { todos: { conflict: 'manual' } } } });
  const a = connect(engine());
  const b = connect(engine());
  await a.sync.start({ background: false });
  await b.sync.start({ background: false });
  assert.deepEqual(await b.client.fetchQuery(b.sync.conflicts()), []);
  await b.client.fetchQuery(b.sync.list('todos'));

  const t = await a.sync.actions.put('todos', { title: 'milk' });
  await a.sync.engine.sync();
  await b.sync.engine.sync();
  await a.sync.actions.patch('todos', t.id, { title: 'oat milk' });
  await b.sync.actions.patch('todos', t.id, { title: 'soy milk' });
  await a.sync.engine.sync();
  await b.sync.engine.sync();
  await tick();
  const [conflict] = b.cached(b.sync.conflicts());
  assert.ok(conflict, 'b sees the conflict');
  await b.sync.actions.dismissConflict(conflict.id);
  await tick();
  assert.deepEqual(b.cached(b.sync.conflicts()), []);

  await b.sync.actions.wipe();
  assert.deepEqual(b.cached(b.sync.list('todos')), []);
});
