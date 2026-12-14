// Runs @dukodevs/syncline/testing, the checks every storage adapter must pass, with node:test.
import { test } from 'node:test';
import { storageChecks } from '@dukodevs/syncline/testing';

export function storageContract(name, make) {
  for (const check of storageChecks) test(`${name}: ${check.name}`, () => check.run(make));
}

/** One adapter per name, for storage that lives in the adapter object. */
export function byName(make) {
  const made = new Map();
  return (name) => made.get(name) ?? (made.set(name, make()), made.get(name));
}
