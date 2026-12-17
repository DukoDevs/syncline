import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monotonicUuidv7, uuidv7 } from '@dukodevs/syncline';

const bytes = (fill) => () => new Uint8Array(16).fill(fill);

test('lays out timestamp, version and variant per RFC 9562', () => {
  const id = uuidv7(0x0193b47e5b00, bytes(0xff));
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(id.slice(0, 13), '0193b47e-5b00');
  assert.equal(id, '0193b47e-5b00-7fff-bfff-ffffffffffff');
  assert.equal(uuidv7(0, bytes(0)), '00000000-0000-7000-8000-000000000000');
});

test('ids sort by creation time', () => {
  let n = 0;
  const random = () => new Uint8Array(16).map(() => (n = (n * 31 + 7) & 0xff));
  const ids = [1, 2, 3, 1000, 2 ** 40].map((ms) => uuidv7(ms, random));
  assert.deepEqual([...ids].sort(), ids);
});

test('fails loudly on a short random source', () => {
  assert.throws(() => uuidv7(1, () => new Uint8Array(4)), /fewer than 16 bytes/);
});

const FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const realRandom = (n) => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
  return b;
};

test('monotonic: ids made in the same millisecond sort in the order they were made', () => {
  const next = monotonicUuidv7(realRandom);
  const ids = Array.from({ length: 10000 }, () => next(1_733_900_000_000));
  for (const id of ids) assert.match(id, FORMAT);
  for (let i = 1; i < ids.length; i++) assert.ok(ids[i - 1] < ids[i], `${ids[i - 1]} < ${ids[i]}`);
  assert.equal(new Set(ids.map((id) => id.slice(0, 13))).size, 1, 'all carry the same timestamp');
});

test('monotonic: a new millisecond starts from fresh random bits', () => {
  let n = 0;
  const next = monotonicUuidv7(() => new Uint8Array(16).fill(++n));
  const a = next(1000);
  const b = next(1000);
  const c = next(1001);
  assert.equal(a, '00000000-03e8-7101-8101-010101010101');
  assert.equal(b, '00000000-03e8-7101-8101-010101010102', 'same millisecond: previous plus one');
  assert.equal(c, '00000000-03e9-7202-8202-020202020202', 'new millisecond: new random bits');
});

test('monotonic: still in order when the clock steps back', () => {
  const next = monotonicUuidv7(realRandom);
  const ids = [5000, 5000, 4000, 3000, 5000, 5001].map((ms) => next(ms));
  for (let i = 1; i < ids.length; i++) assert.ok(ids[i - 1] < ids[i]);
  assert.equal(ids[2].slice(0, 13), ids[0].slice(0, 13), 'keeps the later timestamp');
  assert.ok(ids[5].startsWith('00000000-1389'), 'a later millisecond uses its own timestamp');
});

test('monotonic: the increment carries across bytes and keeps the version and variant bits', () => {
  // Random part ...3f ff ff ff ff ff ff ff in byte 8 to 15: adding one carries into byte 7.
  const bytes = new Uint8Array(16).fill(0xff);
  bytes[7] = 0x10;
  const next = monotonicUuidv7(() => bytes.slice());
  assert.equal(next(0), '00000000-0000-7f10-bfff-ffffffffffff');
  assert.equal(next(0), '00000000-0000-7f11-8000-000000000000');
  assert.equal(next(0), '00000000-0000-7f11-8000-000000000001');
});

test('monotonic: when the random bits run out, it moves to the next millisecond', () => {
  const next = monotonicUuidv7(() => new Uint8Array(16).fill(0xff));
  const max = next(7);
  assert.equal(max, '00000000-0007-7fff-bfff-ffffffffffff');
  const after = next(7);
  assert.equal(after, '00000000-0008-7fff-bfff-ffffffffffff');
  assert.ok(max < after);
  assert.ok(next(7) > after, 'and stays in order after that');
});
