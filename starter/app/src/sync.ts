import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { createSyncRedux } from '@dukodevs/syncline-redux';
import { sqliteStorage } from '@dukodevs/syncline-storage-sqlite';
import { SERVER_URL, USER } from './config';

// Your data. Records are plain JSON objects with an `id`. Add a collection here and on the server.
export interface Task {
  id: string;
  title: string;
  done: boolean;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

/** An engine on the phone's SQLite database `name`, syncing as `user`. The self-test makes its own. */
export function createAppEngine(name: string, user: string) {
  return createSyncEngine({
    storage: sqliteStorage({ name }),
    transport: fetchTransport({
      url: `${SERVER_URL}/sync`,
      // Called before every request, so a refreshed token is picked up at once.
      getHeaders: () => ({ authorization: `Bearer ${user}` }),
    }),
    collections: { tasks: {}, notes: {} },
    // Raise it when you change the shape of your data (see the migrations guide).
    schemaVersion: 1,
  });
}

export const engine = createAppEngine('starter', USER);

export const sync = createSyncRedux<{ tasks: Task; notes: Note }>(engine, {
  sortComparer: { notes: (a, b) => b.updatedAt - a.updatedAt },
});
