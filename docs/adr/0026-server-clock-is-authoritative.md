# 0026. The server's clock is authoritative: client timestamps never move it ahead

- **Status:** Proposed
- **Date:** 2026-12-16
- **Changes:** the default of `maxClockDrift` in [spec §3.3](../../spec/PROTOCOL.md#33-clock-drift-on-the-server), from 1 hour to 0. Refines [ADR 0006](0006-hybrid-logical-clock.md) and item 3 of [ADR 0020](0020-protocol-v1-refinements.md).
- **Issue:** [#16](https://github.com/DukoDevs/syncline/issues/16)

## Context

The server keeps one HLC. Spec §3.3 told it to `receive` every operation timestamp up to `maxClockDrift` ahead of its wall clock (default 1 hour), and every push and pull response returns that clock as `serverHlc`, which every client receives (§3.2). Partitions separate the data but not the clock.

So one device whose clock was 50 minutes fast, in any partition, moved every client's clock 50 minutes ahead. A device that had just synced then stamped its edits 50 minutes ahead, and under `lww-field` those edits beat newer edits from a device that had been offline. This was reported on Reddit and reproduced with three engines and the reference server: user Y's 09:13 edit lost to Y's own 09:03 edit after another user's fast phone synced at 09:01.

Other systems bound clock skew tightly and keep the server's clock in charge. CockroachDB's default maximum offset is 500 ms, and it removes a node whose clock drifts further ([Cockroach Labs](https://www.cockroachlabs.com/blog/clock-management-cockroachdb/)). HLC libraries reject or cap incoming timestamps more than a small tolerance ahead (for example the `hybrid-clocks` crate's `OffsetLimiter`). Forsyth's HLC write-up shows the worst case: a client a day ahead blocks everyone else's edits to an object until the next day ([jaredly.github.io](https://jaredly.github.io/posts/hybrid-logical-clocks/)).

## Options

1. **A smaller default** for `maxClockDrift`, such as one minute. Simple, but every value above 0 still lets a fast client move every other client's clock by up to that value, across partitions.
2. **One server clock per partition**, with a client that reads several partitions getting the maximum. This stops one tenant from moving another tenant's clock, but not one device from moving its teammates' clocks. It also needs per-partition clock state in every store.
3. **Never receive a timestamp from the future: default `maxClockDrift` to 0**, so the server re-stamps any operation stamped ahead of its wall clock, and its clock never runs ahead of that wall clock because of a client.
4. **Option 3 plus causal ordering by `baseVersion`**, with per-field versions so an operation based on the version that last wrote a field always beats it. This was suggested in #16 for the case where the server's clock no longer carries causality. With option 3 it still does (see Consequences), so this adds storage and rules for nothing.

## Decision

Option 3. It removes the cross-client effect at its root, needs no wire or storage changes, and keeps `maxClockDrift` for servers that have a reason to trust client clocks.

## Consequences

- **No client can move the server's clock ahead.** `receive` only sees timestamps at or below the server's wall clock, so `serverHlc` follows the server's own time (plus its counter). A fast device can no longer affect other devices, in its partition or any other.
- **Causality is kept.** Every stored field timestamp is either a received client timestamp, which is at or below the server's clock, or one the server issued. `serverHlc` is in every response, so a client that has seen a write stamps its later writes after it.
- **Little precision is lost.** A device fast by *e* has an operation re-stamped only if it was made less than *e* before it arrived, and then its arrival time is wrong by less than *e*. Operations made earlier keep their timestamps, which were already wrong by *e*: that error is inherent in trusting device clocks, and it was the same before.
- **Wire compatible, within protocol version 1 (§12).** Requests and responses do not change, clients do not change, and a server configured with a drift of 0 was already conformant. Servers that keep a larger drift still conform; the spec now says they SHOULD NOT.
- **Upgrading.** A server that ran with the old default may have stored timestamps, and a persisted clock, up to 1 hour ahead. Those can still win for up to that hour after the upgrade, then the effect is gone. There is no data migration.
- **Vectors.** `server/clock.json` gains "by default, any clock ahead is re-stamped" and the reported scenario, "a fast clock does not move other users' clocks". Both fail with the old default. The vector for a configured drift now sets `maxClockDriftMs` explicitly. Five vectors in `deletes.json`, `lww-field.json` and `policies.json` stamped writes up to 5 s ahead of the server's fixed clock, so they only passed with a drift of at least 5 s, which a conformant server never needed. Their server clock now starts 10 s after those writes, as when devices sync after writing offline. What they test, the arrival order against the HLC order, is unchanged. The simulation uses the default in two of three seeds and a 10-minute drift in the rest.

## Revisit when

A client-side clock offset estimate is added. Clients could correct their own stamps using the difference between their wall clock and `serverHlc`, which would also fix ordering for devices that edit offline with a wrong clock. That is a client change and needs its own ADR.
