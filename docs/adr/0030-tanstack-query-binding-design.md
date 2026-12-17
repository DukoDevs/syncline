# 0030. TanStack Query binding design

- **Status:** Proposed
- **Date:** 2026-12-17

## Context

TanStack Query is a cache for data that lives somewhere else. Apps describe each piece of data with a query key and a function that fetches it, and change it with mutations. With Syncline the data lives on the device, and changes arrive from the engine, not from fetching. TanStack Query also has its own idea of being offline: by default it pauses queries and mutations until `onlineManager` says the network is back, which would stop an app from reading its own device. TanStack Query 5 has adapters for React, Vue, Solid, Svelte and Angular.

## Options

1. **Queries that fetch from the device, invalidated on every change.** Simple, but every change reads the whole collection again.
2. **Queries that fetch from the device, and cached queries updated in place from the engine's `changed` events.** One read per query; after that only the records that changed.
3. **Put the shared store (ADR 0027) in the cache.** Two caches of the same records.

## Decision

Option 2.

- `createSyncQuery(engine, queryClient)` returns plain query and mutation options (`list`, `record`, `pages`, `status`, `conflicts`, and `mutations.put/patch/remove/batch`). Plain objects work with every adapter's `useQuery`, `useMutation` and `useInfiniteQuery`.
- Every query and mutation has `networkMode: 'always'` (the device is always there), `staleTime: Infinity` (the binding keeps the data current) and, for queries, `retry: false` (a failed local read is not fixed by trying again).
- On `changed`, the binding finds the cached queries of that collection and updates them with `setQueryData` and an updater that returns `undefined` for a query with no data, so nothing new enters the cache. Unchanged records keep their reference. A query still loading is invalidated instead, because its read may predate the change. Pages are invalidated, since one change can shift every later page.
- `status` follows the engine's status events; `conflicts` is invalidated on conflict events.
- An optional `onlineManager` tells the engine what TanStack Query knows about the network.
- Keys start with a `prefix` (default `syncline`), so two engines can share a QueryClient, and `persistQueryClient` can leave them out.
- Nothing is imported from TanStack Query; the binding only calls the QueryClient (`setQueryData`, `invalidateQueries`, `getQueryCache().findAll`). `@tanstack/query-core` is an optional peer. `compat/tanstack-query/` checks TanStack Query 5 with React 18 (CommonJS) and 19 (ES modules).

## Consequences

- TanStack Query's offline mutation queue and Syncline's outbox overlap. The README says to leave Syncline writes to the outbox, which survives restarts.
- Optimistic updates through `onMutate` are unnecessary: a write is in the cache within milliseconds of being stored.
- Lists are re-sorted after each change: fine for the sizes `mirror` collections are meant for (about 2 ms for 10,000 records in the other bindings). Larger collections use `pages`.
- TanStack Query 4 is not supported: its option names differ (`cacheTime`, positional arguments), and it is no longer maintained.

## Revisit when

TanStack Query 6 changes `setQueryData` or `networkMode`, or TanStack DB becomes the common way to use synced data with TanStack, in which case a TanStack DB collection adapter may serve better.
