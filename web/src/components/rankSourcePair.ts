import type { DeviceTime } from './DeviceTime';

// A group may contain different native artwork. Only show a pair of exact
// device matches, never one device's artwork as the whole group's logo.
export function rankSourcePair(devices: DeviceTime[] | undefined): [string, string] | null {
  const ordered = (devices ?? []).slice().sort((a, b) => b.foregroundMs - a.foregroundMs);
  let first: string | undefined;
  for (const { icon } of ordered) {
    if (!icon || !/^[a-f0-9]{64}$/.test(icon)) continue;
    if (!first) first = icon;
    else if (first !== icon) return [first, icon];
  }
  return null;
}
