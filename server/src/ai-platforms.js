import { readFileSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { getUser, getRole, canSeeAiUsage } from './members.js';

const usageFile =
  process.env.ACTIVITY_AI_USAGE_FILE || path.join(path.dirname(config.dataFile), 'ai-platforms.json');

function readModels() {
  const data = JSON.parse(readFileSync(path.join(path.dirname(config.dataFile), 'ai-models.json'), 'utf8'));
  if (
    data.version !== 1 ||
    !Array.isArray(data.rows) ||
    data.total !== data.rows.reduce((n, row) => n + row.total, 0)
  ) throw new Error('Invalid model snapshot');
  return data;
}

function validDay(day) {
  if (typeof day !== 'string' || !/^2\d{3}-\d{2}-\d{2}$/.test(day)) return false;
  const timestamp = Date.parse(day);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === day;
}

// Never spread the input snapshot: collectors may add new owner-only fields.
function sharedModels(data) {
  const asOf = typeof data.generatedAt === 'string' ? data.generatedAt.slice(0, 10) : null;
  if (!validDay(asOf) || !Number.isSafeInteger(data.total) || data.total < 0)
    throw new Error('Invalid model date or total');
  const totals = new Map();
  for (const row of data.rows) {
    if (!validDay(row.date) || row.date > asOf || !Number.isSafeInteger(row.total) || row.total < 0)
      throw new Error('Invalid model usage row');
    totals.set(row.date, (totals.get(row.date) ?? 0) + row.total);
  }
  const rows = Array.from(totals, ([date, total]) => ({ date, total })).sort((a, b) => a.date.localeCompare(b.date));
  return { asOf, total: data.total, rows };
}

export async function registerAiPlatforms(app) {
  app.get('/api/ai/shared', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (!getUser(req)) return reply.code(401).send({ error: '未登录' });
    if (!canSeeAiUsage(req)) return reply.code(403).send({ error: '未开放 AI 用量查看' });
    try {
      return sharedModels(readModels());
    } catch (error) {
      if (error.code === 'ENOENT') return { asOf: null, total: 0, rows: [] };
      return reply.code(503).send({ error: '用量快照暂不可读' });
    }
  });
  app.get('/api/ai/models', async (req, reply) => {
    if (!getUser(req)) return reply.code(401).send({ error: '未登录' });
    if (getRole(req) !== 'admin') return reply.code(403).send({ error: '无权查看' });
    reply.header('Cache-Control', 'private, no-store');
    try {
      return readModels();
    } catch (error) {
      if (error.code === 'ENOENT') return { generatedAt: null, total: 0, rows: [] };
      return reply.code(503).send({ error: '模型用量快照暂不可读' });
    }
  });

  // Retained for previously loaded clients. New clients only read the model snapshot.
  app.get('/api/ai/platforms', async (req, reply) => {
    if (!getUser(req)) return reply.code(401).send({ error: '未登录' });
    if (getRole(req) !== 'admin') return reply.code(403).send({ error: '无权查看' });
    reply.header('Cache-Control', 'no-store');
    try {
      const data = JSON.parse(readFileSync(usageFile, 'utf8'));
      if (!Array.isArray(data.platforms)) throw new Error('Invalid aggregate');
      return { ...data, server_time: new Date().toISOString() };
    } catch {
      return {
        generated_at: null,
        timezone: 'Asia/Singapore',
        platforms: [],
        unavailable_reason: '用量数据尚未同步',
      };
    }
  });
}
