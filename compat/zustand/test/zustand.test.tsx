// The binding in real Zustand stores, rendered with React: hooks, middleware and types.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, create as render, type ReactTestRenderer } from 'react-test-renderer';
import { create, useStore } from 'zustand';
import { createJSONStorage, devtools, persist, subscribeWithSelector } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import { createStore } from 'zustand/vanilla';
import { createSyncEngine, memoryStorage, type Transport } from '@dukodevs/syncline';
import { createSyncStore, createSyncZustand, type SyncSlice } from '@dukodevs/syncline-zustand';
import { createSyncServer } from '@dukodevs/syncline-server';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Todo = { id: string; title: string; done: boolean };

function world() {
  const server = createSyncServer({ collections: { todos: {} } });
  const transport = { push: async (r: unknown) => (await server.push(r, { userId: 'u' })).body, pull: async (r: unknown) => (await server.pull(r, { userId: 'u' })).body } as Transport;
  return () => createSyncEngine({ storage: memoryStorage(), transport, collections: { todos: {} }, schemaVersion: 1, pollIntervalMs: 0 });
}

/** React reports broken rules (like a selector that returns a new array every time) with console.error. */
function watchConsole(t: { after(fn: () => void): void }) {
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    const message = args.map(String).join(' ');
    if (!message.startsWith('react-test-renderer is deprecated')) errors.push(message); // React 19 says so once
  };
  t.after(() => void (console.error = original));
  return errors;
}

const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());

test('a create() hook: own state next to the synced data, re-rendered on local and remote changes', async (t) => {
  const errors = watchConsole(t);
  const engine = world();
  const sync = createSyncZustand<{ todos: Todo }>(engine());
  const other = createSyncZustand<{ todos: Todo }>(engine());

  interface AppState extends SyncSlice {
    filter: 'all' | 'open';
    setFilter(filter: 'all' | 'open'): void;
  }
  const useApp = create<AppState>()((set) => ({ ...sync.slice, filter: 'all', setFilter: (filter) => set({ filter }) }));
  const useOther = create<SyncSlice>()(() => ({ ...other.slice }));
  t.after(() => (sync.stop(), other.stop()));

  const { selectAll } = sync.selectors('todos');
  let renders = 0;
  function Todos() {
    renders++;
    const todos: Todo[] = useApp(selectAll);
    const filter = useApp((s) => s.filter);
    const ready = useApp(sync.selectHydrated);
    const { pending } = useApp(sync.selectStatus);
    if (!ready) return <p>loading</p>;
    const shown = filter === 'all' ? todos : todos.filter((todo) => !todo.done);
    // Sorted by title: records made in the same millisecond on different devices have no set order.
    return <p>{`${shown.map((todo) => todo.title).sort().join(',')} (${pending} to sync)`}</p>;
  }

  let r!: ReactTestRenderer;
  await act(async () => void (r = render(<Todos />)));
  assert.match(text(r), /loading/);
  await act(() => sync.start(useApp, { background: false }));
  await act(() => other.start(useOther, { background: false }));
  assert.match(text(r), / \(0 to sync\)/);

  let milk!: Todo;
  await act(async () => void (milk = await sync.actions.put('todos', { title: 'milk', done: false })));
  assert.match(text(r), /milk \(1 to sync\)/);
  await act(async () => void (await sync.actions.patch('todos', milk.id, { done: true })));
  await act(async () => useApp.getState().setFilter('open'));
  assert.match(text(r), /\(1 to sync\)/);
  assert.doesNotMatch(text(r), /milk/, 'the done todo is hidden by the app\'s own filter');
  await act(async () => useApp.getState().setFilter('all'));

  // Another device adds a todo; it shows here after a sync.
  await other.actions.put('todos', { title: 'eggs', done: false });
  await other.engine.sync();
  await act(async () => void (await sync.engine.sync()));
  assert.match(text(r), /eggs,milk \(0 to sync\)/);

  // A sync re-renders once per real change of the synced state, not once per engine event.
  let changes = 0;
  const off = useApp.subscribe((state, previous) => void (state.syncline !== previous.syncline && changes++));
  const before = renders;
  await act(async () => void (await sync.engine.sync()));
  off();
  assert.ok(changes > 0 && renders - before <= changes, `${renders - before} renders for ${changes} changes`);
  assert.deepEqual(errors, []);
  act(() => r.unmount());
});

