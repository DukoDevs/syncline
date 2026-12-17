// The binding with real Jotai, rendered with React: atoms, Providers, derived atoms and types.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, create as render, type ReactTestRenderer } from 'react-test-renderer';
import { Provider, atom, createStore, useAtomValue, useSetAtom } from 'jotai';
import { selectAtom } from 'jotai/utils';
import { createSyncEngine, memoryStorage, type SyncStatus, type Transport } from '@dukodevs/syncline';
import { createSyncAtoms } from '@dukodevs/syncline-jotai';
import { createSyncServer } from '@dukodevs/syncline-server';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Todo = { id: string; title: string; done: boolean };

function world() {
  const server = createSyncServer({ collections: { todos: {} } });
  const transport = { push: async (r: unknown) => (await server.push(r, { userId: 'u' })).body, pull: async (r: unknown) => (await server.pull(r, { userId: 'u' })).body } as Transport;
  return () => createSyncEngine({ storage: memoryStorage(), transport, collections: { todos: {} }, schemaVersion: 1, pollIntervalMs: 0 });
}

/** React reports broken rules with console.error. React 19 also says once that react-test-renderer is deprecated. */
function watchConsole(t: { after(fn: () => void): void }) {
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    const message = args.map(String).join(' ');
    if (!message.startsWith('react-test-renderer is deprecated')) errors.push(message);
  };
  t.after(() => void (console.error = original));
  return errors;
}

const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());

test('components follow local and remote changes; derived atoms of your own build on the synced ones', async (t) => {
  const errors = watchConsole(t);
  const engine = world();
  const sync = createSyncAtoms<{ todos: Todo }>(engine(), { atom });
  const other = createSyncAtoms<{ todos: Todo }>(engine(), { atom });
  t.after(() => (sync.stop(), other.stop()));

  const filterAtom = atom<'all' | 'open'>('all');
  const shownAtom = atom((get) => {
    const todos: Todo[] = get(sync.collection('todos'));
    return get(filterAtom) === 'all' ? todos : todos.filter((todo) => !todo.done);
  });
  let renders = 0;
  let setFilter!: (f: 'all' | 'open') => void;
  function Todos() {
    renders++;
    const shown = useAtomValue(shownAtom);
    const ready: boolean = useAtomValue(sync.hydrated);
    const status: SyncStatus = useAtomValue(sync.status);
    setFilter = useSetAtom(filterAtom);
    if (!ready) return <p>loading</p>;
    // Sorted by title: records made in the same millisecond have no set order.
    return <p>{`${shown.map((todo) => todo.title).sort().join(',')} (${status.pending} to sync)`}</p>;
  }

  let r!: ReactTestRenderer;
  await act(async () => void (r = render(<Todos />)));
  assert.match(text(r), /loading/);
  await act(() => sync.start({ background: false }));
  await other.start({ background: false });
  assert.match(text(r), / \(0 to sync\)/);

  let milk!: Todo;
  await act(async () => void (milk = await sync.actions.put('todos', { title: 'milk', done: false })));
  assert.match(text(r), /milk \(1 to sync\)/);
  await act(async () => void (await sync.actions.patch('todos', milk.id, { done: true })));
  await act(async () => setFilter('open'));
  assert.doesNotMatch(text(r), /milk/);
  await act(async () => setFilter('all'));

  await other.actions.put('todos', { title: 'eggs', done: false });
  await other.engine.sync();
  await act(async () => void (await sync.engine.sync()));
  assert.match(text(r), /eggs,milk \(0 to sync\)/);

  // A sync re-renders once per real change of what the component reads, not once per engine event.
  let changes = 0;
  const off = sync.store.subscribe((state, previous) => void (state.status !== previous.status && changes++));
  const before = renders;
  await act(async () => void (await sync.engine.sync()));
  off();
  assert.ok(changes > 0 && renders - before <= changes, `${renders - before} renders for ${changes} changes`);
  assert.deepEqual(errors, []);
  act(() => r.unmount());
});

test('one record: re-rendered for its own changes only', async (t) => {
  const errors = watchConsole(t);
  const sync = createSyncAtoms<{ todos: Todo }>(world()(), { atom });
  t.after(() => sync.stop());
  await sync.start({ background: false });
  const milk = await sync.actions.put('todos', { title: 'milk', done: false });
  let renders = 0;
  function One({ id }: { id: string }) {
    renders++;
    const todo: Todo | undefined = useAtomValue(sync.record('todos', id));
    return <p>{todo ? `${todo.title} ${todo.done}` : 'gone'}</p>;
  }
  let r!: ReactTestRenderer;
  await act(async () => void (r = render(<One id={milk.id} />)));
  const first = renders;
  await act(async () => void (await sync.actions.put('todos', { title: 'eggs', done: false })));
  assert.equal(renders, first, 'another record changed: no render');
  await act(async () => void (await sync.actions.patch('todos', milk.id, { done: true })));
  assert.match(text(r), /milk true/);
  await act(async () => void (await sync.actions.remove('todos', milk.id)));
  assert.match(text(r), /gone/);
  assert.deepEqual(errors, []);
  act(() => r.unmount());
});

test('Providers and createStore(): each Jotai store follows the same records', async (t) => {
  const sync = createSyncAtoms<{ todos: Todo }>(world()(), { atom });
  t.after(() => sync.stop());
  await sync.start({ background: false });
  await sync.actions.put('todos', { title: 'milk', done: false });

  const a = createStore();
  const b = createStore();
  const titles = (s: typeof a) => s.get(sync.collection('todos')).map((todo) => todo.title).sort(); // same-millisecond records have no set order
  const offA = a.sub(sync.collection('todos'), () => {});
  const offB = b.sub(sync.collection('todos'), () => {});
  assert.deepEqual(titles(a), ['milk'], 'current on mount');
  await sync.actions.put('todos', { title: 'eggs', done: false });
  assert.deepEqual(titles(a), ['eggs', 'milk']);
  assert.deepEqual(titles(b), ['eggs', 'milk']);
  offA();
  offB();

  function Count() {
    return <p>{useAtomValue(sync.collection('todos')).length}</p>;
  }
  let r!: ReactTestRenderer;
  await act(async () => void (r = render(<Provider store={createStore()}><Count /></Provider>)));
  assert.match(text(r), /2/);
  act(() => r.unmount());
});

test('jotai/utils selectAtom over the state atom', async (t) => {
  const sync = createSyncAtoms<{ todos: Todo }>(world()(), { atom });
  t.after(() => sync.stop());
  const pending = selectAtom(sync.state, (state) => state.status.pending);
  const s = createStore();
  const seen: number[] = [];
  s.sub(pending, () => void seen.push(s.get(pending)));
  await sync.start({ background: false });
  await sync.actions.put('todos', { title: 'milk', done: false });
  assert.equal(s.get(pending), 1);
  assert.ok(seen.includes(1));
});
