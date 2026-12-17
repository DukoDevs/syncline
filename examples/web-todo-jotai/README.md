# Web todo with Jotai

The [web todo app](../web-todo/README.md) with Jotai instead of Redux Toolkit: Vite, React, Jotai, and storage in IndexedDB. The synced todos are atoms, and the app's own atoms build on them ([`src/todos.ts`](src/todos.ts)).

```bash
# in the repository root
npm ci && npm run build && npm run pack
npm run example:server        # leave it running

# in another terminal
cd examples/web-todo-jotai
npm install
npm run dev                   # http://localhost:5199
```

Then:

- Add todos, reload: they are still there.
- Tick **Pretend offline**, or stop the server: changes wait, and sync when it is back.
- **Sync now** syncs at once. Otherwise the app syncs after each change and every minute.
- Open a second tab: changes show in both at once.
- Open the [Expo example](../expo-todo/README.md) too: both sign in as `demo`.

The packages come from `.packs/` in the repository, made by `npm run pack`. After changing the library, run `npm run build && npm run pack` again and reinstall.
