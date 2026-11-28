import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { constants as zc, deflateSync, inflateSync } from 'node:zlib';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}

function crc32(buf, start, end) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = crcTable[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out, 4, 8 + data.length), 8 + data.length);
  return out;
}

function decodePng(buf) {
  let o = 8;
  const parts = [];
  let w = 0;
  let h = 0;
  let colorType = 6;
  while (o + 8 <= buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString('ascii', o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      parts.push(data);
    } else if (type === 'IEND') {
      break;
    }
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const stride = w * channels;
  const rgba = Buffer.alloc(w * h * 4);
  const prev = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[pos++];
    const row = raw.subarray(pos, pos + stride);
    pos += stride;
    const out = rgba.subarray(y * w * 4, (y + 1) * w * 4);
    for (let x = 0; x < w; x++) {
      if (channels === 4) {
        out[x * 4] = row[x * 4];
        out[x * 4 + 1] = row[x * 4 + 1];
        out[x * 4 + 2] = row[x * 4 + 2];
        out[x * 4 + 3] = row[x * 4 + 3];
      } else if (channels === 3) {
        out[x * 4] = row[x * 3];
        out[x * 4 + 1] = row[x * 3 + 1];
        out[x * 4 + 2] = row[x * 3 + 2];
        out[x * 4 + 3] = 255;
      } else if (channels === 2) {
        out[x * 4] = row[x * 2];
        out[x * 4 + 1] = row[x * 2];
        out[x * 4 + 2] = row[x * 2];
        out[x * 4 + 3] = row[x * 2 + 1];
      } else {
        out[x * 4] = row[x];
        out[x * 4 + 1] = row[x];
        out[x * 4 + 2] = row[x];
        out[x * 4 + 3] = 255;
      }
    }
    if (f !== 0) {
      for (let x = 0; x < stride; x++) {
        const left = x >= channels ? out[x - channels] : 0;
        const up = prev[x];
        const upLeft = x >= channels ? prev[x - channels] : 0;
        let add = 0;
        if (f === 1) add = left;
        else if (f === 2) add = up;
        else if (f === 3) add = (left + up) >> 1;
        else if (f === 4) add = paeth(left, up, upLeft);
        out[x] = (out[x] + add) & 255;
      }
    }
    prev.set(out.subarray(0, stride));
  }
  return { width: w, height: h, rgba };
}

function paeth(left, up, upLeft) {
  const p = left + up - upLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - upLeft);
  if (pa <= pb && pa <= pc) return left;
  if (pb <= pc) return up;
  return upLeft;
}

const logTab = new Float64Array(6000);
for (let i = 1; i < 6000; i++) logTab[i] = i * Math.log2(i);

function buildPixels(rgba, width, height) {
  const n = width * height;
  let grey = true;
  let opaque = true;
  const counts = new Map();
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const a = rgba[i * 4 + 3];
    if (r !== g || g !== b) grey = false;
    if (a !== 255) opaque = false;
    if (counts.size <= 256) {
      const key = (r << 24) | (g << 16) | (b << 8) | a;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  if (grey) {
    if (opaque) {
      const px = Buffer.alloc(n);
      for (let i = 0; i < n; i++) px[i] = rgba[i * 4];
      return { type: 0, bpp: 1, pixels: px, plte: null, trns: null };
    }
    const px = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) {
      px[i * 2] = rgba[i * 4];
      px[i * 2 + 1] = rgba[i * 4 + 3];
    }
    return { type: 4, bpp: 2, pixels: px, plte: null, trns: null };
  }
  if (counts.size <= 256) {
    const order = [...counts.keys()].sort((x, y) => (x >>> 0) - (y >>> 0));
    const index = new Map();
    for (let i = 0; i < order.length; i++) index.set(order[i], i);
    const px = Buffer.alloc(n);
    for (let i = 0; i < n; i++) {
      const key = (rgba[i * 4] << 24) | (rgba[i * 4 + 1] << 16) | (rgba[i * 4 + 2] << 8) | rgba[i * 4 + 3];
      px[i] = index.get(key);
    }
    const plte = Buffer.alloc(order.length * 3);
    const trns = Buffer.alloc(order.length);
    let lastAlpha = -1;
    for (let i = 0; i < order.length; i++) {
      const key = order[i];
      plte[i * 3] = (key >> 24) & 255;
      plte[i * 3 + 1] = (key >> 16) & 255;
      plte[i * 3 + 2] = (key >> 8) & 255;
      trns[i] = key & 255;
      if ((key & 255) !== 255) lastAlpha = i;
    }
    return {
      type: 3,
      bpp: 1,
      pixels: px,
      plte,
      trns: lastAlpha >= 0 ? trns.subarray(0, lastAlpha + 1) : null,
    };
  }
  if (opaque) {
    const px = Buffer.alloc(n * 3);
    for (let i = 0; i < n; i++) {
      px[i * 3] = rgba[i * 4];
      px[i * 3 + 1] = rgba[i * 4 + 1];
      px[i * 3 + 2] = rgba[i * 4 + 2];
    }
    return { type: 2, bpp: 3, pixels: px, plte: null, trns: null };
  }
  return { type: 6, bpp: 4, pixels: rgba, plte: null, trns: null };
}

