import { iconFor } from './app-icons.js';
import { db, getSettings } from './db.js';
import { appLabel } from './apps.js';
import { stealthActive, isBlacklisted } from './util.js';
import { HEARTBEAT_TTL, MOBILE_HOLD } from './activity.js';

// 主活动「已持续」：从当前应用的连续活动段起点算——同应用、间隔 ≤5 分钟不断段，
// 中间换过别的应用就算重新开始。让家人能看出"刚坐下还是忙了很久"。
const RUN_GAP_MS = 300_000;
const RUN_LOOKBACK_MS = 6 * 3_600_000;

function activityRunStart(deviceId, app, nowTs) {
  if (!app) return null;
  const rows = db
    .prepare('SELECT ts, app FROM events WHERE device_id = ? AND ts >= ? ORDER BY ts DESC LIMIT 22000')
    .iterate(deviceId, nowTs - RUN_LOOKBACK_MS);
  let start = null;
  for (const row of rows) {
    if (row.app !== app || (start != null && start - row.ts > RUN_GAP_MS)) break;
    start = row.ts;
  }
  return start;
}

export function currentStatus() {
  const s = getSettings();
  const now = Date.now();
  const devices = db.prepare('SELECT * FROM devices ORDER BY first_seen').all();
  const latestNotify = db.prepare(
    'SELECT app,ts FROM notifies WHERE device_id=? AND ts>? ORDER BY ts DESC LIMIT 1'
  );
  // 联系软件在线：隐身或管理员关掉开关时不展示；超过 2 分钟没刷新视为过期
  const showComms = s.pc_comms_visible !== false && !stealthActive(s);
  const presence = new Map();
  if (showComms) {
    for (const r of db.prepare('SELECT device_id, apps, ts FROM presence WHERE ts > ?').all(now - 120_000)) {
      try {
        const labels = [
          ...new Set(
            JSON.parse(r.apps)
              .filter((x) => !isBlacklisted(s, x))
              .map((x) => appLabel(x))
          ),
        ];
        if (labels.length) presence.set(r.device_id, labels);
      } catch {
        /* 忽略坏行 */
      }
    }
  }
  const stealth = stealthActive(s);
  // 今日步数（手机自带传感器通道，metric=steps）：隐身时不展示；取每设备当天最新一条
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const latestSteps = db.prepare(`SELECT value FROM health_samples WHERE device_id=? AND metric='steps'
    AND ts>=? AND ts<=? AND value IS NOT NULL AND (extra IS NULL OR extra NOT LIKE '%"probe":true%')
    ORDER BY ts DESC,id DESC LIMIT 1`);
  // 定位：隐身或管理员关掉开关时不展示；按设置选源（location_source 设备 id，默认最新一条），过期不展示
  let loc = null;
  if (s.location_visible !== false && !stealth) {
    // 「接受限制+如实提示」兜底：新鲜度放宽到 24 小时，拿不到新数据时显示较久前的位置而非空缺；
    // 前端按 age 标注「较久前」（超 24 小时确实太旧，才不展示）
    const freshMs = 24 * 3_600_000;
    const rows = db
      .prepare('SELECT device_id, lat, lng, acc, spd, datum, ts FROM locations WHERE ts > ?')
      .all(now - freshMs);
    const src = s.location_source;
    const pick = (src && rows.find((r) => r.device_id === src)) || rows.sort((a, b) => b.ts - a.ts)[0] || null;
    if (pick) {
      const d = devices.find((x) => x.id === pick.device_id);
      loc = {
        lat: pick.lat,
        lng: pick.lng,
        acc: pick.acc,
        spd: pick.spd,
        datum: pick.datum,
        ts: pick.ts,
        age: Math.max(0, Math.floor((now - pick.ts) / 30000) * 30000),
        deviceName: d?.name || pick.device_id,
      };
    }
  }
  const list = [];
  // AI 结对概要：隐身、快照超 15 分钟、或已空闲（idle）都不下发；多桥接设备取最新
  let ai = null;
  if (!stealth) {
    const rows = db
      .prepare('SELECT device_id, status, tps, ts FROM ai_state WHERE ts > ? ORDER BY ts DESC')
      .all(now - 15 * 60_000);
    const top = rows[0];
    if (top && (top.status === 'generating' || top.status === 'tool')) {
      ai = { status: top.status, tps: top.tps };
    }
  }

  const recency = new Map();
  for (const d of devices) {
    const hb = db
      .prepare(
        'SELECT ts, last_input_ms_ago, screen_on FROM heartbeats WHERE device_id = ? ORDER BY ts DESC LIMIT 1'
      )
      .get(d.id);
    let ev = stealth
      ? null
      : db.prepare('SELECT ts, app, title FROM events WHERE device_id = ? ORDER BY ts DESC LIMIT 1').get(d.id);
    const hbAge = hb ? Math.max(0, now - hb.ts) : null;
    const inputAge = hb?.last_input_ms_ago == null ? null : Math.max(0, now - hb.ts + hb.last_input_ms_ago);
    const online = hbAge != null && hbAge < HEARTBEAT_TTL;
    const state = !online
      ? 'offline'
      : !hb.screen_on
        ? 'screen-off'
        : inputAge == null
          ? 'idle'
          : inputAge < s.away_threshold_ms
            ? 'active'
            : inputAge < s.hard_timeout_ms
              ? 'idle'
              : 'away';
    recency.set(d.id, inputAge ?? Infinity);
    const eventTtl = d.type === 'pc' ? Math.max(15_000, s.pc_upload_ms * 2 + s.pc_sample_ms) : MOBILE_HOLD;
    if (ev && (!online || !hb.screen_on || now - ev.ts > eventTtl || isBlacklisted(s, ev.app))) ev = null;
    const notification = stealth ? null : latestNotify.get(d.id, now - 300_000);
    const steps = stealth ? null : latestSteps.get(d.id, dayStart.getTime(), now);
    list.push({
      id: d.id,
      name: d.name || d.id,
      type: d.type,
      state,
      app: ev?.app ?? null,
      icon: iconFor(ev?.app, d.id),
      appLabel: ev?.app ? appLabel(ev.app) : null,
      title: ev?.title ?? '',
      since: ev?.ts ?? null,
      // 相对时长按 30 秒分桶输出：文案是分钟级不受影响，但 SSE 变化检测可识别「真没变」
      inputAge: inputAge == null ? null : Math.floor(inputAge / 30_000) * 30_000,
      hbAge: hbAge == null ? null : Math.floor(hbAge / 30_000) * 30_000,
      // 隐身时只报平安：设备在线状态照常，应用/标题/通知一概不给
      notify: notification && !isBlacklisted(s, notification.app) ? notification : null,
      comms: presence.get(d.id) ?? null,
      stepsToday: steps ? Math.round(steps.value) : null,
    });
  }
  const usable = list.filter((x) => x.state === 'active' || x.state === 'idle');
  // Sort on raw interaction times. The rounded ages above are display-only.
  usable.sort((a, b) => recency.get(a.id) - recency.get(b.id));
  const [primary, ...secondary] = usable;
  return {
    status: primary?.state ?? 'away',
    primary: primary
      ? { ...primary, role: 'primary', activitySince: activityRunStart(primary.id, primary.app, now) }
      : null,
    secondary: secondary.map((x) => ({ ...x, role: 'secondary' })),
    devices: list,
    loc,
    ai,
    stealth,
    settings: { awayThresholdMs: s.away_threshold_ms, hardTimeoutMs: s.hard_timeout_ms },
  };
}
