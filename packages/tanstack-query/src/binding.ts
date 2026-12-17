// Synced data through TanStack Query. Queries read the records on the device, and the binding keeps
// the cached ones up to date from the engine's events, so nothing is fetched twice and nothing waits
// for the network. Nothing here imports TanStack Query: the options are plain objects, and the
// QueryClient is only called, so one build works with every adapter (React, Vue, Solid, Svelte,
// Angular) of TanStack Query 5 (ADR 0030).

import { jsonEqual, type ChangeEvent, type ConflictRow, type SyncEngine, type SyncRecord, type SyncStatus, type Write } from '@dukodevs/syncline';
import type { Changes, NewRecord, TypedWrite } from '@dukodevs/syncline/store';

type Untyped = { [collection: string]: { id: string } };
type Name<C> = keyof C & string;
type Key = readonly unknown[];

/** What the binding needs from TanStack Query's QueryClient. */
export interface QueryClientLike {
  setQueryData(queryKey: any, updater: (old: any) => any): unknown;
  invalidateQueries(filters: { queryKey: any; exact?: boolean }): Promise<void>;
  getQueryCache(): { findAll(filters: { queryKey: any; exact?: boolean }): { queryKey: Key; state: { data: unknown; fetchStatus: string } }[] };
}

/** What the binding needs from TanStack Query's onlineManager. */
export interface OnlineManagerLike {
  isOnline(): boolean;
  subscribe(listener: (online: boolean) => void): () => void;
}

export interface SyncQueryOptions<C> {
  /** The first part of every query key. Use another for a second engine. Default `syncline`. */
  prefix?: string;
  /** Order of `list` by collection. Default: by id, which for UUIDv7 is creation order. */
  sortComparer?: { [K in Name<C>]?: (a: C[K], b: C[K]) => number };
  /** Tell the engine what TanStack Query's `onlineManager` knows, so the app has one source for being online. */
  onlineManager?: OnlineManagerLike;
}

/** Shared by every query: read from the device, never stale, and never paused for being offline. */
interface LocalRead {
  /** The data changes only through the binding, so it is never stale. */
  staleTime: number;
  /** The data is on the device: TanStack Query must not wait for a network. */
  networkMode: 'always';
  /** A failed read of local storage is not fixed by trying again. */
  retry: false;
}

export type ListQuery<T, K extends string = string> = LocalRead & { queryKey: readonly [string, 'records', K]; queryFn: () => Promise<T[]> };
export type RecordQuery<T, K extends string = string> = LocalRead & { queryKey: readonly [string, 'record', K, string]; queryFn: () => Promise<T | null> };
export type PagesQuery<T, K extends string = string> = LocalRead & {
  queryKey: readonly [string, 'pages', K, number];
  queryFn: (context: { pageParam: string | null }) => Promise<T[]>;
  initialPageParam: string | null;
  getNextPageParam: (lastPage: T[]) => string | null;
};
export type ValueQuery<T, P extends string> = LocalRead & { queryKey: readonly [string, P]; queryFn: () => Promise<T> };
export interface Mutation<Variables, Result> {
  mutationKey: Key;
  mutationFn: (variables: Variables) => Promise<Result>;
  /** The change is stored on the device: TanStack Query must not wait for a network. */
  networkMode: 'always';
}

export interface SyncQuery<C> {
  /** Open the engine, start following its changes, and start syncing. `background: false` leaves syncing to your calls of `engine.sync()`. */
  start(options?: { background?: boolean }): Promise<void>;
  /** Stop syncing and stop updating the cache. */
  stop(): void;

  /** Every record of a collection, in order: `useQuery(sync.list('todos'))`. */
  list<K extends Name<C>>(collection: K): ListQuery<C[K], K>;
  /** One record, or null. */
  record<K extends Name<C>>(collection: K, id: string): RecordQuery<C[K], K>;
  /** A collection in pages, for `useInfiniteQuery`. Works with `mirror: false` collections of any size. */
  pages<K extends Name<C>>(collection: K, pageSize?: number): PagesQuery<C[K], K>;
  status(): ValueQuery<SyncStatus, 'status'>;
  /** Conflicts waiting for the app (`manual` policy). */
  conflicts(): ValueQuery<ConflictRow[], 'conflicts'>;
  /** The key every query of this binding starts with: `[prefix]`. */
  readonly queryKey: readonly [string];

