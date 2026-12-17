# @dukodevs/syncline-zustand

Offline-first data in your Zustand store. Works with Zustand 4.5 and 5, and its middleware, and adds no dependencies. Synced records sit in your store next to your own state, writes are optimistic and survive restarts, and sync status and conflicts have selectors.

```bash
npm install @dukodevs/syncline @dukodevs/syncline-zustand
```

[Documentation](https://dukodevs.github.io/syncline/) · [Starter app for iOS and Android](https://dukodevs.github.io/syncline/starter/) · [GitHub](https://github.com/DukoDevs/syncline) · [Changelog](https://dukodevs.github.io/syncline/CHANGELOG.html)

## Setup

```ts
import { create } from 'zustand';
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { createSyncZustand, type SyncSlice } from '@dukodevs/syncline-zustand';
import { sqliteStorage } from '@dukodevs/syncline-storage-sqlite'; // web: indexedDBStorage from @dukodevs/syncline-storage-indexeddb

const engine = createSyncEngine({
  storage: sqliteStorage(),
  transport: fetchTransport({ url: 'https://api.example.com/sync', getHeaders: () => ({ authorization: `Bearer ${token}` }) }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const sync = createSyncZustand<{ todos: Todo }>(engine);

interface AppState extends SyncSlice {
  filter: 'all' | 'open';
  setFilter(filter: 'all' | 'open'): void;
}

export const useAppStore = create<AppState>()((set) => ({
  ...sync.slice, // the synced data, under `syncline`
  filter: 'all',
  setFilter: (filter) => set({ filter }),
}));

sync.start(useAppStore);
```

The binding only updates `syncline`, and only when something in it changed. The rest of your store is yours.

## Use

```ts
// Write. The store updates at once; the promise resolves when the change is saved on the device.
const todo = await sync.actions.put('todos', { title: 'Buy milk', done: false });
sync.actions.patch('todos', todo.id, { done: true });
sync.actions.remove('todos', todo.id);

// Read.
const todos = useAppStore(sync.selectors('todos').selectAll);
const { online, pending } = useAppStore(sync.selectStatus);
const ready = useAppStore(sync.selectHydrated);
```

`selectAll` returns the same array until the records change, so components re-render only when they have to.

The promise says the change is safe on the device, not that the server has it. If the server refuses it later, the change is undone and the engine tells you:

```ts
engine.on('rejected', ({ op, message }) => toast(message));
```

## Middleware

| Middleware | What to do |
|---|---|
| `persist` | Leave the synced data out, the engine already stores it: `partialize: ({ syncline, ...rest }) => rest` |
| `devtools` | Nothing. Each update is named after its action, such as `syncline/changed`. |
| `immer`, `subscribeWithSelector` | Nothing |

## Without a store of your own

`createSyncStore` is a store by itself, in the shape Zustand's `useStore` takes:

```ts
import { useStore } from 'zustand';
import { createSyncStore } from '@dukodevs/syncline-zustand';

const sync = createSyncStore<{ todos: Todo }>(engine);
sync.start();

const todos = useStore(sync, sync.selectors('todos').selectAll);
await sync.actions.put('todos', { title: 'Buy milk', done: false });
```

## Make it yours

| You want | Use |
|---|---|
| Your own order | `createSyncZustand(engine, { sortComparer: { todos: (a, b) => a.rank - b.rank } })` |
| Show writes only once saved | `optimistic: false` |
| Keep a large collection out of memory | `mirror: false` in the engine's `collections`, then `engine.list()` |
| Several changes at once | `sync.actions.batch([...])`: all are saved, or none |
| Decide when to sync | `sync.start(useAppStore, { background: false })` and `engine.sync()` |
| Conflicts to resolve by hand | `sync.selectConflicts`, `sync.actions.dismissConflict(id)` |
| Two backends | Two engines, two bindings, two stores |
| Log out | `sync.actions.wipe()` deletes all local data, unsynced changes included |

Each change costs time in proportion to the records in its collection: about 2 ms for 10,000 on a laptop. Beyond that, use `mirror: false`.

An example app: [web todo with Zustand](https://github.com/DukoDevs/syncline/tree/main/examples/web-todo-zustand).
