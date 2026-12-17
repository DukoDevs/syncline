import { QueryClient, onlineManager } from '@tanstack/react-query';
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { createSyncQuery } from '@dukodevs/syncline-tanstack-query';
import { indexedDBStorage } from '@dukodevs/syncline-storage-indexeddb';

export interface Todo {
  id: string;
  title: string;
  done: boolean;
}

export const engine = createSyncEngine({
  storage: indexedDBStorage({ name: 'todos-tanstack-query' }), // kept in the browser; open tabs share it
  transport: fetchTransport({ url: 'http://localhost:8787/sync', getHeaders: () => ({ authorization: 'Bearer demo' }) }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const queryClient = new QueryClient();
export const sync = createSyncQuery<{ todos: Todo }>(engine, queryClient, { onlineManager });
void sync.start();

// Ask the browser not to delete this site's data when space runs low.
void navigator.storage?.persist?.();
