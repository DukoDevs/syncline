# Changelog

## 0.1.1 (2026-12-14)

No code changes from 0.1.0; nothing to migrate.

- Published with [npm trusted publishing](https://docs.npmjs.com/trusted-publishers): npm accepts these packages only from this repository's release workflow, and no publishing token exists. Provenance as before.
- The documentation is now also a website: https://dukodevs.github.io/syncline/ (#10).
- Contributing guide, security policy and code of conduct (#10).

## 0.1.0 (2026-12-14)

The first release. Before 1.0, a minor version may change the API; each release says how to migrate. The protocol is v1 and stable.

### Packages

- `@dukodevs/syncline`: the sync engine. A durable outbox, pull and push over HTTP with retries and backoff, hybrid logical clocks, per-collection conflict policies (field-level last-writer-wins by default, or your own resolver), schema versions, and pause reasons (`auth`, `upgrade`, `error`). Subpaths `/sql` (build your own SQLite adapter) and `/testing` (storage contract tests).
- `@dukodevs/syncline-redux`: Redux Toolkit binding. Records as `createEntityAdapter`-shaped state, write thunks, selectors for status, hydration and conflicts. Tested with RTK 1.9 and 2.x.
- `@dukodevs/syncline-storage-sqlite`: storage on the system's SQLite on iOS and Android, through a small native module (React Native 0.76 and later; Expo development builds). Works on SQLite 3.9 (Android 7).
- `@dukodevs/syncline-storage-indexeddb`: storage in the browser. Any number of tabs share one database, without a leader tab.
- `@dukodevs/syncline-server`: reference server for Node: HTTP handlers (Node `http` and fetch-style), partitions per user or team, a SQLite store (Node 22.13+), tombstone pruning, and the protocol's conformance scenarios (`runScenario`, `httpTarget`) to check any backend.

None has runtime dependencies.

### Docs

- Guides: getting started, backends, conflicts, changing your data later.
- Examples: an Expo app and a web app, offline todo lists with Redux Toolkit, and the server they sync with.
