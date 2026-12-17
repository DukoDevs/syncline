// Public API of @dukodevs/syncline-redux.

/** Package version. Kept in sync with package.json by the release script and checked by the test suite. */
export const VERSION = '0.2.0';

export { createSyncRedux } from './binding.js';
export type { Changes, CollectionSelectors, CollectionTypes, NewRecord, SyncDispatch, SyncRedux, SyncReduxOptions, TypedWrite } from './binding.js';
export type { EntityState, SynclineState } from '@dukodevs/syncline/store';

export { isSyncChange, isSyncConflict, isSyncHydrated, isSyncRejected, isSyncWriteFailed } from './actions.js';
export type { ChangedAction, ConflictAction, HydratedAction, RejectedAction, SettledAction, WriteAction } from './actions.js';
