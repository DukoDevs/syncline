// scripts/lib/gif.mjs, used to record docs/demo.gif: PNG decoding and GIF encoding, checked by
// round trips through an independent encoder and decoder written here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { decodePng, encodeGif } from '../scripts/lib/gif.mjs';

/** A PNG with every row filter (0–4 in turn), RGB or RGBA. */
function encodePng(width, height, px, channels) {
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const filter = y % 5;
    raw[y * (stride + 1)] = filter;
    for (let x = 0; x < stride; x++) {
      const cur = px[y * stride + x];
      const a = x >= channels ? px[y * stride + x - channels] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? px[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter];
      raw[y * (stride + 1) + 1 + x] = (cur - predicted) & 255;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]); // the reader does not check CRCs
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 4 ? 6 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Decode every frame of a GIF to palette indices on a full canvas. */
function decodeGif(gif) {
  const width = gif.readUInt16LE(6);
  const height = gif.readUInt16LE(8);
  const palette = [];
  for (let i = 0; i < 256; i++) palette.push([gif[13 + i * 3], gif[14 + i * 3], gif[15 + i * 3]]);
  let p = 13 + 768;
  const canvas = new Uint8Array(width * height);
  const frames = [];
  let delayMs = 0;
  while (gif[p] !== 0x3b) {
    if (gif[p] === 0x21) {
      if (gif[p + 1] === 0xf9) delayMs = gif.readUInt16LE(p + 4) * 10;
      p += 2;
      while (gif[p]) p += gif[p] + 1;
      p++;
      continue;
    }
    const [x0, y0, w, h] = [gif.readUInt16LE(p + 1), gif.readUInt16LE(p + 3), gif.readUInt16LE(p + 5), gif.readUInt16LE(p + 7)];
    p += 10;
    const min = gif[p++];
    const parts = [];
    while (gif[p]) {
      parts.push(gif.subarray(p + 1, p + 1 + gif[p]));
      p += gif[p] + 1;
    }
    p++;
    const data = Buffer.concat(parts);
    const clear = 1 << min;
    let size = min + 1;
    let dict = [];
    let prev = null;
    let bit = 0;
    const out = [];
    const reset = () => {
      dict = [];
      for (let i = 0; i < clear + 2; i++) dict[i] = i < clear ? [i] : [];
      size = min + 1;
      prev = null;
    };
    reset();
    for (;;) {
      let code = 0;
      for (let b = 0; b < size; b++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << b;
      if (code === clear) {
        reset();
        continue;
      }
      if (code === clear + 1) break;
      const entry = code < dict.length ? dict[code] : [...dict[prev], dict[prev][0]];
      for (const v of entry) out.push(v);
      if (prev !== null) {
        dict.push([...dict[prev], entry[0]]);
        if (dict.length === 1 << size && size < 12) size++;
      }
      prev = code;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) canvas[(y0 + y) * width + x0 + x] = out[y * w + x];
    frames.push({ indices: canvas.slice(), delayMs });
  }
  return { width, height, palette, frames };
}

test('decodePng reads RGB and RGBA with every row filter', () => {
  for (const channels of [3, 4]) {
    const [width, height] = [23, 17];
    const px = new Uint8Array(width * height * channels).map((_, i) => (i * 37 + (i >> 5) * 11) & 255);
    const { width: w, height: h, rgb } = decodePng(encodePng(width, height, px, channels));
    assert.deepEqual([w, h], [width, height]);
    for (let i = 0; i < width * height; i++) assert.deepEqual([...rgb.subarray(i * 3, i * 3 + 3)], [...px.subarray(i * channels, i * channels + 3)], `pixel ${i}`);
  }
});

test('encodeGif is lossless with up to 256 colors, across LZW resets and unchanged frames', () => {
  const [width, height] = [200, 150]; // 30 000 pixels: several LZW table resets
  const frames = [];
  for (let n = 0; n < 3; n++) {
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const [x, y] = [i % width, (i / width) | 0];
      rgb[i * 3] = ((x * 7 + y * 13 + n * 40) % 8) * 30;
      rgb[i * 3 + 1] = ((((x + n * 10) >> 4) % 8) * 30) & 255;
      rgb[i * 3 + 2] = ((y >> 5) % 4) * 60;
    }
    frames.push({ width, height, rgb, delayMs: 100 * (n + 1) });
  }
  frames.push({ ...frames[2], delayMs: 700 }); // nothing changed
  const gif = encodeGif(frames);
  assert.equal(gif.toString('latin1', 0, 6), 'GIF89a');
  const decoded = decodeGif(gif);
  assert.deepEqual([decoded.width, decoded.height, decoded.frames.length], [width, height, 4]);
  assert.deepEqual(
    decoded.frames.map((f) => f.delayMs),
    [100, 200, 300, 700],
  );
  decoded.frames.forEach((f, n) => {
    for (let i = 0; i < width * height; i++) assert.deepEqual(decoded.palette[f.indices[i]], [...frames[n].rgb.subarray(i * 3, i * 3 + 3)], `frame ${n}, pixel ${i}`);
  });
});

test('encodeGif maps colors beyond 256 to the nearest palette entry', () => {
  const [width, height] = [64, 64];
  const rgb = new Uint8Array(width * height * 3).map((_, i) => (i * 13) & 255); // thousands of colors
  const { palette, frames } = decodeGif(encodeGif([{ width, height, rgb, delayMs: 100 }]));
  let worst = 0;
  for (let i = 0; i < width * height; i++) {
    const c = palette[frames[0].indices[i]];
    for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(c[k] - rgb[i * 3 + k]));
  }
  assert.ok(worst < 128, `worst channel error ${worst}`);
});
