// The few Jotai types the binding names. Jotai is not installed in this repo (ADR 0015), so this
// stands in for it when we build. It is not published: apps get the real types from their own
// Jotai. compat/jotai/ checks the binding against real Jotai 2 and 3.
declare module 'jotai' {
  export type Getter = <Value>(atom: Atom<Value>) => Value;
  export interface Atom<Value> {
    toString: () => string;
    read: (get: Getter, options: any) => Value;
    debugLabel?: string;
  }
  export interface WritableAtom<Value, Args extends unknown[], Result> extends Atom<Value> {
    write: (get: Getter, set: any, ...args: Args) => Result;
    onMount?: <S extends (...args: Args) => Result>(setAtom: S) => (() => void) | void;
  }
  export type PrimitiveAtom<Value> = WritableAtom<Value, [Value | ((prev: Value) => Value)], void>;
  export function atom<Value>(read: (get: Getter, options: any) => Value): Atom<Value>;
  export function atom<Value>(initialValue: Value): PrimitiveAtom<Value> & { init: Value };
}
