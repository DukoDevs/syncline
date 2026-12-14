// One "tab": an engine in its own thread, sharing the database with the others.
import { createSyncEngine, fetchTransport } from '@dukodevs/syncline';
import { indexedDBStorage } from '@dukodevs/syncline-storage-indexeddb';

let engine;
const shown = new Map();
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sorted = (records) => [...records].sort((a, b) => (a.id < b.id ? -1 : 1));

const commands = {
  async open({ name, legacy }) {
    if (legacy) {
      // What Safari 14 lacks: the fallbacks must be enough.
      Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
      globalThis.BroadcastChannel = undefined;
    }
    engine = createSyncEngine({
      storage: indexedDBStorage({ name }),
      transport: fetchTransport({ url: `${location.origin}/sync`, getHeaders: () => ({ authorization: 'Bearer tester' }) }),
      collections: { todos: {} },
      schemaVersion: 1,
      debounceMs: 5,
      pollIntervalMs: 200,
      pushBatchSize: 7,
      pullLimit: 5,
    });
    engine.on('changed', (e) => {
      for (const r of e.upserted) shown.set(r.id, r);
      for (const id of e.removed) shown.delete(id);
    });
    engine.on('error', (e) => errors.push(String(e.message)));
    await engine.open();
    engine.start();
    return engine.clientId;
  },
  async work({ tab, writes }) {
    for (let i = 0; i < writes; i++) {
      const id = `r${Math.floor(Math.random() * 12)}`;
      if (Math.random() < 0.15) await engine.remove('todos', id);
      else await engine.put('todos', { id, by: tab, i });
      await engine.put('todos', { id: `${tab}-${i}`, i }); // only this tab writes it: must not get lost
      if (Math.random() < 0.3) await sleep(Math.random() * 10);
    }
  },
  sync: async () => (await engine.sync()).ok,
  state: async () => ({ stored: sorted(await engine.getAll('todos')), shown: sorted(shown.values()), status: engine.status(), errors }),
  close: () => engine.close(),
};

onmessage = async ({ data: { n, command, args } }) => {
  try {
    postMessage({ n, result: await commands[command](args) });
  } catch (err) {
    postMessage({ n, error: String(err?.stack ?? err) });
  }
};
