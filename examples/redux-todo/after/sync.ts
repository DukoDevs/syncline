import { createSyncEngine, fetchTransport, memoryStorage } from '@dukodevs/syncline';
import { createSyncRedux } from '@dukodevs/syncline-redux';
import type { Todo } from './todosSlice.js';

const engine = createSyncEngine({
  storage: memoryStorage(), // a persistent adapter in a real app
  transport: fetchTransport({ url: 'http://localhost:4000' }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const sync = createSyncRedux<{ todos: Todo }>(engine);
