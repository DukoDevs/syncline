# @syncline/core

Sync engine for Syncline: outbox, rebase, HLC clock, conflict policies and the protocol client.

> Not published yet. See the [engineering plan](../../docs/ENGINEERING.md) for the design and roadmap.

## Storage

| Platform | Use |
|---|---|
| React Native | [`@syncline/storage-sqlite`](../storage-sqlite/README.md) |
| Web | [`@syncline/storage-indexeddb`](../storage-indexeddb/README.md) |
| Tests, server-side rendering | `memoryStorage()`, included here |
| Another SQLite library | `sqlStorage(driver)` from `@syncline/core/sql` |
| Anything else | Your own `StorageAdapter` |

### Another SQLite library

`@syncline/core/sql` has the tables and queries. You supply `open`, `run` and `close`. Ready to copy: [op-sqlite](../../compat/native/recipes/op-sqlite.ts) and [expo-sqlite](../../compat/native/recipes/expo-sqlite.ts).

### Your own adapter

Run the checks every adapter must pass, in any test framework:

```ts
import { storageChecks } from '@syncline/core/testing';

for (const check of storageChecks) {
  test(check.name, () => check.run((name) => myStorage({ name })));
}
```

Two rules are easy to miss:
- Once `transaction()` resolves, the data must survive a power cut. If a device forgets writes it already sent, the server ignores its next ones.
- If several engines can use the data at the same time, set `peers`.
