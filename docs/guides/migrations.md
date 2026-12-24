# Changing your data later

Apps change. Old app versions stay on phones for months, so new and old versions sync with the same server at the same time. Four tools handle that.

## 1. Adding fields needs nothing

Records are JSON, and every device keeps fields it does not know. An old app that edits a todo will not erase the `dueDate` a newer app added. So adding a field, or a new collection, needs no migration: just start writing it. Old apps ignore it.

Handle records without the new field in your code:

```ts
const due = todo.dueDate ?? null;
```

## 2. `schemaVersion` says what the app writes

Every request carries the `schemaVersion` you set on the engine. Raise it when the meaning of your data changes, for example when `done: boolean` becomes `status: 'open' | 'done' | 'archived'`.

On the server you can then:

- **Accept both** for a while. New app code reads both shapes (`todo.status ?? (todo.done ? 'done' : 'open')`), and old apps keep writing `done`. `validate` can refuse writes that make no sense in either shape.
- **Turn old versions away** with `minSchemaVersion: 2`. Old apps get `UPGRADE_REQUIRED`: they keep working offline and keep their changes, but stop syncing until updated. Listen for it and ask the user to update:

```ts
engine.on('status', (s) => {
  if (s.paused === 'upgrade') showUpdatePrompt();
});
```

## 3. `migrateChange` converts changes that are still waiting

After an update, changes the old version made offline are still in the outbox, in the old shape. Convert them with `migrateChange`, in the same release that raises `schemaVersion`:

```ts
const engine = createSyncEngine({
  // ...
  schemaVersion: 2,
  migrateChange({ collection, fields }, from) {
    if (from < 2 && collection === 'todos' && 'done' in fields) {
      const { done, ...rest } = fields;
      return { ...rest, status: done ? 'done' : 'open' };
    }
    return fields;
  },
});
```

`open()` calls it once for each waiting `put` and `patch`, before anything syncs. Each change keeps the time the user made it, so it does not win over newer edits from other devices.

- **A `patch` has only the fields that were set**, so check that a field is there before converting it.
- **`from` is the version the data was last opened with.** Users skip versions, so handle every older one: `if (from < 2) …`, then `if (from < 3) …`.
- **Leave fields that are already in the new shape alone**, as above. After a downgrade, or with an old browser tab still open, the function can see them.
- **It must be synchronous.** If it throws, `open()` rejects and nothing has changed.
- **A change the server already has stays in the old shape there**, when only its answer was lost. The app and your server see it like any other old record.

Without `migrateChange`, waiting changes are sent as they are, with the new `schemaVersion`. A server that refuses the old shape then rejects them, and the user's edits are rolled back.

## 4. Rewriting existing records

`migrateChange` does not touch records that are already synced. To change those, do it as ordinary writes, once, when the new app version starts. They sync like any other change, so other devices get them too:

```ts
await sync.start(store, { background: false }); // load the records, but don't sync yet
if (!(await alreadyMigrated())) {
  const todos = await engine.getAll('todos');
  await engine.batch(
    todos
      .filter((t) => 'done' in t && !('status' in t))
      .map((t) => ({ kind: 'patch', collection: 'todos', id: t.id, fields: { status: t.done ? 'done' : 'open' } })),
  );
  await markMigrated(); // for example in AsyncStorage or localStorage
}
engine.start(); // now sync in the background
```

Use a `patch` where you can. A `put` that leaves the old field out also removes it, but it replaces the whole record and counts as a new edit of every field, so it can beat newer edits from other devices.

`batch` stores all changes in one transaction: all or none. For large changes, it is often simpler to migrate on the server with `sync.write([...])`, which reaches every device on its next sync.

## What Syncline migrates itself

Its own storage tables. A new Syncline version updates them on `open()`, inside a transaction, so a failure leaves the old data as it was. An older Syncline version refuses to open storage written by a newer one, with a clear error, instead of damaging it.
