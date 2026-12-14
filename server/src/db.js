import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { COMMS_PROCESSES } from './comms.js';
import { isLocationPrivacySetting, migrateLocationSchema, recordLocationPrivacy } from './location-ingest.js';

export const db = new DatabaseSync(config.dataFile);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA cache_size = -8000;
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'unknown',
  name TEXT NOT NULL DEFAULT '',
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS app_icons (
  device_id TEXT NOT NULL,
  app_key TEXT NOT NULL,
  raw_app TEXT NOT NULL,
  hash TEXT NOT NULL,
  png BLOB NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(device_id,app_key)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_app_icon_hash ON app_icons(hash);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  app TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_events_device_ts ON events(device_id, ts);
CREATE TABLE IF NOT EXISTS heartbeats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  last_input_ms_ago INTEGER,
  screen_on INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_hb_device_ts ON heartbeats(device_id, ts);
CREATE TABLE IF NOT EXISTS notifies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  ts INTEGER NOT NULL,
  app TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifies_device_ts ON notifies(device_id, ts);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS presence (
  device_id TEXT PRIMARY KEY,
  apps TEXT NOT NULL DEFAULT '[]',
  ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS health_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  ts INTEGER NOT NULL,
  value REAL,
  extra TEXT
);
CREATE INDEX IF NOT EXISTS idx_health_metric_ts ON health_samples(device_id, metric, ts);
CREATE TABLE IF NOT EXISTS locations (
  device_id TEXT PRIMARY KEY,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  acc REAL,
  datum TEXT NOT NULL DEFAULT 'wgs84',
  ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS location_track (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  acc REAL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_track_device_ts ON location_track(device_id, ts);
CREATE INDEX IF NOT EXISTS idx_track_ts ON location_track(ts);
CREATE TABLE IF NOT EXISTS device_cmds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  cmd TEXT NOT NULL,
  args TEXT,
  created_ts INTEGER NOT NULL,
  picked_ts INTEGER,
  done_ts INTEGER,
  result TEXT
);
CREATE INDEX IF NOT EXISTS idx_cmds_device ON device_cmds(device_id, done_ts);
CREATE TABLE IF NOT EXISTS ai_state (
  device_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'idle',
  tps REAL,
  payload TEXT NOT NULL,
  ts INTEGER NOT NULL
);
`);

migrateLocationSchema(db);

// 健康通道只收手机自带计步传感器的步数。属主 2026-11-07 决定删除心率、睡眠、压力、血氧等健康数据，
// 其他指标在写入侧直接丢弃，读侧也不再返回。
export const HEALTH_METRICS = new Set(['steps']);

export const DEFAULT_SETTINGS = {
  retention_days: 0,
  stealth: false,
  stealth_schedule: null,
  blacklist: [],
  away_threshold_ms: 180_000,
  hard_timeout_ms: 900_000,
  member_see_live: false,
  member_see_history: false,
  refresh_seconds: 5,
  pc_sample_ms: 1_000,
  pc_upload_ms: 3_000,
  pc_comms_visible: false,
  pc_comms_apps: COMMS_PROCESSES,
  location_visible: false,
  location_source: null,
  phone_location_ms: 300_000,
  location_motion_fast_ms: 10_000,
  location_motion_hold_ms: 180_000,
  health_interval_min: 30,
};

let settingsCache = null;

export function getSettings() {
  if (settingsCache) return { ...settingsCache };
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    try {
      s[r.key] = JSON.parse(r.value);
    } catch {
      /* ignore bad row */
    }
  }
  settingsCache = s;
  // 浅拷贝返回：调用方顶层改动不污染缓存（嵌套对象与优化前共享，现有调用方均只读）
  return { ...s };
}

export function setSetting(key, value) {
  updateSettings({ [key]: value });
}

export function updateSettings(changes) {
  const update = db.prepare(
    'INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
  );
  db.exec('SAVEPOINT save_settings');
  try {
    for (const [key, value] of Object.entries(changes)) update.run(key, JSON.stringify(value));
    settingsCache = null;
    if (Object.keys(changes).some(isLocationPrivacySetting)) recordLocationPrivacy(db, getSettings());
    db.exec('RELEASE save_settings');
  } catch (error) {
    settingsCache = null;
    db.exec('ROLLBACK TO save_settings; RELEASE save_settings');
    throw error;
  }
}

export function upsertDevice(id, type, name, now = Date.now()) {
  db.prepare(
    `
    INSERT INTO devices(id, type, name, first_seen, last_seen) VALUES(?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      last_seen = excluded.last_seen,
      type = CASE WHEN excluded.type != 'unknown' THEN excluded.type ELSE devices.type END,
      name = CASE WHEN excluded.name != '' THEN excluded.name ELSE devices.name END
  `
  ).run(id, type ?? 'unknown', name ?? '', now, now);
}

// 首次升级无法还原未知历史：用当前策略作为保守基线，以后逐次记录隐私开关变化。
recordLocationPrivacy(db, getSettings(), Date.now(), true);
