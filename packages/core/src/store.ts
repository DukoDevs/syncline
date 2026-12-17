// @dukodevs/syncline/store: the synced records in memory, kept up to date from the engine, for UI
// code and state libraries. `createSyncStore` is a small store of its own, in the shape Zustand's
// `useStore` and React's `useSyncExternalStore` expect. `createSyncConnector` is the part every
// binding shares (Redux, Zustand, Jotai): loading, writes shown at once, and selectors.
// Nothing here imports a state library (ADR 0027).

import type { ChangeEvent, SyncEngine, SyncStatus, Write } from './engine.js';
import { isSyncError } from './errors.js';
import { createReducer, type AnyAction, type Compare, type EntityState, type SynclineState, type WriteAction } from './mirror.js';
import type { ConflictRow } from './storage.js';
import type { SyncRecord } from './types.js';

export { setRecords } from './mirror.js';
export type {
  AnyAction,
  ChangedAction,
  Compare,
  ConflictAction,
  EntityState,
  HydratedAction,
  RejectedAction,
  SettledAction,
  StatusAction,
  SynclineState,
  WriteAction,
} from './mirror.js';

// --- Record types ---------------------------------------------------------------------------------

/** Your record types by collection: `createSyncStore<{ todos: Todo }>(engine)`. */
export type CollectionTypes = { [collection: string]: { id: string } };
type Untyped = { [collection: string]: SyncRecord };
type Name<C> = keyof C & string;
/** A new record: the same fields, but the ID is optional. */
export type NewRecord<T> = Omit<T, 'id'> & { id?: string };
/** What a patch may set: any field except the ID. */
export type Changes<T> = Partial<Omit<T, 'id'>>;

export type TypedWrite<C> = {
  [K in Name<C>]:
    | { kind: 'put'; collection: K; record: NewRecord<C[K]> }
    | { kind: 'patch'; collection: K; id: string; fields: Changes<C[K]> }
    | { kind: 'delete'; collection: K; id: string };
}[Name<C>];

/** Selectors for one collection. `S` is what they read: the store's state, or a root state that holds it. */
export interface CollectionSelectors<T, S = any> {
  selectIds(state: S): string[];
  selectEntities(state: S): { [id: string]: T };
  /** Every record, in order. Returns the same array until something changes. */
  selectAll(state: S): T[];
  selectTotal(state: S): number;
  selectById(state: S, id: string): T | undefined;
}

// --- The connector: what every binding shares -----------------------------------------------------

export interface SyncConnectorOptions {
  /** The prefix of action types, and where a root state holds this state. Default `syncline`. */
  name?: string;
  /** Find this state in the root state. Default `root[name]`. */
  selectState?: (root: any) => SynclineState;
  /** Show writes at once, and undo them if storing fails. false: show them once stored. Default true. */
  optimistic?: boolean;
  /** Order of `selectAll` by collection. Default: by id, which for UUIDv7 is creation order. */
  sortComparer?: { [collection: string]: ((a: any, b: any) => number) | undefined };
  /** Collections whose changes are sent as actions, but that this state does not hold. */
  ownSlices?: string[];
  /** What the app calls to start, for the error when it writes too early. Default `sync.start()`. */
  startCall?: string;
}

/** The parts of a binding that do not depend on its state library. For authors of bindings. */
export interface SyncConnector {
  readonly engine: SyncEngine;
  readonly name: string;
  readonly initialState: SynclineState;
  readonly reducer: (state: SynclineState | undefined, action: AnyAction) => SynclineState;
  action(kind: string, payload: unknown, meta?: object): AnyAction;
  writeAction(single: boolean, writes: Write[]): WriteAction;
  /**
   * Give new records their IDs, show the write with `next`, store it, then `send` how it went.
   * Resolves or rejects like the engine call.
   */
  write(next: (action: WriteAction) => unknown, send: (action: AnyAction) => unknown, action: WriteAction): Promise<unknown>;
  /** Run `fn` once the engine is open. Rejects if `start` has not been called. */
  afterOpen<T>(fn: () => Promise<T>): Promise<T>;
  /** Open the engine and `send` its records and events from now on. See `SyncStore.start`. */
  start(send: (action: AnyAction) => unknown, getState: () => unknown, options?: { background?: boolean }): Promise<void>;
  stop(): void;
  selectors(collection: string): CollectionSelectors<SyncRecord>;
  selectCollection(collection: string): (root: any) => EntityState;
  selectState(root: any): SynclineState;
}

