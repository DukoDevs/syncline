// The binding with real TanStack Query 5, rendered with React: queries, mutations, pages, being
// offline, and types.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, create as render, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, onlineManager, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { QueryObserver } from '@tanstack/query-core';
import { createSyncEngine, memoryStorage, type SyncStatus, type Transport } from '@dukodevs/syncline';
import { createSyncQuery } from '@dukodevs/syncline-tanstack-query';
import { createSyncServer } from '@dukodevs/syncline-server';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Todo = { id: string; title: string; done: boolean };
type Note = { id: string; n: number };

function world() {
  const server = createSyncServer({ collections: { todos: {}, notes: {} } });
  const transport = { push: async (r: unknown) => (await server.push(r, { userId: 'u' })).body, pull: async (r: unknown) => (await server.pull(r, { userId: 'u' })).body } as Transport;
  return () => createSyncEngine({ storage: memoryStorage(), transport, collections: { todos: {}, notes: { mirror: false } }, schemaVersion: 1, pollIntervalMs: 0 });
}

/** No garbage-collection timers, so the test process can end. */
const newClient = () => new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });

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
const until = async (test: () => boolean, what: string) => {
  for (let i = 0; i < 100 && !test(); i++) await act(() => new Promise((r) => setTimeout(r, 5)));
  assert.ok(test(), `waited for ${what}`);
};

test('useQuery and useMutation: local writes and remote changes reach the screen, without reading again', async (t) => {
  const errors = watchConsole(t);
  const engine = world();
  const client = newClient();
  const sync = createSyncQuery<{ todos: Todo; notes: Note }>(engine(), client);
  const other = createSyncQuery<{ todos: Todo; notes: Note }>(engine(), newClient());
  t.after(() => (sync.stop(), other.stop(), client.clear()));
  let reads = 0;
  const getAll = sync.engine.getAll;
  sync.engine.getAll = (c) => (reads++, getAll(c));

  let add!: (title: string) => Promise<Todo>;
  function Todos() {
    const { data: todos } = useQuery(sync.list('todos'));
    const { data: status } = useQuery(sync.status());
    const put = useMutation(sync.mutations.put('todos'));
    add = (title) => put.mutateAsync({ title, done: false });
    if (!todos || !status) return <p>loading</p>;
    const typed: Todo[] = todos;
    const s: SyncStatus = status;
    // Sorted by title: records made in the same millisecond on different devices have no set order.
    return <p>{`${typed.map((todo) => todo.title).sort().join(',')} (${s.pending} to sync)`}</p>;
  }

  let r!: ReactTestRenderer;
  await act(async () => void (r = render(<QueryClientProvider client={client}><Todos /></QueryClientProvider>)));
  await act(() => sync.start({ background: false }));
  await other.start({ background: false });
  await until(() => text(r).includes('(0 to sync)'), 'the first read');
  const first = reads;

  await act(async () => void (await add('milk')));
  await until(() => text(r).includes('milk (1 to sync)'), 'the new todo');

  await other.actions.put('todos', { title: 'eggs', done: false });
  await other.engine.sync();
  await act(async () => void (await sync.engine.sync()));
  await until(() => text(r).includes('eggs,milk (0 to sync)'), 'the todo from the other device');
  assert.equal(reads, first, 'the cache was updated in place, never read again');
  assert.deepEqual(errors, []);
  act(() => r.unmount());
});

test("offline (TanStack's onlineManager says so), queries and mutations still run, and the engine is told", async (t) => {
  const client = newClient();
  const sync = createSyncQuery<{ todos: Todo; notes: Note }>(world()(), client, { onlineManager });
  t.after(() => (sync.stop(), client.clear(), onlineManager.setOnline(true)));
  await sync.start({ background: false });
  onlineManager.setOnline(false);
  assert.equal(sync.engine.status().online, false, 'the engine follows onlineManager');

  const observer = new QueryObserver(client, sync.list('todos'));
  const off = observer.subscribe(() => {});
  t.after(off);
  for (let i = 0; i < 50 && observer.getCurrentResult().data === undefined; i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(observer.getCurrentResult().data, [], 'the query ran while offline');
  assert.notEqual(observer.getCurrentResult().fetchStatus, 'paused');

  const milk = await client.getMutationCache().build(client, sync.mutations.put('todos')).execute({ title: 'milk', done: false });
  assert.equal(milk.title, 'milk', 'the mutation ran while offline');
  assert.deepEqual(client.getQueryData(sync.list('todos').queryKey), [milk]);
  assert.equal(sync.engine.status().pending, 1, 'and waits to sync');
  onlineManager.setOnline(true);
  assert.equal(sync.engine.status().online, true);
});

test('useInfiniteQuery over a mirror: false collection, read again after a change', async (t) => {
  const errors = watchConsole(t);
  const client = newClient();
  const sync = createSyncQuery<{ todos: Todo; notes: Note }>(world()(), client);
  t.after(() => (sync.stop(), client.clear()));
  await sync.start({ background: false });
  await sync.actions.batch(Array.from({ length: 5 }, (_, n) => ({ kind: 'put' as const, collection: 'notes' as const, record: { n } })));

  let more!: () => Promise<unknown>;
  function Notes() {
    const { data, fetchNextPage, hasNextPage } = useInfiniteQuery(sync.pages('notes', 2));
    more = fetchNextPage;
    const notes: Note[] = data ? data.pages.flat() : [];
    // Pages are in id order; records made in the same millisecond may not be in creation order.
    return <p>{`${notes.length} notes: ${notes.map((note) => note.n).sort().join(',')}${hasNextPage ? ' more' : ''}`}</p>;
  }
  let r!: ReactTestRenderer;
  await act(async () => void (r = render(<QueryClientProvider client={client}><Notes /></QueryClientProvider>)));
  await until(() => text(r).includes('2 notes') && text(r).includes('more'), 'the first page');
  await act(async () => void (await more()));
  await act(async () => void (await more()));
  await until(() => text(r).includes('5 notes: 0,1,2,3,4') && !text(r).includes('more'), 'all pages');

  await act(async () => void (await sync.actions.put('notes', { n: 5 })));
  await until(() => text(r).includes('6 notes: 0,1,2,3,4,5'), 'the new note after reading again');
  assert.deepEqual(errors, []);
  act(() => r.unmount());
});

test('one record, and conflicts and status as queries', async (t) => {
  const client = newClient();
  const sync = createSyncQuery<{ todos: Todo; notes: Note }>(world()(), client);
  t.after(() => (sync.stop(), client.clear()));
  await sync.start({ background: false });
  const milk = await sync.actions.put('todos', { title: 'milk', done: false });
  const one: Todo | null = await client.fetchQuery(sync.record('todos', milk.id));
  assert.deepEqual(one, milk);
  await sync.actions.patch('todos', milk.id, { done: true });
  assert.deepEqual(client.getQueryData(sync.record('todos', milk.id).queryKey), { ...milk, done: true });
  assert.deepEqual(await client.fetchQuery(sync.conflicts()), []);
  assert.equal((await client.fetchQuery(sync.status())).pending, 1);
  await sync.actions.wipe();
  assert.deepEqual(await client.fetchQuery(sync.list('todos')), []);
});
