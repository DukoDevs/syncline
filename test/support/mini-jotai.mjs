// The few lines of Jotai the binding relies on (atom, and a store with get, set, sub and onMount),
// so its tests run without Jotai installed. compat/jotai/ runs against the real thing.
let key = 0;

export function atom(read) {
  const a = { toString: () => `atom${++key}` };
  if (typeof read === 'function') a.read = read;
  else {
    a.init = read;
    a.read = (get) => get(a);
    a.write = (get, set, value) => set(a, typeof value === 'function' ? value(get(a)) : value);
  }
  return a;
}

export function createStore() {
  const values = new Map();
  const mounted = new Map();
  const listeners = new Map();
  const last = new Map();
  const primitive = (a) => 'init' in a;
  const get = (a) => (primitive(a) ? (values.has(a) ? values.get(a) : a.init) : a.read(get));
  const set = (a, value) => {
    values.set(a, value);
    for (const [watched, ls] of listeners) {
      const now = get(watched);
      if (Object.is(now, last.get(watched))) continue;
      last.set(watched, now);
      for (const l of ls) l();
    }
  };
  /** The primitive atoms an atom reads, which are mounted while it is subscribed. */
  const sources = (a) => {
    if (primitive(a)) return [a];
    const found = new Set();
    a.read((x) => (found.add(x), get(x)));
    return Array.from(found).flatMap(sources);
  };
  const sub = (a, listener) => {
    let ls = listeners.get(a);
    if (!ls) {
      listeners.set(a, (ls = new Set()));
      last.set(a, get(a));
    }
    ls.add(listener);
    const own = sources(a);
    for (const p of own) {
      const m = mounted.get(p) ?? { count: 0 };
      mounted.set(p, m);
      if (m.count++ === 0 && p.onMount) m.unmount = p.onMount((value) => set(p, value));
    }
    return () => {
      ls.delete(listener);
      if (!ls.size) listeners.delete(a);
      for (const p of own) {
        const m = mounted.get(p);
        if (--m.count === 0) {
          if (m.unmount) m.unmount();
          mounted.delete(p);
        }
      }
    };
  };
  return { get, set, sub, mountedCount: () => mounted.size };
}