export function createSyncConnector(engine: SyncEngine, options: SyncConnectorOptions = {}): SyncConnector {
  const name = options.name ?? 'syncline';
  const optimistic = options.optimistic !== false;
  const selectState = options.selectState ?? ((root: any) => root[name] as SynclineState);
  const startCall = options.startCall ?? 'sync.start()';
  const own = new Set<string>(options.ownSlices ?? []);
  for (const c of own) if (!engine.collections[c]) throw new Error(`syncline: ownSlices names an unknown collection "${c}"`);
  const mirrored = Object.keys(engine.collections).filter((c) => !own.has(c) && (engine.collections[c] as { mirror?: boolean }).mirror !== false);
  /** Collections whose changes are sent. */
  const followed = new Set<string>(mirrored.concat(Array.from(own)));

  const collections: SynclineState['collections'] = {};
  for (const c of mirrored) collections[c] = { ids: [], entities: {} };
  const initialState: SynclineState = { hydrated: false, status: engine.status(), conflicts: [], collections, open: [], base: {} };
  const reducer = createReducer(name, initialState, (options.sortComparer ?? {}) as { [collection: string]: Compare });

  const action = (kind: string, payload: unknown, meta: object = {}): AnyAction => ({ type: `${name}/${kind}`, payload, meta: { syncline: name, ...meta } });

  // --- Writes -------------------------------------------------------------------------------------

  let lastRequest = 0;
  /** Settles when the engine is open. null: start() has not been called. */
  let opened: Promise<void> | null = null;

  async function afterOpen<T>(fn: () => Promise<T>): Promise<T> {
    if (!opened) throw new Error(`syncline: call ${startCall} before writing`);
    await opened;
    return fn();
  }

  function perform(single: boolean, writes: Write[]): Promise<unknown> {
    const w = writes[0] as Write;
    if (!single) return engine.batch(writes);
    if (w.kind === 'put') return engine.put(w.collection, w.record);
    return w.kind === 'patch' ? engine.patch(w.collection, w.id, w.fields) : engine.remove(w.collection, w.id);
  }

  async function write(next: (a: WriteAction) => unknown, send: (a: AnyAction) => unknown, { type, payload, meta }: WriteAction): Promise<unknown> {
    // IDs are chosen here, so the state can show a new record before it is stored.
    const writes = payload.writes.map((w): Write => (w.kind === 'put' && w.record.id === undefined ? { ...w, record: { ...w.record, id: engine.createId(w.collection) } } : w));
    const requestId = `${++lastRequest}`;
    next({ type, payload: { writes }, meta: { ...meta, requestId, optimistic } });
    try {
      const result = await afterOpen(() => perform(meta.single, writes));
      send(action('settled', { requestId }));
      return result;
    } catch (err) {
      send(action('settled', { requestId, error: { code: isSyncError(err) ? err.code : 'ERROR', message: err instanceof Error ? err.message : String(err) } }));
      throw err;
    }
  }

  // --- Loading, and engine events -----------------------------------------------------------------

  let unsubscribe: (() => void)[] = [];
  let starting: Promise<void> | null = null;

  async function load(getState: () => unknown, send: (a: AnyAction) => unknown) {
    // Records that change while we read them: the event is newer than the page, so it wins.
    const newer = new Map<string, Set<string>>();
    const follow = (e: ChangeEvent) => {
      if (!followed.has(e.collection)) return;
      const ids = newer.get(e.collection);
      if (ids) {
        for (const r of e.upserted) ids.add(r.id);
        for (const id of e.removed) ids.add(id);
      }
      send(action('changed', { collection: e.collection, upserted: e.upserted, removed: e.removed }, { source: e.source }));
    };
    unsubscribe = [
      engine.on('changed', follow),
      engine.on('status', (status) => send(action('status', status))),
      engine.on('conflict', (row) => send(action('conflict', row))),
      engine.on('resolved', (ids) => send(action('resolved', { ids }))),
      engine.on('rejected', ({ op, code, message }) =>
        send(action('rejected', { collection: op.collection, recordId: op.recordId, kind: op.kind, ...(op.fields ? { fields: op.fields } : {}), code, message })),
      ),
    ];
    const listening = unsubscribe;
    for (const collection of followed) {
      const ids = new Set<string>();
      newer.set(collection, ids);
      const records: SyncRecord[] = [];
      for (let after: string | undefined; ; ) {
        const page = await engine.list(collection, { limit: 1000, ...(after === undefined ? {} : { after }) });
        for (const r of page) records.push(r);
        if (page.length < 1000) break;
        after = (page[page.length - 1] as SyncRecord).id;
      }
      if (unsubscribe !== listening) return; // stopped meanwhile
      const upserted = records.filter((r) => !ids.has(r.id));
      newer.delete(collection);
      // Left over from before a stop(): records that are gone from storage now.
      const stored = new Set(records.map((r) => r.id));
      const held = collections[collection] ? selectCollection(collection)(getState()).ids : [];
      const removed = held.filter((id) => !stored.has(id) && !ids.has(id));
      if (upserted.length || removed.length) send(action('changed', { collection, upserted, removed }, { source: 'storage' }));
    }
    const conflicts = await engine.conflicts();
    if (unsubscribe !== listening) return;
    send(action('status', engine.status()));
    send(action('hydrated', { conflicts }));
  }

  function stop() {
    for (const off of unsubscribe) off();
    unsubscribe = [];
    starting = opened = null;
    engine.stop();
  }

  function start(send: (a: AnyAction) => unknown, getState: () => unknown, { background = true }: { background?: boolean } = {}): Promise<void> {
    if (starting) return starting;
    const open = (opened = engine.open());
    const run = open.then(async () => {
      if (starting !== run) return; // stopped meanwhile
      const loading = load(getState, send);
      if (background) engine.start();
      await loading;
    });
    starting = run;
    run.catch(() => {
      if (starting === run) stop(); // so start() can be tried again
    });
    return run;
  }

  // --- Selectors ----------------------------------------------------------------------------------

  const cache = new Map<string, CollectionSelectors<SyncRecord>>();
  const arrays = new WeakMap<EntityState, SyncRecord[]>();

  function selectCollection(collection: string): (root: any) => EntityState {
    if (!collections[collection]) throw new Error(`syncline: "${collection}" is not in the store (unknown, mirror: false, or in ownSlices)`);
    return (root) => selectState(root).collections[collection] as EntityState;
  }

  function selectors(collection: string): CollectionSelectors<SyncRecord> {
    let s = cache.get(collection);
    if (s) return s;
    const select = selectCollection(collection);
    s = {
      selectIds: (root) => select(root).ids,
      selectEntities: (root) => select(root).entities,
      selectAll(root) {
        const state = select(root);
        let all = arrays.get(state);
        if (!all) arrays.set(state, (all = state.ids.map((id) => state.entities[id] as SyncRecord)));
        return all;
      },
      selectTotal: (root) => select(root).ids.length,
      selectById(root, id) {
        const { entities } = select(root);
        return Object.prototype.hasOwnProperty.call(entities, id) ? entities[id] : undefined;
      },
    };
    cache.set(collection, s);
    return s;
  }

  return {
    engine,
    name,
    initialState,
    reducer,
    action,
    writeAction: (single, writes) => action('write', { writes }, { kind: 'write', single }) as WriteAction,
    write,
    afterOpen,
    start,
    stop,
    selectors,
    selectCollection,
    selectState,
  };
}

