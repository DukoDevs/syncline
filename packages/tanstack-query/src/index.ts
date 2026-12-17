// Public API of @dukodevs/syncline-tanstack-query.

/** Package version. Kept in sync with package.json by the release script and checked by the test suite. */
export const VERSION = '0.2.0';

export { createSyncQuery } from './binding.js';
export type { ListQuery, Mutation, OnlineManagerLike, PagesQuery, QueryClientLike, RecordQuery, SyncQuery, SyncQueryOptions, ValueQuery } from './binding.js';
export type { Changes, CollectionTypes, NewRecord, TypedWrite } from '@dukodevs/syncline/store';
