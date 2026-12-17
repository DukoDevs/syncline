# Zustand compatibility tests

Checks `@dukodevs/syncline-zustand` against real Zustand versions, rendered with React: hooks, re-renders, the `persist`, `devtools`, `immer` and `subscribeWithSelector` middleware, vanilla stores, `createSyncStore` with `useStore`, and the types of the [web example](../../examples/web-todo-zustand/README.md).

| Folder | Versions | Module format |
|---|---|---|
| `z4` | Zustand 4.5, React 18, Immer 10 | CommonJS |
| `z5` | Zustand 5, React 19, Immer 11 | ES modules |

```bash
npm run build
npm run compat:zustand          # both
npm run compat:zustand -- z5    # one
```

Each folder has its own `package.json` and lockfile, so these packages never become dependencies of the repo (ADR 0015).
