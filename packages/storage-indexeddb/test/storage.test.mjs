// Storage itself is tested in real browsers: npm run test:browsers. Here: what a server sees.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexedDBStorage } from '@dukodevs/syncline-storage-indexeddb';

test('it can be imported and created where there is no IndexedDB, and open() explains', async () => {
  const storage = indexedDBStorage({ name: 'x' });
  await assert.rejects(storage.open(), /no IndexedDB.*memoryStorage/);
  await assert.rejects(storage.transaction(async () => {}), /call open\(\) first/);
  await storage.close();
});
