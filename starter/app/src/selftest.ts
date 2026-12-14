// An end-to-end check of Syncline on this device, against the starter server.
// It uses its own storage and a new user for every run, so it never touches the app's data.
// The same code runs in Node (scripts/selftest.ts), so CI checks what the phone checks.
//
// Keep this file free of relative imports and of TypeScript that Node cannot strip (enums,
// namespaces, parameter properties): Node runs it as it is.
import type { SyncEngine } from '@dukodevs/syncline';

export interface SelfTestOptions {
  /** A new engine for `user` on the storage called `name`. Called twice: the second call is a restart. */
  createEngine: (name: string, user: string) => SyncEngine;
  /** The server's address, without /sync, such as http://localhost:8787. */
  serverUrl: string;
  /** Told about each step as it finishes. */
  onStep?: (step: StepResult) => void;
}

export interface StepResult {
  name: string;
  ok: boolean;
  ms: number;
  detail?: string;
}

interface ServerRecord {
  collection: string;
  id: string;
  fields: Record<string, unknown>;
  deleted: boolean;
}

const STORAGE = 'syncline-selftest';

export async function runSelfTest(options: SelfTestOptions): Promise<{ ok: boolean; steps: StepResult[] }> {
  const user = `selftest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const headers = { authorization: `Bearer ${user}`, 'content-type': 'application/json' };
  const steps: StepResult[] = [];
  let engine: SyncEngine | null = null;

  const serverRecords = async (): Promise<ServerRecord[]> => {
    const res = await fetch(`${options.serverUrl}/dev/records`, { headers });
    if (!res.ok) throw new Error(`GET /dev/records answered ${res.status}. Is the starter server running with DEV_ROUTES on?`);
    return (await res.json()) as ServerRecord[];
  };
  const onServer = async (collection: string, id: string) => (await serverRecords()).find((r) => r.collection === collection && r.id === id) ?? null;
  const writeOnServer = async (writes: unknown[]) => {
    const res = await fetch(`${options.serverUrl}/dev/write`, { method: 'POST', headers, body: JSON.stringify(writes) });
    if (!res.ok) throw new Error(`POST /dev/write answered ${res.status}`);
  };
  const syncNow = async () => {
    const result = await live().sync();
    if (!result.ok) throw new Error(`sync failed: ${result.error?.message ?? 'unknown error'}`);
    return result;
  };
  const live = () => {
    if (!engine) throw new Error('no engine');
    return engine;
  };
  const expect = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
  };

  async function step(name: string, body: () => Promise<string | void>) {
    const started = Date.now();
    let result: StepResult;
    try {
      const detail = await body();
      result = { name, ok: true, ms: Date.now() - started, detail: detail || undefined };
    } catch (err) {
      result = { name, ok: false, ms: Date.now() - started, detail: err instanceof Error ? err.message : String(err) };
    }
    steps.push(result);
    options.onStep?.(result);
    return result.ok;
  }

  let taskId = '';
  let remoteId = '';
  let noteId = '';
  // Each step needs the ones before it, so the run stops at the first failure.
  const run = async () => {
    if (
      !(await step('Opens storage on the device', async () => {
        engine = options.createEngine(STORAGE, user);
        await engine.open();
        await engine.wipe(); // left over from a run that crashed
        return `client ${engine.clientId.slice(-8)}`;
      }))
    )
      return;
    if (!(await step('Reaches the server', async () => void (await syncNow())))) return;
    if (
      !(await step('Offline, a write is stored and waits', async () => {
        live().setOnline(false);
        const task = await live().put('tasks', { title: 'Written offline', done: false });
        taskId = task.id;
        expect((await live().pendingCount()) >= 1, 'nothing is waiting to sync');
        // setOnline(false) holds background syncing only; an explicit sync() would still send it.
        expect(!(await onServer('tasks', taskId)), 'the server has it while the device is offline');
      }))
    )
      return;
    if (
      !(await step('Survives a restart', async () => {
        await live().close();
        engine = options.createEngine(STORAGE, user);
        await engine.open();
        const task = await engine.get('tasks', taskId);
        expect(task?.title === 'Written offline', 'the task is gone after the restart');
        expect((await engine.pendingCount()) >= 1, 'the unsent change is gone after the restart');
      }))
    )
      return;
    if (
      !(await step('Back online, the write reaches the server', async () => {
        live().setOnline(true);
        const result = await syncNow();
        expect((await live().pendingCount()) === 0, 'changes are still waiting');
        expect((await onServer('tasks', taskId))?.fields.title === 'Written offline', 'the server does not have the task');
        return `pushed ${result.pushed}`;
      }))
    )
      return;
    if (
      !(await step("Another device's change arrives", async () => {
        remoteId = live().createId('tasks');
        await writeOnServer([{ kind: 'put', collection: 'tasks', id: remoteId, fields: { title: 'From another device', done: false } }]);
        await syncNow();
        expect((await live().get('tasks', remoteId))?.title === 'From another device', 'the task never arrived');
      }))
    )
      return;
    if (
      !(await step('Concurrent edits to different fields both stay', async () => {
        await live().patch('tasks', taskId, { title: 'Renamed on this device' });
        await writeOnServer([{ kind: 'patch', collection: 'tasks', id: taskId, fields: { done: true } }]);
        await syncNow();
        const here = await live().get('tasks', taskId);
        const there = await onServer('tasks', taskId);
        expect(here?.title === 'Renamed on this device' && here?.done === true, `the device has ${JSON.stringify(here)}`);
        expect(there?.fields.title === 'Renamed on this device' && there?.fields.done === true, `the server has ${JSON.stringify(there?.fields)}`);
      }))
    )
      return;
    if (
      !(await step('An invalid write is refused and rolled back', async () => {
        const rejected: string[] = [];
        const off = live().on('rejected', (event) => rejected.push(`${event.code}: ${event.message}`));
        try {
          const bad = await live().put('tasks', { title: '   ', done: false });
          await syncNow();
          expect(rejected.length === 1 && rejected[0].startsWith('VALIDATION'), `rejections: ${JSON.stringify(rejected)}`);
          expect(!(await live().get('tasks', bad.id)), 'the refused task is still on the device');
          return rejected[0];
        } finally {
          off();
        }
      }))
    )
      return;
    if (
      !(await step('Concurrent edits to a note become a conflict', async () => {
        const note = await live().put('notes', { title: 'Shared note', body: 'First version' });
        noteId = note.id;
        await syncNow();
        await writeOnServer([{ kind: 'patch', collection: 'notes', id: noteId, fields: { body: 'Edited on another device' } }]);
        const conflicts: string[] = [];
        const off = live().on('conflict', (row) => conflicts.push(row.id));
        try {
          await live().patch('notes', noteId, { body: 'Edited on this device' });
          await syncNow();
          expect(conflicts.length === 1, `conflicts reported: ${conflicts.length}`);
          expect((await live().conflicts()).length === 1, 'the conflict is not stored');
          expect((await live().get('notes', noteId))?.body === 'Edited on another device', "the device does not show the server's version");
          await live().dismissConflict(conflicts[0]);
          expect((await live().conflicts()).length === 0, 'the conflict is still there after dismissing it');
        } finally {
          off();
        }
      }))
    )
      return;
    await step('A delete reaches the server', async () => {
      await live().remove('tasks', taskId);
      await syncNow();
      expect((await onServer('tasks', taskId))?.deleted === true, 'the server still has the task');
    });
  };

  try {
    await run();
  } finally {
    // Leave nothing behind on the device. The server keeps this run's user, which nobody else uses.
    if (engine) {
      const last = engine as SyncEngine;
      await last
        .wipe()
        .catch(() => undefined)
        .then(() => last.close());
    }
  }
  return { ok: steps.length > 0 && steps.every((s) => s.ok) && steps.length === 10, steps };
}
