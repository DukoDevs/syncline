# 0025. Package names under @dukodevs

- **Status:** Accepted
- **Date:** 2026-12-14

## Context

The plan assumed an npm organization named `syncline` (§17, Q1). The project will instead be published by DukoDevs, the maintainer's organization, which will hold other libraries too. npm names are permanent once published, and each version's provenance records the repository that built it, so both had to be settled before v0.1.0.

## Options

1. `@dukodevs/syncline` for the engine and `@dukodevs/syncline-<name>` for the rest.
2. `@dukodevs/syncline-core`, `@dukodevs/syncline-redux` and so on: the same prefix everywhere.
3. Unscoped `syncline-*` names.

## Decision

Option 1. The install line is `npm i @dukodevs/syncline`, every name says what it belongs to, and the org can hold other projects without clashes. The repository moved to `github.com/DukoDevs/syncline` before the first publish, so provenance points at its lasting home.

| Folder | Package |
|---|---|
| `packages/core` | `@dukodevs/syncline` (subpaths `/sql`, `/testing`) |
| `packages/redux` | `@dukodevs/syncline-redux` |
| `packages/storage-sqlite` | `@dukodevs/syncline-storage-sqlite` |
| `packages/storage-indexeddb` | `@dukodevs/syncline-storage-indexeddb` |
| `packages/server` | `@dukodevs/syncline-server` |
| `packages/react` | `@dukodevs/syncline-react` (not released yet) |

## Consequences

- Folder names stay; `packageName(dir)` in `scripts/lib/packages.mjs` maps them, and `npm run check:packages` enforces it.
- Native names do not change: the iOS pod `SynclineStorageSqlite`, the Android package `dev.syncline.sqlite` and the native module name.
- Nothing was published under `@syncline`, so no user has to migrate.

## Revisit when

—
