# @dukodevs/syncline-storage-indexeddb

Offline storage for Syncline in the browser, on IndexedDB: for web apps, PWAs and Electron. Any number of tabs share one database safely. No dependencies, 2.5 KB.

```bash
npm install @dukodevs/syncline @dukodevs/syncline-storage-indexeddb
```

[Documentation](https://dukodevs.github.io/syncline/) · [Starter app for iOS and Android](https://dukodevs.github.io/syncline/starter/) · [GitHub](https://github.com/DukoDevs/syncline) · [Changelog](https://dukodevs.github.io/syncline/CHANGELOG.html)

```ts
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { indexedDBStorage } from '@dukodevs/syncline-storage-indexeddb';

const engine = createSyncEngine({
  storage: indexedDBStorage({ name: `app-${userId}` }), // one database per user
  transport: fetchTransport({ url: 'https://api.example.com/sync' }),
  collections: { todos: {} },
  schemaVersion: 1,
});
```

**Several tabs** can use the same database. A change in one shows in the others at once, and any of them can sync it, so closing a tab loses nothing. How it works: [ADR 0023](https://dukodevs.github.io/syncline/docs/adr/0023-several-tabs-without-a-leader.html).

## Good to know

- **Browsers may delete site data** when space runs low, and Safari does after seven days of use without a visit to your site. Ask to keep it with `navigator.storage.persist()`. Firefox shows the user a question, so choose the moment.
- **Chrome may throw the database away after a crash.** When we kill Chrome over and over in tests, it deletes a site's whole IndexedDB folder in about one round in twenty. It never drops only some commits. The engine then starts as a new device: synced data comes back with the first sync, but changes not yet synced are lost. Sync often, and keep important changes on the server.
- **No room left:** the write is rejected with `code: 'STORAGE_FULL'`, and nothing of it is stored.
- **Server-side rendering:** creating the storage is safe on a server. `open()` is not, so call it only in the browser.
- **No IndexedDB** (some private modes): `open()` rejects. Fall back to `memoryStorage()`.

Tested in Chrome and in Safari on iOS 18 and 26, including killing the browser while it writes.
