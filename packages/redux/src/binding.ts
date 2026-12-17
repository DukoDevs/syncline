// Connects a sync engine to a Redux store: a reducer, a middleware, action creators and selectors.
// Nothing here imports Redux at run time, so one build works with Redux 4 and 5 (ADR 0017). The
// state and how it changes are shared with the other bindings (@dukodevs/syncline/store, ADR 0027).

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
  type WriteAction,
} from '@dukodevs/syncline/store';
import type { Middleware } from 'redux';

export type { Changes, CollectionSelectors, CollectionTypes, NewRecord, TypedWrite } from '@dukodevs/syncline/store';

type Untyped = { [collection: string]: SyncRecord };
type Name<C> = keyof C & string;

export interface SyncReduxOptions<C> {
  /** Where the reducer is mounted, and the prefix of action types. Use two names for two engines in one store. Default `syncline`. */
  name?: string;
  /** Find this binding's state if it is not at `state[name]`. */
  selectState?: (rootState: any) => SynclineState;
  /** Show writes at once, and undo them if storing fails. false: show them once stored. Default true. */
  optimistic?: boolean;
  /** Order of `selectAll` by collection. Default: by id, which for UUIDv7 is creation order. */
  sortComparer?: { [K in Name<C>]?: (a: C[K], b: C[K]) => number };
  /** Collections your own slices hold. Their changes are dispatched (see `isSyncChange`), but this reducer does not store them. */
  ownSlices?: Name<C>[];
}

/** Added to the store's `dispatch`: writes answer with a promise. */
export interface SyncDispatch {
  <Result>(action: WriteAction<Result>): Promise<Result>;
}

export interface SyncRedux<C> {
  /** Mount at `state.syncline` (see `name`). Do not persist it: the engine's storage already does. */
  reducer: (state: SynclineState | undefined, action: AnyAction) => SynclineState;
  /** Add with `getDefaultMiddleware().prepend(sync.middleware)`. First in line, so TypeScript knows that writes return promises. */
  middleware: Middleware<SyncDispatch>;
  /**
   * Open the engine, load its records into the store and start syncing. Resolves once loaded.
   * `background: false` loads only, and leaves syncing to your calls of `engine.sync()`.
   */
  start(store: { dispatch: (action: any) => unknown; getState(): unknown }, options?: { background?: boolean }): Promise<void>;
  /** Stop syncing and stop updating the store. Writes fail until `start` is called again. */
  stop(): void;

  /** Dispatch these. The promise settles once the change is stored on the device; syncing it happens later. */
  actions: {
    /** Create or replace a record. Resolves with it, including its new ID. */
    put<K extends Name<C>>(collection: K, record: NewRecord<C[K]>): WriteAction<C[K]>;
    /** Set some fields. Rejects with NOT_FOUND if the record does not exist. */
    patch<K extends Name<C>>(collection: K, id: string, fields: Changes<C[K]>): WriteAction<C[K]>;
    /** Resolves false if there was nothing to delete. */
    remove(collection: Name<C>, id: string): WriteAction<boolean>;
    /** Several changes, stored together or not at all. Resolves with each record, or null for deletes. */
    batch(writes: TypedWrite<C>[]): WriteAction<(C[Name<C>] | null)[]>;
    /** Remove a conflict the app has dealt with. */
    dismissConflict(id: string): WriteAction<void>;
    /** Delete all local data, including unsynced changes. Use on logout. */
    wipe(): WriteAction<void>;
  };

  /** Selectors for one collection. The same object on every call. */
  selectors<K extends Name<C>>(collection: K): CollectionSelectors<C[K]>;
  /** The collection's `{ ids, entities }`, for RTK's `adapter.getSelectors(sync.selectCollection('todos'))`. */
  selectCollection<K extends Name<C>>(collection: K): (rootState: any) => EntityState<C[K]>;
  selectStatus(rootState: any): SyncStatus;
  selectHydrated(rootState: any): boolean;
  selectConflicts(rootState: any): ConflictRow[];

  readonly engine: SyncEngine;
}

export function createSyncRedux<C extends { [K in keyof C]: { id: string } } = Untyped>(engine: SyncEngine, options: SyncReduxOptions<C> = {}): SyncRedux<C> {
  const name = options.name ?? 'syncline';
  const connector = createSyncConnector(engine, {
    name,
    startCall: 'sync.start(store)',
    ...(options.selectState ? { selectState: options.selectState } : {}),
    ...(options.optimistic === undefined ? {} : { optimistic: options.optimistic }),
    ...(options.sortComparer ? { sortComparer: options.sortComparer as { [collection: string]: (a: any, b: any) => number } } : {}),
    ...(options.ownSlices ? { ownSlices: options.ownSlices } : {}),
  });
  const { action, afterOpen } = connector;

  // --- Middleware: turn write actions into engine calls -------------------------------------------

  let installed = false;

  const middleware: Middleware<SyncDispatch> = ({ dispatch }) => {
    installed = true;
    const send = dispatch as (a: unknown) => unknown;
    return (next) => (a) => {
      if (!a || !a.meta || a.meta.syncline !== name) return next(a);
      switch (a.type) {
        case `${name}/write`:
          return connector.write(next, send, a as WriteAction);
        case `${name}/dismissConflict`:
          next(a);
          return afterOpen(() => engine.dismissConflict(a.payload.id));
        case `${name}/wipe`:
          next(a);
          return afterOpen(() => engine.wipe());
        default:
          return next(a);
      }
    };
  };

  const writeAction = (single: boolean, writes: Write[]) => connector.writeAction(single, writes);

  const binding = {
    reducer: connector.reducer,
    middleware,
    start(store: { dispatch: (action: any) => unknown; getState(): unknown }, options?: { background?: boolean }) {
      const state = connector.selectState(store.getState()) as SynclineState | undefined;
      if (!state || !state.collections) throw new Error(`syncline: the reducer is not in the store. Add "${name}: sync.reducer" to configureStore, or pass selectState`);
      if (!installed) throw new Error('syncline: the middleware is not in the store. Add getDefaultMiddleware().prepend(sync.middleware) to configureStore');
      return connector.start(store.dispatch as (a: AnyAction) => unknown, () => store.getState(), options);
    },
    stop: connector.stop,
    actions: {
      put: (collection: string, record: object) => writeAction(true, [{ kind: 'put', collection, record: record as SyncRecord }]),
      patch: (collection: string, id: string, fields: object) => writeAction(true, [{ kind: 'patch', collection, id, fields: fields as SyncRecord }]),
      remove: (collection: string, id: string) => writeAction(true, [{ kind: 'delete', collection, id }]),
      batch: (writes: unknown) => writeAction(false, writes as Write[]),
      dismissConflict: (id: string) => action('dismissConflict', { id }),
      wipe: () => action('wipe', undefined),
    },
    selectors: connector.selectors,
    selectCollection: connector.selectCollection,
    selectStatus: (root: any) => connector.selectState(root).status,
    selectHydrated: (root: any) => connector.selectState(root).hydrated,
    selectConflicts: (root: any) => connector.selectState(root).conflicts,
    engine,
  };
  // The implementation works on untyped records; SyncRedux<C> adds the app's types.
  return binding as unknown as SyncRedux<C>;
}
