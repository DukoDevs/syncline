// Public API of @dukodevs/syncline-jotai.

/** Package version. Kept in sync with package.json by the release script and checked by the test suite. */
export const VERSION = '0.1.2';

export { createSyncAtoms } from './binding.js';
export type { SyncAtoms, SyncAtomsOptions } from './binding.js';
export type { Changes, CollectionTypes, NewRecord, SynclineState, TypedWrite } from '@dukodevs/syncline/store';
