import { atom } from 'jotai';
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { createSyncAtoms } from '@dukodevs/syncline-jotai';
import { indexedDBStorage } from '@dukodevs/syncline-storage-indexeddb';

export interface Todo {
  id: string;
  title: string;
  done: boolean;
}

export const engine = createSyncEngine({
  storage: indexedDBStorage({ name: 'todos-jotai' }), // kept in the browser; open tabs share it
  transport: fetchTransport({ url: 'http://localhost:8787/sync', getHeaders: () => ({ authorization: 'Bearer demo' }) }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const sync = createSyncAtoms<{ todos: Todo }>(engine, { atom });
void sync.start();

// Ask the browser not to delete this site's data when space runs low.
void navigator.storage?.persist?.();
