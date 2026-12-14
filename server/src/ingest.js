import { weatherSnapshots } from './weather-runtime.js';
import { storeIcons } from './app-icons.js';
import { db, getSettings, upsertDevice, HEALTH_METRICS } from './db.js';
import { stealthActive, isBlacklisted } from './util.js';
import { getRegistry } from './devices.js';
import { appLabel } from './apps.js';
import { createLocationIngest } from './location-ingest.js';

const ingestLocations = createLocationIngest(db);

// 调试命令白名单（服务器管理端下发，采集端固定动词执行；结果回传落 device_cmds）
export const CMD_WHITELIST = new Set(['locate', 'status']);

async function deviceAuth(req, reply) {
  const id = req.headers['x-device-id'];
  const key = req.headers['x-device-key'];
  const entry = id != null ? getRegistry()[String(id)] : null;
  if (!id || !key || !entry || entry.key !== key) {
    return reply.code(401).send({ error: 'bad device credentials' });
  }
  req.deviceId = String(id);
}

// Exact retransmissions are harmless, including a retry after a lost response.
// Use the existing device/time indexes without rewriting or deduplicating history.
const insert = {
  sample: db.prepare(`INSERT INTO events(device_id,ts,app,title)
    SELECT $device,$ts,$app,$title WHERE NOT EXISTS
    (SELECT 1 FROM events WHERE device_id=$device AND ts=$ts AND app=$app AND title=$title)`),
  notify: db.prepare(`INSERT INTO notifies(device_id,ts,app)
    SELECT $device,$ts,$app WHERE NOT EXISTS
    (SELECT 1 FROM notifies WHERE device_id=$device AND ts=$ts AND app=$app)`),
  steps: db.prepare(`INSERT INTO health_samples(device_id,metric,ts,value,extra)
    SELECT $device,'steps',$ts,$value,$extra WHERE NOT EXISTS
    (SELECT 1 FROM health_samples WHERE device_id=$device AND metric='steps' AND ts=$ts
      AND value IS $value AND extra IS $extra)`),
};
const policyAt = db.prepare(
  'SELECT policy FROM location_privacy_history WHERE effective_ts<=? ORDER BY effective_ts DESC LIMIT 1'
);

function saveBatch(req, reply, kind) {
  const b = req.body ?? {};
  const batch = kind === 'notify' ? b.notifies : b.samples;
  if (!Array.isArray(batch)) return reply.code(400).send({ error: '缺少样本数组' });
  if (batch.length > 1000) return reply.code(413).send({ error: '请分批上传，每批最多 1000 条', received: 0 });
  const settings = getSettings();
  const hidden = stealthActive(settings);
  const result = { ok: true, received: batch.length, saved: 0, duplicates: 0, private: 0, invalid: 0 };
  const observed = new Set();
  db.exec('SAVEPOINT save_batch');
  try {
    for (const item of batch) {
      const ts = Math.round(Number(item?.ts));
      if (!Number.isSafeInteger(ts) || ts <= 0 || ts > Date.now() + 120_000) {
        result.invalid++;
        continue;
      }
      const row = { device: req.deviceId, ts };
      if (kind === 'steps') {
        if (!HEALTH_METRICS.has(item.metric)) {
          result.invalid++;
          continue;
        }
        row.value = item.value == null || !Number.isFinite(Number(item.value)) ? null : Number(item.value);
        row.extra = item.extra == null ? null : JSON.stringify(item.extra).slice(0, 4000);
      } else {
        const app = String(item.app ?? '').slice(0, kind === 'sample' ? 200 : 120);
        if (!app) {
          result.invalid++;
          continue;
        }
        const policy = policyAt.get(ts);
        if (
          hidden ||
          app === '__hidden__' ||
          isBlacklisted(settings, app) ||
          stealthActive(policy ? JSON.parse(policy.policy) : settings, new Date(ts))
        ) {
          result.private++;
          continue;
        }
        row.app = app;
        if (kind === 'sample') observed.add(app);
        if (kind === 'sample') row.title = String(item.title ?? '').slice(0, 500);
      }
      if (insert[kind].run(row).changes) result.saved++;
      else result.duplicates++;
    }
    upsertDevice(req.deviceId, b.type, b.name);
    if (kind === 'sample' && Array.isArray(b.icons)) result.icons = storeIcons(req.deviceId, b.icons, observed);
    db.exec('RELEASE save_batch');
    return result;
  } catch (error) {
    db.exec('ROLLBACK TO save_batch; RELEASE save_batch');
    throw error;
  }
}

