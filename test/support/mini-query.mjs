// The few parts of TanStack Query's QueryClient the binding relies on, so its tests run without
// TanStack Query installed. compat/tanstack-query/ runs against the real thing.
export function createQueryClient() {
  const queries = new Map();
  const hash = (key) => JSON.stringify(key);
  const matches = (query, { queryKey, exact }) =>
    exact ? hash(query.queryKey) === hash(queryKey) : queryKey.every((part, i) => hash(part) === hash(query.queryKey[i]));
  const log = { invalidated: [], fetches: 0 };

  function entry(options) {
    let query = queries.get(hash(options.queryKey));
    if (!query) queries.set(hash(options.queryKey), (query = { queryKey: options.queryKey, options, state: { data: undefined, fetchStatus: 'idle', error: null } }));
    else query.options = options;
    return query;
  }
  async function fetch(query) {
    const run = (query.run = {});
    query.state.fetchStatus = 'fetching';
    try {
      const data = await query.options.queryFn({ queryKey: query.queryKey, pageParam: query.options.initialPageParam });
      if (query.run === run) query.state.data = data;
    } catch (err) {
      if (query.run === run) query.state.error = err;
    } finally {
      if (query.run === run) query.state.fetchStatus = 'idle';
    }
  }

  return {
    log,
    queries,
    async fetchQuery(options) {
      const query = entry(options);
      log.fetches++;
      await fetch(query);
      if (query.state.error) throw query.state.error;
      return query.state.data;
    },
    getQueryData: (queryKey) => queries.get(hash(queryKey))?.state.data,
    setQueryData(queryKey, updater) {
      const query = queries.get(hash(queryKey)) ?? entry({ queryKey });
      const next = typeof updater === 'function' ? updater(query.state.data) : updater;
      if (next !== undefined) query.state.data = next;
      return query.state.data;
    },
    async invalidateQueries(filters) {
      log.invalidated.push(filters);
      const found = Array.from(queries.values()).filter((q) => matches(q, filters) && q.options.queryFn);
      await Promise.all(found.map((q) => (log.fetches++, fetch(q))));
    },
    getQueryCache: () => ({ findAll: (filters) => Array.from(queries.values()).filter((q) => matches(q, filters)) }),
  };
}
