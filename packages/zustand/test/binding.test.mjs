import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSyncEngine, memoryStorage } from '@dukodevs/syncline';
import { VERSION, createSyncStore, createSyncZustand } from '@dukodevs/syncline-zustand';
import { createSyncServer } from '@dukodevs/syncline-server';
import { manualTimers, seededRandom, serverTransport } from '../../../test/support/harness.mjs';
import { createStore } from '../../../test/support/mini-zustand.mjs';

const tick = () => new Promise((r) => setImmediate(r));
const strip = (records) => records.map(({ id, ...rest }) => rest);

function world({ collections = { todos: {}, notes: {} } } = {}) {
  let now = 1_733_900_000_000;
  let seed = 1;
  const server = createSyncServer({ collections: { todos: {}, notes: {} }, now: () => ++now });
  const engine = (extra = {}) => createSyncEngine({ storage: memoryStorage(), transport: serverTransport(server), collections, schemaVersion: 1, wallClock: () => ++now, random: seededRandom(seed++), timers: manualTimers, ...extra });
  return { server, engine };
}

/** An app store with fields of its own next to the synced data. */
function connect(engine, options) {
  const sync = createSyncZustand(engine, options);
  const store = createStore((set) => ({ ...sync.slice, filter: 'all', setFilter: (filter) => set({ filter }) }));
  const todos = () => sync.selectors('todos').selectAll(store.getState());
  return { sync, store, todos };
}

/** Storage whose transactions can be made to wait or fail. */
function slowStorage() {
  const inner = memoryStorage();
  const control = { gate: null, fail: false };
  return {
    control,
    ...inner,
    async transaction(fn) {
      if (control.gate) await control.gate;
      if (control.fail) throw new Error('disk full');
      return inner.transaction(fn);
    },
  };
}
const gate = () => {
  let open;
  const promise = new Promise((r) => (open = r));
  return Object.assign(promise, { open });
};

test('VERSION matches package.json', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, version);
});

test('start() loads stored records into the app store, next to its own state', async () => {
  const { engine } = world();
  const storage = memoryStorage();
  const first = engine({ storage });
  await first.open();
  await first.batch(Array.from({ length: 1200 }, (_, n) => ({ kind: 'put', collection: 'todos', record: { n } })));

  const { sync, store, todos } = connect(engine({ storage }));
  assert.equal(sync.selectHydrated(store.getState()), false);
  await sync.start(store);
  assert.equal(sync.selectHydrated(store.getState()), true);
  assert.equal(todos().length, 1200);
  assert.deepEqual(todos().slice(0, 3).map((t) => t.n), [0, 1, 2]);
  assert.equal(sync.selectStatus(store.getState()).pending, 1200);

  store.getState().setFilter('done');
  assert.equal(store.getState().filter, 'done', 'the app keeps its own state');
  assert.equal(todos().length, 1200, 'and the synced data stays');
});

