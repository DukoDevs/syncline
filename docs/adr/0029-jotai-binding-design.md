# 0029. Jotai binding design

- **Status:** Proposed
- **Date:** 2026-12-17
- **Builds on:** [ADR 0027](0027-shared-store-for-state-library-bindings.md)

## Context

Jotai apps keep state in atoms, created with Jotai's `atom()`. An atom is a plain config object, but its exact shape is Jotai's internal business and changes between majors, so we cannot make atoms ourselves. Importing `atom` would make Jotai a runtime dependency (ADR 0001), and Jotai 3 ships ES modules only, which our CommonJS build could not `require`.

## Options

1. **Import `atom` from `jotai`.** Simplest for the app, but breaks the no-runtime-dependency rule and the CommonJS build with Jotai 3.
2. **The app passes Jotai's `atom`.** `createSyncAtoms(engine, { atom })`. One extra argument; our code never loads Jotai.
3. **A Jotai store of our own.** Atoms would not work across the app's `Provider`s and stores.

## Decision

Option 2.

- The records live in one shared store (`createSyncStore`). The binding makes one primitive atom of its state, whose `onMount` sets the current state and subscribes; Jotai calls it once for each Jotai store that uses the atom. Every other atom derives from it: `collection(name)`, `entities(name)`, `record(name, id)`, `status`, `hydrated`, `conflicts` and `state`. This is the pattern of Jotai's own adapters for external stores.
- Derived atoms return the shared store's selectors, which keep their references, so Jotai's `Object.is` check stops re-renders when nothing a component reads has changed.
- The same call returns the same atom. `record(name, id)` caches one small atom per id asked for, since an atom made during render would be new every time.
- The atoms are read-only. Writes are the store's promise-returning actions, which work outside React and outside Jotai.
- Atoms get `debugLabel`s (`syncline/todos`, ...) for Jotai's devtools.
- `jotai` is a peer (≥2.0). The types come from the app's Jotai; a stand-in (`packages/jotai/types/jotai.d.ts`, not published) is used to build. `compat/jotai/` checks Jotai 2 (CommonJS) and 3 (ES modules) with React 18 and 19.

## Consequences

- A Jotai store that is not using any of the atoms does not follow changes; when one starts using them, it gets the current state at once. `store.get` without a subscription can return what it last saw. The README says to use `store.sub`, or `sync.store` outside Jotai.
- The cache of `record` atoms grows with the ids asked for. That is fine for detail screens; for long lists, `entities` is the better read.

## Revisit when

Jotai offers a public way to make atoms without its `atom` function, or the `record` cache shows up in memory profiles.
