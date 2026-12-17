# 0007. Client-generated UUIDv7 record IDs

- **Status:** Accepted
- **Date:** 2026-12-11
- **Source:** [ENGINEERING.md §6, D7](../ENGINEERING.md#6-decision-log-choices-we-had-and-choices-we-made)

## Context

Records created offline need an ID right away, so other records can reference them before the first sync.

## Options

1. Server-assigned IDs (needs a round trip and ID remapping after sync).
2. Random UUIDv4.
3. Time-ordered UUIDv7 (RFC 9562), generated on the client.

## Decision

Option 3.

## Consequences

- No ID remapping.
- Time-ordered keys keep SQLite and Postgres B-tree inserts local.
- Hermes has no `crypto.getRandomValues`, so random bytes come from a fallback chain (ENGINEERING.md §10.2). IDs must be unique but need not be secret.
- **Added 2026-12-17:** each engine makes its IDs with `monotonicUuidv7`. Within one millisecond, and when the clock steps back, it adds one to the random part of the previous ID (RFC 9562 §6.2, method 2), so IDs from one device sort in the order they were made. Before this, two records made in the same millisecond sorted at random, while the bindings promise creation order by default. IDs from different devices made in the same millisecond still have no set order.

## Revisit when

—
