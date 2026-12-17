// Synced records as Jotai atoms. The app passes Jotai's own `atom` function, so nothing here imports
// Jotai at run time and one build works with Jotai 2 and 3. The records live in one shared store
// (@dukodevs/syncline/store, ADR 0027); the atoms read from it, and update while a component, or a
// `store.sub`, uses them (ADR 0029).

import type { ConflictRow, SyncEngine, SyncStatus } from '@dukodevs/syncline';
import { createSyncStore, type Changes, type NewRecord, type SyncStore, type SynclineState, type TypedWrite } from '@dukodevs/syncline/store';
import type { Atom, atom as jotaiAtom } from 'jotai';

type Untyped = { [collection: string]: { id: string } };
type Name<C> = keyof C & string;

export interface SyncAtomsOptions<C> {
  /** Jotai's `atom`: `import { atom } from 'jotai'`. */
  atom: typeof jotaiAtom;
  /** Show writes at once, and undo them if storing fails. false: show them once stored. Default true. */
  optimistic?: boolean;
  /** Order of each collection's records by collection. Default: by id, which for UUIDv7 is creation order. */
  sortComparer?: { [K in Name<C>]?: (a: C[K], b: C[K]) => number };
}

export interface SyncAtoms<C> {
  /**
   * Open the engine, load its records and start syncing. Resolves once loaded.
   * `background: false` loads only, and leaves syncing to your calls of `engine.sync()`.
   */
  start(options?: { background?: boolean }): Promise<void>;
  /** Stop syncing and stop updating the atoms. Writes fail until `start` is called again. */
  stop(): void;

  /** Every record of a collection, in order: `useAtomValue(sync.collection('todos'))`. The same atom, and the same array until the records change. */
  collection<K extends Name<C>>(collection: K): Atom<C[K][]>;
  /** The collection's records by id. */
  entities<K extends Name<C>>(collection: K): Atom<{ [id: string]: C[K] }>;
  /** One record, or undefined. The same atom for the same id; each one asked for is kept, so for long lists read `entities` instead. */
  record<K extends Name<C>>(collection: K, id: string): Atom<C[K] | undefined>;
  readonly status: Atom<SyncStatus>;
  /** True once the records on the device are loaded. */
  readonly hydrated: Atom<boolean>;
  /** Conflicts waiting for the app (`manual` policy). */
  readonly conflicts: Atom<ConflictRow[]>;
  /** All of the state, for your own derived atoms. */
  readonly state: Atom<SynclineState>;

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

  /** The store the atoms read, for code outside React and outside Jotai. */
  readonly store: SyncStore<C>;
  readonly engine: SyncEngine;
}

export function createSyncAtoms<C extends { [K in keyof C]: { id: string } } = Untyped>(engine: SyncEngine, options: SyncAtomsOptions<C>): SyncAtoms<C> {
  const atom = options && options.atom;
  if (typeof atom !== 'function') throw new Error("syncline: pass Jotai's atom: createSyncAtoms(engine, { atom }), with import { atom } from 'jotai'");
  const store = createSyncStore<C>(engine, {
    ...(options.optimistic === undefined ? {} : { optimistic: options.optimistic }),
    ...(options.sortComparer ? { sortComparer: options.sortComparer } : {}),
  });

  // The state, as a Jotai atom. Each Jotai store holds its own copy, set from ours when the atom is
  // first used and on every change while it is used; Jotai calls onMount once per store.
  const base = atom(store.getState());
  base.debugLabel = 'syncline';
  base.onMount = (set) => {
    set(store.getState());
    return store.subscribe((state) => set(state));
  };
  const derived = <T>(label: string, read: (state: SynclineState) => T): Atom<T> => {
    const a = atom((get) => read(get(base)));
    a.debugLabel = `syncline/${label}`;
    return a;
  };

  const collections = new Map<string, { all: Atom<unknown[]>; entities: Atom<unknown>; records: Map<string, Atom<unknown>> }>();
  function atomsOf(collection: string) {
    let atoms = collections.get(collection);
    if (atoms) return atoms;
    const selectors = store.selectors(collection as Name<C>); // throws for a collection that is not held
    atoms = {
      all: derived(collection, selectors.selectAll),
      entities: derived(`${collection}/entities`, selectors.selectEntities),
      records: new Map(),
    };
    collections.set(collection, atoms);
    return atoms;
  }

  const binding = {
    start: store.start,
    stop: store.stop,
    collection: (collection: string) => atomsOf(collection).all,
    entities: (collection: string) => atomsOf(collection).entities,
    record(collection: string, id: string) {
      const { records } = atomsOf(collection);
      let a = records.get(id);
      if (!a) {
        const { selectById } = store.selectors(collection as Name<C>);
        records.set(id, (a = derived(`${collection}/${id}`, (state) => selectById(state, id))));
      }
      return a;
    },
    status: derived('status', store.selectStatus),
    hydrated: derived('hydrated', store.selectHydrated),
    conflicts: derived('conflicts', store.selectConflicts),
    state: derived('state', (state) => state),
    actions: store.actions,
    store,
    engine,
  };
  // The implementation works on untyped records; SyncAtoms<C> adds the app's types.
  return binding as unknown as SyncAtoms<C>;
}
