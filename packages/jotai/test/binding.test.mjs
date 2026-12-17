import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSyncEngine, memoryStorage } from '@dukodevs/syncline';
import { VERSION, createSyncAtoms } from '@dukodevs/syncline-jotai';
import { createSyncServer } from '@dukodevs/syncline-server';
import { manualTimers, seededRandom, serverTransport } from '../../../test/support/harness.mjs';
import { atom, createStore } from '../../../test/support/mini-jotai.mjs';

const tick = () => new Promise((r) => setImmediate(r));
const strip = (records) => records.map(({ id, ...rest }) => rest);

function world({ collections = { todos: {}, notes: {} } } = {}) {
  let now = 1_733_900_000_000;
  let seed = 1;
  const server = createSyncServer({ collections: { todos: {}, notes: {} }, now: () => ++now });
  const engine = (extra = {}) => createSyncEngine({ storage: memoryStorage(), transport: serverTransport(server), collections, schemaVersion: 1, wallClock: () => ++now, random: seededRandom(seed++), timers: manualTimers, ...extra });
  return { server, engine };
}

/** A binding and a Jotai store that uses its atoms, as a mounted component would. */
function connect(engine, options = {}) {
  const sync = createSyncAtoms(engine, { atom, ...options });
  const store = createStore();
  const offs = [sync.collection('todos'), sync.status, sync.hydrated, sync.conflicts].map((a) => store.sub(a, () => {}));
  const todos = () => store.get(sync.collection('todos'));
  return { sync, store, todos, off: () => offs.forEach((off) => off()) };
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

test("needs Jotai's atom", () => {
  const { engine } = world();
  assert.throws(() => createSyncAtoms(engine()), /pass Jotai's atom/);
  assert.throws(() => createSyncAtoms(engine(), {}), /pass Jotai's atom/);
});

test('start() loads stored records; the atoms follow, and are the same atom on every call', async () => {
  const { engine } = world();
  const storage = memoryStorage();
  const first = engine({ storage });
  await first.open();
  await first.batch(Array.from({ length: 1200 }, (_, n) => ({ kind: 'put', collection: 'todos', record: { n } })));

  const { sync, store, todos } = connect(engine({ storage }));
  assert.equal(store.get(sync.hydrated), false);
  await sync.start();
  assert.equal(store.get(sync.hydrated), true);
  assert.equal(todos().length, 1200);
  assert.deepEqual(todos().slice(0, 3).map((t) => t.n), [0, 1, 2]);
  assert.equal(store.get(sync.status).pending, 1200);
  assert.equal(sync.collection('todos'), sync.collection('todos'));
  assert.equal(sync.record('todos', todos()[0].id), sync.record('todos', todos()[0].id));
});

test('a write shows at once, resolves once stored, and is undone if storing fails', async () => {
  const { engine } = world();
  const storage = slowStorage();
  const { sync, todos } = connect(engine({ storage }));
  await sync.start();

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

test('subscribers of an atom run only when its value changes', async () => {
  const { engine } = world();
  const { sync, store } = connect(engine());
  await sync.start();
  const milk = await sync.actions.put('todos', { title: 'milk' });
  const seen = { todos: 0, record: 0, notes: 0 };
  store.sub(sync.collection('todos'), () => seen.todos++);
  store.sub(sync.record('todos', milk.id), () => seen.record++);
  store.sub(sync.collection('notes'), () => seen.notes++);

  await sync.actions.put('notes', { text: 'hi' });
  assert.deepEqual(seen, { todos: 0, record: 0, notes: 1 });
  await sync.actions.put('todos', { title: 'eggs' });
  assert.deepEqual(seen, { todos: 1, record: 0, notes: 1 }, 'another todo changes the list, not this record');
  await sync.actions.patch('todos', milk.id, { done: true });
  assert.equal(seen.record, 1);
  assert.deepEqual(store.get(sync.record('todos', milk.id)), { ...milk, done: true });
  assert.deepEqual(store.get(sync.entities('todos'))[milk.id], { ...milk, done: true });
  assert.equal(store.get(sync.record('todos', 'nope')), undefined);
});

test('several Jotai stores, and atoms used only after the records changed', async () => {
  const { engine } = world();
  const sync = createSyncAtoms(engine(), { atom });
  await sync.start();
  await sync.actions.put('todos', { title: 'milk' });

  // A store that starts using the atoms now gets the current state on mount.
  const a = createStore();
  const b = createStore();
  const offA = a.sub(sync.collection('todos'), () => {});
  b.sub(sync.collection('todos'), () => {});
  assert.deepEqual(strip(a.get(sync.collection('todos'))), [{ title: 'milk' }]);
  await sync.actions.put('todos', { title: 'eggs' });
  assert.equal(a.get(sync.collection('todos')).length, 2);
  assert.equal(b.get(sync.collection('todos')).length, 2);

  // Unmounted, a store stops following; mounted again, it catches up.
  offA();
  assert.equal(a.mountedCount(), 0, 'onMount cleaned up');
  await sync.actions.put('todos', { title: 'bread' });
  a.sub(sync.collection('todos'), () => {});
  assert.equal(a.get(sync.collection('todos')).length, 3);
});

test('changes from another device arrive through sync', async () => {
  const { engine } = world();
  const phone = connect(engine());
  const laptop = connect(engine());
  await phone.sync.start({ background: false });
  await laptop.sync.start({ background: false });

  const milk = await phone.sync.actions.put('todos', { title: 'milk' });
  await phone.sync.engine.sync();
  await laptop.sync.engine.sync();
  assert.deepEqual(laptop.todos(), [milk]);
  await laptop.sync.actions.patch('todos', milk.id, { done: true });
  await laptop.sync.engine.sync();
  await phone.sync.engine.sync();
  assert.deepEqual(phone.todos(), [{ ...milk, done: true }]);
});

test('sortComparer, mirror: false and unknown collections', async () => {
  const { engine } = world({ collections: { todos: {}, notes: { mirror: false } } });
  const { sync, todos } = connect(engine(), { sortComparer: { todos: (x, y) => x.title.localeCompare(y.title) } });
  await sync.start();
  await sync.actions.batch([
    { kind: 'put', collection: 'todos', record: { title: 'b' } },
    { kind: 'put', collection: 'todos', record: { title: 'a' } },
  ]);
  assert.deepEqual(todos().map((t) => t.title), ['a', 'b']);
  assert.throws(() => sync.collection('notes'), /not in the store/);
  assert.throws(() => sync.record('nope', 'x'), /not in the store/);
});

test('conflicts, wipe, stop, and the store for code outside Jotai', async () => {
  let now = 1_733_900_000_000;
  const server = createSyncServer({ collections: { todos: { conflict: 'manual' } }, now: () => ++now });
  let seed = 1;
  const make = () => connect(createSyncEngine({ storage: memoryStorage(), transport: serverTransport(server), collections: { todos: {} }, schemaVersion: 1, wallClock: () => ++now, random: seededRandom(seed++), timers: manualTimers }));
  const a = make();
  const b = make();
  await a.sync.start({ background: false });
  await b.sync.start({ background: false });
  const t = await a.sync.actions.put('todos', { title: 'milk' });
  await a.sync.engine.sync();
  await b.sync.engine.sync();
  await a.sync.actions.patch('todos', t.id, { title: 'oat milk' });
  await b.sync.actions.patch('todos', t.id, { title: 'soy milk' });
  await a.sync.engine.sync();
  await b.sync.engine.sync();
  await tick();
  const [conflict] = b.store.get(b.sync.conflicts);
  assert.ok(conflict);
  assert.equal(b.sync.store.selectConflicts(b.sync.store.getState()).length, 1);
  await b.sync.actions.dismissConflict(conflict.id);
  await tick();
  assert.deepEqual(b.store.get(b.sync.conflicts), []);

  await b.sync.actions.wipe();
  await tick();
  assert.deepEqual(b.todos(), []);

  a.sync.stop();
  await assert.rejects(a.sync.actions.put('todos', { title: 'late' }), /call sync\.start\(\) before writing/);
});
