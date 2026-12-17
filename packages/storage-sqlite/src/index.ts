// Public API of @dukodevs/syncline-storage-sqlite.

/** Package version. Kept in sync with package.json by the release script and checked by the test suite. */
export const VERSION = '0.2.0';

export { deleteSqliteStorage, sqliteStorage } from './storage.js';
export type { SqliteStorageOptions } from './storage.js';
