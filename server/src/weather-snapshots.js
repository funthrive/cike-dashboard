import { createHash } from 'node:crypto';
import { weatherGrid } from './weather-lookup.js';

const KEEP_CURRENT_MS = 60 * 60_000;
const REFRESH_MS = 15 * 60_000;
const FAILURE_COOLDOWN_MS = 25_000;
const EMPTY = Object.freeze({ weather: null, previous: null, revision: null });

const gridId = (grid) => grid && createHash('sha256').update(grid.key).digest('hex');
const numIn = (x, min, max) => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;

function weatherFields(value) {
  const w = value?.weather;
  if (!w || !Number.isInteger(w.code) || !numIn(w.code, 200, 804) ||
      !numIn(w.clouds, 0, 100) || !numIn(w.windMs, 0, 150)) return null;
  const city = typeof w.city === 'string' && w.city.trim().length <= 40 && !/[\p{Cc}\p{Cf}]/u.test(w.city)
    ? w.city.trim() || null : null;
  const s = w.solar;
  const solar = Number.isSafeInteger(s?.sunrise) && Number.isSafeInteger(s?.sunset) &&
    s.sunrise > 0 && s.sunset > s.sunrise && s.sunset - s.sunrise < 86_400_000
    ? { sunrise:s.sunrise, sunset:s.sunset } : null;
  const source = ['qweather','amap','openweather'].includes(w.source) ? w.source : null;
  const credits = w.attributions;
  if (source === 'qweather' && (!Array.isArray(credits) || credits.length > 12 ||
    credits.some(x=>typeof x!=='string'||!x.trim()||x.length>500||/[\p{Cc}\p{Cf}]/u.test(x)))) return null;
  return { city, code:w.code, clouds:w.clouds, windMs:w.windMs, solar,
    ...(source ? { source } : {}), ...(source === 'qweather' ? {attributions:[...new Set(credits)]} : {}) };
}

// Exactly two durable slots by schema. Refresh failures never rotate them.
export function createWeatherSnapshots({ db, getFix, lookup, now = Date.now, refreshMs = () => REFRESH_MS, attemptMs = () => FAILURE_COOLDOWN_MS, globalThrottle = false, onError = () => {} }) {
  db.exec(`CREATE TABLE IF NOT EXISTS weather_snapshots (
    slot INTEGER PRIMARY KEY CHECK(slot IN (1,2)),
    revision INTEGER NOT NULL, checked_at INTEGER NOT NULL,
    grid_id TEXT NOT NULL, payload TEXT NOT NULL
  ) WITHOUT ROWID`);
  const select = db.prepare('SELECT revision,checked_at,grid_id,payload FROM weather_snapshots WHERE slot=?');
  const put = db.prepare(`INSERT INTO weather_snapshots(slot,revision,checked_at,grid_id,payload)
    VALUES(?,?,?,?,?) ON CONFLICT(slot) DO UPDATE SET
      revision=excluded.revision,checked_at=excluded.checked_at,grid_id=excluded.grid_id,payload=excluded.payload`);
  const touch = db.prepare('UPDATE weather_snapshots SET checked_at=? WHERE slot=1');
  let task = null;
  let pending = null;
  let lastAttempt = null;
  function target(sourceDevice) {
    const fix = getFix(now());
    if (!fix || (sourceDevice && fix.device_id !== sourceDevice)) return null;
    const id = gridId(weatherGrid(fix, now()));
    return id ? { fix, id } : null;
  }
  function read() {
    const t = target();
    const latest = select.get(1);
    if (!t || !latest || latest.grid_id !== t.id || now() - latest.checked_at > KEEP_CURRENT_MS) return EMPTY;
    const prev = select.get(2);
    return { weather:JSON.parse(latest.payload),
      previous:prev?.grid_id === t.id ? JSON.parse(prev.payload) : null, revision:latest.revision };
  }
  function save(id, value) {
    const ts = now();
    const payload = JSON.stringify(value);
    db.exec('SAVEPOINT weather_snapshot');
    try {
      const old = select.get(1);
      if (old?.grid_id === id && old.payload === payload) touch.run(ts);
      else {
        if (old) put.run(2, old.revision, old.checked_at, old.grid_id, old.payload);
        else db.exec('DELETE FROM weather_snapshots WHERE slot=2');
        put.run(1, (old?.revision ?? 0) + 1, ts, id, payload);
      }
      db.exec('RELEASE weather_snapshot');
    } catch (e) {
      db.exec('ROLLBACK TO weather_snapshot; RELEASE weather_snapshot');
      throw e;
    }
  }
  function request(trigger, device) {
    const t = target(device);
    if (!t) return false;
    const latest = select.get(1);
    const stamp = now();
    if (latest?.grid_id === t.id && stamp - latest.checked_at < refreshMs(stamp)) return false;
    if (task) {
      if (task.id !== t.id) pending = { trigger, device };
      return false;
    }
    if (lastAttempt && (globalThrottle || lastAttempt.id === t.id) && stamp - lastAttempt.stamp < attemptMs(stamp)) return false;
    lastAttempt = { id:t.id, stamp };
    const job = { id:t.id, promise:null };
    task = job;
    job.promise = Promise.resolve().then(async () => {
      // Nothing upstream if privacy has changed before the detached task runs.
      if (target()?.id !== t.id) return;
      const w = weatherFields(await lookup(t.fix));
      if (w && target()?.id === t.id) save(t.id, w);
    }).catch(onError).finally(() => {
      task = null;
      const next = pending;
      pending = null;
      if (next) request(next.trigger, next.device);
    });
    return true;
  }
  return { read, request, drain:async () => { while (task) await task.promise; } };
}