test('only real changes reach the store, named for the devtools middleware', async () => {
  const { engine } = world();
  const { sync, store } = connect(engine());
  const setState = store.setState;
  let calls = 0;
  store.setState = (partial, replace, action) => {
    calls++;
    assert.notEqual(partial.syncline, store.getState().syncline, `${action} changed nothing`);
    assert.equal(replace, false, 'merges, never replaces the app state');
    assert.match(action, /^syncline\//);
    setState(partial, replace, action);
  };
  await sync.start(store);
  await sync.actions.put('todos', { title: 'milk' });
  for (let i = 0; i < 3; i++) await sync.engine.sync();
  sync.engine.setOnline(true);
  assert.ok(calls > 0);
});

test('a write shows at once, resolves once stored, and is undone if storing fails', async () => {
  const { engine } = world();
  const storage = slowStorage();
  const { sync, store, todos } = connect(engine({ storage }));
  await sync.start(store);

  const wait = (storage.control.gate = gate());
  const put = sync.actions.put('todos', { title: 'milk' });
  assert.deepEqual(strip(todos()), [{ title: 'milk' }], 'in the same tick');
  const { id } = todos()[0];
  wait.open();
  assert.deepEqual(await put, { id, title: 'milk' });
  storage.control.gate = null;

  storage.control.fail = true;
  const patch = sync.actions.patch('todos', id, { title: 'oat milk' });
  assert.equal(todos()[0].title, 'oat milk');
  await assert.rejects(patch, /disk full/);
  assert.deepEqual(todos(), [{ id, title: 'milk' }], 'rolled back');
});

test('selectors return the same array until the collection changes', async () => {
  const { engine } = world();
  const { sync, store, todos } = connect(engine());
  await sync.start(store);
  await sync.actions.put('todos', { title: 'milk' });
  const all = todos();
  store.getState().setFilter('done');
  await sync.actions.put('notes', { text: 'hi' });
  assert.equal(todos(), all);
  assert.equal(sync.selectors('todos'), sync.selectors('todos'));
});

test('changes from another device arrive through sync', async () => {
  const { engine } = world();
  const phone = connect(engine());
  const laptop = connect(engine());
  await phone.sync.start(phone.store, { background: false });
  await laptop.sync.start(laptop.store, { background: false });

  const milk = await phone.sync.actions.put('todos', { title: 'milk' });
  await phone.sync.engine.sync();
  await laptop.sync.engine.sync();
  assert.deepEqual(laptop.todos(), [milk]);

  await laptop.sync.actions.patch('todos', milk.id, { done: true });
  await laptop.sync.engine.sync();
  await phone.sync.engine.sync();
  assert.deepEqual(phone.todos(), [{ ...milk, done: true }]);
});

test('setup mistakes have clear errors', async () => {
  const { engine } = world();
  const sync = createSyncZustand(engine());
  assert.throws(() => sync.start(createStore(() => ({ filter: 'all' }))), /no "syncline" state\. Spread sync\.slice/);
  await assert.rejects(sync.actions.put('todos', { title: 'early' }), /call sync\.start\(store\) before writing/);

  const store = createStore(() => ({ ...sync.slice }));
  await sync.start(store);
  assert.throws(() => sync.start(createStore(() => ({ ...sync.slice }))), /already belongs to another store/);
  assert.equal(await sync.start(store), undefined, 'starting twice with the same store is fine');
  assert.throws(() => sync.selectors('nope'), /not in the store/);
});

test('stop() stops updates; a write in flight still settles; start() picks up what changed', async () => {
  const { engine } = world();
  const storage = slowStorage();
  const { sync, store, todos } = connect(engine({ storage }));
  await sync.start(store);
  const wait = (storage.control.gate = gate());
  const put = sync.actions.put('todos', { title: 'milk' });
  sync.stop();
  wait.open();
  await put;
  storage.control.gate = null;
  assert.deepEqual(store.getState().syncline.open, [], 'nothing is left open');

  await sync.engine.put('todos', { title: 'unseen' });
  assert.equal(todos().some((t) => t.title === 'unseen'), false);
  await sync.start(store);
  assert.deepEqual(strip(todos()).map((t) => t.title).sort(), ['milk', 'unseen']);
});

test('conflicts and wipe', async () => {
  let now = 1_733_900_000_000;
  const server = createSyncServer({ collections: { todos: { conflict: 'manual' } }, now: () => ++now });
  let seed = 1;
  const make = () => connect(createSyncEngine({ storage: memoryStorage(), transport: serverTransport(server), collections: { todos: {} }, schemaVersion: 1, wallClock: () => ++now, random: seededRandom(seed++), timers: manualTimers }));
  const a = make();
  const b = make();
  await a.sync.start(a.store, { background: false });
  await b.sync.start(b.store, { background: false });
  const t = await a.sync.actions.put('todos', { title: 'milk' });
  await a.sync.engine.sync();
  await b.sync.engine.sync();
  await a.sync.actions.patch('todos', t.id, { title: 'oat milk' });
  await b.sync.actions.patch('todos', t.id, { title: 'soy milk' });
  await a.sync.engine.sync();
  await b.sync.engine.sync();
  await tick();
  const [conflict] = b.sync.selectConflicts(b.store.getState());
  assert.ok(conflict);
  await b.sync.actions.dismissConflict(conflict.id);
  await tick();
  assert.deepEqual(b.sync.selectConflicts(b.store.getState()), []);

  await b.sync.actions.wipe();
  await tick();
  assert.deepEqual(b.todos(), []);
});

test('createSyncStore is re-exported, for a store of its own', async () => {
  const { engine } = world();
  const sync = createSyncStore(engine());
  await sync.start();
  await sync.actions.put('todos', { title: 'milk' });
  assert.deepEqual(strip(sync.selectors('todos').selectAll(sync.getState())), [{ title: 'milk' }]);
});
