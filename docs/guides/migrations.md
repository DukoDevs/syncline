# Changing your data later

Apps change. Old app versions stay on phones for months, so new and old versions sync with the same server at the same time. Three tools handle that.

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

## 3. Rewriting existing records

To change records that are already stored, do it as ordinary writes, once, when the new app version starts, **before it syncs**. They sync like any other change, so other devices get them too:

```ts
await sync.start(store, { background: false }); // load the records, but don't sync yet
if (!(await alreadyMigrated())) {
  const todos = await engine.getAll('todos');
  await engine.batch(
    todos
      .filter((t) => 'done' in t)
      .map((t) => ({ kind: 'patch', collection: 'todos', id: t.id, fields: { status: t.done ? 'done' : 'open' } })),
  );
  await markMigrated(); // for example in AsyncStorage or localStorage
}
engine.start(); // now sync in the background
```

`getAll` returns what the user sees, including changes that are still waiting to be sent, so the rewrite converts those too.

**Changes made offline by the old version.** They are still in the outbox after the update, in the old shape, and every request carries the app's current `schemaVersion`, so the server cannot tell them apart ([#18](https://github.com/DukoDevs/syncline/issues/18)). Before a change is sent, it is merged with later changes to the same record. So:

- **If the server still accepts the old field** (the "accept both" step in §2), the patch above is enough, and the order does not matter.
- **If the server already refuses it**, a patch would be merged with the waiting change and carry the old field along, and the server would reject both. Rewrite with a `put` that leaves the old field out, before the first sync:

  ```ts
  .map(({ done, ...todo }) => ({ kind: 'put', collection: 'todos', record: { ...todo, status: done ? 'done' : 'open' } }))
  ```

  A `put` replaces the whole record, so it also counts as a new edit of every field. That is why accepting both shapes for a while is the gentler path.

`batch` stores all changes in one transaction: all or none. For large changes, it is often simpler to migrate on the server with `sync.write([...])`, which reaches every device on its next sync.

## What Syncline migrates itself

Its own storage tables. A new Syncline version updates them on `open()`, inside a transaction, so a failure leaves the old data as it was. An older Syncline version refuses to open storage written by a newer one, with a clear error, instead of damaging it.
