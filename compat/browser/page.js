// Runs in a real browser. scripts/test-browsers.mjs serves it and collects the results.
import { jsonEqual } from '@dukodevs/syncline';
import { storageChecks } from '@dukodevs/syncline/testing';
import { indexedDBStorage } from '@dukodevs/syncline-storage-indexeddb';

const params = new URLSearchParams(location.search);
// `run` tells the test which page load a message comes from: a browser may also reopen old tabs.
const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, run: params.get('run') }) });
const make = (name) => indexedDBStorage({ name });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const tests = storageChecks.map((c) => ({ name: `indexedDBStorage: ${c.name}`, run: () => c.run(make) }));

function openTab() {
  const worker = new Worker('/worker.js', { type: 'module' });
  const waiting = new Map();
  let n = 0;
  worker.onmessage = ({ data }) => {
    const { resolve, reject } = waiting.get(data.n);
    waiting.delete(data.n);
    if (data.error) reject(new Error(data.error));
    else resolve(data.result);
  };
  worker.onerror = (e) => waiting.forEach((w) => w.reject(new Error(`worker: ${e.message}`)));
  return {
    call: (command, args) => new Promise((resolve, reject) => (waiting.set(++n, { resolve, reject }), worker.postMessage({ n, command, args }))),
    kill: () => worker.terminate(),
  };
}

async function severalTabs(legacy) {
  await post('/reset', {});
  const name = `tabs-${Date.now()}-${legacy}`;
  let tabs = Array.from({ length: 4 }, openTab);
  const clients = await Promise.all(tabs.map((t) => t.call('open', { name, legacy })));
  assert(new Set(clients).size === 1, 'tabs share one client id');
  const writes = 40;
  const work = tabs.map((t, i) => t.call('work', { tab: `t${i}`, writes }));
  await Promise.all(work);
  // Close one for good, the hard way. Its writes were stored, so the others send them.
  tabs[0].kill();
  tabs = tabs.slice(1);
  for (let i = 0; i < 100; i++) {
    for (const t of tabs) assert(await t.call('sync'), 'sync failed');
    await sleep(30);
    const states = await Promise.all(tabs.map((t) => t.call('state')));
    const server = await (await post('/records', {})).json();
    const settled = states.every((s) => s.status.pending === 0 && jsonEqual(s.stored, server) && (legacy || jsonEqual(s.shown, s.stored)));
    if (!settled && i < 99) continue;
    for (const s of states) {
      assert(s.errors.length === 0, `errors: ${s.errors.join('; ')}`);
      assert(s.status.pending === 0, `${s.status.pending} changes were not sent`);
      assert(jsonEqual(s.stored, server), `stored ${s.stored.length} records, the server has ${server.length}`);
      assert(legacy || jsonEqual(s.shown, s.stored), 'events do not add up to what is stored');
    }
    for (let t = 0; t < 4; t++) for (let w = 0; w < writes; w++) assert(server.some((r) => r.id === `t${t}-${w}`), `write t${t}-${w} was lost`);
    break;
  }
  await Promise.all(tabs.map((t) => t.call('close')));
  tabs.forEach((t) => t.kill());
}
tests.push({ name: 'four tabs write and sync at once, one is killed', run: () => severalTabs(false) });
// Workers have no localStorage either, so here tabs learn nothing from each other at all.
tests.push({ name: 'four tabs without locks or messages (Safari 14)', run: () => severalTabs(true) });

tests.push({
  name: 'localStorage carries messages between windows without BroadcastChannel',
  async run() {
    const Channel = globalThis.BroadcastChannel;
    globalThis.BroadcastChannel = undefined;
    try {
      const { peers } = make('messages');
      const got = [];
      const stop = peers.listen((m) => got.push(m));
      const frame = document.createElement('iframe');
      frame.src = '/sender.html';
      document.body.append(frame);
      for (let i = 0; i < 100 && got.length < 2; i++) await sleep(50);
      stop();
      frame.remove();
      assert(jsonEqual(got, [{ n: 1 }, { n: 1 }]), `got ${JSON.stringify(got)}`);
    } finally {
      globalThis.BroadcastChannel = Channel;
    }
  },
});

tests.push({
  name: 'another tab can delete the database, and storage works again afterwards',
  async run() {
    const s = make('deleted');
    await s.open();
    await s.transaction((tx) => tx.setMeta('a', '1'));
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase('deleted');
      request.onsuccess = resolve;
      request.onerror = request.onblocked = () => reject(new Error('blocked'));
    });
    assert((await s.transaction((tx) => tx.getMeta('a'))) === null, 'a new, empty database');
    await s.close();
  },
});

tests.push({
  name: 'a database from a newer app gives a clear error',
  async run() {
    await new Promise((resolve) => (indexedDB.open('newer', 99).onsuccess = (e) => resolve(e.target.result.close())));
    const error = await make('newer').open().catch((e) => e);
    assert(/newer version of the app/.test(error?.message), `got ${error}`);
  },
});

// --- Crash test: the runner kills the browser while this writes, then loads the page to check ----
const ROWS = 20;
async function writeForever() {
  const s = make('crash');
  await s.open();
  let generation = Number(await s.transaction((tx) => tx.getMeta('generation')));
  await post('/ack', { generation });
  for (;;) {
    generation++;
    await s.transaction(async (tx) => {
      await tx.setMeta('generation', String(generation));
      for (let i = 0; i < ROWS; i++) await tx.putRecord('t', { id: `r${i}`, version: null, fields: { generation, filler: 'x'.repeat(2000) } });
    });
    await post('/ack', { generation });
  }
}
async function checkCrash() {
  const s = make('crash');
  await s.open();
  const found = await s.transaction(async (tx) => ({ generation: Number(await tx.getMeta('generation')), rows: (await tx.listRecords('t')).map((r) => r.fields.generation) }));
  await post('/crash-state', found);
}

async function runAll() {
  const results = [];
  for (const { name, run } of tests) {
    const began = performance.now();
    const error = await Promise.race([run().then(() => null, (e) => String(e?.stack ?? e)), sleep(60_000).then(() => 'timed out')]);
    results.push({ name, error, ms: Math.round(performance.now() - began) });
    document.body.append(`${error ? '✗' : '✓'} ${name}`, document.createElement('br'));
  }
  await post('/results', { results, agent: navigator.userAgent });
}

({ crash: writeForever, check: checkCrash })[params.get('mode')]?.() ?? runAll();
