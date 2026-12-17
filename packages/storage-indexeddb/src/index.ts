// Public API of @dukodevs/syncline-storage-indexeddb.

/** Package version. Kept in sync with package.json by the release script and checked by the test suite. */
export const VERSION = '0.2.0';

export { indexedDBStorage } from './storage.js';
export type { IndexedDBStorageOptions } from './storage.js';
