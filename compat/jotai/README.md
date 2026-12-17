# Jotai compatibility tests

Checks `@dukodevs/syncline-jotai` against real Jotai versions, rendered with React: components that follow local and remote changes, derived atoms, one record re-rendering only for its own changes, `Provider` and `createStore()`, `selectAtom`, and the types of the [web example](../../examples/web-todo-jotai/README.md).

| Folder | Versions | Module format |
|---|---|---|
| `j2` | Jotai 2, React 18 | CommonJS |
| `j3` | Jotai 3, React 19 | ES modules (Jotai 3 has no CommonJS build) |

```bash
npm run build
npm run compat:jotai          # both
npm run compat:jotai -- j3    # one
```

Each folder has its own `package.json` and lockfile, so these packages never become dependencies of the repo (ADR 0015).
