// Runs the app's self-test (src/selftest.ts) in Node, with storage in memory, against a running
// starter server. CI uses it; on a phone, the Sync tab's "Run self-test" runs the same checks.
//
//   node --experimental-strip-types scripts/selftest.ts [http://localhost:8787]
//   (Node 22.18 and later strip types without the flag.)
import { createSyncEngine, fetchTransport, memoryStorage } from '@dukodevs/syncline';
import { runSelfTest } from '../src/selftest.ts';

const serverUrl = process.argv[2] ?? 'http://localhost:8787';
const storages = new Map<string, ReturnType<typeof memoryStorage>>();

const { ok, steps } = await runSelfTest({
  serverUrl,
  // The same storage object again after a "restart", as the phone's SQLite file would be.
  createEngine: (name, user) => {
    if (!storages.has(name)) storages.set(name, memoryStorage());
    return createSyncEngine({
      storage: storages.get(name)!,
      transport: fetchTransport({ url: `${serverUrl}/sync`, getHeaders: () => ({ authorization: `Bearer ${user}` }) }),
      collections: { tasks: {}, notes: {} },
      schemaVersion: 1,
    });
  },
  onStep: (s) => console.log(`${s.ok ? '✓' : '✗'} ${s.name} (${s.ms} ms)${s.detail ? `: ${s.detail}` : ''}`),
});
console.log(ok ? `✓ self-test: ${steps.length} steps passed` : '✗ self-test failed');
process.exit(ok ? 0 : 1);
