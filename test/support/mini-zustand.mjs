// The few lines of Zustand's vanilla store the binding relies on, so its tests run without Zustand
// installed. compat/zustand/ runs against the real thing.
export function createStore(createState) {
  let state;
  const listeners = new Set();
  const log = [];
  const setState = (partial, replace, action) => {
    const next = typeof partial === 'function' ? partial(state) : partial;
    if (Object.is(next, state)) return;
    const previous = state;
    state = (replace ?? (typeof next !== 'object' || next === null)) ? next : Object.assign({}, state, next);
    log.push(action);
    for (const listener of listeners) listener(state, previous);
  };
  const getState = () => state;
  const getInitialState = () => initialState;
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const api = { setState, getState, getInitialState, subscribe, log };
  const initialState = (state = createState(setState, getState, api));
  return api;
}
