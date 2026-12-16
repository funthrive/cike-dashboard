// Read-only reconstruction. Nothing here writes back to the sample tables.
// Intervals are [start,end). All comparisons use device time in ms.
import { screenRoutine } from './routine.js';
import { appKey, appLabel } from './apps.js';
import { iconIdentity } from './icon-identity.js';

export const HEARTBEAT_TTL = 180_000;
export const MOBILE_HOLD = 150_000; // Android reports changes and a 120s keepalive.
const HOUR = 3_600_000;

function readRows(db, sql, ...args) {
  const statement = db.prepare(sql);
  statement.setReturnArrays(true);
  return statement.all(...args);
}

function cadence(events, fallback) {
  // Keep historical days independent from later changes of PC sampling presets.
  const bins = new Map();
  let best = fallback,
    count = 4;
  for (let i = 1; i < events.length; i++) {
    const seconds = Math.round((events[i][0] - events[i - 1][0]) / 1000);
    if (seconds < 1 || seconds > 60) continue;
    const n = 1 + (bins.get(seconds) ?? 0);
    bins.set(seconds, n);
    if (n > count) {
      best = seconds * 1000;
      count = n;
    }
  }
  return best;
}

function deviceSpans(db, device, from, to, settings, screenTimes) {
  const pc = device.type === 'pc';
  // Read past both edges so midnight and selecting a smaller slice don't
  // truncate the last sample before the boundary or miss a nearby switch.
  const events = readRows(
    db,
    'SELECT ts,app,title FROM events WHERE device_id=? AND ts>=? AND ts<? ORDER BY ts,id',
    device.id,
    from - MOBILE_HOLD,
    to + MOBILE_HOLD
  );
  const beats = readRows(
    db,
    'SELECT ts,last_input_ms_ago,screen_on FROM heartbeats WHERE device_id=? AND ts>=? AND ts<? ORDER BY ts,id',
    device.id,
    from - HEARTBEAT_TTL,
    to
  );
  if (!pc)
    for (const [t, , on] of beats) {
      if (on && t >= from) screenTimes.push(t);
    }
  const spans = [];
  if (!events.length) return spans;
  const tail = pc ? cadence(events, settings.pc_sample_ms) : MOBILE_HOLD;
  const tolerance = pc ? Math.max(3500, tail * 2) : MOBILE_HOLD;
  let h = -1,
    lastOff = -Infinity;
  for (let i = 0; i < events.length; i++) {
    const [ts, app, title] = events[i];
    if (ts >= to) break;
    const next = events[i + 1]?.[0] ?? Infinity;
    const end = Math.min(to, next - ts <= tolerance ? next : ts + tail);
    let t = Math.max(ts, from);
    while (t < end) {
      while (h + 1 < beats.length && beats[h + 1][0] <= t) {
        h++;
        if (!beats[h][2]) lastOff = beats[h][0];
      }
      const beat = beats[h];
      const fresh = beat && t < beat[0] + HEARTBEAT_TTL;
      const input = fresh && beat[1] != null ? beat[0] - beat[1] : null;
      const expires = input == null ? -Infinity : input + settings.away_threshold_ms;
      const until = Math.min(
        end,
        beats[h + 1]?.[0] ?? Infinity,
        fresh ? beat[0] + HEARTBEAT_TTL : Infinity,
        expires > t ? expires : Infinity
      );
      // A locked screen ends the old activity. Don't revive it just because
      // another heartbeat later reports an unlocked screen.
      if (lastOff < ts && (!fresh || beat[2])) {
        const idle = expires <= t;
        const prev = spans.at(-1);
        if (
          prev &&
          prev.end === t &&
          prev.app === app &&
          prev.title === title &&
          prev.input === input &&
          prev.idle === idle
        ) {
          prev.end = until;
        } else {
          spans.push({
            start: t,
            end: until,
            app,
            title,
            device: device.id,
            deviceName: device.name || device.id,
            deviceType: device.type,
            input,
            idle,
          });
        }
      }
      t = until;
    }
  }
  return spans;
}

function append(out, span, role, start, end) {
  const prev = out.at(-1);
  if (!span) {
    if (prev?.kind === 'away' && prev.end === start) prev.end = end;
    else out.push({ kind: 'away', start, end });
    return;
  }
  const age = span.input == null ? null : Math.max(0, end - span.input);
  if (
    prev &&
    prev.end === start &&
    prev.device === span.device &&
    prev.app === span.app &&
    prev.title === span.title &&
    prev.idle === span.idle &&
    prev.role === role
  ) {
    prev.end = end;
    prev.inputAge = age;
  } else {
    out.push({
      start,
      end,
      kind: 'activity',
      role,
      device: span.device,
      deviceName: span.deviceName,
      deviceType: span.deviceType,
      app: span.app,
      appLabel: appLabel(span.app),
      title: span.title,
      idle: span.idle,
      inputAge: age,
    });
  }
}