test('persist: the synced data is left out with partialize, and rehydrating does not overwrite it', async (t) => {
  const saved = new Map<string, string>();
  const storage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) };
  const sync = createSyncZustand<{ todos: Todo }>(world()());
  type AppState = SyncSlice & { theme: string };
  const useApp = create<AppState>()(
    persist((): AppState => ({ ...sync.slice, theme: 'light' }), {
      name: 'app',
      storage: createJSONStorage(() => storage),
      partialize: ({ syncline, ...rest }) => rest,
    }),
  );
  t.after(() => sync.stop());
  await sync.start(useApp, { background: false });
  await sync.actions.put('todos', { title: 'milk', done: false });
  useApp.setState({ theme: 'dark' });
  assert.deepEqual(JSON.parse(saved.get('app') as string).state, { theme: 'dark' });

  await useApp.persist.rehydrate();
  assert.equal(useApp.getState().theme, 'dark');
  assert.deepEqual(sync.selectors('todos').selectAll(useApp.getState()).map((todo) => todo.title), ['milk']);
});

test('devtools: each update is named after its action', async (t) => {
  // A stand-in for the browser extension: it records what the store reports.
  const names: string[] = [];
  const g = globalThis as { window?: unknown; __REDUX_DEVTOOLS_EXTENSION__?: unknown };
  const connection = { init() {}, send: (action: { type: string } | string) => void names.push(typeof action === 'string' ? action : action.type), subscribe: () => () => {}, unsubscribe() {}, error() {} };
  const hadWindow = 'window' in g;
  g.__REDUX_DEVTOOLS_EXTENSION__ = { connect: () => connection };
  if (!hadWindow) g.window = globalThis;
  t.after(() => {
    delete g.__REDUX_DEVTOOLS_EXTENSION__;
    if (!hadWindow) delete g.window;
  });

  const sync = createSyncZustand<{ todos: Todo }>(world()());
  const useApp = create<SyncSlice>()(devtools(() => ({ ...sync.slice }), { enabled: true, name: 'app' }));
  t.after(() => sync.stop());
  await sync.start(useApp, { background: false });
  await sync.actions.put('todos', { title: 'milk', done: false });
  assert.equal(sync.selectors('todos').selectTotal(useApp.getState()), 1);
  assert.ok(names.includes('syncline/changed') && names.includes('syncline/hydrated'), `devtools saw ${JSON.stringify(names)}`);
});

test('immer and subscribeWithSelector: the app edits its own state with drafts; the synced data keeps working', async (t) => {
  const sync = createSyncZustand<{ todos: Todo }>(world()());
  type AppState = SyncSlice & { tags: string[]; tag(name: string): void };
  const useApp = create<AppState>()(
    subscribeWithSelector(
      immer((set) => ({
        ...sync.slice,
        tags: [],
        tag: (name) => set((draft) => void draft.tags.push(name)),
      })),
    ),
  );
  t.after(() => sync.stop());
  const totals: number[] = [];
  useApp.subscribe(sync.selectors('todos').selectTotal, (total) => void totals.push(total));
  await sync.start(useApp, { background: false });
  const milk = await sync.actions.put('todos', { title: 'milk', done: false });
  useApp.getState().tag('shopping');
  await sync.actions.patch('todos', milk.id, { done: true });
  assert.deepEqual(useApp.getState().tags, ['shopping']);
  assert.deepEqual(sync.selectors('todos').selectAll(useApp.getState()), [{ ...milk, done: true }]);
  assert.deepEqual(totals, [1], 'subscribeWithSelector fires only when the total changes');
});

test('a vanilla createStore() store', async (t) => {
  const sync = createSyncZustand<{ todos: Todo }>(world()());
  const store = createStore<SyncSlice>()(() => ({ ...sync.slice }));
  t.after(() => sync.stop());
  await sync.start(store, { background: false });
  await sync.actions.put('todos', { title: 'milk', done: false });
  assert.equal(sync.selectors('todos').selectAll(store.getState())[0]?.title, 'milk');
});

test("createSyncStore works with Zustand's useStore, without a store of yours", async (t) => {
  const errors = watchConsole(t);
  const sync = createSyncStore<{ todos: Todo }>(world()());
  t.after(() => sync.stop());
  const { selectAll } = sync.selectors('todos');
  function Todos() {
    const todos: Todo[] = useStore(sync, selectAll);
    return <p>{todos.map((todo) => todo.title).join(',')}</p>;
  }
  let r!: ReactTestRenderer;
  await act(async () => void (r = render(<Todos />)));
  await act(() => sync.start({ background: false }));
  await act(async () => void (await sync.actions.put('todos', { title: 'milk', done: false })));
  assert.match(text(r), /milk/);
  assert.deepEqual(errors, []);
  act(() => r.unmount());
});
