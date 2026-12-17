# Changelog

## 0.2.0 (2026-12-17)

Synced data for Zustand, Jotai and TanStack Query, and for apps with no state library. Redux apps need no changes; check **Changed** below if you run the reference server.

### New

- **`@dukodevs/syncline-zustand`**: the synced records in your own Zustand store, next to your state, with typed selectors and actions. Works with Zustand 4.5 and 5 and their `persist`, `devtools`, `immer` and `subscribeWithSelector` middleware ([guide](https://dukodevs.github.io/syncline/packages/zustand/)) (#21).
- **`@dukodevs/syncline-jotai`**: the synced records as Jotai atoms (a collection, one record, the sync status, conflicts), for Jotai 2 and 3. You pass it Jotai's `atom`, so it never imports Jotai itself ([guide](https://dukodevs.github.io/syncline/packages/jotai/)) (#22).
- **`@dukodevs/syncline-tanstack-query`**: `useQuery` and `useMutation` options that read and write the device, for TanStack Query 5. They work offline, because no query waits for the network, and syncs update the cache without refetching ([guide](https://dukodevs.github.io/syncline/packages/tanstack-query/)) (#23).
- **`@dukodevs/syncline/store`**: the same records in memory with no state library, shaped for React's `useSyncExternalStore` or Zustand's `useStore`. Every binding is built on it, so they all behave the same (#20).
- Each binding is tested against the real library versions in CI, and has a web example: `examples/web-todo-zustand`, `-jotai` and `-tanstack-query`.

### Changed

- **Server: `maxClockDriftMs` now defaults to 0** (it was 1 hour). An op stamped ahead of the server's clock gets the server's time instead. Before, one device with a fast clock could make other users' newer offline edits lose under `lww-field`, in every partition ([ADR 0026](https://dukodevs.github.io/syncline/docs/adr/0026-server-clock-is-authoritative.html)) (#16, #17). Nothing changes on the wire or in clients. To keep the old behaviour, pass `maxClockDriftMs: 3_600_000` to `createSyncServer`, though the spec now says a server SHOULD NOT.
- The Redux binding is now a thin layer over the shared store, so it is 1.3 KB gzip instead of 4.4 KB. Its API, state shape and action types are unchanged (#20).

### Fixed

- **Records made on one device in the same millisecond are listed in the order they were made.** IDs had random bits after the timestamp, so a `batch`, or two quick `put`s, could be listed out of order when sorted by ID, which every binding does by default. Each engine now makes each ID greater than the one before (RFC 9562 §6.2), also when the clock steps back. Existing IDs stay as they are (#24, #25).
- The migrations guide: rewrite stored data before the first sync, and what a strict server needs (#19).

### Migrating from 0.1.x

- **Redux apps:** nothing to change.
- **Servers on the reference server:** read the `maxClockDriftMs` change above.
- `uuidv7()` is unchanged. To make your own IDs in order, use the new `monotonicUuidv7(random)`.

## 0.1.2 (2026-12-14)

No code changes from 0.1.1; nothing to migrate.

- **Starter app** for iOS and Android: an offline-first Expo app with its own sync server, ready to copy with `npx degit DukoDevs/syncline/starter my-app`. Its built-in self-test checks storage, offline writes, restarts, sync and conflicts on the device, and CI runs it on an iOS simulator and an Android emulator ([starter guide](https://dukodevs.github.io/syncline/starter/)) (#13).
- Clearer package descriptions and keywords on npm, the documentation website as each package's homepage, and package READMEs whose links work on npmjs.com (#13).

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
