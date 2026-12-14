const SIZE = 48;
const ALPHA_FLOOR = 48;
const MIN_ZOOM = 0.78;
const MAX_ZOOM = 1.6;

export const nominalIconFit = { x: 0, y: 0, scale: MIN_ZOOM };

/** Center and size a logo by its visible content, not its transparent PNG padding. */
export function fitIconAlpha(pixels: Uint8ClampedArray, size: number) {
  // Ignore a stray semi-visible pixel in an otherwise empty row or column.
  const rows = new Uint8Array(size);
  const columns = new Uint8Array(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (pixels[(y * size + x) * 4 + 3] >= ALPHA_FLOOR) {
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
  };
}

const fits = new Map<string, typeof nominalIconFit>();

export function cachedIconFit(hash: string) {
  return fits.get(hash) ?? nominalIconFit;
}

export function measureIconFit(hash: string, image: HTMLImageElement) {
  const previous = fits.get(hash);
  if (previous) return previous;
  let result = nominalIconFit;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const context = canvas.getContext('2d');
    if (context && image.naturalWidth && image.naturalHeight) {
      const ratio = SIZE / Math.max(image.naturalWidth, image.naturalHeight);
      const w = image.naturalWidth * ratio;
      const h = image.naturalHeight * ratio;
      context.drawImage(image, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
      result = fitIconAlpha(context.getImageData(0, 0, SIZE, SIZE).data, SIZE);
    }
  } catch {
    // Decorative icons still work if a browser doesn't provide canvas pixel reads.
  }
  if (fits.size >= 240) fits.delete(fits.keys().next().value!);
  fits.set(hash, result);
  return result;
}
