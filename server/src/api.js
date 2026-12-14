import { projectDailyShare, registerDailyShare } from './daily-share.js';
import { weatherSnapshots } from './weather-runtime.js';
import { decorateSummary, iconFor, resetIcons, sendIcon } from './app-icons.js';
import { db, getSettings, updateSettings } from './db.js';
import { currentStatus } from './merge.js';
import { createReader } from './history-reader.js';
import { getUser, getRole, memberSees, listMembers, decideAccess, setMemberAiUsage } from './members.js';
import { getRegistry, createDevice, removeDeviceKey } from './devices.js';
import { CMD_WHITELIST } from './ingest.js';
import { config } from './config.js';

const DAY = 86_400_000;

const EDITABLE_MS = {
  away_threshold_ms: [30_000, 3_600_000],
  hard_timeout_ms: [60_000, 86_400_000],
};

function isAdmin(req) {
  if (config.authDisabled) return true;
  return getRole(req) === 'admin';
}

function rangeParams(req, reply, days = 40) {
  const from = Number(req.query.from);
  const to = Number(req.query.to);
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    to <= from ||
    to > 8.64e15 ||
    to - from > days * DAY
  ) {
    reply.code(400).send({ error: '日期范围无效' });
    return null;
  }
  return { from, to };
}

function publicSettings() {
  const { device_keys, member_access, ...settings } = getSettings();
  return settings;
}

function stream(req, reply, weatherStore) {
  if (!memberSees(req, 'live')) return reply.code(403).send({ error: '未开放实时状态查看' });
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'private, no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  let lastSent = '',
    tick = 0;
  let historyAllowed = memberSees(req, 'history');
  const timer = setInterval(() => {
    try {
      if (!memberSees(req, 'live')) {
        res.end('event: access-denied\ndata: {}\n\n');
        clearInterval(timer);
        return;
      }
      const canHistory = memberSees(req, 'history');
      if (historyAllowed !== canHistory) {
        res.write('event: access-changed\ndata: {}\n\n');
        historyAllowed = canHistory;
      }
      tick++;
      const period = Math.max(1, Math.min(60, Math.round(Number(getSettings().refresh_seconds)) || 5));
      if (tick % period === 0) push();
      if (tick % 15 === 0 && !res.writableNeedDrain) res.write('event: ping\ndata: {}\n\n');
    } catch {
      clearInterval(timer);
      res.end();
    }
  }, 1000);
  timer.unref();
  res.on('close', () => clearInterval(timer));
  function push() {
    if (res.writableNeedDrain) return;
    const payload = JSON.stringify(projectDailyShare(currentStatus(), getSettings(), weatherStore));
    if (payload !== lastSent) {
      res.write('data: ' + payload + '\n\n');
      lastSent = payload;
    }
  }
  res.write('retry: 3000\n\n');
  push();
}

