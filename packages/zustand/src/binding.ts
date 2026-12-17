// Keeps synced records in a Zustand store you already have, under `syncline`. Nothing here imports
// Zustand: the binding only calls the store's getState and setState, so one build works with
// Zustand 4.5 and 5 and with its middleware. The state and how it changes are shared with the
// other bindings (@dukodevs/syncline/store, ADR 0027).

import type { ConflictRow, SyncEngine, SyncRecord, SyncStatus, Write } from '@dukodevs/syncline';
import {
  createSyncConnector,
  type AnyAction,
  type Changes,
  type CollectionSelectors,
  type EntityState,
  type NewRecord,
  type SynclineState,
  type TypedWrite,
} from '@dukodevs/syncline/store';

type Untyped = { [collection: string]: SyncRecord };
type Name<C> = keyof C & string;

/** What the binding needs from a Zustand store. A `create()` hook and a `createStore()` store both have it. */
export interface ZustandStore {
  getState(): unknown;
  setState(partial: any, replace?: any, action?: any): void;
}

/** The part of your store's state that the binding owns. */
export interface SyncSlice {
  syncline: SynclineState;
}

export interface SyncZustandOptions<C> {
  /** Show writes at once, and undo them if storing fails. false: show them once stored. Default true. */
  optimistic?: boolean;
  /** Order of `selectAll` by collection. Default: by id, which for UUIDv7 is creation order. */
  sortComparer?: { [K in Name<C>]?: (a: C[K], b: C[K]) => number };
}

export interface SyncZustand<C> {
  /**
   * Spread into your store's initial state: `create<AppState & SyncSlice>()((set) => ({ ...sync.slice, ... }))`.
   * With `persist`, leave it out of what is saved: the engine's storage already keeps it.
   */
  readonly slice: SyncSlice;
  /**
   * Open the engine, load its records into the store and start syncing. Resolves once loaded.
   * `background: false` loads only, and leaves syncing to your calls of `engine.sync()`.
   */
  start(store: ZustandStore, options?: { background?: boolean }): Promise<void>;
  /** Stop syncing and stop updating the store. Writes fail until `start` is called again. */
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

  /** Selectors for one collection, on your store's state: `useAppStore(sync.selectors('todos').selectAll)`. The same object on every call. */
  selectors<K extends Name<C>>(collection: K): CollectionSelectors<C[K], SyncSlice>;
  /** The collection's `{ ids, entities }`. */
  selectCollection<K extends Name<C>>(collection: K): (state: SyncSlice) => EntityState<C[K]>;
  selectStatus(state: SyncSlice): SyncStatus;
  /** True once the records on the device are loaded. */
  selectHydrated(state: SyncSlice): boolean;
  /** Conflicts waiting for the app (`manual` policy). */
  selectConflicts(state: SyncSlice): ConflictRow[];

  readonly engine: SyncEngine;
}

export function createSyncZustand<C extends { [K in keyof C]: { id: string } } = Untyped>(engine: SyncEngine, options: SyncZustandOptions<C> = {}): SyncZustand<C> {
  const connector = createSyncConnector(engine, {
    name: 'syncline',
    startCall: 'sync.start(store)',
    selectState: (state: SyncSlice) => state.syncline,
    ...(options.optimistic === undefined ? {} : { optimistic: options.optimistic }),
    ...(options.sortComparer ? { sortComparer: options.sortComparer as { [collection: string]: (a: any, b: any) => number } } : {}),
  });

  /** The store from the last start(). Kept after stop(), so writes still in flight can settle. */
  let target: ZustandStore | null = null;

  function send(action: AnyAction): void {
    if (!target) return;
    const before = (target.getState() as Partial<SyncSlice>).syncline;
    const after = connector.reducer(before, action);
    // Only real changes reach the store, so its subscribers run only when something changed.
    // The action type is for the devtools middleware; a plain store ignores it.
    if (after !== before) target.setState({ syncline: after }, false, action.type);
  }

  const write = (single: boolean, writes: Write[]) => connector.write(send, send, connector.writeAction(single, writes));

  const binding = {
    slice: { syncline: connector.initialState },
    start(store: ZustandStore, opts?: { background?: boolean }) {
      const state = store.getState() as Partial<SyncSlice> | undefined;
      if (!state || !state.syncline || !state.syncline.collections) throw new Error('syncline: the store has no "syncline" state. Spread sync.slice into its initial state');
      if (target && target !== store) throw new Error('syncline: this binding already belongs to another store. Create one binding per store');
      target = store;
      return connector.start(send, () => store.getState(), opts);
    },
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
    selectStatus: (state: SyncSlice) => state.syncline.status,
    selectHydrated: (state: SyncSlice) => state.syncline.hydrated,
    selectConflicts: (state: SyncSlice) => state.syncline.conflicts,
    engine,
  };
  // The implementation works on untyped records; SyncZustand<C> adds the app's types.
  return binding as unknown as SyncZustand<C>;
}
