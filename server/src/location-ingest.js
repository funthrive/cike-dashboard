import { createHash } from 'node:crypto';
import { stealthActive } from './util.js';

const MAX_BATCH = 200;
const MAX_AGE_MS = 7 * 86_400_000;
const FUTURE_SKEW_MS = 120_000;
const PRIVACY_KEYS = new Set(['stealth', 'stealth_schedule', 'phone_location_ms']);

// 只补列和索引：旧坐标、时间、坐标系均不改写，旧行的新元信息保持 NULL。
export function migrateLocationSchema(database) {
  const columns = {
    locations: { spd: 'REAL', fix_id: 'TEXT', src: 'TEXT', received_ts: 'INTEGER' },
    location_track: { fix_id: 'TEXT', datum: 'TEXT', src: 'TEXT', spd: 'REAL', received_ts: 'INTEGER' },
  };
  for (const [table, additions] of Object.entries(columns)) {
    const present = new Set(database.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
    for (const [column, type] of Object.entries(additions)) {
      if (!present.has(column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  }
  database.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_track_device_fix ON location_track(device_id, fix_id);
    CREATE TABLE IF NOT EXISTS location_privacy_history (
      effective_ts INTEGER PRIMARY KEY,
      policy TEXT NOT NULL
    );
  `);
}

export function isLocationPrivacySetting(key) {
  return PRIVACY_KEYS.has(key);
}

function privacyPolicy(settings) {
  const schedule = settings.stealth_schedule;
  return {
    stealth: !!settings.stealth,
    phone_location_ms: Number(settings.phone_location_ms) === 0 ? 0 : 1,
    stealth_schedule: schedule?.start && schedule?.end
      ? { start: String(schedule.start).slice(0, 5), end: String(schedule.end).slice(0, 5) }
      : null,
  };
}

// 仅保存三项隐私策略，不保存完整 settings；以后关闭隐身也不能补传隐身期间的位置。
export function recordLocationPrivacy(database, settings, now = Date.now(), seed = false) {
  const last = database.prepare('SELECT policy FROM location_privacy_history ORDER BY effective_ts DESC LIMIT 1').get();
  const policy = JSON.stringify(privacyPolicy(settings));
  if ((seed && last) || last?.policy === policy) return;
  database.prepare(`
    INSERT INTO location_privacy_history(effective_ts, policy) VALUES(?, ?)
    ON CONFLICT(effective_ts) DO UPDATE SET policy = excluded.policy
  `).run(seed ? 0 : now, policy);
}

function locationDisabled(settings, ts) {
  return Number(settings.phone_location_ms) === 0 || stealthActive(settings, new Date(ts));
}

function validId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 && value.trim().length > 0;
}

function numberValue(value, legacy) {
  if (typeof value === 'number') return value;
  if (legacy && typeof value === 'string' && value.trim()) return Number(value);
  return NaN;
}

function normalizeFix(raw, now, heartbeatTs, legacy) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const lat = numberValue(raw.lat, legacy);
  const lng = numberValue(raw.lng, legacy);
  const inputTs = numberValue(raw.fixTs, legacy);
  const fixTs = Math.round(legacy && (!Number.isFinite(inputTs) || inputTs <= 0) ? heartbeatTs : inputTs);
  const datum = raw.datum ?? (legacy ? 'wgs84' : null);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180 ||
      !Number.isSafeInteger(fixTs) || fixTs < now - MAX_AGE_MS || fixTs > now + FUTURE_SKEW_MS ||
      !['wgs84', 'gcj02'].includes(datum)) return null;
  let acc = raw.acc == null ? null : numberValue(raw.acc, legacy);
  let spd = raw.spd == null ? null : numberValue(raw.spd, legacy);
  if (legacy) {
    if (!Number.isFinite(acc) || acc < 0) acc = null;
    if (!Number.isFinite(spd) || spd < 0) spd = null;
  } else if ((acc != null && (!Number.isFinite(acc) || acc < 0)) ||
             (spd != null && (!Number.isFinite(spd) || spd < 0))) return null;
  const src = typeof raw.src === 'string' ? raw.src.slice(0, 80) : legacy ? 'legacy' : 'unknown';
  const id = validId(raw.id) ? raw.id : legacy
    ? `legacy:${createHash('sha256').update(JSON.stringify([fixTs, lat, lng, acc, datum, src])).digest('hex')}`
    : null;
  return id ? { id, lat, lng, acc, spd, datum, src, fixTs, legacy } : null;
}

// DB 注入便于纯内存验证。没有成功提交事务就不会返回确认；客户端必须保留未确认点。
export function createLocationIngest(database) {
  const insert = database.prepare(`
    INSERT INTO location_track(device_id, fix_id, lat, lng, acc, spd, datum, src, ts, received_ts)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id, fix_id) DO NOTHING
  `);
  const legacyExists = database.prepare(`
    SELECT 1 FROM location_track WHERE device_id = ? AND ts = ? AND lat = ? AND lng = ? AND fix_id IS NULL LIMIT 1
  `);
  const latest = database.prepare('SELECT ts, acc FROM locations WHERE device_id = ?');
  const upsertLatest = database.prepare(`
    INSERT INTO locations(device_id, lat, lng, acc, spd, datum, ts, fix_id, src, received_ts)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id) DO UPDATE SET lat = excluded.lat, lng = excluded.lng, acc = excluded.acc,
      spd = excluded.spd, datum = excluded.datum, ts = excluded.ts, fix_id = excluded.fix_id,
      src = excluded.src, received_ts = excluded.received_ts
  `);
  const privacyAt = database.prepare('SELECT policy FROM location_privacy_history WHERE effective_ts <= ? ORDER BY effective_ts DESC LIMIT 1');
  const fixExists = database.prepare('SELECT 1 FROM location_track WHERE device_id = ? AND fix_id = ?');

  return function ingestLocations({ deviceId, body, settings, now = Date.now(), heartbeatTs = now }) {
    // 新版历史由可靠队列提供；兼容 loc 只刷新当前位置，避免积压上传时显示旧位置。
    const batched = Array.isArray(body.locs);
    const rawPoints = batched ? body.locs.slice(0, MAX_BATCH) : body.loc ? [body.loc] : [];
    const ack = new Set();
    const stats = { stored: 0, duplicates: 0, invalid: 0, private: 0, excess: batched ? Math.max(0, body.locs.length - MAX_BATCH) : 0 };
    const fixes = [];
    const privateNow = locationDisabled(settings, now);
    const privateAtFix = (fix) => {
      const prior = privacyAt.get(fix.fixTs);
      const oldPolicy = prior ? JSON.parse(prior.policy) : null;
      return locationDisabled(settings, fix.fixTs) || (oldPolicy && locationDisabled(oldPolicy, fix.fixTs));
    };
    const updateCurrent = (fix) => {
      const current = latest.get(deviceId);
      const newer = !current || fix.fixTs > current.ts;
      const betterTie = current && fix.fixTs === current.ts && fix.acc != null && (current.acc == null || fix.acc < current.acc);
      const protectAccurate = current && current.acc != null && current.acc <= 50 &&
        now - current.ts <= 45_000 && fix.fixTs - current.ts <= 45_000 &&
        (fix.acc == null || fix.acc > Math.max(150, current.acc * 3));
      if ((newer || betterTie) && !protectAccurate) {
        upsertLatest.run(deviceId, fix.lat, fix.lng, fix.acc, fix.spd, fix.datum, fix.fixTs, fix.id, fix.src, now);
      }
    };

    database.exec('SAVEPOINT location_ingest');
    try {
      for (const raw of rawPoints) {
        const id = validId(raw?.id) ? raw.id : null;
        // 无法安全回显的 ID 不确认；合法 ID 的永久错误终止重试，避免坏点堵住队列。
        if (batched && !id) { stats.invalid++; continue; }
        if (privateNow) {
          stats.private++;
          if (id) ack.add(id);
          continue;
        }
        const fix = normalizeFix(raw, now, heartbeatTs, !batched);
        if (!fix) {
          stats.invalid++;
          if (id) ack.add(id);
          continue;
        }
        if (privateAtFix(fix)) {
          stats.private++;
          if (id) ack.add(id);
          continue;
        }
        fixes.push(fix);
      }
      // 乱序批次先按真实 fix 时刻处理，近期精确点能保护自己免受后续粗点覆盖。
      fixes.sort((a, b) => a.fixTs - b.fixTs);
      for (const fix of fixes) {
        const oldRow = fix.legacy && legacyExists.get(deviceId, fix.fixTs, fix.lat, fix.lng);
        const saved = !oldRow && Number(insert.run(deviceId, fix.id, fix.lat, fix.lng, fix.acc, fix.spd,
          fix.datum, fix.src, fix.fixTs, now).changes) > 0;
        if (saved) {
          stats.stored++;
          updateCurrent(fix);
        } else stats.duplicates++;
        if (batched || validId(body.loc?.id)) ack.add(fix.id);
      }
      if (batched && !privateNow && validId(body.loc?.id)) {
        const snapshot = normalizeFix(body.loc, now, heartbeatTs, false);
        if (snapshot && !privateAtFix(snapshot) && !fixExists.get(deviceId, snapshot.id)) updateCurrent(snapshot);
      }
      database.exec('RELEASE location_ingest');
      return { locAck: [...ack], locStats: stats };
    } catch (error) {
      database.exec('ROLLBACK TO location_ingest');
      database.exec('RELEASE location_ingest');
      throw error;
    }
  };
}
