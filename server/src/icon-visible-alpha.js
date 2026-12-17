import { inflateSync } from 'node:zlib';

// Inspect bounded, non-interlaced 8-bit grayscale and RGB PNGs, with or without alpha.
// Any unsupported encoding is left to the existing image path.
export function isFullyTransparentPng(png) {
  return blankPng(png, false);
}

export function isUnrenderableIconPng(png) {
  return blankPng(png, true);
}

function blankPng(png, checkWhite) {
  if (!(png instanceof Uint8Array) || png.length < 45 || png.length > 36 * 1024) return false;
  const bytes = Buffer.from(png.buffer, png.byteOffset, png.byteLength);
  if (bytes.readUInt32BE(0) !== 0x89504e47 || bytes.readUInt32BE(4) !== 0x0d0a1a0a ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') return false;
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (width !== height || width < 16 || width > 96) return false;
  const color = bytes[25];
  const hasAlpha = color === 6 || color === 4;
  if (!hasAlpha && !checkWhite) return false;
  const channels = color === 6 ? 4 : color === 4 ? 2 : color === 2 ? 3 : color === 0 ? 1 : 0;
  if (!channels || bytes[24] !== 8 || bytes[26] || bytes[27] || bytes[28]) return false;
  const stride = 1 + width * channels;
  const limit = stride * height;

  const parts = [];
  for (let pos = 33; pos <= bytes.length - 12;) {
    const length = bytes.readUInt32BE(pos);
    const end = pos + length + 12;
    if (end > bytes.length) return false;
    const type = bytes.toString('ascii', pos + 4, pos + 8);
    if (['tRNS','iCCP','gAMA','cHRM','cICP','sBIT'].includes(type)) checkWhite = false;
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
  let zeroAlpha = hasAlpha;
  for (let row = 0; row < limit; row += stride) {
    if (filtered[row] > 4) return false;
    for (let i = row + channels; zeroAlpha && i < row + stride; i += channels)
      if (filtered[i] !== 0) zeroAlpha = false;
  }
  if (zeroAlpha) return true;
  if (!checkWhite) return false;
  // Match the browser's uniformly near-white opaque placeholder threshold.
  // Check original pixels, not resized or contrast-boosted display pixels.
  for (let row = 0; row < limit; row += stride) {
    const filter = filtered[row];
    for (let x = 0; x < stride - 1; x++) {
      const i = row + 1 + x;
      const left = x >= channels ? filtered[i-channels] : 0;
      const above = row ? filtered[i-stride] : 0;
      const upperLeft = row && x >= channels ? filtered[i-stride-channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = above;
      else if (filter === 3) predictor = (left + above) >> 1;
      else if (filter === 4) {
        const estimate = left + above - upperLeft;
        const a = Math.abs(estimate-left), b = Math.abs(estimate-above), c = Math.abs(estimate-upperLeft);
        predictor = a <= b && a <= c ? left : b <= c ? above : upperLeft;
      }
      filtered[i] += predictor;
      if (filtered[i] < (hasAlpha && x % channels === channels-1 ? 250 : 253)) return false;
    }
  }
  return true;
}
