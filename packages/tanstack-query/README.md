# @dukodevs/syncline-tanstack-query

Offline-first data through TanStack Query. `useQuery` reads the records on the device, `useMutation` stores changes on the device, and the cache follows every change as it syncs, so nothing is fetched twice and nothing waits for the network. Works with TanStack Query 5 in React, Vue, Solid, Svelte and Angular, and adds no dependencies.

```bash
npm install @dukodevs/syncline @dukodevs/syncline-tanstack-query
```

[Documentation](https://dukodevs.github.io/syncline/) · [Starter app for iOS and Android](https://dukodevs.github.io/syncline/starter/) · [GitHub](https://github.com/DukoDevs/syncline) · [Changelog](https://dukodevs.github.io/syncline/CHANGELOG.html)

## Setup

```ts
import { QueryClient, onlineManager } from '@tanstack/react-query';
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { createSyncQuery } from '@dukodevs/syncline-tanstack-query';
import { sqliteStorage } from '@dukodevs/syncline-storage-sqlite'; // web: indexedDBStorage from @dukodevs/syncline-storage-indexeddb

const engine = createSyncEngine({
  storage: sqliteStorage(),
  transport: fetchTransport({ url: 'https://api.example.com/sync', getHeaders: () => ({ authorization: `Bearer ${token}` }) }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const queryClient = new QueryClient();
export const sync = createSyncQuery<{ todos: Todo }>(engine, queryClient, { onlineManager });
sync.start();
```

`onlineManager` is optional: with it, the engine knows the device is offline when TanStack Query does.

## Use

```ts
// Read.
const { data: todos } = useQuery(sync.list('todos'));
const { data: todo } = useQuery(sync.record('todos', id)); // null if there is none
const { data: status } = useQuery(sync.status());          // { online, pending, ... }

// Write. Resolves once the change is stored on the device; the queries update straight away.
const add = useMutation(sync.mutations.put('todos'));
add.mutate({ title: 'Buy milk', done: false });
const edit = useMutation(sync.mutations.patch('todos'));
edit.mutate({ id, fields: { done: true } });
const remove = useMutation(sync.mutations.remove('todos'));
remove.mutate(id);
```

Outside components, `sync.actions.put('todos', ...)` and the others do the same as plain promises.

The promise says the change is safe on the device, not that the server has it. If the server refuses it later, the change is undone, the queries follow, and the engine tells you:

```ts
engine.on('rejected', ({ op, message }) => toast(message));
```

## How it fits TanStack Query

| | |
|---|---|
| Query keys | `['syncline', 'records', collection]`, `['syncline', 'record', collection, id]`, `['syncline', 'pages', collection, size]`, `['syncline', 'status']`, `['syncline', 'conflicts']`. `prefix` changes the first part. |
| Reads | From the device. `staleTime: Infinity`: the binding updates the cache, so there is nothing to refetch. |
| Offline | `networkMode: 'always'` on every query and mutation: they never pause, because they never need the network. Syncline syncs on its own. |
| Updates | When a record changes, here or on another device, queries already in the cache are updated in place. Nothing new is added to the cache. Pages are read again. |
| Optimistic updates | Not needed: a write is on the device, and in the cache, within milliseconds. |
| Retries | `retry: false`: a failed read of local storage is not fixed by trying again. |

Spread to change any of it: `useQuery({ ...sync.list('todos'), select: (todos) => todos.filter((t) => !t.done) })`.

Two things to leave to Syncline:
- **`persistQueryClient`**: leave Syncline's queries out, the engine already stores them: `dehydrateOptions: { shouldDehydrateQuery: (q) => q.queryKey[0] !== 'syncline' }`.
- **Paused mutations**: don't queue Syncline writes in TanStack Query. They are queued on the device by the engine, which survives restarts.

## Large collections

`sync.pages(collection, pageSize)` is for `useInfiniteQuery`, and reads the device a page at a time. Use it for collections with `mirror: false`, of any size:

```ts
const { data, fetchNextPage, hasNextPage } = useInfiniteQuery(sync.pages('messages', 100));
```

## Make it yours

| You want | Use |
|---|---|
| Your own order | `createSyncQuery(engine, queryClient, { sortComparer: { todos: (a, b) => a.rank - b.rank } })` |
| Two backends in one QueryClient | Two bindings with different `prefix`es |
| Several changes at once | `useMutation(sync.mutations.batch())`: all are saved, or none |
| Decide when to sync | `sync.start({ background: false })` and `engine.sync()` |
| Conflicts to resolve by hand | `useQuery(sync.conflicts())`, `sync.actions.dismissConflict(id)` |
| Log out | `sync.actions.wipe()` deletes all local data, unsynced changes included, and reads the queries again |

An example app: [web todo with TanStack Query](https://github.com/DukoDevs/syncline/tree/main/examples/web-todo-tanstack-query).
