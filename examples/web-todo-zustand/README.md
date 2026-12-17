# Web todo with Zustand

The [web todo app](../web-todo/README.md) with Zustand instead of Redux Toolkit: Vite, React, Zustand, and storage in IndexedDB. The synced todos live in the app's own Zustand store, under `syncline`, next to its other state ([`src/store.ts`](src/store.ts)).

```bash
# in the repository root
npm ci && npm run build && npm run pack
npm run example:server        # leave it running

# in another terminal
cd examples/web-todo-zustand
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
