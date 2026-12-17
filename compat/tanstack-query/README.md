# TanStack Query compatibility tests

Checks `@dukodevs/syncline-tanstack-query` against real TanStack Query 5, rendered with React: `useQuery` and `useMutation` following local writes and changes from another device without reading again, queries and mutations that run while `onlineManager` says the device is offline, `useInfiniteQuery` over a `mirror: false` collection, single records, status and conflicts, and the types of the [web example](../../examples/web-todo-tanstack-query/README.md).

| Folder | Versions | Module format |
|---|---|---|
| `r18` | TanStack Query 5, React 18 | CommonJS |
| `r19` | TanStack Query 5, React 19 | ES modules |

```bash
npm run build
npm run compat:tanstack-query           # both
npm run compat:tanstack-query -- r19    # one
```

Each folder has its own `package.json` and lockfile, so these packages never become dependencies of the repo (ADR 0015).