// --- The store ------------------------------------------------------------------------------------

export interface SyncStoreOptions<C> {
  /** Show writes at once, and undo them if storing fails. false: show them once stored. Default true. */
  optimistic?: boolean;
  /** Order of `selectAll` by collection. Default: by id, which for UUIDv7 is creation order. */
  sortComparer?: { [K in Name<C>]?: (a: C[K], b: C[K]) => number };
}

export interface SyncStore<C> {
  /** The current state. A new object after every change, and the same one until then. */
  getState(): SynclineState;
  /** The state before anything was loaded. */
  getInitialState(): SynclineState;
  /** Called after every change, with the new state and the one before. Returns a function that unsubscribes. */
  subscribe(listener: (state: SynclineState, previous: SynclineState) => void): () => void;
  /**
   * Open the engine, load its records and start syncing. Resolves once loaded.
   * `background: false` loads only, and leaves syncing to your calls of `engine.sync()`.
   */
  start(options?: { background?: boolean }): Promise<void>;
  /** Stop syncing and stop updating the state. Writes fail until `start` is called again. */
  stop(): void;

  /** Each change shows at once and resolves once it is stored on the device; syncing it happens later. */
  actions: {
    /** Create or replace a record. Resolves with it, including its new ID. */
    put<K extends Name<C>>(collection: K, record: NewRecord<C[K]>): Promise<C[K]>;
    /** Set some fields. Rejects with NOT_FOUND if the record does not exist. */
    patch<K extends Name<C>>(collection: K, id: string, fields: Changes<C[K]>): Promise<C[K]>;
    /** Resolves false if there was nothing to delete. */
    remove(collection: Name<C>, id: string): Promise<boolean>;
    /** Several changes, stored together or not at all. Resolves with each record, or null for deletes. */
    batch(writes: TypedWrite<C>[]): Promise<(C[Name<C>] | null)[]>;
    /** Remove a conflict the app has dealt with. */
    dismissConflict(id: string): Promise<void>;
    /** Delete all local data, including unsynced changes. Use on logout. */
    wipe(): Promise<void>;
  };

