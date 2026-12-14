# Getting started

An offline todo list with Redux Toolkit: changes are saved on the device at once, shown at once, and synced when there is a network. About 20 minutes.

You need Node 22.13 or later (for the server's SQLite) and an app with Redux Toolkit 1.9 or later. If you have no app yet, the finished versions are in [`examples/`](../../examples).

## 1. A server

Syncline talks to any backend that follows [the protocol](../../spec/PROTOCOL.md). The quickest one is the reference server:

```bash
npm install @dukodevs/syncline-server
```

```js
// server.mjs
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHttpHandler, createSyncServer, sqliteStore } from '@dukodevs/syncline-server';

const sync = createSyncServer({
  collections: { todos: {} },
  store: sqliteStore(new DatabaseSync('sync.db')),
  partitions: { of: (ctx) => ctx.userId, readable: (ctx) => [ctx.userId] }, // each user sees their own
});

const handler = createHttpHandler(sync, {
  basePath: '/sync',
  allowedOrigins: ['http://localhost:5173'], // your web app, if any
  authenticate: async (req) => {
    // Replace with your own sign-in check. This one trusts anyone: for trying it out only.
    const user = /^Bearer (\w+)$/.exec(req.headers.authorization ?? '')?.[1];
    return user ? { userId: user } : null;
  },
});

createServer(handler).listen(8787);
```

```bash
node server.mjs
```

Already have a backend? Read the [backend guide](backend.md) instead.

## 2. Install

React Native (0.76 or later, New Architecture):

```bash
npm install @dukodevs/syncline @dukodevs/syncline-redux @dukodevs/syncline-storage-sqlite
cd ios && pod install
```

Rebuild the app after installing: the storage includes native code. In Expo, use a development build (`npx expo run:ios`); Expo Go cannot load it.

Web:

```bash
npm install @dukodevs/syncline @dukodevs/syncline-redux @dukodevs/syncline-storage-indexeddb
```

## 3. Create the engine

```ts
// sync.ts
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { createSyncRedux } from '@dukodevs/syncline-redux';
import { sqliteStorage } from '@dukodevs/syncline-storage-sqlite'; // web: indexedDBStorage from @dukodevs/syncline-storage-indexeddb

export interface Todo {
  id: string;
  title: string;
  done: boolean;
}

export const engine = createSyncEngine({
  storage: sqliteStorage({ name: 'todos' }),
  transport: fetchTransport({
    url: 'http://localhost:8787/sync', // Android emulator: http://10.0.2.2:8787/sync
    getHeaders: () => ({ authorization: 'Bearer alice' }), // your user's token
  }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const sync = createSyncRedux<{ todos: Todo }>(engine);
```

`getHeaders` runs before every request, so it can return a token that was just refreshed.

## 4. Add it to the store

```ts
// store.ts
import { configureStore } from '@reduxjs/toolkit';
import { sync } from './sync';

export const store = configureStore({
  reducer: { syncline: sync.reducer /* , your other slices */ },
  middleware: (getDefault) => getDefault().prepend(sync.middleware),
});

void sync.start(store); // opens storage, loads the data and starts syncing
```

## 5. Read and write

A complete list for the web. For React Native, see [`examples/expo-todo/src/App.tsx`](../../examples/expo-todo/src/App.tsx), which is the same with native components.

```tsx
// Todos.tsx
import { useState } from 'react';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { store } from './store';
import { sync } from './sync';

const { selectAll: selectTodos } = sync.selectors('todos');

function Todos() {
  const dispatch = useDispatch<typeof store.dispatch>();
  const todos = useSelector(selectTodos);
  const ready = useSelector(sync.selectHydrated); // false while loading from storage
  const { online, pending } = useSelector(sync.selectStatus);
  const [title, setTitle] = useState('');

  if (!ready) return null;
  return (
    <>
      <p>{online ? 'Online' : 'Offline'}, {pending} to sync</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void dispatch(sync.actions.put('todos', { title, done: false })); // a new todo, id generated
          setTitle('');
        }}
      >
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing?" />
      </form>
      {todos.map((todo) => (
        <p key={todo.id}>
          <input type="checkbox" checked={todo.done} onChange={() => void dispatch(sync.actions.patch('todos', todo.id, { done: !todo.done }))} />
          {todo.title}
          <button onClick={() => void dispatch(sync.actions.remove('todos', todo.id))}>Delete</button>
        </p>
      ))}
    </>
  );
}

export const App = () => (
  <Provider store={store}>
    <Todos />
  </Provider>
);
```

Each write is stored on the device before its promise resolves, and is in the Redux store at once. It is sent to the server about a second later, or when the device is back online.

## 6. Try it offline

Stop the server (or turn on airplane mode), add some todos, and reload or restart the app: they are still there, with `pending` above 0. Turn the network back on: `pending` goes to 0 and the server has them.

## Next

- Signing out: `dispatch(sync.actions.wipe())` deletes local data, unsynced changes included.
- [Conflicts](conflicts.md): what happens when two devices change the same record.
- [Migrations](migrations.md): changing the shape of your data later.
- [Backend guide](backend.md): real sign-in, access rules, or your own server.
- [`@dukodevs/syncline-redux`](../../packages/redux/README.md) for everything the binding can do.
