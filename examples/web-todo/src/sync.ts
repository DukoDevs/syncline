import { createSyncEngine, fetchTransport } from '@syncline/core';
import { createSyncRedux } from '@syncline/redux';
import { indexedDBStorage } from '@syncline/storage-indexeddb';

export interface Todo {
  id: string;
  title: string;
  done: boolean;
}

export const engine = createSyncEngine({
  storage: indexedDBStorage({ name: 'todos' }), // kept in the browser; open tabs share it
  transport: fetchTransport({ url: 'http://localhost:8787/sync', getHeaders: () => ({ authorization: 'Bearer demo' }) }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const sync = createSyncRedux<{ todos: Todo }>(engine);

// Ask the browser not to delete this site's data when space runs low.
void navigator.storage?.persist?.();