export async function registerApi(app, { weatherStore = weatherSnapshots } = {}) {
  const reader = createReader(config.dataFile, db);
  app.addHook('onClose', async () => reader.close());
  await app.register(async function userApi(api) {
    api.addHook('preHandler', async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      if (!getUser(req)) return reply.code(401).send({ error: '未登录' });
    });

    api.get('/api/current', async (req, reply) => {
      if (!memberSees(req, 'live')) return reply.code(403).send({ error: '未开放实时状态查看' });
      return projectDailyShare(currentStatus(), getSettings(), weatherStore);
    });
    api.get('/api/stream', (req, reply) => stream(req, reply, weatherStore));
    registerDailyShare(api, weatherStore);
    api.get('/api/weather', async (req, reply) => {
      if (!memberSees(req, 'live')) return reply.code(403).send({ error: '未开放实时状态查看' });
      const query = req.query ?? {};
      const keys = Object.keys(query);
      const cached = keys.length === 1 && keys[0] === 'cached' && query.cached === '1';
      if (keys.length && !cached) return reply.code(400).send({ error: '不接受页面提供的位置' });
      if (!cached) weatherStore.request('visit');
      return weatherStore.read();
    });

    const hidden = {
      hidden: true,
      deviceName: '',
      total: 0,
      filtered: 0,
      segments: 0,
      quality: 'poor',
      decimated: false,
      points: [],
      stays: [],
    };
    for (const kind of ['timeline', 'summary', 'review', 'track', 'days']) {
      api.get('/api/' + kind, async (req, reply) => {
        const denied = () => reply.code(403).send({ error: '未开放历史记录查看' });
        if (!memberSees(req, 'history')) return denied();
        const range = rangeParams(req, reply, kind === 'days' ? 400 : kind === 'review' ? 1 : 40);
        if (!range) return;
        const { from, to } = range;
        const s = getSettings();
        if (kind === 'track' && !s.location_visible) return hidden;
        const settings = {
          away_threshold_ms: s.away_threshold_ms,
          pc_sample_ms: s.pc_sample_ms,
          location_source: s.location_source,
          phone_location_ms: s.phone_location_ms,
        };
        const controller = new AbortController();
        reply.raw.once('close', () => controller.abort());
        const read = (type, start, end) =>
          reader.read({ kind: type, from: start, to: end, settings }, controller.signal);
        if (kind === 'days') {
          const tz = Number(req.query.tz ?? 480);
          if (!Number.isInteger(tz) || Math.abs(tz) > 840) return reply.code(400).send({ error: '时区无效' });
          const offset = tz * 60_000;
          const days = [];
          for (let dayStart = Math.floor((from + offset) / DAY) * DAY - offset; dayStart < to; dayStart += DAY) {
            if (controller.signal.aborted) return;
            if (!memberSees(req, 'history')) return denied();
            const data = await read('day', Math.max(from, dayStart), Math.min(to, dayStart + DAY));
            days.push({ dayStart, ...data });
          }
          return memberSees(req, 'history') ? { days } : denied();
        }
        const result = await read(kind, from, to);
        if (!memberSees(req, 'history')) return denied();
        if (kind === 'track' && !getSettings().location_visible) return hidden;
        if (kind === 'review') decorateSummary(result.summary);
        if (kind === 'summary') decorateSummary(result);
        return result;
      });
    }

    api.get('/api/icons/:hash', async (req, reply) => {
      if (!memberSees(req, 'history')) {
        if (!memberSees(req, 'live') || !currentStatus().devices.some((d) => d.icon === req.params.hash))
          return reply.code(403).send({ error: '无权查看' });
      }
      return sendIcon(req.params.hash, req, reply);
    });

    api.get('/api/apps', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      const { apps } = await reader.read({ kind: 'apps' });
      return { apps: apps.map((item) => ({ ...item, icon: iconFor(item.app, item.sources[0]?.id) })) };
    });

    // AI 速度遥测总览（仅管理员；观察成员 403）
    api.get('/api/ai/overview', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      const row = db.prepare('SELECT payload, ts FROM ai_state ORDER BY ts DESC LIMIT 1').get();
      if (!row || Date.now() - row.ts > 15 * 60_000) return { empty: true };
      try {
        const p = JSON.parse(row.payload);
        // 钳制：旧版/异常上报可能带全量窗口且大量同名（派生工作线同名），去重保序并限 12 个
        const seen = new Set();
        const sessions = (p.sessions ?? [])
          .filter((s) => (seen.has(s.title) ? false : (seen.add(s.title), true)))
          .slice(0, 12);
        return { ...p, sessions, age: Date.now() - row.ts };
      } catch {
        return { empty: true };
      }
    });

    // 调试命令（仅管理员）：下发白名单命令 / 查看执行记录
    api.post('/api/cmd', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      const b = req.body ?? {};
      const deviceId = String(b.deviceId ?? '').trim();
      const cmd = String(b.cmd ?? '').trim();
      if (!getRegistry()[deviceId]) return reply.code(400).send({ error: '设备不存在' });
      if (!CMD_WHITELIST.has(cmd)) return reply.code(400).send({ error: '命令不在白名单' });
      const info = db
        .prepare('INSERT INTO device_cmds(device_id, cmd, args, created_ts) VALUES(?, ?, ?, ?)')
        .run(deviceId, cmd, b.args ? JSON.stringify(b.args).slice(0, 500) : null, Date.now());
      return { ok: true, id: Number(info.lastInsertRowid) };
    });

    api.get('/api/cmd', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      const deviceId = String(req.query?.deviceId ?? '').trim();
      const rows = deviceId
        ? db.prepare('SELECT * FROM device_cmds WHERE device_id = ? ORDER BY id DESC LIMIT 30').all(deviceId)
        : db.prepare('SELECT * FROM device_cmds ORDER BY id DESC LIMIT 30').all();
      return { cmds: rows };
    });

    api.get('/api/members', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      return listMembers();
    });

    api.post('/api/members', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      if (!decideAccess(req.body?.id, req.body?.action)) {
        return reply.code(409).send({ error: '申请已过期或成员有变动，请刷新' });
      }
      return listMembers();
    });

    api.put('/api/members/ai-usage', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      if (req.headers['sec-fetch-site'] === 'cross-site' ||
          !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '') ||
          typeof req.body?.id !== 'string' || typeof req.body?.enabled !== 'boolean')
        return reply.code(400).send({ error: 'AI 用量权限设置无效' });
      if (!setMemberAiUsage(req.body.id, req.body.enabled))
        return reply.code(409).send({ error: '成员已变动，请刷新' });
      return listMembers();
    });

    api.get('/api/settings', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      return publicSettings();
    });

    api.get('/api/devices', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      const reg = getRegistry();
      const rows = db.prepare('SELECT id, type, name, last_seen FROM devices').all();
      const byId = new Map(rows.map((r) => [r.id, r]));
      const now = Date.now();
      const devices = Object.entries(reg)
        .map(([id, entry]) => {
          const r = byId.get(id);
          return {
            id,
            name: entry.name || r?.name || '',
            type: r?.type ?? '',
            lastSeen: r?.last_seen ?? null,
            online: !!r?.last_seen && now - r.last_seen < 180_000,
          };
        })
        .sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0));
      return { devices };
    });

    api.post('/api/devices', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      const b = req.body ?? {};
      const name = String(b.name ?? '')
        .trim()
        .slice(0, 50);
      if (!name) return reply.code(400).send({ error: '请填写设备名称' });
      const type = b.type === 'pc' ? 'pc' : 'phone';
      return { device: createDevice(name, type) };
    });

    api.delete('/api/devices/:id', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      const id = String(req.params.id ?? '');
      if (!getRegistry()[id]) return reply.code(404).send({ error: '设备不存在' });
      removeDeviceKey(id);
      return { ok: true };
    });

    api.put('/api/settings', async (req, reply) => {
      if (!isAdmin(req)) return reply.code(403).send({ error: '仅管理员可访问' });
      const b = req.body ?? {};
      const changes = {};
      const stage = (key, value) => {
        changes[key] = value;
      };
      if (b.retention_days !== undefined && b.retention_days !== 0) {
        return reply.code(400).send({ error: '已启用永久保留，不能通过设置缩短历史记录' });
      }
      if (b.blacklist !== undefined) {
        if (!Array.isArray(b.blacklist)) return reply.code(400).send({ error: 'blacklist 必须是数组' });
        stage(
          'blacklist',
          b.blacklist
            .map((x) => String(x).trim())
            .filter(Boolean)
            .slice(0, 200)
        );
      }
      if (b.stealth !== undefined) stage('stealth', !!b.stealth);
      if (b.member_see_live !== undefined) stage('member_see_live', !!b.member_see_live);
      if (b.member_see_history !== undefined) stage('member_see_history', !!b.member_see_history);
      if (b.refresh_seconds !== undefined) {
        const v = Math.round(Number(b.refresh_seconds) || 0);
        stage('refresh_seconds', Math.min(60, Math.max(1, v)));
      }
      if (b.stealth_schedule !== undefined) {
        const v = b.stealth_schedule;
        if (v === null) stage('stealth_schedule', null);
        else if (
          v &&
          typeof v === 'object' &&
          [v.start, v.end].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) &&
          v.start !== v.end
        ) {
          stage('stealth_schedule', { start: v.start.slice(0, 5), end: v.end.slice(0, 5) });
        } else return reply.code(400).send({ error: 'stealth_schedule 格式错误' });
      }
      if (b.pc_sample_ms !== undefined) {
        const v = Math.round(Number(b.pc_sample_ms) || 0);
        stage('pc_sample_ms', Math.min(60_000, Math.max(1_000, v)));
      }
      if (b.pc_upload_ms !== undefined) {
        const v = Math.round(Number(b.pc_upload_ms) || 0);
        stage('pc_upload_ms', Math.min(300_000, Math.max(3_000, v)));
      }
      if (b.pc_comms_visible !== undefined) stage('pc_comms_visible', !!b.pc_comms_visible);
      if (b.pc_comms_apps !== undefined) {
        if (!Array.isArray(b.pc_comms_apps)) return reply.code(400).send({ error: 'pc_comms_apps 必须是数组' });
        const apps = [
          ...new Set(
            b.pc_comms_apps
              .map((x) => String(x).trim().toLowerCase().slice(0, 120))
              .filter(Boolean)
              .map((x) => (x.endsWith('.exe') ? x : `${x}.exe`))
          ),
        ].slice(0, 50);
        stage('pc_comms_apps', apps);
      }
      if (b.location_visible !== undefined) stage('location_visible', !!b.location_visible);
      if (b.location_source !== undefined) {
        const v = b.location_source == null ? null : String(b.location_source).trim().slice(0, 40);
        stage('location_source', v || null);
      }
      if (b.phone_location_ms !== undefined) {
        const v = Math.round(Number(b.phone_location_ms) || 0);
        stage('phone_location_ms', Math.min(1_800_000, Math.max(60_000, v)));
      }
      if (b.location_motion_fast_ms !== undefined) {
        const v = Math.round(Number(b.location_motion_fast_ms) || 0);
        stage('location_motion_fast_ms', v === 0 ? 0 : Math.min(60_000, Math.max(1_000, v))); // 1 秒=导航级
      }
      if (b.location_motion_hold_ms !== undefined) {
        const v = Math.round(Number(b.location_motion_hold_ms) || 0);
        stage('location_motion_hold_ms', Math.min(1_800_000, Math.max(30_000, v)));
      }
      if (b.health_interval_min !== undefined) {
        const v = Math.round(Number(b.health_interval_min) || 30);
        stage('health_interval_min', Math.min(720, Math.max(5, v)));
      }
      for (const [k, [lo, hi]] of Object.entries(EDITABLE_MS)) {
        if (b[k] !== undefined) {
          const v = Math.round(Number(b[k]) || 0);
          stage(k, Math.min(hi, Math.max(lo, v)));
        }
      }
      const next = { ...getSettings(), ...changes };
      if (next.hard_timeout_ms < next.away_threshold_ms) {
        return reply.code(400).send({ error: '离开时间不能短于空闲时间' });
      }
      updateSettings(changes);
      if (changes.blacklist) resetIcons();
      return publicSettings();
    });
  });
}
