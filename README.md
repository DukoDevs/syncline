# Syncline

Offline-first data sync for React Native and the web. It works with any backend, has **no runtime dependencies** and connects directly to **Redux Toolkit**, **Zustand**, **Jotai** and **TanStack Query**.

> **Status: v0.1.0, the first release.** Before 1.0 a minor version may change the API; the [changelog](CHANGELOG.md) says how to migrate. The protocol is v1 and stable.

```bash
npm install @dukodevs/syncline @dukodevs/syncline-redux @dukodevs/syncline-storage-sqlite   # or -storage-indexeddb on the web
```

![Two browsers with the web example: device A goes offline, keeps adding todos, and syncs them to device B when it is back online](docs/demo.gif)

- A durable outbox: writes made offline are kept on the device and sent when there is a network.
- Syncs with **any** backend that implements a small, documented HTTP protocol, with a conformance suite to prove it. Or use the included server.
- Conflicts handled per collection, field by field by default, or by your own rule.
- Synced data appears in your Redux store as `createEntityAdapter`-shaped state, in your Zustand store next to your own state, as Jotai atoms, or through TanStack Query's `useQuery`.
- Storage on the system's own SQLite (iOS, Android), IndexedDB (web, any number of tabs) or your own adapter.

```ts
const engine = createSyncEngine({
  storage: sqliteStorage(), // or indexedDBStorage() on the web
  transport: fetchTransport({ url: 'https://api.example.com/sync' }),
  collections: { todos: {} },
  schemaVersion: 1,
});
const sync = createSyncRedux<{ todos: Todo }>(engine);

dispatch(sync.actions.put('todos', { title: 'Milk', done: false })); // stored now, synced when online
const todos = useSelector(sync.selectors('todos').selectAll);
```

## Guides

The documentation is also published as a website: **https://dukodevs.github.io/syncline/**

- **[Starter app](starter/README.md)**: a ready-to-run iOS and Android app with its own server and an on-device self-test. The fastest way to try Syncline, or to start a project.
- [Getting started](docs/guides/getting-started.md): an offline todo app in about 20 minutes
- [Backend guide](docs/guides/backend.md): the included server, or your own
- [Conflicts](docs/guides/conflicts.md)
- [Changing your data later](docs/guides/migrations.md)
- Examples: [Expo](examples/expo-todo/README.md), [web](examples/web-todo/README.md), [web with Zustand](examples/web-todo-zustand/README.md), [web with Jotai](examples/web-todo-jotai/README.md), [web with TanStack Query](examples/web-todo-tanstack-query/README.md), [adding sync to an RTK app](examples/redux-todo/README.md)

## Packages

| Package | For |
|---|---|
| [`@dukodevs/syncline`](packages/core/README.md) | The engine. Required. |
| [`@dukodevs/syncline-redux`](packages/redux/README.md) | Redux Toolkit binding |
| [`@dukodevs/syncline-zustand`](packages/zustand/README.md) | Zustand binding |
| [`@dukodevs/syncline-jotai`](packages/jotai/README.md) | Jotai binding |
| [`@dukodevs/syncline-tanstack-query`](packages/tanstack-query/README.md) | TanStack Query binding (React, Vue, Solid, Svelte, Angular) |
| [`@dukodevs/syncline-storage-sqlite`](packages/storage-sqlite/README.md) | Storage on iOS and Android |
| [`@dukodevs/syncline-storage-indexeddb`](packages/storage-indexeddb/README.md) | Storage in the browser |
| [`@dukodevs/syncline-server`](packages/server/README.md) | Reference server for Node |

None has runtime dependencies. The design and plan are in [docs/ENGINEERING.md](docs/ENGINEERING.md).

## Development

Requires Node 18 or later (22.13 or later for the SQLite server tests).

```bash
git clone --recurse-submodules https://github.com/DukoDevs/syncline.git
cd syncline
npm ci
npm run verify   # build, test, typecheck, dependency guard, size budgets, API reports
npm run simulate -- --seeds 1000   # longer run of the deterministic sync simulation
```

Design decisions are recorded in [docs/adr/](docs/adr/README.md).

## Contributing

Issues and pull requests are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as described in [SECURITY.md](SECURITY.md). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
