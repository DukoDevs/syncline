import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncEngine, memoryStorage } from '@dukodevs/syncline';
import { createSyncStore } from '@dukodevs/syncline/store';
import { createSyncServer } from '@dukodevs/syncline-server';
import { manualTimers, seededRandom, serverTransport } from '../../../test/support/harness.mjs';

const tick = () => new Promise((r) => setImmediate(r));
const strip = (records) => records.map(({ id, ...rest }) => rest);

function world({ collections = { todos: {}, notes: {} } } = {}) {
  let now = 1_733_900_000_000;
  let seed = 1;
  const server = createSyncServer({ collections: { todos: {}, notes: {} }, now: () => ++now });
  const engine = (extra = {}) => createSyncEngine({ storage: memoryStorage(), transport: serverTransport(server), collections, schemaVersion: 1, wallClock: () => ++now, random: seededRandom(seed++), timers: manualTimers, ...extra });
  return { server, engine };
}

function connect(engine, options) {
  const sync = createSyncStore(engine, options);
  const todos = () => sync.selectors('todos').selectAll(sync.getState());
  return { sync, todos };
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

test('start() loads stored records, then says hydrated', async () => {
  const { engine } = world();
  const storage = memoryStorage();
  const first = engine({ storage });
  await first.open();
  await first.batch(Array.from({ length: 1200 }, (_, n) => ({ kind: 'put', collection: 'todos', record: { n } })));

  const { sync, todos } = connect(engine({ storage }));
  assert.equal(sync.selectHydrated(sync.getState()), false);
  assert.equal(sync.getState(), sync.getInitialState());
  await sync.start();
  assert.equal(sync.selectHydrated(sync.getState()), true);
  assert.equal(todos().length, 1200);
  assert.deepEqual(todos().slice(0, 3).map((t) => t.n), [0, 1, 2], 'in creation order');
  assert.equal(sync.selectStatus(sync.getState()).pending, 1200);
  assert.notEqual(sync.getState(), sync.getInitialState());
  assert.equal(sync.getInitialState().hydrated, false, 'the initial state is never changed');
});

test('subscribe: called once per change with the new and the old state, and not after unsubscribing', async () => {
  const { engine } = world();
  const { sync } = connect(engine());
  await sync.start();
  const calls = [];
  const off = sync.subscribe((state, previous) => calls.push([state, previous]));
  const before = sync.getState();
  await sync.actions.put('todos', { title: 'milk' });
  assert.ok(calls.length >= 1);
  assert.equal(calls[0][1], before);
  assert.equal(calls[calls.length - 1][0], sync.getState());
  for (const [state, previous] of calls) assert.notEqual(state, previous, 'only real changes');

  const seen = calls.length;
  off();
  await sync.actions.put('todos', { title: 'eggs' });
  assert.equal(calls.length, seen);
});

test('getState and selectors return the same objects until something changes (useSyncExternalStore needs this)', async () => {
  const { engine } = world();
  const { sync, todos } = connect(engine());
  await sync.start();
  await sync.actions.put('todos', { title: 'milk' });
  const state = sync.getState();
  const all = todos();
  assert.equal(sync.getState(), state);
  assert.equal(todos(), all);
  assert.equal(sync.selectors('todos'), sync.selectors('todos'));

  // A change to another collection keeps this one's array.
  await sync.actions.put('notes', { text: 'hi' });
  assert.notEqual(sync.getState(), state);
  assert.equal(todos(), all);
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

test('optimistic: false shows a write once it is stored', async () => {
  const { engine } = world();
  const { sync, todos } = connect(engine(), { optimistic: false });
  await sync.start();
  const put = sync.actions.put('todos', { title: 'milk' });
  assert.deepEqual(todos(), []);
  await put;
  assert.deepEqual(strip(todos()), [{ title: 'milk' }]);
});

test('batch, remove and sortComparer', async () => {
  const { engine } = world();
  const { sync, todos } = connect(engine(), { sortComparer: { todos: (a, b) => a.title.localeCompare(b.title) } });
  await sync.start();
  const [b, a] = await sync.actions.batch([
    { kind: 'put', collection: 'todos', record: { title: 'b' } },
    { kind: 'put', collection: 'todos', record: { title: 'a' } },
  ]);
  assert.deepEqual(todos().map((t) => t.title), ['a', 'b']);
  assert.equal(await sync.actions.remove('todos', a.id), true);
  assert.equal(await sync.actions.remove('todos', a.id), false);
  assert.deepEqual(todos(), [b]);
  assert.deepEqual(sync.selectors('todos').selectById(sync.getState(), b.id), b);
  assert.equal(sync.selectors('todos').selectTotal(sync.getState()), 1);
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
  assert.equal(phone.sync.selectStatus(phone.sync.getState()).pending, 0);
});

test('mirror: false collections are not held, and the error says so', async () => {
  const { engine } = world({ collections: { todos: {}, notes: { mirror: false } } });
  const { sync } = connect(engine());
  await sync.start();
  assert.deepEqual(Object.keys(sync.getState().collections), ['todos']);
  assert.throws(() => sync.selectors('notes'), /not in the store/);
  // Writes still work; read them from the engine.
  const note = await sync.actions.put('notes', { text: 'hi' });
  assert.deepEqual(await sync.engine.get('notes', note.id), note);
});

test('writes before start() fail and are not left on screen; stop() stops updates', async () => {
  const { engine } = world();
  const { sync, todos } = connect(engine());
  await assert.rejects(sync.actions.put('todos', { title: 'early' }), /call sync\.start\(\) before writing/);
  assert.deepEqual(todos(), [], 'the optimistic copy was undone');

  await sync.start();
  await sync.actions.put('todos', { title: 'milk' });
  sync.stop();
  const state = sync.getState();
  await assert.rejects(sync.actions.put('todos', { title: 'late' }), /call sync\.start\(\)/);
  assert.deepEqual(sync.getState().collections.todos, state.collections.todos, 'the late write was undone');
  await sync.engine.put('todos', { title: 'unseen' });
  assert.deepEqual(strip(todos()), [{ title: 'milk' }], 'no updates while stopped');

  // Started again, it picks up what changed meanwhile.
  await sync.start();
  assert.deepEqual(strip(todos()), [{ title: 'milk' }, { title: 'unseen' }]);
});

test('conflicts: listed after a manual-policy conflict, and dismissed', async () => {
  let now = 1_733_900_000_000;
  const server = createSyncServer({ collections: { todos: { conflict: 'manual' } }, now: () => ++now });
  let seed = 1;
  const make = () => createSyncEngine({ storage: memoryStorage(), transport: serverTransport(server), collections: { todos: {} }, schemaVersion: 1, wallClock: () => ++now, random: seededRandom(seed++), timers: manualTimers });
  const a = createSyncStore(make());
  const b = createSyncStore(make());
  await a.start({ background: false });
  await b.start({ background: false });

  const t = await a.actions.put('todos', { title: 'milk' });
  await a.engine.sync();
  await b.engine.sync();
  await a.actions.patch('todos', t.id, { title: 'oat milk' });
  await b.actions.patch('todos', t.id, { title: 'soy milk' });
  await a.engine.sync();
  await b.engine.sync();
  await tick();
  const [conflict] = b.selectConflicts(b.getState());
  assert.ok(conflict, 'b sees the conflict');
  await b.actions.dismissConflict(conflict.id);
  await tick();
  assert.deepEqual(b.selectConflicts(b.getState()), []);
});

test('wipe() empties the state', async () => {
  const { engine } = world();
  const { sync, todos } = connect(engine());
  await sync.start();
  await sync.actions.put('todos', { title: 'milk' });
  await sync.actions.wipe();
  await tick();
  assert.deepEqual(todos(), []);
});

test('records made in the same millisecond are listed in the order they were made', async () => {
  const { engine } = world();
  // A frozen clock, and the platform's real random source: the case a fast device hits.
  const { sync, todos } = connect(engine({ wallClock: () => 1_733_900_000_000, random: undefined }));
  await sync.start();
  const made = [];
  for (let n = 0; n < 200; n++) made.push((await sync.actions.put('todos', { n })).n);
  const batch = await sync.actions.batch(Array.from({ length: 200 }, (_, i) => ({ kind: 'put', collection: 'todos', record: { n: 200 + i } })));
  for (const r of batch) made.push(r.n);
  assert.deepEqual(todos().map((t) => t.n), made);
  assert.deepEqual((await sync.engine.getAll('todos')).map((t) => t.n), made, 'and in storage');
});
