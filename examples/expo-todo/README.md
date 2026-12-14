# Expo todo

An offline todo app: Expo SDK 58, Redux Toolkit, and storage in the phone's SQLite.

```bash
# in the repository root
npm ci && npm run build && npm run pack
npm run example:server        # leave it running

# in another terminal
cd examples/expo-todo
npm install
npm run ios                   # or: npm run android
```

The first build takes several minutes. Expo Go cannot run it, because the storage has native code: `npm run ios` makes a development build.

Then:

- Add todos. They are saved on the phone at once.
- Turn on **Pretend offline**, add or tick some more: they wait ("2 to sync").
- Turn it off: they sync. Open the [web example](../web-todo/README.md) too; both sign in as `demo` and see the same list.
- Close the app and open it again: everything is still there, also without the server.
- Pull the list down to sync at once. Otherwise the app syncs after each change and every minute.

**On a phone** instead of a simulator, set the server's address: `EXPO_PUBLIC_SYNC_URL=http://192.168.1.20:8787/sync npm run ios` (your computer's IP).

**Expo Go**: replace `sqliteStorage` in `src/sync.ts` with the [expo-sqlite recipe](../../compat/native/recipes/expo-sqlite.ts).

The packages come from `.packs/` in the repository, made by `npm run pack`: exactly what npm would install. After changing the library, run `npm run build && npm run pack` again and reinstall.
