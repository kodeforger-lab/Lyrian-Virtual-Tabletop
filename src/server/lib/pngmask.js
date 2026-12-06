// Paints fog into a PNG on the server, with nothing but node:zlib, so a player's copy of a map picture never holds the art under the fog.
// Handles what a browser canvas writes: 8 bits per channel, RGB or RGBA, not interlaced. Anything else answers null, and the caller
// then sends no picture at all (never the unmasked one).
import zlib from 'node:zlib';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PIXELS = 4096 * 4096;

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
  return out;
}

/** Reads a PNG into { w, h, bpp, px } where px is the unfiltered pixel rows back to back; null when it is not a kind this can handle. */
export function decodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) return null;
  let at = 8; let head = null; const idat = [];
  while (at + 12 <= buf.length) {
    const len = buf.readUInt32BE(at); const type = buf.toString('latin1', at + 4, at + 8); const end = at + 12 + len;
    if (end > buf.length) return null;
    const data = buf.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') head = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    at = end;
  }
  if (!head || !idat.length || head.depth !== 8 || (head.color !== 2 && head.color !== 6) || head.interlace !== 0) return null;
  const { w, h } = head; if (!w || !h || w * h > MAX_PIXELS) return null;
  const bpp = head.color === 6 ? 4 : 3; const stride = w * bpp;
  let raw; try { raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * h }); } catch { return null; }
  if (raw.length !== (stride + 1) * h) return null;
  const px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const src = y * (stride + 1) + 1; const dst = y * stride; const up = dst - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[dst + i - bpp] : 0; const b = y ? px[up + i] : 0; const c = y && i >= bpp ? px[up + i - bpp] : 0; const x = raw[src + i];
      let v;
      if (f === 0) v = x; else if (f === 1) v = x + a; else if (f === 2) v = x + b; else if (f === 3) v = x + ((a + b) >> 1);
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); } else return null;
      px[dst + i] = v & 255;
    }
  }
  return { w, h, bpp, px };
}

export function encodePng({ w, h, bpp, px }) {
  const stride = w * bpp; const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) px.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);   // filter 0 on every row
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = bpp === 4 ? 6 : 2;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * maskPng(buf, fog, n): the same picture with every covered square of the n by n grid painted over. `fog` is n*n characters, '1' is covered.
 * A covered square is widened to whole pixels, so no sliver of the art at its edge survives. Answers null when the picture cannot be read.
 */
export function maskPng(buf, fog, n, color = [10, 12, 20]) {
  const img = decodePng(buf); if (!img) return null;
  const { w, h, bpp, px } = img;
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    if (fog[cy * n + cx] !== '1') continue;
    const x0 = Math.floor((cx * w) / n); const x1 = Math.min(w, Math.ceil(((cx + 1) * w) / n)); const y0 = Math.floor((cy * h) / n); const y1 = Math.min(h, Math.ceil(((cy + 1) * h) / n));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * bpp; px[i] = color[0]; px[i + 1] = color[1]; px[i + 2] = color[2]; if (bpp === 4) px[i + 3] = 255; }
  }
  return encodePng(img);
}
