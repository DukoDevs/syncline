# Conflicts

Two devices can change the same record while one of them is offline. When the second one syncs, the server decides what the record becomes. The rule is chosen per collection, on the server.

## The default: field-level last writer wins

`lww-field` compares changes **field by field**. Each change carries a timestamp from a hybrid logical clock, which works even when device clocks are wrong.

| Phone (offline) | Laptop | Result after both sync |
|---|---|---|
| sets `title` to "Buy milk" | sets `done` to true | both: "Buy milk", done |
| sets `title` to "Milk" at 10:01 | sets `title` to "Oat milk" at 10:02 | "Oat milk" |
| deletes the todo | sets `done` to true | deleted: **a delete wins** |

Edits to different fields never overwrite each other. That is why `patch` (change some fields) is better than `put` (replace the record) for edits.

## Other policies

Set them on the server:

```js
createSyncServer({
  collections: {
    todos: {},                                // lww-field
    settings: { conflict: 'server-order' },   // the change the server receives last wins
    prices: { conflict: 'server-wins' },      // a change based on an old version is ignored
    drafts: { conflict: 'client-wins' },      // every change applies as sent
    invoices: { conflict: 'manual' },         // the app decides
  },
});
```

The client needs no changes: the server's answer says what happened, and the device takes the server's version.

## Your own rule

`conflict` can be a function. It runs only when another device changed the record since this change was made:

```js
tasks: {
  conflict: ({ op, current }) => {
    if (op.kind !== 'patch' || current.deleted || !op.fields.tags) return 'apply';
    const tags = [...new Set([...(current.fields.tags ?? []), ...op.fields.tags])];
    return { fields: { ...current.fields, ...op.fields, tags } }; // keep the tags from both
  },
},
```

Return `'apply'`, `'ignore'`, `'conflict'` (the app decides) or `{ fields }`.

## Resolving by hand

With `manual`, or when your function returns `'conflict'`, the change is not applied. The device keeps the server's version and stores the conflict:

```tsx
const conflicts = useSelector(sync.selectConflicts);
// each: { id, collection, recordId, op (the change that was not applied), server (the server's state) }
```

Show both versions, let the user choose, then:

```ts
dispatch(sync.actions.patch(c.collection, c.recordId, chosenFields)); // if they keep their own
dispatch(sync.actions.dismissConflict(c.id));
```

## Rejected changes

Different from a conflict: the server refused the change because of a rule, such as `validate` or `authorize`. The device undoes it and the engine emits `rejected`:

```ts
engine.on('rejected', ({ op, code, message }) => showToast(message));
```

In Redux, match it with `isSyncRejected` from `@dukodevs/syncline-redux`.