  /** For `useMutation`. Each resolves once the change is stored on the device; syncing it happens later. */
  mutations: {
    put<K extends Name<C>>(collection: K): Mutation<NewRecord<C[K]>, C[K]>;
    patch<K extends Name<C>>(collection: K): Mutation<{ id: string; fields: Changes<C[K]> }, C[K]>;
    remove(collection: Name<C>): Mutation<string, boolean>;
    batch(): Mutation<TypedWrite<C>[], (C[Name<C>] | null)[]>;
  };
  /** The same changes as plain promises, for code outside components. */
  actions: {
    put<K extends Name<C>>(collection: K, record: NewRecord<C[K]>): Promise<C[K]>;
    patch<K extends Name<C>>(collection: K, id: string, fields: Changes<C[K]>): Promise<C[K]>;
    remove(collection: Name<C>, id: string): Promise<boolean>;
    batch(writes: TypedWrite<C>[]): Promise<(C[Name<C>] | null)[]>;
    dismissConflict(id: string): Promise<void>;
    /** Delete all local data, including unsynced changes, and clear this binding's queries. Use on logout. */
    wipe(): Promise<void>;
  };

  readonly engine: SyncEngine;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function createSyncQuery<C extends { [K in keyof C]: { id: string } } = Untyped>(engine: SyncEngine, client: QueryClientLike, options: SyncQueryOptions<C> = {}): SyncQuery<C> {
  if (!client || typeof client.getQueryCache !== 'function') throw new Error('syncline: pass your QueryClient: createSyncQuery(engine, queryClient)');
  const prefix = options.prefix ?? 'syncline';
  const compare = (options.sortComparer ?? {}) as { [collection: string]: ((a: SyncRecord, b: SyncRecord) => number) | undefined };
  const order = (collection: string) => {
    const own = compare[collection];
    return own ? (a: SyncRecord, b: SyncRecord) => own(a, b) || byId(a, b) : byId;
  };
  const known = (collection: string) => {
    if (!Object.prototype.hasOwnProperty.call(engine.collections, collection)) throw new Error(`syncline: unknown collection "${collection}"`);
  };

  // --- Reads ---------------------------------------------------------------------------------------

  /** Settles when the engine is open. null: start() has not been called. */
  let opened: Promise<void> | null = null;
  async function afterOpen<T>(fn: () => Promise<T>): Promise<T> {
    if (!opened) throw new Error('syncline: call sync.start() before reading or writing');
    await opened;
    return fn();
  }
  const local = { staleTime: Infinity, networkMode: 'always' as const, retry: false as const };

  function list(collection: string): ListQuery<SyncRecord> {
    known(collection);
    return { queryKey: [prefix, 'records', collection], queryFn: () => afterOpen(async () => (await engine.getAll(collection)).sort(order(collection))), ...local };
  }
  function record(collection: string, id: string): RecordQuery<SyncRecord> {
    known(collection);
    return { queryKey: [prefix, 'record', collection, id], queryFn: () => afterOpen(() => engine.get(collection, id)), ...local };
  }
  function pages(collection: string, pageSize = 100): PagesQuery<SyncRecord> {
    known(collection);
    if (!(Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= 1000)) throw new Error('syncline: pageSize must be an integer from 1 to 1000');
    return {
      queryKey: [prefix, 'pages', collection, pageSize],
      queryFn: ({ pageParam }) => afterOpen(() => engine.list(collection, { limit: pageSize, ...(pageParam === null ? {} : { after: pageParam }) })),
      initialPageParam: null,
      getNextPageParam: (last) => (last.length < pageSize ? null : (last[last.length - 1] as SyncRecord).id),
      ...local,
    };
  }
  const status = (): ValueQuery<SyncStatus, 'status'> => ({ queryKey: [prefix, 'status'], queryFn: () => afterOpen(async () => engine.status()), ...local });
  const conflicts = (): ValueQuery<ConflictRow[], 'conflicts'> => ({ queryKey: [prefix, 'conflicts'], queryFn: () => afterOpen(() => engine.conflicts()), ...local });

  // --- Keeping the cache up to date ----------------------------------------------------------------

  const cache = client.getQueryCache();
  /**
   * Update a cached query in place. A query that is loading is read again instead: its read may
   * have started before this change, and would overwrite it.
   */
  function update(query: { queryKey: Key; state: { data: unknown; fetchStatus: string } }, apply: (data: any) => unknown) {
    if (query.state.fetchStatus === 'fetching' || query.state.data === undefined) void client.invalidateQueries({ queryKey: query.queryKey, exact: true });
    else client.setQueryData(query.queryKey, (old: unknown) => (old === undefined ? undefined : apply(old)));
  }

  function changed({ collection, upserted, removed }: ChangeEvent) {
    const next = new Map<string, SyncRecord | null>();
    for (const id of removed) next.set(id, null);
    for (const r of upserted) next.set(r.id, r);

    for (const query of cache.findAll({ queryKey: [prefix, 'records', collection], exact: true })) {
      update(query, (old: SyncRecord[]) => {
        const all = new Map(old.map((r) => [r.id, r]));
        let dirty = false;
        for (const [id, r] of next) {
          const had = all.get(id);
          if (r === null ? had === undefined : had !== undefined && jsonEqual(had, r)) continue;
          dirty = true;
          if (r === null) all.delete(id);
          else all.set(id, r);
        }
        return dirty ? Array.from(all.values()).sort(order(collection)) : old;
      });
    }
    for (const query of cache.findAll({ queryKey: [prefix, 'record', collection] })) {
      const id = query.queryKey[3] as string;
      if (next.has(id)) update(query, (old: SyncRecord | null) => (jsonEqual(old, next.get(id)) ? old : next.get(id)));
    }
    // Pages are read again: a change can move every page after it.
    if (cache.findAll({ queryKey: [prefix, 'pages', collection] }).length) void client.invalidateQueries({ queryKey: [prefix, 'pages', collection] });
  }

  let unsubscribe: (() => void)[] = [];
  let starting: Promise<void> | null = null;

  function stop() {
    for (const off of unsubscribe) off();
    unsubscribe = [];
    starting = null;
    engine.stop();
  }

  function start({ background = true }: { background?: boolean } = {}): Promise<void> {
    if (starting) return starting;
    const open = (opened = engine.open());
    const run = open.then(() => {
      if (starting !== run) return; // stopped meanwhile
      unsubscribe = [
        engine.on('changed', changed),
        engine.on('status', (s) => {
          for (const query of cache.findAll({ queryKey: [prefix, 'status'], exact: true })) update(query, (old) => (jsonEqual(old, s) ? old : s));
        }),
        engine.on('conflict', () => void client.invalidateQueries({ queryKey: [prefix, 'conflicts'], exact: true })),
        engine.on('resolved', () => void client.invalidateQueries({ queryKey: [prefix, 'conflicts'], exact: true })),
      ];
      const online = options.onlineManager;
      if (online) {
        engine.setOnline(online.isOnline());
        unsubscribe.push(online.subscribe((isOnline) => engine.setOnline(isOnline)));
      }
      if (background) engine.start();
      // Queries that ran before the engine was open, or while stopped, read again.
      void client.invalidateQueries({ queryKey: [prefix] });
    });
    starting = run;
    run.catch(() => {
      if (starting === run) {
        stop();
        opened = null; // so start() can be tried again
      }
    });
    return run;
  }

  // --- Writes --------------------------------------------------------------------------------------

  const put = (collection: string, r: object) => afterOpen(() => engine.put(collection, r as SyncRecord));
  const patch = (collection: string, id: string, fields: object) => afterOpen(() => engine.patch(collection, id, fields as SyncRecord));
  const remove = (collection: string, id: string) => afterOpen(() => engine.remove(collection, id));
  const batch = (writes: unknown) => afterOpen(() => engine.batch(writes as Write[]));
  const mutation = <V, R>(kind: string, collection: string | null, mutationFn: (v: V) => Promise<R>): Mutation<V, R> => ({
    mutationKey: collection === null ? [prefix, kind] : [prefix, kind, collection],
    mutationFn,
    networkMode: 'always',
  });

  const binding = {
    start,
    stop,
    list,
    record,
    pages,
    status,
    conflicts,
    queryKey: [prefix] as const,
    mutations: {
      put: (collection: string) => mutation('put', collection, (r: object) => put(collection, r)),
      patch: (collection: string) => mutation('patch', collection, ({ id, fields }: { id: string; fields: object }) => patch(collection, id, fields)),
      remove: (collection: string) => mutation('remove', collection, (id: string) => remove(collection, id)),
      batch: () => mutation('batch', null, batch),
    },
    actions: {
      put,
      patch,
      remove,
      batch,
      dismissConflict: (id: string) => afterOpen(() => engine.dismissConflict(id)),
      wipe: () =>
        afterOpen(async () => {
          await engine.wipe();
          await client.invalidateQueries({ queryKey: [prefix] });
        }),
    },
    engine,
  };
  // The implementation works on untyped records; SyncQuery<C> adds the app's types.
  return binding as unknown as SyncQuery<C>;
}
