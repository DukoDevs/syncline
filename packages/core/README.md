# @dukodevs/syncline

Offline-first data sync for React Native and the web. Your app writes to a local database and keeps working without a network; Syncline sends the changes to your backend in the background, pulls changes from other devices, and resolves conflicts field by field. Works with any backend through a small HTTP protocol, and with Redux Toolkit. Zero runtime dependencies.

```bash
npm install @dukodevs/syncline
# plus storage: @dukodevs/syncline-storage-sqlite (iOS, Android) or @dukodevs/syncline-storage-indexeddb (web)
```

[Documentation](https://dukodevs.github.io/syncline/) · [Starter app for iOS and Android](https://dukodevs.github.io/syncline/starter/) · [GitHub](https://github.com/DukoDevs/syncline) · [Changelog](https://dukodevs.github.io/syncline/CHANGELOG.html)

## Storage

| Platform | Use |
|---|---|
| React Native | [`@dukodevs/syncline-storage-sqlite`](https://dukodevs.github.io/syncline/packages/storage-sqlite/) |
| Web | [`@dukodevs/syncline-storage-indexeddb`](https://dukodevs.github.io/syncline/packages/storage-indexeddb/) |
| Tests, server-side rendering | `memoryStorage()`, included here |
| Another SQLite library | `sqlStorage(driver)` from `@dukodevs/syncline/sql` |
| Anything else | Your own `StorageAdapter` |

### Another SQLite library

`@dukodevs/syncline/sql` has the tables and queries. You supply `open`, `run` and `close`. Ready to copy: [op-sqlite](https://github.com/DukoDevs/syncline/blob/main/compat/native/recipes/op-sqlite.ts) and [expo-sqlite](https://github.com/DukoDevs/syncline/blob/main/compat/native/recipes/expo-sqlite.ts).

### Your own adapter

Run the checks every adapter must pass, in any test framework:

```ts
import { storageChecks } from '@dukodevs/syncline/testing';

for (const check of storageChecks) {
  test(check.name, () => check.run((name) => myStorage({ name })));
}
```

Two rules are easy to miss:
- Once `transaction()` resolves, the data must survive a power cut. If a device forgets writes it already sent, the server ignores its next ones.
- If several engines can use the data at the same time, set `peers`.