export async function registerIngest(app, { weatherStore = weatherSnapshots } = {}) {
  // One-time backfill for previously used applications on this same device.
  app.post('/api/ingest/icons', { preHandler: deviceAuth, bodyLimit: 450 * 1024 }, async (req, reply) => {
    const icons = req.body?.icons;
    if (!Array.isArray(icons) || icons.length > 8) return reply.code(400).send({ error: '每批最多 8 个图标' });
    const observed = new Set(
      db
        .prepare(
          `SELECT DISTINCT app FROM
      (SELECT app FROM events WHERE device_id=? ORDER BY ts DESC LIMIT 100000)`
        )
        .all(req.deviceId)
        .map((x) => x.app)
    );
    return { ok: true, icons: storeIcons(req.deviceId, icons, observed) };
  });

  // Existing clients treat HTTP success as acknowledgement of the entire buffer.
  // Accept both deployed buffer sizes (Windows 1000, Android 500); never accept a prefix.
  app.post('/api/ingest/sample', { preHandler: deviceAuth, bodyLimit: 6 * 1024 * 1024 }, (req, reply) =>
    saveBatch(req, reply, 'sample')
  );

  app.post('/api/ingest/heartbeat', { preHandler: deviceAuth }, async (req, reply) => {
    const b = req.body ?? {};
    const now = Date.now();
    const incoming = Math.round(Number(b.ts));
    const ts = Number.isSafeInteger(incoming) && incoming > 0 && incoming <= now + 120_000 ? incoming : now;
    const lastInput =
      b.lastInputMsAgo == null || !Number.isFinite(Number(b.lastInputMsAgo))
        ? null
        : Math.max(0, Math.round(Number(b.lastInputMsAgo)));
    const screenOn = b.screenOn === false ? 0 : 1;
    db.prepare('INSERT INTO heartbeats(device_id, ts, last_input_ms_ago, screen_on) VALUES(?, ?, ?, ?)').run(
      req.deviceId,
      ts,
      lastInput,
      screenOn
    );
    upsertDevice(req.deviceId, b.type, b.name);
    // 心跳顺带上报「正在运行的联系软件」（电脑端）；隐身时不记录
    const comms = Array.isArray(b.comms) ? b.comms.slice(0, 30) : null;
    if (comms) {
      const s = getSettings();
      const allowed = new Set(s.pc_comms_apps ?? []);
      if (!stealthActive(s) && allowed.size) {
        const clean = [...new Set(comms.map((x) => String(x).trim().toLowerCase()).filter((x) => allowed.has(x)))];
        db.prepare(
          'INSERT INTO presence(device_id, apps, ts) VALUES(?, ?, ?) ON CONFLICT(device_id) DO UPDATE SET apps = excluded.apps, ts = excluded.ts'
        ).run(req.deviceId, JSON.stringify(clean), ts);
      }
    }
    // 成功持久化才确认队列；隐私丢弃/永久无效也显式确认，避免未来补传。
    const locationResult = ingestLocations({
      deviceId: req.deviceId,
      body: b,
      settings: getSettings(),
      heartbeatTs: ts,
    });
    if (locationResult.locStats?.stored > 0 || (b.loc && b.locs?.length === 0)) {
      try { weatherStore.request('collection', req.deviceId); }
      catch { req.log.warn('[weather] collection update deferred'); }
    }
    // 调试命令搭心跳顺风车：有排队命令就在响应里捎回（零新增请求，延迟=上传间隔）
    const pending = db
      .prepare('SELECT id, cmd, args FROM device_cmds WHERE device_id = ? AND done_ts IS NULL ORDER BY id LIMIT 1')
      .get(req.deviceId);
    if (pending) {
      db.prepare('UPDATE device_cmds SET picked_ts = ? WHERE id = ? AND picked_ts IS NULL').run(
        Date.now(),
        pending.id
      );
      let args = null;
      try {
        args = pending.args ? JSON.parse(pending.args) : null;
      } catch {}
      return { ok: true, ...locationResult, cmd: { id: pending.id, cmd: pending.cmd, args } };
    }
    return { ok: true, ...locationResult };
  });

  app.post('/api/ingest/notify', { preHandler: deviceAuth }, (req, reply) => saveBatch(req, reply, 'notify'));

  app.post('/api/ingest/health', { preHandler: deviceAuth }, (req, reply) => saveBatch(req, reply, 'steps'));

  // AI 速度遥测（ai-bridge 上报）：存最新快照，参考 locations 的 per-device upsert 模式
  app.post('/api/ingest/ai', { preHandler: deviceAuth }, async (req, reply) => {
    if (stealthActive(getSettings())) return { ok: true }; // 隐身：不落库（与 locations 同口径）
    const b = req.body ?? {};
    const status = ['generating', 'tool', 'idle'].includes(b.status) ? b.status : 'idle';
    const tps = Number.isFinite(Number(b.tps)) ? Number(b.tps) : null;
    const t = b.today && typeof b.today === 'object' ? b.today : {};
    const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : 0);
    const sessions = (Array.isArray(b.sessions) ? b.sessions : [])
      .slice(0, 8)
      .map((s) => ({
        title: String(s?.title ?? '').slice(0, 120),
        status: ['generating', 'tool', 'idle'].includes(s?.status) ? s.status : 'idle',
        tps: Number.isFinite(Number(s?.tps)) ? Number(s.tps) : null,
        out_today: num(s?.out_today),
        last_age_s: Number.isFinite(Number(s?.last_age_s)) ? Math.round(Number(s?.last_age_s)) : null,
      }))
      .filter((s) => s.title);
    const payload = {
      ts: Number.isFinite(Number(b.ts)) ? Math.round(Number(b.ts)) : Date.now(),
      status,
      tps,
      today: {
        requests: num(t.requests),
        total_tokens: num(t.total_tokens),
        input_tokens: num(t.input_tokens),
        cache_read_tokens: num(t.cache_read_tokens),
        output_tokens: num(t.output_tokens),
        avg_tok_s: Number.isFinite(Number(t.avg_tok_s)) ? Number(t.avg_tok_s) : 0,
      },
      sessions,
    };
    db.prepare(
      'INSERT INTO ai_state(device_id, status, tps, payload, ts) VALUES(?, ?, ?, ?, ?) ON CONFLICT(device_id) DO UPDATE SET status = excluded.status, tps = excluded.tps, payload = excluded.payload, ts = excluded.ts'
    ).run(req.deviceId, status, tps, JSON.stringify(payload), payload.ts);
    return { ok: true };
  });
  // 调试命令：设备轮询拉取（无长连接，零常驻推送）
  app.get('/api/agent/cmd', { preHandler: deviceAuth }, async (req) => {
    const row = db
      .prepare('SELECT id, cmd, args FROM device_cmds WHERE device_id = ? AND done_ts IS NULL ORDER BY id LIMIT 1')
      .get(req.deviceId);
    if (!row) return { cmd: null };
    db.prepare('UPDATE device_cmds SET picked_ts = ? WHERE id = ? AND picked_ts IS NULL').run(Date.now(), row.id);
    let args = null;
    try {
      args = row.args ? JSON.parse(row.args) : null;
    } catch {}
    return { id: row.id, cmd: row.cmd, args };
  });

  app.post('/api/agent/cmd/result', { preHandler: deviceAuth }, async (req) => {
    const b = req.body ?? {};
    const id = Math.round(Number(b.id) || 0);
    if (!id) return { ok: false };
    db.prepare('UPDATE device_cmds SET done_ts = ?, result = ? WHERE id = ? AND device_id = ?').run(
      Date.now(),
      String(b.result ?? '').slice(0, 2000),
      id,
      req.deviceId
    );
    return { ok: true };
  });

  app.get('/api/agent/config', { preHandler: deviceAuth }, async (req) => {
    const s = getSettings();
    // 电脑端用独立频率（pc_sample_ms/pc_upload_ms），手机端维持原值不受影响
    const hinted = String(req.headers['x-device-type'] ?? '') === 'pc';
    const row = db.prepare('SELECT type FROM devices WHERE id = ?').get(req.deviceId);
    const isPc = hinted || row?.type === 'pc';
    return {
      blacklist: s.blacklist,
      appIconsEnabled: !stealthActive(s),
      stealth: stealthActive(s),
      sampleIntervalMs: isPc ? s.pc_sample_ms : 10_000,
      uploadIntervalMs: isPc ? s.pc_upload_ms : 30_000,
      configRefreshMs: 300_000,
      commsApps: s.pc_comms_apps ?? [],
      locationIntervalMs: s.phone_location_ms,
      locationMotionFastMs: s.location_motion_fast_ms,
      locationMotionHoldMs: s.location_motion_hold_ms,
      cmdPollMs: 30_000,
      // 健康模拟器守护进程的采集间隔（分钟），改动最迟 5 分钟生效
      healthIntervalMin: Math.min(720, Math.max(5, Math.round(Number(s.health_interval_min) || 30))),
    };
  });
}
