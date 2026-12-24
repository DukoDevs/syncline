// Public API of @dukodevs/syncline-zustand.

/** Package version. Kept in sync with package.json by the release script and checked by the test suite. */
export const VERSION = '0.2.0';

export { createSyncZustand } from './binding.js';
export type { SyncSlice, SyncZustand, SyncZustandOptions, ZustandStore } from './binding.js';

// A store of its own, for `useStore(sync, selector)` without a store of yours.
export { createSyncStore } from '@dukodevs/syncline/store';
export type { Changes, CollectionSelectors, CollectionTypes, EntityState, NewRecord, SyncStore, SyncStoreOptions, SynclineState, TypedWrite } from '@dukodevs/syncline/store';
