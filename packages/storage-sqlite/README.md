# @dukodevs/syncline-storage-sqlite

Offline storage for Syncline on React Native: keeps your app's data on the phone, in the SQLite that iOS and Android already have. No dependencies, and no copy of SQLite in your app. Works in Expo development builds.

```bash
npm install @dukodevs/syncline @dukodevs/syncline-storage-sqlite
cd ios && pod install
```

[Documentation](https://dukodevs.github.io/syncline/) · [Starter app for iOS and Android](https://dukodevs.github.io/syncline/starter/) · [GitHub](https://github.com/DukoDevs/syncline) · [Changelog](https://dukodevs.github.io/syncline/CHANGELOG.html)

Needs React Native 0.76 or later with the New Architecture. After installing, run `pod install` and rebuild the app.

```ts
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { sqliteStorage } from '@dukodevs/syncline-storage-sqlite';

const engine = createSyncEngine({
  storage: sqliteStorage({ name: `app-${userId}` }), // one database per user
  transport: fetchTransport({ url: 'https://api.example.com/sync' }),
  collections: { todos: {} },
  schemaVersion: 1,
});
```

It also supplies secure random bytes for record ids, which Hermes lacks.

## Good to know

- **One engine per database.** Opening a second one is an error.
- **Every write is flushed to disk** before its promise resolves. That takes 1.5 to 6 ms in simulators, so use `engine.batch()` for many writes.
- **Not in device backups.** After moving to a new phone, the data comes back with the first sync. Changes that were never synced stay on the old phone.
- **Expo Go** cannot load native modules. Use a development build, or the [expo-sqlite recipe](https://github.com/DukoDevs/syncline/blob/main/compat/native/recipes/expo-sqlite.ts).
- **Delete a user's data:** `engine.wipe()`, or `deleteSqliteStorage(name)` when no engine has it open.
- **Older React Native or the old architecture:** use [op-sqlite](https://github.com/DukoDevs/syncline/blob/main/compat/native/recipes/op-sqlite.ts) or another library with `@dukodevs/syncline/sql`.
