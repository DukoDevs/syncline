# 0031. The app converts its queued changes when its data shape changes

- **Status:** Proposed
- **Date:** 2026-12-24
- **Changes:** adds one exception to [spec §4.2](../../spec/PROTOCOL.md#42-client-side-compaction): a waiting operation's `fields` may be converted to a new data shape.
- **Issue:** [#18](https://github.com/DukoDevs/syncline/issues/18)

## Context

Changes made offline by an old app version are still in the outbox after an update, in the old shape, but are pushed with the new `schemaVersion`. A server that refuses the old shape rejects them, and the user's edit is rolled back. Rewriting records before the first sync does not fully help: a rewriting `patch` is merged into the waiting change and carries the old field along, and a `put` counts as a new edit of every field, so it can beat newer edits from other devices.

An operation is marked as sent when a push is tried, also when there is no connection. So most offline changes in a real app are "sent", and a solution that skips those does not solve the problem.

## Options

1. **An async hook that runs before the first sync** and rewrites records with ordinary writes. It keeps both problems above.
2. **Tag each operation with its `schemaVersion`** and send it, so the server can accept the old shape for old operations only. Every backend must then understand every old shape, and the storage and wire formats change.
3. **A synchronous function that converts each waiting change** inside `open()`, keeping its identity and timestamp.

## Decision

Option 3: `migrateChange(change, from)` on the engine. The queue then holds what the new version would have written at that time, which works for servers that accept the old shape and for those that refuse it.

## Consequences

- The conversion and the stored `schemaVersion` commit in one transaction, so it runs once per upgrade, and a crash or an error leaves everything as it was. It is synchronous because an IndexedDB transaction cannot wait for other work.
- Converted operations keep `opId`, `seq`, `kind`, `baseVersion` and `hlc`, so conflicts resolve by when the user made the edit.
- **Sent operations are converted too**, which spec §4.2 did not allow. If the server never got the operation, it applies the new shape. If it did, it answers `duplicate` and the record stays in the old shape, exactly as if the device had synced just before the update. Servers already work this way; a vector in `idempotency.json` now checks it.
- Only waiting changes are converted. Records that are already synced are migrated on the server or with ordinary writes, as before.
- The hook must ship in the same release that raises `schemaVersion`. It may see a change that is already in the new shape, after a downgrade or when an old browser tab was still open, so it should leave those alone.
- A change written by an old tab after the update is not converted until the next upgrade.

## Revisit when

A backend needs to tell old-shape operations apart from devices that never ran a conversion. Option 2 can still be added within protocol version 1.
