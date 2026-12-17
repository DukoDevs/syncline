# 0027. One in-memory store, shared by every state-library binding

- **Status:** Proposed
- **Date:** 2026-12-17
- **Refines:** [ADR 0022](0022-redux-binding-design.md) (its reducer and loading now live in the core package)

## Context

Apps want synced data in the state library they already use: Zustand, Jotai and TanStack Query, not only Redux Toolkit. Most of what the Redux binding does has nothing to do with Redux. It holds the records in memory, shows a write at once and undoes it if storing fails, keeps every reference that did not change, and loads the device's records without losing a change made during the load. Writing that again for each library would mean several copies of the subtlest code in the bindings, each with its own bugs.

## Options

1. **A copy per binding.** Each package implements its own state and loading. Simple to start, but a fix to rollbacks or loading has to be made in every copy.
2. **A new package, `@dukodevs/syncline-store`, that bindings depend on.** One copy, but one more package to publish and to keep on the same version, and apps install it even when they only use Redux.
3. **An entry point of the core package, `@dukodevs/syncline/store`.** One copy, no new package. Apps that never import it do not ship it; the core's own size budget does not count it, like `/sql`.

## Decision

Option 3. `@dukodevs/syncline/store` exports:

- `createSyncStore(engine)`: a small store of its own with `getState`, `getInitialState` and `subscribe(listener(state, previous))`. That is the shape React's `useSyncExternalStore` and Zustand's `useStore(api, selector)` expect, so apps can use it with either and no binding at all. Writes are promises that resolve once stored.
- `createSyncConnector(engine, options)`: the part every binding shares, for authors of bindings. It has the reducer, the action creators, loading and event handling (`start(send, getState)`), writes (`write(next, send, action)`) and the selectors. A binding only decides where the state lives and how actions reach the reducer.
- The state and action types (`SynclineState`, `EntityState`, `ChangedAction`, ...) and the typed-record helpers (`NewRecord`, `Changes`, `TypedWrite`, `CollectionSelectors`).

`@dukodevs/syncline-redux` now uses the connector. Its API, action types, state shape and error messages are unchanged, and it re-exports the moved types under their old names.

Every binding runs the same reducer, so a write, a rollback or a change from the server behaves the same in Redux, Zustand and Jotai.

## Consequences

- The Zustand and Jotai bindings become small: where the state lives, and the library's own types. TanStack Query keeps its own cache and reads from the engine directly, so it does not use the store.
- Apps without any state library can use `createSyncStore` with `useSyncExternalStore` today. `@dukodevs/syncline-react` can be built on it later.
- The connector is public API for binding authors. Its options and method names are covered by `api/core.api.md`, and changing them breaks bindings, so they change only with a minor version before 1.0, like the rest.
- The store has its own size budget (`@dukodevs/syncline/store`, 5 KB gzip, about 4.2 KB used). `@dukodevs/syncline-redux` shrinks from about 4.4 KB to 1.3 KB, because the shared code moved out of it, and its budget drops from 5 KB to 2 KB. An app using Redux ships about the same as before.
- `npm run compat:redux` and the Redux tests check that moving the code changed nothing for Redux.

## Revisit when

A state library needs a state shape or an update model the shared reducer cannot give it, for example one that has to own the records itself.
