# @dukodevs/syncline-jotai

Offline-first data as Jotai atoms. Works with Jotai 2 and 3, and adds no dependencies. Each collection, each record, the sync status and conflicts are atoms that your own atoms can build on. Writes are optimistic and survive restarts.

```bash
npm install @dukodevs/syncline @dukodevs/syncline-jotai
```

[Documentation](https://dukodevs.github.io/syncline/) · [Starter app for iOS and Android](https://dukodevs.github.io/syncline/starter/) · [GitHub](https://github.com/DukoDevs/syncline) · [Changelog](https://dukodevs.github.io/syncline/CHANGELOG.html)

## Setup

```ts
import { atom } from 'jotai';
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { createSyncAtoms } from '@dukodevs/syncline-jotai';
import { sqliteStorage } from '@dukodevs/syncline-storage-sqlite'; // web: indexedDBStorage from @dukodevs/syncline-storage-indexeddb

const engine = createSyncEngine({
  storage: sqliteStorage(),
  transport: fetchTransport({ url: 'https://api.example.com/sync', getHeaders: () => ({ authorization: `Bearer ${token}` }) }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const sync = createSyncAtoms<{ todos: Todo }>(engine, { atom });
sync.start();
```

Pass Jotai's own `atom`: that is how the package works with your copy of Jotai without importing it.

## Use

```ts
// Read.
const todos = useAtomValue(sync.collection('todos'));
const todo = useAtomValue(sync.record('todos', id));
const { online, pending } = useAtomValue(sync.status);
const ready = useAtomValue(sync.hydrated);

// Build on them.
const openCount = atom((get) => get(sync.collection('todos')).filter((t) => !t.done).length);

// Write. The atoms update at once; the promise resolves when the change is saved on the device.
const todo = await sync.actions.put('todos', { title: 'Buy milk', done: false });
sync.actions.patch('todos', todo.id, { done: true });
sync.actions.remove('todos', todo.id);
```

`sync.collection('todos')` returns the same atom every time, and its value is the same array until the records change, so components re-render only when they have to. `sync.record(...)` re-renders only when that record changes.

The promise says the change is safe on the device, not that the server has it. If the server refuses it later, the change is undone and the engine tells you:

```ts
engine.on('rejected', ({ op, message }) => toast(message));
```

## What there is

| Atom | Value |
|---|---|
| `sync.collection(name)` | Every record, in order |
| `sync.entities(name)` | Records by id |
| `sync.record(name, id)` | One record, or `undefined`. Each one asked for is kept, so for long lists read `entities` |
| `sync.status` | `{ online, syncing, pending, lastSyncedAt, paused, error }` |
| `sync.hydrated` | True once the records on the device are loaded |
| `sync.conflicts` | Conflicts waiting for the app (`manual` policy) |
| `sync.state` | All of it, for `selectAtom` and your own atoms |

The atoms are read-only; change data with `sync.actions`. They work with any number of `Provider`s and `createStore()` stores. Each Jotai store follows the records while it uses the atoms: in a component, or through `store.sub`. Outside React and Jotai, read `sync.store`.

## Make it yours

| You want | Use |
|---|---|
| Your own order | `createSyncAtoms(engine, { atom, sortComparer: { todos: (a, b) => a.rank - b.rank } })` |
| Show writes only once saved | `optimistic: false` |
| Keep a large collection out of memory | `mirror: false` in the engine's `collections`, then `engine.list()` |
| Several changes at once | `sync.actions.batch([...])`: all are saved, or none |
| Decide when to sync | `sync.start({ background: false })` and `engine.sync()` |
| Conflicts to resolve by hand | `sync.conflicts`, `sync.actions.dismissConflict(id)` |
| Log out | `sync.actions.wipe()` deletes all local data, unsynced changes included |

Each change costs time in proportion to the records in its collection: about 2 ms for 10,000 on a laptop. Beyond that, use `mirror: false`.

An example app: [web todo with Jotai](https://github.com/DukoDevs/syncline/tree/main/examples/web-todo-jotai).
