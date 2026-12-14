import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStorage } from '@dukodevs/syncline';
import { byName, storageContract } from '../../../test/support/storage-contract.mjs';

storageContract('memoryStorage', byName(memoryStorage));

test('memoryStorage: transaction before open() is rejected', async () => {
  await assert.rejects(memoryStorage().transaction(async () => {}), /open\(\) first/);
});
