// 手机步数查询侧：summary（今日+近7天）与 history（图表明细）。
// 写入侧在 ingest.js（/api/ingest/health），表 health_samples。
import { db, HEALTH_METRICS } from './db.js';
import { getUser, memberSees } from './members.js';
import { config } from './config.js';

// 数据源口径：只有手机自带计步传感器。属主 2026-11-07 决定删除模拟器上报的心率、睡眠、压力、血氧等数据，
// 读写两侧都只认 steps（白名单见 db.js HEALTH_METRICS）。
export const HEALTH_SOURCE = 'phone';

// 「测试连接」探针样本（extra 里 probe=true）只证明通道通，不是真实读数；
// 一旦计入，探针值会成为"最新步数"并被家人看到，故所有读侧一律排除
const NOT_PROBE = `(extra IS NULL OR extra NOT LIKE '%"probe":true%')`;

// 多部手机都报步数时，以最新上报的手机为代表设备，避免混算
export function repDevice(metric) {
  const row = db
    .prepare(
      `SELECT device_id FROM health_samples WHERE metric = ? AND ${NOT_PROBE} ORDER BY ts DESC, id DESC LIMIT 1`
    )
    .get(metric);
  return row?.device_id ?? null;
}

function rows(metric, deviceId, from, to) {
  return db
    .prepare(
      `SELECT ts, value FROM health_samples WHERE metric = ? AND device_id = ? AND ts >= ? AND ts <= ? AND ${NOT_PROBE} ORDER BY ts`
    )
    .all(metric, deviceId, from, to);
}

function dayStart(offsetDays, now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime() - offsetDays * 86_400_000;
}

function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function summarizeMetric(metric, days, includeWeek, now = Date.now()) {
  const rep = repDevice(metric);
  if (!rep) return { source: 'none' };
  const today = rows(metric, rep, dayStart(0, now), now);
  const last = today[today.length - 1];
  const out = {
    source: HEALTH_SOURCE,
    source_device: rep,
    today: last ? { latest: { value: last.value, ts: last.ts }, count: today.length } : null,
  };
  // 近 7 天每日点：计步读数是当天累计值，取日最新；观察成员无历史权限时不附 week
  if (includeWeek) {
    const week = [];
    for (let i = days - 1; i >= 0; i--) {
      const start = dayStart(i, now);
      const end = i === 0 ? now : start + 86_400_000 - 1;
      const rs = rows(metric, rep, start, end)
        .map((r) => r.value)
        .filter((v) => v != null);
      if (!rs.length) continue;
      week.push({ date: dayKey(start), value: rs[rs.length - 1] });
    }
    out.week = week;
  }
  return out;
}

export async function registerHealth(app) {
  app.get('/api/health/summary', async (req, reply) => {
    if (config.authDisabled) {
      // 放行
    } else if (!getUser(req)) return reply.code(401).send({ error: '未登录' });
    else if (!memberSees(req, 'live')) return reply.code(403).send({ error: '未开放实时状态查看' });

    const includeWeek = memberSees(req, 'history');
    const metrics = {};
    for (const metric of HEALTH_METRICS) {
      metrics[metric] = summarizeMetric(metric, 7, includeWeek);
    }
    return { source: HEALTH_SOURCE, ts: Date.now(), metrics };
  });

  app.get('/api/health/history', async (req, reply) => {
    if (config.authDisabled) {
      // 放行
    } else if (!getUser(req)) return reply.code(401).send({ error: '未登录' });
    else if (!memberSees(req, 'history')) return reply.code(403).send({ error: '未开放历史记录查看' });

    const metric = String(req.query.metric ?? '');
    if (!HEALTH_METRICS.has(metric)) {
      return reply.code(400).send({ error: `metric 必须是：${[...HEALTH_METRICS].join('/')}` });
    }
    const days = Math.min(30, Math.max(1, Math.round(Number(req.query.days) || 7)));
    const rep = repDevice(metric);
    if (!rep) return { metric, source: 'none', source_device: null, days, points: [] };
    const points = rows(metric, rep, dayStart(days - 1), Date.now()).map((r) => ({ ts: r.ts, value: r.value }));
    return { metric, source: HEALTH_SOURCE, source_device: rep, days, points };
  });
}
