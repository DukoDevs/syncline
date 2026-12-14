// A small PNG reader and animated GIF writer, for the demo recording. No dependencies.
// Reads the PNGs Chrome makes (8-bit RGB or RGBA, not interlaced). Writes GIF89a with one shared
// palette; each frame after the first stores only the rectangle that changed.
import { inflateSync } from 'node:zlib';

/** Decode a PNG into { width, height, rgb } (3 bytes a pixel). */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const depth = data[8];
      const color = data[9];
      if (depth !== 8 || (color !== 2 && color !== 6) || data[12] !== 0) throw new Error(`unsupported PNG (depth ${depth}, color ${color}, interlace ${data[12]})`);
      channels = color === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const out = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[out + x - channels] : 0;
      const b = y > 0 ? px[out - stride + x] : 0;
      const c = x >= channels && y > 0 ? px[out - stride + x - channels] : 0;
      let v = raw[src + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[out + x] = v & 0xff;
    }
  }
  if (channels === 3) return { width, height, rgb: px };
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) {
    rgb[j] = px[i];
    rgb[j + 1] = px[i + 1];
    rgb[j + 2] = px[i + 2];
  }
  return { width, height, rgb };
}

/** Pick up to 256 colors: the most used first, skipping any too close to one already picked. */
function buildPalette(frames) {
  const counts = new Map();
  for (const f of frames) for (let i = 0; i < f.rgb.length; i += 3) {
    const key = (f.rgb[i] << 16) | (f.rgb[i + 1] << 8) | f.rgb[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const byUse = [...counts.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => k);
  const palette = [];
  for (const minDistance of [24 * 24, 12 * 12, 0]) {
    for (const k of byUse) {
      if (palette.length === 256) break;
      if (palette.includes(k)) continue;
      if (palette.every((p) => distance(p, k) > minDistance)) palette.push(k);
    }
  }
  return palette;
}

function distance(p, k) {
  const dr = ((p >> 16) & 255) - ((k >> 16) & 255);
  const dg = ((p >> 8) & 255) - ((k >> 8) & 255);
  const db = (p & 255) - (k & 255);
  return dr * dr * 2 + dg * dg * 4 + db * db; // weighted roughly by how the eye sees each channel
}

/** GIF's variable-width LZW, split into sub-blocks of up to 255 bytes. */
function lzw(indices, minCodeSize) {
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  const out = [];
  let acc = 0;
  let bits = 0;
  let size = minCodeSize + 1;
  let next = end + 1;
  let dict = new Map();
  const emit = (code) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(acc & 255);
      acc >>>= 8;
      bits -= 8;
    }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      emit(clear);
      dict = new Map();
      next = end + 1;
      size = minCodeSize + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (bits > 0) out.push(acc & 255);
  const blocks = [];
  for (let i = 0; i < out.length; i += 255) {
    const chunk = out.slice(i, i + 255);
    blocks.push(chunk.length, ...chunk);
  }
  blocks.push(0);
  return blocks;
}

/**
 * Encode frames ({ width, height, rgb, delayMs }, all the same size) as a looping GIF.
 * Returns a Buffer.
 */
export function encodeGif(frames) {
  const { width, height } = frames[0];
  const palette = buildPalette(frames);
  const nearest = new Map();
  const indexOf = (key) => {
    let best = nearest.get(key);
    if (best !== undefined) return best;
    best = 0;
    for (let i = 1, d = distance(palette[0], key); i < palette.length; i++) {
      const di = distance(palette[i], key);
      if (di < d) (d = di), (best = i);
    }
    nearest.set(key, best);
    return best;
  };
  const indexed = frames.map((f) => {
    const out = new Uint8Array(width * height);
    for (let i = 0, j = 0; j < out.length; i += 3, j++) out[j] = indexOf((f.rgb[i] << 16) | (f.rgb[i + 1] << 8) | f.rgb[i + 2]);
    return out;
  });

  const bytes = [];
  const u16 = (n) => bytes.push(n & 255, (n >> 8) & 255);
  bytes.push(...Buffer.from('GIF89a', 'latin1'));
  u16(width);
  u16(height);
  bytes.push(0xf7, 0, 0); // global color table of 256 entries
  for (let i = 0; i < 256; i++) {
    const c = palette[i] ?? 0;
    bytes.push((c >> 16) & 255, (c >> 8) & 255, c & 255);
  }
  bytes.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0', 'latin1'), 3, 1, 0, 0, 0); // loop forever

  let previous = null;
  for (let n = 0; n < frames.length; n++) {
    const px = indexed[n];
    let [x0, y0, x1, y1] = [0, 0, width - 1, height - 1];
    if (previous) {
      // Only the rectangle that changed; an unchanged frame keeps one pixel, to carry its delay.
      [x0, y0, x1, y1] = [width, height, -1, -1];
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (px[y * width + x] !== previous[y * width + x]) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
      if (x1 < 0) [x0, y0, x1, y1] = [0, 0, 0, 0];
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const delay = Math.max(2, Math.round((frames[n].delayMs ?? 100) / 10));
    bytes.push(0x21, 0xf9, 4, 0x04, delay & 255, delay >> 8, 0, 0); // keep the previous frame under this one
    bytes.push(0x2c);
    u16(x0);
    u16(y0);
    u16(w);
    u16(h);
    bytes.push(0);
    const region = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) region.set(px.subarray((y0 + y) * width + x0, (y0 + y) * width + x0 + w), y * w);
    bytes.push(8);
    for (const b of lzw(region, 8)) bytes.push(b); // not push(...): too many arguments for a large frame
    previous = px;
  }
  bytes.push(0x3b);
  return Buffer.from(bytes);
}
