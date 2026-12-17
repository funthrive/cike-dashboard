const SIZE = 48;
const ALPHA_FLOOR = 48;
const MIN_ZOOM = 0.78;
const MAX_ZOOM = 1.6;

export const nominalIconFit = { x: 0, y: 0, scale: MIN_ZOOM };

/** Center and size a logo by its visible content, not its transparent PNG padding. */
function fitIconDetails(pixels: Uint8ClampedArray, size: number) {
  // Only reinterpret a uniform white matte when all four edges strongly
  // agree, and a small graphic is visibly separated from those edges.
  // Preserve opaque white artwork, colored tiles and transparent artwork.
  const white = (i: number) => {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    return pixels[i + 3] >= 248 && Math.min(r, g, b) >= 245;
  };
  const at = (x: number, y: number) => (y * size + x) * 4;
  const whiteEdge = [0, 0, 0, 0];
  for (let n = 0; n < size; n++) {
    whiteEdge[0] += Number(white(at(n, 0)));
    whiteEdge[1] += Number(white(at(n, size - 1)));
    whiteEdge[2] += Number(white(at(0, n)));
    whiteEdge[3] += Number(white(at(size - 1, n)));
  }
  let matte = whiteEdge.every(n => n >= size * 0.94);
  if (matte) {
    let nonwhite = 0, left = size, top = size, right = 0, bottom = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = at(x, y);
      if (pixels[i + 3] < ALPHA_FLOOR || white(i)) continue;
      nonwhite++;
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x); bottom = Math.max(bottom, y);
    }
    const inset = Math.ceil(size * 0.12);
    matte = nonwhite >= size * size * 0.035 && left >= inset && top >= inset &&
      right < size - inset && bottom < size - inset;
  }
  // Ignore a stray semi-visible pixel in an otherwise empty row or column.
  const rows = new Uint8Array(size);
  const columns = new Uint8Array(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (pixels[at(x, y) + 3] >= ALPHA_FLOOR && (!matte || !white(at(x, y)))) {
        rows[y]++;
        columns[x]++;
      }
    }
  }
  const visible = (value: number) => value >= 2;
  const top = rows.findIndex(visible);
  let bottom = size - 1;
  while (bottom > top && !visible(rows[bottom])) bottom--;
  const left = columns.findIndex(visible);
  let right = size - 1;
  while (right > left && !visible(columns[right])) right--;
  if (top < 0 || left < 0) return nominalIconFit;
  const longest = Math.max(bottom - top + 1, right - left + 1) / size;
  const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, MIN_ZOOM / longest));
  return {
    x: (0.5 - (left + right + 1) / (2 * size)) * 100 * scale,
    y: (0.5 - (top + bottom + 1) / (2 * size)) * 100 * scale,
    scale,
    coverage: longest,
  };
}

export function fitIconAlpha(pixels: Uint8ClampedArray, size: number) {
  const { x, y, scale } = fitIconDetails(pixels, size);
  return { x, y, scale };
}

// A decoded file can still be a collector placeholder. Reject an empty
// canvas or a uniformly near-white square, but keep a white glyph on alpha,
// tiny valid marks and solid color artwork.
type IconFit = typeof nominalIconFit & { darkBackdrop?: true; coverage?: number };

export function fitRenderableIcon(pixels: Uint8ClampedArray, size: number, includeCoverage = false): IconFit | null {
  let visible = 0, white = 0, clear = 0, solid = 0, pale = 0;
  const count = size * size;
  for (let i = 0; i < count * 4; i += 4) {
    const alpha = pixels[i + 3];
    if (alpha < 8) { clear++; continue; }
    visible++;
    if (alpha >= 192) {
      solid++;
      const low = Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
      const high = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
      if (low >= 224 && high - low <= 24) pale++;
    }
    if (pixels[i + 3] >= 250 && Math.min(pixels[i],pixels[i + 1],pixels[i + 2]) >= 253) white++;
  }
  if (visible === 0 || white === count) return null;
  const fit: IconFit = includeCoverage ? fitIconDetails(pixels,size) : fitIconAlpha(pixels,size);
  // Apply a darker backing only to a pale, nearly monochrome glyph with
  // genuine transparency. Never recolor the artwork or opaque colored tiles.
  return clear >= count * .15 && solid >= 4 && pale >= solid * .9
    ? { ...fit, darkBackdrop: true }
    : fit;
}
const fits = new Map<string, IconFit | null>();

export function cachedIconFit(hash: string): IconFit | null {
  const known = fits.get(hash);
  return known === undefined ? nominalIconFit : known;
}

export function measureIconFit(hash: string, image: HTMLImageElement) {
  const previous = fits.get(hash);
  if (previous !== undefined) return previous;
  let result: ReturnType<typeof fitRenderableIcon>;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext('2d');
    if (!context || !image.naturalWidth || !image.naturalHeight) return nominalIconFit;
    const ratio = SIZE / Math.max(image.naturalWidth, image.naturalHeight);
    const w = image.naturalWidth * ratio;
    const h = image.naturalHeight * ratio;
    context.drawImage(image, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
    result = fitRenderableIcon(context.getImageData(0, 0, SIZE, SIZE).data, SIZE, true);
  } catch {
    // Canvas restrictions are not proof that the icon is blank. Don't cache.
    return nominalIconFit;
  }
  if (fits.size >= 240) fits.delete(fits.keys().next().value!);
  fits.set(hash, result);
  return result;
}
