// Image sniffing by magic bytes. Only PNG, JPEG, WebP and GIF are accepted. SVG is refused on purpose (it can carry script).
export function sniffImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    if (buf.length < 24) return { type: 'image/png', w: null, h: null };
    return { type: 'image/png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  // GIF
  const head6 = buf.subarray(0, 6).toString('latin1');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return { type: 'image/gif', w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  // JPEG: scan markers for a start-of-frame segment
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'image/jpeg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
    return { type: 'image/jpeg', w: null, h: null };
  }
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    const fmt = buf.subarray(12, 16).toString('latin1');
    try {
      if (fmt === 'VP8X') return { type: 'image/webp', w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
      if (fmt === 'VP8L') { const b = buf.readUInt32LE(21); return { type: 'image/webp', w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
      if (fmt === 'VP8 ') return { type: 'image/webp', w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    } catch { /* fall through */ }
    return { type: 'image/webp', w: null, h: null };
  }
  return null;
}

// MP4 sniffing for animated map backgrounds. A file is MP4 when it opens with an `ftyp` box whose brand is an ISO/MP4 brand.
// Width and height come from the first video track's `tkhd`; the codec from its `stsd` sample entry, because a file in a codec
// the browsers cannot play (H.265 in Chrome and Firefox, for one) would upload fine and then show nothing at the table.
const MP4_BRANDS = new Set(['isom', 'iso2', 'iso3', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'dash', 'M4V ', 'MSNV', 'mmp4', 'av01']);
export const PLAYABLE_VIDEO = new Set(['avc1', 'avc3', 'av01', 'vp09']);
function boxes(buf, start, end, fn) {
  let i = start;
  while (i + 8 <= end) {
    let size = buf.readUInt32BE(i); const type = buf.subarray(i + 4, i + 8).toString('latin1'); let head = 8;
    if (size === 1) { if (i + 16 > end) return; size = Number(buf.readBigUInt64BE(i + 8)); head = 16; } else if (size === 0) size = end - i;
    if (size < head || i + size > end) return;
    if (fn(type, i + head, i + size) === false) return;
    i += size;
  }
}
export function sniffVideo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  if (buf.subarray(4, 8).toString('latin1') !== 'ftyp') return null;
  const ftypSize = buf.readUInt32BE(0);
  if (ftypSize < 16 || ftypSize > buf.length) return null;
  const brands = [buf.subarray(8, 12).toString('latin1')];
  for (let j = 16; j + 4 <= ftypSize; j += 4) brands.push(buf.subarray(j, j + 4).toString('latin1'));
  if (!brands.some((b) => MP4_BRANDS.has(b))) return null;
  let w = null, h = null, codec = null;
  boxes(buf, 0, buf.length, (type, s, e) => {
    if (type !== 'moov') return true;
    boxes(buf, s, e, (t2, s2, e2) => {
      if (t2 !== 'trak' || codec) return true;
      let tw = 0, th = 0, video = false, entry = null;
      boxes(buf, s2, e2, (t3, s3, e3) => {
        if (t3 === 'tkhd') { const v1 = buf[s3] === 1, off = s3 + (v1 ? 88 : 76); if (off + 8 <= e3) { tw = buf.readUInt32BE(off) >>> 16; th = buf.readUInt32BE(off + 4) >>> 16; } }
        if (t3 === 'mdia') boxes(buf, s3, e3, (t4, s4, e4) => {
          if (t4 === 'hdlr' && s4 + 12 <= e4) video = buf.subarray(s4 + 8, s4 + 12).toString('latin1') === 'vide';
          if (t4 === 'minf') boxes(buf, s4, e4, (t5, s5, e5) => {
            if (t5 === 'stbl') boxes(buf, s5, e5, (t6, s6) => { if (t6 === 'stsd' && s6 + 16 <= buf.length) entry = buf.subarray(s6 + 12, s6 + 16).toString('latin1'); });
          });
        });
      });
      if (video) { w = tw || null; h = th || null; codec = entry; }
      return true;
    });
    return false;
  });
  return { type: 'video/mp4', w, h, codec };
}
/** v0.3.11: a sound file for the Audio player tile, by its first bytes. MP3 (ID3 tag or frame sync), Ogg, WAV. Never trusts the name. */
export function sniffAudio(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return { type: 'audio/mpeg', w: 0, h: 0 };
  if (buf.subarray(0, 4).toString('latin1') === 'OggS') return { type: 'audio/ogg', w: 0, h: 0 };
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WAVE') return { type: 'audio/wav', w: 0, h: 0 };
  return null;
}
