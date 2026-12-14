# 0024. Persistent storage adapters

- **Status:** Accepted
- **Date:** 2026-12-11
- **Builds on:** [0011](0011-os-sqlite-turbo-module.md), [0012](0012-new-architecture-only.md)

## Options and decisions

| Question | Options | Chosen | Why |
|---|---|---|---|
| Where the SQL lives | (a) In the native module. (b) **In TypeScript, as `@dukodevs/syncline/sql`, over a driver with three methods.** | (b) | Written and tested once for iOS, Android and Node. op-sqlite and expo-sqlite need about 20 lines. |
| What crosses into native code | (a) One call per operation. (b) **Writes wait and go with the next read or the commit.** | (b) | A page of 1,000 pulled records is stored with a handful of calls. |
| Types across the bridge | (a) Mixed values. (b) **Text only.** | (b) | No differences between platforms and libraries in how numbers and nulls convert. |
| Order of ids | (a) SQLite's order. (b) **Ids written so that SQLite's order is JavaScript's.** | (b) | All adapters page in the same order, and any string is a valid id. Ordinary ids are stored as they are. |
| When a commit counts | (a) Fast settings that may lose the last commits in a power cut. (b) **Always on disk.** | (b) | If a device forgets writes it already sent, it reuses their `seq` and the server drops the new ones. There is no option to turn this off. |
| Backups | (a) Include the database. (b) **Exclude it.** | (b) | Restored on a second phone, it would be the same client twice. The records come back with the first sync. |
| A damaged database on Android | (a) Android's default: delete it. (b) **Keep it and report the error.** | (b) | It may hold changes that were never sent. The app can decide with `deleteSqliteStorage()`. |
| Android language | (a) Kotlin. (b) **Java.** | (b) | No Kotlin version to match with the app's. |
| Raw SQL for the app (Q4) | (a) Expose it. (b) **Sync only.** | (b) | Keeps the scope small. An app can open its own database. |
| MMKV recipe | (a) Offer it. (b) **Drop it.** | (b) | It cannot write several keys at once or not at all, which the engine needs to survive a crash. |
| Testing IndexedDB | (a) A fake in Node. (b) **Real browsers.** | (b) | A fake only repeats our own assumptions. |

The checks every adapter must pass are published as `@dukodevs/syncline/testing`. They need no test framework, so they also run in a browser or on a phone.

## Consequences

- `@dukodevs/syncline` has two extra entry points. Each also has a folder with a `package.json`, because React Native before 0.79 ignores `exports`.
- An engine transaction may only wait for its own storage calls: IndexedDB commits a transaction that sits idle.
- On React Native, one engine per database. A second `open()` is an error.
- A write costs a disk flush: 1.5 to 6 ms in simulators. Use `batch()` for many.

## Revisit when

- Real phones show that writes are too slow. A batch still reads each record on its own; reading them together is the first step.
- The system's SQLite holds back an app. op-sqlite then works through the same driver.
