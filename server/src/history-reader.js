import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { HEARTBEAT_TTL, MOBILE_HOLD, review } from './activity.js';
import { appKey, appLabel } from './apps.js';
import { cleanTrack, selectTrackDevice } from './track.js';

const DAY = 86_400_000;
const CACHE_TTL = 30 * 60_000;
const IDLE_TIMEOUT = 90_000;

// All SQL here is read-only. A worker only receives calculation parameters,
// never the server config, device registry or session secret.
function makeQueries(db) {
  function compute({ kind, settings, from, to }) {
    if (kind === 'apps') {
      // Sample each source independently. One-second PC samples must not push
      // the less frequently sampled phone and tablet out of the picker.
      const byApp = new Map();
      const recent = db.prepare(`SELECT app,MAX(ts) lastTs,COUNT(*) samples FROM
        (SELECT app,ts FROM events WHERE device_id=? ORDER BY ts DESC LIMIT 10000)
        GROUP BY app ORDER BY lastTs DESC LIMIT 250`);
      for (const d of db.prepare('SELECT id,name,type FROM devices ORDER BY last_seen DESC').all()) {
        for (const row of recent.all(d.id)) {
          const item = byApp.get(row.app) ?? {
            app: row.app,
            key: appKey(row.app),
            label: appLabel(row.app),
            lastTs: 0,
            samples: 0,
            sources: [],
          };
          item.lastTs = Math.max(item.lastTs, row.lastTs);
          item.samples += row.samples;
          item.sources.push({ id: d.id, type: d.type, name: d.name || d.id });
          byApp.set(row.app, item);
        }
      }
      return { apps: [...byApp.values()].sort((a, b) => b.lastTs - a.lastTs) };
    }
    if (kind === 'track') {
      const devices = new Map();
      const rows = db
        .prepare(
          `SELECT device_id, lat, lng, acc, spd, ts FROM location_track
        WHERE ts>=? AND ts<? ORDER BY ts`
        )
        .iterate(from, to);
      for (const row of rows) {
        if (!devices.has(row.device_id)) devices.set(row.device_id, []);
        devices.get(row.device_id).push(row);
      }
      const id = selectTrackDevice(devices, settings.location_source);
      const name = id && db.prepare('SELECT name FROM devices WHERE id=?').get(id)?.name;
      return {
        deviceName: name || id || '',
        ...cleanTrack(devices.get(id) || [], 1200, { sampleIntervalMs: settings.phone_location_ms }),
      };
    }
    if (kind === 'day') {
      const { summary } = review(db, settings, from, to);
      const { apps, activeMs, foregroundMs, idleMs, awayMs, unobservedMs } = summary;
      const value = {
        activeMs,
        foregroundMs,
        idleMs,
        awayMs,
        unobservedMs,
        apps: apps
          .filter((a) => a.foregroundMs > 0)
          .slice(0, 5)
          .map(({ app, label, ms, foregroundMs }) => ({ app, label, ms, foregroundMs })),
      };
      return value;
    }
    const data = review(db, settings, from, to);
    if (kind === 'summary') return data.summary;
    if (kind === 'timeline') return { from, to, segments: data.segments };
    return data;
  }
  return (job) => {
    db.exec('BEGIN');
    try {
      return compute(job);
    } finally {
      db.exec('ROLLBACK');
    }
  };
}

if (!isMainThread && workerData?.activityReadOnly) {
  const db = new DatabaseSync(workerData.path, { readOnly: true });
  db.exec('PRAGMA query_only=ON; PRAGMA cache_size=-8000; PRAGMA busy_timeout=2000');
  const query = makeQueries(db);
  parentPort.on('message', (job) => {
    if (job === null) {
      db.close();
      parentPort.close();
      return;
    }
    try {
      parentPort.postMessage({ value: query(job) });
    } catch (e) {
      parentPort.postMessage({ error: e.message });
    }
  });
}

// One lazy reader per Fastify instance. One day per job allows interactive
// requests to interleave with multi-day views. No persistent child service.
// Keep at most 32 small aggregate rows across idle worker restarts. Before
// serving a hit, look for late uploads using the integer primary key, not
// a second scan of the day's samples. The overlap covers both midnight edges.
export function createReader(path, db, idleTimeout = IDLE_TIMEOUT) {
  const reader = startReader(path, db, idleTimeout);
  const days = new Map();
  const lastIds = db?.prepare(`SELECT (SELECT max(id) FROM events) events,
    (SELECT max(id) FROM heartbeats) beats`);
  const newSamples = db?.prepare(`SELECT 1 FROM events WHERE id>? AND ts>=? AND ts<? LIMIT 1`);
  const newBeats = db?.prepare(`SELECT 1 FROM heartbeats WHERE id>? AND ts>=? AND ts<? LIMIT 1`);
  return {
    async read(job, signal) {
      const { kind, settings, from, to } = job;
      if (kind !== 'day' || to - from !== DAY || to > Date.now()) return reader.read(job, signal);
      const key = [from, to, settings.away_threshold_ms, settings.pc_sample_ms].join('/');
      const hit = days.get(key);
      if (
        hit &&
        Date.now() - hit.at < CACHE_TTL &&
        !newSamples?.get(hit.ids.events ?? 0, from - MOBILE_HOLD, to + MOBILE_HOLD) &&
        !newBeats?.get(hit.ids.beats ?? 0, from - HEARTBEAT_TTL, to)
      )
        return hit.value;
      const ids = lastIds?.get();
      const value = await reader.read(job, signal);
      if (days.size >= 32) days.delete(days.keys().next().value);
      days.set(key, { at: Date.now(), ids, value });
      return value;
    },
    close: reader.close,
  };
}

function startReader(path, db, idleTimeout) {
  if (path === ':memory:') return { read: makeQueries(db), close: async () => {} };
  let worker,
    timer,
    active,
    closed = false;
  const queue = [];
  function start() {
    const w = new Worker(new URL(import.meta.url), { workerData: { activityReadOnly: true, path } });
    worker = w;
    w.on('message', (msg) => {
      if (w !== worker || !active) return;
      if (msg.error) active.reject(new Error(msg.error));
      else active.resolve(msg.value);
      active = null;
      next();
    });
    const fail = (error) => {
      if (w !== worker) return;
      worker = null;
      clearTimeout(timer);
      active?.reject(error);
      active = null;
      for (const item of queue.splice(0)) item.reject(error);
    };
    w.on('error', fail);
    w.on('exit', (code) => fail(new Error('History reader exited (' + code + ')')));
  }
  function next() {
    if (active || closed) return;
    clearTimeout(timer);
    while (queue.length && queue[0].signal?.aborted) queue.shift().reject(new Error('Request closed'));
    if (queue.length) {
      if (!worker) start();
      active = queue.shift();
      worker.postMessage(active.job);
    } else if (worker) {
      timer = setTimeout(() => {
        worker.postMessage(null);
        worker = null;
      }, idleTimeout);
      timer.unref();
    }
  }
  return {
    read(job, signal) {
      if (closed || queue.length >= 32) {
        throw Object.assign(new Error('历史查询繁忙，请稍后重试'), { statusCode: 503 });
      }
      return new Promise((resolve, reject) => {
        queue.push({ job, signal, resolve, reject });
        next();
      });
    },
    async close() {
      closed = true;
      clearTimeout(timer);
      const error = new Error('History reader closing');
      for (const item of queue.splice(0)) item.reject(error);
      active?.reject(error);
      active = null;
      if (worker) {
        const w = worker;
        worker = null;
        await w.terminate();
      }
    },
  };
}
