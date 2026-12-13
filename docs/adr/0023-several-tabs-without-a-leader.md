# 0023. Several tabs share one database, without a leader

- **Status:** Accepted
- **Date:** 2026-12-11
- **Changes:** ENGINEERING.md §9.2 and risk R9, which planned one leader tab.

## Context

Browser tabs of one site share one IndexedDB database. The engine kept the client id, the op counter, the clock and the cursor in memory. With two tabs these go stale, and that loses data: the server drops an op whose `seq` it has seen, and a late pull answer can bring back a deleted record for good.

## Options

1. **One leader tab syncs**, chosen with Web Locks. The others send it their work. Browsers slow down and freeze background tabs, and a frozen leader stops syncing for all of them. Every old browser would need an election of its own. And the non-leaders still write, so the stale counters remain a problem.
2. **A shared or service worker** runs the only engine. Not available everywhere (no shared workers in Chrome on Android), and it moves the app's hooks into another thread.
3. **Every tab runs a full engine, and the database decides.** Shared state is checked inside the transaction that depends on it.

## Decision

Option 3. An adapter that can be shared sets `peers`, and the engine then:

- reads the client id, `seq`, clock and cursor at the start of every transaction;
- stores a pulled page only if the cursor and client id are still the ones the request was made with, and otherwise asks again from the current cursor;
- applies a push answer only if the op is still in the outbox;
- tells the other tabs *which* records changed, not their values. Each tab reads them itself, so a late message cannot show an old value;
- runs one sync cycle at a time across tabs with a lock, and skips a background cycle if another tab just completed one.

The first three make it correct. Messages and locks only make it fast, so a browser without them still works.

## Consequences

- Any tab can sync, so closing or freezing one never stops the others. A tab that closes right after a write does not need to sync it: another tab will, or the next visit.
- With one engine on the data (React Native, tests) nothing changes and nothing costs more.
- The engine is 0.9 KB larger. Its size limit goes from 12 KB to 13.5 KB, measured unminified. Minified it is 9.9 KB, within goal G8.
- The simulator runs a third of its seeds with clients that have two tabs, half of those without locks.

## Revisit when

Apps with many open tabs see too much repeated work on each change.
