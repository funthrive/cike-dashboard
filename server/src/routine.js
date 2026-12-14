// Mobile screen observations only. A gap can also mean the device was offline.
const HOUR = 3_600_000;

export function screenRoutine(times, from, to) {
  if (!times.length) return { firstOn: null, lastOn: null, nap: null };
  times.sort((a, b) => a - b);
  const start = from + 11 * HOUR,
    end = Math.min(from + 14 * HOUR, to);
  let nap = null,
    last = start;
  for (const t of [...times, end]) {
    if (t <= start || t > end) continue;
    if (t - last >= HOUR / 2 && t - last > (nap ? nap.to - nap.from : 0)) {
      nap = { from: last, to: t, minutes: Math.round((t - last) / 60_000) };
    }
    last = t;
  }
  return { firstOn: times[0], lastOn: times.at(-1), nap };
}
