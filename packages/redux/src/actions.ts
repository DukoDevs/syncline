// Matchers for the actions the binding sends. The action shapes are shared with the other bindings
// (@dukodevs/syncline/store). Every action is a plain, serializable object with `meta.syncline` set
// to the name of the binding that sent it.

import type { ChangedAction, ConflictAction, HydratedAction, RejectedAction, SettledAction } from '@dukodevs/syncline/store';

export type { AnyAction, ChangedAction, ConflictAction, HydratedAction, RejectedAction, SettledAction, StatusAction, WriteAction } from '@dukodevs/syncline/store';

/** True for actions of the binding called `name`, or of any binding, with a type ending in `/kind`. */
function is(action: unknown, kind: string, name?: string): boolean {
  const a = action as { type?: unknown; meta?: { syncline?: unknown } } | null;
  if (!a || !a.meta || typeof a.meta.syncline !== 'string') return false;
  return a.type === `${a.meta.syncline}/${kind}` && (name === undefined || a.meta.syncline === name);
}

/**
 * Matches changes to a collection (or to any), for `extraReducers` and listeners:
 * `builder.addMatcher(isSyncChange('todos'), (state, { payload }) => { ... })`.
 * `name` picks one binding if the store has several.
 */
export function isSyncChange(collection?: string, name?: string): (action: unknown) => action is ChangedAction {
  return (action): action is ChangedAction => is(action, 'changed', name) && (collection === undefined || (action as ChangedAction).payload.collection === collection);
}

/** Matches the server refusing a change. */
export function isSyncRejected(action: unknown): action is RejectedAction {
  return is(action, 'rejected');
}

/** Matches a conflict the app has to resolve (`manual` policy). */
export function isSyncConflict(action: unknown): action is ConflictAction {
  return is(action, 'conflict');
}

/** Matches a write that could not be stored on the device. It has been rolled back. */
export function isSyncWriteFailed(action: unknown): action is SettledAction {
  return is(action, 'settled') && (action as SettledAction).payload.error !== undefined;
}

/** Matches the end of the first load from storage. */
export function isSyncHydrated(action: unknown): action is HydratedAction {
  return is(action, 'hydrated');
}
