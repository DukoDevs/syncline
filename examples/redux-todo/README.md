# Adding sync to a Redux Toolkit todo app

`before/` is an ordinary RTK app. `after/` is the same app with Syncline. Compare them:

```bash
git diff --no-index examples/redux-todo/before examples/redux-todo/after
```

- **22 lines added, 22 removed.** The new lines are the engine setup (`sync.ts`) and the store wiring. The removed ones are the slice's reducers.
- **`App.tsx` is the same file.** `todosSlice.ts` exports the same names, so components do not change.

The example uses `memoryStorage`, so it works offline but forgets everything on a restart. To keep data, replace it with `indexedDBStorage()` from `@dukodevs/syncline-storage-indexeddb` on the web, or `sqliteStorage()` from `@dukodevs/syncline-storage-sqlite` on React Native.

`npm run compat:redux` runs both versions against RTK 1.9 and 2.x.
