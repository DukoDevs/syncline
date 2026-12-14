// SQLite storage for React Native, on the SQLite that iOS and Android ship. The tables and queries
// are in @dukodevs/syncline/sql; this file connects them to the native module.

import type { StorageAdapter } from '@dukodevs/syncline';
import { sqlStorage } from '@dukodevs/syncline/sql';
import NativeModule, { type Spec } from './NativeSynclineSqlite.js';

export interface SqliteStorageOptions {
  /** Database name: letters, digits, `-`, `_` and `.`. Use one per signed-in user to keep their data apart. Default `syncline`. */
  name?: string;
}

function native(): Spec {
  if (!NativeModule) {
    throw new Error(
      'syncline: the native part of @dukodevs/syncline-storage-sqlite is missing. Rebuild the app after installing it (iOS: run `pod install` first). It needs the New Architecture, and does not work in Expo Go: use a development build.',
    );
  }
  return NativeModule;
}

function checkName(name: string): string {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(name)) throw new Error(`syncline: invalid database name "${name}"`);
  return name;
}

/** Databases in use. Two engines on one would not see each other's changes, unlike browser tabs. */
const inUse = new Set<string>();

export function sqliteStorage(options: SqliteStorageOptions = {}): StorageAdapter {
  const name = checkName(options.name ?? 'syncline');
  return sqlStorage({
    async open() {
      if (inUse.has(name)) throw new Error(`syncline: database "${name}" is already open. Use one engine per database, and close() it before opening another`);
      inUse.add(name);
      try {
        await native().open(name);
      } catch (err) {
        inUse.delete(name);
        throw err;
      }
    },
    run: (statements) => native().run(name, statements.map((s) => s.sql), statements.map((s) => s.params)),
    close: () => native().close(name).then(() => void inUse.delete(name)),
    random(length) {
      const hex = native().randomBytes(length);
      return Uint8Array.from({ length }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
    },
  });
}

/** Delete a database that no engine has open, for example when a user's account is removed from the device. */
export async function deleteSqliteStorage(name = 'syncline'): Promise<void> {
  await native().remove(checkName(name));
}