  /** Selectors for one collection, on this store's state. The same object on every call. */
  selectors<K extends Name<C>>(collection: K): CollectionSelectors<C[K], SynclineState>;
  /** The collection's `{ ids, entities }`. */
  selectCollection<K extends Name<C>>(collection: K): (state: SynclineState) => EntityState<C[K]>;
  selectStatus(state: SynclineState): SyncStatus;
  /** True once the records on the device are loaded. */
  selectHydrated(state: SynclineState): boolean;
  /** Conflicts waiting for the app (`manual` policy). */
  selectConflicts(state: SynclineState): ConflictRow[];

  readonly engine: SyncEngine;
}

/**
 * The synced records in memory, for UI code: `useSyncExternalStore(sync.subscribe, sync.getState)`
 * in React, or Zustand's `useStore(sync, selector)`. Collections with `mirror: false` are left out.
 */
export function createSyncStore<C extends { [K in keyof C]: { id: string } } = Untyped>(engine: SyncEngine, options: SyncStoreOptions<C> = {}): SyncStore<C> {
  const connector = createSyncConnector(engine, {
    selectState: (state: SynclineState) => state,
    ...(options.optimistic === undefined ? {} : { optimistic: options.optimistic }),
    ...(options.sortComparer ? { sortComparer: options.sortComparer as NonNullable<SyncConnectorOptions['sortComparer']> } : {}),
  });
  const initial = connector.initialState;
  let state = initial;
  const listeners = new Set<(state: SynclineState, previous: SynclineState) => void>();

  function send(action: AnyAction): void {
    const previous = state;
    state = connector.reducer(state, action);
    if (state !== previous) for (const listener of Array.from(listeners)) listener(state, previous);
  }

  const write = (single: boolean, writes: Write[]) => connector.write(send, send, connector.writeAction(single, writes));

  const store = {
    getState: () => state,
    getInitialState: () => initial,
    subscribe(listener: (state: SynclineState, previous: SynclineState) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: (opts?: { background?: boolean }) => connector.start(send, () => state, opts),
    stop: connector.stop,
    actions: {
      put: (collection: string, record: object) => write(true, [{ kind: 'put', collection, record: record as SyncRecord }]),
      patch: (collection: string, id: string, fields: object) => write(true, [{ kind: 'patch', collection, id, fields: fields as SyncRecord }]),
      remove: (collection: string, id: string) => write(true, [{ kind: 'delete', collection, id }]),
      batch: (writes: unknown) => write(false, writes as Write[]),
      dismissConflict: (id: string) => connector.afterOpen(() => engine.dismissConflict(id)),
      wipe: () => connector.afterOpen(() => engine.wipe()),
    },
    selectors: connector.selectors,
    selectCollection: connector.selectCollection,
    selectStatus: (s: SynclineState) => s.status,
    selectHydrated: (s: SynclineState) => s.hydrated,
    selectConflicts: (s: SynclineState) => s.conflicts,
    engine,
  };
  // The implementation works on untyped records; SyncStore<C> adds the app's types.
  return store as unknown as SyncStore<C>;
}