export function combine(lanes, from, to) {
  const pointers = lanes.map(() => 0);
  const primary = [],
    secondary = lanes.map(() => []);
  let t = from;
  while (t < to) {
    let next = to,
      winner = null;
    const active = [];
    for (let i = 0; i < lanes.length; i++) {
      const lane = lanes[i];
      while (pointers[i] < lane.length && lane[pointers[i]].end <= t) pointers[i]++;
      const span = lane[pointers[i]];
      if (!span) continue;
      if (span.start > t) {
        next = Math.min(next, span.start);
        continue;
      }
      next = Math.min(next, span.end);
      active.push([i, span]);
      if (!winner || (span.input ?? -Infinity) > (winner.input ?? -Infinity)) winner = span;
    }
    append(primary, winner, 'primary', t, next);
    for (const [i, span] of active) {
      if (span !== winner) append(secondary[i], span, 'secondary', t, next);
    }
    t = next;
  }
  return primary.concat(...secondary).sort((a, b) => a.start - b.start);
}

function deviceTime(map, s) {
  let row = map.get(s.device);
  if (!row) {
    row = {
      id: s.device,
      name: s.deviceName || s.device,
      type: s.deviceType || 'unknown',
      rawMs: 0,
      rawForegroundMs: 0,
      ms: 0,
      foregroundMs: 0,
    };
    map.set(s.device, row);
  }
  const dt = s.end - s.start;
  row.rawForegroundMs += dt;
  if (!s.idle) row.rawMs += dt;
  if (s.role === 'primary') {
    row.foregroundMs += dt;
    if (!s.idle) row.ms += dt;
  }
}

// Input is sorted by start. Compute a separate union for each app across
// devices. Counting only primary slices below also de-duplicates *different*
// apps. These two quantities must not be confused when explaining an overlap.
function extendUnion(union, start, end) {
  union.ms += Math.max(0, end - Math.max(start, union.end));
  union.end = Math.max(union.end, end);
}

export function summarize(segments, from, to) {
  let activeMs = 0,
    foregroundMs = 0;
  const apps = new Map(),
    devices = new Map();
  const hourly = Array.from({ length: Math.ceil((to - from) / HOUR) }, () => ({ activeMs: 0, foregroundMs: 0 }));
  for (const s of segments) {
    if (s.kind !== 'activity') continue;
    const dt = s.end - s.start;
    const key = appKey(s.app);
    let a = apps.get(key);
    if (!a) {
      a = {
        app: s.app,
        key,
        label: s.appLabel || appLabel(s.app),
        ms: 0,
        foregroundMs: 0,
        devices: new Map(),
        titles: new Map(),
        activeUnion: { ms: 0, end: from },
        frontUnion: { ms: 0, end: from },
      };
      apps.set(key, a);
    }
    deviceTime(devices, s);
    deviceTime(a.devices, s);
    const iconRaw = iconIdentity(s.app);
    for (const iconScope of [a, a.devices.get(s.device)]) {
      if (!Object.hasOwn(iconScope,'iconSourceRaw')) iconScope.iconSourceRaw = s.app;
      else if (iconIdentity(iconScope.iconSourceRaw) !== iconRaw) iconScope.iconSourceRaw = null;
    }
    extendUnion(a.frontUnion, s.start, s.end);
    if (!s.idle) extendUnion(a.activeUnion, s.start, s.end);
    if (s.role !== 'primary') continue;
    foregroundMs += dt;
    a.foregroundMs += dt;
    if (!s.idle) {
      activeMs += dt;
      a.ms += dt;
    }
    if (s.title) a.titles.set(s.title, (a.titles.get(s.title) ?? 0) + dt);
    for (let i = Math.floor((s.start - from) / HOUR); i < hourly.length; i++) {
      const start = from + i * HOUR;
      if (start >= s.end) break;
      const n = Math.min(start + HOUR, s.end) - Math.max(start, s.start);
      hourly[i].foregroundMs += n;
      if (!s.idle) hourly[i].activeMs += n;
    }
  }
  const list = [...apps.values()]
    .sort((a, b) => b.ms - a.ms || b.foregroundMs - a.foregroundMs || b.frontUnion.ms - a.frontUnion.ms)
    .map(({ titles, devices, activeUnion, frontUnion, ...a }) => {
      let topTitle = '',
        largest = 0;
      for (const [title, n] of titles)
        if (n > largest) {
          largest = n;
          topTitle = title;
        }
      return {
        ...a,
        topTitle,
        devices: [...devices.values()],
        uniqueMs: activeUnion.ms,
        uniqueForegroundMs: frontUnion.ms,
      };
    });
  return {
    from,
    to,
    activeMs,
    foregroundMs,
    idleMs: foregroundMs - activeMs,
    unobservedMs: to - from - foregroundMs,
    awayMs: to - from - activeMs,
    apps: list,
    devices: [...devices.values()],
    hourly,
  };
}

export function review(db, settings, from, to) {
  const devices = db.prepare('SELECT id,type,name FROM devices ORDER BY first_seen,id').all();
  const screens = [];
  const lanes = devices.map((d) => deviceSpans(db, d, from, to, settings, screens));
  const segments = combine(lanes, from, to);
  const steps =
    db
      .prepare(
        `SELECT value FROM health_samples WHERE metric='steps' AND ts>=? AND ts<?
    AND value IS NOT NULL AND (extra IS NULL OR extra NOT LIKE '%"probe":true%')
    ORDER BY ts DESC,id DESC LIMIT 1`
      )
      .get(from, to)?.value ?? null;
  return {
    segments,
    summary: {
      ...summarize(segments, from, to),
      steps,
      thresholdMs: settings.away_threshold_ms,
      routine: screenRoutine(screens, from, to),
    },
  };
}
