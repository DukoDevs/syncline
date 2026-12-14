import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { createSyncRedux } from '@dukodevs/syncline-redux';
import { sqliteStorage } from '@dukodevs/syncline-storage-sqlite';
import { Platform } from 'react-native';

export interface Todo {
  id: string;
  title: string;
  done: boolean;
}

declare const process: { env: { EXPO_PUBLIC_SYNC_URL?: string } };

// The example server on this computer. The Android emulator reaches it at 10.0.2.2.
// On a phone, set EXPO_PUBLIC_SYNC_URL to the computer's address, such as http://192.168.1.20:8787/sync.
const url = process.env.EXPO_PUBLIC_SYNC_URL ?? `http://${Platform.OS === 'android' ? '10.0.2.2' : 'localhost'}:8787/sync`;

export const engine = createSyncEngine({
  storage: sqliteStorage({ name: 'todos' }), // kept on the phone, also without a network
  transport: fetchTransport({ url, getHeaders: () => ({ authorization: 'Bearer demo' }) }),
  collections: { todos: {} },
  schemaVersion: 1,
});

export const sync = createSyncRedux<{ todos: Todo }>(engine);
