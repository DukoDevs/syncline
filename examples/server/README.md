# Example server

The sync server for the [Expo](../expo-todo/README.md) and [web](../web-todo/README.md) examples: the reference server with SQLite, one collection (`todos`), each user seeing only their own.

```bash
npm ci && npm run build      # in the repository root
npm run example:server       # http://localhost:8787/sync
```

Needs Node 22.13 or later. Data is kept in `sync.db` next to this file; delete it to start over.

**Not for production:** the sign-in trusts any user name. The [backend guide](../../docs/guides/backend.md) shows a real one.
