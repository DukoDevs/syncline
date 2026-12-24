// UUIDv7 (RFC 9562): 48-bit Unix milliseconds, version 7, 74 random bits, variant 10.
// Time-ordered, so database indexes on these IDs stay compact.

import type { RandomBytes } from './random.js';

const HEX: string[] = [];
for (let i = 0; i < 256; i++) HEX.push((i + 0x100).toString(16).slice(1));

/** Random bytes with the timestamp, version and variant set. */
function layout(ms: number, random: RandomBytes): Uint8Array {
  const bytes = random(16);
  if (bytes.length < 16) throw new Error('uuidv7: random source returned fewer than 16 bytes');
  // 48-bit timestamp, big-endian. Split into high 16 and low 32 bits: bitwise ops are 32-bit.
  const high = Math.floor(ms / 0x100000000);
  const low = ms % 0x100000000;
  bytes[0] = (high >>> 8) & 0xff;
  bytes[1] = high & 0xff;
  bytes[2] = (low >>> 24) & 0xff;
  bytes[3] = (low >>> 16) & 0xff;
  bytes[4] = (low >>> 8) & 0xff;
  bytes[5] = low & 0xff;
  bytes[6] = 0x70 | ((bytes[6] as number) & 0x0f); // version 7
  bytes[8] = 0x80 | ((bytes[8] as number) & 0x3f); // variant 10
  return bytes;
}

function format(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < 16; i++) {
    s += HEX[bytes[i] as number];
    if (i === 3 || i === 5 || i === 7 || i === 9) s += '-';
  }
  return s;
}

/**
 * Add one to the 74 random bits, keeping the version and variant bits. Returns null if they were
 * all ones already.
 */
function increment(previous: Uint8Array): Uint8Array | null {
  const bytes = previous.slice(0, 16);
  for (let i = 15; i >= 9; i--) {
    if (bytes[i] !== 0xff) {
      bytes[i] = (bytes[i] as number) + 1;
      return bytes;
    }
    bytes[i] = 0;
  }
  // Byte 8: variant in the top two bits, random below.
  if (((bytes[8] as number) & 0x3f) !== 0x3f) {
    bytes[8] = (bytes[8] as number) + 1;
    return bytes;
  }
  bytes[8] = 0x80;
  if (bytes[7] !== 0xff) {
    bytes[7] = (bytes[7] as number) + 1;
    return bytes;
  }
  bytes[7] = 0;
  // Byte 6: version in the top four bits, random below.
  if (((bytes[6] as number) & 0x0f) !== 0x0f) {
    bytes[6] = (bytes[6] as number) + 1;
    return bytes;
  }
  return null;
}

export function uuidv7(nowMs: number, random: RandomBytes): string {
  return format(layout(Math.max(0, Math.floor(nowMs)), random));
}

/**
 * A source of UUIDv7s in which each one sorts after the one before, also within one millisecond
 * and when the clock steps back (RFC 9562 §6.2, method 2: within a millisecond the random part of
 * the previous ID is incremented). So records made one after another on a device sort in the order
 * they were made.
 */
export function monotonicUuidv7(random: RandomBytes): (nowMs: number) => string {
  let previous: Uint8Array | null = null;
  let previousMs = -1;
  return (nowMs) => {
    const ms = Math.max(0, Math.floor(nowMs));
    let bytes = previous && ms <= previousMs ? increment(previous) : null;
    if (!bytes) {
      // A new millisecond, or (after 2^74 IDs in one millisecond) the next one.
      previousMs = Math.max(ms, previousMs + 1);
      bytes = layout(previousMs, random);
    }
    previous = bytes;
    return format(bytes);
  };
}
