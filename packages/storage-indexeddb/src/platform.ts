// The browser APIs this package uses, declared here because the build has no DOM types. Everything
// is looked up when it is needed, so the package can be imported on a server.

export interface IdbRequest<T = unknown> {
  result: T;
  error: Error | null;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
}
export interface IdbOpenRequest extends IdbRequest<IdbDatabase> {
  onupgradeneeded: ((event: { oldVersion: number }) => void) | null;
}
export interface IdbSource {
  get(key: unknown): IdbRequest;
  getAll(query?: unknown, count?: number): IdbRequest<unknown[]>;
  getAllKeys(query?: unknown, count?: number): IdbRequest<unknown[]>;
  count(query?: unknown): IdbRequest<number>;
}
export interface IdbStore extends IdbSource {
  put(value: unknown, key?: unknown): IdbRequest;
  delete(key: unknown): IdbRequest;
  clear(): IdbRequest;
  index(name: string): IdbSource;
  createIndex(name: string, keyPath: string | string[]): unknown;
}
export interface IdbTransaction {
  error: Error | null;
  oncomplete: (() => void) | null;
  onabort: (() => void) | null;
  objectStore(name: string): IdbStore;
  abort(): void;
  commit?(): void;
}
export interface IdbDatabase {
  onclose: (() => void) | null;
  onversionchange: (() => void) | null;
  createObjectStore(name: string, options?: { keyPath: string }): IdbStore;
  transaction(stores: readonly string[], mode: 'readwrite', options?: { durability: 'strict' }): IdbTransaction;
  close(): void;
}
interface Channel {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}
interface StorageEventLike {
  key: string | null;
  newValue: string | null;
}

export interface Platform {
  indexedDB?: { open(name: string, version: number): IdbOpenRequest };
  IDBKeyRange?: { bound(lower: unknown, upper: unknown, lowerOpen?: boolean): unknown };
  BroadcastChannel?: new (name: string) => Channel;
  navigator?: { locks?: { request<T>(name: string, fn: () => Promise<T>): Promise<T> } };
  localStorage?: { setItem(key: string, value: string): void; removeItem(key: string): void };
  addEventListener?(type: 'storage', listener: (event: StorageEventLike) => void): void;
  removeEventListener?(type: 'storage', listener: (event: StorageEventLike) => void): void;
}

declare const globalThis: unknown;
export const platform = globalThis as Platform;
