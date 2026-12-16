import { inflateSync } from 'node:zlib';

// Inspect only bounded, non-interlaced 8-bit PNGs with an explicit alpha channel.
// Any unsupported encoding is left to the existing image path.
export function isFullyTransparentPng(png) {
  if (!(png instanceof Uint8Array) || png.length < 45 || png.length > 36 * 1024) return false;
  const bytes = Buffer.from(png.buffer, png.byteOffset, png.byteLength);
  if (bytes.readUInt32BE(0) !== 0x89504e47 || bytes.readUInt32BE(4) !== 0x0d0a1a0a ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') return false;
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (width !== height || width < 16 || width > 96) return false;
  const channels = bytes[25] === 6 ? 4 : bytes[25] === 4 ? 2 : 0;
  if (!channels || bytes[24] !== 8 || bytes[26] || bytes[27] || bytes[28]) return false;
  const stride = 1 + width * channels;
  const limit = stride * height;

  const parts = [];
  for (let pos = 33; pos <= bytes.length - 12;) {
    const length = bytes.readUInt32BE(pos);
    const end = pos + length + 12;
    if (end > bytes.length) return false;
    const type = bytes.toString('ascii', pos + 4, pos + 8);
    if (type === 'IDAT') parts.push(bytes.subarray(pos + 8, end - 4));
    if (type === 'IEND') break;
    pos = end;
  }
  if (!parts.length) return false;
  let filtered;
  try {
    filtered = inflateSync(Buffer.concat(parts), { maxOutputLength: limit });
  } catch {
    return false;
  }
  if (filtered.length !== limit) return false;
  // PNG filters predict a channel only from earlier samples of the same
  // channel. An all-zero alpha plane therefore encodes to all zeroes with
  // any filter, and conversely. No color decoding or image rescaling is needed.
  for (let row = 0; row < filtered.length; row += stride) {
    if (filtered[row] > 4) return false;
    for (let alpha = row + channels; alpha < row + stride; alpha += channels) {
      if (filtered[alpha] !== 0) return false;
    }
  }
  return true;
}