function filterRowInto(row, prev, bpp, f, out) {
  for (let x = 0; x < row.length; x++) {
    const left = x >= bpp ? row[x - bpp] : 0;
    const up = prev[x];
    const upLeft = x >= bpp ? prev[x - bpp] : 0;
    let pred = 0;
    if (f === 1) pred = left;
    else if (f === 2) pred = up;
    else if (f === 3) pred = (left + up) >> 1;
    else if (f === 4) pred = paeth(left, up, upLeft);
    out[x] = (row[x] - pred) & 255;
  }
}

function buildNone(pixels, width, height, bpp) {
  const stride = width * bpp;
  const out = Buffer.alloc(height * (stride + 1));
  let opos = 0;
  for (let y = 0; y < height; y++) {
    out[opos++] = 0;
    pixels.copy(out, opos, y * stride, (y + 1) * stride);
    opos += stride;
  }
  return out;
}

function buildFixed(pixels, width, height, bpp, f) {
  const stride = width * bpp;
  const out = Buffer.alloc(height * (stride + 1));
  const prev = new Uint8Array(stride);
  const trial = new Uint8Array(stride);
  let opos = 0;
  for (let y = 0; y < height; y++) {
    const row = pixels.subarray(y * stride, (y + 1) * stride);
    out[opos++] = f;
    filterRowInto(row, prev, bpp, f, trial);
    out.set(trial, opos);
    opos += stride;
    prev.set(row);
  }
  return out;
}

function buildAdaptive(pixels, width, height, bpp, mode) {
  const stride = width * bpp;
  const out = Buffer.alloc(height * (stride + 1));
  const prev = new Uint8Array(stride);
  const trials = [];
  for (let f = 0; f < 5; f++) trials.push(new Uint8Array(stride));
  const best = new Uint8Array(stride);
  const hist = new Uint32Array(256);
  const seen = new Int32Array(65536);
  let stamp = 0;
  let opos = 0;
  for (let y = 0; y < height; y++) {
    const row = pixels.subarray(y * stride, (y + 1) * stride);
    let bestFilter = 0;
    let bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      const cand = trials[f];
      filterRowInto(row, prev, bpp, f, cand);
      let score = 0;
      if (mode === 1) {
        hist.fill(0);
        for (let x = 0; x < stride; x++) hist[cand[x]]++;
        for (let i = 0; i < 256; i++) if (hist[i]) score -= logTab[hist[i]];
      } else {
        stamp++;
        for (let x = 0; x + 1 < stride; x++) {
          const k = (cand[x] << 8) | cand[x + 1];
          if (seen[k] !== stamp) {
            seen[k] = stamp;
            score++;
          }
        }
      }
      if (score < bestScore) {
        bestScore = score;
        bestFilter = f;
        best.set(cand);
      }
    }
    out[opos++] = bestFilter;
    out.set(best, opos);
    opos += stride;
    prev.set(row);
  }
  return out;
}

function bandMix(cands, width, height, bpp) {
  const rowBytes = width * bpp + 1;
  const bandRows = 60;
  const out = Buffer.alloc(cands[0].length);
  let opos = 0;
  for (let y0 = 0; y0 < height; y0 += bandRows) {
    const y1 = Math.min(height, y0 + bandRows);
    const blen = (y1 - y0) * rowBytes;
    let bestC = 0;
    let bestSize = Infinity;
    const ctxStart = Math.max(0, opos - 32768);
    for (let c = 0; c < cands.length; c++) {
      const piece = Buffer.alloc(opos - ctxStart + blen);
      out.copy(piece, 0, ctxStart, opos);
      cands[c].copy(piece, opos - ctxStart, y0 * rowBytes, y1 * rowBytes);
      const size = deflateSync(piece, { level: 6 }).length;
      if (size < bestSize) {
        bestSize = size;
        bestC = c;
      }
    }
    cands[bestC].copy(out, opos, y0 * rowBytes, y1 * rowBytes);
    opos += blen;
  }
  return out;
}

function encodePng(rep, width, height) {
  const cands = [];
  cands.push(buildNone(rep.pixels, width, height, rep.bpp));
  cands.push(buildFixed(rep.pixels, width, height, rep.bpp, 1));
  cands.push(buildFixed(rep.pixels, width, height, rep.bpp, 2));
  cands.push(buildFixed(rep.pixels, width, height, rep.bpp, 3));
  cands.push(buildFixed(rep.pixels, width, height, rep.bpp, 4));
  cands.push(buildAdaptive(rep.pixels, width, height, rep.bpp, 2));
  cands.push(buildAdaptive(rep.pixels, width, height, rep.bpp, 1));
  const scored = cands.map((data) => ({ data, size: deflateSync(data, { level: 6 }).length }));
  scored.sort((a, b) => a.size - b.size);
  const finals = scored.slice(0, 2).map((s) => s.data);
  finals.push(bandMix(cands, width, height, rep.bpp));
  let bestZ = null;
  let bestSize = Infinity;
  for (const data of finals) {
    for (const strategy of [zc.Z_DEFAULT_STRATEGY, zc.Z_FILTERED]) {
      const z = deflateSync(data, { level: 9, strategy });
      if (z.length < bestSize) {
        bestSize = z.length;
        bestZ = z;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = rep.type;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)];
  if (rep.plte) parts.push(chunk('PLTE', rep.plte));
  if (rep.trns) parts.push(chunk('tRNS', rep.trns));
  parts.push(chunk('IDAT', bestZ));
  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

for (const id of readdirSync(I).sort()) {
  const src = join(I, id, 'image.png');
  const img = decodePng(readFileSync(src));
  const rep = buildPixels(img.rgba, img.width, img.height);
  const png = encodePng(rep, img.width, img.height);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'image.png'), png);
}
