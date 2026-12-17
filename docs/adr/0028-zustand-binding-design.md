# 0028. Zustand binding design

- **Status:** Proposed
- **Date:** 2026-12-17
- **Builds on:** [ADR 0027](0027-shared-store-for-state-library-bindings.md)

## Context

Zustand apps keep their state in one or a few stores made with `create()`, often with middleware (`persist`, `devtools`, `immer`). Synced records should sit in that store next to the app's own state, so one hook reads both. Zustand has two majors in use (4.5 and 5), and we must not import it (ADR 0001).

## Options

1. **A Zustand middleware**, `syncline(config)`, wrapping the app's state creator. Familiar, but middleware order matters (it would have to sit inside `persist` and `devtools`, and outside `immer`), and its types are hard to get right across Zustand 4 and 5.
2. **A slice and a `start(store)` call.** The app spreads `sync.slice` into its initial state, and `start` keeps that key up to date with the store's own `setState`. Middleware sees ordinary `setState` calls.
3. **Only a store of our own**, used with `useStore(sync, selector)`. Simple, but the app's state and the synced data then live in two stores.

## Decision

Option 2, with option 3 available too.

- `createSyncZustand(engine)` returns `slice` (`{ syncline: state }`), `start(store)`, promise-returning `actions`, and selectors that take the app's state. `start` takes anything with `getState` and `setState`: a `create()` hook or a `createStore()` store.
- The binding calls `setState({ syncline: next }, false, action.type)` only when the shared reducer returned a new state. So subscribers run only on real changes, the rest of the store is never touched, and `devtools` shows each update by its action name.
- The key is always `syncline`. Two backends use two stores. That keeps the slice's type simple, with no type parameter for the key.
- `createSyncStore` from `@dukodevs/syncline/store` is re-exported for apps that want option 3.
- `zustand` is an optional peer, never imported, not even for types. `compat/zustand/` checks the binding against real Zustand 4.5 and 5 with React 18 and 19.

## Consequences

- With `persist`, the app must leave `syncline` out (`partialize`), as with redux-persist. The README and the example say so.
- A binding belongs to one store; `start` with a second store throws.
- Writes are plain promises (`sync.actions.put(...)`), not store actions, so they work outside React and outside the store.

## Revisit when

Zustand changes how `setState` merges, or users ask for a middleware form often enough to add it on top of this.
